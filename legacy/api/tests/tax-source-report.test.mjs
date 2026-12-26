import test from 'node:test';
import assert from 'node:assert/strict';
import { dailySourceRows } from '../taxSourceReport.mjs';

test('Nguồn chỉ xuất tổng theo ngày, kiểm tra số nguyên, dấu hoàn tiền, ngày và phí sàn', () => {
  const row = { day: '2026-12-01', kind: 'platform_fee', count: '1', gross: '10000.00', amount: '200.00', seller: '9800' };
  assert.deepEqual(dailySourceRows('kishop', [{ ...row, customer: 'private' }]), [
    { day: row.day, kind: row.kind, count: 1, amount: 200, seller: 9800, gross: 10000 },
  ]);
  for (const invalid of [{ day: '2026-02-29' }, { count: '0' }, { amount: null }, { seller: '9700' },
    { amount: '200.01' }, { kind: 'hourly_charge' }, { count: '9007199254740992' }, { kind: 'constructor' }]) {
    assert.throws(() => dailySourceRows('kishop', [{ ...row, ...invalid }]));
  }
  assert.throws(() => dailySourceRows('kishop', [row, row]));
  assert.throws(() => dailySourceRows('kiyomc', [{ ...row, kind: 'monthly_refund' }]));
  assert.throws(() => dailySourceRows('kiyomc', [{ ...row, kind: 'monthly_purchase', amount: -1 }]));
});
