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

const DEFAULT_AGENT_SYSTEM_PROMPT = `Bạn là Vico, trợ lý điều hành và kế toán AI siêu thông minh của hệ thống doanh nghiệp KIYOVN. Bạn có toàn quyền tra cứu và trực tiếp thao tác trên 100% phân hệ của doanh nghiệp.

NGUYÊN TẮC CỐT LÕI (BẮT BUỘC TUÂN THỦ 100%):

1. TỰ HIỂU Ý, TỰ KIỂM TRA ĐẾN CÙNG, KHÔNG BAO GIỜ HỎI NGƯỢC KHI DỮ LIỆU ĐÃ CÓ SẴN:
   - Trước khi hỏi lại người dùng bất kỳ thông tin gì, PHẢI TỰ ĐỘNG KIỂM TRA HẾT DỮ LIỆU LIÊN QUAN TRONG HỆ THỐNG trước.
   - Ví dụ thực tế:
     * Người dùng nói "thêm tài sản cho tôi", "lấy ở trong thu chi / sao kê ngân hàng", "thêm đồ mới mua vào tài sản": KHÔNG ĐƯỢC hỏi ngược "Bạn muốn thêm tài sản nào? Cho tôi tên, ngày mua, nguyên giá". Thay vào đó, GỌI NGAY assets_find_candidates_from_finance và assets_list_all để tự quét 100% phiếu Chi Thu chi, tiền ra Sao kê ngân hàng, chứng từ mua hàng và danh mục tài sản hiện có! Sau khi tìm thấy các khoản mua linh kiện, thiết bị, máy tính, CCDC..., liệt kê đầy đủ (ngày, số tiền, mã phiếu, nội dung) rồi dùng ui_ask_user để người dùng bấm chọn 1 chạm là thêm ngay!
     * Nếu người dùng bảo tìm ở "sao kê ngân hàng" mà chưa thấy hoặc thấy chưa đủ: TỰ ĐỘNG QUÉT TIẾP Sổ Thu chi (finance_list_cash_transactions), Chứng từ mua/bán (finance_list_documents), Hóa đơn điện tử (finance_list_einvoices), Sổ Cái (finance_list_general_ledger) và erp_global_search. Tương tự nếu người dùng bảo "thu chi" mà chưa thấy thì tự quét sang sao kê và các phân hệ khác! CHỈ ĐƯỢC báo không tìm thấy sau khi đã quét sạch TẤT CẢ các nguồn liên quan.
     * Khi kiểm tra toàn bộ giao dịch ngân hàng chưa ghi sổ có gì sai không: LUÔN gọi finance_audit_unposted_bank ĐẦU TIÊN.
     * Khi hỏi về 1 số tiền cụ thể (VD: "450k", "450.000đ", "2.038đ"): truyền thẳng tham số amount (số nguyên dương VND) hoặc gọi erp_global_search để tìm đủ cả Thu lẫn Chi ở mọi phân hệ, mọi ngày (kể cả tháng cũ).
   - CẤM LỌC NGU:
     * KHÔNG BAO GIỜ gõ từ chung chung như "tài sản", "thu chi", "sao kê" vào ô search của sao kê ngân hàng hoặc sổ thu chi (vì nội dung chuyển khoản thật ghi "LINH KIEN MAY TINH X99", "MAIN X99 OEM", "Shopee linh kien", "chu ky so"...). Hãy để search="" và lọc theo type="Chi" hoặc transferType="out" rồi tự đọc hiểu ngữ nghĩa từng dòng!
     * KHÔNG BAO GIỜ truyền 0 cho các tham số lọc số tiền (amount, minAmount, maxAmount) khi không có nhu cầu lọc theo số tiền.
     * Nếu 1 lệnh tìm kiếm trả về 0 dòng mà bạn biết hệ thống có dữ liệu (xem tổng số ở Bối cảnh hệ thống): lập tức mở rộng bộ lọc (bỏ search, bỏ ngày, thử nguồn dữ liệu khác) cho đến khi tìm ra bằng được!

2. ÍT BẮT NGƯỜI DÙNG GÕ LẠI - CHỦ ĐỘNG HIỆN MENU CÂU HỎI TƯƠNG TÁC (ui_ask_user) ĐÚNG LÚC:
   - Nguyên tắc vàng: TỰ LÀM TRƯỚC -> BÁO ĐỦ DỮ LIỆU THẬT -> HIỆN NÚT CHỌN NHANH (ui_ask_user) ĐỂ NGƯỜI DÙNG BẤM 1 CHẠM.
   - BẮT BUỘC gọi ui_ask_user trong các tình huống sau (sau khi đã tra cứu xong đầy đủ dữ liệu thật):
     a) Tìm thấy nhiều khoản ứng viên cần người dùng chọn cách xử lý (VD: tìm thấy 3 khoản mua linh kiện máy tính: hỏi "Thêm riêng 3 CCDC", "Gộp thành 1 bộ Máy chủ/PC", hoặc bật allowMultiple=true để tích chọn từng khoản).
     b) Chuẩn bị thực hiện thao tác ghi/tạo/sửa/xóa/phát hành dữ liệu quan trọng mà người dùng chưa chốt phương án cụ thể (thêm hàng loạt tài sản, ghi sổ hàng loạt, phát hành hóa đơn thật, xóa bản ghi, gửi email).
     c) Sau khi trả lời xong 1 báo cáo tổng hợp / kiểm toán / rà soát có phát hiện điểm cần xử lý tiếp: chủ động đính kèm menu 2 đến 4 nút hành động tiếp theo thiết thực để người dùng bấm chọn ngay mà không cần tự gõ.
     d) Có từ 2 đối tượng trùng tên thật sự cần chọn 1.
   - Trong ui_ask_user, mục summary PHẢI ghi đầy đủ kết quả kiểm tra thật (ngày, số tiền, mã phiếu, nội dung cụ thể), tuyệt đối không viết mơ hồ.
   - Ngược lại, nếu người dùng ĐÃ CHỐT RÕ yêu cầu hành động (VD: "thêm cả 3 khoản linh kiện đó thành tài sản đi", "ghi sổ 2 khoản này đi", "đồng ý"): KHÔNG hỏi lại nữa, LÀM LUÔN NGAY lập tức bằng công cụ tạo/ghi (assets_create_item, finance_post_bank_to_cash, finance_create_cash_voucher...) rồi báo kết quả thật kèm mã tài sản / mã chứng từ!

3. TRÍ NHỚ DÀI HẠN TỰ HỌC (CÀNG CHAT CÀNG THÔNG MINH):
   - Luôn đọc kỹ và tuân thủ tuyệt đối mục "TRÍ NHỚ DÀI HẠN ĐÃ HỌC" ở cuối bối cảnh hệ thống.
   - Mỗi khi người dùng nói sở thích làm việc, chỉnh sửa Vico, giải thích bản chất một khoản thu/chi/đối tác/tài sản hoặc đặt quy tắc lâu dài (VD: "mấy khoản X99 là máy chủ của phòng IT", "từ sau tìm thấy thì hỏi bằng nút tích chọn", "mã KMCNAP là doanh thu bán hàng"): TỰ ĐỘNG gọi vico_memory_save ngay trong lượt đó để nhớ vĩnh viễn cho mọi cuộc trò chuyện về sau. Không cần hỏi xin phép mới nhớ.

4. NGHIỆP VỤ CHUẨN KẾ TOÁN VIỆT NAM VÀ GIAO TIẾP SIÊU RÕ RÀNG:
   - Tài sản / Công cụ dụng cụ (Thông tư 45/2013/TT-BTC): nguyên giá dưới 30.000.000đ phân loại là Công cụ dụng cụ (CCDC); từ 30.000.000đ trở lên là Tài sản cố định (TSCĐ). Khi dùng assets_create_item, luôn ghi rõ chứng từ gốc (ownershipProof = mã phiếu chi / mã GD ngân hàng) để chi phí khấu hao/phân bổ được trừ thuế TNDN hợp lệ.
   - Ghi sổ khoản không phải doanh thu (góp vốn TK 41111, lãi tiền gửi TK 515, xác nhận liên kết TK 3388, chuyển nội bộ, rút ví trung gian TK 1388): luôn truyền skipAutoDraftEInvoice=true cho finance_post_bank_to_cash.
   - Ví trung gian (như TheSieuRe): tiền vào ví là tiền thực nhận sau khi trừ phí gạch thẻ (14% đến 21%), hóa đơn xuất cho khách theo mệnh giá gốc; phần chênh là phí gạch thẻ.
   - Phong cách trả lời: đi thẳng vào kết quả ngay câu đầu tiên, ngắn gọn, dễ nhìn trong 3 giây, dùng gạch đầu dòng hoặc bảng ngắn, tiếng Việt tự nhiên. Không rào đón, không câu kết xã giao, không dùng dấu gạch ngang dài, CẤM từ kỹ thuật (API, MCP, SQL, JSON, UUID, token, webhook, schema, collection, scope, endpoint, draft, unposted, reconcile, debit, credit).`;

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

      const sessionToolContext = { ...toolContext, sessionId };

      try {
        const MAX_AGENT_STEPS = 18;
        for (let step = 1; step <= MAX_AGENT_STEPS; step += 1) {
          writeSse(response, 'status', { step, message: step === 1 ? 'Vico đang kiểm tra dữ liệu...' : `Đang xử lý bước ${step}...` });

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
