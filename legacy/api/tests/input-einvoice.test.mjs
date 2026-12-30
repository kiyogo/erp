import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInputEInvoiceDedupKey,
  evaluateInputEInvoiceCompliance,
  parseVietnameseEInvoiceXml,
  parseVatRateValue,
} from '../inputEInvoiceRules.mjs';

const SAMPLE_TT78_XML = `<?xml version="1.0" encoding="UTF-8"?>
<HDon>
  <DLHDon Id="ID1">
    <TTChung>
      <KHMSHDon>1</KHMSHDon>
      <KHHDon>C26TAA</KHHDon>
      <SHDon>00001234</SHDon>
      <NLap>2026-12-10</NLap>
      <DVTTe>VND</DVTTe>
      <HTTToan>TM/CK</HTTToan>
    </TTChung>
    <NDHDon>
      <NBan>
        <Ten>CÔNG TY TNHH HẠ TẦNG CLOUD VN</Ten>
        <MST>0101234567</MST>
        <DChi>Hà Nội</DChi>
      </NBan>
      <NMua>
        <Ten>CÔNG TY CỔ PHẦN KIYOVN</Ten>
        <MST>5901249295</MST>
      </NMua>
      <DSHHDVu>
        <HHDVu>
          <STT>1</STT>
          <MHHDVu>SRV01</MHHDVu>
          <THHDVu>Thuê máy chủ vật lý tháng 12/2026</THHDVu>
          <DVTinh>Tháng</DVTinh>
          <SLuong>1</SLuong>
          <DGia>6000000</DGia>
          <ThTien>6000000</ThTien>
          <TSuat>8%</TSuat>
          <TThue>480000</TThue>
        </HHDVu>
      </DSHHDVu>
      <TToan>
        <THTTLTSuat><LTSuat><TSuat>8%</TSuat><ThTien>6000000</ThTien><TThue>480000</TThue></LTSuat></THTTLTSuat>
        <TgTCThue>6000000</TgTCThue>
        <TgTThue>480000</TgTThue>
        <TgTTTBSo>6480000</TgTTTBSo>
      </TToan>
    </NDHDon>
  </DLHDon>
  <MCCQT>00A1B2C3D4E5F6</MCCQT>
  <DSCKS><NBan><Signature><SignatureValue>abc123</SignatureValue></Signature></NBan></DSCKS>
</HDon>`;

test('parseVietnameseEInvoiceXml extracts TT78/ND123 XML fields accurately', () => {
  const parsed = parseVietnameseEInvoiceXml(SAMPLE_TT78_XML);
  assert.equal(parsed.templateCode, '1');
  assert.equal(parsed.invoiceSeries, 'C26TAA');
  assert.equal(parsed.invoiceNumber, '00001234');
  assert.equal(parsed.invoiceDate, '2026-12-10');
  assert.equal(parsed.sellerTaxCode, '0101234567');
  assert.equal(parsed.sellerName, 'CÔNG TY TNHH HẠ TẦNG CLOUD VN');
  assert.equal(parsed.cqtCode, '00A1B2C3D4E5F6');
  assert.equal(parsed.subtotalAmount, 6000000);
  assert.equal(parsed.vatRate, 8);
  assert.equal(parsed.vatAmount, 480000);
  assert.equal(parsed.totalAmount, 6480000);
  assert.equal(parsed.hasDigitalSignature, true);
  assert.equal(parsed.items.length, 1);
  assert.equal(buildInputEInvoiceDedupKey(parsed), '0101234567|1|C26TAA|1234');
});

test('evaluateInputEInvoiceCompliance flags invoices >= 5M VND after 2025-07-01 without bank payment', () => {
  const withoutBank = evaluateInputEInvoiceCompliance({
    invoiceDate: '2026-12-10',
    totalAmount: 6480000,
    vatAmount: 480000,
    paymentMethod: 'TM/CK',
    sellerTaxCode: '0101234567',
  }, { hasBankPayment: false });
  assert.equal(withoutBank.threshold, 5_000_000);
  assert.equal(withoutBank.nonCashRequired, true);
  assert.equal(withoutBank.nonCashCompliant, false);
  assert.equal(withoutBank.deductibleVat, false);

  const withBank = evaluateInputEInvoiceCompliance({
    invoiceDate: '2026-12-10',
    totalAmount: 6480000,
    vatAmount: 480000,
    paymentMethod: 'TM/CK',
    sellerTaxCode: '0101234567',
  }, { hasBankPayment: true });
  assert.equal(withBank.nonCashCompliant, true);
  assert.equal(withBank.deductibleVat, true);
});

test('unknown rates and mixed groups cannot become an automatic zero or the first rate', () => {
  for (const raw of ['', undefined, 'xx%', '1%0', '0x0', '%']) assert.ok(Number.isNaN(parseVatRateValue(raw)));
  assert.equal(parseVatRateValue('0%'), 0);
  assert.equal(parseVatRateValue('8,00%'), 8);
  assert.equal(parseVatRateValue('KCT'), -2);
  assert.equal(parseVatRateValue('KKKNT'), -1);
  assert.throws(() => parseVietnameseEInvoiceXml(SAMPLE_TT78_XML.replace('<TSuat>8%</TSuat>', '<TSuat>?</TSuat>')), /Dòng 1/);
  assert.throws(() => parseVietnameseEInvoiceXml(SAMPLE_TT78_XML.replace('</THTTLTSuat>', '<LTSuat><TSuat>5%</TSuat></LTSuat></THTTLTSuat>')), /nhiều mức/);
  assert.throws(() => parseVietnameseEInvoiceXml(SAMPLE_TT78_XML.replace('<TgTThue>480000', '<TgTThue>0')), /không khớp/);
});

test('Đối chiếu nhóm thuế, dòng ghi chú và số thập phân trong XML', () => {
  const xml = SAMPLE_TT78_XML.replace('<SLuong>1', '<SLuong>1.000')
    .replace('</DSHHDVu>', '<HHDVu><TChat>4</TChat><THHDVu>Ghi chú</THHDVu></HHDVu></DSHHDVu>');
  const parsed = parseVietnameseEInvoiceXml(xml);
  assert.equal(parsed.items[0].quantity, 1);
  assert.equal(parsed.items[1].vatRate, null);
  assert.deepEqual(parsed.vatGroups, [{ vatRate: 8, subtotalAmount: 6000000, vatAmount: 480000, discountAmount: 0 }]);
  for (const invalid of [xml.replace('<ThTien>6000000', '<ThTien>1000'), xml.replace('<ThTien>6000000', '<ThTien>1..0'),
    xml.replace('<TThue>480000', '<TThue>480001'), xml + xml]) {
    assert.throws(() => parseVietnameseEInvoiceXml(invalid));
  }
});
