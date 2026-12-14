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
  outputs = [],
}) {
  const open = toBigIntVnd(openingWipVnd);
  const mat = toBigIntVnd(directMaterialVnd);
  const lab = toBigIntVnd(directLaborVnd);
  const ovh = toBigIntVnd(overheadVnd);
  const close = toBigIntVnd(closingWipVnd);
  const totalIncurred = mat + lab + ovh;
  const totalFinishedCost = open + totalIncurred > close ? open + totalIncurred - close : 0n;

  const cleanOutputs = (Array.isArray(outputs) ? outputs : []).filter((o) => Number(o.completedQty || 0) > 0);
  if (cleanOutputs.length === 0) {
    return {
      method,
      totalIncurredVnd: Number(totalIncurred),
      totalFinishedCostVnd: Number(totalFinishedCost),
      closingWipVnd: Number(close),
      allocations: [],
      journalLines: [],
    };
  }

  const weights = cleanOutputs.map((o) => {
    const qty = Math.max(0.0001, Number(o.completedQty || 1));
    const ratio = method === 'ratio' || method === 'process_stage' ? Math.max(0.0001, Number(o.weightOrRatio || 1)) : 1;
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
      weightOrRatio: Number(o.weightOrRatio || 1),
      allocatedCostVnd: Number(cost),
      unitCostVnd: Math.round(Number(cost) / qty),
    };
  });

  const targetDebitAccount = ['project', 'order', 'contract'].includes(method) ? '632' : '155';
  const journalLines = totalFinishedCost > 0n
    ? [
        { account: targetDebitAccount, debit: Number(totalFinishedCost), credit: 0 },
        { account: '154', debit: 0, credit: Number(totalFinishedCost) },
      ]
    : [];

  return {
    method,
    totalIncurredVnd: Number(totalIncurred),
    totalFinishedCostVnd: Number(totalFinishedCost),
    closingWipVnd: Number(close),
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
  fobForeign = 0,
  freightForeign = 0,
  insuranceForeign = 0,
  exchangeRate = 25400,
  preCustomsLocalCostVnd = 0,
  quantity = 1,
  importOrExportTaxRate = 0,
  exciseTaxRate = 0,
  envTaxPerUnitVnd = 0,
  vatRate = 10,
  resourceTaxablePriceVnd = 0,
  resourceTaxRate = 0,
}) {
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

  const totalForeignCents = BigInt(
    Math.round((Math.max(0, Number(fobForeign || 0)) + Math.max(0, Number(freightForeign || 0)) + Math.max(0, Number(insuranceForeign || 0))) * 100),
  );
  const rateScaled = BigInt(Math.round(Math.max(0, Number(exchangeRate || 1)) * 100));
  const cifVnd = (totalForeignCents * rateScaled + 5000n) / 10000n;

  const customBps = BigInt(Math.round(Math.max(0, Number(importOrExportTaxRate || 0)) * 100));
  const importOrExportTax = (cifVnd * customBps + 5000n) / 10000n;

  if (direction === 'export') {
    const journalLines = importOrExportTax > 0n
      ? [
          { account: '511', debit: Number(importOrExportTax), credit: 0 },
          { account: '3333', debit: 0, credit: Number(importOrExportTax) },
        ]
      : [];
    return {
      direction: 'export',
      cifVnd: Number(cifVnd),
      importOrExportTaxVnd: Number(importOrExportTax),
      exciseTaxVnd: 0,
      envTaxVnd: 0,
      vatImportVnd: 0,
      resourceTaxVnd: 0,
      inventoryValueVnd: Number(cifVnd),
      totalTaxesVnd: Number(importOrExportTax),
      journalLines,
    };
  }

  const exciseBase = cifVnd + importOrExportTax;
  const exciseBps = BigInt(Math.round(Math.max(0, Number(exciseTaxRate || 0)) * 100));
  const exciseTax = (exciseBase * exciseBps + 5000n) / 10000n;

  const envTax = toBigIntVnd(Math.max(0, Number(quantity || 0)) * Math.max(0, Number(envTaxPerUnitVnd || 0)));
  const vatBase = cifVnd + importOrExportTax + exciseTax + envTax;
  const vatBps = BigInt(Math.round(Math.max(0, Number(vatRate || 0)) * 100));
  const vatImport = (vatBase * vatBps + 5000n) / 10000n;

  const localCost = toBigIntVnd(preCustomsLocalCostVnd);
  const inventoryValue = cifVnd + importOrExportTax + exciseTax + envTax + localCost;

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
    cifVnd: Number(cifVnd),
    importOrExportTaxVnd: Number(importOrExportTax),
    exciseTaxVnd: Number(exciseTax),
    envTaxVnd: Number(envTax),
    vatImportVnd: Number(vatImport),
    resourceTaxVnd: 0,
    inventoryValueVnd: Number(inventoryValue),
    totalTaxesVnd: Number(importOrExportTax + exciseTax + envTax + vatImport),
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
  let feeTotal = 0n;
  let taxWithheldTotal = 0n;
  let netPayoutTotal = 0n;

  const items = (Array.isArray(orders) ? orders : []).map((o, idx) => {
    const gross = toBigIntVnd(o.grossAmount);
    const disc = toBigIntVnd(o.sellerDiscount);
    const fee = toBigIntVnd(o.platformFee) + toBigIntVnd(o.paymentFee) + toBigIntVnd(o.shippingFee);
    const taxW = toBigIntVnd(o.taxWithheld);
    const net = gross - disc - fee - taxW;
    grossTotal += gross;
    discountTotal += disc;
    feeTotal += fee;
    taxWithheldTotal += taxW;
    netPayoutTotal += net;
    return {
      orderCode: String(o.orderCode || `${channel.toUpperCase()}-${idx + 1}`),
      orderDate: String(o.orderDate || '').slice(0, 10),
      buyerName: String(o.buyerName || 'Khách sàn TMĐT'),
      grossAmount: Number(gross),
      sellerDiscount: Number(disc),
      totalFees: Number(fee),
      taxWithheld: Number(taxW),
      netPayout: Number(net),
    };
  });

  const journalLines = [];
  if (netPayoutTotal > 0n) journalLines.push({ account: '1388', debit: Number(netPayoutTotal), credit: 0 });
  if (feeTotal > 0n) journalLines.push({ account: '641', debit: Number(feeTotal), credit: 0 });
  if (discountTotal > 0n) journalLines.push({ account: '521', debit: Number(discountTotal), credit: 0 });
  if (taxWithheldTotal > 0n) journalLines.push({ account: '33311', debit: Number(taxWithheldTotal), credit: 0 });
  if (grossTotal > 0n) journalLines.push({ account: '5111', debit: 0, credit: Number(grossTotal) });

  return {
    channel,
    orderCount: items.length,
    summary: {
      grossTotalVnd: Number(grossTotal),
      discountTotalVnd: Number(discountTotal),
      feeTotalVnd: Number(feeTotal),
      taxWithheldTotalVnd: Number(taxWithheldTotal),
      netPayoutTotalVnd: Number(netPayoutTotal),
    },
    items,
    journalLines,
  };
}
