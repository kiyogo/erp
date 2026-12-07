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

async function getStoredPolicy() {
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
  return {
    id: row.id,
    appCode: row.app_code,
    externalId: row.external_id,
    idempotencyKey: row.idempotency_key,
    eventType: row.event_type,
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
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND UPPER(payment_code) = ? ORDER BY occurred_at DESC LIMIT 1"
    ).get(String(bankRow.payment_code).toUpperCase());
  }
  if (!event && bankRow.provider_tx_id) {
    event = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND gateway_tx_id = ? LIMIT 1"
    ).get(String(bankRow.provider_tx_id));
  }
  if (!event && bankRow.reference_code) {
    event = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND gateway_tx_id = ? LIMIT 1"
    ).get(String(bankRow.reference_code));
  }
  if (!event) {
    const txDate = String(bankRow.transaction_date || '').slice(0, 10);
    event = await db.prepare(
      "SELECT * FROM tax_hub_events WHERE bank_tx_id IS NULL AND gross_amount = ? AND payment_channel IN ('sepay', 'pay2s', 'bank_manual') AND SUBSTR(occurred_at, 1, 10) = ? ORDER BY occurred_at ASC LIMIT 1"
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
  return [{
    name,
    unit,
    quantity: 1,
    unit_price: Number(eventRow.subtotal_amount || 0),
    amount: Number(eventRow.subtotal_amount || 0),
    tax_rate: Number(eventRow.vat_rate || 0),
    tax_amount: Number(eventRow.vat_amount || 0),
    total_amount: Number(eventRow.gross_amount || 0),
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

  const ts = nowIso();
  if (existing) {
    if (['draft', 'queued', 'failed'].includes(existing.status)) {
      await db.prepare('UPDATE tax_hub_einvoices SET buyer_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(buyer), ts, existing.id);
    }
    return await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(existing.id);
  }

  const id = randomUUID();
  const safeApp = String(eventRow.app_code || 'ERP').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  const safeExt = String(eventRow.external_id || id.slice(0, 8)).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 28);
  const referenceCode = `KIYO-${safeApp}-${safeExt}`;
  const items = buildDefaultInvoiceItemsFromEvent(eventRow, policy);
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
      Number(eventRow.subtotal_amount || 0), Number(eventRow.vat_rate || 0),
      Number(eventRow.vat_amount || 0), Number(eventRow.gross_amount || 0),
      JSON.stringify(buyer), JSON.stringify(items), ts, ts
    );
  await db.prepare('UPDATE tax_hub_events SET einvoice_id = ?, updated_at = ? WHERE id = ?').run(id, ts, eventRow.id);
  return await db.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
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

  const isMarketplace = eventType === 'marketplace.order_settled' || Boolean(payload.marketplace?.enabled);
  const quote = calculateTaxQuote({
    serviceCode,
    grossAmount: isMarketplace && payload.platformFeeAmount !== undefined ? Number(payload.platformFeeAmount) : grossAmount,
    priceIncludesVat: payload.priceIncludesVat !== false,
    date: isoDate,
    paymentChannel,
    gatewayFee: payload.gatewayFee,
    marketplace: isMarketplace ? {
      enabled: true,
      grossOrderAmount: payload.marketplace?.grossOrderAmount ?? grossAmount,
      categoryCode: payload.marketplace?.categoryCode || payload.seller?.categoryCode || '',
      sellerType: payload.marketplace?.sellerType || payload.seller?.type || 'individual',
    } : null,
  }, policy);

  const paymentCode = String(payload.paymentCode || '').trim().toUpperCase();
  const gatewayTxId = String(payload.gatewayTxId || '').trim();
  const mp = quote.marketplaceWithholding;
  const sellerNetAmount = isMarketplace
    ? Math.max(0, grossAmount - Number(payload.platformFeeAmount || 0) - Number(mp?.totalWithheld || 0))
    : 0;

  const channelCfg = policy.paymentChannels.find((c) => c.code === paymentChannel) || null;
  const channelType = channelCfg?.channelType || (['sepay', 'pay2s', 'bank_manual', 'admin_manual'].includes(paymentChannel) ? 'bank' : 'intermediary');
  const isBankChannel = channelType === 'bank';
  const initialReconcile = isBankChannel ? 'unmatched' : (channelType === 'intermediary' ? 'intermediary_receivable' : 'internal');
  const id = randomUUID();
  const ts = nowIso();

  await db.prepare(`INSERT INTO tax_hub_events (
    id, app_code, external_id, idempotency_key, event_type, occurred_at, service_code, payment_channel,
    payment_code, gateway_tx_id, currency, gross_amount, subtotal_amount, vat_rate, vat_amount,
    gateway_fee, net_proceeds, marketplace_category, marketplace_vat_withheld, marketplace_pit_withheld,
    seller_net_amount, buyer_json, seller_json, metadata_json, bank_tx_id, einvoice_id,
    reconcile_status, policy_version, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`)
    .run(
      id, appCode, externalId, idempotencyKey, eventType, occurredAt, serviceCode, paymentChannel,
      paymentCode, gatewayTxId, String(payload.currency || 'VND'),
      grossAmount, quote.subtotal, quote.vatRate, quote.vatAmount,
      quote.gatewayFee, quote.netProceeds,
      mp?.applicable ? mp.categoryCode : '',
      Number(mp?.vatAmount || 0), Number(mp?.pitAmount || 0), sellerNetAmount,
      JSON.stringify(payload.buyer || {}), JSON.stringify(payload.seller || {}), JSON.stringify(payload.metadata || {}),
      initialReconcile, policy.version, ts, ts
    );

  // Instant match against already-synced bank transactions
  if (isBankChannel) {
    let bankRow = null;
    if (paymentCode) {
      bankRow = await db.prepare(
        "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND UPPER(payment_code) = ? ORDER BY transaction_date DESC LIMIT 1"
      ).get(paymentCode);
    }
    if (!bankRow && gatewayTxId) {
      bankRow = await db.prepare(
        "SELECT * FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND matched_event_id IS NULL AND (provider_tx_id = ? OR reference_code = ?) LIMIT 1"
      ).get(gatewayTxId, gatewayTxId);
    }
    if (bankRow) {
      const status = Number(bankRow.amount) === grossAmount ? 'matched' : 'amount_mismatch';
      await db.prepare('UPDATE tax_hub_bank_transactions SET matched_event_id = ?, reconcile_status = ?, updated_at = ? WHERE id = ?')
        .run(id, status, ts, bankRow.id);
      await db.prepare('UPDATE tax_hub_events SET bank_tx_id = ?, reconcile_status = ?, updated_at = ? WHERE id = ?')
        .run(bankRow.id, status, ts, id);
    }
  }

  let eventRow = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(id);
  const allowInvoiceByChannel = channelCfg ? channelCfg.createEinvoice !== false : true;
  const shouldQueueInvoice = Boolean(payload.requestEinvoice)
    || (allowInvoiceByChannel && quote.autoIssueEinvoice && grossAmount > 0 && ['wallet.topup', 'order.paid', 'card.topup', 'marketplace.order_settled'].includes(eventType));
  if (shouldQueueInvoice) {
    await createOrUpdateEInvoiceForEvent(eventRow, payload.buyer || null, policy, sepayCfg);
    eventRow = await db.prepare('SELECT * FROM tax_hub_events WHERE id = ?').get(id);
  }
  return { event: serializeEventRow(eventRow), idempotent: false, quote };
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
      '/tax-hub/reports/summary': { get: { summary: 'Báo cáo tổng hợp doanh thu, thuế GTGT, TNDN, NĐ 117 và đối soát', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reports/vat': { get: { summary: 'Bảng kê thuế GTGT đầu ra theo thuế suất và cảnh báo đầu vào', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reports/marketplace-withholding': { get: { summary: 'Bảng kê khấu trừ thuế sàn TMĐT theo NĐ 117/2025', responses: { '200': { description: 'OK' } } } },
      '/tax-hub/reconciliation': { get: { summary: 'Đối soát 3 chiều Ngân hàng - Sự kiện - Hóa đơn điện tử', responses: { '200': { description: 'OK' } } } },
      '/integrations/sepay/webhook': { post: { summary: 'Webhook nhận giao dịch ngân hàng từ SePay (HMAC-SHA256 / Apikey)', security: [], responses: { '200': { description: 'OK' } } } },
      '/integrations/pay2s/webhook': { post: { summary: 'Webhook nhận giao dịch ngân hàng từ Pay2S (Bearer / HMAC-SHA256)', security: [], responses: { '200': { description: 'OK' } } } },
    },
  };
}

async function computeSummaryReport({ from = '', to = '', appCode = '' }, policy) {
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
  let outputVat = 0;
  let gatewayFees = 0;
  let marketplaceVatWithheld = 0;
  let marketplacePitWithheld = 0;
  let passthroughAmount = 0;
  const byApp = new Map();
  const byChannel = new Map();
  const byVatRate = new Map();

  const channelMap = new Map((policy.paymentChannels || []).map((c) => [String(c.code || '').toLowerCase(), c]));
  for (const ev of events) {
    const chCfg = channelMap.get(String(ev.payment_channel || '').toLowerCase());
    if (chCfg && chCfg.includeInTax === false) continue;
    const gross = Number(ev.gross_amount || 0);
    const sub = Number(ev.subtotal_amount || 0);
    const vat = Number(ev.vat_amount || 0);
    const fee = Number(ev.gateway_fee || 0);
    const mpVat = Number(ev.marketplace_vat_withheld || 0);
    const mpPit = Number(ev.marketplace_pit_withheld || 0);
    const sign = ev.event_type === 'order.refunded' ? -1 : 1;

    if (ev.service_code === 'ESCROW_PASSTHROUGH') {
      passthroughAmount += sign * gross;
    } else {
      grossRevenue += sign * gross;
      taxableRevenue += sign * sub;
      outputVat += sign * vat;
    }
    gatewayFees += sign * fee;
    marketplaceVatWithheld += sign * mpVat;
    marketplacePitWithheld += sign * mpPit;

    const appEntry = byApp.get(ev.app_code) || { appCode: ev.app_code, count: 0, grossAmount: 0, subtotalAmount: 0, vatAmount: 0, marketplaceTax: 0 };
    appEntry.count += 1;
    appEntry.grossAmount += sign * gross;
    appEntry.subtotalAmount += sign * sub;
    appEntry.vatAmount += sign * vat;
    appEntry.marketplaceTax += sign * (mpVat + mpPit);
    byApp.set(ev.app_code, appEntry);

    const chEntry = byChannel.get(ev.payment_channel) || { channel: ev.payment_channel, count: 0, grossAmount: 0, gatewayFee: 0 };
    chEntry.count += 1;
    chEntry.grossAmount += sign * gross;
    chEntry.gatewayFee += sign * fee;
    byChannel.set(ev.payment_channel, chEntry);

    const rateKey = Number(ev.vat_rate || 0);
    const rEntry = byVatRate.get(rateKey) || { rate: rateKey, base: 0, vat: 0, count: 0 };
    rEntry.base += sign * sub;
    rEntry.vat += sign * vat;
    rEntry.count += 1;
    byVatRate.set(rateKey, rEntry);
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

  const invoiceCounts = { total: einvoices.length, draft: 0, processing: 0, issued: 0, adjusted: 0, failed: 0 };
  for (const inv of einvoices) {
    if (inv.status === 'issued') invoiceCounts.issued += 1;
    else if (inv.status === 'adjusted' || inv.status === 'replaced') invoiceCounts.adjusted += 1;
    else if (inv.status === 'failed') invoiceCounts.failed += 1;
    else if (inv.status === 'processing' || inv.status === 'queued') invoiceCounts.processing += 1;
    else invoiceCounts.draft += 1;
  }

  const estimatedProfit = taxableRevenue - gatewayFees - bankOutTotal;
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
      outputVat,
      gatewayFees,
      passthroughAmount,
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
    },
    invoices: invoiceCounts,
    citProjection,
    outputByRate: [...byVatRate.values()].sort((a, b) => a.rate - b.rate),
    byApp: [...byApp.values()],
    byChannel: [...byChannel.values()],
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
      taxableRevenue: summary.totals.taxableRevenue,
      bankAlerts: alerts.map(serializeBankTxRow),
    });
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
      WHERE e.gross_amount > 0 AND e.service_code <> 'ESCROW_PASSTHROUGH' AND (i.id IS NULL OR i.status <> 'issued')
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
        deductibleInputVat: 0,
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
