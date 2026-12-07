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

test('evaluateAccountingTreatment separates gross, intermediary fee, net receivable, revenue, VAT and balances double-entry journals', () => {
  const policy = defaultTaxPolicy();
  assert.equal(BUSINESS_NATURES.length, 11);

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
