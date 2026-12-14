// Pure accounting calculation & validation engine for Trade, Debt, Treasury, Equity, Third-Party Stock, Deposits & CIP 241.
// Covers Prompt-KIYOVN-ERP.md accounting operations: #10-12, #43, #69, #98-104, #105-106, #111, #124-126.

const toIntVnd = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
};

const toBigIntVnd = (value) => BigInt(toIntVnd(value));

const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '').trim());

const daysBetweenIso = (fromDate, toDate) => {
  if (!isIsoDate(fromDate) || !isIsoDate(toDate)) return 0;
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86400000));
};

/**
 * #10: Hàng mua đang đi đường (TK 151) - kiểm tra nhận hàng một phần hoặc toàn bộ vào kho (Nợ 156 / Có 151).
 */
export function computeGoodsInTransitReceipt({ record, receiveQty, receiveDate, warehouse = 'Kho chính' }) {
  const totalQty = Number(record?.quantity || 0);
  const alreadyReceived = Number(record?.receivedQty || 0);
  const remainingQty = Math.max(0, totalQty - alreadyReceived);
  const qty = Number(receiveQty || 0);

  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: 'Số lượng nhập kho phải lớn hơn 0.' };
  }
  if (qty > remainingQty + 1e-9) {
    return { ok: false, error: `Số lượng nhập (${qty}) vượt quá số lượng đang đi đường còn lại (${remainingQty}).` };
  }
  if (!isIsoDate(receiveDate)) {
    return { ok: false, error: 'Ngày nhập kho không hợp lệ (YYYY-MM-DD).' };
  }

  const totalAmountBig = toBigIntVnd(record?.amountVnd || 0);
  const alreadyAmountBig = toBigIntVnd(record?.receivedAmountVnd || 0);
  const remainingAmountBig = totalAmountBig > alreadyAmountBig ? totalAmountBig - alreadyAmountBig : 0n;

  const isFinal = Math.abs(qty - remainingQty) < 1e-9;
  const receiptAmountBig = isFinal
    ? remainingAmountBig
    : (totalAmountBig * BigInt(Math.round(qty * 10000))) / BigInt(Math.max(1, Math.round(totalQty * 10000)));

  const receiptAmountVnd = Number(receiptAmountBig);
  const nextReceivedQty = Number((alreadyReceived + qty).toFixed(4));
  const nextReceivedAmountVnd = Number(alreadyAmountBig + receiptAmountBig);
  const nextRemainingQty = Math.max(0, Number((totalQty - nextReceivedQty).toFixed(4)));
  const nextRemainingAmountVnd = Math.max(0, Number(totalAmountBig) - nextReceivedAmountVnd);
  const nextStatus = nextRemainingQty <= 1e-9 ? 'Đã nhập kho đủ' : 'Nhập kho một phần';

  const targetAccount = String(record?.inventoryAccount || '1561').trim() || '1561';
  const transitAccount = String(record?.transitAccount || '151').trim() || '151';

  return {
    ok: true,
    receipt: {
      receiveDate,
      warehouse: String(warehouse || 'Kho chính').trim(),
      quantity: qty,
      amountVnd: receiptAmountVnd,
    },
    nextReceivedQty,
    nextReceivedAmountVnd,
    nextRemainingQty,
    nextRemainingAmountVnd,
    nextStatus,
    glLines: [
      { account: targetAccount, debit: receiptAmountVnd, credit: 0, note: `Nhập kho hàng đi đường ${record?.code || ''}` },
      { account: transitAccount, debit: 0, credit: receiptAmountVnd, note: `Kết chuyển hàng đang đi đường ${record?.code || ''}` },
    ],
  };
}

/**
 * #12: Phân bổ giảm giá hàng mua (TK 331 -> 156 tồn kho, 632 đã bán, 154/621/642 đã xuất dùng, 1331 thuế GTGT).
 * Bảo toàn tổng tiền giảm giá bằng BigInt (không lệch 1 đồng).
 */
export function splitPurchaseDiscountBigInt({ netDiscountVnd, vatDiscountVnd = 0, lines = [] }) {
  const netBig = toBigIntVnd(netDiscountVnd);
  const vatBig = toBigIntVnd(vatDiscountVnd);
  if (netBig <= 0n) {
    return { ok: false, error: 'Số tiền giảm giá trước thuế phải lớn hơn 0.' };
  }
  if (vatBig < 0n) {
    return { ok: false, error: 'Tiền thuế GTGT điều chỉnh giảm không được âm.' };
  }

  let totalInStock = 0;
  let totalSold = 0;
  let totalUsed = 0;
  const usedByAccount = new Map();

  for (const row of Array.isArray(lines) ? lines : []) {
    const inStock = Math.max(0, Number(row.inStockQty || 0));
    const sold = Math.max(0, Number(row.soldQty || 0));
    const used = Math.max(0, Number(row.usedQty || 0));
    const usedAcc = String(row.usedAccount || '154').trim() || '154';
    totalInStock += inStock;
    totalSold += sold;
    totalUsed += used;
    if (used > 0) {
      usedByAccount.set(usedAcc, (usedByAccount.get(usedAcc) || 0) + used);
    }
  }

  const grandQty = totalInStock + totalSold + totalUsed;
  if (grandQty <= 0) {
    // Mặc định toàn bộ hàng vẫn đang tồn kho 1561
    totalInStock = 1;
  }

  const buckets = [];
  if (totalInStock > 0) buckets.push({ account: '1561', label: 'Giảm giá trị hàng còn tồn kho', weight: totalInStock });
  if (totalSold > 0) buckets.push({ account: '632', label: 'Giảm giá vốn hàng đã bán', weight: totalSold });
  for (const [acc, qty] of usedByAccount.entries()) {
    buckets.push({ account: acc, label: `Giảm chi phí hàng đã xuất dùng (${acc})`, weight: qty });
  }

  const totalWeight = buckets.reduce((s, b) => s + b.weight, 0);
  const SCALE = 10000;
  const totalWeightBig = BigInt(Math.max(1, Math.round(totalWeight * SCALE)));
  let allocatedBig = 0n;
  const allocations = buckets.map((b, idx) => {
    const isLast = idx === buckets.length - 1;
    const amt = isLast
      ? netBig - allocatedBig
      : (netBig * BigInt(Math.round(b.weight * SCALE))) / totalWeightBig;
    allocatedBig += amt;
    return {
      account: b.account,
      label: b.label,
      weight: b.weight,
      ratioPct: Number(((b.weight / totalWeight) * 100).toFixed(2)),
      amountVnd: Number(amt),
    };
  });

  const grossBig = netBig + vatBig;
  const glLines = [
    { account: '331', debit: Number(grossBig), credit: 0, note: 'Giảm công nợ phải trả nhà cung cấp do giảm giá hàng mua' },
    ...allocations
      .filter((a) => a.amountVnd > 0)
      .map((a) => ({ account: a.account, debit: 0, credit: a.amountVnd, note: a.label })),
  ];
  if (vatBig > 0n) {
    glLines.push({ account: '1331', debit: 0, credit: Number(vatBig), note: 'Điều chỉnh giảm thuế GTGT đầu vào tương ứng' });
  }

  return {
    ok: true,
    netDiscountVnd: Number(netBig),
    vatDiscountVnd: Number(vatBig),
    grossDiscountVnd: Number(grossBig),
    allocations,
    glLines,
  };
}

/**
 * #43: Dự phòng phải thu khó đòi (TK 2293) theo Thông tư 48/2019/TT-BTC Điều 6.
 * Tách riêng dự phòng kế toán và dự phòng được trừ khi tính thuế TNDN.
 */
export function computeBadDebtProvision2293({
  grossReceivableVnd,
  collateralValueVnd = 0,
  overdueDays = 0,
  existingAllowanceVnd = 0,
  isBankruptOrDissolved = false,
  evidence = {},
  customAccountingRatePct = null,
}) {
  const gross = Math.max(0, toIntVnd(grossReceivableVnd));
  const collateral = Math.max(0, Math.min(gross, toIntVnd(collateralValueVnd)));
  const netExposure = Math.max(0, gross - collateral);
  const days = Math.max(0, Math.round(Number(overdueDays || 0)));
  const existing = Math.max(0, toIntVnd(existingAllowanceVnd));

  let statutoryRatePct = 0;
  let tierLabel = 'Chưa quá 6 tháng (0%)';
  if (isBankruptOrDissolved || days >= 1095) {
    statutoryRatePct = 100;
    tierLabel = isBankruptOrDissolved ? 'Đối tượng phá sản / giải thể (100%)' : 'Quá hạn từ 3 năm trở lên (100%)';
  } else if (days >= 730) {
    statutoryRatePct = 70;
    tierLabel = 'Quá hạn từ 2 năm đến dưới 3 năm (70%)';
  } else if (days >= 365) {
    statutoryRatePct = 50;
    tierLabel = 'Quá hạn từ 1 năm đến dưới 2 năm (50%)';
  } else if (days >= 180) {
    statutoryRatePct = 30;
    tierLabel = 'Quá hạn từ 6 tháng đến dưới 1 năm (30%)';
  }

  const accountingRatePct = customAccountingRatePct !== null && customAccountingRatePct !== undefined && customAccountingRatePct !== ''
    ? Math.max(0, Math.min(100, Number(customAccountingRatePct)))
    : statutoryRatePct;

  const requiredAccountingVnd = Math.round((netExposure * accountingRatePct) / 100);
  const statutoryCapVnd = Math.round((netExposure * statutoryRatePct) / 100);

  const hasContract = Boolean(evidence.hasContract);
  const hasDebtConfirmation = Boolean(evidence.hasDebtConfirmation);
  const hasDemandNotice = Boolean(evidence.hasDemandNotice);
  const missingTaxEvidence = [];
  if (!hasContract) missingTaxEvidence.push('Thiếu hợp đồng kinh tế hoặc hóa đơn chứng minh khoản nợ');
  if (!hasDebtConfirmation) missingTaxEvidence.push('Thiếu biên bản đối chiếu công nợ định kỳ');
  if (!hasDemandNotice && !isBankruptOrDissolved) missingTaxEvidence.push('Thiếu văn bản đôn đốc đòi nợ');

  const taxEligible = missingTaxEvidence.length === 0 && (statutoryRatePct > 0);
  const taxDeductibleVnd = taxEligible ? Math.min(requiredAccountingVnd, statutoryCapVnd) : 0;
  const taxNonDeductibleVnd = Math.max(0, requiredAccountingVnd - taxDeductibleVnd);

  const deltaVnd = requiredAccountingVnd - existing;
  const action = deltaVnd > 0 ? 'accrue' : deltaVnd < 0 ? 'reverse' : 'none';
  const glLines = [];
  if (deltaVnd > 0) {
    glLines.push(
      { account: '642', debit: deltaVnd, credit: 0, note: 'Trích lập bổ sung dự phòng phải thu khó đòi (TK 2293)' },
      { account: '2293', debit: 0, credit: deltaVnd, note: 'Dự phòng phải thu khó đòi trích lập thêm' },
    );
  } else if (deltaVnd < 0) {
    const rev = Math.abs(deltaVnd);
    glLines.push(
      { account: '2293', debit: rev, credit: 0, note: 'Hoàn nhập dự phòng phải thu khó đòi (TK 2293)' },
      { account: '642', debit: 0, credit: rev, note: 'Ghi giảm chi phí quản lý doanh nghiệp do hoàn nhập 2293' },
    );
  }

  return {
    grossReceivableVnd: gross,
    collateralValueVnd: collateral,
    netExposureVnd: netExposure,
    overdueDays: days,
    statutoryRatePct,
    tierLabel,
    accountingRatePct,
    requiredAccountingVnd,
    existingAllowanceVnd: existing,
    deltaVnd,
    action,
    taxEligible,
    taxDeductibleVnd,
    taxNonDeductibleVnd,
    missingTaxEvidence,
    glLines,
  };
}

/**
 * #69: Tiền gửi có kỳ hạn (TK 1281) - tính lãi dự thu, tất toán, rút trước hạn, tái tục gốc/lãi.
 */
export function computeTermDepositAction({
  principalVnd,
  annualRatePct,
  earlyRatePct = 0.2,
  startDate,
  actionDate,
  dayBase = 365,
  accruedInterestVnd = 0,
  action = 'accrue_interest', // accrue_interest | mature | rollover | early_withdraw
  bankAccountGl = '1121',
  depositAccountGl = '1281',
}) {
  const principal = Math.max(0, toIntVnd(principalVnd));
  const rate = Math.max(0, Number(annualRatePct || 0));
  const earlyRate = Math.max(0, Number(earlyRatePct || 0));
  const base = Number(dayBase) === 360 ? 360 : 365;
  const accruedPrev = Math.max(0, toIntVnd(accruedInterestVnd));

  if (principal <= 0) return { ok: false, error: 'Số tiền gốc tiền gửi phải lớn hơn 0.' };
  if (!isIsoDate(startDate) || !isIsoDate(actionDate)) return { ok: false, error: 'Ngày mở sổ hoặc ngày hạch toán không hợp lệ.' };

  const elapsedDays = daysBetweenIso(startDate, actionDate);
  const appliedRate = action === 'early_withdraw' ? earlyRate : rate;
  const totalInterestBig = (BigInt(principal) * BigInt(Math.round(appliedRate * 10000)) * BigInt(elapsedDays)) / (BigInt(base) * 1000000n);
  const totalInterestVnd = Number(totalInterestBig);
  const glLines = [];
  let nextPrincipalVnd = principal;
  let nextAccruedVnd = accruedPrev;
  let nextStatus = 'Đang gửi';

  if (action === 'accrue_interest') {
    const delta = Math.max(0, totalInterestVnd - accruedPrev);
    if (delta > 0) {
      glLines.push(
        { account: '1388', debit: delta, credit: 0, note: `Dự thu lãi tiền gửi kỳ hạn (${elapsedDays} ngày, ${appliedRate}%/năm)` },
        { account: '515', debit: 0, credit: delta, note: 'Doanh thu hoạt động tài chính (lãi tiền gửi dự thu)' },
      );
      nextAccruedVnd = accruedPrev + delta;
    }
  } else if (action === 'mature') {
    const remainingInterest = Math.max(0, totalInterestVnd - accruedPrev);
    glLines.push({ account: bankAccountGl, debit: principal + totalInterestVnd, credit: 0, note: 'Tất toán gốc và lãi tiền gửi kỳ hạn' });
    glLines.push({ account: depositAccountGl, debit: 0, credit: principal, note: 'Tất toán gốc tiền gửi kỳ hạn TK 1281' });
    if (accruedPrev > 0) glLines.push({ account: '1388', debit: 0, credit: Math.min(accruedPrev, totalInterestVnd), note: 'Thu lãi đã dự thu kỳ trước' });
    if (remainingInterest > 0) glLines.push({ account: '515', debit: 0, credit: remainingInterest, note: 'Ghi nhận lãi tiền gửi kỳ cuối' });
    nextPrincipalVnd = 0;
    nextAccruedVnd = 0;
    nextStatus = 'Đã tất toán';
  } else if (action === 'rollover') {
    const remainingInterest = Math.max(0, totalInterestVnd - accruedPrev);
    if (totalInterestVnd > 0) {
      glLines.push({ account: depositAccountGl, debit: totalInterestVnd, credit: 0, note: 'Nhập lãi vào gốc tái tục sổ tiền gửi kỳ hạn' });
      if (accruedPrev > 0) glLines.push({ account: '1388', debit: 0, credit: Math.min(accruedPrev, totalInterestVnd), note: 'Kết chuyển lãi dự thu vào gốc tái tục' });
      if (remainingInterest > 0) glLines.push({ account: '515', debit: 0, credit: remainingInterest, note: 'Lãi tiền gửi kỳ tái tục' });
    }
    nextPrincipalVnd = principal + totalInterestVnd;
    nextAccruedVnd = 0;
    nextStatus = 'Đang gửi';
  } else if (action === 'early_withdraw') {
    const overAccrued = Math.max(0, accruedPrev - totalInterestVnd);
    const addInterest = Math.max(0, totalInterestVnd - accruedPrev);
    glLines.push({ account: bankAccountGl, debit: principal + totalInterestVnd, credit: 0, note: `Rút trước hạn sổ tiền gửi (lãi không kỳ hạn ${appliedRate}%)` });
    glLines.push({ account: depositAccountGl, debit: 0, credit: principal, note: 'Tất toán gốc tiền gửi rút trước hạn' });
    if (overAccrued > 0) {
      glLines.push({ account: '515', debit: overAccrued, credit: 0, note: 'Điều chỉnh giảm lãi đã dự thu vượt lãi không kỳ hạn' });
    }
    if (accruedPrev > 0) {
      glLines.push({ account: '1388', debit: 0, credit: accruedPrev, note: 'Tất toán khoản lãi đã dự thu' });
    }
    if (addInterest > 0) {
      glLines.push({ account: '515', debit: 0, credit: addInterest, note: 'Lãi không kỳ hạn phát sinh thêm' });
    }
    nextPrincipalVnd = 0;
    nextAccruedVnd = 0;
    nextStatus = 'Đã rút trước hạn';
  } else {
    return { ok: false, error: 'Hành động tiền gửi không hợp lệ.' };
  }

  return {
    ok: true,
    elapsedDays,
    appliedRatePct: appliedRate,
    totalInterestVnd,
    nextPrincipalVnd,
    nextAccruedVnd,
    nextStatus,
    glLines,
  };
}

/**
 * #124: Phân loại khoản đầu tư góp vốn vào đơn vị khác theo tỷ lệ quyền biểu quyết (221 / 222 / 2281).
 */
export function classifyEquityInvestmentAccount(votingPct) {
  const pct = Number(votingPct || 0);
  if (pct > 50) return { account: '221', category: 'Đầu tư vào công ty con (> 50%)' };
  if (pct >= 20) return { account: '222', category: 'Đầu tư vào công ty liên doanh, liên kết (20% - 50%)' };
  return { account: '2281', category: 'Đầu tư góp vốn vào đơn vị khác (< 20%)' };
}

/**
 * #125-#126: Chuyển nhượng vốn/cổ phần và Tăng/giảm vốn điều lệ, chia cổ tức.
 * Tách bạch rõ giao dịch giữa cổ đông với cổ đông (không qua quỹ công ty) và giao dịch làm thay đổi vốn điều lệ.
 */
export function computeEquityCorporateAction({
  eventType, // shareholder_transfer | capital_increase | capital_decrease | dividend_distribution
  companyType = 'JSC', // JSC | LLC
  amountVnd,
  parValueVnd = 0,
  costBasisVnd = 0,
  isIndividualRecipient = true,
  bankAccountGl = '1121',
}) {
  const amount = Math.max(0, toIntVnd(amountVnd));
  const par = Math.max(0, toIntVnd(parValueVnd || amount));
  const cost = Math.max(0, toIntVnd(costBasisVnd));
  if (amount <= 0) return { ok: false, error: 'Giá trị giao dịch vốn phải lớn hơn 0.' };

  if (eventType === 'shareholder_transfer') {
    // Chuyển nhượng giữa các cổ đông/thành viên: không làm thay đổi tiền và vốn chủ sở hữu của công ty
    const jscRateBps = 10; // 0.1% trên giá chuyển nhượng chứng khoán/cổ phần
    const llcGainRatePct = 20; // 20% trên phần lãi chuyển nhượng phần vốn góp TNHH
    const pitVnd = companyType === 'JSC'
      ? Math.round((amount * jscRateBps) / 10000)
      : Math.round((Math.max(0, amount - cost) * llcGainRatePct) / 100);
    return {
      ok: true,
      impactsCompanyCash: false,
      impactsCharterCapital: false,
      pitObligationVnd: pitVnd,
      taxNote: companyType === 'JSC'
        ? 'Thuế TNCN chuyển nhượng cổ phần 0,1% trên giá chuyển nhượng (cổ đông hoặc tổ chức nhận ủy quyền kê khai).'
        : 'Thuế TNCN chuyển nhượng phần vốn góp Công ty TNHH 20% trên thu nhập tính thuế (giá bán trừ giá mua và chi phí hợp lý).',
      glLines: [],
    };
  }

  if (eventType === 'capital_increase') {
    const sharePremium = Math.max(0, amount - par);
    const glLines = [
      { account: bankAccountGl, debit: amount, credit: 0, note: 'Nhận tiền góp vốn tăng vốn điều lệ' },
      { account: '4111', debit: 0, credit: Math.min(amount, par), note: 'Ghi tăng vốn góp của chủ sở hữu (mệnh giá)' },
    ];
    if (sharePremium > 0) {
      glLines.push({ account: '4112', debit: 0, credit: sharePremium, note: 'Thặng dư vốn cổ phần' });
    }
    return {
      ok: true,
      impactsCompanyCash: true,
      impactsCharterCapital: true,
      pitObligationVnd: 0,
      glLines,
    };
  }

  if (eventType === 'capital_decrease') {
    return {
      ok: true,
      impactsCompanyCash: true,
      impactsCharterCapital: true,
      pitObligationVnd: 0,
      glLines: [
        { account: '4111', debit: amount, credit: 0, note: 'Giảm vốn điều lệ hoặc hoàn trả vốn góp chủ sở hữu' },
        { account: bankAccountGl, debit: 0, credit: amount, note: 'Chi trả hoàn vốn cho cổ đông/thành viên' },
      ],
    };
  }

  if (eventType === 'dividend_distribution') {
    const pitVnd = isIndividualRecipient ? Math.round(amount * 0.05) : 0; // 5% thuế TNCN đầu tư vốn
    const netPayable = amount - pitVnd;
    const glLines = [
      { account: '421', debit: amount, credit: 0, note: 'Phân phối lợi nhuận sau thuế / chia cổ tức' },
      { account: '3388', debit: 0, credit: netPayable, note: 'Cổ tức, lợi nhuận phải trả cổ đông/thành viên' },
    ];
    if (pitVnd > 0) {
      glLines.push({ account: '3335', debit: 0, credit: pitVnd, note: 'Khấu trừ 5% thuế TNCN từ đầu tư vốn' });
    }
    return {
      ok: true,
      impactsCompanyCash: false,
      impactsCharterCapital: false,
      pitObligationVnd: pitVnd,
      netPayableVnd: netPayable,
      glLines,
    };
  }

  return { ok: false, error: 'Loại nghiệp vụ vốn chủ sở hữu không hợp lệ.' };
}

/**
 * #98-#99: Đổi hàng bảo hành chênh giá (RMA uneven-price exchange).
 * Hàng nhận bảo hành của khách được theo dõi riêng (không trộn vào tồn kho bán được).
 */
export function computeUnevenRmaExchange({
  originalPriceVnd,
  replacementPriceVnd,
  vatRatePct = 10,
  replacementCostVnd = 0,
  returnedResidualCostVnd = 0,
}) {
  const orig = Math.max(0, toIntVnd(originalPriceVnd));
  const repl = Math.max(0, toIntVnd(replacementPriceVnd));
  const vatRate = Math.max(0, Number(vatRatePct || 0));
  const netDelta = repl - orig; // > 0 khách trả thêm, < 0 hoàn lại khách
  const vatDelta = Math.round((netDelta * vatRate) / 100);
  const grossDelta = netDelta + vatDelta;

  const glLines = [];
  if (grossDelta > 0) {
    glLines.push(
      { account: '131', debit: grossDelta, credit: 0, note: 'Phải thu khách hàng phần chênh lệch đổi hàng' },
      { account: '5111', debit: 0, credit: netDelta, note: 'Doanh thu chênh lệch đổi sản phẩm giá cao hơn' },
    );
    if (vatDelta > 0) glLines.push({ account: '33311', debit: 0, credit: vatDelta, note: 'Thuế GTGT phần chênh lệch đổi hàng' });
  } else if (grossDelta < 0) {
    const absGross = Math.abs(grossDelta);
    const absNet = Math.abs(netDelta);
    const absVat = Math.abs(vatDelta);
    glLines.push(
      { account: '5212', debit: absNet, credit: 0, note: 'Giảm doanh thu do khách đổi sản phẩm giá thấp hơn' },
      { account: '131', debit: 0, credit: absGross, note: 'Bù trừ công nợ hoặc hoàn lại phần chênh lệch cho khách' },
    );
    if (absVat > 0) glLines.push({ account: '33311', debit: absVat, credit: 0, note: 'Điều chỉnh giảm thuế GTGT đầu ra tương ứng' });
  }

  const replCost = Math.max(0, toIntVnd(replacementCostVnd));
  const retCost = Math.max(0, toIntVnd(returnedResidualCostVnd));
  if (replCost > 0) {
    glLines.push(
      { account: '632', debit: replCost, credit: 0, note: 'Xuất kho sản phẩm đổi mới cho khách hàng' },
      { account: '1561', debit: 0, credit: replCost, note: 'Giảm tồn kho hàng hóa xuất đổi mới' },
    );
  }
  if (retCost > 0) {
    glLines.push(
      { account: '1561', debit: retCost, credit: 0, note: 'Nhập lại kho giá trị thu hồi của sản phẩm cũ (nếu có)' },
      { account: '632', debit: 0, credit: retCost, note: 'Giảm giá vốn hàng bán tương ứng hàng thu hồi' },
    );
  }

  return {
    ok: true,
    originalPriceVnd: orig,
    replacementPriceVnd: repl,
    netDeltaVnd: netDelta,
    vatDeltaVnd: vatDelta,
    grossDeltaVnd: grossDelta,
    direction: grossDelta > 0 ? 'customer_pays_more' : grossDelta < 0 ? 'refund_customer' : 'even_exchange',
    glLines,
  };
}

/**
 * #105-#106: Đặt cọc, ký cược, ký quỹ (TK 244 đi đặt cọc / TK 344 nhận ký quỹ).
 * Không bao giờ hạch toán nhầm sang doanh thu 511 khi nhận cọc.
 */
export function buildDepositEscrowEntry({
  direction, // paid_244 | received_344
  action, // create | partial_release | refund | forfeit | offset_debt
  amountVnd,
  remainingBalanceVnd,
  decisionReference = '',
  bankAccountGl = '1121',
}) {
  const amt = Math.max(0, toIntVnd(amountVnd));
  const rem = Math.max(0, toIntVnd(remainingBalanceVnd));
  if (amt <= 0) return { ok: false, error: 'Số tiền đặt cọc hoặc ký quỹ phải lớn hơn 0.' };
  if (action !== 'create' && amt > rem) {
    return { ok: false, error: `Số tiền xử lý (${amt}) vượt quá số dư ký quỹ còn lại (${rem}).` };
  }
  if (action === 'forfeit' && !String(decisionReference || '').trim()) {
    return { ok: false, error: 'Xử lý phạt vi phạm hoặc tịch thu tiền cọc bắt buộc phải có số biên bản / quyết định vi phạm.' };
  }

  const isPaid = direction === 'paid_244';
  const escrowAcc = isPaid ? '244' : '344';
  const glLines = [];
  let nextRemaining = rem;

  if (action === 'create') {
    nextRemaining = rem + amt;
    if (isPaid) {
      glLines.push(
        { account: '244', debit: amt, credit: 0, note: 'Chi tiền đặt cọc, ký cược, ký quỹ' },
        { account: bankAccountGl, debit: 0, credit: amt, note: 'Chuyển tiền đặt cọc, ký quỹ' },
      );
    } else {
      glLines.push(
        { account: bankAccountGl, debit: amt, credit: 0, note: 'Nhận tiền đặt cọc, ký cược, ký quỹ của đối tác' },
        { account: '344', debit: 0, credit: amt, note: 'Ghi nhận nhận ký quỹ, ký cược (không phải doanh thu 511)' },
      );
    }
  } else if (action === 'refund' || action === 'partial_release') {
    nextRemaining = rem - amt;
    if (isPaid) {
      glLines.push(
        { account: bankAccountGl, debit: amt, credit: 0, note: 'Thu hồi tiền đặt cọc, ký quỹ' },
        { account: '244', debit: 0, credit: amt, note: 'Giảm số dư tiền đi đặt cọc, ký quỹ' },
      );
    } else {
      glLines.push(
        { account: '344', debit: amt, credit: 0, note: 'Hoàn trả tiền đặt cọc, ký quỹ cho đối tác' },
        { account: bankAccountGl, debit: 0, credit: amt, note: 'Chi hoàn trả ký quỹ' },
      );
    }
  } else if (action === 'forfeit') {
    nextRemaining = rem - amt;
    if (isPaid) {
      glLines.push(
        { account: '811', debit: amt, credit: 0, note: `Bị phạt mất tiền đặt cọc theo biên bản ${decisionReference}` },
        { account: '244', debit: 0, credit: amt, note: 'Khấu trừ khoản phạt từ tiền đã đặt cọc' },
      );
    } else {
      glLines.push(
        { account: '344', debit: amt, credit: 0, note: `Khấu trừ tiền phạt vi phạm hợp đồng từ tiền nhận ký quỹ (${decisionReference})` },
        { account: '711', debit: 0, credit: amt, note: 'Thu nhập khác từ phạt vi phạm hợp đồng' },
      );
    }
  } else if (action === 'offset_debt') {
    nextRemaining = rem - amt;
    if (isPaid) {
      glLines.push(
        { account: '331', debit: amt, credit: 0, note: 'Cấn trừ tiền đã đặt cọc sang công nợ phải trả NCC' },
        { account: '244', debit: 0, credit: amt, note: 'Kết chuyển tiền đặt cọc sang thanh toán công nợ' },
      );
    } else {
      glLines.push(
        { account: '344', debit: amt, credit: 0, note: 'Cấn trừ tiền nhận ký quỹ vào công nợ phải thu khách hàng' },
        { account: '131', debit: 0, credit: amt, note: 'Giảm công nợ phải thu khách hàng từ tiền cọc' },
      );
    }
  } else {
    return { ok: false, error: 'Nghiệp vụ xử lý ký quỹ không hợp lệ.' };
  }

  return {
    ok: true,
    escrowAccount: escrowAcc,
    nextRemainingBalanceVnd: nextRemaining,
    nextStatus: nextRemaining <= 0 ? 'Đã tất toán' : 'Đang hiệu lực',
    glLines,
  };
}

/**
 * #111: Xây dựng cơ bản dở dang (TK 2412) -> Nghiệm thu -> Kết chuyển TSCĐ (TK 211) hoặc CCDC (TK 242).
 * Căn cứ Thông tư 45/2013/TT-BTC (ngưỡng nguyên giá TSCĐ >= 30.000.000đ).
 */
export function computeCip241Capitalization({
  projectCode,
  projectName,
  accumulatedCostVnd,
  acceptanceMinutesNo,
  acceptanceDate,
  depreciationMonths = 60,
  department = '',
}) {
  const totalCost = Math.max(0, toIntVnd(accumulatedCostVnd));
  if (totalCost <= 0) return { ok: false, error: 'Tổng chi phí tập hợp trên TK 2412 phải lớn hơn 0 mới có thể nghiệm thu kết chuyển.' };
  if (!String(acceptanceMinutesNo || '').trim()) {
    return { ok: false, error: 'Bắt buộc có số Biên bản nghiệm thu hoàn thành trước khi kết chuyển TK 2412.' };
  }
  if (!isIsoDate(acceptanceDate)) return { ok: false, error: 'Ngày nghiệm thu không hợp lệ.' };

  const qualifiesAsFixedAsset = totalCost >= 30000000;
  const targetAccount = qualifiesAsFixedAsset ? '211' : '242';
  const months = Math.max(1, Math.round(Number(depreciationMonths || (qualifiesAsFixedAsset ? 60 : 12))));

  return {
    ok: true,
    qualifiesAsFixedAsset,
    targetAccount,
    glLines: [
      {
        account: targetAccount,
        debit: totalCost,
        credit: 0,
        note: `Nghiệm thu XDCB ${projectCode} (${acceptanceMinutesNo}) ghi tăng ${qualifiesAsFixedAsset ? 'TSCĐ TK 211' : 'CCDC/Chi phí trả trước TK 242'}`,
      },
      {
        account: '2412',
        debit: 0,
        credit: totalCost,
        note: `Kết chuyển hoàn thành XDCB dở dang ${projectCode}`,
      },
    ],
    assetCard: qualifiesAsFixedAsset
      ? {
          code: `TS-${String(projectCode || 'XDCB').replace(/[^A-Za-z0-9]/g, '').slice(0, 10)}`,
          name: projectName,
          category: 'Tài sản hình thành qua XDCB (TK 241)',
          department,
          purchaseDate: acceptanceDate,
          originalPrice: totalCost,
          depreciationMonths: months,
          accumulatedDepreciation: 0,
          netBookValue: totalCost,
          status: 'Đang sử dụng',
          sourceReference: `cip241:${projectCode}`,
        }
      : null,
  };
}
