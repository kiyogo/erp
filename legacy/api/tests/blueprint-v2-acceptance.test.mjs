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
import {
  buildList02TndnDraft,
  evaluateAmbiguousBankMatch,
  evaluateCitExemption1B,
  evaluateCitNonCashException,
  evaluateCitReduction30Pct,
  evaluateDeferredPaymentVat,
  evaluateInventoryPartialAndSerial,
  evaluateKiShopOrderSplit,
  evaluatePayrollPostApprovalVariance,
  evaluatePurchaseDecision,
  maskIdentityNumber,
  matchPurchaseCandidates,
  reconcileKiyoMcWallet,
  reevaluateCopiedLineVatRates,
  resolveEInvoiceErrorBranch,
  resolveEInvoicePendingDispatch,
} from '../purchaseDecisionEngine.mjs';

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

test('Case 02, 11, 13, 17, 18, 20 & Screen 03/09/11/12: INV-02 diff, auto-match, 02/TNDN draft, deferred VAT, KiyoMC, KiShop, and serial guard', () => {
  // Screen 03 / 11 / 12: auto-match single open purchase doc with 2 real payment tranches; never auto-pick when 2+ docs match
  const docs = [
    { id: 'doc-52', document_type: 'purchase', code: 'MH-052', partner_name: 'Máy tính A', tax_code: '0101234567', amount: 5_400_000, paid_amount: 5_400_000, document_date: '2026-12-15', status: 'Đã nhận hàng' },
  ];
  const payMap = new Map([['doc-52', [
    { id: 'p1', code: 'PC-1', date: '2026-12-14', amount: 2_000_000, method: 'Chuyển khoản ngân hàng' },
    { id: 'p2', code: 'PC-2', date: '2026-12-15', amount: 3_400_000, method: 'Chuyển khoản ngân hàng' },
  ]]]);
  const oneHit = matchPurchaseCandidates({ partnerName: 'Máy tính A', taxCode: '0101234567', grossInvoiceAmount: 5_400_000 }, docs, { paymentsByDocId: payMap });
  assert.equal(oneHit.autoSelected?.code, 'MH-052');
  assert.equal(oneHit.autoSelected?.payments.length, 2);
  assert.equal(oneHit.autoSelected?.remainingAmount, 0);

  const twoDocs = [
    ...docs,
    { id: 'doc-53', document_type: 'purchase', code: 'MH-053', partner_name: 'Máy tính A', tax_code: '0101234567', amount: 5_400_000, paid_amount: 0, document_date: '2026-12-16', status: 'Đã nhận hàng' },
  ];
  const twoHits = matchPurchaseCandidates({ partnerName: 'Máy tính A', taxCode: '0101234567', grossInvoiceAmount: 5_400_000 }, twoDocs);
  assert.equal(twoHits.candidates.length, 2);
  assert.equal(twoHits.autoSelected, null);

  // Screen 09: 02/TNDN draft masks personal ID number & sets deductible VAT = 0
  assert.equal(maskIdentityNumber('079123456789'), '07*******789');
  const draft02 = buildList02TndnDraft({ partnerName: 'Nguyễn Văn B', sellerIdNumber: '079123456789', amount: 6_000_000, documentDate: '2026-12-20', description: 'Máy chủ cũ' }, { companyName: 'KiyoVN', taxCode: '0109999999' });
  assert.equal(draft02.formCode, '02/TNDN');
  assert.equal(draft02.deductibleVat, 0);
  assert.equal(draft02.sellerIdMasked, '07*******789');

  // Case 11: Deferred payment contract before due date -> due date partial shortfall -> later settlement
  const defBefore = evaluateDeferredPaymentVat({ contractWritten: true, totalAmount: 10_800_000, vatAmount: 800_000, dueDate: '2027-01-31', asOfDate: '2026-12-30' });
  assert.equal(defBefore.phase, 'before_due_date');
  assert.equal(defBefore.deductibleVatNow, 800_000);
  const defShort = evaluateDeferredPaymentVat({ contractWritten: true, totalAmount: 10_800_000, vatAmount: 800_000, dueDate: '2027-01-31', asOfDate: '2027-02-05', paidNonCashByDueDate: 5_400_000 });
  assert.equal(defShort.phase, 'due_date_shortfall');
  assert.equal(defShort.adjustmentDownInDuePeriod, 400_000);
  const defLater = evaluateDeferredPaymentVat({ contractWritten: true, totalAmount: 10_800_000, vatAmount: 800_000, dueDate: '2027-01-31', asOfDate: '2027-03-05', paidNonCashByDueDate: 5_400_000, paidNonCashLater: 5_400_000, laterPaymentPeriod: '2027-03' });
  assert.equal(defLater.phase, 'later_settled_redeductible');
  assert.equal(defLater.reDeductibleInLaterPeriod, 400_000);

  // Case 13: Two payment outflows same amount near date different payees -> block auto-match
  const ambig = evaluateAmbiguousBankMatch([
    { id: 'b1', code: 'PC-1', amount: 5_400_000, payeeName: 'NCC Alpha' },
    { id: 'b2', code: 'PC-2', amount: 5_400_000, payeeName: 'NCC Beta' },
  ], { partnerName: 'NCC Alpha', amount: 5_400_000 });
  assert.equal(ambig.autoMatchAllowed, false);
  assert.equal(ambig.diagnostic?.code, 'PAY-08');

  // Case 17: KiyoMC duplicate gateway topup 100k + bonus 100k -> use 30k -> partial refund 20k
  const kmc = reconcileKiyoMcWallet({
    events: [
      { type: 'gateway_topup', providerTxId: 'TX1', accountId: 'MB', customerId: 'C1', amount: 100_000, promoBonus: 100_000 },
      { type: 'gateway_topup', providerTxId: 'TX1', accountId: 'MB', customerId: 'C1', amount: 100_000, promoBonus: 100_000 },
      { type: 'usage', amount: 30_000 },
      { type: 'partial_refund', amount: 20_000 },
    ],
  });
  assert.equal(kmc.realBankInflow, 100_000);
  assert.equal(kmc.realBalance, 50_000);
  assert.equal(kmc.bonusBalance, 100_000);
  assert.equal(kmc.usableBalance, 150_000);
  assert.equal(kmc.duplicateEvents.length, 1);
  assert.equal(kmc.invariantsBalanced, true);

  // Case 18: KiShop 90k order, 60% labor, 20% affiliate -> missing base rule triggers 10.800 đ comparison; intermediary holds dispute & reverses partial refund
  const ksAsk = evaluateKiShopOrderSplit({ orderAmount: 90_000, laborRate: 60, affiliateRate: 20 });
  assert.equal(ksAsk.needsRuleConfirmation, true);
  assert.equal(ksAsk.differenceAmount, 10_800);
  const ksEscrow = evaluateKiShopOrderSplit({ orderAmount: 100_000, model: 'intermediary', platformFeeRate: 15, disputeHoldAmount: 10_000, refundedAmount: 20_000 });
  assert.equal(ksEscrow.platformRevenueCandidate, 12_000); // 15% of 80k net, NEVER 100k gross!
  assert.equal(ksEscrow.sellerPayableNet, 58_000); // 80k - 12k fee - 10k dispute hold

  // Case 20: Order 10, receive 8, duplicate serial scan blocked
  const inv20 = evaluateInventoryPartialAndSerial({
    orderedQty: 10,
    receivedQty: 8,
    scannedSerials: ['SN-01', 'SN-02', 'SN-09'],
    alreadyAssignedSerials: ['SN-09'],
  });
  assert.equal(inv20.openRemainingQty, 2);
  assert.equal(inv20.blocked, true);
  assert.deepEqual(inv20.duplicateSerials, ['SN-09']);

  // Case 02 contract in index.mjs returns structured INV-02 conflict diff
  const indexSrc = readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
  assert.match(indexSrc, /'INV-02'/);
  assert.match(indexSrc, /payment-tranches/);

  // Every accounting invariant alert code has an explicit resolver in alertQuickResolveEngine.mjs (never false empty state)
  const invSrc = readFileSync(new URL('../accountingInvariants.mjs', import.meta.url), 'utf8');
  const qrSrc = readFileSync(new URL('../alertQuickResolveEngine.mjs', import.meta.url), 'utf8');
  const ctxSrc = readFileSync(new URL('../contextualAlertsEngine.mjs', import.meta.url), 'utf8');
  const invariantCodes = [...new Set([...invSrc.matchAll(/code:\s*'([A-Z0-9_]+)'/g)].map((m) => m[1]))];
  for (const code of invariantCodes) {
    assert.ok(qrSrc.includes(code), `Invariant alert ${code} must be handled in alertQuickResolveEngine.mjs`);
  }
  assert.match(qrSrc, /dialogKind === 'rename_shop_source'/);
  assert.match(ctxSrc, /countBasedInvariantCodes/);
});

test('AlertQuickResolve runtime: buildAlertPrefill handles invariant alerts without ReferenceError or empty state', async () => {
  const { buildAlertPrefill } = await import('../alertQuickResolveEngine.mjs');
  const stubRows = {
    'al-dup': { id: 'al-dup', alert_code: 'DUPLICATE_SHOP_SOURCE_NAME', module_key: 'ledger', entity_type: 'workflow_summary', entity_id: 'dup', severity: 'warning', title: '1 tên Nguồn thu đang bị trùng', message: 'KIYOMC <-> MAMMC', variance_amount: 0, action_payload_json: '{}' },
    'al-out': { id: 'al-out', alert_code: 'BANK_OUT_WITHOUT_CASH_VOUCHER', module_key: 'bank', entity_type: 'workflow_summary', entity_id: 'out', severity: 'error', title: '2 khoản tiền ra chưa ghi sổ', message: 'FT1; FT2', variance_amount: 1911300, action_payload_json: '{}' },
    'al-112': { id: 'al-112', alert_code: 'GL_SUBLEDGER_BANK_MISMATCH', module_key: 'ledger', entity_type: 'workflow_summary', entity_id: '112', severity: 'error', title: 'Sổ Cái TK 112 lệch', message: 'Lệch 1.911.300 đ', variance_amount: 1911300, action_payload_json: '{}' },
    'al-gl': { id: 'al-gl', alert_code: 'GL_UNBALANCED_OR_EMPTY_ACCOUNT', module_key: 'ledger', entity_type: 'workflow_summary', entity_id: 'gl', severity: 'blocker', title: 'Bút toán mất cân đối', message: 'Nợ != Có', variance_amount: 50000, action_payload_json: '{"route":"/admin/finance/accounting/ledger"}' },
  };
  const stubDb = {
    prepare(sql) {
      return {
        async get(arg) {
          if (sql.includes('FROM contextual_alerts WHERE id = ?')) return stubRows[arg] || null;
          return null;
        },
        async all() {
          if (sql.includes('FROM shop_sources')) {
            return [
              { id: 's1', code: 'KIYOMC', name: 'Nguồn thu kiyomc', status: 'active' },
              { id: 's2', code: 'SYS-20261226-248A39DC', name: 'KIYOMC', status: 'active' },
            ];
          }
          if (sql.includes('FROM shop_source_products')) {
            return [
              { shop_id: 's1', code: 'DV1', name: 'Cloud Server KiyoMC', payment_code_prefix: 'KMCNAP' },
              { shop_id: 's2', code: 'SP-01', name: 'Cloud Server MAMMC', payment_code_prefix: 'MAM' },
            ];
          }
          if (sql.includes('FROM tax_hub_bank_transactions')) {
            return [
              { id: 'b1', reference_code: 'FT1', transaction_date: '2026-12-30', amount: 1581300, content: 'RAM X2 8GB', reconcile_status: 'pending' },
              { id: 'b2', reference_code: 'FT2', transaction_date: '2026-12-30', amount: 330000, content: 'QG MBFT', reconcile_status: 'pending' },
            ];
          }
          return [];
        },
      };
    },
  };

  const dup = await buildAlertPrefill(stubDb, 'al-dup');
  assert.equal(dup.dialogKind, 'rename_shop_source');
  assert.equal(dup.affectedItems.length, 2);
  assert.equal(dup.affectedItems[1].values.name, 'MAMMC');

  const outPf = await buildAlertPrefill(stubDb, 'al-out');
  assert.equal(outPf.dialogKind, 'navigate_invariant_review');
  assert.equal(outPf.affectedItems.length, 2);
  assert.match(outPf.route, /openBankSync=1&transferType=out/);

  const gl112 = await buildAlertPrefill(stubDb, 'al-112');
  assert.equal(gl112.dialogKind, 'navigate_invariant_review');
  assert.equal(gl112.affectedItems.length, 2);

  const glUnbal = await buildAlertPrefill(stubDb, 'al-gl');
  assert.equal(glUnbal.dialogKind, 'navigate_invariant_review');
  assert.equal(glUnbal.affectedItems.length, 1);
  assert.equal(glUnbal.route, '/admin/finance/general/ledger?tab=compiler');
});

test('Blueprint V2 2026 legal rules & Cases 12, 19, 21, 24: ND 441, ND 141, ND 398, TT 91, copy 8%, payroll variance, OUT-11, expired delegation', () => {
  // Ref [1] ND 441/2026: never auto-exempt by company address and never extrapolate to VAT
  const ex441Missing = evaluateCitNonCashException({ taxYear: 2026, amount: 6_000_000, companyAddress: 'Gia Lai' });
  assert.equal(ex441Missing.citExceptionApplicable, false);
  assert.equal(ex441Missing.vatExemptedByCitRule, false);
  assert.equal(ex441Missing.status, 'review_missing_facts');
  const ex441Ok = evaluateCitNonCashException({
    taxYear: 2026,
    amount: 6_000_000,
    recipientType: 'ca_nhan_thu_huong',
    currentResidenceAtPayment: 'xa_vung_kho_khan',
    exceptionClause: 'diem_d_khoan_1_dieu_9',
    evidenceVerified: true,
  });
  assert.equal(ex441Ok.citExceptionApplicable, true);
  assert.equal(ex441Ok.vatExemptedByCitRule, false); // NEVER exempts VAT

  // Ref [6] ND 141/2026 Art 2: <= 1B annualized check, blocks single-channel guess and related parties
  const ex1bSingle = evaluateCitExemption1B({ priorYearRevenue: 400_000_000, singleChannelOnly: true, hasRelatedParties: false });
  assert.equal(ex1bSingle.eligible, false);
  const ex1bShortOver = evaluateCitExemption1B({ currentYearRevenue: 600_000_000, operatingMonths: 6, isNewCompany: true, hasRelatedParties: false });
  assert.equal(ex1bShortOver.annualizedRevenue, 1_200_000_000);
  assert.equal(ex1bShortOver.eligible, false);
  const ex1bOk = evaluateCitExemption1B({ priorYearRevenue: 850_000_000, operatingMonths: 12, hasRelatedParties: false });
  assert.equal(ex1bOk.eligible, true);

  // Ref [7] ND 398/2026: 30% reduction on tax payable AFTER incentives (<= 10B, 2026/2027), never 30% of revenue
  const red30 = evaluateCitReduction30Pct({ taxYear: 2026, annualRevenue: 4_000_000_000, citPayableAfterIncentives: 100_000_000, alreadyExemptAmount: 50_000_000 });
  assert.equal(red30.eligible, true);
  assert.equal(red30.reductionAmount, 30_000_000);
  assert.equal(red30.finalCitPayable, 70_000_000);
  assert.equal(evaluateCitReduction30Pct({ taxYear: 2028, annualRevenue: 4_000_000_000, citPayableAfterIncentives: 100_000_000 }).eligible, false);

  // Ref [4] ND 254/2026 & TT 91/2026 Art 10: POS cash-register e-invoice has dedicated error branch
  const posErr = resolveEInvoiceErrorBranch({ invoiceKind: 'pos_mtt', errorField: 'amount', originalInvoiceNo: '0000123' });
  assert.equal(posErr.branch, 'pos_cash_register_tt91_art10');
  assert.equal(posErr.doubleCountGuarded, true);

  // Case 12 (NQ 204/2025): Copying 8% reduced doc from Dec 2026 to 2027-01-01 resets 8% -> 10%, preserves KCT/KKKNT/0%/5%
  const copied = reevaluateCopiedLineVatRates({
    sourceDate: '2026-12-28',
    targetDate: '2027-01-01',
    lines: [{ name: 'Cloud Server', vatRate: 8 }, { name: 'Phần mềm', vatRate: -2 }, { name: 'Hàng 5%', vatRate: 5 }],
  });
  assert.equal(copied.crossedExpiry, true);
  assert.equal(copied.lines[0].vatRate, 10);
  assert.equal(copied.lines[1].vatRate, -2);
  assert.equal(copied.lines[2].vatRate, 5);
  assert.equal(copied.diagnostics[0].code, 'VAT-05');

  // Case 19: Post-approval attendance change produces variance queue requiring re-approval, never doubling payout
  const pv = evaluatePayrollPostApprovalVariance({
    approvedRows: [{ employeeId: 'e1', employeeName: 'A', workDays: 22, netPay: 10_000_000, paidAmount: 10_000_000 }],
    updatedRows: [{ employeeId: 'e1', employeeName: 'A', workDays: 23, netPay: 10_450_000 }],
  });
  assert.equal(pv.requiresReapproval, true);
  assert.equal(pv.variances[0].adjustmentDelta, 450_000);
  assert.equal(pv.duplicatePaymentBlocked, true);

  // Case 21 (OUT-11): Network drop after signing blocks new request ID until old request ID is queried
  const out11 = resolveEInvoicePendingDispatch({ existingRequestId: 'REQ-20261230-01', providerLookupResult: null });
  assert.equal(out11.status, 'unknown_pending_lookup');
  assert.equal(out11.allowNewDispatch, false);
  assert.equal(out11.diagnostic.code, 'OUT-11');

  // Case 24 + Quick Search + Camera Handoff contracts present in index.mjs
  const indexSrc = readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
  assert.match(indexSrc, /record\.expiresAt \|\| record\.validUntil/);
  assert.match(indexSrc, /\/search\/quick/);
  assert.match(indexSrc, /\/finance\/camera-handoff\/sessions/);
  assert.match(indexSrc, /\/finance\/policy\/evaluate-2026-rules/);
});

