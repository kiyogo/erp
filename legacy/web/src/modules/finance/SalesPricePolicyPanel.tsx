import React, { useCallback, useEffect, useState } from 'react';
import { CalculatorOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Modal, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';
import { InventoryItemSelect } from './FinanceMasterSelects';

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const SalesPricePolicyPanel: React.FC = () => {
  const [policies, setPolicies] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    name: '',
    sku: '*',
    customerGroup: 'all',
    minQty: 1,
    fixedUnitPrice: 0,
    discountPct: 0,
    effectiveFrom: todayIso(),
    effectiveTo: `${new Date().getFullYear()}-12-31`,
    priority: 1,
  });

  const [sim, setSim] = useState({ sku: '', customerGroup: 'all', quantity: 10, fallbackUnitPrice: 100000 });
  const [simResult, setSimResult] = useState<any | null>(null);

  const loadPolicies = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await generalLedgerApi.listSalesPricePolicies();
      setPolicies(Array.isArray(data?.items) ? data.items : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được bảng chính sách giá bán.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPolicies();
  }, [loadPolicies]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Alert
        type="info"
        showIcon
        message="Chính sách giá bán theo nhóm khách hàng, bậc số lượng và khoảng thời gian hiệu lực"
        description="Hỗ trợ áp dụng giá bán cố định hoặc tỷ lệ chiết khấu ưu tiên cao nhất theo mã SKU, nhóm khách hàng và số lượng tối thiểu."
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input value={sim.sku} onChange={(e: any) => setSim((p) => ({ ...p, sku: e.target.value }))} placeholder="Thử tra mã SKU..." style={{ width: 150 }} />
          <Input value={sim.customerGroup} onChange={(e: any) => setSim((p) => ({ ...p, customerGroup: e.target.value }))} placeholder="Nhóm KH (VIP/all)" style={{ width: 150 }} />
          <Input type="number" min={1} value={sim.quantity} onChange={(e: any) => setSim((p) => ({ ...p, quantity: Math.max(1, Number(e.target.value) || 1) }))} style={{ width: 90 }} />
          <Input type="number" min={0} value={sim.fallbackUnitPrice} onChange={(e: any) => setSim((p) => ({ ...p, fallbackUnitPrice: Math.max(0, Number(e.target.value) || 0) }))} style={{ width: 130 }} />
          <Button
            icon={<CalculatorOutlined />}
            onClick={async () => {
              try {
                const { data } = await generalLedgerApi.evaluateSalesPricePolicy({ ...sim, asOfDate: todayIso() });
                setSimResult(data);
              } catch {
                message.error('Không tra cứu được giá theo chính sách.');
              }
            }}
          >
            Kiểm tra giá áp dụng
          </Button>
          {simResult && (
            <Tag color={simResult.matched ? 'success' : 'default'}>
              {simResult.matched
                ? `${simResult.policyName}: ${fmtVnd(simResult.netUnitPrice)} (CK ${simResult.discountPct}%)`
                : `Giá mặc định: ${fmtVnd(simResult.netUnitPrice)}`}
            </Tag>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadPolicies()}>
            Làm mới
          </Button>
          <ExportMenuButton
            fileName={`Chinh_sach_gia_ban_${todayIso()}`}
            title="Bảng chính sách giá bán hàng"
            disabled={policies.length === 0}
            getMatrix={() => ({
              headers: ['Mã CSG', 'Tên chính sách', 'Mã SKU', 'Nhóm KH', 'SL tối thiểu', 'Đơn giá cố định', 'Chiết khấu (%)', 'Từ ngày', 'Đến ngày', 'Ưu tiên'],
              rows: policies.map((p) => [p.code, p.name, p.sku, p.customerGroup, p.minQty, p.fixedUnitPrice, p.discountPct, p.effectiveFrom, p.effectiveTo, p.priority]),
            })}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => setModalOpen(true)}
          >
            Thêm chính sách giá
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="key"
          loading={loading}
          dataSource={policies}
          pagination={{ pageSize: 10 }}
          exportFileName={`Chinh_sach_gia_${todayIso()}`}
          locale={{ emptyText: 'Chưa có chính sách giá bán nào.' }}
          columns={[
            { title: 'Mã CSG', dataIndex: 'code', key: 'code', width: 125 },
            { title: 'Tên chính sách', dataIndex: 'name', key: 'name' },
            { title: 'Mã SKU', dataIndex: 'sku', key: 'sku', width: 110 },
            { title: 'Nhóm KH', dataIndex: 'customerGroup', key: 'customerGroup', width: 115 },
            { title: 'SL tối thiểu', dataIndex: 'minQty', key: 'minQty', width: 105 },
            { title: 'Giá cố định', dataIndex: 'fixedUnitPrice', key: 'fixedUnitPrice', width: 130, render: (v: number) => (v > 0 ? fmtVnd(v) : 'Theo giá gốc') },
            { title: 'Chiết khấu (%)', dataIndex: 'discountPct', key: 'discountPct', width: 115, render: (v: number) => `${v || 0}%` },
            { title: 'Hiệu lực', key: 'window', width: 185, render: (_: unknown, r: any) => `${r.effectiveFrom || '-'} đến ${r.effectiveTo || '-'}` },
            {
              title: 'Thao tác',
              key: 'actions',
              width: 72,
              render: (_: unknown, row: any) => (
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  onClick={async () => {
                    await generalLedgerApi.deleteSalesPricePolicy(row.key);
                    setPolicies((prev) => prev.filter((it) => it.key !== row.key));
                    message.success('Đã xóa chính sách giá.');
                  }}
                />
              ),
            },
          ]}
        />
      </div>

      <Modal title="Thêm chính sách giá bán mới" open={modalOpen} onCancel={() => setModalOpen(false)} footer={null} width={640}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tên chính sách giá</div>
              <Input value={draft.name} onChange={(e: any) => setDraft((p) => ({ ...p, name: e.target.value }))} placeholder="Giá sỉ đại lý từ 10 sản phẩm" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Mã hàng hóa áp dụng</div>
              <InventoryItemSelect
                valueKey="sku"
                allowWildcard
                value={draft.sku}
                onChange={(sku) => setDraft((p) => ({ ...p, sku: sku || '*' }))}
                placeholder="Chọn mặt hàng hoặc tất cả (*)"
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Nhóm khách hàng (all là tất cả)</div>
              <Input value={draft.customerGroup} onChange={(e: any) => setDraft((p) => ({ ...p, customerGroup: e.target.value }))} placeholder="all hoặc VIP" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số lượng mua tối thiểu</div>
              <Input type="number" min={1} value={draft.minQty} onChange={(e: any) => setDraft((p) => ({ ...p, minQty: Math.max(1, Number(e.target.value) || 1) }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn giá cố định (VND, 0 = dùng giá gốc)</div>
              <Input type="number" min={0} value={draft.fixedUnitPrice} onChange={(e: any) => setDraft((p) => ({ ...p, fixedUnitPrice: Math.max(0, Number(e.target.value) || 0) }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tỷ lệ chiết khấu (%)</div>
              <Input type="number" min={0} max={100} value={draft.discountPct} onChange={(e: any) => setDraft((p) => ({ ...p, discountPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Hiệu lực từ ngày</div>
              <Input type="date" value={draft.effectiveFrom} onChange={(e: any) => setDraft((p) => ({ ...p, effectiveFrom: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Hiệu lực đến ngày</div>
              <Input type="date" value={draft.effectiveTo} onChange={(e: any) => setDraft((p) => ({ ...p, effectiveTo: e.target.value }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={async () => {
                if (!draft.name.trim()) { message.error('Nhập tên chính sách giá.'); return; }
                setSaving(true);
                try {
                  await generalLedgerApi.createSalesPricePolicy(draft);
                  message.success('Đã tạo chính sách giá bán mới.');
                  setModalOpen(false);
                  await loadPolicies();
                } catch (err: any) {
                  message.error(err?.response?.data?.message || 'Không lưu được chính sách giá.');
                } finally {
                  setSaving(false);
                }
              }}
            >
              Lưu chính sách giá
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
