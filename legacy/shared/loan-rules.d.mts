export function loanPrincipalRoot(regime: string, direction: 'borrow' | 'lend'): string;

type Instalment = { key: string; dueDate: string; principalAmount: number; interestAmount: number };
export function loanPositionAt(
  loan: { dueDate: string; loanSchedules?: Instalment[]; loanScheduleAdjustments?: { effectiveDate: string; previousSchedules: Instalment[] }[] },
  events: { eventDate: string; eventType: string; status?: string; scheduleKey?: string | null; principalAmount: number; interestAmount: number }[],
  asOfDate: string,
): {
  drawn: number; repaid: number; interestPaid: number; outstanding: number;
  dues: { dueDate: string; principalDue: number; interestDue: number | null; status: string }[];
};
