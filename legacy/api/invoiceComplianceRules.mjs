export const DEFAULT_CONSUMER_BUYER_NAME = 'Bán cho người tiêu dùng';

export const AVAILABLE_INVOICE_TEMPLATE_VARS = Object.freeze([
  { key: 'buyer_name', token: '{{buyer_name}}', label: 'Tên người mua từ API web ngoài' },
  { key: 'buyer_tax_code', token: '{{buyer_tax_code}}', label: 'Mã số thuế người mua từ API' },
  { key: 'buyer_address', token: '{{buyer_address}}', label: 'Địa chỉ người mua từ API' },
  { key: 'buyer_email', token: '{{buyer_email}}', label: 'Email nhận hóa đơn từ API' },
  { key: 'buyer_phone', token: '{{buyer_phone}}', label: 'Số điện thoại người mua từ API' },
  { key: 'product_name', token: '{{product_name}}', label: 'Tên sản phẩm / dịch vụ từ đơn hàng API' },
  { key: 'product_code', token: '{{product_code}}', label: 'Mã sản phẩm / SKU từ API' },
  { key: 'order_code', token: '{{order_code}}', label: 'Mã đơn hàng / mã giao dịch API' },
]);

export function normalizeComplianceText(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PAYMENT_INTERMEDIARY_PATTERNS = [
  { label: 'Ví MoMo', re: /\b(vi\s*momo|momo|m\s*service|mservice)\b/i },
  { label: 'Công ty CP Dịch vụ Di động Trực tuyến (MoMo)', re: /\b(dich\s+vu\s+di\s+dong\s+truc\s+tuyen)\b/i },
  { label: 'ShopeePay', re: /\b(shopeepay|shopee\s*pay|airpay)\b/i },
  { label: 'ZaloPay / Công ty CP Zion', re: /\b(zalopay|zalo\s*pay|cong\s+ty\s+co\s+phan\s+zion|ctcp\s+zion|zion)\b/i },
  { label: 'VNPay', re: /\b(vnpay|vn\s*pay|giai\s+phap\s+thanh\s+toan\s+viet\s+nam)\b/i },
  { label: 'VNPT Pay / VNPT-Media', re: /\b(vnpt\s*pay|vnpt\s*media|vnpt\s*money)\b/i },
  { label: 'Viettel Money / ViettelPay', re: /\b(viettel\s*pay|viettel\s*money|viettel\s*digital)\b/i },
  { label: 'Payoo / VietUnion', re: /\b(payoo|vietunion|dich\s+vu\s+truc\s+tuyen\s+cong\s+dong\s+viet)\b/i },
  { label: 'Ví điện tử / Trung gian thanh toán', re: /\b(moca|grabpay|grab\s*pay|smartpay|smart\s*pay|vimo|senpay|sen\s*pay|truemoney|true\s*money|vtcpay|vtc\s*pay|vinid\s*pay|fpt\s*wallet|epay|megapay)\b/i },
  { label: 'Cổng thanh toán trung gian', re: /\b(baokim|bao\s*kim|nganluong|ngan\s*luong|onepay|9pay|appotapay|alepay|foxpay|pay2s|sepay|payos|casso|napas|thesieure|gachthe1s|gachthe|doithe)\b/i },
  { label: 'Ngân hàng trung gian', re: /\b(mbbank|ngan\s+hang\s+tmcp|vietcombank|techcombank|vietinbank|bidv|agribank|vpbank|tpbank|sacombank|hdbank|vib|ocb|msb|shb|acb|timo|cake\s+by\s+vpbank|lpbank|seabank|eximbank|namabank|abbank|baovietbank|pgbank|kienlongbank|ncb|pvcombank|vietabank|vietbank)\b/i },
];

export function areBuyerNamesEquivalent(nameA, nameB) {
  const a = normalizeComplianceText(nameA);
  const b = normalizeComplianceText(nameB);
  if (!a || !b) return true;
  if (a === b) return true;
  const consumerAliases = new Set([
    normalizeComplianceText(DEFAULT_CONSUMER_BUYER_NAME),
    'khach le',
    'khach le khong lay hoa don',
    'nguoi mua khong lay hoa don',
    'nguoi tieu dung',
    'khach hang chuyen khoan',
    'khach hang',
  ]);
  if (consumerAliases.has(a) && consumerAliases.has(b)) return true;
  return false;
}

export function detectPaymentIntermediaryBuyer(rawName) {
  const original = String(rawName || '').trim();
  if (!original) return { isIntermediary: false, matchedProvider: '' };
  const norm = normalizeComplianceText(original);
  for (const item of PAYMENT_INTERMEDIARY_PATTERNS) {
    if (item.re.test(norm)) {
      return { isIntermediary: true, matchedProvider: item.label };
    }
  }
  return { isIntermediary: false, matchedProvider: '' };
}

export function hasTemplateVariables(raw) {
  return /\{\{\s*[a-zA-Z0-9_.]+\s*\}\}/.test(String(raw || ''));
}

export function isCustomNonDefaultBuyerName(rawName) {
  const s = String(rawName || '').trim();
  if (!s) return false;
  if (hasTemplateVariables(s)) return false;
  return normalizeComplianceText(s) !== normalizeComplianceText(DEFAULT_CONSUMER_BUYER_NAME);
}

export function renderInvoiceTemplate(template, vars = {}) {
  const tpl = String(template || '').trim();
  if (!tpl) return '';
  if (!hasTemplateVariables(tpl)) return tpl;

  const lookup = {};
  for (const [k, v] of Object.entries(vars || {})) {
    const cleanVal = v === null || v === undefined ? '' : String(v).trim();
    lookup[String(k).toLowerCase()] = cleanVal;
  }
  const aliases = {
    buyer_name: lookup.buyer_name || lookup.customer_name || lookup.buyername || lookup.customername || lookup.name || '',
    customer_name: lookup.customer_name || lookup.buyer_name || lookup.customername || lookup.buyername || lookup.name || '',
    buyer_tax_code: lookup.buyer_tax_code || lookup.tax_code || lookup.buyertaxcode || lookup.taxcode || '',
    tax_code: lookup.tax_code || lookup.buyer_tax_code || lookup.taxcode || lookup.buyertaxcode || '',
    buyer_address: lookup.buyer_address || lookup.address || lookup.buyeraddress || '',
    address: lookup.address || lookup.buyer_address || lookup.buyeraddress || '',
    buyer_email: lookup.buyer_email || lookup.email || lookup.buyeremail || '',
    email: lookup.email || lookup.buyer_email || lookup.buyeremail || '',
    buyer_phone: lookup.buyer_phone || lookup.phone || lookup.buyerphone || '',
    phone: lookup.phone || lookup.buyer_phone || lookup.buyerphone || '',
    product_name: lookup.product_name || lookup.item_name || lookup.productname || lookup.itemname || '',
    item_name: lookup.item_name || lookup.product_name || lookup.itemname || lookup.productname || '',
    product_code: lookup.product_code || lookup.item_code || lookup.sku || lookup.productcode || '',
    item_code: lookup.item_code || lookup.product_code || lookup.sku || '',
    order_code: lookup.order_code || lookup.external_id || lookup.reference_code || lookup.ordercode || '',
    external_id: lookup.external_id || lookup.order_code || '',
    unit: lookup.unit || '',
    amount: lookup.amount || '',
    source_code: lookup.source_code || lookup.shop_code || '',
    source_name: lookup.source_name || lookup.shop_name || '',
  };

  let hadAnyToken = false;
  let allResolved = true;
  const rendered = tpl.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, rawKey) => {
    hadAnyToken = true;
    const key = String(rawKey || '').toLowerCase();
    const resolved = aliases[key] ?? lookup[key] ?? '';
    if (!resolved) allResolved = false;
    return resolved;
  }).replace(/\s+/g, ' ').trim();

  if (hadAnyToken && !allResolved && !rendered) return '';
  if (hadAnyToken && !allResolved) return '';
  return rendered;
}
