import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircleOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Select, Switch, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';

interface ChannelRow {
  id: string;
  platform: 'Shopee' | 'TikTok Shop' | 'Lazada';
  shopName: string;
  shopId: string;
  defaultFeePct: number;
  revenueAccount: string;
  feeAccount: string;
  receivableAccount: string;
  active: boolean;
}

interface OrderRow {
  id: string;
  orderCode: string;
  orderDate: string;
  buyerName: string;
  grossAmount: number;
  sellerDiscount: number;
  platformFee: number;
  paymentFee: number;
  shippingFee: number;
  taxWithheld: number;
}

const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;

export const EcommerceChannelsPanel: React.FC = () => {
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [settlements, setSettlements] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingChannels, setSavingChannels] = useState(false);

  const [selectedPlatform, setSelectedPlatform] = useState<'Shopee' | 'TikTok Shop' | 'Lazada'>('Shopee');
  const [settlementDate, setSettlementDate] = useState(todayIso);
  const [postToLedger, setPostToLedger] = useState(true);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await generalLedgerApi.getEcommerceChannelsAndSettlements();
      setChannels(Array.isArray(data.channels) ? data.channels : []);
      setSettlements(Array.isArray(data.settlements) ? data.settlements : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được dữ liệu Sàn TMĐT.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveChannels = async () => {
    setSavingChannels(true);
    try {
      const { data } = await generalLedgerApi.saveEcommerceChannels(channels);
      setChannels(Array.isArray(data.channels) ? data.channels : channels);
      message.success('Đã lưu cấu hình gian hàng Sàn TMĐT.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được gian hàng TMĐT.');
    } finally {
      setSavingChannels(false);
    }
  };

  const handleReconcile = async () => {
    if (!orders.length) {
      message.warning('Vui lòng thêm ít nhất 1 đơn hàng sàn TMĐT để đối soát.');
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await generalLedgerApi.reconcileAndPostEcommerce({
        channel: selectedPlatform,
        settlementDate,
        postToLedger,
        orders: orders.map((o) => ({
          orderCode: o.orderCode,
          orderDate: o.orderDate,
          buyerName: o.buyerName,
          grossAmount: Number(o.grossAmount || 0),
          sellerDiscount: Number(o.sellerDiscount || 0),
          platformFee: Number(o.platformFee || 0),
          paymentFee: Number(o.paymentFee || 0),
          shippingFee: Number(o.shippingFee || 0),
          taxWithheld: Number(o.taxWithheld || 0),
        })),
      });
      message.success(
        `Đã đối soát ${data.item?.orderCount || 0} đơn hàng ${selectedPlatform}${data.glRecord ? ` và ghi Sổ Cái ${data.glRecord.voucherCode}` : ''}.`,
      );
      setOrders([]);
      await loadData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không đối soát được đơn hàng Sàn TMĐT.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <Alert
        type="info"
        showIcon
        message="Tích hợp và Đối soát Sàn Thương mại điện tử (Shopee, TikTok Shop, Lazada)"
        description="Tách tự động Doanh thu gộp (Có TK 5111), Giảm giá và trợ giá Shop (Nợ TK 521), Phí cố định, Phí thanh toán và Phí vận chuyển sàn thu (Nợ TK 641), Thuế sàn khấu trừ hộ (Nợ TK 33311) và Tiền thực nhận từ ví sàn (Nợ TK 1388)."
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>1. Danh sách Gian hàng Sàn TMĐT kết nối</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>Tải lại</Button>
          <Button
            icon={<PlusOutlined />}
            onClick={() =>
              setChannels((p) => [
                ...p,
                {
                  id: crypto.randomUUID(),
                  platform: 'Shopee',
                  shopName: '',
                  shopId: '',
                  defaultFeePct: 8,
                  revenueAccount: '5111',
                  feeAccount: '641',
                  receivableAccount: '1388',
                  active: true,
                },
              ])
            }
          >
            Thêm gian hàng
          </Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={savingChannels}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => void handleSaveChannels()}
          >
            Lưu gian hàng
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          rowKey="id"
          loading={loading}
          dataSource={channels}
          pagination={false}
          locale={{ emptyText: 'Chưa cấu hình gian hàng Shopee hoặc TikTok Shop. Bấm Thêm gian hàng để bắt đầu.' }}
          columns={[
            {
              title: 'Sàn TMĐT',
              key: 'platform',
              width: 145,
              render: (_: unknown, row: ChannelRow) => (
                <Select
                  value={row.platform}
                  style={{ width: '100%' }}
                  onChange={(v: any) => setChannels((p) => p.map((it) => (it.id === row.id ? { ...it, platform: v } : it)))}
                  options={[
                    { value: 'Shopee', label: 'Shopee' },
                    { value: 'TikTok Shop', label: 'TikTok Shop' },
                    { value: 'Lazada', label: 'Lazada' },
                  ]}
                />
              ),
            },
            {
              title: 'Tên gian hàng',
              key: 'shopName',
              render: (_: unknown, row: ChannelRow) => (
                <Input value={row.shopName} placeholder="KIYOVN Official Store" onChange={(e: any) => setChannels((p) => p.map((it) => (it.id === row.id ? { ...it, shopName: e.target.value } : it)))} />
              ),
            },
            {
              title: 'Mã Shop ID',
              key: 'shopId',
              width: 145,
              render: (_: unknown, row: ChannelRow) => (
                <Input value={row.shopId} placeholder="Shop ID" onChange={(e: any) => setChannels((p) => p.map((it) => (it.id === row.id ? { ...it, shopId: e.target.value } : it)))} />
              ),
            },
            {
              title: 'Phí mặc định (%)',
              key: 'defaultFeePct',
              width: 120,
              render: (_: unknown, row: ChannelRow) => (
                <Input type="number" min={0} max={100} value={row.defaultFeePct} onChange={(e: any) => setChannels((p) => p.map((it) => (it.id === row.id ? { ...it, defaultFeePct: Number(e.target.value) || 0 } : it)))} />
              ),
            },
            {
              title: 'Hoạt động',
              key: 'active',
              width: 95,
              render: (_: unknown, row: ChannelRow) => (
                <Switch checked={row.active} onChange={(c: boolean) => setChannels((p) => p.map((it) => (it.id === row.id ? { ...it, active: c } : it)))} />
              ),
            },
            {
              title: '',
              key: 'del',
              width: 54,
              render: (_: unknown, row: ChannelRow) => (
                <Button danger icon={<DeleteOutlined />} onClick={() => setChannels((p) => p.filter((it) => it.id !== row.id))} />
              ),
            },
          ]}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>2. Đối soát bảng kê Đơn hàng và Hạch toán phí sàn tự động</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Select
            value={selectedPlatform}
            style={{ width: 150 }}
            onChange={(v: any) => setSelectedPlatform(v)}
            options={[
              { value: 'Shopee', label: 'Shopee' },
              { value: 'TikTok Shop', label: 'TikTok Shop' },
              { value: 'Lazada', label: 'Lazada' },
            ]}
          />
          <Input type="date" value={settlementDate} onChange={(e: any) => setSettlementDate(e.target.value)} style={{ width: 150 }} />
          <Checkbox checked={postToLedger} onChange={(e: any) => setPostToLedger(Boolean(e.target.checked))}>
            Ghi Sổ Cái (1388, 641, 521 / 5111)
          </Checkbox>
          <Button
            icon={<PlusOutlined />}
            onClick={() =>
              setOrders((p) => [
                ...p,
                {
                  id: crypto.randomUUID(),
                  orderCode: `${selectedPlatform.replace(/\s+/g, '').toUpperCase().slice(0, 3)}-${p.length + 1}`,
                  orderDate: settlementDate,
                  buyerName: 'Khách sàn TMĐT',
                  grossAmount: 0,
                  sellerDiscount: 0,
                  platformFee: 0,
                  paymentFee: 0,
                  shippingFee: 0,
                  taxWithheld: 0,
                },
              ])
            }
          >
            Thêm đơn đối soát
          </Button>
          <Button
            type="primary"
            icon={<CheckCircleOutlined />}
            loading={submitting}
            disabled={!orders.length}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => void handleReconcile()}
          >
            Đối soát và Hạch toán
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          rowKey="id"
          dataSource={orders}
          pagination={false}
          locale={{ emptyText: 'Bấm Thêm đơn đối soát để nhập bảng kê quyết toán đơn hàng từ Shopee hoặc TikTok Shop.' }}
          columns={[
            {
              title: 'Mã đơn sàn',
              key: 'orderCode',
              width: 135,
              render: (_: unknown, row: OrderRow) => (
                <Input value={row.orderCode} onChange={(e: any) => setOrders((p) => p.map((it) => (it.id === row.id ? { ...it, orderCode: e.target.value } : it)))} />
              ),
            },
            {
              title: 'Doanh thu gộp',
              key: 'grossAmount',
              width: 130,
              render: (_: unknown, row: OrderRow) => (
                <Input type="number" min={0} value={row.grossAmount} onChange={(e: any) => setOrders((p) => p.map((it) => (it.id === row.id ? { ...it, grossAmount: Number(e.target.value) || 0 } : it)))} />
              ),
            },
            {
              title: 'Chiết khấu Shop',
              key: 'sellerDiscount',
              width: 125,
              render: (_: unknown, row: OrderRow) => (
                <Input type="number" min={0} value={row.sellerDiscount} onChange={(e: any) => setOrders((p) => p.map((it) => (it.id === row.id ? { ...it, sellerDiscount: Number(e.target.value) || 0 } : it)))} />
              ),
            },
            {
              title: 'Phí sàn cố định',
              key: 'platformFee',
              width: 125,
              render: (_: unknown, row: OrderRow) => (
                <Input type="number" min={0} value={row.platformFee} onChange={(e: any) => setOrders((p) => p.map((it) => (it.id === row.id ? { ...it, platformFee: Number(e.target.value) || 0 } : it)))} />
              ),
            },
            {
              title: 'Phí thanh toán',
              key: 'paymentFee',
              width: 125,
              render: (_: unknown, row: OrderRow) => (
                <Input type="number" min={0} value={row.paymentFee} onChange={(e: any) => setOrders((p) => p.map((it) => (it.id === row.id ? { ...it, paymentFee: Number(e.target.value) || 0 } : it)))} />
              ),
            },
            {
              title: 'Phí VC / Thuế sàn',
              key: 'shippingFee',
              width: 125,
              render: (_: unknown, row: OrderRow) => (
                <Input type="number" min={0} value={row.shippingFee} onChange={(e: any) => setOrders((p) => p.map((it) => (it.id === row.id ? { ...it, shippingFee: Number(e.target.value) || 0 } : it)))} />
              ),
            },
            {
              title: 'Thực nhận (1388)',
              key: 'net',
              width: 135,
              render: (_: unknown, row: OrderRow) => (
                <span style={{ color: '#009688' }}>
                  {fmtVnd(row.grossAmount - row.sellerDiscount - row.platformFee - row.paymentFee - row.shippingFee - row.taxWithheld)}
                </span>
              ),
            },
            {
              title: '',
              key: 'del',
              width: 54,
              render: (_: unknown, row: OrderRow) => (
                <Button danger icon={<DeleteOutlined />} onClick={() => setOrders((p) => p.filter((it) => it.id !== row.id))} />
              ),
            },
          ]}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>3. Lịch sử các đợt đối soát Sàn TMĐT</div>
        <ExportMenuButton
          fileName="Lich_su_doi_soat_san_TMDT"
          title="Lịch sử đối soát doanh thu và phí Sàn TMĐT"
          disabled={!settlements.length}
          getMatrix={() => ({
            headers: ['Mã đợt', 'Sàn TMĐT', 'Ngày đối soát', 'Số đơn', 'Doanh thu gộp (5111)', 'Chiết khấu (521)', 'Phí sàn (641)', 'Thực nhận (1388)', 'Chứng từ GL'],
            rows: settlements.map((s) => [
              s.code, s.channel, s.settlementDate, s.orderCount,
              s.summary?.grossTotalVnd || 0, s.summary?.discountTotalVnd || 0, s.summary?.feeTotalVnd || 0, s.summary?.netPayoutTotalVnd || 0, s.glVoucherCode || '',
            ]),
          })}
        />
      </div>

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          rowKey="key"
          loading={loading}
          dataSource={settlements}
          pagination={{ pageSize: 8 }}
          locale={{ emptyText: 'Chưa có đợt đối soát Sàn TMĐT nào.' }}
          columns={[
            { title: 'Mã đợt', dataIndex: 'code', key: 'code', width: 165 },
            { title: 'Sàn', dataIndex: 'channel', key: 'channel', width: 115, render: (v: string) => <Tag color="processing">{v}</Tag> },
            { title: 'Ngày', dataIndex: 'settlementDate', key: 'settlementDate', width: 110 },
            { title: 'Số đơn', dataIndex: 'orderCount', key: 'orderCount', width: 85 },
            { title: 'Doanh thu gộp', key: 'gross', width: 140, render: (_: unknown, r: any) => fmtVnd(r.summary?.grossTotalVnd || 0) },
            { title: 'Phí sàn (641)', key: 'fee', width: 130, render: (_: unknown, r: any) => fmtVnd(r.summary?.feeTotalVnd || 0) },
            { title: 'Thực nhận (1388)', key: 'net', width: 145, render: (_: unknown, r: any) => <span style={{ color: '#009688' }}>{fmtVnd(r.summary?.netPayoutTotalVnd || 0)}</span> },
            { title: 'Sổ Cái', dataIndex: 'glVoucherCode', key: 'gl', width: 155, render: (v: string) => (v ? <Tag color="success">{v}</Tag> : <Tag>Chưa ghi</Tag>) },
          ]}
        />
      </div>
    </div>
  );
};
