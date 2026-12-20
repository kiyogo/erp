// Hồ sơ lao động doanh nghiệp. Luật BHXH 41/2024/QH15, Điều 28, 31, 43, 45, 51, 53, 60.
// Điều 139 Bộ luật Lao động, Điều 29 Luật Dân số 113/2025/QH15 và Điều 2 Nghị định 168/2026/NĐ-CP.
// Giới hạn thời gian trên hồ sơ không thay thế xác nhận đủ điều kiện hưởng của cơ quan BHXH.
import { addMonthsIso } from './disciplineRules.mjs';
import { normalizePeriod, payrollParameters } from './payrollRules.mjs';

export const ADJUST_TYPES = ['Báo tăng mới', 'Báo giảm hẳn', 'Điều chỉnh tăng lương', 'Nghỉ thai sản', 'Nghỉ ốm dài ngày'];
export const REGIME_TYPES = ['Ốm đau ngắn ngày', 'Thai sản khi sinh con', 'Thai sản (6 tháng)', 'Dưỡng sức sau sinh', 'Khám thai định kỳ'];
export const REGISTRATION_DEADLINE_DAYS = 30;


export function normalizeInsuranceMonth(value) {
  return normalizePeriod(String(value || '').replace(/^\s*tháng\s*/i, ''));
}

// Mức lương đóng mới của hồ sơ D02: không thấp hơn lương tối thiểu vùng (trừ báo giảm hẳn), vượt trần thì chỉ đóng bằng trần.
export function adjustmentSalaryCheck({ adjustType, newSalary, region, month, filingDate, participationDate }) {
  const warnings = [];
  let params;
  try { params = payrollParameters(month, region); } catch (error) { return { error: error.message, warnings }; }
  if (adjustType !== 'Báo giảm hẳn' && newSalary < params.regionalMinimumWage) {
    return { error: `Mức lương đóng ${newSalary.toLocaleString('vi-VN')} đồng thấp hơn lương tối thiểu vùng ${region} (${params.regionalMinimumWage.toLocaleString('vi-VN')} đồng) của tháng ${month}.`, warnings };
  }
  if (newSalary > params.socialHealthCap) warnings.push(`Mức lương vượt trần: bảo hiểm xã hội, y tế chỉ tính trên mức trần ${params.socialHealthCap.toLocaleString('vi-VN')} đồng (20 lần mức tham chiếu).`);
  if (newSalary > params.unemploymentCap) warnings.push(`Bảo hiểm thất nghiệp chỉ tính trên mức trần ${params.unemploymentCap.toLocaleString('vi-VN')} đồng (20 lần lương tối thiểu vùng ${region}).`);
  if (adjustType === 'Báo tăng mới' && filingDate) {
    if (!participationDate) {
      warnings.push('Thiếu ngày bắt đầu thuộc diện tham gia BHXH bắt buộc. Chưa thể kiểm tra thời hạn đăng ký 30 ngày.');
    } else {
      const deadline = new Date(participationDate + 'T00:00:00Z');
      deadline.setUTCDate(deadline.getUTCDate() + REGISTRATION_DEADLINE_DAYS);
      if (filingDate > deadline.toISOString().slice(0, 10)) {
        warnings.push('Đã quá 30 ngày từ ngày thuộc diện tham gia BHXH bắt buộc. Kiểm tra hạn nộp, ngày nghỉ và biên nhận theo Điều 28 Luật BHXH.');
      }
    }
  }
  return { error: '', warnings };
}

// Tính trọn tháng theo lịch. Nếu tháng đích thiếu ngày tương ứng, tính hết ngày cuối tháng đó.
function calendarDays(start, months) {
  const next = addMonthsIso(start, months);
  return (Date.parse(next) - Date.parse(start)) / 86400000 + Number(next.slice(8) < start.slice(8));
}

export function regimeDaysProblem(record, sickDaysThisYear = 0) {
  const { regimeType, leaveDays, startDate, childrenCount, birthDate, previousLivingChildren,
    contributionMonths, workCondition, recoveryCase, visitNumber } = record;
  if (!REGIME_TYPES.includes(regimeType)) return 'Loại chế độ hưởng không hợp lệ.';
  if (!Number.isSafeInteger(leaveDays * 2) || leaveDays <= 0) return 'Số ngày nghỉ phải dương và theo nửa ngày.';
  if (regimeType === 'Ốm đau ngắn ngày') {
    if (!Number.isSafeInteger(contributionMonths) || contributionMonths < 0 || !['normal', 'special'].includes(workCondition)) {
      return 'Khai đủ số tháng đóng BHXH bắt buộc và điều kiện làm việc.';
    }
    const limit = (contributionMonths < 180 ? 30 : contributionMonths < 360 ? 40 : 60) + (workCondition === 'special' ? 10 : 0);
    if (sickDaysThisYear + leaveDays > limit) return `Tổng ngày ốm đau ngắn ngày vượt ${limit} ngày làm việc trong năm. Các hồ sơ khác đã kê ${sickDaysThisYear} ngày.`;
    const yearEnd = startDate.slice(0, 4) + '-12-31';
    if (leaveDays > (Date.parse(yearEnd) - Date.parse(startDate)) / 86400000 + 1) return 'Tách số ngày ốm đau theo từng năm dương lịch.';
    return '';
  }
  if (regimeType === 'Khám thai định kỳ') {
    if (!Number.isInteger(visitNumber) || visitNumber < 1 || visitNumber > 5) return 'Khai lần khám thai từ 1 đến 5 trong thai kỳ.';
    return leaveDays > 2 ? 'Mỗi lần khám thai được nghỉ tối đa 2 ngày làm việc.' : '';
  }
  if (!Number.isInteger(leaveDays)) return 'Nghỉ sinh và dưỡng sức sau sinh tính theo ngày trọn.';
  if (regimeType === 'Dưỡng sức sau sinh') {
    const max = recoveryCase === 'multiple' ? 10 : recoveryCase === 'surgery' ? 7 : recoveryCase === 'other' ? 5 : 0;
    if (!max) return 'Chọn trường hợp dưỡng sức sau sinh.';
    return leaveDays > max ? `Trường hợp dưỡng sức này được nghỉ tối đa ${max} ngày liên tục, kể cả ngày nghỉ.` : '';
  }
  if (!Number.isSafeInteger(childrenCount) || childrenCount < 1 || !Number.isSafeInteger(previousLivingChildren) || previousLivingChildren < 0) {
    return 'Khai số con sinh lần này và số con đẻ còn sống trước lần sinh này.';
  }
  if (!birthDate || birthDate < startDate || birthDate > addMonthsIso(startDate, 2)) return 'Ngày sinh phải nằm trong khoảng từ ngày bắt đầu nghỉ đến hết 2 tháng sau đó.';
  const secondChild = birthDate >= '2026-07-01' && previousLivingChildren === 1;
  const months = (secondChild ? 7 : 6) + childrenCount - 1;
  if (months > (9999 - Number(startDate.slice(0, 4))) * 12) return 'Số con hoặc ngày bắt đầu nghỉ không hợp lệ.';
  const max = calendarDays(startDate, months);
  return leaveDays > max ? `Thời gian nghỉ sinh tối đa ${months} tháng theo lịch, tương ứng ${max} ngày từ ngày bắt đầu nghỉ.` : '';
}

/**
 * Kiểm tra khoảng thời gian hiệu lực tham gia BHXH của cùng một employeeId không được chồng lấn.
 * Cho phép khoảng liền kề (ví dụ 2026-01-01..2026-06-30 và 2026-07-01..).
 */
export function validateInsuranceIntervals(existingIntervals, candidateInterval) {
  const empId = String(candidateInterval?.employeeId || candidateInterval?.empCode || '').trim();
  const start = String(candidateInterval?.effectiveFrom || candidateInterval?.startDate || '').slice(0, 10);
  const end = String(candidateInterval?.effectiveTo || candidateInterval?.endDate || '').slice(0, 10) || '9999-12-31';
  const currentKey = String(candidateInterval?.key || candidateInterval?.id || '').trim();
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    return { valid: false, error: 'Ngày bắt đầu hiệu lực bảo hiểm phải có dạng YYYY-MM-DD.' };
  }
  if (end !== '9999-12-31' && (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start)) {
    return { valid: false, error: 'Ngày kết thúc hiệu lực bảo hiểm không được trước ngày bắt đầu.' };
  }
  for (const item of (Array.isArray(existingIntervals) ? existingIntervals : [])) {
    if (!item) continue;
    const itemKey = String(item.key || item.id || '').trim();
    if (currentKey && itemKey && itemKey === currentKey) continue;
    const itemEmpId = String(item.employeeId || item.empCode || '').trim();
    if (!empId || itemEmpId !== empId) continue;
    if (String(item.status || '') === 'Đã hủy') continue;
    const itemStart = String(item.effectiveFrom || item.startDate || '').slice(0, 10);
    const itemEnd = String(item.effectiveTo || item.endDate || '').slice(0, 10) || '9999-12-31';
    if (!itemStart) continue;
    if (start <= itemEnd && itemStart <= end) {
      return {
        valid: false,
        conflictKey: itemKey,
        error: `Khoảng hiệu lực bảo hiểm (${start} đến ${end === '9999-12-31' ? 'hiện tại' : end}) bị chồng lấn với hồ sơ đã có (${itemStart} đến ${itemEnd === '9999-12-31' ? 'hiện tại' : itemEnd}).`,
      };
    }
  }
  return { valid: true, error: '' };
}
