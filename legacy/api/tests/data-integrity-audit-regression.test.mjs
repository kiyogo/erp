import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeElevenPointAuditReport } from '../misaGapP1Engine.mjs';
import { computeThreeWayVatReconciliation } from '../vatClosingAndReconcile.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(__dirname, '..');

test('static guardrail: zero wrong collection_records scope queries or nonexistent table/property reads across legacy/api', () => {
  const mjsFiles = fs.readdirSync(apiRoot).filter((f) => f.endsWith('.mjs'));
  const violations = [];
  for (const file of mjsFiles) {
    const content = fs.readFileSync(path.join(apiRoot, file), 'utf8');
    const checks = [
      { re: /collection_records\s+WHERE\s+scope\s*=\s*'(finance_documents|finance_input_einvoices|crm_contacts)'/i, label: 'wrong collection_records scope (real SQL table exists)' },
      { re: /\bFROM\s+cash_transactions\b/i, label: 'nonexistent cash_transactions table (use finance_cash_transactions)' },
      { re: /\blayers\?\.portal\b/, label: 'nonexistent threeWay.layers.portal property (use output/input.portal)' },
    ];
    for (const c of checks) {
      if (c.re.test(content)) {
        violations.push(`${file}: ${c.label}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('computeElevenPointAuditReport reads asset originalPrice and excludes replaced parent e-invoices', () => {
  const report = computeElevenPointAuditReport({
    from: '2026-01-01',
    to: '2026-12-31',
    glEntries: [
      {
        key: 'einvoice:child-1:rev',
        entryDate: '2026-12-16',
        debitAccount: '131',
        creditAccount: '511',
        amount: 100000,
        status: 'Đã ghi sổ cái',
      },
      {
        key: 'einvoice:child-1:vat',
        entryDate: '2026-12-16',
        debitAccount: '131',
        creditAccount: '33311',
        amount: 10000,
        status: 'Đã ghi sổ cái',
      },
    ],
    assets: [
      {
        code: 'TS-01',
        name: 'Server X99',
        originalPrice: 5437800,
        accumulatedDepreciation: 6000000,
      },
    ],
    outputEInvoices: [
      {
        id: 'parent-1',
        status: 'issued',
        issued_date: '2026-12-15',
        vat_amount: 8000,
        total_amount: 108000,
      },
      {
        id: 'child-1',
        parent_einvoice_id: 'parent-1',
        status: 'issued',
        issued_date: '2026-12-16',
        vat_amount: 10000,
        total_amount: 110000,
      },
    ],
  });

  const g5 = report.groups.find((g) => g.code === 'G05_FIXED_ASSETS');
  assert.ok(g5, 'Group 5 must exist');
  assert.equal(g5.issueCount, 1, 'Group 5 must detect over-depreciated asset using originalPrice');

  const g7 = report.groups.find((g) => g.code === 'G07_VAT_TAX');
  assert.ok(g7, 'Group 7 must exist');
  assert.equal(g7.issueCount, 0, 'Group 7 must exclude superseded parent e-invoice and reconcile 10,000 == 10,000');
  assert.equal(g7.status, 'passed');
});

test('computeThreeWayVatReconciliation returns output/input portal, register, and ledger VAT accurately', () => {
  const rec = computeThreeWayVatReconciliation({
    from: '2026-01-01',
    to: '2026-12-31',
    outputInvoices: [
      { id: 'inv-1', status: 'issued', issued_date: '2026-12-15', invoice_number: '101', subtotal_amount: 100000, vat_amount: 10000 },
      { id: 'inv-old', status: 'replaced', issued_date: '2026-12-14', invoice_number: '100', subtotal_amount: 92593, vat_amount: 7407 },
    ],
    inputInvoices: [],
    summaryTotals: { taxableRevenue: 100000, outputVat: 10000, totalPurchaseBase: 0, eligibleDeductibleInputVat: 0 },
    glEntries: [
      {
        entryDate: '2026-12-15',
        debitAccount: '131',
        creditAccount: '33311',
        amount: 10000,
        voucherCode: 'C26TKN101',
        sourceModule: 'einvoice_output_vat',
        sourceReference: 'einvoice:inv-1',
        status: 'Đã ghi sổ cái',
      },
    ],
  });
  assert.equal(rec.output.portal.vatAmount, 10000);
  assert.equal(rec.output.register.vatAmount, 10000);
  assert.equal(rec.output.ledger.vatAmount, 10000);
  assert.equal(rec.output.diffs.portalVsLedger, 0);
  assert.equal(rec.output.status, 'matched');
});

test('source invariants: taxHub, alertQuickResolveEngine, shopSourcesEngine, and index.mjs preserve 1388 wallet, GL sync, and shop inheritance', () => {
  const taxHubSrc = fs.readFileSync(path.join(apiRoot, 'taxHub.mjs'), 'utf8');
  assert.match(taxHubSrc, /export async function syncEInvoicesToGeneralLedger/);
  assert.match(taxHubSrc, /removedReplacedCount/);
  assert.match(taxHubSrc, /inheritedShopId/);
  assert.match(taxHubSrc, /startsWith\('1388'\)/);

  const resolveSrc = fs.readFileSync(path.join(apiRoot, 'alertQuickResolveEngine.mjs'), 'utf8');
  assert.match(resolveSrc, /source_account_id/);
  assert.match(resolveSrc, /finance_general_ledger/);
  assert.match(resolveSrc, /companionOrderLink/);

  const shopSrc = fs.readFileSync(path.join(apiRoot, 'shopSourcesEngine.mjs'), 'utf8');
  assert.match(shopSrc, /resolveOrgUnitNameById/);
  assert.match(shopSrc, /replacedParentIds/);

  const indexSrc = fs.readFileSync(path.join(apiRoot, 'index.mjs'), 'utf8');
  assert.match(indexSrc, /allowedCashPrefixes\.push\('1388'\)/);
  assert.match(indexSrc, /rec\.output\?\.portal\?\.vatAmount/);
});

test('G06 kiểm tra dư Nợ 242 không có lịch, bỏ qua thẻ tương lai và chứng từ nháp', () => {
  const debit = { entryDate: '2026-01-03', debitAccount: '242', creditAccount: '112', amount: 1200000 };
  const credit = { entryDate: '2026-02-28', debitAccount: '6427', creditAccount: '242', amount: 100000, sourceReference: 'prepaid:a:2026-02' };
  const check = (prepaids, entries) => computeElevenPointAuditReport({
    from: '2026-02-01', to: '2026-02-28', glEntries: [debit, ...entries], prepaids,
  }).groups.find(g => g.code === 'G06_CCDC_242_3387');
  assert.equal(check([], []).status, 'warn');
  assert.match(check([], []).samples[0].detail, /1.200.000/);
  const a = { key: 'a', totalAmount: 1200000, startDate: '2026-02-01' };
  assert.equal(check([a], [{ ...credit, status: 'Nháp' }]).issueCount, 1);
  assert.equal(check([a, { ...a, key: 'b', startDate: '2026-03-01' }], [credit]).status, 'passed');
  assert.deepEqual(check([a, { ...a, key: 'b' }], [credit]).samples.map(s => s.ref), ['b']);
});

test('KT-11N tách ứng trước, vốn thực góp và thặng dư, chỉ cộng phát sinh đã ghi sổ đến cuối kỳ', () => {
  const data = {
    from: '2026-02-01', to: '2026-02-28', legalForm: 'joint_stock',
    glEntries: [
      { entryDate: '2026-01-15', debitAccount: '112', creditAccount: '41111', amount: 2000000 },
      { entryDate: '2026-02-05', debitAccount: '112', creditAccount: '4112', amount: 500000 },
      { entryDate: '2026-02-06', debitAccount: '112', creditAccount: '1311', amount: 100000 },
      { entryDate: '2026-02-07', debitAccount: '331', creditAccount: '112', amount: 450000 },
      { entryDate: '2026-03-05', debitAccount: '112', creditAccount: '41111', amount: 100000 },
      { entryDate: '2026-02-08', debitAccount: '112', creditAccount: '41111', amount: 100000, status: 'Nháp' },
    ],
  };
  const check = extra => computeElevenPointAuditReport({ ...data, ...extra }).groups;
  assert.deepEqual(check()[3].samples.map(s => s.ref), ['131', '331']);
  assert.equal(check()[9].status, 'warn');
  assert.match(check()[9].summary, /2\.000\.000.*500\.000/);
  assert.equal(check({ shareholders: [{ capitalValue: 3000000, paidValue: 2000000 }] })[9].status, 'passed');
  assert.equal(check({ shareholders: [{ capitalValue: 2000000 }] })[9].status, 'warn');
  assert.equal(check({ legalForm: 'llc_single' })[9].status, 'passed');
});

test('KT-11N nhận liên kết hai chiều và hóa đơn thay thế, loại nháp và liên kết đã gỡ', () => {
  const report = computeElevenPointAuditReport({
    from: '2026-01-01', to: '2026-12-31',
    documents: ['a', 'b', 'c', 'd'].map(key => ({ key, code: key, documentType: 'sale', documentDate: '2026-09-01', amount: 100 })),
    outputEInvoices: [
      { id: 'orig', status: 'replaced' },
      { id: 'new', status: 'issued', issued_date: '2026-09-02', adjustment_type: 'replace', parent_einvoice_id: 'orig', vat_amount: 10 },
      { id: 'draft', status: 'draft' },
    ],
    links: [
      { source_type: 'finance_document', source_id: 'a', target_type: 'tax_hub_einvoice', target_id: 'orig' },
      { source_type: 'tax_hub_einvoice', source_id: 'new', target_type: 'finance_document', target_id: 'b' },
      { source_type: 'finance_document', source_id: 'c', target_type: 'tax_hub_einvoice', target_id: 'draft' },
      { source_type: 'finance_document', source_id: 'd', target_type: 'tax_hub_einvoice', target_id: 'new', status: 'inactive' },
    ],
    glEntries: [{ entryDate: '2026-09-02', lines: [{ account: '131', debit: 100 }, { account: '511', credit: 90 }, { account: '33311', credit: 10 }] }],
    inputEInvoices: [{ invoiceDate: '2026-09-02', totalAmount: 5100000, paymentMethod: 'TM' }],
  });
  assert.deepEqual(report.groups[7].samples.map(s => s.ref), ['c', 'd']);
  // Tổng thuế khớp nhưng dòng sổ không có mã hóa đơn hoặc số chứng từ để ghép.
  assert.equal(report.groups[6].issueCount, 2);
  assert.equal(report.groups[6].samples[0].ref, 'new');
  assert.match(report.groups[6].samples[1].detail, /thanh toán tiền mặt/);
  assert.equal(report.groups[6].status, 'error');
});
