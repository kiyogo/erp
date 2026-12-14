// Pure accounting & compliance engine for Provisions (3521/2292), Special Vouchers (Penalties/Compensation/Sponsorship),
// Related-Party Transactions (ND 132/2020 & ND 20/2025 30% EBITDA cap), Two-Sided IC Reconciliation, Consolidation (NCI/Goodwill),
// Deferred Tax (VAS 17), Prior-Period Errors (VAS 29), Compliance Dossiers & Archive Retention (Accounting Law 88/2015).
// Covers Prompt-KIYOVN-ERP.md accounting operations: #115-116, #117-120, #121-123, #127-133.

const toIntVnd = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
};

const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '').trim());

/**
 * #115: Dự phòng phải trả bảo hành sản phẩm, hàng hóa, công trình (TK 3521).
 * Đảm bảo không ghi trùng chi phí khi thực tế bảo hành đã trừ vào TK 3521.
 */
export function computeWarrantyProvision3521({
  estimatedWarrantyLiabilityVnd,
  openingBalance3521Vnd = 0,
  actualWarrantyUsedVnd = 0,
  expenseAccount = '641',
}) {
  const estimated = Math.max(0, toIntVnd(estimatedWarrantyLiabilityVnd));
  const opening = Math.max(0, toIntVnd(openingBalance3521Vnd));
  const used = Math.max(0, toIntVnd(actualWarrantyUsedVnd));

  const usedFromProvision = Math.min(opening, used);
  const excessActualExpense = Math.max(0, used - usedFromProvision);
  const balanceAfterUsage = Math.max(0, opening - usedFromProvision);
  const delta = estimated - balanceAfterUsage;

  const glLines = [];
  if (usedFromProvision > 0) {
    glLines.push(
      { account: '3521', debit: usedFromProvision, credit: 0, note: 'Sử dụng dự phòng bảo hành đã trích (không ghi trùng chi phí)' },
      { account: '154', debit: 0, credit: usedFromProvision, note: 'Bù đắp chi phí bảo hành thực tế phát sinh từ RMA' },
    );
  }
  if (excessActualExpense > 0) {
    glLines.push(
      { account: expenseAccount, debit: excessActualExpense, credit: 0, note: 'Chi phí bảo hành thực tế vượt số dư dự phòng 3521' },
      { account: '154', debit: 0, credit: excessActualExpense, note: 'Kết chuyển phần chi phí bảo hành vượt dự phòng' },
    );
  }
  if (delta > 0) {
    glLines.push(
      { account: expenseAccount, debit: delta, credit: 0, note: 'Trích lập bổ sung dự phòng bảo hành cuối kỳ' },
      { account: '3521', debit: 0, credit: delta, note: 'Tăng số dư dự phòng bảo hành sản phẩm (TK 3521)' },
    );
  } else if (delta < 0) {
    const rev = Math.abs(delta);
    glLines.push(
      { account: '3521', debit: rev, credit: 0, note: 'Hoàn nhập dự phòng bảo hành hết hạn hoặc thừa cuối kỳ' },
      { account: '711', debit: 0, credit: rev, note: 'Ghi nhận hoàn nhập dự phòng bảo hành vào thu nhập khác (TK 711)' },
    );
  }

  return {
    openingBalance3521Vnd: opening,
    usedFromProvisionVnd: usedFromProvision,
    excessActualExpenseVnd: excessActualExpense,
    balanceAfterUsageVnd: balanceAfterUsage,
    targetClosingBalance3521Vnd: estimated,
    deltaVnd: delta,
    action: delta > 0 ? 'accrue' : delta < 0 ? 'reverse' : 'none',
    glLines,
  };
}

/**
 * #116: Dự phòng tổn thất đầu tư vào đơn vị khác (TK 2292) theo Thông tư 48/2019/TT-BTC Điều 5.
 */
export function computeInvestmentProvision2292({
  investmentCostVnd,
  ownershipPct = 0,
  investeeActualEquityVnd = 0,
  marketValueVnd = null,
  existingProvision2292Vnd = 0,
  hasAuditedFinancialStatements = true,
}) {
  const cost = Math.max(0, toIntVnd(investmentCostVnd));
  const existing = Math.max(0, toIntVnd(existingProvision2292Vnd));
  const pct = Math.max(0, Math.min(100, Number(ownershipPct || 0)));

  const recoverableValueVnd = marketValueVnd !== null && marketValueVnd !== undefined && marketValueVnd !== ''
    ? Math.max(0, toIntVnd(marketValueVnd))
    : Math.max(0, Math.round((Math.max(0, toIntVnd(investeeActualEquityVnd)) * pct) / 100));

  const requiredVnd = Math.min(cost, Math.max(0, cost - recoverableValueVnd));
  const deltaVnd = requiredVnd - existing;
  const taxDeductibleVnd = hasAuditedFinancialStatements ? requiredVnd : 0;
  const taxNonDeductibleVnd = Math.max(0, requiredVnd - taxDeductibleVnd);

  const glLines = [];
  if (deltaVnd > 0) {
    glLines.push(
      { account: '635', debit: deltaVnd, credit: 0, note: 'Trích lập bổ sung dự phòng tổn thất đầu tư tài chính (TK 2292)' },
      { account: '2292', debit: 0, credit: deltaVnd, note: 'Tăng dự phòng tổn thất đầu tư vào đơn vị khác' },
    );
  } else if (deltaVnd < 0) {
    const rev = Math.abs(deltaVnd);
    glLines.push(
      { account: '2292', debit: rev, credit: 0, note: 'Hoàn nhập dự phòng tổn thất đầu tư tài chính (TK 2292)' },
      { account: '635', debit: 0, credit: rev, note: 'Ghi giảm chi phí tài chính do hoàn nhập TK 2292' },
    );
  }

  return {
    investmentCostVnd: cost,
    recoverableValueVnd,
    requiredProvision2292Vnd: requiredVnd,
    existingProvision2292Vnd: existing,
    deltaVnd,
    taxDeductibleVnd,
    taxNonDeductibleVnd,
    action: deltaVnd > 0 ? 'accrue' : deltaVnd < 0 ? 'reverse' : 'none',
    glLines,
  };
}

/**
 * #117-#120: Bồi thường, phạt hợp đồng, phạt vi phạm hành chính (gắn cờ loại trừ B4 TNDN), tài trợ và biếu tặng.
 */
export function buildSpecialVoucherEntry({
  voucherType, // compensation | contract_penalty | admin_penalty | sponsorship_gift
  direction = 'expense', // income | expense
  amountVnd,
  vatVnd = 0,
  decisionReference = '',
  qualifiedSponsorship = false,
  settlementAccount = '1121',
  description = '',
}) {
  const amt = Math.max(0, toIntVnd(amountVnd));
  const vat = Math.max(0, toIntVnd(vatVnd));
  if (amt <= 0) return { ok: false, error: 'Số tiền chứng từ đặc biệt phải lớn hơn 0.' };
  if (!String(decisionReference || '').trim()) {
    return { ok: false, error: 'Bắt buộc nhập số biên bản, quyết định hoặc căn cứ pháp lý kèm theo.' };
  }

  let citNonDeductible = false;
  let taxAdjustmentTag = 'DEDUCTIBLE_OR_TAXABLE';
  let taxGuidance = '';
  const glLines = [];
  const note = String(description || `${voucherType} (${decisionReference})`).trim();

  if (voucherType === 'admin_penalty') {
    citNonDeductible = true;
    taxAdjustmentTag = 'B4_NON_DEDUCTIBLE';
    taxGuidance = 'Tiền phạt vi phạm hành chính và tiền chậm nộp thuế không được trừ khi xác định thu nhập chịu thuế TNDN (chỉ tiêu B4 tờ khai 03/TNDN).';
    glLines.push(
      { account: '811', debit: amt, credit: 0, note: `${note} [Không được trừ TNDN - B4]` },
      { account: settlementAccount || '3339', debit: 0, credit: amt, note: `Nghĩa vụ nộp phạt hành chính (${decisionReference})` },
    );
  } else if (voucherType === 'contract_penalty') {
    taxGuidance = 'Tiền phạt vi phạm hợp đồng kinh tế được bù trừ giữa khoản thu (711) và khoản chi (811) trước khi tính thu nhập khác chịu thuế TNDN.';
    if (direction === 'income') {
      glLines.push(
        { account: settlementAccount || '1388', debit: amt, credit: 0, note: `Thu phạt vi phạm hợp đồng (${decisionReference})` },
        { account: '711', debit: 0, credit: amt, note },
      );
    } else {
      glLines.push(
        { account: '811', debit: amt, credit: 0, note },
        { account: settlementAccount || '3388', debit: 0, credit: amt, note: `Phải trả phạt vi phạm hợp đồng (${decisionReference})` },
      );
    }
  } else if (voucherType === 'compensation') {
    taxGuidance = 'Khoản bồi thường thiệt hại cần kèm biên bản xác định tổn thất và hồ sơ bồi thường (bảo hiểm hoặc bên gây thiệt hại).';
    if (direction === 'income') {
      glLines.push(
        { account: settlementAccount || '1388', debit: amt, credit: 0, note: `Phải thu bồi thường (${decisionReference})` },
        { account: '711', debit: 0, credit: amt, note },
      );
    } else {
      glLines.push(
        { account: '811', debit: amt, credit: 0, note },
        { account: settlementAccount || '3388', debit: 0, credit: amt, note: `Chi/phải trả bồi thường (${decisionReference})` },
      );
    }
  } else if (voucherType === 'sponsorship_gift') {
    citNonDeductible = !qualifiedSponsorship;
    taxAdjustmentTag = qualifiedSponsorship ? 'QUALIFIED_SPONSORSHIP_DEDUCTIBLE' : 'B4_NON_DEDUCTIBLE';
    taxGuidance = qualifiedSponsorship
      ? 'Tài trợ đúng đối tượng luật định (giáo dục, y tế, khắc phục thiên tai, nhà đại đoàn kết) có đủ biên bản xác nhận được tính chi phí được trừ TNDN.'
      : 'Tài trợ không đủ điều kiện luật định hoặc chi phí biếu tặng không phục vụ SXKD phải loại trừ khi quyết toán TNDN (chỉ tiêu B4). Hàng biếu tặng phải lập hóa đơn GTGT đầu ra.';
    glLines.push(
      { account: '641', debit: amt, credit: 0, note: `${note}${citNonDeductible ? ' [Loại trừ B4]' : ''}` },
      { account: settlementAccount || '1561', debit: 0, credit: amt, note: 'Xuất tiền hoặc hàng hóa biếu tặng, tài trợ' },
    );
    if (vat > 0) {
      glLines.push(
        { account: '641', debit: vat, credit: 0, note: 'Thuế GTGT đầu ra hàng biếu tặng' },
        { account: '33311', debit: 0, credit: vat, note: 'Thuế GTGT phải nộp hàng biếu tặng' },
      );
    }
  } else {
    return { ok: false, error: 'Loại chứng từ đặc biệt không hợp lệ.' };
  }

  return {
    ok: true,
    voucherType,
    direction,
    amountVnd: amt,
    vatVnd: vat,
    citNonDeductible,
    taxAdjustmentTag,
    taxGuidance,
    glLines,
  };
}

/**
 * #121: Giao dịch liên kết và giới hạn chi phí lãi vay 30% EBITDA (Nghị định 132/2020/NĐ-CP & Nghị định 20/2025/NĐ-CP).
 */
export function computeRelatedPartyEbitdaCap({
  totalRevenueVnd = 0,
  totalRelatedPartyTxVnd = 0,
  operatingProfitVnd = 0,
  interestExpenseVnd = 0,
  depositInterestIncomeVnd = 0,
  depreciationVnd = 0,
  priorCarryForwardInterestVnd = 0,
}) {
  const rev = Math.max(0, toIntVnd(totalRevenueVnd));
  const rpt = Math.max(0, toIntVnd(totalRelatedPartyTxVnd));
  const ebit = toIntVnd(operatingProfitVnd);
  const interestExp = Math.max(0, toIntVnd(interestExpenseVnd));
  const depositInc = Math.max(0, toIntVnd(depositInterestIncomeVnd));
  const dep = Math.max(0, toIntVnd(depreciationVnd));
  const priorCf = Math.max(0, toIntVnd(priorCarryForwardInterestVnd));

  const netInterestVnd = Math.max(0, interestExp - depositInc);
  const ebitdaVnd = ebit + netInterestVnd + dep;
  const deductibleCapVnd = ebitdaVnd > 0 ? Math.round(ebitdaVnd * 0.3) : 0;

  const currentYearDeductibleVnd = Math.min(netInterestVnd, deductibleCapVnd);
  const nonDeductibleCurrentYearVnd = Math.max(0, netInterestVnd - deductibleCapVnd);
  const unusedCapVnd = Math.max(0, deductibleCapVnd - currentYearDeductibleVnd);
  const priorCarryForwardUsedVnd = Math.min(priorCf, unusedCapVnd);
  const remainingCarryForwardVnd = nonDeductibleCurrentYearVnd + Math.max(0, priorCf - priorCarryForwardUsedVnd);

  // Điều 19 NĐ 132/2020: Miễn lập Hồ sơ xác định giá GDLK nếu tổng doanh thu < 50 tỷ và tổng giá trị GDLK < 30 tỷ
  const exemptFromTpDocumentation = rev < 50_000_000_000 && rpt < 30_000_000_000;

  return {
    totalRevenueVnd: rev,
    totalRelatedPartyTxVnd: rpt,
    exemptFromTpDocumentation,
    ebitVnd: ebit,
    netInterestVnd,
    depreciationVnd: dep,
    ebitdaVnd,
    deductibleCap30PctVnd: deductibleCapVnd,
    currentYearDeductibleVnd,
    nonDeductibleCurrentYearVnd,
    priorCarryForwardUsedVnd,
    remainingCarryForwardVnd,
    carryForwardYearsLimit: 5,
    legalBasis: 'Nghị định 132/2020/NĐ-CP Điều 16 khoản 3 và Nghị định 20/2025/NĐ-CP (trần 30% EBITDA, chuyển tiếp tối đa 5 năm).',
  };
}

/**
 * #122: Đối chiếu giao dịch nội bộ hai chiều giữa hai đơn vị trước khi loại trừ hợp nhất.
 */
export function reconcileIntercompanyPairs(pairs = []) {
  const results = (Array.isArray(pairs) ? pairs : []).map((p) => {
    const sellerAmt = toIntVnd(p.sellerBookedVnd);
    const buyerAmt = toIntVnd(p.buyerBookedVnd);
    const varianceVnd = sellerAmt - buyerAmt;
    return {
      id: p.id || '',
      sellerEntity: String(p.sellerEntity || '').trim(),
      buyerEntity: String(p.buyerEntity || '').trim(),
      reference: String(p.reference || '').trim(),
      sellerBookedVnd: sellerAmt,
      buyerBookedVnd: buyerAmt,
      varianceVnd,
      status: varianceVnd === 0 ? 'Khớp hai chiều' : 'Lệch đối chiếu',
      canEliminate: varianceVnd === 0 && sellerAmt > 0,
    };
  });
  return {
    totalPairs: results.length,
    matchedCount: results.filter((r) => r.canEliminate).length,
    mismatchedCount: results.filter((r) => r.varianceVnd !== 0).length,
    totalEliminableVnd: results.filter((r) => r.canEliminate).reduce((s, r) => s + r.sellerBookedVnd, 0),
    items: results,
  };
}

/**
 * #123: Hợp nhất báo cáo tài chính (Thông tư 202/2014/TT-BTC):
 * Loại trừ lãi nội bộ chưa thực hiện trong hàng tồn kho, tính Lợi ích cổ đông không kiểm soát (NCI) và Lợi thế thương mại (Goodwill).
 */
export function computeConsolidationWithNciGoodwill({
  parentOwnershipPct = 100,
  considerationPaidVnd = 0,
  subsidiaryFairValueNetAssetsVnd = 0,
  subsidiaryProfitAfterTaxVnd = 0,
  unrealizedIntercompanyInventoryProfitVnd = 0,
  goodwillAmortizationYears = 10,
}) {
  const ownPct = Math.max(0, Math.min(100, Number(parentOwnershipPct || 0)));
  const nciPct = Number((100 - ownPct).toFixed(4));
  const consideration = Math.max(0, toIntVnd(considerationPaidVnd));
  const fairNetAssets = Math.max(0, toIntVnd(subsidiaryFairValueNetAssetsVnd));
  const subProfit = toIntVnd(subsidiaryProfitAfterTaxVnd);
  const unrealizedProfit = Math.max(0, toIntVnd(unrealizedIntercompanyInventoryProfitVnd));
  const amortYears = Math.max(1, Math.min(10, Math.round(Number(goodwillAmortizationYears || 10))));

  const parentShareNetAssetsVnd = Math.round((fairNetAssets * ownPct) / 100);
  const goodwillVnd = Math.max(0, consideration - parentShareNetAssetsVnd);
  const bargainPurchaseGainVnd = Math.max(0, parentShareNetAssetsVnd - consideration);
  const annualGoodwillAmortizationVnd = Math.round(goodwillVnd / amortYears);

  const adjustedSubProfitVnd = subProfit - unrealizedProfit;
  const nciEquityVnd = Math.round((fairNetAssets * nciPct) / 100);
  const nciProfitShareVnd = Math.round((adjustedSubProfitVnd * nciPct) / 100);
  const parentProfitShareVnd = adjustedSubProfitVnd - nciProfitShareVnd - annualGoodwillAmortizationVnd;

  return {
    parentOwnershipPct: ownPct,
    nciPct,
    parentShareNetAssetsVnd,
    goodwillVnd,
    bargainPurchaseGainVnd,
    goodwillAmortizationYears: amortYears,
    annualGoodwillAmortizationVnd,
    unrealizedIntercompanyInventoryProfitVnd: unrealizedProfit,
    nciEquityVnd,
    nciProfitShareVnd,
    parentProfitShareVnd,
  };
}

/**
 * #127: Thuế thu nhập hoãn lại (VAS 17 - TK 243 Tài sản thuế hoãn lại, TK 347 Thuế TNDN hoãn lại phải trả, TK 8212).
 */
export function computeDeferredTaxVas17({
  itemName,
  category = 'asset', // asset | liability
  carryingAmountVnd = 0,
  taxBaseVnd = 0,
  citRatePct = 20,
  openingDta243Vnd = 0,
  openingDtl347Vnd = 0,
}) {
  const carrying = toIntVnd(carryingAmountVnd);
  const taxBase = toIntVnd(taxBaseVnd);
  const rate = Math.max(0, Math.min(50, Number(citRatePct || 20)));
  const open243 = Math.max(0, toIntVnd(openingDta243Vnd));
  const open347 = Math.max(0, toIntVnd(openingDtl347Vnd));

  // Tài sản: giá trị ghi sổ < cơ sở tính thuế -> chênh lệch tạm thời được khấu trừ (DTA 243)
  // Nợ phải trả: giá trị ghi sổ > cơ sở tính thuế -> chênh lệch tạm thời được khấu trừ (DTA 243)
  const diff = category === 'liability' ? (carrying - taxBase) : (taxBase - carrying);
  const deductibleTempDiffVnd = Math.max(0, diff);
  const taxableTempDiffVnd = Math.max(0, -diff);

  const targetDta243Vnd = Math.round((deductibleTempDiffVnd * rate) / 100);
  const targetDtl347Vnd = Math.round((taxableTempDiffVnd * rate) / 100);
  const delta243 = targetDta243Vnd - open243;
  const delta347 = targetDtl347Vnd - open347;

  const glLines = [];
  if (delta243 > 0) {
    glLines.push(
      { account: '243', debit: delta243, credit: 0, note: `Ghi nhận tăng Tài sản thuế TNDN hoãn lại (${itemName || ''})` },
      { account: '8212', debit: 0, credit: delta243, note: 'Giảm chi phí thuế TNDN hoãn lại' },
    );
  } else if (delta243 < 0) {
    const rev = Math.abs(delta243);
    glLines.push(
      { account: '8212', debit: rev, credit: 0, note: `Hoàn nhập Tài sản thuế TNDN hoãn lại (${itemName || ''})` },
      { account: '243', debit: 0, credit: rev, note: 'Giảm số dư TK 243' },
    );
  }
  if (delta347 > 0) {
    glLines.push(
      { account: '8212', debit: delta347, credit: 0, note: `Ghi nhận tăng Thuế TNDN hoãn lại phải trả (${itemName || ''})` },
      { account: '347', debit: 0, credit: delta347, note: 'Tăng số dư TK 347' },
    );
  } else if (delta347 < 0) {
    const rev = Math.abs(delta347);
    glLines.push(
      { account: '347', debit: rev, credit: 0, note: `Hoàn nhập Thuế TNDN hoãn lại phải trả (${itemName || ''})` },
      { account: '8212', debit: 0, credit: rev, note: 'Giảm chi phí thuế TNDN hoãn lại' },
    );
  }

  return {
    carryingAmountVnd: carrying,
    taxBaseVnd: taxBase,
    deductibleTempDiffVnd,
    taxableTempDiffVnd,
    citRatePct: rate,
    targetDta243Vnd,
    targetDtl347Vnd,
    delta243Vnd: delta243,
    delta347Vnd: delta347,
    glLines,
  };
}

/**
 * #128: Điều chỉnh sai sót năm trước (VAS 29).
 * Trọng yếu -> điều chỉnh hồi tố số dư đầu năm TK 4211 + giữ nguyên sổ năm cũ đã khóa + ghi chú thuyết minh.
 * Không trọng yếu -> điều chỉnh phi hồi tố vào kỳ hiện tại.
 */
export function buildPriorPeriodErrorVas29({
  errorYear,
  isMaterial = true,
  impactAmountVnd,
  impactDirection = 'decrease_profit', // decrease_profit | increase_profit
  counterAccount = '3334',
  description = '',
}) {
  const amt = Math.max(0, toIntVnd(impactAmountVnd));
  if (amt <= 0) return { ok: false, error: 'Giá trị điều chỉnh sai sót phải lớn hơn 0.' };
  const yearNum = Number(errorYear || 0);
  if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
    return { ok: false, error: 'Năm phát sinh sai sót không hợp lệ.' };
  }

  const targetAccount = isMaterial ? '4211' : (impactDirection === 'decrease_profit' ? '811' : '711');
  const note = `${isMaterial ? 'Điều chỉnh hồi tố VAS 29' : 'Điều chỉnh phi hồi tố'} sai sót năm ${yearNum}: ${description || ''}`.trim();
  const glLines = impactDirection === 'decrease_profit'
    ? [
        { account: targetAccount, debit: amt, credit: 0, note },
        { account: counterAccount, debit: 0, credit: amt, note },
      ]
    : [
        { account: counterAccount, debit: amt, credit: 0, note },
        { account: targetAccount, debit: 0, credit: amt, note },
      ];

  return {
    ok: true,
    errorYear: yearNum,
    method: isMaterial ? 'retrospective_vas29' : 'prospective_current_period',
    preservesLockedPriorYearVouchers: true,
    requiresComparativeRestatement: Boolean(isMaterial),
    glLines,
  };
}

/**
 * #129-#132: Đánh giá điều kiện chuyển trạng thái hồ sơ Kiểm toán, Thanh tra thuế, Tạm ngừng và Giải thể.
 */
export const COMPLIANCE_REQUIRED_CHECKLIST = {
  audit: [
    'Khóa sổ kỳ kế toán và chốt Bảng cân đối phát sinh',
    'Hoàn tất đối chiếu công nợ 131, 331 và biên bản kiểm kê quỹ, kho, TSCĐ',
    'Kết xuất trọn bộ sổ cái và hồ sơ chứng từ kiểm toán',
  ],
  tax_inspection: [
    'Tổng hợp hồ sơ hóa đơn đầu vào, đầu ra và chứng từ thanh toán không dùng tiền mặt',
    'Ghi nhận Quyết định xử lý sau thanh tra thuế và số thuế truy thu / tiền phạt',
    'Hạch toán truy thu thuế (333x) và đánh dấu phạt / chậm nộp vào B4 không được trừ',
  ],
  suspension: [
    'Gửi thông báo tạm ngừng kinh doanh cho cơ quan ĐKKD trước tối thiểu 3 ngày làm việc',
    'Hoàn tất nghĩa vụ kê khai thuế phát sinh trước thời điểm tạm ngừng',
    'Kiểm tra trạng thái hợp đồng lao động, BHXH và khoản công nợ còn treo',
  ],
  dissolution: [
    'Có Quyết định giải thể doanh nghiệp hợp lệ',
    'Thanh lý toàn bộ tài sản cố định, hàng tồn kho và thu hồi/thanh toán hết công nợ',
    'Quyết toán toàn bộ nghĩa vụ thuế và hoàn tất thủ tục đóng mã số thuế',
    'Hoàn tất chốt sổ BHXH và thanh toán đầy đủ quyền lợi người lao động',
    'Lập BCTC giải thể trên cơ sở không hoạt động liên tục và bàn giao lưu trữ hồ sơ kế toán',
  ],
};

export function evaluateComplianceDossierTransition({ dossierType, checklist = [], targetStatus = 'Hoàn tất' }) {
  const required = COMPLIANCE_REQUIRED_CHECKLIST[dossierType] || [];
  if (targetStatus === 'Đang thực hiện' || targetStatus === 'Mở hồ sơ') {
    return { ok: true, missingItems: [], completionPct: 0 };
  }
  const doneMap = new Map(
    (Array.isArray(checklist) ? checklist : []).map((c) => [String(c.title || '').trim(), Boolean(c.done)]),
  );
  const missingItems = required.filter((title) => !doneMap.get(title));
  const doneCount = required.length - missingItems.length;
  const completionPct = required.length > 0 ? Math.round((doneCount / required.length) * 100) : 100;
  if (missingItems.length > 0 && /Hoàn tất|Đã đóng|Đã giải thể/i.test(targetStatus)) {
    return {
      ok: false,
      error: `Không thể chuyển trạng thái "${targetStatus}" khi còn ${missingItems.length} điều kiện bắt buộc chưa hoàn tất.`,
      missingItems,
      completionPct,
    };
  }
  return { ok: true, missingItems, completionPct };
}

/**
 * #133: Phân loại thời hạn lưu trữ tài liệu kế toán theo Luật Kế toán 88/2015/QH13 Điều 41 & Nghị định 174/2016/NĐ-CP.
 */
export const ARCHIVE_RETENTION_CLASSES = {
  '5_years': {
    code: '5_years',
    label: 'Tối thiểu 5 năm (Tài liệu quản lý, điều hành không trực tiếp ghi sổ)',
    years: 5,
    examples: 'Phiếu đề nghị, báo giá, tài liệu nội bộ không dùng trực tiếp ghi sổ kế toán',
  },
  '10_years': {
    code: '10_years',
    label: 'Tối thiểu 10 năm (Chứng từ kế toán, sổ kế toán, BCTC, báo cáo kiểm toán)',
    years: 10,
    examples: 'Hóa đơn GTGT, phiếu thu/chi, sổ cái, bảng lương, báo cáo tài chính năm',
  },
  permanent: {
    code: 'permanent',
    label: 'Lưu trữ vĩnh viễn (Tài liệu có tính sử liệu, pháp lý đặc biệt)',
    years: null,
    examples: 'Giấy phép ĐKKD, điều lệ, sổ cổ đông gốc, hồ sơ đất đai, quyết toán giải thể',
  },
};

export function classifyArchiveRetention({ retentionClass = '10_years', fiscalYearEndDate, referenceDate }) {
  const spec = ARCHIVE_RETENTION_CLASSES[retentionClass] || ARCHIVE_RETENTION_CLASSES['10_years'];
  const endDate = isIsoDate(fiscalYearEndDate) ? fiscalYearEndDate : `${new Date().getUTCFullYear()}-12-31`;
  const refDate = isIsoDate(referenceDate) ? referenceDate : new Date().toISOString().slice(0, 10);

  if (spec.years === null) {
    return {
      ...spec,
      fiscalYearEndDate: endDate,
      earliestLawfulPurgeDate: null,
      canPurge: false,
      reason: 'Tài liệu thuộc diện lưu trữ vĩnh viễn, tuyệt đối không được tiêu hủy.',
    };
  }

  const endYear = Number(endDate.slice(0, 4));
  const earliestPurge = `${endYear + spec.years + 1}-01-01`;
  const canPurge = refDate >= earliestPurge;
  return {
    ...spec,
    fiscalYearEndDate: endDate,
    earliestLawfulPurgeDate: earliestPurge,
    canPurge,
    reason: canPurge
      ? `Đã qua mốc lưu trữ tối thiểu ${spec.years} năm kể từ ngày kết thúc kỳ kế toán năm.`
      : `Còn trong thời hạn lưu trữ bắt buộc theo Luật Kế toán (đến hết ${endYear + spec.years}).`,
  };
}
