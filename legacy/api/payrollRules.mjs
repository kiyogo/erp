// Quy tắc tính lương: bảo hiểm bắt buộc và thuế thu nhập cá nhân từ tiền lương, tiền công.
// Mỗi bộ tham số có căn cứ pháp lý và kỳ lương bắt đầu áp dụng (YYYY-MM). Khi pháp luật đổi,
// chỉ thêm một bộ tham số mới ở đây, không sửa bộ cũ để vẫn tính lại đúng các kỳ lương đã qua.
// Số tiền dùng đồng Việt Nam, làm tròn đến đồng ở từng khoản.

export const FIRST_SUPPORTED_PERIOD = '2024-07';

// Thuế TNCN từ tiền lương, tiền công của cá nhân cư trú. Biểu theo thu nhập tính thuế mỗi tháng.
const PIT_PARAMETER_SETS = [
  {
    from: '2020-07',
    personalDeduction: 11_000_000,
    dependentDeduction: 4_400_000,
    brackets: [
      { upTo: 5_000_000, rate: 0.05 }, { upTo: 10_000_000, rate: 0.10 }, { upTo: 18_000_000, rate: 0.15 },
      { upTo: 32_000_000, rate: 0.20 }, { upTo: 52_000_000, rate: 0.25 }, { upTo: 80_000_000, rate: 0.30 },
      { upTo: Infinity, rate: 0.35 },
    ],
    basis: 'Luật Thuế TNCN 04/2007/QH12 (sửa đổi), Nghị quyết 954/2020/UBTVQH14',
    officialUrl: 'https://vanban.chinhphu.vn/?pageid=27160&docid=200138',
    clause: 'Điều 1 Nghị quyết 954/2020/UBTVQH14; Điều 22 Luật Thuế TNCN 04/2007/QH12',
    scope: 'Cá nhân cư trú có thu nhập từ tiền lương, tiền công từ kỳ 07/2020 đến 12/2025',
  },
  {
    from: '2026-01',
    personalDeduction: 15_500_000,
    dependentDeduction: 6_200_000,
    brackets: [
      { upTo: 10_000_000, rate: 0.05 }, { upTo: 30_000_000, rate: 0.10 }, { upTo: 60_000_000, rate: 0.20 },
      { upTo: 100_000_000, rate: 0.30 }, { upTo: Infinity, rate: 0.35 },
    ],
    basis: 'Luật Thuế TNCN 109/2025/QH15 (Điều 9), Nghị quyết 110/2025/UBTVQH15 (kỳ tính thuế 2026)',
    officialUrl: 'https://vanban.chinhphu.vn',
    clause: 'Điều 9 Luật Thuế TNCN 109/2025/QH15; Nghị quyết 110/2025/UBTVQH15',
    scope: 'Cá nhân cư trú từ kỳ tính thuế 01/2026',
  },
];

// Mức lương cơ sở. Mức tham chiếu của Luật BHXH 2024 bằng mức lương cơ sở khi chưa bãi bỏ lương cơ sở.
const BASE_SALARY_SETS = [
  {
    from: '2024-07',
    amount: 2_340_000,
    basis: 'Nghị định 73/2024/NĐ-CP',
    officialUrl: 'https://vanban.chinhphu.vn/?pageid=27160&docid=210506',
    clause: 'Điều 3 Nghị định 73/2024/NĐ-CP; Điều 7 và Điều 31 Luật BHXH 41/2024/QH15',
    scope: 'Mức lương cơ sở / mức tham chiếu tính trần 20 lần đóng BHXH, BHYT từ 01/07/2024',
  },
  {
    from: '2026-07',
    amount: 2_530_000,
    basis: 'Nghị định 161/2026/NĐ-CP',
    officialUrl: 'https://vanban.chinhphu.vn',
    clause: 'Nghị định 161/2026/NĐ-CP; Điều 7 và Điều 31 Luật BHXH 41/2024/QH15',
    scope: 'Mức tham chiếu tính trần 20 lần đóng BHXH, BHYT từ 01/07/2026',
  },
];

// Lương tối thiểu tháng theo vùng, dùng làm trần đóng bảo hiểm thất nghiệp (20 lần).
const REGIONAL_MINIMUM_WAGE_SETS = [
  {
    from: '2024-07',
    amounts: { I: 4_960_000, II: 4_410_000, III: 3_860_000, IV: 3_450_000 },
    basis: 'Nghị định 74/2024/NĐ-CP',
    officialUrl: 'https://vanban.chinhphu.vn/?pageid=27160&docid=210507',
    clause: 'Điều 3 Nghị định 74/2024/NĐ-CP; Điều 58 Luật Việc làm',
    scope: 'Lương tối thiểu vùng I-IV và trần 20 lần đóng BHTN từ 01/07/2024',
  },
  {
    from: '2026-01',
    amounts: { I: 5_310_000, II: 4_730_000, III: 4_140_000, IV: 3_700_000 },
    basis: 'Nghị định 293/2025/NĐ-CP',
    officialUrl: 'https://vanban.chinhphu.vn',
    clause: 'Nghị định 293/2025/NĐ-CP; Điều 58 Luật Việc làm',
    scope: 'Lương tối thiểu vùng I-IV và trần 20 lần đóng BHTN từ 01/01/2026',
  },
];

export const INSURANCE_RATES = {
  employee: { social: 0.08, health: 0.015, unemployment: 0.01 },
  employer: { social: 0.175, health: 0.03, unemployment: 0.01, unionFee: 0.02 },
  basis: 'Luật BHXH 41/2024/QH15, Luật BHYT, Luật Việc làm, Luật Công đoàn 50/2024/QH15; tỷ lệ BHXH của doanh nghiệp gồm 0,5% tai nạn lao động, bệnh nghề nghiệp; kinh phí công đoàn 2% chỉ tính chi phí doanh nghiệp, không trừ lương người lao động',
  officialUrl: 'https://vanban.chinhphu.vn/?pageid=27160&docid=210617',
  clause: 'Điều 32 và Điều 33 Luật BHXH 41/2024/QH15; Điều 29 Luật Công đoàn 50/2024/QH15',
  scope: 'Người lao động làm việc theo hợp đồng lao động từ đủ 1 tháng trở lên',
};

export const INSURANCE_CAP_MULTIPLIER = 20;
export const REGIONS = ['I', 'II', 'III', 'IV'];

export function normalizePeriod(value) {
  const text = String(value || '').trim();
  const iso = /^(\d{4})-(\d{1,2})$/.exec(text);
  const local = /^(\d{1,2})[/-](\d{4})$/.exec(text);
  const year = iso ? iso[1] : local ? local[2] : '';
  const month = Number(iso ? iso[2] : local ? local[1] : 0);
  if (!year || month < 1 || month > 12) throw new Error('Kỳ lương phải có dạng YYYY-MM hoặc MM/YYYY.');
  return `${year}-${String(month).padStart(2, '0')}`;
}

function pickSet(sets, period) {
  let chosen = null;
  for (const set of sets) if (set.from <= period) chosen = set;
  return chosen;
}

export function payrollParameters(periodInput, region) {
  const period = normalizePeriod(periodInput);
  if (period < FIRST_SUPPORTED_PERIOD) throw new Error(`Chưa hỗ trợ tính lương cho kỳ trước ${FIRST_SUPPORTED_PERIOD}.`);
  if (!REGIONS.includes(region)) throw new Error('Vùng lương tối thiểu phải là I, II, III hoặc IV.');
  const pit = pickSet(PIT_PARAMETER_SETS, period);
  const baseSalary = pickSet(BASE_SALARY_SETS, period);
  const minimumWage = pickSet(REGIONAL_MINIMUM_WAGE_SETS, period);
  return {
    period, region, pit,
    baseSalaryReference: baseSalary.amount,
    socialHealthCap: INSURANCE_CAP_MULTIPLIER * baseSalary.amount,
    regionalMinimumWage: minimumWage.amounts[region],
    unemploymentCap: INSURANCE_CAP_MULTIPLIER * minimumWage.amounts[region],
    legalBasis: [pit.basis, baseSalary.basis, minimumWage.basis, INSURANCE_RATES.basis],
    legalReferences: [
      { key: 'pit', effectiveFrom: pit.from, basis: pit.basis, clause: pit.clause, scope: pit.scope, officialUrl: pit.officialUrl },
      { key: 'reference_salary', effectiveFrom: baseSalary.from, basis: baseSalary.basis, clause: baseSalary.clause, scope: baseSalary.scope, officialUrl: baseSalary.officialUrl },
      { key: 'regional_minimum_wage', effectiveFrom: minimumWage.from, basis: minimumWage.basis, clause: minimumWage.clause, scope: minimumWage.scope, officialUrl: minimumWage.officialUrl },
      { key: 'insurance_rates', effectiveFrom: '2025-07', basis: INSURANCE_RATES.basis, clause: INSURANCE_RATES.clause, scope: INSURANCE_RATES.scope, officialUrl: INSURANCE_RATES.officialUrl },
    ],
    rates: INSURANCE_RATES,
  };
}

export function progressiveTax(taxableIncome, brackets) {
  let remaining = Math.max(0, taxableIncome);
  let previousLimit = 0;
  let tax = 0;
  for (const bracket of brackets) {
    const width = bracket.upTo - previousLimit;
    const part = Math.min(remaining, width);
    tax += part * bracket.rate;
    remaining -= part;
    previousLimit = bracket.upTo;
    if (remaining <= 0) break;
  }
  return Math.round(tax);
}

// Đếm người phụ thuộc đang được giảm trừ trong kỳ lương, theo ngày bắt đầu và kết thúc đăng ký.
export function countActiveDependents(familyMembers, periodInput) {
  const period = normalizePeriod(periodInput);
  const [year, month] = period.split('-').map(Number);
  const periodStart = `${period}-01`;
  const periodEnd = `${period}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`;
  if (!Array.isArray(familyMembers)) return 0;
  return familyMembers.filter((member) => {
    if (!member || member.isDependent !== true) return false;
    // Người phụ thuộc nhân viên tự khai chỉ được tính sau khi quản trị viên xác minh hồ sơ (Thông tư 111/2013 Điều 9); hồ sơ cũ chưa có cờ vẫn tính.
    if (member.dependentVerified === false) return false;
    const start = String(member.dependentStartDate || '').slice(0, 10);
    const end = String(member.dependentEndDate || '').slice(0, 10);
    if (start && start > periodEnd) return false;
    if (end && end < periodStart) return false;
    return true;
  }).length;
}

function readAmount(value, label) {
  const number = value === undefined || value === null || value === '' ? 0 : Number(value);
  if (!Number.isFinite(number) || number < 0 || !Number.isSafeInteger(Math.round(number))) throw new Error(`${label} phải là số tiền không âm hợp lệ.`);
  return Math.round(number);
}

// Lương theo ngày công, làm thêm giờ và làm đêm: Bộ luật Lao động 2019 Điều 98, 106, 107 và Nghị định 145/2020/NĐ-CP Điều 55, 56, 57
// (tiền lương giờ lấy lương thực trả chia cho số giờ làm việc bình thường của tháng).
// - Làm thêm giờ ban ngày: ít nhất 150% ngày thường, 200% ngày nghỉ hằng tuần, 300% ngày lễ, tết, ngày nghỉ có hưởng lương.
// - Làm việc ban đêm (22 giờ đến 6 giờ sáng) trong giờ làm việc bình thường: trả thêm ít nhất 30% lương giờ.
// - Làm thêm giờ ban đêm: mức làm thêm + 30% + 20% lương giờ của công việc làm ban ngày hôm đó. Ngày thường không làm thêm ban ngày thì
//   20% tính trên 100% (tổng 200%), có làm thêm ban ngày thì tính trên 150% (tổng 210%); ngày nghỉ hằng tuần 270%; ngày lễ, tết 390%.
// Làm thêm không quá 40 giờ một tháng (Điều 107).
// Các tỷ lệ lấy từ các bài đăng trích dẫn văn bản; chưa đối chiếu được văn bản gốc, cần kiểm tra trước khi quyết toán thật.
export const STANDARD_DAILY_HOURS = 8;
export const OVERTIME_RATES = { weekday: 1.5, weekend: 2, holiday: 3 };
export const MONTHLY_OVERTIME_LIMIT_HOURS = 40;
export const OVERTIME_LEGAL_BASIS = ['Bộ luật Lao động 2019 Điều 98, 106 và 107', 'Nghị định 145/2020/NĐ-CP Điều 55, 56 và 57'];
// Từng loại giờ do bảng công ghi nhận: tỷ lệ trả (phần trăm lương giờ, số nguyên để không sai số) và loại giờ chỉ trả phần cộng thêm.
const HOUR_KINDS = [
  { field: 'otHoursWeekday', label: 'Giờ làm thêm ngày thường', percent: 150 },
  { field: 'otHoursWeekend', label: 'Giờ làm thêm ngày nghỉ hằng tuần', percent: 200 },
  { field: 'otHoursHoliday', label: 'Giờ làm thêm ngày lễ, tết', percent: 300 },
  { field: 'nightHours', label: 'Giờ làm việc ban đêm', percent: 30, premiumOnly: true },
  { field: 'otNightHoursWeekday', label: 'Giờ làm thêm ban đêm ngày thường', percent: 150 + 30 + 20 },
  { field: 'otNightHoursWeekdayAfterOt', label: 'Giờ làm thêm ban đêm ngày thường sau làm thêm ban ngày', percent: 150 + 30 + 30 },
  { field: 'otNightHoursWeekend', label: 'Giờ làm thêm ban đêm ngày nghỉ hằng tuần', percent: 200 + 30 + 40 },
  { field: 'otNightHoursHoliday', label: 'Giờ làm thêm ban đêm ngày lễ, tết', percent: 300 + 30 + 60 },
];
export const OVERTIME_HOUR_FIELDS = HOUR_KINDS.map((kind) => kind.field);

function readQuantity(value, label, { positive = false, max = Infinity } = {}) {
  const number = value === undefined || value === null || value === '' ? 0 : Number(value);
  if (!Number.isFinite(number) || number < 0 || number > max || (positive && number <= 0)) throw new Error(`${label} không hợp lệ.`);
  return number;
}

/**
 * Lương cơ bản theo ngày công thực tế và tiền làm thêm giờ của một tháng.
 * - Lương tính theo ngày công = lương cơ bản x ngày hưởng lương / ngày công chuẩn; ngày hưởng lương vượt ngày công chuẩn không
 *   làm tăng lương cơ bản (phần làm thêm phải ghi vào giờ làm thêm).
 * - Tiền làm thêm và làm đêm = lương giờ x số giờ x tỷ lệ của từng loại giờ (xem HOUR_KINDS); lương giờ = lương cơ bản của hợp đồng /
 *   ngày công chuẩn / 8 giờ. Các giờ này nhập theo từng trường của OVERTIME_HOUR_FIELDS, thiếu thì coi là 0.
 * - Điều 4 và Điều 29 Luật Thuế TNCN 109/2025/QH15 áp dụng theo kỳ và tình trạng cư trú.
 */
export function workdayPay({ baseSalary, standardDays, payDays, period, residency, ...hoursByField }) {
  const base = readAmount(baseSalary, 'Lương cơ bản');
  const standard = readQuantity(standardDays, 'Ngày công chuẩn', { positive: true, max: 31 });
  const paid = readQuantity(payDays, 'Ngày công hưởng lương', { max: 31 });
  const warnings = [];
  const counted = Math.min(paid, standard);
  if (paid > standard) warnings.push(`Ngày hưởng lương ${paid} vượt ngày công chuẩn ${standard}; chỉ tính ${standard} ngày, phần còn lại cần ghi nhận là giờ làm thêm.`);
  const proratedBase = Math.round(base * counted / standard);
  const hourly = base / standard / STANDARD_DAILY_HOURS;
  const lines = {};
  let pay = 0, exempt = 0, overtimeHours = 0;
  for (const kind of HOUR_KINDS) {
    const hours = readQuantity(hoursByField[kind.field], kind.label, { max: 744 });
    const amount = Math.round(hourly * hours * kind.percent / 100);
    lines[kind.field] = { hours, pay: amount };
    pay += amount;
    exempt += amount - (kind.premiumOnly ? 0 : Math.round(hourly * hours));
    if (!kind.premiumOnly) overtimeHours += hours;
  }
  const fullExemptionFrom = residency === 'non_resident' ? '2026-07' : '2026-01';
  if (period && normalizePeriod(period) >= fullExemptionFrom) {
    // Giờ đêm trong ca đã có phần lương giờ chuẩn trong lương theo ngày công.
    const nightBase = Math.min(proratedBase, Math.round(hourly * lines.nightHours.hours));
    exempt = pay + nightBase;
  }
  if (overtimeHours > MONTHLY_OVERTIME_LIMIT_HOURS) warnings.push(`Giờ làm thêm trong tháng ${overtimeHours} vượt giới hạn ${MONTHLY_OVERTIME_LIMIT_HOURS} giờ (Bộ luật Lao động 2019 Điều 107).`);
  const sum = (fields, key) => fields.reduce((total, field) => total + lines[field][key], 0);
  const nightOvertime = HOUR_KINDS.filter((kind) => kind.field.startsWith('otNightHours')).map((kind) => kind.field);
  return {
    standardDays: standard, payDays: counted, proratedBase, hourlyWage: Math.round(hourly),
    overtime: {
      weekdayHours: lines.otHoursWeekday.hours, weekendHours: lines.otHoursWeekend.hours, holidayHours: lines.otHoursHoliday.hours,
      nightHours: lines.nightHours.hours, nightOvertimeHours: sum(nightOvertime, 'hours'),
      weekdayPay: lines.otHoursWeekday.pay, weekendPay: lines.otHoursWeekend.pay, holidayPay: lines.otHoursHoliday.pay,
      nightPay: lines.nightHours.pay, nightOvertimePay: sum(nightOvertime, 'pay'),
      pay, exempt, totalHours: overtimeHours, lines,
      legalBasis: OVERTIME_LEGAL_BASIS,
    },
    warnings,
  };
}

/**
 * Tính một phiếu lương tháng.
 * - baseSalary, allowance, bonus, overtimePay: thu nhập chịu thuế trong tháng.
 * - insuranceSalary: tiền lương đóng bảo hiểm, mặc định bằng baseSalary.
 * - exemptIncome: phần thu nhập miễn thuế trong tổng thu nhập (ví dụ phụ cấp được miễn theo quy định).
 */
export function calculatePayslip(input) {
  const params = payrollParameters(input.period, input.region);
  const baseSalary = readAmount(input.baseSalary, 'Lương cơ bản');
  const allowance = readAmount(input.allowance, 'Phụ cấp');
  const bonus = readAmount(input.bonus, 'Thưởng');
  const overtimePay = readAmount(input.overtimePay, 'Tiền làm thêm giờ');
  const exemptIncome = readAmount(input.exemptIncome, 'Thu nhập miễn thuế');
  const insuranceSalary = input.insuranceSalary === undefined || input.insuranceSalary === null || input.insuranceSalary === ''
    ? baseSalary : readAmount(input.insuranceSalary, 'Lương đóng bảo hiểm');
  const dependents = Math.max(0, Math.floor(Number(input.dependents) || 0));
  const gross = baseSalary + allowance + bonus + overtimePay;
  if (exemptIncome > gross) throw new Error('Thu nhập miễn thuế không được lớn hơn tổng thu nhập.');

  const socialBase = Math.min(insuranceSalary, params.socialHealthCap);
  // Người lao động nước ngoài không thuộc đối tượng bảo hiểm thất nghiệp (Luật Việc làm): unemploymentInsured = false.
  const unemploymentBase = input.unemploymentInsured === false ? 0 : Math.min(insuranceSalary, params.unemploymentCap);
  const employee = {
    social: Math.round(socialBase * INSURANCE_RATES.employee.social),
    health: Math.round(socialBase * INSURANCE_RATES.employee.health),
    unemployment: Math.round(unemploymentBase * INSURANCE_RATES.employee.unemployment),
  };
  const advanceDeduction = readAmount(input.advanceDeduction, 'Tạm ứng lương');
  const otherDeduction = readAmount(input.otherDeduction, 'Khấu trừ khác');
  const includeUnionFee = input.includeUnionFee === true;
  const employer = {
    social: Math.round(socialBase * INSURANCE_RATES.employer.social),
    health: Math.round(socialBase * INSURANCE_RATES.employer.health),
    unemployment: Math.round(unemploymentBase * INSURANCE_RATES.employer.unemployment),
    unionFee: includeUnionFee ? Math.round(socialBase * INSURANCE_RATES.employer.unionFee) : 0,
  };
  const employeeInsurance = employee.social + employee.health + employee.unemployment;
  const employerInsurance = employer.social + employer.health + employer.unemployment;
  const employerTotalCost = gross + employerInsurance + employer.unionFee;

  // Cá nhân không cư trú (residency = 'non_resident'): thuế 20% trên thu nhập chịu thuế từ tiền lương, không giảm trừ gia cảnh, bảo hiểm (Luật Thuế TNCN Điều 25).
  const nonResident = input.residency === 'non_resident';
  const familyDeduction = nonResident ? 0 : params.pit.personalDeduction + dependents * params.pit.dependentDeduction;
  const taxableIncome = nonResident ? Math.max(0, gross - exemptIncome) : Math.max(0, gross - exemptIncome - employeeInsurance - familyDeduction);
  const tax = nonResident ? Math.round(taxableIncome * 0.2) : progressiveTax(taxableIncome, params.pit.brackets);
  const netSalary = gross - employeeInsurance - tax - advanceDeduction - otherDeduction;
  const warnings = [];
  if (insuranceSalary > 0 && insuranceSalary < params.regionalMinimumWage) {
    warnings.push(`Lương đóng bảo hiểm thấp hơn lương tối thiểu vùng ${params.region} (${params.regionalMinimumWage.toLocaleString('vi-VN')} đồng).`);
  }
  if (insuranceSalary === 0) warnings.push('Lương đóng bảo hiểm bằng 0, không phát sinh bảo hiểm bắt buộc.');
  const formulaLines = [
    { code: 'BASE', label: 'Lương cơ bản kỳ tính lương', category: 'income', formula: 'Theo hợp đồng lao động và ngày công hưởng lương', source: 'Hợp đồng / Bảng công đã khóa', amount: baseSalary },
    { code: 'ALLOWANCE', label: 'Phụ cấp', category: 'income', formula: 'Tổng phụ cấp kỳ lương', source: 'Hồ sơ lương / Bảng tính', amount: allowance },
    { code: 'BONUS', label: 'Thưởng và hoa hồng', category: 'income', formula: 'Thưởng + hoa hồng đã chốt trong kỳ', source: 'Khen thưởng / Hoa hồng', amount: bonus },
    { code: 'OVERTIME', label: 'Tiền làm thêm và làm đêm', category: 'income', formula: 'Lương giờ x số giờ x tỷ lệ theo BLLĐ 2019 Điều 98', source: 'Bảng công đã khóa', amount: overtimePay },
    { code: 'GROSS', label: 'Tổng thu nhập gộp (Gross)', category: 'income', formula: 'Lương cơ bản + Phụ cấp + Thưởng + Làm thêm', source: 'Tổng hợp thu nhập', amount: gross },
    { code: 'EMP_BHXH', label: 'BHXH người lao động (8%)', category: 'employee_deduction', formula: `min(${insuranceSalary.toLocaleString('vi-VN')}, ${params.socialHealthCap.toLocaleString('vi-VN')}) x 8%`, source: 'Luật BHXH 41/2024/QH15', amount: employee.social },
    { code: 'EMP_BHYT', label: 'BHYT người lao động (1,5%)', category: 'employee_deduction', formula: `min(${insuranceSalary.toLocaleString('vi-VN')}, ${params.socialHealthCap.toLocaleString('vi-VN')}) x 1,5%`, source: 'Luật BHYT', amount: employee.health },
    { code: 'EMP_BHTN', label: 'BHTN người lao động (1%)', category: 'employee_deduction', formula: input.unemploymentInsured === false ? 'Không thuộc đối tượng BHTN (0đ)' : `min(${insuranceSalary.toLocaleString('vi-VN')}, ${params.unemploymentCap.toLocaleString('vi-VN')}) x 1%`, source: 'Luật Việc làm', amount: employee.unemployment },
    { code: 'PIT', label: nonResident ? 'Thuế TNCN không cư trú (20%)' : 'Thuế TNCN lũy tiến từng phần', category: 'tax', formula: nonResident ? `(${gross.toLocaleString('vi-VN')} - ${exemptIncome.toLocaleString('vi-VN')}) x 20%` : `Thu nhập tính thuế ${taxableIncome.toLocaleString('vi-VN')}đ (giảm trừ ${familyDeduction.toLocaleString('vi-VN')}đ, ${dependents} NPT)`, source: params.pit.basis, amount: tax },
    ...(advanceDeduction > 0 ? [{ code: 'ADVANCE', label: 'Khấu trừ tạm ứng lương', category: 'employee_deduction', formula: 'Theo phiếu tạm ứng đã duyệt', source: 'Sổ tạm ứng', amount: advanceDeduction }] : []),
    ...(otherDeduction > 0 ? [{ code: 'OTHER_DED', label: 'Khấu trừ khác', category: 'employee_deduction', formula: 'Theo quyết định khấu trừ', source: 'Bảng lương', amount: otherDeduction }] : []),
    { code: 'NET', label: 'Thực lĩnh (Net)', category: 'net', formula: 'Gross - BH NLĐ - Thuế TNCN - Tạm ứng - Khấu trừ khác', source: 'Phiếu lương', amount: netSalary },
    { code: 'COMP_BHXH', label: 'BHXH doanh nghiệp (17,5%)', category: 'employer_cost', formula: `${socialBase.toLocaleString('vi-VN')} x 17,5% (không trừ lương NLĐ)`, source: 'Luật BHXH 41/2024/QH15', amount: employer.social },
    { code: 'COMP_BHYT', label: 'BHYT doanh nghiệp (3%)', category: 'employer_cost', formula: `${socialBase.toLocaleString('vi-VN')} x 3% (không trừ lương NLĐ)`, source: 'Luật BHYT', amount: employer.health },
    { code: 'COMP_BHTN', label: 'BHTN doanh nghiệp (1%)', category: 'employer_cost', formula: `${unemploymentBase.toLocaleString('vi-VN')} x 1% (không trừ lương NLĐ)`, source: 'Luật Việc làm', amount: employer.unemployment },
    ...(includeUnionFee ? [{ code: 'COMP_KPCD', label: 'Kinh phí công đoàn doanh nghiệp (2%)', category: 'employer_cost', formula: `${socialBase.toLocaleString('vi-VN')} x 2% (không trừ lương NLĐ)`, source: 'Luật Công đoàn 50/2024/QH15', amount: employer.unionFee }] : []),
  ];
  return {
    period: params.period, region: params.region, gross, baseSalary, allowance, bonus, overtimePay, exemptIncome,
    insuranceSalary, socialHealthBase: socialBase, unemploymentBase,
    employeeInsurance: { ...employee, total: employeeInsurance },
    employerInsurance: { ...employer, total: employerInsurance, totalWithUnion: employerInsurance + employer.unionFee },
    employerTotalCost,
    dependents, familyDeduction, taxableIncome, tax, residency: nonResident ? 'non_resident' : 'resident',
    advanceDeduction, otherDeduction,
    insuranceDeduction: employeeInsurance, taxDeduction: tax,
    netSalary,
    formulaLines,
    warnings, legalBasis: params.legalBasis, legalReferences: params.legalReferences,
  };
}

export function validatePayrollReadiness({ period, region, employee, basis = 'fixed', timesheet = null }) {
  const missingFields = [];
  try {
    normalizePeriod(period);
  } catch {
    missingFields.push('period');
  }
  if (!REGIONS.includes(String(region || ''))) missingFields.push('region');
  if (!employee?.id && !employee?.employeeCode) missingFields.push('employeeId');
  const baseSalary = Number(employee?.salaryBase ?? employee?.baseSalary ?? 0);
  if (!Number.isFinite(baseSalary) || baseSalary <= 0) missingFields.push('baseSalary');
  if (basis === 'attendance') {
    if (!timesheet) missingFields.push('lockedTimesheet');
    else if (timesheet.status !== 'Đã khóa công') missingFields.push('timesheetLockStatus');
  }
  return {
    ready: missingFields.length === 0,
    missingFields,
    message: missingFields.length
      ? `Thiếu yếu tố bắt buộc để chốt lương: ${missingFields.join(', ')}.`
      : 'Đủ điều kiện tính và chốt lương.',
  };
}
