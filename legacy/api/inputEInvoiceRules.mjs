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

// A single dot is the XML decimal separator, even for quantities such as 1.000.
function parseVnNumber(raw, label) {
  const s = String(raw ?? '').trim();
  if (!s) return 0;
  let value;
  if (/^-?\d+(?:[.,]\d+)?$/.test(s)) value = Number(s.replace(',', '.'));
  else if (/^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(s)) value = Number(s.replace(/\./g, '').replace(',', '.'));
  else if (/^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) value = Number(s.replace(/,/g, ''));
  if (!Number.isSafeInteger(Math.round(value))) throw new Error(`Không đọc được số tiền hoặc số lượng tại ${label}.`);
  return value;
}

// The legacy non-null integer column cannot represent a set. Never expose this marker as a percentage.
export const MIXED_INPUT_VAT = -3;

function summarizeXmlVat(items, blocks, discountTotal) {
  const lines = new Map();
  let sharedDiscount = 0;
  for (const item of items) {
    if (item.vatRate === null) {
      if (item.lineType === '3') sharedDiscount += -item.amount;
      continue;
    }
    const group = lines.get(item.vatRate) || { base: 0, tax: 0, taxSpecified: true };
    group.base += item.amount;
    group.tax += item.vatAmount;
    group.taxSpecified &&= item.taxSpecified;
    lines.set(item.vatRate, group);
  }
  const groups = new Map();
  for (const block of blocks) {
    const vatRate = parseVatRateValue(getTagText(block, 'TSuat'));
    if (!Number.isFinite(vatRate)) throw new Error('Không đọc được thuế suất trong phần tổng hợp.');
    if (groups.has(vatRate)) throw new Error('Trùng nhóm thuế suất. Kiểm tra bảng tổng hợp.');
    const line = lines.get(vatRate);
    const base = getTagText(block, 'ThTien');
    const tax = getTagText(block, 'TThue');
    if ((lines.size && !line) || (!base && (!line || blocks.length > 1)) || (!tax && vatRate > 0 && blocks.length > 1)) {
      throw new Error('Hóa đơn có nhiều mức thuế thiếu số tiền hoặc không khớp dòng hàng.');
    }
    const subtotalAmount = base ? Math.round(parseVnNumber(base, 'ThTien')) : line.base;
    const vatAmount = tax ? Math.round(parseVnNumber(tax, 'TThue')) : (line?.tax ?? 0);
    const discountAmount = (line?.base ?? subtotalAmount) - subtotalAmount;
    if (discountAmount < 0 || (!discountAmount && line?.taxSpecified && line.tax !== vatAmount)) {
      throw new Error('Tổng hợp thuế không khớp với các dòng hàng.');
    }
    groups.set(vatRate, { vatRate, subtotalAmount, vatAmount, discountAmount });
  }
  if (!blocks.length) {
    for (const [vatRate, line] of lines) {
      groups.set(vatRate, { vatRate, subtotalAmount: line.base, vatAmount: line.tax, discountAmount: 0 });
    }
  }
  if (!groups.size) throw new Error('Không tìm thấy thuế suất. Kiểm tra XML gốc.');
  if (lines.size && groups.size !== lines.size) throw new Error('Có nhiều mức thuế nhưng thiếu nhóm trong bảng tổng hợp.');
  const result = [...groups.values()].sort((a, b) => a.vatRate - b.vatRate);
  const distributed = result.reduce((sum, group) => sum + group.discountAmount, 0);
  if (distributed !== sharedDiscount && (sharedDiscount || distributed !== discountTotal)) {
    throw new Error('Chiết khấu chung chưa khớp từng nhóm thuế. Kiểm tra XML gốc.');
  }
  return result;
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
  if (!s) return NaN;
  if (s === 'KCT' || s.includes('KHÔNG CHỊU') || s === '-2') return -2;
  if (s === 'KKKNT' || s.includes('KHÔNG KÊ KHAI') || s === '-1') return -1;
  if (!/^\d+(?:[.,]0+)?\s*%?$/.test(s)) return NaN;
  return Number(s.replace('%', '').replace(',', '.').trim());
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
  if (getTagBlocks(raw, 'DLHDon').length > 1) throw new Error('Vui lòng nhập mỗi hóa đơn trong một tệp XML riêng.');
  const items = rawItems.map((block, idx) => {
    const lineType = getTagText(block, 'TChat') || '1';
    const read = tag => parseVnNumber(getTagText(block, tag), `dòng ${idx + 1}, ${tag}`);
    const qty = read('SLuong');
    const unitPrice = read('DGia');
    const rawAmount = getTagText(block, 'ThTien');
    const discount = Math.round(read('STCKhau'));
    const rawNet = Math.round(rawAmount ? read('ThTien') : qty * unitPrice - discount);
    const amount = lineType === '3' ? -Math.abs(rawNet) : rawNet;
    const rawRate = getTagText(block, 'TSuat');
    const rawTax = getTagText(block, 'TThue');
    const exemptFromRate = !rawRate && ((lineType === '4' && !amount) || lineType === '3');
    const rate = exemptFromRate ? null : parseVatRateValue(rawRate);
    if (rate !== null && !Number.isFinite(rate)) throw new Error(`Dòng ${idx + 1} thiếu thuế suất hoặc không đọc được. Kiểm tra XML gốc.`);
    const tax = rawTax ? Math.round(read('TThue')) : rate > 0 ? Math.round(amount * rate / 100) : 0;
    const taxAmt = lineType === '3' ? -Math.abs(tax) : tax;
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(taxAmt) || (rate <= 0 && taxAmt !== 0)) {
      throw new Error(`Dòng ${idx + 1} có số tiền hoặc tiền thuế không hợp lệ.`);
    }
    return {
      lineNumber: Number(getTagText(block, 'STT')) || idx + 1,
      lineType, itemCode: getTagText(block, 'MHHDVu'), itemName: getTagText(block, 'THHDVu'),
      unit: getTagText(block, 'DVTinh'), quantity: qty, unitPrice, discountAmount: discount,
      amount, vatRate: rate, vatAmount: taxAmt, taxSpecified: Boolean(rawTax), totalAmount: amount + taxAmt,
    };
  });
  const readTotal = (tag, fallback) => {
    const text = getTagText(tToan, tag);
    return text ? Math.round(parseVnNumber(text, tag)) : fallback;
  };
  const vatGroups = summarizeXmlVat(items, getTagBlocks(tToan, 'LTSuat'), readTotal('TTCKTMai', 0));
  const vatRate = vatGroups.length === 1 ? vatGroups[0].vatRate : null;
  const groupBase = vatGroups.reduce((sum, group) => sum + group.subtotalAmount, 0);
  const groupTax = vatGroups.reduce((sum, group) => sum + group.vatAmount, 0);
  const subtotalAmount = readTotal('TgTCThue', groupBase);
  const vatAmount = readTotal('TgTThue', groupTax);
  const totalAmount = readTotal('TgTTTBSo', subtotalAmount + vatAmount);
  if (groupBase !== subtotalAmount || groupTax !== vatAmount || totalAmount !== subtotalAmount + vatAmount) {
    throw new Error('Tổng tiền trước thuế, tiền thuế hoặc thanh toán không khớp các nhóm thuế.');
  }

  const hasSignatureTag = /<(?:[A-Za-z0-9_]+:)?Signature\b/i.test(raw) && /<(?:[A-Za-z0-9_]+:)?SignatureValue\b/i.test(raw);
  const hasDigitalSignature = hasSignatureTag;
  const signatureVerified = false;
  const signatureStatus = hasSignatureTag ? 'unverified' : 'unsigned';
  const signatureStatusLabel = hasSignatureTag
    ? 'Có thẻ chữ ký - chưa xác minh mật mã'
    : 'Không có thẻ chữ ký số';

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
    vatGroups,
    hasDigitalSignature,
    hasSignatureTag,
    signatureVerified,
    signatureStatus,
    signatureStatusLabel,
    lookupStatus: 'not_checked',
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
        vatRate: parsedInv.vatRate,
        vatGroups: parsedInv.vatGroups,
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

export function evaluateInputEInvoiceCompliance(inv, { hasBankPayment = false, supplierDayTotal = 0 } = {}) {
  const dIso = normalizeIsoDate(inv.invoiceDate || inv.invoice_date) || '2026-01-01';
  const thresholdInfo = resolveNonCashThreshold(dIso);
  const threshold = thresholdInfo.amount;
  const total = Math.round(Number(inv.totalAmount ?? inv.total_amount ?? 0));
  const vat = Math.round(Number(inv.vatAmount ?? inv.vat_amount ?? 0));
  const pm = String(inv.paymentMethod ?? inv.payment_method ?? '').trim().toLowerCase();
  const methodIsCashOnly = /^(tm|tiền mặt)$/.test(pm);

  const nonCashRequired = total >= threshold || supplierDayTotal >= threshold;
  const nonCashCompliant = !nonCashRequired || (Boolean(hasBankPayment) && !methodIsCashOnly);
  const warnings = [];
  if (!nonCashCompliant) {
    if (total < threshold) {
      warnings.push(`Tổng mua cùng nhà cung cấp trong ngày là ${supplierDayTotal.toLocaleString('vi-VN')} đồng. Kiểm tra chứng từ thanh toán không dùng tiền mặt cho hóa đơn này.`);
    } else if (methodIsCashOnly) {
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

// Recheck the group under the same lock as the invoice mutation. Posted entries remain immutable.
export async function refreshSupplierDay(db, invoice) {
  const date = invoice.invoice_date || invoice.invoiceDate;
  const seller = String(invoice.seller_tax_code || invoice.sellerTaxCode || '').replace(/[\s-]/g, '');
  if (!seller || !date) return;
  const company = invoice.company_id || invoice.companyId || '';
  const rows = await db.prepare(`SELECT * FROM finance_input_einvoices WHERE invoice_date = ?
    AND REPLACE(REPLACE(TRIM(seller_tax_code), ' ', ''), '-', '') = ? AND company_id = ?
    AND currency = 'VND' AND status <> 'cancelled'`).all(date, seller, company);
  const threshold = resolveNonCashThreshold(date).amount;
  const supplierDayTotal = rows.reduce((sum, row) => {
    const amount = Number(row.total_amount);
    return amount > 0 && amount < threshold ? sum + amount : sum;
  }, 0);
  for (const row of rows) {
    if (row.gl_entry_key || Number(row.total_amount) >= threshold) continue;
    const check = evaluateInputEInvoiceCompliance(row, { hasBankPayment: Boolean(row.bank_tx_id), supplierDayTotal });
    const required = Number(check.nonCashRequired);
    const compliant = Number(check.nonCashCompliant);
    const deductible = Number(check.deductibleVat);
    if (required === Number(row.non_cash_required) && compliant === Number(row.non_cash_compliant)
      && deductible === Number(row.deductible_vat) && check.complianceNote === row.compliance_note) continue;
    await db.prepare(`UPDATE finance_input_einvoices SET non_cash_required = ?, non_cash_compliant = ?, deductible_vat = ?,
      compliance_note = ?, status = ?, updated_at = ? WHERE id = ? AND gl_entry_key = ''`)
      .run(required, compliant, deductible, check.complianceNote, compliant ? 'verified' : 'pending_payment', new Date().toISOString(), row.id);
  }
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
