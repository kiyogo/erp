import { replacedInvoiceIds } from './invoiceLifecycle.mjs';
import { randomUUID } from 'node:crypto';
import db from './db.mjs';
import {
  createLinkError,
  emitDomainEvent,
  safeJsonParse,
  toVndInt,
} from './documentLinksEngine.mjs';
import {
  DEFAULT_CONSUMER_BUYER_NAME,
  detectPaymentIntermediaryBuyer,
  isCustomNonDefaultBuyerName,
} from './invoiceComplianceRules.mjs';

export const SHOP_CHANNEL_TYPES = Object.freeze(['web', 'marketplace', 'pos', 'b2b', 'other']);
export const PAYMENT_CODE_SUFFIX_TYPES = Object.freeze(['digits', 'alphanumeric', 'letters']);

export function formatPaymentCodeExample(prefix = '', suffixTo = 10, suffixType = 'digits') {
  const cleanPrefix = String(prefix || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!cleanPrefix) return '';
  const len = Math.max(1, Math.min(20, Math.floor(Number(suffixTo) || 10)));
  if (suffixType === 'letters') return `${cleanPrefix}${'A'.repeat(len)}`;
  if (suffixType === 'alphanumeric') return `${cleanPrefix}${'1A'.repeat(Math.ceil(len / 2)).slice(0, len)}`;
  return `${cleanPrefix}${'1'.repeat(len)}`;
}

export function normalizePaymentCodePatternInput(body = {}, fallback = null) {
  const rawPrefix = body?.paymentCodePrefix !== undefined
    ? String(body.paymentCodePrefix || '').trim().toUpperCase()
    : String(fallback?.payment_code_prefix || '').trim().toUpperCase();
  if (rawPrefix && !/^[A-Z]{2,12}$/.test(rawPrefix)) {
    throw createLinkError(
      422,
      'Tiền tố mã thanh toán phải gồm 2 đến 12 ký tự chữ cái A-Z (ví dụ: DH, DONHANG).',
      'INVALID_PAYMENT_CODE_PREFIX',
    );
  }
  const rawFrom = body?.paymentCodeSuffixFrom !== undefined
    ? Number(body.paymentCodeSuffixFrom)
    : Number(fallback?.payment_code_suffix_from ?? 3);
  const rawTo = body?.paymentCodeSuffixTo !== undefined
    ? Number(body.paymentCodeSuffixTo)
    : Number(fallback?.payment_code_suffix_to ?? 10);
  const suffixFrom = Number.isFinite(rawFrom) ? Math.floor(rawFrom) : 3;
  const suffixTo = Number.isFinite(rawTo) ? Math.floor(rawTo) : 10;
  if (suffixFrom < 1 || suffixFrom > 20 || suffixTo < suffixFrom || suffixTo > 20) {
    throw createLinkError(
      422,
      'Độ dài hậu tố mã thanh toán phải từ 1 đến 20 ký tự và giá trị Đến phải lớn hơn hoặc bằng Từ.',
      'INVALID_PAYMENT_CODE_SUFFIX_RANGE',
    );
  }
  const rawType = body?.paymentCodeSuffixType !== undefined
    ? String(body.paymentCodeSuffixType || '').trim()
    : String(fallback?.payment_code_suffix_type || 'digits').trim();
  const suffixType = PAYMENT_CODE_SUFFIX_TYPES.includes(rawType) ? rawType : 'digits';
  return {
    paymentCodePrefix: rawPrefix,
    paymentCodeSuffixFrom: suffixFrom,
    paymentCodeSuffixTo: suffixTo,
    paymentCodeSuffixType: suffixType,
  };
}

function matchPaymentPatternToken(searchPool, patternRow) {
  const prefix = String(patternRow?.payment_code_prefix || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!prefix || prefix.length < 2) return '';
  const from = Math.max(1, Math.min(20, Math.floor(Number(patternRow?.payment_code_suffix_from ?? 3) || 3)));
  const to = Math.max(from, Math.min(20, Math.floor(Number(patternRow?.payment_code_suffix_to ?? 10) || 10)));
  const suffixType = PAYMENT_CODE_SUFFIX_TYPES.includes(patternRow?.payment_code_suffix_type)
    ? patternRow.payment_code_suffix_type
    : 'digits';
  const charClass = suffixType === 'letters' ? '[A-Z]' : suffixType === 'alphanumeric' ? '[A-Z0-9]' : '[0-9]';
  const esc = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|[^A-Z0-9])(${esc}${charClass}{${from},${to}})(?=$|[^A-Z0-9])`, 'i');
  const hit = searchPool.match(re);
  return hit && hit[1] ? String(hit[1]).toUpperCase() : '';
}

const NON_PREFIX_EXCLUDED_TOKEN_RE = /^(FT|MB|VCB|TCB|ACB|TPB|BIDV|VPB|AGRI|MBCT|ACSP|TC|SEP|INV|PTNH|PCNH|DBH|HD|TRF|SYS|QR|CK)[A-Z0-9]*$|^BANKAPINOTIFY$/i;

function matchPrefixlessSingleToken(rawCandidates = [], patternRow) {
  const from = Math.max(6, Math.min(20, Math.floor(Number(patternRow?.payment_code_suffix_from ?? 8) || 8)));
  const to = Math.max(from, Math.min(20, Math.floor(Number(patternRow?.payment_code_suffix_to ?? 12) || 12)));
  const suffixType = PAYMENT_CODE_SUFFIX_TYPES.includes(patternRow?.payment_code_suffix_type)
    ? patternRow.payment_code_suffix_type
    : 'digits';
  if (suffixType === 'digits') return '';
  const tokenRe = suffixType === 'letters'
    ? new RegExp(`^[A-Z]{${from},${to}}$`, 'i')
    : new RegExp(`^(?=.*[A-Z])[A-Z0-9]{${from},${to}}$`, 'i');
  for (const raw of rawCandidates) {
    const clean = String(raw || '').trim();
    if (!clean || /\s/.test(clean)) continue;
    if (NON_PREFIX_EXCLUDED_TOKEN_RE.test(clean)) continue;
    if (tokenRe.test(clean)) return clean.toUpperCase();
  }
  return '';
}

export function extractShopPaymentCodeMatch({ paymentCode = '', content = '', referenceCode = '' } = {}, shopRows = [], productRows = []) {
  const searchPool = [paymentCode, content, referenceCode]
    .map((x) => String(x || '').trim().toUpperCase())
    .filter(Boolean)
    .join(' ');
  if (!searchPool) return null;

  const shopList = Array.isArray(shopRows) ? shopRows : [];
  const shopById = new Map(shopList.filter(Boolean).map((s) => [s.id, s]));

  // 1. Product-level payment code patterns first (longest prefix wins)
  const activeProducts = (Array.isArray(productRows) ? productRows : [])
    .filter((p) => p && p.status !== 'inactive' && String(p.payment_code_prefix || '').trim())
    .sort((a, b) => (
      String(b.payment_code_prefix || '').trim().length - String(a.payment_code_prefix || '').trim().length
      || Number(b.is_default || 0) - Number(a.is_default || 0)
    ));

  for (const prod of activeProducts) {
    const parentShop = shopById.get(prod.shop_id) || null;
    if (shopList.length > 0 && parentShop && parentShop.status === 'inactive') continue;
    if (shopList.length > 0 && !parentShop) continue;
    const matchedCode = matchPaymentPatternToken(searchPool, prod);
    if (matchedCode) {
      return {
        shop: parentShop || { id: prod.shop_id, code: '', name: '', status: 'active' },
        product: prod,
        paymentCode: matchedCode,
        matchedLevel: 'product',
      };
    }
  }

  // 2. Legacy shop-level fallback if any shop still carries an unmigrated pattern
  const activeShops = shopList
    .filter((s) => s && s.status !== 'inactive' && String(s.payment_code_prefix || '').trim())
    .sort((a, b) => String(b.payment_code_prefix || '').length - String(a.payment_code_prefix || '').length);

  for (const shop of activeShops) {
    const matchedCode = matchPaymentPatternToken(searchPool, shop);
    if (matchedCode) {
      return {
        shop,
        product: null,
        paymentCode: matchedCode,
        matchedLevel: 'shop',
      };
    }
  }

  // 3. Prefixless single-token buyer deposit codes (e.g. KiShop 8-10 char alphanumeric codes like mqv9z2tcj)
  const prefixlessProducts = (Array.isArray(productRows) ? productRows : [])
    .filter((p) => p && p.status !== 'inactive' && !String(p.payment_code_prefix || '').trim() && p.payment_code_suffix_type !== 'digits');
  for (const prod of prefixlessProducts) {
    const parentShop = shopById.get(prod.shop_id) || null;
    if (shopList.length > 0 && (!parentShop || parentShop.status === 'inactive')) continue;
    const matchedCode = matchPrefixlessSingleToken([paymentCode, content], prod);
    if (matchedCode) {
      return {
        shop: parentShop || { id: prod.shop_id, code: '', name: '', status: 'active' },
        product: prod,
        paymentCode: matchedCode,
        matchedLevel: 'product',
      };
    }
  }
  return null;
}

const HOURLY_UNIT_RE = /^(giờ|gio|hour|hours|hr|hrs|h)$/i;

function isHourlyBillingUnit(unit = '') {
  return HOURLY_UNIT_RE.test(String(unit || '').trim());
}

function findFixedPackagePriceMatch(activeProds = [], targetAmt = 0) {
  if (!(targetAmt > 0) || !Array.isArray(activeProds) || activeProds.length === 0) return null;
  return activeProds.find(
    (p) => toVndInt(p.unit_price) > 0
      && toVndInt(p.unit_price) === targetAmt
      && !isHourlyBillingUnit(p.unit),
  ) || null;
}

export function pickBestShopProductInList(shop, products = [], amount = 0, text = '') {
  const activeProds = (Array.isArray(products) ? products : []).filter((p) => p && p.status !== 'inactive');
  const normText = String(text || '').trim().toUpperCase();
  const targetAmt = toVndInt(amount);

  if (normText && activeProds.length > 0) {
    const patternHit = extractShopPaymentCodeMatch({ paymentCode: text, content: text, referenceCode: text }, shop ? [shop] : [], activeProds);
    if (patternHit?.product) {
      const p = patternHit.product;
      const isGenericZeroDefault = Number(p.is_default || 0) === 1 && toVndInt(p.unit_price) === 0;
      const fixedPkg = isGenericZeroDefault ? findFixedPackagePriceMatch(activeProds, targetAmt) : null;
      const chosen = fixedPkg || p;
      return {
        id: chosen.id,
        code: chosen.code || shop?.default_item_code || 'SP01',
        name: chosen.name || shop?.default_item_name || '',
        unit: chosen.unit || shop?.default_unit || 'Lần',
        unitPrice: toVndInt(chosen.unit_price),
        vatRate: chosen.vat_rate !== undefined && chosen.vat_rate !== null && Number.isFinite(Number(chosen.vat_rate))
          ? Number(chosen.vat_rate)
          : (Number.isFinite(Number(shop?.default_vat_rate)) ? Number(shop.default_vat_rate) : 10),
        paymentCodePrefix: String(chosen.payment_code_prefix || p.payment_code_prefix || '').trim().toUpperCase(),
      };
    }

    for (const p of activeProds) {
      const candidates = [p.api_sku, p.code]
        .map((c) => String(c || '').trim().toUpperCase())
        .filter((c) => c.length >= 2);
      if (candidates.some((c) => normText.includes(c))) {
        return {
          id: p.id,
          code: p.code || shop?.default_item_code || 'SP01',
          name: p.name || shop?.default_item_name || '',
          unit: p.unit || shop?.default_unit || 'Lần',
          unitPrice: toVndInt(p.unit_price),
          vatRate: p.vat_rate !== undefined && p.vat_rate !== null && Number.isFinite(Number(p.vat_rate))
            ? Number(p.vat_rate)
            : (Number.isFinite(Number(shop?.default_vat_rate)) ? Number(shop.default_vat_rate) : 10),
          paymentCodePrefix: String(p.payment_code_prefix || '').trim().toUpperCase(),
        };
      }
    }
  }

  if (targetAmt > 0 && activeProds.length > 0) {
    const priceHit = findFixedPackagePriceMatch(activeProds, targetAmt);
    if (priceHit) {
      return {
        id: priceHit.id,
        code: priceHit.code || shop?.default_item_code || 'SP01',
        name: priceHit.name || shop?.default_item_name || '',
        unit: priceHit.unit || shop?.default_unit || 'Lần',
        unitPrice: toVndInt(priceHit.unit_price),
        vatRate: priceHit.vat_rate !== undefined && priceHit.vat_rate !== null && Number.isFinite(Number(priceHit.vat_rate))
          ? Number(priceHit.vat_rate)
          : (Number.isFinite(Number(shop?.default_vat_rate)) ? Number(shop.default_vat_rate) : 10),
      };
    }
  }

  const defProd = activeProds.find((p) => Number(p.is_default || 0) === 1) || activeProds[0] || null;
  if (defProd) {
    return {
      id: defProd.id,
      code: defProd.code || shop?.default_item_code || 'SP01',
      name: defProd.name || shop?.default_item_name || '',
      unit: defProd.unit || shop?.default_unit || 'Lần',
      unitPrice: toVndInt(defProd.unit_price),
      vatRate: defProd.vat_rate !== undefined && defProd.vat_rate !== null && Number.isFinite(Number(defProd.vat_rate))
        ? Number(defProd.vat_rate)
        : (Number.isFinite(Number(shop?.default_vat_rate)) ? Number(shop.default_vat_rate) : 10),
    };
  }

  if (shop) {
    return {
      id: '',
      code: shop.default_item_code || 'DV1',
      name: shop.default_item_name || '',
      unit: shop.default_unit || 'Lần',
      unitPrice: targetAmt,
      vatRate: Number.isFinite(Number(shop.default_vat_rate)) ? Number(shop.default_vat_rate) : 10,
    };
  }
  return null;
}

export async function resolveBestShopProductForShopTx(dbConn = db, shop, amount = 0, text = '', preferredProductId = '') {
  if (!shop || !shop.id) return null;
  const rows = await dbConn.prepare(
    "SELECT * FROM shop_source_products WHERE shop_id = ? AND status = 'active' ORDER BY is_default DESC, created_at ASC",
  ).all(shop.id).catch(() => []);
  if (preferredProductId) {
    const picked = rows.find((r) => r.id === preferredProductId);
    if (picked) {
      return {
        id: picked.id,
        code: picked.code || shop.default_item_code || 'SP01',
        name: picked.name || shop.default_item_name || '',
        unit: picked.unit || shop.default_unit || 'Lần',
        unitPrice: toVndInt(picked.unit_price),
        vatRate: picked.vat_rate !== undefined && picked.vat_rate !== null && Number.isFinite(Number(picked.vat_rate))
          ? Number(picked.vat_rate)
          : (Number.isFinite(Number(shop.default_vat_rate)) ? Number(shop.default_vat_rate) : 10),
      };
    }
  }
  return pickBestShopProductInList(shop, rows, amount, text);
}

export async function applyShopPaymentCodePatternToExistingBankRows(dbConn = db, shopOrProductRow, maybeShopRow = null) {
  const isProduct = Boolean(shopOrProductRow?.shop_id);
  const targetShop = maybeShopRow || (isProduct
    ? await dbConn.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(shopOrProductRow.shop_id).catch(() => null)
    : shopOrProductRow);
  const patternPrefix = String(shopOrProductRow?.payment_code_prefix || '').trim();
  if (!shopOrProductRow || shopOrProductRow.status !== 'active' || !targetShop || targetShop.status !== 'active' || !patternPrefix) {
    return { matchedBankCount: 0, updatedCashCount: 0, updatedEinvCount: 0 };
  }
  const now = new Date().toISOString();
  const bankRows = await dbConn.prepare(`
    SELECT id, transfer_type, payment_code, reference_code, content, shop_id
    FROM tax_hub_bank_transactions
    WHERE transfer_type = 'in'
      AND (COALESCE(shop_id, '') = '' OR COALESCE(payment_code, '') = '')
  `).all().catch(() => []);
  let matchedBankCount = 0;
  let updatedCashCount = 0;
  let updatedEinvCount = 0;
  for (const b of bankRows) {
    const hit = isProduct
      ? extractShopPaymentCodeMatch({ paymentCode: b.payment_code, content: b.content, referenceCode: b.reference_code }, [targetShop], [shopOrProductRow])
      : extractShopPaymentCodeMatch({ paymentCode: b.payment_code, content: b.content, referenceCode: b.reference_code }, [targetShop]);
    if (!hit) continue;
    const nextShopId = String(b.shop_id || '').trim() || targetShop.id;
    const nextPayCode = String(b.payment_code || '').trim().toUpperCase() || hit.paymentCode;
    if (nextShopId !== String(b.shop_id || '').trim() || nextPayCode !== String(b.payment_code || '').trim().toUpperCase()) {
      await dbConn.prepare('UPDATE tax_hub_bank_transactions SET shop_id = ?, payment_code = ?, updated_at = ? WHERE id = ?')
        .run(nextShopId, nextPayCode, now, b.id);
      matchedBankCount += 1;
    }
    const cashRes = await dbConn.prepare("UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE source_document = ? AND COALESCE(shop_id, '') = ''")
      .run(nextShopId, now, `bank-tx:${b.id}`).catch(() => ({ changes: 0 }));
    updatedCashCount += Number(cashRes?.changes || 0);
    const einvRes = await dbConn.prepare("UPDATE tax_hub_einvoices SET shop_id = ?, updated_at = ? WHERE bank_tx_id = ? AND COALESCE(shop_id, '') = ''")
      .run(nextShopId, now, b.id).catch(() => ({ changes: 0 }));
    updatedEinvCount += Number(einvRes?.changes || 0);
  }
  return { matchedBankCount, updatedCashCount, updatedEinvCount };
}

export const applyProductPaymentCodePatternToExistingBankRows = applyShopPaymentCodePatternToExistingBankRows;

export const VN_LEGAL_PRODUCT_ITEM_TYPES = Object.freeze([
  'goods',
  'service',
  'transaction_fee',
  'platform_fee',
  'bank_fee',
  'shipping_fee',
  'payment_discount',
  'intermediary_clearing',
]);

export const VN_NON_BANK_FEE_ITEM_TYPES = Object.freeze([
  'transaction_fee',
  'platform_fee',
  'bank_fee',
  'shipping_fee',
  'payment_discount',
  'intermediary_clearing',
]);

export function inferProductItemTypeFromName(productName = '') {
  const folded = String(productName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!folded) return '';
  if (/(phi san|hoa hong san|san tmdt|cuoc san)/.test(folded)) return 'platform_fee';
  if (/(phi giao dich|phi cong thanh toan|phi gach the|phi nap)/.test(folded)) return 'transaction_fee';
  if (/(phi ngan hang|phi chuyen khoan|phi duy tri|phi sms)/.test(folded)) return 'bank_fee';
  if (/(phi van chuyen|phi giao hang|cuoc van chuyen|giao nhan)/.test(folded)) return 'shipping_fee';
  if (/(chiet khau|giam gia thanh toan|hoan tien khuyen mai)/.test(folded)) return 'payment_discount';
  if (/(thu ho|doi soat trung gian|ky quy)/.test(folded)) return 'intermediary_clearing';
  if (/(dich vu|cho thue|tu van|bao tri|thiet ke)/.test(folded)) return 'service';
  return '';
}

export function parseProductItemType(rawDescription = '', fallbackProductName = '') {
  const s = String(rawDescription || '');
  const m = /^\[VN_ITEM_TYPE:([a-z_]+)\]\s*/i.exec(s);
  if (m && VN_LEGAL_PRODUCT_ITEM_TYPES.includes(m[1].toLowerCase())) {
    return { itemType: m[1].toLowerCase(), description: s.slice(m[0].length).trim() };
  }
  const inferred = inferProductItemTypeFromName(fallbackProductName);
  return { itemType: inferred || 'goods', description: s.trim() };
}

export function encodeProductDescriptionWithItemType(description = '', itemType = '') {
  const cleanType = String(itemType || '').trim().toLowerCase();
  const cleanDesc = parseProductItemType(description).description;
  if (!cleanType || cleanType === 'goods') return cleanDesc;
  if (!VN_LEGAL_PRODUCT_ITEM_TYPES.includes(cleanType)) {
    throw createLinkError(422, 'Phân loại hàng hóa, dịch vụ hoặc phí không hợp lệ theo quy định kế toán Việt Nam.');
  }
  return cleanDesc ? `[VN_ITEM_TYPE:${cleanType}] ${cleanDesc}` : `[VN_ITEM_TYPE:${cleanType}]`;
}

export function normalizeShopProductRow(row) {
  if (!row) return null;
  const suffixFrom = Math.max(1, Math.min(20, Math.floor(Number(row.payment_code_suffix_from ?? 3) || 3)));
  const suffixTo = Math.max(suffixFrom, Math.min(20, Math.floor(Number(row.payment_code_suffix_to ?? 10) || 10)));
  const suffixType = PAYMENT_CODE_SUFFIX_TYPES.includes(row.payment_code_suffix_type) ? row.payment_code_suffix_type : 'digits';
  const prefix = String(row.payment_code_prefix || '').trim().toUpperCase();
  const parsedDesc = parseProductItemType(row.description || '', row.name || '');
  return {
    id: row.id,
    shopId: row.shop_id,
    code: row.code,
    name: row.name,
    itemType: parsedDesc.itemType,
    unit: row.unit || 'Lần',
    unitPrice: toVndInt(row.unit_price),
    vatRate: row.vat_rate !== undefined && row.vat_rate !== null && Number.isFinite(Number(row.vat_rate))
      ? Number(row.vat_rate)
      : 10,
    imageUrl: row.image_url || '',
    description: parsedDesc.description,
    apiSku: row.api_sku || '',
    paymentCodePrefix: prefix,
    paymentCodeSuffixFrom: suffixFrom,
    paymentCodeSuffixTo: suffixTo,
    paymentCodeSuffixType: suffixType,
    paymentCodeExample: formatPaymentCodeExample(prefix, suffixTo, suffixType),
    isDefault: Boolean(Number(row.is_default || 0)),
    status: row.status || 'active',
    createdBy: row.created_by || '',
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || '',
  };
}

export function normalizeShopRow(row, extra = {}) {
  if (!row) return null;
  const allowedUserIds = safeJsonParse(row.allowed_user_ids_json, []);
  const defaultBuyerName = String(row.default_buyer_name || '').trim() || DEFAULT_CONSUMER_BUYER_NAME;
  const buyerIntermediary = detectPaymentIntermediaryBuyer(defaultBuyerName);
  const buyerIsCustom = isCustomNonDefaultBuyerName(defaultBuyerName);
  return {
    id: row.id,
    companyId: row.company_id || '',
    orgUnitId: row.org_unit_id || '',
    orgUnitName: row.org_unit_name || '',
    code: row.code,
    name: row.name,
    channelType: row.channel_type || 'web',
    platform: row.platform || '',
    defaultCashAccount: row.default_cash_account || '',
    defaultBankAccountId: row.default_bank_account_id || '',
    defaultRevenueAccount: row.default_revenue_account || '511',
    defaultReceivableAccount: row.default_receivable_account || '131',
    paymentCodePrefix: String(row.payment_code_prefix || '').trim().toUpperCase(),
    paymentCodeSuffixFrom: Number.isFinite(Number(row.payment_code_suffix_from)) ? Number(row.payment_code_suffix_from) : 3,
    paymentCodeSuffixTo: Number.isFinite(Number(row.payment_code_suffix_to)) ? Number(row.payment_code_suffix_to) : 10,
    paymentCodeSuffixType: PAYMENT_CODE_SUFFIX_TYPES.includes(row.payment_code_suffix_type) ? row.payment_code_suffix_type : 'digits',
    paymentCodeExample: formatPaymentCodeExample(
      String(row.payment_code_prefix || '').trim().toUpperCase(),
      Number.isFinite(Number(row.payment_code_suffix_to)) ? Number(row.payment_code_suffix_to) : 10,
      PAYMENT_CODE_SUFFIX_TYPES.includes(row.payment_code_suffix_type) ? row.payment_code_suffix_type : 'digits',
    ),
    defaultItemName: row.default_item_name || '',
    defaultItemCode: row.default_item_code || '',
    defaultUnit: row.default_unit || 'Lần',
    defaultVatRate: row.default_vat_rate !== undefined && row.default_vat_rate !== null && Number.isFinite(Number(row.default_vat_rate))
      ? Number(row.default_vat_rate)
      : 10,
    defaultBuyerName,
    defaultBuyerTaxCode: row.default_buyer_tax_code || '',
    defaultBuyerAddress: row.default_buyer_address || '',
    defaultBuyerEmail: row.default_buyer_email || '',
    buyerNameTemplate: row.buyer_name_template || '',
    itemNameTemplate: row.item_name_template || '',
    buyerIsCustom,
    buyerIsIntermediary: buyerIntermediary.isIntermediary,
    buyerIntermediaryProvider: buyerIntermediary.matchedProvider,
    productCount: Number(extra.productCount ?? row.product_count ?? 0),
    taxMode: row.tax_mode || 'enterprise_vat',
    allowedUserIds: Array.isArray(allowedUserIds) ? allowedUserIds : [],
    status: row.status || 'active',
    effectiveFrom: row.effective_from || '',
    effectiveTo: row.effective_to || '',
    notes: row.notes || '',
    createdBy: row.created_by || '',
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || '',
  };
}

export async function getUserAllowedShopSet(dbConn = db, actor, { activeOnly = false } = {}) {
  if (!actor) return new Set(['__none__']);
  if (actor.role === 'ADMIN' && !actor.delegatedRoleCode) return null;
  const rows = await dbConn.prepare('SELECT id, allowed_user_ids_json, status FROM shop_sources').all();
  if (!activeOnly && rows.length === 0) return null;
  const allowed = new Set();
  for (const r of rows) {
    if (activeOnly && r.status !== 'active') continue;
    const list = safeJsonParse(r.allowed_user_ids_json, null);
    if (Array.isArray(list) && (!list.length || list.includes(actor.id))) allowed.add(r.id);
  }
  return allowed;
}

export async function validateAndNormalizeShopFields(dbConn = db, {
  shopId = '',
  allocations = [],
  totalAmount = 0,
  companyId = '',
  transactionDate = '',
  allowedShopIds = null,
} = {}) {
  const cleanShopId = String(shopId || '').trim();
  const txDate = String(transactionDate || '').slice(0, 10);
  const rawList = Array.isArray(allocations) ? allocations : [];
  const allShops = await dbConn.prepare('SELECT id, code, name, company_id, status, effective_from, effective_to FROM shop_sources').all();
  const byId = new Map(allShops.map((s) => [s.id, s]));

  const assertShopEligible = (sid, sObj) => {
    if (!sObj) return;
    if (sObj.status && sObj.status !== 'active') {
      throw createLinkError(422, `Shop "${sObj.name}" đã ngừng hoạt động hoặc hết hiệu lực, không thể chọn cho giao dịch mới.`, 'SHOP_INACTIVE');
    }
    if (txDate) {
      const effFrom = String(sObj.effective_from || '').slice(0, 10);
      const effTo = String(sObj.effective_to || '').slice(0, 10);
      if (effFrom && txDate < effFrom) {
        throw createLinkError(422, `Ngày chứng từ (${txDate}) trước ngày bắt đầu hiệu lực (${effFrom}) của shop "${sObj.name}".`, 'SHOP_OUT_OF_EFFECTIVE_RANGE');
      }
      if (effTo && txDate > effTo) {
        throw createLinkError(422, `Ngày chứng từ (${txDate}) vượt quá ngày hết hiệu lực (${effTo}) của shop "${sObj.name}".`, 'SHOP_OUT_OF_EFFECTIVE_RANGE');
      }
    }
    if (allowedShopIds instanceof Set && !allowedShopIds.has(sid)) {
      throw createLinkError(403, `Bạn không có quyền hạch toán hoặc phân bổ cho shop "${sObj.name}".`, 'SHOP_FORBIDDEN');
    }
    if (companyId && sObj.company_id && sObj.company_id !== companyId) {
      throw createLinkError(409, `Shop "${sObj.name}" không thuộc pháp nhân của chứng từ.`, 'SHOP_COMPANY_MISMATCH');
    }
  };

  if (cleanShopId && allShops.length > 0 && !byId.has(cleanShopId)) {
    throw createLinkError(422, `Cửa hàng hoặc nguồn thu (${cleanShopId}) không tồn tại.`, 'INVALID_SHOP_ID');
  }
  if (cleanShopId) {
    assertShopEligible(cleanShopId, byId.get(cleanShopId));
  }

  if (rawList.length === 0) {
    const shopObj = cleanShopId ? byId.get(cleanShopId) : null;
    return {
      shopId: cleanShopId,
      shopName: shopObj?.name || '',
      allocations: [],
    };
  }

  const normalized = [];
  const seen = new Set();
  let sum = 0;
  for (let i = 0; i < rawList.length; i += 1) {
    const line = rawList[i] || {};
    const sid = String(line.shopId || '').trim();
    if (!sid) throw createLinkError(422, `Dòng phân bổ shop thứ ${i + 1} thiếu mã shop.`, 'MISSING_ALLOCATION_SHOP');
    if (allShops.length > 0 && !byId.has(sid)) {
      throw createLinkError(422, `Shop "${sid}" ở dòng thứ ${i + 1} không tồn tại.`, 'INVALID_ALLOCATION_SHOP');
    }
    if (seen.has(sid)) {
      throw createLinkError(422, `Shop "${sid}" bị trùng trong bảng phân bổ.`, 'DUPLICATE_ALLOCATION_SHOP');
    }
    seen.add(sid);
    const amt = toVndInt(line.amount);
    if (amt <= 0) {
      throw createLinkError(422, `Số tiền phân bổ cho shop "${sid}" phải là số nguyên dương.`, 'INVALID_ALLOCATION_AMOUNT');
    }
    const sObj = byId.get(sid);
    assertShopEligible(sid, sObj);
    sum += amt;
    normalized.push({
      shopId: sid,
      shopName: String(line.shopName || sObj?.name || sid).trim(),
      shopCode: sObj?.code || '',
      amount: amt,
      note: String(line.note || '').trim().slice(0, 300),
    });
  }

  const expectedTotal = toVndInt(totalAmount);
  if (expectedTotal > 0 && sum !== expectedTotal) {
    throw createLinkError(422, `Tổng phân bổ các shop (${sum.toLocaleString('vi-VN')} đ) không khớp giá trị phiếu (${expectedTotal.toLocaleString('vi-VN')} đ).`, 'ALLOCATION_SUM_MISMATCH');
  }

  return {
    shopId: normalized.length === 1 ? normalized[0].shopId : (cleanShopId || normalized[0]?.shopId || ''),
    shopName: normalized.length === 1 ? normalized[0].shopName : (normalized.length > 1 ? `Phân bổ ${normalized.length} shop` : ''),
    allocations: normalized,
  };
}

export function evaluatePlatformNettingVariance({
  grossOrderVnd = 0,
  platformFeeVnd = 0,
  refundVnd = 0,
  actualReceivedVnd = 0,
  hasStatementEvidence = false,
  toleranceVnd = 1000,
} = {}) {
  const gross = toVndInt(grossOrderVnd);
  const fee = toVndInt(platformFeeVnd);
  const refund = toVndInt(refundVnd);
  const received = toVndInt(actualReceivedVnd);
  const expectedNetVnd = gross - fee - refund;
  const varianceVnd = expectedNetVnd - received;
  const absVar = Math.abs(varianceVnd);
  const safeTolerance = Math.max(0, toVndInt(toleranceVnd));
  if (!hasStatementEvidence && fee === 0 && varianceVnd !== 0) {
    return {
      status: 'missing_statement_evidence',
      expectedNetVnd,
      actualReceivedVnd: received,
      varianceVnd,
      withinTolerance: false,
      toleranceVnd: safeTolerance,
      message: `Thiếu bảng kê đối soát sàn; không tự suy đoán khoản chênh lệch ${varianceVnd.toLocaleString('vi-VN')} đ là phí sàn.`,
    };
  }
  return {
    status: varianceVnd === 0 ? 'reconciled' : (absVar <= safeTolerance ? 'variance_within_tolerance' : 'variance_exceeds_tolerance'),
    expectedNetVnd,
    actualReceivedVnd: received,
    varianceVnd,
    withinTolerance: absVar <= safeTolerance,
    toleranceVnd: safeTolerance,
    message: varianceVnd === 0
      ? 'Khớp đối soát 100%.'
      : `Lệch thực tế ${varianceVnd.toLocaleString('vi-VN')} đ so với kỳ vọng ${expectedNetVnd.toLocaleString('vi-VN')} đ (ngưỡng cấu hình ${safeTolerance.toLocaleString('vi-VN')} đ; không tự xóa chênh lệch).`,
  };
}

async function resolveOrgUnitNameById(dbConn, orgUnitId, fallbackName = '') {
  const cleanName = String(fallbackName || '').trim();
  if (cleanName) return cleanName;
  const cleanId = String(orgUnitId || '').trim();
  if (!cleanId) return '';
  const row = await dbConn.prepare(
    "SELECT payload_json FROM collection_records WHERE scope = 'business_org_units' AND (record_key = ? OR id = ?) LIMIT 1",
  ).get(cleanId, cleanId).catch(() => null);
  const parsed = safeJsonParse(row?.payload_json, {});
  return String(parsed?.name || '').trim();
}

export async function computeShopReport(dbConn = db, {
  companyId = '',
  shopId = '',
  dateFrom = '',
  dateTo = '',
  allowedShopIds = null,
} = {}) {
  const [shops, cashRows, einvRows, bankRows, orgUnitRows] = await Promise.all([
    dbConn.prepare('SELECT * FROM shop_sources ORDER BY name ASC').all(),
    dbConn.prepare("SELECT id, transaction_type, category, amount, transaction_date, status, company_id, shop_id, allocations_json FROM finance_cash_transactions WHERE status = 'Đã hoàn thành'").all(),
    dbConn.prepare("SELECT id, status, adjustment_type, parent_einvoice_id, subtotal_amount, vat_amount, total_amount, issued_date, company_id, shop_id FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted', 'replaced')").all(),
    dbConn.prepare('SELECT id, transfer_type, amount, transaction_date, company_id, shop_id FROM tax_hub_bank_transactions').all(),
    dbConn.prepare("SELECT id, record_key, payload_json FROM collection_records WHERE scope = 'business_org_units'").all().catch(() => []),
  ]);
  const orgUnitNameMap = new Map();
  for (const ou of orgUnitRows) {
    const p = safeJsonParse(ou.payload_json, {});
    const nm = String(p?.name || '').trim();
    if (!nm) continue;
    if (ou.record_key) orgUnitNameMap.set(String(ou.record_key), nm);
    if (ou.id) orgUnitNameMap.set(String(ou.id), nm);
  }
  const replacedParentIds = replacedInvoiceIds(einvRows);
  const activeEinvRows = einvRows.filter((r) => (r.status === 'issued' || r.status === 'adjusted') && !replacedParentIds.has(String(r.id || '')));

  const bucketMap = new Map();
  const ensureBucket = (id, meta = {}) => {
    const key = id || '__unassigned__';
    if (!bucketMap.has(key)) {
      bucketMap.set(key, {
        shopId: key,
        code: meta.code || (key === '__unassigned__' ? 'CHUA_GAN' : key),
        name: meta.name || (key === '__unassigned__' ? 'Chưa gắn nguồn thu' : key),
        orgUnitId: meta.orgUnitId || '',
        orgUnitName: meta.orgUnitName || '',
        channelType: meta.channelType || 'other',
        cashInVnd: 0,
        cashOutVnd: 0,
        internalTransferVnd: 0,
        netCashVnd: 0,
        voucherCount: 0,
        einvoiceRevenueNetVnd: 0,
        einvoiceVatVnd: 0,
        einvoiceRevenueVnd: 0,
        einvoiceCount: 0,
        bankInVnd: 0,
        bankOutVnd: 0,
        cogsStatus: 'missing_cogs_data',
      });
    }
    return bucketMap.get(key);
  };

  for (const s of shops) {
    if (companyId && s.company_id && s.company_id !== companyId) continue;
    if (shopId && s.id !== shopId) continue;
    if (allowedShopIds instanceof Set && !allowedShopIds.has(s.id)) continue;
    const resolvedOrgName = String(s.org_unit_name || '').trim() || orgUnitNameMap.get(String(s.org_unit_id || '')) || '';
    ensureBucket(s.id, { code: s.code, name: s.name, channelType: s.channel_type, orgUnitId: s.org_unit_id || '', orgUnitName: resolvedOrgName });
  }

  for (const c of cashRows) {
    if (companyId && c.company_id && c.company_id !== companyId) continue;
    const d = String(c.transaction_date || '').slice(0, 10);
    if (dateFrom && d && d < dateFrom) continue;
    if (dateTo && d && d > dateTo) continue;

    const isInternalTransfer = /chuyển\s*(tiền|quỹ)?\s*nội\s*bộ/i.test(String(c.category || '')) || String(c.transaction_type || '').includes('Chuyển');
    const allocs = safeJsonParse(c.allocations_json, []);
    const entries = Array.isArray(allocs) && allocs.length > 0
      ? allocs.map((al) => ({ sid: al.shopId || '__unassigned__', amt: toVndInt(al.amount) }))
      : [{ sid: c.shop_id || '__unassigned__', amt: toVndInt(c.amount) }];

    for (const ent of entries) {
      if (shopId && ent.sid !== shopId) continue;
      if (allowedShopIds instanceof Set && ent.sid !== '__unassigned__' && !allowedShopIds.has(ent.sid)) continue;
      if (allowedShopIds instanceof Set && ent.sid === '__unassigned__') continue;
      const b = ensureBucket(ent.sid);
      if (isInternalTransfer) {
        b.internalTransferVnd += ent.amt;
      } else {
        if (c.transaction_type === 'Thu') b.cashInVnd += ent.amt;
        else if (c.transaction_type === 'Chi') b.cashOutVnd += ent.amt;
        b.netCashVnd = b.cashInVnd - b.cashOutVnd;
      }
      b.voucherCount += 1;
    }
  }

  for (const inv of activeEinvRows) {
    if (companyId && inv.company_id && inv.company_id !== companyId) continue;
    const d = String(inv.issued_date || '').slice(0, 10);
    if (dateFrom && d && d < dateFrom) continue;
    if (dateTo && d && d > dateTo) continue;
    const sid = inv.shop_id || '__unassigned__';
    if (shopId && sid !== shopId) continue;
    if (allowedShopIds instanceof Set && !allowedShopIds.has(sid)) continue;
    const b = ensureBucket(sid);
    b.einvoiceRevenueNetVnd += toVndInt(inv.subtotal_amount || inv.total_amount);
    b.einvoiceVatVnd += toVndInt(inv.vat_amount);
    b.einvoiceRevenueVnd += toVndInt(inv.total_amount);
    b.einvoiceCount += 1;
  }

  for (const bk of bankRows) {
    if (companyId && bk.company_id && bk.company_id !== companyId) continue;
    const d = String(bk.transaction_date || '').slice(0, 10);
    if (dateFrom && d && d < dateFrom) continue;
    if (dateTo && d && d > dateTo) continue;
    const sid = bk.shop_id || '__unassigned__';
    if (shopId && sid !== shopId) continue;
    if (allowedShopIds instanceof Set && !allowedShopIds.has(sid)) continue;
    const b = ensureBucket(sid);
    if (bk.transfer_type === 'in') b.bankInVnd += toVndInt(bk.amount);
    else if (bk.transfer_type === 'out') b.bankOutVnd += toVndInt(bk.amount);
  }

  return Array.from(bucketMap.values());
}

export async function handleShopSourcesRequest({
  request,
  response,
  resource,
  url,
  sendJson,
  requireUser,
  requireAdmin,
  readJson,
  recordAuditEvent,
}) {
  if (!resource.startsWith('/shop-sources')) return false;
  const method = request.method;

  try {
    if (method === 'GET' && resource === '/shop-sources') {
      const actor = await requireUser(request);
      const allowedSet = await getUserAllowedShopSet(db, actor);
      const statusParam = String(url.searchParams.get('status') || 'all').trim();
      const companyId = String(url.searchParams.get('companyId') || '').trim();
      const [rows, prodCounts, orgUnitRows] = await Promise.all([
        db.prepare('SELECT * FROM shop_sources ORDER BY name ASC, created_at ASC').all(),
        db.prepare('SELECT shop_id, COUNT(*) AS cnt FROM shop_source_products GROUP BY shop_id').all().catch(() => []),
        db.prepare("SELECT id, record_key, payload_json FROM collection_records WHERE scope = 'business_org_units'").all().catch(() => []),
      ]);
      const orgNameById = new Map();
      for (const ou of orgUnitRows) {
        const p = safeJsonParse(ou.payload_json, {});
        const nm = String(p?.name || '').trim();
        if (!nm) continue;
        if (ou.record_key) orgNameById.set(String(ou.record_key), nm);
        if (ou.id) orgNameById.set(String(ou.id), nm);
      }
      const countByShop = new Map(prodCounts.map((r) => [String(r.shop_id), Number(r.cnt || 0)]));
      const items = rows.map((r) => {
        const enriched = !String(r.org_unit_name || '').trim() && r.org_unit_id
          ? { ...r, org_unit_name: orgNameById.get(String(r.org_unit_id)) || '' }
          : r;
        return normalizeShopRow(enriched, { productCount: countByShop.get(String(r.id)) || 0 });
      }).filter((s) => {
        if (allowedSet instanceof Set && !allowedSet.has(s.id)) return false;
        if (companyId && s.companyId && s.companyId !== companyId) return false;
        if (statusParam !== 'all' && s.status !== statusParam) return false;
        return true;
      });
      sendJson(response, 200, { shops: items });
      return true;
    }

    const productsListMatch = /^\/shop-sources\/([^/]+)\/products$/.exec(resource);
    if (method === 'GET' && productsListMatch) {
      const actor = await requireUser(request);
      const shopId = decodeURIComponent(productsListMatch[1]);
      const allowedSet = await getUserAllowedShopSet(db, actor);
      if (allowedSet instanceof Set && !allowedSet.has(shopId)) {
        sendJson(response, 403, { message: 'Bạn không có quyền xem sản phẩm của nguồn thu này.' });
        return true;
      }
      const shop = await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(shopId);
      if (!shop) throw createLinkError(404, 'Không tìm thấy nguồn thu.');
      const rows = await db.prepare('SELECT * FROM shop_source_products WHERE shop_id = ? ORDER BY is_default DESC, name ASC, created_at ASC').all(shopId).catch(() => []);
      sendJson(response, 200, {
        shop: normalizeShopRow(shop, { productCount: rows.length }),
        products: rows.map(normalizeShopProductRow),
      });
      return true;
    }

    if (method === 'GET' && resource === '/shop-sources/products') {
      const actor = await requireUser(request);
      const allowedSet = await getUserAllowedShopSet(db, actor);
      const filterShopId = String(url.searchParams.get('shopId') || '').trim();
      const rows = filterShopId
        ? await db.prepare('SELECT * FROM shop_source_products WHERE shop_id = ? ORDER BY is_default DESC, name ASC').all(filterShopId).catch(() => [])
        : await db.prepare('SELECT * FROM shop_source_products ORDER BY is_default DESC, name ASC').all().catch(() => []);
      const filtered = rows
        .filter((r) => !(allowedSet instanceof Set) || allowedSet.has(r.shop_id))
        .map(normalizeShopProductRow);
      sendJson(response, 200, { products: filtered });
      return true;
    }

    if (method === 'GET' && resource === '/shop-sources/report') {
      const actor = await requireUser(request);
      if (actor.role !== 'ADMIN' && !actor.delegatedRoleCode) {
        sendJson(response, 403, { message: 'Ban khong co quyen xem bao cao doanh thu theo shop.' });
        return true;
      }
      const allowedSet = await getUserAllowedShopSet(db, actor);
      const reqShopId = String(url.searchParams.get('shopId') || '').trim();
      if (reqShopId && allowedSet instanceof Set && !allowedSet.has(reqShopId)) {
        sendJson(response, 403, { message: 'Ban khong co quyen truy cap du lieu shop nay.' });
        return true;
      }
      const rows = await computeShopReport(db, {
        companyId: String(url.searchParams.get('companyId') || '').trim(),
        shopId: reqShopId,
        dateFrom: String(url.searchParams.get('dateFrom') || '').trim(),
        dateTo: String(url.searchParams.get('dateTo') || '').trim(),
        allowedShopIds: allowedSet,
      });
      sendJson(response, 200, { report: rows });
      return true;
    }

    const actor = await requireAdmin(request);

    if (method === 'POST' && resource === '/shop-sources') {
      const body = await readJson(request);
      const code = String(body?.code || '').trim().toUpperCase();
      const name = String(body?.name || '').trim();
      const channelType = SHOP_CHANNEL_TYPES.includes(body?.channelType) ? body.channelType : 'web';
      if (!code || code.length > 40) throw createLinkError(422, 'Ma shop bat buoc va toi da 40 ky tu.', 'INVALID_SHOP_CODE');
      if (!name || name.length > 160) throw createLinkError(422, 'Ten shop bat buoc va toi da 160 ky tu.', 'INVALID_SHOP_NAME');

      const dup = await db.prepare('SELECT id FROM shop_sources WHERE LOWER(code) = LOWER(?) LIMIT 1').get(code);
      if (dup) throw createLinkError(409, `Ma shop "${code}" da ton tai trong he thong.`, 'DUPLICATE_SHOP_CODE');

      const id = randomUUID();
      const now = new Date().toISOString();
      const allowedUsers = Array.isArray(body?.allowedUserIds) ? body.allowedUserIds.map(String) : [];

      const defaultBuyerName = String(body?.defaultBuyerName || '').trim() || DEFAULT_CONSUMER_BUYER_NAME;
      const buyerIntermediary = detectPaymentIntermediaryBuyer(defaultBuyerName);
      if (buyerIntermediary.isIntermediary) {
        throw createLinkError(
          422,
          `Không được đặt tên người mua mặc định là đơn vị trung gian thanh toán (${buyerIntermediary.matchedProvider}). Hãy dùng "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc biến mẫu {{buyer_name}} cho API web ngoài.`,
          'INTERMEDIARY_BUYER_FORBIDDEN',
        );
      }

      const defaultItemName = String(body?.defaultItemName || '').trim();
      const defaultItemCode = String(body?.defaultItemCode || '').trim();
      const defaultUnit = String(body?.defaultUnit || 'Lần').trim() || 'Lần';
      const defaultVatRate = body?.defaultVatRate !== undefined && body?.defaultVatRate !== null && Number.isFinite(Number(body.defaultVatRate))
        ? Number(body.defaultVatRate)
        : 10;

      const resolvedOrgUnitId = String(body?.orgUnitId || '').trim();
      const resolvedOrgUnitName = await resolveOrgUnitNameById(db, resolvedOrgUnitId, body?.orgUnitName);

      await db.prepare(`
        INSERT INTO shop_sources (
          id, company_id, org_unit_id, org_unit_name, code, name, channel_type, platform, default_cash_account,
          default_bank_account_id, default_revenue_account, default_receivable_account,
          payment_code_prefix, payment_code_suffix_from, payment_code_suffix_to, payment_code_suffix_type,
          default_item_name, default_item_code, default_unit, default_vat_rate,
          default_buyer_name, default_buyer_tax_code, default_buyer_address, default_buyer_email,
          buyer_name_template, item_name_template,
          tax_mode, allowed_user_ids_json, status, effective_from, effective_to, notes, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        String(body?.companyId || '').trim(),
        resolvedOrgUnitId,
        resolvedOrgUnitName,
        code,
        name,
        channelType,
        String(body?.platform || '').trim(),
        String(body?.defaultCashAccount || '').trim(),
        String(body?.defaultBankAccountId || '').trim(),
        String(body?.defaultRevenueAccount || '511').trim(),
        String(body?.defaultReceivableAccount || '131').trim(),
        '',
        3,
        10,
        'digits',
        defaultItemName,
        defaultItemCode,
        defaultUnit,
        defaultVatRate,
        defaultBuyerName,
        String(body?.defaultBuyerTaxCode || '').trim(),
        String(body?.defaultBuyerAddress || '').trim(),
        String(body?.defaultBuyerEmail || '').trim(),
        String(body?.buyerNameTemplate || '').trim(),
        String(body?.itemNameTemplate || '').trim(),
        String(body?.taxMode || 'enterprise_vat').trim(),
        JSON.stringify(allowedUsers),
        body?.status === 'inactive' ? 'inactive' : 'active',
        String(body?.effectiveFrom || '').slice(0, 10),
        String(body?.effectiveTo || '').slice(0, 10),
        String(body?.notes || '').trim(),
        actor.id,
        now,
        now,
      );

      if (defaultItemName) {
        await db.prepare(`
          INSERT INTO shop_source_products (
            id, shop_id, code, name, unit, unit_price, vat_rate, image_url, description, api_sku, is_default, status, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 0, ?, '', '', ?, 1, 'active', ?, ?, ?)
        `).run(
          randomUUID(),
          id,
          defaultItemCode || 'SP01',
          defaultItemName,
          defaultUnit,
          defaultVatRate,
          defaultItemCode || 'SP01',
          actor.id,
          now,
          now,
        ).catch(() => {});
      }

      const saved = await db.prepare('SELECT * FROM shop_sources WHERE id = ?').get(id);
      const syncStats = { matchedBankCount: 0, updatedCashCount: 0, updatedEinvCount: 0 };
      await recordAuditEvent?.(actor.id, 'shop_source.create', 'shop_sources', id, { code, name, channelType });
      await emitDomainEvent(db, {
        eventType: 'shop_source.created',
        entityType: 'shop_source',
        entityId: id,
        companyId: String(body?.companyId || '').trim(),
        shopId: id,
        affectedModules: ['shops', 'alerts', 'cash', 'einvoices', 'bank', 'overviews'],
        payload: { code, name, syncStats },
        actorId: actor.id,
      }).catch(() => {});

      sendJson(response, 201, { shop: normalizeShopRow(saved, { productCount: defaultItemName ? 1 : 0 }), syncStats });
      return true;
    }

    if (method === 'POST' && productsListMatch) {
      const shopId = decodeURIComponent(productsListMatch[1]);
      const shop = await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(shopId);
      if (!shop) throw createLinkError(404, 'Không tìm thấy nguồn thu.');
      const body = await readJson(request);
      const prodName = String(body?.name || '').trim();
      const prodCode = String(body?.code || '').trim().toUpperCase() || `SP-${randomUUID().slice(0, 6).toUpperCase()}`;
      if (!prodName || prodName.length > 240) throw createLinkError(422, 'Tên sản phẩm bắt buộc và tối đa 240 ký tự.');
      if (prodCode.length > 60) throw createLinkError(422, 'Mã sản phẩm tối đa 60 ký tự.');
      const dup = await db.prepare('SELECT id FROM shop_source_products WHERE shop_id = ? AND LOWER(code) = LOWER(?) LIMIT 1').get(shopId, prodCode);
      if (dup) throw createLinkError(409, `Mã sản phẩm "${prodCode}" đã tồn tại trong nguồn thu này.`);

      const imageUrl = String(body?.imageUrl || '').trim();
      if (imageUrl.length > 12_000_000) throw createLinkError(413, 'Ảnh sản phẩm vượt quá dung lượng cho phép.');

      const existingCountRow = await db.prepare('SELECT COUNT(*) AS cnt FROM shop_source_products WHERE shop_id = ?').get(shopId);
      const isDefault = body?.isDefault === true || Number(existingCountRow?.cnt || 0) === 0 ? 1 : 0;
      const unit = String(body?.unit || 'Lần').trim() || 'Lần';
      const unitPrice = Math.max(0, toVndInt(body?.unitPrice));
      const vatRate = body?.vatRate !== undefined && body?.vatRate !== null && Number.isFinite(Number(body.vatRate))
        ? Number(body.vatRate)
        : 10;
      const prodStatus = body?.status === 'inactive' ? 'inactive' : 'active';
      const payPattern = normalizePaymentCodePatternInput(body, null);
      if (payPattern.paymentCodePrefix && prodStatus === 'active') {
        const prefixDup = await db.prepare(
          "SELECT p.id, p.code, p.name, s.code AS shop_code FROM shop_source_products p LEFT JOIN shop_sources s ON s.id = p.shop_id WHERE LOWER(COALESCE(p.payment_code_prefix, '')) = LOWER(?) AND p.status = 'active' LIMIT 1",
        ).get(payPattern.paymentCodePrefix);
        if (prefixDup) {
          throw createLinkError(
            409,
            `Tiền tố mã thanh toán "${payPattern.paymentCodePrefix}" đã được gắn cho sản phẩm "${prefixDup.code} - ${prefixDup.name}"${prefixDup.shop_code ? ` (${prefixDup.shop_code})` : ''}.`,
            'DUPLICATE_PAYMENT_CODE_PREFIX',
          );
        }
      }
      const encodedDesc = encodeProductDescriptionWithItemType(
        String(body?.description || '').trim(),
        String(body?.itemType || '').trim(),
      );
      const now = new Date().toISOString();
      const prodId = randomUUID();

      await db.transaction(async () => {
        if (isDefault) {
          await db.prepare('UPDATE shop_source_products SET is_default = 0, updated_at = ? WHERE shop_id = ?').run(now, shopId);
        }
        await db.prepare(`
          INSERT INTO shop_source_products (
            id, shop_id, code, name, unit, unit_price, vat_rate, image_url, description, api_sku,
            payment_code_prefix, payment_code_suffix_from, payment_code_suffix_to, payment_code_suffix_type,
            is_default, status, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          prodId,
          shopId,
          prodCode,
          prodName,
          unit,
          unitPrice,
          vatRate,
          imageUrl,
          encodedDesc,
          String(body?.apiSku || '').trim(),
          payPattern.paymentCodePrefix,
          payPattern.paymentCodeSuffixFrom,
          payPattern.paymentCodeSuffixTo,
          payPattern.paymentCodeSuffixType,
          isDefault,
          prodStatus,
          actor.id,
          now,
          now,
        );
        if (isDefault) {
          await db.prepare('UPDATE shop_sources SET default_item_name = ?, default_item_code = ?, default_unit = ?, default_vat_rate = ?, updated_at = ? WHERE id = ?')
            .run(prodName, prodCode, unit, vatRate, now, shopId);
        }
      });

      const saved = await db.prepare('SELECT * FROM shop_source_products WHERE id = ?').get(prodId);
      const syncStats = await applyProductPaymentCodePatternToExistingBankRows(db, saved, shop).catch(() => ({ matchedBankCount: 0, updatedCashCount: 0, updatedEinvCount: 0 }));
      await recordAuditEvent?.(actor.id, 'shop_source_product.create', 'shop_source_products', prodId, { shopId, code: prodCode, name: prodName, paymentCodePrefix: payPattern.paymentCodePrefix });
      await emitDomainEvent(db, {
        eventType: 'shop_source_product.created',
        entityType: 'shop_source_product',
        entityId: prodId,
        shopId,
        affectedModules: ['shops', 'alerts', 'cash', 'einvoices', 'bank', 'sales', 'overviews'],
        payload: { shopId, code: prodCode, name: prodName, syncStats },
        actorId: actor.id,
      }).catch(() => {});

      sendJson(response, 201, { product: normalizeShopProductRow(saved), syncStats });
      return true;
    }

    const productItemMatch = /^\/shop-sources\/([^/]+)\/products\/([^/]+)$/.exec(resource);
    if (productItemMatch && (method === 'PUT' || method === 'PATCH')) {
      const shopId = decodeURIComponent(productItemMatch[1]);
      const prodId = decodeURIComponent(productItemMatch[2]);
      const current = await db.prepare('SELECT * FROM shop_source_products WHERE id = ? AND shop_id = ? LIMIT 1').get(prodId, shopId);
      if (!current) throw createLinkError(404, 'Không tìm thấy sản phẩm trong nguồn thu.');
      const body = await readJson(request);
      const nextCode = body?.code !== undefined ? String(body.code).trim().toUpperCase() : current.code;
      const nextName = body?.name !== undefined ? String(body.name).trim() : current.name;
      if (!nextCode || !nextName) throw createLinkError(422, 'Mã và tên sản phẩm không được để trống.');
      const dup = await db.prepare('SELECT id FROM shop_source_products WHERE shop_id = ? AND LOWER(code) = LOWER(?) AND id <> ? LIMIT 1').get(shopId, nextCode, prodId);
      if (dup) throw createLinkError(409, `Mã sản phẩm "${nextCode}" đã thuộc sản phẩm khác trong nguồn thu này.`);

      const imageUrl = body?.imageUrl !== undefined ? String(body.imageUrl || '').trim() : (current.image_url || '');
      if (imageUrl.length > 12_000_000) throw createLinkError(413, 'Ảnh sản phẩm vượt quá dung lượng cho phép.');

      const unit = body?.unit !== undefined ? (String(body.unit).trim() || 'Lần') : (current.unit || 'Lần');
      const unitPrice = body?.unitPrice !== undefined ? Math.max(0, toVndInt(body.unitPrice)) : toVndInt(current.unit_price);
      const vatRate = body?.vatRate !== undefined && body?.vatRate !== null && Number.isFinite(Number(body.vatRate))
        ? Number(body.vatRate)
        : Number(current.vat_rate ?? 10);
      const isDefault = body?.isDefault !== undefined ? (body.isDefault ? 1 : 0) : Number(current.is_default || 0);
      const status = body?.status === 'inactive' ? 'inactive' : (body?.status === 'active' ? 'active' : current.status);
      const payPattern = normalizePaymentCodePatternInput(body, current);
      if (payPattern.paymentCodePrefix && status === 'active') {
        const prefixDup = await db.prepare(
          "SELECT p.id, p.code, p.name, s.code AS shop_code FROM shop_source_products p LEFT JOIN shop_sources s ON s.id = p.shop_id WHERE LOWER(COALESCE(p.payment_code_prefix, '')) = LOWER(?) AND p.id <> ? AND p.status = 'active' LIMIT 1",
        ).get(payPattern.paymentCodePrefix, prodId);
        if (prefixDup) {
          throw createLinkError(
            409,
            `Tiền tố mã thanh toán "${payPattern.paymentCodePrefix}" đã được gắn cho sản phẩm "${prefixDup.code} - ${prefixDup.name}"${prefixDup.shop_code ? ` (${prefixDup.shop_code})` : ''}.`,
            'DUPLICATE_PAYMENT_CODE_PREFIX',
          );
        }
      }
      const nextItemType = body?.itemType !== undefined
        ? String(body.itemType || '').trim()
        : parseProductItemType(current.description || '').itemType;
      const nextRawDesc = body?.description !== undefined
        ? String(body.description || '').trim()
        : parseProductItemType(current.description || '').description;
      const encodedNextDesc = encodeProductDescriptionWithItemType(nextRawDesc, nextItemType);
      const now = new Date().toISOString();

      await db.transaction(async () => {
        if (isDefault) {
          await db.prepare('UPDATE shop_source_products SET is_default = 0, updated_at = ? WHERE shop_id = ? AND id <> ?').run(now, shopId, prodId);
        }
        await db.prepare(`
          UPDATE shop_source_products
          SET code = ?, name = ?, unit = ?, unit_price = ?, vat_rate = ?, image_url = ?, description = ?, api_sku = ?,
              payment_code_prefix = ?, payment_code_suffix_from = ?, payment_code_suffix_to = ?, payment_code_suffix_type = ?,
              is_default = ?, status = ?, updated_at = ?
          WHERE id = ? AND shop_id = ?
        `).run(
          nextCode,
          nextName,
          unit,
          unitPrice,
          vatRate,
          imageUrl,
          encodedNextDesc,
          body?.apiSku !== undefined ? String(body.apiSku || '').trim() : (current.api_sku || ''),
          payPattern.paymentCodePrefix,
          payPattern.paymentCodeSuffixFrom,
          payPattern.paymentCodeSuffixTo,
          payPattern.paymentCodeSuffixType,
          isDefault,
          status,
          now,
          prodId,
          shopId,
        );
        if (isDefault) {
          await db.prepare('UPDATE shop_sources SET default_item_name = ?, default_item_code = ?, default_unit = ?, default_vat_rate = ?, updated_at = ? WHERE id = ?')
            .run(nextName, nextCode, unit, vatRate, now, shopId);
        }
      });

      const saved = await db.prepare('SELECT * FROM shop_source_products WHERE id = ?').get(prodId);
      const parentShop = await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(shopId).catch(() => null);
      const syncStats = await applyProductPaymentCodePatternToExistingBankRows(db, saved, parentShop).catch(() => ({ matchedBankCount: 0, updatedCashCount: 0, updatedEinvCount: 0 }));
      await recordAuditEvent?.(actor.id, 'shop_source_product.update', 'shop_source_products', prodId, { shopId, code: nextCode, name: nextName, paymentCodePrefix: payPattern.paymentCodePrefix });
      await emitDomainEvent(db, {
        eventType: 'shop_source_product.updated',
        entityType: 'shop_source_product',
        entityId: prodId,
        shopId,
        affectedModules: ['shops', 'alerts', 'cash', 'einvoices', 'bank', 'sales', 'overviews'],
        payload: { shopId, code: nextCode, name: nextName, syncStats },
        actorId: actor.id,
      }).catch(() => {});

      sendJson(response, 200, { product: normalizeShopProductRow(saved), syncStats });
      return true;
    }

    if (productItemMatch && method === 'DELETE') {
      const shopId = decodeURIComponent(productItemMatch[1]);
      const prodId = decodeURIComponent(productItemMatch[2]);
      const current = await db.prepare('SELECT * FROM shop_source_products WHERE id = ? AND shop_id = ? LIMIT 1').get(prodId, shopId);
      if (!current) throw createLinkError(404, 'Không tìm thấy sản phẩm trong nguồn thu.');
      const now = new Date().toISOString();
      await db.transaction(async () => {
        await db.prepare('DELETE FROM shop_source_products WHERE id = ? AND shop_id = ?').run(prodId, shopId);
        if (Number(current.is_default || 0) === 1) {
          const fallback = await db.prepare("SELECT * FROM shop_source_products WHERE shop_id = ? AND status = 'active' ORDER BY created_at ASC LIMIT 1").get(shopId);
          if (fallback) {
            await db.prepare('UPDATE shop_source_products SET is_default = 1, updated_at = ? WHERE id = ?').run(now, fallback.id);
            await db.prepare('UPDATE shop_sources SET default_item_name = ?, default_item_code = ?, default_unit = ?, default_vat_rate = ?, updated_at = ? WHERE id = ?')
              .run(fallback.name, fallback.code, fallback.unit, fallback.vat_rate, now, shopId);
          }
        }
      });
      await recordAuditEvent?.(actor.id, 'shop_source_product.delete', 'shop_source_products', prodId, { shopId, code: current.code });
      await emitDomainEvent(db, {
        eventType: 'shop_source_product.deleted',
        entityType: 'shop_source_product',
        entityId: prodId,
        shopId,
        affectedModules: ['shops', 'alerts', 'einvoices'],
        payload: { shopId, code: current.code },
        actorId: actor.id,
      }).catch(() => {});

      sendJson(response, 200, { deleted: true });
      return true;
    }

    const bulkMatch = /^\/shop-sources\/([^/]+)\/bulk-assign$/.exec(resource);
    if (method === 'POST' && bulkMatch) {
      const targetShopId = decodeURIComponent(bulkMatch[1]);
      const shopRow = await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(targetShopId);
      if (!shopRow) throw createLinkError(404, 'Khong tim thay cua hang / nguon thu.');
      const body = await readJson(request);
      const cashIds = Array.isArray(body?.cashIds) ? body.cashIds.map(String).filter(Boolean) : [];
      const bankTxIds = Array.isArray(body?.bankTxIds) ? body.bankTxIds.map(String).filter(Boolean) : [];
      const einvoiceIds = Array.isArray(body?.einvoiceIds) ? body.einvoiceIds.map(String).filter(Boolean) : [];
      const overwrite = body?.overwrite === true;
      const now = new Date().toISOString();

      let updatedCash = 0;
      let updatedBank = 0;
      let updatedEinv = 0;

      await db.transaction(async () => {
        for (const cid of cashIds) {
          const r = await db.prepare(
            overwrite
              ? 'UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ?'
              : "UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND (shop_id IS NULL OR shop_id = '')",
          ).run(targetShopId, now, cid);
          updatedCash += Number(r.changes || 0);
        }
        for (const bid of bankTxIds) {
          const r = await db.prepare(
            overwrite
              ? 'UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ?'
              : "UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND (shop_id IS NULL OR shop_id = '')",
          ).run(targetShopId, now, bid);
          updatedBank += Number(r.changes || 0);
        }
        for (const eid of einvoiceIds) {
          const r = await db.prepare(
            overwrite
              ? 'UPDATE tax_hub_einvoices SET shop_id = ?, updated_at = ? WHERE id = ?'
              : "UPDATE tax_hub_einvoices SET shop_id = ?, updated_at = ? WHERE id = ? AND (shop_id IS NULL OR shop_id = '')",
          ).run(targetShopId, now, eid);
          updatedEinv += Number(r.changes || 0);
        }
      });

      await recordAuditEvent?.(actor.id, 'shop_source.bulk_assign', 'shop_sources', targetShopId, {
        updatedCash, updatedBank, updatedEinv, overwrite,
      });
      await emitDomainEvent(db, {
        eventType: 'shop_source.bulk_assigned',
        entityType: 'shop_source',
        entityId: targetShopId,
        shopId: targetShopId,
        affectedModules: ['shops', 'cash', 'bank', 'einvoices', 'overviews'],
        payload: { updatedCash, updatedBank, updatedEinv },
        actorId: actor.id,
      }).catch(() => {});

      sendJson(response, 200, { shopId: targetShopId, updatedCash, updatedBank, updatedEinv });
      return true;
    }

    const shopIdMatch = /^\/shop-sources\/([^/]+)$/.exec(resource);
    if (shopIdMatch && (method === 'PUT' || method === 'PATCH')) {
      const id = decodeURIComponent(shopIdMatch[1]);
      const current = await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(id);
      if (!current) throw createLinkError(404, 'Khong tim thay cua hang / nguon thu.');
      const body = await readJson(request);
      const nextCode = body?.code !== undefined ? String(body.code).trim().toUpperCase() : current.code;
      const nextName = body?.name !== undefined ? String(body.name).trim() : current.name;
      if (!nextCode || !nextName) throw createLinkError(422, 'Ma va ten shop khong duoc de trong.');

      const dup = await db.prepare('SELECT id FROM shop_sources WHERE LOWER(code) = LOWER(?) AND id <> ? LIMIT 1').get(nextCode, id);
      if (dup) throw createLinkError(409, `Ma shop "${nextCode}" da thuoc ban ghi khac.`, 'DUPLICATE_SHOP_CODE');

      const nextDefaultBuyerName = body?.defaultBuyerName !== undefined
        ? (String(body.defaultBuyerName || '').trim() || DEFAULT_CONSUMER_BUYER_NAME)
        : (String(current.default_buyer_name || '').trim() || DEFAULT_CONSUMER_BUYER_NAME);
      const buyerIntermediary = detectPaymentIntermediaryBuyer(nextDefaultBuyerName);
      if (buyerIntermediary.isIntermediary) {
        throw createLinkError(
          422,
          `Không được đặt tên người mua mặc định là đơn vị trung gian thanh toán (${buyerIntermediary.matchedProvider}). Hãy dùng "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc biến mẫu {{buyer_name}} cho API web ngoài.`,
          'INTERMEDIARY_BUYER_FORBIDDEN',
        );
      }

      const nextOrgUnitId = body?.orgUnitId !== undefined ? String(body.orgUnitId).trim() : (current.org_unit_id || '');
      const nextOrgUnitName = await resolveOrgUnitNameById(
        db,
        nextOrgUnitId,
        body?.orgUnitName !== undefined ? body.orgUnitName : (nextOrgUnitId === current.org_unit_id ? current.org_unit_name : ''),
      );
      const now = new Date().toISOString();
      await db.prepare(`
        UPDATE shop_sources
        SET company_id = ?, org_unit_id = ?, org_unit_name = ?, code = ?, name = ?, channel_type = ?, platform = ?,
            default_cash_account = ?, default_bank_account_id = ?, default_revenue_account = ?,
            default_receivable_account = ?, payment_code_prefix = ?, payment_code_suffix_from = ?, payment_code_suffix_to = ?, payment_code_suffix_type = ?,
            default_item_name = ?, default_item_code = ?, default_unit = ?, default_vat_rate = ?,
            default_buyer_name = ?, default_buyer_tax_code = ?, default_buyer_address = ?, default_buyer_email = ?,
            buyer_name_template = ?, item_name_template = ?,
            tax_mode = ?, allowed_user_ids_json = ?,
            status = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(
        body?.companyId !== undefined ? String(body.companyId).trim() : current.company_id,
        nextOrgUnitId,
        nextOrgUnitName,
        nextCode,
        nextName,
        body?.channelType && SHOP_CHANNEL_TYPES.includes(body.channelType) ? body.channelType : current.channel_type,
        body?.platform !== undefined ? String(body.platform).trim() : current.platform,
        body?.defaultCashAccount !== undefined ? String(body.defaultCashAccount).trim() : current.default_cash_account,
        body?.defaultBankAccountId !== undefined ? String(body.defaultBankAccountId).trim() : current.default_bank_account_id,
        body?.defaultRevenueAccount !== undefined ? String(body.defaultRevenueAccount).trim() : current.default_revenue_account,
        body?.defaultReceivableAccount !== undefined ? String(body.defaultReceivableAccount).trim() : current.default_receivable_account,
        '',
        3,
        10,
        'digits',
        body?.defaultItemName !== undefined ? String(body.defaultItemName).trim() : (current.default_item_name || ''),
        body?.defaultItemCode !== undefined ? String(body.defaultItemCode).trim() : (current.default_item_code || ''),
        body?.defaultUnit !== undefined ? (String(body.defaultUnit).trim() || 'Lần') : (current.default_unit || 'Lần'),
        body?.defaultVatRate !== undefined && body?.defaultVatRate !== null && Number.isFinite(Number(body.defaultVatRate))
          ? Number(body.defaultVatRate)
          : (current.default_vat_rate !== undefined && current.default_vat_rate !== null ? Number(current.default_vat_rate) : 10),
        nextDefaultBuyerName,
        body?.defaultBuyerTaxCode !== undefined ? String(body.defaultBuyerTaxCode || '').trim() : (current.default_buyer_tax_code || ''),
        body?.defaultBuyerAddress !== undefined ? String(body.defaultBuyerAddress || '').trim() : (current.default_buyer_address || ''),
        body?.defaultBuyerEmail !== undefined ? String(body.defaultBuyerEmail || '').trim() : (current.default_buyer_email || ''),
        body?.buyerNameTemplate !== undefined ? String(body.buyerNameTemplate || '').trim() : (current.buyer_name_template || ''),
        body?.itemNameTemplate !== undefined ? String(body.itemNameTemplate || '').trim() : (current.item_name_template || ''),
        body?.taxMode !== undefined ? String(body.taxMode).trim() : current.tax_mode,
        body?.allowedUserIds !== undefined ? JSON.stringify(Array.isArray(body.allowedUserIds) ? body.allowedUserIds.map(String) : []) : current.allowed_user_ids_json,
        body?.status === 'inactive' ? 'inactive' : (body?.status === 'active' ? 'active' : current.status),
        body?.notes !== undefined ? String(body.notes).trim() : current.notes,
        now,
        id,
      );

      const saved = await db.prepare('SELECT * FROM shop_sources WHERE id = ?').get(id);
      const syncStats = { matchedBankCount: 0, updatedCashCount: 0, updatedEinvCount: 0 };
      const pCountRow = await db.prepare('SELECT COUNT(*) AS cnt FROM shop_source_products WHERE shop_id = ?').get(id).catch(() => ({ cnt: 0 }));
      await recordAuditEvent?.(actor.id, 'shop_source.update', 'shop_sources', id, { code: nextCode, name: nextName });
      await emitDomainEvent(db, {
        eventType: 'shop_source.updated',
        entityType: 'shop_source',
        entityId: id,
        shopId: id,
        affectedModules: ['shops', 'alerts', 'cash', 'einvoices', 'bank', 'overviews'],
        payload: { code: nextCode, name: nextName, syncStats },
        actorId: actor.id,
      }).catch(() => {});

      sendJson(response, 200, { shop: normalizeShopRow(saved, { productCount: Number(pCountRow?.cnt || 0) }), syncStats });
      return true;
    }

    if (shopIdMatch && method === 'DELETE') {
      const id = decodeURIComponent(shopIdMatch[1]);
      const current = await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(id);
      if (!current) throw createLinkError(404, 'Khong tim thay cua hang / nguon thu.');
      const [cashRef, einvRef, linkRef] = await Promise.all([
        db.prepare('SELECT id FROM finance_cash_transactions WHERE shop_id = ? OR allocations_json LIKE ? LIMIT 1').get(id, `%${id}%`),
        db.prepare('SELECT id FROM tax_hub_einvoices WHERE shop_id = ? LIMIT 1').get(id),
        db.prepare("SELECT id FROM document_links WHERE shop_id = ? AND status = 'active' LIMIT 1").get(id),
      ]);
      if (cashRef || einvRef || linkRef) {
        throw createLinkError(409, 'Shop nay da phat sinh chung tu Thu chi, Hoa don hoac Lien ket; hay chuyen sang Ngung hoat dong thay vi xoa.', 'SHOP_IN_USE');
      }
      await db.prepare('DELETE FROM shop_sources WHERE id = ?').run(id);
      await recordAuditEvent?.(actor.id, 'shop_source.delete', 'shop_sources', id, { code: current.code });
      sendJson(response, 200, { deleted: true });
      return true;
    }

    return false;
  } catch (err) {
    if (err?.statusCode) {
      sendJson(response, err.statusCode, { message: err.message, code: err.code || 'SHOP_SOURCE_ERROR' });
      return true;
    }
    throw err;
  }
}
