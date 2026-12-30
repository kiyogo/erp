// Pure, deterministic accounting invariant checks (fail-fast diagnostics across GL, bank, cash, e-invoices, tax, docs, and assets).
import { safeJsonParse, toVndInt } from './documentLinksEngine.mjs';
import { replacedInvoiceIds } from './invoiceLifecycle.mjs';

const INTERMEDIARY_NAME_RE = /(thesieure|gachthe|momo|zalopay|vnpay|viettel\s*money|shopeepay|payoo|onepay|9pay|baokim|nganluong|trung gian)/i;
const COLLECTION_ON_BEHALF_RE = /(thu ho|tien giu ho|giu ho)/i;
const COLLECTION_FEE_RE = /(phi thu ho|phi dich vu thu ho|hoa hong thu ho)/i;
const ESCROW_WALLET_RE = /(nap vi san|nap vi trung gian|escrow)/i;

function normalizePlainVi(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

export function isIntermediaryBankAccount(account = {}) {
  const bankCode = String(account.bank_code || account.bankCode || '').trim().toUpperCase();
  const bankName = String(account.bank_name || account.bankName || '').trim();
  const rawCfg = account.intermediary_config_json ?? account.intermediaryConfig;
  const parsedCfg = typeof rawCfg === 'string' ? safeJsonParse(rawCfg, {}) : (rawCfg && typeof rawCfg === 'object' ? rawCfg : {});
  return (
    bankCode.startsWith('TG')
    || INTERMEDIARY_NAME_RE.test(bankName)
    || Object.keys(parsedCfg || {}).length > 0
  );
}

export function extractGlLegs(entryPayload = {}) {
  if (Array.isArray(entryPayload.lines) && entryPayload.lines.length > 0) {
    return entryPayload.lines.map((line) => ({
      account: String(line?.account || '').trim(),
      debit: toVndInt(line?.debit || 0),
      credit: toVndInt(line?.credit || 0),
    }));
  }
  const amount = toVndInt(entryPayload.amount || 0);
  const debitAcc = String(entryPayload.debitAccount || '').trim();
  const creditAcc = String(entryPayload.creditAccount || '').trim();
  const legs = [];
  if (debitAcc || amount > 0) legs.push({ account: debitAcc, debit: amount, credit: 0 });
  if (creditAcc || amount > 0) legs.push({ account: creditAcc, debit: 0, credit: amount });
  return legs;
}

function normRef(val) {
  return String(val || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function sumAccountNet(accountBalances, prefix) {
  let debit = 0;
  let credit = 0;
  for (const [acct, vals] of accountBalances.entries()) {
    if (acct === prefix || acct.startsWith(prefix)) {
      debit += vals.debit;
      credit += vals.credit;
    }
  }
  return debit - credit;
}

export function evaluatePerSellerDayNonCashThreshold(orderLines = [], thresholdAmount = 5_000_000) {
  const groups = new Map();
  let totalAmount = 0;
  for (const line of orderLines || []) {
    const amt = toVndInt(line?.amount || 0);
    if (amt <= 0) continue;
    totalAmount += amt;
    const sellerKey = normalizePlainVi(line?.partnerName || line?.sellerName || 'chua ro nguoi ban') || 'chua ro nguoi ban';
    const dayKey = String(line?.orderDate || line?.docDate || '').slice(0, 10) || 'unknown';
    const key = `${sellerKey}::${dayKey}`;
    const cur = groups.get(key) || {
      partnerName: String(line?.partnerName || line?.sellerName || '').trim(),
      orderDate: dayKey,
      total: 0,
      orderCount: 0,
    };
    cur.total += amt;
    cur.orderCount += 1;
    groups.set(key, cur);
  }
  const sellerDayGroups = [...groups.values()];
  const groupsAtOrOverLimit = sellerDayGroups.filter((g) => g.total >= toVndInt(thresholdAmount || 5_000_000));
  return {
    totalAmount,
    thresholdAmount: toVndInt(thresholdAmount || 5_000_000),
    hasCombinedPaymentSplit: (orderLines || []).length >= 2,
    sellerDayGroups,
    groupsAtOrOverLimit,
  };
}

function computeVirtualWithdrawalAdjustments(bankAccounts = [], bankRows = [], internalTransferRows = []) {
  const activeTransfers = (internalTransferRows || [])
    .map((r) => safeJsonParse(r?.payload_json ?? r, {}))
    .filter((t) => t && t.status === 'Đã nhận theo sao kê' && t.withdrawnAt);
  const bySource = new Map();
  for (const t of activeTransfers) {
    const sid = String(t.sourceAccountId || '').trim();
    if (!sid) continue;
    const list = bySource.get(sid) || [];
    list.push(t);
    bySource.set(sid, list);
  }
  const bankTxByAcc = new Map();
  for (const b of bankRows || []) {
    const bid = String(b.bank_account_id || '').trim();
    if (!bid) continue;
    const list = bankTxByAcc.get(bid) || [];
    list.push(b);
    bankTxByAcc.set(bid, list);
  }
  const result = new Map();
  for (const acc of bankAccounts || []) {
    const aid = String(acc.id || acc.key || '').trim();
    if (!aid) continue;
    const transfers = bySource.get(aid) || [];
    const txs = bankTxByAcc.get(aid) || [];
    const outRefs = new Set(
      txs.filter((t) => String(t.transfer_type || '').toLowerCase() === 'out')
        .flatMap((t) => [normRef(t.reference_code), normRef(t.provider_tx_id)].filter(Boolean)),
    );
    let virtualPrincipal = 0;
    let virtualFee = 0;
    for (const t of transfers) {
      const ref = normRef(t.sourceReference);
      const amt = toVndInt(t.amount);
      const fee = toVndInt(t.fee);
      if (!ref || !outRefs.has(ref)) virtualPrincipal += amt;
      if (fee > 0 && (!ref || !outRefs.has(`${ref}FEE`))) virtualFee += fee;
    }
    result.set(aid, { virtualPrincipal, virtualFee, totalVirtualOut: virtualPrincipal + virtualFee });
  }
  return result;
}

export function evaluateAccountingInvariants({
  bankAccounts = [],
  bankRows = [],
  cashRows = [],
  einvoices = [],
  inputEinvs = [],
  docs = [],
  allLinks = [],
  glRows = [],
  assetRows = [],
  taxObligationRows = [],
  internalTransferRows = [],
  docMetaRows = [],
  shopRows = [],
  evidenceRows = [],
} = {}) {
  const diagnostics = [];
  const push = (diag) => diagnostics.push({
    code: diag.code,
    severity: diag.severity || 'error',
    title: diag.title,
    message: diag.message,
    expected: toVndInt(diag.expected ?? 0),
    actual: toVndInt(diag.actual ?? 0),
    delta: toVndInt(diag.delta ?? 0),
    route: diag.route || '/admin/finance/accounting/ledger',
    entityIds: Array.isArray(diag.entityIds) ? diag.entityIds : [],
  });

  // 1. General Ledger double-entry balance and non-empty accounts
  const glAccountBalances = new Map();
  const badGlKeys = [];
  let globalDr = 0;
  let globalCr = 0;
  for (const r of glRows || []) {
    const p = safeJsonParse(r?.payload_json ?? r, {});
    if (!p || p.status === 'Đã hủy') continue;
    const legs = extractGlLegs(p);
    let dr = 0;
    let cr = 0;
    let invalid = legs.length === 0;
    for (const leg of legs) {
      if (!leg.account || leg.debit < 0 || leg.credit < 0) invalid = true;
      if (leg.debit === 0 && leg.credit === 0) invalid = true;
      if (leg.debit > 0 && leg.credit > 0) invalid = true;
      dr += leg.debit;
      cr += leg.credit;
      if (leg.account) {
        const cur = glAccountBalances.get(leg.account) || { debit: 0, credit: 0 };
        cur.debit += leg.debit;
        cur.credit += leg.credit;
        glAccountBalances.set(leg.account, cur);
      }
    }
    globalDr += dr;
    globalCr += cr;
    if (invalid || dr !== cr) badGlKeys.push(String(r?.record_key || p.key || p.voucherCode || 'unknown'));
  }
  if (badGlKeys.length > 0 || globalDr !== globalCr) {
    push({
      code: 'GL_UNBALANCED_OR_EMPTY_ACCOUNT',
      severity: 'error',
      title: `${badGlKeys.length || 1} bút toán Sổ Cái lệch Nợ/Có hoặc thiếu tài khoản`,
      message: `Tổng Nợ ${globalDr.toLocaleString('vi-VN')} đ vs Tổng Có ${globalCr.toLocaleString('vi-VN')} đ`,
      expected: globalDr,
      actual: globalCr,
      delta: globalDr - globalCr,
      route: '/admin/finance/accounting/ledger',
      entityIds: badGlKeys.slice(0, 20),
    });
  }

  // 2. Bank & intermediary accounts ledger code check (1388 for intermediary)
  const wrongLedgerAccounts = (bankAccounts || []).filter((acc) => {
    if (/ngừng|đóng|khóa/i.test(String(acc.status || ''))) return false;
    if (!isIntermediaryBankAccount(acc)) return false;
    const code = String(acc.ledger_account_code || acc.ledgerAccountCode || '').replace(/^TK\s*/i, '').trim();
    return !code.startsWith('1388');
  });
  if (wrongLedgerAccounts.length > 0) {
    push({
      code: 'INTERMEDIARY_ACCOUNT_WRONG_LEDGER',
      severity: 'error',
      title: `${wrongLedgerAccounts.length} tài khoản trung gian thu hộ đặt sai mã sổ cái`,
      message: `${wrongLedgerAccounts.map((a) => `${a.bank_name || a.bankName} (${a.account_holder || a.accountHolder || ''}: TK ${a.ledger_account_code || a.ledgerAccountCode || 'trống'})`).join(', ')} cần đặt TK 1388.`,
      expected: 0,
      actual: wrongLedgerAccounts.length,
      delta: wrongLedgerAccounts.length,
      route: '/admin/finance/cash/bank-accounts',
      entityIds: wrongLedgerAccounts.map((a) => String(a.id || a.key || '')).filter(Boolean),
    });
  }

  // 3. Bank statement -> cash ledger parity (outbound)
  const activeCashBankIds = new Set();
  for (const c of cashRows || []) {
    if (c.status === 'Đã hủy') continue;
    const sd = String(c.source_document || '').trim();
    if (sd.startsWith('bank-tx:')) activeCashBankIds.add(sd.slice('bank-tx:'.length).trim());
  }
  const unpostedOuts = (bankRows || []).filter((b) => (
    String(b.transfer_type || '').toLowerCase() === 'out'
    && String(b.reconcile_status || '').toLowerCase() !== 'ignored'
    && !activeCashBankIds.has(String(b.id || '').trim())
  ));
  if (unpostedOuts.length > 0) {
    const outAmt = unpostedOuts.reduce((s, b) => s + toVndInt(b.amount), 0);
    push({
      code: 'BANK_OUT_WITHOUT_CASH_VOUCHER',
      severity: 'error',
      title: `${unpostedOuts.length} khoản tiền ra ngân hàng chưa ghi sổ chi (${outAmt.toLocaleString('vi-VN')} đ)`,
      message: unpostedOuts.slice(0, 3).map((b) => `${b.reference_code || b.provider_tx_id || b.id}: ${toVndInt(b.amount).toLocaleString('vi-VN')} đ`).join('; '),
      expected: outAmt,
      actual: 0,
      delta: outAmt,
      route: '/admin/finance/cash/transactions?openBankSync=1&transferType=out',
      entityIds: unpostedOuts.map((b) => String(b.id || '')).filter(Boolean),
    });
  }

  // 3b. Bank-linked cash vouchers missing source_account_id break cash subledger parity
  const bankCashMissingAcc = (cashRows || []).filter((c) => {
    if (c.status === 'Đã hủy') return false;
    if (!Object.prototype.hasOwnProperty.call(c, 'source_account_id')) return false;
    const isBankVoucher = String(c.source || '').toLowerCase() === 'bank'
      || String(c.source_document || '').trim().startsWith('bank-tx:');
    if (!isBankVoucher) return false;
    // Allow synthetic non-bank settlements (e.g. direct intermediary/product clearing)
    if (String(c.source_document || '').trim().startsWith('non-bank-settlement:')) return false;
    return !String(c.source_account_id || '').trim();
  });
  if (bankCashMissingAcc.length > 0) {
    const missingAmt = bankCashMissingAcc.reduce((s, c) => s + toVndInt(c.amount), 0);
    push({
      code: 'CASH_BANK_MISSING_ACCOUNT_ID',
      severity: 'error',
      title: `${bankCashMissingAcc.length} phiếu thu chi ngân hàng thiếu tài khoản nguồn (${missingAmt.toLocaleString('vi-VN')} đ)`,
      message: `${bankCashMissingAcc.slice(0, 5).map((c) => `${c.code || c.id} (${toVndInt(c.amount).toLocaleString('vi-VN')} đ)`).join('; ')}. Thiếu source_account_id làm lệch sổ phụ tiền gửi ngân hàng.`,
      expected: 0,
      actual: missingAmt,
      delta: missingAmt,
      route: '/admin/finance/cash/transactions',
      entityIds: bankCashMissingAcc.map((c) => String(c.id || '')).filter(Boolean),
    });
  }

  // 4. GL subledger parity for TK 112 (bank) and TK 1388 (intermediary + non-bank-settlement)
  const virtualWithdrawals = computeVirtualWithdrawalAdjustments(bankAccounts, bankRows, internalTransferRows);
  const bankNetByAcc = new Map();
  for (const b of bankRows || []) {
    if (String(b.reconcile_status || '').toLowerCase() === 'ignored') continue;
    const bid = String(b.bank_account_id || '').trim();
    if (!bid) continue;
    const delta = String(b.transfer_type || '').toLowerCase() === 'in' ? toVndInt(b.amount) : -toVndInt(b.amount);
    bankNetByAcc.set(bid, (bankNetByAcc.get(bid) || 0) + delta);
  }
  let expected112 = 0;
  let expected1388 = 0;
  for (const acc of bankAccounts || []) {
    const aid = String(acc.id || acc.key || '').trim();
    const code = String(acc.ledger_account_code || acc.ledgerAccountCode || '').replace(/^TK\s*/i, '').trim();
    const opening = toVndInt(acc.opening_balance ?? acc.balance ?? 0);
    const txNet = bankNetByAcc.get(aid) || 0;
    const virt = virtualWithdrawals.get(aid)?.totalVirtualOut || 0;
    const accBal = opening + txNet - virt;
    if (code.startsWith('1388')) expected1388 += accBal;
    else if (code.startsWith('112')) expected112 += accBal;
  }
  // Account for non-bank-settlement / manual cash vouchers legitimately posted directly to TK 1388 or TK 112
  const activeGlByVoucher = new Map();
  for (const r of glRows || []) {
    const p = safeJsonParse(r?.payload_json ?? r, {});
    if (!p || p.status === 'Đã hủy' || p.sourceModule !== 'cash_voucher') continue;
    const vc = String(p.voucherCode || '').trim();
    if (!vc) continue;
    const list = activeGlByVoucher.get(vc) || [];
    list.push(p);
    activeGlByVoucher.set(vc, list);
  }
  for (const c of cashRows || []) {
    if (c.status === 'Đã hủy') continue;
    const sd = String(c.source_document || '').trim();
    if (sd.startsWith('bank-tx:')) continue;
    const gls = activeGlByVoucher.get(String(c.code || '').trim()) || [];
    for (const gp of gls) {
      for (const leg of extractGlLegs(gp)) {
        if (leg.account === '1388' || leg.account.startsWith('1388')) expected1388 += leg.debit - leg.credit;
        else if (leg.account === '112' || leg.account.startsWith('112')) expected112 += leg.debit - leg.credit;
      }
    }
  }
  const actual112 = sumAccountNet(glAccountBalances, '112');
  const actual1388 = sumAccountNet(glAccountBalances, '1388');
  if (actual112 !== expected112) {
    push({
      code: 'GL_SUBLEDGER_BANK_MISMATCH',
      severity: 'error',
      title: `Sổ Cái TK 112 lệch ${Math.abs(actual112 - expected112).toLocaleString('vi-VN')} đ so với số dư ngân hàng`,
      message: `Sổ Cái TK 112: ${actual112.toLocaleString('vi-VN')} đ vs Số dư tài khoản 112: ${expected112.toLocaleString('vi-VN')} đ.`,
      expected: expected112,
      actual: actual112,
      delta: actual112 - expected112,
      route: '/admin/finance/accounting/ledger',
    });
  }
  if (actual1388 !== expected1388) {
    push({
      code: 'GL_SUBLEDGER_INTERMEDIARY_MISMATCH',
      severity: 'error',
      title: `Sổ Cái TK 1388 lệch ${Math.abs(actual1388 - expected1388).toLocaleString('vi-VN')} đ so với số dư ví trung gian`,
      message: `Sổ Cái TK 1388: ${actual1388.toLocaleString('vi-VN')} đ vs Số dư thực TK 1388: ${expected1388.toLocaleString('vi-VN')} đ.`,
      expected: expected1388,
      actual: actual1388,
      delta: actual1388 - expected1388,
      route: '/admin/finance/cash/transfer',
    });
  }

  // 5. Issued e-invoices vs GL 511 & 33311
  const replacedParentIds = replacedInvoiceIds(einvoices || []);
  let issuedSub = 0;
  let issuedVat = 0;
  let draftVat = 0;
  let draftCount = 0;
  for (const e of einvoices || []) {
    if (replacedParentIds.has(String(e.id || ''))) continue;
    if (e.status === 'issued' || e.status === 'adjusted') {
      issuedSub += toVndInt(e.subtotal_amount || 0);
      issuedVat += toVndInt(e.vat_amount || 0);
    } else if (e.status === 'draft') {
      draftVat += toVndInt(e.vat_amount || 0);
      draftCount += 1;
    }
  }
  const gl511 = -sumAccountNet(glAccountBalances, '511');
  const gl33311 = -sumAccountNet(glAccountBalances, '33311');
  if (gl511 !== issuedSub || gl33311 !== issuedVat) {
    push({
      code: 'GL_EINVOICE_REVENUE_VAT_MISMATCH',
      severity: 'error',
      title: `Sổ Cái 511/33311 lệch với HĐĐT đã phát hành`,
      message: `TK 511: ${gl511.toLocaleString('vi-VN')} đ vs HĐĐT ${issuedSub.toLocaleString('vi-VN')} đ; TK 33311: ${gl33311.toLocaleString('vi-VN')} đ vs HĐĐT ${issuedVat.toLocaleString('vi-VN')} đ.`,
      expected: issuedSub + issuedVat,
      actual: gl511 + gl33311,
      delta: (gl511 + gl33311) - (issuedSub + issuedVat),
      route: '/admin/finance/e-invoice/list',
    });
  }

  // 6. Cancelled finance documents still holding paid_amount or active links
  const cancelledDocById = new Map();
  const dirtyCancelledDocs = [];
  for (const d of docs || []) {
    if (d.status !== 'Đã hủy') continue;
    cancelledDocById.set(String(d.id), d);
    if (toVndInt(d.paid_amount || 0) > 0) dirtyCancelledDocs.push(d);
  }
  const dirtyCancelledLinks = (allLinks || []).filter((l) => (
    l.status === 'active'
    && ((l.source_type === 'finance_document' && cancelledDocById.has(String(l.source_id)))
      || (l.target_type === 'finance_document' && cancelledDocById.has(String(l.target_id))))
  ));
  if (dirtyCancelledDocs.length > 0 || dirtyCancelledLinks.length > 0) {
    const dirtyIds = [...new Set([
      ...dirtyCancelledDocs.map((d) => String(d.id)),
      ...dirtyCancelledLinks.map((l) => String(l.source_type === 'finance_document' ? l.source_id : l.target_id)),
    ])];
    push({
      code: 'CANCELLED_DOC_DIRTY_LINKS',
      severity: 'error',
      title: `${dirtyIds.length} chứng từ đã hủy vẫn còn số tiền đã thu hoặc liên kết hoạt động`,
      message: `${dirtyCancelledDocs.length} chứng từ còn paid_amount > 0 và ${dirtyCancelledLinks.length} liên kết active chưa gỡ.`,
      expected: 0,
      actual: dirtyCancelledDocs.length + dirtyCancelledLinks.length,
      delta: dirtyCancelledDocs.length + dirtyCancelledLinks.length,
      route: '/admin/finance/sales/orders',
      entityIds: dirtyIds,
    });
  }

  // 7. Open VAT tax obligations vs live issued output VAT minus deductible input VAT
  const staleTaxObligations = [];
  for (const r of taxObligationRows || []) {
    const p = safeJsonParse(r?.payload_json ?? r, {});
    if (!p || !String(p.taxType || '').includes('GTGT')) continue;
    if (/đã nộp|hoàn thành|đã hủy/i.test(String(p.status || ''))) continue;
    const pStart = String(p.periodStart || '').slice(0, 10);
    const pEnd = String(p.periodEnd || '').slice(0, 10);
    if (!pStart || !pEnd) continue;
    let outVat = 0;
    for (const e of einvoices || []) {
      if (replacedParentIds.has(String(e.id || ''))) continue;
      if (e.status !== 'issued' && e.status !== 'adjusted') continue;
      const dt = String(e.issued_date || '').slice(0, 10);
      if (dt >= pStart && dt <= pEnd) outVat += toVndInt(e.vat_amount || 0);
    }
    let inVat = 0;
    for (const ie of inputEinvs || []) {
      if (ie.status !== 'posted' || Number(ie.deductible_vat) !== 1) continue;
      const dt = String(ie.invoice_date || '').slice(0, 10);
      if (dt >= pStart && dt <= pEnd) inVat += toVndInt(ie.vat_amount || 0);
    }
    const expectedPayable = Math.max(0, outVat - inVat);
    const actualPayable = toVndInt(p.amountPayable || 0);
    if (actualPayable !== expectedPayable) {
      staleTaxObligations.push({
        key: String(r?.record_key || p.key || p.code || ''),
        code: String(p.code || r?.record_key || ''),
        period: String(p.period || `${pStart} - ${pEnd}`),
        outVat,
        inVat,
        expectedPayable,
        actualPayable,
      });
    }
  }
  if (staleTaxObligations.length > 0) {
    const first = staleTaxObligations[0];
    push({
      code: 'TAX_OBLIGATION_STALE_VAT',
      severity: 'error',
      title: `Nghĩa vụ Thuế GTGT ${first.period} lệch ${Math.abs(first.actualPayable - first.expectedPayable).toLocaleString('vi-VN')} đ so với hóa đơn thật`,
      message: `Đang ghi ${first.actualPayable.toLocaleString('vi-VN')} đ; đúng theo sổ là ${first.expectedPayable.toLocaleString('vi-VN')} đ (đầu ra ${first.outVat.toLocaleString('vi-VN')} đ - đầu vào khấu trừ ${first.inVat.toLocaleString('vi-VN')} đ${draftCount > 0 ? `; chưa gồm ${draftCount} bản nháp VAT ${draftVat.toLocaleString('vi-VN')} đ` : ''}).`,
      expected: first.expectedPayable,
      actual: first.actualPayable,
      delta: first.actualPayable - first.expectedPayable,
      route: '/admin/finance/tax/declaration',
      entityIds: staleTaxObligations.map((x) => x.key).filter(Boolean),
    });
  }

  // 8. Asset cost erroneously including deductible input VAT
  const cashCodeById = new Map((cashRows || []).map((c) => [String(c.id), String(c.code || '').trim()]));
  const postedVatByCashCode = new Map();
  for (const ie of inputEinvs || []) {
    if (ie.status !== 'posted' || Number(ie.deductible_vat) !== 1 || toVndInt(ie.vat_amount) <= 0) continue;
    const cCode = cashCodeById.get(String(ie.cash_transaction_id || '').trim());
    if (cCode) postedVatByCashCode.set(cCode, ie);
  }
  const grossAssets = [];
  for (const ar of assetRows || []) {
    const p = safeJsonParse(ar?.payload_json ?? ar, {});
    const proof = String(p.ownershipProof || '').trim();
    const ie = proof ? postedVatByCashCode.get(proof) : null;
    if (!ie) continue;
    const orig = toVndInt(p.originalPrice ?? p.originalCost ?? p.cost ?? 0);
    const total = toVndInt(ie.total_amount || 0);
    const vat = toVndInt(ie.vat_amount || 0);
    if (vat > 0 && orig === total) {
      grossAssets.push({ key: String(ar?.record_key || p.key || ''), code: String(p.code || ''), name: String(p.name || ''), orig, expected: total - vat, vat });
    }
  }
  if (grossAssets.length > 0) {
    const first = grossAssets[0];
    push({
      code: 'ASSET_COST_INCLUDES_DEDUCTIBLE_VAT',
      severity: 'warning',
      title: `${grossAssets.length} tài sản/CCDC ghi nguyên giá gộp cả VAT đã khấu trừ`,
      message: `${first.code || first.name}: đang ghi ${first.orig.toLocaleString('vi-VN')} đ; đúng là ${first.expected.toLocaleString('vi-VN')} đ (đã tách VAT ${first.vat.toLocaleString('vi-VN')} đ sang TK 1331).`,
      expected: first.expected,
      actual: first.orig,
      delta: first.orig - first.expected,
      route: '/admin/assets',
      entityIds: grossAssets.map((x) => x.key).filter(Boolean),
    });
  }

  // 9. E-invoice VAT math & duplicate link check
  const vatMathBad = [];
  const seenBankIds = new Set();
  const seenCashIds = new Set();
  const dupLinks = [];
  for (const e of einvoices || []) {
    if (['cancelled', 'voided_draft'].includes(e.status)) continue;
    const diff = Math.abs(toVndInt(e.subtotal_amount || 0) + toVndInt(e.vat_amount || 0) - toVndInt(e.total_amount || 0));
    if (diff > 1) vatMathBad.push(String(e.invoice_number || e.reference_code || e.id));
    if (e.status === 'replaced') continue;
    const bId = String(e.bank_tx_id || '').trim();
    const cId = String(e.cash_transaction_id || '').trim();
    if (bId) {
      if (seenBankIds.has(bId)) dupLinks.push(bId);
      seenBankIds.add(bId);
    }
    if (cId) {
      if (seenCashIds.has(cId)) dupLinks.push(cId);
      seenCashIds.add(cId);
    }
  }
  if (vatMathBad.length > 0 || dupLinks.length > 0) {
    push({
      code: 'EINV_VAT_MATH_OR_DUPLICATE',
      severity: 'error',
      title: `Phát hiện ${vatMathBad.length} HĐĐT lệch cộng VAT và ${dupLinks.length} liên kết trùng`,
      message: `Kiểm tra hóa đơn: ${[...vatMathBad, ...dupLinks].slice(0, 5).join(', ')}`,
      expected: 0,
      actual: vatMathBad.length + dupLinks.length,
      delta: vatMathBad.length + dupLinks.length,
      route: '/admin/finance/e-invoice/list',
    });
  }

  // 10. Non-cancelled Chi vouchers carrying shop_id
  const chiWithShop = (cashRows || []).filter((c) => c.status !== 'Đã hủy' && c.transaction_type === 'Chi' && String(c.shop_id || '').trim() !== '');
  if (chiWithShop.length > 0) {
    push({
      code: 'CASH_OUT_HAS_SHOP_SOURCE',
      severity: 'error',
      title: `${chiWithShop.length} khoản Chi đang gắn nhầm Nguồn thu`,
      message: 'Khoản Chi tiền không thuộc Nguồn thu bán hàng.',
      expected: 0,
      actual: chiWithShop.length,
      delta: chiWithShop.length,
      route: '/admin/finance/cash/transactions',
      entityIds: chiWithShop.map((c) => String(c.id)),
    });
  }

  // 10b. Collection-on-behalf (thu hộ / tiền giữ hộ, TK 3388) must never have an active e-invoice, sales doc, or 511/33311 revenue GL leg
  const activeSalesDocById = new Map();
  const activeSalesDocByBankTxId = new Map();
  for (const d of docs || []) {
    if (d.status === 'Đã hủy') continue;
    const dtype = String(d.document_type || '').toLowerCase();
    if (dtype !== 'sale' && dtype !== 'invoice') continue;
    activeSalesDocById.set(String(d.id), d);
    const btx = String(d.bank_tx_id || '').trim();
    if (btx) activeSalesDocByBankTxId.set(btx, d);
  }
  const activeCashToSalesDocIds = new Map();
  for (const l of allLinks || []) {
    if (l.status !== 'active') continue;
    if (l.source_type === 'cash_transaction' && l.target_type === 'finance_document' && activeSalesDocById.has(String(l.target_id))) {
      const list = activeCashToSalesDocIds.get(String(l.source_id)) || [];
      list.push(String(l.target_id));
      activeCashToSalesDocIds.set(String(l.source_id), list);
    } else if (l.target_type === 'cash_transaction' && l.source_type === 'finance_document' && activeSalesDocById.has(String(l.source_id))) {
      const list = activeCashToSalesDocIds.get(String(l.target_id)) || [];
      list.push(String(l.source_id));
      activeCashToSalesDocIds.set(String(l.target_id), list);
    }
  }
  const activeEinvByCashId = new Map();
  const activeEinvByBankId = new Map();
  for (const e of einvoices || []) {
    if (!['issued', 'adjusted', 'draft', 'processing'].includes(e.status)) continue;
    const cid = String(e.cash_transaction_id || '').trim();
    const bid = String(e.bank_tx_id || '').trim();
    if (cid) {
      const list = activeEinvByCashId.get(cid) || [];
      list.push(e);
      activeEinvByCashId.set(cid, list);
    }
    if (bid) {
      const list = activeEinvByBankId.get(bid) || [];
      list.push(e);
      activeEinvByBankId.set(bid, list);
    }
  }
  const collectionViolations = [];
  let collectionViolationAmt = 0;
  for (const c of cashRows || []) {
    if (c.status === 'Đã hủy' || c.transaction_type !== 'Thu') continue;
    const catNorm = normalizePlainVi(c.category);
    const noteNorm = normalizePlainVi(c.note);
    const gls = activeGlByVoucher.get(String(c.code || '').trim()) || [];
    const has3388Credit = gls.some((gp) => extractGlLegs(gp).some((leg) => leg.credit > 0 && leg.account.startsWith('3388')));
    const hasCollectionText = (
      (COLLECTION_ON_BEHALF_RE.test(catNorm) && !COLLECTION_FEE_RE.test(catNorm))
      || (COLLECTION_ON_BEHALF_RE.test(noteNorm) && !COLLECTION_FEE_RE.test(noteNorm))
    );
    const hasEscrowWalletText = ESCROW_WALLET_RE.test(`${catNorm} ${noteNorm}`);
    if (!hasCollectionText && !(has3388Credit && hasEscrowWalletText)) continue;

    const cid = String(c.id || '').trim();
    const sd = String(c.source_document || '').trim();
    const bankTxId = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length).trim() : '';
    const badEinvs = [
      ...(activeEinvByCashId.get(cid) || []),
      ...(bankTxId ? (activeEinvByBankId.get(bankTxId) || []) : []),
    ];
    const badDocIds = [
      ...(activeCashToSalesDocIds.get(cid) || []),
      ...(bankTxId && activeSalesDocByBankTxId.has(bankTxId) ? [String(activeSalesDocByBankTxId.get(bankTxId).id)] : []),
    ];
    const badRevGl = gls.some((gp) => extractGlLegs(gp).some((leg) => leg.credit > 0 && (leg.account.startsWith('511') || leg.account.startsWith('33311'))));
    if (badEinvs.length > 0 || badDocIds.length > 0 || badRevGl) {
      const amt = toVndInt(c.amount || 0);
      collectionViolationAmt += amt;
      collectionViolations.push({
        id: cid,
        code: String(c.code || cid),
        hasEinv: badEinvs.length > 0,
        hasSalesDoc: badDocIds.length > 0,
        hasRevGl: badRevGl,
      });
    }
  }
  if (collectionViolations.length > 0) {
    const summaryParts = collectionViolations.slice(0, 5).map((v) => {
      const reasons = [];
      if (v.hasEinv) reasons.push('HĐĐT');
      if (v.hasSalesDoc) reasons.push('Đơn bán');
      if (v.hasRevGl) reasons.push('TK 511/33311');
      return `${v.code}: ${reasons.join(', ')}`;
    });
    push({
      code: 'COLLECTION_ON_BEHALF_INVOICED_OR_SOLD',
      severity: 'error',
      title: `${collectionViolations.length} khoản thu hộ giữ TK 3388 bị gắn HĐĐT, đơn bán hoặc doanh thu 511`,
      message: `${summaryParts.join('; ')}. Tiền thu hộ không phải doanh thu, cần giữ TK 3388 và hủy/gỡ hóa đơn hoặc đơn bán liên quan.`,
      expected: 0,
      actual: collectionViolationAmt || collectionViolations.length,
      delta: collectionViolationAmt || collectionViolations.length,
      route: '/admin/finance/cash/transactions',
      entityIds: collectionViolations.map((v) => v.id).filter(Boolean),
    });
  }

  // 10c. Non-deductible / without-invoice (B4) purchase docs must never claim deductible input VAT
  const termsByDocId = new Map();
  for (const mr of docMetaRows || []) {
    const p = safeJsonParse(mr?.payload_json ?? mr, {});
    const key = String(mr?.record_key || p?.key || '').trim();
    if (key) termsByDocId.set(key, p?.terms && typeof p.terms === 'object' ? p.terms : {});
  }
  const deductibleInputInvById = new Map();
  for (const ie of inputEinvs || []) {
    if (ie.status !== 'cancelled' && Number(ie.deductible_vat) === 1 && toVndInt(ie.vat_amount || 0) > 0) {
      deductibleInputInvById.set(String(ie.id), ie);
    }
  }
  const b4CashIds = new Set(
    (cashRows || [])
      .filter((c) => c.status !== 'Đã hủy' && String(c.purchase_purpose || '').trim() === 'no_invoice_b4_non_deductible')
      .map((c) => String(c.id)),
  );
  const badB4VatDocs = [];
  let nonDeductibleB4PurchaseVnd = 0;
  let nonDeductibleB4DocCount = 0;
  for (const d of docs || []) {
    if (d.status === 'Đã hủy') continue;
    if (String(d.document_type || '').toLowerCase() !== 'purchase') continue;
    const t = termsByDocId.get(String(d.id)) || {};
    const isB4 = t.citNonDeductible === true
      || String(t.taxAdjustmentTag || '').trim() === 'B4_NON_DEDUCTIBLE';
    if (!isB4) continue;
    nonDeductibleB4DocCount += 1;
    nonDeductibleB4PurchaseVnd += toVndInt(d.amount || 0);
    if (toVndInt(d.vat_amount || 0) > 0) {
      badB4VatDocs.push(String(d.code || d.id));
    }
  }
  const badB4InputLinks = (allLinks || []).filter((l) => {
    if (l.status !== 'active') return false;
    const hitCashB4 = (l.source_type === 'cash_transaction' && b4CashIds.has(String(l.source_id)) && deductibleInputInvById.has(String(l.target_id)))
      || (l.target_type === 'cash_transaction' && b4CashIds.has(String(l.target_id)) && deductibleInputInvById.has(String(l.source_id)));
    return hitCashB4;
  });
  if (badB4VatDocs.length > 0 || badB4InputLinks.length > 0) {
    push({
      code: 'NON_DEDUCTIBLE_PURCHASE_HAS_VAT',
      severity: 'error',
      title: `${badB4VatDocs.length + badB4InputLinks.length} chứng từ không hóa đơn (loại trừ TNDN B4) vẫn ghi VAT khấu trừ`,
      message: `Kiểm tra: ${badB4VatDocs.slice(0, 5).join(', ') || `${badB4InputLinks.length} liên kết hóa đơn khấu trừ`}. Chứng từ không có HĐĐT phải để thuế GTGT khấu trừ bằng 0 đ.`,
      expected: 0,
      actual: badB4VatDocs.length + badB4InputLinks.length,
      delta: badB4VatDocs.length + badB4InputLinks.length,
      route: '/admin/finance/purchasing/orders',
      entityIds: badB4VatDocs.slice(0, 20),
    });
  }

  // 10d. Duplicate active shop_sources name or code-vs-name collision check
  const activeShops = (shopRows || []).filter((s) => String(s.status || '').toLowerCase() === 'active');
  const dupShopNames = [];
  for (let i = 0; i < activeShops.length; i += 1) {
    for (let j = i + 1; j < activeShops.length; j += 1) {
      const a = activeShops[i];
      const b = activeShops[j];
      const aNm = normalizePlainVi(a.name || '');
      const bNm = normalizePlainVi(b.name || '');
      const aCd = normalizePlainVi(a.code || '');
      const bCd = normalizePlainVi(b.code || '');
      if ((aNm && aNm === bNm) || (aNm && aNm === bCd) || (bNm && bNm === aCd)) {
        dupShopNames.push([`${a.code || a.id} ("${a.name}")`, `${b.code || b.id} ("${b.name}")`]);
      }
    }
  }
  if (dupShopNames.length > 0) {
    push({
      code: 'DUPLICATE_SHOP_SOURCE_NAME',
      severity: 'warning',
      title: `${dupShopNames.length} tên Nguồn thu đang bị trùng giữa nhiều mã`,
      message: dupShopNames.map(([a, b]) => `${a} <-> ${b}`).join('; '),
      expected: 0,
      actual: dupShopNames.length,
      delta: dupShopNames.length,
      route: '/admin/finance/sales/shops',
    });
  }

  // 10e. Duplicate uploaded invoice PDF/XML file names attached across different cash/doc entities
  const fileEntitiesMap = new Map();
  for (const ev of evidenceRows || []) {
    const fn = String(ev.file_name || '').trim();
    const et = String(ev.entity_type || '').trim();
    const eid = String(ev.entity_id || '').trim();
    if (!fn || !eid || !/\.(pdf|xml|png|jpe?g|webp)$/i.test(fn)) continue;
    if (et !== 'cash_transaction' && et !== 'finance_document') continue;
    const sz = toVndInt(ev.file_size || 0);
    const key = `${fn.toLowerCase()}::${sz}`;
    const set = fileEntitiesMap.get(key) || { fileName: fn, entities: new Set() };
    set.entities.add(`${et}:${eid}`);
    fileEntitiesMap.set(key, set);
  }
  const dupEvFiles = [...fileEntitiesMap.values()].filter((x) => x.entities.size > 1);
  if (dupEvFiles.length > 0) {
    push({
      code: 'DUPLICATE_EVIDENCE_FILE',
      severity: 'warning',
      title: `${dupEvFiles.length} tệp hóa đơn bị đính kèm trùng ở nhiều chứng từ khác nhau`,
      message: dupEvFiles.slice(0, 3).map((x) => `${x.fileName} (${x.entities.size} chứng từ)`).join('; '),
      expected: 0,
      actual: dupEvFiles.length,
      delta: dupEvFiles.length,
      route: '/admin/finance/purchasing/orders',
    });
  }

  // 11. Diagnostic summary for GL 131 & intermediary gross-vs-net gap (informational, never fabricated)
  const gl131Net = sumAccountNet(glAccountBalances, '131');
  const intermediaryIds = new Set((bankAccounts || []).filter(isIntermediaryBankAccount).map((a) => String(a.id || a.key || '')));
  let intermBankNet = 0;
  let intermEinvGross = 0;
  const einvByBankId = new Map();
  for (const e of einvoices || []) {
    if (['issued', 'adjusted', 'draft'].includes(e.status) && e.bank_tx_id) {
      einvByBankId.set(String(e.bank_tx_id), e);
    }
  }
  for (const b of bankRows || []) {
    if (String(b.transfer_type || '').toLowerCase() !== 'in') continue;
    if (!intermediaryIds.has(String(b.bank_account_id || ''))) continue;
    intermBankNet += toVndInt(b.amount || 0);
    const e = einvByBankId.get(String(b.id));
    if (e) intermEinvGross += toVndInt(e.total_amount || 0);
  }
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;

  return {
    ok: errorCount === 0,
    errorCount,
    warningCount,
    diagnostics,
    summary: {
      glTotalDebit: globalDr,
      glTotalCredit: globalCr,
      glBalanced: globalDr === globalCr,
      bank112Expected: expected112,
      bank112Ledger: actual112,
      intermediary1388Expected: expected1388,
      intermediary1388Ledger: actual1388,
      einvoiceIssuedSubtotal: issuedSub,
      einvoiceIssuedVat: issuedVat,
      einvoiceDraftCount: draftCount,
      einvoiceDraftVat: draftVat,
      gl131Net,
      intermediaryDiscountGap: Math.max(0, intermEinvGross - intermBankNet),
      nonDeductibleB4PurchaseVnd,
      nonDeductibleB4DocCount,
    },
  };
}
