import { dataService } from '../../services/dataService';
import { collectionsApi } from '../../api/endpoints';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';
import { attendanceDate, attendanceNumber, dateRangeDays, employeeAttendanceFields } from './attendanceRules';
import React, { useEffect, useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  AlertOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  EyeOutlined,
  CheckOutlined,
  CloseOutlined,
  FileTextOutlined,
  HistoryOutlined,
  DollarOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Card, Tooltip } from '../../custom-ui';
import { EmployeeSelect } from '../hr/EmployeeSelect';

export interface EnterpriseAlertItem {
  key: string;
  alertCode: string;
  employeeName: string;
  empCode: string;
  department: string;
  position: string;
  alertType: 'Quên chấm công ra về' | 'Đi muộn quá 3 lần/tháng' | 'Chấm công ngoài Geofence' | 'Chấm công trùng lặp thẻ' | 'Về sớm không phép';
  alertDate: string;
  details: string;
  explanationText?: string;
  explanationProof?: string;
  penaltyAmount?: number;
  status: 'Chờ nhân viên giải trình' | 'Đã giải trình hợp lệ' | 'Đã trừ phạt chuyên cần';
}

interface AttendanceExplanation {
  key: string;
  employeeName: string;
  date: string;
  reason: string;
  note?: string;
  status: 'Chờ duyệt' | 'Đã duyệt' | 'Từ chối';
  createdAt?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

const INITIAL_ALERTS: EnterpriseAlertItem[] = [];

export const AttendanceAlertsModule: React.FC = () => {
  const [data, setData] = useState<EnterpriseAlertItem[]>(INITIAL_ALERTS);
  const [explanations, setExplanations] = useState<AttendanceExplanation[]>([]);
  const [explanationsLoading, setExplanationsLoading] = useState(true);
  const [reviewingExplanationKey, setReviewingExplanationKey] = useState('');
  const [employees, setEmployees] = useState(dataService.getEmployees());
  const [saving, setSaving] = useState(false);
  const [departmentOptions, setDepartmentOptions] = useState<{ label: string; value: string }[]>([]);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    void dataService.fetchOrgUnitsList()
      .then((units) => { if (active) setDepartmentOptions(units.map((u) => ({ label: u, value: u }))); })
      .catch(() => { if (active) message.error('Không thể tải danh sách phòng ban.'); });
    void Promise.all([
      dataService.refreshGenericData('attendance_alerts'),
      dataService.refreshGenericData('attendance_explanations'),
    ]).then(([alerts, submitted]) => {
      if (!active) return;
      setData(alerts);
      setExplanations(submitted);
      unsubscribe = dataService.subscribe(() => {
        if (!active) return;
        setEmployees(dataService.getEmployees());
        setData(dataService.getGenericData('attendance_alerts'));
        setExplanations(dataService.getGenericData('attendance_explanations'));
        void dataService.fetchOrgUnitsList()
          .then((units) => { if (active) setDepartmentOptions(units.map((u) => ({ label: u, value: u }))); })
          .catch(() => { if (active) message.error('Không thể tải danh sách phòng ban.'); });
      });
    }).catch((error: any) => {
      if (active) message.error(error?.response?.data?.message || 'Không thể tải dữ liệu từ máy chủ.');
    }).finally(() => { if (active) setExplanationsLoading(false); });
    return () => { active = false; unsubscribe(); };
  }, []);

  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedAlert, setSelectedAlert] = useState<EnterpriseAlertItem | null>(null);

  const pendingCount = data.filter((d) => d.status === 'Chờ nhân viên giải trình').length;
  const approvedCount = data.filter((d) => d.status === 'Đã giải trình hợp lệ').length;
  const penalizedCount = data.filter((d) => d.status === 'Đã trừ phạt chuyên cần').length;

  const handleCreate = async (values: any) => {
    if (saving) return;
    setSaving(true);
    try {
      dateRangeDays(values.alertDate, values.alertDate);
      await collectionsApi.create('attendance_alerts', { ...values, ...employeeAttendanceFields(employees, values.employeeName), key: crypto.randomUUID(), penaltyAmount: 0, status: 'Chờ nhân viên giải trình' });
      await dataService.refreshGenericData('attendance_alerts');
      message.success('Đã ghi nhận cảnh báo bất thường.'); setModalOpen(false); form.resetFields();
    } catch (error: any) { message.error(error?.response?.data?.message || error.message || 'Không thể lưu cảnh báo.'); }
    finally { setSaving(false); }
  };

  const handleDecision = async (record: EnterpriseAlertItem, accepted: boolean) => {
    if (saving || record.status !== 'Chờ nhân viên giải trình') return;
    setSaving(true);
    try {
      if (!record.explanationText?.trim()) throw new Error('Vui lòng nhập nội dung giải trình hoặc kết luận xử lý.');
      const penaltyAmount = accepted ? 0 : attendanceNumber(record.penaltyAmount, 'Số tiền ghi nhận xử lý', 0);
      await collectionsApi.update('attendance_alerts', record.key, { status: accepted ? 'Đã giải trình hợp lệ' : 'Đã trừ phạt chuyên cần', explanationText: record.explanationText, penaltyAmount });
      await dataService.refreshGenericData('attendance_alerts');
      message.success('Đã lưu kết quả xử lý cảnh báo.'); setDrawerOpen(false);
    } catch (error: any) { message.error(error?.response?.data?.message || error.message || 'Không thể lưu kết quả xử lý.'); }
    finally { setSaving(false); }
  };
  const handleApproveExplanation = (record: EnterpriseAlertItem) => handleDecision(record, true);
  const handlePenalize = (record: EnterpriseAlertItem) => handleDecision(record, false);

  const handleExplanationDecision = async (record: AttendanceExplanation, status: 'Đã duyệt' | 'Từ chối') => {
    if (reviewingExplanationKey || record.status !== 'Chờ duyệt') return;
    setReviewingExplanationKey(record.key);
    try {
      await collectionsApi.update('attendance_explanations', record.key, { status });
      setExplanations(await dataService.refreshGenericData('attendance_explanations'));
      message.success(status === 'Đã duyệt' ? 'Đã duyệt giải trình chấm công.' : 'Đã từ chối giải trình chấm công.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || error.message || 'Không thể cập nhật giải trình.');
    } finally { setReviewingExplanationKey(''); }
  };

  const filteredData = data.filter((item) => {
    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchSearch =
      (item.alertCode || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.employeeName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.department || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.alertType || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.details || '').toLowerCase().includes(searchText.toLowerCase());

    return matchStatus && matchSearch;
  });

  const columns = [
    {
      title: 'Mã và Loại cảnh báo bất thường',
      key: 'alertCode',
      render: (_: any, record: EnterpriseAlertItem) => (
        <div>
          <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertOutlined style={{ color: '#D97706', fontSize: 15 }} />
            {record.alertType}
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', fontWeight: 400, marginTop: 2 }}>
            Mã sự vụ: <code>{record.alertCode}</code>
          </div>
        </div>
      ),
    },
    {
      title: 'Nhân sự và Phòng ban',
      key: 'employee',
      width: 220,
      render: (_: any, record: EnterpriseAlertItem) => (
        <div>
          <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', fontSize: 13 }}>{record.employeeName}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
            Mã: <code>{record.empCode}</code> · {record.department}
          </div>
        </div>
      ),
    },
    {
      title: 'Chi tiết hiện tượng',
      dataIndex: 'details',
      key: 'details',
      render: (det: string) => <span style={{ color: 'var(--text-secondary, #475569)', fontSize: 12 }}>{det}</span>,
    },
    {
      title: 'Ngày ghi nhận',
      dataIndex: 'alertDate',
      key: 'alertDate',
      width: 120,
      render: (d: string) => <span style={{ fontSize: 12.5, fontWeight: 400 }}>{d}</span>,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 160,
      render: (status: string) => {
        let color = 'default';
        if (status === 'Chờ nhân viên giải trình') color = 'warning';
        if (status === 'Đã giải trình hợp lệ') color = 'success';
        if (status === 'Đã trừ phạt chuyên cần') color = 'error';
        return <Tag color={color}>{status === 'Đã trừ phạt chuyên cần' ? 'Đã ghi nhận xử lý' : status}</Tag>;
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 120,
      render: (_: any, record: EnterpriseAlertItem) => (
        <Button
          icon={<EyeOutlined />}
          onClick={() => {
            setSelectedAlert(record);
            setDrawerOpen(true);
          }}
        >
          Xử lý
        </Button>
      ),
    },
  ];

  const explanationColumns = [
    { title: 'Nhân viên', dataIndex: 'employeeName', key: 'employeeName', width: 180 },
    { title: 'Ngày', dataIndex: 'date', key: 'date', width: 120 },
    { title: 'Lý do', dataIndex: 'reason', key: 'reason', width: 200 },
    { title: 'Ghi chú', dataIndex: 'note', key: 'note', render: (note: string) => note || '-' },
    {
      title: 'Trạng thái', dataIndex: 'status', key: 'explanationStatus', width: 120,
      render: (status: AttendanceExplanation['status']) => <Tag color={status === 'Đã duyệt' ? 'success' : status === 'Từ chối' ? 'error' : 'warning'}>{status}</Tag>,
    },
    { title: 'Người duyệt', dataIndex: 'reviewedBy', key: 'reviewedBy', width: 150, render: (name: string) => name || '-' },
    {
      title: 'Thời điểm duyệt', dataIndex: 'reviewedAt', key: 'reviewedAt', width: 170,
      render: (value: string) => value ? new Date(value).toLocaleString('vi-VN') : '-',
    },
    {
      title: 'Thao tác', key: 'reviewActions', width: 175,
      render: (_: unknown, record: AttendanceExplanation) => record.status === 'Chờ duyệt' ? (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button type="primary" disabled={Boolean(reviewingExplanationKey)} loading={reviewingExplanationKey === record.key} onClick={() => void handleExplanationDecision(record, 'Đã duyệt')}>Duyệt</Button>
          <Button disabled={Boolean(reviewingExplanationKey)} onClick={() => void handleExplanationDecision(record, 'Từ chối')}>Từ chối</Button>
        </div>
      ) : '-',
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Tổng bất thường trong tháng</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#009688', marginTop: 4 }}>
            {data.length} Sự vụ
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', marginTop: 2 }}>Cảnh báo đã được lưu trên hệ thống</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Chờ nhân sự gửi giải trình</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#D97706', marginTop: 4 }}>
            {pendingCount} Trường hợp
          </div>
          <div style={{ fontSize: 11.5, color: '#D97706', marginTop: 2 }}>Thời hạn phản hồi tối đa: 48h làm việc</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Đã duyệt giải trình hợp lệ</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#16A34A', marginTop: 4 }}>
            {approvedCount} Trường hợp
          </div>
          <div style={{ fontSize: 11.5, color: '#16A34A', marginTop: 2 }}>Đã lưu kết quả giải trình hợp lệ</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Đã ghi nhận xử lý chuyên cần</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#DC2626', marginTop: 4 }}>
            {penalizedCount} Sự vụ
          </div>
          <div style={{ fontSize: 11.5, color: '#DC2626', marginTop: 2 }}>Số tiền ghi nhận xử lý, chưa khấu trừ vào lương</div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả cảnh báo' },
            { key: 'Chờ nhân viên giải trình', label: 'Chờ giải trình', icon: <ClockCircleOutlined style={{ color: '#F59E0B' }} /> },
            { key: 'Đã giải trình hợp lệ', label: 'Đã duyệt hợp lệ', icon: <CheckCircleOutlined style={{ color: '#10B981' }} /> },
            { key: 'Đã trừ phạt chuyên cần', label: 'Đã ghi nhận xử lý', icon: <CloseCircleOutlined style={{ color: '#EF4444' }} /> },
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
            placeholder="Tìm theo mã, tên nhân sự, loại bất thường..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />

          <Button icon={<DownloadOutlined />} onClick={() => downloadFile('Canh_bao_cham_cong.xlsx', generateValidXlsxBlob([['Mã', 'Nhân viên', 'Mã NV', 'Ngày', 'Loại', 'Chi tiết', 'Giải trình', 'Số tiền ghi nhận', 'Trạng thái'], ...filteredData.map((item) => [item.alertCode, item.employeeName, item.empCode, item.alertDate, item.alertType, item.details, item.explanationText || '', item.penaltyAmount || 0, item.status])]))}>
            Xuất Báo Cáo
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              form.resetFields();
              form.setFieldsValue({
                alertCode: `CB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
                alertType: 'Quên chấm công ra về',
                alertDate: attendanceDate(),
              });
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Ghi nhận cảnh báo mới
          </Button>
        </div>
      </div>

      {/* Main Table */}
      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} pagination={{ pageSize: 8 }} />
      </div>

      <section style={{ marginTop: 22 }}>
        <div style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0, color: 'var(--text-primary, #0F172A)', fontSize: 16 }}>Giải trình nhân viên gửi</h3>
          <div style={{ marginTop: 4, color: 'var(--text-muted, #64748B)', fontSize: 12 }}>
            {explanations.filter(item => item.status === 'Chờ duyệt').length} đơn đang chờ. Quyết định chỉ cập nhật trạng thái giải trình, không sửa dữ liệu giờ chấm công.
          </div>
        </div>
        <div className="transparent-table-card">
          <KTable
            dataSource={[...explanations].sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')))}
            columns={explanationColumns}
            rowKey="key"
            loading={explanationsLoading}
            pagination={{ pageSize: 8 }}
            locale={{ emptyText: 'Chưa có giải trình nhân viên gửi.' }}
            scroll={{ x: 'max-content' }}
          />
        </div>
      </section>

      {/* MODAL: Thêm cảnh báo mới */}
      <Modal
        title="Ghi Nhận Cảnh Báo Chấm Công Bất Thường Mới"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={640}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="alertCode" label="Mã cảnh báo" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="alertType" label="Loại bất thường" rules={[{ required: true }]}>
              <Select
                options={[
                  { label: 'Quên chấm công ra về', value: 'Quên chấm công ra về' },
                  { label: 'Đi muộn quá 3 lần/tháng', value: 'Đi muộn quá 3 lần/tháng' },
                  { label: 'Chấm công ngoài Geofence', value: 'Chấm công ngoài Geofence' },
                  { label: 'Chấm công trùng lặp thẻ', value: 'Chấm công trùng lặp thẻ' },
                  { label: 'Về sớm không phép', value: 'Về sớm không phép' },
                ]}
              />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="employeeName" label="Nhân viên vi phạm" rules={[{ required: true }]}>
              <EmployeeSelect valueKey="id" onCreated={() => setEmployees(dataService.getEmployees())} onSelectEmployee={(employee) => { if (employee) form.setFieldsValue({ department: employee.department }); }} />
            </Form.Item>
            <Form.Item name="department" label="Phòng ban trực thuộc" >
              <Select
                placeholder="Chọn phòng ban trực thuộc..."
                options={Array.from(new Set([...departmentOptions.map((item) => item.value), ...employees.map((item) => item.department)].filter(Boolean))).map((value) => ({ label: value, value }))}
              />
            </Form.Item>
          </div>

          <Form.Item name="details" label="Chi tiết hiện tượng bất thường" rules={[{ required: true }]}>
            <Input.TextArea rows={3} placeholder="Ví dụ: Đi muộn 25 phút không báo trước..." />
          </Form.Item>

          <Form.Item name="alertDate" label="Ngày ghi nhận" rules={[{ required: true }]}>
            <Input type="date" />
          </Form.Item>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Tạo cảnh báo &amp; Gửi thông báo
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Xử Lý Giải Trình & Vi Phạm */}
      <Drawer
        title="Hồ Sơ Giải Trình Bất Thường &amp; Xử Lý Chuyên Cần"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={580}
      >
        {selectedAlert && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: 13, color: '#009688', fontWeight: 400 }}>{selectedAlert.alertCode}</div>
                  <div style={{ fontSize: 17, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                    {selectedAlert.employeeName}
                  </div>
                </div>
                <Tag color={selectedAlert.status === 'Đã giải trình hợp lệ' ? 'success' : 'warning'}>
                  {selectedAlert.status}
                </Tag>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                {selectedAlert.position} · {selectedAlert.department} (Mã: {selectedAlert.empCode})
              </div>
            </div>

            {/* Alert Detail */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 8 }}>
                Nội Dung Bất Thường Ghi Nhận:
              </div>
              <div style={{ fontSize: 12.5, color: '#DC2626', background: '#FEF2F2', padding: '10px 12px', borderRadius: 6 }}>
                <span>{selectedAlert.alertType}:</span> {selectedAlert.details}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 6 }}>
                Ngày xảy ra: <span>{selectedAlert.alertDate}</span>
              </div>
            </div>

            {/* Explanation */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 8 }}>
                Nội Dung Giải Trình Của Nhân Sự:
              </div>
              {selectedAlert.explanationText ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 12.5, color: 'var(--text-primary, #0F172A)', background: 'var(--bg-subtle, #F8FAFC)', padding: '10px 12px', borderRadius: 6, lineHeight: 1.6 }}>
                    "{selectedAlert.explanationText}"
                  </div>
                  {selectedAlert.explanationProof && (
                    <div style={{ fontSize: 12, color: '#009688', background: 'var(--color-accent-soft, #E0F2F1)', padding: '8px 12px', borderRadius: 6 }}>
                      Chứng từ đính kèm: {selectedAlert.explanationProof}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: '#94A3B8', fontStyle: 'italic' }}>
                  Chưa có nội dung giải trình được lưu.
                </div>
              )}
            </div>

            {selectedAlert.status === 'Chờ nhân viên giải trình' && <div>
              <label>Giải trình / Kết luận xử lý<Input.TextArea value={selectedAlert.explanationText || ''} onChange={(event) => setSelectedAlert({ ...selectedAlert, explanationText: event.target.value })} rows={3} /></label>
              <label>Số tiền ghi nhận xử lý<Input type="number" min={0} value={selectedAlert.penaltyAmount ?? 0} onChange={(event) => setSelectedAlert({ ...selectedAlert, penaltyAmount: Number(event.target.value) })} /></label>
            </div>}
            {/* Actions */}
            {selectedAlert.status === 'Chờ nhân viên giải trình' && (
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <Button
                  style={{ flex: 1, borderColor: '#DC2626', color: '#DC2626' }}
                  icon={<CloseOutlined />}
                  onClick={() => handlePenalize(selectedAlert)}
                >
                  Ghi nhận xử lý chuyên cần
                </Button>
                <Button
                  type="primary"
                  style={{ flex: 1, backgroundColor: '#009688', borderColor: '#009688' }}
                  icon={<CheckOutlined />}
                  onClick={() => handleApproveExplanation(selectedAlert)}
                >
                  Chấp Thuận Giải Trình
                </Button>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};

