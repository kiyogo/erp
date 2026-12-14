import React, { useCallback, useEffect, useState } from 'react';
import { CalculatorOutlined, CheckCircleOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';

interface OutputRow {
  id: string;
  code: string;
  name: string;
  completedQty: number;
  weightOrRatio: number;
}

const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;

export const CostingSixMethodsPanel: React.FC = () => {
  const [methods, setMethods] = useState<Array<{ key: string; label: string }>>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const [method, setMethod] = useState('simple');
  const [periodDate, setPeriodDate] = useState(todayIso);
  const [periodName, setPeriodName] = useState(`Kỳ tính giá thành tháng ${todayIso().slice(5, 7)}/${todayIso().slice(0, 4)}`);
  const [openingWipVnd, setOpeningWipVnd] = useState(0);
  const [directMaterialVnd, setDirectMaterialVnd] = useState(0);
  const [directLaborVnd, setDirectLaborVnd] = useState(0);
  const [overheadVnd, setOverheadVnd] = useState(0);
  const [closingWipVnd, setClosingWipVnd] = useState(0);
  const [scrapRecoveryVnd, setScrapRecoveryVnd] = useState(0);
  const [abnormalWasteVnd, setAbnormalWasteVnd] = useState(0);
  const [postToLedger, setPostToLedger] = useState(true);
  const [outputs, setOutputs] = useState<OutputRow[]>([
    { id: crypto.randomUUID(), code: 'TP-001', name: 'Thành phẩm hoàn thành', completedQty: 1, weightOrRatio: 1 },
  ]);
  const [calcPreview, setCalcPreview] = useState<any | null>(null);
  const [working, setWorking] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await generalLedgerApi.listSixMethodCosting();
      setMethods(Array.isArray(data.methods) ? data.methods : []);
      setRuns(Array.isArray(data.runs) ? data.runs : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được dữ liệu tính giá thành 6 phương pháp.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const buildPayload = () => ({
    method,
    periodDate,
    periodName: periodName.trim() || `Kỳ tính giá thành ${periodDate}`,
    openingWipVnd: Number(openingWipVnd || 0),
    directMaterialVnd: Number(directMaterialVnd || 0),
    directLaborVnd: Number(directLaborVnd || 0),
    overheadVnd: Number(overheadVnd || 0),
    closingWipVnd: Number(closingWipVnd || 0),
    scrapRecoveryVnd: Number(scrapRecoveryVnd || 0),
    abnormalWasteVnd: Number(abnormalWasteVnd || 0),
    postToLedger,
    outputs: outputs.map((o) => ({
      code: o.code,
      name: o.name,
      completedQty: Number(o.completedQty || 0),
      weightOrRatio: Number(o.weightOrRatio || 1),
    })),
  });

  const handleCalculate = async () => {
    setWorking(true);
    try {
      const { data } = await generalLedgerApi.calculateSixMethodCosting(buildPayload());
      setCalcPreview(data);
      message.success('Đã tính thử phân bổ giá thành theo phương pháp đã chọn.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tính được giá thành.');
    } finally {
      setWorking(false);
    }
  };

  const handleSaveAndPost = async () => {
    setWorking(true);
    try {
      const { data } = await generalLedgerApi.saveAndPostSixMethodCosting(buildPayload());
      setCalcPreview(data.item);
      message.success(
        `Đã lưu kỳ tính giá thành ${data.item?.code || ''}${data.glRecord ? ` và ghi Sổ Cái ${data.glRecord.voucherCode}` : ''}.`,
      );
      await loadData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được kỳ tính giá thành.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <div style={{ padding: '14px 10px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Alert
        type="info"
        showIcon
        message="Hệ thống Tính Giá thành Sản xuất, Công trình, Đơn hàng và Hợp đồng (Đủ 6 phương pháp chuẩn Thông tư 200 và 133)"
        description="Hỗ trợ đầy đủ 6 phương pháp: Giản đơn, Hệ số và Tỷ lệ, Phân bước, Công trình và Dự án, Đơn đặt hàng, Hợp đồng. Tự động phân bổ chính xác tuyệt đối đến từng đồng VND (không lệch làm tròn) và kết chuyển TK 154 sang TK 155 hoặc TK 632."
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Phương pháp tính giá thành</div>
          <Select
            value={method}
            style={{ width: '100%' }}
            onChange={(v: any) => setMethod(String(v))}
            options={
              methods.length
                ? methods.map((m) => ({ value: m.key, label: m.label }))
                : [
                    { value: 'simple', label: '1. Sản xuất liên tục - Giản đơn' },
                    { value: 'ratio', label: '2. Sản xuất liên tục - Hệ số và Tỷ lệ' },
                    { value: 'process_stage', label: '3. Sản xuất liên tục - Phân bước' },
                    { value: 'project', label: '4. Giá thành Công trình và Dự án' },
                    { value: 'order', label: '5. Giá thành Đơn đặt hàng' },
                    { value: 'contract', label: '6. Giá thành Hợp đồng' },
                  ]
            }
          />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tên kỳ tính giá thành</div>
          <Input value={periodName} onChange={(e: any) => setPeriodName(e.target.value)} placeholder="Kỳ tính giá thành tháng 12/2026" />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Ngày hạch toán</div>
          <Input type="date" value={periodDate} onChange={(e: any) => setPeriodDate(e.target.value)} />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Dở dang đầu kỳ TK 154 (VND)</div>
          <Input type="number" min={0} value={openingWipVnd} onChange={(e: any) => setOpeningWipVnd(Number(e.target.value) || 0)} />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>NVL trực tiếp TK 621 (VND)</div>
          <Input type="number" min={0} value={directMaterialVnd} onChange={(e: any) => setDirectMaterialVnd(Number(e.target.value) || 0)} />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Nhân công trực tiếp TK 622 (VND)</div>
          <Input type="number" min={0} value={directLaborVnd} onChange={(e: any) => setDirectLaborVnd(Number(e.target.value) || 0)} />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Sản xuất chung TK 627 (VND)</div>
          <Input type="number" min={0} value={overheadVnd} onChange={(e: any) => setOverheadVnd(Number(e.target.value) || 0)} />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Dở dang cuối kỳ TK 154 (VND)</div>
          <Input type="number" min={0} value={closingWipVnd} onChange={(e: any) => setClosingWipVnd(Number(e.target.value) || 0)} />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Phế liệu thu hồi TK 152 (VND)</div>
          <Input type="number" min={0} value={scrapRecoveryVnd} onChange={(e: any) => setScrapRecoveryVnd(Number(e.target.value) || 0)} />
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tổn thất bất thường TK 632 (VND)</div>
          <Input type="number" min={0} value={abnormalWasteVnd} onChange={(e: any) => setAbnormalWasteVnd(Number(e.target.value) || 0)} />
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)' }}>Danh sách Thành phẩm, Công trình, Đơn hàng hoặc Hợp đồng nghiệm thu</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Checkbox checked={postToLedger} onChange={(e: any) => setPostToLedger(Boolean(e.target.checked))}>
            Tự động kết chuyển vào Sổ Cái (Nợ 155 hoặc 632 / Có 154)
          </Checkbox>
          <Button
            icon={<PlusOutlined />}
            onClick={() =>
              setOutputs((prev) => [
                ...prev,
                { id: crypto.randomUUID(), code: `TP-00${prev.length + 1}`, name: '', completedQty: 1, weightOrRatio: 1 },
              ])
            }
          >
            Thêm thành phẩm
          </Button>
          <Button icon={<CalculatorOutlined />} loading={working} onClick={() => void handleCalculate()}>
            Tính thử giá thành
          </Button>
          <Button
            type="primary"
            icon={<CheckCircleOutlined />}
            loading={working}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => void handleSaveAndPost()}
          >
            Lưu kỳ và Ghi Sổ Cái
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          rowKey="id"
          dataSource={outputs}
          pagination={false}
          columns={[
            {
              title: 'Mã đối tượng',
              key: 'code',
              width: 150,
              render: (_: unknown, row: OutputRow) => (
                <Input value={row.code} placeholder="TP-001" onChange={(e: any) => setOutputs((p) => p.map((it) => (it.id === row.id ? { ...it, code: e.target.value } : it)))} />
              ),
            },
            {
              title: 'Tên thành phẩm, công trình, đơn hàng',
              key: 'name',
              render: (_: unknown, row: OutputRow) => (
                <Input value={row.name} placeholder="Tên thành phẩm hoặc hạng mục nghiệm thu" onChange={(e: any) => setOutputs((p) => p.map((it) => (it.id === row.id ? { ...it, name: e.target.value } : it)))} />
              ),
            },
            {
              title: 'Số lượng hoàn thành',
              key: 'completedQty',
              width: 170,
              render: (_: unknown, row: OutputRow) => (
                <Input type="number" min={0} value={row.completedQty} onChange={(e: any) => setOutputs((p) => p.map((it) => (it.id === row.id ? { ...it, completedQty: Math.max(0, Number(e.target.value) || 0) } : it)))} />
              ),
            },
            {
              title: 'Hệ số hoặc Tỷ lệ',
              key: 'weightOrRatio',
              width: 160,
              render: (_: unknown, row: OutputRow) => (
                <Input type="number" min={0} step={0.1} value={row.weightOrRatio} onChange={(e: any) => setOutputs((p) => p.map((it) => (it.id === row.id ? { ...it, weightOrRatio: Math.max(0.01, Number(e.target.value) || 1) } : it)))} />
              ),
            },
            {
              title: '',
              key: 'del',
              width: 54,
              render: (_: unknown, row: OutputRow) => (
                <Button danger icon={<DeleteOutlined />} disabled={outputs.length <= 1} onClick={() => setOutputs((p) => p.filter((it) => it.id !== row.id))} />
              ),
            },
          ]}
        />
      </div>

      {calcPreview && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng chi phí phát sinh trong kỳ</div>
              <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{fmtVnd(calcPreview.totalIncurredVnd || 0)}</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng giá thành thành phẩm (Nợ {calcPreview.targetDebitAccount || '155'} / Có 154)</div>
              <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{fmtVnd(calcPreview.totalFinishedCostVnd || 0)}</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Chi phí dở dang cuối kỳ TK 154</div>
              <div style={{ fontSize: 20, color: '#D97706', marginTop: 4 }}>{fmtVnd(calcPreview.closingWipVnd || 0)}</div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Bảng phân bổ giá thành đơn vị chi tiết</div>
            <ExportMenuButton
              fileName={`Bang_tinh_gia_thanh_${periodDate}`}
              title={`Bảng tính giá thành (${periodName})`}
              disabled={!calcPreview.allocations?.length}
              getMatrix={() => ({
                headers: ['Mã đối tượng', 'Tên thành phẩm', 'SL hoàn thành', 'Hệ số', 'Tổng giá thành phân bổ (VND)', 'Giá thành đơn vị (VND)'],
                rows: (calcPreview.allocations || []).map((a: any) => [a.code, a.name, a.completedQty, a.weightOrRatio, a.allocatedCostVnd, a.unitCostVnd]),
              })}
            />
          </div>

          <div className="transparent-table-card">
            <KTable
              enableExport={false}
              rowKey={(r: any, idx?: number) => `${r.code}-${idx ?? 0}`}
              dataSource={calcPreview.allocations || []}
              pagination={false}
              columns={[
                { title: 'Mã', dataIndex: 'code', key: 'code', width: 120 },
                { title: 'Tên thành phẩm / Công trình', dataIndex: 'name', key: 'name' },
                { title: 'SL hoàn thành', dataIndex: 'completedQty', key: 'qty', width: 130 },
                { title: 'Hệ số', dataIndex: 'weightOrRatio', key: 'ratio', width: 100 },
                { title: 'Giá thành phân bổ (VND)', dataIndex: 'allocatedCostVnd', key: 'cost', width: 180, render: (v: number) => fmtVnd(v) },
                { title: 'Giá thành đơn vị (VND)', dataIndex: 'unitCostVnd', key: 'unit', width: 170, render: (v: number) => fmtVnd(v) },
              ]}
            />
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
        <div style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)' }}>Lịch sử các kỳ tính giá thành đã lưu</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>Tải lại</Button>
          <ExportMenuButton
            fileName="Lich_su_ky_tinh_gia_thanh_6_PP"
            title="Lịch sử kỳ tính giá thành 6 phương pháp"
            disabled={!runs.length}
            getMatrix={() => ({
              headers: ['Mã kỳ', 'Ngày tính', 'Tên kỳ', 'Phương pháp', 'Chi phí phát sinh', 'Tổng giá thành', 'TK kết chuyển', 'Số CT Sổ Cái'],
              rows: runs.map((r) => [r.code, r.periodDate, r.periodName, r.methodLabel, r.totalIncurredVnd, r.totalFinishedCostVnd, r.targetDebitAccount, r.glVoucherCode || '']),
            })}
          />
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          rowKey="key"
          loading={loading}
          dataSource={runs}
          pagination={{ pageSize: 8 }}
          locale={{ emptyText: 'Chưa có kỳ tính giá thành nào được lưu.' }}
          columns={[
            { title: 'Mã kỳ', dataIndex: 'code', key: 'code', width: 150 },
            { title: 'Ngày tính', dataIndex: 'periodDate', key: 'periodDate', width: 115 },
            { title: 'Tên kỳ', dataIndex: 'periodName', key: 'periodName' },
            { title: 'Phương pháp', dataIndex: 'methodLabel', key: 'methodLabel', width: 220 },
            { title: 'Tổng giá thành', dataIndex: 'totalFinishedCostVnd', key: 'totalFinishedCostVnd', width: 155, render: (v: number) => fmtVnd(v) },
            {
              title: 'Kết chuyển GL',
              key: 'gl',
              width: 170,
              render: (_: unknown, r: any) =>
                r.glVoucherCode ? <Tag color="success">{r.glVoucherCode} (Nợ {r.targetDebitAccount})</Tag> : <Tag>Chưa ghi sổ</Tag>,
            },
          ]}
        />
      </div>
    </div>
  );
};
