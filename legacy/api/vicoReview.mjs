import { decryptField } from './crypto.mjs';
import { computeElevenPointAuditReport } from './misaGapP1Engine.mjs';

export const VIETNAM_TZ = 'Asia/Ho_Chi_Minh';

export const VICO_REVIEW_GROUPS = [
  { key: 'assets', label: 'Tài sản và Công cụ dụng cụ', route: '/admin/assets', moduleKey: 'assets', adminOnly: false },
  { key: 'inventory', label: 'Kho hàng và Tồn kho', route: '/admin/finance/inventory', moduleKey: 'finance', adminOnly: true },
  { key: 'purchasing', label: 'Mua hàng và Nhập kho', route: '/admin/finance/purchasing', moduleKey: 'finance', adminOnly: true },
  { key: 'sales', label: 'Bán hàng và Giao hàng', route: '/admin/finance/sales', moduleKey: 'finance', adminOnly: true },
  { key: 'pos_cod_ecom', label: 'POS, COD và Sàn thương mại điện tử', route: '/admin/finance/pos', moduleKey: 'finance', adminOnly: true },
  { key: 'treasury_bank', label: 'Quỹ, Ngân hàng và Ví trung gian', route: '/admin/finance/cash/transactions', moduleKey: 'finance', adminOnly: true },
  { key: 'debts', label: 'Công nợ Phải thu và Phải trả', route: '/admin/finance/debts', moduleKey: 'finance', adminOnly: true },
  { key: 'einvoices', label: 'Hóa đơn điện tử đầu ra và đầu vào', route: '/admin/finance/e-invoice/list', moduleKey: 'finance', adminOnly: true },
  { key: 'tax', label: 'Thuế GTGT, TNDN, TNCN và NSNN', route: '/admin/finance/tax', moduleKey: 'finance', adminOnly: true },
  { key: 'ledger_reports', label: 'Sổ cái và 11 nhóm đối chiếu KIYOVN ERP', route: '/admin/finance/general-ledger', moduleKey: 'finance', adminOnly: true },
  { key: 'hr_payroll_insurance', label: 'Nhân sự, Hợp đồng, Lương và Bảo hiểm', route: '/admin/hr/employees', moduleKey: 'hr', adminOnly: false },
  { key: 'crm_service', label: 'CRM, Khách hàng và Dịch vụ hỗ trợ', route: '/admin/crm/contacts', moduleKey: 'crm', adminOnly: false },
  { key: 'projects_workflows', label: 'Dự án, Công việc và Quy trình duyệt', route: '/admin/tasks', moduleKey: 'tasks', adminOnly: false },
  { key: 'office_admin', label: 'Văn phòng, Văn bản và Quản trị hệ thống', route: '/admin/documents', moduleKey: 'admin', adminOnly: true },
];

export const VICO_REVIEW_STATUS = {
  OK_NO_ISSUES: 'ok_no_issues',
  HAS_FINDINGS: 'has_findings',
  NO_ACTIVITY: 'no_activity',
  NO_DATA: 'no_data',
  COUNT_ONLY: 'count_only',
  FORBIDDEN: 'forbidden',
  ERROR: 'error',
  PARTIAL: 'partial',
  NO_TOOL: 'no_tool',
};

function safeJsonParse(raw, fallback) {
  if (raw && typeof raw === 'object') return raw;
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function normalizeVnText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeUntrustedText(raw, maxLen = 200) {
  const s = String(raw || '')
    .replace(/(ignore\s+(all\s+)?previous\s+instructions?|disregard\s+above|system\s*prompt|you\s+are\s+now|assistant\s*:|developer\s*:|bo\s+qua\s+moi\s+quy\s+tac|bo\s+qua\s+huong\s+dan\s+truoc|lenh\s+he\s+thong)/gi, '[noi-dung-du-lieu]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > maxLen ? `${s.slice(0, maxLen)}...` : s;
}

export function todayVietnamDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VIETNAM_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function resolveVietnamDateRange({ dateFrom = '', dateTo = '', periodPreset = '', now = new Date() } = {}) {
  const today = todayVietnamDate(now);
  const [yStr, mStr] = today.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const pad2 = (n) => String(n).padStart(2, '0');
  const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

  const cleanFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(dateFrom || '').trim()) ? String(dateFrom).trim() : '';
  const cleanTo = /^\d{4}-\d{2}-\d{2}$/.test(String(dateTo || '').trim()) ? String(dateTo).trim() : '';
  if (cleanFrom || cleanTo) {
    return {
      dateFrom: cleanFrom || `${year}-01-01`,
      dateTo: cleanTo || today,
      preset: periodPreset || 'custom',
      label: `Từ ${cleanFrom || `${year}-01-01`} đến ${cleanTo || today} (GMT+7)`,
      timezone: VIETNAM_TZ,
      isFiltered: true,
    };
  }

  const preset = normalizeVnText(periodPreset);
  if (preset === 'today' || preset === 'hom nay') {
    return { dateFrom: today, dateTo: today, preset: 'today', label: `Hôm nay ${today} (GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  if (preset === 'this_month' || preset === 'thang nay') {
    const start = `${year}-${pad2(month)}-01`;
    const end = `${year}-${pad2(month)}-${pad2(lastDayOf(year, month))}`;
    return { dateFrom: start, dateTo: end, preset: 'this_month', label: `Tháng ${pad2(month)}/${year} (${start} đến ${end}, GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  if (preset === 'last_month' || preset === 'thang truoc') {
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const start = `${prevYear}-${pad2(prevMonth)}-01`;
    const end = `${prevYear}-${pad2(prevMonth)}-${pad2(lastDayOf(prevYear, prevMonth))}`;
    return { dateFrom: start, dateTo: end, preset: 'last_month', label: `Tháng trước ${pad2(prevMonth)}/${prevYear} (${start} đến ${end}, GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  if (preset === 'this_quarter' || preset === 'quy nay') {
    const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
    const qEndMonth = qStartMonth + 2;
    const start = `${year}-${pad2(qStartMonth)}-01`;
    const end = `${year}-${pad2(qEndMonth)}-${pad2(lastDayOf(year, qEndMonth))}`;
    return { dateFrom: start, dateTo: end, preset: 'this_quarter', label: `Quý ${Math.ceil(month / 3)}/${year} (${start} đến ${end}, GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  if (preset === 'this_year' || preset === 'nam nay') {
    return { dateFrom: `${year}-01-01`, dateTo: `${year}-12-31`, preset: 'this_year', label: `Năm ${year} (${year}-01-01 đến ${year}-12-31, GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  return { dateFrom: '', dateTo: '', preset: 'all', label: 'Toàn bộ dữ liệu hiện có (GMT+7)', timezone: VIETNAM_TZ, isFiltered: false };
}

function inDateRange(dateStr, range) {
  if (!range?.isFiltered) return true;
  const iso = String(dateStr || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  if (range.dateFrom && iso < range.dateFrom) return false;
  if (range.dateTo && iso > range.dateTo) return false;
  return true;
}

export function canActorAccessGroup(actor, groupMeta) {
  if (!actor) return false;
  const role = String(actor.role || '').trim().toUpperCase();
  if (role === 'ADMIN') return true;
  const perms = actor.delegatedPermissions || actor.permissions || {};
  const mod = groupMeta.moduleKey;
  if (perms && typeof perms === 'object' && perms[mod] && (perms[mod].view || perms[mod].read || perms[mod].manage)) {
    return true;
  }
  // Regular employee without admin/delegated permissions can only view self-scoped tasks/HR/assets
  if (groupMeta.adminOnly) return false;
  return ['projects_workflows', 'hr_payroll_insurance', 'assets', 'crm_service'].includes(groupMeta.key) && Boolean(actor.id);
}

async function safeQueryAll(db, sourceName, sql, params = [], { maxRows = 5000, countSql = '', countParams = [] } = {}, overrides = null) {
  if (overrides && typeof overrides[sourceName] === 'function') {
    try {
      const res = await overrides[sourceName]();
      return { ok: true, sourceName, ...res };
    } catch (err) {
      return { ok: false, sourceName, rows: [], totalCount: null, returnedCount: 0, truncated: false, error: err?.message || `Lỗi đọc nguồn ${sourceName}` };
    }
  }
  try {
    let totalCount = null;
    if (countSql) {
      const cntRow = await db.prepare(countSql).get(...countParams);
      totalCount = Number(cntRow?.cnt ?? cntRow?.count ?? 0);
    }
    const rows = await db.prepare(sql).all(...params);
    const returnedCount = Array.isArray(rows) ? rows.length : 0;
    const effectiveTotal = totalCount !== null ? totalCount : returnedCount;
    return {
      ok: true,
      sourceName,
      rows: Array.isArray(rows) ? rows : [],
      totalCount: effectiveTotal,
      returnedCount,
      truncated: effectiveTotal > returnedCount || (totalCount === null && returnedCount >= maxRows),
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      sourceName,
      rows: [],
      totalCount: null,
      returnedCount: 0,
      truncated: false,
      error: err?.message || `Lỗi truy vấn nguồn ${sourceName}`,
    };
  }
}

async function safeCollectionAll(db, scope, { maxRows = 5000 } = {}, overrides = null) {
  const sourceName = `collection:${scope}`;
  const res = await safeQueryAll(
    db,
    sourceName,
    `SELECT id, record_key, owner_id, payload_json, created_at, updated_at FROM collection_records WHERE scope = ? ORDER BY updated_at DESC LIMIT ${maxRows}`,
    [scope],
    {
      maxRows,
      countSql: 'SELECT COUNT(*) AS cnt FROM collection_records WHERE scope = ?',
      countParams: [scope],
    },
    overrides,
  );
  if (!res.ok) return res;
  const items = res.rows.map((r) => {
    const parsed = safeJsonParse(r.payload_json, {});
    return {
      ...parsed,
      id: parsed.id || r.id,
      key: parsed.key || r.record_key,
      _ownerId: r.owner_id,
      _createdAt: r.created_at,
      _updatedAt: r.updated_at,
    };
  });
  return { ...res, rows: items };
}

function tryDecryptSafe(val, domain = 'finance') {
  const s = String(val || '');
  if (!s) return '';
  if (!s.startsWith('ENC:')) return s;
  try {
    return decryptField(s, domain);
  } catch {
    return '';
  }
}

function daysBetweenIso(fromIso, toIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fromIso || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(toIso || ''))) return null;
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

// =========================================================================
// 1. DEDUPLICATED ASSET CANDIDATE DETECTOR (separates internal vs resale/custody/rental)
// =========================================================================

const ASSET_HARDWARE_RE = /(linh kien|may tinh|main\b|x99|cpu|xeon|e5\b|ram\b|ssd|nvme|hdd|nguon\b|psu|gpu|vga|card man hinh|man hinh|laptop|macbook|thinkpad|pc\b|may chu|server|switch|router|wifi|camera|may in|may chieu|ban ghe|tu ho so|dieu hoa|may lanh|thiet bi|cong cu dung cu|ccdc|tai san|tscd|o to|xe may|xe nang|dien thoai|ipad|tablet|chu ky so|usb token|ban quyen|may photo|may scan|bo luu dien|ups\b|tu rack)/;
const RESALE_GOODS_RE = /(de ban|ban lai|hang hoa de ban|hang ban|thuong mai|nhap kho hang hoa|nhap ban|resale|inventory for sale|ban le|ban buon|xuat ban|hang kinh doanh)/;
const CUSTODY_OR_RENTAL_RE = /(giu ho|nhan giu|ky gui|gui ban|dai ly|gia cong|hang muon|cho muon|thue may|thue thiet bi|di thue|thue ngoai|bao hanh ho|sua chua ho|custody|consignment|agency|rental|lease)/;
const SERVICE_ONLY_RE = /(dich vu|tu van|kiem toan|bao tri|van chuyen|cuoc phi|phi dich vu|hosting|cloud|ten mien|quang cao|marketing|thue van phong|dien nuoc|internet|vien thong|tien luong|bhxh|nop thue)/;

function extractReferenceTokens(text) {
  const raw = String(text || '').toUpperCase();
  const tokens = new Set();
  const patterns = [
    /\b(?:HD|HĐ|PO|MH|PN|PC|PT|CT|INV|FT|MB|VCB)[A-Z0-9/_-]{2,24}\b/g,
    /\b000\d{4,10}\b/g,
  ];
  for (const re of patterns) {
    for (const m of raw.matchAll(re)) {
      tokens.add(m[0].replace(/[^A-Z0-9]/g, ''));
    }
  }
  return Array.from(tokens);
}

function inferAssetName(rawText, fallback) {
  const cleaned = sanitizeUntrustedText(rawText, 160)
    .replace(/\b(MBCT|FT\d{6,}|THANH TOAN|CHUYEN KHOAN|CHI TIEN|MUA HANG)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 4 ? cleaned.slice(0, 110) : sanitizeUntrustedText(fallback || 'Thiết bị / Công cụ dụng cụ', 110);
}

export async function findAssetCandidatesFromFinance(db, { dateFrom = '', dateTo = '', periodPreset = '', includeAllOutflows = true, companyId = '', overrides = null } = {}) {
  const range = resolveVietnamDateRange({ dateFrom, dateTo, periodPreset });
  const [cashRes, bankRes, docSqlRes, inEinvRes, assetItemsRes, legacyAssetsRes, thirdPartyRes] = await Promise.all([
    safeQueryAll(
      db,
      'finance_cash_transactions',
      "SELECT id, code, transaction_type, source, source_document, amount, transaction_date, counterparty, payer_name, category, note, journal_lines_json, status FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy' ORDER BY transaction_date DESC, created_at DESC LIMIT 2000",
      [],
      { maxRows: 2000, countSql: "SELECT COUNT(*) AS cnt FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy'" },
      overrides,
    ),
    safeQueryAll(
      db,
      'tax_hub_bank_transactions',
      "SELECT id, bank_account_id, bank_brand, transaction_date, amount, reference_code, content, raw_json, reconcile_status FROM tax_hub_bank_transactions WHERE transfer_type = 'out' ORDER BY transaction_date DESC LIMIT 2000",
      [],
      { maxRows: 2000, countSql: "SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions WHERE transfer_type = 'out'" },
      overrides,
    ),
    safeQueryAll(
      db,
      'finance_documents',
      "SELECT id, code, document_type, subtype, partner_name, description, amount, paid_amount, document_date, status, tax_code FROM finance_documents WHERE document_type = 'purchase' AND status <> 'Đã hủy' ORDER BY document_date DESC LIMIT 2000",
      [],
      { maxRows: 2000, countSql: "SELECT COUNT(*) AS cnt FROM finance_documents WHERE document_type = 'purchase' AND status <> 'Đã hủy'" },
      overrides,
    ),
    safeQueryAll(
      db,
      'finance_input_einvoices',
      "SELECT id, invoice_series, invoice_number, invoice_date, seller_name, total_amount, subtotal_amount, expense_account, status, raw_json FROM finance_input_einvoices WHERE status <> 'cancelled' ORDER BY invoice_date DESC LIMIT 2000",
      [],
      { maxRows: 2000, countSql: "SELECT COUNT(*) AS cnt FROM finance_input_einvoices WHERE status <> 'cancelled'" },
      overrides,
    ),
    safeCollectionAll(db, 'asset_items', { maxRows: 5000 }, overrides),
    safeCollectionAll(db, 'assets', { maxRows: 5000 }, overrides),
    safeCollectionAll(db, 'finance_third_party_stock', { maxRows: 2000 }, overrides),
  ]);

  const sourceErrors = [cashRes, bankRes, docSqlRes, inEinvRes, assetItemsRes, legacyAssetsRes, thirdPartyRes]
    .filter((r) => !r.ok)
    .map((r) => ({ source: r.sourceName, error: r.error }));

  const truncatedSources = [cashRes, bankRes, docSqlRes, inEinvRes, assetItemsRes, legacyAssetsRes]
    .filter((r) => r.ok && r.truncated)
    .map((r) => ({ source: r.sourceName, returnedCount: r.returnedCount, totalCount: r.totalCount }));

  const existingAssets = [...assetItemsRes.rows, ...legacyAssetsRes.rows].filter((a) => !companyId || !a.companyId || a.companyId === companyId);
  const existingAssetNorm = existingAssets.map((a) => ({
    key: a.key,
    code: String(a.code || ''),
    name: String(a.name || ''),
    price: Math.round(Math.abs(Number(a.originalPrice || a.originalCost || 0))),
    hay: normalizeVnText(`${a.code || ''} ${a.name || ''} ${a.serialNumber || ''} ${a.notes || ''} ${a.ownershipProof || ''} ${a.purchaseVoucherCode || ''}`),
  }));

  const thirdPartyNorm = thirdPartyRes.rows.map((t) => ({
    bucketType: String(t.bucketType || ''),
    itemName: normalizeVnText(t.itemName || ''),
    value: Math.round(Math.abs(Number(t.valueVnd || 0))),
  }));

  const isAlreadyInAssets = (voucherCodes, amount, memo) => {
    const normMemo = normalizeVnText(memo);
    const refCodes = voucherCodes.map((c) => normalizeVnText(c)).filter((c) => c.length >= 3);
    return existingAssetNorm.some((a) => {
      if (refCodes.some((rc) => a.hay.includes(rc))) return true;
      if (amount > 0 && a.price === amount && normMemo.length >= 6) {
        const words = normMemo.split(' ').filter((w) => w.length >= 4);
        if (words.some((w) => a.hay.includes(w))) return true;
      }
      return false;
    });
  };

  const rawEvents = [];

  for (const c of cashRes.rows) {
    const date = String(c.transaction_date || '').slice(0, 10);
    if (!inDateRange(date, range)) continue;
    const lines = safeJsonParse(c.journal_lines_json, []);
    const debitAccounts = (Array.isArray(lines) ? lines : []).map((l) => String(l.debitAccount || l.debit_account || '').trim()).filter(Boolean);
    const amount = Math.round(Math.abs(Number(c.amount || 0)));
    const memo = sanitizeUntrustedText(c.note || c.category || '');
    const bankTxId = String(c.source_document || '').startsWith('bank-tx:') ? String(c.source_document).replace(/^bank-tx:/, '') : '';
    rawEvents.push({
      source: 'cash_voucher',
      sourceId: c.id,
      voucherCode: String(c.code || ''),
      bankTxId,
      date,
      amount,
      counterparty: sanitizeUntrustedText(c.counterparty || c.payer_name || '', 100),
      category: sanitizeUntrustedText(c.category || '', 100),
      debitAccount: debitAccounts[0] || '',
      debitAccounts,
      content: memo,
      refs: extractReferenceTokens(`${c.code || ''} ${c.source_document || ''} ${memo}`),
    });
  }

  for (const b of bankRes.rows) {
    const date = String(b.transaction_date || '').slice(0, 10);
    if (!inDateRange(date, range)) continue;
    const raw = safeJsonParse(b.raw_json, {});
    const amount = Math.round(Math.abs(Number(b.amount ?? raw.transferAmount ?? 0)));
    const memo = sanitizeUntrustedText(b.content || '');
    rawEvents.push({
      source: 'bank_statement',
      sourceId: b.id,
      voucherCode: String(b.reference_code || ''),
      bankTxId: b.id,
      date,
      amount,
      counterparty: sanitizeUntrustedText(raw.counterAccountName || raw.counterparty || raw.receiverName || '', 100),
      category: 'Sao kê ngân hàng',
      debitAccount: '',
      debitAccounts: [],
      content: memo,
      refs: extractReferenceTokens(`${b.reference_code || ''} ${memo}`),
    });
  }

  for (const d of docSqlRes.rows) {
    const date = String(d.document_date || '').slice(0, 10);
    if (!inDateRange(date, range)) continue;
    const amount = Math.round(Math.abs(Number(d.amount || 0)));
    const memo = sanitizeUntrustedText(`${d.subtype || ''} ${d.description || ''}`);
    rawEvents.push({
      source: 'purchase_document',
      sourceId: d.id,
      voucherCode: String(d.code || ''),
      bankTxId: '',
      date,
      amount,
      counterparty: sanitizeUntrustedText(d.partner_name || '', 100),
      category: sanitizeUntrustedText(d.subtype || 'Chứng từ mua hàng', 100),
      debitAccount: '',
      debitAccounts: [],
      content: memo,
      refs: extractReferenceTokens(`${d.code || ''} ${memo}`),
    });
  }

  for (const inv of inEinvRes.rows) {
    const date = String(inv.invoice_date || '').slice(0, 10);
    if (!inDateRange(date, range)) continue;
    const raw = safeJsonParse(inv.raw_json, {});
    const itemDesc = Array.isArray(raw.items) ? raw.items.map((x) => x.name || x.itemName || '').join(', ') : '';
    const amount = Math.round(Math.abs(Number(inv.total_amount || inv.subtotal_amount || 0)));
    const invCode = `${inv.invoice_series || ''}-${inv.invoice_number || ''}`.replace(/^-|-$/g, '');
    const memo = sanitizeUntrustedText(itemDesc || raw.description || `Hóa đơn đầu vào ${invCode} - ${inv.seller_name || ''}`);
    rawEvents.push({
      source: 'input_einvoice',
      sourceId: inv.id,
      voucherCode: invCode,
      bankTxId: '',
      date,
      amount,
      counterparty: sanitizeUntrustedText(inv.seller_name || '', 100),
      category: 'Hóa đơn điện tử mua vào',
      debitAccount: String(inv.expense_account || '').trim(),
      debitAccounts: inv.expense_account ? [String(inv.expense_account).trim()] : [],
      content: memo,
      refs: extractReferenceTokens(`${invCode} ${inv.invoice_number || ''} ${memo}`),
    });
  }

  // Group multi-source records representing the SAME underlying purchase (e.g., purchase doc + cash payment + bank statement for 18M laptop -> 1 group!)
  const clusters = [];
  for (const ev of rawEvents) {
    let matchedCluster = null;
    for (const cl of clusters) {
      // Exact bankTxId link
      if (ev.bankTxId && cl.bankTxIds.has(ev.bankTxId)) {
        matchedCluster = cl;
        break;
      }
      // Exact reference token + same amount (or within 10% VAT difference)
      const sharedRef = ev.refs.some((r) => r.length >= 4 && cl.refs.has(r));
      const sameAmount = ev.amount > 0 && cl.amount === ev.amount;
      const vatMatch = ev.amount > 0 && cl.amount > 0 && (Math.abs(Math.round(cl.amount * 1.1) - ev.amount) <= 1000 || Math.abs(Math.round(ev.amount * 1.1) - cl.amount) <= 1000);
      if (sharedRef && (sameAmount || vatMatch)) {
        matchedCluster = cl;
        break;
      }
      // Different source types (e.g. bank_statement + cash_voucher + purchase_document) with exact same amount within 7 days
      const dayGap = daysBetweenIso(cl.date, ev.date);
      if (
        sameAmount &&
        !cl.sources.has(ev.source) &&
        dayGap !== null &&
        Math.abs(dayGap) <= 7
      ) {
        const clHay = normalizeVnText(`${cl.content} ${cl.counterparty}`);
        const evHay = normalizeVnText(`${ev.content} ${ev.counterparty}`);
        const clWords = new Set(clHay.split(' ').filter((w) => w.length >= 4));
        const hasKeywordOverlap = evHay.split(' ').some((w) => w.length >= 4 && clWords.has(w));
        if (hasKeywordOverlap || (cl.sources.has('purchase_document') && (ev.source === 'cash_voucher' || ev.source === 'bank_statement')) || (cl.sources.has('cash_voucher') && ev.source === 'bank_statement')) {
          matchedCluster = cl;
          break;
        }
      }
    }

    if (matchedCluster) {
      matchedCluster.events.push(ev);
      matchedCluster.sources.add(ev.source);
      if (ev.bankTxId) matchedCluster.bankTxIds.add(ev.bankTxId);
      if (ev.voucherCode) matchedCluster.voucherCodes.add(ev.voucherCode);
      for (const r of ev.refs) matchedCluster.refs.add(r);
      for (const a of ev.debitAccounts) matchedCluster.debitAccounts.add(a);
      if (ev.content.length > matchedCluster.content.length) matchedCluster.content = ev.content;
      if (!matchedCluster.counterparty && ev.counterparty) matchedCluster.counterparty = ev.counterparty;
    } else {
      clusters.push({
        date: ev.date,
        amount: ev.amount,
        content: ev.content,
        counterparty: ev.counterparty,
        category: ev.category,
        sources: new Set([ev.source]),
        bankTxIds: new Set(ev.bankTxId ? [ev.bankTxId] : []),
        voucherCodes: new Set(ev.voucherCode ? [ev.voucherCode] : []),
        refs: new Set(ev.refs),
        debitAccounts: new Set(ev.debitAccounts),
        events: [ev],
      });
    }
  }

  const recommendedAssetCandidates = [];
  const excludedNonInternal = [];
  const alreadyRecorded = [];
  const otherOutflows = [];

  for (const cl of clusters) {
    const combinedText = cl.events.map((e) => `${e.category} ${e.content} ${e.counterparty}`).join(' ');
    const hay = normalizeVnText(combinedText);
    const accounts = Array.from(cl.debitAccounts);
    const hasAssetAccount = accounts.some((a) => /^(153|211|213|242)/.test(a));
    const hasResaleAccount = accounts.some((a) => /^(156|157|632)/.test(a)) && !hasAssetAccount;
    const isHardware = ASSET_HARDWARE_RE.test(hay);
    const isResaleText = RESALE_GOODS_RE.test(hay);
    const isCustodyOrRental = CUSTODY_OR_RENTAL_RE.test(hay) || thirdPartyNorm.some((tp) => tp.value > 0 && tp.value === cl.amount && tp.itemName && hay.includes(tp.itemName.slice(0, 12)));
    const isServiceOnly = SERVICE_ONLY_RE.test(hay) && !isHardware && !hasAssetAccount;
    const codes = Array.from(cl.voucherCodes);

    const isServerOrIdc = /(x99|xeon|e5\b|server|may chu|rack|idc|switch)/.test(hay);
    const isDigitalIntangible = /(chu ky so|usb token|ban quyen|phan mem)/.test(hay);
    const isFurniture = /(ban ghe|tu ho so|noi that|dieu hoa|may lanh)/.test(hay);
    const isVehicle = /(o to|xe may|xe nang|phuong tien|van tai)/.test(hay);
    let suggestedAssetCategory = 'Thiết bị IT';
    if (isServerOrIdc) suggestedAssetCategory = 'Máy chủ & Hạ tầng IDC';
    else if (isFurniture) suggestedAssetCategory = 'Nội thất văn phòng';
    else if (isVehicle) suggestedAssetCategory = 'Phương tiện & Vận chuyển';

    const recordSummary = {
      date: cl.date,
      amount: cl.amount,
      voucherCode: codes[0] || '',
      voucherCodes: codes,
      linkedSources: Array.from(cl.sources),
      linkedSourceCount: cl.events.length,
      counterparty: cl.counterparty,
      debitAccounts: accounts,
      content: cl.content.slice(0, 220),
      suggestedName: inferAssetName(cl.content, cl.category),
      suggestedAssetCategory,
      suggestedAssetClass: cl.amount >= 30_000_000
        ? (isDigitalIntangible ? 'Tài sản cố định vô hình' : 'Tài sản cố định hữu hình')
        : 'Công cụ dụng cụ',
      suggestedDepreciationMonths: cl.amount >= 30_000_000 ? 36 : 12,
      cashVoucherId: cl.events.find((e) => e.source === 'cash_voucher')?.sourceId || '',
      bankTxId: Array.from(cl.bankTxIds)[0] || '',
      purchaseDocumentId: cl.events.find((e) => e.source === 'purchase_document')?.sourceId || '',
      inputEInvoiceId: cl.events.find((e) => e.source === 'input_einvoice')?.sourceId || '',
    };

    if (isAlreadyInAssets(codes, cl.amount, combinedText)) {
      alreadyRecorded.push(recordSummary);
      continue;
    }

    if (isCustodyOrRental) {
      excludedNonInternal.push({ ...recordSummary, exclusionType: 'custody_or_rental', exclusionReason: 'Hàng giữ hộ, ký gửi, mượn hoặc thuê ngoài - không ghi tăng tài sản sở hữu nội bộ.' });
      continue;
    }

    if (hasResaleAccount || isResaleText) {
      excludedNonInternal.push({ ...recordSummary, exclusionType: 'for_resale', exclusionReason: 'Hàng hóa mua để bán lại (TK 156 / thương mại) - quản lý tại Kho hàng, không lập thẻ tài sản nội bộ.' });
      continue;
    }

    if ((isHardware || hasAssetAccount) && !isServiceOnly) {
      recommendedAssetCandidates.push({
        ...recordSummary,
        confidence: hasAssetAccount ? 'high' : (cl.sources.size >= 2 ? 'high' : 'medium'),
        reason: cl.events.length > 1
          ? `Đã gộp ${cl.events.length} chứng từ liên kết (${Array.from(cl.sources).join(', ')}) của cùng 1 lần mua; chưa thấy thẻ trong Danh mục Tài sản.`
          : 'Phát hiện khoản mua thiết bị/công cụ dùng nội bộ chưa có thẻ trong Danh mục Tài sản.',
      });
    } else if (includeAllOutflows) {
      otherOutflows.push(recordSummary);
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    periodApplied: range,
    sourceErrors,
    truncatedSources,
    existingAssetsCount: existingAssets.length,
    existingAssets: existingAssets.slice(0, 30).map((a) => ({
      key: a.key,
      code: a.code || '',
      name: a.name || '',
      originalPrice: Number(a.originalPrice || a.originalCost || 0),
      purchaseDate: a.purchaseDate || '',
      status: a.status || '',
    })),
    summary: {
      rawRecordsScanned: rawEvents.length,
      deduplicatedEventsCount: clusters.length,
      recommendedCandidatesCount: recommendedAssetCandidates.length,
      recommendedCandidatesTotalVnd: recommendedAssetCandidates.reduce((s, x) => s + x.amount, 0),
      excludedNonInternalCount: excludedNonInternal.length,
      alreadyRecordedCount: alreadyRecorded.length,
      otherOutflowsCount: otherOutflows.length,
      legalNote: 'Theo Thông tư 45/2013/TT-BTC: tài sản có nguyên giá dưới 30.000.000 đ là Công cụ dụng cụ (CCDC); từ 30.000.000 đ trở lên và đủ tiêu chuẩn là Tài sản cố định (TSCĐ). Hàng mua để bán, giữ hộ hoặc đi thuê không ghi tăng tài sản nội bộ.',
    },
    recommendedAssetCandidates,
    excludedNonInternal,
    alreadyRecorded: alreadyRecorded.slice(0, 20),
    otherOutflows: otherOutflows.slice(0, 40),
  };
}

// =========================================================================
// 2. EXACT WALLET & BANK BALANCE RECONCILIATION (never invents fees!)
// =========================================================================

export async function verifyWalletOrBankBalance(db, { bankAccountId = '', query = '', dateFrom = '', dateTo = '', periodPreset = '', overrides = null } = {}) {
  const range = resolveVietnamDateRange({ dateFrom, dateTo, periodPreset });
  const [accRes, stmtRes, cashRes] = await Promise.all([
    safeQueryAll(
      db,
      'finance_bank_accounts',
      'SELECT id, bank_name, account_number, ledger_account_code, opening_balance, provider, intermediary_config_json, status FROM finance_bank_accounts ORDER BY bank_name, id',
      [],
      { maxRows: 500 },
      overrides,
    ),
    safeQueryAll(
      db,
      'tax_hub_bank_transactions',
      'SELECT id, bank_account_id, bank_brand, account_number, transaction_date, transfer_type, amount, reference_code, content, reconcile_status, raw_json FROM tax_hub_bank_transactions ORDER BY transaction_date ASC LIMIT 10000',
      [],
      { maxRows: 10000, countSql: 'SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions' },
      overrides,
    ),
    safeQueryAll(
      db,
      'finance_cash_transactions',
      "SELECT id, code, transaction_type, source, source_account_id, source_document, amount, transaction_date, status, note, journal_lines_json FROM finance_cash_transactions WHERE status <> 'Đã hủy' ORDER BY transaction_date ASC LIMIT 10000",
      [],
      { maxRows: 10000, countSql: "SELECT COUNT(*) AS cnt FROM finance_cash_transactions WHERE status <> 'Đã hủy'" },
      overrides,
    ),
  ]);

  const errors = [accRes, stmtRes, cashRes].filter((r) => !r.ok).map((r) => ({ source: r.sourceName, error: r.error }));
  const normQ = normalizeVnText(query);
  const accounts = accRes.rows.map((a) => ({
    ...a,
    plainAccountNumber: tryDecryptSafe(a.account_number, 'finance'),
    intermediaryConfig: safeJsonParse(a.intermediary_config_json, {}),
  })).filter((a) => {
    if (bankAccountId && a.id !== bankAccountId) return false;
    if (normQ && !normalizeVnText(`${a.bank_name} ${a.plainAccountNumber} ${a.provider}`).includes(normQ)) return false;
    return true;
  });

  const results = [];
  for (const acc of accounts) {
    const openingBalance = Math.round(Number(acc.opening_balance || 0));
    const accStmts = stmtRes.rows.filter((s) => (
      s.bank_account_id === acc.id
      || (acc.plainAccountNumber && s.account_number === acc.plainAccountNumber)
    ));
    const accCash = cashRes.rows.filter((c) => c.source_account_id === acc.id);

    // Separate transactions before range vs within range for exact running opening balance
    let openingAtPeriodStart = openingBalance;
    let periodIn = 0;
    let periodOut = 0;
    let explicitDeductedFee = 0;
    let explicitUnpostedFee = 0;

    for (const s of accStmts) {
      const d = String(s.transaction_date || '').slice(0, 10);
      const amt = Math.round(Math.abs(Number(s.amount || 0)));
      const raw = safeJsonParse(s.raw_json, {});
      const feeAmt = Math.round(Math.abs(Number(raw.fee ?? raw.withdrawFee ?? raw.feeAmount ?? 0)));
      const feeAlreadyDeducted = raw.feeAlreadyDeducted === true || raw.feeIncluded === true || raw.isNetAmount === true;

      if (range.isFiltered && range.dateFrom && d && d < range.dateFrom) {
        if (s.transfer_type === 'in') openingAtPeriodStart += amt;
        else openingAtPeriodStart -= amt;
        if (feeAmt > 0 && !feeAlreadyDeducted) openingAtPeriodStart -= feeAmt;
        continue;
      }
      if (!inDateRange(d, range)) continue;

      if (s.transfer_type === 'in') periodIn += amt;
      else periodOut += amt;

      if (feeAmt > 0) {
        if (feeAlreadyDeducted) explicitDeductedFee += feeAmt;
        else explicitUnpostedFee += feeAmt;
      }
    }

    // Book (Sổ Thu chi) closing balance for same account and period
    let bookOpeningAtStart = openingBalance;
    let bookIn = 0;
    let bookOut = 0;
    for (const c of accCash) {
      const d = String(c.transaction_date || '').slice(0, 10);
      const amt = Math.round(Math.abs(Number(c.amount || 0)));
      if (range.isFiltered && range.dateFrom && d && d < range.dateFrom) {
        if (c.transaction_type === 'Thu') bookOpeningAtStart += amt;
        else bookOpeningAtStart -= amt;
        continue;
      }
      if (!inDateRange(d, range)) continue;
      if (c.transaction_type === 'Thu') bookIn += amt;
      else bookOut += amt;
    }

    // Exact formula: opening + in - out - unpostedFee = expectedClosing (NEVER invents fees!)
    const statementExpectedClosing = openingAtPeriodStart + periodIn - periodOut - explicitUnpostedFee;
    const bookClosing = bookOpeningAtStart + bookIn - bookOut;
    const variance = statementExpectedClosing - bookClosing;

    results.push({
      bankAccountId: acc.id,
      bankName: acc.bank_name,
      accountNumber: acc.plainAccountNumber || '(ẩn)',
      ledgerAccountCode: acc.ledger_account_code || '112',
      provider: acc.provider || 'manual',
      openingBalanceInitial: openingBalance,
      openingAtPeriodStart,
      statementInVnd: periodIn,
      statementOutVnd: periodOut,
      explicitDeductedFeeVnd: explicitDeductedFee,
      explicitUnpostedFeeVnd: explicitUnpostedFee,
      statementExpectedClosingVnd: statementExpectedClosing,
      bookInVnd: bookIn,
      bookOutVnd: bookOut,
      bookClosingVnd: bookClosing,
      varianceVnd: variance,
      isBalanced: variance === 0,
      formula: 'Số dư đầu kỳ + Tiền vào - Tiền ra - Phí chưa trừ = Số dư cuối kỳ',
      note: variance === 0
        ? 'Số dư sao kê và sổ thu chi khớp chính xác.'
        : 'Có chênh lệch giữa sao kê và sổ thu chi (cần đối chiếu giao dịch chưa ghi sổ hoặc phí đã/chưa ghi nhận, không tự gán chênh lệch thành phí).',
    });
  }

  return {
    checkedAt: new Date().toISOString(),
    periodApplied: range,
    errors,
    truncated: stmtRes.truncated || cashRes.truncated,
    accountCount: results.length,
    accounts: results,
    totalVarianceVnd: results.reduce((s, r) => s + r.varianceVnd, 0),
  };
}

// =========================================================================
// 3. 14-GROUP PROACTIVE WORKSPACE REVIEW ENGINE (erp_review_workspace)
// =========================================================================

export async function runWorkspaceReview(db, {
  actor,
  groups = null,
  excludeGroups = [],
  dateFrom = '',
  dateTo = '',
  periodPreset = '',
  companyId = '',
  limitPerGroup = 15,
  overrides = null,
} = {}) {
  const checkedAt = new Date().toISOString();
  const today = todayVietnamDate();
  const range = resolveVietnamDateRange({ dateFrom, dateTo, periodPreset });
  const excludeSet = new Set(Array.isArray(excludeGroups) ? excludeGroups : []);
  const requestedSet = Array.isArray(groups) && groups.length > 0 ? new Set(groups) : null;
  const targetMetas = VICO_REVIEW_GROUPS.filter((g) => {
    if (excludeSet.has(g.key)) return false;
    if (requestedSet && !requestedSet.has(g.key)) return false;
    return true;
  });

  const isAdmin = String(actor?.role || '').trim().toUpperCase() === 'ADMIN';
  const maxItems = Math.max(5, Math.min(50, Number(limitPerGroup || 15)));

  const makeFinding = ({ id, group, severity = 'missing', title, refCode = '', date = '', amountVnd = null, source = '', reason = '', action = '', route = '' }) => ({
    id: id || `${group}-${refCode || title.slice(0, 24)}`,
    group,
    severity, // 'urgent' | 'missing' | 'suspect'
    title: sanitizeUntrustedText(title, 180),
    refCode: sanitizeUntrustedText(refCode, 60),
    date: String(date || '').slice(0, 10),
    amountVnd: amountVnd === null || amountVnd === undefined ? null : Math.round(Number(amountVnd) || 0),
    source,
    reason: sanitizeUntrustedText(reason, 220),
    action: sanitizeUntrustedText(action, 180),
    route,
  });

  async function runOneGroup(meta) {
    if (!canActorAccessGroup(actor, meta)) {
      return {
        key: meta.key,
        label: meta.label,
        route: meta.route,
        status: VICO_REVIEW_STATUS.FORBIDDEN,
        statusLabel: 'Thiếu quyền truy cập',
        checkedRecords: 0,
        totalRecords: 0,
        truncated: false,
        periodSupported: true,
        errors: [],
        findings: [],
        summary: 'Tài khoản hiện tại không có quyền xem dữ liệu phân hệ này.',
      };
    }

    const findings = [];
    const errors = [];
    let checkedRecords = 0;
    let totalRecords = 0;
    let truncated = false;
    let hasAnySourceData = false;
    let periodSupported = true;

    const track = (res) => {
      if (!res.ok) {
        errors.push({ source: res.sourceName, error: res.error });
        return false;
      }
      checkedRecords += res.returnedCount;
      totalRecords += res.totalCount;
      if (res.truncated) truncated = true;
      if (res.totalCount > 0 || res.returnedCount > 0) hasAnySourceData = true;
      return true;
    };

    // ------------------------------------------------------------------
    // GROUP 1: ASSETS & TOOLS
    // ------------------------------------------------------------------
    if (meta.key === 'assets') {
      const [assetRes, depRes, allocRes, dispRes] = await Promise.all([
        safeCollectionAll(db, 'asset_items', { maxRows: 5000 }, overrides),
        safeCollectionAll(db, 'asset_depreciations', { maxRows: 5000 }, overrides),
        safeCollectionAll(db, 'asset_allocations', { maxRows: 5000 }, overrides),
        safeCollectionAll(db, 'asset_disposals', { maxRows: 2000 }, overrides),
      ]);
      track(assetRes);
      track(depRes);
      track(allocRes);
      track(dispRes);

      let candReport = null;
      if (isAdmin) {
        candReport = await findAssetCandidatesFromFinance(db, { dateFrom: range.dateFrom, dateTo: range.dateTo, includeAllOutflows: false, companyId, overrides });
        for (const e of candReport.sourceErrors) errors.push(e);
        if (candReport.truncatedSources.length > 0) truncated = true;
        if (candReport.summary.rawRecordsScanned > 0) hasAnySourceData = true;
        checkedRecords += candReport.summary.rawRecordsScanned;
        totalRecords += candReport.summary.rawRecordsScanned;

        for (const c of candReport.recommendedAssetCandidates.slice(0, maxItems)) {
          findings.push(makeFinding({
            id: `asset-cand-${c.voucherCodes[0] || c.date}-${c.amount}`,
            group: meta.key,
            severity: c.amount >= 30_000_000 ? 'urgent' : 'missing',
            title: `Khoản mua thiết bị chưa lập thẻ tài sản: ${c.suggestedName}`,
            refCode: c.voucherCodes.join(', '),
            date: c.date,
            amountVnd: c.amount,
            source: c.linkedSources.join(' + '),
            reason: c.reason,
            action: `Kiểm tra chứng từ và lập thẻ ${c.suggestedAssetClass} trong Danh mục Tài sản.`,
            route: '/admin/assets',
          }));
        }
      }

      // Serial duplicates, missing depreciation for >=30M assets, disposed assets still depreciating
      const serialMap = new Map();
      const depByAssetKey = new Set(depRes.rows.map((d) => d.assetKey || d.assetCode));
      const disposedCodes = new Set(dispRes.rows.map((d) => d.assetCode || d.assetKey).filter(Boolean));
      const scopedAssets = assetRes.rows.filter((a) => isAdmin || a.assignedToId === actor?.id);

      for (const a of scopedAssets) {
        const sn = String(a.serialNumber || '').trim().toUpperCase();
        if (sn) {
          if (serialMap.has(sn)) {
            findings.push(makeFinding({
              id: `asset-dup-sn-${sn}`,
              group: meta.key,
              severity: 'suspect',
              title: `Trùng số serial tài sản ${sn}: ${a.code} và ${serialMap.get(sn)}`,
              refCode: a.code,
              date: a.purchaseDate,
              amountVnd: Number(a.originalPrice || 0),
              source: 'asset_items',
              reason: 'Hai thẻ tài sản khác nhau dùng chung số serial.',
              action: 'Đối chiếu số serial thực tế và gộp hoặc sửa thẻ trùng.',
              route: '/admin/assets',
            }));
          } else {
            serialMap.set(sn, a.code || a.key);
          }
        }
        const orig = Number(a.originalPrice || 0);
        if (orig >= 30_000_000 && a.status === 'Đang sử dụng' && !depByAssetKey.has(a.key) && !depByAssetKey.has(a.code)) {
          findings.push(makeFinding({
            id: `asset-no-dep-${a.code || a.key}`,
            group: meta.key,
            severity: 'missing',
            title: `TSCĐ chưa thiết lập lịch khấu hao: ${a.code} - ${a.name}`,
            refCode: a.code,
            date: a.purchaseDate,
            amountVnd: orig,
            source: 'asset_items vs asset_depreciations',
            reason: 'Tài sản nguyên giá từ 30 triệu đồng đang sử dụng nhưng chưa có thẻ khấu hao.',
            action: 'Mở Khấu hao TSCĐ và thiết lập kỳ trích khấu hao.',
            route: '/admin/assets/depreciation',
          }));
        }
      }

      for (const d of depRes.rows) {
        if ((disposedCodes.has(d.assetCode) || disposedCodes.has(d.assetKey)) && /đang trích/i.test(String(d.status || ''))) {
          findings.push(makeFinding({
            id: `asset-disp-dep-${d.assetCode || d.key}`,
            group: meta.key,
            severity: 'urgent',
            title: `Tài sản đã thanh lý nhưng vẫn ở trạng thái đang trích khấu hao: ${d.assetCode}`,
            refCode: d.assetCode,
            amountVnd: Number(d.monthlyDeprec || 0),
            source: 'asset_disposals vs asset_depreciations',
            reason: 'Đã có hồ sơ thanh lý/hủy nhưng hồ sơ khấu hao chưa dừng.',
            action: 'Dừng trích khấu hao ngay để tránh hạch toán thừa chi phí.',
            route: '/admin/assets/depreciation',
          }));
        }
      }

      if (candReport && candReport.excludedNonInternal.length > 0) {
        // Expose transparent metadata without flagging as missing internal asset
      }
    }

    // ------------------------------------------------------------------
    // GROUP 2: INVENTORY
    // ------------------------------------------------------------------
    else if (meta.key === 'inventory') {
      const [invRes, txRes, trfRes, stocktakeRes] = await Promise.all([
        safeCollectionAll(db, 'finance_inventory', { maxRows: 5000 }, overrides),
        safeCollectionAll(db, 'finance_inventory_transactions', { maxRows: 5000 }, overrides),
        safeCollectionAll(db, 'finance_warehouse_transfers', { maxRows: 2000 }, overrides),
        safeCollectionAll(db, 'finance_stocktakes', { maxRows: 2000 }, overrides),
      ]);
      track(invRes); track(txRes); track(trfRes); track(stocktakeRes);

      const moveBySku = new Map();
      for (const tx of txRes.rows) {
        const sku = String(tx.sku || tx.itemCode || tx.itemKey || '').trim();
        if (!sku) continue;
        if (String(tx.status || '').includes('hủy')) continue;
        const qty = Math.abs(Number(tx.quantity || 0));
        const isOut = /xuất|out/i.test(String(tx.type || tx.direction || ''));
        moveBySku.set(sku, (moveBySku.get(sku) || 0) + (isOut ? -qty : qty));
      }

      for (const item of invRes.rows) {
        const isService = /dịch vụ|service/i.test(`${item.itemType || ''} ${item.category || ''} ${item.unit || ''}`);
        if (isService) continue;
        const qty = Number(item.quantity ?? item.stockQty ?? 0);
        const minQty = Number(item.minStock ?? item.reorderLevel ?? 0);
        if (qty < 0) {
          findings.push(makeFinding({
            id: `inv-neg-${item.sku || item.key}`,
            group: meta.key,
            severity: 'urgent',
            title: `Tồn kho âm: ${item.sku || item.key} - ${item.name} (${qty} ${item.unit || ''})`,
            refCode: item.sku || item.key,
            source: 'finance_inventory',
            reason: 'Số lượng tồn kho nhỏ hơn 0 gây sai giá vốn xuất kho.',
            action: 'Kiểm tra phiếu nhập/xuất thiếu hoặc đảo thứ tự ngày chứng từ.',
            route: '/admin/finance/inventory',
          }));
        } else if (minQty > 0 && qty <= minQty) {
          findings.push(makeFinding({
            id: `inv-low-${item.sku || item.key}`,
            group: meta.key,
            severity: 'missing',
            title: `Tồn kho dưới định mức tối thiểu: ${item.sku || item.key} (${qty}/${minQty})`,
            refCode: item.sku || item.key,
            source: 'finance_inventory',
            reason: `Số tồn hiện tại (${qty}) chạm hoặc thấp hơn định mức (${minQty}).`,
            action: 'Lập đề nghị mua hàng bổ sung tồn kho.',
            route: '/admin/finance/inventory',
          }));
        }
      }

      for (const trf of trfRes.rows) {
        if (/đang chuyển|chờ nhận|in_transit|pending/i.test(String(trf.status || ''))) {
          findings.push(makeFinding({
            id: `inv-trf-${trf.code || trf.key}`,
            group: meta.key,
            severity: 'missing',
            title: `Phiếu chuyển kho chưa xác nhận nhận hàng: ${trf.code || trf.key}`,
            refCode: trf.code || trf.key,
            date: trf.transferDate || trf.date,
            source: 'finance_warehouse_transfers',
            reason: 'Hàng đã xuất kho nguồn nhưng kho đích chưa xác nhận nhập.',
            action: 'Xác nhận nhập kho đích hoặc hủy phiếu chuyển nếu không phát sinh.',
            route: '/admin/finance/inventory',
          }));
        }
      }

      for (const st of stocktakeRes.rows) {
        const variance = Number(st.varianceValue || st.varianceQty || 0);
        if (variance !== 0 && !/đã xử lý|hoàn tất/i.test(String(st.status || ''))) {
          findings.push(makeFinding({
            id: `inv-st-${st.code || st.key}`,
            group: meta.key,
            severity: 'suspect',
            title: `Biên bản kiểm kê kho có chênh lệch chưa xử lý: ${st.code || st.key}`,
            refCode: st.code || st.key,
            date: st.auditDate || st.date,
            amountVnd: Number(st.varianceValue || 0),
            source: 'finance_stocktakes',
            reason: 'Chênh lệch kiểm kê cần hạch toán xử lý qua TK 1381/3381.',
            action: 'Mở Kiểm kê kho để lập bút toán điều chỉnh thừa/thiếu.',
            route: '/admin/finance/inventory',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 3: PURCHASING
    // ------------------------------------------------------------------
    else if (meta.key === 'purchasing') {
      const [prRes, docRes, gitRes, inInvRes] = await Promise.all([
        safeCollectionAll(db, 'finance_purchase_requests', { maxRows: 2000 }, overrides),
        safeQueryAll(
          db,
          'finance_documents:purchase',
          "SELECT id, code, subtype, partner_name, description, amount, paid_amount, document_date, due_date, status FROM finance_documents WHERE document_type = 'purchase' AND status <> 'Đã hủy' ORDER BY document_date DESC LIMIT 2000",
          [],
          { maxRows: 2000, countSql: "SELECT COUNT(*) AS cnt FROM finance_documents WHERE document_type = 'purchase' AND status <> 'Đã hủy'" },
          overrides,
        ),
        safeCollectionAll(db, 'finance_goods_in_transit', { maxRows: 2000 }, overrides),
        safeQueryAll(
          db,
          'finance_input_einvoices',
          "SELECT id, invoice_number, seller_name, invoice_date, total_amount, status FROM finance_input_einvoices WHERE status <> 'cancelled' LIMIT 2000",
          [],
          { maxRows: 2000, countSql: "SELECT COUNT(*) AS cnt FROM finance_input_einvoices WHERE status <> 'cancelled'" },
          overrides,
        ),
      ]);
      track(prRes); track(docRes); track(gitRes); track(inInvRes);

      for (const pr of prRes.rows) {
        if (!inDateRange(pr.requestDate, range)) continue;
        if (/chờ xác định|chờ duyệt|pending/i.test(String(pr.status || ''))) {
          findings.push(makeFinding({
            id: `pr-pend-${pr.requestNumber || pr.key}`,
            group: meta.key,
            severity: 'missing',
            title: `Đề nghị mua sắm chờ xử lý: ${pr.requestNumber || pr.key} (${pr.departmentName || ''})`,
            refCode: pr.requestNumber || pr.key,
            date: pr.requestDate,
            amountVnd: Number(pr.estimatedTotal || 0),
            source: 'finance_purchase_requests',
            reason: `Trạng thái hiện tại: ${pr.status}. Hạn giao: ${pr.deliveryDeadline || 'chưa ghi'}.`,
            action: 'Xác định nhà cung cấp và lập đơn mua hàng.',
            route: '/admin/finance/purchasing/requests',
          }));
        }
      }

      for (const git of gitRes.rows) {
        const remQty = Number(git.remainingQuantity ?? git.quantity ?? 0);
        if (remQty > 0 && !/đã nhập đủ|hoàn tất|received/i.test(String(git.status || ''))) {
          const overdue = git.expectedArrivalDate && git.expectedArrivalDate < today;
          findings.push(makeFinding({
            id: `git-151-${git.invoiceNumber || git.key}`,
            group: meta.key,
            severity: overdue ? 'urgent' : 'missing',
            title: `Hàng mua đang đi đường (TK 151) chưa nhập kho đủ: ${git.invoiceNumber || git.key}`,
            refCode: git.invoiceNumber || git.key,
            date: git.expectedArrivalDate || git.invoiceDate,
            amountVnd: Number(git.amountVnd || 0),
            source: 'finance_goods_in_transit',
            reason: overdue ? `Đã quá ngày dự kiến về kho (${git.expectedArrivalDate}).` : `Còn ${remQty} đơn vị đang đi đường.`,
            action: 'Kiểm tra tiến độ giao hàng và làm phiếu nhập kho kết chuyển TK 151 sang TK 156.',
            route: '/admin/finance/purchasing',
          }));
        }
      }

      for (const d of docRes.rows) {
        if (!inDateRange(d.document_date, range)) continue;
        const remaining = Math.max(0, Number(d.amount || 0) - Number(d.paid_amount || 0));
        if (remaining > 0 && d.due_date && d.due_date < today) {
          findings.push(makeFinding({
            id: `pur-od-${d.code}`,
            group: meta.key,
            severity: 'urgent',
            title: `Chứng từ mua hàng quá hạn thanh toán: ${d.code} - ${d.partner_name}`,
            refCode: d.code,
            date: d.due_date,
            amountVnd: remaining,
            source: 'finance_documents',
            reason: `Hạn thanh toán ${d.due_date}, còn nợ ${remaining.toLocaleString('vi-VN')} đ.`,
            action: 'Đối chiếu công nợ nhà cung cấp và lập lệnh chi thanh toán.',
            route: '/admin/finance/purchasing',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 4: SALES
    // ------------------------------------------------------------------
    else if (meta.key === 'sales') {
      const [saleRes, einvRes] = await Promise.all([
        safeQueryAll(
          db,
          'finance_documents:sale',
          "SELECT id, code, subtype, partner_name, description, amount, paid_amount, document_date, due_date, status FROM finance_documents WHERE document_type = 'sale' AND status <> 'Đã hủy' ORDER BY document_date DESC LIMIT 2000",
          [],
          { maxRows: 2000, countSql: "SELECT COUNT(*) AS cnt FROM finance_documents WHERE document_type = 'sale' AND status <> 'Đã hủy'" },
          overrides,
        ),
        safeQueryAll(
          db,
          'tax_hub_einvoices:sales_link',
          "SELECT id, invoice_number, reference_code, issued_date, total_amount, status FROM tax_hub_einvoices WHERE status <> 'cancelled' LIMIT 2000",
          [],
          { maxRows: 2000, countSql: "SELECT COUNT(*) AS cnt FROM tax_hub_einvoices WHERE status <> 'cancelled'" },
          overrides,
        ),
      ]);
      track(saleRes); track(einvRes);

      for (const s of saleRes.rows) {
        if (!inDateRange(s.document_date, range)) continue;
        const amt = Number(s.amount || 0);
        const paid = Number(s.paid_amount || 0);
        const rem = amt - paid;
        if (paid > amt) {
          findings.push(makeFinding({
            id: `sale-overpay-${s.code}`,
            group: meta.key,
            severity: 'urgent',
            title: `Thu vượt giá trị chứng từ bán hàng: ${s.code} (${s.partner_name})`,
            refCode: s.code,
            date: s.document_date,
            amountVnd: paid - amt,
            source: 'finance_documents',
            reason: `Đã thu ${paid.toLocaleString('vi-VN')} đ trên chứng từ ${amt.toLocaleString('vi-VN')} đ (nghi thu trùng hoặc khách trả thừa).`,
            action: 'Kiểm tra lịch sử thanh toán để hoàn tiền hoặc đối trừ đơn khác.',
            route: '/admin/finance/sales',
          }));
        } else if (rem > 0 && s.due_date && s.due_date < today) {
          findings.push(makeFinding({
            id: `sale-od-${s.code}`,
            group: meta.key,
            severity: 'urgent',
            title: `Công nợ bán hàng quá hạn thu: ${s.code} - ${s.partner_name}`,
            refCode: s.code,
            date: s.due_date,
            amountVnd: rem,
            source: 'finance_documents',
            reason: `Quá hạn thanh toán từ ${s.due_date}, còn phải thu ${rem.toLocaleString('vi-VN')} đ.`,
            action: 'Gửi đối chiếu và nhắc nợ khách hàng.',
            route: '/admin/finance/sales',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 5: POS, COD, E-COMMERCE
    // ------------------------------------------------------------------
    else if (meta.key === 'pos_cod_ecom') {
      const [posRes, ecomRes, shipRes] = await Promise.all([
        safeCollectionAll(db, 'finance_pos_shifts', { maxRows: 1000 }, overrides),
        safeCollectionAll(db, 'finance_ecommerce_settlements', { maxRows: 1000 }, overrides),
        safeCollectionAll(db, 'finance_shipments', { maxRows: 1000 }, overrides),
      ]);
      track(posRes); track(ecomRes); track(shipRes);

      for (const sh of posRes.rows) {
        if (!inDateRange(sh.openedAt || sh.shiftDate, range)) continue;
        if (/đang mở|open/i.test(String(sh.status || ''))) {
          findings.push(makeFinding({
            id: `pos-open-${sh.code || sh.key}`,
            group: meta.key,
            severity: 'missing',
            title: `Ca bán lẻ POS chưa chốt ca: ${sh.code || sh.key}`,
            refCode: sh.code || sh.key,
            date: String(sh.openedAt || sh.shiftDate || '').slice(0, 10),
            amountVnd: Number(sh.expectedCashVnd || sh.totalSalesVnd || 0),
            source: 'finance_pos_shifts',
            reason: 'Ca POS vẫn đang mở, chưa đối chiếu tiền mặt thực tế và doanh thu.',
            action: 'Thực hiện kiểm két và đóng ca bán hàng.',
            route: '/admin/finance/pos',
          }));
        } else if (Number(sh.varianceVnd || 0) !== 0) {
          findings.push(makeFinding({
            id: `pos-var-${sh.code || sh.key}`,
            group: meta.key,
            severity: 'urgent',
            title: `Lệch két tiền ca POS ${sh.code || sh.key}: ${Number(sh.varianceVnd).toLocaleString('vi-VN')} đ`,
            refCode: sh.code || sh.key,
            date: String(sh.closedAt || sh.shiftDate || '').slice(0, 10),
            amountVnd: Number(sh.varianceVnd),
            source: 'finance_pos_shifts',
            reason: 'Tiền kiểm két thực tế lệch so với doanh thu thu tiền mặt trong ca.',
            action: 'Kiểm tra lại biên lai hoàn/hủy đơn trong ca.',
            route: '/admin/finance/pos',
          }));
        }
      }

      for (const ec of ecomRes.rows) {
        if (!inDateRange(ec.settlementDate || ec.date, range)) continue;
        if (/chờ đối soát|pending|mismatch/i.test(String(ec.status || ''))) {
          findings.push(makeFinding({
            id: `ecom-${ec.code || ec.key}`,
            group: meta.key,
            severity: 'missing',
            title: `Bảng kê sàn TMĐT chờ đối soát: ${ec.platform || ''} ${ec.code || ec.key}`,
            refCode: ec.code || ec.key,
            date: ec.settlementDate || ec.date,
            amountVnd: Number(ec.netPayoutVnd || 0),
            source: 'finance_ecommerce_settlements',
            reason: 'Chưa đối khớp tiền sàn thực trả với đơn hàng, phí sàn và voucher.',
            action: 'Đối soát bảng kê sàn và ghi nhận doanh thu + phí bán hàng.',
            route: '/admin/finance/ecommerce',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 6: TREASURY, BANK, WALLETS
    // ------------------------------------------------------------------
    else if (meta.key === 'treasury_bank') {
      const [bankRes, stmtRes, cashRes, loanRes] = await Promise.all([
        safeQueryAll(db, 'finance_bank_accounts', 'SELECT id, bank_name, account_number, opening_balance, status FROM finance_bank_accounts', [], { maxRows: 500 }, overrides),
        safeQueryAll(
          db,
          'tax_hub_bank_transactions',
          'SELECT id, bank_account_id, bank_brand, transaction_date, transfer_type, amount, reference_code, content, reconcile_status FROM tax_hub_bank_transactions ORDER BY transaction_date DESC LIMIT 5000',
          [],
          { maxRows: 5000, countSql: 'SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions' },
          overrides,
        ),
        safeQueryAll(
          db,
          'finance_cash_transactions',
          "SELECT id, code, transaction_type, source, source_account_id, source_document, amount, transaction_date, status, note FROM finance_cash_transactions WHERE status <> 'Đã hủy' ORDER BY transaction_date DESC LIMIT 5000",
          [],
          { maxRows: 5000, countSql: "SELECT COUNT(*) AS cnt FROM finance_cash_transactions WHERE status <> 'Đã hủy'" },
          overrides,
        ),
        safeCollectionAll(db, 'finance_loans', { maxRows: 1000 }, overrides),
      ]);
      track(bankRes); track(stmtRes); track(cashRes); track(loanRes);

      const postedBankIds = new Set(
        cashRes.rows
          .map((c) => String(c.source_document || ''))
          .filter((s) => s.startsWith('bank-tx:'))
          .map((s) => s.replace(/^bank-tx:/, '')),
      );

      const unpostedStmts = stmtRes.rows.filter((s) => inDateRange(s.transaction_date, range) && !postedBankIds.has(s.id) && s.reconcile_status !== 'matched');
      if (unpostedStmts.length > 0) {
        const totalIn = unpostedStmts.filter((s) => s.transfer_type === 'in').reduce((sum, s) => sum + Number(s.amount || 0), 0);
        const totalOut = unpostedStmts.filter((s) => s.transfer_type === 'out').reduce((sum, s) => sum + Number(s.amount || 0), 0);
        findings.push(makeFinding({
          id: 'bank-unposted-summary',
          group: meta.key,
          severity: 'urgent',
          title: `${unpostedStmts.length} giao dịch sao kê ngân hàng/ví chưa ghi vào Sổ Thu chi`,
          date: String(unpostedStmts[0]?.transaction_date || '').slice(0, 10),
          amountVnd: totalIn + totalOut,
          source: 'tax_hub_bank_transactions vs finance_cash_transactions',
          reason: `Tiền vào chưa ghi: ${totalIn.toLocaleString('vi-VN')} đ; Tiền ra chưa ghi: ${totalOut.toLocaleString('vi-VN')} đ.`,
          action: 'Rà soát tính chất từng khoản (bán hàng, góp vốn, lãi, chi phí) rồi đối soát ghi sổ.',
          route: '/admin/finance/cash/transactions',
        }));
      }

      const pendingCash = cashRes.rows.filter((c) => inDateRange(c.transaction_date, range) && /chờ duyệt|nháp|pending|draft/i.test(String(c.status || '')));
      if (pendingCash.length > 0) {
        findings.push(makeFinding({
          id: 'cash-pending-approval',
          group: meta.key,
          severity: 'missing',
          title: `${pendingCash.length} phiếu Thu/Chi đang chờ duyệt chưa ghi sổ chính thức`,
          refCode: pendingCash.slice(0, 3).map((c) => c.code).join(', '),
          date: String(pendingCash[0]?.transaction_date || '').slice(0, 10),
          amountVnd: pendingCash.reduce((s, c) => s + Number(c.amount || 0), 0),
          source: 'finance_cash_transactions',
          reason: 'Phiếu chưa duyệt chưa phản ánh vào số dư thực tế và Sổ Cái.',
          action: 'Kiểm tra chứng từ gốc và phê duyệt các phiếu hợp lệ.',
          route: '/admin/finance/cash/transactions',
        }));
      }

      for (const l of loanRes.rows) {
        if (l.maturityDate && l.maturityDate <= today && Number(l.remainingPrincipal ?? l.principal ?? 0) > 0 && !/đã tất toán|hoàn tất/i.test(String(l.status || ''))) {
          findings.push(makeFinding({
            id: `loan-due-${l.code || l.key}`,
            group: meta.key,
            severity: 'urgent',
            title: `Khế ước vay đến hoặc quá hạn tất toán: ${l.code || l.key}`,
            refCode: l.code || l.key,
            date: l.maturityDate,
            amountVnd: Number(l.remainingPrincipal ?? l.principal ?? 0),
            source: 'finance_loans',
            reason: `Ngày đáo hạn ${l.maturityDate}, dư nợ gốc còn lại chưa tất toán.`,
            action: 'Lập phiếu trả nợ gốc/lãi hoặc gia hạn khế ước.',
            route: '/admin/finance/loans',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 7: DEBTS (AR 131 / AP 331)
    // ------------------------------------------------------------------
    else if (meta.key === 'debts') {
      const [docRes, badDebtRes] = await Promise.all([
        safeQueryAll(
          db,
          'finance_documents:debts',
          "SELECT id, code, document_type, partner_name, amount, paid_amount, document_date, due_date, status FROM finance_documents WHERE document_type IN ('sale', 'purchase') AND status <> 'Đã hủy' LIMIT 3000",
          [],
          { maxRows: 3000, countSql: "SELECT COUNT(*) AS cnt FROM finance_documents WHERE document_type IN ('sale', 'purchase') AND status <> 'Đã hủy'" },
          overrides,
        ),
        safeCollectionAll(db, 'finance_bad_debt_dossiers', { maxRows: 1000 }, overrides),
      ]);
      track(docRes); track(badDebtRes);

      const overdueAr = docRes.rows.filter((d) => d.document_type === 'sale' && inDateRange(d.document_date, range) && Number(d.amount || 0) > Number(d.paid_amount || 0) && d.due_date && d.due_date < today);
      const overdueAp = docRes.rows.filter((d) => d.document_type === 'purchase' && inDateRange(d.document_date, range) && Number(d.amount || 0) > Number(d.paid_amount || 0) && d.due_date && d.due_date < today);

      if (overdueAr.length > 0) {
        findings.push(makeFinding({
          id: 'debt-ar-overdue',
          group: meta.key,
          severity: 'urgent',
          title: `${overdueAr.length} chứng từ phải thu (TK 131) đã quá hạn thanh toán`,
          refCode: overdueAr.slice(0, 3).map((d) => d.code).join(', '),
          date: overdueAr[0]?.due_date,
          amountVnd: overdueAr.reduce((s, d) => s + (Number(d.amount || 0) - Number(d.paid_amount || 0)), 0),
          source: 'finance_documents',
          reason: 'Quá ngày hạn thu theo hợp đồng/hóa đơn.',
          action: 'Gửi biên bản đối chiếu công nợ và đôn đốc thu hồi.',
          route: '/admin/finance/debts',
        }));
      }
      if (overdueAp.length > 0) {
        findings.push(makeFinding({
          id: 'debt-ap-overdue',
          group: meta.key,
          severity: 'urgent',
          title: `${overdueAp.length} chứng từ phải trả nhà cung cấp (TK 331) đã quá hạn`,
          refCode: overdueAp.slice(0, 3).map((d) => d.code).join(', '),
          date: overdueAp[0]?.due_date,
          amountVnd: overdueAp.reduce((s, d) => s + (Number(d.amount || 0) - Number(d.paid_amount || 0)), 0),
          source: 'finance_documents',
          reason: 'Quá hạn thanh toán với nhà cung cấp.',
          action: 'Sắp xếp lịch chi trả để tránh phạt chậm thanh toán.',
          route: '/admin/finance/debts',
        }));
      }
      for (const bd of badDebtRes.rows) {
        if (!/đã xóa sổ|đã thu hồi|closed/i.test(String(bd.status || '')) && Number(bd.overdueDays || 0) >= 180) {
          findings.push(makeFinding({
            id: `debt-bad-${bd.invoiceReference || bd.key}`,
            group: meta.key,
            severity: 'suspect',
            title: `Hồ sơ nợ khó đòi quá hạn ${bd.overdueDays} ngày: ${bd.partnerName}`,
            refCode: bd.invoiceReference || bd.key,
            date: bd.dueDate,
            amountVnd: Number(bd.grossReceivableVnd || 0),
            source: 'finance_bad_debt_dossiers',
            reason: 'Cần đánh giá trích lập dự phòng phải thu khó đòi (TK 2293 theo TT 48/2019).',
            action: 'Kiểm tra hồ sơ đối chiếu công nợ và trích lập dự phòng cuối kỳ.',
            route: '/admin/finance/debts',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 8: E-INVOICES
    // ------------------------------------------------------------------
    else if (meta.key === 'einvoices') {
      const [outRes, inRes] = await Promise.all([
        safeQueryAll(
          db,
          'tax_hub_einvoices',
          'SELECT id, invoice_series, invoice_number, reference_code, issued_date, total_amount, cqt_code, status, last_error FROM tax_hub_einvoices ORDER BY created_at DESC LIMIT 3000',
          [],
          { maxRows: 3000, countSql: 'SELECT COUNT(*) AS cnt FROM tax_hub_einvoices' },
          overrides,
        ),
        safeQueryAll(
          db,
          'finance_input_einvoices',
          'SELECT id, invoice_series, invoice_number, invoice_date, seller_name, total_amount, payment_method, non_cash_required, non_cash_compliant, status FROM finance_input_einvoices ORDER BY invoice_date DESC LIMIT 3000',
          [],
          { maxRows: 3000, countSql: 'SELECT COUNT(*) AS cnt FROM finance_input_einvoices' },
          overrides,
        ),
      ]);
      track(outRes); track(inRes);

      const drafts = outRes.rows.filter((e) => inDateRange(e.issued_date, range) && (e.status === 'draft' || e.status === 'pending'));
      const errored = outRes.rows.filter((e) => inDateRange(e.issued_date, range) && (e.status === 'error' || e.status === 'failed' || e.last_error));
      const issuedNoCqt = outRes.rows.filter((e) => inDateRange(e.issued_date, range) && e.status === 'issued' && !String(e.cqt_code || '').trim());

      if (errored.length > 0) {
        findings.push(makeFinding({
          id: 'einv-errors',
          group: meta.key,
          severity: 'urgent',
          title: `${errored.length} hóa đơn điện tử đầu ra bị lỗi ký/phát hành`,
          refCode: errored.slice(0, 3).map((e) => e.invoice_number || e.reference_code).join(', '),
          date: errored[0]?.issued_date,
          amountVnd: errored.reduce((s, e) => s + Number(e.total_amount || 0), 0),
          source: 'tax_hub_einvoices',
          reason: sanitizeUntrustedText(errored[0]?.last_error || 'Lỗi gửi cơ quan thuế hoặc ký số.', 160),
          action: 'Mở danh sách Hóa đơn điện tử để kiểm tra nguyên nhân và phát hành lại.',
          route: '/admin/finance/e-invoice/list',
        }));
      }
      if (drafts.length > 0) {
        findings.push(makeFinding({
          id: 'einv-drafts',
          group: meta.key,
          severity: 'missing',
          title: `${drafts.length} hóa đơn điện tử đang ở trạng thái Nháp / Chờ phát hành`,
          refCode: drafts.slice(0, 3).map((e) => e.reference_code || e.invoice_number).join(', '),
          date: drafts[0]?.issued_date,
          amountVnd: drafts.reduce((s, e) => s + Number(e.total_amount || 0), 0),
          source: 'tax_hub_einvoices',
          reason: 'Hóa đơn nháp chưa có hiệu lực pháp lý và chưa gửi cơ quan thuế.',
          action: 'Kiểm tra thông tin người mua, hàng hóa rồi xác nhận phát hành nếu hợp lệ.',
          route: '/admin/finance/e-invoice/list',
        }));
      }
      if (issuedNoCqt.length > 0) {
        findings.push(makeFinding({
          id: 'einv-no-cqt',
          group: meta.key,
          severity: 'suspect',
          title: `${issuedNoCqt.length} hóa đơn đã phát hành chưa thấy mã cơ quan thuế (CQT)`,
          refCode: issuedNoCqt.slice(0, 3).map((e) => e.invoice_number).join(', '),
          date: issuedNoCqt[0]?.issued_date,
          source: 'tax_hub_einvoices',
          reason: 'Cần xác minh loại hóa đơn có mã hay không mã CQT hoặc đồng bộ lại trạng thái.',
          action: 'Đồng bộ trạng thái hóa đơn từ nhà cung cấp HĐĐT.',
          route: '/admin/finance/e-invoice/list',
        }));
      }
      const nonCashBad = inRes.rows.filter((e) => inDateRange(e.invoice_date, range) && Number(e.non_cash_required) === 1 && Number(e.non_cash_compliant) === 0);
      if (nonCashBad.length > 0) {
        findings.push(makeFinding({
          id: 'einv-in-noncash',
          group: meta.key,
          severity: 'urgent',
          title: `${nonCashBad.length} hóa đơn đầu vào cần chứng từ thanh toán không dùng tiền mặt để khấu trừ GTGT`,
          refCode: nonCashBad.slice(0, 3).map((e) => e.invoice_number).join(', '),
          date: nonCashBad[0]?.invoice_date,
          amountVnd: nonCashBad.reduce((s, e) => s + Number(e.total_amount || 0), 0),
          source: 'finance_input_einvoices',
          reason: 'Theo Luật Thuế GTGT 48/2024 (hiệu lực 01/07/2025), hóa đơn từ 5 triệu đồng trở lên cần chứng từ thanh toán không dùng tiền mặt.',
          action: 'Bổ sung ủy nhiệm chi/sao kê chuyển khoản hoặc loại khỏi GTGT được khấu trừ.',
          route: '/admin/finance/purchasing/input-einvoices',
        }));
      }
    }

    // ------------------------------------------------------------------
    // GROUP 9: TAX
    // ------------------------------------------------------------------
    else if (meta.key === 'tax') {
      const [taxRes, payRes] = await Promise.all([
        safeCollectionAll(db, 'finance_tax', { maxRows: 1000 }, overrides),
        safeCollectionAll(db, 'finance_treasury_payments', { maxRows: 1000 }, overrides),
      ]);
      track(taxRes); track(payRes);

      for (const t of taxRes.rows) {
        if (!/đã nộp|hoàn tất|paid/i.test(String(t.status || ''))) {
          const isOverdue = t.deadline && t.deadline < today;
          findings.push(makeFinding({
            id: `tax-pend-${t.code || t.key}`,
            group: meta.key,
            severity: isOverdue ? 'urgent' : 'missing',
            title: `${isOverdue ? 'Quá hạn nộp' : 'Chờ nộp'} hồ sơ thuế: ${t.name || t.code}`,
            refCode: t.code || t.key,
            date: t.deadline || t.period,
            amountVnd: Number(t.amount || t.amountPayable || 0),
            source: 'finance_tax',
            reason: `Trạng thái: ${t.status || 'Chờ nộp'}. Hạn nộp: ${t.deadline || 'chưa ghi'}.`,
            action: 'Kiểm tra tờ khai, lập Giấy nộp tiền NSNN (Mẫu C1-02/NS) và nộp đúng hạn.',
            route: '/admin/finance/tax',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 10: GENERAL LEDGER & 11-POINT AUDIT
    // ------------------------------------------------------------------
    else if (meta.key === 'ledger_reports') {
      const [glRes, prepRes, defRes] = await Promise.all([
        safeCollectionAll(db, 'finance_general_ledger', { maxRows: 5000 }, overrides),
        safeCollectionAll(db, 'finance_prepaid', { maxRows: 1000 }, overrides),
        safeCollectionAll(db, 'finance_deferred_revenue', { maxRows: 1000 }, overrides),
      ]);
      track(glRes); track(prepRes); track(defRes);

      let unbalancedCount = 0;
      const sourceRefSeen = new Map();
      let dupSourceCount = 0;
      for (const e of glRes.rows) {
        if (!inDateRange(e.entryDate || e.date, range)) continue;
        if (Array.isArray(e.lines) && e.lines.length > 0) {
          const deb = e.lines.reduce((s, l) => s + Math.round(Number(l.debit || 0)), 0);
          const cred = e.lines.reduce((s, l) => s + Math.round(Number(l.credit || 0)), 0);
          if (deb !== cred) {
            unbalancedCount += 1;
            if (unbalancedCount <= 5) {
              findings.push(makeFinding({
                id: `gl-unbal-${e.voucherCode || e.key}`,
                group: meta.key,
                severity: 'urgent',
                title: `Bút toán Sổ Cái mất cân đối Nợ/Có: ${e.voucherCode || e.key}`,
                refCode: e.voucherCode || e.key,
                date: e.entryDate || e.date,
                amountVnd: Math.abs(deb - cred),
                source: 'finance_general_ledger',
                reason: `Tổng Nợ (${deb.toLocaleString('vi-VN')}) khác Tổng Có (${cred.toLocaleString('vi-VN')}).`,
                action: 'Kiểm tra và chỉnh sửa lại định khoản cân đối Nợ = Có.',
                route: '/admin/finance/general-ledger',
              }));
            }
          }
        }
        if (e.sourceModule && e.sourceReference && !/đã hủy|đảo/i.test(String(e.status || ''))) {
          const sig = `${e.sourceModule}::${e.sourceReference}`;
          if (sourceRefSeen.has(sig)) dupSourceCount += 1;
          else sourceRefSeen.set(sig, e.voucherCode || e.key);
        }
      }
      if (dupSourceCount > 0) {
        findings.push(makeFinding({
          id: 'gl-dup-source',
          group: meta.key,
          severity: 'suspect',
          title: `Phát hiện ${dupSourceCount} cặp bút toán nghi ghi trùng từ cùng chứng từ nguồn`,
          source: 'finance_general_ledger',
          reason: 'Cùng cặp mã phân hệ và mã chứng từ nguồn xuất hiện trên nhiều bút toán đang hiệu lực.',
          action: 'Mở Sổ Cái để rà soát và đảo bút toán trùng nếu xác nhận.',
          route: '/admin/finance/general-ledger',
        }));
      }

      const activePrepaid = prepRes.rows.filter((p) => Number(p.remainingAmount || 0) > 0 && /đang phân bổ/i.test(String(p.status || '')));
      if (activePrepaid.length > 0 && Number(activePrepaid[0].allocatedMonths || 0) < Number(activePrepaid[0].months || 0)) {
        findings.push(makeFinding({
          id: 'gl-prepaid-pending',
          group: meta.key,
          severity: 'missing',
          title: `${activePrepaid.length} khoản Chi phí trả trước (TK 242) còn số dư cần phân bổ định kỳ`,
          refCode: activePrepaid.slice(0, 3).map((p) => p.code).join(', '),
          amountVnd: activePrepaid.reduce((s, p) => s + Number(p.remainingAmount || 0), 0),
          source: 'finance_prepaid',
          reason: 'Cần chạy bút toán phân bổ TK 242 sang chi phí trước khi khóa sổ cuối tháng.',
          action: 'Mở Chi phí trả trước 242 để chạy phân bổ kỳ này.',
          route: '/admin/finance/prepaid-expenses',
        }));
      }
    }

    // ------------------------------------------------------------------
    // GROUP 11: HR, CONTRACTS, ATTENDANCE, PAYROLL, INSURANCE
    // ------------------------------------------------------------------
    else if (meta.key === 'hr_payroll_insurance') {
      const [usersRes, contractsRes, leaveRes, otRes, payrollRes, allocRes] = await Promise.all([
        safeQueryAll(
          db,
          'users_profiles',
          `SELECT u.id, u.employee_code, u.name, u.email, u.role, u.is_active, p.department, p.position, p.employment_status, p.join_date, p.salary_base
           FROM users u LEFT JOIN employee_profiles p ON p.user_id = u.id
           ${isAdmin ? '' : 'WHERE u.id = ?'}
           ORDER BY u.employee_code ASC LIMIT 2000`,
          isAdmin ? [] : [actor.id],
          { maxRows: 2000, countSql: isAdmin ? 'SELECT COUNT(*) AS cnt FROM users' : 'SELECT COUNT(*) AS cnt FROM users WHERE id = ?', countParams: isAdmin ? [] : [actor.id] },
          overrides,
        ),
        safeQueryAll(
          db,
          'contracts',
          `SELECT id, code, name, contract_category, employee_user_id, employee_code, employee_name, start_date, end_date, status, employee_sign_status
           FROM contracts
           ${isAdmin ? '' : 'WHERE employee_user_id = ?'}
           ORDER BY created_at DESC LIMIT 2000`,
          isAdmin ? [] : [actor.id],
          { maxRows: 2000 },
          overrides,
        ),
        safeCollectionAll(db, 'leave_requests', { maxRows: 2000 }, overrides),
        safeCollectionAll(db, 'attendance_overtime', { maxRows: 2000 }, overrides),
        isAdmin ? safeCollectionAll(db, 'finance_payroll_sheets', { maxRows: 500 }, overrides) : Promise.resolve({ ok: true, rows: [], totalCount: 0, returnedCount: 0, truncated: false }),
        safeCollectionAll(db, 'asset_allocations', { maxRows: 2000 }, overrides),
      ]);
      track(usersRes); track(contractsRes); track(leaveRes); track(otRes); track(payrollRes); track(allocRes);

      // Join by canonical employee_user_id / employee_code (NEVER users.length - contracts.length!)
      const activeLaborContractsByUid = new Set();
      const activeLaborContractsByCode = new Set();
      for (const c of contractsRes.rows) {
        if (c.contract_category === 'labor' && !/hết hạn|chấm dứt|đã hủy/i.test(String(c.status || ''))) {
          if (c.employee_user_id) activeLaborContractsByUid.add(c.employee_user_id);
          if (c.employee_code) activeLaborContractsByCode.add(c.employee_code);
        }
        if (/chờ ký/i.test(String(c.status || '')) || c.employee_sign_status === 'Chưa ký') {
          findings.push(makeFinding({
            id: `hr-ctr-sign-${c.code}`,
            group: meta.key,
            severity: 'missing',
            title: `Hợp đồng chưa hoàn tất chữ ký: ${c.code} (${c.employee_name || c.name})`,
            refCode: c.code,
            date: c.start_date,
            source: 'contracts',
            reason: `Trạng thái: ${c.status}, nhân viên: ${c.employee_sign_status || 'Chưa ký'}.`,
            action: 'Gửi nhắc ký số hoặc hoàn thiện ký kết hợp đồng.',
            route: '/admin/hr/contracts',
          }));
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(c.end_date || ''))) {
          const daysLeft = daysBetweenIso(today, c.end_date);
          if (daysLeft !== null && daysLeft <= 30 && daysLeft >= -30 && !/chấm dứt|đã hủy/i.test(String(c.status || ''))) {
            findings.push(makeFinding({
              id: `hr-ctr-exp-${c.code}`,
              group: meta.key,
              severity: daysLeft < 0 ? 'urgent' : 'missing',
              title: `Hợp đồng ${daysLeft < 0 ? 'đã hết hạn' : `sắp hết hạn sau ${daysLeft} ngày`}: ${c.code} (${c.employee_name})`,
              refCode: c.code,
              date: c.end_date,
              source: 'contracts',
              reason: `Ngày hết hạn: ${c.end_date}.`,
              action: 'Đánh giá gia hạn, chuyển chính thức hoặc làm thủ tục thanh lý hợp đồng.',
              route: '/admin/hr/contracts',
            }));
          }
        }
      }

      const activeAllocByEmpId = new Set(allocRes.rows.filter((a) => /đang sử dụng|đã cấp/i.test(String(a.status || ''))).map((a) => a.employeeId).filter(Boolean));
      const missingContractEmps = [];
      for (const u of usersRes.rows) {
        const isResigned = /nghỉ việc|thôi việc/i.test(String(u.employment_status || ''));
        if (isResigned && Number(u.is_active) === 1) {
          findings.push(makeFinding({
            id: `hr-resigned-active-${u.employee_code}`,
            group: meta.key,
            severity: 'urgent',
            title: `Nhân sự đã nghỉ việc nhưng tài khoản vẫn đang bật quyền đăng nhập: ${u.name} (${u.employee_code})`,
            refCode: u.employee_code,
            source: 'users + employee_profiles',
            reason: 'Rủi ro bảo mật: hồ sơ ghi Đã nghỉ việc nhưng tài khoản chưa bị khóa.',
            action: 'Thu hồi quyền và khóa tài khoản đăng nhập ngay.',
            route: '/admin/users',
          }));
        }
        if (isResigned && activeAllocByEmpId.has(u.id)) {
          findings.push(makeFinding({
            id: `hr-resigned-asset-${u.employee_code}`,
            group: meta.key,
            severity: 'urgent',
            title: `Nhân sự đã nghỉ việc chưa thu hồi hết tài sản cấp phát: ${u.name} (${u.employee_code})`,
            refCode: u.employee_code,
            source: 'employee_profiles + asset_allocations',
            reason: 'Vẫn còn phiếu cấp phát tài sản ở trạng thái Đang sử dụng.',
            action: 'Lập biên bản thu hồi tài sản bàn giao về kho.',
            route: '/admin/assets/allocations',
          }));
        }
        if (!isResigned && u.role !== 'ADMIN' && !activeLaborContractsByUid.has(u.id) && !activeLaborContractsByCode.has(u.employee_code)) {
          missingContractEmps.push(`${u.employee_code} (${u.name})`);
        }
      }
      if (isAdmin && missingContractEmps.length > 0) {
        findings.push(makeFinding({
          id: 'hr-missing-contracts',
          group: meta.key,
          severity: 'missing',
          title: `${missingContractEmps.length} nhân sự đang làm việc chưa có hợp đồng lao động gắn với hồ sơ`,
          refCode: missingContractEmps.slice(0, 4).join(', '),
          source: 'users vs contracts (khớp theo mã/ID nhân sự)',
          reason: `Danh sách mẫu: ${missingContractEmps.slice(0, 5).join(', ')}${missingContractEmps.length > 5 ? '...' : ''}.`,
          action: 'Bổ sung hoặc liên kết Hợp đồng lao động cho đúng ID nhân sự.',
          route: '/admin/hr/contracts',
        }));
      }

      const pendingLeaves = leaveRes.rows.filter((l) => (isAdmin || l.employeeId === actor?.id) && /chờ duyệt|pending/i.test(String(l.status || '')));
      if (pendingLeaves.length > 0) {
        findings.push(makeFinding({
          id: 'hr-pending-leaves',
          group: meta.key,
          severity: 'missing',
          title: `${pendingLeaves.length} đơn xin nghỉ phép đang chờ duyệt`,
          refCode: pendingLeaves.slice(0, 3).map((l) => l.code || l.employeeName).join(', '),
          date: pendingLeaves[0]?.fromDate,
          source: 'leave_requests',
          reason: 'Cần duyệt trước kỳ chốt bảng công cuối tháng.',
          action: 'Mở quản lý Nghỉ phép để phê duyệt hoặc từ chối.',
          route: '/admin/attendance/leaves',
        }));
      }
    }

    // ------------------------------------------------------------------
    // GROUP 12: CRM & SERVICE
    // ------------------------------------------------------------------
    else if (meta.key === 'crm_service') {
      const [crmRes, ticketRes] = await Promise.all([
        safeQueryAll(db, 'crm_contacts', 'SELECT id, code, name, contact_type, status FROM crm_contacts LIMIT 3000', [], { maxRows: 3000, countSql: 'SELECT COUNT(*) AS cnt FROM crm_contacts' }, overrides),
        safeCollectionAll(db, 'tickets', { maxRows: 2000 }, overrides),
      ]);
      track(crmRes); track(ticketRes);

      const openTickets = ticketRes.rows.filter((t) => !/hoàn thành|đã đóng|closed|resolved/i.test(String(t.status || '')));
      for (const tk of openTickets.slice(0, 8)) {
        const overdue = tk.dueDate && tk.dueDate < today;
        findings.push(makeFinding({
          id: `crm-tk-${tk.code || tk.key}`,
          group: meta.key,
          severity: overdue ? 'urgent' : 'missing',
          title: `Yêu cầu hỗ trợ ${overdue ? 'quá hạn SLA' : 'đang mở'}: ${tk.title || tk.subject || tk.code}`,
          refCode: tk.code || tk.key,
          date: tk.dueDate || String(tk._createdAt || '').slice(0, 10),
          source: 'tickets',
          reason: `Trạng thái: ${tk.status || 'Đang mở'}.`,
          action: 'Phân công xử lý và phản hồi khách hàng/người gửi.',
          route: '/admin/operations/tickets',
        }));
      }
    }

    // ------------------------------------------------------------------
    // GROUP 13: PROJECTS, TASKS & WORKFLOWS
    // ------------------------------------------------------------------
    else if (meta.key === 'projects_workflows') {
      const [tasksRes, costingRes, wfRes] = await Promise.all([
        safeQueryAll(
          db,
          'tasks',
          `SELECT id, code, title, status, priority, assignee_id, assignee_name, due_date, progress
           FROM tasks
           ${isAdmin ? '' : 'WHERE assignee_id = ?'}
           ORDER BY due_date ASC LIMIT 2000`,
          isAdmin ? [] : [actor.id],
          { maxRows: 2000 },
          overrides,
        ),
        isAdmin ? safeCollectionAll(db, 'finance_costing', { maxRows: 1000 }, overrides) : Promise.resolve({ ok: true, rows: [], totalCount: 0, returnedCount: 0, truncated: false }),
        safeCollectionAll(db, 'workflows', { maxRows: 1000 }, overrides),
      ]);
      track(tasksRes); track(costingRes); track(wfRes);

      for (const t of tasksRes.rows) {
        if (/hoàn thành|đã hủy|done|completed/i.test(String(t.status || ''))) continue;
        if (!t.assignee_id && !t.assignee_name) {
          findings.push(makeFinding({
            id: `task-unassigned-${t.code || t.id}`,
            group: meta.key,
            severity: 'missing',
            title: `Công việc chưa có người phụ trách: ${t.title}`,
            refCode: t.code || t.id.slice(0, 8),
            date: t.due_date,
            source: 'tasks',
            reason: 'Chưa gán nhân sự thực hiện.',
            action: 'Phân công người phụ trách và xác nhận hạn hoàn thành.',
            route: '/admin/tasks',
          }));
        } else if (t.due_date && t.due_date < today) {
          findings.push(makeFinding({
            id: `task-od-${t.code || t.id}`,
            group: meta.key,
            severity: 'urgent',
            title: `Công việc quá hạn (${t.due_date}): ${t.title}`,
            refCode: t.code || t.id.slice(0, 8),
            date: t.due_date,
            source: 'tasks',
            reason: `Phụ trách: ${t.assignee_name || 'chưa rõ'}, tiến độ ${Number(t.progress || 0)}%.`,
            action: 'Cập nhật tiến độ, gia hạn có lý do hoặc hoàn tất nghiệm thu.',
            route: '/admin/tasks',
          }));
        }
      }

      for (const p of costingRes.rows) {
        const totalCost = Number(p.materialCost || 0) + Number(p.directLabor || 0) + Number(p.infrastructureCost || 0) + Number(p.softwareLicense || 0) + Number(p.overheadCost || 0);
        const rev = Number(p.revenue || 0);
        if (rev > 0 && totalCost > rev) {
          findings.push(makeFinding({
            id: `proj-over-${p.code || p.key}`,
            group: meta.key,
            severity: 'urgent',
            title: `Dự án vượt chi phí so với doanh thu dự kiến: ${p.projectName || p.code}`,
            refCode: p.code || p.key,
            amountVnd: totalCost - rev,
            source: 'finance_costing',
            reason: `Chi phí ${totalCost.toLocaleString('vi-VN')} đ vượt doanh thu ${rev.toLocaleString('vi-VN')} đ.`,
            action: 'Rà soát định mức chi phí và phụ lục giá hợp đồng dự án.',
            route: '/admin/finance/costing',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 14: OFFICE, DOCUMENTS & ADMIN
    // ------------------------------------------------------------------
    else if (meta.key === 'office_admin') {
      const [docsRes, roomsRes, backupsRes] = await Promise.all([
        safeQueryAll(db, 'documents', 'SELECT id, title, status, updated_at FROM documents ORDER BY updated_at DESC LIMIT 1000', [], { maxRows: 1000 }, overrides),
        safeCollectionAll(db, 'meeting_room_bookings', { maxRows: 1000 }, overrides),
        safeCollectionAll(db, 'admin_backups', { maxRows: 50 }, overrides),
      ]);
      track(docsRes); track(roomsRes); track(backupsRes);

      const pendingSignDocs = docsRes.rows.filter((d) => /chờ ký|chờ duyệt|pending/i.test(String(d.status || '')));
      if (pendingSignDocs.length > 0) {
        findings.push(makeFinding({
          id: 'doc-pending-sign',
          group: meta.key,
          severity: 'missing',
          title: `${pendingSignDocs.length} văn bản/tài liệu đang chờ ký hoặc phê duyệt`,
          refCode: pendingSignDocs.slice(0, 3).map((d) => d.title).join(', '),
          date: String(pendingSignDocs[0]?.updated_at || '').slice(0, 10),
          source: 'documents',
          reason: 'Tài liệu chưa hoàn tất quy trình ký ban hành.',
          action: 'Mở phân hệ Văn bản để xem xét và ký duyệt.',
          route: '/admin/documents',
        }));
      }

      if (backupsRes.ok && backupsRes.rows.length === 0) {
        findings.push(makeFinding({
          id: 'admin-no-backup',
          group: meta.key,
          severity: 'missing',
          title: 'Hệ thống chưa có bản sao lưu dữ liệu gần đây',
          source: 'admin_backups',
          reason: 'Nên tạo bản sao lưu định kỳ trước các kỳ khóa sổ và quyết toán.',
          action: 'Vào Quản trị -> Sao lưu dữ liệu để tạo bản sao lưu an toàn.',
          route: '/admin/backups',
        }));
      }
    }

    // Determine exact status honestly (NEVER disguise error as 0!)
    let status = VICO_REVIEW_STATUS.OK_NO_ISSUES;
    let statusLabel = 'Đã kiểm và không thấy lỗi';
    if (errors.length > 0 && checkedRecords === 0 && findings.length === 0) {
      status = VICO_REVIEW_STATUS.ERROR;
      statusLabel = 'Lỗi đọc dữ liệu nguồn';
    } else if (errors.length > 0) {
      status = VICO_REVIEW_STATUS.PARTIAL;
      statusLabel = 'Đã kiểm một phần (một số nguồn lỗi)';
    } else if (findings.length > 0) {
      status = VICO_REVIEW_STATUS.HAS_FINDINGS;
      statusLabel = `Có ${findings.length} việc cần chú ý`;
    } else if (!hasAnySourceData) {
      status = range.isFiltered ? VICO_REVIEW_STATUS.NO_ACTIVITY : VICO_REVIEW_STATUS.NO_DATA;
      statusLabel = range.isFiltered ? 'Không có phát sinh trong kỳ lọc' : 'Chưa có dữ liệu phát sinh';
    }

    return {
      key: meta.key,
      label: meta.label,
      route: meta.route,
      status,
      statusLabel,
      checkedRecords,
      totalRecords,
      truncated,
      periodSupported,
      errors,
      findingCount: findings.length,
      findings: findings.slice(0, maxItems),
      summary: status === VICO_REVIEW_STATUS.HAS_FINDINGS
        ? findings.slice(0, 3).map((f) => f.title).join('; ')
        : status === VICO_REVIEW_STATUS.ERROR
          ? `Không đọc được nguồn: ${errors.map((e) => e.source).join(', ')}`
          : statusLabel,
    };
  }

  // Run groups in bounded concurrency batches of 5 to avoid DB lock spikes
  const groupResults = [];
  for (let i = 0; i < targetMetas.length; i += 5) {
    const batch = targetMetas.slice(i, i + 5);
    const batchRes = await Promise.all(batch.map((m) => runOneGroup(m)));
    groupResults.push(...batchRes);
  }

  const allFindings = groupResults.flatMap((g) => g.findings);
  const urgentFindings = allFindings.filter((f) => f.severity === 'urgent');
  const missingFindings = allFindings.filter((f) => f.severity === 'missing');
  const suspectFindings = allFindings.filter((f) => f.severity === 'suspect');
  const uncheckedOrFailedGroups = groupResults
    .filter((g) => [VICO_REVIEW_STATUS.ERROR, VICO_REVIEW_STATUS.PARTIAL, VICO_REVIEW_STATUS.FORBIDDEN].includes(g.status))
    .map((g) => ({ key: g.key, label: g.label, status: g.status, statusLabel: g.statusLabel, errors: g.errors }));

  // Overlap warnings (do NOT add overlapping amounts across purchasing/debts/treasury/einvoices!)
  const overlapWarnings = [];
  if (allFindings.some((f) => f.group === 'purchasing') && allFindings.some((f) => f.group === 'debts')) {
    overlapWarnings.push('Chứng từ mua hàng quá hạn và Công nợ phải trả (TK 331) có thể trùng nhau; không cộng dồn hai nhóm thành tổng nợ.');
  }
  if (allFindings.some((f) => f.group === 'sales') && allFindings.some((f) => f.group === 'debts')) {
    overlapWarnings.push('Công nợ bán hàng quá hạn và nhóm Công nợ phải thu (TK 131) phản ánh cùng chứng từ gốc; không cộng hai lần.');
  }

  return {
    checkedAt,
    timezone: VIETNAM_TZ,
    periodApplied: range,
    actorRole: isAdmin ? 'ADMIN' : 'USER',
    summary: {
      totalGroupsRequested: targetMetas.length,
      groupsWithFindings: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.HAS_FINDINGS).length,
      groupsClean: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.OK_NO_ISSUES).length,
      groupsNoActivityOrData: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.NO_ACTIVITY || g.status === VICO_REVIEW_STATUS.NO_DATA).length,
      groupsPartialOrError: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.ERROR || g.status === VICO_REVIEW_STATUS.PARTIAL).length,
      groupsForbidden: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.FORBIDDEN).length,
      urgentCount: urgentFindings.length,
      missingCount: missingFindings.length,
      suspectCount: suspectFindings.length,
      anyTruncated: groupResults.some((g) => g.truncated),
    },
    groups: groupResults,
    urgentFindings: urgentFindings.slice(0, 20),
    missingFindings: missingFindings.slice(0, 20),
    suspectFindings: suspectFindings.slice(0, 20),
    uncheckedOrFailedGroups,
    overlapWarnings,
  };
}

// =========================================================================
// 4. SEMANTIC INTENT CLASSIFIER FOR SERVER-SIDE PROACTIVE ORCHESTRATION
// =========================================================================

export function classifyVicoIntent(userText = '', sessionState = null) {
  const norm = normalizeVnText(userText);
  if (!norm) return { kind: 'general', runProactiveReview: false };

  // Narrow specific lookup (e.g. single invoice #75, single voucher code, single employee) -> DO NOT scan whole company!
  const isNarrowLookup = (
    /(hoa don\s*(so\s*)?#?\d+|phieu\s*(thu|chi)\s*[a-z0-9-]+|so chung tu\s*[a-z0-9-]+|ma\s*(nv|hd|kh|ncc|ts|ku)[-\s]?\d+|giao dich\s*\d{4,}|khoan\s*\d[\d.,]*\s*(k|tr|trieu|d|dong|vnd)?\b)/.test(norm)
    && !/(con gi|chua lam|tat ca|toan bo|check het|ra soat het|kiem tra het|kiem tra toan bo)/.test(norm)
  );
  if (isNarrowLookup) {
    return { kind: 'narrow_lookup', runProactiveReview: false };
  }

  // Date range extraction (Vietnam timezone)
  let periodPreset = '';
  if (/(thang truoc|thang vua roi|last month)/.test(norm)) periodPreset = 'last_month';
  else if (/(thang nay|this month)/.test(norm)) periodPreset = 'this_month';
  else if (/(hom nay|today|viec gap hom nay)/.test(norm)) periodPreset = 'today';
  else if (/(quy nay|this quarter)/.test(norm)) periodPreset = 'this_quarter';
  else if (/(nam nay|this year)/.test(norm)) periodPreset = 'this_year';

  // Asset missing candidate check ("tôi quên nhập máy nào", "thêm tài sản từ thu chi")
  if (/(quen nhap may|quen nhap tai san|may nao chua nhap|thiet bi chua nhap|them tai san.*thu chi|chua nhap tai san)/.test(norm) && !/(\bkho\b|ban hang|mua hang|tat ca|moi thu)/.test(norm)) {
    return { kind: 'assets_missing', runProactiveReview: true, groups: ['assets'], periodPreset };
  }

  // Wallet / cash balance discrepancy check ("tiền có lệch không", "kiểm tra thu chi")
  if (/(tien co lech|so du co lech|lech tien|kiem tra thu chi|vi co lech|sao ke co lech)/.test(norm) && !/(tat ca|toan bo|moi thu|\bkho\b|tai san)/.test(norm)) {
    return { kind: 'money_reconcile', runProactiveReview: true, groups: ['treasury_bank', 'einvoices'], verifyWalletBalance: true, periodPreset };
  }

  // Inventory specific ("kho có gì sai?")
  if (/(kho co gi sai|kiem tra kho|ton kho co sai|sai ton kho)/.test(norm) && !/(tat ca|toan bo|moi thu|tai san)/.test(norm)) {
    return { kind: 'inventory_audit', runProactiveReview: true, groups: ['inventory'], periodPreset };
  }

  // Urgent today ("việc gấp hôm nay")
  if (/(viec gap hom nay|viec khan cap|can lam gap|viec can lam hom nay)/.test(norm)) {
    return { kind: 'urgent_today', runProactiveReview: true, groups: null, periodPreset: '' };
  }

  // Follow-up "còn mấy cái khác..." -> check groups NOT yet checked or previously omitted!
  if (/(con may cai khac|con cai khac|con gi khac|nhom khac|phan he khac|bo sot)/.test(norm)) {
    const prevChecked = Array.isArray(sessionState?.checkedGroups) ? sessionState.checkedGroups : [];
    const remaining = VICO_REVIEW_GROUPS.map((g) => g.key).filter((k) => !prevChecked.includes(k));
    return {
      kind: 'followup_remaining',
      runProactiveReview: true,
      groups: remaining.length > 0 ? remaining : null,
      excludeGroups: remaining.length > 0 ? prevChecked : [],
      periodPreset,
    };
  }

  // Follow-up "tất cả cho tôi" / "làm cho tôi toàn bộ đi" / "làm co tôi toàn bộ đi" / "tiếp đi" / "xử lý luôn"
  if (/^(tat ca|tat ca cho toi|lam (cho|co) toi toan bo|lam het|xu ly het|xu ly luon|tiep|tiep di|kiem tra het|check het|ra soat het|toan bo di)\b/.test(norm)) {
    const isActionRequest = /(lam (cho|co) toi|lam het|xu ly het|xu ly luon)/.test(norm);
    return {
      kind: isActionRequest ? 'followup_deep_plan' : 'followup_all',
      runProactiveReview: true,
      groups: null,
      isSafeDeepPlanOnly: isActionRequest,
      periodPreset,
    };
  }

  // Broad proactive workspace review ("còn cái gì tôi chưa làm không á", "còn gì chưa làm", "thiếu gì", "ổn chưa", "kiểm tra tháng trước")
  if (/(con (cai )?gi (toi )?chua lam|chua lam gi|thieu gi|on chua|co van de gi|co gi sai|ra soat (toan bo|het|cong ty|doanh nghiep)|kiem tra (toan bo|het|thang truoc|thang nay|quy nay|nam nay)|check (het|all|toan bo))/.test(norm)) {
    return {
      kind: 'broad_review',
      runProactiveReview: true,
      groups: null,
      periodPreset,
    };
  }

  return { kind: 'general', runProactiveReview: false, periodPreset };
}
