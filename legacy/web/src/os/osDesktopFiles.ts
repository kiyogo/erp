import { buildZipArchive, generateValidDocxBlob, generateValidXlsxBlob } from '../utils/fileExporter';

export const DESKTOP_FILES_CHANGED_EVENT = 'kiyovn-desktop-files-changed';

export function notifyDesktopFilesChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DESKTOP_FILES_CHANGED_EVENT));
  }
}

export type OfficeNewFileKind = 'docx' | 'xlsx' | 'pptx' | 'txt' | 'md';

export function isOfficeEditableFile(filename: string): boolean {
  const ext = (filename || '').split('.').pop()?.toLowerCase() || '';
  return [
    'docx',
    'doc',
    'xlsx',
    'xls',
    'csv',
    'pptx',
    'ppt',
    'pdf',
    'md',
    'markdown',
    'txt',
    'html',
    'htm',
    'json',
    'xml',
    'gwb',
    'whiteboard',
  ].includes(ext);
}

/** Generate a minimal valid OpenXML .pptx presentation archive */
export function generateValidPptxBlob(title = 'Bản trình chiếu mới', subtitle = 'Tạo bởi KIYOVN Office'): Blob {
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const enc = new TextEncoder();
  const entries: Array<[string, string]> = [
    [
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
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
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000" type="screen16x9"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`,
    ],
    [
      'ppt/_rels/presentation.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
    ],
    [
      'ppt/slides/slide1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="914400" y="1371600"/><a:ext cx="10363200" cy="1200000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="vi-VN" sz="3600"/><a:t>${esc(title)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Subtitle"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="914400" y="2900000"/><a:ext cx="10363200" cy="900000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="vi-VN" sz="2000"/><a:t>${esc(subtitle)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`,
    ],
  ];

  const zipBytes = buildZipArchive(entries.map(([name, xml]) => ({ name, data: enc.encode(xml) })));
  return new Blob([zipBytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
}

export function createStarterOfficeBlob(kind: OfficeNewFileKind, title: string): { blob: Blob; extension: string } {
  switch (kind) {
    case 'docx': {
      const safeTitle = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return {
        blob: generateValidDocxBlob(`<h1>${safeTitle}</h1><p>Nhập nội dung văn bản tại đây...</p>`, title),
        extension: '.docx',
      };
    }
    case 'xlsx':
      return {
        blob: generateValidXlsxBlob([
          ['STT', 'Hạng mục', 'Số lượng', 'Đơn giá', 'Thành tiền'],
          [1, 'Mục mẫu 1', 1, 0, '=C2*D2'],
        ]),
        extension: '.xlsx',
      };
    case 'pptx':
      return {
        blob: generateValidPptxBlob(title, 'Trình bày chuyên nghiệp trên KIYOVN Office'),
        extension: '.pptx',
      };
    case 'md':
      return {
        blob: new Blob([`# ${title}\n\nGhi chú nội dung tài liệu Markdown...\n`], { type: 'text/markdown;charset=utf-8' }),
        extension: '.md',
      };
    case 'txt':
    default:
      return {
        blob: new Blob([`${title}\n`], { type: 'text/plain;charset=utf-8' }),
        extension: '.txt',
      };
  }
}

export function normalizeNewFileName(raw: string, ext: string): string {
  const cleaned = raw.trim().replace(/[\\/:*?"<>|]+/g, '_') || 'Tep_moi';
  return cleaned.toLowerCase().endsWith(ext.toLowerCase()) ? cleaned : `${cleaned}${ext}`;
}
