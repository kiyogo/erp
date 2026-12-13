import type { TaxHubUnpostedBankCashItem } from '../../api/endpoints';

export type BankBatchContentMode = 'include' | 'exclude';
export type BankBatchInvoiceFilter = 'all' | 'has_invoice' | 'issued_without_cash' | 'no_invoice';
export type BankBatchLegalFilter = 'all' | 'valid' | 'invalid';
export type BankBatchSortBy = 'date_asc' | 'date_desc' | 'amount_desc' | 'amount_asc' | 'content_asc';

export interface BankCashBatchFilterState {
  transferType: 'all' | 'in' | 'out';
  dateFrom: string;
  dateTo: string;
  contentQuery: string;
  contentMode: BankBatchContentMode;
  counterpartyQuery: string;
  minAmount: string;
  maxAmount: string;
  invoiceFilter: BankBatchInvoiceFilter;
  legalFilter: BankBatchLegalFilter;
  categoryFilter: string;
  onlySelected: boolean;
  sortBy: BankBatchSortBy;
}

export const DEFAULT_BANK_CASH_BATCH_FILTER: BankCashBatchFilterState = {
  transferType: 'all',
  dateFrom: '',
  dateTo: '',
  contentQuery: '',
  contentMode: 'include',
  counterpartyQuery: '',
  minAmount: '',
  maxAmount: '',
  invoiceFilter: 'all',
  legalFilter: 'all',
  categoryFilter: '',
  onlySelected: false,
  sortBy: 'date_desc',
};

export function normalizeVietnameseSearch(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

export function parseNumericFilterInput(raw: string): number | null {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) ? num : null;
}

export function matchesTransferContentQuery(
  row: Pick<
    TaxHubUnpostedBankCashItem,
    'content' | 'description' | 'paymentCode' | 'reference' | 'referenceCode' | 'invoiceNumber' | 'invoiceRef'
  >,
  query: string,
  mode: BankBatchContentMode = 'include',
): boolean {
  const trimmed = String(query || '').trim();
  if (!trimmed) return true;

  const haystack = normalizeVietnameseSearch(
    [
      row.content,
      row.description,
      row.paymentCode,
      row.reference,
      row.referenceCode,
      row.invoiceNumber,
      row.invoiceRef,
    ]
      .filter(Boolean)
      .join(' '),
  );

  // Comma or semicolon separates OR groups; inside a group, whitespace/+ separates AND tokens, leading - negates.
  const orGroups = trimmed
    .split(/[,;]+/)
    .map((group) => group.trim())
    .filter(Boolean);

  if (!orGroups.length) return true;

  const matched = orGroups.some((group) => {
    const tokens = group
      .split(/[\s+]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!tokens.length) return false;
    return tokens.every((rawToken) => {
      if (rawToken.startsWith('-') && rawToken.length > 1) {
        const neg = normalizeVietnameseSearch(rawToken.slice(1));
        return !neg || !haystack.includes(neg);
      }
      const pos = normalizeVietnameseSearch(rawToken);
      return !pos || haystack.includes(pos);
    });
  });

  return mode === 'exclude' ? !matched : matched;
}

export function filterAndSortBankCashBatch(
  rows: TaxHubUnpostedBankCashItem[],
  filters: BankCashBatchFilterState,
  selectedSet: ReadonlySet<string>,
): TaxHubUnpostedBankCashItem[] {
  const minAmt = parseNumericFilterInput(filters.minAmount);
  const maxAmt = parseNumericFilterInput(filters.maxAmount);
  const counterpartyNeedle = normalizeVietnameseSearch(filters.counterpartyQuery);
  const categoryNeedle = String(filters.categoryFilter || '').trim();

  const filtered = rows.filter((row) => {
    if (filters.onlySelected && !selectedSet.has(row.bankTxId)) return false;

    if (filters.transferType === 'in' && row.voucherType !== 'Thu') return false;
    if (filters.transferType === 'out' && row.voucherType !== 'Chi') return false;

    if (filters.dateFrom && row.date < filters.dateFrom) return false;
    if (filters.dateTo && row.date > filters.dateTo) return false;

    if (!matchesTransferContentQuery(row, filters.contentQuery, filters.contentMode)) return false;

    if (counterpartyNeedle) {
      const partyHay = normalizeVietnameseSearch(`${row.recipientOrPayer || ''} ${row.payerName || ''}`);
      if (!partyHay.includes(counterpartyNeedle)) return false;
    }

    const amount = Number(row.amount || 0);
    if (minAmt !== null && amount < minAmt) return false;
    if (maxAmt !== null && amount > maxAmt) return false;

    if (filters.invoiceFilter === 'has_invoice' && !row.invoiceNumber) return false;
    if (filters.invoiceFilter === 'issued_without_cash' && !row.issuedWithoutCash) return false;
    if (filters.invoiceFilter === 'no_invoice' && Boolean(row.invoiceNumber)) return false;

    if (filters.legalFilter === 'valid' && !row.legalOk) return false;
    if (filters.legalFilter === 'invalid' && row.legalOk) return false;

    if (categoryNeedle && String(row.category || '').trim() !== categoryNeedle) return false;

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filters.sortBy) {
      case 'date_asc':
        return a.date.localeCompare(b.date) || a.bankTxId.localeCompare(b.bankTxId);
      case 'date_desc':
        return b.date.localeCompare(a.date) || b.bankTxId.localeCompare(a.bankTxId);
      case 'amount_desc':
        return Number(b.amount || 0) - Number(a.amount || 0) || b.date.localeCompare(a.date);
      case 'amount_asc':
        return Number(a.amount || 0) - Number(b.amount || 0) || b.date.localeCompare(a.date);
      case 'content_asc':
        return normalizeVietnameseSearch(a.content || a.description).localeCompare(
          normalizeVietnameseSearch(b.content || b.description),
        );
      default:
        return 0;
    }
  });

  return sorted;
}

export interface QuickContentTag {
  keyword: string;
  label: string;
  count: number;
}

const KNOWN_TRANSFER_PATTERNS: Array<{ keyword: string; label: string; test: (norm: string) => boolean }> = [
  { keyword: 'KMCNAP', label: 'KMCNAP', test: (s) => s.includes('kmcnap') },
  { keyword: 'SHOPEEPAY', label: 'ShopeePay', test: (s) => s.includes('shopeepay') },
  { keyword: 'MOMO', label: 'MoMo', test: (s) => s.includes('momo') },
  { keyword: 'ZALOPAY', label: 'ZaloPay', test: (s) => s.includes('zalopay') },
  { keyword: 'VNPAY', label: 'VNPay', test: (s) => s.includes('vnpay') },
  { keyword: 'QR', label: 'Quét QR', test: (s) => /\bqr\b|scan qr/.test(s) },
  { keyword: 'LAI', label: 'Trả lãi', test: (s) => /\blai\b|tra lai|interest/.test(s) },
  { keyword: 'PHI', label: 'Phí ngân hàng', test: (s) => /\bphi\b|fee|sms banking/.test(s) },
  { keyword: 'LUONG', label: 'Lương', test: (s) => /\bluong\b|salary/.test(s) },
  { keyword: 'THUE', label: 'Thuế', test: (s) => /\bthue\b|nsnn|kho bac/.test(s) },
  { keyword: 'HOAN', label: 'Hoàn tiền', test: (s) => /\bhoan\b|refund/.test(s) },
];

export function extractQuickContentTags(rows: TaxHubUnpostedBankCashItem[]): QuickContentTag[] {
  if (!rows.length) return [];
  const normalizedRows = rows.map((row) =>
    normalizeVietnameseSearch(`${row.content || ''} ${row.description || ''} ${row.paymentCode || ''}`),
  );

  const tags: QuickContentTag[] = [];
  for (const pattern of KNOWN_TRANSFER_PATTERNS) {
    let count = 0;
    for (const norm of normalizedRows) {
      if (pattern.test(norm)) count += 1;
    }
    if (count > 0) {
      tags.push({ keyword: pattern.keyword, label: pattern.label, count });
    }
  }

  return tags.sort((a, b) => b.count - a.count).slice(0, 8);
}

export function countActiveBatchFilters(filters: BankCashBatchFilterState): number {
  let count = 0;
  if (filters.transferType !== 'all') count += 1;
  if (filters.dateFrom) count += 1;
  if (filters.dateTo) count += 1;
  if (filters.contentQuery.trim()) count += 1;
  if (filters.counterpartyQuery.trim()) count += 1;
  if (filters.minAmount.trim()) count += 1;
  if (filters.maxAmount.trim()) count += 1;
  if (filters.invoiceFilter !== 'all') count += 1;
  if (filters.legalFilter !== 'all') count += 1;
  if (filters.categoryFilter.trim()) count += 1;
  if (filters.onlySelected) count += 1;
  return count;
}
