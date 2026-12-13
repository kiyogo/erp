import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_BANK_CASH_BATCH_FILTER,
  matchesTransferContentQuery,
  filterAndSortBankCashBatch,
  extractQuickContentTags,
  countActiveBatchFilters,
} from '../src/modules/finance/bankCashBatchFilter.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const makeRow = (overrides = {}) => ({
  bankTxId: 'tx-1',
  bankAccountId: 'bank-1',
  bankAccountName: 'MBBank - 6666662018',
  transferType: 'in',
  voucherType: 'Thu',
  amount: 100000,
  date: '2026-12-12',
  voucherDate: '2026-12-12',
  category: 'Thu tiền gửi ngân hàng',
  recipientOrPayer: 'NGUYEN VAN A',
  payerName: 'NGUYEN VAN A',
  description: 'Thu tiền gửi ngân hàng - NGUYEN VAN A',
  debitAccount: '1121',
  creditAccount: '131',
  business: 'Thu tiền khách hàng',
  reference: 'FT26348001',
  sourceDocument: 'bank-tx:tx-1',
  attachmentCount: 0,
  note: '',
  content: 'SHOPEEPAY CHUYEN TIEN Scan QR KMCNAP98VALF',
  paymentCode: '',
  referenceCode: 'FT26348001',
  provider: 'sepay',
  invoiceNumber: '',
  invoiceRef: '',
  issuedWithoutCash: false,
  projectedBalanceAfter: 100000,
  legalOk: true,
  legalErrors: [],
  ...overrides,
});

test('matchesTransferContentQuery supports OR commas, AND spaces, negation, accent-insensitive, and exclude mode', () => {
  const r1 = makeRow({ content: 'SHOPEEPAY CHUYEN TIEN Scan QR KMCNAP98VALF' });
  const r2 = makeRow({ content: 'MOMO chuyển tiền hoàn đơn hàng #123' });
  const r3 = makeRow({ content: 'Trả lãi tiền gửi không kỳ hạn tháng 12' });

  assert.equal(matchesTransferContentQuery(r1, 'KMCNAP, MOMO', 'include'), true);
  assert.equal(matchesTransferContentQuery(r2, 'KMCNAP, MOMO', 'include'), true);
  assert.equal(matchesTransferContentQuery(r3, 'KMCNAP, MOMO', 'include'), false);

  // Negation inside group
  assert.equal(matchesTransferContentQuery(r2, 'MOMO -hoan', 'include'), false);
  assert.equal(matchesTransferContentQuery(r1, 'SHOPEEPAY -hoan', 'include'), true);

  // Vietnamese accent-insensitive
  assert.equal(matchesTransferContentQuery(r3, 'tra lai khong ky han', 'include'), true);

  // Exclude mode
  assert.equal(matchesTransferContentQuery(r1, 'KMCNAP', 'exclude'), false);
  assert.equal(matchesTransferContentQuery(r3, 'KMCNAP', 'exclude'), true);
});

test('filterAndSortBankCashBatch filters by amount, invoice, legal status, counterparty, onlySelected and sorts accurately', () => {
  const rows = [
    makeRow({ bankTxId: 'a', date: '2026-12-10', amount: 50000, recipientOrPayer: 'DO TRUNG HIEU', content: 'QR KMCNAP1', invoiceNumber: '00001', issuedWithoutCash: true, legalOk: true }),
    makeRow({ bankTxId: 'b', date: '2026-12-12', amount: 500000, recipientOrPayer: 'CONG TY ABC', content: 'MOMO thanh toan', invoiceNumber: '', issuedWithoutCash: false, legalOk: false, legalErrors: ['Thiếu TK'] }),
    makeRow({ bankTxId: 'c', date: '2026-12-11', amount: 150000, voucherType: 'Chi', transferType: 'out', recipientOrPayer: 'MBBANK', content: 'Phí quản lý tài khoản', invoiceNumber: '', issuedWithoutCash: false, legalOk: true }),
  ];

  const byAmount = filterAndSortBankCashBatch(
    rows,
    { ...DEFAULT_BANK_CASH_BATCH_FILTER, minAmount: '100.000', maxAmount: '600000', sortBy: 'amount_desc' },
    new Set(),
  );
  assert.deepEqual(byAmount.map((r) => r.bankTxId), ['b', 'c']);

  const byIssuedInvoice = filterAndSortBankCashBatch(
    rows,
    { ...DEFAULT_BANK_CASH_BATCH_FILTER, invoiceFilter: 'issued_without_cash' },
    new Set(),
  );
  assert.deepEqual(byIssuedInvoice.map((r) => r.bankTxId), ['a']);

  const byInvalidLegal = filterAndSortBankCashBatch(
    rows,
    { ...DEFAULT_BANK_CASH_BATCH_FILTER, legalFilter: 'invalid' },
    new Set(),
  );
  assert.deepEqual(byInvalidLegal.map((r) => r.bankTxId), ['b']);

  const onlySelected = filterAndSortBankCashBatch(
    rows,
    { ...DEFAULT_BANK_CASH_BATCH_FILTER, onlySelected: true, sortBy: 'date_asc' },
    new Set(['c', 'a']),
  );
  assert.deepEqual(onlySelected.map((r) => r.bankTxId), ['a', 'c']);

  assert.equal(countActiveBatchFilters(DEFAULT_BANK_CASH_BATCH_FILTER), 0);
  assert.equal(
    countActiveBatchFilters({ ...DEFAULT_BANK_CASH_BATCH_FILTER, contentQuery: 'KMCNAP', minAmount: '10000' }),
    2,
  );
});

test('extractQuickContentTags detects real transfer patterns sorted by frequency', () => {
  const rows = [
    makeRow({ bankTxId: '1', content: 'SHOPEEPAY Scan QR KMCNAP1' }),
    makeRow({ bankTxId: '2', content: 'KMCNAP2' }),
    makeRow({ bankTxId: '3', content: 'MOMO KMCNAP3' }),
    makeRow({ bankTxId: '4', content: 'Phí SMS banking' }),
  ];
  const tags = extractQuickContentTags(rows);
  assert.equal(tags[0].keyword, 'KMCNAP');
  assert.equal(tags[0].count, 3);
  assert.ok(tags.some((t) => t.keyword === 'PHI' && t.count === 1));
  assert.ok(!tags.some((t) => t.keyword === 'LUONG'));
});

test('CashTransactionsModule never auto-selects rows on bank sync preview load', () => {
  const cashFile = readFileSync(
    path.resolve(__dirname, '../src/modules/finance/CashTransactionsModule.tsx'),
    'utf8',
  );
  assert.doesNotMatch(cashFile, /setSelectedBatchKeys\(rows\.filter\(/);
  assert.match(cashFile, /setSelectedBatchKeys\(\[\]\)/);
  assert.match(cashFile, /Lọc nội dung chuyển tiền/);
  assert.match(cashFile, /Chọn đang lọc/);
  assert.match(cashFile, /Khôi phục mặc định/);
});
