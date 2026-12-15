import { normalizePayrollMonth } from '../finance/payrollExports.ts';
import type { PayrollRecord } from '../../services/dataService';
import type { FinanceCashTransaction } from '../../api/endpoints';

type Payment = Pick<FinanceCashTransaction, 'key' | 'code' | 'status' | 'type' | 'category' | 'amount' | 'note' | 'sourceDocument' | 'journalLines'>;
const components = ['employeeSocial','employeeHealth','employeeUnemployment','employerSocial','employerHealth','employerUnemployment'] as const;
const money = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
export const paymentPeriod = (v: Payment) => {
  const source = /^insurance:(\d{4}-\d{2})$/.exec(v.sourceDocument?.trim() || '');
  const legacy = /^Nộp bảo hiểm kỳ\s+(\d{1,2}\/\d{4}|\d{4}-\d{2})(?=\s|;|$)/iu.exec(String(v.note || "").trim());
  if (v.sourceDocument?.startsWith('insurance:') && !source) return null;
  const period = normalizePayrollMonth(source?.[1] ?? legacy?.[1]);
  return legacy && normalizePayrollMonth(legacy[1]) !== period ? null : period;
};
export function paymentIndex(vouchers: Payment[]) {
  const byPeriod = new Map<string, { paid: Record<string,number>; codes: string[]; invalid: string[] }>();
  const unmatched: string[] = [];
  const seen = new Set<string>();
  for (const v of vouchers) {
    if (v.type !== 'Chi' || v.status !== 'Đã hoàn thành' || v.category !== 'Nộp bảo hiểm') continue;
    if (v.key && seen.has(v.key)) continue;
    if (v.key) seen.add(v.key);
    const period = paymentPeriod(v);
    if (!period) { unmatched.push(v.code); continue; }
    const group = byPeriod.get(period) || { paid: {} as Record<string,number>, codes: [] as string[], invalid: [] as string[] };
    byPeriod.set(period,group);
    const lines = (v.journalLines || []).map(l=>({code:String(l.debitAccount).replace(/^TK\s*/i,'').trim(), amount:l.amount}));
    if (!lines.length || !money(v.amount) || lines.some(l=> !/^338[3456]$/.test(l.code) || !money(l.amount))
        || lines.reduce((sum,l)=>sum+l.amount,0)!==v.amount) {
      group.invalid.push(v.code);
      continue;
    }
    group.codes.push(v.code);
    for (const l of lines) group.paid[l.code]=(group.paid[l.code]||0)+l.amount;
  }
  return { byPeriod, unmatched };
}

export function contributionReview(payroll: PayrollRecord[], vouchers: Payment[] | null) {
  const payments = paymentIndex(vouchers || []);
  const grouped = new Map<string,PayrollRecord[]>();
  for (const row of payroll) {
    if (row.status === 'Đã hủy') continue;
    const period = normalizePayrollMonth(row.month) || 'Chưa rõ kỳ';
    const rows = grouped.get(period) || [];
    rows.push(row);
    grouped.set(period,rows);
  }
  const periods = new Set([...grouped.keys(),...payments.byPeriod.keys()]);
  const summaries = Array.from(periods,period=>{
    const rows = grouped.get(period) || [];
    const ids = rows.map(r=>r.employeeCode?.trim().toUpperCase());
    const duplicates = new Set(ids).size !== ids.length;
    const complete = rows.length>0 && !!normalizePayrollMonth(period) && !duplicates && ids.every(Boolean)
      && rows.every(r=>components.every(k=>money(r[k])) &&
        r.employeeSocial!+r.employeeHealth!+r.employeeUnemployment! ===r.insuranceDeduction);
    const sum = (...keys: (typeof components[number])[]) => complete
      ? rows.reduce((s,r)=>s+keys.reduce((n,k)=>n+r[k]!,0),0) : null;
    const socialInsAmt = sum('employeeSocial','employerSocial');
    const healthInsAmt = sum('employeeHealth','employerHealth');
    const unempInsAmt = sum('employeeUnemployment','employerUnemployment');
    const totalPayable = sum(...components);
    const record = payments.byPeriod.get(period);
    const amount = (code:string) => record?.paid[code] || 0;
    const paid = [amount('3383'),amount('3384'),amount('3385')+amount('3386')];
    const known = vouchers !== null && !record?.invalid.length && !payments.unmatched.length;
    const paidAmount = known ? paid.reduce((s,v)=>s+v,0) : null;
    const gaps = [socialInsAmt,healthInsAmt,unempInsAmt].map((v,i)=>(v ?? 0)-paid[i]);
    const balanceOwed = complete && known ? gaps.reduce((s,v)=>s+Math.max(0,v),0) : null;
    const surplus = complete && known ? gaps.reduce((s,v)=>s+Math.max(0,-v),0) : null;
    const state = !rows.length ? 'Có phiếu chi, thiếu bảng lương' : duplicates ? 'Trùng nhân viên trong kỳ'
      : !complete ? 'Kiểm tra kỳ, mã nhân viên và các khoản trích' : !known ? 'Chưa đủ chứng từ để đối chiếu'
      : surplus ? 'Kiểm tra phân bổ vượt' : balanceOwed ? 'Còn chênh lệch' : 'Khớp nội bộ';
    return { key:period,period,headcount:new Set(ids.filter(Boolean)).size,
      totalSalaryFund:rows.length && rows.every(r=>money(r.insuranceSalary)) ? rows.reduce((s,r)=>s+r.insuranceSalary!,0) : null,
      socialInsAmt,healthInsAmt,unempInsAmt,totalPayable,paidAmount,balanceOwed,surplus,state,
      employeePart:sum('employeeSocial','employeeHealth','employeeUnemployment'),
      employerPart:sum('employerSocial','employerHealth','employerUnemployment'),
      codes:record?.codes.join(', ') || '', invalid:record?.invalid.join(', ') || '',
      c12Status:'Chưa xác minh C12' };
  });
  const order = (s:string)=>normalizePayrollMonth(s)?.split('/').reverse().join('') || '';
  summaries.sort((a,b)=>order(b.period).localeCompare(order(a.period)));
  return { summaries, unmatched:payments.unmatched };
}

export function salaryReview(records: PayrollRecord[]) {
  const active = records.filter(r=>r.status !== 'Đã hủy');
  const counts = new Map<string,number>();
  const id = (r:PayrollRecord)=>String(r.employeeCode || '').trim().toUpperCase();
  for (const r of active) counts.set(id(r),(counts.get(id(r))||0)+1);
  const issues = active.flatMap(r=>{
    const problems:string[] = [];
    if (!id(r)) problems.push('thiếu mã nhân viên');
    else if (counts.get(id(r))!>1) problems.push('trùng mã trong kỳ');
    if (!money(r.netSalary)) problems.push('kiểm tra thực lĩnh');
    if (!components.every(k=>money(r[k]))) problems.push('thiếu chi tiết bảo hiểm');
    else if (r.employeeSocial! + r.employeeHealth! + r.employeeUnemployment! !== r.insuranceDeduction)
      problems.push('lệch khấu trừ bảo hiểm');
    return problems.length ? [{row:r,reason:problems.join(', ')}] : [];
  });
  const pending = active.filter(r=>r.status==='Chưa chi trả');
  return {issues,pending:pending.length,waiting:active.filter(r=>r.status==='Chờ duyệt').length,
    outstanding:issues.length ? null : pending.reduce((s,r)=>s+r.netSalary,0)};
}
