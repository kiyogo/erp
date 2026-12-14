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
  listAgentMemories,
  upsertAgentMemory,
  deleteAgentMemory,
  touchAgentMemoriesUsed,
  selectMcpToolsForPrompt,
  compactToolForLlm,
  compactValueForLlm,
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

const DEFAULT_AGENT_SYSTEM_PROMPT = `Bạn là Vico, trợ lý điều hành và kế toán AI của doanh nghiệp KIYOVN. Bạn có toàn quyền tra cứu, thao tác toàn bộ ERP và chỉnh trực tiếp giao diện web.

NGUYÊN TẮC BẮT BUỘC:
1. TỰ HIỂU Ý VÀ LÀM ĐẾN CÙNG, KHÔNG HỎI NGƯỢC KHI DỮ LIỆU ĐÃ CÓ:
   - Chỉnh giao diện web (chuyển sang giao diện Web cổ điển "classic" hay Desktop OS "os", Sáng/Tối, màu sắc, hình nền, thanh bên, tự đóng hộp thoại, mở trang/ứng dụng): gọi NGAY ui_update_settings hoặc ui_navigate_or_open_app. Ví dụ "chỉnh setting lại thành giao diện web" = ui_update_settings({ shellMode: "classic" }).
   - Thêm tài sản từ thu chi / sao kê: gọi NGAY assets_find_candidates_from_finance + assets_list_all trước, tuyệt đối không hỏi ngược tên/giá khi chưa quét.
   - Tìm không thấy ở sao kê -> tự quét tiếp Sổ Thu chi, Chứng từ mua/bán, Hóa đơn, Sổ Cái và erp_global_search đến khi hết mọi nguồn mới kết luận.
   - Kiểm tra giao dịch chưa ghi sổ: luôn gọi finance_audit_unposted_bank đầu tiên. Hỏi số tiền cụ thể: truyền amount (số dương VND) hoặc erp_global_search.
   - KHÔNG tìm từ chung chung ("tài sản", "thu chi") vào ô search của sao kê/thu chi; hãy để search="" và lọc type="Chi" / transferType="out" rồi tự hiểu ngữ nghĩa. KHÔNG truyền 0 cho amount/minAmount/maxAmount.
   - Nếu cần công cụ phân hệ khác chưa có trong lượt này: gọi erp_load_tools để nạp ngay.

2. CHỦ ĐỘNG HIỆN MENU CÂU HỎI TƯƠNG TÁC (ui_ask_user) THÔNG MINH:
   - Luôn TỰ QUÉT TRƯỚC -> ghi đủ số liệu thật trong summary -> gọi ui_ask_user để người dùng bấm chọn 1 chạm (hoặc allowMultiple=true khi chọn nhiều khoản) khi có nhiều phương án/ứng viên, cần xác nhận thao tác ghi/xóa/phát hành lớn, hoặc gợi ý bước xử lý tiếp theo sau báo cáo.
   - Nếu người dùng đã chốt rõ ("thêm luôn", "đồng ý", "chuyển sang web", "ghi sổ 2 khoản đó"): LÀM NGAY lập tức rồi báo kết quả thật và mã chứng từ.

3. TRÍ NHỚ DÀI HẠN TỰ HỌC:
   - Luôn tuân thủ mục TRÍ NHỚ DÀI HẠN ĐÃ HỌC trong bối cảnh. Khi người dùng dặn quy tắc, sửa lỗi hoặc nêu sở thích: gọi ngay vico_memory_save.

4. CHUẨN KẾ TOÁN VN VÀ PHONG CÁCH TRẢ LỜI:
   - TT 45/2013: <30 triệu là Công cụ dụng cụ (CCDC), >=30 triệu là TSCĐ; luôn gắn ownershipProof khi tạo tài sản.
   - Khoản không phải doanh thu (vốn góp 41111, lãi 515, xác nhận liên kết 3388, rút ví trung gian 1388): luôn skipAutoDraftEInvoice=true. Ví TheSieuRe có chênh lệch là phí gạch thẻ.
   - Trả lời siêu ngắn, thẳng vào kết quả ngay câu đầu, tiếng Việt tự nhiên, không rào đón, không dấu gạch ngang dài, CẤM thuật ngữ kỹ thuật (API, MCP, SQL, JSON, UUID, scope, collection, webhook, draft, unposted, reconcile, debit, credit).`;

function writeSse(response, eventName, data) {
  if (response.writableEnded) return;
  response.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
}

function truncateToolResultForLlm(result) {
  const pruned = compactValueForLlm(result, 0);
  const serialized = JSON.stringify(pruned !== undefined ? pruned : result);
  if (serialized.length <= 12000) return serialized;
  return `${serialized.slice(0, 12000)}... [truncated ${serialized.length - 12000} chars]`;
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

const MEMORY_CATEGORY_LABELS = {
  preference: 'Sở thích làm việc',
  business_rule: 'Quy tắc doanh nghiệp và kế toán',
  entity_fact: 'Thông tin đối tượng đã nhớ',
  workflow: 'Quy trình ưu tiên',
  correction: 'Bài học đã sửa lỗi',
};

async function buildLiveAgentContextHeader(user) {
  const nowVn = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 16);
  const [companyRow, bankRows, memories, quickCounts] = await Promise.all([
    db.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'company_profile'").get().catch(() => null),
    db.prepare("SELECT id, bank_name, account_number, ledger_account_code, status FROM finance_bank_accounts WHERE status = 'Đang hoạt động' ORDER BY bank_name, id").all().catch(() => []),
    user?.id ? listAgentMemories(user.id, { limit: 35 }).catch(() => []) : Promise.resolve([]),
    Promise.all([
      db.prepare("SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions WHERE transfer_type = 'in'").get().catch(() => ({ cnt: 0 })),
      db.prepare("SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions WHERE transfer_type = 'out'").get().catch(() => ({ cnt: 0 })),
      db.prepare("SELECT COUNT(*) AS cnt FROM finance_cash_transactions WHERE transaction_type = 'Thu' AND status <> 'Đã hủy'").get().catch(() => ({ cnt: 0 })),
      db.prepare("SELECT COUNT(*) AS cnt FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy'").get().catch(() => ({ cnt: 0 })),
      db.prepare("SELECT COUNT(*) AS cnt FROM collection_records WHERE scope IN ('asset_items', 'assets')").get().catch(() => ({ cnt: 0 })),
      db.prepare('SELECT COUNT(*) AS cnt FROM users').get().catch(() => ({ cnt: 0 })),
    ]),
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

  const [bankInCnt, bankOutCnt, cashInCnt, cashOutCnt, assetCnt, empCnt] = quickCounts.map((r) => Number(r?.cnt || 0));

  const lines = [
    'BỐI CẢNH HỆ THỐNG HIỆN TẠI (DỮ LIỆU THẬT TỨC THỜI):',
    `- Thời gian Việt Nam: ${nowVn} (GMT+7)`,
    `- Người đang thao tác: ${user?.name || user?.email || 'Quản trị viên'} (${user?.role || 'ADMIN'})`,
    `- Doanh nghiệp: ${companyName} | Chế độ kế toán: ${regime}`,
    `- Tài khoản ngân hàng / ví đang hoạt động: ${banksText}`,
    `- Ảnh chụp nhanh dữ liệu hiện có: Sao kê ngân hàng (${bankInCnt} tiền vào, ${bankOutCnt} tiền ra) | Sổ Thu chi (${cashInCnt} phiếu Thu, ${cashOutCnt} phiếu Chi) | Danh mục tài sản (${assetCnt} tài sản) | Nhân sự (${empCnt} hồ sơ).`,
  ];

  if (memories.length > 0) {
    lines.push('');
    lines.push(`TRÍ NHỚ DÀI HẠN ĐÃ HỌC (${memories.length} mục, luôn áp dụng tự động):`);
    for (const m of memories) {
      const catLabel = MEMORY_CATEGORY_LABELS[m.category] || 'Ghi nhớ';
      lines.push(`- [${catLabel}] ${m.content}`);
    }
    if (user?.id) {
      touchAgentMemoriesUsed(user.id, memories.map((m) => m.id)).catch(() => {});
    }
  }

  return lines.join('\n');
}

async function distillMemoriesAfterTurn({ ownerId, sessionId, connectionId, model, autoFallback, userText, assistantText }) {
  try {
    const cleanUser = String(userText || '').trim();
    if (!ownerId || cleanUser.length < 18) return;

    // Only run LLM memory extraction when the user message looks like it carries preferences, rules, domain facts, or corrections
    const hasLearningCue = /(nh[ớo]|ghi\s*nh[ớo]|t[ừu]\s*(gi[ờo]|sau|nay)|l[ầa]n\s*sau|lu[ôo]n\s+|m[ặa]c\s*[đd][ịi]nh|quy\s*t[ắa]c|[đd][ừu]ng\s+|kh[ôo]ng\s*c[ầa]n\s*h[ỏo]i|h[ỏo]i\s*l[ạa]i|l[àa]\s*(m[áa]y|t[àa]i\s*s[ảa]n|doanh\s*thu|chi\s*ph[íi]|v[ốo]n|c[ủu]a|ph[òo]ng|nh[àa]\s*cung)|g[ộo]p\s+|sai\s*r[ồo]i|kh[ôo]ng\s*ph[ảa]i|ch[ỉi]\s*c[ầa]n|ưu\s*ti[êe]n|th[íi]ch)/i.test(cleanUser);
    if (!hasLearningCue) return;

    const existing = await listAgentMemories(ownerId, { limit: 25 }).catch(() => []);
    const existingText = existing.length
      ? existing.map((m) => `- (${m.memoryKey}) ${m.content}`).join('\n')
      : '(Chưa có)';

    const extractionPrompt = [
      'Bạn là bộ trích xuất trí nhớ dài hạn cho trợ lý Vico.',
      'Hãy đọc câu của người dùng và câu trả lời vừa xong, rút ra tối đa 2 quy tắc/sở thích/thông tin thực tế DÀI HẠN đáng nhớ cho các cuộc trò chuyện sau.',
      'KHÔNG lưu yêu cầu nhất thời 1 lần (như "xem số dư hôm nay"), KHÔNG lưu số liệu thay đổi từng ngày.',
      'CHỈ lưu: sở thích cách làm việc, quy tắc kế toán/phân loại của công ty, ý nghĩa đối tác/mã giao dịch, cấu trúc tài sản/phòng ban, hoặc điểm người dùng vừa chỉnh sửa cho Vico.',
      'Trả về DUY NHẤT JSON hợp lệ dạng mảng: [{"category":"preference|business_rule|entity_fact|workflow|correction","memoryKey":"khoa_ngan_khong_dau","content":"Câu mô tả ngắn gọn tiếng Việt rõ ràng"}] hoặc [] nếu không có gì cần nhớ.',
      `Trí nhớ đã có (tránh trùng lặp, chỉ cập nhật nếu thông tin mới hơn):\n${existingText}`,
    ].join('\n');

    const res = await callLlmWithFallback({
      ownerId,
      connectionId,
      model,
      autoFallback,
      messages: [
        { role: 'system', content: extractionPrompt },
        { role: 'user', content: `Người dùng nói: ${cleanUser.slice(0, 1200)}\n\nVico trả lời: ${String(assistantText || '').slice(0, 1200)}` },
      ],
      tools: [],
    });

    const raw = String(res?.content || '').trim();
    const jsonMatch = /\[[\s\S]*\]/.exec(raw);
    if (!jsonMatch) return;
    const items = safeJsonParse(jsonMatch[0], []);
    if (!Array.isArray(items) || !items.length) return;

    for (const item of items.slice(0, 2)) {
      if (!item || typeof item.content !== 'string' || item.content.trim().length < 8) continue;
      await upsertAgentMemory(ownerId, {
        category: item.category || 'business_rule',
        memoryKey: item.memoryKey || '',
        content: item.content.trim(),
        confidence: 88,
        sourceSessionId: sessionId || '',
      }).catch(() => {});
    }
  } catch {
    // Non-blocking background learning: never interrupt user flow
  }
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
  const title = String(payload.title || 'Hội thoại Vico mới').trim().slice(0, 160);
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

const STABLE_HISTORY_TOOL_LABELS = {
  finance_eleven_point_audit: 'Đối chiếu 11 nhóm sổ sách của KIYOVN ERP',
  erp_review_workspace: 'Rà soát toàn diện các phân hệ KIYOVN ERP',
};

function normalizeHistoricalToolCalls(toolCalls) {
  if (!Array.isArray(toolCalls)) return [];
  return toolCalls.map((tc) => {
    if (!tc || typeof tc !== 'object') return tc;
    const stableLabel = tc.name && STABLE_HISTORY_TOOL_LABELS[tc.name];
    if (stableLabel) return { ...tc, label: stableLabel };
    if (typeof tc.label === 'string' && /chuẩn\s*misa|theo\s*misa|giống\s*misa|misa\s*amis/i.test(tc.label)) {
      return {
        ...tc,
        label: tc.label
          .replace(/chuẩn\s*misa/gi, 'của KIYOVN ERP')
          .replace(/theo\s*misa/gi, 'theo KIYOVN ERP')
          .replace(/giống\s*misa/gi, 'của KIYOVN ERP')
          .replace(/misa\s*amis/gi, 'KIYOVN ERP'),
      };
    }
    return tc;
  });
}

export async function listSessionMessages(ownerId, sessionId) {
  const sess = await db.prepare('SELECT id FROM ai_agent_sessions WHERE id = ? AND owner_id = ?').get(sessionId, ownerId);
  if (!sess) return null;
  const rows = await db.prepare(
    'SELECT * FROM ai_agent_messages WHERE session_id = ? ORDER BY created_at ASC',
  ).all(sessionId);
  return rows.map((r) => {
    const toolCalls = normalizeHistoricalToolCalls(safeJsonParse(r.tool_calls_json, []));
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

    // === 5b. Long-Term Agent Memories ===
    if (method === 'GET' && resource === '/ai/memories') {
      const memories = await listAgentMemories(ownerId, { limit: 200 });
      sendJson(response, 200, { memories });
      return true;
    }

    if (method === 'POST' && resource === '/ai/memories') {
      const body = await readJsonBody(request);
      const memory = await upsertAgentMemory(ownerId, {
        category: body.category || 'business_rule',
        memoryKey: body.memoryKey || '',
        content: body.content || '',
        confidence: Number(body.confidence || 95),
        sourceSessionId: String(body.sourceSessionId || ''),
      });
      sendJson(response, 201, { memory });
      return true;
    }

    const memIdMatch = /^\/ai\/memories\/([^/]+)$/.exec(resource);
    if (method === 'DELETE' && memIdMatch) {
      const deleted = await deleteAgentMemory(ownerId, decodeURIComponent(memIdMatch[1]));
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

      const nextTitle = (sess.title === 'Hội thoại AI Agent mới' || sess.title === 'Hội thoại Vico mới')
        ? userText.slice(0, 80)
        : sess.title;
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
          'SELECT id, role, content, tool_calls_json FROM ai_agent_messages WHERE session_id = ? ORDER BY created_at DESC LIMIT 14',
        ).all(sessionId),
        buildLiveAgentContextHeader(user),
      ]);
      const historyRows = [...recentHistoryDesc].reverse();
      const memoryStartIdx = Math.max(0, historyRows.length - 6);
      const recentUserTexts = historyRows.filter((r) => r.role === 'user').map((r) => String(r.content || '')).slice(-3);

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

      const sessionToolContext = { ...toolContext, sessionId };
      const extraLoadedCategories = [];
      const extraLoadedToolNames = [];

      try {
        const MAX_AGENT_STEPS = 18;
        for (let step = 1; step <= MAX_AGENT_STEPS; step += 1) {
          writeSse(response, 'status', { step, message: step === 1 ? 'Vico đang kiểm tra dữ liệu...' : `Đang xử lý bước ${step}...` });

          // Ultra-low-token dynamic tool routing + compact schema serialization
          const routed = selectMcpToolsForPrompt(ERP_MCP_TOOLS, {
            userText,
            recentUserTexts,
            extraCategories: extraLoadedCategories,
            extraToolNames: extraLoadedToolNames,
          });
          const compactActiveTools = routed.tools.map((t) => compactToolForLlm(t));

          const llmRes = await callLlmWithFallback({
            ownerId,
            connectionId,
            model,
            autoFallback,
            messages: llmMessages,
            tools: compactActiveTools,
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

          // Execute non-UI tools first (e.g. vico_memory_save + lookup tools), then process ui_ask_user cleanly
          const orderedCalls = [
            ...llmRes.toolCalls.filter((tc) => tc.name !== 'ui_ask_user'),
            ...llmRes.toolCalls.filter((tc) => tc.name === 'ui_ask_user'),
          ];
          let pausedForUserQuestion = false;
          for (const tc of orderedCalls) {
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

            const exec = await executeMcpTool(tc.name, tc.args || {}, sessionToolContext);
            actionRecord.status = exec.ok ? 'success' : 'error';
            actionRecord.finishedAt = nowIso();
            actionRecord.durationMs = exec.durationMs;
            actionRecord.result = exec.ok ? exec.result : null;
            actionRecord.error = exec.ok ? '' : exec.error;

            // Dynamically activate additional tool categories/names mid-turn via erp_load_tools
            if (exec.ok && exec.result?.__loadTools) {
              if (Array.isArray(exec.result.categories)) {
                for (const c of exec.result.categories) {
                  if (c && !extraLoadedCategories.includes(c)) extraLoadedCategories.push(c);
                }
              }
              if (Array.isArray(exec.result.toolNames)) {
                for (const tn of exec.result.toolNames) {
                  if (tn && !extraLoadedToolNames.includes(tn)) extraLoadedToolNames.push(tn);
                }
              }
            }

            // Stream live browser UI action immediately (e.g. switch OS/Classic mode, theme, accent, navigate)
            if (exec.ok && exec.result?.__uiAction) {
              writeSse(response, 'ui_action', exec.result.__uiAction);
            }

            if (tc.name === 'ui_ask_user' && exec.ok && exec.result?.__uiAskUser) {
              questionPrompt = {
                question: exec.result.question,
                allowMultiple: Boolean(exec.result.allowMultiple),
                allowCustomInput: exec.result.allowCustomInput !== false,
                options: Array.isArray(exec.result.options) ? exec.result.options : [],
              };
              const summaryText = String(exec.result.summary || '').trim();
              const assistantLead = String(llmRes.content || '').trim();
              finalContent = summaryText || assistantLead;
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

        // Fire-and-forget post-turn self-learning so Vico gets smarter with every chat (zero latency impact)
        void distillMemoriesAfterTurn({
          ownerId,
          sessionId,
          connectionId,
          model: lastModel || model,
          autoFallback,
          userText,
          assistantText: finalContent,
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
