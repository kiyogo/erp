import { loanPositionAt } from '../../../../shared/loan-rules.mjs';

export type LoanDirection = 'borrow' | 'lend';

export interface LoanIdentity {
  key?: string;
  contractCode?: string;
}

export interface LoanReportSource {
  key: string;
  contractCode: string;
  direction?: string;
  loanType?: string;
  counterpartyName?: string;
  bankName?: string;
  principalAmount: number;
  dueDate: string;
  loanScheduleAdjustments?: Array<{ effectiveDate: string; previousSchedules: NonNullable<LoanReportSource['loanSchedules']> }>;
  loanSchedules?: Array<{ key: string; dueDate: string; principalAmount: number; interestAmount: number }>;
}

export interface LoanReportEvent {
  loanKey: string;
  eventType: 'disbursement' | 'repayment';
  eventDate: string;
  scheduleKey?: string | null;
  principalAmount: number;
  interestAmount: number;
}

export const hasUniqueLoanContractCode = (
  loans: LoanIdentity[],
  contractCode: string,
  excludeKey?: string,
): boolean => {
  const normalized = contractCode.trim().toLocaleLowerCase();
  return Boolean(normalized) && !loans.some(loan =>
    loan.key !== excludeKey && String(loan.contractCode || '').trim().toLocaleLowerCase() === normalized,
  );
};

export const isValidLoanDateRange = (disbursedDate: string, dueDate: string): boolean => {
  const parse = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return Number.NaN;
    const time = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : Number.NaN;
  };
  const start = parse(disbursedDate);
  const end = parse(dueDate);
  return Number.isFinite(start) && Number.isFinite(end) && end >= start;
};

export const loanDirectionOf = (loan: { direction?: string; loanType?: string }): LoanDirection => {
  if (loan.direction === 'lend' || loan.loanType === 'Khế ước cho vay') return 'lend';
  return 'borrow';
};

export const loanAccountsFor = <T extends { accountingRegime?: string; status?: string; accountType?: string; code?: string; parentCode?: string }>(
  accounts: T[], regime: string, accountType: string,
): T[] => accounts.filter(account => (!account.accountingRegime || account.accountingRegime === regime) && account.status === 'Đang sử dụng'
  && account.accountType === accountType && !accounts.some(child => child.parentCode === account.code));

const loanEventsFor = (events: LoanReportEvent[], loanKey: string) => events.filter(event => event.loanKey === loanKey);

export const buildLoanDebtReport = (loans: LoanReportSource[], events: LoanReportEvent[], asOfDate: string) => loans.map(loan => {
  const position = loanPositionAt(loan, loanEventsFor(events, loan.key), asOfDate);
  return {
    contractCode: loan.contractCode,
    direction: loanDirectionOf(loan) === 'lend' ? 'Cho vay' : 'Đi vay',
    counterparty: loan.counterpartyName || loan.bankName || '',
    principalContracted: Number(loan.principalAmount) || 0,
    principalDrawn: position.drawn,
    principalRepaid: position.repaid,
    outstandingPrincipal: position.outstanding,
    interestSettled: position.interestPaid,
    dueDate: loan.dueDate,
  };
});

export const buildLoanDueReport = (loans: LoanReportSource[], events: LoanReportEvent[], asOfDate: string) => loans.flatMap(loan =>
  loanPositionAt(loan, loanEventsFor(events, loan.key), asOfDate).dues.map(due => ({
    contractCode: loan.contractCode,
    direction: loanDirectionOf(loan) === 'lend' ? 'Thu nợ' : 'Trả nợ',
    counterparty: loan.counterpartyName || loan.bankName || '',
    ...due,
  })),
);
