import assert from 'node:assert/strict';
import { test } from 'node:test';
import { documentDebtHistories, documentPaymentPlan, paymentJournalLines } from '../paymentRules.mjs';

const doc = (over) => ({ documentType: 'sale', subtype: 'Đơn bán hàng', status: 'Đã bàn giao', amount: 1000, paidAmount: 300, ...over });

test('kế hoạch thanh toán: hướng thu chi, tài khoản đối ứng và số còn thanh toán được', () => {
  assert.deepEqual(documentPaymentPlan(doc()), { type: 'Thu', partnerAccount: '131', category: 'Thu tiền khách hàng theo chứng từ', note: 'Thu tiền khách hàng', limit: 1000, remaining: 700 });
  assert.equal(documentPaymentPlan(doc(), 200).remaining, 500, 'trừ hàng trả lại, giảm giá');
  assert.equal(documentPaymentPlan(doc({ documentType: 'purchase', subtype: 'Hóa đơn đầu vào' })).type, 'Chi');
  assert.equal(documentPaymentPlan(doc({ documentType: 'invoice', subtype: 'Đầu ra' })).partnerAccount, '131');
  const refund = documentPaymentPlan(doc({ subtype: 'Hàng bán bị trả lại' }), 999);
  assert.deepEqual([refund.type, refund.partnerAccount, refund.remaining], ['Chi', '131', 700], 'hoàn tiền khách không trừ credit');
  const supplierRefund = documentPaymentPlan(doc({ documentType: 'purchase', subtype: 'Giảm giá hàng mua' }));
  assert.deepEqual([supplierRefund.type, supplierRefund.partnerAccount], ['Thu', '331']);
  assert.equal(documentPaymentPlan(doc({ paidAmount: 1000 })).remaining, 0);
});

test('không thanh toán chứng từ đã hủy, báo giá hoặc loại chưa hỗ trợ', () => {
  assert.match(documentPaymentPlan(doc({ status: 'Đã hủy' })).problem, /đã hủy/);
  assert.match(documentPaymentPlan(doc({ subtype: 'Báo giá' })).problem, /Báo giá/);
  assert.match(documentPaymentPlan(doc({ documentType: 'invoice', subtype: 'Khác' })).problem, /chưa có quy tắc/);
});

test('dòng hạch toán thu và chi', () => {
  const thu = documentPaymentPlan(doc());
  assert.deepEqual(paymentJournalLines(thu, '1121', 500, 'x'), [{ description: 'x', debitAccount: '1121', creditAccount: '131', amount: 500 }]);
  const chi = documentPaymentPlan(doc({ documentType: 'purchase', subtype: 'Đơn mua hàng' }));
  assert.deepEqual(paymentJournalLines(chi, '1121', 500, 'y'), [{ description: 'y', debitAccount: '331', creditAccount: '1121', amount: 500 }]);
});

test('đối trừ theo từng hóa đơn, lấy ngày muộn hơn và không cộng trùng phiếu', () => {
  const docs = ['a', 'b'].map(key => doc({ key, code: key.toUpperCase(), documentDate: '2026-01-01' }));
  const voucher = { id: 'v', code: 'PT', amount: '600', transaction_type: 'Thu', transaction_date: '2026-01-10', source_document: 'A' };
  const parts = ['a', 'B'].map((documentKey, i) => ({
    documentKey, cashVoucherId: 'v', side: 'receivable', clearingDate: i ? '2026-01-12' : '2026-01-09', amount: 300,
  }));
  const result = documentDebtHistories(docs, [voucher], parts);
  assert.deepEqual(result.get('a').payments, [{ code: 'PT', kind: 'clearing', date: '2026-01-10', amount: 300 }]);
  assert.equal(result.get('b').payments[0].date, '2026-01-12');
  assert.equal(documentDebtHistories(docs, [{ ...voucher, amount: 599 }], parts).get('a').payments, null);
  assert.equal(documentDebtHistories(docs, [{ ...voucher, transaction_type: 'Chi' }], parts).get('b').payments, null);
  assert.equal(documentDebtHistories(docs, [], []).get('a').payments, null);
  assert.equal(documentDebtHistories([doc({ key: 'c', status: 'Chờ duyệt' })], [], []).get('c').eligible, false);
});
