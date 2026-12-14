import * as XLSX from 'xlsx';
import {
  buildZipArchive,
  generateMultiSheetXlsxBlob,
  generateValidDocxBlob,
} from '../../utils/fileExporter';
import {
  extractDocxArchive,
  extractReadableTextFromDoc,
  parseDocxBlobToHtml,
} from '../../utils/documentViewer';

export type OfficeDocKind = 'word' | 'excel' | 'slides' | 'pdf' | 'markdown' | 'text';

export interface OfficeSheetData {
  name: string;
  rows: string[][];
}

export interface OfficeSlideItem {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  accent: string;
  layout: 'cover' | 'content' | 'two-col';
}

export interface OfficeOpenFilePayload {
  fileId?: string | null;
  fileName: string;
  folderId?: string | null;
  folderPath?: string;
  blob?: Blob;
  mode?: OfficeDocKind | 'hub';
}

export const OFFICE_OPEN_FILE_EVENT = 'kiyovn-office-open-file';

let pendingOfficePayload: OfficeOpenFilePayload | null = null;
let slideSeqCounter = 0;

export function nextSlideId(): string {
  slideSeqCounter += 1;
  return `slide_${slideSeqCounter}`;
}

export function dispatchOfficeOpenFile(payload: OfficeOpenFilePayload): void {
  pendingOfficePayload = payload;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<OfficeOpenFilePayload>(OFFICE_OPEN_FILE_EVENT, { detail: payload }));
  }
}

export function consumePendingOfficeFile(): OfficeOpenFilePayload | null {
  const current = pendingOfficePayload;
  pendingOfficePayload = null;
  return current;
}

export function inferOfficeDocKind(fileName: string): OfficeDocKind {
  const ext = (fileName || '').split('.').pop()?.toLowerCase() || '';
  if (ext === 'docx' || ext === 'doc' || ext === 'rtf') return 'word';
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'ods') return 'excel';
  if (ext === 'pptx' || ext === 'ppt') return 'slides';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  return 'text';
}

export function colIndexToLabel(index: number): string {
  let result = '';
  let n = index + 1;
  while (n > 0) {
    result = String.fromCharCode(65 + ((n - 1) % 26)) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function colLabelToIndex(label: string): number {
  let acc = 0;
  const upper = label.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    acc = acc * 26 + (upper.charCodeAt(i) - 64);
  }
  return acc - 1;
}

export function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  const col = colLabelToIndex(m[1]);
  const row = parseInt(m[2], 10) - 1;
  if (row < 0 || col < 0) return null;
  return { row, col };
}

function parseNumeric(value: string): number | null {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/\s+/g, '').replace(/,/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function collectRangeValues(rangeText: string, rows: string[][], depth: number): number[] {
  const parts = rangeText.split(':').map((p) => p.trim());
  if (parts.length === 1) {
    const ref = parseCellRef(parts[0]);
    if (ref) {
      const raw = rows[ref.row]?.[ref.col] ?? '';
      const val = evaluateCellDisplayValue(raw, rows, depth + 1);
      const n = parseNumeric(val);
      return n === null ? [] : [n];
    }
    const lit = parseNumeric(parts[0]);
    return lit === null ? [] : [lit];
  }
  const start = parseCellRef(parts[0]);
  const end = parseCellRef(parts[1]);
  if (!start || !end) return [];
  const r0 = Math.min(start.row, end.row);
  const r1 = Math.max(start.row, end.row);
  const c0 = Math.min(start.col, end.col);
  const c1 = Math.max(start.col, end.col);
  const nums: number[] = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const raw = rows[r]?.[c] ?? '';
      const val = evaluateCellDisplayValue(raw, rows, depth + 1);
      const n = parseNumeric(val);
      if (n !== null) nums.push(n);
    }
  }
  return nums;
}

function splitTopLevelArgs(argStr: string): string[] {
  const args: string[] = [];
  let current = '';
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && ch === '(') {
      depth += 1;
      current += ch;
    } else if (!inQuotes && ch === ')') {
      depth -= 1;
      current += ch;
    } else if (!inQuotes && depth === 0 && (ch === ',' || ch === ';')) {
      args.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() || args.length > 0) args.push(current.trim());
  return args;
}

function evaluateArithmeticExpression(expr: string): number | null {
  const tokens: Array<{ type: 'num' | 'op'; value: string }> = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i];
        i += 1;
      }
      tokens.push({ type: 'num', value: numStr });
      continue;
    }
    if ('+-*/()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    return null;
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === 'op' && tok.value === '+') {
      consume();
      return parseFactor();
    }
    if (tok.type === 'op' && tok.value === '-') {
      consume();
      const v = parseFactor();
      return v === null ? null : -v;
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const val = parseExpr();
      if (val === null || peek()?.value !== ')') return null;
      consume();
      return val;
    }
    if (tok.type === 'num') {
      consume();
      const n = Number(tok.value);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };

  const result = parseExpr();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) return null;
  return result;
}

function formatComputedNumber(n: number): string {
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return String(Number(n.toFixed(4)));
}

export function evaluateCellDisplayValue(raw: string, rows: string[][], depth = 0): string {
  const str = String(raw ?? '');
  if (!str.startsWith('=')) return str;
  if (depth > 12) return '#REF!';
  const body = str.slice(1).trim();
  if (!body) return '';

  // Handle IF(cond, thenVal, elseVal)
  const ifMatch = /^IF\s*\(([\s\S]*)\)$/i.exec(body);
  if (ifMatch) {
    const args = splitTopLevelArgs(ifMatch[1]);
    if (args.length >= 2) {
      const condMatch = /^(.+?)(>=|<=|<>|!=|=|>|<)(.+)$/.exec(args[0]);
      if (condMatch) {
        const lv = evaluateCellDisplayValue(`=${condMatch[1].trim()}`, rows, depth + 1);
        const rv = evaluateCellDisplayValue(`=${condMatch[3].trim()}`, rows, depth + 1);
        const ln = parseNumeric(lv);
        const rn = parseNumeric(rv);
        const op = condMatch[2];
        let passed = false;
        if (ln !== null && rn !== null) {
          if (op === '>') passed = ln > rn;
          else if (op === '<') passed = ln < rn;
          else if (op === '>=') passed = ln >= rn;
          else if (op === '<=') passed = ln <= rn;
          else if (op === '=') passed = Math.abs(ln - rn) < 1e-9;
          else passed = Math.abs(ln - rn) >= 1e-9;
        } else {
          passed = op === '=' ? lv === rv : lv !== rv;
        }
        const chosen = (passed ? args[1] : args[2] ?? '').trim();
        if (chosen.startsWith('"') && chosen.endsWith('"')) return chosen.slice(1, -1);
        return evaluateCellDisplayValue(`=${chosen}`, rows, depth + 1);
      }
    }
  }

  // Handle aggregate functions: SUM, AVERAGE/AVG, MIN, MAX, COUNT, ROUND, ABS
  const fnMatch = /^([A-Za-z]+)\s*\(([\s\S]*)\)$/.exec(body);
  if (fnMatch) {
    const fn = fnMatch[1].toUpperCase();
    const argParts = splitTopLevelArgs(fnMatch[2]);
    if (fn === 'SUM' || fn === 'AVERAGE' || fn === 'AVG' || fn === 'MIN' || fn === 'MAX' || fn === 'COUNT') {
      const nums: number[] = [];
      for (const part of argParts) {
        if (!part) continue;
        if (part.includes(':') || parseCellRef(part)) {
          nums.push(...collectRangeValues(part, rows, depth));
        } else {
          const ev = evaluateCellDisplayValue(`=${part}`, rows, depth + 1);
          const n = parseNumeric(ev);
          if (n !== null) nums.push(n);
        }
      }
      if (fn === 'COUNT') return String(nums.length);
      if (nums.length === 0) return '0';
      if (fn === 'SUM') return formatComputedNumber(nums.reduce((a, b) => a + b, 0));
      if (fn === 'AVERAGE' || fn === 'AVG') return formatComputedNumber(nums.reduce((a, b) => a + b, 0) / nums.length);
      if (fn === 'MIN') return formatComputedNumber(Math.min(...nums));
      if (fn === 'MAX') return formatComputedNumber(Math.max(...nums));
    }
    if (fn === 'ABS' && argParts.length === 1) {
      const n = parseNumeric(evaluateCellDisplayValue(`=${argParts[0]}`, rows, depth + 1));
      return n === null ? '#VALUE!' : formatComputedNumber(Math.abs(n));
    }
    if (fn === 'ROUND' && argParts.length >= 1) {
      const n = parseNumeric(evaluateCellDisplayValue(`=${argParts[0]}`, rows, depth + 1));
      const digits = parseNumeric(argParts[1] ?? '0') ?? 0;
      if (n === null) return '#VALUE!';
      const factor = Math.pow(10, Math.max(0, Math.min(6, Math.round(digits))));
      return formatComputedNumber(Math.round(n * factor) / factor);
    }
  }

  // Substitute single cell references (e.g. C2*D2 + 100)
  const substituted = body.replace(/\$?[A-Za-z]{1,3}\$?\d+/g, (token) => {
    const ref = parseCellRef(token);
    if (!ref) return token;
    const cellRaw = rows[ref.row]?.[ref.col] ?? '';
    const evaluated = evaluateCellDisplayValue(cellRaw, rows, depth + 1);
    const num = parseNumeric(evaluated);
    return num === null ? '0' : String(num);
  });

  const calc = evaluateArithmeticExpression(substituted);
  if (calc !== null) return formatComputedNumber(calc);
  return '#ERR';
}

export function padSheetGrid(rawRows: string[][], minRows = 30, minCols = 12): string[][] {
  const maxCols = Math.max(
    minCols,
    ...rawRows.map((r) => (Array.isArray(r) ? r.length : 0)),
  );
  const totalRows = Math.max(minRows, rawRows.length + 5);
  const out: string[][] = [];
  for (let r = 0; r < totalRows; r++) {
    const src = rawRows[r] || [];
    const row: string[] = [];
    for (let c = 0; c < maxCols; c++) {
      row.push(src[c] != null ? String(src[c]) : '');
    }
    out.push(row);
  }
  return out;
}

export async function parseSpreadsheetBlob(blob: Blob, fileName: string): Promise<OfficeSheetData[]> {
  try {
    const lower = fileName.toLowerCase();
    const buf = await blob.arrayBuffer();
    const wb = lower.endsWith('.csv')
      ? XLSX.read(new TextDecoder('utf-8').decode(new Uint8Array(buf)), { type: 'string' })
      : XLSX.read(buf, { type: 'array' });

    const sheets: OfficeSheetData[] = wb.SheetNames.map((name) => {
      const ws = wb.Sheets[name];
      if (!ws || !ws['!ref']) {
        return { name, rows: padSheetGrid([]) };
      }
      const range = XLSX.utils.decode_range(ws['!ref']);
      const rows: string[][] = [];
      for (let r = range.s.r; r <= range.e.r; r++) {
        const line: string[] = [];
        for (let c = range.s.c; c <= range.e.c; c++) {
          const addr = XLSX.utils.encode_cell({ r, c });
          const cell = ws[addr];
          if (!cell) {
            line.push('');
          } else if (cell.f) {
            line.push(`=${cell.f}`);
          } else if (cell.w != null && cell.t !== 'n') {
            line.push(String(cell.w));
          } else if (cell.v != null) {
            line.push(String(cell.v));
          } else {
            line.push('');
          }
        }
        rows.push(line);
      }
      return { name, rows: padSheetGrid(rows) };
    });

    return sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: padSheetGrid([]) }];
  } catch (err) {
    console.warn('Không đọc được bảng tính:', err);
    return [{ name: 'Sheet1', rows: padSheetGrid([]) }];
  }
}

function trimSheetRows(rows: string[][]): Array<Array<string | number | boolean | null>> {
  let lastRow = -1;
  let lastCol = -1;
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      if (String(rows[r][c] || '').trim() !== '') {
        if (r > lastRow) lastRow = r;
        if (c > lastCol) lastCol = c;
      }
    }
  }
  if (lastRow < 0 || lastCol < 0) return [['']];
  const out: Array<Array<string | number | boolean | null>> = [];
  for (let r = 0; r <= lastRow; r++) {
    const line: Array<string | number | boolean | null> = [];
    for (let c = 0; c <= lastCol; c++) {
      const raw = rows[r]?.[c] ?? '';
      const display = raw.startsWith('=') ? evaluateCellDisplayValue(raw, rows) : raw;
      const numeric = parseNumeric(display);
      line.push(numeric !== null && !raw.startsWith('0') ? numeric : display);
    }
    out.push(line);
  }
  return out;
}

export function serializeSheetsToXlsxBlob(sheets: OfficeSheetData[]): Blob {
  const payload = sheets.map((s) => ({
    name: s.name,
    rows: trimSheetRows(s.rows),
  }));
  return generateMultiSheetXlsxBlob(payload);
}

export function serializeSheetToCsvBlob(sheet: OfficeSheetData): Blob {
  const trimmed = trimSheetRows(sheet.rows);
  const csv = trimmed
    .map((row) =>
      row
        .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
        .join(','),
    )
    .join('\r\n');
  return new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
}

export async function parseWordBlobToHtml(blob: Blob, fileName: string): Promise<string> {
  const html = await parseDocxBlobToHtml(blob);
  if (html && html.trim()) return html;
  const paragraphs = await extractReadableTextFromDoc(blob, fileName);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return paragraphs.map((p) => `<p>${esc(p)}</p>`).join('');
}

export function serializeWordHtmlToDocxBlob(html: string, title: string): Blob {
  return generateValidDocxBlob(html || '<p></p>', title);
}

const SLIDE_ACCENTS = ['#009688', '#0F766E', '#2563EB', '#4F46E5', '#D97706', '#059669'];

export async function parsePptxBlobToSlides(blob: Blob, fileName: string): Promise<OfficeSlideItem[]> {
  try {
    const buf = await blob.arrayBuffer();
    const archive = await extractDocxArchive(buf);
    const slideEntries = Array.from(archive.textFiles.entries())
      .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort(([a], [b]) => {
        const na = parseInt(a.replace(/\D/g, ''), 10) || 0;
        const nb = parseInt(b.replace(/\D/g, ''), 10) || 0;
        return na - nb;
      });

    if (slideEntries.length > 0 && typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      return slideEntries.map(([, xml], idx) => {
        const doc = parser.parseFromString(xml, 'application/xml');
        const shapes = Array.from(doc.getElementsByTagName('p:sp'));
        const texts = shapes
          .map((sp) => {
            const pNodes = Array.from(sp.getElementsByTagName('a:p'));
            return pNodes
              .map((p) =>
                Array.from(p.getElementsByTagName('a:t'))
                  .map((t) => t.textContent || '')
                  .join(''),
              )
              .filter(Boolean)
              .join('\n');
          })
          .filter(Boolean);

        return {
          id: nextSlideId(),
          title: texts[0] || `Trang chiếu ${idx + 1}`,
          subtitle: idx === 0 ? texts[1] || '' : '',
          body: idx === 0 ? texts.slice(2).join('\n\n') : texts.slice(1).join('\n\n'),
          accent: SLIDE_ACCENTS[idx % SLIDE_ACCENTS.length],
          layout: idx === 0 ? 'cover' : 'content',
        };
      });
    }
  } catch (err) {
    console.warn('Không phân tích được tệp trình chiếu PPTX:', err);
  }

  const baseTitle = fileName.replace(/\.[^.]+$/, '') || 'Bản trình chiếu mới';
  return [
    {
      id: nextSlideId(),
      title: baseTitle,
      subtitle: 'Tạo và chỉnh sửa bằng KIYOVN Office',
      body: '',
      accent: '#009688',
      layout: 'cover',
    },
  ];
}

export function serializeSlidesToPptxBlob(slides: OfficeSlideItem[]): Blob {
  const safeSlides = slides.length > 0
    ? slides
    : [{ id: nextSlideId(), title: 'Trang chiếu 1', subtitle: '', body: '', accent: '#009688', layout: 'cover' as const }];

  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const enc = new TextEncoder();
  const overrides = safeSlides
    .map(
      (_, idx) =>
        `  <Override PartName="/ppt/slides/slide${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join('\n');

  const sldIds = safeSlides
    .map((_, idx) => `<p:sldId id="${256 + idx}" r:id="rId${idx + 1}"/>`)
    .join('');

  const sldRels = safeSlides
    .map(
      (_, idx) =>
        `  <Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${idx + 1}.xml"/>`,
    )
    .join('\n');

  const entries: Array<[string, string]> = [
    [
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
${overrides}
</Types>`,
    ],
    [
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
    ],
    [
      'ppt/presentation.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>${sldIds}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000" type="screen16x9"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`,
    ],
    [
      'ppt/_rels/presentation.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sldRels}
</Relationships>`,
    ],
  ];

  safeSlides.forEach((slide, idx) => {
    const bodyLines = (slide.body || '').split(/\r?\n/).filter((l) => l.trim() !== '');
    const bodyParagraphs = (bodyLines.length > 0 ? bodyLines : [''])
      .map((line) => `<a:p><a:r><a:rPr lang="vi-VN" sz="1800"/><a:t>${esc(line)}</a:t></a:r></a:p>`)
      .join('');

    const subtitleBlock = slide.subtitle
      ? `<p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Subtitle"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="914400" y="2100000"/><a:ext cx="10363200" cy="700000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="vi-VN" sz="2000"/><a:t>${esc(slide.subtitle)}</a:t></a:r></a:p></p:txBody>
      </p:sp>`
      : '';

    const bodyBlock = slide.body
      ? `<p:sp>
        <p:nvSpPr><p:cNvPr id="4" name="Body"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="914400" y="2900000"/><a:ext cx="10363200" cy="3400000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/>${bodyParagraphs}</p:txBody>
      </p:sp>`
      : '';

    entries.push([
      `ppt/slides/slide${idx + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="914400" y="685800"/><a:ext cx="10363200" cy="1100000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="vi-VN" sz="3200"/><a:t>${esc(slide.title)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      ${subtitleBlock}
      ${bodyBlock}
    </p:spTree>
  </p:cSld>
</p:sld>`,
    ]);
  });

  const zipBytes = buildZipArchive(entries.map(([name, xml]) => ({ name, data: enc.encode(xml) })));
  return new Blob([zipBytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
}

export async function readBlobAsUtf8(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(buf));
}

export function serializeTextBlob(content: string, fileName: string): Blob {
  const lower = fileName.toLowerCase();
  const mime = lower.endsWith('.md')
    ? 'text/markdown;charset=utf-8'
    : lower.endsWith('.json')
      ? 'application/json;charset=utf-8'
      : lower.endsWith('.html') || lower.endsWith('.htm')
        ? 'text/html;charset=utf-8'
        : 'text/plain;charset=utf-8';
  return new Blob([content], { type: mime });
}
