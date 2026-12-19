import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileBooks } from '../bookReconciliation.mjs';
import { computeThreeWayVatReconciliation } from '../vatClosingAndReconcile.mjs';
import { startServer } from './helpers/server.mjs';

const from = '2026-03-01';
const to = '2026-03-31';
const entry = (debitAccount, creditAccount, amount, extra) => ({ debitAccount, creditAccount, amount, entryDate: from, ...extra });
const report = (id, data, today = to) => reconcileBooks('reconcile_' + id, { from, to, ...data }, today).rows;

test('DC-111 và DC-112 tách hai chiều, loại trùng sao kê và bỏ qua phiếu hủy, đầu kỳ và nháp', () => {
  const data = {
    glEntries: [entry('1111', '131', 500), entry('1121', '131', 120), entry('642', '112', 20),
      entry('112', '131', 120, { status: 'Nháp' }), entry('112', '4111', 100, { sourceModule: 'opening_balance' })],
    cashVouchers: [{ source: 'petty', type: 'Thu', status: 'Đã hoàn thành', amount: 500, transaction_date: from },
      { source: 'petty', type: 'Chi', status: 'Đã hủy', amount: 200, transaction_date: to }],
    statements: [{ currency: 'VND', lines: [
      { transactionDate: from, direction: 'Thu', amount: 120 }, { transactionDate: from, direction: 'Thu', amount: 120, duplicate: true },
      { transactionDate: to, direction: 'Chi', amount: 30 }, { transactionDate: '2026-02-28', direction: 'Chi', amount: 300 },
    ] }],
  };
  assert.deepEqual(report('cash_gl', data).map(r => r.slice(2, 5)), [[500, 500, 0], [0, 0, 0]]);
  assert.deepEqual(report('bank_gl', data).map(r => r.slice(2, 5)), [[120, 120, 0], [20, 30, -10]]);
  assert.equal(report('bank_gl', { ...data, statements: [] })[0][5], 'Thiếu dữ liệu');
});

test('DC-131 và DC-331 giữ dấu ứng trước, bỏ báo giá, phân biệt số hiện tại với kỳ cũ', () => {
  const data = {
    glEntries: [entry('112', '131', 50, { entryDate: '2026-02-01' }), entry('331', '112', 120), entry('131', '511', 200, { entryDate: '2026-04-01' })],
    documents: [
      { documentType: 'sale', subtype: 'Báo giá', amount: 900, paidAmount: 0, status: 'Đã bàn giao', documentDate: from },
      { documentType: 'sale', amount: 20, paidAmount: 20, status: 'Đã bàn giao', documentDate: from },
      { documentType: 'purchase', amount: 80, paidAmount: 30, status: 'Đã nhận hàng', documentDate: from },
    ],
  };
  assert.deepEqual(report('ar_gl', data)[0].slice(2, 5), [-50, 0, -50]);
  assert.deepEqual(report('ap_gl', data)[0].slice(2, 5), [-120, 50, -170]);
  assert.equal(report('ap_gl', data, '2026-05-01')[0][5], 'Tham khảo');
});

test('DC-156, DC-211 và DC-242 lấy giá vốn, tách công cụ, chế độ kế toán và giá trị còn lại', () => {
  const data = {
    glEntries: [entry('156', '112', 500), entry('2113', '112', 40000000), entry('642', '2143', 3000), entry('242', '112', 2000)],
    inventoryItems: [{ lots: [{ quantity: 5, unitCost: 100 }], unitPrice: 300 }, { categoryType: 'CCDC', stockQty: 2, unitPrice: 10 }],
    accountingRegime: 'TT133',
    assets: [{ assetClass: 'Tài sản cố định vô hình', originalPrice: 40000000, accumulatedDepreciation: 3000 },
      { assetClass: 'Công cụ dụng cụ', originalPrice: 50000000, accumulatedDepreciation: 10000 }],
    prepaids: [{ totalAmount: 3000, allocatedAmount: 1000 }],
  };
  assert.deepEqual(report('inv_gl', data)[0].slice(2, 5), [500, 500, 0]);
  assert.deepEqual(report('fa_gl', data).map(r => [r[0], r[4]]), [['2111', null], ['2113', 0], ['214', 0]]);
  assert.deepEqual(report('242_gl', data)[0].slice(2, 5), [2000, 2000, 0]);
});

test('DC-HD và đối chiếu ba chiều chỉ lấy dòng thuế trong bút toán nhiều dòng', () => {
  const glEntries = [
    { entryDate: from, amount: 1100, lines: [{ account: '131', debit: 1100 }, { account: '511', credit: 1000 }, { account: '33311', credit: 100 }] },
    { entryDate: from, amount: 550, lines: [{ account: '1331', debit: 50 }, { account: '156', debit: 500 }, { account: '331', credit: 550 }] },
    entry('33311', '131', 20, { sourceModule: 'finance_document' }), entry('33311', '112', 30),
    entry('33311', '1331', 50, { sourceModule: 'vat_netting_close' }),
  ];
  const outputEInvoices = [{ status: 'issued', issued_date: to, vat_amount: 80 }, { status: 'draft', issued_date: to, vat_amount: 70 }];
  assert.deepEqual(report('vat_einvoice', { glEntries, outputEInvoices })[0].slice(2, 5), [80, 80, 0]);
  assert.equal(computeThreeWayVatReconciliation({ glEntries }).input.ledger.vatAmount, 50);
});

test('Trung tâm báo cáo trả đúng tài khoản, không công khai dữ liệu kiểm tra sổ toàn công ty', async t => {
  const server = await startServer('reconcile');
  t.after(server.stop);
  const staff = await server.makeUser('staff');
  const url = '/finance/reports/center-data?reportId=';
  for (const [id, account] of Object.entries({ cash_gl: '111', bank_gl: '112', ar_gl: '131', ap_gl: '331', inv_gl: '152, 155, 156', fa_gl: '211', '242_gl': '242', vat_einvoice: '33311' })) {
    const path = url + 'reconcile_' + id;
    assert.equal((await server.call(staff, path)).status, 403);
    const r = await server.call(server.admin, path);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.rows[0][0], account);
  }
  assert.equal((await server.call(staff, url + 'eleven_point_audit')).status, 403);
  assert.equal((await server.call(server.admin, url + 'eleven_point_audit')).body.rows.length, 11);
});
