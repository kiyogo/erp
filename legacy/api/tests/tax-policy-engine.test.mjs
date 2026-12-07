import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultTaxPolicy,
  mergeTaxPolicy,
  validateTaxPolicy,
  resolveVatRateForService,
  resolveNonCashThreshold,
  calculateTaxQuote,
  calculateMarketplaceWithholding,
  calculateCitProjection,
  classifyBankTransaction,
  buildHtkkXml,
} from '../taxPolicyEngine.mjs';

test('defaultTaxPolicy resolves 8% VAT in 2026 and reverts to 10% in 2027 unless policy is extended', () => {
  const policy = defaultTaxPolicy();
  const in2026 = resolveVatRateForService('HOSTING_SERVER', '2026-12-08', policy);
  assert.equal(in2026.vatRate, 8);
  assert.equal(in2026.isReduced, true);

  const in2027 = resolveVatRateForService('HOSTING_SERVER', '2027-01-01', policy);
  assert.equal(in2027.vatRate, 10);
  assert.equal(in2027.isReduced, false);

  const software = resolveVatRateForService('SOFTWARE_DEV', '2026-12-08', policy);
  assert.equal(software.vatRate, -2);
  assert.equal(software.isExempt, true);

  // Dynamically extend 8% reduction through 2027 without code changes
  const extended = mergeTaxPolicy({
    ...policy,
    vat: {
      ...policy.vat,
      reducedPeriods: [
        ...policy.vat.reducedPeriods,
        { id: 'ext-2027', from: '2027-01-01', to: '2027-06-30', reducedRate: 8, standardRate: 10, basis: 'Gia han 2027' },
      ],
    },
  });
  validateTaxPolicy(extended);
  assert.equal(resolveVatRateForService('HOSTING_SERVER', '2027-02-15', extended).vatRate, 8);
});

test('non-cash threshold drops from 20M to 5M on 2025-07-01 and is editable', () => {
  const policy = defaultTaxPolicy();
  assert.equal(resolveNonCashThreshold('2025-06-30', policy).amount, 20_000_000);
  assert.equal(resolveNonCashThreshold('2025-07-01', policy).amount, 5_000_000);
});

test('calculateMarketplaceWithholding applies ND 117/2025 rates for individual sellers only', () => {
  const policy = defaultTaxPolicy();
  const goods = calculateMarketplaceWithholding({ amount: 1_000_000, categoryCode: 'goods', sellerType: 'individual', isoDate: '2026-12-08' }, policy);
  assert.equal(goods.applicable, true);
  assert.equal(goods.vatAmount, 10_000);
  assert.equal(goods.pitAmount, 5_000);
  assert.equal(goods.totalWithheld, 15_000);
  assert.equal(goods.netToSeller, 985_000);

  const services = calculateMarketplaceWithholding({ amount: 1_000_000, categoryCode: 'services', sellerType: 'household', isoDate: '2026-12-08' }, policy);
  assert.equal(services.vatAmount, 50_000);
  assert.equal(services.pitAmount, 20_000);
  assert.equal(services.totalWithheld, 70_000);

  const enterprise = calculateMarketplaceWithholding({ amount: 1_000_000, categoryCode: 'goods', sellerType: 'company', isoDate: '2026-12-08' }, policy);
  assert.equal(enterprise.applicable, false);
  assert.equal(enterprise.totalWithheld, 0);
});

test('calculateCitProjection applies NQ 198 3-year SME exemption and tiered CIT rates', () => {
  const policy = defaultTaxPolicy();
  const exempt = calculateCitProjection({ taxYear: 2026, previousYearRevenue: 500_000_000, profitBeforeTax: 100_000_000, registrationDate: '2025-09-01' }, policy);
  assert.equal(exempt.smeExempt, true);
  assert.equal(exempt.baseRate, 0.15);
  assert.equal(exempt.grossCit, 15_000_000);
  assert.equal(exempt.payableCit, 0);

  const afterExempt = calculateCitProjection({ taxYear: 2028, previousYearRevenue: 5_000_000_000, profitBeforeTax: 100_000_000, registrationDate: '2025-09-01' }, policy);
  assert.equal(afterExempt.smeExempt, false);
  assert.equal(afterExempt.baseRate, 0.17);
  assert.equal(afterExempt.payableCit, 17_000_000);
});

test('calculateTaxQuote computes VAT-inclusive hosting quote, TheSieuRe fee, and marketplace withholding', () => {
  const policy = defaultTaxPolicy();
  const quote = calculateTaxQuote({
    serviceCode: 'WALLET_TOPUP',
    grossAmount: 108_000,
    date: '2026-12-08',
    paymentChannel: 'thesieure',
  }, policy);
  assert.equal(quote.vatRate, 8);
  assert.equal(quote.subtotal, 100_000);
  assert.equal(quote.vatAmount, 8_000);
  assert.equal(quote.totalAmount, 108_000);
  assert.equal(quote.gatewayFee, 16_200);
  assert.equal(quote.netProceeds, 91_800);
});

test('classifyBankTransaction matches payment prefixes, non-cash threshold, and foreign contractors', () => {
  const policy = defaultTaxPolicy();
  const topup = classifyBankTransaction({ content: 'MBVCB KMCNAP8X9A12 chuyen khoan', transferType: 'in', amount: 50_000, transactionDate: '2026-12-08' }, policy);
  assert.equal(topup.matchedCode, 'KMCNAP8X9A12');
  assert.equal(topup.probableApp, 'kiyomc');

  const cloudOut = classifyBankTransaction({ content: 'PAYMENT HETZNER ONLINE GMBH', transferType: 'out', amount: 8_000_000, transactionDate: '2026-12-08' }, policy);
  assert.equal(cloudOut.foreignVendor?.id, 'hetzner');
  assert.ok(cloudOut.flags.includes('FCT_REQUIRED'));
  assert.ok(cloudOut.flags.includes('NON_CASH_PROOF_REQUIRED'));

  const tsrWithdraw = classifyBankTransaction({ content: 'THESIEURE RUT TIEN VE TAI KHOAN', transferType: 'in', amount: 198_000, transactionDate: '2026-12-08' }, policy);
  assert.equal(tsrWithdraw.isIntermediarySettlement, true);
  assert.equal(tsrWithdraw.settlementChannel, 'thesieure');
  assert.ok(tsrWithdraw.flags.includes('INTERMEDIARY_SETTLEMENT'));
});

test('buildHtkkXml builds valid XML for 01_GTGT, 01_CNKD_TMDT, 01_NTNN, and 05_KK_TNCN', () => {
  const policy = defaultTaxPolicy();
  const gtgt = buildHtkkXml('01_GTGT', { period: 'Q4/2026', totalSalesBase: 10_000_000, totalOutputVat: 800_000, deductibleInputVat: 200_000, outputByRate: [{ rate: 8, base: 10_000_000, vat: 800_000 }] }, policy);
  assert.match(gtgt, /<maTKhai>01_GTGT<\/maTKhai>/);
  assert.match(gtgt, /<ct40_ThueGTGTConPhaiNop>600000<\/ct40_ThueGTGTConPhaiNop>/);

  const tmdt = buildHtkkXml('01_CNKD_TMDT', { period: '12/2026', items: [{ sellerId: 'S1', sellerName: 'Shop <A> & B', grossAmount: 400_000, vatWithheld: 4_000, pitWithheld: 2_000 }] }, policy);
  assert.match(tmdt, /Shop &lt;A&gt; &amp; B/);
  assert.match(tmdt, /<TongThueNopThay>6000<\/TongThueNopThay>/);

  const ntnn = buildHtkkXml('01_NTNN', { period: '12/2026', items: [{ contractorName: 'Hetzner', country: 'DE', vatRevenue: 10_000_000, vat: 500_000, citRevenue: 9_500_000, cit: 475_000 }] }, policy);
  assert.match(ntnn, /<TongThuePhaiNop>975000<\/TongThuePhaiNop>/);

  const tncn = buildHtkkXml('05_KK_TNCN', { period: 'Q4/2026', employeeCount: 5, totalTaxableIncome: 100_000_000, totalPitWithheld: 2_500_000 }, policy);
  assert.match(tncn, /<ct32_TongThueTNCNDaKhauTru>2500000<\/ct32_TongThueTNCNDaKhauTru>/);
});
