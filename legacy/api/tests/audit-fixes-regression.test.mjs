import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAccountingInvariants } from '../accountingInvariants.mjs';
import { evaluateAccountingCompiler } from '../accountingCompiler.mjs';

test('evaluateAccountingInvariants flags bank-linked cash vouchers missing source_account_id', () => {
  const res = evaluateAccountingInvariants({
    bankAccounts: [
      { id: 'mb-1', bank_code: 'MB', bank_name: 'MBBank', ledger_account_code: '1121', opening_balance: 0 },
    ],
    bankRows: [
      { id: 'bt-1', bank_account_id: 'mb-1', transfer_type: 'out', amount: 1581300, reconcile_status: 'reconciled' },
    ],
    cashRows: [
      {
        id: 'c-1',
        code: 'PCNH-20261230-RAM8GB',
        source: 'bank',
        source_document: 'bank-tx:bt-1',
        source_account_id: null,
        transaction_type: 'Chi',
        status: 'Đã hoàn thành',
        amount: 1581300,
      },
      {
        id: 'c-2',
        code: 'PTNH-20261208-F3AA',
        source: 'bank',
        source_document: 'non-bank-settlement:product:abc',
        source_account_id: null,
        transaction_type: 'Thu',
        status: 'Đã hoàn thành',
        amount: 4000,
      },
    ],
    glRows: [
      {
        record_key: 'cash-voucher:c-1',
        payload_json: JSON.stringify({
          voucherCode: 'PCNH-20261230-RAM8GB',
          sourceModule: 'cash_voucher',
          debitAccount: '153',
          creditAccount: '1121',
          amount: 1581300,
          status: 'Đã ghi sổ cái',
        }),
      },
    ],
  });
  const missingAcc = res.diagnostics.find((d) => d.code === 'CASH_BANK_MISSING_ACCOUNT_ID');
  assert.ok(missingAcc, 'Expected CASH_BANK_MISSING_ACCOUNT_ID diagnostic');
  assert.equal(missingAcc.severity, 'error');
  assert.equal(missingAcc.actual, 1581300);
  assert.deepEqual(missingAcc.entityIds, ['c-1']);
});

test('evaluateAccountingInvariants excludes replaced parent e-invoices from 511/33311 parity', () => {
  const res = evaluateAccountingInvariants({
    einvoices: [
      { id: 'inv-parent', status: 'issued', subtotal_amount: 100000, vat_amount: 10000, total_amount: 110000, issued_date: '2026-12-01' },
      { id: 'inv-child', status: 'issued', adjustment_type: 'replace', parent_einvoice_id: 'inv-parent', subtotal_amount: 100000, vat_amount: 10000, total_amount: 110000, issued_date: '2026-12-02' },
    ],
    glRows: [
      {
        record_key: 'einvoice:inv-child:rev',
        payload_json: JSON.stringify({ debitAccount: '131', creditAccount: '511', amount: 100000, status: 'Đã ghi sổ cái' }),
      },
      {
        record_key: 'einvoice:inv-child:vat',
        payload_json: JSON.stringify({ debitAccount: '131', creditAccount: '33311', amount: 10000, status: 'Đã ghi sổ cái' }),
      },
    ],
  });
  assert.equal(res.diagnostics.some((d) => d.code === 'GL_EINVOICE_REVENUE_VAT_MISMATCH'), false);
});

test('evaluateAccountingCompiler recognizes assetType CCDC/originalCost, Contabo FCT, and linked B4 expenses', () => {
  const res = evaluateAccountingCompiler({
    glRows: [
      {
        record_key: 'cash-voucher:c-ram',
        payload_json: JSON.stringify({
          voucherCode: 'PCNH-RAM',
          debitAccount: '153',
          creditAccount: '1121',
          amount: 1581300,
          status: 'Đã ghi sổ cái',
        }),
      },
      {
        record_key: 'cash-voucher:c-vnpt',
        payload_json: JSON.stringify({
          voucherCode: 'PCNH-VNPT',
          debitAccount: '6427',
          creditAccount: '1121',
          amount: 1114000,
          status: 'Đã ghi sổ cái',
        }),
      },
      {
        record_key: 'cash-voucher:c-contabo',
        payload_json: JSON.stringify({
          voucherCode: 'PCNH-CONTABO',
          debitAccount: '6427',
          creditAccount: '1121',
          amount: 386917,
          status: 'Đã ghi sổ cái',
        }),
      },
    ],
    assetRows: [
      {
        record_key: 'TS-2026-RAM8GB',
        payload_json: JSON.stringify({
          code: 'TS-2026-RAM8GB',
          name: 'RAM 8GB Hynix',
          assetType: 'CCDC',
          originalCost: 1581300,
        }),
      },
    ],
    cashRows: [
      {
        id: 'c-vnpt',
        code: 'PCNH-VNPT',
        transaction_type: 'Chi',
        status: 'Đã hoàn thành',
        amount: 1114000,
        purchase_purpose: 'no_invoice_b4_non_deductible',
      },
      {
        id: 'c-contabo',
        code: 'PCNH-CONTABO',
        transaction_type: 'Chi',
        status: 'Đã hoàn thành',
        amount: 386917,
        counterparty: 'Contabo GmbH',
        note: 'RetailVISADN-CONTABO HOSTING',
      },
      {
        id: 'c-contabo-fx',
        code: 'PCNH-CONTABO-FX',
        transaction_type: 'Chi',
        status: 'Đã hoàn thành',
        amount: 5107,
        counterparty: 'MBBank',
        note: 'RetailVISADN-CONTABO HOSTING',
      },
    ],
  });
  const assetCheck = res.checks.find((c) => c.code === 'ASSET-153-003');
  assert.equal(assetCheck?.status, 'PASS');
  const fctCheck = res.checks.find((c) => c.code === 'FCT-01-008');
  assert.equal(fctCheck?.status, 'REVIEW');
  assert.equal(fctCheck?.affectedAmount, 386917);
  assert.equal(res.taxProjection.b4RecognizedExpenseInPeriod, 1114000);
});
