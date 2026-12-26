import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractShopPaymentCodeMatch } from '../shopSourcesEngine.mjs';
import {
  buildInternalTransferIndex,
  isNonSalesOrInternalBank,
  isNonSalesOrInternalCash,
} from '../contextualAlertsEngine.mjs';

test('extractShopPaymentCodeMatch supports prefixless KiShop buyer deposit tokens without false positives', () => {
  const shops = [
    { id: 'shop-kishop', code: 'SYS-KISHOP', name: 'Kishop', status: 'active' },
    { id: 'shop-kiyomc', code: 'KIYOMC', name: 'Nguồn thu kiyomc', status: 'active' },
  ];
  const products = [
    {
      id: 'prod-kishop',
      shop_id: 'shop-kishop',
      code: 'SYS-PHISAN',
      name: 'Phí sàn',
      status: 'active',
      is_default: 1,
      payment_code_prefix: '',
      payment_code_suffix_from: 8,
      payment_code_suffix_to: 10,
      payment_code_suffix_type: 'alphanumeric',
    },
    {
      id: 'prod-kmc',
      shop_id: 'shop-kiyomc',
      code: 'DV1',
      name: 'Cloud Server KiyoMC',
      status: 'active',
      is_default: 1,
      payment_code_prefix: 'KMCNAP',
      payment_code_suffix_from: 4,
      payment_code_suffix_to: 10,
      payment_code_suffix_type: 'alphanumeric',
    },
  ];

  for (const token of ['mqv9z2tcj', 'ogpoarvjh', 'ctlhokvhq', 'olyu87wyp']) {
    const hit = extractShopPaymentCodeMatch({ content: token, referenceCode: 'FT26357178506565' }, shops, products);
    assert.ok(hit, `Expected ${token} to match KiShop`);
    assert.equal(hit.shop.id, 'shop-kishop');
    assert.equal(hit.paymentCode, token.toUpperCase());
  }

  const kmcHit = extractShopPaymentCodeMatch({ content: 'O5CH7LG65QC3-KMCNAPNZ52H9', referenceCode: 'FT26362295242627' }, shops, products);
  assert.equal(kmcHit?.shop?.id, 'shop-kiyomc');

  for (const nonOrder of [
    'BankAPINotify',
    'MAI THI HOA gop von- Ma GD ACSP/ fk074844',
    'HUYNH VAN PHUC chuyen tien',
    'THANH TOAN TRUNG GIAN NAP THE CAO FT26355554092100',
  ]) {
    const miss = extractShopPaymentCodeMatch({ content: nonOrder, referenceCode: 'FT26359031908906' }, shops, products);
    assert.equal(miss, null, `Expected "${nonOrder}" NOT to match KiShop`);
  }
});

test('internal transfer & non-sales helpers exclude interest, owner capital, and NAP THE CAO internal transfers', () => {
  const transferIndex = buildInternalTransferIndex([
    {
      payload_json: JSON.stringify({
        status: 'Đã nhận theo sao kê',
        bankTxId: 'bank-nap-the',
        bankReference: 'FT26353004890415',
      }),
    },
    {
      payload_json: JSON.stringify({
        status: 'Đã hủy',
        bankTxId: 'bank-canceled',
        bankReference: 'FT99999999999999',
      }),
    },
  ]);

  assert.equal(
    isNonSalesOrInternalCash({
      category: 'Thu lãi tiền gửi ngân hàng',
      counterparty: 'MBBank',
      note: 'BankAPINotify',
      source_document: 'bank-tx:bank-interest',
    }, transferIndex),
    true,
  );
  assert.equal(
    isNonSalesOrInternalCash({
      category: 'Nhận vốn góp của chủ sở hữu',
      counterparty: 'Khách hàng chuyển khoản',
      note: 'MAI THI HOA gop von',
      source_document: 'bank-tx:bank-gopvon',
    }, transferIndex),
    true,
  );
  assert.equal(
    isNonSalesOrInternalCash({
      category: 'Thu tiền gửi ngân hàng',
      counterparty: 'Khách hàng chuyển khoản',
      note: 'THANH TOAN TRUNG GIAN NAP THE CAO FT26355554092100',
      source_document: 'bank-tx:bank-nap-the',
    }, transferIndex),
    true,
  );
  assert.equal(
    isNonSalesOrInternalBank({
      id: 'bank-nap-the',
      transfer_type: 'in',
      reference_code: 'FT26353004890415',
      content: 'THANH TOAN TRUNG GIAN NAP THE CAO',
    }, new Map(), transferIndex),
    true,
  );
  assert.equal(
    isNonSalesOrInternalCash({
      category: 'Thu tiền gửi ngân hàng',
      counterparty: 'Khách hàng chuyển khoản',
      note: 'mqv9z2tcj',
      source_document: 'bank-tx:bank-kishop',
    }, transferIndex),
    false,
  );
  assert.equal(
    isNonSalesOrInternalCash({
      category: 'Thu tiền gửi ngân hàng',
      counterparty: 'Khách hàng chuyển khoản',
      note: 'HUYNH VAN PHUC chuyen tien',
      source_document: 'bank-tx:bank-phuc',
    }, transferIndex),
    false,
  );
});
