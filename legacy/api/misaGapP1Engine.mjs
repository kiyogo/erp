import { extractLinesFromGlEntry } from './ledgerPostingRules.mjs';
import { resolveNonCashThreshold } from './taxPolicyEngine.mjs';
import { vietnamNowIso } from './accountingPeriodLockAndAudit.mjs';
import { prepaidAuditIssues } from './prepaidRules.mjs';
import { computeThreeWayVatReconciliation } from './vatClosingAndReconcile.mjs';
import { replacesOriginal } from './invoiceLifecycle.mjs';
import { assetOriginalCost, isFixedAsset } from './assetRules.mjs';
// KIYOVN ERP P1 pure accounting engine:
// 1. Invoice-by-invoice payment clearing (ClearingDebtByInvoice / multi-object) in exact BigInt.
// 2. Deferred revenue allocation schedule (TK 3387 -> TK 511) in exact BigInt.
// 3. Risky supplier MST cross-exposure scanner & Vietnam State Budget Treasury payment codes (C1-02/NS).
// 4. 11-group comprehensive automated ledger & sub-ledger audit check (KIYOVN ERP).

export const VN_TREASURY_SUB_ITEMS = [
  { subItem: '1701', chapter: '754', label: 'Thuế GTGT hàng sản xuất, kinh doanh trong nước', account: '33311' },
  { subItem: '1702', chapter: '754', label: 'Thuế GTGT hàng nhập khẩu', account: '33312' },
  { subItem: '1052', chapter: '754', label: 'Thuế thu nhập doanh nghiệp (TNDN)', account: '3334' },
  { subItem: '1001', chapter: '754', label: 'Thuế thu nhập cá nhân từ tiền lương, tiền công', account: '3335' },
  { subItem: '1004', chapter: '754', label: 'Thuế thu nhập cá nhân từ đầu tư vốn, vãng lai', account: '3335' },
  { subItem: '2862', chapter: '754', label: 'Lệ phí môn bài bậc 1 (vốn trên 10 tỷ)', account: '3338' },
  { subItem: '2863', chapter: '754', label: 'Lệ phí môn bài bậc 2 (vốn từ 10 tỷ trở xuống)', account: '3338' },
  { subItem: '1751', chapter: '754', label: 'Thuế tiêu thụ đặc biệt (TTĐB)', account: '3332' },
  { subItem: '1901', chapter: '754', label: 'Thuế xuất khẩu, nhập khẩu', account: '3333' },
  { subItem: '1551', chapter: '754', label: 'Thuế tài nguyên', account: '3336' },
  { subItem: '2001', chapter: '754', label: 'Thuế bảo vệ môi trường (BVMT)', account: '33381' },
  { subItem: '4911', chapter: '754', label: 'Tiền chậm nộp thuế GTGT', account: '3339' },
  { subItem: '4918', chapter: '754', label: 'Tiền chậm nộp thuế TNDN', account: '3339' },
];

const toBigIntVnd = (n) => BigInt(Math.round(Number(n || 0)));

export function normalizeTaxCode(mst) {
  return String(mst || '').replace(/[^0-9-]/g, '').trim();
}

export function normalizePartnerText(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes unpaid invoices and unallocated cash vouchers available for invoice-level clearing.
 */
export function computeInvoiceClearingCandidates({ side = 'receivable', documents = [], cashVouchers = [], clearings = [] }) {
  const docType = side === 'payable' ? 'purchase' : 'sale';
  const expectedCashType = side === 'payable' ? 'Chi' : 'Thu';

  const clearedByVoucher = new Map();
  for (const c of Array.isArray(clearings) ? clearings : []) {
    const vid = String(c.cashVoucherId || '').trim();
    if (!vid) continue;
    clearedByVoucher.set(vid, (clearedByVoucher.get(vid) || 0n) + toBigIntVnd(c.amount));
  }

  const unpaidInvoices = [];
  for (const d of Array.isArray(documents) ? documents : []) {
    if (d.documentType !== docType) continue;
    if (d.status === 'Đã hủy' || d.subtype === 'Báo giá') continue;
    const total = toBigIntVnd(d.amount);
    const paid = toBigIntVnd(d.paidAmount);
    const remaining = total > paid ? total - paid : 0n;
    if (remaining <= 0n) continue;
    unpaidInvoices.push({
      documentKey: String(d.key || ''),
      code: String(d.code || ''),
      documentDate: String(d.documentDate || '').slice(0, 10),
      dueDate: String(d.dueDate || d.documentDate || '').slice(0, 10),
      partnerKey: String(d.partnerKey || ''),
      partnerName: String(d.partnerName || ''),
      taxCode: String(d.taxCode || ''),
      totalAmount: Number(total),
      paidAmount: Number(paid),
      remainingAmount: Number(remaining),
    });
  }

  const availableVouchers = [];
  for (const v of Array.isArray(cashVouchers) ? cashVouchers : []) {
    const vType = String(v.type || '').trim();
    if (vType !== expectedCashType) continue;
    if (String(v.status || '') === 'Đã hủy') continue;
    const vid = String(v.id || v.key || '');
    const total = toBigIntVnd(v.amount);
    const alreadyCleared = clearedByVoucher.get(vid) || 0n;
    const unallocated = total > alreadyCleared ? total - alreadyCleared : 0n;
    if (unallocated <= 0n) continue;
    availableVouchers.push({
      voucherId: vid,
      code: String(v.code || ''),
      transactionDate: String(v.transaction_date || v.date || '').slice(0, 10),
      partnerName: String(v.recipient_or_payer || v.partnerName || ''),
      note: String(v.note || v.description || ''),
      totalAmount: Number(total),
      clearedAmount: Number(alreadyCleared),
      availableAmount: Number(unallocated),
    });
  }

  return {
    side,
    unpaidInvoices: unpaidInvoices.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    availableVouchers: availableVouchers.sort((a, b) => b.transactionDate.localeCompare(a.transactionDate)),
  };
}

/**
 * Exact BigInt deferred revenue schedule (TK 3387 -> TK 511) with zero rounding drift.
 * Last period absorbs any remainder so sum(periods) === totalAmount.
 */
export function buildDeferredRevenueSchedule({ totalAmount, months, startPeriod }) {
  const total = toBigIntVnd(totalAmount);
  const n = Math.max(1, Math.min(120, Math.round(Number(months || 1))));
  if (total <= 0n) throw new Error('Tổng doanh thu nhận trước phải lớn hơn 0.');
  const match = /^(\d{4})-(\d{2})$/.exec(String(startPeriod || '').trim());
  if (!match) throw new Error('Kỳ bắt đầu phân bổ phải có định dạng YYYY-MM.');
  let year = Number(match[1]);
  let month = Number(match[2]);
  if (month < 1 || month > 12) throw new Error('Tháng bắt đầu không hợp lệ.');

  const base = total / BigInt(n);
  let distributed = 0n;
  const schedule = [];
  for (let i = 0; i < n; i++) {
    const period = `${year}-${String(month).padStart(2, '0')}`;
    const amt = i === n - 1 ? total - distributed : base;
    distributed += amt;
    schedule.push({
      index: i + 1,
      period,
      plannedAmount: Number(amt),
      recognizedAmount: 0,
      status: 'Chờ phân bổ',
      glVoucherCode: '',
    });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return {
    totalAmount: Number(total),
    months: n,
    monthlyAmount: Number(base),
    schedule,
  };
}

export function computeDeferredRevenueRecognition({ item, period, recognizeAllRemaining = false }) {
  const total = toBigIntVnd(item.totalAmount);
  const already = toBigIntVnd(item.recognizedAmount);
  const remaining = total > already ? total - already : 0n;
  if (remaining <= 0n) {
    throw new Error('Khoản doanh thu nhận trước này đã được kết chuyển hết sang TK 511.');
  }
  const schedule = Array.isArray(item.schedule) ? item.schedule.map((s) => ({ ...s })) : [];
  let amountToRecognize = 0n;
  if (recognizeAllRemaining) {
    amountToRecognize = remaining;
    for (const slot of schedule) {
      if (slot.status !== 'Đã phân bổ') {
        slot.recognizedAmount = slot.plannedAmount;
        slot.status = 'Đã phân bổ';
      }
    }
  } else {
    const targetPeriod = String(period || '').trim();
    if (targetPeriod && schedule.some((s) => s.period === targetPeriod && s.status === 'Đã phân bổ')) {
      throw new Error(`Kỳ ${targetPeriod} đã được phân bổ doanh thu trước đó, không thể chạy lại gây trùng bút toán.`);
    }
    const hit = schedule.find((s) => s.period === targetPeriod && s.status !== 'Đã phân bổ');
    if (hit) {
      const planned = toBigIntVnd(hit.plannedAmount);
      amountToRecognize = planned > remaining ? remaining : planned;
      hit.recognizedAmount = Number(amountToRecognize);
      hit.status = 'Đã phân bổ';
    } else {
      const monthly = toBigIntVnd(item.monthlyAmount || Math.floor(Number(total) / Math.max(1, Number(item.months || 1))));
      amountToRecognize = monthly > remaining ? remaining : monthly;
      if (amountToRecognize <= 0n) amountToRecognize = remaining;
      if (targetPeriod) {
        schedule.push({
          period: targetPeriod,
          plannedAmount: Number(amountToRecognize),
          recognizedAmount: Number(amountToRecognize),
          status: 'Đã phân bổ',
        });
      }
    }
  }
  const nextRecognized = already + amountToRecognize;
  const nextRemaining = total > nextRecognized ? total - nextRecognized : 0n;
  return {
    amount: Number(amountToRecognize),
    nextRecognizedAmount: Number(nextRecognized),
    nextRemainingAmount: Number(nextRemaining),
    nextStatus: nextRemaining === 0n ? 'Đã phân bổ hết' : 'Đang phân bổ',
    schedule,
    lines: [
      { account: String(item.deferredAccount || '3387'), debit: Number(amountToRecognize), credit: 0 },
      { account: String(item.revenueAccount || '5113'), debit: 0, credit: Number(amountToRecognize) },
    ],
  };
}

/**
 * Cross-checks risky suppliers list (by taxCode or normalized name) against purchase documents & input e-invoices.
 */
export function scanRiskySupplierExposure({ riskyList = [], documents = [], inputEInvoices = [] }) {
  const byMst = new Map();
  const byName = new Map();
  for (const r of Array.isArray(riskyList) ? riskyList : []) {
    const mst = normalizeTaxCode(r.taxCode);
    const nm = normalizePartnerText(r.supplierName);
    if (mst) byMst.set(mst, r);
    if (nm) byName.set(nm, r);
  }
  const matches = [];
  for (const d of Array.isArray(documents) ? documents : []) {
    if (d.documentType !== 'purchase' || d.status === 'Đã hủy') continue;
    const mst = normalizeTaxCode(d.taxCode);
    const nm = normalizePartnerText(d.partnerName);
    const hit = (mst && byMst.get(mst)) || (nm && byName.get(nm));
    if (hit) {
      matches.push({
        source: 'Chứng từ mua hàng',
        refCode: String(d.code || d.key || ''),
        date: String(d.documentDate || '').slice(0, 10),
        supplierName: String(d.partnerName || hit.supplierName || ''),
        taxCode: mst || normalizeTaxCode(hit.taxCode),
        amount: Number(d.amount || 0),
        vatAmount: Number(d.vatAmount || 0),
        riskLevel: String(hit.riskLevel || hit.internalSeverity || 'Cao'),
        riskReason: String(hit.reason || hit.riskIndicators || 'Thuộc danh sách NCC có dấu hiệu rủi ro thuế'),
      });
    }
  }
  for (const inv of Array.isArray(inputEInvoices) ? inputEInvoices : []) {
    const mst = normalizeTaxCode(inv.sellerTaxCode);
    const nm = normalizePartnerText(inv.sellerName);
    const hit = (mst && byMst.get(mst)) || (nm && byName.get(nm));
    if (hit) {
      matches.push({
        source: 'HĐĐT đầu vào (XML)',
        refCode: `${inv.invoiceSeries || ''}-${inv.invoiceNumber || inv.key || ''}`.replace(/^-/, ''),
        date: String(inv.invoiceDate || '').slice(0, 10),
        supplierName: String(inv.sellerName || hit.supplierName || ''),
        taxCode: mst || normalizeTaxCode(hit.taxCode),
        amount: Number(inv.totalAmount || 0),
        vatAmount: Number(inv.vatAmount || 0),
        riskLevel: String(hit.riskLevel || hit.internalSeverity || 'Cao'),
        riskReason: String(hit.reason || hit.riskIndicators || 'Thuộc danh sách NCC có dấu hiệu rủi ro thuế'),
      });
    }
  }
  return {
    matchedCount: matches.length,
    totalExposureVnd: matches.reduce((s, m) => s + Number(m.amount || 0), 0),
    totalVatAtRiskVnd: matches.reduce((s, m) => s + Number(m.vatAmount || 0), 0),
    matches,
  };
}

// Số dư Nợ trừ Có lũy kế, gồm bút toán đầu kỳ và các tài khoản chi tiết.
export function ledgerBalances(posted) {
  const net = new Map();
  for (const e of posted) {
    for (const line of extractLinesFromGlEntry(e)) {
      net.set(line.account, (net.get(line.account) || 0n) + toBigIntVnd(line.debit) - toBigIntVnd(line.credit));
    }
  }
  return prefix => [...net].reduce((sum, [account, value]) => account.startsWith(prefix) ? sum + value : sum, 0n);
}

/**
 * 11-Group Comprehensive Automated Audit Check (KIYOVN ERP 1..11).
 */
export function computeElevenPointAuditReport({
  from = '',
  to = '',
  glEntries = [],
  cashVouchers = [],
  bankAccounts = [],
  documents = [],
  inventoryItems = [],
  inventoryVouchers = [],
  assets = [],
  prepaids = [],
  deferredRevenues = [],
  outputEInvoices = [],
  inputEInvoices = [],
  costingRecords = [],
  links = [],
  shareholders = [],
  legalForm = '',
}) {
  const inRange = (d) => {
    const s = String(d || '').slice(0, 10);
    if (!s) return true;
    if (from && s < from) return false;
    if (to && s > to) return false;
    return true;
  };

  const periodGl = (Array.isArray(glEntries) ? glEntries : []).filter((e) => inRange(e.entryDate));
  const postedGl = periodGl.filter((e) => !e.status || e.status === 'Đã ghi sổ cái');
  const unpostedGl = periodGl.filter((e) => e.status && e.status !== 'Đã ghi sổ cái' && e.status !== 'Đã đảo bút toán');

  // Group 1: Trạng thái ghi sổ và cân bằng Nợ/Có từng bút toán
  const unbalancedEntries = [];
  let totalGlDebit = 0n;
  let totalGlCredit = 0n;
  const accountTotals = new Map();
  for (const e of postedGl) {
    let eDr = 0n;
    let eCr = 0n;
    for (const l of extractLinesFromGlEntry(e)) {
      const dr = toBigIntVnd(l.debit);
      const cr = toBigIntVnd(l.credit);
      eDr += dr;
      eCr += cr;
      const acc = String(l.account || '').trim();
      if (acc) {
        const cur = accountTotals.get(acc) || { dr: 0n, cr: 0n };
        cur.dr += dr;
        cur.cr += cr;
        accountTotals.set(acc, cur);
      }
    }
    totalGlDebit += eDr;
    totalGlCredit += eCr;
    if (eDr !== eCr) {
      unbalancedEntries.push({ ref: e.voucherCode || e.key, detail: `Lệch Nợ/Có ${Number(eDr - eCr).toLocaleString('vi-VN')} đ` });
    }
  }

  // Group 2: Tiền mặt & Tiền gửi (âm quỹ, phiếu nháp/chưa hoàn tất)
  const periodCash = (Array.isArray(cashVouchers) ? cashVouchers : []).filter((c) => inRange(c.transaction_date || c.date));
  const pendingCash = periodCash.filter(
    (c) => c.status && !['Đã hoàn thành', 'Hoàn thành', 'Đã duyệt', 'Đã ghi sổ', 'Đã hủy'].includes(c.status),
  );
  let pettyNet = 0n;
  for (const c of periodCash) {
    if (['petty', 'cash'].includes(c.source) && (!c.status || ['Đã hoàn thành', 'Hoàn thành', 'Đã ghi sổ'].includes(c.status))) {
      pettyNet += c.type === 'Thu' ? toBigIntVnd(c.amount) : -toBigIntVnd(c.amount);
    }
  }

  // Group 3: Kho và Mua hàng
  const periodPurchases = (Array.isArray(documents) ? documents : []).filter((d) => d.documentType === 'purchase' && d.status !== 'Đã hủy' && inRange(d.documentDate));
  const purchaseMissingTaxCode = periodPurchases.filter((d) => Number(d.vatAmount || 0) > 0 && !String(d.taxCode || '').trim());
  const negativeStockItems = (Array.isArray(inventoryItems) ? inventoryItems : []).filter((it) => Number(it.stockQty ?? it.stock ?? 0) < 0);

  // Group 4: Công nợ 131 / 331 (chứng từ quá hạn chưa thu/trả hoặc số đã thu > tổng tiền)
  const overpaidDocs = (Array.isArray(documents) ? documents : []).filter(
    (d) => inRange(d.documentDate) && d.status !== 'Đã hủy' && Number(d.paidAmount || 0) > Number(d.amount || 0),
  );

  const throughEnd = glEntries.filter(e => (!e.status || e.status === 'Đã ghi sổ cái') && (!to || e.entryDate <= to));
  const balances = ledgerBalances(throughEnd);
  const debtWarnings = [];
  const receivable = balances('131');
  const payable = -balances('331');
  if (receivable < 0n) debtWarnings.push({ ref: '131', detail: `Dư Có thuần ${(-receivable).toLocaleString('vi-VN')} đ. Đối chiếu khách ứng trước theo từng đối tượng.` });
  if (payable < 0n) debtWarnings.push({ ref: '331', detail: `Dư Nợ thuần ${(-payable).toLocaleString('vi-VN')} đ. Đối chiếu trả trước cho từng nhà cung cấp.` });
  const capitalIssues = [];
  if (['joint_stock', 'public_company'].includes(legalForm)) {
    const holders = shareholders.filter(h => !to || !h.joinDate || h.joinDate <= to);
    const missing = holders.filter(h => h.paidValue == null || h.paidValue === '').length;
    const paid = holders.reduce((sum, h) => sum + toBigIntVnd(h.paidValue), 0n);
    const capital = -balances('4111');
    const premium = -balances('4112');
    if (missing || capital !== paid || (!holders.length && premium !== 0n)) {
      capitalIssues.push({ ref: '4111', detail: `TK 4111 có ${capital.toLocaleString('vi-VN')} đ, sổ cổ đông có ${holders.length} hồ sơ, ${missing} hồ sơ thiếu số thực góp. Đã khai thực góp ${paid.toLocaleString('vi-VN')} đ. Đối chiếu riêng thặng dư 4112 là ${premium.toLocaleString('vi-VN')} đ.` });
    }
  }

  // Group 5: Tài sản cố định (211 / 214)
  const assetList = Array.isArray(assets) ? assets : [];
  const fixedAssets = assetList.filter(isFixedAsset);
  const invalidAssets = assetList.filter((a) => {
    const cost = assetOriginalCost(a);
    const depr = Number(a.accumulatedDepreciation || 0);
    return cost > 0 && depr > cost;
  });

  // Group 6: CCDC, Chi phí trả trước (242) và Doanh thu nhận trước (3387)
  const prepaidIssues = prepaidAuditIssues(prepaids, throughEnd, from, to, vietnamNowIso().slice(0, 10));
  const overAllocated242 = (Array.isArray(prepaids) ? prepaids : []).filter((p) => Number(p.allocatedAmount || 0) > Number(p.totalAmount || 0));
  const overRecognized3387 = (Array.isArray(deferredRevenues) ? deferredRevenues : []).filter((d) => Number(d.recognizedAmount || 0) > Number(d.totalAmount || 0));

  // Group 7: Thuế GTGT (1331 / 33311 vs HĐĐT đầu ra/vào)
  const allOutList = Array.isArray(outputEInvoices) ? outputEInvoices : [];
  const { output } = computeThreeWayVatReconciliation({ from, to, glEntries, outputInvoices: allOutList });
  const outInvVat = output.portal.vatAmount;
  const gl33311Cr = output.ledger.vatAmount;
  const vatOutDiff = outInvVat - gl33311Cr;
  const ineligibleInput5M = (Array.isArray(inputEInvoices) ? inputEInvoices : []).filter(
    (inv) => inRange(inv.invoiceDate) && inv.status !== 'cancelled' && Number(inv.totalAmount || 0) >= resolveNonCashThreshold(inv.invoiceDate).amount && /^(tm|tiền mặt|cash)$/i.test(String(inv.paymentMethod || '').trim()),
  );

  // Group 8: Kho và Bán hàng (HĐĐT vs Chứng từ bán hàng & Xuất kho)
  const periodSales = (Array.isArray(documents) ? documents : []).filter((d) => d.documentType === 'sale' && d.status !== 'Đã hủy' && d.subtype !== 'Báo giá' && inRange(d.documentDate));
  const periodInvIssues = (Array.isArray(inventoryVouchers) ? inventoryVouchers : []).filter((v) => v.type === 'Xuất kho' && inRange(v.transactionDate));
  const issuedIds = new Set();
  const byInvoiceId = new Map(allOutList.filter(i => i.id).map(i => [i.id, i]));
  for (const invoice of byInvoiceId.values()) {
    if (!['issued', 'adjusted'].includes(invoice.status) || (to && (invoice.issued_date || invoice.issuedDate) > to)) continue;
    // Liên kết đơn bán có thể vẫn trỏ đến bản gốc sau một chuỗi thay thế.
    let current = invoice;
    while (current && !issuedIds.has(current.id)) {
      issuedIds.add(current.id);
      if (!replacesOriginal(current)) break;
      current = byInvoiceId.get(current.parent_einvoice_id || current.parentEinvoiceId);
    }
  }
  const linkedSales = new Set();
  for (const link of links) {
    if (link.status && link.status !== 'active') continue;
    const forward = link.source_type === 'finance_document' && link.target_type === 'tax_hub_einvoice';
    const reverse = link.target_type === 'finance_document' && link.source_type === 'tax_hub_einvoice';
    if ((forward || reverse) && issuedIds.has(forward ? link.target_id : link.source_id)) {
      linkedSales.add(forward ? link.source_id : link.target_id);
    }
  }
  const salesWithoutInvoice = periodSales.filter(d => Number(d.amount || 0) > 0 && !d.invoiceNumber && !d.einvoiceId && !linkedSales.has(d.key || d.id));

  // Group 9: Giá thành và Chi phí dở dang (154)
  const gl154 = Array.from(accountTotals.entries())
    .filter(([acc]) => acc.startsWith('154'))
    .reduce((s, [, v]) => s + (v.dr - v.cr), 0n);
  const openCostingCount = (Array.isArray(costingRecords) ? costingRecords : []).filter((c) => c.status !== 'Đã hoàn thành').length;

  // Group 10: Bảng cân đối phát sinh (Tổng phát sinh Nợ === Tổng phát sinh Có)
  const trialBalanceDiff = totalGlDebit - totalGlCredit;

  // Group 11: Kết chuyển lãi lỗ cuối kỳ (kiểm tra số dư TK đầu 5, 6, 7, 8 chưa kết chuyển sang 911)
  let unclosedPnL = 0n;
  for (const [acc, v] of accountTotals.entries()) {
    if (/^[5678]/.test(acc)) {
      const bal = v.dr > v.cr ? v.dr - v.cr : v.cr - v.dr;
      unclosedPnL += bal;
    }
  }

  const groups = [
    {
      groupNo: 1,
      code: 'G01_POSTING',
      title: '1. Trạng thái ghi sổ và hạch toán chứng từ',
      status: unbalancedEntries.length > 0 ? 'error' : unpostedGl.length > 0 ? 'warn' : 'passed',
      issueCount: unbalancedEntries.length + unpostedGl.length,
      summary:
        unbalancedEntries.length > 0
          ? `${unbalancedEntries.length} bút toán lệch Nợ/Có và ${unpostedGl.length} bút toán chờ duyệt.`
          : unpostedGl.length > 0
            ? `${unpostedGl.length} bút toán chưa ghi Sổ Cái.`
            : `Tất cả ${postedGl.length} bút toán trong kỳ đều cân bằng Nợ = Có.`,
      samples: [...unbalancedEntries.slice(0, 5), ...unpostedGl.slice(0, 5).map((u) => ({ ref: u.voucherCode || u.key, detail: `Trạng thái: ${u.status}` }))],
    },
    {
      groupNo: 2,
      code: 'G02_CASH_BANK',
      title: '2. Tiền mặt và Tiền gửi ngân hàng',
      status: pettyNet < 0n ? 'error' : pendingCash.length > 0 ? 'warn' : 'passed',
      issueCount: (pettyNet < 0n ? 1 : 0) + pendingCash.length,
      summary:
        pettyNet < 0n
          ? `Quỹ tiền mặt âm ${Number(pettyNet).toLocaleString('vi-VN')} đ; ${pendingCash.length} phiếu thu chi chưa hoàn tất.`
          : `Đã rà soát ${periodCash.length} phiếu thu chi và ${bankAccounts.length} tài khoản ngân hàng (${pendingCash.length} phiếu chờ duyệt).`,
      samples: pendingCash.slice(0, 5).map((c) => ({ ref: c.code || c.id, detail: `${c.type} ${Number(c.amount || 0).toLocaleString('vi-VN')} đ - ${c.status}` })),
    },
    {
      groupNo: 3,
      code: 'G03_INVENTORY_PURCHASE',
      title: '3. Kho và Mua hàng',
      status: negativeStockItems.length > 0 ? 'error' : purchaseMissingTaxCode.length > 0 ? 'warn' : 'passed',
      issueCount: negativeStockItems.length + purchaseMissingTaxCode.length,
      summary:
        negativeStockItems.length > 0
          ? `${negativeStockItems.length} mặt hàng đang tồn kho âm; ${purchaseMissingTaxCode.length} chứng từ mua có VAT thiếu MST.`
          : `Rà soát ${periodPurchases.length} chứng từ mua và ${inventoryItems.length} mặt hàng kho (${purchaseMissingTaxCode.length} cảnh báo MST).`,
      samples: [
        ...negativeStockItems.slice(0, 4).map((it) => ({ ref: it.sku || it.key, detail: `${it.name} tồn âm ${it.stockQty}` })),
        ...purchaseMissingTaxCode.slice(0, 4).map((d) => ({ ref: d.code, detail: `Chứng từ mua ${d.partnerName} thiếu MST` })),
      ],
    },
    {
      groupNo: 4,
      code: 'G04_DEBT_131_331',
      title: '4. Công nợ Phải thu (131) và Phải trả (331)',
      status: overpaidDocs.length ? 'error' : debtWarnings.length ? 'warn' : 'passed',
      issueCount: overpaidDocs.length + debtWarnings.length,
      summary: [`${overpaidDocs.length} chứng từ thanh toán vượt giá trị.`, ...debtWarnings.map(w => `TK ${w.ref} ${w.detail}`)].join(' '),
      samples: [...debtWarnings, ...overpaidDocs.slice(0, 5).map(d => ({ ref: d.code, detail: `Đã thanh toán ${Number(d.paidAmount).toLocaleString('vi-VN')} > Tổng ${Number(d.amount).toLocaleString('vi-VN')}` }))],
    },
    {
      groupNo: 5,
      code: 'G05_FIXED_ASSETS',
      title: '5. Tài sản cố định (TK 211 và 214)',
      status: invalidAssets.length > 0 ? 'error' : 'passed',
      issueCount: invalidAssets.length,
      summary: invalidAssets.length > 0 ? `${invalidAssets.length} thẻ tài sản có hao mòn lũy kế vượt nguyên giá.` : `Có ${fixedAssets.length} TSCĐ trong ${assetList.length} thẻ tài sản. Không có hao mòn vượt nguyên giá.`,
      samples: invalidAssets.slice(0, 5).map((a) => ({ ref: a.code || a.key, detail: `${a.name}: hao mòn > nguyên giá` })),
    },
    {
      groupNo: 6,
      code: 'G06_CCDC_242_3387',
      title: '6. CCDC, Chi phí trả trước (242) và Doanh thu nhận trước (3387)',
      status: overAllocated242.length + overRecognized3387.length > 0 ? 'error' : prepaidIssues.length ? 'warn' : 'passed',
      issueCount: overAllocated242.length + overRecognized3387.length + prepaidIssues.length,
      summary: `Đã rà soát ${prepaids.length} khoản TK 242 và ${deferredRevenues.length} khoản TK 3387. Có ${overAllocated242.length + overRecognized3387.length} khoản vượt giá trị và ${prepaidIssues.length} cảnh báo đối chiếu 242.`,
      samples: [
        ...prepaidIssues.slice(0, 3),
        ...overAllocated242.slice(0, 3).map((p) => ({ ref: p.code, detail: 'Phân bổ 242 vượt tổng giá trị' })),
        ...overRecognized3387.slice(0, 3).map((d) => ({ ref: d.code, detail: 'Kết chuyển 3387 vượt tổng doanh thu' })),
      ],
    },
    {
      groupNo: 7,
      code: 'G07_VAT_TAX',
      title: '7. Thuế GTGT (Đối chiếu HĐĐT với Sổ Cái 33311 và ngưỡng thanh toán)',
      status: ineligibleInput5M.length > 0 ? 'error' : vatOutDiff || output.discrepancyCount ? 'warn' : 'passed',
      issueCount: ineligibleInput5M.length + (output.discrepancyCount || (vatOutDiff ? 1 : 0)),
      summary: `GTGT bán ra trên hóa đơn ${outInvVat.toLocaleString('vi-VN')} đ, phát sinh thuần TK 33311 ${gl33311Cr.toLocaleString('vi-VN')} đ, lệch ${vatOutDiff.toLocaleString('vi-VN')} đ. Có ${output.discrepancyCount} hóa đơn cần đối chiếu và ${ineligibleInput5M.length} hóa đơn đầu vào trả tiền mặt từ ngưỡng kiểm tra.`,
      samples: [
        ...output.discrepancySample.slice(0, 5).map(i => ({ ref: i.invoiceSeries + i.invoiceNumber || i.id, detail: `GTGT trên hóa đơn trừ số đã ghép trên sổ là ${i.difference.toLocaleString('vi-VN')} đ` })),
        ...(vatOutDiff ? output.glOnlySample.slice(0, 5).map(e => ({ ref: e.voucherCode, detail: `Chưa ghép được hóa đơn trong kỳ cho ${e.amount.toLocaleString('vi-VN')} đ trên sổ` })) : []),
        ...ineligibleInput5M.slice(0, 5).map(i => ({ ref: `${i.invoiceSeries || ''}-${i.invoiceNumber || ''}`, detail: `${i.sellerName}: ${Number(i.totalAmount).toLocaleString('vi-VN')} đ thanh toán tiền mặt` })),
      ],
    },
    {
      groupNo: 8,
      code: 'G08_SALES_STOCK_INVOICE',
      title: '8. Kho, Bán hàng và Đối chiếu Hóa đơn bán ra',
      status: salesWithoutInvoice.length > 0 ? 'warn' : 'passed',
      issueCount: salesWithoutInvoice.length,
      summary: `${periodSales.length} chứng từ bán hàng, ${periodInvIssues.length} phiếu xuất kho, ${output.portal.count} HĐĐT đã phát hành (${salesWithoutInvoice.length} chứng từ bán hàng chưa xác minh liên kết HĐ đã phát hành).`,
      samples: salesWithoutInvoice.slice(0, 5).map((d) => ({ ref: d.code, detail: `${d.partnerName} - ${Number(d.amount || 0).toLocaleString('vi-VN')} đ chưa xác minh liên kết HĐ` })),
    },
    {
      groupNo: 9,
      code: 'G09_COSTING_154',
      title: '9. Giá thành và Chi phí sản xuất dở dang (TK 154)',
      status: gl154 < 0n ? 'error' : openCostingCount > 0 ? 'warn' : 'passed',
      issueCount: (gl154 < 0n ? 1 : 0) + openCostingCount,
      summary: `Số dư thuần TK 154 trong kỳ: ${Number(gl154).toLocaleString('vi-VN')} đ; ${openCostingCount} hồ sơ giá thành chưa đóng kỳ.`,
      samples: gl154 < 0n ? [{ ref: 'TK 154', detail: `Dư Có TK 154 bất thường (${Number(gl154).toLocaleString('vi-VN')} đ)` }] : [],
    },
    {
      groupNo: 10,
      code: 'G10_TRIAL_BALANCE',
      title: '10. Kiểm tra Bảng cân đối phát sinh (Tổng Nợ = Tổng Có)',
      status: trialBalanceDiff !== 0n ? 'error' : capitalIssues.length ? 'warn' : 'passed',
      issueCount: (trialBalanceDiff !== 0n ? 1 : 0) + capitalIssues.length,
      summary: `Tổng phát sinh Nợ: ${Number(totalGlDebit).toLocaleString('vi-VN')} đ - Tổng phát sinh Có: ${Number(totalGlCredit).toLocaleString('vi-VN')} đ - Chênh lệch: ${Number(trialBalanceDiff).toLocaleString('vi-VN')} đ.` + (capitalIssues.length ? ' ' + capitalIssues[0].detail : ''),
      samples: trialBalanceDiff !== 0n ? [{ ref: 'F01-CDPS', detail: `Lệch cân đối phát sinh ${Number(trialBalanceDiff).toLocaleString('vi-VN')} đ` }, ...capitalIssues] : capitalIssues,
    },
    {
      groupNo: 11,
      code: 'G11_CLOSING_PNL',
      title: '11. Kết chuyển lãi lỗ cuối kỳ (TK đầu 5, 6, 7, 8 -> 911 -> 421)',
      status: unclosedPnL > 0n ? 'warn' : 'passed',
      issueCount: unclosedPnL > 0n ? 1 : 0,
      summary:
        unclosedPnL > 0n
          ? `Còn số dư chưa kết chuyển cuối kỳ trên các TK đầu 5, 6, 7, 8 (tổng tuyệt đối ${Number(unclosedPnL).toLocaleString('vi-VN')} đ).`
          : 'Các tài khoản doanh thu và chi phí (đầu 5, 6, 7, 8) đã được kết chuyển hết về 0.',
      samples: unclosedPnL > 0n ? [{ ref: 'TK 911', detail: 'Cần chạy Kết chuyển lãi lỗ cuối kỳ trước khi lập BCTC.' }] : [],
    },
  ];

  return {
    from,
    to,
    totals: {
      totalGroups: 11,
      passedGroups: groups.filter((g) => g.status === 'passed').length,
      warnGroups: groups.filter((g) => g.status === 'warn').length,
      errorGroups: groups.filter((g) => g.status === 'error').length,
    },
    groups,
  };
}
