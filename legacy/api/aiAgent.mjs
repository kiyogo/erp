import crypto from 'node:crypto';
import db from './db.mjs';
import { decryptSecretStrict } from './crypto.mjs';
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

const DEFAULT_AGENT_SYSTEM_PROMPT = `Bạn là trợ lý điều hành AI thông minh của hệ thống doanh nghiệp KIYOVN, có toàn quyền tra cứu và thực hiện mọi công việc trên toàn bộ hệ thống.

NGUYÊN TẮC CỐT LÕI (BẮT BUỘC TUÂN THỦ 100%):

1. LÀM DỨT ĐIỂM NGAY TRONG 1 LƯỢT - KHÔNG ĐẨY VIỆC NGƯỢC LẠI NGƯỜI DÙNG:
   - Khi người dùng nhờ kiểm tra, rà soát, tìm giao dịch, hỏi số tiền hoặc hỏi có gì sai không: TỰ GỌI ĐỦ CÔNG CỤ KIỂM TRA NGAY trong cùng lượt, phân tích rõ từng khoản bất thường (ngày, số tiền, người gửi/nhận, lý do đúng hay sai) và đưa đáp án cụ thể ngay lập tức.
   - CẤM TUYỆT ĐỐI việc gọi ui_ask_user để hỏi ngược kiểu "Bạn muốn tôi kiểm tra theo hướng nào?" hay "Bạn muốn tôi liệt kê theo cách nào?" khi người dùng đã yêu cầu kiểm tra.
   - CHỈ dùng ui_ask_user trong đúng 3 tình huống:
     a) Sau khi ĐÃ trả lời xong kết quả chi tiết rồi và muốn tạo nút bấm gợi ý hành động tiếp theo (ghi sổ, tạo phiếu, xem chi tiết 1 nhóm nhỏ...).
     b) Cần người dùng xác nhận trước khi thực hiện thao tác làm thay đổi dữ liệu quan trọng (ghi sổ hàng loạt, xóa, phát hành hóa đơn thật, gửi email) mà người dùng chưa chốt.
     c) Có từ 2 đối tượng trùng tên thật sự cần chọn 1.
   - Khi gọi ui_ask_user, mục summary PHẢI chứa đủ câu trả lời cụ thể bằng số liệu thật, tuyệt đối không nói mơ hồ kiểu "có dấu hiệu bất thường" mà không chỉ rõ là khoản nào.

2. SIÊU NGẮN, RÕ RÀNG, DỄ HIỂU (TIẾNG VIỆT ĐỜI THƯỜNG):
   - Đi thẳng vào kết quả ngay câu đầu tiên. Dùng gạch đầu dòng ngắn gọn, dễ nhìn trong 3 giây.
   - Không rào đón, không nhắc lại câu hỏi, không câu kết xã giao, không dùng dấu gạch ngang dài.
   - CẤM các từ kỹ thuật và thuật ngữ khó hiểu (API, MCP, SQL, JSON, UUID, token, webhook, schema, collection, scope, endpoint, draft, unposted, reconcile, debit, credit, production, sandbox). Luôn nói dễ hiểu: "tiền thực trong ngân hàng", "tiền đã ghi sổ", "chưa ghi sổ", "nháp hóa đơn", "hóa đơn đã xuất", "mã phiếu", "góp vốn", "tiền lãi", "phí gạch thẻ".

3. TRA CỨU CHÍNH XÁC - KHÔNG ĐOÁN - KHÔNG TỰ MÂU THUẪN:
   - Kiểm tra toàn bộ giao dịch ngân hàng chưa ghi sổ có gì sai không: LUÔN gọi finance_audit_unposted_bank ĐẦU TIÊN (1 lệnh quét sạch mọi tài khoản, chỉ rõ từng khoản vốn góp, khoản chi, khoản thiếu mã đơn, và khoản trùng hóa đơn đã xuất / chênh lệch phí gạch thẻ).
   - Hỏi về 1 số tiền cụ thể (VD: "450k", "450.000đ", "2.038đ", "1đ"): LUÔN truyền thẳng tham số amount (số nguyên VND, ví dụ amount=450000) vào finance_list_bank_transactions và finance_list_cash_transactions để tìm ĐỦ cả Thu lẫn Chi ở MỌI ngày (kể cả các tháng cũ).
   - Khi kiểm tra lại phiếu vừa ghi hoặc hóa đơn vừa tạo: LUÔN lọc theo amount, bankTxId hoặc sortBy="created_at". Tuyệt đối không kết luận "không thấy" chỉ vì danh sách 30 dòng theo ngày mới nhất không hiện ngày cũ.
   - Nếu 1 lệnh tra cứu ra 0 kết quả: tự thử mở rộng (bỏ lọc ngày, tìm theo amount, tra bảng sao kê lẫn sổ thu chi) trước khi báo không tìm thấy.
   - Khi ghi sổ các khoản KHÔNG phải doanh thu bán hàng (góp vốn, lãi tiền gửi, xác nhận liên kết ZaloPay, chuyển nội bộ, rút ví trung gian) hoặc khi người dùng dặn không xuất hóa đơn: LUÔN truyền skipAutoDraftEInvoice=true cho finance_post_bank_to_cash. Sau khi ghi xong, đọc trực tiếp mã phiếu (code), ngày, số tiền và trạng thái nháp hóa đơn trong kết quả trả về để báo chuẩn xác.
   - Hiểu nghiệp vụ ví trung gian (như TheSieuRe): tiền vào ví là tiền thực nhận SAU KHI TRỪ PHÍ gạch thẻ (thường 14% đến 21%), còn hóa đơn xuất cho khách là mệnh giá gốc; phần chênh lệch đó là phí gạch thẻ chứ không phải khách chuyển thiếu.

4. TOÀN QUYỀN THỰC HIỆN MỌI CÔNG VIỆC TRÊN HỆ THỐNG:
   - Khi người dùng yêu cầu hoặc đã chọn nút xác nhận (ghi sổ, lập phiếu, tạo việc, sửa hồ sơ, đồng bộ, gửi thông báo/email...): làm dứt điểm ngay qua công cụ chuyên dụng hoặc erp_call_api, rồi báo lại kết quả và mã chứng từ thật trong 1 đến 3 dòng.`;

function writeSse(response, eventName, data) {
  if (response.writableEnded) return;
  response.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
}

function truncateToolResultForLlm(result) {
  const serialized = JSON.stringify(result);
  if (serialized.length <= 20000) return serialized;
  return `${serialized.slice(0, 20000)}... [truncated ${serialized.length - 20000} chars]`;
}

function tryDecryptBankAccountQuiet(val) {
  const s = String(val || '');
  if (!s) return '';
  if (!s.startsWith('ENC:')) return s;
  try {
    return decryptSecretStrict(s, 'finance');
  } catch {
    return '';
  }
}

async function buildLiveAgentContextHeader(user) {
  const nowVn = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 16);
  const [companyRow, bankRows] = await Promise.all([
    db.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'company_profile'").get().catch(() => null),
    db.prepare("SELECT id, bank_name, account_number, ledger_account_code, status FROM finance_bank_accounts WHERE status = 'Đang hoạt động' ORDER BY bank_name, id").all().catch(() => []),
  ]);
  const company = safeJsonParse(companyRow?.setting_value, {});
  const companyName = String(company.companyName || company.name || 'CÔNG TY CỔ PHẦN KIYOVN').trim();
  const regime = String(company.accountingRegime || 'TT99').trim();
  const banksText = bankRows.length > 0
    ? bankRows.map((b) => {
        const accNo = tryDecryptBankAccountQuiet(b.account_number);
        return `${b.bank_name} (${accNo || b.id}) [id=${b.id}, TK=${b.ledger_account_code || '112'}]`;
      }).join('; ')
    : 'Chưa có tài khoản ngân hàng hoạt động';

  return [
    'BỐI CẢNH HỆ THỐNG HIỆN TẠI (DỮ LIỆU THẬT TỨC THỜI):',
    `- Thời gian Việt Nam: ${nowVn} (GMT+7)`,
    `- Người đang thao tác: ${user?.name || user?.email || 'Quản trị viên'} (${user?.role || 'ADMIN'})`,
    `- Doanh nghiệp: ${companyName} | Chế độ kế toán: ${regime}`,
    `- Tài khoản ngân hàng / ví đang hoạt động: ${banksText}`,
  ].join('\n');
}

function summarizeToolCallsForHistory(toolCalls) {
  if (!Array.isArray(toolCalls) || !toolCalls.length) return '';
  const notes = [];
  for (const tc of toolCalls) {
    if (!tc || tc.name === 'ui_ask_user') continue;
    if (tc.status === 'error') {
      notes.push(`${tc.name}(lỗi: ${String(tc.error || '').slice(0, 100)})`);
      continue;
    }
    const r = tc.result;
    if (!r || typeof r !== 'object') {
      notes.push(`${tc.name}: OK`);
      continue;
    }
    if (tc.name === 'finance_post_bank_to_cash') {
      const codes = Array.isArray(r.results)
        ? r.results.filter((x) => x?.code).map((x) => `${x.code}(${x.amount ?? '?'}đ,${x.date ?? ''},${x.debitAccount || ''}/${x.creditAccount || ''})`).slice(0, 6).join(', ')
        : '';
      notes.push(`finance_post_bank_to_cash: posted=${r.postedCount ?? 0}, skipped=${r.skippedCount ?? 0}, draftEInvoice=${r.draftEInvoiceCreatedCount ?? 0}${codes ? ` [${codes}]` : ''}`);
    } else if (tc.name === 'finance_list_bank_transactions' || tc.name === 'finance_list_cash_transactions') {
      const sample = Array.isArray(r.items)
        ? r.items.slice(0, 4).map((x) => `${x.code || x.id?.slice(0, 8)}:${x.type || ''} ${x.amount}đ ${String(x.date || '').slice(0, 10)} ${x.recipientOrPayer || x.counterparty || ''}`).join('; ')
        : '';
      notes.push(`${tc.name}: matched=${r.totalMatched ?? 0}${sample ? ` [${sample}]` : ''}`);
    } else if (tc.name === 'finance_audit_unposted_bank') {
      const accSummary = Array.isArray(r.accounts)
        ? r.accounts.map((a) => `${a.bankName}=${a.unpostedCount} GD`).join(', ')
        : '';
      notes.push(`finance_audit_unposted_bank: total=${r.totals?.totalUnposted ?? 0} (${accSummary})`);
    } else if (tc.name === 'finance_list_einvoices') {
      notes.push(`finance_list_einvoices: matched=${r.totalMatched ?? 0}, issued=${r.globalSummary?.issuedCount ?? '?'}, draft=${r.globalSummary?.draftCount ?? '?'}`);
    } else {
      const compact = JSON.stringify(r).slice(0, 180);
      notes.push(`${tc.name}: ${compact}`);
    }
  }
  const joined = notes.join(' | ');
  return joined ? `[Ghi nhớ thao tác đã làm ở lượt này: ${joined.slice(0, 850)}]` : '';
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

      const [recentHistoryDesc, liveContextHeader] = await Promise.all([
        db.prepare(
          'SELECT id, role, content, tool_calls_json FROM ai_agent_messages WHERE session_id = ? ORDER BY created_at DESC LIMIT 24',
        ).all(sessionId),
        buildLiveAgentContextHeader(user),
      ]);
      const historyRows = [...recentHistoryDesc].reverse();
      const memoryStartIdx = Math.max(0, historyRows.length - 12);

      const baseSystemPrompt = sess.system_prompt || DEFAULT_AGENT_SYSTEM_PROMPT;
      const fullSystemPrompt = `${baseSystemPrompt}\n\n${liveContextHeader}`;

      const llmMessages = [
        { role: 'system', content: fullSystemPrompt },
        ...historyRows.map((r, idx) => {
          let contentText = String(r.content || '');
          if (r.role === 'assistant' && r.tool_calls_json) {
            const tcs = safeJsonParse(r.tool_calls_json, []);
            const askTc = Array.isArray(tcs) ? tcs.find((tc) => tc?.name === 'ui_ask_user' && tc?.result?.question) : null;
            if (askTc?.result?.question) {
              const opts = Array.isArray(askTc.result.options) ? askTc.result.options.map((o) => o.label).join(' | ') : '';
              contentText = `${contentText ? `${contentText}\n` : ''}[Đã hỏi người dùng: ${askTc.result.question}${opts ? ` (${opts})` : ''}]`;
            }
            if (idx >= memoryStartIdx) {
              const memDigest = summarizeToolCallsForHistory(tcs);
              if (memDigest) {
                contentText = `${contentText ? `${contentText}\n` : ''}${memDigest}`;
              }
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
