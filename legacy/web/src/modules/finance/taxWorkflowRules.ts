import { vatPeriodRange } from '../../../../shared/finance-periods.mjs';

export function quickTaxPeriods(today: string) {
  const [year, month] = today.split('-').map(Number);
  const quarter = Math.ceil(month / 3);
  const previousMonth = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
  const options = [
    { value: `${year}-Q${quarter}`, label: 'Quý hiện tại' },
    { value: quarter === 1 ? `${year - 1}-Q4` : `${year}-Q${quarter - 1}`, label: 'Quý trước' },
    { value: today.slice(0, 7), label: 'Tháng hiện tại' },
    { value: previousMonth, label: 'Tháng trước' },
  ].flatMap(option => {
    const range = vatPeriodRange(option.value);
    return range ? [{ ...option, ...range }] : [];
  });
  return [...options, { value: String(year), label: 'Cả năm nay', from: `${year}-01-01`, to: `${year}-12-31` }];
}

export interface TaxPaymentRecord {
  sourceModule?: string;
  sourceReference?: string;
  status: string;
}

export interface TaxFilingInput {
  code: string;
  taxType: string;
  period: string;
  deadline: string;
  amountPayable: number;
  filingMethod?: string;
  taxYear?: number;
  periodStart?: string;
  periodEnd?: string;
  filingDeadline?: string;
}

const isIsoDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

export const hasOpenTaxPayment = (payments: TaxPaymentRecord[], taxKey: string): boolean =>
  payments.some(payment =>
    payment.sourceModule === 'finance_tax' &&
    payment.sourceReference === taxKey &&
    !['Đã thanh toán', 'Từ chối', 'Đã hủy'].includes(payment.status)
  );

export const isValidTaxPaymentAmount = (amount: number, outstanding: number): boolean =>
  Number.isSafeInteger(amount) && amount > 0 &&
  Number.isSafeInteger(outstanding) && outstanding > 0 && amount <= outstanding;

export const validateTaxFiling = (filing: TaxFilingInput, existingCodes: string[]): string | null => {
  if (!filing.code.trim()) return 'Nhập mã hồ sơ thuế.';
  if (existingCodes.some(code => code.trim().toLocaleLowerCase('vi-VN') === filing.code.trim().toLocaleLowerCase('vi-VN'))) {
    return 'Mã hồ sơ thuế đã tồn tại.';
  }
  if (!filing.taxType.trim()) return 'Chọn loại thuế.';
  if (!filing.period.trim()) return 'Nhập kỳ kê khai.';
  if (!isIsoDate(filing.deadline)) return 'Hạn nộp không phải ngày hợp lệ.';
  if (filing.filingMethod && !['Tháng', 'Quý', 'Năm', 'Khác'].includes(filing.filingMethod)) return 'Chọn phương pháp kê khai hợp lệ.';
  if (filing.taxYear !== undefined && (!Number.isInteger(filing.taxYear) || filing.taxYear < 1900 || filing.taxYear > 2200)) return 'Năm tính thuế không hợp lệ.';
  if (Boolean(filing.periodStart) !== Boolean(filing.periodEnd)) return 'Cần chọn đầy đủ ngày bắt đầu và ngày kết thúc kỳ.';
  if (filing.periodStart && filing.periodEnd) {
    if (!isIsoDate(filing.periodStart) || !isIsoDate(filing.periodEnd)) return 'Khoảng ngày của kỳ kê khai không hợp lệ.';
    if (filing.periodStart > filing.periodEnd) return 'Ngày bắt đầu kỳ không được sau ngày kết thúc kỳ.';
  }
  if (filing.filingDeadline && !isIsoDate(filing.filingDeadline)) return 'Hạn nộp hồ sơ không phải ngày hợp lệ.';
  if (!Number.isSafeInteger(filing.amountPayable) || filing.amountPayable < 0) return 'Số tiền phải nộp phải là số nguyên không âm.';
  return null;
};

export function taxEstimateKey(values: Partial<TaxFilingInput> & { previousYearRevenue?: number | string | null }) {
  return JSON.stringify([values.taxType, values.filingMethod, values.taxYear, values.periodStart, values.periodEnd,
    values.previousYearRevenue === '' ? null : values.previousYearRevenue]);
}

export function clearAutoFilledTaxFields(values: Partial<TaxFilingInput>, filled: Partial<TaxFilingInput>) {
  const clear: Record<string, string> = {};
  for (const key of ['filingDeadline', 'deadline', 'amountPayable'] as const) {
    if (filled[key] !== undefined && filled[key] === values[key]) clear[key] = '';
  }
  return clear;
}

export function taxSourceFilterKind(kind: string) {
  if (kind === 'wallet_deposit') return 'topup_bank';
  if (kind === 'deposit_card') return 'topup_card';
  return kind;
}

export function filterTaxSourceRows<T extends { kind: string }>(rows: T[], kind: string) {
  if (kind === 'all') return rows;
  if (kind === 'monthly') {
    return rows.filter(row => ['monthly_purchase', 'monthly_switch', 'monthly_refund'].includes(row.kind));
  }
  return rows.filter(row => taxSourceFilterKind(row.kind) === kind);
}

export function taxSourceSelection<T extends { kind: string; label: string }>(
  rows: T[], filter: { kind: string; label: string },
) {
  const kinds = new Map(rows.map(row => [taxSourceFilterKind(row.kind), row.label]));
  const monthly = filterTaxSourceRows(rows, 'monthly');
  if (kinds.size > 1 && monthly.length) kinds.set('monthly', 'Thuê tháng sau hoàn tiền');
  // Keep an explicit choice visible even if the new period has no matching rows.
  if (filter.kind !== 'all' && !kinds.has(filter.kind)) kinds.set(filter.kind, filter.label);
  const auto = filter.kind === 'all' && kinds.size === 1;
  const selected = auto ? Array.from(kinds.keys())[0] : filter.kind;
  const options = auto || !kinds.size ? [] : [
    { value: 'all', label: 'Tất cả loại phát sinh' },
    ...Array.from(kinds, ([value, label]) => ({ value, label })),
  ];
  return { options, selected, visible: filterTaxSourceRows(rows, selected) };
}
