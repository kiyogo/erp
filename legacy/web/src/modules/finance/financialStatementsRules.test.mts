import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVietnameseFinancialStatements, computePartnerDebtAging } from './financialStatementsRules.mts';

test('computePartnerDebtAging accurately classifies 5 aging buckets and ignores cancelled/quote docs', () => {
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
    ].map(doc => ({ ...doc, debtHistory: { eligible: true, payments: doc.paidAmount
      ? [{ code: 'PT-01', amount: doc.paidAmount, date: '2026-12-08', kind: 'payment' as const }] : [] } })),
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

test('B01-DN keeps partner 131 non-netted, subtracts TK 229 allowances, reconciles TK 113 and computes priorPeriod on B02/B03', () => {
  const bundle = buildVietnameseFinancialStatements({
    fromDate: '2026-07-01',
    toDate: '2026-12-31',
    glEntries: [
      // Prior period Q2 revenue
      { voucherCode: 'BH-Q2', entryDate: '2026-05-10', status: 'Đã ghi sổ cái', lines: [{ account: '1121', debit: 20_000_000, credit: 0 }, { account: '5113', debit: 0, credit: 20_000_000 }] },
      // Customer A owes 10M on 131
      { voucherCode: 'BH-A', entryDate: '2026-08-01', partnerName: 'Khách A', status: 'Đã ghi sổ cái', lines: [{ account: '131', debit: 10_000_000, credit: 0 }, { account: '5111', debit: 0, credit: 10_000_000 }] },
      // Customer B prepays 4M on 131 -> must show on [312] NOT net against Customer A!
      { voucherCode: 'PT-B', entryDate: '2026-08-02', partnerName: 'Khách B', status: 'Đã ghi sổ cái', lines: [{ account: '113', debit: 4_000_000, credit: 0 }, { account: '131', debit: 0, credit: 4_000_000 }] },
      // Allowance 2293 (-1M) & inventory allowance 2294 (-2M)
      { voucherCode: 'DP-1', entryDate: '2026-09-01', status: 'Đã ghi sổ cái', lines: [{ account: '6427', debit: 1_000_000, credit: 0 }, { account: '2293', debit: 0, credit: 1_000_000 }] },
      { voucherCode: 'DP-2', entryDate: '2026-09-02', status: 'Đã ghi sổ cái', lines: [{ account: '632', debit: 2_000_000, credit: 0 }, { account: '2294', debit: 0, credit: 2_000_000 }] },
    ],
  });

  const row131 = bundle.b01.find((r) => r.code === '131');
  const row312 = bundle.b01.find((r) => r.code === '312');
  const row137 = bundle.b01.find((r) => r.code === '137');
  const row149 = bundle.b01.find((r) => r.code === '149');
  assert.equal(row131?.closing, 10_000_000);
  assert.equal(row312?.closing, 4_000_000);
  assert.equal(row137?.closing, -1_000_000);
  assert.equal(row149?.closing, -2_000_000);
  assert.equal(bundle.b01Summary.balanced, true);
  assert.equal(bundle.b03Summary.cashReconciled, true);

  // Prior period B02 revenue row [01] reflects Q2 20,000,000
  const b02Rev = bundle.b02.find((r) => r.code === '01');
  assert.equal(b02Rev?.amount, 10_000_000);
  assert.equal(b02Rev?.priorAmount, 20_000_000);
});

test('B01 retains invested assets and B03 separates investment from operating cash flow', () => {
  const post = (debit: string, credit: string, amount: number) => ({
    entryDate: '2026-05-01', voucherCode: debit + credit, status: 'Đã ghi sổ cái',
    lines: [{ account: debit, debit: amount, credit: 0 }, { account: credit, debit: 0, credit: amount }],
  });
  for (const account of ['121', '1288', '212', '221', '222', '228', '244', '217']) {
    const result = buildVietnameseFinancialStatements({
      fromDate: '2026-01-01', toDate: '2026-12-31',
      glEntries: [post('1121', '4111', 100_000_000), post(account, '1121', 30_000_000), post('1121', account, 5_000_000)],
    });
    assert.equal(result.b01Summary.totalAssetsClosing, 100_000_000, account);
    assert.equal(result.b01Summary.balanced, true, account);
    assert.equal(result.b03Summary.cashReconciled, true);
    if (!['121', '244'].includes(account)) {
      assert.equal(result.b03Summary.investingCashFlow, -25_000_000, account);
      assert.equal(result.b03Summary.operatingCashFlow, 0);
    }
  }
});

test('B01 phân loại theo kỳ hạn còn lại đầu kỳ và cuối kỳ, gồm nhận ký quỹ và tái tục', () => {
  const post = (key: string, debitAccount: string, creditAccount: string, amount: number) => ({
    sourceReference: key, sourceModule: key === 'tg' ? 'term_deposit_1281' : 'deposits_escrow',
    entryDate: '2025-10-01', debitAccount, creditAccount, amount, status: 'Đã ghi sổ cái',
  });
  const result = buildVietnameseFinancialStatements({
    fromDate: '2026-01-01', toDate: '2026-12-31',
    glEntries: [post('tg', '1281', '1121', 50), post('paid', '244', '1121', 30), post('received', '1121', '344', 100)],
    depositTerms: [
      { key: 'tg', maturityDate: '2028-01-01', events: [{ date: '2026-03-31', action: 'rollover', previousMaturityDate: '2026-03-31' }] },
      { key: 'paid', dueDate: '2027-12-31' }, { key: 'received', dueDate: '2027-01-01' },
    ],
  });
  const line = (code: string) => result.b01.find(row => row.code === code);
  assert.equal(line('120')?.opening, 50);
  assert.equal(line('250')?.closing, 50);
  assert.equal(line('210')?.opening, 30);
  assert.equal(line('136')?.closing, 30);
  assert.equal(line('338')?.opening, 100);
  assert.equal(line('319')?.closing, 100);
  assert.equal(result.b01Summary.balanced, true);
});
