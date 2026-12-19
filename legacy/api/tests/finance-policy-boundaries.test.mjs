import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateCasualIncomeTax } from '../casualIncomeRules.mjs';
import { annualCitReduction, citRate } from '../taxRules.mjs';
import { calculateCitProjection, validateTaxPolicy } from '../taxPolicyEngine.mjs';
import { computeFourMethodInventoryValuation } from '../misaGapP2Engine.mjs';

test('Điều 50: giữ kỳ cũ, ngưỡng mới và lựa chọn khấu trừ', () => {
  const calc = (overrides) => calculateCasualIncomeTax({ amount: 3000000, residency: 'resident', paymentDate: '2026-07-01', ...overrides });
  assert.equal(calc({ paymentDate: '2026-06-30' }).tax, 300000);
  assert.equal(calc({ amount: 4999999 }).tax, 0);
  assert.equal(calc({ amount: 5000000 }).tax, 500000);
  assert.equal(calc({ requestedWithholding: true }).tax, 300000);
  assert.throws(() => calc({ requestedWithholding: true, commitment: true }));
});

test('NĐ 141: chỉ áp dụng miễn khi xác nhận đúng năm và doanh thu', () => {
  const calc = (revenue, year) => calculateCitProjection({ taxYear: 2026, previousYearRevenue: revenue,
    profitBeforeTax: 100000000, registrationDate: '2018-01-01' }, { companyTaxProfile: {
      revenueExemptionReviewedYear: year, previousYearRevenue: revenue, firstTimeSme: false } });
  assert.equal(calc(900000000, 2026).payableCit, 0);
  assert.equal(calc(1000000000, 2026).payableCit, 0);
  assert.equal(calc(1000000001, 2026).payableCit, 15000000);
  assert.match(calc(900000000, 2025).warning, /141/);
});

test('Không cho phép giá vốn thiếu hàng hoặc sai lô', () => {
  for (const method of ['fifo','moving_average','weighted_period','specific']) {
    assert.throws(() => computeFourMethodInventoryValuation({ method, openingQty: 1, openingValueVnd: 10000000,
      movements: [{ type: 'out', quantity: 2 }] }), /tồn kho/);
  }
  assert.throws(() => computeFourMethodInventoryValuation({ method: 'specific',
    movements: [{ type: 'in', quantity: 2, lotCode: 'A' }, { type: 'out', quantity: 1, lotCode: 'B' }] }), /lô/);
});

test('NĐ 398: giảm 30% số thuế còn lại, phân biệt dự kiến và thực tế từng năm', () => {
  const profile = { reviewedCitRevenue: { 2026: 10_000_000_000, 2027: 8_000_000_000 } };
  const calc = (taxYear, currentYearRevenue, provisional = false) => calculateCitProjection({
    taxYear, previousYearRevenue: 8_000_000_000, profitBeforeTax: 1_000_000_000,
    registrationDate: '2018-01-01', currentYearRevenue, provisional,
  }, { companyTaxProfile: profile });
  assert.equal(calc(2026, 10_000_000_000).payableCit, 119_000_000);
  assert.equal(calc(2026, 10_000_000_001).payableCit, 170_000_000);
  assert.equal(calc(2026, 8_000_000_000).annualReduction, 0);
  assert.equal(calc(2026, 8_000_000_000, true).annualReduction, 51_000_000);
  assert.equal(calc(2027, 8_000_000_000).annualReduction, 51_000_000);
  for (const year of [2025, 2028]) assert.equal(calc(year, 8_000_000_000).annualReduction, 0);
  assert.equal(annualCitReduction(2026, profile, 10_000_000_000, 170_000_000 - 20_000_000), 45_000_000);
  assert.equal(citRate({ taxYear: 2025, previousYearRevenue: 900_000_000, smeExemptionEligible: true }).exemptionApplied, false);
  assert.throws(() => validateTaxPolicy({ companyTaxProfile: { reviewedCitRevenue: { 2026: -1 } } }), /10 tỷ/);
});
