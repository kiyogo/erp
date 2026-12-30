// Quy tắc thuế GTGT và TNDN: hạn nộp hồ sơ, thuế suất TNDN, thuế GTGT phải nộp theo kỳ, tiền chậm nộp.
import { isPublicNonWorkingDay } from './holidayRules.mjs';
// Hạn khai, tạm nộp và quyết toán thông thường. Ngày nghỉ theo lịch dùng chung tại holidayRules.mjs.
// Điều 44 Luật 38/2019/QH14 và Điều 10, Điều 24 Nghị định 252/2026/NĐ-CP.

// Từ 01/07/2026 Luật Quản lý thuế 108/2025/QH15 và Nghị định 252/2026/NĐ-CP thay Luật 38/2019/QH14 và Nghị định 126/2020/NĐ-CP.
export const NEW_TAX_ADMINISTRATION_FROM = '2026-07-01';
// Luật Thuế GTGT 48/2024/QH15 (từ 01/07/2025) hạ ngưỡng thanh toán không dùng tiền mặt từ 20 triệu xuống 5 triệu đồng.
const VAT_NON_CASH_THRESHOLDS = [{ from: '0000-01-01', amount: 20_000_000 }, { from: '2025-07-01', amount: 5_000_000 }];

export const TAX_FILING_TYPES = {
  vat: 'Thuế GTGT',
  citProvisional: 'Thuế TNDN tạm tính',
  citFinalization: 'Quyết toán thuế TNDN',
  pitWithholding: 'Thuế TNCN khấu trừ',
};

const pad = (value) => String(value).padStart(2, '0');
const parseIso = (iso) => new Date(`${iso}T00:00:00Z`);
const formatIso = (date) => date.toISOString().slice(0, 10);
const lastDayOfMonth = (year, month) => formatIso(new Date(Date.UTC(year, month, 0)));
const addDays = (iso, days) => formatIso(new Date(parseIso(iso).getTime() + days * 86_400_000));

// Điều 3 khoản 7 Nghị định 252/2026/NĐ-CP, Luật Quản lý thuế: hạn trùng ngày nghỉ thì chuyển sang ngày làm việc liền kề sau (thứ bảy, chủ nhật và ngày
// nghỉ lễ, tết theo holidayRules.mjs).
export function nextWorkingDay(iso) {
  let day = iso;
  while (isPublicNonWorkingDay(day)) day = addDays(day, 1);
  return day;
}

function monthAfter(iso, offset) {
  const date = parseIso(iso);
  const index = date.getUTCFullYear() * 12 + date.getUTCMonth() + offset;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

// Trả về { deadline, basis } hoặc ném lỗi tiếng Việt. periodEnd là ngày cuối kỳ kê khai.
export function taxFilingDeadline({ taxType, filingMethod, periodEnd }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(periodEnd || '') || !Number.isFinite(parseIso(periodEnd).getTime()) ||
    formatIso(parseIso(periodEnd)) !== periodEnd) throw new Error('Ngày kết thúc kỳ không hợp lệ.');
  const next = monthAfter(periodEnd, 1);
  const lastOfNext = lastDayOfMonth(next.year, next.month);
  let deadline;
  let basis;
  if (taxType === TAX_FILING_TYPES.vat || taxType === TAX_FILING_TYPES.pitWithholding) {
    if (filingMethod === 'Tháng') {
      deadline = `${next.year}-${pad(next.month)}-20`;
      basis = deadline >= NEW_TAX_ADMINISTRATION_FROM
        ? 'Hạn nộp hồ sơ và nộp tiền: ngày 20 của tháng sau kỳ kê khai tháng (Luật Quản lý thuế 108/2025/QH15, Nghị định 252/2026/NĐ-CP Điều 10)'
        : 'Hạn nộp hồ sơ và nộp tiền: ngày 20 của tháng sau kỳ kê khai tháng (Luật Quản lý thuế 38/2019 Điều 44)';
    } else if (filingMethod === 'Quý') {
      deadline = lastOfNext;
      basis = deadline >= NEW_TAX_ADMINISTRATION_FROM
        ? 'Hạn nộp hồ sơ và nộp tiền: ngày cuối của tháng đầu quý sau (Luật Quản lý thuế 108/2025/QH15, Nghị định 252/2026/NĐ-CP Điều 10)'
        : 'Hạn nộp hồ sơ và nộp tiền: ngày cuối của tháng đầu quý sau (Luật Quản lý thuế 38/2019 Điều 44)';
    } else {
      throw new Error('Chọn chu kỳ kê khai Tháng hoặc Quý để tính hạn nộp.');
    }
  } else if (taxType === TAX_FILING_TYPES.citProvisional) {
    const old = `${next.year}-${pad(next.month)}-30`;
    if (old < NEW_TAX_ADMINISTRATION_FROM) {
      deadline = old;
      basis = 'Tạm nộp thuế TNDN quý: chậm nhất ngày thứ 30 của tháng đầu quý sau (Luật Quản lý thuế 38/2019 Điều 55)';
    } else {
      deadline = lastOfNext;
      basis = 'Tạm nộp thuế TNDN quý: ngày cuối của tháng đầu quý sau (Nghị định 252/2026 Điều 24 khoản 2)';
    }
  } else if (taxType === TAX_FILING_TYPES.citFinalization) {
    const third = monthAfter(periodEnd, 3);
    deadline = lastDayOfMonth(third.year, third.month);
    const rule = deadline < NEW_TAX_ADMINISTRATION_FROM
      ? 'điểm a khoản 2 Điều 44 Luật Quản lý thuế 38/2019/QH14'
      : 'điểm a khoản 5 Điều 10 Nghị định 252/2026/NĐ-CP';
    basis = `Quyết toán thuế TNDN năm chậm nhất vào ngày cuối tháng thứ ba kể từ ngày kết thúc kỳ quyết toán theo ${rule}.`;
  } else {
    throw new Error('Loại thuế này chưa có quy tắc tính hạn nộp.');
  }
  return { deadline: nextWorkingDay(deadline), basis };
}

// Luật Thuế TNDN 67/2025/QH15 Điều 10 (kỳ tính thuế từ 2025): doanh thu kỳ liền trước tới 3 tỷ 15%, trên 3 đến 50 tỷ 17%, còn lại 20%.
// Miễn thuế theo NĐ 141/2026 / NQ 198/2025 được tách riêng khỏi bậc thuế suất và xét thêm kỳ ngắn quy năm, ngoại lệ giao dịch liên kết.
export function citRate({
  taxYear,
  previousYearRevenue,
  activeMonths = 12,
  smeExemptionEligible = false,
  hasRelatedPartyException = false,
}) {
  if (!Number.isInteger(taxYear)) throw new Error('Năm tính thuế không hợp lệ.');
  if (previousYearRevenue != null && (!Number.isSafeInteger(previousYearRevenue) || previousYearRevenue < 0)) {
    throw new Error('Doanh thu năm trước không hợp lệ.');
  }
  if (!Number.isInteger(activeMonths) || activeMonths < 1 || activeMonths > 12) {
    throw new Error('Số tháng hoạt động năm trước phải là số nguyên từ 1 đến 12.');
  }
  if (taxYear < 2025) {
    return {
      rate: 0.20,
      effectiveRate: 0.20,
      annualizedRevenue: previousYearRevenue ?? null,
      exemptionApplied: false,
      exemptionBasis: '',
      basis: 'Thuế suất phổ thông 20% (Luật Thuế TNDN 14/2008/QH12)',
    };
  }
  if (previousYearRevenue == null) {
    return {
      rate: 0.20, effectiveRate: 0.20, annualizedRevenue: null, exemptionApplied: false, exemptionBasis: '',
      basis: 'Chưa xác định được doanh thu năm trước. Tạm tính theo mức phổ thông 20% để đối chiếu.',
    };
  }
  const months = activeMonths;
  const annualizedRevenue = months < 12
    ? Number((BigInt(previousYearRevenue) * 12n + BigInt(Math.floor(months / 2))) / BigInt(months))
    : previousYearRevenue;
  if (!Number.isSafeInteger(annualizedRevenue)) throw new Error('Doanh thu quy năm vượt phạm vi tính chính xác theo đồng.');

  let rate = 0.20;
  let basis = 'Doanh thu kỳ trước trên 50 tỷ đồng: 20% (Luật 67/2025/QH15 Điều 10)';
  if (annualizedRevenue <= 3_000_000_000) {
    rate = 0.15;
    basis = months < 12
      ? `Doanh thu kỳ trước quy năm (${months} tháng) tới 3 tỷ đồng: 15% (Luật 67/2025/QH15 Điều 10)`
      : 'Doanh thu kỳ trước tới 3 tỷ đồng: 15% (Luật 67/2025/QH15 Điều 10)';
  } else if (annualizedRevenue <= 50_000_000_000) {
    rate = 0.17;
    basis = 'Doanh thu kỳ trước trên 3 tỷ đến 50 tỷ đồng: 17% (Luật 67/2025/QH15 Điều 10)';
  }

  let exemptionApplied = false;
  let exemptionBasis = '';
  let exemptionBlockedReason = '';
  if (smeExemptionEligible && taxYear >= 2026) {
    if (hasRelatedPartyException) {
      exemptionBlockedReason = 'Không áp dụng miễn TNDN do thuộc ngoại lệ có giao dịch liên kết hoặc công ty liên kết theo NĐ 141/2026.';
    } else if (annualizedRevenue <= 1_000_000_000) {
      exemptionApplied = true;
      exemptionBasis = 'Thuộc diện xem xét miễn thuế TNDN (doanh thu quy năm tới 1 tỷ đồng, NĐ 141/2026 Điều 2 và NQ 198/2025/QH15).';
    } else {
      exemptionBlockedReason = `Doanh thu quy năm (${annualizedRevenue.toLocaleString('vi-VN')} đồng) vượt ngưỡng 1 tỷ đồng nên không thuộc diện miễn theo NĐ 141/2026.`;
    }
  }

  return {
    rate,
    effectiveRate: exemptionApplied ? 0 : rate,
    annualizedRevenue,
    activeMonths: months,
    exemptionApplied,
    exemptionBasis,
    exemptionBlockedReason,
    basis,
  };
}

// Điều 7 NĐ 320/2025/NĐ-CP. Phụ lục này chỉ gộp lỗ sản xuất kinh doanh thông thường.
// Ưu tiên năm cũ hơn để không bỏ phí hạn chuyển. Năm thứ năm là lần cuối được dùng.
export function allocateCitLosses(year, losses, income) {
  let availableIncome = Math.max(0, income);
  const lossCarryforwards = [...losses].sort((a, b) => Number(a.year) - Number(b.year)).map(loss => {
    const age = Number(year) - Number(loss.year);
    const balance = loss.lossAmount - loss.usedPrior;
    const expired = age > 5;
    const usedCurrent = expired ? 0 : Math.min(balance, availableIncome);
    availableIncome -= usedCurrent;
    return { ...loss, expired, usedCurrent, remaining: age >= 5 ? 0 : balance - usedCurrent };
  });
  return { lossCarryforwards, lossCarryforwardUsed: Math.max(0, income) - availableIncome };
}

// Cùng phạm vi tài khoản với chỉ tiêu lợi nhuận trước thuế của báo cáo kết quả kinh doanh.
export function citLedgerTotals(ledgerEntries, periodFrom, periodTo) {
  let revenue511 = 0;
  let revenueDeductions521 = 0;
  let financialIncome515 = 0;
  let cogs632 = 0;
  let financialExpenses635 = 0;
  let sellingExpenses641 = 0;
  let adminExpenses642 = 0;
  let directLaborAndOverhead62x = 0;
  let otherIncome711 = 0;
  let otherExpenses811 = 0;
  let depreciationMemo214 = 0;
  let prepaidAmortizationMemo242 = 0;
  let payrollPayableMemo334 = 0;
  let postedEntryCount = 0;
  let hasRevenueAccount = false;
  let hasExpenseAccount = false;

  let glEntryCount = 0;
  const excludedKeys = new Set(ledgerEntries.filter(entry =>
    entry?.sourceModule === 'general_ledger_close' || entry?.sourceModule === 'opening_balance'
  ).map(entry => entry.key).filter(Boolean));
  for (const entry of ledgerEntries) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.status !== 'Đã ghi sổ cái') continue;
    if (entry.sourceModule === 'general_ledger_close' || entry.sourceModule === 'opening_balance'
      || excludedKeys.has(entry.reversesEntryKey)) continue;
    const entryDate = String(entry.entryDate || '').slice(0, 10);
    const date = parseIso(entryDate);
    if (!Number.isFinite(date.getTime()) || formatIso(date) !== entryDate) continue;
    if ((periodFrom && entryDate < periodFrom) || (periodTo && entryDate > periodTo)) continue;
    glEntryCount += 1;

    const lines = Array.isArray(entry.lines) && entry.lines.length
      ? entry.lines
      : [
          { account: entry.debitAccount, debit: entry.debitAccount ? Number(entry.amount || 0) : 0, credit: 0 },
          { account: entry.creditAccount, debit: 0, credit: entry.creditAccount ? Number(entry.amount || 0) : 0 },
        ];

    let entryTouchedPl = false;
    for (const line of lines) {
      const acc = /(?:TK\s*)?(\d{3,6})/i.exec(String(line?.account || ''))?.[1] || '';
      if (!acc || acc.startsWith('911') || acc.startsWith('821')) continue;
      const debit = Number(line?.debit || 0);
      const credit = Number(line?.credit || 0);

      if (acc.startsWith('511')) {
        revenue511 += credit - debit;
        hasRevenueAccount = true;
        entryTouchedPl = true;
      } else if (acc.startsWith('521')) {
        revenueDeductions521 += debit - credit;
        hasRevenueAccount = true;
        entryTouchedPl = true;
      } else if (acc.startsWith('515')) {
        financialIncome515 += credit - debit;
        hasRevenueAccount = true;
        entryTouchedPl = true;
      } else if (acc.startsWith('632')) {
        cogs632 += debit - credit;
        hasExpenseAccount = true;
        entryTouchedPl = true;
      } else if (acc.startsWith('635')) {
        financialExpenses635 += debit - credit;
        hasExpenseAccount = true;
        entryTouchedPl = true;
      } else if (acc.startsWith('641')) {
        sellingExpenses641 += debit - credit;
        hasExpenseAccount = true;
        entryTouchedPl = true;
      } else if (acc.startsWith('642')) {
        adminExpenses642 += debit - credit;
        hasExpenseAccount = true;
        entryTouchedPl = true;
      } else if (acc.startsWith('622') || acc.startsWith('627')) {
        // Chi phí sản xuất chưa chuyển vào giá vốn không phải chi phí trên báo cáo kết quả kinh doanh.
        directLaborAndOverhead62x += debit - credit;
      } else if (acc.startsWith('711')) {
        otherIncome711 += credit - debit;
        hasRevenueAccount = true;
        entryTouchedPl = true;
      } else if (acc.startsWith('811')) {
        otherExpenses811 += debit - credit;
        hasExpenseAccount = true;
        entryTouchedPl = true;
      } else if (acc.startsWith('214')) {
        depreciationMemo214 += credit - debit;
      } else if (acc.startsWith('242')) {
        prepaidAmortizationMemo242 += credit;
      } else if (acc.startsWith('334')) {
        payrollPayableMemo334 += credit;
      }
    }
    if (entryTouchedPl) postedEntryCount += 1;
  }

  const netAccountingRevenue = Math.round(revenue511 - revenueDeductions521);
  const totalAccountingIncome = Math.round(netAccountingRevenue + financialIncome515 + otherIncome711);
  const operatingExpenses = Math.round(sellingExpenses641 + adminExpenses642 + financialExpenses635);
  const totalAccountingExpenses = Math.round(cogs632 + operatingExpenses + otherExpenses811);
  const glPreTaxProfit = totalAccountingIncome - totalAccountingExpenses;

  return {
    glEntryCount, postedEntryCount, hasRevenueAccount, hasExpenseAccount, glPreTaxProfit,
    accountingBreakdown: {
      revenue511: Math.round(revenue511),
      revenueDeductions521: Math.round(revenueDeductions521),
      netAccountingRevenue,
      financialIncome515: Math.round(financialIncome515),
      cogs632: Math.round(cogs632),
      financialExpenses635: Math.round(financialExpenses635),
      sellingExpenses641: Math.round(sellingExpenses641),
      adminExpenses642: Math.round(adminExpenses642),
      directLaborAndOverhead62x: Math.round(directLaborAndOverhead62x),
      operatingExpenses,
      otherIncome711: Math.round(otherIncome711),
      otherExpenses811: Math.round(otherExpenses811),
      totalAccountingIncome,
      totalAccountingExpenses,
      depreciationMemo214: Math.round(depreciationMemo214),
      prepaidAmortizationMemo242: Math.round(prepaidAmortizationMemo242),
      payrollPayableMemo334: Math.round(payrollPayableMemo334),
    },
  };
}

export function ledgerProfit(entries, startDate, endDate) {
  const { accountingBreakdown, glPreTaxProfit } = citLedgerTotals(entries, startDate, endDate);
  return { revenue: accountingBreakdown.totalAccountingIncome, expense: accountingBreakdown.totalAccountingExpenses, profit: glPreTaxProfit };
}

export function vatNonCashThreshold(isoDate) {
  return [...VAT_NON_CASH_THRESHOLDS].reverse().find(item => isoDate >= item.from).amount;
}

const EXCLUDED_VAT_DOC_STATUSES = new Set([
  'đã hủy',
  'hóa đơn nháp',
  'nháp',
  'chờ duyệt',
  'từ chối',
  'đã thay thế',
  'cancelled',
  'canceled',
  'draft',
  'voided_draft',
  'replaced',
  'pending',
  'rejected',
]);

export function parseVatRateCategory(rawRate) {
  if (rawRate === null || rawRate === undefined || rawRate === '') {
    return { key: '0', category: 'taxable', rate: 0, label: '0%', valid: true };
  }
  const str = String(rawRate).trim().toUpperCase();
  if (str === 'KCT' || str === '-2' || str === 'KHONG CHIU THUE' || str === 'KHÔNG CHỊU THUẾ') {
    return { key: 'KCT', category: 'exempt', rate: null, label: 'Không chịu thuế (KCT)', valid: true };
  }
  if (str === 'KKKNT' || str === '-1' || str === 'KHONG KE KHAI' || str === 'KHÔNG KÊ KHAI') {
    return { key: 'KKKNT', category: 'non_declarable', rate: null, label: 'Không kê khai tính nộp (KKKNT)', valid: true };
  }
  const num = Number(str.replace(/%$/, '').trim());
  if (Number.isFinite(num) && num >= 0 && num <= 100) {
    return { key: String(num), category: 'taxable', rate: num, label: `${num}%`, valid: true };
  }
  return { key: `INVALID:${str}`, category: 'invalid', rate: null, label: `Mã thuế không hợp lệ (${str})`, valid: false };
}

// Ước tính thuế GTGT theo phương pháp khấu trừ. Điều 26 Nghị định 181/2025/NĐ-CP
// (VBHN 67/2026/VBHN-NĐ-BTC): từng hóa đơn đạt ngưỡng hoặc nhiều lần mua dưới
// ngưỡng cùng một nhà cung cấp trong ngày có tổng đạt ngưỡng phải kiểm tra chứng từ.
export function vatSummary(documents, startDate, endDate) {
  const inPeriod = documents.filter((doc) => {
    const st = String(doc.status || '').trim().toLowerCase();
    return !EXCLUDED_VAT_DOC_STATUSES.has(st)
      && doc.documentDate >= startDate
      && doc.documentDate <= endDate;
  });
  const output = inPeriod.filter(doc => doc.subtype === 'Đầu ra');
  const input = inPeriod.filter(doc => doc.subtype === 'Đầu vào' || doc.subtype === 'Hóa đơn đầu vào');
  const byRate = new Map();
  const outputSpecialCategories = new Map();
  const invalidVatRateDocs = [];

  for (const doc of output) {
    const parsed = parseVatRateCategory(doc.vatRate);
    const vat = Math.round(Number(doc.vatAmount) || 0);
    const base = Math.round((Number(doc.amount) || 0) - vat);
    if (!parsed.valid) {
      invalidVatRateDocs.push({
        id: doc.id || doc.key || '',
        code: doc.code || '',
        rawVatRate: doc.vatRate,
        amount: Number(doc.amount) || 0,
        vatAmount: vat,
      });
      continue;
    }
    if (parsed.category !== 'taxable') {
      const row = outputSpecialCategories.get(parsed.key) || { code: parsed.key, label: parsed.label, base: 0, vat: 0, count: 0 };
      row.base += base;
      row.vat += vat;
      row.count += 1;
      outputSpecialCategories.set(parsed.key, row);
      continue;
    }
    const row = byRate.get(parsed.rate) || { rate: parsed.rate, base: 0, vat: 0 };
    row.vat += vat;
    row.base += base;
    byRate.set(parsed.rate, row);
  }

  // Xây bảng ánh xạ tên NCC -> mã định danh duy nhất trong cùng ngày để chống lách ngưỡng khi thiếu 1 MST
  const dayNameToTaxIds = new Map();
  for (const doc of input) {
    const date = doc.documentDate;
    const contactId = String(doc.supplierId || doc.partnerContactId || '').trim();
    const taxCode = String(doc.taxCode || '').replace(/[\s-]/g, '');
    const partnerName = String(doc.partnerName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!partnerName) continue;
    const nameDayKey = `${doc.companyId || doc.company_id || ''}|${partnerName}|${date}`;
    const set = dayNameToTaxIds.get(nameDayKey) || new Set();
    if (taxCode) set.add(`tax:${taxCode}`);
    else if (contactId) set.add(`id:${contactId}`);
    dayNameToTaxIds.set(nameDayKey, set);
  }

  const groups = new Map();
  const needsProof = [];
  const deductedVatByDocId = new Map();
  const heldVatByDocId = new Map();
  let deductibleInputVat = 0;

  for (const doc of input) {
    const docId = String(doc.id || doc.key || '').trim();
    const vat = Math.round(Number(doc.vatAmount) || 0);
    const total = Math.round(Number(doc.amount) || 0);
    const hasProof = doc.paymentProof === true;
    const date = doc.documentDate;
    const contactId = String(doc.supplierId || doc.partnerContactId || '').trim();
    const taxCode = String(doc.taxCode || '').replace(/[\s-]/g, '');
    const partnerName = String(doc.partnerName || '').trim().toLowerCase().replace(/\s+/g, ' ');

    if (total >= vatNonCashThreshold(date)) {
      if (hasProof) {
        deductibleInputVat += vat;
        if (docId) deductedVatByDocId.set(docId, (deductedVatByDocId.get(docId) || 0) + vat);
      } else if (vat > 0) {
        needsProof.push({ partnerName: doc.partnerName, date, total, vat, invoices: 1, reason: 'Đạt ngưỡng thanh toán không dùng tiền mặt' });
        if (docId) heldVatByDocId.set(docId, (heldVatByDocId.get(docId) || 0) + vat);
      }
      continue;
    }

    let supplier = taxCode ? `tax:${taxCode}` : contactId ? `id:${contactId}` : '';
    let identityUncertain = false;
    if (!supplier && partnerName) {
      const sameDayKnownIds = dayNameToTaxIds.get(`${doc.companyId || doc.company_id || ''}|${partnerName}|${date}`);
      if (sameDayKnownIds && sameDayKnownIds.size === 1) {
        // Gộp vào đúng nhà cung cấp đã có MST/ID cùng tên trong ngày để không lách ngưỡng 5 triệu
        supplier = [...sameDayKnownIds][0];
        identityUncertain = true;
      } else {
        supplier = `name:${partnerName}`;
        identityUncertain = true;
      }
    }

    if (!supplier) {
      if (hasProof) {
        deductibleInputVat += vat;
        if (docId) deductedVatByDocId.set(docId, (deductedVatByDocId.get(docId) || 0) + vat);
      } else if (vat > 0) {
        needsProof.push({ partnerName: doc.partnerName, date, total, vat, invoices: 1, reason: 'Thiếu thông tin định danh nhà cung cấp' });
        if (docId) heldVatByDocId.set(docId, (heldVatByDocId.get(docId) || 0) + vat);
      }
      continue;
    }
    const key = `${doc.companyId || doc.company_id || ''}|${supplier}|${date}`;
    const group = groups.get(key) || {
      total: 0,
      vatWithoutProof: 0,
      date,
      partnerName: doc.partnerName,
      invoices: 0,
      identityUncertain: false,
      unprovenDocs: [],
    };
    group.total += total;
    group.invoices += 1;
    if (identityUncertain) group.identityUncertain = true;
    if (hasProof) {
      deductibleInputVat += vat;
      if (docId) deductedVatByDocId.set(docId, (deductedVatByDocId.get(docId) || 0) + vat);
    } else {
      group.vatWithoutProof += vat;
      if (docId && vat > 0) group.unprovenDocs.push({ docId, vat });
    }
    groups.set(key, group);
  }

  for (const group of groups.values()) {
    const { date, partnerName, total, vatWithoutProof, invoices, identityUncertain, unprovenDocs } = group;
    if (vatWithoutProof <= 0) continue;
    if (total >= vatNonCashThreshold(date)) {
      needsProof.push({
        partnerName,
        date,
        total,
        vat: vatWithoutProof,
        invoices,
        identityUncertain,
        reason: identityUncertain
          ? 'Nhiều hóa đơn cùng ngày đạt ngưỡng (thiếu MST ở ít nhất 1 hóa đơn, cần xác minh nhà cung cấp)'
          : 'Nhiều hóa đơn cùng nhà cung cấp trong ngày đạt ngưỡng không tiền mặt',
      });
      for (const item of unprovenDocs) {
        heldVatByDocId.set(item.docId, (heldVatByDocId.get(item.docId) || 0) + item.vat);
      }
    } else {
      deductibleInputVat += vatWithoutProof;
      for (const item of unprovenDocs) {
        deductedVatByDocId.set(item.docId, (deductedVatByDocId.get(item.docId) || 0) + item.vat);
      }
    }
  }

  let inputVatNeedingProof = needsProof.reduce((sum, item) => sum + item.vat, 0);
  const adjustmentDetails = [];

  // Hàng trả lại, giảm giá có hóa đơn điều chỉnh: đối chiếu phần thuế thực tế đã khấu trừ của hóa đơn gốc (nếu cùng kỳ) để không làm âm thuế đầu vào từ khoản vốn chưa được khấu trừ.
  for (const doc of inPeriod.filter(item => item.adjustment?.onTaxInvoice)) {
    const vat = Math.round(Number(doc.vatAmount) || 0);
    const origId = String(doc.adjustsDocumentId || '').trim();
    const adjReason = String(doc.adjustment?.reason || doc.terms?.reason || '').trim();
    const origPeriod = String(doc.adjustment?.originalDate || '').slice(0, 7);
    const adjPeriod = String(doc.documentDate || '').slice(0, 7);
    if (doc.adjustment.side === 'sale') {
      const parsed = parseVatRateCategory(doc.vatRate);
      if (parsed.valid && parsed.category === 'taxable') {
        const row = byRate.get(parsed.rate) || { rate: parsed.rate, base: 0, vat: 0 };
        row.vat -= vat;
        row.base -= Math.round((Number(doc.amount) || 0) - vat);
        byRate.set(parsed.rate, row);
      }
      adjustmentDetails.push({
        side: 'sale',
        code: doc.code || '',
        vatAmount: vat,
        originalPeriod: origPeriod || null,
        adjustmentPeriod: adjPeriod,
        reason: adjReason,
      });
    } else {
      const origHeld = origId ? (heldVatByDocId.get(origId) || 0) : 0;
      const origDeducted = origId ? (deductedVatByDocId.get(origId) || 0) : 0;
      let reducedFromHeld = 0;
      let reducedFromDeductible = 0;
      if (origId && (origHeld > 0 || origDeducted > 0)) {
        // Nếu hóa đơn gốc trong kỳ bị tạm loại chưa khấu trừ, giảm vào phần tạm loại trước
        reducedFromHeld = Math.min(vat, origHeld);
        inputVatNeedingProof = Math.max(0, inputVatNeedingProof - reducedFromHeld);
        const remaining = vat - reducedFromHeld;
        reducedFromDeductible = Math.min(remaining, origDeducted);
        deductibleInputVat = Math.max(0, deductibleInputVat - reducedFromDeductible);
      } else if (deductibleInputVat >= vat) {
        reducedFromDeductible = vat;
        deductibleInputVat -= vat;
      } else {
        // Không trừ quá số đầu vào đã khấu trừ khi không đối chiếu được hóa đơn gốc đã khấu trừ kỳ trước
        reducedFromDeductible = Math.min(vat, Math.max(0, deductibleInputVat));
        deductibleInputVat = Math.max(0, deductibleInputVat - reducedFromDeductible);
      }
      adjustmentDetails.push({
        side: 'purchase',
        code: doc.code || '',
        adjustsDocumentId: origId || null,
        vatAmount: vat,
        reducedFromDeductible,
        reducedFromHeld,
        originalPeriod: origPeriod || null,
        adjustmentPeriod: adjPeriod,
        reason: adjReason,
      });
    }
  }

  const outputVat = [...byRate.values()].reduce((sum, row) => sum + row.vat, 0);
  const net = outputVat - deductibleInputVat;
  return {
    outputByRate: [...byRate.values()].sort((a, b) => a.rate - b.rate),
    outputSpecialCategories: [...outputSpecialCategories.values()],
    invalidVatRateDocs,
    adjustmentDetails,
    outputVat,
    deductibleInputVat,
    inputVatNeedingProof,
    needsProof,
    amountPayable: Math.max(0, net),
    carriedForward: Math.max(0, -net),
  };
}

// Tiền chậm nộp 0,03% mỗi ngày trên số thuế chậm nộp (Luật Quản lý thuế 108/2025/QH15 Điều 16 khoản 2).
export function lateInterest(amount, daysLate) {
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isInteger(daysLate) || daysLate < 0) throw new Error('Số tiền hoặc số ngày chậm nộp không hợp lệ.');
  return Math.round(amount * 0.0003 * daysLate);
}


// Điều 3, 4 NĐ 398/2026. Chỉ dùng dự kiến đã rà soát cho tạm tính.
export function annualCitReduction(taxYear, profile, revenue, remainingTax, provisional = false) {
  const reviewed = profile?.reviewedCitRevenue?.[taxYear];
  if (![2026, 2027].includes(Number(taxYear)) || !Number.isSafeInteger(reviewed)
    || reviewed < 0 || reviewed > 10_000_000_000 || !Number.isFinite(revenue)
    || revenue < 0 || (provisional ? revenue > reviewed : revenue !== reviewed)) return 0;
  return Math.round(Math.max(0, remainingTax) * 0.30);
}
