// Khoản 3 Điều 8 Luật Thuế TNCN, VBHN 112/VBHN-VPQH.
// Ngày trả tiền khác kỳ công, ngày lập phiếu và thời điểm thao tác trên hệ thống.
export function payslipGross(record) {
  const total = record.gross ?? record.grossSalary ?? record.totalIncome;
  if (total != null && total !== '') return Number(total);
  return ['baseSalary', 'allowance', 'bonus', 'overtimePay']
    .reduce((sum, key) => sum + (Number(record[key]) || 0), 0);
}

export function payrollIncomeInPeriod(record, includesDate) {
  if (!['Đã chi trả', 'Chi trả một phần'].includes(record?.status)) return null;
  const instalments = record.disbursements;
  const dates = Array.isArray(instalments) && instalments.length
    ? instalments.map(item => item?.paymentDate)
    : [record.paymentDate || record.payDate];
  if (dates.some(date => !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
    || new Date(date).toISOString().slice(0, 10) !== date)) {
    throw new RangeError('Có phiếu lương đã trả nhưng thiếu ngày chi hợp lệ. Cần đối chiếu chứng từ chi lương.');
  }
  if (!dates.some(includesDate)) return null;
  // The payment journal records net amounts only. Gross, exemptions, insurance
  // and withheld tax belong to the whole payslip, never prorate them by net pay.
  if (record.status !== 'Đã chi trả' || !dates.every(includesDate)) {
    throw new RangeError('Lương mới trả một phần hoặc chi qua nhiều kỳ. Cần đối chiếu thu nhập và thuế khấu trừ từng đợt trước khi lập hồ sơ.');
  }
  const months = [...new Set(dates.map(date => date.slice(0, 7)))].sort();
  const month = months.at(-1);
  const gross = payslipGross(record);
  const exemptIncome = record.exemptIncome ?? (month >= '2026-01' ? Number(record.overtimePay) || 0 : 0);
  return {
    month, paymentMonths: months, payments: dates.length, gross, exemptIncome,
    insuranceDeduction: record.insuranceDeduction ?? record.insurance ?? 0,
    taxDeduction: record.taxDeduction ?? record.tax ?? 0,
  };
}

export function paymentMonthCount(lines) {
  return new Set(lines.flatMap(line => line.paymentMonths || [line.month])).size;
}
