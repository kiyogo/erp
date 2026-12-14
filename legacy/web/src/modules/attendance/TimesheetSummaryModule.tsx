import { dataService } from '../../services/dataService';
import { collectionsApi, timesheetSuggestionApi } from '../../api/endpoints';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';
import { attendanceDate, attendanceNumber, employeeAttendanceFields, monthDayCount } from './attendanceRules';
import React, { useEffect, useState } from 'react';
import { TimesheetBoardDialog } from './TimesheetBoardDialog';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  TableOutlined,
  CheckCircleOutlined,
  CalculatorOutlined,
  EyeOutlined,
  EditOutlined,
  CheckOutlined,
  DollarOutlined,
  ArrowRightOutlined,
  CalendarOutlined,
  LaptopOutlined,
  AuditOutlined,
  BarChartOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Card, Tooltip } from '../../custom-ui';
import { EmployeeSelect } from '../hr/EmployeeSelect';

export interface EnterpriseTimesheetSummaryItem {
  key: string;
  month?: string;
  employeeId?: string;
  employeeCode: string;
  employeeName: string;
  position: string;
  department: string;
  standardDays: number;
  actualDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidayDays?: number;
  otHoursWeekday: number;
  otHoursWeekend: number;
  otHoursHoliday?: number;
  nightHours?: number;
  otNightHoursWeekday?: number;
  otNightHoursWeekdayAfterOt?: number;
  otNightHoursWeekend?: number;
  otNightHoursHoliday?: number;
  totalPayDays: number;
  attendanceRate: number;
  status: 'Đã khóa công' | 'Chờ đối soát';
}

const INITIAL_SUMMARY: EnterpriseTimesheetSummaryItem[] = [];

/** Giờ làm thêm ngày lễ và giờ làm đêm theo Điều 98 Bộ luật Lao động 2019 và Nghị định 145/2020/NĐ-CP; máy chủ tính lương từ các trường này. */
const EXTRA_HOUR_FIELDS = [
  { name: 'otHoursHoliday', label: 'Giờ OT ngày lễ, tết', placeholder: 'Hệ số 300%' },
  { name: 'nightHours', label: 'Giờ làm đêm trong giờ chuẩn', placeholder: 'Cộng 30%' },
  { name: 'otNightHoursWeekday', label: 'OT đêm ngày thường', placeholder: 'Hệ số 200%' },
  { name: 'otNightHoursWeekdayAfterOt', label: 'OT đêm ngày thường sau OT ngày', placeholder: 'Hệ số 210%' },
  { name: 'otNightHoursWeekend', label: 'OT đêm ngày nghỉ hằng tuần', placeholder: 'Hệ số 270%' },
  { name: 'otNightHoursHoliday', label: 'OT đêm ngày lễ, tết', placeholder: 'Hệ số 390%' },
] as const;
const extraHoursOf = (record: EnterpriseTimesheetSummaryItem) => EXTRA_HOUR_FIELDS.reduce((sum, { name }) => sum + (Number(record[name]) || 0), 0);

export const TimesheetSummaryModule: React.FC = () => {
  const [data, setData] = useState<EnterpriseTimesheetSummaryItem[]>(INITIAL_SUMMARY);
  const [employees, setEmployees] = useState(dataService.getEmployees());
  const [saving, setSaving] = useState(false);
  const [departmentOptions, setDepartmentOptions] = useState<{ label: string; value: string }[]>([]);

  useEffect(() => {
    void dataService.refreshGenericData('attendance_timesheet_summary').catch(() => message.error('Không thể tải dữ liệu từ máy chủ.'));
    const list = dataService.getGenericData('attendance_timesheet_summary');
    setData(Array.isArray(list) ? list : []);
    dataService.fetchOrgUnitsList().then((units) => setDepartmentOptions(units.map((u) => ({ label: u, value: u }))));
    const unsub = dataService.subscribe(() => {
      setEmployees(dataService.getEmployees());
      const updated = dataService.getGenericData('attendance_timesheet_summary');
      setData(Array.isArray(updated) ? updated : []);
      dataService.fetchOrgUnitsList().then((units) => setDepartmentOptions(units.map((u) => ({ label: u, value: u }))));
    });
    return unsub;
  }, []);

  const [searchText, setSearchText] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm();

  const [suggestionNote, setSuggestionNote] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedSummary, setSelectedSummary] = useState<EnterpriseTimesheetSummaryItem | null>(null);

  const totalActual = data.reduce((sum, item) => sum + item.actualDays, 0);
  const totalOT = data.reduce((sum, item) => sum + item.otHoursWeekday + item.otHoursWeekend, 0);

  // Lấy ngày công chuẩn, số ngày lễ và giờ làm thêm theo loại ngày từ lịch nghỉ lễ và đơn làm thêm đã duyệt (máy chủ tính).
  const applySuggestion = async () => {
    const { month, employeeCode } = form.getFieldsValue();
    if (!month || !employeeCode) { message.warning('Chọn nhân viên và tháng chấm công trước.'); return; }
    try {
      const { data: suggestion } = await timesheetSuggestionApi.get(month, employeeCode);
      form.setFieldsValue({ standardDays: suggestion.calendar.standardDays, ...suggestion.overtime });
      const names = suggestion.calendar.holidays.map((item) => `${item.date.slice(8)}/${item.date.slice(5, 7)} ${item.name}`).join('; ');
      setSuggestionNote(`Tháng có ${suggestion.calendar.holidayDays} ngày lễ hưởng lương (máy chủ tự cộng vào ngày tính lương, không nhập vào công thực tế hay phép)${names ? `: ${names}` : ''}. Đã lấy giờ làm thêm từ ${suggestion.approvedOvertimeCount} đơn đã duyệt.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không lấy được gợi ý.');
    }
  };

  const handleCreate = async (values: any) => {
    if (saving) return;
    setSaving(true);
    try {
      const monthDays = monthDayCount(values.month);
      const employee = employeeAttendanceFields(employees, values.employeeName);
      const standardDays = attendanceNumber(values.standardDays, 'Ngày công chuẩn', 0.5, 31);
      const actualDays = attendanceNumber(values.actualDays, 'Công thực tế', 0, 31);
      const paidLeaveDays = attendanceNumber(values.paidLeaveDays ?? 0, 'Phép hưởng lương', 0, 31);
      const unpaidLeaveDays = attendanceNumber(values.unpaidLeaveDays ?? 0, 'Nghỉ không lương', 0, 31);
      if (standardDays > monthDays) throw new Error(`Ngày công chuẩn không được vượt quá ${monthDays} ngày của tháng.`);
      if (actualDays + paidLeaveDays + unpaidLeaveDays > monthDays) throw new Error(`Tổng ngày công và nghỉ không được vượt quá ${monthDays} ngày của tháng.`);
      const existing = data.find(
        (item) =>
          item.month === values.month &&
          ((item.employeeId && item.employeeId === employee.employeeId) || item.employeeCode === employee.employeeCode),
      );
      if (existing?.status === 'Đã khóa công') throw new Error('Bảng công đã khóa. Không thể điều chỉnh.');
      const record = { ...values, ...employee, key: existing?.key || crypto.randomUUID(), standardDays, actualDays, paidLeaveDays, unpaidLeaveDays, otHoursWeekday: attendanceNumber(values.otHoursWeekday ?? 0, 'Giờ OT thường', 0, 744), otHoursWeekend: attendanceNumber(values.otHoursWeekend ?? 0, 'Giờ OT cuối tuần', 0, 744), ...Object.fromEntries(EXTRA_HOUR_FIELDS.map(({ name, label }) => [name, attendanceNumber(values[name] ?? 0, label, 0, 744)])), totalPayDays: actualDays + paidLeaveDays, attendanceRate: Math.round((actualDays + paidLeaveDays) / standardDays * 100), status: 'Chờ đối soát' };
      if (existing) await collectionsApi.update('attendance_timesheet_summary', existing.key, record);
      else await collectionsApi.create('attendance_timesheet_summary', record);
      await dataService.refreshGenericData('attendance_timesheet_summary');
      message.success(`Đã lưu dữ liệu công: ${employee.employeeName}`); setModalOpen(false); form.resetFields();
    } catch (error: any) { message.error(error?.response?.data?.message || error.message || 'Không thể lưu bảng công.'); }
    finally { setSaving(false); }
  };

  const handleLock = async (record: EnterpriseTimesheetSummaryItem) => {
    if (saving || record.status === 'Đã khóa công') return;
    setSaving(true);
    try {
      await collectionsApi.update('attendance_timesheet_summary', record.key, { status: 'Đã khóa công' });
      await dataService.refreshGenericData('attendance_timesheet_summary');
      message.success('Đã khóa số liệu công để đối chiếu khi tính lương.'); setDrawerOpen(false);
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không thể khóa bảng công.'); }
    finally { setSaving(false); }
  };

  const filteredData = data.filter((item) => {
    const matchDept = deptFilter === 'all' || item.department === deptFilter;
    const matchSearch =
      (item.employeeCode || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.employeeName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.department || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.position || '').toLowerCase().includes(searchText.toLowerCase());

    return matchDept && matchSearch;
  });

  const columns = [
    {
      title: 'Mã, họ tên nhân viên',
      key: 'employeeName',
      render: (_: any, record: EnterpriseTimesheetSummaryItem) => (
        <div>
          <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>{record.employeeName}</div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
            Mã: <code>{record.employeeCode}</code> · {record.position}
          </div>
        </div>
      ),
    },
    {
      title: 'Khối phòng ban',
      dataIndex: 'department',
      key: 'department',
      width: 200,
      render: (dept: string) => <span style={{ color: 'var(--text-secondary, #475569)', fontSize: 13 }}>{dept}</span>,
    },
    {
      title: 'Công chuẩn / Thực tế',
      key: 'days',
      width: 170,
      render: (_: any, record: EnterpriseTimesheetSummaryItem) => (
        <div>
          <div>Chuẩn: <span>{record.standardDays}</span> ngày</div>
          <div style={{ color: '#16A34A' }}>Thực tế: {record.actualDays} ngày</div>
        </div>
      ),
    },
    {
      title: 'Nghỉ phép / Không lương',
      key: 'leaves',
      width: 170,
      render: (_: any, record: EnterpriseTimesheetSummaryItem) => (
        <div style={{ fontSize: 12 }}>
          <span style={{ color: '#D97706' }}>{record.paidLeaveDays} Phép năm</span>
          {Number(record.holidayDays) > 0 && <div style={{ color: '#0F766E' }}>{record.holidayDays} Ngày lễ</div>}
          {record.unpaidLeaveDays > 0 && (
            <div style={{ color: '#DC2626' }}>{record.unpaidLeaveDays} Không lương</div>
          )}
        </div>
      ),
    },
    {
      title: 'Giờ làm thêm OT',
      key: 'ot',
      width: 180,
      render: (_: any, record: EnterpriseTimesheetSummaryItem) => (
        <div>
          <span style={{ color: '#009688' }}>{record.otHoursWeekday}h ngày thường</span>
          <div style={{ color: '#D97706', fontSize: 12 }}>{record.otHoursWeekend}h cuối tuần</div>
          {extraHoursOf(record) > 0 && <div style={{ color: '#7C3AED', fontSize: 12 }}>{extraHoursOf(record)}h lễ và đêm</div>}
        </div>
      ),
    },
    {
      title: 'Tổng công tính lương',
      dataIndex: 'totalPayDays',
      key: 'totalPayDays',
      width: 160,
      render: (d: number, record: EnterpriseTimesheetSummaryItem) => (
        <div>
          <div style={{ color: '#009688', fontSize: 14 }}>
            {d} / {record.standardDays} Công
          </div>
          <div style={{ fontSize: 12, color: '#16A34A' }}>
            {record.attendanceRate}% Chuyên cần
          </div>
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (st: string) => <Tag color={st === 'Đã khóa công' ? 'success' : 'warning'}>{st}</Tag>,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 120,
      render: (_: any, record: EnterpriseTimesheetSummaryItem) => (
        <Button
          icon={<EyeOutlined />}
          onClick={() => {
            setSelectedSummary(record);
            setDrawerOpen(true);
          }}
        >
          Chi tiết
        </Button>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng ngày công thực tế toàn công ty</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {totalActual} Ngày công
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>Tổng hợp từ bảng công từng nhân viên</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng giờ làm thêm tăng ca</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {totalOT} Giờ OT
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>Giờ làm thêm đã ghi nhận trong các bảng công</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tỷ lệ chuyên cần bình quân</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>
            {data.length ? Math.round(data.reduce((sum, item) => sum + item.attendanceRate, 0) / data.length) : 0}%
          </div>
          <div style={{ fontSize: 12, color: '#16A34A', marginTop: 2 }}>Tỷ lệ dựa trên ngày công hưởng lương so với ngày công chuẩn</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chuyển tiếp sang Tính Lương</div>
          <div style={{ fontSize: 22, color: '#7C3AED', marginTop: 4 }}>
            {data.filter((item) => item.status === 'Đã khóa công').length} / {data.length} Đã khóa
          </div>
          <div style={{ fontSize: 12, color: '#7C3AED', marginTop: 2 }}>Các bảng công đã khóa để đối chiếu khi tính lương</div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả phòng ban' },
            ...departmentOptions.map((d) => ({ key: d.value, label: d.label })),
          ].map((tab) => (
            <Button
              key={tab.key}
              onClick={() => setDeptFilter(tab.key)}
              style={{
                backgroundColor: deptFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: deptFilter === tab.key ? '#009688' : '#CBD5E1',
                color: deptFilter === tab.key ? '#00796B' : '#475569',
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo mã NV, họ tên..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 260 }}
            allowClear
          />

          <TimesheetBoardDialog summary />
          <Button icon={<DownloadOutlined />} onClick={() => downloadFile('Tong_hop_cong.xlsx', generateValidXlsxBlob([['Tháng', 'Mã NV', 'Nhân viên', 'Phòng ban', 'Công chuẩn', 'Công thực tế', 'Phép hưởng lương', 'Không lương', 'Ngày lễ', 'OT thường', 'OT cuối tuần', ...EXTRA_HOUR_FIELDS.map(({ label }) => label), 'Ngày tính lương', 'Trạng thái'], ...filteredData.map((item) => [item.month || '', item.employeeCode, item.employeeName, item.department, item.standardDays, item.actualDays, item.paidLeaveDays, item.unpaidLeaveDays, item.holidayDays ?? 0, item.otHoursWeekday, item.otHoursWeekend, ...EXTRA_HOUR_FIELDS.map(({ name }) => item[name] ?? 0), item.totalPayDays, item.status])]))}>
            Xuất Excel
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              form.resetFields();
              form.setFieldsValue({
                month: attendanceDate().slice(0, 7),
                standardDays: 22,
                actualDays: 0,
                paidLeaveDays: 0,
                unpaidLeaveDays: 0,
                otHoursWeekday: 0,
                otHoursWeekend: 0,
                ...Object.fromEntries(EXTRA_HOUR_FIELDS.map(({ name }) => [name, 0])),
              });
              setSuggestionNote('');
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Điều chỉnh ngày công
          </Button>
        </div>
      </div>

      {/* Main Table */}
      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} pagination={{ pageSize: 8 }} />
      </div>

      {/* MODAL: Điều Chỉnh Ngày Công */}
      <Modal
        title="Thêm Hoặc Điều Chỉnh Ngày Công Và Giờ Tăng Ca"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={640}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="employeeCode" label="Mã nhân viên" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="department" label="Phòng ban trực thuộc" >
              <Select
                placeholder="Chọn phòng ban trực thuộc..."
                options={Array.from(new Set([...departmentOptions.map((item) => item.value), ...employees.map((item) => item.department)].filter(Boolean))).map((value) => ({ label: value, value }))}
              />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="employeeName" label="Họ tên nhân viên" rules={[{ required: true }]}>
              <EmployeeSelect valueKey="id" onCreated={() => setEmployees(dataService.getEmployees())} onSelectEmployee={(employee) => { if (employee) form.setFieldsValue({ employeeCode: employee.code, department: employee.department, position: employee.position }); }} />
            </Form.Item>
            <Form.Item name="position" label="Vị trí / Chức vụ">
              <Input placeholder="Ví dụ: Senior Security Engineer" />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 12, alignItems: 'end' }}>
            <Form.Item name="month" label="Tháng chấm công" rules={[{ required: true }]}><Input type="month" /></Form.Item>
            <Form.Item><Button onClick={() => void applySuggestion()}>Lấy từ lịch và đơn làm thêm</Button></Form.Item>
          </div>
          {suggestionNote && <div style={{ fontSize: 12.5, color: '#0F766E', marginBottom: 12 }}>{suggestionNote}</div>}
          <Form.Item name="standardDays" label="Ngày công chuẩn" rules={[{ required: true }]}><Input type="number" min={0.5} max={31} step={0.5} /></Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="actualDays" label="Công thực tế" rules={[{ required: true }]}>
              <Input type="number" min={0} max={31} />
            </Form.Item>
            <Form.Item name="paidLeaveDays" label="Phép hưởng lương">
              <Input type="number" min={0} max={10} />
            </Form.Item>
            <Form.Item name="unpaidLeaveDays" label="Nghỉ không lương">
              <Input type="number" min={0} max={10} />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="otHoursWeekday" label="Giờ OT ngày thường">
              <Input type="number" step={0.5} />
            </Form.Item>
            <Form.Item name="otHoursWeekend" label="Giờ OT cuối tuần">
              <Input type="number" step={0.5} />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {EXTRA_HOUR_FIELDS.map(({ name, label, placeholder }) => (
              <Form.Item key={name} name={name} label={label}>
                <Input type="number" min={0} step={0.5} placeholder={placeholder} />
              </Form.Item>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu và cập nhật ngày công
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Chi Tiết Cấu Thành Công và Chuyển Tính Lương */}
      <Drawer
        title="Chi tiết bảng công tổng hợp và cấu thành lương"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={580}
      >
        {selectedSummary && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 13, color: '#009688' }}>{selectedSummary.employeeCode}</div>
                  <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                    {selectedSummary.employeeName}
                  </div>
                </div>
                <Tag color={selectedSummary.status === 'Đã khóa công' ? 'success' : 'warning'}>{selectedSummary.status}</Tag>
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                {selectedSummary.position} · {selectedSummary.department}
              </div>
            </div>

            {/* Workday Breakdown */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', marginBottom: 10 }}>
                Cấu thành ngày công tính lương:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Số ngày công chuẩn của tháng:</span>
                  <span>{selectedSummary.standardDays} Ngày</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Số ngày công đi làm thực tế:</span>
                  <span style={{ color: '#16A34A' }}>{selectedSummary.actualDays} Ngày</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Nghỉ phép hưởng 100% lương:</span>
                  <span style={{ color: '#D97706' }}>{selectedSummary.paidLeaveDays} Ngày</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Nghỉ không lương:</span>
                  <span style={{ color: '#DC2626' }}>{selectedSummary.unpaidLeaveDays} Ngày</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-color, #E2E8F0)', paddingTop: 8 }}>
                  <span style={{ color: 'var(--text-primary, #0F172A)' }}>Tổng công thanh toán lương:</span>
                  <span style={{ color: '#009688', fontSize: 14 }}>{selectedSummary.totalPayDays} / {selectedSummary.standardDays} Công</span>
                </div>
              </div>
            </div>

            {/* OT Breakdown */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, background: 'var(--color-accent-soft, #E0F2F1)' }}>
              <div style={{ fontSize: 14, color: '#009688', marginBottom: 8 }}>
                Tổng hợp giờ làm thêm ngoài giờ:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>OT Ngày thường:</span>
                  <span>{selectedSummary.otHoursWeekday} Giờ</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>OT Cuối tuần:</span>
                  <span>{selectedSummary.otHoursWeekend} Giờ</span>
                </div>
                {EXTRA_HOUR_FIELDS.filter(({ name }) => Number(selectedSummary[name]) > 0).map(({ name, label }) => (
                  <div key={name} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{label}:</span>
                    <span>{selectedSummary[name]} Giờ</span>
                  </div>
                ))}
              </div>
            </div>

            <Button
              type="primary"
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => handleLock(selectedSummary)}
              disabled={selectedSummary.status === 'Đã khóa công'}
              loading={saving}
            >
              Khóa số liệu và chuẩn bị bảng lương
            </Button>
          </div>
        )}
      </Drawer>
    </div>
  );
};

