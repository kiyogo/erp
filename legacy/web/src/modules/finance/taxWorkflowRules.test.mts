import test from 'node:test';
import assert from 'node:assert/strict';
import { quickTaxPeriods, clearAutoFilledTaxFields, taxEstimateKey, validateTaxFiling, filterTaxSourceRows, taxSourceFilterKind, taxSourceSelection } from './taxWorkflowRules.ts';

const validFiling = {
  code: 'TAX-2026-Q3',
  taxType: 'Thuế GTGT',
  period: 'Quý 3/2026',
  filingMethod: 'Quý',
  taxYear: 2026,
  periodStart: '2026-07-01',
  periodEnd: '2026-09-30',
  filingDeadline: '2026-10-31',
  deadline: '2026-11-10',
  amountPayable: 0,
};

test('tax filing accepts a complete user-entered period and separate deadlines', () => {
  assert.equal(validateTaxFiling(validFiling, []), null);
});

test('tax filing rejects invalid period dates, reversed dates, and unsupported filing cycles', () => {
  assert.equal(validateTaxFiling({ ...validFiling, periodStart: '2026-02-30' }, []), 'Khoảng ngày của kỳ kê khai không hợp lệ.');
  assert.equal(validateTaxFiling({ ...validFiling, periodStart: '2026-10-01' }, []), 'Ngày bắt đầu kỳ không được sau ngày kết thúc kỳ.');
  assert.equal(validateTaxFiling({ ...validFiling, filingMethod: 'Tự suy đoán' }, []), 'Chọn phương pháp kê khai hợp lệ.');
});

test('đổi kỳ, chu kỳ hoặc doanh thu làm mất hiệu lực ước tính, giữ tiền và ngày tự nhập', () => {
  const key = taxEstimateKey(validFiling);
  assert.notEqual(key, taxEstimateKey({ ...validFiling, previousYearRevenue: 0 }));
  assert.equal(key, taxEstimateKey({ ...validFiling, previousYearRevenue: '' }));
  assert.notEqual(key, taxEstimateKey({ ...validFiling, filingMethod: 'Tháng' }));
  assert.notEqual(key, taxEstimateKey({ ...validFiling, periodEnd: '2026-11-30' }));
  assert.notEqual(key, taxEstimateKey({ ...validFiling, taxYear: 2025 }));
  assert.equal(key, taxEstimateKey({ ...validFiling, amountPayable: 1234567 }));
  const filled = { amountPayable: 200, deadline: '2026-10-31', filingDeadline: '2026-10-31' };
  assert.deepEqual(clearAutoFilledTaxFields({ ...filled, amountPayable: 190, filingDeadline: '2026-11-02' }, filled), { deadline: '' });
  assert.deepEqual(clearAutoFilledTaxFields(filled, {}), {});
});

test('Lọc tháng gồm mua ngay, chuyển gói và hoàn, lọc giờ chỉ gồm phát sinh theo giờ', () => {
  const rows = [
    { kind: 'monthly_purchase', amount: 200 }, { kind: 'monthly_switch', amount: 100 },
    { kind: 'monthly_refund', amount: -80 }, { kind: 'hourly_charge', amount: 22 },
    { kind: 'topup_bank', amount: 500 }, { kind: 'platform_fee', amount: 9 },
  ];
  assert.equal(filterTaxSourceRows(rows, 'monthly').reduce((sum, row) => sum + row.amount, 0), 220);
  assert.deepEqual(filterTaxSourceRows(rows, 'hourly_charge'), [rows[3]]);
  assert.deepEqual(filterTaxSourceRows(rows, 'monthly_purchase'), [rows[0]]);
  assert.deepEqual(filterTaxSourceRows(rows, 'platform_fee'), [rows[5]]);
  assert.deepEqual(filterTaxSourceRows(rows, 'unknown'), []);
  assert.equal(filterTaxSourceRows(rows, 'all').length, rows.length);
});

test('Hai nguồn dùng chung lựa chọn nạp theo kênh, không lẫn đơn thanh toán và hoàn ví', () => {
  const rows = ['topup_bank', 'wallet_deposit', 'topup_card', 'deposit_card', 'checkout_payment', 'late_refund']
    .map(kind => ({ kind }));
  assert.equal(new Set(rows.map(row => taxSourceFilterKind(row.kind))).size, 4);
  assert.deepEqual(filterTaxSourceRows(rows, 'topup_bank'), rows.slice(0, 2));
  assert.deepEqual(filterTaxSourceRows(rows, 'topup_card'), rows.slice(2, 4));
  assert.deepEqual(filterTaxSourceRows(rows.slice(1), 'topup_bank'), [rows[1]]);
});

test('Khai thuế dùng đúng mã tháng, quý, năm và không chốt theo tháng đầu của khoảng tùy ý', async () => {
  const { taxFormPeriod } = await import('../../../../shared/finance-periods.mjs');
  assert.equal(taxFormPeriod('01_GTGT', '2026-10-01', '2026-12-31'), '2026-Q4');
  assert.equal(taxFormPeriod('05_KK_TNCN', '2028-02-01', '2028-02-29'), '2028-02');
  assert.equal(taxFormPeriod('01_GTGT', '2028-02-01', '2028-02-28'), '');
  assert.equal(taxFormPeriod('01_GTGT', '2026-01-01', '2026-12-31'), '');
  assert.equal(taxFormPeriod('05_QTT_TNCN', '2026-12-01', '2026-12-30'), '2026');
  assert.equal(taxFormPeriod('03_TNDN', '2025-12-01', '2026-01-01'), '');
  assert.equal(taxFormPeriod('01_GTGT', '', ''), '');
});

test('Tự chọn loại duy nhất, giữ lựa chọn rõ ràng khi đổi kỳ, không đổi phí giờ thành nạp ví', () => {
  const hour = { kind: 'hourly_charge', label: 'Phí máy chủ theo giờ' };
  const topup = { kind: 'topup_bank', label: 'Nạp ví qua ngân hàng' };
  const all = { kind: 'all', label: '' };
  const mam = taxSourceSelection([hour], all);
  assert.equal(mam.selected, hour.kind);
  assert.equal(mam.options.length, 0);
  assert.deepEqual(taxSourceSelection([hour, topup], hour).visible, [hour]);
  const next = taxSourceSelection([topup], hour);
  assert.equal(next.selected, hour.kind);
  assert.deepEqual(next.visible, []);
  assert.equal(next.options.find(o => o.value === hour.kind).label, hour.label);
  assert.deepEqual(taxSourceSelection([topup], all).visible, [topup]);
  assert.deepEqual(taxSourceSelection([], hour).options.map(o => o.value), ['all', hour.kind]);
});

test('Quick tax periods use complete Vietnamese calendar ranges, including cross-year and leap dates', () => {
  const periods = quickTaxPeriods('2026-01-01');
  assert.deepEqual(periods.map(({ value, from, to }) => [value, from, to]), [
    ['2026-Q1', '2026-01-01', '2026-03-31'],
    ['2025-Q4', '2025-10-01', '2025-12-31'],
    ['2026-01', '2026-01-01', '2026-01-31'],
    ['2025-12', '2025-12-01', '2025-12-31'],
    ['2026', '2026-01-01', '2026-12-31'],
  ]);
  assert.equal(quickTaxPeriods('2024-03-31').find(p => p.value === '2024-02')?.to, '2024-02-29');
  const december = quickTaxPeriods('2026-12-30');
  assert.equal(december.find(p => p.from === '2026-10-01' && p.to === '2026-12-31')?.label, 'Quý hiện tại');
  assert.equal(december.find(p => p.from === '2026-10-01' && p.to === '2026-12-30'), undefined);
});
