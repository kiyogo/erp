import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AppstoreOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  ShopOutlined,
} from '@ant-design/icons';
import { Alert, Button, Form, Input, Modal, Popconfirm, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { shopSourcesApi, type ShopSourceRecord, type ShopSourceReportRow } from '../../api/endpoints';
import { DepartmentSelect } from './FinanceMasterSelects';
import { useDomainEventInvalidation } from '../../services/domainEvents';

const DEFAULT_CONSUMER_BUYER = 'Bán cho người tiêu dùng';

const CHANNEL_LABELS: Record<string, string> = {
  web: 'Website / TMĐT',
  marketplace: 'Sàn TMĐT',
  pos: 'Điểm bán POS',
  b2b: 'Bán buôn B2B',
  other: 'Nguồn thu khác',
};

const TEMPLATE_TOKENS = [
  { token: '{{buyer_name}}', label: 'Tên khách hàng API' },
  { token: '{{buyer_tax_code}}', label: 'MST khách API' },
  { token: '{{buyer_address}}', label: 'Địa chỉ API' },
  { token: '{{buyer_email}}', label: 'Email API' },
  { token: '{{product_name}}', label: 'Tên sản phẩm API' },
  { token: '{{product_code}}', label: 'Mã sản phẩm API' },
  { token: '{{order_code}}', label: 'Mã đơn hàng API' },
];

const INTERMEDIARY_RE = /\b(vi\s*momo|momo|dich\s+vu\s+di\s+dong\s+truc\s+tuyen|shopeepay|shopee\s*pay|airpay|zalopay|zalo\s*pay|zion|vnpay|vnpt\s*pay|viettel\s*pay|viettel\s*money|payoo|baokim|nganluong|onepay|9pay|appotapay|alepay|pay2s|sepay|napas|thesieure|gachthe)\b/i;

function normalizeVi(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const formatVnd = (n: number | undefined | null) => `${Math.round(Number(n || 0)).toLocaleString('vi-VN')} đ`;

const buildPaymentCodeExample = (prefix: string, toLen: number, suffixType: string): string => {
  const clean = String(prefix || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return '';
  const len = Math.max(1, Math.min(20, Math.floor(Number(toLen) || 10)));
  if (suffixType === 'letters') return `${clean}${'A'.repeat(len)}`;
  if (suffixType === 'alphanumeric') return `${clean}${'1A'.repeat(Math.ceil(len / 2)).slice(0, len)}`;
  return `${clean}${'1'.repeat(len)}`;
};

const PAYMENT_SUFFIX_LENGTH_OPTIONS = [3, 4, 5, 6, 7, 8, 9, 10];

export const ShopSourcesPanel: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [shops, setShops] = useState<ShopSourceRecord[]>([]);
  const [report, setReport] = useState<ShopSourceReportRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ShopSourceRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedOrgUnitName, setSelectedOrgUnitName] = useState('');
  const [watchedBuyerName, setWatchedBuyerName] = useState(DEFAULT_CONSUMER_BUYER);
  const [payPrefix, setPayPrefix] = useState('');
  const [paySuffixFrom, setPaySuffixFrom] = useState(3);
  const [paySuffixTo, setPaySuffixTo] = useState(10);
  const [paySuffixType, setPaySuffixType] = useState<'digits' | 'alphanumeric' | 'letters'>('digits');
  const [form] = Form.useForm();

  const loadAll = async () => {
    setLoading(true);
    try {
      const [sRes, rRes] = await Promise.all([
        shopSourcesApi.list({ status: 'all' }),
        shopSourcesApi.report(),
      ]);
      setShops(Array.isArray(sRes.data?.shops) ? sRes.data.shops : []);
      setReport(Array.isArray(rRes.data?.report) ? rRes.data.report : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh mục nguồn thu.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  useDomainEventInvalidation(['shops', 'cash', 'einvoices', 'bank'], () => {
    void loadAll();
  });

  const openCreate = () => {
    setEditing(null);
    setSelectedOrgUnitName('');
    setWatchedBuyerName(DEFAULT_CONSUMER_BUYER);
    setPayPrefix('');
    setPaySuffixFrom(3);
    setPaySuffixTo(10);
    setPaySuffixType('digits');
    form.resetFields();
    form.setFieldsValue({
      channelType: 'web',
      defaultRevenueAccount: '511',
      defaultReceivableAccount: '131',
      paymentCodePrefix: '',
      paymentCodeSuffixFrom: 3,
      paymentCodeSuffixTo: 10,
      paymentCodeSuffixType: 'digits',
      defaultUnit: 'Lần',
      defaultVatRate: '10',
      defaultBuyerName: DEFAULT_CONSUMER_BUYER,
      defaultBuyerTaxCode: '',
      defaultBuyerAddress: '',
      defaultBuyerEmail: '',
      buyerNameTemplate: '{{buyer_name}}',
      itemNameTemplate: '{{product_name}}',
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEdit = (row: ShopSourceRecord) => {
    setEditing(row);
    setSelectedOrgUnitName(row.orgUnitName || '');
    const buyerName = row.defaultBuyerName || DEFAULT_CONSUMER_BUYER;
    setWatchedBuyerName(buyerName);
    const nextPrefix = String(row.paymentCodePrefix || '').trim().toUpperCase();
    const nextFrom = Number(row.paymentCodeSuffixFrom ?? 3) || 3;
    const nextTo = Number(row.paymentCodeSuffixTo ?? 10) || 10;
    const nextType = (row.paymentCodeSuffixType || 'digits') as 'digits' | 'alphanumeric' | 'letters';
    setPayPrefix(nextPrefix);
    setPaySuffixFrom(nextFrom);
    setPaySuffixTo(nextTo);
    setPaySuffixType(nextType);
    form.resetFields();
    form.setFieldsValue({
      code: row.code,
      name: row.name,
      orgUnitId: row.orgUnitId || undefined,
      channelType: row.channelType,
      platform: row.platform,
      defaultRevenueAccount: row.defaultRevenueAccount,
      defaultReceivableAccount: row.defaultReceivableAccount,
      paymentCodePrefix: nextPrefix,
      paymentCodeSuffixFrom: nextFrom,
      paymentCodeSuffixTo: nextTo,
      paymentCodeSuffixType: nextType,
      defaultItemName: row.defaultItemName || '',
      defaultItemCode: row.defaultItemCode || '',
      defaultUnit: row.defaultUnit || 'Lần',
      defaultVatRate: row.defaultVatRate !== undefined && row.defaultVatRate !== null ? String(row.defaultVatRate) : '10',
      defaultBuyerName: buyerName,
      defaultBuyerTaxCode: row.defaultBuyerTaxCode || '',
      defaultBuyerAddress: row.defaultBuyerAddress || '',
      defaultBuyerEmail: row.defaultBuyerEmail || '',
      buyerNameTemplate: row.buyerNameTemplate || '',
      itemNameTemplate: row.itemNameTemplate || '',
      status: row.status,
      notes: row.notes,
    });
    setModalOpen(true);
  };

  const buyerIsIntermediary = INTERMEDIARY_RE.test(normalizeVi(watchedBuyerName));
  const buyerIsCustom = Boolean(
    watchedBuyerName.trim()
    && !/\{\{.*\}\}/.test(watchedBuyerName)
    && normalizeVi(watchedBuyerName) !== normalizeVi(DEFAULT_CONSUMER_BUYER),
  );

  const handleSave = async (vals: any) => {
    const cleanBuyer = String(vals.defaultBuyerName || '').trim() || DEFAULT_CONSUMER_BUYER;
    if (INTERMEDIARY_RE.test(normalizeVi(cleanBuyer))) {
      message.error('Không được đặt tên người mua mặc định là ví điện tử hoặc đơn vị trung gian thanh toán. Hãy dùng "Bán cho người tiêu dùng".');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        code: String(vals.code || '').trim().toUpperCase(),
        name: String(vals.name || '').trim(),
        orgUnitId: String(vals.orgUnitId || '').trim(),
        orgUnitName: String(selectedOrgUnitName || '').trim(),
        channelType: vals.channelType || 'web',
        platform: String(vals.platform || '').trim(),
        defaultRevenueAccount: String(vals.defaultRevenueAccount || '511').trim(),
        defaultReceivableAccount: String(vals.defaultReceivableAccount || '131').trim(),
        paymentCodePrefix: String(vals.paymentCodePrefix || '').trim().toUpperCase(),
        paymentCodeSuffixFrom: Number(vals.paymentCodeSuffixFrom ?? 3) || 3,
        paymentCodeSuffixTo: Number(vals.paymentCodeSuffixTo ?? 10) || 10,
        paymentCodeSuffixType: (vals.paymentCodeSuffixType || 'digits') as 'digits' | 'alphanumeric' | 'letters',
        defaultItemName: String(vals.defaultItemName || '').trim(),
        defaultItemCode: String(vals.defaultItemCode || '').trim(),
        defaultUnit: String(vals.defaultUnit || 'Lần').trim() || 'Lần',
        defaultVatRate: vals.defaultVatRate !== undefined && vals.defaultVatRate !== '' ? Number(vals.defaultVatRate) : 10,
        defaultBuyerName: cleanBuyer,
        defaultBuyerTaxCode: String(vals.defaultBuyerTaxCode || '').trim(),
        defaultBuyerAddress: String(vals.defaultBuyerAddress || '').trim(),
        defaultBuyerEmail: String(vals.defaultBuyerEmail || '').trim(),
        buyerNameTemplate: String(vals.buyerNameTemplate || '').trim(),
        itemNameTemplate: String(vals.itemNameTemplate || '').trim(),
        status: vals.status === 'inactive' ? 'inactive' : 'active',
        notes: String(vals.notes || '').trim(),
      } as Partial<ShopSourceRecord>;
      if (editing) {
        const res = await shopSourcesApi.update(editing.id, payload);
        const synced = Number((res.data as any)?.syncStats?.matchedBankCount || 0);
        message.success(`Đã cập nhật nguồn thu ${payload.code}${synced > 0 ? ` và tự động khớp ${synced} giao dịch ngân hàng` : ''}.`);
      } else {
        const res = await shopSourcesApi.create(payload);
        const synced = Number((res.data as any)?.syncStats?.matchedBankCount || 0);
        message.success(`Đã tạo nguồn thu ${payload.code}${synced > 0 ? ` và tự động khớp ${synced} giao dịch ngân hàng` : ''}.`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu nguồn thu.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row: ShopSourceRecord) => {
    try {
      await shopSourcesApi.delete(row.id);
      message.success(`Đã xóa ${row.code}.`);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể xóa nguồn thu đang có chứng từ.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
          Quản lý Nguồn thu, danh sách Sản phẩm kèm ảnh và cấu hình tên người mua (mặc định Bán cho người tiêu dùng, hỗ trợ biến mẫu API ngoài &#123;&#123;...&#125;&#125;).
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadAll()}>
            Làm mới
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={openCreate}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Thêm nguồn thu
          </Button>
        </div>
      </div>

      <KTable
        rowKey="id"
        dataSource={shops}
        loading={loading}
        locale={{ emptyText: 'Chưa có nguồn thu nào. Bấm Thêm nguồn thu để tạo mới.' }}
        pagination={{ pageSize: 10 }}
        columns={[
          {
            title: 'Mã và tên nguồn thu',
            key: 'name',
            render: (_: any, r: ShopSourceRecord) => (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShopOutlined style={{ color: '#009688' }} />
                  <span>{r.code} - {r.name}</span>
                </div>
                {r.paymentCodePrefix && (
                  <div style={{ fontSize: 12, color: '#0F766E' }}>
                    {`Mã TT: ${r.paymentCodePrefix} (${r.paymentCodeSuffixFrom ?? 3}-${r.paymentCodeSuffixTo ?? 10} ${r.paymentCodeSuffixType === 'letters' ? 'Chữ cái' : r.paymentCodeSuffixType === 'alphanumeric' ? 'Chữ và số' : 'Số nguyên'})${r.paymentCodeExample ? ` - VD: ${r.paymentCodeExample}` : ''}`}
                  </div>
                )}
              </div>
            ),
          },
          {
            title: 'Thuộc đơn vị',
            dataIndex: 'orgUnitName',
            key: 'orgUnitName',
            width: 155,
            render: (v: string) => v || 'Chưa gắn đơn vị',
          },
          {
            title: 'Người mua mặc định và API',
            key: 'buyer',
            width: 220,
            render: (_: any, r: ShopSourceRecord) => (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span>{r.defaultBuyerName || DEFAULT_CONSUMER_BUYER}</span>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {r.buyerIsIntermediary && <Tag color="error">Sai người mua - Trung gian</Tag>}
                  {!r.buyerIsIntermediary && r.buyerIsCustom && <Tag color="warning">Khác mặc định</Tag>}
                  {r.buyerNameTemplate && <Tag color="processing">API: {r.buyerNameTemplate}</Tag>}
                </div>
              </div>
            ),
          },
          {
            title: 'Sản phẩm chính',
            dataIndex: 'defaultItemName',
            key: 'defaultItemName',
            width: 220,
            render: (v: string, r: ShopSourceRecord) => v ? (
              <div>
                <div>{v}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                  {r.defaultItemCode ? `${r.defaultItemCode} - ` : ''}{r.defaultUnit || 'Lần'} - VAT {r.defaultVatRate === -2 ? 'KCT' : r.defaultVatRate === -1 ? 'KKKNT' : `${r.defaultVatRate ?? 10}%`}
                </div>
              </div>
            ) : <Tag color="warning">Chưa khai báo mặt hàng</Tag>,
          },
          {
            title: 'Kênh bán',
            dataIndex: 'channelType',
            key: 'channelType',
            width: 140,
            render: (c: string) => CHANNEL_LABELS[c] || c,
          },
          {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 135,
            render: (s: string) => <Tag color={s === 'active' ? 'success' : 'default'}>{s === 'active' ? 'Đang hoạt động' : 'Ngưng hoạt động'}</Tag>,
          },
          {
            title: 'Thao tác',
            key: 'actions',
            width: 270,
            render: (_: any, row: ShopSourceRecord) => (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Button
                  icon={<AppstoreOutlined />}
                  onClick={() => navigate(`/admin/finance/cash/settings/products?shopId=${encodeURIComponent(row.id)}`)}
                >
                  Sản phẩm ({row.productCount || 0})
                </Button>
                <Button icon={<EditOutlined />} onClick={() => openEdit(row)}>Sửa</Button>
                <Popconfirm
                  title="Xóa nguồn thu này?"
                  description="Nếu đã có chứng từ phát sinh, hãy chuyển trạng thái sang Ngưng hoạt động."
                  okText="Xóa"
                  cancelText="Hủy"
                  onConfirm={() => void handleDelete(row)}
                >
                  <Button danger icon={<DeleteOutlined />} aria-label={`Xóa ${row.code}`} />
                </Popconfirm>
              </div>
            ),
          },
        ]}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
          Báo cáo doanh thu và thu chi theo Nguồn thu (bao gồm phiếu tách phân bổ)
        </div>
        <KTable
          rowKey="shopId"
          dataSource={report}
          loading={loading}
          pagination={false}
          locale={{ emptyText: 'Chưa có số liệu phát sinh theo nguồn thu.' }}
          columns={[
            { title: 'Nguồn thu', key: 'shop', render: (_: any, r: ShopSourceReportRow) => `${r.code} - ${r.name}` },
            { title: 'Thuộc đơn vị', dataIndex: 'orgUnitName', key: 'orgUnit', render: (v: string) => v || '-' },
            { title: 'Thực thu quỹ/NH', dataIndex: 'cashInVnd', key: 'cashIn', render: (v: number) => <span style={{ color: '#16A34A' }}>{formatVnd(v)}</span> },
            { title: 'Thực chi quỹ/NH', dataIndex: 'cashOutVnd', key: 'cashOut', render: (v: number) => <span style={{ color: '#DC2626' }}>{formatVnd(v)}</span> },
            { title: 'Thuần thu chi', dataIndex: 'netCashVnd', key: 'netCash', render: (v: number) => formatVnd(v) },
            { title: 'Doanh thu HĐĐT', dataIndex: 'einvoiceRevenueVnd', key: 'einvRev', render: (v: number, r: ShopSourceReportRow) => `${formatVnd(v)} (${r.einvoiceCount})` },
            { title: 'Tiền vào ngân hàng', dataIndex: 'bankInVnd', key: 'bankIn', render: (v: number) => formatVnd(v) },
          ]}
        />
      </div>

      <Modal
        open={modalOpen}
        title={editing ? `Cập nhật nguồn thu: ${editing.code}` : 'Thêm Nguồn thu'}
        width={760}
        onCancel={() => setModalOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div>
              {editing && (
                <Button
                  icon={<AppstoreOutlined />}
                  onClick={() => {
                    setModalOpen(false);
                    navigate(`/admin/finance/cash/settings/products?shopId=${encodeURIComponent(editing.id)}`);
                  }}
                >
                  Quản lý danh sách Sản phẩm ({editing.productCount || 0})
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setModalOpen(false)}>Hủy</Button>
              <Button
                type="primary"
                loading={saving}
                disabled={buyerIsIntermediary}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void form.submit()}
              >
                Lưu
              </Button>
            </div>
          </div>
        }
      >
        <Form form={form} layout="vertical" onFinish={handleSave}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="code" label="Mã nguồn thu" rules={[{ required: true, message: 'Nhập mã nguồn thu' }]}>
              <Input placeholder="Ví dụ: KISHOP" maxLength={40} />
            </Form.Item>
            <Form.Item name="name" label="Tên hiển thị" rules={[{ required: true, message: 'Nhập tên nguồn thu' }]}>
              <Input placeholder="Ví dụ: Nguồn thu Website chính" maxLength={160} />
            </Form.Item>
            <Form.Item name="orgUnitId" label="Thuộc đơn vị">
              <DepartmentSelect
                valueKey="id"
                placeholder="Chọn đơn vị trực thuộc"
                onSelectDepartment={(unit) => setSelectedOrgUnitName(unit?.name || '')}
                onCreated={(unit) => setSelectedOrgUnitName(unit?.name || '')}
              />
            </Form.Item>
            <Form.Item name="channelType" label="Kênh bán" rules={[{ required: true }]}>
              <Select
                options={Object.entries(CHANNEL_LABELS).map(([k, label]) => ({ value: k, label }))}
              />
            </Form.Item>
            <Form.Item name="platform" label="Nền tảng / Sàn">
              <Input placeholder="Web, Shopee, POS..." maxLength={80} />
            </Form.Item>
            <Form.Item name="status" label="Trạng thái">
              <Select
                options={[
                  { value: 'active', label: 'Đang hoạt động' },
                  { value: 'inactive', label: 'Ngưng hoạt động' },
                ]}
              />
            </Form.Item>

            <div style={{ gridColumn: '1 / -1', fontSize: 13.5, color: '#0F766E', paddingTop: 4 }}>
              Cấu trúc mã thanh toán (tự động đồng bộ sao kê ngân hàng, thu chi, đơn bán hàng và hóa đơn)
            </div>

            <Form.Item name="paymentCodePrefix" label="Tiền tố" extra="2-5 ký tự chữ cái (tối đa 10 ký tự)">
              <Input
                placeholder="DH"
                maxLength={10}
                onChange={(e) => {
                  const up = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
                  setPayPrefix(up);
                  form.setFieldsValue({ paymentCodePrefix: up });
                }}
              />
            </Form.Item>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, alignItems: 'start' }}>
              <Form.Item name="paymentCodeSuffixFrom" label="Hậu tố Từ">
                <Select
                  onChange={(v: number) => {
                    const n = Number(v) || 3;
                    setPaySuffixFrom(n);
                    if (paySuffixTo < n) {
                      setPaySuffixTo(n);
                      form.setFieldsValue({ paymentCodeSuffixTo: n });
                    }
                  }}
                  options={PAYMENT_SUFFIX_LENGTH_OPTIONS.map((n) => ({ value: n, label: `Từ ${n} ký tự` }))}
                />
              </Form.Item>
              <Form.Item name="paymentCodeSuffixTo" label="Đến">
                <Select
                  onChange={(v: number) => {
                    const n = Number(v) || 10;
                    setPaySuffixTo(n);
                    if (paySuffixFrom > n) {
                      setPaySuffixFrom(n);
                      form.setFieldsValue({ paymentCodeSuffixFrom: n });
                    }
                  }}
                  options={PAYMENT_SUFFIX_LENGTH_OPTIONS.map((n) => ({ value: n, label: `Đến ${n} ký tự` }))}
                />
              </Form.Item>
              <Form.Item name="paymentCodeSuffixType" label="Là">
                <Select
                  onChange={(v: any) => setPaySuffixType((v || 'digits') as 'digits' | 'alphanumeric' | 'letters')}
                  options={[
                    { value: 'digits', label: 'Số nguyên' },
                    { value: 'alphanumeric', label: 'Chữ và số' },
                    { value: 'letters', label: 'Chữ cái' },
                  ]}
                />
              </Form.Item>
            </div>

            <div style={{ gridColumn: '1 / -1', fontSize: 13, color: '#0F766E' }}>
              {`Ví dụ: ${buildPaymentCodeExample(payPrefix || 'DH', paySuffixTo, paySuffixType)}`}
              {payPrefix ? ` (đang áp dụng nhận diện tiền tố ${payPrefix})` : ' (nhập Tiền tố ở trên để bật tự đồng bộ sao kê cho Nguồn thu này)'}
            </div>

            <div style={{ gridColumn: '1 / -1', fontSize: 13.5, color: '#0F766E', paddingTop: 4 }}>
              Cấu hình Người mua và biến mẫu API web ngoài
            </div>

            {buyerIsIntermediary && (
              <div style={{ gridColumn: '1 / -1' }}>
                <Alert
                  type="error"
                  showIcon
                  message={`Không dùng tên ví thanh toán làm người mua (nên để "${DEFAULT_CONSUMER_BUYER}")`}
                />
              </div>
            )}

            {!buyerIsIntermediary && buyerIsCustom && (
              <div style={{ gridColumn: '1 / -1' }}>
                <Alert
                  type="warning"
                  showIcon
                  message={`Tên người mua khác mặc định "${DEFAULT_CONSUMER_BUYER}"`}
                />
              </div>
            )}

            <Form.Item name="defaultBuyerName" label="Tên người mua mặc định" rules={[{ required: true, message: 'Nhập tên người mua mặc định' }]}>
              <Input
                placeholder={DEFAULT_CONSUMER_BUYER}
                maxLength={200}
                onChange={(e) => setWatchedBuyerName(e.target.value)}
              />
            </Form.Item>
            <Form.Item name="buyerNameTemplate" label="Mẫu tên người mua từ API web ngoài">
              <Input placeholder="{{buyer_name}}" maxLength={200} />
            </Form.Item>
            <Form.Item name="defaultBuyerTaxCode" label="Mã số thuế người mua mặc định">
              <Input placeholder="Để trống hoặc {{buyer_tax_code}}" maxLength={40} />
            </Form.Item>
            <Form.Item name="defaultBuyerEmail" label="Email nhận hóa đơn mặc định">
              <Input placeholder="Để trống hoặc {{buyer_email}}" maxLength={160} />
            </Form.Item>
            <Form.Item name="defaultBuyerAddress" label="Địa chỉ người mua mặc định" style={{ gridColumn: '1 / -1' }}>
              <Input placeholder="Để trống hoặc {{buyer_address}}" maxLength={300} />
            </Form.Item>

            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 12.5, color: '#64748B' }}>Biến mẫu API web ngoài:</span>
              {TEMPLATE_TOKENS.map((t) => (
                <button
                  key={t.token}
                  type="button"
                  title={`Bấm để chèn ${t.token} (${t.label})`}
                  onClick={() => {
                    const targetField = t.token.includes('product') ? 'itemNameTemplate' : 'buyerNameTemplate';
                    const cur = String(form.getFieldValue(targetField) || '').trim();
                    form.setFieldsValue({ [targetField]: cur ? `${cur} ${t.token}` : t.token });
                  }}
                  style={{
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#0F766E',
                    borderRadius: 6,
                    padding: '4px 10px',
                    fontSize: 13,
                    cursor: 'pointer',
                    height: 32,
                    boxSizing: 'border-box',
                  }}
                >
                  {t.token}
                </button>
              ))}
            </div>

            <div style={{ gridColumn: '1 / -1', fontSize: 13.5, color: '#0F766E', paddingTop: 4 }}>
              Sản phẩm chính mặc định (thêm nhiều sản phẩm có ảnh trong mục Sản phẩm)
            </div>

            <Form.Item name="defaultItemName" label="Tên hàng hóa, dịch vụ mặc định" rules={[{ required: true, message: 'Nhập tên hàng hóa, dịch vụ của nguồn thu' }]}>
              <Input placeholder="Nhập tên sản phẩm hoặc dịch vụ thực tế" maxLength={240} />
            </Form.Item>
            <Form.Item name="itemNameTemplate" label="Mẫu tên sản phẩm từ API web ngoài">
              <Input placeholder="{{product_name}}" maxLength={240} />
            </Form.Item>
            <Form.Item name="defaultItemCode" label="Mã hàng hóa">
              <Input placeholder="Ví dụ: DV1" maxLength={40} />
            </Form.Item>
            <Form.Item name="defaultUnit" label="Đơn vị tính">
              <Input placeholder="Lần" maxLength={40} />
            </Form.Item>
            <Form.Item name="defaultVatRate" label="Thuế suất GTGT">
              <Select
                options={[
                  { value: '10', label: '10%' },
                  { value: '8', label: '8% (Giảm thuế GTGT)' },
                  { value: '5', label: '5%' },
                  { value: '0', label: '0%' },
                  { value: '-2', label: 'Không chịu thuế GTGT' },
                  { value: '-1', label: 'Không kê khai tính nộp' },
                ]}
              />
            </Form.Item>
            <Form.Item name="defaultRevenueAccount" label="Tài khoản doanh thu mặc định">
              <Input placeholder="511" maxLength={20} />
            </Form.Item>
            <Form.Item name="defaultReceivableAccount" label="Tài khoản công nợ mặc định">
              <Input placeholder="131" maxLength={20} />
            </Form.Item>
            <Form.Item name="notes" label="Ghi chú">
              <Input placeholder="Ghi chú vận hành" maxLength={300} />
            </Form.Item>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
