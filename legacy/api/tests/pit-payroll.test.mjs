import test from 'node:test';
import assert from 'node:assert/strict';
import { payrollIncomeInPeriod, paymentMonthCount } from '../pitPayroll.mjs';
import { buildPitDeclaration } from '../pitDeclarationRules.mjs';

const january = date => date.startsWith('2026-01');
const paid = { month: '2025-12', paymentDate: '2026-01-04', status: 'Đã chi trả', gross: 30_000_000, taxDeduction: 750_000 };

test('PIT uses payment month across years and ignores approval and scheduled payment dates', () => {
  for (const status of ['Đã chốt', 'Chưa chi trả', 'Chờ duyệt', 'Đã hủy']) {
    assert.equal(payrollIncomeInPeriod({ ...paid, status }, january), null);
  }
  assert.equal(payrollIncomeInPeriod(paid, date => date.startsWith('2025')), null);
  const line = payrollIncomeInPeriod(paid, january);
  assert.equal(line.month, '2026-01');
  assert.equal(paymentMonthCount([line, line]), 1);
  assert.throws(() => payrollIncomeInPeriod({ ...paid, paymentDate: '2026-02-30' }, january), /ngày chi/);
});

test('PIT reports complete tranches once, counts payments and blocks missing allocations', () => {
  const slip = { ...paid, disbursements: [{ paymentDate: '2026-01-02' }, { paymentDate: '2026-01-20' }] };
  const line = payrollIncomeInPeriod(slip, january);
  const [row] = buildPitDeclaration({ period: '2026-01', people: [{ key: 'k', lines: [line] }] }).rows;
  assert.equal(row.payments, 2);
  assert.equal(row.taxable, paid.gross);
  assert.equal(row.tax, paid.taxDeduction);
  assert.throws(() => payrollIncomeInPeriod({ ...slip, status: 'Chi trả một phần' }, january), /từng đợt/);
  slip.disbursements[0].paymentDate = '2025-12-31';
  assert.throws(() => payrollIncomeInPeriod(slip, january), /từng đợt/);
  assert.throws(() => payrollIncomeInPeriod(slip, date => date.startsWith('2025')), /từng đợt/);
  assert.equal(payrollIncomeInPeriod(slip, date => date.startsWith('2026-02')), null);
});
