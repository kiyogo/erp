import { read, utils } from 'xlsx';

export interface ParsedSePayImportItemLine {
  line_number: number;
  line_type: number;
  item_code: string;
  item_name: string;
  name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  amount: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
}

export interface ParsedSePayImportInvoice {
  invoiceSeries: string;
  invoiceNumber: string;
  originalInvoiceRaw: string;
  originalInvoiceSeries: string;
  originalInvoiceNumber: string;
  referenceCode: string;
  templateCode: string;
  issuedDate: string;
  status: string;
  adjustmentType: string;
  cqtStatusText: string;
  cqtCode: string;
  buyer: {
    name: string;
    taxCode: string;
    address: string;
    email: string;
    phone: string;
    idNumber?: string;
    type: 'organization' | 'individual';
  };
  paymentMethod: string;
  subtotalAmount: number;
  vatRate: number;
  vatAmount: number;
  totalAmount: number;
  note: string;
  items: ParsedSePayImportItemLine[];
  sourceFormat: 'sepay_detail' | 'sepay_summary';
}

export interface ParsedSePayImportSummary {
  totalInvoices: number;
  totalRows: number;
  formatLabel: string;
  newCount: number;
  replacedCount: number;
  replacementChildCount: number;
  adjustedCount: number;
  withCqtCount: number;
  totalAmountSum: number;
  invoices: ParsedSePayImportInvoice[];
}

function cleanHeaderKey(key: unknown): string {
  return String(key || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function toFiniteNumber(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback;
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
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

function excelSerialToParts(serial: number): { date: string; time: string; hasTime: boolean } | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 100000) return null;
  const utcDays = Math.floor(serial - 25569);
  const d = new Date(utcDays * 86400 * 1000);
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const fracDay = serial - Math.floor(serial);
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

function parseSePayDate(dateValue: unknown, createdAtValue: unknown = ''): string {
  const parsePart = (raw: unknown): { date: string; time: string; hasTime: boolean } | null => {
    if (typeof raw === 'number') return excelSerialToParts(raw);
    const s = String(raw ?? '').trim();
    if (!s) return null;
    if (/^\d{5}(\.\d+)?$/.test(s)) return excelSerialToParts(Number(s));

    let m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) {
      return {
        date: `${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}`,
        time: `${m[1].padStart(2, '0')}:${m[2]}:${(m[3] || '00').padStart(2, '0')}`,
        hasTime: true,
      };
    }
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
    if (m) {
      return {
        date: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`,
        time: m[4] ? `${m[4].padStart(2, '0')}:${m[5]}:${(m[6] || '00').padStart(2, '0')}` : '00:00:00',
        hasTime: Boolean(m[4]),
      };
    }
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

function parseSePayVatRate(raw: unknown): number {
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

function parseOriginalInvoiceRef(raw: unknown): { series: string; number: string; raw: string } {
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

function mapSePayStatus(statusText: string, typeText: string, invoiceNumber: string): { status: string; adjustmentType: string } {
  const st = String(statusText || '').trim().toLowerCase();
  const tp = String(typeText || '').trim().toLowerCase();
  const hasNum = Boolean(invoiceNumber && invoiceNumber !== '0');

  if (st.includes('hủy') || st.includes('huỷ') || st.includes('cancel') || st.includes('void')) {
    return { status: 'cancelled', adjustmentType: '' };
  }
  if (tp.includes('bị thay thế')) return { status: 'replaced', adjustmentType: 'replace' };
  if (tp.includes('bị điều chỉnh')) return { status: 'adjusted', adjustmentType: 'adjust' };
  if (tp.includes('thay thế')) {
    return { status: hasNum || st.includes('ký') || st.includes('xuất') || st.includes('phát hành') ? 'issued' : 'processing', adjustmentType: 'replace' };
  }
  if (tp.includes('điều chỉnh')) {
    return { status: hasNum || st.includes('ký') || st.includes('xuất') || st.includes('phát hành') ? 'issued' : 'processing', adjustmentType: 'adjust' };
  }
  if (st.includes('chờ') || st.includes('đang xử lý') || st.includes('processing')) return { status: 'processing', adjustmentType: '' };
  if (st.includes('nháp') || st.includes('draft')) return { status: 'draft', adjustmentType: '' };
  if (st.includes('lỗi') || st.includes('thất bại') || st.includes('failed')) return { status: 'failed', adjustmentType: '' };
  if (hasNum || st.includes('ký') || st.includes('xuất') || st.includes('phát hành') || st.includes('issued')) return { status: 'issued', adjustmentType: '' };
  return { status: 'draft', adjustmentType: '' };
}

function parseCsvMatrix(csvText: string): unknown[][] {
  const text = String(csvText || '').replace(/^\uFEFF/, '');
  if (!text.trim()) return [];
  const firstLine = text.split(/\r?\n/)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount > semiCount
    ? '\t'
    : (semiCount > commaCount ? ';' : ',');

  const matrix: string[][] = [];
  let row: string[] = [];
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
  return matrix;
}

function matrixToRawObjects(matrix: unknown[][]): Record<string, unknown>[] {
  if (matrix.length < 2) return [];
  const headerIdx = matrix.findIndex((r) => Array.isArray(r) && r.some((c) => {
    const k = cleanHeaderKey(c);
    return k === 'số hóa đơn' || k === 'mã tham chiếu' || k === 'invoice_number' || k === 'reference_code';
  }));
  const resolvedIdx = headerIdx >= 0 ? headerIdx : 0;
  const headers = (matrix[resolvedIdx] || []).map((h) => String(h || '').replace(/^\uFEFF/, '').trim());
  const out: Record<string, unknown>[] = [];
  for (let r = resolvedIdx + 1; r < matrix.length; r += 1) {
    const cells = matrix[r] || [];
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c += 1) {
      if (headers[c]) obj[headers[c]] = cells[c] ?? '';
    }
    out.push(obj);
  }
  return out;
}

function getField(normRow: Record<string, unknown>, ...aliases: string[]): unknown {
  for (const a of aliases) {
    const val = normRow[cleanHeaderKey(a)];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return '';
}

function snapVatRate(rate: number): number {
  const candidates = [0, 5, 8, 10];
  let best = Math.round(rate);
  let bestDiff = 999;
  for (const c of candidates) {
    const diff = Math.abs(rate - c);
    if (diff < bestDiff && diff <= 0.65) {
      best = c;
      bestDiff = diff;
    }
  }
  return best;
}

export function parseSePayImportRawRows(rawRows: Record<string, unknown>[]): ParsedSePayImportSummary {
  const groups = new Map<string, ParsedSePayImportInvoice>();
  let hasDetailRows = false;
  let hasSummaryRows = false;

  for (const row of rawRows) {
    if (!row || typeof row !== 'object') continue;
    const normRow: Record<string, unknown> = {};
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
    if (isDetailRow) hasDetailRows = true;
    else hasSummaryRows = true;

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
      const { status, adjustmentType } = mapSePayStatus(statusText, typeText, invoiceNumber);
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

    const entry = groups.get(groupKey)!;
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
      if (entry.items.length === 1) entry.vatRate = lineTaxRate;
    } else {
      const subtotal = Math.round(toFiniteNumber(getField(normRow, 'Tổng tiền hàng', 'subtotal_amount'), 0));
      const vatAmount = Math.round(toFiniteNumber(getField(normRow, 'Tổng tiền thuế', 'vat_amount'), 0));
      const totalAmount = Math.round(toFiniteNumber(getField(normRow, 'Tổng thanh toán', 'total_amount'), subtotal + vatAmount));
      entry.subtotalAmount = subtotal > 0 ? subtotal : Math.max(0, totalAmount - vatAmount);
      entry.vatAmount = vatAmount;
      entry.totalAmount = totalAmount > 0 ? totalAmount : (entry.subtotalAmount + vatAmount);
      entry.vatRate = entry.subtotalAmount > 0 && vatAmount > 0
        ? snapVatRate((vatAmount / entry.subtotalAmount) * 100)
        : 0;
    }
  }

  const invoices = Array.from(groups.values());
  let newCount = 0;
  let replacedCount = 0;
  let replacementChildCount = 0;
  let adjustedCount = 0;
  let withCqtCount = 0;
  let totalAmountSum = 0;

  for (const inv of invoices) {
    if (inv.status === 'replaced') replacedCount += 1;
    else if (inv.status === 'adjusted') adjustedCount += 1;
    else if (inv.adjustmentType === 'replace' && inv.originalInvoiceNumber) replacementChildCount += 1;
    else newCount += 1;
    if (inv.cqtCode) withCqtCount += 1;
    totalAmountSum += Number(inv.totalAmount || 0);
  }

  const formatLabel = hasDetailRows && hasSummaryRows
    ? 'Chi tiết và Tổng hợp SePay'
    : (hasDetailRows ? 'Chi tiết HĐĐT SePay (33 cột)' : 'Tổng hợp HĐĐT SePay (23 cột)');

  return {
    totalInvoices: invoices.length,
    totalRows: rawRows.length,
    formatLabel,
    newCount,
    replacedCount,
    replacementChildCount,
    adjustedCount,
    withCqtCount,
    totalAmountSum,
    invoices,
  };
}

export async function parseSePayExportFile(file: File): Promise<ParsedSePayImportSummary> {
  const name = String(file.name || '').toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    const text = await file.text();
    const matrix = parseCsvMatrix(text);
    const objs = matrixToRawObjects(matrix);
    return parseSePayImportRawRows(objs);
  }
  const buf = await file.arrayBuffer();
  const wb = read(buf, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return parseSePayImportRawRows([]);
  const ws = wb.Sheets[sheetName];
  const matrix = utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  const objs = matrixToRawObjects(matrix);
  return parseSePayImportRawRows(objs);
}
