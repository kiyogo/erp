import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pickBestShopProductInList } from '../shopSourcesEngine.mjs';
import { applyCashAutomationToDraft, extractRetailVisaMerchant } from '../cashIntegrationsEngine.mjs';
import { isForeignContractorOutflow } from '../contextualAlertsEngine.mjs';

describe('Shop product matching & Bank automation fixes', () => {
  const kiyomcShop = {
    id: 'shop-kiyomc',
    code: 'KIYOMC',
    name: 'Nguồn thu kiyomc',
    channel_type: 'web',
    default_item_name: 'Dịch vụ cho thuê máy chủ đám mây (Cloud Server) KiyoMC',
    default_item_code: 'DV1',
    default_unit: 'Lần',
    default_vat_rate: 10,
    default_buyer_name: 'Bán cho người tiêu dùng',
    default_receivable_account: '131',
    status: 'active',
  };

  const kiyomcProducts = [
    {
      id: 'prod-dv1',
      shop_id: 'shop-kiyomc',
      code: 'DV1',
      name: 'Dịch vụ cho thuê máy chủ đám mây (Cloud Server) KiyoMC',
      unit: 'Lần',
      unit_price: 0,
      vat_rate: 10,
      is_default: 1,
      status: 'active',
      payment_code_prefix: 'KMCNAP',
      payment_code_suffix_from: 4,
      payment_code_suffix_to: 10,
      payment_code_suffix_type: 'alphanumeric',
    },
    {
      id: 'prod-m-xeon-2g',
      shop_id: 'shop-kiyomc',
      code: 'KMC-M-XEON-2G',
      name: 'Thuê máy chủ Minecraft Intel Xeon E 2G - Gói tháng (30 ngày)',
      unit: 'Tháng',
      unit_price: 28800,
      vat_rate: 10,
      is_default: 0,
      status: 'active',
      payment_code_prefix: '',
    },
    {
      id: 'prod-m-ryzen-6g',
      shop_id: 'shop-kiyomc',
      code: 'KMC-M-RYZEN7-6G',
      name: 'Thuê máy chủ Minecraft AMD Ryzen 7 3700X 6G - Gói tháng (30 ngày)',
      unit: 'Tháng',
      unit_price: 1238400,
      vat_rate: 10,
      is_default: 0,
      status: 'active',
      payment_code_prefix: '',
    },
    {
      id: 'prod-h-xeon-19g',
      shop_id: 'shop-kiyomc',
      code: 'KMC-H-XEON-19G',
      name: 'Thuê máy chủ Minecraft Intel Xeon E 19G - Theo giờ',
      unit: 'Giờ',
      unit_price: 6000,
      vat_rate: 10,
      is_default: 0,
      status: 'active',
      payment_code_prefix: '',
    },
  ];

  it('matches exact 30-day monthly package for KMCNAP top-up while keeping DV1 for arbitrary wallet top-ups', () => {
    const monthlyHit = pickBestShopProductInList(kiyomcShop, kiyomcProducts, 1238400, 'KMCNAP9UGL6R');
    assert.equal(monthlyHit?.code, 'KMC-M-RYZEN7-6G');
    assert.equal(monthlyHit?.unit, 'Tháng');
    assert.equal(monthlyHit?.unitPrice, 1238400);

    const xeon2gHit = pickBestShopProductInList(kiyomcShop, kiyomcProducts, 28800, 'KMCNAP46QXBN');
    assert.equal(xeon2gHit?.code, 'KMC-M-XEON-2G');
    assert.equal(xeon2gHit?.unit, 'Tháng');

    const walletTopup = pickBestShopProductInList(kiyomcShop, kiyomcProducts, 50000, 'KMCNAP5WC2QA');
    assert.equal(walletTopup?.code, 'DV1');
    assert.equal(walletTopup?.unit, 'Lần');

    // Must NOT mis-match 6.000 đ wallet top-up to hourly 6.000 đ/Giờ Xeon 19G
    const hourlyCollisionGuard = pickBestShopProductInList(kiyomcShop, kiyomcProducts, 6000, 'KMCNAP3B53XD');
    assert.equal(hourlyCollisionGuard?.code, 'DV1');
    assert.equal(hourlyCollisionGuard?.unit, 'Lần');
  });

  it('auto-classifies KiShop marketplace buyer deposits to TK 3388 escrow and skips e-invoice draft', () => {
    const kishop = {
      id: 'shop-kishop',
      code: 'SYS-20261216-7EF63BF8',
      name: 'Kishop',
      channel_type: 'marketplace',
      platform: 'shop.kiyo.vn',
      default_item_name: 'Phí sàn',
      default_item_code: 'SYS-20261216-B54E37DB',
      default_unit: 'Lần',
      default_vat_rate: 10,
      default_buyer_name: 'Bán cho người tiêu dùng',
      default_receivable_account: '131',
      status: 'active',
    };
    const kishopProd = {
      id: 'prod-kishop',
      shop_id: 'shop-kishop',
      code: 'SYS-20261216-B54E37DB',
      name: 'Phí sàn',
      unit: 'Lần',
      unit_price: 0,
      vat_rate: 10,
      is_default: 1,
      status: 'active',
      payment_code_prefix: '',
      payment_code_suffix_from: 8,
      payment_code_suffix_to: 10,
      payment_code_suffix_type: 'alphanumeric',
    };
    const bankRow = {
      id: 'bank-4do',
      transfer_type: 'in',
      amount: 40000,
      content: '4do3fcp6u',
      payment_code: '4DO3FCP6U',
      reference_code: 'FT26364018234374',
      transaction_date: '2026-12-30 21:32:00',
      provider: 'sepay',
      bank_brand: 'MBBank',
      shop_id: 'shop-kishop',
    };
    const baseDraft = {
      bankTxId: bankRow.id,
      transferType: 'in',
      voucherType: 'Thu',
      amount: 40000,
      date: '2026-12-30',
      voucherDate: '2026-12-30',
      category: 'Thu tiền bán hàng',
      detectedCounterparty: '',
      recipientOrPayer: 'Bán cho người tiêu dùng',
      payerName: 'Bán cho người tiêu dùng',
      description: 'Thu tiền bán hàng',
      debitAccount: '1121',
      creditAccount: '131',
      business: 'Thu tiền bán hàng',
      reference: '4DO3FCP6U',
      note: '4do3fcp6u',
      paymentCode: '4DO3FCP6U',
      referenceCode: 'FT26364018234374',
      shopId: 'shop-kishop',
    };
    const automationCtx = {
      activeRules: [],
      shopSources: [kishop],
      shopProducts: [kishopProd],
      shopProductsByShopId: new Map([['shop-kishop', [kishopProd]]]),
      retailVisaMaxByRef: new Map(),
    };

    const result = applyCashAutomationToDraft(baseDraft, bankRow, { bankName: 'MBBank' }, { regime: 'TT99', validCodeSet: new Set(['1121', '3388', '131', '6427']) }, automationCtx);
    assert.equal(result.creditAccount, '3388');
    assert.equal(result.debitAccount, '1121');
    assert.equal(result.skipAutoDraftEInvoice, true);
    assert.equal(result.autoPostToCash, true);
    assert.match(result.category, /Thu hộ tiền nạp ví sàn TMĐT/i);
  });

  it('splits RetailVISADN main foreign charge from same-reference Visa FX conversion fee', () => {
    const content = 'RetailVISADN-889313-14.85-USD-636413289072-CONTABO HOLD ONLY-The 1161889290';
    assert.equal(extractRetailVisaMerchant(content), 'Contabo GmbH');

    const ref = 'FT26364396100311';
    const automationCtx = {
      activeRules: [],
      shopSources: [],
      shopProducts: [],
      shopProductsByShopId: new Map(),
      retailVisaMaxByRef: new Map([[ref, 386917]]),
    };
    const accountingCtx = { regime: 'TT99', validCodeSet: new Set(['1121', '6427', '331']) };

    const mainBank = { id: 'b-main', transfer_type: 'out', amount: 386917, content, reference_code: ref, provider: 'sepay', bank_brand: 'MBBank' };
    const mainDraft = applyCashAutomationToDraft(
      { bankTxId: 'b-main', transferType: 'out', voucherType: 'Chi', amount: 386917, date: '2026-12-30', debitAccount: '331', creditAccount: '1121', detectedCounterparty: '', recipientOrPayer: 'Đối tác nhận tiền', description: '', note: content, referenceCode: ref },
      mainBank,
      { bankName: 'MBBank' },
      accountingCtx,
      automationCtx,
    );
    assert.equal(mainDraft.recipientOrPayer, 'Contabo GmbH');
    assert.equal(mainDraft.debitAccount, '6427');
    assert.equal(mainDraft.creditAccount, '1121');
    assert.equal(mainDraft.matchedBy, 'foreign_card_payment');
    assert.equal(isForeignContractorOutflow({ status: 'Đã hoàn thành', transaction_type: 'Chi', amount: 386917, category: mainDraft.category, counterparty: mainDraft.recipientOrPayer, note: content, source_document: 'bank-tx:b-main' }), true);

    const feeBank = { id: 'b-fee', transfer_type: 'out', amount: 5107, content, reference_code: ref, provider: 'sepay', bank_brand: 'MBBank' };
    const feeDraft = applyCashAutomationToDraft(
      { bankTxId: 'b-fee', transferType: 'out', voucherType: 'Chi', amount: 5107, date: '2026-12-30', debitAccount: '331', creditAccount: '1121', detectedCounterparty: '', recipientOrPayer: 'Đối tác nhận tiền', description: '', note: content, referenceCode: ref },
      feeBank,
      { bankName: 'MBBank' },
      accountingCtx,
      automationCtx,
    );
    assert.equal(feeDraft.recipientOrPayer, 'MBBank');
    assert.equal(feeDraft.debitAccount, '6427');
    assert.equal(feeDraft.creditAccount, '1121');
    assert.equal(feeDraft.matchedBy, 'visa_fx_fee');
    assert.equal(isForeignContractorOutflow({ status: 'Đã hoàn thành', transaction_type: 'Chi', amount: 5107, category: feeDraft.category, counterparty: feeDraft.recipientOrPayer, note: content, source_document: 'bank-tx:b-fee' }), false);
  });
});
