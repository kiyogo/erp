import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseVietnameseEInvoiceXml, evaluateInputEInvoiceCompliance } from '../inputEInvoiceRules.mjs';
import { evaluateAccountingCompiler, COMPILER_STATUS } from '../accountingCompiler.mjs';
import { OFFICIAL_TAX_RULE_VERSIONS, classifyInputVatStatus, resolveHolidayAdjustedDeadline } from '../taxRuleCatalog.mjs';
import { buildPrepaidSchedule } from '../prepaidRules.mjs';
import { evaluateServerAssemblyBom } from '../assetRules.mjs';
import { buildHtkkXml, defaultTaxPolicy, validateHtkkXml } from '../taxPolicyEngine.mjs';
import { vatRateProblem } from '../vatRules.mjs';
import { evaluatePurchaseDecision } from '../purchaseDecisionEngine.mjs';

test('Case 01-05 & #17: XML signature tag stays unverified until cryptographically verified, and KKKNT/KCT/0% stay distinct', () => {
  const xml = `
    <HDon><DLHDon>
      <TTChung><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon><SHDon>00000084</SHDon><NLap>2026-12-15</NLap><HTTToan>TM/CK</HTTToan><DVTTe>VND</DVTTe></TTChung>
      <NDHDon>
        <NBan><Ten>Nha cung cap A</Ten><MST>0101234567</MST></NBan>
        <NMua><Ten>Kiyo Group</Ten><MST>0109999999</MST></NMua>
        <DSHHDVu>
          <HHDVu><STT>1</STT><TChat>1</TChat><THHDVu>Linh kien</THHDVu><SLuong>1</SLuong><DGia>5000000</DGia><ThTien>5000000</ThTien><TSuat>8%</TSuat><TThue>400000</TThue></HHDVu>
          <HHDVu><STT>2</STT><TChat>1</TChat><THHDVu>Le phi ten mien .vn</THHDVu><SLuong>1</SLuong><DGia>350000</DGia><ThTien>350000</ThTien><TSuat>KCT</TSuat><TThue>0</TThue></HHDVu>
          <HHDVu><STT>3</STT><TChat>1</TChat><THHDVu>Khoan khong ke khai</THHDVu><SLuong>1</SLuong><DGia>100000</DGia><ThTien>100000</ThTien><TSuat>KKKNT</TSuat><TThue>0</TThue></HHDVu>
        </DSHHDVu>
        <TToan><TgTCThue>5450000</TgTCThue><TgTThue>400000</TgTThue><TgTTTBSo>5850000</TgTTTBSo></TToan>
      </NDHDon>
    </DLHDon><Signature><SignatureValue>MOCK</SignatureValue></Signature></HDon>`;
  const parsed = parseVietnameseEInvoiceXml(xml);
  assert.equal(parsed.hasDigitalSignature, true);
  assert.equal(parsed.hasSignatureTag, true);
  assert.equal(parsed.signatureVerified, false);
  assert.equal(parsed.signatureStatus, 'unverified');
  assert.equal(parsed.lookupStatus, 'not_checked');
  assert.equal(parsed.vatGroups.some((g) => g.vatRate === 8 && g.vatAmount === 400000), true);
  assert.equal(parsed.vatGroups.some((g) => g.vatRate === -2 && g.subtotalAmount === 350000), true);
  assert.equal(parsed.vatGroups.some((g) => g.vatRate === -1 && g.subtotalAmount === 100000), true);
});

test('Case 06, 09, 10, 12: buyer MST mismatch, 5M non-cash threshold (TM/CK never self-passes), and 8% expiry on 2027-01-01', () => {
  // 4,999,999 vs 5,000,000 vs 5,000,001
  assert.equal(evaluateInputEInvoiceCompliance({ invoiceDate: '2026-12-15', totalAmount: 4_999_999, vatAmount: 370_370, paymentMethod: 'TM' }, { hasBankPayment: false }).nonCashRequired, false);
  assert.equal(evaluateInputEInvoiceCompliance({ invoiceDate: '2026-12-15', totalAmount: 5_000_000, vatAmount: 370_370, paymentMethod: 'TM/CK' }, { hasBankPayment: false }).nonCashCompliant, false);
  assert.equal(evaluateInputEInvoiceCompliance({ invoiceDate: '2026-12-15', totalAmount: 5_000_001, vatAmount: 370_370, paymentMethod: 'CK' }, { hasBankPayment: true }).nonCashCompliant, true);

  // Buyer MST mismatch
  const mstCheck = classifyInputVatStatus({
    invoice_date: '2026-12-15', vat_rate: 8, vat_amount: 400_000, total_amount: 5_400_000,
    seller_tax_code: '0101234567', buyer_tax_code: '0109999999', has_digital_signature: true, deductible_vat: true, non_cash_compliant: true,
  }, { companyTaxCode: '0108888888' });
  assert.equal(mstCheck.code, 'non_deductible');

  // 8% valid on 2026-12-31, rejected on 2027-01-01
  assert.equal(vatRateProblem(8, '2026-12-31'), '');
  assert.ok(vatRateProblem(8, '2027-01-01'));
});

test('Tax catalog includes all Blueprint V2 legal references and holiday-shifted Q4/2026 deadline', () => {
  const codes = new Set(OFFICIAL_TAX_RULE_VERSIONS.map((r) => r.ruleCode));
  for (const required of ['CIT-ND441-74VBHN', 'CIT-EXEMPT-1B-ND141', 'CIT-REDUCTION-30PCT-ND398', 'VAT-INPUT-67VBHN', 'EINVOICE-ND254-TT91', 'TAX-FORMS-TT89-QD2551', 'CIT-LIST-02-TT20']) {
    assert.ok(codes.has(required), `Missing legal rule ${required}`);
  }
  // 2027-01-31 is Sunday -> shifts to Monday 2027-02-01
  assert.equal(resolveHolidayAdjustedDeadline('2027-01-31'), '2027-02-01');
});

test('Accounting compiler maps Rust-style codes and excludes shipping fees from TAX-B4-005 asset total', () => {
  const out = evaluateAccountingCompiler({
    docs: [
      { id: 'd1', document_type: 'purchase', code: 'DMH-SHIP', partner_name: 'Ship', description: 'THANH PHI SHIP MAY TINH', amount: 84_000, vat_amount: 0, document_date: '2026-12-20', status: 'Đã nhận hàng' },
      { id: 'd2', document_type: 'purchase', code: 'DMH-PC', partner_name: 'Shop', description: 'RAM SSD server node', amount: 1_000_000, vat_amount: 0, document_date: '2026-12-20', status: 'Đã nhận hàng' },
    ],
    docMetaRows: [
      { record_key: 'd1', payload_json: JSON.stringify({ terms: { invoiceMode: 'without_invoice', citNonDeductible: true } }) },
      { record_key: 'd2', payload_json: JSON.stringify({ terms: { invoiceMode: 'without_invoice', citNonDeductible: true } }) },
    ],
    glRows: [],
  });
  assert.equal(out.taxProjection.b4AssetValueNotExpensedYet, 1_000_000);
  for (const check of out.checks) {
    assert.match(check.compilerCode, /^(ORG|INV|VAT|CIT|PAY|GL|PER|OUT|RET)-\d{2,3}$/);
  }
  const payrollCheck = out.checks.find((c) => c.code === 'PAYROLL-012');
  assert.equal(payrollCheck.status, COMPILER_STATUS.NOT_CHECKED);
});

test('Prepaid 242 schedule sums exactly and Server BOM catches double counting', () => {
  const schedule = buildPrepaidSchedule({ totalAmount: 1_272_000, startDate: '2026-12-15', months: 12, mode: 'monthly' });
  assert.equal(schedule.reduce((s, r) => s + r.amount, 0), 1_272_000);

  const bom = evaluateServerAssemblyBom(
    [{ key: 'srv1', name: 'Thiet bi X', originalPrice: 1_500_000 }, { key: 'ram1', name: 'RAM 32GB', originalPrice: 1_500_000 }],
    [{ parent_asset_key: 'srv1', child_asset_key: 'ram1', original_cost: 1_500_000 }],
  );
  assert.equal(bom.issues.length, 1);
  assert.equal(bom.doubleCountedValue, 1_500_000);
});

test('Case 14, 15, 19, 24, 27: server contracts enforce atomic attach-invoice, multi-payment links, B4 preservation, and draft HTKK label', () => {
  const indexSrc = readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
  assert.match(indexSrc, /upsertNormalizedInputInvoiceInTx/);
  assert.match(indexSrc, /retainedB4Reasons/);
  assert.match(indexSrc, /verifiedNonCashCompliant/);
  assert.match(indexSrc, /linkedCashList\.sort/);

  const alertSrc = readFileSync(new URL('../alertQuickResolveEngine.mjs', import.meta.url), 'utf8');
  assert.match(alertSrc, /eligible_02_tndn/);
  assert.match(alertSrc, /confirmedDisallowed/);

  const taxHubSrc = readFileSync(new URL('../taxHub.mjs', import.meta.url), 'utf8');
  assert.match(taxHubSrc, /officialSendAllowed:\s*false/);
  assert.match(taxHubSrc, /HTKK_BAN_KIEM_TRA_/);

  const xml = buildHtkkXml('01_GTGT', {
    taxCode: '0101234567', companyName: 'Kiyo Test', period: 'Q4/2026', periodType: 'Q',
    fromDate: '2026-10-01', toDate: '2026-12-31',
    ct22: 0, ct23: 0, ct24: 0, ct25: 0, ct26: 0, ct27: 0, ct28: 0, ct29: 0, ct30: 0, ct31: 0, ct32: 0, ct33: 0, ct34: 0, ct35: 0, ct36: 0, ct37: 0, ct38: 0, ct39a: 0, ct40a: 0, ct40b: 0, ct40: 0, ct41: 0, ct42: 0, ct43: 0,
  }, defaultTaxPolicy());
  assert.equal(validateHtkkXml('01_GTGT', xml).windowsHtkkValidationStatus, 'pending_windows_validation');
});

test('Purchase Decision Engine: INV-04 double VAT 432k, VAT-026 5.3M same-seller-day, CIT-07, and 02/TNDN branches', () => {
  // INV-04: 5.4M gross accidentally pasted into pre-tax subtotal with 8% VAT (432k)
  const inv04 = evaluatePurchaseDecision({
    invoiceAnswer: 'pdf',
    subtotalAmount: 5_400_000,
    vatAmount: 432_000,
    grossInvoiceAmount: 5_400_000,
    documentDate: '2026-12-15',
  });
  const d04 = inv04.diagnostics.find((d) => d.code === 'INV-04');
  assert.ok(d04);
  assert.equal(d04.affectedAmount, 432_000);
  assert.equal(d04.fixActions[0].value, 4_968_000);

  // VAT-026: 2.9M existing + 2.4M current = 5.3M same seller same day cash payment
  const vat026 = evaluatePurchaseDecision({
    invoiceAnswer: 'xml',
    partnerName: 'May tinh A',
    documentDate: '2026-12-15',
    amount: 2_400_000,
    paid: true,
    paymentMethod: 'TM',
  }, [{ id: 'doc-1', document_type: 'purchase', code: 'MH-021', partner_name: 'May tinh A', document_date: '2026-12-15', amount: 2_900_000, status: 'Đã nhận hàng' }]);
  const d26 = vat026.diagnostics.find((d) => d.code === 'VAT-026');
  assert.ok(d26);
  assert.equal(d26.affectedAmount, 5_300_000);
  assert.equal(d26.severity, 'blocking');
  assert.ok(d26.fixActions.some((a) => a.id === 'keep_cash_factual'));

  // Personal own used asset vs store not issued vs household business vs direct producer
  const ownAsset = evaluatePurchaseDecision({ invoiceAnswer: 'none', sellerType: 'personal_asset', sellerUsedAsset: 'yes', amount: 6_000_000 });
  assert.equal(ownAsset.list02TndnEligible, true);
  assert.equal(ownAsset.deductibleVatFromList02, 0);
  assert.equal(ownAsset.autoActionsDisabled.autoReceiveGoods, false);

  const resell = evaluatePurchaseDecision({ invoiceAnswer: 'none', sellerType: 'personal_asset', sellerUsedAsset: 'no', amount: 6_000_000 });
  assert.equal(resell.branchKey, 'missing_required_invoice');
  assert.equal(resell.list02TndnEligible, false);

  const hh = evaluatePurchaseDecision({ invoiceAnswer: 'none', sellerType: 'household_business', amount: 6_000_000 });
  assert.equal(hh.branchKey, 'household_business');
  assert.equal(hh.list02TndnEligible, false);
  assert.ok(hh.diagnostics.some((d) => d.code === 'CIT-07'));

  const prod = evaluatePurchaseDecision({ invoiceAnswer: 'none', sellerType: 'direct_producer', amount: 6_000_000 });
  assert.equal(prod.branchKey, 'direct_producer');
  assert.ok(prod.diagnostics.some((d) => d.code === 'CIT-07'));
});

