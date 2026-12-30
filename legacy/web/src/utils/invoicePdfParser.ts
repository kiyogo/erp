export interface ParsedInvoiceDocument {
  kind?: 'einvoice' | '04ss' | 'pdf';
  documentNumber?: string;
  invoiceSeries?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  resolutionDate?: string;
  resolutionType?: 'einvoice_04ss_notice' | 'einvoice_adjust_zero' | 'einvoice_replace_proof';
  cqtCode?: string;
  sellerName?: string;
  sellerTaxCode?: string;
  buyerName?: string;
  buyerTaxCode?: string;
  subtotalAmount?: number;
  vatRate?: number;
  vatAmount?: number;
  totalAmount?: number;
  currency?: string;
  note?: string;
  source?: string;
  pageCount?: number;
  readPageCount?: number;
  scannedPages?: number[];
  incompleteRead?: boolean;
}

function normalizeIsoDateFromText(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const vnVerbose = /ng[aà]y\s+(\d{1,2})\s+th[aá]ng\s+(\d{1,2})\s+n[aă]m\s+(\d{4})/i.exec(s);
  if (vnVerbose) {
    return `${vnVerbose[3]}-${String(vnVerbose[2]).padStart(2, '0')}-${String(vnVerbose[1]).padStart(2, '0')}`;
  }
  const dmy = /(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(s);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${dmy[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return iso ? iso[0] : '';
}

function parseMoneyFromText(raw: string): number {
  const clean = String(raw || '').replace(/[^\d.,]/g, '').trim();
  if (!clean) return 0;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(clean)) {
    return Math.round(Number(clean.replace(/\./g, '').replace(',', '.')) || 0);
  }
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(clean)) {
    return Math.round(Number(clean.replace(/,/g, '')) || 0);
  }
  return Math.round(Number(clean.replace(/[.,]/g, '')) || 0);
}

/**
 * Extracts labeled invoice metadata directly from embedded text of an electronic PDF.
 * Returns null if the PDF is scanned image-only or contains no recognizable labeled fields.
 */
export function parseInvoiceFieldsFromText(fullText: string): ParsedInvoiceDocument | null {
  const text = String(fullText || '').replace(/\s+/g, ' ').trim();
  if (text.length < 15) return null;

  const is04ss = /(?:04\/SS|TH[ÔO]NG\s*B[ÁA]O\s+H[ÓO]A\s+[ĐD][ƠO]N\s+[ĐD]I[ỆE]N\s+T[ỬU]\s+C[ÓO]\s+SAI\s+S[ÓO]T)/i.test(text);

  const seriesMatch = /(?:K[ýy]\s*hi[ệe]u|Series)\s*[:\-]?\s*([1-6]?[CK][0-9]{2}[A-Z]{3})/i.exec(text);
  const numberMatch = /(?:S[ốo]\s*h[óo]a\s*[đd][ơo]n|S[ốo]\s*H[ĐD]|Invoice\s*(?:No\.?|Number|#))\s*[:\-#]?\s*([A-Z0-9-]{3,20})/i.exec(text);
  const noticeNoMatch = /(?:S[ốo]\s*th[ôo]ng\s*b[áa]o|S[ốo]\s*TB)\s*[:\-]?\s*([A-Z0-9\/_-]{3,30})/i.exec(text);
  const dateMatch = /(?:Ng[àa]y\s*l[ậa]p|Ng[àa]y\s*h[óo]a\s*[đd][ơo]n|Invoice\s*Date|Date)\s*[:\-]?\s*(ng[aà]y\s+\d{1,2}\s+th[aá]ng\s+\d{1,2}\s+n[aă]m\s+\d{4}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}|\d{4}-\d{2}-\d{2})/i.exec(text)
    || /(ng[aà]y\s+\d{1,2}\s+th[aá]ng\s+\d{1,2}\s+n[aă]m\s+\d{4})/i.exec(text);
  const taxCodeMatch = /(?:M[ãa]\s*s[ốo]\s*thu[ếe]|MST)\s*[:\-]?\s*(\d{10}(?:-\d{3})?)/i.exec(text);
  const cqtMatch = /(?:M[ãa]\s*CQT|MCCQT)\s*[:\-]?\s*([A-Z0-9]{16,40})/i.exec(text);
  const totalMatch = /(?:T[ổo]ng\s*(?:ti[ềe]n|c[ộo]ng)\s*(?:thanh\s*to[áa]n)?|Amount\s*Due|Total\s*(?:Paid|Amount)?)\s*[:\-]?\s*([\d.,]{4,20})/i.exec(text);
  const vatMatch = /(?:Ti[ềe]n\s*thu[ếe]\s*(?:GTGT|VAT)|VAT\s*Amount)\s*[:\-]?\s*([\d.,]{3,20})/i.exec(text);
  const subtotalMatch = /(?:C[ộo]ng\s*ti[ềe]n\s*h[àa]ng|Subtotal|Ti[ềe]n\s*tr[ưu][ớo]c\s*thu[ếe])\s*[:\-]?\s*([\d.,]{4,20})/i.exec(text);

  const invoiceSeries = seriesMatch?.[1]?.toUpperCase() || '';
  const invoiceNumber = numberMatch?.[1] || '';
  const documentNumber = is04ss
    ? (noticeNoMatch?.[1] || `${invoiceSeries}${invoiceNumber}`.trim())
    : `${invoiceSeries}${invoiceNumber}`.trim();
  const invoiceDate = dateMatch?.[1] ? normalizeIsoDateFromText(dateMatch[1]) : '';
  const sellerTaxCode = taxCodeMatch?.[1] || '';
  const cqtCode = cqtMatch?.[1] || '';
  const totalAmount = totalMatch?.[1] ? parseMoneyFromText(totalMatch[1]) : 0;
  const vatAmount = vatMatch?.[1] ? parseMoneyFromText(vatMatch[1]) : 0;
  const subtotalAmount = subtotalMatch?.[1] ? parseMoneyFromText(subtotalMatch[1]) : 0;

  if (!documentNumber && !invoiceNumber && !invoiceDate && !sellerTaxCode && !totalAmount) {
    return null;
  }

  return {
    kind: is04ss ? '04ss' : 'pdf',
    documentNumber: documentNumber || invoiceNumber,
    invoiceSeries,
    invoiceNumber,
    invoiceDate,
    resolutionDate: invoiceDate,
    resolutionType: is04ss ? 'einvoice_04ss_notice' : undefined,
    cqtCode,
    sellerTaxCode,
    subtotalAmount: subtotalAmount || undefined,
    vatAmount: vatAmount || undefined,
    totalAmount: totalAmount || undefined,
    source: 'pdf_text',
  };
}

export async function extractInvoiceFieldsFromPdfFile(file: File): Promise<ParsedInvoiceDocument | null> {
  if (!file || (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf')) {
    return null;
  }
  let doc: any = null;
  try {
    const [pdf, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdf.GlobalWorkerOptions.workerSrc = worker.default;
    const buf = await file.arrayBuffer();
    const loadingTask = pdf.getDocument({
      data: new Uint8Array(buf),
      isEvalSupported: false,
      enableXfa: false,
      maxImageSize: 8000000,
    });
    doc = await loadingTask.promise;
    const totalPages = Math.max(1, Number(doc.numPages || 1));
    const chunks: string[] = [];
    const scannedPages: number[] = [];
    for (let p = 1; p <= totalPages; p += 1) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const pageText = (tc.items || [])
        .map((it: any) => (typeof it?.str === 'string' ? it.str : ''))
        .filter(Boolean)
        .join(' ')
        .trim();
      if (pageText) chunks.push(pageText);
      else scannedPages.push(p);
    }
    const parsed = parseInvoiceFieldsFromText(chunks.join('\n'));
    if (!parsed) {
      return scannedPages.length > 0
        ? { kind: 'pdf', pageCount: totalPages, readPageCount: totalPages - scannedPages.length, scannedPages, incompleteRead: true, source: 'pdf_image_only' }
        : null;
    }
    return {
      ...parsed,
      pageCount: totalPages,
      readPageCount: totalPages - scannedPages.length,
      scannedPages,
      incompleteRead: scannedPages.length > 0,
    };
  } catch {
    return null;
  } finally {
    try { await doc?.destroy?.(); } catch {}
  }
}
