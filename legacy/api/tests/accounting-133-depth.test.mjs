import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDepositEscrowEntry,
  classifyEquityInvestmentAccount,
  computeBadDebtProvision2293,
  computeCip241Capitalization,
  computeEquityCorporateAction,
  computeGoodsInTransitReceipt,
  computeTermDepositAction,
  computeUnevenRmaExchange,
  splitPurchaseDiscountBigInt,
} from '../tradeAndAssetDepthEngine.mjs';
import {
  buildPriorPeriodErrorVas29,
  buildSpecialVoucherEntry,
  classifyArchiveRetention,
  COMPLIANCE_REQUIRED_CHECKLIST,
  computeConsolidationWithNciGoodwill,
  computeDeferredTaxVas17,
  computeInvestmentProvision2292,
  computeRelatedPartyEbitdaCap,
  computeWarrantyProvision3521,
  evaluateComplianceDossierTransition,
  reconcileIntercompanyPairs,
} from '../provisionsTaxComplianceEngine.mjs';

const assertBalanced = (glLines) => {
  const debit = glLines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const credit = glLines.reduce((s, l) => s + Number(l.credit || 0), 0);
  assert.equal(debit, credit, `Expected balanced GL entry, got debit=${debit} credit=${credit}`);
};

test('#10 Goods in Transit TK 151 supports partial receipt, exact BigInt remaining amount, and rejects over-receipt', () => {
  const record = { code: 'HD151-01', quantity: 3, receivedQty: 0, amountVnd: 10000000, receivedAmountVnd: 0 };
  const first = computeGoodsInTransitReceipt({ record, receiveQty: 1, receiveDate: '2026-08-10' });
  assert.equal(first.ok, true);
  assert.equal(first.receipt.amountVnd, 3333333);
  assert.equal(first.nextRemainingQty, 2);
  assert.equal(first.nextStatus, 'Nhập kho một phần');
  assertBalanced(first.glLines);

  const second = computeGoodsInTransitReceipt({
    record: { ...record, receivedQty: first.nextReceivedQty, receivedAmountVnd: first.nextReceivedAmountVnd },
    receiveQty: 2,
    receiveDate: '2026-08-15',
  });
  assert.equal(second.ok, true);
  assert.equal(first.receipt.amountVnd + second.receipt.amountVnd, 10000000);
  assert.equal(second.nextRemainingQty, 0);
  assert.equal(second.nextStatus, 'Đã nhập kho đủ');
  assertBalanced(second.glLines);

  const over = computeGoodsInTransitReceipt({ record, receiveQty: 4, receiveDate: '2026-08-15' });
  assert.equal(over.ok, false);
});

test('#12 Purchase discount splits exactly across 156 (in-stock), 632 (sold), and 154 (used) with zero rounding drift', () => {
  const res = splitPurchaseDiscountBigInt({
    netDiscountVnd: 1000000,
    vatDiscountVnd: 100000,
    lines: [{ inStockQty: 1, soldQty: 1, usedQty: 1, usedAccount: '154' }],
  });
  assert.equal(res.ok, true);
  assert.equal(res.allocations.reduce((s, a) => s + a.amountVnd, 0), 1000000);
  assert.equal(res.allocations.length, 3);
  assertBalanced(res.glLines);
});

test('#43 Bad Debt Provision TK 2293 enforces TT 48/2019 tiers, collateral deduction, and accounting vs CIT-deductible separation', () => {
  const res = computeBadDebtProvision2293({
    grossReceivableVnd: 100_000_000,
    collateralValueVnd: 20_000_000,
    overdueDays: 400, // 1y-<2y => 50%
    existingAllowanceVnd: 10_000_000,
    evidence: { hasContract: true, hasDebtConfirmation: false, hasDemandNotice: true },
  });
  assert.equal(res.netExposureVnd, 80_000_000);
  assert.equal(res.statutoryRatePct, 50);
  assert.equal(res.requiredAccountingVnd, 40_000_000);
  assert.equal(res.deltaVnd, 30_000_000);
  assert.equal(res.taxEligible, false);
  assert.equal(res.taxDeductibleVnd, 0);
  assert.equal(res.taxNonDeductibleVnd, 40_000_000);
  assertBalanced(res.glLines);
});

test('#69 Term Deposits TK 1281 calculates accrual, rollover capitalization, early withdrawal adjustment, and maturity', () => {
  const accrue = computeTermDepositAction({
    principalVnd: 365_000_000,
    annualRatePct: 6,
    startDate: '2026-01-01',
    actionDate: '2026-01-31',
    dayBase: 365,
    action: 'accrue_interest',
  });
  assert.equal(accrue.ok, true);
  assert.equal(accrue.elapsedDays, 30);
  assert.equal(accrue.totalInterestVnd, 1_800_000);
  assertBalanced(accrue.glLines);

  const early = computeTermDepositAction({
    principalVnd: 365_000_000,
    annualRatePct: 6,
    earlyRatePct: 0.2,
    startDate: '2026-01-01',
    actionDate: '2026-01-31',
    dayBase: 365,
    accruedInterestVnd: 1_800_000,
    action: 'early_withdraw',
  });
  assert.equal(early.ok, true);
  assert.equal(early.totalInterestVnd, 60_000);
  assertBalanced(early.glLines);

  const rollover = computeTermDepositAction({
    principalVnd: 365_000_000,
    annualRatePct: 6,
    startDate: '2026-01-01',
    actionDate: '2026-04-01',
    dayBase: 365,
    accruedInterestVnd: 1_800_000,
    action: 'rollover',
  });
  assert.equal(rollover.ok, true);
  assert.equal(rollover.nextPrincipalVnd, 365_000_000 + rollover.totalInterestVnd);
  assertBalanced(rollover.glLines);
});

test('#124-#126 Equity investment classification, shareholder-to-shareholder transfer (zero company cash GL), capital increase, and dividend 5% PIT', () => {
  assert.equal(classifyEquityInvestmentAccount(60).account, '221');
  assert.equal(classifyEquityInvestmentAccount(35).account, '222');
  assert.equal(classifyEquityInvestmentAccount(10).account, '2281');

  const jscTransfer = computeEquityCorporateAction({ eventType: 'shareholder_transfer', companyType: 'JSC', amountVnd: 100_000_000 });
  assert.equal(jscTransfer.impactsCompanyCash, false);
  assert.equal(jscTransfer.glLines.length, 0);
  assert.equal(jscTransfer.pitObligationVnd, 100_000);

  const llcTransfer = computeEquityCorporateAction({ eventType: 'shareholder_transfer', companyType: 'LLC', amountVnd: 150_000_000, costBasisVnd: 100_000_000 });
  assert.equal(llcTransfer.pitObligationVnd, 10_000_000);

  const capInc = computeEquityCorporateAction({ eventType: 'capital_increase', amountVnd: 120_000_000, parValueVnd: 100_000_000 });
  assertBalanced(capInc.glLines);
  assert.ok(capInc.glLines.some((l) => l.account === '4112' && l.credit === 20_000_000));

  const div = computeEquityCorporateAction({ eventType: 'dividend_distribution', amountVnd: 50_000_000, isIndividualRecipient: true });
  assert.equal(div.pitObligationVnd, 2_500_000);
  assert.equal(div.netPayableVnd, 47_500_000);
  assertBalanced(div.glLines);
});

test('#98-#99 RMA uneven-price exchange produces balanced GL for both up-trade and down-trade', () => {
  const up = computeUnevenRmaExchange({ originalPriceVnd: 10_000_000, replacementPriceVnd: 15_000_000, vatRatePct: 10, replacementCostVnd: 12_000_000, returnedResidualCostVnd: 7_000_000 });
  assert.equal(up.direction, 'customer_pays_more');
  assert.equal(up.grossDeltaVnd, 5_500_000);
  assertBalanced(up.glLines);

  const down = computeUnevenRmaExchange({ originalPriceVnd: 15_000_000, replacementPriceVnd: 10_000_000, vatRatePct: 10 });
  assert.equal(down.direction, 'refund_customer');
  assert.equal(down.grossDeltaVnd, -5_500_000);
  assertBalanced(down.glLines);
});

test('#105-#106 Security deposits/escrow TK 244/344 never post to 511 and require decision ref for forfeit', () => {
  const recv = buildDepositEscrowEntry({ direction: 'received_344', action: 'create', amountVnd: 50_000_000, remainingBalanceVnd: 0 });
  assert.equal(recv.ok, true);
  assert.ok(!recv.glLines.some((l) => l.account.startsWith('511')));
  assertBalanced(recv.glLines);

  const badForfeit = buildDepositEscrowEntry({ direction: 'received_344', action: 'forfeit', amountVnd: 10_000_000, remainingBalanceVnd: 50_000_000, decisionReference: '' });
  assert.equal(badForfeit.ok, false);

  const okForfeit = buildDepositEscrowEntry({ direction: 'received_344', action: 'forfeit', amountVnd: 10_000_000, remainingBalanceVnd: 50_000_000, decisionReference: 'BB-VP-01' });
  assert.equal(okForfeit.ok, true);
  assert.equal(okForfeit.nextRemainingBalanceVnd, 40_000_000);
  assertBalanced(okForfeit.glLines);
});

test('#111 CIP TK 241 requires acceptance minutes and capitalizes >=30M to TK 211 (with asset card) or <30M to TK 242', () => {
  const missingMin = computeCip241Capitalization({ projectCode: 'XDCB-01', projectName: 'Phòng máy', accumulatedCostVnd: 50_000_000, acceptanceMinutesNo: '', acceptanceDate: '2026-09-01' });
  assert.equal(missingMin.ok, false);

  const cap211 = computeCip241Capitalization({ projectCode: 'XDCB-01', projectName: 'Phòng máy', accumulatedCostVnd: 50_000_000, acceptanceMinutesNo: 'BBNT-01', acceptanceDate: '2026-09-01' });
  assert.equal(cap211.ok, true);
  assert.equal(cap211.targetAccount, '211');
  assert.ok(cap211.assetCard);
  assertBalanced(cap211.glLines);

  const cap242 = computeCip241Capitalization({ projectCode: 'XDCB-02', projectName: 'Vách ngăn', accumulatedCostVnd: 20_000_000, acceptanceMinutesNo: 'BBNT-02', acceptanceDate: '2026-09-01' });
  assert.equal(cap242.targetAccount, '242');
  assert.equal(cap242.assetCard, null);
  assertBalanced(cap242.glLines);
});

test('#115-#116 Warranty provision TK 3521 avoids double-expensing and Investment provision TK 2292 follows TT 48/2019', () => {
  const w = computeWarrantyProvision3521({ estimatedWarrantyLiabilityVnd: 15_000_000, openingBalance3521Vnd: 20_000_000, actualWarrantyUsedVnd: 12_000_000 });
  assert.equal(w.usedFromProvisionVnd, 12_000_000);
  assert.equal(w.excessActualExpenseVnd, 0);
  assert.equal(w.deltaVnd, 7_000_000);
  assertBalanced(w.glLines);

  const inv = computeInvestmentProvision2292({ investmentCostVnd: 100_000_000, ownershipPct: 40, investeeActualEquityVnd: 200_000_000, existingProvision2292Vnd: 5_000_000 });
  assert.equal(inv.recoverableValueVnd, 80_000_000);
  assert.equal(inv.requiredProvision2292Vnd, 20_000_000);
  assert.equal(inv.deltaVnd, 15_000_000);
  assertBalanced(inv.glLines);
});

test('#117-#120 Special vouchers flag admin penalty as B4_NON_DEDUCTIBLE and handle qualified sponsorship', () => {
  const adminPen = buildSpecialVoucherEntry({ voucherType: 'admin_penalty', amountVnd: 5_000_000, decisionReference: 'QD-XP-01' });
  assert.equal(adminPen.ok, true);
  assert.equal(adminPen.citNonDeductible, true);
  assert.equal(adminPen.taxAdjustmentTag, 'B4_NON_DEDUCTIBLE');
  assertBalanced(adminPen.glLines);

  const sponsor = buildSpecialVoucherEntry({ voucherType: 'sponsorship_gift', amountVnd: 10_000_000, vatVnd: 1_000_000, decisionReference: 'HD-TT-01', qualifiedSponsorship: true });
  assert.equal(sponsor.ok, true);
  assert.equal(sponsor.citNonDeductible, false);
  assertBalanced(sponsor.glLines);
});

test('#121-#123 Related-Party 30% EBITDA cap (ND 132/2020 & ND 20/2025), Two-Sided IC Reconciliation, and Consolidation NCI/Goodwill', () => {
  const rpt = computeRelatedPartyEbitdaCap({
    totalRevenueVnd: 40_000_000_000,
    totalRelatedPartyTxVnd: 10_000_000_000,
    operatingProfitVnd: 500_000_000,
    interestExpenseVnd: 400_000_000,
    depositInterestIncomeVnd: 50_000_000,
    depreciationVnd: 150_000_000,
  });
  assert.equal(rpt.exemptFromTpDocumentation, true);
  assert.equal(rpt.netInterestVnd, 350_000_000);
  assert.equal(rpt.ebitdaVnd, 1_000_000_000);
  assert.equal(rpt.deductibleCap30PctVnd, 300_000_000);
  assert.equal(rpt.nonDeductibleCurrentYearVnd, 50_000_000);

  const ic = reconcileIntercompanyPairs([
    { id: '1', sellerEntity: 'HQ', buyerEntity: 'CN1', sellerBookedVnd: 100_000_000, buyerBookedVnd: 100_000_000 },
    { id: '2', sellerEntity: 'HQ', buyerEntity: 'CN2', sellerBookedVnd: 50_000_000, buyerBookedVnd: 45_000_000 },
  ]);
  assert.equal(ic.matchedCount, 1);
  assert.equal(ic.mismatchedCount, 1);

  const cons = computeConsolidationWithNciGoodwill({
    parentOwnershipPct: 80,
    considerationPaidVnd: 900_000_000,
    subsidiaryFairValueNetAssetsVnd: 1_000_000_000,
    subsidiaryProfitAfterTaxVnd: 200_000_000,
    unrealizedIntercompanyInventoryProfitVnd: 20_000_000,
    goodwillAmortizationYears: 10,
  });
  assert.equal(cons.goodwillVnd, 100_000_000);
  assert.equal(cons.annualGoodwillAmortizationVnd, 10_000_000);
  assert.equal(cons.nciProfitShareVnd, 36_000_000);
});

test('#127-#133 Deferred Tax VAS 17, Prior-Period Error VAS 29, Dissolution Checklist Gate, and Accounting Law 88/2015 Retention', () => {
  const dt = computeDeferredTaxVas17({ itemName: 'Dự phòng chưa được trừ', category: 'liability', carryingAmountVnd: 50_000_000, taxBaseVnd: 0, citRatePct: 20 });
  assert.equal(dt.targetDta243Vnd, 10_000_000);
  assertBalanced(dt.glLines);

  const err = buildPriorPeriodErrorVas29({ errorYear: 2025, isMaterial: true, impactAmountVnd: 12_000_000, impactDirection: 'decrease_profit', counterAccount: '3334', description: 'Bổ sung thuế TNDN 2025' });
  assert.equal(err.ok, true);
  assert.equal(err.preservesLockedPriorYearVouchers, true);
  assert.equal(err.requiresComparativeRestatement, true);
  assertBalanced(err.glLines);

  const blockedDissolution = evaluateComplianceDossierTransition({
    dossierType: 'dissolution',
    checklist: COMPLIANCE_REQUIRED_CHECKLIST.dissolution.map((t, i) => ({ title: t, done: i < 3 })),
    targetStatus: 'Đã giải thể',
  });
  assert.equal(blockedDissolution.ok, false);
  assert.equal(blockedDissolution.missingItems.length, 2);

  const okDissolution = evaluateComplianceDossierTransition({
    dossierType: 'dissolution',
    checklist: COMPLIANCE_REQUIRED_CHECKLIST.dissolution.map((t) => ({ title: t, done: true })),
    targetStatus: 'Đã giải thể',
  });
  assert.equal(okDissolution.ok, true);

  assert.equal(classifyArchiveRetention({ retentionClass: 'permanent', fiscalYearEndDate: '2020-12-31', referenceDate: '2099-01-01' }).canPurge, false);
  assert.equal(classifyArchiveRetention({ retentionClass: '10_years', fiscalYearEndDate: '2025-12-31', referenceDate: '2035-12-31' }).canPurge, false);
  assert.equal(classifyArchiveRetention({ retentionClass: '10_years', fiscalYearEndDate: '2025-12-31', referenceDate: '2036-01-01' }).canPurge, true);
  assert.equal(classifyArchiveRetention({ retentionClass: '5_years', fiscalYearEndDate: '2020-12-31', referenceDate: '2026-01-01' }).canPurge, true);
});
