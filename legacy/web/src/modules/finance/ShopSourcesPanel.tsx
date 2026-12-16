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
import { Button, Popconfirm, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { shopSourcesApi, type ShopSourceRecord, type ShopSourceReportRow } from '../../api/endpoints';
import { ShopSourceFormModal } from './FinanceMasterSelects';
import { useDomainEventInvalidation } from '../../services/domainEvents';

const DEFAULT_CONSUMER_BUYER = 'Bán cho người tiêu dùng';

const CHANNEL_LABELS: Record<string, string> = {
  web: 'Website / TMĐT',
  marketplace: 'Sàn TMĐT',
  pos: 'Điểm bán POS',
  b2b: 'Bán buôn B2B',
  other: 'Nguồn thu khác',
};

const formatVnd = (n: number | undefined | null) => `${Math.round(Number(n || 0)).toLocaleString('vi-VN')} đ`;

export const ShopSourcesPanel: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [shops, setShops] = useState<ShopSourceRecord[]>([]);
  const [report, setReport] = useState<ShopSourceReportRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ShopSourceRecord | null>(null);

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
    setModalOpen(true);
  };

  const openEdit = (row: ShopSourceRecord) => {
    setEditing(row);
    setModalOpen(true);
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
            title: 'Sản phẩm',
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
            ) : (Number(r.productCount || 0) > 0 ? (
              <Tag color="success">{r.productCount} sản phẩm</Tag>
            ) : (
              <Tag color="warning">Chưa thêm sản phẩm</Tag>
            )),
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

      <ShopSourceFormModal
        open={modalOpen}
        editing={editing}
        onCancel={() => setModalOpen(false)}
        onSaved={() => void loadAll()}
        onManageProducts={(shop) => {
          setModalOpen(false);
          navigate(`/admin/finance/cash/settings/products?shopId=${encodeURIComponent(shop.id)}`);
        }}
      />
    </div>
  );
};
