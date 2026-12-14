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
import {
  colIndexToLabel,
  colLabelToIndex,
  evaluateCellDisplayValue,
  inferOfficeDocKind,
  parseCellRef,
  parseNumericCell,
  type OfficeDocKind,
} from './officeFormula';

export {
  colIndexToLabel,
  colLabelToIndex,
  evaluateCellDisplayValue,
  inferOfficeDocKind,
  parseCellRef,
  type OfficeDocKind,
};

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

const parseNumeric = parseNumericCell;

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
