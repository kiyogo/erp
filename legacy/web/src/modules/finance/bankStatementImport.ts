import { read, SSF, utils } from 'xlsx';

export type ImportedBankStatementLine = {
  key: string;
  rowNumber: number;
  transactionDate: string;
  transactionDateTime?: string;
  valueDate: string;
  direction: 'Thu' | 'Chi';
  amount: number;
  balance?: number;
  description: string;
  counterparty: string;
  counterpartyAccount: string;
  reference: string;
  transactionId: string;
  currency: string;
  duplicate: boolean;
};

const HEADER_ALIASES = {
  transactionDate: [
    'date', 'transactiondate', 'bookingdate', 'postingdate', 'createdat', 'createddate', 'time', 'datetime', 'transdate', 'txdate',
    'ngay', 'ngaygiaodich', 'ngayhachtoan', 'ngaytao', 'ngaythuchien', 'ngaylap', 'thoigian', 'thoigiangiaodich', 'ngaygio',
  ],
  valueDate: ['valuedate', 'settlementdate', 'ngaygiatri'],
  description: [
    'description', 'transactiondescription', 'details', 'narrative', 'memo', 'remark', 'remarks', 'content', 'note', 'notes',
    'noidung', 'diengiai', 'noidunggiaodich', 'noidungck', 'noidungchuyenkhoan', 'chitiet', 'mota', 'ghichu',
  ],
  debit: ['debit', 'debitamount', 'withdrawal', 'withdrawals', 'moneyout', 'sotienchi', 'tienchi', 'no', 'phatsinhno', 'ghino', 'rutra', 'chira'],
  credit: ['credit', 'creditamount', 'deposit', 'deposits', 'moneyin', 'sotienthu', 'tienthu', 'co', 'phatsinhco', 'ghico', 'nopvao', 'thuvao'],
  amount: ['amount', 'transactionamount', 'value', 'sotien', 'giatri', 'sotiengiaodich', 'sotiennhan', 'thucnhan', 'tongtien', 'thanhtien'],
  balance: ['balance', 'runningbalance', 'closingbalance', 'sodu', 'sodudu', 'sosau', 'saugiaodich'],
  counterparty: [
    'counterparty', 'beneficiary', 'payer', 'payee', 'tennguoinop', 'tennguoinhan', 'doitac',
    'donvithuhuong', 'donvichuyen', 'donvithuhuongdonvichuyen', 'taikhoandoiung', 'tendoitac', 'khachhang', 'mang', 'nhamang', 'telco',
  ],
  counterpartyAccount: ['counterpartyaccount', 'accountnumber', 'sotaikhoandoitac', 'stkdoitac'],
  reference: [
    'reference', 'referencenumber', 'ref', 'transactionreference', 'machungtu', 'magiayto', 'mathamchieu',
    'requestid', 'buttoan', 'sobuttoan', 'sothamchieu', 'soct', 'orderid',
  ],
  transactionId: ['transactionid', 'transactionno', 'transactionnumber', 'machuyenkhoan', 'magiaodich', 'sogiaodich', 'requestid', 'buttoan', 'sobuttoan', 'transid', 'txid'],
  serial: ['serial', 'soserial', 'seri'],
  network: ['mang', 'nhamang', 'telco'],
  declaredAmount: ['tonggui', 'menhgia', 'menhgiagui'],
  actualAmount: ['tongthuc', 'menhgiathuc'],
  fee: ['phi', 'chietkhau'],
  penalty: ['phat'],
  status: ['trangthai', 'status'],
} as const;

const normalizeHeader = (value: unknown) => String(value ?? '')
  .replace(/[đĐ]/g, 'd')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function parseAmount(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
  let text = String(value).trim().replace(/[−–]/g, '-');
  const negative = /^\(.*\)$/.test(text) || text.startsWith('-') || text.endsWith('-');
  text = text.replace(/[()]/g, '').replace(/\s/g, '').replace(/[^\d.,+-]/g, '').replace(/^[+-]|[+-]$/g, '');
  if (!text) return 0;
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  const lastSeparator = Math.max(comma, dot);
  const trailingDigits = lastSeparator < 0 ? 0 : text.length - lastSeparator - 1;
  const hasDecimal = lastSeparator >= 0 && trailingDigits > 0 && trailingDigits <= 2;
  if (hasDecimal) {
    const decimal = text[lastSeparator];
    text = text.slice(0, lastSeparator).replace(/[.,]/g, '') + '.' + text.slice(lastSeparator + 1);
    if (!decimal) return 0;
  } else {
    text = text.replace(/[.,]/g, '');
  }
  const amount = Number(text);
  return Number.isFinite(amount) ? Math.round(Math.abs(amount) * 100) / 100 * (negative ? -1 : 1) : 0;
}

function parseStatementDateTime(value: unknown): { date: string; dateTime: string } {
  let year: number, month: number, day: number;
  let hour: number | null = null;
  let minute: number | null = null;
  let second: number | null = null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    year = value.getFullYear(); month = value.getMonth() + 1; day = value.getDate();
    hour = value.getHours(); minute = value.getMinutes(); second = value.getSeconds();
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    const parts = SSF.parse_date_code(value);
    if (!parts) return { date: '', dateTime: '' };
    year = parts.y; month = parts.m; day = parts.d;
    hour = parts.H ?? null; minute = parts.M ?? null; second = parts.S ?? null;
  } else {
    const text = String(value ?? '').trim();
    let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[\sT]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(text);
    if (match) {
      year = Number(match[1]); month = Number(match[2]); day = Number(match[3]);
      if (match[4] !== undefined) { hour = Number(match[4]); minute = Number(match[5] || 0); second = Number(match[6] || 0); }
    } else {
      match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[\sT]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(text);
      if (!match) return { date: '', dateTime: '' };
      day = Number(match[1]); month = Number(match[2]); year = Number(match[3]);
      if (match[4] !== undefined) { hour = Number(match[4]); minute = Number(match[5] || 0); second = Number(match[6] || 0); }
    }
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return { date: '', dateTime: '' };
  const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (hour !== null && hour >= 0 && hour <= 23 && minute !== null && minute >= 0 && minute <= 59) {
    const sec = second !== null && second >= 0 && second <= 59 ? second : 0;
    return {
      date,
      dateTime: `${date} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(sec).padStart(2, '0')}`,
    };
  }
  return { date, dateTime: date };
}

function isoDate(value: unknown): string {
  return parseStatementDateTime(value).date;
}

function isSummaryOrFooterRow(row: unknown[], rows: unknown[][], rowIndex: number, dateCol: number, hasParsedLines: boolean): boolean {
  const normalizedCells = row.map((v) => String(v ?? '')
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()).filter(Boolean);
  const joined = normalizedCells.join(' | ');
  if (/(^|[\s|/])(tong tien|tong cong|cong phat sinh|tong phat sinh|total|sub\s*total|so du dau ky|opening balance|so du cuoi ky|closing balance|chung tu nay duoc xuat tu dong|this document is automatically|nguoi lap bieu|ke toan truong|xac nhan cua ngan hang)([\s|:/]|$)/i.test(joined)) {
    return true;
  }
  if (!hasParsedLines) return false;
  const headerCell = normalizeHeader(row[dateCol]);
  if ((HEADER_ALIASES.transactionDate as readonly string[]).includes(headerCell)) return true;
  return !rows.slice(rowIndex + 1).some((laterRow) => Boolean(isoDate(laterRow?.[dateCol])));
}

function headerColumns(values: unknown[]) {
  const normalized = values.map(normalizeHeader);
  const columns: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    let index = -1;
    for (const alias of aliases as readonly string[]) {
      const matchIndex = normalized.findIndex(value => value === alias);
      if (matchIndex >= 0) {
        index = matchIndex;
        break;
      }
    }
    if (index >= 0) columns[field] = index;
  }
  return columns;
}

export function parseBankStatementRows(rows: unknown[][]): ImportedBankStatementLine[] {
  const headerIndex = rows.slice(0, 20).findIndex(row => {
    const columns = headerColumns(row);
    return columns.transactionDate !== undefined && (columns.amount !== undefined || columns.debit !== undefined || columns.credit !== undefined);
  });
  if (headerIndex < 0) throw new Error('Không nhận diện được cột ngày và số tiền. Tệp cần có hàng tiêu đề ngày giao dịch cùng số tiền, tiền thu hoặc tiền chi.');
  const columns = headerColumns(rows[headerIndex]);
  const amountColumn = columns.amount;
  const useSplitAmounts = columns.debit !== undefined || columns.credit !== undefined;
  if (useSplitAmounts && columns.debit === undefined && columns.credit === undefined) throw new Error('Thiếu cột tiền thu hoặc tiền chi trong sao kê.');
  const lines: ImportedBankStatementLine[] = [];
  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] || [];
    if (!row.some(value => String(value ?? '').trim())) continue;
    const { date: transactionDate, dateTime: transactionDateTime } = parseStatementDateTime(row[columns.transactionDate]);
    if (!transactionDate) {
      if (isSummaryOrFooterRow(row, rows, index, columns.transactionDate, lines.length > 0)) continue;
      throw new Error(`Dòng ${index + 1}: ngày giao dịch hoặc số tiền không hợp lệ.`);
    }
    const valueDate = columns.valueDate === undefined ? '' : isoDate(row[columns.valueDate]);
    const debit = columns.debit === undefined ? 0 : parseAmount(row[columns.debit]);
    const credit = columns.credit === undefined ? 0 : parseAmount(row[columns.credit]);
    if (debit < 0 || credit < 0 || (debit > 0 && credit > 0)) throw new Error(`Dòng ${index + 1}: số tiền thu/chi không hợp lệ hoặc cùng có giá trị.`);
    const rawAmount = useSplitAmounts ? (credit > 0 ? credit : debit) : parseAmount(row[amountColumn!]);
    if (rawAmount === 0) continue;
    if (!useSplitAmounts && amountColumn === undefined) throw new Error('Thiếu cột số tiền.');
    let description = columns.description === undefined ? '' : String(row[columns.description] ?? '').trim();
    const reference = columns.reference === undefined ? '' : String(row[columns.reference] ?? '').trim();
    const transactionId = columns.transactionId === undefined ? '' : String(row[columns.transactionId] ?? '').trim();
    if (!description && (columns.network !== undefined || columns.serial !== undefined || columns.declaredAmount !== undefined)) {
      const parts: string[] = [];
      const network = columns.network !== undefined ? String(row[columns.network] ?? '').trim() : '';
      const serial = columns.serial !== undefined ? String(row[columns.serial] ?? '').trim() : '';
      const actualVal = columns.actualAmount !== undefined ? parseAmount(row[columns.actualAmount]) : 0;
      const declaredVal = columns.declaredAmount !== undefined ? parseAmount(row[columns.declaredAmount]) : 0;
      const feeVal = columns.fee !== undefined ? String(row[columns.fee] ?? '').trim() : '';
      const penaltyVal = columns.penalty !== undefined ? parseAmount(row[columns.penalty]) : 0;
      const statusVal = columns.status !== undefined ? String(row[columns.status] ?? '').trim() : '';
      parts.push(network ? `Nạp thẻ ${network}` : 'Giao dịch trung gian');
      if (actualVal > 0 || declaredVal > 0) {
        parts.push(`Mệnh giá ${(Number((actualVal || declaredVal)) || 0).toLocaleString('vi-VN')} đ`);
      }
      if (feeVal) parts.push(`Phí ${feeVal}%`);
      if (penaltyVal > 0 || statusVal === '2') parts.push(`Sai mệnh giá (phạt ${penaltyVal || 50}%)`);
      if (serial) parts.push(`Serial ${serial}`);
      if (reference) parts.push(`Mã ${reference}`);
      description = parts.join(' - ');
    }
    const direction = useSplitAmounts ? (credit > 0 ? 'Thu' : 'Chi') : (rawAmount < 0 ? 'Chi' : 'Thu');
    lines.push({
      key: `line-${index + 1}`, rowNumber: index + 1, transactionDate,
      ...(transactionDateTime && transactionDateTime !== transactionDate ? { transactionDateTime } : {}),
      valueDate,
      direction, amount: Math.abs(rawAmount),
      balance: columns.balance === undefined || row[columns.balance] === '' ? undefined : parseAmount(row[columns.balance]),
      description, counterparty: columns.counterparty === undefined ? '' : String(row[columns.counterparty] ?? '').trim(),
      counterpartyAccount: columns.counterpartyAccount === undefined ? '' : String(row[columns.counterpartyAccount] ?? '').trim(),
      reference, transactionId, currency: 'VND', duplicate: false,
    });
    if (lines.length > 5000) throw new Error('Tệp vượt quá giới hạn 5.000 giao dịch cho mỗi lần nhập.');
  }
  if (!lines.length) throw new Error('Không tìm thấy dòng giao dịch hợp lệ trong tệp.');
  return lines;
}

export function bankStatementLineFingerprint(line: Pick<ImportedBankStatementLine, 'transactionDate' | 'direction' | 'amount' | 'balance' | 'description' | 'reference' | 'transactionId'>): string {
  const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('vi-VN').replace(/\s+/g, ' ');
  return [normalize(line.transactionId), line.transactionDate, line.direction, Number(line.amount).toFixed(2),
    line.balance === undefined ? '' : Number(line.balance).toFixed(2), normalize(line.reference), normalize(line.description)].join('|');
}

export function extractBankStatementSummary(rows: unknown[][], lines: ImportedBankStatementLine[]): { openingBalance?: number; closingBalance?: number } {
  let openingBalance: number | undefined;
  let closingBalance: number | undefined;
  for (const row of rows) {
    for (const cell of row) {
      const raw = String(cell ?? '');
      if (!raw.trim()) continue;
      const ascii = raw.replace(/[đĐ]/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (openingBalance === undefined && /(?:so du dau ky|opening balance)/i.test(ascii)) {
        const m = /(?:so du dau ky|opening balance)[^0-9-]*(-?[0-9][0-9.,]*)/i.exec(ascii);
        if (m) openingBalance = parseAmount(m[1]);
      }
      if (closingBalance === undefined && /(?:so du cuoi ky|closing balance)/i.test(ascii)) {
        const m = /(?:so du cuoi ky|closing balance)[^0-9-]*(-?[0-9][0-9.,]*)/i.exec(ascii);
        if (m) closingBalance = parseAmount(m[1]);
      }
    }
  }
  if (closingBalance === undefined && lines.length > 0) {
    const datedLines = lines.filter((l) => l.balance !== undefined);
    if (datedLines.length > 0) {
      const firstKey = datedLines[0].transactionDateTime || datedLines[0].transactionDate;
      const lastKey = datedLines[datedLines.length - 1].transactionDateTime || datedLines[datedLines.length - 1].transactionDate;
      closingBalance = firstKey > lastKey ? datedLines[0].balance : datedLines[datedLines.length - 1].balance;
    }
  }
  return { openingBalance, closingBalance };
}

export async function parseBankStatementFile(file: File): Promise<{
  lines: ImportedBankStatementLine[];
  fileHash: string;
  openingBalance?: number;
  closingBalance?: number;
}> {
  if (!/\.(csv|xlsx|xls)$/i.test(file.name)) throw new Error('Chỉ hỗ trợ tệp CSV, XLSX hoặc XLS.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Tệp sao kê vượt quá giới hạn 5 MB.');
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const fileHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  let workbook;
  if (/\.csv$/i.test(file.name)) {
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '');
    workbook = decoded.includes('\uFFFD')
      ? read(bytes, { type: 'array', cellDates: true, raw: true })
      : read(decoded, { type: 'string', cellDates: true, raw: true });
  } else {
    workbook = read(bytes, { type: 'array', cellDates: true, raw: true });
  }
  if (!workbook.SheetNames.length) throw new Error('Tệp không có trang tính dữ liệu.');
  let lastError: unknown;
  for (const sheetName of workbook.SheetNames) {
    const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, raw: true, defval: '' });
    try {
      const lines = parseBankStatementRows(rows);
      const summary = extractBankStatementSummary(rows, lines);
      return { lines, fileHash, ...summary };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Không tìm thấy trang tính có dữ liệu sao kê hợp lệ.');
}

export interface StatementImportErrorRow {
  key: string;
  rowNumber: number;
  error: string;
  transactionDate: string;
  direction: 'Thu' | 'Chi';
  amount: string;
  description: string;
  counterparty: string;
  reference: string;
}

export function parseBankStatementRowsResilient(rows: unknown[][]): {
  lines: ImportedBankStatementLine[];
  errorRows: StatementImportErrorRow[];
} {
  const headerIndex = rows.slice(0, 20).findIndex((row) => {
    const columns = headerColumns(row);
    return columns.transactionDate !== undefined && (columns.amount !== undefined || columns.debit !== undefined || columns.credit !== undefined);
  });
  if (headerIndex < 0) {
    throw new Error('Không nhận diện được cột ngày và số tiền. Tệp cần có hàng tiêu đề ngày giao dịch cùng số tiền, tiền thu hoặc tiền chi.');
  }
  const columns = headerColumns(rows[headerIndex]);
  const amountColumn = columns.amount;
  const useSplitAmounts = columns.debit !== undefined || columns.credit !== undefined;
  const lines: ImportedBankStatementLine[] = [];
  const errorRows: StatementImportErrorRow[] = [];

  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] || [];
    if (!row.some((value) => String(value ?? '').trim())) continue;
    const { date: transactionDate, dateTime: transactionDateTime } = parseStatementDateTime(row[columns.transactionDate]);
    const description = columns.description === undefined ? '' : String(row[columns.description] ?? '').trim();
    const reference = columns.reference === undefined ? '' : String(row[columns.reference] ?? '').trim();
    const counterparty = columns.counterparty === undefined ? '' : String(row[columns.counterparty] ?? '').trim();
    const transactionId = columns.transactionId === undefined ? '' : String(row[columns.transactionId] ?? '').trim();

    if (!transactionDate) {
      if (isSummaryOrFooterRow(row, rows, index, columns.transactionDate, lines.length > 0)) continue;
      const rawAmt = useSplitAmounts
        ? (parseAmount(row[columns.credit!]) || parseAmount(row[columns.debit!]))
        : parseAmount(row[amountColumn!]);
      errorRows.push({
        key: `err-${index + 1}`,
        rowNumber: index + 1,
        error: 'Ngày giao dịch không đúng định dạng.',
        transactionDate: String(row[columns.transactionDate] ?? '').trim(),
        direction: rawAmt < 0 ? 'Chi' : 'Thu',
        amount: rawAmt ? String(Math.abs(rawAmt)) : '',
        description,
        counterparty,
        reference,
      });
      continue;
    }

    const debit = columns.debit === undefined ? 0 : parseAmount(row[columns.debit]);
    const credit = columns.credit === undefined ? 0 : parseAmount(row[columns.credit]);
    if (debit < 0 || credit < 0 || (debit > 0 && credit > 0)) {
      errorRows.push({
        key: `err-${index + 1}`,
        rowNumber: index + 1,
        error: 'Số tiền thu, chi không hợp lệ hoặc cùng có giá trị.',
        transactionDate,
        direction: credit >= debit ? 'Thu' : 'Chi',
        amount: String(Math.max(Math.abs(credit), Math.abs(debit))),
        description,
        counterparty,
        reference,
      });
      continue;
    }

    const rawAmount = useSplitAmounts ? (credit > 0 ? credit : debit) : parseAmount(row[amountColumn!]);
    if (rawAmount === 0) continue;

    const valueDate = columns.valueDate === undefined ? '' : isoDate(row[columns.valueDate]);
    const direction = useSplitAmounts ? (credit > 0 ? 'Thu' : 'Chi') : (rawAmount < 0 ? 'Chi' : 'Thu');
    lines.push({
      key: `line-${index + 1}`,
      rowNumber: index + 1,
      transactionDate,
      ...(transactionDateTime && transactionDateTime !== transactionDate ? { transactionDateTime } : {}),
      valueDate,
      direction,
      amount: Math.abs(rawAmount),
      balance: columns.balance === undefined || row[columns.balance] === '' ? undefined : parseAmount(row[columns.balance]),
      description,
      counterparty,
      counterpartyAccount: columns.counterpartyAccount === undefined ? '' : String(row[columns.counterpartyAccount] ?? '').trim(),
      reference,
      transactionId,
      currency: 'VND',
      duplicate: false,
    });
    if (lines.length > 5000) throw new Error('Tệp vượt quá giới hạn 5.000 giao dịch cho mỗi lần nhập.');
  }
  if (!lines.length && !errorRows.length) throw new Error('Không tìm thấy dòng giao dịch hợp lệ trong tệp.');
  return { lines, errorRows };
}

export async function parseBankStatementFileWithErrors(file: File): Promise<{
  lines: ImportedBankStatementLine[];
  errorRows: StatementImportErrorRow[];
  fileHash: string;
  openingBalance?: number;
  closingBalance?: number;
}> {
  if (!/\.(csv|xlsx|xls)$/i.test(file.name)) throw new Error('Chỉ hỗ trợ tệp CSV, XLSX hoặc XLS.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Tệp sao kê vượt quá giới hạn 5 MB.');
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const fileHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  let workbook;
  if (/\.csv$/i.test(file.name)) {
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '');
    workbook = decoded.includes('\uFFFD')
      ? read(bytes, { type: 'array', cellDates: true, raw: true })
      : read(decoded, { type: 'string', cellDates: true, raw: true });
  } else {
    workbook = read(bytes, { type: 'array', cellDates: true, raw: true });
  }
  if (!workbook.SheetNames.length) throw new Error('Tệp không có trang tính dữ liệu.');
  let lastError: unknown;
  for (const sheetName of workbook.SheetNames) {
    const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, raw: true, defval: '' });
    try {
      const { lines, errorRows } = parseBankStatementRowsResilient(rows);
      const summary = extractBankStatementSummary(rows, lines);
      return { lines, errorRows, fileHash, ...summary };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Không tìm thấy trang tính có dữ liệu sao kê hợp lệ.');
}
