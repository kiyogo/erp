import test from 'node:test';
import assert from 'node:assert/strict';
import { bankStatementLineFingerprint, parseBankStatementRows } from '../src/modules/finance/bankStatementImport.ts';

test('parses Vietnamese bank statement columns and detects signed outflows', () => {
  const lines = parseBankStatementRows([
    ['Ngày giao dịch', 'Số tiền', 'Số dư', 'Nội dung', 'Mã tham chiếu'],
    ['03/11/2026', '-1.250.000', '8.750.000', 'Thanh toán nhà cung cấp', 'REF-1'],
  ]);

  assert.equal(lines.length, 1);
  assert.equal(lines[0].transactionDate, '2026-11-03');
  assert.equal(lines[0].direction, 'Chi');
  assert.equal(lines[0].amount, 1250000);
  assert.equal(lines[0].balance, 8750000);
  assert.equal(lines[0].reference, 'REF-1');
});

test('parses split debit and credit columns and rejects invalid rows', () => {
  const lines = parseBankStatementRows([
    ['Date', 'Debit', 'Credit', 'Description'],
    ['2026-11-01', '250,000', '', 'Supplier payment'],
    ['2026-11-02', '', '1,500,000', 'Customer receipt'],
  ]);

  assert.deepEqual(lines.map(({ direction, amount }) => [direction, amount]), [['Chi', 250000], ['Thu', 1500000]]);
  assert.throws(() => parseBankStatementRows([
    ['Date', 'Amount'],
    ['invalid-date', '1200'],
  ]), /ngày giao dịch hoặc số tiền không hợp lệ/);
});

test('fingerprints normalize description spacing and case', () => {
  const [first] = parseBankStatementRows([
    ['Date', 'Amount', 'Description', 'Reference'],
    ['2026-11-03', '12.50', '  Transfer   ABC ', 'REF'],
  ]);
  const [second] = parseBankStatementRows([
    ['Date', 'Amount', 'Description', 'Reference'],
    ['2026-11-03', '12.50', 'transfer abc', 'ref'],
  ]);

  assert.equal(bankStatementLineFingerprint(first), bankStatementLineFingerprint(second));
});

test('parses amount when amount column is index 0', () => {
  const lines = parseBankStatementRows([
    ['Số tiền', 'Ngày giao dịch', 'Nội dung'],
    ['500000', '2026-12-08', 'Thu tiền cột 0'],
  ]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].amount, 500000);
  assert.equal(lines[0].direction, 'Thu');
  assert.equal(lines[0].transactionDate, '2026-12-08');
});

test('parses TheSieuRe card export with Ngay tao, skips zero-amount failed rows, and builds description', () => {
  const lines = parseBankStatementRows([
    ['Serial', 'Mã nạp', 'Mạng', 'Tổng gửi', 'Tổng thực', 'Phí', 'Phạt', 'Số tiền', 'Trạng thái', 'Ngày tạo', 'Request ID'],
    ['10010448911973', '514425470063152', 'VIETTEL', '20000', '20000', '20,5', '0', '15900', '1', '2026-12-08 19:49:59', 'KMCNAPLO3AUZ'],
    ['10011439331152', '915236341188621', 'VIETTEL', '50000', '20000', '23,5', '50', '7650', '2', '2026-12-08 11:40:28', 'KMCNAPCUT6XF'],
    ['103182000192134', '277542829934', 'MOBIFONE', '20000', '0', '17', '', '0', '3', '2026-12-04 15:13:13', 'KMCNAPXVFWJK'],
  ]);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].transactionDate, '2026-12-08');
  assert.equal(lines[0].amount, 15900);
  assert.equal(lines[0].direction, 'Thu');
  assert.equal(lines[0].reference, 'KMCNAPLO3AUZ');
  assert.equal(lines[0].counterparty, 'VIETTEL');
  assert.match(lines[0].description, /VIETTEL/);
  assert.equal(lines[1].amount, 7650);
  assert.match(lines[1].description, /Sai mệnh giá/);
});
