import { CoaAccountSelect } from './FinanceMasterSelects';
import React, { useEffect, useState } from 'react';
import { DeleteOutlined, DownloadOutlined, EditOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Button, Card, DatePicker, Form, Input, Modal, Segmented, Select, Switch, Tag, message } from '../../custom-ui';
import { generalLedgerApi } from '../../api/endpoints';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';

interface AccountingCodesAndDimensionsPanelProps {
  mode: 'codes' | 'entrySettings';
}

const fmtVnd = (n: number) => `${Math.round(Number(n || 0)).toLocaleString('vi-VN')} ₫`;

const VOUCHER_TYPE_OPTIONS = [
  { value: 'PT', label: 'PT - Phiếu thu' },
  { value: 'PC', label: 'PC - Phiếu chi' },
  { value: 'BC', label: 'BC - Báo có ngân hàng' },
  { value: 'BN', label: 'BN - Báo nợ ngân hàng' },
  { value: 'PK', label: 'PK - Chứng từ nghiệp vụ khác' },
  { value: 'BH', label: 'BH - Bán hàng' },
  { value: 'MH', label: 'MH - Mua hàng' },
];

export const AccountingCodesAndDimensionsPanel: React.FC<AccountingCodesAndDimensionsPanelProps> = ({ mode }) => {
  const [codeTab, setCodeTab] = useState<'tx' | 'stat' | 'rules' | 'pnl'>('tx');
  const [loading, setLoading] = useState(false);

  // Transaction codes
  const [txCodes, setTxCodes] = useState<any[]>([]);
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<any | null>(null);
  const [txForm] = Form.useForm();
  const [savingTx, setSavingTx] = useState(false);

  // Stat codes 5 dimensions
  const [dimensions, setDimensions] = useState<Array<{ key: string; label: string }>>([]);
  const [activeDim, setActiveDim] = useState('department');
  const [statCodes, setStatCodes] = useState<any[]>([]);
  const [statModalOpen, setStatModalOpen] = useState(false);
  const [editingStat, setEditingStat] = useState<any | null>(null);
  const [statForm] = Form.useForm();
  const [savingStat, setSavingStat] = useState(false);

  // Stat code rules
  const [statRules, setStatRules] = useState<any[]>([]);
  const [savingRules, setSavingRules] = useState(false);

  // Dimension P&L
  const [pnlDim, setPnlDim] = useState('department');
  const [pnlFrom, setPnlFrom] = useState(() => `${new Date().getFullYear()}-01-01`);
  const [pnlTo, setPnlTo] = useState(() => `${new Date().getFullYear()}-12-31`);
  const [pnlReport, setPnlReport] = useState<{ totals: { revenue: number; expense: number; profit: number }; rows: any[] } | null>(null);
  const [pnlLoading, setPnlLoading] = useState(false);

  // Entry settings
  const [entrySettings, setEntrySettings] = useState<any | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadCodesData = async () => {
    setLoading(true);
    try {
      const [txRes, statRes, rulesRes] = await Promise.all([
        generalLedgerApi.listTransactionCodes(),
        generalLedgerApi.listStatCodes(),
        generalLedgerApi.getStatCodeRules(),
      ]);
      setTxCodes(txRes.data.items || []);
      setDimensions(statRes.data.dimensions || []);
      setStatCodes(statRes.data.items || []);
      setStatRules(rulesRes.data.rules || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh mục mã giao dịch và mã thống kê.');
    } finally {
      setLoading(false);
    }
  };

  const loadDimensionPnl = async (dim = pnlDim, from = pnlFrom, to = pnlTo) => {
    setPnlLoading(true);
    try {
      const { data } = await generalLedgerApi.getDimensionProfitLoss({ dimension: dim, from, to });
      setPnlReport({ totals: data.totals, rows: data.rows || [] });
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được báo cáo lãi lỗ theo chiều thống kê.');
    } finally {
      setPnlLoading(false);
    }
  };

  const loadEntrySettings = async () => {
    setLoading(true);
    try {
      const { data } = await generalLedgerApi.getEntrySettings();
      setEntrySettings(data.settings);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được cài đặt nhập liệu.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'codes') {
      void loadCodesData();
      void loadDimensionPnl();
    } else {
      void loadEntrySettings();
    }
  }, [mode]);

  const handleSaveTx = async (values: any) => {
    setSavingTx(true);
    try {
      const payload = {
        code: String(values.code || '').trim().toUpperCase(),
        name: String(values.name || '').trim(),
        voucherTypes: Array.isArray(values.voucherTypes) && values.voucherTypes.length ? values.voucherTypes : ['PT', 'PC', 'BC', 'BN', 'PK'],
        debitAccount: String(values.debitAccount || '').trim(),
        creditAccount: String(values.creditAccount || '').trim(),
        costItemCode: String(values.costItemCode || '').trim(),
        description: String(values.description || '').trim(),
        quickPick: values.quickPick !== false,
        active: values.active !== false,
      };
      if (editingTx) {
        const { data } = await generalLedgerApi.updateTransactionCode(editingTx.code, payload);
        setTxCodes(data.items || []);
        message.success(`Đã cập nhật mã giao dịch ${editingTx.code}.`);
      } else {
        const { data } = await generalLedgerApi.createTransactionCode(payload);
        setTxCodes(data.items || []);
        message.success(`Đã tạo mã giao dịch ${payload.code}.`);
      }
      setTxModalOpen(false);
      setEditingTx(null);
      txForm.resetFields();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu mã giao dịch.');
    } finally {
      setSavingTx(false);
    }
  };

  const handleDeleteTx = async (code: string) => {
    try {
      const { data } = await generalLedgerApi.deleteTransactionCode(code);
      setTxCodes(data.items || []);
      message.success(`Đã xóa mã giao dịch ${code}.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể xóa mã giao dịch.');
    }
  };

  const handleSaveStat = async (values: any) => {
    setSavingStat(true);
    try {
      const payload = {
        dimension: values.dimension || activeDim,
        code: String(values.code || '').trim().toUpperCase(),
        name: String(values.name || '').trim(),
        parentCode: String(values.parentCode || '').trim(),
        note: String(values.note || '').trim(),
        active: values.active !== false,
      };
      if (editingStat) {
        const { data } = await generalLedgerApi.updateStatCode(editingStat.id, payload);
        setStatCodes(data.items || []);
        message.success(`Đã cập nhật mã thống kê ${editingStat.code}.`);
      } else {
        const { data } = await generalLedgerApi.createStatCode(payload);
        setStatCodes(data.items || []);
        message.success(`Đã thêm mã thống kê ${payload.code}.`);
      }
      setStatModalOpen(false);
      setEditingStat(null);
      statForm.resetFields();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu mã thống kê.');
    } finally {
      setSavingStat(false);
    }
  };

  const handleDeleteStat = async (id: string) => {
    try {
      const { data } = await generalLedgerApi.deleteStatCode(id);
      setStatCodes(data.items || []);
      message.success('Đã xóa mã thống kê.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể xóa mã thống kê.');
    }
  };

  const handleSaveStatRules = async () => {
    setSavingRules(true);
    try {
      const { data } = await generalLedgerApi.saveStatCodeRules(statRules);
      setStatRules(data.rules || []);
      message.success('Đã lưu quy tắc kiểm soát mã thống kê theo tài khoản.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu quy tắc.');
    } finally {
      setSavingRules(false);
    }
  };

  const handleSaveEntrySettings = async () => {
    if (!entrySettings) return;
    setSavingSettings(true);
    try {
      const { data } = await generalLedgerApi.saveEntrySettings(entrySettings);
      setEntrySettings(data.settings);
      message.success('Đã lưu cài đặt nhập liệu, số lẻ, kho và chính sách chứng từ.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu cài đặt nhập liệu.');
    } finally {
      setSavingSettings(false);
    }
  };

  const exportDimensionPnl = () => {
    if (!pnlReport) return;
    const dimLabel = dimensions.find((d) => d.key === pnlDim)?.label || pnlDim;
    const headers = ['Mã thống kê', 'Tên đối tượng phân tích', 'Doanh thu', 'Chi phí', 'Lãi lỗ ròng', 'Số dòng bút toán'];
    const rows: (string | number)[][] = (pnlReport.rows || []).map((r) => [r.code, r.name, r.revenue, r.expense, r.profit, r.entryCount]);
    rows.push(['TONG', `Tổng cộng (${dimLabel})`, pnlReport.totals.revenue, pnlReport.totals.expense, pnlReport.totals.profit, '']);
    const blob = generateValidXlsxBlob([headers, ...rows]);
    downloadFile(`Lai_lo_theo_chieu_${pnlDim}_${pnlFrom}_${pnlTo}.xlsx`, blob);
  };

  if (mode === 'entrySettings') {
    if (!entrySettings) {
      return (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>{loading ? 'Đang tải cài đặt...' : 'Chưa tải được cài đặt nhập liệu.'}</span>
          <Button icon={<ReloadOutlined />} onClick={() => void loadEntrySettings()}>Tải lại</Button>
        </div>
      );
    }

    const patch = (key: string, value: any) => setEntrySettings((prev: any) => ({ ...prev, [key]: value }));

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            Thiết lập hành vi phím Enter, chữ số thập phân, làm tròn tiền tệ, kiểm soát kho, bảo mật TK 334, khấu hao TSCĐ và chính sách xóa chứng từ.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadEntrySettings()}>Tải lại</Button>
            <Button type="primary" icon={<SaveOutlined />} loading={savingSettings} onClick={() => void handleSaveEntrySettings()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu toàn bộ cài đặt
            </Button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 14 }}>
          <Card title="1. Điều hướng nhập liệu và Số lẻ, Làm tròn" style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13 }}>Phím Enter tự chuyển sang ô kế tiếp</span>
                <Switch checked={Boolean(entrySettings.enterMovesNext)} onChange={(v) => patch('enterMovesNext', v)} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13 }}>Enter chỉ dừng tại các ô bắt buộc</span>
                <Switch checked={Boolean(entrySettings.stopOnlyAtRequired)} onChange={(v) => patch('stopOnlyAtRequired', v)} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Số lẻ số lượng</div>
                  <Select value={entrySettings.quantityScale} onChange={(v) => patch('quantityScale', v)} options={[0, 1, 2, 3, 4].map((n) => ({ value: n, label: `${n} chữ số` }))} style={{ width: '100%' }} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Số lẻ đơn giá</div>
                  <Select value={entrySettings.priceScale} onChange={(v) => patch('priceScale', v)} options={[0, 1, 2, 3, 4].map((n) => ({ value: n, label: `${n} chữ số` }))} style={{ width: '100%' }} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Số lẻ thành tiền VND</div>
                  <Select value={entrySettings.moneyScale} onChange={(v) => patch('moneyScale', v)} options={[0, 1, 2].map((n) => ({ value: n, label: `${n} chữ số` }))} style={{ width: '100%' }} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Số lẻ ngoại tệ</div>
                  <Select value={entrySettings.foreignScale} onChange={(v) => patch('foreignScale', v)} options={[0, 1, 2, 3, 4].map((n) => ({ value: n, label: `${n} chữ số` }))} style={{ width: '100%' }} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Quy tắc làm tròn</div>
                  <Select
                    value={entrySettings.roundingMode}
                    onChange={(v) => patch('roundingMode', v)}
                    options={[
                      { value: 'half_up', label: 'Làm tròn chuẩn (Half-Up)' },
                      { value: 'half_even', label: 'Làm tròn kế toán (Half-Even)' },
                    ]}
                    style={{ width: '100%' }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Lưu chuyển tiền tệ B03</div>
                  <Select
                    value={entrySettings.cashFlowMethod}
                    onChange={(v) => patch('cashFlowMethod', v)}
                    options={[
                      { value: 'direct', label: 'Phương pháp trực tiếp' },
                      { value: 'indirect', label: 'Phương pháp gián tiếp' },
                    ]}
                    style={{ width: '100%' }}
                  />
                </div>
              </div>
            </div>
          </Card>

          <Card title="2. Kiểm soát Kho, Lô hạn, Serial và Hàng đang đi đường" style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Chính sách khi xuất vượt tồn kho</div>
                <Select
                  value={entrySettings.negativeStockPolicy}
                  onChange={(v) => patch('negativeStockPolicy', v)}
                  options={[
                    { value: 'block', label: 'Chặn tuyệt đối không cho xuất âm' },
                    { value: 'warn', label: 'Cảnh báo nhưng vẫn cho lưu' },
                    { value: 'allow', label: 'Cho phép xuất âm kho' },
                  ]}
                  style={{ width: '100%' }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13 }}>Theo dõi Lô và Hạn sử dụng</span>
                <Switch checked={Boolean(entrySettings.enableLotExpiry)} onChange={(v) => patch('enableLotExpiry', v)} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13 }}>Theo dõi số Serial, IMEI từng đơn vị</span>
                <Switch checked={Boolean(entrySettings.enableSerialImei)} onChange={(v) => patch('enableSerialImei', v)} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13 }}>Gợi ý xuất kho theo lô cận hạn trước (FEFO)</span>
                <Switch checked={Boolean(entrySettings.fefoSuggestion)} onChange={(v) => patch('fefoSuggestion', v)} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Cảnh báo cận hạn trước (ngày)</div>
                  <Input type="number" min={1} max={365} value={entrySettings.nearExpiryWarningDays} onChange={(e) => patch('nearExpiryWarningDays', Number(e.target.value) || 30)} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Cảnh báo hàng đang đi đường quá (ngày)</div>
                  <Input type="number" min={1} max={365} value={entrySettings.goodsInTransitWarnDays} onChange={(e) => patch('goodsInTransitWarnDays', Number(e.target.value) || 15)} />
                </div>
              </div>
            </div>
          </Card>

          <Card title="3. Quỹ tiền, Ngoại tệ, Bảo mật lương 334 và TSCĐ" style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13 }}>Mở nhiều quỹ tiền mặt theo chi nhánh</span>
                <Switch checked={Boolean(entrySettings.multiCashFunds)} onChange={(v) => patch('multiCashFunds', v)} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13 }}>Sử dụng đa ngoại tệ và đánh giá tỷ giá cuối kỳ</span>
                <Switch checked={Boolean(entrySettings.useForeignCurrency)} onChange={(v) => patch('useForeignCurrency', v)} />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Chế độ bảo mật hạch toán lương trên TK 334</div>
                <Select
                  value={entrySettings.payroll334PrivacyMode}
                  onChange={(v) => patch('payroll334PrivacyMode', v)}
                  options={[
                    { value: 'aggregated', label: 'Hạch toán tổng hợp toàn doanh nghiệp (che lương cá nhân trên Sổ cái)' },
                    { value: 'per_employee', label: 'Hạch toán chi tiết từng nhân viên trên TK 334' },
                  ]}
                  style={{ width: '100%' }}
                />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tính khấu hao TSCĐ tháng đầu và tháng cuối</div>
                <Select
                  value={entrySettings.faFirstLastMonthMode}
                  onChange={(v) => patch('faFirstLastMonthMode', v)}
                  options={[
                    { value: 'prorated_days', label: 'Tính theo số ngày sử dụng thực tế trong tháng' },
                    { value: 'full_month', label: 'Tính tròn tháng từ tháng ghi tăng' },
                  ]}
                  style={{ width: '100%' }}
                />
              </div>
            </div>
          </Card>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>4. Chính sách xóa chứng từ theo từng nhóm nghiệp vụ</div>
          <div className="transparent-table-card">
          <KTable
            rowKey="group"
            dataSource={entrySettings.deletionPolicies || []}
            columns={[
              { title: 'Nhóm chứng từ', dataIndex: 'group', key: 'group' },
              { title: 'Các loại chứng từ áp dụng', dataIndex: 'types', key: 'types' },
              {
                title: 'Cho phép xóa vào Thùng rác',
                key: 'allowDelete',
                width: 210,
                render: (_: any, row: any, idx: number) => (
                  <Switch
                    checked={Boolean(row.allowDelete)}
                    onChange={(checked) => {
                      const next = (entrySettings.deletionPolicies || []).map((p: any, i: number) => (i === idx ? { ...p, allowDelete: checked } : p));
                      patch('deletionPolicies', next);
                    }}
                  />
                ),
              },
              {
                title: 'Mức xác nhận khi xóa',
                key: 'confirmMode',
                width: 240,
                render: (_: any, row: any, idx: number) => (
                  <Select
                    value={row.confirmMode}
                    onChange={(val) => {
                      const next = (entrySettings.deletionPolicies || []).map((p: any, i: number) => (i === idx ? { ...p, confirmMode: val } : p));
                      patch('deletionPolicies', next);
                    }}
                    options={[
                      { value: 'reason_required', label: 'Bắt buộc nhập lý do xóa' },
                      { value: 'double_confirm', label: 'Xác nhận 2 bước và ghi dấu vết' },
                    ]}
                    style={{ width: '100%' }}
                  />
                ),
              },
            ]}
            pagination={false}
            disableCache
          />
          </div>
        </div>
      </div>
    );
  }

  const filteredStatCodes = statCodes.filter((s) => s.dimension === activeDim);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Segmented
        value={codeTab}
        onChange={(v: any) => setCodeTab(v)}
        options={[
          { value: 'tx', label: 'Mã giao dịch định khoản sẵn' },
          { value: 'stat', label: 'Mã thống kê 5 chiều' },
          { value: 'rules', label: 'Quy tắc bắt buộc theo TK' },
          { value: 'pnl', label: 'Báo cáo Lãi lỗ theo chiều' },
        ]}
      />

      {codeTab === 'tx' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
              Khai báo sẵn cặp tài khoản Nợ, Có và diễn giải mẫu để chọn nhanh khi lập phiếu thu, chi, báo có, báo nợ và chứng từ nghiệp vụ khác.
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadCodesData()}>Tải lại</Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => {
                  setEditingTx(null);
                  txForm.resetFields();
                  txForm.setFieldsValue({ voucherTypes: ['PT', 'PC', 'BC', 'BN', 'PK'], quickPick: true, active: true });
                  setTxModalOpen(true);
                }}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Thêm mã giao dịch
              </Button>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              rowKey="code"
              dataSource={txCodes}
              columns={[
                { title: 'Mã giao dịch', dataIndex: 'code', key: 'code', width: 130, render: (v: string) => <Tag color="processing">{v}</Tag> },
                { title: 'Tên nghiệp vụ', dataIndex: 'name', key: 'name' },
                { title: 'TK Nợ mặc định', dataIndex: 'debitAccount', key: 'debitAccount', width: 130 },
                { title: 'TK Có mặc định', dataIndex: 'creditAccount', key: 'creditAccount', width: 130 },
                {
                  title: 'Áp dụng cho CT',
                  dataIndex: 'voucherTypes',
                  key: 'voucherTypes',
                  width: 190,
                  render: (arr: string[]) => (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {(arr || []).map((t) => <Tag key={t}>{t}</Tag>)}
                    </div>
                  ),
                },
                { title: 'Chọn nhanh', dataIndex: 'quickPick', key: 'quickPick', width: 110, render: (v: boolean) => <Tag color={v ? 'success' : 'default'}>{v ? 'Hiện nhanh' : 'Ẩn'}</Tag> },
                {
                  title: 'Thao tác',
                  key: 'actions',
                  width: 100,
                  render: (_: any, row: any) => (
                    <div style={{ display: 'flex', gap: 4 }}>
                      <Button
                        className="ant-btn-square-icon"
                        icon={<EditOutlined />}
                        aria-label={`Sửa mã ${row.code}`}
                        onClick={() => {
                          setEditingTx(row);
                          txForm.setFieldsValue(row);
                          setTxModalOpen(true);
                        }}
                      />
                      <Button
                        className="ant-btn-square-icon"
                        icon={<DeleteOutlined />}
                        aria-label={`Xóa mã ${row.code}`}
                        onClick={() => void handleDeleteTx(row.code)}
                      />
                    </div>
                  ),
                },
              ]}
              pagination={{ pageSize: 12, showSizeChanger: true }}
              disableCache
            />
          </div>
        </div>
      )}

      {codeTab === 'stat' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <Segmented
              value={activeDim}
              onChange={(v: any) => setActiveDim(v)}
              options={(dimensions.length ? dimensions : [
                { key: 'department', label: 'Bộ phận' },
                { key: 'project', label: 'Công trình và dự án' },
                { key: 'contract', label: 'Hợp đồng' },
                { key: 'production_order', label: 'Lệnh sản xuất' },
                { key: 'cost_item', label: 'Khoản mục chi phí' },
              ]).map((d) => ({ value: d.key, label: d.label }))}
            />
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingStat(null);
                statForm.resetFields();
                statForm.setFieldsValue({ dimension: activeDim, active: true });
                setStatModalOpen(true);
              }}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Thêm mã thống kê
            </Button>
          </div>

          <div className="transparent-table-card">
            <KTable
              rowKey="id"
              dataSource={filteredStatCodes}
              columns={[
                { title: 'Mã thống kê', dataIndex: 'code', key: 'code', width: 150, render: (v: string) => <Tag color="processing">{v}</Tag> },
                { title: 'Tên đối tượng quản trị', dataIndex: 'name', key: 'name' },
                { title: 'Mã cha', dataIndex: 'parentCode', key: 'parentCode', width: 120, render: (v: string) => v || '-' },
                { title: 'Ghi chú', dataIndex: 'note', key: 'note' },
                { title: 'Trạng thái', dataIndex: 'active', key: 'active', width: 120, render: (v: boolean) => <Tag color={v ? 'success' : 'default'}>{v ? 'Đang dùng' : 'Ngừng dùng'}</Tag> },
                {
                  title: 'Thao tác',
                  key: 'actions',
                  width: 100,
                  render: (_: any, row: any) => (
                    <div style={{ display: 'flex', gap: 4 }}>
                      <Button
                        className="ant-btn-square-icon"
                        icon={<EditOutlined />}
                        aria-label={`Sửa mã thống kê ${row.code}`}
                        onClick={() => {
                          setEditingStat(row);
                          statForm.setFieldsValue(row);
                          setStatModalOpen(true);
                        }}
                      />
                      <Button
                        className="ant-btn-square-icon"
                        icon={<DeleteOutlined />}
                        aria-label={`Xóa mã thống kê ${row.code}`}
                        onClick={() => void handleDeleteStat(row.id)}
                      />
                    </div>
                  ),
                },
              ]}
              pagination={{ pageSize: 12, showSizeChanger: true }}
              disableCache
            />
            {filteredStatCodes.length === 0 && (
              <div style={{ padding: '10px 4px', fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                Chưa có mã thống kê nào trong chiều này. Nhấn Thêm mã thống kê để tạo danh mục theo dõi lãi lỗ quản trị.
              </div>
            )}
          </div>
        </div>
      )}

      {codeTab === 'rules' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
              Cấu hình kiểm soát khi hạch toán vào các tài khoản chi phí hoặc giá thành: cảnh báo mềm hoặc chặn ghi sổ nếu thiếu mã thống kê.
            </span>
            <Button type="primary" icon={<SaveOutlined />} loading={savingRules} onClick={() => void handleSaveStatRules()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu quy tắc kiểm soát
            </Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="dimension"
              dataSource={statRules}
              columns={[
                { title: 'Chiều thống kê', dataIndex: 'label', key: 'label', width: 180 },
                {
                  title: 'Kích hoạt',
                  key: 'enabled',
                  width: 100,
                  render: (_: any, row: any, idx: number) => (
                    <Switch
                      checked={Boolean(row.enabled)}
                      onChange={(checked) => setStatRules((prev) => prev.map((r, i) => (i === idx ? { ...r, enabled: checked } : r)))}
                    />
                  ),
                },
                {
                  title: 'Đầu tài khoản yêu cầu gắn mã',
                  key: 'requiredAccounts',
                  width: 280,
                  render: (_: any, row: any, idx: number) => (
                    <CoaAccountSelect
                      multiple
                      leafOnly={false}
                      value={Array.isArray(row.requiredAccounts) ? row.requiredAccounts : String(row.requiredAccounts || '').split(',').map((s) => s.trim()).filter(Boolean)}
                      placeholder="Chọn tài khoản (VD: 641, 642, 154)"
                      onChange={(list) => {
                        setStatRules((prev) => prev.map((r, i) => (i === idx ? { ...r, requiredAccounts: Array.isArray(list) ? list : [] } : r)));
                      }}
                    />
                  ),
                },
                {
                  title: 'Xử lý khi bỏ trống',
                  key: 'onMissing',
                  width: 210,
                  render: (_: any, row: any, idx: number) => (
                    <Select
                      value={row.onMissing}
                      onChange={(val) => setStatRules((prev) => prev.map((r, i) => (i === idx ? { ...r, onMissing: val } : r)))}
                      options={[
                        { value: 'warn', label: 'Cảnh báo nhưng vẫn cho ghi' },
                        { value: 'block', label: 'Chặn không cho ghi sổ cái' },
                      ]}
                      style={{ width: '100%' }}
                    />
                  ),
                },
                { title: 'Mục đích quản trị', dataIndex: 'note', key: 'note' },
              ]}
              pagination={false}
              disableCache
            />
          </div>
        </div>
      )}

      {codeTab === 'pnl' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Select
              value={pnlDim}
              onChange={(val) => {
                setPnlDim(val);
                void loadDimensionPnl(val, pnlFrom, pnlTo);
              }}
              options={(dimensions.length ? dimensions : [
                { key: 'department', label: 'Bộ phận' },
                { key: 'project', label: 'Công trình và dự án' },
                { key: 'contract', label: 'Hợp đồng' },
                { key: 'production_order', label: 'Lệnh sản xuất' },
                { key: 'cost_item', label: 'Khoản mục chi phí' },
              ]).map((d) => ({ value: d.key, label: d.label }))}
              style={{ width: 220 }}
            />
            <DatePicker value={pnlFrom} placeholder="Từ ngày" onChange={(val) => setPnlFrom(val)} style={{ width: 160 }} />
            <DatePicker value={pnlTo} placeholder="Đến ngày" onChange={(val) => setPnlTo(val)} style={{ width: 160 }} />
            <Button type="primary" loading={pnlLoading} onClick={() => void loadDimensionPnl()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Tổng hợp báo cáo
            </Button>
            <Button icon={<DownloadOutlined />} disabled={!pnlReport} onClick={exportDimensionPnl}>
              Xuất Excel
            </Button>
          </div>

          {pnlReport && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(180px, 1fr))', gap: 12 }}>
              <Card style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng doanh thu theo chiều</div>
                <div style={{ fontSize: 18, color: '#16A34A', marginTop: 4 }}>{fmtVnd(pnlReport.totals.revenue)}</div>
              </Card>
              <Card style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng chi phí theo chiều</div>
                <div style={{ fontSize: 18, color: '#DC2626', marginTop: 4 }}>{fmtVnd(pnlReport.totals.expense)}</div>
              </Card>
              <Card style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Lãi lỗ ròng quản trị</div>
                <div style={{ fontSize: 18, color: pnlReport.totals.profit >= 0 ? '#009688' : '#DC2626', marginTop: 4 }}>{fmtVnd(pnlReport.totals.profit)}</div>
              </Card>
            </div>
          )}

          <div className="transparent-table-card">
            <KTable
              rowKey="code"
              dataSource={pnlReport?.rows || []}
              columns={[
                { title: 'Mã thống kê', dataIndex: 'code', key: 'code', width: 150 },
                { title: 'Đối tượng phân tích', dataIndex: 'name', key: 'name' },
                { title: 'Doanh thu', dataIndex: 'revenue', key: 'revenue', render: (v: number) => fmtVnd(v) },
                { title: 'Chi phí', dataIndex: 'expense', key: 'expense', render: (v: number) => fmtVnd(v) },
                {
                  title: 'Lãi lỗ ròng',
                  dataIndex: 'profit',
                  key: 'profit',
                  render: (v: number) => <span style={{ color: v >= 0 ? '#16A34A' : '#DC2626' }}>{fmtVnd(v)}</span>,
                },
                { title: 'Số bút toán', dataIndex: 'entryCount', key: 'entryCount', width: 110 },
              ]}
              pagination={{ pageSize: 15, showSizeChanger: true }}
              disableCache
            />
          </div>
        </div>
      )}

      <Modal
        title={editingTx ? `Sửa mã giao dịch ${editingTx.code}` : 'Thêm mã giao dịch định khoản sẵn'}
        open={txModalOpen}
        onCancel={() => { setTxModalOpen(false); setEditingTx(null); txForm.resetFields(); }}
        footer={null}
        width={640}
      >
        <Form form={txForm} layout="vertical" onFinish={handleSaveTx} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
            <Form.Item name="code" label="Mã giao dịch" rules={[{ required: true, message: 'Nhập mã giao dịch' }]}>
              <Input disabled={Boolean(editingTx)} placeholder="VD: CHI_DIEN_NUOC" />
            </Form.Item>
            <Form.Item name="name" label="Tên nghiệp vụ" rules={[{ required: true, message: 'Nhập tên nghiệp vụ' }]}>
              <Input placeholder="VD: Chi phí điện nước văn phòng" />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="debitAccount" label="TK Nợ mặc định">
              <CoaAccountSelect />
            </Form.Item>
            <Form.Item name="creditAccount" label="TK Có mặc định">
              <CoaAccountSelect />
            </Form.Item>
            <Form.Item name="costItemCode" label="Khoản mục chi phí">
              <Input placeholder="VD: KM_QLDN" />
            </Form.Item>
          </div>
          <Form.Item name="voucherTypes" label="Loại chứng từ áp dụng">
            <Select mode="multiple" options={VOUCHER_TYPE_OPTIONS} placeholder="Chọn loại chứng từ" />
          </Form.Item>
          <Form.Item name="description" label="Diễn giải mẫu tự động điền">
            <Input placeholder="VD: Thanh toán tiền điện nước tháng..." />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button onClick={() => { setTxModalOpen(false); setEditingTx(null); }}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={savingTx} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu mã giao dịch
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title={editingStat ? `Sửa mã thống kê ${editingStat.code}` : 'Thêm mã thống kê mới'}
        open={statModalOpen}
        onCancel={() => { setStatModalOpen(false); setEditingStat(null); statForm.resetFields(); }}
        footer={null}
        width={560}
      >
        <Form form={statForm} layout="vertical" onFinish={handleSaveStat} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="dimension" label="Chiều thống kê" rules={[{ required: true }]}>
              <Select
                disabled={Boolean(editingStat)}
                options={(dimensions.length ? dimensions : [
                  { key: 'department', label: 'Bộ phận' },
                  { key: 'project', label: 'Công trình và dự án' },
                  { key: 'contract', label: 'Hợp đồng' },
                  { key: 'production_order', label: 'Lệnh sản xuất' },
                  { key: 'cost_item', label: 'Khoản mục chi phí' },
                ]).map((d) => ({ value: d.key, label: d.label }))}
              />
            </Form.Item>
            <Form.Item name="code" label="Mã thống kê" rules={[{ required: true, message: 'Nhập mã' }]}>
              <Input disabled={Boolean(editingStat)} placeholder="VD: BP_KT, DA_CLOUD_01" />
            </Form.Item>
          </div>
          <Form.Item name="name" label="Tên đối tượng quản trị" rules={[{ required: true, message: 'Nhập tên' }]}>
            <Input placeholder="VD: Phòng Kỹ thuật hạ tầng" />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
            <Form.Item name="parentCode" label="Mã cha">
              <Input placeholder="Tùy chọn" />
            </Form.Item>
            <Form.Item name="note" label="Ghi chú">
              <Input placeholder="Phạm vi theo dõi..." />
            </Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button onClick={() => { setStatModalOpen(false); setEditingStat(null); }}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={savingStat} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu mã thống kê
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
