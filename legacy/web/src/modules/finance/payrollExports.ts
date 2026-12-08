import type { PayrollRecord } from '../../services/dataService';

export type PayrollBankAccount = {
  employeeCode: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  isPrimary?: boolean;
  status: string;
};

export function normalizePayrollMonth(value: unknown): string | null {
  const text = String(value ?? '').trim();
  const match = text.match(/^(\d{1,2})[/-](\d{4})$/);
  const isoMatch = text.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
  const month = Number(match ? match[1] : isoMatch ? isoMatch[2] : 0);
  const year = match ? match[2] : isoMatch ? isoMatch[1] : '';
  if (isoMatch?.[3]) {
    const day = Number(isoMatch[3]);
    const date = new Date(Date.UTC(Number(year), month - 1, day));
    if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  }
  return year && month >= 1 && month <= 12 ? `${String(month).padStart(2, '0')}/${year}` : null;
}

export function filterPayrollForMonth(records: PayrollRecord[], month: string): PayrollRecord[] {
  if (month === 'Chưa xác định kỳ') return records.filter((record) => !normalizePayrollMonth(record.month));
  const wanted = normalizePayrollMonth(month);
  return wanted ? records.filter((record) => normalizePayrollMonth(record.month) === wanted) : [];
}

export function payrollReportRows(records: PayrollRecord[], report: 'payroll' | 'attendance' | 'insurance', month: string): Array<Array<string | number | null>> {
  if (report === 'attendance') {
    return [
      ['Kỳ lương', month],
      ['Mã nhân viên', 'Họ tên', 'Phòng ban', 'Ngày công thực tế'],
      ...records.map((record) => [record.employeeCode, record.employeeName, record.department, Number(record.workDays) || 0]),
    ];
  }
  if (report === 'insurance') {
    return [
      ['Kỳ lương', month],
      ['Mã nhân viên', 'Họ tên', 'Lương cơ sở đóng bảo hiểm', 'BHXH người lao động 8%', 'BHYT người lao động 1.5%', 'BHTN người lao động 1%', 'Tổng khấu trừ bảo hiểm', 'Khoản doanh nghiệp đóng 21.5%'],
      ...records.map((record) => {
        // Phiếu do hệ thống tạo đã lưu lương đóng bảo hiểm và từng khoản theo trần đóng; chỉ phiếu cũ không có mới tính lại từ lương.
        const base = record.insuranceSalary ?? record.baseSalary;
        const employer = [record.employerSocial, record.employerHealth, record.employerUnemployment];
        return [
          record.employeeCode, record.employeeName, base,
          record.employeeSocial ?? Math.round(base * 0.08), record.employeeHealth ?? Math.round(base * 0.015), record.employeeUnemployment ?? Math.round(base * 0.01),
          record.insuranceDeduction,
          employer.every(Number.isSafeInteger) ? employer.reduce((sum, item) => sum + (item as number), 0) : Math.round(base * 0.215),
        ];
      }),
    ];
  }
  return [
    ['Kỳ lương', month],
    ['Mã nhân viên', 'Họ tên', 'Phòng ban', 'Lương cơ sở', 'Ngày công', 'Phụ cấp', 'Thưởng', 'Làm thêm giờ', 'Khấu trừ bảo hiểm', 'Thuế TNCN', 'Thực lĩnh', 'Trạng thái'],
    ...records.map((record) => [record.employeeCode, record.employeeName, record.department, record.baseSalary, record.workDays, record.allowance, record.bonus, record.overtimePay || 0, record.insuranceDeduction, Number(record.taxDeduction) || 0, record.netSalary, record.status]),
  ];
}

export function payrollBankRows(records: PayrollRecord[], accounts: PayrollBankAccount[], month: string): { rows: Array<Array<string | number | null>>; skipped: number } {
  const approvedByEmployee = new Map<string, PayrollBankAccount>();
  for (const account of accounts) {
    const status = account.status === 'verified' ? 'Đã duyệt' : account.status;
    if (status !== 'Đã duyệt' || !account.employeeCode || !account.accountNumber) continue;
    const current = approvedByEmployee.get(account.employeeCode);
    if (!current || (!current.isPrimary && account.isPrimary)) approvedByEmployee.set(account.employeeCode, account);
  }
  const unpaid = records.filter((record) => record.status === 'Chưa chi trả');
  const payable = unpaid.flatMap((record) => {
    const account = approvedByEmployee.get(record.employeeCode);
    if (!account) return [];
    return [[account.accountHolder || record.employeeName, account.accountNumber, account.bankName, record.netSalary, `Luong ${month.replace('/', '-')}`]];
  });
  return {
    rows: [
      ['Kỳ lương', month],
      ['Tên người thụ hưởng', 'Số tài khoản', 'Ngân hàng', 'Số tiền', 'Nội dung chuyển khoản'],
      ...payable,
    ],
    skipped: unpaid.length - payable.length,
  };
}
