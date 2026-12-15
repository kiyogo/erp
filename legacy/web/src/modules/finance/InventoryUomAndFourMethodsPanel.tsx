import React, { useCallback, useEffect, useState } from 'react';
import { CalculatorOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';
import { InventoryItemSelect } from './FinanceMasterSelects';

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const METHOD_LABELS: Record<string, string> = {
  weighted_period: '1. Bình quân cuối kỳ',
  moving_average: '2. Bình quân tức thời (di động)',
  fifo: '3. Nhập trước - Xuất trước (FIFO)',
  specific: '4. Đích danh theo số lô / Serial',
};

export const InventoryUomAndFourMethodsPanel: React.FC<{ products: Array<{ key: string; sku: string; name: string; unit?: string }> }> = ({ products }) => {
  const [uoms, setUoms] = useState<any[]>([]);
  const [loadingUom, setLoadingUom] = useState(false);
  const [uomModal, setUomModal] = useState(false);
  const [savingUom, setSavingUom] = useState(false);
  const [uomDraft, setUomDraft] = useState({ sku: '', itemName: '', baseUnit: 'Cái', altUnit: 'Thùng', conversionRate: 24, variantSpec: '' });

  const [selectedItemKey, setSelectedItemKey] = useState<string>('');
  const [method, setMethod] = useState<'weighted_period' | 'moving_average' | 'fifo' | 'specific'>('moving_average');
  const [openingQty, setOpeningQty] = useState(0);
  const [openingValue, setOpeningValue] = useState(0);
  const [calcResult, setCalcResult] = useState<any | null>(null);
  const [calculating, setCalculating] = useState(false);

  const loadUoms = useCallback(async () => {
    setLoadingUom(true);
    try {
      const { data } = await generalLedgerApi.listUomConversions();
      setUoms(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setUoms([]);
    } finally {
      setLoadingUom(false);
    }
  }, []);

  useEffect(() => {
    void loadUoms();
  }, [loadUoms]);

  const runValuation = async () => {
    setCalculating(true);
    try {
      const { data } = await generalLedgerApi.previewFourMethodCosting({
        method,
        itemKey: selectedItemKey || undefined,
        openingQty,
        openingValueVnd: openingValue,
      });
      setCalcResult(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tính được giá xuất kho.');
    } finally {
      setCalculating(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Alert
        type="info"
        showIcon
        message="Tính giá xuất kho đủ 4 phương pháp kế toán và Bảng quy đổi Đa đơn vị tính / Mã quy cách"
        description="Hỗ trợ đối chiếu giá vốn xuất kho theo cả 4 phương pháp chuẩn Việt Nam (Bình quân cuối kỳ, Bình quân tức thời, FIFO, Đích danh theo lô/Serial) và khai báo tỷ lệ quy đổi đơn vị (Thùng/Hộp/Cái) kèm Mã quy cách."
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 15 }}>1. Tính giá xuất kho theo 4 phương pháp chuẩn Việt Nam</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Select
            showSearch
            allowClear
            placeholder="Chọn mặt hàng kho..."
            value={selectedItemKey || undefined}
            style={{ width: 250 }}
            onChange={(val: string) => setSelectedItemKey(val || '')}
            options={products.map((p) => ({ value: p.key, label: `${p.sku} - ${p.name}` }))}
          />
          <Select
            value={method}
            style={{ width: 255 }}
            onChange={(val: any) => setMethod(val)}
            options={Object.entries(METHOD_LABELS).map(([k, v]) => ({ value: k, label: v }))}
          />
          <Input type="number" min={0} value={openingQty} placeholder="SL tồn đầu" style={{ width: 115 }} onChange={(e: any) => setOpeningQty(Math.max(0, Number(e.target.value) || 0))} />
          <Input type="number" min={0} value={openingValue} placeholder="Giá trị đầu kỳ" style={{ width: 155 }} onChange={(e: any) => setOpeningValue(Math.max(0, Number(e.target.value) || 0))} />
          <Button
            type="primary"
            icon={<CalculatorOutlined />}
            loading={calculating}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => void runValuation()}
          >
            Tính giá xuất kho
          </Button>
          {calcResult && (
            <ExportMenuButton
              label="Xuất bảng tính giá"
              fileName={`Tinh_gia_xuat_kho_${method}_${todayIso()}`}
              title={`Bảng tính giá xuất kho (${METHOD_LABELS[method]})`}
              getMatrix={() => ({
                headers: ['Số phiếu xuất', 'Ngày', 'Mã lô', 'Số lượng xuất', 'Đơn giá vốn (VND)', 'Giá vốn xuất kho (VND)'],
                rows: (calcResult.issues || []).map((i: any) => [i.ref, i.date, i.lotCode || '', i.quantity, i.unitCost, i.cogsVnd]),
              })}
            />
          )}
        </div>

        {calcResult && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Phương pháp áp dụng</div>
                <div style={{ fontSize: 14, color: '#009688', marginTop: 4 }}>{METHOD_LABELS[calcResult.method] || calcResult.method}</div>
              </div>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng giá vốn xuất kho (TK 632)</div>
                <div style={{ fontSize: 18, color: '#DC2626', marginTop: 4 }}>{fmtVnd(calcResult.totalCogsVnd)}</div>
              </div>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tồn kho cuối kỳ (TK 156)</div>
                <div style={{ fontSize: 18, color: '#16A34A', marginTop: 4 }}>
                  {calcResult.endingQty} ({fmtVnd(calcResult.endingValueVnd)})
                </div>
              </div>
            </div>
            <div className="transparent-table-card">
              <KTable
                rowKey={(r: any, idx?: number) => `${r.ref}-${idx ?? 0}`}
                dataSource={calcResult.issues || []}
                pagination={{ pageSize: 8 }}
                exportFileName={`Gia_von_xuat_kho_${method}_${todayIso()}`}
                locale={{ emptyText: 'Chưa phát sinh phiếu xuất kho cho mặt hàng đã chọn.' }}
                columns={[
                  { title: 'Số phiếu xuất', dataIndex: 'ref', key: 'ref', width: 165 },
                  { title: 'Ngày', dataIndex: 'date', key: 'date', width: 110 },
                  { title: 'Số lô', dataIndex: 'lotCode', key: 'lotCode', width: 120 },
                  { title: 'Số lượng', dataIndex: 'quantity', key: 'quantity', width: 110 },
                  { title: 'Đơn giá vốn', dataIndex: 'unitCost', key: 'unitCost', width: 140, render: (v: number) => fmtVnd(v) },
                  { title: 'Giá vốn xuất kho', dataIndex: 'cogsVnd', key: 'cogsVnd', width: 150, render: (v: number) => fmtVnd(v) },
                ]}
              />
            </div>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 15 }}>2. Bảng quy đổi Đa đơn vị tính và Mã quy cách hàng hóa</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button icon={<ReloadOutlined />} loading={loadingUom} onClick={() => void loadUoms()}>Làm mới</Button>
            <ExportMenuButton
              fileName="Quy_doi_da_don_vi_tinh_va_ma_quy_cach"
              title="Danh mục Quy đổi Đa đơn vị tính và Mã quy cách"
              disabled={uoms.length === 0}
              getMatrix={() => ({
                headers: ['Mã SKU', 'Tên hàng', 'ĐVT chính', 'ĐVT quy đổi', 'Tỷ lệ quy đổi', 'Mã quy cách'],
                rows: uoms.map((u) => [u.sku, u.itemName, u.baseUnit, u.altUnit, u.conversionRate, u.variantSpec || '']),
              })}
            />
            <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setUomModal(true)}>
              Thêm quy đổi ĐVT
            </Button>
          </div>
        </div>

        <div className="transparent-table-card">
          <KTable
            rowKey="key"
            loading={loadingUom}
            dataSource={uoms}
            pagination={{ pageSize: 8 }}
            exportFileName="Bang_quy_doi_DVT"
            locale={{ emptyText: 'Chưa khai báo quy đổi đơn vị tính hoặc mã quy cách.' }}
            columns={[
              { title: 'Mã SKU', dataIndex: 'sku', key: 'sku', width: 130 },
              { title: 'Tên hàng hóa', dataIndex: 'itemName', key: 'itemName' },
              { title: 'Quy đổi', key: 'ratio', width: 220, render: (_: unknown, r: any) => <Tag color="cyan">{`1 ${r.altUnit} = ${r.conversionRate} ${r.baseUnit}`}</Tag> },
              { title: 'Mã quy cách', dataIndex: 'variantSpec', key: 'variantSpec' },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 72,
                render: (_: unknown, row: any) => (
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    onClick={async () => {
                      await generalLedgerApi.deleteUomConversion(row.key);
                      setUoms((prev) => prev.filter((it) => it.key !== row.key));
                    }}
                  />
                ),
              },
            ]}
          />
        </div>
      </div>

      <Modal title="Thêm quy đổi Đa đơn vị tính và Mã quy cách" open={uomModal} onCancel={() => setUomModal(false)} footer={null} width={600}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Mã hàng hóa</div>
              <InventoryItemSelect
                valueKey="sku"
                value={uomDraft.sku}
                onChange={(sku) => setUomDraft((p) => ({ ...p, sku }))}
                onSelectItem={(item) => {
                  if (!item) return;
                  setUomDraft((p) => ({
                    ...p,
                    sku: item.sku || item.key || p.sku,
                    itemName: item.name || p.itemName,
                    baseUnit: item.unit || p.baseUnit,
                  }));
                }}
                placeholder="Chọn hàng hóa từ kho"
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tên mặt hàng</div>
              <Input value={uomDraft.itemName} onChange={(e: any) => setUomDraft((p) => ({ ...p, itemName: e.target.value }))} placeholder="Tên sản phẩm" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị tính gốc (nhỏ nhất)</div>
              <Input value={uomDraft.baseUnit} onChange={(e: any) => setUomDraft((p) => ({ ...p, baseUnit: e.target.value }))} placeholder="Cái / Chai / Kg" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị tính quy đổi</div>
              <Input value={uomDraft.altUnit} onChange={(e: any) => setUomDraft((p) => ({ ...p, altUnit: e.target.value }))} placeholder="Thùng / Hộp / Tấn" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tỷ lệ quy đổi (1 ĐVT đổi = ? ĐVT gốc)</div>
              <Input type="number" min={0.001} step="any" value={uomDraft.conversionRate} onChange={(e: any) => setUomDraft((p) => ({ ...p, conversionRate: Math.max(0.0001, Number(e.target.value) || 1) }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Mã quy cách (Màu sắc, Size, Số khung...)</div>
              <Input value={uomDraft.variantSpec} onChange={(e: any) => setUomDraft((p) => ({ ...p, variantSpec: e.target.value }))} placeholder="Màu Đen - Size L" />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setUomModal(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={savingUom}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={async () => {
                if (!uomDraft.sku.trim()) { message.error('Nhập mã SKU.'); return; }
                setSavingUom(true);
                try {
                  await generalLedgerApi.createUomConversion(uomDraft);
                  message.success('Đã lưu quy đổi đơn vị tính và mã quy cách.');
                  setUomModal(false);
                  await loadUoms();
                } catch (err: any) {
                  message.error(err?.response?.data?.message || 'Không lưu được quy đổi đơn vị tính.');
                } finally {
                  setSavingUom(false);
                }
              }}
            >
              Lưu quy đổi
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
