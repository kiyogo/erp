// Dong co quy tac tu dong dien dien giai, thiet lap mac dinh thu chi, doi chieu web tich hop va canh bao sao ke ngan hang.
import { randomUUID } from 'node:crypto';
import db from './db.mjs';
import { loadBankCashVouchers } from './documentLinksEngine.mjs';
import {
  extractShopPaymentCodeMatch,
  pickBestShopProductInList,
} from './shopSourcesEngine.mjs';

const SETTING_DRAFT_DEFAULTS = 'finance_cash_draft_defaults_v1';
const SETTING_RULES_INITIALIZED = 'finance_cash_auto_rules_initialized_v1';

function nowIso() {
  return new Date().toISOString();
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function normalizePlainVi(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

function normalizeToken(val) {
  return String(val || '').trim().toUpperCase();
}

function normalizeAccountDigits(val) {
  return String(val || '').replace(/\D/g, '');
}

function accountsCompatible(extAccNumber, bankAccNumber) {
  const extRaw = String(extAccNumber || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!extRaw) return true;
  const bankRaw = String(bankAccNumber || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!bankRaw) return true;
  if (extRaw === bankRaw) return true;
  const extDigits = normalizeAccountDigits(extAccNumber);
  const bankDigits = normalizeAccountDigits(bankAccNumber);
  if (extDigits.length >= 6 && bankDigits.length >= 6) {
    return extDigits === bankDigits || bankDigits.endsWith(extDigits) || extDigits.endsWith(bankDigits);
  }
  return false;
}

export function formatBankProviderLabel(raw) {
  const key = String(raw || '').trim().toLowerCase();
  if (!key || key === 'bank') return 'Ngân hàng';
  if (key === 'statement_import' || key === 'excel' || key === 'import' || key === 'file_import') return 'Sao kê nhập tệp';
  if (key === 'sepay') return 'SePay';
  if (key === 'pay2s') return 'Pay2S';
  if (key === 'webhook') return 'Webhook ngân hàng';
  if (key === 'manual') return 'Nhập thủ công';
  return String(raw).trim();
}

export const DEFAULT_CASH_DRAFT_SETTINGS = Object.freeze({
  incomeCategory: 'Thu tiền gửi ngân hàng',
  incomeCreditAccount: '131',
  incomeCounterparty: 'Khách hàng chuyển khoản',
  incomeDescriptionTemplate: '{{category}} - {{counterparty}}',
  expenseCategory: 'Chi tiền gửi ngân hàng',
  expenseDebitAccount: '331',
  expenseCounterparty: 'Đối tác nhận tiền',
  expenseDescriptionTemplate: '{{category}} - {{counterparty}}',
  intermediaryCategory: 'Rút tiền từ ví trung gian',
  intermediaryCreditAccount: '1388',
  intermediaryDescriptionTemplate: '{{category}} - {{counterparty}}',
  businessTemplate: '{{category}}',
  defaultStatus: 'Đã hoàn thành',
  currency: 'VND',
  staffEmployeeCode: '',
  department: '',
  attachmentCount: 0,
  counterpartyAddress: '',
  payerNameTemplate: '',
  referenceTemplate: '',
  sourceDocumentNote: '',
  noteTemplate: '',
  counterpartyType: '',
  counterpartyContactId: '',
  defaultBankAccountId: '',
});

export function normalizeVoucherDefaults(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const cleanStr = (k, maxLen = 240) => String(src[k] ?? '').trim().slice(0, maxLen);
  const rawType = cleanStr('counterpartyType', 24);
  const counterpartyType = ['customer', 'supplier', 'partner', 'employee', 'other'].includes(rawType) ? rawType : '';
  const rawStatus = cleanStr('defaultStatus', 40);
  const defaultStatus = ['Đã hoàn thành', 'Chờ duyệt'].includes(rawStatus) ? rawStatus : '';
  const rawAtt = src.attachmentCount;
  const attachmentCount = (rawAtt !== null && rawAtt !== undefined && rawAtt !== '' && Number.isFinite(Number(rawAtt)))
    ? Math.max(0, Math.min(10000, Math.round(Number(rawAtt))))
    : null;
  return {
    counterpartyType,
    counterpartyContactId: cleanStr('counterpartyContactId', 160),
    counterpartyName: cleanStr('counterpartyName', 200),
    payerNameTemplate: cleanStr('payerNameTemplate', 200),
    counterpartyAddress: cleanStr('counterpartyAddress', 400),
    staffEmployeeCode: cleanStr('staffEmployeeCode', 64).toUpperCase(),
    department: cleanStr('department', 160),
    defaultStatus,
    attachmentCount,
    currency: cleanStr('currency', 12).toUpperCase(),
    referenceTemplate: cleanStr('referenceTemplate', 200),
    sourceDocumentNote: cleanStr('sourceDocumentNote', 240),
    noteTemplate: cleanStr('noteTemplate', 500),
    debitAccountCode: cleanStr('debitAccountCode', 20).toUpperCase(),
    creditAccountCode: cleanStr('creditAccountCode', 20).toUpperCase(),
    businessTemplate: cleanStr('businessTemplate', 240),
  };
}

export function normalizeCashDraftSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const str = (key, maxLen = 240) => {
    const val = String(src[key] ?? '').trim();
    return (val || DEFAULT_CASH_DRAFT_SETTINGS[key]).slice(0, maxLen);
  };
  const optStr = (key, maxLen = 240) => String(src[key] ?? '').trim().slice(0, maxLen);
  const rawStatus = String(src.defaultStatus ?? '').trim();
  const defaultStatus = ['Đã hoàn thành', 'Chờ duyệt'].includes(rawStatus)
    ? rawStatus
    : DEFAULT_CASH_DRAFT_SETTINGS.defaultStatus;
  const rawAtt = Number(src.attachmentCount ?? 0);
  const attachmentCount = Number.isFinite(rawAtt) ? Math.max(0, Math.min(10000, Math.round(rawAtt))) : 0;
  return {
    incomeCategory: str('incomeCategory', 200),
    incomeCreditAccount: str('incomeCreditAccount', 20),
    incomeCounterparty: str('incomeCounterparty', 160),
    incomeDescriptionTemplate: str('incomeDescriptionTemplate', 300),
    expenseCategory: str('expenseCategory', 200),
    expenseDebitAccount: str('expenseDebitAccount', 20),
    expenseCounterparty: str('expenseCounterparty', 160),
    expenseDescriptionTemplate: str('expenseDescriptionTemplate', 300),
    intermediaryCategory: str('intermediaryCategory', 200),
    intermediaryCreditAccount: str('intermediaryCreditAccount', 20),
    intermediaryDescriptionTemplate: str('intermediaryDescriptionTemplate', 300),
    businessTemplate: (() => {
      const val = str('businessTemplate', 240);
      return /^đồng bộ ngân hàng \(\{\{provider\}\}\)$/i.test(val) ? DEFAULT_CASH_DRAFT_SETTINGS.businessTemplate : val;
    })(),
    defaultStatus,
    currency: (optStr('currency', 12) || 'VND').toUpperCase(),
    staffEmployeeCode: optStr('staffEmployeeCode', 64).toUpperCase(),
    department: optStr('department', 160),
    attachmentCount,
    counterpartyAddress: optStr('counterpartyAddress', 400),
    payerNameTemplate: optStr('payerNameTemplate', 200),
    referenceTemplate: optStr('referenceTemplate', 200),
    sourceDocumentNote: optStr('sourceDocumentNote', 240),
    noteTemplate: optStr('noteTemplate', 500),
    counterpartyType: ['customer', 'supplier', 'partner', 'employee', 'other'].includes(optStr('counterpartyType', 24))
      ? optStr('counterpartyType', 24)
      : '',
    counterpartyContactId: optStr('counterpartyContactId', 160),
    defaultBankAccountId: optStr('defaultBankAccountId', 160),
  };
}

export async function getCashDraftDefaultSettings() {
  const row = await db.prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
    .get(SETTING_DRAFT_DEFAULTS)
    .catch(() => null);
  const parsed = safeJsonParse(row?.setting_value, {});
  return normalizeCashDraftSettings(parsed);
}

export async function saveCashDraftDefaultSettings(patch = {}) {
  const current = await getCashDraftDefaultSettings();
  const next = normalizeCashDraftSettings({ ...current, ...(patch && typeof patch === 'object' ? patch : {}) });
  await db.prepare(`
    INSERT INTO system_settings (setting_key, setting_value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at
  `).run(SETTING_DRAFT_DEFAULTS, JSON.stringify(next), nowIso());
  return next;
}

export async function resetCashDraftDefaultSettings() {
  const next = normalizeCashDraftSettings(DEFAULT_CASH_DRAFT_SETTINGS);
  await db.prepare(`
    INSERT INTO system_settings (setting_key, setting_value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at
  `).run(SETTING_DRAFT_DEFAULTS, JSON.stringify(next), nowIso());
  return next;
}

export const DEFAULT_STARTER_CASH_AUTO_RULES = Object.freeze([
  {
    name: 'Nhận vốn góp của chủ sở hữu',
    transferType: 'in',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'gop von, von gop',
    category: 'Nhận vốn góp của chủ sở hữu',
    counterAccountCode: '4111',
    counterpartyTemplate: '',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: true,
    autoPostToCash: false,
    priority: 10,
  },
  {
    name: 'Thu lãi tiền gửi ngân hàng',
    transferType: 'in',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'lai tien gui, tra lai, tien lai, interest',
    category: 'Thu lãi tiền gửi ngân hàng',
    counterAccountCode: '515',
    counterpartyTemplate: '{{bankName}}',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: true,
    autoPostToCash: false,
    priority: 20,
  },
  {
    name: 'Thu lãi tiền gửi theo mã tham chiếu ngân hàng',
    transferType: 'in',
    matchField: 'reference',
    matchMode: 'regex',
    keywords: '^\\d{6,14}-\\d{8}$',
    category: 'Thu lãi tiền gửi ngân hàng',
    counterAccountCode: '515',
    counterpartyTemplate: '{{bankName}}',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: true,
    autoPostToCash: false,
    priority: 25,
  },
  {
    name: 'Thu xác nhận liên kết ví hoặc tài khoản thanh toán',
    transferType: 'in',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'xac nhan ky hop dong, xac nhan lien ket, nhap so tien vao',
    category: 'Thu xác nhận liên kết tài khoản thanh toán',
    counterAccountCode: '3388',
    counterpartyTemplate: '',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: true,
    autoPostToCash: false,
    priority: 30,
  },
  {
    name: 'Thu hộ tiền nạp ví hoặc tiền giữ hộ',
    transferType: 'in',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'thu ho, tien giu ho, nap vi san, nap vi trung gian',
    category: 'Thu hộ / Tiền giữ hộ',
    counterAccountCode: '3388',
    counterpartyTemplate: '',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: true,
    autoPostToCash: false,
    priority: 35,
  },
  {
    name: 'Thu chuyển khoản nội bộ hoặc chủ sở hữu nộp tạm',
    transferType: 'in',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'chuyen khoan noi bo, chuyen tien noi bo, nop tam, thanh toan trung gian nap the cao, thanh toan trung gian the cao, thanh toan the cao',
    category: 'Thu chuyển khoản nội bộ hoặc chủ sở hữu nộp tạm',
    counterAccountCode: '3388',
    counterpartyTemplate: '',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: true,
    autoPostToCash: false,
    priority: 40,
  },
  {
    name: 'Chi mua chữ ký số phân bổ nhiều kỳ',
    transferType: 'out',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'chu ky so, chung thu so',
    category: 'Chi mua chữ ký số phân bổ nhiều kỳ',
    counterAccountCode: '242',
    counterpartyTemplate: '',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: false,
    autoPostToCash: false,
    priority: 50,
  },
  {
    name: 'Chi phí dịch vụ phần mềm và viễn thông',
    transferType: 'out',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'internet, vien thong, dien thoai, phan mem, cloud, hosting, vps',
    category: 'Chi phí dịch vụ phần mềm và viễn thông',
    counterAccountCode: '6427',
    counterpartyTemplate: '',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: false,
    autoPostToCash: false,
    priority: 60,
  },
  {
    name: 'Chi mua công cụ dụng cụ và linh kiện',
    transferType: 'out',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'cong cu dung cu, van phong pham, thiet bi van phong, linh kien',
    category: 'Chi mua công cụ dụng cụ và linh kiện',
    counterAccountCode: '153',
    counterpartyTemplate: '',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: false,
    autoPostToCash: false,
    priority: 70,
  },
]);

let rulesInitPromise = null;

export async function ensureCashAutoRulesInitialized(actorId = '') {
  if (rulesInitPromise) {
    await rulesInitPromise;
    return;
  }
  rulesInitPromise = (async () => {
    const flagRow = await db.prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
      .get(SETTING_RULES_INITIALIZED)
      .catch(() => null);
    if (flagRow?.setting_value === '1') return;

    const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM finance_cash_auto_rules').get().catch(() => ({ cnt: 0 }));
    const ts = nowIso();
    if (Number(countRow?.cnt || 0) === 0) {
      for (const tpl of DEFAULT_STARTER_CASH_AUTO_RULES) {
        await db.prepare(`
          INSERT INTO finance_cash_auto_rules (
            id, name, transfer_type, bank_account_id, integration_id, match_field, match_mode,
            keywords, category, counter_account_code, counterparty_template, description_template,
            skip_einvoice_draft, auto_post_to_cash, priority, is_active, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
        `).run(
          randomUUID(),
          tpl.name,
          tpl.transferType,
          tpl.matchField,
          tpl.matchMode,
          tpl.keywords,
          tpl.category,
          tpl.counterAccountCode,
          tpl.counterpartyTemplate || '',
          tpl.descriptionTemplate,
          tpl.skipEinvoiceDraft ? 1 : 0,
          tpl.autoPostToCash ? 1 : 0,
          tpl.priority,
          actorId || null,
          ts,
          ts,
        );
      }
    }
    await db.prepare(`
      INSERT INTO system_settings (setting_key, setting_value, updated_at)
      VALUES (?, '1', ?)
      ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1', updated_at = excluded.updated_at
    `).run(SETTING_RULES_INITIALIZED, ts);
  })().finally(() => {
    rulesInitPromise = null;
  });
  await rulesInitPromise;
}

export function renderCashDescriptionTemplate(template, vars = {}) {
  const rawTpl = String(template || '').trim() || '{{category}} - {{counterparty}}';
  const map = {
    category: String(vars.category || '').trim(),
    counterparty: String(vars.counterparty || '').trim(),
    customerName: String(vars.customerName || vars.counterparty || '').trim(),
    orderCode: String(vars.orderCode || '').trim(),
    serviceName: String(vars.serviceName || '').trim(),
    integrationName: String(vars.integrationName || '').trim(),
    bankName: String(vars.bankName || '').trim(),
    provider: String(vars.provider || '').trim(),
    description: String(vars.description || '').trim(),
    content: String(vars.content || '').trim(),
    amount: vars.amount != null ? Number(vars.amount).toLocaleString('vi-VN') : '',
    date: String(vars.date || '').trim(),
  };

  let out = rawTpl.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => map[key] ?? '');
  out = out
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\s*-\s*-\s*/g, ' - ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-|,;]+|[\s\-|,;]+$/g, '')
    .trim();

  if (!out) {
    const fallbackParts = [map.category, map.customerName || map.counterparty].filter(Boolean);
    return fallbackParts.join(' - ') || 'Giao dịch ngân hàng';
  }
  return out.slice(0, 500);
}

export function extractBankSearchTokens(bankRow, extraPrefixes = []) {
  const tokens = new Set();
  const addTok = (v) => {
    const norm = normalizeToken(v);
    if (norm.length >= 4) tokens.add(norm);
  };
  addTok(bankRow?.payment_code);
  addTok(bankRow?.reference_code);
  addTok(bankRow?.provider_tx_id);

  const upperContent = String(bankRow?.content || '').toUpperCase();
  const wordMatches = upperContent.match(/[A-Z0-9][A-Z0-9_-]{3,35}/g) || [];
  for (const w of wordMatches) {
    tokens.add(w);
    const cleaned = w.replace(/[^A-Z0-9]/g, '');
    if (cleaned.length >= 4) tokens.add(cleaned);
  }

  for (const pref of extraPrefixes) {
    const p = normalizeToken(pref).replace(/[^A-Z0-9]/g, '');
    if (p.length < 2) continue;
    const re = new RegExp(`${p}[A-Z0-9_-]{2,28}`, 'g');
    const hits = upperContent.match(re) || [];
    for (const h of hits) {
      tokens.add(h);
      tokens.add(h.replace(/[^A-Z0-9]/g, ''));
    }
  }
  return tokens;
}

export async function loadCashAutomationContext() {
  await ensureCashAutoRulesInitialized();
  const [rulesRows, integrationsRows, extTxRows, draftDefaults, shopSourcesRows, shopProductsRows, visaOutRows] = await Promise.all([
    db.prepare('SELECT * FROM finance_cash_auto_rules ORDER BY priority ASC, created_at ASC').all().catch(() => []),
    db.prepare('SELECT * FROM finance_cash_web_integrations ORDER BY created_at ASC').all().catch(() => []),
    db.prepare("SELECT * FROM finance_cash_external_transactions WHERE status <> 'cancelled' ORDER BY occurred_at DESC, created_at DESC").all().catch(() => []),
    getCashDraftDefaultSettings(),
    db.prepare("SELECT * FROM shop_sources WHERE status = 'active' ORDER BY created_at ASC").all().catch(() => []),
    db.prepare("SELECT * FROM shop_source_products WHERE status = 'active' ORDER BY is_default DESC, created_at ASC").all().catch(() => []),
    db.prepare("SELECT reference_code, amount FROM tax_hub_bank_transactions WHERE LOWER(COALESCE(transfer_type, '')) = 'out' AND UPPER(COALESCE(content, '')) LIKE '%RETAILVISADN%' AND COALESCE(reference_code, '') <> ''").all().catch(() => []),
  ]);
  const retailVisaMaxByRef = new Map();
  for (const vr of visaOutRows || []) {
    const refKey = String(vr.reference_code || '').trim().toUpperCase();
    const amt = Math.round(Math.abs(Number(vr.amount || 0)));
    if (!refKey || !(amt > 0)) continue;
    if (amt > (retailVisaMaxByRef.get(refKey) || 0)) {
      retailVisaMaxByRef.set(refKey, amt);
    }
  }
  const shopProductsByShopId = new Map();
  for (const prod of shopProductsRows || []) {
    const arr = shopProductsByShopId.get(prod.shop_id) || [];
    arr.push(prod);
    shopProductsByShopId.set(prod.shop_id, arr);
  }

  const activeRules = rulesRows.filter((r) => Number(r.is_active) === 1);
  const integrationById = new Map();
  const allPrefixes = [];
  for (const row of integrationsRows) {
    const prefixes = safeJsonParse(row.payment_code_prefixes_json, []);
    const normalized = {
      ...row,
      paymentCodePrefixes: Array.isArray(prefixes) ? prefixes.map((p) => String(p || '').trim()).filter(Boolean) : [],
    };
    integrationById.set(row.id, normalized);
    if (Number(row.is_active) === 1) {
      allPrefixes.push(...normalized.paymentCodePrefixes);
    }
  }

  const extByBankTxId = new Map();
  const extByToken = new Map();
  for (const ext of extTxRows) {
    if (ext.bank_tx_id && !extByBankTxId.has(ext.bank_tx_id)) {
      extByBankTxId.set(ext.bank_tx_id, ext);
    }
    const candidateKeys = [ext.order_code, ext.external_tx_id]
      .map((k) => normalizeToken(k))
      .filter((k) => k.length >= 4);
    for (const k of candidateKeys) {
      const list = extByToken.get(k) || [];
      list.push(ext);
      extByToken.set(k, list);
      const plain = k.replace(/[^A-Z0-9]/g, '');
      if (plain.length >= 4 && plain !== k) {
        const list2 = extByToken.get(plain) || [];
        list2.push(ext);
        extByToken.set(plain, list2);
      }
    }
  }

  return {
    totalRulesCount: rulesRows.length,
    activeRules,
    integrationById,
    allPrefixes,
    extTxRows,
    extByBankTxId,
    extByToken,
    draftDefaults,
    shopSources: shopSourcesRows || [],
    shopProducts: shopProductsRows || [],
    shopProductsByShopId,
    retailVisaMaxByRef,
  };
}

export function extractRetailVisaMerchant(content = '') {
  const raw = String(content || '').trim();
  if (!/RETAILVISADN-/i.test(raw)) return '';
  const upper = raw.toUpperCase();
  if (/CONTABO/.test(upper)) return 'Contabo GmbH';
  if (/APPLE\.COM|APPLE INC/.test(upper)) return 'Apple Inc';
  if (/CLAUDE|ANTHROPIC/.test(upper)) return 'Google / Anthropic';
  if (/GOOGLE PLAY/.test(upper)) return 'Google Play';
  if (/GOOGLE CLOUD|GOOGLE WORKSPACE|GOOGLE/.test(upper)) return 'Google';
  if (/LAYER SHOPPING CART/.test(upper)) return 'Layer Shopping Cart';
  if (/OPENAI|CHATGPT/.test(upper)) return 'OpenAI';
  if (/CLOUDFLARE/.test(upper)) return 'Cloudflare Inc';
  if (/HETZNER/.test(upper)) return 'Hetzner Online GmbH';
  if (/DIGITALOCEAN/.test(upper)) return 'DigitalOcean';
  if (/VULTR/.test(upper)) return 'Vultr';
  if (/GITHUB/.test(upper)) return 'GitHub';
  if (/VERCEL/.test(upper)) return 'Vercel';
  const m = /RETAILVISADN-\d+-[\d.]+-[A-Z]{3}-\d+-([^-]+?)(?:-THE\b|$)/i.exec(raw);
  if (m && m[1]) {
    const cleaned = m[1].replace(/\bHOLD\s+ONLY\b/ig, '').replace(/\s+/g, ' ').trim();
    if (cleaned) return cleaned;
  }
  return 'Nhà cung cấp nước ngoài';
}

export function matchExternalTxForBankRow(bankRow, automationCtx) {
  if (!bankRow || !automationCtx) return null;
  const direct = automationCtx.extByBankTxId?.get(bankRow.id);
  if (direct) {
    const integration = automationCtx.integrationById?.get(direct.integration_id) || null;
    const bankAmt = Math.round(Math.abs(Number(bankRow.amount || 0)));
    const extAmt = Math.round(Math.abs(Number(direct.amount || 0)));
    const extNet = Math.round(Math.abs(Number(direct.net_amount || 0)));
    const amountMatches = bankAmt === extAmt || (extNet > 0 && bankAmt === extNet);
    return {
      extTx: direct,
      integration,
      amountMismatch: !amountMatches,
      matchedVia: 'linked_bank_tx_id',
    };
  }

  const tokens = extractBankSearchTokens(bankRow, automationCtx.allPrefixes || []);
  const bankDir = bankRow.transfer_type === 'out' ? 'out' : 'in';
  const bankAmt = Math.round(Math.abs(Number(bankRow.amount || 0)));
  const candidates = [];
  const seenIds = new Set();

  for (const tok of tokens) {
    const hits = automationCtx.extByToken?.get(tok);
    if (!hits || !hits.length) continue;
    for (const ext of hits) {
      if (seenIds.has(ext.id)) continue;
      if (ext.bank_tx_id && ext.bank_tx_id !== bankRow.id) continue;
      if ((ext.direction || 'in') !== bankDir) continue;
      if (!accountsCompatible(ext.bank_account_number, bankRow.account_number)) continue;
      seenIds.add(ext.id);
      const extAmt = Math.round(Math.abs(Number(ext.amount || 0)));
      const extNet = Math.round(Math.abs(Number(ext.net_amount || 0)));
      const exactAmount = bankAmt === extAmt || (extNet > 0 && bankAmt === extNet);
      candidates.push({ ext, exactAmount, matchedToken: tok });
    }
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => Number(b.exactAmount) - Number(a.exactAmount));
  const best = candidates[0];
  const integration = automationCtx.integrationById?.get(best.ext.integration_id) || null;
  return {
    extTx: best.ext,
    integration,
    amountMismatch: !best.exactAmount,
    matchedVia: best.exactAmount ? 'token_exact_amount' : 'token_amount_mismatch',
  };
}

export function testSingleCashAutoRule(rule, { transferType, bankAccountId, integrationId, content, counterparty, reference }) {
  if (!rule || Number(rule.is_active) !== 1) return false;
  const rType = String(rule.transfer_type || 'all');
  if (rType !== 'all' && rType !== transferType) return false;
  if (rule.bank_account_id && bankAccountId && rule.bank_account_id !== bankAccountId) return false;
  if (rule.bank_account_id && !bankAccountId) return false;
  if (rule.integration_id && integrationId && rule.integration_id !== integrationId) return false;
  if (rule.integration_id && !integrationId) return false;

  const rawKeywords = String(rule.keywords || '').trim();
  if (!rawKeywords) return true;

  const field = String(rule.match_field || 'content');
  const rawTarget = field === 'counterparty'
    ? String(counterparty || '')
    : field === 'reference'
      ? String(reference || '')
      : field === 'any'
        ? `${String(content || '')} ${String(counterparty || '')} ${String(reference || '')}`
        : String(content || '');
  const normTarget = normalizePlainVi(rawTarget);
  const mode = String(rule.match_mode || 'contains');

  if (mode === 'regex') {
    try {
      const re = new RegExp(rawKeywords, 'i');
      return re.test(rawTarget) || re.test(normTarget);
    } catch {
      return false;
    }
  }

  const terms = rawKeywords
    .split(/[,|\n;]+/)
    .map((t) => normalizePlainVi(t))
    .filter(Boolean);
  if (!terms.length) return false;

  if (mode === 'exact') {
    return terms.some((term) => normTarget === term);
  }
  if (mode === 'starts_with') {
    return terms.some((term) => normTarget.startsWith(term));
  }
  return terms.some((term) => normTarget.includes(term));
}

export function matchCashAutoRule(bankRow, counterparty, matchedBank, matchedIntegrationId, activeRules = []) {
  if (!Array.isArray(activeRules) || activeRules.length === 0) return null;
  const transferType = bankRow?.transfer_type === 'out' ? 'out' : 'in';
  const bankAccountId = String(matchedBank?.id || bankRow?.bank_account_id || '').trim();
  const content = String(bankRow?.content || '').trim();
  const reference = String(bankRow?.reference_code || bankRow?.provider_tx_id || '').trim();

  for (const rule of activeRules) {
    if (testSingleCashAutoRule(rule, {
      transferType,
      bankAccountId,
      integrationId: matchedIntegrationId || '',
      content,
      counterparty,
      reference,
    })) {
      return rule;
    }
  }
  return null;
}

export function applyCashAutomationToDraft(baseDraft, bankRow, matchedBank, accountingCtx, automationCtx, linkedEinvoice = null) {
  if (!baseDraft || !bankRow) return baseDraft;
  const isIn = bankRow.transfer_type === 'in';
  const defaults = automationCtx?.draftDefaults || DEFAULT_CASH_DRAFT_SETTINGS;
  // Giữ mã đối ứng đã cấu hình để kiểm tra khi xem trước và ghi sổ.
  // Không chọn tài khoản cùng ba chữ số đầu, ví dụ 4112 thay cho 4111.
  const incomeAccount = accountingCtx?.regime === 'TT132' && defaults.incomeCreditAccount === '131'
    ? '1311' : defaults.incomeCreditAccount || '131';
  const expenseAccount = defaults.expenseDebitAccount || '331';
  const defaultCounter = isIn ? incomeAccount : expenseAccount;
  const bankLedgerCode = isIn ? baseDraft.debitAccount : baseDraft.creditAccount;
  const bankName = String(matchedBank?.bankName || bankRow.bank_brand || 'Ngân hàng thanh toán').trim();
  const providerName = formatBankProviderLabel(bankRow.provider);

  const resolvedBaseCounterparty = String(baseDraft.detectedCounterparty || '').trim()
    || (isIn ? defaults.incomeCounterparty : defaults.expenseCounterparty);
  const buildDefaultBusiness = (category, vars = {}) => renderCashDescriptionTemplate(defaults.businessTemplate, {
    category,
    bankName,
    provider: providerName,
    date: baseDraft.date,
    amount: baseDraft.amount,
    ...vars,
  }) || category;

  const extMatch = automationCtx ? matchExternalTxForBankRow(bankRow, automationCtx) : null;
  const matchedIntegrationId = extMatch?.integration?.id || '';
  const shopMatch = isIn && automationCtx?.shopSources
    ? extractShopPaymentCodeMatch({
      paymentCode: baseDraft.paymentCode || bankRow.payment_code,
      content: bankRow.content,
      referenceCode: bankRow.reference_code,
    }, automationCtx.shopSources, automationCtx.shopProducts || [])
    : null;
  const shopForProduct = isIn
    ? (shopMatch?.shop || (baseDraft.shopId && automationCtx?.shopSources
      ? automationCtx.shopSources.find((s) => s.id === baseDraft.shopId) || null
      : null))
    : null;
  const isDirectGenericCatchAll = Boolean(
    shopMatch?.product
    && Number(shopMatch.product.is_default || 0) === 1
    && Math.round(Number(shopMatch.product.unit_price || 0)) === 0,
  );
  const directMatchedProd = (shopMatch?.product && !isDirectGenericCatchAll)
    ? {
        id: shopMatch.product.id,
        code: shopMatch.product.code || shopForProduct?.default_item_code || 'SP01',
        name: shopMatch.product.name || shopForProduct?.default_item_name || '',
        unit: shopMatch.product.unit || shopForProduct?.default_unit || 'Lần',
        unitPrice: Math.round(Number(shopMatch.product.unit_price || 0)),
        vatRate: shopMatch.product.vat_rate !== undefined && shopMatch.product.vat_rate !== null && Number.isFinite(Number(shopMatch.product.vat_rate))
          ? Number(shopMatch.product.vat_rate)
          : (Number.isFinite(Number(shopForProduct?.default_vat_rate)) ? Number(shopForProduct.default_vat_rate) : 10),
        paymentCodePrefix: String(shopMatch.product.payment_code_prefix || '').trim().toUpperCase(),
      }
    : null;
  const matchedProduct = directMatchedProd || (shopForProduct
    ? pickBestShopProductInList(
      shopForProduct,
      automationCtx?.shopProductsByShopId?.get(shopForProduct.id) || [],
      baseDraft.amount,
      `${shopMatch?.paymentCode || baseDraft.paymentCode || ''} ${bankRow.content || ''}`,
    )
    : null);
  // Skip keyword auto-rules when an issued e-invoice is already linked (so revenue invoices keep standard customer accounting)
  const canMatchKeywordRules = !linkedEinvoice || Boolean(extMatch?.extTx);
  const matchedRule = automationCtx && canMatchKeywordRules
    ? matchCashAutoRule(bankRow, resolvedBaseCounterparty, matchedBank, matchedIntegrationId, automationCtx.activeRules)
    : null;

  // Helper: apply full Phiếu Thu / Phiếu Chi voucher template fields cleanly (defaults -> integration -> rule)
  const applyVoucherExtras = (draft, integrationVd = null, ruleVd = null, tplVars = {}) => {
    const intV = integrationVd ? normalizeVoucherDefaults(integrationVd) : normalizeVoucherDefaults({});
    const ruleV = ruleVd ? normalizeVoucherDefaults(ruleVd) : normalizeVoucherDefaults({});

    const pick = (ruleVal, intVal, defVal = '') => String(ruleVal || intVal || defVal || '').trim();
    const counterpartyType = pick(ruleV.counterpartyType, intV.counterpartyType, defaults.counterpartyType);
    const counterpartyContactId = pick(ruleV.counterpartyContactId, intV.counterpartyContactId, defaults.counterpartyContactId);
    const fixedPartyName = pick(ruleV.counterpartyName, intV.counterpartyName, '');
    const nextRecipient = fixedPartyName || draft.recipientOrPayer;
    const payerTpl = pick(ruleV.payerNameTemplate, intV.payerNameTemplate, defaults.payerNameTemplate);
    const nextPayer = payerTpl
      ? renderCashDescriptionTemplate(payerTpl, { ...tplVars, counterparty: nextRecipient, customerName: nextRecipient })
      : nextRecipient;
    const nextAddress = pick(ruleV.counterpartyAddress, intV.counterpartyAddress, defaults.counterpartyAddress);
    const nextStaff = pick(ruleV.staffEmployeeCode, intV.staffEmployeeCode, defaults.staffEmployeeCode);
    const nextDept = pick(ruleV.department, intV.department, defaults.department);
    const nextStatus = pick(ruleV.defaultStatus, intV.defaultStatus, defaults.defaultStatus) || 'Đã hoàn thành';
    const nextCurrency = pick(ruleV.currency, intV.currency, defaults.currency) || 'VND';
    const nextAttachmentCount = ruleV.attachmentCount !== null
      ? ruleV.attachmentCount
      : intV.attachmentCount !== null
        ? intV.attachmentCount
        : Math.max(Number(draft.attachmentCount || 0), Number(defaults.attachmentCount || 0));

    const refTpl = pick(ruleV.referenceTemplate, intV.referenceTemplate, defaults.referenceTemplate);
    const nextReference = refTpl
      ? renderCashDescriptionTemplate(refTpl, { ...tplVars, counterparty: nextRecipient })
      : draft.reference;

    const srcDocNoteTpl = pick(ruleV.sourceDocumentNote, intV.sourceDocumentNote, defaults.sourceDocumentNote);
    const nextSourceDocumentNote = srcDocNoteTpl
      ? renderCashDescriptionTemplate(srcDocNoteTpl, { ...tplVars, counterparty: nextRecipient })
      : '';

    const noteTpl = pick(ruleV.noteTemplate, intV.noteTemplate, defaults.noteTemplate);
    const nextNote = noteTpl
      ? renderCashDescriptionTemplate(noteTpl, { ...tplVars, counterparty: nextRecipient })
      : (nextSourceDocumentNote && draft.note && !draft.note.includes(nextSourceDocumentNote)
        ? `${nextSourceDocumentNote} | ${draft.note}`
        : (draft.note || nextSourceDocumentNote));

    const bizTpl = pick(ruleV.businessTemplate, intV.businessTemplate, '');
    const nextBusiness = bizTpl
      ? renderCashDescriptionTemplate(bizTpl, { ...tplVars, counterparty: nextRecipient })
      : draft.business;

    const nextDebit = pick(ruleV.debitAccountCode, intV.debitAccountCode, draft.debitAccount);
    const nextCredit = pick(ruleV.creditAccountCode, intV.creditAccountCode, draft.creditAccount);
    const nextShopId = pick(
      ruleV.shopId,
      intV.shopId,
      matchedRule?.shop_id || extMatch?.integration?.default_shop_id || draft.shopId || shopMatch?.shop?.id || '',
    );

    return {
      ...draft,
      ...(nextShopId ? { shopId: nextShopId } : {}),
      ...(shopMatch?.paymentCode && !draft.paymentCode ? { paymentCode: shopMatch.paymentCode } : {}),
      ...(matchedProduct ? {
        matchedProductId: matchedProduct.id || '',
        matchedProductCode: matchedProduct.code || '',
        matchedProductName: matchedProduct.name || '',
        matchedProductUnit: matchedProduct.unit || '',
        matchedProductVatRate: matchedProduct.vatRate,
      } : {}),
      ...(counterpartyType ? { counterpartyType } : {}),
      ...(counterpartyContactId ? { counterpartyContactId } : {}),
      recipientOrPayer: nextRecipient,
      payerName: nextPayer,
      counterpartyAddress: nextAddress,
      staffEmployeeCode: nextStaff,
      department: nextDept,
      status: nextStatus,
      currency: nextCurrency,
      attachmentCount: nextAttachmentCount,
      reference: nextReference,
      ...(nextSourceDocumentNote ? { sourceDocumentNote: nextSourceDocumentNote } : {}),
      note: nextNote,
      business: nextBusiness,
      debitAccount: nextDebit,
      creditAccount: nextCredit,
    };
  };

  // Priority 1: Matched external web transaction (and optionally refined by rule)
  if (extMatch?.extTx) {
    const ext = extMatch.extTx;
    const integration = extMatch.integration;
    const integrationVd = safeJsonParse(integration?.voucher_defaults_json, {});
    const ruleVd = safeJsonParse(matchedRule?.voucher_defaults_json, {});
    let customerName = String(ext.customer_name || '').trim() || resolvedBaseCounterparty;
    if (matchedRule?.counterparty_template) {
      customerName = renderCashDescriptionTemplate(matchedRule.counterparty_template, {
        counterparty: customerName,
        customerName,
        bankName,
        integrationName: integration?.name || ext.integration_code || '',
      });
    }
    const category = String(
      matchedRule?.category
      || ext.suggested_category
      || (isIn ? integration?.default_income_category : integration?.default_expense_category)
      || (isIn ? defaults.incomeCategory : defaults.expenseCategory),
    ).trim();

    const counterCode = matchedRule?.counter_account_code
      || (isIn ? integration?.default_income_credit_account : integration?.default_expense_debit_account)
      || defaultCounter;

    const tpl = matchedRule?.description_template
      || integration?.description_template
      || '{{category}} - {{customerName}} ({{orderCode}})';
    const tplVars = {
      category,
      counterparty: customerName,
      customerName,
      orderCode: ext.order_code || ext.external_tx_id || baseDraft.paymentCode || '',
      serviceName: ext.service_name || '',
      integrationName: integration?.name || ext.integration_code || '',
      bankName,
      provider: providerName,
      description: ext.description || '',
      content: bankRow.content || '',
      amount: baseDraft.amount,
      date: baseDraft.date,
    };
    const renderedDesc = ext.description && !matchedRule?.description_template && !integration?.description_template
      ? String(ext.description).trim()
      : renderCashDescriptionTemplate(tpl, tplVars);

    const skipAutoDraft = Boolean(
      Number(matchedRule?.skip_einvoice_draft) === 1
      || Number(integration?.skip_einvoice_draft) === 1,
    );
    const autoPostToCash = Boolean(
      Number(matchedRule?.auto_post_to_cash) === 1
      || Number(integration?.auto_post_to_cash) === 1,
    );

    return applyVoucherExtras({
      ...baseDraft,
      category,
      recipientOrPayer: customerName,
      payerName: customerName,
      description: renderedDesc,
      debitAccount: isIn ? bankLedgerCode : counterCode,
      creditAccount: isIn ? counterCode : bankLedgerCode,
      reference: String(ext.order_code || ext.external_tx_id || baseDraft.reference || '').trim(),
      business: `Tích hợp web: ${integration?.name || ext.integration_code || 'Web ngoài'}`,
      skipAutoDraftEInvoice: skipAutoDraft,
      autoPostToCash,
      matchedBy: 'external_web',
      matchedRuleId: matchedRule?.id || '',
      matchedRuleName: matchedRule?.name || '',
      externalTxId: ext.id,
      externalRefTxId: ext.external_tx_id,
      externalOrderCode: ext.order_code || ext.external_tx_id,
      externalIntegrationId: integration?.id || ext.integration_id,
      externalIntegrationName: integration?.name || ext.integration_code || 'Web tích hợp',
      externalServiceName: ext.service_name || '',
      externalCustomerName: ext.customer_name || '',
      externalAmountMismatch: Boolean(extMatch.amountMismatch),
    }, integrationVd, ruleVd, tplVars);
  }

  // Priority 2: Revenue Source Payment Code Pattern (Cấu trúc mã thanh toán của Nguồn thu)
  if (isIn && shopMatch?.shop && !matchedRule) {
    const matchedShopObj = shopMatch.shop;
    const isMarketplaceEscrow = String(matchedShopObj.channel_type || '').trim().toLowerCase() === 'marketplace';
    const customerName = String(matchedShopObj.default_buyer_name || '').trim() || resolvedBaseCounterparty;
    const productLabel = matchedProduct?.name || matchedShopObj.default_item_name || matchedShopObj.name;
    const category = isMarketplaceEscrow
      ? `Thu hộ tiền nạp ví sàn TMĐT ${matchedShopObj.name || 'KiShop'}`
      : 'Thu tiền bán hàng';
    const counterCode = isMarketplaceEscrow
      ? '3388'
      : (matchedShopObj.default_receivable_account || incomeAccount);
    const tplVars = {
      category,
      counterparty: customerName,
      customerName,
      orderCode: shopMatch.paymentCode || baseDraft.paymentCode || baseDraft.referenceCode || '',
      serviceName: productLabel,
      bankName,
      provider: providerName,
      content: bankRow.content || '',
      amount: baseDraft.amount,
      date: baseDraft.date,
    };
    const renderedDesc = isMarketplaceEscrow
      ? `Thu hộ tiền nạp ví sàn TMĐT ${matchedShopObj.name || 'KiShop'}${shopMatch.paymentCode ? ` (${shopMatch.paymentCode})` : ''}`
      : (productLabel
        ? `Thu tiền bán ${productLabel}${shopMatch.paymentCode ? ` (${shopMatch.paymentCode})` : ''}`
        : `${category} - ${matchedShopObj.name}${shopMatch.paymentCode ? ` (${shopMatch.paymentCode})` : ''}`);

    return applyVoucherExtras({
      ...baseDraft,
      shopId: matchedShopObj.id,
      shopCode: matchedShopObj.code || '',
      shopName: matchedShopObj.name || '',
      paymentCode: shopMatch.paymentCode || baseDraft.paymentCode,
      reference: baseDraft.reference || shopMatch.paymentCode,
      category,
      recipientOrPayer: customerName,
      payerName: customerName,
      description: renderedDesc,
      business: isMarketplaceEscrow ? 'Thu hộ tiền nạp ví sàn TMĐT (TK 3388)' : buildDefaultBusiness(category, tplVars),
      debitAccount: bankLedgerCode,
      creditAccount: counterCode,
      skipAutoDraftEInvoice: isMarketplaceEscrow,
      autoPostToCash: true,
      matchedBy: isMarketplaceEscrow ? 'marketplace_escrow' : 'shop_payment_code',
      matchedRuleId: '',
      matchedRuleName: `Mẫu mã TT: ${matchedProduct?.code || matchedShopObj.code}${matchedProduct?.paymentCodePrefix || matchedShopObj.payment_code_prefix ? ` (${matchedProduct?.paymentCodePrefix || matchedShopObj.payment_code_prefix})` : ''}`,
      externalTxId: '',
      externalOrderCode: shopMatch.paymentCode || '',
      externalIntegrationId: '',
      externalIntegrationName: '',
      externalServiceName: productLabel || '',
      externalCustomerName: customerName,
      externalAmountMismatch: false,
    }, null, null, tplVars);
  }

  // Priority 2b: Outgoing International Card (RetailVISADN) & same-reference Visa FX bank fee
  if (!isIn && !matchedRule && /RETAILVISADN-/i.test(String(bankRow.content || ''))) {
    const refKey = String(bankRow.reference_code || '').trim().toUpperCase();
    const siblingMax = (refKey && automationCtx?.retailVisaMaxByRef?.get(refKey)) || 0;
    const isCardFxFee = siblingMax > baseDraft.amount
      && siblingMax >= baseDraft.amount * 15
      && (baseDraft.amount / siblingMax) <= 0.07;
    const validCodes = accountingCtx?.validCodeSet;
    const feeDebit = (!validCodes?.size || validCodes.has('6427'))
      ? '6427'
      : (validCodes.has('6425') ? '6425' : defaultCounter);
    const merchantName = extractRetailVisaMerchant(bankRow.content) || resolvedBaseCounterparty;
    const category = isCardFxFee
      ? 'Phí ngân hàng / phí chuyển đổi ngoại tệ thẻ Visa'
      : 'Chi phí phần mềm dịch vụ nước ngoài';
    const counterparty = isCardFxFee ? bankName : merchantName;
    const renderedDesc = isCardFxFee
      ? `Phí giao dịch ngoại tệ thẻ Visa (${refKey || merchantName})`
      : `Chi phí phần mềm dịch vụ nước ngoài - ${merchantName}${refKey ? ` (${refKey})` : ''}`;
    const tplVars = {
      category,
      counterparty,
      customerName: counterparty,
      orderCode: refKey || baseDraft.referenceCode || '',
      bankName,
      provider: providerName,
      content: bankRow.content || '',
      amount: baseDraft.amount,
      date: baseDraft.date,
    };
    return applyVoucherExtras({
      ...baseDraft,
      category,
      recipientOrPayer: counterparty,
      payerName: counterparty,
      description: renderedDesc,
      business: isCardFxFee ? 'Phí ngân hàng / phí giao dịch thẻ ngoại tệ' : 'Chi phí dịch vụ nhà cung cấp nước ngoài',
      debitAccount: feeDebit,
      creditAccount: bankLedgerCode,
      skipAutoDraftEInvoice: true,
      autoPostToCash: true,
      matchedBy: isCardFxFee ? 'visa_fx_fee' : 'foreign_card_payment',
      matchedRuleId: '',
      matchedRuleName: isCardFxFee ? 'Phí chuyển đổi ngoại tệ thẻ Visa' : `Thanh toán thẻ quốc tế (${merchantName})`,
      externalTxId: '',
      externalOrderCode: '',
      externalIntegrationId: '',
      externalIntegrationName: '',
      externalServiceName: '',
      externalCustomerName: '',
      externalAmountMismatch: false,
    }, null, null, tplVars);
  }

  // Priority 3: Intermediary settlement (configurable category & counter account in defaults)
  if (isIn && bankRow.reconcile_status === 'intermediary_settlement') {
    const category = defaults.intermediaryCategory;
    const counterCode = defaults.intermediaryCreditAccount || '1388';
    const tplVars = {
      category,
      counterparty: resolvedBaseCounterparty,
      customerName: resolvedBaseCounterparty,
      orderCode: baseDraft.paymentCode || baseDraft.referenceCode || '',
      bankName,
      provider: providerName,
      content: bankRow.content || '',
      amount: baseDraft.amount,
      date: baseDraft.date,
    };
    const renderedDesc = renderCashDescriptionTemplate(defaults.intermediaryDescriptionTemplate, tplVars);
    return applyVoucherExtras({
      ...baseDraft,
      category,
      recipientOrPayer: resolvedBaseCounterparty,
      payerName: resolvedBaseCounterparty,
      description: renderedDesc,
      business: buildDefaultBusiness(category, tplVars),
      debitAccount: bankLedgerCode,
      creditAccount: counterCode,
      skipAutoDraftEInvoice: true,
      autoPostToCash: false,
      matchedBy: 'default',
      matchedRuleId: '',
      matchedRuleName: '',
      externalTxId: '',
      externalOrderCode: '',
      externalIntegrationId: '',
      externalIntegrationName: '',
      externalServiceName: '',
      externalCustomerName: '',
      externalAmountMismatch: false,
    }, null, null, tplVars);
  }

  // Priority 3: User-configured auto-rule in finance_cash_auto_rules
  if (matchedRule) {
    const ruleVd = safeJsonParse(matchedRule.voucher_defaults_json, {});
    const category = String(matchedRule.category || (isIn ? defaults.incomeCategory : defaults.expenseCategory)).trim();
    const counterparty = matchedRule.counterparty_template
      ? renderCashDescriptionTemplate(matchedRule.counterparty_template, {
        category,
        counterparty: resolvedBaseCounterparty,
        customerName: resolvedBaseCounterparty,
        bankName,
        provider: providerName,
      })
      : resolvedBaseCounterparty;
    const counterCode = matchedRule.counter_account_code || defaultCounter;
    const tplVars = {
      category,
      counterparty,
      customerName: counterparty,
      orderCode: baseDraft.paymentCode || baseDraft.referenceCode || '',
      serviceName: '',
      integrationName: '',
      bankName,
      provider: providerName,
      description: baseDraft.description || '',
      content: bankRow.content || '',
      amount: baseDraft.amount,
      date: baseDraft.date,
    };
    const renderedDesc = renderCashDescriptionTemplate(matchedRule.description_template || '{{category}} - {{counterparty}}', tplVars);

    return applyVoucherExtras({
      ...baseDraft,
      category,
      recipientOrPayer: counterparty,
      payerName: counterparty,
      description: renderedDesc,
      business: buildDefaultBusiness(category, tplVars),
      debitAccount: isIn ? bankLedgerCode : counterCode,
      creditAccount: isIn ? counterCode : bankLedgerCode,
      skipAutoDraftEInvoice: Number(matchedRule.skip_einvoice_draft) === 1,
      autoPostToCash: Number(matchedRule.auto_post_to_cash) === 1,
      matchedBy: 'auto_rule',
      matchedRuleId: matchedRule.id,
      matchedRuleName: matchedRule.name,
      externalTxId: '',
      externalOrderCode: '',
      externalIntegrationId: '',
      externalIntegrationName: '',
      externalServiceName: '',
      externalCustomerName: '',
      externalAmountMismatch: false,
    }, null, ruleVd, tplVars);
  }

  // Priority 4: User-configurable default fallback settings (zero hidden hardcoded keyword guesses)
  const fallbackCategory = isIn ? defaults.incomeCategory : defaults.expenseCategory;
  const fallbackTpl = isIn ? defaults.incomeDescriptionTemplate : defaults.expenseDescriptionTemplate;
  const fallbackVars = {
    category: fallbackCategory,
    counterparty: resolvedBaseCounterparty,
    customerName: resolvedBaseCounterparty,
    orderCode: baseDraft.paymentCode || baseDraft.referenceCode || '',
    bankName,
    provider: providerName,
    content: bankRow.content || '',
    amount: baseDraft.amount,
    date: baseDraft.date,
  };
  const fallbackDesc = renderCashDescriptionTemplate(fallbackTpl, fallbackVars);

  return applyVoucherExtras({
    ...baseDraft,
    category: fallbackCategory,
    recipientOrPayer: resolvedBaseCounterparty,
    payerName: resolvedBaseCounterparty,
    description: fallbackDesc,
    business: buildDefaultBusiness(fallbackCategory, fallbackVars),
    debitAccount: isIn ? bankLedgerCode : defaultCounter,
    creditAccount: isIn ? defaultCounter : bankLedgerCode,
    skipAutoDraftEInvoice: false,
    autoPostToCash: false,
    matchedBy: 'default',
    matchedRuleId: '',
    matchedRuleName: '',
    externalTxId: '',
    externalOrderCode: '',
    externalIntegrationId: '',
    externalIntegrationName: '',
    externalServiceName: '',
    externalCustomerName: '',
    externalAmountMismatch: false,
  }, null, null, fallbackVars);
}

export async function reconcileExternalTransactions({
  integrationId = '',
  bankTxIds = null,
  postBankTxFn = null,
  autoPostOverride = null,
  actorId = '',
  actorName = 'Tự động tích hợp Web',
} = {}) {
  const ts = nowIso();
  const integrations = await db.prepare('SELECT * FROM finance_cash_web_integrations').all().catch(() => []);
  const integrationMap = new Map(integrations.map((i) => [i.id, {
    ...i,
    paymentCodePrefixes: safeJsonParse(i.payment_code_prefixes_json, []),
  }]));

  const extWhere = ["status = 'paid'"];
  const extParams = [];
  if (integrationId) {
    extWhere.push('integration_id = ?');
    extParams.push(integrationId);
  }
  const extRows = await db.prepare(`SELECT * FROM finance_cash_external_transactions WHERE ${extWhere.join(' AND ')} ORDER BY occurred_at ASC, created_at ASC`).all(...extParams);

  if (!extRows.length) {
    return { scanned: 0, matchedBank: 0, amountMismatch: 0, postedCash: 0, alreadyPosted: 0, unmatched: 0 };
  }

  const allBankRows = await db.prepare('SELECT * FROM tax_hub_bank_transactions ORDER BY transaction_date ASC, created_at ASC').all();
  const bankRowById = new Map(allBankRows.map((b) => [b.id, b]));
  const cashByBankTxId = await loadBankCashVouchers(db);

  const allPrefixes = [];
  for (const integ of integrationMap.values()) {
    if (Array.isArray(integ.paymentCodePrefixes)) allPrefixes.push(...integ.paymentCodePrefixes);
  }

  const bankIdsFilterSet = Array.isArray(bankTxIds) && bankTxIds.length > 0 ? new Set(bankTxIds) : null;
  const candidateBankRows = bankIdsFilterSet
    ? allBankRows.filter((b) => bankIdsFilterSet.has(b.id))
    : allBankRows;

  const bankByToken = new Map();
  for (const b of candidateBankRows) {
    const tokens = extractBankSearchTokens(b, allPrefixes);
    for (const tok of tokens) {
      const list = bankByToken.get(tok) || [];
      list.push(b);
      bankByToken.set(tok, list);
    }
  }

  const claimedBankIds = new Set(
    extRows
      .filter((e) => e.bank_tx_id && (!bankIdsFilterSet || bankIdsFilterSet.has(e.bank_tx_id)))
      .map((e) => e.bank_tx_id),
  );

  let matchedBank = 0;
  let amountMismatch = 0;
  let postedCash = 0;
  let alreadyPosted = 0;
  let unmatched = 0;

  for (const ext of extRows) {
    const integration = integrationMap.get(ext.integration_id) || null;
    let matchedBankRow = ext.bank_tx_id ? bankRowById.get(ext.bank_tx_id) || null : null;

    if (!matchedBankRow) {
      const keys = [ext.order_code, ext.external_tx_id]
        .map((k) => normalizeToken(k))
        .filter((k) => k.length >= 4);
      const searchKeys = new Set(keys);
      for (const k of keys) {
        const plain = k.replace(/[^A-Z0-9]/g, '');
        if (plain.length >= 4) searchKeys.add(plain);
      }

      const extDir = ext.direction === 'out' ? 'out' : 'in';
      const extAmt = Math.round(Math.abs(Number(ext.amount || 0)));
      const extNet = Math.round(Math.abs(Number(ext.net_amount || 0)));
      const hits = [];
      const seenBank = new Set();

      for (const key of searchKeys) {
        const rows = bankByToken.get(key) || [];
        for (const b of rows) {
          if (seenBank.has(b.id) || claimedBankIds.has(b.id)) continue;
          if ((b.transfer_type || 'in') !== extDir) continue;
          if (!accountsCompatible(ext.bank_account_number, b.account_number)) continue;
          seenBank.add(b.id);
          const bAmt = Math.round(Math.abs(Number(b.amount || 0)));
          const exactAmount = bAmt === extAmt || (extNet > 0 && bAmt === extNet);
          hits.push({ bankRow: b, exactAmount });
        }
      }

      if (hits.length > 0) {
        hits.sort((a, b) => Number(b.exactAmount) - Number(a.exactAmount));
        matchedBankRow = hits[0].bankRow;
        claimedBankIds.add(matchedBankRow.id);
      }
    }

    if (!matchedBankRow) {
      unmatched += 1;
      continue;
    }

    const bAmt = Math.round(Math.abs(Number(matchedBankRow.amount || 0)));
    const extAmt = Math.round(Math.abs(Number(ext.amount || 0)));
    const extNet = Math.round(Math.abs(Number(ext.net_amount || 0)));
    const exactAmount = bAmt === extAmt || (extNet > 0 && bAmt === extNet);

    const existingCash = cashByBankTxId.get(matchedBankRow.id) || null;
    if (existingCash) {
      alreadyPosted += 1;
      if (ext.reconcile_status !== 'posted_cash' || ext.bank_tx_id !== matchedBankRow.id || ext.cash_transaction_id !== existingCash.id) {
        await db.prepare(`
          UPDATE finance_cash_external_transactions
          SET bank_tx_id = ?, cash_transaction_id = ?, reconcile_status = 'posted_cash', updated_at = ?
          WHERE id = ?
        `).run(matchedBankRow.id, existingCash.id, ts, ext.id);
      }
      continue;
    }

    const nextStatus = exactAmount ? 'matched_bank' : 'amount_mismatch';
    if (ext.bank_tx_id !== matchedBankRow.id || ext.reconcile_status !== nextStatus) {
      await db.prepare(`
        UPDATE finance_cash_external_transactions
        SET bank_tx_id = ?, reconcile_status = ?, updated_at = ?
        WHERE id = ?
      `).run(matchedBankRow.id, nextStatus, ts, ext.id);
    }

    if (!exactAmount) {
      amountMismatch += 1;
      continue;
    }

    matchedBank += 1;

    const shouldAutoPost = typeof autoPostOverride === 'boolean'
      ? autoPostOverride
      : Number(integration?.auto_post_to_cash) === 1;

    if (shouldAutoPost && typeof postBankTxFn === 'function') {
      const postRes = await postBankTxFn(matchedBankRow, actorId, {
        actorName,
        preferredBankAccountId: integration?.default_bank_account_id || matchedBankRow.bank_account_id || '',
        autoCreateDraftEInvoice: Number(integration?.skip_einvoice_draft) !== 1,
      });
      if (postRes?.ok && postRes.id) {
        cashByBankTxId.set(matchedBankRow.id, { id: postRes.id, code: postRes.code });
        await db.prepare(`
          UPDATE finance_cash_external_transactions
          SET bank_tx_id = ?, cash_transaction_id = ?, reconcile_status = 'posted_cash', updated_at = ?
          WHERE id = ?
        `).run(matchedBankRow.id, postRes.id, nowIso(), ext.id);
        postedCash += 1;
      }
    }
  }

  return {
    scanned: extRows.length,
    matchedBank,
    amountMismatch,
    postedCash,
    alreadyPosted,
    unmatched,
  };
}

function daysBetweenIso(d1, d2) {
  const t1 = Date.parse(String(d1 || '').slice(0, 10));
  const t2 = Date.parse(String(d2 || '').slice(0, 10));
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 9999;
  return Math.abs(Math.round((t1 - t2) / 86400000));
}

export async function computeCashBankReconciliationAlerts() {
  const [cashBankRows, bankTxRows, extTxRows, integrations] = await Promise.all([
    db.prepare(`
      SELECT id, code, transaction_type, source, category, amount, transaction_date, counterparty,
             account_name, status, reference, source_document, source_account_id, note, created_at
      FROM finance_cash_transactions
      WHERE source = 'bank' AND status <> 'Đã hủy'
      ORDER BY transaction_date DESC, created_at DESC
    `).all().catch(() => []),
    db.prepare(`
      SELECT id, bank_account_id, provider, provider_tx_id, bank_brand, account_number,
             transaction_date, transfer_type, amount, reference_code, payment_code, content
      FROM tax_hub_bank_transactions
      ORDER BY transaction_date DESC
    `).all().catch(() => []),
    db.prepare(`
      SELECT *
      FROM finance_cash_external_transactions
      WHERE status = 'paid'
      ORDER BY occurred_at DESC, created_at DESC
    `).all().catch(() => []),
    db.prepare('SELECT id, code, name, website_url FROM finance_cash_web_integrations').all().catch(() => []),
  ]);

  const integrationMap = new Map(integrations.map((i) => [i.id, i]));
  const bankById = new Map(bankTxRows.map((b) => [b.id, b]));
  const usedBankIds = new Set();

  const nonLinkedCash = [];
  const cashWithoutBankStatement = [];

  for (const cash of cashBankRows) {
    const srcDoc = String(cash.source_document || '').trim();
    if (srcDoc.startsWith('bank-tx:')) {
      const bankTxId = srcDoc.slice('bank-tx:'.length).trim();
      if (bankById.has(bankTxId)) {
        usedBankIds.add(bankTxId);
        continue;
      }
      cashWithoutBankStatement.push({
        id: cash.id,
        code: cash.code,
        transactionType: cash.transaction_type,
        category: cash.category,
        amount: Math.round(Number(cash.amount || 0)),
        transactionDate: String(cash.transaction_date || '').slice(0, 10),
        counterparty: cash.counterparty || '',
        accountName: cash.account_name || '',
        sourceAccountId: cash.source_account_id || '',
        status: cash.status,
        reference: cash.reference || '',
        sourceDocument: srcDoc,
        reason: 'Bản ghi sao kê gốc đã bị xóa hoặc không tồn tại trên sao kê ngân hàng.',
      });
      continue;
    }
    nonLinkedCash.push(cash);
  }

  const availableBankRows = bankTxRows.filter((b) => !usedBankIds.has(b.id));
  const consumedFallbackBankIds = new Set();

  for (const cash of nonLinkedCash) {
    const expectedDir = cash.transaction_type === 'Chi' ? 'out' : 'in';
    const expectedAmt = Math.round(Math.abs(Number(cash.amount || 0)));
    const cashDate = String(cash.transaction_date || '').slice(0, 10);
    const cashRef = normalizeToken(cash.reference);

    let matched = null;
    if (cashRef.length >= 4) {
      matched = availableBankRows.find((b) => {
        if (consumedFallbackBankIds.has(b.id)) return false;
        if (b.transfer_type !== expectedDir) return false;
        if (Math.round(Math.abs(Number(b.amount || 0))) !== expectedAmt) return false;
        const pCode = normalizeToken(b.payment_code);
        const rCode = normalizeToken(b.reference_code);
        const provId = normalizeToken(b.provider_tx_id);
        const contentUp = String(b.content || '').toUpperCase();
        return pCode === cashRef || rCode === cashRef || provId === cashRef || contentUp.includes(cashRef);
      }) || null;
    }

    if (!matched) {
      matched = availableBankRows.find((b) => {
        if (consumedFallbackBankIds.has(b.id)) return false;
        if (b.transfer_type !== expectedDir) return false;
        if (Math.round(Math.abs(Number(b.amount || 0))) !== expectedAmt) return false;
        if (cash.source_account_id && b.bank_account_id && cash.source_account_id !== b.bank_account_id) return false;
        return daysBetweenIso(cashDate, b.transaction_date) <= 1;
      }) || null;
    }

    if (matched) {
      consumedFallbackBankIds.add(matched.id);
      continue;
    }

    cashWithoutBankStatement.push({
      id: cash.id,
      code: cash.code,
      transactionType: cash.transaction_type,
      category: cash.category,
      amount: expectedAmt,
      transactionDate: cashDate,
      counterparty: cash.counterparty || '',
      accountName: cash.account_name || '',
      sourceAccountId: cash.source_account_id || '',
      status: cash.status,
      reference: cash.reference || '',
      sourceDocument: String(cash.source_document || ''),
      reason: 'Phiếu thu chi ngân hàng đã lập trên Sổ Thu chi nhưng chưa tìm thấy giao dịch tương ứng trên sao kê ngân hàng.',
    });
  }

  const externalWithoutBankStatement = [];
  const amountMismatches = [];
  const bankMatchedPendingCash = [];

  for (const ext of extTxRows) {
    const integ = integrationMap.get(ext.integration_id);
    const linkedBank = ext.bank_tx_id ? bankById.get(ext.bank_tx_id) || null : null;
    const item = {
      id: ext.id,
      integrationId: ext.integration_id,
      integrationCode: ext.integration_code || integ?.code || '',
      integrationName: integ?.name || ext.integration_code || 'Web tích hợp',
      externalTxId: ext.external_tx_id,
      orderCode: ext.order_code || ext.external_tx_id,
      direction: ext.direction || 'in',
      amount: Math.round(Number(ext.amount || 0)),
      netAmount: Math.round(Number(ext.net_amount || 0)),
      occurredAt: String(ext.occurred_at || ext.created_at || ''),
      customerName: ext.customer_name || '',
      serviceName: ext.service_name || '',
      description: ext.description || '',
      bankAccountNumber: ext.bank_account_number || '',
      reconcileStatus: ext.reconcile_status,
      bankTxId: ext.bank_tx_id || '',
      bankAmount: linkedBank ? Math.round(Number(linkedBank.amount || 0)) : null,
      bankDate: linkedBank ? String(linkedBank.transaction_date || '') : '',
    };

    if (ext.reconcile_status === 'unmatched' || !linkedBank) {
      externalWithoutBankStatement.push({
        ...item,
        reason: 'Web tích hợp đã báo giao dịch thành công nhưng chưa có giao dịch khớp trên sao kê ngân hàng.',
      });
    } else if (ext.reconcile_status === 'amount_mismatch') {
      amountMismatches.push({
        ...item,
        reason: `Số tiền trên web (${item.amount.toLocaleString('vi-VN')} đ) lệch với sao kê ngân hàng (${(item.bankAmount || 0).toLocaleString('vi-VN')} đ).`,
      });
    } else if (ext.reconcile_status === 'matched_bank') {
      bankMatchedPendingCash.push(item);
    }
  }

  const cashWithoutBankTotalVnd = cashWithoutBankStatement.reduce((sum, x) => sum + Number(x.amount || 0), 0);
  const externalWithoutBankTotalVnd = externalWithoutBankStatement.reduce((sum, x) => sum + Number(x.amount || 0), 0);

  return {
    summary: {
      totalAlerts: cashWithoutBankStatement.length + externalWithoutBankStatement.length + amountMismatches.length,
      cashWithoutBankCount: cashWithoutBankStatement.length,
      cashWithoutBankTotalVnd,
      externalWithoutBankCount: externalWithoutBankStatement.length,
      externalWithoutBankTotalVnd,
      amountMismatchCount: amountMismatches.length,
      bankMatchedPendingCashCount: bankMatchedPendingCash.length,
    },
    cashWithoutBankStatement: cashWithoutBankStatement.slice(0, 200),
    externalWithoutBankStatement: externalWithoutBankStatement.slice(0, 200),
    amountMismatches: amountMismatches.slice(0, 100),
    bankMatchedPendingCash: bankMatchedPendingCash.slice(0, 100),
  };
}
