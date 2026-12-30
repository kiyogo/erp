import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHtkkXml, defaultTaxPolicy, validateHtkkXml } from '../taxPolicyEngine.mjs';

test('buildHtkkXml and validateHtkkXml generate structurally valid 03_TNDN XML with 03-1A and 03-2 appendices', () => {
  const policy = defaultTaxPolicy();
  policy.companyTaxProfile.companyName = 'Đơn vị kiểm thử';
  policy.companyTaxProfile.taxCode = '5901249295';
  const xml = buildHtkkXml('03_TNDN', {
    period: '2026',
    from: '2026-01-01',
    to: '2026-12-31',
    accountingProfitBeforeTax: 150_000_000,
    nonDeductibleExpenses: 10_000_000,
    lossCarryforwardUsed: 20_000_000,
    citRatePercent: 15,
    citExemptAmount: 0,
    provisionalTaxPaid: 15_000_000,
    salesRevenue: 500_000_000,
    cogs: 250_000_000,
    adminExpenses: 100_000_000,
    lossCarryforwards: [{ year: '2025', lossAmount: 20_000_000, usedPrior: 0, usedCurrent: 20_000_000, remaining: 0 }],
  }, policy);
  const val = validateHtkkXml('03_TNDN', xml);
  assert.equal(val.valid, true, JSON.stringify(val.errors));
  assert.equal(val.indicators.B12, 160_000_000);
  assert.equal(val.indicators.C4, 140_000_000);
  assert.equal(val.indicators.C9, 21_000_000);
  assert.equal(val.indicators.G1, 6_000_000);
  assert.ok(xml.includes('<PLuc_03_1A>'));
  assert.ok(xml.includes('<PLuc_03_2>'));
});

test('buildHtkkXml and validateHtkkXml generate structurally valid 05_QTT_TNCN XML with 05-1 appendix', () => {
  const policy = defaultTaxPolicy();
  policy.companyTaxProfile.companyName = 'Đơn vị kiểm thử';
  policy.companyTaxProfile.taxCode = '5901249295';
  const xml = buildHtkkXml('05_QTT_TNCN', {
    period: '2026',
    from: '2026-01-01',
    to: '2026-12-31',
    items: [
      { employeeCode: 'NV-01', employeeName: 'Nguyễn Văn A', authorized: true, totalIncome: 240_000_000, personalDeduction: 186_000_000, dependentDeduction: 0, insurance: 24_000_000, taxableIncome: 30_000_000, annualTax: 1_500_000, withheld: 1_200_000 },
    ],
  }, policy);
  const val = validateHtkkXml('05_QTT_TNCN', xml);
  assert.equal(val.valid, true, JSON.stringify(val.errors));
  assert.equal(val.indicators.ct35, 1_500_000);
  assert.equal(val.indicators.ct36, 1_200_000);
  assert.equal(val.indicators.ct37, 300_000);
  assert.equal(val.indicators.ct38, 0);
  assert.ok(xml.includes('<PLuc_05_1_BK_QTT>'));
});

test('03/TNDN kiểm tra chéo C2, C3 và C4 kể cả khi số thuế bằng 0', () => {
  const policy = defaultTaxPolicy();
  policy.companyTaxProfile.companyName = 'Đơn vị kiểm thử';
  policy.companyTaxProfile.taxCode = '5901249295';
  const payload = { period: '2026', from: '2026-01-01', to: '2026-12-31', accountingProfitBeforeTax: 90, exemptIncome: 20, lossCarryforwardUsed: 60 };
  const xml = buildHtkkXml('03_TNDN', payload, policy);
  const check = data => validateHtkkXml('03_TNDN', data);
  assert.equal(check(xml).valid, true);
  assert.equal(check(xml).indicators.C4, 10);
  assert.equal(check(xml).indicators.C7, 2);
  assert.equal(check(xml.replace('<C2>20</C2>', '')).valid, false);
  assert.equal(check(xml.replace('<C2>20</C2>', '<C2>30</C2>')).valid, false);
  assert.throws(() => buildHtkkXml('03_TNDN', { ...payload, lossCarryforwardUsed: 71 }, policy));
});
