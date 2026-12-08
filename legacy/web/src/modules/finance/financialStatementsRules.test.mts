import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVietnameseFinancialStatements, computePartnerDebtAging } from './financialStatementsRules.mts';

test('computePartnerDebtAging accurately classifies 5 MISA aging buckets and ignores cancelled/quote docs', () => {
  const report = computePartnerDebtAging(
    [
      { key: 'd1', code: 'BH-01', documentDate: '2026-12-01', dueDate: '2026-12-20', partnerName: 'Công ty A', customerId: 'cust-1', amount: 10_000_000, paidAmount: 2_000_000, status: 'Đã bàn giao' },
      { key: 'd2', code: 'BH-02', documentDate: '2026-11-01', dueDate: '2026-11-20', partnerName: 'Công ty A', customerId: 'cust-1', amount: 5_000_000, paidAmount: 0, status: 'Đã bàn giao' },
      { key: 'd3', code: 'BH-03', documentDate: '2026-09-01', dueDate: '2026-10-20', partnerName: 'Công ty B', customerId: 'cust-2', amount: 8_000_000, paidAmount: 0, status: 'Đã bàn giao' },
      { key: 'd4', code: 'BH-04', documentDate: '2026-08-01', dueDate: '2026-09-25', partnerName: 'Công ty B', customerId: 'cust-2', amount: 4_000_000, paidAmount: 0, status: 'Đã bàn giao' },
      { key: 'd5', code: 'BH-05', documentDate: '2026-07-01', dueDate: '2026-08-01', partnerName: 'Công ty B', customerId: 'cust-2', amount: 3_000_000, paidAmount: 0, status: 'Đã bàn giao' },
      { key: 'd6', code: 'BG-01', documentDate: '2026-11-01', dueDate: '2026-11-05', partnerName: 'Công ty C', subtype: 'Báo giá', amount: 99_000_000, paidAmount: 0, status: 'Báo giá' },
      { key: 'd6b', code: 'TL-01', documentDate: '2026-11-02', dueDate: '2026-11-06', partnerName: 'Công ty C', subtype: 'Hàng bán bị trả lại', amount: 11_000_000, paidAmount: 0, status: 'Đã hoàn thành' },
      { key: 'd7', code: 'BH-06', documentDate: '2026-11-01', dueDate: '2026-11-05', partnerName: 'Công ty C', amount: 50_000_000, paidAmount: 0, status: 'Đã hủy' },
    ],
    '2026-12-08',
    'receivable',
  );

  assert.equal(report.rows.length, 2);
  assert.equal(report.totals.totalRemaining, 28_000_000);
  assert.equal(report.totals.notDue, 8_000_000);
  assert.equal(report.totals.overdue1_30, 5_000_000);
  assert.equal(report.totals.overdue31_60, 8_000_000);
  assert.equal(report.totals.overdue61_90, 4_000_000);
  assert.equal(report.totals.overdueOver90, 3_000_000);
  assert.equal(report.totals.totalOverdue, 20_000_000);
  assert.equal(report.totals.overduePartnerCount, 2);
});

test('buildVietnameseFinancialStatements produces balanced B01-DN, B02-DN and reconciled B03-DN', () => {
  const bundle = buildVietnameseFinancialStatements({
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    glEntries: [
      {
        voucherCode: 'SDDK-2026',
        entryDate: '2026-01-01',
        status: 'Đã ghi sổ cái',
        lines: [
          { account: '1121', debit: 100_000_000, credit: 0 },
          { account: '4111', debit: 0, credit: 100_000_000 },
        ],
      },
      {
        voucherCode: 'BH-2026-0001',
        entryDate: '2026-06-15',
        status: 'Đã ghi sổ cái',
        lines: [
          { account: '1121', debit: 54_000_000, credit: 0 },
          { account: '5113', debit: 0, credit: 50_000_000 },
          { account: '33311', debit: 0, credit: 4_000_000 },
        ],
      },
      {
        voucherCode: 'CP-2026-0001',
        entryDate: '2026-06-20',
        status: 'Đã ghi sổ cái',
        lines: [
          { account: '6427', debit: 15_000_000, credit: 0 },
          { account: '1121', debit: 0, credit: 15_000_000 },
        ],
      },
      {
        voucherCode: 'KC-2026-Q2',
        entryDate: '2026-06-30',
        status: 'Đã ghi sổ cái',
        lines: [
          { account: '5113', debit: 50_000_000, credit: 0 },
          { account: '911', debit: 0, credit: 50_000_000 },
        ],
      },
      {
        voucherCode: 'KC-2026-Q2B',
        entryDate: '2026-06-30',
        status: 'Đã ghi sổ cái',
        lines: [
          { account: '911', debit: 15_000_000, credit: 0 },
          { account: '6427', debit: 0, credit: 15_000_000 },
        ],
      },
      {
        voucherCode: 'KC-2026-Q2C',
        entryDate: '2026-06-30',
        status: 'Đã ghi sổ cái',
        lines: [
          { account: '911', debit: 35_000_000, credit: 0 },
          { account: '4212', debit: 0, credit: 35_000_000 },
        ],
      },
    ],
  });

  assert.equal(bundle.trialTotals.balanced, true);
  assert.equal(bundle.b01Summary.balanced, true);
  assert.equal(bundle.b01Summary.totalAssetsClosing, 139_000_000);
  assert.equal(bundle.b01Summary.totalEquityAndLiabilitiesClosing, 139_000_000);

  // B02-DN retains real revenue & expenses even after 911 closing entries!
  assert.equal(bundle.b02Summary.netRevenue, 50_000_000);
  assert.equal(bundle.b02Summary.profitBeforeTax, 35_000_000);
  assert.equal(bundle.b02Summary.profitAfterTax, 35_000_000);

  // B03-DN cash flow reconciles to closing cash balance 1121 = 139,000,000!
  assert.equal(bundle.b03Summary.openingCash, 100_000_000);
  assert.equal(bundle.b03Summary.operatingCashFlow, 39_000_000);
  assert.equal(bundle.b03Summary.closingCash, 139_000_000);
  assert.equal(bundle.b03Summary.cashReconciled, true);
});
