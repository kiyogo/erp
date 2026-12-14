// Phase 18 (P3) pure accounting engine:
// 1. 6-Method Manufacturing & Project Costing (Gian don, He so/Ty le, Phan buoc, Cong trinh, Don hang, Hop dong) in exact BigInt.
// 2. Import/Export Customs Taxes (FOB/CIF, Import Tax 3333, Excise TTDB 3332, Env BVMT 33381, Import VAT 33312, Resource Tax 3336).
// 3. Multi-Branch Expense Allocation & Consolidated Financial Report (with inter-branch eliminations).
// 4. E-Commerce Marketplace Settlement Reconciliation (Shopee & TikTok Shop -> 511 / 641 / 1388).

const toBigIntVnd = (n) => BigInt(Math.round(Number(n || 0)));

export const COSTING_SIX_METHODS = [
  { key: 'simple', label: '1. Sản xuất liên tục - Giản đơn' },
  { key: 'ratio', label: '2. Sản xuất liên tục - Hệ số và Tỷ lệ' },
  { key: 'process_stage', label: '3. Sản xuất liên tục - Phân bước' },
  { key: 'project', label: '4. Giá thành Công trình và Dự án' },
  { key: 'order', label: '5. Giá thành Đơn đặt hàng' },
  { key: 'contract', label: '6. Giá thành Hợp đồng' },
];

export const DEFAULT_CUSTOM_FIELDS_CONFIG = [
  { index: 1, key: 'customText1', label: 'Trường mở rộng 1', type: 'text', enabled: true },
  { index: 2, key: 'customText2', label: 'Trường mở rộng 2', type: 'text', enabled: true },
  { index: 3, key: 'customText3', label: 'Trường mở rộng 3', type: 'text', enabled: false },
  { index: 4, key: 'customText4', label: 'Trường mở rộng 4', type: 'text', enabled: false },
  { index: 5, key: 'customText5', label: 'Trường mở rộng 5', type: 'text', enabled: false },
  { index: 6, key: 'customAmount1', label: 'Trường số tiền mở rộng 6', type: 'currency', enabled: true },
  { index: 7, key: 'customAmount2', label: 'Trường số tiền mở rộng 7', type: 'currency', enabled: false },
  { index: 8, key: 'customAmount3', label: 'Trường số tiền mở rộng 8', type: 'currency', enabled: false },
  { index: 9, key: 'customAmount4', label: 'Trường số tiền mở rộng 9', type: 'currency', enabled: false },
  { index: 10, key: 'customAmount5', label: 'Trường số tiền mở rộng 10', type: 'currency', enabled: false },
];

export function computeSixMethodCosting({
  method = 'simple',
  openingWipVnd = 0,
  directMaterialVnd = 0,
  directLaborVnd = 0,
  overheadVnd = 0,
  closingWipVnd = 0,
  scrapRecoveryVnd = 0,
  abnormalWasteVnd = 0,
  outputs = [],
}) {
  const open = toBigIntVnd(openingWipVnd);
  const mat = toBigIntVnd(directMaterialVnd);
  const lab = toBigIntVnd(directLaborVnd);
  const ovh = toBigIntVnd(overheadVnd);
  const close = toBigIntVnd(closingWipVnd);
  const scrap = toBigIntVnd(Math.max(0, Number(scrapRecoveryVnd || 0)));
  const abnormal = toBigIntVnd(Math.max(0, Number(abnormalWasteVnd || 0)));
  const totalIncurred = mat + lab + ovh;
  const grossDeduct = close + scrap + abnormal;
  const totalFinishedCost = open + totalIncurred > grossDeduct ? open + totalIncurred - grossDeduct : 0n;

  const cleanOutputs = (Array.isArray(outputs) ? outputs : []).filter((o) => Number(o.completedQty || 0) > 0);
  if (cleanOutputs.length === 0) {
    const fallbackJournal = [];
    if (scrap > 0n) fallbackJournal.push({ account: '152', debit: Number(scrap), credit: 0 });
    if (abnormal > 0n) fallbackJournal.push({ account: '632', debit: Number(abnormal), credit: 0 });
    if (scrap + abnormal > 0n) fallbackJournal.push({ account: '154', debit: 0, credit: Number(scrap + abnormal) });
    return {
      method,
      totalIncurredVnd: Number(totalIncurred),
      totalFinishedCostVnd: 0,
      closingWipVnd: Number(open + totalIncurred > scrap + abnormal ? open + totalIncurred - scrap - abnormal : 0n),
      scrapRecoveryVnd: Number(scrap),
      abnormalWasteVnd: Number(abnormal),
      allocations: [],
      journalLines: fallbackJournal,
    };
  }

  const weights = cleanOutputs.map((o) => {
    const qty = Math.max(0.0001, Number(o.completedQty || 1));
    const ratio = method === 'ratio' || method === 'process_stage'
      ? Math.max(0.0001, Number(o.weightOrRatio ?? o.coefficient ?? 1))
      : 1;
    return BigInt(Math.max(1, Math.round(qty * ratio * 1000)));
  });
  const totalWeight = weights.reduce((s, w) => s + w, 0n);

  let allocatedSum = 0n;
  const allocations = cleanOutputs.map((o, idx) => {
    const cost = idx === cleanOutputs.length - 1 ? totalFinishedCost - allocatedSum : (totalFinishedCost * weights[idx]) / totalWeight;
    allocatedSum += cost;
    const qty = Math.max(0.0001, Number(o.completedQty || 1));
    return {
      code: String(o.code || `TP-${idx + 1}`),
      name: String(o.name || `Thành phẩm ${idx + 1}`),
      completedQty: qty,
      weightOrRatio: Number(o.weightOrRatio ?? o.coefficient ?? 1),
      allocatedCostVnd: Number(cost),
      unitCostVnd: Math.round(Number(cost) / qty),
    };
  });

  const targetDebitAccount = ['project', 'order', 'contract'].includes(method) ? '632' : '155';
  const totalCredit154 = totalFinishedCost + scrap + abnormal;
  const journalLines = [];
  if (totalFinishedCost > 0n) {
    journalLines.push({ account: targetDebitAccount, debit: Number(totalFinishedCost), credit: 0 });
  }
  if (scrap > 0n) {
    journalLines.push({ account: '152', debit: Number(scrap), credit: 0 });
  }
  if (abnormal > 0n) {
    journalLines.push({ account: '632', debit: Number(abnormal), credit: 0 });
  }
  if (totalCredit154 > 0n) {
    journalLines.push({ account: '154', debit: 0, credit: Number(totalCredit154) });
  }

  return {
    method,
    totalIncurredVnd: Number(totalIncurred),
    totalFinishedCostVnd: Number(totalFinishedCost),
    closingWipVnd: Number(close),
    scrapRecoveryVnd: Number(scrap),
    abnormalWasteVnd: Number(abnormal),
    targetDebitAccount,
    allocations,
    journalLines,
  };
}

/**
 * Exact BigInt Import / Export / Resource Customs Tax waterfall:
 * CIF = (FOB + Freight + Insurance) * ExchangeRate
 * Import Tax (3333) = CIF * importTaxRate%
 * Excise Tax TTDB (3332) = (CIF + Import Tax) * exciseTaxRate%
 * Env Tax BVMT (33381) = quantity * envTaxPerUnit
 * Import VAT (33312) = (CIF + Import Tax + Excise + Env) * vatRate%
 * Inventory Value (156/152) = CIF + Import Tax + Excise + Env + preCustomsLocalCost
 */
export function computeImportExportCustomsTaxes({
  direction = 'import',
  incoterm = 'FOB',
  freightIncludedInCif = false,
  fobForeign = 0,
  freightForeign = 0,
  insuranceForeign = 0,
  exchangeRate = 25400,
  preCustomsLocalCostVnd = 0,
  quantity = 1,
  importOrExportTaxRate,
  importExportTaxRatePct,
  exciseTaxRate,
  exciseTaxRatePct,
  envTaxPerUnitVnd = 0,
  vatRate,
  vatRatePct,
  exportEvidenceVerified = true,
  hasCertificateOfOrigin = true,
  resourceTaxablePriceVnd = 0,
  resourceTaxRate = 0,
}) {
  const effectiveCustomsRate = importOrExportTaxRate ?? importExportTaxRatePct ?? 0;
  const effectiveExciseRate = exciseTaxRate ?? exciseTaxRatePct ?? 0;
  const effectiveVatRate = vatRate ?? vatRatePct ?? 10;
  if (direction === 'resource') {
    const qtyScaled = BigInt(Math.round(Math.max(0, Number(quantity || 0)) * 100));
    const price = toBigIntVnd(resourceTaxablePriceVnd);
    const rateBps = BigInt(Math.round(Math.max(0, Number(resourceTaxRate || 0)) * 100));
    const taxableValue = (qtyScaled * price + 50n) / 100n;
    const resourceTax = (taxableValue * rateBps + 5000n) / 10000n;
    return {
      direction: 'resource',
      cifVnd: Number(taxableValue),
      importOrExportTaxVnd: 0,
      exciseTaxVnd: 0,
      envTaxVnd: 0,
      vatImportVnd: 0,
      resourceTaxVnd: Number(resourceTax),
      inventoryValueVnd: Number(taxableValue),
      totalTaxesVnd: Number(resourceTax),
      journalLines: resourceTax > 0n
        ? [
            { account: '627', debit: Number(resourceTax), credit: 0 },
            { account: '3336', debit: 0, credit: Number(resourceTax) },
          ]
        : [],
    };
  }

  const normalizedIncoterm = String(incoterm || 'FOB').trim().toUpperCase();
  const skipExtraFreightInsurance = Boolean(freightIncludedInCif) || normalizedIncoterm === 'CIF' || normalizedIncoterm === 'CIP';
  const totalForeignCents = BigInt(
    Math.round(
      (
        Math.max(0, Number(fobForeign || 0))
        + (skipExtraFreightInsurance ? 0 : Math.max(0, Number(freightForeign || 0)) + Math.max(0, Number(insuranceForeign || 0)))
      ) * 100,
    ),
  );
  const rateScaled = BigInt(Math.round(Math.max(0, Number(exchangeRate || 1)) * 100));
  const cifVnd = (totalForeignCents * rateScaled + 5000n) / 10000n;

  const customBps = BigInt(Math.round(Math.max(0, Number(effectiveCustomsRate || 0)) * 100));
  const importOrExportTax = (cifVnd * customBps + 5000n) / 10000n;

  if (direction === 'export') {
    const warnings = [];
    if (!exportEvidenceVerified) {
      warnings.push('Thiếu hồ sơ chứng minh xuất khẩu (tờ khai thông quan, vận đơn, chứng từ thanh toán không dùng tiền mặt): chưa đủ căn cứ áp thuế suất GTGT 0%.');
    }
    const journalLines = importOrExportTax > 0n
      ? [
          { account: '511', debit: Number(importOrExportTax), credit: 0 },
          { account: '3333', debit: 0, credit: Number(importOrExportTax) },
        ]
      : [];
    return {
      direction: 'export',
      incoterm: normalizedIncoterm,
      cifVnd: Number(cifVnd),
      importOrExportTaxVnd: Number(importOrExportTax),
      exciseTaxVnd: 0,
      envTaxVnd: 0,
      vatImportVnd: 0,
      exportZeroVatEligible: Boolean(exportEvidenceVerified),
      resourceTaxVnd: 0,
      inventoryValueVnd: Number(cifVnd),
      totalTaxesVnd: Number(importOrExportTax),
      warnings,
      journalLines,
    };
  }

  const exciseBase = cifVnd + importOrExportTax;
  const exciseBps = BigInt(Math.round(Math.max(0, Number(effectiveExciseRate || 0)) * 100));
  const exciseTax = (exciseBase * exciseBps + 5000n) / 10000n;

  const envTax = toBigIntVnd(Math.max(0, Number(quantity || 0)) * Math.max(0, Number(envTaxPerUnitVnd || 0)));
  const vatBase = cifVnd + importOrExportTax + exciseTax + envTax;
  const vatBps = BigInt(Math.round(Math.max(0, Number(effectiveVatRate || 0)) * 100));
  const vatImport = (vatBase * vatBps + 5000n) / 10000n;

  const localCost = toBigIntVnd(preCustomsLocalCostVnd);
  const inventoryValue = cifVnd + importOrExportTax + exciseTax + envTax + localCost;
  const warnings = [];
  if (!hasCertificateOfOrigin) {
    warnings.push('Chưa có chứng nhận xuất xứ (C/O): áp thuế suất nhập khẩu thông thường/MFN, chưa được áp thuế ưu đãi đặc biệt.');
  }

  const journalLines = [];
  if (inventoryValue > 0n) {
    journalLines.push({ account: '1561', debit: Number(inventoryValue), credit: 0 });
    if (cifVnd + localCost > 0n) journalLines.push({ account: '331', debit: 0, credit: Number(cifVnd + localCost) });
    if (importOrExportTax > 0n) journalLines.push({ account: '3333', debit: 0, credit: Number(importOrExportTax) });
    if (exciseTax > 0n) journalLines.push({ account: '3332', debit: 0, credit: Number(exciseTax) });
    if (envTax > 0n) journalLines.push({ account: '33381', debit: 0, credit: Number(envTax) });
  }
  if (vatImport > 0n) {
    journalLines.push({ account: '1331', debit: Number(vatImport), credit: 0 });
    journalLines.push({ account: '33312', debit: 0, credit: Number(vatImport) });
  }

  return {
    direction: 'import',
    incoterm: normalizedIncoterm,
    freightIncludedInCif: skipExtraFreightInsurance,
    hasCertificateOfOrigin: Boolean(hasCertificateOfOrigin),
    cifVnd: Number(cifVnd),
    importOrExportTaxVnd: Number(importOrExportTax),
    exciseTaxVnd: Number(exciseTax),
    envTaxVnd: Number(envTax),
    vatImportVnd: Number(vatImport),
    resourceTaxVnd: 0,
    inventoryValueVnd: Number(inventoryValue),
    totalTaxesVnd: Number(importOrExportTax + exciseTax + envTax + vatImport),
    warnings,
    journalLines,
  };
}

export function allocateSharedCostToBranches({ totalAmountVnd, branches = [] }) {
  const total = toBigIntVnd(totalAmountVnd);
  const valid = (Array.isArray(branches) ? branches : []).filter((b) => Number(b.weight || 0) > 0);
  if (total <= 0n || valid.length === 0) return { totalAmountVnd: Number(total), items: [] };
  const weights = valid.map((b) => BigInt(Math.max(1, Math.round(Number(b.weight) * 1000))));
  const sumW = weights.reduce((s, w) => s + w, 0n);
  let distributed = 0n;
  const items = valid.map((b, idx) => {
    const share = idx === valid.length - 1 ? total - distributed : (total * weights[idx]) / sumW;
    distributed += share;
    return {
      branchCode: String(b.branchCode || b.code || `CN-${idx + 1}`),
      branchName: String(b.branchName || b.name || ''),
      weight: Number(b.weight),
      ratioPct: Math.round((Number(weights[idx]) * 10000) / Number(sumW)) / 100,
      allocatedAmountVnd: Number(share),
    };
  });
  return { totalAmountVnd: Number(total), items };
}

export function reconcileEcommerceSettlement({ channel = 'Shopee', orders = [] }) {
  let grossTotal = 0n;
  let discountTotal = 0n;
  let platformVoucherTotal = 0n;
  let refundTotal = 0n;
  let platformFeeTotal = 0n;
  let paymentFeeTotal = 0n;
  let shippingFeeTotal = 0n;
  let feeTotal = 0n;
  let taxWithheldTotal = 0n;
  let netPayoutTotal = 0n;

  const items = (Array.isArray(orders) ? orders : []).map((o, idx) => {
    const gross = toBigIntVnd(o.grossAmount);
    const disc = toBigIntVnd(o.sellerDiscount);
    const platVoucher = toBigIntVnd(o.platformVoucher);
    const refund = toBigIntVnd(o.refundAmount);
    const pFee = toBigIntVnd(o.platformFee);
    const payFee = toBigIntVnd(o.paymentFee);
    const shipFee = toBigIntVnd(o.shippingFee);
    const fee = pFee + payFee + shipFee;
    const taxW = toBigIntVnd(o.taxWithheld);
    // Platform-funded voucher is reimbursed by platform (does not reduce seller's receivable);
    // sellerDiscount and partial refund reduce seller's net payout.
    const net = gross - disc - refund - fee - taxW;
    grossTotal += gross;
    discountTotal += disc;
    platformVoucherTotal += platVoucher;
    refundTotal += refund;
    platformFeeTotal += pFee;
    paymentFeeTotal += payFee;
    shippingFeeTotal += shipFee;
    feeTotal += fee;
    taxWithheldTotal += taxW;
    netPayoutTotal += net;
    return {
      orderCode: String(o.orderCode || `${channel.toUpperCase()}-${idx + 1}`),
      trackingCode: String(o.trackingCode || ''),
      orderDate: String(o.orderDate || '').slice(0, 10),
      buyerName: String(o.buyerName || 'Khách sàn TMĐT'),
      grossAmount: Number(gross),
      sellerDiscount: Number(disc),
      platformVoucher: Number(platVoucher),
      refundAmount: Number(refund),
      platformFee: Number(pFee),
      paymentFee: Number(payFee),
      shippingFee: Number(shipFee),
      totalFees: Number(fee),
      taxWithheld: Number(taxW),
      netPayout: Number(net),
    };
  });

  const journalLines = [];
  if (netPayoutTotal > 0n) journalLines.push({ account: '1388', debit: Number(netPayoutTotal), credit: 0 });
  else if (netPayoutTotal < 0n) journalLines.push({ account: '3388', debit: 0, credit: Number(-netPayoutTotal) });
  if (feeTotal > 0n) journalLines.push({ account: '641', debit: Number(feeTotal), credit: 0 });
  if (discountTotal > 0n) journalLines.push({ account: '5211', debit: Number(discountTotal), credit: 0 });
  if (refundTotal > 0n) journalLines.push({ account: '5212', debit: Number(refundTotal), credit: 0 });
  if (taxWithheldTotal > 0n) journalLines.push({ account: '33311', debit: Number(taxWithheldTotal), credit: 0 });
  if (grossTotal > 0n) journalLines.push({ account: '5111', debit: 0, credit: Number(grossTotal) });

  return {
    channel,
    orderCount: items.length,
    summary: {
      grossTotalVnd: Number(grossTotal),
      discountTotalVnd: Number(discountTotal),
      platformVoucherTotalVnd: Number(platformVoucherTotal),
      refundTotalVnd: Number(refundTotal),
      platformFeeTotalVnd: Number(platformFeeTotal),
      paymentFeeTotalVnd: Number(paymentFeeTotal),
      shippingFeeTotalVnd: Number(shippingFeeTotal),
      feeTotalVnd: Number(feeTotal),
      taxWithheldTotalVnd: Number(taxWithheldTotal),
      netPayoutTotalVnd: Number(netPayoutTotal),
    },
    items,
    journalLines,
  };
}
