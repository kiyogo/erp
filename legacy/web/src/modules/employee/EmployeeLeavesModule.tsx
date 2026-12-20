import React, { useState, useEffect } from 'react';
import {
  PlusOutlined,
  DownloadOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  SearchOutlined,
  PrinterOutlined,
  EyeOutlined,
  FileDoneOutlined,
  UserOutlined,
  ReloadOutlined,
  SmileOutlined,
  MedicineBoxOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Card, Tooltip } from '../../custom-ui';
import { dataService } from '../../services/dataService';
import { leaveBalanceApi, type LeaveBalance } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { downloadFile, generateValidPdfBlob } from '../../utils/fileExporter';
import { leaveDays } from '../attendance/attendanceRules';
import { PaternityLeaveFields, PaternityLeaveDetails } from '../attendance/PaternityLeaveFields';
import { LEAVE_TYPE_OPTIONS } from '../attendance/leaveTypes';

export const EmployeeLeavesModule: React.FC = () => {
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<any[]>([]);
  // Quỹ phép năm do máy chủ tính: sổ phép nếu nhân sự đã lập, chưa có thì hạn mức theo luật (Điều 113, 114 Bộ luật Lao động 2019).
  const [balance, setBalance] = useState<LeaveBalance | null>(null);
  const [balanceError, setBalanceError] = useState(false);
  const year = new Date().getFullYear();
  const [searchText, setSearchText] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'annual' | 'sick' | 'pending'>('all');

  const [paternity, setPaternity] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedLeave, setSelectedLeave] = useState<any | null>(null);
  const [form] = Form.useForm();

  const loadData = () => {
    setData(dataService.getEmployeeLeaves()
      .filter((item) => item.employeeId ? item.employeeId === user?.id : !!user?.employeeCode && (item.empCode === user.employeeCode || item.employeeCode === user.employeeCode))
      .map((item) => ({
        ...item,
        type: item.leaveType || item.type,
        fromDate: item.startDate || item.fromDate,
        toDate: item.endDate || item.toDate,
        days: item.daysCount ?? item.days,
      })));
  };

  const loadBalance = () => leaveBalanceApi.mine(year)
    .then(({ data: result }) => { setBalance(result); setBalanceError(false); })
    .catch(() => { setBalance(null); setBalanceError(true); });

  useEffect(() => {
    void dataService.refreshGenericData('leave_requests').catch(() => message.error('Không thể tải dữ liệu nghỉ phép từ máy chủ.'));
    void loadBalance();
    loadData();
    const unsub = dataService.subscribe(() => {
      loadData();
    });
    return unsub;
  }, [user?.id, user?.employeeCode, year]);

  const handleCreate = async (values: any) => {
    if (saving) return;
    setSaving(true);
    try {
      await dataService.addEmployeeLeave({ ...values, employeeId: user?.id, days: leaveDays(values.days, values.fromDate, values.toDate, values.type) });
      message.success('Đã gửi đơn xin nghỉ phép thành công! Vui lòng chờ phê duyệt.');
      setModalOpen(false); form.resetFields();
      void loadBalance();
    } catch (error: any) { message.error(error?.response?.data?.message || error.message || 'Không thể gửi đơn xin nghỉ phép.'); }
    finally { setSaving(false); }
  };

  const balanceText = (value: number | undefined) => (balance ? `${value} Ngày` : balanceError ? 'Chưa tải được' : 'Đang tải');
  const quotaNote = !balance ? 'Phép năm hưởng nguyên lương' : [
    balance.source === 'ledger' ? 'Theo sổ phép' : 'Tạm tính khi chưa có sổ phép',
    `tiêu chuẩn ${balance.standardQuota}`,
    balance.seniorityQuota ? `thâm niên ${balance.seniorityQuota}` : '',
    balance.carriedOver ? `chuyển sang ${balance.carriedOver}` : '',
  ].filter(Boolean).join(', ');
  const pendingCount = data.filter((d) => d.status === 'Đang xử lý' || d.status === 'Chờ duyệt' || d.status === 'Chờ phê duyệt').length;

  const filteredData = data.filter((d) => {
    const lType = (d.type || d.leaveType || '').toLowerCase();
    let matchTab = true;
    if (filterTab === 'annual') {
      matchTab = lType.includes('phép năm');
    } else if (filterTab === 'sick') {
      matchTab = lType.includes('ốm');
    } else if (filterTab === 'pending') {
      matchTab = d.status === 'Đang xử lý' || d.status === 'Chờ duyệt' || d.status === 'Chờ phê duyệt';
    }

    const matchSearch =
      lType.includes(searchText.toLowerCase()) ||
      (d.reason || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (d.code || '').toLowerCase().includes(searchText.toLowerCase());

    return matchTab && matchSearch;
  });

  const columns = [
    {
      title: 'Mã đơn nghỉ',
      dataIndex: 'code',
      key: 'code',
      width: 140,
      render: (c: string) => (
        <span style={{ fontWeight: 400, color: '#009688', fontFamily: 'monospace' }}>
          {c}
        </span>
      ),
    },
    {
      title: 'Loại nghỉ phép',
      key: 'type',
      render: (_: any, record: any) => (
        <span style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', fontSize: 13.5 }}>
          {record.type || record.leaveType || 'Nghỉ phép năm'}
        </span>
      ),
    },
    {
      title: 'Thời gian nghỉ',
      key: 'period',
      width: 210,
      render: (_: any, record: any) => (
        <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
          <CalendarOutlined style={{ color: '#009688' }} /> {record.fromDate || record.startDate} ➔ {record.toDate || record.endDate}
        </span>
      ),
    },
    {
      title: 'Số ngày',
      key: 'days',
      width: 110,
      render: (_: any, record: any) => (
        <span style={{ fontWeight: 400, color: '#009688', fontSize: 13.5 }}>
          {record.days ?? 'Chưa xác định'} ngày
        </span>
      ),
    },
    {
      title: 'Lý do xin nghỉ',
      dataIndex: 'reason',
      key: 'reason',
      render: (r: string) => <span style={{ color: 'var(--text-secondary, #475569)', fontSize: 12.5 }}>{r}</span>,
    },
    {
      title: 'Người duyệt',
      dataIndex: 'approver',
      key: 'approver',
      width: 170,
      render: (a: string) => <span style={{ color: '#009688', fontWeight: 400, fontSize: 12.5 }}>{a || 'Ban Lãnh Đạo'}</span>,
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 130,
      render: (_: any, record: any) => {
        const status = record.status || 'Chờ duyệt';
        let tagColor: any = 'warning';
        if (status === 'Đã duyệt' || status === 'Đã phê duyệt') tagColor = 'success';
        if (status === 'Từ chối') tagColor = 'error';
        return <Tag color={tagColor}>{status}</Tag>;
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 110,
      render: (_: any, record: any) => (
        <Button
          icon={<EyeOutlined />}
          onClick={() => {
            setSelectedLeave(record);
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
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Tổng quỹ phép năm {year}</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#009688', marginTop: 4 }}>
            {balanceText(balance?.entitled)}
          </div>
          {balance && <div style={{ fontSize: 13 }}>{quotaNote}</div>}
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Số ngày phép năm đã nghỉ</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#EA580C', marginTop: 4 }}>
            {balanceText(balance?.used)}
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Số ngày phép còn lại</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#16A34A', marginTop: 4 }}>
            {balanceText(balance?.remaining)}
          </div>
          {balance && <div style={{ fontSize: 13 }}>
            Đang chờ duyệt {balance.pendingDays} ngày, có thể đăng ký thêm {Math.max(0, balance.remaining - balance.pendingDays)} ngày
          </div>}
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Hồ sơ chờ phê duyệt</div>
          <div style={{ fontSize: 24, fontWeight: 400, color: '#7C3AED', marginTop: 4 }}>
            {pendingCount} Đơn
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả đơn xin nghỉ' },
            { key: 'annual', label: 'Nghỉ phép năm', icon: <SmileOutlined style={{ color: '#F59E0B' }} /> },
            { key: 'sick', label: 'Nghỉ ốm BHXH', icon: <MedicineBoxOutlined style={{ color: '#EF4444' }} /> },
            { key: 'pending', label: 'Đang chờ duyệt', icon: <ClockCircleOutlined style={{ color: '#F59E0B' }} /> },
          ].map((tab) => (
            <Button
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

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo loại phép, lý do..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 260 }}
            allowClear
          />

          <Button icon={<ReloadOutlined />} onClick={() => Promise.all([dataService.refreshGenericData('leave_requests'), loadBalance()]).catch(() => message.error('Không thể tải lại dữ liệu nghỉ phép.'))}>
            Làm mới
          </Button>

          <Button
            icon={<PrinterOutlined />}
            onClick={() => downloadFile('Lich_su_nghi_phep.pdf', generateValidPdfBlob('Lịch sử nghỉ phép', user?.name || '', filteredData.map((item) => `${item.code}: ${item.fromDate || item.startDate} - ${item.toDate || item.endDate}, ${item.days ?? item.daysCount} ngày, ${item.status}; ${item.reason}`)))}
          >
            In Lịch Sử (A4)
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              form.resetFields();
              setPaternity(false);
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Tạo đơn xin nghỉ
          </Button>
        </div>
      </div>

      {/* Leaves History Table */}
      <div className="transparent-table-card">
        <KTable
          dataSource={filteredData}
          columns={columns}
          rowKey="key"
          pagination={{ pageSize: 8 }}
        />
      </div>

      {/* Create Leave Modal */}
      <Modal
        title="Tạo đơn xin nghỉ phép"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={540}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <Form.Item name="type" label="Loại nghỉ phép" rules={[{ required: true, message: 'Vui lòng chọn loại nghỉ phép' }]}>
            <Select options={LEAVE_TYPE_OPTIONS} onChange={value => setPaternity(value === 'Nghỉ chăm vợ sinh con')} />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="fromDate" label="Từ ngày" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
            <Form.Item name="toDate" label="Đến ngày" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
          </div>
          <Form.Item name="days" label="Số ngày nghỉ" rules={[{ required: true }]}>
            <Input type="number" min="0.5" step="0.5" placeholder="Ví dụ: 1 hoặc 2" />
          </Form.Item>
          {paternity && <PaternityLeaveFields />}
          <Form.Item name="reason" label="Lý do xin nghỉ" rules={[{ required: true }]}>
            <Input.TextArea rows={3} placeholder="Mô tả ngắn gọn lý do xin nghỉ..." />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, marginTop: 14 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Gửi đơn phê duyệt
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Chi tiết đơn xin nghỉ */}
      <Drawer
        title="Chi Tiết Đơn Nghỉ Phép"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={520}
      >
        {selectedLeave && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ fontSize: 13, color: '#009688', fontWeight: 400 }}>MÃ ĐƠN: {selectedLeave.code}</div>
              <div style={{ fontSize: 17, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                {selectedLeave.type}
                {selectedLeave.type === 'Nghỉ chăm vợ sinh con' && <PaternityLeaveDetails leave={selectedLeave} />}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                Thời gian: <span>{selectedLeave.fromDate} ➔ {selectedLeave.toDate}</span> ({selectedLeave.days} ngày)
              </div>
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 10 }}>
                Thông Tin Phê Duyệt &amp; Quản Lý:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Người phê duyệt:</span>
                  <span style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{selectedLeave.approver}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Trạng thái:</span>
                  <Tag color={selectedLeave.status === 'Đã duyệt' ? 'success' : 'warning'}>
                    {selectedLeave.status || 'Chờ duyệt'}
                  </Tag>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Lý do cụ thể:</span>
                  <span style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{selectedLeave.reason}</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
              <Button
                type="primary"
                icon={<PrinterOutlined />}
                style={{ flex: 1, backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => downloadFile(`Don_nghi_${selectedLeave.code}.pdf`, generateValidPdfBlob('Đơn xin nghỉ phép', `${user?.name || ''} - ${selectedLeave.code}`, [`Loại nghỉ: ${selectedLeave.type || selectedLeave.leaveType}`, `Từ ngày: ${selectedLeave.fromDate || selectedLeave.startDate}`, `Đến ngày: ${selectedLeave.toDate || selectedLeave.endDate}`, `Số ngày: ${selectedLeave.days ?? selectedLeave.daysCount}`, `Lý do: ${selectedLeave.reason}`, `Trạng thái: ${selectedLeave.status}`]))}
              >
                In Đơn Nghỉ Phép (A4)
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
