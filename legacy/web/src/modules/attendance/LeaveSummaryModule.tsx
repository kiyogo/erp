import { dataService } from '../../services/dataService';
import { collectionsApi, leaveCarryOverApi, leaveEntitlementApi, type LeaveCarryOverRow } from '../../api/endpoints';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';
import { attendanceNumber, employeeAttendanceFields, leaveBalance } from './attendanceRules';
import React, { useEffect, useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  EyeOutlined,
  EditOutlined,
  DollarOutlined,
  PieChartOutlined,
  UserOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Card, Tooltip, Progress } from '../../custom-ui';
import { EmployeeSelect } from '../hr/EmployeeSelect';

export interface EnterpriseLeaveSummaryItem {
  key: string;
  year?: number;
  employeeCode: string;
  employeeName: string;
  position: string;
  department: string;
  standardQuota: number;
  seniorityQuota: number;
  carriedOver: number;
  carriedForward?: number;
  carryOverTo?: number;
  carryOverFrom?: number;
  carryOverBasis?: string;
  totalEntitled: number;
  usedLeaves: number;
  remainingLeaves: number;
  leaveUsagePct: number;
  status: 'Còn nhiều phép' | 'Sắp hết phép' | 'Đã hết phép';
}

const INITIAL_LEAVES_SUMMARY: EnterpriseLeaveSummaryItem[] = [];

// Điều 114 Bộ luật Lao động 2019: cứ đủ 5 năm làm việc cho cùng một người sử dụng lao động thì được thêm 1 ngày phép năm.
const seniorityDays = (joinDate: string | undefined, year: number): number => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(joinDate || ''));
  if (!match || !year) return 0;
  const start = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const end = new Date(year, 11, 31);
  let years = end.getFullYear() - start.getFullYear();
  if (end < new Date(end.getFullYear(), start.getMonth(), start.getDate())) years -= 1;
  return Math.max(0, Math.floor(years / 5));
};

export const LeaveSummaryModule: React.FC = () => {
  const [data, setData] = useState<EnterpriseLeaveSummaryItem[]>(INITIAL_LEAVES_SUMMARY);
  const [employees, setEmployees] = useState(dataService.getEmployees());
  const [saving, setSaving] = useState(false);
  const [departmentOptions, setDepartmentOptions] = useState<{ label: string; value: string }[]>([]);

  useEffect(() => {
    void dataService.refreshGenericData('attendance_leave_summary').catch(() => message.error('Không thể tải dữ liệu từ máy chủ.'));
    const list = dataService.getGenericData('attendance_leave_summary');
    setData(Array.isArray(list) ? list : []);
    dataService.fetchOrgUnitsList().then((units) => setDepartmentOptions(units.map((u) => ({ label: u, value: u }))));
    const unsub = dataService.subscribe(() => {
      setEmployees(dataService.getEmployees());
      const updated = dataService.getGenericData('attendance_leave_summary');
      setData(Array.isArray(updated) ? updated : []);
      dataService.fetchOrgUnitsList().then((units) => setDepartmentOptions(units.map((u) => ({ label: u, value: u }))));
    });
    return unsub;
  }, []);

  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm();

  // Chuyển phép năm chưa nghỉ sang năm sau (Điều 113 khoản 4 Bộ luật Lao động 2019): theo thỏa thuận, nghỉ gộp tối đa 03 năm một lần.
  const [carryOpen, setCarryOpen] = useState(false);
  const [carryForm] = Form.useForm();
  const [carryRows, setCarryRows] = useState<LeaveCarryOverRow[] | null>(null);
  const [carrying, setCarrying] = useState(false);

  // Đổi năm, mức tối đa hay căn cứ thì kết quả xem trước cũ không còn đúng: xóa để phải xem trước lại.
  useEffect(() => (carryForm as any).subscribe(() => setCarryRows(null)), [carryForm]);

  const carryPayload = () => {
    const values = carryForm.getFieldsValue();
    const fromYear = attendanceNumber(values.fromYear, 'Năm chuyển phép', 2000, 2200);
    const maxDays = values.maxDays === undefined || values.maxDays === null || values.maxDays === '' ? null : attendanceNumber(values.maxDays, 'Số ngày chuyển tối đa', 0, 366);
    return { fromYear, maxDays, basis: String(values.basis || '').trim() };
  };
  const previewCarryOver = async () => {
    setCarrying(true);
    try { setCarryRows((await leaveCarryOverApi.run({ ...carryPayload(), preview: true })).data.rows); }
    catch (error: any) { message.error(error?.response?.data?.message || error.message || 'Không tính được số ngày chuyển.'); }
    finally { setCarrying(false); }
  };
  const applyCarryOver = async () => {
    setCarrying(true);
    try {
      const payload = carryPayload();
      if (!payload.basis) throw new Error('Vui lòng nhập căn cứ chuyển phép (thỏa thuận hoặc quy chế).');
      const { data: result } = await leaveCarryOverApi.run(payload);
      await dataService.refreshGenericData('attendance_leave_summary');
      message.success(`Đã chuyển phép năm ${result.fromYear} sang năm ${result.toYear} cho ${result.carried} nhân viên.`);
      setCarryOpen(false); setCarryRows(null);
    } catch (error: any) { message.error(error?.response?.data?.message || error.message || 'Không chuyển được phép.'); }
    finally { setCarrying(false); }
  };

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedSummary, setSelectedSummary] = useState<EnterpriseLeaveSummaryItem | null>(null);

  const totalEntitledAll = data.reduce((sum, item) => sum + item.totalEntitled, 0);
  const totalUsed = data.reduce((sum, item) => sum + item.usedLeaves, 0);
  const totalRemaining = data.reduce((sum, item) => sum + item.remainingLeaves, 0);

  const handleCreate = async (values: any) => {
    if (saving) return;
    setSaving(true);
    try {
      const employee = employeeAttendanceFields(employees, values.employeeName);
      const year = attendanceNumber(values.year, 'Năm theo dõi', 2000, 2200);
      if (!Number.isInteger(year)) throw new Error('Năm theo dõi phải là số nguyên.');
      const standardQuota = attendanceNumber(values.standardQuota, 'Phép chuẩn', 0, 366);
      const seniorityQuota = attendanceNumber(values.seniorityQuota ?? 0, 'Phép thâm niên', 0, 366);
      const carriedOver = attendanceNumber(values.carriedOver ?? 0, 'Phép chuyển tiếp', 0, 366);
      const usedLeaves = attendanceNumber(values.usedLeaves ?? 0, 'Phép đã sử dụng', 0, 366);
      const existing = data.find((item) => item.employeeCode === employee.employeeCode && (item.year || new Date().getFullYear()) === year);
      const record = { ...values, ...employee, key: existing?.key || crypto.randomUUID(), year, standardQuota, seniorityQuota, carriedOver, openingUsedLeaves: usedLeaves, ...leaveBalance(standardQuota, seniorityQuota, carriedOver, usedLeaves) };
      if (existing) await collectionsApi.update('attendance_leave_summary', existing.key, record);
      else await collectionsApi.create('attendance_leave_summary', record);
      await dataService.refreshGenericData('attendance_leave_summary');
      message.success(`Đã cập nhật quỹ phép năm cho: ${employee.employeeName}`);
      setModalOpen(false); form.resetFields();
    } catch (error: any) { message.error(error?.response?.data?.message || error.message || 'Không thể lưu quỹ phép.'); }
    finally { setSaving(false); }
  };

  // Điền phép chuẩn và phép thâm niên theo hợp đồng và ngày vào làm (Điều 113, 114 Bộ luật Lao động 2019).
  const fillLegalEntitlement = async () => {
    try {
      const values = form.getFieldsValue();
      if (!values.employeeName) throw new Error('Vui lòng chọn nhân sự trước.');
      const year = attendanceNumber(values.year, 'Năm theo dõi', 2000, 2200);
      const { data: result } = await leaveEntitlementApi.get(values.employeeName, year);
      form.setFieldsValue({ standardQuota: result.standardQuota, seniorityQuota: result.seniorityQuota });
      message.success(`Theo luật: ${result.standardQuota} ngày phép chuẩn và ${result.seniorityQuota} ngày thâm niên (làm ${result.monthsWorked} tháng trong năm).`);
    } catch (error: any) { message.error(error?.response?.data?.message || error.message || 'Không tính được hạn mức phép.'); }
  };

  const filteredData = data.filter((item) => {
    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchSearch =
      (item.employeeCode || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.employeeName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.department || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.position || '').toLowerCase().includes(searchText.toLowerCase());

    return matchStatus && matchSearch;
  });

  const columns = [
    {
      title: 'Mã và Họ tên nhân sự',
      key: 'employeeName',
      render: (_: any, record: EnterpriseLeaveSummaryItem) => (
        <div>
          <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', fontSize: 13.5 }}>{record.employeeName}</div>
          <div style={{ fontSize: 11.5, color: '#009688', fontWeight: 400, marginTop: 2 }}>
            Mã: <code>{record.employeeCode}</code> · Năm {record.year || new Date().getFullYear()}{record.position ? ` · ${record.position}` : ''}
          </div>
        </div>
      ),
    },
    {
      title: 'Khối phòng ban',
      dataIndex: 'department',
      key: 'department',
      width: 200,
      render: (dept: string) => <span style={{ color: 'var(--text-secondary, #475569)', fontSize: 12.5 }}>{dept}</span>,
    },
    {
      title: 'Phép chuẩn + Thâm niên',
      key: 'quota',
      width: 180,
      render: (_: any, record: EnterpriseLeaveSummaryItem) => (
        <div style={{ fontSize: 12 }}>
          <span>{record.standardQuota}</span> ngày chuẩn + <span style={{ color: '#009688', fontWeight: 400 }}>{record.seniorityQuota} ngày thâm niên</span>
        </div>
      ),
    },
    {
      title: 'Chuyển từ năm trước',
      dataIndex: 'carriedOver',
      key: 'carriedOver',
      width: 150,
      render: (d: number) => <span style={{ color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>+{d} ngày tồn cũ</span>,
    },
    {
      title: 'Tổng quỹ phép',
      dataIndex: 'totalEntitled',
      key: 'totalEntitled',
      width: 140,
      render: (d: number) => <span style={{ fontWeight: 400, color: '#009688', fontSize: 13.5 }}>{d} ngày</span>,
    },
    {
      title: 'Đã nghỉ / Tỷ lệ',
      key: 'used',
      width: 150,
      render: (_: any, record: EnterpriseLeaveSummaryItem) => (
        <div>
          <span style={{ fontWeight: 400, color: '#DC2626' }}>{record.usedLeaves} ngày</span>
          <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>Đã dùng {record.leaveUsagePct}%</div>
        </div>
      ),
    },
    {
      title: 'Phép còn lại khả dụng',
      dataIndex: 'remainingLeaves',
      key: 'remainingLeaves',
      width: 160,
      render: (d: number, record: EnterpriseLeaveSummaryItem) => (
        <div>
          <div style={{ fontWeight: 400, color: d > 3 ? '#16A34A' : '#D97706', fontSize: 14 }}>
            {d} Ngày phép
          </div>
          <Tag color={d > 3 ? 'success' : d > 0 ? 'warning' : 'error'}>{record.status}</Tag>
          {!!record.carriedForward && <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Đã chuyển {record.carriedForward} ngày sang năm {record.carryOverTo}</div>}
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 110,
      render: (_: any, record: EnterpriseLeaveSummaryItem) => (
        <Button
          icon={<EyeOutlined />}
          onClick={() => {
            setSelectedSummary(record);
            setDrawerOpen(true);
          }}
        >
          Sổ phép
        </Button>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Tổng quỹ phép năm toàn công ty</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#009688', marginTop: 4 }}>
            {totalEntitledAll} Ngày phép
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', marginTop: 2 }}>Bao gồm 12 ngày chuẩn + Phép thâm niên</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Đã sử dụng nghỉ trong năm</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#DC2626', marginTop: 4 }}>
            {totalUsed} Ngày phép ({(totalEntitledAll ? Math.round((totalUsed / totalEntitledAll) * 100) : 0)}%)
          </div>
          <div style={{ fontSize: 11.5, color: '#DC2626', marginTop: 2 }}>Theo số liệu điều chỉnh quỹ phép đã lưu</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Quỹ phép khả dụng còn lại</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#16A34A', marginTop: 4 }}>
            {totalRemaining} Ngày phép
          </div>
          <div style={{ fontSize: 11.5, color: '#16A34A', marginTop: 2 }}>Theo năm theo dõi của từng sổ phép</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Tổng phép thâm niên đã ghi nhận</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#009688', marginTop: 4 }}>
            {data.reduce((sum, item) => sum + item.seniorityQuota, 0)} Ngày
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', marginTop: 2 }}>Theo cấu hình quỹ phép của từng nhân viên</div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả nhân sự' },
            { key: 'Còn nhiều phép', label: 'Còn nhiều phép', icon: <CheckCircleOutlined style={{ color: '#10B981' }} /> },
            { key: 'Sắp hết phép', label: 'Sắp hết phép', icon: <ClockCircleOutlined style={{ color: '#F59E0B' }} /> },
            { key: 'Đã hết phép', label: 'Đã hết phép', icon: <CloseCircleOutlined style={{ color: '#EF4444' }} /> },
          ].map((tab) => (
            <Button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              style={{
                backgroundColor: statusFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: statusFilter === tab.key ? '#009688' : '#CBD5E1',
                color: statusFilter === tab.key ? '#00796B' : '#475569',
                fontWeight: 400,
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo mã NV, họ tên, phòng ban..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />

          <Button icon={<DownloadOutlined />} onClick={() => downloadFile('Quy_phep_nam.xlsx', generateValidXlsxBlob([['Năm', 'Mã NV', 'Nhân viên', 'Phòng ban', 'Phép chuẩn', 'Thâm niên', 'Chuyển tiếp', 'Tổng quỹ', 'Đã nghỉ', 'Còn lại'], ...filteredData.map((item) => [item.year || new Date().getFullYear(), item.employeeCode, item.employeeName, item.department, item.standardQuota, item.seniorityQuota, item.carriedOver, item.totalEntitled, item.usedLeaves, item.remainingLeaves])]))}>
            Xuất Báo Cáo
          </Button>

          <Button icon={<CalendarOutlined />} onClick={() => { carryForm.resetFields(); carryForm.setFieldsValue({ fromYear: new Date().getFullYear() }); setCarryRows(null); setCarryOpen(true); }}>
            Chuyển phép sang năm sau
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              form.resetFields();
              form.setFieldsValue({
                year: new Date().getFullYear(),
                standardQuota: 12,
                seniorityQuota: 0,
                carriedOver: 0,
                usedLeaves: 0,
              });
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Điều chỉnh quỹ phép
          </Button>
        </div>
      </div>

      {/* Main Table */}
      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} pagination={{ pageSize: 8 }} />
      </div>

      {/* MODAL: Điều chỉnh quỹ phép */}
      <Modal
        title="Điều Chỉnh Hạn Mức Quỹ Phép Năm &amp; Thâm Niên"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={640}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="employeeCode" label="Mã nhân viên" rules={[{ required: true }]}>
              <Input readOnly />
            </Form.Item>
            <Form.Item name="department" label="Phòng ban trực thuộc" >
              <Select
                placeholder="Chọn phòng ban trực thuộc..."
                options={Array.from(new Set([...departmentOptions.map((item) => item.value), ...employees.map((item) => item.department)].filter(Boolean))).map((value) => ({ label: value, value }))}
              />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="employeeName" label="Họ tên nhân sự" rules={[{ required: true }]}>
              <EmployeeSelect valueKey="id" onCreated={() => setEmployees(dataService.getEmployees())} onSelectEmployee={(employee) => { if (employee) { const existing = data.find((item) => item.employeeCode === employee.code && (item.year || new Date().getFullYear()) === Number(form.getFieldValue('year'))); form.setFieldsValue({ ...(existing || {}), employeeName: employee.key, employeeCode: employee.code, department: employee.department, position: employee.position, seniorityQuota: (existing as any)?.seniorityQuota ?? seniorityDays(employee.joinDate, Number(form.getFieldValue('year'))), usedLeaves: (existing as any)?.openingUsedLeaves ?? existing?.usedLeaves ?? 0 }); } }} />
            </Form.Item>
            <Form.Item name="position" label="Chức danh">
              <Input placeholder="Ví dụ: Senior DevOps" />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="standardQuota" label="Phép chuẩn năm" rules={[{ required: true }]}>
              <Input type="number" min={0} max={366} step={0.5} />
            </Form.Item>
            <Form.Item name="seniorityQuota" label="Phép thâm niên">
              <Input type="number" min={0} max={5} />
            </Form.Item>
            <Form.Item name="carriedOver" label="Tồn năm trước">
              <Input type="number" min={0} max={10} />
            </Form.Item>
          </div>

          <Form.Item name="year" label="Năm theo dõi" rules={[{ required: true }]}>
            <Input type="number" min={2000} max={2200} />
          </Form.Item>
          <Button onClick={fillLegalEntitlement} style={{ marginBottom: 12 }}>Tính hạn mức theo luật</Button>
          <Form.Item name="usedLeaves" label="Phép đã sử dụng">
            <Input type="number" min={0} max={366} step={0.5} />
          </Form.Item>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu &amp; Cập nhật quỹ phép
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal title="Chuyển phép năm chưa nghỉ sang năm sau" open={carryOpen} onCancel={() => setCarryOpen(false)} footer={null} width={860}>
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)', lineHeight: 1.6, marginBottom: 12 }}>
          Phép năm không tự chuyển sang năm sau. Người lao động và doanh nghiệp thỏa thuận nghỉ gộp, tối đa 03 năm một lần (Điều 113 khoản 4 Bộ luật Lao động 2019), nên số ngày chuyển không vượt phép của năm chuyển cộng phần chuyển tiếp còn gốc từ năm liền trước. Ngày đang chờ duyệt không được chuyển. Phần không chuyển do doanh nghiệp quyết định theo quy chế.
        </div>
        <Form form={carryForm} layout="vertical">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="fromYear" label="Năm chuyển phép" rules={[{ required: true }]}>
              <Input type="number" min={2000} max={2200} />
            </Form.Item>
            <Form.Item name="maxDays" label="Số ngày chuyển tối đa theo quy chế">
              <Input type="number" min={0} max={366} step={0.5} placeholder="Để trống nếu chỉ áp giới hạn của luật" />
            </Form.Item>
          </div>
          <Form.Item name="basis" label="Căn cứ chuyển phép" rules={[{ required: true }]}>
            <Input placeholder="Ví dụ: Thỏa thuận nghỉ gộp ngày 20/12/2026, quy chế nghỉ phép điều 5" />
          </Form.Item>
        </Form>
        {carryRows && (
          <KTable
            rowKey="employeeId"
            dataSource={carryRows}
            pagination={{ pageSize: 8, showSizeChanger: true }}
            disableCache
            columns={[
              { title: 'Nhân viên', key: 'employee', render: (_: any, row: LeaveCarryOverRow) => `${row.employeeName} (${row.employeeCode})` },
              { title: 'Còn lại', dataIndex: 'remaining', key: 'remaining', width: 90, render: (value?: number) => value ?? '' },
              { title: 'Chờ duyệt', dataIndex: 'pending', key: 'pending', width: 90, render: (value?: number) => value ?? '' },
              { title: 'Giới hạn luật', dataIndex: 'legalCap', key: 'legalCap', width: 110, render: (value?: number) => value ?? '' },
              { title: 'Chuyển', dataIndex: 'days', key: 'days', width: 80 },
              { title: 'Không chuyển', dataIndex: 'forfeited', key: 'forfeited', width: 110, render: (value?: number) => value ?? '' },
              { title: 'Ghi chú', key: 'note', render: (_: any, row: LeaveCarryOverRow) => <span style={{ fontSize: 12 }}>{row.status === 'done' ? <Tag color="success">Đã chuyển</Tag> : row.status === 'error' ? <Tag color="error">Lỗi</Tag> : null} {row.note}</span> },
            ]}
          />
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <Button onClick={() => setCarryOpen(false)}>Hủy</Button>
          <Button onClick={previewCarryOver} loading={carrying}>Xem trước</Button>
          <Button type="primary" onClick={applyCarryOver} loading={carrying} disabled={!carryRows?.some((row) => row.status === 'ready')}>Chuyển phép</Button>
        </div>
      </Modal>

      {/* DRAWER: Sổ Theo Dõi Quỹ Phép Cá Nhân */}
      <Drawer
        title="Sổ Theo Dõi Quỹ Phép Năm &amp; Lịch Sử Nghỉ Phép"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={580}
      >
        {selectedSummary && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 13, color: '#009688', fontWeight: 400 }}>{selectedSummary.employeeCode}</div>
                  <div style={{ fontSize: 17, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                    {selectedSummary.employeeName}
                  </div>
                </div>
                <Tag color={selectedSummary.remainingLeaves > 3 ? 'success' : 'warning'}>
                  {selectedSummary.status}
                </Tag>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                {selectedSummary.position} · {selectedSummary.department}
              </div>
            </div>

            {/* Leave Balance Overview */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 10 }}>
                Cơ Cấu Hạn Mức Phép Năm {selectedSummary.year || new Date().getFullYear()}:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Phép năm theo luật quy định:</span>
                  <span>{selectedSummary.standardQuota} Ngày</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Cộng thưởng phép thâm niên:</span>
                  <span style={{ color: '#009688' }}>+{selectedSummary.seniorityQuota} Ngày</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Phép năm trước chuyển tiếp:</span>
                  <span style={{ color: '#009688' }}>+{selectedSummary.carriedOver} Ngày</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-color, #E2E8F0)', paddingTop: 6 }}>
                  <span style={{ color: 'var(--text-primary, #0F172A)', fontWeight: 400 }}>Tổng quỹ phép được hưởng:</span>
                  <span style={{ color: '#009688', fontSize: 13.5 }}>{selectedSummary.totalEntitled} Ngày phép</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#DC2626' }}>Đã nghỉ phép trong năm:</span>
                  <span style={{ color: '#DC2626' }}>- {selectedSummary.usedLeaves} Ngày ({selectedSummary.leaveUsagePct}%)</span>
                </div>
                {!!selectedSummary.carriedForward && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Đã chuyển sang năm {selectedSummary.carryOverTo}:</span>
                    <span>- {selectedSummary.carriedForward} Ngày</span>
                  </div>
                )}
                {!!selectedSummary.carryOverBasis && (
                  <div style={{ color: 'var(--text-muted, #64748B)' }}>Căn cứ chuyển từ năm {selectedSummary.carryOverFrom}: {selectedSummary.carryOverBasis}</div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', background: '#F0FDF4', padding: '8px 10px', borderRadius: 6 }}>
                  <span style={{ color: '#166534', fontWeight: 400 }}>Quỹ phép còn lại khả dụng:</span>
                  <span style={{ color: '#16A34A', fontSize: 15 }}>{selectedSummary.remainingLeaves} Ngày phép</span>
                </div>
              </div>
            </div>

            {/* Compensation Policy */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, background: 'var(--bg-subtle, #F8FAFC)' }}>
              <div style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 6 }}>
                Chính Sách Thanh Toán Phép Tồn Cuối Năm:
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary, #475569)', lineHeight: 1.6 }}>
                Chưa cấu hình chính sách thanh toán phép tồn. Sổ phép hiện ghi nhận hạn mức và số ngày sử dụng do cán bộ nhân sự điều chỉnh; cần đối chiếu với các đơn nghỉ đã duyệt.
              </div>
            </div>

            <Button
              type="primary"
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => {
                downloadFile(`So_phep_${selectedSummary.employeeCode}.pdf`, generateValidPdfBlob('Sổ theo dõi phép năm', `${selectedSummary.employeeName} - ${selectedSummary.year || new Date().getFullYear()}`, [`Mã nhân viên: ${selectedSummary.employeeCode}`, `Phòng ban: ${selectedSummary.department}`, `Phép chuẩn: ${selectedSummary.standardQuota}`, `Phép thâm niên: ${selectedSummary.seniorityQuota}`, `Tồn năm trước: ${selectedSummary.carriedOver}`, `Tổng quỹ: ${selectedSummary.totalEntitled}`, `Đã sử dụng: ${selectedSummary.usedLeaves}`, `Còn lại: ${selectedSummary.remainingLeaves}`]));
              }}
            >
              In Sổ Phép Năm Cá Nhân (PDF)
            </Button>
          </div>
        )}
      </Drawer>
    </div>
  );
};

