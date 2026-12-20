export function getFiscalQuarterDates(period, startMonth = 1, startDay = 1) {
  const match = /^(\d{4})-Q([1-4])$/.exec(period);
  if (!match || !Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12 || !Number.isInteger(startDay) || startDay < 1 || startDay > 31) return null;

  const fiscalYear = Number(match[1]);
  const quarter = Number(match[2]);
  const quarterBoundary = (offset) => {
    const monthIndex = startMonth - 1 + offset;
    const year = fiscalYear + Math.floor(monthIndex / 12);
    const month = monthIndex % 12;
    const finalDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(startDay, finalDay)));
  };
  const start = quarterBoundary((quarter - 1) * 3);
  const endExclusive = quarterBoundary(quarter * 3);
  const end = new Date(endExclusive.getTime() - 86_400_000);
  const toIso = (value) => value.toISOString().slice(0, 10);

  return {
    year: String(fiscalYear),
    quarter: String(quarter),
    startDate: toIso(start),
    endDate: toIso(end),
    endExclusive: toIso(endExclusive),
  };
}

export function accountingFiscalYearStartDate(profile, businessDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())) {
  const month = Number(profile.fiscalYearStartMonth);
  const day = Number(profile.fiscalYearStartDay);
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > 31) return null;
  const makeDate = (year) => {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
  };
  const year = Number(businessDate.slice(0, 4));
  const startThisYear = makeDate(year);
  return businessDate >= startThisYear ? startThisYear : makeDate(year - 1);
}

export function allowedAccountingRegimes(profile, businessDate) {
  const specialRegime = ['other'];
  const fiscalYearStart = accountingFiscalYearStartDate(profile, businessDate);
  const microRegimes = fiscalYearStart ? [fiscalYearStart >= '2026-07-01' ? 'TT58' : 'TT132'] : ['TT132', 'TT58'];
  // Khoản 2 Điều 2 và Điều 12 TT58/2026/TT-BTC. Hộ có quyền lựa chọn, không tự chuyển chế độ.
  if (profile.legalForm === 'household_business') return ['TT152', ...microRegimes.filter(code => code === 'TT58'), ...specialRegime];
  if (profile.legalForm === 'cooperative') {
    const cooperativeRegimes = fiscalYearStart
      ? (fiscalYearStart >= '2025-01-01' ? ['TT71'] : ['TT24', ...(profile.companySize === 'large' ? ['TT133'] : [])])
      : ['TT24', 'TT71', ...(profile.companySize === 'large' ? ['TT133'] : [])];
    return [...cooperativeRegimes, ...specialRegime];
  }
  if (['state_owned_enterprise', 'public_company'].includes(profile.legalForm)) return ['TT99', ...specialRegime];
  if (['nonprofit_organization', 'public_unit', 'foreign_representative_office'].includes(profile.legalForm)) return specialRegime;
  if (profile.legalForm === 'branch') return ['TT99', 'TT133', ...microRegimes, ...specialRegime];
  if (profile.legalForm === 'other') return ['TT99', 'TT133', ...microRegimes, 'TT24', 'TT152', ...specialRegime];
  if (profile.companySize === 'micro') return ['TT99', 'TT133', ...microRegimes, ...specialRegime];
  if (['small', 'medium'].includes(profile.companySize)) return ['TT99', 'TT133', ...specialRegime];
  return ['TT99', ...specialRegime];
}
