import { resolveNonCashThreshold } from './taxPolicyEngine.mjs';

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .trim();
}

function getTagBlock(xml, tagName) {
  const re = new RegExp(`<(?:[A-Za-z0-9_]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_]+:)?${tagName}>`, 'i');
  const m = re.exec(String(xml || ''));
  return m ? m[1] : '';
}

function getTagBlocks(xml, tagName) {
  const re = new RegExp(`<(?:[A-Za-z0-9_]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_]+:)?${tagName}>`, 'gi');
  const out = [];
  let m;
  while ((m = re.exec(String(xml || ''))) !== null) {
    out.push(m[1]);
  }
  return out;
}

function getTagText(xml, tagName) {
  return decodeXmlEntities(getTagBlock(xml, tagName));
}

function parseVnNumber(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return 0;
  // Handle both "1,234,567.00" and "1.234.567,00" and "10000"
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    return Number(s.replace(/\./g, '').replace(',', '.')) || 0;
  }
  return Number(s.replace(/,/g, '')) || 0;
}

export function normalizeIsoDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(s);
  if (dmy) {
    return `${dmy[3]}-${String(dmy[2]).padStart(2, '0')}-${String(dmy[1]).padStart(2, '0')}`;
  }
  return '';
}

export function parseVatRateValue(raw) {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return 0;
  if (s === 'KCT' || s.includes('KHÔNG CHỊU') || s === '-2') return -2;
  if (s === 'KKKNT' || s.includes('KHÔNG KÊ KHAI') || s === '-1') return -1;
  const cleaned = s.replace('%', '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Parses Vietnamese statutory e-invoice XML (Circular 78/2021/TT-BTC, Decree 123/2020 & Decree 70/2025).
 */
export function parseVietnameseEInvoiceXml(xmlText) {
  const raw = String(xmlText || '').trim();
  if (!raw || !/<(?:[A-Za-z0-9_]+:)?(?:HDon|DLHDon|TTChung)\b/i.test(raw)) {
    throw new Error('Tệp XML không đúng cấu trúc Hóa đơn điện tử chuẩn TT78/NĐ123 (<HDon>/<DLHDon>).');
  }

  const ttChung = getTagBlock(raw, 'TTChung') || raw;
  const ndHDon = getTagBlock(raw, 'NDHDon') || raw;
  const nBan = getTagBlock(ndHDon, 'NBan');
  const nMua = getTagBlock(ndHDon, 'NMua');
  const tToan = getTagBlock(ndHDon, 'TToan') || raw;

  const templateCode = getTagText(ttChung, 'KHMSHDon') || '1';
  const invoiceSeries = getTagText(ttChung, 'KHHDon') || '';
  const invoiceNumber = getTagText(ttChung, 'SHDon') || '';
  const invoiceDate = normalizeIsoDate(getTagText(ttChung, 'NLap'));
  const paymentMethod = getTagText(ttChung, 'HTTToan') || 'TM/CK';
  const currency = getTagText(ttChung, 'DVTTe') || 'VND';
  const cqtCode = getTagText(raw, 'MCCQT') || '';
  const lookupCode = getTagText(raw, 'MaTraCuu') || getTagText(raw, 'Fkey') || '';

  const sellerName = getTagText(nBan, 'Ten');
  const sellerTaxCode = getTagText(nBan, 'MST').replace(/\s+/g, '');
  const sellerAddress = getTagText(nBan, 'DChi');

  const buyerName = getTagText(nMua, 'Ten') || getTagText(nMua, 'HVTNMHang');
  const buyerTaxCode = getTagText(nMua, 'MST').replace(/\s+/g, '');

  const rawItems = getTagBlocks(ndHDon, 'HHDVu');
  const items = rawItems.map((block, idx) => {
    const qty = parseVnNumber(getTagText(block, 'SLuong')) || 1;
    const unitPrice = parseVnNumber(getTagText(block, 'DGia'));
    const amount = Math.round(parseVnNumber(getTagText(block, 'ThTien')) || qty * unitPrice);
    const rate = parseVatRateValue(getTagText(block, 'TSuat'));
    const taxAmt = Math.round(parseVnNumber(getTagText(block, 'TThue')) || (rate > 0 ? Math.round((amount * rate) / 100) : 0));
    return {
      lineNumber: Number(getTagText(block, 'STT')) || idx + 1,
      itemCode: getTagText(block, 'MHHDVu') || `HH${idx + 1}`,
      itemName: getTagText(block, 'THHDVu') || 'Hàng hóa, dịch vụ',
      unit: getTagText(block, 'DVTinh') || 'Lần',
      quantity: qty,
      unitPrice,
      amount,
      vatRate: rate,
      vatAmount: taxAmt,
      totalAmount: amount + taxAmt,
    };
  });

  const subtotalAmount = Math.round(
    parseVnNumber(getTagText(tToan, 'TgTCThue'))
    || items.reduce((s, it) => s + it.amount, 0),
  );
  const vatAmount = Math.round(
    parseVnNumber(getTagText(tToan, 'TgTThue'))
    || items.reduce((s, it) => s + it.vatAmount, 0),
  );
  const totalAmount = Math.round(
    parseVnNumber(getTagText(tToan, 'TgTTTBSo'))
    || (subtotalAmount + vatAmount),
  );

  const tsuatBlock = getTagBlock(tToan, 'LTSuat');
  const vatRate = tsuatBlock
    ? parseVatRateValue(getTagText(tsuatBlock, 'TSuat'))
    : (items[0]?.vatRate ?? (subtotalAmount > 0 && vatAmount > 0 ? Math.round((vatAmount / subtotalAmount) * 100) : 0));

  const hasDigitalSignature = /<(?:[A-Za-z0-9_]+:)?Signature\b/i.test(raw) && /<(?:[A-Za-z0-9_]+:)?SignatureValue\b/i.test(raw);

  if (!invoiceNumber && !totalAmount) {
    throw new Error('Không đọc được Số hóa đơn hoặc Tổng tiền thanh toán từ tệp XML.');
  }

  return {
    templateCode,
    invoiceSeries,
    invoiceNumber,
    invoiceDate,
    cqtCode,
    lookupCode,
    sellerTaxCode,
    sellerName,
    sellerAddress,
    buyerTaxCode,
    buyerName,
    paymentMethod,
    currency,
    subtotalAmount,
    vatRate,
    vatAmount,
    totalAmount,
    items,
    hasDigitalSignature,
    source: 'xml_upload',
  };
}

export function buildInputEInvoiceDedupKey({ sellerTaxCode, templateCode, invoiceSeries, invoiceNumber }) {
  const mst = String(sellerTaxCode || '').trim().toUpperCase();
  const tpl = String(templateCode || '1').trim().toUpperCase();
  const ser = String(invoiceSeries || '').trim().toUpperCase();
  const num = String(invoiceNumber || '').trim().replace(/^0+(?=\d)/, '');
  return `${mst}|${tpl}|${ser}|${num}`;
}

export function evaluateInputEInvoiceCompliance(inv, { hasBankPayment = false } = {}) {
  const dIso = normalizeIsoDate(inv.invoiceDate || inv.invoice_date) || '2026-01-01';
  const thresholdInfo = resolveNonCashThreshold(dIso);
  const threshold = thresholdInfo.amount;
  const total = Math.round(Number(inv.totalAmount ?? inv.total_amount ?? 0));
  const vat = Math.round(Number(inv.vatAmount ?? inv.vat_amount ?? 0));
  const pm = String(inv.paymentMethod ?? inv.payment_method ?? '').trim().toLowerCase();
  const methodIsExplicitBank = /^(ck|chuyển khoản|ngân hàng|unc|ủy nhiệm chi|thẻ|bù trừ)$/.test(pm);
  const methodIsCashOnly = /^(tm|tiền mặt)$/.test(pm);

  const nonCashRequired = total >= threshold;
  const nonCashCompliant = !nonCashRequired || Boolean(hasBankPayment) || (methodIsExplicitBank && !methodIsCashOnly);
  const warnings = [];
  if (nonCashRequired && !hasBankPayment) {
    if (methodIsCashOnly) {
      warnings.push(`Hóa đơn từ ${threshold.toLocaleString('vi-VN')} ₫ thanh toán Tiền mặt: không đủ điều kiện khấu trừ GTGT (${thresholdInfo.basis}).`);
    } else {
      warnings.push(`Hóa đơn từ ${threshold.toLocaleString('vi-VN')} ₫ cần gắn chứng từ thanh toán qua ngân hàng để đủ điều kiện khấu trừ GTGT (${thresholdInfo.basis}).`);
    }
  }
  if (!String(inv.sellerTaxCode ?? inv.seller_tax_code ?? '').trim()) {
    warnings.push('Thiếu mã số thuế người bán.');
  }
  const deductibleVat = vat > 0 && (!nonCashRequired || (!methodIsCashOnly && (Boolean(hasBankPayment) || methodIsExplicitBank)));
  return {
    threshold,
    basis: thresholdInfo.basis,
    nonCashRequired,
    nonCashCompliant,
    deductibleVat,
    complianceNote: warnings.join(' '),
  };
}
