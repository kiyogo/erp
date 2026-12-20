import { loanPrincipalRoot } from '../shared/loan-rules.mjs';
import { todayInVietnam } from './contactRules.mjs';

// Phase 11 pure domain engine:
// 1. Loan maturities, forecasts and GL 3411 reconciliation, excluding lease liabilities.
// 2. GRNI price variance & Landed Cost allocation (value / quantity / manual) split across TK 156 (stock) and TK 632 (COGS) in exact BigInt.
// 3. Customer Credit Limit evaluation.
// 4. Multi-option Quote (Phương án) BigInt pricing.
// 5. Excel Migration Bundle dry-run validator.

function addMonthsIso(isoDate, months) {
  const [y, m, d] = String(isoDate || '2026-01-01').slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1 + months, d || 1));
  return dt.toISOString().slice(0, 10);
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = String(isoDate || '2026-01-01').slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

export function allocateBigInt(total, weights) {
  if (!Array.isArray(weights) || weights.length === 0) return [];
  const totalBn = typeof total === 'bigint' ? total : BigInt(Math.round(Number(total || 0)));
  const pos = weights.map((w) => (BigInt(w) > 0n ? BigInt(w) : 0n));
  const sumW = pos.reduce((a, b) => a + b, 0n);
  if (sumW === 0n) return weights.map(() => 0n);
  const sign = totalBn < 0n ? -1n : 1n;
  const absTotal = totalBn < 0n ? -totalBn : totalBn;
  const base = [];
  const rems = [];
  let allocated = 0n;
  for (let i = 0; i < pos.length; i += 1) {
    const num = absTotal * pos[i];
    const q = num / sumW;
    base.push(q);
    rems.push({ i, r: num % sumW });
    allocated += q;
  }
  let left = absTotal - allocated;
  rems.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i));
  for (let k = 0; k < rems.length && left > 0n; k += 1) {
    if (pos[rems[k].i] > 0n) {
      base[rems[k].i] += 1n;
      left -= 1n;
    }
  }
  return base.map((v) => v * sign);
}

export function computeLoanMaturitySplit(loans = [], events = [], glEntries = [], asOfDate = todayInVietnam()) {
  const cutoff12m = addMonthsIso(asOfDate, 12);
  const cutoff30d = addDaysIso(asOfDate, 30);
  const cutoff6m = addMonthsIso(asOfDate, 6);

  const evByLoan = new Map();
  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || ev.status === 'Đã hủy' || ev.eventDate > asOfDate) continue;
    const lk = String(ev.loanKey || '');
    if (!lk) continue;
    if (!evByLoan.has(lk)) evByLoan.set(lk, []);
    evByLoan.get(lk).push(ev);
  }

  let totalBorrowShortTerm = 0n;
  let totalBorrowLongTerm = 0n;
  let totalLendOutstanding = 0n;
  let forecast30dPrincipal = 0n;
  let forecast30dInterest = 0n;
  let forecast6mPrincipal = 0n;
  let forecast6mInterest = 0n;

  const items = [];
  for (const loan of Array.isArray(loans) ? loans : []) {
    if (!loan || loan.status === 'Đã hủy' || loan.disbursedDate > asOfDate) continue;
    const direction = loan.direction === 'lend' || loan.loanType === 'Khế ước cho vay' ? 'lend' : 'borrow';
    const loanEvs = evByLoan.get(String(loan.key || '')) || [];
    let drawn = 0n;
    let repaid = 0n;
    let interestPaid = 0n;
    for (const ev of loanEvs) {
      const evType = String(ev.eventType || ev.type || '');
      if (evType === 'disbursement') drawn += BigInt(Math.round(Number(ev.principalAmount || ev.amount || 0)));
      else if (evType === 'repayment') {
        repaid += BigInt(Math.round(Number(ev.principalAmount || 0)));
        interestPaid += BigInt(Math.round(Number(ev.interestAmount || 0)));
      }
    }
    // If no disbursement event recorded yet, remaining principal = 0 (or contracted amount if explicitly marked disbursed)
    const remaining = drawn > repaid ? drawn - repaid : 0n;
    const dueDate = String(loan.dueDate || '').slice(0, 10);

    // Split short-term (<=12m) vs long-term (>12m)
    let shortTerm = 0n;
    let longTerm = 0n;
    const schedules = Array.isArray(loan.loanSchedules) ? loan.loanSchedules : [];
    if (remaining > 0n) {
      if (schedules.length > 0) {
        // Consume repaid principal chronologically across schedules
        let leftRepaid = repaid;
        for (const s of schedules) {
          const sDate = String(s.dueDate || '').slice(0, 10);
          const sPrin = BigInt(Math.round(Number(s.principalAmount || 0)));
          const sInt = BigInt(Math.round(Number(s.interestAmount || 0)));
          let unPaidPrin = sPrin;
          if (leftRepaid > 0n) {
            const cover = leftRepaid >= unPaidPrin ? unPaidPrin : leftRepaid;
            unPaidPrin -= cover;
            leftRepaid -= cover;
          }
          if (unPaidPrin > 0n) {
            if (!sDate || sDate <= cutoff12m) shortTerm += unPaidPrin;
            else longTerm += unPaidPrin;
          }
          if (direction === 'borrow' && sDate && sDate >= asOfDate) {
            if (sDate <= cutoff30d) {
              forecast30dPrincipal += unPaidPrin;
              forecast30dInterest += sInt;
            }
            if (sDate <= cutoff6m) {
              forecast6mPrincipal += unPaidPrin;
              forecast6mInterest += sInt;
            }
          }
        }
        // Any remaining not covered by schedules defaults by dueDate
        const scheduledTotal = shortTerm + longTerm;
        if (remaining > scheduledTotal) {
          const diff = remaining - scheduledTotal;
          if (!dueDate || dueDate <= cutoff12m) shortTerm += diff;
          else longTerm += diff;
        }
      } else {
        if (!dueDate || dueDate <= cutoff12m) shortTerm = remaining;
        else longTerm = remaining;
        if (direction === 'borrow' && dueDate && dueDate >= asOfDate) {
          if (dueDate <= cutoff30d) forecast30dPrincipal += remaining;
          if (dueDate <= cutoff6m) forecast6mPrincipal += remaining;
        }
      }
    }

    if (direction === 'borrow') {
      totalBorrowShortTerm += shortTerm;
      totalBorrowLongTerm += longTerm;
    } else {
      totalLendOutstanding += remaining;
    }

    items.push({
      key: loan.key,
      contractCode: loan.contractCode || loan.key,
      direction,
      counterpartyName: loan.counterpartyName || loan.bankName || '',
      dueDate,
      principalContracted: Math.round(Number(loan.principalAmount || 0)),
      principalDrawn: Number(drawn),
      principalRepaid: Number(repaid),
      outstandingPrincipal: Number(remaining),
      shortTermPrincipal: Number(shortTerm),
      longTermPrincipal: Number(longTerm),
      interestPaid: Number(interestPaid),
      suggestedAccount: loanPrincipalRoot(loan.accountingRegime, direction) || loan.principalAccount || '',
    });
  }

  // TK 3412 is reconciled separately with finance leases.
  let gl341NetCredit = 0n;
  for (const e of Array.isArray(glEntries) ? glEntries : []) {
    if (!e || e.entryDate > asOfDate || (e.status && e.status !== 'Đã ghi sổ cái')) continue;
    const lines = Array.isArray(e.lines) && e.lines.length
      ? e.lines
      : [
          ...(e.debitAccount ? [{ account: e.debitAccount, debit: Number(e.amount || 0), credit: 0 }] : []),
          ...(e.creditAccount ? [{ account: e.creditAccount, debit: 0, credit: Number(e.amount || 0) }] : []),
        ];
    for (const l of lines) {
      const acc = String(l.account || '').replace(/^TK\s*/i, '').trim();
      if (acc.startsWith('3411')) {
        gl341NetCredit += BigInt(Math.round(Number(l.credit || 0))) - BigInt(Math.round(Number(l.debit || 0)));
      }
    }
  }

  const totalBorrowOutstanding = totalBorrowShortTerm + totalBorrowLongTerm;
  const variance = totalBorrowOutstanding - gl341NetCredit;

  return {
    asOfDate,
    cutoff12m,
    summary: {
      totalBorrowShortTermVnd: Number(totalBorrowShortTerm),
      totalBorrowLongTermVnd: Number(totalBorrowLongTerm),
      totalBorrowOutstandingVnd: Number(totalBorrowOutstanding),
      totalLendOutstandingVnd: Number(totalLendOutstanding),
      gl341BalanceVnd: Number(gl341NetCredit),
      glVarianceVnd: Number(variance),
      reconciled: variance === 0n,
      forecast30d: {
        principalVnd: Number(forecast30dPrincipal),
        interestVnd: Number(forecast30dInterest),
        totalVnd: Number(forecast30dPrincipal + forecast30dInterest),
      },
      forecast6m: {
        principalVnd: Number(forecast6mPrincipal),
        interestVnd: Number(forecast6mInterest),
        totalVnd: Number(forecast6mPrincipal + forecast6mInterest),
      },
    },
    items,
  };
}

export function evaluateLoanVoucher341Guard(voucher = {}, loans = [], events = []) {
  const debit = String(voucher.debitAccount || '').replace(/^TK\s*/i, '').trim();
  const credit = String(voucher.creditAccount || '').replace(/^TK\s*/i, '').trim();
  const touches341 = debit.startsWith('3411') || credit.startsWith('3411');
  if (!touches341) return { touches341: false, warnings: [], blocked: false };

  const warnings = [];
  const loanKey = String(voucher.loanKey || voucher.contractKey || '').trim();
  if (!loanKey) {
    warnings.push('Chứng từ hạch toán tài khoản vay 3411 nhưng chưa gắn số khế ước vay cụ thể.');
    return { touches341: true, warnings, blocked: false };
  }

  const loan = (Array.isArray(loans) ? loans : []).find((l) => l.key === loanKey || l.contractCode === loanKey);
  if (!loan) {
    warnings.push(`Không tìm thấy khế ước vay ${loanKey} trong phân hệ Khoản vay.`);
    return { touches341: true, warnings, blocked: true };
  }

  const amount = BigInt(Math.round(Number(voucher.amount || 0)));
  if (debit.startsWith('3411')) {
    // Repaying loan principal: check remaining drawn balance
    let drawn = 0n;
    let repaid = 0n;
    for (const ev of Array.isArray(events) ? events : []) {
      if (ev.loanKey !== loan.key || ev.status === 'Đã hủy') continue;
      if (ev.eventType === 'disbursement') drawn += BigInt(Math.round(Number(ev.principalAmount || 0)));
      if (ev.eventType === 'repayment') repaid += BigInt(Math.round(Number(ev.principalAmount || 0)));
    }
    const remaining = drawn > repaid ? drawn - repaid : 0n;
    if (amount > remaining) {
      warnings.push(`Số tiền trả gốc (${Number(amount).toLocaleString('vi-VN')} đ) vượt dư nợ gốc hiện tại (${Number(remaining).toLocaleString('vi-VN')} đ) của khế ước ${loan.contractCode}.`);
      return { touches341: true, warnings, blocked: true };
    }
  }
  return { touches341: true, warnings, blocked: false };
}

export function allocateGrniAndLandedCostBigInt({ totalExtraCost = 0, method = 'value', items = [] }) {
  const cleanItems = Array.isArray(items) ? items : [];
  const totalCostBig = BigInt(Math.round(Number(totalExtraCost || 0)));
  if (cleanItems.length === 0) {
    return { method, totalExtraCost: Number(totalCostBig), inventory156Total: 0, cogs632Total: 0, lines: [] };
  }

  let allocatedCosts;
  if (method === 'manual') {
    allocatedCosts = cleanItems.map((it) => BigInt(Math.round(Number(it.manualCost || 0))));
  } else if (method === 'quantity') {
    const weights = cleanItems.map((it) => BigInt(Math.max(0, Math.round(Number(it.quantity || 0) * 1000))));
    const sumW = weights.reduce((a, b) => a + b, 0n);
    if (totalCostBig !== 0n && sumW === 0n) {
      throw new RangeError('Cơ sở phân bổ (số lượng) bằng 0, không thể phân bổ chi phí mua hàng.');
    }
    allocatedCosts = allocateBigInt(totalCostBig, weights);
  } else {
    const weights = cleanItems.map((it) => {
      const qtyMilli = BigInt(Math.max(0, Math.round(Number(it.quantity || 0) * 1000)));
      const unitVal = BigInt(Math.max(0, Math.round(Number(it.unitValue || it.amount || 0))));
      return it.lineValue !== undefined ? BigInt(Math.max(0, Math.round(Number(it.lineValue || 0)))) : (qtyMilli * unitVal) / 1000n;
    });
    const sumW = weights.reduce((a, b) => a + b, 0n);
    if (totalCostBig !== 0n && sumW === 0n) {
      throw new RangeError('Cơ sở phân bổ (giá trị) bằng 0, không thể phân bổ chi phí mua hàng.');
    }
    allocatedCosts = allocateBigInt(totalCostBig, weights);
  }

  let inv156Sum = 0n;
  let cogs632Sum = 0n;
  const lines = cleanItems.map((it, idx) => {
    const alloc = allocatedCosts[idx] || 0n;
    const qtyMilli = BigInt(Math.max(0, Math.round(Number(it.quantity || 0) * 1000)));
    const soldMilliRaw = BigInt(Math.max(0, Math.round(Number(it.soldQuantity || 0) * 1000)));
    const soldMilli = soldMilliRaw > qtyMilli ? qtyMilli : soldMilliRaw;
    const remainMilli = qtyMilli > soldMilli ? qtyMilli - soldMilli : 0n;

    let to156 = alloc;
    let to632 = 0n;
    if (qtyMilli > 0n && soldMilli > 0n) {
      const split = allocateBigInt(alloc, [remainMilli, soldMilli]);
      to156 = split[0];
      to632 = split[1];
    }
    inv156Sum += to156;
    cogs632Sum += to632;

    return {
      sku: String(it.sku || ''),
      name: String(it.name || `Dòng ${idx + 1}`),
      quantity: Number(it.quantity || 0),
      soldQuantity: Number(soldMilli) / 1000,
      remainingQuantity: Number(remainMilli) / 1000,
      allocatedCost: Number(alloc),
      toInventory156: Number(to156),
      toCogs632: Number(to632),
    };
  });

  return {
    method,
    totalExtraCost: Number(inv156Sum + cogs632Sum),
    inventory156Total: Number(inv156Sum),
    cogs632Total: Number(cogs632Sum),
    lines,
  };
}

export function evaluateCustomerCreditLimit({
  customerKey = '',
  customerName = '',
  creditLimitVnd = 0,
  currentReceivableVnd = 0,
  pendingOrderAmountVnd = 0,
}) {
  const limit = Math.max(0, Math.round(Number(creditLimitVnd || 0)));
  const current = Math.max(0, Math.round(Number(currentReceivableVnd || 0)));
  const pending = Math.max(0, Math.round(Number(pendingOrderAmountVnd || 0)));
  const projected = current + pending;
  if (limit <= 0) {
    return {
      customerKey,
      customerName,
      creditLimitVnd: 0,
      currentReceivableVnd: current,
      pendingOrderAmountVnd: pending,
      projectedReceivableVnd: projected,
      utilizationPct: 0,
      exceededByVnd: 0,
      status: 'unlimited',
    };
  }
  const utilizationPct = Math.round((projected / limit) * 1000) / 10;
  const exceededByVnd = projected > limit ? projected - limit : 0;
  const status = exceededByVnd > 0 ? 'exceeded' : utilizationPct >= 80 ? 'warning' : 'ok';
  return {
    customerKey,
    customerName,
    creditLimitVnd: limit,
    currentReceivableVnd: current,
    pendingOrderAmountVnd: pending,
    projectedReceivableVnd: projected,
    utilizationPct,
    exceededByVnd,
    status,
  };
}

export function computeMultiOptionQuoteSummary(options = []) {
  return (Array.isArray(options) ? options : []).map((opt, idx) => {
    const lines = Array.isArray(opt.lines) ? opt.lines : [];
    let subTotal = 0n;
    for (const l of lines) {
      const qtyMilli = BigInt(Math.max(0, Math.round(Number(l.quantity || 0) * 1000)));
      const price = BigInt(Math.max(0, Math.round(Number(l.unitPrice || 0))));
      const disc = BigInt(Math.max(0, Math.round(Number(l.discount || 0))));
      const gross = (qtyMilli * price + 500n) / 1000n;
      subTotal += gross > disc ? gross - disc : 0n;
    }
    const discPct = Math.min(100, Math.max(0, Number(opt.optionDiscountPct || 0)));
    const optionDiscount = (subTotal * BigInt(Math.round(discPct * 100)) + 5000n) / 10000n;
    const netBeforeVat = subTotal - optionDiscount;
    const vatRate = Math.min(100, Math.max(0, Number(opt.vatRate ?? 10)));
    const vatAmount = (netBeforeVat * BigInt(Math.round(vatRate * 100)) + 5000n) / 10000n;
    const grandTotal = netBeforeVat + vatAmount;
    return {
      optionId: String(opt.optionId || `OPT-${idx + 1}`),
      title: String(opt.title || `Phương án ${idx + 1}`),
      lineCount: lines.length,
      subTotalVnd: Number(subTotal),
      optionDiscountPct: discPct,
      optionDiscountVnd: Number(optionDiscount),
      netBeforeVatVnd: Number(netBeforeVat),
      vatRate,
      vatAmountVnd: Number(vatAmount),
      grandTotalVnd: Number(grandTotal),
    };
  });
}

export function validateMigrationBundle(bundle = {}) {
  const catalogs = Array.isArray(bundle.catalogs) ? bundle.catalogs : [];
  const openingBalances = Array.isArray(bundle.openingBalances) ? bundle.openingBalances : [];
  const fixedAssets = Array.isArray(bundle.fixedAssets) ? bundle.fixedAssets : [];
  const prepaidExpenses = Array.isArray(bundle.prepaidExpenses) ? bundle.prepaidExpenses : [];

  const errors = [];
  const warnings = [];

  let openDr = 0n;
  let openCr = 0n;
  openingBalances.forEach((row, idx) => {
    const acc = String(row.account || '').trim();
    if (!acc) errors.push(`Số dư đầu kỳ dòng ${idx + 1}: thiếu mã tài khoản.`);
    const dr = BigInt(Math.max(0, Math.round(Number(row.debit || 0))));
    const cr = BigInt(Math.max(0, Math.round(Number(row.credit || 0))));
    if (dr > 0n && cr > 0n) errors.push(`Số dư đầu kỳ dòng ${idx + 1} (TK ${acc}): không thể vừa có Dư Nợ vừa có Dư Có.`);
    openDr += dr;
    openCr += cr;
  });
  if (openingBalances.length > 0 && openDr !== openCr) {
    errors.push(`Bảng số dư đầu kỳ chưa cân bằng: Tổng Nợ ${Number(openDr).toLocaleString('vi-VN')} đ khác Tổng Có ${Number(openCr).toLocaleString('vi-VN')} đ.`);
  }

  catalogs.forEach((row, idx) => {
    if (!String(row.name || '').trim()) errors.push(`Danh mục dòng ${idx + 1}: thiếu tên đối tượng hoặc mặt hàng.`);
  });
  fixedAssets.forEach((row, idx) => {
    if (!String(row.name || '').trim()) errors.push(`TSCĐ dòng ${idx + 1}: thiếu tên tài sản.`);
    if (Number(row.originalCost || 0) <= 0) errors.push(`TSCĐ dòng ${idx + 1}: nguyên giá phải lớn hơn 0.`);
  });
  prepaidExpenses.forEach((row, idx) => {
    if (!String(row.name || '').trim()) errors.push(`Chi phí trả trước dòng ${idx + 1}: thiếu tên khoản mục.`);
    if (Number(row.totalAmount || 0) <= 0) errors.push(`Chi phí trả trước dòng ${idx + 1}: giá trị phân bổ phải lớn hơn 0.`);
  });

  const totalRecords = catalogs.length + (openingBalances.length > 0 ? 1 : 0) + fixedAssets.length + prepaidExpenses.length;
  if (totalRecords === 0) warnings.push('Gói chuyển đổi hiện chưa có bản ghi nào ở các trang tính.');

  return {
    valid: errors.length === 0 && totalRecords > 0,
    totalRecords,
    counts: {
      catalogs: catalogs.length,
      openingBalanceLines: openingBalances.length,
      fixedAssets: fixedAssets.length,
      prepaidExpenses: prepaidExpenses.length,
    },
    openingTotals: {
      debitVnd: Number(openDr),
      creditVnd: Number(openCr),
      balanced: openDr === openCr,
    },
    errors,
    warnings,
  };
}
