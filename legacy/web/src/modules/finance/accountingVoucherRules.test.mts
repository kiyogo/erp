import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocatePurchaseFreightCosts,
  computeSubLedgerReconciliation,
  evaluateNonCashVatRule,
  suggestPurchaseVoucherAccounts,
  suggestSaleVoucherAccounts,
  validateOpeningBalanceLines,
} from './accountingVoucherRules.mts';

test('evaluateNonCashVatRule enforces 5M VND non-cash threshold from 2025-07-01 and 20M prior', () => {
  const cashAfter = evaluateNonCashVatRule({
    totalAmount: 5_000_000,
    vatAmount: 370_370,
    paymentMode: 'immediate',
    paymentChannel: 'cash',
    documentDate: '2026-12-08',
  });
  assert.equal(cashAfter.threshold, 5_000_000);
  assert.equal(cashAfter.eligible, false);
  assert.equal(cashAfter.requiresBankProof, true);
  assert.match(cashAfter.warning, /48\/2024\/QH15/);

  const bankAfter = evaluateNonCashVatRule({
    totalAmount: 5_000_000,
    vatAmount: 370_370,
    paymentMode: 'immediate',
    paymentChannel: 'bank',
    documentDate: '2026-12-08',
  });
  assert.equal(bankAfter.eligible, true);
  assert.equal(bankAfter.warning, '');

  const cashPrior = evaluateNonCashVatRule({
    totalAmount: 10_000_000,
    vatAmount: 800_000,
    paymentMode: 'immediate',
    paymentChannel: 'cash',
    documentDate: '2025-06-30',
  });
  assert.equal(cashPrior.threshold, 20_000_000);
  assert.equal(cashPrior.eligible, true);
});

test('suggestSaleVoucherAccounts produces balanced double-entry lines for revenue, VAT and COGS', () => {
  const res = suggestSaleVoucherAccounts({
    mode: 'domestic_goods',
    paymentMode: 'immediate',
    paymentChannel: 'bank',
    netAmount: 10_000_000,
    vatAmount: 800_000,
    includeStockOut: true,
    estimatedCogs: 6_500_000,
  });
  assert.equal(res.balanced, true);
  assert.equal(res.totalDebit, 17_300_000);
  assert.equal(res.totalCredit, 17_300_000);
  assert.deepEqual(
    res.lines.map((l) => l.account),
    ['1121', '5111', '33311', '632', '1561'],
  );
});

test('suggestPurchaseVoucherAccounts capitalizes non-deductible VAT and allocates freight to 1562', () => {
  const nonDeductible = suggestPurchaseVoucherAccounts({
    mode: 'domestic_stock',
    paymentMode: 'immediate',
    paymentChannel: 'cash',
    netAmount: 6_000_000,
    vatAmount: 480_000,
    freightCost: 200_000,
    vatDeductible: false,
  });
  assert.equal(nonDeductible.balanced, true);
  assert.equal(nonDeductible.totalDebit, 6_680_000);
  assert.equal(nonDeductible.lines.some((l) => l.account === '1331'), false);
  assert.equal(nonDeductible.lines.find((l) => l.account === '1561')?.debit, 6_480_000);
  assert.equal(nonDeductible.lines.find((l) => l.account === '1562')?.debit, 200_000);
});

test('allocatePurchaseFreightCosts distributes exact VND sum with zero rounding drift', () => {
  const allocated = allocatePurchaseFreightCosts(
    [
      { id: '1', name: 'Server A', amount: 10_000_000 },
      { id: '2', name: 'Server B', amount: 10_000_000 },
      { id: '3', name: 'Server C', amount: 10_000_000 },
    ],
    100_000,
  );
  assert.equal(allocated.reduce((s, r) => s + r.allocatedFreight, 0), 100_000);
  assert.equal(allocated[0].allocatedFreight, 33_333);
  assert.equal(allocated[2].allocatedFreight, 33_334);
});

test('validateOpeningBalanceLines rejects unbalanced entries and accepts balanced opening entry', () => {
  const bad = validateOpeningBalanceLines(
    [
      { account: '1121', debit: 100_000_000, credit: 0 },
      { account: '4111', debit: 0, credit: 90_000_000 },
    ],
    2026,
    '2026-01-01',
  );
  assert.equal(bad.valid, false);
  assert.equal(bad.diff, 10_000_000);

  const ok = validateOpeningBalanceLines(
    [
      { account: '1121', debit: 100_000_000, credit: 0 },
      { account: '4111', debit: 0, credit: 100_000_000 },
    ],
    2026,
    '2026-01-01',
  );
  assert.equal(ok.valid, true);
  assert.equal(ok.payload?.voucherCode, 'SDDK-2026');
});

test('computeSubLedgerReconciliation detects exact matches and mismatches against GL', () => {
  const items = computeSubLedgerReconciliation({
    glEntries: [
      {
        status: 'Đã ghi sổ cái',
        lines: [
          { account: '1121', debit: 50_000_000, credit: 0 },
          { account: '131', debit: 20_000_000, credit: 0 },
          { account: '331', debit: 0, credit: 15_000_000 },
          { account: '33311', debit: 0, credit: 5_000_000 },
          { account: '4111', debit: 0, credit: 50_000_000 },
        ],
      },
    ],
    cashAndBankBookBalance: 50_000_000,
    receivableSubLedger: 18_000_000,
    payableSubLedger: 15_000_000,
    inventorySubLedger: 0,
    vatOutputSubLedger: 5_000_000,
    fixedAssetNetBookValue: 0,
  });
  assert.equal(items.find((i) => i.key === 'cash-bank')?.status, 'matched');
  assert.equal(items.find((i) => i.key === 'ar-131')?.status, 'mismatch');
  assert.equal(items.find((i) => i.key === 'ar-131')?.diff, 2_000_000);
  assert.equal(items.find((i) => i.key === 'ap-331')?.status, 'matched');
  assert.equal(items.find((i) => i.key === 'vat-33311')?.status, 'matched');
});

test('output VAT follows issued amounts and reductions, independently of payments and netting', () => {
  const rows = computeSubLedgerReconciliation({
    glEntries: [
      { creditAccount: '33311', amount: 1000 },
      { lines: [{ account: '33311', debit: 0, credit: 600 }] },
      { debitAccount: '33311', creditAccount: '131', amount: 100, sourceModule: 'einvoice_output_vat' },
      { debitAccount: '33311', creditAccount: '112', amount: 1000 },
      { debitAccount: '33311', creditAccount: '1331', amount: 500, sourceModule: 'vat_netting_close' },
      { creditAccount: '33311', amount: 750, status: 'Nháp' },
    ],
    cashAndBankBookBalance: 0, receivableSubLedger: 0, payableSubLedger: 0,
    inventorySubLedger: 0, vatOutputSubLedger: 1500, fixedAssetNetBookValue: 0,
  });
  assert.equal(rows.find((row) => row.key === 'vat-33311')?.diff, 0);
});
