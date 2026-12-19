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

const money = value => Math.round(Number(value) || 0);
const department = value => String(value || '').trim().toLowerCase();

export function budgetActuals(budgets, cash, ledger, profile) {
  const totals = new Map();
  const references = new Set();
  const vouchers = new Set();
  function add(unit, date, amount) {
    if (!department(unit) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const year = (accountingFiscalYearStartDate(profile, date) || date).slice(0, 4);
    const key = year + ':' + department(unit);
    totals.set(key, (totals.get(key) || 0) + money(amount));
  }
  for (const tx of cash) {
    if (tx.transaction_type !== 'Chi' || tx.status !== 'Đã hoàn thành' || !department(tx.department)) continue;
    add(tx.department, tx.transaction_date, tx.amount);
    if (tx.id) references.add('cash-voucher:' + tx.id);
    if (tx.code) vouchers.add(tx.transaction_date + ':' + tx.code);
  }
  const expense = account => /^(6|242|211)/.test(String(account || '').replace(/^TK\s*/i, ''));
  for (const entry of ledger) {
    if (entry.status !== 'Đã ghi sổ cái' || entry.reversed || entry.sourceModule === 'general_ledger_close'
      || references.has(entry.sourceReference)
      || (!entry.sourceReference && entry.sourceModule === 'cash_voucher' && vouchers.has(entry.entryDate + ':' + entry.voucherCode))) continue;
    if (Array.isArray(entry.lines) && entry.lines.length) {
      for (const line of entry.lines) {
        if (expense(line.account)) add(line.department || entry.department, entry.entryDate, money(line.debit) - money(line.credit));
      }
    } else {
      const sign = Number(expense(entry.debitAccount)) - Number(expense(entry.creditAccount));
      add(entry.department, entry.entryDate, sign * money(entry.amount));
    }
  }
  return budgets.map(item => {
    const year = String(item.fiscalYear || '').match(/\d{4}/)?.[0];
    const initial = money(item.actualSpent ?? item.actualAmount ?? item.spent);
    const allocatedBudget = money(item.allocatedBudget ?? item.plannedAmount ?? item.amount);
    const actualSpent = initial + (totals.get(year + ':' + department(item.department)) || 0);
    const remainingBudget = allocatedBudget - actualSpent;
    const utilizationRate = allocatedBudget > 0 ? Math.round(actualSpent * 1000 / allocatedBudget) / 10 : 0;
    const status = remainingBudget < 0 ? 'Vượt ngân sách' : actualSpent > allocatedBudget * 0.8 ? 'Cảnh báo hạn mức' : 'Trong hạn mức';
    return { ...item, allocatedBudget, actualSpent, remainingBudget, utilizationRate, status };
  });
}
