import { withCardChannel } from './helpers/intermediary.mjs';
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
  BUSINESS_NATURES,
  inferBusinessNature,
  resolveInvoiceTiming,
  evaluateAccountingTreatment,
  parseIntermediaryStatementCsv,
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
  assert.equal(policy.companyTaxProfile.firstTimeSme, false);
  policy.companyTaxProfile.firstTimeSme = true;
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
  const policy = withCardChannel(defaultTaxPolicy());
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
  const policy = withCardChannel(defaultTaxPolicy());
  const topup = classifyBankTransaction({ content: 'MBVCB ORD8X9A12 chuyen khoan', transferType: 'in', amount: 50_000, transactionDate: '2026-12-08' }, policy);
  assert.equal(topup.matchedCode, 'ORD8X9A12');
  assert.equal(topup.matchedPrefix, 'ORD');
  assert.equal(topup.probableApp, '');

  const cloudOut = classifyBankTransaction({ content: 'PAYMENT HETZNER ONLINE GMBH', transferType: 'out', amount: 8_000_000, transactionDate: '2026-12-08' }, policy);
  assert.equal(cloudOut.foreignVendor?.id, 'hetzner');
  assert.ok(cloudOut.flags.includes('FCT_REQUIRED'));
  assert.ok(cloudOut.flags.includes('NON_CASH_PROOF_REQUIRED'));

  const tsrWithdraw = classifyBankTransaction({ content: 'THESIEURE RUT TIEN VE TAI KHOAN', transferType: 'in', amount: 198_000, transactionDate: '2026-12-08' }, policy);
  assert.equal(tsrWithdraw.isIntermediarySettlement, true);
  assert.equal(tsrWithdraw.settlementChannel, 'thesieure');
  assert.ok(tsrWithdraw.flags.includes('INTERMEDIARY_SETTLEMENT'));
  policy.paymentChannels.find(channel => channel.code === 'thesieure').active = false;
  assert.equal(classifyBankTransaction({ content: 'THESIEURE RUT TIEN', transferType: 'in', amount: 198_000 }, policy).isIntermediarySettlement, false);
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

test('evaluateAccountingTreatment separates gross, intermediary fee, net receivable, revenue, VAT and balances double-entry journals', () => {
  const policy = withCardChannel(defaultTaxPolicy());
  const codes = BUSINESS_NATURES.map(item => item.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.deepEqual(codes.sort(), [
    'goods_sale', 'finished_goods_sale', 'service_sale', 'construction_revenue', 'service_prepayment',
    'customer_advance', 'service_consumption', 'admin_real_payment', 'promotion_bonus', 'compensation',
    'internal_test', 'escrow_collection', 'marketplace_settlement', 'refund', 'intermediary_settlement', 'other_income',
  ].sort());

  // User benchmark example: customer pays 200k, intermediary charges 2k, KIYOVN receives 198k
  const t = evaluateAccountingTreatment({
    businessNature: 'service_prepayment',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'thesieure',
    grossAmount: 200_000,
    gatewayFee: 2_000,
    customerCreditAmount: 160_000,
    date: '2026-12-08',
  }, policy);
  assert.equal(t.taxable, true);
  assert.equal(t.grossAmount, 200_000);
  assert.equal(t.intermediaryFee, 2_000);
  assert.equal(t.netReceivable, 198_000);
  assert.equal(t.customerCreditAmount, 160_000);
  assert.equal(t.invoiceTotalAmount, 200_000);
  assert.equal(t.subtotalAmount + t.vatAmount, 200_000);
  assert.equal(t.vatRate, 8);
  assert.equal(t.shouldCreateEinvoice, true);
  assert.equal(t.feeInvoiceStatus, 'missing_invoice');
  assert.equal(t.journalBalanced, true);
  assert.equal(t.journalLines.find((l) => l.account === '1388')?.debit, 198_000);
  assert.equal(t.journalLines.find((l) => l.account === '6427')?.debit, 2_000);
  assert.equal(t.journalLines.find((l) => l.account === '3387')?.credit, t.subtotalAmount);
  assert.equal(t.journalLines.find((l) => l.account === '33311')?.credit, t.vatAmount);

  // Same business nature via bank (SePay): identical tax obligation, only cash account changes (1121 vs 1388)
  const bankT = evaluateAccountingTreatment({
    businessNature: 'service_prepayment',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    grossAmount: 200_000,
    date: '2026-12-08',
  }, policy);
  assert.equal(bankT.subtotalAmount, t.subtotalAmount);
  assert.equal(bankT.vatAmount, t.vatAmount);
  assert.equal(bankT.journalLines.find((l) => l.account === '1121')?.debit, 200_000);
});

test('evaluateAccountingTreatment prevents double revenue on intermediary settlement, escrow collection, consumption, bonus, compensation, and test', () => {
  const policy = defaultTaxPolicy();

  // Intermediary transfers 198k to bank -> ONLY Nợ 1121 / Có 1388, zero revenue, zero invoice
  const settle = evaluateAccountingTreatment({
    businessNature: 'intermediary_settlement',
    paymentChannel: 'sepay',
    grossAmount: 198_000,
    date: '2026-12-08',
  }, policy);
  assert.equal(settle.taxable, false);
  assert.equal(settle.subtotalAmount, 0);
  assert.equal(settle.vatAmount, 0);
  assert.equal(settle.shouldCreateEinvoice, false);
  assert.equal(settle.journalBalanced, true);
  assert.equal(settle.journalLines.find((l) => l.account === '1121')?.debit, 198_000);
  assert.equal(settle.journalLines.find((l) => l.account === '1388')?.credit, 198_000);

  // KiShop escrow collection: 400k -> TK 3388 liability, zero revenue, zero VAT, zero sales invoice
  const escrow = evaluateAccountingTreatment({
    businessNature: 'escrow_collection',
    serviceCode: 'ESCROW_PASSTHROUGH',
    paymentChannel: 'sepay',
    grossAmount: 400_000,
    date: '2026-12-08',
  }, policy);
  assert.equal(escrow.taxable, false);
  assert.equal(escrow.subtotalAmount, 0);
  assert.equal(escrow.vatAmount, 0);
  assert.equal(escrow.escrowLiabilityAmount, 400_000);
  assert.equal(escrow.shouldCreateEinvoice, false);
  assert.equal(escrow.journalBalanced, true);

  // KiShop marketplace settlement: 400k order, 8k platform fee (2%), ND 117 withholding (1% VAT + 0.5% PIT = 6k)
  const mp = evaluateAccountingTreatment({
    businessNature: 'marketplace_settlement',
    serviceCode: 'MARKETPLACE_FEE',
    paymentChannel: 'internal',
    grossAmount: 400_000,
    platformFeeAmount: 8_000,
    marketplace: { enabled: true, grossOrderAmount: 400_000, categoryCode: 'goods', sellerType: 'individual' },
    date: '2026-12-08',
  }, policy);
  assert.equal(mp.taxable, true);
  assert.equal(mp.invoiceTotalAmount, 8_000);
  assert.equal(mp.subtotalAmount + mp.vatAmount, 8_000);
  assert.equal(mp.marketplaceWithholding.vatAmount, 4_000);
  assert.equal(mp.marketplaceWithholding.pitAmount, 2_000);
  assert.equal(mp.sellerNetAmount, 386_000);
  assert.equal(mp.shouldCreateEinvoice, true);
  assert.equal(mp.journalBalanced, true);

  // Service consumption (hourly billing): 3387 -> 5113, NO 2nd VAT or invoice when prepayment invoiced on_payment
  const consume = evaluateAccountingTreatment({
    businessNature: 'service_consumption',
    serviceCode: 'HOSTING_SERVER',
    paymentChannel: 'internal',
    grossAmount: 108_000,
    date: '2026-12-08',
  }, policy);
  assert.equal(consume.taxable, false);
  assert.equal(consume.subtotalAmount, 100_000);
  assert.equal(consume.vatAmount, 0);
  assert.equal(consume.shouldCreateEinvoice, false);
  assert.equal(consume.journalLines.find((l) => l.account === '3387')?.debit, 100_000);
  assert.equal(consume.journalLines.find((l) => l.account === '5113')?.credit, 100_000);

  // Promotion bonus, compensation, internal test -> non-taxable, no sales invoice
  const promo = evaluateAccountingTreatment({ businessNature: 'promotion_bonus', customerCreditAmount: 100_000, grossAmount: 0, paymentChannel: 'internal' }, policy);
  assert.equal(promo.taxable, false);
  assert.equal(promo.shouldCreateEinvoice, false);
  assert.equal(promo.journalLines.find((l) => l.account === '6418')?.debit, 100_000);

  const comp = evaluateAccountingTreatment({ businessNature: 'compensation', customerCreditAmount: 37_333, grossAmount: 0, paymentChannel: 'internal' }, policy);
  assert.equal(comp.taxable, false);
  assert.equal(comp.shouldCreateEinvoice, false);
  assert.equal(comp.journalLines.find((l) => l.account === '811')?.debit, 37_333);

  const testTx = evaluateAccountingTreatment({ businessNature: 'internal_test', grossAmount: 50_000, paymentChannel: 'internal' }, policy);
  assert.equal(testTx.taxable, false);
  assert.equal(testTx.shouldCreateEinvoice, false);
  assert.equal(testTx.journalLines.length, 0);

  // Refund requires invoice adjustment
  const ref = evaluateAccountingTreatment({ businessNature: 'refund', serviceCode: 'WALLET_TOPUP', grossAmount: 108_000, paymentChannel: 'sepay', date: '2026-12-08' }, policy);
  assert.equal(ref.refundAmount, 108_000);
  assert.equal(ref.invoiceTiming, 'adjustment_required');
  assert.equal(ref.shouldCreateEinvoice, false);
  assert.equal(ref.journalBalanced, true);

  // Accountant-configurable timing flips consumption to on_completion when prepayment is deferred
  const deferredPolicy = mergeTaxPolicy({
    ...policy,
    invoiceTimingPolicy: {
      ...policy.invoiceTimingPolicy,
      approvalStatus: 'approved',
      approvedBy: 'Ke toan truong',
      rules: { ...policy.invoiceTimingPolicy.rules, service_prepayment: 'on_completion' },
    },
  });
  validateTaxPolicy(deferredPolicy);
  assert.equal(resolveInvoiceTiming('service_consumption', deferredPolicy).timing, 'on_completion');
  assert.equal(inferBusinessNature({ paymentChannel: 'admin_manual', eventType: 'wallet.topup' }), 'admin_real_payment');
});

test('parseIntermediaryStatementCsv parses TheSieuRe CSV with normal, wrong-denomination, and failed rows accurately', () => {
  const sampleCsv = [
    'Serial,Mã nạp,Mạng,Tổng gửi,Tổng thực,Phí,Phạt,Số tiền,Trạng thái,Ngày tạo,Request ID',
    '1001,111,VIETTEL,200000,200000,15,0,170000.0,1,2026-12-03 20:08:13,KMCNAPY9VUUS',
    '1002,222,VIETTEL,50000,10000,21,50,3950.0,2,2026-12-06 19:19:16,KMCNAPMXE2EJ',
    '1003,333,MOBIFONE,20000,0,17,0,0.0,3,2026-12-04 15:13:13,KMCNAPXVFWJK',
  ].join('\n');
  const parsed = parseIntermediaryStatementCsv(sampleCsv, 'thesieure');
  assert.equal(parsed.totalRows, 3);
  assert.equal(parsed.payableCount, 2);
  assert.equal(parsed.failedCount, 1);
  assert.equal(parsed.totals.actualAmount, 210_000);
  assert.equal(parsed.totals.feeAmount, 36_050);
  assert.equal(parsed.totals.netAmount, 173_950);
  assert.equal(parsed.rows[1].feeAmount, 6_050);
  assert.equal(parsed.rows[2].isPayable, false);
});

test('evaluateAccountingTreatment balances journals when priceIncludesVat is false across service, marketplace, consumption, and refund', () => {
  const policy = defaultTaxPolicy();

  // Prepayment exclusive of 8% VAT: subtotal 100,000 + VAT 8,000 = total customer payment 108,000, intermediary fee 2,000 -> net receivable 106,000
  const prepay = evaluateAccountingTreatment({
    businessNature: 'service_prepayment',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'thesieure',
    grossAmount: 100_000,
    gatewayFee: 2_000,
    priceIncludesVat: false,
    date: '2026-12-08',
  }, policy);
  assert.equal(prepay.subtotalAmount, 100_000);
  assert.equal(prepay.vatAmount, 8_000);
  assert.equal(prepay.grossAmount, 108_000);
  assert.equal(prepay.invoiceTotalAmount, 108_000);
  assert.equal(prepay.netReceivable, 106_000);
  assert.equal(prepay.journalBalanced, true);
  assert.equal(prepay.journalLines.find((l) => l.account === '1388')?.debit, 106_000);
  assert.equal(prepay.journalLines.find((l) => l.account === '6427')?.debit, 2_000);
  assert.equal(prepay.journalLines.find((l) => l.account === '3387')?.credit, 100_000);
  assert.equal(prepay.journalLines.find((l) => l.account === '33311')?.credit, 8_000);

  // Direct service sale exclusive of VAT via bank
  const sale = evaluateAccountingTreatment({
    businessNature: 'service_sale',
    serviceCode: 'HOSTING_SERVER',
    paymentChannel: 'sepay',
    grossAmount: 200_000,
    priceIncludesVat: false,
    date: '2026-12-08',
  }, policy);
  assert.equal(sale.subtotalAmount, 200_000);
  assert.equal(sale.vatAmount, 16_000);
  assert.equal(sale.grossAmount, 216_000);
  assert.equal(sale.netReceivable, 216_000);
  assert.equal(sale.journalBalanced, true);

  // Refund exclusive of VAT linked to original event
  const ref = evaluateAccountingTreatment({
    businessNature: 'refund',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    grossAmount: 100_000,
    priceIncludesVat: false,
    originalEventId: 'ev-orig-1',
    originalExternalId: 'ORD-ORIG-1',
    date: '2026-12-08',
  }, policy);
  assert.equal(ref.subtotalAmount, 100_000);
  assert.equal(ref.vatAmount, 8_000);
  assert.equal(ref.refundAmount, 108_000);
  assert.equal(ref.originalEventId, 'ev-orig-1');
  assert.equal(ref.originalExternalId, 'ORD-ORIG-1');
  assert.equal(ref.journalBalanced, true);

  // Marketplace settlement exclusive of VAT on platform fee
  const mp = evaluateAccountingTreatment({
    businessNature: 'marketplace_settlement',
    serviceCode: 'MARKETPLACE_FEE',
    paymentChannel: 'sepay',
    grossAmount: 500_000,
    platformFeeAmount: 50_000,
    priceIncludesVat: false,
    marketplace: { enabled: true, grossOrderAmount: 500_000, categoryCode: 'goods', sellerType: 'individual' },
    date: '2026-12-08',
  }, policy);
  assert.equal(mp.subtotalAmount, 50_000);
  assert.equal(mp.vatAmount, 4_000);
  assert.equal(mp.invoiceTotalAmount, 54_000);
  assert.equal(mp.journalBalanced, true);

  // Fee exceeding total payment must throw cleanly
  assert.throws(() => evaluateAccountingTreatment({
    businessNature: 'service_prepayment',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'thesieure',
    grossAmount: 50_000,
    gatewayFee: 60_000,
    date: '2026-12-08',
  }, policy), /Phí trung gian/);
});

test('calculateCitProjection enforces configurable previousYearRevenue, conservative 20% fallback, and strict SME exemption', () => {
  const basePolicy = defaultTaxPolicy();

  // Unknown previousYearRevenue -> falls back conservatively to 20%, warns, and never grants SME exemption without registrationDate
  const unknown = calculateCitProjection({ taxYear: 2026, profitBeforeTax: 100_000_000 }, basePolicy);
  assert.equal(unknown.previousYearRevenue, null);
  assert.equal(unknown.previousYearRevenueUnknown, true);
  assert.equal(unknown.baseRate, 0.20);
  assert.equal(unknown.smeExempt, false);
  assert.equal(unknown.payableCit, 20_000_000);
  assert.ok(unknown.warning.length > 0);

  // Configured previousYearRevenue in companyTaxProfile (10B -> 17% tier) and firstTimeSme = false -> no SME exemption
  const configuredPolicy = mergeTaxPolicy({
    ...basePolicy,
    companyTaxProfile: {
      ...basePolicy.companyTaxProfile,
      previousYearRevenue: 10_000_000_000,
      firstTimeSme: false,
      registrationDate: '2025-09-01',
    },
  });
  validateTaxPolicy(configuredPolicy);
  const tier17 = calculateCitProjection({ taxYear: 2026, profitBeforeTax: 100_000_000 }, configuredPolicy);
  assert.equal(tier17.previousYearRevenue, 10_000_000_000);
  assert.equal(tier17.previousYearRevenueSource, 'configured');
  assert.equal(tier17.baseRate, 0.17);
  assert.equal(tier17.smeExempt, false);
  assert.equal(tier17.payableCit, 17_000_000);

  // Large enterprise > 50B cannot receive SME exemption even if registrationDate is recent
  const largeEnterprise = calculateCitProjection({
    taxYear: 2026,
    previousYearRevenue: 60_000_000_000,
    profitBeforeTax: 100_000_000,
    registrationDate: '2025-09-01',
  }, basePolicy);
  assert.equal(largeEnterprise.baseRate, 0.20);
  assert.equal(largeEnterprise.smeExempt, false);
  assert.equal(largeEnterprise.payableCit, 20_000_000);
});

test('classifyBankTransaction prevents substring false positives and prioritizes customer paymentCode over settlement keywords', () => {
  const policy = defaultTaxPolicy();

  // Random word containing TSR substring must NOT trigger intermediary_settlement
  const substringFalsePos = classifyBankTransaction({
    content: 'KHACH HANG KHAOTSR99 CHUYEN KHOAN',
    transferType: 'in',
    amount: 100_000,
    transactionDate: '2026-12-08',
  }, policy);
  assert.equal(substringFalsePos.isIntermediarySettlement, false);

  // Customer transfer with a valid paymentCode AND a keyword like THESIEURE or TSR must stay customer payment, NOT intermediary_settlement
  const customerWithKeyword = classifyBankTransaction({
    content: 'MBVCB KMCNAPTSR01 nap tien TSR',
    paymentCode: 'KMCNAPTSR01',
    transferType: 'in',
    amount: 100_000,
    transactionDate: '2026-12-08',
  }, policy);
  assert.equal(customerWithKeyword.matchedCode, 'KMCNAPTSR01');
  assert.equal(customerWithKeyword.isIntermediarySettlement, false);
});

test('TNDN phân biệt doanh thu kỳ trước, dự kiến năm đầu, quyết toán năm đầu và kỳ trước 2025', () => {
  const policy = defaultTaxPolicy();
  const calc = (extra = {}) => calculateCitProjection({
    taxYear: 2026, profitBeforeTax: 100000000, registrationDate: '2026-03-12', ...extra,
  }, policy);
  assert.equal(calc({ currentYearRevenue: 3000000000 }).baseRate, 0.15);
  assert.equal(calc({ currentYearRevenue: 3000000001 }).baseRate, 0.17);
  assert.equal(calc({ currentYearRevenue: 50000000001 }).baseRate, 0.20);
  assert.equal(calc({ currentYearRevenue: 50000000 }).smeExempt, false);
  assert.equal(calc({ currentYearRevenue: 50000000, provisional: true }).baseRate, 0.20);
  assert.equal(calc({ currentYearRevenue: 50000000, registrationDate: '2027-01-01' }).baseRate, 0.20);
  assert.equal(calc({ currentYearRevenue: 50000000, registrationDate: '2026-02-30' }).baseRate, 0.20);
  assert.equal(calc({ previousYearRevenue: 1000000000, taxYear: 2024 }).baseRate, 0.20);
  assert.equal(calc({ previousYearRevenue: 1000000000, taxYear: 2025 }).baseRate, 0.15);
  policy.companyTaxProfile.reviewedCitRevenue = { 2026: 4000000000 };
  assert.equal(calc({ currentYearRevenue: 50000000, provisional: true }).baseRate, 0.17);
  assert.equal(calc({ currentYearRevenue: 5000000001, provisional: true }).baseRate, 0.20);
});

test('Nạp ví KiyoMC và trừ phí chỉ tính GTGT một lần theo thời điểm đã chọn', () => {
  const topup = { eventType: 'wallet.topup_paid', serviceCode: 'CLOUD_SERVER', grossAmount: 110000, date: '2027-02-01' };
  assert.equal(inferBusinessNature(topup), 'service_prepayment');
  assert.equal(inferBusinessNature({ ...topup, businessNature: 'escrow_collection' }), 'escrow_collection');
  assert.equal(inferBusinessNature({ ...topup, eventType: 'hosting.order_paid' }), 'service_sale');
  for (const timing of ['on_payment', 'on_completion']) {
    const policy = defaultTaxPolicy();
    policy.invoiceTimingPolicy.rules.service_prepayment = timing;
    const payment = evaluateAccountingTreatment({ ...topup, gatewayFee: 2000 }, policy);
    const consumption = evaluateAccountingTreatment({ ...topup, eventType: 'service.consumption', paymentChannel: 'internal' }, policy);
    assert.equal(payment.journalBalanced && consumption.journalBalanced, true);
    assert.equal(payment.netReceivable, 108000);
    assert.equal(payment.customerCreditAmount, 110000);
    assert.equal(payment.vatAmount + consumption.vatAmount, 10000);
    assert.equal(payment.invoiceTotalAmount + consumption.invoiceTotalAmount, 110000);
    assert.equal(payment.shouldCreateEinvoice, timing === 'on_payment');
    assert.equal(consumption.shouldCreateEinvoice, timing === 'on_completion');
    assert.equal(payment.journalLines.find(line => line.account === '3387').credit,
      consumption.journalLines.find(line => line.account === '3387').debit);
    assert.equal(consumption.journalLines.find(line => line.account === '5113').credit, 100000);
  }
});

test('classifyBankTransaction flags Apple/Google/Anthropic/Layer for FCT_REQUIRED while skipping domestic bank fees', () => {
  const policy = defaultTaxPolicy();
  const appleOut = classifyBankTransaction({
    content: 'RetailVISADN-889299-99-USD-635957712253-APPLE.COM/US-The 1161889290',
    transferType: 'out',
    amount: 2_577_957,
    transactionDate: '2026-12-25',
  }, policy);
  assert.ok(appleOut.flags.includes('FCT_REQUIRED'));
  assert.equal(appleOut.foreignVendor?.id, 'apple');

  const claudeOut = classifyBankTransaction({
    content: 'RetailVISADN-889291-554444-VND-Google Claude by Anth-The 1161889290',
    transferType: 'out',
    amount: 554_444,
    transactionDate: '2026-12-24',
  }, policy);
  assert.ok(claudeOut.flags.includes('FCT_REQUIRED'));

  const bankFeeOnApple = classifyBankTransaction({
    content: 'RetailVISADN-889299-99-USD-APPLE.COM/US-The 1161889290 (Phí dịch vụ ngân hàng)',
    transferType: 'out',
    amount: 34_029,
    transactionDate: '2026-12-25',
  }, policy);
  assert.equal(bankFeeOnApple.flags.includes('FCT_REQUIRED'), false);
  assert.equal(bankFeeOnApple.foreignVendor, null);
});
