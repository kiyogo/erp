import { MIXED_INPUT_VAT } from './inputEInvoiceRules.mjs';
import { taxSourceReport } from './taxSourceReport.mjs';
import { allocateCitLosses, citLedgerTotals } from './taxRules.mjs';
import { postLedgerReversal } from './ledgerReversal.mjs';
import { getPeriodLocksMap, evaluatePeriodLockStatus } from './accountingPeriodLockAndAudit.mjs';
import { annualPitFinalization } from './pitFinalizationRules.mjs';
import { payrollIncomeInPeriod } from './pitPayroll.mjs';
import { declarationPeriod } from './pitDeclarationRules.mjs';
import { replacedInvoiceIds, hasIssuedInvoiceStatus, replacesOriginal } from './invoiceLifecycle.mjs';
import { evaluateContextualAlerts } from './contextualAlertsEngine.mjs';
import { syncOpenVatTaxObligations } from './vatObligationSync.mjs';
import { tryAutoConfirmWrongTransferRefunds, listWrongTransferRefunds } from './wrongTransferRefunds.mjs';
// Trung tam Thue, Doi soat Ngan hang (SePay, Pay2S), Hoa don dien tu va Chuan API Mo Kiyo Tax Hub v1.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import db from './db.mjs';
import logger from './logger.mjs';
import {
  resolveEInvoiceTransition,
  processInboundEInvoiceEvent,
  reconcilePendingEInvoiceEvents,
  normalizeEInvoiceStatus,
  maskSensitivePayload,
  verifyEInvoiceWebhookAuth,
} from './einvoiceWebhookEngine.mjs';
import { encryptField, decryptField, decryptSecretStrict, tryDecryptSecret } from './crypto.mjs';
import { getFiscalQuarterDates } from '../shared/finance-periods.mjs';
import { getChartOfAccountsTemplate } from './chartOfAccountsTemplates.mjs';
import {
  computeDeduplicatedSettledVnd,
  indexBankCashVouchers,
  loadBankCashVouchers,
  eventPostingKey,
  invoicePostingReferences,
  indexInvoicePostings,
  getEntityLinks,
  suggestLinks,
  emitDomainEvent,
  toVndInt,
} from './documentLinksEngine.mjs';
import {
  DEFAULT_CONSUMER_BUYER_NAME,
  detectPaymentIntermediaryBuyer,
  isCustomNonDefaultBuyerName,
  renderInvoiceTemplate,
} from './invoiceComplianceRules.mjs';
import {
  defaultTaxPolicy,
  mergeTaxPolicy,
  validateTaxPolicy,
  getActiveTaxPolicy,
  setActiveTaxPolicy,
  todayVietnamIso,
  resolveAllowedVatRates,
  resolveReducedVatPeriod,
  resolveNonCashThreshold,
  resolveVatRateForService,
  calculateTaxQuote,
  calculateCitProjection,
  evaluateInputVatBatch,
  calculateGlBackedCit,
  classifyBankTransaction,
  buildHtkkXml,
  validateHtkkXml,
  BUSINESS_NATURES,
  BUSINESS_NATURE_MAP,
  inferBusinessNature,
  evaluateAccountingTreatment,
  parseIntermediaryStatementCsv,
} from './taxPolicyEngine.mjs';
import {
  verifySePayWebhook,
  verifyPay2SWebhook,
  normalizeSePayTransactions,
  normalizePay2STransactions,
  fetchSePayBankTransactions,
  fetchPay2SBankTransactions,
  createSePayEInvoiceClient,
  dispatchOutboundWebhook,
} from './paymentGatewaysConnector.mjs';
import { normalizeSePayImportPayload } from './taxHubSePayImport.mjs';
import {
  computeThreeWayVatReconciliation,
  computeVatClosingNetting,
  vatPeriodForDates,
  vatPeriodRange,
  validateTaxReturnBeforeExport,
} from './vatClosingAndReconcile.mjs';
import {
  loadCashAutomationContext,
  applyCashAutomationToDraft,
  reconcileExternalTransactions,
} from './cashIntegrationsEngine.mjs';
import {
  extractShopPaymentCodeMatch,
  inferProductItemTypeFromName,
  resolveBestShopProductForShopTx,
} from './shopSourcesEngine.mjs';

export const TAX_HUB_SCOPES = [
  'commerce:write',
  'tax:quote',
  'einvoice:issue',
  'einvoice:read',
  'tax:read',
  'bank:read',
];

const SETTING_POLICY = 'tax_hub_policy_v1';
const SETTING_POLICY_VERSIONS = 'tax_hub_policy_versions_v1';
const SETTING_SEPAY = 'tax_hub_sepay_config_v1';
const SETTING_PAY2S = 'tax_hub_pay2s_config_v1';
const SETTING_SEPAY_BACKFILL = 'tax_hub_sepay_last_full_backfill_v1';

export const SEPAY_AUTO_SYNC_INITIAL_DELAY_MS = 8000;
export const SEPAY_AUTO_SYNC_INTERVAL_MS = 30000;
export const SEPAY_FULL_BACKFILL_INTERVAL_MS = 24 * 60 * 60 * 1000;

function nowIso() {
  return new Date().toISOString();
}

function sha256Hex(value) {
  return createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function maskSecret(value) {
  const str = String(value || '').trim();
  if (!str) return '';
  if (str.length <= 6) return '******';
  return `${str.slice(0, 3)}***${str.slice(-3)}`;
}

async function getSetting(key) {
  const row = await db.prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?').get(key);
  return row ? row.setting_value : '';
}

async function setSetting(key, value) {
  await db.prepare(`INSERT INTO system_settings (setting_key, setting_value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at`)
    .run(key, value, nowIso());
}

const TRUSTED_EINVOICE_XML_HOSTS = [
  'portal.matbao.in',
  'sepay-einvoice.com',
  'sepay.vn',
  'meinvoice.vn',
  'sinvoice.viettel.vn',
  'vnpt-invoice.com.vn',
  'easyinvoice.vn',
  'bkav.com.vn',
  'minvoice.vn',
];

const __taxHubDir = path.dirname(fileURLToPath(import.meta.url));
const EINVOICE_FILES_DIR = path.resolve(process.env.EINVOICE_FILES_DIR || path.join(__taxHubDir, 'data', 'einvoice-files'));

function isTrustedEInvoiceFileUrl(urlStr) {
  const raw = String(urlStr || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return TRUSTED_EINVOICE_XML_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function isLegacySandboxEInvoiceRow(row) {
  if (!row) return false;
  if (row.environment === 'sandbox') return true;
  const combined = `${String(row.pdf_url || '')} ${String(row.xml_url || '')}`.toLowerCase();
  if (combined.includes('sandbox')) return true;
  const series = String(row.invoice_series || '').trim().toUpperCase();
  return series === 'C26M' || series === 'C26TSE';
}

function getEInvoiceLocalFilePath(row, format) {
  const ext = format === 'xml' ? 'xml' : 'pdf';
  const safeId = String(row.id || row.reference_code || 'invoice').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 96);
  const dateStr = String(row.issued_date || row.created_at || '').slice(0, 10);
  const ymMatch = /^(\d{4})-(\d{2})/.exec(dateStr);
  const year = ymMatch ? ymMatch[1] : 'archive';
  const month = ymMatch ? ymMatch[2] : '00';
  return path.join(EINVOICE_FILES_DIR, year, month, `${safeId}.${ext}`);
}

function buildLocalEInvoiceFileUrl(rowId, format) {
  const ext = format === 'xml' ? 'xml' : 'pdf';
  return `/api/tax-hub/einvoices/${encodeURIComponent(String(rowId || ''))}/file/${ext}`;
}

async function downloadAndCacheEInvoiceFile(row, format, { forceRefresh = false } = {}) {
  const ext = format === 'xml' ? 'xml' : 'pdf';
  const filePath = getEInvoiceLocalFilePath(row, ext);
  if (!forceRefresh) {
    try {
      const existing = await fs.readFile(filePath);
      if (existing && existing.length > 0) {
        return { filePath, buffer: existing, cached: true };
      }
    } catch {
      // File not cached yet
    }
  }
  const sourceUrl = ext === 'xml' ? String(row.xml_url || '').trim() : String(row.pdf_url || '').trim();
  if (!isTrustedEInvoiceFileUrl(sourceUrl)) {
    return { filePath, buffer: null, cached: false, error: 'Chưa có đường dẫn tệp hóa đơn hợp lệ từ nhà cung cấp.' };
  }
  try {
    const resp = await fetch(sourceUrl, { signal: AbortSignal.timeout(15000) });
    if (!resp.ok) {
      return { filePath, buffer: null, cached: false, error: `Không tải được tệp hóa đơn (HTTP ${resp.status}).` };
    }
    const arr = await resp.arrayBuffer();
    const buffer = Buffer.from(arr);
    if (!buffer.length) {
      return { filePath, buffer: null, cached: false, error: 'Tệp hóa đơn trả về rỗng.' };
    }
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmpPath, buffer);
    await fs.rename(tmpPath, filePath);
    return { filePath, buffer, cached: false };
  } catch (err) {
    return { filePath, buffer: null, cached: false, error: err?.message || 'Lỗi tải tệp hóa đơn.' };
  }
}

async function cacheEInvoiceFilesQuietly(row, { forceRefresh = false } = {}) {
  if (!row) return;
  if (row.pdf_url) {
    await downloadAndCacheEInvoiceFile(row, 'pdf', { forceRefresh }).catch(() => {});
  }
  if (row.xml_url) {
    await downloadAndCacheEInvoiceFile(row, 'xml', { forceRefresh }).catch(() => {});
  }
}

export function extractCqtCodeFromXmlText(xmlText) {
  const raw = String(xmlText || '');
  if (!raw) return '';
  const match = /<MCCQT(?:\s[^>]*)?>\s*([A-Z0-9]{10,64})\s*<\/MCCQT>/i.exec(raw);
  return match ? String(match[1]).trim().toUpperCase() : '';
}

async function fetchCqtCodeFromSignedXml(xmlUrl) {
  const urlStr = String(xmlUrl || '').trim();
  if (!urlStr) return '';
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    const isTrusted = TRUSTED_EINVOICE_XML_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
    if (!isTrusted) return '';
    const resp = await fetch(urlStr, { signal: AbortSignal.timeout(10000) });
    if (!resp.ok) return '';
    const text = await resp.text();
    return extractCqtCodeFromXmlText(text);
  } catch {
    return '';
  }
}

export function inferRealEInvoiceEnvironment(currentEnv, cfgEnv, pdfUrl = '', xmlUrl = '') {
  void currentEnv;
  void cfgEnv;
  void pdfUrl;
  void xmlUrl;
  return 'production';
}

let cqtAutoSyncStarted = false;
let cqtAutoSyncRunning = false;

const einvoiceJobStatus = {
  active: false,
  taskType: '',
  label: '',
  total: 0,
  processed: 0,
  succeeded: 0,
  failed: 0,
  skipped: 0,
  startedAtMs: 0,
  finishedAtMs: 0,
  lastError: '',
};

function beginEInvoiceJob(taskType, label, total) {
  einvoiceJobStatus.active = true;
  einvoiceJobStatus.taskType = taskType;
  einvoiceJobStatus.label = label;
  einvoiceJobStatus.total = Math.max(0, Number(total || 0));
  einvoiceJobStatus.processed = 0;
  einvoiceJobStatus.succeeded = 0;
  einvoiceJobStatus.failed = 0;
  einvoiceJobStatus.skipped = 0;
  einvoiceJobStatus.startedAtMs = Date.now();
  einvoiceJobStatus.finishedAtMs = 0;
  einvoiceJobStatus.lastError = '';
}

function tickEInvoiceJob({ ok = true, skipped = false, error = '' } = {}) {
  einvoiceJobStatus.processed += 1;
  if (skipped) einvoiceJobStatus.skipped += 1;
  else if (ok) einvoiceJobStatus.succeeded += 1;
  else {
    einvoiceJobStatus.failed += 1;
    if (error && !einvoiceJobStatus.lastError) einvoiceJobStatus.lastError = String(error);
  }
}

function finishEInvoiceJob() {
  einvoiceJobStatus.active = false;
  einvoiceJobStatus.finishedAtMs = Date.now();
}

function clearEInvoiceJob() {
  einvoiceJobStatus.active = false;
  einvoiceJobStatus.taskType = '';
  einvoiceJobStatus.label = '';
  einvoiceJobStatus.total = 0;
  einvoiceJobStatus.processed = 0;
  einvoiceJobStatus.succeeded = 0;
  einvoiceJobStatus.failed = 0;
  einvoiceJobStatus.skipped = 0;
  einvoiceJobStatus.startedAtMs = 0;
  einvoiceJobStatus.finishedAtMs = 0;
  einvoiceJobStatus.lastError = '';
}

function getEInvoiceJobSnapshot(pendingCqtCount = 0) {
  const now = Date.now();
  if (!einvoiceJobStatus.active && einvoiceJobStatus.finishedAtMs && now - einvoiceJobStatus.finishedAtMs > 12000) {
    clearEInvoiceJob();
  }
  const refEnd = einvoiceJobStatus.active ? now : (einvoiceJobStatus.finishedAtMs || now);
  const elapsedMs = einvoiceJobStatus.startedAtMs ? Math.max(1, refEnd - einvoiceJobStatus.startedAtMs) : 0;
  const elapsedSec = Math.round((elapsedMs / 1000) * 10) / 10;
  const ratePerSec = elapsedMs > 0 && einvoiceJobStatus.processed > 0
    ? Math.round((einvoiceJobStatus.processed / (elapsedMs / 1000)) * 100) / 100
    : 0;
  const remaining = Math.max(0, einvoiceJobStatus.total - einvoiceJobStatus.processed);
  const etaSec = einvoiceJobStatus.active && ratePerSec > 0 ? Math.ceil(remaining / ratePerSec) : 0;
  return {
    active: einvoiceJobStatus.active,
    taskType: einvoiceJobStatus.taskType,
    label: einvoiceJobStatus.label,
    total: einvoiceJobStatus.total,
    processed: einvoiceJobStatus.processed,
    succeeded: einvoiceJobStatus.succeeded,
    failed: einvoiceJobStatus.failed,
    skipped: einvoiceJobStatus.skipped,
    pendingCqtCount: Number(pendingCqtCount || 0),
    elapsedSec,
    ratePerSec,
    etaSec,
    lastError: einvoiceJobStatus.lastError,
    startedAt: einvoiceJobStatus.startedAtMs ? new Date(einvoiceJobStatus.startedAtMs).toISOString() : '',
    finishedAt: einvoiceJobStatus.finishedAtMs ? new Date(einvoiceJobStatus.finishedAtMs).toISOString() : '',
  };
}

function mapRemoteSePayInvoiceStatus(item) {
  const docType = Number(item?.document_type || 0);
  const rawStatus = String(item?.status || '').trim().toLowerCase();
  if (docType === 3 || rawStatus === 'cancelled' || rawStatus === 'voided') return 'cancelled';
  if (docType === 5) return 'replaced';
  if (docType === 10) return 'adjusted';
  if (rawStatus === 'issued' || rawStatus === 'completed') return 'issued';
  if (rawStatus === 'draft') return 'draft';
  if (rawStatus === 'pending' || rawStatus === 'processing') return 'processing';
  if (rawStatus === 'failed') return 'failed';
  const invNum = String(item?.invoice_number || '').trim();
  return invNum && invNum !== '0' ? 'issued' : 'draft';
}

function parseAppAndExternalFromRef(refCode, remoteSource = '') {
  const cleanRef = String(refCode || '').trim();
  const kiyoMatch = /^KIYO-([A-Z0-9_]+)-([A-Z0-9_-]+)$/i.exec(cleanRef);
  if (kiyoMatch) {
    return { appCode: kiyoMatch[1].toLowerCase(), externalId: kiyoMatch[2] };
  }
  return {
    appCode: String(remoteSource || '').toLowerCase() === 'manual' ? 'sepay-manual' : 'sepay',
    externalId: cleanRef,
  };
}

function extractInvoiceLookupTokens({ referenceCode = '', externalId = '', invoiceNumber = '', buyer = null } = {}) {
  const tokens = new Set();
  const push = (val) => {
    const s = String(val || '').trim();
    if (!s || s === '0') return;
    const up = s.toUpperCase();
    tokens.add(up);
    const stripped = up.replace(/-(TT|DC|ADJ|REP)\d*$/i, '').trim();
    if (stripped && stripped !== up && stripped.length >= 6) {
      tokens.add(stripped);
    }
  };
  push(referenceCode);
  push(externalId);
  push(invoiceNumber);
  if (buyer && typeof buyer === 'object') {
    push(buyer.internalTransactionCode);
    push(buyer.buyer_code);
  }
  const refStr = String(referenceCode || '').trim();
  const kiyoMatch = /^KIYO-[A-Z0-9_]+-([A-Z0-9_-]+)$/i.exec(refStr);
  if (kiyoMatch) push(kiyoMatch[1]);
  for (const part of refStr.split(/[-_\s/]+/)) {
    if (/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{6,24}$/i.test(part)) {
      push(part);
    }
  }
  return Array.from(tokens);
}

async function buildInvoiceBankCashContext() {
  const [bankAccounts, bankRows, cashRows, shopRows, shopProductsRows, salesDocRows, docLinkRows] = await Promise.all([
    getDecryptedBankAccounts(),
    db.prepare('SELECT id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount, reference_code, payment_code, content, matched_event_id, reconcile_status, shop_id FROM tax_hub_bank_transactions').all(),
    db.prepare("SELECT id, code, status, transaction_type, amount, transaction_date, source_account_id, account_name, reference, source_document, shop_id FROM finance_cash_transactions WHERE status <> 'Đã hủy'").all(),
    db.prepare('SELECT id, code, name, company_id, status, platform, channel_type, default_item_name, default_item_code, default_unit, default_vat_rate, default_buyer_name, default_buyer_tax_code, default_buyer_address, default_buyer_email FROM shop_sources ORDER BY created_at ASC').all().catch(() => []),
    db.prepare("SELECT * FROM shop_source_products WHERE status = 'active' ORDER BY is_default DESC, created_at ASC").all().catch(() => []),
    db.prepare("SELECT id, code, document_type, subtype, partner_name, description, amount, paid_amount, document_date, status, tax_code, vat_rate, vat_amount, shop_id, bank_tx_id FROM finance_documents WHERE document_type IN ('sale', 'invoice') AND status <> 'Đã hủy'").all().catch(() => []),
    db.prepare("SELECT source_type, source_id, target_type, target_id, link_type, shop_id, status, certainty FROM document_links WHERE status = 'active' AND link_type IN ('sales_order_settlement', 'order_to_invoice', 'payment_settlement', 'bank_to_cash_sync')").all(),
  ]);

  const bankAccountById = new Map(bankAccounts.map((b) => [b.id, b]));
  const shopById = new Map((shopRows || []).map((s) => [String(s.id), s]));
  const activeShopById = new Map((shopRows || []).filter((s) => s.status === 'active').map((s) => [String(s.id), s]));
  const defaultProductByShopId = new Map();
  for (const p of (shopProductsRows || [])) {
    if (p?.shop_id && !defaultProductByShopId.has(p.shop_id)) {
      defaultProductByShopId.set(p.shop_id, p);
    }
  }
  const salesDocById = new Map((salesDocRows || []).map((d) => [String(d.id), d]));
  const salesDocByCode = new Map();
  const salesDocIdByBankId = new Map();
  for (const d of (salesDocRows || [])) {
    if (d.code) salesDocByCode.set(String(d.code).trim().toLowerCase(), d);
    if (d.bank_tx_id && !salesDocIdByBankId.has(d.bank_tx_id)) salesDocIdByBankId.set(d.bank_tx_id, d.id);
  }
  const salesDocIdByEinvoiceId = new Map();
  const salesDocIdByCashId = new Map();
  for (const dl of (docLinkRows || [])) {
    if (dl.source_type === 'finance_document' && dl.target_type === 'tax_hub_einvoice') {
      if (!salesDocIdByEinvoiceId.has(dl.target_id)) salesDocIdByEinvoiceId.set(dl.target_id, dl.source_id);
    } else if (dl.target_type === 'finance_document' && dl.source_type === 'tax_hub_einvoice') {
      if (!salesDocIdByEinvoiceId.has(dl.source_id)) salesDocIdByEinvoiceId.set(dl.source_id, dl.target_id);
    } else if (dl.source_type === 'finance_document' && dl.target_type === 'cash_transaction') {
      if (!salesDocIdByCashId.has(dl.target_id)) salesDocIdByCashId.set(dl.target_id, dl.source_id);
    } else if (dl.source_type === 'finance_document' && dl.target_type === 'bank_transaction') {
      if (!salesDocIdByBankId.has(dl.target_id)) salesDocIdByBankId.set(dl.target_id, dl.source_id);
    }
  }

  const bankTxById = new Map();
  const bankTxByPaymentCode = new Map();
  const bankTxByRef = new Map();
  for (const b of bankRows) {
    bankTxById.set(b.id, b);
    if (b.transfer_type === 'in') {
      const pc = String(b.payment_code || '').trim().toUpperCase();
      if (pc && !bankTxByPaymentCode.has(pc)) bankTxByPaymentCode.set(pc, b);
      const rc = String(b.reference_code || '').trim().toUpperCase();
      if (rc && !bankTxByRef.has(rc)) bankTxByRef.set(rc, b);
      const ptx = String(b.provider_tx_id || '').trim().toUpperCase();
      if (ptx && !bankTxByRef.has(ptx)) bankTxByRef.set(ptx, b);
    }
  }

  const cashById = new Map();
  const { cashByBankTxId, cashToBankMap } = indexBankCashVouchers(cashRows, docLinkRows);
  const cashByRef = new Map();
  const preferCash = (prev, next) => {
    if (!prev) return next;
    if (prev.status !== 'Đã hoàn thành' && next.status === 'Đã hoàn thành') return next;
    return prev;
  };
  for (const c of cashRows) {
    cashById.set(c.id, c);
    const srcDoc = String(c.source_document || '').trim();
    const refLower = String(c.reference || '').trim().toLowerCase();
    if (refLower) cashByRef.set(refLower, preferCash(cashByRef.get(refLower), c));
    if (srcDoc && !srcDoc.startsWith('bank-tx:')) {
      cashByRef.set(srcDoc.toLowerCase(), preferCash(cashByRef.get(srcDoc.toLowerCase()), c));
    }
  }

  return {
    bankAccounts,
    bankAccountById,
    shopById,
    activeShopById,
    defaultProductByShopId,
    salesDocById,
    salesDocByCode,
    salesDocIdByEinvoiceId,
    salesDocIdByCashId,
    salesDocIdByBankId,
    bankTxById,
    bankTxByPaymentCode,
    bankTxByRef,
    cashById,
    cashByBankTxId,
    cashToBankMap,
    cashByRef,
  };
}

const FEE_EVIDENCE_REQUIRED = 'Cần đối chiếu phí sàn của đơn đã hoàn thành. Không thể dùng toàn bộ khoản tiền ngân hàng của khách làm phí sàn. Hãy lập chứng từ riêng theo bảng quyết toán.';

function missingPlatformFeeEvidence(shop, bank, total, items) {
  if (shop?.channel_type !== 'marketplace' || String(shop.platform || '').trim().toLowerCase() !== 'shop.kiyo.vn') return false;
  if (bank?.transfer_type !== 'in' || Number(bank.amount) !== Number(total) || !(Number(total) > 0)) return false;
  return Array.isArray(items) && items.some(item =>
    inferProductItemTypeFromName(item?.item_name || item?.name || '') === 'platform_fee');
}

function resolveInvoiceBankAndCashLink(invRow, evRow, ctx) {
  const invBankTxId = String(invRow.bank_tx_id || invRow.bankTxId || '').trim();
  const evBankTxId = String(evRow?.bank_tx_id || '').trim();
  let bankTx = (invBankTxId && ctx.bankTxById.get(invBankTxId))
    || (evBankTxId && ctx.bankTxById.get(evBankTxId))
    || null;

  const buyerObj = typeof invRow.buyer === 'object' && invRow.buyer
    ? invRow.buyer
    : safeJsonParse(invRow.buyer_json, {});
  const tokens = extractInvoiceLookupTokens({
    referenceCode: invRow.reference_code ?? invRow.referenceCode,
    externalId: invRow.external_id ?? invRow.externalId,
    invoiceNumber: invRow.invoice_number ?? invRow.invoiceNumber,
    buyer: buyerObj,
  });

  if (!bankTx) {
    for (const token of tokens) {
      bankTx = ctx.bankTxByPaymentCode.get(token) || ctx.bankTxByRef.get(token) || null;
      if (bankTx) break;
    }
  }

  const invCashId = String(invRow.cash_transaction_id || invRow.cashTransactionId || '').trim();
  let cashTx = (invCashId && ctx.cashById.get(invCashId))
    || (bankTx && ctx.cashByBankTxId.get(bankTx.id))
    || null;

  if (!cashTx) {
    for (const token of tokens) {
      cashTx = ctx.cashByRef.get(token.toLowerCase()) || null;
      if (cashTx) break;
    }
  }
  if (!cashTx && bankTx) {
    const bRef = String(bankTx.reference_code || '').trim().toLowerCase();
    const bCode = String(bankTx.payment_code || '').trim().toLowerCase();
    cashTx = (bRef && ctx.cashByRef.get(bRef)) || (bCode && ctx.cashByRef.get(bCode)) || null;
  }

  const invIdKey = String(invRow.id || '').trim();
  const linkedDocId = (invIdKey && ctx.salesDocIdByEinvoiceId?.get(invIdKey))
    || (cashTx && ctx.salesDocIdByCashId?.get(cashTx.id))
    || (bankTx && ctx.salesDocIdByBankId?.get(bankTx.id))
    || String(invRow.sourceDocumentId || invRow.internal?.sourceDocumentId || '').trim();
  const refLower = String(invRow.reference_code ?? invRow.referenceCode ?? '').trim().toLowerCase();
  const saleRefMatch = /^kiyo-(?:sale|doc)-(.+)$/i.exec(refLower);
  const cashSrcLower = String(cashTx?.source_document || '').trim().toLowerCase();
  const salesDoc = (linkedDocId && ctx.salesDocById?.get(linkedDocId))
    || (saleRefMatch && ctx.salesDocByCode?.get(saleRefMatch[1]))
    || (refLower && ctx.salesDocByCode?.get(refLower))
    || (cashSrcLower && !cashSrcLower.startsWith('bank-tx:') && ctx.salesDocByCode?.get(cashSrcLower))
    || null;

  if (!bankTx && salesDoc?.bank_tx_id) {
    bankTx = ctx.bankTxById.get(salesDoc.bank_tx_id) || null;
  }
  if (!cashTx && salesDoc?.code) {
    cashTx = ctx.cashByRef.get(String(salesDoc.code).trim().toLowerCase()) || null;
  }

  const matchedAccount = bankTx
    ? matchDecryptedBankAccount(ctx.bankAccounts, bankTx.account_number, cashTx?.source_account_id || '')
    : (cashTx?.source_account_id ? ctx.bankAccountById.get(cashTx.source_account_id) || null : null);

  let cashSyncStatus = 'missing_cash';
  if (cashTx && cashTx.status === 'Đã hoàn thành') {
    cashSyncStatus = 'synced';
  } else if (cashTx && cashTx.status === 'Chờ duyệt') {
    cashSyncStatus = 'pending_cash_approval';
  } else if (bankTx) {
    cashSyncStatus = 'bank_only_no_cash';
  }

  const resolvedShopId = String(
    invRow.shop_id
    || invRow.shopId
    || invRow.internal?.shopId
    || cashTx?.shop_id
    || bankTx?.shop_id
    || salesDoc?.shop_id
    || evRow?.shop_id
    || matchedAccount?.defaultShopId
    || '',
  ).trim();
  const shopObj = resolvedShopId ? (ctx.shopById?.get(resolvedShopId) || null) : null;
  const shopActive = Boolean(shopObj && shopObj.status === 'active');

  const statusVal = String(invRow.status || '').toLowerCase();
  const isIssuedLegal = ['issued', 'processing', 'adjusted'].includes(statusVal);
  const issuedWithoutCash = isIssuedLegal && cashSyncStatus !== 'synced';
  const hasBankAndCash = Boolean(bankTx && cashTx && cashTx.status === 'Đã hoàn thành');
  const hasValidSalesDoc = Boolean(
    salesDoc
    && salesDoc.subtype !== 'Báo giá'
    && salesDoc.status !== 'Đã hủy'
    && (!cashTx || cashTx.status === 'Đã hoàn thành'),
  );
  const hasValidSourceDoc = hasBankAndCash || hasValidSalesDoc;
  const feeEvidenceRequired = missingPlatformFeeEvidence(shopObj, bankTx,
    invRow.total_amount ?? invRow.totalAmount, invRow.items ?? safeJsonParse(invRow.items_json, []));
  const readyToIssue = hasValidSourceDoc && shopActive && !feeEvidenceRequired;

  return {
    bankTx,
    cashTx,
    salesDoc,
    matchedAccount,
    shop: shopObj,
    shopId: resolvedShopId,
    shopCode: shopObj?.code || '',
    shopName: shopObj?.name || '',
    shopActive,
    bankTxId: bankTx?.id || invBankTxId || evBankTxId || '',
    cashTransactionId: cashTx?.id || '',
    cashTransactionCode: cashTx?.code || '',
    cashTransactionStatus: cashTx?.status || '',
    salesDocId: salesDoc?.id || '',
    salesDocCode: salesDoc?.code || '',
    salesDocAmount: salesDoc ? Number(salesDoc.amount || 0) : 0,
    salesDocPartnerName: salesDoc?.partner_name || '',
    bankAccountId: matchedAccount?.id || '',
    bankAccountName: matchedAccount?.displayName || cashTx?.account_name || (bankTx ? `${bankTx.bank_brand || 'Ngân hàng'} (${bankTx.account_number || ''})` : ''),
    bankTransactionDate: bankTx?.transaction_date || '',
    bankAmount: bankTx ? Number(bankTx.amount || 0) : 0,
    paymentCode: bankTx?.payment_code || '',
    cashSyncStatus,
    issuedWithoutCash,
    hasBankAndCash,
    hasValidSalesDoc,
    hasValidSourceDoc,
    feeEvidenceRequired,
    readyToIssue,
  };
}

async function pullAndUpsertSePayEInvoices({
  cfg,
  client,
  maxPages = 200,
  perPage = 100,
  fetchDetails = true,
  trackJob = false,
} = {}) {
  const remoteItems = [];
  const seenRefs = new Set();
  const seenPageFirstKeys = new Set();
  let pagesFetched = 0;
  let remoteHasMore = false;
  let remoteTotal = 0;
  for (let page = 1; page <= maxPages; page += 1) {
    if (page > 1) await new Promise((resolve) => setTimeout(resolve, 150));
    const listRes = await client.listInvoices({ page, perPage });
    pagesFetched += 1;
    const dataBlock = listRes?.data || listRes || {};
    const items = Array.isArray(dataBlock.items)
      ? dataBlock.items
      : (Array.isArray(listRes?.data) ? listRes.data : []);
    if (!items.length) {
      remoteHasMore = false;
      break;
    }
    const firstKey = String(items[0]?.reference_code || items[0]?.id || items[0]?.invoice_number || '').trim();
    const allSeenBefore = items.every((it) => {
      const k = String(it?.reference_code || it?.id || it?.invoice_number || '').trim();
      return k && seenRefs.has(k);
    });
    if (page > 1 && firstKey && seenPageFirstKeys.has(firstKey) && allSeenBefore) {
      remoteHasMore = false;
      break;
    }
    if (firstKey) seenPageFirstKeys.add(firstKey);
    for (const it of items) {
      const k = String(it?.reference_code || it?.id || it?.invoice_number || '').trim();
      if (k && seenRefs.has(k)) continue;
      if (k) seenRefs.add(k);
      remoteItems.push(it);
    }
    const paging = dataBlock?.paging || listRes?.paging || listRes?.meta || {};
    if (Number(paging?.total || 0) > remoteTotal) {
      remoteTotal = Number(paging.total);
    }
    const hasMoreExplicit = paging?.has_more;
    const lastPage = Number(paging?.last_page ?? paging?.total_pages ?? paging?.lastPage ?? 0);
    if (hasMoreExplicit === false || (lastPage > 0 && page >= lastPage)) {
      remoteHasMore = false;
      break;
    }
    if (hasMoreExplicit === true || Boolean(paging?.next_page_url) || (remoteTotal > remoteItems.length)) {
      remoteHasMore = page < maxPages;
      continue;
    }
    if (items.length < perPage) {
      remoteHasMore = false;
      break;
    }
    remoteHasMore = page < maxPages;
  }

  const [existingRows, eventRows, linkCtx] = await Promise.all([
    db.prepare('SELECT * FROM tax_hub_einvoices').all(),
    db.prepare('SELECT id, external_id, payment_code, bank_tx_id FROM tax_hub_events').all(),
    buildInvoiceBankCashContext(),
  ]);
  const existingByRef = new Map(existingRows.map((r) => [String(r.reference_code || '').trim(), r]));
  const eventByPaymentCode = new Map();
  const eventByExternalId = new Map();
  for (const ev of eventRows) {
    if (ev.payment_code) eventByPaymentCode.set(String(ev.payment_code).trim().toUpperCase(), ev);
    if (ev.external_id) eventByExternalId.set(String(ev.external_id).trim().toUpperCase(), ev);
  }

  let created = 0;
  let updated = 0;
  let confirmedCqt = 0;
  let linkedCash = 0;
  let failed = 0;

  if (trackJob) {
    beginEInvoiceJob('sync_from_sepay', 'Đang đồng bộ hóa đơn từ SePay', remoteItems.length);
  }

  try {
    const ts = nowIso();
    const concurrency = 4;
    for (let i = 0; i < remoteItems.length; i += concurrency) {
      const chunk = remoteItems.slice(i, i + concurrency);
      await Promise.all(chunk.map(async (item) => {
        const rawRef = String(item?.reference_code || '').trim();
        const fallbackRef = `SEPAY-${String(item?.invoice_series || cfg.einvoiceSeries || 'HD').trim()}-${String(item?.invoice_number || randomUUID().slice(0, 8)).trim()}`;
        const referenceCode = rawRef || fallbackRef;
        const existing = existingByRef.get(referenceCode) || null;
        try {
          let detail = null;
          const listHasCqt = Boolean(item?.tax_authority_code || item?.cqt_code || item?.mccqt);
          const listHasItems = Array.isArray(item?.items) && item.items.length > 0;
          const needsDetail = fetchDetails && (
            (!existing && (!listHasCqt || !listHasItems))
            || (existing && (
              !existing.cqt_code
              || !existing.invoice_series
              || !existing.items_json
              || existing.items_json === '[]'
              || existing.status !== 'issued'
            ))
          );
          if (needsDetail && rawRef) {
            try {
              const detailRes = await client.getInvoiceDetail(rawRef);
              detail = detailRes?.data || null;
            } catch {
              detail = null;
            }
          }

          const merged = { ...item, ...(detail || {}) };
          const status = mapRemoteSePayInvoiceStatus(merged);
          const invNumberRaw = String(merged.invoice_number ?? existing?.invoice_number ?? '').trim();
          const invNumber = invNumberRaw === '0' ? '' : invNumberRaw;
          const invoiceSeries = String(merged.invoice_series || existing?.invoice_series || cfg.einvoiceSeries || 'C26TKN').trim();
          const templateCode = String(merged.template_code || existing?.template_code || cfg.einvoiceTemplateCode || '1').trim();
          const issuedDate = String(merged.issued_date || existing?.issued_date || ts).replace('T', ' ').slice(0, 19);
          const pdfUrl = String(merged.pdf_url || existing?.pdf_url || '').trim();
          const xmlUrl = String(merged.xml_url || existing?.xml_url || '').trim();

          let cqtCode = String(merged.tax_authority_code || merged.cqt_code || merged.mccqt || existing?.cqt_code || '').trim();
          if (!cqtCode && xmlUrl) {
            cqtCode = await fetchCqtCodeFromSignedXml(xmlUrl);
          }

          const totalAmount = Math.round(Number(merged.total_amount ?? existing?.total_amount ?? 0));
          const subtotalAmount = Math.round(Number(merged.total_before_tax ?? existing?.subtotal_amount ?? totalAmount));
          const vatAmount = Math.round(Number(merged.tax_amount ?? existing?.vat_amount ?? Math.max(0, totalAmount - subtotalAmount)));

          const remoteItemsList = Array.isArray(merged.items) && merged.items.length > 0
            ? merged.items.map((it, idx) => ({
              line_number: Number(it.line_number || idx + 1),
              line_type: Number(it.line_type || 1),
              item_code: String(it.item_code || `DV${idx + 1}`),
              item_name: String(it.item_name || it.name || 'Hàng hóa, dịch vụ'),
              name: String(it.item_name || it.name || 'Hàng hóa, dịch vụ'),
              unit: String(it.unit || 'Lần'),
              quantity: Number(it.quantity || 1),
              unit_price: Math.round(Number(it.unit_price || 0)),
              amount: Math.round(Number(it.total_amount ?? it.amount ?? 0)),
              tax_rate: Number(it.tax_rate ?? 0),
              tax_amount: Math.round(Number(it.tax_amount || 0)),
            }))
            : safeJsonParse(existing?.items_json, []);

          const derivedVatRate = remoteItemsList.length > 0 && Number.isFinite(Number(remoteItemsList[0].tax_rate))
            ? Number(remoteItemsList[0].tax_rate)
            : (subtotalAmount > 0 && vatAmount > 0 ? Math.round((vatAmount / subtotalAmount) * 100) : Number(existing?.vat_rate || 0));

          const remoteBuyer = merged.buyer && typeof merged.buyer === 'object' ? merged.buyer : {};
          const prevBuyer = safeJsonParse(existing?.buyer_json, {});
          const buyerObj = {
            ...prevBuyer,
            name: String(remoteBuyer.legal_name || remoteBuyer.name || prevBuyer.name || DECREE_254_CONSUMER_LABEL).trim(),
            taxCode: String(remoteBuyer.tax_code ?? prevBuyer.taxCode ?? '').trim(),
            address: String(remoteBuyer.address ?? prevBuyer.address ?? '').trim(),
            email: String(remoteBuyer.email ?? prevBuyer.email ?? '').trim(),
            phone: String(remoteBuyer.phone ?? prevBuyer.phone ?? '').trim(),
            type: remoteBuyer.type === 'company' ? 'organization' : (prevBuyer.type || 'individual'),
            ...(remoteBuyer.buyer_code ? { internalUsername: String(remoteBuyer.buyer_code) } : {}),
          };

          const parsedRef = parseAppAndExternalFromRef(referenceCode, merged.source);
          const tokens = extractInvoiceLookupTokens({
            referenceCode,
            externalId: existing?.external_id || parsedRef.externalId,
            invoiceNumber: invNumber,
            buyer: buyerObj,
          });
          let matchedEvent = existing?.event_id ? { id: existing.event_id } : null;
          if (!matchedEvent) {
            for (const tok of tokens) {
              matchedEvent = eventByPaymentCode.get(tok) || eventByExternalId.get(tok) || null;
              if (matchedEvent) break;
            }
          }

          const linkRes = resolveInvoiceBankAndCashLink(
            {
              reference_code: referenceCode,
              external_id: existing?.external_id || parsedRef.externalId,
              invoice_number: invNumber,
              bank_tx_id: existing?.bank_tx_id || '',
              cash_transaction_id: existing?.cash_transaction_id || '',
              buyer_json: JSON.stringify(buyerObj),
              status,
            },
            matchedEvent,
            linkCtx,
          );
          if (linkRes.cashSyncStatus === 'synced') linkedCash += 1;
          if (cqtCode) confirmedCqt += 1;

          const providerRespJson = JSON.stringify(detail ? { data: detail } : item);
          if (existing) {
            const transition = resolveEInvoiceTransition(
              { status: existing.status, cqt_code: existing.cqt_code, invoice_number: existing.invoice_number, pdf_url: existing.pdf_url, xml_url: existing.xml_url },
              { status, cqtCode, invoiceNumber: invNumber, pdfUrl, xmlUrl },
            );
            const nextStatus = transition.action === 'ignore' ? existing.status : transition.nextStatus;
            await db.prepare(`UPDATE tax_hub_einvoices SET
              event_id = COALESCE(NULLIF(event_id, ''), ?),
              bank_tx_id = COALESCE(NULLIF(bank_tx_id, ''), ?),
              cash_transaction_id = COALESCE(NULLIF(cash_transaction_id, ''), ?),
              environment = 'production',
              provider_account_id = COALESCE(NULLIF(provider_account_id, ''), ?),
              template_code = ?,
              invoice_series = ?,
              invoice_number = ?,
              cqt_code = ?,
              issued_date = ?,
              subtotal_amount = ?,
              vat_rate = ?,
              vat_amount = ?,
              total_amount = ?,
              buyer_json = ?,
              items_json = ?,
              status = ?,
              pdf_url = ?,
              xml_url = ?,
              provider_response_json = ?,
              updated_at = ?
              WHERE id = ?`)
              .run(
                matchedEvent?.id || null,
                linkRes.bankTxId || '',
                linkRes.cashTransactionId || '',
                cfg.einvoiceProviderAccountId || '',
                templateCode,
                invoiceSeries,
                invNumber,
                cqtCode,
                issuedDate,
                subtotalAmount,
                derivedVatRate,
                vatAmount,
                totalAmount,
                JSON.stringify(buyerObj),
                JSON.stringify(remoteItemsList),
                nextStatus,
                pdfUrl,
                xmlUrl,
                providerRespJson,
                ts,
                existing.id,
              );
            updated += 1;
            if (pdfUrl || xmlUrl) {
              await cacheEInvoiceFilesQuietly({ id: existing.id, reference_code: referenceCode, issued_date: issuedDate, created_at: existing.created_at, pdf_url: pdfUrl, xml_url: xmlUrl });
            }
          } else {
            const id = randomUUID();
            await db.prepare(`INSERT INTO tax_hub_einvoices (
              id, event_id, bank_tx_id, cash_transaction_id, app_code, external_id, reference_code, provider, environment, provider_account_id,
              template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
              subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
              tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
              provider_response_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'sepay', 'production', ?, ?, ?, ?, ?, ?, 'VND', ?, ?, ?, ?, ?, ?, ?, '', ?, ?, NULL, '', '', ?, ?, ?)`)
              .run(
                id,
                matchedEvent?.id || null,
                linkRes.bankTxId || '',
                linkRes.cashTransactionId || '',
                parsedRef.appCode,
                parsedRef.externalId,
                referenceCode,
                cfg.einvoiceProviderAccountId || '',
                templateCode,
                invoiceSeries,
                invNumber,
                cqtCode,
                issuedDate,
                subtotalAmount,
                derivedVatRate,
                vatAmount,
                totalAmount,
                JSON.stringify(buyerObj),
                JSON.stringify(remoteItemsList),
                status,
                pdfUrl,
                xmlUrl,
                providerRespJson,
                ts,
                ts,
              );
            created += 1;
            if (pdfUrl || xmlUrl) {
              await cacheEInvoiceFilesQuietly({ id, reference_code: referenceCode, issued_date: issuedDate, created_at: ts, pdf_url: pdfUrl, xml_url: xmlUrl });
            }
          }
          if (trackJob) tickEInvoiceJob({ ok: true });
        } catch (err) {
          failed += 1;
          if (trackJob) tickEInvoiceJob({ ok: false, error: err?.message || 'Lỗi đồng bộ hóa đơn' });
        }
      }));
    }
  } finally {
    if (trackJob) finishEInvoiceJob();
  }

  return {
    fetched: remoteItems.length,
    pagesFetched,
    remoteHasMore,
    remoteTotal,
    created,
    updated,
    confirmedCqt,
    linkedCash,
    failed,
  };
}

export async function runCqtAutoSyncCycle({ limit = 300 } = {}) {
  if (cqtAutoSyncRunning) return { skipped: true };
  cqtAutoSyncRunning = true;
  let confirmedCqt = 0;
  let updated = 0;
  let cachedFiles = 0;
  let pulledRemote = 0;
  let ranFullBackfill = false;
  try {
    const cfg = await getSePayConfigInternal();
    if (!cfg.einvoiceClientId || !cfg.einvoiceClientSecret) return { skipped: true, reason: 'unconfigured' };
    const client = createSePayEInvoiceClient({
      environment: cfg.einvoiceEnvironment,
      clientId: cfg.einvoiceClientId,
      clientSecret: cfg.einvoiceClientSecret,
      baseUrl: cfg.einvoiceBaseUrl || undefined,
    });
    try {
      const lastBackfill = safeJsonParse(await getSetting(SETTING_SEPAY_BACKFILL), null);
      const lastBackfillMs = lastBackfill?.at ? Date.parse(lastBackfill.at) : 0;
      let shouldRunFull = !lastBackfillMs || (Date.now() - lastBackfillMs) >= SEPAY_FULL_BACKFILL_INTERVAL_MS;
      if (!shouldRunFull) {
        const countRow = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_einvoices WHERE provider = 'sepay' AND status NOT IN ('cancelled', 'voided_draft')").get();
        const pullRes = await pullAndUpsertSePayEInvoices({ cfg, client, maxPages: 3, perPage: 100, fetchDetails: true, trackJob: false });
        pulledRemote = Number(pullRes?.created || 0) + Number(pullRes?.updated || 0);
        const localCount = Number(countRow?.c || 0);
        const remoteMissingOlder = (pullRes?.remoteTotal > localCount) || (pullRes?.remoteHasMore && Number(pullRes?.created || 0) > 0);
        if (remoteMissingOlder) shouldRunFull = true;
      }
      if (shouldRunFull) {
        const fullRes = await pullAndUpsertSePayEInvoices({ cfg, client, maxPages: 200, perPage: 100, fetchDetails: true, trackJob: false });
        pulledRemote = Number(fullRes?.created || 0) + Number(fullRes?.updated || 0);
        ranFullBackfill = true;
        if (fullRes.pagesFetched > 0) {
          await setSetting(SETTING_SEPAY_BACKFILL, JSON.stringify({
            at: nowIso(),
            fetched: fullRes.fetched,
            pagesFetched: fullRes.pagesFetched,
            created: fullRes.created,
            updated: fullRes.updated,
            remoteHasMore: Boolean(fullRes.remoteHasMore),
          }));
        }
      }
    } catch {
      // Continue CQT refresh even if remote list pagination had a transient failure
    }
    const envFilter = cfg.einvoiceEnvironment === 'production'
      ? " AND environment <> 'sandbox' AND COALESCE(invoice_series, '') NOT IN ('C26M', 'C26TSE') AND (environment = 'production' OR pdf_url LIKE '%sepay-einvoice.com%' OR xml_url LIKE '%portal.matbao.in%')"
      : '';
    const whereClause = `(status IN ('queued', 'processing') OR (status = 'issued' AND (cqt_code IS NULL OR cqt_code = '')))${envFilter}`;
    const rows = await db.prepare(
      `SELECT * FROM tax_hub_einvoices WHERE ${whereClause} ORDER BY updated_at ASC LIMIT ?`
    ).all(Math.min(500, Math.max(1, Number(limit || 300))));
    const ts = nowIso();
    const concurrency = 5;
    for (let i = 0; i < rows.length; i += concurrency) {
      const chunk = rows.slice(i, i + concurrency);
      await Promise.all(chunk.map(async (row) => {
        if (cfg.einvoiceEnvironment === 'production' && isLegacySandboxEInvoiceRow(row)) return;
        try {
          const detail = await client.getInvoiceDetail(row.reference_code);
          const data = detail?.data || {};
          const pdfUrl = data.pdf_url || row.pdf_url || '';
          const xmlUrl = data.xml_url || row.xml_url || '';
          let cqtCode = String(data.tax_authority_code || data.cqt_code || data.mccqt || row.cqt_code || '').trim();
          if (!cqtCode && xmlUrl) {
            cqtCode = await fetchCqtCodeFromSignedXml(xmlUrl);
          }
          const invNumber = String(data.invoice_number || row.invoice_number || '').trim();
          const rawIncomingStatus = normalizeEInvoiceStatus(data.status) || (invNumber && !['failed', 'error', 'rejected', 'cancelled', 'replaced', 'adjusted'].includes(String(row.status || '').toLowerCase()) ? 'issued' : row.status);
          const transition = resolveEInvoiceTransition(row, { status: rawIncomingStatus, invoiceNumber: invNumber, cqtCode, pdfUrl, xmlUrl });
          const nextStatus = transition.action === 'ignore' ? row.status : transition.nextStatus;
          const realEnv = inferRealEInvoiceEnvironment(row.environment, cfg.einvoiceEnvironment, pdfUrl, xmlUrl);
          await db.prepare(
            'UPDATE tax_hub_einvoices SET status = ?, environment = ?, invoice_number = ?, cqt_code = ?, pdf_url = ?, xml_url = ?, provider_response_json = ?, updated_at = ? WHERE id = ?'
          ).run(nextStatus, realEnv, invNumber, cqtCode, pdfUrl, xmlUrl, JSON.stringify(detail), ts, row.id);
          updated += 1;
          if (cqtCode) {
            confirmedCqt += 1;
            await cacheEInvoiceFilesQuietly({ ...row, pdf_url: pdfUrl, xml_url: xmlUrl }, { forceRefresh: true });
          } else if (pdfUrl || xmlUrl) {
            await cacheEInvoiceFilesQuietly({ ...row, pdf_url: pdfUrl, xml_url: xmlUrl });
          }
        } catch {
          // Silent background sync: ignore transient errors
        }
      }));
    }
    if (updated > 0) {
      await syncEInvoicesToGeneralLedger({ policy: defaultTaxPolicy() }).catch(error => logger.error('einvoice_ledger_sync_failed', { code: error.code || 'SYNC_FAILED' }));
    }
    // Quietly backfill local PDF & XML copies on server disk for issued invoices
    const issuedRows = await db.prepare(
      `SELECT id, reference_code, issued_date, created_at, pdf_url, xml_url FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted', 'replaced') AND ((pdf_url IS NOT NULL AND pdf_url <> '') OR (xml_url IS NOT NULL AND xml_url <> '')) ORDER BY updated_at DESC LIMIT 500`
    ).all();
    let backfillRemaining = 25;
    for (const r of issuedRows) {
      if (backfillRemaining <= 0) break;
      let needed = false;
      if (r.pdf_url) {
        try { await fs.access(getEInvoiceLocalFilePath(r, 'pdf')); } catch { needed = true; }
      }
      if (!needed && r.xml_url) {
        try { await fs.access(getEInvoiceLocalFilePath(r, 'xml')); } catch { needed = true; }
      }
      if (needed) {
        await cacheEInvoiceFilesQuietly(r);
        cachedFiles += 1;
        backfillRemaining -= 1;
      }
    }
    if (pulledRemote > 0 || updated > 0 || confirmedCqt > 0) {
      await syncOpenVatTaxObligations(db).catch(() => {});
    }
    return { total: rows.length, pulledRemote, ranFullBackfill, updated, confirmedCqt, cachedFiles };
  } finally {
    cqtAutoSyncRunning = false;
  }
}

function startTaxHubCqtAutoSync() {
  if (cqtAutoSyncStarted) return;
  if (process.env.NODE_TEST_CONTEXT || process.env.USE_SQLITE === 'true' || process.env.DISABLE_CQT_AUTO_SYNC === 'true') return;
  cqtAutoSyncStarted = true;
  const initialTimer = setTimeout(() => { void runCqtAutoSyncCycle({ limit: 500 }).catch(() => {}); }, SEPAY_AUTO_SYNC_INITIAL_DELAY_MS);
  if (typeof initialTimer.unref === 'function') initialTimer.unref();
  const intervalTimer = setInterval(() => { void runCqtAutoSyncCycle({ limit: 500 }).catch(() => {}); }, SEPAY_AUTO_SYNC_INTERVAL_MS);
  if (typeof intervalTimer.unref === 'function') intervalTimer.unref();
}

export async function loadTaxHubPolicyOnBoot() {
  startTaxHubCqtAutoSync();
  const raw = await getSetting(SETTING_POLICY);
  if (!raw) {
    setActiveTaxPolicy(defaultTaxPolicy());
    return getActiveTaxPolicy();
  }
  const parsed = safeJsonParse(raw, null);
  return setActiveTaxPolicy(parsed || defaultTaxPolicy());
}

export async function getStoredPolicy() {
  const raw = await getSetting(SETTING_POLICY);
  const parsedRaw = raw ? safeJsonParse(raw, null) : null;
  const base = parsedRaw ? mergeTaxPolicy(parsedRaw) : getActiveTaxPolicy();
  const companyRaw = await getSetting('company_profile');
  const company = safeJsonParse(companyRaw, null);
  if (company && typeof company === 'object') {
    if (company.companyName || company.fullName) {
      base.companyTaxProfile.companyName = String(company.companyName || company.fullName);
    }
    if (company.taxCode) base.companyTaxProfile.taxCode = String(company.taxCode);
    const regDate = String(company.registrationDate || company.establishedDate || '').trim().slice(0, 10);
    if (regDate) {
      base.companyTaxProfile.registrationDate = regDate;
      if (!base.cit.smeExemption.firstRegistrationDate) {
        base.cit.smeExemption.firstRegistrationDate = regDate;
      }
    }
    if (company.firstTimeSme === true) {
      base.companyTaxProfile.firstTimeSme = true;
    }
    if (company.companySize) {
      base.companyTaxProfile.companySize = String(company.companySize).trim().toLowerCase();
      if (!parsedRaw?.companyTaxProfile?.filingCycle && ['micro', 'small'].includes(base.companyTaxProfile.companySize)) {
        base.companyTaxProfile.filingCycle = 'quarterly';
      }
    }
    if (['TT99', 'TT133', 'TT132', 'TT58', 'TT24', 'TT71', 'TT152'].includes(company.accountingRegime)) {
      base.companyTaxProfile.accountingRegime = company.accountingRegime;
    }
    if (company.vatMethod === 'deduction') base.companyTaxProfile.vatMethod = 'deduction';
    else if (company.vatMethod === 'direct_revenue' || company.vatMethod === 'direct_added_value') {
      base.companyTaxProfile.vatMethod = 'direct';
    }
    if (company.email) base.companyTaxProfile.email = String(company.email);
    if (company.website) base.companyTaxProfile.website = String(company.website);
    if (company.phone || company.hotline) base.companyTaxProfile.phone = String(company.phone || company.hotline);
    if (company.address) base.companyTaxProfile.address = String(company.address);
    if (company.bankAccount || company.bankAccountNumber) {
      base.companyTaxProfile.bankAccountNumber = String(company.bankAccount || company.bankAccountNumber);
    }
    if (company.bankName) base.companyTaxProfile.bankName = String(company.bankName);
  }
  if (!base.companyTaxProfile.bankAccountNumber) {
    try {
      const bankRows = await db.prepare(
        "SELECT bank_name, account_number, status FROM finance_bank_accounts WHERE COALESCE(status, '') <> 'Ngừng hoạt động' ORDER BY updated_at DESC LIMIT 5"
      ).all();
      for (const br of bankRows) {
        const accNum = decryptField(br.account_number, 'finance');
        if (accNum) {
          base.companyTaxProfile.bankAccountNumber = String(accNum);
          base.companyTaxProfile.bankName = String(br.bank_name || '');
          break;
        }
      }
    } catch {
      // Optional bank enrichment
    }
  }
  return setActiveTaxPolicy(base);
}

async function getPolicyVersions() {
  const raw = await getSetting(SETTING_POLICY_VERSIONS);
  const list = safeJsonParse(raw, []);
  return Array.isArray(list) ? list : [];
}

async function savePolicy(nextInput, actorName = 'admin', note = '') {
  const current = await getStoredPolicy();
  let validated;
  try {
    validated = validateTaxPolicy(nextInput);
  } catch (error) {
    if (error.constructor !== Error) throw error;
    throw Object.assign(error, { status: 422 });
  }
  const nextVersion = Number(current.version || 1) + 1;
  const saved = {
    ...validated,
    version: nextVersion,
    updatedAt: nowIso(),
    updatedBy: actorName || 'admin',
    note: String(note || validated.note || '').trim(),
  };
  const versions = await getPolicyVersions();
  versions.unshift({
    version: current.version || 1,
    updatedAt: current.updatedAt || nowIso(),
    updatedBy: current.updatedBy || 'system',
    note: current.note || '',
    snapshot: current,
  });
  await setSetting(SETTING_POLICY_VERSIONS, JSON.stringify(versions.slice(0, 30)));
  await setSetting(SETTING_POLICY, JSON.stringify(saved));
  setActiveTaxPolicy(saved);
  return saved;
}

async function getSePayConfigInternal({ strict = false } = {}) {
  const stored = safeJsonParse(await getSetting(SETTING_SEPAY), {});
  const rawBankToken = stored.bankApiToken !== undefined ? stored.bankApiToken : (stored.bankApiTokenEnc || '');
  const rawWebhookSec = stored.webhookSecret !== undefined ? stored.webhookSecret : (stored.webhookSecretEnc || '');
  const rawEinvSec = stored.einvoiceClientSecret !== undefined ? stored.einvoiceClientSecret : (stored.einvoiceClientSecretEnc || '');
  const bankToken = tryDecryptSecret(rawBankToken, 'finance');
  const webhookSec = tryDecryptSecret(rawWebhookSec, 'finance');
  const einvSec = tryDecryptSecret(rawEinvSec, 'finance');
  if (strict && (bankToken.error || webhookSec.error || einvSec.error)) {
    const err = new Error('Không thể đọc cấu hình SePay đã lưu; vui lòng kiểm tra và lưu lại API Token / Khóa bí mật.');
    err.status = 500;
    throw err;
  }
  return {
    enabled: Boolean(stored.enabled),
    bankBaseUrl: stored.bankBaseUrl || 'https://userapi.sepay.vn/v2',
    bankAccountId: stored.bankAccountId || '',
    bankAccountNumber: stored.bankAccountNumber || '',
    bankApiToken: bankToken.value,
    bankApiTokenDecryptError: bankToken.error,
    webhookAuthMode: stored.webhookAuthMode || 'auto',
    webhookSecret: webhookSec.value,
    webhookSecretDecryptError: webhookSec.error,
    einvoiceEnabled: Boolean(stored.einvoiceEnabled),
    einvoiceEnvironment: 'production',
    einvoiceBaseUrl: stored.einvoiceBaseUrl || '',
    einvoiceClientId: stored.einvoiceClientId || '',
    einvoiceClientSecret: einvSec.value,
    einvoiceClientSecretDecryptError: einvSec.error,
    einvoiceProviderAccountId: stored.einvoiceProviderAccountId || '',
    einvoiceTemplateCode: stored.einvoiceTemplateCode || '1',
    einvoiceSeries: stored.einvoiceSeries || 'C26TKN',
    einvoiceDefaultItemCode: String(stored.einvoiceDefaultItemCode || '').trim(),
    einvoiceDefaultItemName: String(stored.einvoiceDefaultItemName || '').trim(),
    einvoiceDefaultUnit: String(stored.einvoiceDefaultUnit || 'Lần').trim() || 'Lần',
    einvoiceDefaultVatRate: (stored.einvoiceDefaultVatRate !== undefined && stored.einvoiceDefaultVatRate !== null && stored.einvoiceDefaultVatRate !== '' && Number.isFinite(Number(stored.einvoiceDefaultVatRate)))
      ? Number(stored.einvoiceDefaultVatRate)
      : null,
    autoPostCashTransactions: Boolean(stored.autoPostCashTransactions),
    lastBankSyncAt: stored.lastBankSyncAt || '',
    lastWebhookAt: stored.lastWebhookAt || '',
  };
}

function sanitizeSePayConfig(cfg) {
  return {
    enabled: cfg.enabled,
    bankBaseUrl: cfg.bankBaseUrl,
    bankAccountId: cfg.bankAccountId,
    bankAccountNumber: cfg.bankAccountNumber,
    bankApiToken: cfg.bankApiToken || '',
    bankApiTokenConfigured: Boolean(cfg.bankApiToken) && !cfg.bankApiTokenDecryptError,
    bankApiTokenDecryptError: Boolean(cfg.bankApiTokenDecryptError),
    bankApiTokenPreview: cfg.bankApiToken || '',
    webhookAuthMode: cfg.webhookAuthMode,
    webhookSecret: cfg.webhookSecret || '',
    webhookSecretConfigured: Boolean(cfg.webhookSecret) && !cfg.webhookSecretDecryptError,
    webhookSecretDecryptError: Boolean(cfg.webhookSecretDecryptError),
    webhookSecretPreview: cfg.webhookSecret || '',
    einvoiceEnabled: cfg.einvoiceEnabled,
    einvoiceEnvironment: cfg.einvoiceEnvironment,
    einvoiceBaseUrl: cfg.einvoiceBaseUrl,
    einvoiceClientId: cfg.einvoiceClientId,
    einvoiceClientSecret: cfg.einvoiceClientSecret || '',
    einvoiceClientSecretConfigured: Boolean(cfg.einvoiceClientSecret) && !cfg.einvoiceClientSecretDecryptError,
    einvoiceClientSecretDecryptError: Boolean(cfg.einvoiceClientSecretDecryptError),
    einvoiceClientSecretPreview: cfg.einvoiceClientSecret || '',
    einvoiceProviderAccountId: cfg.einvoiceProviderAccountId,
    einvoiceTemplateCode: cfg.einvoiceTemplateCode,
    einvoiceSeries: cfg.einvoiceSeries,
    einvoiceDefaultItemCode: cfg.einvoiceDefaultItemCode || '',
    einvoiceDefaultItemName: cfg.einvoiceDefaultItemName || '',
    einvoiceDefaultUnit: cfg.einvoiceDefaultUnit || 'Lần',
    einvoiceDefaultVatRate: cfg.einvoiceDefaultVatRate ?? null,
    autoPostCashTransactions: Boolean(cfg.autoPostCashTransactions),
    lastBankSyncAt: cfg.lastBankSyncAt,
    lastWebhookAt: cfg.lastWebhookAt,
  };
}

async function saveSePayConfig(patch) {
  const current = await getSePayConfigInternal();
  const next = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    bankBaseUrl: patch.bankBaseUrl !== undefined ? String(patch.bankBaseUrl || '').trim() || 'https://userapi.sepay.vn/v2' : current.bankBaseUrl,
    bankAccountId: patch.bankAccountId !== undefined ? String(patch.bankAccountId || '').trim() : current.bankAccountId,
    bankAccountNumber: patch.bankAccountNumber !== undefined ? String(patch.bankAccountNumber || '').trim() : current.bankAccountNumber,
    bankApiToken: patch.bankApiToken !== undefined
      ? String(patch.bankApiToken || '').trim()
      : (current.bankApiToken || ''),
    webhookAuthMode: ['auto', 'hmac', 'apikey', 'none'].includes(String(patch.webhookAuthMode || current.webhookAuthMode))
      ? String(patch.webhookAuthMode || current.webhookAuthMode)
      : 'auto',
    webhookSecret: patch.webhookSecret !== undefined
      ? String(patch.webhookSecret || '').trim()
      : (current.webhookSecret || ''),
    einvoiceEnabled: patch.einvoiceEnabled !== undefined ? Boolean(patch.einvoiceEnabled) : current.einvoiceEnabled,
    einvoiceEnvironment: 'production',
    einvoiceBaseUrl: patch.einvoiceBaseUrl !== undefined ? String(patch.einvoiceBaseUrl || '').trim() : current.einvoiceBaseUrl,
    einvoiceClientId: patch.einvoiceClientId !== undefined ? String(patch.einvoiceClientId || '').trim() : current.einvoiceClientId,
    einvoiceClientSecret: patch.einvoiceClientSecret !== undefined
      ? String(patch.einvoiceClientSecret || '').trim()
      : (current.einvoiceClientSecret || ''),
    einvoiceProviderAccountId: patch.einvoiceProviderAccountId !== undefined ? String(patch.einvoiceProviderAccountId || '').trim() : current.einvoiceProviderAccountId,
    einvoiceTemplateCode: patch.einvoiceTemplateCode !== undefined ? String(patch.einvoiceTemplateCode || '1').trim() : current.einvoiceTemplateCode,
    einvoiceSeries: patch.einvoiceSeries !== undefined ? String(patch.einvoiceSeries || 'C26TKN').trim() : current.einvoiceSeries,
    einvoiceDefaultItemCode: patch.einvoiceDefaultItemCode !== undefined
      ? String(patch.einvoiceDefaultItemCode || '').trim()
      : (current.einvoiceDefaultItemCode || ''),
    einvoiceDefaultItemName: patch.einvoiceDefaultItemName !== undefined
      ? String(patch.einvoiceDefaultItemName || '').trim()
      : (current.einvoiceDefaultItemName || ''),
    einvoiceDefaultUnit: patch.einvoiceDefaultUnit !== undefined
      ? (String(patch.einvoiceDefaultUnit || '').trim() || 'Lần')
      : (current.einvoiceDefaultUnit || 'Lần'),
    einvoiceDefaultVatRate: patch.einvoiceDefaultVatRate !== undefined
      ? (patch.einvoiceDefaultVatRate === null || patch.einvoiceDefaultVatRate === '' || patch.einvoiceDefaultVatRate === 'auto'
        ? null
        : (Number.isFinite(Number(patch.einvoiceDefaultVatRate)) ? Number(patch.einvoiceDefaultVatRate) : null))
      : (current.einvoiceDefaultVatRate ?? null),
    autoPostCashTransactions: patch.autoPostCashTransactions !== undefined ? Boolean(patch.autoPostCashTransactions) : Boolean(current.autoPostCashTransactions),
    lastBankSyncAt: patch.lastBankSyncAt !== undefined ? String(patch.lastBankSyncAt || '') : current.lastBankSyncAt,
    lastWebhookAt: patch.lastWebhookAt !== undefined ? String(patch.lastWebhookAt || '') : current.lastWebhookAt,
  };
  await setSetting(SETTING_SEPAY, JSON.stringify(next));
  return await getSePayConfigInternal();
}

async function getPay2SConfigInternal({ strict = false } = {}) {
  const stored = safeJsonParse(await getSetting(SETTING_PAY2S), {});
  const rawSecretKey = stored.secretKey !== undefined ? stored.secretKey : (stored.secretKeyEnc || '');
  const rawWebhookSecret = stored.webhookSecret !== undefined ? stored.webhookSecret : (stored.webhookSecretEnc || '');
  const secretKey = tryDecryptSecret(rawSecretKey, 'finance');
  const webhookSecret = tryDecryptSecret(rawWebhookSecret, 'finance');
  if (strict && (secretKey.error || webhookSecret.error)) {
    const err = new Error('Không thể đọc cấu hình Pay2S đã lưu; vui lòng kiểm tra và lưu lại Secret Key / Khóa bí mật.');
    err.status = 500;
    throw err;
  }
  return {
    enabled: Boolean(stored.enabled),
    baseUrl: stored.baseUrl || 'https://api.pay2s.vn',
    bankAccounts: stored.bankAccounts || '',
    secretKey: secretKey.value,
    secretKeyDecryptError: secretKey.error,
    tokenIsBase64: Boolean(stored.tokenIsBase64),
    webhookAuthMode: stored.webhookAuthMode || 'auto',
    webhookSecret: webhookSecret.value,
    webhookSecretDecryptError: webhookSecret.error,
    autoPostCashTransactions: Boolean(stored.autoPostCashTransactions),
    lastBankSyncAt: stored.lastBankSyncAt || '',
    lastWebhookAt: stored.lastWebhookAt || '',
  };
}

function sanitizePay2SConfig(cfg) {
  return {
    enabled: cfg.enabled,
    baseUrl: cfg.baseUrl,
    bankAccounts: cfg.bankAccounts,
    secretKey: cfg.secretKey || '',
    secretKeyConfigured: Boolean(cfg.secretKey) && !cfg.secretKeyDecryptError,
    secretKeyDecryptError: Boolean(cfg.secretKeyDecryptError),
    secretKeyPreview: cfg.secretKey || '',
    tokenIsBase64: cfg.tokenIsBase64,
    webhookAuthMode: cfg.webhookAuthMode,
    webhookSecret: cfg.webhookSecret || '',
    webhookSecretConfigured: Boolean(cfg.webhookSecret) && !cfg.webhookSecretDecryptError,
    webhookSecretDecryptError: Boolean(cfg.webhookSecretDecryptError),
    webhookSecretPreview: cfg.webhookSecret || '',
    autoPostCashTransactions: Boolean(cfg.autoPostCashTransactions),
    lastBankSyncAt: cfg.lastBankSyncAt,
    lastWebhookAt: cfg.lastWebhookAt,
  };
}

async function savePay2SConfig(patch) {
  const current = await getPay2SConfigInternal();
  const next = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    baseUrl: patch.baseUrl !== undefined ? String(patch.baseUrl || '').trim() || 'https://api.pay2s.vn' : current.baseUrl,
    bankAccounts: patch.bankAccounts !== undefined ? String(patch.bankAccounts || '').trim() : current.bankAccounts,
    secretKey: patch.secretKey !== undefined
      ? String(patch.secretKey || '').trim()
      : (current.secretKey || ''),
    tokenIsBase64: patch.tokenIsBase64 !== undefined ? Boolean(patch.tokenIsBase64) : current.tokenIsBase64,
    webhookAuthMode: ['auto', 'hmac', 'bearer', 'none'].includes(String(patch.webhookAuthMode || current.webhookAuthMode))
      ? String(patch.webhookAuthMode || current.webhookAuthMode)
      : 'auto',
    webhookSecret: patch.webhookSecret !== undefined
      ? String(patch.webhookSecret || '').trim()
      : (current.webhookSecret || ''),
    autoPostCashTransactions: patch.autoPostCashTransactions !== undefined ? Boolean(patch.autoPostCashTransactions) : Boolean(current.autoPostCashTransactions),
    lastBankSyncAt: patch.lastBankSyncAt !== undefined ? String(patch.lastBankSyncAt || '') : current.lastBankSyncAt,
    lastWebhookAt: patch.lastWebhookAt !== undefined ? String(patch.lastWebhookAt || '') : current.lastWebhookAt,
  };
  await setSetting(SETTING_PAY2S, JSON.stringify(next));
  return await getPay2SConfigInternal();
}

function serializeAppRow(row) {
  const webhookSecretPlain = tryDecryptSecret(row.webhook_secret_enc || '', 'finance').value || '';
  return {
    id: row.id,
    appCode: row.app_code,
    name: row.name,
    apiKeyPrefix: row.api_key_prefix,
    scopes: safeJsonParse(row.scopes_json, []),
    webhookUrl: row.webhook_url || '',
    webhookSecret: webhookSecretPlain,
    webhookSecretConfigured: Boolean(webhookSecretPlain),
    defaultServiceCode: row.default_service_code || 'HOSTING_SERVER',
    isActive: Number(row.is_active) === 1,
    lastUsedAt: row.last_used_at || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeEventRow(row) {
  const nature = row.business_nature || inferBusinessNature(row);
  const metadata = safeJsonParse(row.metadata_json, {});
  return {
    id: row.id,
    appCode: row.app_code,
    externalId: row.external_id,
    idempotencyKey: row.idempotency_key,
    eventType: row.event_type,
    businessNature: nature,
    businessNatureLabel: BUSINESS_NATURE_MAP.get(nature)?.label || nature,
    occurredAt: row.occurred_at,
    serviceCode: row.service_code,
    paymentChannel: row.payment_channel,
    paymentCode: row.payment_code,
    gatewayTxId: row.gateway_tx_id,
    currency: row.currency,
    grossAmount: Number(row.gross_amount || 0),
    subtotalAmount: Number(row.subtotal_amount || 0),
    vatRate: Number(row.vat_rate || 0),
    vatAmount: Number(row.vat_amount || 0),
    gatewayFee: Number(row.gateway_fee || 0),
    netProceeds: Number(row.net_proceeds || 0),
    customerCreditAmount: Number(row.customer_credit_amount || 0),
    escrowLiabilityAmount: Number(row.escrow_liability_amount || 0),
    refundAmount: Number(row.refund_amount || 0),
    platformFeeAmount: Number(row.platform_fee_amount || 0),
    feeInvoiceStatus: row.fee_invoice_status || 'not_applicable',
    feeInvoiceRef: row.fee_invoice_ref || '',
    invoiceTiming: row.invoice_timing || 'on_payment',
    journalLines: safeJsonParse(row.journal_lines_json, []),
    ledgerSyncStatus: row.ledger_sync_status || 'pending',
    ledgerEntryKey: row.ledger_entry_key || '',
    taxExcludedReason: row.tax_excluded_reason || '',
    originalEventId: row.original_event_id || metadata.originalEventId || '',
    originalExternalId: metadata.originalExternalId || '',
    marketplaceCategory: row.marketplace_category || '',
    marketplaceVatWithheld: Number(row.marketplace_vat_withheld || 0),
    marketplacePitWithheld: Number(row.marketplace_pit_withheld || 0),
    sellerNetAmount: Number(row.seller_net_amount || 0),
    buyer: safeJsonParse(row.buyer_json, {}),
    seller: safeJsonParse(row.seller_json, {}),
    metadata,
    bankTxId: row.bank_tx_id || '',
    einvoiceId: row.einvoice_id || '',
    reconcileStatus: row.reconcile_status,
    policyVersion: Number(row.policy_version || 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeBankTxRow(row) {
  return {
    id: row.id,
    bankAccountId: row.bank_account_id || '',
    provider: row.provider,
    providerTxId: row.provider_tx_id,
    bankBrand: row.bank_brand,
    accountNumber: row.account_number,
    transactionDate: row.transaction_date,
    transferType: row.transfer_type,
    amount: Number(row.amount || 0),
    referenceCode: row.reference_code,
    paymentCode: row.payment_code,
    content: row.content,
    probableApp: row.probable_app,
    matchedEventId: row.matched_event_id || '',
    reconcileStatus: row.reconcile_status,
    flags: safeJsonParse(row.flags_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeEInvoiceRow(row) {
  return {
    id: row.id,
    companyId: row.company_id || '',
    shopId: row.shop_id || '',
    eventId: row.event_id || '',
    bankTxId: row.bank_tx_id || '',
    cashTransactionId: row.cash_transaction_id || '',
    appCode: row.app_code,
    externalId: row.external_id,
    referenceCode: row.reference_code,
    provider: row.provider,
    environment: row.environment,
    providerAccountId: row.provider_account_id,
    templateCode: row.template_code,
    invoiceSeries: row.invoice_series,
    invoiceNumber: row.invoice_number,
    cqtCode: row.cqt_code,
    issuedDate: row.issued_date,
    currency: row.currency,
    subtotalAmount: Number(row.subtotal_amount || 0),
    vatRate: Number(row.vat_rate || 0),
    vatAmount: Number(row.vat_amount || 0),
    totalAmount: Number(row.total_amount || 0),
    buyer: safeJsonParse(row.buyer_json, {}),
    items: safeJsonParse(row.items_json, []),
    status: row.status,
    trackingCode: row.tracking_code,
    pdfUrl: row.pdf_url,
    xmlUrl: row.xml_url,
    localPdfUrl: row.pdf_url ? buildLocalEInvoiceFileUrl(row.id, 'pdf') : '',
    localXmlUrl: row.xml_url ? buildLocalEInvoiceFileUrl(row.id, 'xml') : '',
    parentEinvoiceId: row.parent_einvoice_id || '',
    adjustmentType: row.adjustment_type || '',
    lastError: row.last_error || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const GENERIC_EINVOICE_ITEM_NAME_NORMS = new Set([
  '',
  'dich vu cong nghe thong tin',
  'hang hoa, dich vu',
  'hang hoa dich vu',
  'dich vu so',
  'nap so du dich vu tra truoc',
  'wallet_topup',
  'dv01',
]);

export function isGenericEInvoiceItemName(name) {
  const norm = normalizePlainVi(name).replace(/\s+/g, ' ').trim();
  return GENERIC_EINVOICE_ITEM_NAME_NORMS.has(norm);
}

export function extractPrimaryEInvoiceItem(rowOrItem) {
  const items = Array.isArray(rowOrItem?.items)
    ? rowOrItem.items
    : safeJsonParse(rowOrItem?.items_json, []);
  const first = Array.isArray(items) && items.length > 0 && items[0] && typeof items[0] === 'object' ? items[0] : {};
  const itemName = String(first.item_name || first.name || '').trim();
  const itemCode = String(first.item_code || first.code || '').trim();
  const unit = String(first.unit || '').trim();
  const vatRaw = first.tax_rate ?? first.vat_rate ?? first.vatRate ?? rowOrItem?.vatRate ?? rowOrItem?.vat_rate ?? 0;
  const vatRate = Number.isFinite(Number(vatRaw)) ? Number(vatRaw) : 0;
  return {
    itemName,
    itemCode,
    unit,
    vatRate,
    itemCount: Array.isArray(items) ? items.length : 0,
  };
}

export function buildEInvoiceItemBaselineAndSuggestions(issuedRows = [], policy = null, sepayCfg = null) {
  const specificStats = new Map();
  let issuedGenericCount = 0;
  let issuedSpecificCount = 0;

  for (const r of issuedRows) {
    const status = String(r?.status || '').toLowerCase();
    if (!['issued', 'adjusted'].includes(status)) continue;
    const primary = extractPrimaryEInvoiceItem(r);
    if (isGenericEInvoiceItemName(primary.itemName)) {
      issuedGenericCount += 1;
      continue;
    }
    issuedSpecificCount += 1;
    const key = `${normalizePlainVi(primary.itemName)}::${primary.vatRate}`;
    const existing = specificStats.get(key) || {
      itemName: primary.itemName,
      itemCode: primary.itemCode || 'DV1',
      unit: primary.unit || 'Lần',
      vatRate: primary.vatRate,
      count: 0,
      lastIssuedDate: '',
    };
    existing.count += 1;
    const d = String(r?.issued_date || r?.issuedDate || r?.created_at || r?.createdAt || '');
    if (d > existing.lastIssuedDate) {
      existing.lastIssuedDate = d;
      if (primary.itemCode) existing.itemCode = primary.itemCode;
      if (primary.unit) existing.unit = primary.unit;
    }
    specificStats.set(key, existing);
  }

  const rankedSpecific = [...specificStats.values()].sort((a, b) => (b.count - a.count) || b.lastIssuedDate.localeCompare(a.lastIssuedDate));
  const dominantSpecificItem = rankedSpecific[0] || null;

  const suggestions = [];
  const seenNames = new Set();
  for (const s of rankedSpecific.slice(0, 10)) {
    const norm = normalizePlainVi(s.itemName);
    if (!norm || seenNames.has(norm)) continue;
    seenNames.add(norm);
    suggestions.push({ ...s, source: 'historical_issued' });
  }
  const catalogList = Array.isArray(policy?.serviceCatalog) ? policy.serviceCatalog : [];
  for (const svc of catalogList) {
    if (svc?.active === false || svc?.isPassthrough) continue;
    const name = String(svc?.name || '').trim();
    const norm = normalizePlainVi(name);
    if (!name || isGenericEInvoiceItemName(name) || seenNames.has(norm)) continue;
    seenNames.add(norm);
    const resolved = resolveVatRateForService(svc.code, todayVietnamIso(), policy);
    suggestions.push({
      itemName: name,
      itemCode: String(svc.code || 'DV1'),
      unit: String(svc.unit || 'Lần'),
      vatRate: Number(resolved?.vatRate ?? 10),
      count: 0,
      lastIssuedDate: '',
      source: 'service_catalog',
    });
  }
  const cfgName = String(sepayCfg?.einvoiceDefaultItemName || '').trim();
  if (cfgName && !isGenericEInvoiceItemName(cfgName) && !seenNames.has(normalizePlainVi(cfgName))) {
    suggestions.unshift({
      itemName: cfgName,
      itemCode: String(sepayCfg?.einvoiceDefaultItemCode || 'DV01'),
      unit: String(sepayCfg?.einvoiceDefaultUnit || 'Lần'),
      vatRate: sepayCfg?.einvoiceDefaultVatRate !== null && sepayCfg?.einvoiceDefaultVatRate !== undefined ? Number(sepayCfg.einvoiceDefaultVatRate) : 10,
      count: 0,
      lastIssuedDate: '',
      source: 'sepay_default',
    });
  }

  return {
    dominantSpecificItem,
    issuedGenericCount,
    issuedSpecificCount,
    suggestions,
  };
}

export function inspectEInvoiceComplianceWarnings(rowOrItem, { historicalBaseline = null } = {}) {
  const primary = extractPrimaryEInvoiceItem(rowOrItem);
  const generic = isGenericEInvoiceItemName(primary.itemName);
  const warnings = [];
  const dom = historicalBaseline?.dominantSpecificItem || null;

  const rawBuyerObj = typeof rowOrItem?.buyer === 'object' && rowOrItem.buyer
    ? rowOrItem.buyer
    : safeJsonParse(rowOrItem?.buyer_json, {});
  const buyerName = String(rawBuyerObj?.name || rowOrItem?.buyerName || '').trim();
  const buyerTaxCode = String(rawBuyerObj?.taxCode || rowOrItem?.buyerTaxCode || '').trim();
  const intermediaryCheck = detectPaymentIntermediaryBuyer(buyerName);
  const hasIntermediaryBuyer = intermediaryCheck.isIntermediary;
  const intermediaryProvider = intermediaryCheck.matchedProvider;
  const hasNonDefaultBuyerName = Boolean(!hasIntermediaryBuyer && buyerName && isCustomNonDefaultBuyerName(buyerName));

  if (hasIntermediaryBuyer) {
    warnings.push({
      code: 'INTERMEDIARY_BUYER_NAME',
      severity: 'error',
      message: `Cảnh báo đỏ: Tên người mua đang ghi tên đơn vị trung gian thanh toán / ví điện tử ("${buyerName}" - ${intermediaryProvider}), không phải khách hàng mua hàng. Cần đổi về "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc thông tin người mua thật từ API {{buyer_name}}.`,
    });
  } else if (hasNonDefaultBuyerName) {
    warnings.push({
      code: 'NON_DEFAULT_BUYER_NAME',
      severity: 'warning',
      message: `Tên người mua ("${buyerName}") khác mặc định "${DEFAULT_CONSUMER_BUYER_NAME}"${buyerTaxCode ? ` (MST ${buyerTaxCode})` : ' và chưa có MST'}. Hãy xác nhận đúng thông tin khách hàng trước khi phát hành CQT.`,
    });
  }

  if (generic) {
    warnings.push({
      code: 'GENERIC_ITEM_NAME',
      severity: !primary.itemName ? 'error' : 'warning',
      message: !primary.itemName
        ? 'Chưa khai báo Tên hàng hóa, dịch vụ (phải thiết lập trong Nguồn thu / Sản phẩm hoặc nhập trực tiếp).'
        : `Tên hàng hóa đang dùng giá trị mặc định chung chung ("${primary.itemName}"). Cần sửa đúng tên sản phẩm, dịch vụ thực tế trước khi phát hành CQT.`,
    });
    if (dom && dom.itemName) {
      warnings.push({
        code: 'ITEM_DIFFERS_FROM_DOMINANT',
        severity: 'warning',
        message: `Khác với mặt hàng doanh nghiệp hay xuất gần nhất ("${dom.itemName}", VAT ${dom.vatRate}%).`,
      });
    }
  }

  if (dom && Number(primary.vatRate) !== Number(dom.vatRate) && ['draft', 'failed'].includes(String(rowOrItem?.status || '').toLowerCase())) {
    warnings.push({
      code: 'VAT_RATE_DIFFERS_FROM_HISTORICAL',
      severity: 'warning',
      message: `Thuế suất đang là ${primary.vatRate}%, khác với mức phổ biến gần đây (${dom.vatRate}% cho "${dom.itemName}"). Hãy kiểm tra lại theo NĐ 174/2025/NĐ-CP.`,
    });
  }

  return {
    primaryItemName: primary.itemName || 'Chưa có tên hàng hóa',
    primaryItemCode: primary.itemCode,
    primaryUnit: primary.unit,
    primaryVatRate: primary.vatRate,
    hasGenericItemName: generic,
    hasIntermediaryBuyer,
    intermediaryProvider,
    hasNonDefaultBuyerName,
    itemWarnings: warnings,
  };
}

async function getHistoricalIssuedBaseline(policy = null, sepayCfg = null) {
  const rows = await db.prepare(
    "SELECT status, vat_rate, items_json, issued_date, created_at FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted') ORDER BY issued_date DESC, created_at DESC LIMIT 600",
  ).all();
  return buildEInvoiceItemBaselineAndSuggestions(rows, policy, sepayCfg);
}

async function readRawBody(request, maxBytes = 10 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      const err = new Error('Nội dung yêu cầu quá lớn.');
      err.status = 413;
      throw err;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJsonOrThrow(raw) {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') throw new Error('invalid');
    return parsed;
  } catch {
    const err = new Error('Dữ liệu JSON không hợp lệ.');
    err.status = 400;
    throw err;
  }
}

async function authenticateOpenApi(request, requiredScopes, requireAdminFn) {
  const auth = String(request.headers.authorization || '').trim();
  const appIdHeader = String(request.headers['x-kiyo-app-id'] || '').trim().toLowerCase();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(auth);
  const token = bearerMatch ? bearerMatch[1].trim() : '';

  if (token.startsWith('kyk_')) {
    const hash = sha256Hex(token);
    const app = await db.prepare('SELECT * FROM tax_hub_apps WHERE api_key_hash = ?').get(hash);
    if (!app || Number(app.is_active) !== 1) {
      const err = new Error('API Key không hợp lệ hoặc đã bị khóa.');
      err.status = 401;
      throw err;
    }
    if (appIdHeader && appIdHeader !== String(app.app_code || '').toLowerCase()) {
      const err = new Error('X-Kiyo-App-Id không khớp với API Key.');
      err.status = 403;
      throw err;
    }
    const scopes = safeJsonParse(app.scopes_json, []);
    const allowed = Array.isArray(requiredScopes) && requiredScopes.length
      ? requiredScopes.some((scope) => scopes.includes(scope))
      : true;
    if (!allowed) {
      const err = new Error(`API Key thiếu quyền: ${requiredScopes.join(' hoặc ')}.`);
      err.status = 403;
      throw err;
    }
    await db.prepare('UPDATE tax_hub_apps SET last_used_at = ? WHERE id = ?').run(nowIso(), app.id);
    return { kind: 'app', app, appCode: app.app_code, scopes };
  }

  const admin = await requireAdminFn(request);
  return { kind: 'admin', actor: admin, app: null, appCode: appIdHeader || 'erp-admin', scopes: TAX_HUB_SCOPES };
}

function normalizeBankAccount(value) {
  return String(value || '').replace(/[\s.-]+/g, '').toUpperCase();
}

function accountsCompatible(a, b) {
  const left = normalizeBankAccount(a);
  const right = normalizeBankAccount(b);
  if (!left || !right) return true;
  if (left === right) return true;
  if (/^\d{6,}$/.test(left) && /^\d{6,}$/.test(right)) {
    return left.replace(/^0+/, '') === right.replace(/^0+/, '');
  }
  return false;
}

function normalizeBankRef(value) {
  return String(value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function normalizeBankContent(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

async function findCrossProviderDuplicateBankTx(item, paymentCode) {
  const txDate = String(item.transactionDate || '').slice(0, 10);
  if (!txDate) return null;
  const candidates = await db.prepare(
    'SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = ? AND amount = ? AND SUBSTR(transaction_date, 1, 10) = ?'
  ).all(item.transferType, Number(item.amount || 0), txDate);
  if (!candidates.length) return null;

  const incomingRef = normalizeBankRef(item.referenceCode);
  const incomingProvId = normalizeBankRef(item.providerTxId);
  const incomingCode = normalizeBankRef(paymentCode);
  const incomingContent = normalizeBankContent(item.content);

  for (const cand of candidates) {
    if (!accountsCompatible(cand.account_number, item.accountNumber)) continue;
    const candRef = normalizeBankRef(cand.reference_code);
    const candProvId = normalizeBankRef(cand.provider_tx_id);
    const candCode = normalizeBankRef(cand.payment_code);
    const candContent = normalizeBankContent(cand.content);

    // 1. Khop so tham chieu giao dich ngan hang (FT...)
    if (incomingRef.length >= 4 && candRef.length >= 4 && incomingRef === candRef) {
      return cand;
    }
    if (cand.provider !== item.provider) {
      if (incomingRef.length >= 6 && candProvId.length >= 6 && incomingRef === candProvId) return cand;
      if (candRef.length >= 6 && incomingProvId.length >= 6 && candRef === incomingProvId) return cand;
      // 2. Cung ma thanh toan khach hang + cung so tien + cung ngay + cung tai khoan tu 2 cong khac nhau
      if (incomingCode.length >= 4 && candCode.length >= 4 && incomingCode === candCode) {
        return cand;
      }
      // 3. Cung noi dung chuyen khoan sau khi chuan hoa
      if (incomingContent.length >= 8 && candContent.length >= 8) {
        if (
          incomingContent === candContent
          || (incomingContent.length >= 12 && candContent.includes(incomingContent))
          || (candContent.length >= 12 && incomingContent.includes(candContent))
        ) {
          return cand;
        }
      }
    }
  }
  return null;
}

async function markBankTxNeedsManualReview(bankRow, flagName = 'NEEDS_MANUAL_REVIEW') {
  const ts = nowIso();
  const flags = safeJsonParse(bankRow.flags_json, []);
  const nextFlags = flags.includes(flagName) ? flags : [...flags, flagName];
  await db.prepare('UPDATE tax_hub_bank_transactions SET reconcile_status = ?, flags_json = ?, updated_at = ? WHERE id = ?')
    .run('needs_manual_review', JSON.stringify(nextFlags), ts, bankRow.id);
}

async function tryMatchSingleBankTx(bankRow) {
  if (!bankRow || bankRow.transfer_type !== 'in' || bankRow.matched_event_id) return null;
  let event = null;
  let ambiguous = false;

  if (bankRow.payment_code) {
    const codeMatches = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND business_nature NOT IN ('intermediary_settlement', 'internal_test') AND UPPER(payment_code) = ? ORDER BY occurred_at DESC"
    ).all(String(bankRow.payment_code).toUpperCase());
    if (codeMatches.length === 1) {
      event = codeMatches[0];
    } else if (codeMatches.length > 1) {
      ambiguous = true;
    }
  }

  if (!event && !ambiguous && bankRow.provider_tx_id) {
    const gwMatches = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND business_nature NOT IN ('intermediary_settlement', 'internal_test') AND gateway_tx_id = ?"
    ).all(String(bankRow.provider_tx_id));
    if (gwMatches.length === 1) event = gwMatches[0];
    else if (gwMatches.length > 1) ambiguous = true;
  }

  if (!event && !ambiguous && bankRow.reference_code) {
    const refMatches = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND business_nature NOT IN ('intermediary_settlement', 'internal_test') AND gateway_tx_id = ?"
    ).all(String(bankRow.reference_code));
    if (refMatches.length === 1) event = refMatches[0];
    else if (refMatches.length > 1) ambiguous = true;
  }

  if (ambiguous) {
    await markBankTxNeedsManualReview(bankRow, 'AMBIGUOUS_MATCH');
    return { bankTxId: bankRow.id, eventId: null, status: 'needs_manual_review' };
  }

  // Khong tu dong khop chi dua tren (so tien + ngay) khi thieu paymentCode va gatewayTxId:
  // chuyen sang needs_manual_review de ke toan xac nhan thu cong thay vi doan.
  if (!event) {
    const txDate = String(bankRow.transaction_date || '').slice(0, 10);
    const looseCandidates = await db.prepare(
      "SELECT id FROM tax_hub_events WHERE bank_tx_id IS NULL AND business_nature NOT IN ('intermediary_settlement', 'internal_test') AND gross_amount = ? AND payment_channel IN ('sepay', 'pay2s', 'bank_manual', 'admin_manual') AND SUBSTR(occurred_at, 1, 10) = ?"
    ).all(Number(bankRow.amount), txDate);
    if (looseCandidates.length >= 1) {
      await markBankTxNeedsManualReview(bankRow, looseCandidates.length > 1 ? 'AMBIGUOUS_MATCH' : 'NEEDS_MANUAL_REVIEW');
      return { bankTxId: bankRow.id, eventId: null, status: 'needs_manual_review' };
    }
    return null;
  }

  const ts = nowIso();
  const status = Number(event.gross_amount) === Number(bankRow.amount) ? 'matched' : 'amount_mismatch';
  await db.prepare('UPDATE tax_hub_bank_transactions SET matched_event_id = ?, reconcile_status = ?, updated_at = ? WHERE id = ?')
    .run(event.id, status, ts, bankRow.id);
  await db.prepare('UPDATE tax_hub_events SET bank_tx_id = ?, reconcile_status = ?, updated_at = ? WHERE id = ?')
    .run(bankRow.id, status, ts, event.id);
  return { bankTxId: bankRow.id, eventId: event.id, status };
}

async function upsertBankTransactions(normalizedRows, policy) {
  let imported = 0;
  let duplicates = 0;
  let crossProviderDuplicates = 0;
  let matched = 0;
  let manualReview = 0;
  const ts = nowIso();
  const [knownBankAccounts, activeShopSources, activeShopProducts] = await Promise.all([
    getDecryptedBankAccounts().catch(() => []),
    db.prepare("SELECT * FROM shop_sources WHERE status = 'active' ORDER BY created_at ASC").all().catch(() => []),
    db.prepare("SELECT * FROM shop_source_products WHERE status = 'active' ORDER BY is_default DESC, created_at ASC").all().catch(() => []),
  ]);

  for (const item of normalizedRows) {
    const matchedBankForItem = matchDecryptedBankAccount(knownBankAccounts, item.accountNumber, item.bankAccountId || '');
    const resolvedBankAccountId = String(item.bankAccountId || matchedBankForItem?.id || '').trim();
    const shopPayMatch = item.transferType === 'in'
      ? extractShopPaymentCodeMatch({ paymentCode: item.paymentCode, content: item.content, referenceCode: item.referenceCode }, activeShopSources, activeShopProducts)
      : null;
    const existing = await db.prepare('SELECT id, bank_account_id, shop_id, payment_code FROM tax_hub_bank_transactions WHERE provider = ? AND provider_tx_id = ?')
      .get(item.provider, item.providerTxId);
    if (existing) {
      const nextBankId = existing.bank_account_id || resolvedBankAccountId;
      const nextShopId = item.transferType === 'in' ? (existing.shop_id || shopPayMatch?.shop?.id || '') : '';
      const nextPayCode = existing.payment_code || shopPayMatch?.paymentCode || '';
      if (nextBankId !== (existing.bank_account_id || '') || nextShopId !== (existing.shop_id || '') || nextPayCode !== (existing.payment_code || '')) {
        await db.prepare('UPDATE tax_hub_bank_transactions SET bank_account_id = ?, shop_id = ?, payment_code = ?, updated_at = ? WHERE id = ?')
          .run(nextBankId, nextShopId, nextPayCode, ts, existing.id);
      }
      duplicates += 1;
      continue;
    }

    const classification = classifyBankTransaction({
      content: item.content,
      paymentCode: item.paymentCode,
      transferType: item.transferType,
      amount: item.amount,
      transactionDate: item.transactionDate,
    }, policy);
    let paymentCode = String(item.paymentCode || shopPayMatch?.paymentCode || classification.matchedCode || '').trim().toUpperCase();

    // Kiem tra trung giao dich giua nhieu cong (SePay + Pay2S bao cung 1 giao dich chuyen khoan)
    const crossDup = await findCrossProviderDuplicateBankTx(item, paymentCode);
    if (crossDup) {
      duplicates += 1;
      crossProviderDuplicates += 1;
      const existingRaw = safeJsonParse(crossDup.raw_json, {});
      const dupProviders = Array.isArray(existingRaw._duplicateProviders) ? existingRaw._duplicateProviders : [];
      if (!dupProviders.some((entry) => entry.provider === item.provider && entry.providerTxId === item.providerTxId)) {
        dupProviders.push({ provider: item.provider, providerTxId: item.providerTxId, seenAt: ts });
      }
      const enrichedRef = crossDup.reference_code || item.referenceCode || '';
      const enrichedCode = crossDup.payment_code || paymentCode || '';
      const enrichedShop = crossDup.shop_id || shopPayMatch?.shop?.id || '';
      await db.prepare('UPDATE tax_hub_bank_transactions SET reference_code = ?, payment_code = ?, shop_id = ?, raw_json = ?, updated_at = ? WHERE id = ?')
        .run(enrichedRef, enrichedCode, enrichedShop, JSON.stringify({ ...existingRaw, _duplicateProviders: dupProviders }), ts, crossDup.id);
      continue;
    }

    // Neu giao dich co ma thanh toan khop voi su kien khach hang hoac mau ma Nguon thu, tuyet doi khong phan loai nham la intermediary_settlement.
    let isIntermediarySettlement = classification.isIntermediarySettlement && !paymentCode && !shopPayMatch;
    let flags = [...classification.flags];
    if (shopPayMatch) {
      flags = flags.filter((f) => f !== 'INTERMEDIARY_SETTLEMENT');
    }
    if (!paymentCode && item.transferType === 'in') {
      const upperContent = String(item.content || '').toUpperCase();
      const tokens = upperContent.match(/\b[A-Z0-9]{6,24}\b/g) || [];
      for (const token of tokens.slice(0, 8)) {
        const customerEvent = await db.prepare(
          "SELECT payment_code FROM tax_hub_events WHERE business_nature NOT IN ('intermediary_settlement', 'internal_test') AND UPPER(payment_code) = ? LIMIT 1"
        ).get(token);
        if (customerEvent?.payment_code) {
          paymentCode = String(customerEvent.payment_code).toUpperCase();
          isIntermediarySettlement = false;
          flags = flags.filter((f) => f !== 'INTERMEDIARY_SETTLEMENT');
          break;
        }
      }
    }

    const resolvedShopIdForBank = item.transferType === 'in'
      ? String(shopPayMatch?.shop?.id || matchedBankForItem?.defaultShopId || '').trim()
      : '';
    const id = randomUUID();
    const initialStatus = item.transferType === 'out'
      ? 'expense'
      : isIntermediarySettlement
        ? 'intermediary_settlement'
        : 'unmatched';
    await db.prepare(`INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type,
      amount, reference_code, payment_code, content, probable_app, matched_event_id,
      reconcile_status, flags_json, raw_json, shop_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`)
      .run(
        id, resolvedBankAccountId, item.provider, item.providerTxId, item.bankBrand, item.accountNumber, item.transactionDate, item.transferType,
        item.amount, item.referenceCode, paymentCode, item.content, classification.probableApp,
        initialStatus, JSON.stringify(flags), JSON.stringify(item.raw || {}), resolvedShopIdForBank, ts, ts
      );
    imported += 1;
    const inserted = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(id);
    if (initialStatus === 'unmatched' && inserted) {
      const match = await tryMatchSingleBankTx(inserted);
      if (match?.status === 'matched' || match?.status === 'amount_mismatch') matched += 1;
      else if (match?.status === 'needs_manual_review') manualReview += 1;
    }
    if (inserted) {
      if (String(inserted.transfer_type || '').toLowerCase() === 'out') {
        try {
          const autoRefundRes = await tryAutoConfirmWrongTransferRefunds(db, {
            outBankTx: inserted,
            postOutCashFn: (tx, actorId, opts) => postBankTransactionToCashLedger(tx, actorId, {
              bankAccounts: knownBankAccounts,
              policy,
              ...opts,
            }),
          });
          if (autoRefundRes.matchedCount > 0) {
            await evaluateContextualAlerts(db, { trigger: 'wrong_transfer_refund_webhook_confirmed' }).catch(() => {});
          }
        } catch (refundErr) {
          logger.warn('wrong_transfer_refund_auto_confirm_skipped', { error: refundErr instanceof Error ? refundErr.message : String(refundErr) });
        }
      }
      try {
        await reconcileExternalTransactions({
          bankTxIds: [inserted.id],
          postBankTxFn: postBankTransactionToCashLedger,
          actorName: 'Tự động tích hợp Web',
        });
      } catch (extErr) {
        console.warn('External web reconciliation skipped:', extErr instanceof Error ? extErr.message : String(extErr));
      }
      try {
        const providerCfg = item.provider === 'pay2s'
          ? await getPay2SConfigInternal()
          : await getSePayConfigInternal();
        const autoCtx = await loadCashAutomationContext();
        const draftCheck = buildDefaultCashDraftFromBankTx(
          inserted,
          matchedBankForItem,
          await loadCashPostingAccountingContext(policy, knownBankAccounts),
          null,
          autoCtx,
        );
        if (providerCfg?.autoPostCashTransactions || draftCheck?.autoPostToCash) {
          await postBankTransactionToCashLedger(inserted, '', {
            bankAccounts: knownBankAccounts,
            automationCtx: autoCtx,
            policy,
          });
        }
      } catch (autoPostErr) {
        console.warn('Auto-post cash transaction skipped:', autoPostErr instanceof Error ? autoPostErr.message : String(autoPostErr));
      }
    }
  }
  return { imported, duplicates, crossProviderDuplicates, matched, manualReview };
}

function extractBankTxExtras(row) {
  const raw = safeJsonParse(row?.raw_json, {});
  const statementBalRaw = raw._statementBalance;
  const rawBalCandidate = (raw.accumulated === 0 && raw.balance == null && raw.runningBalance == null && raw.afterBalance == null)
    ? null
    : (raw.accumulated ?? raw.balance ?? raw.runningBalance ?? raw.afterBalance ?? null);
  const effectiveBalRaw = (statementBalRaw !== null && statementBalRaw !== undefined && statementBalRaw !== '' && Number.isFinite(Number(statementBalRaw)))
    ? statementBalRaw
    : rawBalCandidate;
  const parsedBal = effectiveBalRaw !== null && effectiveBalRaw !== '' && Number.isFinite(Number(effectiveBalRaw))
    ? Number(effectiveBalRaw)
    : null;
  const balanceAfter = (statementBalRaw == null && parsedBal === 0 && raw.accumulated === 0) ? null : parsedBal;

  let counterpartyName = String(
    raw.counterAccountName || raw.counter_account_name || raw.senderName || raw.receiverName
    || raw.corresponsiveName || raw.beneficiaryName || raw.subAccount || ''
  ).trim();
  let counterpartyAccount = String(
    raw.counterAccountNumber || raw.counter_account_number || raw.corresponsiveAccount || raw.senderAccount || ''
  ).trim();
  let counterpartyBank = String(
    raw.counterAccountBankName || raw.counter_account_bank_name || raw.corresponsiveBankName || ''
  ).trim();

  const content = String(row?.content || raw.transaction_content || raw.content || '').trim();
  const isOut = String(row?.transfer_type || raw.transfer_type || '').toLowerCase() === 'out';

  if (!counterpartyName && content) {
    // Pattern 1: "CT tu <STK> <TEN> toi <STK2> <TEN2>" (Vietcombank / MBBank / Napas)
    const ctMatch = /CT\s+tu\s+(\d{6,20})\s+([A-Z0-9\s]{2,60}?)\s+toi\s+(\d{6,20})(?:\s+([A-Z0-9\s]{2,60}?))?(?:\s+tai\s+([A-Z0-9\s]+)|\.|$)/i.exec(content);
    if (ctMatch) {
      if (isOut) {
        counterpartyAccount = counterpartyAccount || ctMatch[3].trim();
        counterpartyName = (ctMatch[4] || '').trim();
      } else {
        counterpartyAccount = counterpartyAccount || ctMatch[1].trim();
        counterpartyName = ctMatch[2].trim();
      }
      if (!counterpartyBank && /^MBVCB\./i.test(content)) counterpartyBank = 'Vietcombank';
      else if (!counterpartyBank && ctMatch[5]) counterpartyBank = ctMatch[5].trim();
    }

    // Pattern 2: MoMo ("MOMO<ID>MOMO" or "-MOMO")
    if (!counterpartyName) {
      const momoMatch = /MOMO(\d{8,15})MOMO/i.exec(content);
      if (momoMatch) {
        counterpartyName = 'Ví MoMo';
        counterpartyAccount = counterpartyAccount || momoMatch[1];
      } else if (/\bMOMO\b/i.test(content)) {
        counterpartyName = 'Ví MoMo';
      }
    }

    // Pattern 3: ZaloPay / ShopeePay / TheSieuRe / VNPay
    if (!counterpartyName) {
      if (/\bZALOPAY\b/i.test(content)) counterpartyName = 'Ví ZaloPay';
      else if (/\bSHOPEEPAY\b/i.test(content)) counterpartyName = 'Ví ShopeePay';
      else if (/\b(THESIEURE|TSR)\b/i.test(content)) counterpartyName = 'TheSieuRe';
      else if (/\bVNPAY\b/i.test(content)) counterpartyName = 'VNPay';
    }

    // Pattern 4: "TU <TEN> ..." or "CHUYEN TIEN DEN <TEN>"
    if (!counterpartyName) {
      const tuMatch = /(?:^|[.\s-])(?:TU|FROM)\s+([A-Z]{2,}(?:\s+[A-Z]{2,}){1,4})(?:\s+CHUYEN|\s+CK|\s+TOI|\s+-|\.)/i.exec(content);
      if (tuMatch) counterpartyName = tuMatch[1].trim();
    }
  }

  return { balanceAfter, counterpartyName, counterpartyAccount, counterpartyBank };
}

function safeDecryptBankAccountNumber(rawValue) {
  const raw = String(rawValue || '').trim();
  if (!raw) return '';
  if (!raw.startsWith('ENC:')) return raw;
  const dec = tryDecryptSecret(raw, 'finance');
  return dec.value || '';
}

export async function getDecryptedBankAccounts() {
  let rows = [];
  try {
    rows = await db.prepare('SELECT id, bank_name, account_number, account_holder, currency, ledger_account_code, opening_balance, status, provider, default_shop_id FROM finance_bank_accounts ORDER BY bank_name, id').all();
  } catch {
    try {
      rows = await db.prepare('SELECT id, bank_name, account_number, account_holder, currency, ledger_account_code, opening_balance, status, provider FROM finance_bank_accounts ORDER BY bank_name, id').all();
    } catch {
      try {
        rows = await db.prepare('SELECT id, bank_name, account_number, account_holder, currency, ledger_account_code, status FROM finance_bank_accounts ORDER BY bank_name, id').all();
      } catch {
        rows = await db.prepare('SELECT id, bank_name, account_number, account_holder, currency, status FROM finance_bank_accounts ORDER BY bank_name, id').all();
      }
    }
  }
  return rows.map((row) => {
    const accountNumber = safeDecryptBankAccountNumber(row.account_number);
    const digits = accountNumber.replace(/\D/g, '');
    const normalizedKey = normalizeBankAccountKey(accountNumber);
    const provider = ['sepay', 'pay2s'].includes(String(row.provider || '')) ? String(row.provider) : 'manual';
    return {
      id: row.id,
      bankName: row.bank_name || '',
      accountNumber,
      digits,
      normalizedKey,
      accountHolder: row.account_holder || '',
      currency: row.currency || 'VND',
      ledgerAccountCode: row.ledger_account_code || '112',
      openingBalance: Number(row.opening_balance || 0),
      status: row.status || 'Đang hoạt động',
      provider,
      defaultShopId: String(row.default_shop_id || '').trim(),
      displayName: `${row.bank_name || 'Ngân hàng'} (${accountNumber || row.id})`,
    };
  });
}

function normalizeLedgerAccountCode(rawCode) {
  return String(rawCode || '').replace(/^TK\s*/i, '').split(' (')[0].replace(/\s+/g, '').trim().toUpperCase();
}

export async function loadCashPostingAccountingContext(policy, bankAccounts = null) {
  const settingsRow = await db.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'company_profile'").get().catch(() => null);
  const company = safeJsonParse(settingsRow?.setting_value, {});
  const regime = String(company?.accountingRegime || policy?.companyTaxProfile?.accountingRegime || 'TT99').trim() || 'TT99';

  const coaRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_chart_of_accounts'").all().catch(() => []);
  const customChart = coaRows.map((r) => safeJsonParse(r.payload_json, {})).filter((a) => a && a.accountingRegime === regime);

  let validPostingOptions = [];
  let chartSource = 'statutory_template';
  let regimeName = regime;

  if (customChart.length > 0) {
    chartSource = 'custom_chart';
    const parentSet = new Set(customChart.map((a) => normalizeLedgerAccountCode(a.parentCode)).filter(Boolean));
    validPostingOptions = customChart
      .filter((a) => a.status === 'Đang sử dụng' && !parentSet.has(normalizeLedgerAccountCode(a.code)))
      .map((a) => ({ code: normalizeLedgerAccountCode(a.code), name: String(a.name || '').trim() }))
      .sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }));
  } else {
    const tpl = getChartOfAccountsTemplate(regime) || getChartOfAccountsTemplate('TT99');
    regimeName = tpl?.name || regime;
    const rawAccounts = Array.isArray(tpl?.accounts) ? tpl.accounts : [];
    const parentSet = new Set(rawAccounts.map((a) => normalizeLedgerAccountCode(a.parentCode)).filter(Boolean));
    validPostingOptions = rawAccounts
      .filter((a) => !parentSet.has(normalizeLedgerAccountCode(a.code)))
      .map((a) => ({ code: normalizeLedgerAccountCode(a.code), name: String(a.name || '').trim() }))
      .sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }));
  }

  const validCodeSet = new Set(validPostingOptions.map((o) => o.code));
  const closedRanges = await loadClosedLedgerRanges();
  const periodLocks = await getPeriodLocksMap(db);
  const banks = Array.isArray(bankAccounts) ? bankAccounts : await getDecryptedBankAccounts();
  const runningBalances = new Map(banks.map((b) => [b.id, Math.round(Number(b.openingBalance || 0))]));

  const completedCashRows = await db.prepare("SELECT source_account_id, transaction_type, amount FROM finance_cash_transactions WHERE source = 'bank' AND status = 'Đã hoàn thành'").all().catch(() => []);
  for (const cr of completedCashRows) {
    if (!cr.source_account_id || !runningBalances.has(cr.source_account_id)) continue;
    const prev = runningBalances.get(cr.source_account_id) || 0;
    const delta = cr.transaction_type === 'Thu' ? Math.round(Number(cr.amount || 0)) : -Math.round(Number(cr.amount || 0));
    runningBalances.set(cr.source_account_id, prev + delta);
  }

  return {
    regime,
    regimeName,
    chartSource,
    validPostingOptions,
    validCodeSet,
    closedRanges,
    periodLocks,
    runningBalances,
  };
}

function buildDefaultCashDraftFromBankTx(bankRow, matchedBank, accountingCtx, linkedEinvoice = null, automationCtx = null) {
  const isIn = bankRow.transfer_type === 'in';
  const txType = isIn ? 'Thu' : 'Chi';
  const amount = Math.round(Math.abs(Number(bankRow.amount || 0)));
  const extras = extractBankTxExtras(bankRow);
  const validSet = accountingCtx?.validCodeSet;
  const expectedCashPrefix = accountingCtx?.regime === 'TT132' ? '1112' : '112';
  const rawBankLedger = normalizeLedgerAccountCode(matchedBank?.ledgerAccountCode || (accountingCtx?.regime === 'TT132' ? '1112' : '1121'));
  const isAllowedBankOrWalletLedger = (code) => Boolean(code && (code.startsWith(expectedCashPrefix) || code.startsWith('1388')));
  const bankLedgerCode = (isAllowedBankOrWalletLedger(rawBankLedger) && (!validSet?.size || validSet.has(rawBankLedger)))
    ? rawBankLedger
    : (rawBankLedger.startsWith('1388')
      ? ([...(validSet || [])].find((c) => c.startsWith('1388')) || '1388')
      : (validSet?.has('1121')
        ? '1121'
        : ([...(validSet || [])].find((c) => c.startsWith(expectedCashPrefix)) || (accountingCtx?.regime === 'TT132' ? '1112' : '112'))));

  const detectedCounterparty = String(extras.counterpartyName || extras.counterpartyAccount || '').trim();
  const isTelecomCardCarrier = isIn && /^(viettel|vinaphone|mobifone|vietnamobile|gmobile|zing|garena)$/i.test(detectedCounterparty);
  const fallbackCounterparty = (detectedCounterparty && !isTelecomCardCarrier)
    ? detectedCounterparty
    : (isIn ? DEFAULT_CONSUMER_BUYER_NAME : 'Đối tác nhận tiền');
  const fallbackCategory = isIn
    ? (String(bankRow.shop_id || linkedEinvoice?.shop_id || matchedBank?.defaultShopId || '').trim() ? 'Thu tiền bán hàng' : 'Thu tiền gửi ngân hàng')
    : 'Chi tiền gửi ngân hàng';
  const fallbackCounterCode = isIn ? '131' : '331';

  const txDate = String(bankRow.transaction_date || todayVietnamIso()).slice(0, 10);
  const debitAccount = isIn ? bankLedgerCode : fallbackCounterCode;
  const creditAccount = isIn ? fallbackCounterCode : bankLedgerCode;
  const description = `${fallbackCategory} - ${fallbackCounterparty}`;
  const refText = String(bankRow.payment_code || bankRow.reference_code || bankRow.provider_tx_id || '').trim();

  const baseDraft = {
    bankTxId: bankRow.id,
    transferType: bankRow.transfer_type === 'in' ? 'in' : 'out',
    voucherType: txType,
    amount,
    date: txDate,
    voucherDate: txDate,
    category: fallbackCategory,
    detectedCounterparty,
    recipientOrPayer: fallbackCounterparty,
    payerName: fallbackCounterparty,
    description,
    debitAccount,
    creditAccount,
    business: fallbackCategory,
    reference: refText,
    sourceDocument: `bank-tx:${bankRow.id}`,
    attachmentCount: linkedEinvoice ? 1 : 0,
    note: String(bankRow.content || '').trim(),
    content: String(bankRow.content || '').trim(),
    paymentCode: String(bankRow.payment_code || '').trim(),
    referenceCode: String(bankRow.reference_code || '').trim(),
    provider: String(bankRow.provider || 'bank'),
    shopId: isIn ? String(bankRow.shop_id || linkedEinvoice?.shop_id || matchedBank?.defaultShopId || '').trim() : '',
    shopCode: '',
    shopName: '',
    invoiceNumber: linkedEinvoice?.invoice_number || '',
    invoiceRef: linkedEinvoice?.reference_code || '',
    issuedWithoutCash: Boolean(linkedEinvoice && linkedEinvoice.status === 'issued' && !linkedEinvoice.cash_transaction_id),
  };
  return applyCashAutomationToDraft(baseDraft, bankRow, matchedBank, accountingCtx, automationCtx, linkedEinvoice);
}

function isCalendarDate(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().slice(0, 10) === date;
}

function validateBankCashItemLaw(bankRow, item, accountingCtx, options = {}) {
  const errors = [];
  const txType = bankRow.transfer_type === 'in' ? 'Thu' : 'Chi';
  const expectedAmount = Math.round(Math.abs(Number(bankRow.amount || 0)));
  const amount = Math.round(Number(item?.amount ?? expectedAmount));
  if (amount <= 0) errors.push('Số tiền giao dịch phải lớn hơn 0.');
  if (amount !== expectedAmount) errors.push(`Số tiền phải khớp sao kê ngân hàng (${expectedAmount.toLocaleString('vi-VN')} đ).`);

  if (item?.voucherType && item.voucherType !== txType) {
    errors.push(`Giao dịch ${txType === 'Thu' ? 'tiền vào' : 'tiền ra'} bắt buộc lập Phiếu ${txType}.`);
  }

  const date = String(item?.date || bankRow.transaction_date || '').slice(0, 10);
  const voucherDate = String(item?.voucherDate || date).slice(0, 10);
  if (![date, voucherDate].every(isCalendarDate)) {
    errors.push('Ngày hạch toán và ngày chứng từ phải là ngày hợp lệ theo định dạng YYYY-MM-DD.');
  } else {
    const today = todayVietnamIso();
    if (date > today) errors.push('Ngày hạch toán không được lớn hơn ngày hiện tại.');
    const lock = evaluatePeriodLockStatus(date, accountingCtx?.periodLocks);
    if (!lock.allowed) errors.push(lock.message);
    const closedHit = findClosedPeriodForDate(date, accountingCtx?.closedRanges || []);
    if (closedHit) errors.push(`Kỳ kế toán ${closedHit.period} đã khóa sổ, không được ghi bút toán.`);
  }

  if (!String(item?.category || '').trim()) errors.push('Thiếu loại phiếu / nội dung thu chi.');
  if (!String(item?.recipientOrPayer || '').trim()) errors.push('Thiếu tên đối tượng nộp hoặc nhận.');
  if (!String(item?.description || '').trim()) errors.push('Thiếu diễn giải dòng hạch toán.');

  const debitAccount = normalizeLedgerAccountCode(item?.debitAccount);
  const creditAccount = normalizeLedgerAccountCode(item?.creditAccount);
  const accountPattern = /^\d{3,6}$/;
  if (!accountPattern.test(debitAccount) || !accountPattern.test(creditAccount)) {
    errors.push('TK Nợ và TK Có phải là mã tài khoản hợp lệ (3 đến 6 chữ số).');
  } else {
    if (debitAccount === creditAccount) errors.push('TK Nợ và TK Có không được trùng nhau.');
    if (accountingCtx?.validCodeSet) {
      const describeInvalidPostingAccount = (sideLabel, code) => {
        const childHints = (accountingCtx.validPostingOptions || [])
          .filter((o) => String(o.code || '').startsWith(code) && String(o.code || '') !== code)
          .slice(0, 4)
          .map((o) => `${o.code} - ${o.name}`);
        if (childHints.length > 0) {
          return `${sideLabel} ${code} là tài khoản tổng hợp, hãy chọn tài khoản chi tiết: ${childHints.join('; ')}.`;
        }
        return `${sideLabel} ${code} không phải tài khoản chi tiết đang dùng. Hãy đối chiếu chứng từ và chọn lại tài khoản.`;
      };
      if (!accountingCtx.validCodeSet.has(debitAccount)) {
        errors.push(describeInvalidPostingAccount('TK Nợ', debitAccount));
      }
      if (!accountingCtx.validCodeSet.has(creditAccount)) {
        errors.push(describeInvalidPostingAccount('TK Có', creditAccount));
      }
    }
    const cashPrefix = accountingCtx?.regime === 'TT132' ? '1112' : '112';
    const configuredLedger = normalizeLedgerAccountCode(options.matchedBank?.ledgerAccountCode || '');
    const allowedPrefixes = [cashPrefix];
    if (configuredLedger.startsWith('1388')) allowedPrefixes.push('1388');
    const matchesAllowedCash = (acc) => allowedPrefixes.some((p) => acc.startsWith(p));
    if (txType === 'Thu' && !matchesAllowedCash(debitAccount)) {
      errors.push(`Phiếu Thu tiền gửi ngân hàng/ví trung gian bắt buộc hạch toán TK Nợ nhóm ${allowedPrefixes.join(' hoặc ')}.`);
    }
    if (txType === 'Chi' && !matchesAllowedCash(creditAccount)) {
      errors.push(`Phiếu Chi tiền gửi ngân hàng/ví trung gian bắt buộc hạch toán TK Có nhóm ${allowedPrefixes.join(' hoặc ')}.`);
    }
  }

  if (item?.status && !['Chờ duyệt', 'Đã hoàn thành'].includes(item.status)) errors.push('Trạng thái phiếu thu chi không hợp lệ.');
  if (options.matchedBank && (bankRow.bank_account_id || bankRow.account_number) && !bankTxBelongsToAccount(bankRow, options.matchedBank)) {
    errors.push('Tài khoản đã chọn không khớp tài khoản trên sao kê.');
  }
  const targetStatus = item?.status === 'Chờ duyệt' ? 'Chờ duyệt' : 'Đã hoàn thành';
  if (targetStatus === 'Đã hoàn thành' && txType === 'Chi' && typeof options.projectedBalanceAfter === 'number' && options.projectedBalanceAfter < 0) {
    errors.push(`Số dư tài khoản ngân hàng không đủ để ghi chi (${options.projectedBalanceAfter.toLocaleString('vi-VN')} đ).`);
  }

  return {
    ok: errors.length === 0,
    errors,
    normalized: {
      txType,
      amount,
      date,
      voucherDate,
      category: String(item?.category || '').trim().slice(0, 500),
      recipientOrPayer: String(item?.recipientOrPayer || '').trim().slice(0, 200),
      payerName: String(item?.payerName || item?.recipientOrPayer || '').trim().slice(0, 200),
      counterpartyAddress: String(item?.counterpartyAddress || '').trim().slice(0, 500),
      counterpartyType: ['customer', 'supplier', 'partner', 'employee', 'other'].includes(item?.counterpartyType) ? item.counterpartyType : 'other',
      counterpartyContactId: String(item?.counterpartyContactId || '').trim().slice(0, 160),
      staffEmployeeCode: String(item?.staffEmployeeCode || '').trim().slice(0, 64).toUpperCase(),
      department: String(item?.department || '').trim().slice(0, 160),
      description: String(item?.description || '').trim().slice(0, 500),
      debitAccount,
      creditAccount,
      business: String(item?.business || item?.category || (txType === 'Thu' ? 'Thu tiền gửi ngân hàng' : 'Chi tiền gửi ngân hàng')).trim().slice(0, 500),
      reference: String(item?.reference ?? (bankRow.payment_code || bankRow.reference_code || bankRow.provider_tx_id || '')).trim().slice(0, 500),
      attachmentCount: Math.max(0, Math.min(10000, Number(item?.attachmentCount || 0) || 0)),
      currency: String(item?.currency || 'VND').trim().toUpperCase().slice(0, 12) || 'VND',
      note: String(item?.note ?? (bankRow.content || '')).trim().slice(0, 2000),
      status: targetStatus,
    },
  };
}

function normalizeBankAccountKey(val) {
  return String(val || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function bankTxBelongsToAccount(tx, bank) {
  if (!tx || !bank) return false;
  const txBankId = String(tx.bank_account_id || tx.bankAccountId || '').trim();
  if (txBankId) {
    return txBankId === bank.id;
  }
  const txAccRaw = String(tx.account_number ?? tx.accountNumber ?? '').trim();
  const txNorm = normalizeBankAccountKey(txAccRaw);
  const bankNorm = bank.normalizedKey || normalizeBankAccountKey(bank.accountNumber);
  if (!txNorm || !bankNorm) return false;
  if (txNorm === bankNorm) return true;
  const txDigits = txAccRaw.replace(/\D/g, '');
  const bankDigits = bank.digits || String(bank.accountNumber || '').replace(/\D/g, '');
  if (txDigits.length >= 6 && bankDigits.length >= 6) {
    return bankDigits === txDigits || bankDigits.endsWith(txDigits) || txDigits.endsWith(bankDigits);
  }
  return false;
}

export function matchDecryptedBankAccount(bankAccounts, accountNumberOrTx, preferredBankAccountId = '') {
  if (preferredBankAccountId) {
    const byId = bankAccounts.find((b) => b.id === preferredBankAccountId);
    if (byId) return byId;
  }
  if (accountNumberOrTx && typeof accountNumberOrTx === 'object') {
    const txBankId = String(accountNumberOrTx.bank_account_id || accountNumberOrTx.bankAccountId || '').trim();
    if (txBankId) {
      return bankAccounts.find((b) => b.id === txBankId) || null;
    }
    return bankAccounts.find((b) => bankTxBelongsToAccount(accountNumberOrTx, b)) || null;
  }
  const accRaw = String(accountNumberOrTx || '').trim();
  const accNorm = normalizeBankAccountKey(accRaw);
  if (!accNorm) return null;
  const exact = bankAccounts.find((b) => (b.normalizedKey || normalizeBankAccountKey(b.accountNumber)) === accNorm);
  if (exact) return exact;
  const accDigits = accRaw.replace(/\D/g, '');
  if (accDigits.length < 6) return null;
  return bankAccounts.find((b) => (
    b.digits && b.digits.length >= 6 && (b.digits === accDigits || b.digits.endsWith(accDigits) || accDigits.endsWith(b.digits))
  )) || null;
}

export function resolveBankAccountSelector(bankAccounts, selector) {
  const raw = String(selector || '').trim();
  if (!raw || !Array.isArray(bankAccounts) || bankAccounts.length === 0) return null;
  const active = bankAccounts.filter((b) => b.status === 'Đang hoạt động');
  const ordered = active.length ? [...active, ...bankAccounts.filter((b) => b.status !== 'Đang hoạt động')] : bankAccounts;

  const byId = ordered.find((b) => b.id === raw);
  if (byId) return byId;

  const norm = normalizeBankAccountKey(raw);
  const plain = normalizePlainVi(raw);
  if (!norm && !plain) return null;

  const byExactAcc = ordered.find((b) => (b.normalizedKey || normalizeBankAccountKey(b.accountNumber)) === norm);
  if (byExactAcc) return byExactAcc;

  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 6) {
    const byDigits = ordered.find((b) => b.digits && (b.digits === digits || b.digits.endsWith(digits) || digits.endsWith(b.digits)));
    if (byDigits) return byDigits;
  }

  const byExactName = ordered.find((b) => (
    normalizePlainVi(b.bankName) === plain
    || normalizePlainVi(b.displayName) === plain
    || normalizeBankAccountKey(b.bankName) === norm
  ));
  if (byExactName) return byExactName;

  const partialMatches = ordered.filter((b) => {
    const hay = normalizePlainVi(`${b.bankName} ${b.accountNumber} ${b.accountHolder} ${b.displayName}`);
    return hay.includes(plain) || normalizeBankAccountKey(b.bankName).includes(norm);
  });
  if (partialMatches.length === 1) return partialMatches[0];
  if (partialMatches.length > 1) {
    const activeMatches = partialMatches.filter((b) => b.status === 'Đang hoạt động');
    if (activeMatches.length === 1) return activeMatches[0];
  }
  return null;
}

function parseSearchVndAmount(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const cleaned = s.replace(/^[+-]\s*/, '').replace(/\s*(đ|d|vnd)$/i, '').trim();
  if (!cleaned || /[-/]/.test(cleaned)) return null;
  const shortMatch = /^(\d+(?:[.,]\d{1,3})?)\s*(k|nghìn|nghin|ngàn|ngan|tr|triệu|trieu)$/i.exec(cleaned);
  if (shortMatch) {
    const num = Number(shortMatch[1].replace(',', '.'));
    const unit = shortMatch[2].toLowerCase();
    const mult = unit.startsWith('tr') ? 1_000_000 : 1_000;
    const val = Math.round(num * mult);
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  if (!/^\d{1,3}([.,\s]\d{3})+$/.test(cleaned) && !/^\d+$/.test(cleaned)) return null;
  const digits = cleaned.replace(/[.,\s]/g, '');
  if (!digits || digits.length > 15) return null;
  const n = Number(digits);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const NON_REVENUE_CASH_IN_KEYWORDS = [
  'von gop',
  'gop von',
  'chu so huu',
  'noi bo',
  'nop tam',
  'lai tien gui',
  'lai ngan hang',
  'tra lai',
  'hoan ung',
  'hoan thue',
  'vay von',
  'giai ngan',
  'rut tien',
  'xac nhan lien ket',
  'lien ket tai khoan',
  'xac nhan ky hop dong',
  'xac minh tai khoan',
  'ky quy',
  'ky cuoc',
  'thu ho',
  'giu ho',
];

const NON_REVENUE_CREDIT_PREFIXES = ['411', '515', '341', '112', '111', '141', '333', '3388', '3386', '1388', '344', '711', '331'];

function normalizePlainVi(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

export function isNonRevenueBankCashVoucher(category, creditAccount = '', note = '') {
  const credit = String(creditAccount || '').trim();
  if (credit && NON_REVENUE_CREDIT_PREFIXES.some((p) => credit.startsWith(p))) {
    return true;
  }
  const catNorm = normalizePlainVi(category);
  if (catNorm && NON_REVENUE_CASH_IN_KEYWORDS.some((kw) => catNorm.includes(kw))) {
    return true;
  }
  const noteNorm = normalizePlainVi(note);
  if (
    noteNorm
    && (
      noteNorm.includes('tra lai tien gui')
      || noteNorm.includes('von gop')
      || noteNorm.includes('gop von')
      || noteNorm.includes('chuyen khoan noi bo')
      || noteNorm.includes('xac nhan ky hop dong')
      || noteNorm.includes('xac nhan lien ket')
      || noteNorm.includes('nhap so tien vao')
      || noteNorm.includes('dev test')
    )
  ) {
    return true;
  }
  return false;
}

function extractCreditAccountFromCashRow(cashRow) {
  if (cashRow?.creditAccount) return String(cashRow.creditAccount).trim();
  const lines = safeJsonParse(cashRow?.journal_lines_json, []);
  if (Array.isArray(lines) && lines[0]) {
    return String(lines[0].creditAccount || lines[0].credit_account || '').trim();
  }
  return '';
}

async function resolveActiveShopSourceForEInvoice(shopIdCandidate = '', productIdCandidate = '', appCodeCandidate = '', amount = 0, matchText = '') {
  const sid = String(shopIdCandidate || '').trim();
  const pid = String(productIdCandidate || '').trim();
  const appCode = String(appCodeCandidate || '').trim().toLowerCase();
  const shopCols = 'id, company_id, code, name, status, platform, channel_type, default_item_name, default_item_code, default_unit, default_vat_rate, default_buyer_name, default_buyer_tax_code, default_buyer_address, default_buyer_email, buyer_name_template, item_name_template';
  let shop = null;
  if (sid) {
    shop = await db.prepare(`SELECT ${shopCols} FROM shop_sources WHERE id = ? LIMIT 1`).get(sid).catch(() => null);
  }
  if (!shop && !sid && matchText) {
    const [allActiveShops, allActiveProds] = await Promise.all([
      db.prepare(`SELECT ${shopCols} FROM shop_sources WHERE status = 'active' ORDER BY created_at ASC`).all().catch(() => []),
      db.prepare("SELECT * FROM shop_source_products WHERE status = 'active' AND COALESCE(payment_code_prefix, '') <> '' ORDER BY is_default DESC, created_at ASC").all().catch(() => []),
    ]);
    const payHit = extractShopPaymentCodeMatch({ content: matchText }, allActiveShops, allActiveProds);
    if (payHit?.shop?.id) {
      shop = payHit.shop;
      if (payHit.product?.id && !pid) {
        return {
          shop,
          isActive: true,
          product: {
            id: payHit.product.id,
            code: payHit.product.code || shop.default_item_code || '',
            name: payHit.product.name || shop.default_item_name || '',
            unit: payHit.product.unit || shop.default_unit || 'Lần',
            vat_rate: payHit.product.vat_rate,
          },
        };
      }
    }
  }
  if (!shop && !sid && appCode && appCode !== 'erp') {
    shop = await db.prepare(`SELECT ${shopCols} FROM shop_sources WHERE status = 'active' AND (LOWER(code) = LOWER(?) OR LOWER(platform) = LOWER(?)) LIMIT 1`).get(appCode, appCode).catch(() => null);
  }
  if (!shop || shop.status !== 'active') {
    return { shop: shop || null, isActive: false, product: null };
  }
  const bestProd = await resolveBestShopProductForShopTx(db, shop, amount, matchText, pid).catch(() => null);
  const product = bestProd && bestProd.name
    ? {
        id: bestProd.id || '',
        code: bestProd.code || shop.default_item_code || '',
        name: bestProd.name,
        unit: bestProd.unit || shop.default_unit || 'Lần',
        vat_rate: bestProd.vatRate,
      }
    : null;
  return { shop, isActive: true, product };
}

async function insertDocLinkIdempotent(payload) {
  const {
    companyId = '',
    shopId = '',
    direction = 'in',
    sourceType,
    sourceId,
    targetType,
    targetId,
    linkType,
    allocatedAmount = 0,
    matchRule = 'auto_bank_shop_sync',
    note = '',
    actorId = 'system',
    ts = nowIso(),
  } = payload;
  if (!sourceType || !sourceId || !targetType || !targetId || !linkType) return;
  const existing = await db.prepare(`
    SELECT id FROM document_links
    WHERE source_type = ? AND source_id = ? AND target_type = ? AND target_id = ? AND link_type = ? AND status = 'active'
    LIMIT 1
  `).get(sourceType, sourceId, targetType, targetId, linkType);
  if (existing) return;
  await db.prepare(`
    INSERT INTO document_links (
      id, company_id, shop_id, direction, source_type, source_id, target_type, target_id,
      link_type, allocated_amount, currency, exchange_rate, certainty, status,
      match_rule, version, note, metadata_json, confirmed_by, confirmed_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VND', 1, 'confirmed', 'active', ?, 1, ?, '{}', ?, ?, ?, ?)
  `).run(
    randomUUID(),
    companyId,
    shopId,
    direction,
    sourceType,
    sourceId,
    targetType,
    targetId,
    linkType,
    Math.max(0, Math.round(Number(allocatedAmount || 0))),
    matchRule,
    note,
    actorId || 'system',
    ts,
    ts,
    ts,
  );
}

async function ensureSalesOrderFromBankCash({
  bankRow,
  cashRow,
  linkedShop,
  effectiveShopId,
  itemName,
  totalAmount,
  vatRate,
  vatAmount,
  buyerName,
  buyerTaxCode,
  externalId,
  txDateIso,
  actorId,
  ts,
}) {
  if (!effectiveShopId || !linkedShop || totalAmount <= 0 || !bankRow?.id || !cashRow?.id) {
    return { salesDocId: '', salesDocCode: '', created: false };
  }
  const existingLink = await db.prepare(`
    SELECT dl.source_id, dl.target_id, dl.source_type, dl.target_type, fd.id AS fd_id, fd.code AS fd_code
    FROM document_links dl
    JOIN finance_documents fd ON fd.id = CASE WHEN dl.target_type = 'finance_document' THEN dl.target_id ELSE dl.source_id END
    WHERE dl.status = 'active'
      AND fd.document_type = 'sale'
      AND fd.status <> 'Đã hủy'
      AND (
        (dl.source_type = 'cash_transaction' AND dl.source_id = ? AND dl.target_type = 'finance_document')
        OR (dl.source_type = 'bank_transaction' AND dl.source_id = ? AND dl.target_type = 'finance_document')
        OR (dl.target_type = 'cash_transaction' AND dl.target_id = ? AND dl.source_type = 'finance_document')
        OR (dl.target_type = 'bank_transaction' AND dl.target_id = ? AND dl.source_type = 'finance_document')
      )
    LIMIT 1
  `).get(cashRow.id, bankRow.id, cashRow.id, bankRow.id).catch(() => null);
  if (existingLink?.fd_id) {
    return { salesDocId: existingLink.fd_id, salesDocCode: existingLink.fd_code || '', created: false };
  }

  let creatorId = String(actorId || cashRow.created_by || '').trim();
  if (!creatorId) {
    const adminRow = await db.prepare("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY created_at ASC LIMIT 1").get().catch(() => null);
    const anyUser = adminRow || await db.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get().catch(() => null);
    creatorId = String(anyUser?.id || '').trim();
  }
  if (!creatorId) return { salesDocId: '', salesDocCode: '', created: false };

  const salesDocId = randomUUID();
  const datePart = String(txDateIso || ts).slice(0, 10).replace(/-/g, '') || ts.slice(0, 10).replace(/-/g, '');
  const salesDocCode = `DBH-${datePart}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const docDate = String(txDateIso || ts).slice(0, 10);
  const safeDesc = String(`${itemName || linkedShop.name || 'Bán hàng'}${externalId ? ` (${externalId})` : ''}`).slice(0, 400);

  try {
    await db.prepare(`
      INSERT INTO finance_documents (
        id, company_id, bank_tx_id, document_type, code, subtype, partner_name, description,
        amount, paid_amount, document_date, due_date, status, tax_code, vat_rate, vat_amount,
        shop_id, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'sale', ?, 'Đơn bán hàng', ?, ?, ?, ?, ?, ?, 'Đã duyệt', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      salesDocId,
      linkedShop.company_id || '',
      bankRow.id,
      salesDocCode,
      buyerName || DEFAULT_CONSUMER_BUYER_NAME,
      safeDesc,
      totalAmount,
      totalAmount,
      docDate,
      docDate,
      buyerTaxCode || '',
      Math.max(0, Math.round(Number(vatRate || 0))),
      Math.max(0, Math.round(Number(vatAmount || 0))),
      effectiveShopId,
      creatorId,
      ts,
      ts,
    );
  } catch {
    return { salesDocId: '', salesDocCode: '', created: false };
  }

  await insertDocLinkIdempotent({
    companyId: linkedShop.company_id || '',
    shopId: effectiveShopId,
    direction: 'in',
    sourceType: 'cash_transaction',
    sourceId: cashRow.id,
    targetType: 'finance_document',
    targetId: salesDocId,
    linkType: 'sales_order_settlement',
    allocatedAmount: totalAmount,
    matchRule: 'auto_bank_shop_sync',
    note: `Thu tiền ${cashRow.code || ''} từ Nguồn thu ${linkedShop.code || ''}`,
    actorId: creatorId,
    ts,
  });
  await insertDocLinkIdempotent({
    companyId: linkedShop.company_id || '',
    shopId: effectiveShopId,
    direction: 'in',
    sourceType: 'bank_transaction',
    sourceId: bankRow.id,
    targetType: 'finance_document',
    targetId: salesDocId,
    linkType: 'sales_order_settlement',
    allocatedAmount: totalAmount,
    matchRule: 'auto_bank_shop_sync',
    note: `Sao kê ${externalId || bankRow.id}`,
    actorId: creatorId,
    ts,
  });
  return { salesDocId, salesDocCode, created: true };
}

export async function ensureDraftEInvoiceFromBankCashVoucher(bankRow, cashRow, options = {}) {
  if (!bankRow || bankRow.transfer_type !== 'in' || Number(bankRow.amount || 0) <= 0) {
    return { created: false, skipped: true, reason: 'not_bank_inflow' };
  }
  if (!cashRow || cashRow.transaction_type !== 'Thu' || cashRow.status !== 'Đã hoàn thành' || cashRow.source !== 'bank') {
    return { created: false, skipped: true, reason: 'cash_not_completed_bank_thu' };
  }
  const creditAcc = extractCreditAccountFromCashRow(cashRow);
  if (isNonRevenueBankCashVoucher(cashRow.category, creditAcc, cashRow.note || bankRow.content)) {
    return { created: false, skipped: true, reason: 'non_revenue' };
  }
  const internalTransferRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_internal_transfers'").all().catch(() => []);
  const isInternalTransfer = internalTransferRows.some((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const ids = [p.bankTxId, p.sourceBankTxId, p.targetBankTxId, p.cashTransactionId, p.inCashId, p.outCashId, p.sourceCashId, p.targetCashId];
    return ids.some((x) => x && (String(x) === String(bankRow.id) || String(x) === String(cashRow.id)));
  });
  if (isInternalTransfer) {
    return { created: false, skipped: true, reason: 'internal_transfer' };
  }

  const appCode = String(bankRow.probable_app || '').trim().toLowerCase() || 'erp';
  let candidateShopId = String(cashRow.shop_id || bankRow.shop_id || options.shopId || '').trim();
  if (!candidateShopId && cashRow.source_account_id) {
    const bAcc = await db.prepare('SELECT default_shop_id FROM finance_bank_accounts WHERE id = ? LIMIT 1').get(cashRow.source_account_id).catch(() => null);
    candidateShopId = String(bAcc?.default_shop_id || '').trim();
  }
  const candidateTotalVnd = Math.round(Math.abs(Number(cashRow.amount || bankRow.amount || 0)));
  const matchText = `${bankRow.payment_code || ''} ${cashRow.reference || ''} ${bankRow.content || ''} ${cashRow.note || ''}`;
  const { shop: linkedShop, isActive: shopIsActive, product: defaultShopProduct } = await resolveActiveShopSourceForEInvoice(
    candidateShopId,
    options.preferredProductId || '',
    appCode,
    candidateTotalVnd,
    matchText,
  );
  const effectiveShopId = shopIsActive && linkedShop?.id ? linkedShop.id : '';

  const ts = nowIso();
  // Layer 1: Check existing non-cancelled e-invoice (including voided_draft so user-excluded rows never respawn)
  const existingById = await db.prepare(`
    SELECT id, status, reference_code, shop_id, items_json
    FROM tax_hub_einvoices
    WHERE (bank_tx_id = ? OR cash_transaction_id = ?) AND status <> 'cancelled'
    LIMIT 1
  `).get(bankRow.id, cashRow.id);
  if (existingById) {
    if (effectiveShopId && !String(existingById.shop_id || '').trim()) {
      await db.prepare('UPDATE tax_hub_einvoices SET shop_id = ?, updated_at = ? WHERE id = ?').run(effectiveShopId, ts, existingById.id).catch(() => {});
    }
    return { created: false, skipped: true, reason: 'already_exists', einvoiceId: existingById.id, status: existingById.status };
  }

  // Layer 2: Check if an already-issued unlinked legacy invoice matches payment_code / reference_code; never hijack an invoice already bound to a different bank/cash transfer
  const candidateTokens = [
    bankRow.payment_code,
    bankRow.reference_code,
    cashRow.reference,
  ].map((s) => String(s || '').trim()).filter((s) => s.length >= 6);
  for (const tok of candidateTokens) {
    const matchedExisting = await db.prepare(`
      SELECT id, status, reference_code, bank_tx_id, cash_transaction_id, shop_id
      FROM tax_hub_einvoices
      WHERE status <> 'cancelled'
        AND (COALESCE(bank_tx_id, '') = '' OR bank_tx_id = ?)
        AND (COALESCE(cash_transaction_id, '') = '' OR cash_transaction_id = ?)
        AND (
          LOWER(external_id) = LOWER(?)
          OR LOWER(external_id) LIKE LOWER(?)
          OR LOWER(reference_code) = LOWER(?)
          OR LOWER(reference_code) = LOWER(?)
          OR LOWER(reference_code) LIKE LOWER(?)
        )
      ORDER BY CASE WHEN status = 'issued' THEN 0 ELSE 1 END, created_at DESC
      LIMIT 1
    `).get(bankRow.id, cashRow.id, tok, `${tok}-%`, tok, `KIYO-ERP-${tok}`, `%-${tok}-%`);
    if (matchedExisting) {
      if (!matchedExisting.bank_tx_id || !matchedExisting.cash_transaction_id || (effectiveShopId && !matchedExisting.shop_id)) {
        await db.prepare(`
          UPDATE tax_hub_einvoices
          SET bank_tx_id = CASE WHEN bank_tx_id IS NULL OR bank_tx_id = '' THEN ? ELSE bank_tx_id END,
              cash_transaction_id = CASE WHEN cash_transaction_id IS NULL OR cash_transaction_id = '' THEN ? ELSE cash_transaction_id END,
              shop_id = CASE WHEN (shop_id IS NULL OR shop_id = '') AND ? <> '' THEN ? ELSE shop_id END,
              updated_at = ?
          WHERE id = ?
        `).run(bankRow.id, cashRow.id, effectiveShopId, effectiveShopId, ts, matchedExisting.id);
      }
      return {
        created: false,
        skipped: true,
        relinked: true,
        reason: 'relinked_existing',
        einvoiceId: matchedExisting.id,
        status: matchedExisting.status,
      };
    }
  }

  // Quy định KIYOVN ERP: phải có Nguồn thu (đang hoạt động) mới được tạo nháp và xuất hóa đơn từ Sao kê -> Thu chi.
  if (!effectiveShopId || !linkedShop) {
    return { created: false, skipped: true, reason: 'missing_revenue_source' };
  }

  const policy = options.policy || await getStoredPolicy().catch(() => getActiveTaxPolicy() || defaultTaxPolicy());
  const cfg = options.sepayConfig || await getSePayConfigInternal();
  const totalAmount = Math.round(Math.abs(Number(cashRow.amount || bankRow.amount || 0)));
  if (totalAmount <= 0) {
    return { created: false, skipped: true, reason: 'invalid_amount' };
  }

  const serviceCode = 'HOSTING_SERVER';
  const txDateIso = String(bankRow.transaction_date || cashRow.transaction_date || ts).slice(0, 10);
  const vatResolved = resolveVatRateForService(serviceCode, txDateIso, policy);
  const prodVat = defaultShopProduct && defaultShopProduct.vat_rate !== undefined && defaultShopProduct.vat_rate !== null && Number.isFinite(Number(defaultShopProduct.vat_rate))
    ? Number(defaultShopProduct.vat_rate)
    : null;
  const shopVat = linkedShop && linkedShop.default_vat_rate !== undefined && linkedShop.default_vat_rate !== null && Number.isFinite(Number(linkedShop.default_vat_rate))
    ? Number(linkedShop.default_vat_rate)
    : null;
  const configuredVat = cfg.einvoiceDefaultVatRate !== null && cfg.einvoiceDefaultVatRate !== undefined && Number.isFinite(Number(cfg.einvoiceDefaultVatRate))
    ? Number(cfg.einvoiceDefaultVatRate)
    : null;
  const vatRate = prodVat !== null
    ? prodVat
    : (shopVat !== null
      ? shopVat
      : (configuredVat !== null
        ? configuredVat
        : (Number.isFinite(Number(vatResolved?.vatRate)) && Number(vatResolved.vatRate) >= 0 ? Number(vatResolved.vatRate) : 10)));
  const subtotalAmount = vatRate > 0 ? Math.round(totalAmount / (1 + vatRate / 100)) : totalAmount;
  const vatAmount = totalAmount - subtotalAmount;

  const baseExternalId = String(bankRow.payment_code || cashRow.reference || bankRow.reference_code || bankRow.provider_tx_id || bankRow.id.slice(0, 12)).trim();
  const baseSafeExt = baseExternalId.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 28) || bankRow.id.slice(0, 12).toUpperCase();
  let externalId = baseExternalId;
  let referenceCode = `KIYO-ERP-${baseSafeExt}`;
  const existingRefCollision = await db.prepare(
    "SELECT id FROM tax_hub_einvoices WHERE status <> 'cancelled' AND (LOWER(reference_code) = LOWER(?) OR LOWER(external_id) = LOWER(?)) LIMIT 1"
  ).get(referenceCode, externalId);
  if (existingRefCollision) {
    const disambig = String(bankRow.reference_code || bankRow.id || cashRow.id)
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(-6)
      .toUpperCase() || randomUUID().slice(0, 6).toUpperCase();
    externalId = `${baseExternalId}-${disambig}`;
    referenceCode = `KIYO-ERP-${baseSafeExt.slice(0, 21)}-${disambig}`;
  }
  const templateVars = {
    buyer_name: '',
    order_code: externalId,
    product_name: String(defaultShopProduct?.name || linkedShop?.default_item_name || '').trim(),
    product_code: String(defaultShopProduct?.code || linkedShop?.default_item_code || '').trim(),
    source_code: linkedShop.code || '',
    source_name: linkedShop.name || '',
    amount: String(totalAmount),
  };

  const itemCode = String(defaultShopProduct?.code || linkedShop?.default_item_code || '').trim();
  const renderedTplItemName = linkedShop?.item_name_template ? renderInvoiceTemplate(linkedShop.item_name_template, templateVars) : '';
  const itemName = String(renderedTplItemName || defaultShopProduct?.name || linkedShop?.default_item_name || '').trim();
  if (missingPlatformFeeEvidence(linkedShop, bankRow, totalAmount, [{ name: itemName }])) {
    return { created: false, skipped: true, reason: 'platform_fee_evidence_required' };
  }
  const itemUnit = String(defaultShopProduct?.unit || linkedShop?.default_unit || 'Lần').trim() || 'Lần';

  const items = [{
    line_number: 1,
    line_type: 1,
    item_code: itemCode,
    item_name: itemName,
    name: itemName,
    unit: itemUnit,
    quantity: 1,
    unit_price: subtotalAmount,
    amount: subtotalAmount,
    tax_rate: vatRate,
    tax_amount: vatAmount,
    total_amount: totalAmount,
  }];

  // Tuyệt đối KHÔNG lấy tên người gửi / ví điện tử trên sao kê ngân hàng (Ví MoMo, ShopeePay, Zion, Dịch vụ Di động Trực tuyến...) làm tên người mua hóa đơn.
  // Chỉ dùng cấu hình Người mua mặc định của Nguồn thu (mặc định "Bán cho người tiêu dùng") hoặc biến {{...}} khi có dữ liệu thật từ API web ngoài.
  const shopBuyerTpl = linkedShop?.buyer_name_template ? renderInvoiceTemplate(linkedShop.buyer_name_template, templateVars) : '';
  const shopBuyerDefault = String(shopBuyerTpl || linkedShop?.default_buyer_name || '').trim() || DEFAULT_CONSUMER_BUYER_NAME;
  const buyer = resolveCompliantEInvoiceBuyer(
    {
      name: shopBuyerDefault,
      taxCode: String(linkedShop?.default_buyer_tax_code || '').trim(),
      address: String(linkedShop?.default_buyer_address || '').trim(),
      email: String(linkedShop?.default_buyer_email || '').trim(),
    },
    { externalId, referenceCode, policy },
  );

  const issuedDate = String(bankRow.transaction_date || cashRow.transaction_date || ts).replace('T', ' ').slice(0, 19);
  const tplCode = String(cfg.einvoiceTemplateCode || '1').trim();
  const series = String(cfg.einvoiceSeries || 'C26TKN').trim();
  const envMode = cfg.einvoiceEnvironment === 'sandbox' ? 'sandbox' : 'production';
  const rowId = randomUUID();

  const salesEnsured = await ensureSalesOrderFromBankCash({
    bankRow,
    cashRow,
    linkedShop,
    effectiveShopId,
    itemName,
    totalAmount,
    vatRate,
    vatAmount,
    buyerName: buyer.name,
    buyerTaxCode: buyer.taxCode,
    externalId,
    txDateIso,
    actorId: options.actorId || cashRow.created_by || '',
    ts,
  });

  await db.prepare(`INSERT INTO tax_hub_einvoices (
    id, event_id, bank_tx_id, cash_transaction_id, company_id, shop_id, app_code, external_id, reference_code, provider, environment, provider_account_id,
    template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
    subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
    tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
    provider_response_json, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'sepay', ?, ?, ?, ?, '', '', ?, 'VND', ?, ?, ?, ?, ?, ?, 'draft', '', '', '', NULL, '', '', '{}', ?, ?)`)
    .run(
      rowId, bankRow.matched_event_id || null, bankRow.id, cashRow.id, linkedShop.company_id || '', effectiveShopId,
      appCode, externalId, referenceCode, envMode, cfg.einvoiceProviderAccountId || '',
      tplCode, series, issuedDate,
      subtotalAmount, vatRate, vatAmount, totalAmount,
      JSON.stringify(buyer), JSON.stringify(items), ts, ts,
    );

  if (salesEnsured?.salesDocId) {
    await insertDocLinkIdempotent({
      companyId: linkedShop.company_id || '',
      shopId: effectiveShopId,
      direction: 'in',
      sourceType: 'finance_document',
      sourceId: salesEnsured.salesDocId,
      targetType: 'tax_hub_einvoice',
      targetId: rowId,
      linkType: 'order_to_invoice',
      allocatedAmount: totalAmount,
      matchRule: 'auto_bank_shop_sync',
      note: `Hóa đơn nháp từ đơn ${salesEnsured.salesDocCode}`,
      actorId: options.actorId || cashRow.created_by || 'system',
      ts,
    });
  }

  return {
    created: true,
    skipped: false,
    einvoiceId: rowId,
    referenceCode,
    status: 'draft',
    shopId: effectiveShopId,
    salesDocCreated: Boolean(salesEnsured?.created),
    salesDocId: salesEnsured?.salesDocId || '',
    salesDocCode: salesEnsured?.salesDocCode || '',
  };
}

let lastAutoDraftSyncWatermark = '';
let autoDraftSyncInFlight = null;

async function ensureAutoDraftsFromBankCashIfNeeded(policy = null) {
  try {
    const row = await db.prepare(`
      SELECT COUNT(*) AS cnt, COALESCE(MAX(updated_at), '') AS max_updated
      FROM finance_cash_transactions
      WHERE source = 'bank' AND transaction_type = 'Thu' AND status = 'Đã hoàn thành' AND source_document LIKE 'bank-tx:%'
    `).get();
    const watermark = `${Number(row?.cnt || 0)}:${String(row?.max_updated || '')}`;
    if (watermark === lastAutoDraftSyncWatermark) return;
    if (autoDraftSyncInFlight) {
      await autoDraftSyncInFlight;
      return;
    }
    autoDraftSyncInFlight = syncEInvoiceDraftsFromBankCash({ policy })
      .then(() => {
        lastAutoDraftSyncWatermark = watermark;
      })
      .finally(() => {
        autoDraftSyncInFlight = null;
      });
    await autoDraftSyncInFlight;
  } catch (err) {
    console.warn('Auto draft einvoice sync skipped:', err instanceof Error ? err.message : String(err));
  }
}

async function syncEInvoiceDraftsFromBankCash({ dateFrom = '', dateTo = '', policy = null } = {}) {
  const effectivePolicy = policy || await getStoredPolicy().catch(() => getActiveTaxPolicy() || defaultTaxPolicy());
  const sepayConfig = await getSePayConfigInternal();
  const where = [
    "source = 'bank'",
    "transaction_type = 'Thu'",
    "status = 'Đã hoàn thành'",
    "source_document LIKE 'bank-tx:%'",
  ];
  const params = [];
  if (dateFrom) {
    where.push('SUBSTR(transaction_date, 1, 10) >= ?');
    params.push(dateFrom);
  }
  if (dateTo) {
    where.push('SUBSTR(transaction_date, 1, 10) <= ?');
    params.push(dateTo);
  }
  const cashRows = await db.prepare(`
    SELECT * FROM finance_cash_transactions
    WHERE ${where.join(' AND ')}
    ORDER BY transaction_date DESC, created_at DESC
  `).all(...params);

  const bankRows = await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in'").all();
  const bankById = new Map(bankRows.map((b) => [b.id, b]));

  let createdCount = 0;
  let relinkedIssuedCount = 0;
  let skippedFeeEvidenceCount = 0;
  let skippedNonRevenueCount = 0;
  let skippedMissingShopCount = 0;
  let skippedExistingCount = 0;
  let skippedNoBankTxCount = 0;

  for (const cashRow of cashRows) {
    const bankTxId = String(cashRow.source_document || '').replace(/^bank-tx:/, '').trim();
    const bankRow = bankById.get(bankTxId);
    if (!bankRow) {
      skippedNoBankTxCount += 1;
      continue;
    }
    const res = await ensureDraftEInvoiceFromBankCashVoucher(bankRow, cashRow, {
      policy: effectivePolicy,
      sepayConfig,
    });
    if (res.created) createdCount += 1;
    else if (res.relinked) relinkedIssuedCount += 1;
    else if (res.reason === 'platform_fee_evidence_required') skippedFeeEvidenceCount += 1;
    else if (res.reason === 'non_revenue') skippedNonRevenueCount += 1;
    else if (res.reason === 'missing_revenue_source') skippedMissingShopCount += 1;
    else skippedExistingCount += 1;
  }

  return {
    totalScanned: cashRows.length,
    createdCount,
    relinkedIssuedCount,
    skippedFeeEvidenceCount,
    skippedNonRevenueCount,
    skippedMissingShopCount,
    skippedExistingCount,
    skippedNoBankTxCount,
  };
}

export async function postBankTransactionToCashLedger(bankRow, actorId = '', options = {}) {
  if (!bankRow?.id) return { ok: false, reason: 'missing_bank_transaction' };
  const { draftInput, ...result } = await db.transaction(async () => {
    if (db.pool) await db.query("SELECT pg_advisory_xact_lock(hashtext('finance_general_ledger'))");
    const current = await db.prepare(`SELECT * FROM tax_hub_bank_transactions WHERE id = ?${db.pool ? ' FOR UPDATE' : ''}`).get(bankRow.id);
    if (!current) return { ok: false, reason: 'missing_bank_transaction' };
    return saveBankCashVoucher(current, actorId, options);
  });

  // Chỉ lập nháp sau khi phiếu và Sổ Cái đã ghi thành công.
  if (!draftInput) return result;
  try {
    const draft = await db.transaction(() => ensureDraftEInvoiceFromBankCashVoucher(
      draftInput.bank, draftInput.cash, draftInput.options,
    ));
    if (draft.created) {
      result.draftEInvoiceCreated = true;
      result.draftEInvoiceId = draft.einvoiceId;
      result.draftEInvoiceReference = draft.referenceCode;
    } else if (draft.reason) result.draftSkippedReason = draft.reason;
    if (draft.salesDocCreated) {
      result.salesDocCreated = true;
      result.salesDocId = draft.salesDocId;
      result.salesDocCode = draft.salesDocCode;
    }
  } catch (error) {
    result.draftSkippedReason = 'error';
    console.warn('Không thể tạo nháp hóa đơn cho phiếu ngân hàng:', error.message);
  }
  return result;
}

async function saveBankCashVoucher(bankRow, actorId, options) {
  if (!Number.isSafeInteger(Number(bankRow.amount)) || Number(bankRow.amount) <= 0) return { ok: false, reason: 'invalid_amount' };
  const sourceDoc = `bank-tx:${bankRow.id}`;
  const existing = (await loadBankCashVouchers(db, bankRow.id)).get(bankRow.id);
  if (existing) {
    return {
      ok: true,
      skipped: true,
      code: existing.code,
      id: existing.id,
      txType: existing.transaction_type,
      amount: Number(existing.amount || 0),
      date: existing.transaction_date,
      category: existing.category,
      recipientOrPayer: existing.counterparty || '',
      draftEInvoiceCreated: false,
    };
  }

  let createdBy = String(actorId || '').trim();
  if (!createdBy) {
    const adminRow = await db.prepare("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY created_at ASC LIMIT 1").get();
    const anyUser = adminRow || await db.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get();
    createdBy = anyUser?.id || '';
  }
  if (!createdBy) return { ok: false, reason: 'no_actor' };

  const bankAccounts = Array.isArray(options.bankAccounts) ? options.bankAccounts : await getDecryptedBankAccounts();
  const matchedBank = matchDecryptedBankAccount(bankAccounts, bankRow, options.preferredBankAccountId || '');
  if ((options.preferredBankAccountId && matchedBank?.id !== options.preferredBankAccountId)
    || (matchedBank && matchedBank.status !== 'Đang hoạt động')) {
    return { ok: false, reason: 'validation_failed', errors: ['Tài khoản ngân hàng không tồn tại hoặc đã ngừng hoạt động.'] };
  }
  const accountName = matchedBank && matchedBank.accountNumber
    ? matchedBank.displayName
    : `${matchedBank?.bankName || bankRow.bank_brand || 'Ngân hàng'} (${bankRow.account_number || matchedBank?.accountHolder || matchedBank?.id || 'Chưa rõ'})`;
  const sourceAccountId = matchedBank?.id || null;

  const accountingCtx = options.accountingCtx
    ? { ...options.accountingCtx, periodLocks: await getPeriodLocksMap(db), closedRanges: await loadClosedLedgerRanges() }
    : await loadCashPostingAccountingContext(options.policy || defaultTaxPolicy(), bankAccounts);
  const automationCtx = options.automationCtx || await loadCashAutomationContext();
  const baseDraft = buildDefaultCashDraftFromBankTx(bankRow, matchedBank, accountingCtx, null, automationCtx);
  const mergedDraft = { ...baseDraft, ...(options.itemOverride || {}) };
  const skipDraftForThisItem = options.autoCreateDraftEInvoice === false
    || mergedDraft.skipAutoDraftEInvoice === true
    || options.itemOverride?.skipAutoDraftEInvoice === true
    || options.itemOverride?.createInvoiceDraft === false;
  const validation = validateBankCashItemLaw(bankRow, mergedDraft, accountingCtx, {
    projectedBalanceAfter: options.projectedBalanceAfter,
    matchedBank,
  });
  if (!validation.ok) {
    return { ok: false, reason: 'validation_failed', errors: validation.errors };
  }

  const v = validation.normalized;
  const resolvedShopId = v.txType === 'Thu'
    ? String(mergedDraft.shopId || bankRow.shop_id || matchedBank?.defaultShopId || '').trim()
    : '';
  const ts = nowIso();
  const id = randomUUID();
  const codePrefix = v.txType === 'Thu' ? 'PTNH' : 'PCNH';
  const code = `${codePrefix}-${v.date.replace(/-/g, '')}-${randomBytes(4).toString('hex').toUpperCase()}`;
  const journalLines = [{
    description: v.description,
    debitAccount: v.debitAccount,
    creditAccount: v.creditAccount,
    amount: v.amount,
    business: v.business,
  }];

  await db.prepare(`INSERT INTO finance_cash_transactions (
    id, code, transaction_type, source, category, amount, transaction_date, counterparty,
    account_name, status, note, journal_lines_json, attachments_json, voucher_date, currency,
    reference, staff_employee_code, payer_name, counterparty_address, attachment_count,
    source_document, source_account_id, counterparty_type, counterparty_contact_id, department,
    company_id, shop_id, created_by, created_at, updated_at
  ) VALUES (?, ?, ?, 'bank', ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      id, code, v.txType, v.category, v.amount, v.date, v.recipientOrPayer,
      accountName, v.status, v.note, JSON.stringify(journalLines), v.voucherDate, v.currency || matchedBank?.currency || 'VND',
      v.reference, v.staffEmployeeCode, v.payerName, v.counterpartyAddress, v.attachmentCount,
      sourceDoc, sourceAccountId, v.counterpartyType, v.counterpartyContactId || null, v.department,
      bankRow.company_id || matchedBank?.companyId || '', resolvedShopId, createdBy, ts, ts,
    );

  if (v.status === 'Đã hoàn thành') {
    const sourceReference = `cash-voucher:${id}`;
    const ledgerKey = `${sourceReference}:1`;
    const entry = {
      key: ledgerKey,
      voucherCode: code,
      entryDate: v.date,
      description: v.description,
      business: v.business,
      debitAccount: v.debitAccount,
      creditAccount: v.creditAccount,
      amount: v.amount,
      author: options.actorName || 'Hệ thống Thu chi',
      authorId: createdBy,
      status: 'Đã ghi sổ cái',
      sourceModule: 'cash_voucher',
      sourceReference,
      accountingRegime: accountingCtx.regime,
      createdAt: ts,
    };
    await db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
      VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)`)
      .run(randomUUID(), ledgerKey, createdBy, JSON.stringify(entry), ts, ts);

    await db.prepare("UPDATE tax_hub_einvoices SET cash_transaction_id = ?, updated_at = ? WHERE bank_tx_id = ? AND (cash_transaction_id IS NULL OR cash_transaction_id = '')")
      .run(id, ts, bankRow.id);
    await db.prepare("UPDATE finance_cash_external_transactions SET cash_transaction_id = ?, reconcile_status = 'posted_cash', updated_at = ? WHERE bank_tx_id = ?")
      .run(id, ts, bankRow.id);
    if (resolvedShopId && resolvedShopId !== String(bankRow.shop_id || '').trim()) {
      await db.prepare('UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ?').run(resolvedShopId, ts, bankRow.id);
    }
    if (v.txType === 'Thu' && v.creditAccount.startsWith('3388') && String(bankRow.reconcile_status || '') === 'unmatched') {
      await db.prepare("UPDATE tax_hub_bank_transactions SET reconcile_status = 'reconciled', updated_at = ? WHERE id = ?").run(ts, bankRow.id);
    }
    await insertDocLinkIdempotent({
      companyId: bankRow.company_id || matchedBank?.companyId || '',
      shopId: resolvedShopId,
      direction: v.txType === 'Thu' ? 'in' : 'out',
      sourceType: 'bank_transaction',
      sourceId: bankRow.id,
      targetType: 'cash_transaction',
      targetId: id,
      linkType: 'bank_to_cash_sync',
      allocatedAmount: v.amount,
      matchRule: 'auto_bank_shop_sync',
      note: `${code} từ sao kê ${bankRow.reference_code || bankRow.payment_code || bankRow.id}`,
      actorId: createdBy,
      ts,
    });
  }

  const completed = v.status === 'Đã hoàn thành';
  const draftInput = completed && v.txType === 'Thu' && !skipDraftForThisItem ? {
    bank: { ...bankRow, shop_id: resolvedShopId, payment_code: mergedDraft.paymentCode || bankRow.payment_code || '' },
    cash: {
      id, code, transaction_type: v.txType, source: 'bank', category: v.category, amount: v.amount,
      transaction_date: v.date, counterparty: v.recipientOrPayer, payer_name: v.payerName, status: v.status,
      note: v.note, reference: v.reference, creditAccount: v.creditAccount, shop_id: resolvedShopId, created_by: createdBy,
    },
    options: { policy: options.policy, actorId: createdBy, preferredProductId: mergedDraft.matchedProductId || '' },
  } : null;
  return {
    ok: true,
    skipped: false,
    id,
    code,
    txType: v.txType,
    amount: v.amount,
    date: v.date,
    category: v.category,
    recipientOrPayer: v.recipientOrPayer,
    sourceAccountId,
    accountName,
    shopId: resolvedShopId,
    status: v.status,
    debitAccount: v.debitAccount,
    creditAccount: v.creditAccount,
    draftEInvoiceCreated: false,
    salesDocCreated: false,
    draftInput,
    ...(!completed ? { draftSkippedReason: 'not_completed' } : skipDraftForThisItem ? { draftSkippedReason: 'explicit_skip' } : {}),
  };
}

export async function syncEInvoicesToGeneralLedger(options = {}) {
  return db.transaction(async () => {
    if (db.pool) await db.query("SELECT pg_advisory_xact_lock(hashtext('finance_general_ledger'))");
    return syncInvoiceLedgerInTransaction(options);
  });
}

async function syncInvoiceLedgerInTransaction({
  actorId = '',
  actorName = 'Hệ thống Hóa đơn điện tử',
  policy = defaultTaxPolicy(),
  accountingCtx = null,
} = {}) {
  const ctx = accountingCtx || await loadCashPostingAccountingContext(policy, await getDecryptedBankAccounts());
  const allInvRows = await db.prepare(
    'SELECT id, reference_code, invoice_series, invoice_number, issued_date, created_at, subtotal_amount, vat_rate, vat_amount, total_amount, app_code, status, adjustment_type, parent_einvoice_id FROM tax_hub_einvoices ORDER BY issued_date ASC'
  ).all();
  const replacedParentIds = replacedInvoiceIds(allInvRows);
  const invRows = allInvRows.filter((r) => (r.status === 'issued' || r.status === 'adjusted') && !replacedParentIds.has(String(r.id || '')));
  const obsoleteInvIds = new Set(
    allInvRows
      .filter((r) => ['replaced', 'cancelled', 'voided_draft'].includes(String(r.status || '')) || replacedParentIds.has(String(r.id || '')))
      .map((r) => String(r.id || ''))
  );

  let ownerId = String(actorId || '').trim();
  if (!ownerId) {
    const adminRow = await db.prepare("SELECT id FROM users WHERE role IN ('ADMIN', 'SUPER_ADMIN', 'admin', 'super_admin') ORDER BY created_at ASC LIMIT 1").get();
    const anyUser = adminRow || await db.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get();
    ownerId = anyUser?.id || '';
  }

  const existingGlRows = await db.prepare("SELECT id, record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key LIKE 'einvoice:%'").all();
  const existingKeys = new Set(existingGlRows.map(row => row.record_key));
  const locks = await getPeriodLocksMap(db);
  const closedRanges = accountingCtx ? [...(ctx.closedRanges || []), ...await loadClosedLedgerRanges()] : ctx.closedRanges;
  const today = todayVietnamIso();
  const canPost = date => isCalendarDate(date) && date <= today
    && evaluatePeriodLockStatus(date, locks).allowed && !findClosedPeriodForDate(date, closedRanges);
  const leaf = (codes) => !ctx.validCodeSet ? codes[0] : codes.find(code => ctx.validCodeSet.has(code));
  const receivableCode = leaf(['131', '1311']);
  const revCode = leaf(['5113', '511', '91111']);
  const vatOutCode = leaf(['33311', '3331', '33131']);
  const byId = new Map(allInvRows.map(row => [row.id, row]));
  const replacements = new Map();
  const review = new Set();
  const held = new Set();
  for (const inv of invRows) {
    const base = Number(inv.subtotal_amount);
    const vat = Number(inv.vat_amount);
    const reduction = inv.adjustment_type === 'adjust' && inv.parent_einvoice_id;
    if (!receivableCode || (base && !revCode) || (vat && !vatOutCode)
      || !Number.isSafeInteger(base) || !Number.isSafeInteger(vat) || (!reduction && (base < 0 || vat < 0))) {
      held.add(inv.id);
      review.add(inv.id);
    }
    const seen = new Set();
    let child = inv;
    while (child && replacesOriginal(child) && child.parent_einvoice_id && !seen.has(child.id)) {
      seen.add(child.id);
      const parentId = child.parent_einvoice_id;
      const previous = replacements.get(parentId);
      if (previous && previous.id !== inv.id) {
        held.add(previous.id);
        held.add(inv.id);
        review.add(parentId);
      }
      replacements.set(parentId, inv);
      child = byId.get(parentId);
    }
  }

  // Preflight both revenue and VAT before reversing either. Cancellation alone supplies no posting date.
  const reversals = [];
  for (const row of existingGlRows) {
    const match = /^einvoice:(.+):(rev|vat)$/.exec(row.record_key);
    if (!match || !obsoleteInvIds.has(match[1])) continue;
    const original = { ...safeJsonParse(row.payload_json, {}), key: row.record_key };
    if (original.reversed || original.reversedByEntryKey) continue;
    const replacement = replacements.get(match[1]);
    const date = String(replacement?.issued_date || '').slice(0, 10);
    const accounts = [original.debitAccount, original.creditAccount];
    if (!replacement || !canPost(date) || !canPost(original.entryDate) || date < original.entryDate
      || date.slice(0, 7) !== original.entryDate.slice(0, 7)
      || original.status !== 'Đã ghi sổ cái' || original.reversesEntryKey || original.lines?.length
      || original.sourceModule !== (match[2] === 'vat' ? 'einvoice_output_vat' : 'einvoice_revenue')
      || !Number.isSafeInteger(original.amount) || original.amount <= 0
      || accounts.some(code => !code || (ctx.validCodeSet && !ctx.validCodeSet.has(code)))) {
      review.add(match[1]);
      if (replacement) held.add(replacement.id);
      continue;
    }
    reversals.push({ row, original, replacement, date });
  }

  let reversedCount = 0;
  for (const { row, original, replacement, date } of reversals) {
    if (held.has(replacement.id)) continue;
    await postLedgerReversal(db, {
      rowId: row.id, original, actor: { id: ownerId, name: actorName }, reversalDate: date,
      reason: 'Hóa đơn thay thế ' + replacement.reference_code, accountingRegime: original.accountingRegime || ctx.regime,
    });
    reversedCount += 1;
  }

  const ts = nowIso();
  let postedCount = 0;
  let skippedCount = 0;

  for (const inv of invRows) {
    const entryDate = String(inv.issued_date || '').slice(0, 10);
    if (!canPost(entryDate) || held.has(inv.id)) {
      skippedCount += 1;
      continue;
    }

    const voucherCode = `${String(inv.invoice_series || '').trim()}${String(inv.invoice_number || '').trim()}` || String(inv.reference_code || inv.id);
    const subAmt = Math.round(Number(inv.subtotal_amount || 0));
    const vatAmt = Math.round(Number(inv.vat_amount || 0));
    const sourceReference = `einvoice:${inv.id}`;

    const adjustment = inv.adjustment_type === 'adjust' && inv.parent_einvoice_id;
    if (subAmt > 0 || (adjustment && subAmt < 0)) {
      const revKey = `${sourceReference}:rev`;
      if (!existingKeys.has(revKey)) {
        const entry = {
          key: revKey,
          voucherCode,
          entryDate,
          description: `Doanh thu hóa đơn điện tử ${voucherCode}`,
          business: `Ghi nhận doanh thu hóa đơn (${inv.app_code || 'sepay'})`,
          debitAccount: subAmt < 0 ? revCode : receivableCode,
          creditAccount: subAmt < 0 ? receivableCode : revCode,
          amount: Math.abs(subAmt),
          author: actorName,
          authorId: ownerId,
          status: 'Đã ghi sổ cái',
          sourceModule: 'einvoice_revenue',
          sourceReference,
          accountingRegime: ctx.regime,
          createdAt: ts,
        };
        await db.prepare("INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)")
          .run(randomUUID(), revKey, ownerId, JSON.stringify(entry), ts, ts);
        existingKeys.add(revKey);
        postedCount += 1;
      } else {
        skippedCount += 1;
      }
    }

    if (vatAmt > 0 || (adjustment && vatAmt < 0)) {
      const vatKey = `${sourceReference}:vat`;
      if (!existingKeys.has(vatKey)) {
        const entry = {
          key: vatKey,
          voucherCode,
          entryDate,
          description: `Thuế GTGT đầu ra hóa đơn ${voucherCode} (${Number(inv.vat_rate || 0)}%)`,
          business: `Thuế GTGT đầu ra hóa đơn (${inv.app_code || 'sepay'})`,
          debitAccount: vatAmt < 0 ? vatOutCode : receivableCode,
          creditAccount: vatAmt < 0 ? receivableCode : vatOutCode,
          amount: Math.abs(vatAmt),
          author: actorName,
          authorId: ownerId,
          status: 'Đã ghi sổ cái',
          sourceModule: 'einvoice_output_vat',
          sourceReference,
          accountingRegime: ctx.regime,
          createdAt: ts,
        };
        await db.prepare("INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)")
          .run(randomUUID(), vatKey, ownerId, JSON.stringify(entry), ts, ts);
        existingKeys.add(vatKey);
        postedCount += 1;
      } else {
        skippedCount += 1;
      }
    }
  }

  if (review.size) logger.warn('einvoice_ledger_review_required', { count: review.size });
  return { postedCount, reversedCount, removedReplacedCount: 0, skippedCount, totalInvoices: invRows.length,
    reviewCount: review.size, reviewInvoiceIds: [...review].slice(0, 50) };
}

async function runReconciliation() {
  const unmatchedBank = await db.prepare(
    "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status IN ('unmatched', 'needs_manual_review') ORDER BY transaction_date ASC"
  ).all();
  let matchedCount = 0;
  for (const row of unmatchedBank) {
    const res = await tryMatchSingleBankTx(row);
    if (res && (res.status === 'matched' || res.status === 'amount_mismatch')) matchedCount += 1;
  }
  const remBank = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'unmatched'").get();
  const manualRev = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'needs_manual_review'").get();
  const remEvents = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_events WHERE bank_tx_id IS NULL AND reconcile_status = 'unmatched'").get();
  return {
    matchedCount,
    manualReviewCount: Number(manualRev?.c || 0),
    remainingUnmatchedBank: Number(remBank?.c || 0),
    remainingUnmatchedEvents: Number(remEvents?.c || 0),
  };
}

function resolveRealServiceNameForEvent(eventRow, policy, metadata = {}) {
  const explicitName = String(
    metadata.itemName || metadata.productName || metadata.planName || metadata.serviceName || metadata.description || ''
  ).trim();
  if (explicitName) return explicitName;
  const service = policy.serviceCatalog.find((s) => s.code === eventRow.service_code);
  return service?.name || eventRow.service_code || '';
}

function buildDefaultInvoiceItemsFromEvent(eventRow, policy) {
  const metadata = safeJsonParse(eventRow.metadata_json, {});
  const service = policy.serviceCatalog.find((s) => s.code === eventRow.service_code);
  const subtotal = Number(eventRow.subtotal_amount || 0);
  const vatRate = Number(eventRow.vat_rate || 0);
  const vatAmount = Number(eventRow.vat_amount || 0);
  const total = subtotal + vatAmount;
  if (Array.isArray(metadata.items) && metadata.items.length > 0) {
    return metadata.items.map((it, idx) => {
      const qty = Math.max(1, Number(it.quantity || 1));
      const amt = Number(it.amount ?? (Number(it.unit_price || it.unitPrice || 0) * qty));
      const rate = Number(it.tax_rate ?? it.vatRate ?? vatRate);
      const tax = Number(it.tax_amount ?? it.vatAmount ?? Math.round((amt * Math.max(0, rate)) / 100));
      return {
        item_code: String(it.item_code || it.code || `DV${idx + 1}`),
        name: String(it.item_name || it.name || resolveRealServiceNameForEvent(eventRow, policy, metadata)),
        unit: String(it.unit || service?.unit || 'Gói'),
        quantity: qty,
        unit_price: Number(it.unit_price ?? it.unitPrice ?? Math.round(amt / qty)),
        amount: amt,
        tax_rate: rate,
        tax_amount: tax,
        total_amount: Number(it.total_amount ?? (amt + tax)),
      };
    });
  }
  const name = resolveRealServiceNameForEvent(eventRow, policy, metadata);
  const unit = service?.unit || 'Lần';
  return [{
    name,
    unit,
    quantity: 1,
    unit_price: subtotal,
    amount: subtotal,
    tax_rate: vatRate,
    tax_amount: vatAmount,
    total_amount: total,
  }];
}

export const DECREE_254_CONSUMER_LABEL = 'Bán cho người tiêu dùng';
const LEGACY_CONSUMER_LABELS = new Set([
  'khách lẻ không lấy hóa đơn',
  'khách lẻ',
  'người mua không lấy hóa đơn',
  'khách hàng không cung cấp thông tin',
  'bán cho người tiêu dùng',
]);
const ORG_NAME_HINT_RE = /\b(công\s*ty|cty|tnhh|cổ\s*phần|dntn|doanh\s*nghiệp|hộ\s*kinh\s*doanh|chi\s*nhánh|hợp\s*tác\s*xã|viện|trường|bệnh\s*viện|ủy\s*ban|ubnd|sở|phòng|ban|trung\s*tâm|tổng\s*công\s*ty|tập\s*đoàn|company|co\.,?\s*ltd|llc|inc\.?|corp\.?|jsc)\b/i;

export function looksLikeUsernameOrHandle(value) {
  const s = String(value || '').trim();
  if (!s) return true;
  if (LEGACY_CONSUMER_LABELS.has(s.toLowerCase())) return true;
  if (ORG_NAME_HINT_RE.test(s)) return false;
  if (/[_@]/.test(s)) return true;
  // Single token without whitespace (e.g., wezythe, BaoDinh, Leo, thienpham, 17nguyennhatlam)
  if (!/\s/.test(s)) return true;
  // Contains digits without organization hints (e.g. "player 123", "user 01")
  if (/\d/.test(s)) return true;
  // Require at least 2 alphabetic tokens for a real personal full name
  const alphaTokens = s.split(/\s+/).filter((tok) => /[A-Za-zÀ-ỹ]/.test(tok));
  if (alphaTokens.length < 2) return true;
  return false;
}

/**
 * Chuẩn hóa thông tin người mua hóa đơn điện tử theo Nghị định 254/2026/NĐ-CP:
 * - Tuyệt đối KHÔNG dùng username/nickname game làm họ tên người mua trên hóa đơn điện tử.
 * - Nếu khách hàng là người tiêu dùng không cung cấp thông tin định danh -> "Bán cho người tiêu dùng".
 * - Nếu cung cấp đầy đủ thông tin cá nhân (họ tên thật) hoặc doanh nghiệp (tên tổ chức / MST) -> dùng tương ứng.
 * - Luôn giữ lại internalUsername & internalTransactionCode trong dữ liệu nội bộ để đối soát web tích hợp.
 */
export function resolveCompliantEInvoiceBuyer(rawBuyer = {}, opts = {}) {
  const src = rawBuyer && typeof rawBuyer === 'object' ? rawBuyer : {};
  const externalId = String(opts.externalId || '').trim();
  const referenceCode = String(opts.referenceCode || '').trim();
  const policyDefault = String(opts.policy?.eInvoicePolicy?.defaultBuyerName || '').trim();
  const consumerLabel = (!policyDefault || LEGACY_CONSUMER_LABELS.has(policyDefault.toLowerCase()))
    ? DECREE_254_CONSUMER_LABEL
    : policyDefault;

  const explicitUsername = String(
    src.internalUsername || src.username || src.accountUsername || src.playerName || src.nickName || ''
  ).trim();
  const rawName = String(src.name || '').trim();
  const explicitCompanyName = String(src.companyName || src.entityName || src.organizationName || '').trim();
  const explicitFullName = String(src.fullName || src.legalName || '').trim();

  // Chặn tuyệt đối tên đơn vị trung gian thanh toán / ví điện tử (Ví MoMo, ShopeePay, ZaloPay/Zion, Dịch vụ Di động Trực tuyến...) làm tên người mua hóa đơn
  const isBlockedIntermediary = !opts.allowIntermediaryBuyer && (
    detectPaymentIntermediaryBuyer(rawName).isIntermediary
    || detectPaymentIntermediaryBuyer(explicitCompanyName).isIntermediary
    || detectPaymentIntermediaryBuyer(explicitFullName).isIntermediary
  );
  if (isBlockedIntermediary) {
    return {
      name: consumerLabel,
      taxCode: '',
      address: String(src.address || '').trim(),
      email: String(src.email || '').trim(),
      phone: String(src.phone || '').trim(),
      type: 'individual',
      buyerClassification: 'unidentified_consumer',
      ...(String(src.internalTransactionCode || referenceCode || externalId || '').trim()
        ? { internalTransactionCode: String(src.internalTransactionCode || referenceCode || externalId || '').trim() }
        : {}),
    };
  }

  const taxCode = String(src.taxCode || '').trim();
  const idNumber = String(src.idNumber || src.cccd || src.identityNumber || '').trim();
  const address = String(src.address || '').trim();
  const email = String(src.email || '').trim();
  const phone = String(src.phone || '').trim();
  const rawType = String(src.type || '').trim().toLowerCase();

  const isOrgTaxCode = /^\d{10}(-\d{3})?$/.test(taxCode);
  const isPersonalIdCode = /^\d{12}$/.test(idNumber || taxCode);

  const candidateOrgName = explicitCompanyName || (
    (isOrgTaxCode || rawType === 'organization' || rawType === 'company' || ORG_NAME_HINT_RE.test(rawName))
      ? rawName
      : ''
  );
  const nameMatchesExplicitUsername = Boolean(explicitUsername && rawName && rawName.toLowerCase() === explicitUsername.toLowerCase());
  const rawNameIsUsername = nameMatchesExplicitUsername || looksLikeUsernameOrHandle(rawName);
  const fullNameIsValid = Boolean(explicitFullName && !looksLikeUsernameOrHandle(explicitFullName));

  const internalUsername = explicitUsername
    || (rawName && rawNameIsUsername && !LEGACY_CONSUMER_LABELS.has(rawName.toLowerCase()) ? rawName : '');
  const internalTransactionCode = String(src.internalTransactionCode || referenceCode || externalId || '').trim();

  // 1. Doanh nghiệp / Tổ chức cung cấp đầy đủ thông tin
  if (candidateOrgName && !LEGACY_CONSUMER_LABELS.has(candidateOrgName.toLowerCase()) && !nameMatchesExplicitUsername && (isOrgTaxCode || explicitCompanyName || ORG_NAME_HINT_RE.test(candidateOrgName) || rawType === 'organization' || rawType === 'company')) {
    return {
      name: candidateOrgName,
      taxCode,
      address,
      email,
      phone,
      type: 'organization',
      buyerClassification: 'organization',
      ...(idNumber ? { idNumber } : {}),
      ...(internalUsername ? { internalUsername } : {}),
      ...(internalTransactionCode ? { internalTransactionCode } : {}),
    };
  }

  // 2. Cá nhân cung cấp đầy đủ họ tên thật (và có thể kèm CCCD / MST cá nhân / địa chỉ / SĐT)
  const validPersonalName = fullNameIsValid ? explicitFullName : (!rawNameIsUsername ? rawName : '');
  if (validPersonalName) {
    return {
      name: validPersonalName,
      taxCode: taxCode || (isPersonalIdCode ? idNumber : ''),
      address,
      email,
      phone,
      type: 'individual',
      buyerClassification: 'identified_individual',
      ...(idNumber ? { idNumber } : {}),
      ...(internalUsername ? { internalUsername } : {}),
      ...(internalTransactionCode ? { internalTransactionCode } : {}),
    };
  }

  // 3. Người tiêu dùng không cung cấp thông tin định danh -> "Bán cho người tiêu dùng"
  return {
    name: consumerLabel,
    taxCode: '',
    address,
    email,
    phone,
    type: 'individual',
    buyerClassification: 'unidentified_consumer',
    ...(internalUsername ? { internalUsername } : {}),
    ...(internalTransactionCode ? { internalTransactionCode } : {}),
  };
}

async function createOrUpdateEInvoiceForEvent(eventRow, buyerOverride, policy, sepayCfg) {
  const existing = eventRow.einvoice_id
    ? await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(eventRow.einvoice_id)
    : await db.prepare('SELECT * FROM tax_hub_einvoices WHERE event_id = ?').get(eventRow.id);

  const eventBuyer = safeJsonParse(eventRow.buyer_json, {});
  const eventMeta = safeJsonParse(eventRow.metadata_json, {});
  const linkedShop = eventRow.shop_id
    ? await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(eventRow.shop_id).catch(() => null)
    : (eventRow.app_code
      ? await db.prepare('SELECT * FROM shop_sources WHERE LOWER(code) = LOWER(?) OR LOWER(platform) = LOWER(?) LIMIT 1').get(eventRow.app_code, eventRow.app_code).catch(() => null)
      : null);

  const apiTemplateVars = {
    buyer_name: eventBuyer.name || eventBuyer.fullName || eventBuyer.companyName || '',
    customer_name: eventBuyer.name || eventBuyer.fullName || eventBuyer.companyName || '',
    buyer_tax_code: eventBuyer.taxCode || '',
    buyer_address: eventBuyer.address || '',
    buyer_email: eventBuyer.email || '',
    buyer_phone: eventBuyer.phone || '',
    order_code: eventRow.external_id || '',
    product_name: eventMeta.itemName || eventMeta.productName || eventMeta.serviceName || '',
    product_code: eventMeta.itemCode || eventMeta.productCode || eventRow.service_code || '',
    source_code: linkedShop?.code || eventRow.app_code || '',
    source_name: linkedShop?.name || '',
  };

  let shopTemplatedBuyerName = '';
  if (linkedShop?.buyer_name_template) {
    shopTemplatedBuyerName = renderInvoiceTemplate(linkedShop.buyer_name_template, apiTemplateVars);
  }
  const fallbackShopBuyerName = String(linkedShop?.default_buyer_name || '').trim() || DEFAULT_CONSUMER_BUYER_NAME;

  const mergedRawBuyer = {
    name: shopTemplatedBuyerName || eventBuyer.name || fallbackShopBuyerName,
    taxCode: eventBuyer.taxCode || linkedShop?.default_buyer_tax_code || '',
    address: eventBuyer.address || linkedShop?.default_buyer_address || '',
    email: eventBuyer.email || linkedShop?.default_buyer_email || '',
    ...eventBuyer,
    ...(shopTemplatedBuyerName ? { name: shopTemplatedBuyerName } : {}),
    ...(buyerOverride && typeof buyerOverride === 'object' ? buyerOverride : {}),
  };
  const safeAppPreview = String(eventRow.app_code || 'ERP').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  const safeExtPreview = String(eventRow.external_id || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 28);
  const buyer = resolveCompliantEInvoiceBuyer(mergedRawBuyer, {
    externalId: eventRow.external_id,
    referenceCode: existing?.reference_code || (safeExtPreview ? `KIYO-${safeAppPreview}-${safeExtPreview}` : ''),
    policy,
  });

  let items = buildDefaultInvoiceItemsFromEvent(eventRow, policy);
  if (linkedShop) {
    const shopProduct = await db.prepare("SELECT * FROM shop_source_products WHERE shop_id = ? AND status = 'active' ORDER BY is_default DESC, created_at ASC LIMIT 1").get(linkedShop.id).catch(() => null);
    const templatedItemName = linkedShop.item_name_template ? renderInvoiceTemplate(linkedShop.item_name_template, apiTemplateVars) : '';
    const shopFallbackName = templatedItemName || String(shopProduct?.name || linkedShop.default_item_name || '').trim();
    if (shopFallbackName) {
      items = items.map((it) => {
        const curN = String(it?.item_name || it?.name || '').trim();
        if (curN && !isGenericEInvoiceItemName(curN)) return it;
        return {
          ...it,
          item_name: shopFallbackName,
          name: shopFallbackName,
          item_code: String(it?.item_code || shopProduct?.code || linkedShop.default_item_code || 'DV1'),
          unit: String(it?.unit || shopProduct?.unit || linkedShop.default_unit || 'Lần'),
        };
      });
    }
  }
  const subtotal = Number(eventRow.subtotal_amount || 0);
  const vatRate = Number(eventRow.vat_rate || 0);
  const vatAmount = Number(eventRow.vat_amount || 0);
  const invoiceTotal = subtotal + vatAmount;

  const ts = nowIso();
  const resolvedEventShopId = String(linkedShop?.id || eventRow.shop_id || '').trim();
  const resolvedEventCompanyId = String(linkedShop?.company_id || eventRow.company_id || '').trim();
  if (existing) {
    if (['draft', 'queued', 'failed', 'voided_draft'].includes(existing.status)) {
      const nextStatus = existing.status === 'voided_draft' && invoiceTotal > 0 ? 'draft' : existing.status;
      await db.prepare(`UPDATE tax_hub_einvoices
        SET shop_id = CASE WHEN (shop_id IS NULL OR shop_id = '') AND ? <> '' THEN ? ELSE shop_id END,
            company_id = CASE WHEN (company_id IS NULL OR company_id = '') AND ? <> '' THEN ? ELSE company_id END,
            buyer_json = ?, items_json = ?, subtotal_amount = ?, vat_rate = ?, vat_amount = ?, total_amount = ?, status = ?, updated_at = ?
        WHERE id = ?`)
        .run(resolvedEventShopId, resolvedEventShopId, resolvedEventCompanyId, resolvedEventCompanyId, JSON.stringify(buyer), JSON.stringify(items), subtotal, vatRate, vatAmount, invoiceTotal, nextStatus, ts, existing.id);
    }
    return await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(existing.id);
  }

  const id = randomUUID();
  const safeApp = String(eventRow.app_code || 'ERP').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  const safeExt = String(eventRow.external_id || id.slice(0, 8)).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 28);
  const referenceCode = `KIYO-${safeApp}-${safeExt}`;
  const issuedDate = String(eventRow.occurred_at || ts).replace('T', ' ').slice(0, 19);

  await db.prepare(`INSERT INTO tax_hub_einvoices (
    id, event_id, company_id, shop_id, app_code, external_id, reference_code, provider, environment, provider_account_id,
    template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
    subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
    tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
    provider_response_json, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, 'sepay', ?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, 'draft', '', '', '', NULL, '', '', '{}', ?, ?)`)
    .run(
      id, eventRow.id, resolvedEventCompanyId, resolvedEventShopId, eventRow.app_code, eventRow.external_id, referenceCode,
      'production',
      sepayCfg.einvoiceProviderAccountId || '',
      sepayCfg.einvoiceTemplateCode || policy.eInvoicePolicy.defaultTemplateCode || '1',
      sepayCfg.einvoiceSeries || policy.eInvoicePolicy.defaultSeries || 'C26TKN',
      issuedDate, eventRow.currency || 'VND',
      subtotal, vatRate, vatAmount, invoiceTotal,
      JSON.stringify(buyer), JSON.stringify(items), ts, ts
    );
  await db.prepare('UPDATE tax_hub_events SET einvoice_id = ?, updated_at = ? WHERE id = ?').run(id, ts, eventRow.id);
  return await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
}

/**
 * Cap nhat an toan hoa don nhap lien ket voi su kien:
 * - TUYET DOI KHONG xoa hoa don va KHONG tu y phat hanh hoa don that.
 * - Neu hoa don da phat hanh (issued), chi tra ve canh bao can lap hoa don dieu chinh.
 */
async function syncDraftEInvoiceSafely(eventRow, treatment, policy, sepayCfg, { createMissingDraft = false } = {}) {
  const existing = eventRow.einvoice_id
    ? await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(eventRow.einvoice_id)
    : await db.prepare('SELECT * FROM tax_hub_einvoices WHERE event_id = ?').get(eventRow.id);
  const ts = nowIso();

  if (existing) {
    if (existing.status === 'issued') {
      return { action: 'issued_untouched_requires_adjustment', invoiceId: existing.id };
    }
    if (!treatment.shouldCreateEinvoice || treatment.invoiceTotalAmount <= 0) {
      if (existing.status !== 'voided_draft') {
        await db.prepare('UPDATE tax_hub_einvoices SET status = ?, updated_at = ? WHERE id = ?')
          .run('voided_draft', ts, existing.id);
        return { action: 'marked_voided_draft', invoiceId: existing.id, beforeStatus: existing.status };
      }
      return { action: 'unchanged', invoiceId: existing.id };
    }
    const items = buildDefaultInvoiceItemsFromEvent(eventRow, policy);
    const nextStatus = existing.status === 'voided_draft' ? 'draft' : existing.status;
    const changed = Number(existing.subtotal_amount) !== Number(eventRow.subtotal_amount)
      || Number(existing.vat_amount) !== Number(eventRow.vat_amount)
      || Number(existing.total_amount) !== Number(treatment.invoiceTotalAmount)
      || existing.status !== nextStatus;
    if (changed) {
      await db.prepare(`UPDATE tax_hub_einvoices
        SET subtotal_amount = ?, vat_rate = ?, vat_amount = ?, total_amount = ?, items_json = ?, status = ?, updated_at = ?
        WHERE id = ?`)
        .run(
          Number(eventRow.subtotal_amount || 0),
          Number(eventRow.vat_rate || 0),
          Number(eventRow.vat_amount || 0),
          Number(treatment.invoiceTotalAmount || 0),
          JSON.stringify(items),
          nextStatus,
          ts,
          existing.id
        );
      return {
        action: 'updated_draft',
        invoiceId: existing.id,
        before: { subtotal: Number(existing.subtotal_amount), vat: Number(existing.vat_amount), total: Number(existing.total_amount), status: existing.status },
        after: { subtotal: Number(eventRow.subtotal_amount), vat: Number(eventRow.vat_amount), total: Number(treatment.invoiceTotalAmount), status: nextStatus },
      };
    }
    return { action: 'unchanged', invoiceId: existing.id };
  }

  if (createMissingDraft && treatment.shouldCreateEinvoice && treatment.invoiceTotalAmount > 0) {
    const created = await createOrUpdateEInvoiceForEvent(eventRow, null, policy, sepayCfg);
    return { action: 'created_draft', invoiceId: created.id };
  }
  return { action: 'none', invoiceId: null };
}

function resolveScopedAppCode(authCtx, requestedApp = '') {
  const reqApp = String(requestedApp || '').trim();
  if (authCtx?.kind === 'app') {
    const own = String(authCtx.appCode || '').trim();
    if (reqApp && reqApp.toLowerCase() !== own.toLowerCase()) {
      const err = new Error('API Key chỉ được phép truy cập dữ liệu của ứng dụng sở hữu.');
      err.status = 403;
      throw err;
    }
    return authCtx.scopes?.includes('tax:read:all') ? reqApp : own;
  }
  return reqApp;
}

async function notifyOwningApp(appCode, eventName, payload) {
  if (!appCode) return;
  const app = await db.prepare('SELECT * FROM tax_hub_apps WHERE LOWER(app_code) = LOWER(?) AND is_active = 1').get(appCode);
  if (!app || !app.webhook_url) return;
  const secret = app.webhook_secret_enc ? decryptSecretStrict(app.webhook_secret_enc, 'finance') : '';
  await dispatchOutboundWebhook({ url: app.webhook_url, secret, eventName, payload });
}

async function ingestSingleEvent({ payload, authCtx, idempotencyHeader, policy, sepayCfg }) {
  const appCode = String(authCtx.kind === 'app' ? authCtx.appCode : (payload.sourceApp || payload.appCode || 'erp-admin')).trim().toLowerCase();
  const eventType = String(payload.eventType || 'order.paid').trim();
  const externalId = String(payload.externalId || '').trim();
  if (!externalId) {
    const err = new Error('Thiếu externalId của sự kiện thương mại.');
    err.status = 422;
    throw err;
  }
  const idempotencyKey = String(idempotencyHeader || payload.idempotencyKey || `${eventType}:${externalId}`).trim();
  const existing = await db.prepare('SELECT * FROM tax_hub_events WHERE app_code = ? AND idempotency_key = ?').get(appCode, idempotencyKey);
  if (existing) {
    return { event: serializeEventRow(existing), idempotent: true };
  }

  const occurredAt = String(payload.occurredAt || nowIso()).trim();
  const isoDate = /^\d{4}-\d{2}-\d{2}/.test(occurredAt) ? occurredAt.slice(0, 10) : todayVietnamIso();
  const defaultService = authCtx.app?.default_service_code || 'HOSTING_SERVER';
  const paymentChannel = String(payload.paymentChannel || 'sepay').trim().toLowerCase();
  const grossAmount = Math.round(Number(payload.grossAmount ?? payload.amount ?? 0));
  if (!Number.isFinite(grossAmount) || grossAmount < 0) {
    const err = new Error('grossAmount phải là số tiền không âm.');
    err.status = 422;
    throw err;
  }

  // Lien ket giao dich hoan tien (refund) ve giao dich goc theo originalEventId hoac originalExternalId
  const rawOriginalEventId = String(payload.originalEventId || payload.metadata?.originalEventId || '').trim();
  const rawOriginalExternalId = String(payload.originalExternalId || payload.metadata?.originalExternalId || '').trim();
  let originalEvent = null;
  if (rawOriginalEventId) {
    originalEvent = authCtx.kind === 'app'
      ? await db.prepare('SELECT * FROM tax_hub_events WHERE id = ? AND LOWER(app_code) = LOWER(?)').get(rawOriginalEventId, appCode)
      : await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(rawOriginalEventId);
    if (!originalEvent) {
      const err = new Error(`Không tìm thấy giao dịch gốc ${rawOriginalEventId} để liên kết hoàn tiền.`);
      err.status = 404;
      throw err;
    }
  } else if (rawOriginalExternalId) {
    originalEvent = await db.prepare(
      'SELECT * FROM tax_hub_events WHERE LOWER(app_code) = LOWER(?) AND external_id = ? ORDER BY created_at DESC LIMIT 1'
    ).get(appCode, rawOriginalExternalId);
    if (!originalEvent) {
      const err = new Error(`Không tìm thấy giao dịch gốc ${rawOriginalExternalId} để liên kết hoàn tiền.`);
      err.status = 404;
      throw err;
    }
  }

  const serviceCode = String(payload.serviceCode || originalEvent?.service_code || defaultService).trim().toUpperCase();
  const isEscrowRefund = payload.isEscrowRefund !== undefined
    ? Boolean(payload.isEscrowRefund)
    : (originalEvent?.business_nature === 'escrow_collection');

  const customerCreditAmount = payload.customerCreditAmount !== undefined
    ? Math.max(0, Math.round(Number(payload.customerCreditAmount) || 0))
    : (payload.metadata?.credited_amount !== undefined ? Math.max(0, Math.round(Number(payload.metadata.credited_amount) || 0)) : undefined);

  // Danh gia nghia vu thue, doanh thu, hoa don va but toan hoan toan theo BAN CHAT NGHIEP VU (khong phu thuoc kenh thanh toan).
  let treatment;
  try {
    treatment = evaluateAccountingTreatment({
      businessNature: payload.businessNature,
      eventType,
      serviceCode,
      paymentChannel,
      grossAmount,
      priceIncludesVat: payload.priceIncludesVat !== false,
      date: isoDate,
      gatewayFee: payload.gatewayFee,
      customerCreditAmount,
      platformFeeAmount: payload.platformFeeAmount,
      isEscrowRefund,
      originalEventId: originalEvent?.id || '',
      originalExternalId: originalEvent?.external_id || '',
      marketplace: payload.marketplace || (eventType === 'marketplace.order_settled' ? {
        enabled: true,
        grossOrderAmount: grossAmount,
        categoryCode: payload.seller?.categoryCode || '',
        sellerType: payload.seller?.type || 'individual',
      } : null),
      seller: payload.seller || null,
    }, policy);
  } catch (calcErr) {
    const err = new Error(calcErr instanceof Error ? calcErr.message : String(calcErr));
    err.status = 422;
    throw err;
  }

  if (treatment.businessNature === 'refund' && originalEvent) {
    if (originalEvent.business_nature === 'refund') {
      const err = new Error('Không thể liên kết hoàn tiền vào một giao dịch hoàn tiền khác.');
      err.status = 422;
      throw err;
    }
    const priorRefundRow = await db.prepare(
      "SELECT COALESCE(SUM(refund_amount), 0) AS total FROM tax_hub_events WHERE original_event_id = ? AND business_nature = 'refund'"
    ).get(originalEvent.id);
    const priorRefunded = Number(priorRefundRow?.total || 0);
    if (priorRefunded + treatment.refundAmount > Number(originalEvent.gross_amount || 0)) {
      const err = new Error('Tổng số tiền hoàn vượt quá giá trị giao dịch gốc.');
      err.status = 422;
      throw err;
    }
  }

  const paymentCode = String(payload.paymentCode || '').trim().toUpperCase();
  const gatewayTxId = String(payload.gatewayTxId || '').trim();
  const mp = treatment.marketplaceWithholding;
  const isBankChannel = treatment.channelType === 'bank';
  const initialReconcile = treatment.businessNature === 'intermediary_settlement'
    ? 'intermediary_settlement'
    : (isBankChannel ? 'unmatched' : (treatment.channelType === 'intermediary' ? 'intermediary_receivable' : 'internal'));
  const id = randomUUID();
  const ts = nowIso();
  const nextMetadata = {
    ...(payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {}),
    ...(originalEvent ? {
      originalEventId: originalEvent.id,
      originalExternalId: originalEvent.external_id,
      originalEinvoiceId: originalEvent.einvoice_id || '',
    } : {}),
  };

  await db.prepare(`INSERT INTO tax_hub_events (
    id, app_code, external_id, idempotency_key, event_type, occurred_at, service_code, payment_channel,
    payment_code, gateway_tx_id, currency, gross_amount, subtotal_amount, vat_rate, vat_amount,
    gateway_fee, net_proceeds, marketplace_category, marketplace_vat_withheld, marketplace_pit_withheld,
    seller_net_amount, buyer_json, seller_json, metadata_json, bank_tx_id, einvoice_id,
    reconcile_status, policy_version,
    business_nature, customer_credit_amount, escrow_liability_amount, refund_amount, platform_fee_amount,
    fee_invoice_status, fee_invoice_ref, invoice_timing, journal_lines_json, ledger_sync_status, ledger_entry_key, tax_excluded_reason,
    original_event_id, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 'pending', '', ?, ?, ?, ?)`)
    .run(
      id, appCode, externalId, idempotencyKey, eventType, occurredAt, treatment.serviceCode, paymentChannel,
      paymentCode, gatewayTxId, String(payload.currency || 'VND'),
      treatment.grossAmount, treatment.subtotalAmount, treatment.vatRate, treatment.vatAmount,
      treatment.intermediaryFee, treatment.netReceivable,
      mp?.applicable ? mp.categoryCode : '',
      Number(mp?.vatAmount || 0), Number(mp?.pitAmount || 0), treatment.sellerNetAmount,
      JSON.stringify(payload.buyer || {}), JSON.stringify(payload.seller || {}), JSON.stringify(nextMetadata),
      initialReconcile, policy.version,
      treatment.businessNature, treatment.customerCreditAmount, treatment.escrowLiabilityAmount,
      treatment.refundAmount, treatment.platformFeeAmount,
      treatment.feeInvoiceStatus, treatment.invoiceTiming, JSON.stringify(treatment.journalLines), treatment.taxExcludedReason,
      originalEvent?.id || null, ts, ts
    );

  // Instant match against already-synced bank transactions (khong khop giao dich tat toan trung gian voi don khach hang va khong doan neu co >1 ung vien)
  if (isBankChannel && treatment.businessNature !== 'intermediary_settlement' && treatment.businessNature !== 'internal_test') {
    let bankRow = null;
    let ambiguousBankRows = [];
    if (paymentCode) {
      const codeRows = await db.prepare(
        "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status IN ('unmatched', 'needs_manual_review') AND UPPER(payment_code) = ? ORDER BY transaction_date DESC"
      ).all(paymentCode);
      if (codeRows.length === 1) bankRow = codeRows[0];
      else if (codeRows.length > 1) ambiguousBankRows = codeRows;
    }
    if (!bankRow && !ambiguousBankRows.length && gatewayTxId) {
      const gwRows = await db.prepare(
        "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status IN ('unmatched', 'needs_manual_review') AND (provider_tx_id = ? OR reference_code = ?)"
      ).all(gatewayTxId, gatewayTxId);
      if (gwRows.length === 1) bankRow = gwRows[0];
      else if (gwRows.length > 1) ambiguousBankRows = gwRows;
    }
    if (ambiguousBankRows.length > 1) {
      for (const candidateRow of ambiguousBankRows) {
        await markBankTxNeedsManualReview(candidateRow, 'AMBIGUOUS_MATCH');
      }
    } else if (bankRow) {
      const status = Number(bankRow.amount) === treatment.grossAmount ? 'matched' : 'amount_mismatch';
      await db.prepare('UPDATE tax_hub_bank_transactions SET matched_event_id = ?, reconcile_status = ?, updated_at = ? WHERE id = ?')
        .run(id, status, ts, bankRow.id);
      await db.prepare('UPDATE tax_hub_events SET bank_tx_id = ?, reconcile_status = ?, updated_at = ? WHERE id = ?')
        .run(bankRow.id, status, ts, id);
    }
  }

  let eventRow = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(id);
  const shouldQueueInvoice = (Boolean(payload.requestEinvoice) && treatment.taxable && treatment.invoiceTotalAmount > 0)
    || (treatment.shouldCreateEinvoice && treatment.invoiceTotalAmount > 0);
  if (shouldQueueInvoice) {
    await createOrUpdateEInvoiceForEvent(eventRow, payload.buyer || null, policy, sepayCfg);
    eventRow = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(id);
  }
  return { event: serializeEventRow(eventRow), idempotent: false, treatment };
}

function buildOpenApiSpec(baseUrl) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Kiyo Tax & Commerce Open API',
      version: '1.0.0',
      description: 'Chuẩn API mở kết nối các website và ứng dụng bên ngoài với Trung tâm Thuế, Sổ Thu chi, Ngân hàng và Hóa đơn điện tử trên hệ thống ERP.',
    },
    servers: [{ url: `${baseUrl}/api/v1` }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Bearer kyk_live_... kèm header X-Kiyo-App-Id (tùy chọn)',
        },
      },
    },
    security: [{ ApiKeyAuth: [] }],
    paths: {
      '/tax-hub/rules': { get: { summary: 'Đọc bảng thuế suất và quy tắc hiệu lực theo ngày', parameters: [{ name: 'date', in: 'query', schema: { type: 'string' } }], responses: { '200': { description: 'OK' } } } },
      '/tax-hub/quote': { post: { summary: 'Tính trước thuế GTGT, phí cổng, thuế sàn NĐ 117, FCT', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/events': {
        get: { summary: 'Danh sách sự kiện thương mại', responses: { '200': { description: 'OK' } } },
        post: { summary: 'Đẩy 1 sự kiện thương mại (idempotent qua Idempotency-Key)', responses: { '201': { description: 'Created' } } },
      },
      '/tax-hub/events/batch': { post: { summary: 'Đẩy hàng loạt / backfill tối đa 500 sự kiện', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/invoices/request': { post: { summary: 'Yêu cầu lập hoặc cập nhật thông tin xuất HĐĐT', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/invoices/{externalId}': { get: { summary: 'Tra cứu trạng thái HĐĐT theo externalId hoặc referenceCode', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/invoices/{externalId}/pdf': { get: { summary: 'Lấy link PDF hóa đơn điện tử', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/invoices/{externalId}/xml': { get: { summary: 'Lấy link XML gốc hóa đơn điện tử', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/einvoices/unified': { get: { summary: 'Danh sách hóa đơn điện tử hợp nhất (Tax Hub + Hóa đơn nội bộ), khử trùng lặp và phân trang phía máy chủ', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reports/summary': { get: { summary: 'Báo cáo tổng hợp doanh thu, phí trung gian, thu hộ, GTGT, TNDN, NĐ 117 và đối soát', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reports/vat': { get: { summary: 'Bảng kê thuế GTGT đầu ra, đầu vào khấu trừ và cảnh báo', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reports/marketplace-withholding': { get: { summary: 'Bảng kê khấu trừ thuế sàn TMĐT theo NĐ 117/2025', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/intermediary/receivables': { get: { summary: 'Sổ công nợ phải thu trung gian thanh toán (TK 1388) và theo dõi hóa đơn phí đầu vào', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/intermediary/settle': { post: { summary: 'Phân bổ tất toán trung gian (1 phần hoặc nhiều giao dịch) trên TK 1388', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/intermediary/import-csv': { post: { summary: 'Nhập CSV đối soát trung gian thanh toán (hỗ trợ dryRun xem trước trước khi áp dụng)', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/intermediary/record-fee-invoice': { post: { summary: 'Ghi nhận hóa đơn GTGT đầu vào phí dịch vụ trung gian vào chứng từ mua hàng', responses: { '201': { description: 'Created' } } } },
      '/tax-hub/events/{id}/nature': { patch: { summary: 'Phân loại lại bản chất nghiệp vụ an toàn (có dryRun, audit log, không xóa chứng từ)', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/bank-transactions/{id}/match': { post: { summary: 'Xác nhận đối soát thủ công giao dịch ngân hàng cần kiểm tra (needs_manual_review)', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/ledger/sync': { post: { summary: 'Đồng bộ bút toán Nợ-Có cân bằng từ Trung tâm thuế vào Sổ Cái ERP (có bảo vệ khóa kỳ và dryRun)', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/migration/reclassify-legacy': { post: { summary: 'Rà soát và chuẩn hóa an toàn toàn bộ giao dịch, hóa đơn nháp đã đồng bộ (dryRun / apply)', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reconciliation': { get: { summary: 'Đối soát 3 chiều Ngân hàng - Sự kiện - Hóa đơn điện tử', responses: { '200': { description: 'OK' } } } },
      '/integrations/sepay/webhook': { post: { summary: 'Webhook nhận giao dịch ngân hàng từ SePay (HMAC-SHA256 / Apikey)', security: [], responses: { '200': { description: 'OK' } } } },
      '/integrations/pay2s/webhook': { post: { summary: 'Webhook nhận giao dịch ngân hàng từ Pay2S (Bearer / HMAC-SHA256)', security: [], responses: { '200': { description: 'OK' } } } },
    },
  };
}

async function loadCitLedger() {
  const rows = await db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all();
  return rows.map(row => ({ ...safeJsonParse(row.payload_json, {}), key: row.record_key }));
}

async function resolvePreviousYearRevenue(taxYear, ledger, policy) {
  // Doanh thu nam truoc tinh thue suat TNDN (15%/17%/20%) luon la doanh thu toan phap nhan, khong loc theo tung ung dung.
  const configured = policy?.companyTaxProfile?.previousYearRevenue;
  if (configured !== undefined && configured !== null && configured !== '' && Number.isFinite(Number(configured)) && Number(configured) >= 0) {
    return { amount: Math.round(Number(configured)), source: 'configured' };
  }

  const prevYear = Number(taxYear) - 1;
  if (!Number.isInteger(prevYear) || prevYear < 2000 || prevYear > 2200) {
    return { amount: null, source: 'unknown' };
  }
  const prevFrom = `${prevYear}-01-01`;
  const prevTo = `${prevYear}-12-31`;

  const evWhere = ['SUBSTR(occurred_at, 1, 10) >= ?', 'SUBSTR(occurred_at, 1, 10) <= ?'];
  const evParams = [prevFrom, prevTo];
  const prevEvents = await db.prepare(
    `SELECT business_nature, event_type, service_code, payment_channel, subtotal_amount, vat_amount FROM tax_hub_events WHERE ${evWhere.join(' AND ')}`
  ).all(...evParams);

  let taxHubPriorRevenue = 0;
  let hasTaxHubData = false;
  for (const ev of prevEvents) {
    const nature = ev.business_nature || inferBusinessNature(ev);
    if (['internal_test', 'intermediary_settlement', 'promotion_bonus', 'compensation', 'escrow_collection'].includes(nature)) continue;
    const sub = Number(ev.subtotal_amount || 0);
    // Dùng doanh thu đã thực hiện, kể cả khi GTGT đã kê khai từ kỳ thu trước.
    if (nature === 'service_prepayment' || nature === 'admin_real_payment') continue;
    const sign = nature === 'refund' ? -1 : 1;
    taxHubPriorRevenue += sign * sub;
    hasTaxHubData = true;
  }

  // Doanh thu sổ cái đã bao gồm giao dịch đồng bộ. Không cộng lại cùng nguồn từ Tax Hub.
  const prior = citLedgerTotals(ledger, prevFrom, prevTo);
  if (prior.hasRevenueAccount) return { amount: Math.max(0, prior.accountingBreakdown.totalAccountingIncome), source: 'computed_ledger' };
  if (hasTaxHubData) return { amount: Math.max(0, Math.round(taxHubPriorRevenue)), source: 'computed_tax_hub' };
  return { amount: null, source: 'unknown' };
}

export async function computeSummaryReport({ from = '', to = '', appCode = '' }, policy, { traceOutputVat = false } = {}) {
  const where = [];
  const params = [];
  if (from) { where.push('SUBSTR(occurred_at, 1, 10) >= ?'); params.push(from); }
  if (to) { where.push('SUBSTR(occurred_at, 1, 10) <= ?'); params.push(to); }
  if (appCode) { where.push('LOWER(app_code) = LOWER(?)'); params.push(appCode); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const events = await db.prepare(`SELECT * FROM tax_hub_events ${whereSql} ORDER BY occurred_at DESC`).all(...params);

  const bankWhere = [];
  const bankParams = [];
  if (from) { bankWhere.push('SUBSTR(transaction_date, 1, 10) >= ?'); bankParams.push(from); }
  if (to) { bankWhere.push('SUBSTR(transaction_date, 1, 10) <= ?'); bankParams.push(to); }
  if (appCode) {
    bankWhere.push('(LOWER(probable_app) = LOWER(?) OR matched_event_id IN (SELECT id FROM tax_hub_events WHERE LOWER(app_code) = LOWER(?)))');
    bankParams.push(appCode, appCode);
  }
  const bankWhereSql = bankWhere.length ? `WHERE ${bankWhere.join(' AND ')}` : '';
  const bankRows = await db.prepare(`SELECT * FROM tax_hub_bank_transactions ${bankWhereSql}`).all(...bankParams);

  const invWhere = [];
  const invParams = [];
  if (from) { invWhere.push('SUBSTR(issued_date, 1, 10) >= ?'); invParams.push(from); }
  if (to) { invWhere.push('SUBSTR(issued_date, 1, 10) <= ?'); invParams.push(to); }
  if (appCode) { invWhere.push('LOWER(app_code) = LOWER(?)'); invParams.push(appCode); }
  const invWhereSql = invWhere.length ? `WHERE ${invWhere.join(' AND ')}` : '';
  const einvoices = await db.prepare(`SELECT * FROM tax_hub_einvoices ${invWhereSql}`).all(...invParams);

  let grossRevenue = 0;
  let taxableRevenue = 0;
  let deferredRevenue = 0;
  let realizedRevenue = 0;
  let outputVat = 0;
  let gatewayFees = 0;
  let deductibleGatewayFees = 0;
  let missingInvoiceGatewayFees = 0;
  let netReceivableTotal = 0;
  let customerCreditTotal = 0;
  let refundTotal = 0;
  let marketplaceVatWithheld = 0;
  let marketplacePitWithheld = 0;
  let passthroughAmount = 0;
  let excludedNonTaxableCount = 0;
  let excludedNonTaxableAmount = 0;
  const byApp = new Map();
  const byChannel = new Map();
  const byVatRate = new Map();
  const byBusinessNature = new Map();
  // Keep the exact signed contributions only for the reconciliation request.
  const vatSources = traceOutputVat ? new Map() : null;
  function addEventVat(event, amount) {
    outputVat += amount;
    if (vatSources) vatSources.get('event:' + event.id).registerVat += amount;
  }

  for (const ev of events) {
    const nature = ev.business_nature || inferBusinessNature(ev);
    if (vatSources) vatSources.set('event:' + ev.id, {
      reference: ev.payment_code || ev.external_id || ev.id, appCode: ev.app_code,
      date: ev.occurred_at.slice(0, 10), source: BUSINESS_NATURE_MAP.get(nature)?.label || nature, registerVat: 0,
    });
    const gross = Number(ev.gross_amount || 0);
    const sub = Number(ev.subtotal_amount || 0);
    const vat = Number(ev.vat_amount || 0);
    const fee = Number(ev.gateway_fee || 0);
    const netRec = Number(ev.net_proceeds || 0);
    const custCredit = Number(ev.customer_credit_amount || 0);
    const escrowAmt = Number(ev.escrow_liability_amount || (nature === 'escrow_collection' ? gross : 0));
    const platformFee = Number(ev.platform_fee_amount || 0);
    const mpVat = Number(ev.marketplace_vat_withheld || 0);
    const mpPit = Number(ev.marketplace_pit_withheld || 0);

    const nEntry = byBusinessNature.get(nature) || {
      businessNature: nature,
      label: BUSINESS_NATURE_MAP.get(nature)?.label || nature,
      count: 0,
      grossAmount: 0,
      subtotalAmount: 0,
      vatAmount: 0,
      gatewayFee: 0,
      netReceivable: 0,
      customerCreditAmount: 0,
      escrowLiabilityAmount: 0,
    };
    nEntry.count += 1;
    nEntry.grossAmount += gross;
    nEntry.subtotalAmount += sub;
    nEntry.vatAmount += vat;
    nEntry.gatewayFee += fee;
    nEntry.netReceivable += netRec;
    nEntry.customerCreditAmount += custCredit;
    nEntry.escrowLiabilityAmount += escrowAmt;
    byBusinessNature.set(nature, nEntry);

    if (nature === 'internal_test' || nature === 'intermediary_settlement') {
      excludedNonTaxableCount += 1;
      excludedNonTaxableAmount += gross;
      continue;
    }

    if (nature === 'promotion_bonus' || nature === 'compensation') {
      excludedNonTaxableCount += 1;
      excludedNonTaxableAmount += custCredit || gross;
      customerCreditTotal += custCredit;
      continue;
    }

    const appEntry = byApp.get(ev.app_code) || { appCode: ev.app_code, count: 0, grossAmount: 0, subtotalAmount: 0, vatAmount: 0, gatewayFee: 0, passthroughAmount: 0, marketplaceTax: 0 };
    if (nature === 'service_consumption') {
      // Ket chuyen doanh thu thuc hien (3387 -> 5113). Khong cong trung doanh thu tinh GTGT neu da khai khi thu tien.
      realizedRevenue += sub;
      if (vat > 0 || (ev.invoice_timing === 'on_completion' && !ev.tax_excluded_reason)) {
        taxableRevenue += sub;
        addEventVat(ev, vat);
        appEntry.count += 1;
        appEntry.subtotalAmount += sub;
        appEntry.vatAmount += vat;
        byApp.set(ev.app_code, appEntry);
        const rateKey = Number(ev.vat_rate || 0);
        const rEntry = byVatRate.get(rateKey) || { rate: rateKey, base: 0, vat: 0, count: 0 };
        rEntry.base += sub;
        rEntry.vat += vat;
        rEntry.count += 1;
        byVatRate.set(rateKey, rEntry);
      }
      continue;
    }

    const sign = nature === 'refund' ? -1 : 1;
    if (nature === 'refund') {
      refundTotal += gross;
    }

    if (nature === 'escrow_collection') {
      passthroughAmount += escrowAmt;
      netReceivableTotal += netRec;
    } else if (nature === 'marketplace_settlement') {
      const feeGross = platformFee > 0 ? platformFee : (sub + vat);
      grossRevenue += feeGross;
      taxableRevenue += sub;
      realizedRevenue += sub;
      addEventVat(ev, vat);
      marketplaceVatWithheld += mpVat;
      marketplacePitWithheld += mpPit;
    } else {
      grossRevenue += sign * gross;
      taxableRevenue += sign * sub;
      if (nature === 'service_prepayment' || nature === 'admin_real_payment') {
        deferredRevenue += ev.invoice_timing === 'on_completion' && sub === 0 ? gross : sub;
      } else if (nature === 'refund') {
        realizedRevenue -= sub;
      } else {
        realizedRevenue += sign * sub;
      }
      addEventVat(ev, sign * vat);
      netReceivableTotal += sign * netRec;
      customerCreditTotal += sign * custCredit;
    }

    if (fee > 0) {
      gatewayFees += sign * fee;
      if (ev.fee_invoice_status === 'invoice_recorded') deductibleGatewayFees += sign * fee;
      else missingInvoiceGatewayFees += sign * fee;
    }

    appEntry.count += 1;
    if (nature === 'escrow_collection') {
      appEntry.passthroughAmount += escrowAmt;
    } else if (nature === 'marketplace_settlement') {
      appEntry.grossAmount += (platformFee > 0 ? platformFee : (sub + vat));
      appEntry.subtotalAmount += sub;
      appEntry.vatAmount += vat;
      appEntry.marketplaceTax += mpVat + mpPit;
    } else {
      appEntry.grossAmount += sign * gross;
      appEntry.subtotalAmount += sign * sub;
      appEntry.vatAmount += sign * vat;
    }
    appEntry.gatewayFee += sign * fee;
    byApp.set(ev.app_code, appEntry);

    const chEntry = byChannel.get(ev.payment_channel) || { channel: ev.payment_channel, count: 0, grossAmount: 0, gatewayFee: 0, netReceivable: 0 };
    chEntry.count += 1;
    chEntry.grossAmount += sign * gross;
    chEntry.gatewayFee += sign * fee;
    chEntry.netReceivable += sign * netRec;
    byChannel.set(ev.payment_channel, chEntry);

    if (nature !== 'escrow_collection' && (sub !== 0 || vat !== 0)) {
      const rateKey = Number(ev.vat_rate || 0);
      const rEntry = byVatRate.get(rateKey) || { rate: rateKey, base: 0, vat: 0, count: 0 };
      rEntry.base += sign * sub;
      rEntry.vat += sign * vat;
      rEntry.count += 1;
      byVatRate.set(rateKey, rEntry);
    }
  }

  const countedEventIds = new Set(events.map((e) => e.id).filter(Boolean));
  const replacedParentIds = replacedInvoiceIds(einvoices);
  for (const inv of einvoices) {
    if (!['issued', 'adjusted'].includes(String(inv.status || ''))) continue;
    if (replacedParentIds.has(String(inv.id || ''))) continue;
    if (inv.event_id && countedEventIds.has(inv.event_id)) continue;
    const sub = Number(inv.subtotal_amount || 0);
    const vat = Number(inv.vat_amount || 0);
    const tot = Number(inv.total_amount || (sub + vat));
    if (sub === 0 && vat === 0) continue;

    grossRevenue += tot;
    taxableRevenue += sub;
    realizedRevenue += sub;
    outputVat += vat;
    if (vatSources) vatSources.set('invoice:' + inv.id, {
      reference: inv.reference_code || inv.id, appCode: inv.app_code,
      date: inv.issued_date.slice(0, 10), source: 'Hóa đơn', registerVat: vat,
    });

    const rateKey = Number(inv.vat_rate || 0);
    const rEntry = byVatRate.get(rateKey) || { rate: rateKey, base: 0, vat: 0, count: 0 };
    rEntry.base += sub;
    rEntry.vat += vat;
    rEntry.count += 1;
    byVatRate.set(rateKey, rEntry);

    const appKey = String(inv.app_code || 'sepay');
    const appEntry = byApp.get(appKey) || { appCode: appKey, count: 0, grossAmount: 0, subtotalAmount: 0, vatAmount: 0, gatewayFee: 0, passthroughAmount: 0, marketplaceTax: 0 };
    appEntry.count += 1;
    appEntry.grossAmount += tot;
    appEntry.subtotalAmount += sub;
    appEntry.vatAmount += vat;
    byApp.set(appKey, appEntry);
  }

  let bankInTotal = 0;
  let bankOutTotal = 0;
  let bankInCount = 0;
  let bankOutCount = 0;
  let bankMatchedCount = 0;
  let bankUnmatchedCount = 0;
  let bankManualReviewCount = 0;
  let fctAlertCount = 0;
  let nonCashAlertCount = 0;

  let intermediarySettlementIn = 0;
  for (const tx of bankRows) {
    const amt = Number(tx.amount || 0);
    const flags = safeJsonParse(tx.flags_json, []);
    if (tx.transfer_type === 'in') {
      bankInTotal += amt;
      bankInCount += 1;
      if (tx.reconcile_status === 'intermediary_settlement') {
        intermediarySettlementIn += amt;
      } else if (tx.matched_event_id) {
        bankMatchedCount += 1;
      } else if (tx.reconcile_status === 'needs_manual_review') {
        bankManualReviewCount += 1;
      } else if (tx.reconcile_status !== 'ignored') {
        bankUnmatchedCount += 1;
      }
    } else {
      bankOutTotal += amt;
      bankOutCount += 1;
      if (flags.includes('FCT_REQUIRED')) fctAlertCount += 1;
      if (flags.includes('NON_CASH_PROOF_REQUIRED')) nonCashAlertCount += 1;
    }
  }

  // Doc hoa don dau vao thuc te tu finance_documents (loai bo don mua hang noi bo khong co hoa don/MST/VAT khoi chi tieu [23] 01/GTGT).
  const purchaseWhere = [
    "document_type IN ('purchase', 'bill')",
    "status <> 'Đã hủy'",
    "(LOWER(COALESCE(subtype, '')) LIKE '%hóa đơn%' OR LOWER(COALESCE(subtype, '')) LIKE '%hoa don%' OR COALESCE(vat_amount, 0) > 0 OR TRIM(COALESCE(tax_code, '')) <> '' OR document_type = 'bill')",
  ];
  const purchaseParams = [];
  if (from) { purchaseWhere.push('SUBSTR(document_date, 1, 10) >= ?'); purchaseParams.push(from); }
  if (to) { purchaseWhere.push('SUBSTR(document_date, 1, 10) <= ?'); purchaseParams.push(to); }
  const purchaseDocs = await db.prepare(
    `SELECT id, company_id, bank_tx_id, code, subtype, partner_name, description, amount, paid_amount, document_date, due_date, status, tax_code, vat_rate, vat_amount FROM finance_documents WHERE ${purchaseWhere.join(' AND ')}`
  ).all(...purchaseParams);

  const cashOutRows = await db.prepare(
    "SELECT id, company_id, code, source, amount, transaction_date, counterparty, reference, source_document, note, status FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status = 'Đã hoàn thành'"
  ).all();
  const bankOutRows = await db.prepare(
    "SELECT id, company_id, reference_code, amount, transaction_date, content FROM tax_hub_bank_transactions WHERE transfer_type = 'out' AND reconcile_status <> 'ignored' AND COALESCE(matched_event_id, '') = ''"
  ).all();

  const enrichedPurchaseDocs = purchaseDocs.map((doc) => {
    const codeLower = String(doc.code || '').trim().toLowerCase();
    const matchedCashTxs = codeLower
      ? cashOutRows.filter((tx) => {
          const srcDoc = String(tx.source_document || '').trim().toLowerCase();
          return (srcDoc === codeLower || srcDoc === doc.id) && (tx.company_id || '') === (doc.company_id || '')
            && Number(tx.amount) === Number(doc.amount);
        })
      : [];
    const bankPayments = matchedCashTxs.filter(tx => tx.source === 'bank');
    const bankCashTx = bankPayments.length === 1 ? bankPayments[0] : null;
    const pettyCashTx = matchedCashTxs.find(tx => tx.source === 'petty');
    const matchedBankOut = bankOutRows.find(b => b.id === doc.bank_tx_id && Number(b.amount) === Number(doc.amount)
      && (b.company_id || '') === (doc.company_id || ''));

    let paymentMethod = 'unknown';
    let hasNonCashProof = false;
    let nonCashProofRef = '';
    if (bankCashTx) {
      paymentMethod = 'bank_transfer';
      hasNonCashProof = true;
      nonCashProofRef = bankCashTx.code || bankCashTx.id;
    } else if (matchedBankOut) {
      paymentMethod = 'bank_transfer';
      hasNonCashProof = true;
      nonCashProofRef = matchedBankOut.reference_code || matchedBankOut.id;
    } else if (pettyCashTx) {
      paymentMethod = 'cash';
      hasNonCashProof = false;
    } else {
      const desc = String(doc.description || '').toLowerCase();
      if (desc.includes('nộp tiền mặt vào tài khoản') || desc.includes('nop tien mat vao tai khoan')) {
        paymentMethod = 'cash_deposit_to_bank';
      } else if (desc.includes('tiền mặt') || desc.includes('tien mat')) {
        paymentMethod = 'cash';
      }
    }

    return {
      ...doc,
      paymentMethod,
      hasNonCashProof,
      nonCashProofRef,
    };
  });

  // Hop nhat hoa don dien tu dau vao tu bang finance_input_einvoices (nhap XML TT78 / Excel Cong TCT) vao bang ke khau tru GTGT 01/GTGT
  try {
    const inputEinvRows = await db.prepare("SELECT * FROM finance_input_einvoices WHERE status <> 'cancelled'").all();
    const existingInvKeys = new Set(
      enrichedPurchaseDocs.map((d) => `${d.company_id || ''}|${String(d.tax_code || '').trim()}|${String(d.code || '').trim()}`.toLowerCase()),
    );
    for (const inv of inputEinvRows) {
      const k = `${inv.company_id || ''}|${String(inv.seller_tax_code || '').trim()}|${String(inv.invoice_number || '').trim()}`.toLowerCase();
      const seriesKey = `${inv.company_id || ''}|${inv.seller_tax_code || ''}|${inv.invoice_series}-${inv.invoice_number}`.toLowerCase();
      if (inv.invoice_number && (existingInvKeys.has(k) || existingInvKeys.has(seriesKey))) continue;
      if ((from && inv.invoice_date < from) || (to && inv.invoice_date > to)) continue;
      const pmLower = String(inv.payment_method || '').toLowerCase();
      const hasBankProof = Boolean(inv.bank_tx_id) && !/^(tm|tiền mặt)$/.test(pmLower.trim());
      const pm = hasBankProof || /ck|chuyển khoản|ngân hàng|unc/.test(pmLower)
        ? 'bank_transfer'
        : (/^tm$|^tiền mặt$/.test(pmLower.trim()) ? 'cash' : (hasBankProof ? 'bank_transfer' : 'unknown'));
      enrichedPurchaseDocs.push({
        id: `input_einv:${inv.id}`,
        companyId: inv.company_id || '',
        code: inv.invoice_number || '',
        taxCode: inv.seller_tax_code || '',
        amount: Math.round(Number(inv.total_amount || 0)),
        documentNumber: `${inv.invoice_series ? `${inv.invoice_series}-` : ''}${inv.invoice_number || inv.id.slice(0, 8)}`,
        invoiceNumber: inv.invoice_number || '',
        invoiceSeries: inv.invoice_series || '',
        documentDate: String(inv.invoice_date || '').slice(0, 10),
        partnerName: inv.seller_name || '',
        partnerTaxCode: inv.seller_tax_code || '',
        subtotalAmount: Math.round(Number(inv.subtotal_amount || 0)),
        vatAmount: Math.round(Number(inv.vat_amount || 0)),
        totalAmount: Math.round(Number(inv.total_amount || 0)),
        finalAmount: Math.round(Number(inv.total_amount || 0)),
        vatRate: Number(inv.vat_rate) === MIXED_INPUT_VAT ? null : Number(inv.vat_rate),
        vatGroups: safeJsonParse(inv.vat_groups_json, []),
        status: inv.status === 'posted' ? 'Đã ghi sổ' : 'Đã duyệt',
        paymentMethod: pm,
        hasNonCashProof: hasBankProof,
        nonCashProofRef: hasBankProof ? inv.bank_tx_id : '',
        source: 'input_einvoice',
      });
    }
  } catch (error) {
    throw new Error('Không đọc được hóa đơn đầu vào để tính thuế GTGT.', { cause: error });
  }

  // Tinh ty le phan bo doanh thu chiu thue / khong chiu thue (Luat GTGT 48/2024 Dieu 14 Khoan 1)
  let taxableSalesForRatio = 0;
  let exemptSalesForRatio = 0;
  for (const rEntry of byVatRate.values()) {
    if (Number(rEntry.rate) === -2) exemptSalesForRatio += Math.max(0, Number(rEntry.base || 0));
    else if (Number(rEntry.rate) >= 0) taxableSalesForRatio += Math.max(0, Number(rEntry.base || 0));
  }
  const totalSalesForRatio = taxableSalesForRatio + exemptSalesForRatio;
  const taxableAllocationRatio = totalSalesForRatio > 0 && exemptSalesForRatio > 0
    ? Number((taxableSalesForRatio / totalSalesForRatio).toFixed(4))
    : 1;

  const priorPeriodCarriedVat = Math.max(0, Math.round(Number(policy?.vat?.priorPeriodCarriedVat || 0)));
  const inputVatAnalysis = evaluateInputVatBatch(enrichedPurchaseDocs, {
    periodFrom: from,
    periodTo: to,
    asOfDate: to || todayVietnamIso(),
    appCode,
    vatMethod: policy?.companyTaxProfile?.vatMethod || 'deduction',
    taxableAllocationRatio,
    priorPeriodCarriedVat,
  }, policy);

  const estimatedInputVat = inputVatAnalysis.estimatedInputVat;
  const eligibleDeductibleInputVat = inputVatAnalysis.eligibleDeductibleInputVat;
  const ineligibleInputVat = inputVatAnalysis.ineligibleInputVat;
  const pendingProofInputVat = inputVatAnalysis.pendingProofInputVat;
  const declaredInputVat = inputVatAnalysis.declaredInputVat;
  const deductibleInputVat = eligibleDeductibleInputVat;
  const deductiblePurchaseBase = inputVatAnalysis.eligiblePurchaseBase;
  const recordedFeeInvoiceBase = inputVatAnalysis.recordedFeeInvoiceBase;

  const invoiceCounts = { total: einvoices.length, draft: 0, processing: 0, issued: 0, adjusted: 0, replaced: 0, failed: 0, voidedDraft: 0 };
  for (const inv of einvoices) {
    if (inv.status === 'issued') invoiceCounts.issued += 1;
    else if (inv.status === 'replaced') invoiceCounts.replaced += 1;
    else if (inv.status === 'adjusted') invoiceCounts.adjusted += 1;
    else if (inv.status === 'failed') invoiceCounts.failed += 1;
    else if (inv.status === 'voided_draft') invoiceCounts.voidedDraft += 1;
    else if (inv.status === 'processing' || inv.status === 'queued') invoiceCounts.processing += 1;
    else invoiceCounts.draft += 1;
  }

  const syncedLedgerRow = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_events WHERE ledger_sync_status = 'synced'").get();
  const pendingLedgerRow = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_events WHERE ledger_sync_status <> 'synced' AND journal_lines_json <> '[]'").get();

  const totalInputCredit = priorPeriodCarriedVat + deductibleInputVat;
  const payableVat = Math.max(0, outputVat - totalInputCredit);
  const carriedVat = Math.max(0, totalInputCredit - outputVat);
  const taxYear = Number((to || from || todayVietnamIso()).slice(0, 4));
  const glEntries = await loadCitLedger();
  const prevRevInfo = await resolvePreviousYearRevenue(taxYear, glEntries, policy);
  const citProjection = calculateGlBackedCit({
    taxYear,
    periodFrom: from,
    periodTo: to,
    appCode,
    ledgerEntries: glEntries,
    fallbackTaxableRevenue: taxableRevenue,
    fallbackRealizedRevenue: realizedRevenue,
    fallbackPurchaseBase: deductiblePurchaseBase,
    previousYearRevenue: prevRevInfo.amount,
    previousYearRevenueSource: prevRevInfo.source,
    taxAdjustments: policy?.cit?.taxAdjustments || {},
  }, policy);

  return {
    period: { from: from || null, to: to || null },
    policyVersion: policy.version,
    ...(vatSources ? { vatSources } : {}),
    totals: {
      eventCount: events.length,
      grossRevenue,
      taxableRevenue,
      deferredRevenue,
      realizedRevenue,
      outputVat,
      estimatedInputVat,
      eligibleDeductibleInputVat,
      ineligibleInputVat,
      pendingProofInputVat,
      declaredInputVat,
      priorPeriodCarriedVat,
      deductibleInputVat,
      payableVat,
      carriedVat,
      deductiblePurchaseBase,
      totalPurchaseBase: inputVatAnalysis.totalPurchaseBase,
      recordedFeeInvoiceBase,
      gatewayFees,
      deductibleGatewayFees,
      missingInvoiceGatewayFees,
      netReceivableTotal,
      customerCreditTotal,
      refundTotal,
      passthroughAmount,
      excludedNonTaxableCount,
      excludedNonTaxableAmount,
      marketplaceVatWithheld,
      marketplacePitWithheld,
      marketplaceTotalWithheld: marketplaceVatWithheld + marketplacePitWithheld,
      bankInTotal,
      bankInCount,
      bankOutTotal,
      bankOutCount,
      bankMatchedCount,
      bankUnmatchedCount,
      bankManualReviewCount,
      intermediarySettlementIn,
      fctAlertCount,
      nonCashAlertCount,
      syncedLedgerCount: Number(syncedLedgerRow?.c || 0),
      pendingLedgerCount: Number(pendingLedgerRow?.c || 0),
    },
    inputVatAnalysis,
    invoices: invoiceCounts,
    citProjection,
    outputByRate: [...byVatRate.values()].sort((a, b) => a.rate - b.rate),
    byBusinessNature: [...byBusinessNature.values()],
    byApp: [...byApp.values()],
    byChannel: [...byChannel.values()],
  };
}

export async function computeIntermediaryReceivables(policy, { appCode = '' } = {}) {
  const intermediaryChannels = (policy.paymentChannels || []).filter((c) => c.channelType === 'intermediary');
  const channelCodes = new Set(intermediaryChannels.map((c) => String(c.code || '').toLowerCase()));
  if (!channelCodes.size) channelCodes.add('thesieure');

  const events = appCode
    ? await db.prepare('SELECT * FROM tax_hub_events WHERE LOWER(app_code) = LOWER(?) ORDER BY occurred_at DESC').all(appCode)
    : await db.prepare('SELECT * FROM tax_hub_events ORDER BY occurred_at DESC').all();
  const bankSettlements = appCode
    ? await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND reconcile_status = 'intermediary_settlement' AND LOWER(probable_app) = LOWER(?) ORDER BY transaction_date DESC").all(appCode)
    : await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND reconcile_status = 'intermediary_settlement' ORDER BY transaction_date DESC").all();
  const stmtRows = appCode
    ? await db.prepare('SELECT s.* FROM tax_hub_intermediary_statements s LEFT JOIN tax_hub_events e ON e.id = s.matched_event_id WHERE LOWER(e.app_code) = LOWER(?)').all(appCode)
    : await db.prepare('SELECT * FROM tax_hub_intermediary_statements').all();
  const allocationRows = await db.prepare('SELECT * FROM tax_hub_intermediary_settlement_allocations ORDER BY created_at ASC').all();

  const allocatedByEvent = new Map();
  const allocatedByBankTx = new Map();
  const allocatedBySettlementEvent = new Map();
  for (const alloc of allocationRows) {
    const amt = Number(alloc.allocated_amount || 0);
    if (alloc.receivable_event_id) {
      allocatedByEvent.set(alloc.receivable_event_id, (allocatedByEvent.get(alloc.receivable_event_id) || 0) + amt);
    }
    if (alloc.settlement_bank_tx_id) {
      allocatedByBankTx.set(alloc.settlement_bank_tx_id, (allocatedByBankTx.get(alloc.settlement_bank_tx_id) || 0) + amt);
    }
    if (alloc.settlement_event_id) {
      allocatedBySettlementEvent.set(alloc.settlement_event_id, (allocatedBySettlementEvent.get(alloc.settlement_event_id) || 0) + amt);
    }
  }

  const map = new Map();
  const ensure = (code) => {
    const key = String(code || 'thesieure').toLowerCase();
    if (!map.has(key)) {
      const cfg = intermediaryChannels.find((c) => c.code === key);
      map.set(key, {
        provider: key,
        providerName: cfg?.name || key,
        ledgerAccount: cfg?.ledgerAccount || '1388',
        eventCount: 0,
        grossCollected: 0,
        intermediaryFee: 0,
        netReceivable: 0,
        customerCreditTotal: 0,
        settledToBank: 0,
        allocatedAmount: 0,
        unallocatedSettlementAmount: 0,
        remainingReceivable: 0,
        openReceivableEventCount: 0,
        partiallySettledEventCount: 0,
        fullySettledEventCount: 0,
        missingFeeInvoiceTotal: 0,
        recordedFeeInvoiceTotal: 0,
        statementRowCount: 0,
        matchedStatementCount: 0,
      });
    }
    return map.get(key);
  };
  for (const code of channelCodes) ensure(code);

  const linkedSettlementBankTxIds = new Set();
  const receivableEvents = [];
  const settlements = [];

  for (const ev of events) {
    const ch = String(ev.payment_channel || '').toLowerCase();
    const nature = ev.business_nature || inferBusinessNature(ev);
    const meta = safeJsonParse(ev.metadata_json, {});
    if (nature === 'intermediary_settlement') {
      const target = String(meta.provider || ch || 'thesieure').toLowerCase();
      const settleAmt = Number(ev.gross_amount || 0);
      const linkedBankId = ev.bank_tx_id || meta.bankTxId || '';
      if (linkedBankId) linkedSettlementBankTxIds.add(linkedBankId);
      const allocAmt = allocatedBySettlementEvent.get(ev.id) || (linkedBankId ? (allocatedByBankTx.get(linkedBankId) || 0) : 0);
      const item = ensure(target);
      item.settledToBank += settleAmt;
      settlements.push({
        id: ev.id,
        sourceType: 'event',
        provider: target,
        transactionDate: ev.occurred_at,
        amount: settleAmt,
        allocatedAmount: allocAmt,
        unallocatedAmount: Math.max(0, settleAmt - allocAmt),
        referenceCode: ev.external_id,
        content: meta.note || ev.external_id,
      });
      continue;
    }
    const isIntermediaryReceivable = channelCodes.has(ch)
      || ['intermediary_receivable', 'intermediary_partially_settled', 'intermediary_settled'].includes(ev.reconcile_status);
    if (!isIntermediaryReceivable) continue;
    if (nature === 'internal_test') continue;

    const item = ensure(ch);
    const netRec = Number(ev.net_proceeds || 0);
    const allocAmt = Math.min(netRec, allocatedByEvent.get(ev.id) || 0);
    const remAmt = Math.max(0, netRec - allocAmt);
    const settlementStatus = allocAmt <= 0 ? 'open' : (allocAmt >= netRec ? 'settled' : 'partially_settled');

    item.eventCount += 1;
    item.grossCollected += Number(ev.gross_amount || 0);
    item.intermediaryFee += Number(ev.gateway_fee || 0);
    item.netReceivable += netRec;
    item.customerCreditTotal += Number(ev.customer_credit_amount || 0);
    item.allocatedAmount += allocAmt;
    if (settlementStatus === 'settled') item.fullySettledEventCount += 1;
    else if (settlementStatus === 'partially_settled') item.partiallySettledEventCount += 1;
    else item.openReceivableEventCount += 1;

    if (Number(ev.gateway_fee || 0) > 0) {
      if (ev.fee_invoice_status === 'invoice_recorded') item.recordedFeeInvoiceTotal += Number(ev.gateway_fee || 0);
      else item.missingFeeInvoiceTotal += Number(ev.gateway_fee || 0);
    }

    receivableEvents.push({
      id: ev.id,
      externalId: ev.external_id,
      provider: ch,
      occurredAt: ev.occurred_at,
      grossAmount: Number(ev.gross_amount || 0),
      gatewayFee: Number(ev.gateway_fee || 0),
      netReceivable: netRec,
      allocatedAmount: allocAmt,
      remainingAmount: remAmt,
      settlementStatus,
      reconcileStatus: ev.reconcile_status,
    });
  }

  for (const tx of bankSettlements) {
    if (linkedSettlementBankTxIds.has(tx.id)) continue;
    const classified = classifyBankTransaction({
      content: tx.content,
      paymentCode: tx.payment_code,
      transferType: tx.transfer_type,
      amount: tx.amount,
      transactionDate: tx.transaction_date,
    }, policy);
    const provider = classified.settlementChannel || 'thesieure';
    const settleAmt = Number(tx.amount || 0);
    const allocAmt = allocatedByBankTx.get(tx.id) || 0;
    ensure(provider).settledToBank += settleAmt;
    settlements.push({
      id: tx.id,
      sourceType: 'bank_transaction',
      provider,
      transactionDate: tx.transaction_date,
      amount: settleAmt,
      allocatedAmount: allocAmt,
      unallocatedAmount: Math.max(0, settleAmt - allocAmt),
      referenceCode: tx.reference_code || tx.provider_tx_id,
      content: tx.content || '',
    });
  }

  for (const st of stmtRows) {
    const item = ensure(st.provider);
    if (['1', '2'].includes(String(st.status_code)) && Number(st.actual_amount || 0) > 0) {
      item.statementRowCount += 1;
      if (st.matched_event_id) item.matchedStatementCount += 1;
    }
  }

  const providers = [...map.values()].map((item) => ({
    ...item,
    unallocatedSettlementAmount: Math.max(0, item.settledToBank - item.allocatedAmount),
    remainingReceivable: item.netReceivable - item.settledToBank,
  }));
  return {
    providers,
    totals: {
      grossCollected: providers.reduce((s, p) => s + p.grossCollected, 0),
      intermediaryFee: providers.reduce((s, p) => s + p.intermediaryFee, 0),
      netReceivable: providers.reduce((s, p) => s + p.netReceivable, 0),
      settledToBank: providers.reduce((s, p) => s + p.settledToBank, 0),
      allocatedAmount: providers.reduce((s, p) => s + p.allocatedAmount, 0),
      unallocatedSettlementAmount: providers.reduce((s, p) => s + p.unallocatedSettlementAmount, 0),
      remainingReceivable: providers.reduce((s, p) => s + p.remainingReceivable, 0),
      missingFeeInvoiceTotal: providers.reduce((s, p) => s + p.missingFeeInvoiceTotal, 0),
      recordedFeeInvoiceTotal: providers.reduce((s, p) => s + p.recordedFeeInvoiceTotal, 0),
    },
    receivableEvents,
    settlements,
    allocations: allocationRows.map((a) => ({
      id: a.id,
      provider: a.provider,
      bankTxId: a.settlement_bank_tx_id || null,
      settlementEventId: a.settlement_event_id || null,
      receivableEventId: a.receivable_event_id,
      allocatedAmount: Number(a.allocated_amount || 0),
      note: a.note || '',
      createdBy: a.created_by || '',
      createdAt: a.created_at,
    })),
  };
}

export async function allocateIntermediarySettlement({
  bankTxId = '',
  settlementEventId = '',
  provider = '',
  allocations = [],
  autoAllocateFifo = false,
  note = '',
  policy,
  actor,
  recordAuditEvent,
}) {
  const normBankTxId = String(bankTxId || '').trim();
  const normSettleEvId = String(settlementEventId || '').trim();
  if (!normBankTxId && !normSettleEvId) {
    const err = new Error('Cần cung cấp bankTxId hoặc settlementEventId của khoản tất toán trung gian.');
    err.status = 422;
    throw err;
  }
  if (normBankTxId && normSettleEvId) {
    const err = new Error('Chỉ chọn một nguồn tất toán: bankTxId hoặc settlementEventId.');
    err.status = 422;
    throw err;
  }

  let sourceType = 'bank_transaction';
  let settlementTotal = 0;
  let resolvedProvider = String(provider || '').trim().toLowerCase();
  let promoteBankTxToSettlement = false;

  if (normBankTxId) {
    const bankRow = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(normBankTxId);
    if (!bankRow) {
      const err = new Error('Không tìm thấy giao dịch ngân hàng tất toán trung gian.');
      err.status = 404;
      throw err;
    }
    if (bankRow.transfer_type !== 'in') {
      const err = new Error('Chỉ giao dịch tiền vào mới có thể dùng để tất toán công nợ phải thu trung gian.');
      err.status = 422;
      throw err;
    }
    if (bankRow.matched_event_id) {
      const err = new Error('Giao dịch ngân hàng này đã khớp đơn hàng khách hàng; không thể dùng làm khoản tất toán trung gian.');
      err.status = 409;
      throw err;
    }
    if (bankRow.reconcile_status !== 'intermediary_settlement') {
      promoteBankTxToSettlement = true;
    }
    settlementTotal = Math.max(0, Math.round(Number(bankRow.amount || 0)));
    if (!resolvedProvider) {
      const cls = classifyBankTransaction({
        content: bankRow.content,
        paymentCode: bankRow.payment_code,
        transferType: bankRow.transfer_type,
        amount: bankRow.amount,
        transactionDate: bankRow.transaction_date,
      }, policy);
      resolvedProvider = cls.settlementChannel || 'thesieure';
    }
  } else {
    sourceType = 'event';
    const settleEv = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(normSettleEvId);
    if (!settleEv) {
      const err = new Error('Không tìm thấy sự kiện tất toán trung gian.');
      err.status = 404;
      throw err;
    }
    if ((settleEv.business_nature || inferBusinessNature(settleEv)) !== 'intermediary_settlement') {
      const err = new Error('Sự kiện được chọn không có bản chất intermediary_settlement.');
      err.status = 422;
      throw err;
    }
    settlementTotal = Math.max(0, Math.round(Number(settleEv.gross_amount || 0)));
    const meta = safeJsonParse(settleEv.metadata_json, {});
    if (!resolvedProvider) {
      resolvedProvider = String(meta.provider || settleEv.payment_channel || 'thesieure').trim().toLowerCase();
    }
  }

  const prevAllocRow = normBankTxId
    ? await db.prepare('SELECT COALESCE(SUM(allocated_amount), 0) AS total FROM tax_hub_intermediary_settlement_allocations WHERE settlement_bank_tx_id = ?').get(normBankTxId)
    : await db.prepare('SELECT COALESCE(SUM(allocated_amount), 0) AS total FROM tax_hub_intermediary_settlement_allocations WHERE settlement_event_id = ?').get(normSettleEvId);
  const alreadyAllocatedOnSource = Number(prevAllocRow?.total || 0);
  const availableOnSource = Math.max(0, settlementTotal - alreadyAllocatedOnSource);
  if (availableOnSource <= 0) {
    const err = new Error('Khoản tất toán trung gian này đã được phân bổ hết.');
    err.status = 422;
    throw err;
  }

  const plan = [];
  if (autoAllocateFifo && (!Array.isArray(allocations) || !allocations.length)) {
    const candidates = await db.prepare(`
      SELECT * FROM tax_hub_events
      WHERE LOWER(payment_channel) = LOWER(?)
        AND business_nature NOT IN ('intermediary_settlement', 'internal_test', 'refund')
        AND net_proceeds > 0
      ORDER BY occurred_at ASC, created_at ASC
    `).all(resolvedProvider);
    let remainingPool = availableOnSource;
    for (const ev of candidates) {
      if (remainingPool <= 0) break;
      const evAllocRow = await db.prepare('SELECT COALESCE(SUM(allocated_amount), 0) AS total FROM tax_hub_intermediary_settlement_allocations WHERE receivable_event_id = ?').get(ev.id);
      const evAllocated = Number(evAllocRow?.total || 0);
      const evRemaining = Math.max(0, Number(ev.net_proceeds || 0) - evAllocated);
      if (evRemaining <= 0) continue;
      const take = Math.min(remainingPool, evRemaining);
      plan.push({ event: ev, amount: take, priorAllocated: evAllocated });
      remainingPool -= take;
    }
    if (!plan.length) {
      const err = new Error(`Không có giao dịch phải thu trung gian còn dư công nợ cho kênh ${resolvedProvider}.`);
      err.status = 422;
      throw err;
    }
  } else {
    if (!Array.isArray(allocations) || !allocations.length) {
      const err = new Error('Cần truyền danh sách allocations [{ eventId, amount }] hoặc bật autoAllocateFifo: true.');
      err.status = 422;
      throw err;
    }
    const grouped = new Map();
    for (const row of allocations) {
      const eventId = String(row?.eventId || row?.receivableEventId || '').trim();
      const amount = Math.round(Number(row?.amount || 0));
      if (!eventId || !Number.isFinite(amount) || amount <= 0) {
        const err = new Error('Mỗi dòng phân bổ phải có eventId hợp lệ và số tiền lớn hơn 0.');
        err.status = 422;
        throw err;
      }
      grouped.set(eventId, (grouped.get(eventId) || 0) + amount);
    }
    let totalRequested = 0;
    for (const [eventId, amount] of grouped.entries()) {
      totalRequested += amount;
      const ev = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(eventId);
      if (!ev) {
        const err = new Error(`Không tìm thấy giao dịch phải thu ${eventId}.`);
        err.status = 404;
        throw err;
      }
      const nature = ev.business_nature || inferBusinessNature(ev);
      if (['intermediary_settlement', 'internal_test', 'refund'].includes(nature) || Number(ev.net_proceeds || 0) <= 0) {
        const err = new Error(`Giao dịch ${ev.external_id} không phải công nợ phải thu trung gian hợp lệ.`);
        err.status = 422;
        throw err;
      }
      const evAllocRow = await db.prepare('SELECT COALESCE(SUM(allocated_amount), 0) AS total FROM tax_hub_intermediary_settlement_allocations WHERE receivable_event_id = ?').get(ev.id);
      const evAllocated = Number(evAllocRow?.total || 0);
      const evRemaining = Math.max(0, Number(ev.net_proceeds || 0) - evAllocated);
      if (amount > evRemaining) {
        const err = new Error(`Số tiền phân bổ (${amount}) vượt quá công nợ còn lại (${evRemaining}) của giao dịch ${ev.external_id}.`);
        err.status = 422;
        throw err;
      }
      plan.push({ event: ev, amount, priorAllocated: evAllocated });
    }
    if (totalRequested > availableOnSource) {
      const err = new Error(`Tổng số tiền phân bổ (${totalRequested}) vượt quá số dư chưa phân bổ của khoản tất toán (${availableOnSource}).`);
      err.status = 422;
      throw err;
    }
  }

  const ts = nowIso();
  const inserted = [];
  const updatedEvents = [];
  let totalAllocatedNow = 0;
  const cleanNote = String(note || '').trim();

  await db.transaction(async () => {
    if (promoteBankTxToSettlement && normBankTxId) {
      await db.prepare("UPDATE tax_hub_bank_transactions SET reconcile_status = 'intermediary_settlement', updated_at = ? WHERE id = ?")
        .run(ts, normBankTxId);
    }
    for (const item of plan) {
      const allocId = randomUUID();
      await db.prepare(`INSERT INTO tax_hub_intermediary_settlement_allocations (
        id, provider, settlement_bank_tx_id, settlement_event_id, receivable_event_id, allocated_amount, note, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          allocId,
          resolvedProvider,
          normBankTxId || null,
          normSettleEvId || null,
          item.event.id,
          item.amount,
          cleanNote,
          actor?.name || actor?.email || 'system',
          ts
        );
      const newAllocated = item.priorAllocated + item.amount;
      const netRec = Number(item.event.net_proceeds || 0);
      const nextStatus = newAllocated >= netRec ? 'intermediary_settled' : 'intermediary_partially_settled';
      await db.prepare('UPDATE tax_hub_events SET reconcile_status = ?, updated_at = ? WHERE id = ?')
        .run(nextStatus, ts, item.event.id);
      totalAllocatedNow += item.amount;
      inserted.push({
        id: allocId,
        provider: resolvedProvider,
        bankTxId: normBankTxId || null,
        settlementEventId: normSettleEvId || null,
        receivableEventId: item.event.id,
        externalId: item.event.external_id,
        allocatedAmount: item.amount,
      });
      updatedEvents.push({
        id: item.event.id,
        externalId: item.event.external_id,
        netReceivable: netRec,
        allocatedAmount: newAllocated,
        remainingAmount: Math.max(0, netRec - newAllocated),
        reconcileStatus: nextStatus,
      });
    }
  });

  if (actor && recordAuditEvent) {
    await recordAuditEvent(actor.id, 'tax_hub.intermediary.settle', 'tax_hub_intermediary_settlement_allocations', normBankTxId || normSettleEvId, {
      sourceType,
      provider: resolvedProvider,
      totalAllocatedNow,
      allocationCount: inserted.length,
    });
  }

  return {
    settlementId: normBankTxId || normSettleEvId,
    sourceType,
    provider: resolvedProvider,
    settlementTotal,
    totalAllocatedNow,
    totalAllocatedOnSettlement: alreadyAllocatedOnSource + totalAllocatedNow,
    remainingOnSettlement: Math.max(0, availableOnSource - totalAllocatedNow),
    allocations: inserted,
    updatedEvents,
  };
}

async function importIntermediaryStatement({ provider = 'thesieure', csvText, dryRun = true, policy, sepayCfg, actor, recordAuditEvent }) {
  const parsed = parseIntermediaryStatementCsv(csvText, provider);
  const normProvider = parsed.provider;
  const ts = nowIso();
  const diffs = [];
  const unmatchedStatements = [];
  let matchedCount = 0;
  let updatedEventsCount = 0;
  let updatedDraftInvoicesCount = 0;
  let issuedWarningsCount = 0;

  let beforeGross = 0; let afterGross = 0;
  let beforeFee = 0; let afterFee = 0;
  let beforeNet = 0; let afterNet = 0;
  let beforeSub = 0; let afterSub = 0;
  let beforeVat = 0; let afterVat = 0;

  for (const row of parsed.rows) {
    let matchedEvent = null;
    if (row.isPayable) {
      matchedEvent = await db.prepare(
        'SELECT * FROM tax_hub_events WHERE UPPER(payment_code) = ? OR UPPER(external_id) = ? LIMIT 1'
      ).get(row.requestId, row.requestId);
    }

    if (!dryRun) {
      await db.prepare(`INSERT INTO tax_hub_intermediary_statements (
        id, provider, request_id, serial, telco, declared_amount, actual_amount, fee_percent, penalty_percent,
        fee_amount, net_amount, status_code, occurred_at, matched_event_id, fee_document_id, raw_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
      ON CONFLICT(provider, request_id) DO UPDATE SET
        serial = excluded.serial, telco = excluded.telco, declared_amount = excluded.declared_amount,
        actual_amount = excluded.actual_amount, fee_percent = excluded.fee_percent, penalty_percent = excluded.penalty_percent,
        fee_amount = excluded.fee_amount, net_amount = excluded.net_amount, status_code = excluded.status_code,
        occurred_at = excluded.occurred_at, matched_event_id = COALESCE(excluded.matched_event_id, tax_hub_intermediary_statements.matched_event_id),
        raw_json = excluded.raw_json, updated_at = excluded.updated_at`)
        .run(
          randomUUID(), normProvider, row.requestId, row.serial, row.telco,
          row.declaredAmount, row.actualAmount, row.feePercent, row.penaltyPercent,
          row.feeAmount, row.netAmount, row.statusCode, row.createdAt,
          matchedEvent?.id || null, JSON.stringify(row), ts, ts
        );
    }

    if (!row.isPayable) continue;
    if (!matchedEvent) {
      unmatchedStatements.push(row);
      continue;
    }

    matchedCount += 1;
    const meta = safeJsonParse(matchedEvent.metadata_json, {});
    const existingCustomerCredit = Number(matchedEvent.customer_credit_amount || 0) > 0
      ? Number(matchedEvent.customer_credit_amount)
      : Number(meta.credited_amount || matchedEvent.gross_amount || 0);
    const isoDate = /^\d{4}-\d{2}-\d{2}/.test(String(matchedEvent.occurred_at || '')) ? String(matchedEvent.occurred_at).slice(0, 10) : todayVietnamIso();
    const nature = matchedEvent.business_nature || inferBusinessNature(matchedEvent);

    const treatment = evaluateAccountingTreatment({
      businessNature: nature,
      eventType: matchedEvent.event_type,
      serviceCode: matchedEvent.service_code,
      paymentChannel: matchedEvent.payment_channel,
      grossAmount: row.actualAmount,
      gatewayFee: row.feeAmount,
      customerCreditAmount: existingCustomerCredit,
      date: isoDate,
    }, policy);

    const prevGross = Number(matchedEvent.gross_amount || 0);
    const prevFee = Number(matchedEvent.gateway_fee || 0);
    const prevNet = Number(matchedEvent.net_proceeds || 0);
    const prevSub = Number(matchedEvent.subtotal_amount || 0);
    const prevVat = Number(matchedEvent.vat_amount || 0);

    beforeGross += prevGross; afterGross += treatment.grossAmount;
    beforeFee += prevFee; afterFee += treatment.intermediaryFee;
    beforeNet += prevNet; afterNet += treatment.netReceivable;
    beforeSub += prevSub; afterSub += treatment.subtotalAmount;
    beforeVat += prevVat; afterVat += treatment.vatAmount;

    const changed = prevGross !== treatment.grossAmount
      || prevFee !== treatment.intermediaryFee
      || prevNet !== treatment.netReceivable
      || prevSub !== treatment.subtotalAmount
      || prevVat !== treatment.vatAmount
      || Number(matchedEvent.customer_credit_amount || 0) !== existingCustomerCredit;

    let invoiceAction = 'preview';
    if (!dryRun) {
      const nextFeeStatus = matchedEvent.fee_invoice_status === 'invoice_recorded'
        ? 'invoice_recorded'
        : treatment.feeInvoiceStatus;
      const nextMeta = {
        ...meta,
        credited_amount: existingCustomerCredit,
        intermediary_statement: {
          provider: normProvider,
          serial: row.serial,
          telco: row.telco,
          declaredAmount: row.declaredAmount,
          actualAmount: row.actualAmount,
          feePercent: row.feePercent,
          penaltyPercent: row.penaltyPercent,
          feeAmount: row.feeAmount,
          netAmount: row.netAmount,
          statusCode: row.statusCode,
          syncedAt: ts,
        },
      };
      await db.prepare(`UPDATE tax_hub_events SET
        gross_amount = ?, subtotal_amount = ?, vat_rate = ?, vat_amount = ?,
        gateway_fee = ?, net_proceeds = ?, customer_credit_amount = ?,
        fee_invoice_status = ?, invoice_timing = ?, journal_lines_json = ?,
        ledger_sync_status = CASE WHEN ? = 1 THEN 'pending' ELSE ledger_sync_status END,
        reconcile_status = CASE WHEN reconcile_status IN ('intermediary_partially_settled', 'intermediary_settled') THEN reconcile_status ELSE 'intermediary_receivable' END,
        metadata_json = ?, updated_at = ?
        WHERE id = ?`)
        .run(
          treatment.grossAmount, treatment.subtotalAmount, treatment.vatRate, treatment.vatAmount,
          treatment.intermediaryFee, treatment.netReceivable, existingCustomerCredit,
          nextFeeStatus, treatment.invoiceTiming, JSON.stringify(treatment.journalLines),
          changed ? 1 : 0, JSON.stringify(nextMeta), ts, matchedEvent.id
        );
      if (changed) updatedEventsCount += 1;
      const freshEvent = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(matchedEvent.id);
      const invRes = await syncDraftEInvoiceSafely(freshEvent, treatment, policy, sepayCfg, { createMissingDraft: false });
      invoiceAction = invRes.action;
      if (invRes.action === 'updated_draft') updatedDraftInvoicesCount += 1;
      if (invRes.action === 'issued_untouched_requires_adjustment') issuedWarningsCount += 1;
    } else if (changed) {
      updatedEventsCount += 1;
      if (matchedEvent.einvoice_id) {
        const inv = await db.prepare('SELECT status FROM tax_hub_einvoices WHERE id = ?').get(matchedEvent.einvoice_id);
        if (inv?.status === 'issued') {
          issuedWarningsCount += 1;
          invoiceAction = 'issued_untouched_requires_adjustment';
        } else if (inv) {
          updatedDraftInvoicesCount += 1;
          invoiceAction = 'would_update_draft';
        }
      }
    }

    diffs.push({
      requestId: row.requestId,
      eventId: matchedEvent.id,
      statusLabel: row.statusLabel,
      changed,
      invoiceAction,
      before: { gross: prevGross, fee: prevFee, net: prevNet, subtotal: prevSub, vat: prevVat },
      after: {
        gross: treatment.grossAmount,
        fee: treatment.intermediaryFee,
        net: treatment.netReceivable,
        customerCredit: existingCustomerCredit,
        subtotal: treatment.subtotalAmount,
        vat: treatment.vatAmount,
      },
    });
  }

  const summary = {
    dryRun: Boolean(dryRun),
    provider: normProvider,
    csvTotalRows: parsed.totalRows,
    csvPayableRows: parsed.payableCount,
    csvFailedRows: parsed.failedCount,
    matchedCount,
    unmatchedStatementCount: unmatchedStatements.length,
    updatedEventsCount,
    updatedDraftInvoicesCount,
    issuedWarningsCount,
    beforeTotals: { gross: beforeGross, fee: beforeFee, net: beforeNet, subtotal: beforeSub, vat: beforeVat },
    afterTotals: { gross: afterGross, fee: afterFee, net: afterNet, subtotal: afterSub, vat: afterVat },
    delta: {
      gross: afterGross - beforeGross,
      fee: afterFee - beforeFee,
      net: afterNet - beforeNet,
      subtotal: afterSub - beforeSub,
      vat: afterVat - beforeVat,
    },
    diffs,
    unmatchedStatements,
  };

  if (!dryRun && actor && recordAuditEvent) {
    await recordAuditEvent(actor.id, 'tax_hub.intermediary.import_csv', 'tax_hub', normProvider, {
      matchedCount,
      updatedEventsCount,
      updatedDraftInvoicesCount,
      beforeTotals: summary.beforeTotals,
      afterTotals: summary.afterTotals,
    });
  }
  return summary;
}

async function loadClosedLedgerRanges() {
  const profileRow = await db.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'company_profile'").get();
  const profile = safeJsonParse(profileRow?.setting_value, {});
  const startMonth = Math.max(1, Math.min(12, Number(profile.fiscalYearStartMonth) || 1));
  const startDay = Math.max(1, Math.min(31, Number(profile.fiscalYearStartDay) || 1));
  const closedRows = await db.prepare(
    "SELECT payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND json_extract(payload_json, '$.sourceModule') = 'general_ledger_close'"
  ).all();
  const seen = new Set();
  const ranges = [];
  for (const row of closedRows) {
    const entry = safeJsonParse(row.payload_json, {});
    if (entry.status && entry.status !== 'Đã ghi sổ cái') continue;
    const sourceReference = entry.sourceReference;
    const match = /^period-close:(\d{4}-Q[1-4])$/.exec(String(sourceReference || ''));
    if (!match || seen.has(match[1])) continue;
    seen.add(match[1]);
    const dates = getFiscalQuarterDates(match[1], startMonth, startDay);
    if (dates) ranges.push({ period: match[1], ...dates });
  }
  return ranges;
}

function findClosedPeriodForDate(entryDate, closedRanges) {
  for (const range of closedRanges) {
    if (entryDate >= range.startDate && entryDate < range.endExclusive) {
      return range;
    }
  }
  return null;
}

export async function syncTaxHubToGeneralLedger({ from = '', to = '', appCode = '', dryRun = true, policy, actor, recordAuditEvent }) {
  const where = [];
  const params = [];
  const scopedApp = String(appCode || '').trim();
  if (scopedApp) { where.push('LOWER(app_code) = LOWER(?)'); params.push(scopedApp); }
  if (from) { where.push('SUBSTR(occurred_at, 1, 10) >= ?'); params.push(from); }
  if (to) { where.push('SUBSTR(occurred_at, 1, 10) <= ?'); params.push(to); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const events = await db.prepare(`SELECT * FROM tax_hub_events ${whereSql} ORDER BY occurred_at ASC`).all(...params);

  const bankWhere = ["transfer_type = 'in'", "reconcile_status = 'intermediary_settlement'"];
  const bankParams = [];
  if (scopedApp) {
    bankWhere.push('(LOWER(probable_app) = LOWER(?) OR matched_event_id IN (SELECT id FROM tax_hub_events WHERE LOWER(app_code) = LOWER(?)))');
    bankParams.push(scopedApp, scopedApp);
  }
  if (from) { bankWhere.push('SUBSTR(transaction_date, 1, 10) >= ?'); bankParams.push(from); }
  if (to) { bankWhere.push('SUBSTR(transaction_date, 1, 10) <= ?'); bankParams.push(to); }
  const settlements = await db.prepare(`SELECT * FROM tax_hub_bank_transactions WHERE ${bankWhere.join(' AND ')} ORDER BY transaction_date ASC`).all(...bankParams);

  const closedRanges = await loadClosedLedgerRanges();
  const linkedSettlementBankTxIds = new Set();
  for (const ev of events) {
    const nature = ev.business_nature || inferBusinessNature(ev);
    if (nature === 'intermediary_settlement') {
      const meta = safeJsonParse(ev.metadata_json, {});
      const linked = ev.bank_tx_id || meta.bankTxId || '';
      if (linked) linkedSettlementBankTxIds.add(linked);
    }
  }

  const regime = policy.companyTaxProfile?.accountingRegime || 'TT99';
  const ts = nowIso();
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let totalDebitPosted = 0;
  const preview = [];
  const blockedClosedPeriods = [];
  const pendingEventOps = [];
  const pendingSettlementOps = [];

  for (const ev of events) {
    const lines = safeJsonParse(ev.journal_lines_json, []);
    if (!Array.isArray(lines) || !lines.length) {
      skippedCount += 1;
      continue;
    }
    const debitSum = lines.reduce((s, l) => s + Number(l.debit || 0), 0);
    const creditSum = lines.reduce((s, l) => s + Number(l.credit || 0), 0);
    if (debitSum <= 0 || debitSum !== creditSum) {
      const err = new Error(`Bút toán không cân bằng cho giao dịch ${ev.external_id}: Nợ ${debitSum} != Có ${creditSum}`);
      err.status = 422;
      throw err;
    }
    const recordKey = `tax-hub:event:${ev.id}`;
    const existing = await db.prepare("SELECT id, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key = ? LIMIT 1").get(recordKey);
    if (existing && ev.ledger_sync_status === 'synced') {
      skippedCount += 1;
      continue;
    }

    const entryDate = /^\d{4}-\d{2}-\d{2}/.test(String(ev.occurred_at || '')) ? String(ev.occurred_at).slice(0, 10) : todayVietnamIso();
    const nature = ev.business_nature || inferBusinessNature(ev);
    const natureLabel = BUSINESS_NATURE_MAP.get(nature)?.label || nature;
    const entryPayload = {
      key: recordKey,
      voucherCode: `TH-${String(ev.app_code || 'ERP').toUpperCase()}-${String(ev.external_id || ev.id.slice(0, 8)).toUpperCase()}`,
      entryDate,
      description: `${natureLabel} - ${ev.external_id} (${ev.payment_channel})`,
      amount: debitSum,
      lines: lines.map((l) => ({ account: String(l.account), debit: Number(l.debit || 0), credit: Number(l.credit || 0), note: l.note || '' })),
      author: actor?.name || actor?.email || 'Tax Hub',
      authorId: actor?.id || '',
      status: 'Đã ghi sổ cái',
      sourceModule: 'tax_hub',
      sourceReference: recordKey,
      businessNature: nature,
      accountingRegime: regime,
      createdAt: ts,
    };

    const closedHit = findClosedPeriodForDate(entryDate, closedRanges);
    if (closedHit) {
      blockedClosedPeriods.push({
        period: closedHit.period,
        entryDate,
        voucherCode: entryPayload.voucherCode,
        recordKey,
      });
      continue;
    }

    pendingEventOps.push({ ev, existing, recordKey, entryPayload, debitSum, nature });
  }

  for (const tx of settlements) {
    if (linkedSettlementBankTxIds.has(tx.id)) {
      skippedCount += 1;
      continue;
    }
    const amt = Math.max(0, Math.round(Number(tx.amount || 0)));
    if (amt <= 0) continue;
    const recordKey = `tax-hub:settlement:${tx.id}`;
    const existing = await db.prepare("SELECT id FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key = ? LIMIT 1").get(recordKey);
    if (existing) {
      skippedCount += 1;
      continue;
    }
    const entryDate = /^\d{4}-\d{2}-\d{2}/.test(String(tx.transaction_date || '')) ? String(tx.transaction_date).slice(0, 10) : todayVietnamIso();
    const entryPayload = {
      key: recordKey,
      voucherCode: `TH-SETTLE-${String(tx.provider_tx_id || tx.id.slice(0, 8)).toUpperCase()}`,
      entryDate,
      description: `Trung gian thanh toán chuyển tiền về ngân hàng (tất toán TK 1388) - ${tx.content || tx.reference_code}`,
      amount: amt,
      lines: [
        { account: '1121', debit: amt, credit: 0, note: 'Tiền trung gian chuyển về ngân hàng' },
        { account: '1388', debit: 0, credit: amt, note: 'Tất toán công nợ phải thu trung gian' },
      ],
      author: actor?.name || actor?.email || 'Tax Hub',
      authorId: actor?.id || '',
      status: 'Đã ghi sổ cái',
      sourceModule: 'tax_hub',
      sourceReference: recordKey,
      businessNature: 'intermediary_settlement',
      accountingRegime: regime,
      createdAt: ts,
    };

    const closedHit = findClosedPeriodForDate(entryDate, closedRanges);
    if (closedHit) {
      blockedClosedPeriods.push({
        period: closedHit.period,
        entryDate,
        voucherCode: entryPayload.voucherCode,
        recordKey,
      });
      continue;
    }

    pendingSettlementOps.push({ recordKey, entryPayload, amt });
  }

  if (blockedClosedPeriods.length > 0 && !dryRun) {
    const periods = [...new Set(blockedClosedPeriods.map((b) => b.period))];
    const err = new Error(`Kỳ tài chính đã kết chuyển (${periods.join(', ')}); không thể đồng bộ hoặc sửa bút toán vào kỳ đã khóa.`);
    err.status = 409;
    err.code = 'CLOSED_ACCOUNTING_PERIOD';
    err.extra = { blockedClosedPeriods };
    throw err;
  }

  if (!dryRun) {
    await db.transaction(async () => {
      for (const op of pendingEventOps) {
        if (op.existing) {
          await db.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
            .run(JSON.stringify(op.entryPayload), ts, op.existing.id);
          updatedCount += 1;
        } else {
          await db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
            VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)`)
            .run(randomUUID(), op.recordKey, actor.id, JSON.stringify(op.entryPayload), ts, ts);
          createdCount += 1;
        }
        await db.prepare("UPDATE tax_hub_events SET ledger_sync_status = 'synced', ledger_entry_key = ?, updated_at = ? WHERE id = ?")
          .run(op.recordKey, ts, op.ev.id);
        totalDebitPosted += op.debitSum;
        if (preview.length < 25) {
          preview.push({ voucherCode: op.entryPayload.voucherCode, entryDate: op.entryPayload.entryDate, businessNature: op.nature, amount: op.debitSum, action: op.existing ? 'update' : 'create' });
        }
      }
      for (const op of pendingSettlementOps) {
        await db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
          VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)`)
          .run(randomUUID(), op.recordKey, actor.id, JSON.stringify(op.entryPayload), ts, ts);
        createdCount += 1;
        totalDebitPosted += op.amt;
        if (preview.length < 25) {
          preview.push({ voucherCode: op.entryPayload.voucherCode, entryDate: op.entryPayload.entryDate, businessNature: 'intermediary_settlement', amount: op.amt, action: 'create' });
        }
      }
    });
  } else {
    for (const op of pendingEventOps) {
      if (op.existing) updatedCount += 1;
      else createdCount += 1;
      totalDebitPosted += op.debitSum;
      if (preview.length < 25) {
        preview.push({ voucherCode: op.entryPayload.voucherCode, entryDate: op.entryPayload.entryDate, businessNature: op.nature, amount: op.debitSum, action: op.existing ? 'update' : 'create' });
      }
    }
    for (const op of pendingSettlementOps) {
      createdCount += 1;
      totalDebitPosted += op.amt;
      if (preview.length < 25) {
        preview.push({ voucherCode: op.entryPayload.voucherCode, entryDate: op.entryPayload.entryDate, businessNature: 'intermediary_settlement', amount: op.amt, action: 'create' });
      }
    }
  }

  if (!dryRun && actor && recordAuditEvent) {
    await recordAuditEvent(actor.id, 'tax_hub.ledger.sync', 'finance_general_ledger', 'tax_hub', {
      from: from || null, to: to || null, createdCount, updatedCount, skippedCount, totalDebitPosted,
    });
  }
  return {
    dryRun: Boolean(dryRun),
    createdCount,
    updatedCount,
    skippedCount,
    totalDebitPosted,
    blockedClosedPeriodCount: blockedClosedPeriods.length,
    blockedClosedPeriods,
    preview,
  };
}

export async function migrateLegacyEvents({ dryRun = true, intermediaryCsv = '', provider = 'thesieure', policy, sepayCfg, actor, recordAuditEvent }) {
  const beforeReport = await computeSummaryReport({}, policy);
  const events = await db.prepare('SELECT * FROM tax_hub_events ORDER BY occurred_at ASC').all();
  const ts = nowIso();
  let normalizedCount = 0;
  let draftInvoicesAdjusted = 0;
  let issuedWarnings = 0;
  const byNatureAfter = {};

  for (const ev of events) {
    const meta = safeJsonParse(ev.metadata_json, {});
    const isoDate = /^\d{4}-\d{2}-\d{2}/.test(String(ev.occurred_at || '')) ? String(ev.occurred_at).slice(0, 10) : todayVietnamIso();
    const inferredNature = inferBusinessNature({
      businessNature: ev.business_nature && ev.business_nature !== 'service_prepayment' ? ev.business_nature : undefined,
      eventType: ev.event_type,
      serviceCode: ev.service_code,
      paymentChannel: ev.payment_channel,
    });
    const creditNatures = new Set(['service_prepayment', 'admin_real_payment', 'promotion_bonus', 'compensation']);
    const customerCredit = !creditNatures.has(inferredNature)
      ? 0
      : (Number(ev.customer_credit_amount || 0) > 0
        ? Number(ev.customer_credit_amount)
        : Number(meta.credited_amount || ev.gross_amount || 0));

    const treatment = evaluateAccountingTreatment({
      businessNature: inferredNature,
      eventType: ev.event_type,
      serviceCode: ev.service_code,
      paymentChannel: ev.payment_channel,
      grossAmount: Number(ev.gross_amount || 0),
      gatewayFee: Number(ev.gateway_fee || 0),
      customerCreditAmount: customerCredit,
      platformFeeAmount: Number(ev.platform_fee_amount || 0),
      date: isoDate,
    }, policy);

    byNatureAfter[treatment.businessNature] = (byNatureAfter[treatment.businessNature] || 0) + 1;
    const needsUpdate = ev.business_nature !== treatment.businessNature
      || Number(ev.subtotal_amount || 0) !== treatment.subtotalAmount
      || Number(ev.vat_amount || 0) !== treatment.vatAmount
      || Number(ev.vat_rate || 0) !== treatment.vatRate
      || Number(ev.net_proceeds || 0) !== treatment.netReceivable
      || Number(ev.customer_credit_amount || 0) !== treatment.customerCreditAmount
      || Number(ev.escrow_liability_amount || 0) !== treatment.escrowLiabilityAmount
      || ev.journal_lines_json === '[]'
      || ev.invoice_timing !== treatment.invoiceTiming
      || ev.tax_excluded_reason !== treatment.taxExcludedReason;

    if (needsUpdate) {
      normalizedCount += 1;
      if (!dryRun) {
        const nextFeeStatus = ev.fee_invoice_status === 'invoice_recorded' ? 'invoice_recorded' : treatment.feeInvoiceStatus;
        await db.prepare(`UPDATE tax_hub_events SET
          business_nature = ?, subtotal_amount = ?, vat_rate = ?, vat_amount = ?,
          net_proceeds = ?, customer_credit_amount = ?, escrow_liability_amount = ?,
          refund_amount = ?, platform_fee_amount = ?, fee_invoice_status = ?,
          invoice_timing = ?, journal_lines_json = ?, tax_excluded_reason = ?,
          ledger_sync_status = CASE WHEN ledger_sync_status = 'synced' THEN 'pending' ELSE ledger_sync_status END,
          updated_at = ?
          WHERE id = ?`)
          .run(
            treatment.businessNature, treatment.subtotalAmount, treatment.vatRate, treatment.vatAmount,
            treatment.netReceivable, treatment.customerCreditAmount, treatment.escrowLiabilityAmount,
            treatment.refundAmount, treatment.platformFeeAmount, nextFeeStatus,
            treatment.invoiceTiming, JSON.stringify(treatment.journalLines), treatment.taxExcludedReason,
            ts, ev.id
          );
        const fresh = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(ev.id);
        const invRes = await syncDraftEInvoiceSafely(fresh, treatment, policy, sepayCfg, { createMissingDraft: false });
        if (['updated_draft', 'marked_voided_draft'].includes(invRes.action)) draftInvoicesAdjusted += 1;
        if (invRes.action === 'issued_untouched_requires_adjustment') issuedWarnings += 1;
      }
    }
  }

  let csvImport = null;
  if (intermediaryCsv && String(intermediaryCsv).trim()) {
    csvImport = await importIntermediaryStatement({
      provider,
      csvText: intermediaryCsv,
      dryRun,
      policy,
      sepayCfg,
      actor,
      recordAuditEvent: null,
    });
  }

  const afterReport = dryRun ? null : await computeSummaryReport({}, policy);
  if (!dryRun && actor && recordAuditEvent) {
    await recordAuditEvent(actor.id, 'tax_hub.migration.reclassify_legacy', 'tax_hub', 'all', {
      totalEvents: events.length,
      normalizedCount,
      draftInvoicesAdjusted,
      issuedWarnings,
      csvMatched: csvImport?.matchedCount || 0,
      beforeTotals: beforeReport.totals,
      afterTotals: afterReport?.totals || null,
    });
  }

  return {
    dryRun: Boolean(dryRun),
    totalEvents: events.length,
    normalizedCount,
    draftInvoicesAdjusted,
    issuedWarnings,
    deletedDocuments: 0,
    autoIssuedInvoices: 0,
    byNatureAfter,
    csvImport,
    beforeReport: { totals: beforeReport.totals, invoices: beforeReport.invoices },
    afterReport: afterReport ? { totals: afterReport.totals, invoices: afterReport.invoices } : null,
  };
}

export async function handleTaxHubRequest({
  request,
  response,
  resource,
  url,
  sendJson,
  requireAdmin,
  requireAccountingProfile,
  requireOpenLedgerPeriod,
  HttpError,
  recordAuditEvent,
}) {
  if (
    !resource.startsWith('/tax-hub') &&
    !resource.startsWith('/integrations/sepay') &&
    !resource.startsWith('/integrations/pay2s') &&
    !resource.startsWith('/integrations/einvoice')
  ) {
    return false;
  }

  const method = request.method;
  const policy = await getStoredPolicy();

  // 1. OpenAPI 3.1 Spec
  if (method === 'GET' && resource === '/tax-hub/openapi.json') {
    const proto = String(request.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = String(request.headers['x-forwarded-host'] || request.headers.host || 'gp.kiyovn.fun');
    sendJson(response, 200, buildOpenApiSpec(`${proto}://${host}`));
    return true;
  }

  // 2. Public SePay Bank Webhook
  if (method === 'POST' && resource === '/integrations/sepay/webhook') {
    const rawBody = await readRawBody(request, 2 * 1024 * 1024);
    const cfg = await getSePayConfigInternal({ strict: true });
    if (cfg.webhookAuthMode === 'none' && !cfg.enabled) {
      sendJson(response, 401, { success: false, message: 'Tích hợp SePay chưa được bật.' });
      return true;
    }
    const verification = verifySePayWebhook({
      headers: request.headers,
      rawBody,
      secret: cfg.webhookSecret,
      authMode: cfg.webhookAuthMode,
    });
    if (!verification.ok) {
      sendJson(response, 401, { success: false, message: verification.reason });
      return true;
    }
    const body = parseJsonOrThrow(rawBody);
    const normalized = normalizeSePayTransactions(body);
    const stats = await upsertBankTransactions(normalized, policy);
    await saveSePayConfig({ lastWebhookAt: nowIso() });
    sendJson(response, 200, { success: true, provider: 'sepay', ...stats });
    return true;
  }

  // 3. Public Pay2S Bank Webhook
  if (method === 'POST' && resource === '/integrations/pay2s/webhook') {
    const rawBody = await readRawBody(request, 2 * 1024 * 1024);
    const cfg = await getPay2SConfigInternal({ strict: true });
    if (cfg.webhookAuthMode === 'none' && !cfg.enabled) {
      sendJson(response, 401, { success: false, message: 'Tích hợp Pay2S chưa được bật.' });
      return true;
    }
    const verification = verifyPay2SWebhook({
      headers: request.headers,
      rawBody,
      secret: cfg.webhookSecret,
      authMode: cfg.webhookAuthMode,
    });
    if (!verification.ok) {
      sendJson(response, 401, { success: false, message: verification.reason });
      return true;
    }
    const body = parseJsonOrThrow(rawBody);
    const normalized = normalizePay2STransactions(body);
    const stats = await upsertBankTransactions(normalized, policy);
    await savePay2SConfig({ lastWebhookAt: nowIso() });
    sendJson(response, 200, { success: true, provider: 'pay2s', ...stats });
    return true;
  }

  // 3B. Public Inbound E-Invoice Provider Webhook (strict auth, idempotent, monotonic state machine, conflict quarantine)
  if (method === 'POST' && resource === '/integrations/einvoice/webhook') {
    const rawBody = await readRawBody(request, 2 * 1024 * 1024);
    const cfg = await getSePayConfigInternal({ strict: true });
    const webhookSecret = String(cfg.einvoiceWebhookSecret || cfg.webhookSecret || process.env.EINVOICE_WEBHOOK_SECRET || '').trim();
    const authCheck = verifyEInvoiceWebhookAuth(request.headers, rawBody, webhookSecret);
    if (!authCheck.ok) {
      logger.warn('einvoice_webhook_auth_rejected', maskSensitivePayload({ status: authCheck.status, headers: request.headers }));
      sendJson(response, authCheck.status, { ok: false, code: 'AUTH_FAILED', message: authCheck.message });
      return true;
    }
    let parsedBody = null;
    try {
      parsedBody = JSON.parse(rawBody || '{}');
    } catch {
      logger.warn('einvoice_webhook_malformed_json', maskSensitivePayload({ headers: request.headers }));
      sendJson(response, 400, { ok: false, code: 'MALFORMED_JSON', message: 'Nội dung JSON webhook hóa đơn điện tử không hợp lệ.' });
      return true;
    }
    const expectedTaxCode = String(policy?.companyTaxProfile?.taxCode || policy?.taxCode || '').trim();
    const result = await processInboundEInvoiceEvent(db, {
      headers: request.headers,
      rawBody,
      payload: parsedBody,
      expectedSecret: webhookSecret,
      expectedCompanyId: String(cfg.companyId || '').trim(),
      expectedSellerTaxCode: expectedTaxCode,
      skipAuthCheck: true,
      nowFn: nowIso,
    });
    sendJson(response, result.httpStatus || (result.ok ? 200 : 400), result);
    return true;
  }

  // 4. Open API: GET /tax-hub/rules
  if (method === 'GET' && resource === '/tax-hub/rules') {
    await authenticateOpenApi(request, ['tax:quote', 'tax:read'], requireAdmin);
    const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '')
      ? url.searchParams.get('date')
      : todayVietnamIso();
    const services = policy.serviceCatalog.filter((s) => s.active !== false).map((service) => ({
      ...service,
      resolvedVat: resolveVatRateForService(service.code, isoDate, policy),
    }));
    sendJson(response, 200, {
      policyVersion: policy.version,
      date: isoDate,
      companyTaxProfile: policy.companyTaxProfile,
      allowedVatRates: resolveAllowedVatRates(isoDate, policy),
      reducedVatPeriod: resolveReducedVatPeriod(isoDate, policy),
      nonCashThreshold: resolveNonCashThreshold(isoDate, policy),
      services,
      businessNatures: BUSINESS_NATURES,
      invoiceTimingPolicy: policy.invoiceTimingPolicy,
      marketplace: policy.marketplace,
      fct: policy.fct.businessTypes,
      paymentChannels: policy.paymentChannels.filter((c) => c.active !== false),
      cit: policy.cit,
      eInvoicePolicy: policy.eInvoicePolicy,
    });
    return true;
  }

  // 5. Open API: POST /tax-hub/quote
  if (method === 'POST' && resource === '/tax-hub/quote') {
    await authenticateOpenApi(request, ['tax:quote', 'tax:read'], requireAdmin);
    const body = parseJsonOrThrow(await readRawBody(request));
    const quote = calculateTaxQuote(body, policy);
    sendJson(response, 200, { quote });
    return true;
  }

  // 6. Open API: POST /tax-hub/events
  if (method === 'POST' && resource === '/tax-hub/events') {
    const authCtx = await authenticateOpenApi(request, ['commerce:write'], requireAdmin);
    const body = parseJsonOrThrow(await readRawBody(request));
    const sepayCfg = await getSePayConfigInternal();
    const result = await ingestSingleEvent({
      payload: body,
      authCtx,
      idempotencyHeader: request.headers['idempotency-key'],
      policy,
      sepayCfg,
    });
    sendJson(response, result.idempotent ? 200 : 201, result);
    return true;
  }

  // 7. Open API: POST /tax-hub/events/batch
  if (method === 'POST' && resource === '/tax-hub/events/batch') {
    const authCtx = await authenticateOpenApi(request, ['commerce:write'], requireAdmin);
    const body = parseJsonOrThrow(await readRawBody(request, 20 * 1024 * 1024));
    const items = Array.isArray(body.events) ? body.events : [];
    if (!items.length || items.length > 500) {
      sendJson(response, 422, { message: 'events phải là mảng từ 1 đến 500 phần tử.' });
      return true;
    }
    const sepayCfg = await getSePayConfigInternal();
    let created = 0;
    let duplicates = 0;
    const errors = [];
    for (let i = 0; i < items.length; i += 1) {
      try {
        const res = await ingestSingleEvent({ payload: items[i], authCtx, idempotencyHeader: '', policy, sepayCfg });
        if (res.idempotent) duplicates += 1;
        else created += 1;
      } catch (err) {
        errors.push({ index: i, externalId: items[i]?.externalId || '', message: err.message });
      }
    }
    sendJson(response, 200, { total: items.length, created, duplicates, failed: errors.length, errors });
    return true;
  }

  // 7b. Customer-facing App-Scoped Invoice Lookup for integrated web apps
  const appOrderInvoiceMatch = /^\/tax-hub\/apps\/self\/orders\/([^/]+)\/invoice$/.exec(resource);
  if (method === 'GET' && appOrderInvoiceMatch) {
    const authCtx = await authenticateOpenApi(request, ['tax:read', 'commerce:read', 'commerce:write'], requireAdmin);
    const externalId = decodeURIComponent(appOrderInvoiceMatch[1]).trim();
    const targetApp = authCtx.mode === 'app' ? authCtx.appCode : String(url.searchParams.get('appCode') || '').trim();
    const row = targetApp
      ? await db.prepare('SELECT * FROM tax_hub_einvoices WHERE LOWER(app_code) = LOWER(?) AND (external_id = ? OR reference_code = ?) LIMIT 1').get(targetApp, externalId, externalId)
      : await db.prepare('SELECT * FROM tax_hub_einvoices WHERE external_id = ? OR reference_code = ? LIMIT 1').get(externalId, externalId);
    if (!row) {
      sendJson(response, 404, { message: 'Chưa có hóa đơn điện tử cho giao dịch này.' });
      return true;
    }
    const serialized = serializeEInvoiceRow(row);
    const hasSeriesRequiringCqt = String(serialized.invoiceSeries || '').toUpperCase().startsWith('C');
    const isLegallyIssued = serialized.status === 'issued'
      && Boolean(serialized.invoiceNumber)
      && (!hasSeriesRequiringCqt || Boolean(serialized.cqtCode));
    const legalStatus = isLegallyIssued
      ? 'issued_with_cqt'
      : serialized.status === 'issued'
        ? 'issued_pending_cqt'
        : serialized.status;
    sendJson(response, 200, {
      invoice: {
        id: serialized.id,
        appCode: serialized.appCode,
        externalId: serialized.externalId,
        referenceCode: serialized.referenceCode,
        environment: serialized.environment,
        status: serialized.status,
        legalStatus,
        isLegallyIssued,
        templateCode: serialized.templateCode,
        invoiceSeries: serialized.invoiceSeries,
        invoiceNumber: serialized.invoiceNumber,
        cqtCode: serialized.cqtCode,
        lookupCode: serialized.trackingCode || serialized.referenceCode,
        issuedDate: serialized.issuedDate,
        subtotalAmount: serialized.subtotalAmount,
        vatRate: serialized.vatRate,
        vatAmount: serialized.vatAmount,
        totalAmount: serialized.totalAmount,
        buyerName: serialized.buyer?.name || DECREE_254_CONSUMER_LABEL,
        buyerTaxCode: serialized.buyer?.taxCode || '',
        items: serialized.items,
        pdfUrl: serialized.status === 'issued' ? serialized.pdfUrl : '',
        xmlUrl: serialized.status === 'issued' ? serialized.xmlUrl : '',
      },
      seller: {
        companyName: policy.companyTaxProfile.companyName || '',
        taxCode: policy.companyTaxProfile.taxCode || '',
        address: policy.companyTaxProfile.address || '',
        email: policy.companyTaxProfile.email || '',
        website: policy.companyTaxProfile.website || '',
        phone: policy.companyTaxProfile.phone || '',
        bankAccountNumber: policy.companyTaxProfile.bankAccountNumber || '',
        bankName: policy.companyTaxProfile.bankName || '',
      },
    });
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/apps/self/einvoices') {
    const authCtx = await authenticateOpenApi(request, ['tax:read', 'commerce:read', 'commerce:write'], requireAdmin);
    const targetApp = authCtx.mode === 'app' ? authCtx.appCode : String(url.searchParams.get('appCode') || '').trim();
    const externalIdsRaw = String(url.searchParams.get('externalIds') || '').trim();
    const username = String(url.searchParams.get('username') || '').trim().toLowerCase();
    const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get('limit') || 100)));
    const where = [];
    const params = [];
    if (targetApp) { where.push('LOWER(app_code) = LOWER(?)'); params.push(targetApp); }
    if (externalIdsRaw) {
      const ids = externalIdsRaw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 100);
      if (ids.length > 0) {
        where.push(`external_id IN (${ids.map(() => '?').join(',')})`);
        params.push(...ids);
      }
    }
    const sql = `SELECT * FROM tax_hub_einvoices ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`;
    const rows = await db.prepare(sql).all(...params, username ? 500 : limit);
    let items = rows.map(serializeEInvoiceRow);
    if (username) {
      items = items.filter((inv) => String(inv.buyer?.internalUsername || '').toLowerCase() === username).slice(0, limit);
    }
    sendJson(response, 200, {
      data: items.map((inv) => {
        const hasSeriesRequiringCqt = String(inv.invoiceSeries || '').toUpperCase().startsWith('C');
        const isLegallyIssued = inv.status === 'issued' && Boolean(inv.invoiceNumber) && (!hasSeriesRequiringCqt || Boolean(inv.cqtCode));
        return {
          id: inv.id,
          appCode: inv.appCode,
          externalId: inv.externalId,
          referenceCode: inv.referenceCode,
          environment: inv.environment,
          status: inv.status,
          legalStatus: isLegallyIssued ? 'issued_with_cqt' : inv.status === 'issued' ? 'issued_pending_cqt' : inv.status,
          isLegallyIssued,
          templateCode: inv.templateCode,
          invoiceSeries: inv.invoiceSeries,
          invoiceNumber: inv.invoiceNumber,
          cqtCode: inv.cqtCode,
          lookupCode: inv.trackingCode || inv.referenceCode,
          issuedDate: inv.issuedDate,
          totalAmount: inv.totalAmount,
          buyerName: inv.buyer?.name || DECREE_254_CONSUMER_LABEL,
          pdfUrl: inv.status === 'issued' ? inv.pdfUrl : '',
          xmlUrl: inv.status === 'issued' ? inv.xmlUrl : '',
        };
      }),
    });
    return true;
  }

  // 8. Open API: GET /tax-hub/events
  if (method === 'GET' && resource === '/tax-hub/events') {
    const authCtx = await authenticateOpenApi(request, ['tax:read', 'commerce:write'], requireAdmin);
    const where = [];
    const params = [];
    const scopedApp = resolveScopedAppCode(authCtx, url.searchParams.get('appCode') || '');
    if (scopedApp) {
      where.push('LOWER(app_code) = LOWER(?)');
      params.push(scopedApp);
    }
    if (url.searchParams.get('paymentChannel')) {
      where.push('LOWER(payment_channel) = LOWER(?)');
      params.push(url.searchParams.get('paymentChannel'));
    }
    if (url.searchParams.get('reconcileStatus')) {
      where.push('reconcile_status = ?');
      params.push(url.searchParams.get('reconcileStatus'));
    }
    if (url.searchParams.get('businessNature')) {
      where.push('business_nature = ?');
      params.push(url.searchParams.get('businessNature'));
    }
    if (url.searchParams.get('ledgerSyncStatus')) {
      where.push('ledger_sync_status = ?');
      params.push(url.searchParams.get('ledgerSyncStatus'));
    }
    if (url.searchParams.get('from')) {
      where.push('SUBSTR(occurred_at, 1, 10) >= ?');
      params.push(url.searchParams.get('from'));
    }
    if (url.searchParams.get('to')) {
      where.push('SUBSTR(occurred_at, 1, 10) <= ?');
      params.push(url.searchParams.get('to'));
    }
    if (url.searchParams.get('q')) {
      const q = `%${url.searchParams.get('q').trim().toLowerCase()}%`;
      where.push('(LOWER(external_id) LIKE ? OR LOWER(payment_code) LIKE ? OR LOWER(buyer_json) LIKE ?)');
      params.push(q, q, q);
    }
    const rawEventsLimit = String(url.searchParams.get('limit') || '100').trim().toLowerCase();
    const limit = rawEventsLimit === 'all' ? 100_000 : Math.min(100_000, Math.max(1, Number(rawEventsLimit) || 100));
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await db.prepare(`SELECT * FROM tax_hub_events ${whereSql} ORDER BY occurred_at DESC, created_at DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const countRow = await db.prepare(`SELECT COUNT(*) AS c FROM tax_hub_events ${whereSql}`).get(...params);
    sendJson(response, 200, { data: rows.map(serializeEventRow), total: Number(countRow?.c || 0) });
    return true;
  }

  // 9. Open API: POST /tax-hub/invoices/request
  if (method === 'POST' && resource === '/tax-hub/invoices/request') {
    const authCtx = await authenticateOpenApi(request, ['einvoice:issue'], requireAdmin);
    const body = parseJsonOrThrow(await readRawBody(request));
    const appCode = String(authCtx.kind === 'app' ? authCtx.appCode : (body.appCode || 'erp-admin')).trim().toLowerCase();
    const externalId = String(body.externalId || '').trim();
    if (!externalId) {
      sendJson(response, 422, { message: 'Thiếu externalId để lập hóa đơn điện tử.' });
      return true;
    }
    const eventRow = await db.prepare('SELECT * FROM tax_hub_events WHERE LOWER(app_code) = LOWER(?) AND external_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(appCode, externalId);
    if (!eventRow) {
      sendJson(response, 404, { message: `Không tìm thấy giao dịch ${externalId} của ứng dụng ${appCode}.` });
      return true;
    }
    const sepayCfg = await getSePayConfigInternal();
    const invoice = await createOrUpdateEInvoiceForEvent(eventRow, body.buyer || null, policy, sepayCfg);
    sendJson(response, 200, { invoice: serializeEInvoiceRow(invoice) });
    return true;
  }

  // 10. Open API: GET /tax-hub/invoices/:externalId(/pdf|/xml)
  const invoiceLookupMatch = /^\/tax-hub\/invoices\/([^/]+)(?:\/(pdf|xml))?$/.exec(resource);
  if (method === 'GET' && invoiceLookupMatch) {
    const authCtx = await authenticateOpenApi(request, ['einvoice:read'], requireAdmin);
    const target = decodeURIComponent(invoiceLookupMatch[1]);
    const fileType = invoiceLookupMatch[2] || '';
    const row = authCtx.kind === 'app'
      ? await db.prepare('SELECT * FROM tax_hub_einvoices WHERE LOWER(app_code) = LOWER(?) AND (external_id = ? OR reference_code = ? OR id = ?) ORDER BY created_at DESC LIMIT 1').get(authCtx.appCode, target, target, target)
      : await db.prepare('SELECT * FROM tax_hub_einvoices WHERE external_id = ? OR reference_code = ? OR id = ? ORDER BY created_at DESC LIMIT 1').get(target, target, target);
    if (!row) {
      sendJson(response, 404, { message: 'Không tìm thấy hóa đơn điện tử.' });
      return true;
    }
    const serialized = serializeEInvoiceRow(row);
    if (fileType === 'pdf' || fileType === 'xml') {
      const targetUrl = fileType === 'pdf' ? serialized.pdfUrl : serialized.xmlUrl;
      if (url.searchParams.get('download') === '1' && targetUrl) {
        response.writeHead(302, { Location: targetUrl });
        response.end();
        return true;
      }
      sendJson(response, 200, {
        referenceCode: serialized.referenceCode,
        status: serialized.status,
        invoiceNumber: serialized.invoiceNumber,
        cqtCode: serialized.cqtCode,
        url: targetUrl,
      });
      return true;
    }
    sendJson(response, 200, { invoice: serialized });
    return true;
  }

  // 11. Open API: Reports & Reconciliation
  if (method === 'GET' && resource === '/tax-hub/reports/summary') {
    const authCtx = await authenticateOpenApi(request, ['tax:read'], requireAdmin);
    const scopedApp = resolveScopedAppCode(authCtx, url.searchParams.get('appCode') || '');
    const report = await computeSummaryReport({
      from: url.searchParams.get('from') || '',
      to: url.searchParams.get('to') || '',
      appCode: scopedApp,
    }, policy);
    sendJson(response, 200, report);
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/reports/vat') {
    const authCtx = await authenticateOpenApi(request, ['tax:read'], requireAdmin);
    const scopedApp = resolveScopedAppCode(authCtx, url.searchParams.get('appCode') || '');
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const summary = await computeSummaryReport({ from, to, appCode: scopedApp }, policy);
    const alerts = scopedApp
      ? await db.prepare(
        "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'out' AND flags_json <> '[]' AND (LOWER(probable_app) = LOWER(?) OR matched_event_id IN (SELECT id FROM tax_hub_events WHERE LOWER(app_code) = LOWER(?))) ORDER BY transaction_date DESC LIMIT 100"
      ).all(scopedApp, scopedApp)
      : await db.prepare(
        "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'out' AND flags_json <> '[]' ORDER BY transaction_date DESC LIMIT 100"
      ).all();
    sendJson(response, 200, {
      period: summary.period,
      nonCashThreshold: resolveNonCashThreshold(to || todayVietnamIso(), policy),
      outputByRate: summary.outputByRate,
      outputVat: summary.totals.outputVat,
      estimatedInputVat: summary.totals.estimatedInputVat,
      eligibleDeductibleInputVat: summary.totals.eligibleDeductibleInputVat,
      ineligibleInputVat: summary.totals.ineligibleInputVat,
      pendingProofInputVat: summary.totals.pendingProofInputVat,
      declaredInputVat: summary.totals.declaredInputVat,
      priorPeriodCarriedVat: summary.totals.priorPeriodCarriedVat,
      deductibleInputVat: summary.totals.deductibleInputVat,
      payableVat: summary.totals.payableVat,
      carriedVat: summary.totals.carriedVat,
      taxableRevenue: summary.totals.taxableRevenue,
      inputVatAnalysis: summary.inputVatAnalysis,
      bankAlerts: alerts.map(serializeBankTxRow),
    });
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/intermediary/receivables') {
    const authCtx = await authenticateOpenApi(request, ['tax:read', 'bank:read'], requireAdmin);
    const scopedApp = resolveScopedAppCode(authCtx, url.searchParams.get('appCode') || '');
    const ledger = await computeIntermediaryReceivables(policy, { appCode: scopedApp });
    sendJson(response, 200, ledger);
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/reports/marketplace-withholding') {
    const authCtx = await authenticateOpenApi(request, ['tax:read'], requireAdmin);
    const scopedApp = resolveScopedAppCode(authCtx, url.searchParams.get('appCode') || '');
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const where = ["(marketplace_vat_withheld > 0 OR marketplace_pit_withheld > 0 OR event_type = 'marketplace.order_settled')"];
    const params = [];
    if (scopedApp) { where.push('LOWER(app_code) = LOWER(?)'); params.push(scopedApp); }
    if (from) { where.push('SUBSTR(occurred_at, 1, 10) >= ?'); params.push(from); }
    if (to) { where.push('SUBSTR(occurred_at, 1, 10) <= ?'); params.push(to); }
    const rows = await db.prepare(`SELECT * FROM tax_hub_events WHERE ${where.join(' AND ')} ORDER BY occurred_at DESC`).all(...params);
    const bySeller = new Map();
    for (const row of rows) {
      const seller = safeJsonParse(row.seller_json, {});
      const key = String(seller.id || seller.taxCode || seller.name || 'unknown');
      const entry = bySeller.get(key) || {
        sellerId: seller.id || key,
        sellerName: seller.name || 'Người bán cá nhân',
        sellerTaxCode: seller.taxCode || '',
        sellerType: seller.type || 'individual',
        categoryCode: row.marketplace_category || 'goods',
        orderCount: 0,
        grossAmount: 0,
        vatWithheld: 0,
        pitWithheld: 0,
        totalWithheld: 0,
        sellerNetAmount: 0,
      };
      entry.orderCount += 1;
      entry.grossAmount += Number(row.gross_amount || 0);
      entry.vatWithheld += Number(row.marketplace_vat_withheld || 0);
      entry.pitWithheld += Number(row.marketplace_pit_withheld || 0);
      entry.totalWithheld += Number(row.marketplace_vat_withheld || 0) + Number(row.marketplace_pit_withheld || 0);
      entry.sellerNetAmount += Number(row.seller_net_amount || 0);
      bySeller.set(key, entry);
    }
    const items = [...bySeller.values()];
    sendJson(response, 200, {
      basis: policy.marketplace.basis,
      period: { from: from || null, to: to || null },
      totals: {
        orderCount: rows.length,
        grossAmount: items.reduce((s, x) => s + x.grossAmount, 0),
        vatWithheld: items.reduce((s, x) => s + x.vatWithheld, 0),
        pitWithheld: items.reduce((s, x) => s + x.pitWithheld, 0),
        totalWithheld: items.reduce((s, x) => s + x.totalWithheld, 0),
      },
      items,
    });
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/reconciliation') {
    const authCtx = await authenticateOpenApi(request, ['tax:read', 'bank:read'], requireAdmin);
    const scopedApp = resolveScopedAppCode(authCtx, url.searchParams.get('appCode') || '');
    const bankOnly = scopedApp
      ? await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'unmatched' AND LOWER(probable_app) = LOWER(?) ORDER BY transaction_date DESC LIMIT 100").all(scopedApp)
      : await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'unmatched' ORDER BY transaction_date DESC LIMIT 100").all();
    const manualReview = scopedApp
      ? await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'needs_manual_review' AND LOWER(probable_app) = LOWER(?) ORDER BY transaction_date DESC LIMIT 100").all(scopedApp)
      : await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'needs_manual_review' ORDER BY transaction_date DESC LIMIT 100").all();
    const eventOnly = scopedApp
      ? await db.prepare("SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND reconcile_status = 'unmatched' AND LOWER(app_code) = LOWER(?) ORDER BY occurred_at DESC LIMIT 100").all(scopedApp)
      : await db.prepare("SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND reconcile_status = 'unmatched' ORDER BY occurred_at DESC LIMIT 100").all();
    const missingEinvoice = scopedApp
      ? await db.prepare(`
        SELECT e.* FROM tax_hub_events e
        LEFT JOIN tax_hub_einvoices i ON i.id = e.einvoice_id
        WHERE LOWER(e.app_code) = LOWER(?)
          AND (e.subtotal_amount + e.vat_amount) > 0
          AND e.business_nature IN ('service_prepayment', 'service_sale', 'admin_real_payment', 'marketplace_settlement')
          AND e.invoice_timing IN ('on_payment', 'on_completion', 'on_settlement', 'on_delivery')
          AND (i.id IS NULL OR i.status NOT IN ('issued', 'voided_draft'))
        ORDER BY e.occurred_at DESC LIMIT 100
      `).all(scopedApp)
      : await db.prepare(`
        SELECT e.* FROM tax_hub_events e
        LEFT JOIN tax_hub_einvoices i ON i.id = e.einvoice_id
        WHERE (e.subtotal_amount + e.vat_amount) > 0
          AND e.business_nature IN ('service_prepayment', 'service_sale', 'admin_real_payment', 'marketplace_settlement')
          AND e.invoice_timing IN ('on_payment', 'on_completion', 'on_settlement', 'on_delivery')
          AND (i.id IS NULL OR i.status NOT IN ('issued', 'voided_draft'))
        ORDER BY e.occurred_at DESC LIMIT 100
      `).all();
    const alerts = scopedApp
      ? await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'out' AND flags_json <> '[]' AND (LOWER(probable_app) = LOWER(?) OR matched_event_id IN (SELECT id FROM tax_hub_events WHERE LOWER(app_code) = LOWER(?))) ORDER BY transaction_date DESC LIMIT 100").all(scopedApp, scopedApp)
      : await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'out' AND flags_json <> '[]' ORDER BY transaction_date DESC LIMIT 100").all();
    const matchedRow = scopedApp
      ? await db.prepare('SELECT COUNT(*) AS c FROM tax_hub_bank_transactions WHERE matched_event_id IN (SELECT id FROM tax_hub_events WHERE LOWER(app_code) = LOWER(?))').get(scopedApp)
      : await db.prepare('SELECT COUNT(*) AS c FROM tax_hub_bank_transactions WHERE matched_event_id IS NOT NULL').get();
    sendJson(response, 200, {
      matchedCount: Number(matchedRow?.c || 0),
      bankOnlyCount: bankOnly.length,
      manualReviewCount: manualReview.length,
      eventOnlyCount: eventOnly.length,
      missingEinvoiceCount: missingEinvoice.length,
      alertCount: alerts.length,
      bankOnly: bankOnly.map(serializeBankTxRow),
      manualReview: manualReview.map(serializeBankTxRow),
      eventOnly: eventOnly.map(serializeEventRow),
      missingEinvoice: missingEinvoice.map(serializeEventRow),
      alerts: alerts.map(serializeBankTxRow),
    });
    return true;
  }

  // ==================== ADMIN-ONLY ENDPOINTS BELOW ====================
  const actor = await requireAdmin(request);

  if (method === 'GET' && resource === '/tax-hub/reports/sources') {
    const report = await taxSourceReport(db, url.searchParams.get('from'), url.searchParams.get('to'));
    sendJson(response, 200, report);
    return true;
  }

  // Policy CRUD
  if (method === 'GET' && resource === '/tax-hub/policy') {
    const versions = await getPolicyVersions();
    sendJson(response, 200, {
      policy,
      versionCount: versions.length,
      versions: versions.map((v) => ({ version: v.version, updatedAt: v.updatedAt, updatedBy: v.updatedBy, note: v.note })),
    });
    return true;
  }

  if (method === 'PUT' && resource === '/tax-hub/policy') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const saved = await savePolicy(body.policy || body, actor.name || actor.email, body.note || '');
    await recordAuditEvent(actor.id, 'tax_hub.policy.update', 'tax_hub', `v${saved.version}`, { version: saved.version, note: saved.note });
    sendJson(response, 200, { policy: saved });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/policy/reset') {
    const saved = await savePolicy(defaultTaxPolicy(), actor.name || actor.email, 'Khôi phục mặc định luật 2025-2026');
    await recordAuditEvent(actor.id, 'tax_hub.policy.reset', 'tax_hub', `v${saved.version}`, {});
    sendJson(response, 200, { policy: saved });
    return true;
  }

  const restoreVerMatch = /^\/tax-hub\/policy\/versions\/(\d+)\/restore$/.exec(resource);
  if (method === 'POST' && restoreVerMatch) {
    const targetVer = Number(restoreVerMatch[1]);
    const versions = await getPolicyVersions();
    const found = versions.find((v) => Number(v.version) === targetVer);
    if (!found?.snapshot) {
      sendJson(response, 404, { message: 'Không tìm thấy phiên bản cấu hình thuế này.' });
      return true;
    }
    const saved = await savePolicy(found.snapshot, actor.name || actor.email, `Khôi phục từ phiên bản v${targetVer}`);
    sendJson(response, 200, { policy: saved });
    return true;
  }

  // App Connectors CRUD
  if (method === 'GET' && resource === '/tax-hub/apps') {
    const rows = await db.prepare('SELECT * FROM tax_hub_apps ORDER BY created_at DESC').all();
    sendJson(response, 200, { data: rows.map(serializeAppRow), availableScopes: TAX_HUB_SCOPES });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/apps') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const appCode = String(body.appCode || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const name = String(body.name || '').trim();
    if (!appCode || !name) {
      sendJson(response, 422, { message: 'Cần nhập mã ứng dụng và tên ứng dụng.' });
      return true;
    }
    const exists = await db.prepare('SELECT id FROM tax_hub_apps WHERE LOWER(app_code) = LOWER(?)').get(appCode);
    if (exists) {
      sendJson(response, 409, { message: `Mã ứng dụng ${appCode} đã tồn tại.` });
      return true;
    }
    const rawKey = `kyk_live_${randomBytes(24).toString('hex')}`;
    const rawWebhookSecret = `whsec_${randomBytes(20).toString('hex')}`;
    const scopes = Array.isArray(body.scopes) && body.scopes.length
      ? body.scopes.filter((s) => TAX_HUB_SCOPES.includes(s))
      : ['commerce:write', 'tax:quote', 'einvoice:issue', 'einvoice:read'];
    const id = randomUUID();
    const ts = nowIso();
    await db.prepare(`INSERT INTO tax_hub_apps (
      id, app_code, name, api_key_hash, api_key_prefix, scopes_json, webhook_url, webhook_secret_enc,
      default_service_code, is_active, last_used_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`)
      .run(
        id, appCode, name, sha256Hex(rawKey), rawKey.slice(0, 16), JSON.stringify(scopes),
        String(body.webhookUrl || '').trim(), rawWebhookSecret,
        String(body.defaultServiceCode || 'HOSTING_SERVER').trim().toUpperCase(), ts, ts
      );
    const created = await db.prepare('SELECT * FROM tax_hub_apps WHERE id = ?').get(id);
    await recordAuditEvent(actor.id, 'tax_hub.app.create', 'tax_hub_apps', id, { appCode, scopes });
    sendJson(response, 201, { app: serializeAppRow(created), apiKey: rawKey, webhookSecret: rawWebhookSecret });
    return true;
  }

  const appRotateMatch = /^\/tax-hub\/apps\/([^/]+)\/rotate-key$/.exec(resource);
  if (method === 'POST' && appRotateMatch) {
    const id = decodeURIComponent(appRotateMatch[1]);
    const existing = await db.prepare('SELECT * FROM tax_hub_apps WHERE id = ?').get(id);
    if (!existing) { sendJson(response, 404, { message: 'Không tìm thấy ứng dụng.' }); return true; }
    const rawKey = `kyk_live_${randomBytes(24).toString('hex')}`;
    const rawWebhookSecret = `whsec_${randomBytes(20).toString('hex')}`;
    await db.prepare('UPDATE tax_hub_apps SET api_key_hash = ?, api_key_prefix = ?, webhook_secret_enc = ?, updated_at = ? WHERE id = ?')
      .run(sha256Hex(rawKey), rawKey.slice(0, 16), rawWebhookSecret, nowIso(), id);
    const updated = await db.prepare('SELECT * FROM tax_hub_apps WHERE id = ?').get(id);
    await recordAuditEvent(actor.id, 'tax_hub.app.rotate_key', 'tax_hub_apps', id, { appCode: existing.app_code });
    sendJson(response, 200, { app: serializeAppRow(updated), apiKey: rawKey, webhookSecret: rawWebhookSecret });
    return true;
  }

  const appItemMatch = /^\/tax-hub\/apps\/([^/]+)$/.exec(resource);
  if (appItemMatch && (method === 'PATCH' || method === 'DELETE')) {
    const id = decodeURIComponent(appItemMatch[1]);
    const existing = await db.prepare('SELECT * FROM tax_hub_apps WHERE id = ?').get(id);
    if (!existing) { sendJson(response, 404, { message: 'Không tìm thấy ứng dụng.' }); return true; }
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM tax_hub_apps WHERE id = ?').run(id);
      await recordAuditEvent(actor.id, 'tax_hub.app.delete', 'tax_hub_apps', id, { appCode: existing.app_code });
      sendJson(response, 200, { deleted: true });
      return true;
    }
    const body = parseJsonOrThrow(await readRawBody(request));
    const nextScopes = Array.isArray(body.scopes)
      ? body.scopes.filter((s) => TAX_HUB_SCOPES.includes(s))
      : safeJsonParse(existing.scopes_json, []);
    await db.prepare(`UPDATE tax_hub_apps SET name = ?, scopes_json = ?, webhook_url = ?, default_service_code = ?, is_active = ?, updated_at = ? WHERE id = ?`)
      .run(
        body.name !== undefined ? String(body.name).trim() || existing.name : existing.name,
        JSON.stringify(nextScopes),
        body.webhookUrl !== undefined ? String(body.webhookUrl).trim() : existing.webhook_url,
        body.defaultServiceCode !== undefined ? String(body.defaultServiceCode).trim().toUpperCase() : existing.default_service_code,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active,
        nowIso(),
        id
      );
    const updated = await db.prepare('SELECT * FROM tax_hub_apps WHERE id = ?').get(id);
    sendJson(response, 200, { app: serializeAppRow(updated) });
    return true;
  }

  // SePay Config & Sync
  if (method === 'GET' && resource === '/integrations/sepay/config') {
    const cfg = await getSePayConfigInternal();
    sendJson(response, 200, { config: sanitizeSePayConfig(cfg) });
    return true;
  }

  if (method === 'PUT' && resource === '/integrations/sepay/config') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const saved = await saveSePayConfig(body);
    await recordAuditEvent(actor.id, 'tax_hub.sepay.config', 'tax_hub', 'sepay', { enabled: saved.enabled, einvoiceEnvironment: saved.einvoiceEnvironment });
    sendJson(response, 200, { config: sanitizeSePayConfig(saved) });
    return true;
  }

  const loadKnownSePayTxKeys = async () => {
    const existingRows = await db.prepare(
      "SELECT provider, provider_tx_id, reference_code FROM tax_hub_bank_transactions WHERE provider = 'sepay' OR reference_code <> ''"
    ).all();
    const knownProviderTxIds = new Set();
    const knownReferenceCodes = new Set();
    for (const r of existingRows) {
      if (r.provider === 'sepay' && r.provider_tx_id) knownProviderTxIds.add(String(r.provider_tx_id).trim());
      if (r.reference_code) knownReferenceCodes.add(String(r.reference_code).trim().toUpperCase());
    }
    return { knownProviderTxIds, knownReferenceCodes };
  };

  if (method === 'POST' && resource === '/integrations/sepay/sync-bank') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const cfg = await getSePayConfigInternal({ strict: true });
    const useIncrementalStop = !body.fullSync && !body.fromDate && !body.toDate;
    const knownKeys = useIncrementalStop ? await loadKnownSePayTxKeys() : null;
    let rows;
    try {
      rows = await fetchSePayBankTransactions({
        apiToken: cfg.bankApiToken,
        baseUrl: cfg.bankBaseUrl,
        bankAccountId: body.bankAccountId || cfg.bankAccountId,
        accountNumber: body.accountNumber || cfg.bankAccountNumber || '',
        fromDate: body.fromDate || '',
        toDate: body.toDate || '',
        transferType: body.transferType || '',
        knownProviderTxIds: knownKeys?.knownProviderTxIds || null,
        knownReferenceCodes: knownKeys?.knownReferenceCodes || null,
        stopWhenPageKnown: Boolean(useIncrementalStop),
      });
    } catch (syncErr) {
      sendJson(response, 400, { message: syncErr instanceof Error ? syncErr.message : 'Không thể đồng bộ giao dịch từ SePay.' });
      return true;
    }
    const stats = await upsertBankTransactions(rows, policy);
    await saveSePayConfig({ lastBankSyncAt: nowIso() });
    sendJson(response, 200, { provider: 'sepay', fetched: rows.length, ...stats });
    return true;
  }

  if (method === 'POST' && resource === '/integrations/sepay/test-einvoice') {
    const cfg = await getSePayConfigInternal({ strict: true });
    const client = createSePayEInvoiceClient({
      environment: cfg.einvoiceEnvironment,
      clientId: cfg.einvoiceClientId,
      clientSecret: cfg.einvoiceClientSecret,
      baseUrl: cfg.einvoiceBaseUrl || undefined,
    });
    const [providers, usage] = await Promise.all([
      client.listProviderAccounts(),
      client.getUsage().catch(() => null),
    ]);
    const providerAccountsList = Array.isArray(providers?.data)
      ? providers.data
      : (Array.isArray(providers?.data?.items) ? providers.data.items : (Array.isArray(providers?.items) ? providers.items : []));
    const activeProviders = providerAccountsList.filter((item) => item?.id && item?.active !== false);
    let updatedConfig = sanitizeSePayConfig(cfg);
    if (!cfg.einvoiceProviderAccountId && activeProviders.length === 1) {
      const saved = await saveSePayConfig({ einvoiceEnabled: true, einvoiceProviderAccountId: activeProviders[0].id });
      updatedConfig = sanitizeSePayConfig(saved);
    }
    sendJson(response, 200, {
      ok: true,
      environment: cfg.einvoiceEnvironment,
      baseUrl: client.baseUrl,
      providerAccounts: providerAccountsList,
      config: updatedConfig,
      usage: usage?.data || null,
    });
    return true;
  }

  // Pay2S Config & Sync
  if (method === 'GET' && resource === '/integrations/pay2s/config') {
    const cfg = await getPay2SConfigInternal();
    sendJson(response, 200, { config: sanitizePay2SConfig(cfg) });
    return true;
  }

  if (method === 'PUT' && resource === '/integrations/pay2s/config') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const saved = await savePay2SConfig(body);
    await recordAuditEvent(actor.id, 'tax_hub.pay2s.config', 'tax_hub', 'pay2s', { enabled: saved.enabled });
    sendJson(response, 200, { config: sanitizePay2SConfig(saved) });
    return true;
  }

  if (method === 'POST' && resource === '/integrations/pay2s/sync-bank') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const cfg = await getPay2SConfigInternal({ strict: true });
    let rows;
    try {
      rows = await fetchPay2SBankTransactions({
        secretKey: cfg.secretKey,
        tokenIsBase64: cfg.tokenIsBase64,
        baseUrl: cfg.baseUrl,
        bankAccounts: body.bankAccounts !== undefined ? body.bankAccounts : cfg.bankAccounts,
        fromDate: body.fromDate || todayVietnamIso().slice(0, 8) + '01',
        toDate: body.toDate || todayVietnamIso(),
      });
    } catch (syncErr) {
      sendJson(response, 400, { message: syncErr instanceof Error ? syncErr.message : 'Không thể đồng bộ giao dịch từ Pay2S.' });
      return true;
    }
    const stats = await upsertBankTransactions(rows, policy);
    await savePay2SConfig({ lastBankSyncAt: nowIso() });
    sendJson(response, 200, { provider: 'pay2s', fetched: rows.length, ...stats });
    return true;
  }

  // Bank Transactions list & Reconcile trigger
  if (method === 'GET' && resource === '/tax-hub/bank-transactions') {
    const where = [];
    const params = [];
    const requestedBankAccountId = String(url.searchParams.get('bankAccountId') || '').trim();
    const requestedAccountNumber = String(url.searchParams.get('accountNumber') || '').trim();
    let selectedBank = null;
    if (requestedBankAccountId) {
      const bankAccounts = await getDecryptedBankAccounts();
      selectedBank = resolveBankAccountSelector(bankAccounts, requestedBankAccountId);
      if (!selectedBank) {
        sendJson(response, 200, { data: [] });
        return true;
      }
      where.push("(bank_account_id = ? OR bank_account_id = '')");
      params.push(selectedBank.id);
    } else if (requestedAccountNumber) {
      const normReq = normalizeBankAccountKey(requestedAccountNumber);
      const digits = requestedAccountNumber.replace(/\D/g, '');
      if (digits.length >= 6 && digits === normReq) {
        where.push('account_number LIKE ?');
        params.push(`%${digits}%`);
      } else {
        where.push('LOWER(TRIM(account_number)) = LOWER(TRIM(?))');
        params.push(requestedAccountNumber);
      }
    }
    if (url.searchParams.get('provider')) { where.push('provider = ?'); params.push(url.searchParams.get('provider')); }
    if (url.searchParams.get('transferType')) { where.push('transfer_type = ?'); params.push(url.searchParams.get('transferType')); }
    if (url.searchParams.get('reconcileStatus')) { where.push('reconcile_status = ?'); params.push(url.searchParams.get('reconcileStatus')); }
    if (url.searchParams.get('from')) { where.push('SUBSTR(transaction_date, 1, 10) >= ?'); params.push(url.searchParams.get('from')); }
    if (url.searchParams.get('to')) { where.push('SUBSTR(transaction_date, 1, 10) <= ?'); params.push(url.searchParams.get('to')); }
    const rawLimit = String(url.searchParams.get('limit') || '150').trim().toLowerCase();
    const limit = rawLimit === 'all' ? 1_000_000 : Math.min(1_000_000, Math.max(1, Number(rawLimit) || 150));
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const fetchedRows = await db.prepare(`SELECT * FROM tax_hub_bank_transactions ${whereSql} ORDER BY transaction_date DESC LIMIT ?`).all(...params, selectedBank ? Math.max(100_000, limit) : limit);
    const rows = selectedBank
      ? fetchedRows.filter((r) => bankTxBelongsToAccount(r, selectedBank)).slice(0, limit)
      : fetchedRows;
    const postedByBankTxId = await loadBankCashVouchers(db);
    sendJson(response, 200, {
      data: rows.map((r) => ({
        ...serializeBankTxRow(r),
        ...extractBankTxExtras(r),
        postedCashCode: postedByBankTxId.get(r.id)?.code || '',
      })),
    });
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/wrong-transfer-refunds') {
    await requireAdmin(request);
    const data = await listWrongTransferRefunds(db);
    sendJson(response, 200, { data });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/bank-transactions') {
    const actor = await requireAdmin(request);
    const body = parseJsonOrThrow(await readRawBody(request));
    const bankAccountId = String(body.bankAccountId || '').trim();
    const transferType = String(body.transferType || '').trim().toLowerCase();
    const amount = Number(body.amount);
    const rawDate = String(body.transactionDate || '').trim().replace('T', ' ');
    const content = String(body.content || '').trim().slice(0, 500);
    const counterpartyName = String(body.counterpartyName || '').trim().slice(0, 200);
    const counterpartyAccount = String(body.counterpartyAccount || '').trim().slice(0, 80);
    const counterpartyBank = String(body.counterpartyBank || '').trim().slice(0, 120);
    const balanceRaw = body.balanceAfter;
    const balanceAfter = (balanceRaw === undefined || balanceRaw === null || String(balanceRaw).trim() === '')
      ? null
      : Number(balanceRaw);

    if (!bankAccountId) {
      sendJson(response, 422, { message: 'Vui lòng chọn tài khoản ngân hàng hoặc trung gian thu hộ.' });
      return true;
    }
    if (!['in', 'out'].includes(transferType)) {
      sendJson(response, 422, { message: 'Loại giao dịch phải là Tiền vào (in) hoặc Tiền ra (out).' });
      return true;
    }
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      sendJson(response, 422, { message: 'Số tiền giao dịch phải là số nguyên dương.' });
      return true;
    }
    if (!/^\d{4}-\d{2}-\d{2}(?: [01]\d|2[0-3])?/.test(rawDate)) {
      sendJson(response, 422, { message: 'Ngày giao dịch không hợp lệ.' });
      return true;
    }
    const datePart = rawDate.slice(0, 10);
    const parsedDateObj = new Date(`${datePart}T00:00:00.000Z`);
    if (Number.isNaN(parsedDateObj.getTime()) || parsedDateObj.toISOString().slice(0, 10) !== datePart) {
      sendJson(response, 422, { message: 'Ngày giao dịch không tồn tại.' });
      return true;
    }
    const timeMatch = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(rawDate);
    const txDateTime = timeMatch
      ? `${datePart} ${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3] || '00'}`
      : `${datePart} 00:00:00`;
    if (datePart > todayVietnamIso()) {
      sendJson(response, 422, { message: 'Không tạo giao dịch sao kê cho ngày tương lai.' });
      return true;
    }
    if (!content) {
      sendJson(response, 422, { message: 'Vui lòng nhập nội dung giao dịch.' });
      return true;
    }
    if (balanceAfter !== null && !Number.isFinite(balanceAfter)) {
      sendJson(response, 422, { message: 'Số dư sau giao dịch không hợp lệ.' });
      return true;
    }

    const bankAccounts = await getDecryptedBankAccounts();
    const selectedBank = resolveBankAccountSelector(bankAccounts, bankAccountId);
    if (!selectedBank) {
      sendJson(response, 404, { message: 'Không tìm thấy tài khoản ngân hàng hoặc trung gian thu hộ.' });
      return true;
    }

    const rawRef = String(body.referenceCode || '').trim().toUpperCase().slice(0, 120);
    const referenceCode = rawRef || `MAN-${datePart.replace(/-/g, '')}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const dupRow = await db.prepare(
      'SELECT id FROM tax_hub_bank_transactions WHERE bank_account_id = ? AND UPPER(TRIM(reference_code)) = ? LIMIT 1',
    ).get(selectedBank.id, referenceCode).catch(() => null);
    if (dupRow) {
      sendJson(response, 409, { message: `Số bút toán "${referenceCode}" đã tồn tại trên tài khoản này.` });
      return true;
    }

    const id = randomUUID();
    const ts = nowIso();
    const rawJsonObj = {
      source: 'manual',
      ...(balanceAfter !== null ? { balance: Math.round(balanceAfter), _statementBalance: Math.round(balanceAfter) } : {}),
      ...(counterpartyName ? { counterAccountName: counterpartyName } : {}),
      ...(counterpartyAccount ? { counterAccountNumber: counterpartyAccount } : {}),
      ...(counterpartyBank ? { counterBankName: counterpartyBank } : {}),
    };
    const providerTxId = `manual-${selectedBank.id.slice(0, 8)}-${referenceCode}-${id.slice(0, 6)}`;
    const initialStatus = transferType === 'out' ? 'expense' : 'unmatched';
    await db.prepare(`INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type,
      amount, reference_code, payment_code, content, probable_app, matched_event_id,
      reconcile_status, flags_json, raw_json, shop_id, created_at, updated_at
    ) VALUES (?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?, '', ?, '', NULL, ?, '[]', ?, '', ?, ?)`)
      .run(
        id,
        selectedBank.id,
        providerTxId,
        selectedBank.bankName || 'Ngân hàng',
        selectedBank.accountNumber || '',
        txDateTime,
        transferType,
        amount,
        referenceCode,
        content,
        initialStatus,
        JSON.stringify(rawJsonObj),
        ts,
        ts,
      );
    const createdRow = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(id);
    if (createdRow && transferType === 'out') {
      await tryAutoConfirmWrongTransferRefunds(db, {
        outBankTx: createdRow,
        postOutCashFn: (tx, actorId, opts) => postBankTransactionToCashLedger(tx, actorId, { bankAccounts, policy, ...opts }),
      }).catch(() => {});
    }
    await recordAuditEvent(actor.id, 'tax_hub.bank_transaction.manual_create', 'tax_hub_bank_transactions', id, {
      bankAccountId: selectedBank.id,
      transferType,
      amount,
      transactionDate: txDateTime,
      referenceCode,
    }).catch(() => {});
    await evaluateContextualAlerts(db, { trigger: 'bank_transaction_manual_create' }).catch(() => {});
    await emitDomainEvent(db, {
      eventType: 'bank.transaction_created',
      entityType: 'bank_transaction',
      entityId: id,
      companyId: selectedBank.companyId || '',
      shopId: '',
      affectedModules: ['bank', 'alerts', 'overviews'],
      payload: { bankAccountId: selectedBank.id, transferType, amount, referenceCode },
      actorId: actor?.id || '',
    }).catch(() => {});
    sendJson(response, 201, {
      data: {
        ...serializeBankTxRow(createdRow),
        ...extractBankTxExtras(createdRow),
        postedCashCode: '',
      },
    });
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/bank-transactions/cash-sync-summary') {
    const requestedAccountId = String(url.searchParams.get('accountId') || '').trim();
    const [bankAccounts, bankRows, postedByBankTxId, sepayCfg, pay2sCfg] = await Promise.all([
      getDecryptedBankAccounts(),
      db.prepare('SELECT id, bank_account_id, account_number, transfer_type, amount, transaction_date FROM tax_hub_bank_transactions').all(),
      loadBankCashVouchers(db),
      getSePayConfigInternal(),
      getPay2SConfigInternal(),
    ]);
    const activeBanks = bankAccounts.filter((b) => b.status === 'Đang hoạt động');

    const summaries = activeBanks.map((bank) => {
      let totalBankTx = 0;
      let postedCount = 0;
      let unpostedCount = 0;
      let unpostedInCount = 0;
      let unpostedOutCount = 0;
      for (const tx of bankRows) {
        if (!bankTxBelongsToAccount(tx, bank)) continue;
        totalBankTx += 1;
        if (postedByBankTxId.has(tx.id)) postedCount += 1;
        else {
          unpostedCount += 1;
          if (tx.transfer_type === 'in') unpostedInCount += 1;
          else unpostedOutCount += 1;
        }
      }
      return {
        id: bank.id,
        bankName: bank.bankName,
        accountNumber: bank.accountNumber,
        accountHolder: bank.accountHolder,
        provider: bank.provider,
        displayName: bank.displayName,
        totalBankTx,
        postedCount,
        unpostedCount,
        unpostedInCount,
        unpostedOutCount,
      };
    });

    const selectedSummary = (requestedAccountId
      ? summaries.find((s) => s.id === requestedAccountId)
      : summaries[0]) || null;

    sendJson(response, 200, {
      bankAccounts: summaries,
      selectedAccount: selectedSummary,
      autoPostCashTransactions: Boolean(sepayCfg.autoPostCashTransactions || pay2sCfg.autoPostCashTransactions),
      sepayAutoPost: Boolean(sepayCfg.autoPostCashTransactions),
      pay2sAutoPost: Boolean(pay2sCfg.autoPostCashTransactions),
    });
    return true;
  }

  const syncGatewayTransactionsForBank = async (selectedBank, dateFrom = '', dateTo = '') => {
    if (!selectedBank) return null;
    try {
      if (selectedBank.provider === 'sepay') {
        const cfg = await getSePayConfigInternal({ strict: true });
        if (cfg.bankApiToken) {
          const useIncrementalStop = !dateFrom && !dateTo;
          const knownKeys = useIncrementalStop ? await loadKnownSePayTxKeys() : null;
          const gwRows = await fetchSePayBankTransactions({
            apiToken: cfg.bankApiToken,
            baseUrl: cfg.bankBaseUrl,
            bankAccountId: cfg.bankAccountId,
            accountNumber: selectedBank.accountNumber || cfg.bankAccountNumber || '',
            fromDate: dateFrom,
            toDate: dateTo,
            knownProviderTxIds: knownKeys?.knownProviderTxIds || null,
            knownReferenceCodes: knownKeys?.knownReferenceCodes || null,
            stopWhenPageKnown: Boolean(useIncrementalStop),
          });
          const stats = await upsertBankTransactions(gwRows, policy);
          await saveSePayConfig({ lastBankSyncAt: nowIso() });
          return { provider: 'sepay', fetched: gwRows.length, ...stats };
        }
      } else if (selectedBank.provider === 'pay2s') {
        const cfg = await getPay2SConfigInternal({ strict: true });
        if (cfg.secretKey) {
          const gwRows = await fetchPay2SBankTransactions({
            secretKey: cfg.secretKey,
            tokenIsBase64: cfg.tokenIsBase64,
            baseUrl: cfg.baseUrl,
            bankAccounts: selectedBank.accountNumber || cfg.bankAccounts || '',
            fromDate: dateFrom || (todayVietnamIso().slice(0, 8) + '01'),
            toDate: dateTo || todayVietnamIso(),
          });
          const stats = await upsertBankTransactions(gwRows, policy);
          await savePay2SConfig({ lastBankSyncAt: nowIso() });
          return { provider: 'pay2s', fetched: gwRows.length, ...stats };
        }
      }
    } catch (gwErr) {
      return { error: gwErr instanceof Error ? gwErr.message : 'Không đồng bộ được sao kê từ API ngân hàng.' };
    }
    return null;
  };

  if (method === 'GET' && resource === '/tax-hub/bank-transactions/unposted-preview') {
    const bankAccountId = String(url.searchParams.get('bankAccountId') || '').trim();
    const dateFrom = String(url.searchParams.get('dateFrom') || '').trim();
    const dateTo = String(url.searchParams.get('dateTo') || '').trim();
    const transferType = String(url.searchParams.get('transferType') || 'all').trim();
    const qRaw = String(url.searchParams.get('q') || '').trim();
    const qNorm = normalizePlainVi(qRaw);
    const qTokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
    const qAmount = parseSearchVndAmount(qRaw);
    const contentQuery = String(url.searchParams.get('contentQuery') || '').trim();
    const contentMode = url.searchParams.get('contentMode') === 'exclude' ? 'exclude' : 'include';
    const counterpartyQuery = normalizePlainVi(url.searchParams.get('counterpartyQuery') || '');
    const invoiceFilter = String(url.searchParams.get('invoiceFilter') || 'all').trim();
    const legalFilter = String(url.searchParams.get('legalFilter') || 'all').trim();
    const sourceFilter = String(url.searchParams.get('sourceFilter') || 'all').trim();
    const categoryFilter = String(url.searchParams.get('categoryFilter') || '').trim();
    const shopIdFilter = String(url.searchParams.get('shopId') || '').trim();
    const sortBy = String(url.searchParams.get('sortBy') || '').trim();
    const parsePositiveAmountParam = (rawVal) => {
      if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') return null;
      const n = Number(rawVal);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const exactAmount = parsePositiveAmountParam(url.searchParams.get('amount'));
    const minAmount = parsePositiveAmountParam(url.searchParams.get('minAmount'));
    const maxAmount = parsePositiveAmountParam(url.searchParams.get('maxAmount'));
    const syncGatewayFirst = url.searchParams.get('syncGatewayFirst') === '1' || url.searchParams.get('syncGatewayFirst') === 'true';
    const hasPageParam = url.searchParams.has('page');
    const page = Math.max(1, Math.floor(Number(url.searchParams.get('page') || 1)) || 1);
    const defaultLimit = hasPageParam ? 20 : 2000;
    const limit = Math.min(100000, Math.max(1, Math.floor(Number(url.searchParams.get('limit') || defaultLimit)) || defaultLimit));

    const bankAccounts = await getDecryptedBankAccounts();
    const activeBanks = bankAccounts.filter((b) => b.status === 'Đang hoạt động');
    const selectedBank = (bankAccountId
      ? resolveBankAccountSelector(bankAccounts, bankAccountId)
      : activeBanks[0] || bankAccounts[0]) || null;

    if (bankAccountId && !selectedBank) {
      const avail = bankAccounts.map((b) => `${b.displayName} [id=${b.id}]`).join(', ');
      sendJson(response, 404, { message: `Không tìm thấy tài khoản ngân hàng "${bankAccountId}". Danh sách hiện có: ${avail || 'trống'}.` });
      return true;
    }

    const gatewaySync = syncGatewayFirst && selectedBank
      ? await syncGatewayTransactionsForBank(selectedBank, dateFrom, dateTo)
      : null;

    const accountingCtx = await loadCashPostingAccountingContext(policy, bankAccounts);
    const [allBankRows, postedVouchers, allInvoices, automationCtx, allShopsRows] = await Promise.all([
      db.prepare('SELECT * FROM tax_hub_bank_transactions ORDER BY transaction_date ASC, created_at ASC').all(),
      loadBankCashVouchers(db),
      db.prepare('SELECT id, reference_code, invoice_number, cqt_code, status, bank_tx_id, cash_transaction_id, shop_id FROM tax_hub_einvoices').all().catch(() => []),
      loadCashAutomationContext(),
      db.prepare('SELECT id, code, name FROM shop_sources').all().catch(() => []),
    ]);
    const shopById = new Map((allShopsRows || []).map((s) => [String(s.id), s]));

    const invoiceByBankTxId = new Map();
    const invoiceByPayCode = new Map();
    for (const inv of allInvoices) {
      if (inv.bank_tx_id && !invoiceByBankTxId.has(inv.bank_tx_id)) invoiceByBankTxId.set(inv.bank_tx_id, inv);
      const refUpper = String(inv.reference_code || '').trim().toUpperCase();
      if (refUpper) {
        for (const tok of refUpper.split(/[^A-Z0-9]+/)) {
          if (tok.length >= 6 && !invoiceByPayCode.has(tok)) invoiceByPayCode.set(tok, inv);
        }
      }
    }

    const matchesContentExpr = (draft) => {
      if (!contentQuery) return true;
      const hay = normalizePlainVi([
        draft.content,
        draft.description,
        draft.paymentCode,
        draft.reference,
        draft.referenceCode,
        draft.invoiceNumber,
        draft.invoiceRef,
        draft.externalIntegrationName,
        draft.externalOrderCode,
        draft.externalServiceName,
        draft.matchedRuleName,
      ].filter(Boolean).join(' '));
      const orGroups = contentQuery.split(/[,;]+/).map((g) => g.trim()).filter(Boolean);
      if (!orGroups.length) return true;
      const hit = orGroups.some((group) => {
        const tokens = group.split(/[\s+]+/).map((t) => t.trim()).filter(Boolean);
        if (!tokens.length) return false;
        return tokens.every((rawToken) => {
          if (rawToken.startsWith('-') && rawToken.length > 1) {
            const neg = normalizePlainVi(rawToken.slice(1));
            return !neg || !hay.includes(neg);
          }
          const pos = normalizePlainVi(rawToken);
          return !pos || hay.includes(pos);
        });
      });
      return contentMode === 'exclude' ? !hit : hit;
    };

    let runningBalance = selectedBank ? (accountingCtx.runningBalances.get(selectedBank.id) || 0) : 0;
    const filteredUnposted = [];
    const categorySet = new Set();
    let totalUnfiltered = 0;
    let unfilteredInCount = 0;
    let unfilteredOutCount = 0;

    for (const row of allBankRows) {
      if (selectedBank && !bankTxBelongsToAccount(row, selectedBank)) continue;
      if (postedVouchers.has(row.id)) continue;

      const payTok = String(row.payment_code || '').trim().toUpperCase();
      const linkedEinvoice = invoiceByBankTxId.get(row.id) || (payTok ? invoiceByPayCode.get(payTok) : null) || null;
      const matchedBank = selectedBank || matchDecryptedBankAccount(bankAccounts, row, '');
      const draftRaw = buildDefaultCashDraftFromBankTx(row, matchedBank, accountingCtx, linkedEinvoice, automationCtx);
      const matchedShop = draftRaw.shopId ? shopById.get(String(draftRaw.shopId)) : null;
      const draft = {
        ...draftRaw,
        shopId: String(draftRaw.shopId || ''),
        shopCode: String(matchedShop?.code || ''),
        shopName: String(matchedShop?.name || ''),
      };

      totalUnfiltered += 1;
      if (row.transfer_type === 'in') unfilteredInCount += 1;
      else unfilteredOutCount += 1;
      if (draft.category) categorySet.add(String(draft.category).trim());

      const delta = row.transfer_type === 'in' ? draft.amount : -draft.amount;
      const projectedBalanceAfter = runningBalance + delta;
      runningBalance = projectedBalanceAfter;

      const txDate = String(row.transaction_date || '').slice(0, 10);
      if (dateFrom && txDate < dateFrom) continue;
      if (dateTo && txDate > dateTo) continue;
      if (transferType === 'in' && row.transfer_type !== 'in') continue;
      if (transferType === 'out' && row.transfer_type !== 'out') continue;

      if (exactAmount !== null && Number.isFinite(exactAmount) && draft.amount !== Math.round(Math.abs(exactAmount))) continue;
      if (minAmount !== null && Number.isFinite(minAmount) && draft.amount < minAmount) continue;
      if (maxAmount !== null && Number.isFinite(maxAmount) && draft.amount > maxAmount) continue;

      if (qNorm) {
        const amountMatched = qAmount !== null && draft.amount === qAmount;
        const hay = normalizePlainVi(`${draft.paymentCode} ${draft.referenceCode} ${draft.recipientOrPayer} ${draft.content} ${draft.description} ${draft.category} ${draft.date} ${draft.amount} ${draft.invoiceNumber} ${draft.invoiceRef} ${draft.shopCode || ''} ${draft.shopName || ''} ${draft.externalIntegrationName || ''} ${draft.externalOrderCode || ''} ${draft.matchedRuleName || ''}`);
        const textMatched = hay.includes(qNorm) || (qTokens.length > 0 && qTokens.every((t) => hay.includes(t)));
        if (!amountMatched && !textMatched) continue;
      }

      if (shopIdFilter) {
        if (shopIdFilter === '__none__' && draft.shopId) continue;
        if (shopIdFilter !== '__none__' && draft.shopId !== shopIdFilter) continue;
      }

      if (!matchesContentExpr(draft)) continue;

      if (counterpartyQuery) {
        const partyHay = normalizePlainVi(`${draft.recipientOrPayer || ''} ${draft.payerName || ''}`);
        if (!partyHay.includes(counterpartyQuery)) continue;
      }

      if (invoiceFilter === 'has_invoice' && !draft.invoiceNumber) continue;
      if (invoiceFilter === 'issued_without_cash' && !draft.issuedWithoutCash) continue;
      if (invoiceFilter === 'no_invoice' && Boolean(draft.invoiceNumber)) continue;

      if (sourceFilter === 'external_web' && draft.matchedBy !== 'external_web') continue;
      if (sourceFilter === 'shop_payment_code' && draft.matchedBy !== 'shop_payment_code') continue;
      if (sourceFilter === 'auto_rule' && draft.matchedBy !== 'auto_rule') continue;
      if (sourceFilter === 'default' && draft.matchedBy && draft.matchedBy !== 'default') continue;

      if (categoryFilter && String(draft.category || '').trim() !== categoryFilter) continue;

      const legal = validateBankCashItemLaw(row, draft, accountingCtx, { projectedBalanceAfter, matchedBank });
      if (legalFilter === 'valid' && !legal.ok) continue;
      if (legalFilter === 'invalid' && legal.ok) continue;

      filteredUnposted.push({
        ...draft,
        bankAccountId: matchedBank?.id || '',
        bankAccountName: matchedBank?.displayName || `${row.bank_brand || 'Ngân hàng'} (${row.account_number || ''})`,
        projectedBalanceAfter,
        legalOk: legal.ok,
        legalErrors: legal.errors,
      });
    }

    if (sortBy) {
      filteredUnposted.sort((a, b) => {
        switch (sortBy) {
          case 'date_asc':
            return String(a.date || '').localeCompare(String(b.date || '')) || String(a.bankTxId).localeCompare(String(b.bankTxId));
          case 'date_desc':
            return String(b.date || '').localeCompare(String(a.date || '')) || String(b.bankTxId).localeCompare(String(a.bankTxId));
          case 'amount_desc':
            return Number(b.amount || 0) - Number(a.amount || 0) || String(b.date || '').localeCompare(String(a.date || ''));
          case 'amount_asc':
            return Number(a.amount || 0) - Number(b.amount || 0) || String(b.date || '').localeCompare(String(a.date || ''));
          case 'content_asc':
            return normalizePlainVi(a.content || a.description).localeCompare(normalizePlainVi(b.content || b.description));
          default:
            return 0;
        }
      });
    }

    const byCatMap = new Map();
    let totalInCount = 0;
    let totalInVnd = 0;
    let totalOutCount = 0;
    let totalOutVnd = 0;
    for (const it of filteredUnposted) {
      if (it.transferType === 'in') {
        totalInCount += 1;
        totalInVnd += it.amount;
      } else {
        totalOutCount += 1;
        totalOutVnd += it.amount;
      }
      const catKey = `${it.transferType}|${it.category}|${it.creditAccount}|${it.debitAccount}`;
      const bucket = byCatMap.get(catKey) || {
        transferType: it.transferType,
        voucherType: it.voucherType,
        category: it.category,
        debitAccount: it.debitAccount,
        creditAccount: it.creditAccount,
        count: 0,
        totalVnd: 0,
      };
      bucket.count += 1;
      bucket.totalVnd += it.amount;
      byCatMap.set(catKey, bucket);
    }

    const totalUnposted = filteredUnposted.length;
    const totalPages = Math.max(1, Math.ceil(totalUnposted / limit));
    const safePage = hasPageParam ? Math.min(page, totalPages) : 1;
    const offset = hasPageParam ? (safePage - 1) * limit : 0;
    const items = filteredUnposted.slice(offset, offset + limit);

    const matchedWebCount = filteredUnposted.filter((it) => it.matchedBy === 'external_web').length;
    const matchedShopPaymentCodeCount = filteredUnposted.filter((it) => it.matchedBy === 'shop_payment_code').length;
    const matchedRuleCount = filteredUnposted.filter((it) => it.matchedBy === 'auto_rule').length;

    sendJson(response, 200, {
      bankAccount: selectedBank ? {
        id: selectedBank.id,
        bankName: selectedBank.bankName,
        accountNumber: selectedBank.accountNumber,
        displayName: selectedBank.displayName,
        ledgerAccountCode: selectedBank.ledgerAccountCode,
        openingBalance: selectedBank.openingBalance,
        currentBalance: accountingCtx.runningBalances.get(selectedBank.id) || 0,
      } : null,
      accountingContext: {
        regime: accountingCtx.regime,
        regimeName: accountingCtx.regimeName,
        chartSource: accountingCtx.chartSource,
        validPostingOptions: accountingCtx.validPostingOptions,
      },
      automationSummary: {
        usingBuiltInFallback: automationCtx.totalRulesCount === 0,
        activeRulesCount: automationCtx.activeRules.length,
        activeIntegrationsCount: [...automationCtx.integrationById.values()].filter((i) => Number(i.is_active) === 1).length,
        matchedWebCount,
        matchedShopPaymentCodeCount,
        matchedRuleCount,
      },
      gatewaySync,
      totalUnposted,
      totalUnfiltered,
      availableCategories: Array.from(categorySet),
      pagination: {
        page: safePage,
        pageSize: limit,
        total: totalUnposted,
        totalPages,
      },
      summary: {
        totalInCount,
        totalInVnd,
        totalOutCount,
        totalOutVnd,
        unfilteredInCount,
        unfilteredOutCount,
        byCategory: Array.from(byCatMap.values()).sort((a, b) => b.totalVnd - a.totalVnd),
      },
      items,
    });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/bank-transactions/post-to-cash') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const bankAccountId = String(body.bankAccountId || '').trim();
    const customItems = Array.isArray(body.items) ? body.items : null;
    const ids = Array.isArray(body.ids) ? body.ids.map(v => String(v || '').trim()) : [];
    const selectedIds = customItems ? customItems.map(item => String(item?.bankTxId || '').trim()) : ids;
    if (body.items !== undefined || body.ids !== undefined) {
      if ((body.items !== undefined && body.ids !== undefined) || (body.items !== undefined && !customItems)
        || !selectedIds.length || selectedIds.length > 10000 || selectedIds.includes('')
        || new Set(selectedIds).size !== selectedIds.length) {
        sendJson(response, 422, { message: 'Chọn từ 1 đến 10.000 giao dịch hợp lệ, không trùng mã.' });
        return true;
      }
    } else if (!bankAccountId && !String(body.accountNumber || '').trim()) {
      sendJson(response, 422, { message: 'Chọn giao dịch hoặc tài khoản ngân hàng cần ghi thu chi.' });
      return true;
    }
    const dateFrom = String(body.dateFrom || '').trim();
    const dateTo = String(body.dateTo || '').trim();
    if ((dateFrom && !isCalendarDate(dateFrom)) || (dateTo && !isCalendarDate(dateTo)) || (dateFrom && dateTo && dateFrom > dateTo)) {
      sendJson(response, 422, { message: 'Khoảng ngày sao kê không hợp lệ.' });
      return true;
    }
    const skipAutoDraftGlobal = body.skipAutoDraftEInvoice === true || body.createInvoiceDraft === false;
    const bankAccounts = await getDecryptedBankAccounts();
    const selectedNumber = normalizeBankAccountKey(body.accountNumber || '');
    const bankMatches = bankAccounts.filter(bank => bankAccountId
      ? bank.id === bankAccountId
      : selectedNumber && bank.normalizedKey === selectedNumber);
    const selectedBank = bankMatches.length === 1 ? bankMatches[0] : null;
    if ((bankAccountId || body.accountNumber) && (!selectedBank || selectedBank.status !== 'Đang hoạt động'
      || (selectedNumber && selectedBank.normalizedKey !== selectedNumber))) {
      sendJson(response, 422, { message: 'Tài khoản ngân hàng cần xác định duy nhất, khớp số tài khoản và đang hoạt động.' });
      return true;
    }

    const gatewaySync = body.syncGatewayFirst && selectedBank
      ? await syncGatewayTransactionsForBank(selectedBank, dateFrom, dateTo)
      : null;

    const accountingCtx = await loadCashPostingAccountingContext(policy, bankAccounts);
    const automationCtx = await loadCashAutomationContext();

    const finishPosting = async (results, postedCount, skippedCount) => {
      const rejected = results.filter(row => !row.ok);
      if (!rejected.length && typeof body.autoPostCashTransactions === 'boolean') {
        const targetAuto = Boolean(body.autoPostCashTransactions);
        if (selectedBank?.provider === 'pay2s') {
          await savePay2SConfig({ autoPostCashTransactions: targetAuto });
        } else if (selectedBank?.provider === 'sepay') {
          await saveSePayConfig({ autoPostCashTransactions: targetAuto });
        } else {
          await Promise.all([
            saveSePayConfig({ autoPostCashTransactions: targetAuto }),
            savePay2SConfig({ autoPostCashTransactions: targetAuto }),
          ]);
        }
      }

      const einvoiceLedgerSync = results.some(row => row.ok && !row.skipped && row.status === 'Đã hoàn thành')
        ? await syncEInvoicesToGeneralLedger({
            actorId: actor.id, actorName: actor.name || actor.email || 'Hệ thống Thu chi', policy, accountingCtx,
          })
        : null;
      const summary = {
        postedCount, skippedCount, einvoiceLedgerSync,
        draftEInvoiceCreatedCount: results.filter(r => r.draftEInvoiceCreated).length,
        salesDocCreatedCount: results.filter(r => r.salesDocCreated).length,
        draftSkippedMissingShopCount: results.filter(r => r.draftSkippedReason === 'missing_revenue_source').length,
      };
      await recordAuditEvent(actor.id, customItems ? 'tax_hub.bank_tx.post_to_cash_batch' : 'tax_hub.bank_tx.post_to_cash',
        'finance_cash_transactions', selectedBank?.id || 'batch', {
          ...summary, bankAccountId: selectedBank?.id || '', requestedCount: results.length,
          rejectedCount: rejected.length, regime: accountingCtx.regime, autoPostCashTransactions: body.autoPostCashTransactions,
        });
      const payload = { ...summary, results, gatewaySync };
      if (rejected.length) {
        payload.message = `Đã ghi ${postedCount} phiếu, bỏ qua ${skippedCount} giao dịch đã có phiếu. ${rejected.length} giao dịch bị từ chối. ${rejected[0].errors?.join(' ') || 'Vui lòng kiểm tra lại sao kê.'}`;
      }
      sendJson(response, rejected.length ? 422 : 200, payload);
      return true;
    };

    if (customItems) {
      const placeholders = selectedIds.map(() => '?').join(',');
      const bankRows = await db.prepare(`SELECT * FROM tax_hub_bank_transactions WHERE id IN (${placeholders}) ORDER BY transaction_date ASC, created_at ASC`).all(...selectedIds);
      const bankRowById = new Map(bankRows.map((r) => [r.id, r]));
      const existingByBankTxId = await loadBankCashVouchers(db);

      const itemByTxId = new Map(customItems.map((item, index) => [selectedIds[index], item]));
      const orderedWork = [];
      const violations = [];
      const simBalances = new Map(accountingCtx.runningBalances);

      // Process in chronological bank-statement order to verify running balances legally
      for (const bankRow of bankRows) {
        const override = itemByTxId.get(bankRow.id);
        if (!override) continue;
        if (existingByBankTxId.has(bankRow.id)) {
          orderedWork.push({ bankRow, override, alreadyExists: existingByBankTxId.get(bankRow.id) });
          continue;
        }
        const matchedBank = matchDecryptedBankAccount(bankAccounts, bankRow, selectedBank?.id || '');
        const bankKey = matchedBank?.id || '__unmatched__';
        const baseDraft = buildDefaultCashDraftFromBankTx(bankRow, matchedBank, accountingCtx, null, automationCtx);
        const mergedDraft = {
          ...baseDraft,
          ...override,
          status: override.status || body.defaultStatus || 'Đã hoàn thành',
        };
        const currentBal = simBalances.has(bankKey) ? simBalances.get(bankKey) : null;
        const delta = bankRow.transfer_type === 'in' ? Math.round(Math.abs(Number(bankRow.amount || 0))) : -Math.round(Math.abs(Number(bankRow.amount || 0)));
        const projectedBalanceAfter = currentBal !== null ? (mergedDraft.status === 'Đã hoàn thành' ? currentBal + delta : currentBal) : null;
        const legal = validateBankCashItemLaw(bankRow, mergedDraft, accountingCtx, { projectedBalanceAfter, matchedBank });
        if (!legal.ok) {
          violations.push({
            bankTxId: bankRow.id,
            reference: mergedDraft.reference || bankRow.payment_code || bankRow.reference_code,
            date: mergedDraft.date,
            errors: legal.errors,
          });
          continue;
        }
        if (currentBal !== null && mergedDraft.status === 'Đã hoàn thành') {
          simBalances.set(bankKey, currentBal + delta);
        }
        orderedWork.push({ bankRow, override: mergedDraft, projectedBalanceAfter });
      }

      for (const reqId of selectedIds) {
        if (!bankRowById.has(reqId)) {
          violations.push({ bankTxId: reqId, reference: reqId, date: '', errors: ['Không tìm thấy giao dịch ngân hàng tương ứng.'] });
        }
      }

      if (violations.length > 0) {
        sendJson(response, 422, {
          message: `Có ${violations.length} dòng chưa đạt kiểm tra luật kế toán: ${violations[0].errors.join(' ')}`,
          violations: violations.slice(0, 50),
        });
        return true;
      }

      let postedCount = 0;
      let skippedCount = 0;
      const results = [];
      for (const work of orderedWork) {
        if (work.alreadyExists) {
          skippedCount += 1;
          results.push({ id: work.bankRow.id, ok: true, skipped: true, idCash: work.alreadyExists.id, code: work.alreadyExists.code });
          continue;
        }
        const res = await postBankTransactionToCashLedger(work.bankRow, actor.id, {
          bankAccounts,
          preferredBankAccountId: selectedBank?.id || '',
          accountingCtx,
          automationCtx,
          itemOverride: work.override,
          projectedBalanceAfter: work.projectedBalanceAfter,
          actorName: actor.name || actor.email || 'Hệ thống Thu chi',
          policy,
          autoCreateDraftEInvoice: skipAutoDraftGlobal ? false : undefined,
        });
        if (res.ok && !res.skipped) postedCount += 1;
        else if (res.skipped) skippedCount += 1;
        results.push({ id: work.bankRow.id, ...res });
      }

      return finishPosting(results, postedCount, skippedCount);
    }

    const defaultLimit = selectedBank ? 5000 : 1000;
    const limit = Math.min(100000, Math.max(1, Number(body.limit || defaultLimit)));
    let rows = [];
    if (ids.length > 0) {
      const ph = ids.map(() => '?').join(',');
      rows = await db.prepare(`SELECT * FROM tax_hub_bank_transactions WHERE id IN (${ph}) ORDER BY transaction_date ASC, created_at ASC`).all(...ids);
      if (rows.length !== ids.length || (selectedBank && rows.some(row => !bankTxBelongsToAccount(row, selectedBank)))) {
        sendJson(response, 422, { message: 'Có giao dịch không tồn tại hoặc không thuộc tài khoản đã chọn.' });
        return true;
      }
    } else {
      const where = [];
      const params = [];
      if (dateFrom) {
        where.push('SUBSTR(transaction_date, 1, 10) >= ?');
        params.push(dateFrom);
      }
      if (dateTo) {
        where.push('SUBSTR(transaction_date, 1, 10) <= ?');
        params.push(dateTo);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const fetchedRows = await db.prepare(`SELECT * FROM tax_hub_bank_transactions ${whereSql} ORDER BY transaction_date ASC, created_at ASC`).all(...params);
      rows = fetchedRows.filter(r => bankTxBelongsToAccount(r, selectedBank)).slice(0, limit);
    }

    let postedCount = 0;
    let skippedCount = 0;
    const results = [];
    const simBalances = new Map(accountingCtx.runningBalances);
    for (const r of rows) {
      const matchedBank = matchDecryptedBankAccount(bankAccounts, r, selectedBank?.id || '');
      const bankKey = matchedBank?.id || '__unmatched__';
      const curBal = simBalances.has(bankKey) ? simBalances.get(bankKey) : null;
      const amt = Math.round(Math.abs(Number(r.amount || 0)));
      const delta = r.transfer_type === 'in' ? amt : -amt;
      const projectedBalanceAfter = curBal !== null ? curBal + delta : null;
      const res = await postBankTransactionToCashLedger(r, actor.id, {
        bankAccounts,
        preferredBankAccountId: selectedBank?.id || '',
        accountingCtx,
        automationCtx,
        projectedBalanceAfter,
        actorName: actor.name || actor.email || 'Hệ thống Thu chi',
        policy,
        autoCreateDraftEInvoice: skipAutoDraftGlobal ? false : undefined,
        itemOverride: body.defaultStatus ? { status: body.defaultStatus } : undefined,
      });
      if (res.ok && !res.skipped) {
        postedCount += 1;
        if (curBal !== null && res.status === 'Đã hoàn thành') {
          simBalances.set(bankKey, curBal + delta);
        }
      } else if (res.skipped) skippedCount += 1;
      results.push({ id: r.id, ...res });
    }
    return finishPosting(results, postedCount, skippedCount);
  }

  if (method === 'POST' && resource === '/tax-hub/bank-transactions/import-statement') {
    const body = parseJsonOrThrow(await readRawBody(request, 12 * 1024 * 1024));
    const bankAccountId = String(body.bankAccountId || '').trim();
    const dryRun = Boolean(body.dryRun);
    // Nhap sao ke chi dong bo giao dich ngan hang va bo qua dong da ton tai; tuyet doi khong tu dong tao phieu Thu chi hay So Cai.
    const autoPostToCash = false;
    const defaultStatus = 'Đã hoàn thành';
    const rawLines = Array.isArray(body.lines) ? body.lines.slice(0, 5000) : [];
    const bankAccounts = await getDecryptedBankAccounts();
    const selectedBank = bankAccountId ? bankAccounts.find((b) => b.id === bankAccountId) || null : null;
    if (!selectedBank) {
      sendJson(response, 404, { message: 'Không tìm thấy tài khoản ngân hàng đã chọn.' });
      return true;
    }
    if (!rawLines.length) {
      sendJson(response, 422, { message: 'Danh sách giao dịch sao kê trống.' });
      return true;
    }

    const [syncLinks, allBankTxs, cashRows] = await Promise.all([
      db.prepare("SELECT * FROM document_links WHERE status = 'active' AND link_type = 'bank_to_cash_sync'").all(),
      db.prepare('SELECT * FROM tax_hub_bank_transactions').all(),
      db.prepare("SELECT id, code, transaction_type, amount, transaction_date, reference, source_document, source_account_id, note, status FROM finance_cash_transactions WHERE status <> 'Đã hủy'").all(),
    ]);

    const accountBankTxs = allBankTxs.filter((r) => bankTxBelongsToAccount(r, selectedBank));
    const bankByRef = new Map();
    const bankByProvId = new Map();
    const bankByDateTypeAmt = new Map();
    for (const r of accountBankTxs) {
      const refNorm = normalizeBankRef(r.reference_code);
      if (refNorm.length >= 4 && !bankByRef.has(refNorm)) bankByRef.set(refNorm, r);
      const provNorm = normalizeBankRef(r.provider_tx_id);
      if (provNorm.length >= 4 && !bankByProvId.has(provNorm)) bankByProvId.set(provNorm, r);
      const bucketKey = `${String(r.transaction_date || '').slice(0, 10)}|${r.transfer_type}|${Math.round(Math.abs(Number(r.amount || 0)))}`;
      const bucket = bankByDateTypeAmt.get(bucketKey) || [];
      bucket.push(r);
      bankByDateTypeAmt.set(bucketKey, bucket);
    }

    const { cashByBankTxId, cashToBankMap } = indexBankCashVouchers(cashRows, syncLinks);
    const cashByRefTypeAmt = new Map();
    const cashByDateTypeAmt = new Map();
    for (const c of cashRows) {
      if (cashToBankMap.has(c.id)) continue;
      if (c.source_account_id && c.source_account_id !== selectedBank.id) continue;
      const amt = Math.round(Math.abs(Number(c.amount || 0)));
      const cRefNorm = normalizeBankRef(c.reference);
      if (cRefNorm.length >= 4) {
        const k = `${cRefNorm}|${c.transaction_type}|${amt}`;
        if (!cashByRefTypeAmt.has(k)) cashByRefTypeAmt.set(k, c);
      }
      const dKey = `${String(c.transaction_date || '').slice(0, 10)}|${c.transaction_type}|${amt}`;
      const arr = cashByDateTypeAmt.get(dKey) || [];
      arr.push(c);
      cashByDateTypeAmt.set(dKey, arr);
    }

    const indexed = rawLines.map((line, originalIndex) => {
      const txDate = String(line?.transactionDate || '').slice(0, 10);
      const sortKey = String(line?.transactionDateTime || txDate).trim();
      return { line, originalIndex, txDate, sortKey };
    });
    const isDescendingFile = indexed.length > 1 && indexed[0].sortKey > indexed[indexed.length - 1].sortKey;
    indexed.sort((a, b) => {
      const cmp = a.sortKey.localeCompare(b.sortKey);
      if (cmp !== 0) return cmp;
      return isDescendingFile ? (b.originalIndex - a.originalIndex) : (a.originalIndex - b.originalIndex);
    });

    const seenBatchRefs = new Set();
    const seenBatchNoRefKeys = new Set();
    const lineStatuses = {};
    const parsedWork = [];

    for (const entry of indexed) {
      const { line, originalIndex, txDate, sortKey } = entry;
      const lineKey = String(line?.key || `row-${line?.rowNumber || originalIndex + 1}`);
      const direction = line?.direction === 'Chi' ? 'Chi' : 'Thu';
      const transferType = direction === 'Chi' ? 'out' : 'in';
      const txType = direction;
      const amount = Math.round(Math.abs(Number(line?.amount || 0)));
      const contentText = String(line?.description || '').trim();
      const counterpartyText = String(line?.counterparty || '').trim();
      const counterpartyAccText = String(line?.counterpartyAccount || '').trim();
      const refRaw = String(line?.reference || line?.transactionId || '').trim();
      const refNorm = normalizeBankRef(refRaw);
      const txIdNorm = normalizeBankRef(line?.transactionId);
      const lineBalance = (line?.balance !== undefined && line?.balance !== null && Number.isFinite(Number(line.balance)))
        ? Number(line.balance)
        : null;

      if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate) || amount <= 0) {
        lineStatuses[lineKey] = { status: 'invalid', alreadySynced: false, alreadyPostedCash: false, reason: 'Ngày hoặc số tiền không hợp lệ.' };
        continue;
      }

      const cls = classifyBankTransaction({
        content: contentText,
        paymentCode: String(line?.paymentCode || '').trim(),
        transferType,
        amount,
        transactionDate: txDate,
      }, policy);
      let paymentCode = String(line?.paymentCode || cls.matchedCode || '').trim().toUpperCase();
      const normIncomingContent = normalizeBankContent(contentText);

      // 1. Check intra-batch duplicates
      let batchDuplicate = false;
      if (refNorm.length >= 4) {
        if (seenBatchRefs.has(refNorm)) batchDuplicate = true;
        else seenBatchRefs.add(refNorm);
      } else {
        const noRefKey = `${sortKey}|${transferType}|${amount}|${normIncomingContent}`;
        if (seenBatchNoRefKeys.has(noRefKey)) batchDuplicate = true;
        else seenBatchNoRefKeys.add(noRefKey);
      }
      if (batchDuplicate) {
        lineStatuses[lineKey] = {
          status: 'duplicate_in_file',
          alreadySynced: true,
          alreadyPostedCash: true,
          matchedRef: refRaw,
          paymentCode,
        };
        parsedWork.push({ lineKey, kind: 'duplicate_in_file', txDate, sortKey, transferType, amount, lineBalance, refRaw });
        continue;
      }

      // 2. Check already synced in tax_hub_bank_transactions
      let matchedBank = null;
      const refCand = (refNorm.length >= 4 ? (bankByRef.get(refNorm) || bankByProvId.get(refNorm)) : null)
        || (txIdNorm.length >= 4 ? (bankByRef.get(txIdNorm) || bankByProvId.get(txIdNorm)) : null);
      if (refCand && refCand.transfer_type === transferType && Math.round(Number(refCand.amount || 0)) === amount) {
        matchedBank = refCand;
      }
      if (!matchedBank) {
        const cands = bankByDateTypeAmt.get(`${txDate}|${transferType}|${amount}`) || [];
        for (const cand of cands) {
          const candCode = normalizeBankRef(cand.payment_code);
          if (paymentCode && candCode && normalizeBankRef(paymentCode) === candCode) {
            matchedBank = cand;
            break;
          }
          const candContent = normalizeBankContent(cand.content);
          if (normIncomingContent.length >= 8 && candContent.length >= 8 && (
            normIncomingContent === candContent
            || (normIncomingContent.length >= 12 && candContent.includes(normIncomingContent))
            || (candContent.length >= 12 && normIncomingContent.includes(candContent))
          )) {
            matchedBank = cand;
            break;
          }
        }
      }

      // 3. Check already recorded in finance_cash_transactions
      let matchedCash = matchedBank ? (cashByBankTxId.get(matchedBank.id) || null) : null;
      if (!matchedCash && refNorm.length >= 4) {
        matchedCash = cashByRefTypeAmt.get(`${refNorm}|${txType}|${amount}`) || null;
      }
      if (!matchedCash && paymentCode) {
        matchedCash = cashByRefTypeAmt.get(`${normalizeBankRef(paymentCode)}|${txType}|${amount}`) || null;
      }
      if (!matchedCash) {
        const cashCands = cashByDateTypeAmt.get(`${txDate}|${txType}|${amount}`) || [];
        for (const cc of cashCands) {
          const ccNote = normalizeBankContent(cc.note);
          const ccRef = normalizeBankRef(cc.reference);
          if ((refNorm.length >= 4 && ccRef === refNorm)
            || (paymentCode && ccRef === normalizeBankRef(paymentCode))
            || (normIncomingContent.length >= 8 && ccNote.length >= 8 && (ccNote === normIncomingContent || ccNote.includes(normIncomingContent) || normIncomingContent.includes(ccNote)))) {
            matchedCash = cc;
            break;
          }
        }
      }

      parsedWork.push({
        lineKey,
        kind: matchedBank ? 'existing_bank' : 'new_bank',
        matchedBank,
        matchedCash,
        txDate,
        txDateTime: sortKey.length > 10 ? sortKey : `${txDate} 00:00:00`,
        transferType,
        amount,
        lineBalance,
        refRaw,
        refNorm,
        contentText,
        counterpartyText,
        counterpartyAccText,
        cls,
        paymentCode,
        rowNumber: Number(line?.rowNumber || originalIndex + 1),
      });

      lineStatuses[lineKey] = {
        status: matchedBank ? 'already_synced' : (matchedCash ? 'new_bank_cash_exists' : 'new'),
        alreadySynced: Boolean(matchedBank),
        alreadyPostedCash: Boolean(matchedCash),
        matchedBankTxId: matchedBank?.id || '',
        matchedCashCode: matchedCash?.code || '',
        matchedRef: matchedBank?.reference_code || refRaw,
        paymentCode,
      };
    }

    // Build chronological running balance map over all known bank txs + new statement lines
    const newChronItems = parsedWork.filter((w) => w.kind === 'new_bank');
    const existingBankLineKeyByTxId = new Map();
    for (const w of parsedWork) {
      if (w.kind === 'existing_bank' && w.matchedBank?.id && !existingBankLineKeyByTxId.has(w.matchedBank.id)) {
        existingBankLineKeyByTxId.set(w.matchedBank.id, w.lineKey);
      }
    }
    const combinedChron = [
      ...accountBankTxs.map((r) => ({
        sortKey: String(r.transaction_date || ''),
        delta: r.transfer_type === 'in' ? Math.round(Number(r.amount || 0)) : -Math.round(Number(r.amount || 0)),
        explicitBalance: (() => {
          const ex = extractBankTxExtras(r);
          return ex.balanceAfter !== null && Number.isFinite(ex.balanceAfter) ? Math.round(ex.balanceAfter) : null;
        })(),
        refKey: existingBankLineKeyByTxId.get(r.id) || '',
      })),
      ...newChronItems.map((w) => ({
        sortKey: w.txDateTime,
        delta: w.transferType === 'in' ? w.amount : -w.amount,
        explicitBalance: w.lineBalance !== null && Number.isFinite(w.lineBalance) ? Math.round(w.lineBalance) : null,
        refKey: w.lineKey,
      })),
    ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    const openingBalanceBase = Math.round(Number(body.openingBalance ?? selectedBank.openingBalance ?? 0));
    let runningChron = openingBalanceBase;
    const projectedBalanceByLineKey = new Map();
    for (const c of combinedChron) {
      if (c.explicitBalance !== null) {
        runningChron = c.explicitBalance;
      } else {
        runningChron += c.delta;
      }
      if (c.refKey) projectedBalanceByLineKey.set(c.refKey, runningChron);
    }
    for (const w of parsedWork) {
      if (lineStatuses[w.lineKey]) {
        const bal = w.lineBalance !== null && Number.isFinite(w.lineBalance)
          ? Math.round(w.lineBalance)
          : (projectedBalanceByLineKey.get(w.lineKey) ?? null);
        lineStatuses[w.lineKey].projectedBalance = bal;
      }
    }

    if (dryRun) {
      const skippedAlreadySyncedCount = parsedWork.filter((w) => w.kind === 'existing_bank' || w.kind === 'duplicate_in_file').length;
      const newBankCount = newChronItems.length;
      const alreadyInCashCount = parsedWork.filter((w) => w.kind !== 'duplicate_in_file' && Boolean(w.matchedCash)).length;
      const willPostToCashCount = autoPostToCash
        ? parsedWork.filter((w) => (w.kind === 'new_bank' || w.kind === 'existing_bank') && !w.matchedCash).length
        : 0;
      sendJson(response, 200, {
        dryRun: true,
        totalLines: rawLines.length,
        validLines: parsedWork.filter((w) => w.kind !== 'duplicate_in_file').length,
        newBankCount,
        skippedAlreadySyncedCount,
        alreadyInCashCount,
        willPostToCashCount,
        openingBalanceBase,
        estimatedNewBalance: runningChron,
        statementClosingBalance: body.closingBalance ?? null,
        lineStatuses,
      });
      return true;
    }

    const accountingCtx = autoPostToCash
      ? await loadCashPostingAccountingContext(policy, bankAccounts)
      : null;
    let insertedBankCount = 0;
    const insertedBankIds = [];
    let skippedAlreadySyncedCount = 0;
    let postedCashCount = 0;
    let skippedCashCount = 0;
    let failedCashCount = 0;
    let matchedEventCount = 0;
    let enrichedExistingCount = 0;
    let autoRefundConfirmedCount = 0;
    const ts = nowIso();

    const [activeShopsForStmt, activeProductsForStmt] = await Promise.all([
      db.prepare("SELECT * FROM shop_sources WHERE status = 'active' ORDER BY created_at ASC").all().catch(() => []),
      db.prepare("SELECT * FROM shop_source_products WHERE status = 'active' ORDER BY is_default DESC, created_at ASC").all().catch(() => []),
    ]);

    for (const work of parsedWork) {
      if (work.kind === 'duplicate_in_file') {
        skippedAlreadySyncedCount += 1;
        skippedCashCount += 1;
        continue;
      }

      if (work.kind === 'existing_bank' && work.matchedBank) {
        skippedAlreadySyncedCount += 1;
        const stmtExistingMatch = work.transferType === 'in'
          ? extractShopPaymentCodeMatch({ paymentCode: work.paymentCode || work.matchedBank.payment_code, content: work.contentText || work.matchedBank.content, referenceCode: work.refRaw || work.matchedBank.reference_code }, activeShopsForStmt, activeProductsForStmt)
          : null;
        // Enrich balance / counterparty / product shop metadata if existing gateway row was missing them
        const curRaw = safeJsonParse(work.matchedBank.raw_json, {});
        let needsUpdate = false;
        const nextRaw = { ...curRaw };
        if (work.lineBalance !== null && nextRaw._statementBalance == null) {
          nextRaw._statementBalance = work.lineBalance;
          needsUpdate = true;
        }
        if (work.counterpartyText && !nextRaw.counterAccountName) {
          nextRaw.counterAccountName = work.counterpartyText;
          needsUpdate = true;
        }
        if (work.counterpartyAccText && !nextRaw.counterAccountNumber) {
          nextRaw.counterAccountNumber = work.counterpartyAccText;
          needsUpdate = true;
        }
        let nextTxDate = work.matchedBank.transaction_date;
        if (
          work.txDateTime.length === 19
          && !work.txDateTime.endsWith(':00')
          && String(nextTxDate || '').endsWith(':00')
          && String(nextTxDate || '').slice(0, 16) === work.txDateTime.slice(0, 16)
        ) {
          nextTxDate = work.txDateTime;
          needsUpdate = true;
        }
        const nextExistingShopId = work.transferType === 'in'
          ? String(work.matchedBank.shop_id || stmtExistingMatch?.shop?.id || '').trim()
          : '';
        const nextExistingPayCode = String(work.matchedBank.payment_code || stmtExistingMatch?.paymentCode || work.paymentCode || '').trim().toUpperCase();
        if (nextExistingShopId !== String(work.matchedBank.shop_id || '').trim() || nextExistingPayCode !== String(work.matchedBank.payment_code || '').trim().toUpperCase()) {
          needsUpdate = true;
        }
        if (needsUpdate) {
          await db.prepare('UPDATE tax_hub_bank_transactions SET transaction_date = ?, raw_json = ?, shop_id = ?, payment_code = ?, updated_at = ? WHERE id = ?')
            .run(nextTxDate, JSON.stringify(nextRaw), nextExistingShopId, nextExistingPayCode, ts, work.matchedBank.id);
          work.matchedBank.shop_id = nextExistingShopId;
          work.matchedBank.payment_code = nextExistingPayCode;
          enrichedExistingCount += 1;
          if (work.transferType === 'out') {
            const refreshedOut = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(work.matchedBank.id).catch(() => null);
            if (refreshedOut) {
              const autoRefundRes = await tryAutoConfirmWrongTransferRefunds(db, {
                outBankTx: refreshedOut,
                postOutCashFn: (tx, actorId, opts) => postBankTransactionToCashLedger(tx, actorId, { bankAccounts, policy, ...opts }),
              }).catch(() => null);
              if (autoRefundRes?.matchedCount) autoRefundConfirmedCount += Number(autoRefundRes.matchedCount || 0);
            }
          }
        }
        if (work.matchedCash) {
          skippedCashCount += 1;
        } else if (autoPostToCash) {
          const postRes = await postBankTransactionToCashLedger(work.matchedBank, actor.id, {
            bankAccounts,
            preferredBankAccountId: selectedBank.id,
            accountingCtx,
            projectedBalanceAfter: work.lineBalance,
            actorName: actor.name || actor.email || 'Hệ thống Thu chi',
            policy,
            itemOverride: { status: defaultStatus },
          });
          if (postRes.ok && !postRes.skipped) postedCashCount += 1;
          else if (postRes.skipped) skippedCashCount += 1;
          else failedCashCount += 1;
        }
        continue;
      }

      // Insert genuinely new bank transaction from statement
      const stmtShopMatch = work.transferType === 'in'
        ? extractShopPaymentCodeMatch({ paymentCode: work.paymentCode, content: work.contentText, referenceCode: work.refRaw }, activeShopsForStmt, activeProductsForStmt)
        : null;
      let paymentCode = work.paymentCode || stmtShopMatch?.paymentCode || '';
      let isIntermediarySettlement = Boolean(work.cls.isIntermediarySettlement && !paymentCode && !stmtShopMatch);
      let flags = stmtShopMatch
        ? work.cls.flags.filter((f) => f !== 'INTERMEDIARY_SETTLEMENT')
        : [...work.cls.flags];
      if (isIntermediarySettlement && work.transferType === 'in') {
        const upperContent = work.contentText.toUpperCase();
        const tokens = upperContent.match(/\b[A-Z0-9]{6,24}\b/g) || [];
        for (const token of tokens.slice(0, 8)) {
          const customerEvent = await db.prepare(
            "SELECT payment_code FROM tax_hub_events WHERE business_nature NOT IN ('intermediary_settlement', 'internal_test') AND UPPER(payment_code) = ? LIMIT 1"
          ).get(token);
          if (customerEvent?.payment_code) {
            paymentCode = String(customerEvent.payment_code).toUpperCase();
            isIntermediarySettlement = false;
            flags = flags.filter((f) => f !== 'INTERMEDIARY_SETTLEMENT');
            break;
          }
        }
      }

      const id = randomUUID();
      const deterministicProvId = work.refNorm.length >= 4
        ? work.refRaw
        : `stmt-${createHash('sha256').update(`${selectedBank.id}|${work.txDateTime}|${work.transferType}|${work.amount}|${work.contentText}`).digest('hex').slice(0, 24)}`;
      const initialStatus = work.transferType === 'out'
        ? 'expense'
        : isIntermediarySettlement
          ? 'intermediary_settlement'
          : 'unmatched';
      const effectiveLineBalance = work.lineBalance !== null
        ? work.lineBalance
        : (projectedBalanceByLineKey.get(work.lineKey) ?? null);
      const rawJsonObj = {
        source: 'statement_import',
        rowNumber: work.rowNumber,
        ...(effectiveLineBalance !== null ? { balance: effectiveLineBalance, _statementBalance: effectiveLineBalance } : {}),
        ...(work.counterpartyText ? { counterAccountName: work.counterpartyText } : {}),
        ...(work.counterpartyAccText ? { counterAccountNumber: work.counterpartyAccText } : {}),
      };

      const stmtShopId = work.transferType === 'in'
        ? String(stmtShopMatch?.shop?.id || selectedBank.defaultShopId || '').trim()
        : '';
      await db.prepare(`INSERT INTO tax_hub_bank_transactions (
        id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type,
        amount, reference_code, payment_code, content, probable_app, matched_event_id,
        reconcile_status, flags_json, raw_json, shop_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`)
        .run(
          id,
          selectedBank.id,
          'statement_import',
          deterministicProvId,
          selectedBank.bankName || 'Ngân hàng',
          selectedBank.accountNumber || selectedBank.digits,
          work.txDateTime,
          work.transferType,
          work.amount,
          work.refRaw,
          paymentCode,
          work.contentText,
          work.cls.probableApp,
          initialStatus,
          JSON.stringify(flags),
          JSON.stringify(rawJsonObj),
          stmtShopId,
          ts,
          ts,
        );
      insertedBankCount += 1;
      insertedBankIds.push(id);

      const insertedRow = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(id);
      if (insertedRow && work.transferType === 'out') {
        const autoRefundRes = await tryAutoConfirmWrongTransferRefunds(db, {
          outBankTx: insertedRow,
          postOutCashFn: (tx, actorId, opts) => postBankTransactionToCashLedger(tx, actorId, { bankAccounts, policy, ...opts }),
        }).catch(() => null);
        if (autoRefundRes?.matchedCount) autoRefundConfirmedCount += Number(autoRefundRes.matchedCount || 0);
      }
      if (insertedRow && initialStatus === 'unmatched') {
        const matchRes = await tryMatchSingleBankTx(insertedRow);
        if (matchRes?.status === 'matched' || matchRes?.status === 'amount_mismatch') matchedEventCount += 1;
      }

      if (insertedRow && autoPostToCash) {
        if (work.matchedCash) {
          skippedCashCount += 1;
        } else {
          const postBal = work.lineBalance !== null ? work.lineBalance : (projectedBalanceByLineKey.get(work.lineKey) ?? null);
          const postRes = await postBankTransactionToCashLedger(insertedRow, actor.id, {
            bankAccounts,
            preferredBankAccountId: selectedBank.id,
            accountingCtx,
            projectedBalanceAfter: postBal,
            actorName: actor.name || actor.email || 'Hệ thống Thu chi',
            policy,
            itemOverride: { status: defaultStatus },
          });
          if (postRes.ok && !postRes.skipped) postedCashCount += 1;
          else if (postRes.skipped) skippedCashCount += 1;
          else failedCashCount += 1;
        }
      } else if (work.matchedCash) {
        skippedCashCount += 1;
      }
    }

    let externalWebReconcile = null;
    if (insertedBankIds.length > 0) {
      try {
        externalWebReconcile = await reconcileExternalTransactions({
          bankTxIds: insertedBankIds,
          postBankTxFn: postBankTransactionToCashLedger,
          actorId: actor.id,
          actorName: actor.name || actor.email || 'Tự động tích hợp Web',
        });
        if (externalWebReconcile?.postedCash) {
          postedCashCount += Number(externalWebReconcile.postedCash || 0);
        }
      } catch (extRecErr) {
        console.warn('Statement import external web reconciliation skipped:', extRecErr instanceof Error ? extRecErr.message : String(extRecErr));
      }
    }

    const einvoiceLedgerSync = (autoPostToCash && postedCashCount > 0 && defaultStatus === 'Đã hoàn thành')
      ? await syncEInvoicesToGeneralLedger({
          actorId: actor.id,
          actorName: actor.name || actor.email || 'Hệ thống Thu chi',
          policy,
          accountingCtx,
        })
      : null;

    const refreshedBankRows = await db.prepare('SELECT bank_account_id, account_number, transfer_type, amount FROM tax_hub_bank_transactions').all();
    const reconciledBankBalance = Math.round(Number(selectedBank.openingBalance || 0)) + refreshedBankRows
      .filter((r) => bankTxBelongsToAccount(r, selectedBank))
      .reduce((sum, r) => sum + (r.transfer_type === 'in' ? Math.round(Number(r.amount || 0)) : -Math.round(Number(r.amount || 0))), 0);

    if (autoRefundConfirmedCount > 0) {
      await evaluateContextualAlerts(db, { trigger: 'wrong_transfer_refund_statement_confirmed' }).catch(() => {});
    }

    await recordAuditEvent(actor.id, 'tax_hub.bank_tx.import_statement', 'tax_hub_bank_transactions', selectedBank.id, {
      fileName: String(body.fileName || ''),
      totalLines: rawLines.length,
      insertedBankCount,
      skippedAlreadySyncedCount,
      enrichedExistingCount,
      postedCashCount,
      skippedCashCount,
      failedCashCount,
      reconciledBankBalance,
    });

    sendJson(response, 200, {
      dryRun: false,
      totalLines: rawLines.length,
      insertedBankCount,
      skippedAlreadySyncedCount,
      enrichedExistingCount,
      postedCashCount,
      skippedCashCount,
      failedCashCount,
      matchedEventCount,
      reconciledBankBalance,
      statementClosingBalance: body.closingBalance ?? null,
      einvoiceLedgerSync,
      lineStatuses,
    });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/sync-to-ledger') {
    const syncRes = await syncEInvoicesToGeneralLedger({
      actorId: actor.id,
      actorName: actor.name || actor.email || 'Hệ thống Hóa đơn điện tử',
      policy,
    });
    await syncOpenVatTaxObligations(db);
    await recordAuditEvent(actor.id, 'tax_hub.einvoice.sync_to_ledger', 'finance_general_ledger', 'batch', syncRes);
    await emitDomainEvent(db, {
      eventType: 'einvoice.gl_synced',
      entityType: 'tax_hub_einvoice',
      entityId: 'batch',
      affectedModules: ['einvoices', 'ledger', 'overviews'],
      payload: syncRes,
      actorId: actor.id,
    }).catch(() => {});
    sendJson(response, 200, syncRes);
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/reconcile') {
    const result = await runReconciliation();
    sendJson(response, 200, result);
    return true;
  }

  // Manual bank transaction match / resolution for needs_manual_review or unmatched items
  const bankMatchRoute = /^\/tax-hub\/bank-transactions\/([^/]+)\/match$/.exec(resource);
  if (method === 'POST' && bankMatchRoute) {
    const bankTxId = decodeURIComponent(bankMatchRoute[1]);
    const bankRow = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(bankTxId);
    if (!bankRow) {
      sendJson(response, 404, { message: 'Không tìm thấy giao dịch ngân hàng.' });
      return true;
    }
    const body = parseJsonOrThrow(await readRawBody(request));
    const action = String(body.action || (body.eventId ? 'match' : '')).trim().toLowerCase();
    const note = String(body.note || '').trim();
    const ts = nowIso();
    const cleanedFlags = safeJsonParse(bankRow.flags_json, []).filter((f) => f !== 'NEEDS_MANUAL_REVIEW' && f !== 'AMBIGUOUS_MATCH');

    if (action === 'match') {
      const eventId = String(body.eventId || '').trim();
      if (!eventId) {
        sendJson(response, 422, { message: 'Cần chọn eventId để đối soát thủ công.' });
        return true;
      }
      if (bankRow.transfer_type !== 'in') {
        sendJson(response, 422, { message: 'Chỉ giao dịch tiền vào mới có thể đối soát với sự kiện thu tiền.' });
        return true;
      }
      const eventRow = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(eventId);
      if (!eventRow) {
        sendJson(response, 404, { message: 'Không tìm thấy sự kiện doanh thu cần đối soát.' });
        return true;
      }
      const evNature = eventRow.business_nature || inferBusinessNature(eventRow);
      if (evNature === 'intermediary_settlement' || evNature === 'internal_test') {
        sendJson(response, 422, { message: 'Không thể ghép giao dịch ngân hàng vào sự kiện tất toán trung gian hoặc test nội bộ.' });
        return true;
      }
      if (eventRow.bank_tx_id && eventRow.bank_tx_id !== bankRow.id) {
        sendJson(response, 409, { message: 'Sự kiện này đã được khớp với giao dịch ngân hàng khác.' });
        return true;
      }
      if (bankRow.matched_event_id && bankRow.matched_event_id !== eventRow.id) {
        sendJson(response, 409, { message: 'Giao dịch ngân hàng này đã khớp với một sự kiện khác.' });
        return true;
      }
      const status = Number(bankRow.amount) === Number(eventRow.gross_amount) ? 'matched' : 'amount_mismatch';
      await db.transaction(async () => {
        await db.prepare('UPDATE tax_hub_bank_transactions SET matched_event_id = ?, reconcile_status = ?, flags_json = ?, updated_at = ? WHERE id = ?')
          .run(eventRow.id, status, JSON.stringify(cleanedFlags), ts, bankRow.id);
        await db.prepare('UPDATE tax_hub_events SET bank_tx_id = ?, reconcile_status = ?, updated_at = ? WHERE id = ?')
          .run(bankRow.id, status, ts, eventRow.id);
      });
      await recordAuditEvent(actor.id, 'tax_hub.bank_tx.manual_match', 'tax_hub_bank_transactions', bankRow.id, { eventId: eventRow.id, status, note });
      const freshBank = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(bankRow.id);
      const freshEvent = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(eventRow.id);
      sendJson(response, 200, { bankTx: serializeBankTxRow(freshBank), event: serializeEventRow(freshEvent), status });
      return true;
    }

    if (action === 'intermediary_settlement') {
      if (bankRow.transfer_type !== 'in') {
        sendJson(response, 422, { message: 'Chỉ giao dịch tiền vào mới có thể đánh dấu tất toán trung gian.' });
        return true;
      }
      if (bankRow.matched_event_id) {
        sendJson(response, 409, { message: 'Giao dịch ngân hàng đã khớp sự kiện khách hàng; hãy hủy khớp trước khi chuyển sang tất toán trung gian.' });
        return true;
      }
      await db.prepare("UPDATE tax_hub_bank_transactions SET reconcile_status = 'intermediary_settlement', flags_json = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(cleanedFlags), ts, bankRow.id);
      await recordAuditEvent(actor.id, 'tax_hub.bank_tx.mark_settlement', 'tax_hub_bank_transactions', bankRow.id, { note });
      const freshBank = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(bankRow.id);
      sendJson(response, 200, { bankTx: serializeBankTxRow(freshBank), status: 'intermediary_settlement' });
      return true;
    }

    if (action === 'ignore' || action === 'unmatched') {
      const nextStatus = action === 'ignore' ? 'ignored' : 'unmatched';
      await db.transaction(async () => {
        if (bankRow.matched_event_id) {
          await db.prepare("UPDATE tax_hub_events SET bank_tx_id = NULL, reconcile_status = 'unmatched', updated_at = ? WHERE id = ?")
            .run(ts, bankRow.matched_event_id);
        }
        await db.prepare('UPDATE tax_hub_bank_transactions SET matched_event_id = NULL, reconcile_status = ?, flags_json = ?, updated_at = ? WHERE id = ?')
          .run(nextStatus, JSON.stringify(cleanedFlags), ts, bankRow.id);
      });
      await recordAuditEvent(actor.id, `tax_hub.bank_tx.${action}`, 'tax_hub_bank_transactions', bankRow.id, { note });
      const freshBank = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(bankRow.id);
      sendJson(response, 200, { bankTx: serializeBankTxRow(freshBank), status: nextStatus });
      return true;
    }

    sendJson(response, 422, { message: 'action phải là match, intermediary_settlement, unmatched hoặc ignore.' });
    return true;
  }

  // Partial & multi-event intermediary settlement allocation on TK 1388
  if (method === 'POST' && resource === '/tax-hub/intermediary/settle') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const result = await allocateIntermediarySettlement({
      bankTxId: body.bankTxId || '',
      settlementEventId: body.settlementEventId || '',
      provider: body.provider || '',
      allocations: body.allocations || [],
      autoAllocateFifo: Boolean(body.autoAllocateFifo),
      note: body.note || '',
      policy,
      actor,
      recordAuditEvent,
    });
    sendJson(response, 200, result);
    return true;
  }

  // Safely reclassify an event's business nature (never deletes documents or touches issued invoices)
  const reclassifyMatch = /^\/tax-hub\/events\/([^/]+)\/nature$/.exec(resource);
  if (method === 'PATCH' && reclassifyMatch) {
    const id = decodeURIComponent(reclassifyMatch[1]);
    const existing = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(id);
    if (!existing) {
      sendJson(response, 404, { message: 'Không tìm thấy giao dịch.' });
      return true;
    }
    const body = parseJsonOrThrow(await readRawBody(request));
    const nextNature = String(body.businessNature || existing.business_nature || inferBusinessNature(existing)).trim().toLowerCase();
    if (!BUSINESS_NATURE_MAP.has(nextNature)) {
      sendJson(response, 422, { message: `Bản chất nghiệp vụ không hợp lệ: ${nextNature}` });
      return true;
    }
    const dryRun = Boolean(body.dryRun);
    const isoDate = /^\d{4}-\d{2}-\d{2}/.test(String(existing.occurred_at || '')) ? String(existing.occurred_at).slice(0, 10) : todayVietnamIso();
    const nextGross = body.grossAmount !== undefined ? Math.max(0, Math.round(Number(body.grossAmount) || 0)) : Number(existing.gross_amount || 0);
    const nextFee = body.gatewayFee !== undefined ? Math.max(0, Math.round(Number(body.gatewayFee) || 0)) : Number(existing.gateway_fee || 0);
    const nextCredit = body.customerCreditAmount !== undefined ? Math.max(0, Math.round(Number(body.customerCreditAmount) || 0)) : Number(existing.customer_credit_amount || 0);
    const nextPlatformFee = body.platformFeeAmount !== undefined ? Math.max(0, Math.round(Number(body.platformFeeAmount) || 0)) : Number(existing.platform_fee_amount || 0);
    const nextService = body.serviceCode ? String(body.serviceCode).trim().toUpperCase() : existing.service_code;

    const treatment = evaluateAccountingTreatment({
      businessNature: nextNature,
      eventType: existing.event_type,
      serviceCode: nextService,
      paymentChannel: existing.payment_channel,
      grossAmount: nextGross,
      gatewayFee: nextFee,
      customerCreditAmount: nextCredit,
      platformFeeAmount: nextPlatformFee,
      date: isoDate,
      marketplace: nextNature === 'marketplace_settlement' ? {
        enabled: true,
        grossOrderAmount: nextGross,
        categoryCode: existing.marketplace_category || '',
        sellerType: safeJsonParse(existing.seller_json, {}).type || 'individual',
      } : null,
      seller: safeJsonParse(existing.seller_json, {}),
    }, policy);

    const beforeSnapshot = serializeEventRow(existing);
    if (dryRun) {
      sendJson(response, 200, { dryRun: true, before: beforeSnapshot, afterTreatment: treatment });
      return true;
    }

    const ts = nowIso();
    const meta = safeJsonParse(existing.metadata_json, {});
    const nextMeta = {
      ...meta,
      reclassifiedAt: ts,
      reclassifiedBy: actor.name || actor.email,
      reclassifyNote: String(body.note || '').trim(),
    };
    const nextFeeStatus = existing.fee_invoice_status === 'invoice_recorded' ? 'invoice_recorded' : treatment.feeInvoiceStatus;
    const mp = treatment.marketplaceWithholding;
    await db.prepare(`UPDATE tax_hub_events SET
      business_nature = ?, service_code = ?, gross_amount = ?, subtotal_amount = ?, vat_rate = ?, vat_amount = ?,
      gateway_fee = ?, net_proceeds = ?, customer_credit_amount = ?, escrow_liability_amount = ?,
      refund_amount = ?, platform_fee_amount = ?, fee_invoice_status = ?, invoice_timing = ?,
      journal_lines_json = ?, tax_excluded_reason = ?,
      marketplace_category = ?, marketplace_vat_withheld = ?, marketplace_pit_withheld = ?, seller_net_amount = ?,
      ledger_sync_status = CASE WHEN ledger_sync_status = 'synced' THEN 'pending' ELSE ledger_sync_status END,
      metadata_json = ?, updated_at = ?
      WHERE id = ?`)
      .run(
        treatment.businessNature, treatment.serviceCode, treatment.grossAmount, treatment.subtotalAmount, treatment.vatRate, treatment.vatAmount,
        treatment.intermediaryFee, treatment.netReceivable, treatment.customerCreditAmount, treatment.escrowLiabilityAmount,
        treatment.refundAmount, treatment.platformFeeAmount, nextFeeStatus, treatment.invoiceTiming,
        JSON.stringify(treatment.journalLines), treatment.taxExcludedReason,
        mp?.applicable ? mp.categoryCode : '', Number(mp?.vatAmount || 0), Number(mp?.pitAmount || 0), treatment.sellerNetAmount,
        JSON.stringify(nextMeta), ts, id
      );

    const sepayCfg = await getSePayConfigInternal();
    const fresh = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(id);
    const invoiceSync = await syncDraftEInvoiceSafely(fresh, treatment, policy, sepayCfg, { createMissingDraft: Boolean(body.createMissingDraft) });
    const finalRow = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(id);
    await recordAuditEvent(actor.id, 'tax_hub.event.reclassify', 'tax_hub_events', id, {
      note: String(body.note || '').trim(),
      before: {
        businessNature: beforeSnapshot.businessNature,
        grossAmount: beforeSnapshot.grossAmount,
        subtotalAmount: beforeSnapshot.subtotalAmount,
        vatAmount: beforeSnapshot.vatAmount,
        gatewayFee: beforeSnapshot.gatewayFee,
      },
      after: {
        businessNature: treatment.businessNature,
        grossAmount: treatment.grossAmount,
        subtotalAmount: treatment.subtotalAmount,
        vatAmount: treatment.vatAmount,
        gatewayFee: treatment.intermediaryFee,
      },
      invoiceSync,
    });
    sendJson(response, 200, { event: serializeEventRow(finalRow), invoiceSync });
    return true;
  }

  // Intermediary CSV Statement Import (TheSieuRe, etc.) with mandatory dryRun support
  if (method === 'POST' && resource === '/tax-hub/intermediary/import-csv') {
    const body = parseJsonOrThrow(await readRawBody(request, 10 * 1024 * 1024));
    const sepayCfg = await getSePayConfigInternal();
    const result = await importIntermediaryStatement({
      provider: body.provider || 'thesieure',
      csvText: body.csvText || '',
      dryRun: body.dryRun !== false,
      policy,
      sepayCfg,
      actor,
      recordAuditEvent,
    });
    sendJson(response, 200, result);
    return true;
  }

  // Record Intermediary Input VAT Invoice into ERP finance_documents (Hóa đơn đầu vào)
  if (method === 'POST' && resource === '/tax-hub/intermediary/record-fee-invoice') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const provider = String(body.provider || 'payment_gateway').trim().toLowerCase();
    const invoiceCode = String(body.invoiceCode || '').trim();
    const partnerName = String(body.partnerName || (provider === 'payment_gateway' ? 'Đơn vị trung gian thanh toán' : provider.toUpperCase())).trim();
    const taxCode = String(body.taxCode || '').trim();
    const amount = Math.round(Number(body.amount || 0));
    const vatRate = Math.max(0, Math.min(100, Math.round(Number(body.vatRate ?? 8))));
    const documentDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.documentDate || '')) ? String(body.documentDate) : todayVietnamIso();
    const description = String(body.description || `Hóa đơn GTGT phí dịch vụ trung gian ${provider}`).trim();

    if (!invoiceCode || amount <= 0) {
      sendJson(response, 422, { message: 'Cần nhập số hóa đơn đầu vào và tổng tiền phí lớn hơn 0.' });
      return true;
    }
    const existingDoc = await db.prepare('SELECT id FROM finance_documents WHERE LOWER(code) = LOWER(?) LIMIT 1').get(invoiceCode);
    if (existingDoc) {
      sendJson(response, 409, { message: `Số chứng từ hóa đơn đầu vào ${invoiceCode} đã tồn tại.` });
      return true;
    }

    const vatAmount = body.vatAmount !== undefined && body.vatAmount !== null && body.vatAmount !== ''
      ? Math.max(0, Math.round(Number(body.vatAmount) || 0))
      : (vatRate > 0 ? amount - Math.round(amount / (1 + vatRate / 100)) : 0);
    const docId = randomUUID();
    const ts = nowIso();

    await db.prepare(`INSERT INTO finance_documents (
      id, document_type, code, subtype, partner_name, description, amount, paid_amount,
      document_date, due_date, status, tax_code, vat_rate, vat_amount, created_by, created_at, updated_at
    ) VALUES (?, 'purchase', ?, 'Hóa đơn phí trung gian', ?, ?, ?, ?, ?, ?, 'Đã thanh toán', ?, ?, ?, ?, ?, ?)`)
      .run(docId, invoiceCode, partnerName, description, amount, amount, documentDate, documentDate, taxCode, vatRate, vatAmount, actor.id, ts, ts);

    // Gan trang thai invoice_recorded cho cac giao dich phi trung gian tuong ung
    let linkedEventsCount = 0;
    if (Array.isArray(body.eventIds) && body.eventIds.length) {
      for (const evId of body.eventIds) {
        const res = await db.prepare("UPDATE tax_hub_events SET fee_invoice_status = 'invoice_recorded', fee_invoice_ref = ?, updated_at = ? WHERE id = ? AND gateway_fee > 0")
          .run(invoiceCode, ts, String(evId));
        linkedEventsCount += Number(res.changes || 0);
      }
    } else {
      const fromDate = body.fromDate || '';
      const toDate = body.toDate || '';
      const conds = ["LOWER(payment_channel) = LOWER(?)", "gateway_fee > 0", "fee_invoice_status = 'missing_invoice'"];
      const qParams = [provider];
      if (fromDate) { conds.push('SUBSTR(occurred_at, 1, 10) >= ?'); qParams.push(fromDate); }
      if (toDate) { conds.push('SUBSTR(occurred_at, 1, 10) <= ?'); qParams.push(toDate); }
      const res = await db.prepare(`UPDATE tax_hub_events SET fee_invoice_status = 'invoice_recorded', fee_invoice_ref = ?, updated_at = ? WHERE ${conds.join(' AND ')}`)
        .run(invoiceCode, ts, ...qParams);
      linkedEventsCount = Number(res.changes || 0);
      await db.prepare('UPDATE tax_hub_intermediary_statements SET fee_document_id = ?, updated_at = ? WHERE LOWER(provider) = LOWER(?) AND fee_document_id IS NULL AND fee_amount > 0')
        .run(docId, ts, provider);
    }

    await recordAuditEvent(actor.id, 'tax_hub.intermediary.record_fee_invoice', 'finance_documents', docId, {
      provider, invoiceCode, partnerName, taxCode, amount, vatRate, vatAmount, linkedEventsCount,
    });
    sendJson(response, 201, {
      document: { id: docId, code: invoiceCode, partnerName, taxCode, amount, vatRate, vatAmount, documentDate },
      linkedEventsCount,
    });
    return true;
  }

  // Sync Balanced Double-Entry Journals from Tax Hub into ERP General Ledger (finance_general_ledger)
  if (method === 'POST' && resource === '/tax-hub/ledger/sync') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const result = await syncTaxHubToGeneralLedger({
      from: body.from || '',
      to: body.to || '',
      appCode: body.appCode || '',
      dryRun: body.dryRun !== false,
      policy,
      actor,
      recordAuditEvent,
    });
    if (body.dryRun === false) {
      await syncOpenVatTaxObligations(db);
    }
    sendJson(response, 200, result);
    return true;
  }

  // Safe Legacy Data Reclassification & Migration (with dryRun, audit log, zero deletion, zero auto-issuance)
  if (method === 'POST' && resource === '/tax-hub/migration/reclassify-legacy') {
    const body = parseJsonOrThrow(await readRawBody(request, 10 * 1024 * 1024));
    const sepayCfg = await getSePayConfigInternal();
    const result = await migrateLegacyEvents({
      dryRun: body.dryRun !== false,
      intermediaryCsv: body.intermediaryCsv || '',
      provider: body.provider || 'thesieure',
      policy,
      sepayCfg,
      actor,
      recordAuditEvent,
    });
    sendJson(response, 200, result);
    return true;
  }

  // Unified E-Invoices API (Sec 6.4 & Sec 20): merges tax_hub_einvoices + finance_einvoices,
  // deduplicates across sources, preserves distinct legal/provider/payment/posting dimensions,
  // and computes KPI totals over the FULL dataset with true server-side pagination.
  if (method === 'GET' && (resource === '/tax-hub/einvoices/unified' || resource === '/tax-hub/einvoices')) {
    const isUnifiedEndpoint = resource === '/tax-hub/einvoices/unified' || url.searchParams.get('unified') === '1' || url.searchParams.get('unified') === 'true';
    const statusParam = String(url.searchParams.get('status') || '').trim();
    const legalStatusParam = String(url.searchParams.get('legalStatus') || '').trim();
    const providerSyncStatusParam = String(url.searchParams.get('providerSyncStatus') || '').trim();
    const paymentStatusParam = String(url.searchParams.get('paymentStatus') || '').trim();
    const postingStatusParam = String(url.searchParams.get('postingStatus') || '').trim();
    const cashSyncStatusParam = String(url.searchParams.get('cashSyncStatus') || '').trim();
    const sourceParam = String(url.searchParams.get('source') || 'all').trim().toLowerCase();
    const appCodeParam = String(url.searchParams.get('appCode') || '').trim();
    const companyIdParam = String(url.searchParams.get('companyId') || '').trim();
    const shopIdParam = String(url.searchParams.get('shopId') || '').trim();
    const directionParam = String(url.searchParams.get('direction') || '').trim().toLowerCase();
    const searchParam = String(url.searchParams.get('search') || url.searchParams.get('q') || '').trim().toLowerCase();
    const fromParam = String(url.searchParams.get('from') || '').trim();
    const toParam = String(url.searchParams.get('to') || '').trim();
    const draftsOnly = url.searchParams.get('draftsOnly') === '1' || url.searchParams.get('draftsOnly') === 'true';
    const hasPaginationParams = url.searchParams.has('page') || url.searchParams.has('pageSize');
    const page = Math.max(1, Number(url.searchParams.get('page') || 1));
    const rawPageSize = String(url.searchParams.get('pageSize') || url.searchParams.get('limit') || (isUnifiedEndpoint ? 25 : 100)).trim().toLowerCase();
    const requestedPageSize = rawPageSize === 'all' ? 1_000_000 : Number(rawPageSize);
    const pageSize = Math.min(1_000_000, Math.max(1, Number.isFinite(requestedPageSize) ? requestedPageSize : 25));

    if (isUnifiedEndpoint) {
      await ensureAutoDraftsFromBankCashIfNeeded(policy);
    }

    const [thRows, eventRows, bankCashCtx, internalRows, crmRows, docRows, glEinvRows, docLinkRows] = await Promise.all([
      db.prepare('SELECT * FROM tax_hub_einvoices ORDER BY created_at DESC').all(),
      db.prepare('SELECT id, einvoice_id, original_event_id, business_nature, reconcile_status, bank_tx_id, ledger_sync_status, ledger_entry_key, payment_channel FROM tax_hub_events').all(),
      buildInvoiceBankCashContext(),
      isUnifiedEndpoint
        ? db.prepare("SELECT record_key, payload_json, created_at, updated_at FROM collection_records WHERE scope = 'finance_einvoices' ORDER BY created_at DESC").all()
        : Promise.resolve([]),
      isUnifiedEndpoint
        ? db.prepare("SELECT id, code, name, tax_code FROM crm_contacts").all()
        : Promise.resolve([]),
      isUnifiedEndpoint
        ? db.prepare("SELECT id, code, status, amount, paid_amount FROM finance_documents WHERE document_type IN ('sale', 'invoice')").all()
        : Promise.resolve([]),
      db.prepare("SELECT id, record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all(),
      db.prepare("SELECT * FROM document_links WHERE status = 'active' AND (target_type IN ('tax_hub_einvoice', 'finance_einvoice') OR source_type IN ('tax_hub_einvoice', 'finance_einvoice') OR link_type = 'bank_to_cash_sync')").all(),
    ]);

    const findPostings = indexInvoicePostings(glEinvRows);
    const thById = new Map(thRows.map((r) => [r.id, r]));
    const replacedChildrenByParentId = new Map();
    for (const r of thRows) {
      if (r.parent_einvoice_id && replacesOriginal(r)) {
        const list = replacedChildrenByParentId.get(r.parent_einvoice_id) || [];
        list.push(r.id);
        replacedChildrenByParentId.set(r.parent_einvoice_id, list);
      }
    }

    const docLinksByTarget = new Map();
    const docLinksByEntity = new Map();
    const cashToBankFromLinks = bankCashCtx.cashToBankMap;
    for (const dl of docLinkRows) {
      const tKey = `${dl.target_type}:${dl.target_id}`;
      const sKey = `${dl.source_type}:${dl.source_id}`;
      const tArr = docLinksByTarget.get(tKey) || [];
      tArr.push(dl);
      docLinksByTarget.set(tKey, tArr);
      const sArr = docLinksByEntity.get(sKey) || [];
      sArr.push(dl);
      docLinksByEntity.set(sKey, sArr);
      const tEntArr = docLinksByEntity.get(tKey) || [];
      tEntArr.push(dl);
      docLinksByEntity.set(tKey, tEntArr);
    }

    const eventById = new Map();
    const eventByEinvoiceId = new Map();
    const refundByOriginalEventId = new Map();
    for (const ev of eventRows) {
      eventById.set(ev.id, ev);
      if (ev.einvoice_id) eventByEinvoiceId.set(ev.einvoice_id, ev);
      if (ev.business_nature === 'refund' && ev.original_event_id) {
        refundByOriginalEventId.set(ev.original_event_id, ev.id);
      }
    }

    const crmById = new Map();
    const crmByTaxCode = new Map();
    for (const c of crmRows) {
      crmById.set(c.id, c);
      if (c.tax_code) crmByTaxCode.set(String(c.tax_code).trim().toLowerCase(), c);
    }

    const docByCode = new Map();
    for (const d of docRows) {
      if (d.code) docByCode.set(String(d.code).trim().toLowerCase(), d);
    }

    const deriveSyncedDimensions = (inv, ev) => {
      let legalStatus = 'draft';
      if (inv.status === 'issued') legalStatus = inv.cqtCode ? 'issued_with_cqt' : 'issued_pending_cqt';
      else if (inv.status === 'processing' || inv.status === 'queued') legalStatus = inv.status;
      else if (inv.status === 'failed') legalStatus = 'failed';
      else if (inv.status === 'adjusted') legalStatus = 'adjusted';
      else if (inv.status === 'replaced') legalStatus = 'replaced';
      else if (inv.status === 'voided_draft') legalStatus = 'voided_draft';
      else if (inv.status === 'cancelled') legalStatus = 'cancelled';
      else legalStatus = 'draft';

      let providerSyncStatus = 'not_sent';
      if (inv.status === 'issued' || inv.status === 'adjusted' || inv.status === 'replaced') providerSyncStatus = 'synced';
      else if (inv.status === 'processing') providerSyncStatus = 'processing';
      else if (inv.status === 'queued') providerSyncStatus = 'queued';
      else if (inv.status === 'failed') providerSyncStatus = 'failed';

      const linkInfo = resolveInvoiceBankAndCashLink(inv, ev, bankCashCtx);
      const targetKey = `tax_hub_einvoice:${inv.id}`;
      const targetLinks = docLinksByTarget.get(targetKey) || [];
      const entityLinksAll = docLinksByEntity.get(targetKey) || [];
      const refs = invoicePostingReferences('tax_hub_einvoice', inv.id, entityLinksAll, eventPostingKey(inv.id, inv.status, ev));
      const code = hasIssuedInvoiceStatus(inv.status) && inv.invoiceNumber ? `${inv.invoiceSeries || ''}${inv.invoiceNumber}` : '';
      const glKeys = findPostings(inv.id, refs, code).map(({ row }) => row.record_key);
      const hasNettingLink = targetLinks.some((dl) => dl.link_type === 'marketplace_netting');
      const dedupSettlement = computeDeduplicatedSettledVnd(
        targetLinks.filter((dl) => dl.link_type === 'payment_settlement'),
        { cashToBankMap: cashToBankFromLinks },
      );

      const buyerTax = String(inv.buyer?.taxCode || '').trim().toLowerCase();
      const crm = buyerTax ? crmByTaxCode.get(buyerTax) : null;
      const srcDoc = inv.referenceCode ? docByCode.get(String(inv.referenceCode).toLowerCase()) : null;

      const settledAmountVnd = Math.max(
        srcDoc ? toVndInt(srcDoc.paid_amount) : 0,
        dedupSettlement.settledVnd || 0,
      );

      const refundEventId = ev?.id ? (refundByOriginalEventId.get(ev.id) || '') : '';
      let paymentStatus = 'unpaid';
      if (refundEventId || ev?.business_nature === 'refund') paymentStatus = 'refunded';
      else if (inv.status === 'voided_draft') paymentStatus = 'not_applicable';
      else if (
        hasNettingLink
        || (settledAmountVnd > 0 && toVndInt(inv.totalAmount) > 0 && settledAmountVnd >= toVndInt(inv.totalAmount))
        || linkInfo.cashSyncStatus === 'synced'
        || linkInfo.bankTxId
        || ev?.bank_tx_id
        || ['matched', 'intermediary_settled', 'intermediary_partially_settled'].includes(ev?.reconcile_status)
      ) {
        paymentStatus = 'paid';
      } else if (settledAmountVnd > 0) {
        paymentStatus = 'partially_paid';
      } else if (['intermediary_receivable'].includes(ev?.reconcile_status)) {
        paymentStatus = 'pending_settlement';
      }

      const postingStatus = glKeys.length ? 'posted' : inv.status === 'voided_draft' ? 'not_applicable' : 'pending';

      const isIssuedLegal = ['issued', 'adjusted'].includes(inv.status);
      const effectiveIssuedWithoutCash = hasNettingLink || (settledAmountVnd > 0 && toVndInt(inv.totalAmount) > 0 && settledAmountVnd >= toVndInt(inv.totalAmount))
        ? false
        : linkInfo.issuedWithoutCash;

      let paymentDetermination = 'paid';
      let paymentDeterminationLabel = 'Đã gắn chứng từ thanh toán';
      let paymentDeterminationHint = '';
      if (inv.status === 'voided_draft') {
        paymentDetermination = 'not_applicable';
        paymentDeterminationLabel = 'Nháp đã hủy bỏ';
      } else if (paymentStatus === 'refunded') {
        paymentDetermination = 'refunded';
        paymentDeterminationLabel = 'Đã hoàn tiền / ghi nhận hoàn';
      } else if (hasNettingLink) {
        paymentDetermination = 'netted_settlement';
        paymentDeterminationLabel = 'Đã đối trừ / cấn trừ sàn';
      } else if (paymentStatus === 'partially_paid') {
        paymentDetermination = 'partially_paid';
        paymentDeterminationLabel = 'Thanh toán một phần qua liên kết';
      } else if (effectiveIssuedWithoutCash) {
        paymentDetermination = 'undetermined';
        paymentDeterminationLabel = 'Chưa xác định cách thanh toán';
        const itemsText = Array.isArray(inv.items) ? inv.items.map((it) => `${it.name || ''} ${it.description || ''}`).join(' ').toLowerCase() : '';
        if (inv.parentEinvoiceId) {
          paymentDeterminationHint = 'Hóa đơn thay thế hoặc điều chỉnh - bấm Xem liên kết để kiểm tra hóa đơn gốc, công nợ 131 hoặc gắn chứng từ';
        } else if (itemsText.includes('phí sàn')) {
          paymentDeterminationHint = 'Chưa gắn giao dịch ngân hàng, phiếu thu hay bảng kê đối trừ phí - mở Xem liên kết để đối chiếu';
        } else {
          paymentDeterminationHint = 'Chưa gắn giao dịch ngân hàng, phiếu thu hoặc cấn trừ - mở Xem liên kết để xác minh cách thanh toán';
        }
      }

      const parentRow = inv.parentEinvoiceId ? thById.get(inv.parentEinvoiceId) : null;
      const replacedByIds = replacedChildrenByParentId.get(inv.id) || [];

      const rawThRow = thById.get(inv.id);
      const effectiveShopId = String(inv.shopId || rawThRow?.shop_id || linkInfo.shopId || '').trim();
      const effectiveShopObj = effectiveShopId ? (bankCashCtx.shopById?.get(effectiveShopId) || null) : null;
      return {
        companyId: String(inv.companyId || rawThRow?.company_id || effectiveShopObj?.company_id || ''),
        shopId: effectiveShopId,
        shopCode: linkInfo.shopCode || effectiveShopObj?.code || '',
        shopName: linkInfo.shopName || effectiveShopObj?.name || '',
        hasShopSource: Boolean(linkInfo.shopActive || (effectiveShopObj && effectiveShopObj.status === 'active')),
        hasValidSourceDoc: Boolean(linkInfo.hasValidSourceDoc),
        direction: 'output',
        legalStatus,
        providerSyncStatus,
        paymentStatus,
        postingStatus,
        cashSyncStatus: linkInfo.cashSyncStatus,
        issuedWithoutCash: effectiveIssuedWithoutCash,
        readyToIssue: linkInfo.readyToIssue,
        paymentDetermination,
        paymentDeterminationLabel,
        paymentDeterminationHint,
        links: {
          eventId: inv.eventId || ev?.id || '',
          ledgerEntryKey: glKeys[0] || '',
          glEntryKeys: glKeys,
          bankTxId: linkInfo.bankTxId || ev?.bank_tx_id || '',
          cashTransactionId: linkInfo.cashTransactionId,
          cashTransactionCode: linkInfo.cashTransactionCode,
          cashTransactionStatus: linkInfo.cashTransactionStatus,
          salesDocId: linkInfo.salesDocId || srcDoc?.id || '',
          salesDocCode: linkInfo.salesDocCode || srcDoc?.code || '',
          salesDocAmount: linkInfo.salesDocAmount || (srcDoc ? Number(srcDoc.amount || 0) : 0),
          bankAccountId: linkInfo.bankAccountId,
          bankAccountName: linkInfo.bankAccountName,
          bankTransactionDate: linkInfo.bankTransactionDate,
          bankAmount: linkInfo.bankAmount,
          paymentCode: linkInfo.paymentCode,
          crmCustomerId: crm?.id || '',
          crmCustomerCode: crm?.code || '',
          sourceDocumentId: srcDoc?.id || '',
          parentEinvoiceId: inv.parentEinvoiceId || '',
          parentInvoiceNumber: parentRow?.invoice_number || '',
          parentReferenceCode: parentRow?.reference_code || '',
          replacedByIds,
          documentLinksCount: entityLinksAll.length,
          settledAmountVnd,
          adjustmentType: inv.adjustmentType || '',
          refundEventId,
        },
      };
    };

    const canonicalList = [];
    const dedupByCqt = new Map();
    const dedupBySeriesNumber = new Map();
    const dedupByRef = new Map();
    let deduplicatedCount = 0;

    const sepayCfg = await getSePayConfigInternal().catch(() => null);
    const historicalBaseline = buildEInvoiceItemBaselineAndSuggestions(thRows, policy, sepayCfg);

    for (const row of thRows) {
      const serialized = serializeEInvoiceRow(row);
      const ev = (serialized.eventId && eventById.get(serialized.eventId)) || eventByEinvoiceId.get(serialized.id) || null;
      const dims = deriveSyncedDimensions(serialized, ev);
      const itemCheck = inspectEInvoiceComplianceWarnings(serialized, { historicalBaseline });
      const item = {
        ...serialized,
        canonicalId: `th:${serialized.id}`,
        source: 'synced',
        sources: ['tax_hub'],
        taxHubId: serialized.id,
        internalKey: '',
        ...dims,
        ...itemCheck,
      };
      canonicalList.push(item);
      if (serialized.cqtCode) dedupByCqt.set(String(serialized.cqtCode).trim().toLowerCase(), item);
      if (serialized.invoiceNumber) {
        const key = `${String(serialized.invoiceSeries || '').trim().toLowerCase()}::${String(serialized.invoiceNumber).trim().toLowerCase()}`;
        dedupBySeriesNumber.set(key, item);
      }
      if (serialized.referenceCode) dedupByRef.set(String(serialized.referenceCode).trim().toLowerCase(), item);
    }

    if (isUnifiedEndpoint) {
      for (const rec of internalRows) {
        const p = safeJsonParse(rec.payload_json, {});
        const key = rec.record_key;
        const invNum = String(p.invoiceNumber || '').trim();
        const symbol = String(p.symbol || '').trim();
        const cqt = String(p.cqtCode || '').trim();
        const ref = String(p.referenceCode || p.sourceDocumentCode || '').trim();

        const existingMatch = (cqt && dedupByCqt.get(cqt.toLowerCase()))
          || (invNum && dedupBySeriesNumber.get(`${symbol.toLowerCase()}::${invNum.toLowerCase()}`))
          || (ref && dedupByRef.get(ref.toLowerCase()))
          || null;

        if (existingMatch) {
          deduplicatedCount += 1;
          if (!existingMatch.sources.includes('finance_einvoices')) {
            existingMatch.sources.push('finance_einvoices');
          }
          existingMatch.internalKey = key;
          existingMatch.internal = { ...p, key };
          if (!existingMatch.links.crmCustomerId && p.buyerCustomerKey) {
            existingMatch.links.crmCustomerId = p.buyerCustomerKey;
          }
          continue;
        }

        const isConfirmedCqt = p.externalStatus === 'CQT đã cấp mã' || Boolean(cqt);
        let legalStatus = 'draft';
        let normalizedStatus = 'draft';
        if (p.status === 'Đã hủy') {
          legalStatus = 'cancelled';
          normalizedStatus = 'cancelled';
        } else if (isConfirmedCqt) {
          legalStatus = 'issued_with_cqt';
          normalizedStatus = 'issued';
        } else if (p.status === 'Đã phát hành & Ký số') {
          legalStatus = 'issued_pending_cqt';
          normalizedStatus = 'issued';
        }

        const srcDoc = invNum ? docByCode.get(invNum.toLowerCase()) : null;
        let paymentStatus = 'unpaid';
        if (srcDoc) {
          const paid = Number(srcDoc.paid_amount || 0);
          const amt = Number(srcDoc.amount || 0);
          if (amt > 0 && paid >= amt) paymentStatus = 'paid';
          else if (paid > 0) paymentStatus = 'partially_paid';
        }
        const crm = (p.buyerCustomerKey && crmById.get(p.buyerCustomerKey))
          || (p.buyerTaxCode && crmByTaxCode.get(String(p.buyerTaxCode).trim().toLowerCase()))
          || null;

        const subtotalAmount = Math.round(Number(p.totalAmount || 0));
        const vatAmount = Math.round(Number(p.vatAmount || 0));
        const totalAmount = Math.round(Number(p.finalAmount ?? (subtotalAmount + vatAmount)));
        const internalLink = resolveInvoiceBankAndCashLink({
          id: key,
          shopId: p.shopId || srcDoc?.shop_id || '',
          sourceDocumentId: p.sourceDocumentId || srcDoc?.id || '',
          referenceCode: p.sourceDocumentCode || invNum || key,
          externalId: invNum || key,
          invoiceNumber: invNum,
          bankTxId: p.bankTxId || '',
          cashTransactionId: p.cashTransactionId || '',
          status: normalizedStatus,
          buyer: { name: p.buyerName || '', taxCode: p.buyerTaxCode || '' },
        }, null, bankCashCtx);

        const feTargetLinks = docLinksByTarget.get(`finance_einvoice:${key}`) || [];
        const feLinks = docLinksByEntity.get(`finance_einvoice:${key}`) || [];
        const feRefs = invoicePostingReferences('finance_einvoice', key, feLinks, p.ledgerEntryKey);
        const feGlKeys = findPostings(key, feRefs, invNum).map(({ row }) => row.record_key);
        const feHasNetting = feTargetLinks.some((dl) => dl.link_type === 'marketplace_netting');
        const feDedup = computeDeduplicatedSettledVnd(
          feTargetLinks.filter((dl) => dl.link_type === 'payment_settlement'),
          { cashToBankMap: cashToBankFromLinks },
        );
        const feSettledVnd = Math.max(srcDoc ? toVndInt(srcDoc.paid_amount) : 0, feDedup.settledVnd || 0);
        if (feHasNetting || (feSettledVnd > 0 && totalAmount > 0 && feSettledVnd >= totalAmount)) {
          paymentStatus = 'paid';
        } else if (feSettledVnd > 0) {
          paymentStatus = 'partially_paid';
        }
        const feIssuedWithoutCash = (feHasNetting || (feSettledVnd > 0 && totalAmount > 0 && feSettledVnd >= totalAmount))
          ? false
          : internalLink.issuedWithoutCash;
        const fePostingStatus = feGlKeys.length > 0 ? 'posted' : 'pending';
        const fePaymentDet = feHasNetting
          ? 'netted_settlement'
          : paymentStatus === 'paid'
            ? 'paid'
            : paymentStatus === 'partially_paid'
              ? 'partially_paid'
              : feIssuedWithoutCash
                ? 'undetermined'
                : 'draft';
        const fePaymentDetLabel = fePaymentDet === 'netted_settlement'
          ? 'Đã đối trừ / cấn trừ sàn'
          : fePaymentDet === 'paid'
            ? 'Đã gắn chứng từ thanh toán'
            : fePaymentDet === 'partially_paid'
              ? 'Thanh toán một phần qua liên kết'
              : fePaymentDet === 'undetermined'
                ? 'Chưa xác định cách thanh toán'
                : 'Chưa phát hành';

        const feItemCheck = inspectEInvoiceComplianceWarnings({
          status: normalizedStatus,
          vatRate: Number(String(p.vatRate ?? 0).replace('%', '')) || 0,
          items: Array.isArray(p.items) ? p.items : [],
          buyer: {
            name: p.buyerName || '',
            taxCode: p.buyerTaxCode || '',
          },
        }, { historicalBaseline });

        canonicalList.push({
          id: key,
          canonicalId: `fe:${key}`,
          source: 'internal',
          sources: ['finance_einvoices'],
          taxHubId: '',
          internalKey: key,
          eventId: '',
          companyId: '',
          shopId: String(p.shopId || internalLink.shopId || srcDoc?.shop_id || ''),
          shopCode: String(p.shopCode || internalLink.shopCode || ''),
          shopName: String(p.shopName || internalLink.shopName || ''),
          hasShopSource: Boolean(internalLink.shopActive),
          hasValidSourceDoc: Boolean(internalLink.hasValidSourceDoc),
          appCode: 'ERP',
          externalId: invNum || key,
          referenceCode: invNum || key,
          provider: p.providerName || 'internal',
          environment: 'internal',
          providerAccountId: '',
          templateCode: String(p.templateCode || '1'),
          invoiceSeries: symbol,
          invoiceNumber: invNum,
          cqtCode: cqt,
          issuedDate: String(p.issueDate || rec.created_at || '').slice(0, 10),
          currency: 'VND',
          subtotalAmount,
          vatRate: Number(String(p.vatRate ?? 0).replace('%', '')) || 0,
          vatAmount,
          totalAmount,
          buyer: {
            name: p.buyerName || '',
            taxCode: p.buyerTaxCode || '',
            address: p.buyerAddress || '',
            email: p.buyerEmail || '',
            phone: p.buyerPhone || '',
          },
          items: Array.isArray(p.items) ? p.items : [],
          status: normalizedStatus,
          trackingCode: '',
          pdfUrl: '',
          xmlUrl: '',
          parentEinvoiceId: p.parentInvoiceKey || '',
          adjustmentType: p.adjustmentType || '',
          lastError: '',
          createdAt: rec.created_at,
          updatedAt: rec.updated_at,
          legalStatus,
          providerSyncStatus: isConfirmedCqt ? 'synced' : 'not_sent',
          paymentStatus,
          postingStatus: fePostingStatus,
          cashSyncStatus: internalLink.cashSyncStatus,
          issuedWithoutCash: feIssuedWithoutCash,
          readyToIssue: internalLink.readyToIssue,
          paymentDetermination: fePaymentDet,
          paymentDeterminationLabel: fePaymentDetLabel,
          paymentDeterminationHint: fePaymentDet === 'undetermined' ? 'Chưa gắn giao dịch ngân hàng hoặc phiếu thu - cần kiểm tra công nợ hoặc gắn chứng từ' : '',
          ...feItemCheck,
          links: {
            eventId: '',
            ledgerEntryKey: feGlKeys[0] || '',
            glEntryKeys: feGlKeys,
            bankTxId: internalLink.bankTxId,
            cashTransactionId: internalLink.cashTransactionId,
            cashTransactionCode: internalLink.cashTransactionCode,
            cashTransactionStatus: internalLink.cashTransactionStatus,
            salesDocId: internalLink.salesDocId || srcDoc?.id || '',
            salesDocCode: internalLink.salesDocCode || srcDoc?.code || '',
            salesDocAmount: internalLink.salesDocAmount || (srcDoc ? Number(srcDoc.amount || 0) : 0),
            bankAccountId: internalLink.bankAccountId,
            bankAccountName: internalLink.bankAccountName,
            bankTransactionDate: internalLink.bankTransactionDate,
            bankAmount: internalLink.bankAmount,
            paymentCode: internalLink.paymentCode,
            crmCustomerId: crm?.id || p.buyerCustomerKey || '',
            crmCustomerCode: crm?.code || '',
            sourceDocumentId: srcDoc?.id || p.sourceDocumentId || '',
            parentEinvoiceId: p.parentInvoiceKey || '',
            adjustmentType: p.adjustmentType || '',
            documentLinksCount: feTargetLinks.length,
            settledAmountVnd: feSettledVnd,
            refundEventId: '',
          },
          internal: { ...p, key },
        });
      }
    }

    const computeDatasetTotals = (list) => {
      const t = {
        totalCount: list.length,
        syncedCount: 0,
        internalCount: 0,
        deduplicatedCount,
        confirmedCqtCount: 0,
        confirmedCqtValue: 0,
        issuedPendingCqtCount: 0,
        internalDraftCount: 0,
        apiPendingDraftCount: 0,
        apiVoidedDraftCount: 0,
        processingCount: 0,
        failedCount: 0,
        adjustedReplacedCount: 0,
        cancelledCount: 0,
        issuedWithoutCashCount: 0,
        issuedWithoutCashValue: 0,
        totalAmount: 0,
        totalSubtotal: 0,
        totalVat: 0,
      };
      for (const item of list) {
        if (item.source === 'synced') t.syncedCount += 1;
        else t.internalCount += 1;
        t.totalAmount += Number(item.totalAmount || 0);
        t.totalSubtotal += Number(item.subtotalAmount || 0);
        t.totalVat += Number(item.vatAmount || 0);
        if (item.issuedWithoutCash) {
          t.issuedWithoutCashCount += 1;
          t.issuedWithoutCashValue += Number(item.totalAmount || 0);
        }
        if (item.legalStatus === 'issued_with_cqt') {
          t.confirmedCqtCount += 1;
          t.confirmedCqtValue += Number(item.totalAmount || 0);
        } else if (item.legalStatus === 'issued_pending_cqt') {
          t.issuedPendingCqtCount += 1;
        } else if (item.legalStatus === 'processing' || item.legalStatus === 'queued') {
          t.processingCount += 1;
        } else if (item.legalStatus === 'adjusted' || item.legalStatus === 'replaced') {
          t.adjustedReplacedCount += 1;
        } else if (item.legalStatus === 'cancelled') {
          t.cancelledCount += 1;
        } else if (item.legalStatus === 'voided_draft') {
          t.apiVoidedDraftCount += 1;
        } else if (item.source === 'internal') {
          t.internalDraftCount += 1;
        } else if (item.status === 'failed') {
          t.failedCount += 1;
        } else if (item.status === 'draft') {
          t.apiPendingDraftCount += 1;
        }
      }
      return t;
    };

    const totals = computeDatasetTotals(canonicalList);

    const filtered = canonicalList.filter((item) => {
      if (sourceParam && sourceParam !== 'all') {
        if (sourceParam === 'synced' || sourceParam === 'api') {
          if (item.source !== 'synced') return false;
        } else if (sourceParam === 'internal') {
          if (item.source !== 'internal') return false;
        } else if (sourceParam === 'voided') {
          if (item.legalStatus !== 'voided_draft') return false;
        }
      }
      if (draftsOnly) {
        if (item.source === 'synced') {
          if (!['draft', 'failed', 'voided_draft'].includes(item.status)) return false;
        } else {
          if (item.legalStatus !== 'draft') return false;
        }
      }
      if (statusParam && statusParam !== 'all') {
        if (statusParam === 'adjusted_replaced') {
          if (!['adjusted', 'replaced'].includes(item.status)) return false;
        } else if (statusParam === 'processing') {
          if (!['queued', 'processing'].includes(item.status)) return false;
        } else if (item.status !== statusParam) {
          return false;
        }
      }
      if (legalStatusParam === 'issued_all') {
        if (!['issued_with_cqt', 'issued_pending_cqt', 'processing', 'queued', 'adjusted', 'replaced', 'cancelled'].includes(item.legalStatus)) return false;
      } else if (legalStatusParam === 'issued_without_cash') {
        if (!item.issuedWithoutCash) return false;
      } else if (legalStatusParam === 'generic_item') {
        const isSuperseded = ['replaced', 'cancelled', 'voided_draft'].includes(item.legalStatus) || (Array.isArray(item.links?.replacedByIds) && item.links.replacedByIds.length > 0);
        if (!item.hasGenericItemName || isSuperseded) return false;
      } else if (legalStatusParam === 'generic_issued') {
        const isSuperseded = ['replaced', 'cancelled', 'voided_draft'].includes(item.legalStatus) || (Array.isArray(item.links?.replacedByIds) && item.links.replacedByIds.length > 0);
        if (!item.hasGenericItemName || isSuperseded || !['issued', 'adjusted'].includes(item.status)) return false;
      } else if (legalStatusParam === 'intermediary_buyer') {
        const isSuperseded = ['replaced', 'cancelled', 'voided_draft'].includes(item.legalStatus) || (Array.isArray(item.links?.replacedByIds) && item.links.replacedByIds.length > 0);
        if (!item.hasIntermediaryBuyer || isSuperseded) return false;
      } else if (legalStatusParam === 'non_default_buyer') {
        const isSuperseded = ['replaced', 'cancelled', 'voided_draft'].includes(item.legalStatus) || (Array.isArray(item.links?.replacedByIds) && item.links.replacedByIds.length > 0);
        if ((!item.hasNonDefaultBuyerName && !item.hasIntermediaryBuyer) || isSuperseded) return false;
      } else if (legalStatusParam && legalStatusParam !== 'all' && item.legalStatus !== legalStatusParam) {
        return false;
      }
      if (cashSyncStatusParam === 'issued_without_cash') {
        if (!item.issuedWithoutCash) return false;
      } else if (cashSyncStatusParam && cashSyncStatusParam !== 'all' && item.cashSyncStatus !== cashSyncStatusParam) {
        return false;
      }
      if (providerSyncStatusParam && providerSyncStatusParam !== 'all' && item.providerSyncStatus !== providerSyncStatusParam) return false;
      if (paymentStatusParam && paymentStatusParam !== 'all' && item.paymentStatus !== paymentStatusParam) return false;
      if (postingStatusParam && postingStatusParam !== 'all' && item.postingStatus !== postingStatusParam) return false;
      if (appCodeParam && appCodeParam !== 'all' && String(item.appCode || '').toLowerCase() !== appCodeParam.toLowerCase()) return false;
      if (companyIdParam && String(item.companyId || '') !== companyIdParam) return false;
      if (shopIdParam === '__none__') {
        if (String(item.shopId || '').trim()) return false;
      } else if (shopIdParam && String(item.shopId || '') !== shopIdParam) {
        return false;
      }
      if (directionParam && directionParam !== 'all' && String(item.direction || 'output').toLowerCase() !== directionParam) return false;
      const d = String(item.issuedDate || item.createdAt || '').slice(0, 10);
      if (fromParam && d && d < fromParam) return false;
      if (toParam && d && d > toParam) return false;
      if (searchParam) {
        const hay = [
          item.invoiceNumber,
          `${item.invoiceSeries || ''}${item.invoiceNumber || ''}`,
          item.referenceCode,
          item.externalId,
          item.cqtCode,
          item.invoiceSeries,
          item.appCode,
          item.shopCode,
          item.shopName,
          item.links?.salesDocCode,
          item.links?.cashTransactionCode,
          item.buyer?.name,
          item.buyer?.taxCode,
        ].join(' ').toLowerCase();
        if (!hay.includes(searchParam)) return false;
      }
      return true;
    });

    const legalPriority = {
      issued_with_cqt: 0,
      issued_pending_cqt: 1,
      processing: 2,
      queued: 3,
      adjusted: 4,
      replaced: 5,
      cancelled: 6,
      failed: 7,
      draft: 8,
      voided_draft: 9,
    };
    filtered.sort((a, b) => {
      if (!legalStatusParam || legalStatusParam === 'all') {
        const pa = legalPriority[a.legalStatus] ?? 10;
        const pb = legalPriority[b.legalStatus] ?? 10;
        if (pa !== pb) return pa - pb;
      }
      const da = String(a.issuedDate || a.createdAt || '');
      const dbStr = String(b.issuedDate || b.createdAt || '');
      return dbStr.localeCompare(da);
    });

    const availableAppCodes = Array.from(
      new Set(canonicalList.map((item) => String(item.appCode || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    const filteredTotals = computeDatasetTotals(filtered);
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;
    const pagedData = (isUnifiedEndpoint || hasPaginationParams)
      ? filtered.slice(offset, offset + pageSize)
      : filtered.slice(0, pageSize);

    const isActiveRow = (item) => {
      if (['replaced', 'cancelled', 'voided_draft'].includes(item.legalStatus)) return false;
      if (Array.isArray(item.links?.replacedByIds) && item.links.replacedByIds.length > 0) return false;
      return true;
    };
    const isActiveGeneric = (item) => Boolean(item.hasGenericItemName && isActiveRow(item));
    const draftGenericItemCount = canonicalList.filter((item) => ['draft', 'failed'].includes(item.status) && isActiveGeneric(item)).length;
    const issuedGenericItemCount = canonicalList.filter((item) => ['issued', 'adjusted'].includes(item.status) && isActiveGeneric(item)).length;
    const intermediaryBuyerDraftCount = canonicalList.filter((item) => ['draft', 'failed'].includes(item.status) && item.hasIntermediaryBuyer && isActiveRow(item)).length;
    const intermediaryBuyerIssuedCount = canonicalList.filter((item) => ['issued', 'adjusted'].includes(item.status) && item.hasIntermediaryBuyer && isActiveRow(item)).length;
    const nonDefaultBuyerCount = canonicalList.filter((item) => (item.hasNonDefaultBuyerName || item.hasIntermediaryBuyer) && isActiveRow(item)).length;

    const activeShopSources = await db.prepare("SELECT id, default_item_name FROM shop_sources WHERE status = 'active'").all().catch(() => []);
    const revenueSourcesCount = activeShopSources.length;
    const revenueSourcesMissingItemCount = activeShopSources.filter((s) => !String(s.default_item_name || '').trim()).length;
    const missingShopSourceCount = canonicalList.filter((item) => isActiveRow(item) && !item.hasShopSource).length;
    const missingSourceDocCount = canonicalList.filter((item) => ['draft', 'failed'].includes(item.status) && isActiveRow(item) && !item.hasValidSourceDoc).length;

    sendJson(response, 200, {
      data: pagedData,
      pagination: {
        page: safePage,
        pageSize,
        total,
        totalPages,
      },
      totals,
      filteredTotals,
      availableAppCodes,
      warningSummary: {
        draftGenericItemCount,
        issuedGenericItemCount,
        intermediaryBuyerDraftCount,
        intermediaryBuyerIssuedCount,
        nonDefaultBuyerCount,
        missingShopSourceCount,
        missingSourceDocCount,
        sepayDefaultIsGeneric: Boolean(sepayCfg?.einvoiceDefaultItemName && isGenericEInvoiceItemName(sepayCfg.einvoiceDefaultItemName)),
        sepayDefaultItemName: sepayCfg?.einvoiceDefaultItemName || '',
        revenueSourcesCount,
        revenueSourcesMissingItemCount,
        dominantSpecificItem: historicalBaseline.dominantSpecificItem,
        suggestions: historicalBaseline.suggestions,
      },
    });
    return true;
  }

  async function resolveSepayIssueSettings(cfg, client, preferredAccountId = '', templateCode = '', invoiceSeries = '') {
    let providerAccountId = preferredAccountId || cfg.einvoiceProviderAccountId;
    if (!providerAccountId && cfg.einvoiceClientId && cfg.einvoiceClientSecret) {
      try {
        const providersRes = await client.listProviderAccounts();
        const accounts = Array.isArray(providersRes?.data)
          ? providersRes.data
          : (Array.isArray(providersRes?.data?.items) ? providersRes.data.items : (Array.isArray(providersRes?.items) ? providersRes.items : []));
        const activeAccounts = accounts.filter((item) => item?.id && item?.active !== false);
        if (activeAccounts.length === 1) {
          providerAccountId = String(activeAccounts[0].id).trim();
          await saveSePayConfig({ einvoiceEnabled: true, einvoiceProviderAccountId: providerAccountId });
        }
      } catch {
        // Fall through if account discovery fails
      }
    }
    let resolvedTemplateCode = templateCode || cfg.einvoiceTemplateCode || '1';
    let resolvedInvoiceSeries = invoiceSeries || cfg.einvoiceSeries || 'C26M';
    let allowedTemplates = [];
    if (providerAccountId) {
      try {
        const detailRes = await client.getProviderAccountDetail(providerAccountId);
        const templates = Array.isArray(detailRes?.data?.templates) ? detailRes.data.templates : [];
        allowedTemplates = templates;
        if (templates.length > 0) {
          const exactMatch = templates.find(
            (t) => String(t.template_code) === String(resolvedTemplateCode) && String(t.invoice_series) === String(resolvedInvoiceSeries),
          );
          if (!exactMatch) {
            const preferred = templates.find((t) => String(t.template_code) === String(resolvedTemplateCode)) || templates[0];
            if (preferred?.template_code) resolvedTemplateCode = String(preferred.template_code);
            if (preferred?.invoice_series) resolvedInvoiceSeries = String(preferred.invoice_series);
            await saveSePayConfig({ einvoiceTemplateCode: resolvedTemplateCode, einvoiceSeries: resolvedInvoiceSeries });
          }
        }
      } catch {
        // Keep configured template/series if detail lookup is unavailable
      }
    }
    return { providerAccountId, resolvedTemplateCode, resolvedInvoiceSeries, allowedTemplates };
  }

  async function checkInvoiceReadyForIssue(row, { requireBankAndCash = true, linkCtx = null, policy: checkPolicy = null } = {}) {
    if (!requireBankAndCash) return { ok: true };
    const ctx = linkCtx || await buildInvoiceBankCashContext();
    let evRow = null;
    if (row.event_id) {
      evRow = await db.prepare('SELECT id, bank_tx_id, shop_id FROM tax_hub_events WHERE id = ?').get(row.event_id);
    }
    const link = resolveInvoiceBankAndCashLink(row, evRow, ctx);
    if (link.feeEvidenceRequired) {
      return { ok: false, status: 422, code: 'PLATFORM_FEE_EVIDENCE_REQUIRED', error: FEE_EVIDENCE_REQUIRED, link };
    }
    if (!link.hasValidSourceDoc) {
      if (link.bankTxId && !link.cashTx) {
        return {
          ok: false,
          status: 422,
          code: 'MISSING_CASH_SYNC',
          error: 'Giao dịch ngân hàng chưa được đồng bộ sang Sổ Thu chi (trạng thái Đã hoàn thành). Hãy đồng bộ Thu chi trước khi xuất hóa đơn.',
          link,
        };
      }
      if (link.cashTx && link.cashTx.status === 'Chờ duyệt') {
        return {
          ok: false,
          status: 422,
          code: 'CASH_PENDING_APPROVAL',
          error: 'Phiếu thu liên kết đang ở trạng thái Chờ duyệt. Hãy hoàn thành phiếu thu trước khi xuất hóa đơn.',
          link,
        };
      }
      return {
        ok: false,
        status: 422,
        code: 'MISSING_SOURCE_DOCUMENT',
        error: 'Hóa đơn mới chỉ được phát hành khi đã liên kết với Sao kê ngân hàng đã ghi sổ Thu chi hoặc Chứng từ bán hàng hợp lệ.',
        link,
      };
    }
    if (!link.shopId) {
      return {
        ok: false,
        status: 422,
        code: 'MISSING_REVENUE_SOURCE',
        error: 'Chưa có Nguồn thu. Chỉ có thể xuất hóa đơn khi sao kê ngân hàng, phiếu thu hoặc chứng từ bán hàng đã chọn Nguồn thu.',
        link,
      };
    }
    if (!link.shopActive) {
      return {
        ok: false,
        status: 422,
        code: 'INACTIVE_REVENUE_SOURCE',
        error: `Nguồn thu "${link.shopName || link.shopId}" không tồn tại hoặc đã ngừng hoạt động.`,
        link,
      };
    }
    const items = safeJsonParse(row.items_json, []);
    const firstItemName = Array.isArray(items) && items[0]
      ? String(items[0].item_name || items[0].name || '').trim()
      : '';
    if (!Array.isArray(items) || items.length === 0 || !firstItemName) {
      return {
        ok: false,
        status: 422,
        code: 'MISSING_ITEM_NAME',
        error: 'Hóa đơn chưa có Tên hàng hóa, dịch vụ. Vui lòng thiết lập sản phẩm ở Nguồn thu hoặc cập nhật bản nháp trước khi xuất.',
        link,
      };
    }
    const totalAmt = Math.round(Number(row.total_amount || 0));
    if (totalAmt <= 0) {
      return {
        ok: false,
        status: 422,
        code: 'INVALID_AMOUNT',
        error: 'Tổng thanh toán hóa đơn phải lớn hơn 0 đ.',
        link,
      };
    }
    if (link.salesDoc && Number(link.salesDoc.amount || 0) > 0 && Math.abs(totalAmt - Math.round(Number(link.salesDoc.amount))) > 1) {
      return {
        ok: false,
        status: 422,
        code: 'AMOUNT_MISMATCH_SALES_DOC',
        error: `Tổng tiền hóa đơn (${totalAmt.toLocaleString('vi-VN')} đ) không khớp Chứng từ bán hàng ${link.salesDoc.code} (${Math.round(Number(link.salesDoc.amount)).toLocaleString('vi-VN')} đ).`,
        link,
      };
    }
    const activePol = checkPolicy || policy;
    if (activePol) {
      const checkDate = String(row.issued_date || todayVietnamIso()).slice(0, 10);
      const allowedRates = resolveAllowedVatRates(checkDate >= todayVietnamIso() ? checkDate : todayVietnamIso(), activePol);
      const vatNum = Number(row.vat_rate ?? 0);
      if (!allowedRates.includes(vatNum)) {
        return {
          ok: false,
          status: 422,
          code: 'INVALID_VAT_RATE',
          error: `Thuế suất GTGT ${vatNum}% không hợp lệ theo chính sách thuế hiệu hành tại ngày lập hóa đơn.`,
          link,
        };
      }
    }
    const nextBankTxId = link.bankTxId || row.bank_tx_id || '';
    const nextCashTxId = link.cashTransactionId || row.cash_transaction_id || '';
    const nextShopId = link.shopId || row.shop_id || '';
    if (nextBankTxId !== (row.bank_tx_id || '') || nextCashTxId !== (row.cash_transaction_id || '') || nextShopId !== (row.shop_id || '')) {
      await db.prepare('UPDATE tax_hub_einvoices SET bank_tx_id = ?, cash_transaction_id = ?, shop_id = ?, updated_at = ? WHERE id = ?')
        .run(nextBankTxId, nextCashTxId, nextShopId, nowIso(), row.id);
    }
    return { ok: true, link };
  }

  const exactPreTaxLine = (lineTotalAmt, qtyVal = 1, vatRateVal = 0) => {
    const total = Math.max(0, Math.round(Number(lineTotalAmt || 0)));
    const safeQty = Math.max(0.0001, Number(qtyVal || 1));
    const rate = Number(vatRateVal || 0);
    if (rate <= 0 || total <= 0) {
      const u = Math.round((total / safeQty) * 10000) / 10000;
      return { subtotal: total, vatAmount: 0, unitPrice: u };
    }
    const subInt = Math.round(total / (1 + rate / 100));
    const vatInt = total - subInt;
    const unitInt = Math.round(subInt / safeQty);
    if (safeQty === 1 && Math.round(unitInt * (rate / 100)) === vatInt) {
      return { subtotal: subInt, vatAmount: vatInt, unitPrice: unitInt };
    }
    const exactUnit = total / (1 + rate / 100) / safeQty;
    for (const scale of [100, 1000, 10000]) {
      const cand = Math.round(exactUnit * scale) / scale;
      const candSub = Math.round(cand * safeQty);
      const candVat = Math.round((cand * safeQty * rate) / 100);
      if (candSub + candVat === total) {
        return { subtotal: candSub, vatAmount: candVat, unitPrice: cand };
      }
    }
    return { subtotal: subInt, vatAmount: vatInt, unitPrice: Math.round(exactUnit * 10000) / 10000 };
  };

  async function issueTaxHubEInvoiceRow({ row, client, providerAccountId, resolvedTemplateCode, resolvedInvoiceSeries, allowedTemplates = [], policy, cfg, isDraft = false, ts, skipCashGate = false, linkCtx = null }) {
    if (['issued', 'processing', 'adjusted', 'replaced'].includes(row.status)) {
      return { ok: false, status: 409, error: 'Hóa đơn đã được phát hành hoặc đang xử lý, không phát hành trùng.' };
    }
    if (!isDraft && !skipCashGate) {
      const gate = await checkInvoiceReadyForIssue(row, { requireBankAndCash: true, linkCtx, policy });
      if (!gate.ok) {
        return { ok: false, status: gate.status || 422, error: gate.error, code: gate.code };
      }
    }
    const rawBuyer = safeJsonParse(row.buyer_json, {});
    const buyer = resolveCompliantEInvoiceBuyer(rawBuyer, {
      externalId: row.external_id,
      referenceCode: row.reference_code,
      policy,
    });
    const items = safeJsonParse(row.items_json, []);
    const rowTemplate = String(row.template_code || '').trim();
    const rowSeries = String(row.invoice_series || '').trim();
    const hasLiveTemplates = Array.isArray(allowedTemplates) && allowedTemplates.length > 0;
    const rowMatchesLiveTemplate = hasLiveTemplates
      && allowedTemplates.some((t) => String(t.template_code) === rowTemplate && String(t.invoice_series) === rowSeries);
    const effectiveTemplateCode = (!hasLiveTemplates || rowMatchesLiveTemplate)
      ? (rowTemplate || resolvedTemplateCode)
      : resolvedTemplateCode;
    const effectiveInvoiceSeries = (!hasLiveTemplates || rowMatchesLiveTemplate)
      ? (rowSeries || resolvedInvoiceSeries)
      : resolvedInvoiceSeries;
    const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
    const vnToday = vnNow.slice(0, 10);
    const rawIssuedDate = String(row.issued_date || '').trim();
    const effectiveIssuedDate = (!rawIssuedDate || rawIssuedDate.slice(0, 10) < vnToday) ? vnNow : rawIssuedDate;
    const apiPayload = {
      template_code: effectiveTemplateCode,
      invoice_series: effectiveInvoiceSeries,
      issued_date: effectiveIssuedDate,
      currency: row.currency || 'VND',
      provider_account_id: providerAccountId,
      reference_code: row.reference_code,
      is_draft: Boolean(isDraft),
      buyer: {
        type: buyer.type === 'organization' ? 'company' : 'personal',
        name: buyer.name || DECREE_254_CONSUMER_LABEL,
        tax_code: buyer.taxCode || undefined,
        address: buyer.address || undefined,
        email: buyer.email || undefined,
        phone: buyer.phone || undefined,
      },
      items: items.map((item, idx) => {
        const qty = Math.max(0.0001, Number(item.quantity || 1));
        const rate = Number(item.tax_rate ?? row.vat_rate ?? 8);
        const lineTotal = items.length === 1 && Number(row.total_amount || 0) > 0
          ? Math.round(Number(row.total_amount))
          : Math.round(Number(item.total_amount ?? 0));
        const rawUnit = Number(item.unit_price || 0);
        const roundedUnit = Math.round(rawUnit);
        let sendUnitPrice = roundedUnit;
        if (rate > 0 && lineTotal > 0) {
          const recomputed = Math.round(roundedUnit * qty) + Math.round((roundedUnit * qty * rate) / 100);
          if (recomputed !== lineTotal) {
            sendUnitPrice = exactPreTaxLine(lineTotal, qty, rate).unitPrice;
          }
        } else if (rawUnit > 0 && rawUnit !== roundedUnit) {
          sendUnitPrice = Math.round(rawUnit * 10000) / 10000;
        }
        return {
          line_number: idx + 1,
          line_type: 1,
          item_code: String(item.item_code || item.code || `DV${idx + 1}`),
          item_name: String(item.item_name || item.name || 'Dịch vụ số'),
          unit: item.unit || 'Lần',
          quantity: Number(item.quantity || 1),
          unit_price: sendUnitPrice,
          tax_rate: rate,
        };
      }),
    };
    const isReplacementIssue = !isDraft && String(row.adjustment_type || '').trim() === 'replace' && Boolean(String(row.parent_einvoice_id || '').trim());
    let parentRow = null;
    if (isReplacementIssue) {
      parentRow = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(row.parent_einvoice_id);
      if (!parentRow) {
        return { ok: false, status: 404, error: 'Không tìm thấy hóa đơn gốc để phát hành hóa đơn thay thế.' };
      }
      if (!['issued', 'adjusted'].includes(String(parentRow.status || '').toLowerCase())) {
        return { ok: false, status: 409, error: `Hóa đơn gốc ${parentRow.reference_code} đang ở trạng thái ${parentRow.status}, không thể phát hành hóa đơn thay thế.` };
      }
    }
    try {
      const replaceTotalAmt = Math.round(Number(row.total_amount || 0));
      const replaceReason = `Thay thế hóa đơn số ${parentRow?.invoice_number || ''} ký hiệu ${parentRow?.invoice_series || ''} theo NĐ 254/2026/NĐ-CP và thuế suất ${Number(row.vat_rate ?? 10)}%`.trim().slice(0, 255);
      const res = isReplacementIssue
        ? await client.replaceInvoice({
          provider_account_id: providerAccountId,
          original_invoice_reference_code: parentRow.reference_code,
          reference_code: row.reference_code,
          issued_date: apiPayload.issued_date,
          currency: row.currency || 'VND',
          payment_method: 'TM/CK',
          is_draft: false,
          notes: replaceReason,
          total_amount: replaceTotalAmt,
          buyer: apiPayload.buyer,
          items: items.map((item, idx) => {
            const qty = Math.max(0.0001, Number(item.quantity || 1));
            const rate = Number(item.tax_rate ?? row.vat_rate ?? 8);
            const lineTotal = items.length === 1 && replaceTotalAmt > 0 ? replaceTotalAmt : Math.round(Number(item.total_amount ?? 0));
            const lineCalc = exactPreTaxLine(lineTotal, qty, rate);
            return {
              line_number: idx + 1,
              line_type: 1,
              item_code: String(item.item_code || item.code || `DV${idx + 1}`),
              item_name: String(item.item_name || item.name || 'Dịch vụ số'),
              unit: item.unit || 'Lần',
              quantity: Number(item.quantity || 1),
              unit_price: lineCalc.unitPrice,
              tax_rate: rate,
              tax_amount: Math.round(Number(item.tax_amount ?? lineCalc.vatAmount)),
            };
          }),
        })
        : await client.createInvoice(apiPayload);
      const trackingCode = res?.data?.tracking_code || (isReplacementIssue ? (row.tracking_code || row.reference_code) : '');
      const nextStatus = isDraft ? 'draft' : 'processing';
      const issueEnv = 'production';
      if (isReplacementIssue && parentRow) {
        await db.prepare('UPDATE tax_hub_einvoices SET status = ?, adjustment_type = ?, updated_at = ? WHERE id = ?')
          .run('replaced', 'replace', ts, parentRow.id);
      }
      await db.prepare('UPDATE tax_hub_einvoices SET status = ?, environment = ?, tracking_code = ?, provider_account_id = ?, template_code = ?, invoice_series = ?, issued_date = ?, buyer_json = ?, last_error = ?, provider_response_json = ?, updated_at = ? WHERE id = ?')
        .run(nextStatus, issueEnv, trackingCode, providerAccountId, apiPayload.template_code, apiPayload.invoice_series, apiPayload.issued_date, JSON.stringify(buyer), '', JSON.stringify(res), ts, row.id);
      const updated = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(row.id);
      if (isReplacementIssue && parentRow) {
        await syncEInvoicesToGeneralLedger({ policy }).catch(error => logger.error('einvoice_ledger_sync_failed', { code: error.code || 'SYNC_FAILED' }));
        const updatedParent = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(parentRow.id);
        await notifyOwningApp(row.app_code, 'invoice.adjusted', {
          ...serializeEInvoiceRow(updatedParent),
          replacementInvoice: serializeEInvoiceRow(updated),
          action: 'replace',
          reason: replaceReason,
        });
      }
      return { ok: true, invoice: serializeEInvoiceRow(updated), providerResponse: res };
    } catch (err) {
      if (String(err?.message || '').includes('HTTP 409')) {
        try {
          const existing = await client.getInvoiceDetail(row.reference_code).catch(() => client.checkCreateStatus(row.reference_code));
          const detail = existing?.data || {};
          const invNo = detail.invoice_number || detail.invoiceNumber || row.invoice_number || '';
          const pdf = detail.pdf_url || detail.pdfUrl || row.pdf_url || '';
          const xml = detail.xml_url || detail.xmlUrl || row.xml_url || '';
          let cqt = String(detail.cqt_code || detail.tax_authority_code || detail.mccqt || row.cqt_code || '').trim();
          if (!cqt && xml) cqt = await fetchCqtCodeFromSignedXml(xml);
          const realEnv = inferRealEInvoiceEnvironment(row.environment, cfg?.einvoiceEnvironment, pdf, xml);
          const resolvedStatus = (invNo || cqt || detail.status === 'issued' || detail.status === 'completed') ? 'issued' : 'processing';
          if (isReplacementIssue && parentRow) {
            await db.prepare('UPDATE tax_hub_einvoices SET status = ?, adjustment_type = ?, updated_at = ? WHERE id = ?')
              .run('replaced', 'replace', ts, parentRow.id);
          }
          await db.prepare('UPDATE tax_hub_einvoices SET status = ?, environment = ?, tracking_code = ?, provider_account_id = ?, template_code = ?, invoice_series = ?, invoice_number = ?, cqt_code = ?, pdf_url = ?, xml_url = ?, last_error = ?, provider_response_json = ?, updated_at = ? WHERE id = ?')
            .run(resolvedStatus, realEnv, detail.tracking_code || row.reference_code, providerAccountId, apiPayload.template_code, apiPayload.invoice_series, invNo, cqt, pdf, xml, '', JSON.stringify(existing || {}), ts, row.id);
          const updated = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(row.id);
          return { ok: true, invoice: serializeEInvoiceRow(updated), providerResponse: existing, idempotentSync: true };
        } catch {
          // Fall through if lookup fails
        }
      }
      await db.prepare('UPDATE tax_hub_einvoices SET status = ?, last_error = ?, updated_at = ? WHERE id = ?')
        .run('failed', err.message, ts, row.id);
      await notifyOwningApp(row.app_code, 'invoice.failed', { referenceCode: row.reference_code, externalId: row.external_id, error: err.message });
      return { ok: false, error: err.message };
    }
  }

  async function syncTaxHubEInvoiceRow({ row, client, ts, cfg }) {
    if (cfg?.einvoiceEnvironment === 'production' && isLegacySandboxEInvoiceRow(row)) {
      if (row.environment !== 'sandbox') {
        await db.prepare('UPDATE tax_hub_einvoices SET environment = ?, updated_at = ? WHERE id = ?').run('sandbox', ts, row.id);
      }
      const unchanged = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(row.id);
      return serializeEInvoiceRow(unchanged || row);
    }
    const detail = await client.getInvoiceDetail(row.reference_code);
    const data = detail?.data || {};
    const pdfUrl = data.pdf_url || row.pdf_url || '';
    const xmlUrl = data.xml_url || row.xml_url || '';
    let cqtCode = String(data.tax_authority_code || data.cqt_code || data.mccqt || row.cqt_code || '').trim();
    if (!cqtCode && xmlUrl) {
      cqtCode = await fetchCqtCodeFromSignedXml(xmlUrl);
    }
    const invNumber = String(data.invoice_number || row.invoice_number || '').trim();
    const rawIncomingStatus = normalizeEInvoiceStatus(data.status) || (invNumber && !['failed', 'error', 'rejected', 'cancelled', 'replaced', 'adjusted'].includes(String(row.status || '').toLowerCase()) ? 'issued' : row.status);
    const transition = resolveEInvoiceTransition(row, { status: rawIncomingStatus, invoiceNumber: invNumber, cqtCode, pdfUrl, xmlUrl });
    const nextStatus = transition.action === 'ignore' ? row.status : transition.nextStatus;
    const realEnv = inferRealEInvoiceEnvironment(row.environment, cfg?.einvoiceEnvironment, pdfUrl, xmlUrl);
    await db.prepare('UPDATE tax_hub_einvoices SET status = ?, environment = ?, invoice_number = ?, cqt_code = ?, pdf_url = ?, xml_url = ?, provider_response_json = ?, updated_at = ? WHERE id = ?')
      .run(
        nextStatus,
        realEnv,
        invNumber,
        cqtCode,
        pdfUrl,
        xmlUrl,
        JSON.stringify(detail),
        ts,
        row.id,
      );
    const updated = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(row.id);
    if (pdfUrl || xmlUrl) {
      await cacheEInvoiceFilesQuietly(updated, { forceRefresh: Boolean(cqtCode && !row.cqt_code) });
    }
    if (nextStatus === 'issued' && (row.status !== 'issued' || (cqtCode && !row.cqt_code))) {
      await notifyOwningApp(row.app_code, 'invoice.issued', serializeEInvoiceRow(updated));
      await syncEInvoicesToGeneralLedger({ policy }).catch(error => logger.error('einvoice_ledger_sync_failed', { code: error.code || 'SYNC_FAILED' }));
    }
    return serializeEInvoiceRow(updated);
  }

  const einvFileMatch = /^\/tax-hub\/einvoices\/([^/]+)\/file\/(pdf|xml)$/.exec(resource);
  if (method === 'GET' && einvFileMatch) {
    const id = decodeURIComponent(einvFileMatch[1]);
    const format = einvFileMatch[2];
    const row = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
    if (!row) {
      sendJson(response, 404, { message: 'Không tìm thấy hóa đơn điện tử.' });
      return true;
    }
    const forceRefresh = url?.searchParams?.get('refresh') === '1';
    const fileRes = await downloadAndCacheEInvoiceFile(row, format, { forceRefresh });
    if (!fileRes.buffer) {
      sendJson(response, 404, { message: fileRes.error || 'Chưa có tệp hóa đơn.' });
      return true;
    }
    const safeName = String(row.invoice_number ? `${row.invoice_series || 'HD'}-${row.invoice_number}` : (row.reference_code || row.id))
      .replace(/[^A-Za-z0-9._-]/g, '_');
    response.writeHead(200, {
      'Content-Type': format === 'xml' ? 'application/xml; charset=utf-8' : 'application/pdf',
      'Content-Disposition': `inline; filename="${safeName}.${format}"`,
      'Content-Length': String(fileRes.buffer.length),
      'Cache-Control': 'private, max-age=300',
    });
    response.end(fileRes.buffer);
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/einvoices/provider-templates') {
    const cfg = await getSePayConfigInternal();
    if (!cfg.einvoiceClientId || !cfg.einvoiceClientSecret) {
      sendJson(response, 200, { templates: [], configured: false });
      return true;
    }
    try {
      const client = createSePayEInvoiceClient({
        environment: 'production',
        clientId: cfg.einvoiceClientId,
        clientSecret: cfg.einvoiceClientSecret,
        baseUrl: cfg.einvoiceBaseUrl || undefined,
      });
      const providersRes = await client.listProviderAccounts();
      const accounts = Array.isArray(providersRes?.data)
        ? providersRes.data
        : (Array.isArray(providersRes?.data?.items) ? providersRes.data.items : (Array.isArray(providersRes?.items) ? providersRes.items : []));
      const out = [];
      for (const acc of accounts) {
        if (!acc?.id) continue;
        let detail = null;
        try {
          const detailRes = await client.getProviderAccountDetail(String(acc.id));
          detail = detailRes?.data || null;
        } catch {
          // Ignore single-account detail error
        }
        const tplList = Array.isArray(detail?.templates) ? detail.templates : [];
        if (tplList.length > 0) {
          for (const t of tplList) {
            const tplCode = String(t.template_code || cfg.einvoiceTemplateCode || '1').trim();
            const series = String(t.invoice_series || '').trim();
            out.push({
              key: `${acc.id}:${tplCode}:${series}`,
              providerAccountId: String(acc.id),
              providerName: String(detail?.provider || acc.provider || acc.provider_name || 'SePay eInvoice'),
              accountName: String(detail?.name || acc.name || acc.username || ''),
              taxCode: String(detail?.tax_code || acc.tax_code || ''),
              templateCode: tplCode,
              invoiceSeries: series,
              templateName: String(t.name || t.template_name || `Hóa đơn GTGT ${tplCode}${series}`),
              active: acc.active !== false && t.active !== false,
            });
          }
        } else {
          out.push({
            key: `${acc.id}:${cfg.einvoiceTemplateCode || '1'}:${cfg.einvoiceSeries || 'C26TKN'}`,
            providerAccountId: String(acc.id),
            providerName: String(detail?.provider || acc.provider || acc.provider_name || 'SePay eInvoice'),
            accountName: String(detail?.name || acc.name || acc.username || ''),
            taxCode: String(detail?.tax_code || acc.tax_code || ''),
            templateCode: String(cfg.einvoiceTemplateCode || '1'),
            invoiceSeries: String(cfg.einvoiceSeries || 'C26TKN'),
            templateName: `Hóa đơn GTGT ${cfg.einvoiceTemplateCode || '1'}${cfg.einvoiceSeries || 'C26TKN'}`,
            active: acc.active !== false,
          });
        }
      }
      sendJson(response, 200, { templates: out, configured: true });
    } catch (err) {
      sendJson(response, 200, { templates: [], configured: true, error: err?.message || 'Không tải được danh sách mẫu từ nhà cung cấp.' });
    }
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/einvoices/sync-progress') {
    const cfg = await getSePayConfigInternal();
    const envFilter = cfg.einvoiceEnvironment === 'production'
      ? " AND environment <> 'sandbox' AND COALESCE(invoice_series, '') NOT IN ('C26M', 'C26TSE') AND (environment = 'production' OR pdf_url LIKE '%sepay-einvoice.com%' OR xml_url LIKE '%portal.matbao.in%')"
      : '';
    const [pendingRow, backfillRaw] = await Promise.all([
      db.prepare(
        `SELECT COUNT(*) AS c FROM tax_hub_einvoices WHERE (status IN ('queued', 'processing') OR (status = 'issued' AND (cqt_code IS NULL OR cqt_code = '')))${envFilter}`
      ).get(),
      getSetting(SETTING_SEPAY_BACKFILL),
    ]);
    const lastBackfill = safeJsonParse(backfillRaw, null);
    sendJson(response, 200, {
      ...getEInvoiceJobSnapshot(Number(pendingRow?.c || 0)),
      syncSchedule: {
        autoSyncEnabled: Boolean(cfg.einvoiceClientId && cfg.einvoiceClientSecret),
        runs24x7: true,
        initialDelaySec: Math.round(SEPAY_AUTO_SYNC_INITIAL_DELAY_MS / 1000),
        intervalSec: Math.round(SEPAY_AUTO_SYNC_INTERVAL_MS / 1000),
        fullBackfillIntervalHours: Math.round(SEPAY_FULL_BACKFILL_INTERVAL_MS / (60 * 60 * 1000)),
        incrementalPages: 3,
        incrementalPerPage: 100,
        fullBackfillMaxPages: 200,
        fullBackfillPerPage: 100,
        lastBackfillAt: lastBackfill?.at || '',
        lastBackfillFetched: Number(lastBackfill?.fetched || 0),
        lastBackfillCreated: Number(lastBackfill?.created || 0),
        lastBackfillUpdated: Number(lastBackfill?.updated || 0),
      },
    });
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/einvoices/compliance-audit') {
    const allRows = await db.prepare('SELECT id, app_code, external_id, reference_code, environment, invoice_series, invoice_number, cqt_code, issued_date, status, buyer_json FROM tax_hub_einvoices ORDER BY created_at DESC').all();
    const draftsNeedingFix = [];
    const issuedWithIssues = [];
    for (const r of allRows) {
      const curBuyer = safeJsonParse(r.buyer_json, {});
      const normalized = resolveCompliantEInvoiceBuyer(curBuyer, {
        externalId: r.external_id,
        referenceCode: r.reference_code,
        policy,
      });
      const currentName = String(curBuyer.name || '').trim();
      const needsFix = currentName !== normalized.name || (normalized.internalUsername && !curBuyer.internalUsername);
      if (!needsFix) continue;
      const entry = {
        id: r.id,
        appCode: r.app_code,
        referenceCode: r.reference_code,
        environment: r.environment,
        invoiceSeries: r.invoice_series,
        invoiceNumber: r.invoice_number,
        cqtCode: r.cqt_code,
        issuedDate: r.issued_date,
        status: r.status,
        currentBuyerName: currentName,
        compliantBuyerName: normalized.name,
        internalUsername: normalized.internalUsername || '',
      };
      if (['draft', 'failed'].includes(r.status)) {
        draftsNeedingFix.push(entry);
      } else if (['issued', 'processing'].includes(r.status)) {
        issuedWithIssues.push({
          ...entry,
          recommendedAction: r.environment === 'production'
            ? 'Không sửa XML đã ký hoặc hủy hóa đơn. Lập hóa đơn điều chỉnh thông tin người mua hoặc hóa đơn thay thế theo NĐ 254/2026/NĐ-CP.'
            : 'Hóa đơn phát hành thử nghiệm (Sandbox), không có giá trị pháp lý thuế; giữ nguyên bản ghi lịch sử.',
        });
      }
    }
    sendJson(response, 200, {
      decree: '254/2026/NĐ-CP',
      draftsNeedingFixCount: draftsNeedingFix.length,
      issuedWithIssuesCount: issuedWithIssues.length,
      productionIssuedWithIssuesCount: issuedWithIssues.filter((x) => x.environment === 'production').length,
      sandboxIssuedWithIssuesCount: issuedWithIssues.filter((x) => x.environment !== 'production').length,
      draftsSample: draftsNeedingFix.slice(0, 50),
      issuedWithIssues,
    });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/normalize-drafts') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const dryRun = Boolean(body.dryRun);
    const appCode = String(body.appCode || '').trim();
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 2000) : [];
    const targetVatRate = body.targetVatRate === null || body.targetVatRate === false || body.targetVatRate === undefined || body.targetVatRate === '' || body.targetVatRate === 'keep'
      ? null
      : (Number.isFinite(Number(body.targetVatRate)) ? Number(body.targetVatRate) : null);
    const customItemName = String(body.itemName || '').trim();
    const customItemCode = String(body.itemCode || '').trim();
    const customUnit = String(body.unit || '').trim();
    const replaceGenericItems = Boolean(body.replaceGenericItems || customItemName);
    // TUYỆT ĐỐI CHỈ chuẩn hóa bản nháp chưa phát hành (draft/failed) - không chạm hóa đơn đã phát hành hay XML đã ký.
    let rows;
    if (ids.length > 0) {
      const placeholders = ids.map(() => '?').join(',');
      rows = await db.prepare(`SELECT * FROM tax_hub_einvoices WHERE id IN (${placeholders}) AND status IN ('draft', 'failed') ORDER BY created_at DESC`).all(...ids);
    } else {
      const where = ["status IN ('draft', 'failed')"];
      const params = [];
      if (appCode && appCode !== 'all') { where.push('LOWER(app_code) = LOWER(?)'); params.push(appCode); }
      rows = await db.prepare(`SELECT * FROM tax_hub_einvoices WHERE ${where.join(' AND ')} ORDER BY created_at DESC`).all(...params);
    }
    const ts = nowIso();
    let updatedCount = 0;
    let unchangedCount = 0;
    let vatRecalculatedCount = 0;
    let itemUpdatedCount = 0;
    for (const r of rows) {
      const curBuyer = safeJsonParse(r.buyer_json, {});
      const normalized = resolveCompliantEInvoiceBuyer(curBuyer, {
        externalId: r.external_id,
        referenceCode: r.reference_code,
        policy,
      });
      const curItems = safeJsonParse(r.items_json, []);
      const totalAmt = Math.round(Number(r.total_amount || 0));
      let nextVatRate = Number(r.vat_rate || 0);
      let nextSubtotal = Math.round(Number(r.subtotal_amount || 0));
      let nextVatAmount = Math.round(Number(r.vat_amount || 0));
      const shouldRecalcVat = targetVatRate !== null && nextVatRate !== targetVatRate && totalAmt > 0;
      if (shouldRecalcVat) {
        nextVatRate = targetVatRate;
        nextSubtotal = nextVatRate > 0 ? Math.round(totalAmt / (1 + nextVatRate / 100)) : totalAmt;
        nextVatAmount = totalAmt - nextSubtotal;
      }
      let rowItemChanged = false;
      const normalizedItems = Array.isArray(curItems) ? curItems.map((it) => {
        const curName = String(it?.name || it?.item_name || '').trim();
        let nextItem = { ...it };
        if (customItemName && (replaceGenericItems ? isGenericEInvoiceItemName(curName) || ids.length > 0 : false)) {
          nextItem = {
            ...nextItem,
            name: customItemName,
            item_name: customItemName,
            ...(customItemCode ? { item_code: customItemCode } : {}),
            ...(customUnit ? { unit: customUnit } : {}),
          };
          if (curName !== customItemName) rowItemChanged = true;
        } else if (['Nạp số dư dịch vụ trả trước', 'Dịch vụ số', 'WALLET_TOPUP'].includes(curName)) {
          nextItem = { ...nextItem, name: '', item_name: '' };
          rowItemChanged = true;
        }
        if (shouldRecalcVat) {
          const lineTotal = curItems.length === 1 ? totalAmt : Math.round(Number(it?.total_amount ?? ((Number(it?.amount || 0)) + Number(it?.tax_amount || 0))));
          const lineSub = curItems.length === 1 ? nextSubtotal : (nextVatRate > 0 ? Math.round(lineTotal / (1 + nextVatRate / 100)) : lineTotal);
          const lineTax = lineTotal - lineSub;
          const qty = Math.max(1, Number(it?.quantity || 1));
          nextItem = {
            ...nextItem,
            quantity: qty,
            unit_price: Math.round(lineSub / qty),
            amount: lineSub,
            tax_rate: nextVatRate,
            tax_amount: lineTax,
            total_amount: lineTotal,
          };
        }
        return nextItem;
      }) : curItems;
      const changed = JSON.stringify(curBuyer) !== JSON.stringify(normalized)
        || JSON.stringify(curItems) !== JSON.stringify(normalizedItems)
        || shouldRecalcVat;
      if (!changed) {
        unchangedCount += 1;
        continue;
      }
      updatedCount += 1;
      if (shouldRecalcVat) vatRecalculatedCount += 1;
      if (rowItemChanged) itemUpdatedCount += 1;
      if (!dryRun) {
        await db.prepare('UPDATE tax_hub_einvoices SET buyer_json = ?, items_json = ?, subtotal_amount = ?, vat_rate = ?, vat_amount = ?, updated_at = ? WHERE id = ? AND status IN (\'draft\', \'failed\')')
          .run(JSON.stringify(normalized), JSON.stringify(normalizedItems), nextSubtotal, nextVatRate, nextVatAmount, ts, r.id);
      }
    }
    if (!dryRun && updatedCount > 0) {
      await recordAuditEvent(actor.id, 'tax_hub.einvoice.normalize_drafts', 'tax_hub_einvoices', appCode || 'all', {
        updatedCount,
        unchangedCount,
        vatRecalculatedCount,
        itemUpdatedCount,
        targetVatRate,
        customItemName: customItemName || undefined,
      });
    }
    sendJson(response, 200, { dryRun, totalScanned: rows.length, updatedCount, unchangedCount, vatRecalculatedCount, itemUpdatedCount });
    return true;
  }

  async function runPreIssueComplianceScan({ ids = [], appCode = '', limit = 50, rowsOverride = null, linkCtx = null } = {}) {
    const cfg = await getSePayConfigInternal();
    const [historicalBaseline, ctx, eventRows, internalTransferRows] = await Promise.all([
      getHistoricalIssuedBaseline(policy, cfg),
      linkCtx ? Promise.resolve(linkCtx) : buildInvoiceBankCashContext(),
      db.prepare('SELECT id, bank_tx_id, shop_id FROM tax_hub_events').all().catch(() => []),
      db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_internal_transfers'").all().catch(() => []),
    ]);
    const internalBankIdSet = new Set();
    const internalCashIdSet = new Set();
    for (const row of (internalTransferRows || [])) {
      const p = safeJsonParse(row.payload_json, {});
      for (const bId of [p.bankTxId, p.sourceBankTxId, p.targetBankTxId]) {
        if (bId) internalBankIdSet.add(String(bId).trim());
      }
      for (const cId of [p.cashTransactionId, p.inCashId, p.outCashId, p.sourceCashId, p.targetCashId]) {
        if (cId) internalCashIdSet.add(String(cId).trim());
      }
    }
    const eventById = new Map((eventRows || []).map((e) => [e.id, e]));
    let rows = rowsOverride;
    if (!rows) {
      if (ids.length > 0) {
        const placeholders = ids.map(() => '?').join(',');
        rows = await db.prepare(`SELECT * FROM tax_hub_einvoices WHERE id IN (${placeholders}) AND status IN ('draft', 'failed') ORDER BY created_at DESC`).all(...ids);
      } else {
        const where = ["status IN ('draft', 'failed')"];
        const params = [];
        if (appCode && appCode !== 'all') { where.push('LOWER(app_code) = LOWER(?)'); params.push(appCode); }
        rows = await db.prepare(`SELECT * FROM tax_hub_einvoices WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`).all(...params, limit);
      }
    }
    const vatCounts = new Map();
    const itemCounts = new Map();
    const candidateDetails = [];
    let genericItemCount = 0;
    let vatMismatchCount = 0;
    let intermediaryBuyerCount = 0;
    let nonDefaultBuyerCount = 0;
    let missingShopSourceCount = 0;
    let missingSourceDocCount = 0;
    let emptyItemNameCount = 0;
    let amountMismatchCount = 0;
    let blockingCount = 0;
    const summaryWarningsMap = new Map();
    const blockingReasonsMap = new Map();

    for (const r of rows) {
      const evRow = r.event_id ? (eventById.get(r.event_id) || null) : null;
      const link = resolveInvoiceBankAndCashLink(r, evRow, ctx);
      const check = inspectEInvoiceComplianceWarnings(r, { historicalBaseline });
      const buyer = safeJsonParse(r.buyer_json, {});
      const itemsArr = safeJsonParse(r.items_json, []);
      const rawFirstItemName = Array.isArray(itemsArr) && itemsArr[0]
        ? String(itemsArr[0].item_name || itemsArr[0].name || '').trim()
        : '';
      const totalAmt = Math.round(Number(r.total_amount || 0));
      const rowBlockingReasons = [];

      if (link.feeEvidenceRequired) {
        rowBlockingReasons.push(FEE_EVIDENCE_REQUIRED);
        blockingReasonsMap.set('PLATFORM_FEE_EVIDENCE_REQUIRED', FEE_EVIDENCE_REQUIRED);
      }
      const linkedCashCreditAcc = link.cashTx ? extractCreditAccountFromCashRow(link.cashTx) : '';
      const isNonSalesInternal = Boolean(
        (link.cashTx && isNonRevenueBankCashVoucher(link.cashTx.category, linkedCashCreditAcc, link.cashTx.note || ''))
        || (link.cashTx?.id && internalCashIdSet.has(String(link.cashTx.id).trim()))
        || (link.bankTxId && internalBankIdSet.has(String(link.bankTxId).trim())),
      );
      if (isNonSalesInternal) {
        const msg = 'Giao dịch gốc là chuyển tiền nội bộ, góp vốn hoặc xác nhận tài khoản ngân hàng (không phải doanh thu). Cấm phát hành hóa đơn điện tử.';
        rowBlockingReasons.push(msg);
        blockingReasonsMap.set('NON_SALES_INTERNAL_TRANSFER', msg);
      }
      if (!link.hasValidSourceDoc) {
        missingSourceDocCount += 1;
        const msg = link.bankTxId && !link.cashTx
          ? 'Giao dịch ngân hàng chưa ghi sổ Thu chi (Đã hoàn thành).'
          : link.cashTx?.status === 'Chờ duyệt'
            ? 'Phiếu thu liên kết đang Chờ duyệt.'
            : 'Chưa gắn Sao kê NH -> Thu chi hoặc Chứng từ bán hàng hợp lệ.';
        rowBlockingReasons.push(msg);
        blockingReasonsMap.set('MISSING_SOURCE_DOCUMENT', msg);
      }
      if (!link.shopId || !link.shopActive) {
        missingShopSourceCount += 1;
        const msg = !link.shopId
          ? 'Chưa chọn Nguồn thu (bắt buộc có Nguồn thu mới được xuất hóa đơn).'
          : `Nguồn thu "${link.shopName || link.shopId}" đã ngừng hoạt động hoặc không tồn tại.`;
        rowBlockingReasons.push(msg);
        blockingReasonsMap.set('MISSING_REVENUE_SOURCE', msg);
      }
      if (!rawFirstItemName) {
        emptyItemNameCount += 1;
        const msg = 'Chưa có Tên hàng hóa, dịch vụ trên hóa đơn.';
        rowBlockingReasons.push(msg);
        blockingReasonsMap.set('MISSING_ITEM_NAME', msg);
      }
      if (link.salesDoc && Number(link.salesDoc.amount || 0) > 0 && Math.abs(totalAmt - Math.round(Number(link.salesDoc.amount))) > 1) {
        amountMismatchCount += 1;
        const msg = `Tổng tiền hóa đơn (${totalAmt.toLocaleString('vi-VN')} đ) lệch Chứng từ bán hàng ${link.salesDoc.code} (${Math.round(Number(link.salesDoc.amount)).toLocaleString('vi-VN')} đ).`;
        rowBlockingReasons.push(msg);
        blockingReasonsMap.set('AMOUNT_MISMATCH_SALES_DOC', msg);
      }
      if (rowBlockingReasons.length > 0) {
        blockingCount += 1;
      }

      if (check.hasGenericItemName) genericItemCount += 1;
      if (check.hasIntermediaryBuyer) intermediaryBuyerCount += 1;
      if (check.hasNonDefaultBuyerName) nonDefaultBuyerCount += 1;
      if (check.itemWarnings.some((w) => w.code === 'VAT_RATE_DIFFERS_FROM_HISTORICAL')) vatMismatchCount += 1;
      for (const w of check.itemWarnings) {
        if (!summaryWarningsMap.has(w.code)) summaryWarningsMap.set(w.code, w.message);
      }
      vatCounts.set(check.primaryVatRate, (vatCounts.get(check.primaryVatRate) || 0) + 1);
      const itemKey = `${check.primaryItemName}::${check.primaryVatRate}`;
      const existingItem = itemCounts.get(itemKey) || {
        itemName: check.primaryItemName,
        itemCode: check.primaryItemCode,
        unit: check.primaryUnit,
        vatRate: check.primaryVatRate,
        isGeneric: check.hasGenericItemName,
        count: 0,
      };
      existingItem.count += 1;
      itemCounts.set(itemKey, existingItem);
      const sourceTypeLabel = link.hasBankAndCash && link.hasValidSalesDoc
        ? `Sao kê NH (${link.cashTransactionCode}) + Đơn ${link.salesDocCode}`
        : link.hasBankAndCash
          ? `Sao kê NH -> Thu chi (${link.cashTransactionCode})`
          : link.hasValidSalesDoc
            ? `Chứng từ bán hàng (${link.salesDocCode})`
            : link.bankTxId
              ? 'Có sao kê, chưa Thu chi'
              : 'Chưa có chứng từ nguồn';
      candidateDetails.push({
        id: r.id,
        referenceCode: r.reference_code,
        issuedDate: r.issued_date,
        totalAmount: totalAmt,
        buyerName: String(buyer?.name || DEFAULT_CONSUMER_BUYER_NAME),
        shopId: link.shopId,
        shopName: link.shopName || '',
        hasShopSource: link.shopActive,
        hasValidSourceDoc: link.hasValidSourceDoc,
        sourceTypeLabel,
        blockingReason: rowBlockingReasons.join(' '),
        hasIntermediaryBuyer: check.hasIntermediaryBuyer,
        intermediaryProvider: check.intermediaryProvider,
        hasNonDefaultBuyerName: check.hasNonDefaultBuyerName,
        primaryItemName: check.primaryItemName,
        primaryItemCode: check.primaryItemCode,
        primaryUnit: check.primaryUnit,
        primaryVatRate: check.primaryVatRate,
        hasGenericItemName: check.hasGenericItemName,
        warnings: check.itemWarnings,
      });
    }

    return {
      totalCandidates: rows.length,
      canIssue: blockingCount === 0,
      blockingCount,
      missingShopSourceCount,
      missingSourceDocCount,
      emptyItemNameCount,
      amountMismatchCount,
      blockingCode: blockingReasonsMap.keys().next().value || null,
      blockingReasons: [...blockingReasonsMap.values()],
      genericItemCount,
      vatMismatchCount,
      intermediaryBuyerCount,
      nonDefaultBuyerCount,
      requiresConfirmation: blockingCount > 0 || genericItemCount > 0 || vatMismatchCount > 0 || intermediaryBuyerCount > 0 || nonDefaultBuyerCount > 0,
      dominantSpecificItem: historicalBaseline.dominantSpecificItem,
      suggestions: historicalBaseline.suggestions,
      vatDistribution: [...vatCounts.entries()].map(([vatRate, count]) => ({ vatRate, count })).sort((a, b) => b.count - a.count),
      itemDistribution: [...itemCounts.values()].sort((a, b) => b.count - a.count),
      warnings: [...blockingReasonsMap.values(), ...summaryWarningsMap.values()],
      sampleCandidates: candidateDetails.slice(0, 20),
    };
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/pre-issue-check') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 2000) : [];
    const appCode = String(body.appCode || '').trim();
    const limit = Math.min(2000, Math.max(1, Number(body.limit || 50)));
    const scan = await runPreIssueComplianceScan({ ids, appCode, limit });
    sendJson(response, 200, scan);
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/batch-issue') {
    const cfg = await getSePayConfigInternal();
    const client = createSePayEInvoiceClient({
      environment: cfg.einvoiceEnvironment,
      clientId: cfg.einvoiceClientId,
      clientSecret: cfg.einvoiceClientSecret,
      baseUrl: cfg.einvoiceBaseUrl || undefined,
    });
    const body = parseJsonOrThrow(await readRawBody(request));
    const settings = await resolveSepayIssueSettings(cfg, client, body.providerAccountId);
    if (!settings.providerAccountId) {
      sendJson(response, 422, { message: 'Chưa chọn tài khoản nhà cung cấp HĐĐT trong cấu hình SePay.' });
      return true;
    }
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 2000) : [];
    const appCode = String(body.appCode || '').trim();
    const limit = Math.min(2000, Math.max(1, Number(body.limit || 20)));
    let rows;
    if (ids.length > 0) {
      const placeholders = ids.map(() => '?').join(',');
      rows = await db.prepare(`SELECT * FROM tax_hub_einvoices WHERE id IN (${placeholders}) ORDER BY created_at DESC`).all(...ids);
    } else {
      const where = ["status IN ('draft', 'failed')"];
      const params = [];
      if (appCode && appCode !== 'all') { where.push('LOWER(app_code) = LOWER(?)'); params.push(appCode); }
      rows = await db.prepare(`SELECT * FROM tax_hub_einvoices WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`).all(...params, limit);
    }
    const linkCtx = await buildInvoiceBankCashContext();
    const issuableRows = rows.filter((r) => ['draft', 'failed'].includes(r.status));
    if (issuableRows.length > 0) {
      const scan = await runPreIssueComplianceScan({ rowsOverride: issuableRows, linkCtx });
      if (scan.blockingCount > 0) {
        sendJson(response, 422, {
          cannotBypass: true,
          requiresConfirmation: false,
          warningCode: scan.blockingCode,
          message: scan.blockingReasons[0] || `Có ${scan.blockingCount}/${issuableRows.length} hóa đơn chưa đủ điều kiện Nguồn thu hoặc chứng từ nguồn để xuất hóa đơn.`,
          preIssueCheck: scan,
        });
        return true;
      }
      if (!body.confirmWarnings && (scan.intermediaryBuyerCount > 0 || scan.genericItemCount > 0 || scan.nonDefaultBuyerCount > 0)) {
        const warningCode = scan.intermediaryBuyerCount > 0
          ? 'INTERMEDIARY_BUYER_NAME'
          : scan.genericItemCount > 0
            ? 'GENERIC_ITEM_NAME'
            : 'NON_DEFAULT_BUYER_NAME';
        const warningMsg = scan.intermediaryBuyerCount > 0
          ? `Cảnh báo đỏ: Có ${scan.intermediaryBuyerCount}/${issuableRows.length} hóa đơn đang ghi tên người mua là đơn vị trung gian thanh toán / ví điện tử (${scan.sampleCandidates.find((c) => c.hasIntermediaryBuyer)?.buyerName || 'Ví MoMo / ShopeePay / Zion'}). Cần đổi về "${DEFAULT_CONSUMER_BUYER_NAME}" trước khi phát hành CQT.`
          : scan.genericItemCount > 0
            ? `Cảnh báo: Có ${scan.genericItemCount}/${issuableRows.length} hóa đơn nháp chưa có tên hàng hóa cụ thể. Vui lòng thiết lập sản phẩm trong Nguồn thu hoặc sửa trực tiếp trước khi phát hành CQT.`
            : `Cảnh báo: Có ${scan.nonDefaultBuyerCount}/${issuableRows.length} hóa đơn có tên người mua khác mặc định "${DEFAULT_CONSUMER_BUYER_NAME}". Vui lòng kiểm tra xác nhận trước khi phát hành CQT.`;
        sendJson(response, 422, {
          requiresConfirmation: true,
          warningCode,
          message: warningMsg,
          preIssueCheck: scan,
        });
        return true;
      }
    }
    const ts = nowIso();
    let issuedCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    const results = [];
    beginEInvoiceJob('batch_issue', 'Đang phát hành hóa đơn hàng loạt', rows.length);
    try {
      for (const row of rows) {
        if (!['draft', 'failed'].includes(row.status)) {
          skippedCount += 1;
          tickEInvoiceJob({ skipped: true });
          results.push({ id: row.id, referenceCode: row.reference_code, status: 'skipped', message: 'Không ở trạng thái nháp/lỗi.' });
          continue;
        }
        const res = await issueTaxHubEInvoiceRow({
          row,
          client,
          providerAccountId: settings.providerAccountId,
          resolvedTemplateCode: settings.resolvedTemplateCode,
          resolvedInvoiceSeries: settings.resolvedInvoiceSeries,
          allowedTemplates: settings.allowedTemplates,
          policy,
          cfg,
          isDraft: false,
          ts,
          linkCtx,
        });
        if (res.ok) {
          issuedCount += 1;
          tickEInvoiceJob({ ok: true });
          results.push({ id: row.id, referenceCode: row.reference_code, status: res.invoice.status, ok: true });
        } else {
          failedCount += 1;
          tickEInvoiceJob({ ok: false, error: res.error });
          results.push({ id: row.id, referenceCode: row.reference_code, status: 'failed', ok: false, message: res.error });
        }
      }
    } finally {
      finishEInvoiceJob();
    }
    await recordAuditEvent(actor.id, 'tax_hub.einvoice.batch_issue', 'tax_hub_einvoices', appCode || 'batch', { totalRequested: rows.length, issuedCount, failedCount, skippedCount });
    sendJson(response, 200, { totalProcessed: rows.length, issuedCount, failedCount, skippedCount, results });
    return true;
  }

  async function replaceTaxHubEInvoiceRow({ row, client, settings, policy, cfg, reason, targetVatRate = 10, itemName = '', itemCode = '', unit = '', buyerOverride = null, resetBuyerToConsumer = false, ts }) {
    if (row.status !== 'issued') {
      return { ok: false, error: `Hóa đơn ${row.reference_code} đang ở trạng thái ${row.status}, chỉ thay thế được hóa đơn đã phát hành.` };
    }
    const realRowEnv = inferRealEInvoiceEnvironment(row.environment, '', row.pdf_url, row.xml_url);
    if (cfg?.einvoiceEnvironment === 'production' && realRowEnv !== 'production' && !row.cqt_code) {
      return { ok: false, skipped: true, error: `Hóa đơn ${row.reference_code} (${row.invoice_series}) thuộc môi trường thử nghiệm Sandbox cũ, bỏ qua trên Production.` };
    }
    const existingChild = await db.prepare("SELECT id, reference_code, status, total_amount FROM tax_hub_einvoices WHERE parent_einvoice_id = ? AND adjustment_type = 'replace' AND status NOT IN ('cancelled', 'voided_draft') ORDER BY created_at DESC LIMIT 1").get(row.id);
    if (existingChild && ['issued', 'processing', 'adjusted', 'replaced', 'queued'].includes(String(existingChild.status || '').toLowerCase())) {
      return { ok: false, error: `Hóa đơn ${row.reference_code} đã có hóa đơn thay thế (${existingChild.reference_code}), không tạo trùng.` };
    }
    const reusableDraftChild = existingChild && ['draft', 'failed'].includes(String(existingChild.status || '').toLowerCase()) ? existingChild : null;
    const existingBuyer = safeJsonParse(row.buyer_json, {});
    const forceConsumer = Boolean(resetBuyerToConsumer || detectPaymentIntermediaryBuyer(existingBuyer?.name).isIntermediary);
    const rawBuyer = forceConsumer
      ? {
        ...existingBuyer,
        name: DEFAULT_CONSUMER_BUYER_NAME,
        companyName: '',
        taxCode: '',
        type: 'individual',
        ...(buyerOverride && typeof buyerOverride === 'object' ? buyerOverride : {}),
      }
      : {
        ...existingBuyer,
        ...(buyerOverride && typeof buyerOverride === 'object' ? buyerOverride : {}),
      };
    const buyer = resolveCompliantEInvoiceBuyer(rawBuyer, {
      externalId: row.external_id,
      referenceCode: row.reference_code,
      policy,
    });
    const curItems = safeJsonParse(row.items_json, []);
    let totalAmt = Math.round(Number(row.total_amount || 0));
    if (totalAmt > 0 && (row.bank_tx_id || row.cash_transaction_id)) {
      const bankSrc = row.bank_tx_id
        ? await db.prepare('SELECT amount FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(row.bank_tx_id).catch(() => null)
        : null;
      const cashSrc = row.cash_transaction_id
        ? await db.prepare("SELECT amount FROM finance_cash_transactions WHERE id = ? AND status <> 'Đã hủy' LIMIT 1").get(row.cash_transaction_id).catch(() => null)
        : null;
      const srcAmt = bankSrc ? Math.round(Math.abs(Number(bankSrc.amount || 0))) : (cashSrc ? Math.round(Math.abs(Number(cashSrc.amount || 0))) : 0);
      if (srcAmt > 0 && Math.abs(totalAmt - srcAmt) > 0 && Math.abs(totalAmt - srcAmt) <= 10) {
        totalAmt = srcAmt;
      }
    }
    const nextVatRate = Number.isFinite(Number(targetVatRate)) ? Number(targetVatRate) : Number(row.vat_rate || 10);
    const singleLineQty = Array.isArray(curItems) && curItems.length === 1 ? Math.max(0.0001, Number(curItems[0]?.quantity || 1)) : 1;
    const headerCalc = exactPreTaxLine(totalAmt, singleLineQty, nextVatRate);
    const nextSubtotal = totalAmt > 0 ? headerCalc.subtotal : Math.round(Number(row.subtotal_amount || 0));
    const nextVatAmount = totalAmt > 0 ? headerCalc.vatAmount : Math.round(Number(row.vat_amount || 0));
    const overrideItemName = String(itemName || '').trim();
    const overrideItemCode = String(itemCode || '').trim();
    const overrideUnit = String(unit || '').trim();
    let inheritedShopId = String(row.shop_id || '').trim();
    if (!inheritedShopId && row.app_code) {
      const matchedShop = await db.prepare('SELECT id FROM shop_sources WHERE LOWER(code) = LOWER(?) LIMIT 1').get(String(row.app_code).trim()).catch(() => null);
      if (matchedShop?.id) inheritedShopId = String(matchedShop.id);
    }
    const linkedShopRow = inheritedShopId
      ? await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(inheritedShopId).catch(() => null)
      : null;
    const defaultItemName = String(linkedShopRow?.default_item_name || '').trim();
    const defaultUnit = String(linkedShopRow?.default_unit || cfg?.einvoiceDefaultUnit || 'Lần').trim();
    const nextItems = (Array.isArray(curItems) && curItems.length > 0 ? curItems : [{ name: '', unit: defaultUnit, quantity: 1, total_amount: totalAmt }]).map((it, idx, arr) => {
      const curName = String(it?.name || it?.item_name || '').trim();
      const betterName = overrideItemName
        || (['Nạp số dư dịch vụ trả trước', 'Dịch vụ số', 'WALLET_TOPUP', ''].includes(curName) ? defaultItemName : curName);
      const lineTotal = arr.length === 1 ? totalAmt : Math.round(Number(it?.total_amount ?? (Number(it?.amount || 0) + Number(it?.tax_amount || 0))));
      const qty = Math.max(0.0001, Number(it?.quantity || 1));
      const lineCalc = exactPreTaxLine(lineTotal, qty, nextVatRate);
      return {
        line_number: idx + 1,
        line_type: 1,
        item_code: overrideItemCode || String(it?.item_code || it?.code || `DV${idx + 1}`),
        item_name: betterName,
        name: betterName,
        unit: overrideUnit || String(it?.unit || defaultUnit),
        quantity: Number(it?.quantity || 1),
        unit_price: lineCalc.unitPrice,
        amount: lineCalc.subtotal,
        tax_rate: nextVatRate,
        tax_amount: lineCalc.vatAmount,
        total_amount: lineTotal,
      };
    });
    const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
    const childRef = reusableDraftChild?.reference_code || `${row.reference_code}-TT1`;
    const cleanReason = String(reason || `Thay thế hóa đơn số ${row.invoice_number || ''} ký hiệu ${row.invoice_series || ''} theo NĐ 254/2026/NĐ-CP và thuế suất ${nextVatRate}%`).trim().slice(0, 255);
    const apiPayload = {
      provider_account_id: settings.providerAccountId,
      original_invoice_reference_code: row.reference_code,
      reference_code: childRef,
      issued_date: vnNow,
      currency: row.currency || 'VND',
      payment_method: 'TM/CK',
      is_draft: false,
      notes: cleanReason,
      total_amount: totalAmt,
      buyer: {
        type: buyer.type === 'organization' ? 'company' : 'personal',
        name: buyer.name || DECREE_254_CONSUMER_LABEL,
        tax_code: buyer.taxCode || undefined,
        address: buyer.address || undefined,
        email: buyer.email || undefined,
        phone: buyer.phone || undefined,
      },
      items: nextItems.map((it) => ({
        line_number: it.line_number,
        line_type: 1,
        item_code: it.item_code,
        item_name: it.item_name,
        unit: it.unit,
        quantity: it.quantity,
        unit_price: it.unit_price,
        tax_rate: it.tax_rate,
        tax_amount: Math.round(Number(it.tax_amount || 0)),
      })),
    };
    try {
      const res = await client.replaceInvoice(apiPayload);
      const trackingCode = res?.data?.tracking_code || childRef;
      const childId = reusableDraftChild?.id || randomUUID();
      const childEnv = 'production';
      // Giữ nguyên XML/PDF/mã CQT của hóa đơn gốc; đánh dấu đã thay thế và kế thừa đầy đủ nguồn thu, sao kê, phiếu thu sang hóa đơn thay thế mới.
      await db.prepare('UPDATE tax_hub_einvoices SET status = ?, adjustment_type = ?, updated_at = ? WHERE id = ?')
        .run('replaced', 'replace', ts, row.id);
      if (reusableDraftChild) {
        await db.prepare(`UPDATE tax_hub_einvoices SET
          environment = ?, provider_account_id = ?, template_code = ?, invoice_series = ?, issued_date = ?, currency = ?,
          subtotal_amount = ?, vat_rate = ?, vat_amount = ?, total_amount = ?, buyer_json = ?, items_json = ?,
          status = 'processing', tracking_code = ?, last_error = '', provider_response_json = ?, updated_at = ?
          WHERE id = ?`)
          .run(
            childEnv, settings.providerAccountId,
            settings.resolvedTemplateCode || row.template_code || '1',
            settings.resolvedInvoiceSeries || row.invoice_series || 'C26TKN',
            vnNow, row.currency || 'VND',
            nextSubtotal, nextVatRate, nextVatAmount, totalAmt,
            JSON.stringify(buyer), JSON.stringify(nextItems),
            trackingCode, JSON.stringify(res || {}), ts, childId,
          );
      } else {
        await db.prepare(`INSERT INTO tax_hub_einvoices (
          id, event_id, bank_tx_id, cash_transaction_id, company_id, shop_id,
          app_code, external_id, reference_code, provider, environment, provider_account_id,
          template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
          subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
          tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
          provider_response_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'sepay', ?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, 'processing', ?, '', '', ?, 'replace', '', ?, ?, ?)`)
          .run(
            childId, row.event_id, row.bank_tx_id || '', row.cash_transaction_id || '', row.company_id || '', inheritedShopId,
            row.app_code, `${row.external_id}-TT1`, childRef,
            childEnv, settings.providerAccountId,
            settings.resolvedTemplateCode || row.template_code || '1',
            settings.resolvedInvoiceSeries || row.invoice_series || 'C26TKN',
            vnNow, row.currency || 'VND',
            nextSubtotal, nextVatRate, nextVatAmount, totalAmt,
            JSON.stringify(buyer), JSON.stringify(nextItems),
            trackingCode, row.id, JSON.stringify(res || {}), ts, ts,
          );
      }
      await syncEInvoicesToGeneralLedger({ policy }).catch(error => logger.error('einvoice_ledger_sync_failed', { code: error.code || 'SYNC_FAILED' }));
      const updatedParent = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(row.id);
      const childRow = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(childId);
      await notifyOwningApp(row.app_code, 'invoice.adjusted', {
        ...serializeEInvoiceRow(updatedParent),
        replacementInvoice: serializeEInvoiceRow(childRow),
        action: 'replace',
        reason: cleanReason,
      });
      return { ok: true, invoice: serializeEInvoiceRow(updatedParent), replacementInvoice: serializeEInvoiceRow(childRow), providerResponse: res };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/batch-replace') {
    const cfg = await getSePayConfigInternal();
    const client = createSePayEInvoiceClient({
      environment: cfg.einvoiceEnvironment,
      clientId: cfg.einvoiceClientId,
      clientSecret: cfg.einvoiceClientSecret,
      baseUrl: cfg.einvoiceBaseUrl || undefined,
    });
    const body = parseJsonOrThrow(await readRawBody(request));
    const settings = await resolveSepayIssueSettings(cfg, client, body.providerAccountId);
    if (!settings.providerAccountId) {
      sendJson(response, 422, { message: 'Chưa chọn tài khoản nhà cung cấp HĐĐT trong cấu hình SePay.' });
      return true;
    }
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 2000) : [];
    if (!ids.length) {
      sendJson(response, 422, { message: 'Cần chọn ít nhất 1 hóa đơn đã phát hành để thay thế.' });
      return true;
    }
    const reason = String(body.reason || '').trim();
    const targetVatRate = body.targetVatRate === undefined || body.targetVatRate === null || body.targetVatRate === '' ? 10 : Number(body.targetVatRate);
    const overrideItemName = String(body.itemName || '').trim();
    const overrideItemCode = String(body.itemCode || '').trim();
    const overrideUnit = String(body.unit || '').trim();
    const resetBuyerToConsumer = body.resetBuyerToConsumer !== false;
    const buyerOverride = body.buyer && typeof body.buyer === 'object' ? body.buyer : null;
    const placeholders = ids.map(() => '?').join(',');
    const rows = await db.prepare(`SELECT * FROM tax_hub_einvoices WHERE id IN (${placeholders}) ORDER BY created_at ASC`).all(...ids);
    const ts = nowIso();
    let replacedCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    const results = [];
    beginEInvoiceJob('batch_replace', 'Đang thay thế hóa đơn hàng loạt', rows.length);
    try {
      for (const row of rows) {
        if (row.status !== 'issued') {
          skippedCount += 1;
          tickEInvoiceJob({ skipped: true });
          results.push({ id: row.id, referenceCode: row.reference_code, ok: false, status: 'skipped', message: 'Chỉ thay thế được hóa đơn ở trạng thái đã phát hành.' });
          continue;
        }
        const res = await replaceTaxHubEInvoiceRow({
          row,
          client,
          settings,
          policy,
          cfg,
          reason,
          targetVatRate,
          itemName: overrideItemName,
          itemCode: overrideItemCode,
          unit: overrideUnit,
          buyerOverride,
          resetBuyerToConsumer,
          ts,
        });
        if (res.ok) {
          replacedCount += 1;
          tickEInvoiceJob({ ok: true });
          results.push({ id: row.id, referenceCode: row.reference_code, replacementReferenceCode: res.replacementInvoice?.referenceCode, ok: true });
        } else if (res.skipped) {
          skippedCount += 1;
          tickEInvoiceJob({ skipped: true });
          results.push({ id: row.id, referenceCode: row.reference_code, ok: false, status: 'skipped', message: res.error });
        } else {
          failedCount += 1;
          tickEInvoiceJob({ ok: false, error: res.error });
          results.push({ id: row.id, referenceCode: row.reference_code, ok: false, message: res.error });
        }
      }
    } finally {
      finishEInvoiceJob();
    }
    await recordAuditEvent(actor.id, 'tax_hub.einvoice.batch_replace', 'tax_hub_einvoices', 'batch', { totalRequested: rows.length, replacedCount, failedCount, skippedCount, targetVatRate });
    sendJson(response, 200, { totalProcessed: rows.length, replacedCount, failedCount, skippedCount, results });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/sync-from-sepay') {
    const cfg = await getSePayConfigInternal({ strict: true });
    if (!cfg.einvoiceClientId || !cfg.einvoiceClientSecret) {
      sendJson(response, 422, { message: 'Chưa cấu hình Client ID hoặc Client Secret cho SePay eInvoice.' });
      return true;
    }
    const client = createSePayEInvoiceClient({
      environment: cfg.einvoiceEnvironment,
      clientId: cfg.einvoiceClientId,
      clientSecret: cfg.einvoiceClientSecret,
      baseUrl: cfg.einvoiceBaseUrl || undefined,
    });
    const body = parseJsonOrThrow(await readRawBody(request));
    const maxPages = Math.min(200, Math.max(1, Number(body.maxPages || 200)));
    const perPage = Math.min(100, Math.max(10, Number(body.perPage || 100)));
    const pullRes = await pullAndUpsertSePayEInvoices({
      cfg,
      client,
      maxPages,
      perPage,
      fetchDetails: body.fetchDetails !== false,
      trackJob: true,
    });
    if (maxPages >= 50 && pullRes.pagesFetched > 0) {
      await setSetting(SETTING_SEPAY_BACKFILL, JSON.stringify({
        at: nowIso(),
        fetched: pullRes.fetched,
        pagesFetched: pullRes.pagesFetched,
        created: pullRes.created,
        updated: pullRes.updated,
        remoteHasMore: Boolean(pullRes.remoteHasMore),
      }));
    }
    await syncOpenVatTaxObligations(db);
    await recordAuditEvent(actor.id, 'tax_hub.einvoice.sync_from_sepay', 'tax_hub_einvoices', 'sepay', pullRes);
    sendJson(response, 200, pullRes);
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/import-sepay-file') {
    const cfg = await getSePayConfigInternal();
    const rawBody = await readRawBody(request, 25 * 1024 * 1024);
    const body = parseJsonOrThrow(rawBody);
    const normalized = normalizeSePayImportPayload(body);
    if (!normalized.length) {
      sendJson(response, 422, { message: 'Không tìm thấy dòng hóa đơn hợp lệ trong tệp SePay.' });
      return true;
    }

    const [existingRows, eventRows, linkCtx] = await Promise.all([
      db.prepare('SELECT * FROM tax_hub_einvoices').all(),
      db.prepare('SELECT id, external_id, payment_code, bank_tx_id FROM tax_hub_events').all(),
      buildInvoiceBankCashContext(),
    ]);

    const existingByRef = new Map();
    const existingBySeriesNum = new Map();
    for (const r of existingRows) {
      const ref = String(r.reference_code || '').trim();
      if (ref) existingByRef.set(ref, r);
      const s = String(r.invoice_series || '').trim().toUpperCase();
      const n = String(r.invoice_number || '').trim();
      if (s && n) existingBySeriesNum.set(`${s}|${String(Number(n) || n)}`, r);
    }

    const eventByPaymentCode = new Map();
    const eventByExternalId = new Map();
    for (const ev of eventRows) {
      if (ev.payment_code) eventByPaymentCode.set(String(ev.payment_code).trim().toUpperCase(), ev);
      if (ev.external_id) eventByExternalId.set(String(ev.external_id).trim().toUpperCase(), ev);
    }

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let linkedBankCount = 0;
    let linkedCashCount = 0;
    let linkedParentCount = 0;
    let issuedWithoutCashCount = 0;
    const ts = nowIso();
    const upsertedEntries = [];

    for (const item of normalized) {
      const refCode = String(item.referenceCode || '').trim();
      const series = String(item.invoiceSeries || cfg.einvoiceSeries || 'C26TKN').trim().toUpperCase();
      const invNum = String(item.invoiceNumber || '').trim();
      const seriesNumKey = series && invNum ? `${series}|${String(Number(invNum) || invNum)}` : '';
      const existing = (refCode && existingByRef.get(refCode)) || (seriesNumKey && existingBySeriesNum.get(seriesNumKey)) || null;

      const parsedRef = parseAppAndExternalFromRef(refCode, 'manual');
      const prevBuyer = safeJsonParse(existing?.buyer_json, {});
      const buyerObj = {
        ...prevBuyer,
        name: String(item.buyer?.name || prevBuyer.name || DECREE_254_CONSUMER_LABEL).trim(),
        taxCode: String(item.buyer?.taxCode ?? prevBuyer.taxCode ?? '').trim(),
        address: String(item.buyer?.address ?? prevBuyer.address ?? '').trim(),
        email: String(item.buyer?.email ?? prevBuyer.email ?? '').trim(),
        phone: String(item.buyer?.phone ?? prevBuyer.phone ?? '').trim(),
        ...(item.buyer?.idNumber ? { idNumber: String(item.buyer.idNumber) } : {}),
        type: item.buyer?.taxCode ? 'organization' : (prevBuyer.type || 'individual'),
      };
      const itemsList = Array.isArray(item.items) && item.items.length > 0
        ? item.items
        : safeJsonParse(existing?.items_json, []);

      const tokens = extractInvoiceLookupTokens({
        referenceCode: refCode,
        externalId: existing?.external_id || parsedRef.externalId,
        invoiceNumber: invNum,
        buyer: buyerObj,
      });
      let matchedEvent = existing?.event_id ? { id: existing.event_id } : null;
      if (!matchedEvent) {
        for (const tok of tokens) {
          matchedEvent = eventByPaymentCode.get(tok) || eventByExternalId.get(tok) || null;
          if (matchedEvent) break;
        }
      }

      const transition = existing
        ? resolveEInvoiceTransition(existing, { status: item.status, invoiceNumber: invNum, cqtCode: item.cqtCode })
        : { action: 'apply', nextStatus: item.status };
      const nextStatus = transition.action === 'ignore' ? existing.status : transition.nextStatus;

      const linkRes = resolveInvoiceBankAndCashLink(
        {
          reference_code: refCode,
          external_id: existing?.external_id || parsedRef.externalId,
          invoice_number: invNum,
          bank_tx_id: existing?.bank_tx_id || '',
          cash_transaction_id: existing?.cash_transaction_id || '',
          buyer_json: JSON.stringify(buyerObj),
          status: nextStatus,
        },
        matchedEvent,
        linkCtx,
      );
      if (linkRes.bankTxId) linkedBankCount += 1;
      if (linkRes.cashSyncStatus === 'synced') linkedCashCount += 1;
      if (linkRes.issuedWithoutCash) issuedWithoutCashCount += 1;

      const issuedDate = item.issuedDate || existing?.issued_date || ts.replace('T', ' ').slice(0, 19);
      const cqtCode = String(item.cqtCode || existing?.cqt_code || '').trim();
      const templateCode = String(item.templateCode || existing?.template_code || cfg.einvoiceTemplateCode || '1').trim();
      const adjType = String(item.adjustmentType || existing?.adjustment_type || '').trim();
      const subtotalAmount = Math.round(Number(item.subtotalAmount || existing?.subtotal_amount || 0));
      const vatAmount = Math.round(Number(item.vatAmount ?? existing?.vat_amount ?? 0));
      const totalAmount = Math.round(Number(item.totalAmount || existing?.total_amount || (subtotalAmount + vatAmount)));
      const vatRate = Number.isFinite(Number(item.vatRate)) ? Number(item.vatRate) : Number(existing?.vat_rate || 0);

      let rowId = existing?.id || '';
      if (existing) {
        const nextItemsJson = itemsList.length > 0 ? JSON.stringify(itemsList) : (existing.items_json || '[]');
        const unchanged = (
          String(existing.invoice_number || '') === invNum
          && String(existing.cqt_code || '') === cqtCode
          && String(existing.status || '') === nextStatus
          && Number(existing.total_amount || 0) === totalAmount
          && String(existing.bank_tx_id || '') === String(linkRes.bankTxId || '')
          && String(existing.cash_transaction_id || '') === String(linkRes.cashTransactionId || '')
          && String(existing.adjustment_type || '') === adjType
          && (itemsList.length === 0 || existing.items_json === nextItemsJson)
        );
        if (unchanged) {
          skippedCount += 1;
        } else {
          await db.prepare(`UPDATE tax_hub_einvoices SET
            event_id = COALESCE(NULLIF(event_id, ''), ?),
            bank_tx_id = COALESCE(NULLIF(bank_tx_id, ''), ?),
            cash_transaction_id = COALESCE(NULLIF(cash_transaction_id, ''), ?),
            environment = 'production',
            provider_account_id = COALESCE(NULLIF(provider_account_id, ''), ?),
            template_code = ?,
            invoice_series = ?,
            invoice_number = ?,
            cqt_code = COALESCE(NULLIF(?, ''), cqt_code),
            issued_date = COALESCE(NULLIF(?, ''), issued_date),
            subtotal_amount = CASE WHEN ? > 0 THEN ? ELSE subtotal_amount END,
            vat_rate = ?,
            vat_amount = ?,
            total_amount = CASE WHEN ? > 0 THEN ? ELSE total_amount END,
            buyer_json = ?,
            items_json = ?,
            status = ?,
            adjustment_type = COALESCE(NULLIF(?, ''), adjustment_type),
            updated_at = ?
            WHERE id = ?`)
            .run(
              matchedEvent?.id || null,
              linkRes.bankTxId || '',
              linkRes.cashTransactionId || '',
              cfg.einvoiceProviderAccountId || '',
              templateCode,
              series,
              invNum,
              cqtCode,
              issuedDate,
              subtotalAmount,
              subtotalAmount,
              vatRate,
              vatAmount,
              totalAmount,
              totalAmount,
              JSON.stringify(buyerObj),
              nextItemsJson,
              nextStatus,
              adjType,
              ts,
              existing.id,
            );
          updatedCount += 1;
        }
        rowId = existing.id;
      } else {
        rowId = randomUUID();
        await db.prepare(`INSERT INTO tax_hub_einvoices (
          id, event_id, bank_tx_id, cash_transaction_id, app_code, external_id, reference_code, provider, environment, provider_account_id,
          template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
          subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
          tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
          provider_response_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'sepay', 'production', ?, ?, ?, ?, ?, ?, 'VND', ?, ?, ?, ?, ?, ?, ?, '', '', '', NULL, ?, '', ?, ?, ?)`)
          .run(
            rowId,
            matchedEvent?.id || null,
            linkRes.bankTxId || '',
            linkRes.cashTransactionId || '',
            parsedRef.appCode,
            parsedRef.externalId,
            refCode,
            cfg.einvoiceProviderAccountId || '',
            templateCode,
            series,
            invNum,
            cqtCode,
            issuedDate,
            subtotalAmount,
            vatRate,
            vatAmount,
            totalAmount,
            JSON.stringify(buyerObj),
            JSON.stringify(itemsList),
            nextStatus,
            adjType,
            JSON.stringify({ importedFromSePay: item.sourceFormat, note: item.note || '' }),
            ts,
            ts,
          );
        const insertedRow = { id: rowId, reference_code: refCode, invoice_series: series, invoice_number: invNum, status: nextStatus };
        if (refCode) existingByRef.set(refCode, insertedRow);
        if (seriesNumKey) existingBySeriesNum.set(seriesNumKey, insertedRow);
        createdCount += 1;
      }
      upsertedEntries.push({ rowId, item, series, nextStatus });
    }

    // Liên kết Hóa đơn gốc (thay thế / điều chỉnh)
    for (const entry of upsertedEntries) {
      const origNum = String(entry.item.originalInvoiceNumber || '').trim();
      const origSeries = String(entry.item.originalInvoiceSeries || entry.series || '').trim().toUpperCase();
      if (!origNum) continue;
      const parentRow = existingBySeriesNum.get(`${origSeries}|${String(Number(origNum) || origNum)}`) || null;
      if (!parentRow || parentRow.id === entry.rowId) continue;
      const relType = entry.item.adjustmentType || 'replace';
      await db.prepare(`UPDATE tax_hub_einvoices SET
        parent_einvoice_id = COALESCE(NULLIF(parent_einvoice_id, ''), ?),
        adjustment_type = COALESCE(NULLIF(adjustment_type, ''), ?),
        shop_id = COALESCE(NULLIF(shop_id, ''), (SELECT shop_id FROM tax_hub_einvoices WHERE id = ?)),
        bank_tx_id = COALESCE(NULLIF(bank_tx_id, ''), (SELECT bank_tx_id FROM tax_hub_einvoices WHERE id = ?)),
        cash_transaction_id = COALESCE(NULLIF(cash_transaction_id, ''), (SELECT cash_transaction_id FROM tax_hub_einvoices WHERE id = ?)),
        updated_at = ?
        WHERE id = ?`)
        .run(parentRow.id, relType, parentRow.id, parentRow.id, parentRow.id, ts, entry.rowId);
      const targetParentStatus = relType === 'adjust' ? 'adjusted' : 'replaced';
      if (hasIssuedInvoiceStatus(entry.nextStatus) && parentRow.status !== 'cancelled' && parentRow.status !== targetParentStatus) {
        await db.prepare('UPDATE tax_hub_einvoices SET status = ?, adjustment_type = ?, updated_at = ? WHERE id = ?')
          .run(targetParentStatus, relType, ts, parentRow.id);
      }
      linkedParentCount += 1;
    }

    await syncEInvoicesToGeneralLedger({ actorId: actor.id, actorName: actor.name || actor.email || 'Hệ thống Hóa đơn điện tử', policy }).catch(error => logger.error('einvoice_ledger_sync_failed', { code: error.code || 'SYNC_FAILED' }));

    const resultSummary = {
      totalInvoices: normalized.length,
      importedCount: createdCount + updatedCount,
      createdCount,
      updatedCount,
      skippedCount,
      linkedParentCount,
      linkedBankCount,
      linkedCashCount,
      issuedWithoutCashCount,
    };
    await recordAuditEvent(actor.id, 'tax_hub.einvoice.import_sepay_file', 'tax_hub_einvoices', 'sepay-import', resultSummary);
    sendJson(response, 200, resultSummary);
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/einvoices/bank-candidates') {
    const bankAccountIdParam = String(url.searchParams.get('bankAccountId') || '').trim();
    const onlySyncedToCash = url.searchParams.get('onlySyncedToCash') === '1' || url.searchParams.get('onlySyncedToCash') === 'true';
    const onlyUninvoiced = url.searchParams.get('onlyUninvoiced') !== '0' && url.searchParams.get('onlyUninvoiced') !== 'false';
    const search = String(url.searchParams.get('search') || url.searchParams.get('q') || '').trim().toLowerCase();
    const page = Math.max(1, Number(url.searchParams.get('page') || 1));
    const rawCandSize = String(url.searchParams.get('pageSize') || '100').trim().toLowerCase();
    const pageSize = rawCandSize === 'all' ? 100_000 : Math.min(100_000, Math.max(1, Number(rawCandSize) || 100));

    const [ctx, einvoiceRows, eventRows] = await Promise.all([
      buildInvoiceBankCashContext(),
      db.prepare("SELECT id, event_id, bank_tx_id, reference_code, external_id, invoice_number, cqt_code, status, total_amount FROM tax_hub_einvoices WHERE status NOT IN ('cancelled', 'voided_draft') ORDER BY CASE WHEN status IN ('issued', 'processing', 'adjusted', 'replaced') THEN 0 ELSE 1 END, created_at DESC").all(),
      db.prepare('SELECT id, bank_tx_id, einvoice_id FROM tax_hub_events').all(),
    ]);

    const einvoiceByBankTxId = new Map();
    const eventByBankTxId = new Map();
    for (const ev of eventRows) {
      if (ev.bank_tx_id) eventByBankTxId.set(ev.bank_tx_id, ev);
    }
    for (const inv of einvoiceRows) {
      if (inv.bank_tx_id) {
        if (!einvoiceByBankTxId.has(inv.bank_tx_id)) einvoiceByBankTxId.set(inv.bank_tx_id, inv);
      } else {
        const ev = inv.event_id ? eventRows.find((e) => e.id === inv.event_id) : null;
        const link = resolveInvoiceBankAndCashLink(inv, ev, ctx);
        if (link.bankTxId && !einvoiceByBankTxId.has(link.bankTxId)) {
          einvoiceByBankTxId.set(link.bankTxId, inv);
        }
      }
    }

    const selectedBankForCand = bankAccountIdParam ? resolveBankAccountSelector(ctx.bankAccounts, bankAccountIdParam) : null;
    const includeNonRevenue = url.searchParams.get('includeNonRevenue') === '1' || url.searchParams.get('includeNonRevenue') === 'true';

    const candidates = [];
    for (const tx of ctx.bankTxById.values()) {
      if (tx.transfer_type !== 'in') continue;
      const matchedBank = matchDecryptedBankAccount(ctx.bankAccounts, tx, '');
      if (bankAccountIdParam && matchedBank?.id !== (selectedBankForCand?.id || bankAccountIdParam)) continue;
      const cashTx = ctx.cashByBankTxId.get(tx.id)
        || (tx.reference_code ? ctx.cashByRef.get(String(tx.reference_code).trim().toLowerCase()) : null)
        || (tx.payment_code ? ctx.cashByRef.get(String(tx.payment_code).trim().toLowerCase()) : null)
        || null;
      const cashSynced = Boolean(cashTx && cashTx.status === 'Đã hoàn thành');
      if (onlySyncedToCash && !cashSynced) continue;

      if (onlyUninvoiced && !includeNonRevenue) {
        const creditAcc = extractCreditAccountFromCashRow(cashTx);
        if (tx.reconcile_status === 'intermediary_settlement' || isNonRevenueBankCashVoucher(cashTx?.category || '', creditAcc, cashTx?.note || tx.content)) {
          continue;
        }
      }

      const linkedInv = einvoiceByBankTxId.get(tx.id) || null;
      const linkedStatus = String(linkedInv?.status || '').toLowerCase();
      const isAlreadyIssued = Boolean(linkedInv && ['issued', 'processing', 'adjusted', 'replaced'].includes(linkedStatus));
      if (onlyUninvoiced && isAlreadyIssued) continue;

      const resolvedCandShopId = String(tx.shop_id || cashTx?.shop_id || linkedInv?.shop_id || matchedBank?.defaultShopId || '').trim();
      const shopObj = resolvedCandShopId ? (ctx.shopById?.get(resolvedCandShopId) || null) : null;
      const shopProd = resolvedCandShopId ? (ctx.defaultProductByShopId?.get(resolvedCandShopId) || null) : null;
      const shopIdFilterParam = String(url.searchParams.get('shopId') || '').trim();
      if (shopIdFilterParam === '__none__' && resolvedCandShopId) continue;
      if (shopIdFilterParam && shopIdFilterParam !== '__none__' && resolvedCandShopId !== shopIdFilterParam) continue;

      const extras = extractBankTxExtras(tx);
      const hay = [
        tx.payment_code,
        tx.reference_code,
        tx.content,
        extras.counterpartyName,
        cashTx?.code,
        matchedBank?.bankName,
        matchedBank?.accountNumber,
        shopObj?.code,
        shopObj?.name,
      ].join(' ').toLowerCase();
      if (search && !hay.includes(search)) continue;

      candidates.push({
        bankTxId: tx.id,
        provider: tx.provider,
        bankAccountId: matchedBank?.id || '',
        bankAccountName: matchedBank?.displayName || `${tx.bank_brand || 'Ngân hàng'} (${tx.account_number || ''})`,
        accountNumber: matchedBank?.accountNumber || tx.account_number || '',
        transactionDate: tx.transaction_date,
        amount: Number(tx.amount || 0),
        paymentCode: tx.payment_code || '',
        referenceCode: tx.reference_code || '',
        content: tx.content || '',
        counterpartyName: extras.counterpartyName || '',
        shopId: resolvedCandShopId,
        shopCode: shopObj?.code || '',
        shopName: shopObj?.name || '',
        hasShopSource: Boolean(shopObj && shopObj.status === 'active'),
        shopDefaultItemName: String(shopProd?.name || shopObj?.default_item_name || '').trim(),
        shopDefaultItemCode: String(shopProd?.code || shopObj?.default_item_code || '').trim(),
        shopDefaultUnit: String(shopProd?.unit || shopObj?.default_unit || 'Lần').trim(),
        shopDefaultVatRate: Number.isFinite(Number(shopProd?.vat_rate ?? shopObj?.default_vat_rate))
          ? Number(shopProd?.vat_rate ?? shopObj?.default_vat_rate)
          : 10,
        shopDefaultBuyerName: String(shopObj?.default_buyer_name || DEFAULT_CONSUMER_BUYER_NAME).trim(),
        cashSynced,
        cashTransactionId: cashTx?.id || '',
        cashTransactionCode: cashTx?.code || '',
        cashTransactionStatus: cashTx?.status || '',
        einvoiceId: linkedInv?.id || '',
        invoiceNumber: linkedInv?.invoice_number || '',
        invoiceStatus: linkedInv?.status || '',
        cqtCode: linkedInv?.cqt_code || '',
      });
    }

    candidates.sort((a, b) => {
      if (a.cashSynced !== b.cashSynced) return a.cashSynced ? -1 : 1;
      return String(b.transactionDate || '').localeCompare(String(a.transactionDate || ''));
    });
    const total = candidates.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const shopSources = Array.from(ctx.activeShopById?.values() || []).map((s) => {
      const defProd = ctx.defaultProductByShopId?.get(s.id) || null;
      return {
        id: s.id,
        code: s.code,
        name: s.name,
        defaultItemName: String(defProd?.name || s.default_item_name || '').trim(),
        defaultItemCode: String(defProd?.code || s.default_item_code || '').trim(),
        defaultUnit: String(defProd?.unit || s.default_unit || 'Lần').trim(),
        defaultVatRate: Number.isFinite(Number(defProd?.vat_rate ?? s.default_vat_rate)) ? Number(defProd?.vat_rate ?? s.default_vat_rate) : 10,
        defaultBuyerName: String(s.default_buyer_name || DEFAULT_CONSUMER_BUYER_NAME).trim(),
      };
    });

    sendJson(response, 200, {
      data: candidates.slice(offset, offset + pageSize),
      bankAccounts: ctx.bankAccounts.filter((b) => b.status === 'Đang hoạt động').map((b) => ({
        id: b.id,
        bankName: b.bankName,
        accountNumber: b.accountNumber,
        displayName: b.displayName,
        provider: b.provider,
      })),
      shopSources,
      pagination: { page: safePage, pageSize, total, totalPages },
    });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/sync-drafts-from-cash') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const dateFrom = String(body.dateFrom || '').trim();
    const dateTo = String(body.dateTo || '').trim();
    const summary = await syncEInvoiceDraftsFromBankCash({ dateFrom, dateTo, policy });
    await recordAuditEvent(actor.id, 'tax_hub.einvoices.sync_drafts_from_cash', 'tax_hub_einvoices', 'batch', {
      dateFrom,
      dateTo,
      ...summary,
    });
    sendJson(response, 200, summary);
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/create-from-bank') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const bankTxId = String(body.bankTxId || '').trim();
    if (!bankTxId) {
      sendJson(response, 422, { message: 'Vui lòng chọn giao dịch ngân hàng nguồn.' });
      return true;
    }
    const bankRow = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(bankTxId);
    if (!bankRow) {
      sendJson(response, 404, { message: 'Không tìm thấy giao dịch ngân hàng.' });
      return true;
    }
    if (bankRow.transfer_type !== 'in') {
      sendJson(response, 422, { message: 'Chỉ giao dịch tiền vào (Thu) mới được xuất hóa đơn bán hàng.' });
      return true;
    }

    const ctx = await buildInvoiceBankCashContext();
    const cashTx = ctx.cashByBankTxId.get(bankRow.id)
      || (bankRow.reference_code ? ctx.cashByRef.get(String(bankRow.reference_code).trim().toLowerCase()) : null)
      || (bankRow.payment_code ? ctx.cashByRef.get(String(bankRow.payment_code).trim().toLowerCase()) : null)
      || null;
    if (!cashTx || cashTx.status !== 'Đã hoàn thành') {
      sendJson(response, 422, { message: 'Giao dịch ngân hàng này chưa được đồng bộ thành phiếu Thu chi (trạng thái Đã hoàn thành). Hãy đồng bộ Thu chi trước khi lập hóa đơn.' });
      return true;
    }

    const existingInv = await db.prepare("SELECT id, reference_code, status, shop_id FROM tax_hub_einvoices WHERE bank_tx_id = ? AND status NOT IN ('cancelled', 'voided_draft') LIMIT 1").get(bankRow.id);
    if (existingInv && existingInv.status !== 'draft' && existingInv.status !== 'failed') {
      sendJson(response, 409, { message: `Giao dịch ngân hàng này đã được xuất hóa đơn (${existingInv.reference_code}).` });
      return true;
    }

    const matchedBank = matchDecryptedBankAccount(ctx.bankAccounts, bankRow, '');
    const effectiveShopId = String(body.shopId || existingInv?.shop_id || cashTx.shop_id || bankRow.shop_id || matchedBank?.defaultShopId || '').trim();
    const { shop: linkedShop, isActive: shopIsActive, product: shopProduct } = await resolveActiveShopSourceForEInvoice(effectiveShopId, body.productId || '');
    if (!effectiveShopId || !linkedShop || !shopIsActive) {
      sendJson(response, 422, {
        code: 'MISSING_REVENUE_SOURCE',
        message: 'Giao dịch ngân hàng chưa có Nguồn thu đang hoạt động. Vui lòng gắn Nguồn thu cho sao kê ngân hàng / phiếu thu trước khi lập và xuất hóa đơn.',
      });
      return true;
    }

    const ts = nowIso();
    const cfg = await getSePayConfigInternal();
    const bankAmt = Math.round(Number(bankRow.amount || 0));
    const defaultItemCode = String(shopProduct?.code || linkedShop.default_item_code || cfg.einvoiceDefaultItemCode || '').trim();
    const defaultItemName = String(shopProduct?.name || linkedShop.default_item_name || '').trim();
    const defaultUnit = String(shopProduct?.unit || linkedShop.default_unit || cfg.einvoiceDefaultUnit || 'Lần').trim() || 'Lần';
    const defaultVat = shopProduct?.vat_rate !== undefined && shopProduct?.vat_rate !== null && Number.isFinite(Number(shopProduct.vat_rate))
      ? Number(shopProduct.vat_rate)
      : (linkedShop.default_vat_rate !== undefined && linkedShop.default_vat_rate !== null && Number.isFinite(Number(linkedShop.default_vat_rate))
        ? Number(linkedShop.default_vat_rate)
        : (cfg.einvoiceDefaultVatRate !== null && cfg.einvoiceDefaultVatRate !== undefined ? Number(cfg.einvoiceDefaultVatRate) : 10));
    const rawItems = Array.isArray(body.items) && body.items.length > 0
      ? body.items
      : [{
        item_code: String(body.itemCode || defaultItemCode).trim(),
        item_name: String(body.itemName || defaultItemName).trim(),
        unit: String(body.unit || defaultUnit).trim(),
        quantity: 1,
        vat_rate: body.vatRate !== undefined && body.vatRate !== null && body.vatRate !== '' ? Number(body.vatRate) : defaultVat,
      }];

    let subtotal = 0;
    let vatAmount = 0;
    const normalizedItems = rawItems.map((it, idx) => {
      const qty = Math.max(0.001, Number(it.quantity || 1));
      const rate = Number(it.vat_rate ?? it.tax_rate ?? it.vatRate ?? body.vatRate ?? defaultVat);
      const lineTotal = rawItems.length === 1 && !it.unitPrice && !it.unit_price
        ? bankAmt
        : Math.round(Number(it.total_amount ?? it.finalAmount ?? ((Number(it.unit_price ?? it.unitPrice ?? 0) * qty) * (1 + Math.max(0, rate) / 100))));
      const lineSub = rate > 0 ? Math.round(lineTotal / (1 + rate / 100)) : lineTotal;
      const lineTax = lineTotal - lineSub;
      subtotal += lineSub;
      vatAmount += lineTax;
      const name = String(it.item_name || it.name || defaultItemName || '').trim();
      return {
        line_number: idx + 1,
        line_type: 1,
        item_code: String(it.item_code || it.sku || defaultItemCode || `DV${idx + 1}`),
        item_name: name,
        name,
        unit: String(it.unit || defaultUnit || 'Lần'),
        quantity: qty,
        unit_price: Math.round(lineSub / qty),
        amount: lineSub,
        tax_rate: rate,
        tax_amount: lineTax,
        total_amount: lineTotal,
      };
    });
    if (!normalizedItems.length || !normalizedItems[0].item_name) {
      sendJson(response, 422, { message: `Nguồn thu "${linkedShop.name}" chưa có Tên hàng hóa, dịch vụ mặc định và bạn chưa nhập tên hàng hóa cho hóa đơn.` });
      return true;
    }
    const totalAmount = subtotal + vatAmount;
    if (missingPlatformFeeEvidence(linkedShop, bankRow, totalAmount, normalizedItems)) {
      sendJson(response, 422, { code: 'PLATFORM_FEE_EVIDENCE_REQUIRED', cannotBypass: true, message: FEE_EVIDENCE_REQUIRED });
      return true;
    }
    if (effectiveShopId !== String(bankRow.shop_id || '').trim() && (body.shopId || !String(bankRow.shop_id || '').trim())) {
      await db.prepare('UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ?').run(effectiveShopId, ts, bankRow.id).catch(() => {});
    }
    if (effectiveShopId !== String(cashTx.shop_id || '').trim() && (body.shopId || !String(cashTx.shop_id || '').trim())) {
      await db.prepare('UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ?').run(effectiveShopId, ts, cashTx.id).catch(() => {});
    }

    const vatRate = normalizedItems.length > 0 ? Number(normalizedItems[0].tax_rate || 0) : defaultVat;

    const rawBuyer = body.buyer && typeof body.buyer === 'object' ? { ...body.buyer } : {};
    if (!String(rawBuyer.name || '').trim()) {
      rawBuyer.name = String(linkedShop.default_buyer_name || '').trim() || DEFAULT_CONSUMER_BUYER_NAME;
    }
    if (!String(rawBuyer.taxCode || '').trim() && linkedShop.default_buyer_tax_code) {
      rawBuyer.taxCode = String(linkedShop.default_buyer_tax_code).trim();
    }
    if (!String(rawBuyer.address || '').trim() && linkedShop.default_buyer_address) {
      rawBuyer.address = String(linkedShop.default_buyer_address).trim();
    }
    if (!String(rawBuyer.email || '').trim() && linkedShop.default_buyer_email) {
      rawBuyer.email = String(linkedShop.default_buyer_email).trim();
    }
    if (rawBuyer.name && detectPaymentIntermediaryBuyer(rawBuyer.name).isIntermediary && !body.confirmWarnings) {
      const inter = detectPaymentIntermediaryBuyer(rawBuyer.name);
      sendJson(response, 422, {
        requiresConfirmation: true,
        warningCode: 'INTERMEDIARY_BUYER_NAME',
        message: `Cảnh báo đỏ: Tên người mua "${rawBuyer.name}" là đơn vị trung gian thanh toán (${inter.matchedProvider}), không phải người mua hàng thực tế. Vui lòng đổi về "${DEFAULT_CONSUMER_BUYER_NAME}".`,
      });
      return true;
    }
    const externalId = String(bankRow.payment_code || bankRow.reference_code || bankRow.provider_tx_id || bankRow.id.slice(0, 12)).trim();
    const safeExt = externalId.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 28) || bankRow.id.slice(0, 12).toUpperCase();
    const referenceCode = existingInv?.reference_code || `KIYO-ERP-${safeExt}`;
    const buyer = resolveCompliantEInvoiceBuyer(rawBuyer, {
      externalId,
      referenceCode,
      policy,
    });

    const issuedDate = String(bankRow.transaction_date || ts).replace('T', ' ').slice(0, 19);
    const tplCode = String(body.templateCode || cfg.einvoiceTemplateCode || '1').trim();
    const series = String(body.invoiceSeries || cfg.einvoiceSeries || 'C26TKN').trim();

    let rowId = existingInv?.id || '';
    if (existingInv) {
      await db.prepare(`UPDATE tax_hub_einvoices SET
        bank_tx_id = ?, cash_transaction_id = ?, company_id = ?, shop_id = ?, template_code = ?, invoice_series = ?,
        subtotal_amount = ?, vat_rate = ?, vat_amount = ?, total_amount = ?,
        buyer_json = ?, items_json = ?, updated_at = ?
        WHERE id = ?`)
        .run(
          bankRow.id, cashTx.id, linkedShop.company_id || '', effectiveShopId, tplCode, series,
          subtotal, vatRate, vatAmount, totalAmount,
          JSON.stringify(buyer), JSON.stringify(normalizedItems), ts,
          existingInv.id,
        );
    } else {
      rowId = randomUUID();
      await db.prepare(`INSERT INTO tax_hub_einvoices (
        id, event_id, bank_tx_id, cash_transaction_id, company_id, shop_id, app_code, external_id, reference_code, provider, environment, provider_account_id,
        template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
        subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
        tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
        provider_response_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'erp', ?, ?, 'sepay', 'production', ?, ?, ?, '', '', ?, 'VND', ?, ?, ?, ?, ?, ?, 'draft', '', '', '', NULL, '', '', '{}', ?, ?)`)
        .run(
          rowId, bankRow.matched_event_id || null, bankRow.id, cashTx.id, linkedShop.company_id || '', effectiveShopId,
          externalId, referenceCode, cfg.einvoiceProviderAccountId || '',
          tplCode, series, issuedDate,
          subtotal, vatRate, vatAmount, totalAmount,
          JSON.stringify(buyer), JSON.stringify(normalizedItems), ts, ts,
        );
    }

    let row = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(rowId);
    const freshCtx = await buildInvoiceBankCashContext();
    if (body.issueNow) {
      const scan = await runPreIssueComplianceScan({ rowsOverride: [row], linkCtx: freshCtx });
      if (scan.blockingCount > 0) {
        sendJson(response, 422, {
          cannotBypass: true,
          requiresConfirmation: false,
          message: scan.blockingReasons[0] || 'Hóa đơn chưa đủ điều kiện Nguồn thu hoặc chứng từ nguồn.',
          preIssueCheck: scan,
          invoice: serializeEInvoiceRow(row),
        });
        return true;
      }
      if (!body.confirmWarnings && (scan.intermediaryBuyerCount > 0 || scan.genericItemCount > 0 || scan.nonDefaultBuyerCount > 0)) {
        const warningCode = scan.intermediaryBuyerCount > 0
          ? 'INTERMEDIARY_BUYER_NAME'
          : scan.genericItemCount > 0
            ? 'GENERIC_ITEM_NAME'
            : 'NON_DEFAULT_BUYER_NAME';
        sendJson(response, 422, {
          requiresConfirmation: true,
          warningCode,
          message: scan.warnings[0] || `Cảnh báo: Cần xác nhận tên người mua và tên hàng hóa trước khi phát hành CQT.`,
          preIssueCheck: scan,
          invoice: serializeEInvoiceRow(row),
        });
        return true;
      }
      const client = createSePayEInvoiceClient({
        environment: cfg.einvoiceEnvironment,
        clientId: cfg.einvoiceClientId,
        clientSecret: cfg.einvoiceClientSecret,
        baseUrl: cfg.einvoiceBaseUrl || undefined,
      });
      const settings = await resolveSepayIssueSettings(cfg, client, body.providerAccountId || cfg.einvoiceProviderAccountId, tplCode, series);
      if (!settings.providerAccountId) {
        sendJson(response, 422, { message: 'Chưa chọn tài khoản nhà cung cấp HĐĐT trong cấu hình SePay.', invoice: serializeEInvoiceRow(row) });
        return true;
      }
      const issueRes = await issueTaxHubEInvoiceRow({
        row,
        client,
        providerAccountId: settings.providerAccountId,
        resolvedTemplateCode: settings.resolvedTemplateCode,
        resolvedInvoiceSeries: settings.resolvedInvoiceSeries,
        allowedTemplates: settings.allowedTemplates,
        policy,
        cfg,
        isDraft: false,
        ts,
        linkCtx: freshCtx,
      });
      if (!issueRes.ok) {
        sendJson(response, issueRes.status || 502, { message: issueRes.error, invoice: serializeEInvoiceRow(row) });
        return true;
      }
      await recordAuditEvent(actor.id, 'tax_hub.einvoice.create_from_bank', 'tax_hub_einvoices', rowId, {
        bankTxId: bankRow.id, cashTransactionId: cashTx.id, cashCode: cashTx.code, shopId: effectiveShopId, issued: true,
      });
      sendJson(response, 201, { invoice: issueRes.invoice, providerResponse: issueRes.providerResponse });
      return true;
    }

    await recordAuditEvent(actor.id, 'tax_hub.einvoice.create_from_bank', 'tax_hub_einvoices', rowId, {
      bankTxId: bankRow.id, cashTransactionId: cashTx.id, cashCode: cashTx.code, shopId: effectiveShopId, issued: false,
    });
    sendJson(response, 201, { invoice: serializeEInvoiceRow(row) });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/create-from-sales-doc') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const salesDocId = String(body.salesDocId || body.documentId || '').trim();
    if (!salesDocId) {
      sendJson(response, 422, { message: 'Vui lòng chọn Chứng từ bán hàng cần lập hóa đơn.' });
      return true;
    }
    const docRow = await db.prepare('SELECT * FROM finance_documents WHERE id = ? LIMIT 1').get(salesDocId);
    if (!docRow) {
      sendJson(response, 404, { message: 'Không tìm thấy Chứng từ bán hàng.' });
      return true;
    }
    if (!['sale', 'invoice'].includes(String(docRow.document_type || ''))) {
      sendJson(response, 422, { message: 'Chỉ được lập hóa đơn từ Chứng từ bán hàng hoặc Hóa đơn bán ra.' });
      return true;
    }
    if (String(docRow.subtype || '') === 'Báo giá') {
      sendJson(response, 422, { message: 'Không thể xuất hóa đơn điện tử từ Báo giá. Hãy lập Đơn bán hàng trước.' });
      return true;
    }
    if (String(docRow.status || '') === 'Đã hủy') {
      sendJson(response, 409, { message: 'Chứng từ bán hàng đã bị hủy, không thể xuất hóa đơn.' });
      return true;
    }

    const effectiveShopId = String(body.shopId || docRow.shop_id || '').trim();
    const { shop: linkedShop, isActive: shopIsActive, product: shopProduct } = await resolveActiveShopSourceForEInvoice(effectiveShopId, body.productId || '');
    if (!effectiveShopId || !linkedShop || !shopIsActive) {
      sendJson(response, 422, {
        code: 'MISSING_REVENUE_SOURCE',
        message: 'Chứng từ bán hàng chưa có Nguồn thu đang hoạt động. Vui lòng chọn Nguồn thu cho chứng từ bán hàng trước khi lập và xuất hóa đơn.',
      });
      return true;
    }

    const ts = nowIso();
    const ctx = await buildInvoiceBankCashContext();
    const existingLinkRow = await db.prepare(
      "SELECT target_id FROM document_links WHERE status = 'active' AND source_type = 'finance_document' AND source_id = ? AND target_type = 'tax_hub_einvoice' LIMIT 1",
    ).get(docRow.id).catch(() => null);
    const refCandidate = `KIYO-SALE-${String(docRow.code || docRow.id.slice(0, 8)).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 28)}`;
    const existingInv = (existingLinkRow?.target_id
      ? await db.prepare("SELECT * FROM tax_hub_einvoices WHERE id = ? AND status NOT IN ('cancelled', 'voided_draft') LIMIT 1").get(existingLinkRow.target_id)
      : null)
      || await db.prepare("SELECT * FROM tax_hub_einvoices WHERE reference_code = ? AND status NOT IN ('cancelled', 'voided_draft') LIMIT 1").get(refCandidate);

    if (existingInv && !['draft', 'failed'].includes(String(existingInv.status || ''))) {
      sendJson(response, 409, { message: `Chứng từ bán hàng ${docRow.code} đã được xuất hóa đơn (${existingInv.invoice_number || existingInv.reference_code}).` });
      return true;
    }

    const linkedCash = (docRow.code ? ctx.cashByRef.get(String(docRow.code).trim().toLowerCase()) : null)
      || (docRow.bank_tx_id ? ctx.cashByBankTxId.get(docRow.bank_tx_id) : null)
      || null;
    if (linkedCash && linkedCash.status === 'Chờ duyệt') {
      sendJson(response, 422, { message: `Phiếu thu ${linkedCash.code} gắn với chứng từ bán hàng đang Chờ duyệt. Hãy hoàn thành phiếu thu trước khi lập hóa đơn.` });
      return true;
    }
    const linkedBankTxId = String(docRow.bank_tx_id || (String(linkedCash?.source_document || '').startsWith('bank-tx:') ? String(linkedCash.source_document).slice('bank-tx:'.length) : '') || '').trim();
    const termsRow = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_document_terms' AND record_key = ? LIMIT 1").get(docRow.id).catch(() => null);
    const termsMeta = termsRow ? safeJsonParse(termsRow.payload_json, {}) : {};
    const docLines = Array.isArray(termsMeta.lines) && termsMeta.lines.length > 0 ? termsMeta.lines : [];

    const cfg = await getSePayConfigInternal();
    const docTotal = Math.round(Number(docRow.amount || 0));
    const docVatAmount = Math.round(Number(docRow.vat_amount || 0));
    const docSubtotal = Math.max(0, docTotal - docVatAmount);
    const defaultItemCode = String(shopProduct?.code || linkedShop.default_item_code || cfg.einvoiceDefaultItemCode || 'DV1').trim();
    const defaultItemName = String(shopProduct?.name || linkedShop.default_item_name || docRow.description || '').trim();
    const defaultUnit = String(shopProduct?.unit || linkedShop.default_unit || cfg.einvoiceDefaultUnit || 'Lần').trim() || 'Lần';
    const docVatRate = Number.isFinite(Number(docRow.vat_rate)) && docRow.vat_rate !== null
      ? Number(docRow.vat_rate)
      : (shopProduct?.vat_rate !== undefined && shopProduct?.vat_rate !== null ? Number(shopProduct.vat_rate) : Number(linkedShop.default_vat_rate ?? 10));
    const explicitVat = body.vatRate !== undefined && body.vatRate !== null && body.vatRate !== '' ? Number(body.vatRate) : docVatRate;

    const rawItems = Array.isArray(body.items) && body.items.length > 0
      ? body.items
      : docLines.length > 0
        ? docLines.map((l) => ({
          item_code: String(l.sku || defaultItemCode).trim(),
          item_name: String(l.name || defaultItemName).trim(),
          unit: String(l.unit || defaultUnit).trim(),
          quantity: Number(l.quantity || 1),
          amount: Math.round(Number(l.amount || 0)),
          tax_rate: explicitVat,
        }))
        : [{
          item_code: String(body.itemCode || defaultItemCode).trim(),
          item_name: String(body.itemName || defaultItemName).trim(),
          unit: String(body.unit || defaultUnit).trim(),
          quantity: 1,
          amount: explicitVat > 0 ? Math.round(docTotal / (1 + explicitVat / 100)) : docTotal,
          tax_rate: explicitVat,
          total_amount: docTotal,
        }];

    let subtotal = 0;
    let vatAmount = 0;
    const normalizedItems = rawItems.map((it, idx, arr) => {
      const qty = Math.max(0.001, Number(it.quantity || 1));
      const rate = Number(it.vat_rate ?? it.tax_rate ?? it.vatRate ?? explicitVat);
      let lineTotal = 0;
      let lineSub = 0;
      let lineTax = 0;
      if (arr.length === 1 && docTotal > 0 && !body.items) {
        lineTotal = docTotal;
        lineSub = (rate === docVatRate && docSubtotal > 0 && (docSubtotal + docVatAmount === docTotal))
          ? docSubtotal
          : (rate > 0 ? Math.round(lineTotal / (1 + rate / 100)) : lineTotal);
        lineTax = lineTotal - lineSub;
      } else {
        lineSub = Math.round(Number(it.amount ?? (Number(it.unit_price ?? it.unitPrice ?? 0) * qty)));
        lineTax = rate > 0 ? Math.round((lineSub * rate) / 100) : 0;
        lineTotal = Math.round(Number(it.total_amount ?? it.finalAmount ?? (lineSub + lineTax)));
        if (lineSub === 0 && lineTotal > 0) {
          lineSub = rate > 0 ? Math.round(lineTotal / (1 + rate / 100)) : lineTotal;
          lineTax = lineTotal - lineSub;
        }
      }
      subtotal += lineSub;
      vatAmount += lineTax;
      const cleanName = String(it.item_name || it.name || defaultItemName || '').trim();
      return {
        line_number: idx + 1,
        line_type: 1,
        item_code: String(it.item_code || it.sku || defaultItemCode || `DV${idx + 1}`),
        item_name: cleanName,
        name: cleanName,
        unit: String(it.unit || defaultUnit || 'Lần'),
        quantity: qty,
        unit_price: Math.round(lineSub / qty),
        amount: lineSub,
        tax_rate: rate,
        tax_amount: lineTax,
        total_amount: lineTotal,
      };
    });
    if (!normalizedItems.length || !normalizedItems[0].item_name) {
      sendJson(response, 422, { message: `Chứng từ bán hàng ${docRow.code} và Nguồn thu "${linkedShop.name}" chưa có Tên hàng hóa, dịch vụ.` });
      return true;
    }
    const totalAmount = subtotal + vatAmount;
    if (docTotal > 0 && Math.abs(totalAmount - docTotal) > 1) {
      sendJson(response, 422, { message: `Tổng tiền hóa đơn (${totalAmount.toLocaleString('vi-VN')} đ) phải khớp số tiền Chứng từ bán hàng (${docTotal.toLocaleString('vi-VN')} đ).` });
      return true;
    }
    if (missingPlatformFeeEvidence(linkedShop, ctx.bankTxById.get(linkedBankTxId), totalAmount, normalizedItems)) {
      sendJson(response, 422, { code: 'PLATFORM_FEE_EVIDENCE_REQUIRED', cannotBypass: true, message: FEE_EVIDENCE_REQUIRED });
      return true;
    }
    if (effectiveShopId !== String(docRow.shop_id || '').trim() && (body.shopId || !String(docRow.shop_id || '').trim())) {
      await db.prepare('UPDATE finance_documents SET shop_id = ?, updated_at = ? WHERE id = ?').run(effectiveShopId, ts, docRow.id).catch(() => {});
    }

    if (linkedCash && effectiveShopId && !String(linkedCash.shop_id || '').trim()) {
      await db.prepare('UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ?').run(effectiveShopId, ts, linkedCash.id).catch(() => {});
    }
    if (linkedBankTxId && effectiveShopId) {
      await db.prepare("UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND (shop_id IS NULL OR shop_id = '')").run(effectiveShopId, ts, linkedBankTxId).catch(() => {});
    }

    const vatRate = normalizedItems.length > 0 ? Number(normalizedItems[0].tax_rate ?? explicitVat) : explicitVat;

    const rawBuyerInput = body.buyer && typeof body.buyer === 'object' ? { ...body.buyer } : {};
    const partnerRawName = String(rawBuyerInput.name || docRow.partner_name || linkedShop.default_buyer_name || DEFAULT_CONSUMER_BUYER_NAME).trim();
    if (detectPaymentIntermediaryBuyer(partnerRawName).isIntermediary && !body.confirmWarnings) {
      const inter = detectPaymentIntermediaryBuyer(partnerRawName);
      sendJson(response, 422, {
        requiresConfirmation: true,
        warningCode: 'INTERMEDIARY_BUYER_NAME',
        message: `Cảnh báo đỏ: Khách hàng trên Chứng từ bán hàng đang ghi "${partnerRawName}" (${inter.matchedProvider}). Hãy sửa khách hàng về "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc khách hàng thực tế trước khi xuất hóa đơn.`,
      });
      return true;
    }
    const buyerTaxCode = String(rawBuyerInput.taxCode ?? docRow.tax_code ?? linkedShop.default_buyer_tax_code ?? '').trim();
    const buyer = resolveCompliantEInvoiceBuyer({
      name: partnerRawName,
      taxCode: buyerTaxCode,
      type: rawBuyerInput.type || (buyerTaxCode ? 'organization' : 'individual'),
      address: String(rawBuyerInput.address ?? linkedShop.default_buyer_address ?? '').trim(),
      email: String(rawBuyerInput.email ?? linkedShop.default_buyer_email ?? '').trim(),
      phone: String(rawBuyerInput.phone || '').trim(),
    }, {
      externalId: docRow.code,
      referenceCode: existingInv?.reference_code || refCandidate,
      policy,
    });

    const issuedDate = String(docRow.document_date || ts).slice(0, 10) + ' 00:00:00';
    const tplCode = String(body.templateCode || cfg.einvoiceTemplateCode || '1').trim();
    const series = String(body.invoiceSeries || cfg.einvoiceSeries || 'C26TKN').trim();

    let rowId = existingInv?.id || '';
    if (existingInv) {
      await db.prepare(`UPDATE tax_hub_einvoices SET
        bank_tx_id = ?, cash_transaction_id = ?, company_id = ?, shop_id = ?, template_code = ?, invoice_series = ?,
        issued_date = ?, subtotal_amount = ?, vat_rate = ?, vat_amount = ?, total_amount = ?,
        buyer_json = ?, items_json = ?, updated_at = ?
        WHERE id = ?`)
        .run(
          linkedBankTxId, linkedCash?.id || '', linkedShop.company_id || '', effectiveShopId, tplCode, series,
          issuedDate, subtotal, vatRate, vatAmount, totalAmount,
          JSON.stringify(buyer), JSON.stringify(normalizedItems), ts,
          existingInv.id,
        );
    } else {
      rowId = randomUUID();
      await db.prepare(`INSERT INTO tax_hub_einvoices (
        id, event_id, bank_tx_id, cash_transaction_id, company_id, shop_id, app_code, external_id, reference_code, provider, environment, provider_account_id,
        template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
        subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
        tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
        provider_response_json, created_at, updated_at
      ) VALUES (?, NULL, ?, ?, ?, ?, 'erp', ?, ?, 'sepay', 'production', ?, ?, ?, '', '', ?, 'VND', ?, ?, ?, ?, ?, ?, 'draft', '', '', '', NULL, '', '', '{}', ?, ?)`)
        .run(
          rowId, linkedBankTxId, linkedCash?.id || '', linkedShop.company_id || '', effectiveShopId,
          docRow.code, refCandidate, cfg.einvoiceProviderAccountId || '',
          tplCode, series, issuedDate,
          subtotal, vatRate, vatAmount, totalAmount,
          JSON.stringify(buyer), JSON.stringify(normalizedItems), ts, ts,
        );
    }

    if (!existingLinkRow) {
      await db.prepare(`
        INSERT INTO document_links (
          id, company_id, shop_id, direction, source_type, source_id, target_type, target_id,
          link_type, allocated_amount, currency, exchange_rate, certainty, status,
          match_rule, version, note, metadata_json, confirmed_by, confirmed_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'in', 'finance_document', ?, 'tax_hub_einvoice', ?, 'order_to_invoice', ?, 'VND', 1, 'confirmed', 'active', 'sales_to_einvoice', 1, ?, '{}', ?, ?, ?, ?)
      `).run(
        randomUUID(),
        linkedShop.company_id || '',
        effectiveShopId,
        docRow.id,
        rowId,
        totalAmount,
        `Hóa đơn điện tử lập từ Chứng từ bán hàng ${docRow.code}`,
        actor.id,
        ts,
        ts,
        ts,
      ).catch(() => {});
    }

    const row = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(rowId);
    const freshCtx = await buildInvoiceBankCashContext();
    if (body.issueNow) {
      const scan = await runPreIssueComplianceScan({ rowsOverride: [row], linkCtx: freshCtx });
      if (scan.blockingCount > 0) {
        sendJson(response, 422, {
          cannotBypass: true,
          requiresConfirmation: false,
          message: scan.blockingReasons[0] || 'Hóa đơn chưa đủ điều kiện Nguồn thu hoặc chứng từ nguồn.',
          preIssueCheck: scan,
          invoice: serializeEInvoiceRow(row),
        });
        return true;
      }
      if (!body.confirmWarnings && (scan.intermediaryBuyerCount > 0 || scan.genericItemCount > 0 || scan.nonDefaultBuyerCount > 0)) {
        const warningCode = scan.intermediaryBuyerCount > 0
          ? 'INTERMEDIARY_BUYER_NAME'
          : scan.genericItemCount > 0
            ? 'GENERIC_ITEM_NAME'
            : 'NON_DEFAULT_BUYER_NAME';
        sendJson(response, 422, {
          requiresConfirmation: true,
          warningCode,
          message: scan.warnings[0] || 'Cảnh báo: Cần xác nhận tên người mua và hàng hóa trước khi phát hành CQT.',
          preIssueCheck: scan,
          invoice: serializeEInvoiceRow(row),
        });
        return true;
      }
      const client = createSePayEInvoiceClient({
        environment: cfg.einvoiceEnvironment,
        clientId: cfg.einvoiceClientId,
        clientSecret: cfg.einvoiceClientSecret,
        baseUrl: cfg.einvoiceBaseUrl || undefined,
      });
      const settings = await resolveSepayIssueSettings(cfg, client, body.providerAccountId || cfg.einvoiceProviderAccountId, tplCode, series);
      if (!settings.providerAccountId) {
        sendJson(response, 422, { message: 'Chưa chọn tài khoản nhà cung cấp HĐĐT trong cấu hình SePay.', invoice: serializeEInvoiceRow(row) });
        return true;
      }
      const issueRes = await issueTaxHubEInvoiceRow({
        row,
        client,
        providerAccountId: settings.providerAccountId,
        resolvedTemplateCode: settings.resolvedTemplateCode,
        resolvedInvoiceSeries: settings.resolvedInvoiceSeries,
        allowedTemplates: settings.allowedTemplates,
        policy,
        cfg,
        isDraft: false,
        ts,
        linkCtx: freshCtx,
      });
      if (!issueRes.ok) {
        sendJson(response, issueRes.status || 502, { message: issueRes.error, invoice: serializeEInvoiceRow(row) });
        return true;
      }
      await recordAuditEvent(actor.id, 'tax_hub.einvoice.create_from_sales_doc', 'tax_hub_einvoices', rowId, {
        salesDocId: docRow.id, salesDocCode: docRow.code, shopId: effectiveShopId, issued: true,
      });
      sendJson(response, 201, { invoice: issueRes.invoice, providerResponse: issueRes.providerResponse });
      return true;
    }

    await recordAuditEvent(actor.id, 'tax_hub.einvoice.create_from_sales_doc', 'tax_hub_einvoices', rowId, {
      salesDocId: docRow.id, salesDocCode: docRow.code, shopId: effectiveShopId, issued: false,
    });
    sendJson(response, 201, { invoice: serializeEInvoiceRow(row) });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/batch-sync') {
    const cfg = await getSePayConfigInternal();
    const client = createSePayEInvoiceClient({
      environment: cfg.einvoiceEnvironment,
      clientId: cfg.einvoiceClientId,
      clientSecret: cfg.einvoiceClientSecret,
      baseUrl: cfg.einvoiceBaseUrl || undefined,
    });
    const body = parseJsonOrThrow(await readRawBody(request));
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 2000) : [];
    const appCode = String(body.appCode || '').trim();
    const limit = Math.min(2000, Math.max(1, Number(body.limit || 20)));
    let pullSummary = null;
    if (ids.length === 0 && cfg.einvoiceClientId && cfg.einvoiceClientSecret) {
      pullSummary = await pullAndUpsertSePayEInvoices({
        cfg,
        client,
        maxPages: 200,
        perPage: 100,
        fetchDetails: true,
        trackJob: false,
      });
    }
    let rows;
    if (ids.length > 0) {
      const placeholders = ids.map(() => '?').join(',');
      rows = await db.prepare(`SELECT * FROM tax_hub_einvoices WHERE id IN (${placeholders}) ORDER BY updated_at DESC`).all(...ids);
    } else {
      const where = ["(status IN ('queued', 'processing') OR (status = 'issued' AND (cqt_code IS NULL OR cqt_code = '')))"];
      const params = [];
      if (cfg.einvoiceEnvironment === 'production') {
        where.push("(environment = 'production' OR pdf_url LIKE '%sepay-einvoice.com%' OR xml_url LIKE '%portal.matbao.in%')");
      }
      if (appCode && appCode !== 'all') { where.push('LOWER(app_code) = LOWER(?)'); params.push(appCode); }
      rows = await db.prepare(`SELECT * FROM tax_hub_einvoices WHERE ${where.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`).all(...params, limit);
    }
    const ts = nowIso();
    let updatedCount = 0;
    let confirmedCqtCount = 0;
    let failedCount = 0;
    const results = [];
    beginEInvoiceJob('batch_sync', 'Đang đồng bộ mã CQT', rows.length);
    try {
      for (const row of rows) {
        try {
          const inv = await syncTaxHubEInvoiceRow({ row, client, ts, cfg });
          updatedCount += 1;
          if (inv.cqtCode) confirmedCqtCount += 1;
          tickEInvoiceJob({ ok: Boolean(inv.cqtCode), skipped: !inv.cqtCode });
          results.push({ id: row.id, referenceCode: row.reference_code, status: inv.status, cqtCode: inv.cqtCode, ok: true });
        } catch (err) {
          failedCount += 1;
          tickEInvoiceJob({ ok: false, error: err.message });
          results.push({ id: row.id, referenceCode: row.reference_code, ok: false, message: err.message });
        }
      }
    } finally {
      finishEInvoiceJob();
    }
    await recordAuditEvent(actor.id, 'tax_hub.einvoice.batch_sync', 'tax_hub_einvoices', appCode || 'batch', { totalProcessed: rows.length, updatedCount, confirmedCqtCount, failedCount, pullSummary });
    sendJson(response, 200, { totalProcessed: rows.length, updatedCount, confirmedCqtCount, failedCount, pullSummary, results });
    return true;
  }

  const einvPatchMatch = /^\/tax-hub\/einvoices\/([^/]+)$/.exec(resource);
  if (method === 'PATCH' && einvPatchMatch) {
    const id = decodeURIComponent(einvPatchMatch[1]);
    const row = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
    if (!row) {
      sendJson(response, 404, { message: 'Không tìm thấy hóa đơn điện tử.' });
      return true;
    }
    if (!['draft', 'failed'].includes(String(row.status || ''))) {
      sendJson(response, 409, { message: 'Hóa đơn đã phát hành hoặc đang xử lý không thể sửa trực tiếp; hãy dùng chức năng Điều chỉnh hoặc Thay thế.' });
      return true;
    }
    const body = parseJsonOrThrow(await readRawBody(request));
    const cfg = await getSePayConfigInternal();
    let nextShopId = String(row.shop_id || '').trim();
    let nextCompanyId = String(row.company_id || '').trim();
    let shopInfo = null;
    if (body.shopId !== undefined) {
      const requestedShopId = String(body.shopId || '').trim();
      if (requestedShopId) {
        const shopRes = await resolveActiveShopSourceForEInvoice(requestedShopId, body.productId || '');
        if (!shopRes.shop || !shopRes.isActive) {
          sendJson(response, 422, { message: 'Nguồn thu được chọn không tồn tại hoặc đã ngừng hoạt động.' });
          return true;
        }
        nextShopId = shopRes.shop.id;
        nextCompanyId = shopRes.shop.company_id || '';
        shopInfo = shopRes;
      } else {
        nextShopId = '';
      }
    } else if (nextShopId) {
      shopInfo = await resolveActiveShopSourceForEInvoice(nextShopId, body.productId || '');
    }

    const curBuyer = safeJsonParse(row.buyer_json, {});
    const mergedBuyerRaw = body.buyer && typeof body.buyer === 'object'
      ? {
        ...curBuyer,
        type: body.buyer.type !== undefined ? (body.buyer.type === 'organization' ? 'organization' : 'individual') : curBuyer.type,
        name: body.buyer.name !== undefined ? String(body.buyer.name || '').trim() : curBuyer.name,
        taxCode: body.buyer.taxCode !== undefined ? String(body.buyer.taxCode || '').trim() : curBuyer.taxCode,
        address: body.buyer.address !== undefined ? String(body.buyer.address || '').trim() : curBuyer.address,
        email: body.buyer.email !== undefined ? String(body.buyer.email || '').trim() : curBuyer.email,
        phone: body.buyer.phone !== undefined ? String(body.buyer.phone || '').trim() : curBuyer.phone,
      }
      : curBuyer;
    const nextBuyer = resolveCompliantEInvoiceBuyer(mergedBuyerRaw, {
      externalId: row.external_id,
      referenceCode: row.reference_code,
      policy,
    });

    const curItems = safeJsonParse(row.items_json, []);
    const baseTotalAmt = Math.round(Number(row.total_amount || 0));
    const applyShop = Boolean(body.applyShopDefaults && shopInfo?.isActive);
    const shopDefName = String(shopInfo?.product?.name || shopInfo?.shop?.default_item_name || '').trim();
    const shopDefCode = String(shopInfo?.product?.code || shopInfo?.shop?.default_item_code || '').trim();
    const shopDefUnit = String(shopInfo?.product?.unit || shopInfo?.shop?.default_unit || 'Lần').trim();
    const shopDefVat = Number.isFinite(Number(shopInfo?.product?.vat_rate ?? shopInfo?.shop?.default_vat_rate))
      ? Number(shopInfo?.product?.vat_rate ?? shopInfo?.shop?.default_vat_rate)
      : Number(row.vat_rate ?? 0);
    const incomingItems = Array.isArray(body.items) && body.items.length > 0
      ? body.items
      : (
        body.itemName !== undefined || body.itemCode !== undefined || body.unit !== undefined || body.vatRate !== undefined || applyShop
          ? (Array.isArray(curItems) && curItems.length > 0
            ? curItems.map((it, idx) => idx === 0
              ? {
                ...it,
                item_code: body.itemCode !== undefined ? String(body.itemCode || '').trim() : (applyShop && shopDefCode ? shopDefCode : (it.item_code || it.code || cfg.einvoiceDefaultItemCode || 'DV01')),
                item_name: body.itemName !== undefined ? String(body.itemName || '').trim() : (applyShop && shopDefName ? shopDefName : (it.item_name || it.name || '')),
                unit: body.unit !== undefined ? String(body.unit || '').trim() : (applyShop && shopDefUnit ? shopDefUnit : (it.unit || cfg.einvoiceDefaultUnit || 'Lần')),
                tax_rate: body.vatRate !== undefined ? Number(body.vatRate) : (applyShop ? shopDefVat : Number(it.tax_rate ?? row.vat_rate ?? 0)),
                total_amount: curItems.length === 1 ? baseTotalAmt : Number(it.total_amount ?? ((Number(it.amount || 0)) + Number(it.tax_amount || 0))),
              }
              : it)
            : [{
              item_code: String(body.itemCode || (applyShop ? shopDefCode : '') || cfg.einvoiceDefaultItemCode || 'DV01').trim(),
              item_name: String(body.itemName || (applyShop ? shopDefName : '') || '').trim(),
              unit: String(body.unit || (applyShop ? shopDefUnit : '') || cfg.einvoiceDefaultUnit || 'Lần').trim(),
              quantity: 1,
              tax_rate: body.vatRate !== undefined ? Number(body.vatRate) : (applyShop ? shopDefVat : Number(row.vat_rate ?? 0)),
              total_amount: baseTotalAmt,
            }])
          : curItems
      );

    let nextSubtotal = 0;
    let nextVatAmount = 0;
    const normalizedItems = (Array.isArray(incomingItems) && incomingItems.length > 0 ? incomingItems : [{
      item_code: cfg.einvoiceDefaultItemCode || 'DV01',
      item_name: '',
      unit: cfg.einvoiceDefaultUnit || 'Lần',
      quantity: 1,
      tax_rate: Number(row.vat_rate ?? 0),
      total_amount: baseTotalAmt,
    }]).map((it, idx, arr) => {
      const qty = Math.max(0.001, Number(it.quantity || 1));
      const rateRaw = it.tax_rate ?? it.vat_rate ?? it.vatRate ?? body.vatRate ?? row.vat_rate ?? 0;
      const rate = Number.isFinite(Number(rateRaw)) ? Number(rateRaw) : 0;
      const lineTotal = arr.length === 1 && baseTotalAmt > 0 && body.items === undefined
        ? baseTotalAmt
        : Math.round(Number(it.total_amount ?? it.finalAmount ?? (Number(it.amount ?? (Number(it.unit_price ?? it.unitPrice ?? 0) * qty)) * (1 + Math.max(0, rate) / 100))));
      const lineSub = rate > 0 ? Math.round(lineTotal / (1 + rate / 100)) : lineTotal;
      const lineTax = lineTotal - lineSub;
      nextSubtotal += lineSub;
      nextVatAmount += lineTax;
      const cleanName = String(it.item_name || it.name || '').trim();
      const cleanCode = String(it.item_code || it.code || cfg.einvoiceDefaultItemCode || `DV${idx + 1}`).trim();
      const cleanUnit = String(it.unit || cfg.einvoiceDefaultUnit || 'Lần').trim();
      return {
        line_number: idx + 1,
        line_type: Number(it.line_type || 1),
        item_code: cleanCode,
        item_name: cleanName,
        name: cleanName,
        unit: cleanUnit,
        quantity: qty,
        unit_price: Math.round(lineSub / qty),
        amount: lineSub,
        tax_rate: rate,
        tax_amount: lineTax,
        total_amount: lineTotal,
      };
    });
    const nextTotalAmount = nextSubtotal + nextVatAmount;
    const nextVatRate = normalizedItems.length > 0 ? Number(normalizedItems[0].tax_rate ?? row.vat_rate ?? 0) : Number(row.vat_rate ?? 0);
    const nextTemplateCode = body.templateCode !== undefined ? (String(body.templateCode || '').trim() || row.template_code || '1') : row.template_code;
    const nextInvoiceSeries = body.invoiceSeries !== undefined ? (String(body.invoiceSeries || '').trim() || row.invoice_series || 'C26TKN') : row.invoice_series;
    const nextIssuedDate = body.issuedDate !== undefined && String(body.issuedDate || '').trim()
      ? String(body.issuedDate).replace('T', ' ').slice(0, 19)
      : row.issued_date;
    const ts = nowIso();
    await db.prepare(`UPDATE tax_hub_einvoices SET
      company_id = ?, shop_id = ?, template_code = ?, invoice_series = ?, issued_date = ?,
      subtotal_amount = ?, vat_rate = ?, vat_amount = ?, total_amount = ?,
      buyer_json = ?, items_json = ?, updated_at = ?
      WHERE id = ? AND status IN ('draft', 'failed')`)
      .run(
        nextCompanyId,
        nextShopId,
        nextTemplateCode,
        nextInvoiceSeries,
        nextIssuedDate,
        nextSubtotal,
        nextVatRate,
        nextVatAmount,
        nextTotalAmount,
        JSON.stringify(nextBuyer),
        JSON.stringify(normalizedItems),
        ts,
        id,
      );
    if (nextShopId) {
      if (row.bank_tx_id) {
        await db.prepare("UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND (shop_id IS NULL OR shop_id = '')").run(nextShopId, ts, row.bank_tx_id).catch(() => {});
      }
      if (row.cash_transaction_id) {
        await db.prepare("UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND (shop_id IS NULL OR shop_id = '')").run(nextShopId, ts, row.cash_transaction_id).catch(() => {});
      }
    }
    const updated = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
    await recordAuditEvent(actor.id, 'tax_hub.einvoice.update_draft', 'tax_hub_einvoices', id, {
      referenceCode: row.reference_code,
      shopId: nextShopId,
      itemName: normalizedItems[0]?.item_name || '',
      unit: normalizedItems[0]?.unit || '',
      vatRate: nextVatRate,
      buyerName: nextBuyer.name || '',
    });
    sendJson(response, 200, { invoice: serializeEInvoiceRow(updated) });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/einvoices/reconcile-pending-events') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const reconciled = await reconcilePendingEInvoiceEvents(db, {
      referenceCode: String(body.referenceCode || '').trim(),
      nowFn: nowIso,
    });
    sendJson(response, 200, { ok: true, ...reconciled });
    return true;
  }

  const einvLinksMatch = /^\/tax-hub\/einvoices\/([^/]+)\/links$/.exec(resource);
  if (method === 'GET' && einvLinksMatch) {
    const id = decodeURIComponent(einvLinksMatch[1]);
    const isInternal = id.startsWith('fe:');
    const rawId = isInternal ? id.slice(3) : id;
    const entityType = isInternal ? 'finance_einvoice' : 'tax_hub_einvoice';
    const linkData = await getEntityLinks(db, {
      entityType,
      entityId: rawId,
      includeUnlinked: url.searchParams.get('includeUnlinked') === '1',
      includeChain: true,
    });
    if (!linkData.exists && !isInternal) {
      const feFallback = await getEntityLinks(db, { entityType: 'finance_einvoice', entityId: rawId, includeChain: true });
      if (feFallback.exists) {
        const sug = await suggestLinks(db, { sourceType: 'finance_einvoice', sourceId: rawId });
        sendJson(response, 200, { ...feFallback, suggestions: sug.candidates });
        return true;
      }
      sendJson(response, 404, { message: 'Không tìm thấy hóa đơn để xem liên kết.' });
      return true;
    }
    const sug = await suggestLinks(db, { sourceType: entityType, sourceId: rawId });
    sendJson(response, 200, { ...linkData, suggestions: sug.candidates });
    return true;
  }

  const einvActionMatch = /^\/tax-hub\/einvoices\/([^/]+)\/(issue|sync|adjust|adjust-to-zero|replace|cancel|void)$/.exec(resource);
  if (method === 'POST' && einvActionMatch) {
    const id = decodeURIComponent(einvActionMatch[1]);
    const action = einvActionMatch[2];
    const row = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
    if (!row) { sendJson(response, 404, { message: 'Không tìm thấy hóa đơn điện tử.' }); return true; }
    const cfg = await getSePayConfigInternal();
    const client = createSePayEInvoiceClient({
      environment: cfg.einvoiceEnvironment,
      clientId: cfg.einvoiceClientId,
      clientSecret: cfg.einvoiceClientSecret,
      baseUrl: cfg.einvoiceBaseUrl || undefined,
    });
    const body = parseJsonOrThrow(await readRawBody(request));
    const ts = nowIso();

    if (action === 'issue') {
      if (!body.isDraft) {
        const gate = await checkInvoiceReadyForIssue(row, { requireBankAndCash: true });
        if (!gate.ok) {
          sendJson(response, gate.status || 422, {
            message: gate.error,
            cannotBypass: true,
            warningCode: gate.code,
          });
          return true;
        }
      }
      const settings = await resolveSepayIssueSettings(cfg, client, body.providerAccountId || row.provider_account_id, row.template_code, row.invoice_series);
      if (!settings.providerAccountId) {
        sendJson(response, 422, { message: 'Chưa chọn tài khoản nhà cung cấp HĐĐT trong cấu hình SePay.' });
        return true;
      }
      if (!body.isDraft) {
        const scan = await runPreIssueComplianceScan({ rowsOverride: [row] });
        if (scan.blockingCount > 0) {
          sendJson(response, 422, {
            cannotBypass: true,
            warningCode: scan.missingShopSourceCount > 0
              ? 'MISSING_REVENUE_SOURCE'
              : scan.missingSourceDocCount > 0
                ? 'MISSING_SOURCE_DOC'
                : 'PRE_ISSUE_BLOCKED',
            message: scan.blockingReasons?.[0] || scan.warnings?.[0] || `Hóa đơn ${row.reference_code} chưa đủ điều kiện phát hành CQT.`,
            preIssueCheck: scan,
          });
          return true;
        }
        if (!body.confirmWarnings && (scan.intermediaryBuyerCount > 0 || scan.genericItemCount > 0 || scan.nonDefaultBuyerCount > 0)) {
          const warningCode = scan.intermediaryBuyerCount > 0
            ? 'INTERMEDIARY_BUYER_NAME'
            : scan.genericItemCount > 0
              ? 'GENERIC_ITEM_NAME'
              : 'NON_DEFAULT_BUYER_NAME';
          sendJson(response, 422, {
            requiresConfirmation: true,
            warningCode,
            message: scan.warnings[0] || `Cảnh báo: Hóa đơn ${row.reference_code} cần kiểm tra tên người mua và tên hàng hóa trước khi phát hành CQT.`,
            preIssueCheck: scan,
          });
          return true;
        }
      }
      const res = await issueTaxHubEInvoiceRow({
        row,
        client,
        providerAccountId: settings.providerAccountId,
        resolvedTemplateCode: settings.resolvedTemplateCode,
        resolvedInvoiceSeries: settings.resolvedInvoiceSeries,
        allowedTemplates: settings.allowedTemplates,
        policy,
        cfg,
        isDraft: Boolean(body.isDraft),
        ts,
      });
      if (!res.ok) {
        sendJson(response, res.status || 502, { message: res.error });
        return true;
      }
      sendJson(response, 200, { invoice: res.invoice, providerResponse: res.providerResponse, ...(res.idempotentSync ? { idempotentSync: true } : {}) });
      return true;
    }

    if (action === 'sync') {
      try {
        const updated = await syncTaxHubEInvoiceRow({ row, client, ts, cfg });
        sendJson(response, 200, { invoice: updated });
      } catch (err) {
        sendJson(response, 502, { message: err.message });
      }
      return true;
    }

    if (action === 'replace') {
      const settings = await resolveSepayIssueSettings(cfg, client, body.providerAccountId || row.provider_account_id, row.template_code, row.invoice_series);
      if (!settings.providerAccountId) {
        sendJson(response, 422, { message: 'Chưa chọn tài khoản nhà cung cấp HĐĐT trong cấu hình SePay.' });
        return true;
      }
      if (!body.isDraft && !body.confirmWarnings) {
        const scan = await runPreIssueComplianceScan({ rowsOverride: [row] });
        if (scan.intermediaryBuyerCount > 0 && body.resetBuyerToConsumer === false && !body.buyer?.name) {
          sendJson(response, 422, {
            requiresConfirmation: true,
            warningCode: 'INTERMEDIARY_BUYER_NAME',
            message: `Cảnh báo đỏ: Hóa đơn ${row.reference_code} đang ghi tên người mua là đơn vị trung gian thanh toán. Nên đặt lại thành "${DEFAULT_CONSUMER_BUYER_NAME}" khi thay thế.`,
            preIssueCheck: scan,
          });
          return true;
        }
        if (scan.genericItemCount > 0 && !String(body.itemName || '').trim()) {
          sendJson(response, 422, {
            requiresConfirmation: true,
            warningCode: 'GENERIC_ITEM_NAME',
            message: `Cảnh báo: Hóa đơn ${row.reference_code} chưa nhập tên hàng hóa cụ thể khi thay thế. Vui lòng nhập tên sản phẩm thực tế.`,
            preIssueCheck: scan,
          });
          return true;
        }
      }
      const targetVatRate = body.targetVatRate === undefined || body.targetVatRate === null || body.targetVatRate === ''
        ? Number(row.vat_rate ?? 10)
        : Number(body.targetVatRate);
      const res = await replaceTaxHubEInvoiceRow({
        row,
        client,
        settings,
        policy,
        cfg,
        reason: body.reason,
        targetVatRate,
        itemName: body.itemName || '',
        itemCode: body.itemCode || '',
        unit: body.unit || '',
        buyerOverride: body.buyer || null,
        resetBuyerToConsumer: body.resetBuyerToConsumer !== false,
        ts,
      });
      if (!res.ok) {
        sendJson(response, 502, { message: res.error });
        return true;
      }
      sendJson(response, 200, { invoice: res.invoice, replacementInvoice: res.replacementInvoice, providerResponse: res.providerResponse });
      return true;
    }

    if (action === 'adjust-to-zero') {
      if (!['issued', 'adjusted'].includes(String(row.status || '').toLowerCase())) {
        sendJson(response, 409, { message: `Chỉ xử lý về 0 cho hóa đơn đã phát hành (trạng thái hiện tại: ${row.status}).` });
        return true;
      }
      const origSubtotal = Math.abs(Math.round(Number(row.subtotal_amount || 0)));
      const origVat = Math.abs(Math.round(Number(row.vat_amount || 0)));
      const origTotal = Math.abs(Math.round(Number(row.total_amount || 0)));
      if (origTotal <= 0) {
        sendJson(response, 409, { message: 'Hóa đơn này đã có tổng tiền bằng 0 hoặc là hóa đơn điều chỉnh giảm.' });
        return true;
      }
      const provParsed = safeJsonParse(row.provider_response_json, {});
      const provDocType = Number(provParsed?.data?.document_type ?? provParsed?.document_type ?? 0);
      const isReplacementInvoice = Boolean(
        (String(row.parent_einvoice_id || '').trim() && String(row.adjustment_type || '').trim() === 'replace')
        || provDocType === 4,
      );
      const existingZeroChild = await db.prepare(`
        SELECT id, reference_code, status FROM tax_hub_einvoices
        WHERE parent_einvoice_id = ?
          AND (
            (adjustment_type = 'adjust' AND total_amount < 0)
            OR (adjustment_type = 'replace' AND total_amount = 0)
          )
          AND status IN ('processing', 'issued', 'adjusted')
        LIMIT 1
      `).get(row.id).catch(() => null);
      if (existingZeroChild) {
        sendJson(response, 409, { message: `Hóa đơn này đã có chứng từ xử lý về 0 (${existingZeroChild.reference_code}).` });
        return true;
      }
      const settings = await resolveSepayIssueSettings(cfg, client, body.providerAccountId || row.provider_account_id, row.template_code, row.invoice_series);
      if (!settings.providerAccountId) {
        sendJson(response, 422, { message: 'Chưa chọn tài khoản nhà cung cấp HĐĐT trong cấu hình SePay.' });
        return true;
      }
      const isDraft = Boolean(body.isDraft);
      const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
      const curItems = safeJsonParse(row.items_json, []);
      const baseLines = Array.isArray(curItems) && curItems.length > 0
        ? curItems
        : [{
            item_code: 'DV01',
            item_name: 'Hóa đơn xuất nhầm giao dịch không phải doanh thu',
            unit: cfg.einvoiceDefaultUnit || 'Lần',
            quantity: 1,
            unit_price: origSubtotal,
            amount: origSubtotal,
            tax_rate: Number(row.vat_rate ?? 0),
            tax_amount: origVat,
          }];

      if (isReplacementInvoice) {
        // SePay eInvoice API: hóa đơn thay thế (document_type = 4) chỉ được xử lý tiếp bằng POST /v1/invoices/replace.
        const baseRef = `${row.reference_code}-TT0`;
        const refTaken = await db.prepare('SELECT id FROM tax_hub_einvoices WHERE reference_code = ? LIMIT 1').get(baseRef).catch(() => null);
        const childRef = refTaken ? `${baseRef}-${randomUUID().slice(0, 4).toUpperCase()}` : baseRef;
        const reason = String(body.reason || `Thay thế về 0 do phát hành nhầm cho giao dịch không phải doanh thu (${row.invoice_series || ''}${row.invoice_number || row.reference_code})`).trim().slice(0, 255);
        const parsedBuyer = safeJsonParse(row.buyer_json, {});
        const buyerPayload = {
          type: parsedBuyer?.type === 'organization' || parsedBuyer?.type === 'company' ? 'company' : 'personal',
          name: String(parsedBuyer?.name || DECREE_254_CONSUMER_LABEL).trim(),
          ...(parsedBuyer?.legalName || parsedBuyer?.legal_name ? { legal_name: String(parsedBuyer.legalName || parsedBuyer.legal_name).trim() } : {}),
          ...(parsedBuyer?.taxCode || parsedBuyer?.tax_code ? { tax_code: String(parsedBuyer.taxCode || parsedBuyer.tax_code).trim() } : {}),
          ...(parsedBuyer?.address ? { address: String(parsedBuyer.address).trim() } : {}),
          ...(parsedBuyer?.email ? { email: String(parsedBuyer.email).trim() } : {}),
          ...(parsedBuyer?.phone ? { phone: String(parsedBuyer.phone).trim() } : {}),
          ...(parsedBuyer?.buyerCode || parsedBuyer?.buyer_code ? { buyer_code: String(parsedBuyer.buyerCode || parsedBuyer.buyer_code).trim() } : {}),
          ...(parsedBuyer?.nationalId || parsedBuyer?.national_id ? { national_id: String(parsedBuyer.nationalId || parsedBuyer.national_id).trim() } : {}),
          ...(parsedBuyer?.passportNumber || parsedBuyer?.passport_number ? { passport_number: String(parsedBuyer.passportNumber || parsedBuyer.passport_number).trim() } : {}),
        };
        const validTaxRates = new Set([-2, -1, 0, 5, 8, 10]);
        const replaceItems = baseLines
          .filter((it) => Number(it.line_type || 1) !== 4)
          .map((it, idx) => {
            const absQty = Math.abs(Number(it.quantity || 1)) || 1;
            const rawRate = Number(it.tax_rate ?? row.vat_rate ?? 0);
            const taxRate = validTaxRates.has(rawRate) ? rawRate : 0;
            return {
              line_number: idx + 1,
              line_type: 1,
              item_code: String(it.item_code || it.code || `DV${idx + 1}`),
              item_name: String(it.item_name || it.name || 'Hàng hóa, dịch vụ (thay thế về 0)'),
              unit: String(it.unit || cfg.einvoiceDefaultUnit || 'Lần'),
              quantity: absQty,
              unit_price: 0,
              amount: 0,
              tax_rate: taxRate,
              tax_amount: 0,
              total_amount: 0,
            };
          });
        if (replaceItems.length === 0) {
          replaceItems.push({
            line_number: 1,
            line_type: 1,
            item_code: 'DV01',
            item_name: 'Hàng hóa, dịch vụ (thay thế về 0)',
            unit: cfg.einvoiceDefaultUnit || 'Lần',
            quantity: 1,
            unit_price: 0,
            amount: 0,
            tax_rate: validTaxRates.has(Number(row.vat_rate ?? 0)) ? Number(row.vat_rate ?? 0) : 0,
            tax_amount: 0,
            total_amount: 0,
          });
        }
        const origDateStr = String(row.issued_date || '').slice(0, 10);
        const noteText = `Thay thế cho hóa đơn ký hiệu ${row.invoice_series || ''} số ${row.invoice_number || ''} ngày ${origDateStr}: ${reason}`.trim().slice(0, 255);
        replaceItems.push({
          line_number: replaceItems.length + 1,
          line_type: 4,
          item_name: noteText,
        });
        const replacePayload = {
          provider_account_id: settings.providerAccountId,
          original_invoice_reference_code: row.reference_code,
          reference_code: childRef,
          issued_date: vnNow,
          currency: row.currency || 'VND',
          payment_method: 'TM/CK',
          is_draft: isDraft,
          notes: reason,
          total_amount: 0,
          buyer: buyerPayload,
          items: replaceItems.map((it) => (
            it.line_type === 4
              ? { line_number: it.line_number, line_type: 4, item_name: it.item_name }
              : {
                  line_number: it.line_number,
                  line_type: 1,
                  item_code: it.item_code,
                  item_name: it.item_name,
                  unit: it.unit,
                  quantity: it.quantity,
                  unit_price: 0,
                  tax_rate: it.tax_rate,
                  tax_amount: 0,
                }
          )),
        };
        let providerRes;
        try {
          providerRes = await client.replaceInvoice(replacePayload);
        } catch (err) {
          const errMsg = String(err?.message || 'Lỗi kết nối nhà cung cấp HĐĐT');
          logger.error('einvoice_replace_to_zero_failed', { id: row.id, referenceCode: row.reference_code, childRef, error: errMsg });
          const isClientErr = /HTTP\s+4\d\d\b/.test(errMsg);
          sendJson(response, isClientErr ? 422 : 502, {
            message: `SePay từ chối lập hóa đơn thay thế về 0: ${errMsg}`,
            upstreamCode: 'SEPAY_REPLACE_REJECTED',
          });
          return true;
        }
        const trackingCode = String(providerRes?.data?.tracking_code || providerRes?.tracking_code || childRef);
        const childId = randomUUID();
        await db.transaction(async () => {
          await db.prepare('UPDATE tax_hub_einvoices SET status = ?, adjustment_type = ?, updated_at = ? WHERE id = ?')
            .run('replaced', 'replace', ts, row.id);
          await db.prepare(`INSERT INTO tax_hub_einvoices (
            id, event_id, bank_tx_id, cash_transaction_id, company_id, shop_id,
            app_code, external_id, reference_code, provider, environment, provider_account_id,
            template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
            subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
            tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
            provider_response_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'sepay', 'production', ?, ?, ?, '', '', ?, ?, 0, ?, 0, 0, ?, ?, ?, ?, '', '', ?, 'replace', '', ?, ?, ?)`)
            .run(
              childId, row.event_id, row.bank_tx_id || '', row.cash_transaction_id || '', row.company_id || '', row.shop_id || '',
              row.app_code, `${row.external_id}-TT0`, childRef,
              settings.providerAccountId,
              settings.resolvedTemplateCode || row.template_code || '1',
              settings.resolvedInvoiceSeries || row.invoice_series || 'C26TKN',
              vnNow, row.currency || 'VND',
              Number(row.vat_rate ?? 0),
              row.buyer_json || '{}', JSON.stringify(replaceItems),
              isDraft ? 'draft' : 'processing',
              trackingCode, row.id, JSON.stringify(providerRes || {}), ts, ts,
            );
          if (!isDraft) {
            await db.prepare(`
              INSERT INTO alert_evidence_attachments (
                id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
                file_name, stored_path, mime_type, file_size, note, created_by, created_at
              ) VALUES (?, '', 'EINVOICE_NON_SALES_INTERNAL', 'tax_hub_einvoice', ?, 'einvoice_replace_proof', ?, ?, '', 'application/json', 0, ?, ?, ?)
            `).run(
              randomUUID(),
              row.id,
              childRef,
              `Thay-the-0-${childRef}`,
              reason,
              actor?.id || null,
              ts,
            );
          }
        });
        await syncEInvoicesToGeneralLedger({ policy }).catch((error) => logger.error('einvoice_ledger_sync_failed', { code: error.code || 'SYNC_FAILED' }));
        await evaluateContextualAlerts(db, { trigger: 'einvoice_replace_to_zero' }).catch(() => {});
        await emitDomainEvent(db, {
          eventType: 'einvoice.replaced_to_zero',
          entityType: 'tax_hub_einvoice',
          entityId: row.id,
          companyId: row.company_id || '',
          shopId: row.shop_id || '',
          affectedModules: ['einvoices', 'alerts', 'tax', 'ledger', 'overviews'],
          payload: { referenceCode: row.reference_code, replacementReferenceCode: childRef, totalAmount: 0 },
          actorId: actor?.id || '',
        }).catch(() => {});
        const updatedParent = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(row.id);
        const childRow = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(childId);
        sendJson(response, 200, {
          ok: true,
          mode: 'replace',
          message: `Đã gửi hóa đơn thay thế về 0 (${childRef}, ${origTotal.toLocaleString('vi-VN')} đ -> 0 đ) lên SePay.`,
          invoice: serializeEInvoiceRow(updatedParent),
          replacementInvoice: serializeEInvoiceRow(childRow),
          adjustmentInvoice: serializeEInvoiceRow(childRow),
          providerResponse: providerRes,
        });
        return true;
      }

      const baseRef = `${row.reference_code}-DC0`;
      const refTaken = await db.prepare('SELECT id FROM tax_hub_einvoices WHERE reference_code = ? LIMIT 1').get(baseRef).catch(() => null);
      const childRef = refTaken ? `${baseRef}-${randomUUID().slice(0, 4).toUpperCase()}` : baseRef;
      const reason = String(body.reason || `Điều chỉnh giảm về 0 do phát hành nhầm cho giao dịch không phải doanh thu (${row.invoice_series || ''}${row.invoice_number || row.reference_code})`).trim().slice(0, 255);
      const decreaseItems = baseLines.map((it, idx) => {
        const absQty = Math.abs(Number(it.quantity || 1)) || 1;
        const absAmt = baseLines.length === 1
          ? origSubtotal
          : Math.abs(Math.round(Number(it.amount ?? (absQty * Number(it.unit_price || 0)))));
        const absTax = baseLines.length === 1
          ? origVat
          : Math.abs(Math.round(Number(it.tax_amount ?? 0)));
        const absUnitPrice = absQty > 0 ? Math.abs(Number(it.unit_price || (absAmt / absQty))) : absAmt;
        const taxRate = Number(it.tax_rate ?? row.vat_rate ?? 0);
        return {
          line_number: idx + 1,
          line_type: 1,
          item_code: String(it.item_code || it.code || `DV${idx + 1}`),
          item_name: String(it.item_name || it.name || 'Điều chỉnh giảm hóa đơn xuất nhầm'),
          unit: String(it.unit || cfg.einvoiceDefaultUnit || 'Lần'),
          quantity: -absQty,
          unit_price: absUnitPrice,
          amount: -absAmt,
          tax_rate: taxRate,
          tax_amount: -absTax,
          total_amount: -(absAmt + absTax),
        };
      });
      const apiPayload = {
        provider_account_id: settings.providerAccountId,
        original_invoice_reference_code: row.reference_code,
        reference_code: childRef,
        adjustment_type: 'decrease',
        issued_date: vnNow,
        currency: row.currency || 'VND',
        payment_method: 'TM/CK',
        is_draft: isDraft,
        notes: reason,
        total_amount: -origTotal,
        items: decreaseItems.map((it) => ({
          line_number: it.line_number,
          line_type: 1,
          item_code: it.item_code,
          item_name: it.item_name,
          unit: it.unit,
          quantity: it.quantity,
          unit_price: Math.round(it.unit_price),
          tax_rate: it.tax_rate,
          tax_amount: Math.round(it.tax_amount),
        })),
      };
      let providerRes;
      try {
        providerRes = await client.adjustInvoice(apiPayload);
      } catch (err) {
        const errMsg = String(err?.message || 'Lỗi kết nối nhà cung cấp HĐĐT');
        logger.error('einvoice_adjust_to_zero_failed', { id: row.id, referenceCode: row.reference_code, childRef, error: errMsg });
        const isClientErr = /HTTP\s+4\d\d\b/.test(errMsg);
        sendJson(response, isClientErr ? 422 : 502, {
          message: `SePay từ chối lập hóa đơn điều chỉnh giảm về 0: ${errMsg}`,
          upstreamCode: 'SEPAY_ADJUST_REJECTED',
        });
        return true;
      }
      const trackingCode = String(providerRes?.data?.tracking_code || providerRes?.tracking_code || childRef);
      const childId = randomUUID();
      await db.transaction(async () => {
        await db.prepare('UPDATE tax_hub_einvoices SET status = ?, adjustment_type = ?, updated_at = ? WHERE id = ?')
          .run('adjusted', 'adjust', ts, row.id);
        await db.prepare(`INSERT INTO tax_hub_einvoices (
          id, event_id, bank_tx_id, cash_transaction_id, company_id, shop_id,
          app_code, external_id, reference_code, provider, environment, provider_account_id,
          template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
          subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
          tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
          provider_response_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'sepay', 'production', ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, 'adjust', '', ?, ?, ?)`)
          .run(
            childId, row.event_id, row.bank_tx_id || '', row.cash_transaction_id || '', row.company_id || '', row.shop_id || '',
            row.app_code, `${row.external_id}-DC0`, childRef,
            settings.providerAccountId,
            settings.resolvedTemplateCode || row.template_code || '1',
            settings.resolvedInvoiceSeries || row.invoice_series || 'C26TKN',
            vnNow, row.currency || 'VND',
            -origSubtotal, Number(row.vat_rate ?? 0), -origVat, -origTotal,
            row.buyer_json || '{}', JSON.stringify(decreaseItems),
            isDraft ? 'draft' : 'processing',
            trackingCode, row.id, JSON.stringify(providerRes || {}), ts, ts,
          );
        if (!isDraft) {
          await db.prepare(`
            INSERT INTO alert_evidence_attachments (
              id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
              file_name, stored_path, mime_type, file_size, note, created_by, created_at
            ) VALUES (?, '', 'EINVOICE_NON_SALES_INTERNAL', 'tax_hub_einvoice', ?, 'einvoice_adjust_zero', ?, ?, '', 'application/json', 0, ?, ?, ?)
          `).run(
            randomUUID(),
            row.id,
            childRef,
            `Dieu-chinh-giam-0-${childRef}`,
            reason,
            actor?.id || null,
            ts,
          );
        }
      });
      await syncEInvoicesToGeneralLedger({ policy }).catch((error) => logger.error('einvoice_ledger_sync_failed', { code: error.code || 'SYNC_FAILED' }));
      await evaluateContextualAlerts(db, { trigger: 'einvoice_adjust_to_zero' }).catch(() => {});
      await emitDomainEvent(db, {
        eventType: 'einvoice.adjusted_to_zero',
        entityType: 'tax_hub_einvoice',
        entityId: row.id,
        companyId: row.company_id || '',
        shopId: row.shop_id || '',
        affectedModules: ['einvoices', 'alerts', 'tax', 'ledger', 'overviews'],
        payload: { referenceCode: row.reference_code, adjustmentReferenceCode: childRef, totalAmount: -origTotal },
        actorId: actor?.id || '',
      }).catch(() => {});
      const updatedParent = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(row.id);
      const childRow = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(childId);
      sendJson(response, 200, {
        ok: true,
        mode: 'adjust',
        message: `Đã gửi hóa đơn điều chỉnh giảm về 0 (${childRef}, -${origTotal.toLocaleString('vi-VN')} đ) lên SePay.`,
        invoice: serializeEInvoiceRow(updatedParent),
        adjustmentInvoice: serializeEInvoiceRow(childRow),
        providerResponse: providerRes,
      });
      return true;
    }

    if (action === 'adjust') {
      if (!['issued', 'adjusted'].includes(String(row.status || '').toLowerCase())) {
        sendJson(response, 409, { message: `Chỉ được điều chỉnh hóa đơn đã phát hành (trạng thái hiện tại: ${row.status}).` });
        return true;
      }
      const reason = String(body.reason || 'Điều chỉnh hóa đơn').trim();
      const childRef = `${row.reference_code}-ADJ-${randomUUID().slice(0, 6).toUpperCase()}`;
      const curItems = safeJsonParse(row.items_json, []);
      const overrideItemName = String(body.itemName || '').trim();
      const overrideItemCode = String(body.itemCode || '').trim();
      const overrideUnit = String(body.unit || '').trim();
      const adjustItems = (overrideItemName || overrideItemCode || overrideUnit || body.targetVatRate !== undefined)
        ? (Array.isArray(curItems) && curItems.length > 0 ? curItems : [{ item_code: 'DV01', item_name: '', unit: cfg.einvoiceDefaultUnit || 'Lần', quantity: 1, unit_price: 0, tax_rate: Number(row.vat_rate ?? 0) }]).map((it, idx) => ({
          line_number: idx + 1,
          line_type: 1,
          item_code: overrideItemCode || String(it.item_code || it.code || `DV${idx + 1}`),
          item_name: overrideItemName || String(it.item_name || it.name || ''),
          unit: overrideUnit || String(it.unit || cfg.einvoiceDefaultUnit || 'Lần'),
          quantity: Number(it.quantity || 1),
          unit_price: Number(it.unit_price || 0),
          tax_rate: body.targetVatRate !== undefined && body.targetVatRate !== null && body.targetVatRate !== ''
            ? Number(body.targetVatRate)
            : Number(it.tax_rate ?? row.vat_rate ?? 0),
        }))
        : undefined;
      const res = await client.adjustInvoice({
        original_invoice_reference_code: row.reference_code,
        original_reference_code: row.reference_code,
        reference_code: childRef,
        reason,
        ...(adjustItems ? { items: adjustItems } : {}),
        ...(body.buyer && typeof body.buyer === 'object' ? { buyer: body.buyer } : {}),
        ...body.providerPayload,
      });
      await db.prepare('UPDATE tax_hub_einvoices SET status = ?, adjustment_type = ?, updated_at = ? WHERE id = ?')
        .run('adjusted', 'adjust', ts, id);
      const updated = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
      await notifyOwningApp(row.app_code, 'invoice.adjusted', { ...serializeEInvoiceRow(updated), action, reason });
      sendJson(response, 200, { invoice: serializeEInvoiceRow(updated), providerResponse: res });
      return true;
    }

    if (action === 'cancel' || action === 'void') {
      if (!['issued', 'adjusted'].includes(String(row.status || '').toLowerCase())) {
        sendJson(response, 409, { message: `Chỉ được hủy hóa đơn đã phát hành (trạng thái hiện tại: ${row.status}).` });
        return true;
      }
      const reason = String(body.reason || 'Hủy hóa đơn điện tử theo thỏa thuận').trim();
      const evtRes = await processInboundEInvoiceEvent(db, {
        payload: {
          eventId: `local-cancel-${row.id}-${ts}`,
          referenceCode: row.reference_code,
          status: 'cancelled',
          reason,
          eventTimestamp: ts,
        },
        skipAuthCheck: true,
        nowFn: () => ts,
      });
      const updated = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
      await notifyOwningApp(row.app_code, 'invoice.cancelled', { ...serializeEInvoiceRow(updated), action, reason });
      const issuedDate = String(row.issued_at || row.created_at || '').slice(0, 10);
      const legalNotice = issuedDate >= '2025-06-01'
        ? 'Lưu ý NĐ 70/2025/NĐ-CP và NĐ 254/2026/NĐ-CP: từ 01/06/2025 hóa đơn đã phát hành có sai sót nên lập Hóa đơn điều chỉnh hoặc Hóa đơn thay thế (hoặc Mẫu 04/SS-HĐĐT) thay vì hủy.'
        : '';
      sendJson(response, 200, { invoice: serializeEInvoiceRow(updated), transition: evtRes, ...(legalNotice ? { legalNotice } : {}) });
      return true;
    }
  }

  // HTKK XML Export (strictly period-filtered by from/to for all 4 forms)
  const paidIncomeFromPayrollRecord = (record, includesDate) => {
    try { return payrollIncomeInPeriod(record, includesDate); }
    catch (error) { throw new HttpError(422, error.message); }
  };

  async function buildHtkkXmlPayload({
    formCode,
    from = '',
    to = '',
    period = '',
    appCode = '',
    filingType = 'C',
    supplementCount = 0,
    expectedReportVersion = null,
  }) {
    const cleanFrom = String(from || '').trim();
    const cleanTo = String(to || '').trim();
    const cleanApp = String(appCode || '').trim();
    const dateInRange = (isoDate) => {
      const clean = String(isoDate || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return !cleanFrom && !cleanTo;
      if (cleanFrom && clean < cleanFrom) return false;
      if (cleanTo && clean > cleanTo) return false;
      return true;
    };

    let xmlPayload = { from: cleanFrom, to: cleanTo, period, filingType, supplementCount };
    if (formCode === '01_GTGT') {
      const summary = await computeSummaryReport({ from: cleanFrom, to: cleanTo, appCode: cleanApp && cleanApp !== 'all' ? cleanApp : '' }, policy);
      xmlPayload = {
        ...xmlPayload,
        totalSalesBase: summary.totals.taxableRevenue,
        totalOutputVat: summary.totals.outputVat,
        totalPurchaseBase: summary.totals.totalPurchaseBase,
        estimatedInputVat: summary.totals.estimatedInputVat,
        priorPeriodCarriedVat: summary.totals.priorPeriodCarriedVat,
        deductibleInputVat: summary.totals.deductibleInputVat,
        outputByRate: summary.outputByRate,
      };
    } else if (formCode === '01_CNKD_TMDT') {
      const where = ['(marketplace_vat_withheld > 0 OR marketplace_pit_withheld > 0)'];
      const params = [];
      if (cleanApp && cleanApp !== 'all') { where.push('LOWER(app_code) = LOWER(?)'); params.push(cleanApp); }
      if (cleanFrom) { where.push('SUBSTR(occurred_at, 1, 10) >= ?'); params.push(cleanFrom); }
      if (cleanTo) { where.push('SUBSTR(occurred_at, 1, 10) <= ?'); params.push(cleanTo); }
      const rows = await db.prepare(
        `SELECT * FROM tax_hub_events WHERE ${where.join(' AND ')} ORDER BY occurred_at DESC`
      ).all(...params);
      xmlPayload.items = rows.map((r) => {
        const seller = safeJsonParse(r.seller_json, {});
        return {
          sellerId: seller.id || '',
          sellerName: seller.name || '',
          sellerTaxCode: seller.taxCode || '',
          categoryCode: r.marketplace_category || 'goods',
          grossAmount: Number(r.gross_amount || 0),
          vatWithheld: Number(r.marketplace_vat_withheld || 0),
          pitWithheld: Number(r.marketplace_pit_withheld || 0),
        };
      });
    } else if (formCode === '01_NTNN') {
      const contractorRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_contractor_taxes'").all();
      xmlPayload.items = contractorRows
        .map((r) => safeJsonParse(r.payload_json, {}))
        .filter((item) => dateInRange(item.paymentDate));
    } else if (formCode === '05_KK_TNCN') {
      let inPeriod = dateInRange;
      if (!cleanFrom && !cleanTo) {
        let info;
        try { info = declarationPeriod(period); } catch (error) { throw new HttpError(422, error.message); }
        inPeriod = (date) => info.months.includes(String(date).slice(0, 7));
      }
      const payrollRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope IN ('payroll', 'finance_payroll')").all();
      const filteredPayroll = payrollRows.map(row => safeJsonParse(row.payload_json, {})).flatMap(record => {
        const line = paidIncomeFromPayrollRecord(record, inPeriod);
        return line ? [{ ...record, ...line }] : [];
      });
      const casualRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_casual_income_payments'").all();
      const filteredCasual = casualRows.map(row => safeJsonParse(row.payload_json, {}))
        .filter(item => item && item.status !== 'Đã hủy' && inPeriod(item.paymentDate));

      const people = new Set();
      const residentContractPeople = new Set();
      const residentWithheldPeople = new Set();
      const nonResidentWithheldPeople = new Set();
      let residentTaxableIncome = 0;
      let nonResidentTaxableIncome = 0;
      let withheldIncomeResident = 0;
      let withheldIncomeNonResident = 0;
      let residentPitWithheld = 0;
      let nonResidentPitWithheld = 0;

      for (const p of filteredPayroll) {
        const personId = String(p.employeeId || p.employeeCode || p.name || p.key || '').trim().toLowerCase();
        const isNonResident = p.residency === 'non_resident';
        if (personId) {
          people.add(`emp:${personId}`);
          if (!isNonResident) residentContractPeople.add(`emp:${personId}`);
        }
        const income = Math.max(0, p.gross - Number(p.exemptIncome || 0));
        const pit = Math.max(0, Number(p.taxDeduction ?? p.tax ?? 0));
        if (isNonResident) {
          nonResidentTaxableIncome += income;
          nonResidentPitWithheld += pit;
          if (pit > 0) {
            withheldIncomeNonResident += income;
            if (personId) nonResidentWithheldPeople.add(`emp:${personId}`);
          }
        } else {
          residentTaxableIncome += income;
          residentPitWithheld += pit;
          if (pit > 0) {
            withheldIncomeResident += income;
            if (personId) residentWithheldPeople.add(`emp:${personId}`);
          }
        }
      }
      for (const c of filteredCasual) {
        const personId = String(c.taxCode || c.identityNumber || c.payeeName || c.key || '').trim().toLowerCase();
        const isNonResident = c.residency === 'non_resident';
        if (personId) people.add(`casual:${personId}`);
        const income = Math.max(0, Number(c.amount || 0));
        const pit = Math.max(0, Number(c.tax || 0));
        if (isNonResident) {
          nonResidentTaxableIncome += income;
          nonResidentPitWithheld += pit;
          if (pit > 0) {
            withheldIncomeNonResident += income;
            if (personId) nonResidentWithheldPeople.add(`casual:${personId}`);
          }
        } else {
          residentTaxableIncome += income;
          residentPitWithheld += pit;
          if (pit > 0) {
            withheldIncomeResident += income;
            if (personId) residentWithheldPeople.add(`casual:${personId}`);
          }
        }
      }

      xmlPayload.employeeCount = people.size || (filteredPayroll.length + filteredCasual.length);
      xmlPayload.residentContractCount = residentContractPeople.size;
      xmlPayload.residentWithheldCount = residentWithheldPeople.size;
      xmlPayload.nonResidentWithheldCount = nonResidentWithheldPeople.size;
      xmlPayload.taxWithheldHeadcount = residentWithheldPeople.size + nonResidentWithheldPeople.size;
      xmlPayload.residentTaxableIncome = Math.round(residentTaxableIncome);
      xmlPayload.nonResidentTaxableIncome = Math.round(nonResidentTaxableIncome);
      xmlPayload.totalTaxableIncome = Math.round(residentTaxableIncome + nonResidentTaxableIncome);
      xmlPayload.withheldIncomeResident = Math.round(withheldIncomeResident);
      xmlPayload.withheldIncomeNonResident = Math.round(withheldIncomeNonResident);
      xmlPayload.residentPitWithheld = Math.round(residentPitWithheld);
      xmlPayload.nonResidentPitWithheld = Math.round(nonResidentPitWithheld);
      xmlPayload.totalPitWithheld = Math.round(residentPitWithheld + nonResidentPitWithheld);
    } else if (formCode === '03_TNDN') {
      const targetYear = Number(period);
      const citReport = await computeCitFinalizationData(targetYear, policy);
      if (expectedReportVersion !== null && expectedReportVersion !== citReport.reportVersion) {
        throw new HttpError(409, 'Số liệu đã thay đổi. Mở lại quyết toán để kiểm tra trước khi xuất.');
      }
      xmlPayload = {
        ...xmlPayload,
        period: String(targetYear),
        from: `${targetYear}-01-01`,
        to: `${targetYear}-12-31`,
        taxYear: targetYear,
        ...citReport.xmlPayload,
      };
    } else if (formCode === '05_QTT_TNCN') {
      const targetYear = Number((cleanFrom || cleanTo || period || todayVietnamIso()).slice(0, 4));
      const payrollRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope IN ('payroll', 'finance_payroll')").all();
      if (!Number.isInteger(targetYear) || targetYear < 2024 || targetYear > 2200) throw new HttpError(422, 'Năm quyết toán không hợp lệ.');
      const authRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'hr_pit_authorizations'").all();
      const authorized = new Set(authRows.map(row => safeJsonParse(row.payload_json, {}))
        .filter(item => Number(item.year) === targetYear && item.authorized === true).map(item => item.employeeId));
      const staff = await db.prepare('SELECT u.id, u.employee_code, p.details_json FROM users u LEFT JOIN employee_profiles p ON p.user_id = u.id').all();
      const byCode = new Map(staff.filter(row => row.employee_code).map(row => [row.employee_code.toLocaleLowerCase('vi-VN'), row]));
      const byId = new Map(staff.map(row => [row.id, row]));
      const empAgg = new Map();
      for (const pr of payrollRows) {
        const p = safeJsonParse(pr.payload_json, {});
        const line = paidIncomeFromPayrollRecord(p, date => date.startsWith(`${targetYear}-`));
        if (!line) continue;
        const code = String(p.employeeCode || '').trim().toLocaleLowerCase('vi-VN');
        const employee = p.employeeId ? byId.get(p.employeeId) : byCode.get(code);
        const empId = employee?.id || p.employeeId || code;
        if (!empId) throw new HttpError(422, 'Cần xác định người nhận lương trước khi xuất quyết toán.');
        const cur = empAgg.get(empId) || {
          employeeCode: p.employeeCode || employee?.employee_code || empId,
          employeeName: p.employeeName || p.name || empId,
          taxCode: p.taxCode || '',
          authorized: authorized.has(empId),
          payslips: [],
        };
        cur.payslips.push(line);
        empAgg.set(empId, cur);
      }
      const items = Array.from(empAgg, ([id, { payslips, ...employee }]) => {
        const details = safeJsonParse(byId.get(id)?.details_json, {});
        const result = annualPitFinalization({ year: targetYear, payslips, familyMembers: details.familyMembers ?? details.familyList });
        return { ...employee, ...result, totalIncome: result.totalIncome - result.exemptIncome };
      });
      xmlPayload = {
        ...xmlPayload,
        period: String(targetYear),
        from: `${targetYear}-01-01`,
        to: `${targetYear}-12-31`,
        year: targetYear,
        items,
      };
    }
    return xmlPayload;
  }

  function returnPeriod(formCode, input, { lock = false } = {}) {
    const annual = formCode === '03_TNDN' || formCode === '05_QTT_TNCN';
    if (!annual && !['01_GTGT', '05_KK_TNCN', '01_NTNN', '01_CNKD_TMDT'].includes(formCode)) {
      throw new HttpError(422, 'Mẫu tờ khai chưa được hỗ trợ.');
    }
    const from = String(input.from || '').trim();
    const to = String(input.to || '').trim();
    const supplied = String(input.period || '').trim().toUpperCase();
    if ((from && !isCalendarDate(from)) || (to && !isCalendarDate(to)) || (from && to && from > to)) {
      throw new HttpError(422, 'Khoảng ngày kê khai không hợp lệ.');
    }
    if (lock && !supplied) throw new HttpError(422, 'Thiếu kỳ kê khai cần chốt.');
    if (annual) {
      const period = supplied || (from || to || todayVietnamIso()).slice(0, 4);
      if (!/^\d{4}$/.test(period) || Number(period) < 2024 || Number(period) > 2200 ||
          [from, to].some(date => date && !date.startsWith(period))) {
        throw new HttpError(422, 'Ngày và năm quyết toán không khớp.');
      }
      return { period, from: period + '-01-01', to: period + '-12-31' };
    }
    if (Boolean(from) !== Boolean(to)) throw new HttpError(422, 'Chọn đủ ngày bắt đầu và kết thúc.');
    const period = supplied || vatPeriodForDates(from, to) || (from || todayVietnamIso()).slice(0, 7);
    const range = vatPeriodRange(period);
    if (!range || (from && (from < range.from || to > range.to)) ||
        (lock && from && (from !== range.from || to !== range.to))) {
      throw new HttpError(422, 'Ngày không khớp kỳ kê khai. Chọn trọn tháng hoặc quý cần chốt.');
    }
    return { period, from: from || range.from, to: to || range.to };
  }

  function returnVersion(formCode, payload) {
    const { filingType, supplementCount, ...values } = payload;
    return sha256Hex(JSON.stringify([formCode, values, policy.companyTaxProfile?.taxCode, policy.companyTaxProfile?.companyName]));
  }

  function checkReturnVersion(formCode, payload, lock) {
    if (!lock?.locked || formCode === '03_TNDN') return;
    if (lock.reportVersion !== returnVersion(formCode, payload)) {
      throw new HttpError(409, 'Số liệu khác bản đã chốt. Kiểm tra lại kỳ và nguồn trước khi xuất.');
    }
  }

  if (method === 'GET' && resource === '/tax-hub/htkk-export') {
    const formCode = String(url.searchParams.get('form') || '01_GTGT').toUpperCase();
    const { period, from, to } = returnPeriod(formCode, Object.fromEntries(url.searchParams));
    const filingType = String(url.searchParams.get('filingType') || url.searchParams.get('loaiTKhai') || 'C').toUpperCase();
    const supplementCount = Math.max(0, Number(url.searchParams.get('supplementCount') || url.searchParams.get('soLan') || 0));
    const appCode = String(url.searchParams.get('appCode') || '').trim();
    const format = String(url.searchParams.get('format') || 'xml').toLowerCase();
    const xmlPayload = await buildHtkkXmlPayload({
      formCode,
      from,
      to,
      period,
      appCode,
      filingType,
      supplementCount,
      expectedReportVersion: url.searchParams.has('reportVersion') ? url.searchParams.get('reportVersion') : null,
    });

    checkReturnVersion(formCode, xmlPayload, (await loadReturnLocks())[`${formCode}:${period}`]);
    const xml = buildHtkkXml(formCode, xmlPayload, policy);
    const validation = validateHtkkXml(formCode, xml);
    const exportMeta = {
      exportClassification: validation.valid ? 'review_draft' : 'invalid_draft',
      exportLabel: validation.valid
        ? 'Bản kiểm tra - chưa xác nhận cơ quan thuế chấp nhận'
        : 'Bản lỗi cấu trúc - không được gửi chính thức',
      officialSendAllowed: false,
      canSubmitToTaxAuthority: false,
      filingAccepted: false,
    };
    if (format === 'json') {
      sendJson(response, 200, { formCode, period, from, to, xml, validation: { ...validation, ...exportMeta }, ...exportMeta });
      return true;
    }
    response.writeHead(200, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': `attachment; filename="HTKK_BAN_KIEM_TRA_${formCode}_${period.replace(/[^a-zA-Z0-9_-]/g, '_')}.xml"`,
      'X-HTKK-Validation-Status': validation.windowsHtkkValidationStatus,
      'X-HTKK-Structural-Valid': validation.valid ? 'true' : 'false',
      'X-HTKK-Export-Kind': exportMeta.exportClassification,
      'X-HTKK-Official-Send-Allowed': 'false',
      'Cache-Control': 'no-store',
    });
    response.end(xml);
    return true;
  }

  function citYear(value) {
    if (!['number', 'string'].includes(typeof value) || !/^\d{4}$/.test(String(value)) || value < 2024 || value > 2200) {
      throw new HttpError(422, 'Năm quyết toán TNDN phải từ 2024 đến 2200.');
    }
    return String(value);
  }

  async function loadReturnLocks() {
    return loadTaxRecords('finance_tax_return_locks_v1');
  }

  async function loadTaxRecords(key) {
    const raw = await getSetting(key);
    const records = raw ? safeJsonParse(raw, null) : {};
    if (!records || typeof records !== 'object' || Array.isArray(records)) {
      throw new HttpError(409, 'Dữ liệu tờ khai đã lưu bị lỗi. Cần kiểm tra trước khi ghi tiếp.');
    }
    return records;
  }

  async function updateTaxReturns(write) {
    return db.transaction(async () => {
      if (db.pool) await db.query("SELECT pg_advisory_xact_lock(hashtext('finance_tax_return_locks_v1'))");
      return write(await loadReturnLocks());
    });
  }

  function normalizeCitAdjustments(year, input) {
    function amount(value, label, minimum = 0) {
      if (!Number.isSafeInteger(value) || value < minimum) {
        throw new HttpError(422, `${label} phải là số nguyên từ ${minimum} đồng.`);
      }
      return value;
    }
    if (!Array.isArray(input.lossCarryforwards) || !Array.isArray(input.nonDeductibleItems)) {
      throw new HttpError(422, 'Cần gửi đủ danh sách chuyển lỗ và chi phí không được trừ.');
    }
    const years = new Set();
    const lossCarryforwards = input.lossCarryforwards.map(row => {
      const source = String(row?.year ?? '').trim();
      if (!['number', 'string'].includes(typeof row?.year) || !/^[1-9]\d{3}$/.test(source) || source >= year) {
        throw new HttpError(422, 'Năm phát sinh lỗ phải trước năm quyết toán.');
      }
      if (years.has(source)) throw new HttpError(422, `Năm ${source} bị trùng. Hãy gộp số lỗ của cùng năm vào một dòng.`);
      years.add(source);
      const lossAmount = amount(row.lossAmount, 'Số lỗ phát sinh', 1);
      const usedPrior = amount(row.usedPrior, 'Số lỗ đã chuyển');
      if (usedPrior > lossAmount) throw new HttpError(422, `Số đã chuyển vượt số lỗ năm ${source}.`);
      return { year: source, lossAmount, usedPrior };
    });
    const nonDeductibleItems = input.nonDeductibleItems.map(row => {
      if (typeof row?.description !== 'string' || !row.description.trim()) throw new HttpError(422, 'Thiếu nội dung khoản chi không được trừ.');
      return { id: row.id, description: row.description.trim(), amount: amount(row.amount, 'Khoản chi', 1), basis: String(row.basis ?? '').trim() };
    });
    amount(nonDeductibleItems.reduce((total, row) => total + row.amount, 0), 'Tổng chi phí không được trừ');
    return {
      lossCarryforwards, nonDeductibleItems,
      provisionalTaxPaid: amount(input.provisionalTaxPaid, 'Thuế đã tạm nộp'),
      exemptIncome: amount(input.exemptIncome === undefined ? 0 : input.exemptIncome, 'Thu nhập miễn thuế'),
      totalDecreaseAdjustments: amount(input.totalDecreaseAdjustments === undefined ? 0 : input.totalDecreaseAdjustments, 'Điều chỉnh giảm'),
    };
  }

  async function computeCitFinalizationData(taxYear, activePol, allowRepair = false) {
    const yearStr = citYear(taxYear);
    const fromDate = `${yearStr}-01-01`;
    const toDate = `${yearStr}-12-31`;
    const storedAll = await loadTaxRecords('finance_cit_finalization_v1');
    const saved = storedAll[yearStr] ?? { nonDeductibleItems: [], lossCarryforwards: [], provisionalTaxPaid: 0 };
    const lock = (await loadReturnLocks())[`03_TNDN:${yearStr}`];
    const locked = Boolean(lock?.locked);
    const metadata = { year: yearStr, locked, updatedAt: saved.updatedAt || null };
    let adjustments;
    try {
      adjustments = normalizeCitAdjustments(yearStr, saved);
    } catch (error) {
      if (!allowRepair || !(error instanceof HttpError) || !Array.isArray(saved.lossCarryforwards) ||
        !Array.isArray(saved.nonDeductibleItems)) throw error;
      return { ...metadata, nonDeductibleItems: saved.nonDeductibleItems, lossCarryforwards: saved.lossCarryforwards,
        provisionalTaxPaid: saved.provisionalTaxPaid, totalDecreaseAdjustments: saved.totalDecreaseAdjustments, exemptIncome: saved.exemptIncome,
        adjustmentError: error.message, summary: null, xmlPayload: null };
    }
    const { nonDeductibleItems, provisionalTaxPaid, totalDecreaseAdjustments, exemptIncome } = adjustments;

    const glEntries = await loadCitLedger();
    const { glEntryCount, accountingBreakdown, glPreTaxProfit: accountingProfitBeforeTax } =
      citLedgerTotals(glEntries, fromDate, toDate);
    const { netAccountingRevenue: salesRevenue, financialIncome515: financialRevenue, otherIncome711: otherIncome,
      cogs632: cogs, financialExpenses635: financialExpenses, sellingExpenses641: sellingExpenses,
      adminExpenses642: adminExpenses, otherExpenses811: otherExpenses } = accountingBreakdown;

    const nonDeductibleExpenses = nonDeductibleItems.reduce((sum, item) => sum + item.amount, 0);
    const totalIncreaseAdjustments = nonDeductibleExpenses;
    const taxableIncomeBeforeLoss = accountingProfitBeforeTax + totalIncreaseAdjustments - totalDecreaseAdjustments;
    const incomeAfterExemptions = taxableIncomeBeforeLoss - exemptIncome;

    if (!Number.isSafeInteger(accountingProfitBeforeTax + totalIncreaseAdjustments) || !Number.isSafeInteger(taxableIncomeBeforeLoss) ||
      !Number.isSafeInteger(incomeAfterExemptions)) {
      throw new HttpError(422, 'Thu nhập quyết toán vượt phạm vi tính chính xác theo đồng.');
    }
    const { lossCarryforwards, lossCarryforwardUsed } = allocateCitLosses(yearStr, adjustments.lossCarryforwards, incomeAfterExemptions);

    const prevRevInfo = await resolvePreviousYearRevenue(Number(yearStr), glEntries, activePol);
    const taxableBase = incomeAfterExemptions - lossCarryforwardUsed;
    const citCalc = calculateCitProjection({
      taxYear: Number(yearStr),
      previousYearRevenue: prevRevInfo.amount,
      currentYearRevenue: salesRevenue + financialRevenue + otherIncome,
      previousYearRevenueSource: prevRevInfo.source,
      registrationDate: activePol?.companyTaxProfile?.registrationDate || '',
      profitBeforeTax: taxableBase,
    }, activePol);
    const citRatePercent = Number((Number(citCalc.baseRate || 0) * 100).toFixed(2));
    const citBeforeExemption = Math.max(0, Math.round(Number(citCalc.grossCit || 0)));
    const citExemptAmount = Math.max(0, Math.round(Number(citCalc.exemptedCit || 0)));
    const citPayable = Math.max(0, Math.round(Number(citCalc.payableCit || 0)));
    const remainingTaxDue = citPayable - provisionalTaxPaid;

    const report = {
      ...metadata,
      fromDate,
      toDate,
      glEntryCount,
      appendix03_1A: {
        salesRevenue,
        financialRevenue,
        otherIncome,
        cogs,
        financialExpenses,
        sellingExpenses,
        adminExpenses,
        otherExpenses,
        accountingProfitBeforeTax,
      },
      nonDeductibleItems,
      lossCarryforwards,
      summary: {
        A1_accountingProfitBeforeTax: accountingProfitBeforeTax,
        B1_totalIncreaseAdjustments: totalIncreaseAdjustments,
        B4_nonDeductibleExpenses: nonDeductibleExpenses,
        B8_totalDecreaseAdjustments: totalDecreaseAdjustments,
        B12_taxableIncomeBeforeLoss: taxableIncomeBeforeLoss,
        C1_taxableIncome: taxableIncomeBeforeLoss,
        C2_exemptIncome: exemptIncome,
        C3_lossCarryforwardUsed: lossCarryforwardUsed,
        C4_assessableIncome: taxableBase,
        C6_citRatePercent: citRatePercent,
        C7_citBeforeExemption: citBeforeExemption,
        C8_citExemptAmount: citExemptAmount,
        annualReduction: citCalc.annualReduction,
        C9_citPayable: citPayable,
        E1_provisionalTaxPaid: provisionalTaxPaid,
        G1_remainingTaxDue: remainingTaxDue,
        smeExemptApplied: Boolean(citCalc.smeExempt),
        citTierLabel: citCalc.tierLabel || '',
        citWarning: citCalc.warning,
        citBasis: citCalc.basis,
        previousYearRevenue: citCalc.previousYearRevenue,
        previousYearRevenueSource: citCalc.previousYearRevenueSource,
      },
      xmlPayload: {
        accountingProfitBeforeTax,
        nonDeductibleExpenses,
        totalIncreaseAdjustments,
        totalDecreaseAdjustments,
        exemptIncome,
        lossCarryforwardUsed,
        citRatePercent,
        citBeforeExemption,
        citExemptAmount,
        provisionalTaxPaid,
        salesRevenue,
        financialRevenue,
        financialExpenses,
        cogs,
        sellingExpenses,
        adminExpenses,
        otherIncome,
        otherExpenses,
        lossCarryforwards: lossCarryforwards.filter(row => !row.expired),
      },
    };
    const reportVersion = sha256Hex(JSON.stringify([yearStr, report.xmlPayload, activePol?.companyTaxProfile?.taxCode, activePol?.companyTaxProfile?.companyName]));
    const lockMismatch = locked && lock.reportVersion !== reportVersion;
    if (lockMismatch && !allowRepair) throw new HttpError(409, 'Không xác nhận được số liệu đã chốt. Cần đối chiếu và chốt lại trước khi xuất.');
    return { ...report, reportVersion, lockMismatch };
  }

  if (method === 'GET' && resource === '/tax-hub/cit-finalization') {
    const targetYear = url.searchParams.get('year') ?? todayVietnamIso().slice(0, 4);
    sendJson(response, 200, await computeCitFinalizationData(targetYear, policy, true));
    return true;
  }

  if (method === 'PUT' && resource === '/tax-hub/cit-finalization/adjustments') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const targetYear = citYear(body?.year);
    const data = await updateTaxReturns(async locks => {
      if (locks[`03_TNDN:${targetYear}`]?.locked) throw new HttpError(409, 'Tờ khai đã chốt. Cần mở khóa trước khi điều chỉnh.');
      const storedAll = await loadTaxRecords('finance_cit_finalization_v1');
      const prior = storedAll[targetYear];
      const adjustments = normalizeCitAdjustments(targetYear, {
        ...body, exemptIncome: body.exemptIncome === undefined ? prior?.exemptIncome : body.exemptIncome,
      });
      if (body.updatedAt !== undefined && body.updatedAt !== (prior?.updatedAt || null)) {
        throw new HttpError(409, 'Tờ khai đã thay đổi. Mở lại năm quyết toán để đối chiếu trước khi lưu.');
      }
      const ids = new Set((prior?.nonDeductibleItems || []).map(row => row?.id).filter(Boolean));
      for (const row of adjustments.nonDeductibleItems) {
        if (!ids.delete(row.id)) row.id = randomUUID();
      }
      storedAll[targetYear] = { ...adjustments, updatedAt: nowIso(), updatedBy: actor.name };
      await setSetting('finance_cit_finalization_v1', JSON.stringify(storedAll));
      await recordAuditEvent(actor.id, 'tax_hub.cit_finalization.save', 'finance_cit_finalization', targetYear, {
        nonDeductibleCount: adjustments.nonDeductibleItems.length,
        lossCount: adjustments.lossCarryforwards.length,
        provisionalTaxPaid: adjustments.provisionalTaxPaid,
        exemptIncome: adjustments.exemptIncome,
      });
      return computeCitFinalizationData(targetYear, policy);
    });
    sendJson(response, 200, data);
    return true;
  }

  // VAT 3-Way Reconciliation (Portal / XML <-> 01/GTGT Register <-> GL 1331 / 33311)
  if (method === 'GET' && resource === '/tax-hub/vat-three-way-reconcile') {
    const from = String(url.searchParams.get('from') || '').trim();
    const to = String(url.searchParams.get('to') || '').trim();
    const appCode = String(url.searchParams.get('appCode') || '').trim();
    if (appCode && appCode !== 'all') throw new HttpError(422, 'Chọn tất cả ứng dụng để đối chiếu với Sổ Cái toàn doanh nghiệp.');
    const summary = await computeSummaryReport({ from, to, appCode: '' }, policy, { traceOutputVat: true });
    const outputInvoices = await db.prepare('SELECT * FROM tax_hub_einvoices').all();
    const inputInvoices = await db.prepare('SELECT * FROM finance_input_einvoices').all();
    const glRows = await db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all();
    const glEntries = glRows.map(r => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key }));
    const result = computeThreeWayVatReconciliation({
      from,
      to,
      outputInvoices,
      inputInvoices,
      summaryTotals: summary.totals || {},
      vatSources: summary.vatSources,
      glEntries,
    });
    sendJson(response, 200, result);
    return true;
  }

  // VAT Period-End Netting Preview (No 33311 / Co 1331)
  if (method === 'GET' && resource === '/tax-hub/vat-closing-preview') {
    const from = String(url.searchParams.get('from') || '').trim();
    const to = String(url.searchParams.get('to') || '').trim();
    const period = vatPeriodForDates(from, to);
    const appCode = String(url.searchParams.get('appCode') || '').trim();
    const summary = await computeSummaryReport({ from, to, appCode: appCode && appCode !== 'all' ? appCode : '' }, policy);
    const glRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all();
    const glEntries = glRows.map((r) => safeJsonParse(r.payload_json, {})).filter(Boolean);
    const preview = computeVatClosingNetting({
      period,
      from,
      to,
      priorCarriedVat: summary.totals?.priorPeriodCarriedVat || 0,
      deductibleInputVat: summary.totals?.eligibleDeductibleInputVat ?? summary.totals?.deductibleInputVat ?? 0,
      outputVat: summary.totals?.outputVat || 0,
      glEntries,
    });
    const postingProblem = !period ? 'Chọn đủ một tháng hoặc một quý để ghi sổ kết chuyển GTGT.'
      : appCode && appCode !== 'all' ? 'Chọn tất cả ứng dụng để kết chuyển GTGT toàn doanh nghiệp.' : '';
    sendJson(response, 200, { ...preview, postingProblem });
    return true;
  }

  // Post VAT Period-End Netting Journal Entry into General Ledger
  if (method === 'POST' && resource === '/tax-hub/vat-closing-post') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const from = String(body.from || '').trim();
    const to = String(body.to || '').trim();
    const period = vatPeriodForDates(from, to);
    if (!period || (body.period && body.period !== period)) throw new HttpError(422, 'Chọn đủ một tháng hoặc một quý và đúng kỳ kết chuyển GTGT.');
    if (body.appCode && body.appCode !== 'all') throw new HttpError(422, 'Cần kết chuyển GTGT toàn doanh nghiệp.');
    const entryDate = String(body.entryDate || to);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate) || entryDate < from || entryDate > to || !Number.isFinite(Date.parse(entryDate))
      || new Date(entryDate).toISOString().slice(0, 10) !== entryDate) throw new HttpError(422, 'Ngày hạch toán không thuộc kỳ kết chuyển.');
    const profile = await requireAccountingProfile();
    const result = await db.transaction(async () => {
      if (db.pool) await db.query("SELECT pg_advisory_xact_lock(hashtext('finance_general_ledger'))");
      await requireOpenLedgerPeriod(entryDate, profile, actor);
      const summary = await computeSummaryReport({ from, to }, policy);
      const glRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all();
      const preview = computeVatClosingNetting({
        period, from, to,
        priorCarriedVat: summary.totals.priorPeriodCarriedVat,
        deductibleInputVat: summary.totals.eligibleDeductibleInputVat ?? summary.totals.deductibleInputVat,
        outputVat: summary.totals.outputVat,
        glEntries: glRows.map(r => safeJsonParse(r.payload_json, {})),
      });
      if (preview.alreadyPosted) throw new HttpError(409, `Kỳ này đã kết chuyển GTGT bằng chứng từ ${preview.existingVoucher.voucherCode}. Không ghi đè bút toán đã ghi sổ.`);
      if (!preview.proposedEntry) throw new HttpError(422, 'Không phát sinh số thuế GTGT cần kết chuyển.');
      const ts = nowIso();
      const recordKey = `vat_netting:${period}`;
      const entry = {
        key: recordKey,
        voucherCode: preview.proposedEntry.voucherCode,
        entryDate,
        description: String(body.description || preview.proposedEntry.description).trim(),
        business: 'Kết chuyển khấu trừ thuế GTGT cuối kỳ',
        debitAccount: '33311',
        creditAccount: '1331',
        amount: preview.proposedEntry.amount,
        author: actor.name,
        authorId: actor.id,
        status: 'Đã ghi sổ cái',
        sourceModule: 'vat_netting_close',
        sourceReference: recordKey,
        createdAt: ts,
      };

      const existingRow = await db.prepare("SELECT id FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key = ?").get(recordKey);
      if (existingRow) throw new HttpError(409, 'Mã kết chuyển đã tồn tại. Kiểm tra lịch sử chứng từ trước khi xử lý.');
      await db.prepare("INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)")
        .run(randomUUID(), recordKey, actor.id, JSON.stringify(entry), ts, ts);
      await recordAuditEvent(actor.id, 'tax_hub.vat_closing.post', 'finance_general_ledger', recordKey, {
        period,
        entryDate,
        amount: entry.amount,
        voucherCode: entry.voucherCode,
      });
      return { ok: true, entry, indicators: preview.indicators };
    });
    sendJson(response, 200, result);
    return true;
  }

  // Tax Return Locks (Chot to khai truoc khi xuat XML HTKK)

  if (method === 'GET' && resource === '/tax-hub/return-locks') {
    const locks = await loadReturnLocks();
    sendJson(response, 200, { locks: Object.values(locks) });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/return-locks/lock') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const formCode = String(body.formCode || '').toUpperCase().trim();
    const { period, from, to } = returnPeriod(formCode, body, { lock: true });
    if (body.appCode && body.appCode !== 'all') throw new HttpError(422, 'Chọn tất cả ứng dụng trước khi chốt tờ khai.');
    const lockKey = `${formCode}:${period}`;
    const lock = await updateTaxReturns(async locks => {
      if (Object.values(locks).some(item => item.locked && item.formCode === formCode &&
        (item.period === period || (item.from && item.to && item.from <= to && item.to >= from)))) {
        throw new HttpError(409, 'Đã có tờ khai cùng mẫu chốt trong khoảng này. Kiểm tra trước khi chốt lại.');
      }
      const report = formCode === '03_TNDN' ? await computeCitFinalizationData(period, policy) : null;
      const payload = report ? null : await buildHtkkXmlPayload({ formCode, period, from, to });
      // Keep personal details and underlying source rows out of the lock list.
      const snapshot = report?.summary ?? Object.fromEntries(Object.entries(payload).filter(([, value]) => typeof value === 'number'));
      const ts = nowIso();
      locks[lockKey] = {
        key: lockKey,
        formCode,
        period,
        from: report?.fromDate || from,
        to: report?.toDate || to,
        locked: true,
        lockedAt: ts,
        lockedBy: actor.name,
        note: String(body.note || '').trim(),
        snapshot,
        reportVersion: report?.reportVersion ?? returnVersion(formCode, payload),
      };
      await setSetting('finance_tax_return_locks_v1', JSON.stringify(locks));
      await recordAuditEvent(actor.id, 'tax_hub.return_lock.lock', 'finance_tax_return_locks', lockKey, { formCode, period, from, to });
      return locks[lockKey];
    });
    sendJson(response, 200, { ok: true, lock });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/return-locks/unlock') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const formCode = String(body.formCode || '').toUpperCase().trim();
    const period = String(body.period || '').trim();
    const reason = String(body.reason || '').trim();
    if (!period || !reason) {
      sendJson(response, 422, { message: 'Vui lòng nhập đầy đủ kỳ kê khai và lý do mở khóa tờ khai.' });
      return true;
    }
    const lockKey = `${formCode}:${period}`;
    const lock = await updateTaxReturns(async locks => {
      if (!locks[lockKey]?.locked) throw new HttpError(409, 'Tờ khai chưa chốt hoặc đã mở khóa.');
      const ts = nowIso();
      locks[lockKey] = {
        ...locks[lockKey],
        locked: false,
        unlockedAt: ts,
        unlockedBy: actor.name,
        unlockReason: reason,
      };
      await setSetting('finance_tax_return_locks_v1', JSON.stringify(locks));
      await recordAuditEvent(actor.id, 'tax_hub.return_lock.unlock', 'finance_tax_return_locks', lockKey, { formCode, period, reason });
      return locks[lockKey];
    });
    sendJson(response, 200, { ok: true, lock });
    return true;
  }

  // Pre-export HTKK Validation Checklist (returns structured problems with direct fix routes)
  if (method === 'GET' && resource === '/tax-hub/htkk-validate') {
    const formCode = String(url.searchParams.get('form') || '01_GTGT').toUpperCase();
    const { period, from, to } = returnPeriod(formCode, Object.fromEntries(url.searchParams));
    const appCode = String(url.searchParams.get('appCode') || '').trim();
    const xmlPayload = await buildHtkkXmlPayload({ formCode, from, to, period, appCode });
    const xml = buildHtkkXml(formCode, xmlPayload, policy);
    const validation = validateHtkkXml(formCode, xml);
    const locks = await loadReturnLocks();
    const lockRecord = locks[`${formCode}:${period}`] || null;
    checkReturnVersion(formCode, xmlPayload, lockRecord);
    const report = validateTaxReturnBeforeExport({
      formCode,
      period,
      from,
      to,
      policy,
      validation,
      lockRecord,
    });
    sendJson(response, 200, report);
    return true;
  }

  return false;
}
