// Bộ phân tích tệp xuất hóa đơn điện tử từ SePay (cả mẫu Chi tiết 33 cột và Tổng hợp 23 cột).

function cleanHeaderKey(key) {
  return String(key || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function toFiniteNumber(raw, fallback = 0) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback;
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  // Loại bỏ ký tự tiền tệ, dấu % và dấu phân cách nghìn nếu là định dạng VN/US hợp lệ
  let cleaned = s.replace(/[\s₫đ%]/gi, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    cleaned = cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',') && !cleaned.includes('.')) {
    cleaned = cleaned.replace(',', '.');
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function excelSerialToIsoDate(serial) {
  const num = Number(serial);
  if (!Number.isFinite(num) || num < 20000 || num > 100000) return null;
  const utcDays = Math.floor(num - 25569);
  const utcMs = utcDays * 86400 * 1000;
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const fracDay = num - Math.floor(num);
  let hh = 0;
  let mi = 0;
  let ss = 0;
  if (fracDay > 0) {
    const totalSec = Math.round(fracDay * 86400);
    hh = Math.floor(totalSec / 3600) % 24;
    mi = Math.floor((totalSec % 3600) / 60);
    ss = totalSec % 60;
  }
  return {
    date: `${yyyy}-${mm}-${dd}`,
    time: `${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}:${String(ss).padStart(2, '0')}`,
    hasTime: fracDay > 0,
  };
}

export function parseSePayDate(dateValue, createdAtValue = '') {
  const parsePart = (raw) => {
    if (typeof raw === 'number') return excelSerialToIsoDate(raw);
    const s = String(raw ?? '').trim();
    if (!s) return null;
    if (/^\d{5}(\.\d+)?$/.test(s)) return excelSerialToIsoDate(Number(s));

    // HH:mm:ss DD/MM/YYYY
    let m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) {
      return {
        date: `${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}`,
        time: `${m[1].padStart(2, '0')}:${m[2]}:${(m[3] || '00').padStart(2, '0')}`,
        hasTime: true,
      };
    }
    // DD/MM/YYYY HH:mm:ss
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
    if (m) {
      return {
        date: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`,
        time: m[4] ? `${m[4].padStart(2, '0')}:${m[5]}:${(m[6] || '00').padStart(2, '0')}` : '00:00:00',
        hasTime: Boolean(m[4]),
      };
    }
    // YYYY-MM-DD HH:mm:ss or YYYY-MM-DDTHH:mm:ss
    m = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (m) {
      return {
        date: `${m[1]}-${m[2]}-${m[3]}`,
        time: m[4] ? `${m[4]}:${m[5]}:${m[6] || '00'}` : '00:00:00',
        hasTime: Boolean(m[4]),
      };
    }
    return null;
  };

  const main = parsePart(dateValue);
  const created = parsePart(createdAtValue);
  if (main) {
    if (!main.hasTime && created && created.hasTime && created.date === main.date) {
      return `${main.date} ${created.time}`;
    }
    return `${main.date} ${main.time}`;
  }
  if (created) return `${created.date} ${created.time}`;
  return '';
}

export function parseSePayVatRate(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return 0;
    if (raw > 0 && raw < 1) return Math.round(raw * 100);
    return Math.round(raw);
  }
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s || s === 'KCT' || s === 'KKKNT' || s.includes('KHÔNG')) return 0;
  const n = toFiniteNumber(s, 0);
  if (n > 0 && n < 1 && !s.includes('%')) return Math.round(n * 100);
  return Math.round(n);
}

export function parseOriginalInvoiceRef(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return { series: '', number: '', raw: '' };
  let m = /^([CK]\d{2}[A-Za-z]{3})[-/\s]?(\d+)$/i.exec(clean);
  if (m) return { series: m[1].toUpperCase(), number: String(Number(m[2])), raw: clean };
  m = /^([A-Za-z][A-Za-z0-9_]{1,9}?)[-/\s](\d+)$/i.exec(clean);
  if (m) return { series: m[1].toUpperCase(), number: String(Number(m[2])), raw: clean };
  m = /^([A-Za-z]+\d{2}[A-Za-z]+)(\d+)$/i.exec(clean);
  if (m) return { series: m[1].toUpperCase(), number: String(Number(m[2])), raw: clean };
  m = /^(\d+)$/.exec(clean);
  if (m) return { series: '', number: String(Number(m[1])), raw: clean };
  return { series: '', number: clean, raw: clean };
}

export function mapSePayImportStatus(statusText, typeText, invoiceNumber = '') {
  const st = String(statusText || '').trim().toLowerCase();
  const tp = String(typeText || '').trim().toLowerCase();
  const hasNum = Boolean(String(invoiceNumber || '').trim() && String(invoiceNumber).trim() !== '0');

  if (st.includes('hủy') || st.includes('huỷ') || st.includes('cancel') || st.includes('void')) {
    return { status: 'cancelled', adjustmentType: '' };
  }
  if (tp.includes('bị thay thế')) {
    return { status: 'replaced', adjustmentType: 'replace' };
  }
  if (tp.includes('bị điều chỉnh')) {
    return { status: 'adjusted', adjustmentType: 'adjust' };
  }
  if (tp.includes('thay thế')) {
    return { status: hasNum || st.includes('ký') || st.includes('xuất') || st.includes('phát hành') ? 'issued' : 'processing', adjustmentType: 'replace' };
  }
  if (tp.includes('điều chỉnh')) {
    return { status: hasNum || st.includes('ký') || st.includes('xuất') || st.includes('phát hành') ? 'issued' : 'processing', adjustmentType: 'adjust' };
  }
  if (st.includes('chờ') || st.includes('đang xử lý') || st.includes('processing')) {
    return { status: 'processing', adjustmentType: '' };
  }
  if (st.includes('nháp') || st.includes('draft')) {
    return { status: 'draft', adjustmentType: '' };
  }
  if (st.includes('lỗi') || st.includes('thất bại') || st.includes('failed')) {
    return { status: 'failed', adjustmentType: '' };
  }
  if (hasNum || st.includes('ký') || st.includes('xuất') || st.includes('phát hành') || st.includes('issued')) {
    return { status: 'issued', adjustmentType: '' };
  }
  return { status: 'draft', adjustmentType: '' };
}

export function parseCsvRecords(csvText) {
  const text = String(csvText || '').replace(/^\uFEFF/, '');
  if (!text.trim()) return [];

  // Tự động phát hiện dấu phân cách từ dòng đầu tiên
  const firstLine = text.split(/\r?\n/)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount > semiCount
    ? '\t'
    : (semiCount > commaCount ? ';' : ',');

  const matrix = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((v) => String(v).trim() !== '')) matrix.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((v) => String(v).trim() !== '')) matrix.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((v) => String(v).trim() !== '')) matrix.push(row);
  }

  if (matrix.length < 2) return [];
  const headerIdx = matrix.findIndex((r) => r.some((c) => {
    const k = cleanHeaderKey(c);
    return k === 'số hóa đơn' || k === 'mã tham chiếu' || k === 'invoice_number' || k === 'reference_code';
  }));
  const resolvedHeaderIdx = headerIdx >= 0 ? headerIdx : 0;
  const headers = matrix[resolvedHeaderIdx].map((h) => String(h || '').replace(/^\uFEFF/, '').trim());
  const out = [];
  for (let r = resolvedHeaderIdx + 1; r < matrix.length; r += 1) {
    const cells = matrix[r];
    const obj = {};
    for (let c = 0; c < headers.length; c += 1) {
      if (headers[c]) obj[headers[c]] = cells[c] ?? '';
    }
    out.push(obj);
  }
  return out;
}

function getField(normRow, ...aliases) {
  for (const a of aliases) {
    const val = normRow[cleanHeaderKey(a)];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return '';
}

function snapStandardVnVatRate(computedRate) {
  const candidates = [0, 5, 8, 10];
  let best = Math.round(computedRate);
  let bestDiff = 999;
  for (const c of candidates) {
    const diff = Math.abs(computedRate - c);
    if (diff < bestDiff && diff <= 0.65) {
      best = c;
      bestDiff = diff;
    }
  }
  return best;
}

export function normalizeSePayImportPayload(payload = {}) {
  if (Array.isArray(payload.items) && payload.items.length > 0 && payload.items[0]?.referenceCode) {
    return payload.items
      .filter((it) => it && (it.referenceCode || it.invoiceNumber))
      .map((it) => ({
        invoiceSeries: String(it.invoiceSeries || '').trim(),
        invoiceNumber: String(it.invoiceNumber || '').trim(),
        originalInvoiceRaw: String(it.originalInvoiceRaw || '').trim(),
        originalInvoiceSeries: String(it.originalInvoiceSeries || '').trim(),
        originalInvoiceNumber: String(it.originalInvoiceNumber || '').trim(),
        referenceCode: String(it.referenceCode || '').trim(),
        templateCode: String(it.templateCode || '1').trim(),
        issuedDate: String(it.issuedDate || '').trim(),
        status: String(it.status || 'issued').trim(),
        adjustmentType: String(it.adjustmentType || '').trim(),
        cqtStatusText: String(it.cqtStatusText || '').trim(),
        cqtCode: String(it.cqtCode || '').trim(),
        buyer: it.buyer && typeof it.buyer === 'object' ? it.buyer : { name: 'Bán cho người tiêu dùng', type: 'individual' },
        paymentMethod: String(it.paymentMethod || 'TM/CK').trim(),
        subtotalAmount: Math.round(Number(it.subtotalAmount || 0)),
        vatRate: Number(it.vatRate || 0),
        vatAmount: Math.round(Number(it.vatAmount || 0)),
        totalAmount: Math.round(Number(it.totalAmount || 0)),
        note: String(it.note || '').trim(),
        items: Array.isArray(it.items) ? it.items : [],
        sourceFormat: String(it.sourceFormat || 'normalized'),
      }));
  }

  let rawRows = Array.isArray(payload.rows) ? payload.rows : [];
  if (!rawRows.length && typeof payload.csvText === 'string' && payload.csvText.trim()) {
    rawRows = parseCsvRecords(payload.csvText);
  }
  if (!rawRows.length) return [];

  const groups = new Map();

  for (const row of rawRows) {
    if (!row || typeof row !== 'object') continue;
    const normRow = {};
    for (const [k, v] of Object.entries(row)) {
      normRow[cleanHeaderKey(k)] = v;
    }

    const invoiceSeries = String(getField(normRow, 'Ký hiệu', 'invoice_series')).trim();
    const invoiceNumberRaw = String(getField(normRow, 'Số hóa đơn', 'invoice_number')).trim();
    const invoiceNumber = invoiceNumberRaw === '0' ? '' : invoiceNumberRaw;
    const rawRef = String(getField(normRow, 'Mã tham chiếu', 'reference_code')).trim();
    if (!rawRef && !invoiceNumber) continue;

    const referenceCode = rawRef || `SEPAY-${invoiceSeries || 'HD'}-${invoiceNumber}`;
    const groupKey = rawRef || `${invoiceSeries}|${invoiceNumber}`;

    const isDetailRow = Boolean(
      normRow[cleanHeaderKey('Tên hàng hóa')] !== undefined
      || normRow[cleanHeaderKey('Mã hàng hóa')] !== undefined
      || normRow[cleanHeaderKey('Đơn giá')] !== undefined
      || normRow[cleanHeaderKey('Tiền trước CK')] !== undefined
      || normRow[cleanHeaderKey('Tổng tiền (có thuế)')] !== undefined,
    );

    if (!groups.has(groupKey)) {
      const originalRaw = String(getField(normRow, 'Hóa đơn gốc', 'original_invoice')).trim();
      const origParsed = parseOriginalInvoiceRef(originalRaw);
      const templateCode = String(getField(normRow, 'Mẫu hóa đơn', 'template_code') || '1').trim();
      const issuedDate = parseSePayDate(
        getField(normRow, 'Ngày hóa đơn', 'issued_date'),
        getField(normRow, 'Ngày tạo', 'created_at'),
      );
      const statusText = String(getField(normRow, 'Trạng thái', 'status')).trim();
      const typeText = String(getField(normRow, 'Loại hóa đơn', 'invoice_type')).trim();
      const { status, adjustmentType } = mapSePayImportStatus(statusText, typeText, invoiceNumber);
      const cqtStatusText = String(getField(normRow, 'Trạng thái CQT', 'cqt_status')).trim();
      const cqtCode = String(getField(normRow, 'Mã CQT', 'cqt_code', 'mccqt')).trim();

      const customerName = String(getField(normRow, 'Tên khách hàng', 'buyer_name') || 'Bán cho người tiêu dùng').trim();
      const address = String(getField(normRow, 'Địa chỉ', 'address')).trim();
      const taxCode = String(getField(normRow, 'Mã số thuế', 'tax_code')).trim();
      const idNumber = String(getField(normRow, 'Số CCCD', 'cccd', 'id_number')).trim();
      const email = String(getField(normRow, 'Email', 'email')).trim();
      const phone = String(getField(normRow, 'SĐT', 'Số điện thoại', 'phone')).trim();
      const paymentMethod = String(getField(normRow, 'Hình thức TT', 'payment_method') || 'TM/CK').trim();
      const note = String(getField(normRow, 'Ghi chú', 'note')).trim();

      groups.set(groupKey, {
        invoiceSeries,
        invoiceNumber,
        originalInvoiceRaw: origParsed.raw,
        originalInvoiceSeries: origParsed.series,
        originalInvoiceNumber: origParsed.number,
        referenceCode,
        templateCode,
        issuedDate,
        status,
        adjustmentType,
        cqtStatusText,
        cqtCode,
        buyer: {
          name: customerName,
          taxCode,
          address,
          email,
          phone,
          ...(idNumber ? { idNumber } : {}),
          type: taxCode ? 'organization' : 'individual',
        },
        paymentMethod,
        subtotalAmount: 0,
        vatRate: 0,
        vatAmount: 0,
        totalAmount: 0,
        note,
        items: [],
        sourceFormat: isDetailRow ? 'sepay_detail' : 'sepay_summary',
      });
    }

    const entry = groups.get(groupKey);
    if (isDetailRow) {
      const itemName = String(getField(normRow, 'Tên hàng hóa', 'item_name') || 'Hàng hóa, dịch vụ').trim();
      const itemCode = String(getField(normRow, 'Mã hàng hóa', 'item_code') || `DV${entry.items.length + 1}`).trim();
      const unit = String(getField(normRow, 'Đơn vị tính', 'unit') || 'Lần').trim();
      const quantity = toFiniteNumber(getField(normRow, 'Số lượng', 'quantity'), 1) || 1;
      const unitPrice = Math.round(toFiniteNumber(getField(normRow, 'Đơn giá', 'unit_price'), 0));
      const preDiscount = toFiniteNumber(getField(normRow, 'Tiền trước CK'), 0);
      const discountAmt = toFiniteNumber(getField(normRow, 'Tiền chiết khấu'), 0);
      const afterDiscountCol = toFiniteNumber(getField(normRow, 'Thành tiền'), 0);
      const lineTotal = Math.round(toFiniteNumber(getField(normRow, 'Tổng tiền (có thuế)'), 0));
      const lineTax = Math.round(toFiniteNumber(getField(normRow, 'Tiền thuế'), 0));
      const lineTaxRate = parseSePayVatRate(getField(normRow, 'Thuế suất (%)', 'Thuế suất', 'tax_rate'));
      const lineSubtotal = Math.round(
        afterDiscountCol > 0
          ? afterDiscountCol
          : (preDiscount > 0 ? Math.max(0, preDiscount - discountAmt) : Math.max(0, lineTotal - lineTax)),
      );
      const finalLineTotal = lineTotal > 0 ? lineTotal : (lineSubtotal + lineTax);

      entry.items.push({
        line_number: entry.items.length + 1,
        line_type: 1,
        item_code: itemCode,
        item_name: itemName,
        name: itemName,
        unit,
        quantity,
        unit_price: unitPrice || lineSubtotal,
        amount: lineSubtotal,
        tax_rate: lineTaxRate,
        tax_amount: lineTax,
        total_amount: finalLineTotal,
      });
      entry.subtotalAmount += lineSubtotal;
      entry.vatAmount += lineTax;
      entry.totalAmount += finalLineTotal;
      if (entry.items.length === 1) {
        entry.vatRate = lineTaxRate;
      }
    } else {
      const subtotal = Math.round(toFiniteNumber(getField(normRow, 'Tổng tiền hàng', 'subtotal_amount'), 0));
      const vatAmount = Math.round(toFiniteNumber(getField(normRow, 'Tổng tiền thuế', 'vat_amount'), 0));
      const totalAmount = Math.round(toFiniteNumber(getField(normRow, 'Tổng thanh toán', 'total_amount'), subtotal + vatAmount));
      entry.subtotalAmount = subtotal > 0 ? subtotal : Math.max(0, totalAmount - vatAmount);
      entry.vatAmount = vatAmount;
      entry.totalAmount = totalAmount > 0 ? totalAmount : (entry.subtotalAmount + vatAmount);
      if (entry.subtotalAmount > 0 && vatAmount > 0) {
        entry.vatRate = snapStandardVnVatRate((vatAmount / entry.subtotalAmount) * 100);
      } else {
        entry.vatRate = 0;
      }
    }
  }

  return Array.from(groups.values());
}
