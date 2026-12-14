/**
 * KIYOVN ERP Per-Browser Ephemeral Demo Sandbox Gateway
 *
 * Strictly isolated from production (gp.kiyovn.fun):
 * - Every visitor browser gets its own unique browser sandbox ID (X-Demo-Browser-Id / cookie kiyovn_demo_sid).
 * - On first request for a browser ID, clones the golden 23-year demo SQLite template (~5ms)
 *   into DEMO_SANDBOX_DIR/<sid>/demo.sqlite and spawns an isolated legacy/api worker on a random loopback port.
 * - Visitors can freely view, create, edit, approve, and delete data across all modules on their browser.
 * - Switching to another browser or machine generates a new ID with untouched 23-year demo data.
 * - LRU pool caps warm worker processes (default 12) and cleans up expired sandboxes (>24h idle).
 */

import http from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const apiDir = path.join(repoRoot, 'legacy', 'api');

const LISTEN_HOST = process.env.DEMO_HOST || '127.0.0.1';
const LISTEN_PORT = Number(process.env.DEMO_PORT || 4010);
const TEMPLATE_DB = process.env.DEMO_TEMPLATE_DB || '/www/wwwroot/demo.kiyo.vn/erp-data/demo_template_23y.sqlite';
const TEMPLATE_FILES_DIR = process.env.DEMO_TEMPLATE_FILES_DIR || '/www/wwwroot/demo.kiyo.vn/erp-data/files';
const SANDBOX_ROOT = process.env.DEMO_SANDBOX_DIR || '/www/wwwroot/demo.kiyo.vn/erp-sandboxes';
const CORS_ORIGIN = process.env.DEMO_CORS_ORIGIN || 'https://demo.kiyo.vn';
const JWT_SECRET = process.env.DEMO_JWT_SECRET || 'kiyovn-demo-23y-ephemeral-jwt-secret-2026';
const DEMO_MASTER_KEY = process.env.KIYOVN_MASTER_KEY || '5f8e2c9a1b4d7e0f3a6c9b2e5d8f1a4c7b0e3d6a9c2f5b8e1d4a7c0f3b6e9a2d';
const DEMO_ADMIN_EMAIL = process.env.DEMO_ADMIN_EMAIL || 'demo@kiyo.vn';
const DEMO_ADMIN_PASSWORD = process.env.DEMO_ADMIN_PASSWORD || 'Demo@2026!';
const DEMO_USER_EMAIL = process.env.DEMO_USER_EMAIL || 'nhanvien@kiyo.vn';
const DEMO_USER_PASSWORD = process.env.DEMO_USER_PASSWORD || 'Demo@2026!';
const MAX_WARM_WORKERS = Math.max(2, Number(process.env.DEMO_MAX_WORKERS || 12));
const WORKER_IDLE_MS = Math.max(60_000, Number(process.env.DEMO_WORKER_IDLE_MS || 10 * 60 * 1000));
const SANDBOX_TTL_MS = Math.max(600_000, Number(process.env.DEMO_SANDBOX_TTL_MS || 24 * 60 * 60 * 1000));

mkdirSync(SANDBOX_ROOT, { recursive: true });

if (!existsSync(TEMPLATE_DB)) {
  console.error(`[demo-sandbox] FATAL: Golden template DB not found at ${TEMPLATE_DB}`);
  console.error('[demo-sandbox] Run seedDemoCompany23Years.mjs first.');
  process.exit(1);
}

/** @type {Map<string, { sid: string, port: number, proc: import('node:child_process').ChildProcess, lastUsed: number, readyPromise: Promise<void>, dbPath: string, workDir: string }>} */
const workers = new Map();

function sanitizeSid(raw) {
  const clean = String(raw || '').trim();
  if (/^[a-zA-Z0-9_-]{12,64}$/.test(clean)) return clean;
  return '';
}

function parseCookies(cookieHeader) {
  const out = {};
  const raw = String(cookieHeader || '');
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function resolveBrowserSid(req) {
  const fromHeader = sanitizeSid(req.headers['x-demo-browser-id']);
  if (fromHeader) return { sid: fromHeader, fresh: false };
  const cookies = parseCookies(req.headers.cookie);
  const fromCookie = sanitizeSid(cookies.kiyovn_demo_sid);
  if (fromCookie) return { sid: fromCookie, fresh: false };
  return { sid: `br-${randomUUID()}`, fresh: true };
}

async function getFreePort() {
  const srv = createNetServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

function ensureSandboxDisk(sid, forceReset = false) {
  const workDir = path.join(SANDBOX_ROOT, sid);
  const dbPath = path.join(workDir, 'demo.sqlite');
  const filesDir = path.join(workDir, 'files');

  if (forceReset && existsSync(workDir)) {
    rmSync(workDir, { recursive: true, force: true });
  }
  if (!existsSync(workDir)) mkdirSync(workDir, { recursive: true });
  if (!existsSync(dbPath)) {
    copyFileSync(TEMPLATE_DB, dbPath);
  }
  if (!existsSync(filesDir)) {
    mkdirSync(filesDir, { recursive: true });
    if (existsSync(TEMPLATE_FILES_DIR)) {
      try { cpSync(TEMPLATE_FILES_DIR, filesDir, { recursive: true }); } catch {}
    }
  }
  return { workDir, dbPath, filesDir };
}

async function stopWorker(sid) {
  const entry = workers.get(sid);
  if (!entry) return;
  workers.delete(sid);
  try { entry.proc.kill('SIGTERM'); } catch {}
  await delay(150);
  try {
    if (entry.proc.exitCode === null) entry.proc.kill('SIGKILL');
  } catch {}
}

async function evictIfFull() {
  if (workers.size < MAX_WARM_WORKERS) return;
  let oldestSid = null;
  let oldestTime = Infinity;
  for (const [sid, w] of workers.entries()) {
    if (w.lastUsed < oldestTime) {
      oldestTime = w.lastUsed;
      oldestSid = sid;
    }
  }
  if (oldestSid) {
    console.log(`[demo-sandbox] Evicting idle worker ${oldestSid} (pool full: ${workers.size}/${MAX_WARM_WORKERS})`);
    await stopWorker(oldestSid);
  }
}

async function getOrSpawnWorker(sid) {
  const existing = workers.get(sid);
  if (existing && existing.proc.exitCode === null) {
    existing.lastUsed = Date.now();
    await existing.readyPromise;
    return existing;
  }
  if (existing) workers.delete(sid);

  await evictIfFull();
  const { workDir, dbPath, filesDir } = ensureSandboxDisk(sid, false);
  const port = await getFreePort();

  let stderrBuf = '';
  const env = {
    ...process.env,
    USE_SQLITE: 'true',
    DATABASE_URL: '',
    PGHOST: '',
    PGPORT: '',
    PGUSER: '',
    PGPASSWORD: '',
    PGDATABASE: '',
    HOST: '127.0.0.1',
    PORT: String(port),
    KIYOVN_DATA_DIR: workDir,
    KIYOVN_DB_PATH: dbPath,
    KIYOVN_FILES_DIR: filesDir,
    KIYOVN_MASTER_KEY: DEMO_MASTER_KEY,
    JWT_SECRET,
    CORS_ORIGIN,
    KIYOVN_DEMO_MODE: 'true',
  };

  const proc = spawn(process.execPath, ['index.mjs'], {
    cwd: apiDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stderr.on('data', (chunk) => { stderrBuf = (stderrBuf + chunk).slice(-4000); });
  proc.stdout.on('data', (chunk) => { stderrBuf = (stderrBuf + chunk).slice(-4000); });
  proc.on('exit', () => {
    const cur = workers.get(sid);
    if (cur && cur.proc === proc) workers.delete(sid);
  });

  const readyPromise = (async () => {
    for (let i = 0; i < 150; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
        if (res.ok) return;
      } catch {}
      if (proc.exitCode !== null) {
        throw new Error(`Demo worker exited prematurely (${proc.exitCode}): ${stderrBuf}`);
      }
      await delay(80);
    }
    throw new Error(`Demo worker startup timed out on port ${port}: ${stderrBuf}`);
  })();

  const entry = { sid, port, proc, lastUsed: Date.now(), readyPromise, dbPath, workDir };
  workers.set(sid, entry);
  try {
    await readyPromise;
    console.log(`[demo-sandbox] Spawned worker sid=${sid.slice(0, 14)} port=${port} active=${workers.size}`);
    return entry;
  } catch (err) {
    workers.delete(sid);
    try { proc.kill('SIGKILL'); } catch {}
    throw err;
  }
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function normalizeResourcePath(rawUrl) {
  const u = new URL(rawUrl || '/', 'http://127.0.0.1');
  let p = u.pathname;
  if (p.startsWith('/erp/api/')) p = p.slice(4);
  return { pathname: p, search: u.search };
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname, search } = normalizeResourcePath(req.url);
    const { sid, fresh } = resolveBrowserSid(req);
    const cookieHeaders = fresh
      ? { 'Set-Cookie': `kiyovn_demo_sid=${encodeURIComponent(sid)}; Path=/erp; SameSite=Lax` }
      : {};

    // Gateway health check (does not spawn worker)
    if (req.method === 'GET' && (pathname === '/api/v1/demo/health' || pathname === '/health')) {
      sendJson(res, 200, {
        status: 'ok',
        demoMode: true,
        activeWorkers: workers.size,
        templateReady: existsSync(TEMPLATE_DB),
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/v1/demo/status') {
      let onDisk = 0;
      try { onDisk = readdirSync(SANDBOX_ROOT).length; } catch {}
      sendJson(res, 200, {
        demoMode: true,
        companyName: 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO',
        establishedDate: '2003-05-15',
        yearsActive: 23,
        browserSandboxId: sid,
        activeWorkers: workers.size,
        onDiskSandboxes: onDisk,
        accounts: {
          admin: { email: DEMO_ADMIN_EMAIL, role: 'ADMIN' },
          employee: { email: DEMO_USER_EMAIL, role: 'USER' },
        },
      }, cookieHeaders);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/v1/demo/reset') {
      await stopWorker(sid);
      ensureSandboxDisk(sid, true);
      sendJson(res, 200, { reset: true, browserSandboxId: sid }, cookieHeaders);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/v1/demo/auto-login') {
      const raw = await readBody(req);
      let role = 'ADMIN';
      try {
        const parsed = raw ? JSON.parse(raw) : {};
        if (String(parsed.role || '').toUpperCase() === 'USER') role = 'USER';
      } catch {}
      const worker = await getOrSpawnWorker(sid);
      const email = role === 'USER' ? DEMO_USER_EMAIL : DEMO_ADMIN_EMAIL;
      const password = role === 'USER' ? DEMO_USER_PASSWORD : DEMO_ADMIN_PASSWORD;
      const loginRes = await fetch(`http://127.0.0.1:${worker.port}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const loginJson = await loginRes.json();
      sendJson(res, loginRes.status, { ...loginJson, demoSandboxId: sid, demoMode: true }, cookieHeaders);
      return;
    }

    // Forward all other /api/v1/* traffic directly to this browser's isolated worker
    const worker = await getOrSpawnWorker(sid);
    const forwardHeaders = { ...req.headers };
    delete forwardHeaders.host;
    forwardHeaders['x-forwarded-for'] = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';

    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: worker.port,
        path: `${pathname}${search}`,
        method: req.method,
        headers: forwardHeaders,
      },
      (proxyRes) => {
        const outHeaders = { ...proxyRes.headers };
        if (fresh) {
          const existingSetCookie = outHeaders['set-cookie'];
          const newCookie = `kiyovn_demo_sid=${encodeURIComponent(sid)}; Path=/erp; SameSite=Lax`;
          outHeaders['set-cookie'] = Array.isArray(existingSetCookie)
            ? [...existingSetCookie, newCookie]
            : existingSetCookie
              ? [existingSetCookie, newCookie]
              : newCookie;
        }
        res.writeHead(proxyRes.statusCode || 502, outHeaders);
        proxyRes.pipe(res);
      },
    );

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        sendJson(res, 502, { message: `Không thể kết nối sandbox demo: ${err.message}` });
      }
    });
    req.pipe(proxyReq);
  } catch (err) {
    console.error('[demo-sandbox] Request error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { message: err?.message || 'Lỗi máy chủ demo sandbox.' });
    }
  }
});

// Background sweep: stop idle workers & delete expired >24h browser sandboxes
setInterval(async () => {
  const nowMs = Date.now();
  for (const [sid, w] of workers.entries()) {
    if (nowMs - w.lastUsed > WORKER_IDLE_MS) {
      await stopWorker(sid);
    }
  }
  try {
    for (const dirName of readdirSync(SANDBOX_ROOT)) {
      if (workers.has(dirName)) continue;
      const full = path.join(SANDBOX_ROOT, dirName);
      try {
        const st = statSync(full);
        if (st.isDirectory() && nowMs - st.mtimeMs > SANDBOX_TTL_MS) {
          rmSync(full, { recursive: true, force: true });
        }
      } catch {}
    }
  } catch {}
}, 5 * 60 * 1000).unref();

async function shutdown() {
  for (const sid of [...workers.keys()]) {
    await stopWorker(sid);
  }
  server.close(() => process.exit(0));
}
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });

server.listen(LISTEN_PORT, LISTEN_HOST, () => {
  console.log(`[demo-sandbox] KIYOVN ERP Demo Gateway listening on http://${LISTEN_HOST}:${LISTEN_PORT}`);
  console.log(`[demo-sandbox] Golden template: ${TEMPLATE_DB}`);
  console.log(`[demo-sandbox] Sandboxes dir:   ${SANDBOX_ROOT}`);
});
