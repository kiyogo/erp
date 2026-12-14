import React, { useState, useEffect } from 'react';
import {
  ClockCircleOutlined,
  CheckCircleOutlined,
  LogoutOutlined,
  CalendarOutlined,
  DownloadOutlined,
  EnvironmentOutlined,
  FormOutlined,
  EyeOutlined,
  SearchOutlined,
  PrinterOutlined,
  SafetyCertificateOutlined,
  InfoCircleOutlined,
  WarningOutlined,
  ThunderboltOutlined,
  GlobalOutlined,
  EditOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer } from '../../custom-ui';
import { dataService } from '../../services/dataService';
import { collectionsApi } from '../../api/endpoints';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';

export const EmployeeTimesheetModule: React.FC = () => {
  const [data, setData] = useState<any[]>([]);
  const [explanations, setExplanations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(new Date().toLocaleTimeString('vi-VN'));
  const [filterTab, setFilterTab] = useState<'all' | 'ontime' | 'late' | 'ot'>('all');
  const [searchText, setSearchText] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<any | null>(null);
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    setData([]);
    setExplanations([]);
    setLoading(true);
    void Promise.all([
      dataService.refreshGenericData('employee_timesheets'),
      dataService.refreshGenericData('attendance_explanations'),
    ]).then(([timesheets, submitted]) => {
      if (!active) return;
      setData(timesheets);
      setExplanations(submitted);
      unsubscribe = dataService.subscribe(() => {
        setData(dataService.getGenericData('employee_timesheets'));
        setExplanations(dataService.getGenericData('attendance_explanations'));
      });
    }).catch((error: any) => {
      if (active) message.error(error?.response?.data?.message || 'Không thể tải dữ liệu chấm công từ máy chủ.');
    }).finally(() => { if (active) setLoading(false); });
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString('vi-VN'));
    }, 1000);
    return () => { active = false; clearInterval(timer); unsubscribe(); };
  }, []);

  const handleClock = async (type: 'in' | 'out') => {
    if (saving) return;
    setSaving(true);
    try {
      await dataService.addEmployeeCheckin(type);
      message.success(type === 'in' ? 'Đã ghi nhận giờ vào.' : 'Đã ghi nhận giờ ra.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể ghi nhận chấm công.');
    } finally { setSaving(false); }
  };

  const handleExplain = async (values: any) => {
    if (saving) return;
    setSaving(true);
    try {
      await collectionsApi.create('attendance_explanations', { ...values, key: crypto.randomUUID(), status: 'Chờ duyệt' });
      const submitted = await dataService.refreshGenericData('attendance_explanations');
      setExplanations(submitted);
      message.success(`Đã lưu giải trình ngày ${values.date}.`);
      setModalOpen(false);
      form.resetFields();
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không thể gửi giải trình.'); }
    finally { setSaving(false); }
  };

  const explanationColumns = [
    { title: 'Ngày cần giải trình', dataIndex: 'date', key: 'date', width: 150 },
    { title: 'Lý do', dataIndex: 'reason', key: 'reason', width: 220 },
    { title: 'Ghi chú', dataIndex: 'note', key: 'note', render: (note: string) => note || '-' },
    {
      title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 130,
      render: (status: string) => <Tag color={status === 'Đã duyệt' ? 'success' : status === 'Từ chối' ? 'error' : 'warning'}>{status}</Tag>,
    },
    { title: 'Người duyệt', dataIndex: 'reviewedBy', key: 'reviewedBy', width: 150, render: (name: string) => name || '-' },
    {
      title: 'Thời điểm duyệt', dataIndex: 'reviewedAt', key: 'reviewedAt', width: 180,
      render: (value: string) => value ? new Date(value).toLocaleString('vi-VN') : '-',
    },
  ];

  const filteredData = data.filter((item) => {
    let matchTab = true;
    if (filterTab === 'ontime') matchTab = (item.status || '').includes('Đúng giờ');
    else if (filterTab === 'late') matchTab = (item.status || '').includes('Đi muộn') || (item.status || '').includes('Chưa quẹt');
    else if (filterTab === 'ot') matchTab = (item.duration || '').includes('OT') || (item.note || '').toLowerCase().includes('ot');

    const matchSearch =
      (item.date || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.status || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.note || '').toLowerCase().includes(searchText.toLowerCase());

    return matchTab && matchSearch;
  });

  const columns = [
    {
      title: 'Ngày làm việc',
      dataIndex: 'date',
      key: 'date',
      render: (d: string) => <span style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{d}</span>,
    },
    {
      title: 'Giờ vào',
      dataIndex: 'checkIn',
      key: 'checkIn',
      render: (t: string) => (
        <span style={{ color: t !== 'Chưa quẹt' ? '#2E7D32' : '#D32F2F', fontWeight: 400 }}>
          {t}
        </span>
      ),
    },
    {
      title: 'Giờ ra',
      dataIndex: 'checkOut',
      key: 'checkOut',
      render: (t: string) => (
        <span style={{ color: t !== 'Chưa quẹt' ? '#1565C0' : '#757575', fontWeight: 400 }}>
          {t}
        </span>
      ),
    },
    {
      title: 'Thời lượng làm việc',
      dataIndex: 'duration',
      key: 'duration',
      render: (d: string) => <span style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{d}</span>,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => {
        const isGood = status.includes('Đúng giờ');
        return (
          <Tag color={isGood ? 'success' : 'warning'}>
            {status}
          </Tag>
        );
      },
    },
    {
      title: 'Ghi chú / Ca làm',
      dataIndex: 'note',
      key: 'note',
      render: (n: string) => <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 12.5 }}>{n}</span>,
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 100,
      render: (_: any, record: any) => (
        <Button
          icon={<EyeOutlined />}
          onClick={() => {
            setSelectedRecord(record);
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
      {/* Real-time Check-in Clock Action Bar */}
      <div
        style={{
          background: 'var(--bg-surface, #FFFFFF)',
          border: '1px solid var(--border-color, #E2E8F0)',
          borderRadius: 8,
          padding: '16px 10px',
          marginBottom: 16,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: '50%',
              background: '#E0F2F1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#009688',
              fontSize: 20,
            }}
          >
            <ClockCircleOutlined />
          </div>
          <div>
            <div style={{ fontSize: 18, fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{currentTime}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <EnvironmentOutlined style={{ color: '#009688' }} /> Chấm công trực tuyến · Chưa xác minh vị trí
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            type="primary"
            icon={<CheckCircleOutlined />}
            onClick={() => handleClock('in')}
            disabled={saving}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Check-in Vào ca
          </Button>
          <Button
            icon={<LogoutOutlined />}
            onClick={() => handleClock('out')}
            disabled={saving}
            style={{ borderColor: '#1565C0', color: '#1565C0' }}
          >
            Check-out Ra ca
          </Button>
          <Button
            icon={<FormOutlined />}
            onClick={() => {
              form.setFieldsValue({ date: new Date().toISOString().substring(0, 10), reason: 'Quên quẹt thẻ vào ca' });
              setModalOpen(true);
            }}
          >
            Giải trình công
          </Button>
          <Button icon={<PrinterOutlined />} onClick={() => window.print()}>
            In Phiếu (A4)
          </Button>
          <Button icon={<DownloadOutlined />} onClick={() => downloadFile('Cham_cong_ca_nhan.xlsx', generateValidXlsxBlob([['Ngày', 'Giờ vào', 'Giờ ra', 'Thời lượng', 'Trạng thái', 'Ghi chú'], ...filteredData.map(item => [item.date, item.checkIn, item.checkOut, item.duration, item.status, item.note])]))}>
            Xuất Excel
          </Button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Số ngày làm việc thực tế</div>
          <div style={{ fontSize: 22, fontWeight: 400, color: '#009688', marginTop: 4 }}>
            {data.filter(item => item.checkIn).length} ngày đã ghi nhận
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', marginTop: 2 }}>Theo dữ liệu chấm công đã lưu</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Tỷ lệ đi làm đúng giờ</div>
          <div style={{ fontSize: 22, fontWeight: 400, color: '#2E7D32', marginTop: 4 }}>
            {data.filter(item => item.status === 'Đúng giờ' || item.status === 'Đi muộn').length ? `${Math.round(data.filter(item => item.status === 'Đúng giờ').length / data.filter(item => item.status === 'Đúng giờ' || item.status === 'Đi muộn').length * 100)}%` : 'Chờ đối soát'}
          </div>
          <div style={{ fontSize: 11.5, color: '#2E7D32', marginTop: 2 }}>Theo kết quả đối soát giờ làm</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Giờ làm thêm OT lũy kế</div>
          <div style={{ fontSize: 22, fontWeight: 400, color: '#1565C0', marginTop: 4 }}>
            {dataService.getEmployeeOvertime().filter(item => item.status === 'Đã duyệt OT').reduce((sum, item) => sum + Number(item.totalHours || 0), 0)} Giờ
          </div>
          <div style={{ fontSize: 11.5, color: '#1565C0', marginTop: 2 }}>Theo đơn làm thêm đã phê duyệt</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Định mức công tiêu chuẩn</div>
          <div style={{ fontSize: 22, fontWeight: 400, color: '#7C3AED', marginTop: 4 }}>
            Chưa cấu hình
          </div>
          <div style={{ fontSize: 11.5, color: '#7C3AED', marginTop: 2 }}>Cần định mức theo lịch làm việc</div>
        </div>
      </div>

      {/* Sub-tabs and Search Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả các ca' },
            { key: 'ontime', label: 'Đúng giờ', icon: <CheckCircleOutlined style={{ color: '#10B981' }} /> },
            { key: 'late', label: 'Muộn / Chưa quẹt', icon: <WarningOutlined style={{ color: '#F59E0B' }} /> },
            { key: 'ot', label: 'Có giờ OT', icon: <ThunderboltOutlined style={{ color: '#F59E0B' }} /> },
          ].map((tab) => (
            <Button icon={tab.icon}
              key={tab.key}
              onClick={() => setFilterTab(tab.key as any)}
              style={{
                backgroundColor: filterTab === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: filterTab === tab.key ? '#009688' : '#CBD5E1',
                color: filterTab === tab.key ? '#00796B' : '#475569',
                fontWeight: 400,
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo ngày, trạng thái..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 220 }}
            allowClear
          />
        </div>
      </div>

      {/* History Table */}
      <div className="transparent-table-card" style={{ width: '100%' }}>
        <KTable
          dataSource={filteredData}
          columns={columns}
          rowKey="key"
          loading={loading}
          pagination={{ pageSize: 10 }}
        />
      </div>

      <section style={{ marginTop: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: 0, color: 'var(--text-primary, #0F172A)', fontSize: 16 }}>Đơn giải trình của tôi</h3>
            <div style={{ marginTop: 4, color: 'var(--text-muted, #64748B)', fontSize: 12 }}>Theo dõi trạng thái và người xử lý đơn chấm công đã gửi.</div>
          </div>
          <Button icon={<DownloadOutlined />} onClick={() => downloadFile('Giai_trinh_cham_cong.xlsx', generateValidXlsxBlob([
            ['Ngày', 'Lý do', 'Ghi chú', 'Trạng thái', 'Người duyệt', 'Thời điểm duyệt'],
            ...explanations.map(item => [item.date, item.reason, item.note || '', item.status, item.reviewedBy || '', item.reviewedAt || '']),
          ]))}>Xuất giải trình</Button>
        </div>
        <div className="transparent-table-card">
          <KTable
            dataSource={[...explanations].sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')))}
            columns={explanationColumns}
            rowKey="key"
            loading={loading}
            pagination={{ pageSize: 8 }}
            locale={{ emptyText: 'Bạn chưa gửi đơn giải trình nào.' }}
            scroll={{ x: 'max-content' }}
          />
        </div>
      </section>

      {/* DRAWER: Chi tiết chấm công ngày */}
      <Drawer
        title="Nhật Ký Chấm Công &amp; Dữ Liệu Quẹt Thẻ"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={460}
      >
        {selectedRecord && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 14, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ fontSize: 16, fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>Ngày: {selectedRecord.date}</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                Trạng thái: <Tag color={selectedRecord.status.includes('Đúng giờ') ? 'success' : 'warning'}>{selectedRecord.status}</Tag>
              </div>
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                <SafetyCertificateOutlined style={{ color: '#009688' }} /> Dữ liệu quẹt thẻ thực tế
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 10, borderRadius: 6 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>Giờ vào</div>
                  <div style={{ fontSize: 16, fontWeight: 400, color: '#16A34A', marginTop: 2 }}>{selectedRecord.checkIn}</div>
                </div>
                <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 10, borderRadius: 6 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>Giờ ra</div>
                  <div style={{ fontSize: 16, fontWeight: 400, color: '#009688', marginTop: 2 }}>{selectedRecord.checkOut}</div>
                </div>
              </div>
              <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-secondary, #475569)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div><ClockCircleOutlined style={{ color: '#0284C7', marginRight: 6 }} />Tổng thời lượng: <span>{selectedRecord.duration}</span></div>
                <div><EnvironmentOutlined style={{ color: '#EF4444', marginRight: 6 }} />Nguồn: <span>{selectedRecord.source || 'Chưa xác định'}</span></div>
                <div><GlobalOutlined style={{ color: '#16A34A', marginRight: 6 }} />Vị trí: <span>{selectedRecord.locationVerified ? 'Đã xác minh' : 'Chưa xác minh'}</span></div>
                <div><EditOutlined style={{ color: '#6366F1', marginRight: 6 }} />Ghi chú ca: <span>{selectedRecord.note}</span></div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <Button
                type="primary"
                style={{ flex: 1, backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => {
                  setDrawerOpen(false);
                  form.setFieldsValue({ date: selectedRecord.date, reason: 'Quên quẹt thẻ' });
                  setModalOpen(true);
                }}
              >
                Gửi giải trình ngày này
              </Button>
              <Button style={{ flex: 1 }} onClick={async () => { try { await navigator.clipboard.writeText(JSON.stringify(selectedRecord, null, 2)); message.success('Đã sao chép log.'); } catch { message.error('Không thể sao chép log.'); } }}>
                Sao chép Log
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* Modal Giải trình chấm công */}
      <Modal
        title="Gửi Đơn Giải Trình Chấm Công / Bổ Sung Giờ Quẹt Thẻ"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={saving}
        okText="Gửi đơn giải trình"
        cancelText="Hủy"
      >
        <Form form={form} layout="vertical" onFinish={handleExplain}>
          <Form.Item name="date" label="Ngày làm việc cần giải trình" rules={[{ required: true }]}>
            <Input type="date" />
          </Form.Item>
          <Form.Item name="reason" label="Lý do giải trình" rules={[{ required: true }]}>
            <Select
              options={[
                { label: 'Quên quẹt thẻ vào ca', value: 'Quên quẹt thẻ vào ca' },
                { label: 'Quên quẹt thẻ ra ca', value: 'Quên quẹt thẻ ra ca' },
                { label: 'Máy chấm công bảo trì / lỗi kết nối', value: 'Máy chấm công lỗi' },
                { label: 'Đi công tác ngoài hiện trường', value: 'Công tác ngoài hiện trường' },
                { label: 'Lý do khác', value: 'Lý do khác' },
              ]}
            />
          </Form.Item>
          <Form.Item name="note" label="Ghi chú chi tiết">
            <Input.TextArea rows={3} maxLength={4000} showCount placeholder="Mô tả thời gian vào/ra thực tế hoặc thông tin cần đối chiếu..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

