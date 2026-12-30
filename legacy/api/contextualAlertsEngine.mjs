import { resolveNonCashThreshold } from './taxPolicyEngine.mjs';
import { activePrepaid, prepaidPeriodRecorded, prepaidRemaining } from './prepaidRules.mjs';
import { replacedInvoiceIds, pendingReplacements } from './invoiceLifecycle.mjs';
import { budgetActuals } from './budgetActuals.mjs';
import { WRONG_TRANSFER_REFUND_SCOPE } from './wrongTransferRefunds.mjs';
import { evaluateAccountingInvariants } from './accountingInvariants.mjs';
import { randomUUID } from 'node:crypto';
import db from './db.mjs';
import {
  computeDeduplicatedSettledVnd,
  indexBankCashVouchers,
  createLinkError,
  emitDomainEvent,
  safeJsonParse,
  toVndInt,
} from './documentLinksEngine.mjs';
import {
  DEFAULT_CONSUMER_BUYER_NAME,
  areBuyerNamesEquivalent,
  detectPaymentIntermediaryBuyer,
  isCustomNonDefaultBuyerName,
} from './invoiceComplianceRules.mjs';

export const ALERT_SEVERITIES = Object.freeze(['info', 'warning', 'error', 'blocker']);
export const ALERT_STATUSES = Object.freeze(['open', 'auto_closed', 'resolved', 'dismissed', 'excepted']);

const NON_SALES_CASH_CATEGORY_RE = /\b(von gop|gop von|vay|lai tien gui|hoan ung|thu ho|noi bo|chuyen quy|chuyen tien noi bo|chuyen khoan noi bo|rut tien|hoan tien|hoan thue|hoan tra|tra lai tien|chuyen nham|nop nham|tra nham|cho hoan tra|tien giu ho|tam giu|chua ro noi dung|chua xac dinh|cho doi chieu|ky quy|dat coc|bu tru cong no|xac nhan lien ket|xac nhan ky hop dong|thu nhap khac|boi thuong|nop thua)\b/;
const NON_SALES_BANK_CONTENT_RE = /\b(gop von|von gop|lai tien gui|bankapinotify|thanh toan trung gian (nap )?the cao|thanh toan the cao|chuyen khoan noi bo|chuyen tien noi bo|nop tam|chuyen nham|nop nham|cho hoan tra|xac nhan lien ket)\b/;

export function buildInternalTransferIndex(internalTransferRows = []) {
  const bankTxIds = new Set();
  const refs = new Set();
  for (const r of internalTransferRows || []) {
    const p = safeJsonParse(r?.payload_json ?? r, {});
    if (!p || String(p.status || '').trim() === 'Đã hủy') continue;
    const bankTxId = String(p.bankTxId || '').trim();
    if (bankTxId) bankTxIds.add(bankTxId);
    const bankRef = String(p.bankReference || '').trim().toUpperCase();
    if (bankRef) refs.add(bankRef);
  }
  return { bankTxIds, refs };
}

export function isNonSalesOrInternalCash(c = {}, transferIndex = null) {
  const desc = foldPlainAscii(`${c.category || ''} ${c.note || ''}`);
  if (NON_SALES_CASH_CATEGORY_RE.test(desc)) return true;
  if (NON_SALES_BANK_CONTENT_RE.test(desc)) return true;
  const sd = String(c.source_document || '').trim();
  if (NON_BANK_STATEMENT_PREFIXES.some((px) => sd.toLowerCase().startsWith(px))) return true;
  if (transferIndex) {
    if (sd.startsWith('bank-tx:') && transferIndex.bankTxIds.has(sd.slice('bank-tx:'.length).trim())) return true;
    const refUpper = String(c.reference || '').trim().toUpperCase();
    if (refUpper && transferIndex.refs.has(refUpper)) return true;
  }
  return false;
}

export function isNonSalesOrInternalBank(b = {}, cashByBankTxId = new Map(), transferIndex = null) {
  if (!b || String(b.transfer_type || '').toLowerCase() !== 'in') return true;
  const refUpper = String(b.reference_code || b.provider_tx_id || '').trim().toUpperCase();
  if (transferIndex) {
    if (transferIndex.bankTxIds.has(b.id)) return true;
    if (refUpper && transferIndex.refs.has(refUpper)) return true;
  }
  const linkedCash = cashByBankTxId instanceof Map ? cashByBankTxId.get(b.id) : null;
  if (linkedCash && linkedCash.status !== 'Đã hủy' && isNonSalesOrInternalCash(linkedCash, transferIndex)) return true;
  const contentFold = foldPlainAscii(`${b.content || ''} ${b.reference_code || ''}`);
  if (NON_SALES_BANK_CONTENT_RE.test(contentFold)) return true;
  return false;
}

function isGenericItemNamePlain(name) {
  const norm = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return ['', 'dich vu cong nghe thong tin', 'hang hoa, dich vu', 'hang hoa dich vu', 'dich vu so', 'nap so du dich vu tra truoc', 'wallet_topup', 'dv01'].includes(norm);
}

const NON_BANK_STATEMENT_PREFIXES = [
  'non-bank-settlement:',
  'platform-fee:',
  'intermediary:',
  'offset:',
  'wallet-settlement:',
];

const NON_BANK_ACCOUNT_OR_MEMO_RE = /(thesieure|gachthe|momo|zalopay|vnpay|shopeepay|shopee|tiktok|lazada|tiki|sendo|vi dien tu|trung gian|san tmdt|phi san|phi gach the|nap the|chiet khau the|khau tru san|bu tru cong no|phi ngan hang|phi chuyen khoan|phi duy tri|phi sms|rut tien|nop tien mat)/i;

function foldPlainAscii(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Gợi ý rà soát chứng từ, không quyết định khoản chi có được khấu trừ hay không.
function isNonPurchasePayment(text) {
  const memo = String(text || '').normalize('NFC').toLowerCase();
  const desc = foldPlainAscii(memo);
  // Không đồng nhất tiền thuê với tiền thuế khi tìm kiếm không dấu.
  if (/(?:^|[^\p{L}])(nộp|đóng) (tiền )?thuế(?!\p{L})/u.test(memo)) return true;
  if (!memo.includes('thuê') && /\b((nop|dong) (tien )?thue|thue (gtgt|vat|tndn|tncn|mon bai|xnk|nhap khau|xuat khau|thu nhap)|thue$)\b/.test(desc)) return true;
  return /\b(luong|bhxh|bao hiem|nsnn|noi bo|chuyen quy|tam ung|phi ngan hang|phi chuyen khoan|phi san|phi giao dich|phi cong thanh toan|chiet khau the|khau tru san|hoan tien|hoan tra|tra lai tien|chuyen nham|chi ho|tien gui ho|khong phuc vu sxkd|loai tru tndn|khong duoc tru|tra no vay|tra lai vay|rut tien|nop tien(?! thue)|co tuc|chia loi nhuan|ky quy|dat coc|bu tru cong no)\b/.test(desc);
}

export function needsPurchaseEvidence(c) {
  if (c.status !== 'Đã hoàn thành' || c.transaction_type !== 'Chi' || toVndInt(c.amount) <= 0) return false;
  if (String(c.purchase_purpose || '').trim() === 'no_invoice_b4_non_deductible') return false;
  const source = String(c.source_document || '').trim().toLowerCase();
  if (source && !source.startsWith('bank-tx:')) return false;
  return ![c.category, c.note].some(isNonPurchasePayment);
}

const FOREIGN_CONTRACTOR_OUTFLOW_RE = /(phan mem dich vu nuoc ngoai|nha thau nuoc ngoai|retailvisadn-|\b\d+(?:\.\d+)?-(?:usd|eur|sgd|gbp|aud|jpy)-|\b(?:apple\.com|apple inc|google play|google cloud|google workspace|google claude|anthropic|openai|chatgpt|cloudflare|hetzner|contabo|digitalocean|vultr|amazon web services|aws emea|github|vercel|netlify|stripe|layer shopping cart|namecheap|godaddy|microsoft ireland|meta platforms|facebook ads|tiktok pte|adobe systems|figma|slack technologies|atlassian|notion labs|canva pty|zoom video)\b)/i;

export function isForeignContractorOutflow(c = {}, bankById = null) {
  if (!needsPurchaseEvidence(c)) return false;
  const sd = String(c.source_document || '').trim();
  if (sd.startsWith('bank-tx:') && bankById instanceof Map) {
    const b = bankById.get(sd.slice('bank-tx:'.length).trim());
    if (b) {
      const flags = safeJsonParse(b.flags_json, []);
      if (Array.isArray(flags) && flags.includes('FCT_REQUIRED')) return true;
      if (FOREIGN_CONTRACTOR_OUTFLOW_RE.test(foldPlainAscii(b.content || ''))) return true;
    }
  }
  const text = foldPlainAscii(`${c.category || ''} ${c.counterparty || ''} ${c.note || ''}`);
  return FOREIGN_CONTRACTOR_OUTFLOW_RE.test(text);
}

export function isForeignOutflowCoveredByFct(c = {}, bankById = null, contractorTaxRecords = []) {
  if (!Array.isArray(contractorTaxRecords) || contractorTaxRecords.length === 0) return false;
  const cId = String(c.id || '').trim();
  const cCode = String(c.code || '').trim().toUpperCase();
  const cDate = String(c.transaction_date || '').slice(0, 10);
  const cAmt = toVndInt(c.amount);
  const sd = String(c.source_document || '').trim();
  const bankId = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '';
  const bankRow = bankId && bankById instanceof Map ? bankById.get(bankId) : null;
  const bankRef = String(bankRow?.reference_code || '').trim().toUpperCase();
  return contractorTaxRecords.some((rec) => {
    if (!rec || typeof rec !== 'object') return false;
    if (cId && String(rec.cashTransactionId || '').trim() === cId) return true;
    if (bankId && String(rec.bankTxId || '').trim() === bankId) return true;
    const cNo = String(rec.contractNo || '').trim().toUpperCase();
    if (cNo && ((cCode && cNo === cCode) || (bankRef && cNo === bankRef))) return true;
    const pDate = String(rec.paymentDate || '').slice(0, 10);
    const pAmt = toVndInt(rec.amount || rec.netPayment || 0);
    if (cDate && pDate === cDate && cAmt > 0 && pAmt === cAmt) return true;
    return false;
  });
}

export function cashVatRisk(c) {
  if (c.source !== 'petty' || c.transaction_type !== 'Chi' || c.status === 'Đã hủy') return null;
  if (String(c.purchase_purpose || '').trim() === 'non_deductible_cash' || String(c.note || '').includes('[Không khấu trừ GTGT]')) return null;
  const desc = [c.category, c.note].join(' ').normalize('NFC').toLowerCase();
  if ([c.category, c.note].some(isNonPurchasePayment)) return null;
  if (!/(mua|hóa đơn|dịch vụ|thuê|thiết bị|hàng hóa|vật tư|sửa chữa)/.test(desc)
    && !/\bthue (may|nha|van phong|xe|kho)\b/.test(foldPlainAscii(desc))) return null;
  const rule = resolveNonCashThreshold(String(c.transaction_date || '').slice(0, 10));
  return toVndInt(c.amount) >= rule.amount ? rule : null;
}

export function isNonBankSettlementVoucher(c = {}) {
  const sd = String(c.source_document || '').trim().toLowerCase();
  if (NON_BANK_STATEMENT_PREFIXES.some((px) => sd.startsWith(px))) return true;
  const acct = foldPlainAscii(c.account_name || '');
  const memo = foldPlainAscii(`${c.category || ''} ${c.note || ''}`);
  if (NON_BANK_ACCOUNT_OR_MEMO_RE.test(acct)) return true;
  if (NON_BANK_ACCOUNT_OR_MEMO_RE.test(memo)) return true;
  return false;
}

export function invoiceAmountMismatch(inv, bank, cash) {
  const invTotal = toVndInt(inv.total_amount);
  if (!['draft', 'issued', 'adjusted'].includes(inv.status) || invTotal <= 0) return null;
  const receipt = cash?.status === 'Đã hủy' ? null : cash;
  const source = [bank, receipt].find(row => row && toVndInt(row.amount) !== invTotal);
  if (!source) return null;
  const txAmt = toVndInt(source.amount);
  return { inv, invTotal, txAmt, variance: invTotal - txAmt, code: source.reference_code || source.code || '',
    conflict: Boolean(bank && receipt && toVndInt(bank.amount) !== toVndInt(receipt.amount)) };
}

export function findBankCashVouchersMissingStatement({
  cashRows = [],
  bankRows = [],
  cashToBankMap = new Map(),
  hasUploadedEvidence = () => false,
  bankById: providedBankById = null,
}) {
  const bankById = providedBankById || new Map(bankRows.map((b) => [b.id, b]));
  return cashRows.filter((c) => {
    if (c.status !== 'Đã hoàn thành' || c.source !== 'bank') return false;
    if (hasUploadedEvidence('cash_transaction', c.id)) return false;
    if (isNonBankSettlementVoucher(c)) return false;
    const sd = String(c.source_document || '').trim();
    if (sd.startsWith('bank-tx:') && bankById.has(sd.slice('bank-tx:'.length).trim())) return false;
    const linkedBank = cashToBankMap.get(c.id);
    if (linkedBank && bankById.has(linkedBank)) return false;
    const expectedDir = c.transaction_type === 'Chi' ? 'out' : 'in';
    const expectedAmt = toVndInt(c.amount);
    const refNorm = String(c.reference || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const cashDate = String(c.transaction_date || '').slice(0, 10);
    const fallbackBankHit = bankRows.find((b) => {
      if (String(b.transfer_type || '').toLowerCase() !== expectedDir) return false;
      if (toVndInt(b.amount) !== expectedAmt) return false;
      if (refNorm.length >= 4) {
        const pCode = String(b.payment_code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const rCode = String(b.reference_code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        if (pCode === refNorm || rCode === refNorm || String(b.content || '').toUpperCase().includes(refNorm)) return true;
      }
      const bDate = String(b.transaction_date || '').slice(0, 10);
      if (cashDate && bDate) {
        const d1 = new Date(`${cashDate}T00:00:00Z`).getTime();
        const d2 = new Date(`${bDate}T00:00:00Z`).getTime();
        if (Number.isFinite(d1) && Number.isFinite(d2) && Math.abs(d1 - d2) <= 86_400_000) return true;
      }
      return false;
    });
    return !fallbackBankHit;
  });
}

function formatDateVn(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '';
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
}

function summarizeNoteForUser(note, fallback = '') {
  const raw = String(note || '')
    .replace(/^MBCT\s+/i, '')
    .replace(/\b(?:DL8|DLC|S22)[A-Z0-9]+\/\d+\b/gi, '')
    .replace(/\bMa\s*GD\s*ACSP\/\s*[A-Z0-9]+/gi, '')
    .replace(/\bFT\d{10,}\b/g, '')
    .replace(/\(\s*(?:TK\s*nhan|STK|https?:\/\/|Ma\s*giao\s*dich)[^)]*\)?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const text = raw || String(fallback || '').trim();
  if (!text) return '';
  if (text.length <= 52) return text;
  let clipped = text.slice(0, 52).trim();
  const openCount = (clipped.match(/\(/g) || []).length;
  const closeCount = (clipped.match(/\)/g) || []).length;
  if (openCount > closeCount) {
    const lastOpen = clipped.lastIndexOf('(');
    if (lastOpen > 8) clipped = clipped.slice(0, lastOpen).trim();
  }
  clipped = clipped.replace(/[\s,;:-]+$/, '').trim();
  return clipped ? `${clipped}...` : `${text.slice(0, 52).trim()}...`;
}

export const ALERT_ACTION_LABELS = Object.freeze({
  NO_REVENUE_SOURCE_CONFIGURED: 'Thêm Nguồn thu',
  REVENUE_SOURCE_MISSING_ITEM: 'Thêm tên hàng hóa',
  EINVOICE_MISSING_REVENUE_SOURCE: 'Gắn Nguồn thu',
  BANK_TX_MISSING_REVENUE_SOURCE: 'Phân loại',
  CASH_TX_MISSING_REVENUE_SOURCE: 'Phân loại',
  SALES_DOC_MISSING_REVENUE_SOURCE: 'Gắn Nguồn thu',
  CASH_OUT_HAS_REVENUE_SOURCE: 'Gỡ Nguồn thu',
  REVENUE_SOURCE_INVALID_OR_MISMATCH: 'Sửa Nguồn thu',
  CASH_IN_WITHOUT_SALES_ORDER: 'Xử lý khoản thu',
  EINVOICE_WITHOUT_SALES_ORDER: 'Lập Đơn bán từ HĐĐT',
  EINVOICE_NON_SALES_INTERNAL: 'Xử lý Mẫu 04/SS',
  EINVOICE_DRAFT_PENDING_ISSUE: 'Phát hành HĐĐT',
  EINVOICE_REPLACEMENT_PENDING: 'Xem HĐ thay thế',
  BANK_IN_WITHOUT_CASH_OR_ORDER: 'Xử lý tiền vào',
  STOCK_MOVEMENT_WITHOUT_ORDER: 'Gắn Đơn hàng',
  CASH_OUT_WITHOUT_PURCHASE_DOC: 'Xử lý khoản chi',
  CASH_OUT_FOREIGN_FCT_REQUIRED: 'Xử lý chi nước ngoài',
  PURCHASE_REQUEST_WITHOUT_PO: 'Tạo Đơn mua hàng',
  PURCHASE_PURPOSE_MISSING: 'Chọn mục đích chi',
  BANK_INFLOW_UNCLASSIFIED: 'Mở Thu chi',
  BANK_OUT_WITHOUT_CASH_VOUCHER: 'Ghi sổ tiền ra',
  WRONG_TRANSFER_REFUND_PENDING: 'Chuyển trả tiền nhầm',
  GL_UNBALANCED_OR_EMPTY_ACCOUNT: 'Kiểm tra Sổ cái',
  GL_SUBLEDGER_BANK_MISMATCH: 'Đối chiếu TK 112',
  CASH_BANK_MISSING_ACCOUNT_ID: 'Gắn tài khoản ngân hàng',
  GL_SUBLEDGER_INTERMEDIARY_MISMATCH: 'Đối chiếu TK 1388',
  GL_EINVOICE_REVENUE_VAT_MISMATCH: 'Đối chiếu 511/33311',
  INTERMEDIARY_ACCOUNT_WRONG_LEDGER: 'Sửa TK trung gian',
  CANCELLED_DOC_DIRTY_LINKS: 'Dọn chứng từ đã hủy',
  TAX_OBLIGATION_STALE_VAT: 'Cập nhật thuế GTGT',
  ASSET_COST_INCLUDES_DEDUCTIBLE_VAT: 'Sửa nguyên giá',
  EINV_VAT_MATH_OR_DUPLICATE: 'Kiểm tra HĐĐT',
  COLLECTION_ON_BEHALF_INVOICED_OR_SOLD: 'Kiểm tra thu hộ',
  NON_DEDUCTIBLE_PURCHASE_HAS_VAT: 'Gỡ VAT không hợp lệ',
  DUPLICATE_SHOP_SOURCE_NAME: 'Đổi tên Nguồn thu',
  DUPLICATE_EVIDENCE_FILE: 'Kiểm tra tệp trùng',
  CASH_BANK_VOUCHER_MISSING_STATEMENT: 'Kiểm tra phiếu NH',
  EINVOICE_UNDETERMINED_PAYMENT: 'Tạo Phiếu thu',
  AR_PARTIAL_OPEN: 'Thu tiếp tiền còn thiếu',
  DEBT_OVERDUE: 'Thu hoặc trả nợ',
  PLATFORM_NET_MISMATCH: 'Kiểm tra tiền sàn',
  EINVOICE_GENERIC_ITEM_NAME: 'Sửa tên hàng hóa',
  EINVOICE_ISSUED_GENERIC_ITEM_NAME: 'Xem hóa đơn cần sửa',
  TAX_INPUT_EINVOICE_UNPOSTED: 'Ghi nhận Hóa đơn mua vào',
  INPUT_VAT_NONCASH_RISK: 'Kiểm tra cách trả tiền',
  INPUT_VAT_NONCASH_COMPLIANCE: 'Gắn chuyển khoản',
  ASSET_WITHOUT_ACQUISITION_DOC: 'Thêm Hóa đơn mua tài sản',
  ASSET_MISSING_DEPRECIATION: 'Tính khấu hao tài sản',
  ASSET_BROKEN_NO_REPAIR: 'Tạo phiếu sửa chữa',
  UNBALANCED_GL: 'Sửa Sổ cái',
  NEGATIVE_CASH_BALANCE: 'Bổ sung tiền mặt',
  HR_EMPLOYEE_MISSING_DEPARTMENT: 'Gắn Phòng ban',
  HR_ACTIVE_NO_CONTRACT: 'Xử lý hồ sơ',
  HR_CONTRACT_EXPIRED_OR_UNSIGNED: 'Gia hạn Hợp đồng',
  CONTRACT_EXPIRING_SOON: 'Gia hạn Hợp đồng',
  BHXH_UNENROLLED_ACTIVE: 'Đăng ký BHXH',
  HR_MID_MONTH_PRORATION: 'Kiểm tra ngày công',
  ATTENDANCE_PENDING_REQUESTS: 'Duyệt đơn nghỉ / tăng ca',
  CRM_PARTNER_MISSING_TAX_CODE: 'Thêm Mã số thuế',
  TASK_OVERDUE_INCOMPLETE: 'Cập nhật Công việc',
  PLAN_MILESTONE_OVERDUE: 'Cập nhật Kế hoạch',
  PROPOSAL_PENDING_APPROVAL: 'Duyệt Đề xuất',
  WORKFLOW_PENDING_REQUESTS: 'Duyệt Yêu cầu',
  LOAN_OVERDUE_OR_DUE_SOON: 'Cập nhật Khoản vay',
  ADVANCE_OVERDUE_UNSETTLED: 'Hoàn ứng',
  PREPAID_PENDING_ALLOCATION: 'Chia chi phí theo tháng',
  BUDGET_OVERRUN: 'Chỉnh Ngân sách',
  BANK_ACCOUNT_INCOMPLETE: 'Sửa TK Ngân hàng',
  TICKET_OVERDUE_OR_UNASSIGNED: 'Xử lý Yêu cầu hỗ trợ',
  DOCUMENT_PENDING_REVIEW: 'Kiểm tra hợp đồng',
  CERT_EXPIRED_OR_EXPIRING: 'Gia hạn Chữ ký số',
  SYSTEM_BACKUP_STALE_OR_MISSING: 'Sao lưu ngay',
  COMPANY_PROFILE_INCOMPLETE: 'Điền thông tin Công ty',
  ACCOUNTING_PROFILE_INCOMPLETE: 'Hoàn tất Hồ sơ kế toán',
  PAYROLL_DRAFT_UNPAID: 'Chốt Bảng lương',
  INVENTORY_LOW_OR_NEGATIVE: 'Nhập thêm kho',
  ORG_UNITS_MISSING: 'Thêm Phòng ban',
  TAX_DECLARATION_UNFILED: 'Ghi nhận Nộp thuế',
  USER_ACCOUNT_INACTIVE_PENDING: 'Cập nhật trạng thái',
  EINVOICE_VAT_MATH_MISMATCH: 'Rà soát tiền thuế hóa đơn',
  EINVOICE_AMOUNT_MISMATCH: 'Xử lý lệch tiền hóa đơn',
  EINVOICE_FUTURE_DATE: 'Rà soát ngày hóa đơn',
  CASH_VOUCHER_PENDING_APPROVAL: 'Duyệt phiếu Thu chi',
  CASH_DUPLICATE_VOUCHER_SUSPECT: 'Hủy phiếu ghi trùng',
  FINANCE_DOC_OVERPAID: 'Sửa số tiền đã trả',
  CONTRACT_INVALID_DATE_RANGE: 'Sửa ngày Hợp đồng',
  CONTRACT_ZERO_VALUE_ACTIVE: 'Điền lương Hợp đồng',
  EMPLOYEE_DUPLICATE_IDENTITY: 'Sửa SĐT trùng',
  CRM_DEBT_EXCEEDS_CREDIT_LIMIT: 'Kiểm tra hạn mức nợ',
  BANK_STATEMENT_STALE: 'Kiểm tra đồng bộ NH',
  ASSET_ZERO_USEFUL_LIFE: 'Điền số tháng dùng',
  GL_FUTURE_OR_MISSING_DATE: 'Sửa ngày Sổ cái',
  EINVOICE_PAYMENT_INTERMEDIARY_BUYER: 'Sửa tên người mua',
  EINVOICE_CUSTOM_BUYER_NO_TAX: 'Xem tên người mua',
  REVENUE_SOURCE_CUSTOM_BUYER_NAME: 'Kiểm tra tên mặc định',
  SALES_DOC_PAYMENT_INTERMEDIARY_BUYER: 'Sửa tên khách hàng',
  CASH_PAYMENT_INTERMEDIARY_BUYER: 'Sửa tên người nộp',
  CROSS_DOC_BUYER_MISMATCH: 'Sửa cho giống tên khách',
  CRM_INTERMEDIARY_AS_CUSTOMER: 'Sửa loại đối tác',
});

export function getAlertActionLabel(alertCode) {
  return ALERT_ACTION_LABELS[String(alertCode || '').trim()] || 'Xử lý ngay';
}

function normalizeAlertRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    alertCode: row.alert_code,
    actionLabel: getAlertActionLabel(row.alert_code),
    ruleKey: row.rule_key,
    companyId: row.company_id || '',
    shopId: row.shop_id || '',
    moduleKey: row.module_key,
    entityType: row.entity_type,
    entityId: row.entity_id,
    severity: row.severity || 'warning',
    surfaceLevel: row.surface_level || 'row',
    title: row.title,
    message: row.message,
    actionType: row.action_type || 'open_link_inspector',
    actionPayload: safeJsonParse(row.action_payload_json, {}),
    expectedAmount: toVndInt(row.expected_amount),
    actualAmount: toVndInt(row.actual_amount),
    varianceAmount: toVndInt(row.variance_amount),
    status: row.status || 'open',
    exceptionId: row.exception_id || '',
    resolvedBy: row.resolved_by || '',
    resolvedAt: row.resolved_at || '',
    resolveNote: row.resolve_note || '',
    detectedAt: row.detected_at || '',
    updatedAt: row.updated_at || '',
  };
}

function normalizeExceptionRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    alertId: row.alert_id || '',
    ruleKey: row.rule_key,
    alertCode: row.alert_code,
    companyId: row.company_id || '',
    shopId: row.shop_id || '',
    entityType: row.entity_type,
    entityId: row.entity_id,
    reason: row.reason,
    approvedBy: row.approved_by,
    expiresAt: row.expires_at,
    status: row.status,
    createdAt: row.created_at,
    revokedBy: row.revoked_by || '',
    revokedAt: row.revoked_at || '',
  };
}

function todayIsoVn() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const HARDWARE_PURCHASE_PURPOSES = [
  'resale',
  'internal_asset',
  'customer_repair',
  'upgrade',
  'rental',
  'spare_stock',
  'buy_for_other',
  'advance_settlement',
  'deposit',
];

export const NON_EXEMPTABLE_ALERT_CODES = new Set([
  'UNBALANCED_GL',
  'DUPLICATE_POSTING',
  'OVER_ALLOCATION_BLOCKED',
  'PERIOD_LOCKED',
  'CROSS_COMPANY_FORBIDDEN',
  'UNAUTHORIZED_ACCESS',
  'DOUBLE_COUNT_BANK_CASH',
]);

/**
 * Real-time synchronous inline validator BEFORE form submission / save.
 * Returns field-level contextual warnings without blocking safe saves or mutating state.
 */
export async function validateInlineContext(dbConn = db, { contextType = 'cash', draft = {} } = {}) {
  const warnings = [];
  const amount = toVndInt(draft.amount ?? draft.totalAmount ?? 0);
  const txDate = String(draft.transactionDate || draft.issueDate || draft.invoiceDate || todayIsoVn()).slice(0, 10);
  const { amount: nonCashThreshold } = resolveNonCashThreshold(txDate);
  const isCashPurchase = contextType === 'cash' && draft.transactionType === 'Chi'
    && ![draft.category, draft.description, draft.note].some(isNonPurchasePayment);

  if ((isCashPurchase || contextType === 'input_einvoice' || contextType === 'purchase')
    && amount >= nonCashThreshold
    && (draft.source === 'petty' || String(draft.paymentMethod || '').toUpperCase() === 'TM')) {
    warnings.push({
      field: draft.source ? 'source' : 'paymentMethod',
      alertCode: 'NON_CASH_VAT_THRESHOLD',
      severity: 'error',
      title: `Kiểm tra thanh toán không dùng tiền mặt từ ${nonCashThreshold.toLocaleString('vi-VN')} đ`,
      message: 'Đối chiếu hóa đơn, chứng từ thanh toán và trường hợp ngoại lệ trước khi khấu trừ thuế GTGT đầu vào.',
    });
  }

  if (contextType === 'cash') {
    const noteText = `${draft.category || ''} ${draft.description || ''} ${draft.note || ''}`.toLowerCase();
    const isHardwarePurchase = /(thiết bị|máy móc|linh kiện|công cụ|dụng cụ|máy tính|laptop|màn hình|máy in|máy photocopy|máy lạnh|điều hòa|tủ lạnh|bàn ghế|nội thất|camera|server|máy chủ|ram|ssd|nvme|cpu|card|switch|xe máy|ô tô|xe tải|xe nâng|máy phát điện|máy nén|máy cắt|máy hàn|máy đóng gói|máy pos|máy quét|máy chiếu|phụ tùng|dây chuyền)/.test(noteText);
    const cleanPurpose = String(draft.purposeType || draft.purchasePurpose || '').trim().toLowerCase();
    if (draft.transactionType === 'Chi' && isHardwarePurchase && !draft.targetAssetId && !draft.targetInventoryCode && !HARDWARE_PURCHASE_PURPOSES.includes(cleanPurpose)) {
      warnings.push({
        field: 'purposeType',
        alertCode: 'PURCHASE_PURPOSE_MISSING',
        severity: 'warning',
        title: 'Chưa xác định mục đích khoản chi tài sản, thiết bị',
        message: 'Chọn rõ mục đích sử dụng (hàng hóa nhập kho, CCDC dưới 30 triệu, TSCĐ từ 30 triệu theo TT 45/2013 hoặc chi phí vận hành). Hệ thống không tự ghi tăng tài sản khi chưa xác nhận.',
        suggestedPurposes: HARDWARE_PURCHASE_PURPOSES,
      });
    }
    if (draft.sourceDocumentId) {
      const srcId = String(draft.sourceDocumentId).trim();
      const [docRow, bankRow] = await Promise.all([
        dbConn.prepare('SELECT id, code, status, amount FROM finance_documents WHERE id = ? LIMIT 1').get(srcId),
        dbConn.prepare('SELECT id, reference_code, amount FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(srcId),
      ]);
      if (!docRow && !bankRow) {
        warnings.push({
          field: 'sourceDocumentId',
          alertCode: 'SOURCE_DOCUMENT_NOT_FOUND',
          severity: 'error',
          title: 'Chứng từ nguồn tham chiếu không tồn tại',
          message: `Không tìm thấy mã chứng từ nguồn "${srcId}" trong sổ chứng từ hoặc sao kê ngân hàng.`,
        });
      } else if (docRow && docRow.status === 'Đã hủy') {
        warnings.push({
          field: 'sourceDocumentId',
          alertCode: 'SOURCE_DOCUMENT_CANCELLED',
          severity: 'blocker',
          title: 'Chứng từ nguồn đã bị hủy',
          message: `Chứng từ ${docRow.code} đã hủy, không thể làm căn cứ cho giao dịch này.`,
        });
      } else if (!docRow && bankRow && isHardwarePurchase && !HARDWARE_PURCHASE_PURPOSES.includes(cleanPurpose)) {
        warnings.push({
          field: 'sourceDocumentId',
          alertCode: 'SOURCE_IS_BANK_ONLY',
          severity: 'warning',
          title: 'Chứng từ nguồn mới chỉ là giao dịch ngân hàng',
          message: `Mã ${bankRow.reference_code || bankRow.id} mới chỉ xác nhận dòng tiền ngân hàng; cần bổ sung chứng từ mua hàng, phiếu sửa chữa hoặc mục đích nghiệp vụ gốc.`,
        });
      }
    }
    if (!draft.shopId && (!Array.isArray(draft.allocations) || draft.allocations.length === 0)) {
      warnings.push({
        field: 'shopId',
        alertCode: 'CASH_SHOP_UNASSIGNED',
        severity: 'info',
        title: 'Chưa chọn Nguồn thu / chi phí',
        message: 'Có thể chọn nguồn thu hoặc tách tỷ lệ nhiều nguồn để báo cáo lãi lỗ chính xác.',
      });
    }
    const isRevenueThu = draft.transactionType === 'Thu'
      && !/(von gop|gop von|vay|lai tien gui|hoan ung|thu ho|noi bo|chuyen quy)/i.test(noteText);
    if (isRevenueThu) {
      const cashInter = detectPaymentIntermediaryBuyer(draft.counterparty || draft.payerName || '');
      if (cashInter.isIntermediary) {
        warnings.push({
          field: 'counterparty',
          alertCode: 'CASH_PAYMENT_INTERMEDIARY_BUYER',
          severity: 'blocker',
          title: `Cảnh báo đỏ: Đối tượng nộp tiền đang ghi là ví/trung gian thanh toán (${cashInter.matchedProvider})`,
          message: `Không ghi tên ví điện tử hoặc cổng thanh toán ("${draft.counterparty || draft.payerName}") làm người mua. Hãy đặt thành "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc tên khách hàng thực tế.`,
        });
      }
    }
    if (isRevenueThu && amount > 0 && !draft.sourceDocumentId && !draft.salesOrderId && !draft.invoiceId && !draft.sourceDocument) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'CASH_IN_WITHOUT_SALES_ORDER',
        severity: 'warning',
        title: 'Phiếu thu chưa gắn Hóa đơn điện tử hoặc Chứng từ bán hàng gốc',
        message: 'Khoản thu doanh thu này chưa có Hóa đơn điện tử hoặc Chứng từ bán hàng liên kết. Cần đối chiếu chứng từ gốc theo Luật Kế toán 88/2015/QH13.',
      });
    }
    if (isCashPurchase && amount >= nonCashThreshold && !draft.sourceDocumentId && !draft.purchaseOrderId && !draft.inputInvoiceId && !draft.sourceDocument) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'CASH_OUT_WITHOUT_PURCHASE_DOC',
        severity: 'error',
        title: `Phiếu chi từ ${nonCashThreshold.toLocaleString('vi-VN')} đ chưa gắn chứng từ mua hàng`,
        message: 'Kiểm tra hóa đơn hoặc hồ sơ mua hàng phù hợp và chứng từ thanh toán thực tế.',
      });
    }
  }

  if (contextType === 'sales') {
    const partnerName = String(draft.partnerName || draft.customerName || '').trim();
    const saleInter = detectPaymentIntermediaryBuyer(partnerName);
    if (saleInter.isIntermediary) {
      warnings.push({
        field: 'partnerName',
        alertCode: 'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER',
        severity: 'blocker',
        title: `Cảnh báo đỏ: Khách hàng trên chứng từ bán hàng đang ghi là trung gian thanh toán (${saleInter.matchedProvider})`,
        message: `Không được ghi "${partnerName}" làm khách hàng bán hàng. Hãy đổi về "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc tên khách hàng thực tế.`,
      });
    }
  }

  if (contextType === 'einvoice') {
    const itemName = String(draft.itemName || draft.items?.[0]?.item_name || draft.items?.[0]?.name || '').trim();
    if (isGenericItemNamePlain(itemName)) {
      warnings.push({
        field: 'itemName',
        alertCode: 'EINVOICE_GENERIC_ITEM_NAME',
        severity: 'error',
        title: 'Tên hàng hóa trên hóa đơn đang dùng giá trị mặc định chung chung hoặc bị trống',
        message: `Tên "${itemName || 'Trống'}" không phải tên hàng hóa, dịch vụ cụ thể. Cần thiết lập sản phẩm trong Nguồn thu hoặc nhập đúng tên hàng hóa trước khi phát hành CQT.`,
      });
    }
    const draftBuyerName = String(draft.buyerName || draft.buyer?.name || '').trim();
    const interCheck = detectPaymentIntermediaryBuyer(draftBuyerName);
    if (interCheck.isIntermediary) {
      warnings.push({
        field: 'buyerName',
        alertCode: 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER',
        severity: 'blocker',
        title: `Cảnh báo đỏ: Tên người mua đang là đơn vị trung gian thanh toán (${interCheck.matchedProvider})`,
        message: `Không được xuất hóa đơn mang tên "${draftBuyerName}" (ví điện tử / cổng thanh toán). Cần đổi về "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc dùng biến {{buyer_name}} từ API web ngoài.`,
      });
    } else if (draftBuyerName && isCustomNonDefaultBuyerName(draftBuyerName)) {
      warnings.push({
        field: 'buyerName',
        alertCode: 'EINVOICE_CUSTOM_BUYER_NO_TAX',
        severity: 'warning',
        title: `Tên người mua khác mặc định "${DEFAULT_CONSUMER_BUYER_NAME}"`,
        message: `Bạn đang ghi người mua là "${draftBuyerName}". Hãy kiểm tra kỹ đây là khách hàng thực tế, không phải tên ví trung gian hay người chuyển khoản hộ.`,
      });
    }
    if (!draft.salesOrderId && !draft.sourceDocumentId && !draft.bankTxId && !draft.cashTransactionId) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'EINVOICE_WITHOUT_SALES_ORDER',
        severity: 'warning',
        title: 'Hóa đơn đầu ra chưa gắn Đơn bán hàng hoặc chứng từ thu tiền',
        message: 'Nên liên kết hóa đơn với Đơn bán hàng hoặc phiếu Thu để tránh lệch doanh thu và công nợ.',
      });
    }
  }

  if (contextType === 'inventory') {
    const moveType = String(draft.type || draft.movementType || '').toLowerCase();
    if ((moveType.includes('out') || moveType.includes('xuất')) && !draft.salesOrderId && !draft.sourceDocumentId) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'STOCK_OUT_WITHOUT_SALES_ORDER',
        severity: 'warning',
        title: 'Phiếu xuất kho chưa gắn Đơn bán hàng hoặc lệnh xuất gốc',
        message: 'Xuất kho không gắn đơn bán hàng hoặc chứng từ gốc sẽ khó đối chiếu giá vốn TK 632 và doanh thu TK 511.',
      });
    }
    if ((moveType.includes('in') || moveType.includes('nhập')) && !draft.purchaseOrderId && !draft.inputInvoiceId && !draft.sourceDocumentId) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'STOCK_IN_WITHOUT_PURCHASE_ORDER',
        severity: 'warning',
        title: 'Phiếu nhập kho chưa gắn Đơn mua hàng hoặc Hóa đơn đầu vào',
        message: 'Nhập kho không gắn chứng từ mua hàng sẽ khó đối chiếu công nợ TK 331 và hóa đơn đầu vào (GRNI).',
      });
    }
  }

  if (contextType === 'asset') {
    const cost = toVndInt(draft.originalCost ?? draft.cost ?? amount);
    if (cost > 0 && !draft.sourceDocumentId && !draft.inputInvoiceId && !draft.cashTransactionId) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'ASSET_WITHOUT_ACQUISITION_DOC',
        severity: 'warning',
        title: 'Ghi tăng tài sản chưa gắn Hóa đơn đầu vào hoặc Phiếu chi',
        message: `Tài sản trị giá ${cost.toLocaleString('vi-VN')} đ chưa liên kết chứng từ mua sắm hoặc thanh toán gốc.`,
      });
    }
  }

  if (contextType === 'gl') {
    const debitAcc = String(draft.debitAccount || '').trim();
    const creditAcc = String(draft.creditAccount || '').trim();
    if (debitAcc && creditAcc && debitAcc === creditAcc) {
      warnings.push({
        field: 'creditAccount',
        alertCode: 'UNBALANCED_GL',
        severity: 'blocker',
        title: 'Tài khoản Nợ và Tài khoản Có không được trùng nhau',
        message: `Bút toán đang ghi Nợ ${debitAcc} / Có ${creditAcc}.`,
      });
    }
    if (amount <= 0) {
      warnings.push({
        field: 'amount',
        alertCode: 'UNBALANCED_GL',
        severity: 'blocker',
        title: 'Số tiền hạch toán Sổ cái phải lớn hơn 0',
        message: 'Không thể ghi sổ bút toán có số tiền bằng 0 hoặc âm.',
      });
    }
  }

  if (contextType === 'ar_payment' && draft.documentId) {
    const doc = await dbConn.prepare('SELECT id, code, amount, paid_amount FROM finance_documents WHERE id = ? LIMIT 1').get(String(draft.documentId));
    if (doc) {
      const total = toVndInt(doc.amount);
      const alreadyPaid = toVndInt(doc.paid_amount);
      const payingNow = toVndInt(draft.payingAmount ?? amount);
      const remainingAfter = total - (alreadyPaid + payingNow);
      if (remainingAfter > 0) {
        warnings.push({
          field: 'amount',
          alertCode: 'AR_PARTIAL_OPEN',
          severity: 'info',
          title: `Sau khoản này chứng từ ${doc.code} vẫn còn mở ${remainingAfter.toLocaleString('vi-VN')} đ`,
          message: `Tổng giá trị ${total.toLocaleString('vi-VN')} đ, lũy kế thu ${(alreadyPaid + payingNow).toLocaleString('vi-VN')} đ. Hệ thống sẽ mở theo dõi công nợ còn lại.`,
        });
      } else if (remainingAfter < 0) {
        warnings.push({
          field: 'amount',
          alertCode: 'OVER_ALLOCATION_BLOCKED',
          severity: 'blocker',
          title: 'Số tiền thanh toán vượt quá giá trị còn lại của chứng từ',
          message: `Vượt ${(Math.abs(remainingAfter)).toLocaleString('vi-VN')} đ so với số còn mở ${(total - alreadyPaid).toLocaleString('vi-VN')} đ.`,
        });
      }
    }
  }

  if (contextType === 'payroll' && draft.employeeJoinDate && draft.period) {
    const joinMonth = String(draft.employeeJoinDate).slice(0, 7);
    if (joinMonth === String(draft.period).slice(0, 7) && Number(draft.employeeJoinDate.slice(8, 10)) > 1 && Number(draft.actualWorkDays || 0) >= Number(draft.standardWorkDays || 26)) {
      warnings.push({
        field: 'actualWorkDays',
        alertCode: 'HR_MID_MONTH_PRORATION',
        severity: 'warning',
        title: 'Nhân sự vào làm giữa tháng nhưng ngày công đang bằng đủ tháng',
        message: `Ngày vào làm ${draft.employeeJoinDate}, cần kiểm tra lại số công thực tế và tỷ lệ lương theo ngày làm việc.`,
      });
    }
  }

  return { valid: !warnings.some((w) => w.severity === 'blocker'), warnings };
}

export async function evaluateContextualAlerts(dbConn = db, {
  companyId = '',
  shopId = '',
  trigger = 'manual',
} = {}) {
  const now = new Date().toISOString();
  const today = todayIsoVn();

  // 1. Expire overdue alert exceptions automatically
  const activeExceptions = await dbConn.prepare(
    "SELECT * FROM alert_exceptions WHERE status = 'active'",
  ).all();
  const activeExceptionByRuleKey = new Map();
  for (const ex of activeExceptions) {
    const expStr = String(ex.expires_at || '').trim();
    const isExpired = expStr.length <= 10 ? expStr < today : expStr < now;
    if (isExpired) {
      await dbConn.prepare(
        "UPDATE alert_exceptions SET status = 'expired' WHERE id = ?",
      ).run(ex.id);
    } else {
      activeExceptionByRuleKey.set(ex.rule_key, ex);
    }
  }

  // Load current datasets in parallel
  const [
    docs,
    allLinks,
    bankRows,
    cashRows,
    einvoices,
    taxEvents,
    intermediaryAllocs,
    inputEinvs,
    contracts,
    empProfiles,
    users,
    insuranceRows,
    payrollRows,
    glRows,
    stockRows,
    assetRows,
    shopSourcesRows,
    crmRows,
    taskRows,
    proposalRows,
    leaveRows,
    loanRows,
    advanceRows,
    prepaidRows,
    budgetRows,
    certRows,
    depreciationRows,
    maintenanceRows,
    bankAccountRows,
    ticketRows,
    workflowReqRows,
    milestoneRows,
    backupRows,
    companyProfileRow,
    inventoryRows,
    orgUnitRows,
    taxObligationRows,
    contractorTaxRows,
    evidenceAttachmentRows,
    internalTransferRows,
    wrongTransferRefundRows,
    existingAlerts,
    docMetaRows,
  ] = await Promise.all([
    dbConn.prepare('SELECT * FROM finance_documents').all(),
    dbConn.prepare("SELECT * FROM document_links WHERE status = 'active'").all(),
    dbConn.prepare('SELECT * FROM tax_hub_bank_transactions').all(),
    dbConn.prepare('SELECT * FROM finance_cash_transactions').all(),
    dbConn.prepare('SELECT * FROM tax_hub_einvoices').all(),
    dbConn.prepare('SELECT * FROM tax_hub_events').all(),
    dbConn.prepare('SELECT * FROM tax_hub_intermediary_settlement_allocations').all(),
    dbConn.prepare('SELECT * FROM finance_input_einvoices').all(),
    dbConn.prepare('SELECT * FROM contracts').all(),
    dbConn.prepare('SELECT * FROM employee_profiles').all(),
    dbConn.prepare('SELECT id, name, email, role, is_active FROM users').all(),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('hr_insurance', 'insurance_participants', 'insurance_records')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('payroll', 'finance_payroll_sheets')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('finance_inventory_movements', 'finance_warehouse_movements', 'finance_inventory_transactions')").all().catch(() => []),
    dbConn.prepare("SELECT id, record_key, payload_json FROM collection_records WHERE scope IN ('finance_fixed_assets', 'assets', 'asset_items')").all().catch(() => []),
    dbConn.prepare('SELECT id, code, name, status, default_item_name, default_buyer_name, buyer_name_template FROM shop_sources').all().catch(() => []),
    dbConn.prepare('SELECT id, name, contact_type, tax_code, phone, email, credit_limit, debt_balance FROM crm_contacts').all().catch(() => []),
    dbConn.prepare('SELECT id, title, status, due_date, assignee_id FROM tasks').all().catch(() => []),
    dbConn.prepare('SELECT id, title, status, created_at FROM employee_proposals').all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('attendance_leave_requests', 'attendance_overtime_requests', 'attendance_overtime', 'attendance_explanations')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_loans'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_advances'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_prepaid'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_budgets'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_digital_signatures'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'asset_depreciations'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'asset_maintenances'").all().catch(() => []),
    dbConn.prepare('SELECT id, bank_name, account_number, account_holder, ledger_account_code, provider, status FROM finance_bank_accounts').all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('tickets', 'ticket_incidents')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('workflow_requests', 'business_travels')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('plan_milestones', 'plan_items')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json, created_at FROM collection_records WHERE scope = 'admin_backups'").all().catch(() => []),
    dbConn.prepare("SELECT setting_value AS value_json FROM system_settings WHERE setting_key = 'company_profile' LIMIT 1").get().catch(() => null),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_inventory'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'business_org_units'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_tax'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_contractor_taxes'").all().catch(() => []),
    dbConn.prepare('SELECT id, alert_code, entity_type, entity_id, evidence_type, document_number, file_name, file_size FROM alert_evidence_attachments').all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_internal_transfers'").all().catch(() => []),
    dbConn.prepare('SELECT record_key, payload_json FROM collection_records WHERE scope = ?').all(WRONG_TRANSFER_REFUND_SCOPE).catch(() => []),
    dbConn.prepare('SELECT * FROM contextual_alerts').all(),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_document_terms'").all().catch(() => []),
  ]);
  const internalTransferIndex = buildInternalTransferIndex(internalTransferRows);
  const contractorTaxRecords = (contractorTaxRows || []).map((r) => safeJsonParse(r.payload_json, {})).filter(Boolean);

  const evidenceByEntity = new Map();
  for (const ev of evidenceAttachmentRows || []) {
    const k = `${ev.entity_type}:${ev.entity_id}`;
    const list = evidenceByEntity.get(k) || [];
    list.push(ev);
    evidenceByEntity.set(k, list);
  }
  const hasUploadedEvidence = (entityType, entityId) => (evidenceByEntity.get(`${entityType}:${entityId}`) || []).length > 0;

  const { cashToBankMap, cashByBankTxId } = indexBankCashVouchers(cashRows, allLinks);

  const linksByTarget = new Map();
  const linksBySource = new Map();
  for (const l of allLinks) {
    const tk = `${l.target_type}:${l.target_id}`;
    const sk = `${l.source_type}:${l.source_id}`;
    const tArr = linksByTarget.get(tk) || [];
    tArr.push(l);
    linksByTarget.set(tk, tArr);
    const sArr = linksBySource.get(sk) || [];
    sArr.push(l);
    linksBySource.set(sk, sArr);
  }

  const detectedAlerts = new Map(); // ruleKey -> descriptor

  const addDetected = (desc) => {
    if (companyId && desc.companyId && desc.companyId !== companyId) return;
    if (shopId && desc.shopId && desc.shopId !== shopId) return;
    detectedAlerts.set(desc.ruleKey, desc);
  };

  // A. AR / AP partial payments & overdue debts (Scenarios: 10M paid 6M -> remaining 4M)
  for (const d of docs) {
    if (d.status === 'Đã hủy' || d.status === 'Nháp') continue;
    const total = toVndInt(d.amount);
    const settleLinks = (linksByTarget.get(`finance_document:${d.id}`) || []).filter((l) => l.link_type === 'payment_settlement');
    const dedup = computeDeduplicatedSettledVnd(settleLinks, { cashToBankMap });
    const paid = Math.max(toVndInt(d.paid_amount), dedup.settledVnd || 0);
    const remaining = total - paid;
    const mod = d.document_type === 'purchase' ? 'payables' : 'receivables';
    if (remaining > 0 && paid > 0) {
      const isOverdue = d.due_date && d.due_date < today;
      addDetected({
        ruleKey: `AR_PARTIAL_OPEN:finance_document:${d.id}`,
        alertCode: 'AR_PARTIAL_OPEN',
        companyId: d.company_id || '',
        shopId: d.shop_id || '',
        moduleKey: mod,
        entityType: 'finance_document',
        entityId: d.id,
        severity: isOverdue ? 'warning' : 'info',
        surfaceLevel: 'row',
        title: `${d.code} mới trả một phần (còn ${remaining.toLocaleString('vi-VN')} đ)`,
        message: `${d.partner_name || 'Đối tác'}: đã trả ${paid.toLocaleString('vi-VN')} / ${total.toLocaleString('vi-VN')} đ${isOverdue ? ` (quá hạn ${formatDateVn(d.due_date)})` : ''}.`,
        actionType: 'open_quick_resolve',
        actionPayload: { entityType: 'finance_document', entityId: d.id, remaining },
        expectedAmount: total,
        actualAmount: paid,
        varianceAmount: remaining,
      });
    } else if (remaining > 0 && d.due_date && d.due_date < today) {
      addDetected({
        ruleKey: `DEBT_OVERDUE:finance_document:${d.id}`,
        alertCode: 'DEBT_OVERDUE',
        companyId: d.company_id || '',
        shopId: d.shop_id || '',
        moduleKey: mod,
        entityType: 'finance_document',
        entityId: d.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `${d.code} quá hạn từ ${formatDateVn(d.due_date)}`,
        message: `${d.partner_name || 'Đối tác'}: còn ${remaining.toLocaleString('vi-VN')} đ.`,
        actionType: 'open_quick_resolve',
        actionPayload: { entityType: 'finance_document', entityId: d.id },
        expectedAmount: total,
        actualAmount: paid,
        varianceAmount: remaining,
      });
    }
  }

  // B. Platform / Marketplace Netting Discrepancies (100k - 4k fee/tax = 96k expected vs 95k received -> 1k diff)
  const allocsByEventId = new Map();
  for (const al of intermediaryAllocs) {
    const arr = allocsByEventId.get(al.receivable_event_id) || [];
    arr.push(al);
    allocsByEventId.set(al.receivable_event_id, arr);
  }
  const bankById = new Map(bankRows.map((b) => [b.id, b]));
  for (const ev of taxEvents) {
    const gross = toVndInt(ev.gross_amount);
    const feesAndTax = toVndInt(ev.platform_fee_amount) + toVndInt(ev.gateway_fee) + toVndInt(ev.marketplace_vat_withheld) + toVndInt(ev.marketplace_pit_withheld);
    if (feesAndTax <= 0 && !String(ev.payment_channel || '').match(/shopee|tiktok|lazada|thesieure|gachther|sàn/i)) continue;
    const expectedNet = ev.seller_net_amount > 0 ? toVndInt(ev.seller_net_amount) : Math.max(0, gross - feesAndTax);
    const allocList = allocsByEventId.get(ev.id) || [];
    const nettingLinks = (linksByTarget.get(`tax_hub_event:${ev.id}`) || []).filter((l) => l.link_type === 'marketplace_netting' || l.link_type === 'payment_settlement');
    let actualSettled = allocList.reduce((s, r) => s + toVndInt(r.allocated_amount), 0);
    if (actualSettled === 0 && nettingLinks.length > 0) {
      actualSettled = nettingLinks.reduce((s, r) => s + toVndInt(r.allocated_amount), 0);
    } else if (actualSettled === 0 && ev.bank_tx_id && bankById.has(ev.bank_tx_id)) {
      actualSettled = toVndInt(bankById.get(ev.bank_tx_id).amount);
    }
    const variance = expectedNet - actualSettled;
    if (actualSettled > 0 && Math.abs(variance) > 0 && ev.reconcile_status !== 'intermediary_fee_adjusted') {
      addDetected({
        ruleKey: `PLATFORM_NET_MISMATCH:tax_hub_event:${ev.id}`,
        alertCode: 'PLATFORM_NET_MISMATCH',
        companyId: ev.company_id || '',
        shopId: ev.shop_id || '',
        moduleKey: 'bank',
        entityType: 'tax_hub_event',
        entityId: ev.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `Đơn sàn lệch ${Math.abs(variance).toLocaleString('vi-VN')} đ (${ev.external_id || ev.payment_code || ev.id})`,
        message: `Dự kiến ${expectedNet.toLocaleString('vi-VN')} đ, thực nhận ${actualSettled.toLocaleString('vi-VN')} đ.`,
        actionType: 'open_quick_resolve',
        actionPayload: { entityType: 'tax_hub_event', entityId: ev.id, variance },
        expectedAmount: expectedNet,
        actualAmount: actualSettled,
        varianceAmount: variance,
      });
    }
  }

  // C. Bank inflow unknown classification (not synced to cash, not internal transfer, and no confirmed settlement link)
  for (const b of bankRows) {
    if (b.transfer_type !== 'in') continue;
    if (isNonSalesOrInternalBank(b, cashByBankTxId, internalTransferIndex)) continue;
    const linkedCash = cashByBankTxId.get(b.id);
    const outLinks = (linksBySource.get(`bank_transaction:${b.id}`) || []).filter((l) => l.certainty === 'confirmed' && ['payment_settlement', 'marketplace_netting'].includes(l.link_type));
    if (!linkedCash && outLinks.length === 0 && !b.matched_event_id) {
      const txDateVn = formatDateVn(b.transaction_date);
      const shortNote = summarizeNoteForUser(b.content, b.reference_code || b.provider_tx_id);
      addDetected({
        ruleKey: `BANK_INFLOW_UNCLASSIFIED:bank_transaction:${b.id}`,
        alertCode: 'BANK_INFLOW_UNCLASSIFIED',
        companyId: b.company_id || '',
        shopId: b.shop_id || '',
        moduleKey: 'bank',
        entityType: 'bank_transaction',
        entityId: b.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `Tiền vào NH ${toVndInt(b.amount).toLocaleString('vi-VN')} đ${txDateVn ? ` (${txDateVn})` : ''} chưa ghi sổ thu`,
        message: shortNote || 'Chuyển khoản ngân hàng',
        actionType: 'open_native_dialog',
        actionPayload: {
          entityType: 'bank_transaction',
          entityId: b.id,
          route: '/admin/finance/cash/transactions?openBankSync=1&transferType=in',
        },
        expectedAmount: toVndInt(b.amount),
        actualAmount: 0,
        varianceAmount: toVndInt(b.amount),
      });
    }
  }

  // D. Issued e-invoices without payment determination (#75 case)
  const cashById = new Map(cashRows.map((c) => [c.id, c]));
  for (const inv of einvoices) {
    if (!['issued', 'adjusted'].includes(inv.status)) continue;
    const invLinks = linksByTarget.get(`tax_hub_einvoice:${inv.id}`) || [];
    const hasSettle = invLinks.some((l) => ['payment_settlement', 'marketplace_netting'].includes(l.link_type));
    const hasCash = Boolean(inv.cash_transaction_id && cashById.has(inv.cash_transaction_id));
    const hasBank = Boolean(inv.bank_tx_id && bankById.has(inv.bank_tx_id));
    const hasEv = hasUploadedEvidence('tax_hub_einvoice', inv.id);
    if (!hasSettle && !hasCash && !hasBank && !hasEv) {
      const invBuyer = safeJsonParse(inv.buyer_json, {});
      const invBuyerName = String(invBuyer?.name || DEFAULT_CONSUMER_BUYER_NAME).trim();
      const invDateVn = formatDateVn(inv.issued_date || inv.created_at);
      addDetected({
        ruleKey: `EINVOICE_UNDETERMINED_PAYMENT:tax_hub_einvoice:${inv.id}`,
        alertCode: 'EINVOICE_UNDETERMINED_PAYMENT',
        companyId: inv.company_id || '',
        shopId: inv.shop_id || '',
        moduleKey: 'einvoices',
        entityType: 'tax_hub_einvoice',
        entityId: inv.id,
        severity: 'info',
        surfaceLevel: 'row',
        title: `Hóa đơn ${inv.invoice_series || ''}${inv.invoice_number || inv.reference_code} (${toVndInt(inv.total_amount).toLocaleString('vi-VN')} đ) chưa thấy tiền vào`,
        message: `${invBuyerName}${invDateVn ? ` (${invDateVn})` : ''}`,
        actionType: 'open_quick_resolve',
        actionPayload: { entityType: 'tax_hub_einvoice', entityId: inv.id },
        expectedAmount: toVndInt(inv.total_amount),
        actualAmount: 0,
        varianceAmount: toVndInt(inv.total_amount),
      });
    }
  }

  // D2. Draft / Failed e-invoices carrying generic placeholder item names before CQT issue
  for (const inv of einvoices) {
    if (!['draft', 'failed'].includes(inv.status)) continue;
    const items = safeJsonParse(inv.items_json, []);
    const first = Array.isArray(items) && items[0] ? items[0] : {};
    const firstName = String(first.item_name || first.name || '').trim();
    if (isGenericItemNamePlain(firstName)) {
      addDetected({
        ruleKey: `EINVOICE_GENERIC_ITEM_NAME:tax_hub_einvoice:${inv.id}`,
        alertCode: 'EINVOICE_GENERIC_ITEM_NAME',
        companyId: inv.company_id || '',
        shopId: inv.shop_id || '',
        moduleKey: 'einvoices',
        entityType: 'tax_hub_einvoice',
        entityId: inv.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `Bản nháp hóa đơn ${inv.reference_code} đang dùng tên hàng hóa chung chung ("${firstName || 'Trống'}")`,
        message: `Cần sửa thành tên sản phẩm hoặc dịch vụ thực tế đã bán (thuế ${Number(inv.vat_rate || 0)}%) trước khi bấm xuất hóa đơn chính thức.`,
        actionType: 'open_route',
        actionPayload: { route: '/admin/finance/e-invoice/list', entityId: inv.id },
        expectedAmount: toVndInt(inv.total_amount),
        actualAmount: toVndInt(inv.total_amount),
        varianceAmount: 0,
      });
    }
  }

  // E. Purchase / Expense asset & equipment purpose ambiguity (multi-enterprise) & >=5M non-cash threshold (Luat Thue GTGT 48/2024 & ND 181/2025)
  for (const c of cashRows) {
    if (c.status === 'Đã hủy' || c.transaction_type !== 'Chi') continue;
    const desc = `${c.category || ''} ${c.note || ''}`.toLowerCase();
    const isHardware = /(thiết bị|máy móc|linh kiện|công cụ|dụng cụ|máy tính|laptop|màn hình|máy in|máy photocopy|máy lạnh|điều hòa|tủ lạnh|bàn ghế|nội thất|camera|server|máy chủ|ram|ssd|nvme|cpu|card đồ họa|switch|xe máy|ô tô|xe tải|xe nâng|máy phát điện|máy nén|máy cắt|máy hàn|máy đóng gói|máy pos|máy quét|máy chiếu|phụ tùng|dây chuyền)/.test(desc);
    const linkedUsage = (linksBySource.get(`cash_transaction:${c.id}`) || []).some((l) => ['asset_acquisition', 'source_to_target', 'order_to_invoice'].includes(l.link_type))
      || (linksByTarget.get(`cash_transaction:${c.id}`) || []).some((l) => ['asset_acquisition', 'order_to_invoice'].includes(l.link_type));
    const hasPurposeTag = Boolean(String(c.purchase_purpose || '').trim() || c.department || (c.source_document && !c.source_document.startsWith('bank-tx:')));
    if (isHardware && !linkedUsage && !hasPurposeTag) {
      addDetected({
        ruleKey: `PURCHASE_PURPOSE_MISSING:cash_transaction:${c.id}`,
        alertCode: 'PURCHASE_PURPOSE_MISSING',
        companyId: c.company_id || '',
        shopId: '',
        moduleKey: 'cash',
        entityType: 'cash_transaction',
        entityId: c.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `Khoản chi ${toVndInt(c.amount).toLocaleString('vi-VN')} đ mua tài sản, thiết bị chưa chọn mục đích`,
        message: `${c.code}: ${summarizeNoteForUser(c.note, c.category)}`,
        actionType: 'open_quick_resolve',
        actionPayload: { entityType: 'cash_transaction', entityId: c.id },
        expectedAmount: toVndInt(c.amount),
        actualAmount: 0,
        varianceAmount: toVndInt(c.amount),
      });
    }
    const risk = cashVatRisk(c);
    if (risk) {
      addDetected({
        ruleKey: `INPUT_VAT_NONCASH_RISK:cash_transaction:${c.id}`,
        alertCode: 'INPUT_VAT_NONCASH_RISK',
        companyId: c.company_id || '',
        shopId: '',
        moduleKey: 'cash',
        entityType: 'cash_transaction',
        entityId: c.id,
        severity: 'error',
        surfaceLevel: 'row',
        title: `Phiếu chi tiền mặt ${c.code} đạt ngưỡng ${risk.amount.toLocaleString('vi-VN')} đ`,
        message: 'Kiểm tra chứng từ thanh toán và các trường hợp ngoại lệ trước khi khấu trừ thuế GTGT đầu vào.',
        actionType: 'open_quick_resolve',
        actionPayload: { entityType: 'cash_transaction', entityId: c.id },
        expectedAmount: toVndInt(c.amount),
        actualAmount: toVndInt(c.amount),
        varianceAmount: 0,
      });
    }
  }

  for (const ii of inputEinvs) {
    if (ii.status !== 'cancelled' && Number(ii.non_cash_required) === 1 && Number(ii.non_cash_compliant) === 0) {
      addDetected({
        ruleKey: `INPUT_VAT_NONCASH_COMPLIANCE:finance_input_einvoice:${ii.id}`,
        alertCode: 'INPUT_VAT_NONCASH_COMPLIANCE',
        companyId: ii.company_id || '',
        shopId: ii.shop_id || '',
        moduleKey: 'purchasing',
        entityType: 'finance_input_einvoice',
        entityId: ii.id,
        severity: 'error',
        surfaceLevel: 'row',
        title: `Hóa đơn mua vào ${ii.invoice_series}${ii.invoice_number} (${toVndInt(ii.total_amount).toLocaleString('vi-VN')} đ) chưa gắn chuyển khoản ngân hàng`,
        message: `Hóa đơn mua của ${ii.seller_name || 'nhà cung cấp'} cần gắn giao dịch chuyển khoản ngân hàng để được khấu trừ ${toVndInt(ii.vat_amount).toLocaleString('vi-VN')} đ tiền thuế.`,
        actionType: 'open_quick_resolve',
        actionPayload: { entityType: 'finance_input_einvoice', entityId: ii.id },
        expectedAmount: toVndInt(ii.total_amount),
        actualAmount: 0,
        varianceAmount: toVndInt(ii.vat_amount),
      });
    }
  }

  // F. HR / Payroll / BHXH / Contracts
  const empByUserId = new Map(empProfiles.map((e) => [e.user_id, e]));
  const insuredUserIds = new Set();
  for (const ins of insuranceRows) {
    const p = safeJsonParse(ins.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('giảm') || st.includes('dừng') || st.includes('nghỉ')) continue;
    if (p.userId) insuredUserIds.add(p.userId);
    if (p.employeeId) insuredUserIds.add(p.employeeId);
  }
  const unenrolledOfficialUsers = [];
  for (const u of users) {
    if (!u.is_active) continue;
    const ep = empByUserId.get(u.id);
    if (!ep) continue;
    const statusLower = String(ep.employment_status || '').toLowerCase();
    if (statusLower.includes('chính thức') && !insuredUserIds.has(u.id)) {
      unenrolledOfficialUsers.push(u);
    }
  }
  if (unenrolledOfficialUsers.length > 0) {
    const sampleNames = unenrolledOfficialUsers.slice(0, 3).map((u) => u.name || u.email).join(', ');
    addDetected({
      ruleKey: 'BHXH_UNENROLLED_ACTIVE:insurance',
      alertCode: 'BHXH_UNENROLLED_ACTIVE',
      companyId: '',
      shopId: '',
      moduleKey: 'insurance',
      entityType: 'workflow_summary',
      entityId: 'bhxh_unenrolled_group',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${unenrolledOfficialUsers.length} nhân viên chính thức chưa đóng BHXH`,
      message: `${sampleNames}${unenrolledOfficialUsers.length > 3 ? ` và ${unenrolledOfficialUsers.length - 3} người khác` : ''}`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/insurance/overview' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  for (const pr of payrollRows) {
    const p = safeJsonParse(pr.payload_json, {});
    const uId = p.userId || p.employeeId || '';
    const ep = uId ? empByUserId.get(uId) : null;
    const period = String(p.period || '').slice(0, 7);
    const joinDate = String(ep?.join_date || p.joinDate || '').slice(0, 10);
    if (period && joinDate && joinDate.slice(0, 7) === period && Number(joinDate.slice(8, 10)) > 1) {
      const actualDays = Number(p.actualWorkDays || 0);
      const stdDays = Number(p.standardWorkDays || 26);
      if (actualDays >= stdDays && !p.prorationConfirmed) {
        addDetected({
          ruleKey: `HR_MID_MONTH_PRORATION:payroll:${pr.record_key}`,
          alertCode: 'HR_MID_MONTH_PRORATION',
          companyId: p.companyId || '',
          shopId: '',
          moduleKey: 'payroll',
          entityType: 'payroll_run',
          entityId: pr.record_key,
          severity: 'warning',
          surfaceLevel: 'row',
          title: `Bảng lương tháng ${period} của ${p.employeeName || pr.record_key} vào làm giữa tháng (${formatDateVn(joinDate)})`,
          message: `Đang tính đủ ${actualDays}/${stdDays} ngày công dù nhân viên mới vào ngày ${formatDateVn(joinDate)}. Hãy kiểm tra lại để tránh trả dư lương.`,
          actionType: 'open_module',
          actionPayload: { route: '/admin/finance/payroll', key: pr.record_key },
          expectedAmount: 0,
          actualAmount: toVndInt(p.netSalary),
          varianceAmount: 0,
        });
      }
    }
  }

  for (const c of contracts) {
    const stLower = String(c.status || '').toLowerCase();
    if (stLower.includes('hủy') || stLower.includes('hết hạn') || stLower.includes('thanh lý') || stLower.includes('chấm dứt')) continue;
    const endDate = String(c.end_date || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      const daysLeft = Math.round((Date.parse(endDate) - Date.parse(today)) / (1000 * 60 * 60 * 24));
      if (daysLeft >= 0 && daysLeft <= 30) {
        const endDateVn = formatDateVn(endDate);
        const partnerLabel = c.party_b_name || c.employee_name || 'đối tác';
        const isLaborCat = ['labor', 'probation', 'equity', 'nda'].includes(String(c.contract_category || '').toLowerCase());
        addDetected({
          ruleKey: `CONTRACT_EXPIRING_SOON:contract:${c.id}`,
          alertCode: 'CONTRACT_EXPIRING_SOON',
          companyId: '',
          shopId: '',
          moduleKey: 'contracts',
          entityType: 'contract',
          entityId: c.id,
          severity: daysLeft <= 7 ? 'error' : 'warning',
          surfaceLevel: 'row',
          title: `Hợp đồng với ${partnerLabel} hết hạn sau ${daysLeft} ngày (${endDateVn})`,
          message: `${c.code} - ${c.name}`,
          actionType: 'open_module',
          actionPayload: { route: isLaborCat ? '/admin/hr/contracts' : '/admin/documents/contracts', contractId: c.id },
          expectedAmount: toVndInt(c.contract_value),
          actualAmount: 0,
          varianceAmount: 0,
        });
      }
    }
  }

  // G. Cross-module workflow integrity checks (Thu/Chi, Bank, E-Invoice, Inventory, Assets, GL)
  // Compliant with Vietnamese Accounting Law 88/2015/QH13, Decree 123/2020/ND-CP & 70/2025/ND-CP, VAT Law 48/2024/QH15
  const saleDocIds = new Set(docs.filter((d) => ['sale', 'invoice'].includes(d.document_type) && d.status !== 'Đã hủy').map((d) => d.id));
  const purchaseDocIds = new Set(docs.filter((d) => ['purchase', 'bill'].includes(d.document_type) && d.status !== 'Đã hủy').map((d) => d.id));
  const inputInvIds = new Set(inputEinvs.filter((ii) => ii.status !== 'cancelled').map((ii) => ii.id));
  const inputInvCashIds = new Set(inputEinvs.filter((ii) => ii.status !== 'cancelled' && ii.cash_transaction_id).map((ii) => String(ii.cash_transaction_id).trim()));
  const inputInvBankIds = new Set(inputEinvs.filter((ii) => ii.status !== 'cancelled' && ii.bank_tx_id).map((ii) => String(ii.bank_tx_id).trim()));
  const activeIssuedEinvs = einvoices.filter((e) => ['issued', 'adjusted'].includes(e.status));
  const issuedEinvIds = new Set(activeIssuedEinvs.map((e) => e.id));
  const issuedEinvByBankTxId = new Set(activeIssuedEinvs.map((e) => String(e.bank_tx_id || '').trim()).filter(Boolean));
  const issuedEinvByCashId = new Set(activeIssuedEinvs.map((e) => String(e.cash_transaction_id || '').trim()).filter(Boolean));

  const isEinvLinkedToInternalOrNonSales = (inv) => {
    const linkedCash = cashById.get(String(inv.cash_transaction_id || '').trim())
      || (inv.bank_tx_id ? cashByBankTxId.get(String(inv.bank_tx_id).trim()) : null);
    if (linkedCash && isNonSalesOrInternalCash(linkedCash, internalTransferIndex)) {
      return { bad: true, reason: linkedCash.category || 'Chuyển tiền nội bộ / thu hộ không phải doanh thu', cash: linkedCash };
    }
    if (inv.bank_tx_id && internalTransferIndex?.bankTxIds?.has(String(inv.bank_tx_id).trim())) {
      return { bad: true, reason: 'Chuyển tiền nội bộ giữa các tài khoản', cash: null };
    }
    return { bad: false, reason: '', cash: linkedCash };
  };

  const hasLinkedDoc = (entityType, entityId, targetIdSet) => {
    const srcLinks = linksBySource.get(`${entityType}:${entityId}`) || [];
    const tgtLinks = linksByTarget.get(`${entityType}:${entityId}`) || [];
    return [...srcLinks, ...tgtLinks].some((l) => targetIdSet.has(l.source_id) || targetIdSet.has(l.target_id));
  };

  // G1. Completed Revenue Cash-In without BOTH E-Invoice and Sales Document (or B2B/large >= 20M without contract/order)
  // Per NĐ 123/2020/NĐ-CP & Luật Kế toán 88/2015/QH13: B2C retail receipts already backed by a CQT E-Invoice (< 20M) do NOT require fabricating an individual Sales Order.
  // Deduplication: if active shop sources exist and a cash inflow has NOT been classified yet (empty shop_id & allocations), keep it ONLY under CASH_TX_MISSING_REVENUE_SOURCE (1 transaction = 1 alert).
  const hasActiveShopSources = (shopSourcesRows || []).some((s) => s.status !== 'inactive');
  const cashInMissingSales = cashRows.filter((c) => {
    if (c.status !== 'Đã hoàn thành' || c.transaction_type !== 'Thu') return false;
    if (isNonSalesOrInternalCash(c, internalTransferIndex)) return false;
    if (hasUploadedEvidence('cash_transaction', c.id)) return false;
    if (hasActiveShopSources && !String(c.shop_id || '').trim() && (!c.allocations_json || c.allocations_json === '[]')) return false;
    const sd = String(c.source_document || '');
    const bankIdFromSrc = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length) : '';
    const hasSrcSale = Boolean(sd && !sd.startsWith('bank-tx:') && !sd.startsWith('einvoice:'));
    const hasSaleLink = hasSrcSale || hasLinkedDoc('cash_transaction', c.id, saleDocIds);
    const hasEinvCoverage = sd.startsWith('einvoice:')
      || issuedEinvByCashId.has(c.id)
      || (bankIdFromSrc && issuedEinvByBankTxId.has(bankIdFromSrc))
      || hasLinkedDoc('cash_transaction', c.id, issuedEinvIds);
    const isHighValueB2B = toVndInt(c.amount) >= 20_000_000;
    if (isHighValueB2B) return !hasSaleLink;
    return !hasSaleLink && !hasEinvCoverage;
  });
  if (cashInMissingSales.length > 0) {
    const totalAmt = cashInMissingSales.reduce((s, c) => s + toVndInt(c.amount), 0);
    const sample = cashInMissingSales
      .slice(0, 2)
      .map((c) => `${toVndInt(c.amount).toLocaleString('vi-VN')} đ ngày ${formatDateVn(c.transaction_date)}${summarizeNoteForUser(c.note) ? ` (${summarizeNoteForUser(c.note)})` : ''}`)
      .join('; ');
    addDetected({
      ruleKey: 'CASH_IN_WITHOUT_SALES_ORDER:cash',
      alertCode: 'CASH_IN_WITHOUT_SALES_ORDER',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_in_no_sales:cash',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${cashInMissingSales.length} khoản thu chưa rõ chứng từ hoặc mục đích (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: `Ví dụ: ${sample}`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G2. B2B / High-Value (>= 20M) / Self-issued ERP Issued E-Invoices without Contract / Sales Order / Evidence
  // IMPORTANT: Exclude invoices linked to Chuyen tien noi bo / non-sales transfers and raise EINVOICE_NON_SALES_INTERNAL instead!
  const zeroAdjustedParentIds = new Set(
    einvoices
      .filter((inv) => inv.parent_einvoice_id && (
        (inv.adjustment_type === 'adjust' && toVndInt(inv.total_amount) < 0)
        || (inv.adjustment_type === 'replace' && toVndInt(inv.total_amount) === 0)
      ) && ['processing', 'issued', 'adjusted'].includes(inv.status))
      .map((inv) => String(inv.parent_einvoice_id).trim()),
  );
  const einvWrongNonSales = einvoices.filter((inv) => {
    if (!['issued', 'adjusted'].includes(inv.status)) return false;
    if (toVndInt(inv.total_amount) <= 0) return false;
    if (zeroAdjustedParentIds.has(String(inv.id).trim())) return false;
    if (hasUploadedEvidence('tax_hub_einvoice', inv.id)) return false;
    return isEinvLinkedToInternalOrNonSales(inv).bad;
  });
  if (einvWrongNonSales.length > 0) {
    const totalAmt = einvWrongNonSales.reduce((s, e) => s + toVndInt(e.total_amount), 0);
    addDetected({
      ruleKey: 'EINVOICE_NON_SALES_INTERNAL:einvoices',
      alertCode: 'EINVOICE_NON_SALES_INTERNAL',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einv_wrong_internal:einvoices',
      severity: 'blocker',
      surfaceLevel: 'banner',
      title: `${einvWrongNonSales.length} hóa đơn đã xuất nhầm cho giao dịch không phải doanh thu (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: `${einvWrongNonSales.slice(0, 2).map((e) => `#${e.invoice_number || e.reference_code} (${toVndInt(e.total_amount).toLocaleString('vi-VN')} đ)`).join(', ')} - KHÔNG lập Đơn bán; lập Mẫu 04/SS-HĐĐT hoặc hóa đơn điều chỉnh giảm về 0 trên cổng nhà cung cấp HĐĐT / Cổng Thuế điện tử.`,
      actionType: 'open_quick_resolve',
      actionPayload: { route: '/admin/finance/e-invoice/list' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  const einvMissingSales = einvoices.filter((inv) => {
    if (!['issued', 'adjusted'].includes(inv.status)) return false;
    if (hasUploadedEvidence('tax_hub_einvoice', inv.id)) return false;
    if (isEinvLinkedToInternalOrNonSales(inv).bad) return false;
    const buyer = safeJsonParse(inv.buyer_json, {});
    const isB2BOrLarge = Boolean(String(buyer?.taxCode || '').trim())
      || buyer?.type === 'organization'
      || toVndInt(inv.total_amount) >= 20_000_000;
    const isSelfIssuedErp = String(inv.app_code || '').trim().toLowerCase() === 'erp';
    if (!isB2BOrLarge && !isSelfIssuedErp) return false;
    return !hasLinkedDoc('tax_hub_einvoice', inv.id, saleDocIds);
  });
  if (einvMissingSales.length > 0) {
    const totalAmt = einvMissingSales.reduce((s, e) => s + toVndInt(e.total_amount), 0);
    addDetected({
      ruleKey: 'EINVOICE_WITHOUT_SALES_ORDER:einvoices',
      alertCode: 'EINVOICE_WITHOUT_SALES_ORDER',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einv_no_sales:einvoices',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${einvMissingSales.length} hóa đơn đã xuất chưa gắn đơn bán hàng (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: `${einvMissingSales.slice(0, 2).map((e) => `#${e.invoice_number || e.reference_code} (${toVndInt(e.total_amount).toLocaleString('vi-VN')} đ)`).join(', ')}${einvMissingSales.length > 2 ? ` và ${einvMissingSales.length - 2} hóa đơn khác` : ''}`,
      actionType: 'open_quick_resolve',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G3. Unposted Bank Inflows are already raised per-transaction by BANK_INFLOW_UNCLASSIFIED (section C)
  // and grouped cleanly in the UI banner so users never see 2 contradictory alerts for the exact same bank transfers.

  // G4. Rà soát phiếu chi mua hàng trong nước (tách riêng khoản chi NCC nước ngoài sang cảnh báo Thuế nhà thầu 01/NTNN)
  const cashOutMissingPurchase = cashRows.filter((c) => {
    if (!needsPurchaseEvidence(c) || hasUploadedEvidence('cash_transaction', c.id)) return false;
    if (isForeignContractorOutflow(c, bankById)) return false;
    const sd = String(c.source_document || '');
    const bankId = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '';
    if (inputInvCashIds.has(c.id) || (bankId && inputInvBankIds.has(bankId))) return false;
    const hasPurchaseLink = hasLinkedDoc('cash_transaction', c.id, purchaseDocIds);
    const hasInputInvLink = hasLinkedDoc('cash_transaction', c.id, inputInvIds);
    return !hasPurchaseLink && !hasInputInvLink;
  });
  if (cashOutMissingPurchase.length > 0) {
    const totalAmt = cashOutMissingPurchase.reduce((s, c) => s + toVndInt(c.amount), 0);
    const atLimitRows = cashOutMissingPurchase.filter((c) => toVndInt(c.amount) >= resolveNonCashThreshold(c.transaction_date).amount);
    const pettyAtLimitCount = atLimitRows.filter((c) => c.source === 'petty').length;
    const bankAtLimitCount = atLimitRows.length - pettyAtLimitCount;
    const thresholdNote = pettyAtLimitCount > 0
      ? ` (${pettyAtLimitCount} khoản tiền mặt đạt ngưỡng thanh toán không dùng tiền mặt)`
      : (bankAtLimitCount > 0 ? ` (${bankAtLimitCount} khoản chuyển khoản từ 5 triệu: đã đáp ứng không dùng tiền mặt; kiểm tra theo từng đơn/từng người bán cùng ngày để lấy HĐĐT hoặc tách đơn và gắn loại trừ TNDN B4)` : '');
    const humanSamples = cashOutMissingPurchase
      .slice(0, 2)
      .map((c) => `${summarizeNoteForUser(c.note, c.category) || c.code} (${toVndInt(c.amount).toLocaleString('vi-VN')} đ)`)
      .join('; ');
    addDetected({
      ruleKey: 'CASH_OUT_WITHOUT_PURCHASE_DOC:cash',
      alertCode: 'CASH_OUT_WITHOUT_PURCHASE_DOC',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_out_no_purchase:cash',
      severity: atLimitRows.length > 0 ? 'error' : 'warning',
      surfaceLevel: 'banner',
      title: `${cashOutMissingPurchase.length} khoản chi chưa có chứng từ hoặc phân loại (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: `${humanSamples}${cashOutMissingPurchase.length > 2 ? ` và ${cashOutMissingPurchase.length - 2} khoản khác` : ''}${thresholdNote}`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/purchasing/orders' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G4a. Khoản chi cho nhà cung cấp / dịch vụ nước ngoài cần rà soát Thuế nhà thầu (01/NTNN) hoặc lưu Invoice quốc tế
  const cashOutForeignMissingFct = cashRows.filter((c) => {
    if (!isForeignContractorOutflow(c, bankById)) return false;
    if (hasUploadedEvidence('cash_transaction', c.id)) return false;
    if (isForeignOutflowCoveredByFct(c, bankById, contractorTaxRecords)) return false;
    const sd = String(c.source_document || '');
    const bankId = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '';
    if (inputInvCashIds.has(c.id) || (bankId && inputInvBankIds.has(bankId))) return false;
    const hasPurchaseLink = hasLinkedDoc('cash_transaction', c.id, purchaseDocIds);
    const hasInputInvLink = hasLinkedDoc('cash_transaction', c.id, inputInvIds);
    return !hasPurchaseLink && !hasInputInvLink;
  });
  if (cashOutForeignMissingFct.length > 0) {
    const totalAmt = cashOutForeignMissingFct.reduce((s, c) => s + toVndInt(c.amount), 0);
    const sampleVendors = cashOutForeignMissingFct
      .slice(0, 2)
      .map((c) => `${String(c.counterparty || '').trim() || summarizeNoteForUser(c.note, c.code)} (${toVndInt(c.amount).toLocaleString('vi-VN')} đ)`)
      .join('; ');
    addDetected({
      ruleKey: 'CASH_OUT_FOREIGN_FCT_REQUIRED:tax',
      alertCode: 'CASH_OUT_FOREIGN_FCT_REQUIRED',
      companyId: '',
      shopId: '',
      moduleKey: 'tax',
      entityType: 'workflow_summary',
      entityId: 'cash_out_foreign_fct:tax',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${cashOutForeignMissingFct.length} khoản chi nước ngoài cần kiểm tra Thuế nhà thầu 01/NTNN (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: `${sampleVendors}${cashOutForeignMissingFct.length > 2 ? ` và ${cashOutForeignMissingFct.length - 2} khoản khác` : ''}`,
      actionType: 'open_quick_resolve',
      actionPayload: { route: '/admin/finance/tax/contractor' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

    // G4b. Completed bank cash vouchers missing linked bank statement (moved out of misplaced toolbar banner into unified Contextual Alerts)
  const cashBankMissingStatement = findBankCashVouchersMissingStatement({
    cashRows,
    bankRows,
    cashToBankMap,
    hasUploadedEvidence,
    bankById,
  });
  if (cashBankMissingStatement.length > 0 && bankRows.length > 0) {
    const totalAmt = cashBankMissingStatement.reduce((s, c) => s + toVndInt(c.amount), 0);
    const sample = cashBankMissingStatement.slice(0, 2).map((c) => `${c.code} (${toVndInt(c.amount).toLocaleString('vi-VN')} đ)`).join(', ');
    addDetected({
      ruleKey: 'CASH_BANK_VOUCHER_MISSING_STATEMENT:cash',
      alertCode: 'CASH_BANK_VOUCHER_MISSING_STATEMENT',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_bank_no_statement:cash',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${cashBankMissingStatement.length} phiếu thu chi ngân hàng chưa có sao kê (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: `${sample}${cashBankMissingStatement.length > 2 ? ` và ${cashBankMissingStatement.length - 2} phiếu khác` : ''}`,
      actionType: 'open_quick_resolve',
      actionPayload: { route: '/admin/finance/cash/transactions' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G5. Inventory movements without upstream order / invoice
  const unlinkedStockMoves = stockRows.filter((sr) => {
    const p = safeJsonParse(sr.payload_json, {});
    if (String(p.status || '').toLowerCase().includes('hủy')) return false;
    return !p.sourceDocumentId && !p.orderId && !p.invoiceId && !p.referenceCode && !p.documentCode;
  });
  if (unlinkedStockMoves.length > 0) {
    addDetected({
      ruleKey: 'STOCK_MOVEMENT_WITHOUT_ORDER:inventory',
      alertCode: 'STOCK_MOVEMENT_WITHOUT_ORDER',
      companyId: '',
      shopId: '',
      moduleKey: 'inventory',
      entityType: 'workflow_summary',
      entityId: 'stock_no_order',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${unlinkedStockMoves.length} phiếu kho chưa gắn đơn hàng`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/inventory/catalog' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // G6. Fixed Assets without acquisition voucher / input invoice
  const assetsMissingDoc = assetRows.filter((ar) => {
    const p = safeJsonParse(ar.payload_json, {});
    const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
    if (cost <= 0) return false;
    const hasDoc = Boolean(p.invoiceCode || p.inputInvoiceId || p.sourceDocumentId || p.purchaseOrderId || p.cashTransactionId);
    const hasLink = (linksByTarget.get(`fixed_asset:${ar.id}`) || []).some(link => link.link_type === 'asset_acquisition')
      || (linksByTarget.get(`asset:${ar.record_key}`) || []).length > 0
      || (linksBySource.get(`asset:${ar.record_key}`) || []).length > 0
      || hasUploadedEvidence('asset', ar.record_key);
    return !hasDoc && !hasLink;
  });
  if (assetsMissingDoc.length > 0) {
    const totalCost = assetsMissingDoc.reduce((s, ar) => {
      const p = safeJsonParse(ar.payload_json, {});
      return s + toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
    }, 0);
    addDetected({
      ruleKey: 'ASSET_WITHOUT_ACQUISITION_DOC:assets',
      alertCode: 'ASSET_WITHOUT_ACQUISITION_DOC',
      companyId: '',
      shopId: '',
      moduleKey: 'assets',
      entityType: 'workflow_summary',
      entityId: 'assets_no_doc',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${assetsMissingDoc.length} tài sản chưa có hóa đơn mua (${totalCost.toLocaleString('vi-VN')} đ)`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/assets/list' },
      expectedAmount: totalCost,
      actualAmount: 0,
      varianceAmount: totalCost,
    });
  }

  // G7. General Ledger invalid / self-offsetting entries (supports both legacy debitAccount/creditAccount and multi-line p.lines)
  const invalidGlEntries = glRows.filter((gr) => {
    const p = safeJsonParse(gr.payload_json, {});
    if (Array.isArray(p.lines) && p.lines.length > 0) {
      let totalDebit = 0;
      let totalCredit = 0;
      for (const ln of p.lines) {
        const acc = String(ln?.account || '').trim();
        const d = Number(ln?.debit || 0);
        const c = Number(ln?.credit || 0);
        if (!acc || !Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0) return true;
        if (d === 0 && c === 0) return true;
        totalDebit += d;
        totalCredit += c;
      }
      return totalDebit <= 0 || Math.round(totalDebit) !== Math.round(totalCredit);
    }
    const debit = String(p.debitAccount || '').trim();
    const credit = String(p.creditAccount || '').trim();
    const amt = Number(p.amount || 0);
    return !debit || !credit || debit === credit || !Number.isFinite(amt) || amt <= 0;
  });
  if (invalidGlEntries.length > 0) {
    addDetected({
      ruleKey: 'UNBALANCED_GL:ledger',
      alertCode: 'UNBALANCED_GL',
      companyId: '',
      shopId: '',
      moduleKey: 'ledger',
      entityType: 'workflow_summary',
      entityId: 'gl_invalid_entries',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${invalidGlEntries.length} dòng Sổ cái sai tài khoản hoặc số tiền`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/general/other' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // G8. Issued E-Invoices carrying generic default item names (exclude replaced/cancelled and non-sales blocker rows)
  const replacedParentIds = replacedInvoiceIds(einvoices);
  const issuedGenericEinvs = einvoices.filter((inv) => {
    if (!['issued', 'adjusted'].includes(inv.status)) return false;
    if (replacedParentIds.has(String(inv.id || '').trim())) return false;
    if (isEinvLinkedToInternalOrNonSales(inv).bad) return false;
    const items = safeJsonParse(inv.items_json, []);
    const first = Array.isArray(items) && items[0] ? items[0] : {};
    return isGenericItemNamePlain(first.item_name || first.name || '');
  });
  if (issuedGenericEinvs.length > 0) {
    const totalAmt = issuedGenericEinvs.reduce((s, e) => s + toVndInt(e.total_amount), 0);
    addDetected({
      ruleKey: 'EINVOICE_ISSUED_GENERIC_ITEM_NAME:einvoices',
      alertCode: 'EINVOICE_ISSUED_GENERIC_ITEM_NAME',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoices_issued_generic',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${issuedGenericEinvs.length} hóa đơn đã xuất dùng tên hàng chung chung (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list?status=generic_item' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G9. Missing Revenue Sources (Nguon thu) despite active cashflow / bank / einvoice data
  const activeShopSources = (shopSourcesRows || []).filter((s) => s.status !== 'inactive');
  const activeEinvoiceCount = einvoices.filter((e) => !['cancelled', 'voided_draft'].includes(e.status)).length;
  const activeCashCount = cashRows.filter((c) => c.status !== 'Đã hủy').length;
  const activeBankCount = bankRows.length;
  if (activeShopSources.length === 0 && (activeEinvoiceCount > 0 || activeCashCount > 0 || activeBankCount > 0 || glRows.length > 0)) {
    const summaryParts = [];
    if (activeEinvoiceCount > 0) summaryParts.push(`${activeEinvoiceCount} hóa đơn điện tử`);
    if (activeBankCount > 0) summaryParts.push(`${activeBankCount} giao dịch sao kê ngân hàng`);
    if (activeCashCount > 0) summaryParts.push(`${activeCashCount} phiếu thu chi`);
    const summaryText = summaryParts.join(', ') || `${glRows.length} bút toán sổ cái`;
    addDetected({
      ruleKey: 'NO_REVENUE_SOURCE_CONFIGURED:einvoices',
      alertCode: 'NO_REVENUE_SOURCE_CONFIGURED',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'no_revenue_source_global',
      severity: 'error',
      surfaceLevel: 'banner',
      title: 'Chưa tạo Nguồn thu nào',
      message: `Đã có ${summaryText}`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  } else if (activeShopSources.length > 0) {
    const shopProductCounts = new Map();
    const activeProdRows = await dbConn.prepare("SELECT shop_id, COUNT(*) AS cnt FROM shop_source_products WHERE status = 'active' GROUP BY shop_id").all().catch(() => []);
    for (const pr of activeProdRows) {
      shopProductCounts.set(pr.shop_id, Number(pr.cnt || 0));
    }
    const shopsMissingItem = activeShopSources.filter((s) => !String(s.default_item_name || '').trim() && (shopProductCounts.get(s.id) || 0) === 0);
    if (shopsMissingItem.length > 0) {
      addDetected({
        ruleKey: 'REVENUE_SOURCE_MISSING_ITEM:einvoices',
        alertCode: 'REVENUE_SOURCE_MISSING_ITEM',
        companyId: '',
        shopId: '',
        moduleKey: 'einvoices',
        entityType: 'workflow_summary',
        entityId: 'revenue_source_missing_item',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: `${shopsMissingItem.length} Nguồn thu chưa có Tên hàng hóa`,
        message: shopsMissingItem.slice(0, 3).map((s) => s.name || s.code).join(', '),
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
        expectedAmount: 0,
        actualAmount: 0,
        varianceAmount: 0,
      });
    }

    const einvNoShop = einvoices.filter((e) => ['issued', 'adjusted', 'draft'].includes(e.status) && !replacedParentIds.has(String(e.id || '').trim()) && !isEinvLinkedToInternalOrNonSales(e).bad && !String(e.shop_id || '').trim());
    if (einvNoShop.length > 0) {
      const totalAmt = einvNoShop.reduce((s, e) => s + toVndInt(e.total_amount), 0);
      const sampleEinvs = einvNoShop
        .slice(0, 2)
        .map((e) => `#${e.invoice_number || e.reference_code} (${toVndInt(e.total_amount).toLocaleString('vi-VN')} đ)`)
        .join('; ');
      addDetected({
        ruleKey: 'EINVOICE_MISSING_REVENUE_SOURCE:einvoices',
        alertCode: 'EINVOICE_MISSING_REVENUE_SOURCE',
        companyId: '',
        shopId: '',
        moduleKey: 'einvoices',
        entityType: 'workflow_summary',
        entityId: 'einvoices_no_shop',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: `${einvNoShop.length} hóa đơn bán ra chưa chọn Nguồn thu${totalAmt > 0 ? ` (${totalAmt.toLocaleString('vi-VN')} đ)` : ''}`,
        message: `${sampleEinvs}${einvNoShop.length > 2 ? ` và ${einvNoShop.length - 2} hóa đơn khác` : ''}`,
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
        expectedAmount: totalAmt,
        actualAmount: 0,
        varianceAmount: totalAmt,
      });
    }

    // Deduplication: 1 bank/cash inflow = 1 alert.
    // - Linked to a cash voucher -> tracked ONCE in CASH_TX_MISSING_REVENUE_SOURCE (syncs both cash & bank on save).
    // - Unposted with no matched event / confirmed settlement -> tracked ONCE in BANK_INFLOW_UNCLASSIFIED.
    const bankInNoShop = bankRows.filter((b) => {
      if (String(b.transfer_type || '').toLowerCase() !== 'in') return false;
      if (String(b.shop_id || '').trim()) return false;
      if (isNonSalesOrInternalBank(b, cashByBankTxId, internalTransferIndex)) return false;
      if (cashByBankTxId.has(b.id)) return false;
      const outLinks = (linksBySource.get(`bank_transaction:${b.id}`) || []).filter((l) => l.certainty === 'confirmed' && ['payment_settlement', 'marketplace_netting'].includes(l.link_type));
      if (!b.matched_event_id && outLinks.length === 0) return false;
      return true;
    });
    if (bankInNoShop.length > 0) {
      const totalAmt = bankInNoShop.reduce((s, b) => s + toVndInt(b.amount), 0);
      const sampleBanks = bankInNoShop
        .slice(0, 2)
        .map((b) => `${toVndInt(b.amount).toLocaleString('vi-VN')} đ ngày ${formatDateVn(b.transaction_date)}${summarizeNoteForUser(b.content) ? ` (${summarizeNoteForUser(b.content)})` : ''}`)
        .join('; ');
      addDetected({
        ruleKey: 'BANK_TX_MISSING_REVENUE_SOURCE:bank',
        alertCode: 'BANK_TX_MISSING_REVENUE_SOURCE',
        companyId: '',
        shopId: '',
        moduleKey: 'bank',
        entityType: 'workflow_summary',
        entityId: 'bank_no_shop',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: `${bankInNoShop.length} khoản tiền vào ngân hàng chưa phân loại (${totalAmt.toLocaleString('vi-VN')} đ)`,
        message: `${sampleBanks}${bankInNoShop.length > 2 ? ` và ${bankInNoShop.length - 2} giao dịch khác` : ''}`,
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
        expectedAmount: totalAmt,
        actualAmount: 0,
        varianceAmount: totalAmt,
      });
    }

    const cashNoShop = cashRows.filter((c) => c.transaction_type === 'Thu'
      && c.status === 'Đã hoàn thành'
      && !String(c.shop_id || '').trim()
      && (!c.allocations_json || c.allocations_json === '[]')
      && !isNonSalesOrInternalCash(c, internalTransferIndex));
    if (cashNoShop.length > 0) {
      const totalAmt = cashNoShop.reduce((s, c) => s + toVndInt(c.amount), 0);
      const sampleCash = cashNoShop
        .slice(0, 2)
        .map((c) => `${toVndInt(c.amount).toLocaleString('vi-VN')} đ ngày ${formatDateVn(c.transaction_date)}${summarizeNoteForUser(c.note) ? ` (${summarizeNoteForUser(c.note)})` : ''}`)
        .join('; ');
      addDetected({
        ruleKey: 'CASH_TX_MISSING_REVENUE_SOURCE:cash',
        alertCode: 'CASH_TX_MISSING_REVENUE_SOURCE',
        companyId: '',
        shopId: '',
        moduleKey: 'cash',
        entityType: 'workflow_summary',
        entityId: 'cash_no_shop',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: `${cashNoShop.length} phiếu thu chưa phân loại (${totalAmt.toLocaleString('vi-VN')} đ)`,
        message: `${sampleCash}${cashNoShop.length > 2 ? ` và ${cashNoShop.length - 2} phiếu khác` : ''}`,
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
        expectedAmount: totalAmt,
        actualAmount: 0,
        varianceAmount: totalAmt,
      });
    }

    const salesNoShop = (docs || []).filter(
      (d) => d.document_type === 'sale'
        && d.status !== 'Đã hủy'
        && String(d.subtype || '').trim() !== 'Báo giá'
        && !String(d.shop_id || '').trim(),
    );
    if (salesNoShop.length > 0) {
      addDetected({
        ruleKey: 'SALES_DOC_MISSING_REVENUE_SOURCE:sale',
        alertCode: 'SALES_DOC_MISSING_REVENUE_SOURCE',
        companyId: '',
        shopId: '',
        moduleKey: 'sales',
        entityType: 'workflow_summary',
        entityId: 'sales_no_shop',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: `${salesNoShop.length} chứng từ bán hàng chưa chọn Nguồn thu`,
        message: 'Chứng từ bán hàng cần gắn Nguồn thu hợp lệ để xuất hóa đơn điện tử.',
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/sales' },
        expectedAmount: 0,
        actualAmount: 0,
        varianceAmount: 0,
      });
    }
  }

  // G10. Outgoing (Chi / Mua hàng) erroneously carrying a Nguồn thu (shop_id / allocations)
  const chiCashWrongShop = cashRows.filter(
    (c) => c.transaction_type === 'Chi'
      && c.status !== 'Đã hủy'
      && (Boolean(String(c.shop_id || '').trim()) || (Boolean(c.allocations_json) && c.allocations_json !== '[]')),
  );
  const bankOutWrongShop = bankRows.filter(
    (b) => String(b.transfer_type || '').toLowerCase() === 'out' && Boolean(String(b.shop_id || '').trim()),
  );
  const purchaseWrongShop = (docs || []).filter(
    (d) => d.document_type === 'purchase' && d.status !== 'Đã hủy' && Boolean(String(d.shop_id || '').trim()),
  );
  const wrongOutShopTotal = chiCashWrongShop.length + bankOutWrongShop.length + purchaseWrongShop.length;
  if (wrongOutShopTotal > 0) {
    addDetected({
      ruleKey: 'CASH_OUT_HAS_REVENUE_SOURCE:cash',
      alertCode: 'CASH_OUT_HAS_REVENUE_SOURCE',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_out_wrong_shop',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${wrongOutShopTotal} khoản Chi gắn nhầm Nguồn thu`,
      message: 'Khoản Chi tiền không thuộc Nguồn thu; cần gỡ Nguồn thu khỏi các chứng từ chi này.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/transactions' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // G11. Revenue docs / Phiếu Thu / Sao kê Thu / Hóa đơn ĐT carrying deleted/inactive Nguồn thu or mismatched Nguồn thu across linked docs
  {
    const shopMapAll = new Map((shopSourcesRows || []).map((s) => [String(s.id), s]));
    const isInvalidShopId = (sid) => {
      const clean = String(sid || '').trim();
      if (!clean) return false;
      const s = shopMapAll.get(clean);
      return !s || s.status === 'inactive';
    };
    const bankInShopById = new Map();
    for (const b of bankRows) {
      if (String(b.transfer_type || '').toLowerCase() === 'in' && String(b.shop_id || '').trim()) {
        bankInShopById.set(String(b.id), String(b.shop_id).trim());
      }
    }
    const einvShopByCash = new Map();
    const einvShopByBank = new Map();
    for (const e of einvoices) {
      if (!['issued', 'adjusted', 'draft'].includes(e.status) || replacedParentIds.has(String(e.id || '').trim())) continue;
      const es = String(e.shop_id || '').trim();
      if (!es) continue;
      if (e.cash_transaction_id) einvShopByCash.set(String(e.cash_transaction_id), es);
      if (e.bank_tx_id) einvShopByBank.set(String(e.bank_tx_id), es);
    }
    const invalidOrMismatchKeys = new Set();
    for (const c of cashRows) {
      if (c.transaction_type !== 'Thu' || c.status === 'Đã hủy') continue;
      const csid = String(c.shop_id || '').trim();
      if (isInvalidShopId(csid)) {
        invalidOrMismatchKeys.add(`cash_transaction:${c.id}`);
        continue;
      }
      if (csid) {
        const bId = String(c.source_document || '').startsWith('bank-tx:') ? String(c.source_document).slice('bank-tx:'.length).trim() : '';
        const bShop = bId ? (bankInShopById.get(bId) || '') : '';
        const eShop = einvShopByCash.get(String(c.id)) || (bId ? einvShopByBank.get(bId) : '') || '';
        if ((bShop && bShop !== csid) || (eShop && eShop !== csid)) {
          invalidOrMismatchKeys.add(`cash_transaction:${c.id}`);
        }
      }
    }
    for (const b of bankRows) {
      if (String(b.transfer_type || '').toLowerCase() === 'in' && isInvalidShopId(b.shop_id)) {
        invalidOrMismatchKeys.add(`bank_transaction:${b.id}`);
      }
    }
    for (const d of (docs || [])) {
      if (d.document_type === 'sale' && d.status !== 'Đã hủy' && isInvalidShopId(d.shop_id)) {
        invalidOrMismatchKeys.add(`finance_document:${d.id}`);
      }
    }
    for (const e of einvoices) {
      if (['issued', 'adjusted', 'draft'].includes(e.status) && !replacedParentIds.has(String(e.id || '').trim()) && isInvalidShopId(e.shop_id)) {
        invalidOrMismatchKeys.add(`tax_hub_einvoice:${e.id}`);
      }
    }
    if (invalidOrMismatchKeys.size > 0) {
      addDetected({
        ruleKey: 'REVENUE_SOURCE_INVALID_OR_MISMATCH:cash',
        alertCode: 'REVENUE_SOURCE_INVALID_OR_MISMATCH',
        companyId: '',
        shopId: '',
        moduleKey: 'cash',
        entityType: 'workflow_summary',
        entityId: 'revenue_source_invalid_mismatch',
        severity: 'error',
        surfaceLevel: 'banner',
        title: `${invalidOrMismatchKeys.size} chứng từ Thu bị sai hoặc lệch Nguồn thu`,
        message: 'Có chứng từ gắn Nguồn thu đã xóa/ngừng hoạt động hoặc lệch Nguồn thu giữa sao kê, phiếu thu và hóa đơn.',
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/cash/transactions' },
        expectedAmount: 0,
        actualAmount: 0,
        varianceAmount: 0,
      });
    }
  }

  // H1. HR: Active employees missing department
  const activeUsersList = users.filter((u) => Number(u.is_active) === 1);
  const profileByUserId = new Map(empProfiles.map((p) => [String(p.user_id || p.id || ''), p]));
  const empMissingDept = activeUsersList.filter((u) => {
    const p = profileByUserId.get(String(u.id));
    return !String(p?.department || '').trim();
  });
  if (empMissingDept.length > 0) {
    const sampleEmpNames = empMissingDept.slice(0, 3).map((u) => u.name || u.email).join(', ');
    addDetected({
      ruleKey: 'HR_EMPLOYEE_MISSING_DEPARTMENT:hr',
      alertCode: 'HR_EMPLOYEE_MISSING_DEPARTMENT',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'hr_missing_dept',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${empMissingDept.length} nhân viên chưa xếp Phòng ban`,
      message: `${sampleEmpNames}${empMissingDept.length > 3 ? ` và ${empMissingDept.length - 3} người khác` : ''}`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/employees' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H2. HR / Contracts: Expired or unsigned contracts past start date
  const expiredOrUnsignedContracts = contracts.filter((c) => {
    const endDate = String(c.end_date || '').slice(0, 10);
    const startDate = String(c.start_date || '').slice(0, 10);
    const status = String(c.status || '').toLowerCase();
    const isExpired = Boolean(endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate < today && !status.includes('chấm dứt') && !status.includes('hủy') && !status.includes('thanh lý'));
    const isOverdueSign = Boolean(status.includes('chờ ký') && startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) && startDate <= today);
    return isExpired || isOverdueSign;
  });
  if (expiredOrUnsignedContracts.length > 0) {
    addDetected({
      ruleKey: 'HR_CONTRACT_EXPIRED_OR_UNSIGNED:hr',
      alertCode: 'HR_CONTRACT_EXPIRED_OR_UNSIGNED',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'hr_contracts_attention',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${expiredOrUnsignedContracts.length} hợp đồng hết hạn hoặc đang Chờ ký`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/contracts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H3. Attendance: Pending leave / OT requests
  const pendingAttendanceReqs = (leaveRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    return st.includes('chờ') || st === 'pending';
  });
  if (pendingAttendanceReqs.length > 0) {
    addDetected({
      ruleKey: 'ATTENDANCE_PENDING_REQUESTS:attendance',
      alertCode: 'ATTENDANCE_PENDING_REQUESTS',
      companyId: '',
      shopId: '',
      moduleKey: 'attendance',
      entityType: 'workflow_summary',
      entityId: 'attendance_pending_reqs',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${pendingAttendanceReqs.length} đơn nghỉ phép / tăng ca chờ duyệt`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/attendance/requests' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H4. CRM: Organization customers/suppliers missing Tax Code
  const crmMissingTax = (crmRows || []).filter((c) => {
    const cType = String(c.contact_type || '').toLowerCase();
    const isOrg = cType.includes('org') || cType.includes('company') || cType.includes('doanh') || cType.includes('supplier') || cType.includes('ncc');
    return isOrg && !String(c.tax_code || '').trim();
  });
  if (crmMissingTax.length > 0) {
    addDetected({
      ruleKey: 'CRM_PARTNER_MISSING_TAX_CODE:crm',
      alertCode: 'CRM_PARTNER_MISSING_TAX_CODE',
      companyId: '',
      shopId: '',
      moduleKey: 'crm',
      entityType: 'workflow_summary',
      entityId: 'crm_missing_tax',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${crmMissingTax.length} đối tác doanh nghiệp chưa có Mã số thuế`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/crm/customers' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H5. Tasks: Overdue incomplete tasks
  const overdueTasks = (taskRows || []).filter((t) => {
    const due = String(t.due_date || '').slice(0, 10);
    const st = String(t.status || '').toLowerCase();
    const isDone = st.includes('hoàn thành') || st.includes('done') || st.includes('completed') || st.includes('hủy') || st.includes('cancel');
    return !isDone && Boolean(due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due < today);
  });
  if (overdueTasks.length > 0) {
    const sampleTasks = overdueTasks.slice(0, 2).map((t) => `"${t.title}" (hạn ${formatDateVn(t.due_date)})`).join(', ');
    addDetected({
      ruleKey: 'TASK_OVERDUE_INCOMPLETE:tasks',
      alertCode: 'TASK_OVERDUE_INCOMPLETE',
      companyId: '',
      shopId: '',
      moduleKey: 'tasks',
      entityType: 'workflow_summary',
      entityId: 'tasks_overdue',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${overdueTasks.length} công việc quá hạn chưa hoàn thành`,
      message: `${sampleTasks}${overdueTasks.length > 2 ? ` và ${overdueTasks.length - 2} việc khác` : ''}`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/plans/tasks' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H6. Proposals: Pending proposals
  const pendingProposals = (proposalRows || []).filter((pr) => {
    const st = String(pr.status || '').toLowerCase();
    return st.includes('chờ') || st === 'pending';
  });
  if (pendingProposals.length > 0) {
    addDetected({
      ruleKey: 'PROPOSAL_PENDING_APPROVAL:proposals',
      alertCode: 'PROPOSAL_PENDING_APPROVAL',
      companyId: '',
      shopId: '',
      moduleKey: 'proposals',
      entityType: 'workflow_summary',
      entityId: 'proposals_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${pendingProposals.length} đề xuất chờ duyệt`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/proposals' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H7. Tax: Input e-invoices not yet reconciled / posted
  const unpostedInputEinvs = (inputEinvs || []).filter((ie) => {
    const st = String(ie.status || '').toLowerCase();
    return !ie.gl_entry_key && !st.includes('hủy') && !st.includes('cancel');
  });
  if (unpostedInputEinvs.length > 0) {
    const totalAmt = unpostedInputEinvs.reduce((s, ie) => s + toVndInt(ie.total_amount || 0), 0);
    addDetected({
      ruleKey: 'TAX_INPUT_EINVOICE_UNPOSTED:tax',
      alertCode: 'TAX_INPUT_EINVOICE_UNPOSTED',
      companyId: '',
      shopId: '',
      moduleKey: 'tax',
      entityType: 'workflow_summary',
      entityId: 'tax_input_unposted',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${unpostedInputEinvs.length} hóa đơn mua vào chưa ghi sổ thuế (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/purchasing/input-invoices' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // H8. The contracts module owns approval and signature status.
  const pendingContracts = contracts.filter(c => c.status === 'Chờ ký' || c.status === 'Chờ duyệt');
  if (pendingContracts.length > 0) {
    addDetected({
      ruleKey: 'DOCUMENT_PENDING_REVIEW:documents',
      alertCode: 'DOCUMENT_PENDING_REVIEW',
      companyId: '',
      shopId: '',
      moduleKey: 'documents',
      entityType: 'workflow_summary',
      entityId: 'documents_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${pendingContracts.length} hợp đồng chờ ký hoặc duyệt`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/documents/contracts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I1. Loans overdue or due within 14 days
  const soon14 = new Date(Date.now() + (14 * 86400000) + (7 * 3600000)).toISOString().slice(0, 10);
  const dueLoans = (loanRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('tất toán') || st.includes('hủy') || st.includes('closed')) return false;
    const rem = toVndInt(p.remainingAmount ?? p.principal ?? p.amount ?? 0);
    const due = String(p.maturityDate || p.dueDate || p.nextPaymentDate || '').slice(0, 10);
    return rem > 0 && Boolean(due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due <= soon14);
  });
  if (dueLoans.length > 0) {
    const totalAmt = dueLoans.reduce((s, r) => {
      const p = safeJsonParse(r.payload_json, {});
      return s + toVndInt(p.remainingAmount ?? p.principal ?? p.amount ?? 0);
    }, 0);
    addDetected({
      ruleKey: 'LOAN_OVERDUE_OR_DUE_SOON:loans',
      alertCode: 'LOAN_OVERDUE_OR_DUE_SOON',
      companyId: '',
      shopId: '',
      moduleKey: 'loans',
      entityType: 'workflow_summary',
      entityId: 'loans_due',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${dueLoans.length} khoản vay quá hạn hoặc sắp đến ngày trả nợ`,
      message: `Tổng số tiền cần theo dõi: ${totalAmt.toLocaleString('vi-VN')} đ. Bấm để ghi nhận đã trả nợ hoặc gia hạn khoản vay.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/loans' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // I2. Employee advances overdue / unsettled
  const overdueAdvances = (advanceRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('đã hoàn') || st.includes('hoàn thành') || st.includes('hủy')) return false;
    const rem = toVndInt(p.remainingAmount ?? p.amount ?? 0);
    const due = String(p.dueDate || p.settlementDeadline || '').slice(0, 10);
    return rem > 0 && (!due || due <= today);
  });
  if (overdueAdvances.length > 0) {
    const totalAmt = overdueAdvances.reduce((s, r) => {
      const p = safeJsonParse(r.payload_json, {});
      return s + toVndInt(p.remainingAmount ?? p.amount ?? 0);
    }, 0);
    addDetected({
      ruleKey: 'ADVANCE_OVERDUE_UNSETTLED:advances',
      alertCode: 'ADVANCE_OVERDUE_UNSETTLED',
      companyId: '',
      shopId: '',
      moduleKey: 'advances',
      entityType: 'workflow_summary',
      entityId: 'advances_overdue',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${overdueAdvances.length} khoản nhân viên tạm ứng tiền chưa hoàn lại`,
      message: `Tổng số tiền tạm ứng chưa quyết toán: ${totalAmt.toLocaleString('vi-VN')} đ. Bấm để ghi nhận hoàn ứng hoặc nộp hóa đơn chi hộ.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/advances' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // I3. Prepaid expenses pending current-month allocation
  const currentMonth = today.slice(0, 7);
  const pendingPrepaid = (prepaidRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    return activePrepaid(p, today) && !prepaidPeriodRecorded(p, currentMonth);
  });
  if (pendingPrepaid.length > 0) {
    const totalRem = pendingPrepaid.reduce((s, r) => {
      const p = safeJsonParse(r.payload_json, {});
      return s + toVndInt(prepaidRemaining(p));
    }, 0);
    addDetected({
      ruleKey: 'PREPAID_PENDING_ALLOCATION:prepaid',
      alertCode: 'PREPAID_PENDING_ALLOCATION',
      companyId: '',
      shopId: '',
      moduleKey: 'prepaid',
      entityType: 'workflow_summary',
      entityId: 'prepaid_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${pendingPrepaid.length} khoản chi phí trả trước chưa chia vào tháng ${currentMonth}`,
      message: `Tổng giá trị còn lại là ${totalRem.toLocaleString('vi-VN')} đ. Mở Chi phí trả trước để kiểm tra và ghi sổ từng khoản theo kỳ.`,
      actionType: 'open_native_dialog',
      actionPayload: { route: '/admin/finance/prepaid-expenses' },
      expectedAmount: totalRem,
      actualAmount: 0,
      varianceAmount: totalRem,
    });
  }

  // I4. Budget overrun
  const overrunBudgets = budgetActuals(
    budgetRows.map(row => safeJsonParse(row.payload_json, {})), cashRows,
    glRows.map(row => safeJsonParse(row.payload_json, {})), safeJsonParse(companyProfileRow?.value_json, {}) || {},
  ).filter(item => item.allocatedBudget > 0 && item.remainingBudget < 0);
  if (overrunBudgets.length > 0) {
    const overAmt = overrunBudgets.reduce((sum, item) => sum - item.remainingBudget, 0);
    addDetected({
      ruleKey: 'BUDGET_OVERRUN:budget',
      alertCode: 'BUDGET_OVERRUN',
      companyId: '',
      shopId: '',
      moduleKey: 'budget',
      entityType: 'workflow_summary',
      entityId: 'budget_overrun',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${overrunBudgets.length} khoản chi đã vượt mức ngân sách dự kiến`,
      message: `Đã chi vượt ${overAmt.toLocaleString('vi-VN')} đ so với kế hoạch. Bấm để xem và điều chỉnh lại hạn mức ngân sách.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/budget' },
      expectedAmount: 0,
      actualAmount: overAmt,
      varianceAmount: overAmt,
    });
  }

  // I5. Digital certificates expired or expiring within 30 days
  const soon30 = new Date(Date.now() + (30 * 86400000) + (7 * 3600000)).toISOString().slice(0, 10);
  const expiringCerts = (certRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const exp = String(p.validTo || p.expiryDate || p.expiresAt || '').slice(0, 10);
    return Boolean(exp && /^\d{4}-\d{2}-\d{2}$/.test(exp) && exp <= soon30);
  });
  if (expiringCerts.length > 0) {
    addDetected({
      ruleKey: 'CERT_EXPIRED_OR_EXPIRING:digital_signature',
      alertCode: 'CERT_EXPIRED_OR_EXPIRING',
      companyId: '',
      shopId: '',
      moduleKey: 'digital_signature',
      entityType: 'workflow_summary',
      entityId: 'cert_expiring',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${expiringCerts.length} chữ ký số đã hết hạn hoặc sắp hết hạn trong 30 ngày`,
      message: 'Nếu chữ ký số hết hạn sẽ không ký được hóa đơn điện tử và tờ khai thuế. Bấm để cập nhật ngày gia hạn mới.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/digital-signature/certificates' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I6. Negative petty cash balance
  const pettyIn = cashRows.filter((c) => c.source === 'petty' && c.transaction_type === 'Thu' && c.status !== 'Đã hủy').reduce((s, c) => s + toVndInt(c.amount), 0);
  const pettyOut = cashRows.filter((c) => c.source === 'petty' && c.transaction_type === 'Chi' && c.status !== 'Đã hủy').reduce((s, c) => s + toVndInt(c.amount), 0);
  if (pettyOut > pettyIn) {
    const deficit = pettyOut - pettyIn;
    addDetected({
      ruleKey: 'NEGATIVE_CASH_BALANCE:cash',
      alertCode: 'NEGATIVE_CASH_BALANCE',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'negative_petty_cash',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `Quỹ tiền mặt đang bị âm ${deficit.toLocaleString('vi-VN')} đ`,
      message: 'Tổng tiền chi bằng tiền mặt đang nhiều hơn tổng tiền mặt đã nhập quỹ. Bấm để bổ sung khoản rút tiền ngân hàng hoặc thu tiền mặt vào quỹ.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/audit' },
      expectedAmount: pettyOut,
      actualAmount: pettyIn,
      varianceAmount: deficit,
    });
  }

  // I7. Fixed assets >= 30M without depreciation entry
  const depreciatedAssetKeys = new Set((depreciationRows || []).map((r) => {
    const p = safeJsonParse(r.payload_json, {});
    return String(p.assetKey || p.assetId || p.assetCode || '').trim();
  }).filter(Boolean));
  const assetsMissingDepr = assetRows.filter((ar) => {
    const p = safeJsonParse(ar.payload_json, {});
    const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
    if (cost < 30000000) return false;
    const key = String(ar.record_key || '').trim();
    const codeKey = String(p.code || '').trim();
    return !depreciatedAssetKeys.has(key) && (!codeKey || !depreciatedAssetKeys.has(codeKey));
  });
  if (assetsMissingDepr.length > 0) {
    addDetected({
      ruleKey: 'ASSET_MISSING_DEPRECIATION:assets',
      alertCode: 'ASSET_MISSING_DEPRECIATION',
      companyId: '',
      shopId: '',
      moduleKey: 'assets',
      entityType: 'workflow_summary',
      entityId: 'assets_no_depr',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${assetsMissingDepr.length} tài sản từ 30 triệu trở lên chưa tính khấu hao`,
      message: 'Các máy móc/tài sản giá trị lớn cần chia dần giá trị vào chi phí từng tháng. Bấm để ghi nhận khấu hao tháng này.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/assets/depreciation' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I8. Broken assets without repair/maintenance ticket
  const repairedKeys = new Set((maintenanceRows || []).map((r) => {
    const p = safeJsonParse(r.payload_json, {});
    return String(p.assetKey || p.assetId || p.assetCode || '').trim();
  }).filter(Boolean));
  const brokenAssets = assetRows.filter((ar) => {
    const p = safeJsonParse(ar.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (!st.includes('hỏng') && !st.includes('sửa') && !st.includes('broken')) return false;
    return !repairedKeys.has(String(ar.record_key || '').trim());
  });
  if (brokenAssets.length > 0) {
    addDetected({
      ruleKey: 'ASSET_BROKEN_NO_REPAIR:assets',
      alertCode: 'ASSET_BROKEN_NO_REPAIR',
      companyId: '',
      shopId: '',
      moduleKey: 'assets',
      entityType: 'workflow_summary',
      entityId: 'assets_broken',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${brokenAssets.length} thiết bị đang báo hỏng nhưng chưa tạo phiếu sửa chữa`,
      message: 'Bấm để tạo phiếu sửa chữa giúp theo dõi chi phí và tình trạng sửa thiết bị.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/assets/repairs' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I9. Approved purchase requests without Purchase Order
  const approvedPRs = docs.filter((d) => {
    if (d.document_type !== 'purchase') return false;
    const sub = String(d.subtype || '').toLowerCase();
    const st = String(d.status || '').toLowerCase();
    return sub.includes('yêu cầu') && (st.includes('duyệt') || st.includes('approved'));
  });
  const poCount = docs.filter((d) => d.document_type === 'purchase' && !String(d.subtype || '').toLowerCase().includes('yêu cầu')).length;
  if (approvedPRs.length > 0 && poCount === 0) {
    addDetected({
      ruleKey: 'PURCHASE_REQUEST_WITHOUT_PO:purchasing',
      alertCode: 'PURCHASE_REQUEST_WITHOUT_PO',
      companyId: '',
      shopId: '',
      moduleKey: 'purchasing',
      entityType: 'workflow_summary',
      entityId: 'pr_without_po',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${approvedPRs.length} yêu cầu mua hàng đã duyệt nhưng chưa tạo Đơn mua hàng`,
      message: 'Bấm để chuyển yêu cầu đã duyệt thành Đơn mua hàng chính thức để theo dõi giao hàng và thanh toán.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/purchasing/orders' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I10. Incomplete Bank Account metadata
  const incompleteBanks = (bankAccountRows || []).filter((b) => {
    if (String(b.status || '').toLowerCase().includes('đóng') || String(b.status || '').toLowerCase().includes('ngừng')) return false;
    return !String(b.ledger_account_code || '').trim() || !String(b.account_holder || '').trim() || !String(b.bank_name || '').trim();
  });
  if (incompleteBanks.length > 0) {
    addDetected({
      ruleKey: 'BANK_ACCOUNT_INCOMPLETE:bank',
      alertCode: 'BANK_ACCOUNT_INCOMPLETE',
      companyId: '',
      shopId: '',
      moduleKey: 'bank',
      entityType: 'workflow_summary',
      entityId: 'bank_incomplete',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${incompleteBanks.length} tài khoản ngân hàng còn thiếu tên chủ tài khoản hoặc mã sổ kế toán`,
      message: 'Bấm để điền đủ thông tin giúp tự động đối chiếu số dư ngân hàng chính xác.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/bank-accounts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I11. Active non-admin employees without any contract
  const activeContractsForHr = contracts.filter((c) => {
    const st = String(c.status || '').toLowerCase();
    return !st.includes('hủy') && !st.includes('thanh lý') && !st.includes('chấm dứt');
  });
  const contractUserIdSet = new Set(activeContractsForHr.map((c) => String(c.employee_user_id || '').trim()).filter(Boolean));
  const contractNamesSet = new Set(activeContractsForHr.map((c) => String(c.employee_name || c.party_b_name || '').trim().toLowerCase()).filter(Boolean));
  const activeNoContract = users.filter((u) => {
    if (Number(u.is_active) !== 1 || String(u.role || '').toUpperCase() === 'ADMIN') return false;
    if (contractUserIdSet.has(String(u.id)) || contractNamesSet.has(String(u.name || '').trim().toLowerCase())) return false;
    const ep = profileByUserId.get(String(u.id));
    const empSt = String(ep?.employment_status || '').toLowerCase();
    if (/(cổ đông|thành viên góp vốn|không thuộc diện hđlđ|nghỉ việc|resign|shareholder)/.test(empSt)) return false;
    return true;
  });
  if (activeNoContract.length > 0) {
    const sampleStaff = activeNoContract.slice(0, 3).map((u) => u.name || u.email).join(', ');
    addDetected({
      ruleKey: 'HR_ACTIVE_NO_CONTRACT:hr',
      alertCode: 'HR_ACTIVE_NO_CONTRACT',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'hr_no_contract',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${activeNoContract.length} nhân viên chưa có Hợp đồng lao động`,
      message: `${sampleStaff}${activeNoContract.length > 3 ? ` và ${activeNoContract.length - 3} người khác` : ''}`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/contracts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I12. Tickets overdue or unassigned
  const attentionTickets = (ticketRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('đóng') || st.includes('hoàn thành') || st.includes('đã xử lý') || st.includes('closed') || st.includes('resolved')) return false;
    const due = String(p.dueDate || p.slaDeadline || '').slice(0, 10);
    return !String(p.assignee || p.assigneeId || '').trim() || Boolean(due && due < today);
  });
  if (attentionTickets.length > 0) {
    addDetected({
      ruleKey: 'TICKET_OVERDUE_OR_UNASSIGNED:tickets',
      alertCode: 'TICKET_OVERDUE_OR_UNASSIGNED',
      companyId: '',
      shopId: '',
      moduleKey: 'tickets',
      entityType: 'workflow_summary',
      entityId: 'tickets_attention',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${attentionTickets.length} yêu cầu hỗ trợ / sự cố chưa có người nhận hoặc đã quá hạn`,
      message: 'Bấm để xem danh sách và cập nhật tiến độ xử lý các yêu cầu hỗ trợ.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/tickets' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I13. Workflow requests pending approval
  const pendingWorkflowReqs = (workflowReqRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    return st.includes('chờ') || st === 'pending';
  });
  if (pendingWorkflowReqs.length > 0) {
    addDetected({
      ruleKey: 'WORKFLOW_PENDING_REQUESTS:workflows',
      alertCode: 'WORKFLOW_PENDING_REQUESTS',
      companyId: '',
      shopId: '',
      moduleKey: 'workflows',
      entityType: 'workflow_summary',
      entityId: 'workflows_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${pendingWorkflowReqs.length} phiếu yêu cầu nội bộ đang chờ duyệt`,
      message: 'Bấm để duyệt hoặc từ chối các yêu cầu đang dừng chờ xử lý.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/workflows/requests' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I14. Strategic milestones overdue
  const overdueMilestones = (milestoneRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('hoàn thành') || st.includes('done') || st.includes('hủy')) return false;
    const due = String(p.dueDate || p.targetDate || p.endDate || '').slice(0, 10);
    return Boolean(due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due < today);
  });
  if (overdueMilestones.length > 0) {
    addDetected({
      ruleKey: 'PLAN_MILESTONE_OVERDUE:plans',
      alertCode: 'PLAN_MILESTONE_OVERDUE',
      companyId: '',
      shopId: '',
      moduleKey: 'plans',
      entityType: 'workflow_summary',
      entityId: 'milestones_overdue',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${overdueMilestones.length} mốc kế hoạch đã quá hạn nhưng chưa xong`,
      message: 'Bấm để cập nhật đã hoàn thành hoặc dời ngày hạn mới.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/plans/milestones' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I15. System backup missing or older than 7 days
  const cutoff7 = new Date(Date.now() - (7 * 86400000)).toISOString();
  const hasRecentBackup = (backupRows || []).some((r) => String(r.created_at || '') >= cutoff7);
  if (!hasRecentBackup && (einvoices.length > 0 || cashRows.length > 0 || users.length > 1)) {
    addDetected({
      ruleKey: 'SYSTEM_BACKUP_STALE_OR_MISSING:system',
      alertCode: 'SYSTEM_BACKUP_STALE_OR_MISSING',
      companyId: '',
      shopId: '',
      moduleKey: 'system',
      entityType: 'workflow_summary',
      entityId: 'system_backup_stale',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: 'Hơn 7 ngày chưa sao lưu dữ liệu',
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/backup' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I16. Company legal profile incomplete (read real system_settings.company_profile)
  const companyProfile = companyProfileRow ? safeJsonParse(companyProfileRow.value_json, {}) : {};
  const missingCompanyFields = [];
  if (!String(companyProfile.companyName || companyProfile.fullName || companyProfile.name || '').trim()) {
    missingCompanyFields.push('Tên công ty');
  }
  if (!String(companyProfile.taxCode || '').trim()) {
    missingCompanyFields.push('Mã số thuế');
  }
  if (missingCompanyFields.length > 0 && (einvoices.length > 0 || cashRows.length > 0)) {
    addDetected({
      ruleKey: 'COMPANY_PROFILE_INCOMPLETE:system',
      alertCode: 'COMPANY_PROFILE_INCOMPLETE',
      companyId: '',
      shopId: '',
      moduleKey: 'system',
      entityType: 'workflow_summary',
      entityId: 'company_profile_incomplete',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `Thiếu thông tin công ty (${missingCompanyFields.join(', ')})`,
      message: '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/settings/system' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I16b. Mandatory Accounting Regime & Tax Profile Incomplete (RED alert across Finance)
  const missingAccountingFields = [];
  if (!String(companyProfile.taxCode || '').trim()) missingAccountingFields.push('Mã số thuế');
  if (!String(companyProfile.legalForm || '').trim()) missingAccountingFields.push('Loại hình pháp nhân');
  if (!String(companyProfile.companySize || '').trim()) missingAccountingFields.push('Quy mô doanh nghiệp');
  if (!String(companyProfile.industry || '').trim()) missingAccountingFields.push('Ngành nghề chính');
  if (!String(companyProfile.accountingRegime || '').trim()) missingAccountingFields.push('Chế độ kế toán');
  if (!String(companyProfile.accountingEffectiveDate || '').trim()) missingAccountingFields.push('Ngày bắt đầu chế độ kế toán');
  if (!companyProfile.fiscalYearStartMonth || !companyProfile.fiscalYearStartDay) missingAccountingFields.push('Ngày đầu năm tài chính');
  if (!String(companyProfile.vatMethod || '').trim()) missingAccountingFields.push('Phương pháp thuế GTGT');
  if (missingAccountingFields.length > 0) {
    addDetected({
      ruleKey: 'ACCOUNTING_PROFILE_INCOMPLETE:system',
      alertCode: 'ACCOUNTING_PROFILE_INCOMPLETE',
      companyId: '',
      shopId: '',
      moduleKey: 'system',
      entityType: 'workflow_summary',
      entityId: 'accounting_profile_incomplete',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `Chưa hoàn tất Hồ sơ kế toán doanh nghiệp (thiếu ${missingAccountingFields.length} mục)`,
      message: `${missingAccountingFields.slice(0, 4).join(', ')}${missingAccountingFields.length > 4 ? ` và ${missingAccountingFields.length - 4} mục khác` : ''}`,
      actionType: 'open_quick_resolve',
      actionPayload: { route: '/admin/settings/system' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I17. Payroll sheets stuck in draft / unpaid
  const unpaidPayroll = (payrollRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    return st.includes('nháp') || st.includes('chờ') || st === 'draft' || st === 'pending';
  });
  if (unpaidPayroll.length > 0) {
    addDetected({
      ruleKey: 'PAYROLL_DRAFT_UNPAID:payroll',
      alertCode: 'PAYROLL_DRAFT_UNPAID',
      companyId: '',
      shopId: '',
      moduleKey: 'payroll',
      entityType: 'workflow_summary',
      entityId: 'payroll_draft_unpaid',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${unpaidPayroll.length} bảng lương đang ở bản nháp hoặc chưa chốt chi trả`,
      message: 'Bấm để chốt bảng lương và đánh dấu sẵn sàng chuyển lương cho nhân viên.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/payroll' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I18. Inventory negative or below safety threshold
  const lowInventory = (inventoryRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const qty = Number(p.quantity ?? p.stock ?? p.onHand ?? 0);
    const min = Number(p.minStock ?? p.minThreshold ?? 0);
    return qty < 0 || (min > 0 && qty <= min);
  });
  if (lowInventory.length > 0) {
    addDetected({
      ruleKey: 'INVENTORY_LOW_OR_NEGATIVE:inventory',
      alertCode: 'INVENTORY_LOW_OR_NEGATIVE',
      companyId: '',
      shopId: '',
      moduleKey: 'inventory',
      entityType: 'workflow_summary',
      entityId: 'inventory_low_stock',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${lowInventory.length} mặt hàng sắp hết hàng hoặc bị âm tồn kho`,
      message: 'Bấm để lập phiếu nhập thêm hàng vào kho cho khớp thực tế.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/inventory/catalog' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I19. Missing organizational units
  if ((orgUnitRows || []).length === 0 && users.length > 1) {
    addDetected({
      ruleKey: 'ORG_UNITS_MISSING:hr',
      alertCode: 'ORG_UNITS_MISSING',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'org_units_missing',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: 'Chưa tạo danh sách Phòng ban / Đơn vị',
      message: 'Đã có nhân viên nhưng chưa tạo phòng ban nào. Bấm để tạo phòng ban đầu tiên.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/business/org-units' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I20. Overdue unfiled / unpaid tax obligations
  const overdueTax = (taxObligationRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('đã nộp') || st.includes('hoàn thành') || st.includes('paid')) return false;
    const due = String(p.dueDate || p.deadline || '').slice(0, 10);
    return Boolean(due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due <= today);
  });
  if (overdueTax.length > 0) {
    const totalAmt = overdueTax.reduce((s, r) => s + toVndInt(safeJsonParse(r.payload_json, {}).amount || 0), 0);
    addDetected({
      ruleKey: 'TAX_DECLARATION_UNFILED:tax',
      alertCode: 'TAX_DECLARATION_UNFILED',
      companyId: '',
      shopId: '',
      moduleKey: 'tax',
      entityType: 'workflow_summary',
      entityId: 'tax_overdue',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${overdueTax.length} khoản thuế đã đến hạn hoặc quá hạn nộp (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: 'Cần nộp thuế sớm để tránh bị tính tiền phạt chậm nộp mỗi ngày. Bấm để ghi nhận chứng từ đã nộp thuế.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/tax/declaration' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // I21. Non-resigned employees with inactive accounts
  const inactiveActiveStaff = users.filter((u) => {
    if (Number(u.is_active) === 1) return false;
    const p = profileByUserId.get(String(u.id));
    const empSt = String(p?.employment_status || '').toLowerCase();
    return !empSt.includes('nghỉ') && !empSt.includes('resign');
  });
  if (inactiveActiveStaff.length > 0) {
    const sampleInactive = inactiveActiveStaff.slice(0, 3).map((u) => u.name || u.email).join(', ');
    addDetected({
      ruleKey: 'USER_ACCOUNT_INACTIVE_PENDING:system',
      alertCode: 'USER_ACCOUNT_INACTIVE_PENDING',
      companyId: '',
      shopId: '',
      moduleKey: 'system',
      entityType: 'workflow_summary',
      entityId: 'users_inactive_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${inactiveActiveStaff.length} nhân viên "Chính thức" nhưng tài khoản bị tắt`,
      message: `${sampleInactive}${inactiveActiveStaff.length > 3 ? ` và ${inactiveActiveStaff.length - 3} người khác` : ''}`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/employees' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J1. E-Invoices VAT math mismatch
  const vatMismatchEinvs = einvoices.filter((e) => {
    if (['cancelled', 'voided_draft', 'replaced'].includes(e.status)) return false;
    const sub = toVndInt(e.subtotal_amount);
    const vat = toVndInt(e.vat_amount);
    const tot = toVndInt(e.total_amount);
    if (tot <= 0) return false;
    const sumDiff = Math.abs((sub + vat) - tot);
    const rate = Number(e.vat_rate || 0);
    const expectedVat = rate > 0 ? Math.round(sub * rate / 100) : 0;
    const rateDiff = rate > 0 ? Math.abs(expectedVat - vat) : 0;
    return sumDiff > 5 || rateDiff > 200;
  });
  if (vatMismatchEinvs.length > 0) {
    addDetected({
      ruleKey: 'EINVOICE_VAT_MATH_MISMATCH:einvoices',
      alertCode: 'EINVOICE_VAT_MATH_MISMATCH',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_vat_mismatch',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${vatMismatchEinvs.length} hóa đơn tính cộng tiền hàng và tiền thuế bị lệch`,
      message: 'Kiểm tra tổng tiền và thuế suất. Chỉ tính lại trên bản nháp chưa phát hành.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J1b. Active/Issued E-Invoices whose total_amount mismatches linked Bank or Cash transaction amount
  const pending = pendingReplacements(einvoices);
  const pendingParents = new Set(pending.map(row => row.parent_einvoice_id));
  if (pending.length) {
    addDetected({
      ruleKey: 'EINVOICE_REPLACEMENT_PENDING:einvoices',
      alertCode: 'EINVOICE_REPLACEMENT_PENDING',
      companyId: '', shopId: '', moduleKey: 'einvoices',
      entityType: 'workflow_summary', entityId: 'einvoice_replacement_pending',
      severity: 'warning', surfaceLevel: 'banner',
      title: `${pending.length} hóa đơn thay thế chưa phát hành`,
      message: 'Đối chiếu bản gốc và trạng thái bản thay thế trước khi xử lý tiếp. Không lập thêm bản nháp trùng.',
      actionType: 'open_module', actionPayload: { route: '/admin/finance/e-invoice/list' },
      expectedAmount: 0, actualAmount: 0, varianceAmount: 0,
    });
  }

  // J1c. Ready-to-issue paid sales draft e-invoices awaiting CQT issuance (ND 123/2020 & ND 70/2025)
  const readyPaidDrafts = einvoices.filter((e) => {
    if (e.status !== 'draft' || toVndInt(e.total_amount) <= 0) return false;
    if (e.parent_einvoice_id) return false;
    const hasPaidSource = Boolean((e.cash_transaction_id && cashById.has(e.cash_transaction_id)) || (e.bank_tx_id && bankById.has(e.bank_tx_id)));
    if (!hasPaidSource) return false;
    if (!String(e.shop_id || '').trim()) return false;
    if (isEinvLinkedToInternalOrNonSales(e).bad) return false;
    const buyer = safeJsonParse(e.buyer_json, {});
    if (detectPaymentIntermediaryBuyer(buyer?.name || '').isIntermediary) return false;
    const items = safeJsonParse(e.items_json, []);
    const first = Array.isArray(items) && items[0] ? items[0] : {};
    if (isGenericItemNamePlain(first.item_name || first.name || '')) return false;
    return true;
  });
  if (readyPaidDrafts.length > 0) {
    const totalDraftAmt = readyPaidDrafts.reduce((s, e) => s + toVndInt(e.total_amount), 0);
    const sampleDrafts = readyPaidDrafts
      .slice(0, 2)
      .map((e) => `${e.reference_code} (${toVndInt(e.total_amount).toLocaleString('vi-VN')} đ)`)
      .join('; ');
    addDetected({
      ruleKey: 'EINVOICE_DRAFT_PENDING_ISSUE:einvoices',
      alertCode: 'EINVOICE_DRAFT_PENDING_ISSUE',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_drafts_pending_issue',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${readyPaidDrafts.length} bản nháp hóa đơn đã thu tiền chưa phát hành (${totalDraftAmt.toLocaleString('vi-VN')} đ)`,
      message: `${sampleDrafts}${readyPaidDrafts.length > 2 ? ` và ${readyPaidDrafts.length - 2} bản nháp khác` : ''}`,
      actionType: 'open_quick_resolve',
      actionPayload: { route: '/admin/finance/e-invoice/list?status=draft' },
      expectedAmount: totalDraftAmt,
      actualAmount: 0,
      varianceAmount: totalDraftAmt,
    });
  }
  const bankCashAmountMismatches = [];
  for (const e of einvoices) {
    if (replacedParentIds.has(e.id) || pendingParents.has(e.id) || hasUploadedEvidence('tax_hub_einvoice', e.id)) continue;
    const mismatch = invoiceAmountMismatch(e, bankById.get(e.bank_tx_id), cashById.get(e.cash_transaction_id));
    if (mismatch) bankCashAmountMismatches.push(mismatch);
  }
  if (bankCashAmountMismatches.length > 0) {
    const totalDiff = bankCashAmountMismatches.reduce((s, m) => s + Math.abs(m.variance), 0);
    const sample = bankCashAmountMismatches
      .slice(0, 2)
      .map((m) => `HĐ #${m.inv.invoice_number || m.inv.reference_code} (${m.invTotal.toLocaleString('vi-VN')} đ / chứng từ ${m.txAmt.toLocaleString('vi-VN')} đ)`)
      .join(', ');
    addDetected({
      ruleKey: 'EINVOICE_AMOUNT_MISMATCH:einvoices',
      alertCode: 'EINVOICE_AMOUNT_MISMATCH',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_amount_mismatch',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${bankCashAmountMismatches.length} hóa đơn lệch số tiền với sao kê hoặc thu chi (lệch ${totalDiff.toLocaleString('vi-VN')} đ)`,
      message: `${sample}${bankCashAmountMismatches.length > 2 ? ` và ${bankCashAmountMismatches.length - 2} hóa đơn khác` : ''}`,
      actionType: 'open_quick_resolve',
      actionPayload: { route: '/admin/finance/e-invoice/list' },
      expectedAmount: totalDiff,
      actualAmount: 0,
      varianceAmount: totalDiff,
    });
  }

  // J2. E-Invoices with future issue date
  const futureDateEinvs = einvoices.filter((e) => {
    if (!['issued', 'adjusted'].includes(e.status)) return false;
    const d = String(e.issued_date || '').slice(0, 10);
    return Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d > today);
  });
  if (futureDateEinvs.length > 0) {
    addDetected({
      ruleKey: 'EINVOICE_FUTURE_DATE:einvoices',
      alertCode: 'EINVOICE_FUTURE_DATE',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_future_date',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${futureDateEinvs.length} hóa đơn đang ghi ngày lập ở tương lai`,
      message: 'Đối chiếu ngày lập với chứng từ gốc và dữ liệu của nhà cung cấp. Không sửa trực tiếp hóa đơn đã phát hành.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J3. Cash vouchers stuck in Pending Approval
  const pendingCashVouchers = cashRows.filter((c) => c.status === 'Chờ duyệt');
  if (pendingCashVouchers.length > 0) {
    const totalAmt = pendingCashVouchers.reduce((s, c) => s + toVndInt(c.amount), 0);
    addDetected({
      ruleKey: 'CASH_VOUCHER_PENDING_APPROVAL:cash',
      alertCode: 'CASH_VOUCHER_PENDING_APPROVAL',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_pending_approval',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${pendingCashVouchers.length} phiếu thu chi (tổng ${totalAmt.toLocaleString('vi-VN')} đ) đang Chờ duyệt`,
      message: 'Các phiếu này chưa bấm duyệt nên chưa cộng vào số dư quỹ và báo cáo thu chi. Bấm để xem và duyệt cùng lúc.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/transactions' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // J4. Suspected duplicate cash vouchers (same date + type + amount + counterparty, EXCLUDING distinct real bank-tx lines!)
  const cashDupBuckets = new Map();
  for (const c of cashRows) {
    if (c.status === 'Đã hủy') continue;
    const key = `${String(c.transaction_date || '').slice(0, 10)}|${c.transaction_type}|${toVndInt(c.amount)}|${String(c.counterparty || '').trim().toLowerCase()}`;
    if (!c.counterparty || toVndInt(c.amount) < 100000) continue;
    const arr = cashDupBuckets.get(key) || [];
    arr.push(c);
    cashDupBuckets.set(key, arr);
  }
  const suspectedDupGroups = Array.from(cashDupBuckets.values()).filter((arr) => {
    if (arr.length <= 1) return false;
    // If every voucher in the group is backed by a DISTINCT real bank transaction (bank-tx:...), they are separate bank statement entries, NOT duplicates
    const bankRefs = arr.map((c) => {
      const sd = String(c.source_document || '');
      return sd.startsWith('bank-tx:') ? sd : '';
    });
    const allHaveBank = bankRefs.every(Boolean);
    if (allHaveBank && new Set(bankRefs).size === arr.length) return false;
    return true;
  });
  if (suspectedDupGroups.length > 0) {
    const dupCount = suspectedDupGroups.reduce((s, g) => s + (g.length - 1), 0);
    addDetected({
      ruleKey: 'CASH_DUPLICATE_VOUCHER_SUSPECT:cash',
      alertCode: 'CASH_DUPLICATE_VOUCHER_SUSPECT',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_dup_suspect',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `Có ${dupCount} phiếu thu chi bị ghi trùng (cùng ngày, cùng người và cùng số tiền)`,
      message: 'Có thể bị bấm tạo 2 lần gây cộng đôi tiền. Bấm để kiểm tra và hủy các phiếu thừa (giữ nguyên phiếu gốc).',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/transactions' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J5. Sales / Purchase documents overpaid (paid_amount > amount)
  const overpaidDocs = docs.filter((d) => toVndInt(d.paid_amount) > toVndInt(d.amount) && toVndInt(d.amount) > 0);
  if (overpaidDocs.length > 0) {
    const excess = overpaidDocs.reduce((s, d) => s + (toVndInt(d.paid_amount) - toVndInt(d.amount)), 0);
    addDetected({
      ruleKey: 'FINANCE_DOC_OVERPAID:sales',
      alertCode: 'FINANCE_DOC_OVERPAID',
      companyId: '',
      shopId: '',
      moduleKey: 'sales',
      entityType: 'workflow_summary',
      entityId: 'docs_overpaid',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${overpaidDocs.length} đơn hàng ghi số tiền đã thu/trả lớn hơn tổng giá trị đơn`,
      message: `Đang bị ghi vượt ${excess.toLocaleString('vi-VN')} đ. Bấm để chỉnh lại đúng bằng giá trị đơn hàng.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: excess,
      actualAmount: 0,
      varianceAmount: excess,
    });
  }

  // J6. Contracts with invalid date range (start_date > end_date)
  const invalidRangeContracts = contracts.filter((c) => {
    const s = String(c.start_date || '').slice(0, 10);
    const e = String(c.end_date || '').slice(0, 10);
    return Boolean(/^\d{4}-\d{2}-\d{2}$/.test(s) && /^\d{4}-\d{2}-\d{2}$/.test(e) && s > e);
  });
  if (invalidRangeContracts.length > 0) {
    addDetected({
      ruleKey: 'CONTRACT_INVALID_DATE_RANGE:hr',
      alertCode: 'CONTRACT_INVALID_DATE_RANGE',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'contracts_bad_dates',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${invalidRangeContracts.length} hợp đồng bị nhập sai ngày (ngày kết thúc trước ngày bắt đầu)`,
      message: 'Bấm để sửa lại đúng ngày bắt đầu và ngày kết thúc của hợp đồng.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/contracts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J7. Active labor/service contracts with 0 salary and 0 value
  const zeroValContracts = contracts.filter((c) => {
    const st = String(c.status || '').toLowerCase();
    if (!st.includes('hiệu lực')) return false;
    if (String(c.contract_category || '').toLowerCase() === 'nda') return false;
    return toVndInt(c.salary) <= 0 && toVndInt(c.contract_value) <= 0;
  });
  if (zeroValContracts.length > 0) {
    addDetected({
      ruleKey: 'CONTRACT_ZERO_VALUE_ACTIVE:hr',
      alertCode: 'CONTRACT_ZERO_VALUE_ACTIVE',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'contracts_zero_val',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${zeroValContracts.length} hợp đồng đang hiệu lực nhưng chưa điền mức lương hoặc giá trị`,
      message: 'Bấm để bổ sung số tiền lương hoặc giá trị hợp đồng cho khớp bảng lương và chi phí.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/contracts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J8. Duplicate employee identity (same phone across active profiles)
  const phoneGroups = new Map();
  for (const ep of empProfiles) {
    const ph = String(ep.phone || '').replace(/\D/g, '');
    if (ph.length < 9) continue;
    const arr = phoneGroups.get(ph) || [];
    arr.push(ep);
    phoneGroups.set(ph, arr);
  }
  const dupPhoneCount = Array.from(phoneGroups.values()).filter((arr) => arr.length > 1).length;
  if (dupPhoneCount > 0) {
    addDetected({
      ruleKey: 'EMPLOYEE_DUPLICATE_IDENTITY:hr',
      alertCode: 'EMPLOYEE_DUPLICATE_IDENTITY',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'emp_dup_identity',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${dupPhoneCount} số điện thoại đang bị dùng trùng cho nhiều nhân viên`,
      message: 'Hai hồ sơ nhân viên ghi cùng 1 số điện thoại dễ gây nhầm khi liên hệ hoặc ký hợp đồng. Bấm để sửa lại cho đúng từng người.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/employees' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J9. CRM debt exceeding credit limit
  const overLimitCrm = (crmRows || []).filter((c) => toVndInt(c.credit_limit) > 0 && toVndInt(c.debt_balance) > toVndInt(c.credit_limit));
  if (overLimitCrm.length > 0) {
    const overAmt = overLimitCrm.reduce((s, c) => s + (toVndInt(c.debt_balance) - toVndInt(c.credit_limit)), 0);
    addDetected({
      ruleKey: 'CRM_DEBT_EXCEEDS_CREDIT_LIMIT:crm',
      alertCode: 'CRM_DEBT_EXCEEDS_CREDIT_LIMIT',
      companyId: '',
      shopId: '',
      moduleKey: 'crm',
      entityType: 'workflow_summary',
      entityId: 'crm_over_credit_limit',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${overLimitCrm.length} khách hàng đang nợ vượt quá hạn mức cho phép`,
      message: `Số tiền vượt hạn mức: ${overAmt.toLocaleString('vi-VN')} đ. Bấm để xem và điều chỉnh hạn mức hoặc nhắc thu nợ.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/crm/customers' },
      expectedAmount: overAmt,
      actualAmount: 0,
      varianceAmount: overAmt,
    });
  }

  // J10. Fixed assets with zero useful life
  const zeroLifeAssets = assetRows.filter((ar) => {
    const p = safeJsonParse(ar.payload_json, {});
    const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
    return cost >= 30000000 && Number(p.usefulLifeMonths ?? p.depreciationMonths ?? 0) <= 0;
  });
  if (zeroLifeAssets.length > 0) {
    addDetected({
      ruleKey: 'ASSET_ZERO_USEFUL_LIFE:assets',
      alertCode: 'ASSET_ZERO_USEFUL_LIFE',
      companyId: '',
      shopId: '',
      moduleKey: 'assets',
      entityType: 'workflow_summary',
      entityId: 'asset_zero_life',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${zeroLifeAssets.length} tài sản từ 30 triệu chưa điền số tháng sử dụng để tính khấu hao`,
      message: 'Bấm để chọn số tháng sử dụng (ví dụ 36 hoặc 60 tháng) để hệ thống tự chia chi phí hàng tháng.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/assets/depreciation' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J11. General Ledger entries with missing or future date
  const badDateGl = glRows.filter((gr) => {
    const p = safeJsonParse(gr.payload_json, {});
    const d = String(p.entryDate || p.date || '').slice(0, 10);
    return !d || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today;
  });
  if (badDateGl.length > 0) {
    addDetected({
      ruleKey: 'GL_FUTURE_OR_MISSING_DATE:ledger',
      alertCode: 'GL_FUTURE_OR_MISSING_DATE',
      companyId: '',
      shopId: '',
      moduleKey: 'ledger',
      entityType: 'workflow_summary',
      entityId: 'gl_bad_date',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${badDateGl.length} dòng ghi sổ kế toán bị thiếu ngày hoặc ghi ngày ở tương lai`,
      message: 'Bấm để sửa lại đúng ngày phát sinh giúp báo cáo lên đúng tháng.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/general/other' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J12. RED ALERT: Active E-Invoices (draft or issued, not yet replaced/cancelled) with Payment Intermediary / E-Wallet Company as Buyer Name (Ví MoMo, ShopeePay, Zion, Dịch vụ Di động Trực tuyến...)
  const intermediaryBuyerEinvs = einvoices.filter((e) => {
    if (['cancelled', 'voided_draft', 'replaced'].includes(e.status)) return false;
    if (replacedParentIds.has(String(e.id || '').trim())) return false;
    const b = safeJsonParse(e.buyer_json, {});
    return detectPaymentIntermediaryBuyer(b?.name || '').isIntermediary;
  });
  if (intermediaryBuyerEinvs.length > 0) {
    const totalAmt = intermediaryBuyerEinvs.reduce((s, e) => s + toVndInt(e.total_amount), 0);
    const sampleProviders = Array.from(
      new Set(
        intermediaryBuyerEinvs.slice(0, 10).map((e) => {
          const b = safeJsonParse(e.buyer_json, {});
          return String(b?.name || '').trim();
        }).filter(Boolean),
      ),
    ).slice(0, 3).join(', ');
    addDetected({
      ruleKey: 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER:einvoices',
      alertCode: 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_intermediary_buyer',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${intermediaryBuyerEinvs.length} hóa đơn ghi nhầm tên ví thanh toán (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: sampleProviders || '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list?status=intermediary_buyer' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // J13. Draft/Failed E-Invoices with custom non-default buyer name (not "Bán cho người tiêu dùng" and no tax code)
  const customBuyerDrafts = einvoices.filter((e) => {
    if (!['draft', 'failed'].includes(e.status)) return false;
    const b = safeJsonParse(e.buyer_json, {});
    const bName = String(b?.name || '').trim();
    if (!bName || detectPaymentIntermediaryBuyer(bName).isIntermediary) return false;
    return isCustomNonDefaultBuyerName(bName) && !String(b?.taxCode || '').trim();
  });
  if (customBuyerDrafts.length > 0) {
    const sampleDraftBuyers = Array.from(
      new Set(
        customBuyerDrafts.slice(0, 10).map((e) => {
          const b = safeJsonParse(e.buyer_json, {});
          return String(b?.name || '').trim();
        }).filter(Boolean),
      ),
    ).slice(0, 3).map((n) => `"${n}"`).join(', ');
    addDetected({
      ruleKey: 'EINVOICE_CUSTOM_BUYER_NO_TAX:einvoices',
      alertCode: 'EINVOICE_CUSTOM_BUYER_NO_TAX',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_custom_buyer_drafts',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${customBuyerDrafts.length} bản nháp hóa đơn ghi tên riêng chưa có MST`,
      message: sampleDraftBuyers || '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list?status=non_default_buyer' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J14. Active Revenue Sources whose default buyer name was changed away from "Bán cho người tiêu dùng"
  const customBuyerShops = activeShopSources.filter((s) => isCustomNonDefaultBuyerName(s.default_buyer_name));
  if (customBuyerShops.length > 0) {
    addDetected({
      ruleKey: 'REVENUE_SOURCE_CUSTOM_BUYER_NAME:einvoices',
      alertCode: 'REVENUE_SOURCE_CUSTOM_BUYER_NAME',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'shop_custom_buyer',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${customBuyerShops.length} Nguồn thu khác tên khách mặc định`,
      message: customBuyerShops.slice(0, 3).map((s) => `${s.name || s.code}: "${s.default_buyer_name}"`).join(', '),
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J15. RED ALERT: Sales Documents (Đơn bán hàng / Chứng từ bán hàng) with Payment Intermediary / E-Wallet as Customer Name
  const intermediarySalesDocs = docs.filter((d) => {
    if (!['sale', 'invoice'].includes(d.document_type) || d.status === 'Đã hủy') return false;
    return detectPaymentIntermediaryBuyer(d.partner_name || '').isIntermediary;
  });
  if (intermediarySalesDocs.length > 0) {
    const totalAmt = intermediarySalesDocs.reduce((s, d) => s + toVndInt(d.amount), 0);
    const sampleNames = Array.from(new Set(intermediarySalesDocs.slice(0, 12).map((d) => String(d.partner_name || '').trim()).filter(Boolean))).slice(0, 3).join(', ');
    addDetected({
      ruleKey: 'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER:sales',
      alertCode: 'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER',
      companyId: '',
      shopId: '',
      moduleKey: 'sales',
      entityType: 'workflow_summary',
      entityId: 'sales_intermediary_buyer',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${intermediarySalesDocs.length} đơn bán ghi nhầm tên ví thanh toán (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: sampleNames || '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // J16. RED ALERT: Cash Receipts (Phiếu thu doanh thu) with Payment Intermediary / E-Wallet as Counterparty/Buyer
  const intermediaryCashReceipts = cashRows.filter((c) => {
    if (c.status === 'Đã hủy' || c.transaction_type !== 'Thu') return false;
    if (isNonSalesOrInternalCash(c, internalTransferIndex)) return false;
    return detectPaymentIntermediaryBuyer(c.counterparty || '').isIntermediary;
  });
  if (intermediaryCashReceipts.length > 0) {
    const totalAmt = intermediaryCashReceipts.reduce((s, c) => s + toVndInt(c.amount), 0);
    const sampleNames = Array.from(new Set(intermediaryCashReceipts.slice(0, 12).map((c) => String(c.counterparty || '').trim()).filter(Boolean))).slice(0, 3).join(', ');
    addDetected({
      ruleKey: 'CASH_PAYMENT_INTERMEDIARY_BUYER:cash',
      alertCode: 'CASH_PAYMENT_INTERMEDIARY_BUYER',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_intermediary_buyer',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${intermediaryCashReceipts.length} phiếu thu ghi nhầm tên ví thanh toán (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: sampleNames || '',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/transactions' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // J17. RED ALERT: Cross-Document Customer / Buyer Name Mismatch between Sales Orders <-> E-Invoices <-> Cash Receipts
  const docByIdMap = new Map(docs.filter((d) => d.status !== 'Đã hủy').map((d) => [d.id, d]));
  const einvByIdMap = new Map(einvoices.filter((e) => !['cancelled', 'voided_draft', 'replaced'].includes(e.status) && !replacedParentIds.has(String(e.id || '').trim())).map((e) => [e.id, e]));
  const crossBuyerMismatchKeys = new Set();
  const crossBuyerMismatchSamples = [];
  for (const l of allLinks) {
    const pairTypes = `${l.source_type}->${l.target_type}`;
    if (pairTypes === 'finance_document->tax_hub_einvoice' || pairTypes === 'tax_hub_einvoice->finance_document') {
      const fd = docByIdMap.get(l.source_type === 'finance_document' ? l.source_id : l.target_id);
      const ei = einvByIdMap.get(l.source_type === 'tax_hub_einvoice' ? l.source_id : l.target_id);
      if (!fd || !ei || !['sale', 'invoice'].includes(fd.document_type)) continue;
      const buyer = safeJsonParse(ei.buyer_json, {});
      const eiBuyer = String(buyer?.name || '').trim();
      const fdBuyer = String(fd.partner_name || '').trim();
      if (eiBuyer && fdBuyer && !areBuyerNamesEquivalent(fdBuyer, eiBuyer)) {
        const k = `${fd.id}:${ei.id}`;
        if (!crossBuyerMismatchKeys.has(k)) {
          crossBuyerMismatchKeys.add(k);
          crossBuyerMismatchSamples.push(`Đơn bán ghi "${fdBuyer}" nhưng Hóa đơn ghi "${eiBuyer}"`);
        }
      }
    } else if (pairTypes === 'finance_document->cash_transaction' || pairTypes === 'cash_transaction->finance_document') {
      const fd = docByIdMap.get(l.source_type === 'finance_document' ? l.source_id : l.target_id);
      const cr = cashById.get(l.source_type === 'cash_transaction' ? l.source_id : l.target_id);
      if (!fd || !cr || cr.status === 'Đã hủy' || !['sale', 'invoice'].includes(fd.document_type) || cr.transaction_type !== 'Thu') continue;
      const crBuyer = String(cr.counterparty || '').trim();
      const fdBuyer = String(fd.partner_name || '').trim();
      if (crBuyer && fdBuyer && !areBuyerNamesEquivalent(fdBuyer, crBuyer)) {
        const k = `${fd.id}:${cr.id}`;
        if (!crossBuyerMismatchKeys.has(k)) {
          crossBuyerMismatchKeys.add(k);
          crossBuyerMismatchSamples.push(`Đơn bán ghi "${fdBuyer}" nhưng Phiếu thu ghi "${crBuyer}"`);
        }
      }
    }
  }
  if (crossBuyerMismatchKeys.size > 0) {
    const uniqueSamples = Array.from(new Set(crossBuyerMismatchSamples)).slice(0, 2).join('; ');
    addDetected({
      ruleKey: 'CROSS_DOC_BUYER_MISMATCH:sales',
      alertCode: 'CROSS_DOC_BUYER_MISMATCH',
      companyId: '',
      shopId: '',
      moduleKey: 'sales',
      entityType: 'workflow_summary',
      entityId: 'cross_doc_buyer_mismatch',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${crossBuyerMismatchKeys.size} giao dịch khác tên khách giữa Đơn bán, Hóa đơn và Phiếu thu`,
      message: uniqueSamples,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J18. CRM Customers mistakenly saved as Payment Intermediary / E-Wallet Company
  const intermediaryCrmCustomers = (crmRows || []).filter((c) => {
    const ct = String(c.contact_type || '').toLowerCase();
    if (ct !== 'customer' && ct !== 'khach hang' && ct !== '') return false;
    return detectPaymentIntermediaryBuyer(c.name || '').isIntermediary;
  });
  if (intermediaryCrmCustomers.length > 0) {
    addDetected({
      ruleKey: 'CRM_INTERMEDIARY_AS_CUSTOMER:crm',
      alertCode: 'CRM_INTERMEDIARY_AS_CUSTOMER',
      companyId: '',
      shopId: '',
      moduleKey: 'crm',
      entityType: 'workflow_summary',
      entityId: 'crm_intermediary_customers',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${intermediaryCrmCustomers.length} ví thanh toán đang lưu nhầm vào Khách hàng`,
      message: intermediaryCrmCustomers.slice(0, 3).map((c) => c.name).join(', '),
      actionType: 'open_module',
      actionPayload: { route: '/admin/crm/customers' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J19. Wrong-transfer receipts awaiting verified outbound bank refund statement/webhook
  const pendingWrongRefunds = (wrongTransferRefundRows || [])
    .map((r) => ({ key: r.record_key, ...safeJsonParse(r.payload_json, {}) }))
    .filter((p) => p && p.status === 'awaiting_bank_out');
  if (pendingWrongRefunds.length > 0) {
    const totalAmt = pendingWrongRefunds.reduce((s, p) => s + toVndInt(p.expectedAmount), 0);
    const samples = pendingWrongRefunds.slice(0, 2).map((p) => {
      const ref = String(p.sourceReferenceCode || p.key || '').trim();
      const amt = toVndInt(p.expectedAmount).toLocaleString('vi-VN');
      return `${ref} - ${amt} đ`;
    }).join('; ');
    const moreText = pendingWrongRefunds.length > 2 ? ` và ${pendingWrongRefunds.length - 2} khoản khác` : '';
    addDetected({
      ruleKey: 'WRONG_TRANSFER_REFUND_PENDING:bank',
      alertCode: 'WRONG_TRANSFER_REFUND_PENDING',
      companyId: '',
      shopId: '',
      moduleKey: 'bank',
      entityType: 'workflow_summary',
      entityId: 'wrong_transfer_refund_pending',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${pendingWrongRefunds.length} khoản chuyển nhầm chờ chuyển trả (${totalAmt.toLocaleString('vi-VN')} đ)`,
      message: `${samples}${moreText} - Chờ webhook hoặc sao kê tiền ra khớp tự động`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/transactions' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // J20. Outbound bank statement/webhook rows not yet posted to Sổ Thu chi
  const unpostedBankOuts = bankRows.filter((b) => (
    String(b.transfer_type || '').toLowerCase() === 'out'
    && String(b.reconcile_status || '').toLowerCase() !== 'ignored'
    && !cashByBankTxId.has(b.id)
  ));
  const totalUnpostedOutAmt = unpostedBankOuts.reduce((s, b) => s + toVndInt(b.amount), 0);
  if (unpostedBankOuts.length > 0) {
    const sampleOuts = unpostedBankOuts.slice(0, 2).map((b) => {
      const ref = String(b.reference_code || b.provider_tx_id || '').trim();
      const memo = summarizeNoteForUser(b.content);
      return `${ref || formatDateVn(b.transaction_date)} - ${toVndInt(b.amount).toLocaleString('vi-VN')} đ${memo ? ` - ${memo}` : ''}`;
    }).join('; ');
    const moreOut = unpostedBankOuts.length > 2 ? ` và ${unpostedBankOuts.length - 2} khoản khác` : '';
    addDetected({
      ruleKey: 'BANK_OUT_WITHOUT_CASH_VOUCHER:bank',
      alertCode: 'BANK_OUT_WITHOUT_CASH_VOUCHER',
      companyId: '',
      shopId: '',
      moduleKey: 'bank',
      entityType: 'workflow_summary',
      entityId: 'bank_out_unposted',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${unpostedBankOuts.length} khoản tiền ra ngân hàng chưa ghi sổ chi (${totalUnpostedOutAmt.toLocaleString('vi-VN')} đ)`,
      message: `${sampleOuts}${moreOut}. Đang làm lệch Sổ Cái TK 112 đúng ${totalUnpostedOutAmt.toLocaleString('vi-VN')} đ; ghi sổ chi xong TK 112 sẽ tự khớp.`,
      actionType: 'open_native_dialog',
      actionPayload: { route: '/admin/finance/cash/transactions?openBankSync=1&transferType=out' },
      expectedAmount: totalUnpostedOutAmt,
      actualAmount: 0,
      varianceAmount: totalUnpostedOutAmt,
    });
  }

  // J21. Strict accounting compiler-style invariants (zero silent drift between GL, bank, intermediary, tax, docs, and assets)
  const invariantReport = evaluateAccountingInvariants({
    bankAccounts: bankAccountRows,
    bankRows,
    cashRows,
    einvoices,
    inputEinvs,
    docs,
    allLinks,
    glRows,
    assetRows,
    taxObligationRows,
    internalTransferRows,
    docMetaRows,
    shopRows: shopSourcesRows,
    evidenceRows: evidenceAttachmentRows,
  });
  const duplicateInvariantCodes = new Set(['BANK_OUT_WITHOUT_CASH_VOUCHER', 'CASH_OUT_HAS_SHOP_SOURCE']);
  // Count-based invariants must NEVER display their item count (e.g. 1) as VND money ("1 đ").
  const countBasedInvariantCodes = new Set([
    'DUPLICATE_SHOP_SOURCE_NAME',
    'DUPLICATE_EVIDENCE_FILE',
    'CANCELLED_DOC_DIRTY_LINKS',
    'NON_DEDUCTIBLE_PURCHASE_HAS_VAT',
    'INTERMEDIARY_ACCOUNT_WRONG_LEDGER',
    'EINV_VAT_MATH_OR_DUPLICATE',
  ]);
  for (const diag of invariantReport.diagnostics) {
    if (duplicateInvariantCodes.has(diag.code)) continue;
    const isCountBased = countBasedInvariantCodes.has(diag.code);
    const isBankOutRootCause = diag.code === 'GL_SUBLEDGER_BANK_MISMATCH'
      && unpostedBankOuts.length > 0
      && Math.abs(diag.delta) === totalUnpostedOutAmt;
    // Blueprint V2 p.2 & p.27: one root cause produces one alert card (never duplicate BANK_OUT + GL_112 for the exact same unposted amount).
    if (isBankOutRootCause) continue;
    addDetected({
      ruleKey: `${diag.code}:integrity`,
      alertCode: diag.code,
      companyId: '',
      shopId: '',
      moduleKey: diag.code.startsWith('TAX_') ? 'tax' : diag.code.startsWith('ASSET_') ? 'assets' : diag.code.startsWith('EINV_') ? 'einvoices' : diag.code.startsWith('CANCELLED_DOC_') ? 'sales' : diag.code.startsWith('INTERMEDIARY_') ? 'bank' : 'ledger',
      entityType: 'workflow_summary',
      entityId: diag.code.toLowerCase(),
      severity: diag.severity === 'error' ? 'error' : 'warning',
      surfaceLevel: 'banner',
      title: diag.title,
      message: isBankOutRootCause
        ? `${diag.message} Nguyên nhân: trùng khớp ${unpostedBankOuts.length} khoản tiền ra ngân hàng chưa ghi sổ chi (${totalUnpostedOutAmt.toLocaleString('vi-VN')} đ).`
        : diag.message,
      actionType: isBankOutRootCause ? 'open_native_dialog' : 'open_module',
      actionPayload: {
        route: isBankOutRootCause
          ? '/admin/finance/cash/transactions?openBankSync=1&transferType=out'
          : (diag.route === '/admin/finance/accounting/ledger' ? '/admin/finance/general/ledger?tab=compiler' : diag.route),
      },
      expectedAmount: isCountBased ? 0 : diag.expected,
      actualAmount: isCountBased ? 0 : diag.actual,
      varianceAmount: isCountBased ? 0 : Math.abs(diag.delta),
    });
  }

  // Prune stale notifications in notifications table for deleted, terminated, or expired/missing contracts and deleted entities
  try {
    const activeContractCodes = new Set(
      contracts
        .filter((c) => {
          const st = String(c.status || '').toLowerCase();
          return !st.includes('hủy') && !st.includes('thanh lý') && !st.includes('chấm dứt');
        })
        .map((c) => String(c.code || '').trim().toUpperCase())
        .filter(Boolean),
    );
    const contractNotifs = await dbConn.prepare("SELECT id, message FROM notifications WHERE link = '/admin/hr/contracts'").all().catch(() => []);
    for (const nf of contractNotifs) {
      const msgText = String(nf.message || '');
      const codeMatch = /(?:hợp đồng\s+|[(])([A-Z]{2,}[A-Z0-9/_-]*\d+[A-Z0-9/_-]*)/i.exec(msgText);
      const tokenCodes = msgText.match(/\b(?:HDLD|HDDV|HDCV|HDCP|HD|NDA)[-_A-Z0-9/]+\b/gi) || [];
      const extractedCodes = [...new Set([codeMatch?.[1], ...tokenCodes].filter(Boolean).map((s) => s.toUpperCase()))];
      if (contracts.length === 0 || (extractedCodes.length > 0 && extractedCodes.every((c) => !activeContractCodes.has(c)))) {
        await dbConn.prepare('DELETE FROM notifications WHERE id = ?').run(nf.id).catch(() => {});
      }
    }
  } catch {
    // Non-fatal cleanup
  }

  // Persist changes in a transaction: upsert active detections & auto-close cleared alerts
  const existingByRuleKey = new Map(existingAlerts.map((a) => [a.rule_key, a]));
  let openedCount = 0;
  let updatedCount = 0;
  let autoClosedCount = 0;
  let exceptedCount = 0;

  await dbConn.transaction(async () => {
    for (const [ruleKey, desc] of detectedAlerts.entries()) {
      const existing = existingByRuleKey.get(ruleKey);
      const activeEx = activeExceptionByRuleKey.get(ruleKey);
      const nextStatus = activeEx ? 'excepted' : 'open';
      if (activeEx) exceptedCount += 1;

      if (!existing) {
        const id = randomUUID();
        await dbConn.prepare(`
          INSERT INTO contextual_alerts (
            id, alert_code, rule_key, company_id, shop_id, module_key, entity_type, entity_id,
            severity, surface_level, title, message, action_type, action_payload_json,
            expected_amount, actual_amount, variance_amount, status, exception_id,
            resolved_by, resolved_at, resolve_note, detected_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', ?, ?)
        `).run(
          id,
          desc.alertCode,
          ruleKey,
          desc.companyId,
          desc.shopId,
          desc.moduleKey,
          desc.entityType,
          desc.entityId,
          desc.severity,
          desc.surfaceLevel,
          desc.title,
          desc.message,
          desc.actionType,
          JSON.stringify(desc.actionPayload || {}),
          desc.expectedAmount,
          desc.actualAmount,
          desc.varianceAmount,
          nextStatus,
          activeEx?.id || '',
          now,
          now,
        );
        openedCount += 1;
      } else {
        // Respect manually dismissed ONLY if condition didn't worsen AND variance didn't jump; re-open expired exceptions!
        let preservedStatus = nextStatus;
        if (!activeEx && existing.status === 'dismissed') {
          preservedStatus = 'dismissed';
        }
        await dbConn.prepare(`
          UPDATE contextual_alerts
          SET company_id = ?, shop_id = ?, severity = ?, title = ?, message = ?,
              action_type = ?, action_payload_json = ?, expected_amount = ?, actual_amount = ?, variance_amount = ?,
              status = ?, exception_id = ?,
              resolved_by = CASE WHEN ? = 'open' THEN '' ELSE resolved_by END,
              resolved_at = CASE WHEN ? = 'open' THEN '' ELSE resolved_at END,
              resolve_note = CASE WHEN ? = 'open' THEN '' ELSE resolve_note END,
              updated_at = ?
          WHERE id = ?
        `).run(
          desc.companyId,
          desc.shopId,
          desc.severity,
          desc.title,
          desc.message,
          desc.actionType,
          JSON.stringify(desc.actionPayload || {}),
          desc.expectedAmount,
          desc.actualAmount,
          desc.varianceAmount,
          preservedStatus,
          activeEx?.id || '',
          preservedStatus,
          preservedStatus,
          preservedStatus,
          now,
          existing.id,
        );
        updatedCount += 1;
      }
    }

    for (const existing of existingAlerts) {
      if (companyId && existing.company_id && existing.company_id !== companyId) continue;
      if (shopId && existing.shop_id && existing.shop_id !== shopId) continue;
      if (!detectedAlerts.has(existing.rule_key) && ['open', 'excepted'].includes(existing.status)) {
        await dbConn.prepare(`
          UPDATE contextual_alerts
          SET status = 'auto_closed', resolved_by = 'system', resolved_at = ?, resolve_note = 'Điều kiện cảnh báo đã được xử lý sạch', updated_at = ?
          WHERE id = ?
        `).run(now, now, existing.id);
        autoClosedCount += 1;
      }
    }
  });

  if (openedCount > 0 || autoClosedCount > 0) {
    await emitDomainEvent(dbConn, {
      eventType: 'alerts.evaluated',
      entityType: 'contextual_alert',
      entityId: 'batch',
      companyId,
      shopId,
      affectedModules: ['alerts', 'einvoices', 'cash', 'bank', 'receivables', 'payables', 'overviews'],
      payload: { trigger, openedCount, updatedCount, autoClosedCount },
    }).catch(() => {});
  }

  return {
    evaluatedAt: now,
    trigger,
    totalActiveDetected: detectedAlerts.size,
    openedCount,
    updatedCount,
    autoClosedCount,
    exceptedCount,
  };
}

export async function listContextualAlerts(dbConn = db, {
  companyId = '',
  shopId = '',
  moduleKey = '',
  severity = '',
  status = 'open',
  entityType = '',
  entityId = '',
  search = '',
  allowedModules = null,
  allowedShopIds = null,
  limit = 200,
} = {}) {
  const rows = await dbConn.prepare('SELECT * FROM contextual_alerts ORDER BY updated_at DESC').all();
  const sLower = String(search || '').trim().toLowerCase();
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200));

  const scoped = [];
  for (const row of rows) {
    const a = normalizeAlertRow(row);
    if (companyId && a.companyId && a.companyId !== companyId) continue;
    if (shopId && a.shopId && a.shopId !== shopId) continue;
    // Only admins see all contracts. Delegated readers see only their own records in /contracts.
    if (allowedModules instanceof Set && (a.alertCode === 'DOCUMENT_PENDING_REVIEW' || !allowedModules.has(a.moduleKey))) continue;
    if (allowedShopIds instanceof Set && a.shopId && !allowedShopIds.has(a.shopId)) continue;
    scoped.push(a);
  }

  const summary = {
    totalOpen: 0,
    blockerCount: 0,
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    exceptedCount: 0,
    autoClosedCount: 0,
    byModule: {},
  };
  for (const a of scoped) {
    if (a.status === 'open') {
      summary.totalOpen += 1;
      if (a.severity === 'blocker') summary.blockerCount += 1;
      else if (a.severity === 'error') summary.errorCount += 1;
      else if (a.severity === 'warning') summary.warningCount += 1;
      else summary.infoCount += 1;
      summary.byModule[a.moduleKey] = (summary.byModule[a.moduleKey] || 0) + 1;
    } else if (a.status === 'excepted') {
      summary.exceptedCount += 1;
    } else if (a.status === 'auto_closed') {
      summary.autoClosedCount += 1;
    }
  }

  const filtered = scoped.filter((a) => {
    if (status && status !== 'all') {
      if (status === 'open_or_excepted') {
        if (!['open', 'excepted'].includes(a.status)) return false;
      } else if (a.status !== status) {
        return false;
      }
    }
    if (moduleKey && moduleKey !== 'all' && a.moduleKey !== moduleKey) return false;
    if (severity && severity !== 'all' && a.severity !== severity) return false;
    if (entityType && a.entityType !== entityType) return false;
    if (entityId && a.entityId !== entityId) return false;
    if (sLower) {
      const hay = `${a.alertCode} ${a.title} ${a.message} ${a.entityId} ${a.moduleKey}`.toLowerCase();
      if (!hay.includes(sLower)) return false;
    }
    return true;
  });

  const severityWeight = { blocker: 0, error: 1, warning: 2, info: 3 };
  filtered.sort((a, b) => (severityWeight[a.severity] ?? 9) - (severityWeight[b.severity] ?? 9) || b.updatedAt.localeCompare(a.updatedAt));

  return {
    alerts: filtered.slice(0, safeLimit),
    totalMatched: filtered.length,
    summary,
  };
}

export async function grantAlertException(dbConn = db, {
  alertId,
  reason,
  expiresAt,
  actorId = 'system',
} = {}) {
  const cleanId = String(alertId || '').trim();
  const cleanReason = String(reason || '').trim();
  const cleanExpires = String(expiresAt || '').trim();
  if (!cleanId) throw createLinkError(400, 'Thieu alertId');
  if (cleanReason.length < 5) throw createLinkError(400, 'Ly do ngoai le bat buoc toi thieu 5 ky tu', 'EXCEPTION_REASON_REQUIRED');
  if (!/^\d{4}-\d{2}-\d{2}/.test(cleanExpires)) {
    throw createLinkError(400, 'Thoi han ngoai le (expiresAt) phai theo dinh dang YYYY-MM-DD hoac ISO', 'INVALID_EXPIRY_DATE');
  }
  const now = new Date().toISOString();
  const today = todayIsoVn();
  if (cleanExpires.length <= 10 ? cleanExpires < today : cleanExpires <= now) {
    throw createLinkError(400, 'Thoi han ngoai le phai lon hon thoi diem hien tai', 'PAST_EXPIRY_DATE');
  }

  return dbConn.transaction(async () => {
    const alert = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ? LIMIT 1').get(cleanId);
    if (!alert) throw createLinkError(404, 'Không tìm thấy cảnh báo cần cấp ngoại lệ');
    if (alert.severity === 'blocker' || NON_EXEMPTABLE_ALERT_CODES.has(String(alert.alert_code || ''))) {
      throw createLinkError(
        409,
        `Không được phép miễn trừ ngoại lệ đối với lỗi kiểm soát cứng (${alert.alert_code || alert.severity}): mất cân đối, ghi lặp, vượt tiền, sai quyền hoặc kỳ khóa.`,
        'EXCEPTION_FORBIDDEN_FOR_HARD_ERROR',
      );
    }

    const exId = randomUUID();
    await dbConn.prepare(`
      INSERT INTO alert_exceptions (
        id, alert_id, rule_key, alert_code, company_id, shop_id, entity_type, entity_id,
        reason, approved_by, expires_at, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(
      exId,
      alert.id,
      alert.rule_key,
      alert.alert_code,
      alert.company_id || '',
      alert.shop_id || '',
      alert.entity_type,
      alert.entity_id,
      cleanReason,
      String(actorId || 'system'),
      cleanExpires,
      now,
    );

    await dbConn.prepare(`
      UPDATE contextual_alerts
      SET status = 'excepted', exception_id = ?, resolved_by = ?, resolved_at = ?, resolve_note = ?, updated_at = ?
      WHERE id = ?
    `).run(exId, String(actorId || 'system'), now, cleanReason, now, alert.id);

    const safeActor = actorId && actorId !== 'system' ? String(actorId) : null;
    await dbConn.prepare(
      'INSERT INTO audit_events (id, actor_id, action, resource_scope, resource_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      randomUUID(),
      safeActor,
      'contextual_alert.exception_granted',
      'contextual_alerts',
      alert.id,
      JSON.stringify({ exceptionId: exId, ruleKey: alert.rule_key, expiresAt: cleanExpires, reason: cleanReason }),
      now,
    );

    const updatedAlert = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ?').get(alert.id);
    const savedEx = await dbConn.prepare('SELECT * FROM alert_exceptions WHERE id = ?').get(exId);

    await emitDomainEvent(dbConn, {
      eventType: 'alert.exception_granted',
      entityType: alert.entity_type,
      entityId: alert.entity_id,
      companyId: alert.company_id || '',
      shopId: alert.shop_id || '',
      affectedModules: ['alerts', alert.module_key, 'overviews'],
      payload: { alertId: alert.id, exceptionId: exId, expiresAt: cleanExpires },
      actorId,
    });

    return { alert: normalizeAlertRow(updatedAlert), exception: normalizeExceptionRow(savedEx) };
  });
}

export async function resolveOrDismissAlert(dbConn = db, {
  alertId,
  mode = 'resolved',
  note = '',
  actorId = 'system',
} = {}) {
  const cleanId = String(alertId || '').trim();
  if (!cleanId) throw createLinkError(400, 'Thieu alertId');
  const nextStatus = mode === 'dismissed' ? 'dismissed' : 'resolved';
  const now = new Date().toISOString();
  const alert = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ? LIMIT 1').get(cleanId);
  if (!alert) throw createLinkError(404, 'Khong tim thay canh bao');

  await dbConn.prepare(`
    UPDATE contextual_alerts
    SET status = ?, resolved_by = ?, resolved_at = ?, resolve_note = ?, updated_at = ?
    WHERE id = ?
  `).run(nextStatus, String(actorId || 'system'), now, String(note || ''), now, cleanId);

  const safeActor = actorId && actorId !== 'system' ? String(actorId) : null;
  await dbConn.prepare(
    'INSERT INTO audit_events (id, actor_id, action, resource_scope, resource_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    randomUUID(),
    safeActor,
    `contextual_alert.${nextStatus}`,
    'contextual_alerts',
    cleanId,
    JSON.stringify({ ruleKey: alert.rule_key, note }),
    now,
  );

  const updated = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ?').get(cleanId);
  await emitDomainEvent(dbConn, {
    eventType: `alert.${nextStatus}`,
    entityType: alert.entity_type,
    entityId: alert.entity_id,
    companyId: alert.company_id || '',
    shopId: alert.shop_id || '',
    affectedModules: ['alerts', alert.module_key, 'overviews'],
    payload: { alertId: cleanId, status: nextStatus },
    actorId,
  }).catch(() => {});

  return { alert: normalizeAlertRow(updated) };
}
