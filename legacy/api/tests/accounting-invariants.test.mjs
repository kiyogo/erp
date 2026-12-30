import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAccountingInvariants, evaluatePerSellerDayNonCashThreshold } from '../accountingInvariants.mjs';
import { verifyAndBindEvidence } from '../alertComplianceGuide.mjs';
import { documentLedgerLines } from '../ledgerPostingRules.mjs';

function cleanFixture() {
  return {
    bankAccounts: [
      { id: 'acc-mb', bank_name: 'MBBank', account_holder: 'CTY', bank_code: 'MB', ledger_account_code: '112', opening_balance: 0, status: 'Đang hoạt động', intermediary_config_json: '{}' },
      { id: 'acc-tsr', bank_name: 'TheSieuRe', account_holder: 'kiyovn', bank_code: 'TG-TSR', ledger_account_code: '1388', opening_balance: 0, status: 'Đang hoạt động', intermediary_config_json: '{}' },
    ],
    bankRows: [
      { id: 'b-1', bank_account_id: 'acc-mb', account_number: '6666662018', transfer_type: 'in', amount: 110000, reference_code: 'FT1', reconcile_status: 'unmatched' },
      { id: 'b-2', bank_account_id: 'acc-mb', account_number: '6666662018', transfer_type: 'out', amount: 10000, reference_code: 'FT2', reconcile_status: 'expense' },
      { id: 'b-3', bank_account_id: 'acc-tsr', account_number: 'kiyovn', transfer_type: 'in', amount: 50000, reference_code: 'TSR1', reconcile_status: 'unmatched' },
      { id: 'b-4', bank_account_id: 'acc-mb', account_number: '6666662018', transfer_type: 'in', amount: 30000, reference_code: 'FT3', reconcile_status: 'unmatched' },
    ],
    cashRows: [
      { id: 'c-1', code: 'PT1', transaction_type: 'Thu', amount: 110000, status: 'Đã hoàn thành', source_document: 'bank-tx:b-1', shop_id: 's-1' },
      { id: 'c-2', code: 'PC1', transaction_type: 'Chi', amount: 10000, status: 'Đã hoàn thành', source_document: 'bank-tx:b-2', shop_id: '' },
      { id: 'c-3', code: 'PT2', transaction_type: 'Thu', amount: 50000, status: 'Đã hoàn thành', source_document: 'bank-tx:b-3', shop_id: 's-1' },
      { id: 'c-4', code: 'PT3', transaction_type: 'Thu', amount: 30000, status: 'Đã hoàn thành', source_document: 'bank-tx:b-4', shop_id: '' },
      { id: 'c-5', code: 'PT-NB', transaction_type: 'Thu', amount: 4000, status: 'Đã hoàn thành', source_document: 'non-bank-settlement:p1', shop_id: 's-1' },
    ],
    einvoices: [
      { id: 'e-1', invoice_number: '1', reference_code: 'R1', status: 'issued', subtotal_amount: 100000, vat_amount: 10000, total_amount: 110000, issued_date: '2026-12-10', bank_tx_id: 'b-1', cash_transaction_id: 'c-1' },
    ],
    inputEinvs: [
      { id: 'ie-1', invoice_date: '2026-12-03', vat_amount: 800, total_amount: 10000, deductible_vat: 1, status: 'posted', cash_transaction_id: 'c-2' },
    ],
    docs: [
      { id: 'd-1', code: 'DBH-1', status: 'Đã hủy', paid_amount: 0 },
    ],
    allLinks: [],
    glRows: [
      { record_key: 'g1', payload_json: JSON.stringify({ voucherCode: 'PT1', sourceModule: 'cash_voucher', status: 'Đã ghi sổ cái', debitAccount: '112', creditAccount: '131', amount: 110000 }) },
      { record_key: 'g2', payload_json: JSON.stringify({ voucherCode: 'PC1', sourceModule: 'cash_voucher', status: 'Đã ghi sổ cái', debitAccount: '242', creditAccount: '112', amount: 10000 }) },
      { record_key: 'g3', payload_json: JSON.stringify({ voucherCode: 'PT2', sourceModule: 'cash_voucher', status: 'Đã ghi sổ cái', debitAccount: '1388', creditAccount: '131', amount: 50000 }) },
      { record_key: 'g4', payload_json: JSON.stringify({ voucherCode: 'PT3', sourceModule: 'cash_voucher', status: 'Đã ghi sổ cái', debitAccount: '112', creditAccount: '1388', amount: 30000 }) },
      { record_key: 'g5', payload_json: JSON.stringify({ voucherCode: 'PT-NB', sourceModule: 'cash_voucher', status: 'Đã ghi sổ cái', debitAccount: '1388', creditAccount: '131', amount: 4000 }) },
      { record_key: 'g6', payload_json: JSON.stringify({ voucherCode: 'PHI-W1', sourceModule: 'internal_transfer_fee', status: 'Đã ghi sổ cái', debitAccount: '6425', creditAccount: '1388', amount: 5500 }) },
      { record_key: 'g7', payload_json: JSON.stringify({ voucherCode: 'HD1', sourceModule: 'einvoice_revenue', status: 'Đã ghi sổ cái', debitAccount: '131', creditAccount: '511', amount: 100000 }) },
      { record_key: 'g8', payload_json: JSON.stringify({ voucherCode: 'HD1', sourceModule: 'einvoice_output_vat', status: 'Đã ghi sổ cái', debitAccount: '131', creditAccount: '33311', amount: 10000 }) },
      { record_key: 'g9', payload_json: JSON.stringify({ voucherCode: 'HDMV1', sourceModule: 'input_einvoice', status: 'Đã ghi sổ cái', lines: [{ account: '1331', debit: 800, credit: 0 }, { account: '242', debit: 0, credit: 800 }], amount: 800 }) },
    ],
    assetRows: [
      { record_key: 'a-1', payload_json: JSON.stringify({ code: 'TS-1', name: 'CKS', ownershipProof: 'PC1', originalPrice: 9200 }) },
    ],
    taxObligationRows: [
      { record_key: 't-1', payload_json: JSON.stringify({ code: 'KT-1', taxType: 'Thuế GTGT', period: 'Quý 4/2026', periodStart: '2026-10-01', periodEnd: '2026-12-31', amountPayable: 9200, status: 'Chờ nộp thuế' }) },
    ],
    internalTransferRows: [
      { record_key: 'x-1', payload_json: JSON.stringify({ sourceAccountId: 'acc-tsr', destinationAccountId: 'acc-mb', sourceReference: 'W1', amount: 30000, fee: 5500, withdrawnAt: '2026-12-11 10:00:00', status: 'Đã nhận theo sao kê' }) },
    ],
  };
}

test('clean books with 1388 intermediary, transfer fee, non-bank settlement, and lines[] GL pass with zero errors', () => {
  const res = evaluateAccountingInvariants(cleanFixture());
  assert.equal(res.ok, true, JSON.stringify(res.diagnostics));
  assert.equal(res.errorCount, 0);
  assert.equal(res.warningCount, 0);
  assert.equal(res.summary.bank112Expected, 130000);
  assert.equal(res.summary.bank112Ledger, 130000);
  assert.equal(res.summary.intermediary1388Expected, 18500);
  assert.equal(res.summary.intermediary1388Ledger, 18500);
});

test('compiler invariants detect every synthetic accounting drift deterministically', () => {
  const bad = cleanFixture();
  // 1. Unbalanced GL
  bad.glRows.push({ record_key: 'g-bad', payload_json: JSON.stringify({ status: 'Đã ghi sổ cái', lines: [{ account: '6425', debit: 1000, credit: 0 }, { account: '', debit: 0, credit: 900 }] }) });
  // 2. Wrong intermediary ledger (112 instead of 1388)
  bad.bankAccounts[1].ledger_account_code = '112';
  // 3. Unposted bank outflow
  bad.bankRows.push({ id: 'b-miss', bank_account_id: 'acc-mb', account_number: '6666662018', transfer_type: 'out', amount: 7777, reference_code: 'FT-MISS', reconcile_status: 'expense' });
  // 4. Cancelled doc with paid_amount and active link
  bad.docs[0].paid_amount = 50000;
  bad.allLinks.push({ source_type: 'finance_document', source_id: 'd-1', target_type: 'tax_hub_einvoice', target_id: 'e-1', status: 'active' });
  // 5. Stale VAT obligation
  bad.taxObligationRows[0].payload_json = JSON.stringify({ code: 'KT-1', taxType: 'Thuế GTGT', period: 'Quý 4/2026', periodStart: '2026-10-01', periodEnd: '2026-12-31', amountPayable: 5000, status: 'Chờ nộp thuế' });
  // 6. Asset cost includes deductible VAT
  bad.assetRows[0].payload_json = JSON.stringify({ code: 'TS-1', name: 'CKS', ownershipProof: 'PC1', originalPrice: 10000 });
  // 7. Chi voucher with shop_id
  bad.cashRows[1].shop_id = 's-1';
  // 8. E-invoice VAT math mismatch & duplicate bank_tx_id
  bad.einvoices.push({ id: 'e-2', invoice_number: '2', reference_code: 'R2', status: 'issued', subtotal_amount: 10000, vat_amount: 1000, total_amount: 12000, issued_date: '2026-12-11', bank_tx_id: 'b-1', cash_transaction_id: '' });

  const res = evaluateAccountingInvariants(bad);
  const codes = new Set(res.diagnostics.map((d) => d.code));
  assert.equal(res.ok, false);
  for (const expectedCode of [
    'GL_UNBALANCED_OR_EMPTY_ACCOUNT',
    'INTERMEDIARY_ACCOUNT_WRONG_LEDGER',
    'BANK_OUT_WITHOUT_CASH_VOUCHER',
    'GL_SUBLEDGER_BANK_MISMATCH',
    'GL_SUBLEDGER_INTERMEDIARY_MISMATCH',
    'GL_EINVOICE_REVENUE_VAT_MISMATCH',
    'CANCELLED_DOC_DIRTY_LINKS',
    'TAX_OBLIGATION_STALE_VAT',
    'ASSET_COST_INCLUDES_DEDUCTIBLE_VAT',
    'CASH_OUT_HAS_SHOP_SOURCE',
    'EINV_VAT_MATH_OR_DUPLICATE',
  ]) {
    assert.ok(codes.has(expectedCode), `Expected diagnostic ${expectedCode}, got ${[...codes].join(', ')}`);
  }
});

test('missing withdrawal fee GL entry immediately triggers GL_SUBLEDGER_INTERMEDIARY_MISMATCH', () => {
  const f = cleanFixture();
  f.glRows = f.glRows.filter((r) => r.record_key !== 'g6');
  const res = evaluateAccountingInvariants(f);
  const hit = res.diagnostics.find((d) => d.code === 'GL_SUBLEDGER_INTERMEDIARY_MISMATCH');
  assert.ok(hit, 'Expected GL_SUBLEDGER_INTERMEDIARY_MISMATCH');
  assert.equal(hit.delta, 5500);
});

test('collection-on-behalf (TK 3388) passes clean and triggers COLLECTION_ON_BEHALF_INVOICED_OR_SOLD on e-invoice, sale doc, or 511 GL', () => {
  const clean = cleanFixture();
  clean.bankRows.push({ id: 'b-col', bank_account_id: 'acc-tsr', account_number: 'kiyovn', transfer_type: 'in', amount: 16000, reference_code: 'TC1', reconcile_status: 'unmatched' });
  clean.cashRows.push({ id: 'c-col', code: 'PT-COL', transaction_type: 'Thu', amount: 16000, status: 'Đã hoàn thành', source_document: 'bank-tx:b-col', shop_id: 's-1', category: 'Thu hộ tiền nạp ví sàn TMĐT', note: 'Thu hộ nạp ví' });
  clean.glRows.push({ record_key: 'g-col', payload_json: JSON.stringify({ voucherCode: 'PT-COL', sourceModule: 'cash_voucher', status: 'Đã ghi sổ cái', debitAccount: '1388', creditAccount: '3388', amount: 16000 }) });
  const cleanRes = evaluateAccountingInvariants(clean);
  assert.equal(cleanRes.ok, true, JSON.stringify(cleanRes.diagnostics));

  // Platform collection-fee service (revenue) must NOT be falsely flagged
  const feeCase = cleanFixture();
  feeCase.bankRows.push({ id: 'b-fee', bank_account_id: 'acc-mb', account_number: '6666662018', transfer_type: 'in', amount: 11000, reference_code: 'FEE1', reconcile_status: 'unmatched' });
  feeCase.cashRows.push({ id: 'c-fee', code: 'PT-FEE', transaction_type: 'Thu', amount: 11000, status: 'Đã hoàn thành', source_document: 'bank-tx:b-fee', shop_id: 's-1', category: 'Phí dịch vụ thu hộ', note: 'Phí thu hộ' });
  feeCase.glRows.push({ record_key: 'g-fee', payload_json: JSON.stringify({ voucherCode: 'PT-FEE', sourceModule: 'cash_voucher', status: 'Đã ghi sổ cái', debitAccount: '112', creditAccount: '511', amount: 10000 }) });
  const feeRes = evaluateAccountingInvariants(feeCase);
  assert.ok(!feeRes.diagnostics.some((d) => d.code === 'COLLECTION_ON_BEHALF_INVOICED_OR_SOLD'));

  // Synthetic violation: draft e-invoice + active sale doc + 511 GL credit attached to thu ho voucher
  const bad = structuredClone(clean);
  bad.einvoices.push({ id: 'e-col', invoice_number: '', reference_code: 'R-COL', status: 'draft', subtotal_amount: 14545, vat_amount: 1455, total_amount: 16000, issued_date: '2026-12-17', bank_tx_id: 'b-col', cash_transaction_id: 'c-col' });
  bad.docs.push({ id: 'd-col', code: 'DBH-COL', document_type: 'sale', status: 'Đã xác nhận', paid_amount: 16000 });
  bad.allLinks.push({ source_type: 'cash_transaction', source_id: 'c-col', target_type: 'finance_document', target_id: 'd-col', status: 'active' });
  bad.glRows.push({ record_key: 'g-col-511', payload_json: JSON.stringify({ voucherCode: 'PT-COL', sourceModule: 'cash_voucher', status: 'Đã ghi sổ cái', debitAccount: '1388', creditAccount: '511', amount: 16000 }) });
  const badRes = evaluateAccountingInvariants(bad);
  const hit = badRes.diagnostics.find((d) => d.code === 'COLLECTION_ON_BEHALF_INVOICED_OR_SOLD');
  assert.ok(hit, 'Expected COLLECTION_ON_BEHALF_INVOICED_OR_SOLD');
  assert.equal(hit.severity, 'error');
  assert.equal(hit.expected, 0);
  assert.equal(hit.actual, 16000);
  assert.ok(hit.message.includes('HĐĐT'));
  assert.ok(hit.message.includes('Đơn bán'));
  assert.ok(hit.message.includes('TK 511/33311'));
});

test('per-seller-day 5M threshold evaluates split combined payments accurately and B4 invariant blocks VAT', () => {
  // Combined 5.437.800 đ bank checkout split across 3 distinct sellers: each seller-day < 5M
  const split = evaluatePerSellerDayNonCashThreshold([
    { partnerName: 'Seller A', orderDate: '2026-12-09', amount: 3600000 },
    { partnerName: 'Seller B', orderDate: '2026-12-09', amount: 1387500 },
    { partnerName: 'Seller C', orderDate: '2026-12-09', amount: 450300 },
  ], 5000000);
  assert.equal(split.totalAmount, 5437800);
  assert.equal(split.hasCombinedPaymentSplit, true);
  assert.equal(split.groupsAtOrOverLimit.length, 0);

  // Same seller on same day totaling >= 5M MUST trigger groupsAtOrOverLimit
  const sameSeller = evaluatePerSellerDayNonCashThreshold([
    { partnerName: 'Seller A', orderDate: '2026-12-09', amount: 3000000 },
    { partnerName: 'Seller A', orderDate: '2026-12-09', amount: 2200000 },
  ], 5000000);
  assert.equal(sameSeller.groupsAtOrOverLimit.length, 1);
  assert.equal(sameSeller.groupsAtOrOverLimit[0].total, 5200000);

  // Clean B4 purchase doc (0 VAT) passes and contributes to summary
  const cleanB4 = cleanFixture();
  cleanB4.docs.push({ id: 'd-b4', code: 'DMH-B4', document_type: 'purchase', status: 'Đã nhận hàng', amount: 3600000, vat_amount: 0, paid_amount: 3600000 });
  cleanB4.docMetaRows = [
    { record_key: 'd-b4', payload_json: JSON.stringify({ key: 'd-b4', terms: { invoiceMode: 'without_invoice', citNonDeductible: true, taxAdjustmentTag: 'B4_NON_DEDUCTIBLE' } }) },
  ];
  const okRes = evaluateAccountingInvariants(cleanB4);
  assert.equal(okRes.ok, true, JSON.stringify(okRes.diagnostics));
  assert.equal(okRes.summary.nonDeductibleB4DocCount, 1);
  assert.equal(okRes.summary.nonDeductibleB4PurchaseVnd, 3600000);

  // Violation: B4 no-invoice purchase doc erroneously claiming VAT
  const badB4 = structuredClone(cleanB4);
  badB4.docs[badB4.docs.length - 1].vat_amount = 288000;
  const badRes = evaluateAccountingInvariants(badB4);
  assert.ok(badRes.diagnostics.some((d) => d.code === 'NON_DEDUCTIBLE_PURCHASE_HAS_VAT'));
});

test('verifyAndBindEvidence rejects unbacked purchase evidence and allows explicit B4 no-invoice note', async () => {
  const fakeDb = { prepare: () => ({ get: async () => null, run: async () => ({}), all: async () => [] }) };
  await assert.rejects(
    () => verifyAndBindEvidence(fakeDb, {
      alertCode: 'CASH_OUT_WITHOUT_PURCHASE_DOC',
      dialogKind: 'create_purchase_order',
      evidenceNote: 'Khong co hoa don',
      allowNoInvoiceB4: false,
    }),
    (err) => err.statusCode === 422,
  );
  await assert.rejects(
    () => verifyAndBindEvidence(fakeDb, {
      alertCode: 'CASH_OUT_WITHOUT_PURCHASE_DOC',
      dialogKind: 'create_purchase_order',
      evidenceNote: 'ngan',
      allowNoInvoiceB4: true,
    }),
    (err) => err.statusCode === 422,
  );
  const ok = await verifyAndBindEvidence(fakeDb, {
    alertCode: 'CASH_OUT_WITHOUT_PURCHASE_DOC',
    dialogKind: 'create_purchase_order',
    evidenceNote: 'Don Shopee khong ho tro xuat HDDT va khong co CCCD, loai tru TNDN B4',
    allowNoInvoiceB4: true,
  });
  assert.ok(ok);
});

test('documentLedgerLines honors non-stock expenseAccount and invariants catch duplicate shop names & evidence files', () => {
  const serviceLines = documentLedgerLines(
    { documentType: 'purchase', subtype: 'Đơn mua hàng', amount: 450000, vatAmount: 0 },
    { purchaseMode: 'domestic_non_stock', expenseAccount: '6427' },
  );
  assert.equal(serviceLines[0].account, '6427');
  assert.equal(serviceLines[0].debit, 450000);
  assert.equal(serviceLines[1].account, '331');

  const stockLines = documentLedgerLines(
    { documentType: 'purchase', subtype: 'Đơn mua hàng', amount: 500000, vatAmount: 0 },
    null,
  );
  assert.equal(stockLines[0].account, '156');

  const dup = cleanFixture();
  dup.shopRows = [
    { id: 's1', code: 'KIYOMC', name: 'KIYOMC', status: 'active' },
    { id: 's2', code: 'SYS-2', name: 'kiyomc', status: 'active' },
  ];
  dup.evidenceRows = [
    { entity_type: 'cash_transaction', entity_id: 'c-1', file_name: 'FPT.pdf', file_size: 320452 },
    { entity_type: 'cash_transaction', entity_id: 'c-2', file_name: 'FPT.pdf', file_size: 320452 },
  ];
  const res = evaluateAccountingInvariants(dup);
  const codes = new Set(res.diagnostics.map((d) => d.code));
  assert.ok(codes.has('DUPLICATE_SHOP_SOURCE_NAME'));
  assert.ok(codes.has('DUPLICATE_EVIDENCE_FILE'));
});
