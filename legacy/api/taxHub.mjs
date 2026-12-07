// Trung tam Thue, Doi soat Ngan hang (SePay, Pay2S), Hoa don dien tu va Chuan API Mo Kiyo Tax Hub v1.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import db from './db.mjs';
import { encryptField, decryptField } from './crypto.mjs';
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
  classifyBankTransaction,
  buildHtkkXml,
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

export async function loadTaxHubPolicyOnBoot() {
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
  const base = raw ? mergeTaxPolicy(safeJsonParse(raw, null)) : getActiveTaxPolicy();
  const companyRaw = await getSetting('company_profile');
  const company = safeJsonParse(companyRaw, null);
  if (company && typeof company === 'object') {
    if (company.companyName || company.fullName) {
      base.companyTaxProfile.companyName = String(company.companyName || company.fullName);
    }
    if (company.taxCode) base.companyTaxProfile.taxCode = String(company.taxCode);
    if (company.registrationDate) {
      base.companyTaxProfile.registrationDate = String(company.registrationDate).slice(0, 10);
      if (!base.cit.smeExemption.firstRegistrationDate) {
        base.cit.smeExemption.firstRegistrationDate = base.companyTaxProfile.registrationDate;
      }
    }
    if (company.accountingRegime === 'TT99' || company.accountingRegime === 'TT133') {
      base.companyTaxProfile.accountingRegime = company.accountingRegime;
    }
    if (company.vatMethod === 'deduction') base.companyTaxProfile.vatMethod = 'deduction';
    else if (company.vatMethod === 'direct_revenue' || company.vatMethod === 'direct_added_value') {
      base.companyTaxProfile.vatMethod = 'direct';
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
  const validated = validateTaxPolicy(nextInput);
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

async function getSePayConfigInternal() {
  const stored = safeJsonParse(await getSetting(SETTING_SEPAY), {});
  return {
    enabled: Boolean(stored.enabled),
    bankBaseUrl: stored.bankBaseUrl || 'https://userapi.sepay.vn/v2',
    bankAccountId: stored.bankAccountId || '',
    bankAccountNumber: stored.bankAccountNumber || '',
    bankApiToken: decryptField(stored.bankApiTokenEnc || '', 'finance') || '',
    webhookAuthMode: stored.webhookAuthMode || 'auto',
    webhookSecret: decryptField(stored.webhookSecretEnc || '', 'finance') || '',
    einvoiceEnabled: Boolean(stored.einvoiceEnabled),
    einvoiceEnvironment: stored.einvoiceEnvironment === 'production' ? 'production' : 'sandbox',
    einvoiceBaseUrl: stored.einvoiceBaseUrl || '',
    einvoiceClientId: stored.einvoiceClientId || '',
    einvoiceClientSecret: decryptField(stored.einvoiceClientSecretEnc || '', 'finance') || '',
    einvoiceProviderAccountId: stored.einvoiceProviderAccountId || '',
    einvoiceTemplateCode: stored.einvoiceTemplateCode || '1',
    einvoiceSeries: stored.einvoiceSeries || 'C26M',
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
    bankApiTokenConfigured: Boolean(cfg.bankApiToken),
    bankApiTokenPreview: maskSecret(cfg.bankApiToken),
    webhookAuthMode: cfg.webhookAuthMode,
    webhookSecretConfigured: Boolean(cfg.webhookSecret),
    webhookSecretPreview: maskSecret(cfg.webhookSecret),
    einvoiceEnabled: cfg.einvoiceEnabled,
    einvoiceEnvironment: cfg.einvoiceEnvironment,
    einvoiceBaseUrl: cfg.einvoiceBaseUrl,
    einvoiceClientId: cfg.einvoiceClientId,
    einvoiceClientSecretConfigured: Boolean(cfg.einvoiceClientSecret),
    einvoiceClientSecretPreview: maskSecret(cfg.einvoiceClientSecret),
    einvoiceProviderAccountId: cfg.einvoiceProviderAccountId,
    einvoiceTemplateCode: cfg.einvoiceTemplateCode,
    einvoiceSeries: cfg.einvoiceSeries,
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
    bankApiTokenEnc: patch.bankApiToken !== undefined
      ? (String(patch.bankApiToken).trim() ? encryptField(String(patch.bankApiToken).trim(), 'finance') : '')
      : (current.bankApiToken ? encryptField(current.bankApiToken, 'finance') : ''),
    webhookAuthMode: ['auto', 'hmac', 'apikey'].includes(String(patch.webhookAuthMode || current.webhookAuthMode))
      ? String(patch.webhookAuthMode || current.webhookAuthMode)
      : 'auto',
    webhookSecretEnc: patch.webhookSecret !== undefined
      ? (String(patch.webhookSecret).trim() ? encryptField(String(patch.webhookSecret).trim(), 'finance') : '')
      : (current.webhookSecret ? encryptField(current.webhookSecret, 'finance') : ''),
    einvoiceEnabled: patch.einvoiceEnabled !== undefined ? Boolean(patch.einvoiceEnabled) : current.einvoiceEnabled,
    einvoiceEnvironment: patch.einvoiceEnvironment === 'production' ? 'production' : (patch.einvoiceEnvironment === 'sandbox' ? 'sandbox' : current.einvoiceEnvironment),
    einvoiceBaseUrl: patch.einvoiceBaseUrl !== undefined ? String(patch.einvoiceBaseUrl || '').trim() : current.einvoiceBaseUrl,
    einvoiceClientId: patch.einvoiceClientId !== undefined ? String(patch.einvoiceClientId || '').trim() : current.einvoiceClientId,
    einvoiceClientSecretEnc: patch.einvoiceClientSecret !== undefined
      ? (String(patch.einvoiceClientSecret).trim() ? encryptField(String(patch.einvoiceClientSecret).trim(), 'finance') : '')
      : (current.einvoiceClientSecret ? encryptField(current.einvoiceClientSecret, 'finance') : ''),
    einvoiceProviderAccountId: patch.einvoiceProviderAccountId !== undefined ? String(patch.einvoiceProviderAccountId || '').trim() : current.einvoiceProviderAccountId,
    einvoiceTemplateCode: patch.einvoiceTemplateCode !== undefined ? String(patch.einvoiceTemplateCode || '1').trim() : current.einvoiceTemplateCode,
    einvoiceSeries: patch.einvoiceSeries !== undefined ? String(patch.einvoiceSeries || 'C26M').trim() : current.einvoiceSeries,
    lastBankSyncAt: patch.lastBankSyncAt !== undefined ? String(patch.lastBankSyncAt || '') : current.lastBankSyncAt,
    lastWebhookAt: patch.lastWebhookAt !== undefined ? String(patch.lastWebhookAt || '') : current.lastWebhookAt,
  };
  await setSetting(SETTING_SEPAY, JSON.stringify(next));
  return await getSePayConfigInternal();
}

async function getPay2SConfigInternal() {
  const stored = safeJsonParse(await getSetting(SETTING_PAY2S), {});
  return {
    enabled: Boolean(stored.enabled),
    baseUrl: stored.baseUrl || 'https://api.pay2s.vn',
    bankAccounts: stored.bankAccounts || '',
    secretKey: decryptField(stored.secretKeyEnc || '', 'finance') || '',
    tokenIsBase64: Boolean(stored.tokenIsBase64),
    webhookAuthMode: stored.webhookAuthMode || 'auto',
    webhookSecret: decryptField(stored.webhookSecretEnc || '', 'finance') || '',
    lastBankSyncAt: stored.lastBankSyncAt || '',
    lastWebhookAt: stored.lastWebhookAt || '',
  };
}

function sanitizePay2SConfig(cfg) {
  return {
    enabled: cfg.enabled,
    baseUrl: cfg.baseUrl,
    bankAccounts: cfg.bankAccounts,
    secretKeyConfigured: Boolean(cfg.secretKey),
    secretKeyPreview: maskSecret(cfg.secretKey),
    tokenIsBase64: cfg.tokenIsBase64,
    webhookAuthMode: cfg.webhookAuthMode,
    webhookSecretConfigured: Boolean(cfg.webhookSecret),
    webhookSecretPreview: maskSecret(cfg.webhookSecret),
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
    secretKeyEnc: patch.secretKey !== undefined
      ? (String(patch.secretKey).trim() ? encryptField(String(patch.secretKey).trim(), 'finance') : '')
      : (current.secretKey ? encryptField(current.secretKey, 'finance') : ''),
    tokenIsBase64: patch.tokenIsBase64 !== undefined ? Boolean(patch.tokenIsBase64) : current.tokenIsBase64,
    webhookAuthMode: ['auto', 'hmac', 'bearer'].includes(String(patch.webhookAuthMode || current.webhookAuthMode))
      ? String(patch.webhookAuthMode || current.webhookAuthMode)
      : 'auto',
    webhookSecretEnc: patch.webhookSecret !== undefined
      ? (String(patch.webhookSecret).trim() ? encryptField(String(patch.webhookSecret).trim(), 'finance') : '')
      : (current.webhookSecret ? encryptField(current.webhookSecret, 'finance') : ''),
    lastBankSyncAt: patch.lastBankSyncAt !== undefined ? String(patch.lastBankSyncAt || '') : current.lastBankSyncAt,
    lastWebhookAt: patch.lastWebhookAt !== undefined ? String(patch.lastWebhookAt || '') : current.lastWebhookAt,
  };
  await setSetting(SETTING_PAY2S, JSON.stringify(next));
  return await getPay2SConfigInternal();
}

function serializeAppRow(row) {
  return {
    id: row.id,
    appCode: row.app_code,
    name: row.name,
    apiKeyPrefix: row.api_key_prefix,
    scopes: safeJsonParse(row.scopes_json, []),
    webhookUrl: row.webhook_url || '',
    webhookSecretConfigured: Boolean(row.webhook_secret_enc),
    defaultServiceCode: row.default_service_code || 'HOSTING_SERVER',
    isActive: Number(row.is_active) === 1,
    lastUsedAt: row.last_used_at || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeEventRow(row) {
  const nature = row.business_nature || inferBusinessNature(row);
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
    marketplaceCategory: row.marketplace_category || '',
    marketplaceVatWithheld: Number(row.marketplace_vat_withheld || 0),
    marketplacePitWithheld: Number(row.marketplace_pit_withheld || 0),
    sellerNetAmount: Number(row.seller_net_amount || 0),
    buyer: safeJsonParse(row.buyer_json, {}),
    seller: safeJsonParse(row.seller_json, {}),
    metadata: safeJsonParse(row.metadata_json, {}),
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
    eventId: row.event_id || '',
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
    parentEinvoiceId: row.parent_einvoice_id || '',
    adjustmentType: row.adjustment_type || '',
    lastError: row.last_error || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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

async function tryMatchSingleBankTx(bankRow) {
  if (!bankRow || bankRow.transfer_type !== 'in' || bankRow.matched_event_id) return null;
  let event = null;
  if (bankRow.payment_code) {
    event = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND business_nature NOT IN ('intermediary_settlement', 'internal_test') AND UPPER(payment_code) = ? ORDER BY occurred_at DESC LIMIT 1"
    ).get(String(bankRow.payment_code).toUpperCase());
  }
  if (!event && bankRow.provider_tx_id) {
    event = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND business_nature NOT IN ('intermediary_settlement', 'internal_test') AND gateway_tx_id = ? LIMIT 1"
    ).get(String(bankRow.provider_tx_id));
  }
  if (!event && bankRow.reference_code) {
    event = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND business_nature NOT IN ('intermediary_settlement', 'internal_test') AND gateway_tx_id = ? LIMIT 1"
    ).get(String(bankRow.reference_code));
  }
  if (!event) {
    const txDate = String(bankRow.transaction_date || '').slice(0, 10);
    event = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND business_nature NOT IN ('intermediary_settlement', 'internal_test') AND gross_amount = ? AND payment_channel IN ('sepay', 'pay2s', 'bank_manual', 'admin_manual') AND SUBSTR(occurred_at, 1, 10) = ? ORDER BY occurred_at ASC LIMIT 1"
    ).get(Number(bankRow.amount), txDate);
  }
  if (!event) return null;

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
  let matched = 0;
  const ts = nowIso();

  for (const item of normalizedRows) {
    const existing = await db.prepare('SELECT id FROM tax_hub_bank_transactions WHERE provider = ? AND provider_tx_id = ?')
      .get(item.provider, item.providerTxId);
    if (existing) {
      duplicates += 1;
      continue;
    }
    const classification = classifyBankTransaction({
      content: item.content,
      transferType: item.transferType,
      amount: item.amount,
      transactionDate: item.transactionDate,
    }, policy);
    const paymentCode = item.paymentCode || classification.matchedCode || '';
    const id = randomUUID();
    const initialStatus = item.transferType === 'out'
      ? 'expense'
      : classification.isIntermediarySettlement
        ? 'intermediary_settlement'
        : 'unmatched';
    await db.prepare(`INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type,
      amount, reference_code, payment_code, content, probable_app, matched_event_id,
      reconcile_status, flags_json, raw_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`)
      .run(
        id, item.provider, item.providerTxId, item.bankBrand, item.accountNumber, item.transactionDate, item.transferType,
        item.amount, item.referenceCode, paymentCode, item.content, classification.probableApp,
        initialStatus, JSON.stringify(classification.flags), JSON.stringify(item.raw || {}), ts, ts
      );
    imported += 1;
    if (initialStatus === 'unmatched') {
      const inserted = await db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(id);
      const match = await tryMatchSingleBankTx(inserted);
      if (match) matched += 1;
    }
  }
  return { imported, duplicates, matched };
}

async function runReconciliation() {
  const unmatchedBank = await db.prepare(
    "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'unmatched' ORDER BY transaction_date ASC"
  ).all();
  let matchedCount = 0;
  for (const row of unmatchedBank) {
    const res = await tryMatchSingleBankTx(row);
    if (res) matchedCount += 1;
  }
  const remBank = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'unmatched'").get();
  const remEvents = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_events WHERE bank_tx_id IS NULL AND reconcile_status = 'unmatched'").get();
  return {
    matchedCount,
    remainingUnmatchedBank: Number(remBank?.c || 0),
    remainingUnmatchedEvents: Number(remEvents?.c || 0),
  };
}

function buildDefaultInvoiceItemsFromEvent(eventRow, policy) {
  const service = policy.serviceCatalog.find((s) => s.code === eventRow.service_code);
  const name = service?.name || eventRow.service_code || 'Dịch vụ số';
  const unit = service?.unit || 'Lần';
  const subtotal = Number(eventRow.subtotal_amount || 0);
  const vatAmount = Number(eventRow.vat_amount || 0);
  const total = subtotal + vatAmount;
  return [{
    name,
    unit,
    quantity: 1,
    unit_price: subtotal,
    amount: subtotal,
    tax_rate: Number(eventRow.vat_rate || 0),
    tax_amount: vatAmount,
    total_amount: total,
  }];
}

async function createOrUpdateEInvoiceForEvent(eventRow, buyerOverride, policy, sepayCfg) {
  const existing = eventRow.einvoice_id
    ? await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(eventRow.einvoice_id)
    : await db.prepare('SELECT * FROM tax_hub_einvoices WHERE event_id = ?').get(eventRow.id);

  const eventBuyer = safeJsonParse(eventRow.buyer_json, {});
  const buyer = {
    name: buyerOverride?.name || eventBuyer.name || policy.eInvoicePolicy.defaultBuyerName || 'Khách lẻ không lấy hóa đơn',
    taxCode: buyerOverride?.taxCode || eventBuyer.taxCode || '',
    address: buyerOverride?.address || eventBuyer.address || '',
    email: buyerOverride?.email || eventBuyer.email || '',
    phone: buyerOverride?.phone || eventBuyer.phone || '',
    type: buyerOverride?.type || eventBuyer.type || (buyerOverride?.taxCode || eventBuyer.taxCode ? 'organization' : 'individual'),
  };

  const items = buildDefaultInvoiceItemsFromEvent(eventRow, policy);
  const subtotal = Number(eventRow.subtotal_amount || 0);
  const vatRate = Number(eventRow.vat_rate || 0);
  const vatAmount = Number(eventRow.vat_amount || 0);
  const invoiceTotal = subtotal + vatAmount;

  const ts = nowIso();
  if (existing) {
    if (['draft', 'queued', 'failed', 'voided_draft'].includes(existing.status)) {
      const nextStatus = existing.status === 'voided_draft' && invoiceTotal > 0 ? 'draft' : existing.status;
      await db.prepare(`UPDATE tax_hub_einvoices
        SET buyer_json = ?, items_json = ?, subtotal_amount = ?, vat_rate = ?, vat_amount = ?, total_amount = ?, status = ?, updated_at = ?
        WHERE id = ?`)
        .run(JSON.stringify(buyer), JSON.stringify(items), subtotal, vatRate, vatAmount, invoiceTotal, nextStatus, ts, existing.id);
    }
    return await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(existing.id);
  }

  const id = randomUUID();
  const safeApp = String(eventRow.app_code || 'ERP').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  const safeExt = String(eventRow.external_id || id.slice(0, 8)).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 28);
  const referenceCode = `KIYO-${safeApp}-${safeExt}`;
  const issuedDate = String(eventRow.occurred_at || ts).replace('T', ' ').slice(0, 19);

  await db.prepare(`INSERT INTO tax_hub_einvoices (
    id, event_id, app_code, external_id, reference_code, provider, environment, provider_account_id,
    template_code, invoice_series, invoice_number, cqt_code, issued_date, currency,
    subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
    tracking_code, pdf_url, xml_url, parent_einvoice_id, adjustment_type, last_error,
    provider_response_json, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, 'sepay', ?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, 'draft', '', '', '', NULL, '', '', '{}', ?, ?)`)
    .run(
      id, eventRow.id, eventRow.app_code, eventRow.external_id, referenceCode,
      sepayCfg.einvoiceEnvironment || 'sandbox',
      sepayCfg.einvoiceProviderAccountId || '',
      sepayCfg.einvoiceTemplateCode || policy.eInvoicePolicy.defaultTemplateCode || '1',
      sepayCfg.einvoiceSeries || policy.eInvoicePolicy.defaultSeries || 'C26M',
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

async function notifyOwningApp(appCode, eventName, payload) {
  if (!appCode) return;
  const app = await db.prepare('SELECT * FROM tax_hub_apps WHERE LOWER(app_code) = LOWER(?) AND is_active = 1').get(appCode);
  if (!app || !app.webhook_url) return;
  const secret = decryptField(app.webhook_secret_enc || '', 'finance') || '';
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
  const serviceCode = String(payload.serviceCode || defaultService).trim().toUpperCase();
  const paymentChannel = String(payload.paymentChannel || 'sepay').trim().toLowerCase();
  const grossAmount = Math.round(Number(payload.grossAmount ?? payload.amount ?? 0));
  if (!Number.isFinite(grossAmount) || grossAmount < 0) {
    const err = new Error('grossAmount phải là số tiền không âm.');
    err.status = 422;
    throw err;
  }

  const customerCreditAmount = payload.customerCreditAmount !== undefined
    ? Math.max(0, Math.round(Number(payload.customerCreditAmount) || 0))
    : (payload.metadata?.credited_amount !== undefined ? Math.max(0, Math.round(Number(payload.metadata.credited_amount) || 0)) : undefined);

  // Danh gia nghia vu thue, doanh thu, hoa don va but toan hoan toan theo BAN CHAT NGHIEP VU (khong phu thuoc kenh thanh toan).
  const treatment = evaluateAccountingTreatment({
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
    isEscrowRefund: payload.isEscrowRefund,
    marketplace: payload.marketplace || (eventType === 'marketplace.order_settled' ? {
      enabled: true,
      grossOrderAmount: grossAmount,
      categoryCode: payload.seller?.categoryCode || '',
      sellerType: payload.seller?.type || 'individual',
    } : null),
    seller: payload.seller || null,
  }, policy);

  const paymentCode = String(payload.paymentCode || '').trim().toUpperCase();
  const gatewayTxId = String(payload.gatewayTxId || '').trim();
  const mp = treatment.marketplaceWithholding;
  const isBankChannel = treatment.channelType === 'bank';
  const initialReconcile = treatment.businessNature === 'intermediary_settlement'
    ? 'intermediary_settlement'
    : (isBankChannel ? 'unmatched' : (treatment.channelType === 'intermediary' ? 'intermediary_receivable' : 'internal'));
  const id = randomUUID();
  const ts = nowIso();

  await db.prepare(`INSERT INTO tax_hub_events (
    id, app_code, external_id, idempotency_key, event_type, occurred_at, service_code, payment_channel,
    payment_code, gateway_tx_id, currency, gross_amount, subtotal_amount, vat_rate, vat_amount,
    gateway_fee, net_proceeds, marketplace_category, marketplace_vat_withheld, marketplace_pit_withheld,
    seller_net_amount, buyer_json, seller_json, metadata_json, bank_tx_id, einvoice_id,
    reconcile_status, policy_version,
    business_nature, customer_credit_amount, escrow_liability_amount, refund_amount, platform_fee_amount,
    fee_invoice_status, fee_invoice_ref, invoice_timing, journal_lines_json, ledger_sync_status, ledger_entry_key, tax_excluded_reason,
    created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 'pending', '', ?, ?, ?)`)
    .run(
      id, appCode, externalId, idempotencyKey, eventType, occurredAt, treatment.serviceCode, paymentChannel,
      paymentCode, gatewayTxId, String(payload.currency || 'VND'),
      treatment.grossAmount, treatment.subtotalAmount, treatment.vatRate, treatment.vatAmount,
      treatment.intermediaryFee, treatment.netReceivable,
      mp?.applicable ? mp.categoryCode : '',
      Number(mp?.vatAmount || 0), Number(mp?.pitAmount || 0), treatment.sellerNetAmount,
      JSON.stringify(payload.buyer || {}), JSON.stringify(payload.seller || {}), JSON.stringify(payload.metadata || {}),
      initialReconcile, policy.version,
      treatment.businessNature, treatment.customerCreditAmount, treatment.escrowLiabilityAmount,
      treatment.refundAmount, treatment.platformFeeAmount,
      treatment.feeInvoiceStatus, treatment.invoiceTiming, JSON.stringify(treatment.journalLines), treatment.taxExcludedReason,
      ts, ts
    );

  // Instant match against already-synced bank transactions (khong khop giao dich tat toan trung gian voi don khach hang)
  if (isBankChannel && treatment.businessNature !== 'intermediary_settlement' && treatment.businessNature !== 'internal_test') {
    let bankRow = null;
    if (paymentCode) {
      bankRow = await db.prepare(
        "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'unmatched' AND UPPER(payment_code) = ? ORDER BY transaction_date DESC LIMIT 1"
      ).get(paymentCode);
    }
    if (!bankRow && gatewayTxId) {
      bankRow = await db.prepare(
        "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'unmatched' AND (provider_tx_id = ? OR reference_code = ?) LIMIT 1"
      ).get(gatewayTxId, gatewayTxId);
    }
    if (bankRow) {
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
      description: 'Chuẩn API mở kết nối hệ sinh thái KIYOVN (kiyomc.com, shop.kiyo.vn, app thứ 3) với Trung tâm Thuế, SePay, Pay2S và Hóa đơn điện tử trên gp.kiyovn.fun.',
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
      '/tax-hub/reports/summary': { get: { summary: 'Báo cáo tổng hợp doanh thu, phí trung gian, thu hộ, GTGT, TNDN, NĐ 117 và đối soát', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reports/vat': { get: { summary: 'Bảng kê thuế GTGT đầu ra, đầu vào khấu trừ và cảnh báo', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reports/marketplace-withholding': { get: { summary: 'Bảng kê khấu trừ thuế sàn TMĐT theo NĐ 117/2025', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/intermediary/receivables': { get: { summary: 'Sổ công nợ phải thu trung gian thanh toán (TK 1388) và theo dõi hóa đơn phí đầu vào', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/intermediary/import-csv': { post: { summary: 'Nhập CSV đối soát trung gian thanh toán (hỗ trợ dryRun xem trước trước khi áp dụng)', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/intermediary/record-fee-invoice': { post: { summary: 'Ghi nhận hóa đơn GTGT đầu vào phí dịch vụ trung gian vào chứng từ mua hàng', responses: { '201': { description: 'Created' } } } },
      '/tax-hub/events/{id}/nature': { patch: { summary: 'Phân loại lại bản chất nghiệp vụ an toàn (có dryRun, audit log, không xóa chứng từ)', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/ledger/sync': { post: { summary: 'Đồng bộ bút toán Nợ-Có cân bằng từ Trung tâm thuế vào Sổ Cái ERP (hỗ trợ dryRun)', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/migration/reclassify-legacy': { post: { summary: 'Rà soát và chuẩn hóa an toàn toàn bộ giao dịch, hóa đơn nháp đã đồng bộ (dryRun / apply)', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reconciliation': { get: { summary: 'Đối soát 3 chiều Ngân hàng - Sự kiện - Hóa đơn điện tử', responses: { '200': { description: 'OK' } } } },
      '/integrations/sepay/webhook': { post: { summary: 'Webhook nhận giao dịch ngân hàng từ SePay (HMAC-SHA256 / Apikey)', security: [], responses: { '200': { description: 'OK' } } } },
      '/integrations/pay2s/webhook': { post: { summary: 'Webhook nhận giao dịch ngân hàng từ Pay2S (Bearer / HMAC-SHA256)', security: [], responses: { '200': { description: 'OK' } } } },
    },
  };
}

export async function computeSummaryReport({ from = '', to = '', appCode = '' }, policy) {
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

  for (const ev of events) {
    const nature = ev.business_nature || inferBusinessNature(ev);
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

    if (nature === 'service_consumption') {
      // Ket chuyen doanh thu thuc hien (3387 -> 5113). Khong cong trung doanh thu tinh GTGT neu da khai khi thu tien.
      realizedRevenue += sub;
      if (vat > 0) {
        taxableRevenue += sub;
        outputVat += vat;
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
      outputVat += vat;
      marketplaceVatWithheld += mpVat;
      marketplacePitWithheld += mpPit;
    } else {
      grossRevenue += sign * gross;
      taxableRevenue += sign * sub;
      if (nature === 'service_prepayment' || nature === 'admin_real_payment') {
        deferredRevenue += sign * sub;
      } else if (nature === 'service_sale') {
        realizedRevenue += sign * sub;
      }
      outputVat += sign * vat;
      netReceivableTotal += sign * netRec;
      customerCreditTotal += sign * custCredit;
    }

    if (fee > 0) {
      gatewayFees += sign * fee;
      if (ev.fee_invoice_status === 'invoice_recorded') deductibleGatewayFees += sign * fee;
      else missingInvoiceGatewayFees += sign * fee;
    }

    const appEntry = byApp.get(ev.app_code) || { appCode: ev.app_code, count: 0, grossAmount: 0, subtotalAmount: 0, vatAmount: 0, gatewayFee: 0, passthroughAmount: 0, marketplaceTax: 0 };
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

  let bankInTotal = 0;
  let bankOutTotal = 0;
  let bankInCount = 0;
  let bankOutCount = 0;
  let bankMatchedCount = 0;
  let bankUnmatchedCount = 0;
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
      } else {
        bankUnmatchedCount += 1;
      }
    } else {
      bankOutTotal += amt;
      bankOutCount += 1;
      if (flags.includes('FCT_REQUIRED')) fctAlertCount += 1;
      if (flags.includes('NON_CASH_PROOF_REQUIRED')) nonCashAlertCount += 1;
    }
  }

  // Doc hoa don dau vao thuc te tu finance_documents (document_type = 'purchase') de khau tru GTGT & tinh chi phi hop le TNDN.
  const purchaseWhere = ["document_type = 'purchase'", "status <> 'Đã hủy'"];
  const purchaseParams = [];
  if (from) { purchaseWhere.push('SUBSTR(document_date, 1, 10) >= ?'); purchaseParams.push(from); }
  if (to) { purchaseWhere.push('SUBSTR(document_date, 1, 10) <= ?'); purchaseParams.push(to); }
  const purchaseDocs = await db.prepare(`SELECT amount, vat_amount, subtype FROM finance_documents WHERE ${purchaseWhere.join(' AND ')}`).all(...purchaseParams);
  let deductibleInputVat = 0;
  let deductiblePurchaseBase = 0;
  let recordedFeeInvoiceBase = 0;
  for (const doc of purchaseDocs) {
    const amt = Number(doc.amount || 0);
    const v = Number(doc.vat_amount || 0);
    const base = Math.max(0, amt - v);
    deductibleInputVat += v;
    deductiblePurchaseBase += base;
    if (String(doc.subtype || '').toLowerCase().includes('phí trung gian')) {
      recordedFeeInvoiceBase += base;
    }
  }

  const invoiceCounts = { total: einvoices.length, draft: 0, processing: 0, issued: 0, adjusted: 0, failed: 0, voidedDraft: 0 };
  for (const inv of einvoices) {
    if (inv.status === 'issued') invoiceCounts.issued += 1;
    else if (inv.status === 'adjusted' || inv.status === 'replaced') invoiceCounts.adjusted += 1;
    else if (inv.status === 'failed') invoiceCounts.failed += 1;
    else if (inv.status === 'voided_draft') invoiceCounts.voidedDraft += 1;
    else if (inv.status === 'processing' || inv.status === 'queued') invoiceCounts.processing += 1;
    else invoiceCounts.draft += 1;
  }

  const syncedLedgerRow = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_events WHERE ledger_sync_status = 'synced'").get();
  const pendingLedgerRow = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_events WHERE ledger_sync_status <> 'synced' AND journal_lines_json <> '[]'").get();

  // Chi phi duoc tru TNDN chi tinh hoa don dau vao hop le (khong tu tinh phi trung gian chua co hoa don!).
  const deductibleExpenses = deductiblePurchaseBase;
  const estimatedProfit = taxableRevenue - deductibleExpenses;
  const payableVat = Math.max(0, outputVat - deductibleInputVat);
  const carriedVat = Math.max(0, deductibleInputVat - outputVat);
  const taxYear = Number((to || from || todayVietnamIso()).slice(0, 4));
  const citProjection = calculateCitProjection({
    taxYear,
    previousYearRevenue: 0,
    profitBeforeTax: estimatedProfit,
  }, policy);

  return {
    period: { from: from || null, to: to || null },
    policyVersion: policy.version,
    totals: {
      eventCount: events.length,
      grossRevenue,
      taxableRevenue,
      deferredRevenue,
      realizedRevenue,
      outputVat,
      deductibleInputVat,
      payableVat,
      carriedVat,
      deductiblePurchaseBase,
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
      intermediarySettlementIn,
      fctAlertCount,
      nonCashAlertCount,
      syncedLedgerCount: Number(syncedLedgerRow?.c || 0),
      pendingLedgerCount: Number(pendingLedgerRow?.c || 0),
    },
    invoices: invoiceCounts,
    citProjection,
    outputByRate: [...byVatRate.values()].sort((a, b) => a.rate - b.rate),
    byBusinessNature: [...byBusinessNature.values()],
    byApp: [...byApp.values()],
    byChannel: [...byChannel.values()],
  };
}

export async function computeIntermediaryReceivables(policy) {
  const intermediaryChannels = (policy.paymentChannels || []).filter((c) => c.channelType === 'intermediary');
  const channelCodes = new Set(intermediaryChannels.map((c) => String(c.code || '').toLowerCase()));
  if (!channelCodes.size) channelCodes.add('thesieure');

  const events = await db.prepare('SELECT * FROM tax_hub_events ORDER BY occurred_at DESC').all();
  const bankSettlements = await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND reconcile_status = 'intermediary_settlement' ORDER BY transaction_date DESC").all();
  const stmtRows = await db.prepare('SELECT * FROM tax_hub_intermediary_statements').all();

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
        remainingReceivable: 0,
        missingFeeInvoiceTotal: 0,
        recordedFeeInvoiceTotal: 0,
        statementRowCount: 0,
        matchedStatementCount: 0,
      });
    }
    return map.get(key);
  };
  for (const code of channelCodes) ensure(code);

  for (const ev of events) {
    const ch = String(ev.payment_channel || '').toLowerCase();
    const nature = ev.business_nature || inferBusinessNature(ev);
    if (nature === 'intermediary_settlement') {
      const target = String(safeJsonParse(ev.metadata_json, {}).provider || ch || 'thesieure').toLowerCase();
      ensure(target).settledToBank += Number(ev.gross_amount || 0);
      continue;
    }
    if (!channelCodes.has(ch) && ev.reconcile_status !== 'intermediary_receivable') continue;
    if (nature === 'internal_test') continue;
    const item = ensure(ch);
    item.eventCount += 1;
    item.grossCollected += Number(ev.gross_amount || 0);
    item.intermediaryFee += Number(ev.gateway_fee || 0);
    item.netReceivable += Number(ev.net_proceeds || 0);
    item.customerCreditTotal += Number(ev.customer_credit_amount || 0);
    if (Number(ev.gateway_fee || 0) > 0) {
      if (ev.fee_invoice_status === 'invoice_recorded') item.recordedFeeInvoiceTotal += Number(ev.gateway_fee || 0);
      else item.missingFeeInvoiceTotal += Number(ev.gateway_fee || 0);
    }
  }

  for (const tx of bankSettlements) {
    const classified = classifyBankTransaction({
      content: tx.content,
      transferType: tx.transfer_type,
      amount: tx.amount,
      transactionDate: tx.transaction_date,
    }, policy);
    const provider = classified.settlementChannel || 'thesieure';
    ensure(provider).settledToBank += Number(tx.amount || 0);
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
    remainingReceivable: item.netReceivable - item.settledToBank,
  }));
  return {
    providers,
    totals: {
      grossCollected: providers.reduce((s, p) => s + p.grossCollected, 0),
      intermediaryFee: providers.reduce((s, p) => s + p.intermediaryFee, 0),
      netReceivable: providers.reduce((s, p) => s + p.netReceivable, 0),
      settledToBank: providers.reduce((s, p) => s + p.settledToBank, 0),
      remainingReceivable: providers.reduce((s, p) => s + p.remainingReceivable, 0),
      missingFeeInvoiceTotal: providers.reduce((s, p) => s + p.missingFeeInvoiceTotal, 0),
      recordedFeeInvoiceTotal: providers.reduce((s, p) => s + p.recordedFeeInvoiceTotal, 0),
    },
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
        reconcile_status = 'intermediary_receivable',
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

export async function syncTaxHubToGeneralLedger({ from = '', to = '', dryRun = true, policy, actor, recordAuditEvent }) {
  const where = [];
  const params = [];
  if (from) { where.push('SUBSTR(occurred_at, 1, 10) >= ?'); params.push(from); }
  if (to) { where.push('SUBSTR(occurred_at, 1, 10) <= ?'); params.push(to); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const events = await db.prepare(`SELECT * FROM tax_hub_events ${whereSql} ORDER BY occurred_at ASC`).all(...params);

  const bankWhere = ["transfer_type = 'in'", "reconcile_status = 'intermediary_settlement'"];
  const bankParams = [];
  if (from) { bankWhere.push('SUBSTR(transaction_date, 1, 10) >= ?'); bankParams.push(from); }
  if (to) { bankWhere.push('SUBSTR(transaction_date, 1, 10) <= ?'); bankParams.push(to); }
  const settlements = await db.prepare(`SELECT * FROM tax_hub_bank_transactions WHERE ${bankWhere.join(' AND ')} ORDER BY transaction_date ASC`).all(...bankParams);

  const regime = policy.companyTaxProfile?.accountingRegime || 'TT99';
  const ts = nowIso();
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let totalDebitPosted = 0;
  const preview = [];

  for (const ev of events) {
    const lines = safeJsonParse(ev.journal_lines_json, []);
    if (!Array.isArray(lines) || !lines.length) {
      skippedCount += 1;
      continue;
    }
    const debitSum = lines.reduce((s, l) => s + Number(l.debit || 0), 0);
    const creditSum = lines.reduce((s, l) => s + Number(l.credit || 0), 0);
    if (debitSum <= 0 || debitSum !== creditSum) {
      throw new Error(`Bút toán không cân bằng cho giao dịch ${ev.external_id}: Nợ ${debitSum} != Có ${creditSum}`);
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

    if (!dryRun) {
      if (existing) {
        await db.prepare("UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?")
          .run(JSON.stringify(entryPayload), ts, existing.id);
        updatedCount += 1;
      } else {
        await db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
          VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)`)
          .run(randomUUID(), recordKey, actor.id, JSON.stringify(entryPayload), ts, ts);
        createdCount += 1;
      }
      await db.prepare("UPDATE tax_hub_events SET ledger_sync_status = 'synced', ledger_entry_key = ?, updated_at = ? WHERE id = ?")
        .run(recordKey, ts, ev.id);
    } else if (existing) {
      updatedCount += 1;
    } else {
      createdCount += 1;
    }

    totalDebitPosted += debitSum;
    if (preview.length < 25) {
      preview.push({ voucherCode: entryPayload.voucherCode, entryDate, businessNature: nature, amount: debitSum, action: existing ? 'update' : 'create' });
    }
  }

  for (const tx of settlements) {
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
    if (!dryRun) {
      await db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
        VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)`)
        .run(randomUUID(), recordKey, actor.id, JSON.stringify(entryPayload), ts, ts);
    }
    createdCount += 1;
    totalDebitPosted += amt;
    if (preview.length < 25) {
      preview.push({ voucherCode: entryPayload.voucherCode, entryDate, businessNature: 'intermediary_settlement', amount: amt, action: 'create' });
    }
  }

  if (!dryRun && actor && recordAuditEvent) {
    await recordAuditEvent(actor.id, 'tax_hub.ledger.sync', 'finance_general_ledger', 'tax_hub', {
      from: from || null, to: to || null, createdCount, updatedCount, skippedCount, totalDebitPosted,
    });
  }
  return { dryRun: Boolean(dryRun), createdCount, updatedCount, skippedCount, totalDebitPosted, preview };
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
  recordAuditEvent,
}) {
  if (
    !resource.startsWith('/tax-hub') &&
    !resource.startsWith('/integrations/sepay') &&
    !resource.startsWith('/integrations/pay2s')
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
    const cfg = await getSePayConfigInternal();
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
    const cfg = await getPay2SConfigInternal();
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

  // 8. Open API: GET /tax-hub/events
  if (method === 'GET' && resource === '/tax-hub/events') {
    const authCtx = await authenticateOpenApi(request, ['tax:read', 'commerce:write'], requireAdmin);
    const where = [];
    const params = [];
    const requestedApp = url.searchParams.get('appCode') || '';
    if (authCtx.kind === 'app' && !authCtx.scopes.includes('tax:read')) {
      where.push('LOWER(app_code) = LOWER(?)');
      params.push(authCtx.appCode);
    } else if (requestedApp) {
      where.push('LOWER(app_code) = LOWER(?)');
      params.push(requestedApp);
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
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));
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
    const report = await computeSummaryReport({
      from: url.searchParams.get('from') || '',
      to: url.searchParams.get('to') || '',
      appCode: authCtx.kind === 'app' && url.searchParams.get('appCode') ? url.searchParams.get('appCode') : (url.searchParams.get('appCode') || ''),
    }, policy);
    sendJson(response, 200, report);
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/reports/vat') {
    await authenticateOpenApi(request, ['tax:read'], requireAdmin);
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const summary = await computeSummaryReport({ from, to }, policy);
    const alerts = await db.prepare(
      "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'out' AND flags_json <> '[]' ORDER BY transaction_date DESC LIMIT 100"
    ).all();
    sendJson(response, 200, {
      period: summary.period,
      nonCashThreshold: resolveNonCashThreshold(to || todayVietnamIso(), policy),
      outputByRate: summary.outputByRate,
      outputVat: summary.totals.outputVat,
      deductibleInputVat: summary.totals.deductibleInputVat,
      payableVat: summary.totals.payableVat,
      carriedVat: summary.totals.carriedVat,
      taxableRevenue: summary.totals.taxableRevenue,
      bankAlerts: alerts.map(serializeBankTxRow),
    });
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/intermediary/receivables') {
    await authenticateOpenApi(request, ['tax:read', 'bank:read'], requireAdmin);
    const ledger = await computeIntermediaryReceivables(policy);
    sendJson(response, 200, ledger);
    return true;
  }

  if (method === 'GET' && resource === '/tax-hub/reports/marketplace-withholding') {
    await authenticateOpenApi(request, ['tax:read'], requireAdmin);
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const where = ["(marketplace_vat_withheld > 0 OR marketplace_pit_withheld > 0 OR event_type = 'marketplace.order_settled')"];
    const params = [];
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
    await authenticateOpenApi(request, ['tax:read', 'bank:read'], requireAdmin);
    const bankOnly = await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND reconcile_status = 'unmatched' ORDER BY transaction_date DESC LIMIT 100").all();
    const eventOnly = await db.prepare("SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND reconcile_status = 'unmatched' ORDER BY occurred_at DESC LIMIT 100").all();
    const missingEinvoice = await db.prepare(`
      SELECT e.* FROM tax_hub_events e
      LEFT JOIN tax_hub_einvoices i ON i.id = e.einvoice_id
      WHERE (e.subtotal_amount + e.vat_amount) > 0
        AND e.business_nature IN ('service_prepayment', 'service_sale', 'admin_real_payment', 'marketplace_settlement')
        AND e.invoice_timing IN ('on_payment', 'on_completion', 'on_settlement', 'on_delivery')
        AND (i.id IS NULL OR i.status NOT IN ('issued', 'voided_draft'))
      ORDER BY e.occurred_at DESC LIMIT 100
    `).all();
    const alerts = await db.prepare("SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'out' AND flags_json <> '[]' ORDER BY transaction_date DESC LIMIT 100").all();
    const matchedRow = await db.prepare("SELECT COUNT(*) AS c FROM tax_hub_bank_transactions WHERE matched_event_id IS NOT NULL").get();
    sendJson(response, 200, {
      matchedCount: Number(matchedRow?.c || 0),
      bankOnlyCount: bankOnly.length,
      eventOnlyCount: eventOnly.length,
      missingEinvoiceCount: missingEinvoice.length,
      alertCount: alerts.length,
      bankOnly: bankOnly.map(serializeBankTxRow),
      eventOnly: eventOnly.map(serializeEventRow),
      missingEinvoice: missingEinvoice.map(serializeEventRow),
      alerts: alerts.map(serializeBankTxRow),
    });
    return true;
  }

  // ==================== ADMIN-ONLY ENDPOINTS BELOW ====================
  const actor = await requireAdmin(request);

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
        String(body.webhookUrl || '').trim(), encryptField(rawWebhookSecret, 'finance'),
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
      .run(sha256Hex(rawKey), rawKey.slice(0, 16), encryptField(rawWebhookSecret, 'finance'), nowIso(), id);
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

  if (method === 'POST' && resource === '/integrations/sepay/sync-bank') {
    const body = parseJsonOrThrow(await readRawBody(request));
    const cfg = await getSePayConfigInternal();
    const rows = await fetchSePayBankTransactions({
      apiToken: cfg.bankApiToken,
      baseUrl: cfg.bankBaseUrl,
      bankAccountId: body.bankAccountId || cfg.bankAccountId,
      fromDate: body.fromDate || '',
      toDate: body.toDate || '',
      transferType: body.transferType || '',
    });
    const stats = await upsertBankTransactions(rows, policy);
    await saveSePayConfig({ lastBankSyncAt: nowIso() });
    sendJson(response, 200, { provider: 'sepay', fetched: rows.length, ...stats });
    return true;
  }

  if (method === 'POST' && resource === '/integrations/sepay/test-einvoice') {
    const cfg = await getSePayConfigInternal();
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
    sendJson(response, 200, {
      ok: true,
      environment: cfg.einvoiceEnvironment,
      baseUrl: client.baseUrl,
      providerAccounts: providers?.data || [],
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
    const cfg = await getPay2SConfigInternal();
    const rows = await fetchPay2SBankTransactions({
      secretKey: cfg.secretKey,
      tokenIsBase64: cfg.tokenIsBase64,
      baseUrl: cfg.baseUrl,
      bankAccounts: body.bankAccounts !== undefined ? body.bankAccounts : cfg.bankAccounts,
      fromDate: body.fromDate || todayVietnamIso().slice(0, 8) + '01',
      toDate: body.toDate || todayVietnamIso(),
    });
    const stats = await upsertBankTransactions(rows, policy);
    await savePay2SConfig({ lastBankSyncAt: nowIso() });
    sendJson(response, 200, { provider: 'pay2s', fetched: rows.length, ...stats });
    return true;
  }

  // Bank Transactions list & Reconcile trigger
  if (method === 'GET' && resource === '/tax-hub/bank-transactions') {
    const where = [];
    const params = [];
    if (url.searchParams.get('provider')) { where.push('provider = ?'); params.push(url.searchParams.get('provider')); }
    if (url.searchParams.get('transferType')) { where.push('transfer_type = ?'); params.push(url.searchParams.get('transferType')); }
    if (url.searchParams.get('reconcileStatus')) { where.push('reconcile_status = ?'); params.push(url.searchParams.get('reconcileStatus')); }
    if (url.searchParams.get('from')) { where.push('SUBSTR(transaction_date, 1, 10) >= ?'); params.push(url.searchParams.get('from')); }
    if (url.searchParams.get('to')) { where.push('SUBSTR(transaction_date, 1, 10) <= ?'); params.push(url.searchParams.get('to')); }
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await db.prepare(`SELECT * FROM tax_hub_bank_transactions ${whereSql} ORDER BY transaction_date DESC LIMIT ?`).all(...params, limit);
    sendJson(response, 200, { data: rows.map(serializeBankTxRow) });
    return true;
  }

  if (method === 'POST' && resource === '/tax-hub/reconcile') {
    const result = await runReconciliation();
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
    const provider = String(body.provider || 'thesieure').trim().toLowerCase();
    const invoiceCode = String(body.invoiceCode || '').trim();
    const partnerName = String(body.partnerName || (provider === 'thesieure' ? 'TheSieuRe (Trung gian thẻ cào)' : provider.toUpperCase())).trim();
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
      dryRun: body.dryRun !== false,
      policy,
      actor,
      recordAuditEvent,
    });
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

  // E-Invoices Admin CRUD + Issue / Sync / Adjust / Replace
  if (method === 'GET' && resource === '/tax-hub/einvoices') {
    const where = [];
    const params = [];
    if (url.searchParams.get('status')) { where.push('status = ?'); params.push(url.searchParams.get('status')); }
    if (url.searchParams.get('appCode')) { where.push('LOWER(app_code) = LOWER(?)'); params.push(url.searchParams.get('appCode')); }
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await db.prepare(`SELECT * FROM tax_hub_einvoices ${whereSql} ORDER BY created_at DESC LIMIT ?`).all(...params, limit);
    sendJson(response, 200, { data: rows.map(serializeEInvoiceRow) });
    return true;
  }

  const einvActionMatch = /^\/tax-hub\/einvoices\/([^/]+)\/(issue|sync|adjust|replace)$/.exec(resource);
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
      const buyer = safeJsonParse(row.buyer_json, {});
      const items = safeJsonParse(row.items_json, []);
      const providerAccountId = body.providerAccountId || row.provider_account_id || cfg.einvoiceProviderAccountId;
      if (!providerAccountId) {
        sendJson(response, 422, { message: 'Chưa chọn tài khoản nhà cung cấp HĐĐT trong cấu hình SePay.' });
        return true;
      }
      const apiPayload = {
        template_code: row.template_code || cfg.einvoiceTemplateCode || '1',
        invoice_series: row.invoice_series || cfg.einvoiceSeries || 'C26M',
        issued_date: row.issued_date || ts.replace('T', ' ').slice(0, 19),
        currency: row.currency || 'VND',
        provider_account_id: providerAccountId,
        reference_code: row.reference_code,
        is_draft: Boolean(body.isDraft),
        buyer: {
          type: buyer.taxCode ? 'organization' : 'individual',
          name: buyer.name || policy.eInvoicePolicy.defaultBuyerName,
          tax_code: buyer.taxCode || undefined,
          address: buyer.address || undefined,
          email: buyer.email || undefined,
          phone: buyer.phone || undefined,
        },
        items: items.map((item) => ({
          name: item.name,
          unit: item.unit || 'Lần',
          quantity: Number(item.quantity || 1),
          unit_price: Math.round(Number(item.unit_price || 0)),
          tax_rate: Number(item.tax_rate ?? row.vat_rate ?? 8),
          tax_amount: Math.round(Number(item.tax_amount || 0)),
        })),
      };
      try {
        const res = await client.createInvoice(apiPayload);
        const trackingCode = res?.data?.tracking_code || '';
        const nextStatus = body.isDraft ? 'draft' : 'processing';
        await db.prepare('UPDATE tax_hub_einvoices SET status = ?, tracking_code = ?, provider_account_id = ?, last_error = ?, provider_response_json = ?, updated_at = ? WHERE id = ?')
          .run(nextStatus, trackingCode, providerAccountId, '', JSON.stringify(res), ts, id);
        const updated = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
        sendJson(response, 200, { invoice: serializeEInvoiceRow(updated), providerResponse: res });
      } catch (err) {
        await db.prepare('UPDATE tax_hub_einvoices SET status = ?, last_error = ?, updated_at = ? WHERE id = ?')
          .run('failed', err.message, ts, id);
        await notifyOwningApp(row.app_code, 'invoice.failed', { referenceCode: row.reference_code, externalId: row.external_id, error: err.message });
        sendJson(response, 502, { message: err.message });
      }
      return true;
    }

    if (action === 'sync') {
      try {
        const detail = await client.getInvoiceDetail(row.reference_code);
        const data = detail?.data || {};
        const nextStatus = data.status === 'issued' || data.invoice_number ? 'issued' : (data.status || row.status);
        await db.prepare('UPDATE tax_hub_einvoices SET status = ?, invoice_number = ?, cqt_code = ?, pdf_url = ?, xml_url = ?, provider_response_json = ?, updated_at = ? WHERE id = ?')
          .run(
            nextStatus,
            data.invoice_number || row.invoice_number || '',
            data.tax_authority_code || data.cqt_code || row.cqt_code || '',
            data.pdf_url || row.pdf_url || '',
            data.xml_url || row.xml_url || '',
            JSON.stringify(detail),
            ts,
            id
          );
        const updated = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
        if (nextStatus === 'issued' && row.status !== 'issued') {
          await notifyOwningApp(row.app_code, 'invoice.issued', serializeEInvoiceRow(updated));
        }
        sendJson(response, 200, { invoice: serializeEInvoiceRow(updated) });
      } catch (err) {
        sendJson(response, 502, { message: err.message });
      }
      return true;
    }

    if (action === 'adjust' || action === 'replace') {
      const apiFn = action === 'adjust' ? client.adjustInvoice : client.replaceInvoice;
      const reason = String(body.reason || (action === 'adjust' ? 'Điều chỉnh hóa đơn' : 'Thay thế hóa đơn')).trim();
      const childRef = `${row.reference_code}-${action === 'adjust' ? 'ADJ' : 'REP'}-${Date.now().toString().slice(-4)}`;
      const res = await apiFn({
        original_reference_code: row.reference_code,
        reference_code: childRef,
        reason,
        ...body.providerPayload,
      });
      await db.prepare('UPDATE tax_hub_einvoices SET status = ?, adjustment_type = ?, provider_response_json = ?, updated_at = ? WHERE id = ?')
        .run(action === 'adjust' ? 'adjusted' : 'replaced', action, JSON.stringify(res), ts, id);
      const updated = await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
      await notifyOwningApp(row.app_code, 'invoice.adjusted', { ...serializeEInvoiceRow(updated), action, reason });
      sendJson(response, 200, { invoice: serializeEInvoiceRow(updated), providerResponse: res });
      return true;
    }
  }

  // HTKK XML Export
  if (method === 'GET' && resource === '/tax-hub/htkk-export') {
    const formCode = String(url.searchParams.get('form') || '01_GTGT').toUpperCase();
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const period = url.searchParams.get('period') || (from ? `${from.slice(0, 7)}` : todayVietnamIso().slice(0, 7));

    let xmlPayload = { from, to, period };
    if (formCode === '01_GTGT') {
      const summary = await computeSummaryReport({ from, to }, policy);
      xmlPayload = {
        ...xmlPayload,
        totalSalesBase: summary.totals.taxableRevenue,
        totalOutputVat: summary.totals.outputVat,
        deductibleInputVat: summary.totals.deductibleInputVat,
        outputByRate: summary.outputByRate,
      };
    } else if (formCode === '01_CNKD_TMDT') {
      const rows = await db.prepare(
        "SELECT * FROM tax_hub_events WHERE marketplace_vat_withheld > 0 OR marketplace_pit_withheld > 0 ORDER BY occurred_at DESC"
      ).all();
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
      xmlPayload.items = contractorRows.map((r) => safeJsonParse(r.payload_json, {}));
    } else if (formCode === '05_KK_TNCN') {
      const payrollRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_payroll'").all();
      const parsed = payrollRows.map((r) => safeJsonParse(r.payload_json, {}));
      xmlPayload.employeeCount = parsed.length;
      xmlPayload.totalTaxableIncome = parsed.reduce((s, p) => s + Number(p.taxableIncome || p.gross || 0), 0);
      xmlPayload.totalPitWithheld = parsed.reduce((s, p) => s + Number(p.taxDeduction || p.tax || 0), 0);
    }

    const xml = buildHtkkXml(formCode, xmlPayload, policy);
    response.writeHead(200, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': `attachment; filename="HTKK_${formCode}_${period.replace(/[^a-zA-Z0-9_-]/g, '_')}.xml"`,
      'Cache-Control': 'no-store',
    });
    response.end(xml);
    return true;
  }

  return false;
}
