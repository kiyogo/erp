export function getFiscalQuarterDates(
  period: string,
  startMonth?: number,
  startDay?: number,
): { year: string; quarter: string; startDate: string; endDate: string; endExclusive: string } | null;

interface FiscalBasis {
  fiscalYearStartMonth?: number | null;
  fiscalYearStartDay?: number | null;
}

export function accountingFiscalYearStartDate(profile: FiscalBasis, businessDate?: string): string | null;
export function allowedAccountingRegimes(
  profile: FiscalBasis & { legalForm: string; companySize: string },
  businessDate?: string,
): Array<'TT99' | 'TT133' | 'TT132' | 'TT58' | 'TT24' | 'TT71' | 'TT152' | 'other'>;
