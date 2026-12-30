import { resolveNonCashThreshold } from './taxPolicyEngine.mjs';
import { calculateContractorTax, CONTRACTOR_BUSINESS_TYPES } from './contractorTaxRules.mjs';
import { replacedInvoiceIds, pendingReplacements } from './invoiceLifecycle.mjs';
import { randomUUID } from 'node:crypto';
import db from './db.mjs';
import { postBankTransactionToCashLedger } from './taxHub.mjs';
import { isEncrypted, tryDecryptSecret } from './crypto.mjs';
import {
  createLinkError,
  indexBankCashVouchers,
  loadBankCashVouchers,
  emitDomainEvent,
  safeJsonParse,
  toVndInt,
} from './documentLinksEngine.mjs';
import {
  buildInternalTransferIndex,
  cashVatRisk,
  needsPurchaseEvidence,
  isForeignContractorOutflow,
  isForeignOutflowCoveredByFct,
  evaluateContextualAlerts,
  findBankCashVouchersMissingStatement,
  invoiceAmountMismatch,
  isNonSalesOrInternalBank,
  isNonSalesOrInternalCash,
  listContextualAlerts,
  resolveOrDismissAlert,
} from './contextualAlertsEngine.mjs';
import {
  DEFAULT_CONSUMER_BUYER_NAME,
  areBuyerNamesEquivalent,
  detectPaymentIntermediaryBuyer,
  isCustomNonDefaultBuyerName,
} from './invoiceComplianceRules.mjs';
import {
  enrichPrefillResponse,
  sanitizeIntermediaryBuyerForPrefill,
  verifyAndBindEvidence,
} from './alertComplianceGuide.mjs';
import { extractShopPaymentCodeMatch, resolveBestShopProductForShopTx } from './shopSourcesEngine.mjs';
import { WRONG_TRANSFER_REFUND_SCOPE, createOrUpdatePendingWrongTransferRefund, extractCounterpartyFromBankRaw } from './wrongTransferRefunds.mjs';
import { evaluatePerSellerDayNonCashThreshold } from './accountingInvariants.mjs';

export const INFLOW_CLASSIFICATION_OPTIONS = Object.freeze([
  { value: 'sale', label: 'Doanh thu bán hàng', category: 'Thu tiền bán hàng', creditAccount: '' },
  { value: 'wrong_transfer', label: 'Chuyển nhầm', category: 'Thu chuyển nhầm chờ hoàn trả', creditAccount: '3388' },
  { value: 'collection_on_behalf', label: 'Thu hộ / Tiền giữ hộ', category: 'Thu hộ / Tiền giữ hộ', creditAccount: '3388' },
  { value: 'customer_deposit', label: 'Nhận đặt cọc / Ký quỹ', category: 'Nhận đặt cọc / Ký quỹ', creditAccount: '344' },
  { value: 'capital_contribution', label: 'Vốn góp của chủ sở hữu', category: 'Nhận vốn góp của chủ sở hữu', creditAccount: '41111' },
  { value: 'refund_or_advance_return', label: 'Hoàn tiền / Hoàn ứng', category: 'Hoàn tiền / Hoàn ứng', creditAccount: '1388' },
  { value: 'debt_collection', label: 'Thu công nợ cũ / Trả trước', category: 'Thu công nợ khách hàng', creditAccount: '131' },
  { value: 'loan_received', label: 'Nhận tiền vay / Mượn', category: 'Nhận tiền vay', creditAccount: '341' },
  { value: 'bank_interest', label: 'Lãi tiền gửi ngân hàng', category: 'Thu lãi tiền gửi ngân hàng', creditAccount: '515' },
  { value: 'internal_transfer', label: 'Chuyển tiền nội bộ / Rút ví', category: 'Chuyển tiền nội bộ', creditAccount: '112' },
  { value: 'other_income', label: 'Thu nhập khác', category: 'Thu nhập khác', creditAccount: '711' },
  { value: 'unidentified_pending', label: 'Chưa rõ', category: 'Tiền chưa rõ nội dung chờ đối chiếu', creditAccount: '3388' },
]);

export const OUTFLOW_CLASSIFICATION_OPTIONS = Object.freeze([
  { value: 'purchase_invoice', label: 'Mua hàng / dịch vụ có hóa đơn', category: 'Chi mua hàng hóa, dịch vụ', debitAccount: '' },
  { value: 'wrong_transfer_refund', label: 'Hoàn trả tiền chuyển nhầm', category: 'Chi hoàn trả tiền chuyển nhầm', debitAccount: '3388' },
  { value: 'customer_refund', label: 'Hoàn tiền cho khách hàng', category: 'Chi hoàn tiền khách hàng', debitAccount: '3388' },
  { value: 'deposit_escrow', label: 'Đặt cọc / Ký quỹ', category: 'Chi đặt cọc / Ký quỹ', debitAccount: '244' },
  { value: 'employee_advance', label: 'Tạm ứng nhân viên', category: 'Chi tạm ứng nhân viên', debitAccount: '141' },
  { value: 'internal_transfer', label: 'Chuyển tiền nội bộ / Nộp quỹ', category: 'Chuyển tiền nội bộ', debitAccount: '112' },
  { value: 'loan_or_interest_repayment', label: 'Trả nợ vay / Trả lãi vay', category: 'Chi trả nợ vay / Lãi vay', debitAccount: '341' },
  { value: 'payroll_tax_insurance', label: 'Chi lương / BHXH / Nộp thuế', category: 'Chi lương, bảo hiểm, thuế', debitAccount: '334' },
  { value: 'bank_or_platform_fee', label: 'Phí ngân hàng / Phí sàn / Giao dịch', category: 'Phí ngân hàng và phí giao dịch', debitAccount: '642' },
  { value: 'no_invoice_b4_non_deductible', label: 'Mua thực tế không HĐĐT, không CCCD - loại trừ TNDN B4', category: 'Chi mua thực tế không có hóa đơn (loại trừ TNDN B4)', debitAccount: '' },
  { value: 'non_deductible_expense', label: 'Chi không phục vụ SXKD', category: 'Chi không được trừ thuế TNDN', debitAccount: '811' },
]);

const INFLOW_CLASS_MAP = new Map(INFLOW_CLASSIFICATION_OPTIONS.map((o) => [o.value, o]));
const OUTFLOW_CLASS_MAP = new Map(OUTFLOW_CLASSIFICATION_OPTIONS.map((o) => [o.value, o]));

const FOREIGN_COUNTRY_OPTIONS = Object.freeze([
  { value: 'US', label: 'Mỹ (US)' },
  { value: 'SG', label: 'Singapore (SG)' },
  { value: 'IE', label: 'Ireland (IE)' },
  { value: 'DE', label: 'Đức (DE)' },
  { value: 'JP', label: 'Nhật Bản (JP)' },
  { value: 'KR', label: 'Hàn Quốc (KR)' },
  { value: 'CN', label: 'Trung Quốc (CN)' },
  { value: 'HK', label: 'Hồng Kông (HK)' },
  { value: 'GB', label: 'Anh (GB)' },
  { value: 'NL', label: 'Hà Lan (NL)' },
  { value: 'AU', label: 'Úc (AU)' },
  { value: 'FR', label: 'Pháp (FR)' },
  { value: 'TW', label: 'Đài Loan (TW)' },
  { value: 'TH', label: 'Thái Lan (TH)' },
  { value: 'MY', label: 'Malaysia (MY)' },
  { value: 'OTHER', label: 'Quốc gia khác' },
]);

const ORG_UNIT_TYPE_OPTIONS = Object.freeze([
  { value: 'Phòng ban', label: 'Phòng ban' },
  { value: 'Bộ phận', label: 'Bộ phận' },
  { value: 'Chi nhánh', label: 'Chi nhánh' },
  { value: 'Khối', label: 'Khối' },
  { value: 'Nhóm', label: 'Nhóm' },
  { value: 'Ban điều hành', label: 'Ban điều hành' },
]);

function buildMonthOptions(anchorIso = '') {
  const base = /^\d{4}-\d{2}/.test(String(anchorIso || '')) ? String(anchorIso).slice(0, 7) : todayIsoVn().slice(0, 7);
  const [y0, m0] = base.split('-').map(Number);
  const out = [];
  for (let offset = -6; offset <= 3; offset += 1) {
    const d = new Date(Date.UTC(y0, (m0 - 1) + offset, 1));
    const yy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    out.push({ value: `${yy}-${mm}`, label: `Tháng ${mm}/${yy}` });
  }
  return out;
}

async function syncCashReclassificationAndGl(dbConn, {
  cashRow,
  category,
  nextDebit = '',
  nextCredit = '',
  clearShop = true,
  noteAppend = '',
  citNonDeductible = null,
  taxAdjustmentTag = '',
  purchasePurpose = '',
  now,
}) {
  let nextJournalJson = cashRow.journal_lines_json || '[]';
  const lines = safeJsonParse(cashRow.journal_lines_json, []);
  if (Array.isArray(lines) && lines.length > 0) {
    const mapped = lines.map((ln) => {
      const copy = { ...ln };
      if (nextDebit && copy.debitAccount) copy.debitAccount = nextDebit;
      if (nextCredit && copy.creditAccount) copy.creditAccount = nextCredit;
      return copy;
    });
    nextJournalJson = JSON.stringify(mapped);
  } else {
    const cashAcc = cashRow.source === 'petty' ? '111' : '112';
    const dAcc = cashRow.transaction_type === 'Thu' ? cashAcc : (nextDebit || '642');
    const cAcc = cashRow.transaction_type === 'Thu' ? (nextCredit || '3388') : cashAcc;
    nextJournalJson = JSON.stringify([{ debitAccount: dAcc, creditAccount: cAcc, amount: toVndInt(cashRow.amount), description: category }]);
  }
  const baseNote = String(cashRow.note || '').trim();
  const nextNote = noteAppend && !baseNote.includes(noteAppend)
    ? `${baseNote ? `${baseNote} - ` : ''}${noteAppend}`
    : baseNote;
  await dbConn.prepare(`
    UPDATE finance_cash_transactions
    SET category = ?,
        shop_id = ${clearShop ? "''" : 'shop_id'},
        allocations_json = ${clearShop ? "'[]'" : 'allocations_json'},
        journal_lines_json = ?,
        purchase_purpose = COALESCE(NULLIF(?, ''), purchase_purpose),
        note = ?,
        updated_at = ?
    WHERE id = ?
  `).run(category, nextJournalJson, purchasePurpose || '', nextNote, now, cashRow.id);

  if (cashRow.status === 'Đã hoàn thành') {
    const glRows = await dbConn.prepare("SELECT id, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key LIKE ?")
      .all(`cash-voucher:${cashRow.id}%`).catch(() => []);
    for (const gl of glRows) {
      try {
        const p = JSON.parse(gl.payload_json || '{}');
        if (nextDebit && p.debitAccount) p.debitAccount = nextDebit;
        if (nextCredit && p.creditAccount) p.creditAccount = nextCredit;
        if (Array.isArray(p.lines)) {
          p.lines = p.lines.map((ln) => {
            if (!ln || typeof ln !== 'object') return ln;
            const copy = { ...ln };
            if (nextDebit && copy.debitAccount) copy.debitAccount = nextDebit;
            if (nextCredit && copy.creditAccount) copy.creditAccount = nextCredit;
            return copy;
          });
        }
        p.category = category;
        if (typeof citNonDeductible === 'boolean') p.citNonDeductible = citNonDeductible;
        if (taxAdjustmentTag) p.taxAdjustmentTag = taxAdjustmentTag;
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(p), now, gl.id);
      } catch {}
    }
  }
}

function invoiceReview(alert, dialogTitle, affectedItems) {
  return {
    alert, dialogKind: 'navigate_invoice_review', dialogTitle, affectedItems,
    submitLabel: 'Mở danh sách hóa đơn',
    hint: 'Đối chiếu chứng từ gốc. Nếu hóa đơn đã phát hành có sai sót, kiểm tra thủ tục thông báo, điều chỉnh hoặc thay thế theo trường hợp áp dụng.',
    route: '/admin/finance/e-invoice/list', initialValues: {}, fields: [],
  };
}

function canRecalculateDraft(row) {
  return row.status === 'draft' && !String(row.cqt_code || '').trim() && hasSimpleInvoiceLines(row);
}

function hasSimpleInvoiceLines(row) {
  const items = safeJsonParse(row.items_json, null);
  if (!Array.isArray(items) || items.length > 1 || (row.currency || 'VND') !== 'VND') return false;
  if (!items.length) return true;
  const [item] = items;
  return item && typeof item === 'object' && !Array.isArray(item) && Number(item.quantity ?? 1) === 1
    && Number(item.line_type ?? 1) === 1 && !Number(item.discount_amount || item.discountAmount || 0);
}

function calculateDraftAmounts(inv, total, rate) {
  if (!hasSimpleInvoiceLines(inv) || ![0, 5, 8, 10].includes(rate)) {
    throw createLinkError(409, 'Mở chi tiết hóa đơn để đối chiếu từng dòng hàng, loại tiền và thuế suất.');
  }
  const sub = Math.round(total / (1 + rate / 100));
  const vat = total - sub;
  let price = sub;
  if (rate > 0 && Math.round(sub * rate / 100) !== vat) {
    const exact = total / (1 + rate / 100);
    for (const scale of [100, 1000, 10000]) {
      const candidate = Math.round(exact * scale) / scale;
      if (Math.round(candidate) === sub && Math.round(candidate * rate / 100) === vat) {
        price = candidate;
        break;
      }
    }
  }
  const items = safeJsonParse(inv.items_json, []).map(item => ({
    ...item, unit_price: price, amount: sub, tax_rate: rate, vat_rate: rate, tax_amount: vat, total_amount: total,
    ...('unitPrice' in item && { unitPrice: price }), ...('vatRate' in item && { vatRate: rate }),
    ...('vatAmount' in item && { vatAmount: vat }), ...('finalAmount' in item && { finalAmount: total }),
  }));
  return { sub, vat, items };
}

function todayIsoVn() {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function addDaysIso(isoDate, days) {
  const base = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? new Date(`${isoDate}T00:00:00Z`) : new Date();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function formatDateVn(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '';
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
}

function foldViBasic(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const GENERIC_CUSTOMER_NAMES = new Set([
  '',
  'ban cho nguoi tieu dung',
  'khach le',
  'khach hang le',
  'khach hang chuyen khoan',
  'khach vang lai',
  'khach hang',
  'nguoi mua khong lay hoa don',
  'khach hang khong lay hoa don',
  'doi tac nhan tien',
  'doi tac',
]);

function isGenericOrIntermediaryBuyer(rawName) {
  const clean = normalizeText(rawName);
  if (!clean) return true;
  if (GENERIC_CUSTOMER_NAMES.has(foldViBasic(clean))) return true;
  if (detectPaymentIntermediaryBuyer(clean).isIntermediary) return true;
  return false;
}

function pickCanonicalCustomerName(primaryName, secondaryName) {
  const p = normalizeText(primaryName);
  const s = normalizeText(secondaryName);
  if (p && !isGenericOrIntermediaryBuyer(p)) return p;
  if (s && !isGenericOrIntermediaryBuyer(s)) return s;
  return sanitizeIntermediaryBuyerForPrefill(p || s || DEFAULT_CONSUMER_BUYER_NAME);
}

function inferRealSupplierName(rawCounterparty, rawNote) {
  const cp = normalizeText(rawCounterparty);
  const genericSet = new Set([
    '',
    'đối tác nhận tiền',
    'doi tac nhan tien',
    'đối tác',
    'doi tac',
    'chưa rõ',
    'chua ro',
    'chưa rõ người bán',
    'chưa rõ ncc',
    'nhà cung cấp',
  ]);
  if (cp && !genericSet.has(cp.toLowerCase())) return cp;
  return '';
}

function normalizeText(v) {
  return String(v || '').trim();
}

function shortToken() {
  return randomUUID().replace(/-/g, '').slice(0, 4).toUpperCase();
}

function isGenericItemName(name) {
  const s = normalizeText(name).toLowerCase();
  if (!s) return true;
  return [
    'dịch vụ công nghệ thông tin',
    'dich vu cong nghe thong tin',
    'hàng hóa, dịch vụ',
    'hang hoa, dich vu',
    'dịch vụ số',
    'dich vu so',
    'nạp số dư dịch vụ trả trước',
    'wallet_topup',
  ].includes(s);
}

async function resolveValidUserId(dbConn, candidateId) {
  const cid = normalizeText(candidateId);
  if (cid && cid !== 'system') {
    const found = await dbConn.prepare('SELECT id FROM users WHERE id = ? LIMIT 1').get(cid).catch(() => null);
    if (found?.id) return found.id;
  }
  const admin = await dbConn.prepare("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY created_at ASC LIMIT 1").get().catch(() => null);
  if (admin?.id) return admin.id;
  const anyUser = await dbConn.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get().catch(() => null);
  return anyUser?.id || cid || 'system';
}

async function insertCollectionRec(dbConn, { scope, recordKey, ownerId, payload, now }) {
  const id = randomUUID();
  const key = recordKey || id;
  await dbConn.prepare(`
    INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, scope, key, ownerId, JSON.stringify({ ...payload, id: key }), now, now);
  return key;
}

async function insertDocLink(dbConn, {
  shopId = '',
  direction = 'in',
  sourceType,
  sourceId,
  targetType,
  targetId,
  linkType,
  allocatedAmount = 0,
  note = '',
  actorId = '',
  now,
}) {
  await dbConn.prepare(`
    INSERT INTO document_links (
      id, company_id, shop_id, direction, source_type, source_id, target_type, target_id,
      link_type, allocated_amount, currency, exchange_rate, certainty, status,
      match_rule, version, note, metadata_json, confirmed_by, confirmed_at, created_at, updated_at
    ) VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, 'VND', 1, 'confirmed', 'active', 'quick_resolve', 1, ?, '{}', ?, ?, ?, ?)
  `).run(
    randomUUID(),
    shopId,
    direction,
    sourceType,
    sourceId,
    targetType,
    targetId,
    linkType,
    Math.max(0, toVndInt(allocatedAmount)),
    note,
    actorId,
    now,
    now,
    now,
  );
}

async function detectDominantRealItem(dbConn) {
  const rows = await dbConn.prepare("SELECT items_json, vat_rate, app_code FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted') ORDER BY created_at DESC").all().catch(() => []);
  const freq = new Map();
  const appFreq = new Map();
  for (const r of rows) {
    const app = normalizeText(r.app_code);
    if (app && app.toLowerCase() !== 'erp') {
      appFreq.set(app, (appFreq.get(app) || 0) + 1);
    }
    const items = safeJsonParse(r.items_json, []);
    const first = Array.isArray(items) && items[0] ? items[0] : {};
    const name = normalizeText(first.item_name || first.name || '');
    if (!name || isGenericItemName(name)) continue;
    const key = name.toLowerCase();
    const cur = freq.get(key) || {
      count: 0,
      itemName: name,
      itemCode: normalizeText(first.item_code || first.code || 'DV1'),
      unit: normalizeText(first.unit || 'Lần') || 'Lần',
      vatRate: Number.isFinite(Number(first.tax_rate ?? r.vat_rate)) ? Number(first.tax_rate ?? r.vat_rate) : 10,
    };
    cur.count += 1;
    freq.set(key, cur);
  }
  const topItem = Array.from(freq.values()).sort((a, b) => b.count - a.count)[0] || null;
  const topApp = Array.from(appFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  return { topItem, topApp };
}

export async function buildAlertPrefill(dbConn = db, alertId) {
  const result = await buildAlertPrefillInner(dbConn, alertId);
  return await enrichPrefillResponse(result, dbConn);
}

async function buildAlertPrefillInner(dbConn = db, alertId) {
  const cleanId = normalizeText(alertId);
  if (!cleanId) throw createLinkError(400, 'Thiếu mã cảnh báo.');
  const alertRow = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ? LIMIT 1').get(cleanId);
  if (!alertRow) throw createLinkError(404, 'Không tìm thấy cảnh báo.');

  const code = normalizeText(alertRow.alert_code);
  const payload = safeJsonParse(alertRow.action_payload_json, {});
  const route = normalizeText(payload?.route || '');
  const today = todayIsoVn();
  const baseAlert = {
    id: alertRow.id,
    alertCode: code,
    moduleKey: alertRow.module_key,
    entityType: alertRow.entity_type,
    entityId: alertRow.entity_id,
    severity: alertRow.severity,
    title: alertRow.title,
    message: alertRow.message,
    expectedAmount: toVndInt(alertRow.expected_amount),
    actualAmount: toVndInt(alertRow.actual_amount),
    varianceAmount: toVndInt(alertRow.variance_amount),
    route,
  };

  // 1. Revenue source missing or missing item name
  if (code === 'NO_REVENUE_SOURCE_CONFIGURED' || code === 'REVENUE_SOURCE_MISSING_ITEM') {
    const { topItem, topApp } = await detectDominantRealItem(dbConn);
    const shops = await dbConn.prepare('SELECT * FROM shop_sources ORDER BY created_at ASC').all().catch(() => []);
    const activeProdRows = await dbConn.prepare("SELECT shop_id, COUNT(*) AS cnt FROM shop_source_products WHERE status = 'active' GROUP BY shop_id").all().catch(() => []);
    const prodCounts = new Map(activeProdRows.map((r) => [r.shop_id, Number(r.cnt || 0)]));
    const missingItemShops = shops.filter((s) => s.status !== 'inactive' && !normalizeText(s.default_item_name) && (prodCounts.get(s.id) || 0) === 0);

    if (code === 'REVENUE_SOURCE_MISSING_ITEM' && missingItemShops.length > 0) {
      const affectedItems = missingItemShops.map((s) => ({
        id: s.id,
        label: `${s.code} - ${s.name}`,
        values: {
          shopId: s.id,
          code: s.code,
          name: s.name,
          orgUnitId: s.org_unit_id || '',
          orgUnitName: s.org_unit_name || '',
          defaultItemName: topItem?.itemName || '',
          defaultItemCode: topItem?.itemCode || 'DV1',
          defaultUnit: topItem?.unit || 'Lần',
          defaultVatRate: String(topItem?.vatRate ?? 10),
        },
      }));
      return {
        alert: baseAlert,
        dialogKind: 'update_shop_item',
        dialogTitle: 'Cập nhật Tên hàng hóa, dịch vụ cho Nguồn thu',
        submitLabel: 'Lưu mặt hàng nguồn thu',
        hint: 'Khai báo tên hàng hóa, dịch vụ và thuế suất GTGT riêng cho nguồn thu đã chọn.',
        route: '/admin/finance/cash/settings?tab=shops',
        affectedItems,
        initialValues: affectedItems[0].values,
        fields: [
          { name: 'code', label: 'Mã nguồn thu', type: 'text', disabled: true },
          { name: 'name', label: 'Tên hiển thị', type: 'text', required: true },
          { name: 'orgUnitId', label: 'Thuộc đơn vị', type: 'department_select' },
          { name: 'defaultItemName', label: 'Tên hàng hóa, dịch vụ', type: 'text', required: true, span: 2, placeholder: 'Nhập tên hàng hóa hoặc dịch vụ thực tế' },
          { name: 'defaultItemCode', label: 'Mã hàng hóa', type: 'text', placeholder: 'DV1' },
          { name: 'defaultUnit', label: 'Đơn vị tính', type: 'text', placeholder: 'Lần' },
          {
            name: 'defaultVatRate',
            label: 'Thuế suất GTGT',
            type: 'select',
            options: [
              { value: '10', label: '10%' },
              { value: '8', label: '8% (Giảm thuế GTGT)' },
              { value: '5', label: '5%' },
              { value: '0', label: '0%' },
              { value: '-2', label: 'Không chịu thuế GTGT' },
              { value: '-1', label: 'Không kê khai tính nộp' },
            ],
          },
        ],
      };
    }

    const suggestedCode = (topApp || 'NGUONTHU1').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20) || 'NGUONTHU1';
    return {
      alert: baseAlert,
      dialogKind: 'create_shop_source',
      dialogTitle: 'Thêm Nguồn thu và khai báo mặt hàng',
      submitLabel: 'Tạo Nguồn thu và áp dụng',
      hint: 'Thông tin được gợi ý sẵn từ lịch sử hóa đơn và kênh phát sinh thực tế. Bạn có thể chỉnh sửa trước khi lưu.',
      route: '/admin/finance/cash/settings?tab=shops',
      affectedItems: [],
      initialValues: {
        code: suggestedCode,
        name: topApp ? `Nguồn thu ${topApp}` : 'Nguồn thu chính',
        orgUnitId: '',
        orgUnitName: '',
        channelType: 'web',
        platform: topApp || '',
        defaultItemName: topItem?.itemName || '',
        defaultItemCode: topItem?.itemCode || 'DV1',
        defaultUnit: topItem?.unit || 'Lần',
        defaultVatRate: String(topItem?.vatRate ?? 10),
        defaultRevenueAccount: '511',
        autoAssignUnassigned: 'yes',
      },
      fields: [
        { name: 'code', label: 'Mã nguồn thu', type: 'text', required: true, placeholder: 'Ví dụ: KISHOP' },
        { name: 'name', label: 'Tên hiển thị', type: 'text', required: true, placeholder: 'Tên nguồn thu' },
        { name: 'orgUnitId', label: 'Thuộc đơn vị', type: 'department_select' },
        {
          name: 'channelType',
          label: 'Kênh bán',
          type: 'select',
          required: true,
          options: [
            { value: 'web', label: 'Website / Thương mại điện tử' },
            { value: 'marketplace', label: 'Sàn TMĐT' },
            { value: 'pos', label: 'Điểm bán lẻ POS' },
            { value: 'b2b', label: 'Bán buôn B2B' },
            { value: 'other', label: 'Nguồn thu khác' },
          ],
        },
        { name: 'platform', label: 'Nền tảng / Cổng', type: 'text', placeholder: 'Web, Shopee, Game...' },
        { name: 'defaultRevenueAccount', label: 'Tài khoản doanh thu', type: 'coa_select' },
        { name: 'defaultItemName', label: 'Tên hàng hóa, dịch vụ', type: 'text', required: true, span: 2, placeholder: 'Nhập tên hàng hóa hoặc dịch vụ thực tế của nguồn thu' },
        { name: 'defaultItemCode', label: 'Mã hàng hóa', type: 'text', placeholder: 'DV1' },
        { name: 'defaultUnit', label: 'Đơn vị tính', type: 'text', placeholder: 'Lần' },
        {
          name: 'defaultVatRate',
          label: 'Thuế suất GTGT',
          type: 'select',
          options: [
            { value: '10', label: '10%' },
            { value: '8', label: '8% (Giảm thuế GTGT)' },
            { value: '5', label: '5%' },
            { value: '0', label: '0%' },
            { value: '-2', label: 'Không chịu thuế GTGT' },
            { value: '-1', label: 'Không kê khai tính nộp' },
          ],
        },
        {
          name: 'autoAssignUnassigned',
          label: 'Gắn luôn cho chứng từ chưa có nguồn',
          type: 'select',
          options: [
            { value: 'yes', label: 'Có, gắn tự động cho hóa đơn, sao kê và thu chi chưa có nguồn' },
            { value: 'no', label: 'Không, chỉ tạo nguồn thu mới' },
          ],
        },
      ],
    };
  }

  // 2A. Outgoing (Chi / Mua hàng) erroneously carrying a Nguồn thu — clear shop_id cleanly
  if (code === 'CASH_OUT_HAS_REVENUE_SOURCE') {
    const [shopsAll, chiCashRows, outBankRows, purchaseRows] = await Promise.all([
      dbConn.prepare('SELECT id, code, name FROM shop_sources').all().catch(() => []),
      dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy' AND (COALESCE(shop_id, '') <> '' OR (COALESCE(allocations_json, '') <> '' AND allocations_json <> '[]')) ORDER BY transaction_date DESC").all().catch(() => []),
      dbConn.prepare("SELECT * FROM tax_hub_bank_transactions WHERE LOWER(COALESCE(transfer_type, '')) = 'out' AND COALESCE(shop_id, '') <> '' ORDER BY transaction_date DESC").all().catch(() => []),
      dbConn.prepare("SELECT * FROM finance_documents WHERE document_type = 'purchase' AND status <> 'Đã hủy' AND COALESCE(shop_id, '') <> '' ORDER BY document_date DESC").all().catch(() => []),
    ]);
    const shopLabelById = new Map((shopsAll || []).map((s) => [s.id, `${s.code ? `${s.code} - ` : ''}${s.name}`]));
    const affectedItems = [];
    for (const c of chiCashRows.slice(0, 1000)) {
      const sLabel = shopLabelById.get(c.shop_id) || c.shop_id || 'Phân bổ nguồn thu';
      affectedItems.push({
        id: `cash_transaction:${c.id}`,
        code: c.code || c.id.slice(0, 10),
        docLines: [c.code || c.id.slice(0, 10)],
        date: String(c.transaction_date || '').slice(0, 10),
        party: normalizeText(c.counterparty || ''),
        summary: normalizeText(c.note || c.category || 'Phiếu Chi'),
        issueText: `Đang gắn nhầm: ${sLabel}`,
        fixPreview: 'Gỡ Nguồn thu khỏi Phiếu Chi',
        severity: 'error',
        amount: toVndInt(c.amount),
        status: c.status || '',
        entityType: 'cash_transaction',
        entityId: c.id,
        label: `${c.code} - ${toVndInt(c.amount).toLocaleString('vi-VN')} đ`,
        details: [
          { label: 'Chứng từ', value: `${c.code} (Phiếu Chi)` },
          { label: 'Ngày', value: formatDateVn(c.transaction_date) },
          { label: 'Số tiền', value: `${toVndInt(c.amount).toLocaleString('vi-VN')} đ` },
          { label: 'Lỗi', value: `Phiếu Chi đang gắn nhầm Nguồn thu: ${sLabel}` },
        ],
        values: { targetType: 'cash_transaction' },
      });
    }
    for (const b of outBankRows.slice(0, 1000)) {
      const refCode = b.reference_code || b.provider_tx_id || b.id.slice(0, 10);
      const sLabel = shopLabelById.get(b.shop_id) || b.shop_id;
      affectedItems.push({
        id: `bank_transaction:${b.id}`,
        code: refCode,
        docLines: [refCode],
        date: String(b.transaction_date || '').slice(0, 10),
        party: normalizeText(b.counterparty_name || ''),
        summary: normalizeText(b.content || 'Sao kê Chi'),
        issueText: `Đang gắn nhầm: ${sLabel}`,
        fixPreview: 'Gỡ Nguồn thu khỏi Sao kê Chi',
        severity: 'error',
        amount: toVndInt(b.amount),
        status: '',
        entityType: 'bank_transaction',
        entityId: b.id,
        label: `${refCode} - ${toVndInt(b.amount).toLocaleString('vi-VN')} đ`,
        details: [
          { label: 'Sao kê Chi', value: refCode },
          { label: 'Ngày', value: formatDateVn(b.transaction_date) },
          { label: 'Số tiền', value: `${toVndInt(b.amount).toLocaleString('vi-VN')} đ` },
          { label: 'Lỗi', value: `Sao kê tiền ra đang gắn nhầm Nguồn thu: ${sLabel}` },
        ],
        values: { targetType: 'bank_transaction' },
      });
    }
    for (const d of purchaseRows.slice(0, 1000)) {
      const sLabel = shopLabelById.get(d.shop_id) || d.shop_id;
      affectedItems.push({
        id: `finance_document:${d.id}`,
        code: d.code || d.id.slice(0, 10),
        docLines: [d.code || d.id.slice(0, 10)],
        date: String(d.document_date || '').slice(0, 10),
        party: normalizeText(d.partner_name || ''),
        summary: normalizeText(d.description || 'Chứng từ mua hàng'),
        issueText: `Đang gắn nhầm: ${sLabel}`,
        fixPreview: 'Gỡ Nguồn thu khỏi Chứng từ mua',
        severity: 'error',
        amount: toVndInt(d.amount),
        status: d.status || '',
        entityType: 'finance_document',
        entityId: d.id,
        label: `${d.code} - ${toVndInt(d.amount).toLocaleString('vi-VN')} đ`,
        details: [
          { label: 'Chứng từ mua', value: d.code },
          { label: 'Ngày', value: formatDateVn(d.document_date) },
          { label: 'Số tiền', value: `${toVndInt(d.amount).toLocaleString('vi-VN')} đ` },
          { label: 'Lỗi', value: `Chứng từ mua hàng đang gắn nhầm Nguồn thu: ${sLabel}` },
        ],
        values: { targetType: 'finance_document' },
      });
    }
    return {
      alert: baseAlert,
      dialogKind: 'clear_invalid_out_shop_source',
      dialogTitle: `Gỡ Nguồn thu gắn nhầm trên khoản Chi (${affectedItems.length})`,
      submitLabel: 'Gỡ Nguồn thu khỏi khoản Chi',
      problemSummary: 'Các khoản Chi tiền không thuộc Nguồn thu. Bấm lưu để gỡ sạch Nguồn thu gắn nhầm.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/cash/transactions',
      affectedItems,
      totalAffectedCount: affectedItems.length,
      initialValues: { confirmClear: 'yes' },
      fields: [],
    };
  }

  // 2B. Invalid or mismatched Nguồn thu on revenue documents — fix directly per row via single Sản phẩm dropdown
  if (code === 'REVENUE_SOURCE_INVALID_OR_MISMATCH') {
    const [allShops, activeShopProducts, cashThuRows, bankInRows, saleDocs, einvRows] = await Promise.all([
      dbConn.prepare('SELECT * FROM shop_sources ORDER BY created_at ASC').all().catch(() => []),
      dbConn.prepare("SELECT * FROM shop_source_products WHERE status = 'active' ORDER BY is_default DESC, created_at ASC").all().catch(() => []),
      dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Thu' AND status <> 'Đã hủy' AND COALESCE(shop_id, '') <> '' ORDER BY transaction_date DESC").all().catch(() => []),
      dbConn.prepare("SELECT * FROM tax_hub_bank_transactions WHERE LOWER(COALESCE(transfer_type, '')) = 'in' AND COALESCE(shop_id, '') <> '' ORDER BY transaction_date DESC").all().catch(() => []),
      dbConn.prepare("SELECT * FROM finance_documents WHERE document_type = 'sale' AND status <> 'Đã hủy' AND COALESCE(shop_id, '') <> '' ORDER BY document_date DESC").all().catch(() => []),
      dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted', 'draft') AND COALESCE(shop_id, '') <> '' ORDER BY issued_date DESC, created_at DESC").all().catch(() => []),
    ]);
    const activeShops = allShops.filter((s) => s.status !== 'inactive');
    const shopById = new Map(allShops.map((s) => [s.id, s]));
    const isInvalidShop = (sid) => {
      const s = shopById.get(sid);
      return !s || s.status === 'inactive';
    };
    const bankInShopMap = new Map(bankInRows.map((b) => [b.id, String(b.shop_id || '').trim()]));
    const einvShopByCash = new Map();
    const einvShopByBank = new Map();
    for (const e of einvRows) {
      if (e.cash_transaction_id) einvShopByCash.set(e.cash_transaction_id, String(e.shop_id || '').trim());
      if (e.bank_tx_id) einvShopByBank.set(e.bank_tx_id, String(e.shop_id || '').trim());
    }
    const autoMatch = (payload) => {
      const hit = extractShopPaymentCodeMatch(payload, activeShops, activeShopProducts);
      return { shopId: hit?.shop?.id || '', productId: hit?.product?.id || '', autoMatchedCode: hit?.paymentCode || '' };
    };
    const affectedItems = [];
    for (const c of cashThuRows) {
      const csid = String(c.shop_id || '').trim();
      const bId = String(c.source_document || '').startsWith('bank-tx:') ? String(c.source_document).slice('bank-tx:'.length).trim() : '';
      const bShop = bId ? (bankInShopMap.get(bId) || '') : '';
      const eShop = einvShopByCash.get(c.id) || (bId ? einvShopByBank.get(bId) : '') || '';
      const badShop = isInvalidShop(csid);
      const mismatch = !badShop && ((bShop && bShop !== csid) || (eShop && eShop !== csid));
      if (!badShop && !mismatch) continue;
      const m = autoMatch({ paymentCode: c.reference || '', content: c.note || '', referenceCode: c.code || '' });
      const suggestedShop = m.shopId || (!isInvalidShop(eShop) ? eShop : (!isInvalidShop(bShop) ? bShop : ''));
      affectedItems.push({
        id: `cash_transaction:${c.id}`,
        code: c.code || c.id.slice(0, 10),
        docLines: [c.code || c.id.slice(0, 10)],
        date: String(c.transaction_date || '').slice(0, 10),
        party: normalizeText(c.counterparty || ''),
        summary: normalizeText(c.note || c.category || 'Phiếu Thu'),
        issueText: badShop ? 'Nguồn thu không tồn tại hoặc đã ngừng' : 'Lệch Nguồn thu với sao kê / hóa đơn',
        fixPreview: m.autoMatchedCode ? `Mã ${m.autoMatchedCode}` : '',
        severity: 'error',
        amount: toVndInt(c.amount),
        status: c.status || '',
        entityType: 'cash_transaction',
        entityId: c.id,
        label: `${c.code} - ${toVndInt(c.amount).toLocaleString('vi-VN')} đ`,
        details: [
          { label: 'Phiếu Thu', value: c.code },
          { label: 'Ngày', value: formatDateVn(c.transaction_date) },
          { label: 'Số tiền', value: `${toVndInt(c.amount).toLocaleString('vi-VN')} đ` },
          { label: 'Lỗi Nguồn thu', value: badShop ? 'Nguồn thu đang gắn đã bị xóa hoặc ngừng hoạt động' : 'Nguồn thu trên Phiếu Thu khác với sao kê ngân hàng hoặc hóa đơn liên kết' },
        ],
        values: { shopId: suggestedShop, productId: m.productId, autoMatchedCode: m.autoMatchedCode, targetKind: 'cash' },
      });
    }
    for (const b of bankInRows) {
      if (!isInvalidShop(String(b.shop_id || '').trim())) continue;
      const refCode = b.reference_code || b.provider_tx_id || b.id.slice(0, 10);
      const m = autoMatch({ paymentCode: b.payment_code || '', content: b.content || '', referenceCode: refCode });
      affectedItems.push({
        id: `bank_transaction:${b.id}`,
        code: refCode,
        docLines: [refCode],
        date: String(b.transaction_date || '').slice(0, 10),
        party: normalizeText(b.counterparty_name || ''),
        summary: normalizeText(b.content || 'Sao kê Thu'),
        issueText: 'Nguồn thu không tồn tại hoặc đã ngừng',
        fixPreview: m.autoMatchedCode ? `Mã ${m.autoMatchedCode}` : '',
        severity: 'error',
        amount: toVndInt(b.amount),
        status: '',
        entityType: 'bank_transaction',
        entityId: b.id,
        label: `${refCode} - ${toVndInt(b.amount).toLocaleString('vi-VN')} đ`,
        details: [
          { label: 'Sao kê Thu', value: refCode },
          { label: 'Ngày', value: formatDateVn(b.transaction_date) },
          { label: 'Số tiền', value: `${toVndInt(b.amount).toLocaleString('vi-VN')} đ` },
        ],
        values: { shopId: m.shopId, productId: m.productId, autoMatchedCode: m.autoMatchedCode, targetKind: 'bank' },
      });
    }
    for (const d of saleDocs) {
      if (!isInvalidShop(String(d.shop_id || '').trim())) continue;
      const m = autoMatch({ content: d.description || '', referenceCode: d.code || '' });
      affectedItems.push({
        id: `finance_document:${d.id}`,
        code: d.code || d.id.slice(0, 10),
        docLines: [d.code || d.id.slice(0, 10)],
        date: String(d.document_date || '').slice(0, 10),
        party: normalizeText(d.partner_name || ''),
        summary: normalizeText(d.description || 'Chứng từ bán hàng'),
        issueText: 'Nguồn thu không tồn tại hoặc đã ngừng',
        fixPreview: m.autoMatchedCode ? `Mã ${m.autoMatchedCode}` : '',
        severity: 'error',
        amount: toVndInt(d.amount),
        status: d.status || '',
        entityType: 'finance_document',
        entityId: d.id,
        label: `${d.code} - ${toVndInt(d.amount).toLocaleString('vi-VN')} đ`,
        details: [
          { label: 'Chứng từ bán hàng', value: d.code },
          { label: 'Ngày', value: formatDateVn(d.document_date) },
          { label: 'Số tiền', value: `${toVndInt(d.amount).toLocaleString('vi-VN')} đ` },
        ],
        values: { shopId: m.shopId, productId: m.productId, autoMatchedCode: m.autoMatchedCode, targetKind: 'sales' },
      });
    }
    for (const e of einvRows) {
      if (!isInvalidShop(String(e.shop_id || '').trim())) continue;
      const invCode = e.invoice_number ? `HĐ ${e.invoice_series || ''}${e.invoice_number}` : e.reference_code;
      const m = autoMatch({ paymentCode: e.external_id || '', content: e.reference_code || '', referenceCode: e.reference_code || '' });
      affectedItems.push({
        id: `tax_hub_einvoice:${e.id}`,
        code: invCode,
        docLines: [invCode],
        date: String(e.issued_date || e.created_at || '').slice(0, 10),
        party: normalizeText(safeJsonParse(e.buyer_json, {}).name || ''),
        summary: invCode,
        issueText: 'Nguồn thu không tồn tại hoặc đã ngừng',
        fixPreview: m.autoMatchedCode ? `Mã ${m.autoMatchedCode}` : '',
        severity: 'error',
        amount: toVndInt(e.total_amount),
        status: e.status === 'draft' ? 'Bản nháp' : 'Đã xuất',
        entityType: 'tax_hub_einvoice',
        entityId: e.id,
        label: `${invCode} - ${toVndInt(e.total_amount).toLocaleString('vi-VN')} đ`,
        details: [
          { label: 'Hóa đơn', value: invCode },
          { label: 'Ngày', value: formatDateVn(e.issued_date || e.created_at) },
          { label: 'Số tiền', value: `${toVndInt(e.total_amount).toLocaleString('vi-VN')} đ` },
        ],
        values: { shopId: m.shopId, productId: m.productId, autoMatchedCode: m.autoMatchedCode, targetKind: 'einvoices' },
      });
    }
    return {
      alert: baseAlert,
      dialogKind: 'assign_shop_source',
      dialogTitle: `Sửa Nguồn thu bị sai hoặc lệch (${affectedItems.length})`,
      submitLabel: 'Lưu',
      problemSummary: '',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/cash/transactions',
      affectedItems: affectedItems.slice(0, 2000),
      totalAffectedCount: affectedItems.length,
      initialValues: { shopId: '', productId: '', targetKind: 'cash' },
      fields: [
        { name: 'shopId', label: 'Sản phẩm', type: 'shop_select', required: true },
      ],
    };
  }

  // 2. Unassigned shop_id on einvoice / bank / cash / sales — auto-match per row by product Cấu trúc mã thanh toán (never blind fallback to shops[0])
  if (['EINVOICE_MISSING_REVENUE_SOURCE', 'BANK_TX_MISSING_REVENUE_SOURCE', 'CASH_TX_MISSING_REVENUE_SOURCE', 'SALES_DOC_MISSING_REVENUE_SOURCE'].includes(code)) {
    const [shops, activeShopProducts, internalTransferRows, allCashForTransferFilter, allLinksForTransferFilter] = await Promise.all([
      dbConn.prepare("SELECT * FROM shop_sources WHERE status = 'active' ORDER BY created_at ASC").all().catch(() => []),
      dbConn.prepare("SELECT * FROM shop_source_products WHERE status = 'active' ORDER BY is_default DESC, created_at ASC").all().catch(() => []),
      dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_internal_transfers'").all().catch(() => []),
      dbConn.prepare("SELECT id, transaction_type, status, category, note, reference, source_document FROM finance_cash_transactions").all().catch(() => []),
      dbConn.prepare("SELECT source_type, source_id, target_type, target_id, link_type, status FROM document_links WHERE status = 'active'").all().catch(() => []),
    ]);
    const internalTransferIndex = buildInternalTransferIndex(internalTransferRows);
    const { cashByBankTxId } = indexBankCashVouchers(allCashForTransferFilter, allLinksForTransferFilter);
    const autoMatchShopAndProduct = ({ paymentCode = '', content = '', referenceCode = '' }) => {
      const hit = extractShopPaymentCodeMatch({ paymentCode, content, referenceCode }, shops, activeShopProducts);
      if (!hit?.shop?.id) {
        return { shopId: '', productId: '', autoMatchedCode: '', autoMatchedProductName: '' };
      }
      return {
        shopId: hit.shop.id,
        productId: hit.product?.id || '',
        autoMatchedCode: hit.paymentCode || '',
        autoMatchedProductName: hit.product?.name || '',
      };
    };
    const targetKind = code === 'EINVOICE_MISSING_REVENUE_SOURCE'
      ? 'einvoices'
      : code === 'BANK_TX_MISSING_REVENUE_SOURCE'
        ? 'bank'
        : code === 'SALES_DOC_MISSING_REVENUE_SOURCE'
          ? 'sales'
          : 'cash';

    const affectedItems = [];
    let totalAffectedCount = 0;

    if (targetKind === 'sales') {
      const rows = await dbConn.prepare("SELECT * FROM finance_documents WHERE document_type = 'sale' AND status <> 'Đã hủy' AND COALESCE(subtype, '') <> 'Báo giá' AND COALESCE(shop_id, '') = '' ORDER BY document_date DESC").all().catch(() => []);
      totalAffectedCount = rows.length;
      for (const d of rows.slice(0, 2000)) {
        const amt = toVndInt(d.amount);
        const docCode = d.code || d.id.slice(0, 10);
        const m = autoMatchShopAndProduct({ content: d.description || '', referenceCode: docCode });
        affectedItems.push({
          id: `finance_document:${d.id}`,
          code: docCode,
          docLines: [docCode],
          date: String(d.document_date || '').slice(0, 10),
          party: normalizeText(d.partner_name || ''),
          summary: normalizeText(d.description || d.subtype || 'Chứng từ bán hàng'),
          issueText: '',
          fixPreview: m.autoMatchedCode ? `Mã ${m.autoMatchedCode}` : '',
          amount: amt,
          status: normalizeText(d.status || ''),
          evidenceSummary: d.subtype || 'Bán hàng',
          entityType: 'finance_document',
          entityId: d.id,
          label: `${docCode} - ${amt.toLocaleString('vi-VN')} đ - ${d.partner_name || ''}`,
          details: [
            { label: 'Mã chứng từ', value: docCode },
            { label: 'Phân loại', value: d.subtype || 'Đơn đặt hàng' },
            { label: 'Ngày chứng từ', value: formatDateVn(d.document_date) },
            { label: 'Khách hàng', value: d.partner_name || '-' },
            { label: 'Tổng tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Nội dung', value: d.description || '-' },
          ],
          values: { shopId: m.shopId, productId: m.productId, autoMatchedCode: m.autoMatchedCode, targetKind: 'sales' },
        });
      }
    } else if (targetKind === 'einvoices') {
      const allEinvs = await dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted', 'draft') AND COALESCE(shop_id, '') = '' ORDER BY issued_date DESC, created_at DESC").all().catch(() => []);
      const parentRows = await dbConn.prepare("SELECT status, adjustment_type, parent_einvoice_id FROM tax_hub_einvoices WHERE COALESCE(parent_einvoice_id, '') <> ''").all().catch(() => []);
      const cashByIdMap = new Map(allCashForTransferFilter.map((c) => [c.id, c]));
      const replacedParents = replacedInvoiceIds(parentRows);
      const filtered = allEinvs.filter((e) => {
        if (replacedParents.has(normalizeText(e.id))) return false;
        const linkedCash = cashByIdMap.get(normalizeText(e.cash_transaction_id)) || (e.bank_tx_id ? cashByBankTxId.get(normalizeText(e.bank_tx_id)) : null);
        if (linkedCash && isNonSalesOrInternalCash(linkedCash, internalTransferIndex)) return false;
        if (e.bank_tx_id && internalTransferIndex?.bankTxIds?.has(normalizeText(e.bank_tx_id))) return false;
        return true;
      });
      totalAffectedCount = filtered.length;
      for (const e of filtered.slice(0, 2000)) {
        const buyer = safeJsonParse(e.buyer_json, {});
        const items = safeJsonParse(e.items_json, []);
        const first = Array.isArray(items) && items[0] ? items[0] : {};
        const amt = toVndInt(e.total_amount);
        const buyerName = normalizeText(buyer.name || DEFAULT_CONSUMER_BUYER_NAME);
        const itemName = normalizeText(first.item_name || first.name || 'Chưa ghi mặt hàng');
        const invCode = e.invoice_number ? `HĐ ${e.invoice_series || ''}${e.invoice_number}` : e.reference_code;
        const m = autoMatchShopAndProduct({ paymentCode: e.external_id || '', content: `${itemName} ${e.reference_code || ''}`, referenceCode: e.reference_code || '' });
        affectedItems.push({
          id: `tax_hub_einvoice:${e.id}`,
          code: invCode,
          docLines: [invCode],
          date: String(e.issued_date || e.created_at || '').slice(0, 10),
          party: buyerName,
          summary: `${itemName}${e.app_code ? ` (${e.app_code})` : ''}`,
          issueText: '',
          fixPreview: m.autoMatchedCode ? `Mã ${m.autoMatchedCode}` : '',
          amount: amt,
          status: e.status === 'draft' ? 'Bản nháp' : 'Đã xuất',
          evidenceSummary: e.bank_tx_id ? 'Có sao kê' : '',
          entityType: 'tax_hub_einvoice',
          entityId: e.id,
          label: `${invCode} - ${amt.toLocaleString('vi-VN')} đ - ${buyerName} - ${itemName}`,
          details: [
            { label: 'Số hóa đơn', value: `${e.invoice_number ? `${e.invoice_series || ''}${e.invoice_number}` : 'Bản nháp'} (mã ${e.reference_code})` },
            { label: 'Mã cơ quan thuế', value: e.cqt_code || 'Chưa cấp' },
            { label: 'Ngày lập', value: formatDateVn(e.issued_date || e.created_at) },
            { label: 'Người mua', value: buyerName },
            { label: 'Hàng hóa, dịch vụ', value: `${itemName} (thuế ${Number(e.vat_rate || 0)}%)` },
            { label: 'Tổng tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Kênh gửi lên', value: e.app_code || 'Nhập trên phần mềm' },
            { label: 'Trạng thái', value: e.status === 'draft' ? 'Bản nháp' : 'Đã xuất' },
          ],
          values: { shopId: m.shopId, productId: m.productId, autoMatchedCode: m.autoMatchedCode, targetKind: 'einvoices' },
        });
      }
    } else if (targetKind === 'bank') {
      const rawBankRows = await dbConn.prepare("SELECT * FROM tax_hub_bank_transactions WHERE LOWER(COALESCE(transfer_type, '')) = 'in' AND COALESCE(shop_id, '') = '' ORDER BY transaction_date DESC").all().catch(() => []);
      const settledBankIds = new Set(
        allLinksForTransferFilter
          .filter((l) => l.source_type === 'bank_transaction' && ['payment_settlement', 'marketplace_netting'].includes(l.link_type))
          .map((l) => String(l.source_id || '')),
      );
      const rows = rawBankRows.filter((b) => {
        if (isNonSalesOrInternalBank(b, cashByBankTxId, internalTransferIndex)) return false;
        if (cashByBankTxId.has(b.id)) return false;
        if (!b.matched_event_id && !settledBankIds.has(b.id)) return false;
        return true;
      });
      totalAffectedCount = rows.length;
      for (const b of rows.slice(0, 2000)) {
        const amt = toVndInt(b.amount);
        const refCode = b.reference_code || b.provider_tx_id || b.id.slice(0, 10);
        const rawObj = safeJsonParse(b.raw_json, {});
        const cpAccount = normalizeText(rawObj.counterAccountNumber || rawObj.counterparty_account || rawObj.senderAccount || '');
        const cpName = normalizeText(b.counterparty_name || rawObj.counterAccountName || rawObj.senderName || '');
        const cpBank = normalizeText(rawObj.counterBankName || rawObj.counterBankCode || rawObj.counterparty_bank || '');
        const m = autoMatchShopAndProduct({ paymentCode: b.payment_code || '', content: b.content || '', referenceCode: refCode });
        affectedItems.push({
          id: `bank_transaction:${b.id}`,
          code: refCode,
          docLines: [refCode],
          date: String(b.transaction_date || '').slice(0, 10),
          party: cpName,
          summary: normalizeText(b.content || 'Tiền vào ngân hàng'),
          issueText: '',
          fixPreview: m.autoMatchedCode ? `Mã ${m.autoMatchedCode}` : '',
          amount: amt,
          status: '',
          evidenceSummary: 'Sao kê NH',
          entityType: 'bank_transaction',
          entityId: b.id,
          label: `${refCode} - ${amt.toLocaleString('vi-VN')} đ - ${String(b.content || '').slice(0, 60)}`,
          details: [
            { label: 'Mã giao dịch ngân hàng', value: refCode },
            { label: 'Ngày nhận tiền', value: formatDateVn(b.transaction_date) },
            { label: 'Số tiền vào', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Người chuyển', value: cpName || 'Không ghi tên trên sao kê' },
            { label: 'Nội dung chuyển khoản', value: b.content || '-' },
          ],
          values: {
            classification: m.shopId ? 'sale' : '',
            shopId: m.shopId,
            productId: m.productId,
            autoMatchedCode: m.autoMatchedCode,
            targetKind: 'bank',
            referenceCode: refCode,
            counterpartyAccount: cpAccount,
            counterpartyName: cpName,
            counterpartyBank: cpBank,
          },
        });
      }
    } else {
      const [rawCashRows, bankRawRows] = await Promise.all([
        dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Thu' AND status = 'Đã hoàn thành' AND COALESCE(shop_id, '') = '' AND (allocations_json IS NULL OR allocations_json = '' OR allocations_json = '[]') ORDER BY transaction_date DESC").all().catch(() => []),
        dbConn.prepare('SELECT id, reference_code, raw_json FROM tax_hub_bank_transactions').all().catch(() => []),
      ]);
      const bankMetaById = new Map(bankRawRows.map((b) => [b.id, b]));
      const rows = rawCashRows.filter((c) => !isNonSalesOrInternalCash(c, internalTransferIndex));
      totalAffectedCount = rows.length;
      for (const c of rows.slice(0, 2000)) {
        const amt = toVndInt(c.amount);
        const cashCode = c.code || c.id.slice(0, 10);
        const sd = String(c.source_document || '');
        const linkedBank = sd.startsWith('bank-tx:') ? bankMetaById.get(sd.slice('bank-tx:'.length).trim()) : null;
        const linkedRaw = linkedBank ? safeJsonParse(linkedBank.raw_json, {}) : {};
        const cpAccount = normalizeText(linkedRaw.counterAccountNumber || linkedRaw.counterparty_account || linkedRaw.senderAccount || '');
        const cpName = normalizeText(linkedRaw.counterAccountName || linkedRaw.senderName || (c.counterparty && c.counterparty !== 'Khách hàng chuyển khoản' ? c.counterparty : ''));
        const cpBank = normalizeText(linkedRaw.counterBankName || linkedRaw.counterBankCode || linkedRaw.counterparty_bank || '');
        const refCode = normalizeText(linkedBank?.reference_code || c.reference || cashCode);
        const m = autoMatchShopAndProduct({ paymentCode: c.reference || '', content: c.note || '', referenceCode: cashCode });
        affectedItems.push({
          id: `cash_transaction:${c.id}`,
          code: cashCode,
          docLines: [cashCode],
          date: String(c.transaction_date || '').slice(0, 10),
          party: normalizeText(c.counterparty || ''),
          summary: normalizeText(c.note || c.category || 'Phiếu thu'),
          issueText: '',
          fixPreview: m.autoMatchedCode ? `Mã ${m.autoMatchedCode}` : '',
          amount: amt,
          status: '',
          evidenceSummary: c.source_document?.startsWith('bank-tx:') ? 'Có sao kê' : '',
          entityType: 'cash_transaction',
          entityId: c.id,
          label: `${cashCode} - ${amt.toLocaleString('vi-VN')} đ - ${c.counterparty || ''}`,
          details: [
            { label: 'Mã phiếu', value: cashCode },
            { label: 'Loại phiếu', value: `Phiếu ${c.transaction_type} (${c.status})` },
            { label: 'Ngày', value: formatDateVn(c.transaction_date) },
            { label: 'Số tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Khách hàng / Đối tác', value: c.counterparty || '-' },
            { label: 'Mục thu', value: c.category || '-' },
            { label: 'Nội dung', value: c.note || '-' },
          ],
          values: {
            classification: m.shopId ? 'sale' : '',
            shopId: m.shopId,
            productId: m.productId,
            autoMatchedCode: m.autoMatchedCode,
            targetKind: 'cash',
            referenceCode: refCode,
            counterpartyAccount: cpAccount,
            counterpartyName: cpName,
            counterpartyBank: cpBank,
          },
        });
      }
    }

    const existingEvidenceOptions = [];
    const recentBankEvs = await dbConn.prepare("SELECT id, reference_code, transaction_date, amount, content FROM tax_hub_bank_transactions WHERE LOWER(COALESCE(transfer_type, '')) = 'in' ORDER BY transaction_date DESC LIMIT 20").all().catch(() => []);
    for (const b of recentBankEvs) {
      existingEvidenceOptions.push({
        value: `bank_transaction:${b.id}`,
        label: `Sao kê ${b.reference_code || b.id.slice(0, 8)} - ${toVndInt(b.amount).toLocaleString('vi-VN')} đ - ${formatDateVn(b.transaction_date)}`,
      });
    }

    const isCashOrBank = targetKind === 'cash' || targetKind === 'bank';
    return {
      alert: baseAlert,
      dialogKind: 'assign_shop_source',
      dialogTitle: targetKind === 'einvoices'
        ? `Chọn sản phẩm cho hóa đơn (${totalAffectedCount})`
        : targetKind === 'bank'
          ? `Phân loại tiền vào ngân hàng (${totalAffectedCount})`
          : targetKind === 'sales'
            ? `Chọn sản phẩm cho chứng từ bán hàng (${totalAffectedCount})`
            : `Phân loại khoản thu (${totalAffectedCount})`,
      submitLabel: 'Lưu',
      problemSummary: isCashOrBank
        ? 'Chọn đúng bản chất khoản thu cho từng dòng: doanh thu bán hàng, chuyển nhầm, thu hộ, đặt cọc, góp vốn, hoàn tiền hoặc chờ đối chiếu.'
        : '',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: isCashOrBank ? '/admin/finance/cash/transactions' : '/admin/finance/cash/settings?tab=shops',
      nativeDialogRoute: targetKind === 'bank'
        ? '/admin/finance/cash/transactions?openBankSync=1&transferType=in'
        : targetKind === 'cash'
          ? '/admin/finance/cash/transactions?openCreate=1'
          : targetKind === 'sales'
            ? '/admin/finance/sales'
            : '/admin/finance/e-invoice/list',
      nativeDialogLabel: targetKind === 'bank'
        ? 'Mở Đồng bộ thu chi NH'
        : targetKind === 'cash'
          ? 'Mở Sổ Thu chi'
          : targetKind === 'sales'
            ? 'Mở Chứng từ bán hàng'
            : 'Mở danh sách Hóa đơn',
      affectedItems,
      totalAffectedCount,
      classificationOptions: isCashOrBank ? INFLOW_CLASSIFICATION_OPTIONS : undefined,
      existingEvidenceOptions,
      initialValues: {
        shopId: '',
        productId: '',
        targetKind,
      },
      fields: [
        { name: 'shopId', label: 'Chọn Nguồn thu', type: 'shop_select', required: true },
        { name: 'productId', label: 'Chọn Sản phẩm (khi không dùng mã thanh toán)', type: 'product_select', placeholder: 'Tự nhận theo mã thanh toán hoặc chọn sản phẩm' },
      ],
    };
  }

  if (code === 'EINVOICE_NON_SALES_INTERNAL') {
    const [einvs, allCashRows, internalTransferRows, existingEvidenceRows] = await Promise.all([
      dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted') ORDER BY issued_date DESC").all().catch(() => []),
      dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE status <> 'Đã hủy'").all().catch(() => []),
      dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_internal_transfers'").all().catch(() => []),
      dbConn.prepare('SELECT entity_type, entity_id FROM alert_evidence_attachments').all().catch(() => []),
    ]);
    const internalTransferIndex = buildInternalTransferIndex(internalTransferRows);
    const cashByIdMap = new Map(allCashRows.map((c) => [c.id, c]));
    const cashByBankMap = new Map();
    for (const c of allCashRows) {
      const sd = String(c.source_document || '');
      if (sd.startsWith('bank-tx:')) cashByBankMap.set(sd.slice('bank-tx:'.length).trim(), c);
    }
    const evidencedSet = new Set(existingEvidenceRows.map((ev) => `${ev.entity_type}:${ev.entity_id}`));
    const zeroAdjustedParentIds = new Set(
      einvs
        .filter((inv) => inv.parent_einvoice_id && (
          (inv.adjustment_type === 'adjust' && toVndInt(inv.total_amount) < 0)
          || (inv.adjustment_type === 'replace' && toVndInt(inv.total_amount) === 0)
        ))
        .map((inv) => String(inv.parent_einvoice_id).trim()),
    );
    const wrongRows = einvs.filter((e) => {
      if (toVndInt(e.total_amount) <= 0) return false;
      if (zeroAdjustedParentIds.has(String(e.id).trim())) return false;
      if (evidencedSet.has(`tax_hub_einvoice:${e.id}`)) return false;
      const linkedCash = cashByIdMap.get(String(e.cash_transaction_id || '').trim())
        || (e.bank_tx_id ? cashByBankMap.get(String(e.bank_tx_id).trim()) : null);
      if (linkedCash && isNonSalesOrInternalCash(linkedCash, internalTransferIndex)) return true;
      return Boolean(e.bank_tx_id && internalTransferIndex?.bankTxIds?.has(String(e.bank_tx_id).trim()));
    });
    const isRowReplacement = (inv) => {
      const prov = safeJsonParse(inv.provider_response_json, {});
      const docType = Number(prov?.data?.document_type ?? prov?.document_type ?? 0);
      return Boolean(
        (String(inv.parent_einvoice_id || '').trim() && String(inv.adjustment_type || '').trim() === 'replace')
        || docType === 4,
      );
    };
    const affectedItems = wrongRows.map((e) => {
      const linkedCash = cashByIdMap.get(String(e.cash_transaction_id || '').trim())
        || (e.bank_tx_id ? cashByBankMap.get(String(e.bank_tx_id).trim()) : null);
      const amt = toVndInt(e.total_amount);
      const isRep = isRowReplacement(e);
      const invCode = `HĐ ${e.invoice_series || ''}${e.invoice_number || e.reference_code}`;
      const searchToken = String(e.invoice_number || e.reference_code || '').trim();
      const directRoute = searchToken
        ? `/admin/finance/e-invoice/list?search=${encodeURIComponent(searchToken)}`
        : '/admin/finance/e-invoice/list';
      const actionVerb = isRep ? 'Thay thế về 0' : 'Điều chỉnh giảm về 0';
      return {
        id: `tax_hub_einvoice:${e.id}`,
        code: invCode,
        date: String(e.issued_date || today).slice(0, 10),
        party: linkedCash?.category || 'Chuyển tiền nội bộ / Không phải doanh thu',
        summary: `Phát hành nhầm cho ${linkedCash?.code || e.reference_code}`,
        issueText: isRep
          ? 'Hóa đơn thay thế chỉ xử lý tiếp bằng thay thế về 0 hoặc nộp Mẫu 04/SS-HĐĐT'
          : 'Không lập Đơn bán; nộp Mẫu 04/SS-HĐĐT hoặc lập hóa đơn điều chỉnh giảm về 0 rồi tải PDF xác nhận',
        amount: amt,
        status: isRep ? 'HĐ thay thế - Cần thay thế về 0' : 'Đã cấp mã CQT - Cần xử lý 04/SS',
        warningTag: 'Phát hành nhầm cho giao dịch không phải doanh thu',
        severity: 'blocker',
        entityType: 'tax_hub_einvoice',
        entityId: e.id,
        directRoute,
        label: `${invCode} - ${amt.toLocaleString('vi-VN')} đ - ${linkedCash?.category || 'Chuyển tiền nội bộ'}`,
        values: {
          einvoiceId: e.id,
          invoiceCode: invCode,
          referenceCode: e.reference_code || '',
          isReplacementInvoice: isRep,
          resolutionType: 'auto_adjust_zero',
          documentNumber: '',
          resolutionDate: today,
          note: `${actionVerb} do xuất nhầm cho ${linkedCash?.category || 'giao dịch không phải doanh thu'} (${linkedCash?.code || e.reference_code})`,
        },
        details: [
          { label: 'Số hóa đơn', value: `${invCode} (${e.reference_code})` },
          { label: 'Loại hóa đơn', value: isRep ? 'Hóa đơn thay thế (chỉ xử lý tiếp bằng thay thế)' : 'Hóa đơn gốc' },
          { label: 'Mã CQT', value: e.cqt_code || 'Đã cấp mã CQT' },
          { label: 'Ngày lập', value: String(e.issued_date || '').slice(0, 19) },
          { label: 'Giao dịch gốc đang gắn', value: `${linkedCash?.code || '-'} (${linkedCash?.category || 'Chuyển tiền nội bộ'})` },
          { label: 'Số tiền hóa đơn', value: `${amt.toLocaleString('vi-VN')} đ (thuế GTGT ${toVndInt(e.vat_amount).toLocaleString('vi-VN')} đ)` },
          { label: 'Hướng xử lý đúng luật', value: isRep
            ? 'Không lập Đơn bán hàng. Hệ thống sẽ gửi hóa đơn thay thế về 0 đ qua SePay (đúng quy định: hóa đơn thay thế chỉ thay thế tiếp, không điều chỉnh được) hoặc nộp Mẫu 04/SS-HĐĐT.'
            : 'Không lập Đơn bán hàng. Gửi Mẫu 04/SS-HĐĐT hoặc lập Hóa đơn điều chỉnh giảm về 0 trên cổng nhà cung cấp HĐĐT / Cổng Thuế điện tử.' },
        ],
      };
    });
    const allReplacement = wrongRows.length > 0 && wrongRows.every((e) => isRowReplacement(e));
    const anyReplacement = wrongRows.some((e) => isRowReplacement(e));
    const autoOptionLabel = allReplacement
      ? 'Tự động lập HĐ thay thế về 0 qua SePay'
      : anyReplacement
        ? 'Tự động xử lý về 0 qua SePay'
        : 'Tự động lập HĐ điều chỉnh giảm về 0 qua SePay';
    const autoSubmitLabel = allReplacement
      ? 'Thay thế về 0'
      : anyReplacement
        ? 'Xử lý về 0'
        : 'Điều chỉnh giảm về 0';
    const wrongIdSet = new Set(wrongRows.map((w) => w.id));
    const adjustmentOptions = einvs
      .filter((inv) => !wrongIdSet.has(inv.id) && wrongIdSet.has(String(inv.parent_einvoice_id || '').trim()))
      .slice(0, 50)
      .map((inv) => ({
        value: inv.id,
        label: `HĐ ${inv.invoice_series || ''}${inv.invoice_number || inv.reference_code} (${String(inv.issued_date || '').slice(0, 10)} - ${toVndInt(inv.total_amount).toLocaleString('vi-VN')} đ)`,
      }));
    const fields04ss = [
      {
        name: 'resolutionType',
        label: 'Cách xử lý',
        type: 'select',
        required: true,
        span: 2,
        options: [
          { value: 'auto_adjust_zero', label: autoOptionLabel },
          { value: 'einvoice_04ss_notice', label: 'Đã tự nộp Mẫu 04/SS-HĐĐT (tải PDF/XML lên)' },
          { value: 'einvoice_adjust_zero', label: 'Đã tự lập HĐ điều chỉnh / thay thế về 0 (tải PDF/XML lên)' },
        ],
      },
      ...(adjustmentOptions.length > 0 ? [{
        name: 'linkedAdjustmentInvoiceId',
        label: 'Chọn hóa đơn điều chỉnh / thay thế của hóa đơn này',
        type: 'select',
        span: 2,
        placeholder: 'Chọn hóa đơn liên quan',
        options: adjustmentOptions,
      }] : []),
      { name: 'documentNumber', label: 'Số giấy tờ', type: 'text', placeholder: 'Tự lấy theo tệp tải lên nếu để trống' },
      { name: 'resolutionDate', label: 'Ngày thực hiện', type: 'date', required: true },
      { name: 'note', label: 'Ghi chú / Lý do xử lý', type: 'text', span: 2 },
    ];
    return {
      alert: baseAlert,
      dialogKind: 'record_einvoice_04ss_evidence',
      dialogTitle: `Hóa đơn xuất nhầm cho giao dịch không phải doanh thu (${affectedItems.length})`,
      affectedItems,
      totalAffectedCount: affectedItems.length,
      submitLabel: autoSubmitLabel,
      problemSummary: allReplacement
        ? 'Hóa đơn thay thế đã cấp mã CQT nhưng giao dịch gốc không phải doanh thu. Bấm một lần để hệ thống tự gửi hóa đơn thay thế về 0 đ qua SePay.'
        : 'Hóa đơn đã cấp mã CQT nhưng giao dịch gốc không phải doanh thu bán hàng. Bấm một lần để hệ thống tự gửi chứng từ xử lý về 0 qua SePay.',
      howToResolve: allReplacement
        ? 'Chọn Tự động lập HĐ thay thế về 0 qua SePay rồi bấm lưu, không cần ra ngoài tải tệp.'
        : 'Chọn cách tự động qua SePay rồi bấm lưu, không cần ra ngoài tải tệp.',
      route: affectedItems.length === 1 && affectedItems[0].directRoute
        ? affectedItems[0].directRoute
        : '/admin/finance/e-invoice/list',
      initialValues: affectedItems[0]?.values || {
        resolutionType: 'auto_adjust_zero',
        documentNumber: '',
        resolutionDate: today,
        note: '',
      },
      fields: fields04ss,
    };
  }

  if (code === 'EINVOICE_DRAFT_PENDING_ISSUE') {
    const [einvs, allCashRows, allBankRows, internalTransferRows] = await Promise.all([
      dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status = 'draft' ORDER BY issued_date DESC, created_at DESC").all().catch(() => []),
      dbConn.prepare("SELECT id, code, category, note, source_document, reference, status FROM finance_cash_transactions WHERE status <> 'Đã hủy'").all().catch(() => []),
      dbConn.prepare('SELECT id, reference_code, transaction_date, amount, content FROM tax_hub_bank_transactions').all().catch(() => []),
      dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_internal_transfers'").all().catch(() => []),
    ]);
    const internalTransferIndex = buildInternalTransferIndex(internalTransferRows);
    const cashByIdMap = new Map(allCashRows.map((c) => [c.id, c]));
    const bankByIdMap = new Map(allBankRows.map((b) => [b.id, b]));
    const cashByBankMap = new Map();
    for (const c of allCashRows) {
      const sd = String(c.source_document || '');
      if (sd.startsWith('bank-tx:')) cashByBankMap.set(sd.slice('bank-tx:'.length).trim(), c);
    }
    const readyDrafts = einvs.filter((e) => {
      if (toVndInt(e.total_amount) <= 0 || e.parent_einvoice_id) return false;
      const hasPaid = Boolean((e.cash_transaction_id && cashByIdMap.has(e.cash_transaction_id)) || (e.bank_tx_id && bankByIdMap.has(e.bank_tx_id)));
      if (!hasPaid || !String(e.shop_id || '').trim()) return false;
      const linkedCash = cashByIdMap.get(String(e.cash_transaction_id || '').trim())
        || (e.bank_tx_id ? cashByBankMap.get(String(e.bank_tx_id).trim()) : null);
      if (linkedCash && isNonSalesOrInternalCash(linkedCash, internalTransferIndex)) return false;
      if (e.bank_tx_id && internalTransferIndex?.bankTxIds?.has(String(e.bank_tx_id).trim())) return false;
      const buyer = safeJsonParse(e.buyer_json, {});
      if (detectPaymentIntermediaryBuyer(buyer?.name || '').isIntermediary) return false;
      const items = safeJsonParse(e.items_json, []);
      const first = Array.isArray(items) && items[0] ? items[0] : {};
      const itemNorm = String(first.item_name || first.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
      if (['', 'dich vu cong nghe thong tin', 'hang hoa, dich vu', 'hang hoa dich vu', 'dich vu so', 'wallet_topup', 'dv01'].includes(itemNorm)) return false;
      return true;
    });
    const affectedItems = readyDrafts.slice(0, 2000).map((e) => {
      const buyer = safeJsonParse(e.buyer_json, {});
      const items = safeJsonParse(e.items_json, []);
      const first = Array.isArray(items) && items[0] ? items[0] : {};
      const amt = toVndInt(e.total_amount);
      const itemName = normalizeText(first.item_name || first.name || 'Hàng hóa, dịch vụ');
      const draftSearchToken = String(e.reference_code || '').trim();
      const directRoute = draftSearchToken
        ? `/admin/finance/e-invoice/list?status=draft&search=${encodeURIComponent(draftSearchToken)}`
        : '/admin/finance/e-invoice/list?status=draft';
      return {
        id: `tax_hub_einvoice:${e.id}`,
        code: e.reference_code || e.id.slice(0, 10),
        docLines: [e.reference_code || e.id.slice(0, 10)],
        date: String(e.issued_date || e.created_at || today).slice(0, 10),
        party: normalizeText(buyer?.name || DEFAULT_CONSUMER_BUYER_NAME),
        summary: itemName,
        amount: amt,
        status: 'Bản nháp',
        evidenceSummary: e.bank_tx_id ? 'Đã có sao kê' : 'Đã thu tiền',
        entityType: 'tax_hub_einvoice',
        entityId: e.id,
        directRoute,
        label: `${e.reference_code} - ${amt.toLocaleString('vi-VN')} đ - ${itemName}`,
        details: [
          { label: 'Mã tham chiếu', value: e.reference_code || '-' },
          { label: 'Ngày chứng từ', value: formatDateVn(e.issued_date || e.created_at) },
          { label: 'Người mua', value: normalizeText(buyer?.name || DEFAULT_CONSUMER_BUYER_NAME) },
          { label: 'Hàng hóa, dịch vụ', value: `${itemName} (VAT ${Number(e.vat_rate || 0)}%)` },
          { label: 'Tổng thanh toán', value: `${amt.toLocaleString('vi-VN')} đ (thuế ${toVndInt(e.vat_amount).toLocaleString('vi-VN')} đ)` },
        ],
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'navigate_invoice_review',
      dialogTitle: `Bản nháp hóa đơn đã thu tiền chờ phát hành (${readyDrafts.length})`,
      affectedItems,
      totalAffectedCount: readyDrafts.length,
      submitLabel: 'Mở danh sách để phát hành HĐĐT',
      problemSummary: 'Các bản nháp này đã có tiền vào và đủ thông tin sản phẩm, cần phát hành hóa đơn điện tử kịp thời điểm theo quy định.',
      howToResolve: 'Mở danh sách Bản nháp hóa đơn để kiểm tra và phát hành gửi cơ quan thuế.',
      route: '/admin/finance/e-invoice/list?status=draft',
      initialValues: {},
      fields: [],
    };
  }

  // 3. Missing Sales Order / Revenue Evidence — STRICTLY FILTER OUT ALREADY-LINKED & ALREADY-EVIDENCED ROWS!
  if (['CASH_IN_WITHOUT_SALES_ORDER', 'EINVOICE_WITHOUT_SALES_ORDER', 'BANK_IN_WITHOUT_CASH_OR_ORDER', 'STOCK_MOVEMENT_WITHOUT_ORDER'].includes(code)) {
    const [activeLinks, activeSaleDocs, issuedEinvs, existingEvidenceRows] = await Promise.all([
      dbConn.prepare("SELECT source_type, source_id, target_type, target_id, link_type FROM document_links WHERE status = 'active'").all().catch(() => []),
      dbConn.prepare("SELECT id, code, document_date, partner_name, amount FROM finance_documents WHERE document_type IN ('sale', 'invoice') AND status <> 'Đã hủy' ORDER BY document_date DESC").all().catch(() => []),
      dbConn.prepare("SELECT id, invoice_number, reference_code, bank_tx_id, cash_transaction_id FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted')").all().catch(() => []),
      dbConn.prepare('SELECT entity_type, entity_id FROM alert_evidence_attachments').all().catch(() => []),
    ]);
    const saleDocIdSet = new Set(activeSaleDocs.map((d) => d.id));
    const issuedEinvIdSet = new Set(issuedEinvs.map((e) => e.id));
    const issuedBankIds = new Set(issuedEinvs.map((e) => normalizeText(e.bank_tx_id)).filter(Boolean));
    const issuedCashIds = new Set(issuedEinvs.map((e) => normalizeText(e.cash_transaction_id)).filter(Boolean));
    const evidencedSet = new Set(existingEvidenceRows.map((ev) => `${ev.entity_type}:${ev.entity_id}`));
    const linkedSaleEntities = new Set();
    const linkedEinvEntities = new Set();
    for (const l of activeLinks) {
      if (saleDocIdSet.has(l.source_id)) linkedSaleEntities.add(`${l.target_type}:${l.target_id}`);
      if (saleDocIdSet.has(l.target_id)) linkedSaleEntities.add(`${l.source_type}:${l.source_id}`);
      if (issuedEinvIdSet.has(l.source_id)) linkedEinvEntities.add(`${l.target_type}:${l.target_id}`);
      if (issuedEinvIdSet.has(l.target_id)) linkedEinvEntities.add(`${l.source_type}:${l.source_id}`);
    }

    const affectedItems = [];
    let totalAffectedCount = 0;

    if (code === 'CASH_IN_WITHOUT_SALES_ORDER') {
      const [rows, internalTransferRows, activeShopsCntRow] = await Promise.all([
        dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Thu' AND status = 'Đã hoàn thành' ORDER BY transaction_date DESC").all().catch(() => []),
        dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_internal_transfers'").all().catch(() => []),
        dbConn.prepare("SELECT COUNT(*) AS cnt FROM shop_sources WHERE status <> 'inactive'").get().catch(() => ({ cnt: 0 })),
      ]);
      const internalTransferIndex = buildInternalTransferIndex(internalTransferRows);
      const hasActiveShopSources = Number(activeShopsCntRow?.cnt || 0) > 0;
      const unresolved = rows.filter((c) => {
        if (isNonSalesOrInternalCash(c, internalTransferIndex)) return false;
        if (evidencedSet.has(`cash_transaction:${c.id}`)) return false;
        if (hasActiveShopSources && !String(c.shop_id || '').trim() && (!c.allocations_json || c.allocations_json === '[]')) return false;
        const sd = String(c.source_document || '');
        const bankIdFromSrc = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length) : '';
        const hasSrcSale = Boolean(sd && !sd.startsWith('bank-tx:') && !sd.startsWith('einvoice:'));
        const hasSale = hasSrcSale || linkedSaleEntities.has(`cash_transaction:${c.id}`);
        const hasEinv = sd.startsWith('einvoice:') || issuedCashIds.has(c.id) || (bankIdFromSrc && issuedBankIds.has(bankIdFromSrc)) || linkedEinvEntities.has(`cash_transaction:${c.id}`);
        if (toVndInt(c.amount) >= 20_000_000) return !hasSale;
        return !hasSale && !hasEinv;
      });
      totalAffectedCount = unresolved.length;
      for (const c of unresolved.slice(0, 2000)) {
        const amt = toVndInt(c.amount);
        const rawParty = normalizeText(c.counterparty || c.payer_name || DEFAULT_CONSUMER_BUYER_NAME);
        const safeParty = sanitizeIntermediaryBuyerForPrefill(rawParty);
        const inter = detectPaymentIntermediaryBuyer(rawParty);
        const cashCode = c.code || c.id.slice(0, 10);
        affectedItems.push({
          id: `cash_transaction:${c.id}`,
          code: cashCode,
          docLines: [cashCode],
          date: String(c.transaction_date || today).slice(0, 10),
          party: rawParty,
          summary: normalizeText(c.note || c.category || 'Khoản thu'),
          issueText: inter.isIntermediary ? `Ghi nhầm ví "${rawParty}"` : '',
          fixPreview: '',
          amount: amt,
          status: '',
          warningTag: inter.isIntermediary ? `Ghi nhầm ${inter.matchedProvider}` : '',
          severity: inter.isIntermediary ? 'error' : 'warning',
          evidenceSummary: c.source_document?.startsWith('bank-tx:') ? 'Có sao kê' : '',
          entityType: 'cash_transaction',
          entityId: c.id,
          label: `${cashCode} - ${amt.toLocaleString('vi-VN')} đ - ${formatDateVn(c.transaction_date)} - ${rawParty}`,
          details: [
            { label: 'Mã phiếu thu', value: cashCode },
            { label: 'Ngày thu tiền', value: formatDateVn(c.transaction_date) },
            { label: 'Số tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Khách hàng đang ghi', value: inter.isIntermediary ? `${rawParty} (hệ thống tự đổi thành "${DEFAULT_CONSUMER_BUYER_NAME}")` : rawParty },
            { label: 'Mục thu', value: c.category || '-' },
            { label: 'Nội dung chuyển khoản / Ghi chú', value: c.note || '-' },
          ],
          values: {
            sourceEntityType: 'cash_transaction',
            sourceEntityId: c.id,
            classification: c.shop_id ? 'sale' : '',
            code: `DBH-${String(c.transaction_date || today).slice(0, 10).replace(/-/g, '')}-${shortToken()}`,
            docDate: String(c.transaction_date || today).slice(0, 10),
            partnerName: safeParty,
            amount: amt,
            shopId: c.shop_id || '',
            description: normalizeText(c.note || `Đơn bán hàng từ phiếu thu ${cashCode}`),
          },
        });
      }
    } else if (code === 'EINVOICE_WITHOUT_SALES_ORDER') {
      const [rows, cashBankRows, allCashRows, internalTransferRows] = await Promise.all([
        dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted') ORDER BY issued_date DESC").all().catch(() => []),
        dbConn.prepare("SELECT id, source_document FROM finance_cash_transactions WHERE status <> 'Đã hủy' AND source_document LIKE 'bank-tx:%'").all().catch(() => []),
        dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE status <> 'Đã hủy'").all().catch(() => []),
        dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_internal_transfers'").all().catch(() => []),
      ]);
      const internalTransferIndex = buildInternalTransferIndex(internalTransferRows);
      const cashByIdMap = new Map(allCashRows.map((c) => [c.id, c]));
      const cashByBankMap = new Map();
      const cashIdByBankTx = new Map();
      for (const cb of cashBankRows) {
        const bId = String(cb.source_document || '').slice('bank-tx:'.length).trim();
        if (bId && !cashIdByBankTx.has(bId)) cashIdByBankTx.set(bId, cb.id);
        if (bId && cashByIdMap.has(cb.id)) cashByBankMap.set(bId, cashByIdMap.get(cb.id));
      }
      const unresolved = rows.filter((e) => {
        if (evidencedSet.has(`tax_hub_einvoice:${e.id}`)) return false;
        if (linkedSaleEntities.has(`tax_hub_einvoice:${e.id}`)) return false;
        const linkedCash = cashByIdMap.get(String(e.cash_transaction_id || '').trim())
          || (e.bank_tx_id ? cashByBankMap.get(String(e.bank_tx_id).trim()) : null);
        if (linkedCash && isNonSalesOrInternalCash(linkedCash, internalTransferIndex)) return false;
        if (e.bank_tx_id && internalTransferIndex?.bankTxIds?.has(String(e.bank_tx_id).trim())) return false;
        const buyer = safeJsonParse(e.buyer_json, {});
        const isB2BOrLarge = Boolean(normalizeText(buyer?.taxCode)) || buyer?.type === 'organization' || toVndInt(e.total_amount) >= 20_000_000;
        const isSelfIssuedErp = String(e.app_code || '').trim().toLowerCase() === 'erp';
        return isB2BOrLarge || isSelfIssuedErp;
      });
      totalAffectedCount = unresolved.length;
      for (const e of unresolved.slice(0, 2000)) {
        const buyer = safeJsonParse(e.buyer_json, {});
        const items = safeJsonParse(e.items_json, []);
        const first = Array.isArray(items) && items[0] ? items[0] : {};
        const amt = toVndInt(e.total_amount);
        const subAmt = toVndInt(e.subtotal_amount || 0);
        const vatAmt = toVndInt(e.vat_amount || 0);
        const vatRate = Number(e.vat_rate || 0);
        const rawBuyer = normalizeText(buyer.name || DEFAULT_CONSUMER_BUYER_NAME);
        const safeBuyer = sanitizeIntermediaryBuyerForPrefill(rawBuyer);
        const inter = detectPaymentIntermediaryBuyer(rawBuyer);
        const itemName = normalizeText(first.item_name || first.name || '');
        const linkedCashId = String(e.cash_transaction_id || '').trim()
          || (e.bank_tx_id ? String(cashIdByBankTx.get(String(e.bank_tx_id).trim()) || '') : '');
        affectedItems.push({
          id: `tax_hub_einvoice:${e.id}`,
          code: `HĐ ${e.invoice_series || ''}${e.invoice_number || e.reference_code}`,
          date: String(e.issued_date || today).slice(0, 10),
          party: rawBuyer,
          summary: itemName || `Hóa đơn ${e.invoice_number || e.reference_code}`,
          amount: amt,
          status: 'Đã xuất hóa đơn',
          warningTag: inter.isIntermediary ? `Sai người mua - ${inter.matchedProvider}` : 'Chưa gắn đơn bán hàng',
          severity: inter.isIntermediary ? 'error' : 'warning',
          evidenceSummary: e.invoice_number ? `Hóa đơn số ${e.invoice_number}` : '',
          entityType: 'tax_hub_einvoice',
          entityId: e.id,
          label: `HĐ ${e.invoice_number || e.reference_code} - ${amt.toLocaleString('vi-VN')} đ - ${String(e.issued_date || '').slice(0, 10)} - ${rawBuyer}`,
          details: [
            { label: 'Số hóa đơn', value: `${e.invoice_series || ''}${e.invoice_number || e.reference_code}` },
            { label: 'Ngày lập', value: String(e.issued_date || '').slice(0, 19) },
            { label: 'Người mua', value: `${rawBuyer}${buyer.taxCode ? ` (MST: ${buyer.taxCode})` : ''}` },
            { label: 'Hàng hóa, dịch vụ', value: `${itemName} (Thuế ${vatRate}%)` },
            { label: 'Tổng tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
          ],
          values: {
            sourceEntityType: 'tax_hub_einvoice',
            sourceEntityId: e.id,
            sourceEinvoiceId: e.id,
            sourceBankTxId: String(e.bank_tx_id || ''),
            sourceCashId: linkedCashId,
            code: `DBH-${String(e.issued_date || today).slice(0, 10).replace(/-/g, '')}-${String(e.invoice_number || shortToken())}`,
            docDate: String(e.issued_date || today).slice(0, 10),
            partnerName: safeBuyer,
            taxCode: normalizeText(buyer.taxCode || ''),
            amount: amt,
            subtotalAmount: subAmt > 0 ? subAmt : Math.max(0, amt - vatAmt),
            vatRate,
            vatAmount: vatAmt,
            shopId: e.shop_id || '',
            description: normalizeText(itemName || `Đơn bán hàng cho hóa đơn ${e.invoice_number || e.reference_code}`),
          },
        });
      }
    } else if (code === 'BANK_IN_WITHOUT_CASH_OR_ORDER') {
      const linkedCashBankIds = await loadBankCashVouchers(dbConn);
      const rows = await dbConn.prepare("SELECT * FROM tax_hub_bank_transactions WHERE LOWER(COALESCE(transfer_type, '')) = 'in' ORDER BY transaction_date DESC").all().catch(() => []);
      const unresolved = rows.filter((b) => !linkedCashBankIds.has(b.id) && !b.matched_event_id && !evidencedSet.has(`bank_transaction:${b.id}`));
      totalAffectedCount = unresolved.length;
      for (const b of unresolved.slice(0, 2000)) {
        const amt = toVndInt(b.amount);
        const rawParty = normalizeText(b.counterparty_name || DEFAULT_CONSUMER_BUYER_NAME);
        const safeParty = sanitizeIntermediaryBuyerForPrefill(rawParty);
        const inter = detectPaymentIntermediaryBuyer(rawParty);
        affectedItems.push({
          id: `bank_transaction:${b.id}`,
          code: b.reference_code || b.provider_tx_id || b.id.slice(0, 10),
          date: String(b.transaction_date || today).slice(0, 10),
          party: rawParty,
          summary: normalizeText(b.content || 'Tiền vào ngân hàng'),
          amount: amt,
          status: 'Chưa ghi vào sổ thu',
          warningTag: inter.isIntermediary ? `Ví thanh toán - ${inter.matchedProvider}` : 'Chưa ghi thu tiền',
          severity: inter.isIntermediary ? 'error' : 'warning',
          evidenceSummary: 'Có sao kê ngân hàng',
          entityType: 'bank_transaction',
          entityId: b.id,
          label: `${b.reference_code || b.id.slice(0, 8)} - ${amt.toLocaleString('vi-VN')} đ - ${String(b.transaction_date || '').slice(0, 10)}`,
          details: [
            { label: 'Mã giao dịch', value: b.reference_code || b.provider_tx_id || b.id },
            { label: 'Ngày', value: String(b.transaction_date || '').slice(0, 19) },
            { label: 'Số tiền vào', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Người chuyển', value: rawParty },
            { label: 'Nội dung chuyển khoản', value: b.content || '-' },
          ],
          values: {
            sourceEntityType: 'bank_transaction',
            sourceEntityId: b.id,
            code: `DBH-${String(b.transaction_date || today).slice(0, 10).replace(/-/g, '')}-${shortToken()}`,
            docDate: String(b.transaction_date || today).slice(0, 10),
            partnerName: safeParty,
            amount: amt,
            shopId: b.shop_id || '',
            description: normalizeText(b.content || `Đơn bán hàng từ sao kê ${b.reference_code || ''}`),
          },
        });
      }
    }

    const linkedSaleDocIds = new Set();
    const saleDocLinks = await dbConn.prepare("SELECT source_type, source_id, target_type, target_id FROM document_links WHERE status = 'active'").all().catch(() => []);
    for (const dl of saleDocLinks) {
      if (dl.source_type === 'finance_document' && (dl.target_type === 'cash_transaction' || dl.target_type === 'bank_transaction')) linkedSaleDocIds.add(dl.source_id);
      if (dl.target_type === 'finance_document' && (dl.source_type === 'cash_transaction' || dl.source_type === 'bank_transaction')) linkedSaleDocIds.add(dl.target_id);
    }
    const existingEvidenceOptions = activeSaleDocs
      .filter((d) => !linkedSaleDocIds.has(d.id))
      .slice(0, 30)
      .map((d) => ({
        value: `finance_document:${d.id}`,
        label: `Đơn bán ${d.code} - ${toVndInt(d.amount).toLocaleString('vi-VN')} đ - ${d.partner_name || ''}`,
      }));

    const fallbackVals = {
      sourceEntityType: '',
      sourceEntityId: '',
      code: `DBH-${today.replace(/-/g, '')}-${shortToken()}`,
      docDate: today,
      partnerName: DEFAULT_CONSUMER_BUYER_NAME,
      amount: Math.max(1000, toVndInt(alertRow.expected_amount || alertRow.variance_amount || 0)),
      shopId: '',
      description: alertRow.title,
    };
    const isCashOrBankInflow = code === 'CASH_IN_WITHOUT_SALES_ORDER' || code === 'BANK_IN_WITHOUT_CASH_OR_ORDER';
    return {
      alert: baseAlert,
      dialogKind: 'create_sales_order',
      dialogTitle: isCashOrBankInflow ? `Xử lý khoản thu chưa có chứng từ (${totalAffectedCount})` : `Tạo Đơn bán hàng (${totalAffectedCount})`,
      submitLabel: isCashOrBankInflow ? 'Lưu xử lý' : 'Tạo Đơn bán hàng',
      problemSummary: isCashOrBankInflow
        ? 'Các khoản thu này chưa có hóa đơn hoặc đơn bán. Bạn có thể phân loại lại (chuyển nhầm, thu hộ, góp vốn, hoàn tiền, đặt cọc...) hoặc lập Đơn bán hàng.'
        : 'Các khoản thu dưới đây chưa có hóa đơn hoặc đơn bán hàng.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/sales/orders',
      nativeDialogRoute: '/admin/finance/sales/orders?openCreate=1',
      nativeDialogLabel: 'Mở form Chứng từ bán hàng',
      affectedItems,
      totalAffectedCount,
      classificationOptions: isCashOrBankInflow ? INFLOW_CLASSIFICATION_OPTIONS : undefined,
      existingEvidenceOptions,
      initialValues: affectedItems[0]?.values || fallbackVals,
      fields: [
        { name: 'code', label: 'Số đơn bán hàng', type: 'text', required: true },
        { name: 'docDate', label: 'Ngày bán', type: 'date', required: true },
        { name: 'partnerName', label: 'Tên khách hàng', type: 'text', required: true, placeholder: DEFAULT_CONSUMER_BUYER_NAME },
        { name: 'amount', label: 'Số tiền (VND)', type: 'number', required: true },
        { name: 'shopId', label: 'Nguồn thu', type: 'shop_select' },
        { name: 'productId', label: 'Sản phẩm / Dịch vụ', type: 'product_select', placeholder: 'Chọn sản phẩm nếu không có mã thanh toán' },
        { name: 'description', label: 'Nội dung bán hàng', type: 'text', span: 2 },
      ],
    };
  }

  // 3B. Classify Purchase Purpose (PURCHASE_PURPOSE_MISSING) — dedicated modal, NEVER lumped into Purchase Invoice upload!
  if (code === 'PURCHASE_PURPOSE_MISSING') {
    const [activeLinks, rows] = await Promise.all([
      dbConn.prepare("SELECT source_type, source_id, target_type, target_id, link_type FROM document_links WHERE status = 'active'").all().catch(() => []),
      dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy' AND amount > 0 ORDER BY transaction_date DESC").all().catch(() => []),
    ]);
    const linkedUsageIds = new Set();
    for (const l of activeLinks) {
      if (l.source_type === 'cash_transaction' && ['asset_acquisition', 'source_to_target', 'order_to_invoice'].includes(l.link_type)) {
        linkedUsageIds.add(l.source_id);
      }
      if (l.target_type === 'cash_transaction' && ['asset_acquisition', 'order_to_invoice'].includes(l.link_type)) {
        linkedUsageIds.add(l.target_id);
      }
    }
    const ASSET_OR_GOODS_RE = /(thiết bị|máy móc|linh kiện|công cụ|dụng cụ|máy tính|laptop|màn hình|máy in|máy photocopy|máy lạnh|điều hòa|tủ lạnh|bàn ghế|nội thất|camera|server|máy chủ|ram|ssd|nvme|cpu|card đồ họa|switch|xe máy|ô tô|xe tải|xe nâng|máy phát điện|máy nén|máy cắt|máy hàn|máy đóng gói|máy pos|máy quét|máy chiếu|phụ tùng|dây chuyền)/i;
    const unresolved = rows.filter((c) => {
      const desc = `${c.category || ''} ${c.note || ''}`;
      if (!ASSET_OR_GOODS_RE.test(desc)) return false;
      if (linkedUsageIds.has(c.id)) return false;
      const hasPurposeTag = Boolean(String(c.purchase_purpose || '').trim() || c.department || (c.source_document && !c.source_document.startsWith('bank-tx:')));
      return !hasPurposeTag;
    });
    const totalAffectedCount = unresolved.length;
    const affectedItems = unresolved.slice(0, 1000).map((c) => {
      const amt = toVndInt(c.amount);
      const suggestedPurpose = amt >= 30_000_000 ? 'fixed_asset' : amt >= 2_000_000 ? 'tool_supply' : 'business_expense';
      const cashCode = c.code || c.id.slice(0, 10);
      const cleanSupplier = inferRealSupplierName(c.counterparty, c.note);
      return {
        id: `cash_transaction:${c.id}`,
        code: cashCode,
        docLines: [cashCode],
        date: String(c.transaction_date || today).slice(0, 10),
        party: cleanSupplier || '',
        summary: normalizeText(c.note || c.category || 'Khoản chi mua tài sản, thiết bị'),
        issueText: amt >= 30_000_000 ? 'Từ 30 triệu - đủ điều kiện xét TSCĐ (TT 45/2013)' : 'Dưới 30 triệu - chọn CCDC (TK 153/242), hàng hóa (TK 156) hoặc chi phí (TK 642)',
        fixPreview: '',
        amount: amt,
        status: '',
        warningTag: amt >= 30_000_000 ? 'Từ 30 triệu (xét TSCĐ)' : 'Dưới 30 triệu (CCDC / Chi phí)',
        severity: 'warning',
        evidenceSummary: c.source_document?.startsWith('bank-tx:') ? 'Có sao kê' : '',
        entityType: 'cash_transaction',
        entityId: c.id,
        label: `${cashCode} - ${amt.toLocaleString('vi-VN')} đ - ${formatDateVn(c.transaction_date)} - ${c.note || c.category || ''}`,
        details: [
          { label: 'Mã phiếu chi', value: cashCode },
          { label: 'Ngày chi tiền', value: formatDateVn(c.transaction_date) },
          { label: 'Số tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
          { label: 'Đối tượng nhận tiền', value: cleanSupplier || '-' },
          { label: 'Nội dung chi', value: c.note || c.category || '-' },
          { label: 'Quy chuẩn kế toán VN', value: amt >= 30_000_000 ? 'Từ 30.000.000 đ trở lên: đủ ngưỡng ghi nhận Tài sản cố định (TT 45/2013/TT-BTC)' : 'Dưới 30.000.000 đ: KHÔNG được ghi TSCĐ TK 211 (TT 45/2013/TT-BTC), chọn CCDC (TK 153/242), Hàng hóa (TK 156) hoặc Chi phí (TK 642)' },
        ],
        values: {
          sourceEntityType: 'cash_transaction',
          sourceEntityId: c.id,
          purpose: suggestedPurpose,
          department: normalizeText(c.department || ''),
          note: normalizeText(c.note || ''),
        },
      };
    });

    return {
      alert: baseAlert,
      dialogKind: 'classify_purchase_purpose',
      dialogTitle: `Phân loại mục đích khoản chi (${totalAffectedCount})`,
      submitLabel: 'Lưu mục đích chi',
      problemSummary: 'Chọn mục đích sử dụng theo Thông tư 99/2025 và Thông tư 45/2013/TT-BTC để hạch toán đúng tài khoản.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/cash/transactions',
      affectedItems,
      totalAffectedCount,
      initialValues: affectedItems[0]?.values || {
        sourceEntityType: alertRow.entity_type,
        sourceEntityId: alertRow.entity_id,
        purpose: 'tool_supply',
        department: '',
        note: '',
      },
      fields: [
        {
          name: 'purpose',
          label: 'Mục đích sử dụng và tài khoản hạch toán',
          type: 'select',
          required: true,
          span: 2,
          options: [
            { value: 'tool_supply', label: 'Công cụ dụng cụ dưới 30 triệu phân bổ nhiều kỳ (TK 153 / 242)' },
            { value: 'business_expense', label: 'Chi phí vận hành, sửa chữa dùng ngay trong kỳ (TK 642 / 641)' },
            { value: 'inventory', label: 'Mua hàng hóa, vật tư nhập kho để bán lại (TK 156 / 152)' },
            { value: 'fixed_asset', label: 'Tài sản cố định từ 30 triệu và dùng trên 1 năm (TK 211 - TT 45/2013)' },
            { value: 'personal_non_deductible', label: 'Chi không phục vụ sản xuất kinh doanh (loại trừ thuế TNDN)' },
          ],
        },
        { name: 'department', label: 'Bộ phận sử dụng', type: 'department_select' },
        { name: 'note', label: 'Ghi chú bổ sung', type: 'text', placeholder: 'Ghi chú bộ phận nhận hoặc mục đích sử dụng' },
      ],
    };
  }

  // 4. Missing Purchase Order / Input VAT Invoice Evidence — STRICTLY FILTER OUT ALREADY-LINKED & ALREADY-EVIDENCED ROWS!
  if (['CASH_OUT_WITHOUT_PURCHASE_DOC', 'PURCHASE_REQUEST_WITHOUT_PO'].includes(code)) {
    const [activeLinks, purchaseDocs, inputEinvs, existingEvidenceRows] = await Promise.all([
      dbConn.prepare("SELECT source_type, source_id, target_type, target_id FROM document_links WHERE status = 'active'").all().catch(() => []),
      dbConn.prepare("SELECT id, code, partner_name, amount FROM finance_documents WHERE document_type IN ('purchase', 'bill') AND status <> 'Đã hủy'").all().catch(() => []),
      dbConn.prepare("SELECT id, invoice_number, invoice_series, seller_name, seller_tax_code, total_amount, invoice_date, bank_tx_id, cash_transaction_id FROM finance_input_einvoices WHERE status <> 'cancelled' ORDER BY invoice_date DESC").all().catch(() => []),
      dbConn.prepare('SELECT entity_type, entity_id FROM alert_evidence_attachments').all().catch(() => []),
    ]);
    const purchIdSet = new Set([...purchaseDocs.map((d) => d.id), ...inputEinvs.map((ii) => ii.id)]);
    const directInputCashIds = new Set(inputEinvs.filter((ii) => ii.cash_transaction_id).map((ii) => String(ii.cash_transaction_id).trim()));
    const directInputBankIds = new Set(inputEinvs.filter((ii) => ii.bank_tx_id).map((ii) => String(ii.bank_tx_id).trim()));
    const linkedCashOutIds = new Set();
    for (const l of activeLinks) {
      if (purchIdSet.has(l.source_id) && l.target_type === 'cash_transaction') linkedCashOutIds.add(l.target_id);
      if (purchIdSet.has(l.target_id) && l.source_type === 'cash_transaction') linkedCashOutIds.add(l.source_id);
    }
    const evidencedSet = new Set(existingEvidenceRows.map((ev) => `${ev.entity_type}:${ev.entity_id}`));

    const affectedItems = [];
    let totalAffectedCount = 0;

    if (code === 'PURCHASE_REQUEST_WITHOUT_PO') {
      const prs = await dbConn.prepare("SELECT * FROM finance_documents WHERE document_type = 'purchase' AND LOWER(subtype) LIKE '%yêu cầu%' AND status <> 'Đã hủy' ORDER BY document_date DESC").all().catch(() => []);
      totalAffectedCount = prs.length;
      for (const pr of prs.slice(0, 500)) {
        const amt = toVndInt(pr.amount);
        const limit = resolveNonCashThreshold(pr.document_date).amount;
        affectedItems.push({
          id: `finance_document:${pr.id}`,
          code: pr.code,
          date: String(pr.document_date || today).slice(0, 10),
          party: normalizeText(pr.partner_name || 'Chưa rõ NCC'),
          summary: normalizeText(pr.description || 'Đề nghị mua sắm'),
          amount: amt,
          status: pr.status || 'Chờ lập ĐMH',
          warningTag: amt >= limit ? `Từ ${limit.toLocaleString('vi-VN')} đ - Kiểm tra chứng từ thanh toán` : 'Thiếu Đơn mua hàng',
          severity: amt >= limit ? 'error' : 'warning',
          entityType: 'finance_document',
          entityId: pr.id,
          label: `${pr.code} - ${amt.toLocaleString('vi-VN')} đ - ${pr.partner_name || 'Nhà cung cấp'}`,
          values: {
            sourceEntityType: 'finance_document',
            sourceEntityId: pr.id,
            code: `DMH-${String(pr.document_date || today).slice(0, 10).replace(/-/g, '')}-${shortToken()}`,
            docDate: String(pr.document_date || today).slice(0, 10),
            partnerName: normalizeText(pr.partner_name || ''),
            amount: amt,
            purpose: 'business_expense',
            description: normalizeText(pr.description || `Đơn mua hàng từ yêu cầu ${pr.code}`),
          },
        });
      }
    } else {
      const [rows, bankRowsAll] = await Promise.all([
        dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status = 'Đã hoàn thành' AND amount > 0 ORDER BY transaction_date DESC").all().catch(() => []),
        dbConn.prepare('SELECT id, reference_code, content, flags_json FROM tax_hub_bank_transactions').all().catch(() => []),
      ]);
      const bankById = new Map(bankRowsAll.map((b) => [b.id, b]));
      const unresolved = rows.filter((c) => {
        if (!needsPurchaseEvidence(c) || evidencedSet.has(`cash_transaction:${c.id}`) || linkedCashOutIds.has(c.id)) return false;
        if (isForeignContractorOutflow(c, bankById)) return false;
        const sd = String(c.source_document || '');
        const bId = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '';
        if (directInputCashIds.has(c.id) || (bId && directInputBankIds.has(bId))) return false;
        return true;
      });
      totalAffectedCount = unresolved.length;
      for (const c of unresolved.slice(0, 2000)) {
        const amt = toVndInt(c.amount);
        const limit = resolveNonCashThreshold(c.transaction_date).amount;
        const atLimit = amt >= limit;
        const cleanSupplier = inferRealSupplierName(c.counterparty, c.note);
        const defaultPurpose = c.purchase_purpose
          || (amt >= 30_000_000 && /(thiết bị|máy móc|linh kiện|máy tính|server|máy chủ|xe|dây chuyền)/i.test(String(c.note || ''))
            ? 'fixed_asset'
            : /(ssd|main|x99|linh kien|may tinh|nguon|cpu|ram|server|laptop|thiết bị|máy móc|công cụ)/i.test(String(c.note || ''))
              ? 'tool_supply'
              : 'business_expense');
        const cashCode = c.code || c.id.slice(0, 10);
        const atLimitText = c.source === 'petty'
          ? `Tiền mặt từ ${limit.toLocaleString('vi-VN')} đ - Kiểm tra điều kiện thanh toán không dùng tiền mặt`
          : `Từ ${limit.toLocaleString('vi-VN')} đ (đã chuyển khoản) - Cần hóa đơn GTGT hợp lệ`;
        affectedItems.push({
          id: `cash_transaction:${c.id}`,
          code: cashCode,
          docLines: [cashCode],
          date: String(c.transaction_date || today).slice(0, 10),
          party: cleanSupplier || '',
          summary: normalizeText(c.note || c.category || 'Khoản chi mua hàng'),
          issueText: atLimit ? atLimitText : '',
          fixPreview: '',
          amount: amt,
          status: '',
          warningTag: atLimit ? (c.source === 'petty' ? 'Kiểm tra chứng từ thanh toán' : 'Cần HĐĐT hợp lệ') : '',
          severity: atLimit ? 'error' : 'warning',
          evidenceSummary: c.source_document?.startsWith('bank-tx:') ? 'Có sao kê' : '',
          entityType: 'cash_transaction',
          entityId: c.id,
          label: `${cashCode} - ${amt.toLocaleString('vi-VN')} đ - ${formatDateVn(c.transaction_date)} - ${c.note || cleanSupplier || 'Chưa rõ người bán'}`,
          details: [
            { label: 'Mã phiếu chi', value: cashCode },
            { label: 'Ngày chi tiền', value: formatDateVn(c.transaction_date) },
            { label: 'Số tiền đã chi', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Nhóm chi phí', value: c.category || '-' },
            { label: 'Người bán / Nhà cung cấp', value: cleanSupplier || 'Chưa ghi tên (bạn sẽ điền theo hóa đơn)' },
            { label: 'Nội dung chuyển khoản', value: c.note || '-' },
            { label: 'Sao kê ngân hàng', value: c.source_document?.startsWith('bank-tx:') ? 'Đã có sao kê chuyển tiền (cần thêm hóa đơn người bán)' : 'Chưa có' },
          ],
          values: {
            sourceEntityType: 'cash_transaction',
            sourceEntityId: c.id,
            classification: 'purchase_invoice',
            code: `DMH-${String(c.transaction_date || today).slice(0, 10).replace(/-/g, '')}-${shortToken()}`,
            docDate: String(c.transaction_date || today).slice(0, 10),
            partnerName: cleanSupplier,
            amount: amt,
            purpose: defaultPurpose,
            description: normalizeText(c.note || `Mua hàng cho phiếu chi ${cashCode}`),
          },
        });
      }
    }

    const usedInputInvIds = new Set();
    const poInvLinks = await dbConn.prepare("SELECT source_type, source_id, target_type, target_id FROM document_links WHERE status = 'active'").all().catch(() => []);
    for (const dl of poInvLinks) {
      if (dl.source_type === 'finance_input_einvoice') usedInputInvIds.add(dl.source_id);
      if (dl.target_type === 'finance_input_einvoice') usedInputInvIds.add(dl.target_id);
    }
    const existingEvidenceOptions = inputEinvs
      .filter((ii) => !usedInputInvIds.has(ii.id))
      .slice(0, 50)
      .map((ii) => ({
        value: `finance_input_einvoice:${ii.id}`,
        label: `Hóa đơn ${ii.invoice_series || ''}${ii.invoice_number || ii.id.slice(0, 8)} - ${toVndInt(ii.total_amount).toLocaleString('vi-VN')} đ - ${ii.seller_name || ''}`,
      }));

    return {
      alert: baseAlert,
      dialogKind: 'create_purchase_order',
      dialogTitle: code === 'PURCHASE_REQUEST_WITHOUT_PO'
        ? `Lập Đơn mua hàng từ Đề nghị mua sắm (${totalAffectedCount})`
        : `Xử lý khoản chi chưa có chứng từ (${totalAffectedCount})`,
      submitLabel: code === 'PURCHASE_REQUEST_WITHOUT_PO' ? 'Lưu đơn mua hàng' : 'Lưu xử lý',
      problemSummary: code === 'PURCHASE_REQUEST_WITHOUT_PO'
        ? 'Các đề nghị mua sắm dưới đây đã duyệt nhưng chưa lập đơn mua hàng.'
        : 'Các khoản chi này chưa gắn hóa đơn mua hàng. Bạn có thể bổ sung hóa đơn thật hoặc phân loại lại (hoàn trả chuyển nhầm, hoàn tiền khách, đặt cọc, tạm ứng, nội bộ, trả nợ vay, phí ngân hàng...).',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/purchasing/orders',
      nativeDialogRoute: '/admin/finance/purchasing/orders?openCreate=1',
      nativeDialogLabel: 'Mở form Đơn mua hàng',
      affectedItems,
      totalAffectedCount,
      classificationOptions: code === 'CASH_OUT_WITHOUT_PURCHASE_DOC' ? OUTFLOW_CLASSIFICATION_OPTIONS : undefined,
      existingEvidenceOptions,
      initialValues: affectedItems[0]?.values || {
        sourceEntityType: alertRow.entity_type,
        sourceEntityId: alertRow.entity_id,
        code: `DMH-${today.replace(/-/g, '')}-${shortToken()}`,
        docDate: today,
        partnerName: '',
        amount: Math.max(1000, toVndInt(alertRow.expected_amount || alertRow.variance_amount || 0)),
        purpose: 'business_expense',
        description: alertRow.title,
      },
      fields: [
        { name: 'code', label: 'Mã hồ sơ', type: 'text', required: true },
        { name: 'docDate', label: 'Ngày mua', type: 'date', required: true },
        { name: 'partnerName', label: 'Nhà cung cấp', type: 'text', required: true, placeholder: 'Tên người bán trên hóa đơn' },
        { name: 'amount', label: 'Số tiền (VND)', type: 'number', required: true },
        {
          name: 'purpose',
          label: 'Mục đích chi',
          type: 'select',
          options: [
            { value: 'business_expense', label: 'Chi phí dịch vụ, vận hành (TK 642 / 641)' },
            { value: 'tool_supply', label: 'Công cụ dụng cụ dưới 30 triệu (TK 153 / 242)' },
            { value: 'inventory', label: 'Mua hàng hóa, vật tư nhập kho (TK 156 / 152)' },
            { value: 'fixed_asset', label: 'Tài sản cố định từ 30 triệu (TK 211 - TT 45/2013)' },
            { value: 'individual_01tndn', label: 'Mua của cá nhân không có hóa đơn (Bảng kê 02/TNDN)' },
            { value: 'no_invoice_b4_non_deductible', label: 'Không có HĐĐT, không CCCD - Loại trừ thuế TNDN chỉ tiêu B4, không khấu trừ GTGT' },
            { value: 'personal_non_deductible', label: 'Chi không phục vụ sản xuất kinh doanh (loại trừ TNDN)' },
          ],
        },
        { name: 'description', label: 'Nội dung', type: 'text', span: 2 },
      ],
    };
  }

  // 4b. Foreign Contractor Outflows -> Declare 01/NTNN or Record Overseas Vendor Tax Registration / Invoice
  if (code === 'CASH_OUT_FOREIGN_FCT_REQUIRED') {
    const [rows, bankRowsAll, contractorRows, activeLinks, purchaseDocs, inputEinvs, existingEvidenceRows] = await Promise.all([
      dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status = 'Đã hoàn thành' AND amount > 0 ORDER BY transaction_date DESC").all().catch(() => []),
      dbConn.prepare('SELECT id, reference_code, content, flags_json FROM tax_hub_bank_transactions').all().catch(() => []),
      dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_contractor_taxes'").all().catch(() => []),
      dbConn.prepare("SELECT source_type, source_id, target_type, target_id FROM document_links WHERE status = 'active'").all().catch(() => []),
      dbConn.prepare("SELECT id FROM finance_documents WHERE document_type IN ('purchase', 'bill') AND status <> 'Đã hủy'").all().catch(() => []),
      dbConn.prepare("SELECT id, cash_transaction_id, bank_tx_id FROM finance_input_einvoices WHERE status <> 'cancelled'").all().catch(() => []),
      dbConn.prepare('SELECT entity_type, entity_id FROM alert_evidence_attachments').all().catch(() => []),
    ]);
    const bankById = new Map(bankRowsAll.map((b) => [b.id, b]));
    const contractorTaxRecords = contractorRows.map((r) => safeJsonParse(r.payload_json, {})).filter(Boolean);
    const purchIdSet = new Set([...purchaseDocs.map((d) => d.id), ...inputEinvs.map((ii) => ii.id)]);
    const directInputCashIds = new Set(inputEinvs.filter((ii) => ii.cash_transaction_id).map((ii) => String(ii.cash_transaction_id).trim()));
    const directInputBankIds = new Set(inputEinvs.filter((ii) => ii.bank_tx_id).map((ii) => String(ii.bank_tx_id).trim()));
    const linkedCashOutIds = new Set();
    for (const l of activeLinks) {
      if (purchIdSet.has(l.source_id) && l.target_type === 'cash_transaction') linkedCashOutIds.add(l.target_id);
      if (purchIdSet.has(l.target_id) && l.source_type === 'cash_transaction') linkedCashOutIds.add(l.source_id);
    }
    const evidencedSet = new Set(existingEvidenceRows.map((ev) => `${ev.entity_type}:${ev.entity_id}`));
    const unresolved = rows.filter((c) => {
      if (!isForeignContractorOutflow(c, bankById)) return false;
      if (evidencedSet.has(`cash_transaction:${c.id}`) || linkedCashOutIds.has(c.id)) return false;
      if (isForeignOutflowCoveredByFct(c, bankById, contractorTaxRecords)) return false;
      const sd = String(c.source_document || '');
      const bId = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '';
      if (directInputCashIds.has(c.id) || (bId && directInputBankIds.has(bId))) return false;
      return true;
    });
    const inferForeignVendor = (c, bRow) => {
      const txt = `${c.counterparty || ''} ${c.note || ''} ${bRow?.content || ''}`.toUpperCase();
      if (/APPLE/.test(txt)) return { name: normalizeText(c.counterparty) || 'Apple Inc' };
      if (/CLAUDE|ANTHROPIC/.test(txt)) return { name: normalizeText(c.counterparty) || 'Anthropic / Google' };
      if (/GOOGLE/.test(txt)) return { name: normalizeText(c.counterparty) || 'Google Asia Pacific' };
      if (/OPENAI|CHATGPT/.test(txt)) return { name: normalizeText(c.counterparty) || 'OpenAI' };
      if (/CLOUDFLARE/.test(txt)) return { name: normalizeText(c.counterparty) || 'Cloudflare Inc' };
      if (/CONTABO/.test(txt)) return { name: normalizeText(c.counterparty) || 'Contabo GmbH' };
      if (/HETZNER/.test(txt)) return { name: normalizeText(c.counterparty) || 'Hetzner Online GmbH' };
      return { name: normalizeText(c.counterparty) || 'Nhà cung cấp nước ngoài' };
    };
    const affectedItems = unresolved.slice(0, 500).map((c) => {
      const amt = toVndInt(c.amount);
      const cashCode = c.code || c.id.slice(0, 10);
      const sd = String(c.source_document || '');
      const bId = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '';
      const bRow = bId ? bankById.get(bId) : null;
      const vendor = inferForeignVendor(c, bRow);
      const invMatch = /Invoice\s*#?([A-Z0-9-]+)/i.exec(String(c.note || ''));
      const contractNo = invMatch ? invMatch[1] : (bRow?.reference_code || cashCode);
      return {
        id: `cash_transaction:${c.id}`,
        code: cashCode,
        docLines: [cashCode],
        date: String(c.transaction_date || today).slice(0, 10),
        party: vendor.name,
        summary: normalizeText(c.note || c.category || 'Thanh toán dịch vụ nước ngoài'),
        issueText: 'Kiểm tra kê khai Thuế nhà thầu (01/NTNN) hoặc lưu Invoice quốc tế nếu NCC đã tự khai thuế tại VN',
        amount: amt,
        evidenceSummary: bId ? 'Có sao kê' : '',
        entityType: 'cash_transaction',
        entityId: c.id,
        label: `${cashCode} - ${amt.toLocaleString('vi-VN')} đ - ${vendor.name}`,
        details: [
          { label: 'Mã phiếu chi', value: cashCode },
          { label: 'Ngày thanh toán', value: formatDateVn(c.transaction_date) },
          { label: 'Số tiền quy đổi', value: `${amt.toLocaleString('vi-VN')} đ` },
          { label: 'Nhà cung cấp nước ngoài', value: vendor.name },
          { label: 'Nội dung sao kê', value: c.note || '-' },
        ],
        values: {
          actionMode: 'create_fct_record',
          cashTransactionId: c.id,
          bankTxId: bId,
          contractorName: vendor.name,
          country: '',
          contractNo,
          businessType: '',
          amount: amt,
          priceIncludesTax: '',
          vatApplicable: '',
          paymentDate: String(c.transaction_date || today).slice(0, 10),
          filingMode: 'occurrence',
          note: '',
        },
      };
    });
    const businessTypeOptions = Object.entries(CONTRACTOR_BUSINESS_TYPES).map(([value, t]) => ({
      value,
      label: `${t.label} (GTGT ${(t.vat * 100).toLocaleString('vi-VN')}%, TNDN ${(t.cit * 100).toLocaleString('vi-VN')}%)`,
    }));
    return {
      alert: baseAlert,
      dialogKind: 'declare_foreign_contractor_tax',
      dialogTitle: `Xử lý khoản chi nhà cung cấp nước ngoài (${unresolved.length})`,
      submitLabel: 'Lưu kê khai NTNN',
      problemSummary: 'Các khoản thanh toán cho nhà cung cấp nước ngoài không dùng hóa đơn GTGT nội địa. Ghi sổ Thuế nhà thầu 01/NTNN hoặc lưu hóa đơn quốc tế nếu nhà cung cấp đã tự đăng ký thuế tại Việt Nam.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/tax/contractor',
      affectedItems,
      totalAffectedCount: unresolved.length,
      initialValues: affectedItems[0]?.values || {
        actionMode: 'create_fct_record',
        contractorName: '',
        country: '',
        contractNo: '',
        businessType: '',
        amount: 0,
        priceIncludesTax: '',
        vatApplicable: '',
        paymentDate: today,
        filingMode: 'occurrence',
        note: '',
      },
      fields: [
        {
          name: 'actionMode',
          label: 'Cách xử lý',
          type: 'select',
          required: true,
          span: 2,
          options: [
            { value: 'create_fct_record', label: 'Ghi sổ Thuế nhà thầu 01/NTNN (doanh nghiệp khấu trừ, nộp thay)' },
            { value: 'foreign_vendor_self_declared', label: 'NCC nước ngoài đã tự khai thuế tại VN (lưu số Invoice quốc tế)' },
            { value: 'not_foreign_fct', label: 'Không thuộc diện Thuế nhà thầu (nội địa / hoàn hủy / giao dịch khác)' },
          ],
        },
        { name: 'contractorName', label: 'Tên nhà cung cấp nước ngoài', type: 'text', required: true },
        { name: 'country', label: 'Quốc gia', type: 'select', required: true, options: FOREIGN_COUNTRY_OPTIONS },
        { name: 'contractNo', label: 'Mã tham chiếu', type: 'text', placeholder: 'Số Invoice, hợp đồng hoặc mã thanh toán' },
        { name: 'paymentDate', label: 'Ngày thanh toán', type: 'date', required: true },
        { name: 'businessType', label: 'Ngành nghề tính thuế NTNN', type: 'select', required: true, span: 2, options: businessTypeOptions },
        { name: 'amount', label: 'Số tiền thanh toán (VND)', type: 'number', required: true },
        {
          name: 'priceIncludesTax',
          label: 'Giá thanh toán',
          type: 'select',
          required: true,
          options: [
            { value: 'no', label: 'Thực trả, chưa gồm thuế nhà thầu' },
            { value: 'yes', label: 'Đã gồm thuế nhà thầu' },
          ],
        },
        {
          name: 'vatApplicable',
          label: 'Thuế GTGT nhà thầu',
          type: 'select',
          required: true,
          options: [
            { value: 'yes', label: 'Chịu thuế GTGT' },
            { value: 'no', label: 'Không chịu thuế GTGT theo hồ sơ' },
          ],
        },
        {
          name: 'filingMode',
          label: 'Kỳ kê khai',
          type: 'select',
          options: [
            { value: 'occurrence', label: 'Theo từng lần phát sinh (10 ngày)' },
            { value: 'monthly', label: 'Theo tháng (ngày 20 tháng sau)' },
          ],
        },
        { name: 'note', label: 'Ghi chú', type: 'text', span: 2 },
      ],
    };
  }

  // 5. Create Cash Voucher (Bank unclassified, eInvoice undetermined payment, AR/AP open/overdue, Platform netting)
  if (['BANK_INFLOW_UNCLASSIFIED', 'EINVOICE_UNDETERMINED_PAYMENT', 'AR_PARTIAL_OPEN', 'DEBT_OVERDUE', 'PLATFORM_NET_MISMATCH'].includes(code)) {
    const affectedItems = [];
    const siblingAlerts = await dbConn.prepare("SELECT * FROM contextual_alerts WHERE alert_code = ? AND status = 'open' ORDER BY updated_at DESC LIMIT 2000").all(code).catch(() => []);
    const orderedSiblings = [
      alertRow,
      ...siblingAlerts.filter((s) => s.id !== alertRow.id),
    ];
    for (const sRow of orderedSiblings) {
      let itemInit = {
        type: 'Thu',
        transactionDate: today,
        amount: Math.max(1000, toVndInt(sRow.variance_amount || sRow.expected_amount || 0)),
        counterparty: '',
        paymentMethod: 'Chuyển khoản',
        bankAccountId: '',
        shopId: sRow.shop_id || '',
        description: sRow.title,
        sourceEntityType: sRow.entity_type,
        sourceEntityId: sRow.entity_id,
      };
      let label = sRow.title;
      let itemCode = sRow.entity_id.slice(0, 10);
      let itemDocLines = [sRow.title];
      let itemParty = '';
      let itemSummary = sRow.message || sRow.title;
      let itemIssue = 'Chưa có phiếu thu tiền trong sổ.';
      let itemFix = 'Bấm Xử lý để tạo phiếu thu vào sổ thu chi.';
      let itemEvidenceSummary = '';
      let itemDetails = [];

      if (sRow.entity_type === 'bank_transaction') {
        const b = await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(sRow.entity_id).catch(() => null);
        if (b) {
          const amt = Math.max(1, toVndInt(b.amount));
          const rawParty = normalizeText(b.counterparty_name || DEFAULT_CONSUMER_BUYER_NAME);
          const safeParty = sanitizeIntermediaryBuyerForPrefill(rawParty);
          const refCode = b.reference_code || b.provider_tx_id || b.id.slice(0, 10);
          itemInit = {
            ...itemInit,
            type: String(b.transfer_type || 'in').toLowerCase() === 'out' ? 'Chi' : 'Thu',
            transactionDate: String(b.transaction_date || today).slice(0, 10),
            amount: amt,
            counterparty: safeParty,
            bankAccountId: b.bank_account_id || '',
            shopId: b.shop_id || '',
            description: normalizeText(b.content || `Thu tiền từ sao kê ${refCode}`),
          };
          itemCode = refCode;
          itemDocLines = [refCode];
          itemParty = safeParty;
          itemSummary = normalizeText(b.content || 'Chuyển khoản vào ngân hàng');
          itemIssue = '';
          itemFix = '';
          itemEvidenceSummary = 'Sao kê NH';
          label = `${refCode} - ${amt.toLocaleString('vi-VN')} đ - ${formatDateVn(itemInit.transactionDate)} - ${String(b.content || '').slice(0, 48)}`;
          itemDetails = [
            { label: 'Mã giao dịch ngân hàng', value: refCode },
            { label: 'Ngày tiền vào', value: formatDateVn(itemInit.transactionDate) },
            { label: 'Số tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Người nộp tiền (sẽ lưu)', value: safeParty },
            { label: 'Nội dung chuyển khoản gốc', value: b.content || '-' },
            { label: 'Chứng từ đang có', value: 'Đã tự động đồng bộ từ sao kê ngân hàng (không cần tải tệp)' },
          ];
        }
      } else if (sRow.entity_type === 'tax_hub_einvoice') {
        const e = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(sRow.entity_id).catch(() => null);
        if (e) {
          const buyer = safeJsonParse(e.buyer_json, {});
          const eItems = safeJsonParse(e.items_json, []);
          const firstItem = Array.isArray(eItems) && eItems[0] ? eItems[0] : {};
          const itemName = normalizeText(firstItem.item_name || firstItem.name || '');
          const amt = Math.max(1, toVndInt(e.total_amount));
          const rawBuyer = normalizeText(buyer.name || DEFAULT_CONSUMER_BUYER_NAME);
          const safeBuyer = sanitizeIntermediaryBuyerForPrefill(rawBuyer);
          const invCode = `${e.invoice_series || ''}${e.invoice_number || e.reference_code}`;
          itemInit = {
            ...itemInit,
            type: 'Thu',
            transactionDate: String(e.issued_date || today).slice(0, 10),
            amount: amt,
            counterparty: safeBuyer,
            shopId: e.shop_id || '',
            description: `Thu tiền hóa đơn ${invCode}${itemName ? ` (${itemName})` : ''}`,
          };
          itemCode = `HĐ ${invCode}`;
          itemDocLines = [`HĐ ${invCode}`];
          itemParty = rawBuyer;
          itemSummary = itemName || `Hóa đơn ${invCode}`;
          itemIssue = '';
          itemFix = '';
          itemEvidenceSummary = '';
          label = `HĐ ${invCode} - ${amt.toLocaleString('vi-VN')} đ - ${rawBuyer}`;
          itemDetails = [
            { label: 'Số hóa đơn', value: `${invCode} (mã ${e.reference_code})` },
            { label: 'Ngày xuất hóa đơn', value: formatDateVn(e.issued_date) },
            { label: 'Người mua', value: rawBuyer },
            { label: 'Hàng hóa, dịch vụ', value: itemName || '-' },
            { label: 'Tổng tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Vấn đề', value: 'Chưa khớp giao dịch chuyển khoản ngân hàng hoặc phiếu thu tiền mặt.' },
          ];
        }
      } else if (sRow.entity_type === 'finance_document') {
        const d = await dbConn.prepare('SELECT * FROM finance_documents WHERE id = ? LIMIT 1').get(sRow.entity_id).catch(() => null);
        if (d) {
          const isPayable = d.document_type === 'purchase';
          const rem = Math.max(1, toVndInt(d.amount) - toVndInt(d.paid_amount));
          itemInit = {
            ...itemInit,
            type: isPayable ? 'Chi' : 'Thu',
            transactionDate: today,
            amount: rem,
            counterparty: normalizeText(d.partner_name || ''),
            shopId: d.shop_id || '',
            description: `${isPayable ? 'Trả tiền còn thiếu' : 'Thu tiền còn thiếu'} cho ${d.code}`,
          };
          itemCode = d.code;
          itemDocLines = [d.code];
          itemParty = itemInit.counterparty || 'Đối tác';
          itemSummary = normalizeText(d.description || d.code);
          itemIssue = `Còn thiếu ${rem.toLocaleString('vi-VN')} đ / ${toVndInt(d.amount).toLocaleString('vi-VN')} đ`;
          itemFix = '';
          label = `${d.code} - ${rem.toLocaleString('vi-VN')} đ - ${itemParty}`;
          itemDetails = [
            { label: isPayable ? 'Mã đơn mua' : 'Mã đơn bán', value: d.code },
            { label: 'Đối tác / Khách hàng', value: itemParty },
            { label: 'Tổng giá trị', value: `${toVndInt(d.amount).toLocaleString('vi-VN')} đ` },
            { label: 'Đã thanh toán', value: `${toVndInt(d.paid_amount).toLocaleString('vi-VN')} đ` },
            { label: 'Số tiền còn thiếu', value: `${rem.toLocaleString('vi-VN')} đ` },
          ];
        }
      }
      affectedItems.push({
        id: `${itemInit.sourceEntityType}:${itemInit.sourceEntityId}`,
        code: itemCode,
        docLines: itemDocLines,
        date: itemInit.transactionDate,
        party: itemParty,
        summary: itemSummary,
        issueText: itemIssue,
        fixPreview: itemFix,
        amount: itemInit.amount,
        evidenceSummary: itemEvidenceSummary,
        entityType: itemInit.sourceEntityType,
        entityId: itemInit.sourceEntityId,
        details: itemDetails,
        label,
        values: itemInit,
      });
    }
    const init = affectedItems[0]?.values || {
      type: 'Thu',
      transactionDate: today,
      amount: Math.max(1000, toVndInt(alertRow.variance_amount || alertRow.expected_amount || 0)),
      counterparty: '',
      paymentMethod: 'Chuyển khoản',
      bankAccountId: '',
      shopId: alertRow.shop_id || '',
      description: alertRow.title,
      sourceEntityType: alertRow.entity_type,
      sourceEntityId: alertRow.entity_id,
    };
    const [recentBankTxs, bankCash, linkedBankDocLinks] = await Promise.all([
      dbConn.prepare("SELECT id, reference_code, transaction_date, transfer_type, amount, content FROM tax_hub_bank_transactions ORDER BY transaction_date DESC LIMIT 100").all(),
      loadBankCashVouchers(dbConn),
      dbConn.prepare("SELECT source_type, source_id, target_type, target_id FROM document_links WHERE status = 'active' AND link_type <> 'bank_to_cash_sync' AND (source_type = 'bank_transaction' OR target_type = 'bank_transaction')").all(),
    ]);
    const usedBankIdsInCash = new Set(bankCash.keys());
    for (const dl of linkedBankDocLinks) {
      if (dl.source_type === 'bank_transaction') usedBankIdsInCash.add(dl.source_id);
      if (dl.target_type === 'bank_transaction') usedBankIdsInCash.add(dl.target_id);
    }
    const existingEvidenceOptions = recentBankTxs
      .filter((b) => !usedBankIdsInCash.has(b.id))
      .slice(0, 30)
      .map((b) => ({
        value: `bank_transaction:${b.id}`,
        label: `Sao kê ${b.reference_code || b.id.slice(0, 8)} - ${String(b.transfer_type || '').toLowerCase() === 'out' ? 'Chi' : 'Thu'} ${toVndInt(b.amount).toLocaleString('vi-VN')} đ - ${formatDateVn(b.transaction_date)} - ${String(b.content || '').slice(0, 45)}`,
      }));
    const isBankUnclassified = code === 'BANK_INFLOW_UNCLASSIFIED';
    const isEinvUnpaid = code === 'EINVOICE_UNDETERMINED_PAYMENT';
    return {
      alert: baseAlert,
      dialogKind: 'create_cash_voucher',
      dialogTitle: isBankUnclassified
        ? `Ghi vào Sổ thu (${affectedItems.length})`
        : isEinvUnpaid
          ? `Ghi thu tiền Hóa đơn (${affectedItems.length})`
          : (init.type === 'Chi' ? 'Tạo Phiếu chi' : 'Tạo Phiếu thu'),
      submitLabel: init.type === 'Chi' ? 'Lưu Phiếu chi' : 'Lưu Phiếu thu',
      problemSummary: isBankUnclassified
        ? 'Các khoản chuyển khoản đã vào ngân hàng nhưng chưa tạo Phiếu thu.'
        : isEinvUnpaid
          ? 'Các hóa đơn đã xuất nhưng chưa ghi nhận tiền vào.'
          : 'Ghi nhận phiếu thu chi cho các mục còn thiếu.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/cash/transactions',
      nativeDialogRoute: isBankUnclassified
        ? '/admin/finance/cash/transactions?openBankSync=1&transferType=in'
        : '/admin/finance/cash/transactions?openCreate=1',
      nativeDialogLabel: isBankUnclassified
        ? 'Mở Đồng bộ thu chi NH'
        : 'Mở Sổ Thu chi',
      affectedItems,
      totalAffectedCount: affectedItems.length,
      existingEvidenceOptions,
      initialValues: init,
      fields: [
        {
          name: 'type',
          label: 'Loại phiếu',
          type: 'select',
          required: true,
          options: [
            { value: 'Thu', label: 'Phiếu thu (Tiền vào)' },
            { value: 'Chi', label: 'Phiếu chi (Tiền ra)' },
          ],
        },
        { name: 'transactionDate', label: 'Ngày thu chi', type: 'date', required: true },
        { name: 'amount', label: 'Số tiền (VND)', type: 'number', required: true },
        {
          name: 'paymentMethod',
          label: 'Hình thức thanh toán',
          type: 'select',
          options: [
            { value: 'Chuyển khoản', label: 'Chuyển khoản ngân hàng (TK 112)' },
            { value: 'Tiền mặt', label: 'Tiền mặt tại quỹ (TK 111)' },
            { value: 'Đối soát nguồn thu / Phí dịch vụ', label: 'Đối soát trung gian / Phí dịch vụ (TK 1388)' },
            { value: 'Bù trừ công nợ', label: 'Bù trừ công nợ (TK 131 / TK 331)' },
          ],
        },
        { name: 'counterparty', label: 'Khách hàng / Người nộp tiền', type: 'text', required: true },
        { name: 'bankAccountId', label: 'Tài khoản ngân hàng', type: 'bank_select' },
        { name: 'shopId', label: 'Nguồn thu', type: 'shop_select' },
        { name: 'productId', label: 'Sản phẩm / Dịch vụ', type: 'product_select', placeholder: 'Chọn sản phẩm nếu không dùng mã thanh toán' },
        { name: 'description', label: 'Nội dung thu chi', type: 'text', required: true, span: 2 },
      ],
    };
  }

  // 6. Generic item name on draft / issued e-invoice
  if (code === 'EINVOICE_GENERIC_ITEM_NAME' || code === 'EINVOICE_ISSUED_GENERIC_ITEM_NAME') {
    const { topItem } = await detectDominantRealItem(dbConn);
    const isDraft = code === 'EINVOICE_GENERIC_ITEM_NAME';
    const affectedItems = [];
    if (isDraft) {
      const drafts = await dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status IN ('draft', 'failed') ORDER BY created_at DESC").all().catch(() => []);
      for (const inv of drafts) {
        const items = safeJsonParse(inv.items_json, []);
        const first = Array.isArray(items) && items[0] ? items[0] : {};
        const curName = normalizeText(first.item_name || first.name || '');
        if (!isGenericItemName(curName)) continue;
        affectedItems.push({
          id: inv.id,
          label: `${inv.reference_code || inv.id.slice(0, 8)} - ${toVndInt(inv.total_amount).toLocaleString('vi-VN')} đ - "${curName || 'Trống'}"`,
          values: {
            entityId: inv.id,
            itemName: topItem?.itemName || '',
            itemCode: topItem?.itemCode || 'DV1',
            unit: topItem?.unit || 'Lần',
            vatRate: String(topItem?.vatRate ?? 10),
          },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: isDraft ? 'fix_einvoice_draft_item' : 'navigate_generic_issued',
      dialogTitle: isDraft ? 'Cập nhật tên hàng hóa trên bản nháp HĐĐT' : 'Rà soát thay thế hóa đơn tên mặc định',
      submitLabel: isDraft ? 'Cập nhật bản nháp đã chọn' : 'Mở danh sách đã lọc để thay thế',
      hint: isDraft
        ? 'Cập nhật ngay tên hàng hóa, đơn vị tính và thuế suất GTGT cho một hoặc toàn bộ bản nháp trước khi phát hành CQT.'
        : 'Hóa đơn đã cấp mã CQT cần thực hiện quy trình Thay thế hóa đơn điện tử. Bấm xác nhận để mở thẳng danh sách đã lọc đúng các hóa đơn cần thay thế.',
      route: '/admin/finance/e-invoice/list?status=generic_item',
      affectedItems,
      initialValues: affectedItems[0]?.values || {
        entityId: alertRow.entity_id,
        itemName: topItem?.itemName || '',
        itemCode: topItem?.itemCode || 'DV1',
        unit: topItem?.unit || 'Lần',
        vatRate: String(topItem?.vatRate ?? 10),
      },
      fields: isDraft
        ? [
            { name: 'itemName', label: 'Tên hàng hóa, dịch vụ mới', type: 'text', required: true, span: 2 },
            { name: 'itemCode', label: 'Mã hàng hóa', type: 'text' },
            { name: 'unit', label: 'Đơn vị tính', type: 'text' },
            {
              name: 'vatRate',
              label: 'Thuế suất GTGT',
              type: 'select',
              options: [
                { value: '10', label: '10%' },
                { value: '8', label: '8% (Giảm thuế GTGT)' },
                { value: '5', label: '5%' },
                { value: '0', label: '0%' },
                { value: '-2', label: 'Không chịu thuế GTGT' },
              ],
            },
          ]
        : [],
    };
  }

  // 6B. Rà soát rủi ro thanh toán tiền mặt theo ngày phiếu chi.
  if (code === 'INPUT_VAT_NONCASH_RISK') {
    const [cashRows, bankAccounts] = await Promise.all([
      dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND source = 'petty' AND status <> 'Đã hủy' AND COALESCE(company_id, '') = ? ORDER BY transaction_date DESC").all(alertRow.company_id || ''),
      dbConn.prepare("SELECT id, bank_name, account_number FROM finance_bank_accounts WHERE status = 'Đang hoạt động' ORDER BY bank_name ASC").all(),
    ]);
    const offenders = cashRows.map(c => ({ c, risk: cashVatRisk(c) })).filter(item => item.risk);
    const totalAffectedCount = offenders.length;
    const bankOpts = bankAccounts.map(b => ({ value: b.id, label: cashBankLabel(b) }));
    const affectedItems = offenders.slice(0, 500).map(({ c, risk }) => {
      const amt = toVndInt(c.amount);
      const txDate = String(c.transaction_date || '').slice(0, 10);
      const cashCode = c.code || c.id.slice(0, 10);
      return {
        id: `cash_transaction:${c.id}`,
        code: cashCode,
        docLines: [cashCode],
        date: txDate || today,
        party: normalizeText(c.counterparty || ''),
        summary: normalizeText(c.note || c.category || 'Phiếu chi tiền mặt'),
        issueText: `Chi tiền mặt từ ${risk.amount.toLocaleString('vi-VN')} đ`,
        amount: amt,
        severity: 'error',
        entityType: 'cash_transaction',
        entityId: c.id,
        label: `${cashCode} - ${amt.toLocaleString('vi-VN')} đ - ${formatDateVn(txDate)} - ${c.note || ''}`,
        values: {
          sourceEntityType: 'cash_transaction',
          sourceEntityId: c.id,
          actionMode: '',
          bankAccountId: '',
          note: '',
        },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'fix_noncash_threshold_risk',
      dialogTitle: `Rà soát khoản chi tiền mặt (${totalAffectedCount})`,
      submitLabel: 'Áp dụng xử lý',
      problemSummary: 'Ngưỡng được tính theo ngày từng phiếu chi. Đối chiếu ngày hóa đơn, phương thức thanh toán, chứng từ và trường hợp ngoại lệ trước khi xử lý.',
      route: '/admin/finance/cash/transactions',
      affectedItems,
      totalAffectedCount,
      initialValues: affectedItems[0]?.values || {
        sourceEntityType: 'cash_transaction',
        sourceEntityId: alertRow.entity_id,
        actionMode: '',
        bankAccountId: '',
        note: '',
      },
      fields: [
        {
          name: 'actionMode',
          label: 'Cách xử lý',
          type: 'select',
          required: true,
          span: 2,
          options: [
            ...(bankOpts.length ? [{ value: 'switch_to_bank', label: 'Đổi phiếu chờ duyệt sang ngân hàng theo chứng từ chuyển khoản' }] : []),
            { value: 'mark_non_deductible', label: 'Giữ tiền mặt và đánh dấu không khấu trừ GTGT trên phiếu chi' },
            { value: 'cancel_voucher', label: 'Hủy phiếu chi lập sai đang chờ duyệt' },
          ],
        },
        ...(bankOpts.length > 0 ? [{
          name: 'bankAccountId',
          label: 'Tài khoản ngân hàng đã chuyển tiền',
          type: 'select',
          required: true,
          options: bankOpts,
        }] : []),
        { name: 'note', label: 'Ghi chú giải trình', type: 'text', placeholder: 'Ghi chú căn cứ chuyển khoản hoặc lý do chi tiền mặt' },
      ],
    };
  }

  if (['TAX_INPUT_EINVOICE_UNPOSTED', 'INPUT_VAT_NONCASH_COMPLIANCE'].includes(code)) {
    const payment = code === 'INPUT_VAT_NONCASH_COMPLIANCE';
    const rows = payment
      ? await dbConn.prepare("SELECT * FROM finance_input_einvoices WHERE id = ? AND status <> 'cancelled'").all(alertRow.entity_id)
      : await dbConn.prepare("SELECT * FROM finance_input_einvoices WHERE COALESCE(gl_entry_key, '') = '' AND status <> 'cancelled' ORDER BY invoice_date DESC").all();
    const route = '/admin/finance/purchasing/input-invoices';
    return {
      alert: baseAlert, dialogKind: 'navigate_invoice_review', route,
      dialogTitle: payment ? 'Đối chiếu khoản chi' : 'Hóa đơn mua chưa ghi sổ',
      submitLabel: 'Mở hóa đơn đầu vào',
      hint: payment ? 'Chọn Gắn NH trên hóa đơn cần đối chiếu.' : 'Kiểm tra tài khoản và số tiền trước khi ghi sổ.',
      fields: [], initialValues: {},
      affectedItems: rows.map(row => ({
        id: row.id, entityId: row.id, entityType: 'finance_input_einvoice', directRoute: route,
        label: [row.invoice_series, row.invoice_number, row.seller_name].filter(Boolean).join(' - '),
        date: row.invoice_date, amount: toVndInt(row.total_amount), values: { invoiceNumber: row.invoice_number },
      })),
    };
  }

  if (code === 'ASSET_WITHOUT_ACQUISITION_DOC') {
    const assets = await dbConn.prepare(`SELECT id, record_key, payload_json FROM collection_records a
      WHERE scope IN ('finance_fixed_assets', 'assets', 'asset_items') AND NOT EXISTS (
        SELECT 1 FROM document_links l WHERE l.target_type = 'fixed_asset' AND l.target_id = a.id
          AND l.link_type = 'asset_acquisition' AND l.status = 'active')`).all();
    const affectedItems = [];
    for (const asset of assets) {
      const p = safeJsonParse(asset.payload_json, {});
      const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
      if (cost <= 0 || p.invoiceCode || p.inputInvoiceId || p.sourceDocumentId || p.purchaseOrderId || p.cashTransactionId) continue;
      affectedItems.push({
        id: asset.id, entityId: asset.id, entityType: 'fixed_asset',
        label: [p.code || asset.record_key, p.name].filter(Boolean).join(' - '),
        values: {
          assetId: asset.id, issuedDate: String(p.purchaseDate || '').slice(0, 10),
          sellerName: normalizeText(p.supplier || p.vendor || ''), note: `Hóa đơn mua tài sản ${p.name || asset.record_key}`,
        },
      });
    }
    return {
      alert: baseAlert, dialogKind: 'create_or_post_input_invoice', dialogTitle: 'Hóa đơn mua tài sản',
      submitLabel: 'Thêm hóa đơn', hint: 'Nhập số tiền và thuế theo hóa đơn gốc. Ghi sổ sau khi kiểm tra.',
      route: '/admin/finance/purchasing/input-invoices', affectedItems, initialValues: {}, fields: [],
    };
  }

  // 8. GL unbalanced / negative cash balance
  if (code === 'UNBALANCED_GL' || code === 'NEGATIVE_CASH_BALANCE') {
    return {
      alert: baseAlert,
      dialogKind: 'create_gl_adjustment',
      dialogTitle: code === 'NEGATIVE_CASH_BALANCE' ? 'Lập bút toán bổ sung quỹ tiền mặt' : 'Lập bút toán điều chỉnh Sổ cái',
      submitLabel: 'Ghi sổ bút toán điều chỉnh',
      hint: 'Nhập tài khoản Nợ, tài khoản Có cân đối và số tiền điều chỉnh để khắc phục sai lệch Sổ cái.',
      route: '/admin/finance/general/other',
      affectedItems: [],
      initialValues: {
        entryDate: today,
        voucherCode: `DC-${today.replace(/-/g, '')}-${shortToken()}`,
        debitAccount: code === 'NEGATIVE_CASH_BALANCE' ? '1111' : '1388',
        creditAccount: code === 'NEGATIVE_CASH_BALANCE' ? '1121' : '3388',
        amount: Math.max(1000, toVndInt(alertRow.variance_amount || alertRow.expected_amount || 0)),
        description: code === 'NEGATIVE_CASH_BALANCE' ? 'Rút tiền gửi ngân hàng nhập quỹ tiền mặt khắc phục âm quỹ' : 'Bút toán điều chỉnh cân đối Sổ cái tổng hợp',
      },
      fields: [
        { name: 'voucherCode', label: 'Số chứng từ điều chỉnh', type: 'text', required: true },
        { name: 'entryDate', label: 'Ngày hạch toán', type: 'date', required: true },
        { name: 'debitAccount', label: 'Tài khoản Nợ', type: 'coa_select', required: true },
        { name: 'creditAccount', label: 'Tài khoản Có', type: 'coa_select', required: true },
        { name: 'amount', label: 'Số tiền (VND)', type: 'number', required: true },
        { name: 'description', label: 'Diễn giải bút toán', type: 'text', required: true, span: 2 },
      ],
    };
  }

  // 9. HR Employee missing department
  if (code === 'HR_EMPLOYEE_MISSING_DEPARTMENT') {
    const users = await dbConn.prepare('SELECT id, name, email, employee_code FROM users WHERE is_active = 1').all().catch(() => []);
    const profiles = await dbConn.prepare('SELECT * FROM employee_profiles').all().catch(() => []);
    const pMap = new Map(profiles.map((p) => [String(p.user_id), p]));
    const affectedItems = users
      .filter((u) => !normalizeText(pMap.get(String(u.id))?.department))
      .slice(0, 100)
      .map((u) => {
        const p = pMap.get(String(u.id)) || {};
        return {
          id: String(u.id),
          code: u.employee_code || 'NV',
          docLines: [u.employee_code || 'NV'],
          date: p.join_date ? String(p.join_date).slice(0, 10) : '',
          party: u.name || u.email,
          summary: `${p.position || 'Nhân viên'}${u.email ? ` (${u.email})` : ''}`,
          issueText: '',
          fixPreview: '',
          label: `${u.employee_code || 'NV'} - ${u.name || u.email}`,
          details: [
            { label: 'Mã nhân viên', value: u.employee_code || '-' },
            { label: 'Họ và tên', value: u.name || '-' },
            { label: 'Email', value: u.email || '-' },
            { label: 'Chức vụ hiện tại', value: p.position || 'Nhân viên' },
            { label: 'Phòng ban hiện tại', value: 'Chưa xếp phòng ban' },
          ],
          values: {
            userId: String(u.id),
            fullName: u.name || u.email,
            department: '',
            position: p.position || 'Nhân viên',
          },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'update_employee_dept',
      dialogTitle: `Xếp Phòng ban (${affectedItems.length})`,
      submitLabel: 'Lưu Phòng ban',
      problemSummary: 'Chọn nhân viên chưa có phòng ban để gắn đơn vị trực thuộc.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/hr/employees',
      affectedItems,
      initialValues: affectedItems[0]?.values || { userId: '', fullName: '', department: '', position: 'Nhân viên' },
      fields: [
        { name: 'fullName', label: 'Họ và tên nhân viên', type: 'text', disabled: true },
        { name: 'department', label: 'Phòng ban / Đơn vị', type: 'department_select', valueKey: 'name', required: true },
        { name: 'position', label: 'Chức vụ', type: 'text' },
      ],
    };
  }

  // 10. HR Contracts expired / unsigned / expiring / active employee without contract
  if (['HR_CONTRACT_EXPIRED_OR_UNSIGNED', 'CONTRACT_EXPIRING_SOON', 'HR_ACTIVE_NO_CONTRACT'].includes(code)) {
    const affectedItems = [];
    let hasNonLaborContract = false;
    if (code === 'HR_ACTIVE_NO_CONTRACT') {
      const users = await dbConn.prepare("SELECT id, name, email, employee_code, role FROM users WHERE is_active = 1 AND role <> 'ADMIN'").all().catch(() => []);
      const contracts = await dbConn.prepare('SELECT employee_user_id, employee_name, party_b_name, status FROM contracts').all().catch(() => []);
      const activeC = contracts.filter((c) => {
        const st = String(c.status || '').toLowerCase();
        return !st.includes('hủy') && !st.includes('thanh lý') && !st.includes('chấm dứt');
      });
      const profiles = await dbConn.prepare('SELECT * FROM employee_profiles').all().catch(() => []);
      const pMap = new Map(profiles.map((p) => [String(p.user_id), p]));
      const hasContractUserIds = new Set(activeC.map((c) => normalizeText(c.employee_user_id)).filter(Boolean));
      const hasContractNames = new Set(activeC.map((c) => normalizeText(c.employee_name || c.party_b_name).toLowerCase()).filter(Boolean));
      for (const u of users) {
        if (hasContractUserIds.has(String(u.id)) || hasContractNames.has(normalizeText(u.name).toLowerCase())) continue;
        const p = pMap.get(String(u.id)) || {};
        const empSt = String(p.employment_status || '').toLowerCase();
        if (/(cổ đông|thành viên góp vốn|không thuộc diện hđlđ|nghỉ việc|resign|shareholder)/.test(empSt)) continue;
        affectedItems.push({
          id: String(u.id),
          code: u.employee_code || 'NV',
          docLines: [u.employee_code || 'NV'],
          date: p.join_date ? String(p.join_date).slice(0, 10) : '',
          party: u.name || u.email,
          summary: `${p.position || 'Nhân viên'}${p.department ? `, ${p.department}` : ''}`,
          issueText: '',
          fixPreview: '',
          label: `${u.employee_code || 'NV'} - ${u.name || u.email}`,
          details: [
            { label: 'Mã nhân viên', value: u.employee_code || '-' },
            { label: 'Họ và tên', value: u.name || '-' },
            { label: 'Email', value: u.email || '-' },
            { label: 'Phòng ban', value: p.department || 'Chưa gắn phòng ban' },
            { label: 'Chức vụ', value: p.position || 'Nhân viên' },
            { label: 'Ngày vào làm', value: p.join_date ? formatDateVn(p.join_date) : 'Chưa ghi' },
          ],
          values: {
            mode: 'create',
            actionMode: 'create_labor_contract',
            userId: String(u.id),
            code: `HDLD-${today.slice(0, 4)}-${String(u.employee_code || shortToken()).replace(/[^A-Z0-9]/gi, '').toUpperCase()}`,
            name: 'Hợp đồng lao động xác định thời hạn',
            employeeName: u.name || u.email,
            employeeCode: u.employee_code || '',
            department: p.department || '',
            position: p.position || 'Nhân viên',
            startDate: p.join_date ? String(p.join_date).slice(0, 10) : today,
            endDate: addDaysIso(today, 365),
            salary: Number(p.salary_base || 0),
            status: 'Còn hiệu lực',
          },
        });
      }
    } else {
      const contracts = await dbConn.prepare('SELECT * FROM contracts ORDER BY end_date ASC').all().catch(() => []);
      for (const c of contracts) {
        const endDate = String(c.end_date || '').slice(0, 10);
        const st = normalizeText(c.status).toLowerCase();
        if (st.includes('hủy') || st.includes('thanh lý') || st.includes('chấm dứt')) continue;
        const needsFix = st.includes('chờ ký') || (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate <= addDaysIso(today, 30));
        if (!needsFix) continue;
        const isExpired = Boolean(endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate < today);
        const isPendingSign = st.includes('chờ ký');
        const partyLabel = c.party_b_name || c.employee_name || 'Đối tác';
        affectedItems.push({
          id: c.id,
          code: c.code,
          docLines: [c.code],
          date: endDate || String(c.start_date || '').slice(0, 10),
          party: partyLabel,
          summary: normalizeText(c.name || 'Hợp đồng'),
          issueText: isExpired
            ? `Hết hạn ${formatDateVn(endDate)}`
            : isPendingSign
              ? `Chờ ký (từ ${formatDateVn(c.start_date)})`
              : `Hết hạn ${formatDateVn(endDate)}`,
          fixPreview: '',
          amount: toVndInt(c.contract_value || c.salary || 0) || undefined,
          label: `${c.code} - ${partyLabel} - ${c.status} (${endDate ? formatDateVn(endDate) : 'Không thời hạn'})`,
          details: [
            { label: 'Số hợp đồng', value: c.code },
            { label: 'Tên hợp đồng', value: c.name || '-' },
            { label: 'Đối tác / Nhân viên', value: partyLabel },
            { label: 'Ngày bắt đầu', value: formatDateVn(c.start_date) || '-' },
            { label: 'Ngày hết hạn', value: endDate ? formatDateVn(endDate) : 'Không thời hạn' },
            { label: 'Trạng thái hiện tại', value: c.status || '-' },
          ],
          values: {
            mode: 'update',
            contractId: c.id,
            code: c.code,
            name: c.name,
            employeeName: partyLabel,
            employeeCode: c.employee_code || '',
            department: c.department || '',
            position: c.position || '',
            startDate: String(c.start_date || today).slice(0, 10),
            endDate: endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate < today ? addDaysIso(today, 365) : (endDate || addDaysIso(today, 365)),
            salary: Number(c.salary || 0),
            status: 'Còn hiệu lực',
          },
        });
      }
      hasNonLaborContract = contracts.some((c) => {
        const st = normalizeText(c.status).toLowerCase();
        if (st.includes('hủy') || st.includes('thanh lý') || st.includes('chấm dứt')) return false;
        const endDate = String(c.end_date || '').slice(0, 10);
        const needsFix = st.includes('chờ ký') || (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate <= addDaysIso(today, 30));
        return needsFix && !['labor', 'probation', 'equity', 'nda'].includes(String(c.contract_category || '').toLowerCase());
      });
    }
    return {
      alert: baseAlert,
      dialogKind: 'create_or_update_contract',
      dialogTitle: code === 'HR_ACTIVE_NO_CONTRACT'
        ? `Xử lý hồ sơ nhân sự (${affectedItems.length})`
        : `Cập nhật Hợp đồng (${affectedItems.length})`,
      submitLabel: code === 'HR_ACTIVE_NO_CONTRACT' ? 'Lưu' : 'Lưu Hợp đồng',
      problemSummary: code === 'HR_ACTIVE_NO_CONTRACT'
        ? 'Các nhân viên dưới đây chưa có Hợp đồng lao động.'
        : 'Các hợp đồng dưới đây sắp hết hạn, đã hết hạn hoặc đang Chờ ký.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: hasNonLaborContract ? '/admin/documents/contracts' : '/admin/hr/contracts',
      nativeDialogRoute: hasNonLaborContract ? '/admin/documents/contracts?openCreate=1' : '/admin/hr/contracts?openCreate=1',
      nativeDialogLabel: 'Mở form Hợp đồng',
      affectedItems,
      totalAffectedCount: affectedItems.length,
      initialValues: affectedItems[0]?.values || {
        mode: 'create',
        actionMode: 'create_labor_contract',
        code: `HDLD-${today.slice(0, 4)}-${shortToken()}`,
        name: 'Hợp đồng lao động',
        employeeName: '',
        department: '',
        position: 'Nhân viên',
        startDate: today,
        endDate: addDaysIso(today, 365),
        salary: 0,
        status: 'Còn hiệu lực',
      },
      fields: [
        ...(code === 'HR_ACTIVE_NO_CONTRACT'
          ? [{
              name: 'actionMode',
              label: 'Cách xử lý hồ sơ',
              type: 'select',
              required: true,
              span: 2,
              options: [
                { value: 'create_labor_contract', label: 'Tạo Hợp đồng lao động mới' },
                { value: 'mark_shareholder', label: 'Cổ đông / Thành viên góp vốn (không thuộc diện HĐLĐ)' },
                { value: 'mark_collaborator', label: 'Cộng tác viên / Freelancer (không thuộc diện HĐLĐ)' },
                { value: 'mark_resigned', label: 'Đã nghỉ việc (tắt tài khoản và cập nhật hồ sơ)' },
              ],
            }]
          : []),
        { name: 'code', label: 'Số hợp đồng', type: 'text', required: true },
        { name: 'name', label: 'Tên hợp đồng', type: 'text', required: true },
        { name: 'employeeName', label: 'Người lao động / Đối tác', type: 'text', required: true },
        { name: 'department', label: 'Đơn vị / Phòng ban', type: 'department_select', valueKey: 'name' },
        { name: 'startDate', label: 'Ngày bắt đầu', type: 'date', required: true },
        { name: 'endDate', label: 'Ngày kết thúc', type: 'date' },
        { name: 'salary', label: 'Mức lương / Giá trị (VND)', type: 'number' },
        {
          name: 'status',
          label: 'Trạng thái hợp đồng',
          type: 'select',
          options: [
            { value: 'Còn hiệu lực', label: 'Còn hiệu lực' },
            { value: 'Chờ ký', label: 'Chờ ký' },
            { value: 'Đã thanh lý', label: 'Đã thanh lý' },
            { value: 'Đã hủy', label: 'Đã hủy' },
          ],
        },
      ],
    };
  }

  // 10b. HR Mid-month proration check on payroll records
  if (code === 'HR_MID_MONTH_PRORATION') {
    const [payrollRows, empProfiles] = await Promise.all([
      dbConn.prepare("SELECT id, scope, record_key, payload_json FROM collection_records WHERE scope IN ('payroll', 'finance_payroll_sheets')").all().catch(() => []),
      dbConn.prepare('SELECT * FROM employee_profiles').all().catch(() => []),
    ]);
    const empByUserId = new Map(empProfiles.map((e) => [String(e.user_id), e]));
    const affectedItems = [];
    for (const pr of payrollRows) {
      const p = safeJsonParse(pr.payload_json, {});
      const uId = String(p.userId || p.employeeId || '');
      const ep = uId ? empByUserId.get(uId) : null;
      const period = String(p.period || '').slice(0, 7);
      const joinDate = String(ep?.join_date || p.joinDate || '').slice(0, 10);
      if (!period || !joinDate || joinDate.slice(0, 7) !== period || Number(joinDate.slice(8, 10)) <= 1) continue;
      const actualDays = Number(p.actualWorkDays || 0);
      const stdDays = Number(p.standardWorkDays || 26);
      if (actualDays < stdDays || p.prorationConfirmed) continue;
      const joinDay = Number(joinDate.slice(8, 10));
      const suggestedDays = Math.max(1, Math.min(stdDays, Math.round(stdDays * Math.max(1, 31 - joinDay) / 30)));
      affectedItems.push({
        id: String(pr.id),
        code: String(pr.record_key || p.employeeCode || period),
        docLines: [String(pr.record_key || period)],
        date: joinDate,
        party: normalizeText(p.employeeName || pr.record_key),
        summary: `Kỳ ${period}: đang tính ${actualDays}/${stdDays} ngày công (vào làm ${formatDateVn(joinDate)})`,
        amount: toVndInt(p.netSalary || 0) || undefined,
        label: `${p.employeeName || pr.record_key} - Kỳ ${period} (${actualDays}/${stdDays} công)`,
        details: [
          { label: 'Nhân viên', value: normalizeText(p.employeeName || pr.record_key) },
          { label: 'Kỳ lương', value: period },
          { label: 'Ngày vào làm', value: formatDateVn(joinDate) },
          { label: 'Ngày công đang tính', value: `${actualDays} / ${stdDays} ngày` },
        ],
        values: {
          recordId: String(pr.id),
          employeeName: normalizeText(p.employeeName || pr.record_key),
          actualWorkDays: suggestedDays,
          note: '',
        },
      });
    }
    return {
      alert: baseAlert,
      dialogKind: 'confirm_payroll_proration',
      dialogTitle: `Kiểm tra ngày công nhân viên vào giữa tháng (${affectedItems.length})`,
      submitLabel: 'Xác nhận ngày công',
      problemSummary: 'Nhân viên vào làm giữa tháng nhưng bảng lương đang tính đủ ngày công chuẩn. Điều chỉnh lại số ngày công thực tế hoặc xác nhận giữ nguyên.',
      route: '/admin/finance/payroll',
      affectedItems,
      totalAffectedCount: affectedItems.length,
      initialValues: affectedItems[0]?.values || { recordId: '', employeeName: '', actualWorkDays: 15, note: '' },
      fields: [
        { name: 'employeeName', label: 'Nhân viên', type: 'text', disabled: true },
        { name: 'actualWorkDays', label: 'Ngày công thực tế', type: 'number', required: true },
        { name: 'note', label: 'Ghi chú xác nhận', type: 'text', span: 2 },
      ],
    };
  }

  // 11. Insurance unenrolled (grouped list of ALL active official employees not enrolled)
  if (code === 'BHXH_UNENROLLED_ACTIVE') {
    const [users, profiles, insRows] = await Promise.all([
      dbConn.prepare('SELECT id, name, email, employee_code FROM users WHERE is_active = 1 ORDER BY name ASC').all().catch(() => []),
      dbConn.prepare('SELECT * FROM employee_profiles').all().catch(() => []),
      dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'hr_insurance'").all().catch(() => []),
    ]);
    const pMap = new Map(profiles.map((p) => [String(p.user_id), p]));
    const insuredIds = new Set();
    for (const r of insRows) {
      const p = safeJsonParse(r.payload_json, {});
      const st = normalizeText(p.status).toLowerCase();
      if (st.includes('giảm') || st.includes('dừng') || st.includes('nghỉ')) continue;
      if (p.userId) insuredIds.add(String(p.userId));
      if (p.employeeId) insuredIds.add(String(p.employeeId));
    }
    const affectedItems = users
      .filter((u) => {
        const ep = pMap.get(String(u.id));
        if (!ep) return false;
        const st = normalizeText(ep.employment_status).toLowerCase();
        return st.includes('chính thức') && !insuredIds.has(String(u.id));
      })
      .slice(0, 100)
      .map((u) => {
        const ep = pMap.get(String(u.id)) || {};
        return {
          id: String(u.id),
          label: `${u.employee_code || 'NV'} - ${u.name || u.email}${ep.department ? ` (${ep.department})` : ''}`,
          values: {
            employeeId: String(u.id),
            employeeName: u.name || u.email,
            employeeCode: u.employee_code || '',
            department: ep.department || '',
            startMonth: today.slice(0, 7),
            salaryBase: Math.max(5000000, Number(ep.salary_base || 0)),
            status: 'Đang tham gia',
          },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'enroll_insurance',
      dialogTitle: 'Đăng ký tham gia Bảo hiểm xã hội hàng loạt',
      submitLabel: 'Lưu hồ sơ BHXH',
      hint: 'Chọn một hoặc nhiều nhân sự chính thức đang hoạt động để lập hồ sơ tham gia BHXH, BHYT, BHTN trong một lần thao tác.',
      route: '/admin/insurance/overview',
      affectedItems,
      initialValues: affectedItems[0]?.values || {
        employeeId: payload.employeeId || alertRow.entity_id,
        employeeName: '',
        employeeCode: '',
        department: '',
        startMonth: today.slice(0, 7),
        salaryBase: 5000000,
        status: 'Đang tham gia',
      },
      fields: [
        { name: 'employeeName', label: 'Nhân sự đang chọn', type: 'text', disabled: true },
        { name: 'employeeCode', label: 'Mã nhân viên', type: 'text', disabled: true },
        { name: 'startMonth', label: 'Tháng bắt đầu đóng', type: 'select', required: true, options: buildMonthOptions(today) },
        { name: 'salaryBase', label: 'Mức lương đóng BHXH (VND)', type: 'number', required: true },
        {
          name: 'status',
          label: 'Trạng thái BHXH',
          type: 'select',
          options: [
            { value: 'Đang tham gia', label: 'Đang tham gia' },
            { value: 'Báo tăng mới', label: 'Báo tăng mới' },
          ],
        },
      ],
    };
  }

  // 12. CRM partner missing tax code
  if (code === 'CRM_PARTNER_MISSING_TAX_CODE') {
    const partners = await dbConn.prepare("SELECT * FROM crm_contacts WHERE COALESCE(tax_code, '') = '' ORDER BY created_at DESC").all().catch(() => []);
    const affectedItems = partners.map((c) => ({
      id: c.id,
      label: `${c.name} (${c.contact_type || 'Đối tác'})`,
      values: {
        partnerId: c.id,
        name: c.name || '',
        taxCode: c.tax_code || '',
        phone: c.phone || '',
        email: c.email || '',
        address: c.address || '',
      },
    }));
    return {
      alert: baseAlert,
      dialogKind: 'update_crm_partner',
      dialogTitle: 'Bổ sung Mã số thuế cho Khách hàng / Nhà cung cấp',
      submitLabel: 'Cập nhật đối tác CRM',
      hint: 'Bổ sung mã số thuế để xuất hóa đơn điện tử và đối chiếu thuế đầu vào chính xác.',
      route: '/admin/crm/customers',
      affectedItems,
      initialValues: affectedItems[0]?.values || { partnerId: '', name: '', taxCode: '', phone: '', email: '', address: '' },
      fields: [
        { name: 'name', label: 'Tên khách hàng / Nhà cung cấp', type: 'text', required: true, span: 2 },
        { name: 'taxCode', label: 'Mã số thuế', type: 'text', required: true, placeholder: '10 hoặc 13 chữ số' },
        { name: 'phone', label: 'Số điện thoại', type: 'text' },
        { name: 'email', label: 'Email', type: 'text' },
        { name: 'address', label: 'Địa chỉ', type: 'text', span: 2 },
      ],
    };
  }

  // 13. Overdue tasks / milestones
  if (code === 'TASK_OVERDUE_INCOMPLETE' || code === 'PLAN_MILESTONE_OVERDUE') {
    const affectedItems = [];
    if (code === 'TASK_OVERDUE_INCOMPLETE') {
      const tasks = await dbConn.prepare('SELECT * FROM tasks ORDER BY due_date ASC').all().catch(() => []);
      for (const t of tasks) {
        const due = String(t.due_date || '').slice(0, 10);
        const st = normalizeText(t.status).toLowerCase();
        if (st.includes('hoàn thành') || st.includes('done') || st.includes('hủy')) continue;
        if (!due || due >= today) continue;
        affectedItems.push({
          id: t.id,
          code: t.code || `CV-${String(t.id).slice(0, 6)}`,
          docLines: [`Công việc: ${t.title}`],
          date: due,
          party: t.assignee_name || t.assignee || 'Chưa phân công',
          summary: normalizeText(t.description || `Trạng thái hiện tại: ${t.status || 'Đang mở'}`),
          issueText: `Đã quá hạn từ ngày ${formatDateVn(due)} nhưng vẫn chưa đánh dấu hoàn thành.`,
          fixPreview: 'Bấm Sửa để đánh dấu Hoàn thành, Hủy bỏ hoặc dời ngày hạn mới.',
          label: `${t.title} - Hạn ${formatDateVn(due)} (${t.status || 'Đang mở'})`,
          details: [
            { label: 'Tên công việc', value: t.title || '-' },
            { label: 'Ngày hạn cũ', value: formatDateVn(due) },
            { label: 'Trạng thái hiện tại', value: t.status || 'Đang mở' },
            { label: 'Người phụ trách', value: t.assignee_name || t.assignee || 'Chưa phân công' },
            { label: 'Mô tả', value: t.description || '-' },
          ],
          values: {
            kind: 'task',
            id: t.id,
            title: t.title,
            dueDate: addDaysIso(today, 7),
            status: 'Hoàn thành',
          },
        });
      }
    } else {
      const ms = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('plan_milestones', 'plan_items')").all().catch(() => []);
      for (const m of ms) {
        const p = safeJsonParse(m.payload_json, {});
        const due = String(p.dueDate || p.targetDate || p.endDate || '').slice(0, 10);
        const st = normalizeText(p.status).toLowerCase();
        if (st.includes('hoàn thành') || st.includes('done')) continue;
        if (!due || due >= today) continue;
        const mTitle = p.title || p.name || m.record_key;
        affectedItems.push({
          id: m.record_key,
          code: m.record_key,
          docLines: [`Mốc kế hoạch: ${mTitle}`],
          date: due,
          party: p.owner || p.assignee || '',
          summary: `Trạng thái hiện tại: ${p.status || 'Đang mở'}`,
          issueText: `Đã quá hạn từ ngày ${formatDateVn(due)} nhưng chưa hoàn thành.`,
          fixPreview: 'Bấm Sửa để đánh dấu Hoàn thành hoặc gia hạn ngày mới.',
          label: `${mTitle} - Hạn ${formatDateVn(due)}`,
          values: {
            kind: 'milestone',
            id: m.record_key,
            title: mTitle,
            dueDate: addDaysIso(today, 14),
            status: 'Hoàn thành',
          },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'update_task_or_milestone',
      dialogTitle: code === 'PLAN_MILESTONE_OVERDUE'
        ? `Cập nhật Mốc kế hoạch quá hạn (${affectedItems.length} mục)`
        : `Cập nhật Công việc quá hạn (${affectedItems.length} việc)`,
      submitLabel: 'Lưu tiến độ',
      problemSummary: code === 'PLAN_MILESTONE_OVERDUE'
        ? 'Các mốc kế hoạch dưới đây đã qua ngày dự kiến nhưng vẫn chưa hoàn thành.'
        : 'Các công việc dưới đây đã qua ngày hạn chót nhưng vẫn chưa được đánh dấu hoàn thành.',
      howToResolve: 'Bấm "Xử lý" ở từng dòng để chọn Hoàn thành, Hủy bỏ hoặc dời sang ngày hạn mới.',
      actionHint: 'Chọn trạng thái mới (Hoàn thành / Đang làm và gia hạn / Hủy) rồi bấm Lưu.',
      hint: 'Chọn công việc quá hạn để đánh dấu Hoàn thành hoặc gia hạn ngày đến hạn mới.',
      route: code === 'PLAN_MILESTONE_OVERDUE' ? '/admin/plans/milestones' : '/admin/plans/tasks',
      affectedItems,
      initialValues: affectedItems[0]?.values || { kind: 'task', id: '', title: '', dueDate: addDaysIso(today, 7), status: 'Hoàn thành' },
      fields: [
        { name: 'title', label: 'Tiêu đề', type: 'text', required: true, span: 2 },
        { name: 'dueDate', label: 'Ngày hạn mới', type: 'date', required: true },
        {
          name: 'status',
          label: 'Trạng thái mới',
          type: 'select',
          required: true,
          options: [
            { value: 'Hoàn thành', label: 'Hoàn thành' },
            { value: 'Đang thực hiện', label: 'Đang thực hiện (Gia hạn)' },
            { value: 'Đã hủy', label: 'Hủy bỏ' },
          ],
        },
      ],
    };
  }

  // 14. Proposals / Workflow requests / Attendance pending requests
  if (['PROPOSAL_PENDING_APPROVAL', 'WORKFLOW_PENDING_REQUESTS', 'ATTENDANCE_PENDING_REQUESTS'].includes(code)) {
    const affectedItems = [];
    if (code === 'PROPOSAL_PENDING_APPROVAL') {
      const props = await dbConn.prepare('SELECT * FROM employee_proposals ORDER BY created_at DESC').all().catch(() => []);
      for (const pr of props) {
        const st = normalizeText(pr.status).toLowerCase();
        if (!st.includes('chờ') && st !== 'pending') continue;
        affectedItems.push({
          id: pr.id,
          label: `${pr.title || pr.proposal_type || pr.id.slice(0, 8)} - ${pr.status}`,
          values: { kind: 'proposal', id: pr.id, title: pr.title || '', decision: 'Đã duyệt', note: '' },
        });
      }
    } else if (code === 'ATTENDANCE_PENDING_REQUESTS') {
      const rows = await dbConn.prepare("SELECT scope, record_key, payload_json FROM collection_records WHERE scope IN ('attendance_leave_requests', 'attendance_overtime', 'attendance_explanations')").all().catch(() => []);
      for (const r of rows) {
        const p = safeJsonParse(r.payload_json, {});
        const st = normalizeText(p.status).toLowerCase();
        if (!st.includes('chờ') && st !== 'pending') continue;
        affectedItems.push({
          id: `${r.scope}:${r.record_key}`,
          label: `${p.employeeName || p.employee || 'Nhân sự'} - ${p.type || p.reason || r.scope} - ${p.startDate || p.date || ''}`,
          values: { kind: 'collection', scope: r.scope, id: r.record_key, title: p.reason || p.type || r.record_key, decision: 'Đã duyệt', note: '' },
        });
      }
    } else {
      const rows = await dbConn.prepare("SELECT scope, record_key, payload_json FROM collection_records WHERE scope IN ('workflow_requests', 'business_travels')").all().catch(() => []);
      for (const r of rows) {
        const p = safeJsonParse(r.payload_json, {});
        const st = normalizeText(p.status).toLowerCase();
        if (!st.includes('chờ') && st !== 'pending') continue;
        affectedItems.push({
          id: `${r.scope}:${r.record_key}`,
          label: `${p.title || p.name || r.record_key} - ${p.status || 'Chờ duyệt'}`,
          values: { kind: 'collection', scope: r.scope, id: r.record_key, title: p.title || p.name || r.record_key, decision: 'Đã duyệt', note: '' },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'approve_pending_item',
      dialogTitle: code === 'ATTENDANCE_PENDING_REQUESTS' ? 'Phê duyệt đơn Chấm công / Nghỉ phép' : 'Phê duyệt Đề xuất / Quy trình chờ xử lý',
      submitLabel: 'Xác nhận phê duyệt',
      hint: 'Chọn đơn hoặc đề xuất đang chờ duyệt để phê duyệt hoặc từ chối ngay tại đây.',
      route: route || '/admin/hr/proposals',
      affectedItems,
      initialValues: affectedItems[0]?.values || { kind: 'proposal', id: '', title: '', decision: 'Đã duyệt', note: '' },
      fields: [
        { name: 'title', label: 'Tiêu đề hồ sơ', type: 'text', disabled: true, span: 2 },
        {
          name: 'decision',
          label: 'Quyết định xử lý',
          type: 'select',
          required: true,
          options: [
            { value: 'Đã duyệt', label: 'Phê duyệt' },
            { value: 'Từ chối', label: 'Từ chối' },
          ],
        },
        { name: 'note', label: 'Ghi chú phê duyệt', type: 'text', span: 2 },
      ],
    };
  }

  // 15. Asset depreciation / broken asset repair
  if (code === 'ASSET_MISSING_DEPRECIATION' || code === 'ASSET_BROKEN_NO_REPAIR') {
    const assets = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('asset_items', 'finance_fixed_assets')").all().catch(() => []);
    const affectedItems = assets.map((a) => {
      const p = safeJsonParse(a.payload_json, {});
      const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
      const months = Math.max(12, Number(p.usefulLifeMonths || 36));
      return {
        id: a.record_key,
        label: `${p.code || a.record_key} - ${p.name || 'Tài sản'} (${cost.toLocaleString('vi-VN')} đ)`,
        values: {
          assetKey: a.record_key,
          assetCode: p.code || a.record_key,
          assetName: p.name || a.record_key,
          period: today.slice(0, 7),
          date: today,
          amount: code === 'ASSET_MISSING_DEPRECIATION' ? Math.round(cost / months) : 0,
          note: code === 'ASSET_MISSING_DEPRECIATION' ? `Khấu hao kỳ ${today.slice(0, 7)}` : `Sửa chữa tài sản ${p.name || ''}`,
        },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: code === 'ASSET_MISSING_DEPRECIATION' ? 'create_asset_depreciation' : 'create_asset_repair',
      dialogTitle: code === 'ASSET_MISSING_DEPRECIATION' ? 'Trích khấu hao Tài sản cố định' : 'Lập phiếu Sửa chữa / Bảo trì tài sản',
      submitLabel: code === 'ASSET_MISSING_DEPRECIATION' ? 'Ghi nhận khấu hao' : 'Tạo phiếu sửa chữa',
      hint: 'Mức trích khấu hao hoặc thông tin tài sản được tính sẵn từ nguyên giá tài sản thực tế.',
      route: code === 'ASSET_MISSING_DEPRECIATION' ? '/admin/assets/depreciation' : '/admin/assets/repairs',
      affectedItems,
      initialValues: affectedItems[0]?.values || { assetKey: '', assetCode: '', assetName: '', period: today.slice(0, 7), date: today, amount: 0, note: '' },
      fields: [
        { name: 'assetName', label: 'Tên tài sản', type: 'text', required: true, span: 2 },
        { name: 'period', label: 'Kỳ hạch toán', type: 'select', options: buildMonthOptions(today) },
        { name: 'date', label: 'Ngày thực hiện', type: 'date', required: true },
        { name: 'amount', label: code === 'ASSET_MISSING_DEPRECIATION' ? 'Giá trị khấu hao (VND)' : 'Chi phí dự kiến (VND)', type: 'number', required: true },
        { name: 'note', label: 'Nội dung thực hiện', type: 'text', span: 2 },
      ],
    };
  }

  // 16. Loans, Advances, Budget
  if (['LOAN_OVERDUE_OR_DUE_SOON', 'ADVANCE_OVERDUE_UNSETTLED', 'BUDGET_OVERRUN'].includes(code)) {
    const scopeMap = {
      LOAN_OVERDUE_OR_DUE_SOON: { scope: 'finance_loans', title: 'Ghi nhận trả nợ / gia hạn Khoản vay', btn: 'Lưu giao dịch khoản vay', route: '/admin/finance/cash/loans' },
      ADVANCE_OVERDUE_UNSETTLED: { scope: 'finance_advances', title: 'Hoàn ứng / Thanh toán Tạm ứng', btn: 'Ghi nhận hoàn ứng', route: '/admin/finance/advances' },
      BUDGET_OVERRUN: { scope: 'finance_budgets', title: 'Điều chỉnh hạn mức Ngân sách', btn: 'Cập nhật ngân sách', route: '/admin/finance/budget' },
    };
    const meta = scopeMap[code];
    const rows = await dbConn.prepare('SELECT record_key, payload_json FROM collection_records WHERE scope = ?').all(meta.scope).catch(() => []);
    const affectedItems = rows.map((r) => {
      const p = safeJsonParse(r.payload_json, {});
      const amt = toVndInt(p.remainingAmount ?? p.amount ?? p.plannedAmount ?? p.principal ?? 0);
      return {
        id: r.record_key,
        label: `${p.code || r.record_key} - ${p.name || p.title || p.employeeName || p.lender || 'Khoản mục'} - ${amt.toLocaleString('vi-VN')} đ`,
        values: {
          scope: meta.scope,
          recordKey: r.record_key,
          title: p.name || p.title || p.employeeName || p.lender || r.record_key,
          date: today,
          amount: code === 'BUDGET_OVERRUN' ? toVndInt(p.actualAmount || p.spent || amt) : amt,
          note: `Xử lý cảnh báo ${meta.title}`,
        },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'update_finance_collection',
      dialogTitle: meta.title,
      submitLabel: meta.btn,
      hint: 'Dữ liệu lấy từ hồ sơ thực tế trong hệ thống. Bạn có thể điều chỉnh số tiền và ngày thực hiện trước khi lưu.',
      route: meta.route,
      affectedItems,
      initialValues: affectedItems[0]?.values || { scope: meta.scope, recordKey: '', title: '', date: today, amount: 0, note: '' },
      fields: [
        { name: 'title', label: 'Khoản mục', type: 'text', disabled: true, span: 2 },
        { name: 'date', label: 'Ngày thực hiện', type: 'date', required: true },
        { name: 'amount', label: code === 'BUDGET_OVERRUN' ? 'Hạn mức ngân sách mới (VND)' : 'Số tiền xử lý (VND)', type: 'number', required: true },
        { name: 'note', label: 'Ghi chú', type: 'text', span: 2 },
      ],
    };
  }

  // 17. Bank account incomplete
  if (code === 'BANK_ACCOUNT_INCOMPLETE') {
    const accounts = await dbConn.prepare('SELECT * FROM finance_bank_accounts ORDER BY created_at DESC').all().catch(() => []);
    const affectedItems = accounts
      .filter((a) => !normalizeText(a.ledger_account_code) || !normalizeText(a.account_holder) || !normalizeText(a.bank_name))
      .map((a) => ({
        id: a.id,
        label: `${a.bank_name || 'Ngân hàng'} - ${a.account_number || a.id.slice(0, 8)}`,
        values: {
          bankAccountId: a.id,
          bankName: a.bank_name || '',
          accountHolder: a.account_holder || '',
          ledgerAccountCode: a.ledger_account_code || '1121',
        },
      }));
    return {
      alert: baseAlert,
      dialogKind: 'update_bank_account',
      dialogTitle: 'Hoàn thiện thông tin Tài khoản ngân hàng',
      submitLabel: 'Cập nhật tài khoản NH',
      hint: 'Bổ sung tên ngân hàng, chủ tài khoản và tài khoản kế toán (1121 / 1388) để đối soát sổ cái.',
      route: '/admin/finance/cash/bank-accounts',
      affectedItems,
      initialValues: affectedItems[0]?.values || { bankAccountId: '', bankName: '', accountHolder: '', ledgerAccountCode: '1121' },
      fields: [
        { name: 'bankName', label: 'Tên ngân hàng', type: 'text', required: true },
        { name: 'accountHolder', label: 'Chủ tài khoản', type: 'text', required: true },
        { name: 'ledgerAccountCode', label: 'Tài khoản kế toán', type: 'coa_select', required: true },
      ],
    };
  }

  // 18. Tickets / Backup / Company profile
  if (code === 'TICKET_OVERDUE_OR_UNASSIGNED') {
    const rows = await dbConn.prepare("SELECT scope, record_key, payload_json FROM collection_records WHERE scope IN ('tickets', 'ticket_incidents')").all().catch(() => []);
    const affectedItems = rows.map((r) => {
      const p = safeJsonParse(r.payload_json, {});
      return {
        id: `${r.scope}:${r.record_key}`,
        label: `${p.code || r.record_key} - ${p.title || p.subject || 'Yêu cầu hỗ trợ'}`,
        values: { scope: r.scope, recordKey: r.record_key, title: p.title || p.subject || '', status: 'Đang xử lý', note: '' },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'resolve_ticket',
      dialogTitle: 'Cập nhật và phân công Ticket / Sự cố',
      submitLabel: 'Lưu cập nhật',
      hint: 'Cập nhật trạng thái và ghi chú xử lý cho ticket quá hạn hoặc chưa có người phụ trách.',
      route: '/admin/tickets',
      affectedItems,
      initialValues: affectedItems[0]?.values || { scope: 'tickets', recordKey: '', title: '', status: 'Đã xử lý', note: '' },
      fields: [
        { name: 'title', label: 'Tiêu đề ticket', type: 'text', disabled: true, span: 2 },
        {
          name: 'status',
          label: 'Trạng thái mới',
          type: 'select',
          required: true,
          options: [
            { value: 'Đang xử lý', label: 'Đang xử lý' },
            { value: 'Đã xử lý', label: 'Đã xử lý' },
            { value: 'Đã đóng', label: 'Đã đóng' },
          ],
        },
        { name: 'note', label: 'Nội dung phản hồi', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'SYSTEM_BACKUP_STALE_OR_MISSING') {
    return {
      alert: baseAlert,
      dialogKind: 'create_backup_record',
      dialogTitle: 'Tạo bản sao lưu dữ liệu hệ thống',
      submitLabel: 'Tạo bản sao lưu ngay',
      problemSummary: 'Đã hơn 7 ngày hệ thống chưa có bản sao lưu dữ liệu mới.',
      howToResolve: 'Kiểm tra tên bản sao lưu bên dưới rồi bấm "Tạo bản sao lưu ngay".',
      actionHint: 'Bấm "Tạo bản sao lưu ngay" để lưu lại một bản dự phòng toàn bộ dữ liệu thu chi, hóa đơn và nhân sự tại thời điểm hiện tại.',
      hint: 'Tạo một bản sao lưu dự phòng cho toàn bộ dữ liệu hiện tại.',
      route: '/admin/backup',
      affectedItems: [],
      initialValues: {
        name: `Sao lưu dữ liệu ngày ${formatDateVn(today)}`,
        note: 'Bản sao lưu dự phòng toàn bộ dữ liệu hệ thống',
      },
      fields: [
        { name: 'name', label: 'Tên bản sao lưu', type: 'text', required: true, span: 2 },
        { name: 'note', label: 'Ghi chú', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'COMPANY_PROFILE_INCOMPLETE' || code === 'ACCOUNTING_PROFILE_INCOMPLETE') {
    const kv = await dbConn.prepare("SELECT setting_value AS value_json FROM system_settings WHERE setting_key = 'company_profile' LIMIT 1").get().catch(() => null);
    const cur = kv ? safeJsonParse(kv.value_json, {}) : {};
    const rawVat = normalizeText(cur.vatMethod);
    const normalizedVat = rawVat === 'Khấu trừ' ? 'deduction'
      : rawVat === 'Trực tiếp trên doanh thu' ? 'direct_revenue'
        : rawVat === 'Trực tiếp trên giá trị gia tăng' ? 'direct_added_value'
          : rawVat;
    return {
      alert: baseAlert,
      dialogKind: 'update_company_profile',
      dialogTitle: 'Hoàn tất Hồ sơ kế toán và Pháp nhân doanh nghiệp',
      submitLabel: 'Lưu Hồ sơ kế toán',
      problemSummary: 'Doanh nghiệp chưa khai báo đủ thông tin pháp nhân, chế độ kế toán hoặc phương pháp tính thuế GTGT.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/settings/system',
      affectedItems: [],
      initialValues: {
        companyName: cur.companyName || cur.name || '',
        taxCode: cur.taxCode || '',
        legalForm: cur.legalForm || '',
        companySize: cur.companySize || '',
        industry: cur.industry || '',
        accountingRegime: cur.accountingRegime || 'TT99',
        accountingEffectiveDate: cur.accountingEffectiveDate || today,
        fiscalYearStartMonth: cur.fiscalYearStartMonth ? String(cur.fiscalYearStartMonth) : '1',
        fiscalYearStartDay: cur.fiscalYearStartDay ? String(cur.fiscalYearStartDay) : '1',
        vatMethod: normalizedVat || 'deduction',
        representative: cur.representative || '',
        address: cur.address || '',
      },
      fields: [
        { name: 'companyName', label: 'Tên công ty đầy đủ', type: 'text', required: true, span: 2, placeholder: 'Ví dụ: Công ty Cổ phần Thương mại ABC' },
        { name: 'taxCode', label: 'Mã số thuế', type: 'text', required: true, placeholder: 'Nhập 10 hoặc 13 chữ số' },
        {
          name: 'legalForm',
          label: 'Loại hình pháp nhân',
          type: 'select',
          required: true,
          options: [
            { value: 'joint_stock', label: 'Công ty cổ phần' },
            { value: 'llc_single', label: 'Công ty TNHH một thành viên' },
            { value: 'llc_multiple', label: 'Công ty TNHH từ hai thành viên' },
            { value: 'private_enterprise', label: 'Doanh nghiệp tư nhân' },
            { value: 'partnership', label: 'Công ty hợp danh' },
            { value: 'household_business', label: 'Hộ kinh doanh / cá nhân kinh doanh' },
            { value: 'cooperative', label: 'Hợp tác xã' },
            { value: 'state_owned_enterprise', label: 'Doanh nghiệp nhà nước' },
            { value: 'public_company', label: 'Công ty đại chúng' },
            { value: 'foreign_invested', label: 'Doanh nghiệp FDI' },
            { value: 'branch', label: 'Chi nhánh / đơn vị phụ thuộc' },
            { value: 'other', label: 'Loại hình khác' },
          ],
        },
        {
          name: 'companySize',
          label: 'Quy mô doanh nghiệp',
          type: 'select',
          required: true,
          options: [
            { value: 'micro', label: 'Siêu nhỏ' },
            { value: 'small', label: 'Nhỏ' },
            { value: 'medium', label: 'Vừa' },
            { value: 'large', label: 'Lớn' },
          ],
        },
        { name: 'industry', label: 'Ngành nghề chính', type: 'text', required: true, placeholder: 'Ví dụ: Phần mềm và dịch vụ công nghệ' },
        {
          name: 'accountingRegime',
          label: 'Chế độ kế toán áp dụng',
          type: 'select',
          required: true,
          options: [
            { value: 'TT99', label: 'Thông tư 99/2025/TT-BTC' },
            { value: 'TT133', label: 'Thông tư 133/2016/TT-BTC' },
            { value: 'TT58', label: 'Thông tư 58/2026/TT-BTC (Siêu nhỏ)' },
            { value: 'TT132', label: 'Thông tư 132/2018/TT-BTC' },
            { value: 'TT152', label: 'Thông tư 152 (Hộ kinh doanh)' },
            { value: 'TT71', label: 'Thông tư 71 (Hợp tác xã)' },
            { value: 'TT24', label: 'Thông tư 24' },
            { value: 'other', label: 'Chế độ kế toán khác' },
          ],
        },
        {
          name: 'vatMethod',
          label: 'Phương pháp thuế GTGT',
          type: 'select',
          required: true,
          options: [
            { value: 'deduction', label: 'Khấu trừ GTGT' },
            { value: 'direct_revenue', label: 'Trực tiếp trên doanh thu' },
            { value: 'direct_added_value', label: 'Trực tiếp trên giá trị gia tăng' },
            { value: 'other', label: 'Phương pháp khác' },
          ],
        },
        { name: 'accountingEffectiveDate', label: 'Ngày bắt đầu áp dụng chế độ kế toán', type: 'date', required: true },
        { name: 'representative', label: 'Người đại diện pháp luật', type: 'text', placeholder: 'Họ và tên Giám đốc' },
        { name: 'address', label: 'Địa chỉ trụ sở', type: 'text', span: 2, placeholder: 'Nhập địa chỉ theo giấy phép kinh doanh' },
      ],
    };
  }

  if (code === 'PAYROLL_DRAFT_UNPAID') {
    const sheets = await dbConn.prepare("SELECT scope, record_key, payload_json FROM collection_records WHERE scope IN ('payroll', 'finance_payroll_sheets')").all().catch(() => []);
    const affectedItems = sheets
      .filter((r) => {
        const st = normalizeText(safeJsonParse(r.payload_json, {}).status).toLowerCase();
        return st.includes('nháp') || st.includes('chờ') || st === 'draft' || st === 'pending';
      })
      .map((r) => {
        const p = safeJsonParse(r.payload_json, {});
        return {
          id: `${r.scope}:${r.record_key}`,
          label: `${p.name || p.title || p.period || r.record_key} - ${p.status || 'Nháp'}`,
          values: { scope: r.scope, recordKey: r.record_key, title: p.name || p.title || p.period || r.record_key, status: 'Đã chốt', note: '' },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'approve_payroll_sheet',
      dialogTitle: 'Chốt và phê duyệt Bảng lương',
      submitLabel: 'Chốt Bảng lương',
      hint: 'Chọn bảng lương nháp hoặc chờ duyệt để chốt và chuyển sang trạng thái sẵn sàng chi trả.',
      route: '/admin/finance/payroll',
      affectedItems,
      initialValues: affectedItems[0]?.values || { scope: 'finance_payroll_sheets', recordKey: '', title: '', status: 'Đã chốt', note: '' },
      fields: [
        { name: 'title', label: 'Kỳ bảng lương', type: 'text', disabled: true, span: 2 },
        {
          name: 'status',
          label: 'Trạng thái mới',
          type: 'select',
          required: true,
          options: [
            { value: 'Đã chốt', label: 'Đã chốt bảng lương' },
            { value: 'Đã chi trả', label: 'Đã chi trả xong' },
          ],
        },
        { name: 'note', label: 'Ghi chú', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'INVENTORY_LOW_OR_NEGATIVE') {
    const items = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_inventory'").all().catch(() => []);
    const affectedItems = items
      .filter((r) => {
        const p = safeJsonParse(r.payload_json, {});
        const qty = Number(p.quantity ?? p.stock ?? p.onHand ?? 0);
        const min = Number(p.minStock ?? p.minThreshold ?? 0);
        return qty < 0 || (min > 0 && qty <= min);
      })
      .map((r) => {
        const p = safeJsonParse(r.payload_json, {});
        const curQty = Number(p.quantity ?? p.stock ?? p.onHand ?? 0);
        const minQty = Math.max(10, Number(p.minStock ?? p.minThreshold ?? 10));
        return {
          id: r.record_key,
          label: `${p.code || r.record_key} - ${p.name || 'Hàng hóa'} (Tồn: ${curQty})`,
          values: {
            recordKey: r.record_key,
            itemName: p.name || r.record_key,
            addQuantity: Math.max(1, minQty - curQty + 5),
            unitPrice: toVndInt(p.costPrice ?? p.price ?? 0),
            date: today,
            note: `Nhập bổ sung tồn kho cho ${p.name || r.record_key}`,
          },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'create_inventory_receipt',
      dialogTitle: 'Lập phiếu Nhập kho bổ sung hàng tồn',
      submitLabel: 'Nhập kho ngay',
      hint: 'Số lượng cần nhập bổ sung đã được gợi ý tự động dựa trên mức tồn kho tối thiểu.',
      route: '/admin/finance/inventory/catalog',
      affectedItems,
      initialValues: affectedItems[0]?.values || { recordKey: '', itemName: '', addQuantity: 10, unitPrice: 0, date: today, note: '' },
      fields: [
        { name: 'itemName', label: 'Mặt hàng cần nhập', type: 'text', disabled: true, span: 2 },
        { name: 'addQuantity', label: 'Số lượng nhập thêm', type: 'number', required: true },
        { name: 'unitPrice', label: 'Đơn giá nhập (VND)', type: 'number' },
        { name: 'date', label: 'Ngày nhập kho', type: 'date', required: true },
        { name: 'note', label: 'Ghi chú phiếu nhập', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'ORG_UNITS_MISSING') {
    return {
      alert: baseAlert,
      dialogKind: 'create_org_unit',
      dialogTitle: 'Thêm Đơn vị / Phòng ban tổ chức',
      submitLabel: 'Tạo Đơn vị',
      hint: 'Khai báo phòng ban đầu tiên để gắn cho nhân sự, nguồn thu và bảng lương.',
      route: '/admin/business/org-units',
      affectedItems: [],
      initialValues: { code: 'PB-01', name: 'Phòng Kinh doanh và Vận hành', type: 'Phòng ban', note: '' },
      fields: [
        { name: 'code', label: 'Mã đơn vị', type: 'text', required: true },
        { name: 'name', label: 'Tên đơn vị / Phòng ban', type: 'text', required: true },
        { name: 'type', label: 'Loại đơn vị', type: 'select', options: ORG_UNIT_TYPE_OPTIONS },
        { name: 'note', label: 'Ghi chú', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'TAX_DECLARATION_UNFILED') {
    const rows = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_tax'").all().catch(() => []);
    const affectedItems = rows
      .filter((r) => {
        const st = normalizeText(safeJsonParse(r.payload_json, {}).status).toLowerCase();
        return !st.includes('đã nộp') && !st.includes('hoàn thành') && !st.includes('paid');
      })
      .map((r) => {
        const p = safeJsonParse(r.payload_json, {});
        return {
          id: r.record_key,
          label: `${p.taxType || p.name || r.record_key} - ${toVndInt(p.amount).toLocaleString('vi-VN')} đ - Hạn ${p.dueDate || p.deadline || ''}`,
          values: {
            recordKey: r.record_key,
            taxName: p.taxType || p.name || r.record_key,
            amount: toVndInt(p.amount),
            paidDate: today,
            referenceCode: p.referenceCode || '',
            status: 'Đã nộp',
          },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'record_tax_payment',
      dialogTitle: 'Ghi nhận Nộp thuế vào Ngân sách Nhà nước',
      submitLabel: 'Xác nhận đã nộp thuế',
      hint: 'Cập nhật ngày nộp và số tham chiếu chứng từ nộp thuế NSNN.',
      route: '/admin/finance/tax/declaration',
      affectedItems,
      initialValues: affectedItems[0]?.values || { recordKey: '', taxName: '', amount: 0, paidDate: today, referenceCode: '', status: 'Đã nộp' },
      fields: [
        { name: 'taxName', label: 'Khoản thuế / Tờ khai', type: 'text', disabled: true, span: 2 },
        { name: 'amount', label: 'Số tiền nộp (VND)', type: 'number', required: true },
        { name: 'paidDate', label: 'Ngày nộp thuế', type: 'date', required: true },
        { name: 'referenceCode', label: 'Số chứng từ / Mã tham chiếu eTax', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'USER_ACCOUNT_INACTIVE_PENDING') {
    const users = await dbConn.prepare('SELECT id, name, email, employee_code FROM users WHERE is_active = 0').all().catch(() => []);
    const profiles = await dbConn.prepare('SELECT user_id, employment_status, department, position FROM employee_profiles').all().catch(() => []);
    const pMap = new Map(profiles.map((p) => [String(p.user_id), p]));
    const affectedItems = users
      .filter((u) => {
        const st = normalizeText(pMap.get(String(u.id))?.employment_status).toLowerCase();
        return !st.includes('nghỉ') && !st.includes('resign');
      })
      .map((u) => {
        const p = pMap.get(String(u.id)) || {};
        return {
          id: String(u.id),
          code: u.employee_code || 'NV',
          docLines: [u.employee_code || 'NV'],
          party: u.name || u.email,
          summary: `${p.position || 'Nhân viên'}${p.department ? `, ${p.department}` : ''} (${u.email})`,
          issueText: '',
          fixPreview: '',
          label: `${u.employee_code || 'NV'} - ${u.name || u.email} (${u.email})`,
          details: [
            { label: 'Mã nhân viên', value: u.employee_code || '-' },
            { label: 'Họ và tên', value: u.name || '-' },
            { label: 'Email đăng nhập', value: u.email || '-' },
            { label: 'Phòng ban', value: p.department || 'Chưa gắn phòng ban' },
            { label: 'Trạng thái hồ sơ', value: p.employment_status || 'Chính thức' },
            { label: 'Tài khoản đăng nhập', value: 'Đang tắt (Chưa kích hoạt)' },
          ],
          values: { userId: String(u.id), fullName: u.name || u.email, action: 'activate' },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'update_inactive_user',
      dialogTitle: `Cập nhật tài khoản nhân viên (${affectedItems.length})`,
      submitLabel: 'Cập nhật tài khoản',
      problemSummary: 'Nhân viên đang ghi "Chính thức" nhưng tài khoản bị tắt.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/hr/employees',
      affectedItems,
      initialValues: affectedItems[0]?.values || { userId: '', fullName: '', action: 'activate' },
      fields: [
        { name: 'fullName', label: 'Nhân viên', type: 'text', disabled: true, span: 2 },
        {
          name: 'action',
          label: 'Chọn cách xử lý',
          type: 'select',
          required: true,
          span: 2,
          options: [
            { value: 'activate', label: 'Bật lại tài khoản đăng nhập (nhân viên đang làm việc)' },
            { value: 'resigned', label: 'Đổi hồ sơ sang "Đã nghỉ việc" (nhân viên đã nghỉ)' },
          ],
        },
      ],
    };
  }

  // 19. Deep business & accounting audit alerts (J1..J11 + Documents & Digital Certs)
  if (code === 'CASH_VOUCHER_PENDING_APPROVAL') {
    const rows = await dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE status = 'Chờ duyệt' ORDER BY transaction_date DESC").all().catch(() => []);
    const affectedItems = rows.map((c) => ({
      id: c.id,
      label: `${c.code || c.id.slice(0, 8)} - ${c.transaction_type} ${toVndInt(c.amount).toLocaleString('vi-VN')} đ - ${String(c.transaction_date || '').slice(0, 10)} - ${c.counterparty || 'Đối tượng'}`,
      values: {
        cashId: c.id,
        code: c.code || '',
        decision: 'Đã hoàn thành',
        note: 'Đã kiểm tra và duyệt ghi sổ',
      },
    }));
    return {
      alert: baseAlert,
      dialogKind: 'approve_cash_vouchers',
      dialogTitle: 'Phê duyệt hàng loạt Phiếu thu chi chờ duyệt',
      submitLabel: 'Áp dụng cho phiếu đã chọn',
      hint: 'Đánh dấu chọn một hoặc toàn bộ phiếu thu chi đang Chờ duyệt để hoàn tất ghi sổ ngay trong một lần thao tác.',
      route: '/admin/finance/cash/transactions',
      nativeDialogRoute: '/admin/finance/cash/transactions?openCreate=1',
      nativeDialogLabel: 'Mở Sổ Thu chi',
      affectedItems,
      initialValues: affectedItems[0]?.values || { cashId: '', code: '', decision: 'Đã hoàn thành', note: '' },
      fields: [
        { name: 'code', label: 'Mã phiếu đang xem', type: 'text', disabled: true },
        {
          name: 'decision',
          label: 'Trạng thái áp dụng',
          type: 'select',
          required: true,
          options: [
            { value: 'Đã hoàn thành', label: 'Phê duyệt (Đã hoàn thành)' },
            { value: 'Đã hủy', label: 'Hủy phiếu' },
          ],
        },
        { name: 'note', label: 'Ghi chú phê duyệt', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'CASH_DUPLICATE_VOUCHER_SUSPECT') {
    const rows = await dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE status <> 'Đã hủy' ORDER BY transaction_date DESC").all().catch(() => []);
    const buckets = new Map();
    for (const c of rows) {
      if (!c.counterparty || toVndInt(c.amount) < 100000) continue;
      const key = `${String(c.transaction_date || '').slice(0, 10)}|${c.transaction_type}|${toVndInt(c.amount)}|${normalizeText(c.counterparty).toLowerCase()}`;
      const arr = buckets.get(key) || [];
      arr.push(c);
      buckets.set(key, arr);
    }
    const affectedItems = [];
    for (const arr of buckets.values()) {
      if (arr.length <= 1) continue;
      const bankRefs = arr.map((c) => {
        const sd = String(c.source_document || '');
        return sd.startsWith('bank-tx:') ? sd : '';
      });
      if (bankRefs.every(Boolean) && new Set(bankRefs).size === arr.length) continue;
      for (const c of arr.slice(1)) {
        affectedItems.push({
          id: c.id,
          label: `Nghi trùng: ${c.code || c.id.slice(0, 8)} - ${c.transaction_type} ${toVndInt(c.amount).toLocaleString('vi-VN')} đ - ${String(c.transaction_date || '').slice(0, 10)} - ${c.counterparty}`,
          values: { cashId: c.id, code: c.code || '', note: 'Hủy phiếu bị ghi trùng' },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'cancel_duplicate_vouchers',
      dialogTitle: 'Rà soát và hủy Phiếu thu chi bị ghi trùng',
      submitLabel: 'Hủy các phiếu trùng đã chọn',
      hint: 'Danh sách hiển thị các phiếu lặp lại cùng ngày, đối tượng và số tiền (bản gốc đầu tiên đã được giữ lại). Chọn các phiếu trùng cần hủy.',
      route: '/admin/finance/cash/transactions',
      affectedItems,
      initialValues: affectedItems[0]?.values || { cashId: '', code: '', note: 'Hủy do trùng chứng từ thu chi' },
      fields: [
        { name: 'code', label: 'Mã phiếu đang xem', type: 'text', disabled: true },
        { name: 'note', label: 'Lý do hủy phiếu trùng', type: 'text', required: true, span: 2 },
      ],
    };
  }

  if (code === 'EINVOICE_VAT_MATH_MISMATCH') {
    const rows = await dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status NOT IN ('cancelled', 'voided_draft', 'replaced') ORDER BY issued_date DESC").all().catch(() => []);
    const affectedItems = [];
    const review = [];
    for (const e of rows) {
      const sub = toVndInt(e.subtotal_amount);
      const vat = toVndInt(e.vat_amount);
      const tot = toVndInt(e.total_amount);
      if (tot <= 0) continue;
      const rate = Number(e.vat_rate || 0);
      const expectedVat = rate > 0 ? Math.round(sub * rate / 100) : 0;
      if (Math.abs((sub + vat) - tot) > 5 || (rate > 0 && Math.abs(expectedVat - vat) > 200)) {
        const target = canRecalculateDraft(e) ? affectedItems : review;
        target.push({
          id: e.id,
          label: `${e.invoice_number || e.reference_code} - Tổng ${tot.toLocaleString('vi-VN')} đ (Trước thuế ${sub.toLocaleString('vi-VN')} + VAT ${vat.toLocaleString('vi-VN')}) - ${e.status}`,
          values: {
            einvoiceId: e.id,
            referenceCode: e.invoice_number || e.reference_code || '',
            vatRate: String(rate),
          },
        });
      }
    }
    if (!affectedItems.length) return invoiceReview(baseAlert, 'Rà soát tiền thuế hóa đơn', review);
    return {
      alert: baseAlert,
      dialogKind: 'fix_einvoice_vat_math',
      dialogTitle: 'Tính lại thuế GTGT trên bản nháp',
      submitLabel: 'Chuẩn hóa công thức thuế GTGT',
      hint: 'Giữ nguyên tổng thanh toán của từng bản nháp.' + (review.length ? ` Còn ${review.length} hóa đơn cần mở trang chi tiết để đối chiếu.` : ''),
      route: '/admin/finance/e-invoice/list',
      affectedItems,
      initialValues: affectedItems[0].values,
      fields: [
        { name: 'referenceCode', label: 'Số hóa đơn / Mã tham chiếu', type: 'text', disabled: true },
        {
          name: 'vatRate',
          label: 'Thuế suất GTGT áp dụng',
          type: 'select',
          required: true,
          options: [
            { value: '10', label: '10%' },
            { value: '8', label: '8%' },
            { value: '5', label: '5%' },
            { value: '0', label: '0%' },
          ],
        },
      ],
    };
  }

  if (code === 'EINVOICE_REPLACEMENT_PENDING') {
    const rows = await dbConn.prepare(`SELECT c.*, p.invoice_number AS original_number, p.reference_code AS original_reference
      FROM tax_hub_einvoices c LEFT JOIN tax_hub_einvoices p ON p.id = c.parent_einvoice_id
      WHERE c.parent_einvoice_id IS NOT NULL ORDER BY c.created_at DESC`).all();
    return invoiceReview(baseAlert, 'Hóa đơn thay thế chưa phát hành', pendingReplacements(rows).map(row => ({
      id: row.id, entityType: 'tax_hub_einvoice', entityId: row.id,
      label: `${row.reference_code} thay thế cho ${row.original_number || row.original_reference || row.parent_einvoice_id}`,
      status: ({ draft: 'Bản nháp', queued: 'Chờ gửi', processing: 'Đang xử lý', failed: 'Phát hành lỗi' })[row.status],
      amount: toVndInt(row.total_amount), values: {},
    })));
  }

  if (code === 'EINVOICE_AMOUNT_MISMATCH') {
    const einvRows = await dbConn.prepare("SELECT * FROM tax_hub_einvoices ORDER BY issued_date DESC").all();
    const bankRows = await dbConn.prepare('SELECT id, amount, reference_code, transaction_date, content FROM tax_hub_bank_transactions').all();
    const cashRows = await dbConn.prepare("SELECT id, code, amount, transaction_date, counterparty FROM finance_cash_transactions WHERE status <> 'Đã hủy'").all();
    const bankById = new Map(bankRows.map((b) => [b.id, b]));
    const cashById = new Map(cashRows.map((c) => [c.id, c]));
    const evRows = await dbConn.prepare("SELECT entity_id FROM alert_evidence_attachments WHERE entity_type = 'tax_hub_einvoice'").all();
    const evIds = new Set(evRows.map((r) => r.entity_id));

    const excluded = replacedInvoiceIds(einvRows);
    for (const row of pendingReplacements(einvRows)) excluded.add(row.parent_einvoice_id);
    const adjusted = new Set(einvRows.filter(row => row.adjustment_type === 'adjust' && !['cancelled', 'voided_draft'].includes(row.status)).map(row => row.parent_einvoice_id));
    const affectedItems = [];
    const review = [];
    for (const e of einvRows) {
      if (excluded.has(e.id) || evIds.has(e.id)) continue;
      const mismatch = invoiceAmountMismatch(e, bankById.get(e.bank_tx_id), cashById.get(e.cash_transaction_id));
      if (!mismatch) continue;
      const { invTotal, txAmt, variance } = mismatch;
      const buyer = safeJsonParse(e.buyer_json, {});
      const warning = mismatch.conflict ? ' (sao kê và phiếu thu chi khác số tiền)' : '';
      const editable = e.status === 'draft' ? canRecalculateDraft(e)
        : e.status === 'issued' && e.invoice_number && e.invoice_series && e.adjustment_type !== 'adjust' && !adjusted.has(e.id);
      const target = editable && !mismatch.conflict && txAmt > 0 ? affectedItems : review;
      target.push({
        id: `tax_hub_einvoice:${e.id}`,
        entityType: 'tax_hub_einvoice',
        entityId: e.id,
        code: `HĐ ${e.invoice_series || ''}${e.invoice_number || e.reference_code}`,
        date: String(e.issued_date || '').slice(0, 10),
        party: buyer.name || 'Người mua',
        summary: `Hóa đơn ${invTotal.toLocaleString('vi-VN')} đ / Chứng từ ${txAmt.toLocaleString('vi-VN')} đ${warning}`,
        warningTag: `Lệch ${Math.abs(variance).toLocaleString('vi-VN')} đ`,
        severity: 'error',
        amount: invTotal,
        status: e.status === 'draft' ? 'Bản nháp' : 'Đã phát hành',
        label: `HĐ ${e.invoice_number || e.reference_code} - ${invTotal.toLocaleString('vi-VN')} đ vs Chứng từ ${txAmt.toLocaleString('vi-VN')} đ`,
        details: [
          { label: 'Số hóa đơn', value: `${e.invoice_series || ''}${e.invoice_number || e.reference_code} (${e.status})` },
          { label: 'Tiền trên hóa đơn', value: `${invTotal.toLocaleString('vi-VN')} đ` },
          { label: 'Tiền sao kê / thu chi', value: `${txAmt.toLocaleString('vi-VN')} đ (${mismatch.code || '-'})` },
          { label: 'Chênh lệch', value: `${(invTotal - txAmt).toLocaleString('vi-VN')} đ` },
        ],
        values: {
          einvoiceId: e.id,
          referenceCode: `${e.invoice_series || ''}${e.invoice_number || e.reference_code || ''}`,
          correctTotalAmount: txAmt,
          actionMode: e.status === 'draft' ? 'sync_draft_amount' : 'create_replacement_draft',
          note: '',
        },
      });
    }
    if (!affectedItems.length) return invoiceReview(baseAlert, 'Đối chiếu hóa đơn với sao kê và phiếu thu chi', review);
    return {
      alert: baseAlert,
      dialogKind: 'fix_einvoice_amount_mismatch',
      dialogTitle: `Xử lý hóa đơn lệch số tiền với sao kê / thu chi (${affectedItems.length})`,
      submitLabel: 'Áp dụng xử lý',
      problemSummary: 'Tổng tiền hóa đơn không khớp sao kê hoặc phiếu thu chi.' + (review.length ? ` Còn ${review.length} hóa đơn cần đối chiếu tại trang chi tiết.` : ''),
      howToResolve: 'Kiểm tra chứng từ và thủ tục thỏa thuận hoặc thông báo theo trường hợp áp dụng. Lập nháp chưa thay đổi hiệu lực hóa đơn gốc.',
      actionHint: '',
      hint: '',
      route: '/admin/finance/e-invoice/list',
      affectedItems,
      totalAffectedCount: affectedItems.length,
      initialValues: affectedItems[0]?.values || {
        einvoiceId: '',
        referenceCode: '',
        correctTotalAmount: 0,
        actionMode: 'create_replacement_draft',
        note: '',
      },
      fields: [
        { name: 'referenceCode', label: 'Số hóa đơn', type: 'text', disabled: true },
        { name: 'correctTotalAmount', label: 'Số tiền đúng theo chứng từ (VND)', type: 'number', required: true },
        {
          name: 'actionMode',
          label: 'Cách xử lý',
          type: 'select',
          required: true,
          span: 2,
          options: [
            { value: 'create_replacement_draft', label: 'Lập bản nháp hóa đơn thay thế' },
            { value: 'sync_draft_amount', label: 'Cập nhật lại số tiền bản nháp cho khớp sao kê / thu chi' },
            { value: 'mark_verified_rounding', label: 'Ghi nhận chênh lệch làm tròn / phí hợp lệ (kèm giải trình)' },
          ],
        },
        { name: 'note', label: 'Ghi chú đối chiếu', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'EINVOICE_FUTURE_DATE') {
    const rows = await dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted') ORDER BY issued_date DESC").all().catch(() => []);
    const affectedItems = rows
      .filter((e) => {
        const d = String(e.issued_date || '').slice(0, 10);
        return Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d > today);
      })
      .map((e) => ({
        id: e.id,
        label: `HĐ ${e.invoice_number || e.reference_code} - Ngày lập ${String(e.issued_date || '').slice(0, 10)} - ${toVndInt(e.total_amount).toLocaleString('vi-VN')} đ`,
        values: { einvoiceId: e.id, referenceCode: e.invoice_number || e.reference_code || '', issuedDate: today },
      }));
    return invoiceReview(baseAlert, 'Rà soát ngày lập hóa đơn', affectedItems);
  }

  if (code === 'FINANCE_DOC_OVERPAID') {
    const rows = await dbConn.prepare('SELECT * FROM finance_documents WHERE paid_amount > amount AND amount > 0 ORDER BY document_date DESC').all().catch(() => []);
    const affectedItems = rows.map((d) => ({
      id: d.id,
      label: `${d.code} - ${d.partner_name || 'Đối tác'} - Đã thu/chi ${toVndInt(d.paid_amount).toLocaleString('vi-VN')} / ${toVndInt(d.amount).toLocaleString('vi-VN')} đ`,
      values: { docId: d.id, code: d.code, amount: toVndInt(d.amount), paidAmount: toVndInt(d.amount) },
    }));
    return {
      alert: baseAlert,
      dialogKind: 'fix_overpaid_doc',
      dialogTitle: 'Chuẩn hóa số tiền đã thanh toán trên chứng từ',
      submitLabel: 'Cân bằng bằng giá trị chứng từ',
      hint: 'Điều chỉnh số tiền đã thu/chi về đúng giá trị chứng từ gốc cho các chứng từ bị ghi vượt.',
      route: '/admin/finance/sales/orders',
      nativeDialogRoute: '/admin/finance/sales/orders?openCreate=1',
      nativeDialogLabel: 'Mở form Chứng từ bán hàng',
      affectedItems,
      initialValues: affectedItems[0]?.values || { docId: '', code: '', amount: 0, paidAmount: 0 },
      fields: [
        { name: 'code', label: 'Mã chứng từ', type: 'text', disabled: true },
        { name: 'paidAmount', label: 'Số tiền thanh toán chuẩn (VND)', type: 'number', required: true },
      ],
    };
  }

  if (code === 'CONTRACT_INVALID_DATE_RANGE' || code === 'CONTRACT_ZERO_VALUE_ACTIVE') {
    const allC = await dbConn.prepare('SELECT * FROM contracts ORDER BY created_at DESC').all().catch(() => []);
    const matched = code === 'CONTRACT_INVALID_DATE_RANGE'
      ? allC.filter((c) => {
          const s = String(c.start_date || '').slice(0, 10);
          const e = String(c.end_date || '').slice(0, 10);
          return Boolean(/^\d{4}-\d{2}-\d{2}$/.test(s) && /^\d{4}-\d{2}-\d{2}$/.test(e) && s > e);
        })
      : allC.filter((c) => {
          const st = normalizeText(c.status).toLowerCase();
          return st.includes('hiệu lực') && normalizeText(c.contract_category).toLowerCase() !== 'nda' && toVndInt(c.salary) <= 0 && toVndInt(c.contract_value) <= 0;
        });
    const affectedItems = matched.map((c) => ({
      id: c.id,
      label: `${c.code} - ${c.party_b_name || c.employee_name || ''} - ${c.start_date || ''} -> ${c.end_date || 'KTH'}`,
      values: {
        mode: 'update',
        contractId: c.id,
        code: c.code,
        name: c.name,
        employeeName: c.party_b_name || c.employee_name || '',
        department: c.department || '',
        startDate: String(c.start_date || today).slice(0, 10),
        endDate: addDaysIso(String(c.start_date || today).slice(0, 10), 365),
        salary: Math.max(5000000, toVndInt(c.salary || c.contract_value || 0)),
        status: c.status || 'Còn hiệu lực',
      },
    }));
    return {
      alert: baseAlert,
      dialogKind: 'create_or_update_contract',
      dialogTitle: code === 'CONTRACT_INVALID_DATE_RANGE' ? 'Sửa khoảng ngày hiệu lực Hợp đồng' : 'Bổ sung mức lương hoặc giá trị Hợp đồng',
      submitLabel: 'Cập nhật Hợp đồng',
      hint: 'Chỉnh sửa ngày bắt đầu, ngày kết thúc hoặc mức lương/giá trị hợp đồng để đồng bộ bảng lương và pháp lý.',
      route: '/admin/hr/contracts',
      nativeDialogRoute: '/admin/hr/contracts?openCreate=1',
      nativeDialogLabel: 'Mở form Hợp đồng',
      affectedItems,
      initialValues: affectedItems[0]?.values || { mode: 'update', contractId: '', code: '', name: '', employeeName: '', startDate: today, endDate: addDaysIso(today, 365), salary: 5000000, status: 'Còn hiệu lực' },
      fields: [
        { name: 'code', label: 'Số hợp đồng', type: 'text', disabled: true },
        { name: 'employeeName', label: 'Người lao động / Đối tác', type: 'text', disabled: true },
        { name: 'startDate', label: 'Ngày bắt đầu', type: 'date', required: true },
        { name: 'endDate', label: 'Ngày kết thúc', type: 'date' },
        { name: 'salary', label: 'Mức lương / Giá trị (VND)', type: 'number', required: true },
        { name: 'status', label: 'Trạng thái', type: 'text' },
      ],
    };
  }

  if (code === 'EMPLOYEE_DUPLICATE_IDENTITY') {
    const [users, profiles] = await Promise.all([
      dbConn.prepare('SELECT id, name, email, employee_code FROM users').all().catch(() => []),
      dbConn.prepare('SELECT * FROM employee_profiles').all().catch(() => []),
    ]);
    const uMap = new Map(users.map((u) => [String(u.id), u]));
    const phoneBuckets = new Map();
    for (const ep of profiles) {
      const ph = String(ep.phone || '').replace(/\D/g, '');
      if (ph.length < 9) continue;
      const arr = phoneBuckets.get(ph) || [];
      arr.push(ep);
      phoneBuckets.set(ph, arr);
    }
    const affectedItems = [];
    for (const [ph, arr] of phoneBuckets.entries()) {
      if (arr.length <= 1) continue;
      for (const ep of arr) {
        const u = uMap.get(String(ep.user_id)) || {};
        affectedItems.push({
          id: String(ep.user_id),
          label: `${u.employee_code || 'NV'} - ${u.name || u.email || ep.user_id} - SĐT trùng: ${ep.phone || ph}`,
          values: { userId: String(ep.user_id), fullName: u.name || u.email || '', phone: ep.phone || '' },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'fix_duplicate_employee_phone',
      dialogTitle: 'Cập nhật số điện thoại bị trùng giữa hồ sơ nhân sự',
      submitLabel: 'Lưu số điện thoại mới',
      hint: 'Chọn hồ sơ nhân sự bị nhập nhầm số điện thoại để sửa lại cho đúng từng người.',
      route: '/admin/hr/employees',
      affectedItems,
      initialValues: affectedItems[0]?.values || { userId: '', fullName: '', phone: '' },
      fields: [
        { name: 'fullName', label: 'Nhân sự', type: 'text', disabled: true, span: 2 },
        { name: 'phone', label: 'Số điện thoại mới', type: 'text', required: true, span: 2 },
      ],
    };
  }

  if (code === 'CRM_DEBT_EXCEEDS_CREDIT_LIMIT') {
    const rows = await dbConn.prepare('SELECT * FROM crm_contacts WHERE credit_limit > 0 AND debt_balance > credit_limit ORDER BY debt_balance DESC').all().catch(() => []);
    const affectedItems = rows.map((c) => ({
      id: c.id,
      label: `${c.name} - Dư nợ ${toVndInt(c.debt_balance).toLocaleString('vi-VN')} đ / Hạn mức ${toVndInt(c.credit_limit).toLocaleString('vi-VN')} đ`,
      values: { partnerId: c.id, name: c.name, creditLimit: toVndInt(c.debt_balance) },
    }));
    return {
      alert: baseAlert,
      dialogKind: 'update_crm_credit_limit',
      dialogTitle: 'Điều chỉnh Hạn mức công nợ Khách hàng',
      submitLabel: 'Cập nhật Hạn mức tín dụng',
      hint: 'Điều chỉnh hạn mức công nợ phù hợp hoặc kiểm tra thu hồi công nợ khách hàng quá hạn mức.',
      route: '/admin/crm/customers',
      affectedItems,
      initialValues: affectedItems[0]?.values || { partnerId: '', name: '', creditLimit: 0 },
      fields: [
        { name: 'name', label: 'Khách hàng', type: 'text', disabled: true, span: 2 },
        { name: 'creditLimit', label: 'Hạn mức tín dụng mới (VND)', type: 'number', required: true, span: 2 },
      ],
    };
  }

  if (code === 'ASSET_ZERO_USEFUL_LIFE') {
    const rows = await dbConn.prepare("SELECT scope, record_key, payload_json FROM collection_records WHERE scope IN ('finance_fixed_assets', 'assets', 'asset_items')").all().catch(() => []);
    const affectedItems = rows
      .filter((r) => {
        const p = safeJsonParse(r.payload_json, {});
        return toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0) >= 30000000 && Number(p.usefulLifeMonths ?? p.depreciationMonths ?? 0) <= 0;
      })
      .map((r) => {
        const p = safeJsonParse(r.payload_json, {});
        return {
          id: `${r.scope}:${r.record_key}`,
          label: `${p.code || r.record_key} - ${p.name || 'Tài sản cố định'} - Nguyên giá ${toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice).toLocaleString('vi-VN')} đ`,
          values: { scope: r.scope, recordKey: r.record_key, assetName: p.name || r.record_key, usefulLifeMonths: 36 },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'update_asset_useful_life',
      dialogTitle: 'Khai báo số tháng sử dụng hữu ích Tài sản cố định',
      submitLabel: 'Lưu thời gian khấu hao',
      hint: 'Thiết lập số tháng trích khấu hao (ví dụ 36 hoặc 60 tháng) theo Thông tư 45/2013/TT-BTC cho các tài sản đã chọn.',
      route: '/admin/assets/depreciation',
      affectedItems,
      initialValues: affectedItems[0]?.values || { scope: 'finance_fixed_assets', recordKey: '', assetName: '', usefulLifeMonths: 36 },
      fields: [
        { name: 'assetName', label: 'Tài sản cố định', type: 'text', disabled: true, span: 2 },
        { name: 'usefulLifeMonths', label: 'Thời gian khấu hao (tháng)', type: 'number', required: true },
      ],
    };
  }

  if (code === 'GL_FUTURE_OR_MISSING_DATE') {
    const rows = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all().catch(() => []);
    const affectedItems = rows
      .filter((r) => {
        const p = safeJsonParse(r.payload_json, {});
        const d = String(p.entryDate || p.date || '').slice(0, 10);
        return !d || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today;
      })
      .map((r) => {
        const p = safeJsonParse(r.payload_json, {});
        return {
          id: r.record_key,
          label: `${p.voucherCode || r.record_key} - Nợ ${p.debitAccount || '?'} / Có ${p.creditAccount || '?'} - Ngày cũ: ${p.entryDate || p.date || 'Trống'}`,
          values: { recordKey: r.record_key, voucherCode: p.voucherCode || r.record_key, entryDate: today },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'fix_gl_entry_date',
      dialogTitle: 'Cập nhật ngày hạch toán cho bút toán Sổ cái',
      submitLabel: 'Áp dụng ngày hạch toán',
      hint: 'Điều chỉnh ngày hạch toán hợp lệ cho một hoặc nhiều bút toán Sổ cái bị thiếu hoặc ghi sai ngày tương lai.',
      route: '/admin/finance/general/other',
      affectedItems,
      initialValues: affectedItems[0]?.values || { recordKey: '', voucherCode: '', entryDate: today },
      fields: [
        { name: 'voucherCode', label: 'Số chứng từ', type: 'text', disabled: true },
        { name: 'entryDate', label: 'Ngày hạch toán hợp lệ', type: 'date', required: true },
      ],
    };
  }

  if (code === 'DOCUMENT_PENDING_REVIEW') {
    const rows = await dbConn.prepare("SELECT id, code, name, status FROM contracts WHERE status IN ('Chờ ký', 'Chờ duyệt') ORDER BY created_at DESC").all();
    return {
      alert: baseAlert, dialogKind: 'navigate_contract_review',
      dialogTitle: 'Hợp đồng chờ ký hoặc duyệt', submitLabel: 'Mở hợp đồng',
      hint: 'Kiểm tra từng hợp đồng trước khi ký hoặc duyệt.',
      route: '/admin/documents/contracts', initialValues: {}, fields: [],
      affectedItems: rows.map(row => ({
        id: row.id, label: `${row.code} - ${row.name} - ${row.status}`, values: {},
      })),
    };
  }

  if (code === 'CERT_EXPIRED_OR_EXPIRING') {
    const rows = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_digital_signatures'").all().catch(() => []);
    const affectedItems = rows.map((r) => {
      const p = safeJsonParse(r.payload_json, {});
      return {
        id: r.record_key,
        label: `${p.name || p.subject || r.record_key} - Hết hạn ${String(p.validTo || p.expiryDate || '').slice(0, 10) || 'Chưa rõ'}`,
        values: { recordKey: r.record_key, certName: p.name || p.subject || r.record_key, validTo: addDaysIso(today, 365), status: 'Đang hoạt động' },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'update_digital_cert',
      dialogTitle: 'Gia hạn thời hạn Chứng thư số',
      submitLabel: 'Lưu gia hạn chứng thư số',
      hint: 'Cập nhật ngày hết hạn mới sau khi đã gia hạn USB Token hoặc chữ ký số từ xa.',
      route: '/admin/digital-signature/certificates',
      affectedItems,
      initialValues: affectedItems[0]?.values || { recordKey: '', certName: '', validTo: addDaysIso(today, 365), status: 'Đang hoạt động' },
      fields: [
        { name: 'certName', label: 'Chứng thư số', type: 'text', disabled: true, span: 2 },
        { name: 'validTo', label: 'Ngày hết hạn mới', type: 'date', required: true },
      ],
    };
  }

  if (code === 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER' || code === 'EINVOICE_CUSTOM_BUYER_NO_TAX') {
    const allEinvs = await dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status NOT IN ('cancelled', 'voided_draft', 'replaced') ORDER BY issued_date DESC").all().catch(() => []);
    const replacedParentIds = replacedInvoiceIds(allEinvs);
    const matched = allEinvs.filter((e) => {
      if (replacedParentIds.has(normalizeText(e.id))) return false;
      const b = safeJsonParse(e.buyer_json, {});
      const bName = normalizeText(b?.name);
      if (code === 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER') {
        return detectPaymentIntermediaryBuyer(bName).isIntermediary;
      }
      return ['draft', 'failed'].includes(e.status) && !detectPaymentIntermediaryBuyer(bName).isIntermediary && isCustomNonDefaultBuyerName(bName) && !normalizeText(b?.taxCode);
    });
    const draftItems = matched.filter((e) => ['draft', 'failed'].includes(e.status));
    const issuedItems = matched.filter((e) => ['issued', 'adjusted'].includes(e.status));
    const hasOnlyIssued = draftItems.length === 0 && issuedItems.length > 0;
    const affectedItems = matched.slice(0, 2000).map((e) => {
      const b = safeJsonParse(e.buyer_json, {});
      const items = safeJsonParse(e.items_json, []);
      const first = Array.isArray(items) && items[0] ? items[0] : {};
      const bName = normalizeText(b?.name || '');
      const inter = detectPaymentIntermediaryBuyer(bName);
      const invCode = e.invoice_number ? `HĐ ${e.invoice_series || ''}${e.invoice_number}` : e.reference_code;
      const amt = toVndInt(e.total_amount);
      const itemName = normalizeText(first.item_name || first.name || 'Hóa đơn');
      return {
        id: e.id,
        code: invCode,
        docLines: [e.invoice_number ? `HĐ ${e.invoice_series || ''}${e.invoice_number}` : e.reference_code],
        date: String(e.issued_date || e.created_at || '').slice(0, 10),
        party: bName,
        summary: itemName,
        issueText: inter.isIntermediary ? `Ghi nhầm ví ${inter.matchedProvider}` : '',
        fixPreview: '',
        amount: amt,
        status: '',
        warningTag: inter.isIntermediary ? `Ghi nhầm ${inter.matchedProvider}` : '',
        severity: inter.isIntermediary ? 'error' : 'warning',
        evidenceSummary: e.status === 'issued' ? 'Đã xuất' : 'Bản nháp',
        entityType: 'tax_hub_einvoice',
        entityId: e.id,
        label: `${invCode} - "${bName}" - ${amt.toLocaleString('vi-VN')} đ`,
        details: [
          { label: 'Số hóa đơn', value: `${invCode} (mã ${e.reference_code})` },
          { label: 'Mã cơ quan thuế', value: e.cqt_code || 'Chưa cấp (đang là bản nháp)' },
          { label: 'Ngày lập', value: formatDateVn(e.issued_date || e.created_at) },
          { label: 'Người mua đang ghi', value: `${bName}${inter.isIntermediary ? ` (${inter.matchedProvider})` : ''}` },
          { label: 'Hàng hóa, dịch vụ', value: `${itemName} (thuế ${Number(e.vat_rate || 0)}%)` },
          { label: 'Tổng tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
          { label: 'Trạng thái', value: e.status === 'issued' ? 'Đã xuất (cần thay thế hóa đơn)' : 'Bản nháp (sửa trực tiếp được)' },
        ],
        values: {
          einvoiceId: e.id,
          buyerName: DEFAULT_CONSUMER_BUYER_NAME,
        },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: hasOnlyIssued ? 'navigate_intermediary_issued' : 'fix_einvoice_buyer_name',
      dialogTitle: hasOnlyIssued
        ? `Thay thế hóa đơn sai tên người mua (${matched.length})`
        : code === 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER'
          ? `Sửa tên người mua ghi nhầm ví (${matched.length})`
          : `Kiểm tra tên người mua trên bản nháp (${matched.length})`,
      submitLabel: hasOnlyIssued ? 'Mở danh sách để thay thế' : 'Đổi tên người mua',
      problemSummary: hasOnlyIssued
        ? 'Các hóa đơn đã xuất đang ghi nhầm tên ví thanh toán.'
        : code === 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER'
          ? 'Các bản nháp hóa đơn đang ghi nhầm tên ví thanh toán.'
          : 'Các bản nháp đang ghi tên riêng khác mặc định "Bán cho người tiêu dùng".',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: code === 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER'
        ? '/admin/finance/e-invoice/list?status=intermediary_buyer'
        : '/admin/finance/e-invoice/list?status=non_default_buyer',
      affectedItems,
      totalAffectedCount: matched.length,
      initialValues: {
        einvoiceId: affectedItems[0]?.id || '',
        buyerName: DEFAULT_CONSUMER_BUYER_NAME,
      },
      fields: hasOnlyIssued
        ? []
        : [
            { name: 'buyerName', label: 'Tên người mua mới', type: 'text', required: true, span: 2, placeholder: DEFAULT_CONSUMER_BUYER_NAME },
          ],
    };
  }

  if (code === 'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER') {
    const allSales = await dbConn.prepare("SELECT * FROM finance_documents WHERE document_type IN ('sale', 'invoice') AND status <> 'Đã hủy' ORDER BY document_date DESC, created_at DESC").all().catch(() => []);
    const matched = allSales.filter((d) => detectPaymentIntermediaryBuyer(d.partner_name || '').isIntermediary);
    const affectedItems = matched.map((d) => {
      const inter = detectPaymentIntermediaryBuyer(d.partner_name || '');
      const amt = toVndInt(d.amount);
      return {
        id: d.id,
        code: d.code || d.id.slice(0, 10),
        docLines: [d.code || d.id.slice(0, 10)],
        date: String(d.document_date || '').slice(0, 10),
        party: normalizeText(d.partner_name),
        summary: normalizeText(d.description || d.subtype || 'Đơn bán hàng'),
        issueText: `Ghi nhầm ${inter.matchedProvider}`,
        fixPreview: '',
        amount: amt,
        status: '',
        warningTag: `Sai khách hàng - ${inter.matchedProvider}`,
        severity: 'error',
        evidenceSummary: d.subtype || 'Đơn bán hàng',
        entityType: 'finance_document',
        entityId: d.id,
        label: `${d.code} - ${amt.toLocaleString('vi-VN')} đ - ${d.partner_name}`,
        details: [
          { label: 'Mã đơn bán hàng', value: d.code || d.id },
          { label: 'Ngày', value: formatDateVn(d.document_date) },
          { label: 'Khách hàng đang ghi', value: `${d.partner_name} (${inter.matchedProvider})` },
          { label: 'Số tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
          { label: 'Nội dung', value: d.description || '-' },
          { label: 'Trạng thái', value: d.status || '-' },
        ],
        values: {
          docId: d.id,
          actionMode: 'reset_buyer',
          partnerName: DEFAULT_CONSUMER_BUYER_NAME,
        },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'fix_sales_doc_buyer',
      dialogTitle: `Sửa tên khách ghi nhầm ví (${matched.length})`,
      submitLabel: 'Áp dụng',
      problemSummary: 'Các đơn bán hàng đang ghi nhầm tên ví thanh toán làm khách hàng.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/sales/orders',
      nativeDialogRoute: '/admin/finance/sales/orders?openCreate=1',
      nativeDialogLabel: 'Mở form Chứng từ bán hàng',
      affectedItems,
      totalAffectedCount: matched.length,
      initialValues: {
        actionMode: 'reset_buyer',
        partnerName: DEFAULT_CONSUMER_BUYER_NAME,
      },
      fields: [
        {
          name: 'actionMode',
          label: 'Chọn cách xử lý',
          type: 'select',
          required: true,
          span: 2,
          options: [
            { value: 'reset_buyer', label: 'Đổi tên khách hàng thành "Bán cho người tiêu dùng"' },
            { value: 'cancel_duplicate', label: 'Hủy các đơn bán hàng lập thừa' },
          ],
        },
        { name: 'partnerName', label: 'Tên khách hàng mới', type: 'text', span: 2, placeholder: DEFAULT_CONSUMER_BUYER_NAME },
      ],
    };
  }

  if (code === 'CASH_PAYMENT_INTERMEDIARY_BUYER') {
    const [allCash, internalTransferRows] = await Promise.all([
      dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Thu' AND status <> 'Đã hủy' ORDER BY transaction_date DESC, created_at DESC").all().catch(() => []),
      dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_internal_transfers'").all().catch(() => []),
    ]);
    const internalTransferIndex = buildInternalTransferIndex(internalTransferRows);
    const matched = allCash.filter((c) => !isNonSalesOrInternalCash(c, internalTransferIndex) && detectPaymentIntermediaryBuyer(c.counterparty || '').isIntermediary);
    const affectedItems = matched.map((c) => {
      const inter = detectPaymentIntermediaryBuyer(c.counterparty || '');
      const amt = toVndInt(c.amount);
      return {
        id: c.id,
        code: c.code || c.id.slice(0, 10),
        docLines: [c.code || c.id.slice(0, 10)],
        date: String(c.transaction_date || '').slice(0, 10),
        party: normalizeText(c.counterparty),
        summary: normalizeText(c.note || c.category || 'Phiếu thu'),
        issueText: `Ghi nhầm ${inter.matchedProvider}`,
        fixPreview: '',
        amount: amt,
        status: '',
        warningTag: `Sai người nộp - ${inter.matchedProvider}`,
        severity: 'error',
        evidenceSummary: c.source_document?.startsWith('bank-tx:') ? 'Đã có sao kê ngân hàng' : '',
        entityType: 'cash_transaction',
        entityId: c.id,
        label: `${c.code} - ${amt.toLocaleString('vi-VN')} đ - ${c.counterparty}`,
        details: [
          { label: 'Mã phiếu thu', value: c.code || c.id },
          { label: 'Ngày thu tiền', value: formatDateVn(c.transaction_date) },
          { label: 'Số tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
          { label: 'Người nộp đang ghi', value: `${c.counterparty} (${inter.matchedProvider})` },
          { label: 'Nội dung chuyển khoản', value: c.note || '-' },
        ],
        values: {
          cashId: c.id,
          counterparty: DEFAULT_CONSUMER_BUYER_NAME,
        },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'fix_cash_intermediary_buyer',
      dialogTitle: `Sửa tên người nộp ghi nhầm ví (${matched.length})`,
      submitLabel: 'Đổi tên người nộp',
      problemSummary: 'Các phiếu thu đang ghi nhầm tên ví thanh toán thay vì tên khách mua.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/cash/transactions',
      nativeDialogRoute: '/admin/finance/cash/transactions?openCreate=1',
      nativeDialogLabel: 'Mở Sổ Thu chi',
      affectedItems,
      totalAffectedCount: matched.length,
      initialValues: {
        counterparty: DEFAULT_CONSUMER_BUYER_NAME,
      },
      fields: [
        { name: 'counterparty', label: 'Tên người nộp tiền mới', type: 'text', required: true, span: 2, placeholder: DEFAULT_CONSUMER_BUYER_NAME },
      ],
    };
  }

  if (code === 'CROSS_DOC_BUYER_MISMATCH') {
    const [links, docsAll, einvsAll, cashAll] = await Promise.all([
      dbConn.prepare("SELECT * FROM document_links WHERE status = 'active'").all().catch(() => []),
      dbConn.prepare("SELECT * FROM finance_documents WHERE status <> 'Đã hủy'").all().catch(() => []),
      dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status NOT IN ('cancelled', 'voided_draft', 'replaced')").all().catch(() => []),
      dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE status <> 'Đã hủy'").all().catch(() => []),
    ]);
    const replacedParents = replacedInvoiceIds(einvsAll);
    const docMap = new Map(docsAll.map((d) => [d.id, d]));
    const einvMap = new Map(einvsAll.filter((e) => !replacedParents.has(normalizeText(e.id))).map((e) => [e.id, e]));
    const cashMap = new Map(cashAll.map((c) => [c.id, c]));
    const seen = new Set();
    const matchedPairs = [];
    for (const l of links) {
      const pair = `${l.source_type}->${l.target_type}`;
      if (pair === 'finance_document->tax_hub_einvoice' || pair === 'tax_hub_einvoice->finance_document') {
        const fd = docMap.get(l.source_type === 'finance_document' ? l.source_id : l.target_id);
        const ei = einvMap.get(l.source_type === 'tax_hub_einvoice' ? l.source_id : l.target_id);
        if (!fd || !ei || !['sale', 'invoice'].includes(fd.document_type)) continue;
        const b = safeJsonParse(ei.buyer_json, {});
        const eiBuyer = normalizeText(b?.name || '');
        const fdBuyer = normalizeText(fd.partner_name || '');
        if (!eiBuyer || !fdBuyer || areBuyerNamesEquivalent(fdBuyer, eiBuyer)) continue;
        const k = `fd_ei:${fd.id}:${ei.id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const targetBuyer = pickCanonicalCustomerName(eiBuyer, fdBuyer);
        const invNumLabel = ei.invoice_number ? `${ei.invoice_series || ''}${ei.invoice_number}` : ei.reference_code;
        matchedPairs.push({
          id: k,
          code: `${fd.code} / HĐ ${invNumLabel}`,
          docLines: [`Đơn bán: ${fd.code}`, `Hóa đơn: ${invNumLabel}`],
          date: String(fd.document_date || ei.issued_date || '').slice(0, 10),
          party: `${fdBuyer} / ${eiBuyer}`,
          summary: `Đơn bán: "${fdBuyer}" | Hóa đơn: "${eiBuyer}"`,
          issueText: '',
          fixPreview: `Đổi về: "${targetBuyer}"`,
          amount: toVndInt(fd.amount || ei.total_amount),
          status: '',
          warningTag: `Sẽ sửa thành: "${targetBuyer}"`,
          severity: 'error',
          evidenceSummary: ei.invoice_number ? `Đã xuất Hóa đơn số ${ei.invoice_number}` : '',
          entityType: 'finance_document',
          entityId: fd.id,
          label: `Đơn bán ${fd.code} ("${fdBuyer}") khác Hóa đơn ${invNumLabel} ("${eiBuyer}")`,
          details: [
            { label: 'Đơn bán hàng', value: `${fd.code} (đang ghi khách: "${fdBuyer}")` },
            { label: 'Hóa đơn bán ra', value: `Số ${invNumLabel} (đang ghi người mua: "${eiBuyer}")` },
            { label: 'Ngày giao dịch', value: formatDateVn(fd.document_date || ei.issued_date) },
            { label: 'Số tiền', value: `${toVndInt(fd.amount || ei.total_amount).toLocaleString('vi-VN')} đ` },
            { label: 'Vấn đề', value: 'Đơn bán hàng và Hóa đơn cùng một giao dịch nhưng tên khách hàng không giống nhau.' },
            { label: 'Sau khi bấm Lưu', value: `Hệ thống tự cập nhật tên khách hàng khớp nhau thành "${targetBuyer}".` },
          ],
          values: { syncStrategy: 'from_einvoice_or_consumer' },
        });
      } else if (pair === 'finance_document->cash_transaction' || pair === 'cash_transaction->finance_document') {
        const fd = docMap.get(l.source_type === 'finance_document' ? l.source_id : l.target_id);
        const cr = cashMap.get(l.source_type === 'cash_transaction' ? l.source_id : l.target_id);
        if (!fd || !cr || !['sale', 'invoice'].includes(fd.document_type) || cr.transaction_type !== 'Thu') continue;
        const crBuyer = normalizeText(cr.counterparty || '');
        const fdBuyer = normalizeText(fd.partner_name || '');
        if (!crBuyer || !fdBuyer || areBuyerNamesEquivalent(fdBuyer, crBuyer)) continue;
        const k = `fd_cr:${fd.id}:${cr.id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const targetBuyer = pickCanonicalCustomerName(fdBuyer, crBuyer);
        const isTelecomOrWallet = /^(vinaphone|viettel|mobifone|vietnamobile|gmobile|zing|garena)$/i.test(crBuyer) || detectPaymentIntermediaryBuyer(crBuyer).isIntermediary;
        matchedPairs.push({
          id: k,
          code: `${fd.code} / ${cr.code}`,
          docLines: [`Đơn bán: ${fd.code}`, `Phiếu thu: ${cr.code}`],
          date: String(fd.document_date || cr.transaction_date || '').slice(0, 10),
          party: `${fdBuyer} / ${crBuyer}`,
          summary: `Đơn bán: "${fdBuyer}" | Phiếu thu: "${crBuyer}"`,
          issueText: '',
          fixPreview: `Tự động đổi về: "${targetBuyer}"`,
          amount: toVndInt(fd.amount || cr.amount),
          status: '',
          warningTag: `Tự sửa thành: "${targetBuyer}"`,
          severity: 'error',
          evidenceSummary: cr.source_document?.startsWith('bank-tx:') ? 'Đã có sao kê ngân hàng' : '',
          entityType: 'finance_document',
          entityId: fd.id,
          label: `Đơn bán ${fd.code} ("${fdBuyer}") khác Phiếu thu ${cr.code} ("${crBuyer}")`,
          details: [
            { label: 'Đơn bán hàng', value: `${fd.code} (đang ghi khách: "${fdBuyer}")` },
            { label: 'Phiếu thu tiền', value: `${cr.code} (đang ghi người nộp: "${crBuyer}")` },
            { label: 'Ngày giao dịch', value: formatDateVn(fd.document_date || cr.transaction_date) },
            { label: 'Số tiền', value: `${toVndInt(fd.amount || cr.amount).toLocaleString('vi-VN')} đ` },
            { label: 'Nội dung gốc', value: cr.note || fd.description || '-' },
            { label: 'Sau khi bấm Lưu', value: `Đồng bộ tên khách hàng giữa Đơn bán và Phiếu thu thành "${targetBuyer}".` },
          ],
          values: { syncStrategy: 'prefer_real_name' },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'fix_cross_doc_buyer_mismatch',
      dialogTitle: `Sửa tên khách hàng bị lệch (${matchedPairs.length})`,
      submitLabel: 'Cập nhật tên khách hàng',
      problemSummary: 'Đơn bán, Hóa đơn và Phiếu thu của cùng giao dịch đang ghi tên khác nhau.',
      howToResolve: '',
      actionHint: '',
      hint: '',
      route: '/admin/finance/sales/orders',
      affectedItems: matchedPairs.slice(0, 2000),
      totalAffectedCount: matchedPairs.length,
      initialValues: {
        syncStrategy: 'prefer_real_name',
      },
      fields: [
        {
          name: 'syncStrategy',
          label: 'Tên khách cần giữ',
          type: 'select',
          required: true,
          span: 2,
          options: [
            { value: 'prefer_real_name', label: 'Lấy tên người chuyển tiền' },
            { value: 'from_einvoice_or_consumer', label: 'Lấy tên trên Đơn bán / Hóa đơn' },
            { value: 'force_consumer', label: 'Ghi Bán cho người tiêu dùng' },
          ],
        },
      ],
    };
  }

  if (code === 'CRM_INTERMEDIARY_AS_CUSTOMER') {
    const allCrm = await dbConn.prepare('SELECT * FROM crm_contacts ORDER BY created_at DESC LIMIT 1000').all().catch(() => []);
    const matched = allCrm.filter((c) => {
      const ct = String(c.contact_type || '').toLowerCase();
      return (ct === 'customer' || ct === 'khach hang' || ct === '') && detectPaymentIntermediaryBuyer(c.name || '').isIntermediary;
    });
    const affectedItems = matched.slice(0, 500).map((c) => {
      const inter = detectPaymentIntermediaryBuyer(c.name || '');
      return {
        id: c.id,
        code: c.code || c.id.slice(0, 8),
        date: String(c.created_at || '').slice(0, 10),
        party: c.name,
        summary: `Phân loại hiện tại: Khách hàng - Nhận diện: ${inter.matchedProvider}`,
        status: 'Khách hàng (nhầm ví/cổng TT)',
        warningTag: inter.matchedProvider,
        severity: 'warning',
        entityType: 'crm_contact',
        entityId: c.id,
        label: `${c.name} (${inter.matchedProvider})`,
        values: { contactId: c.id, nextType: 'partner' },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'fix_crm_intermediary_customer',
      dialogTitle: `Phân loại lại ${matched.length} hồ sơ Ví điện tử / Cổng thanh toán trong CRM`,
      submitLabel: 'Chuyển sang Đối tác thanh toán',
      hint: 'Chuyển các đơn vị trung gian thanh toán (MoMo, ShopeePay, ZaloPay...) từ nhóm Khách hàng sang nhóm Đối tác để không chọn nhầm khi xuất hóa đơn bán hàng.',
      route: '/admin/crm/customers',
      affectedItems,
      totalAffectedCount: matched.length,
      initialValues: { nextType: 'partner' },
      fields: [
        {
          name: 'nextType',
          label: 'Phân loại mới',
          type: 'select',
          required: true,
          span: 2,
          options: [
            { value: 'partner', label: 'Đối tác / Đơn vị trung gian thanh toán' },
            { value: 'supplier', label: 'Nhà cung cấp dịch vụ thanh toán' },
          ],
        },
      ],
    };
  }

  if (code === 'REVENUE_SOURCE_CUSTOM_BUYER_NAME') {
    const shops = await dbConn.prepare("SELECT * FROM shop_sources WHERE status = 'active' ORDER BY name ASC").all().catch(() => []);
    const affectedItems = shops
      .filter((s) => isCustomNonDefaultBuyerName(s.default_buyer_name))
      .map((s) => ({
        id: s.id,
        label: `${s.code} - ${s.name} - Đang ghi: "${s.default_buyer_name}"`,
        values: {
          shopId: s.id,
          defaultBuyerName: DEFAULT_CONSUMER_BUYER_NAME,
          buyerNameTemplate: s.buyer_name_template || '{{buyer_name}}',
        },
      }));
    return {
      alert: baseAlert,
      dialogKind: 'reset_shop_buyer_default',
      dialogTitle: 'Đặt lại cấu hình Tên người mua cho Nguồn thu',
      submitLabel: 'Lưu cấu hình người mua',
      hint: `Tên người mua mặc định nên giữ là "${DEFAULT_CONSUMER_BUYER_NAME}". Khi tích hợp web ngoài, dùng biến mẫu {{buyer_name}} để lấy tên thật từ API đơn hàng.`,
      route: '/admin/finance/cash/settings?tab=shops',
      nativeDialogRoute: targetKind === 'bank'
        ? '/admin/finance/cash/transactions?openBankSync=1&transferType=in'
        : targetKind === 'cash'
          ? '/admin/finance/cash/transactions?openCreate=1'
          : '/admin/finance/e-invoice/list',
      nativeDialogLabel: targetKind === 'bank'
        ? 'Mở Đồng bộ thu chi NH'
        : targetKind === 'cash'
          ? 'Mở Sổ Thu chi'
          : 'Mở danh sách Hóa đơn',
      affectedItems,
      initialValues: affectedItems[0]?.values || { shopId: '', defaultBuyerName: DEFAULT_CONSUMER_BUYER_NAME, buyerNameTemplate: '{{buyer_name}}' },
      fields: [
        { name: 'defaultBuyerName', label: 'Tên người mua mặc định', type: 'text', required: true, span: 2 },
        { name: 'buyerNameTemplate', label: 'Mẫu biến API web ngoài', type: 'text', span: 2, placeholder: 'Tùy chọn, ví dụ: {{buyer_name}}' },
      ],
    };
  }

    // Check WRONG_TRANSFER_REFUND_PENDING: Mistaken incoming transfers awaiting outbound bank refund confirmation
    if (code === 'WRONG_TRANSFER_REFUND_PENDING') {
      const [refundRows, bankRows, cashRows] = await Promise.all([
        dbConn.prepare('SELECT id, record_key, payload_json, updated_at FROM collection_records WHERE scope = ? ORDER BY updated_at DESC').all(WRONG_TRANSFER_REFUND_SCOPE).catch(() => []),
        dbConn.prepare('SELECT id, reference_code, provider_tx_id, transaction_date, amount, content, raw_json FROM tax_hub_bank_transactions').all().catch(() => []),
        dbConn.prepare('SELECT id, code, reference, transaction_date, amount, counterparty, note, source_document FROM finance_cash_transactions').all().catch(() => []),
      ]);
      const bankById = new Map(bankRows.map((b) => [b.id, b]));
      const cashById = new Map(cashRows.map((c) => [c.id, c]));
      const affectedItems = refundRows
        .map((r) => ({ id: r.id, key: r.record_key, ...safeJsonParse(r.payload_json, {}) }))
        .filter((p) => p && p.status === 'awaiting_bank_out')
        .map((p) => {
          const b = p.sourceBankTxId ? bankById.get(p.sourceBankTxId) : null;
          const c = p.sourceCashId ? cashById.get(p.sourceCashId) : null;
          const cp = extractCounterpartyFromBankRaw(b?.raw_json);
          const refCode = String(p.sourceReferenceCode || b?.reference_code || c?.reference || c?.code || '').trim().toUpperCase();
          const txDate = String(p.sourceTxDate || b?.transaction_date || c?.transaction_date || '').slice(0, 10);
          const amt = toVndInt(p.expectedAmount || b?.amount || c?.amount || 0);
          const memo = String(b?.content || c?.note || p.expectedMemo || '').trim();
          const party = String(cp.accountName || p.expectedAccountName || c?.counterparty || 'Người chuyển nhầm').trim();
          return {
            id: `wrong_transfer_refund:${p.key}`,
            entityType: 'wrong_transfer_refund',
            entityId: p.key,
            code: refCode || p.key,
            date: txDate,
            party,
            summary: memo,
            amount: amt,
            status: 'Chờ sao kê tiền ra',
            severity: 'warning',
            label: `${refCode || p.key} - ${amt.toLocaleString('vi-VN')} đ`,
            details: [
              { label: 'Mã tham chiếu', value: refCode || '-' },
              { label: 'Ngày nhận', value: txDate || '-' },
              { label: 'Số tiền cần trả', value: `${amt.toLocaleString('vi-VN')} đ` },
              { label: 'Nội dung gốc', value: memo || '-' },
              { label: 'Nội dung chuyển trả', value: String(p.expectedMemo || '').trim() || '-' },
            ],
            values: {
              refundKey: p.key,
              referenceCode: refCode,
              bankTxId: p.sourceBankTxId || '',
              cashId: p.sourceCashId || '',
              counterpartyAccount: cp.accountNumber || p.expectedAccountNumber || '',
              counterpartyName: cp.accountName || p.expectedAccountName || '',
              counterpartyBank: cp.bankName || p.expectedBankName || '',
              expectedMemo: String(p.expectedMemo || '').trim(),
              classification: 'wrong_transfer',
            },
          };
        });
      return {
        alert: baseAlert,
        dialogKind: 'wrong_transfer_refund_pending',
        dialogTitle: `Khoản chuyển nhầm chờ chuyển trả (${affectedItems.length})`,
        submitLabel: 'Mở mã QR chuyển trả',
        problemSummary: 'Các khoản tiền chuyển nhầm đã ghi nhận TK 3388 nhưng chưa có giao dịch chuyển trả khớp trên sao kê ngân hàng.',
        howToResolve: '',
        actionHint: '',
        hint: '',
        route: '/admin/finance/cash/transactions',
        nativeDialogRoute: '/admin/finance/cash/bank-statements',
        nativeDialogLabel: 'Mở Sao kê ngân hàng',
        affectedItems,
        totalAffectedCount: affectedItems.length,
        initialValues: {},
        fields: [],
      };
    }

    // Check CASH_BANK_VOUCHER_MISSING_STATEMENT: Bank cash voucher missing matching bank statement
    if (code === 'CASH_BANK_VOUCHER_MISSING_STATEMENT') {
      const [
        cashBankRows,
        allActiveCashBankSources,
        bankTxRows,
        allLinks,
        existingEvRows,
        activeEinvoices,
        activeFinanceDocs,
        debtOffsetRows,
        shopRows,
        shopProdRows,
      ] = await Promise.all([
        dbConn.prepare(`
          SELECT * FROM finance_cash_transactions
          WHERE source = 'bank' AND status = 'Đã hoàn thành'
          ORDER BY transaction_date DESC, created_at DESC
        `).all().catch(() => []),
        dbConn.prepare(`
          SELECT id, status, source_document FROM finance_cash_transactions WHERE status <> 'Đã hủy'
        `).all(),
        dbConn.prepare(`
          SELECT id, bank_account_id, bank_brand, account_number, transaction_date, transfer_type, amount, reference_code, payment_code, content
          FROM tax_hub_bank_transactions
          ORDER BY transaction_date DESC
        `).all().catch(() => []),
        dbConn.prepare("SELECT source_type, source_id, target_type, target_id, link_type, status, certainty FROM document_links WHERE status = 'active'").all(),
        dbConn.prepare("SELECT entity_id FROM alert_evidence_attachments WHERE entity_type = 'cash_transaction'").all().catch(() => []),
        dbConn.prepare("SELECT id, invoice_number, reference_code, bank_tx_id, shop_id, total_amount, status, items_json FROM tax_hub_einvoices WHERE status NOT IN ('cancelled', 'voided')").all().catch(() => []),
        dbConn.prepare("SELECT id, code, document_type, partner_name, amount, paid_amount, shop_id, status FROM finance_documents WHERE status <> 'Đã hủy'").all().catch(() => []),
        dbConn.prepare("SELECT id, record_key, payload_json, created_at FROM collection_records WHERE scope = 'finance_debt_offsets' ORDER BY created_at DESC LIMIT 100").all().catch(() => []),
        dbConn.prepare('SELECT id, code, name FROM shop_sources').all().catch(() => []),
        dbConn.prepare("SELECT id, shop_id, code, name, unit, unit_price, vat_rate, description FROM shop_source_products WHERE status = 'active' ORDER BY is_default DESC, name ASC").all().catch(() => []),
      ]);
      const bankById = new Map(bankTxRows.map((b) => [b.id, b]));
      const shopById = new Map(shopRows.map((s) => [s.id, s]));
      const docById = new Map(activeFinanceDocs.map((d) => [d.id, d]));
      const einvById = new Map(activeEinvoices.map((e) => [e.id, e]));
      const prodsByShopId = new Map();
      for (const p of shopProdRows) {
        if (!prodsByShopId.has(p.shop_id)) prodsByShopId.set(p.shop_id, []);
        prodsByShopId.get(p.shop_id).push(p);
      }

      const { cashToBankMap, cashByBankTxId } = indexBankCashVouchers(allActiveCashBankSources, allLinks);
      const usedBankTxIds = new Set(cashByBankTxId.keys());
      const cashToDocMap = new Map();
      const cashToEinvMap = new Map();
      for (const dl of allLinks) {
        if (dl.link_type === 'bank_to_cash_sync') continue;
        if (dl.source_type === 'bank_transaction') usedBankTxIds.add(dl.source_id);
        if (dl.target_type === 'bank_transaction') usedBankTxIds.add(dl.target_id);
        if (dl.link_type === 'payment_settlement') {
          if (dl.source_type === 'cash_transaction' && dl.target_type === 'bank_transaction') cashToBankMap.set(dl.source_id, dl.target_id);
          if (dl.target_type === 'cash_transaction' && dl.source_type === 'bank_transaction') cashToBankMap.set(dl.target_id, dl.source_id);
        }
        if (dl.source_type === 'cash_transaction' && dl.target_type === 'finance_document') cashToDocMap.set(dl.source_id, dl.target_id);
        if (dl.target_type === 'cash_transaction' && dl.source_type === 'finance_document') cashToDocMap.set(dl.target_id, dl.source_id);
        if (dl.source_type === 'cash_transaction' && dl.target_type === 'tax_hub_einvoice') cashToEinvMap.set(dl.source_id, dl.target_id);
        if (dl.target_type === 'cash_transaction' && dl.source_type === 'tax_hub_einvoice') cashToEinvMap.set(dl.target_id, dl.source_id);
      }
      for (const e of activeEinvoices) {
        const ebid = String(e.bank_tx_id || '').trim();
        if (ebid) usedBankTxIds.add(ebid);
      }

      const evCashIds = new Set(existingEvRows.map((r) => r.entity_id));
      const unmatchedCash = findBankCashVouchersMissingStatement({
        cashRows: cashBankRows,
        bankRows: bankTxRows,
        cashToBankMap,
        hasUploadedEvidence: (entityType, entityId) => entityType === 'cash_transaction' && evCashIds.has(entityId),
        bankById,
      });

      const eligibleBankById = new Map();
      const affectedItems = unmatchedCash.map((c) => {
        const amt = toVndInt(c.amount);
        const dir = c.transaction_type === 'Chi' ? 'Chi' : 'Thu';
        const expectedTransfer = dir === 'Chi' ? 'out' : 'in';
        // Strict rule: ONLY unused bank transactions with exact same direction AND exact same amount
        const eligibleBanks = bankTxRows.filter((b) =>
          !usedBankTxIds.has(b.id)
          && String(b.transfer_type || '').toLowerCase() === expectedTransfer
          && toVndInt(b.amount) === amt,
        );
        for (const b of eligibleBanks) eligibleBankById.set(b.id, b);
        const nearBank = eligibleBanks[0] || null;

        // Inspect linked Sales/Purchase Document & E-Invoice & Shop & Product
        const linkedDoc = docById.get(cashToDocMap.get(c.id)) || null;
        let linkedEinv = einvById.get(cashToEinvMap.get(c.id)) || null;
        if (!linkedEinv) {
          const invMatch = /(?:h[oó]a\s*đ[oơ]n|hd|inv)\s*#?\s*0*(\d+)/i.exec(`${c.note || ''} ${c.reference || ''}`);
          if (invMatch) {
            const targetNo = String(invMatch[1]).replace(/^0+/, '');
            linkedEinv = activeEinvoices.find((e) =>
              String(e.invoice_number || '').replace(/^0+/, '') === targetNo
              && toVndInt(e.total_amount) === amt,
            ) || null;
          }
        }
        const resolvedShopId = dir === 'Thu' ? String(c.shop_id || linkedDoc?.shop_id || linkedEinv?.shop_id || '').trim() : '';
        const resolvedShop = resolvedShopId ? shopById.get(resolvedShopId) : null;
        const shopProds = resolvedShopId ? (prodsByShopId.get(resolvedShopId) || []) : [];
        const matchedProd = dir === 'Thu' ? (shopProds.find((p) => toVndInt(p.unit_price) === amt) || shopProds[0] || null) : null;
        const docSummaryText = linkedDoc
          ? `${linkedDoc.code} (${linkedDoc.status || 'Đã lập'})`
          : (linkedEinv ? `Hóa đơn #${linkedEinv.invoice_number || linkedEinv.reference_code} (Chưa gắn đơn bán)` : 'Chưa gắn chứng từ bán/mua');

        return {
          id: `cash_transaction:${c.id}`,
          code: c.code,
          docLines: [c.code],
          date: String(c.transaction_date || '').slice(0, 10),
          party: c.counterparty || '-',
          summary: normalizeText(c.note || c.category || ''),
          warningTag: nearBank ? 'Có sao kê khớp tiền' : 'Chưa có sao kê khớp',
          amount: amt,
          status: c.status,
          entityType: 'cash_transaction',
          entityId: c.id,
          label: `${c.code} - ${amt.toLocaleString('vi-VN')} đ - ${formatDateVn(c.transaction_date)}`,
          details: [
            { label: 'Mã phiếu', value: `${c.code} (Phiếu ${dir})` },
            { label: 'Ngày chứng từ', value: formatDateVn(c.transaction_date) },
            { label: 'Tài khoản đang ghi', value: String(c.account_name || '').includes('[object Object]') ? 'Tài khoản ngân hàng' : (c.account_name || '-') },
            { label: 'Đối tác / Khách hàng', value: c.counterparty || '-' },
            { label: 'Số tiền', value: `${amt.toLocaleString('vi-VN')} đ` },
            { label: 'Chứng từ bán / Hóa đơn', value: docSummaryText },
            ...(dir === 'Thu' ? [{ label: 'Sản phẩm', value: resolvedShop ? `${resolvedShop.name}${matchedProd ? ` - ${matchedProd.name}` : ''}` : 'Chưa chọn sản phẩm' }] : []),
            { label: 'Nội dung', value: c.note || c.category || '-' },
          ],
          values: {
            voucherType: dir,
            actionMode: nearBank ? 'link_bank_tx' : (dir === 'Thu' ? 'verify_source_and_product' : 'switch_to_petty'),
            bankTxId: nearBank?.id || '',
            shopId: resolvedShopId,
            productId: matchedProd?.id || '',
            debtOffsetId: '',
            note: c.note || '',
          },
        };
      });

      const eligibleBankOptions = [...eligibleBankById.values()].slice(0, 50).map((b) => ({
        value: b.id,
        label: `${b.reference_code || b.id.slice(0, 8)} - ${String(b.transfer_type || '').toLowerCase() === 'out' ? 'Chi' : 'Thu'} ${toVndInt(b.amount).toLocaleString('vi-VN')} đ - ${formatDateVn(b.transaction_date)} - ${String(b.content || '').slice(0, 45)}`,
      }));

      const debtOffsetOptions = debtOffsetRows.map((r) => {
        const p = safeJsonParse(r.payload_json, {});
        const vCode = p.voucherCode || r.record_key || r.id.slice(0, 8);
        const partner = p.partnerName || 'Đối tác';
        const amt = toVndInt(p.amount);
        const dt = formatDateVn(p.offsetDate || r.created_at);
        return {
          value: r.id,
          label: `${vCode} - ${partner} - ${amt.toLocaleString('vi-VN')} đ${dt ? ` (${dt})` : ''}`,
        };
      });

      const actionModeOptions = [
        { value: 'verify_source_and_product', label: 'Đối chiếu Nguồn thu, Sản phẩm / Phí hợp lệ (không qua sao kê NH)' },
        { value: 'switch_to_petty', label: 'Đổi sang Quỹ tiền mặt (TK 111) và cập nhật Sổ Cái' },
        { value: 'mark_debt_offset', label: 'Bù trừ công nợ (theo chứng từ bù trừ TK 131 / TK 331)' },
        ...(eligibleBankOptions.length > 0
          ? [{ value: 'link_bank_tx', label: 'Gắn với giao dịch sao kê ngân hàng khớp tiền bên dưới' }]
          : []),
        { value: 'cancel_voucher', label: 'Hủy phiếu thu chi lập nhầm / trùng' },
      ];

      const fields = [
        {
          name: 'actionMode',
          label: 'Cách xử lý',
          type: 'select',
          required: true,
          span: 2,
          options: actionModeOptions,
        },
        {
          name: 'shopId',
          label: 'Nguồn thu',
          type: 'shop_select',
          span: 1,
        },
        {
          name: 'productId',
          label: 'Sản phẩm / Dịch vụ / Phí hợp lệ',
          type: 'product_select',
          span: 1,
          placeholder: 'Chọn hoặc bấm + tạo sản phẩm / phí hợp lệ',
        },
        {
          name: 'debtOffsetId',
          label: 'Chứng từ bù trừ công nợ',
          type: 'debt_offset_select',
          span: 2,
          options: debtOffsetOptions,
          placeholder: debtOffsetOptions.length > 0 ? 'Chọn chứng từ bù trừ công nợ đã lập' : 'Chưa có chứng từ bù trừ - bấm nút + để tạo mới',
        },
        ...(eligibleBankOptions.length > 0
          ? [{
              name: 'bankTxId',
              label: 'Giao dịch sao kê ngân hàng khớp số tiền',
              type: 'select',
              span: 2,
              options: eligibleBankOptions,
            }]
          : []),
        { name: 'note', label: 'Ghi chú kiểm tra', type: 'text', span: 2 },
      ];

      return {
        alert: baseAlert,
        dialogKind: 'fix_cash_missing_statement',
        dialogTitle: `Kiểm tra phiếu ngân hàng chưa có sao kê (${affectedItems.length})`,
        submitLabel: 'Áp dụng xử lý',
        problemSummary: 'Các phiếu thu chi này đang ghi nguồn Tiền gửi ngân hàng nhưng chưa có sao kê ngân hàng khớp tiền tương ứng.',
        howToResolve: '',
        actionHint: '',
        hint: '',
        route: '/admin/finance/cash/transactions',
        affectedItems,
        totalAffectedCount: affectedItems.length,
        initialValues: affectedItems[0]?.values || {
          actionMode: 'verify_source_and_product',
          bankTxId: '',
          shopId: '',
          productId: '',
          debtOffsetId: '',
          note: '',
        },
        fields,
      };
    }

  if (code === 'DUPLICATE_SHOP_SOURCE_NAME') {
    const activeShops = await dbConn.prepare("SELECT id, code, name, status FROM shop_sources WHERE LOWER(COALESCE(status, '')) = 'active' ORDER BY created_at ASC").all().catch(() => []);
    const allProds = await dbConn.prepare('SELECT shop_id, code, name, payment_code_prefix FROM shop_source_products').all().catch(() => []);
    const prodsByShop = new Map();
    for (const p of allProds) {
      const list = prodsByShop.get(p.shop_id) || [];
      list.push(p);
      prodsByShop.set(p.shop_id, list);
    }
    const collidingIds = new Set();
    for (let i = 0; i < activeShops.length; i += 1) {
      for (let j = i + 1; j < activeShops.length; j += 1) {
        const a = activeShops[i];
        const b = activeShops[j];
        const aNm = foldViBasic(a.name || '');
        const bNm = foldViBasic(b.name || '');
        const aCd = foldViBasic(a.code || '');
        const bCd = foldViBasic(b.code || '');
        if ((aNm && aNm === bNm) || (aNm && aNm === bCd) || (bNm && bNm === aCd)) {
          collidingIds.add(a.id);
          collidingIds.add(b.id);
        }
      }
    }
    const affectedItems = activeShops
      .filter((s) => collidingIds.has(s.id))
      .map((s) => {
        const prods = prodsByShop.get(s.id) || [];
        const firstProd = prods[0] || null;
        const prodHint = firstProd ? `${firstProd.name || ''}${firstProd.payment_code_prefix ? ` (Tiền tố: ${firstProd.payment_code_prefix})` : ''}` : 'Chưa gắn sản phẩm';
        let suggestedName = s.name || '';
        const prodName = String(firstProd?.name || '');
        const mammcMatch = /\b(MAMMC|KIYOMC|KISHOP|KIPAY)\b/i.exec(prodName);
        if (mammcMatch && foldViBasic(mammcMatch[1]) !== foldViBasic(s.name || '')) {
          suggestedName = mammcMatch[1].toUpperCase();
        } else if (firstProd?.payment_code_prefix && foldViBasic(firstProd.payment_code_prefix) !== foldViBasic(s.name || '')) {
          suggestedName = `${s.name} (${firstProd.payment_code_prefix})`;
        }
        return {
          id: s.id,
          entityType: 'shop_source',
          code: s.code || s.id.slice(0, 8),
          docLines: [s.code || s.id.slice(0, 8)],
          party: s.name || '',
          summary: prodHint,
          issueText: `Tên "${s.name}" đang trùng với mã hoặc tên Nguồn thu khác`,
          values: {
            shopId: s.id,
            name: suggestedName,
            code: s.code || '',
          },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'rename_shop_source',
      dialogTitle: `Đổi tên Nguồn thu bị trùng (${affectedItems.length})`,
      submitLabel: 'Lưu tên Nguồn thu',
      problemSummary: 'Có nhiều Nguồn thu đang dùng trùng tên hoặc mã với nhau. Đổi tên một nguồn theo đúng tên dự án/dịch vụ để tránh gắn nhầm doanh thu.',
      hint: alertRow.message,
      route: '/admin/finance/cash/settings?tab=shops',
      affectedItems,
      totalAffectedCount: affectedItems.length,
      initialValues: affectedItems[0]?.values || { shopId: '', name: '', code: '' },
      fields: [
        { name: 'name', label: 'Tên Nguồn thu mới', type: 'text', required: true, span: 1, placeholder: 'Ví dụ: MAMMC hoặc KiyoMC' },
        { name: 'code', label: 'Mã Nguồn thu', type: 'text', span: 1, placeholder: 'Giữ nguyên hoặc đổi mã ngắn gọn' },
      ],
    };
  }

  if (code === 'BANK_OUT_WITHOUT_CASH_VOUCHER' || code === 'GL_SUBLEDGER_BANK_MISMATCH') {
    const bankRowsAll = await dbConn.prepare("SELECT id, reference_code, provider_tx_id, transaction_date, amount, content, reconcile_status FROM tax_hub_bank_transactions WHERE LOWER(COALESCE(transfer_type, '')) = 'out' AND LOWER(COALESCE(reconcile_status, '')) <> 'ignored' ORDER BY transaction_date DESC").all().catch(() => []);
    const cashSources = await dbConn.prepare("SELECT source_document FROM finance_cash_transactions WHERE status <> 'Đã hủy' AND source_document LIKE 'bank-tx:%'").all().catch(() => []);
    const postedBankIds = new Set(cashSources.map((c) => String(c.source_document || '').slice('bank-tx:'.length).trim()).filter(Boolean));
    const unpostedOuts = bankRowsAll.filter((b) => !postedBankIds.has(String(b.id)));
    if (unpostedOuts.length > 0) {
      const affectedItems = unpostedOuts.map((b) => ({
        id: String(b.id),
        entityType: 'bank_transaction',
        code: String(b.reference_code || b.provider_tx_id || String(b.id).slice(0, 8)),
        docLines: [String(b.reference_code || b.provider_tx_id || String(b.id).slice(0, 8)), formatDateVn(b.transaction_date)],
        party: 'Tiền ra ngân hàng',
        summary: String(b.content || '').slice(0, 120),
        amount: toVndInt(b.amount || 0),
        issueText: 'Chưa ghi phiếu chi vào Sổ Thu chi / Sổ Cái TK 112',
        directRoute: '/admin/finance/cash/transactions?openBankSync=1&transferType=out',
      }));
      return {
        alert: baseAlert,
        dialogKind: 'navigate_invariant_review',
        dialogTitle: `Đối chiếu tiền ra ngân hàng chưa ghi sổ (${affectedItems.length})`,
        submitLabel: 'Mở ghi sổ tiền ra ngân hàng',
        problemSummary: alertRow.message || 'Các khoản tiền ra ngân hàng dưới đây chưa có phiếu chi tương ứng nên làm lệch số dư Sổ Cái TK 112.',
        hint: 'Bấm "Mở ghi sổ tiền ra ngân hàng" để đối chiếu và lập phiếu chi đúng từng giao dịch.',
        route: '/admin/finance/cash/transactions?openBankSync=1&transferType=out',
        nativeDialogRoute: '/admin/finance/cash/transactions?openBankSync=1&transferType=out',
        nativeDialogLabel: 'Mở ghi sổ tiền ra ngân hàng',
        affectedItems,
        totalAffectedCount: affectedItems.length,
        initialValues: {},
        fields: [],
      };
    }
  }

  const INVARIANT_REVIEW_CODES = new Set([
    'GL_UNBALANCED_OR_EMPTY_ACCOUNT',
    'INTERMEDIARY_ACCOUNT_WRONG_LEDGER',
    'GL_SUBLEDGER_BANK_MISMATCH',
    'CASH_BANK_MISSING_ACCOUNT_ID',
    'GL_SUBLEDGER_INTERMEDIARY_MISMATCH',
    'GL_EINVOICE_REVENUE_VAT_MISMATCH',
    'CANCELLED_DOC_DIRTY_LINKS',
    'TAX_OBLIGATION_STALE_VAT',
    'ASSET_COST_INCLUDES_DEDUCTIBLE_VAT',
    'EINV_VAT_MATH_OR_DUPLICATE',
    'CASH_OUT_HAS_SHOP_SOURCE',
    'COLLECTION_ON_BEHALF_INVOICED_OR_SOLD',
    'NON_DEDUCTIBLE_PURCHASE_HAS_VAT',
    'DUPLICATE_EVIDENCE_FILE',
    'NON_CASH_VAT_THRESHOLD',
    'SOURCE_DOCUMENT_NOT_FOUND',
    'SOURCE_DOCUMENT_CANCELLED',
    'SOURCE_IS_BANK_ONLY',
    'CASH_SHOP_UNASSIGNED',
    'STOCK_OUT_WITHOUT_SALES_ORDER',
    'STOCK_IN_WITHOUT_PURCHASE_ORDER',
    'OVER_ALLOCATION_BLOCKED',
  ]);
  if (INVARIANT_REVIEW_CODES.has(code)) {
    const resolvedRoute = route === '/admin/finance/accounting/ledger'
      ? '/admin/finance/general/ledger?tab=compiler'
      : (route || '/admin/finance/general/ledger?tab=compiler');
    return {
      alert: baseAlert,
      dialogKind: 'navigate_invariant_review',
      dialogTitle: alertRow.title,
      submitLabel: 'Mở trang đối chiếu',
      problemSummary: alertRow.message || alertRow.title,
      hint: 'Mở đúng phân hệ liên quan để đối chiếu từng chứng từ gốc và bút toán Sổ Cái.',
      route: resolvedRoute,
      affectedItems: [{
        id: String(alertRow.id || code),
        entityType: 'invariant_diagnostic',
        code,
        docLines: [alertRow.title],
        party: alertRow.module_key || 'ledger',
        summary: alertRow.message || alertRow.title,
        amount: toVndInt(alertRow.variance_amount || 0),
        issueText: 'Cần đối chiếu sổ sách và chứng từ gốc',
        directRoute: resolvedRoute,
      }],
      totalAffectedCount: 1,
      initialValues: {},
      fields: [],
    };
  }

  return {
    alert: baseAlert,
    dialogKind: 'generic_resolve',
    dialogTitle: `Xử lý cảnh báo: ${alertRow.title}`,
    submitLabel: 'Xác nhận đã xử lý',
    hint: alertRow.message,
    route: route || '/admin/finance/overview',
    affectedItems: [],
    initialValues: {
      note: 'Đã kiểm tra và khắc phục sai sót',
    },
    fields: [
      { name: 'note', label: 'Ghi chú kết quả xử lý', type: 'text', required: true, span: 2 },
    ],
  };
}

export async function buildAlertPrefillByCode(dbConn = db, alertCode) {
  const cleanCode = normalizeText(alertCode);
  if (!cleanCode) throw createLinkError(400, 'Thiếu mã loại cảnh báo.');
  let row = await dbConn.prepare("SELECT id FROM contextual_alerts WHERE alert_code = ? AND status = 'open' ORDER BY updated_at DESC LIMIT 1").get(cleanCode);
  if (!row) {
    await evaluateContextualAlerts(dbConn, { trigger: 'prefill_by_code' }).catch(() => {});
    row = await dbConn.prepare("SELECT id FROM contextual_alerts WHERE alert_code = ? AND status = 'open' ORDER BY updated_at DESC LIMIT 1").get(cleanCode);
  }
  if (!row) {
    throw createLinkError(404, 'Cảnh báo này đã được xử lý xong hoặc không còn hiệu lực.');
  }
  return buildAlertPrefill(dbConn, row.id);
}

function cashBankLabel(bank) {
  const number = isEncrypted(bank.account_number) ? tryDecryptSecret(bank.account_number, 'finance')?.value : bank.account_number;
  return number ? `${bank.bank_name} (${number})` : bank.bank_name;
}

export async function executeAlertQuickResolve(dbConn = db, options = {}) {
  if (options.dialogKind === 'create_or_post_input_invoice') {
    throw createLinkError(409, 'Mở Hóa đơn đầu vào để lưu và kiểm tra bút toán. Không ghi sổ trực tiếp từ cảnh báo.');
  }
  if (['fix_einvoice_future_date', 'navigate_invoice_review'].includes(options.dialogKind)) {
    throw createLinkError(409, 'Mở danh sách hóa đơn để đối chiếu. Không sửa trực tiếp hóa đơn đã phát hành.');
  }
  const apply = async () => {
    if (options.dialogKind === 'create_cash_voucher' && dbConn.pool) {
      await dbConn.query("SELECT pg_advisory_xact_lock(hashtext('finance_general_ledger'))");
    }
    return applyAlertResolution(dbConn, options);
  };
  const result = ['create_cash_voucher', 'fix_einvoice_vat_math', 'fix_einvoice_amount_mismatch', 'fix_noncash_threshold_risk', 'record_einvoice_04ss_evidence'].includes(options.dialogKind)
    ? await dbConn.transaction(apply) : await apply();
  return refreshResolvedAlert(dbConn, result);
}

async function applyAlertResolution(dbConn, {
  alertId,
  dialogKind = '',
  values = {},
  selectedItemIds = [],
  evidenceAttachmentIds = [],
  linkedEvidenceId = '',
  evidenceDocumentNumber = '',
  evidenceNote = '',
  actor = { id: 'system', name: 'Admin' },
  requireOpenCashPeriod,
  recordAuditEvent,
} = {}) {
  const cleanId = normalizeText(alertId);
  if (!cleanId) throw createLinkError(400, 'Thiếu mã cảnh báo.');
  const alertRow = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ? LIMIT 1').get(cleanId);
  if (!alertRow) throw createLinkError(404, 'Không tìm thấy cảnh báo.');

  if (alertRow.alert_code === 'DOCUMENT_PENDING_REVIEW' || ['approve_pending_documents', 'navigate_contract_review'].includes(dialogKind)) {
    throw createLinkError(409, 'Mở Hợp đồng để kiểm tra và xử lý từng hồ sơ.');
  }
  const cashRiskAlert = alertRow.alert_code === 'INPUT_VAT_NONCASH_RISK';
  if ((dialogKind === 'fix_noncash_threshold_risk') !== cashRiskAlert || (cashRiskAlert && alertRow.status !== 'open')) {
    throw createLinkError(409, 'Cảnh báo không phù hợp hoặc đã được xử lý. Vui lòng tải lại danh sách.');
  }
  if ((dialogKind === 'fix_einvoice_vat_math' && alertRow.alert_code !== 'EINVOICE_VAT_MATH_MISMATCH')
    || (dialogKind === 'fix_einvoice_amount_mismatch' && alertRow.alert_code !== 'EINVOICE_AMOUNT_MISMATCH')) {
    throw createLinkError(422, 'Thao tác không phù hợp với cảnh báo hóa đơn.');
  }
  if (alertRow.alert_code === 'PREPAID_PENDING_ALLOCATION' || normalizeText(values.scope) === 'finance_prepaid') {
    throw createLinkError(409, 'Mở Chi phí trả trước để phân bổ theo kỳ và ghi Sổ Cái.');
  }
  const now = new Date().toISOString();
  const actorId = await resolveValidUserId(dbConn, actor?.id);
  const batchIds = Array.isArray(selectedItemIds)
    ? [...new Set(selectedItemIds.map((x) => normalizeText(x)).filter(Boolean))]
    : [];

  // Derive target entity references for evidence binding BEFORE running mutations
  const targetEntities = [];
  for (const key of batchIds) {
    if (key.includes(':')) {
      const sep = key.indexOf(':');
      targetEntities.push({ entityType: key.slice(0, sep), entityId: key.slice(sep + 1) });
    } else if (alertRow.entity_type && alertRow.entity_type !== 'workflow_summary') {
      targetEntities.push({ entityType: alertRow.entity_type, entityId: key });
    }
  }
  if (targetEntities.length === 0) {
    const srcT = normalizeText(values.sourceEntityType) || (alertRow.entity_type !== 'workflow_summary' ? alertRow.entity_type : '');
    const srcI = normalizeText(values.sourceEntityId) || (alertRow.entity_type !== 'workflow_summary' ? alertRow.entity_id : '');
    if (srcT && srcI) targetEntities.push({ entityType: srcT, entityId: srcI });
  }

  // Strictly enforce Vietnamese Accounting Law evidence requirement BEFORE executing any mutation!
  const splitOrdersInput = Array.isArray(values.splitOrders) ? values.splitOrders : [];
  const allSplitWithoutInvoiceB4 = splitOrdersInput.length >= 2 && splitOrdersInput.every((o) => (
    o && String(o.invoiceMode || 'without_invoice') === 'without_invoice' && o.citNonDeductible !== false
  ));
  const singleWithoutInvoiceB4 = dialogKind === 'create_purchase_order'
    && splitOrdersInput.length === 0
    && normalizeText(values.purpose) === 'no_invoice_b4_non_deductible';
  const evidenceCheck = await verifyAndBindEvidence(dbConn, {
    alertId: cleanId,
    alertCode: alertRow.alert_code,
    dialogKind,
    evidenceAttachmentIds,
    linkedEvidenceId,
    evidenceDocumentNumber,
    evidenceNote,
    targetEntities,
    actorId,
    allowNoInvoiceB4: allSplitWithoutInvoiceB4 || singleWithoutInvoiceB4,
  });

  let resultMessage = 'Đã xử lý cảnh báo thành công.';
  let affectedModules = ['alerts', alertRow.module_key, 'overviews'];

  if (dialogKind === 'create_shop_source') {
    const code = normalizeText(values.code).toUpperCase();
    const name = normalizeText(values.name);
    const defaultItemName = normalizeText(values.defaultItemName);
    if (!code || !name) throw createLinkError(422, 'Mã và tên Nguồn thu là bắt buộc.');
    if (!defaultItemName) throw createLinkError(422, 'Tên hàng hóa, dịch vụ của Nguồn thu là bắt buộc.');
    const dup = await dbConn.prepare('SELECT id FROM shop_sources WHERE LOWER(code) = LOWER(?) LIMIT 1').get(code);
    if (dup) throw createLinkError(409, `Mã nguồn thu "${code}" đã tồn tại.`);
    const newId = randomUUID();
    const vatNum = Number.isFinite(Number(values.defaultVatRate)) ? Number(values.defaultVatRate) : 10;
    await dbConn.prepare(`
      INSERT INTO shop_sources (
        id, company_id, org_unit_id, org_unit_name, code, name, channel_type, platform,
        default_cash_account, default_bank_account_id, default_revenue_account, default_receivable_account,
        default_item_name, default_item_code, default_unit, default_vat_rate,
        tax_mode, allowed_user_ids_json, status, effective_from, effective_to, notes, created_by, created_at, updated_at
      ) VALUES (?, '', ?, ?, ?, ?, ?, ?, '', '', ?, '131', ?, ?, ?, ?, 'enterprise_vat', '[]', 'active', '', '', '', ?, ?, ?)
    `).run(
      newId,
      normalizeText(values.orgUnitId),
      normalizeText(values.orgUnitName),
      code,
      name,
      normalizeText(values.channelType) || 'web',
      normalizeText(values.platform),
      normalizeText(values.defaultRevenueAccount) || '511',
      defaultItemName,
      normalizeText(values.defaultItemCode) || 'DV1',
      normalizeText(values.defaultUnit) || 'Lần',
      vatNum,
      actorId,
      now,
      now,
    );
    if (values.autoAssignUnassigned === 'yes') {
      await dbConn.prepare("UPDATE tax_hub_einvoices SET shop_id = ?, updated_at = ? WHERE shop_id IS NULL OR shop_id = ''").run(newId, now);
      await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE shop_id IS NULL OR shop_id = ''").run(newId, now);
      await dbConn.prepare("UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE shop_id IS NULL OR shop_id = ''").run(newId, now);
    }
    affectedModules = ['alerts', 'shops', 'einvoices', 'bank', 'cash', 'sales', 'ledger', 'overviews'];
    resultMessage = `Đã tạo Nguồn thu ${code} - ${name}${values.autoAssignUnassigned === 'yes' ? ' và tự động gắn cho các chứng từ chưa có nguồn' : ''}.`;
  } else if (dialogKind === 'rename_shop_source') {
    const targetId = batchIds[0] || normalizeText(values.shopId);
    const nextName = normalizeText(values.name);
    const nextCode = normalizeText(values.code);
    if (!targetId || !nextName) throw createLinkError(422, 'Cần chọn Nguồn thu và nhập Tên Nguồn thu mới.');
    const existing = await dbConn.prepare('SELECT id, code, name FROM shop_sources WHERE id = ? LIMIT 1').get(targetId);
    if (!existing) throw createLinkError(404, 'Không tìm thấy Nguồn thu cần đổi tên.');
    const finalCode = nextCode || existing.code;
    const otherActive = await dbConn.prepare("SELECT id, code, name FROM shop_sources WHERE id <> ? AND LOWER(COALESCE(status, '')) = 'active'").all(targetId);
    const normNewName = foldViBasic(nextName);
    const normNewCode = foldViBasic(finalCode);
    for (const o of otherActive) {
      const oNm = foldViBasic(o.name || '');
      const oCd = foldViBasic(o.code || '');
      if (normNewName === oNm || normNewName === oCd || (normNewCode && (normNewCode === oCd || normNewCode === oNm))) {
        throw createLinkError(409, `Tên "${nextName}" hoặc mã "${finalCode}" vẫn đang trùng với Nguồn thu "${o.name}" (${o.code}). Hãy chọn tên khác.`);
      }
    }
    await dbConn.prepare('UPDATE shop_sources SET name = ?, code = ?, updated_at = ? WHERE id = ?')
      .run(nextName, finalCode, now, targetId);
    affectedModules = ['alerts', 'shops', 'einvoices', 'cash', 'sales', 'overviews'];
    resultMessage = `Đã đổi tên Nguồn thu từ "${existing.name}" thành "${nextName}".`;
  } else if (dialogKind === 'update_shop_item') {
    const targetShopIds = batchIds.length > 0 ? batchIds : (normalizeText(values.shopId) ? [normalizeText(values.shopId)] : []);
    const defaultItemName = normalizeText(values.defaultItemName);
    if (targetShopIds.length === 0 || !defaultItemName) throw createLinkError(422, 'Cần chọn Nguồn thu và nhập Tên hàng hóa, dịch vụ.');
    const vatNum = Number.isFinite(Number(values.defaultVatRate)) ? Number(values.defaultVatRate) : 10;
    for (const sid of targetShopIds) {
      if (targetShopIds.length === 1 && normalizeText(values.name)) {
        await dbConn.prepare(`
          UPDATE shop_sources
          SET name = ?, org_unit_id = ?, org_unit_name = ?, default_item_name = ?, default_item_code = ?, default_unit = ?, default_vat_rate = ?, updated_at = ?
          WHERE id = ?
        `).run(
          normalizeText(values.name),
          normalizeText(values.orgUnitId),
          normalizeText(values.orgUnitName),
          defaultItemName,
          normalizeText(values.defaultItemCode) || 'DV1',
          normalizeText(values.defaultUnit) || 'Lần',
          vatNum,
          now,
          sid,
        );
      } else {
        await dbConn.prepare(`
          UPDATE shop_sources
          SET default_item_name = ?, default_item_code = ?, default_unit = ?, default_vat_rate = ?, updated_at = ?
          WHERE id = ?
        `).run(
          defaultItemName,
          normalizeText(values.defaultItemCode) || 'DV1',
          normalizeText(values.defaultUnit) || 'Lần',
          vatNum,
          now,
          sid,
        );
      }
    }
    affectedModules = ['alerts', 'shops', 'einvoices', 'cash', 'overviews'];
    resultMessage = `Đã cập nhật mặt hàng "${defaultItemName}" cho ${targetShopIds.length} Nguồn thu.`;
  } else if (dialogKind === 'assign_shop_source') {
    const fallbackSid = normalizeText(values.shopId);
    const fallbackProductId = normalizeText(values.productId);
    const perItemMap = new Map();
    if (values.perItemAssignments && typeof values.perItemAssignments === 'object') {
      if (Array.isArray(values.perItemAssignments)) {
        for (const entry of values.perItemAssignments) {
          const itemKey = normalizeText(entry?.id || entry?.itemId);
          if (itemKey) {
            perItemMap.set(itemKey, {
              classification: normalizeText(entry?.classification),
              shopId: normalizeText(entry?.shopId),
              productId: normalizeText(entry?.productId),
            });
          }
        }
      } else {
        for (const [k, entry] of Object.entries(values.perItemAssignments)) {
          const itemKey = normalizeText(k);
          if (itemKey && entry && typeof entry === 'object') {
            perItemMap.set(itemKey, {
              classification: normalizeText(entry.classification),
              shopId: normalizeText(entry.shopId),
              productId: normalizeText(entry.productId),
            });
          }
        }
      }
    }

    if (batchIds.length === 0) {
      throw createLinkError(422, 'Vui lòng tích chọn ít nhất 1 chứng từ cụ thể trong danh sách cần xử lý.');
    }

    const [allActiveShops, allActiveShopProds] = await Promise.all([
      dbConn.prepare("SELECT * FROM shop_sources WHERE status = 'active'").all().catch(() => []),
      dbConn.prepare("SELECT * FROM shop_source_products WHERE status = 'active' ORDER BY is_default DESC, created_at ASC").all().catch(() => []),
    ]);
    const activeShopById = new Map(allActiveShops.map((s) => [s.id, s]));
    const defaultProdByShopId = new Map();
    for (const p of allActiveShopProds) {
      if (!defaultProdByShopId.has(p.shop_id)) defaultProdByShopId.set(p.shop_id, p);
    }

    // Validate EVERY selected item: either non-sales classification OR valid active shopId
    const resolvedAssignments = [];
    const reclassifiedInflows = [];
    for (const key of batchIds) {
      if (!key.includes(':')) continue;
      const override = perItemMap.get(key);
      const clsKey = normalizeText(override?.classification || values.classification || '');
      if (clsKey && clsKey !== 'sale') {
        const clsMeta = INFLOW_CLASS_MAP.get(clsKey);
        if (!clsMeta) throw createLinkError(422, `Phân loại "${clsKey}" không hợp lệ.`);
        reclassifiedInflows.push({ key, clsMeta, refundNote: normalizeText(override?.refundNote || '') });
        continue;
      }
      const sid = normalizeText(override?.shopId || fallbackSid);
      const prodId = normalizeText(override?.productId || fallbackProductId);
      if (!sid) {
        throw createLinkError(422, 'Có dòng đã chọn chưa chọn phân loại hoặc Nguồn thu. Hãy chọn trực tiếp cho từng dòng trước khi lưu.');
      }
      const shopRow = activeShopById.get(sid);
      if (!shopRow) {
        throw createLinkError(422, 'Nguồn thu đã chọn không tồn tại hoặc đang ngừng hoạt động.');
      }
      resolvedAssignments.push({ key, sid, prodId, shopRow, defaultProd: defaultProdByShopId.get(sid) || null });
    }
    if (resolvedAssignments.length === 0 && reclassifiedInflows.length === 0) {
      throw createLinkError(422, 'Vui lòng tích chọn ít nhất 1 chứng từ cụ thể trong danh sách cần xử lý.');
    }

    let reclassifiedCount = 0;
    let refundPendingCount = 0;
    let refundConfirmedCount = 0;
    for (const { key, clsMeta } of reclassifiedInflows) {
      const isWrongTransfer = clsMeta.value === 'wrong_transfer';
      const noteText = isWrongTransfer
        ? '[Chuyển nhầm - Chờ webhook/sao kê tiền ra xác nhận hoàn trả]'
        : `[Phân loại: ${clsMeta.category}]`;
      const sep = key.indexOf(':');
      const eType = key.slice(0, sep);
      const eId = key.slice(sep + 1);
      if (eType === 'cash_transaction') {
        const cRow = await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(eId).catch(() => null);
        if (!cRow || cRow.transaction_type !== 'Thu') continue;
        const sd = String(cRow.source_document || '');
        const bId = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '';
        const issuedInv = await dbConn.prepare("SELECT id, invoice_number FROM tax_hub_einvoices WHERE (cash_transaction_id = ? OR (? <> '' AND bank_tx_id = ?)) AND status IN ('issued', 'adjusted') LIMIT 1")
          .get(cRow.id, bId, bId).catch(() => null);
        if (issuedInv) {
          throw createLinkError(422, `Phiếu thu ${cRow.code} đã có hóa đơn điện tử #${issuedInv.invoice_number || issuedInv.id} đã phát hành. Hãy xử lý Mẫu 04/SS-HĐĐT hoặc điều chỉnh hóa đơn trước khi chuyển sang "${clsMeta.category}".`);
        }
        await syncCashReclassificationAndGl(dbConn, {
          cashRow: cRow,
          category: clsMeta.category,
          nextCredit: clsMeta.creditAccount,
          clearShop: true,
          noteAppend: noteText,
          now,
        });
        if (bId) {
          await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = '', updated_at = ? WHERE id = ?").run(now, bId).catch(() => {});
        }
        if (isWrongTransfer) {
          const bRowForRefund = bId
            ? await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(bId).catch(() => null)
            : null;
          const rRes = await createOrUpdatePendingWrongTransferRefund(dbConn, {
            cashRow: cRow,
            bankRow: bRowForRefund,
            actorId: actor?.id || '',
            now,
          });
          if (rRes.autoConfirmed) refundConfirmedCount += 1;
          else refundPendingCount += 1;
        }
        reclassifiedCount += 1;
      } else if (eType === 'bank_transaction') {
        const bRow = await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(eId).catch(() => null);
        if (!bRow || String(bRow.transfer_type || '').toLowerCase() !== 'in') continue;
        const issuedInv = await dbConn.prepare("SELECT id, invoice_number FROM tax_hub_einvoices WHERE bank_tx_id = ? AND status IN ('issued', 'adjusted') LIMIT 1")
          .get(bRow.id).catch(() => null);
        if (issuedInv) {
          throw createLinkError(422, `Sao kê ${bRow.reference_code || bRow.id} đã có hóa đơn điện tử #${issuedInv.invoice_number || issuedInv.id} đã phát hành. Hãy xử lý Mẫu 04/SS-HĐĐT trước.`);
        }
        await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = '', updated_at = ? WHERE id = ?").run(now, bRow.id);
        const linkedCash = await dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE source_document = ? AND status <> 'Đã hủy' LIMIT 1")
          .get(`bank-tx:${bRow.id}`).catch(() => null);
        if (linkedCash && linkedCash.transaction_type === 'Thu') {
          await syncCashReclassificationAndGl(dbConn, {
            cashRow: linkedCash,
            category: clsMeta.category,
            nextCredit: clsMeta.creditAccount,
            clearShop: true,
            noteAppend: noteText,
            now,
          });
        }
        if (isWrongTransfer) {
          const rRes = await createOrUpdatePendingWrongTransferRefund(dbConn, {
            cashRow: linkedCash,
            bankRow: bRow,
            actorId: actor?.id || '',
            now,
          });
          if (rRes.autoConfirmed) refundConfirmedCount += 1;
          else refundPendingCount += 1;
        }
        reclassifiedCount += 1;
      }
    }

    const hydrateEInvoiceShopAndDraftDefaults = async (einvId, shopRow, defaultProd, preferredProductId, { onlyIfEmptyShop = false } = {}) => {
      const sid = shopRow.id;
      const eRow = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(einvId).catch(() => null);
      if (!eRow) return null;
      if (onlyIfEmptyShop && String(eRow.shop_id || '').trim() && !preferredProductId) return eRow;
      const matchText = `${eRow.reference_code || ''} ${eRow.external_id || ''}`;
      const resolvedProd = await resolveBestShopProductForShopTx(dbConn, shopRow, toVndInt(eRow.total_amount), matchText, preferredProductId).catch(() => null);
      const effectiveProd = resolvedProd || (defaultProd ? {
        code: defaultProd.code,
        name: defaultProd.name,
        unit: defaultProd.unit,
        vatRate: defaultProd.vat_rate,
      } : null);
      const updates = ['shop_id = ?', 'updated_at = ?'];
      const params = [sid, now];
      if (eRow.status === 'draft') {
        const curItems = safeJsonParse(eRow.items_json, []);
        const fallbackItemName = normalizeText(effectiveProd?.name || shopRow.default_item_name || '');
        const fallbackItemCode = normalizeText(effectiveProd?.code || shopRow.default_item_code || 'DV01');
        const fallbackUnit = normalizeText(effectiveProd?.unit || shopRow.default_unit || 'Lần');
        const shopRate = Number.isFinite(Number(effectiveProd?.vatRate))
          ? Number(effectiveProd.vatRate)
          : (Number.isFinite(Number(shopRow.default_vat_rate)) ? Number(shopRow.default_vat_rate) : 0);
        let nextItemsJson = null;
        if (Array.isArray(curItems) && curItems.length > 0 && fallbackItemName) {
          let changed = false;
          const mapped = curItems.map((it) => {
            const curName = normalizeText(it?.item_name || it?.name || '');
            const missingName = !curName || /^chưa có tên hàng/i.test(curName) || /^dịch vụ công nghệ thông tin$/i.test(curName);
            if (!missingName) return it;
            changed = true;
            return {
              ...it,
              item_code: normalizeText(it?.item_code || it?.code) || fallbackItemCode,
              item_name: fallbackItemName,
              unit: normalizeText(it?.unit) || fallbackUnit,
            };
          });
          if (changed) nextItemsJson = mapped;
        }
        if (Number(eRow.vat_rate || 0) === 0 && shopRate > 0 && toVndInt(eRow.total_amount) > 0) {
          const totalAmt = toVndInt(eRow.total_amount);
          const subAmt = Math.max(1, Math.round(totalAmt / (1 + shopRate / 100)));
          const vatAmt = Math.max(0, totalAmt - subAmt);
          const baseItems = nextItemsJson || (Array.isArray(curItems) ? curItems : []);
          if (baseItems.length === 1) {
            baseItems[0] = {
              ...baseItems[0],
              quantity: 1,
              unit_price: subAmt,
              vat_rate: shopRate,
              tax_rate: shopRate,
            };
            nextItemsJson = baseItems;
          }
          updates.push('subtotal_amount = ?', 'vat_rate = ?', 'vat_amount = ?');
          params.push(subAmt, shopRate, vatAmt);
        }
        if (nextItemsJson) {
          updates.push('items_json = ?');
          params.push(JSON.stringify(nextItemsJson));
        }
      }
      params.push(einvId);
      await dbConn.prepare(`UPDATE tax_hub_einvoices SET ${updates.join(', ')} WHERE id = ?`).run(...params);
      return eRow;
    };

    const syncLinkedSalesDocs = async (eType, eId, sid) => {
      const linkRows = await dbConn.prepare(
        "SELECT source_type, source_id, target_type, target_id FROM document_links WHERE status = 'active' AND ((source_type = ? AND source_id = ?) OR (target_type = ? AND target_id = ?))",
      ).all(eType, eId, eType, eId).catch(() => []);
      for (const ln of (linkRows || [])) {
        const docId = ln.source_type === 'finance_document'
          ? ln.source_id
          : (ln.target_type === 'finance_document' ? ln.target_id : '');
        if (!docId) continue;
        await dbConn.prepare("UPDATE finance_documents SET shop_id = ?, updated_at = ? WHERE id = ? AND COALESCE(shop_id, '') = ''")
          .run(sid, now, docId).catch(() => {});
      }
    };

    const syncedBankTxDrafts = new Map();
    let updatedCount = 0;
    for (const { key, sid, prodId, shopRow, defaultProd } of resolvedAssignments) {
      const sep = key.indexOf(':');
      const eType = key.slice(0, sep);
      const eId = key.slice(sep + 1);
      if (eType === 'tax_hub_einvoice') {
        const eRow = await hydrateEInvoiceShopAndDraftDefaults(eId, shopRow, defaultProd, prodId);
        if (eRow?.bank_tx_id) {
          await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND COALESCE(shop_id, '') = ''")
            .run(sid, now, eRow.bank_tx_id).catch(() => {});
          await dbConn.prepare("UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE source_document = ? AND COALESCE(shop_id, '') = ''")
            .run(sid, now, `bank-tx:${eRow.bank_tx_id}`).catch(() => {});
        }
        if (eRow?.cash_transaction_id) {
          await dbConn.prepare("UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND COALESCE(shop_id, '') = ''")
            .run(sid, now, eRow.cash_transaction_id).catch(() => {});
        }
        await syncLinkedSalesDocs('tax_hub_einvoice', eId, sid);
        updatedCount += 1;
      } else if (eType === 'bank_transaction') {
        const bCheck = await dbConn.prepare('SELECT id, transfer_type FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(eId).catch(() => null);
        if (bCheck && String(bCheck.transfer_type || '').toLowerCase() === 'out') {
          throw createLinkError(422, 'Giao dịch Chi tiền không gắn Nguồn thu.');
        }
        await dbConn.prepare('UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ?').run(sid, now, eId);
        await dbConn.prepare("UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE source_document = ? AND transaction_type = 'Thu' AND COALESCE(shop_id, '') = ''")
          .run(sid, now, `bank-tx:${eId}`).catch(() => {});
        const relEinvs = await dbConn.prepare("SELECT id FROM tax_hub_einvoices WHERE bank_tx_id = ? AND COALESCE(shop_id, '') = ''").all(eId).catch(() => []);
        for (const re of (relEinvs || [])) {
          await hydrateEInvoiceShopAndDraftDefaults(re.id, shopRow, defaultProd, prodId, { onlyIfEmptyShop: true });
        }
        await syncLinkedSalesDocs('bank_transaction', eId, sid);
        syncedBankTxDrafts.set(eId, prodId);
        updatedCount += 1;
      } else if (eType === 'cash_transaction') {
        const cRow = await dbConn.prepare('SELECT id, transaction_type, source_document FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(eId).catch(() => null);
        if (cRow && cRow.transaction_type === 'Chi') {
          throw createLinkError(422, 'Phiếu Chi không gắn Nguồn thu.');
        }
        await dbConn.prepare('UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ?').run(sid, now, eId);
        const bankTxId = String(cRow?.source_document || '').startsWith('bank-tx:')
          ? String(cRow.source_document).slice('bank-tx:'.length)
          : '';
        if (bankTxId) {
          if (alertRow.alert_code === 'REVENUE_SOURCE_INVALID_OR_MISMATCH') {
            await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND LOWER(COALESCE(transfer_type, '')) = 'in'")
              .run(sid, now, bankTxId).catch(() => {});
          } else {
            await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND LOWER(COALESCE(transfer_type, '')) = 'in' AND COALESCE(shop_id, '') = ''")
              .run(sid, now, bankTxId).catch(() => {});
          }
          syncedBankTxDrafts.set(bankTxId, prodId);
        }
        const relEinvs = alertRow.alert_code === 'REVENUE_SOURCE_INVALID_OR_MISMATCH'
          ? await dbConn.prepare(
              "SELECT id FROM tax_hub_einvoices WHERE (cash_transaction_id = ? OR (? <> '' AND bank_tx_id = ?)) AND status IN ('draft', 'issued', 'adjusted')",
            ).all(eId, bankTxId, bankTxId).catch(() => [])
          : await dbConn.prepare(
              "SELECT id FROM tax_hub_einvoices WHERE (cash_transaction_id = ? OR (? <> '' AND bank_tx_id = ?)) AND COALESCE(shop_id, '') = ''",
            ).all(eId, bankTxId, bankTxId).catch(() => []);
        for (const re of (relEinvs || [])) {
          await hydrateEInvoiceShopAndDraftDefaults(re.id, shopRow, defaultProd, prodId, { onlyIfEmptyShop: alertRow.alert_code !== 'REVENUE_SOURCE_INVALID_OR_MISMATCH' });
        }
        await syncLinkedSalesDocs('cash_transaction', eId, sid);
        updatedCount += 1;
      } else if (eType === 'finance_document') {
        await dbConn.prepare('UPDATE finance_documents SET shop_id = ?, updated_at = ? WHERE id = ?').run(sid, now, eId);
        const linkRows = await dbConn.prepare(
          "SELECT source_type, source_id, target_type, target_id FROM document_links WHERE status = 'active' AND ((source_type = 'finance_document' AND source_id = ?) OR (target_type = 'finance_document' AND target_id = ?))",
        ).all(eId, eId).catch(() => []);
        for (const ln of (linkRows || [])) {
          const oType = ln.source_type === 'finance_document' ? ln.target_type : ln.source_type;
          const oId = ln.source_type === 'finance_document' ? ln.target_id : ln.source_id;
          if (oType === 'tax_hub_einvoice') {
            await hydrateEInvoiceShopAndDraftDefaults(oId, shopRow, defaultProd, prodId, { onlyIfEmptyShop: true });
          } else if (oType === 'bank_transaction') {
            await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND COALESCE(shop_id, '') = ''").run(sid, now, oId).catch(() => {});
            syncedBankTxDrafts.set(oId, prodId);
          } else if (oType === 'cash_transaction') {
            await dbConn.prepare("UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND COALESCE(shop_id, '') = ''").run(sid, now, oId).catch(() => {});
          }
        }
        updatedCount += 1;
      }
    }
    if (syncedBankTxDrafts.size > 0) {
      const { ensureDraftEInvoiceFromBankCashVoucher } = await import('./taxHub.mjs');
      for (const [bId, preferredProductId] of syncedBankTxDrafts.entries()) {
        const [bRow, cVoucher] = await Promise.all([
          dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(bId).catch(() => null),
          dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE source_document = ? AND transaction_type = 'Thu' AND status = 'Đã hoàn thành' LIMIT 1").get(`bank-tx:${bId}`).catch(() => null),
        ]);
        if (bRow && cVoucher) {
          try {
            await ensureDraftEInvoiceFromBankCashVoucher(bRow, cVoucher, { preferredProductId });
          } catch (draftErr) {
            console.warn('Quick resolve draft e-invoice sync skipped:', draftErr instanceof Error ? draftErr.message : String(draftErr));
          }
        }
      }
    }
    affectedModules = ['alerts', 'shops', 'einvoices', 'bank', 'cash', 'sales', 'ledger', 'overviews'];
    resultMessage = refundConfirmedCount > 0 && updatedCount === 0
      ? `Đã phân loại chuyển nhầm và tự động khớp sao kê hoàn trả cho ${refundConfirmedCount} khoản.`
      : refundPendingCount > 0 && updatedCount === 0
        ? `Đã ghi nhận ${refundPendingCount} khoản chuyển nhầm (chờ webhook/sao kê tiền ra khớp tự động).`
        : reclassifiedCount > 0 && updatedCount > 0
          ? `Đã gắn Nguồn thu cho ${updatedCount} mục và phân loại phi doanh thu cho ${reclassifiedCount} mục.`
          : reclassifiedCount > 0
            ? `Đã phân loại ${reclassifiedCount} khoản thu (không phải doanh thu bán hàng).`
            : `Đã gắn Nguồn thu cho ${updatedCount} chứng từ theo từng dòng.`;
  } else if (dialogKind === 'reclassify_cash_flow') {
    const perItemMap = new Map();
    if (values.perItemAssignments && typeof values.perItemAssignments === 'object') {
      for (const [k, entry] of Object.entries(values.perItemAssignments)) {
        const itemKey = normalizeText(k);
        if (itemKey && entry && typeof entry === 'object') {
          perItemMap.set(itemKey, {
            classification: normalizeText(entry.classification),
            note: normalizeText(entry.note),
          });
        }
      }
    }
    const keys = batchIds.length > 0 ? batchIds : (normalizeText(values.sourceEntityId) ? [`${normalizeText(values.sourceEntityType || 'cash_transaction')}:${normalizeText(values.sourceEntityId)}`] : []);
    if (keys.length === 0) {
      throw createLinkError(422, 'Vui lòng chọn ít nhất 1 dòng cần phân loại.');
    }
    let updatedCount = 0;
    for (const key of keys) {
      const sep = key.indexOf(':');
      const eType = sep > 0 ? key.slice(0, sep) : 'cash_transaction';
      const eId = sep > 0 ? key.slice(sep + 1) : key;
      const override = perItemMap.get(key);
      const clsKey = normalizeText(override?.classification || values.classification);
      const extraNote = normalizeText(override?.note || values.note);
      if (!clsKey) throw createLinkError(422, 'Vui lòng chọn phân loại xử lý cho từng dòng đã chọn.');
      if (eType === 'cash_transaction') {
        const cRow = await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(eId).catch(() => null);
        if (!cRow) continue;
        if (cRow.transaction_type === 'Thu') {
          const clsMeta = INFLOW_CLASS_MAP.get(clsKey);
          if (!clsMeta || clsKey === 'sale') throw createLinkError(422, `Phân loại "${clsKey}" không hợp lệ cho khoản thu.`);
          const sd = String(cRow.source_document || '');
          const bId = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '';
          const issuedInv = await dbConn.prepare("SELECT id, invoice_number FROM tax_hub_einvoices WHERE (cash_transaction_id = ? OR (? <> '' AND bank_tx_id = ?)) AND status IN ('issued', 'adjusted') LIMIT 1")
            .get(cRow.id, bId, bId).catch(() => null);
          if (issuedInv) {
            throw createLinkError(422, `Phiếu thu ${cRow.code} đã có hóa đơn điện tử #${issuedInv.invoice_number || issuedInv.id} đã phát hành. Hãy xử lý Mẫu 04/SS-HĐĐT hoặc điều chỉnh hóa đơn trước.`);
          }
          await syncCashReclassificationAndGl(dbConn, {
            cashRow: cRow,
            category: clsMeta.category,
            nextCredit: clsMeta.creditAccount,
            clearShop: true,
            noteAppend: clsMeta.value === 'wrong_transfer'
              ? '[Chuyển nhầm - Chờ webhook/sao kê tiền ra xác nhận hoàn trả]'
              : (extraNote || `[Phân loại: ${clsMeta.category}]`),
            now,
          });
          if (bId) {
            await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = '', updated_at = ? WHERE id = ?").run(now, bId).catch(() => {});
          }
          if (clsMeta.value === 'wrong_transfer') {
            const bRowForRefund = bId
              ? await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(bId).catch(() => null)
              : null;
            await createOrUpdatePendingWrongTransferRefund(dbConn, {
              cashRow: cRow,
              bankRow: bRowForRefund,
              actorId: actor?.id || '',
              now,
            });
          }
        } else {
          const clsMeta = OUTFLOW_CLASS_MAP.get(clsKey);
          if (!clsMeta || clsKey === 'purchase_invoice') throw createLinkError(422, `Phân loại "${clsKey}" không hợp lệ cho khoản chi.`);
          const isNoInvoiceB4 = clsKey === 'no_invoice_b4_non_deductible';
          await syncCashReclassificationAndGl(dbConn, {
            cashRow: cRow,
            category: isNoInvoiceB4 ? (cRow.category || clsMeta.category) : clsMeta.category,
            nextDebit: clsMeta.debitAccount,
            clearShop: true,
            citNonDeductible: isNoInvoiceB4 ? true : (clsKey === 'non_deductible_expense' ? true : null),
            taxAdjustmentTag: (isNoInvoiceB4 || clsKey === 'non_deductible_expense') ? 'B4_NON_DEDUCTIBLE' : '',
            purchasePurpose: isNoInvoiceB4 ? 'no_invoice_b4_non_deductible' : '',
            noteAppend: isNoInvoiceB4
              ? '[Không có HĐĐT / CCCD - Loại trừ thuế TNDN chỉ tiêu B4, không khấu trừ GTGT]'
              : (extraNote || `[Phân loại: ${clsMeta.category}]`),
            now,
          });
        }
        updatedCount += 1;
      } else if (eType === 'bank_transaction') {
        const bRow = await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(eId).catch(() => null);
        if (!bRow) continue;
        const isIn = String(bRow.transfer_type || '').toLowerCase() === 'in';
        const clsMeta = isIn ? INFLOW_CLASS_MAP.get(clsKey) : OUTFLOW_CLASS_MAP.get(clsKey);
        if (!clsMeta || clsKey === 'sale' || clsKey === 'purchase_invoice') {
          throw createLinkError(422, `Phân loại "${clsKey}" không hợp lệ cho giao dịch ngân hàng.`);
        }
        await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = '', updated_at = ? WHERE id = ?").run(now, bRow.id);
        const linkedCash = await dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE source_document = ? AND status <> 'Đã hủy' LIMIT 1")
          .get(`bank-tx:${bRow.id}`).catch(() => null);
        if (linkedCash) {
          await syncCashReclassificationAndGl(dbConn, {
            cashRow: linkedCash,
            category: clsMeta.category,
            nextDebit: isIn ? '' : clsMeta.debitAccount,
            nextCredit: isIn ? clsMeta.creditAccount : '',
            clearShop: true,
            noteAppend: isIn && clsMeta.value === 'wrong_transfer'
              ? '[Chuyển nhầm - Chờ webhook/sao kê tiền ra xác nhận hoàn trả]'
              : (extraNote || `[Phân loại: ${clsMeta.category}]`),
            now,
          });
        }
        if (isIn && clsMeta.value === 'wrong_transfer') {
          await createOrUpdatePendingWrongTransferRefund(dbConn, {
            cashRow: linkedCash,
            bankRow: bRow,
            actorId: actor?.id || '',
            now,
          });
        }
        updatedCount += 1;
      }
    }
    affectedModules = ['alerts', 'cash', 'bank', 'sales', 'purchasing', 'shops', 'ledger', 'overviews'];
    resultMessage = `Đã phân loại và cập nhật hạch toán cho ${updatedCount} chứng từ.`;
  } else if (dialogKind === 'classify_purchase_purpose') {
    const itemsToProcess = batchIds.length > 0 ? batchIds : [normalizeText(values.sourceEntityId || alertRow.entity_id)];
    const purposeVal = normalizeText(values.purpose);
    const ALLOWED_PURPOSES = {
      tool_supply: { label: 'Công cụ dụng cụ (TK 153 / 242)', debit: '153', category: 'Chi mua công cụ dụng cụ và linh kiện' },
      business_expense: { label: 'Chi phí vận hành (TK 642)', debit: '642', category: 'Chi phí vận hành doanh nghiệp' },
      inventory: { label: 'Mua hàng hóa nhập kho (TK 156)', debit: '156', category: 'Chi mua hàng hóa nhập kho' },
      fixed_asset: { label: 'Tài sản cố định (TK 211)', debit: '211', category: 'Chi mua tài sản cố định' },
      no_invoice_b4_non_deductible: { label: 'Không có HĐĐT / CCCD - loại trừ TNDN B4', debit: '', category: 'Chi mua thực tế không có hóa đơn (loại trừ TNDN B4)' },
      personal_non_deductible: { label: 'Chi không phục vụ SXKD (loại trừ TNDN)', debit: '811', category: 'Chi phí không được trừ thuế TNDN' },
    };
    const purposeMeta = ALLOWED_PURPOSES[purposeVal];
    if (!purposeMeta) {
      throw createLinkError(422, 'Vui lòng chọn mục đích sử dụng hợp lệ cho khoản chi.');
    }
    const deptVal = normalizeText(values.department);
    const extraNote = normalizeText(values.note);
    let updatedCount = 0;

    for (const rawKey of itemsToProcess) {
      const targetId = rawKey && rawKey.includes(':') ? rawKey.slice(rawKey.indexOf(':') + 1) : normalizeText(rawKey);
      if (!targetId) continue;
      const cRow = await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(targetId).catch(() => null);
      if (!cRow) continue;
      const amt = toVndInt(cRow.amount);
      if (purposeVal === 'fixed_asset' && amt < 30_000_000) {
        throw createLinkError(
          422,
          `Khoản chi ${cRow.code || targetId} (${amt.toLocaleString('vi-VN')} đ) dưới 30.000.000 đ, không đủ tiêu chuẩn Tài sản cố định theo Thông tư 45/2013/TT-BTC. Hãy chọn Công cụ dụng cụ (TK 153/242), Hàng hóa (TK 156) hoặc Chi phí (TK 642).`,
        );
      }
      const nextNote = extraNote && extraNote !== cRow.note ? extraNote : cRow.note;
      const nextDept = deptVal || cRow.department || null;
      let nextJournalJson = cRow.journal_lines_json || '[]';
      try {
        const lines = safeJsonParse(cRow.journal_lines_json, []);
        if (Array.isArray(lines) && lines.length > 0 && purposeMeta.debit) {
          const updatedLines = lines.map((ln) => ({
            ...ln,
            debitAccount: ln.debitAccount ? purposeMeta.debit : ln.debitAccount,
          }));
          nextJournalJson = JSON.stringify(updatedLines);
        }
      } catch {
        // Keep existing journal lines if malformed
      }
      await dbConn.prepare(`
        UPDATE finance_cash_transactions
        SET purchase_purpose = ?,
            department = COALESCE(?, department),
            note = ?,
            journal_lines_json = ?,
            updated_at = ?
        WHERE id = ?
      `).run(purposeVal, nextDept, nextNote, nextJournalJson, now, targetId);
      if (cRow.status === 'Đã hoàn thành') {
        const glRows = await dbConn.prepare("SELECT id, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key LIKE ?")
          .all(`cash-voucher:${targetId}%`).catch(() => []);
        for (const gl of glRows) {
          try {
            const p = JSON.parse(gl.payload_json || '{}');
            if (purposeMeta.debit && p.debitAccount) p.debitAccount = purposeMeta.debit;
            if (purposeMeta.debit && Array.isArray(p.lines)) {
              p.lines = p.lines.map((ln) => (
                ln && ln.debitAccount ? { ...ln, debitAccount: purposeMeta.debit } : ln
              ));
            }
            if (purposeVal === 'no_invoice_b4_non_deductible' || purposeVal === 'personal_non_deductible') {
              p.citNonDeductible = true;
              p.taxAdjustmentTag = 'B4_NON_DEDUCTIBLE';
            }
            await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
              .run(JSON.stringify(p), now, gl.id);
          } catch {}
        }
      }
      updatedCount += 1;
    }
    affectedModules = ['alerts', 'cash', 'purchasing', 'assets', 'inventory', 'ledger', 'overviews'];
    resultMessage = `Đã phân loại mục đích chi "${purposeMeta.label}" cho ${updatedCount || 1} phiếu chi.`;
  } else if (dialogKind === 'fix_noncash_threshold_risk') {
    const actionMode = normalizeText(values.actionMode);
    if (!['switch_to_bank', 'cancel_voucher', 'mark_non_deductible'].includes(actionMode)) {
      throw createLinkError(422, 'Chọn cách xử lý phiếu chi.');
    }
    const keys = batchIds.length ? batchIds : [normalizeText(values.sourceEntityId || alertRow.entity_id)];
    const targetIds = [...new Set(keys.map(key => key.replace(/^cash_transaction:/, '')))].sort();
    if (targetIds.some(id => !id || id.includes(':'))) throw createLinkError(422, 'Danh sách phiếu chi không hợp lệ.');
    const extraNote = normalizeText(values.note);
    let bankRow = null;
    if (actionMode === 'switch_to_bank') {
      const bankAccountId = normalizeText(values.bankAccountId);
      if (!bankAccountId) throw createLinkError(422, 'Chọn tài khoản đã thực hiện chuyển khoản.');
      bankRow = await dbConn.prepare("SELECT * FROM finance_bank_accounts WHERE id = ? AND status = 'Đang hoạt động'" + (dbConn.pool ? ' FOR UPDATE' : '')).get(bankAccountId);
      if (!bankRow) throw createLinkError(422, 'Tài khoản ngân hàng không tồn tại hoặc đã ngừng hoạt động.');
    }
    for (const targetId of targetIds) {
      const cRow = await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ?' + (dbConn.pool ? ' FOR UPDATE' : '')).get(targetId);
      if (!cRow || !cashVatRisk(cRow) || (cRow.company_id || '') !== (alertRow.company_id || '')) {
        throw createLinkError(409, 'Phiếu chi không còn thuộc danh sách cần rà soát. Vui lòng tải lại.');
      }
      await requireOpenCashPeriod(cRow, actor);
      if (actionMode !== 'mark_non_deductible') {
        if (cRow.status !== 'Chờ duyệt') throw createLinkError(409, 'Phiếu đã ghi sổ. Hãy lập chứng từ đảo hoặc điều chỉnh theo chứng từ gốc.');
        const linked = await dbConn.prepare(`SELECT id FROM collection_records WHERE
          (scope = 'finance_payments' AND json_extract(payload_json, '$.financeTransactionId') = ?)
          OR (scope = 'finance_loan_events' AND json_extract(payload_json, '$.cashTransactionId') = ?) LIMIT 1`).get(targetId, targetId);
        if (linked || /^(AUTO|TRF)-/.test(cRow.code) || cRow.source_document) {
          throw createLinkError(409, 'Phiếu có chứng từ nguồn. Hãy điều chỉnh tại nghiệp vụ gốc.');
        }
      }
      if (actionMode === 'switch_to_bank') {
        if ((bankRow.currency || 'VND') !== (cRow.currency || 'VND')) throw createLinkError(422, 'Loại tiền của phiếu và tài khoản phải trùng nhau.');
        const lines = safeJsonParse(cRow.journal_lines_json || '[]', null);
        const creditAccount = String(bankRow.ledger_account_code || '112').replace(/^TK\s*/i, '').trim();
        if (!Array.isArray(lines) || !/^112\d{0,3}(?:\.\d{1,4})?$/.test(creditAccount)
          || lines.some(line => !/^(?:TK\s*)?111\d{0,3}(?:\.\d{1,4})?$/i.test(line?.creditAccount)
            || String(line.debitAccount).replace(/^TK\s*/i, '') === creditAccount)) {
          throw createLinkError(409, 'Kiểm tra lại các dòng hạch toán trên phiếu chi trước khi đổi nguồn.');
        }
        const journal = lines.map(line => ({ ...line, creditAccount }));
        const nextNote = [cRow.note, extraNote].filter(Boolean).join(' - ');
        await dbConn.prepare(`
          UPDATE finance_cash_transactions
          SET source = 'bank', source_account_id = ?, account_name = ?, journal_lines_json = ?, note = ?, updated_at = ?
          WHERE id = ?
        `).run(bankRow.id, cashBankLabel(bankRow), JSON.stringify(journal), nextNote, now, targetId);
      } else if (actionMode === 'cancel_voucher') {
        const nextNote = `${cRow.note ? `${cRow.note} - ` : ''}[Hủy phiếu chi lập sai${extraNote ? `: ${extraNote}` : ''}]`;
        await dbConn.prepare(`
          UPDATE finance_cash_transactions
          SET status = 'Đã hủy',
              note = ?,
              updated_at = ?
          WHERE id = ?
        `).run(nextNote, now, targetId);
      } else {
        const tag = '[Không khấu trừ GTGT]';
        const baseNote = String(cRow.note || '');
        const nextNote = baseNote.includes(tag)
          ? baseNote
          : `${baseNote ? `${baseNote} ` : ''}${tag}${extraNote ? ` ${extraNote}` : ''}`;
        await dbConn.prepare(`
          UPDATE finance_cash_transactions
          SET note = ?, updated_at = ?
          WHERE id = ?
        `).run(nextNote, now, targetId);
      }
      await recordAuditEvent?.(actorId, 'cash.resolve_noncash_risk', 'finance_cash_transactions', targetId, {
        actionMode, previousSource: cRow.source, previousStatus: cRow.status, bankAccountId: bankRow?.id, alertId: cleanId,
      });
    }
    affectedModules = ['alerts', 'cash', 'tax', 'ledger', 'overviews'];
    resultMessage = actionMode === 'switch_to_bank'
      ? `Đã chuyển ${targetIds.length} phiếu chi chờ duyệt sang nguồn ngân hàng.`
      : actionMode === 'cancel_voucher'
        ? `Đã hủy ${targetIds.length} phiếu chi chờ duyệt.`
        : `Đã đánh dấu không khấu trừ GTGT trên ${targetIds.length} phiếu chi. Đối chiếu riêng hóa đơn đầu vào và quyết toán TNDN.`;
  } else if (dialogKind === 'create_sales_order' || dialogKind === 'create_purchase_order') {
    const isSale = dialogKind === 'create_sales_order';
    // Combined payment split: 1 bank/cash outflow -> N separate purchase orders / sellers
    if (!isSale && Array.isArray(values.splitOrders) && values.splitOrders.length >= 2) {
      const targetKey = batchIds[0] || (normalizeText(values.sourceEntityId) ? `${normalizeText(values.sourceEntityType || 'cash_transaction')}:${normalizeText(values.sourceEntityId)}` : '');
      const sep = targetKey.indexOf(':');
      const srcType = sep > 0 ? targetKey.slice(0, sep) : 'cash_transaction';
      const srcId = sep > 0 ? targetKey.slice(sep + 1) : targetKey;
      if (srcType !== 'cash_transaction' || !srcId) {
        throw createLinkError(422, 'Tách nhiều đơn hàng chỉ áp dụng cho một phiếu chi cụ thể.');
      }
      const cRow = await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
      if (!cRow) throw createLinkError(404, 'Không tìm thấy phiếu chi gốc.');
      const cashTotal = toVndInt(cRow.amount);
      const parsedSplits = values.splitOrders.map((row, idx) => {
        const partner = normalizeText(row?.partnerName || row?.sellerName);
        const amt = toVndInt(row?.amount);
        if (!partner) throw createLinkError(422, `Dòng tách đơn #${idx + 1} thiếu tên nhà bán / nhà cung cấp.`);
        if (amt <= 0) throw createLinkError(422, `Dòng tách đơn #${idx + 1} phải có số tiền lớn hơn 0.`);
        const mode = normalizeText(row?.invoiceMode) || 'without_invoice';
        if (!['with_invoice', 'without_invoice', 'pending_invoice'].includes(mode)) {
          throw createLinkError(422, `Trạng thái hóa đơn ở dòng #${idx + 1} không hợp lệ.`);
        }
        const hasExplicitCit = typeof row?.citNonDeductible === 'boolean';
        const docBasis = normalizeText(row?.docBasis || row?.b4Basis || '');
        const eligibleList02 = docBasis === 'eligible_02_tndn' || row?.eligibleFor02Tndn === true;
        const confirmedDisallowed = hasExplicitCit
          ? row.citNonDeductible
          : (mode === 'without_invoice' && !eligibleList02 && row?.disallowedConfirmed === true);
        const lineB4Reasons = Array.isArray(row?.b4Reasons)
          ? row.b4Reasons.map((x) => normalizeText(x)).filter(Boolean)
          : (confirmedDisallowed ? [normalizeText(row?.b4Reason) || 'manual_disallowed'] : []);
        const b4ReviewStatus = eligibleList02
          ? 'eligible_02_tndn'
          : (mode === 'pending_invoice' ? 'waiting_invoice' : (confirmedDisallowed ? 'confirmed_disallowed' : (mode === 'without_invoice' ? 'pending_verification' : 'not_applicable')));
        return {
          orderCode: normalizeText(row?.orderCode),
          partnerName: partner,
          itemName: normalizeText(row?.itemName || row?.description || `Đơn tách từ ${cRow.code}`),
          amount: amt,
          orderDate: normalizeText(row?.orderDate) || String(cRow.transaction_date || todayIsoVn()).slice(0, 10),
          invoiceMode: mode,
          citNonDeductible: confirmedDisallowed,
          b4Reasons: lineB4Reasons,
          docBasis: docBasis || (eligibleList02 ? 'eligible_02_tndn' : ''),
          b4ReviewStatus,
        };
      });
      const splitSum = parsedSplits.reduce((s, r) => s + r.amount, 0);
      if (splitSum !== cashTotal) {
        throw createLinkError(422, `Tổng tiền các đơn tách (${splitSum.toLocaleString('vi-VN')} đ) phải bằng đúng số tiền phiếu chi ${cRow.code} (${cashTotal.toLocaleString('vi-VN')} đ).`);
      }
      const thresholdCheck = evaluatePerSellerDayNonCashThreshold(
        parsedSplits,
        resolveNonCashThreshold(String(cRow.transaction_date || todayIsoVn()).slice(0, 10)).amount,
      );
      const sellerDayLookup = new Map(thresholdCheck.sellerDayGroups.map((g) => [`${g.partnerName.toLowerCase()}::${g.orderDate}`, g.total]));
      const allNoInvB4 = parsedSplits.every((r) => r.invoiceMode === 'without_invoice' && r.citNonDeductible === true);
      const createdCodes = [];
      for (const sp of parsedSplits) {
        const docId = randomUUID();
        const docCode = `DMH-${sp.orderDate.replace(/-/g, '')}-${shortToken()}`;
        const desc = sp.orderCode ? `[${sp.orderCode}] ${sp.itemName}` : sp.itemName;
        await dbConn.prepare(`
          INSERT INTO finance_documents (
            id, document_type, code, subtype, partner_name, description,
            amount, paid_amount, document_date, due_date, status, tax_code, vat_rate, vat_amount,
            shop_id, created_by, created_at, updated_at
          ) VALUES (?, 'purchase', ?, 'Đơn mua hàng', ?, ?, ?, ?, ?, ?, 'Đã nhận hàng', '', 0, 0, '', ?, ?, ?)
        `).run(docId, docCode, sp.partnerName, desc, sp.amount, sp.amount, sp.orderDate, sp.orderDate, actorId, now, now);
        const termsPayload = {
          key: docId,
          documentCode: docCode,
          terms: {
            purchaseMode: 'domestic_non_stock',
            invoiceMode: sp.invoiceMode,
            citNonDeductible: sp.citNonDeductible,
            b4Reasons: sp.b4Reasons,
            docBasis: sp.docBasis,
            b4ReviewStatus: sp.b4ReviewStatus,
            taxAdjustmentTag: sp.citNonDeductible ? 'B4_NON_DEDUCTIBLE' : '',
            nonCashVatEligible: false,
            orderCode: sp.orderCode,
            combinedPaymentCode: cRow.code,
            combinedPaymentAmount: cashTotal,
            combinedPaymentOrderCount: parsedSplits.length,
            sellerDayTotal: sellerDayLookup.get(`${sp.partnerName.toLowerCase()}::${sp.orderDate}`) || sp.amount,
          },
        };
        await dbConn.prepare(`
          INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
          VALUES (?, 'finance_document_terms', ?, ?, ?, ?, ?)
          ON CONFLICT(scope, record_key, owner_id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at
        `).run(randomUUID(), docId, actorId, JSON.stringify(termsPayload), now, now);
        await insertDocLink(dbConn, {
          shopId: '',
          direction: 'out',
          sourceType: 'finance_document',
          sourceId: docId,
          targetType: 'cash_transaction',
          targetId: cRow.id,
          linkType: 'purchase_order_settlement',
          allocatedAmount: sp.amount,
          note: `Tách đơn thanh toán gộp ${cRow.code}${sp.orderCode ? ` (${sp.orderCode})` : ''}`,
          actorId,
          now,
        });
        createdCodes.push(docCode);
      }
      if (allNoInvB4) {
        await syncCashReclassificationAndGl(dbConn, {
          cashRow: cRow,
          category: cRow.category || 'Chi mua thực tế không có hóa đơn (loại trừ TNDN B4)',
          nextDebit: '',
          clearShop: true,
          citNonDeductible: true,
          taxAdjustmentTag: 'B4_NON_DEDUCTIBLE',
          purchasePurpose: 'no_invoice_b4_non_deductible',
          noteAppend: `[Tách ${parsedSplits.length} đơn, không HĐĐT/CCCD - Loại trừ TNDN B4, không khấu trừ GTGT]`,
          now,
        });
      }
      await recordAuditEvent?.(actorId, 'contextual_alert.quick_resolved', 'contextual_alerts', cleanId, {
        dialogKind,
        alertCode: alertRow.alert_code,
        splitOrderCount: createdCodes.length,
        sellerDayGroups: thresholdCheck.sellerDayGroups,
      });
      return {
        alertRow,
        cleanId,
        actorId,
        dialogKind,
        affectedModules: ['alerts', 'purchasing', 'cash', 'ledger', 'overviews'],
        resultMessage: `Đã tách phiếu chi ${cRow.code} (${cashTotal.toLocaleString('vi-VN')} đ) thành ${createdCodes.length} đơn mua hàng riêng (${createdCodes.join(', ')})${thresholdCheck.groupsAtOrOverLimit.length > 0 ? `. Có ${thresholdCheck.groupsAtOrOverLimit.length} nhóm cùng người bán trong ngày từ ${thresholdCheck.thresholdAmount.toLocaleString('vi-VN')} đ.` : '. Không có đơn/nhóm cùng người bán nào đạt ngưỡng 5 triệu đồng.'}`,
      };
    }
    const itemsToProcess = batchIds.length > 0 ? batchIds : [null];
    let createdCount = 0;
    let linkedExistingCount = 0;
    let skippedDuplicateCount = 0;
    let lastCode = '';
    for (const itemKey of itemsToProcess) {
      let srcType = normalizeText(values.sourceEntityType);
      let srcId = normalizeText(values.sourceEntityId);
      let docDate = normalizeText(values.docDate) || todayIsoVn();
      let amount = Math.max(1, toVndInt(values.amount));
      let partnerName = normalizeText(values.partnerName) || (isSale ? DEFAULT_CONSUMER_BUYER_NAME : 'Nhà cung cấp');
      let shopIdVal = normalizeText(values.shopId);
      let descVal = normalizeText(values.description);
      let resolvedVatRate = 0;
      let resolvedVatAmount = 0;
      let resolvedEinvRow = null;
      let docCode = itemsToProcess.length === 1 && normalizeText(values.code)
        ? normalizeText(values.code)
        : `${isSale ? 'DBH' : 'DMH'}-${todayIsoVn().replace(/-/g, '')}-${shortToken()}`;

      if (itemKey && itemKey.includes(':')) {
        const sep = itemKey.indexOf(':');
        srcType = itemKey.slice(0, sep);
        srcId = itemKey.slice(sep + 1);
        if (srcType === 'cash_transaction') {
          const c = await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
          if (!c) continue;
          docDate = String(c.transaction_date || todayIsoVn()).slice(0, 10);
          amount = Math.max(1, toVndInt(c.amount));
          const cPartyClean = inferRealSupplierName(c.counterparty, c.note);
          partnerName = isSale
            ? sanitizeIntermediaryBuyerForPrefill(values.partnerName || c.counterparty || c.payer_name || DEFAULT_CONSUMER_BUYER_NAME)
            : normalizeText(values.partnerName || cPartyClean || 'Nhà cung cấp');
          shopIdVal = normalizeText(values.shopId) || c.shop_id || shopIdVal;
          descVal = normalizeText(c.note || `${isSale ? 'Chứng từ bán hàng' : 'Hồ sơ mua hàng'} đối ứng ${c.code || ''}`);
        } else if (srcType === 'tax_hub_einvoice') {
          const e = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
          if (!e) continue;
          if (['replaced', 'cancelled', 'voided_draft'].includes(String(e.status || ''))) {
            skippedDuplicateCount += 1;
            continue;
          }
          resolvedEinvRow = e;
          const buyer = safeJsonParse(e.buyer_json, {});
          const eItems = safeJsonParse(e.items_json, []);
          docDate = String(e.issued_date || todayIsoVn()).slice(0, 10);
          amount = Math.max(1, toVndInt(e.total_amount));
          partnerName = sanitizeIntermediaryBuyerForPrefill(buyer.name || DEFAULT_CONSUMER_BUYER_NAME);
          shopIdVal = e.shop_id || shopIdVal;
          descVal = normalizeText(eItems[0]?.item_name || eItems[0]?.name || `Chứng từ bán hàng hóa đơn ${e.invoice_number || e.reference_code}`);
          resolvedVatRate = Number.isFinite(Number(e.vat_rate)) ? Number(e.vat_rate) : 0;
          resolvedVatAmount = Math.max(0, toVndInt(e.vat_amount));
        } else if (srcType === 'bank_transaction') {
          const b = await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
          if (!b) continue;
          docDate = String(b.transaction_date || todayIsoVn()).slice(0, 10);
          amount = Math.max(1, toVndInt(b.amount));
          partnerName = sanitizeIntermediaryBuyerForPrefill(b.counterparty_name || DEFAULT_CONSUMER_BUYER_NAME);
          shopIdVal = b.shop_id || shopIdVal;
          descVal = normalizeText(b.content || `Đối chiếu sao kê ${b.reference_code || ''}`);
        } else if (srcType === 'finance_document') {
          const d = await dbConn.prepare('SELECT * FROM finance_documents WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
          if (!d) continue;
          docDate = String(d.document_date || todayIsoVn()).slice(0, 10);
          amount = Math.max(1, toVndInt(d.amount));
          partnerName = normalizeText(d.partner_name || 'Nhà cung cấp');
          descVal = normalizeText(d.description || `Đơn mua hàng từ ${d.code}`);
        }
      }

      if (isSale) {
        const interCheck = detectPaymentIntermediaryBuyer(partnerName);
        if (interCheck.isIntermediary) {
          throw createLinkError(422, `Cảnh báo đỏ: Không được dùng tên ví điện tử hoặc trung gian thanh toán (${interCheck.matchedProvider}) làm khách hàng trên Chứng từ bán hàng. Hãy đổi về "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc tên khách hàng thực tế.`);
        }
      }

      // Prevent duplicate finance_document link for the same source entity (or companion cash/einvoice of the same payment!)
      let companionType = '';
      let companionId = '';
      if (srcType && srcId) {
        const existingLink = await dbConn.prepare(
          "SELECT id FROM document_links WHERE status = 'active' AND ((source_type = 'finance_document' AND target_type = ? AND target_id = ?) OR (target_type = 'finance_document' AND source_type = ? AND source_id = ?)) LIMIT 1",
        ).get(srcType, srcId, srcType, srcId).catch(() => null);
        if (existingLink) {
          skippedDuplicateCount += 1;
          continue;
        }
        if (isSale) {
          if (srcType === 'cash_transaction') {
            const cRow = await dbConn.prepare('SELECT id, source_document FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
            const bankTxId = String(cRow?.source_document || '').startsWith('bank-tx:') ? String(cRow.source_document).slice('bank-tx:'.length) : '';
            const linkedEinv = await dbConn.prepare(
              "SELECT id FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted') AND (cash_transaction_id = ? OR (? <> '' AND bank_tx_id = ?)) ORDER BY created_at DESC LIMIT 1",
            ).get(srcId, bankTxId, bankTxId).catch(() => null);
            if (linkedEinv?.id) {
              companionType = 'tax_hub_einvoice';
              companionId = linkedEinv.id;
            }
          } else if (srcType === 'tax_hub_einvoice') {
            const eRow = await dbConn.prepare('SELECT id, cash_transaction_id, bank_tx_id FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
            let linkedCashId = String(eRow?.cash_transaction_id || '').trim();
            if (!linkedCashId && eRow?.bank_tx_id) {
              const cByBank = await dbConn.prepare("SELECT id FROM finance_cash_transactions WHERE source_document = ? AND status <> 'Đã hủy' LIMIT 1").get(`bank-tx:${eRow.bank_tx_id}`).catch(() => null);
              if (cByBank?.id) linkedCashId = cByBank.id;
            }
            if (linkedCashId) {
              companionType = 'cash_transaction';
              companionId = linkedCashId;
            }
          }
          if (companionType && companionId) {
            const companionOrderLink = await dbConn.prepare(
              "SELECT source_id FROM document_links WHERE status = 'active' AND source_type = 'finance_document' AND target_type = ? AND target_id = ? LIMIT 1",
            ).get(companionType, companionId).catch(() => null);
            if (companionOrderLink?.source_id) {
              await insertDocLink(dbConn, {
                shopId: shopIdVal,
                direction: 'in',
                sourceType: 'finance_document',
                sourceId: companionOrderLink.source_id,
                targetType: srcType,
                targetId: srcId,
                linkType: 'sales_order_settlement',
                allocatedAmount: amount,
                note: 'Liên kết vào Chứng từ bán hàng đã có của cùng giao dịch',
                actorId,
                now,
              });
              linkedExistingCount += 1;
              continue;
            }
          }
        }
      }

      // If user linked an existing verified Input E-Invoice or Finance Document, attach that real document instead of creating a duplicate!
      if (!isSale && evidenceCheck.verifiedSystemEvidence?.entityType === 'finance_input_einvoice' && srcType && srcId) {
        await insertDocLink(dbConn, {
          shopId: shopIdVal,
          direction: 'out',
          sourceType: 'finance_input_einvoice',
          sourceId: evidenceCheck.verifiedSystemEvidence.entityId,
          targetType: srcType,
          targetId: srcId,
          linkType: 'input_einvoice_settlement',
          allocatedAmount: amount,
          note: evidenceNote || `Liên kết Hóa đơn GTGT đầu vào (${evidenceDocumentNumber || evidenceCheck.verifiedSystemEvidence.entityId})`,
          actorId,
          now,
        });
        if (srcType === 'cash_transaction' && values.purpose) {
          await dbConn.prepare('UPDATE finance_cash_transactions SET purchase_purpose = ?, updated_at = ? WHERE id = ?')
            .run(normalizeText(values.purpose), now, srcId).catch(() => {});
        }
        linkedExistingCount += 1;
        continue;
      }

      if (isSale) {
        if (!resolvedEinvRow && companionType === 'tax_hub_einvoice' && companionId) {
          resolvedEinvRow = await dbConn.prepare('SELECT vat_rate, vat_amount, total_amount FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(companionId).catch(() => null);
        } else if (!resolvedEinvRow && srcType === 'bank_transaction' && srcId) {
          resolvedEinvRow = await dbConn.prepare("SELECT vat_rate, vat_amount, total_amount FROM tax_hub_einvoices WHERE bank_tx_id = ? AND status NOT IN ('replaced', 'cancelled', 'voided_draft') ORDER BY created_at DESC LIMIT 1").get(srcId).catch(() => null);
        }
        if (resolvedEinvRow && Number(resolvedEinvRow.vat_rate || 0) > 0 && toVndInt(resolvedEinvRow.total_amount) === amount) {
          resolvedVatRate = Number(resolvedEinvRow.vat_rate || 0);
          resolvedVatAmount = Math.max(0, toVndInt(resolvedEinvRow.vat_amount));
        } else if (resolvedVatRate === 0 && shopIdVal) {
          const shopCfg = await dbConn.prepare("SELECT * FROM shop_sources WHERE id = ? AND status = 'active' LIMIT 1").get(shopIdVal).catch(() => null);
          const prodCfg = shopCfg
            ? await resolveBestShopProductForShopTx(dbConn, shopCfg, amount, `${descVal} ${evidenceDocumentNumber || ''}`, normalizeText(values.productId)).catch(() => null)
            : null;
          if (prodCfg?.name && (!descVal || /^đơn bán hàng từ|^chứng từ bán hàng/i.test(descVal))) {
            descVal = prodCfg.name;
          }
          const rate = Number.isFinite(Number(prodCfg?.vatRate))
            ? Number(prodCfg.vatRate)
            : (Number.isFinite(Number(shopCfg?.default_vat_rate)) ? Number(shopCfg.default_vat_rate) : 0);
          if (rate > 0) {
            const netBase = Math.max(1, Math.round(amount / (1 + rate / 100)));
            resolvedVatRate = rate;
            resolvedVatAmount = Math.max(0, amount - netBase);
          }
        }
      }

      const docId = randomUUID();
      await dbConn.prepare(`
        INSERT INTO finance_documents (
          id, document_type, code, subtype, partner_name, description,
          amount, paid_amount, document_date, due_date, status, tax_code, vat_rate, vat_amount,
          shop_id, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)
      `).run(
        docId,
        isSale ? 'sale' : 'purchase',
        docCode,
        isSale ? 'Đơn đặt hàng' : 'Đơn mua hàng',
        partnerName,
        evidenceDocumentNumber ? `${descVal} (Chứng từ gốc: ${evidenceDocumentNumber})` : descVal,
        amount,
        amount,
        docDate,
        docDate,
        isSale ? 'Đã duyệt' : 'Đã nhận hàng',
        resolvedVatRate,
        resolvedVatAmount,
        shopIdVal,
        actorId,
        now,
        now,
      );
      if (srcType && srcId) {
        await insertDocLink(dbConn, {
          shopId: shopIdVal,
          direction: isSale ? 'in' : 'out',
          sourceType: 'finance_document',
          sourceId: docId,
          targetType: srcType,
          targetId: srcId,
          linkType: isSale ? 'sales_order_settlement' : 'purchase_order_settlement',
          allocatedAmount: amount,
          note: `Đối chiếu kèm bằng chứng (${docCode}${evidenceDocumentNumber ? ` - Gốc: ${evidenceDocumentNumber}` : ''})`,
          actorId,
          now,
        });
        if (isSale && companionType && companionId) {
          const hasComp = await dbConn.prepare(
            "SELECT id FROM document_links WHERE status = 'active' AND source_type = 'finance_document' AND target_type = ? AND target_id = ? LIMIT 1",
          ).get(companionType, companionId).catch(() => null);
          if (!hasComp) {
            await insertDocLink(dbConn, {
              shopId: shopIdVal,
              direction: 'in',
              sourceType: 'finance_document',
              sourceId: docId,
              targetType: companionType,
              targetId: companionId,
              linkType: 'sales_order_settlement',
              allocatedAmount: amount,
              note: `Tự động liên kết chứng từ đối ứng (${docCode})`,
              actorId,
              now,
            });
          }
        }
        if (!isSale && srcType === 'cash_transaction' && values.purpose) {
          const isB4Purpose = normalizeText(values.purpose) === 'no_invoice_b4_non_deductible' || normalizeText(values.purpose) === 'personal_non_deductible';
          if (isB4Purpose) {
            const termsPayload = {
              key: docId,
              documentCode: docCode,
              terms: {
                purchaseMode: 'domestic_non_stock',
                invoiceMode: 'without_invoice',
                citNonDeductible: true,
                taxAdjustmentTag: 'B4_NON_DEDUCTIBLE',
                nonCashVatEligible: false,
              },
            };
            await dbConn.prepare(`
              INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
              VALUES (?, 'finance_document_terms', ?, ?, ?, ?, ?)
              ON CONFLICT(scope, record_key, owner_id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at
            `).run(randomUUID(), docId, actorId, JSON.stringify(termsPayload), now, now);
            const cRow = await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
            if (cRow) {
              await syncCashReclassificationAndGl(dbConn, {
                cashRow: cRow,
                category: cRow.category || 'Chi mua thực tế không có hóa đơn (loại trừ TNDN B4)',
                nextDebit: normalizeText(values.purpose) === 'personal_non_deductible' ? '811' : '',
                clearShop: true,
                citNonDeductible: true,
                taxAdjustmentTag: 'B4_NON_DEDUCTIBLE',
                purchasePurpose: normalizeText(values.purpose),
                noteAppend: '[Không có HĐĐT / CCCD - Loại trừ thuế TNDN B4, không khấu trừ GTGT]',
                now,
              });
            }
          } else {
            await dbConn.prepare('UPDATE finance_cash_transactions SET purchase_purpose = ?, updated_at = ? WHERE id = ?')
              .run(normalizeText(values.purpose), now, srcId).catch(() => {});
          }
        }
      }
      createdCount += 1;
      lastCode = docCode;
    }
    affectedModules = ['alerts', 'sales', 'purchasing', 'cash', 'bank', 'einvoices', 'overviews'];
    resultMessage = linkedExistingCount > 0
      ? `Đã liên kết ${linkedExistingCount} phiếu chi với Hóa đơn GTGT đầu vào có sẵn.`
      : createdCount > 1
        ? `Đã đính kèm bằng chứng và lập ${createdCount} ${isSale ? 'Chứng từ bán hàng' : 'Đơn mua hàng'}${skippedDuplicateCount > 0 ? ` (bỏ qua ${skippedDuplicateCount} mục đã liên kết trước đó)` : ''}.`
        : createdCount === 1
          ? `Đã đính kèm bằng chứng và lập ${isSale ? 'Chứng từ bán hàng' : 'Đơn mua hàng'} ${lastCode}.`
          : `Các mục đã chọn đều đã được liên kết chứng từ trước đó (${skippedDuplicateCount} mục).`;
  } else if (dialogKind === 'create_cash_voucher') {
    const bankAlert = alertRow.alert_code === 'BANK_INFLOW_UNCLASSIFIED';
    const itemsToProcess = batchIds.length > 0 ? batchIds : [null];
    let createdCount = 0;
    let skippedDuplicateCount = 0;
    let lastSummary = '';
    const paymentMethodVal = normalizeText(values.paymentMethod) || 'Chuyển khoản';
    const isNonBankSettlement =
      paymentMethodVal === 'Đối soát nguồn thu / Phí dịch vụ'
      || paymentMethodVal === 'Ví trung gian / Phí sàn'
      || paymentMethodVal === 'Bù trừ công nợ';
    const isBank = paymentMethodVal !== 'Tiền mặt' && !isNonBankSettlement;
    const bankAccRows = isBank && !bankAlert
      ? await dbConn.prepare('SELECT id, bank_name, account_number, ledger_account_code, currency FROM finance_bank_accounts').all().catch(() => [])
      : [];
    const decryptedBanks = bankAccRows.map((ba) => {
      const rawAcc = String(ba.account_number || '').trim();
      const decNum = rawAcc.startsWith('ENC:')
        ? String(tryDecryptSecret(rawAcc, 'finance')?.value || '').trim()
        : rawAcc;
      return {
        id: ba.id,
        bankName: String(ba.bank_name || '').trim(),
        accountNumber: decNum,
        displayName: decNum ? `${ba.bank_name} (${decNum})` : String(ba.bank_name || 'Tiền gửi ngân hàng'),
        ledgerAccountCode: String(ba.ledger_account_code || '112').replace(/^TK\s*/i, '').trim() || '112',
        currency: String(ba.currency || 'VND').trim() || 'VND',
      };
    });
    const findMatchedBank = (bankAccountId, accountNumber) => {
      if (bankAccountId) {
        const hit = decryptedBanks.find((x) => x.id === bankAccountId);
        if (hit) return hit;
      }
      const normAcc = String(accountNumber || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (normAcc) {
        const hit = decryptedBanks.find((x) => x.accountNumber.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() === normAcc);
        if (hit) return hit;
      }
      return decryptedBanks.length === 1 ? decryptedBanks[0] : null;
    };
    const companyProfileRow = await dbConn.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'company_profile' LIMIT 1").get().catch(() => null);
    const accountingRegime = String(safeJsonParse(companyProfileRow?.setting_value, {}).accountingRegime || 'TT99');
    const actorRow = actorId
      ? await dbConn.prepare('SELECT name FROM users WHERE id = ? LIMIT 1').get(actorId).catch(() => null)
      : null;
    const actorName = String(actorRow?.name || 'Quản Trị Viên');

    for (const itemKey of itemsToProcess) {
      let srcType = normalizeText(values.sourceEntityType);
      let srcId = normalizeText(values.sourceEntityId);
      let txType = values.type === 'Chi' ? 'Chi' : 'Thu';
      let amount = Math.max(1, toVndInt(values.amount));
      let txDate = normalizeText(values.transactionDate) || todayIsoVn();
      let counterparty = normalizeText(values.counterparty) || DEFAULT_CONSUMER_BUYER_NAME;
      let shopIdVal = normalizeText(values.shopId);
      let descVal = normalizeText(values.description);
      let refCode = normalizeText(values.reference);

      if (itemKey && itemKey.includes(':')) {
        const sep = itemKey.indexOf(':');
        srcType = itemKey.slice(0, sep);
        srcId = itemKey.slice(sep + 1);
      } else if (bankAlert) {
        srcType ||= 'bank_transaction';
        srcId = itemKey || srcId || alertRow.entity_id;
      }
      if (bankAlert || srcType === 'bank_transaction') {
        if (!bankAlert || srcType !== 'bank_transaction' || !isBank || !srcId) {
          throw createLinkError(422, 'Cần chọn đúng giao dịch tiền vào và phương thức chuyển khoản.');
        }
        const bank = await dbConn.prepare(`
          SELECT b.* FROM tax_hub_bank_transactions b
          WHERE b.id = ? AND b.transfer_type = 'in' AND COALESCE(b.matched_event_id, '') = ''
            AND COALESCE(b.company_id, '') = ? AND EXISTS (
              SELECT 1 FROM contextual_alerts a WHERE a.entity_id = b.id AND a.entity_type = 'bank_transaction'
              AND a.alert_code = 'BANK_INFLOW_UNCLASSIFIED' AND a.status = 'open'
            )
        `).get(srcId, alertRow.company_id || '');
        if (!bank) throw createLinkError(409, 'Giao dịch không còn chờ ghi thu hoặc thuộc đơn vị khác.');
        const preferredBankAccountId = normalizeText(values.bankAccountId);
        const posted = await postBankTransactionToCashLedger(bank, actorId, {
          actorName, preferredBankAccountId, autoCreateDraftEInvoice: false,
          itemOverride: {
            status: 'Đã hoàn thành',
            recipientOrPayer: sanitizeIntermediaryBuyerForPrefill(counterparty),
            ...(shopIdVal ? { shopId: shopIdVal } : {}),
          },
        });
        if (!posted.ok) throw createLinkError(422, posted.errors?.join(' ') || 'Không thể ghi thu từ giao dịch này.');
        if (posted.skipped) skippedDuplicateCount += 1;
        else {
          createdCount += 1;
          lastSummary = `phiếu Thu ${posted.code} (${posted.amount.toLocaleString('vi-VN')} đ)`;
        }
        continue;
      }
      if (itemKey && itemKey.includes(':')) {
        if (srcType === 'tax_hub_einvoice') {
          const e = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
          if (!e) continue;
          const buyer = safeJsonParse(e.buyer_json, {});
          txType = 'Thu';
          txDate = String(e.issued_date || todayIsoVn()).slice(0, 10);
          amount = Math.max(1, toVndInt(e.total_amount));
          counterparty = sanitizeIntermediaryBuyerForPrefill(buyer.name || DEFAULT_CONSUMER_BUYER_NAME);
          shopIdVal = e.shop_id || shopIdVal;
          descVal = `Thu tiền hóa đơn ${e.invoice_number || e.reference_code}`;
          refCode = normalizeText(e.invoice_number || e.reference_code || '');
        } else if (srcType === 'finance_document') {
          const d = await dbConn.prepare('SELECT * FROM finance_documents WHERE id = ? LIMIT 1').get(srcId).catch(() => null);
          if (!d) continue;
          txType = d.document_type === 'purchase' ? 'Chi' : 'Thu';
          amount = Math.max(1, toVndInt(d.amount) - toVndInt(d.paid_amount));
          counterparty = txType === 'Thu'
            ? sanitizeIntermediaryBuyerForPrefill(d.partner_name || DEFAULT_CONSUMER_BUYER_NAME)
            : normalizeText(d.partner_name || 'Đối tác');
          shopIdVal = d.shop_id || shopIdVal;
          descVal = `${txType === 'Chi' ? 'Chi thanh toán' : 'Thu công nợ'} chứng từ ${d.code}`;
          refCode = normalizeText(d.code || '');
        }
      }
      await requireOpenCashPeriod({ company_id: alertRow.company_id, transaction_date: txDate }, actor);
      if (txType === 'Chi') {
        shopIdVal = '';
      }
      if (txType === 'Thu' && detectPaymentIntermediaryBuyer(counterparty).isIntermediary) {
        throw createLinkError(422, `Cảnh báo đỏ: Không ghi tên ví điện tử hoặc đơn vị trung gian thanh toán ("${counterparty}") làm đối tượng nộp tiền trên Phiếu thu. Hãy đổi thành "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc tên khách hàng thực tế.`);
      }

      const matchedBank = isBank ? findMatchedBank(normalizeText(values.bankAccountId), '') : null;
      const cashAccountCode = isBank
        ? (matchedBank?.ledgerAccountCode || (accountingRegime === 'TT132' ? '1112' : '112'))
        : isNonBankSettlement
          ? '1388'
          : '111';
      const partnerAccountCode = txType === 'Thu' ? '131' : '331';
      const debitAccount = txType === 'Thu' ? cashAccountCode : partnerAccountCode;
      const creditAccount = txType === 'Thu' ? partnerAccountCode : cashAccountCode;
      const categoryLabel = txType === 'Thu' ? 'Thu tiền bán hàng' : 'Chi thanh toán';
      const accountDisplayName = isBank
        ? (matchedBank?.displayName || 'Tiền gửi ngân hàng')
        : isNonBankSettlement
          ? paymentMethodVal
          : 'Tiền mặt tại quỹ';
      const sourceAccountId = isBank ? (matchedBank?.id || null) : null;
      const resolvedSourceDoc = isNonBankSettlement
        ? (paymentMethodVal === 'Bù trừ công nợ' ? 'non-bank-settlement:debt_offset' : 'non-bank-settlement:platform_or_intermediary')
        : '';
      const journalLines = [{
        description: descVal || `${categoryLabel} - ${counterparty}`,
        debitAccount,
        creditAccount,
        amount,
        business: categoryLabel,
      }];

      const txId = randomUUID();
      const txCode = `${txType === 'Thu' ? (isBank ? 'PTNH' : 'PT') : (isBank ? 'PCNH' : 'PC')}-${txDate.replace(/-/g, '')}-${shortToken()}`;
      await dbConn.prepare(`
        INSERT INTO finance_cash_transactions (
          id, code, transaction_type, source, category, amount, transaction_date,
          counterparty, account_name, status, note, journal_lines_json, voucher_date, currency,
          reference, source_document, source_account_id, shop_id, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Đã hoàn thành', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        txId,
        txCode,
        txType,
        isBank ? 'bank' : 'petty',
        categoryLabel,
        amount,
        txDate,
        counterparty,
        accountDisplayName,
        descVal,
        JSON.stringify(journalLines),
        txDate,
        matchedBank?.currency || 'VND',
        refCode,
        resolvedSourceDoc,
        sourceAccountId,
        shopIdVal,
        actorId,
        now,
        now,
      );

      // Ghi nhận bút toán vào Sổ Cái (finance_general_ledger) đồng bộ 100% với phiếu thu chi đã hoàn thành
      const sourceReference = `cash-voucher:${txId}`;
      const ledgerKey = `${sourceReference}:1`;
      const glEntry = {
        key: ledgerKey,
        voucherCode: txCode,
        entryDate: txDate,
        description: descVal || `${categoryLabel} - ${counterparty}`,
        business: categoryLabel,
        debitAccount,
        creditAccount,
        amount,
        author: actorName,
        authorId: actorId,
        status: 'Đã ghi sổ cái',
        sourceModule: 'cash_voucher',
        sourceReference,
        accountingRegime,
        createdAt: now,
      };
      await dbConn.prepare(`
        INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
        VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)
      `).run(randomUUID(), ledgerKey, actorId, JSON.stringify(glEntry), now, now);

      if (srcType && srcId) {
        await insertDocLink(dbConn, {
          shopId: shopIdVal,
          direction: txType === 'Thu' ? 'in' : 'out',
          sourceType: 'cash_transaction',
          sourceId: txId,
          targetType: srcType,
          targetId: srcId,
          linkType: 'payment_settlement',
          allocatedAmount: amount,
          note: `Tạo từ xử lý cảnh báo (${txCode})`,
          actorId,
          now,
        });
        if (srcType === 'tax_hub_einvoice') {
          await dbConn.prepare(
            "UPDATE tax_hub_einvoices SET cash_transaction_id = ?, updated_at = ? WHERE id = ? AND (cash_transaction_id IS NULL OR cash_transaction_id = '')",
          ).run(txId, now, srcId);
        } else if (srcType === 'finance_document') {
          await dbConn.prepare('UPDATE finance_documents SET paid_amount = COALESCE(paid_amount, 0) + ?, updated_at = ? WHERE id = ?')
            .run(amount, now, srcId);
        }
      }
      createdCount += 1;
      lastSummary = `phiếu ${txType} ${txCode} (${amount.toLocaleString('vi-VN')} đ)`;
    }
    affectedModules = ['alerts', 'cash', 'bank', 'einvoices', 'receivables', 'payables', 'overviews', 'general_ledger'];
    resultMessage = createdCount > 1
      ? `Đã lập hàng loạt ${createdCount} phiếu thu chi và ghi Sổ Cái${skippedDuplicateCount > 0 ? ` (bỏ qua ${skippedDuplicateCount} giao dịch đã ghi trước đó)` : ''}.`
      : createdCount === 1
        ? `Đã lập ${lastSummary}, ghi Sổ Cái và đối chiếu chứng từ.`
        : `Các giao dịch đã chọn đều đã có phiếu thu chi trước đó (${skippedDuplicateCount} mục).`;
  } else if (dialogKind === 'fix_einvoice_draft_item') {
    const itemName = normalizeText(values.itemName);
    if (!itemName) throw createLinkError(422, 'Vui lòng nhập Tên hàng hóa, dịch vụ.');
    const vatRate = Number.isFinite(Number(values.vatRate)) ? Number(values.vatRate) : 10;
    const itemCode = normalizeText(values.itemCode) || 'DV1';
    const unit = normalizeText(values.unit) || 'Lần';
    const targetIds = batchIds.length > 0 ? batchIds : [normalizeText(values.entityId || alertRow.entity_id)].filter(Boolean);
    let updatedCount = 0;
    for (const eid of targetIds) {
      const target = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(eid);
      if (target && ['draft', 'failed'].includes(target.status)) {
        const total = toVndInt(target.total_amount);
        const sub = vatRate > 0 ? Math.round(total / (1 + vatRate / 100)) : total;
        const vatAmt = total - sub;
        const nextItems = [{
          line_number: 1,
          line_type: 1,
          item_code: itemCode,
          item_name: itemName,
          name: itemName,
          unit,
          quantity: 1,
          unit_price: sub,
          amount: sub,
          tax_rate: vatRate,
          tax_amount: vatAmt,
          total_amount: total,
        }];
        await dbConn.prepare('UPDATE tax_hub_einvoices SET items_json = ?, subtotal_amount = ?, vat_rate = ?, vat_amount = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(nextItems), sub, vatRate, vatAmt, now, target.id);
        updatedCount += 1;
      }
    }
    affectedModules = ['alerts', 'einvoices', 'overviews'];
    resultMessage = `Đã cập nhật tên hàng hóa thành "${itemName}" (VAT ${vatRate}%) cho ${updatedCount || 1} bản nháp.`;
  } else if (dialogKind === 'create_gl_adjustment') {
    const debit = normalizeText(values.debitAccount);
    const credit = normalizeText(values.creditAccount);
    const amount = Math.max(1, toVndInt(values.amount));
    if (!debit || !credit || debit === credit) throw createLinkError(422, 'Tài khoản Nợ và Có phải khác nhau.');
    await insertCollectionRec(dbConn, {
      scope: 'finance_general_ledger',
      ownerId: actorId,
      now,
      payload: {
        voucherCode: normalizeText(values.voucherCode),
        entryDate: normalizeText(values.entryDate) || todayIsoVn(),
        debitAccount: debit,
        creditAccount: credit,
        amount,
        description: normalizeText(values.description),
        status: 'Đã ghi sổ',
      },
    });
    affectedModules = ['alerts', 'ledger', 'cash', 'overviews'];
    resultMessage = `Đã ghi sổ bút toán điều chỉnh Nợ ${debit} / Có ${credit} (${amount.toLocaleString('vi-VN')} đ).`;
  } else if (dialogKind === 'update_employee_dept') {
    const targetUserIds = batchIds.length > 0 ? batchIds : (normalizeText(values.userId) ? [normalizeText(values.userId)] : []);
    const dept = normalizeText(values.department);
    if (targetUserIds.length === 0 || !dept) throw createLinkError(422, 'Cần chọn nhân sự và phòng ban.');
    for (const uid of targetUserIds) {
      const existing = await dbConn.prepare('SELECT user_id FROM employee_profiles WHERE user_id = ? LIMIT 1').get(uid);
      if (existing) {
        await dbConn.prepare("UPDATE employee_profiles SET department = ?, position = COALESCE(NULLIF(?, ''), position), updated_at = ? WHERE user_id = ?")
          .run(dept, normalizeText(values.position), now, uid);
      } else {
        await dbConn.prepare('INSERT INTO employee_profiles (user_id, department, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
          .run(uid, dept, normalizeText(values.position) || 'Nhân viên', now, now);
      }
    }
    affectedModules = ['alerts', 'hr', 'payroll', 'overviews'];
    resultMessage = `Đã gắn phòng ban "${dept}" cho ${targetUserIds.length} nhân sự.`;
  } else if (dialogKind === 'create_or_update_contract') {
    const actionMode = normalizeText(values.actionMode || 'create_labor_contract');
    if (values.mode !== 'update' && ['mark_shareholder', 'mark_collaborator', 'mark_resigned'].includes(actionMode)) {
      const targetUIds = batchIds.length > 0 ? batchIds : (normalizeText(values.userId) ? [normalizeText(values.userId)] : []);
      if (targetUIds.length === 0) throw createLinkError(422, 'Cần chọn nhân sự cần cập nhật.');
      const nextStatus = actionMode === 'mark_shareholder'
        ? 'Cổ đông / Thành viên góp vốn'
        : actionMode === 'mark_collaborator'
          ? 'Cộng tác viên (không thuộc diện HĐLĐ)'
          : 'Đã nghỉ việc';
      for (const uid of targetUIds) {
        const ep = await dbConn.prepare('SELECT user_id FROM employee_profiles WHERE user_id = ? LIMIT 1').get(uid);
        if (ep?.user_id) {
          await dbConn.prepare('UPDATE employee_profiles SET employment_status = ?, updated_at = ? WHERE user_id = ?').run(nextStatus, now, uid);
        } else {
          await dbConn.prepare('INSERT INTO employee_profiles (user_id, employment_status, created_at, updated_at) VALUES (?, ?, ?, ?)')
            .run(uid, nextStatus, now, now);
        }
        if (actionMode === 'mark_resigned') {
          await dbConn.prepare('UPDATE users SET is_active = 0, updated_at = ? WHERE id = ?').run(now, uid);
        }
      }
      affectedModules = ['alerts', 'hr', 'contracts', 'overviews'];
      resultMessage = `Đã cập nhật trạng thái "${nextStatus}" cho ${targetUIds.length} hồ sơ.`;
    } else if (values.mode === 'update') {
      const targetCIds = batchIds.length > 0 ? batchIds : (normalizeText(values.contractId) ? [normalizeText(values.contractId)] : []);
      if (targetCIds.length === 0) throw createLinkError(422, 'Cần chọn hợp đồng cần cập nhật.');
      for (const cid of targetCIds) {
        if (targetCIds.length === 1) {
          await dbConn.prepare('UPDATE contracts SET name = COALESCE(NULLIF(?, \'\'), name), department = COALESCE(NULLIF(?, \'\'), department), start_date = COALESCE(NULLIF(?, \'\'), start_date), end_date = ?, salary = ?, status = ?, updated_at = ? WHERE id = ?')
            .run(
              normalizeText(values.name),
              normalizeText(values.department),
              normalizeText(values.startDate),
              normalizeText(values.endDate),
              String(toVndInt(values.salary)),
              normalizeText(values.status) || 'Còn hiệu lực',
              now,
              cid,
            );
        } else {
          const curC = await dbConn.prepare('SELECT * FROM contracts WHERE id = ? LIMIT 1').get(cid).catch(() => null);
          if (!curC) continue;
          const nextStart = normalizeText(values.startDate) || curC.start_date || todayIsoVn();
          const nextEnd = normalizeText(values.endDate) || addDaysIso(nextStart, 365);
          const nextSal = toVndInt(values.salary) > 0 ? String(toVndInt(values.salary)) : String(curC.salary || 0);
          await dbConn.prepare('UPDATE contracts SET start_date = ?, end_date = ?, salary = ?, status = ?, updated_at = ? WHERE id = ?')
            .run(nextStart, nextEnd, nextSal, normalizeText(values.status) || 'Còn hiệu lực', now, cid);
        }
      }
      resultMessage = targetCIds.length > 1 ? `Đã cập nhật hàng loạt ${targetCIds.length} hợp đồng.` : `Đã cập nhật hợp đồng ${values.code || ''}.`;
    } else {
      const targetUIds = batchIds.length > 1 ? batchIds : [null];
      let createdCount = 0;
      for (const uid of targetUIds) {
        let empName = normalizeText(values.employeeName);
        let empCode = normalizeText(values.employeeCode);
        let empDept = normalizeText(values.department);
        let empPos = normalizeText(values.position) || 'Nhân viên';
        let empUserId = normalizeText(values.userId) || (batchIds.length === 1 ? normalizeText(batchIds[0]) : '') || actorId;
        let cCode = targetUIds.length === 1 && normalizeText(values.code) ? normalizeText(values.code) : `HDLD-${todayIsoVn().slice(0, 4)}-${shortToken()}`;
        if (uid) {
          const u = await dbConn.prepare('SELECT id, name, email, employee_code FROM users WHERE id = ? LIMIT 1').get(uid).catch(() => null);
          if (!u) continue;
          const ep = await dbConn.prepare('SELECT * FROM employee_profiles WHERE user_id = ? LIMIT 1').get(uid).catch(() => null);
          empName = u.name || u.email;
          empCode = u.employee_code || '';
          empDept = ep?.department || empDept;
          empPos = ep?.position || empPos;
          empUserId = u.id;
          cCode = `HDLD-${todayIsoVn().slice(0, 4)}-${String(u.employee_code || shortToken()).replace(/[^A-Z0-9]/gi, '').toUpperCase()}`;
        }
        const cId = randomUUID();
        await dbConn.prepare(`
          INSERT INTO contracts (
            id, code, name, contract_category, party_b_type, party_b_name, employee_code, employee_name,
            employee_user_id, contract_type, position, department, start_date, end_date, salary, status, created_at, updated_at
          ) VALUES (?, ?, ?, 'labor', 'employee', ?, ?, ?, ?, 'Hợp đồng lao động', ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          cId,
          cCode,
          normalizeText(values.name) || 'Hợp đồng lao động xác định thời hạn',
          empName,
          empCode,
          empName,
          empUserId,
          empPos,
          empDept,
          normalizeText(values.startDate) || todayIsoVn(),
          normalizeText(values.endDate),
          String(toVndInt(values.salary)),
          normalizeText(values.status) || 'Còn hiệu lực',
          now,
          now,
        );
        createdCount += 1;
      }
      resultMessage = createdCount > 1 ? `Đã tạo hàng loạt ${createdCount} hợp đồng lao động.` : `Đã tạo hợp đồng ${values.code || ''} cho ${values.employeeName || ''}.`;
    }
    affectedModules = ['alerts', 'hr', 'contracts', 'overviews'];
  } else if (dialogKind === 'enroll_insurance') {
    const targetEmpIds = batchIds.length > 0 ? batchIds : (normalizeText(values.employeeId) ? [normalizeText(values.employeeId)] : []);
    let enrolledCount = 0;
    for (const eid of targetEmpIds) {
      let empName = normalizeText(values.employeeName);
      let empCode = normalizeText(values.employeeCode);
      let salBase = toVndInt(values.salaryBase);
      if (targetEmpIds.length > 1 || !empName) {
        const u = await dbConn.prepare('SELECT id, name, email, employee_code FROM users WHERE id = ? LIMIT 1').get(eid).catch(() => null);
        const ep = u ? await dbConn.prepare('SELECT salary_base FROM employee_profiles WHERE user_id = ? LIMIT 1').get(u.id).catch(() => null) : null;
        if (u) {
          empName = u.name || u.email;
          empCode = u.employee_code || '';
          if (salBase <= 0) salBase = Math.max(5000000, Number(ep?.salary_base || 0));
        }
      }
      await insertCollectionRec(dbConn, {
        scope: 'hr_insurance',
        ownerId: actorId,
        now,
        payload: {
          userId: eid,
          employeeId: eid,
          employeeCode: empCode,
          employeeName: empName,
          startMonth: normalizeText(values.startMonth) || todayIsoVn().slice(0, 7),
          salaryBase: Math.max(0, salBase),
          status: normalizeText(values.status) || 'Đang tham gia',
        },
      });
      enrolledCount += 1;
    }
    affectedModules = ['alerts', 'insurance', 'hr', 'payroll', 'overviews'];
    resultMessage = enrolledCount > 1
      ? `Đã đăng ký tham gia BHXH hàng loạt cho ${enrolledCount} nhân sự.`
      : `Đã đăng ký tham gia BHXH cho ${values.employeeName || 'nhân sự'}.`;
  } else if (dialogKind === 'update_crm_partner') {
    const pid = normalizeText(values.partnerId);
    const taxCode = normalizeText(values.taxCode);
    if (!pid || !taxCode) throw createLinkError(422, 'Cần chọn đối tác và nhập Mã số thuế.');
    await dbConn.prepare('UPDATE crm_contacts SET name = ?, tax_code = ?, phone = ?, email = ?, address = ?, updated_at = ? WHERE id = ?')
      .run(normalizeText(values.name), taxCode, normalizeText(values.phone), normalizeText(values.email), normalizeText(values.address), now, pid);
    affectedModules = ['alerts', 'crm', 'einvoices', 'overviews'];
    resultMessage = `Đã cập nhật mã số thuế ${taxCode} cho đối tác ${values.name || ''}.`;
  } else if (dialogKind === 'update_task_or_milestone') {
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.id) ? [normalizeText(values.id)] : []);
    for (const tid of targetIds) {
      if (values.kind === 'milestone') {
        const row = await dbConn.prepare("SELECT scope, payload_json FROM collection_records WHERE record_key = ? AND scope IN ('plan_milestones', 'plan_items') LIMIT 1").get(tid);
        if (row) {
          const p = safeJsonParse(row.payload_json, {});
          if (targetIds.length === 1 && normalizeText(values.title)) p.title = normalizeText(values.title);
          p.dueDate = normalizeText(values.dueDate);
          p.targetDate = normalizeText(values.dueDate);
          p.status = normalizeText(values.status);
          await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
            .run(JSON.stringify(p), now, row.scope, tid);
        }
      } else {
        if (targetIds.length === 1) {
          await dbConn.prepare('UPDATE tasks SET title = ?, due_date = ?, status = ?, updated_at = ? WHERE id = ?')
            .run(normalizeText(values.title), normalizeText(values.dueDate), normalizeText(values.status), now, tid);
        } else {
          await dbConn.prepare('UPDATE tasks SET due_date = ?, status = ?, updated_at = ? WHERE id = ?')
            .run(normalizeText(values.dueDate), normalizeText(values.status), now, tid);
        }
      }
    }
    affectedModules = ['alerts', 'tasks', 'plans', 'overviews'];
    resultMessage = `Đã cập nhật tiến độ và thời hạn cho ${targetIds.length || 1} mục.`;
  } else if (dialogKind === 'approve_pending_item') {
    const decision = normalizeText(values.decision) || 'Đã duyệt';
    const targetIds = batchIds.length > 0 ? batchIds : (values.kind === 'proposal' && values.id ? [values.id] : (values.scope && values.id ? [`${values.scope}:${values.id}`] : []));
    for (const key of targetIds) {
      if (values.kind === 'proposal' && !key.includes(':')) {
        await dbConn.prepare('UPDATE employee_proposals SET status = ?, reviewer_id = ?, review_note = ?, reviewed_at = ?, updated_at = ? WHERE id = ?')
          .run(decision, actorId, normalizeText(values.note), now, now, key);
      } else {
        const sep = key.indexOf(':');
        const sc = sep > 0 ? key.slice(0, sep) : values.scope;
        const rk = sep > 0 ? key.slice(sep + 1) : key;
        if (!sc || !rk) continue;
        const row = await dbConn.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1').get(sc, rk);
        if (row) {
          const p = safeJsonParse(row.payload_json, {});
          p.status = decision;
          p.reviewNote = normalizeText(values.note);
          await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
            .run(JSON.stringify(p), now, sc, rk);
        }
      }
    }
    affectedModules = ['alerts', 'proposals', 'attendance', 'workflows', 'overviews'];
    resultMessage = `Đã cập nhật quyết định "${decision}" cho ${targetIds.length || 1} hồ sơ.`;
  } else if (dialogKind === 'create_asset_depreciation' || dialogKind === 'create_asset_repair') {
    const scope = dialogKind === 'create_asset_depreciation' ? 'asset_depreciations' : 'asset_maintenances';
    await insertCollectionRec(dbConn, {
      scope,
      ownerId: actorId,
      now,
      payload: {
        assetKey: normalizeText(values.assetKey),
        assetCode: normalizeText(values.assetCode),
        assetName: normalizeText(values.assetName),
        period: normalizeText(values.period) || todayIsoVn().slice(0, 7),
        date: normalizeText(values.date) || todayIsoVn(),
        amount: toVndInt(values.amount),
        note: normalizeText(values.note),
        status: 'Hoàn thành',
      },
    });
    affectedModules = ['alerts', 'assets', 'ledger', 'overviews'];
    resultMessage = dialogKind === 'create_asset_depreciation' ? 'Đã ghi nhận trích khấu hao tài sản.' : 'Đã lập phiếu sửa chữa tài sản.';
  } else if (dialogKind === 'update_finance_collection') {
    const scope = normalizeText(values.scope);
    const key = normalizeText(values.recordKey);
    if (scope && key) {
      const row = await dbConn.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1').get(scope, key);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        const amt = toVndInt(values.amount);
        if (scope === 'finance_budgets') {
          p.plannedAmount = amt;
          p.amount = amt;
        } else if (scope === 'finance_advances') {
          p.settledAmount = toVndInt(p.settledAmount) + amt;
          p.remainingAmount = Math.max(0, toVndInt(p.amount) - p.settledAmount);
          if (p.remainingAmount === 0) p.status = 'Đã hoàn ứng';
        } else if (scope === 'finance_loans') {
          p.paidPrincipal = toVndInt(p.paidPrincipal) + amt;
          p.remainingAmount = Math.max(0, toVndInt(p.principal || p.amount) - p.paidPrincipal);
          if (p.remainingAmount === 0) p.status = 'Đã tất toán';
        }
        p.lastActionNote = normalizeText(values.note);
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
          .run(JSON.stringify(p), now, scope, key);
      }
    }
    affectedModules = ['alerts', 'loans', 'advances', 'prepaid', 'budget', 'overviews'];
    resultMessage = 'Đã cập nhật xử lý nghiệp vụ thành công.';
  } else if (dialogKind === 'update_bank_account') {
    const bid = normalizeText(values.bankAccountId);
    if (!bid) throw createLinkError(422, 'Thiếu tài khoản ngân hàng.');
    await dbConn.prepare('UPDATE finance_bank_accounts SET bank_name = ?, account_holder = ?, ledger_account_code = ?, updated_at = ? WHERE id = ?')
      .run(normalizeText(values.bankName), normalizeText(values.accountHolder), normalizeText(values.ledgerAccountCode) || '1121', now, bid);
    affectedModules = ['alerts', 'bank', 'overviews'];
    resultMessage = 'Đã cập nhật đầy đủ thông tin tài khoản ngân hàng.';
  } else if (dialogKind === 'resolve_ticket') {
    if (values.scope && values.recordKey) {
      const row = await dbConn.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1').get(values.scope, values.recordKey);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.status = normalizeText(values.status) || 'Đã xử lý';
        p.assignee = p.assignee || actor?.name || 'Quản trị viên';
        p.resolutionNote = normalizeText(values.note);
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
          .run(JSON.stringify(p), now, values.scope, values.recordKey);
      }
    }
    affectedModules = ['alerts', 'tickets', 'overviews'];
    resultMessage = 'Đã cập nhật ticket hỗ trợ.';
  } else if (dialogKind === 'create_backup_record') {
    await insertCollectionRec(dbConn, {
      scope: 'admin_backups',
      ownerId: actorId,
      now,
      payload: {
        name: normalizeText(values.name) || `Sao lưu ${todayIsoVn()}`,
        note: normalizeText(values.note),
        createdAt: now,
        status: 'Thành công',
        createdBy: actor?.name || actorId,
      },
    });
    affectedModules = ['alerts', 'system', 'overviews'];
    resultMessage = 'Đã ghi nhận bản sao lưu dữ liệu hệ thống.';
  } else if (dialogKind === 'update_company_profile') {
    const kv = await dbConn.prepare("SELECT setting_value AS value_json FROM system_settings WHERE setting_key = 'company_profile' LIMIT 1").get().catch(() => null);
    const cur = kv ? safeJsonParse(kv.value_json, {}) : {};
    const nextCompanyName = normalizeText(values.companyName) || cur.companyName || cur.name || '';
    const nextTaxCode = normalizeText(values.taxCode);
    const nextLegalForm = normalizeText(values.legalForm) || cur.legalForm || '';
    const nextCompanySize = normalizeText(values.companySize) || cur.companySize || '';
    const nextIndustry = normalizeText(values.industry) || cur.industry || '';
    const nextRegime = normalizeText(values.accountingRegime) || cur.accountingRegime || 'TT99';
    const nextEffective = normalizeText(values.accountingEffectiveDate) || cur.accountingEffectiveDate || todayIsoVn();
    const rawVatVal = normalizeText(values.vatMethod) || cur.vatMethod || 'deduction';
    const nextVatMethod = rawVatVal === 'Khấu trừ' || rawVatVal === 'Khấu trừ GTGT' ? 'deduction'
      : rawVatVal === 'Trực tiếp trên doanh thu' ? 'direct_revenue'
        : rawVatVal === 'Trực tiếp trên giá trị gia tăng' || rawVatVal === 'Trực tiếp trên GTGT' ? 'direct_added_value'
          : rawVatVal;
    const rawCitVal = normalizeText(values.citMethod) || normalizeText(cur.citMethod) || 'taxable_income';
    const nextCitMethod = rawCitVal === 'Theo thu nhập tính thuế' || rawCitVal === 'Thu nhập tính thuế' ? 'taxable_income'
      : rawCitVal === 'Theo tỷ lệ phần trăm trên doanh thu' || rawCitVal === 'Tỷ lệ phần trăm trên doanh thu' || rawCitVal === 'Tỷ lệ % trên doanh thu' ? 'revenue_percentage'
        : rawCitVal === 'Khác' ? 'other'
          : rawCitVal;
    const nextMonth = Number(values.fiscalYearStartMonth || cur.fiscalYearStartMonth || 1);
    const nextDay = Number(values.fiscalYearStartDay || cur.fiscalYearStartDay || 1);
    const next = {
      ...cur,
      companyName: nextCompanyName,
      name: nextCompanyName,
      taxCode: nextTaxCode,
      legalForm: nextLegalForm,
      companySize: nextCompanySize,
      industry: nextIndustry,
      accountingRegime: nextRegime,
      accountingEffectiveDate: nextEffective,
      fiscalYearStartMonth: Number.isInteger(nextMonth) && nextMonth >= 1 && nextMonth <= 12 ? nextMonth : 1,
      fiscalYearStartDay: Number.isInteger(nextDay) && nextDay >= 1 && nextDay <= 31 ? nextDay : 1,
      vatMethod: nextVatMethod,
      citMethod: nextCitMethod,
      address: normalizeText(values.address) || cur.address || '',
      representative: normalizeText(values.representative) || cur.representative || '',
      updatedAt: now,
    };
    const existingSet = await dbConn.prepare("SELECT setting_key FROM system_settings WHERE setting_key = 'company_profile' LIMIT 1").get().catch(() => null);
    if (existingSet) {
      await dbConn.prepare("UPDATE system_settings SET setting_value = ?, updated_at = ? WHERE setting_key = 'company_profile'")
        .run(JSON.stringify(next), now);
    } else {
      await dbConn.prepare('INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)')
        .run('company_profile', JSON.stringify(next), now);
    }
    affectedModules = ['alerts', 'system', 'einvoices', 'overviews'];
    resultMessage = 'Đã hoàn tất Hồ sơ kế toán và Pháp nhân doanh nghiệp.';
  } else if (dialogKind === 'approve_payroll_sheet') {
    if (values.scope && values.recordKey) {
      const row = await dbConn.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1').get(values.scope, values.recordKey);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.status = normalizeText(values.status) || 'Đã chốt';
        p.approvedNote = normalizeText(values.note);
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
          .run(JSON.stringify(p), now, values.scope, values.recordKey);
      }
    }
    affectedModules = ['alerts', 'payroll', 'overviews'];
    resultMessage = 'Đã chốt bảng lương thành công.';
  } else if (dialogKind === 'create_inventory_receipt') {
    const qty = Math.max(1, Number(values.addQuantity || 1));
    if (values.recordKey) {
      const row = await dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_inventory' AND record_key = ? LIMIT 1").get(values.recordKey);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.quantity = Number(p.quantity ?? p.stock ?? p.onHand ?? 0) + qty;
        p.stock = p.quantity;
        p.onHand = p.quantity;
        await dbConn.prepare("UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = 'finance_inventory' AND record_key = ?")
          .run(JSON.stringify(p), now, values.recordKey);
      }
    }
    await insertCollectionRec(dbConn, {
      scope: 'finance_inventory_transactions',
      ownerId: actorId,
      now,
      payload: {
        type: 'Nhập kho',
        itemKey: normalizeText(values.recordKey),
        itemName: normalizeText(values.itemName),
        quantity: qty,
        unitPrice: toVndInt(values.unitPrice),
        date: normalizeText(values.date) || todayIsoVn(),
        note: normalizeText(values.note),
        status: 'Hoàn thành',
      },
    });
    affectedModules = ['alerts', 'inventory', 'overviews'];
    resultMessage = `Đã nhập bổ sung ${qty} cho mặt hàng ${values.itemName || ''}.`;
  } else if (dialogKind === 'create_org_unit') {
    const unitName = normalizeText(values.name);
    if (!unitName) throw createLinkError(422, 'Tên đơn vị là bắt buộc.');
    await insertCollectionRec(dbConn, {
      scope: 'business_org_units',
      ownerId: actorId,
      now,
      payload: {
        code: normalizeText(values.code).toUpperCase() || `PB-${shortToken()}`,
        name: unitName,
        type: normalizeText(values.type) || 'Phòng ban',
        note: normalizeText(values.note),
        status: 'Đang hoạt động',
      },
    });
    affectedModules = ['alerts', 'hr', 'shops', 'overviews'];
    resultMessage = `Đã tạo đơn vị "${unitName}".`;
  } else if (dialogKind === 'record_tax_payment') {
    if (values.recordKey) {
      const row = await dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_tax' AND record_key = ? LIMIT 1").get(values.recordKey);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.status = 'Đã nộp';
        p.paidDate = normalizeText(values.paidDate) || todayIsoVn();
        p.referenceCode = normalizeText(values.referenceCode);
        await dbConn.prepare("UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = 'finance_tax' AND record_key = ?")
          .run(JSON.stringify(p), now, values.recordKey);
      }
    }
    affectedModules = ['alerts', 'tax', 'ledger', 'overviews'];
    resultMessage = 'Đã ghi nhận nộp thuế thành công.';
  } else if (dialogKind === 'update_inactive_user') {
    const targetUIds = batchIds.length > 0 ? batchIds : (normalizeText(values.userId) ? [normalizeText(values.userId)] : []);
    if (targetUIds.length === 0) throw createLinkError(422, 'Thiếu nhân sự cần cập nhật.');
    for (const uid of targetUIds) {
      if (values.action === 'resigned') {
        const ex = await dbConn.prepare('SELECT user_id FROM employee_profiles WHERE user_id = ? LIMIT 1').get(uid);
        if (ex) {
          await dbConn.prepare("UPDATE employee_profiles SET employment_status = 'Đã nghỉ việc', updated_at = ? WHERE user_id = ?").run(now, uid);
        } else {
          await dbConn.prepare("INSERT INTO employee_profiles (user_id, employment_status, created_at, updated_at) VALUES (?, 'Đã nghỉ việc', ?, ?)").run(uid, now, now);
        }
      } else {
        await dbConn.prepare('UPDATE users SET is_active = 1, updated_at = ? WHERE id = ?').run(now, uid);
      }
    }
    resultMessage = values.action === 'resigned'
      ? `Đã cập nhật trạng thái Đã nghỉ việc cho ${targetUIds.length} nhân sự.`
      : `Đã kích hoạt tài khoản cho ${targetUIds.length} nhân sự.`;
    affectedModules = ['alerts', 'system', 'hr', 'overviews'];
  } else if (dialogKind === 'approve_cash_vouchers') {
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.cashId) ? [normalizeText(values.cashId)] : []);
    if (targetIds.length === 0) throw createLinkError(422, 'Vui lòng chọn ít nhất một phiếu thu chi.');
    const nextStatus = values.decision === 'Đã hủy' ? 'Đã hủy' : 'Đã hoàn thành';
    for (const cid of targetIds) {
      await dbConn.prepare('UPDATE finance_cash_transactions SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, cid);
    }
    affectedModules = ['alerts', 'cash', 'ledger', 'overviews'];
    resultMessage = `Đã chuyển ${targetIds.length} phiếu thu chi sang trạng thái "${nextStatus}".`;
  } else if (dialogKind === 'cancel_duplicate_vouchers') {
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.cashId) ? [normalizeText(values.cashId)] : []);
    if (targetIds.length === 0) throw createLinkError(422, 'Vui lòng chọn phiếu trùng cần hủy.');
    for (const cid of targetIds) {
      await dbConn.prepare("UPDATE finance_cash_transactions SET status = 'Đã hủy', note = COALESCE(note, '') || ' [Hủy trùng]', updated_at = ? WHERE id = ?")
        .run(now, cid);
    }
    affectedModules = ['alerts', 'cash', 'ledger', 'overviews'];
    resultMessage = `Đã hủy ${targetIds.length} phiếu thu chi nghi ngờ ghi trùng.`;
  } else if (dialogKind === 'fix_einvoice_vat_math') {
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.einvoiceId) ? [normalizeText(values.einvoiceId)] : []);
    if (!targetIds.length || !['0', '5', '8', '10'].includes(String(values.vatRate))) {
      throw createLinkError(422, 'Chọn bản nháp và thuế suất hợp lệ.');
    }
    const vatRate = Number(values.vatRate);
    let fixedCount = 0;
    for (const eid of targetIds.sort()) {
      const inv = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?' + (dbConn.pool ? ' FOR UPDATE' : '')).get(eid);
      if (!inv || !canRecalculateDraft(inv) || toVndInt(inv.total_amount) <= 0) {
        throw createLinkError(409, 'Chỉ tính lại trên bản nháp chưa cấp mã, có tổng tiền dương và tối đa một dòng hàng với số lượng một.');
      }
      const total = toVndInt(inv.total_amount);
      const { sub, vat, items } = calculateDraftAmounts(inv, total, vatRate);
      const updated = await dbConn.prepare(`UPDATE tax_hub_einvoices SET subtotal_amount = ?, vat_rate = ?, vat_amount = ?, items_json = ?, updated_at = ?
        WHERE id = ? AND status = 'draft' AND COALESCE(cqt_code, '') = ''`).run(sub, vatRate, vat, JSON.stringify(items), now, eid);
      if (!updated.changes) throw createLinkError(409, 'Hóa đơn đã thay đổi. Vui lòng kiểm tra lại.');
      fixedCount += 1;
    }
    affectedModules = ['alerts', 'einvoices', 'tax', 'overviews'];
    resultMessage = `Đã chuẩn hóa lại công thức tiền trước thuế và thuế GTGT cho ${fixedCount} hóa đơn.`;
  } else if (dialogKind === 'fix_einvoice_amount_mismatch') {
    const targetIds = batchIds.length ? [...new Set(batchIds.map(id => id.replace(/^tax_hub_einvoice:/, '')))]
      : [normalizeText(values.einvoiceId)].filter(Boolean);
    const actionMode = normalizeText(values.actionMode);
    const noteText = normalizeText(values.note || values.reasonNote);
    if (!targetIds.length || !['create_replacement_draft', 'sync_draft_amount', 'mark_verified_rounding'].includes(actionMode)) {
      throw createLinkError(422, 'Chọn hóa đơn và cách xử lý hợp lệ.');
    }
    if (actionMode === 'mark_verified_rounding' && !noteText) throw createLinkError(422, 'Cần giải trình chênh lệch.');
    let processedCount = 0;
    for (const eid of targetIds.sort()) {
      const inv = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?' + (dbConn.pool ? ' FOR UPDATE' : '')).get(eid);
      if (!inv) throw createLinkError(404, 'Không tìm thấy hóa đơn cần đối chiếu.');
      const children = await dbConn.prepare('SELECT id, parent_einvoice_id, adjustment_type, status FROM tax_hub_einvoices WHERE parent_einvoice_id = ?').all(eid);
      if (replacedInvoiceIds(children).has(eid) || pendingReplacements(children).length) {
        throw createLinkError(409, 'Hóa đơn đã có bản thay thế. Mở danh sách để kiểm tra trạng thái.');
      }
      const bank = inv.bank_tx_id ? await dbConn.prepare('SELECT amount FROM tax_hub_bank_transactions WHERE id = ?').get(inv.bank_tx_id) : null;
      const cash = inv.cash_transaction_id ? await dbConn.prepare('SELECT amount, status FROM finance_cash_transactions WHERE id = ?').get(inv.cash_transaction_id) : null;
      const mismatch = invoiceAmountMismatch(inv, bank, cash);
      if (!mismatch || mismatch.conflict || mismatch.txAmt <= 0) {
        throw createLinkError(409, 'Kiểm tra lại hóa đơn, sao kê và phiếu thu chi trước khi xử lý chênh lệch.');
      }
      const targetAmt = mismatch.txAmt;
      if (targetIds.length === 1 && values.correctTotalAmount != null && Number(values.correctTotalAmount) !== targetAmt) {
        throw createLinkError(409, 'Số tiền không khớp chứng từ hiện tại. Vui lòng đối chiếu lại.');
      }
      if (actionMode === 'mark_verified_rounding') {
        await dbConn.prepare(`
          INSERT INTO alert_evidence_attachments (
            id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number, file_name, stored_path, mime_type, file_size, note, created_by, created_at
          ) VALUES (?, ?, ?, 'tax_hub_einvoice', ?, 'rounding_note', ?, ?, '', 'text/plain', 0, ?, ?, ?)
        `).run(
          randomUUID(),
          cleanId,
          'EINVOICE_AMOUNT_MISMATCH',
          inv.id,
          String(inv.invoice_number || inv.reference_code || inv.id).slice(0, 64),
          `Xac nhan chenh lech HĐ ${inv.invoice_number || inv.reference_code}`,
          noteText || `Đối chiếu số tiền ${targetAmt.toLocaleString('vi-VN')} đ`,
          actorId,
          now,
        );
      } else if (actionMode === 'sync_draft_amount') {
        if (!canRecalculateDraft(inv)) throw createLinkError(409, 'Chỉ cập nhật bản nháp chưa cấp mã đủ điều kiện.');
        const { sub, vat, items } = calculateDraftAmounts(inv, targetAmt, Number(inv.vat_rate));
        const updated = await dbConn.prepare(`UPDATE tax_hub_einvoices SET subtotal_amount = ?, vat_amount = ?, total_amount = ?, items_json = ?, updated_at = ?
          WHERE id = ? AND status = 'draft' AND COALESCE(cqt_code, '') = ''`).run(sub, vat, targetAmt, JSON.stringify(items), now, inv.id);
        if (!updated.changes) throw createLinkError(409, 'Hóa đơn đã thay đổi. Vui lòng kiểm tra lại.');
      } else {
        if (inv.status !== 'issued' || !inv.invoice_number || !inv.invoice_series || inv.adjustment_type === 'adjust'
          || children.some(c => c.adjustment_type === 'adjust' && !['cancelled', 'voided_draft'].includes(c.status))) {
          throw createLinkError(409, 'Kiểm tra trạng thái, ký hiệu, số hóa đơn và lịch sử điều chỉnh trước khi lập bản thay thế.');
        }
        const draftId = randomUUID();
        const rate = Number(inv.vat_rate);
        const { sub: nextSub, vat: nextVat, items: nextItems } = calculateDraftAmounts(inv, targetAmt, rate);
        await dbConn.prepare(`
          INSERT INTO tax_hub_einvoices (
            id, event_id, app_code, external_id, reference_code, provider, environment, provider_account_id,
            template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
            subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json,
            status, tracking_code, parent_einvoice_id, adjustment_type, bank_tx_id, cash_transaction_id, company_id, shop_id, created_at, updated_at
          ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, 'replace', ?, ?, ?, ?, ?, ?)
        `).run(
          draftId,
          inv.app_code,
          `${inv.reference_code || inv.id}-REPLACE-${shortToken()}`,
          `${inv.reference_code || inv.invoice_number || inv.id}-TT-${shortToken()}`,
          inv.provider,
          inv.environment,
          inv.provider_account_id,
          inv.template_code,
          inv.invoice_series,
          inv.currency || 'VND',
          nextSub,
          rate,
          nextVat,
          targetAmt,
          inv.buyer_json || '{}',
          JSON.stringify(nextItems),
          `TT-${inv.invoice_number || inv.id.slice(0, 8)}-${shortToken()}`,
          inv.id,
          inv.bank_tx_id || '',
          inv.cash_transaction_id || '',
          inv.company_id || '',
          inv.shop_id || '',
          now,
          now,
        );
      }
      processedCount += 1;
    }
    affectedModules = ['alerts', 'einvoices', 'bank', 'cash', 'tax', 'overviews'];
    resultMessage = actionMode === 'create_replacement_draft'
      ? `Đã lập ${processedCount} bản nháp Hóa đơn thay thế khớp số tiền chứng từ.`
      : `Đã xử lý lệch số tiền cho ${processedCount} hóa đơn.`;
  } else if (dialogKind === 'fix_overpaid_doc') {
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.docId) ? [normalizeText(values.docId)] : []);
    for (const did of targetIds) {
      if (targetIds.length === 1 && toVndInt(values.paidAmount) >= 0) {
        await dbConn.prepare('UPDATE finance_documents SET paid_amount = ?, updated_at = ? WHERE id = ?').run(toVndInt(values.paidAmount), now, did);
      } else {
        await dbConn.prepare('UPDATE finance_documents SET paid_amount = amount, updated_at = ? WHERE id = ?').run(now, did);
      }
    }
    affectedModules = ['alerts', 'sales', 'purchasing', 'receivables', 'payables', 'overviews'];
    resultMessage = `Đã chuẩn hóa số tiền đã thanh toán cho ${targetIds.length} chứng từ.`;
  } else if (dialogKind === 'fix_duplicate_employee_phone') {
    const uid = normalizeText(values.userId);
    const phone = normalizeText(values.phone);
    if (!uid || !phone) throw createLinkError(422, 'Cần chọn nhân sự và nhập số điện thoại mới.');
    await dbConn.prepare('UPDATE employee_profiles SET phone = ?, updated_at = ? WHERE user_id = ?').run(phone, now, uid);
    affectedModules = ['alerts', 'hr', 'overviews'];
    resultMessage = `Đã cập nhật số điện thoại mới (${phone}) cho nhân sự.`;
  } else if (dialogKind === 'update_crm_credit_limit') {
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.partnerId) ? [normalizeText(values.partnerId)] : []);
    for (const pid of targetIds) {
      if (targetIds.length === 1) {
        await dbConn.prepare('UPDATE crm_contacts SET credit_limit = ?, updated_at = ? WHERE id = ?').run(Math.max(0, toVndInt(values.creditLimit)), now, pid);
      } else {
        await dbConn.prepare('UPDATE crm_contacts SET credit_limit = debt_balance, updated_at = ? WHERE id = ?').run(now, pid);
      }
    }
    affectedModules = ['alerts', 'crm', 'sales', 'overviews'];
    resultMessage = `Đã điều chỉnh hạn mức tín dụng cho ${targetIds.length} khách hàng.`;
  } else if (dialogKind === 'update_asset_useful_life') {
    const months = Math.max(1, Number(values.usefulLifeMonths || 36));
    const targetKeys = batchIds.length > 0 ? batchIds : (values.scope && values.recordKey ? [`${values.scope}:${values.recordKey}`] : []);
    for (const key of targetKeys) {
      const sep = key.indexOf(':');
      const sc = sep > 0 ? key.slice(0, sep) : values.scope;
      const rk = sep > 0 ? key.slice(sep + 1) : key;
      if (!sc || !rk) continue;
      const row = await dbConn.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1').get(sc, rk);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.usefulLifeMonths = months;
        p.depreciationMonths = months;
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
          .run(JSON.stringify(p), now, sc, rk);
      }
    }
    affectedModules = ['alerts', 'assets', 'overviews'];
    resultMessage = `Đã cập nhật thời gian khấu hao ${months} tháng cho ${targetKeys.length} tài sản cố định.`;
  } else if (dialogKind === 'fix_gl_entry_date') {
    const targetKeys = batchIds.length > 0 ? batchIds : (normalizeText(values.recordKey) ? [normalizeText(values.recordKey)] : []);
    const validDate = normalizeText(values.entryDate) || todayIsoVn();
    for (const rk of targetKeys) {
      const row = await dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key = ? LIMIT 1").get(rk);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.entryDate = validDate;
        p.date = validDate;
        await dbConn.prepare("UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = 'finance_general_ledger' AND record_key = ?")
          .run(JSON.stringify(p), now, rk);
      }
    }
    affectedModules = ['alerts', 'ledger', 'overviews'];
    resultMessage = `Đã cập nhật ngày hạch toán (${validDate}) cho ${targetKeys.length} bút toán Sổ cái.`;
  } else if (dialogKind === 'update_digital_cert') {
    const targetKeys = batchIds.length > 0 ? batchIds : (normalizeText(values.recordKey) ? [normalizeText(values.recordKey)] : []);
    const validTo = normalizeText(values.validTo) || addDaysIso(todayIsoVn(), 365);
    for (const rk of targetKeys) {
      const row = await dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_digital_signatures' AND record_key = ? LIMIT 1").get(rk);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.validTo = validTo;
        p.expiryDate = validTo;
        p.status = 'Đang hoạt động';
        await dbConn.prepare("UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = 'finance_digital_signatures' AND record_key = ?")
          .run(JSON.stringify(p), now, rk);
      }
    }
    affectedModules = ['alerts', 'digital_signature', 'overviews'];
    resultMessage = `Đã gia hạn ${targetKeys.length} chứng thư số đến ${validTo}.`;
  } else if (dialogKind === 'fix_einvoice_buyer_name') {
    const buyerName = normalizeText(values.buyerName) || DEFAULT_CONSUMER_BUYER_NAME;
    const inter = detectPaymentIntermediaryBuyer(buyerName);
    if (inter.isIntermediary) {
      throw createLinkError(422, `Không được đặt tên người mua là đơn vị thanh toán trung gian (${inter.matchedProvider}).`);
    }
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.einvoiceId) ? [normalizeText(values.einvoiceId)] : []);
    let updatedCount = 0;
    for (const eid of targetIds) {
      const inv = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(eid).catch(() => null);
      if (!inv || !['draft', 'failed'].includes(inv.status)) continue;
      const curB = safeJsonParse(inv.buyer_json, {});
      const nextB = {
        ...curB,
        name: buyerName,
        taxCode: buyerName === DEFAULT_CONSUMER_BUYER_NAME ? '' : (curB.taxCode || ''),
        type: 'individual',
        buyerClassification: buyerName === DEFAULT_CONSUMER_BUYER_NAME ? 'unidentified_consumer' : 'identified_individual',
      };
      await dbConn.prepare('UPDATE tax_hub_einvoices SET buyer_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(nextB), now, eid);
      updatedCount += 1;
    }
    affectedModules = ['alerts', 'einvoices', 'overviews'];
    resultMessage = `Đã đặt lại tên người mua thành "${buyerName}" cho ${updatedCount} bản nháp hóa đơn.`;
  } else if (dialogKind === 'reset_shop_buyer_default') {
    const buyerName = normalizeText(values.defaultBuyerName) || DEFAULT_CONSUMER_BUYER_NAME;
    const inter = detectPaymentIntermediaryBuyer(buyerName);
    if (inter.isIntermediary) {
      throw createLinkError(422, `Không được đặt tên người mua là đơn vị thanh toán trung gian (${inter.matchedProvider}).`);
    }
    const targetShopIds = batchIds.length > 0 ? batchIds : (normalizeText(values.shopId) ? [normalizeText(values.shopId)] : []);
    for (const sid of targetShopIds) {
      await dbConn.prepare('UPDATE shop_sources SET default_buyer_name = ?, buyer_name_template = ?, updated_at = ? WHERE id = ?')
        .run(buyerName, normalizeText(values.buyerNameTemplate), now, sid);
    }
    affectedModules = ['alerts', 'shops', 'einvoices', 'overviews'];
    resultMessage = `Đã cập nhật cấu hình tên người mua mặc định ("${buyerName}") cho ${targetShopIds.length} nguồn thu.`;
  } else if (dialogKind === 'fix_sales_doc_buyer') {
    const actionMode = normalizeText(values.actionMode) || 'reset_buyer';
    const nextPartner = normalizeText(values.partnerName) || DEFAULT_CONSUMER_BUYER_NAME;
    if (actionMode !== 'cancel_duplicate') {
      const inter = detectPaymentIntermediaryBuyer(nextPartner);
      if (inter.isIntermediary) {
        throw createLinkError(422, `Không được đặt tên khách hàng là đơn vị thanh toán trung gian (${inter.matchedProvider}).`);
      }
    }
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.docId) ? [normalizeText(values.docId)] : []);
    if (targetIds.length === 0) throw createLinkError(422, 'Vui lòng chọn ít nhất 1 chứng từ bán hàng trong danh sách.');
    let count = 0;
    for (const did of targetIds) {
      if (actionMode === 'cancel_duplicate') {
        await dbConn.prepare("UPDATE finance_documents SET status = 'Đã hủy', updated_at = ? WHERE id = ?").run(now, did);
        await dbConn.prepare("UPDATE document_links SET status = 'inactive', updated_at = ? WHERE (source_type = 'finance_document' AND source_id = ?) OR (target_type = 'finance_document' AND target_id = ?)").run(now, did, did).catch(() => {});
      } else {
        await dbConn.prepare('UPDATE finance_documents SET partner_name = ?, updated_at = ? WHERE id = ?').run(nextPartner, now, did);
      }
      count += 1;
    }
    affectedModules = ['alerts', 'sales', 'overviews'];
    resultMessage = actionMode === 'cancel_duplicate'
      ? `Đã hủy ${count} chứng từ bán lẻ lập thừa và giữ nguyên Hóa đơn CQT / Phiếu thu gốc.`
      : `Đã chuẩn hóa khách hàng thành "${nextPartner}" cho ${count} chứng từ bán hàng.`;
  } else if (dialogKind === 'fix_cash_intermediary_buyer') {
    const nextCounterparty = normalizeText(values.counterparty) || DEFAULT_CONSUMER_BUYER_NAME;
    const inter = detectPaymentIntermediaryBuyer(nextCounterparty);
    if (inter.isIntermediary) {
      throw createLinkError(422, `Không được đặt đối tượng phiếu thu là đơn vị trung gian thanh toán (${inter.matchedProvider}).`);
    }
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.cashId) ? [normalizeText(values.cashId)] : []);
    if (targetIds.length === 0) throw createLinkError(422, 'Vui lòng chọn ít nhất 1 phiếu thu trong danh sách.');
    let count = 0;
    for (const cid of targetIds) {
      await dbConn.prepare('UPDATE finance_cash_transactions SET counterparty = ?, updated_at = ? WHERE id = ?').run(nextCounterparty, now, cid);
      count += 1;
    }
    affectedModules = ['alerts', 'cash', 'overviews'];
    resultMessage = `Đã chuẩn hóa đối tượng nộp tiền thành "${nextCounterparty}" cho ${count} phiếu thu (giữ nguyên mã sao kê ngân hàng).`;
  } else if (dialogKind === 'fix_cross_doc_buyer_mismatch') {
    const strategy = normalizeText(values.syncStrategy) || 'prefer_real_name';
    if (batchIds.length === 0) throw createLinkError(422, 'Vui lòng chọn ít nhất 1 cặp chứng từ bị lệch trong danh sách.');
    let syncedCount = 0;
    for (const pairKey of batchIds) {
      const parts = pairKey.split(':');
      if (parts.length < 3) continue;
      const [kindTag, fdId, otherId] = parts;
      if (kindTag === 'fd_ei') {
        const fd = await dbConn.prepare('SELECT partner_name FROM finance_documents WHERE id = ? LIMIT 1').get(fdId).catch(() => null);
        const ei = await dbConn.prepare('SELECT buyer_json FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(otherId).catch(() => null);
        const eiBuyer = ei ? normalizeText(safeJsonParse(ei.buyer_json, {})?.name || '') : '';
        const fdBuyer = normalizeText(fd?.partner_name || '');
        const targetName = strategy === 'force_consumer'
          ? DEFAULT_CONSUMER_BUYER_NAME
          : strategy === 'from_einvoice_or_consumer'
            ? sanitizeIntermediaryBuyerForPrefill(eiBuyer || DEFAULT_CONSUMER_BUYER_NAME)
            : pickCanonicalCustomerName(eiBuyer, fdBuyer);
        await dbConn.prepare('UPDATE finance_documents SET partner_name = ?, updated_at = ? WHERE id = ?').run(targetName, now, fdId);
        syncedCount += 1;
      } else if (kindTag === 'fd_cr') {
        const fd = await dbConn.prepare('SELECT partner_name FROM finance_documents WHERE id = ? LIMIT 1').get(fdId).catch(() => null);
        const cr = await dbConn.prepare('SELECT counterparty FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(otherId).catch(() => null);
        const fdBuyer = normalizeText(fd?.partner_name || '');
        const crBuyer = normalizeText(cr?.counterparty || '');
        const targetName = strategy === 'force_consumer'
          ? DEFAULT_CONSUMER_BUYER_NAME
          : strategy === 'from_einvoice_or_consumer'
            ? sanitizeIntermediaryBuyerForPrefill(
                detectPaymentIntermediaryBuyer(fdBuyer).isIntermediary
                  ? (crBuyer || DEFAULT_CONSUMER_BUYER_NAME)
                  : (fdBuyer || DEFAULT_CONSUMER_BUYER_NAME),
              )
            : pickCanonicalCustomerName(fdBuyer, crBuyer);
        await dbConn.prepare('UPDATE finance_documents SET partner_name = ?, updated_at = ? WHERE id = ?').run(targetName, now, fdId);
        await dbConn.prepare('UPDATE finance_cash_transactions SET counterparty = ?, updated_at = ? WHERE id = ?').run(targetName, now, otherId);
        syncedCount += 1;
      }
    }
    affectedModules = ['alerts', 'sales', 'einvoices', 'cash', 'overviews'];
    resultMessage = `Đã đồng bộ thống nhất tên khách hàng cho ${syncedCount} cặp chứng từ.`;
  } else if (dialogKind === 'fix_crm_intermediary_customer') {
    const nextType = normalizeText(values.nextType) || 'partner';
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.contactId) ? [normalizeText(values.contactId)] : []);
    if (targetIds.length === 0) throw createLinkError(422, 'Vui lòng chọn ít nhất 1 hồ sơ CRM trong danh sách.');
    for (const cid of targetIds) {
      await dbConn.prepare('UPDATE crm_contacts SET contact_type = ?, updated_at = ? WHERE id = ?').run(nextType, now, cid);
    }
    affectedModules = ['alerts', 'crm', 'overviews'];
    resultMessage = `Đã chuyển phân loại ${targetIds.length} đơn vị thanh toán trung gian sang nhóm ${nextType === 'supplier' ? 'Nhà cung cấp' : 'Đối tác'}.`;
  } else if (dialogKind === 'fix_cash_missing_statement') {
    const mode = normalizeText(values.actionMode) || 'verify_source_and_product';
    const bankTxId = normalizeText(values.bankTxId);
    const shopIdVal = normalizeText(values.shopId);
    const productIdVal = normalizeText(values.productId);
    const debtOffsetIdVal = normalizeText(values.debtOffsetId);
    const noteUpdate = normalizeText(values.note);
    const targetIds = targetEntities.length > 0
      ? targetEntities.map((t) => t.entityId)
      : (batchIds.length > 0 ? batchIds.map((id) => (id.includes(':') ? id.split(':').slice(1).join(':') : id)) : []);
    if (targetIds.length === 0) throw createLinkError(422, 'Vui lòng chọn ít nhất 1 phiếu thu chi cần xử lý.');
    if (mode === 'link_bank_tx' && !bankTxId) {
      throw createLinkError(422, 'Không có giao dịch sao kê ngân hàng khớp tiền để gắn. Hãy chọn cách xử lý khác.');
    }

    let validatedShop = null;
    let validatedProduct = null;
    if (mode === 'verify_source_and_product') {
      if (!shopIdVal) {
        throw createLinkError(422, 'Vui lòng chọn Nguồn thu (hoặc bấm nút + để tạo mới).');
      }
      validatedShop = await dbConn.prepare('SELECT id, code, name FROM shop_sources WHERE id = ? LIMIT 1').get(shopIdVal).catch(() => null);
      if (!validatedShop) throw createLinkError(404, 'Không tìm thấy Nguồn thu đã chọn.');
      if (!productIdVal) {
        throw createLinkError(422, 'Vui lòng chọn Sản phẩm / Dịch vụ / Phí hợp lệ thuộc Nguồn thu (hoặc bấm nút + để tạo mới).');
      }
      validatedProduct = await dbConn.prepare("SELECT * FROM shop_source_products WHERE id = ? AND shop_id = ? AND status = 'active' LIMIT 1")
        .get(productIdVal, shopIdVal)
        .catch(() => null);
      if (!validatedProduct) {
        throw createLinkError(422, 'Sản phẩm / Dịch vụ đã chọn không thuộc Nguồn thu này hoặc không còn hoạt động.');
      }
    }

    let validatedDebtOffset = null;
    let debtOffsetCode = '';
    if (mode === 'mark_debt_offset') {
      if (!debtOffsetIdVal) {
        throw createLinkError(422, 'Chưa chọn hoặc chưa lập chứng từ bù trừ công nợ. Hãy bấm nút + để mở dialog Bù trừ công nợ và lập chứng từ trước.');
      }
      validatedDebtOffset = await dbConn.prepare("SELECT id, record_key, payload_json FROM collection_records WHERE scope = 'finance_debt_offsets' AND (id = ? OR record_key = ?) LIMIT 1")
        .get(debtOffsetIdVal, debtOffsetIdVal)
        .catch(() => null);
      if (!validatedDebtOffset) {
        throw createLinkError(404, 'Không tìm thấy chứng từ bù trừ công nợ đã chọn. Hãy bấm nút + để tạo chứng từ bù trừ mới.');
      }
      const debtPayload = safeJsonParse(validatedDebtOffset.payload_json, {});
      debtOffsetCode = String(debtPayload.voucherCode || validatedDebtOffset.record_key || validatedDebtOffset.id.slice(0, 8));
    }

    let processedCount = 0;
    for (const cid of targetIds) {
      const cashRow = await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(cid).catch(() => null);
      if (!cashRow) continue;
      if (mode === 'link_bank_tx') {
        const b = await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(bankTxId).catch(() => null);
        if (!b) throw createLinkError(404, 'Không tìm thấy giao dịch sao kê ngân hàng đã chọn.');
        const expectedTransfer = cashRow.transaction_type === 'Chi' ? 'out' : 'in';
        if (String(b.transfer_type || '').toLowerCase() !== expectedTransfer) {
          throw createLinkError(422, 'Sao kê ngân hàng không cùng chiều Thu/Chi với phiếu thu chi.');
        }
        if (toVndInt(b.amount) !== toVndInt(cashRow.amount)) {
          throw createLinkError(422, `Số tiền sao kê (${toVndInt(b.amount).toLocaleString('vi-VN')} đ) không khớp số tiền phiếu (${toVndInt(cashRow.amount).toLocaleString('vi-VN')} đ). Không được gắn sai số tiền.`);
        }
        const alreadyCash = (await loadBankCashVouchers(dbConn, b.id)).get(b.id);
        if (alreadyCash && alreadyCash.id !== cid) {
          throw createLinkError(422, `Sao kê này đã được gắn cho phiếu ${alreadyCash.code || alreadyCash.id}. Không được gắn trùng.`);
        }
        const alreadyEinv = await dbConn.prepare("SELECT id, invoice_number FROM tax_hub_einvoices WHERE bank_tx_id = ? AND status NOT IN ('cancelled', 'voided') LIMIT 1")
          .get(b.id)
          .catch(() => null);
        if (alreadyEinv) {
          throw createLinkError(422, `Sao kê này đã được gắn với hóa đơn điện tử #${alreadyEinv.invoice_number || alreadyEinv.id}. Không được gắn trùng.`);
        }
        const srcDoc = `bank-tx:${b.id}`;
        await dbConn.prepare('UPDATE finance_cash_transactions SET source_document = ?, note = COALESCE(NULLIF(?, \'\'), note), updated_at = ? WHERE id = ?')
          .run(srcDoc, noteUpdate, now, cid);
        await insertDocLink(dbConn, {
          shopId: cashRow.shop_id || b.shop_id || '',
          direction: cashRow.transaction_type === 'Chi' ? 'out' : 'in',
          sourceType: 'bank_transaction',
          sourceId: b.id,
          targetType: 'cash_transaction',
          targetId: cid,
          linkType: 'bank_to_cash_sync',
          allocatedAmount: toVndInt(cashRow.amount),
          note: `Đối soát sao kê ${b.reference_code || b.id}`,
          actorId,
          now,
        });
      } else if (mode === 'verify_source_and_product') {
        if (cashRow.transaction_type === 'Chi') {
          throw createLinkError(422, 'Phiếu Chi không gắn Nguồn thu. Hãy chọn Đổi sang Quỹ tiền mặt, Bù trừ công nợ hoặc Hủy phiếu lập nhầm.');
        }
        const srcTag = `non-bank-settlement:product:${validatedProduct.id}`;
        const nextAccountLabel = `${validatedShop.name} - ${validatedProduct.name}`;
        const nextLedgerAcct = '1388';
        let jLines = [];
        try {
          const parsed = JSON.parse(cashRow.journal_lines_json || '[]');
          if (Array.isArray(parsed)) {
            jLines = parsed.map((ln) => ({
              ...ln,
              debitAccount: /^TK\s*112|112/i.test(String(ln?.debitAccount || '')) ? nextLedgerAcct : ln.debitAccount,
              creditAccount: /^TK\s*112|112/i.test(String(ln?.creditAccount || '')) ? nextLedgerAcct : ln.creditAccount,
            }));
          }
        } catch {}
        await dbConn.prepare(`
          UPDATE finance_cash_transactions
          SET shop_id = ?, source_document = ?, source_account_id = '', account_name = ?, journal_lines_json = ?,
              note = COALESCE(NULLIF(?, ''), note), updated_at = ?
          WHERE id = ?
        `).run(validatedShop.id, srcTag, nextAccountLabel, JSON.stringify(jLines), noteUpdate, now, cid);
        const glRows = await dbConn.prepare("SELECT id, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key LIKE ?")
          .all(`cash-voucher:${cid}%`).catch(() => []);
        for (const gl of glRows) {
          try {
            const p = JSON.parse(gl.payload_json || '{}');
            if (/^TK\s*112|112/i.test(String(p.debitAccount || ''))) p.debitAccount = nextLedgerAcct;
            if (/^TK\s*112|112/i.test(String(p.creditAccount || ''))) p.creditAccount = nextLedgerAcct;
            await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
              .run(JSON.stringify(p), now, gl.id);
          } catch {}
        }
        await insertDocLink(dbConn, {
          shopId: validatedShop.id,
          direction: cashRow.transaction_type === 'Chi' ? 'out' : 'in',
          sourceType: 'shop_source_product',
          sourceId: validatedProduct.id,
          targetType: 'cash_transaction',
          targetId: cid,
          linkType: 'product_settlement',
          allocatedAmount: toVndInt(cashRow.amount),
          note: `Gắn nguồn thu ${validatedShop.name} - ${validatedProduct.name}`,
          actorId,
          now,
        });
      } else if (mode === 'mark_debt_offset') {
        const srcTag = `non-bank-settlement:debt_offset:${validatedDebtOffset.id}`;
        const nextAccountLabel = `Bù trừ công nợ (${debtOffsetCode})`;
        const nextLedgerAcct = cashRow.transaction_type === 'Chi' ? '331' : '131';
        let jLines = [];
        try {
          const parsed = JSON.parse(cashRow.journal_lines_json || '[]');
          if (Array.isArray(parsed)) {
            jLines = parsed.map((ln) => ({
              ...ln,
              debitAccount: /^TK\s*112|112/i.test(String(ln?.debitAccount || '')) ? nextLedgerAcct : ln.debitAccount,
              creditAccount: /^TK\s*112|112/i.test(String(ln?.creditAccount || '')) ? nextLedgerAcct : ln.creditAccount,
            }));
          }
        } catch {}
        await dbConn.prepare(`
          UPDATE finance_cash_transactions
          SET source_document = ?, account_name = ?, journal_lines_json = ?,
              note = COALESCE(NULLIF(?, ''), note), updated_at = ?
          WHERE id = ?
        `).run(srcTag, nextAccountLabel, JSON.stringify(jLines), noteUpdate, now, cid);
        const glRows = await dbConn.prepare("SELECT id, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key LIKE ?")
          .all(`cash-voucher:${cid}%`).catch(() => []);
        for (const gl of glRows) {
          try {
            const p = JSON.parse(gl.payload_json || '{}');
            if (/^TK\s*112|112/i.test(String(p.debitAccount || ''))) p.debitAccount = nextLedgerAcct;
            if (/^TK\s*112|112/i.test(String(p.creditAccount || ''))) p.creditAccount = nextLedgerAcct;
            await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
              .run(JSON.stringify(p), now, gl.id);
          } catch {}
        }
        await insertDocLink(dbConn, {
          shopId: cashRow.shop_id || '',
          direction: cashRow.transaction_type === 'Chi' ? 'out' : 'in',
          sourceType: 'debt_offset',
          sourceId: validatedDebtOffset.id,
          targetType: 'cash_transaction',
          targetId: cid,
          linkType: 'debt_offset',
          allocatedAmount: toVndInt(cashRow.amount),
          note: `Bù trừ công nợ theo chứng từ ${debtOffsetCode}`,
          actorId,
          now,
        });
      } else if (mode === 'mark_platform_or_intermediary') {
        const srcTag = 'non-bank-settlement:intermediary_clearing';
        const nextAccountLabel = 'Đối soát trung gian (TK 1388)';
        const nextLedgerAcct = '1388';
        let jLines = [];
        try {
          const parsed = JSON.parse(cashRow.journal_lines_json || '[]');
          if (Array.isArray(parsed)) {
            jLines = parsed.map((ln) => ({
              ...ln,
              debitAccount: /^TK\s*112|112/i.test(String(ln?.debitAccount || '')) ? nextLedgerAcct : ln.debitAccount,
              creditAccount: /^TK\s*112|112/i.test(String(ln?.creditAccount || '')) ? nextLedgerAcct : ln.creditAccount,
            }));
          }
        } catch {}
        await dbConn.prepare(`
          UPDATE finance_cash_transactions
          SET source_document = ?, account_name = ?, journal_lines_json = ?,
              note = COALESCE(NULLIF(?, ''), note), updated_at = ?
          WHERE id = ?
        `).run(srcTag, nextAccountLabel, JSON.stringify(jLines), noteUpdate, now, cid);
        const glRows = await dbConn.prepare("SELECT id, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key LIKE ?")
          .all(`cash-voucher:${cid}%`).catch(() => []);
        for (const gl of glRows) {
          try {
            const p = JSON.parse(gl.payload_json || '{}');
            if (/^TK\s*112|112/i.test(String(p.debitAccount || ''))) p.debitAccount = nextLedgerAcct;
            if (/^TK\s*112|112/i.test(String(p.creditAccount || ''))) p.creditAccount = nextLedgerAcct;
            await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
              .run(JSON.stringify(p), now, gl.id);
          } catch {}
        }
      } else if (mode === 'switch_to_petty') {
        let jLines = [];
        try {
          const parsed = JSON.parse(cashRow.journal_lines_json || '[]');
          if (Array.isArray(parsed)) {
            jLines = parsed.map((ln) => ({
              ...ln,
              debitAccount: /^TK\s*112|112/i.test(String(ln?.debitAccount || '')) ? '111' : ln.debitAccount,
              creditAccount: /^TK\s*112|112/i.test(String(ln?.creditAccount || '')) ? '111' : ln.creditAccount,
            }));
          }
        } catch {}
        await dbConn.prepare(`
          UPDATE finance_cash_transactions
          SET source = 'petty', account_name = 'Quỹ tiền mặt', source_account_id = NULL,
              journal_lines_json = ?, note = COALESCE(NULLIF(?, ''), note), updated_at = ?
          WHERE id = ?
        `).run(JSON.stringify(jLines), noteUpdate, now, cid);
        const glRows = await dbConn.prepare("SELECT id, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key LIKE ?")
          .all(`cash-voucher:${cid}%`).catch(() => []);
        for (const gl of glRows) {
          try {
            const p = JSON.parse(gl.payload_json || '{}');
            if (/^TK\s*112|112/i.test(String(p.debitAccount || ''))) p.debitAccount = '111';
            if (/^TK\s*112|112/i.test(String(p.creditAccount || ''))) p.creditAccount = '111';
            await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
              .run(JSON.stringify(p), now, gl.id);
          } catch {}
        }
      } else if (mode === 'cancel_voucher') {
        await dbConn.prepare("UPDATE finance_cash_transactions SET status = 'Đã hủy', note = COALESCE(NULLIF(?, ''), note), updated_at = ? WHERE id = ?")
          .run(noteUpdate, now, cid);
        await dbConn.prepare("DELETE FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key LIKE ?")
          .run(`cash-voucher:${cid}%`).catch(() => {});
      }
      processedCount += 1;
    }
    affectedModules = ['alerts', 'cash', 'bank', 'ledger', 'shops', 'overviews'];
    resultMessage = `Đã xử lý ${processedCount} phiếu thu chi ngân hàng chưa có sao kê.`;
  } else if (dialogKind === 'clear_invalid_out_shop_source') {
    const keysToClear = batchIds.filter((k) => k.includes(':'));
    if (keysToClear.length === 0) {
      throw createLinkError(422, 'Vui lòng chọn ít nhất 1 khoản Chi cần gỡ Nguồn thu.');
    }
    let clearedCount = 0;
    for (const key of keysToClear) {
      const sep = key.indexOf(':');
      const eType = key.slice(0, sep);
      const eId = key.slice(sep + 1);
      if (eType === 'cash_transaction') {
        await dbConn.prepare("UPDATE finance_cash_transactions SET shop_id = '', allocations_json = '[]', updated_at = ? WHERE id = ? AND transaction_type = 'Chi'")
          .run(now, eId).catch(() => {});
        clearedCount += 1;
      } else if (eType === 'bank_transaction') {
        await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = '', updated_at = ? WHERE id = ? AND LOWER(COALESCE(transfer_type, '')) = 'out'")
          .run(now, eId).catch(() => {});
        clearedCount += 1;
      } else if (eType === 'finance_document') {
        await dbConn.prepare("UPDATE finance_documents SET shop_id = '', updated_at = ? WHERE id = ? AND document_type = 'purchase'")
          .run(now, eId).catch(() => {});
        clearedCount += 1;
      }
    }
    affectedModules = ['alerts', 'cash', 'bank', 'purchasing', 'shops', 'overviews'];
    resultMessage = `Đã gỡ Nguồn thu gắn nhầm trên ${clearedCount} khoản Chi.`;
  } else if (dialogKind === 'wrong_transfer_refund_pending') {
    const keys = batchIds
      .map((k) => (k.startsWith('wrong_transfer_refund:') ? k.slice('wrong_transfer_refund:'.length) : k))
      .filter(Boolean);
    if (keys.length === 0) {
      throw createLinkError(422, 'Vui lòng chọn ít nhất 1 khoản chuyển nhầm.');
    }
    let confirmedCount = 0;
    let waitingCount = 0;
    for (const refundKey of keys) {
      const recRow = await dbConn.prepare('SELECT id, record_key, payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1')
        .get(WRONG_TRANSFER_REFUND_SCOPE, refundKey).catch(() => null);
      if (!recRow) continue;
      const p = safeJsonParse(recRow.payload_json, {});
      const bankRow = p.sourceBankTxId
        ? await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(p.sourceBankTxId).catch(() => null)
        : null;
      const cashRow = p.sourceCashId
        ? await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(p.sourceCashId).catch(() => null)
        : null;
      if (!bankRow && !cashRow) {
        waitingCount += 1;
        continue;
      }
      const refundRes = await createOrUpdatePendingWrongTransferRefund(dbConn, {
        cashRow,
        bankRow,
        actorId: actor?.id || '',
        now,
      });
      if (refundRes?.autoConfirmed) confirmedCount += 1;
      else waitingCount += 1;
    }
    affectedModules = ['alerts', 'cash', 'bank', 'ledger', 'overviews'];
    resultMessage = confirmedCount > 0 && waitingCount === 0
      ? `Đã tự động khớp sao kê tiền ra hoàn trả cho ${confirmedCount} khoản.`
      : confirmedCount > 0
        ? `Đã khớp sao kê hoàn trả ${confirmedCount} khoản; còn ${waitingCount} khoản đang chờ sao kê tiền ra.`
        : 'Đang chờ webhook hoặc sao kê tiền ra khớp tự động.';
  } else if (dialogKind === 'record_einvoice_04ss_evidence') {
    const rawKey = batchIds[0] || '';
    const einvId = rawKey.startsWith('tax_hub_einvoice:')
      ? rawKey.slice('tax_hub_einvoice:'.length)
      : normalizeText(values.einvoiceId);
    const einvRow = einvId
      ? await dbConn.prepare('SELECT id, invoice_series, invoice_number, reference_code, status FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(einvId).catch(() => null)
      : null;
    if (!einvRow) {
      throw createLinkError(422, 'Không tìm thấy hóa đơn điện tử cần lưu bằng chứng xử lý.');
    }
    const resolutionType = ['einvoice_04ss_notice', 'einvoice_adjust_zero', 'einvoice_replace_proof'].includes(normalizeText(values.resolutionType))
      ? normalizeText(values.resolutionType)
      : 'einvoice_04ss_notice';
    const linkedAdjId = normalizeText(values.linkedAdjustmentInvoiceId);
    if (linkedAdjId && linkedAdjId === einvRow.id) {
      throw createLinkError(422, 'Không thể chọn chính hóa đơn đang sai sót làm hóa đơn điều chỉnh.');
    }
    const linkedAdjRow = linkedAdjId
      ? await dbConn.prepare('SELECT id, invoice_series, invoice_number, reference_code, parent_einvoice_id FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(linkedAdjId).catch(() => null)
      : null;
    if (linkedAdjRow && String(linkedAdjRow.parent_einvoice_id || '').trim() !== einvRow.id) {
      throw createLinkError(422, 'Hóa đơn đã chọn không phải hóa đơn điều chỉnh hoặc thay thế của hóa đơn này.');
    }
    const hasValidWebFile = Boolean(
      evidenceCheck.verifiedSystemEvidence
      && ['file_node', 'evidence_attachment'].includes(evidenceCheck.verifiedSystemEvidence.entityType),
    );
    if (evidenceCheck.attachmentsCount === 0 && !linkedAdjRow && !hasValidWebFile) {
      throw createLinkError(422, 'Cần tải PDF/XML Mẫu 04/SS-HĐĐT, chọn tệp đã lưu trên web hoặc chọn hóa đơn điều chỉnh giảm về 0.', 'EVIDENCE_REQUIRED');
    }
    const cleanAttIds = Array.isArray(evidenceAttachmentIds)
      ? [...new Set(evidenceAttachmentIds.map((x) => normalizeText(x)).filter(Boolean))]
      : [];
    let derivedDocNum = normalizeText(values.documentNumber || evidenceDocumentNumber);
    if (!derivedDocNum && linkedAdjRow) {
      derivedDocNum = `${linkedAdjRow.invoice_series || ''}${linkedAdjRow.invoice_number || linkedAdjRow.reference_code}`.trim();
    }
    if (!derivedDocNum && hasValidWebFile && evidenceCheck.verifiedSystemMeta?.fileName) {
      derivedDocNum = normalizeText(evidenceCheck.verifiedSystemMeta.fileName);
    }
    if (!derivedDocNum && cleanAttIds.length > 0) {
      const firstAtt = await dbConn.prepare('SELECT file_name FROM alert_evidence_attachments WHERE id = ? LIMIT 1').get(cleanAttIds[0]).catch(() => null);
      derivedDocNum = normalizeText(firstAtt?.file_name);
    }
    const noteParts = [
      normalizeText(values.resolutionDate) ? `Ngày ${normalizeText(values.resolutionDate)}` : '',
      normalizeText(values.note || evidenceNote),
    ].filter(Boolean);
    const combinedNote = noteParts.join(' - ');
    for (const attId of cleanAttIds) {
      await dbConn.prepare(`
        UPDATE alert_evidence_attachments
        SET evidence_type = ?, document_number = COALESCE(NULLIF(?, ''), document_number), note = COALESCE(NULLIF(?, ''), note)
        WHERE id = ? AND entity_type = 'tax_hub_einvoice' AND entity_id = ?
      `).run(resolutionType, derivedDocNum, combinedNote, attId, einvRow.id);
    }
    if (cleanAttIds.length === 0 && linkedAdjRow) {
      const existsLinkEv = await dbConn.prepare(
        'SELECT id FROM alert_evidence_attachments WHERE entity_type = ? AND entity_id = ? AND evidence_type = ? AND document_number = ? LIMIT 1',
      ).get('tax_hub_einvoice', einvRow.id, resolutionType, derivedDocNum || linkedAdjRow.id).catch(() => null);
      if (!existsLinkEv) {
        await dbConn.prepare(`
          INSERT INTO alert_evidence_attachments (
            id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
            file_name, stored_path, mime_type, file_size, note, created_by, created_at
          ) VALUES (?, ?, ?, 'tax_hub_einvoice', ?, ?, ?, ?, '', 'application/json', 0, ?, ?, ?)
        `).run(
          randomUUID(),
          cleanId,
          alertRow.alert_code,
          einvRow.id,
          resolutionType,
          derivedDocNum || linkedAdjRow.id,
          derivedDocNum || `HD-${linkedAdjRow.id.slice(0, 8)}`,
          combinedNote || 'Liên kết hóa đơn điều chỉnh / thay thế trên hệ thống',
          actorId,
          now,
        );
      }
    }
    const invLabel = `HĐ ${einvRow.invoice_series || ''}${einvRow.invoice_number || einvRow.reference_code}`;
    affectedModules = ['alerts', 'einvoices', 'tax', 'overviews'];
    resultMessage = `Đã lưu bằng chứng xử lý${derivedDocNum ? ` (${derivedDocNum})` : ''} cho ${invLabel}. Giữ nguyên dữ liệu hóa đơn gốc theo đúng quy định CQT.`;
  } else if (dialogKind === 'declare_foreign_contractor_tax') {
    const mode = normalizeText(values.actionMode);
    if (!['create_fct_record', 'foreign_vendor_self_declared', 'not_foreign_fct'].includes(mode)) {
      throw createLinkError(422, 'Chọn cách xử lý khoản chi nước ngoài.');
    }
    if (mode === 'create_fct_record' && (!normalizeText(values.country) || !CONTRACTOR_BUSINESS_TYPES[normalizeText(values.businessType)]
      || ![true, false, 'yes', 'no'].includes(values.priceIncludesTax) || ![true, false, 'yes', 'no'].includes(values.vatApplicable))) {
      throw createLinkError(422, 'Chọn quốc gia, ngành nghề, giá đã gồm thuế hay chưa và điều kiện GTGT theo hồ sơ thực tế.');
    }
    const rawKey = batchIds[0] || '';
    const cashId = rawKey.startsWith('cash_transaction:')
      ? rawKey.slice('cash_transaction:'.length)
      : normalizeText(values.cashTransactionId);
    const cashRow = cashId
      ? await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(cashId).catch(() => null)
      : null;
    if (!cashRow) {
      throw createLinkError(422, 'Không tìm thấy phiếu chi nước ngoài cần xử lý.');
    }
    const sd = String(cashRow.source_document || '');
    const bankTxId = normalizeText(values.bankTxId) || (sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '');
    const contractorName = normalizeText(values.contractorName || cashRow.counterparty);
    const contractNo = normalizeText(values.contractNo || cashRow.code);
    if (!contractorName) throw createLinkError(422, 'Vui lòng nhập tên nhà cung cấp nước ngoài.');
    if (!contractNo) throw createLinkError(422, 'Vui lòng nhập số hợp đồng hoặc số Invoice quốc tế.');
    if (mode === 'not_foreign_fct') {
      const noteText = normalizeText(values.note) || `Đã xác nhận khoản chi ${contractorName || cashRow.code} không thuộc diện Thuế nhà thầu (nội địa / hoàn hủy thẻ).`;
      await dbConn.prepare(`
        INSERT INTO alert_evidence_attachments (
          id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
          file_name, stored_path, mime_type, file_size, note, created_by, created_at
        ) VALUES (?, ?, ?, 'cash_transaction', ?, 'non_fct_verified', ?, ?, '', 'text/plain', 0, ?, ?, ?)
      `).run(
        randomUUID(),
        cleanId,
        alertRow.alert_code,
        cashRow.id,
        contractNo,
        `Xac-nhan-khong-NTNN-${cashRow.code || cashRow.id.slice(0, 8)}`,
        noteText,
        actorId,
        now,
      );
      affectedModules = ['alerts', 'tax', 'cash', 'overviews'];
      resultMessage = `Đã xác nhận khoản chi ${cashRow.code} không thuộc diện Thuế nhà thầu 01/NTNN.`;
    } else if (mode === 'foreign_vendor_self_declared') {
      const noteText = normalizeText(values.note) || `NCC nước ngoài ${contractorName} đã tự đăng ký nộp thuế tại VN - Invoice ${contractNo}`;
      if (evidenceCheck.attachmentsCount > 0) {
        const cleanAttIds = Array.isArray(evidenceAttachmentIds)
          ? [...new Set(evidenceAttachmentIds.map((x) => normalizeText(x)).filter(Boolean))]
          : [];
        for (const attId of cleanAttIds) {
          await dbConn.prepare(`
            UPDATE alert_evidence_attachments
            SET evidence_type = 'foreign_vendor_invoice', document_number = ?, note = COALESCE(NULLIF(?, ''), note)
            WHERE id = ? AND entity_type = 'cash_transaction' AND entity_id = ?
          `).run(contractNo, noteText, attId, cashRow.id);
        }
      } else {
        await dbConn.prepare(`
          INSERT INTO alert_evidence_attachments (
            id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
            file_name, stored_path, mime_type, file_size, note, created_by, created_at
          ) VALUES (?, ?, ?, 'cash_transaction', ?, 'foreign_vendor_invoice', ?, ?, '', 'text/plain', 0, ?, ?, ?)
        `).run(
          randomUUID(),
          cleanId,
          alertRow.alert_code,
          cashRow.id,
          contractNo,
          `Invoice-${contractNo}`,
          noteText,
          actorId,
          now,
        );
      }
      affectedModules = ['alerts', 'tax', 'cash', 'overviews'];
      resultMessage = `Đã lưu xác nhận Invoice quốc tế ${contractNo} cho ${contractorName}.`;
    } else {
      const country = normalizeText(values.country);
      const businessType = normalizeText(values.businessType);
      const amount = Math.round(Number(values.amount || cashRow.amount || 0));
      const paymentDate = normalizeText(values.paymentDate) || String(cashRow.transaction_date || todayIsoVn()).slice(0, 10);
      const filingMode = normalizeText(values.filingMode) === 'monthly' ? 'monthly' : 'occurrence';
      const priceIncludesTax = values.priceIncludesTax === 'yes' || values.priceIncludesTax === true;
      const vatApplicable = values.vatApplicable !== 'no' && values.vatApplicable !== false;
      let calc;
      try {
        calc = calculateContractorTax({ businessType, amount, priceIncludesTax, vatApplicable, paymentDate, filingMode });
      } catch (err) {
        throw createLinkError(422, err.message || 'Thông số tính Thuế nhà thầu không hợp lệ.');
      }
      const key = `NTNN-${paymentDate.replace(/-/g, '')}-${shortToken()}`;
      const saved = {
        key,
        contractorName,
        country,
        contractNo,
        taxIdentification: normalizeText(values.taxIdentification),
        paymentDate,
        cashTransactionId: cashRow.id,
        bankTxId,
        note: normalizeText(values.note),
        ...calc,
        status: 'Chưa nộp thuế',
        createdBy: actor?.name || 'Admin',
        createdById: actorId,
        createdAt: now,
      };
      await dbConn.prepare(`
        INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
        VALUES (?, 'finance_contractor_taxes', ?, ?, ?, ?, ?)
      `).run(randomUUID(), key, actorId, JSON.stringify(saved), now, now);
      affectedModules = ['alerts', 'tax', 'cash', 'overviews'];
      resultMessage = `Đã ghi sổ Thuế nhà thầu ${key} cho ${contractorName} (tổng thuế ${toVndInt(saved.totalTax).toLocaleString('vi-VN')} đ, hạn khai ${saved.deadline}).`;
    }
  } else if (dialogKind === 'confirm_payroll_proration') {
    const targetIds = batchIds.length > 0 ? batchIds : (normalizeText(values.recordId) ? [normalizeText(values.recordId)] : []);
    if (targetIds.length === 0) throw createLinkError(422, 'Cần chọn bản ghi lương cần xác nhận ngày công.');
    const nextDays = Number(values.actualWorkDays);
    if (!Number.isFinite(nextDays) || nextDays <= 0) throw createLinkError(422, 'Ngày công thực tế phải lớn hơn 0.');
    let updatedCount = 0;
    for (const rid of targetIds) {
      const row = await dbConn.prepare("SELECT id, payload_json FROM collection_records WHERE id = ? AND scope IN ('payroll', 'finance_payroll_sheets') LIMIT 1").get(rid).catch(() => null);
      if (!row) continue;
      const p = safeJsonParse(row.payload_json, {});
      p.actualWorkDays = nextDays;
      p.prorationConfirmed = true;
      if (normalizeText(values.note)) p.prorationNote = normalizeText(values.note);
      await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(p), now, row.id);
      updatedCount += 1;
    }
    affectedModules = ['alerts', 'payroll', 'hr', 'overviews'];
    resultMessage = `Đã xác nhận ngày công (${nextDays} ngày) cho ${updatedCount} bảng lương.`;
  } else {
    await resolveOrDismissAlert(dbConn, {
      alertId: cleanId,
      mode: 'resolved',
      note: normalizeText(values.note) || 'Đã kiểm tra và xử lý',
      actorId,
    });
  }

  await recordAuditEvent?.(actorId, 'contextual_alert.quick_resolved', 'contextual_alerts', cleanId, {
    dialogKind,
    alertCode: alertRow.alert_code,
  });

  return { alertRow, cleanId, actorId, dialogKind, affectedModules, resultMessage };
}

// Chỉ đọc lại cảnh báo và phát sự kiện sau khi giao dịch ghi chứng từ đã hoàn tất.
async function refreshResolvedAlert(dbConn, { alertRow, cleanId, actorId, dialogKind, affectedModules, resultMessage }) {
  const stats = await evaluateContextualAlerts(dbConn, { trigger: 'quick_resolve' }).catch(() => null);
  await emitDomainEvent(dbConn, {
    eventType: 'alert.quick_resolved',
    entityType: alertRow.entity_type,
    entityId: alertRow.entity_id,
    companyId: alertRow.company_id || '',
    shopId: alertRow.shop_id || '',
    affectedModules,
    payload: { alertId: cleanId, dialogKind },
    actorId,
  }).catch(() => {});

  // Smart multi-step workflow chaining: find next follow-up dialog automatically
  const WORKFLOW_CHAIN = {
    NO_REVENUE_SOURCE_CONFIGURED: ['REVENUE_SOURCE_MISSING_ITEM', 'EINVOICE_MISSING_REVENUE_SOURCE', 'BANK_TX_MISSING_REVENUE_SOURCE', 'CASH_TX_MISSING_REVENUE_SOURCE', 'CASH_IN_WITHOUT_SALES_ORDER', 'EINVOICE_WITHOUT_SALES_ORDER', 'EINVOICE_ISSUED_GENERIC_ITEM_NAME'],
    REVENUE_SOURCE_MISSING_ITEM: ['REVENUE_SOURCE_MISSING_ITEM', 'EINVOICE_MISSING_REVENUE_SOURCE', 'EINVOICE_GENERIC_ITEM_NAME'],
    EINVOICE_MISSING_REVENUE_SOURCE: ['BANK_TX_MISSING_REVENUE_SOURCE', 'CASH_TX_MISSING_REVENUE_SOURCE', 'EINVOICE_WITHOUT_SALES_ORDER'],
    BANK_TX_MISSING_REVENUE_SOURCE: ['CASH_TX_MISSING_REVENUE_SOURCE', 'BANK_INFLOW_UNCLASSIFIED'],
    CASH_TX_MISSING_REVENUE_SOURCE: ['CASH_IN_WITHOUT_SALES_ORDER', 'CASH_OUT_WITHOUT_PURCHASE_DOC'],
    ORG_UNITS_MISSING: ['HR_EMPLOYEE_MISSING_DEPARTMENT', 'HR_ACTIVE_NO_CONTRACT', 'BHXH_UNENROLLED_ACTIVE'],
    HR_EMPLOYEE_MISSING_DEPARTMENT: ['HR_EMPLOYEE_MISSING_DEPARTMENT', 'HR_ACTIVE_NO_CONTRACT', 'HR_CONTRACT_EXPIRED_OR_UNSIGNED', 'BHXH_UNENROLLED_ACTIVE'],
    HR_ACTIVE_NO_CONTRACT: ['HR_ACTIVE_NO_CONTRACT', 'HR_CONTRACT_EXPIRED_OR_UNSIGNED', 'BHXH_UNENROLLED_ACTIVE'],
    CASH_IN_WITHOUT_SALES_ORDER: ['CASH_IN_WITHOUT_SALES_ORDER', 'EINVOICE_WITHOUT_SALES_ORDER', 'BANK_INFLOW_UNCLASSIFIED'],
    CASH_OUT_WITHOUT_PURCHASE_DOC: ['CASH_OUT_WITHOUT_PURCHASE_DOC', 'CASH_OUT_FOREIGN_FCT_REQUIRED', 'TAX_INPUT_EINVOICE_UNPOSTED'],
    CASH_OUT_FOREIGN_FCT_REQUIRED: ['CASH_OUT_FOREIGN_FCT_REQUIRED', 'CASH_OUT_WITHOUT_PURCHASE_DOC'],
    EINVOICE_DRAFT_PENDING_ISSUE: ['EINVOICE_DRAFT_PENDING_ISSUE'],
    COMPANY_PROFILE_INCOMPLETE: ['ACCOUNTING_PROFILE_INCOMPLETE', 'NO_REVENUE_SOURCE_CONFIGURED', 'SYSTEM_BACKUP_STALE_OR_MISSING'],
    ACCOUNTING_PROFILE_INCOMPLETE: ['NO_REVENUE_SOURCE_CONFIGURED', 'SYSTEM_BACKUP_STALE_OR_MISSING'],
  };
  const openRes = await listContextualAlerts(dbConn, { status: 'open', limit: 200 }).catch(() => ({ alerts: [] }));
  const openList = openRes.alerts || [];
  let nextAlert = null;
  // 1. Check if same alertCode still has more items to resolve (only for multi-item alerts, never infinite-loop single-resolve alerts)
  const repeatableSameCodes = new Set([
    'REVENUE_SOURCE_MISSING_ITEM',
    'CASH_IN_WITHOUT_SALES_ORDER',
    'EINVOICE_WITHOUT_SALES_ORDER',
    'BANK_IN_WITHOUT_CASH_OR_ORDER',
    'CASH_OUT_WITHOUT_PURCHASE_DOC',
    'CASH_OUT_FOREIGN_FCT_REQUIRED',
    'EINVOICE_NON_SALES_INTERNAL',
    'EINVOICE_DRAFT_PENDING_ISSUE',
    'HR_MID_MONTH_PRORATION',
    'BANK_INFLOW_UNCLASSIFIED',
    'EINVOICE_UNDETERMINED_PAYMENT',
    'EINVOICE_GENERIC_ITEM_NAME',
    'EINVOICE_VAT_MATH_MISMATCH',
    'EINVOICE_AMOUNT_MISMATCH',
    'EINVOICE_FUTURE_DATE',
    'CASH_VOUCHER_PENDING_APPROVAL',
    'CASH_DUPLICATE_VOUCHER_SUSPECT',
    'FINANCE_DOC_OVERPAID',
    'HR_EMPLOYEE_MISSING_DEPARTMENT',
    'HR_ACTIVE_NO_CONTRACT',
    'HR_CONTRACT_EXPIRED_OR_UNSIGNED',
    'CONTRACT_EXPIRING_SOON',
    'CONTRACT_INVALID_DATE_RANGE',
    'CONTRACT_ZERO_VALUE_ACTIVE',
    'BHXH_UNENROLLED_ACTIVE',
    'EMPLOYEE_DUPLICATE_IDENTITY',
    'CRM_PARTNER_MISSING_TAX_CODE',
    'CRM_DEBT_EXCEEDS_CREDIT_LIMIT',
    'ASSET_ZERO_USEFUL_LIFE',
    'GL_FUTURE_OR_MISSING_DATE',
    'TASK_OVERDUE_INCOMPLETE',
    'PROPOSAL_PENDING_APPROVAL',
    'ATTENDANCE_PENDING_REQUESTS',
    'USER_ACCOUNT_INACTIVE_PENDING',
    'EINVOICE_MISSING_REVENUE_SOURCE',
    'BANK_TX_MISSING_REVENUE_SOURCE',
    'CASH_TX_MISSING_REVENUE_SOURCE',
    'CASH_OUT_HAS_REVENUE_SOURCE',
    'REVENUE_SOURCE_INVALID_OR_MISMATCH',
    'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER',
    'CASH_PAYMENT_INTERMEDIARY_BUYER',
    'CROSS_DOC_BUYER_MISMATCH',
    'CRM_INTERMEDIARY_AS_CUSTOMER',
    'EINVOICE_PAYMENT_INTERMEDIARY_BUYER',
    'EINVOICE_CUSTOM_BUYER_NO_TAX',
  ]);
  const prevCode = normalizeText(alertRow.alert_code);
  if (repeatableSameCodes.has(prevCode)) {
    nextAlert = openList.find((a) => a.alertCode === prevCode) || null;
  }
  // 2. Follow explicit workflow chain
  if (!nextAlert && Array.isArray(WORKFLOW_CHAIN[prevCode])) {
    for (const nextCode of WORKFLOW_CHAIN[prevCode]) {
      const found = openList.find((a) => a.alertCode === nextCode);
      if (found) {
        nextAlert = found;
        break;
      }
    }
  }
  // 3. Otherwise pick next highest-priority open alert in the same module (excluding the one just resolved if not repeatable)
  if (!nextAlert) {
    nextAlert = openList.find((a) => a.moduleKey === alertRow.module_key && a.id !== cleanId) || null;
  }

  return {
    ok: true,
    message: resultMessage,
    evaluation: stats,
    nextAlert,
    remainingOpenCount: openList.length,
  };
}
