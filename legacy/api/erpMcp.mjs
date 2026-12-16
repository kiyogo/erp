import crypto from 'node:crypto';
import db from './db.mjs';
import { decryptSecretStrict } from './crypto.mjs';
import { computeThreeWayVatReconciliation, computeVatClosingNetting } from './vatClosingAndReconcile.mjs';
import { DEFAULT_VOUCHER_NUMBERING_RULES, mergeVoucherNumberingRules } from './voucherControlEngine.mjs';
import { STAT_DIMENSIONS, DEFAULT_TRANSACTION_CODES, computeDimensionProfitLossReport } from './accountingDimensionsAndCodes.mjs';
import { computeLoanMaturitySplit, evaluateCustomerCreditLimit } from './tradeAndLoanDepthEngine.mjs';
import { mergeFxRates, scanCatalogCodeIssues } from './fxAndCatalogCodeEngine.mjs';
import { computeElevenPointAuditReport, scanRiskySupplierExposure } from './misaGapP1Engine.mjs';
import {
  runWorkspaceReview,
  findAssetCandidatesFromFinance,
  verifyWalletOrBankBalance,
  getReviewPage,
  getReviewFindingDetail,
  compareReviewSnapshots,
  VICO_REVIEW_GROUPS,
} from './vicoReview.mjs';
import {
  createExtendedMcpTools,
  selectMcpToolsForPrompt,
  compactToolForLlm,
  compactValueForLlm,
} from './erpMcpExtended.mjs';
import { getEntityLinks, suggestLinks } from './documentLinksEngine.mjs';
import { listContextualAlerts } from './contextualAlertsEngine.mjs';
import { computeShopReport, getUserAllowedShopSet } from './shopSourcesEngine.mjs';

export { selectMcpToolsForPrompt, compactToolForLlm, compactValueForLlm };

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

function tryDecryptBankAccount(val) {
  const s = String(val || '');
  if (!s) return '';
  try {
    return decryptSecretStrict(s, 'finance');
  } catch {
    return s;
  }
}

function tryDecryptProfileField(val) {
  const s = String(val || '');
  if (!s) return '';
  if (!s.startsWith('ENC:')) return s;
  for (const domain of ['profile', 'employee']) {
    try {
      return decryptSecretStrict(s, domain);
    } catch {}
  }
  return '';
}

function normalizeText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

function matchesSearchTokens(haystack, search) {
  const needle = normalizeText(search);
  if (!needle) return true;
  const normalizedHay = normalizeText(haystack);
  if (normalizedHay.includes(needle)) return true;
  const tokens = needle.split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((tok) => normalizedHay.includes(tok));
}

function parseSearchVndAmount(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const cleaned = s.replace(/^[+-]\s*/, '').replace(/\s*(đ|d|vnd)$/i, '').trim();
  if (!cleaned || /[-/]/.test(cleaned)) return null;
  // Handle Vietnamese shorthand like "450k", "1.5tr", "2,5 triệu"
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

// Strict JSON-schema LLM callers often pass 0 for unset optional numeric filters (amount/minAmount/maxAmount).
// Treat <= 0 / empty / NaN as "no filter" so queries never silently return 0 rows.
function parseOptionalPositiveAmount(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

const VALID_MEMORY_CATEGORIES = new Set(['preference', 'business_rule', 'entity_fact', 'workflow', 'correction']);

function normalizeMemoryKey(rawKey, fallbackContent = '') {
  const base = normalizeText(rawKey || fallbackContent)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  return base || `mem_${crypto.randomUUID().slice(0, 8)}`;
}

export async function listAgentMemories(ownerId, { category = '', search = '', limit = 60 } = {}) {
  if (!ownerId) return [];
  const rows = await db.prepare(
    'SELECT * FROM ai_agent_memories WHERE owner_id = ? ORDER BY confidence DESC, use_count DESC, updated_at DESC LIMIT 200',
  ).all(ownerId).catch(() => []);
  const cat = String(category || '').trim().toLowerCase();
  const q = String(search || '').trim();
  const filtered = rows.filter((r) => {
    if (cat && cat !== 'all' && String(r.category || '').toLowerCase() !== cat) return false;
    if (q && !matchesSearchTokens(`${r.category || ''} ${r.memory_key || ''} ${r.content || ''}`, q)) return false;
    return true;
  });
  const cap = Math.min(200, Math.max(1, Number(limit || 60)));
  return filtered.slice(0, cap).map((r) => ({
    id: r.id,
    category: r.category || 'business_rule',
    memoryKey: r.memory_key || '',
    content: r.content || '',
    confidence: Number(r.confidence || 85),
    sourceSessionId: r.source_session_id || '',
    useCount: Number(r.use_count || 0),
    lastUsedAt: r.last_used_at || '',
    createdAt: r.created_at || '',
    updatedAt: r.updated_at || '',
  }));
}

export async function upsertAgentMemory(ownerId, { category = 'business_rule', memoryKey = '', content = '', confidence = 90, sourceSessionId = '' } = {}) {
  const cleanContent = String(content || '').trim().slice(0, 600);
  if (!ownerId || !cleanContent) throw new Error('Thiếu nội dung cần ghi nhớ.');
  const cat = VALID_MEMORY_CATEGORIES.has(String(category || '').trim()) ? String(category).trim() : 'business_rule';
  const normKey = normalizeMemoryKey(memoryKey, cleanContent);
  const conf = Math.min(100, Math.max(10, Math.round(Number(confidence || 90))));
  const ts = nowIso();

  const existing = await db.prepare(
    'SELECT * FROM ai_agent_memories WHERE owner_id = ? AND memory_key = ? LIMIT 1',
  ).get(ownerId, normKey).catch(() => null);

  if (existing) {
    const nextConf = Math.max(Number(existing.confidence || 80), conf);
    await db.prepare(`
      UPDATE ai_agent_memories
      SET category = ?, content = ?, confidence = ?, source_session_id = ?, updated_at = ?
      WHERE id = ?
    `).run(cat, cleanContent, nextConf, sourceSessionId || existing.source_session_id || '', ts, existing.id);
    return {
      id: existing.id,
      updated: true,
      category: cat,
      memoryKey: normKey,
      content: cleanContent,
      confidence: nextConf,
      updatedAt: ts,
    };
  }

  // Also check near-duplicate by normalized content
  const allRows = await db.prepare('SELECT id, content, confidence FROM ai_agent_memories WHERE owner_id = ?').all(ownerId).catch(() => []);
  const normContent = normalizeText(cleanContent);
  const dup = allRows.find((r) => normalizeText(r.content) === normContent);
  if (dup) {
    const nextConf = Math.min(100, Math.max(Number(dup.confidence || 80), conf) + 2);
    await db.prepare('UPDATE ai_agent_memories SET category = ?, confidence = ?, updated_at = ? WHERE id = ?')
      .run(cat, nextConf, ts, dup.id);
    return { id: dup.id, updated: true, category: cat, memoryKey: normKey, content: cleanContent, confidence: nextConf, updatedAt: ts };
  }

  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO ai_agent_memories (id, owner_id, category, memory_key, content, confidence, source_session_id, use_count, last_used_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)
  `).run(id, ownerId, cat, normKey, cleanContent, conf, String(sourceSessionId || ''), ts, ts);
  return {
    id,
    updated: false,
    category: cat,
    memoryKey: normKey,
    content: cleanContent,
    confidence: conf,
    createdAt: ts,
    updatedAt: ts,
  };
}

export async function deleteAgentMemory(ownerId, id) {
  if (!ownerId || !id) return false;
  const res = await db.prepare('DELETE FROM ai_agent_memories WHERE id = ? AND owner_id = ?').run(String(id), ownerId);
  return (res.changes || 0) > 0;
}

export async function touchAgentMemoriesUsed(ownerId, ids = []) {
  if (!ownerId || !Array.isArray(ids) || !ids.length) return;
  const ts = nowIso();
  for (const id of ids.slice(0, 40)) {
    await db.prepare('UPDATE ai_agent_memories SET use_count = use_count + 1, last_used_at = ? WHERE id = ? AND owner_id = ?')
      .run(ts, id, ownerId).catch(() => {});
  }
}

function extractPaymentTokenFromText(paymentCode, content) {
  const direct = String(paymentCode || '').trim().toUpperCase();
  if (direct && direct.length >= 6) return direct;
  const text = String(content || '').toUpperCase();
  const mCode = /(?:MÃ|MA)\s+([A-Z0-9]{6,20})\b/.exec(text);
  if (mCode) return mCode[1];
  const ordCode = /\b((?:ORD|DH|INV|NAP)[A-Z0-9]{4,20})\b/.exec(text);
  if (ordCode) return ordCode[1];
  return '';
}

function parseCardTopupMeta(content) {
  const text = String(content || '');
  if (!/nạp\s*thẻ|nap\s*the|mệnh\s*giá|menh\s*gia/i.test(text)) return null;
  const faceMatch = /m[ệe]nh\s*gi[áa]\s*([\d.,]+)\s*[đd]?/i.exec(text);
  const feeMatch = /ph[íi]\s*([\d.,]+)\s*%/i.exec(text);
  const faceValueVnd = faceMatch ? Number(faceMatch[1].replace(/[.,]/g, '')) : null;
  const feePercent = feeMatch ? Number(feeMatch[1].replace(',', '.')) : null;
  return {
    faceValueVnd: Number.isFinite(faceValueVnd) && faceValueVnd > 0 ? Math.round(faceValueVnd) : null,
    feePercent: Number.isFinite(feePercent) ? feePercent : null,
  };
}

async function computeUnpostedBankForensicAudit({ bankAccountId = '' } = {}) {
  const [bankRows, allBankTxs, postedCashRows, einvoiceRows] = await Promise.all([
    db.prepare('SELECT id, bank_name, account_number, account_holder, ledger_account_code, opening_balance, status, provider FROM finance_bank_accounts ORDER BY bank_name, id').all(),
    db.prepare('SELECT * FROM tax_hub_bank_transactions ORDER BY transaction_date DESC, created_at DESC').all(),
    db.prepare("SELECT source_document FROM finance_cash_transactions WHERE source_document LIKE 'bank-tx:%' AND status <> 'Đã hủy'").all(),
    db.prepare("SELECT id, invoice_number, invoice_series, reference_code, external_id, total_amount, issued_date, status, bank_tx_id, cash_transaction_id FROM tax_hub_einvoices WHERE status NOT IN ('cancelled', 'voided_draft')").all(),
  ]);

  const accounts = bankRows.map((r) => {
    const accountNumber = tryDecryptBankAccount(r.account_number);
    return {
      id: r.id,
      bankName: r.bank_name || '',
      accountNumber,
      accountHolder: r.account_holder || '',
      ledgerAccountCode: r.ledger_account_code || '112',
      status: r.status || 'Đang hoạt động',
      provider: r.provider || 'manual',
      normAcc: normalizeBankKey(accountNumber),
      digits: accountNumber.replace(/\D/g, ''),
      displayName: `${r.bank_name || 'Ngân hàng'} (${accountNumber || r.id})`,
    };
  });

  let targetAccounts = accounts;
  if (bankAccountId) {
    const resolved = await resolveBankAccountForMcp(bankAccountId);
    if (!resolved) {
      return {
        error: `Không tìm thấy tài khoản ngân hàng "${bankAccountId}".`,
        availableAccounts: accounts.map((a) => ({ id: a.id, displayName: a.displayName })),
      };
    }
    targetAccounts = accounts.filter((a) => a.id === resolved.id);
  }

  const postedIds = new Set(postedCashRows.map((c) => String(c.source_document || '').replace(/^bank-tx:/, '')));
  const invByBankTxId = new Map();
  const invByToken = new Map();
  for (const inv of einvoiceRows) {
    if (inv.bank_tx_id && (!invByBankTxId.has(inv.bank_tx_id) || inv.status === 'issued')) {
      invByBankTxId.set(inv.bank_tx_id, inv);
    }
    const rawTokens = `${inv.reference_code || ''} ${inv.external_id || ''}`.toUpperCase().split(/[^A-Z0-9]+/);
    for (const tok of rawTokens) {
      if (tok.length >= 6 && (!invByToken.has(tok) || inv.status === 'issued')) {
        invByToken.set(tok, inv);
      }
    }
  }

  const matchAccount = (tx) => {
    const txBankId = String(tx.bank_account_id || '').trim();
    if (txBankId) return targetAccounts.find((a) => a.id === txBankId) || null;
    const txNorm = normalizeBankKey(tx.account_number);
    if (!txNorm) return null;
    return targetAccounts.find((a) => a.normAcc === txNorm) || null;
  };

  const accountStatsMap = new Map(targetAccounts.map((a) => [a.id, {
    id: a.id,
    displayName: a.displayName,
    bankName: a.bankName,
    accountNumber: a.accountNumber,
    ledgerAccountCode: a.ledgerAccountCode,
    unpostedCount: 0,
    inCount: 0,
    inVnd: 0,
    outCount: 0,
    outVnd: 0,
    cleanSalesCount: 0,
    cleanSalesVnd: 0,
    cardTopupCount: 0,
    cardTopupNetVnd: 0,
    cardTopupGrossVnd: 0,
    cardTopupFeeVnd: 0,
    matchedIssuedInvoiceCount: 0,
    nonRevenueCount: 0,
    nonRevenueVnd: 0,
    expenseCount: 0,
    expenseVnd: 0,
    needsVerifyCount: 0,
    needsVerifyVnd: 0,
  }]));

  const nonRevenueInflows = [];
  const expenses = [];
  const needsManualVerify = [];
  const matchedIssuedInvoices = [];
  const cleanSalesSample = [];
  let totalUnposted = 0;
  let totalInCount = 0;
  let totalInVnd = 0;
  let totalOutCount = 0;
  let totalOutVnd = 0;

  for (const tx of allBankTxs) {
    if (postedIds.has(tx.id)) continue;
    const acc = matchAccount(tx);
    if (!acc) continue;
    const stat = accountStatsMap.get(acc.id);
    if (!stat) continue;

    const raw = safeJsonParse(tx.raw_json, {});
    const amount = Math.round(Math.abs(Number(tx.amount ?? raw.transferAmount ?? raw.amount ?? 0)));
    const isIn = tx.transfer_type === 'in';
    const content = String(tx.content || '').trim();
    const contentPlain = normalizeText(content);
    const counterparty = String(raw.counterAccountName || raw.counterparty || raw.senderName || raw.receiverName || '').trim();
    const date = String(tx.transaction_date || '').trim();
    const payToken = extractPaymentTokenFromText(tx.payment_code, content);
    const cardMeta = parseCardTopupMeta(content);
    const linkedInv = invByBankTxId.get(tx.id) || (payToken ? invByToken.get(payToken) : null) || null;

    totalUnposted += 1;
    stat.unpostedCount += 1;
    if (isIn) {
      totalInCount += 1;
      totalInVnd += amount;
      stat.inCount += 1;
      stat.inVnd += amount;
    } else {
      totalOutCount += 1;
      totalOutVnd += amount;
      stat.outCount += 1;
      stat.outVnd += amount;
    }

    if (linkedInv && linkedInv.status === 'issued') {
      stat.matchedIssuedInvoiceCount += 1;
      const invTotal = Math.round(Number(linkedInv.total_amount || 0));
      const diffVnd = invTotal - amount;
      if (matchedIssuedInvoices.length < 25) {
        matchedIssuedInvoices.push({
          bankTxId: tx.id,
          account: acc.displayName,
          date,
          paymentCode: payToken,
          bankAmountVnd: amount,
          invoiceNumber: linkedInv.invoice_number || linkedInv.reference_code,
          invoiceTotalVnd: invTotal,
          diffVnd,
          invoiceHasCashVoucher: Boolean(linkedInv.cash_transaction_id),
          reason: cardMeta && diffVnd > 0
            ? `Khớp hóa đơn đã xuất (chênh ${diffVnd.toLocaleString('vi-VN')} đ là phí gạch thẻ ${cardMeta.feePercent ?? '?'}% từ mệnh giá ${(cardMeta.faceValueVnd || invTotal).toLocaleString('vi-VN')} đ)`
            : diffVnd === 0
              ? 'Đã xuất hóa đơn nhưng giao dịch ngân hàng chưa ghi vào Sổ Thu chi'
              : `Khớp mã hóa đơn nhưng lệch ${diffVnd.toLocaleString('vi-VN')} đ so với tiền hóa đơn`,
        });
      }
    }

    if (!isIn) {
      stat.expenseCount += 1;
      stat.expenseVnd += amount;
      const isSoftware = /(inet|sep\d+|sepay|cloud|hosting|vps|ten mien|domain|internet|fpt|vnpt|viettel)/i.test(`${contentPlain} ${normalizeText(counterparty)}`);
      const isPrepaidDeposit = /nap\s*quy/i.test(contentPlain);
      expenses.push({
        bankTxId: tx.id,
        account: acc.displayName,
        date,
        amount,
        counterparty: counterparty || 'Chưa rõ người nhận',
        reference: tx.reference_code || '',
        content: content.slice(0, 180),
        suggestedCategory: isPrepaidDeposit
          ? 'Trả trước nhà cung cấp / Nạp quỹ dịch vụ (TK 331 hoặc 6427)'
          : isSoftware
            ? 'Chi phí dịch vụ phần mềm và viễn thông (TK 6427)'
            : 'Chi tiền gửi ngân hàng (TK 331 / 642)',
      });
      continue;
    }

    // Inflows classification
    if (
      tx.reconcile_status === 'intermediary_settlement'
      || /gop\s*von|von\s*gop/.test(contentPlain)
      || /lai\s*tien\s*gui|tra\s*lai/.test(contentPlain)
      || /xac\s*nhan\s*ky\s*hop\s*dong|xac\s*nhan\s*lien\s*ket|nhap\s*so\s*tien\s*vao/.test(contentPlain)
      || /dev\s*test/.test(contentPlain)
      || (/nguyen\s*duc\s*dai\s*son/.test(contentPlain) && !payToken)
    ) {
      stat.nonRevenueCount += 1;
      stat.nonRevenueVnd += amount;
      let suggestedCategory = 'Thu khác không phải doanh thu (TK 3388)';
      let suggestedCreditAccount = '3388';
      if (/gop\s*von|von\s*gop/.test(contentPlain)) {
        suggestedCategory = 'Nhận vốn góp của chủ sở hữu';
        suggestedCreditAccount = '41111';
      } else if (/lai\s*tien\s*gui|tra\s*lai/.test(contentPlain)) {
        suggestedCategory = 'Thu lãi tiền gửi ngân hàng';
        suggestedCreditAccount = '515';
      } else if (/xac\s*nhan|nhap\s*so\s*tien\s*vao/.test(contentPlain)) {
        suggestedCategory = 'Thu xác nhận liên kết tài khoản thanh toán';
        suggestedCreditAccount = '3388';
      } else if (tx.reconcile_status === 'intermediary_settlement') {
        suggestedCategory = 'Rút tiền từ ví trung gian';
        suggestedCreditAccount = '1388';
      }
      nonRevenueInflows.push({
        bankTxId: tx.id,
        account: acc.displayName,
        date,
        amount,
        counterparty: counterparty || 'Chưa rõ người gửi',
        reference: tx.reference_code || '',
        content: content.slice(0, 180),
        suggestedCategory,
        suggestedCreditAccount,
        note: 'Không phải doanh thu bán hàng; ghi sổ với skipAutoDraftEInvoice=true để không xuất hóa đơn.',
      });
      continue;
    }

    if (cardMeta || normalizeText(acc.bankName).includes('thesieure')) {
      stat.cardTopupCount += 1;
      stat.cardTopupNetVnd += amount;
      const gross = cardMeta?.faceValueVnd || (linkedInv ? Math.round(Number(linkedInv.total_amount || 0)) : amount);
      stat.cardTopupGrossVnd += gross;
      stat.cardTopupFeeVnd += Math.max(0, gross - amount);
      continue;
    }

    if (payToken) {
      stat.cleanSalesCount += 1;
      stat.cleanSalesVnd += amount;
      if (cleanSalesSample.length < 5) {
        cleanSalesSample.push({
          bankTxId: tx.id,
          account: acc.displayName,
          date,
          amount,
          paymentCode: payToken,
          counterparty: counterparty || 'Khách hàng chuyển khoản',
          hasIssuedInvoice: Boolean(linkedInv && linkedInv.status === 'issued'),
        });
      }
      continue;
    }

    stat.needsVerifyCount += 1;
    stat.needsVerifyVnd += amount;
    if (needsManualVerify.length < 25) {
      needsManualVerify.push({
        bankTxId: tx.id,
        account: acc.displayName,
        date,
        amount,
        counterparty: counterparty || 'Chưa rõ người gửi',
        reference: tx.reference_code || '',
        content: content.slice(0, 180),
        reason: 'Tiền vào không có mã giao dịch hoặc mã đơn hàng, cần kiểm tra xem là doanh thu bán hàng hay khoản thu khác',
      });
    }
  }

  return {
    totals: {
      totalUnposted,
      totalInCount,
      totalInVnd,
      totalOutCount,
      totalOutVnd,
    },
    accounts: Array.from(accountStatsMap.values()).filter((a) => a.unpostedCount > 0 || !bankAccountId),
    highlights: {
      nonRevenueInflowsCount: nonRevenueInflows.length,
      nonRevenueInflows,
      expensesCount: expenses.length,
      expenses,
      needsManualVerifyCount: Array.from(accountStatsMap.values()).reduce((s, a) => s + a.needsVerifyCount, 0),
      needsManualVerify,
      matchedIssuedInvoicesCount: Array.from(accountStatsMap.values()).reduce((s, a) => s + a.matchedIssuedInvoiceCount, 0),
      matchedIssuedInvoices,
      cleanSalesSample,
    },
  };
}

function normalizeBankKey(val) {
  return String(val || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

async function resolveBankAccountForMcp(selector) {
  const raw = String(selector || '').trim();
  if (!raw) return null;
  const rows = await db.prepare('SELECT id, bank_name, account_number, account_holder, status FROM finance_bank_accounts ORDER BY updated_at DESC').all();
  const accounts = rows.map((r) => {
    const accountNumber = tryDecryptBankAccount(r.account_number);
    return {
      id: r.id,
      bankName: r.bank_name || '',
      accountNumber,
      accountHolder: r.account_holder || '',
      status: r.status || '',
      normAcc: normalizeBankKey(accountNumber),
      digits: accountNumber.replace(/\D/g, ''),
      displayName: `${r.bank_name || 'Ngân hàng'} (${accountNumber || r.id})`,
    };
  });
  const active = accounts.filter((a) => a.status === 'Đang hoạt động');
  const ordered = active.length ? [...active, ...accounts.filter((a) => a.status !== 'Đang hoạt động')] : accounts;

  const byId = ordered.find((a) => a.id === raw);
  if (byId) return byId;

  const norm = normalizeBankKey(raw);
  const plain = normalizeText(raw);
  const byAcc = ordered.find((a) => a.normAcc && a.normAcc === norm);
  if (byAcc) return byAcc;

  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 6) {
    const byDigits = ordered.find((a) => a.digits && (a.digits === digits || a.digits.endsWith(digits) || digits.endsWith(a.digits)));
    if (byDigits) return byDigits;
  }

  const byExactName = ordered.find((a) => (
    normalizeText(a.bankName) === plain
    || normalizeText(a.displayName) === plain
    || normalizeBankKey(a.bankName) === norm
  ));
  if (byExactName) return byExactName;

  const partial = ordered.filter((a) => normalizeText(`${a.bankName} ${a.accountNumber} ${a.accountHolder}`).includes(plain));
  if (partial.length === 1) return partial[0];
  return null;
}

const NON_REVENUE_CASH_IN_PATTERNS = [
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
  'vay',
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

const NON_REVENUE_CREDIT_PREFIXES = ['411', '515', '341', '112', '111', '141', '333', '3388', '3386', '1388'];

function isNonRevenueCashInCategory(category, creditAccount = '', note = '') {
  const credit = String(creditAccount || '').trim();
  if (credit && NON_REVENUE_CREDIT_PREFIXES.some((p) => credit.startsWith(p))) {
    return true;
  }
  const norm = normalizeText(category);
  if (norm && NON_REVENUE_CASH_IN_PATTERNS.some((kw) => norm.includes(kw))) {
    return true;
  }
  const noteNorm = normalizeText(note);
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

async function computeBankBalancesSnapshot() {
  const [bankRows, cashRows, bankTxRows] = await Promise.all([
    db.prepare('SELECT * FROM finance_bank_accounts ORDER BY updated_at DESC').all(),
    db.prepare(`
      SELECT source, source_account_id, account_name, transaction_type,
             COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total
      FROM finance_cash_transactions
      WHERE status = 'Đã hoàn thành'
      GROUP BY source, source_account_id, account_name, transaction_type
    `).all(),
    db.prepare(`
      SELECT bank_account_id, account_number, transfer_type,
             COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total,
             MAX(transaction_date) AS latest_date
      FROM tax_hub_bank_transactions
      GROUP BY bank_account_id, account_number, transfer_type
    `).all(),
  ]);

  const accounts = bankRows.map((r) => {
    const accountNumber = tryDecryptBankAccount(r.account_number);
    const openingBalance = Number(r.opening_balance || 0);
    const aliases = new Set([
      r.id,
      accountNumber,
      `${r.bank_name} (${accountNumber})`,
      `${r.bank_name} - ${accountNumber} (VND)`,
      r.bank_name,
    ].filter(Boolean));

    let cashInCount = 0;
    let cashInTotalVnd = 0;
    let cashOutCount = 0;
    let cashOutTotalVnd = 0;
    for (const c of cashRows) {
      if (c.source !== 'bank') continue;
      const matched = (c.source_account_id && c.source_account_id === r.id)
        || (!c.source_account_id && aliases.has(c.account_name));
      if (!matched) continue;
      if (c.transaction_type === 'Thu') {
        cashInCount += Number(c.cnt || 0);
        cashInTotalVnd += Number(c.total || 0);
      } else if (c.transaction_type === 'Chi') {
        cashOutCount += Number(c.cnt || 0);
        cashOutTotalVnd += Number(c.total || 0);
      }
    }

    let bankInCount = 0;
    let bankInTotalVnd = 0;
    let bankOutCount = 0;
    let bankOutTotalVnd = 0;
    let latestTxDate = '';
    const normAcc = String(accountNumber || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const bt of bankTxRows) {
      const btBankId = String(bt.bank_account_id || '').trim();
      const btAccNorm = String(bt.account_number || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const matched = btBankId
        ? btBankId === r.id
        : (Boolean(normAcc) && btAccNorm === normAcc);
      if (!matched) continue;
      if (bt.latest_date && (!latestTxDate || String(bt.latest_date) > latestTxDate)) {
        latestTxDate = String(bt.latest_date);
      }
      if (bt.transfer_type === 'in') {
        bankInCount += Number(bt.cnt || 0);
        bankInTotalVnd += Number(bt.total || 0);
      } else if (bt.transfer_type === 'out') {
        bankOutCount += Number(bt.cnt || 0);
        bankOutTotalVnd += Number(bt.total || 0);
      }
    }

    const cashLedgerBalanceVnd = openingBalance + cashInTotalVnd - cashOutTotalVnd;
    const bankStatementBalanceVnd = openingBalance + bankInTotalVnd - bankOutTotalVnd;
    const unpostedInCount = Math.max(0, bankInCount - cashInCount);
    const unpostedInTotalVnd = bankInTotalVnd - cashInTotalVnd;
    const unpostedOutCount = Math.max(0, bankOutCount - cashOutCount);
    const unpostedOutTotalVnd = bankOutTotalVnd - cashOutTotalVnd;

    return {
      id: r.id,
      bankName: r.bank_name,
      accountNumber,
      accountHolder: r.account_holder,
      provider: r.provider || 'manual',
      ledgerAccountCode: r.ledger_account_code,
      openingBalance,
      cashLedger: {
        inCount: cashInCount,
        inTotalVnd: cashInTotalVnd,
        outCount: cashOutCount,
        outTotalVnd: cashOutTotalVnd,
        balanceVnd: cashLedgerBalanceVnd,
      },
      bankStatement: {
        inCount: bankInCount,
        inTotalVnd: bankInTotalVnd,
        outCount: bankOutCount,
        outTotalVnd: bankOutTotalVnd,
        balanceVnd: bankStatementBalanceVnd,
        latestTransactionDate: latestTxDate,
      },
      unpostedDifference: {
        inCount: unpostedInCount,
        inTotalVnd: unpostedInTotalVnd,
        outCount: unpostedOutCount,
        outTotalVnd: unpostedOutTotalVnd,
        netVnd: bankStatementBalanceVnd - cashLedgerBalanceVnd,
      },
      status: r.status,
      owningUnit: r.owning_unit || '',
    };
  });

  let pettyIn = 0;
  let pettyOut = 0;
  for (const c of cashRows) {
    if (c.source !== 'petty') continue;
    if (c.transaction_type === 'Thu') pettyIn += Number(c.total || 0);
    else if (c.transaction_type === 'Chi') pettyOut += Number(c.total || 0);
  }
  const pettyCashBalanceVnd = pettyIn - pettyOut;

  return {
    total: accounts.length,
    accounts,
    pettyCash: {
      inTotalVnd: pettyIn,
      outTotalVnd: pettyOut,
      balanceVnd: pettyCashBalanceVnd,
    },
    totals: {
      cashLedgerTotalVnd: accounts.reduce((s, a) => s + a.cashLedger.balanceVnd, 0) + pettyCashBalanceVnd,
      bankStatementTotalVnd: accounts.reduce((s, a) => s + a.bankStatement.balanceVnd, 0) + pettyCashBalanceVnd,
      unpostedNetDiffVnd: accounts.reduce((s, a) => s + a.unpostedDifference.netVnd, 0),
    },
  };
}

async function computeEInvoiceReconciliationSummary() {
  const [einvoiceRows, cashInRows, bankInRow] = await Promise.all([
    db.prepare(`
      SELECT id, environment, app_code, invoice_series, invoice_number, reference_code,
             cqt_code, issued_date, subtotal_amount, vat_rate, vat_amount, total_amount,
             status, last_error, bank_tx_id, cash_transaction_id, buyer_json
      FROM tax_hub_einvoices
      ORDER BY issued_date DESC, created_at DESC
    `).all(),
    db.prepare(`
      SELECT ct.id, ct.category, ct.amount, ct.transaction_date, ct.journal_lines_json, ct.note,
             CASE WHEN EXISTS (
               SELECT 1 FROM tax_hub_einvoices e
               WHERE e.cash_transaction_id = ct.id AND e.status = 'issued'
             ) THEN 1 ELSE 0 END AS has_issued_einvoice
      FROM finance_cash_transactions ct
      WHERE ct.transaction_type = 'Thu' AND ct.status <> 'Đã hủy'
    `).all(),
    db.prepare(`
      SELECT COUNT(*) AS total_cnt,
             COALESCE(SUM(bt.amount), 0) AS total_amount,
             SUM(CASE WHEN EXISTS (
               SELECT 1 FROM tax_hub_einvoices e
               WHERE e.bank_tx_id = bt.id AND e.status = 'issued'
             ) THEN 1 ELSE 0 END) AS invoiced_cnt
      FROM tax_hub_bank_transactions bt
      WHERE bt.transfer_type = 'in'
    `).get(),
  ]);

  const statusCounts = {};
  const vatRateBreakdownMap = new Map();
  let issuedCount = 0;
  let issuedTotalVnd = 0;
  let draftCount = 0;
  let failedCount = 0;
  let mathMismatchCount = 0;
  let missingCqtCount = 0;
  let missingInvoiceNumberCount = 0;
  const issuedMissingCash = [];
  const mathMismatchSample = [];

  for (const r of einvoiceRows) {
    const st = String(r.status || 'unknown');
    statusCounts[st] = (statusCounts[st] || 0) + 1;
    const subtotal = Number(r.subtotal_amount || 0);
    const vatRate = Number(r.vat_rate ?? 0);
    const vatAmount = Number(r.vat_amount || 0);
    const totalAmount = Number(r.total_amount || 0);
    const mathDelta = Math.abs((subtotal + vatAmount) - totalAmount);
    if (st === 'draft') draftCount += 1;
    if (st === 'failed') failedCount += 1;
    if (st === 'issued') {
      issuedCount += 1;
      issuedTotalVnd += totalAmount;
      const rateKey = `${vatRate}%`;
      const bucket = vatRateBreakdownMap.get(rateKey) || { vatRate, count: 0, subtotalVnd: 0, vatVnd: 0, totalVnd: 0 };
      bucket.count += 1;
      bucket.subtotalVnd += subtotal;
      bucket.vatVnd += vatAmount;
      bucket.totalVnd += totalAmount;
      vatRateBreakdownMap.set(rateKey, bucket);

      if (!r.cqt_code) missingCqtCount += 1;
      if (!r.invoice_number) missingInvoiceNumberCount += 1;
      if (mathDelta > 1) {
        mathMismatchCount += 1;
        if (mathMismatchSample.length < 15) {
          mathMismatchSample.push({
            id: r.id,
            invoiceNumber: r.invoice_number,
            issuedDate: r.issued_date,
            subtotal,
            vatRate,
            vatAmount,
            totalAmount,
            mathDelta,
          });
        }
      }
      if (!r.cash_transaction_id) {
        const buyer = safeJsonParse(r.buyer_json, {});
        issuedMissingCash.push({
          id: r.id,
          invoiceNumber: r.invoice_number,
          issuedDate: r.issued_date,
          totalAmount,
          vatRate,
          cqtCode: r.cqt_code || '',
          buyerName: String(buyer.name || buyer.buyerName || '').trim(),
          buyerEmail: String(buyer.email || '').trim(),
        });
      }
    }
  }

  let cashInTotalCount = 0;
  let cashInTotalVnd = 0;
  let cashRevenueCount = 0;
  let cashRevenueTotalVnd = 0;
  let cashRevenueInvoicedCount = 0;
  let cashRevenueUninvoicedCount = 0;
  let cashRevenueUninvoicedTotalVnd = 0;
  let nonRevenueCashInCount = 0;
  let nonRevenueCashInTotalVnd = 0;

  for (const ct of cashInRows) {
    const amt = Number(ct.amount || 0);
    const lines = safeJsonParse(ct.journal_lines_json, []);
    const firstLine = Array.isArray(lines) && lines[0] ? lines[0] : {};
    const creditAcc = String(firstLine.creditAccount || firstLine.credit_account || '').trim();
    cashInTotalCount += 1;
    cashInTotalVnd += amt;
    if (isNonRevenueCashInCategory(ct.category, creditAcc, ct.note)) {
      nonRevenueCashInCount += 1;
      nonRevenueCashInTotalVnd += amt;
    } else {
      cashRevenueCount += 1;
      cashRevenueTotalVnd += amt;
      if (Number(ct.has_issued_einvoice || 0) === 1) {
        cashRevenueInvoicedCount += 1;
      } else {
        cashRevenueUninvoicedCount += 1;
        cashRevenueUninvoicedTotalVnd += amt;
      }
    }
  }

  const bankInTotalCount = Number(bankInRow?.total_cnt || 0);
  const bankInTotalVnd = Number(bankInRow?.total_amount || 0);
  const bankInInvoicedCount = Number(bankInRow?.invoiced_cnt || 0);
  const bankInUninvoicedCount = Math.max(0, bankInTotalCount - bankInInvoicedCount);
  const unpostedBankInCount = Math.max(0, bankInTotalCount - cashInTotalCount);

  return {
    totalEinvoices: einvoiceRows.length,
    statusCounts,
    draftCount,
    failedCount,
    issuedCount,
    issuedTotalVnd,
    vatRateBreakdown: Array.from(vatRateBreakdownMap.values()).sort((a, b) => a.vatRate - b.vatRate),
    missingCqtCount,
    missingInvoiceNumberCount,
    mathMismatchCount,
    mathMismatchSample,
    issuedMissingCashCount: issuedMissingCash.length,
    issuedMissingCashSample: issuedMissingCash.slice(0, 15),
    reconciliation: {
      cashInTotalCount,
      cashInTotalVnd,
      cashRevenueCount,
      cashRevenueTotalVnd,
      cashRevenueInvoicedCount,
      cashRevenueUninvoicedCount,
      cashRevenueUninvoicedTotalVnd,
      nonRevenueCashInCount,
      nonRevenueCashInTotalVnd,
      bankInTotalCount,
      bankInTotalVnd,
      bankInInvoicedCount,
      bankInUninvoicedCount,
      unpostedBankInCount,
      estimatedRevenueUninvoicedCount: cashRevenueUninvoicedCount + unpostedBankInCount,
      revenueVsIssuedDiffVnd: cashRevenueTotalVnd - issuedTotalVnd,
    },
  };
}

async function queryCollectionScope(scope, search = '', limit = 30, offset = 0) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit || 30)));
  const safeOffset = Math.max(0, Math.floor(Number(offset || 0)));
  const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM collection_records WHERE scope = ?').get(scope);
  const totalInSystem = Number(countRow?.cnt || 0);
  const scanLimit = search ? 2000 : safeLimit;
  const scanOffset = search ? 0 : safeOffset;
  const rows = await db.prepare(
    'SELECT record_key, payload_json, updated_at FROM collection_records WHERE scope = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?',
  ).all(scope, scanLimit, scanOffset);
  const parsed = rows.map((r) => ({ key: r.record_key, ...safeJsonParse(r.payload_json, {}), updatedAt: r.updated_at }));
  if (search) {
    const filtered = parsed.filter((item) => matchesSearchTokens(JSON.stringify(item), search));
    const slice = filtered.slice(safeOffset, safeOffset + safeLimit);
    const remainingCount = Math.max(0, filtered.length - (safeOffset + slice.length));
    return {
      scope,
      totalInSystem,
      scannedCount: rows.length,
      totalMatched: filtered.length,
      returnedCount: slice.length,
      remainingCount,
      truncated: remainingCount > 0 || totalInSystem > rows.length,
      nextOffset: remainingCount > 0 ? safeOffset + slice.length : null,
      checkedAt: new Date().toISOString(),
      items: slice,
    };
  }
  const remainingCount = Math.max(0, totalInSystem - (safeOffset + parsed.length));
  return {
    scope,
    totalInSystem,
    totalMatched: totalInSystem,
    returnedCount: parsed.length,
    remainingCount,
    truncated: remainingCount > 0,
    nextOffset: remainingCount > 0 ? safeOffset + parsed.length : null,
    checkedAt: new Date().toISOString(),
    items: parsed,
  };
}

async function queryMultipleScopes(scopes, search = '', limit = 30, offset = 0) {
  const results = {};
  let totalMatched = 0;
  let totalInSystem = 0;
  let anyTruncated = false;
  for (const sc of scopes) {
    const res = await queryCollectionScope(sc, search, limit, offset);
    totalInSystem += Number(res.totalInSystem || 0);
    if (res.truncated) anyTruncated = true;
    if (res.totalMatched > 0 || scopes.length === 1) {
      results[sc] = res;
      totalMatched += res.totalMatched;
    }
  }
  return { scopesChecked: scopes, totalInSystem, totalMatched, truncated: anyTruncated, checkedAt: new Date().toISOString(), results };
}

async function callInternalErpApi(context, { method = 'GET', path, query, body }) {
  const cleanPath = String(path || '').trim();
  if (!cleanPath.startsWith('/')) {
    throw new Error('Đường dẫn API phải bắt đầu bằng dấu / (ví dụ: /finance/cash-transactions).');
  }
  const normalizedPath = cleanPath.startsWith('/api/v1/')
    ? cleanPath
    : cleanPath.startsWith('/api/')
      ? cleanPath
      : `/api/v1${cleanPath}`;

  const port = Number(process.env.PORT || 4004);
  const url = new URL(`http://127.0.0.1:${port}${normalizedPath}`);
  if (query && typeof query === 'object') {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && String(v) !== '') {
        url.searchParams.set(k, String(v));
      }
    }
  }

  const headers = {
    Accept: 'application/json',
    'X-AI-Agent-Actor': String(context?.user?.id || ''),
  };
  if (context?.authHeader) headers.Authorization = context.authHeader;
  if (context?.cookieHeader) headers.Cookie = context.cookieHeader;
  if (body !== undefined && method.toUpperCase() !== 'GET') {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url.toString(), {
    method: method.toUpperCase(),
    headers,
    body: body !== undefined && method.toUpperCase() !== 'GET' ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const parsed = safeJsonParse(text, { raw: text.slice(0, 1500) });
  if (!res.ok) {
    throw new Error(`API ${method.toUpperCase()} ${normalizedPath} lỗi HTTP ${res.status}: ${parsed?.message || text.slice(0, 300)}`);
  }
  return parsed;
}

export const ERP_MCP_TOOLS = [
  // ======================== 1. SYSTEM, INTERACTIVE UI & OVERVIEW ========================
  {
    name: 'ui_ask_user',
    label: 'Hỏi người dùng bằng menu chọn nhanh',
    category: 'system',
    description: 'Hiện menu nút bấm ngay trên khung chat. CHỈ gọi SAU KHI đã tự kiểm tra và trả lời đầy đủ bằng số liệu thật trong mục summary (để gợi ý bước hành động tiếp theo), hoặc khi cần xác nhận trước lúc ghi/sửa/xóa/xuất hóa đơn/gửi email, hoặc khi có nhiều đối tượng trùng tên. CẤM dùng để hỏi ngược "muốn kiểm tra theo hướng nào" khi chưa kiểm tra xong.',
    inputSchema: {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description: 'Câu trả lời cụ thể đầy đủ số liệu thật trước khi hiện nút chọn (ngắn gọn, dễ hiểu, không nói mơ hồ, không dùng từ kỹ thuật).',
        },
        question: {
          type: 'string',
          description: 'Câu hỏi ngắn gọn để hiển thị trên menu lựa chọn.',
        },
        allowMultiple: {
          type: 'boolean',
          description: 'true nếu người dùng có thể tích chọn nhiều mục cùng lúc; mặc định false (bấm 1 nút là gửi ngay).',
        },
        allowCustomInput: {
          type: 'boolean',
          description: 'true để hiện thêm ô tự nhập ý khác (mặc định true).',
        },
        options: {
          type: 'array',
          description: 'Danh sách 2 đến 6 nút lựa chọn ngắn gọn, dễ hiểu.',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'Tên lựa chọn ngắn gọn trên nút' },
              description: { type: 'string', description: 'Mô tả ngắn 1 dòng (tùy chọn)' },
              value: { type: 'string', description: 'Nội dung gửi lại cho AI khi bấm chọn (mặc định lấy label)' },
            },
            required: ['label'],
          },
        },
      },
      required: ['question', 'options'],
    },
    handler: async (args) => {
      const rawOptions = Array.isArray(args.options) ? args.options : [];
      const options = rawOptions
        .slice(0, 8)
        .map((opt, idx) => {
          if (typeof opt === 'string') {
            const clean = opt.trim().slice(0, 120);
            return clean ? { id: `opt-${idx + 1}`, label: clean, description: '', value: clean } : null;
          }
          const label = String(opt?.label || opt?.title || '').trim().slice(0, 120);
          if (!label) return null;
          return {
            id: `opt-${idx + 1}`,
            label,
            description: String(opt?.description || '').trim().slice(0, 180),
            value: String(opt?.value || label).trim().slice(0, 300),
          };
        })
        .filter(Boolean);
      return {
        __uiAskUser: true,
        summary: String(args.summary || '').trim().slice(0, 4000),
        question: String(args.question || 'Bạn muốn chọn mục nào?').trim().slice(0, 300),
        allowMultiple: Boolean(args.allowMultiple),
        allowCustomInput: args.allowCustomInput !== false,
        options,
      };
    },
  },
  {
    name: 'erp_get_overview',
    label: 'Xem tổng quan toàn doanh nghiệp',
    category: 'system',
    description: 'Báo cáo tổng quan toàn bộ ERP: người dùng, nhân sự, hợp đồng, khách hàng, tài khoản ngân hàng, thu chi, hóa đơn điện tử, công việc, đề xuất, tài liệu, tệp tin và phân hệ.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const [
        usersRow,
        empRow,
        contractRow,
        crmRow,
        bankAccRow,
        bankTxRow,
        cashInRow,
        cashOutRow,
        einvoiceRow,
        tasksRow,
        proposalsRow,
        docsRow,
        filesRow,
        collectionsRows,
      ] = await Promise.all([
        db.prepare('SELECT COUNT(*) AS cnt FROM users').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM employee_profiles').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM contracts').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM crm_contacts').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM finance_bank_accounts').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions').get().catch(() => ({ cnt: 0 })),
        db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total FROM finance_cash_transactions WHERE transaction_type = 'Thu' AND status <> 'Đã hủy'").get().catch(() => ({ cnt: 0, total: 0 })),
        db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy'").get().catch(() => ({ cnt: 0, total: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM tax_hub_einvoices').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM tasks').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM employee_proposals').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM documents WHERE deleted_at IS NULL').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM file_nodes WHERE deleted_at IS NULL').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT scope, COUNT(*) AS cnt FROM collection_records GROUP BY scope ORDER BY cnt DESC LIMIT 50').all().catch(() => []),
      ]);
      return {
        users: Number(usersRow?.cnt || 0),
        employees: Number(empRow?.cnt || 0),
        contracts: Number(contractRow?.cnt || 0),
        crmContacts: Number(crmRow?.cnt || 0),
        bankAccounts: Number(bankAccRow?.cnt || 0),
        bankTransactions: Number(bankTxRow?.cnt || 0),
        cashInCount: Number(cashInRow?.cnt || 0),
        cashInTotalVnd: Number(cashInRow?.total || 0),
        cashOutCount: Number(cashOutRow?.cnt || 0),
        cashOutTotalVnd: Number(cashOutRow?.total || 0),
        einvoices: Number(einvoiceRow?.cnt || 0),
        tasks: Number(tasksRow?.cnt || 0),
        proposals: Number(proposalsRow?.cnt || 0),
        documents: Number(docsRow?.cnt || 0),
        files: Number(filesRow?.cnt || 0),
        collections: collectionsRows.map((r) => ({ scope: r.scope, count: Number(r.cnt || 0) })),
      };
    },
  },
  {
    name: 'erp_dashboard_stats',
    label: 'Lấy thống kê Bảng điều khiển',
    category: 'system',
    description: 'Lấy toàn bộ chỉ số KPI và thống kê thời gian thực của trang Bảng điều khiển.',
    inputSchema: { type: 'object', properties: {} },
    handler: async (_args, context) => callInternalErpApi(context, { method: 'GET', path: '/dashboard/stats' }),
  },
  {
    name: 'erp_list_collections',
    label: 'Liệt kê toàn bộ kho dữ liệu và API ERP',
    category: 'system',
    description: 'Liệt kê 100% tên collection (scope) đang có dữ liệu trong hệ thống ERP cùng danh sách endpoint API chuẩn để AI gọi chính xác.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const scopes = await db.prepare('SELECT scope, COUNT(*) AS cnt FROM collection_records GROUP BY scope ORDER BY scope ASC').all();
      return {
        totalScopes: scopes.length,
        collections: scopes.map((r) => ({ scope: r.scope, count: Number(r.cnt || 0) })),
        verifiedApiRoutes: [
          'GET /dashboard/stats',
          'GET /finance/overview',
          'GET/POST /finance/bank-accounts',
          'PUT/DELETE /finance/bank-accounts/:id',
          'GET/POST /finance/cash-transactions',
          'PUT/DELETE /finance/cash-transactions/:id',
          'POST /finance/internal-transfers',
          'GET/POST /finance/documents',
          'POST /finance/general-ledger/entries',
          'GET /finance/tax/estimate',
          'GET /tax-hub/einvoices',
          'GET /tax-hub/einvoices/compliance-audit',
          'GET /tax-hub/einvoices/bank-candidates',
          'POST /tax-hub/einvoices/sync-drafts-from-cash',
          'POST /tax-hub/einvoices/create-from-bank',
          'POST /tax-hub/einvoices/batch-issue',
          'POST /tax-hub/einvoices/sync-from-sepay',
          'POST /tax-hub/einvoices/sync-to-ledger',
          'POST /tax-hub/einvoices/batch-sync',
          'GET /tax-hub/bank-transactions/unposted-preview',
          'POST /tax-hub/bank-transactions/post-to-cash',
          'POST /integrations/sepay/sync-bank',
          'POST /integrations/pay2s/sync-bank',
          'GET/POST /employees',
          'PUT/PATCH/DELETE /employees/:id',
          'GET/POST /contracts',
          'PUT/DELETE /contracts/:id',
          'GET/POST /crm/contacts',
          'PUT/DELETE /crm/contacts/:id',
          'GET/POST /tasks',
          'PUT/PATCH/DELETE /tasks/:id',
          'GET/POST /documents',
          'GET /files',
          'POST /files/folders',
          'GET /users',
          'GET /notifications',
          'POST /admin/system/broadcasts',
          'POST /system/send-email',
          'GET /admin/audit-logs',
          'GET /system/company-profile',
        ],
      };
    },
  },
  {
    name: 'erp_query_collection',
    label: 'Tra cứu dữ liệu phân hệ bất kỳ',
    category: 'system',
    description: 'Đọc và lọc danh sách bản ghi từ bất kỳ collection nào trong ERP.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', description: 'Tên scope/collection' },
        search: { type: 'string', description: 'Từ khóa tìm kiếm' },
        limit: { type: 'number', description: 'Số bản ghi tối đa (1-200)' },
      },
      required: ['scope'],
    },
    handler: async (args) => queryCollectionScope(args.scope, args.search, args.limit),
  },
  {
    name: 'erp_create_collection_record',
    label: 'Tạo mới bản ghi phân hệ bất kỳ',
    category: 'system',
    description: 'Tạo mới một bản ghi JSON trong bất kỳ collection nào của ERP.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string' },
        recordKey: { type: 'string' },
        data: { type: 'object' },
      },
      required: ['scope', 'data'],
    },
    handler: async (args, context) => {
      const scope = String(args.scope || '').trim();
      if (!scope) throw new Error('Thiếu scope.');
      const key = String(args.recordKey || `${scope}-${crypto.randomUUID().slice(0, 8)}`).trim();
      const payload = args.data && typeof args.data === 'object' ? { ...args.data, key, id: args.data.id || key } : { key };
      const ts = nowIso();
      await db.prepare(`
        INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), scope, key, context?.user?.id || 'system', JSON.stringify(payload), ts, ts);
      return { ok: true, scope, recordKey: key, record: payload };
    },
  },
  {
    name: 'erp_update_collection_record',
    label: 'Cập nhật bản ghi phân hệ bất kỳ',
    category: 'system',
    description: 'Cập nhật dữ liệu của một bản ghi có sẵn trong collection bất kỳ.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string' },
        recordKey: { type: 'string' },
        patch: { type: 'object' },
      },
      required: ['scope', 'recordKey', 'patch'],
    },
    handler: async (args) => {
      const scope = String(args.scope || '').trim();
      const key = String(args.recordKey || '').trim();
      const row = await db.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ?').get(scope, key);
      if (!row) throw new Error(`Không tìm thấy bản ghi ${key} trong ${scope}.`);
      const merged = { ...safeJsonParse(row.payload_json, {}), ...(args.patch || {}) };
      await db.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
        .run(JSON.stringify(merged), nowIso(), scope, key);
      return { ok: true, scope, recordKey: key, record: merged };
    },
  },
  {
    name: 'erp_delete_collection_record',
    label: 'Xóa bản ghi phân hệ bất kỳ',
    category: 'system',
    description: 'Xóa bản ghi theo scope và recordKey khỏi collection.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string' },
        recordKey: { type: 'string' },
      },
      required: ['scope', 'recordKey'],
    },
    handler: async (args) => {
      const res = await db.prepare('DELETE FROM collection_records WHERE scope = ? AND record_key = ?')
        .run(String(args.scope || '').trim(), String(args.recordKey || '').trim());
      return { ok: (res.changes || 0) > 0, deleted: Number(res.changes || 0) };
    },
  },
  {
    name: 'erp_review_workspace',
    label: 'Rà soát toàn diện các phân hệ KIYOVN ERP',
    category: 'system',
    description: 'Chủ động rà soát chéo toàn bộ 14 nhóm phân hệ được phép truy cập (Tài sản/CCDC, Kho, Mua hàng, Bán hàng, POS/COD/Sàn, Quỹ/Ngân hàng/Ví, Công nợ 131/331, Hóa đơn điện tử, Thuế, Sổ Cái 11 nhóm, Nhân sự/Lương/Bảo hiểm, CRM/Dịch vụ, Dự án/Công việc/Quy trình, Văn phòng/Quản trị). Dùng NGAY khi người dùng hỏi "còn gì chưa làm", "check hết", "thiếu gì", "ổn chưa", "còn mấy cái khác" hoặc "kiểm tra tháng trước".',
    inputSchema: {
      type: 'object',
      properties: {
        groups: {
          type: 'array',
          items: { type: 'string' },
          description: `Danh sách nhóm cần kiểm (để trống để kiểm toàn bộ 14 nhóm): ${VICO_REVIEW_GROUPS.map((g) => g.key).join(', ')}`,
        },
        excludeGroups: { type: 'array', items: { type: 'string' }, description: 'Các nhóm đã kiểm ở lượt trước muốn bỏ qua' },
        periodPreset: { type: 'string', enum: ['', 'today', 'this_month', 'last_month', 'this_quarter', 'this_year', 'all'] },
        dateFrom: { type: 'string', description: 'Từ ngày YYYY-MM-DD (giờ Việt Nam GMT+7)' },
        dateTo: { type: 'string', description: 'Đến ngày YYYY-MM-DD (giờ Việt Nam GMT+7)' },
        companyId: { type: 'string' },
        branchId: { type: 'string' },
        limitPerGroup: { type: 'number', description: 'Số phát hiện tối đa mỗi nhóm (mặc định 15)' },
        pageSize: { type: 'number', description: 'Số việc ưu tiên hiển thị ở trang đầu (mặc định 5)' },
      },
    },
    handler: async (args, context) => runWorkspaceReview(db, {
      actor: context?.user || null,
      groups: Array.isArray(args.groups) ? args.groups : null,
      excludeGroups: Array.isArray(args.excludeGroups) ? args.excludeGroups : [],
      dateFrom: args.dateFrom || '',
      dateTo: args.dateTo || '',
      periodPreset: args.periodPreset || '',
      companyId: args.companyId || '',
      branchId: args.branchId || '',
      limitPerGroup: args.limitPerGroup || 15,
      pageSize: args.pageSize || 5,
    }),
  },
  {
    name: 'erp_review_page',
    label: 'Xem trang tiếp theo của kết quả rà soát KIYOVN ERP',
    category: 'system',
    description: 'Phân trang chỉ đọc kết quả rà soát từ reviewId gần nhất mà không trùng lặp, có kiểm tra lại quyền truy cập và pháp nhân phía máy chủ.',
    inputSchema: {
      type: 'object',
      properties: {
        reviewId: { type: 'string', description: 'Mã lượt rà soát (reviewId) từ erp_review_workspace' },
        group: { type: 'string', description: 'Lọc theo mã nhóm phân hệ (tùy chọn)' },
        severity: { type: 'string', enum: ['', 'urgent', 'missing', 'suspect'] },
        offset: { type: 'number', description: 'Vị trí bắt đầu (mặc định 0)' },
        limit: { type: 'number', description: 'Số phát hiện mỗi trang (mặc định 5, tối đa 100)' },
        companyId: { type: 'string' },
      },
      required: ['reviewId'],
    },
    handler: async (args, context) => {
      const res = getReviewPage(args.reviewId, {
        actor: context?.user || null,
        companyId: args.companyId || '',
        group: args.group || '',
        severity: args.severity || '',
        offset: args.offset ?? 0,
        limit: args.limit ?? 5,
      });
      if (!res.ok) throw new Error(res.message || 'Không thể đọc trang rà soát.');
      return res;
    },
  },
  {
    name: 'erp_review_finding_detail',
    label: 'Xem bằng chứng chi tiết của một phát hiện rà soát',
    category: 'system',
    description: 'Tra cứu chỉ đọc dòng thời gian chứng từ, số kỳ vọng, số thực tế, công thức chênh lệch và liên kết nguồn cho 1 phát hiện theo ID hoặc số thứ tự (ví dụ "2" cho "vì sao số 2").',
    inputSchema: {
      type: 'object',
      properties: {
        reviewId: { type: 'string', description: 'Mã lượt rà soát (reviewId)' },
        findingRef: { type: 'string', description: 'Mã phát hiện (id), mã chứng từ (refCode) hoặc số thứ tự (ví dụ "2")' },
        companyId: { type: 'string' },
      },
      required: ['reviewId', 'findingRef'],
    },
    handler: async (args, context) => {
      const res = getReviewFindingDetail(args.reviewId, args.findingRef, {
        actor: context?.user || null,
        companyId: args.companyId || '',
      });
      if (!res.ok) throw new Error(res.message || 'Không tìm thấy chi tiết phát hiện.');
      return res;
    },
  },
  {
    name: 'erp_review_compare',
    label: 'So sánh hai lượt rà soát KIYOVN ERP',
    category: 'system',
    description: 'So sánh chỉ đọc giữa hai lần quét (prevReviewId và currentReviewId) để xác định mục đã xử lý hết, mục mới phát sinh và mục chưa thể khẳng định vì nguồn lỗi.',
    inputSchema: {
      type: 'object',
      properties: {
        prevReviewId: { type: 'string', description: 'Mã lượt rà soát trước' },
        currentReviewId: { type: 'string', description: 'Mã lượt rà soát hiện tại' },
        companyId: { type: 'string' },
      },
      required: ['prevReviewId', 'currentReviewId'],
    },
    handler: async (args, context) => {
      const res = compareReviewSnapshots(args.prevReviewId, args.currentReviewId, {
        actor: context?.user || null,
        companyId: args.companyId || '',
      });
      if (!res.ok) throw new Error(res.message || 'Không thể so sánh hai lượt rà soát.');
      return res;
    },
  },
  {
    name: 'finance_verify_wallet_balance',
    label: 'Đối chiếu số dư thực tế Ngân hàng và Ví trung gian',
    category: 'finance',
    description: 'Kiểm chứng chính xác công thức Số dư đầu kỳ + Tiền vào - Tiền ra - Phí chưa trừ = Số dư cuối kỳ cho từng tài khoản ngân hàng/ví trung gian (MBBank, Vietcombank, TheSieuRe...), tách riêng phí đã trừ và phí chưa trừ, không tự suy diễn chênh lệch thành phí.',
    inputSchema: {
      type: 'object',
      properties: {
        bankAccountId: { type: 'string', description: 'ID tài khoản ngân hàng/ví (để trống để kiểm toàn bộ)' },
        query: { type: 'string', description: 'Tên ngân hàng/ví hoặc số tài khoản cần lọc' },
        periodPreset: { type: 'string', enum: ['', 'today', 'this_month', 'last_month', 'this_quarter', 'this_year', 'all'] },
        dateFrom: { type: 'string' },
        dateTo: { type: 'string' },
      },
    },
    handler: async (args, context) => {
      if (context?.user && String(context.user.role || '').trim().toUpperCase() !== 'ADMIN') {
        throw new Error('Không đủ quyền: chỉ quản trị viên/kế toán được phép đối chiếu số dư ngân hàng và ví.');
      }
      return verifyWalletOrBankBalance(db, args || {});
    },
  },
  {
    name: 'erp_call_api',
    label: 'Tra cứu đọc API ERP (Chỉ đọc an toàn)',
    category: 'universal',
    description: 'Chỉ hỗ trợ đọc GET các đường dẫn tra cứu an toàn trong phạm vi quyền người dùng hiện tại. Mọi thao tác ghi phải dùng công cụ nghiệp vụ có kiểm tra riêng.',
    inputSchema: {
      type: 'object',
      properties: {
        method: { type: 'string', enum: ['GET'] },
        path: { type: 'string', description: 'Đường dẫn API GET hợp lệ, ví dụ: /finance/overview, /employees, /tasks' },
        query: { type: 'object' },
      },
      required: ['method', 'path'],
    },
    handler: async (args, context) => {
      const m = String(args?.method || 'GET').toUpperCase();
      if (m !== 'GET') {
        throw new Error('Không cho phép gọi HTTP ghi tùy ý qua erp_call_api. Hãy dùng công cụ nghiệp vụ chuyên biệt.');
      }
      const p = String(args?.path || '').trim();
      if (!p.startsWith('/') || /\.\.|\/\/|@|http:/i.test(p)) {
        throw new Error('Đường dẫn tra cứu không hợp lệ.');
      }
      const allowedPrefixes = ['/finance/', '/tax-hub/', '/employees', '/users', '/contracts', '/tasks', '/crm/', '/assets', '/documents', '/workflows', '/tickets', '/admin/integrity', '/system/company-profile', '/collections/'];
      if (!allowedPrefixes.some((pref) => p.startsWith(pref))) {
        throw new Error(`Đường dẫn ${p} không nằm trong danh sách tra cứu được phép.`);
      }
      return callInternalErpApi(context, { method: 'GET', path: p, query: args?.query });
    },
  },
  {
    name: 'erp_global_search',
    label: 'Tìm kiếm toàn hệ thống ERP',
    category: 'system',
    description: 'Quét 1 lần trên toàn bộ ERP: Sao kê ngân hàng, Sổ Thu chi, Hóa đơn điện tử, Chứng từ mua/bán, Sổ Cái, Tài sản, Nhân sự, Hợp đồng, Khách hàng CRM, Công việc, Tài liệu và Tệp tin. Dùng ngay khi cần tìm một khoản tiền, đối tác, chứng từ hoặc nội dung mà chưa chắc nằm ở phân hệ nào.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Từ khóa nội dung, mã chứng từ, tên đối tác, hoặc số tiền (VD: 450k, X99, linh kiện, Shopee, FPT)' },
        limitPerSource: { type: 'number', description: 'Số dòng tối đa mỗi nguồn (mặc định 12, tối đa 50)' },
      },
      required: ['query'],
    },
    handler: async (args, context) => {
      const q = String(args.query || '').trim();
      const qAmount = parseSearchVndAmount(q);
      const cap = Math.min(50, Math.max(1, Number(args.limitPerSource || 12)));
      const isAdmin = String(context?.user?.role || '').toUpperCase() === 'ADMIN';
      const sourceErrors = {};
      const safeRun = async (sourceName, allowed, fn) => {
        if (!allowed) {
          sourceErrors[sourceName] = 'Thiếu quyền truy cập nguồn này.';
          return { rows: [], totalInSystem: 0, forbidden: true };
        }
        try {
          return await fn();
        } catch (err) {
          sourceErrors[sourceName] = err?.message || 'Lỗi đọc nguồn dữ liệu.';
          return { rows: [], totalInSystem: 0, error: true };
        }
      };
      const [
        bankRes,
        cashRes,
        einvRes,
        docRes,
        assetRes,
        empRes,
        contractRes,
        crmRes,
        taskRes,
      ] = await Promise.all([
        safeRun('bankTransactions', isAdmin, async () => {
          const [cnt, rows] = await Promise.all([
            db.prepare('SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions').get(),
            db.prepare('SELECT id, transaction_date, transfer_type, amount, content, payment_code, reference_code, raw_json FROM tax_hub_bank_transactions ORDER BY transaction_date DESC LIMIT 2500').all(),
          ]);
          return { rows, totalInSystem: Number(cnt?.cnt || 0) };
        }),
        safeRun('cashTransactions', isAdmin, async () => {
          const [cnt, rows] = await Promise.all([
            db.prepare('SELECT COUNT(*) AS cnt FROM finance_cash_transactions').get(),
            db.prepare('SELECT id, code, transaction_type, amount, transaction_date, category, counterparty, payer_name, note, reference, source_document, status FROM finance_cash_transactions ORDER BY transaction_date DESC LIMIT 2500').all(),
          ]);
          return { rows, totalInSystem: Number(cnt?.cnt || 0) };
        }),
        safeRun('einvoices', isAdmin, async () => {
          const [cnt, rows] = await Promise.all([
            db.prepare('SELECT COUNT(*) AS cnt FROM tax_hub_einvoices').get(),
            db.prepare('SELECT id, invoice_number, invoice_series, issued_date, total_amount, status, buyer_json, reference_code FROM tax_hub_einvoices ORDER BY issued_date DESC LIMIT 2500').all(),
          ]);
          return { rows, totalInSystem: Number(cnt?.cnt || 0) };
        }),
        safeRun('documents', isAdmin, async () => {
          const [cnt, rows] = await Promise.all([
            db.prepare('SELECT COUNT(*) AS cnt FROM finance_documents').get(),
            db.prepare('SELECT id, code, document_type, partner_name, document_date, amount, description, status FROM finance_documents ORDER BY document_date DESC LIMIT 1000').all(),
          ]);
          return { rows, totalInSystem: Number(cnt?.cnt || 0) };
        }),
        safeRun('assets', true, async () => {
          const [cnt, rows] = await Promise.all([
            db.prepare("SELECT COUNT(*) AS cnt FROM collection_records WHERE scope IN ('asset_items', 'assets')").get(),
            db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('asset_items', 'assets') ORDER BY updated_at DESC LIMIT 1000").all(),
          ]);
          return { rows, totalInSystem: Number(cnt?.cnt || 0) };
        }),
        safeRun('employees', true, async () => {
          const [cnt, rows] = await Promise.all([
            db.prepare('SELECT COUNT(*) AS cnt FROM users').get(),
            db.prepare('SELECT u.id, u.name, u.employee_code, u.email, ep.department, ep.position FROM users u LEFT JOIN employee_profiles ep ON ep.user_id = u.id LIMIT 1000').all(),
          ]);
          return { rows, totalInSystem: Number(cnt?.cnt || 0) };
        }),
        safeRun('contracts', isAdmin, async () => {
          const [cnt, rows] = await Promise.all([
            db.prepare('SELECT COUNT(*) AS cnt FROM contracts').get(),
            db.prepare('SELECT id, code, name, party_b_name, employee_name, start_date, end_date, status FROM contracts LIMIT 1000').all(),
          ]);
          return { rows, totalInSystem: Number(cnt?.cnt || 0) };
        }),
        safeRun('contacts', isAdmin, async () => {
          const [cnt, rows] = await Promise.all([
            db.prepare('SELECT COUNT(*) AS cnt FROM crm_contacts').get(),
            db.prepare('SELECT id, code, name, contact_type, tax_code, phone, email FROM crm_contacts LIMIT 1000').all(),
          ]);
          return { rows, totalInSystem: Number(cnt?.cnt || 0) };
        }),
        safeRun('tasks', true, async () => {
          const [cnt, rows] = await Promise.all([
            db.prepare('SELECT COUNT(*) AS cnt FROM tasks').get(),
            db.prepare('SELECT id, code, title, description, status, due_date FROM tasks ORDER BY updated_at DESC LIMIT 1000').all(),
          ]);
          return { rows, totalInSystem: Number(cnt?.cnt || 0) };
        }),
      ]);

      const bankRows = bankRes.rows;
      const cashRows = cashRes.rows;
      const einvRows = einvRes.rows;
      const docRows = docRes.rows;
      const assetRows = assetRes.rows;
      const empRows = empRes.rows;
      const contractRows = contractRes.rows;
      const crmRows = crmRes.rows;
      const taskRows = taskRes.rows;

      const hitAmountOrText = (haystack, amtVal) => {
        if (!q) return true;
        if (qAmount !== null && Math.round(Math.abs(Number(amtVal || 0))) === qAmount) return true;
        return matchesSearchTokens(haystack, q);
      };

      const bankTransactions = bankRows
        .map((r) => {
          const raw = safeJsonParse(r.raw_json, {});
          const amt = Math.round(Math.abs(Number(r.amount ?? raw.transferAmount ?? 0)));
          const cp = String(raw.counterAccountName || raw.counterparty || raw.senderName || raw.receiverName || '').trim();
          return { id: r.id, date: r.transaction_date, type: r.transfer_type === 'in' ? 'Thu' : 'Chi', amount: amt, counterparty: cp, reference: r.reference_code || '', content: String(r.content || '').slice(0, 180) };
        })
        .filter((r) => hitAmountOrText(`${r.content} ${r.counterparty} ${r.reference} ${r.date} ${r.amount}`, r.amount));

      const cashTransactions = cashRows
        .map((r) => ({ id: r.id, code: r.code, type: r.transaction_type, date: r.transaction_date, amount: Math.round(Math.abs(Number(r.amount || 0))), category: r.category, counterparty: r.counterparty || r.payer_name || '', note: String(r.note || '').slice(0, 180), status: r.status }))
        .filter((r) => hitAmountOrText(`${r.code} ${r.category} ${r.counterparty} ${r.note} ${r.date} ${r.amount}`, r.amount));

      const einvoices = einvRows
        .map((r) => {
          const buyer = safeJsonParse(r.buyer_json, {});
          return { id: r.id, invoiceNumber: r.invoice_number || '', series: r.invoice_series || '', date: r.issued_date || '', totalAmount: Math.round(Number(r.total_amount || 0)), status: r.status, buyerName: String(buyer.name || buyer.buyerName || '').trim(), referenceCode: r.reference_code || '' };
        })
        .filter((r) => hitAmountOrText(`${r.invoiceNumber} ${r.series} ${r.buyerName} ${r.referenceCode} ${r.date} ${r.totalAmount}`, r.totalAmount));

      const documents = docRows
        .map((r) => ({ id: r.id, code: r.code, type: r.document_type, partnerName: r.partner_name, date: r.document_date, totalAmount: Math.round(Number(r.amount || 0)), description: String(r.description || '').slice(0, 160), status: r.status }))
        .filter((r) => hitAmountOrText(`${r.code} ${r.partnerName} ${r.description} ${r.date} ${r.totalAmount}`, r.totalAmount));

      const assets = assetRows
        .map((r) => ({ key: r.record_key, ...safeJsonParse(r.payload_json, {}) }))
        .filter((a) => hitAmountOrText(`${a.code || ''} ${a.name || ''} ${a.category || ''} ${a.supplier || ''} ${a.notes || ''} ${a.specs || ''}`, a.originalPrice));

      const employees = empRows
        .filter((e) => hitAmountOrText(`${e.employee_code || ''} ${e.name || ''} ${e.email || ''} ${e.department || ''} ${e.position || ''}`, 0));

      const contracts = contractRows
        .filter((c) => hitAmountOrText(`${c.code || ''} ${c.name || ''} ${c.party_b_name || ''} ${c.employee_name || ''} ${c.status || ''}`, 0));

      const contacts = crmRows
        .filter((c) => hitAmountOrText(`${c.code || ''} ${c.name || ''} ${c.tax_code || ''} ${c.phone || ''} ${c.email || ''}`, 0));

      const tasks = taskRows
        .filter((t) => hitAmountOrText(`${t.code || ''} ${t.title || ''} ${t.description || ''} ${t.status || ''}`, 0));

      const truncatedSources = [];
      for (const [label, res] of [
        ['bankTransactions', bankRes],
        ['cashTransactions', cashRes],
        ['einvoices', einvRes],
        ['documents', docRes],
        ['assets', assetRes],
        ['employees', empRes],
        ['contracts', contractRes],
        ['contacts', crmRes],
        ['tasks', taskRes],
      ]) {
        if (res.totalInSystem > res.rows.length) {
          truncatedSources.push({ source: label, scanned: res.rows.length, totalInSystem: res.totalInSystem });
        }
      }

      return {
        query: q,
        checkedAt: new Date().toISOString(),
        sourceErrors: Object.keys(sourceErrors).length > 0 ? sourceErrors : undefined,
        truncatedSources: truncatedSources.length > 0 ? truncatedSources : undefined,
        counts: {
          bankTransactions: bankTransactions.length,
          cashTransactions: cashTransactions.length,
          einvoices: einvoices.length,
          documents: documents.length,
          assets: assets.length,
          employees: employees.length,
          contracts: contracts.length,
          contacts: contacts.length,
          tasks: tasks.length,
        },
        results: {
          bankTransactions: bankTransactions.slice(0, cap),
          cashTransactions: cashTransactions.slice(0, cap),
          einvoices: einvoices.slice(0, cap),
          documents: documents.slice(0, cap),
          assets: assets.slice(0, cap),
          employees: employees.slice(0, cap),
          contracts: contracts.slice(0, cap),
          contacts: contacts.slice(0, cap),
          tasks: tasks.slice(0, cap),
        },
      };
    },
  },
  {
    name: 'vico_memory_save',
    label: 'Ghi nhớ quy tắc và thông tin dài hạn',
    category: 'system',
    description: 'Lưu một quy tắc nghiệp vụ, thói quen làm việc, thông tin đối tượng hoặc bài học người dùng vừa dặn vào trí nhớ dài hạn để Vico tự động áp dụng cho mọi cuộc trò chuyện sau này.',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['preference', 'business_rule', 'entity_fact', 'workflow', 'correction'],
          description: 'preference: sở thích trình bày/thao tác; business_rule: quy tắc kế toán/doanh nghiệp; entity_fact: thông tin tài sản/đối tác/giao dịch; workflow: quy trình làm việc; correction: điều người dùng đã sửa cho Vico',
        },
        memoryKey: { type: 'string', description: 'Khóa ngắn gọn duy nhất cho chủ đề (VD: asset_x99_server_rule, kmcnap_revenue_rule)' },
        content: { type: 'string', description: 'Nội dung ngắn gọn, rõ ràng, dễ áp dụng lại (tối đa 500 ký tự)' },
        confidence: { type: 'number', description: 'Độ chắc chắn từ 50 đến 100 (mặc định 92)' },
      },
      required: ['content'],
    },
    handler: async (args, context) => {
      const ownerId = context?.user?.id;
      if (!ownerId) throw new Error('Không xác định được người dùng hiện tại để lưu trí nhớ.');
      return upsertAgentMemory(ownerId, {
        category: args.category || 'business_rule',
        memoryKey: args.memoryKey || '',
        content: args.content,
        confidence: Number(args.confidence || 92),
        sourceSessionId: context?.sessionId || '',
      });
    },
  },
  {
    name: 'vico_memory_list',
    label: 'Xem trí nhớ dài hạn của Vico',
    category: 'system',
    description: 'Liệt kê các quy tắc, sở thích và thông tin dài hạn Vico đã học được từ các cuộc trò chuyện trước.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'all, preference, business_rule, entity_fact, workflow, correction' },
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args, context) => {
      const ownerId = context?.user?.id;
      if (!ownerId) return { total: 0, memories: [] };
      const memories = await listAgentMemories(ownerId, {
        category: args.category || '',
        search: args.search || '',
        limit: Number(args.limit || 60),
      });
      return { total: memories.length, memories };
    },
  },
  {
    name: 'vico_memory_delete',
    label: 'Xóa một mục trong trí nhớ Vico',
    category: 'system',
    description: 'Xóa một quy tắc hoặc thông tin đã cũ/không còn đúng trong trí nhớ dài hạn của Vico.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID của mục trí nhớ cần xóa' },
      },
      required: ['id'],
    },
    handler: async (args, context) => {
      const ownerId = context?.user?.id;
      if (!ownerId) throw new Error('Không xác định được người dùng hiện tại.');
      const deleted = await deleteAgentMemory(ownerId, args.id);
      return { ok: deleted, deleted };
    },
  },

  // ======================== 2. FINANCE & ACCOUNTING ========================
  {
    name: 'finance_get_overview',
    label: 'Xem tổng quan Tài chính',
    category: 'finance',
    description: 'Lấy báo cáo tổng quan tài chính: dòng tiền, doanh thu, chi phí, lợi nhuận, công nợ, tồn quỹ Sổ Thu chi và số dư thực tế theo sao kê ngân hàng.',
    inputSchema: {
      type: 'object',
      properties: {
        dateFrom: { type: 'string', description: 'Từ ngày YYYY-MM-DD' },
        dateTo: { type: 'string', description: 'Đến ngày YYYY-MM-DD' },
        from: { type: 'string', description: 'Alias của dateFrom (YYYY-MM-DD)' },
        to: { type: 'string', description: 'Alias của dateTo (YYYY-MM-DD)' },
      },
    },
    handler: async (args, context) => {
      const dateFrom = args.dateFrom || args.from || '';
      const dateTo = args.dateTo || args.to || '';
      const [overview, bankSnapshot] = await Promise.all([
        callInternalErpApi(context, {
          method: 'GET',
          path: '/finance/overview',
          query: { ...(dateFrom ? { dateFrom } : {}), ...(dateTo ? { dateTo } : {}) },
        }),
        computeBankBalancesSnapshot(),
      ]);
      return {
        ...overview,
        bankBalancesSnapshot: bankSnapshot,
      };
    },
  },
  {
    name: 'finance_list_bank_accounts',
    label: 'Xem danh sách tài khoản ngân hàng và số dư',
    category: 'finance',
    description: 'Liệt kê toàn bộ tài khoản ngân hàng kèm số dư đầu kỳ, tổng thu/chi và số dư theo Sổ Thu chi đã ghi sổ, tổng thu/chi và số dư thực tế theo sao kê ngân hàng đã đồng bộ, cùng chênh lệch giao dịch chưa ghi sổ.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => computeBankBalancesSnapshot(),
  },
  {
    name: 'finance_list_bank_transactions',
    label: 'Tra cứu sao kê ngân hàng',
    category: 'finance',
    description: 'Tìm kiếm và lọc sao kê giao dịch ngân hàng theo tài khoản (UUID, tên ngân hàng hoặc số tài khoản), nội dung, đối tác, số tiền chính xác hoặc khoảng tiền, loại Thu/Chi, khoảng ngày và trạng thái đã/chưa ghi sổ.',
    inputSchema: {
      type: 'object',
      properties: {
        bankAccountId: { type: 'string', description: 'UUID, tên ngân hàng (VD: MBBank, TheSieuRe) hoặc số tài khoản' },
        search: { type: 'string', description: 'Từ khóa nội dung, đối tác, mã GD, ngày hoặc số tiền (VD: 450000, 450.000, ZaloPay, góp vốn)' },
        transferType: { type: 'string', enum: ['all', 'in', 'out'] },
        amount: { type: 'number', description: 'Số tiền chính xác (VND), ví dụ 450000 hoặc 2038' },
        minAmount: { type: 'number', description: 'Số tiền tối thiểu (VND)' },
        maxAmount: { type: 'number', description: 'Số tiền tối đa (VND)' },
        dateFrom: { type: 'string', description: 'Từ ngày YYYY-MM-DD' },
        dateTo: { type: 'string', description: 'Đến ngày YYYY-MM-DD' },
        unpostedOnly: { type: 'boolean', description: 'true để chỉ lấy các giao dịch chưa ghi Sổ Thu chi' },
        limit: { type: 'number', description: 'Số dòng tối đa (mặc định 50, tối đa 200)' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const searchRaw = String(args.search || '').trim();
      const searchAmount = parseSearchVndAmount(searchRaw);
      const exactAmount = parseOptionalPositiveAmount(args.amount);
      const minAmount = parseOptionalPositiveAmount(args.minAmount);
      const maxAmount = parseOptionalPositiveAmount(args.maxAmount);
      const rawType = normalizeText(args.transferType || 'all');
      const tType = (rawType === 'in' || rawType === 'thu') ? 'in' : (rawType === 'out' || rawType === 'chi') ? 'out' : 'all';
      const dateFrom = String(args.dateFrom || '').trim();
      const dateTo = String(args.dateTo || '').trim();
      const bankSelector = String(args.bankAccountId || '').trim();
      const resolvedBank = bankSelector ? await resolveBankAccountForMcp(bankSelector) : null;
      if (bankSelector && !resolvedBank) {
        return { totalMatched: 0, totalInVnd: 0, totalOutVnd: 0, items: [], note: `Không tìm thấy tài khoản ngân hàng "${bankSelector}".` };
      }

      const [rows, bankRows, cashRows] = await Promise.all([
        db.prepare('SELECT * FROM tax_hub_bank_transactions ORDER BY transaction_date DESC, created_at DESC').all(),
        db.prepare('SELECT id, bank_name, account_number FROM finance_bank_accounts').all(),
        db.prepare("SELECT id, code, category, source_document FROM finance_cash_transactions WHERE source_document LIKE 'bank-tx:%' AND status <> 'Đã hủy'").all(),
      ]);

      const bankById = new Map(bankRows.map((b) => [b.id, { bankName: b.bank_name, accountNumber: tryDecryptBankAccount(b.account_number) }]));
      const cashByBankTxId = new Map(cashRows.map((c) => [String(c.source_document || '').replace(/^bank-tx:/, ''), c]));

      const mapped = rows.map((r) => {
        const raw = safeJsonParse(r.raw_json, {});
        const amount = Math.round(Math.abs(Number(r.amount ?? raw.transferAmount ?? raw.amount ?? 0)));
        const balance = raw._statementBalance ?? raw.accumulated ?? raw.balance ?? raw.runningBalance ?? null;
        const counterparty = String(raw.counterAccountName || raw.counterparty || raw.senderName || raw.receiverName || '').trim();
        const bankInfo = bankById.get(r.bank_account_id) || null;
        const postedCash = cashByBankTxId.get(r.id) || null;
        return {
          id: r.id,
          bankAccountId: r.bank_account_id || '',
          bankName: bankInfo?.bankName || r.bank_brand || '',
          accountNumber: r.account_number || bankInfo?.accountNumber || '',
          date: r.transaction_date,
          transferType: r.transfer_type,
          type: r.transfer_type === 'in' ? 'Thu' : 'Chi',
          amount,
          balance: balance !== null && balance !== '' && Number.isFinite(Number(balance)) ? Number(balance) : null,
          content: r.content || '',
          paymentCode: r.payment_code || '',
          reference: r.reference_code || '',
          counterparty,
          provider: r.provider || '',
          isPostedToCash: Boolean(postedCash),
          cashVoucherCode: postedCash?.code || '',
          cashCategory: postedCash?.category || '',
        };
      });

      const filtered = mapped.filter((r) => {
        if (resolvedBank) {
          const matchedBank = r.bankAccountId
            ? r.bankAccountId === resolvedBank.id
            : (Boolean(resolvedBank.normAcc) && normalizeBankKey(r.accountNumber) === resolvedBank.normAcc);
          if (!matchedBank) return false;
        }
        const d = String(r.date || '').slice(0, 10);
        if (dateFrom && d < dateFrom) return false;
        if (dateTo && d > dateTo) return false;
        if (tType === 'in' && r.transferType !== 'in') return false;
        if (tType === 'out' && r.transferType !== 'out') return false;
        if (args.unpostedOnly && r.isPostedToCash) return false;
        if (exactAmount !== null && r.amount !== exactAmount) return false;
        if (minAmount !== null && r.amount < minAmount) return false;
        if (maxAmount !== null && r.amount > maxAmount) return false;
        if (searchRaw) {
          const amtHit = searchAmount !== null && r.amount === searchAmount;
          const textHit = matchesSearchTokens(
            `${r.content} ${r.paymentCode} ${r.reference} ${r.counterparty} ${r.accountNumber} ${r.bankName} ${r.date} ${r.amount} ${r.cashVoucherCode}`,
            searchRaw,
          );
          if (!amtHit && !textHit) return false;
        }
        return true;
      });
      return {
        totalMatched: filtered.length,
        unpostedMatchedCount: filtered.filter((r) => !r.isPostedToCash).length,
        totalInVnd: filtered.filter((r) => r.transferType === 'in').reduce((s, r) => s + r.amount, 0),
        totalOutVnd: filtered.filter((r) => r.transferType === 'out').reduce((s, r) => s + r.amount, 0),
        items: filtered.slice(0, limit),
      };
    },
  },
  {
    name: 'finance_sync_bank_gateway',
    label: 'Đồng bộ sao kê từ SePay / Pay2S',
    category: 'finance',
    description: 'Kéo giao dịch ngân hàng mới nhất từ cổng SePay hoặc Pay2S vào hệ thống.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: { type: 'string', enum: ['sepay', 'pay2s'], description: 'Cổng ngân hàng (mặc định sepay)' },
      },
    },
    handler: async (args, context) => {
      const prov = args.provider === 'pay2s' ? 'pay2s' : 'sepay';
      return callInternalErpApi(context, { method: 'POST', path: `/integrations/${prov}/sync-bank`, body: {} });
    },
  },
  {
    name: 'finance_audit_unposted_bank',
    label: 'Rà soát toàn bộ giao dịch ngân hàng chưa ghi sổ',
    category: 'finance',
    description: 'Quét 100% giao dịch ngân hàng/ví trung gian chưa ghi sổ trong 1 lệnh duy nhất: tách rõ theo từng tài khoản, phát hiện khoản không phải doanh thu (vốn góp, lãi, xác nhận liên kết), khoản chi, khoản thiếu mã đơn hàng cần xác minh, và khoản đã trùng hóa đơn phát hành (gồm cả chênh lệch phí gạch thẻ TheSieuRe). LUÔN ưu tiên gọi công cụ này đầu tiên khi người dùng hỏi kiểm tra các giao dịch chưa ghi sổ có gì sai không.',
    inputSchema: {
      type: 'object',
      properties: {
        bankAccountId: { type: 'string', description: 'Tùy chọn: lọc riêng 1 tài khoản (UUID, MBBank, TheSieuRe, số TK); bỏ trống để quét toàn bộ' },
      },
    },
    handler: async (args) => computeUnpostedBankForensicAudit({ bankAccountId: args.bankAccountId || '' }),
  },
  {
    name: 'finance_get_unposted_bank_preview',
    label: 'Kiểm tra giao dịch ngân hàng chưa ghi sổ',
    category: 'finance',
    description: 'Lấy danh sách và tóm tắt theo nhóm các giao dịch ngân hàng chưa ghi sang Sổ Thu chi (chấp nhận bankAccountId là UUID, tên ngân hàng như MBBank/TheSieuRe, hoặc số tài khoản; hỗ trợ lọc theo số tiền và từ khóa).',
    inputSchema: {
      type: 'object',
      properties: {
        bankAccountId: { type: 'string', description: 'UUID, tên ngân hàng (VD: MBBank, TheSieuRe) hoặc số tài khoản' },
        q: { type: 'string', description: 'Từ khóa nội dung, đối tác, ngày hoặc số tiền (VD: 450000, góp vốn, iNET)' },
        transferType: { type: 'string', enum: ['all', 'in', 'out'] },
        amount: { type: 'number', description: 'Lọc đúng số tiền (VND)' },
        minAmount: { type: 'number', description: 'Số tiền tối thiểu (VND)' },
        maxAmount: { type: 'number', description: 'Số tiền tối đa (VND)' },
        dateFrom: { type: 'string', description: 'Từ ngày YYYY-MM-DD' },
        dateTo: { type: 'string', description: 'Đến ngày YYYY-MM-DD' },
        limit: { type: 'number', description: 'Số dòng tối đa trả về (mặc định 50, tối đa 200)' },
      },
    },
    handler: async (args, context) => {
      const resolvedBank = args.bankAccountId ? await resolveBankAccountForMcp(args.bankAccountId) : null;
      const effectiveLimit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const exactAmt = parseOptionalPositiveAmount(args.amount);
      const minAmt = parseOptionalPositiveAmount(args.minAmount);
      const maxAmt = parseOptionalPositiveAmount(args.maxAmount);
      const res = await callInternalErpApi(context, {
        method: 'GET',
        path: '/tax-hub/bank-transactions/unposted-preview',
        query: {
          bankAccountId: resolvedBank?.id || args.bankAccountId,
          q: args.q,
          transferType: args.transferType || 'all',
          ...(exactAmt !== null ? { amount: exactAmt } : {}),
          ...(minAmt !== null ? { minAmount: minAmt } : {}),
          ...(maxAmt !== null ? { maxAmount: maxAmt } : {}),
          dateFrom: args.dateFrom,
          dateTo: args.dateTo,
          limit: effectiveLimit,
        },
      });
      const compactItems = (res.items || []).slice(0, effectiveLimit).map((it) => ({
        bankTxId: it.bankTxId,
        date: it.date,
        voucherType: it.voucherType,
        amount: it.amount,
        category: it.category,
        recipientOrPayer: it.recipientOrPayer,
        debitAccount: it.debitAccount,
        creditAccount: it.creditAccount,
        reference: it.reference || it.referenceCode || '',
        content: String(it.content || '').slice(0, 180),
        invoiceNumber: it.invoiceNumber || '',
        legalOk: Boolean(it.legalOk),
        ...(Array.isArray(it.legalErrors) && it.legalErrors.length ? { legalErrors: it.legalErrors } : {}),
      }));
      return {
        bankAccount: res.bankAccount,
        totalUnposted: res.totalUnposted,
        summary: res.summary || null,
        returnedCount: compactItems.length,
        truncated: Number(res.totalUnposted || 0) > compactItems.length,
        items: compactItems,
      };
    },
  },
  {
    name: 'finance_post_bank_to_cash',
    label: 'Ghi giao dịch ngân hàng sang Sổ Thu chi',
    category: 'finance',
    description: 'Ghi các giao dịch ngân hàng theo danh sách ids hoặc items tùy chỉnh sang Sổ Thu chi và Sổ Cái đúng luật kế toán. Đặt skipAutoDraftEInvoice=true nếu người dùng yêu cầu KHÔNG tạo nháp hóa đơn.',
    inputSchema: {
      type: 'object',
      properties: {
        bankAccountId: { type: 'string', description: 'UUID, tên ngân hàng (VD: MBBank, TheSieuRe) hoặc số tài khoản' },
        ids: { type: 'array', items: { type: 'string' }, description: 'Danh sách ID giao dịch ngân hàng cần ghi sổ' },
        items: {
          type: 'array',
          description: 'Tùy chọn: danh sách dòng có chỉnh tay { bankTxId, category, debitAccount, creditAccount, recipientOrPayer, description, status, skipAutoDraftEInvoice }',
          items: { type: 'object' },
        },
        defaultStatus: { type: 'string', enum: ['Đã hoàn thành', 'Chờ duyệt'] },
        skipAutoDraftEInvoice: { type: 'boolean', description: 'true để KHÔNG tự tạo bản nháp hóa đơn cho các dòng này' },
      },
      required: ['bankAccountId'],
    },
    handler: async (args, context) => {
      const resolvedBank = args.bankAccountId ? await resolveBankAccountForMcp(args.bankAccountId) : null;
      return callInternalErpApi(context, {
        method: 'POST',
        path: '/tax-hub/bank-transactions/post-to-cash',
        body: {
          bankAccountId: resolvedBank?.id || args.bankAccountId,
          ...(Array.isArray(args.ids) && args.ids.length ? { ids: args.ids } : {}),
          ...(Array.isArray(args.items) && args.items.length ? { items: args.items } : {}),
          defaultStatus: args.defaultStatus || 'Đã hoàn thành',
          skipAutoDraftEInvoice: Boolean(args.skipAutoDraftEInvoice),
        },
      });
    },
  },
  {
    name: 'finance_list_cash_transactions',
    label: 'Tra cứu Sổ Thu chi',
    category: 'finance',
    description: 'Tra cứu các phiếu Thu và phiếu Chi trong Sổ Thu chi theo loại phiếu, tài khoản ngân hàng, số tiền, ngày, bankTxId hoặc từ khóa (hỗ trợ sắp xếp theo ngày giao dịch hoặc thời gian tạo mới nhất).',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['all', 'Thu', 'Chi'] },
        bankAccountId: { type: 'string', description: 'UUID, tên ngân hàng hoặc số tài khoản' },
        bankTxId: { type: 'string', description: 'ID giao dịch ngân hàng nguồn (source_document = bank-tx:<id>)' },
        search: { type: 'string', description: 'Mã phiếu, nội dung, đối tác, ngày hoặc số tiền (VD: 2038, 2.038, 1đ, ZaloPay, lãi)' },
        amount: { type: 'number', description: 'Số tiền chính xác (VND)' },
        minAmount: { type: 'number', description: 'Số tiền tối thiểu (VND)' },
        maxAmount: { type: 'number', description: 'Số tiền tối đa (VND)' },
        dateFrom: { type: 'string', description: 'Từ ngày YYYY-MM-DD' },
        dateTo: { type: 'string', description: 'Đến ngày YYYY-MM-DD' },
        sortBy: { type: 'string', enum: ['transaction_date', 'created_at'], description: 'Sắp xếp theo ngày giao dịch hoặc vừa mới tạo (created_at)' },
        limit: { type: 'number', description: 'Số dòng tối đa (mặc định 50, tối đa 200)' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const searchRaw = String(args.search || '').trim();
      const searchAmount = parseSearchVndAmount(searchRaw);
      const exactAmount = parseOptionalPositiveAmount(args.amount);
      const minAmount = parseOptionalPositiveAmount(args.minAmount);
      const maxAmount = parseOptionalPositiveAmount(args.maxAmount);
      const rawCashType = normalizeText(args.type || 'all');
      const normalizedCashType = (rawCashType === 'thu' || rawCashType === 'in') ? 'Thu' : (rawCashType === 'chi' || rawCashType === 'out') ? 'Chi' : 'all';
      const dateFrom = String(args.dateFrom || '').trim();
      const dateTo = String(args.dateTo || '').trim();
      const bankSelector = String(args.bankAccountId || '').trim();
      const resolvedBank = bankSelector ? await resolveBankAccountForMcp(bankSelector) : null;
      const orderSql = args.sortBy === 'created_at'
        ? 'ORDER BY created_at DESC, transaction_date DESC'
        : 'ORDER BY transaction_date DESC, created_at DESC';
      const rows = await db.prepare(`SELECT * FROM finance_cash_transactions ${orderSql}`).all();
      const bankTxFilter = String(args.bankTxId || '').trim();
      const filtered = rows.filter((r) => {
        const d = String(r.transaction_date || '').slice(0, 10);
        const amt = Math.round(Math.abs(Number(r.amount || 0)));
        if (normalizedCashType !== 'all' && r.transaction_type !== normalizedCashType) return false;
        if (resolvedBank) {
          const hit = (r.source_account_id && r.source_account_id === resolvedBank.id)
            || (!r.source_account_id && normalizeText(r.account_name).includes(normalizeText(resolvedBank.bankName)));
          if (!hit) return false;
        }
        if (bankTxFilter && String(r.source_document || '') !== `bank-tx:${bankTxFilter}` && String(r.source_document || '') !== bankTxFilter) {
          return false;
        }
        if (dateFrom && d < dateFrom) return false;
        if (dateTo && d > dateTo) return false;
        if (exactAmount !== null && amt !== exactAmount) return false;
        if (minAmount !== null && amt < minAmount) return false;
        if (maxAmount !== null && amt > maxAmount) return false;
        if (searchRaw) {
          const amtHit = searchAmount !== null && amt === searchAmount;
          const textHit = matchesSearchTokens(
            `${r.code || ''} ${r.category || ''} ${r.counterparty || ''} ${r.payer_name || ''} ${r.note || ''} ${r.reference || ''} ${r.account_name || ''} ${r.transaction_date || ''} ${r.source_document || ''} ${amt}`,
            searchRaw,
          );
          if (!amtHit && !textHit) return false;
        }
        return true;
      });
      return {
        totalMatched: filtered.length,
        totalInVnd: filtered.filter((r) => r.transaction_type === 'Thu' && r.status !== 'Đã hủy').reduce((s, r) => s + Number(r.amount || 0), 0),
        totalOutVnd: filtered.filter((r) => r.transaction_type === 'Chi' && r.status !== 'Đã hủy').reduce((s, r) => s + Number(r.amount || 0), 0),
        items: filtered.slice(0, limit).map((r) => {
          const lines = safeJsonParse(r.journal_lines_json, []);
          const firstLine = Array.isArray(lines) && lines[0] ? lines[0] : {};
          return {
            id: r.id,
            code: r.code,
            type: r.transaction_type,
            source: r.source,
            date: r.transaction_date,
            category: r.category,
            recipientOrPayer: r.counterparty || r.payer_name || '',
            description: r.note || '',
            amount: Number(r.amount || 0),
            accountName: r.account_name || '',
            debitAccount: firstLine.debitAccount || firstLine.debit_account || '',
            creditAccount: firstLine.creditAccount || firstLine.credit_account || '',
            status: r.status,
            reference: r.reference || '',
            sourceDocument: r.source_document || '',
            createdAt: r.created_at || '',
          };
        }),
      };
    },
  },
  {
    name: 'finance_create_cash_voucher',
    label: 'Lập phiếu Thu / Chi mới',
    category: 'finance',
    description: 'Tạo một phiếu Thu hoặc phiếu Chi mới trong Sổ Thu chi (tự động kiểm tra chuẩn kế toán và hạch toán Sổ Cái).',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['Thu', 'Chi'] },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        category: { type: 'string' },
        recipientOrPayer: { type: 'string' },
        description: { type: 'string' },
        amount: { type: 'number' },
        debitAccount: { type: 'string' },
        creditAccount: { type: 'string' },
        accountName: { type: 'string' },
        status: { type: 'string', enum: ['Đã hoàn thành', 'Chờ duyệt'] },
      },
      required: ['type', 'date', 'category', 'recipientOrPayer', 'description', 'amount'],
    },
    handler: async (args, context) => callInternalErpApi(context, {
      method: 'POST',
      path: '/finance/cash-transactions',
      body: {
        type: args.type,
        date: args.date,
        voucherDate: args.date,
        category: args.category,
        recipientOrPayer: args.recipientOrPayer,
        description: args.description,
        amount: Number(args.amount),
        debitAccount: args.debitAccount || (args.type === 'Thu' ? '1111' : '642'),
        creditAccount: args.creditAccount || (args.type === 'Thu' ? '131' : '1111'),
        accountName: args.accountName || 'Quỹ tiền mặt',
        status: args.status || 'Đã hoàn thành',
      },
    }),
  },
  {
    name: 'finance_internal_transfer',
    label: 'Chuyển tiền nội bộ giữa các quỹ / ngân hàng',
    category: 'finance',
    description: 'Lập lệnh chuyển tiền nội bộ giữa tài khoản ngân hàng và quỹ tiền mặt.',
    inputSchema: {
      type: 'object',
      properties: {
        fromAccountId: { type: 'string' },
        toAccountId: { type: 'string' },
        amount: { type: 'number' },
        date: { type: 'string' },
        description: { type: 'string' },
      },
      required: ['fromAccountId', 'toAccountId', 'amount'],
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'POST', path: '/finance/internal-transfers', body: args }),
  },
  {
    name: 'finance_list_documents',
    label: 'Tra cứu Chứng từ Mua hàng / Bán hàng / Công nợ',
    category: 'finance',
    description: 'Liệt kê chứng từ bán hàng, mua hàng, hóa đơn thương mại và tình trạng thanh toán công nợ.',
    inputSchema: {
      type: 'object',
      properties: {
        documentType: { type: 'string', description: 'sale, purchase, hoặc bỏ trống để xem tất cả' },
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 30)));
      const needle = normalizeText(args.search || '');
      const rows = await db.prepare('SELECT * FROM finance_documents ORDER BY document_date DESC, created_at DESC LIMIT 1000').all();
      const filtered = rows.filter((r) => {
        if (args.documentType && r.document_type !== args.documentType) return false;
        if (needle && !normalizeText(`${r.code || ''} ${r.partner_name || ''} ${r.description || ''}`).includes(needle)) return false;
        return true;
      });
      return { totalMatched: filtered.length, items: filtered.slice(0, limit) };
    },
  },
  {
    name: 'finance_create_document',
    label: 'Tạo Chứng từ Mua hàng / Bán hàng mới',
    category: 'finance',
    description: 'Tạo chứng từ bán hàng hoặc mua hàng mới kèm dòng hàng hóa và thuế GTGT.',
    inputSchema: {
      type: 'object',
      properties: {
        documentType: { type: 'string', enum: ['sale', 'purchase'] },
        partnerName: { type: 'string' },
        documentDate: { type: 'string' },
        description: { type: 'string' },
        lines: { type: 'array', items: { type: 'object' } },
      },
      required: ['documentType', 'partnerName'],
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'POST', path: '/finance/documents', body: args }),
  },
  {
    name: 'finance_list_general_ledger',
    label: 'Tra cứu Sổ Cái kế toán',
    category: 'finance',
    description: 'Tra cứu bút toán Sổ Cái theo số hiệu tài khoản, chứng từ hoặc từ khóa diễn giải.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => queryCollectionScope('finance_general_ledger', args.search, args.limit),
  },
  {
    name: 'finance_create_ledger_entry',
    label: 'Ghi bút toán Sổ Cái tổng hợp',
    category: 'finance',
    description: 'Ghi nhận bút toán kế toán kép cân đối Nợ / Có trực tiếp vào Sổ Cái.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        description: { type: 'string' },
        lines: { type: 'array', items: { type: 'object' }, description: 'Mảng dòng bút toán { accountCode, debit, credit, description }' },
      },
      required: ['date', 'description', 'lines'],
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'POST', path: '/finance/general-ledger/entries', body: args }),
  },
  {
    name: 'finance_list_einvoices',
    label: 'Tra cứu Hóa đơn điện tử',
    category: 'finance',
    description: 'Liệt kê, kiểm tra chi tiết và tìm kiếm Hóa đơn điện tử theo số HĐ, mã tham chiếu, tên/MST người mua, số tiền, ngày lập, bankTxId, cashTransactionId hoặc trạng thái.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Số HĐ, mã tham chiếu, tên/MST người mua hoặc số tiền (VD: 2038, ZION)' },
        status: { type: 'string', description: 'draft, issued, adjusted, replaced, cancelled, failed...' },
        environment: { type: 'string', enum: ['all', 'production', 'sandbox'] },
        onlyMissingCash: { type: 'boolean', description: 'Chỉ xem hóa đơn đã xuất nhưng chưa có phiếu thu chi' },
        amount: { type: 'number', description: 'Tổng tiền hóa đơn chính xác (VND)' },
        minAmount: { type: 'number', description: 'Tổng tiền tối thiểu (VND)' },
        maxAmount: { type: 'number', description: 'Tổng tiền tối đa (VND)' },
        bankTxId: { type: 'string', description: 'Lọc theo ID giao dịch ngân hàng' },
        cashTransactionId: { type: 'string', description: 'Lọc theo ID phiếu Thu chi' },
        dateFrom: { type: 'string', description: 'Từ ngày YYYY-MM-DD' },
        dateTo: { type: 'string', description: 'Đến ngày YYYY-MM-DD' },
        sortBy: { type: 'string', enum: ['issued_date', 'created_at'], description: 'Sắp xếp theo ngày lập hoặc mới tạo nhất' },
        limit: { type: 'number', description: 'Số dòng tối đa (mặc định 50, tối đa 200)' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const searchRaw = String(args.search || '').trim();
      const searchAmount = parseSearchVndAmount(searchRaw);
      const exactAmount = parseOptionalPositiveAmount(args.amount);
      const minAmount = parseOptionalPositiveAmount(args.minAmount);
      const maxAmount = parseOptionalPositiveAmount(args.maxAmount);
      const statusFilter = String(args.status || '').trim();
      const dateFrom = String(args.dateFrom || '').trim();
      const dateTo = String(args.dateTo || '').trim();
      const orderSql = args.sortBy === 'created_at'
        ? 'ORDER BY created_at DESC, issued_date DESC'
        : 'ORDER BY issued_date DESC, created_at DESC';
      const rows = await db.prepare(`SELECT * FROM tax_hub_einvoices ${orderSql}`).all();
      const mapped = rows.map((r) => {
        const buyer = safeJsonParse(r.buyer_json, {});
        const items = safeJsonParse(r.items_json, []);
        const subtotal = Number(r.subtotal_amount || 0);
        const vatRate = Number(r.vat_rate ?? 0);
        const vatAmount = Number(r.vat_amount || 0);
        const totalAmount = Math.round(Number(r.total_amount || 0));
        const mathDelta = Math.abs((subtotal + vatAmount) - totalAmount);
        return {
          id: r.id,
          environment: r.environment || '',
          appCode: r.app_code || '',
          templateCode: r.template_code || '',
          invoiceSeries: r.invoice_series || '',
          invoiceNumber: r.invoice_number || '',
          referenceCode: r.reference_code || '',
          cqtCode: r.cqt_code || '',
          issuedDate: r.issued_date || '',
          buyerName: String(buyer.name || buyer.buyerName || buyer.legalName || '').trim(),
          buyerTaxCode: String(buyer.taxCode || buyer.tax_code || buyer.mst || '').trim(),
          subtotalAmount: subtotal,
          vatRate,
          vatAmount,
          totalAmount,
          itemCount: Array.isArray(items) ? items.length : 0,
          status: r.status || '',
          lastError: r.last_error || '',
          hasCashVoucher: Boolean(r.cash_transaction_id),
          cashTransactionId: r.cash_transaction_id || '',
          bankTxId: r.bank_tx_id || '',
          createdAt: r.created_at || '',
          mathMismatch: mathDelta > 1,
        };
      });
      const filtered = mapped.filter((r) => {
        const d = String(r.issuedDate || '').slice(0, 10);
        if (statusFilter && statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (args.environment && args.environment !== 'all' && r.environment !== args.environment) return false;
        if (args.onlyMissingCash && r.hasCashVoucher) return false;
        if (args.bankTxId && r.bankTxId !== String(args.bankTxId).trim()) return false;
        if (args.cashTransactionId && r.cashTransactionId !== String(args.cashTransactionId).trim()) return false;
        if (dateFrom && d < dateFrom) return false;
        if (dateTo && d > dateTo) return false;
        if (exactAmount !== null && r.totalAmount !== exactAmount) return false;
        if (minAmount !== null && r.totalAmount < minAmount) return false;
        if (maxAmount !== null && r.totalAmount > maxAmount) return false;
        if (searchRaw) {
          const amtHit = searchAmount !== null && r.totalAmount === searchAmount;
          const textHit = matchesSearchTokens(
            `${r.invoiceNumber} ${r.invoiceSeries} ${r.referenceCode} ${r.cqtCode} ${r.buyerName} ${r.buyerTaxCode} ${r.appCode} ${r.issuedDate} ${r.totalAmount} ${r.bankTxId} ${r.cashTransactionId}`,
            searchRaw,
          );
          if (!amtHit && !textHit) return false;
        }
        return true;
      });
      const statusCounts = {};
      for (const r of filtered) {
        statusCounts[r.status || 'unknown'] = (statusCounts[r.status || 'unknown'] || 0) + 1;
      }
      const globalSummary = await computeEInvoiceReconciliationSummary();
      return {
        totalMatched: filtered.length,
        statusCounts,
        totalAmountVnd: filtered.reduce((s, r) => s + r.totalAmount, 0),
        missingCashCount: filtered.filter((r) => !r.hasCashVoucher && Boolean(r.invoiceNumber)).length,
        mathMismatchCount: filtered.filter((r) => r.mathMismatch).length,
        globalSummary: {
          totalEinvoices: globalSummary.totalEinvoices,
          allStatusCounts: globalSummary.statusCounts,
          draftCount: globalSummary.draftCount,
          failedCount: globalSummary.failedCount,
          issuedCount: globalSummary.issuedCount,
          issuedTotalVnd: globalSummary.issuedTotalVnd,
          vatRateBreakdown: globalSummary.vatRateBreakdown,
          issuedMissingCashCount: globalSummary.issuedMissingCashCount,
          reconciliation: globalSummary.reconciliation,
        },
        items: filtered.slice(0, limit),
      };
    },
  },
  {
    name: 'finance_audit_einvoices',
    label: 'Kiểm toán tuân thủ pháp lý và đối chiếu Hóa đơn điện tử',
    category: 'finance',
    description: 'Chạy kiểm toán đầy đủ Hóa đơn điện tử: kiểm tra chuẩn thông tin người mua (NĐ 123/70/254), phân bổ thuế suất GTGT (8% vs 10%), lệch cộng tiền, thiếu mã CQT, hóa đơn đã xuất nhưng chưa có phiếu Thu chi, và số giao dịch thu bán hàng chưa xuất hóa đơn.',
    inputSchema: { type: 'object', properties: {} },
    handler: async (_args, context) => {
      const [buyerCompliance, fullAudit] = await Promise.all([
        callInternalErpApi(context, { method: 'GET', path: '/tax-hub/einvoices/compliance-audit' }),
        computeEInvoiceReconciliationSummary(),
      ]);
      const warnings = [];
      if (Number(buyerCompliance?.draftsNeedingFixCount || 0) > 0) {
        warnings.push(`Có ${buyerCompliance.draftsNeedingFixCount} hóa đơn nháp chưa chuẩn hóa tên người mua.`);
      }
      if (Number(buyerCompliance?.productionIssuedWithIssuesCount || 0) > 0) {
        warnings.push(`Có ${buyerCompliance.productionIssuedWithIssuesCount} hóa đơn production đã phát hành có lỗi thông tin người mua.`);
      }
      if (fullAudit.issuedMissingCashCount > 0) {
        warnings.push(`Có ${fullAudit.issuedMissingCashCount} hóa đơn đã phát hành (issued) nhưng chưa liên kết phiếu Thu chi hoặc giao dịch ngân hàng.`);
      }
      if (fullAudit.vatRateBreakdown.length > 1) {
        const ratesDesc = fullAudit.vatRateBreakdown.map((v) => `${v.vatRate}% (${v.count} HĐ, ${v.totalVnd} đ)`).join('; ');
        warnings.push(`Các hóa đơn đã xuất đang dùng nhiều mức thuế suất GTGT khác nhau: ${ratesDesc}. Cần kiểm tra xem dịch vụ/hàng hóa có đúng đối tượng giảm thuế 8% hay bắt buộc 10%.`);
      }
      if (fullAudit.mathMismatchCount > 0) {
        warnings.push(`Có ${fullAudit.mathMismatchCount} hóa đơn bị lệch cộng tiền (Tiền hàng + VAT khác Tổng tiền).`);
      }
      if (fullAudit.missingCqtCount > 0) {
        warnings.push(`Có ${fullAudit.missingCqtCount} hóa đơn đã phát hành nhưng thiếu mã cơ quan thuế (CQT).`);
      }
      if (fullAudit.reconciliation.cashRevenueUninvoicedCount > 0) {
        warnings.push(`Có ${fullAudit.reconciliation.cashRevenueUninvoicedCount} phiếu Thu doanh thu đã ghi sổ (${fullAudit.reconciliation.cashRevenueUninvoicedTotalVnd} đ) chưa liên kết hóa đơn điện tử.`);
      }
      if (fullAudit.reconciliation.unpostedBankInCount > 0) {
        warnings.push(`Còn ${fullAudit.reconciliation.unpostedBankInCount} giao dịch Thu trên sao kê ngân hàng chưa ghi Sổ Thu chi và chưa xuất hóa đơn.`);
      }
      return {
        buyerCompliance,
        summary: {
          totalEinvoices: fullAudit.totalEinvoices,
          statusCounts: fullAudit.statusCounts,
          issuedCount: fullAudit.issuedCount,
          issuedTotalVnd: fullAudit.issuedTotalVnd,
          vatRateBreakdown: fullAudit.vatRateBreakdown,
          missingCqtCount: fullAudit.missingCqtCount,
          missingInvoiceNumberCount: fullAudit.missingInvoiceNumberCount,
          mathMismatchCount: fullAudit.mathMismatchCount,
          issuedMissingCashCount: fullAudit.issuedMissingCashCount,
        },
        reconciliation: fullAudit.reconciliation,
        warnings,
        issuedMissingCashSample: fullAudit.issuedMissingCashSample,
        mathMismatchSample: fullAudit.mathMismatchSample,
      };
    },
  },
  {
    name: 'finance_sync_einvoice_drafts_from_cash',
    label: 'Tạo nháp Hóa đơn chờ phát hành từ Sổ Thu chi ngân hàng',
    category: 'finance',
    description: 'Tự động tạo bản nháp hóa đơn Chờ phát hành cho các khoản Thu doanh thu đã đi từ ngân hàng sang Sổ Thu chi nhưng chưa có hóa đơn (bỏ qua khoản không phải doanh thu và hóa đơn đã tồn tại).',
    inputSchema: {
      type: 'object',
      properties: {
        dateFrom: { type: 'string', description: 'Từ ngày YYYY-MM-DD (tùy chọn)' },
        dateTo: { type: 'string', description: 'Đến ngày YYYY-MM-DD (tùy chọn)' },
      },
    },
    handler: async (args, context) => callInternalErpApi(context, {
      method: 'POST',
      path: '/tax-hub/einvoices/sync-drafts-from-cash',
      body: { dateFrom: args.dateFrom || '', dateTo: args.dateTo || '' },
    }),
  },
  {
    name: 'finance_sync_einvoices',
    label: 'Đồng bộ Hóa đơn điện tử từ SePay',
    category: 'finance',
    description: 'Đồng bộ trạng thái và mã cơ quan thuế cho các hóa đơn điện tử từ SePay.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number' },
      },
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'POST', path: '/tax-hub/einvoices/batch-sync', body: { limit: Number(args.limit || 50) } }),
  },
  {
    name: 'finance_tax_estimate',
    label: 'Ước tính và tra cứu nghĩa vụ Thuế',
    category: 'finance',
    description: 'Tính toán ước tính thuế GTGT, TNDN, TNCN và các kỳ khai thuế hiện hành.',
    inputSchema: {
      type: 'object',
      properties: {
        period: { type: 'string', description: 'Kỳ thuế YYYY-MM hoặc YYYY-Q1' },
      },
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'GET', path: '/finance/tax/estimate', query: args }),
  },
  {
    name: 'finance_payroll_periods',
    label: 'Tra cứu Bảng lương và Kỳ lương',
    category: 'finance',
    description: 'Xem danh sách các kỳ lương đã chốt và dữ liệu bảng lương nhân viên.',
    inputSchema: { type: 'object', properties: {} },
    handler: async (_args, context) => callInternalErpApi(context, { method: 'GET', path: '/finance/payroll/posted-periods' }),
  },
  {
    name: 'finance_inventory_list',
    label: 'Tra cứu Kho hàng và Xuất nhập tồn',
    category: 'finance',
    description: 'Tra cứu danh mục hàng hóa, kho, giao dịch nhập xuất tồn và đối chiếu sổ cái kho.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => queryMultipleScopes(['finance_inventory', 'finance_inventory_transactions', 'finance_inventory_locations'], args.search, args.limit),
  },
  {
    name: 'finance_budgets_and_loans',
    label: 'Tra cứu Ngân sách, Tạm ứng và Vay vốn',
    category: 'finance',
    description: 'Xem kế hoạch ngân sách, đề nghị tạm ứng và danh mục hợp đồng vay vốn.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => queryMultipleScopes(['finance_budgets', 'finance_advances', 'finance_loans', 'finance_payment_requests'], args.search, args.limit),
  },

  // ======================== 3. HR & BUSINESS ========================
  {
    name: 'hr_list_employees',
    label: 'Tra cứu danh sách Nhân viên',
    category: 'hr',
    description: 'Tìm kiếm hồ sơ nhân viên theo tên, mã nhân viên, email, phòng ban, chức vụ hoặc trạng thái.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        department: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const searchStr = String(args.search || '').trim();
      const deptStr = String(args.department || '').trim();
      const rows = await db.prepare(`
        SELECT u.id, u.email, u.name, u.employee_code, u.role, u.role_code, u.is_active, u.updated_at AS user_updated_at,
               ep.phone, ep.department, ep.position, ep.employment_status, ep.join_date, ep.salary_base, ep.details_json, ep.updated_at AS profile_updated_at
        FROM users u
        LEFT JOIN employee_profiles ep ON ep.user_id = u.id
        ORDER BY COALESCE(ep.updated_at, u.updated_at) DESC
        LIMIT 1000
      `).all();
      const parsed = rows.map((r) => {
        const details = safeJsonParse(r.details_json, {});
        const fullName = String(r.name || details.fullName || details.name || '').trim();
        const employeeCode = String(r.employee_code || details.employeeCode || '').trim();
        return {
          id: r.id,
          employeeCode,
          fullName,
          email: r.email || '',
          phone: tryDecryptProfileField(r.phone || details.phone || ''),
          department: r.department || details.department || '',
          position: r.position || details.position || '',
          role: r.role || '',
          roleCode: r.role_code || '',
          isActive: Boolean(r.is_active),
          accountStatus: r.is_active ? 'Đang hoạt động' : 'Chưa kích hoạt',
          status: r.employment_status || (r.is_active ? 'Đang hoạt động' : 'Chưa kích hoạt'),
          joinDate: r.join_date || '',
          salaryBase: Number(r.salary_base || 0),
        };
      });
      const filtered = parsed.filter((r) => {
        if (deptStr && !matchesSearchTokens(r.department, deptStr)) return false;
        if (searchStr && !matchesSearchTokens(`${r.employeeCode} ${r.fullName} ${r.email} ${r.phone} ${r.position} ${r.department} ${r.role}`, searchStr)) return false;
        return true;
      });
      return {
        totalInSystem: parsed.length,
        totalMatched: filtered.length,
        employees: filtered.slice(0, limit),
      };
    },
  },
  {
    name: 'hr_create_employee',
    label: 'Thêm hồ sơ Nhân viên mới',
    category: 'hr',
    description: 'Tạo mới hồ sơ nhân viên trong phân hệ Nhân sự.',
    inputSchema: {
      type: 'object',
      properties: {
        fullName: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        department: { type: 'string' },
        position: { type: 'string' },
        startDate: { type: 'string' },
      },
      required: ['fullName'],
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'POST', path: '/employees', body: args }),
  },
  {
    name: 'hr_list_contracts',
    label: 'Tra cứu Hợp đồng lao động',
    category: 'hr',
    description: 'Xem danh sách hợp đồng lao động, ngày hiệu lực, mức lương và trạng thái.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 40)));
      const searchStr = String(args.search || '').trim();
      const rows = await db.prepare('SELECT * FROM contracts ORDER BY updated_at DESC LIMIT 1000').all();
      const filtered = searchStr
        ? rows.filter((r) => matchesSearchTokens(JSON.stringify(r), searchStr))
        : rows;
      return { totalMatched: filtered.length, contracts: filtered.slice(0, limit) };
    },
  },
  {
    name: 'hr_list_proposals',
    label: 'Tra cứu Đề xuất nhân viên',
    category: 'hr',
    description: 'Xem danh sách các đề xuất của nhân viên (chờ duyệt, đã duyệt, từ chối).',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['all', 'Chờ duyệt', 'Đã duyệt', 'Từ chối'] },
        search: { type: 'string' },
      },
    },
    handler: async (args) => {
      const searchStr = String(args.search || '').trim();
      const rows = await db.prepare('SELECT * FROM employee_proposals ORDER BY created_at DESC LIMIT 500').all();
      const filtered = rows.filter((r) => {
        if (args.status && args.status !== 'all' && r.status !== args.status) return false;
        if (searchStr && !matchesSearchTokens(`${r.code || ''} ${r.title || ''} ${r.content || ''}`, searchStr)) return false;
        return true;
      });
      return { totalMatched: filtered.length, proposals: filtered.slice(0, 50) };
    },
  },
  {
    name: 'business_list_org_and_travel',
    label: 'Tra cứu Doanh nghiệp (Đơn vị, Sơ đồ, Công tác)',
    category: 'business',
    description: 'Xem danh sách đơn vị tổ chức, phòng ban, sơ đồ doanh nghiệp và hồ sơ công tác.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => queryMultipleScopes(['business_org_units', 'business_travels', 'dropdown_positions'], args.search, args.limit),
  },
  {
    name: 'hr_list_recruitment_training_rewards',
    label: 'Tra cứu Tuyển dụng, Hội nhập, Đào tạo, Khen thưởng',
    category: 'hr',
    description: 'Tra cứu tin tuyển dụng, ứng viên, hội nhập nhân sự mới, đào tạo, đánh giá, khen thưởng và kỷ luật.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => queryMultipleScopes([
      'hr_job_openings',
      'hr_recruitment_candidates',
      'hr_onboarding_tasks',
      'hr_training_courses',
      'hr_performance_reviews',
      'hr_rewards',
      'hr_employee_history',
    ], args.search, args.limit),
  },

  // ======================== 4. SOCIAL INSURANCE & ATTENDANCE ========================
  {
    name: 'social_insurance_list',
    label: 'Tra cứu Bảo hiểm xã hội (BHXH)',
    category: 'social_insurance',
    description: 'Tra cứu danh sách tham gia BHXH, báo tăng/giảm, chế độ ốm đau/thai sản và đối chiếu cơ quan BHXH.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => queryMultipleScopes(['insurance_adjustments', 'insurance_regimes'], args.search, args.limit),
  },
  {
    name: 'attendance_get_timesheet_and_shifts',
    label: 'Tra cứu Chấm công, Ca làm việc và Ngày lễ',
    category: 'attendance',
    description: 'Xem dữ liệu chấm công, phân ca, danh sách ca làm việc và lịch nghỉ lễ.',
    inputSchema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'Tháng YYYY-MM' },
        search: { type: 'string' },
      },
    },
    handler: async (args, context) => {
      const [holidays, collections] = await Promise.all([
        callInternalErpApi(context, { method: 'GET', path: '/attendance/holidays' }).catch(() => ({ data: [] })),
        queryMultipleScopes(['attendance_shifts', 'attendance_shift_assignments', 'attendance_raw_data', 'leave_requests', 'attendance_overtime', 'attendance_timesheet_summary'], args.search, 30),
      ]);
      return { holidays, ...collections };
    },
  },
  {
    name: 'attendance_leave_entitlement',
    label: 'Tra cứu Quỹ phép năm nhân viên',
    category: 'attendance',
    description: 'Kiểm tra số ngày phép năm được hưởng, đã nghỉ và còn lại của nhân viên.',
    inputSchema: {
      type: 'object',
      properties: {
        employeeId: { type: 'string' },
        year: { type: 'number' },
      },
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'GET', path: '/attendance/leave-entitlement', query: args }),
  },

  // ======================== 5. CRM (CUSTOMERS & PARTNERS) ========================
  {
    name: 'crm_list_contacts',
    label: 'Tra cứu Khách hàng và Đối tác',
    category: 'crm',
    description: 'Tìm kiếm danh sách khách hàng, nhà cung cấp và đối tác trong CRM.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        contactType: { type: 'string', enum: ['all', 'customer', 'supplier', 'partner'] },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const needle = normalizeText(args.search || '');
      const rows = await db.prepare('SELECT * FROM crm_contacts ORDER BY updated_at DESC LIMIT 1000').all();
      const filtered = rows.filter((r) => {
        if (args.contactType && args.contactType !== 'all' && r.contact_type !== args.contactType) return false;
        if (needle && !normalizeText(`${r.code || ''} ${r.name || ''} ${r.tax_code || ''} ${r.phone || ''} ${r.email || ''}`).includes(needle)) return false;
        return true;
      });
      return {
        totalMatched: filtered.length,
        contacts: filtered.slice(0, limit).map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          contactType: r.contact_type,
          taxCode: r.tax_code,
          phone: r.phone,
          email: r.email,
          industry: r.industry,
        })),
      };
    },
  },
  {
    name: 'crm_create_contact',
    label: 'Thêm Khách hàng / Đối tác mới',
    category: 'crm',
    description: 'Tạo mới hồ sơ khách hàng, nhà cung cấp hoặc đối tác trong CRM.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        contactType: { type: 'string', enum: ['customer', 'supplier', 'partner'] },
        taxCode: { type: 'string' },
        phone: { type: 'string' },
        email: { type: 'string' },
        contactPerson: { type: 'string' },
      },
      required: ['name'],
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'POST', path: '/crm/contacts', body: args }),
  },
  {
    name: 'crm_loyalty_and_commissions',
    label: 'Tra cứu Tích điểm, Khuyến mãi và Hoa hồng',
    category: 'crm',
    description: 'Xem sổ điểm khách hàng thân thiết, chương trình khuyến mãi và hoa hồng kinh doanh.',
    inputSchema: { type: 'object', properties: {} },
    handler: async (_args, context) => {
      const [loyalty, commissions] = await Promise.all([
        callInternalErpApi(context, { method: 'GET', path: '/crm/loyalty' }).catch(() => null),
        callInternalErpApi(context, { method: 'GET', path: '/crm/commissions' }).catch(() => null),
      ]);
      return { loyalty, commissions };
    },
  },

  // ======================== 6. ASSETS ========================
  {
    name: 'assets_list_all',
    label: 'Tra cứu Tài sản, Cấp phát, Sửa chữa, Khấu hao',
    category: 'assets',
    description: 'Xem danh mục tài sản có phân trang đầy đủ (không cắt ngầm khi vượt 500 dòng), cấp phát thu hồi, bảo trì sửa chữa, điều chuyển, khấu hao và bản quyền phần mềm.',
    inputSchema: {
      type: 'object',
      properties: {
        section: { type: 'string', enum: ['all', 'allocations', 'repairs', 'transfers', 'depreciation', 'licenses'] },
        search: { type: 'string', description: 'Từ khóa tìm theo tên/mã tài sản (để trống để xem toàn bộ danh mục)' },
        limit: { type: 'number', description: 'Số dòng mỗi trang (mặc định 100, tối đa 500)' },
        offset: { type: 'number', description: 'Vị trí bắt đầu trang tiếp theo (mặc định 0)' },
      },
    },
    handler: async (args, context) => {
      const sec = args.section || 'all';
      if (sec === 'allocations') return callInternalErpApi(context, { method: 'GET', path: '/assets/allocations' });
      if (sec === 'repairs') return callInternalErpApi(context, { method: 'GET', path: '/assets/repairs' });
      if (sec === 'transfers') return callInternalErpApi(context, { method: 'GET', path: '/assets/transfers' });
      if (sec === 'depreciation') return callInternalErpApi(context, { method: 'GET', path: '/assets/depreciation-runs' });
      if (sec === 'licenses') return callInternalErpApi(context, { method: 'GET', path: '/assets/licenses' });
      const rawSearch = String(args.search || '').trim();
      const normSearch = normalizeText(rawSearch);
      const genericIgnore = new Set(['tai san', 'thu chi', 'sao ke', 'all', 'tat ca', 'danh muc']);
      const effectiveSearch = genericIgnore.has(normSearch) ? '' : rawSearch;
      const limit = Math.max(10, Math.min(500, Number(args.limit || 100)));
      const offset = Math.max(0, Number(args.offset || 0));

      const allRows = await db.prepare(
        "SELECT record_key, payload_json, updated_at FROM collection_records WHERE scope IN ('asset_items', 'assets') ORDER BY updated_at DESC, record_key ASC",
      ).all();
      const parsedAll = allRows.map((r) => ({ key: r.record_key, ...safeJsonParse(r.payload_json, {}) }));
      const filtered = effectiveSearch
        ? parsedAll.filter((a) => normalizeText(`${a.code || ''} ${a.name || ''} ${a.serialNumber || ''} ${a.department || ''} ${a.assignedTo || ''}`).includes(normalizeText(effectiveSearch)))
        : parsedAll;
      const pageItems = filtered.slice(offset, offset + limit);
      const remainingCount = Math.max(0, filtered.length - (offset + pageItems.length));

      return {
        checkedAt: nowIso(),
        totalAssetsInSystem: parsedAll.length,
        totalMatched: filtered.length,
        returnedCount: pageItems.length,
        remainingCount,
        truncated: remainingCount > 0,
        nextOffset: remainingCount > 0 ? offset + pageItems.length : null,
        filters: { search: effectiveSearch, limit, offset },
        items: pageItems,
      };
    },
  },
  {
    name: 'assets_find_candidates_from_finance',
    label: 'Tìm khoản mua tài sản từ Sổ Thu chi, Sao kê và Chứng từ mua hàng',
    category: 'assets',
    description: 'Quét và gộp chống trùng các khoản mua thiết bị từ Chứng từ mua hàng, Hóa đơn đầu vào, Sổ Thu chi và Sao kê ngân hàng, tự tách hàng mua để bán/giữ hộ/đi thuê khỏi thiết bị nội bộ chưa lập thẻ tài sản.',
    inputSchema: {
      type: 'object',
      properties: {
        includeAllOutflows: { type: 'boolean', description: 'true để trả thêm các khoản chi còn lại (mặc định true)' },
        periodPreset: { type: 'string', enum: ['', 'today', 'this_month', 'last_month', 'this_quarter', 'this_year', 'all'] },
        dateFrom: { type: 'string' },
        dateTo: { type: 'string' },
      },
    },
    handler: async (args, context) => {
      if (context?.user && String(context.user.role || '').trim().toUpperCase() !== 'ADMIN') {
        throw new Error('Không đủ quyền: chỉ quản trị viên/kế toán được phép quét khoản chi tài chính tìm ứng viên tài sản.');
      }
      return findAssetCandidatesFromFinance(db, {
        includeAllOutflows: args?.includeAllOutflows !== false,
        periodPreset: args?.periodPreset || '',
        dateFrom: args?.dateFrom || '',
        dateTo: args?.dateTo || '',
        companyId: args?.companyId || '',
      });
    },
  },
  {
    name: 'assets_create_item',
    label: 'Thêm Tài sản hoặc Công cụ dụng cụ mới vào Danh mục Tài sản',
    category: 'assets',
    description: 'Tạo mới 1 hoặc nhiều tài sản/CCDC vào phân hệ Tài sản (asset_items) đúng chuẩn pháp lý Thông tư 45/2013/TT-BTC (tự phân loại <30 triệu là Công cụ dụng cụ, >=30 triệu là TSCĐ hữu hình/vô hình, tự sinh mã tài sản hợp lệ và lưu lịch sử). Có thể tạo 1 tài sản qua các trường trực tiếp hoặc tạo hàng loạt bằng mảng items.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Tên tài sản hoặc công cụ dụng cụ (dùng khi tạo 1 tài sản)' },
        code: { type: 'string', description: 'Mã tài sản (tùy chọn, bỏ trống sẽ tự cấp chuẩn TS-YYYY-XXXX)' },
        originalPrice: { type: 'number', description: 'Nguyên giá / giá mua (VND, số nguyên >= 0)' },
        purchaseDate: { type: 'string', description: 'Ngày mua YYYY-MM-DD' },
        category: {
          type: 'string',
          enum: ['Thiết bị IT', 'Máy chủ & Hạ tầng IDC', 'Nội thất văn phòng', 'Phương tiện & Vận chuyển', 'Máy móc & Thiết bị kỹ thuật'],
        },
        assetClass: {
          type: 'string',
          enum: ['Công cụ dụng cụ', 'Tài sản cố định hữu hình', 'Tài sản cố định vô hình'],
          description: 'Tùy chọn: bỏ trống sẽ tự chọn Công cụ dụng cụ nếu <30 triệu hoặc Tài sản cố định hữu hình nếu >=30 triệu',
        },
        depreciationMonths: { type: 'number', description: 'Thời gian phân bổ / khấu hao theo tháng (mặc định 12 cho CCDC, 36 cho TSCĐ IT)' },
        supplier: { type: 'string', description: 'Nhà cung cấp / đơn vị bán' },
        department: { type: 'string', description: 'Phòng ban sử dụng' },
        assignedTo: { type: 'string', description: 'Người quản lý / sử dụng' },
        location: { type: 'string', description: 'Vị trí đặt tài sản' },
        status: { type: 'string', enum: ['Đang sử dụng', 'Trong kho', 'Đang sửa chữa'] },
        model: { type: 'string', description: 'Model / Số seri / cấu hình ngắn' },
        specs: { type: 'string', description: 'Thông số kỹ thuật chi tiết' },
        ownershipProof: { type: 'string', description: 'Số phiếu chi, mã giao dịch ngân hàng hoặc hóa đơn chứng minh quyền sở hữu' },
        notes: { type: 'string', description: 'Ghi chú nguồn chứng từ / diễn giải' },
        items: {
          type: 'array',
          description: 'Tùy chọn: truyền mảng nhiều tài sản để tạo hàng loạt trong 1 lệnh',
          items: { type: 'object' },
        },
      },
    },
    handler: async (args, context) => {
      const list = Array.isArray(args.items) && args.items.length > 0 ? args.items : [args];
      const todayVn = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const actorName = context?.user?.name || context?.user?.email || 'Vico AI';
      const validCategories = new Set([
        'Thiết bị IT',
        'Nội thất văn phòng',
        'Phương tiện & Vận chuyển',
        'Máy chủ & Hạ tầng IDC',
        'Máy móc & Thiết bị kỹ thuật',
      ]);

      const created = [];
      for (const rawItem of list) {
        const name = String(rawItem?.name || '').trim();
        if (!name) throw new Error('Thiếu tên tài sản cần thêm.');
        const origPrice = Math.max(0, Math.round(Number(rawItem?.originalPrice ?? rawItem?.amount ?? 0)));
        let purchaseDate = String(rawItem?.purchaseDate || rawItem?.date || todayVn).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) || purchaseDate > todayVn) purchaseDate = todayVn;

        const year = purchaseDate.slice(0, 4);
        const code = String(rawItem?.code || `TS-${year}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`).trim().toUpperCase();
        const category = validCategories.has(String(rawItem?.category || '').trim())
          ? String(rawItem.category).trim()
          : 'Thiết bị IT';

        // Enforce Thông tư 45/2013/TT-BTC: < 30.000.000 VND must be Công cụ dụng cụ
        let assetClass = String(rawItem?.assetClass || '').trim();
        if (!assetClass || (assetClass !== 'Công cụ dụng cụ' && origPrice < 30_000_000)) {
          assetClass = origPrice >= 30_000_000 ? 'Tài sản cố định hữu hình' : 'Công cụ dụng cụ';
        }
        const defaultMonths = assetClass === 'Công cụ dụng cụ' ? 12 : 36;
        const depMonths = Math.max(1, Math.min(600, Math.round(Number(rawItem?.depreciationMonths || defaultMonths))));
        const key = crypto.randomUUID();
        const ts = nowIso();
        const record = {
          key,
          code,
          barcode: String(rawItem?.barcode || '').trim().toUpperCase(),
          name,
          category,
          assetClass,
          ...(assetClass !== 'Công cụ dụng cụ' ? { usefulLifeGroup: 'management_it' } : {}),
          model: String(rawItem?.model || '').trim(),
          purchaseDate,
          supplier: String(rawItem?.supplier || 'Nhà cung cấp').trim(),
          originalPrice: origPrice,
          depreciationMonths: depMonths,
          accumulatedDepreciation: 0,
          netBookValue: origPrice,
          location: String(rawItem?.location || 'Văn phòng chính').trim(),
          assignedTo: String(rawItem?.assignedTo || 'Chưa cấp phát').trim(),
          department: String(rawItem?.department || 'Phòng Công nghệ thông tin').trim(),
          status: ['Đang sử dụng', 'Trong kho', 'Đang sửa chữa'].includes(String(rawItem?.status || ''))
            ? String(rawItem.status)
            : 'Đang sử dụng',
          warrantyExpiry: String(rawItem?.warrantyExpiry || '').trim(),
          specs: String(rawItem?.specs || '').trim(),
          ownershipProof: String(rawItem?.ownershipProof || '').trim(),
          notes: String(rawItem?.notes || '').trim(),
          history: [
            {
              key: crypto.randomUUID(),
              date: ts,
              action: 'Thêm tài sản vào danh mục',
              actor: actorName,
              note: rawItem?.ownershipProof
                ? `Khởi tạo từ chứng từ ${rawItem.ownershipProof}`
                : 'Khởi tạo hồ sơ tài sản qua Vico.',
            },
          ],
        };

        let savedRecord = record;
        if (context?.authHeader || context?.cookieHeader) {
          const apiRes = await callInternalErpApi(context, {
            method: 'POST',
            path: '/collections/asset_items',
            body: { record },
          });
          savedRecord = apiRes?.record || record;
        } else {
          await db.prepare(`
            INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
            VALUES (?, 'asset_items', ?, ?, ?, ?, ?)
          `).run(crypto.randomUUID(), key, context?.user?.id || 'system', JSON.stringify(record), ts, ts);
        }

        created.push({
          key: savedRecord.key || key,
          code: savedRecord.code || code,
          name: savedRecord.name || name,
          category: savedRecord.category || category,
          assetClass: savedRecord.assetClass || assetClass,
          purchaseDate: savedRecord.purchaseDate || purchaseDate,
          originalPrice: Number(savedRecord.originalPrice ?? origPrice),
          depreciationMonths: Number(savedRecord.depreciationMonths ?? depMonths),
          status: savedRecord.status || record.status,
          ownershipProof: savedRecord.ownershipProof || '',
        });
      }

      return {
        ok: true,
        createdCount: created.length,
        totalOriginalPriceVnd: created.reduce((s, x) => s + x.originalPrice, 0),
        items: created,
      };
    },
  },

  // ======================== 7. WORKFLOWS, MEETING ROOMS, SERVICES ========================
  {
    name: 'workflows_list',
    label: 'Tra cứu Quy trình và Yêu cầu phê duyệt',
    category: 'workflows',
    description: 'Xem danh sách các quy trình mẫu và yêu cầu phê duyệt đang chạy trong doanh nghiệp.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => queryMultipleScopes(['workflows', 'workflow_requests', 'workflow_blueprints'], args.search, args.limit),
  },
  {
    name: 'meeting_rooms_list',
    label: 'Tra cứu Phòng họp và Lịch đặt phòng',
    category: 'services',
    description: 'Xem danh sách phòng họp và lịch đặt phòng hiện tại.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
      },
    },
    handler: async (args) => queryMultipleScopes(['meeting_rooms', 'room_bookings'], args.search, 40),
  },
  {
    name: 'services_list_sla',
    label: 'Tra cứu Dịch vụ doanh nghiệp và SLA',
    category: 'services',
    description: 'Xem danh mục dịch vụ doanh nghiệp và cam kết SLA.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
      },
    },
    handler: async (args) => queryMultipleScopes(['enterprise_services', 'services_sla'], args.search, 40),
  },

  // ======================== 8. DOCUMENTS & FILES ========================
  {
    name: 'documents_list',
    label: 'Tra cứu Tài liệu văn bản',
    category: 'documents',
    description: 'Liệt kê các tài liệu soạn thảo trong phân hệ Tài liệu.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
      },
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'GET', path: '/documents', query: args }),
  },
  {
    name: 'documents_create',
    label: 'Tạo Tài liệu văn bản mới',
    category: 'documents',
    description: 'Tạo một tài liệu mới trong phân hệ Tài liệu.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['title'],
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'POST', path: '/documents', body: args }),
  },
  {
    name: 'files_list_and_create_folder',
    label: 'Quản lý Thư mục và Tệp tin',
    category: 'documents',
    description: 'Liệt kê thư mục/tệp tin (action="list") hoặc tạo thư mục mới (action="create_folder").',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'create_folder'] },
        parentId: { type: 'string' },
        name: { type: 'string' },
      },
      required: ['action'],
    },
    handler: async (args, context) => {
      if (args.action === 'create_folder') {
        return callInternalErpApi(context, { method: 'POST', path: '/files/folders', body: { name: args.name || 'Thư mục mới', parentId: args.parentId || null } });
      }
      return callInternalErpApi(context, { method: 'GET', path: '/files', query: { parentId: args.parentId } });
    },
  },

  // ======================== 9. TICKETS, TASKS, PLANS ========================
  {
    name: 'tickets_and_incidents_list',
    label: 'Tra cứu Ticket hỗ trợ và Sự cố',
    category: 'tickets',
    description: 'Xem danh sách yêu cầu hỗ trợ (Ticket) và báo cáo sự cố trong doanh nghiệp.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => queryMultipleScopes(['tickets', 'ticket_incidents'], args.search, args.limit),
  },
  {
    name: 'tasks_list_and_create',
    label: 'Xem hoặc tạo Công việc / Kế hoạch',
    category: 'tasks',
    description: 'Liệt kê công việc hiện có (action="list") hoặc tạo công việc mới (action="create").',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'create'] },
        search: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string' },
        dueDate: { type: 'string' },
      },
      required: ['action'],
    },
    handler: async (args, context) => {
      if (args.action === 'create') {
        return callInternalErpApi(context, {
          method: 'POST',
          path: '/tasks',
          body: {
            title: args.title || 'Công việc mới từ AI Agent',
            description: args.description || '',
            priority: args.priority || 'Trung bình',
            dueDate: args.dueDate || undefined,
          },
        });
      }
      const searchStr = String(args.search || '').trim();
      const rows = await db.prepare('SELECT * FROM tasks ORDER BY updated_at DESC LIMIT 200').all();
      const filtered = searchStr
        ? rows.filter((r) => matchesSearchTokens(`${r.code || ''} ${r.title || ''} ${r.description || ''} ${r.status || ''}`, searchStr))
        : rows;
      return { totalMatched: filtered.length, tasks: filtered.slice(0, 40) };
    },
  },
  {
    name: 'plans_list_okr_roadmap',
    label: 'Tra cứu Kế hoạch, OKR và Lộ trình chiến lược',
    category: 'tasks',
    description: 'Xem các kế hoạch, mục tiêu OKR, cột mốc và lộ trình chiến lược của công ty.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
      },
    },
    handler: async (args) => queryMultipleScopes(['plan_reports', 'strategic_roadmap', 'okrs', 'plan_milestones'], args.search, 40),
  },

  // ======================== 10. NOTIFICATIONS, CHAT, ADMIN, SETTINGS ========================
  {
    name: 'notifications_list_and_broadcast',
    label: 'Xem Thông báo và Phát thông báo toàn hệ thống',
    category: 'notifications',
    description: 'Xem danh sách thông báo (action="list") hoặc phát thông báo toàn công ty (action="broadcast").',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'broadcast'] },
        title: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['action'],
    },
    handler: async (args, context) => {
      if (args.action === 'broadcast') {
        return callInternalErpApi(context, {
          method: 'POST',
          path: '/admin/system/broadcasts',
          body: { title: args.title || 'Thông báo từ AI Agent', content: args.content || '' },
        });
      }
      return callInternalErpApi(context, { method: 'GET', path: '/notifications' });
    },
  },
  {
    name: 'system_send_email',
    label: 'Gửi Email qua cấu hình SMTP của ERP',
    category: 'notifications',
    description: 'Gửi email thực tế từ hệ thống ERP tới địa chỉ người nhận.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string' },
        subject: { type: 'string' },
        html: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['to', 'subject'],
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'POST', path: '/system/send-email', body: args }),
  },
  {
    name: 'admin_list_users_and_roles',
    label: 'Quản trị Người dùng và Vai trò phân quyền',
    category: 'admin',
    description: 'Xem danh sách tài khoản người dùng và tổng quan vai trò phân quyền trong hệ thống.',
    inputSchema: { type: 'object', properties: {} },
    handler: async (_args, context) => {
      const [users, roles] = await Promise.all([
        callInternalErpApi(context, { method: 'GET', path: '/users' }).catch(() => ({ users: [] })),
        callInternalErpApi(context, { method: 'GET', path: '/admin/roles/overview' }).catch(() => null),
      ]);
      return { users, roles };
    },
  },
  {
    name: 'admin_list_audit_logs',
    label: 'Tra cứu Nhật ký kiểm toán hệ thống',
    category: 'admin',
    description: 'Xem lịch sử thao tác, nhật ký bảo mật và kiểm toán trên toàn hệ thống ERP.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number' },
      },
    },
    handler: async (args, context) => callInternalErpApi(context, { method: 'GET', path: '/admin/audit-logs', query: { limit: Number(args.limit || 50) } }),
  },
  {
    name: 'admin_backups_and_integrity',
    label: 'Kiểm tra Sao lưu và Toàn vẹn dữ liệu',
    category: 'admin',
    description: 'Xem danh sách bản sao lưu và báo cáo kiểm tra toàn vẹn cơ sở dữ liệu.',
    inputSchema: { type: 'object', properties: {} },
    handler: async (_args, context) => {
      const [backups, integrity] = await Promise.all([
        callInternalErpApi(context, { method: 'GET', path: '/admin/backups' }).catch(() => null),
        callInternalErpApi(context, { method: 'GET', path: '/admin/integrity' }).catch(() => null),
      ]);
      return { backups, integrity };
    },
  },
  {
    name: 'admin_company_and_settings',
    label: 'Xem Thông tin Doanh nghiệp và Cài đặt hệ thống',
    category: 'admin',
    description: 'Đọc hồ sơ doanh nghiệp, mã số thuế, thông tin pháp nhân và cấu hình hệ thống.',
    inputSchema: { type: 'object', properties: {} },
    handler: async (_args, context) => {
      const [profile, identity] = await Promise.all([
        callInternalErpApi(context, { method: 'GET', path: '/system/company-profile' }).catch(() => null),
        callInternalErpApi(context, { method: 'GET', path: '/system/company-identity' }).catch(() => null),
      ]);
      return { profile, identity };
    },
  },
  {
    name: 'digital_signature_list',
    label: 'Tra cứu Chữ ký số và Chứng thư số',
    category: 'admin',
    description: 'Xem danh sách chứng thư số và lịch sử ký số trong doanh nghiệp.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
      },
    },
    handler: async (args) => queryMultipleScopes(['finance_digital_signatures', 'employee_digisigs', 'employee_signing_logs'], args.search, 30),
  },
  {
    name: 'finance_vat_three_way_reconcile',
    label: 'Đối chiếu thuế GTGT 3 chiều và dự tính khấu trừ cuối kỳ',
    category: 'Tài chính',
    description: 'Đối chiếu 3 chiều giữa HĐĐT (bán ra/mua vào), Tờ khai 01/GTGT và Sổ Cái TK 1331/33311, đồng thời xem trước bút toán khấu trừ GTGT cuối kỳ (Nợ 33311 / Có 1331).',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Ngày bắt đầu YYYY-MM-DD' },
        to: { type: 'string', description: 'Ngày kết thúc YYYY-MM-DD' },
      },
    },
    handler: async (args) => {
      const year = new Date().getFullYear();
      const from = String(args.from || `${year}-01-01`).slice(0, 10);
      const to = String(args.to || `${year}-12-31`).slice(0, 10);
      const [outRows, inRows, glRows] = await Promise.all([
        db.prepare("SELECT * FROM tax_hub_einvoices WHERE status NOT IN ('cancelled', 'voided_draft')").all(),
        db.prepare("SELECT * FROM finance_input_einvoices WHERE status <> 'cancelled'").all().catch(() => []),
        db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all(),
      ]);
      const inputInvoices = inRows;
      const glEntries = glRows.map((r) => safeJsonParse(r.payload_json, {}));
      const threeWay = computeThreeWayVatReconciliation({
        from,
        to,
        outputInvoices: outRows,
        inputInvoices,
        glEntries,
      });
      const closingPreview = computeVatClosingNetting({
        period: `${from.slice(0, 7)}`,
        from,
        to,
        deductibleInputVat: threeWay?.input?.portal?.eligibleVatAmount ?? threeWay?.input?.portal?.vatAmount ?? 0,
        outputVat: threeWay?.output?.portal?.vatAmount ?? 0,
        glEntries,
      });
      return { from, to, threeWay, closingPreview };
    },
  },
  {
    name: 'finance_list_voucher_trash',
    label: 'Xem Thùng rác chứng từ kế toán (lưu giữ 1 năm)',
    category: 'Tài chính',
    description: 'Tra cứu các chứng từ kế toán đã xóa mềm trong Thùng rác (lưu 365 ngày) và danh sách số chứng từ đã cấp được bảo toàn.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Số lượng tối đa (mặc định 50)' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const rows = await db.prepare("SELECT id, scope, record_key, payload_json, deleted_at FROM trash_items WHERE scope LIKE 'finance_%' OR scope = 'payroll' ORDER BY deleted_at DESC LIMIT ?").all(limit);
      const preservedRow = await db.prepare("SELECT value_json FROM kv_store WHERE key = 'finance_preserved_voucher_numbers' LIMIT 1").get();
      const preserved = preservedRow ? safeJsonParse(preservedRow.value_json, []) : [];
      return {
        trashCount: rows.length,
        preservedNumberCount: Array.isArray(preserved) ? preserved.length : 0,
        items: rows.map((r) => {
          const p = safeJsonParse(r.payload_json, {});
          return {
            id: r.id,
            scope: r.scope,
            voucherCode: p.voucherCode || p.code || r.record_key,
            entryDate: p.entryDate || p.date || '',
            amount: Number(p.amount || p.totalAmount || 0),
            deletedAt: r.deleted_at,
          };
        }),
      };
    },
  },
  {
    name: 'finance_list_voucher_numbering',
    label: 'Xem quy tắc đánh số 30 loại chứng từ kế toán',
    category: 'Tài chính',
    description: 'Tra cứu quy tắc tiền tố, số chữ số, chu kỳ reset và số tiếp theo của 30 loại chứng từ (HDBR khóa theo HĐĐT).',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const row = await db.prepare("SELECT value_json FROM kv_store WHERE key = 'finance_voucher_numbering_rules' LIMIT 1").get();
      const saved = row ? safeJsonParse(row.value_json, []) : [];
      const rules = mergeVoucherNumberingRules(Array.isArray(saved) ? saved : DEFAULT_VOUCHER_NUMBERING_RULES);
      return { totalTypes: rules.length, rules };
    },
  },
  {
    name: 'finance_list_transaction_codes',
    label: 'Tra cứu Mã giao dịch và Mã thống kê 5 chiều',
    category: 'Tài chính',
    description: 'Xem danh sách Mã giao dịch định khoản sẵn (Nợ/Có mẫu) và Mã thống kê 5 chiều (Bộ phận, Công trình/Dự án, Hợp đồng, Lệnh sản xuất, Khoản mục chi phí).',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const [txRow, statRow] = await Promise.all([
        db.prepare("SELECT value_json FROM kv_store WHERE key = 'finance_transaction_codes' LIMIT 1").get(),
        db.prepare("SELECT value_json FROM kv_store WHERE key = 'finance_stat_codes' LIMIT 1").get(),
      ]);
      const txSaved = txRow ? safeJsonParse(txRow.value_json, []) : [];
      const statSaved = statRow ? safeJsonParse(statRow.value_json, []) : [];
      return {
        transactionCodes: Array.isArray(txSaved) && txSaved.length ? txSaved : DEFAULT_TRANSACTION_CODES,
        dimensions: STAT_DIMENSIONS,
        statCodes: Array.isArray(statSaved) ? statSaved : [],
      };
    },
  },
  {
    name: 'finance_dimension_profit_loss',
    label: 'Báo cáo Lãi lỗ quản trị theo 5 chiều thống kê',
    category: 'Tài chính',
    description: 'Tổng hợp doanh thu, chi phí và lãi lỗ ròng bằng số nguyên lớn BigInt theo chiều Bộ phận, Dự án, Hợp đồng, Lệnh sản xuất hoặc Khoản mục chi phí.',
    inputSchema: {
      type: 'object',
      properties: {
        dimension: { type: 'string', description: 'department | project | contract | production_order | cost_item' },
        from: { type: 'string', description: 'YYYY-MM-DD' },
        to: { type: 'string', description: 'YYYY-MM-DD' },
      },
    },
    handler: async (args) => {
      const dimension = String(args.dimension || 'department');
      const [glRows, statRow] = await Promise.all([
        db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all(),
        db.prepare("SELECT value_json FROM kv_store WHERE key = 'finance_stat_codes' LIMIT 1").get(),
      ]);
      return computeDimensionProfitLossReport(
        glRows.map((r) => safeJsonParse(r.payload_json, {})),
        dimension,
        statRow ? safeJsonParse(statRow.value_json, []) : [],
        { from: args.from || '', to: args.to || '' },
      );
    },
  },
  {
    name: 'finance_loans_maturity_split',
    label: 'Phân tách nợ vay ngắn hạn 3411 và dài hạn 3412',
    category: 'Tài chính',
    description: 'Tự động tách dư nợ vay theo kỳ hạn <=12 tháng (TK 3411) và >12 tháng (TK 3412), dự báo trả nợ 30 ngày / 6 tháng và đối chiếu Sổ cái TK 341.',
    inputSchema: {
      type: 'object',
      properties: {
        asOfDate: { type: 'string', description: 'Ngày báo cáo YYYY-MM-DD' },
      },
    },
    handler: async (args) => {
      const asOfDate = String(args.asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const [loanRows, eventRows, glRows] = await Promise.all([
        db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_loans'").all(),
        db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_loan_events'").all(),
        db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all(),
      ]);
      return computeLoanMaturitySplit(
        loanRows.map((r) => safeJsonParse(r.payload_json, {})),
        eventRows.map((r) => safeJsonParse(r.payload_json, {})),
        glRows.map((r) => safeJsonParse(r.payload_json, {})),
        asOfDate,
      );
    },
  },
  {
    name: 'finance_customer_credit_limits',
    label: 'Kiểm tra hạn mức tín dụng khách hàng',
    category: 'Tài chính',
    description: 'Xem hạn mức công nợ đã cấp, dư nợ phải thu hiện tại (TK 131) và cảnh báo khách hàng sắp vượt hoặc vượt hạn mức.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const [limitsRow, contacts, docs] = await Promise.all([
        db.prepare("SELECT value_json FROM kv_store WHERE key = 'finance_customer_credit_limits' LIMIT 1").get(),
        db.prepare('SELECT id, code, name, contact_type, credit_limit, status FROM crm_contacts').all().catch(() => []),
        db.prepare("SELECT id, document_type, partner_name, amount, paid_amount, status FROM finance_documents WHERE document_type = 'sale' AND status <> 'Đã hủy'").all().catch(() => []),
      ]);
      const limitsMap = limitsRow ? safeJsonParse(limitsRow.value_json, {}) : {};
      const recMap = new Map();
      for (const d of docs) {
        const rem = Math.max(0, Math.round(Number(d.amount || 0)) - Math.round(Number(d.paid_amount || 0)));
        const k = String(d.partner_name || '').trim();
        if (k && rem > 0) recMap.set(k, (recMap.get(k) || 0) + rem);
      }
      const items = contacts.map((c) => {
        const key = String(c.id || c.code || '');
        const lim = limitsMap[key] || {};
        return evaluateCustomerCreditLimit({
          customerKey: key,
          customerName: String(c.name || ''),
          creditLimitVnd: Number(lim.creditLimitVnd || c.credit_limit || 0),
          currentReceivableVnd: recMap.get(String(c.name || '').trim()) || recMap.get(key) || 0,
        });
      }).filter((x) => x.creditLimitVnd > 0 || x.currentReceivableVnd > 0);
      return { totalTracked: items.length, exceededCount: items.filter((i) => i.status === 'exceeded').length, items };
    },
  },
  {
    name: 'finance_migration_batches',
    label: 'Lịch sử đợt chuyển đổi dữ liệu Excel',
    category: 'Tài chính',
    description: 'Xem danh sách các đợt chuyển đổi dữ liệu đầu kỳ từ tệp Excel 1 workbook, trạng thái đã nhập hoặc đã hoàn tác.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const row = await db.prepare("SELECT value_json FROM kv_store WHERE key = 'finance_migration_batches' LIMIT 1").get();
      const batches = row ? safeJsonParse(row.value_json, []) : [];
      return { total: Array.isArray(batches) ? batches.length : 0, batches };
    },
  },
  {
    name: 'finance_fx_rates_and_revaluation',
    label: 'Xem bảng tỷ giá ngoại tệ và quy tắc đánh giá TK 4131',
    category: 'Tài chính',
    description: 'Tra cứu tỷ giá mua/bán ngoại tệ (USD, EUR, JPY, CNY...) phục vụ hạch toán và đánh giá lại tỷ giá cuối kỳ TK 4131.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const row = await db.prepare("SELECT value_json FROM kv_store WHERE key = 'finance_fx_rates' LIMIT 1").get();
      return { rates: mergeFxRates(row ? safeJsonParse(row.value_json, []) : []) };
    },
  },
  {
    name: 'finance_catalog_code_review',
    label: 'Quét lỗi mã danh mục toàn hệ thống',
    category: 'Tài chính',
    description: 'Kiểm tra toàn bộ mã Khách hàng, Nhà cung cấp, Hàng hóa, Tài sản, Khế ước và Nhân viên để phát hiện mã trống, trùng hoặc chứa ký tự sai chuẩn.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const [contacts, inv, assets, loans, empRows] = await Promise.all([
        db.prepare('SELECT id, code, name, contact_type, roles_json FROM crm_contacts').all().catch(() => []),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_inventory'").all(),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'asset_items'").all(),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_loans'").all(),
        db.prepare('SELECT id, employee_code, name AS full_name FROM users').all(),
      ]);
      const parsedContacts = contacts.map((c) => ({
        key: c.id,
        code: c.code,
        name: c.name,
        type: c.contact_type,
        roles: safeJsonParse(c.roles_json, []),
      }));
      return scanCatalogCodeIssues({
        customers: parsedContacts.filter((c) => c.type === 'customer'),
        suppliers: parsedContacts.filter((c) => c.type === 'supplier'),
        inventory: inv.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
        fixed_assets: assets.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
        loans: loans.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
        employees: empRows.map((e) => ({ key: e.id, code: e.employee_code, name: e.full_name })),
      });
    },
  },
  {
    name: 'finance_pos_shifts_summary',
    label: 'Xem tổng hợp ca bán lẻ POS và đơn tại quầy',
    category: 'Tài chính',
    description: 'Tra cứu các ca bán hàng POS đang mở hoặc đã đóng, doanh thu tiền mặt, chuyển khoản và chênh lệch két.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const [shifts, orders] = await Promise.all([
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_pos_shifts' ORDER BY created_at DESC LIMIT 50").all(),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_pos_orders' ORDER BY created_at DESC LIMIT 100").all(),
      ]);
      return {
        shiftCount: shifts.length,
        orderCount: orders.length,
        shifts: shifts.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
      };
    },
  },
  {
    name: 'finance_rma_tickets_list',
    label: 'Tra cứu phiếu Bảo hành RMA, đòi hãng 1388 và dự phòng 3521',
    category: 'Tài chính',
    description: 'Xem danh sách phiếu tiếp nhận bảo hành RMA, kỹ thuật viên phụ trách, khoản đòi hãng TK 1388 và báo giá ngoài bảo hành.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const rows = await db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_rma_tickets' ORDER BY created_at DESC LIMIT 100").all();
      const tickets = rows.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key }));
      return {
        totalTickets: tickets.length,
        totalClaim1388Vnd: tickets.reduce((s, t) => s + Number(t.manufacturerClaim1388Vnd || 0), 0),
        tickets,
      };
    },
  },
  {
    name: 'finance_eleven_point_audit',
    label: 'Đối chiếu 11 nhóm sổ sách của KIYOVN ERP',
    category: 'Tài chính',
    description: 'Quét tự động toàn bộ 11 nhóm nghiệp vụ kế toán (Quỹ 111, Ngân hàng 112, Công nợ 131/331, Kho 15x, TSCĐ 211/214, CPTT 242, Thuế GTGT, HĐĐT, Doanh thu 3387, Giá thành 154) để phát hiện sai lệch trước khi lập BCTC.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Từ ngày YYYY-MM-DD' },
        to: { type: 'string', description: 'Đến ngày YYYY-MM-DD' },
      },
    },
    handler: async (args) => {
      const year = nowIso().slice(0, 4);
      const from = String(args.from || `${year}-01-01`).slice(0, 10);
      const to = String(args.to || `${year}-12-31`).slice(0, 10);
      const [glRows, cashRows, bankRows, docSqlRows, invRows, invTxRows, assetRows, prepRows, defRows, outInvRows, inInvSqlRows, costRows] = await Promise.all([
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all(),
        db.prepare('SELECT id, code, transaction_type AS type, source, amount, status, transaction_date FROM finance_cash_transactions').all(),
        db.prepare('SELECT id, bank_name FROM finance_bank_accounts').all(),
        db.prepare('SELECT id AS key, code, document_type AS documentType, subtype, partner_name AS partnerName, amount, paid_amount AS paidAmount, document_date AS documentDate, due_date AS dueDate, status FROM finance_documents').all(),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_inventory'").all(),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_inventory_transactions'").all(),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'asset_items'").all(),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_prepaid'").all(),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_deferred_revenue'").all(),
        db.prepare("SELECT id, invoice_series, invoice_number, issued_date, vat_amount, total_amount, status FROM tax_hub_einvoices WHERE status NOT IN ('cancelled', 'voided_draft')").all(),
        db.prepare("SELECT id AS key, invoice_series, invoice_number, invoice_date, seller_name, total_amount, vat_amount, payment_method, non_cash_required, non_cash_compliant, status FROM finance_input_einvoices WHERE status <> 'cancelled'").all(),
        db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_costing'").all(),
      ]);
      return computeElevenPointAuditReport({
        from,
        to,
        glEntries: glRows.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
        cashVouchers: cashRows,
        bankAccounts: bankRows,
        documents: docSqlRows,
        inventoryItems: invRows.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
        inventoryVouchers: invTxRows.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
        assets: assetRows.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
        prepaids: prepRows.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
        deferredRevenues: defRows.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
        outputEInvoices: outInvRows,
        inputEInvoices: inInvSqlRows,
        costingRecords: costRows.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key })),
      });
    },
  },
  {
    name: 'finance_deferred_revenue_3387',
    label: 'Tra cứu Doanh thu nhận trước (TK 3387) và tiến độ phân bổ',
    category: 'Tài chính',
    description: 'Xem danh sách khoản doanh thu nhận trước TK 3387, số tiền đã ghi nhận sang TK 511 và số dư còn lại chờ phân bổ.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const rows = await db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_deferred_revenue' ORDER BY created_at DESC LIMIT 100").all();
      const items = rows.map((r) => ({ ...safeJsonParse(r.payload_json, {}), key: r.record_key }));
      return {
        totalRecords: items.length,
        totalOriginalVnd: items.reduce((s, i) => s + Number(i.totalAmountVnd || 0), 0),
        totalRecognizedVnd: items.reduce((s, i) => s + Number(i.recognizedAmountVnd || 0), 0),
        totalRemaining3387Vnd: items.reduce((s, i) => s + Number(i.remainingAmountVnd || 0), 0),
        items,
      };
    },
  },
  {
    name: 'finance_risky_supplier_exposure',
    label: 'Rà soát Nhà cung cấp rủi ro về thuế và Giấy nộp thuế C1-02/NS',
    category: 'Tài chính',
    description: 'Đối chiếu danh sách MST rủi ro với toàn bộ hóa đơn đầu vào và chứng từ mua hàng, đồng thời tổng hợp Giấy nộp tiền NSNN C1-02/NS.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const [riskRow, inRows, docRows, c102Rows] = await Promise.all([
        db.prepare("SELECT value_json FROM kv_store WHERE key = 'finance_risky_tax_codes' LIMIT 1").get(),
        db.prepare("SELECT * FROM finance_input_einvoices WHERE status <> 'cancelled'").all().catch(() => []),
        db.prepare("SELECT * FROM finance_documents WHERE document_type = 'purchase' AND status <> 'Đã hủy'").all().catch(() => []),
        db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_treasury_payments' ORDER BY created_at DESC LIMIT 50").all(),
      ]);
      const watchlist = riskRow ? safeJsonParse(riskRow.value_json, []) : [];
      const scan = scanRiskySupplierExposure({
        watchlist,
        inputInvoices: inRows.map((r) => ({
          id: r.id,
          sellerTaxCode: r.seller_tax_code,
          sellerName: r.seller_name,
          invoiceNumber: r.invoice_number,
          invoiceDate: r.invoice_date,
          totalAmount: Number(r.total_amount || 0),
        })),
        purchaseDocs: docRows.map((d) => ({
          id: d.id,
          code: d.code,
          documentType: d.document_type,
          partnerName: d.partner_name,
          taxCode: d.tax_code,
          amount: Number(d.amount || 0),
        })),
      });
      const treasuryPayments = c102Rows.map((r) => safeJsonParse(r.payload_json, {}));
      return {
        watchlistCount: watchlist.length,
        exposure: scan,
        treasuryPaymentCount: treasuryPayments.length,
        treasuryTotalVnd: treasuryPayments.reduce((s, p) => s + Number(p.amountVnd || 0), 0),
      };
    },
  },
  {
    name: 'finance_ecommerce_and_customs_summary',
    label: 'Tổng hợp Sàn TMĐT Shopee/TikTok, Tờ khai XNK và Giá thành 6 PP',
    category: 'Tài chính',
    description: 'Tra cứu tổng hợp đối soát sàn thương mại điện tử Shopee/TikTok Shop, tờ khai Xuất Nhập Khẩu (thuế NK, TTĐB, BVMT, Tài nguyên) và kỳ tính giá thành 6 phương pháp.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const [ecRows, customsRows, costRows] = await Promise.all([
        db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_ecommerce_settlements' ORDER BY created_at DESC LIMIT 50").all(),
        db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_customs_vouchers' ORDER BY created_at DESC LIMIT 50").all(),
        db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_costing_six_runs' ORDER BY created_at DESC LIMIT 50").all(),
      ]);
      const ec = ecRows.map((r) => safeJsonParse(r.payload_json, {}));
      const customs = customsRows.map((r) => safeJsonParse(r.payload_json, {}));
      const costings = costRows.map((r) => safeJsonParse(r.payload_json, {}));
      return {
        ecommerceSettlementCount: ec.length,
        ecommerceGrossVnd: ec.reduce((s, i) => s + Number(i.summary?.grossTotalVnd || 0), 0),
        ecommerceNetPayoutVnd: ec.reduce((s, i) => s + Number(i.summary?.netPayoutTotalVnd || 0), 0),
        customsVoucherCount: customs.length,
        customsTotalTaxesVnd: customs.reduce((s, i) => s + Number(i.totalTaxesVnd || 0), 0),
        costingRunCount: costings.length,
        costingTotalFinishedVnd: costings.reduce((s, i) => s + Number(i.totalFinishedCostVnd || 0), 0),
      };
    },
  },
  {
    name: 'finance_inspect_document_links',
    label: 'Xem chuỗi liên kết chứng từ, sổ cái và cách thanh toán',
    category: 'finance',
    description: 'Kiểm tra chi tiết liên kết của hóa đơn điện tử, phiếu thu chi, giao dịch ngân hàng hoặc chứng từ công nợ (gồm Sổ cái 131/511/33311, chuỗi hóa đơn thay thế, và xác định cách thanh toán).',
    inputSchema: {
      type: 'object',
      properties: {
        entityType: { type: 'string', description: 'Ví dụ tax_hub_einvoice, finance_document, cash_transaction, bank_transaction' },
        entityId: { type: 'string', description: 'ID hoặc mã tham chiếu chứng từ' },
      },
      required: ['entityType', 'entityId'],
    },
    handler: async (args) => {
      const entityType = String(args.entityType || 'tax_hub_einvoice').trim();
      const entityId = String(args.entityId || '').trim();
      const [linksInfo, suggestions] = await Promise.all([
        getEntityLinks(db, { entityType, entityId }),
        suggestLinks(db, { sourceType: entityType, sourceId: entityId }),
      ]);
      return { ...linksInfo, suggestions: suggestions.candidates };
    },
  },
  {
    name: 'finance_shop_revenue_report',
    label: 'Báo cáo doanh thu và thu chi theo Cửa hàng / Nguồn thu',
    category: 'finance',
    description: 'Tổng hợp dòng tiền thu, chi, thuần, doanh thu hóa đơn điện tử theo từng Cửa hàng / Shop (kể cả phiếu tách nhiều shop) có kiểm soát quyền shop.',
    inputSchema: {
      type: 'object',
      properties: {
        shopId: { type: 'string' },
        dateFrom: { type: 'string' },
        dateTo: { type: 'string' },
      },
    },
    handler: async (args, context) => {
      const allowedShopIds = await getUserAllowedShopSet(db, context?.user);
      const reqShopId = String(args.shopId || '').trim();
      if (reqShopId && allowedShopIds instanceof Set && !allowedShopIds.has(reqShopId)) {
        throw new Error('Không có quyền xem dữ liệu của shop được chỉ định.');
      }
      const rows = await computeShopReport(db, {
        shopId: reqShopId,
        dateFrom: String(args.dateFrom || '').trim(),
        dateTo: String(args.dateTo || '').trim(),
        allowedShopIds,
      });
      return { shopCount: rows.length, report: rows };
    },
  },
  {
    name: 'erp_alerts_summary',
    label: 'Xem danh sách cảnh báo ngữ cảnh toàn hệ thống',
    category: 'system',
    description: 'Tra cứu các cảnh báo ngữ cảnh đang mở (công nợ một phần, lệch tiền sàn, khoản chi thiết bị thiếu mục đích, chưa đóng BHXH, hợp đồng sắp hết hạn) phù hợp quyền người dùng.',
    inputSchema: {
      type: 'object',
      properties: {
        moduleKey: { type: 'string' },
        status: { type: 'string' },
      },
    },
    handler: async (args, context) => {
      const allowedShopIds = await getUserAllowedShopSet(db, context?.user);
      const allowedModules = context?.user?.role === 'ADMIN' ? null : new Set();
      return listContextualAlerts(db, {
        moduleKey: String(args.moduleKey || 'all').trim(),
        status: String(args.status || 'open').trim(),
        allowedModules,
        allowedShopIds,
        limit: 100,
      });
    },
  },
];

// Merge all extended full-web MCP tools (live UI/OS control + full coverage of every ERP module)
ERP_MCP_TOOLS.push(
  ...createExtendedMcpTools({
    callInternalErpApi,
    queryCollectionScope,
    queryMultipleScopes,
    getAllTools: () => ERP_MCP_TOOLS,
  }),
);

export function getPublicToolDescriptors() {
  return ERP_MCP_TOOLS.map((t) => ({
    name: t.name,
    label: t.label,
    category: t.category,
    description: t.description,
    inputSchema: t.inputSchema,
  }));
}

const ADMIN_ONLY_TOOL_PREFIXES = ['finance_', 'admin_', 'system_send_email', 'erp_create_collection_record', 'erp_update_collection_record', 'erp_delete_collection_record', 'erp_call_api', 'assets_find_candidates_from_finance', 'assets_create_item'];

function canUserRunMcpTool(tool, user) {
  if (!user) return false;
  const role = String(user.role || '').trim().toUpperCase();
  if (role === 'ADMIN') return true;
  if (ADMIN_ONLY_TOOL_PREFIXES.some((p) => tool.name.startsWith(p))) return false;
  if (tool.category === 'finance' || tool.category === 'Tài chính' || tool.category === 'admin') return false;
  return true;
}

export async function executeMcpTool(name, args, context) {
  const tool = ERP_MCP_TOOLS.find((t) => t.name === name);
  if (!tool) {
    throw new Error(`Không tìm thấy MCP tool: ${name}`);
  }
  const startedAt = Date.now();
  if (context?.user && !canUserRunMcpTool(tool, context.user)) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      name: tool.name,
      label: tool.label,
      error: 'Tài khoản hiện tại không có quyền thực thi công cụ này.',
      durationMs: Date.now() - startedAt,
    };
  }
  const timeoutMs = Number(context?.timeoutMs || 25000);
  let timer = null;
  try {
    const result = await Promise.race([
      tool.handler(args && typeof args === 'object' ? args : {}, context),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Công cụ ${tool.name} quá thời gian chờ (${timeoutMs}ms).`)), timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
    return {
      ok: true,
      name: tool.name,
      label: tool.label,
      result,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'EXECUTION_ERROR',
      name: tool.name,
      label: tool.label,
      error: String(err?.message || err || 'Tool execution error'),
      durationMs: Date.now() - startedAt,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// === MCP API Key management for external clients ===

export async function listMcpApiKeys(ownerId) {
  const rows = await db.prepare(
    'SELECT id, name, key_prefix, scopes_json, is_active, last_used_at, created_at FROM ai_mcp_api_keys WHERE owner_id = ? ORDER BY created_at DESC',
  ).all(ownerId);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    keyPrefix: r.key_prefix,
    scopes: safeJsonParse(r.scopes_json, ['*']),
    isActive: Boolean(r.is_active),
    lastUsedAt: r.last_used_at || '',
    createdAt: r.created_at,
  }));
}

export async function createMcpApiKey(ownerId, name) {
  const cleanName = String(name || 'MCP Client Key').trim().slice(0, 100);
  const rawKey = `kiyo_mcp_${crypto.randomBytes(24).toString('base64url')}`;
  const keyPrefix = `${rawKey.slice(0, 16)}...`;
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const id = crypto.randomUUID();
  const ts = nowIso();
  await db.prepare(`
    INSERT INTO ai_mcp_api_keys (id, owner_id, name, key_prefix, key_hash, scopes_json, is_active, last_used_at, created_at)
    VALUES (?, ?, ?, ?, ?, '["*"]', 1, '', ?)
  `).run(id, ownerId, cleanName, keyPrefix, keyHash, ts);
  return { id, name: cleanName, keyPrefix, apiKey: rawKey, createdAt: ts };
}

export async function revokeMcpApiKey(ownerId, id) {
  const res = await db.prepare('DELETE FROM ai_mcp_api_keys WHERE id = ? AND owner_id = ?').run(id, ownerId);
  return (res.changes || 0) > 0;
}

export async function authenticateMcpBearerKey(authHeader) {
  const m = /^Bearer\s+(kiyo_mcp_\S+)$/i.exec(String(authHeader || '').trim());
  if (!m) return null;
  const keyHash = crypto.createHash('sha256').update(m[1]).digest('hex');
  const row = await db.prepare('SELECT * FROM ai_mcp_api_keys WHERE key_hash = ? AND is_active = 1').get(keyHash);
  if (!row) return null;
  await db.prepare('UPDATE ai_mcp_api_keys SET last_used_at = ? WHERE id = ?').run(nowIso(), row.id);
  const user = await db.prepare('SELECT id, email, name, role FROM users WHERE id = ?').get(row.owner_id);
  return user ? { ...user, full_name: user.name } : null;
}

// === Standard MCP JSON-RPC 2.0 Handler (POST /api/v1/mcp) ===

export async function handleMcpJsonRpc(rpcBody, context) {
  const id = rpcBody?.id ?? null;
  const method = String(rpcBody?.method || '').trim();
  const params = rpcBody?.params || {};

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
        serverInfo: { name: 'kiyovn-erp-mcp', version: '2.0.0' },
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: ERP_MCP_TOOLS.map((t) => {
          const compact = compactToolForLlm(t);
          return {
            name: compact.name,
            description: compact.description,
            inputSchema: compact.inputSchema,
          };
        }),
      },
    };
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          { uri: 'erp://overview', name: 'Tổng quan doanh nghiệp KIYOVN ERP', mimeType: 'application/json' },
          { uri: 'erp://collections', name: 'Danh mục kho dữ liệu toàn bộ phân hệ ERP', mimeType: 'application/json' },
        ],
      },
    };
  }

  if (method === 'tools/call') {
    const toolName = String(params.name || '').trim();
    const toolArgs = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const exec = await executeMcpTool(toolName, toolArgs, context);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(exec.ok ? exec.result : { error: exec.error }, null, 2) }],
        isError: !exec.ok,
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}
