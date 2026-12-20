import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeThreeWayVatReconciliation,
  computeVatClosingNetting,
  validateTaxReturnBeforeExport,
} from '../vatClosingAndReconcile.mjs';
import { defaultTaxPolicy } from '../taxPolicyEngine.mjs';

test('VAT keeps the original until a replacement is issued and includes separate adjustments', () => {
  const original = { id: 'a', status: 'issued', vat_amount: 5000 };
  const child = { id: 'b', parent_einvoice_id: 'a', adjustment_type: 'replace', vat_amount: 7000 };
  const portal = (...rows) => computeThreeWayVatReconciliation({ outputInvoices: [original, ...rows] }).output.portal;
  for (const status of ['draft', 'failed', 'cancelled', 'voided_draft', 'processing', 'queued']) {
    assert.equal(portal({ ...child, status }).vatAmount, 5000, status);
  }
  assert.equal(portal({ ...child, status: 'issued' }).vatAmount, 7000);
  assert.equal(portal({ ...child, status: 'issued', adjustment_type: 'adjust', vat_amount: -200 }).vatAmount, 4800);
  assert.equal(portal({ ...child, status: 'replaced' }, { id: 'c', parentEinvoiceId: 'b', status: 'issued', vatAmount: 8000 }).vatAmount, 8000);
  const result = computeThreeWayVatReconciliation({
    glEntries: [
      { creditAccount: '33311', amount: 5000 },
      { debitAccount: '33311', creditAccount: '131', amount: 200, sourceModule: 'einvoice_output_vat' },
      { debitAccount: '33311', creditAccount: '112', amount: 4800 },
    ],
  });
  assert.equal(result.output.ledger.vatAmount, 4800);
});

test('computeVatClosingNetting calculates exact BigInt netting when VAT payable > 0', () => {
  const res = computeVatClosingNetting({
    period: '2026-12',
    from: '2026-12-01',
    to: '2026-12-31',
    priorCarriedVat: 1_500_000,
    deductibleInputVat: 3_200_000,
    outputVat: 8_000_000,
    glEntries: [],
  });
  assert.equal(res.indicators.ct22_priorCarriedVat, 1_500_000);
  assert.equal(res.indicators.ct25_deductibleInputVat, 3_200_000);
  assert.equal(res.indicators.ct35_outputVat, 8_000_000);
  assert.equal(res.indicators.nettingAmount, 4_700_000);
  assert.equal(res.indicators.ct40_vatPayable, 3_300_000);
  assert.equal(res.indicators.ct43_vatCarryForward, 0);
  assert.equal(res.proposedEntry.debitAccount, '33311');
  assert.equal(res.proposedEntry.creditAccount, '1331');
  assert.equal(res.proposedEntry.amount, 4_700_000);
  assert.equal(res.alreadyPosted, false);
});

test('computeVatClosingNetting carries forward surplus input VAT into CT43', () => {
  const res = computeVatClosingNetting({
    period: '2026-12',
    from: '2026-12-01',
    to: '2026-12-31',
    priorCarriedVat: 2_000_000,
    deductibleInputVat: 5_000_000,
    outputVat: 4_500_000,
    glEntries: [
      { key: 'gl1', sourceModule: 'vat_netting_close', sourceReference: 'vat_netting:2026-12', voucherCode: 'KCTGT-202612', entryDate: '2026-12-31', amount: 4_500_000 },
    ],
  });
  assert.equal(res.indicators.nettingAmount, 4_500_000);
  assert.equal(res.indicators.ct40_vatPayable, 0);
  assert.equal(res.indicators.ct43_vatCarryForward, 2_500_000);
  assert.equal(res.alreadyPosted, true);
  assert.equal(res.existingVoucher.voucherCode, 'KCTGT-202612');
});

test('computeThreeWayVatReconciliation detects portal vs register vs GL discrepancies and 5M ineligible input invoices', () => {
  const res = computeThreeWayVatReconciliation({
    from: '2026-12-01',
    to: '2026-12-31',
    outputInvoices: [
      { id: 'o1', invoice_number: '101', issued_date: '2026-12-05', status: 'issued', subtotal_amount: 10_000_000, vat_amount: 1_000_000 },
      { id: 'o2', invoice_number: '102', issued_date: '2026-12-06', status: 'issued', subtotal_amount: 5_000_000, vat_amount: 500_000 },
    ],
    inputInvoices: [
      { id: 'i1', invoice_number: 'HD01', invoice_date: '2026-12-03', status: 'active', subtotal_amount: 6_000_000, vat_amount: 600_000, non_cash_eligible: 0, gl_posted: 0 },
      { id: 'i2', invoice_number: 'HD02', invoice_date: '2026-12-04', status: 'active', subtotal_amount: 4_000_000, vat_amount: 400_000, non_cash_eligible: 1, gl_posted: 1 },
    ],
    summaryTotals: { taxableRevenue: 15_000_000, outputVat: 1_500_000, totalPurchaseBase: 10_000_000, eligibleDeductibleInputVat: 400_000 },
    glEntries: [
      { entryDate: '2026-12-05', debitAccount: '131', creditAccount: '33311', amount: 1_000_000, voucherCode: '101', sourceModule: 'einvoice_output_vat', sourceReference: 'einvoice:o1' },
      { entryDate: '2026-12-04', debitAccount: '1331', creditAccount: '331', amount: 400_000, voucherCode: 'HD02', sourceModule: 'input_einvoice', sourceReference: 'input_einvoice:i2' },
    ],
  });
  assert.equal(res.output.portal.vatAmount, 1_500_000);
  assert.equal(res.output.ledger.vatAmount, 1_000_000);
  assert.equal(res.output.diffs.registerVsLedger, 500_000);
  assert.equal(res.output.unpostedCount, 1);
  assert.equal(res.input.ineligibleCount, 1);
  assert.equal(res.input.diffs.registerVsLedger, 0);
  assert.equal(res.overallStatus, 'mismatch');
});

test('validateTaxReturnBeforeExport flags invalid MST and structural errors with direct route fixes', () => {
  const policy = defaultTaxPolicy();
  policy.companyTaxProfile.taxCode = '123';
  policy.companyTaxProfile.companyName = '';
  const res = validateTaxReturnBeforeExport({
    formCode: '01_GTGT',
    period: '2026-12',
    from: '2026-12-01',
    to: '2026-12-31',
    policy,
    validation: { valid: false, errors: ['Thiếu thẻ ct35'] },
  });
  assert.equal(res.canExport, false);
  assert.equal(res.errorCount, 3);
  assert.ok(res.problems.some((p) => p.code === 'COMPANY_MST_INVALID' && p.route === '/admin/finance/tax/policy'));
});

test('VAT input uses stored deduction, non-cash evidence and posting keys', () => {
  const result = computeThreeWayVatReconciliation({
    inputInvoices: [
      { id: 'a', deductible_vat: 0, vat_amount: 110 },
      { id: 'b', deductible_vat: 1, vat_amount: 220, non_cash_required: 1, non_cash_compliant: 0 },
      { id: 'c', deductible_vat: 1, vat_amount: 330, gl_entry_key: 'gl-3' },
    ],
  });
  assert.equal(result.input.portal.totalVatAmount, 660);
  assert.equal(result.input.portal.eligibleVatAmount, 330);
  assert.equal(result.input.ineligibleCount, 2);
  assert.equal(result.input.unpostedCount, 2);
});

test('GTGT giữ từng ký hiệu, không ghép trùng số và phát hiện chênh lệch bù trừ nhau', () => {
  const outputInvoices = ['A', 'B'].map(id => ({ id, invoice_series: id, invoice_number: '001', status: 'issued', vat_amount: 100 }));
  const ledger = (voucherCode, amount, sourceReference) => ({ voucherCode, amount, sourceReference, debitAccount: '131', creditAccount: '33311' });
  const compare = (...glEntries) => computeThreeWayVatReconciliation({ outputInvoices, summaryTotals: { outputVat: 200 }, glEntries }).output;
  assert.equal(compare(ledger('001', 200)).unpostedCount, 2);
  const exact = compare(ledger('001', 100, 'einvoice:A'), ledger('B001', 100));
  assert.equal(exact.status, 'matched');
  const offset = compare(ledger('001', 130, 'einvoice:A'), ledger('B001', 70));
  assert.equal(offset.status, 'mismatch');
  assert.equal(offset.diffs.portalVsLedger, 0);
  assert.deepEqual(offset.discrepancySample.map(i => [i.invoiceSeries, i.difference]), [['A', -30], ['B', 30]]);
  assert.equal(compare(ledger('A001', 100, 'einvoice:old'), ledger('B001', 100)).unpostedCount, 1);
});

test('GTGT ghi đảo đúng kỳ, không đưa đảo kết chuyển hoặc nộp thuế vào doanh số', () => {
  const from = '2026-01-31';
  const to = '2026-02-01';
  const rows = [
    ['sale', 'einvoice_output_vat', '131', '33311', 120],
    ['adjustment', 'finance_document', '33311', '131', 20],
    ['purchase', 'input_einvoice', '1331', '331', 50],
    ['payment', 'cash_voucher', '33311', '112', 35],
    ['netting', 'vat_declaration_01_gtgt', '33311', '1331', 40],
    ['opening', 'opening_balance', '131', '33311', 10],
  ].flatMap(([key, sourceModule, debitAccount, creditAccount, amount]) => [
    { key, sourceModule, debitAccount, creditAccount, amount, entryDate: from, reversed: true, sourceReference: 'einvoice:' + key },
    { key: 'rev-' + key, sourceModule: 'journal_reversal', reversesEntryKey: key, amount, entryDate: to,
      lines: [{ account: creditAccount, debit: amount }, { account: debitAccount, credit: amount }] },
  ]);
  const compare = (start, end) => {
    const { output, input } = computeThreeWayVatReconciliation({ from: start, to: end, glEntries: rows });
    return [output.ledger.vatAmount, input.ledger.vatAmount];
  };
  assert.deepEqual(compare(from, from), [100, 50]);
  assert.deepEqual(compare(to, to), [-100, -50]);
  assert.deepEqual(compare(from, to), [0, 0]);
});
