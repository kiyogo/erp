import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedVatRates, vatRateForDate } from './vatRateRules.ts';

test('8% chỉ có trong các giai đoạn giảm thuế GTGT', () => {
  assert.deepEqual(allowedVatRates('2026-12-31'), [0, 5, 8, 10]);
  assert.deepEqual(allowedVatRates('2027-01-01'), [0, 5, 10]);
  assert.deepEqual(allowedVatRates('2023-03-01'), [0, 5, 10]);
});

test('Không gán thuế suất cho giá trị thiếu hay hết hiệu lực. Giữ số 0 có căn cứ.', () => {
  for (const value of ['', null, undefined, '  ', 8]) assert.equal(vatRateForDate(value, '2027-01-01'), undefined);
  assert.equal(vatRateForDate('8', '2026-12-31'), 8);
  assert.equal(vatRateForDate(0, '2027-01-01'), 0);
  assert.equal(vatRateForDate(-2, '2027-01-01', true), -2);
});
