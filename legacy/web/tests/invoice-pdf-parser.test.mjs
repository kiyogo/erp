import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInvoiceFieldsFromText } from '../src/utils/invoicePdfParser.ts';

test('parseInvoiceFieldsFromText reads Vietnamese VAT e-invoice fields accurately', () => {
  const txt = `
    HÓA ĐƠN GIÁ TRỊ GIA TĂNG
    Ký hiệu: 1C26TAA
    Số hóa đơn: 00121917
    Ngày 03 tháng 12 năm 2026
    MST: 0302712571
    Cộng tiền hàng: 1.272.000
    Tiền thuế GTGT: 98.880
    Tổng cộng thanh toán: 1.370.880
  `;
  const parsed = parseInvoiceFieldsFromText(txt);
  assert.ok(parsed);
  assert.equal(parsed.kind, 'pdf');
  assert.equal(parsed.invoiceSeries, '1C26TAA');
  assert.equal(parsed.invoiceNumber, '00121917');
  assert.equal(parsed.documentNumber, '1C26TAA00121917');
  assert.equal(parsed.invoiceDate, '2026-12-03');
  assert.equal(parsed.sellerTaxCode, '0302712571');
  assert.equal(parsed.subtotalAmount, 1272000);
  assert.equal(parsed.vatAmount, 98880);
  assert.equal(parsed.totalAmount, 1370880);
});

test('parseInvoiceFieldsFromText detects Form 04/SS-HDDT notice and returns null for noise', () => {
  const txt04 = `
    THÔNG BÁO HÓA ĐƠN ĐIỆN TỬ CÓ SAI SÓT (Mẫu số 04/SS-HĐĐT)
    Số thông báo: TB-04SS-2026-09
    Ngày lập: 29/12/2026
    Ký hiệu: C26TKN
    Số HĐ: 1609
  `;
  const parsed = parseInvoiceFieldsFromText(txt04);
  assert.ok(parsed);
  assert.equal(parsed.kind, '04ss');
  assert.equal(parsed.documentNumber, 'TB-04SS-2026-09');
  assert.equal(parsed.resolutionDate, '2026-12-29');
  assert.equal(parsed.resolutionType, 'einvoice_04ss_notice');

  assert.equal(parseInvoiceFieldsFromText('random text'), null);
});
