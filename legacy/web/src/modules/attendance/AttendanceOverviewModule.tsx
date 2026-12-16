import React, { useEffect, useMemo, useState } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import {
  ClockCircleOutlined,
  ReloadOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { Alert, Button, message, Select } from '../../custom-ui';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { employeesApi, type EnterpriseEmployee } from '../../api/endpoints';
import { dataService, type LeaveRequest } from '../../services/dataService';
import { attendanceDate } from './attendanceRules';

// ===== Date Helper Utilities =====
const pad2 = (n: number) => String(n).padStart(2, '0');
const formatDMY = (d: Date) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;

function getOverviewDateRanges(referenceDateStr = attendanceDate()) {
  const [yStr, mStr, dStr] = referenceDateStr.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10) - 1; // 0-indexed month
  const d = parseInt(dStr, 10);

  const startOfMonth = new Date(y, m, 1);
  const endOfMonth = new Date(y, m + 1, 0);

  // Subtitle format: (DD/MM/YYYY - DD/MM/YYYY)
  const monthRangeText = `(${formatDMY(startOfMonth)} - ${formatDMY(endOfMonth)})`;

  // Rolling 5-week interval: Monday of the week containing start of month
  const dayOfWeek = (startOfMonth.getDay() + 6) % 7; // Monday = 0, Sunday = 6
  const rollingStart = new Date(y, m, 1 - dayOfWeek);
  const rollingEnd = new Date(rollingStart.getTime() + 34 * 86400000); // 35 days (5 weeks) ending on Sunday
  const rollingWeeksText = `(${formatDMY(rollingStart)} - ${formatDMY(rollingEnd)})`;

  // Tomorrow calculation
  const tomorrowDate = new Date(y, m, d + 1);
  const tomorrowYMD = `${tomorrowDate.getFullYear()}-${pad2(tomorrowDate.getMonth() + 1)}-${pad2(tomorrowDate.getDate())}`;

  // Yesterday calculation
  const yesterdayDate = new Date(y, m, d - 1);
  const yesterdayYMD = `${yesterdayDate.getFullYear()}-${pad2(yesterdayDate.getMonth() + 1)}-${pad2(yesterdayDate.getDate())}`;

  // Các khoảng thời gian dùng cho bộ lọc: hôm nay, tuần này (thứ 2 đến chủ nhật), tháng này và các kỳ liền trước, liền sau.
  const ymd = (date: Date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  const weekOffset = (new Date(y, m, d).getDay() + 6) % 7;
  const weekRange = (shiftDays: number): [string, string] => [ymd(new Date(y, m, d - weekOffset + shiftDays)), ymd(new Date(y, m, d - weekOffset + shiftDays + 6))];
  const monthRange = (shiftMonths: number): [string, string] => [ymd(new Date(y, m + shiftMonths, 1)), ymd(new Date(y, m + shiftMonths + 1, 0))];
  const periods: Record<string, [string, string]> = {
    today: [referenceDateStr, referenceDateStr], yesterday: [yesterdayYMD, yesterdayYMD], tomorrow: [tomorrowYMD, tomorrowYMD],
    week: weekRange(0), prevWeek: weekRange(-7), nextWeek: weekRange(7),
    month: monthRange(0), prevMonth: monthRange(-1), nextMonth: monthRange(1),
  };

  return {
    periods,
    todayYMD: referenceDateStr,
    tomorrowYMD,
    yesterdayYMD,
    startOfMonthYMD: `${y}-${pad2(m + 1)}-01`,
    endOfMonthYMD: `${y}-${pad2(m + 1)}-${pad2(endOfMonth.getDate())}`,
    monthRangeText,
    rollingWeeksText,
  };
}

// ===== Empty State Component =====
const EmptyIllustration: React.FC = () => (
  <div className="kiyovn-empty-box">
    <svg width="48" height="44" viewBox="0 0 56 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M4 44H52" stroke="#CBD5E1" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="10" y="24" width="8" height="20" rx="1.5" fill="#CBD5E1" />
      <rect x="24" y="14" width="8" height="30" rx="1.5" fill="#94A3B8" />
      <rect x="38" y="28" width="8" height="16" rx="1.5" fill="#CBD5E1" />
    </svg>
    <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
      Không có dữ liệu trong kỳ
    </div>
  </div>
);

const InlinePeriodSelect: React.FC<{
  value: string;
  options: { label: string; value: string }[];
  onChange: (val: string) => void;
}> = ({ value, options, onChange }) => {
  return (
    <Select
      value={value}
      options={options}
      onChange={onChange}
      style={{ width: 122 }}
    />
  );
};

export const AttendanceOverviewModule: React.FC = () => {
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [timesheets, setTimesheets] = useState<any[]>([]);
  const [overtime, setOvertime] = useState<any[]>([]);
  const [rawLogs, setRawLogs] = useState<any[]>([]);
  const [orgUnits, setOrgUnits] = useState<any[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const [overtimeLoadFailed, setOvertimeLoadFailed] = useState(false);
  const [timesheetLoadFailed, setTimesheetLoadFailed] = useState(false);
  const [leaveLoadFailed, setLeaveLoadFailed] = useState(false);

  // Period filters for top cards
  const [latePeriod, setLatePeriod] = useState<'today' | 'week' | 'month'>('today');
  const [actualLeavePeriod, setActualLeavePeriod] = useState<'today' | 'week' | 'month'>('today');
  const [plannedLeavePeriod, setPlannedLeavePeriod] = useState<'tomorrow' | 'next_week' | 'next_month'>('tomorrow');

  const dateRanges = useMemo(() => getOverviewDateRanges(), []);

  const loadData = async () => {
    setSyncing(true);
    try {
      const results = await Promise.allSettled([
        employeesApi.getAll(),
        dataService.refreshGenericData('leave_requests'),
        dataService.refreshGenericData('employee_timesheets'),
        dataService.refreshGenericData('attendance_overtime'),
        dataService.refreshGenericData('attendance_raw_data'),
        dataService.refreshGenericData('business_org_units'),
      ]);

      const sourceLabels = [
        'Danh sách nhân sự',
        'Đơn nghỉ phép',
        'Bảng công',
        'Giờ làm thêm',
        'Dữ liệu chấm công',
        'Đơn vị tổ chức',
      ];
      const failed: string[] = [];
      results.forEach((res, idx) => {
        if (res.status === 'rejected') failed.push(sourceLabels[idx]);
      });

      setFailedSources(failed);
      setLeaveLoadFailed(results[1].status === 'rejected');
      setTimesheetLoadFailed(results[2].status === 'rejected');
      setOvertimeLoadFailed(results[3].status === 'rejected');

      if (results[0].status === 'fulfilled') setEmployees(results[0].value?.data?.data || []);
      if (results[1].status === 'fulfilled') setLeaveRequests(Array.isArray(results[1].value) ? results[1].value : []);
      if (results[2].status === 'fulfilled') setTimesheets(Array.isArray(results[2].value) ? results[2].value : []);
      if (results[3].status === 'fulfilled') setOvertime(Array.isArray(results[3].value) ? results[3].value : []);
      if (results[4].status === 'fulfilled') setRawLogs(Array.isArray(results[4].value) ? results[4].value : []);
      if (results[5].status === 'fulfilled') setOrgUnits(Array.isArray(results[5].value) ? results[5].value : (dataService.getGenericData('business_org_units') || []));

      if (failed.length === sourceLabels.length) {
        message.error('Không thể tải tổng quan chấm công.');
      }
    } catch {
      message.error('Không thể tải tổng quan chấm công.');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    void loadData();
    const unsub = dataService.subscribe(() => {
      setLeaveRequests(dataService.getLeaveRequests());
      setTimesheets(dataService.getEmployeeTimesheets());
      setOvertime(dataService.getEmployeeOvertime());
      setOrgUnits(dataService.getGenericData('business_org_units') || []);
    });
    return unsub;
  }, []);

  // Organization Unit Display: taken from admin/business/org-units; if none exists, do not display
  const orgUnitName = useMemo(() => {
    const list = Array.isArray(orgUnits) ? orgUnits : [];
    const active = list.filter((u: any) => u && u.status !== 'Tạm ngưng' && u.name);
    if (active.length === 0) return '';
    // Find primary / root org unit
    const root = active.find((u: any) => !u.parentUnit || u.parentUnit === 'root' || u.parentUnit === '-' || u.parentUnit === '');
    return (root?.name || active[0]?.name || '').trim();
  }, [orgUnits]);

  // Subtitle formatters: if orgUnitName exists: `${orgUnitName} - (range)`, otherwise: `(range)`
  const orgMonthSubtitle = orgUnitName ? `${orgUnitName} - ${dateRanges.monthRangeText}` : dateRanges.monthRangeText;
  const orgRollingSubtitle = orgUnitName ? `${orgUnitName} - ${dateRanges.rollingWeeksText}` : dateRanges.rollingWeeksText;

  // ===== Real Data Calculations =====

  // 1. Top Card: Đi muộn, về sớm
  const lateEarlyStats = useMemo(() => {
    const isLateOrEarly = (record: any) => {
      if (!record) return false;
      const status = String(record.status || '').toLowerCase();
      if (status.includes('muộn') || status.includes('sớm')) return true;
      if (Number(record.lateMinutes || 0) > 0 || Number(record.earlyMinutes || 0) > 0) return true;
      return false;
    };
    const countIn = ([from, to]: [string, string]) => timesheets.filter((t) => t.date >= from && t.date <= to && isLateOrEarly(t)).length;
    const previous = latePeriod === 'today' ? 'yesterday' : latePeriod === 'week' ? 'prevWeek' : 'prevMonth';
    const count = countIn(dateRanges.periods[latePeriod]);
    return { value: count, trend: Math.abs(count - countIn(dateRanges.periods[previous])) };
  }, [timesheets, latePeriod, dateRanges]);

  // 2. Top Card: Thực tế nghỉ
  const actualLeaveStats = useMemo(() => {
    const countIn = ([from, to]: [string, string]) => leaveRequests.filter((req) => req.status === 'Đã duyệt' && req.startDate <= to && req.endDate >= from).length;
    const previous = actualLeavePeriod === 'today' ? 'yesterday' : actualLeavePeriod === 'week' ? 'prevWeek' : 'prevMonth';
    const count = countIn(dateRanges.periods[actualLeavePeriod]);
    return { value: count, trend: Math.abs(count - countIn(dateRanges.periods[previous])) };
  }, [leaveRequests, actualLeavePeriod, dateRanges]);

  // 3. Top Card: Kế hoạch nghỉ
  const plannedLeaveStats = useMemo(() => {
    const [from, to] = dateRanges.periods[plannedLeavePeriod === 'tomorrow' ? 'tomorrow' : plannedLeavePeriod === 'next_week' ? 'nextWeek' : 'nextMonth'];
    const count = leaveRequests.filter((req) => req.status === 'Đã duyệt' && req.startDate <= to && req.endDate >= from).length;
    return { value: count, trend: 0 };
  }, [leaveRequests, plannedLeavePeriod, dateRanges]);

  // 4. Tình hình nghỉ theo phòng ban
  const leaveByDepartment = useMemo(() => {
    const approvedInMonth = leaveRequests.filter(
      (req) => req.status === 'Đã duyệt' && req.startDate <= dateRanges.endOfMonthYMD && req.endDate >= dateRanges.startOfMonthYMD
    );
    const map = new Map<string, number>();
    approvedInMonth.forEach((item) => {
      const dept = item.department?.trim() || 'Khác';
      map.set(dept, (map.get(dept) || 0) + (Number(item.daysCount) || 1));
    });
    return Array.from(map.entries()).map(([dept, days]) => ({ dept, days }));
  }, [leaveRequests, dateRanges]);

  // 5. Tình hình nghỉ theo thời gian
  const leaveByTime = useMemo(() => {
    const approvedInMonth = leaveRequests.filter(
      (req) => req.status === 'Đã duyệt' && req.startDate <= dateRanges.endOfMonthYMD && req.endDate >= dateRanges.startOfMonthYMD
    );
    const map = new Map<string, number>();
    approvedInMonth.forEach((item) => {
      const dateKey = item.startDate?.slice(5) || 'Khác';
      map.set(dateKey, (map.get(dateKey) || 0) + (Number(item.daysCount) || 1));
    });
    return Array.from(map.entries()).map(([date, days]) => ({ date, days }));
  }, [leaveRequests, dateRanges]);

  // 6. Phân tích loại nghỉ
  const leaveTypesAnalysis = useMemo(() => {
    const approvedInMonth = leaveRequests.filter(
      (req) => req.status === 'Đã duyệt' && req.startDate <= dateRanges.endOfMonthYMD && req.endDate >= dateRanges.startOfMonthYMD
    );
    const map = new Map<string, number>();
    approvedInMonth.forEach((item) => {
      const type = item.leaveType?.trim() || 'Nghỉ phép năm';
      map.set(type, (map.get(type) || 0) + 1);
    });
    const total = approvedInMonth.length || 1;
    return Array.from(map.entries()).map(([name, count]) => ({
      name,
      count,
      percent: Math.round((count / total) * 100),
    }));
  }, [leaveRequests, dateRanges]);

  // 7. Nhân viên nghỉ nhiều nhất
  const topEmployeesLeave = useMemo(() => {
    const approvedInMonth = leaveRequests.filter(
      (req) => req.status === 'Đã duyệt' && req.startDate <= dateRanges.endOfMonthYMD && req.endDate >= dateRanges.startOfMonthYMD
    );
    const map = new Map<string, { name: string; dept: string; days: number }>();
    approvedInMonth.forEach((item) => {
      const key = item.employeeName || item.code;
      const prev = map.get(key) || { name: item.employeeName, dept: item.department || '', days: 0 };
      prev.days += Number(item.daysCount) || 1;
      map.set(key, prev);
    });
    return Array.from(map.values())
      .sort((a, b) => b.days - a.days)
      .slice(0, 5);
  }, [leaveRequests, dateRanges]);

  // 8. Nhân viên đi muộn, về sớm nhiều nhất
  const topEmployeesLateEarly = useMemo(() => {
    const inMonth = timesheets.filter((t) => {
      if (t.date < dateRanges.startOfMonthYMD || t.date > dateRanges.endOfMonthYMD) return false;
      const status = String(t.status || '').toLowerCase();
      return status.includes('muộn') || status.includes('sớm') || Number(t.lateMinutes || 0) > 0 || Number(t.earlyMinutes || 0) > 0;
    });
    const map = new Map<string, { name: string; dept: string; count: number }>();
    inMonth.forEach((item) => {
      const key = item.employeeName || item.employeeCode || 'NV';
      const prev = map.get(key) || { name: item.employeeName || key, dept: item.department || '', count: 0 };
      prev.count += 1;
      map.set(key, prev);
    });
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [timesheets, dateRanges]);

  // 9. Tình hình đi muộn về sớm theo thời gian
  const lateEarlyByTime = useMemo(() => {
    const inMonth = timesheets.filter((t) => {
      if (t.date < dateRanges.startOfMonthYMD || t.date > dateRanges.endOfMonthYMD) return false;
      const status = String(t.status || '').toLowerCase();
      return status.includes('muộn') || status.includes('sớm') || Number(t.lateMinutes || 0) > 0 || Number(t.earlyMinutes || 0) > 0;
    });
    const map = new Map<string, number>();
    inMonth.forEach((item) => {
      const dateKey = item.date || 'Khác';
      map.set(dateKey, (map.get(dateKey) || 0) + 1);
    });
    return Array.from(map.entries()).map(([date, count]) => ({ date, count }));
  }, [timesheets, dateRanges]);

  // 10. Tình hình đi muộn về sớm theo phòng ban
  const lateEarlyByDept = useMemo(() => {
    const inMonth = timesheets.filter((t) => {
      if (t.date < dateRanges.startOfMonthYMD || t.date > dateRanges.endOfMonthYMD) return false;
      const status = String(t.status || '').toLowerCase();
      return status.includes('muộn') || status.includes('sớm') || Number(t.lateMinutes || 0) > 0 || Number(t.earlyMinutes || 0) > 0;
    });
    const map = new Map<string, number>();
    inMonth.forEach((item) => {
      const dept = item.department || 'Khác';
      map.set(dept, (map.get(dept) || 0) + 1);
    });
    return Array.from(map.entries()).map(([dept, count]) => ({ dept, count }));
  }, [timesheets, dateRanges]);

  // 11. Tần suất đi muộn, về sớm
  const lateEarlyFrequency = useMemo(() => {
    const inMonth = timesheets.filter((t) => {
      if (t.date < dateRanges.startOfMonthYMD || t.date > dateRanges.endOfMonthYMD) return false;
      const status = String(t.status || '').toLowerCase();
      return status.includes('muộn') || status.includes('sớm') || Number(t.lateMinutes || 0) > 0 || Number(t.earlyMinutes || 0) > 0;
    });
    if (inMonth.length === 0) return [];
    const empCounts = new Map<string, number>();
    inMonth.forEach((t) => {
      const key = t.employeeCode || t.employeeName || 'NV';
      empCounts.set(key, (empCounts.get(key) || 0) + 1);
    });
    let tier1 = 0; // 1 lần
    let tier2 = 0; // 2-3 lần
    let tier3 = 0; // 4-5 lần
    let tier4 = 0; // >5 lần
    empCounts.forEach((cnt) => {
      if (cnt === 1) tier1++;
      else if (cnt <= 3) tier2++;
      else if (cnt <= 5) tier3++;
      else tier4++;
    });
    return [
      { tier: '1 lần', count: tier1 },
      { tier: '2-3 lần', count: tier2 },
      { tier: '4-5 lần', count: tier3 },
      { tier: '>5 lần', count: tier4 },
    ].filter((item) => item.count > 0);
  }, [timesheets, dateRanges]);

  // 12. Tình hình làm thêm theo phòng ban
  const overtimeByDept = useMemo(() => {
    const approvedOT = overtime.filter((ot) => {
      const st = String(ot.status || '');
      return st === 'Đã duyệt OT' || st === 'Đã duyệt';
    });
    const map = new Map<string, number>();
    approvedOT.forEach((ot) => {
      const dept = ot.department || 'Khác';
      const hours = Number(ot.totalHours ?? ot.hours) || 0;
      map.set(dept, (map.get(dept) || 0) + hours);
    });
    return Array.from(map.entries()).map(([dept, hours]) => ({ dept, hours }));
  }, [overtime]);

  // 13. Tình hình làm thêm theo thời gian
  const overtimeByTime = useMemo(() => {
    const approvedOT = overtime.filter((ot) => {
      const st = String(ot.status || '');
      return st === 'Đã duyệt OT' || st === 'Đã duyệt';
    });
    const map = new Map<string, number>();
    approvedOT.forEach((ot) => {
      const dateKey = ot.otDate || ot.date || 'Khác';
      const hours = Number(ot.totalHours ?? ot.hours) || 0;
      map.set(dateKey, (map.get(dateKey) || 0) + hours);
    });
    return Array.from(map.entries()).map(([date, hours]) => ({ date, hours }));
  }, [overtime]);

  // 14. Nhân viên làm thêm nhiều nhất
  const topEmployeesOvertime = useMemo(() => {
    const approvedOT = overtime.filter((ot) => {
      const st = String(ot.status || '');
      return st === 'Đã duyệt OT' || st === 'Đã duyệt';
    });
    const map = new Map<string, { name: string; dept: string; hours: number }>();
    approvedOT.forEach((item) => {
      const key = item.employeeName || item.employeeCode || 'NV';
      const prev = map.get(key) || { name: item.employeeName || key, dept: item.department || '', hours: 0 };
      prev.hours += Number(item.totalHours ?? item.hours) || 0;
      map.set(key, prev);
    });
    return Array.from(map.values())
      .sort((a, b) => b.hours - a.hours)
      .slice(0, 5);
  }, [overtime]);

  const cardStyle: React.CSSProperties = {
    background: 'var(--bg-surface, #FFFFFF)',
    border: '1px solid var(--border-color, #E2E8F0)',
    borderRadius: 8,
    padding: '16px 18px',
    display: 'flex',
    flexDirection: 'column',
    minHeight: 220,
    boxSizing: 'border-box',
  };

  const topCardStyle: React.CSSProperties = {
    background: 'var(--bg-surface, #FFFFFF)',
    border: '1px solid var(--border-color, #E2E8F0)',
    borderRadius: 8,
    padding: '16px 18px',
    boxSizing: 'border-box',
  };

  return (
    <div className="kiyovn-overview-page">
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="attendance" /></div>
      <div className="kiyovn-overview-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h1 className="kiyovn-overview-title">Tổng quan chấm công</h1>
          <HelpGuideButton guideKey="attendance_overview" />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ExportMenuButton
            label="Xuất"
            fileName={`Tong_quan_cham_cong_${dateRanges.todayYMD}`}
            title="Tổng quan chấm công"
            getMatrix={() => ({
              headers: ['Chỉ tiêu chấm công', 'Giá trị', 'Ghi chú'],
              rows: [
                ['Đi muộn, về sớm', lateEarlyStats.value, lateEarlyStats.trend],
                ['Thực tế nghỉ', actualLeaveStats.value, actualLeaveStats.trend],
                ['Kế hoạch nghỉ', plannedLeaveStats.value, plannedLeaveStats.trend],
                ['Tổng số nhân sự theo dõi', employees.length, ''],
              ],
            })}
          />
          <Button icon={<ReloadOutlined spin={syncing} />} loading={syncing} onClick={() => void loadData()}>
            Làm mới
          </Button>
        </div>
      </div>

      {failedSources.length > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={`Chưa tải được ${failedSources.length} nguồn dữ liệu: ${failedSources.join(', ')}. Số liệu có thể chưa đầy đủ.`}
          action={<Button onClick={() => void loadData()}>Thử lại</Button>}
        />
      )}

      {/* ROW 1: 3 TOP SUMMARY CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
        <div style={topCardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13.5, color: 'var(--text-muted, #64748B)' }}>Đi muộn, về sớm</span>
            <InlinePeriodSelect
              value={latePeriod}
              options={[
                { label: 'Hôm nay', value: 'today' },
                { label: 'Tuần này', value: 'week' },
                { label: 'Tháng này', value: 'month' },
              ]}
              onChange={(v: any) => setLatePeriod(v)}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
            <div>
              <div style={{ fontSize: timesheetLoadFailed ? 14 : 26, color: '#D97706', lineHeight: 1.2 }}>
                {timesheetLoadFailed ? 'Thiếu dữ liệu bảng công' : lateEarlyStats.value}
              </div>
            </div>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'var(--color-accent-soft, #E0F2F1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ClockCircleOutlined style={{ fontSize: 18, color: '#009688' }} />
            </div>
          </div>
        </div>

        <div style={topCardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13.5, color: 'var(--text-muted, #64748B)' }}>Thực tế nghỉ</span>
            <InlinePeriodSelect
              value={actualLeavePeriod}
              options={[
                { label: 'Hôm nay', value: 'today' },
                { label: 'Tuần này', value: 'week' },
                { label: 'Tháng này', value: 'month' },
              ]}
              onChange={(v: any) => setActualLeavePeriod(v)}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
            <div>
              <div style={{ fontSize: leaveLoadFailed ? 14 : 26, color: leaveLoadFailed ? '#D97706' : 'var(--text-primary, #0F172A)', lineHeight: 1.2 }}>
                {leaveLoadFailed ? 'Thiếu dữ liệu nghỉ phép' : actualLeaveStats.value}
              </div>
            </div>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'var(--color-accent-soft, #E0F2F1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#009688" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            </div>
          </div>
        </div>

        <div style={topCardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13.5, color: 'var(--text-muted, #64748B)' }}>Kế hoạch nghỉ</span>
            <InlinePeriodSelect
              value={plannedLeavePeriod}
              options={[
                { label: 'Ngày mai', value: 'tomorrow' },
                { label: 'Tuần tới', value: 'next_week' },
                { label: 'Tháng tới', value: 'next_month' },
              ]}
              onChange={(v: any) => setPlannedLeavePeriod(v)}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
            <div>
              <div style={{ fontSize: leaveLoadFailed ? 14 : 26, color: leaveLoadFailed ? '#D97706' : '#009688', lineHeight: 1.2 }}>
                {leaveLoadFailed ? 'Thiếu dữ liệu nghỉ phép' : plannedLeaveStats.value}
              </div>
            </div>
            <div style={{ width: 34, height: 34, borderRadius: 8, background: 'var(--color-accent-soft, #E0F2F1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#009688" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <circle cx="12" cy="15" r="3" />
                <polyline points="12 14 12 15 13 15" />
              </svg>
            </div>
          </div>
        </div>
      </div>

      {/* ROW 2: 2 CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 14 }}>
        {/* Tình hình nghỉ theo phòng ban */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Tình hình nghỉ theo phòng ban</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 3 }}>
              Tất cả đơn vị - {dateRanges.monthRangeText}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 1 }}>Đơn vị tính: Ngày công</div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {leaveByDepartment.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {leaveByDepartment.map((item) => (
                  <div key={item.dept} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)', fontWeight: 400 }}>{item.dept}</span>
                    <span style={{ fontSize: 12, color: '#009688', fontWeight: 400 }}>{item.days} ngày</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Tình hình nghỉ theo thời gian */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Tình hình nghỉ theo thời gian</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 3 }}>
              Tất cả đơn vị - {dateRanges.rollingWeeksText}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 1 }}>Đơn vị tính: Ngày công</div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {leaveByTime.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {leaveByTime.map((item) => (
                  <div key={item.date} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)', fontWeight: 400 }}>{item.date}</span>
                    <span style={{ fontSize: 12, color: '#009688', fontWeight: 400 }}>{item.days} ngày</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ROW 3: 3 CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
        {/* Phân tích loại nghỉ */}
        <div style={cardStyle}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Phân tích loại nghỉ</span>
              <div style={{ display: 'flex', gap: 8, color: 'var(--text-muted, #64748B)' }}>
                <ReloadOutlined
                  spin={syncing}
                  onClick={() => void loadData()}
                  style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-muted, #64748B)' }}
                />
                <SettingOutlined
                  onClick={() => window.location.assign('/admin/attendance/requests/plans')}
                  style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-muted, #64748B)' }}
                />
              </div>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 3 }}>
              Tất cả đơn vị - {dateRanges.monthRangeText}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 1 }}>Đơn vị tính: Đơn</div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {leaveTypesAnalysis.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {leaveTypesAnalysis.map((item) => (
                  <div key={item.name}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                      <span style={{ color: 'var(--text-secondary, #475569)' }}>{item.name}</span>
                      <span style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{item.count} đơn ({item.percent}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Nhân viên nghỉ nhiều nhất */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Nhân viên nghỉ nhiều nhất</div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-muted, #64748B)',
                marginTop: 3,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={orgMonthSubtitle}
            >
              {orgMonthSubtitle}
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {topEmployeesLeave.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {topEmployeesLeave.map((emp, i) => (
                  <div key={emp.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>{i + 1}. {emp.name} ({emp.dept})</span>
                    <span style={{ fontWeight: 400, color: '#D97706' }}>{emp.days} ngày</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Nhân viên đi muộn, về sớm nhiều nhất */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Nhân viên đi muộn, về sớm nhiều nhất</div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-muted, #64748B)',
                marginTop: 3,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={orgMonthSubtitle}
            >
              {orgMonthSubtitle}
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {topEmployeesLateEarly.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {topEmployeesLateEarly.map((emp, i) => (
                  <div key={emp.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>{i + 1}. {emp.name} ({emp.dept})</span>
                    <span style={{ fontWeight: 400, color: '#DC2626' }}>{emp.count} lần</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ROW 4: 3 CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
        {/* Tình hình đi muộn về sớm theo thời gian */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Tình hình đi muộn về sớm theo thời gian</div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-muted, #64748B)',
                marginTop: 3,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={orgRollingSubtitle}
            >
              {orgRollingSubtitle}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 1 }}>Đơn vị tính: Số lần</div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {lateEarlyByTime.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {lateEarlyByTime.map((item) => (
                  <div key={item.date} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>{item.date}</span>
                    <span style={{ fontWeight: 400, color: '#EA580C' }}>{item.count} lần</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Tình hình đi muộn về sớm theo phòng ban */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Tình hình đi muộn về sớm theo phòng ban</div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-muted, #64748B)',
                marginTop: 3,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={orgMonthSubtitle}
            >
              {orgMonthSubtitle}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 1 }}>Đơn vị tính: Số lần</div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {lateEarlyByDept.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {lateEarlyByDept.map((item) => (
                  <div key={item.dept} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>{item.dept}</span>
                    <span style={{ fontWeight: 400, color: '#EA580C' }}>{item.count} lần</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Tần suất đi muộn, về sớm */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Tần suất đi muộn, về sớm</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 3 }}>
              Tất cả đơn vị - {dateRanges.monthRangeText}
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {lateEarlyFrequency.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {lateEarlyFrequency.map((item) => (
                  <div key={item.tier} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>{item.tier}</span>
                    <span style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{item.count} người</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ROW 5: 3 CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
        {/* Tình hình làm thêm theo phòng ban */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Tình hình làm thêm theo phòng ban</div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-muted, #64748B)',
                marginTop: 3,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={orgMonthSubtitle}
            >
              {orgMonthSubtitle}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 1 }}>Đơn vị tính: Giờ</div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {overtimeLoadFailed ? (
              <div style={{ textAlign: 'center', color: '#D97706', fontSize: 13 }}>
                <div>Thiếu dữ liệu tăng ca</div>
                <Button style={{ marginTop: 8 }} onClick={() => void loadData()}>Thử lại</Button>
              </div>
            ) : overtimeByDept.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {overtimeByDept.map((item) => (
                  <div key={item.dept} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>{item.dept}</span>
                    <span style={{ color: '#009688' }}>{item.hours} giờ</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Tình hình làm thêm theo thời gian */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Tình hình làm thêm theo thời gian</div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-muted, #64748B)',
                marginTop: 3,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={orgRollingSubtitle}
            >
              {orgRollingSubtitle}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 1 }}>Đơn vị tính: Giờ</div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {overtimeLoadFailed ? (
              <div style={{ textAlign: 'center', color: '#D97706', fontSize: 13 }}>
                <div>Thiếu dữ liệu tăng ca</div>
                <Button style={{ marginTop: 8 }} onClick={() => void loadData()}>Thử lại</Button>
              </div>
            ) : overtimeByTime.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {overtimeByTime.map((item) => (
                  <div key={item.date} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>{item.date}</span>
                    <span style={{ color: '#009688' }}>{item.hours} giờ</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Nhân viên làm thêm nhiều nhất */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Nhân viên làm thêm nhiều nhất</div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-muted, #64748B)',
                marginTop: 3,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={orgMonthSubtitle}
            >
              {orgMonthSubtitle}
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {overtimeLoadFailed ? (
              <div style={{ textAlign: 'center', color: '#D97706', fontSize: 13 }}>
                <div>Thiếu dữ liệu tăng ca</div>
                <Button style={{ marginTop: 8 }} onClick={() => void loadData()}>Thử lại</Button>
              </div>
            ) : topEmployeesOvertime.length === 0 ? (
              <EmptyIllustration />
            ) : (
              <div style={{ width: '100%', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {topEmployeesOvertime.map((emp, i) => (
                  <div key={emp.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-secondary, #475569)' }}>{i + 1}. {emp.name} ({emp.dept})</span>
                    <span style={{ color: '#009688' }}>{emp.hours} giờ</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
