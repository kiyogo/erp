import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from './fileExporter';
import {
  extractReactNodeText,
  extractTableExportMatrix,
  sanitizeExportFilename,
  type TableExportMatrix,
} from './tableExportCore';

export { extractReactNodeText, extractTableExportMatrix, sanitizeExportFilename, type TableExportMatrix };

export function exportMatrixToExcel(baseName: string, matrix: TableExportMatrix): void {
  const safe = sanitizeExportFilename(baseName);
  const blob = generateValidXlsxBlob([matrix.headers, ...matrix.rows]);
  downloadFile(`${safe}.xlsx`, blob);
}

export function exportMatrixToCsv(baseName: string, matrix: TableExportMatrix): void {
  const safe = sanitizeExportFilename(baseName);
  const escapeCsv = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const lines = [
    matrix.headers.map(escapeCsv).join(','),
    ...matrix.rows.map((row) => row.map(escapeCsv).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  downloadFile(`${safe}.csv`, blob);
}

export function exportMatrixToPdf(baseName: string, title: string, matrix: TableExportMatrix): void {
  const safe = sanitizeExportFilename(baseName);
  const todayStr = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const subtitle = `Ngày xuất: ${todayStr} · Tổng số dòng: ${(Number(matrix.rows.length) || 0).toLocaleString('vi-VN')}`;
  const pdfLines: string[] = [
    matrix.headers.join(' | '),
    ...matrix.rows.slice(0, 500).map((row, idx) => `${idx + 1}. ${row.map((cell) => String(cell ?? '')).join(' | ')}`),
  ];
  if (matrix.rows.length > 500) {
    pdfLines.push(`... (Còn ${matrix.rows.length - 500} dòng, vui lòng dùng Xuất Excel để xem đầy đủ)`);
  }
  const blob = generateValidPdfBlob(title || baseName, subtitle, pdfLines);
  downloadFile(`${safe}.pdf`, blob);
}

export function exportMatrixToJson(baseName: string, matrix: TableExportMatrix): void {
  const safe = sanitizeExportFilename(baseName);
  const objects = matrix.rows.map((row) => {
    const obj: Record<string, string | number> = {};
    matrix.headers.forEach((h, idx) => {
      obj[h] = row[idx] ?? '';
    });
    return obj;
  });
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), total: objects.length, rows: objects }, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  downloadFile(`${safe}.json`, blob);
}
