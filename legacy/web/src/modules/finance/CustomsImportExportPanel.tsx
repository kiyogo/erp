import React, { useCallback, useEffect, useState } from 'react';
import { CalculatorOutlined, CheckCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';
import { PartnerNameField } from './FinanceMasterSelects';

const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;

export const CustomsImportExportPanel: React.FC = () => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);

  const [direction, setDirection] = useState<'import' | 'export' | 'resource'>('import');
  const [declarationNo, setDeclarationNo] = useState('');
  const [voucherDate, setVoucherDate] = useState(todayIso);
  const [partnerName, setPartnerName] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [itemDescription, setItemDescription] = useState('');
  const [fobForeign, setFobForeign] = useState(0);
  const [freightForeign, setFreightForeign] = useState(0);
  const [insuranceForeign, setInsuranceForeign] = useState(0);
  const [exchangeRate, setExchangeRate] = useState(25400);
  const [preCustomsLocalCostVnd, setPreCustomsLocalCostVnd] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [importOrExportTaxRate, setImportOrExportTaxRate] = useState(5);
  const [exciseTaxRate, setExciseTaxRate] = useState(0);
  const [envTaxPerUnitVnd, setEnvTaxPerUnitVnd] = useState(0);
  const [vatRate, setVatRate] = useState(10);
  const [resourceTaxablePriceVnd, setResourceTaxablePriceVnd] = useState(0);
  const [resourceTaxRate, setResourceTaxRate] = useState(10);
  const [postToLedger, setPostToLedger] = useState(true);
  const [preview, setPreview] = useState<any | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await generalLedgerApi.listCustomsVouchers();
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh sách tờ khai Xuất Nhập Khẩu.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const buildPayload = () => ({
    direction,
    declarationNo: declarationNo.trim(),
    voucherDate,
    partnerName: partnerName.trim(),
    currency,
    itemDescription: itemDescription.trim(),
    fobForeign: Number(fobForeign || 0),
    freightForeign: Number(freightForeign || 0),
    insuranceForeign: Number(insuranceForeign || 0),
    exchangeRate: Number(exchangeRate || 25400),
    preCustomsLocalCostVnd: Number(preCustomsLocalCostVnd || 0),
    quantity: Number(quantity || 0),
    importOrExportTaxRate: Number(importOrExportTaxRate || 0),
    exciseTaxRate: Number(exciseTaxRate || 0),
    envTaxPerUnitVnd: Number(envTaxPerUnitVnd || 0),
    vatRate: Number(vatRate || 0),
    resourceTaxablePriceVnd: Number(resourceTaxablePriceVnd || 0),
    resourceTaxRate: Number(resourceTaxRate || 0),
    postToLedger,
  });

  const handlePreview = async () => {
    setWorking(true);
    try {
      const { data } = await generalLedgerApi.previewCustomsTaxes(buildPayload());
      setPreview(data);
      message.success('Đã tính toán chuỗi thuế Hải quan, TTĐB, BVMT, VAT NK và Tài nguyên.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tính được thuế hải quan.');
    } finally {
      setWorking(false);
    }
  };

  const handleSave = async () => {
    if (!declarationNo.trim()) {
      message.warning('Vui lòng nhập số tờ khai hải quan hoặc mã chứng từ.');
      return;
    }
    setWorking(true);
    try {
      const { data } = await generalLedgerApi.createCustomsVoucher(buildPayload());
      setPreview(data.item);
      message.success(`Đã lưu tờ khai ${data.item?.declarationNo}${data.glRecord ? ` và ghi Sổ Cái ${data.glRecord.voucherCode}` : ''}.`);
      setDeclarationNo('');
      await loadData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được tờ khai hải quan.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Alert
        type="info"
        showIcon
        message="Nghiệp vụ Xuất Nhập Khẩu và Thuế đặc thù: Thuế NK/XK (3333), TTĐB (3332), BVMT (33381), GTGT NK (33312) và Thuế Tài nguyên (3336)"
        description="Tính theo tầng thuế chuẩn Luật Thuế XNK Việt Nam: CIF = (FOB + F + I) × Tỷ giá; Thuế NK = CIF × TS NK; Thuế TTĐB = (CIF + NK) × TS TTĐB; Thuế BVMT = SL × Mức tuyệt đối; VAT NK = (CIF + NK + TTĐB + BVMT) × TS GTGT."
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Loại hình tờ khai</div>
          <Select
            value={direction}
            style={{ width: '100%' }}
            onChange={(v: any) => setDirection(v)}
            options={[
              { value: 'import', label: 'Nhập khẩu (NK 3333, TTĐB 3332, BVMT 33381, VAT 33312)' },
              { value: 'export', label: 'Xuất khẩu (Thuế XK 3333)' },
              { value: 'resource', label: 'Thuế Tài nguyên (TK 627 / 3336)' },
            ]}
          />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Số tờ khai hải quan</div>
          <Input value={declarationNo} placeholder="105892341200" onChange={(e: any) => setDeclarationNo(e.target.value)} />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Ngày tờ khai</div>
          <Input type="date" value={voucherDate} onChange={(e: any) => setVoucherDate(e.target.value)} />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Đối tác hoặc Đơn vị khai thác</div>
          <PartnerNameField
            type="partner"
            allowWalkIn
            value={partnerName}
            placeholder="Chọn đối tác hoặc đơn vị"
            onChange={(name) => setPartnerName(name)}
          />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Mô tả hàng hóa</div>
          <Input value={itemDescription} placeholder="Thiết bị máy chủ, nguyên liệu..." onChange={(e: any) => setItemDescription(e.target.value)} />
        </div>
      </div>

      {direction === 'resource' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Sản lượng tài nguyên</div>
            <Input type="number" min={0} value={quantity} onChange={(e: any) => setQuantity(Number(e.target.value) || 0)} />
          </div>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Giá tính thuế tài nguyên (VND)</div>
            <Input type="number" min={0} value={resourceTaxablePriceVnd} onChange={(e: any) => setResourceTaxablePriceVnd(Number(e.target.value) || 0)} />
          </div>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Thuế suất tài nguyên (%)</div>
            <Input type="number" min={0} max={100} value={resourceTaxRate} onChange={(e: any) => setResourceTaxRate(Number(e.target.value) || 0)} />
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 12 }}>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Loại tiền tệ</div>
              <Select
                value={currency}
                style={{ width: '100%' }}
                onChange={(v: any) => setCurrency(String(v))}
                options={[
                  { value: 'USD', label: 'USD' },
                  { value: 'EUR', label: 'EUR' },
                  { value: 'CNY', label: 'CNY' },
                  { value: 'JPY', label: 'JPY' },
                  { value: 'SGD', label: 'SGD' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Trị giá FOB (nguyên tệ)</div>
              <Input type="number" min={0} value={fobForeign} onChange={(e: any) => setFobForeign(Number(e.target.value) || 0)} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Cước quốc tế F (nguyên tệ)</div>
              <Input type="number" min={0} value={freightForeign} onChange={(e: any) => setFreightForeign(Number(e.target.value) || 0)} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Bảo hiểm I (nguyên tệ)</div>
              <Input type="number" min={0} value={insuranceForeign} onChange={(e: any) => setInsuranceForeign(Number(e.target.value) || 0)} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tỷ giá tính thuế (VND)</div>
              <Input type="number" min={1} value={exchangeRate} onChange={(e: any) => setExchangeRate(Number(e.target.value) || 1)} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Chi phí trước hải quan (VND)</div>
              <Input type="number" min={0} value={preCustomsLocalCostVnd} onChange={(e: any) => setPreCustomsLocalCostVnd(Number(e.target.value) || 0)} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 12 }}>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Số lượng tính BVMT</div>
              <Input type="number" min={0} value={quantity} onChange={(e: any) => setQuantity(Number(e.target.value) || 0)} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Thuế suất NK hoặc XK (%)</div>
              <Input type="number" min={0} max={200} value={importOrExportTaxRate} onChange={(e: any) => setImportOrExportTaxRate(Number(e.target.value) || 0)} />
            </div>
            {direction === 'import' && (
              <>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Thuế suất TTĐB (%)</div>
                  <Input type="number" min={0} max={200} value={exciseTaxRate} onChange={(e: any) => setExciseTaxRate(Number(e.target.value) || 0)} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Thuế BVMT mỗi đơn vị (VND)</div>
                  <Input type="number" min={0} value={envTaxPerUnitVnd} onChange={(e: any) => setEnvTaxPerUnitVnd(Number(e.target.value) || 0)} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Thuế suất VAT NK (%)</div>
                  <Select
                    value={vatRate}
                    style={{ width: '100%' }}
                    onChange={(v: any) => setVatRate(Number(v))}
                    options={[
                      { value: 0, label: '0%' },
                      { value: 5, label: '5%' },
                      { value: 8, label: '8%' },
                      { value: 10, label: '10%' },
                    ]}
                  />
                </div>
              </>
            )}
          </div>
        </>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <Checkbox checked={postToLedger} onChange={(e: any) => setPostToLedger(Boolean(e.target.checked))}>
          Tự động hạch toán Sổ Cái (TK 1561, 331, 3333, 3332, 33381, 1331, 33312 hoặc 627/3336)
        </Checkbox>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button icon={<CalculatorOutlined />} loading={working} onClick={() => void handlePreview()}>
            Tính chuỗi thuế
          </Button>
          <Button
            type="primary"
            icon={<CheckCircleOutlined />}
            loading={working}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => void handleSave()}
          >
            Lưu tờ khai và Hạch toán
          </Button>
        </div>
      </div>

      {preview && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Trị giá CIF / Tính thuế</div>
            <div style={{ fontSize: 18, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{fmtVnd(preview.cifVnd)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Thuế NK / XK (3333)</div>
            <div style={{ fontSize: 18, color: '#D97706', marginTop: 4 }}>{fmtVnd(preview.importOrExportTaxVnd)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Thuế TTĐB (3332)</div>
            <div style={{ fontSize: 18, color: '#DC2626', marginTop: 4 }}>{fmtVnd(preview.exciseTaxVnd)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Thuế BVMT (33381)</div>
            <div style={{ fontSize: 18, color: '#009688', marginTop: 4 }}>{fmtVnd(preview.envTaxVnd)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>VAT NK (33312) / TN (3336)</div>
            <div style={{ fontSize: 18, color: '#7C3AED', marginTop: 4 }}>{fmtVnd((preview.vatImportVnd || 0) + (preview.resourceTaxVnd || 0))}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Giá trị nhập kho (1561)</div>
            <div style={{ fontSize: 18, color: '#009688', marginTop: 4 }}>{fmtVnd(preview.inventoryValueVnd)}</div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)' }}>Sổ theo dõi Tờ khai Xuất Nhập Khẩu và Thuế đặc thù</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>Tải lại</Button>
          <ExportMenuButton
            fileName="So_to_khai_XNK_va_thue_dac_thu"
            title="Sổ theo dõi Tờ khai Xuất Nhập Khẩu, Thuế TTĐB, BVMT và Tài nguyên"
            disabled={!items.length}
            getMatrix={() => ({
              headers: ['Số tờ khai', 'Loại hình', 'Ngày', 'Đối tác', 'Trị giá CIF', 'Thuế NK/XK (3333)', 'TTĐB (3332)', 'BVMT (33381)', 'VAT NK (33312)', 'Thuế TN (3336)', 'Giá trị kho', 'Số CT GL'],
              rows: items.map((r) => [
                r.declarationNo, r.direction === 'export' ? 'Xuất khẩu' : r.direction === 'resource' ? 'Tài nguyên' : 'Nhập khẩu',
                r.voucherDate, r.partnerName, r.cifVnd, r.importOrExportTaxVnd, r.exciseTaxVnd, r.envTaxVnd, r.vatImportVnd, r.resourceTaxVnd, r.inventoryValueVnd, r.glVoucherCode || '',
              ]),
            })}
          />
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          rowKey="key"
          loading={loading}
          dataSource={items}
          pagination={{ pageSize: 8 }}
          locale={{ emptyText: 'Chưa có tờ khai Xuất Nhập Khẩu hoặc thuế đặc thù nào.' }}
          columns={[
            { title: 'Số tờ khai', dataIndex: 'declarationNo', key: 'declarationNo', width: 145 },
            {
              title: 'Loại hình',
              dataIndex: 'direction',
              key: 'direction',
              width: 115,
              render: (v: string) => (
                <Tag color={v === 'import' ? 'processing' : v === 'export' ? 'success' : 'warning'}>
                  {v === 'export' ? 'Xuất khẩu' : v === 'resource' ? 'Tài nguyên' : 'Nhập khẩu'}
                </Tag>
              ),
            },
            { title: 'Ngày', dataIndex: 'voucherDate', key: 'voucherDate', width: 110 },
            { title: 'Đối tác', dataIndex: 'partnerName', key: 'partnerName' },
            { title: 'Trị giá CIF', dataIndex: 'cifVnd', key: 'cifVnd', width: 135, render: (v: number) => fmtVnd(v) },
            { title: 'Tổng thuế', dataIndex: 'totalTaxesVnd', key: 'totalTaxesVnd', width: 135, render: (v: number) => fmtVnd(v) },
            { title: 'Giá trị kho', dataIndex: 'inventoryValueVnd', key: 'inventoryValueVnd', width: 140, render: (v: number) => fmtVnd(v) },
            { title: 'Sổ Cái', dataIndex: 'glVoucherCode', key: 'glVoucherCode', width: 150, render: (v: string) => (v ? <Tag color="success">{v}</Tag> : <Tag>Chưa ghi</Tag>) },
          ]}
        />
      </div>
    </div>
  );
};
