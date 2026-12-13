// Dong co quy tac tu dong dien dien giai, doi chieu giao dich web tich hop va canh bao sao ke ngan hang.
import db from './db.mjs';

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

function pickValidCode(validCodeSet, candidates, fallback) {
  if (validCodeSet && validCodeSet.size > 0) {
    for (const c of candidates) {
      const code = String(c || '').trim();
      if (!code) continue;
      if (validCodeSet.has(code)) return code;
      // Check parent or sibling leaf matching the same 3-digit account group before falling back
      const prefix = code.slice(0, 3);
      if (prefix.length === 3) {
        if (validCodeSet.has(prefix)) return prefix;
        const byPrefix = [...validCodeSet].find((item) => item.startsWith(prefix));
        if (byPrefix) return byPrefix;
      }
    }
  }
  return fallback;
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
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: true,
    autoPostToCash: false,
    priority: 20,
  },
  {
    name: 'Thu xác nhận liên kết ví hoặc tài khoản thanh toán',
    transferType: 'in',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'xac nhan ky hop dong, xac nhan lien ket, nhap so tien vao',
    category: 'Thu xác nhận liên kết tài khoản thanh toán',
    counterAccountCode: '3388',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: true,
    autoPostToCash: false,
    priority: 30,
  },
  {
    name: 'Thu chuyển khoản nội bộ hoặc chủ sở hữu nộp tạm',
    transferType: 'in',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'chuyen khoan noi bo, nop tam, dev test',
    category: 'Thu chuyển khoản nội bộ hoặc chủ sở hữu nộp tạm',
    counterAccountCode: '3388',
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
    keywords: 'sepay, nangcap, mang fpt, internet, fpt, vnpt, viettel, cloud, hosting, vps, inet',
    category: 'Chi phí dịch vụ phần mềm và viễn thông',
    counterAccountCode: '6427',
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
    keywords: 'linh kien, thiet bi, shopee, tiki, lazada',
    category: 'Chi mua công cụ dụng cụ và linh kiện',
    counterAccountCode: '153',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: false,
    autoPostToCash: false,
    priority: 70,
  },
]);

export function renderCashDescriptionTemplate(template, vars = {}) {
  const rawTpl = String(template || '').trim() || '{{category}} - {{counterparty}}';
  const map = {
    category: String(vars.category || '').trim(),
    counterparty: String(vars.counterparty || '').trim(),
    customerName: String(vars.customerName || vars.counterparty || '').trim(),
    orderCode: String(vars.orderCode || '').trim(),
    serviceName: String(vars.serviceName || '').trim(),
    integrationName: String(vars.integrationName || '').trim(),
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
  const [rulesRows, integrationsRows, extTxRows] = await Promise.all([
    db.prepare('SELECT * FROM finance_cash_auto_rules ORDER BY priority ASC, created_at ASC').all().catch(() => []),
    db.prepare('SELECT * FROM finance_cash_web_integrations ORDER BY created_at ASC').all().catch(() => []),
    db.prepare("SELECT * FROM finance_cash_external_transactions WHERE status <> 'cancelled' ORDER BY occurred_at DESC, created_at DESC").all().catch(() => []),
  ]);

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
  };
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

export function testSingleCashAutoRule(rule, { transferType, bankAccountId, integrationId, content, counterparty }) {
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
    : field === 'any'
      ? `${String(content || '')} ${String(counterparty || '')}`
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

  for (const rule of activeRules) {
    if (testSingleCashAutoRule(rule, {
      transferType,
      bankAccountId,
      integrationId: matchedIntegrationId || '',
      content,
      counterparty,
    })) {
      return rule;
    }
  }
  return null;
}

export function applyCashAutomationToDraft(baseDraft, bankRow, matchedBank, accountingCtx, automationCtx, linkedEinvoice = null) {
  if (!baseDraft || !bankRow) return baseDraft;
  const isIn = bankRow.transfer_type === 'in';
  const validSet = accountingCtx?.validCodeSet;
  const bankLedgerCode = isIn ? baseDraft.debitAccount : baseDraft.creditAccount;

  const extMatch = automationCtx ? matchExternalTxForBankRow(bankRow, automationCtx) : null;
  const matchedIntegrationId = extMatch?.integration?.id || '';
  const matchedRule = automationCtx
    ? matchCashAutoRule(bankRow, baseDraft.recipientOrPayer, matchedBank, matchedIntegrationId, automationCtx.activeRules)
    : null;

  // Priority 1: Matched external web transaction (and optionally refined by rule)
  if (extMatch?.extTx) {
    const ext = extMatch.extTx;
    const integration = extMatch.integration;
    const customerName = String(ext.customer_name || '').trim() || baseDraft.recipientOrPayer;
    const category = String(
      matchedRule?.category
      || ext.suggested_category
      || (isIn ? integration?.default_income_category : integration?.default_expense_category)
      || baseDraft.category,
    ).trim();

    const defaultCounter = isIn
      ? (matchedRule?.counter_account_code || integration?.default_income_credit_account || '131')
      : (matchedRule?.counter_account_code || integration?.default_expense_debit_account || '331');
    const counterCode = pickValidCode(validSet, [defaultCounter, isIn ? '131' : '331'], isIn ? '131' : '331');

    const tpl = matchedRule?.description_template
      || integration?.description_template
      || '{{category}} - {{customerName}} ({{orderCode}})';
    const renderedDesc = ext.description && !matchedRule?.description_template && !integration?.description_template
      ? String(ext.description).trim()
      : renderCashDescriptionTemplate(tpl, {
        category,
        counterparty: customerName,
        customerName,
        orderCode: ext.order_code || ext.external_tx_id || baseDraft.paymentCode || '',
        serviceName: ext.service_name || '',
        integrationName: integration?.name || ext.integration_code || '',
        description: ext.description || '',
        content: bankRow.content || '',
        amount: baseDraft.amount,
        date: baseDraft.date,
      });

    const skipAutoDraft = Boolean(
      Number(matchedRule?.skip_einvoice_draft) === 1
      || Number(integration?.skip_einvoice_draft) === 1,
    );
    const autoPostToCash = Boolean(
      Number(matchedRule?.auto_post_to_cash) === 1
      || Number(integration?.auto_post_to_cash) === 1,
    );

    return {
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
    };
  }

  // Priority 2: User-configured auto-rule in finance_cash_auto_rules
  if (matchedRule) {
    const category = String(matchedRule.category || baseDraft.category).trim();
    const counterCode = matchedRule.counter_account_code
      ? pickValidCode(validSet, [matchedRule.counter_account_code, isIn ? '131' : '331'], isIn ? '131' : '331')
      : (isIn ? baseDraft.creditAccount : baseDraft.debitAccount);
    const renderedDesc = renderCashDescriptionTemplate(matchedRule.description_template || '{{category}} - {{counterparty}}', {
      category,
      counterparty: baseDraft.recipientOrPayer,
      customerName: baseDraft.recipientOrPayer,
      orderCode: baseDraft.paymentCode || baseDraft.referenceCode || '',
      serviceName: '',
      integrationName: '',
      description: baseDraft.description || '',
      content: bankRow.content || '',
      amount: baseDraft.amount,
      date: baseDraft.date,
    });

    return {
      ...baseDraft,
      category,
      description: renderedDesc,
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
    };
  }

  // Priority 3: If user has created custom rules (totalRulesCount > 0) and NONE matched,
  // use clean neutral default instead of hidden built-in regex guesses, so user edits take full effect.
  if (automationCtx && automationCtx.totalRulesCount > 0 && bankRow.reconcile_status !== 'intermediary_settlement') {
    const neutralCategory = isIn ? 'Thu tiền gửi ngân hàng' : 'Chi tiền gửi ngân hàng';
    const neutralCounter = isIn
      ? pickValidCode(validSet, ['131', '1311', '511', '91111'], '131')
      : pickValidCode(validSet, ['331', '6427', '6422', '3318'], '331');
    return {
      ...baseDraft,
      category: neutralCategory,
      description: `${neutralCategory} - ${baseDraft.recipientOrPayer}`,
      debitAccount: isIn ? bankLedgerCode : neutralCounter,
      creditAccount: isIn ? neutralCounter : bankLedgerCode,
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
    };
  }

  // Built-in safe fallback (only when user has not configured custom rules yet)
  return {
    ...baseDraft,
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
  };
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
  const postedCashRows = await db.prepare("SELECT id, code, source_document FROM finance_cash_transactions WHERE source_document LIKE 'bank-tx:%' AND status <> 'Đã hủy'").all();
  const cashByBankTxId = new Map(postedCashRows.map((c) => [String(c.source_document || '').replace(/^bank-tx:/, ''), c]));

  // Build token -> bank rows lookup for fast exact matching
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

  // Pass 1: link all bank-tx:<id> cash vouchers to existing bank statements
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
      // source_document points to a bank transaction that no longer exists in bank statements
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

  // Pass 2: for manually created bank cash vouchers, try matching against remaining bank statement rows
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

  // Pass 3: external web transactions paid but not on bank statement / amount mismatch / pending cash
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
