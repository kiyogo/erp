import React, { useMemo, useState } from 'react';
import { CheckCircleOutlined, DownloadOutlined, FilePdfOutlined, WarningOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Segmented, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';
import {
  buildVietnameseFinancialStatements,
  type BalanceSheetLine,
  type CashFlowLine,
  type IncomeStatementLine,
  type LedgerEntryInput,
  type TrialBalanceRow,
} from './financialStatementsRules.mts';

const formatMoney = (value: number) => `${Math.round(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const vietnamToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function currentYearRange() {
  const today = vietnamToday();
  const y = today.slice(0, 4);
  return { from: `${y}-01-01`, to: today };
}

function currentQuarterRange() {
  const today = vietnamToday();
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
  const start = `${y}-${String(qStartMonth).padStart(2, '0')}-01`;
  return { from: start, to: today };
}

function currentMonthRange() {
  const today = vietnamToday();
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

type StatementTab = 'b01' | 'b02' | 'b03' | 'trial';

/**
 * Bộ Báo cáo Tài chính chuẩn chỉ tiêu Thông tư (TT 133/2016, TT 99/2025, TT 200):
 * - B01-DN: Bảng cân đối kế toán (tự kiểm tra Tài sản [270] = Nguồn vốn [440])
 * - B02-DN: Báo cáo kết quả hoạt động kinh doanh (loại trừ bút toán kết chuyển 911)
 * - B03-DN: Báo cáo lưu chuyển tiền tệ phương pháp trực tiếp (đối chiếu TK 111 và 112)
 * - Bảng cân đối phát sinh tài khoản (Đầu kỳ, Phát sinh, Cuối kỳ)
 */
export const FinancialStatementsPanel: React.FC<{
  entries: LedgerEntryInput[];
  accountingRegime?: string;
}> = ({ entries, accountingRegime }) => {
  const initialRange = useMemo(() => currentYearRange(), []);
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [activeTab, setActiveTab] = useState<StatementTab>('b01');

  const regimeLabel = accountingRegime === 'TT99' || accountingRegime === 'TT99_2025'
    ? 'Thông tư 99/2025/TT-BTC'
    : accountingRegime === 'TT200'
      ? 'Thông tư 200/2014/TT-BTC'
      : 'Thông tư 133/2016/TT-BTC';

  const bundle = useMemo(
    () => buildVietnameseFinancialStatements({ glEntries: entries, fromDate, toDate }),
    [entries, fromDate, toDate],
  );

  const applyPreset = (preset: 'month' | 'quarter' | 'year') => {
    const r = preset === 'month' ? currentMonthRange() : preset === 'quarter' ? currentQuarterRange() : currentYearRange();
    setFromDate(r.from);
    setToDate(r.to);
  };

  const exportCurrentExcel = () => {
    if (activeTab === 'b01') {
      const headers = ['Mã số', 'Chỉ tiêu', 'Tài khoản', 'Số đầu kỳ (VNĐ)', 'Số cuối kỳ (VNĐ)'];
      const rows = bundle.b01.map((line) => [line.code, line.name, line.accounts, line.opening, line.closing]);
      downloadFile(`B01-DN-${fromDate}-${toDate}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
      message.success('Đã xuất Bảng cân đối kế toán B01-DN (Excel).');
      return;
    }
    if (activeTab === 'b02') {
      const headers = ['Mã số', 'Chỉ tiêu', 'Tài khoản', 'Kỳ báo cáo (VNĐ)', 'Kỳ trước (VNĐ)'];
      const rows = bundle.b02.map((line) => [line.code, line.name, line.accounts, line.amount, line.priorAmount ?? 0]);
      downloadFile(`B02-DN-${fromDate}-${toDate}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
      message.success('Đã xuất Báo cáo kết quả hoạt động kinh doanh B02-DN (Excel).');
      return;
    }
    if (activeTab === 'b03') {
      const headers = ['Mã số', 'Chỉ tiêu', 'Kỳ báo cáo (VNĐ)', 'Kỳ trước (VNĐ)'];
      const rows = bundle.b03.map((line) => [line.code, line.name, line.amount, line.priorAmount ?? 0]);
      downloadFile(`B03-DN-${fromDate}-${toDate}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
      message.success('Đã xuất Báo cáo lưu chuyển tiền tệ B03-DN (Excel).');
      return;
    }
    const headers = ['Tài khoản', 'Đầu kỳ Nợ', 'Đầu kỳ Có', 'Phát sinh Nợ', 'Phát sinh Có', 'Cuối kỳ Nợ', 'Cuối kỳ Có'];
    const rows = bundle.trialBalance.map((row) => [
      row.account,
      row.openingDebit,
      row.openingCredit,
      row.periodDebit,
      row.periodCredit,
      row.closingDebit,
      row.closingCredit,
    ]);
    downloadFile(`bang-can-doi-phat-sinh-${fromDate}-${toDate}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
    message.success('Đã xuất Bảng cân đối phát sinh tài khoản (Excel).');
  };

  const exportCurrentPdf = () => {
    const subtitle = `Che do ke toan: ${regimeLabel} | Ky bao cao: ${fromDate} den ${toDate} | So but toan: ${bundle.postedEntryCount}`;
    if (activeTab === 'b01') {
      const lines = [
        `Kiem tra can doi: Tai san [270] = ${formatMoney(bundle.b01Summary.totalAssetsClosing)} | Nguon von [440] = ${formatMoney(bundle.b01Summary.totalEquityAndLiabilitiesClosing)} (${bundle.b01Summary.balanced ? 'CAN DOI' : `LECH ${formatMoney(bundle.b01Summary.diffClosing)}`})`,
        '---',
        ...bundle.b01.map((l) => `[${l.code}] ${l.name} | Dau ky: ${formatMoney(l.opening)} | Cuoi ky: ${formatMoney(l.closing)}`),
      ];
      downloadFile(`B01-DN-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('BANG CAN DOI KE TOAN (MAU B01-DN)', subtitle, lines));
      message.success('Đã xuất Bảng cân đối kế toán B01-DN (PDF).');
      return;
    }
    if (activeTab === 'b02') {
      const lines = [
        `Doanh thu thuan: ${formatMoney(bundle.b02Summary.netRevenue)} | Loi nhuan gop: ${formatMoney(bundle.b02Summary.grossProfit)} | LN sau thue: ${formatMoney(bundle.b02Summary.profitAfterTax)}`,
        '---',
        ...bundle.b02.map((l) => `[${l.code}] ${l.name} | Ky bao cao: ${formatMoney(l.amount)}`),
      ];
      downloadFile(`B02-DN-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('BAO CAO KET QUA HOAT DONG KINH DOANH (MAU B02-DN)', subtitle, lines));
      message.success('Đã xuất Báo cáo kết quả kinh doanh B02-DN (PDF).');
      return;
    }
    if (activeTab === 'b03') {
      const lines = [
        `Doi chieu tien cuoi ky: B03 [70] = ${formatMoney(bundle.b03Summary.closingCash)} | So cai TK 111+112 = ${formatMoney(bundle.b03Summary.glClosingCash)} (${bundle.b03Summary.cashReconciled ? 'KHOP' : 'CAN KIEM TRA'})`,
        '---',
        ...bundle.b03.map((l) => `[${l.code}] ${l.name} | So tien: ${formatMoney(l.amount)}`),
      ];
      downloadFile(`B03-DN-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('BAO CAO LUU CHUYEN TIEN TE TRUC TIEP (MAU B03-DN)', subtitle, lines));
      message.success('Đã xuất Báo cáo lưu chuyển tiền tệ B03-DN (PDF).');
      return;
    }
    const lines = [
      `Tong cong phat sinh: No ${formatMoney(bundle.trialTotals.periodDebit)} | Co ${formatMoney(bundle.trialTotals.periodCredit)} (${bundle.trialTotals.balanced ? 'CAN DOI' : 'LECH'})`,
      '---',
      ...bundle.trialBalance.map(
        (r) =>
          `TK ${r.account} | DK No ${formatMoney(r.openingDebit)} Co ${formatMoney(r.openingCredit)} | PS No ${formatMoney(r.periodDebit)} Co ${formatMoney(r.periodCredit)} | CK No ${formatMoney(r.closingDebit)} Co ${formatMoney(r.closingCredit)}`,
      ),
    ];
    downloadFile(`bang-can-doi-phat-sinh-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('BANG CAN DOI PHAT SINH TAI KHOAN', subtitle, lines));
    message.success('Đã xuất Bảng cân đối phát sinh tài khoản (PDF).');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ fontSize: 15.5, color: '#0F172A' }}>Bộ Báo cáo Tài chính chuẩn chỉ tiêu ({regimeLabel})</div>
            <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
              Tổng hợp trực tiếp từ {bundle.postedEntryCount} bút toán đã ghi Sổ Cái trong kỳ. Cần kế toán trưởng đối chiếu số dư và thuyết minh trước khi nộp HTKK.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button icon={<DownloadOutlined />} onClick={exportCurrentExcel}>Xuất Excel</Button>
            <Button
              type="primary"
              icon={<FilePdfOutlined />}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={exportCurrentPdf}
            >
              Xuất PDF chuẩn
            </Button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, color: '#64748B' }}>Từ ngày:</span>
            <Input type="date" value={fromDate} style={{ width: 155 }} onChange={(e) => setFromDate(e.target.value || initialRange.from)} />
            <span style={{ fontSize: 12.5, color: '#64748B' }}>Đến ngày:</span>
            <Input type="date" value={toDate} style={{ width: 155 }} onChange={(e) => setToDate(e.target.value || initialRange.to)} />
            <Button onClick={() => applyPreset('month')}>Tháng này</Button>
            <Button onClick={() => applyPreset('quarter')}>Quý này</Button>
            <Button onClick={() => applyPreset('year')}>Từ đầu năm</Button>
          </div>
          <Segmented
            value={activeTab}
            onChange={(val) => setActiveTab(val as StatementTab)}
            options={[
              { value: 'b01', label: 'B01-DN Cân đối kế toán' },
              { value: 'b02', label: 'B02-DN Kết quả kinh doanh' },
              { value: 'b03', label: 'B03-DN Lưu chuyển tiền tệ' },
              { value: 'trial', label: 'Cân đối phát sinh TK' },
            ]}
          />
        </div>
      </div>

      {activeTab === 'b01' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Tổng Tài sản [270] cuối kỳ</div>
              <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{formatMoney(bundle.b01Summary.totalAssetsClosing)}</div>
              <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>Đầu kỳ: {formatMoney(bundle.b01Summary.totalAssetsOpening)}</div>
            </div>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Tổng Nguồn vốn [440] cuối kỳ</div>
              <div style={{ fontSize: 20, color: '#0F172A', marginTop: 4 }}>{formatMoney(bundle.b01Summary.totalEquityAndLiabilitiesClosing)}</div>
              <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>Đầu kỳ: {formatMoney(bundle.b01Summary.totalEquityAndLiabilitiesOpening)}</div>
            </div>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Kiểm tra cân đối Kế toán</div>
              <div style={{ marginTop: 6 }}>
                <Tag color={bundle.b01Summary.balanced ? 'success' : 'error'}>
                  {bundle.b01Summary.balanced ? (
                    <span><CheckCircleOutlined /> Tài sản [270] = Nguồn vốn [440]</span>
                  ) : (
                    <span><WarningOutlined /> Lệch {formatMoney(bundle.b01Summary.diffClosing)}</span>
                  )}
                </Tag>
              </div>
              <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 4 }}>
                {bundle.b01Summary.balanced
                  ? 'Bảng cân đối kế toán khớp tuyệt đối.'
                  : 'Kiểm tra lại bút toán số dư đầu kỳ hoặc các tài khoản ngoài danh mục chuẩn.'}
              </div>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              dataSource={bundle.b01}
              rowKey="code"
              pagination={false}
              columns={[
                { title: 'Mã số', dataIndex: 'code', key: 'code', width: 90 },
                {
                  title: 'Chỉ tiêu Bảng cân đối kế toán',
                  dataIndex: 'name',
                  key: 'name',
                  render: (val: string, row: BalanceSheetLine) => (
                    <span style={{ color: row.isTotal ? '#009688' : row.isSection ? '#0F172A' : '#334155' }}>
                      {val}
                    </span>
                  ),
                },
                { title: 'Tài khoản tổng hợp', dataIndex: 'accounts', key: 'accounts', width: 170, render: (v: string) => <span style={{ fontSize: 12, color: '#64748B' }}>{v || '—'}</span> },
                { title: 'Số đầu kỳ', dataIndex: 'opening', key: 'opening', width: 165, render: (v: number) => <span>{formatMoney(v)}</span> },
                { title: 'Số cuối kỳ', dataIndex: 'closing', key: 'closing', width: 165, render: (v: number, row: BalanceSheetLine) => <span style={{ color: row.isTotal ? '#009688' : '#0F172A' }}>{formatMoney(v)}</span> },
              ]}
            />
          </div>
        </div>
      )}

      {activeTab === 'b02' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Doanh thu thuần [10]</div>
              <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{formatMoney(bundle.b02Summary.netRevenue)}</div>
            </div>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Lợi nhuận gộp [20]</div>
              <div style={{ fontSize: 20, color: '#0F172A', marginTop: 4 }}>{formatMoney(bundle.b02Summary.grossProfit)}</div>
            </div>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Lợi nhuận trước thuế [50]</div>
              <div style={{ fontSize: 20, color: bundle.b02Summary.profitBeforeTax >= 0 ? '#16A34A' : '#DC2626', marginTop: 4 }}>
                {formatMoney(bundle.b02Summary.profitBeforeTax)}
              </div>
            </div>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Lợi nhuận sau thuế [60]</div>
              <div style={{ fontSize: 20, color: bundle.b02Summary.profitAfterTax >= 0 ? '#16A34A' : '#DC2626', marginTop: 4 }}>
                {formatMoney(bundle.b02Summary.profitAfterTax)}
              </div>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              dataSource={bundle.b02}
              rowKey="code"
              pagination={false}
              columns={[
                { title: 'Mã số', dataIndex: 'code', key: 'code', width: 90 },
                {
                  title: 'Chỉ tiêu Kết quả hoạt động kinh doanh',
                  dataIndex: 'name',
                  key: 'name',
                  render: (val: string, row: IncomeStatementLine) => (
                    <span style={{ color: row.isTotal ? '#009688' : '#0F172A' }}>{val}</span>
                  ),
                },
                { title: 'Tài khoản nguồn', dataIndex: 'accounts', key: 'accounts', width: 170, render: (v: string) => <span style={{ fontSize: 12, color: '#64748B' }}>{v || '—'}</span> },
                {
                  title: 'Kỳ báo cáo',
                  dataIndex: 'amount',
                  key: 'amount',
                  width: 165,
                  render: (v: number, row: IncomeStatementLine) => (
                    <span style={{ color: row.isTotal ? (v >= 0 ? '#009688' : '#DC2626') : '#0F172A' }}>
                      {formatMoney(v)}
                    </span>
                  ),
                },
                {
                  title: 'Kỳ trước',
                  dataIndex: 'priorAmount',
                  key: 'priorAmount',
                  width: 165,
                  render: (v: number = 0) => <span style={{ color: '#64748B' }}>{formatMoney(v)}</span>,
                },
              ]}
            />
          </div>
        </div>
      )}

      {activeTab === 'b03' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Alert
            type={bundle.b03Summary.cashReconciled ? 'success' : 'warning'}
            showIcon
            message={
              bundle.b03Summary.cashReconciled
                ? `Tiền cuối kỳ B03-DN [70] (${formatMoney(bundle.b03Summary.closingCash)}) khớp hoàn toàn với Sổ cái TK 111, 112 và 113.`
                : `Chênh lệch đối chiếu dòng tiền: B03 [70] = ${formatMoney(bundle.b03Summary.closingCash)} so với Sổ cái TK 111, 112 và 113 = ${formatMoney(bundle.b03Summary.glClosingCash)}.`
            }
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Lưu chuyển tiền kinh doanh [20]</div>
              <div style={{ fontSize: 19, color: bundle.b03Summary.operatingCashFlow >= 0 ? '#16A34A' : '#DC2626', marginTop: 4 }}>
                {formatMoney(bundle.b03Summary.operatingCashFlow)}
              </div>
            </div>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Lưu chuyển tiền đầu tư [30]</div>
              <div style={{ fontSize: 19, color: '#0F172A', marginTop: 4 }}>{formatMoney(bundle.b03Summary.investingCashFlow)}</div>
            </div>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Lưu chuyển tiền tài chính [40]</div>
              <div style={{ fontSize: 19, color: '#0F172A', marginTop: 4 }}>{formatMoney(bundle.b03Summary.financingCashFlow)}</div>
            </div>
            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Tiền cuối kỳ [70]</div>
              <div style={{ fontSize: 19, color: '#009688', marginTop: 4 }}>{formatMoney(bundle.b03Summary.closingCash)}</div>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              dataSource={bundle.b03}
              rowKey="code"
              pagination={false}
              columns={[
                { title: 'Mã số', dataIndex: 'code', key: 'code', width: 90 },
                {
                  title: 'Chỉ tiêu Lưu chuyển tiền tệ (Phương pháp trực tiếp)',
                  dataIndex: 'name',
                  key: 'name',
                  render: (val: string, row: CashFlowLine) => (
                    <span style={{ color: row.isTotal ? '#009688' : '#0F172A' }}>{val}</span>
                  ),
                },
                {
                  title: 'Số tiền kỳ báo cáo',
                  dataIndex: 'amount',
                  key: 'amount',
                  width: 165,
                  render: (v: number, row: CashFlowLine) => (
                    <span style={{ color: row.isTotal ? '#009688' : v < 0 ? '#DC2626' : '#0F172A' }}>
                      {formatMoney(v)}
                    </span>
                  ),
                },
                {
                  title: 'Kỳ trước',
                  dataIndex: 'priorAmount',
                  key: 'priorAmount',
                  width: 165,
                  render: (v: number = 0) => <span style={{ color: '#64748B' }}>{formatMoney(v)}</span>,
                },
              ]}
            />
          </div>
        </div>
      )}

      {activeTab === 'trial' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <Tag color={bundle.trialTotals.balanced ? 'success' : 'error'}>
              {bundle.trialTotals.balanced
                ? `Cân đối Nợ - Có khớp (Phát sinh ${formatMoney(bundle.trialTotals.periodDebit)})`
                : `Phát sinh Nợ ${formatMoney(bundle.trialTotals.periodDebit)} khác Có ${formatMoney(bundle.trialTotals.periodCredit)}`}
            </Tag>
            <div style={{ fontSize: 12.5, color: '#64748B' }}>
              Cuối kỳ Nợ: {formatMoney(bundle.trialTotals.closingDebit)} · Cuối kỳ Có: {formatMoney(bundle.trialTotals.closingCredit)}
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              dataSource={bundle.trialBalance}
              rowKey="key"
              pagination={{ pageSize: 15 }}
              locale={{ emptyText: `Chưa có bút toán đã ghi Sổ Cái đến ngày ${toDate}.` }}
              columns={[
                { title: 'Tài khoản', dataIndex: 'account', key: 'account', width: 110, render: (v: string) => <span style={{ color: '#009688' }}>{v}</span> },
                { title: 'Đầu kỳ Nợ', dataIndex: 'openingDebit', key: 'openingDebit', render: (v: number) => formatMoney(v) },
                { title: 'Đầu kỳ Có', dataIndex: 'openingCredit', key: 'openingCredit', render: (v: number) => formatMoney(v) },
                { title: 'Phát sinh Nợ', dataIndex: 'periodDebit', key: 'periodDebit', render: (v: number) => formatMoney(v) },
                { title: 'Phát sinh Có', dataIndex: 'periodCredit', key: 'periodCredit', render: (v: number) => formatMoney(v) },
                { title: 'Cuối kỳ Nợ', dataIndex: 'closingDebit', key: 'closingDebit', render: (v: number, _r: TrialBalanceRow) => <span style={{ color: '#0F172A' }}>{formatMoney(v)}</span> },
                { title: 'Cuối kỳ Có', dataIndex: 'closingCredit', key: 'closingCredit', render: (v: number, _r: TrialBalanceRow) => <span style={{ color: '#0F172A' }}>{formatMoney(v)}</span> },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
};
