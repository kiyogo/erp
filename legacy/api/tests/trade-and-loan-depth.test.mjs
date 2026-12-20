import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateGrniAndLandedCostBigInt,
  computeLoanMaturitySplit,
  computeMultiOptionQuoteSummary,
  evaluateCustomerCreditLimit,
  evaluateLoanVoucher341Guard,
  validateMigrationBundle,
} from '../tradeAndLoanDepthEngine.mjs';

test('computeLoanMaturitySplit separates <=12m short-term vs >12m long-term, forecasts 30d/6m, and reconciles GL 341', () => {
  const loans = [
    {
      key: 'loan-1',
      contractCode: 'KU-2026-01',
      direction: 'borrow',
      counterpartyName: 'MBBank',
      principalAmount: 1_000_000_000,
      dueDate: '2028-12-31',
      loanSchedules: [
        { key: 's1', dueDate: '2026-12-25', principalAmount: 100_000_000, interestAmount: 8_000_000 },
        { key: 's2', dueDate: '2027-04-01', principalAmount: 300_000_000, interestAmount: 20_000_000 },
        { key: 's3', dueDate: '2028-06-01', principalAmount: 600_000_000, interestAmount: 30_000_000 },
      ],
    },
  ];
  const events = [
    { loanKey: 'loan-1', eventType: 'disbursement', principalAmount: 1_000_000_000 },
  ];
  const gl = [
    { status: 'Đã ghi sổ cái', lines: [{ account: '1121', debit: 1_000_000_000, credit: 0 }, { account: '3411', debit: 0, credit: 1_000_000_000 }] },
  ];
  const res = computeLoanMaturitySplit(loans, events, gl, '2026-12-13');
  assert.equal(res.summary.totalBorrowShortTermVnd, 400_000_000);
  assert.equal(res.summary.totalBorrowLongTermVnd, 600_000_000);
  assert.equal(res.summary.reconciled, true);
  assert.equal(res.summary.forecast30d.principalVnd, 100_000_000);
  assert.equal(res.summary.forecast30d.interestVnd, 8_000_000);
  assert.equal(res.summary.forecast6m.principalVnd, 400_000_000);
});

test('evaluateLoanVoucher341Guard warns missing loanKey and blocks principal overpayment', () => {
  const noKey = evaluateLoanVoucher341Guard({ debitAccount: '3411', creditAccount: '1121', amount: 50_000_000 }, [], []);
  assert.equal(noKey.touches341, true);
  assert.equal(noKey.warnings.length, 1);

  const loans = [{ key: 'L1', contractCode: 'KU-01' }];
  const events = [{ loanKey: 'L1', eventType: 'disbursement', principalAmount: 100_000_000 }];
  const overpay = evaluateLoanVoucher341Guard({ debitAccount: '3411', creditAccount: '1121', amount: 150_000_000, loanKey: 'L1' }, loans, events);
  assert.equal(overpay.blocked, true);
});

test('allocateGrniAndLandedCostBigInt splits exact BigInt cost across TK 156 and TK 632 without drift', () => {
  const result = allocateGrniAndLandedCostBigInt({
    totalExtraCost: 1_000_000,
    method: 'quantity',
    items: [
      { sku: 'A', name: 'Mặt hàng A', quantity: 10, soldQuantity: 4, unitValue: 500_000 },
      { sku: 'B', name: 'Mặt hàng B', quantity: 20, soldQuantity: 0, unitValue: 500_000 },
    ],
  });
  assert.equal(result.inventory156Total + result.cogs632Total, 1_000_000);
  assert.equal(result.lines[0].allocatedCost, 333_333);
  assert.equal(result.lines[1].allocatedCost, 666_667);
  assert.equal(result.lines[0].toInventory156 + result.lines[0].toCogs632, 333_333);
  assert.equal(result.lines[1].toCogs632, 0);
});

test('evaluateCustomerCreditLimit, computeMultiOptionQuoteSummary, and validateMigrationBundle work accurately', () => {
  const cl = evaluateCustomerCreditLimit({
    customerKey: 'c1',
    customerName: 'ABC',
    creditLimitVnd: 100_000_000,
    currentReceivableVnd: 80_000_000,
    pendingOrderAmountVnd: 30_000_000,
  });
  assert.equal(cl.status, 'exceeded');
  assert.equal(cl.exceededByVnd, 10_000_000);

  const quotes = computeMultiOptionQuoteSummary([
    { optionId: 'P1', title: 'Phương án chuẩn', optionDiscountPct: 5, vatRate: 10, lines: [{ quantity: 2, unitPrice: 1_000_000 }] },
  ]);
  assert.equal(quotes[0].subTotalVnd, 2_000_000);
  assert.equal(quotes[0].optionDiscountVnd, 100_000);
  assert.equal(quotes[0].vatAmountVnd, 190_000);
  assert.equal(quotes[0].grandTotalVnd, 2_090_000);

  const badBundle = validateMigrationBundle({
    openingBalances: [{ account: '1121', debit: 100, credit: 0 }, { account: '4111', debit: 0, credit: 90 }],
  });
  assert.equal(badBundle.valid, false);
  const okBundle = validateMigrationBundle({
    openingBalances: [{ account: '1121', debit: 100, credit: 0 }, { account: '4111', debit: 0, credit: 100 }],
  });
  assert.equal(okBundle.valid, true);
});

test('loan GL excludes leases and future events, and uses the regime for lending', () => {
  const result = computeLoanMaturitySplit([
    { key: 'a', accountingRegime: 'TT99', direction: 'borrow', dueDate: '2029-01-01' },
    { key: 'b', accountingRegime: 'TT133', direction: 'lend' },
    { key: 'c', accountingRegime: 'TT99', direction: 'lend' },
    { key: 'd', disbursedDate: '2027-01-01' },
  ], [
    { loanKey: 'a', eventType: 'disbursement', eventDate: '2026-12-31', principalAmount: 1200 },
    { loanKey: 'a', eventType: 'repayment', eventDate: '2027-01-01', principalAmount: 200 },
  ], [
    { entryDate: '2026-12-31', creditAccount: '34111', amount: 1200 },
    { entryDate: '2026-12-31', lines: [{ account: '34121', credit: 900 }] },
    { entryDate: '2027-01-01', debitAccount: '34111', amount: 200 },
  ], '2026-12-31');
  assert.deepEqual(result.items.map(item => item.suggestedAccount), ['3411', '1288', '1283']);
  assert.equal(result.summary.totalBorrowLongTermVnd, 1200);
  assert.equal(result.summary.gl341BalanceVnd, 1200);
  assert.equal(result.summary.reconciled, true);
  assert.equal(evaluateLoanVoucher341Guard({ debitAccount: '3412', creditAccount: '112' }).touches341, false);
});

test('maturity uses the named instalment, remaining interest and schedule in force', () => {
  const previousSchedules = [
    { key: 'first', principalAmount: 40, interestAmount: 4, dueDate: '2026-10-20' },
    { key: 'last', principalAmount: 60, interestAmount: 6, dueDate: '2028-10-31' },
  ];
  const loan = { key: 'k', principalAmount: 100, loanSchedules: [
    { ...previousSchedules[0], dueDate: '2027-05-01' }, previousSchedules[1],
  ], loanScheduleAdjustments: [{ effectiveDate: '2026-10-10', previousSchedules }] };
  const events = [
    { loanKey: 'k', eventType: 'disbursement', principalAmount: 100, eventDate: '2026-09-01' },
    { loanKey: 'k', eventType: 'repayment', principalAmount: 20, interestAmount: 6, scheduleKey: 'last', eventDate: '2026-09-10' },
    { loanKey: 'k', eventType: 'repayment', principalAmount: 0, interestAmount: 3, scheduleKey: 'first', eventDate: '2026-09-11' },
  ];
  const before = computeLoanMaturitySplit([loan], events, [], '2026-10-09').summary;
  assert.equal(before.totalBorrowShortTermVnd, 40);
  assert.equal(before.totalBorrowLongTermVnd, 40);
  assert.deepEqual(before.forecast30d, { principalVnd: 40, interestVnd: 1, totalVnd: 41 });
  assert.equal(computeLoanMaturitySplit([loan], events, [], '2026-10-10').summary.forecast6m.totalVnd, 0);
  const partial = computeLoanMaturitySplit([loan], [{ ...events[0], principalAmount: 25 }], [{ creditAccount: '3411', amount: 25 }], '2026-10-09');
  assert.equal(partial.summary.totalBorrowOutstandingVnd, 25);
  assert.equal(partial.summary.totalBorrowUnallocatedVnd, 25);
  assert.equal(partial.summary.reconciled, true);
  assert.equal(partial.summary.forecast30d.totalVnd, 0);
});

test('loan forecast clamps month ends and retains unpaid interest after principal settlement', () => {
  const loan = { key: 'k', loanSchedules: [{ key: 's', dueDate: '2027-03-01', principalAmount: 100, interestAmount: 8 }] };
  const events = [
    { loanKey: 'k', eventType: 'disbursement', principalAmount: 100 },
    { loanKey: 'k', eventType: 'repayment', scheduleKey: 's', principalAmount: 100, interestAmount: 5 },
  ];
  assert.equal(computeLoanMaturitySplit([loan], events, [], '2026-08-31').summary.forecast6m.totalVnd, 0);
  assert.equal(computeLoanMaturitySplit([loan], events, [], '2027-02-01').summary.forecast30d.totalVnd, 3);
  assert.equal(computeLoanMaturitySplit([], [], [], '2028-02-29').cutoff12m, '2029-02-28');
});
