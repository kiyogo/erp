import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateSharedCostToBranches,
  computeImportExportCustomsTaxes,
  computeSixMethodCosting,
  reconcileEcommerceSettlement,
} from '../misaGapP3Engine.mjs';

test('computeSixMethodCosting distributes exact BigInt cost across finished goods with zero drift', () => {
  const res = computeSixMethodCosting({
    method: 'ratio',
    openingWipVnd: 10_000_000,
    directMaterialVnd: 50_000_000,
    directLaborVnd: 20_000_000,
    overheadVnd: 30_000_000,
    closingWipVnd: 10_000_000,
    outputs: [
      { code: 'SP1', name: 'Sản phẩm A', completedQty: 100, weightOrRatio: 1 },
      { code: 'SP2', name: 'Sản phẩm B', completedQty: 100, weightOrRatio: 2 },
    ],
  });
  assert.equal(res.totalFinishedCostVnd, 100_000_000);
  assert.equal(
    res.allocations.reduce((s, a) => s + a.allocatedCostVnd, 0),
    100_000_000,
  );
  assert.equal(res.journalLines[0].account, '155');
  assert.equal(res.journalLines[1].account, '154');
});

test('computeImportExportCustomsTaxes computes CIF, import tax, excise TTDB, env BVMT and import VAT balanced', () => {
  const res = computeImportExportCustomsTaxes({
    direction: 'import',
    fobForeign: 1000,
    freightForeign: 100,
    insuranceForeign: 0,
    exchangeRate: 25000,
    importOrExportTaxRate: 10,
    exciseTaxRate: 20,
    envTaxPerUnitVnd: 1000,
    quantity: 100,
    vatRate: 10,
  });
  // CIF = 1100 * 25000 = 27,500,000
  // Import tax 10% = 2,750,000
  // Excise 20% of 30,250,000 = 6,050,000
  // Env = 100,000
  // VAT 10% of 36,400,000 = 3,640,000
  assert.equal(res.cifVnd, 27_500_000);
  assert.equal(res.importOrExportTaxVnd, 2_750_000);
  assert.equal(res.exciseTaxVnd, 6_050_000);
  assert.equal(res.envTaxVnd, 100_000);
  assert.equal(res.vatImportVnd, 3_640_000);
  const sumDr = res.journalLines.reduce((s, l) => s + l.debit, 0);
  const sumCr = res.journalLines.reduce((s, l) => s + l.credit, 0);
  assert.equal(sumDr, sumCr);
});

test('allocateSharedCostToBranches and reconcileEcommerceSettlement balance exactly', () => {
  const alloc = allocateSharedCostToBranches({
    totalAmountVnd: 10_000_000,
    branches: [
      { branchCode: 'HN', branchName: 'Chi nhánh Hà Nội', weight: 1 },
      { branchCode: 'HCM', branchName: 'Chi nhánh TP.HCM', weight: 2 },
    ],
  });
  assert.equal(alloc.items.reduce((s, i) => s + i.allocatedAmountVnd, 0), 10_000_000);

  const ecom = reconcileEcommerceSettlement({
    channel: 'Shopee',
    orders: [
      { orderCode: 'SHP01', orderDate: '2026-12-10', grossAmount: 1_000_000, sellerDiscount: 50_000, platformFee: 80_000, paymentFee: 20_000, shippingFee: 0, taxWithheld: 15_000 },
    ],
  });
  assert.equal(ecom.summary.netPayoutTotalVnd, 835_000);
  const dr = ecom.journalLines.reduce((s, l) => s + l.debit, 0);
  const cr = ecom.journalLines.reduce((s, l) => s + l.credit, 0);
  assert.equal(dr, cr);
});
