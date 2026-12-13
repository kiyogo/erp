import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalculatorOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  ScanOutlined,
} from '@ant-design/icons';
import { Alert, Button, Input, Select, Switch, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';

interface FxRateRow {
  currency: string;
  name: string;
  buyRate: number;
  sellRate: number;
  effectiveDate: string;
  source: string;
}

interface FxPositionRow {
  id: string;
  account: string;
  partnerName: string;
  currency: string;
  nature: 'asset' | 'liability';
  foreignBalance: number;
  bookVndBalance: number;
}

interface CatalogCodeRule {
  catalog: string;
  label: string;
  prefix: string;
  digits: number;
  nextNumber: number;
  enabled: boolean;
}

interface CatalogCodeIssue {
  catalog: string;
  catalogLabel: string;
  recordKey: string;
  code: string;
  name: string;
  issueType: 'missing' | 'duplicate' | 'invalid_chars';
  message: string;
}

const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;

const ISSUE_LABEL: Record<string, { label: string; color: string }> = {
  missing: { label: 'Thiếu mã', color: 'warning' },
  duplicate: { label: 'Trùng mã', color: 'error' },
  invalid_chars: { label: 'Ký tự không hợp lệ', color: 'processing' },
};

export const FxRevaluationAndCatalogCodesPanel: React.FC<{ mode: 'fx' | 'catalogCodes' }> = ({ mode }) => {
  const [rates, setRates] = useState<FxRateRow[]>([]);
  const [loadingRates, setLoadingRates] = useState(false);
  const [savingRates, setSavingRates] = useState(false);
  const [asOfDate, setAsOfDate] = useState(todayIso);
  const [positions, setPositions] = useState<FxPositionRow[]>([]);
  const [preview, setPreview] = useState<any | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [postingFx, setPostingFx] = useState(false);

  const [rules, setRules] = useState<CatalogCodeRule[]>([]);
  const [loadingRules, setLoadingRules] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [issues, setIssues] = useState<CatalogCodeIssue[]>([]);
  const [scanning, setScanning] = useState(false);
  const [issueFilter, setIssueFilter] = useState<'all' | 'missing' | 'duplicate' | 'invalid_chars'>('all');

  const loadRates = useCallback(async () => {
    setLoadingRates(true);
    try {
      const { data } = await generalLedgerApi.getFxRates();
      setRates(Array.isArray(data?.rates) ? data.rates : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được bảng tỷ giá ngoại tệ.');
    } finally {
      setLoadingRates(false);
    }
  }, []);

  const loadRulesAndReview = useCallback(async () => {
    setLoadingRules(true);
    setScanning(true);
    try {
      const [rRes, iRes] = await Promise.all([
        generalLedgerApi.getCatalogCodeRules(),
        generalLedgerApi.getCatalogCodeReview(),
      ]);
      setRules(Array.isArray(rRes.data?.rules) ? rRes.data.rules : []);
      setIssues(Array.isArray(iRes.data?.issues) ? iRes.data.issues : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được cấu hình mã danh mục.');
    } finally {
      setLoadingRules(false);
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'fx') void loadRates();
    else void loadRulesAndReview();
  }, [mode, loadRates, loadRulesAndReview]);

  const handleSaveRates = async () => {
    setSavingRates(true);
    try {
      const { data } = await generalLedgerApi.saveFxRates(rates);
      setRates(Array.isArray(data?.rates) ? data.rates : rates);
      message.success('Đã lưu bảng tỷ giá ngoại tệ.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được bảng tỷ giá.');
    } finally {
      setSavingRates(false);
    }
  };

  const handleAddCurrency = () => {
    setRates((prev) => [
      ...prev,
      {
        currency: '',
        name: '',
        buyRate: 0,
        sellRate: 0,
        effectiveDate: todayIso(),
        source: 'Tự nhập',
      },
    ]);
  };

  const handleAddPosition = () => {
    setPositions((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        account: '1122',
        partnerName: '',
        currency: rates[0]?.currency || 'USD',
        nature: 'asset',
        foreignBalance: 0,
        bookVndBalance: 0,
      },
    ]);
  };

  const handlePreviewRevaluation = async () => {
    if (positions.length === 0) {
      message.warning('Vui lòng thêm ít nhất 1 khoản mục tiền tệ gốc ngoại tệ để tính chênh lệch tỷ giá.');
      return;
    }
    setPreviewLoading(true);
    try {
      const { data } = await generalLedgerApi.previewFxRevaluation({ asOfDate, positions, rates });
      setPreview(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tính được bảng đánh giá chênh lệch tỷ giá.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handlePostRevaluation = async () => {
    if (positions.length === 0 || postingFx) return;
    setPostingFx(true);
    try {
      const { data } = await generalLedgerApi.postFxRevaluation({ asOfDate, positions, rates });
      setPreview(data.preview || preview);
      message.success(`Đã ghi Sổ Cái bút toán đánh giá tỷ giá cuối kỳ ${data?.record?.voucherCode || ''} (TK 4131).`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không ghi được bút toán đánh giá tỷ giá.');
    } finally {
      setPostingFx(false);
    }
  };

  const handleSaveCatalogRules = async () => {
    setSavingRules(true);
    try {
      const { data } = await generalLedgerApi.saveCatalogCodeRules(rules);
      setRules(Array.isArray(data?.rules) ? data.rules : rules);
      message.success('Đã lưu cấu hình quy tắc cấp mã tự động cho 9 danh mục.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được quy tắc cấp mã danh mục.');
    } finally {
      setSavingRules(false);
    }
  };

  const handleRescanCodes = async () => {
    setScanning(true);
    try {
      const { data } = await generalLedgerApi.getCatalogCodeReview();
      setIssues(Array.isArray(data?.issues) ? data.issues : []);
      message.success(`Đã quét xong danh mục hệ thống: phát hiện ${data?.totalIssues || 0} cảnh báo mã.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không quét được lỗi mã danh mục.');
    } finally {
      setScanning(false);
    }
  };

  const visibleIssues = useMemo(
    () => (issueFilter === 'all' ? issues : issues.filter((it) => it.issueType === issueFilter)),
    [issues, issueFilter],
  );

  if (mode === 'fx') {
    const currencyOptions = rates
      .filter((r) => r.currency.trim())
      .map((r) => ({ value: r.currency.toUpperCase(), label: `${r.currency.toUpperCase()} - ${r.name}` }));

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Alert
          type="info"
          showIcon
          message="Bảng tỷ giá ngoại tệ và Đánh giá lại các khoản mục tiền tệ gốc ngoại tệ cuối kỳ (TK 4131)"
          description="Theo Thông tư 200 và Thông tư 99: Tài sản gốc ngoại tệ (1112, 1122, 131) đánh giá theo tỷ giá mua ngân hàng; Nợ phải trả gốc ngoại tệ (331, 341) đánh giá theo tỷ giá bán; chênh lệch hạch toán qua TK 4131 và kết chuyển thuần sang TK 515 (lãi) hoặc TK 635 (lỗ)."
        />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>1. Danh mục tỷ giá quy đổi ngân hàng</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button icon={<ReloadOutlined />} loading={loadingRates} onClick={() => void loadRates()}>
              Tải lại
            </Button>
            <Button icon={<PlusOutlined />} onClick={handleAddCurrency}>
              Thêm ngoại tệ
            </Button>
            <ExportMenuButton
              fileName={`Bang_ty_gia_ngoai_te_${asOfDate}`}
              title="Bảng tỷ giá ngoại tệ ngân hàng"
              getMatrix={() => ({
                headers: ['Mã ngoại tệ', 'Tên tiền tệ', 'Tỷ giá mua (VND)', 'Tỷ giá bán (VND)', 'Ngày hiệu lực', 'Nguồn tỷ giá'],
                rows: rates.map((r) => [r.currency, r.name, r.buyRate, r.sellRate, r.effectiveDate, r.source]),
              })}
            />
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={savingRates}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleSaveRates()}
            >
              Lưu bảng tỷ giá
            </Button>
          </div>
        </div>

        <div className="transparent-table-card">
          <KTable
            enableExport={false}
            rowKey={(r: FxRateRow, idx?: number) => `${r.currency || 'new'}-${idx ?? 0}`}
            loading={loadingRates}
            dataSource={rates}
            pagination={{ pageSize: 8 }}
            columns={[
              {
                title: 'Mã tiền',
                key: 'currency',
                width: 110,
                render: (_: unknown, row: FxRateRow, idx: number) => (
                  <Input
                    value={row.currency}
                    placeholder="USD"
                    onChange={(e: any) =>
                      setRates((prev) => prev.map((it, i) => (i === idx ? { ...it, currency: e.target.value.toUpperCase() } : it)))
                    }
                  />
                ),
              },
              {
                title: 'Tên tiền tệ',
                key: 'name',
                render: (_: unknown, row: FxRateRow, idx: number) => (
                  <Input
                    value={row.name}
                    placeholder="Đô la Mỹ"
                    onChange={(e: any) => setRates((prev) => prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it)))}
                  />
                ),
              },
              {
                title: 'Tỷ giá mua (VND)',
                key: 'buyRate',
                width: 160,
                render: (_: unknown, row: FxRateRow, idx: number) => (
                  <Input
                    type="number"
                    min={0}
                    value={row.buyRate}
                    onChange={(e: any) =>
                      setRates((prev) => prev.map((it, i) => (i === idx ? { ...it, buyRate: Math.max(0, Number(e.target.value) || 0) } : it)))
                    }
                  />
                ),
              },
              {
                title: 'Tỷ giá bán (VND)',
                key: 'sellRate',
                width: 160,
                render: (_: unknown, row: FxRateRow, idx: number) => (
                  <Input
                    type="number"
                    min={0}
                    value={row.sellRate}
                    onChange={(e: any) =>
                      setRates((prev) => prev.map((it, i) => (i === idx ? { ...it, sellRate: Math.max(0, Number(e.target.value) || 0) } : it)))
                    }
                  />
                ),
              },
              {
                title: 'Ngày hiệu lực',
                key: 'effectiveDate',
                width: 155,
                render: (_: unknown, row: FxRateRow, idx: number) => (
                  <Input
                    type="date"
                    value={row.effectiveDate}
                    onChange={(e: any) =>
                      setRates((prev) => prev.map((it, i) => (i === idx ? { ...it, effectiveDate: e.target.value } : it)))
                    }
                  />
                ),
              },
              {
                title: 'Nguồn',
                key: 'source',
                width: 185,
                render: (_: unknown, row: FxRateRow, idx: number) => (
                  <Input
                    value={row.source}
                    placeholder="Ngân hàng thương mại"
                    onChange={(e: any) =>
                      setRates((prev) => prev.map((it, i) => (i === idx ? { ...it, source: e.target.value } : it)))
                    }
                  />
                ),
              },
            ]}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>2. Đánh giá lại tỷ giá cuối kỳ và Kết chuyển TK 4131</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: '#64748B' }}>Ngày đánh giá:</span>
            <Input type="date" value={asOfDate} style={{ width: 155 }} onChange={(e: any) => setAsOfDate(e.target.value || todayIso())} />
            <Button icon={<PlusOutlined />} onClick={handleAddPosition}>
              Thêm khoản mục ngoại tệ
            </Button>
            <Button icon={<CalculatorOutlined />} loading={previewLoading} onClick={() => void handlePreviewRevaluation()}>
              Tính chênh lệch 4131
            </Button>
            {preview && (
              <ExportMenuButton
                fileName={`Danh_gia_ty_gia_4131_${asOfDate}`}
                title={`Bảng đánh giá chênh lệch tỷ giá cuối kỳ (${asOfDate})`}
                getMatrix={() => ({
                  headers: ['Tài khoản', 'Đối tượng', 'Ngoại tệ', 'Tính chất', 'Số dư nguyên tệ', 'Giá trị ghi sổ (VND)', 'Tỷ giá áp dụng', 'Giá trị đánh giá lại (VND)', 'Chênh lệch (VND)', 'Chiều hạch toán'],
                  rows: (preview.lines || []).map((l: any) => [
                    l.account,
                    l.partnerName,
                    l.currency,
                    l.nature === 'asset' ? 'Tài sản (Tỷ giá mua)' : 'Nợ phải trả (Tỷ giá bán)',
                    l.foreignBalance,
                    l.bookVndBalance,
                    l.appliedRate,
                    l.revaluedVndBalance,
                    l.fxDiffVnd,
                    l.direction,
                  ]),
                })}
              />
            )}
            <Button
              type="primary"
              icon={<CheckCircleOutlined />}
              loading={postingFx}
              disabled={!positions.length}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handlePostRevaluation()}
            >
              Ghi Sổ Cái 4131
            </Button>
          </div>
        </div>

        <div className="transparent-table-card">
          <KTable
            enableExport={false}
            rowKey="id"
            dataSource={positions}
            pagination={false}
            locale={{ emptyText: 'Chưa có khoản mục tiền tệ gốc ngoại tệ nào. Bấm "Thêm khoản mục ngoại tệ" để nhập số dư cuối kỳ.' }}
            columns={[
              {
                title: 'Tài khoản',
                key: 'account',
                width: 115,
                render: (_: unknown, row: FxPositionRow) => (
                  <Input
                    value={row.account}
                    placeholder="1122"
                    onChange={(e: any) => {
                      const val = e.target.value.trim();
                      const autoNature: 'asset' | 'liability' = /^(331|341|338)/.test(val) ? 'liability' : 'asset';
                      setPositions((prev) => prev.map((it) => (it.id === row.id ? { ...it, account: val, nature: autoNature } : it)));
                    }}
                  />
                ),
              },
              {
                title: 'Đối tượng hoặc Ngân hàng',
                key: 'partnerName',
                render: (_: unknown, row: FxPositionRow) => (
                  <Input
                    value={row.partnerName}
                    placeholder="Tên tài khoản ngoại tệ hoặc đối tác"
                    onChange={(e: any) =>
                      setPositions((prev) => prev.map((it) => (it.id === row.id ? { ...it, partnerName: e.target.value } : it)))
                    }
                  />
                ),
              },
              {
                title: 'Ngoại tệ',
                key: 'currency',
                width: 145,
                render: (_: unknown, row: FxPositionRow) => (
                  <Select
                    value={row.currency}
                    style={{ width: '100%' }}
                    options={currencyOptions}
                    onChange={(val: string) => setPositions((prev) => prev.map((it) => (it.id === row.id ? { ...it, currency: val } : it)))}
                  />
                ),
              },
              {
                title: 'Tính chất',
                key: 'nature',
                width: 165,
                render: (_: unknown, row: FxPositionRow) => (
                  <Select
                    value={row.nature}
                    style={{ width: '100%' }}
                    options={[
                      { value: 'asset', label: 'Tài sản (Tỷ giá mua)' },
                      { value: 'liability', label: 'Nợ phải trả (Tỷ giá bán)' },
                    ]}
                    onChange={(val: 'asset' | 'liability') =>
                      setPositions((prev) => prev.map((it) => (it.id === row.id ? { ...it, nature: val } : it)))
                    }
                  />
                ),
              },
              {
                title: 'Số dư nguyên tệ',
                key: 'foreignBalance',
                width: 140,
                render: (_: unknown, row: FxPositionRow) => (
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={row.foreignBalance}
                    onChange={(e: any) =>
                      setPositions((prev) =>
                        prev.map((it) => (it.id === row.id ? { ...it, foreignBalance: Math.max(0, Number(e.target.value) || 0) } : it)),
                      )
                    }
                  />
                ),
              },
              {
                title: 'Giá trị ghi sổ (VND)',
                key: 'bookVndBalance',
                width: 170,
                render: (_: unknown, row: FxPositionRow) => (
                  <Input
                    type="number"
                    min={0}
                    value={row.bookVndBalance}
                    onChange={(e: any) =>
                      setPositions((prev) =>
                        prev.map((it) => (it.id === row.id ? { ...it, bookVndBalance: Math.max(0, Number(e.target.value) || 0) } : it)),
                      )
                    }
                  />
                ),
              },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 72,
                render: (_: unknown, row: FxPositionRow) => (
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => setPositions((prev) => prev.filter((it) => it.id !== row.id))}
                  />
                ),
              },
            ]}
          />
        </div>

        {preview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
                <div style={{ fontSize: 12, color: '#64748B' }}>Tổng lãi tỷ giá (Có TK 4131)</div>
                <div style={{ fontSize: 20, color: '#16A34A', marginTop: 4 }}>{fmtVnd(preview.summary?.totalGainVnd || 0)}</div>
              </div>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
                <div style={{ fontSize: 12, color: '#64748B' }}>Tổng lỗ tỷ giá (Nợ TK 4131)</div>
                <div style={{ fontSize: 20, color: '#DC2626', marginTop: 4 }}>{fmtVnd(preview.summary?.totalLossVnd || 0)}</div>
              </div>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
                <div style={{ fontSize: 12, color: '#64748B' }}>Chênh lệch thuần TK 4131</div>
                <div style={{ fontSize: 20, color: (preview.summary?.net4131Vnd || 0) >= 0 ? '#009688' : '#DC2626', marginTop: 4 }}>
                  {fmtVnd(preview.summary?.net4131Vnd || 0)}
                </div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                  {preview.summary?.closingAccount === '515'
                    ? 'Kết chuyển lãi: Nợ 4131 / Có 515'
                    : preview.summary?.closingAccount === '635'
                      ? 'Kết chuyển lỗ: Nợ 635 / Có 4131'
                      : 'Không phát sinh chênh lệch thuần'}
                </div>
              </div>
            </div>

            <div className="transparent-table-card">
              <KTable
                rowKey={(r: any, idx?: number) => `${r.account}-${r.currency}-${idx ?? 0}`}
                dataSource={preview.lines || []}
                pagination={false}
                exportFileName={`Bang_tinh_ty_gia_4131_${asOfDate}`}
                columns={[
                  { title: 'Tài khoản', dataIndex: 'account', key: 'account', width: 95 },
                  { title: 'Đối tượng', dataIndex: 'partnerName', key: 'partnerName' },
                  { title: 'Ngoại tệ', dataIndex: 'currency', key: 'currency', width: 85 },
                  { title: 'Số dư NT', dataIndex: 'foreignBalance', key: 'foreignBalance', width: 110, render: (v: number) => Number(v || 0).toLocaleString('vi-VN') },
                  { title: 'Tỷ giá áp dụng', dataIndex: 'appliedRate', key: 'appliedRate', width: 130, render: (v: number) => Number(v || 0).toLocaleString('vi-VN') },
                  { title: 'Giá trị sổ sách', dataIndex: 'bookVndBalance', key: 'bookVndBalance', width: 145, render: (v: number) => fmtVnd(v) },
                  { title: 'Giá trị đánh giá lại', dataIndex: 'revaluedVndBalance', key: 'revaluedVndBalance', width: 155, render: (v: number) => fmtVnd(v) },
                  {
                    title: 'Chênh lệch (VND)',
                    dataIndex: 'fxDiffVnd',
                    key: 'fxDiffVnd',
                    width: 145,
                    render: (v: number) => <span style={{ color: v > 0 ? '#16A34A' : v < 0 ? '#DC2626' : '#64748B' }}>{fmtVnd(v)}</span>,
                  },
                  { title: 'Chiều hạch toán', dataIndex: 'direction', key: 'direction', width: 170 },
                ]}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Alert
        type="info"
        showIcon
        message="Quy tắc cấp mã danh mục tự động (9 danh mục chuẩn) và Kiểm tra chất lượng mã toàn hệ thống"
        description="Thiết lập tiền tố, độ dài chữ số và bộ đếm cho từng danh mục nền tảng, đồng thời rà soát tức thì toàn bộ bản ghi thiếu mã, trùng mã hoặc chứa ký tự không hợp lệ."
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>1. Quy tắc cấp mã tự động cho 9 danh mục nền tảng</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ExportMenuButton
            fileName="Quy_tac_cap_ma_9_danh_muc"
            title="Quy tắc cấp mã tự động cho 9 danh mục"
            getMatrix={() => ({
              headers: ['Danh mục', 'Tiền tố', 'Số chữ số', 'Số tiếp theo', 'Mã mẫu', 'Bật tự động'],
              rows: rules.map((r) => [
                r.label,
                r.prefix,
                r.digits,
                r.nextNumber,
                `${r.prefix}${String(r.nextNumber).padStart(r.digits, '0')}`,
                r.enabled ? 'Đang bật' : 'Tạm tắt',
              ]),
            })}
          />
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={savingRules}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => void handleSaveCatalogRules()}
          >
            Lưu quy tắc cấp mã
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          rowKey="catalog"
          loading={loadingRules}
          dataSource={rules}
          pagination={false}
          columns={[
            { title: 'Danh mục', dataIndex: 'label', key: 'label' },
            {
              title: 'Tiền tố',
              key: 'prefix',
              width: 130,
              render: (_: unknown, row: CatalogCodeRule) => (
                <Input
                  value={row.prefix}
                  placeholder="KH"
                  onChange={(e: any) =>
                    setRules((prev) => prev.map((it) => (it.catalog === row.catalog ? { ...it, prefix: e.target.value.toUpperCase() } : it)))
                  }
                />
              ),
            },
            {
              title: 'Số chữ số',
              key: 'digits',
              width: 115,
              render: (_: unknown, row: CatalogCodeRule) => (
                <Input
                  type="number"
                  min={2}
                  max={8}
                  value={row.digits}
                  onChange={(e: any) =>
                    setRules((prev) =>
                      prev.map((it) =>
                        it.catalog === row.catalog ? { ...it, digits: Math.min(8, Math.max(2, Number(e.target.value) || 2)) } : it,
                      ),
                    )
                  }
                />
              ),
            },
            {
              title: 'Số tiếp theo',
              key: 'nextNumber',
              width: 125,
              render: (_: unknown, row: CatalogCodeRule) => (
                <Input
                  type="number"
                  min={1}
                  value={row.nextNumber}
                  onChange={(e: any) =>
                    setRules((prev) =>
                      prev.map((it) => (it.catalog === row.catalog ? { ...it, nextNumber: Math.max(1, Number(e.target.value) || 1) } : it)),
                    )
                  }
                />
              ),
            },
            {
              title: 'Mã kế tiếp dự kiến',
              key: 'sample',
              width: 165,
              render: (_: unknown, row: CatalogCodeRule) => (
                <Tag color="cyan">{`${row.prefix}${String(row.nextNumber).padStart(row.digits, '0')}`}</Tag>
              ),
            },
            {
              title: 'Tự động cấp mã',
              key: 'enabled',
              width: 130,
              render: (_: unknown, row: CatalogCodeRule) => (
                <Switch
                  checked={row.enabled}
                  onChange={(checked: boolean) =>
                    setRules((prev) => prev.map((it) => (it.catalog === row.catalog ? { ...it, enabled: checked } : it)))
                  }
                />
              ),
            },
          ]}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>
          2. Rà soát và Kiểm tra mã danh mục toàn hệ thống ({visibleIssues.length} cảnh báo)
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Select
            value={issueFilter}
            style={{ width: 210 }}
            onChange={(val: any) => setIssueFilter(val)}
            options={[
              { value: 'all', label: `Tất cả lỗi mã (${issues.length})` },
              { value: 'missing', label: `Thiếu mã (${issues.filter((i) => i.issueType === 'missing').length})` },
              { value: 'duplicate', label: `Trùng mã (${issues.filter((i) => i.issueType === 'duplicate').length})` },
              { value: 'invalid_chars', label: `Ký tự không hợp lệ (${issues.filter((i) => i.issueType === 'invalid_chars').length})` },
            ]}
          />
          <Button icon={<ScanOutlined />} loading={scanning} onClick={() => void handleRescanCodes()}>
            Quét lại toàn bộ danh mục
          </Button>
          <ExportMenuButton
            fileName={`Kiem_tra_ma_danh_muc_${todayIso()}`}
            title="Báo cáo rà soát lỗi mã danh mục"
            getMatrix={() => ({
              headers: ['Danh mục', 'Mã hiện tại', 'Tên bản ghi', 'Loại lỗi', 'Chi tiết'],
              rows: visibleIssues.map((it) => [
                it.catalogLabel,
                it.code,
                it.name,
                ISSUE_LABEL[it.issueType]?.label || it.issueType,
                it.message,
              ]),
            })}
          />
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey={(r: CatalogCodeIssue, idx?: number) => `${r.catalog}-${r.recordKey}-${r.issueType}-${idx ?? 0}`}
          loading={scanning}
          dataSource={visibleIssues}
          pagination={{ pageSize: 10, showSizeChanger: true }}
          exportFileName={`Loi_ma_danh_muc_${todayIso()}`}
          locale={{ emptyText: 'Toàn bộ mã danh mục trong hệ thống đều hợp lệ và không có mã trùng hoặc thiếu mã.' }}
          columns={[
            { title: 'Danh mục', dataIndex: 'catalogLabel', key: 'catalogLabel', width: 200 },
            { title: 'Mã hiện tại', dataIndex: 'code', key: 'code', width: 150 },
            { title: 'Tên đối tượng', dataIndex: 'name', key: 'name', width: 240 },
            {
              title: 'Phân loại lỗi',
              dataIndex: 'issueType',
              key: 'issueType',
              width: 165,
              render: (type: string) => {
                const meta = ISSUE_LABEL[type] || { label: type, color: 'default' };
                return <Tag color={meta.color}>{meta.label}</Tag>;
              },
            },
            { title: 'Diễn giải kiểm tra', dataIndex: 'message', key: 'message' },
          ]}
        />
      </div>
    </div>
  );
};
