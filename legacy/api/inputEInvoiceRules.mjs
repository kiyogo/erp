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

/**
 * Parses Vietnamese Form 04/SS-HDDT error notice XML (<TBao>/<DLTBao>) per ND 123/2020 & ND 70/2025.
 */
export function parseVietnamese04ssXml(xmlText) {
  const raw = String(xmlText || '').trim();
  if (!raw || !/<(?:[A-Za-z0-9_]+:)?(?:TBao|DLTBao)\b/i.test(raw)) {
    return null;
  }
  const soTBao = getTagText(raw, 'SoTBao') || getTagText(raw, 'So') || getTagText(raw, 'MSo') || '';
  const nLap = normalizeIsoDate(getTagText(raw, 'NLap') || getTagText(raw, 'NTBao') || '');
  const khhDon = getTagText(raw, 'KHHDon') || '';
  const shDon = getTagText(raw, 'SHDon') || '';
  const lDo = getTagText(raw, 'LDo') || '';
  const cqtCode = getTagText(raw, 'MCCQT') || '';
  const tcTBao = getTagText(raw, 'TCTBao') || '';
  if (!soTBao && !shDon && !lDo) return null;
  return {
    kind: '04ss',
    documentNumber: soTBao || (shDon ? `${khhDon}${shDon}` : ''),
    invoiceSeries: khhDon,
    invoiceNumber: shDon,
    invoiceDate: nLap,
    resolutionDate: nLap,
    cqtCode,
    note: lDo,
    resolutionType: tcTBao === '3' || /dieu chinh/i.test(lDo)
      ? 'einvoice_adjust_zero'
      : tcTBao === '4' || /thay the/i.test(lDo)
        ? 'einvoice_replace_proof'
        : 'einvoice_04ss_notice',
    source: 'xml_04ss_upload',
  };
}

export function parseAnyInvoiceDocumentXml(xmlText) {
  const raw = String(xmlText || '').trim();
  if (!raw) return null;
  try {
    const parsedInv = parseVietnameseEInvoiceXml(raw);
    if (parsedInv) {
      return {
        kind: 'einvoice',
        documentNumber: `${parsedInv.invoiceSeries || ''}${parsedInv.invoiceNumber || ''}`.trim(),
        invoiceSeries: parsedInv.invoiceSeries || '',
        invoiceNumber: parsedInv.invoiceNumber || '',
        invoiceDate: parsedInv.invoiceDate || '',
        resolutionDate: parsedInv.invoiceDate || '',
        cqtCode: parsedInv.cqtCode || '',
        sellerName: parsedInv.sellerName || '',
        sellerTaxCode: parsedInv.sellerTaxCode || '',
        buyerName: parsedInv.buyerName || '',
        buyerTaxCode: parsedInv.buyerTaxCode || '',
        subtotalAmount: parsedInv.subtotalAmount || 0,
        vatRate: parsedInv.vatRate || 0,
        vatAmount: parsedInv.vatAmount || 0,
        totalAmount: parsedInv.totalAmount || 0,
        currency: parsedInv.currency || 'VND',
        paymentMethod: parsedInv.paymentMethod || '',
        note: parsedInv.items?.[0]?.itemName || '',
        source: 'xml_upload',
      };
    }
  } catch {
    // Not a standard HDon XML; try 04/SS-HDDT below
  }
  return parseVietnamese04ssXml(raw);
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
  const methodIsCashOnly = /^(tm|tiền mặt)$/.test(pm);

  const nonCashRequired = total >= threshold;
  const nonCashCompliant = !nonCashRequired || (Boolean(hasBankPayment) && !methodIsCashOnly);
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
  const deductibleVat = vat > 0 && nonCashCompliant;
  return {
    threshold,
    basis: thresholdInfo.basis,
    nonCashRequired,
    nonCashCompliant,
    deductibleVat,
    complianceNote: warnings.join(' '),
  };
}

// Ngày và số tiền chỉ giúp lọc. Tự ghép cần cả mã số thuế và số hóa đơn nguyên vẹn.
export function matchesInputInvoicePayment(inv, row) {
  const tax = String(inv.sellerTaxCode || '').trim();
  const number = String(inv.invoiceNumber || '').trim().toUpperCase();
  if (!/^\d{10}(-\d{3})?$/.test(tax) || !/^\d{1,8}$/.test(number) || !Number(number)) return false;
  const date = normalizeIsoDate(inv.invoiceDate);
  const paid = normalizeIsoDate(row.transaction_date);
  if (!date || !paid || !(Math.abs(Date.parse(date) - Date.parse(paid)) <= 30 * 86400000)) return false;
  const text = (String(row.content || '') + ' ' + String(row.reference_code || '')).toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Đ/g, 'D');
  const seller = text.match(/\b\d{10}(?:-\d{3})?\b/g) || [];
  const references = [...text.matchAll(/\b(?:HD|HOA DON|INVOICE)\s*[:#-]?\s*(\d{1,8})\b/g)];
  return seller.includes(tax) && references.length === 1 && Number(references[0][1]) === Number(number);
}
