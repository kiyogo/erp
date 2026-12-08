import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { collectionsApi } from '../../api/endpoints';
import { dataService } from '../../services/dataService';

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
  const [orgUnits, setOrgUnits] = useState<any[]>(() => dataService.getOrgUnits().filter((unit) => unit.status !== 'Tạm ngưng'));
  const [sourceSummaries, setSourceSummaries] = useState<LockedSummarySourceRow[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const loadSources = async () => {
      setLoadingSource(true);
      try {
        const [unitsRes, summaryRes] = await Promise.allSettled([
          collectionsApi.get<any>('business_org_units', { limit: 500 }),
          payroll
            ? collectionsApi.get<LockedSummarySourceRow>('attendance_timesheet_summary', { limit: 1000 })
            : Promise.resolve(null),
        ]);
        if (!active) return;

        if (unitsRes.status === 'fulfilled' && Array.isArray(unitsRes.value?.data?.data) && unitsRes.value.data.data.length > 0) {
          setOrgUnits(unitsRes.value.data.data.filter((unit: any) => unit.status !== 'Tạm ngưng'));
        } else {
          setOrgUnits(dataService.getOrgUnits().filter((unit) => unit.status !== 'Tạm ngưng'));
        }

        if (payroll) {
          if (summaryRes.status === 'fulfilled' && summaryRes.value && Array.isArray(summaryRes.value.data?.data)) {
            setSourceSummaries(summaryRes.value.data.data);
          } else {
            const cached = dataService.getGenericData('attendance_timesheet_summary');
            setSourceSummaries(Array.isArray(cached) ? cached : []);
          }
        }
      } finally {
        if (active) setLoadingSource(false);
      }
    };
    void loadSources();
    return () => { active = false; };
  }, [open, payroll]);

  const period = `${year}-${String(month).padStart(2, '0')}`;

  const selectedUnitNameSet = useMemo(() => {
    const names = new Set<string>();
    for (const unitKey of selectedUnits) {
      const unit = orgUnits.find((u) => String(u.departmentId || u.key || '') === unitKey);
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
        const snapshotRows = matchedLockedSummaries.map((row) => ({
          key: row.key,
          employeeId: row.employeeId || '',
          employeeCode: row.employeeCode || '',
          employeeName: row.employeeName || '',
          department: row.department || '',
          position: row.position || '',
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
        }));
        const totalPayDays = snapshotRows.reduce((sum, row) => sum + row.totalPayDays, 0);
        const totalActualDays = snapshotRows.reduce((sum, row) => sum + row.actualDays, 0);
        const totalOtHours = snapshotRows.reduce(
          (sum, row) => sum + row.otHoursWeekday + row.otHoursWeekend + row.otHoursHoliday,
          0,
        );
        const resolvedUnitKeys = selectedUnits.length > 0
          ? selectedUnits
          : Array.from(new Set(snapshotRows.map((row) => row.department).filter(Boolean)));

        await collectionsApi.create(scope, {
          key: recordKey,
          name: name.trim(),
          type: 'Kế thừa bảng công đã khóa',
          month: String(month).padStart(2, '0'),
          year,
          period,
          unitKeys: resolvedUnitKeys,
          sourceScope: 'attendance_timesheet_summary',
          sourceRecordKeys: snapshotRows.map((row) => row.key),
          lockedEmployeeCount: snapshotRows.length,
          totalPayDays,
          totalActualDays,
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
        message.success(`Đã tạo bản chụp cố định từ ${snapshotRows.length} bản ghi chấm công đã khóa kỳ ${period}.`);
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
            <Alert
              type={matchedLockedSummaries.length > 0 ? 'info' : 'warning'}
              showIcon
              message="Nguồn dữ liệu duy nhất từ phân hệ Chấm công (Single Source of Truth)"
              description={
                loadingSource
                  ? 'Đang đối chiếu dữ liệu chấm công đã khóa...'
                  : matchedLockedSummaries.length > 0
                    ? `Tìm thấy ${matchedLockedSummaries.length} bản ghi chấm công ở trạng thái "Đã khóa công" cho kỳ ${period}${pendingInPeriodCount > 0 ? ` (còn ${pendingInPeriodCount} bản ghi đang chờ đối soát sẽ không được đưa vào bản chụp)` : ''}. Bản chụp sau khi tạo là bất biến để đối chiếu khi tính lương.`
                    : `Chưa có bản ghi nào ở trạng thái "Đã khóa công" cho kỳ ${period}. Kế toán tiền lương không nhập tay bảng công song song; vui lòng hoàn tất đối soát và khóa công tại phân hệ Chấm công trước.`
              }
            />
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
            {!payroll && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: '#334155' }}>
                <span>Loại chấm công</span>
                <Select
                  value={kind}
                  onChange={setKind}
                  options={['Chấm công theo buổi', 'Chấm công theo giờ'].map((value) => ({ value, label: value }))}
                />
              </label>
            )}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: '#334155' }}>
              <span>Tháng</span>
              <Input
                type="number"
                min={1}
                max={12}
                value={Number(month)}
                onChange={(event: any) => setMonth(String(Math.min(12, Math.max(1, Number(event.target.value) || 1))).padStart(2, '0'))}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: '#334155' }}>
              <span>Năm</span>
              <Input
                type="number"
                value={year}
                onChange={(event: any) => setYear(String(event.target.value || today.getFullYear()))}
              />
            </label>
            {!payroll && !summary && (
              <>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: '#334155' }}>
                  <span>Từ ngày</span>
                  <Input type="date" value={startDate} onChange={(event: any) => setStartDate(event.target.value)} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: '#334155' }}>
                  <span>Đến ngày</span>
                  <Input type="date" value={endDate} onChange={(event: any) => setEndDate(event.target.value)} />
                </label>
              </>
            )}
            <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: '#334155' }}>
              <span>{payroll ? 'Tên bản chụp công chuyển tính lương' : summary ? 'Tên bảng tổng hợp chấm công' : 'Tên bảng chấm công'}</span>
              <Input
                value={name}
                onChange={(event: any) => setName(event.target.value)}
                placeholder={payroll ? `Bản chụp công lương kỳ ${period}` : 'Nhập tên bảng chấm công...'}
              />
            </label>
            {!payroll && (
              <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: '#334155' }}>
                <input type="checkbox" checked={fromAnother} onChange={(event) => setFromAnother(event.target.checked)} />
                <span>{summary ? 'Tổng hợp từ các bảng chấm công chi tiết' : 'Tạo bảng chấm công dựa trên bảng chấm công khác'}</span>
              </label>
            )}
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 14, color: '#334155' }}>
                {payroll ? 'Lọc theo đơn vị áp dụng (để trống để kế thừa toàn bộ đơn vị đã khóa công)' : 'Đơn vị áp dụng'}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                {selectedUnits.length > 0 && (
                  <Button onClick={() => setSelectedUnits([])}>Bỏ chọn</Button>
                )}
                <Button onClick={() => setSelectedUnits(orgUnits.map((unit) => String(unit.departmentId || unit.key)))}>
                  Chọn tất cả
                </Button>
              </div>
            </div>

            <div style={{ maxHeight: 200, overflow: 'auto', border: '1px solid #E2E8F0', borderRadius: 6 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#475569' }}>
                    <th style={{ padding: '8px 10px', width: 36 }}></th>
                    <th style={{ padding: '8px 10px' }}>Mã đơn vị</th>
                    <th style={{ padding: '8px 10px' }}>Tên đơn vị</th>
                    <th style={{ padding: '8px 10px' }}>Cấp tổ chức</th>
                  </tr>
                </thead>
                <tbody>
                  {orgUnits.map((unit) => {
                    const unitKey = String(unit.departmentId || unit.key);
                    return (
                      <tr key={unitKey} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '8px 10px' }}>
                          <input
                            type="checkbox"
                            checked={selectedUnits.includes(unitKey)}
                            onChange={(event) => setSelectedUnits((current) => event.target.checked ? [...current, unitKey] : current.filter((key) => key !== unitKey))}
                          />
                        </td>
                        <td style={{ padding: '8px 10px' }}>{unit.code || '—'}</td>
                        <td style={{ padding: '8px 10px' }}>{unit.name}</td>
                        <td style={{ padding: '8px 10px' }}>{unit.manager || unit.managerId ? 'Phòng ban' : 'Tổng công ty/Công ty'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ fontSize: 12, color: '#64748B', marginTop: 6, display: 'flex', justifyContent: 'space-between' }}>
              <span>Tổng số: {orgUnits.length} đơn vị</span>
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
