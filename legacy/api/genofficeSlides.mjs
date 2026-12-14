import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const requireFromHere = createRequire(import.meta.url);

const RUNTIME_ENTRY = path.join(__dirname, 'genoffice-slides-runtime', 'slides-engine-node.cjs');
const SESSION_DIR = path.join(os.tmpdir(), 'kiyovn-slides-sessions');
const MAX_BODY_BYTES = 35 * 1024 * 1024;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

const BLOCKED_CHANNELS = new Set([
  'slides:open',
  'slides:open-path',
  'slides:pick-export-dir',
  'slides:pick-export-pdf-path',
  'slides:pick-export-video-path',
  'slides:pick-picture-file',
  'slides:pick-sound-file',
  'slides:pick-action-file',
  'slides:pick-object-file',
  'slides:pick-model3d',
  'slides:open-action-file',
  'slides:open-linked-deck',
  'slides:open-object',
  'slides:move-file',
  'slides:rename-file',
  'slides:print',
  'slides:printers',
  'slides:printer-options',
  'slides:reuse-pick',
  'slides:font-install-local',
  'slides:show-character-viewer',
  'slides:video-file-open',
  'slides:video-file-write',
  'slides:video-file-close',
  'slides:save-picture',
  'slides:export-images',
  'slides:export-pdf',
  'slides:screen-sources',
  'slides:capture-screen-source',
]);

let runtimePromise = null;
let wcIdSeq = 1000;

/** @type {Map<string, { sessionId: string, userId: string, wcId: number, fileName: string, tempPath: string, wc: any, destroyHandlers: Array<() => void>, queuedEvents: Array<{ channel: string, args: any[] }>, lastActiveAt: number }>} */
const activeSessions = new Map();

async function loadSlidesRuntime() {
  if (!runtimePromise) {
    runtimePromise = Promise.resolve().then(() => requireFromHere(RUNTIME_ENTRY)).catch((err) => {
      runtimePromise = null;
      throw err;
    });
  }
  return runtimePromise;
}

function readJsonBody(request, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    request.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Dữ liệu trình chiếu vượt quá giới hạn cho phép (35 MB).'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch (_err) {
        reject(new Error('Dữ liệu JSON không hợp lệ.'));
      }
    });
    request.on('error', reject);
  });
}

function rewriteSlideMediaUrls(value, sessionId) {
  if (typeof value === 'string') {
    if (value.startsWith('genoffice-slide-media://')) {
      const rest = value.slice('genoffice-slide-media://'.length);
      const sep = rest.includes('?') ? '&' : '?';
      return `/api/v1/genoffice/slides/media/${rest}${sep}sid=${encodeURIComponent(sessionId)}`;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewriteSlideMediaUrls(item, sessionId));
  }
  if (value && typeof value === 'object' && !(value instanceof Uint8Array) && !Buffer.isBuffer(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = rewriteSlideMediaUrls(v, sessionId);
    }
    return out;
  }
  return value;
}

function createVirtualSession(userId, fileName) {
  wcIdSeq += 1;
  const sessionId = crypto.randomUUID();
  const wcId = wcIdSeq;
  const destroyHandlers = [];
  const queuedEvents = [];
  let destroyed = false;

  const wc = {
    id: wcId,
    isDestroyed: () => destroyed,
    send: (channel, ...args) => {
      if (destroyed) return;
      if (queuedEvents.length < 64) {
        queuedEvents.push({ channel, args });
      }
    },
    once: (eventName, fn) => {
      if (eventName === 'destroyed' && typeof fn === 'function') {
        destroyHandlers.push(fn);
      }
    },
    on: (eventName, fn) => {
      if (eventName === 'destroyed' && typeof fn === 'function') {
        destroyHandlers.push(fn);
      }
    },
    off: () => {},
    removeListener: () => {},
  };

  const session = {
    sessionId,
    userId,
    wcId,
    fileName: fileName || 'Trinh_chieu.pptx',
    tempPath: path.join(SESSION_DIR, `${sessionId}.pptx`),
    lastSavedPath: null,
    wc,
    destroyHandlers,
    queuedEvents,
    lastActiveAt: Date.now(),
    markDestroyed: () => {
      destroyed = true;
    },
  };
  activeSessions.set(sessionId, session);
  return session;
}

async function disposeSession(sessionId) {
  const session = activeSessions.get(sessionId);
  if (!session) return;
  activeSessions.delete(sessionId);
  session.markDestroyed();
  for (const fn of session.destroyHandlers) {
    try {
      fn();
    } catch (_err) {
      // Ignore cleanup listener errors
    }
  }
  await fs.unlink(session.tempPath).catch((err) => {
    if (err && err.code !== 'ENOENT') {
      console.warn('[genoffice-slides] Failed removing temp deck:', err.message);
    }
  });
  if (session.lastSavedPath && session.lastSavedPath !== session.tempPath) {
    await fs.unlink(session.lastSavedPath).catch((err) => {
      if (err && err.code !== 'ENOENT') {
        console.warn('[genoffice-slides] Failed removing saved draft deck:', err.message);
      }
    });
  }
}

function pruneExpiredSessions() {
  const cutoff = Date.now() - SESSION_TTL_MS;
  for (const [id, session] of activeSessions.entries()) {
    if (session.lastActiveAt < cutoff) {
      void disposeSession(id);
    }
  }
}

function drainSessionEvents(session) {
  if (!session.queuedEvents.length) return [];
  const drained = session.queuedEvents.splice(0, session.queuedEvents.length);
  return rewriteSlideMediaUrls(drained, session.sessionId);
}

export async function handleGenOfficeSlidesRequest({
  request,
  response,
  resource,
  url,
  sendJson,
  requireUser,
}) {
  if (!resource.startsWith('/genoffice/slides')) return false;

  pruneExpiredSessions();

  // 1. Media streaming endpoint (genoffice-slide-media:// rewritten URLs)
  if (request.method === 'GET' && resource.startsWith('/genoffice/slides/media/')) {
    const sid = url.searchParams.get('sid') || '';
    const session = activeSessions.get(sid);
    if (!session) {
      sendJson(response, 404, { error: 'Phiên trình chiếu không tồn tại hoặc đã hết hạn.' });
      return true;
    }
    session.lastActiveAt = Date.now();
    try {
      const runtime = await loadSlidesRuntime();
      const handler = runtime.__protocolHandlers?.get('genoffice-slide-media');
      if (!handler) {
        sendJson(response, 404, { error: 'Không tìm thấy trình phục vụ hình ảnh slide.' });
        return true;
      }
      const mediaPath = resource.slice('/genoffice/slides/media/'.length);
      const fakeUrl = `genoffice-slide-media://${mediaPath}`;
      const resp = await handler(new Request(fakeUrl));
      const buf = Buffer.from(await resp.arrayBuffer());
      const contentType = resp.headers.get('content-type') || 'application/octet-stream';
      response.writeHead(resp.status || 200, {
        'Content-Type': contentType,
        'Content-Length': buf.length,
        'Cache-Control': 'private, max-age=300',
      });
      response.end(buf);
    } catch (err) {
      sendJson(response, 500, { error: err?.message || 'Không tải được hình ảnh slide.' });
    }
    return true;
  }

  // All remaining endpoints require an authenticated ERP user
  const user = await requireUser(request);

  // 2. Create/open a Slides session (blank or from base64 .pptx bytes)
  if (request.method === 'POST' && resource === '/genoffice/slides/session') {
    try {
      const body = await readJsonBody(request);
      const runtime = await loadSlidesRuntime();
      await fs.mkdir(SESSION_DIR, { recursive: true });

      const fileName = typeof body.fileName === 'string' && body.fileName.trim()
        ? body.fileName.trim()
        : 'Trinh_chieu_moi.pptx';
      const fitWidthPx = Number.isFinite(Number(body.fitWidthPx)) && Number(body.fitWidthPx) > 200
        ? Number(body.fitWidthPx)
        : 960;

      const session = createVirtualSession(user.id, fileName);
      const fakeEvent = { sender: session.wc };
      let openResult = null;

      if (typeof body.pptxBase64 === 'string' && body.pptxBase64.length > 0) {
        const rawBytes = Buffer.from(body.pptxBase64, 'base64');
        await fs.writeFile(session.tempPath, rawBytes);
        const openPathHandler = runtime.__ipcHandlers.get('slides:open-path');
        openResult = await openPathHandler(fakeEvent, session.tempPath, fitWidthPx);
      } else {
        const newBlankHandler = runtime.__ipcHandlers.get('slides:new-blank');
        openResult = await newBlankHandler(fakeEvent, fitWidthPx, body.size, body.grid);
      }

      const events = drainSessionEvents(session);
      sendJson(response, 200, {
        sessionId: session.sessionId,
        openResult: rewriteSlideMediaUrls(openResult, session.sessionId),
        events,
      });
    } catch (err) {
      sendJson(response, 500, { error: err?.message || 'Không thể khởi tạo phiên GenOffice Slides.' });
    }
    return true;
  }

  // 3. Session-scoped endpoints: /genoffice/slides/session/:sessionId/(rpc|export)
  const sessionMatch = /^\/genoffice\/slides\/session\/([^/]+)(?:\/(rpc|export))?$/.exec(resource);
  if (!sessionMatch) return false;

  const sessionId = decodeURIComponent(sessionMatch[1]);
  const action = sessionMatch[2] || '';
  const session = activeSessions.get(sessionId);

  if (!session || session.userId !== user.id) {
    sendJson(response, 404, { error: 'Phiên trình chiếu không tồn tại hoặc đã đóng.' });
    return true;
  }
  session.lastActiveAt = Date.now();

  if (request.method === 'DELETE' && !action) {
    await disposeSession(sessionId);
    sendJson(response, 200, { ok: true });
    return true;
  }

  if (request.method === 'POST' && action === 'rpc') {
    try {
      const body = await readJsonBody(request);
      const channel = typeof body.channel === 'string' ? body.channel : '';
      const mode = body.mode === 'send' ? 'send' : 'invoke';
      const args = Array.isArray(body.args) ? body.args : [];

      if (!channel.startsWith('slides:')) {
        sendJson(response, 400, { error: 'Kênh lệnh Slides không hợp lệ.' });
        return true;
      }

      if (BLOCKED_CHANNELS.has(channel)) {
        sendJson(response, 200, { ok: true, result: null, events: [] });
        return true;
      }

      const runtime = await loadSlidesRuntime();
      const fakeEvent = { sender: session.wc };

      // Intercept save / save-as so we always capture the real serialized .pptx bytes
      if (channel === 'slides:save' || channel === 'slides:save-as') {
        const saveHandler = runtime.__ipcHandlers.get('slides:save');
        const saveResult = await saveHandler(fakeEvent);
        let pptxBase64 = '';
        if (saveResult && saveResult.ok && typeof saveResult.path === 'string') {
          session.lastSavedPath = saveResult.path;
          const savedBytes = await fs.readFile(saveResult.path);
          pptxBase64 = savedBytes.toString('base64');
        }
        const events = drainSessionEvents(session);
        sendJson(response, 200, {
          ok: true,
          result: rewriteSlideMediaUrls(
            { ...(saveResult || {}), path: session.fileName },
            session.sessionId,
          ),
          pptxBase64,
          events,
        });
        return true;
      }

      // Convert base64-encoded Uint8Array/ArrayBuffer placeholders back to Buffer if present
      const decodedArgs = args.map((arg) => {
        if (arg && typeof arg === 'object' && arg.__kiyovnBytesBase64) {
          return Buffer.from(arg.__kiyovnBytesBase64, 'base64');
        }
        return arg;
      });

      let result = null;
      if (mode === 'send') {
        const listeners = runtime.__ipcListeners?.get(channel) || [];
        for (const fn of listeners) {
          fn(fakeEvent, ...decodedArgs);
        }
      } else {
        const handler = runtime.__ipcHandlers?.get(channel);
        if (!handler) {
          sendJson(response, 200, { ok: true, result: null, events: drainSessionEvents(session) });
          return true;
        }
        result = await handler(fakeEvent, ...decodedArgs);
      }

      // Encode binary return values (e.g. privateFontData, mediaData) safely for JSON transport
      let serializedResult;
      if (result instanceof Uint8Array || Buffer.isBuffer(result)) {
        serializedResult = { __kiyovnBytesBase64: Buffer.from(result).toString('base64') };
      } else {
        serializedResult = rewriteSlideMediaUrls(result, session.sessionId);
      }

      const events = drainSessionEvents(session);
      sendJson(response, 200, { ok: true, result: serializedResult, events });
    } catch (err) {
      sendJson(response, 500, { error: err?.message || 'Lỗi xử lý lệnh GenOffice Slides.' });
    }
    return true;
  }

  return false;
}
