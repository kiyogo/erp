import { dataService } from '../../services/dataService';
import React, { useEffect, useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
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
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { Modal, Form, Input, Select, Button, Checkbox, message, Tag, Drawer, Card, Tooltip, Progress } from '../../custom-ui';
import { exportRecordToPdf } from '../../utils/fileExporter';
import { generalLedgerApi, prepaidExpenseApi } from '../../api/endpoints';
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
  const [actionTarget, setActionTarget] = useState<{ item: EnterprisePrepaidExpense; mode: 'transfer' | 'dispose' | 'adjust' } | null>(null);
  const [adjustNewTotalAmount, setAdjustNewTotalAmount] = useState<number>(0);
  const [adjustNewMonths, setAdjustNewMonths] = useState<number>(12);
  const [actionDate, setActionDate] = useState(() =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
  );
  const [actionDepartment, setActionDepartment] = useState('');
  const [actionExpenseAccount, setActionExpenseAccount] = useState('6422');
  const [actionDisposeType, setActionDisposeType] = useState<'Hỏng' | 'Mất' | 'Thanh lý'>('Hỏng');
  const [actionAllocateNow, setActionAllocateNow] = useState(true);
  const [actionReason, setActionReason] = useState('');
  const [actionSubmitting, setActionSubmitting] = useState(false);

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
      title: 'Mã CPTT và Tài khoản',
      key: 'code',
      render: (_: any, record: EnterprisePrepaidExpense) => (
        <div>
          <div style={{ fontWeight: 400, color: '#009688', fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
            <CalendarOutlined /> {record.code}
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', fontWeight: 400, marginTop: 2 }}>
            {record.accountCode} · {record.category}
          </div>
        </div>
      ),
    },
    {
      title: 'Tên khoản chi phí và Bộ phận',
      key: 'name',
      render: (_: any, record: EnterprisePrepaidExpense) => (
        <div>
          <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', fontSize: 13 }}>{record.name}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
            Bộ phận: <span>{record.department}</span> · Từ: {record.startDate}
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
        <span style={{ fontWeight: 400, color: '#009688', fontSize: 13.5 }}>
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
          <span style={{ color: '#D97706', fontSize: 13 }}>{val.toLocaleString('vi-VN')} ₫/tháng</span>
          <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>({record.allocationMonths} kỳ)</div>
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
            <div style={{ fontWeight: 400, color: '#16A34A', fontSize: 12.5 }}>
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
      width: 370,
      render: (_: any, record: EnterprisePrepaidExpense) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
            <>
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
              <Button
                onClick={() => {
                  setActionTarget({ item: record, mode: 'adjust' });
                  setAdjustNewTotalAmount(Number(record.totalAmount || 0));
                  setAdjustNewMonths(Number(record.allocationMonths || 12));
                  setActionReason('');
                }}
              >
                Điều chỉnh
              </Button>
              <Button
                onClick={() => {
                  setActionTarget({ item: record, mode: 'transfer' });
                  setActionDepartment(record.department || '');
                  setActionExpenseAccount('6422');
                  setActionReason('');
                }}
              >
                Điều chuyển
              </Button>
              <Button
                danger
                onClick={() => {
                  setActionTarget({ item: record, mode: 'dispose' });
                  setActionDisposeType('Hỏng');
                  setActionExpenseAccount('6422');
                  setActionAllocateNow(true);
                  setActionReason('');
                }}
              >
                Ghi giảm
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng chi phí trả trước ban đầu</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {totalPrepaid.toLocaleString('vi-VN')} ₫
          </div>
          <div style={{ fontSize: 11.5, color: '#009688', marginTop: 2 }}>{data.length} Hợp đồng thuê mặt bằng và Bản quyền</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đã kết chuyển phân bổ lũy kế</div>
          <div style={{ fontSize: 24, color: '#DC2626', marginTop: 4 }}>
            {totalAllocated.toLocaleString('vi-VN')} ₫
          </div>
          <div style={{ fontSize: 11.5, color: '#DC2626', marginTop: 2 }}>Đã tính {totalPrepaid ? Math.round((totalAllocated / totalPrepaid) * 100) : 0}% vào chi phí hoạt động</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Giá trị còn lại chờ phân bổ (TK 242)</div>
          <div style={{ fontSize: 24, color: '#16A34A', marginTop: 4 }}>
            {totalRemaining.toLocaleString('vi-VN')} ₫
          </div>
          <div style={{ fontSize: 11.5, color: '#16A34A', marginTop: 2 }}>Số dư tài sản ngắn hạn và dài hạn trên BCTC</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Chi phí kết chuyển hàng tháng</div>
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
              onClick={() => setCategoryFilter(tab.key)}
              style={{
                backgroundColor: categoryFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: categoryFilter === tab.key ? '#009688' : '#CBD5E1',
                color: categoryFilter === tab.key ? '#00796B' : '#475569',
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
            placeholder="Tìm theo mã CPTT, tên khoản chi, bộ phận..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />

          <ExportMenuButton
            label="Xuất Sổ CPTT"
            fileName="So_chi_phi_tra_truoc_242"
            title="Sổ theo dõi CCDC và Chi phí trả trước (TK 242)"
            disabled={filteredData.length === 0}
            getMatrix={() => ({
              headers: ['Mã', 'Tên khoản', 'Nhóm', 'Tổng chi phí', 'Số kỳ phân bổ', 'Phân bổ mỗi tháng', 'Đã phân bổ', 'Còn lại', 'Bộ phận', 'Bắt đầu phân bổ', 'Tài khoản', 'Trạng thái'],
              rows: filteredData.map((r) => [
                r.code, r.name, r.category, r.totalAmount, r.allocationMonths, r.monthlyAmount,
                r.allocatedAmount, r.remainingAmount, r.department, r.startDate, r.accountCode, r.status,
              ]),
            })}
          />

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

      <Modal
        title={
          actionTarget?.mode === 'transfer'
            ? `Điều chuyển bộ phận sử dụng CCDC và CPTT · ${actionTarget.item.code}`
            : actionTarget?.mode === 'adjust'
              ? `Điều chỉnh giá trị và số kỳ phân bổ TK 242 · ${actionTarget.item.code}`
              : `Ghi giảm CCDC và Chi phí trả trước · ${actionTarget?.item.code || ''}`
        }
        open={Boolean(actionTarget)}
        onCancel={() => !actionSubmitting && setActionTarget(null)}
        footer={null}
        width={620}
      >
        {actionTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
              Khoản mục: {actionTarget.item.name} · Bộ phận hiện tại: {actionTarget.item.department} · Giá trị còn lại: {actionTarget.item.remainingAmount.toLocaleString('vi-VN')} ₫
            </div>
            {actionTarget.mode === 'adjust' ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày điều chỉnh</div>
                  <Input type="date" value={actionDate} onChange={(e: any) => setActionDate(e.target.value)} />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Tổng chi phí mới (VND)</div>
                  <Input type="number" min={0} value={adjustNewTotalAmount} onChange={(e: any) => setAdjustNewTotalAmount(Number(e.target.value) || 0)} />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Số kỳ phân bổ mới (tháng)</div>
                  <Input type="number" min={1} max={120} value={adjustNewMonths} onChange={(e: any) => setAdjustNewMonths(Math.max(1, Number(e.target.value) || 1))} />
                </div>
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày hiệu lực</div>
                    <Input type="date" value={actionDate} onChange={(e: any) => setActionDate(e.target.value)} />
                  </div>
                  {actionTarget.mode === 'transfer' ? (
                    <div>
                      <div style={{ fontSize: 13, marginBottom: 4 }}>Bộ phận tiếp nhận mới</div>
                      <DepartmentSelect value={actionDepartment} onChange={(val: string) => setActionDepartment(val)} />
                    </div>
                  ) : (
                    <div>
                      <div style={{ fontSize: 13, marginBottom: 4 }}>Nguyên nhân ghi giảm</div>
                      <Select
                        value={actionDisposeType}
                        style={{ width: '100%' }}
                        onChange={(val: any) => setActionDisposeType(val)}
                        options={[
                          { value: 'Hỏng', label: 'Hỏng không tiếp tục sử dụng' },
                          { value: 'Mất', label: 'Mất mát, thiếu hụt' },
                          { value: 'Thanh lý', label: 'Thanh lý, nhượng bán' },
                        ]}
                      />
                    </div>
                  )}
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Tài khoản chi phí hạch toán</div>
                  <CoaAccountSelect value={actionExpenseAccount} onChange={(val: string) => setActionExpenseAccount(val)} />
                </div>
                {actionTarget.mode === 'dispose' && (
                  <Checkbox checked={actionAllocateNow} onChange={(e: any) => setActionAllocateNow(Boolean(e.target.checked))}>
                    Phân bổ nốt toàn bộ giá trị còn lại ({actionTarget.item.remainingAmount.toLocaleString('vi-VN')} ₫) vào chi phí ngay (Nợ {actionExpenseAccount || '6422'} / Có {actionTarget.item.accountCode || '242'})
                  </Checkbox>
                )}
              </>
            )}
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Lý do và diễn giải chứng từ</div>
              <Input
                value={actionReason}
                placeholder={
                  actionTarget.mode === 'transfer'
                    ? 'Điều chuyển công cụ sang phòng ban khác'
                    : actionTarget.mode === 'adjust'
                      ? 'Điều chỉnh giá trị hoặc gia hạn thời gian phân bổ CCDC, CPTT'
                      : 'Biên bản báo hỏng hoặc thanh lý CCDC'
                }
                onChange={(e: any) => setActionReason(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button disabled={actionSubmitting} onClick={() => setActionTarget(null)}>Hủy</Button>
              <Button
                type="primary"
                danger={actionTarget.mode === 'dispose'}
                loading={actionSubmitting}
                style={actionTarget.mode !== 'dispose' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
                onClick={async () => {
                  if (!actionReason.trim()) {
                    message.error('Vui lòng nhập lý do thực hiện.');
                    return;
                  }
                  if (actionTarget.mode === 'transfer' && !actionDepartment.trim()) {
                    message.error('Vui lòng chọn bộ phận tiếp nhận mới.');
                    return;
                  }
                  setActionSubmitting(true);
                  try {
                    if (actionTarget.mode === 'adjust') {
                      await generalLedgerApi.adjustPrepaid242(actionTarget.item.key, {
                        newTotalAmount: adjustNewTotalAmount,
                        newAllocationMonths: adjustNewMonths,
                        reason: actionReason.trim(),
                      });
                      await dataService.refreshGenericData('finance_prepaid');
                      message.success(`Đã điều chỉnh khoản chi phí trả trước ${actionTarget.item.code}.`);
                      setActionTarget(null);
                      return;
                    }
                    const { data: res } = await generalLedgerApi.transferOrDisposePrepaid(actionTarget.item.key, {
                      actionType: actionTarget.mode,
                      effectiveDate: actionDate,
                      reason: actionReason.trim(),
                      ...(actionTarget.mode === 'transfer'
                        ? { newDepartment: actionDepartment.trim(), newExpenseAccount: actionExpenseAccount || '6422' }
                        : { disposeType: actionDisposeType, expenseAccount: actionExpenseAccount || '6422', allocateRemainingNow: actionAllocateNow }),
                    });
                    await dataService.refreshGenericData('finance_prepaid');
                    message.success(
                      actionTarget.mode === 'transfer'
                        ? `Đã điều chuyển ${actionTarget.item.code} sang bộ phận ${actionDepartment}.`
                        : `Đã ghi giảm ${actionTarget.item.code}${res.glRecord ? ` và ghi Sổ Cái ${res.glRecord.voucherCode}` : ''}.`,
                    );
                    setActionTarget(null);
                  } catch (err: any) {
                    message.error(err?.response?.data?.message || 'Không thực hiện được nghiệp vụ TK 242.');
                  } finally {
                    setActionSubmitting(false);
                  }
                }}
              >
                {actionTarget.mode === 'transfer' ? 'Xác nhận điều chuyển' : actionTarget.mode === 'adjust' ? 'Lưu điều chỉnh TK 242' : 'Xác nhận ghi giảm 242'}
              </Button>
            </div>
          </div>
        )}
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
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 13, color: '#009688', fontWeight: 400 }}>MÃ CPTT: {selectedExpense.code}</div>
                  <div style={{ fontSize: 17, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                    {selectedExpense.name}
                  </div>
                </div>
                <Tag color={selectedExpense.status === 'Đang phân bổ' ? 'processing' : 'default'}>
                  {selectedExpense.status}
                </Tag>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                {selectedExpense.accountCode} · Bộ phận: <span>{selectedExpense.department}</span>
              </div>
            </div>

            {/* Allocation details */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 10 }}>
                Thông Số Hạch Toán Phân Bổ:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Tổng chi phí ban đầu:</span>
                  <span style={{ color: '#009688', fontSize: 15 }}>{selectedExpense.totalAmount.toLocaleString('vi-VN')} ₫</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Đã kết chuyển phân bổ:</span>
                  <span style={{ color: '#DC2626' }}>{selectedExpense.allocatedAmount.toLocaleString('vi-VN')} ₫</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Giá trị còn lại chưa trích:</span>
                  <span style={{ color: '#16A34A', fontSize: 15 }}>{selectedExpense.remainingAmount.toLocaleString('vi-VN')} ₫</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Mức phân bổ mỗi tháng:</span>
                  <span style={{ color: '#D97706' }}>{selectedExpense.monthlyAmount.toLocaleString('vi-VN')} ₫ / tháng</span>
                </div>
              </div>

              {/* Progress bar */}
              <div style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>
                  <span>Tiến độ phân bổ</span>
                  <span>{Math.round((selectedExpense.allocatedAmount / selectedExpense.totalAmount) * 100)}%</span>
                </div>
                <Progress percent={Math.round((selectedExpense.allocatedAmount / selectedExpense.totalAmount) * 100)} strokeColor="#009688" />
              </div>
            </div>

            {/* Accounting debit/credit notes */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, background: 'var(--color-accent-soft, #E0F2F1)' }}>
              <div style={{ fontSize: 13, fontWeight: 400, color: '#009688', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <AuditOutlined /> Định Khoản Kế Toán Hàng Tháng:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                <div><span>Nợ TK 642</span> : <span>{selectedExpense.monthlyAmount.toLocaleString('vi-VN')} ₫</span></div>
                <div><span>Có TK 242</span> : <span>{selectedExpense.monthlyAmount.toLocaleString('vi-VN')} ₫</span></div>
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

