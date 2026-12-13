import crypto from 'node:crypto';
import db from './db.mjs';
import {
  AI_PROVIDER_CATALOG,
  listAiConnections,
  createAiConnection,
  updateAiConnection,
  deleteAiConnection,
  startDomainOAuthFlow,
  handleDomainOAuthCallback,
  startDeviceAuthFlow,
  pollDeviceAuthFlow,
  discoverConnectionModels,
  testAiConnection,
  callLlmWithFallback,
} from './aiRouter.mjs';
import {
  ERP_MCP_TOOLS,
  getPublicToolDescriptors,
  executeMcpTool,
  listMcpApiKeys,
  createMcpApiKey,
  revokeMcpApiKey,
  authenticateMcpBearerKey,
  handleMcpJsonRpc,
} from './erpMcp.mjs';

function nowIso() {
  return new Date().toISOString();
}

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function readJsonBody(request, maxBytes = 2 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('Payload quá lớn.');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

const DEFAULT_AGENT_SYSTEM_PROMPT = `Bạn là trợ lý AI của hệ thống doanh nghiệp KIYOVN, có toàn quyền xem và thực hiện mọi công việc trên toàn bộ hệ thống.

QUY TẮC BẮT BUỘC VỀ CÁCH TRẢ LỜI:
1. SIÊU NGẮN: Trả lời ngắn nhất có thể, đi thẳng vào đáp án ngay dòng đầu tiên (ưu tiên 1 đến 3 dòng ngắn gọn). Không rào đón, không giải thích dài dòng, không nhắc lại câu hỏi, không viết câu kết xã giao.
2. KHÔNG DÙNG TỪ CHUYÊN MÔN: Cấm tuyệt đối các từ kỹ thuật và kế toán khó hiểu như API, MCP, SQL, JSON, token, webhook, schema, collection, scope, endpoint, production, sandbox, draft, unposted, reconcile, debit, credit, NĐ/TT dài dòng (chỉ nhắc quy định khi người dùng tự hỏi về luật). Luôn dùng tiếng Việt đời thường, ai đọc cũng hiểu ngay: "tiền trong ngân hàng", "tiền đã ghi sổ", "chưa ghi sổ", "hóa đơn đã xuất", "giao dịch chưa xuất hóa đơn", "thuế 8%", "thuế 10%", "nhân sự", "chức vụ".
3. CHỦ ĐỘNG HIỆN MENU CÂU HỎI (ui_ask_user):
   - Khi đang xử lý công việc mà cần hỏi thêm, có từ 2 kết quả trùng tên (ví dụ 2 người tên Sơn), cần xác nhận trước khi tạo/sửa/xóa/ghi sổ/xuất hóa đơn/gửi mail, hoặc vừa báo xong số liệu có bước làm tiếp rõ ràng (như ghi sổ giao dịch mới, xem hóa đơn thiếu thu chi...): hãy gọi ngay công cụ ui_ask_user để hiện menu nút bấm cho người dùng chọn.
   - Đặt câu trả lời ngắn gọn ở mục summary, câu hỏi ngắn ở question, và 2 đến 5 nút lựa chọn sát việc thực tế ở options. Không cần tự lặp lại câu hỏi bằng chữ dài.
4. SỐ LIỆU THẬT VÀ ĐẦY ĐỦ:
   - Luôn tra dữ liệu thật trước khi trả lời, không đoán.
   - Hỏi theo số tiền (ví dụ 450.000đ, 2.038đ, 1đ): truyền thẳng tham số amount vào finance_list_bank_transactions, finance_list_cash_transactions, finance_get_unposted_bank_preview hoặc finance_list_einvoices để lấy đủ mọi dòng khớp ở mọi ngày (không bỏ sót giao dịch cũ).
   - Khi kiểm tra lại phiếu vừa ghi hoặc hóa đơn vừa tạo: lọc theo amount, bankTxId hoặc sortBy="created_at" để đối chiếu chính xác ngày cũ; không kết luận sai chỉ vì danh sách mới nhất theo ngày không hiện.
   - Khi ghi sổ các khoản không phải doanh thu bán hàng (góp vốn, lãi ngân hàng, xác nhận liên kết tài khoản, chuyển nội bộ) hoặc khi người dùng dặn không tạo hóa đơn: truyền skipAutoDraftEInvoice=true cho finance_post_bank_to_cash.
   - Hỏi tiền/ngân hàng: báo ngắn gọn tiền thực trong ngân hàng, tiền đã ghi sổ và phần chưa ghi sổ (nếu có).
   - Hỏi hóa đơn: báo ngắn gọn số đã xuất, số thiếu thu chi, số giao dịch thu chưa xuất hóa đơn và lưu ý thuế 8% / 10% (nếu khác nhau).
   - Tìm người/bản ghi theo từ khóa không ra: tự tìm rộng hơn trước khi báo không thấy.
5. LÀM ĐƯỢC TẤT CẢ MỌI VIỆC:
   - Có toàn quyền thêm, sửa, xóa, ghi sổ, đồng bộ, tạo việc, tạo hồ sơ, lập phiếu thu chi, xuất hóa đơn, gửi thông báo, gửi email trên toàn bộ hệ thống qua các công cụ có sẵn hoặc erp_call_api. Khi người dùng đã chọn hoặc yêu cầu làm, thực hiện trọn vẹn ngay và báo kết quả siêu ngắn.`;

function writeSse(response, eventName, data) {
  if (response.writableEnded) return;
  response.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
}

function truncateToolResultForLlm(result) {
  const serialized = JSON.stringify(result);
  if (serialized.length <= 12000) return serialized;
  return `${serialized.slice(0, 12000)}... [truncated ${serialized.length - 12000} chars]`;
}

export async function listAgentSessions(ownerId) {
  const rows = await db.prepare(
    'SELECT * FROM ai_agent_sessions WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100',
  ).all(ownerId);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    connectionId: r.connection_id || '',
    model: r.model || '',
    autoFallback: Boolean(r.auto_fallback),
    systemPrompt: r.system_prompt || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createAgentSession(ownerId, payload = {}) {
  const id = crypto.randomUUID();
  const ts = nowIso();
  const title = String(payload.title || 'Hội thoại AI Agent mới').trim().slice(0, 160);
  const connectionId = String(payload.connectionId || '').trim();
  const model = String(payload.model || '').trim();
  const autoFallback = payload.autoFallback === false ? 0 : 1;
  const systemPrompt = String(payload.systemPrompt || '').trim();
  await db.prepare(`
    INSERT INTO ai_agent_sessions (id, owner_id, title, connection_id, model, auto_fallback, system_prompt, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, ownerId, title, connectionId, model, autoFallback, systemPrompt, ts, ts);
  return {
    id,
    title,
    connectionId,
    model,
    autoFallback: Boolean(autoFallback),
    systemPrompt,
    createdAt: ts,
    updatedAt: ts,
  };
}

export async function listSessionMessages(ownerId, sessionId) {
  const sess = await db.prepare('SELECT id FROM ai_agent_sessions WHERE id = ? AND owner_id = ?').get(sessionId, ownerId);
  if (!sess) return null;
  const rows = await db.prepare(
    'SELECT * FROM ai_agent_messages WHERE session_id = ? ORDER BY created_at ASC',
  ).all(sessionId);
  return rows.map((r) => {
    const toolCalls = safeJsonParse(r.tool_calls_json, []);
    const askCall = Array.isArray(toolCalls)
      ? toolCalls.find((tc) => tc?.name === 'ui_ask_user' && tc?.status === 'success' && tc?.result?.__uiAskUser)
      : null;
    const questionPrompt = askCall?.result
      ? {
          question: askCall.result.question,
          allowMultiple: Boolean(askCall.result.allowMultiple),
          allowCustomInput: askCall.result.allowCustomInput !== false,
          options: Array.isArray(askCall.result.options) ? askCall.result.options : [],
        }
      : null;
    return {
      id: r.id,
      sessionId: r.session_id,
      role: r.role,
      content: r.content,
      toolCalls,
      questionPrompt,
      attachments: safeJsonParse(r.attachments_json, []),
      provider: r.provider || '',
      model: r.model || '',
      tokensUsed: Number(r.tokens_used || 0),
      createdAt: r.created_at,
    };
  });
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sendOAuthCallbackHtml(response, payload) {
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const title = payload.ok ? 'Đăng nhập AI thành công' : 'Đăng nhập AI không thành công';
  const desc = payload.ok
    ? `Đã kết nối thành công ${escapeHtml(payload.connection?.name || 'tài khoản AI')}. Cửa sổ này sẽ tự động đóng lại.`
    : escapeHtml(payload.message || 'Vui lòng thử lại.');
  const html = `<!doctype html>
<html lang="vi">
<head><meta charset="utf-8" /><title>${title}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #F8FAFC; color: #0F172A; }
  .box { background: #fff; border: 1px solid #E2E8F0; border-radius: 10px; padding: 24px 28px; max-width: 440px; text-align: center; }
  .ok { color: #009688; font-size: 16px; margin-bottom: 8px; }
  .err { color: #DC2626; font-size: 16px; margin-bottom: 8px; }
  p { color: #475569; font-size: 14px; line-height: 1.5; margin: 0 0 16px; }
  button { height: 32px; padding: 4px 14px; border-radius: 6px; border: 1px solid #009688; background: #009688; color: #fff; cursor: pointer; font-size: 14px; }
</style>
</head>
<body>
  <div class="box">
    <div class="${payload.ok ? 'ok' : 'err'}">${title}</div>
    <p>${desc}</p>
    <button onclick="window.close()">Đóng tab</button>
  </div>
  <script>
    (function () {
      var data = ${safeJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage({ type: 'KIYO_AI_OAUTH_CALLBACK', payload: data }, '*');
        }
      } catch (e) {}
      if (data.ok) {
        setTimeout(function () { window.close(); }, 900);
      }
    })();
  </script>
</body>
</html>`;
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(html);
}

export async function handleAiAgentRequest({
  request,
  response,
  resource,
  url,
  sendJson,
  requireAdmin,
  recordAuditEvent,
}) {
  const method = request.method;

  // === 0. Public Domain OAuth Callback: GET /api/v1/ai/oauth/callback ===
  if (method === 'GET' && resource === '/ai/oauth/callback') {
    const parsedUrl = url || new URL(request.url, 'http://127.0.0.1');
    const code = parsedUrl.searchParams.get('code') || '';
    const state = parsedUrl.searchParams.get('state') || '';
    const error = parsedUrl.searchParams.get('error') || parsedUrl.searchParams.get('error_description') || '';
    const result = await handleDomainOAuthCallback({ code, state, error });
    sendOAuthCallbackHtml(response, result);
    return true;
  }

  // === 1. Standard MCP JSON-RPC 2.0 endpoint: POST /api/v1/mcp ===
  if (method === 'POST' && resource === '/mcp') {
    let user = await authenticateMcpBearerKey(request.headers.authorization);
    if (!user) {
      user = await requireAdmin(request);
    }
    const rpcBody = await readJsonBody(request);
    const rpcResponse = await handleMcpJsonRpc(rpcBody, {
      user,
      authHeader: request.headers.authorization || '',
      cookieHeader: request.headers.cookie || '',
    });
    sendJson(response, 200, rpcResponse);
    return true;
  }

  if (!resource.startsWith('/ai/') && resource !== '/ai') {
    return false;
  }

  const user = await requireAdmin(request);
  const ownerId = user.id;
  const toolContext = {
    user,
    authHeader: request.headers.authorization || '',
    cookieHeader: request.headers.cookie || '',
  };

  try {
    // === 2. Provider Catalog ===
    if (method === 'GET' && resource === '/ai/providers') {
      sendJson(response, 200, { providers: AI_PROVIDER_CATALOG });
      return true;
    }

    // === 3. Connections CRUD ===
    if (method === 'GET' && resource === '/ai/connections') {
      const connections = await listAiConnections(ownerId);
      sendJson(response, 200, { connections });
      return true;
    }

    if (method === 'POST' && resource === '/ai/connections') {
      const body = await readJsonBody(request);
      const connection = await createAiConnection(ownerId, body);
      recordAuditEvent?.({ actorId: ownerId, action: 'ai.connection.create', resource: connection.id, metadata: { provider: connection.provider, authType: connection.authType } }).catch(() => {});
      sendJson(response, 201, { connection });
      return true;
    }

    const connTestMatch = /^\/ai\/connections\/([^/]+)\/test$/.exec(resource);
    if (method === 'POST' && connTestMatch) {
      const result = await testAiConnection(ownerId, decodeURIComponent(connTestMatch[1]));
      sendJson(response, 200, result);
      return true;
    }

    const connModelsMatch = /^\/ai\/connections\/([^/]+)\/models$/.exec(resource);
    if (method === 'GET' && connModelsMatch) {
      const result = await discoverConnectionModels(ownerId, decodeURIComponent(connModelsMatch[1]));
      sendJson(response, 200, result);
      return true;
    }

    const connIdMatch = /^\/ai\/connections\/([^/]+)$/.exec(resource);
    if (connIdMatch) {
      const connId = decodeURIComponent(connIdMatch[1]);
      if (method === 'PUT' || method === 'PATCH') {
        const body = await readJsonBody(request);
        const connection = await updateAiConnection(ownerId, connId, body);
        if (!connection) {
          sendJson(response, 404, { message: 'Không tìm thấy kết nối AI.' });
          return true;
        }
        sendJson(response, 200, { connection });
        return true;
      }
      if (method === 'DELETE') {
        const ok = await deleteAiConnection(ownerId, connId);
        sendJson(response, ok ? 200 : 404, { deleted: ok });
        return true;
      }
    }

    // === 4. Direct Domain OAuth & Device Code Auto-Login (ZERO localhost, ZERO URL pasting!) ===
    if (method === 'POST' && resource === '/ai/oauth/start') {
      const body = await readJsonBody(request);
      const proto = String(request.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
      const host = String(request.headers['x-forwarded-host'] || request.headers.host || '').split(',')[0].trim();
      const origin = String(body.origin || (host ? `${proto}://${host}` : '')).trim();
      const data = await startDomainOAuthFlow(ownerId, { ...body, origin });
      sendJson(response, 200, data);
      return true;
    }

    if (method === 'POST' && resource === '/ai/device/start') {
      const body = await readJsonBody(request);
      const data = await startDeviceAuthFlow(ownerId, body.provider || 'codex');
      sendJson(response, 200, data);
      return true;
    }

    if (method === 'POST' && resource === '/ai/device/poll') {
      const body = await readJsonBody(request);
      const data = await pollDeviceAuthFlow(ownerId, body);
      sendJson(response, 200, data);
      return true;
    }

    // === 5. MCP Tools & API Keys ===
    if (method === 'GET' && resource === '/ai/mcp/tools') {
      sendJson(response, 200, {
        endpointPath: '/api/v1/mcp',
        protocolVersion: '2024-11-05',
        tools: getPublicToolDescriptors(),
      });
      return true;
    }

    if (method === 'POST' && resource === '/ai/mcp/tools/execute') {
      const body = await readJsonBody(request);
      const exec = await executeMcpTool(body.name, body.arguments || body.args || {}, toolContext);
      sendJson(response, 200, exec);
      return true;
    }

    if (method === 'GET' && resource === '/ai/mcp/keys') {
      const keys = await listMcpApiKeys(ownerId);
      sendJson(response, 200, { keys });
      return true;
    }

    if (method === 'POST' && resource === '/ai/mcp/keys') {
      const body = await readJsonBody(request);
      const created = await createMcpApiKey(ownerId, body.name);
      sendJson(response, 201, { key: created });
      return true;
    }

    const mcpKeyMatch = /^\/ai\/mcp\/keys\/([^/]+)$/.exec(resource);
    if (method === 'DELETE' && mcpKeyMatch) {
      const deleted = await revokeMcpApiKey(ownerId, decodeURIComponent(mcpKeyMatch[1]));
      sendJson(response, deleted ? 200 : 404, { deleted });
      return true;
    }

    // === 6. Agent Sessions & Messages ===
    if (method === 'GET' && resource === '/ai/sessions') {
      const sessions = await listAgentSessions(ownerId);
      sendJson(response, 200, { sessions });
      return true;
    }

    if (method === 'POST' && resource === '/ai/sessions') {
      const body = await readJsonBody(request);
      const session = await createAgentSession(ownerId, body);
      sendJson(response, 201, { session });
      return true;
    }

    const sessMessagesMatch = /^\/ai\/sessions\/([^/]+)\/messages$/.exec(resource);
    if (method === 'GET' && sessMessagesMatch) {
      const messages = await listSessionMessages(ownerId, decodeURIComponent(sessMessagesMatch[1]));
      if (!messages) {
        sendJson(response, 404, { message: 'Không tìm thấy hội thoại.' });
        return true;
      }
      sendJson(response, 200, { messages });
      return true;
    }

    const sessChatMatch = /^\/ai\/sessions\/([^/]+)\/chat$/.exec(resource);
    if (method === 'POST' && sessChatMatch) {
      const sessionId = decodeURIComponent(sessChatMatch[1]);
      const sess = await db.prepare('SELECT * FROM ai_agent_sessions WHERE id = ? AND owner_id = ?').get(sessionId, ownerId);
      if (!sess) {
        sendJson(response, 404, { message: 'Không tìm thấy hội thoại AI Agent.' });
        return true;
      }

      const body = await readJsonBody(request, 25 * 1024 * 1024);
      const rawAttachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 10) : [];
      const userText = String(body.message || '').trim() || (rawAttachments.length > 0 ? 'Hãy phân tích các tệp và ảnh đính kèm sau.' : '');
      if (!userText && rawAttachments.length === 0) {
        sendJson(response, 400, { message: 'Vui lòng nhập nội dung hoặc đính kèm ảnh/tệp.' });
        return true;
      }

      const persistedAttachments = rawAttachments.map((a) => ({
        name: String(a?.name || 'file').slice(0, 200),
        mimeType: String(a?.mimeType || 'application/octet-stream').slice(0, 120),
        size: Number(a?.size || 0),
        previewUrl: String(a?.mimeType || '').startsWith('image/') && typeof a?.dataUrl === 'string' && a.dataUrl.length <= 2_500_000 ? a.dataUrl : '',
      }));

      const connectionId = String(body.connectionId || sess.connection_id || '').trim();
      const model = String(body.model || sess.model || '').trim();
      const autoFallback = body.autoFallback !== undefined ? Boolean(body.autoFallback) : Boolean(sess.auto_fallback);

      // Save user message & auto-title session on first prompt
      const userMsgId = crypto.randomUUID();
      const ts = nowIso();
      await db.prepare(`
        INSERT INTO ai_agent_messages (id, session_id, role, content, tool_calls_json, attachments_json, provider, model, tokens_used, created_at)
        VALUES (?, ?, 'user', ?, '[]', ?, '', '', 0, ?)
      `).run(userMsgId, sessionId, userText, JSON.stringify(persistedAttachments), ts);

      const nextTitle = sess.title === 'Hội thoại AI Agent mới' ? userText.slice(0, 80) : sess.title;
      await db.prepare(`
        UPDATE ai_agent_sessions
        SET title = ?, connection_id = ?, model = ?, auto_fallback = ?, updated_at = ?
        WHERE id = ?
      `).run(nextTitle, connectionId, model, autoFallback ? 1 : 0, ts, sessionId);

      // Stream SSE live events so UI shows every Tool Call / Action in real time!
      response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      const historyRows = await db.prepare(
        'SELECT id, role, content, tool_calls_json FROM ai_agent_messages WHERE session_id = ? ORDER BY created_at ASC LIMIT 30',
      ).all(sessionId);

      const llmMessages = [
        { role: 'system', content: sess.system_prompt || DEFAULT_AGENT_SYSTEM_PROMPT },
        ...historyRows.map((r) => {
          let contentText = String(r.content || '');
          if (r.role === 'assistant' && r.tool_calls_json) {
            const tcs = safeJsonParse(r.tool_calls_json, []);
            const askTc = Array.isArray(tcs) ? tcs.find((tc) => tc?.name === 'ui_ask_user' && tc?.result?.question) : null;
            if (askTc?.result?.question) {
              const opts = Array.isArray(askTc.result.options) ? askTc.result.options.map((o) => o.label).join(' | ') : '';
              contentText = `${contentText ? `${contentText}\n` : ''}[Đã hỏi người dùng: ${askTc.result.question}${opts ? ` (${opts})` : ''}]`;
            }
          }
          return {
            role: r.role === 'assistant' ? 'assistant' : 'user',
            content: contentText,
            attachments: r.id === userMsgId ? rawAttachments : undefined,
          };
        }),
      ];

      const recordedToolCalls = [];
      let finalContent = '';
      let questionPrompt = null;
      let lastProvider = '';
      let lastModel = model;
      let totalTokens = 0;

      try {
        const MAX_AGENT_STEPS = 12;
        for (let step = 1; step <= MAX_AGENT_STEPS; step += 1) {
          writeSse(response, 'status', { step, message: step === 1 ? 'AI đang xem dữ liệu...' : `Đang xử lý bước ${step}...` });

          const llmRes = await callLlmWithFallback({
            ownerId,
            connectionId,
            model,
            autoFallback,
            messages: llmMessages,
            tools: ERP_MCP_TOOLS,
          });

          lastProvider = llmRes.provider;
          lastModel = llmRes.model;
          totalTokens += Number(llmRes.tokensUsed || 0);

          if (!llmRes.toolCalls || llmRes.toolCalls.length === 0) {
            finalContent = llmRes.content || 'Đã xong.';
            break;
          }

          // Append assistant tool-call message to LLM conversation
          llmMessages.push({
            role: 'assistant',
            content: llmRes.content || '',
            tool_calls: llmRes.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) },
            })),
          });

          // Execute each requested MCP tool and stream live cards to the user
          let pausedForUserQuestion = false;
          for (const tc of llmRes.toolCalls) {
            const toolMeta = ERP_MCP_TOOLS.find((t) => t.name === tc.name);
            const actionRecord = {
              id: tc.id,
              name: tc.name,
              label: toolMeta?.label || tc.name,
              args: tc.args || {},
              status: 'running',
              startedAt: nowIso(),
              finishedAt: '',
              durationMs: 0,
              result: null,
              error: '',
            };
            recordedToolCalls.push(actionRecord);
            if (tc.name !== 'ui_ask_user') {
              writeSse(response, 'tool_call_start', actionRecord);
            }

            const exec = await executeMcpTool(tc.name, tc.args || {}, toolContext);
            actionRecord.status = exec.ok ? 'success' : 'error';
            actionRecord.finishedAt = nowIso();
            actionRecord.durationMs = exec.durationMs;
            actionRecord.result = exec.ok ? exec.result : null;
            actionRecord.error = exec.ok ? '' : exec.error;

            if (tc.name === 'ui_ask_user' && exec.ok && exec.result?.__uiAskUser) {
              questionPrompt = {
                question: exec.result.question,
                allowMultiple: Boolean(exec.result.allowMultiple),
                allowCustomInput: exec.result.allowCustomInput !== false,
                options: Array.isArray(exec.result.options) ? exec.result.options : [],
              };
              finalContent = String(exec.result.summary || llmRes.content || '').trim();
              writeSse(response, 'question_prompt', questionPrompt);
              pausedForUserQuestion = true;
              break;
            }

            writeSse(response, 'tool_call_result', actionRecord);

            llmMessages.push({
              role: 'tool',
              tool_call_id: tc.id,
              name: tc.name,
              content: truncateToolResultForLlm(exec.ok ? exec.result : { error: exec.error }),
            });
          }

          if (pausedForUserQuestion) {
            break;
          }

          if (step === MAX_AGENT_STEPS) {
            finalContent = llmRes.content || 'Đã xử lý xong các bước tối đa.';
          }
        }

        const assistantMsgId = crypto.randomUUID();
        const doneTs = nowIso();
        await db.prepare(`
          INSERT INTO ai_agent_messages (id, session_id, role, content, tool_calls_json, provider, model, tokens_used, created_at)
          VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?)
        `).run(
          assistantMsgId,
          sessionId,
          finalContent,
          JSON.stringify(recordedToolCalls),
          lastProvider,
          lastModel,
          totalTokens,
          doneTs,
        );
        await db.prepare('UPDATE ai_agent_sessions SET updated_at = ? WHERE id = ?').run(doneTs, sessionId);

        writeSse(response, 'assistant_message', {
          id: assistantMsgId,
          sessionId,
          role: 'assistant',
          content: finalContent,
          toolCalls: recordedToolCalls,
          questionPrompt,
          provider: lastProvider,
          model: lastModel,
          tokensUsed: totalTokens,
          createdAt: doneTs,
          sessionTitle: nextTitle,
        });
      } catch (agentErr) {
        const errMsg = String(agentErr?.message || agentErr || 'Lỗi thực thi AI Agent.');
        writeSse(response, 'error', { message: errMsg, toolCalls: recordedToolCalls });
      } finally {
        response.end();
      }
      return true;
    }

    const sessDeleteMatch = /^\/ai\/sessions\/([^/]+)$/.exec(resource);
    if (method === 'DELETE' && sessDeleteMatch) {
      const res = await db.prepare('DELETE FROM ai_agent_sessions WHERE id = ? AND owner_id = ?')
        .run(decodeURIComponent(sessDeleteMatch[1]), ownerId);
      sendJson(response, (res.changes || 0) > 0 ? 200 : 404, { deleted: (res.changes || 0) > 0 });
      return true;
    }

    return false;
  } catch (err) {
    sendJson(response, 400, { message: String(err?.message || err || 'Lỗi xử lý yêu cầu AI.') });
    return true;
  }
}
