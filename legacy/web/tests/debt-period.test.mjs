import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computePartnerDebtAging, debtTotals } from '../src/modules/finance/financialStatementsRules.mts';

const history = (...payments) => ({ eligible: true, payments });
const payment = (date, amount, kind = 'payment') => ({ code: 'PT', date, amount, kind });
const original = {
  key: 'A', code: 'BH', documentDate: '2026-01-05', dueDate: '2026-01-31', partnerName: 'A',
  status: 'Đã bàn giao', amount: 1000, paidAmount: 950, adjustedAmount: 250,
  debtHistory: history(payment('2026-01-31', 300), payment('2026-02-01', 600), payment('2026-02-28', 50, 'clearing')),
};
const returned = {
  ...original, key: 'B', code: 'TL', adjustsDocumentId: 'A', subtype: 'Hàng bán bị trả lại', documentDate: '2026-02-12',
  amount: 200, paidAmount: 200, debtHistory: history(payment('2026-03-01', 200)),
};
const discount = {
  ...returned, key: 'C', code: 'GG', subtype: 'Giảm giá hàng bán', documentDate: '2026-02-28',
  amount: 50, paidAmount: 0, debtHistory: history(),
};
const docs = [returned, discount, original];

test('số đầu kỳ, thu, đối trừ, trả hàng, giảm giá và hoàn tiền theo ngày hiệu lực', () => {
  const at = (end, start) => computePartnerDebtAging(docs, end, 'receivable', start).totals;
  assert.equal(at('2026-01-04').totalRemaining, 0);
  assert.equal(at('2026-01-05').totalRemaining, 1000);
  assert.equal(at('2026-01-31').totalRemaining, 700);
  const feb = at('2026-02-28', '2026-02-01');
  assert.deepEqual([feb.opening, feb.totalAmount, feb.totalPaid, feb.cleared, feb.returned, feb.discount, feb.refunded],
    [700, 0, 600, 50, 200, 50, 0]);
  assert.deepEqual([feb.totalRemaining, feb.credit, feb.totalOverdue], [-200, 200, 0]);
  const march = at('2026-03-01', '2026-03-01');
  assert.deepEqual([march.opening, march.refunded, march.totalRemaining], [-200, 200, 0]);
  assert.equal(at('2026-03-02', '2026-03-02').totalAmount, 0);
});

test('không lấy thanh toán thiếu ngày, điều chỉnh bị thiếu, chứng từ hủy hoặc không đủ điều kiện', () => {
  const result = computePartnerDebtAging([
    { ...original, debtHistory: history(), adjustedAmount: 0 },
    { ...original, key: 'D', code: 'D' },
    { ...original, key: 'E', code: 'E', debtHistory: { eligible: true, payments: null }, adjustedAmount: 0 },
    { ...original, key: 'F', code: 'F', debtHistory: { eligible: false, payments: [] } },
    { ...original, key: 'G', code: 'G', status: 'Đã hủy' },
    { ...original, key: 'H', code: 'H', adjustedAmount: 0, debtHistory: undefined },
  ], '2026-02-28', 'receivable');
  assert.deepEqual(result.unresolved, ['BH', 'D', 'E', 'H']);
  assert.equal(result.rows.length, 0);
  assert.equal(computePartnerDebtAging(docs, '2026-02-28', 'receivable', '2026-03-01').invalidPeriod, true);
  assert.equal(computePartnerDebtAging(docs, '2026-02-29', 'receivable').invalidPeriod, true);
});

test('tách công nợ nhà cung cấp, giữ số dư ngược chiều và tính tổng theo lọc', () => {
  const other = { ...original, key: 'O', code: 'MH', amount: 310, paidAmount: 0, adjustedAmount: 0, debtHistory: history() };
  const report = computePartnerDebtAging([...docs, other, { ...other, key: 'P', supplierId: 'second' }]
    .map(d => ({ supplierId: 'first', ...d })), '2026-02-28', 'payable', '2026-02-01');
  assert.equal(report.rows.length, 2);
  const totals = debtTotals(report.rows.filter(r => r.partnerId === 'first'));
  assert.deepEqual([totals.credit, totals.totalOverdue, totals.totalRemaining], [200, 310, 110]);
  assert.equal(report.totals.totalRemaining, 420);
});
