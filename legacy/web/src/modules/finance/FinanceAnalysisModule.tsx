import React, { useEffect, useMemo, useState } from 'react';
import { ReloadOutlined } from '@ant-design/icons';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { Button, Select, message } from '../../custom-ui';
import { getBudgetActuals, financeCashApi, financeDocumentsApi, systemApi, type FinanceCashTransaction, type FinanceDocument } from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import { getFiscalQuarterDates, getFiscalQuarterPeriod } from './ledgerCalculations';
import { quarterOptionsForFiscalYear, summarizeAnalysisPeriod, summarizeBudgetComparison, summarizeOutstandingDocuments, type AnalysisBudget, type AnalysisLedgerEntry } from './financeAnalysisRules';

const money = (value: number | null) => value === null ? 'Chưa đủ dữ liệu' : `${(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const percent = (value: number | null) => value === null ? 'Chưa đủ dữ liệu' : `${(Number((value * 100)) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`;

export const FinanceAnalysisModule: React.FC = () => {
  const [ledger, setLedger] = useState<AnalysisLedgerEntry[]>([]);
  const [cash, setCash] = useState<FinanceCashTransaction[]>([]);
  const [documents, setDocuments] = useState<FinanceDocument[]>([]);
  const [budgets, setBudgets] = useState<AnalysisBudget[] | null>(null);
  const [fiscalStart, setFiscalStart] = useState({ month: 1, day: 1 });
  const [fiscalStartConfigured, setFiscalStartConfigured] = useState(false);
  const [accountingProfileComplete, setAccountingProfileComplete] = useState(false);
  const [dataAvailable, setDataAvailable] = useState(false);
  const [selectedQuarter, setSelectedQuarter] = useState(() => getFiscalQuarterPeriod(new Date()));
  const [loading, setLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [ledgerRes, cashRes, docRes, budgetRes, profileRes] = await Promise.allSettled([
        dataService.refreshGenericData('finance_general_ledger'),
        financeCashApi.getAll(),
        financeDocumentsApi.getAll(),
        getBudgetActuals<AnalysisBudget>(),
        systemApi.getCompanyProfile(),
      ]);
      const ledgerRows = ledgerRes.status === 'fulfilled' && Array.isArray(ledgerRes.value) ? ledgerRes.value : [];
      const cashRows = cashRes.status === 'fulfilled' && Array.isArray(cashRes.value?.data?.data) ? cashRes.value.data.data : [];
      const docRows = docRes.status === 'fulfilled' && Array.isArray(docRes.value?.data?.data) ? docRes.value.data.data : [];
      const budgetRows = budgetRes.status === 'fulfilled' && Array.isArray(budgetRes.value) ? budgetRes.value : null;
      const anySuccess = ledgerRes.status === 'fulfilled' || cashRes.status === 'fulfilled' || docRes.status === 'fulfilled';
      if (!anySuccess) {
        throw new Error('Không tải được dữ liệu phân tích tài chính.');
      }
      const profile = profileRes.status === 'fulfilled' ? profileRes.value?.data?.profile : null;
      const month = Number(profile?.fiscalYearStartMonth);
      const day = Number(profile?.fiscalYearStartDay);
      const validFiscalStart = month >= 1 && month <= 12 && day >= 1 && day <= 31;
      const start = validFiscalStart ? { month, day } : { month: 1, day: 1 };
      setFiscalStart(start);
      setFiscalStartConfigured(validFiscalStart);
      setAccountingProfileComplete(Boolean(profile?.accountingProfileComplete));
      const currentPeriod = getFiscalQuarterPeriod(new Date(), start.month, start.day);
      setSelectedQuarter(current => quarterOptionsForFiscalYear(currentPeriod, 8).includes(current) ? current : currentPeriod);
      setLedger(ledgerRows);
      setCash(cashRows);
      setDocuments(docRows);
      setBudgets(budgetRows);
      setDataAvailable(true);
    } catch (error: any) {
      setLedger([]);
      setCash([]);
      setDocuments([]);
      setBudgets([]);
      setFiscalStartConfigured(false);
      setAccountingProfileComplete(false);
      setDataAvailable(false);
      message.error(error?.response?.data?.message || error?.message || 'Không tải được dữ liệu phân tích tài chính.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadData(); }, []);

  const currentFiscalQuarter = useMemo(() => getFiscalQuarterPeriod(new Date(), fiscalStart.month, fiscalStart.day), [fiscalStart]);
  const quarters = useMemo(() => quarterOptionsForFiscalYear(currentFiscalQuarter, 8), [currentFiscalQuarter]);
  const selectedIndex = quarters.indexOf(selectedQuarter);
  const previousQuarter = selectedIndex > 0 ? quarters[selectedIndex - 1] : '';
  const currentRange = useMemo(() => getQuarterRange(selectedQuarter, fiscalStart.month, fiscalStart.day), [selectedQuarter, fiscalStart]);
  const priorRange = useMemo(() => previousQuarter ? getQuarterRange(previousQuarter, fiscalStart.month, fiscalStart.day) : null, [previousQuarter, fiscalStart]);
  const current = useMemo(() => currentRange ? summarizeAnalysisPeriod(ledger, cash, currentRange) : null, [ledger, cash, currentRange]);
  const prior = useMemo(() => priorRange ? summarizeAnalysisPeriod(ledger, cash, priorRange) : null, [ledger, cash, priorRange]);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const outstanding = useMemo(() => dataAvailable ? summarizeOutstandingDocuments(documents, today) : null, [documents, today, dataAvailable]);
  const budget = useMemo(() => dataAvailable && budgets ? summarizeBudgetComparison(budgets, selectedQuarter.slice(0, 4)) : null, [budgets, selectedQuarter, dataAvailable]);

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 400 }}>Phân tích tài chính</h1>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Select value={selectedQuarter} options={quarters.map(value => ({ value, label: `Quý ${value.slice(-1)} - ${value.slice(0, 4)}` }))} onChange={setSelectedQuarter} style={{ width: 190 }} />
          <ExportMenuButton
            label="Xuất"
            fileName={`Phan_tich_tai_chinh_${selectedQuarter}`}
            title={`Báo cáo Phân tích tài chính ${selectedQuarter}`}
            getMatrix={() => ({
              headers: ['Nhóm chỉ tiêu', 'Chỉ tiêu', 'Kỳ này', 'Kỳ trước'],
              rows: [
                ['Kết quả kế toán', 'Doanh thu ghi sổ', current?.revenue ?? 0, prior?.revenue ?? 0],
                ['Kết quả kế toán', 'Chi phí ghi sổ', current?.expenses ?? 0, prior?.expenses ?? 0],
                ['Kết quả kế toán', 'Kết quả kế toán (Lãi/Lỗ)', current?.profit ?? 0, prior?.profit ?? 0],
                ['Kết quả kế toán', 'Biên lợi nhuận (%)', current?.netMargin ?? 0, prior?.netMargin ?? 0],
                ['Dòng tiền', 'Thực thu', current?.cashIn ?? 0, prior?.cashIn ?? 0],
                ['Dòng tiền', 'Thực chi', current?.cashOut ?? 0, prior?.cashOut ?? 0],
                ['Dòng tiền', 'Dòng tiền thuần', current?.netCash ?? 0, prior?.netCash ?? 0],
                ['Ngân sách', 'Ngân sách phân bổ', budget?.allocated ?? 'Chưa có dữ liệu', ''],
                ['Ngân sách', 'Thực chi ghi nhận', budget?.actualSpent ?? 'Chưa có dữ liệu', ''],
                ['Công nợ', 'Phải thu còn lại (TK 131)', outstanding?.receivable ?? 0, `Quá hạn: ${outstanding?.overdueReceivable ?? 0}`],
                ['Công nợ', 'Phải trả còn lại (TK 331)', outstanding?.payable ?? 0, `Quá hạn: ${outstanding?.overduePayable ?? 0}`],
              ],
            })}
          />
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>Làm mới</Button>
        </div>
      </div>

      {loading && !dataAvailable ? (
        <div role="status" style={{ padding: '24px 0', color: 'var(--text-muted, #64748B)', fontSize: 13 }}>Đang tải dữ liệu phân tích tài chính...</div>
      ) : null}
      {!loading && !accountingProfileComplete && <div role="status" style={{ color: '#92400E', background: '#FFFBEB', borderRadius: 6, padding: '9px 12px', marginBottom: 14, fontSize: 13 }}>{fiscalStartConfigured ? 'Chưa hoàn tất hồ sơ kế toán doanh nghiệp.' : 'Đang dùng năm tài chính theo năm dương lịch.'}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, marginBottom: 16 }}>
        <Metric title="Doanh thu ghi sổ" value={money(current?.revenue ?? null)} compare={compare(current?.revenue ?? null, prior?.revenue ?? null)} />
        <Metric title="Chi phí ghi sổ" value={money(current?.expenses ?? null)} compare={compare(current?.expenses ?? null, prior?.expenses ?? null)} />
        <Metric title="Kết quả kế toán" value={money(current?.profit ?? null)} compare={compare(current?.profit ?? null, prior?.profit ?? null)} />
        <Metric title="Biên lợi nhuận kế toán" value={percent(current?.netMargin ?? null)} compare={current?.netMargin !== null && current?.netMargin !== undefined && prior?.netMargin !== null && prior?.netMargin !== undefined ? `Kỳ trước ${percent(prior.netMargin)}` : 'Chưa đủ dữ liệu để so sánh'} />
      </div>

      <section style={panelStyle}>
        <h2 style={sectionTitle}>Dòng tiền thực tế trong kỳ</h2>
        <div style={metricGrid}>
          <Metric title="Thực thu" value={money(current?.cashIn ?? null)} compare={compare(current?.cashIn ?? null, prior?.cashIn ?? null)} />
          <Metric title="Thực chi" value={money(current?.cashOut ?? null)} compare={compare(current?.cashOut ?? null, prior?.cashOut ?? null)} />
          <Metric title="Dòng tiền thuần" value={money(current?.netCash ?? null)} compare={compare(current?.netCash ?? null, prior?.netCash ?? null)} />
          <Metric title="Số phiếu trong kỳ" value={current ? (Number(current.cashTransactionCount) || 0).toLocaleString('vi-VN') : 'Chưa đủ dữ liệu'} compare={current ? `Sổ Cái: ${(Number(current.entryCount) || 0).toLocaleString('vi-VN')} bút toán` : 'Chưa đủ dữ liệu'} />
        </div>
      </section>

      <section style={{ ...panelStyle, marginTop: 14 }}>
        <h2 style={sectionTitle}>Ngân sách năm tài chính {selectedQuarter.slice(0, 4)}</h2>
        {!budget || budget.recordCount === 0
          ? <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>{budget ? 'Chưa có bản ghi ngân sách cho năm tài chính này.' : 'Chưa tải được dữ liệu ngân sách.'}</div>
          : <>
            <div style={metricGrid}>
              <Metric title="Ngân sách đã phân bổ" value={money(budget.allocated)} compare={`${budget.recordCount} bản ghi ngân sách`} />
              <Metric title="Thực chi đã ghi nhận" value={money(budget.actualSpent)} compare="Gồm số ban đầu, phiếu chi và chi phí ghi sổ chưa tính trong phiếu" />
              <Metric title="Chênh lệch còn lại" value={money(budget.variance)} compare={budget.variance < 0 ? 'Số thực chi đã ghi nhận vượt hạn mức' : 'Ngân sách trừ số thực chi đã ghi nhận'} />
            </div>
            <div style={{ marginTop: 12 }}>
              {budget.byDepartment.map(item => <div key={item.department} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 1fr) auto auto', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border-color, #E2E8F0)', color: 'var(--text-secondary, #475569)', fontSize: 13 }}>
                <span>{item.department}</span><span>Ngân sách {money(item.allocated)}</span><span>Đã ghi nhận {money(item.actualSpent)}</span>
              </div>)}
            </div>
          </>}
      </section>

      <section style={{ ...panelStyle, marginTop: 14 }}>
        <h2 style={sectionTitle}>Công nợ tại ngày {new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</h2>
        <div style={metricGrid}>
          <Metric title={`Phải thu${outstanding ? ` (${outstanding.receivableCount} chứng từ)` : ''}`} value={money(outstanding?.receivable ?? null)} compare={`Quá hạn ${money(outstanding?.overdueReceivable ?? null)}`} />
          <Metric title={`Phải trả${outstanding ? ` (${outstanding.payableCount} chứng từ)` : ''}`} value={money(outstanding?.payable ?? null)} compare={`Quá hạn ${money(outstanding?.overduePayable ?? null)}`} />
        </div>
        <div style={{ marginTop: 14, color: 'var(--text-muted, #64748B)', fontSize: 13 }}>Phải thu theo đối tác</div>
        {!outstanding?.receivablesByPartner.length
          ? <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13, marginTop: 8 }}>{outstanding ? 'Chưa có chứng từ phải thu còn số dư.' : 'Chưa tải được dữ liệu công nợ.'}</div>
          : <div style={{ marginTop: 6 }}>
            {outstanding.receivablesByPartner.slice(0, 5).map(item => <div key={item.partner} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 1fr) auto auto', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border-color, #E2E8F0)', color: 'var(--text-secondary, #475569)', fontSize: 13 }}>
              <span>{item.partner} - {item.count} chứng từ</span><span>{money(item.amount)}</span><span style={{ color: 'var(--text-muted, #64748B)' }}>Quá hạn {money(item.overdue)}</span>
            </div>)}
          </div>}
      </section>
    </div>
  );
};

function getQuarterRange(period: string, startMonth: number, startDay: number) {
  const match = /^(\d{4})-Q[1-4]$/.exec(period);
  if (!match) return null;
  return getFiscalQuarterDates(period, startMonth, startDay);
}

function compare(current: number | null, previous: number | null) {
  if (current === null || previous === null) return 'Chưa đủ dữ liệu để so sánh';
  const change = current - previous;
  return `${change > 0 ? '+' : ''}${(Number(change) || 0).toLocaleString('vi-VN')} ₫ so với kỳ trước`;
}

function Metric({ title, value, compare: comparison }: { title: string; value: string; compare: string }) {
  return <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 16px', minWidth: 0 }}>
    <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 12.5 }}>{title}</div>
    <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 19, marginTop: 4, overflowWrap: 'anywhere' }}>{value}</div>
  </div>;
}

const panelStyle: React.CSSProperties = { background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 };
const sectionTitle: React.CSSProperties = { margin: 0, color: 'var(--text-primary, #0F172A)', fontSize: 15, fontWeight: 400 };
const noteStyle: React.CSSProperties = { color: 'var(--text-muted, #64748B)', fontSize: 13, margin: '5px 0 12px' };
const metricGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 };
const labelStyle: React.CSSProperties = { color: 'var(--text-primary, #0F172A)', marginBottom: 4 };
