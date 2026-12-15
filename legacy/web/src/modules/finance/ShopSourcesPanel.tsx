import React, { useEffect, useState } from 'react';
import { PlusOutlined, EditOutlined, DeleteOutlined, ReloadOutlined, ShopOutlined } from '@ant-design/icons';
import { Button, Form, Input, Modal, Popconfirm, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { shopSourcesApi, type ShopSourceRecord, type ShopSourceReportRow } from '../../api/endpoints';
import { DepartmentSelect } from './FinanceMasterSelects';
import { useDomainEventInvalidation } from '../../services/domainEvents';

const CHANNEL_LABELS: Record<string, string> = {
  web: 'Website / TMĐT',
  marketplace: 'Sàn TMĐT',
  pos: 'Điểm bán POS',
  b2b: 'Bán buôn B2B',
  other: 'Nguồn thu khác',
};

const formatVnd = (n: number | undefined | null) => `${Math.round(Number(n || 0)).toLocaleString('vi-VN')} đ`;

export const ShopSourcesPanel: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [shops, setShops] = useState<ShopSourceRecord[]>([]);
  const [report, setReport] = useState<ShopSourceReportRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ShopSourceRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedOrgUnitName, setSelectedOrgUnitName] = useState('');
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
      message.error(err?.response?.data?.message || 'Không tải được danh mục cửa hàng.');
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
    form.resetFields();
    form.setFieldsValue({
      channelType: 'web',
      defaultRevenueAccount: '511',
      defaultReceivableAccount: '131',
      defaultUnit: 'Lần',
      defaultVatRate: '10',
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEdit = (row: ShopSourceRecord) => {
    setEditing(row);
    setSelectedOrgUnitName(row.orgUnitName || '');
    form.resetFields();
    form.setFieldsValue({
      code: row.code,
      name: row.name,
      orgUnitId: row.orgUnitId || undefined,
      channelType: row.channelType,
      platform: row.platform,
      defaultRevenueAccount: row.defaultRevenueAccount,
      defaultReceivableAccount: row.defaultReceivableAccount,
      defaultItemName: row.defaultItemName || '',
      defaultItemCode: row.defaultItemCode || '',
      defaultUnit: row.defaultUnit || 'Lần',
      defaultVatRate: row.defaultVatRate !== undefined && row.defaultVatRate !== null ? String(row.defaultVatRate) : '10',
      status: row.status,
      notes: row.notes,
    });
    setModalOpen(true);
  };

  const handleSave = async (vals: any) => {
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
        defaultItemName: String(vals.defaultItemName || '').trim(),
        defaultItemCode: String(vals.defaultItemCode || '').trim(),
        defaultUnit: String(vals.defaultUnit || 'Lần').trim() || 'Lần',
        defaultVatRate: vals.defaultVatRate !== undefined && vals.defaultVatRate !== '' ? Number(vals.defaultVatRate) : 10,
        status: vals.status === 'inactive' ? 'inactive' : 'active',
        notes: String(vals.notes || '').trim(),
      } as Partial<ShopSourceRecord>;
      if (editing) {
        await shopSourcesApi.update(editing.id, payload);
        message.success(`Đã cập nhật nguồn thu ${payload.code}.`);
      } else {
        await shopSourcesApi.create(payload);
        message.success(`Đã tạo nguồn thu ${payload.code}.`);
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
          Quản lý danh mục Nguồn thu để gắn vào Phiếu Thu chi, Tách phân bổ nhiều nguồn và xem Báo cáo lãi lỗ từng nguồn.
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShopOutlined style={{ color: '#009688' }} />
                <span>{r.code} - {r.name}</span>
              </div>
            ),
          },
          {
            title: 'Thuộc đơn vị',
            dataIndex: 'orgUnitName',
            key: 'orgUnitName',
            width: 170,
            render: (v: string) => v || 'Chưa gắn đơn vị',
          },
          {
            title: 'Tên hàng hóa, dịch vụ',
            dataIndex: 'defaultItemName',
            key: 'defaultItemName',
            width: 240,
            render: (v: string, r: ShopSourceRecord) => v ? (
              <div>
                <div>{v}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                  {r.defaultItemCode ? `${r.defaultItemCode} · ` : ''}{r.defaultUnit || 'Lần'} · VAT {r.defaultVatRate === -2 ? 'KCT' : r.defaultVatRate === -1 ? 'KKKNT' : `${r.defaultVatRate ?? 10}%`}
                </div>
              </div>
            ) : <Tag color="warning">Chưa khai báo mặt hàng</Tag>,
          },
          {
            title: 'Kênh bán',
            dataIndex: 'channelType',
            key: 'channelType',
            width: 160,
            render: (c: string) => CHANNEL_LABELS[c] || c,
          },
          { title: 'Nền tảng', dataIndex: 'platform', key: 'platform', width: 130, render: (v: string) => v || '-' },
          { title: 'TK Doanh thu', dataIndex: 'defaultRevenueAccount', key: 'rev', width: 120 },
          {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 140,
            render: (s: string) => <Tag color={s === 'active' ? 'success' : 'default'}>{s === 'active' ? 'Đang hoạt động' : 'Ngưng hoạt động'}</Tag>,
          },
          {
            title: 'Thao tác',
            key: 'actions',
            width: 170,
            render: (_: any, row: ShopSourceRecord) => (
              <div style={{ display: 'flex', gap: 6 }}>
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
        width={620}
        onCancel={() => setModalOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void form.submit()}
            >
              Lưu
            </Button>
          </div>
        }
      >
        <Form form={form} layout="vertical" onFinish={handleSave}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="code" label="Mã nguồn thu" rules={[{ required: true, message: 'Nhập mã nguồn thu' }]}>
              <Input placeholder="Ví dụ: KISHOP" maxLength={40} />
            </Form.Item>
            <Form.Item name="name" label="Tên hiển thị" rules={[{ required: true, message: 'Nhập tên nguồn thu' }]}>
              <Input placeholder="Ví dụ: Nguồn thu Kishop" maxLength={160} />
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
              <Input placeholder="Web, Shopee, Minecraft..." maxLength={80} />
            </Form.Item>
            <Form.Item name="defaultItemName" label="Tên hàng hóa, dịch vụ" rules={[{ required: true, message: 'Nhập tên hàng hóa, dịch vụ của nguồn thu' }]} style={{ gridColumn: '1 / -1' }}>
              <Input placeholder="Ví dụ: Dịch vụ cho thuê máy chủ đám mây (Cloud Server)" maxLength={240} />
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
            <Form.Item name="status" label="Trạng thái">
              <Select
                options={[
                  { value: 'active', label: 'Đang hoạt động' },
                  { value: 'inactive', label: 'Ngưng hoạt động' },
                ]}
              />
            </Form.Item>
            <Form.Item name="notes" label="Ghi chú" style={{ gridColumn: '1 / -1' }}>
              <Input placeholder="Ghi chú vận hành" maxLength={300} />
            </Form.Item>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
