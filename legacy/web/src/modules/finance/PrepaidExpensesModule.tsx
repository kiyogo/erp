import { dataService } from '../../services/dataService';
import React, { useEffect, useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  EyeOutlined,
  AuditOutlined,
  SlidersOutlined,
  PrinterOutlined,
  BankOutlined,
  SafetyCertificateOutlined,
  DatabaseOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Card, Tooltip, Progress } from '../../custom-ui';
import { exportRecordToPdf, exportRowsToXlsx } from '../../utils/fileExporter';
import { prepaidExpenseApi } from '../../api/endpoints';
import { CoaAccountSelect, DepartmentSelect } from './FinanceMasterSelects';

export interface EnterprisePrepaidExpense {
  key: string;
  code: string;
  name: string;
  category: 'Chi phí thuê địa điểm' | 'Bản quyền phần mềm' | 'Bảo hiểm tài sản' | 'Chi phí sửa chữa lớn';
  totalAmount: number; // Tổng chi phí trả trước
  allocationMonths: number; // Số kỳ phân bổ (tháng)
  monthlyAmount: number; // Số phân bổ hàng tháng
  allocatedAmount: number; // Đã phân bổ lũy kế
  remainingAmount: number; // Giá trị còn lại chưa phân bổ
  department: string;
  startDate: string; // Ngày bắt đầu phân bổ
  accountCode: string; // Tài khoản 242 Chi phí trả trước (Thông tư 200/2014/TT-BTC)
  status: 'Đang phân bổ' | 'Đã phân bổ hết';
}

const INITIAL_PREPAID: EnterprisePrepaidExpense[] = [];

export const PrepaidExpensesModule: React.FC = () => {
  const [data, setData] = useState<EnterprisePrepaidExpense[]>(INITIAL_PREPAID);

  useEffect(() => {
    const list = dataService.getGenericData('finance_prepaid');
    setData(Array.isArray(list) ? list : []);
    const unsub = dataService.subscribe(() => {
      const updated = dataService.getGenericData('finance_prepaid');
      setData(Array.isArray(updated) ? updated : []);
    });
    return unsub;
  }, []);

  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedExpense, setSelectedExpense] = useState<EnterprisePrepaidExpense | null>(null);
  const [amortizeTarget, setAmortizeTarget] = useState<EnterprisePrepaidExpense | null>(null);
  const [amortizing, setAmortizing] = useState(false);
  const [amortizeForm] = Form.useForm();

  const totalPrepaid = data.reduce((sum, item) => sum + item.totalAmount, 0);
  const totalAllocated = data.reduce((sum, item) => sum + item.allocatedAmount, 0);
  const totalRemaining = totalPrepaid - totalAllocated;
  const totalMonthlyAllocation = data
    .filter((d) => d.status === 'Đang phân bổ')
    .reduce((sum, item) => sum + item.monthlyAmount, 0);

  const [saving, setSaving] = useState(false);

  const handleCreate = async (values: any) => {
    if (saving) return;
    setSaving(true);
    try {
      // Mức phân bổ hàng tháng, giá trị còn lại, trạng thái và tài khoản 242 do máy chủ xác định.
      const created = await dataService.createGenericRecord('finance_prepaid', {
        code: String(values.code || '').trim(),
        name: String(values.name || '').trim(),
        category: values.category,
        department: values.department,
        totalAmount: Number(values.totalAmount),
        allocationMonths: Number(values.allocationMonths),
        allocatedAmount: Number(values.allocatedAmount || 0),
        startDate: values.startDate,
      });
      message.success(`Đã ghi nhận chi phí trả trước ${created.name}.`);
      setModalOpen(false);
      form.resetFields();
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không ghi nhận được chi phí trả trước.');
    } finally {
      setSaving(false);
    }
  };

  const filteredData = data.filter((item) => {
    const matchCategory = categoryFilter === 'all' || item.category === categoryFilter;
    const matchSearch =
      (item.code || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.name || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.department || '').toLowerCase().includes(searchText.toLowerCase());

    return matchCategory && matchSearch;
  });

  const columns = [
    {
      title: 'Mã CPTT & Tài khoản',
      key: 'code',
      render: (_: any, record: EnterprisePrepaidExpense) => (
        <div>
          <div style={{ fontWeight: 700, color: '#009688', fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
            <CalendarOutlined /> {record.code}
          </div>
          <div style={{ fontSize: 11.5, color: '#2563EB', fontWeight: 600, marginTop: 2 }}>
            {record.accountCode} · {record.category}
          </div>
        </div>
      ),
    },
    {
      title: 'Tên khoản chi phí & Bộ phận',
      key: 'name',
      render: (_: any, record: EnterprisePrepaidExpense) => (
        <div>
          <div style={{ fontWeight: 700, color: '#0F172A', fontSize: 13 }}>{record.name}</div>
          <div style={{ fontSize: 11.5, color: '#64748B' }}>
            Bộ phận: <strong>{record.department}</strong> · Từ: {record.startDate}
          </div>
        </div>
      ),
    },
    {
      title: 'Tổng chi phí ban đầu',
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      width: 170,
      render: (val: number) => (
        <span style={{ fontWeight: 800, color: '#1E40AF', fontSize: 13.5 }}>
          {val.toLocaleString('vi-VN')} ₫
        </span>
      ),
    },
    {
      title: 'Phân bổ hàng tháng',
      dataIndex: 'monthlyAmount',
      key: 'monthlyAmount',
      width: 170,
      render: (val: number, record: EnterprisePrepaidExpense) => (
        <div>
          <strong style={{ color: '#D97706', fontSize: 13 }}>{val.toLocaleString('vi-VN')} ₫/tháng</strong>
          <div style={{ fontSize: 11, color: '#64748B' }}>({record.allocationMonths} kỳ)</div>
        </div>
      ),
    },
    {
      title: 'Đã phân bổ / Giá trị còn lại',
      key: 'progress',
      width: 200,
      render: (_: any, record: EnterprisePrepaidExpense) => {
        const percent = Math.round((record.allocatedAmount / record.totalAmount) * 100);
        return (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span style={{ color: '#DC2626' }}>Đã trích: {record.allocatedAmount.toLocaleString('vi-VN')} ₫</span>
            </div>
            <div style={{ fontWeight: 700, color: '#16A34A', fontSize: 12.5 }}>
              Còn lại: {record.remainingAmount.toLocaleString('vi-VN')} ₫ ({100 - percent}%)
            </div>
          </div>
        );
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (status: string) => (
        <Tag color={status === 'Đang phân bổ' ? 'processing' : 'default'}>{status}</Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 210,
      render: (_: any, record: EnterprisePrepaidExpense) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button
            icon={<EyeOutlined />}
            onClick={() => {
              setSelectedExpense(record);
              setDrawerOpen(true);
            }}
          >
            Phân kỳ
          </Button>
          {record.status === 'Đang phân bổ' && record.remainingAmount > 0 && (
            <Button
              type="primary"
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => {
                setAmortizeTarget(record);
                const nowPeriod = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(new Date());
                amortizeForm.setFieldsValue({ period: nowPeriod, targetAccount: '' });
              }}
            >
              Phân bổ kỳ
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: '#64748B' }}>Tổng chi phí trả trước ban đầu</div>
          <div style={{ fontSize: 24, color: '#1E40AF', marginTop: 4 }}>
            {totalPrepaid.toLocaleString('vi-VN')} ₫
          </div>
          <div style={{ fontSize: 11.5, color: '#1E40AF', marginTop: 2 }}>{data.length} Hợp đồng thuê mặt bằng và Bản quyền</div>
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: '#64748B' }}>Đã kết chuyển phân bổ lũy kế</div>
          <div style={{ fontSize: 24, color: '#DC2626', marginTop: 4 }}>
            {totalAllocated.toLocaleString('vi-VN')} ₫
          </div>
          <div style={{ fontSize: 11.5, color: '#DC2626', marginTop: 2 }}>Đã tính {totalPrepaid ? Math.round((totalAllocated / totalPrepaid) * 100) : 0}% vào chi phí hoạt động</div>
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: '#64748B' }}>Giá trị còn lại chờ phân bổ (TK 242)</div>
          <div style={{ fontSize: 24, color: '#16A34A', marginTop: 4 }}>
            {totalRemaining.toLocaleString('vi-VN')} ₫
          </div>
          <div style={{ fontSize: 11.5, color: '#16A34A', marginTop: 2 }}>Số dư tài sản ngắn hạn và dài hạn trên BCTC</div>
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: '#64748B' }}>Chi phí kết chuyển hàng tháng</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {totalMonthlyAllocation.toLocaleString('vi-VN')} ₫
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', marginTop: 2 }}>Nợ TK 642 / Có TK 242 mỗi kỳ</div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả CPTT' },
            { key: 'Chi phí thuê địa điểm', label: 'Thuê địa điểm', icon: <BankOutlined style={{ color: '#6366F1' }} /> },
            { key: 'Bản quyền phần mềm', label: 'Bản quyền phần mềm', icon: <DatabaseOutlined style={{ color: '#6366F1' }} /> },
            { key: 'Bảo hiểm tài sản', label: 'Bảo hiểm tài sản', icon: <SafetyCertificateOutlined style={{ color: '#10B981' }} /> },
          ].map((tab) => (
            <Button
              key={tab.key}
              size="small"
              onClick={() => setCategoryFilter(tab.key)}
              style={{
                backgroundColor: categoryFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: categoryFilter === tab.key ? '#009688' : '#CBD5E1',
                color: categoryFilter === tab.key ? '#00796B' : '#475569',
                fontWeight: categoryFilter === tab.key ? 700 : 500,
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo mã CPTT, tên khoản chi, bộ phận..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />

          <Button icon={<DownloadOutlined />} onClick={() => { if (!filteredData.length) { message.warning('Không có khoản chi phí để xuất.'); return; } const count = exportRowsToXlsx('So_chi_phi_tra_truoc', [{ title: 'Mã', dataIndex: 'code' }, { title: 'Tên khoản', dataIndex: 'name' }, { title: 'Nhóm', dataIndex: 'category' }, { title: 'Tổng chi phí', dataIndex: 'totalAmount' }, { title: 'Số kỳ phân bổ', dataIndex: 'allocationMonths' }, { title: 'Phân bổ mỗi tháng', dataIndex: 'monthlyAmount' }, { title: 'Đã phân bổ', dataIndex: 'allocatedAmount' }, { title: 'Còn lại', dataIndex: 'remainingAmount' }, { title: 'Bộ phận', dataIndex: 'department' }, { title: 'Bắt đầu phân bổ', dataIndex: 'startDate' }, { title: 'Tài khoản', dataIndex: 'accountCode' }, { title: 'Trạng thái', dataIndex: 'status' }], filteredData); message.success(`Đã xuất ${count} khoản chi phí ra tệp Excel.`); }}>
            Xuất Sổ CPTT
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              form.resetFields();
              form.setFieldsValue({ allocatedAmount: 0 });
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Thêm mới CPTT
          </Button>
        </div>
      </div>

      {/* Main Table */}
      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} pagination={{ pageSize: 8 }} />
      </div>

      {/* MODAL: Thêm mới CPTT */}
      <Modal
        title="Thêm Mới Khoản Chi Phí Trả Trước"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={640}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="code" label="Mã CPTT" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="category" label="Danh mục chi phí" rules={[{ required: true }]}>
              <Select
                options={[
                  { label: 'Chi phí thuê địa điểm', value: 'Chi phí thuê địa điểm' },
                  { label: 'Bản quyền phần mềm', value: 'Bản quyền phần mềm' },
                  { label: 'Bảo hiểm tài sản', value: 'Bảo hiểm tài sản' },
                  { label: 'Chi phí sửa chữa lớn', value: 'Chi phí sửa chữa lớn' },
                ]}
              />
            </Form.Item>
          </div>

          <Form.Item name="name" label="Tên khoản chi phí trả trước chi tiết" rules={[{ required: true }]}>
            <Input placeholder="Ví dụ: Thuê đường truyền Leased Line 1 năm" />
          </Form.Item>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="totalAmount" label="Tổng số tiền trả trước (VNĐ)" rules={[{ required: true }]}>
              <Input type="number" min={0} step={5000000} />
            </Form.Item>
            <Form.Item name="allocationMonths" label="Số tháng phân bổ" rules={[{ required: true }]}>
              <Input type="number" min={1} max={60} />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="department" label="Bộ phận thụ hưởng chi phí" rules={[{ required: true }]}>
              <DepartmentSelect placeholder="Chọn hoặc thêm phòng ban thụ hưởng" />
            </Form.Item>
            <Form.Item name="startDate" label="Ngày bắt đầu phân bổ" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu chi phí trả trước
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title={`Phân bổ kỳ chi phí trả trước ${amortizeTarget?.code || ''}`}
        open={Boolean(amortizeTarget)}
        onCancel={() => !amortizing && setAmortizeTarget(null)}
        onOk={async () => {
          if (!amortizeTarget || amortizing) return;
          try {
            const vals = await amortizeForm.validateFields();
            setAmortizing(true);
            await prepaidExpenseApi.amortize(amortizeTarget.key, {
              period: String(vals.period).trim(),
              ...(vals.targetAccount ? { targetAccount: vals.targetAccount } : {}),
            });
            await dataService.refreshGenericData('finance_prepaid');
            message.success(`Đã phân bổ kỳ ${vals.period} và ghi Sổ Cái (Có TK ${amortizeTarget.accountCode || '242'}).`);
            setAmortizeTarget(null);
          } catch (err: any) {
            if (err?.errorFields) return;
            message.error(err?.response?.data?.message || 'Không thể phân bổ chi phí trả trước vào Sổ Cái.');
          } finally {
            setAmortizing(false);
          }
        }}
        okText="Phân bổ và ghi Sổ Cái"
        confirmLoading={amortizing}
      >
        <Form form={amortizeForm} layout="vertical">
          <Form.Item name="period" label="Kỳ phân bổ (YYYY-MM)" rules={[{ required: true, pattern: /^\d{4}-\d{2}$/, message: 'Nhập kỳ dạng YYYY-MM' }]}>
            <Input placeholder="2026-12" />
          </Form.Item>
          <Form.Item name="targetAccount" label="Tài khoản chi phí nhận phân bổ (để trống mặc định theo chế độ KT)">
            <CoaAccountSelect />
          </Form.Item>
        </Form>
      </Modal>

      {/* DRAWER: Bảng Phân Kỳ Phân Bổ CPTT */}
      <Drawer
        title="Bảng Phân Kỳ Phân Bổ Chi Phí Trả Trước (TK 242)"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={580}
      >
        {selectedExpense && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: '#F8FAFC', padding: 16, borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 13, color: '#009688', fontWeight: 800 }}>MÃ CPTT: {selectedExpense.code}</div>
                  <div style={{ fontSize: 17, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>
                    {selectedExpense.name}
                  </div>
                </div>
                <Tag color={selectedExpense.status === 'Đang phân bổ' ? 'processing' : 'default'}>
                  {selectedExpense.status}
                </Tag>
              </div>
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>
                {selectedExpense.accountCode} · Bộ phận: <strong>{selectedExpense.department}</strong>
              </div>
            </div>

            {/* Allocation details */}
            <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 10 }}>
                Thông Số Hạch Toán Phân Bổ:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#64748B' }}>Tổng chi phí ban đầu:</span>
                  <strong style={{ color: '#1E40AF', fontSize: 15 }}>{selectedExpense.totalAmount.toLocaleString('vi-VN')} ₫</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#64748B' }}>Đã kết chuyển phân bổ:</span>
                  <strong style={{ color: '#DC2626' }}>{selectedExpense.allocatedAmount.toLocaleString('vi-VN')} ₫</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#64748B' }}>Giá trị còn lại chưa trích:</span>
                  <strong style={{ color: '#16A34A', fontSize: 15 }}>{selectedExpense.remainingAmount.toLocaleString('vi-VN')} ₫</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#64748B' }}>Mức phân bổ mỗi tháng:</span>
                  <strong style={{ color: '#D97706' }}>{selectedExpense.monthlyAmount.toLocaleString('vi-VN')} ₫ / tháng</strong>
                </div>
              </div>

              {/* Progress bar */}
              <div style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#64748B', marginBottom: 4 }}>
                  <span>Tiến độ phân bổ</span>
                  <span>{Math.round((selectedExpense.allocatedAmount / selectedExpense.totalAmount) * 100)}%</span>
                </div>
                <Progress percent={Math.round((selectedExpense.allocatedAmount / selectedExpense.totalAmount) * 100)} strokeColor="#009688" />
              </div>
            </div>

            {/* Accounting debit/credit notes */}
            <div style={{ border: '1px solid #BFDBFE', borderRadius: 8, padding: 14, background: '#EFF6FF' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#1D4ED8', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <AuditOutlined /> Định Khoản Kế Toán Hàng Tháng:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                <div><strong>Nợ TK 642</strong> : <strong>{selectedExpense.monthlyAmount.toLocaleString('vi-VN')} ₫</strong></div>
                <div><strong>Có TK 242</strong> : <strong>{selectedExpense.monthlyAmount.toLocaleString('vi-VN')} ₫</strong></div>
              </div>
            </div>

            <Button
              type="primary"
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => exportRecordToPdf(`So_chi_tiet_phan_bo_${selectedExpense.code}`, `SO CHI TIET PHAN BO ${selectedExpense.code}`, [['Tên khoản', selectedExpense.name], ['Nhóm', selectedExpense.category], ['Tài khoản', selectedExpense.accountCode], ['Bộ phận', selectedExpense.department], ['Bắt đầu phân bổ', selectedExpense.startDate], ['Tổng chi phí', selectedExpense.totalAmount], ['Số kỳ phân bổ', selectedExpense.allocationMonths], ['Phân bổ mỗi tháng', selectedExpense.monthlyAmount], ['Đã phân bổ lũy kế', selectedExpense.allocatedAmount], ['Còn lại', selectedExpense.remainingAmount], ['Trạng thái', selectedExpense.status]])}
            >
              Xuất Sổ Chi Tiết TK 242
            </Button>
          </div>
        )}
      </Drawer>
    </div>
  );
};

