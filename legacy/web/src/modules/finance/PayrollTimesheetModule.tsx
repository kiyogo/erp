import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { EyeOutlined, LockOutlined, ReloadOutlined, SyncOutlined } from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { DialogPaginationBar, useDialogPagination } from '../../components/DialogPaginationBar';
import { Alert, Button, Drawer, Input, Tag, message } from '../../custom-ui';
import { dataService } from '../../services/dataService';
import { computeTimesheetSnapshotFingerprint, fetchAllCollectionRows, TimesheetBoardDialog } from '../attendance/TimesheetBoardDialog';

type PayrollTimesheetSnapshotRow = {
  key: string;
  employeeId?: string;
  employeeCode: string;
  employeeName: string;
  department: string;
  position?: string;
  standardDays: number;
  actualDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidayDays?: number;
  otHoursWeekday: number;
  otHoursWeekend: number;
  otHoursHoliday?: number;
  nightHours?: number;
  totalPayDays: number;
  attendanceRate: number;
  status: string;
};

type PayrollTimesheetSnapshot = {
  key: string;
  name: string;
  type?: string;
  month?: string;
  year?: string;
  period?: string;
  startDate?: string;
  endDate?: string;
  unitKeys?: string[];
  sourceScope?: string;
  sourceRecordKeys?: string[];
  snapshotVersion?: number;
  snapshotVersionLabel?: string;
  sourceFingerprint?: string;
  missingEmployeeCount?: number;
  missingEmployeeIds?: string[];
  lockedEmployeeCount?: number;
  totalPayDays?: number;
  totalActualDays?: number;
  totalPaidLeaveDays?: number;
  totalUnpaidLeaveDays?: number;
  totalOtHours?: number;
  snapshotLocked?: boolean;
  snapshotStatus?: string;
  lockedAt?: string;
  createdAt?: string;
  snapshotRows?: PayrollTimesheetSnapshotRow[];
};

const payrollTimesheetPath = '/admin/finance/payroll/timesheet';

export const PayrollTimesheetModule: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const isSummary = !location.pathname.endsWith('/detail');
  const [periodFilter, setPeriodFilter] = useState(() => new Date().toISOString().slice(0, 7));

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div role="group" aria-label="Xem bảng công chuyển lương" style={{ display: 'flex', gap: 8 }}>
        <Button type={isSummary ? 'primary' : 'default'} aria-pressed={isSummary} onClick={() => navigate(`${payrollTimesheetPath}/summary`)}>Tổng hợp</Button>
        <Button type={!isSummary ? 'primary' : 'default'} aria-pressed={!isSummary} onClick={() => navigate(`${payrollTimesheetPath}/detail`)}>Chi tiết</Button>
      </div>
      <PayrollTimesheetView
        key={isSummary ? 'summary' : 'detail'}
        isSummary={isSummary}
        periodFilter={periodFilter}
        setPeriodFilter={setPeriodFilter}
      />
    </div>
  );
};

const PayrollTimesheetView: React.FC<{
  isSummary: boolean;
  periodFilter: string;
  setPeriodFilter: (value: string) => void;
}> = ({ isSummary, periodFilter, setPeriodFilter }) => {
  const scope = isSummary ? 'finance_payroll_timesheet_summaries' : 'finance_payroll_timesheet_boards';
  const [boards, setBoards] = useState<PayrollTimesheetSnapshot[]>(() => dataService.getGenericData(scope));
  const [lockedSourceRows, setLockedSourceRows] = useState<PayrollTimesheetSnapshotRow[]>([]);
  const [orgUnits, setOrgUnits] = useState<any[]>(() => dataService.getOrgUnits());
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedSnapshot, setSelectedSnapshot] = useState<PayrollTimesheetSnapshot | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const snapshotRowsPager = useDialogPagination(selectedSnapshot?.snapshotRows, drawerOpen ? selectedSnapshot?.key : null, 10);

  const loadData = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [snapshotList, sourceList, unitsList] = await Promise.all([
        fetchAllCollectionRows<PayrollTimesheetSnapshot>(scope),
        fetchAllCollectionRows<PayrollTimesheetSnapshotRow>('attendance_timesheet_summary'),
        fetchAllCollectionRows<any>('business_org_units').catch(() => [] as any[]),
      ]);
      setBoards(snapshotList.map((item) => ({ ...item, key: item.key || (item as any).id })));
      setLockedSourceRows(sourceList.filter((item) => item.status === 'Đã khóa công'));
      if (Array.isArray(unitsList) && unitsList.length > 0) {
        setOrgUnits(unitsList);
      } else {
        setOrgUnits(dataService.getOrgUnits());
      }
    } catch (error: any) {
      const msg = error?.response?.data?.message || 'Không thể tải dữ liệu bản chụp chấm công và nguồn chấm công đã khóa từ máy chủ.';
      setLoadError(msg);
      message.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    const unsubscribe = dataService.subscribe(() => {
      const cached = dataService.getGenericData(scope);
      if (Array.isArray(cached)) setBoards(cached);
    });
    return () => { unsubscribe(); };
  }, [scope]);

  const currentPeriodFingerprints = useMemo(() => {
    const byPeriod = new Map<string, PayrollTimesheetSnapshotRow[]>();
    for (const row of lockedSourceRows) {
      const periodKey = String((row as any).month || '').trim();
      if (!periodKey) continue;
      const list = byPeriod.get(periodKey) || [];
      list.push(row);
      byPeriod.set(periodKey, list);
    }
    const result = new Map<string, string>();
    for (const [periodKey, rows] of byPeriod.entries()) {
      result.set(periodKey, computeTimesheetSnapshotFingerprint(rows));
    }
    return result;
  }, [lockedSourceRows]);

  const filteredSourceRows = useMemo(() => {
    if (!periodFilter) return lockedSourceRows;
    return lockedSourceRows.filter((row: any) => !row.month || row.month === periodFilter);
  }, [lockedSourceRows, periodFilter]);

  const resolveUnitLabel = (key: string) => {
    const unit = orgUnits.find((u) => String(u.departmentId || u.key) === key || u.name === key);
    return unit?.name || key;
  };

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, color: 'var(--text-primary, #0F172A)' }}>
            {isSummary ? 'Bản chụp bảng công tổng hợp chuyển tính lương' : 'Bản chụp bảng công chi tiết chuyển tính lương'}
          </h2>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
            Kế thừa duy nhất từ nguồn bảng công đã khóa tại phân hệ Chấm công; không chỉnh sửa trực tiếp dữ liệu công tại phân hệ Lương.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Button icon={<ReloadOutlined />} onClick={() => void loadData()} loading={loading}>
            Tải lại
          </Button>
          <TimesheetBoardDialog summary={isSummary} payroll onCreated={() => void loadData()} />
        </div>
      </div>

      {loadError && (
        <Alert
          type="error"
          showIcon
          message="Lỗi tải dữ liệu chấm công chuyển lương"
          description={loadError}
        />
      )}

      {/* Phần 1: Bản chụp bảng công cố định đã chốt cho Tính lương */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <LockOutlined style={{ color: '#009688' }} />
            <span>Bản chụp bảng công cố định phục vụ tính lương ({boards.length})</span>
          </div>
          <Tag color="success">Chỉ đọc sau khi chốt</Tag>
        </div>

        <div className="transparent-table-card">
          <KTable
            loading={loading}
            dataSource={boards}
            rowKey="key"
            pagination={{ pageSize: 8 }}
            columns={[
              {
                title: 'Tên bản chụp',
                dataIndex: 'name',
                key: 'name',
                render: (val: string, row: PayrollTimesheetSnapshot) => (
                  <div>
                    <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span>{val}</span>
                      {row.snapshotVersionLabel && <Tag color="blue">{row.snapshotVersionLabel}</Tag>}
                    </div>
                    {row.lockedAt && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                        Chốt lúc: {new Date(row.lockedAt).toLocaleString('vi-VN')}
                        {row.sourceFingerprint ? ` · Mã kiểm chứng: ${row.sourceFingerprint}` : ''}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                title: 'Kỳ công',
                key: 'period',
                width: 110,
                render: (_: unknown, row: PayrollTimesheetSnapshot) => (
                  <span>{row.period || (row.month && row.year ? `${row.year}-${String(row.month).padStart(2, '0')}` : '-')}</span>
                ),
              },
              {
                title: 'Nguồn dữ liệu',
                key: 'sourceScope',
                width: 190,
                render: (_: unknown, row: PayrollTimesheetSnapshot) => (
                  row.sourceScope === 'attendance_timesheet_summary' ? (
                    <Tag color="cyan">Chấm công đã khóa</Tag>
                  ) : (
                    <Tag color="default">Bản ghi lịch sử</Tag>
                  )
                ),
              },
              {
                title: 'Nhân sự đã chốt',
                key: 'lockedEmployeeCount',
                width: 140,
                render: (_: unknown, row: PayrollTimesheetSnapshot) => (
                  <span>{row.lockedEmployeeCount ?? row.snapshotRows?.length ?? 0} nhân sự</span>
                ),
              },
              {
                title: 'Tổng công tính lương',
                key: 'totalPayDays',
                width: 160,
                render: (_: unknown, row: PayrollTimesheetSnapshot) => (
                  <span style={{ color: '#009688' }}>
                    {typeof row.totalPayDays === 'number' ? `${row.totalPayDays} công` : '-'}
                  </span>
                ),
              },
              {
                title: 'Đơn vị áp dụng',
                key: 'units',
                render: (_: unknown, row: PayrollTimesheetSnapshot) => (
                  <span>{(row.unitKeys || []).map(resolveUnitLabel).join(', ') || 'Toàn công ty'}</span>
                ),
              },
              {
                title: 'Trạng thái',
                key: 'snapshotStatus',
                width: 165,
                render: (_: unknown, row: PayrollTimesheetSnapshot) => {
                  const rowPeriod = row.period || (row.month && row.year ? `${row.year}-${String(row.month).padStart(2, '0')}` : '');
                  const liveFp = rowPeriod ? currentPeriodFingerprints.get(rowPeriod) : undefined;
                  const drifted = Boolean(row.sourceFingerprint && liveFp && row.sourceFingerprint !== liveFp);
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <Tag color={row.snapshotLocked ? 'success' : 'processing'}>
                        {row.snapshotStatus || (row.snapshotLocked ? 'Đã chốt từ chấm công' : 'Đang lưu trữ')}
                      </Tag>
                      {Number(row.missingEmployeeCount) > 0 && (
                        <Tag color="warning">Thiếu {row.missingEmployeeCount} NV chưa khóa công</Tag>
                      )}
                      {drifted && (
                        <Tag color="warning">Nguồn đã đổi sau khi chốt</Tag>
                      )}
                    </div>
                  );
                },
              },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 120,
                render: (_: unknown, row: PayrollTimesheetSnapshot) => (
                  <Button
                    icon={<EyeOutlined />}
                    onClick={() => {
                      setSelectedSnapshot(row);
                      setDrawerOpen(true);
                    }}
                  >
                    Chi tiết
                  </Button>
                ),
              },
            ]}
          />
        </div>
      </div>

      {/* Phần 2: Nguồn bảng công đã khóa từ Chấm công (Chỉ đọc - Single Source of Truth) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <SyncOutlined style={{ color: '#009688' }} />
            <span>Nguồn bảng công đã khóa từ phân hệ Chấm công (chỉ đọc)</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Lọc kỳ:</span>
            <Input
              type="month"
              value={periodFilter}
              onChange={(e: any) => setPeriodFilter(e.target.value)}
              style={{ width: 170 }}
            />
            {periodFilter && (
              <Button onClick={() => setPeriodFilter('')}>Tất cả kỳ</Button>
            )}
          </div>
        </div>

        <div className="transparent-table-card">
          <KTable
            loading={loading}
            dataSource={filteredSourceRows}
            rowKey="key"
            pagination={{ pageSize: 8 }}
            columns={[
              {
                title: 'Kỳ',
                dataIndex: 'month',
                key: 'month',
                width: 100,
                render: (val: string) => <span>{val || '-'}</span>,
              },
              {
                title: 'Nhân viên',
                key: 'employee',
                render: (_: unknown, row: PayrollTimesheetSnapshotRow) => (
                  <div>
                    <div style={{ color: 'var(--text-primary, #0F172A)' }}>{row.employeeName}</div>
                    <div style={{ fontSize: 12, color: '#009688' }}>
                      Mã: <code>{row.employeeCode}</code>{row.position ? ` · ${row.position}` : ''}
                    </div>
                  </div>
                ),
              },
              {
                title: 'Phòng ban',
                dataIndex: 'department',
                key: 'department',
              },
              {
                title: 'Công chuẩn / Thực tế',
                key: 'days',
                width: 170,
                render: (_: unknown, row: PayrollTimesheetSnapshotRow) => (
                  <span>{row.actualDays} / {row.standardDays} ngày</span>
                ),
              },
              {
                title: 'Phép / Lễ',
                key: 'leaves',
                width: 130,
                render: (_: unknown, row: PayrollTimesheetSnapshotRow) => (
                  <span>{row.paidLeaveDays} phép{Number(row.holidayDays) > 0 ? ` · ${row.holidayDays} lễ` : ''}</span>
                ),
              },
              {
                title: 'Giờ OT',
                key: 'ot',
                width: 140,
                render: (_: unknown, row: PayrollTimesheetSnapshotRow) => (
                  <span>{(Number(row.otHoursWeekday) || 0) + (Number(row.otHoursWeekend) || 0) + (Number(row.otHoursHoliday) || 0)} giờ</span>
                ),
              },
              {
                title: 'Tổng công tính lương',
                dataIndex: 'totalPayDays',
                key: 'totalPayDays',
                width: 155,
                render: (val: number, row: PayrollTimesheetSnapshotRow) => (
                  <span style={{ color: '#009688' }}>{val} / {row.standardDays} công</span>
                ),
              },
              {
                title: 'Trạng thái nguồn',
                dataIndex: 'status',
                key: 'status',
                width: 130,
                render: (val: string) => <Tag color="success">{val}</Tag>,
              },
            ]}
          />
        </div>
      </div>

      {/* Drawer xem chi tiết bản chụp cố định */}
      <Drawer
        title="Chi tiết bản chụp bảng công chuyển tính lương"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={680}
      >
        {selectedSnapshot && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>{selectedSnapshot.name}</div>
                <Tag color={selectedSnapshot.snapshotLocked ? 'success' : 'processing'}>
                  {selectedSnapshot.snapshotStatus || 'Đã lưu trữ'}
                </Tag>
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 6 }}>
                Kỳ công: {selectedSnapshot.period || `${selectedSnapshot.year}-${selectedSnapshot.month}`} · Nguồn: {selectedSnapshot.sourceScope === 'attendance_timesheet_summary' ? 'Bảng công đã khóa' : 'Bản ghi lịch sử'}
              </div>
              <div style={{ fontSize: 13, color: '#009688', marginTop: 4 }}>
                Tổng nhân sự: {selectedSnapshot.lockedEmployeeCount ?? selectedSnapshot.snapshotRows?.length ?? 0} · Tổng công tính lương: {selectedSnapshot.totalPayDays ?? 0} · Tổng giờ OT: {selectedSnapshot.totalOtHours ?? 0}
              </div>
            </div>

            {selectedSnapshot.snapshotRows && selectedSnapshot.snapshotRows.length > 0 ? (
              <div>
                <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, overflow: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--border-color, #E2E8F0)', textAlign: 'left', color: 'var(--text-secondary, #475569)' }}>
                        <th style={{ padding: '8px 10px' }}>Mã NV</th>
                        <th style={{ padding: '8px 10px' }}>Họ tên</th>
                        <th style={{ padding: '8px 10px' }}>Phòng ban</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Thực tế</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Phép</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Công lương</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshotRowsPager.pageItems.map((row) => (
                        <tr key={row.key || row.employeeId || row.employeeCode} style={{ borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>
                          <td style={{ padding: '8px 10px', color: '#009688' }}>{row.employeeCode}</td>
                          <td style={{ padding: '8px 10px', color: 'var(--text-primary, #0F172A)' }}>{row.employeeName}</td>
                          <td style={{ padding: '8px 10px', color: 'var(--text-muted, #64748B)' }}>{row.department}</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right' }}>{row.actualDays}</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right' }}>{row.paidLeaveDays}</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', color: '#009688' }}>{row.totalPayDays}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <DialogPaginationBar
                  current={snapshotRowsPager.page}
                  pageSize={snapshotRowsPager.pageSize}
                  total={snapshotRowsPager.total}
                  unitLabel="nhân sự"
                  onChange={snapshotRowsPager.onChange}
                />
              </div>
            ) : (
              <Alert
                type="info"
                showIcon
                message="Bản ghi cũ trước khi chuẩn hóa bản chụp"
                description="Bản ghi này được tạo theo định dạng tiêu đề bảng công trước đây và không chứa danh sách chi tiết nhân sự cố định. Hãy chốt bản chụp mới để kế thừa trực tiếp từ bảng công đã khóa."
              />
            )}
          </div>
        )}
      </Drawer>
    </>
  );
};
