/**
 * Pure Vietnam Accounting Engine for:
 * 1. Partner Debt Aging & Reconciliation (AR TK 131 & AP TK 331 - 5 KIYOVN ERP aging buckets)
 * 2. Statutory Financial Statements under TT 133/2016 / TT 99/2025 / TT 200:
 *    - B01-DN: Bảng cân đối kế toán (Balance Sheet, indicators 100..440)
 *    - B02-DN: Báo cáo kết quả hoạt động kinh doanh (Income Statement, indicators 01..60)
 *    - B03-DN: Báo cáo lưu chuyển tiền tệ theo phương pháp trực tiếp (Direct Cash Flow, indicators 01..70)
 *    - Trial Balance (Bảng cân đối phát sinh tài khoản: Đầu kỳ / Phát sinh / Cuối kỳ)
 */

import type { FinanceDocument } from '../../api/endpoints';

type DebtDocumentInput = Pick<FinanceDocument,
  'key' | 'code' | 'documentDate' | 'partnerName' | 'amount' | 'paidAmount' | 'status' | 'debtHistory'
> & Partial<Pick<FinanceDocument,
  'dueDate' | 'taxCode' | 'customerId' | 'supplierId' | 'subtype' | 'description' | 'adjustsDocumentId' | 'adjustedAmount'
>>;

function periodAmounts() {
  return { opening: 0, totalAmount: 0, totalPaid: 0, cleared: 0, returned: 0, discount: 0, refunded: 0, totalRemaining: 0 };
}

function debtAmounts() {
  return {
    ...periodAmounts(), credit: 0, notDue: 0, overdue1_30: 0, overdue31_60: 0,
    overdue61_90: 0, overdueOver90: 0, totalOverdue: 0,
  };
}

type Movement = { date: string; code: string; field: 'totalAmount' | 'totalPaid' | 'cleared' | 'returned' | 'discount' | 'refunded'; amount: number };

export interface PartnerDebtVoucher extends ReturnType<typeof periodAmounts> {
  key: string;
  code: string;
  documentDate: string;
  dueDate: string;
  description: string;
  movements: Movement[];
  overdueDays: number;
  bucket: 'not_due' | '1_30' | '31_60' | '61_90' | 'over_90';
}

export interface PartnerDebtAgingRow extends ReturnType<typeof debtAmounts> {
  key: string;
  partnerId: string;
  partnerName: string;
  taxCode: string;
  documentCount: number;
  overdueDocumentCount: number;
  maxOverdueDays: number;
  vouchers: PartnerDebtVoucher[];
}

export function debtTotals(rows: PartnerDebtAgingRow[]) {
  const totals = { ...debtAmounts(), partnerCount: 0, overduePartnerCount: 0 };
  const fields = Object.keys(debtAmounts()) as (keyof ReturnType<typeof debtAmounts>)[];
  for (const row of rows) {
    for (const field of fields) totals[field] += row[field];
    if (row.notDue + row.totalOverdue > 0) totals.partnerCount++;
    if (row.totalOverdue > 0) totals.overduePartnerCount++;
  }
  return totals;
}

function validDebtDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}

function voucherPeriod(doc: DebtDocumentInput, adjustments: DebtDocumentInput[], start: string, end: string) {
  const values = periodAmounts();
  const movements: Movement[] = [];
  const add = (date: string, code: string, field: Movement['field'], amount: number) => {
    if (date > end) return;
    const signed = field === 'totalAmount' || field === 'refunded' ? amount : -amount;
    if (date < start) values.opening += signed;
    else {
      values[field] += amount;
      movements.push({ date, code, field, amount });
    }
    values.totalRemaining += signed;
  };
  if (adjustments.reduce((sum, item) => sum + item.amount, 0) !== (doc.adjustedAmount ?? 0)) return null;
  for (const item of [doc, ...adjustments]) {
    if (!validDebtDate(item.documentDate) || item.documentDate < doc.documentDate) return null;
    if (item.documentDate > end) continue;
    const payments = item.debtHistory?.payments;
    if (!item.debtHistory?.eligible || !payments || payments.reduce((sum, p) => sum + p.amount, 0) !== item.paidAmount) return null;
    const adjustment = item !== doc;
    add(item.documentDate, item.code, !adjustment ? 'totalAmount' : item.subtype?.startsWith('Giảm giá') ? 'discount' : 'returned', item.amount);
    for (const p of payments) {
      add(p.date, p.code, adjustment ? 'refunded' : p.kind === 'clearing' ? 'cleared' : 'totalPaid', p.amount);
    }
  }
  return { ...values, movements: movements.sort((a, b) => a.date.localeCompare(b.date)) };
}

function daysBetweenIso(earlierIso: string, laterIso: string): number {
  const a = Date.parse(`${earlierIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${laterIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

function normalizePartnerKey(name: string): string {
  return String(name || '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('vi-VN');
}

export function computePartnerDebtAging(
  documents: DebtDocumentInput[],
  asOfDate: string,
  side: 'receivable' | 'payable',
  fromDate = '',
) {
  const refDate = asOfDate;
  const invalidPeriod = !validDebtDate(refDate) || Boolean(fromDate && (!validDebtDate(fromDate) || fromDate > refDate));
  const grouped = new Map<string, PartnerDebtAgingRow>();
  const unresolved: string[] = [];
  const adjustments = new Map<string, DebtDocumentInput[]>();
  const originals = new Map<string, DebtDocumentInput>();
  for (const doc of documents) {
    if (invalidPeriod || doc.status === 'Đã hủy' || doc.subtype === 'Báo giá') continue;
    if (doc.adjustsDocumentId) {
      if (!adjustments.has(doc.adjustsDocumentId)) adjustments.set(doc.adjustsDocumentId, []);
      adjustments.get(doc.adjustsDocumentId)!.push(doc);
    } else if (/trả lại|giảm giá/i.test(doc.subtype || '')) {
      if (doc.documentDate <= refDate) unresolved.push(doc.code);
    } else if (doc.debtHistory?.eligible !== false) originals.set(doc.key, doc);
  }
  for (const [key, items] of adjustments) {
    if (!originals.has(key)) unresolved.push(...items.filter(item => item.documentDate <= refDate).map(item => item.code));
  }
  for (const doc of originals.values()) {
    const docDate = doc.documentDate;
    if (validDebtDate(docDate) && docDate > refDate) continue;
    const period = voucherPeriod(doc, adjustments.get(doc.key) || [], fromDate, refDate);
    if (!period) {
      unresolved.push(doc.code);
      continue;
    }
    if (!period.opening && !period.movements.length) continue;
    const remaining = period.totalRemaining;

    const partnerId = String((side === 'receivable' ? doc.customerId : doc.supplierId) || '').trim();
    const partnerName = String(doc.partnerName || 'Đối tác chưa xác định').trim();
    const groupKey = partnerId ? `id:${partnerId}` : doc.taxCode?.trim() ? `tax:${doc.taxCode.trim()}` : `name:${normalizePartnerKey(partnerName)}`;

    const effectiveDue = String(doc.dueDate || doc.documentDate || refDate).slice(0, 10);
    const overdueDays = remaining > 0 ? Math.max(0, daysBetweenIso(effectiveDue, refDate)) : 0;
    const bucket: PartnerDebtVoucher['bucket'] =
      overdueDays <= 0
        ? 'not_due'
        : overdueDays <= 30
          ? '1_30'
          : overdueDays <= 60
            ? '31_60'
            : overdueDays <= 90
              ? '61_90'
              : 'over_90';

    let row = grouped.get(groupKey);
    if (!row) {
      row = {
        key: groupKey,
        partnerId,
        partnerName,
        taxCode: String(doc.taxCode || '').trim(),
        documentCount: 0,
        overdueDocumentCount: 0,
        ...debtAmounts(),
        maxOverdueDays: 0,
        vouchers: [],
      };
      grouped.set(groupKey, row);
    }

    if (!row.taxCode && doc.taxCode) row.taxCode = String(doc.taxCode).trim();
    row.documentCount += 1;
    for (const field of Object.keys(periodAmounts()) as (keyof ReturnType<typeof periodAmounts>)[]) row[field] += period[field];
    if (remaining < 0) row.credit -= remaining;
    if (remaining > 0) {
      if (bucket === 'not_due') row.notDue += remaining;
      else if (bucket === '1_30') row.overdue1_30 += remaining;
      else if (bucket === '31_60') row.overdue31_60 += remaining;
      else if (bucket === '61_90') row.overdue61_90 += remaining;
      else row.overdueOver90 += remaining;
      if (overdueDays > 0) {
        row.totalOverdue += remaining;
        row.overdueDocumentCount += 1;
        if (overdueDays > row.maxOverdueDays) row.maxOverdueDays = overdueDays;
      }
    }

    row.vouchers.push({
      key: doc.key,
      code: doc.code,
      documentDate: docDate,
      dueDate: effectiveDue,
      description: String(doc.description || doc.subtype || '').trim(),
      ...period,
      overdueDays,
      bucket,
    });
  }

  const rows = Array.from(grouped.values()).sort((a, b) => b.totalRemaining - a.totalRemaining || b.totalOverdue - a.totalOverdue);
  return { asOfDate: refDate, rows, totals: debtTotals(rows), invalidPeriod, unresolved };
}

// =========================================================================
// Statutory Financial Statements (B01-DN, B02-DN, B03-DN & Trial Balance)
// =========================================================================

export interface DepositTerm {
  key: string;
  dueDate?: string;
  maturityDate?: string;
  events?: { date: string; action: string; previousMaturityDate?: string }[];
}

export interface LedgerEntryInput {
  sourceReference?: string;
  sourceModule?: string;
  key?: string;
  voucherCode?: string;
  entryDate: string;
  description?: string;
  partnerName?: string;
  debitAccount?: string;
  creditAccount?: string;
  amount?: number;
  status?: string;
  reversed?: boolean;
  lines?: Array<{ account: string; debit: number; credit: number }>;
}

export interface TrialBalanceRow {
  key: string;
  account: string;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
}

export interface BalanceSheetLine {
  code: string;
  name: string;
  accounts: string;
  opening: number;
  closing: number;
  isSection?: boolean;
  isTotal?: boolean;
}

export interface IncomeStatementLine {
  code: string;
  name: string;
  accounts: string;
  amount: number;
  priorAmount?: number;
  isTotal?: boolean;
}

export interface CashFlowLine {
  code: string;
  name: string;
  amount: number;
  priorAmount?: number;
  isSection?: boolean;
  isTotal?: boolean;
}

export interface FinancialStatementsBundle {
  fromDate: string;
  toDate: string;
  postedEntryCount: number;
  trialBalance: TrialBalanceRow[];
  trialTotals: {
    openingDebit: number;
    openingCredit: number;
    periodDebit: number;
    periodCredit: number;
    closingDebit: number;
    closingCredit: number;
    balanced: boolean;
  };
  b01: BalanceSheetLine[];
  b01Summary: {
    totalAssetsOpening: number;
    totalAssetsClosing: number;
    totalEquityAndLiabilitiesOpening: number;
    totalEquityAndLiabilitiesClosing: number;
    balanced: boolean;
    diffClosing: number;
  };
  b02: IncomeStatementLine[];
  b02Summary: {
    netRevenue: number;
    grossProfit: number;
    profitBeforeTax: number;
    profitAfterTax: number;
  };
  b03: CashFlowLine[];
  b03Summary: {
    operatingCashFlow: number;
    investingCashFlow: number;
    financingCashFlow: number;
    netCashChange: number;
    openingCash: number;
    closingCash: number;
    glClosingCash: number;
    cashReconciled: boolean;
  };
}

function normalizeAcct(raw: string): string {
  return String(raw || '').replace(/^TK\s*/i, '').trim().split(/\s+/)[0] || '';
}

function extractLines(entry: LedgerEntryInput): Array<{ account: string; debit: number; credit: number }> {
  if (Array.isArray(entry.lines) && entry.lines.length > 0) {
    return entry.lines
      .map((l) => ({
        account: normalizeAcct(l.account),
        debit: Math.max(0, Math.round(Number(l.debit) || 0)),
        credit: Math.max(0, Math.round(Number(l.credit) || 0)),
      }))
      .filter((l) => l.account && (l.debit > 0 || l.credit > 0));
  }
  const amt = Math.max(0, Math.round(Number(entry.amount) || 0));
  const out: Array<{ account: string; debit: number; credit: number }> = [];
  const d = normalizeAcct(entry.debitAccount || '');
  const c = normalizeAcct(entry.creditAccount || '');
  if (d && amt > 0) out.push({ account: d, debit: amt, credit: 0 });
  if (c && amt > 0) out.push({ account: c, debit: 0, credit: amt });
  return out;
}

function isClosingEntry(lines: Array<{ account: string; debit: number; credit: number }>): boolean {
  return lines.some((l) => l.account.startsWith('911'));
}

function isOpeningVoucher(entry: LedgerEntryInput, fromDate: string): boolean {
  const code = String(entry.voucherCode || '').toUpperCase();
  const d = String(entry.entryDate || '').slice(0, 10);
  if (code.startsWith('SDDK-') || code.startsWith('OPENING-')) {
    return d <= fromDate;
  }
  return Boolean(d && d < fromDate);
}

function computePriorPeriodDates(fromDate: string, toDate: string): { fromDate: string; toDate: string } | null {
  const fromMs = Date.parse(`${fromDate}T00:00:00Z`);
  const toMs = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) return null;
  const fromD = new Date(fromMs);
  const toD = new Date(toMs);
  const fullMonthsSpan = (toD.getUTCFullYear() - fromD.getUTCFullYear()) * 12 + (toD.getUTCMonth() - fromD.getUTCMonth()) + 1;
  const isMonthAligned = fromD.getUTCDate() === 1 && new Date(Date.UTC(toD.getUTCFullYear(), toD.getUTCMonth() + 1, 0)).getUTCDate() === toD.getUTCDate();
  if (isMonthAligned && fullMonthsSpan >= 1) {
    const pFrom = new Date(Date.UTC(fromD.getUTCFullYear(), fromD.getUTCMonth() - fullMonthsSpan, 1));
    const pTo = new Date(Date.UTC(fromD.getUTCFullYear(), fromD.getUTCMonth(), 0));
    return { fromDate: pFrom.toISOString().slice(0, 10), toDate: pTo.toISOString().slice(0, 10) };
  }
  const spanDays = Math.max(1, Math.round((toMs - fromMs) / 86_400_000) + 1);
  const pTo = new Date(fromMs - 86_400_000);
  const pFrom = new Date(fromMs - spanDays * 86_400_000);
  return { fromDate: pFrom.toISOString().slice(0, 10), toDate: pTo.toISOString().slice(0, 10) };
}

export function buildVietnameseFinancialStatements(input: {
  glEntries: LedgerEntryInput[];
  depositTerms?: DepositTerm[];
  fromDate: string;
  toDate: string;
  _skipPrior?: boolean;
}): FinancialStatementsBundle {
  const fromDate = String(input.fromDate || '').slice(0, 10) || '2026-01-01';
  const toDate = String(input.toDate || '').slice(0, 10) || '2026-12-31';

  const posted = (input.glEntries || []).filter((e) => !e.reversed && (!e.status || e.status === 'Đã ghi sổ cái'));
  const acctMap = new Map<string, { openD: number; openC: number; perD: number; perC: number }>();
  // Track TK 131 & 331 by partner/sub-account so advances and receivables never illegally net across different entities
  const partnerAcctMap = new Map<string, { prefix: '131' | '331'; openD: number; openC: number; perD: number; perC: number }>();

  const ensureAcct = (acct: string) => {
    let rec = acctMap.get(acct);
    if (!rec) {
      rec = { openD: 0, openC: 0, perD: 0, perC: 0 };
      acctMap.set(acct, rec);
    }
    return rec;
  };
  const recordPartnerAcct = (acct: string, partnerName: string | undefined, phase: 'open' | 'per', d: number, c: number) => {
    const prefix = acct.startsWith('131') ? '131' : acct.startsWith('331') ? '331' : null;
    if (!prefix) return;
    const pKey = `${prefix}|${acct}|${String(partnerName || '').trim().toLocaleLowerCase('vi-VN') || '__default__'}`;
    let rec = partnerAcctMap.get(pKey);
    if (!rec) {
      rec = { prefix, openD: 0, openC: 0, perD: 0, perC: 0 };
      partnerAcctMap.set(pKey, rec);
    }
    if (phase === 'open') { rec.openD += d; rec.openC += c; }
    else { rec.perD += d; rec.perC += c; }
  };

  // Track P&L movements excluding closing (911) entries
  const pnlDebit = new Map<string, number>();
  const pnlCredit = new Map<string, number>();

  // Track direct cash flows (TK 111 / 112 / 113 in-period)
  let cf01_salesReceipts = 0;
  let cf02_supplierPayments = 0;
  let cf03_employeePayments = 0;
  let cf04_interestPaid = 0;
  let cf05_citPaid = 0;
  let cf06_otherOperatingIn = 0;
  let cf07_otherOperatingOut = 0;
  let cf21_assetPurchases = 0;
  let cf22_assetDisposals = 0;
  let cf23_debtPurchases = 0;
  let cf24_debtRecoveries = 0;
  let cf25_equityPurchases = 0;
  let cf26_equityRecoveries = 0;
  let cf31_equityContributions = 0;
  let cf33_borrowings = 0;
  let cf34_repayments = 0;

  let postedInRangeCount = 0;

  for (const entry of posted) {
    const d = String(entry.entryDate || '').slice(0, 10);
    if (!d || d > toDate) continue;
    const lines = extractLines(entry);
    if (!lines.length) continue;

    const opening = isOpeningVoucher(entry, fromDate);
    if (opening) {
      for (const l of lines) {
        const rec = ensureAcct(l.account);
        rec.openD += l.debit;
        rec.openC += l.credit;
        recordPartnerAcct(l.account, entry.partnerName, 'open', l.debit, l.credit);
      }
      continue;
    }

    if (d < fromDate) continue;
    postedInRangeCount += 1;

    for (const l of lines) {
      const rec = ensureAcct(l.account);
      rec.perD += l.debit;
      rec.perC += l.credit;
      recordPartnerAcct(l.account, entry.partnerName, 'per', l.debit, l.credit);
    }

    // B02-DN P&L accumulation (ignore 911 closing entries)
    if (!isClosingEntry(lines)) {
      for (const l of lines) {
        if (/^[5678]/.test(l.account)) {
          pnlDebit.set(l.account, (pnlDebit.get(l.account) || 0) + l.debit);
          pnlCredit.set(l.account, (pnlCredit.get(l.account) || 0) + l.credit);
        }
      }
    }

    // B03-DN Direct Cash Flow classification (only non-internal-transfer cash movements, including TK 111/112/113)
    const isCashAcct = (acct: string) => /^(111|112|113)/.test(acct);
    const cashIn = lines.filter((l) => isCashAcct(l.account)).reduce((s, l) => s + l.debit, 0);
    const cashOut = lines.filter((l) => isCashAcct(l.account)).reduce((s, l) => s + l.credit, 0);
    const netCashMove = cashIn - cashOut;
    if (netCashMove !== 0) {
      const nonCash = lines.filter((l) => !isCashAcct(l.account));
      const classifyIn = (amt: number, acct: string) => {
        if (/^(131|511|3387|1388)/.test(acct)) cf01_salesReceipts += amt;
        else if (/^(211|212|213|217|711)/.test(acct)) cf22_assetDisposals += amt;
        else if (/^128/.test(acct)) cf24_debtRecoveries += amt;
        else if (/^(221|222|228)/.test(acct)) cf26_equityRecoveries += amt;
        else if (/^(411)/.test(acct)) cf31_equityContributions += amt;
        else if (/^(341)/.test(acct)) cf33_borrowings += amt;
        else cf06_otherOperatingIn += amt;
      };
      const classifyOut = (amt: number, acct: string) => {
        if (/^(331|156|152|153|641|642|627|242)/.test(acct)) cf02_supplierPayments += amt;
        else if (/^(334|3383|3384|3385|3386|3382)/.test(acct)) cf03_employeePayments += amt;
        else if (/^(635)/.test(acct)) cf04_interestPaid += amt;
        else if (/^(3334)/.test(acct)) cf05_citPaid += amt;
        else if (/^(211|212|213|217|241)/.test(acct)) cf21_assetPurchases += amt;
        else if (/^128/.test(acct)) cf23_debtPurchases += amt;
        else if (/^(221|222|228)/.test(acct)) cf25_equityPurchases += amt;
        else if (/^(341)/.test(acct)) cf34_repayments += amt;
        else cf07_otherOperatingOut += amt;
      };
      if (netCashMove > 0) {
        const creditCounter = nonCash.filter((l) => l.credit > 0);
        const totalCounter = creditCounter.reduce((s, l) => s + l.credit, 0);
        if (creditCounter.length > 1 && totalCounter > 0) {
          let remaining = netCashMove;
          creditCounter.forEach((l, idx) => {
            const share = idx === creditCounter.length - 1 ? remaining : Math.round((netCashMove * l.credit) / totalCounter);
            remaining -= share;
            classifyIn(share, l.account);
          });
        } else {
          classifyIn(netCashMove, creditCounter[0]?.account || '');
        }
      } else {
        const outAbs = Math.abs(netCashMove);
        const debitCounter = nonCash.filter((l) => l.debit > 0);
        const totalCounter = debitCounter.reduce((s, l) => s + l.debit, 0);
        if (debitCounter.length > 1 && totalCounter > 0) {
          let remaining = outAbs;
          debitCounter.forEach((l, idx) => {
            const share = idx === debitCounter.length - 1 ? remaining : Math.round((outAbs * l.debit) / totalCounter);
            remaining -= share;
            classifyOut(share, l.account);
          });
        } else {
          classifyOut(outAbs, debitCounter[0]?.account || '');
        }
      }
    }
  }

  // Build Trial Balance
  const trialBalance: TrialBalanceRow[] = Array.from(acctMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([account, rec]) => {
      const openNet = rec.openD - rec.openC;
      const openingDebit = openNet > 0 ? openNet : 0;
      const openingCredit = openNet < 0 ? -openNet : 0;
      const closeNet = openNet + rec.perD - rec.perC;
      const closingDebit = closeNet > 0 ? closeNet : 0;
      const closingCredit = closeNet < 0 ? -closeNet : 0;
      return {
        key: account,
        account,
        openingDebit,
        openingCredit,
        periodDebit: rec.perD,
        periodCredit: rec.perC,
        closingDebit,
        closingCredit,
      };
    });

  const trialTotals = trialBalance.reduce(
    (acc, r) => ({
      openingDebit: acc.openingDebit + r.openingDebit,
      openingCredit: acc.openingCredit + r.openingCredit,
      periodDebit: acc.periodDebit + r.periodDebit,
      periodCredit: acc.periodCredit + r.periodCredit,
      closingDebit: acc.closingDebit + r.closingDebit,
      closingCredit: acc.closingCredit + r.closingCredit,
      balanced: true,
    }),
    { openingDebit: 0, openingCredit: 0, periodDebit: 0, periodCredit: 0, closingDebit: 0, closingCredit: 0, balanced: true },
  );
  trialTotals.balanced =
    trialTotals.openingDebit === trialTotals.openingCredit &&
    trialTotals.periodDebit === trialTotals.periodCredit &&
    trialTotals.closingDebit === trialTotals.closingCredit;

  // Helper functions for B01-DN
  const netSide = (prefixes: string[], which: 'opening' | 'closing', nature: 'debit' | 'credit'): number => {
    let sum = 0;
    for (const r of trialBalance) {
      if (!prefixes.some((p) => r.account.startsWith(p))) continue;
      const d = which === 'opening' ? r.openingDebit : r.closingDebit;
      const c = which === 'opening' ? r.openingCredit : r.closingCredit;
      sum += nature === 'debit' ? d - c : c - d;
    }
    return sum;
  };

  // Unclosed current-period net profit (5xx + 7xx - 6xx - 8xx still sitting unclosed on Trial Balance)
  const unclosedProfit = (which: 'opening' | 'closing'): number => {
    const rev = netSide(['511', '515', '711'], which, 'credit') - netSide(['521'], which, 'debit');
    const exp = netSide(['632', '635', '641', '642', '621', '622', '627', '811', '821'], which, 'debit');
    return rev - exp;
  };

  const partnerSideSum = (prefix: '131' | '331', which: 'opening' | 'closing', side: 'debit' | 'credit'): number => {
    let total = 0;
    for (const rec of partnerAcctMap.values()) {
      if (rec.prefix !== prefix) continue;
      const net = which === 'opening'
        ? (rec.openD - rec.openC)
        : (rec.openD - rec.openC + rec.perD - rec.perC);
      if (side === 'debit' && net > 0) total += net;
      if (side === 'credit' && net < 0) total += Math.abs(net);
    }
    return total;
  };

  const terms = new Map((input.depositTerms || []).map(term => [term.key, term]));
  const b01Calc = (which: 'opening' | 'closing') => {
    const asOf = which === 'opening' && Number.isFinite(Date.parse(fromDate))
      ? new Date(Date.parse(fromDate) - 86400000).toISOString().slice(0, 10) : toDate;
    const cutoff = String(Number(asOf.slice(0, 4)) + 1) + asOf.slice(4);
    let longInvestments = 0;
    let shortDeposits = 0;
    let longGuarantees = 0;
    for (const entry of posted) {
      if (!['term_deposit_1281', 'deposits_escrow'].includes(entry.sourceModule || '')
        || !entry.entryDate || entry.entryDate > toDate || (which === 'opening' && !isOpeningVoucher(entry, fromDate))) continue;
      const term = terms.get(String(entry.sourceReference || '').split(':')[0]);
      if (!term) continue;
      const renewal = term.events?.find(event => event.action === 'rollover' && event.date > asOf);
      const due = renewal ? renewal.previousMaturityDate : term.maturityDate || term.dueDate;
      if (!due) continue;
      for (const line of extractLines(entry)) {
        if (due > cutoff && line.account.startsWith('128')) longInvestments += line.debit - line.credit;
        if (due <= cutoff && line.account.startsWith('244')) shortDeposits += line.debit - line.credit;
        if (due > cutoff && line.account.startsWith('344')) longGuarantees += line.credit - line.debit;
      }
    }
    const c111 = netSide(['111', '112', '113'], which, 'debit');
    const c110 = c111;
    const c120 = netSide(['121', '128', '2291'], which, 'debit') - longInvestments;
    const c131 = partnerSideSum('131', which, 'debit');
    const c132 = partnerSideSum('331', which, 'debit');
    const c136 = netSide(['136', '138', '141'], which, 'debit') + shortDeposits;
    const c137 = -netSide(['2293'], which, 'credit');
    const c130 = c131 + c132 + c136 + c137;
    const c141 = netSide(['151', '152', '153', '154', '155', '156', '157', '158'], which, 'debit');
    const c149 = -netSide(['2294'], which, 'credit');
    const c140 = c141 + c149;
    const c151 = netSide(['242'], which, 'debit');
    const c152 = netSide(['133'], which, 'debit');
    const c158 = -netSide(['2298'], which, 'credit');
    const c150 = c151 + c152 + c158;
    const c100 = c110 + c120 + c130 + c140 + c150;

    const c222 = netSide(['211', '212', '213'], which, 'debit');
    const c223 = -netSide(['214'], which, 'credit') + netSide(['2147'], which, 'credit'); // negative contra-asset
    const c220 = c222 + c223;
    const c240 = netSide(['241'], which, 'debit');
    const c210 = netSide(['244'], which, 'debit') - shortDeposits;
    const c230 = netSide(['217', '2147'], which, 'debit');
    const c250 = netSide(['221', '222', '228', '2292'], which, 'debit') + longInvestments;
    const c260 = netSide(['243'], which, 'debit');
    const c200 = c210 + c220 + c230 + c240 + c250 + c260;
    const c270 = c100 + c200;

    const c311 = partnerSideSum('331', which, 'credit');
    const c312 = partnerSideSum('131', which, 'credit');
    const c313 = netSide(['333'], which, 'credit');
    const c314 = netSide(['334'], which, 'credit');
    const c318 = netSide(['3387'], which, 'credit');
    const c319 = netSide(['338'], which, 'credit') - c318 + netSide(['335'], which, 'credit') + netSide(['344'], which, 'credit') - longGuarantees;
    const c320 = netSide(['341'], which, 'credit');
    const c300 = c311 + c312 + c313 + c314 + c318 + c319 + c320 + longGuarantees;

    const c411 = netSide(['411'], which, 'credit');
    const c421 = netSide(['421'], which, 'credit') + unclosedProfit(which);
    const c400 = c411 + c421 + netSide(['412', '413', '414', '418', '419'], which, 'credit');
    const c440 = c300 + c400;

    return {
      c100, c110, c111, c120, c130, c131, c132, c136, c137, c140, c141, c149, c150, c151, c152, c158,
      c200, c210, c220, c222, c223, c230, c240, c250, c260, c270,
      c338: longGuarantees, c300, c311, c312, c313, c314, c318, c319, c320,
      c400, c411, c421, c440,
    };
  };

  const openB01 = b01Calc('opening');
  const closeB01 = b01Calc('closing');

  const b01: BalanceSheetLine[] = [
    { code: '100', name: 'A. TÀI SẢN NGẮN HẠN', accounts: '110 + 120 + 130 + 140 + 150', opening: openB01.c100, closing: closeB01.c100, isSection: true },
    { code: '110', name: 'I. Tiền và các khoản tương đương tiền', accounts: '111, 112, 113', opening: openB01.c110, closing: closeB01.c110 },
    { code: '111', name: '1. Tiền mặt và tiền gửi ngân hàng', accounts: '111, 112, 113', opening: openB01.c111, closing: closeB01.c111 },
    { code: '120', name: 'Đầu tư tài chính ngắn hạn', accounts: '121, 128, 2291', opening: openB01.c120, closing: closeB01.c120 },
    { code: '130', name: 'II. Các khoản phải thu ngắn hạn', accounts: '131, 136, 138, 141, 331 (Nợ), 2293', opening: openB01.c130, closing: closeB01.c130 },
    { code: '131', name: '1. Phải thu ngắn hạn của khách hàng', accounts: '131 (Dư Nợ không bù trừ)', opening: openB01.c131, closing: closeB01.c131 },
    { code: '132', name: '2. Trả trước cho người bán ngắn hạn', accounts: '331 (Dư Nợ không bù trừ)', opening: openB01.c132, closing: closeB01.c132 },
    { code: '136', name: '3. Phải thu khác (gồm tạm ứng 141, trung gian 1388)', accounts: '136, 138, 141, 244 ngắn hạn', opening: openB01.c136, closing: closeB01.c136 },
    { code: '137', name: '4. Dự phòng phải thu ngắn hạn khó đòi (*)', accounts: '2293 (ghi âm)', opening: openB01.c137, closing: closeB01.c137 },
    { code: '140', name: 'III. Hàng tồn kho', accounts: '151..158, 2294', opening: openB01.c140, closing: closeB01.c140 },
    { code: '141', name: '1. Hàng tồn kho', accounts: '151..158', opening: openB01.c141, closing: closeB01.c141 },
    { code: '149', name: '2. Dự phòng giảm giá hàng tồn kho (*)', accounts: '2294 (ghi âm)', opening: openB01.c149, closing: closeB01.c149 },
    { code: '150', name: 'IV. Tài sản ngắn hạn khác', accounts: '133, 242, 2298', opening: openB01.c150, closing: closeB01.c150 },
    { code: '151', name: '1. Chi phí trả trước ngắn hạn / chờ phân bổ', accounts: '242', opening: openB01.c151, closing: closeB01.c151 },
    { code: '152', name: '2. Thuế GTGT được khấu trừ', accounts: '133', opening: openB01.c152, closing: closeB01.c152 },
    { code: '200', name: 'B. TÀI SẢN DÀI HẠN', accounts: '210 + 220 + 230 + 240 + 250 + 260', opening: openB01.c200, closing: closeB01.c200, isSection: true },
    { code: '210', name: 'Ký quỹ, ký cược dài hạn', accounts: '244', opening: openB01.c210, closing: closeB01.c210 },
    { code: '220', name: 'I. Tài sản cố định (giá trị còn lại)', accounts: '211, 212, 213 trừ 214', opening: openB01.c220, closing: closeB01.c220 },
    { code: '222', name: '- Nguyên giá tài sản cố định', accounts: '211, 212, 213', opening: openB01.c222, closing: closeB01.c222 },
    { code: '223', name: '- Giá trị hao mòn lũy kế', accounts: '214 (ghi âm)', opening: openB01.c223, closing: closeB01.c223 },
    { code: '230', name: 'Bất động sản đầu tư', accounts: '217, 2147', opening: openB01.c230, closing: closeB01.c230 },
    { code: '240', name: 'II. Tài sản dở dang dài hạn', accounts: '241', opening: openB01.c240, closing: closeB01.c240 },
    { code: '250', name: 'Đầu tư tài chính dài hạn', accounts: '128 dài hạn, 221, 222, 228, 2292', opening: openB01.c250, closing: closeB01.c250 },
    { code: '260', name: 'Tài sản thuế thu nhập hoãn lại', accounts: '243', opening: openB01.c260, closing: closeB01.c260 },
    { code: '270', name: 'TỔNG CỘNG TÀI SẢN (270 = 100 + 200)', accounts: '100 + 200', opening: openB01.c270, closing: closeB01.c270, isTotal: true },
    { code: '300', name: 'C. NỢ PHẢI TRẢ', accounts: '311..320, 338', opening: openB01.c300, closing: closeB01.c300, isSection: true },
    { code: '311', name: '1. Phải trả người bán', accounts: '331 (Dư Có không bù trừ)', opening: openB01.c311, closing: closeB01.c311 },
    { code: '312', name: '2. Người mua trả tiền trước', accounts: '131 (Dư Có không bù trừ)', opening: openB01.c312, closing: closeB01.c312 },
    { code: '313', name: '3. Thuế và các khoản phải nộp Nhà nước', accounts: '333', opening: openB01.c313, closing: closeB01.c313 },
    { code: '314', name: '4. Phải trả người lao động', accounts: '334', opening: openB01.c314, closing: closeB01.c314 },
    { code: '318', name: '5. Doanh thu chưa thực hiện', accounts: '3387', opening: openB01.c318, closing: closeB01.c318 },
    { code: '319', name: '6. Phải trả khác (thu hộ, BHXH, ký quỹ)', accounts: '335, 338 trừ 3387, 344 ngắn hạn', opening: openB01.c319, closing: closeB01.c319 },
    { code: '320', name: '7. Vay và nợ thuê tài chính', accounts: '341', opening: openB01.c320, closing: closeB01.c320 },
    { code: '338', name: 'Phải trả dài hạn khác', accounts: '344 dài hạn', opening: openB01.c338, closing: closeB01.c338 },
    { code: '400', name: 'D. VỐN CHỦ SỞ HỮU', accounts: '411 + 421', opening: openB01.c400, closing: closeB01.c400, isSection: true },
    { code: '411', name: '1. Vốn góp của chủ sở hữu', accounts: '411', opening: openB01.c411, closing: closeB01.c411 },
    { code: '421', name: '2. Lợi nhuận sau thuế chưa phân phối (gồm KQ kỳ này)', accounts: '421 + KQ chưa kết chuyển', opening: openB01.c421, closing: closeB01.c421 },
    { code: '440', name: 'TỔNG CỘNG NGUỒN VỐN (440 = 300 + 400)', accounts: '300 + 400', opening: openB01.c440, closing: closeB01.c440, isTotal: true },
  ];

  // B02-DN Income Statement (allow negative adjustment/reversal balances)
  const sumPnl = (prefixes: string[], side: 'credit' | 'debit'): number => {
    let total = 0;
    const map = side === 'credit' ? pnlCredit : pnlDebit;
    const contra = side === 'credit' ? pnlDebit : pnlCredit;
    for (const [acct, val] of map.entries()) {
      if (prefixes.some((p) => acct.startsWith(p))) total += val;
    }
    for (const [acct, val] of contra.entries()) {
      if (prefixes.some((p) => acct.startsWith(p))) total -= val;
    }
    return total;
  };

  const p01 = sumPnl(['511'], 'credit');
  const p02 = sumPnl(['521'], 'debit');
  const p10 = p01 - p02;
  const p11 = sumPnl(['632'], 'debit');
  const p20 = p10 - p11;
  const p21 = sumPnl(['515'], 'credit');
  const p22 = sumPnl(['635'], 'debit');
  const p25 = sumPnl(['641'], 'debit');
  const p26 = sumPnl(['642'], 'debit');
  const p30 = p20 + p21 - p22 - p25 - p26;
  const p31 = sumPnl(['711'], 'credit');
  const p32 = sumPnl(['811'], 'debit');
  const p40 = p31 - p32;
  const p50 = p30 + p40;
  const p51 = sumPnl(['8211', '821'], 'debit');
  const p60 = p50 - p51;

  const b02: IncomeStatementLine[] = [
    { code: '01', name: '1. Doanh thu bán hàng và cung cấp dịch vụ', accounts: 'TK 511', amount: p01 },
    { code: '02', name: '2. Các khoản giảm trừ doanh thu', accounts: 'TK 521', amount: p02 },
    { code: '10', name: '3. Doanh thu thuần về bán hàng và cung cấp dịch vụ (10 = 01 - 02)', accounts: '511 - 521', amount: p10, isTotal: true },
    { code: '11', name: '4. Giá vốn hàng bán', accounts: 'TK 632', amount: p11 },
    { code: '20', name: '5. Lợi nhuận gộp về bán hàng và cung cấp dịch vụ (20 = 10 - 11)', accounts: '10 - 11', amount: p20, isTotal: true },
    { code: '21', name: '6. Doanh thu hoạt động tài chính', accounts: 'TK 515', amount: p21 },
    { code: '22', name: '7. Chi phí tài chính', accounts: 'TK 635', amount: p22 },
    { code: '25', name: '8. Chi phí bán hàng', accounts: 'TK 641', amount: p25 },
    { code: '26', name: '9. Chi phí quản lý doanh nghiệp', accounts: 'TK 642', amount: p26 },
    { code: '30', name: '10. Lợi nhuận thuần từ hoạt động kinh doanh', accounts: '20 + 21 - 22 - 25 - 26', amount: p30, isTotal: true },
    { code: '31', name: '11. Thu nhập khác', accounts: 'TK 711', amount: p31 },
    { code: '32', name: '12. Chi phí khác', accounts: 'TK 811', amount: p32 },
    { code: '40', name: '13. Lợi nhuận khác (40 = 31 - 32)', accounts: '31 - 32', amount: p40 },
    { code: '50', name: '14. Tổng lợi nhuận kế toán trước thuế (50 = 30 + 40)', accounts: '30 + 40', amount: p50, isTotal: true },
    { code: '51', name: '15. Chi phí thuế TNDN hiện hành', accounts: 'TK 8211', amount: p51 },
    { code: '60', name: '16. Lợi nhuận sau thuế thu nhập doanh nghiệp (60 = 50 - 51)', accounts: '50 - 51', amount: p60, isTotal: true },
  ];

  // B03-DN Direct Cash Flow Statement
  const cf20 = cf01_salesReceipts - cf02_supplierPayments - cf03_employeePayments - cf04_interestPaid - cf05_citPaid + cf06_otherOperatingIn - cf07_otherOperatingOut;
  const cf30 = cf22_assetDisposals - cf21_assetPurchases
    + cf24_debtRecoveries - cf23_debtPurchases + cf26_equityRecoveries - cf25_equityPurchases;
  const cf40 = cf31_equityContributions + cf33_borrowings - cf34_repayments;
  const cf50 = cf20 + cf30 + cf40;
  const cf60 = openB01.c111;
  const cf70 = cf60 + cf50;

  const b03: CashFlowLine[] = [
    { code: 'I', name: 'I. Lưu chuyển tiền từ hoạt động kinh doanh', amount: cf20, isSection: true },
    { code: '01', name: '1. Tiền thu từ bán hàng, cung cấp dịch vụ và doanh thu khác', amount: cf01_salesReceipts },
    { code: '02', name: '2. Tiền chi trả cho người cung cấp hàng hóa và dịch vụ', amount: -cf02_supplierPayments },
    { code: '03', name: '3. Tiền chi trả cho người lao động và bảo hiểm', amount: -cf03_employeePayments },
    { code: '04', name: '4. Tiền lãi vay đã trả', amount: -cf04_interestPaid },
    { code: '05', name: '5. Thuế thu nhập doanh nghiệp đã nộp', amount: -cf05_citPaid },
    { code: '06', name: '6. Tiền thu khác từ hoạt động kinh doanh', amount: cf06_otherOperatingIn },
    { code: '07', name: '7. Tiền chi khác cho hoạt động kinh doanh', amount: -cf07_otherOperatingOut },
    { code: '20', name: 'Lưu chuyển tiền thuần từ hoạt động kinh doanh', amount: cf20, isTotal: true },
    { code: 'II', name: 'II. Lưu chuyển tiền từ hoạt động đầu tư', amount: cf30, isSection: true },
    { code: '21', name: '1. Tiền chi để mua sắm, xây dựng TSCĐ', amount: -cf21_assetPurchases },
    { code: '22', name: '2. Tiền thu từ thanh lý, nhượng bán TSCĐ', amount: cf22_assetDisposals },
    { code: '23', name: 'Tiền chi cho vay, mua công cụ nợ', amount: -cf23_debtPurchases },
    { code: '24', name: 'Tiền thu hồi cho vay, bán lại công cụ nợ', amount: cf24_debtRecoveries },
    { code: '25', name: 'Tiền chi đầu tư góp vốn vào đơn vị khác', amount: -cf25_equityPurchases },
    { code: '26', name: 'Tiền thu hồi đầu tư góp vốn vào đơn vị khác', amount: cf26_equityRecoveries },
    { code: '30', name: 'Lưu chuyển tiền thuần từ hoạt động đầu tư', amount: cf30, isTotal: true },
    { code: 'III', name: 'III. Lưu chuyển tiền từ hoạt động tài chính', amount: cf40, isSection: true },
    { code: '31', name: '1. Tiền thu từ nhận vốn góp của chủ sở hữu', amount: cf31_equityContributions },
    { code: '33', name: '2. Tiền thu từ đi vay', amount: cf33_borrowings },
    { code: '34', name: '3. Tiền trả nợ gốc vay', amount: -cf34_repayments },
    { code: '40', name: 'Lưu chuyển tiền thuần từ hoạt động tài chính', amount: cf40, isTotal: true },
    { code: '50', name: 'Lưu chuyển tiền thuần trong kỳ (50 = 20 + 30 + 40)', amount: cf50, isTotal: true },
    { code: '60', name: 'Tiền và tương đương tiền đầu kỳ', amount: cf60 },
    { code: '70', name: 'Tiền và tương đương tiền cuối kỳ (70 = 50 + 60)', amount: cf70, isTotal: true },
  ];

  const priorDates = !input._skipPrior ? computePriorPeriodDates(fromDate, toDate) : null;
  const priorBundle = priorDates
    ? buildVietnameseFinancialStatements({ glEntries: input.glEntries, depositTerms: input.depositTerms, fromDate: priorDates.fromDate, toDate: priorDates.toDate, _skipPrior: true })
    : null;
  const b02WithPrior = priorBundle
    ? b02.map((line) => ({ ...line, priorAmount: priorBundle.b02.find((p) => p.code === line.code)?.amount ?? 0 }))
    : b02;
  const b03WithPrior = priorBundle
    ? b03.map((line) => ({ ...line, priorAmount: priorBundle.b03.find((p) => p.code === line.code)?.amount ?? 0 }))
    : b03;

  return {
    fromDate,
    toDate,
    postedEntryCount: postedInRangeCount,
    trialBalance,
    trialTotals,
    b01,
    b01Summary: {
      totalAssetsOpening: openB01.c270,
      totalAssetsClosing: closeB01.c270,
      totalEquityAndLiabilitiesOpening: openB01.c440,
      totalEquityAndLiabilitiesClosing: closeB01.c440,
      balanced: closeB01.c270 === closeB01.c440,
      diffClosing: closeB01.c270 - closeB01.c440,
    },
    b02: b02WithPrior,
    b02Summary: {
      netRevenue: p10,
      grossProfit: p20,
      profitBeforeTax: p50,
      profitAfterTax: p60,
    },
    b03: b03WithPrior,
    b03Summary: {
      operatingCashFlow: cf20,
      investingCashFlow: cf30,
      financingCashFlow: cf40,
      netCashChange: cf50,
      openingCash: cf60,
      closingCash: cf70,
      glClosingCash: closeB01.c111,
      cashReconciled: cf70 === closeB01.c111,
    },
  };
}
