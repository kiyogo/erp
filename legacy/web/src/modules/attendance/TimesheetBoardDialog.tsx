import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { collectionsApi, EnterpriseEmployee, employeesApi } from '../../api/endpoints';
import { dataService, resolveCanonicalEntityId } from '../../services/dataService';
import { resolveEmployeeByValue } from '../hr/EmployeeSelect';

type TimesheetBoardDialogProps = {
  summary?: boolean;
  payroll?: boolean;
  onCreated?: () => void;
};

type LockedSummarySourceRow = {
  key: string;
  month?: string;
  employeeId?: string;
  employeeCode?: string;
  employeeName?: string;
  department?: string;
  position?: string;
  standardDays?: number;
  actualDays?: number;
  paidLeaveDays?: number;
  unpaidLeaveDays?: number;
  holidayDays?: number;
  otHoursWeekday?: number;
  otHoursWeekend?: number;
  otHoursHoliday?: number;
  nightHours?: number;
  totalPayDays?: number;
  attendanceRate?: number;
  status?: string;
};

const normalizeText = (value?: string) => String(value || '').trim().toLowerCase();

export async function fetchAllCollectionRows<T = any>(scope: string, pageSize = 200): Promise<T[]> {
  const all: T[] = [];
  let page = 1;
  const maxPages = 100;
  while (page <= maxPages) {
    const res = await collectionsApi.get<T>(scope, { page, limit: pageSize });
    const batch = Array.isArray(res.data?.data) ? res.data.data : [];
    all.push(...batch);
    const totalPages = Number(res.data?.pagination?.totalPages || 0);
    if (batch.length < pageSize || (totalPages > 0 && page >= totalPages)) break;
    page += 1;
  }
  return all;
}

export function computeTimesheetSnapshotFingerprint(rows: LockedSummarySourceRow[]): string {
  const normalized = rows
    .map((row) => [
      String(row.employeeId || row.employeeCode || row.key || '').trim().toLowerCase(),
      Number(row.totalPayDays) || 0,
      Number(row.actualDays) || 0,
      Number(row.paidLeaveDays) || 0,
      Number(row.unpaidLeaveDays) || 0,
      (Number(row.otHoursWeekday) || 0) + (Number(row.otHoursWeekend) || 0) + (Number(row.otHoursHoliday) || 0),
    ].join(':'))
    .sort()
    .join('|');
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `TSFP-${(hash >>> 0).toString(16).padStart(8, '0').toUpperCase()}-${rows.length}`;
}

export const TimesheetBoardDialog: React.FC<TimesheetBoardDialogProps> = ({
  summary = false,
  payroll = false,
  onCreated,
}) => {
  const today = new Date();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingSource, setLoadingSource] = useState(false);
  const [kind, setKind] = useState('Chấm công theo buổi');
  const [month, setMonth] = useState(String(today.getMonth() + 1).padStart(2, '0'));
  const [year, setYear] = useState(String(today.getFullYear()));
  const [startDate, setStartDate] = useState(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`);
  const [endDate, setEndDate] = useState('');
  const [name, setName] = useState('');
  const [fromAnother, setFromAnother] = useState(false);
  const [selectedUnits, setSelectedUnits] = useState<string[]>([]);
  const [orgUnits, setOrgUnits] = useState<any[]>([]);
  const [orgUnitsTotal, setOrgUnitsTotal] = useState(0);
  const [orgUnitsPage, setOrgUnitsPage] = useState(1);
  const [orgUnitsPageSize, setOrgUnitsPageSize] = useState(10);
  const [orgUnitsLoading, setOrgUnitsLoading] = useState(false);
  const orgUnitsReqRef = useRef(0);
  const orgUnitByKeyRef = useRef<Map<string, any>>(new Map());
  const [sourceSummaries, setSourceSummaries] = useState<LockedSummarySourceRow[]>([]);
  const [activeEmployees, setActiveEmployees] = useState<EnterpriseEmployee[]>([]);
  const [existingSnapshots, setExistingSnapshots] = useState<any[]>([]);

  useEffect(() => {
    if (!open) return;
    const reqId = ++orgUnitsReqRef.current;
    setOrgUnitsLoading(true);
    collectionsApi.get<any>('business_org_units', { page: orgUnitsPage, limit: orgUnitsPageSize }).then((res) => {
      if (reqId !== orgUnitsReqRef.current) return;
      const batch = Array.isArray(res.data?.data) ? res.data.data : [];
      const activeUnits = batch.filter((unit: any) => unit.status !== 'Tạm ngưng');
      activeUnits.forEach((unit: any) => {
        const key = String(unit.departmentId || unit.key || '');
        if (key) orgUnitByKeyRef.current.set(key, unit);
      });
      setOrgUnits(activeUnits);
      setOrgUnitsTotal(Number(res.data?.pagination?.total ?? activeUnits.length));
    }).catch(() => {
      if (reqId !== orgUnitsReqRef.current) return;
      const fallback = dataService.getOrgUnits().filter((unit) => unit.status !== 'Tạm ngưng');
      fallback.forEach((unit: any) => {
        const key = String(unit.departmentId || unit.key || '');
        if (key) orgUnitByKeyRef.current.set(key, unit);
      });
      const start = (orgUnitsPage - 1) * orgUnitsPageSize;
      setOrgUnits(fallback.slice(start, start + orgUnitsPageSize));
      setOrgUnitsTotal(fallback.length);
    }).finally(() => {
      if (reqId === orgUnitsReqRef.current) setOrgUnitsLoading(false);
    });
    return () => { orgUnitsReqRef.current += 1; };
  }, [open, orgUnitsPage, orgUnitsPageSize]);

  useEffect(() => {
    if (!open || !payroll) return;
    let active = true;
    const targetScope = summary ? 'finance_payroll_timesheet_summaries' : 'finance_payroll_timesheet_boards';
    const loadSources = async () => {
      setLoadingSource(true);
      try {
        const [summaryRes, employeesRes, snapshotsRes] = await Promise.allSettled([
          fetchAllCollectionRows<LockedSummarySourceRow>('attendance_timesheet_summary'),
          employeesApi.getAll().then((res) => Array.isArray(res.data?.data) ? res.data.data : []),
          fetchAllCollectionRows<any>(targetScope),
        ]);
        if (!active) return;

        if (summaryRes.status === 'fulfilled' && Array.isArray(summaryRes.value)) {
          setSourceSummaries(summaryRes.value);
        } else {
          const cached = dataService.getGenericData('attendance_timesheet_summary');
          setSourceSummaries(Array.isArray(cached) ? cached : []);
        }
        if (employeesRes.status === 'fulfilled' && Array.isArray(employeesRes.value) && employeesRes.value.length > 0) {
          setActiveEmployees(employeesRes.value.filter((emp) => emp.isActive !== false && String(emp.employeeCode || emp.code || '').toUpperCase() !== 'ADMIN-001'));
        } else {
          setActiveEmployees(dataService.getEmployeeDirectory().filter((emp) => emp.isActive !== false && String(emp.employeeCode || emp.code || '').toUpperCase() !== 'ADMIN-001'));
        }
        if (snapshotsRes.status === 'fulfilled' && Array.isArray(snapshotsRes.value)) {
          setExistingSnapshots(snapshotsRes.value);
        } else {
          setExistingSnapshots([]);
        }
      } finally {
        if (active) setLoadingSource(false);
      }
    };
    void loadSources();
    return () => { active = false; };
  }, [open, payroll, summary]);

  const period = `${year}-${String(month).padStart(2, '0')}`;

  const selectedUnitNameSet = useMemo(() => {
    const names = new Set<string>();
    for (const unitKey of selectedUnits) {
      const unit = orgUnitByKeyRef.current.get(unitKey) || orgUnits.find((u) => String(u.departmentId || u.key || '') === unitKey);
      if (unit?.name) names.add(normalizeText(unit.name));
    }
    return names;
  }, [orgUnits, selectedUnits]);

  const matchedLockedSummaries = useMemo(() => {
    if (!payroll) return [];
    return sourceSummaries.filter((row) => {
      if (row.status !== 'Đã khóa công') return false;
      if (row.month && row.month !== period) return false;
      if (selectedUnits.length > 0) {
        const rowDept = normalizeText(row.department);
        return selectedUnitNameSet.has(rowDept);
      }
      return true;
    });
  }, [payroll, sourceSummaries, period, selectedUnits, selectedUnitNameSet]);

  const pendingInPeriodCount = useMemo(() => {
    if (!payroll) return 0;
    return sourceSummaries.filter((row) => {
      if (row.status === 'Đã khóa công') return false;
      if (row.month && row.month !== period) return false;
      if (selectedUnits.length > 0) {
        return selectedUnitNameSet.has(normalizeText(row.department));
      }
      return true;
    }).length;
  }, [payroll, sourceSummaries, period, selectedUnits, selectedUnitNameSet]);

  const missingActiveEmployees = useMemo(() => {
    if (!payroll) return [];
    const scopedEmployees = selectedUnits.length > 0
      ? activeEmployees.filter((emp) => selectedUnitNameSet.has(normalizeText(emp.department)))
      : activeEmployees;
    const lockedIds = new Set<string>();
    const lockedCodes = new Set<string>();
    for (const row of matchedLockedSummaries) {
      if (row.employeeId) lockedIds.add(String(row.employeeId).trim());
      if (row.employeeCode) lockedCodes.add(normalizeText(row.employeeCode));
    }
    return scopedEmployees.filter((emp) => {
      const canonicalId = resolveCanonicalEntityId(emp);
      const code = normalizeText(emp.employeeCode || emp.code);
      return !(canonicalId && lockedIds.has(canonicalId)) && !(code && lockedCodes.has(code));
    });
  }, [payroll, activeEmployees, selectedUnits, selectedUnitNameSet, matchedLockedSummaries]);

  const nextSnapshotVersion = useMemo(() => {
    if (!payroll) return 1;
    const samePeriod = existingSnapshots.filter((item) => String(item.period || `${item.year}-${String(item.month || '').padStart(2, '0')}`) === period);
    const maxVersion = samePeriod.reduce((max, item) => Math.max(max, Number(item.snapshotVersion) || 0), samePeriod.length);
    return maxVersion + 1;
  }, [payroll, existingSnapshots, period]);

  const createBoard = async () => {
    if (saving) return;
    if (!name.trim()) {
      message.error('Vui lòng nhập tên bảng.');
      return;
    }
    if (!payroll && selectedUnits.length === 0) {
      message.error('Vui lòng chọn ít nhất một đơn vị áp dụng.');
      return;
    }
    if (!payroll && !summary && (!startDate || !endDate || endDate < startDate)) {
      message.error('Chọn khoảng ngày hợp lệ cho bảng chấm công.');
      return;
    }

    if (payroll) {
      if (matchedLockedSummaries.length === 0) {
        message.error(`Chưa có bảng công nào ở trạng thái "Đã khóa công" cho kỳ ${period}. Vui lòng khóa công tại phân hệ Chấm công trước khi chốt sang Tính lương.`);
        return;
      }
    }

    const scope = payroll
      ? summary ? 'finance_payroll_timesheet_summaries' : 'finance_payroll_timesheet_boards'
      : summary ? 'attendance_timesheet_board_summaries' : 'attendance_timesheet_boards';

    setSaving(true);
    try {
      const recordKey = crypto.randomUUID();
      if (payroll) {
        const snapshotRows = matchedLockedSummaries.map((row) => {
          const matchedEmp = row.employeeId
            ? resolveEmployeeByValue(activeEmployees, row.employeeId, 'id')
            : (row.employeeCode ? resolveEmployeeByValue(activeEmployees, row.employeeCode, 'code') : undefined);
          const canonicalEmployeeId = String(row.employeeId || (matchedEmp ? resolveCanonicalEntityId(matchedEmp) : '')).trim();
          return {
            key: row.key,
            employeeId: canonicalEmployeeId,
            employeeCode: row.employeeCode || matchedEmp?.employeeCode || matchedEmp?.code || '',
            employeeName: row.employeeName || matchedEmp?.name || matchedEmp?.fullName || '',
            department: row.department || matchedEmp?.department || '',
            position: row.position || matchedEmp?.position || '',
            standardDays: Number(row.standardDays) || 0,
            actualDays: Number(row.actualDays) || 0,
            paidLeaveDays: Number(row.paidLeaveDays) || 0,
            unpaidLeaveDays: Number(row.unpaidLeaveDays) || 0,
            holidayDays: Number(row.holidayDays) || 0,
            otHoursWeekday: Number(row.otHoursWeekday) || 0,
            otHoursWeekend: Number(row.otHoursWeekend) || 0,
            otHoursHoliday: Number(row.otHoursHoliday) || 0,
            nightHours: Number(row.nightHours) || 0,
            totalPayDays: Number(row.totalPayDays) || 0,
            attendanceRate: Number(row.attendanceRate) || 0,
            status: 'Đã khóa công',
          };
        });
        const totalPayDays = snapshotRows.reduce((sum, row) => sum + row.totalPayDays, 0);
        const totalActualDays = snapshotRows.reduce((sum, row) => sum + row.actualDays, 0);
        const totalOtHours = snapshotRows.reduce(
          (sum, row) => sum + row.otHoursWeekday + row.otHoursWeekend + row.otHoursHoliday,
          0,
        );
        const totalPaidLeaveDays = snapshotRows.reduce((sum, row) => sum + row.paidLeaveDays, 0);
        const totalUnpaidLeaveDays = snapshotRows.reduce((sum, row) => sum + row.unpaidLeaveDays, 0);
        const sourceFingerprint = computeTimesheetSnapshotFingerprint(snapshotRows);
        const resolvedUnitKeys = selectedUnits.length > 0
          ? selectedUnits
          : Array.from(new Set(snapshotRows.map((row) => row.department).filter(Boolean)));
        const missingEmployeeIds = missingActiveEmployees.map((emp) => resolveCanonicalEntityId(emp)).filter(Boolean);

        await collectionsApi.create(scope, {
          key: recordKey,
          name: name.trim(),
          type: 'Kế thừa bảng công đã khóa',
          month: String(month).padStart(2, '0'),
          year,
          period,
          sourcePeriod: period,
          snapshotVersion: nextSnapshotVersion,
          snapshotVersionLabel: `v${nextSnapshotVersion}`,
          sourceFingerprint,
          unitKeys: resolvedUnitKeys,
          sourceScope: 'attendance_timesheet_summary',
          sourceRecordKeys: snapshotRows.map((row) => row.key),
          lockedEmployeeCount: snapshotRows.length,
          missingEmployeeCount: missingActiveEmployees.length,
          missingEmployeeIds,
          totalPayDays,
          totalActualDays,
          totalPaidLeaveDays,
          totalUnpaidLeaveDays,
          totalOtHours,
          snapshotRows,
          snapshotLocked: true,
          snapshotStatus: 'Đã chốt từ chấm công',
          lockedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        }, recordKey);
        try {
          await dataService.refreshGenericData(scope);
        } catch (refreshError) {
          console.warn('Không thể làm mới bộ nhớ tạm bảng công lương:', refreshError);
        }
        setOpen(false);
        setName('');
        setSelectedUnits([]);
        message.success(`Đã tạo bản chụp cố định v${nextSnapshotVersion} từ ${snapshotRows.length} bản ghi chấm công đã khóa kỳ ${period}.`);
        onCreated?.();
      } else {
        await collectionsApi.create(scope, {
          key: recordKey,
          name: name.trim(),
          type: kind,
          month: String(month).padStart(2, '0'),
          year,
          period,
          startDate: summary ? undefined : startDate,
          endDate: summary ? undefined : endDate,
          unitKeys: selectedUnits,
          basedOnAnother: fromAnother,
          sourceScope: summary ? 'attendance_timesheet_summary' : 'employee_timesheets',
          createdAt: new Date().toISOString(),
        }, recordKey);
        try {
          await dataService.refreshGenericData(scope);
        } catch (refreshError) {
          console.warn('Không thể làm mới bộ nhớ tạm bảng công lương:', refreshError);
        }
        setOpen(false);
        setName('');
        setSelectedUnits([]);
        message.success(summary ? 'Đã tạo bảng tổng hợp chấm công nguồn.' : 'Đã tạo bảng chấm công nguồn.');
        onCreated?.();
      }
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không tạo được bảng chấm công.');
    } finally {
      setSaving(false);
    }
  };

  const buttonLabel = payroll
    ? (summary ? 'Chốt bản chụp tổng hợp tính lương' : 'Chốt bản chụp bảng công tính lương')
    : (summary ? 'Thêm tổng hợp chấm công' : 'Thêm bảng chấm công');

  const modalTitle = payroll
    ? (summary ? 'Chốt bản chụp bảng công tổng hợp từ Chấm công đã khóa' : 'Chốt bản chụp bảng công chi tiết từ Chấm công đã khóa')
    : (summary ? 'Thêm bảng tổng hợp chấm công nguồn' : 'Thêm bảng chấm công nguồn');

  return (
    <>
      <Button
        type={payroll ? 'primary' : 'default'}
        onClick={() => {
          if (payroll && !name) {
            setName(`Bản chụp công lương kỳ ${String(month).padStart(2, '0')}/${year}`);
          }
          setOrgUnitsPage(1);
          setOpen(true);
        }}
        style={payroll ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
      >
        {buttonLabel}
      </Button>
      <Modal
        title={modalTitle}
        open={open}
        onCancel={() => !saving && setOpen(false)}
        onOk={() => void createBoard()}
        okText={payroll ? 'Chốt bản chụp cố định' : 'Lưu'}
        cancelText="Hủy"
        okButtonProps={{
          loading: saving,
          disabled: saving || (payroll && matchedLockedSummaries.length === 0),
          style: { backgroundColor: '#009688', borderColor: '#009688' },
        }}
        width={760}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 8 }}>
          {payroll && (
            <>
              <Alert
                type={matchedLockedSummaries.length > 0 ? 'info' : 'warning'}
                showIcon
                message={`Nguồn dữ liệu duy nhất từ phân hệ Chấm công (Phiên bản dự kiến: v${nextSnapshotVersion})`}
                description={
                  loadingSource
                    ? 'Đang đối chiếu toàn bộ dữ liệu chấm công đã khóa (đã phân trang đầy đủ)...'
                    : matchedLockedSummaries.length > 0
                      ? `Tìm thấy ${matchedLockedSummaries.length} bản ghi chấm công ở trạng thái "Đã khóa công" cho kỳ ${period}${pendingInPeriodCount > 0 ? ` (còn ${pendingInPeriodCount} bản ghi đang chờ đối soát sẽ không được đưa vào bản chụp)` : ''}. Bản chụp sau khi tạo là bất biến để đối chiếu khi tính lương.`
                      : `Chưa có bản ghi nào ở trạng thái "Đã khóa công" cho kỳ ${period}. Kế toán tiền lương không nhập tay bảng công song song; vui lòng hoàn tất đối soát và khóa công tại phân hệ Chấm công trước.`
                }
              />
              {!loadingSource && missingActiveEmployees.length > 0 && (
                <Alert
                  type="warning"
                  showIcon
                  message={`Cảnh báo: ${missingActiveEmployees.length} nhân sự đang làm việc chưa có bảng công đã khóa kỳ ${period}`}
                  description={`Danh sách chưa khóa công: ${missingActiveEmployees.slice(0, 8).map((emp) => `${emp.name || emp.fullName} (${emp.employeeCode || emp.code})`).join(', ')}${missingActiveEmployees.length > 8 ? ` và ${missingActiveEmployees.length - 8} nhân sự khác` : ''}. Phân hệ Lương sẽ chặn chốt kỳ lương cho đến khi hoàn tất khóa công đầy đủ.`}
                />
              )}
            </>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
            {!payroll && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
                <span>Loại chấm công</span>
                <Select
                  value={kind}
                  onChange={setKind}
                  options={['Chấm công theo buổi', 'Chấm công theo giờ'].map((value) => ({ value, label: value }))}
                />
              </label>
            )}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
              <span>Tháng</span>
              <Input
                type="number"
                min={1}
                max={12}
                value={Number(month)}
                onChange={(event: any) => setMonth(String(Math.min(12, Math.max(1, Number(event.target.value) || 1))).padStart(2, '0'))}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
              <span>Năm</span>
              <Input
                type="number"
                value={year}
                onChange={(event: any) => setYear(String(event.target.value || today.getFullYear()))}
              />
            </label>
            {!payroll && !summary && (
              <>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
                  <span>Từ ngày</span>
                  <Input type="date" value={startDate} onChange={(event: any) => setStartDate(event.target.value)} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
                  <span>Đến ngày</span>
                  <Input type="date" value={endDate} onChange={(event: any) => setEndDate(event.target.value)} />
                </label>
              </>
            )}
            <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
              <span>{payroll ? 'Tên bản chụp công chuyển tính lương' : summary ? 'Tên bảng tổng hợp chấm công' : 'Tên bảng chấm công'}</span>
              <Input
                value={name}
                onChange={(event: any) => setName(event.target.value)}
                placeholder={payroll ? `Bản chụp công lương kỳ ${period}` : 'Nhập tên bảng chấm công...'}
              />
            </label>
            {!payroll && (
              <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
                <input type="checkbox" checked={fromAnother} onChange={(event) => setFromAnother(event.target.checked)} />
                <span>{summary ? 'Tổng hợp từ các bảng chấm công chi tiết' : 'Tạo bảng chấm công dựa trên bảng chấm công khác'}</span>
              </label>
            )}
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
                {payroll ? 'Lọc theo đơn vị áp dụng (để trống để kế thừa toàn bộ đơn vị đã khóa công)' : 'Đơn vị áp dụng'}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                {selectedUnits.length > 0 && (
                  <Button onClick={() => setSelectedUnits([])}>Bỏ chọn ({selectedUnits.length})</Button>
                )}
                <Button onClick={() => setSelectedUnits((prev) => Array.from(new Set([...prev, ...orgUnits.map((unit) => String(unit.departmentId || unit.key))])))}>
                  Chọn trang này
                </Button>
              </div>
            </div>

            <KTable
              dataSource={orgUnits}
              loading={orgUnitsLoading}
              rowKey={(unit: any) => String(unit.departmentId || unit.key)}
              disableCache
              columns={[
                {
                  title: '',
                  key: 'select',
                  width: 44,
                  render: (_: any, unit: any) => {
                    const unitKey = String(unit.departmentId || unit.key);
                    return (
                      <input
                        type="checkbox"
                        checked={selectedUnits.includes(unitKey)}
                        onChange={(event) => setSelectedUnits((current) => event.target.checked ? (current.includes(unitKey) ? current : [...current, unitKey]) : current.filter((key) => key !== unitKey))}
                      />
                    );
                  },
                },
                {
                  title: 'Mã đơn vị',
                  key: 'code',
                  width: 140,
                  render: (_: any, unit: any) => unit.code || '-',
                },
                {
                  title: 'Tên đơn vị',
                  dataIndex: 'name',
                  key: 'name',
                },
                {
                  title: 'Cấp tổ chức',
                  key: 'level',
                  width: 180,
                  render: (_: any, unit: any) => (unit.manager || unit.managerId ? 'Phòng ban' : 'Tổng công ty/Công ty'),
                },
              ]}
              pagination={{
                current: orgUnitsPage,
                pageSize: orgUnitsPageSize,
                total: orgUnitsTotal,
                showSizeChanger: true,
                onChange: (page: number, pageSize: number) => {
                  setOrgUnitsPage(page);
                  setOrgUnitsPageSize(pageSize);
                },
              }}
            />
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 6, display: 'flex', justifyContent: 'space-between' }}>
              <span>Tổng số: {orgUnitsTotal} đơn vị · Đã chọn: {selectedUnits.length}</span>
              {payroll && (
                <span>
                  Bản ghi đã khóa sẽ chốt: <Tag color={matchedLockedSummaries.length > 0 ? 'success' : 'warning'}>{matchedLockedSummaries.length} nhân sự</Tag>
                </span>
              )}
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
};
