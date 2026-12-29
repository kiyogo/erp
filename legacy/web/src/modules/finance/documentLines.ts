import { computeLineAmountBigInt } from './accountingMoneyMath.ts';
// Dòng hàng của chứng từ mua, bán, hóa đơn: bản sao cách tính của legacy/api/documentLineRules.mjs (test web/tests/document-lines.test.mjs so khớp).
export type DocumentLineDraft = { id: string; itemKey?: string; name: string; unit: string; quantity: string; unitPrice: string; discount: string };
export type { FinanceDocumentLine as DocumentLine } from '../../api/endpoints';

const num = (value: unknown) => Number(String(value ?? '').trim()) || 0;

export const lineAmount = (line: { quantity: unknown; unitPrice: unknown; discount?: unknown }) => Number(computeLineAmountBigInt({ quantity: num(line.quantity), unitPrice: num(line.unitPrice), discount: num(line.discount) }));

export const linesNet = (lines: DocumentLineDraft[]) => lines.reduce((sum, line) => sum + lineAmount(line), 0);

// An empty grid returns control to manual entry without carrying over a deleted amount.
export const subtotalAfterEdit = (lines: DocumentLineDraft[]) => lines.length ? linesNet(lines) : undefined;

export const emptyLine = (): DocumentLineDraft => ({ id: crypto.randomUUID(), name: '', unit: '', quantity: '1', unitPrice: '', discount: '' });

/** Dữ liệu gửi máy chủ; máy chủ kiểm tra lại từng dòng và tổng. */
export const linesPayload = (lines: DocumentLineDraft[]) => lines.map((line) => ({
  ...(line.itemKey ? { itemKey: line.itemKey } : {}),
  name: line.name.trim(),
  unit: line.unit.trim(),
  quantity: num(line.quantity),
  unitPrice: num(line.unitPrice),
  ...(num(line.discount) ? { discount: num(line.discount) } : {}),
}));

/** Lỗi nhập ở trình duyệt, trước khi gửi (trả về chuỗi rỗng khi hợp lệ). */
export function linesDraftProblem(lines: DocumentLineDraft[]) {
  for (const [index, line] of lines.entries()) {
    const label = `Dòng ${index + 1}`;
    if (!line.name.trim()) return `${label}: nhập tên hàng hóa, dịch vụ.`;
    if (!Number.isFinite(Number(line.quantity)) || num(line.quantity) <= 0) return `${label}: số lượng phải lớn hơn 0.`;
    if (num(line.quantity) > 1e9) return `${label}: số lượng tối đa 1.000.000.000.`;
    if (!Number.isFinite(Number(line.unitPrice)) || num(line.unitPrice) < 0 || num(line.unitPrice) > 1e12 || String(line.unitPrice).trim() === '') return `${label}: nhập đơn giá.`;
    if (Math.abs(num(line.quantity) * 1000 - Math.round(num(line.quantity) * 1000)) > 1e-6) return `${label}: số lượng có tối đa 3 chữ số thập phân.`;
    if (Math.abs(num(line.unitPrice) * 100 - Math.round(num(line.unitPrice) * 100)) > 1e-6) return `${label}: đơn giá có tối đa 2 chữ số thập phân.`;
    if (!Number.isSafeInteger(Number(line.discount)) || num(line.discount) < 0) return `${label}: chiết khấu phải là số nguyên không âm.`;
    if (num(line.discount) > 1e12) return `${label}: chiết khấu vượt mức cho phép.`;
    if (!Number.isSafeInteger(lineAmount(line))) return `${label}: kiểm tra lại số lượng và đơn giá.`;
    if (lineAmount(line) < 0) return `${label}: chiết khấu không được lớn hơn số lượng nhân đơn giá.`;
  }
  if (!Number.isSafeInteger(linesNet(lines))) return 'Tổng tiền hàng vượt phạm vi tính chính xác.';
  return '';
}

// Trả lại hàng theo dòng gốc: bản sao `returnLineAmount`, `returnedQuantities` của legacy/api/documentLineRules.mjs.
type OriginalLine = { quantity: number; unitPrice: number; discount?: number };
export const returnLineAmount = (original: OriginalLine, quantity: number) =>
  lineAmount({ quantity, unitPrice: original.unitPrice }) - Math.round(((Number(original.discount) || 0) * quantity) / Number(original.quantity));

export function returnedQuantities(returnLinesList: Array<Array<{ originalLine?: number; quantity: number }> | undefined>) {
  const returned = new Map<number, number>();
  for (const lines of returnLinesList) {
    for (const line of lines || []) {
      if (!Number.isInteger(line?.originalLine)) continue;
      returned.set(line.originalLine as number, Math.round(((returned.get(line.originalLine as number) || 0) + Number(line.quantity || 0)) * 1000) / 1000);
    }
  }
  return returned;
}
