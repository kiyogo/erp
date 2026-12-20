import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustmentSalaryCheck, normalizeInsuranceMonth, regimeDaysProblem } from '../insuranceRules.mjs';

test('tháng áp dụng nhận YYYY-MM, MM/YYYY và "Tháng MM/YYYY"', () => {
  assert.equal(normalizeInsuranceMonth('2026-09'), '2026-09');
  assert.equal(normalizeInsuranceMonth('Tháng 09/2026'), '2026-09');
  assert.throws(() => normalizeInsuranceMonth('09-2026x'));
});

test('mức lương đóng: sàn lương tối thiểu vùng, trần 20 lần, hạn báo tăng 30 ngày', () => {
  assert.match(adjustmentSalaryCheck({ adjustType: 'Điều chỉnh tăng lương', newSalary: 5_000_000, region: 'I', month: '2026-03' }).error, /5\.310\.000/);
  assert.equal(adjustmentSalaryCheck({ adjustType: 'Điều chỉnh tăng lương', newSalary: 5_000_000, region: 'IV', month: '2026-03' }).error, '');
  assert.equal(adjustmentSalaryCheck({ adjustType: 'Báo giảm hẳn', newSalary: 0, region: 'I', month: '2026-03' }).error, '');
  assert.match(adjustmentSalaryCheck({ adjustType: 'Điều chỉnh tăng lương', newSalary: 60_000_000, region: 'I', month: '2026-03' }).warnings[0], /46\.800\.000/);
  assert.match(adjustmentSalaryCheck({ adjustType: 'Điều chỉnh tăng lương', newSalary: 60_000_000, region: 'I', month: '2026-08' }).warnings[0], /50\.600\.000/);
  assert.match(adjustmentSalaryCheck({ adjustType: 'Báo tăng mới', newSalary: 10_000_000, region: 'I', month: '2026-03', filingDate: '2026-04-15', participationDate: '2026-03-15' }).warnings[0], /30 ngày/);
  assert.deepEqual(adjustmentSalaryCheck({ adjustType: 'Báo tăng mới', newSalary: 10_000_000, region: 'I', month: '2026-03', filingDate: '2026-04-14', participationDate: '2026-03-15' }).warnings, []);
  assert.match(adjustmentSalaryCheck({ adjustType: 'Báo tăng mới', newSalary: 10_000_000, region: 'V', month: '2026-03' }).error, /Vùng/);
});

test('không giả định ngày đầu tháng là ngày thuộc diện đăng ký BHXH', () => {
  const adjustment = { adjustType: 'Báo tăng mới', newSalary: 10_000_000, region: 'I', month: '2026-03', filingDate: '2026-04-15' };
  assert.match(adjustmentSalaryCheck(adjustment).warnings[0], /Chưa thể/);
  assert.deepEqual(adjustmentSalaryCheck({ ...adjustment, participationDate: '2026-03-27' }).warnings, []);
});

test('ốm đau ngắn ngày theo nhóm công việc, thời gian đóng và tổng đã kê', () => {
  for (const [contributionMonths, ordinary] of [[0, 30], [179, 30], [180, 40], [359, 40], [360, 60]]) {
    for (const workCondition of ['normal', 'special']) {
      const limit = ordinary + (workCondition === 'special' ? 10 : 0);
      const claim = { regimeType: 'Ốm đau ngắn ngày', startDate: '2026-02-01', contributionMonths, workCondition, leaveDays: 0.5 };
      assert.equal(regimeDaysProblem(claim, limit - 0.5), '');
      assert.match(regimeDaysProblem(claim, limit), new RegExp(limit + ' ngày'));
      assert.match(regimeDaysProblem({ ...claim, startDate: '2026-12-31', leaveDays: 2 }), /từng năm/);
    }
  }
});

test('thai sản tính theo tháng lịch và ngày sinh, phân biệt sinh đôi với sinh con thứ hai', () => {
  const mother = { regimeType: 'Thai sản khi sinh con', startDate: '2026-06-01', birthDate: '2026-07-01', previousLivingChildren: 1, childrenCount: 1 };
  for (const [details, days] of [
    [{ birthDate: '2026-06-30' }, 183], [{}, 214], [{ previousLivingChildren: 0 }, 183],
    [{ previousLivingChildren: 2 }, 183], [{ previousLivingChildren: 0, childrenCount: 2 }, 214],
    [{ childrenCount: 2 }, 245], [{ startDate: '2027-08-31', birthDate: '2027-09-01', previousLivingChildren: 0 }, 183],
  ]) {
    assert.equal(regimeDaysProblem({ ...mother, ...details, leaveDays: days }), '');
    assert.match(regimeDaysProblem({ ...mother, ...details, leaveDays: days + 1 }), /tháng theo lịch/);
  }
  assert.match(regimeDaysProblem({ ...mother, birthDate: '2026-08-02', leaveDays: 180 }), /2 tháng/);
  assert.match(regimeDaysProblem({ ...mother, childrenCount: 0, leaveDays: 180 }), /số con/);
});

test('dưỡng sức sau sinh 5, 7 hoặc 10 ngày và kiểm tra số thứ tự lần khám', () => {
  for (const [recoveryCase, leaveDays] of [['other', 5], ['surgery', 7], ['multiple', 10]]) {
    const item = { regimeType: 'Dưỡng sức sau sinh', recoveryCase, leaveDays };
    assert.equal(regimeDaysProblem(item), '');
    assert.match(regimeDaysProblem({ ...item, leaveDays: leaveDays + 1 }), /tối đa/);
  }
  const exam = { regimeType: 'Khám thai định kỳ', visitNumber: 5, leaveDays: 2 };
  assert.equal(regimeDaysProblem(exam), '');
  assert.match(regimeDaysProblem({ ...exam, visitNumber: 6 }), /1 đến 5/);
  assert.match(regimeDaysProblem({ ...exam, leaveDays: 3 }), /2 ngày/);
  assert.match(regimeDaysProblem({ regimeType: 'Khác', leaveDays: 1 }), /không hợp lệ/);
});

test('căn cứ đổi số ngày phải được đưa vào nội dung hồ sơ ký, giữ trường cũ khi không có dữ liệu mới', async () => {
  const { filingBytes } = await import('../hrSignature.mjs');
  const packet = (record, format) => filingBytes({ format }, 'company', 'partner', 'HSB', record).toString();
  const original = { key: 'HSB', claimCode: 'HSB', leaveDays: 180 };
  assert.ok(!packet(original, 'cms').includes('previousLivingChildren'));
  const next = { ...original, birthDate: '2026-07-01', previousLivingChildren: 0 };
  assert.equal(JSON.parse(packet(next, 'cms')).values.previousLivingChildren, 0);
  assert.match(packet(next, 'xml'), /<birthDate>"2026-07-01"<\/birthDate>/);
  assert.notEqual(packet(next, 'cms'), packet({ ...next, previousLivingChildren: 1 }, 'cms'));
});
