import React, { useEffect, useMemo, useState } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { ArrowDownOutlined, ArrowUpOutlined, ReloadOutlined } from '@ant-design/icons';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { useNavigate } from 'react-router-dom';
import { Button, DatePicker, Progress, Select, message } from '../../custom-ui';
import { financeOverviewApi, FinanceOverviewSummary, financePaymentAccountsApi, FinancePaymentAccount } from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import { FinanceOverviewPeriod, getFinanceOverviewDateRange } from './financeOverviewRules';
import { QuickAccountingButton } from './AccountingProcessFlow';

interface CategoryTotal {
  name: string;
  amount: number;
}

const formatMoney = (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫`;

const todayInVietnam = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

const emptySummary: FinanceOverviewSummary = {
  cash: { income: 0, expense: 0, pending: 0, categories: [], monthly: [], flows: [], accounts: [] },
  documents: { receivable: 0, overdueReceivable: 0, payable: 0, overduePayable: 0, sales: 0, purchases: 0 },
};

export const FinanceOverviewModule: React.FC = () => {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<FinanceOverviewSummary>(emptySummary);
  const [paymentAccounts, setPaymentAccounts] = useState<FinancePaymentAccount[]>([]);
  const [inventory, setInventory] = useState<Array<{ key: string; name: string; stockQty: number; unitPrice: number }>>([]);
  const requestId = React.useRef(0);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [inventoryFailed, setInventoryFailed] = useState(false);
  const [updatedAt, setUpdatedAt] = useState('');
  const [period, setPeriod] = useState<FinanceOverviewPeriod>('month');
  const [dateRange, setDateRange] = useState(() => getFinanceOverviewDateRange('month', todayInVietnam()));

  const loadData = async () => {
    const id = ++requestId.current;
    setLoading(true);
    setLoadFailed(false);
    setInventoryFailed(false);
    try {
      const [summaryResponse, accountResponse] = await Promise.all([
        financeOverviewApi.getSummary({ dateFrom: dateRange.dateFrom || undefined, dateTo: dateRange.dateTo || undefined }),
        financePaymentAccountsApi.getAccounts(),
      ]);
      if (id !== requestId.current) return;
      const docs = summaryResponse.data?.documents;
      if (!docs || [docs.receivable, docs.payable, docs.overdueReceivable, docs.overduePayable, docs.sales, docs.purchases,
        summaryResponse.data?.cash?.income, summaryResponse.data?.cash?.expense, summaryResponse.data?.cash?.pending]
        .some(value => value == null || !Number.isFinite(Number(value)))) throw new Error('Thiếu số liệu tài chính.');
      if (!Array.isArray(summaryResponse.data?.cash?.categories) || !Array.isArray(summaryResponse.data?.cash?.monthly) || !Array.isArray(accountResponse.data?.accounts)) {
        throw new Error('Dữ liệu tổng quan tài chính không hợp lệ.');
      }
      setSummary(summaryResponse.data);
      setUpdatedAt(new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }));
      setPaymentAccounts(accountResponse.data.accounts);
      try {
        await dataService.refreshGenericData('finance_inventory');
        if (id !== requestId.current) return;
        setInventory(dataService.getGenericData('finance_inventory') as Array<{ key: string; name: string; stockQty: number; unitPrice: number }>);
      } catch {
        if (id !== requestId.current) return;
        setInventoryFailed(true);
        setInventory([]);
      }
    } catch (error: any) {
      if (id !== requestId.current) return;
      setLoadFailed(true);
      message.error(error?.response?.data?.message || 'Không tải được tổng quan tài chính. Vui lòng thử lại.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    return () => { requestId.current += 1; };
  }, [dateRange.dateFrom, dateRange.dateTo]);

  const income = Number(summary.cash.income) || 0;
  const expense = Number(summary.cash.expense) || 0;
  const pending = Number(summary.cash.pending) || 0;
  const isNonOperatingInflow = (name: string) => /(vốn góp|góp vốn|chủ sở hữu|cổ đông|411|chuyển khoản nội bộ|chuyển quỹ|rút tiền|nộp tiền quỹ|hoàn tạm ứng|tạm ứng|vay vốn|giải ngân)/i.test(String(name || ''));
  const revenueBreakdown = useMemo(() => summary.cash.categories.filter(item => item.type === 'Thu' && !isNonOperatingInflow(item.name)).map(({ name, amount }) => ({ name, amount })).sort((a, b) => b.amount - a.amount), [summary.cash.categories]);
  const nonOperatingInflowBreakdown = useMemo(() => summary.cash.categories.filter(item => item.type === 'Thu' && isNonOperatingInflow(item.name)).map(({ name, amount }) => ({ name, amount })).sort((a, b) => b.amount - a.amount), [summary.cash.categories]);
  const operatingIncome = useMemo(() => revenueBreakdown.reduce((s, r) => s + r.amount, 0), [revenueBreakdown]);
  const nonOperatingIncome = useMemo(() => nonOperatingInflowBreakdown.reduce((s, r) => s + r.amount, 0), [nonOperatingInflowBreakdown]);
  const expenseBreakdown = useMemo(() => summary.cash.categories.filter(item => item.type === 'Chi').map(({ name, amount }) => ({ name, amount })).sort((a, b) => b.amount - a.amount), [summary.cash.categories]);
  const outstandingReceivable = Number(summary.documents.receivable) || 0;
  const overdueReceivable = Number(summary.documents.overdueReceivable) || 0;
  const outstandingPayable = Number(summary.documents.payable) || 0;
  const overduePayable = Number(summary.documents.overduePayable) || 0;
  const cashBalance = paymentAccounts.filter((account) => account.source === 'petty').reduce((sum, account) => sum + (Number(account.currentBalance ?? account.balance) || 0), 0);
  const bankBalance = paymentAccounts.filter((account) => account.source === 'bank').reduce((sum, account) => sum + (Number(account.currentBalance ?? account.balance) || 0), 0);
  const salesTotal = Number(summary.documents.sales) || 0;
  const purchaseTotal = Number(summary.documents.purchases) || 0;
  const monthlyCash = summary.cash.monthly.slice(-12).map(item => ({ ...item, label: item.month }));
  const inventoryRows = useMemo(() => inventory.filter(item => Number(item.stockQty) > 0)
    .map(item => ({ ...item, value: Number(item.stockQty) * Number(item.unitPrice) }))
    .sort((a, b) => b.value - a.value), [inventory]);
  const inventoryValue = inventoryRows.reduce((sum, item) => sum + item.value, 0);

  const changePeriod = (value: string) => {
    const nextPeriod = value as FinanceOverviewPeriod;
    setPeriod(nextPeriod);
    if (nextPeriod !== 'custom') setDateRange(getFinanceOverviewDateRange(nextPeriod, todayInVietnam()));
  };

  const renderBreakdown = (items: CategoryTotal[], total: number, color: string, emptyText: string) => (
    items.length ? (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {items.map((item) => {
          const percentage = total > 0 ? Math.round((item.amount / total) * 1000) / 10 : 0;
          return (
            <div key={item.name}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, marginBottom: 4 }}>
                <span style={{ color: 'var(--text-primary, #0F172A)' }}>{item.name}</span>
                <span style={{ color, whiteSpace: 'nowrap' }}>{formatMoney(item.amount)} ({percentage}%)</span>
              </div>
              <Progress percent={percentage} strokeColor={color} showInfo={false} />
            </div>
          );
        })}
      </div>
    ) : <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>{emptyText}</div>
  );

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="ledger" /></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h1 style={{ margin: 0, color: 'var(--text-primary, #0F172A)', fontSize: 20 }}>Tổng quan tài chính</h1>
          <HelpGuideButton guideKey="finance_overview" />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Select aria-label="Khoảng thời gian tổng quan" value={period} onChange={changePeriod} style={{ minWidth: 160 }} options={[
            { value: 'all', label: 'Toàn thời gian' }, { value: 'day', label: 'Hôm nay' }, { value: 'week', label: 'Tuần này' },
            { value: 'month', label: 'Tháng này' }, { value: 'quarter', label: 'Quý này' }, { value: 'year', label: 'Năm nay' }, { value: 'custom', label: 'Tùy chọn' },
          ]} />
          <DatePicker aria-label="Từ ngày tổng quan" placeholder="Từ ngày" disabled={period !== 'custom'} value={dateRange.dateFrom} onChange={(dateStr) => { setPeriod('custom'); setDateRange(current => ({ ...current, dateFrom: dateStr })); }} style={{ width: 160 }} />
          <DatePicker aria-label="Đến ngày tổng quan" placeholder="Đến ngày" disabled={period !== 'custom'} value={dateRange.dateTo} onChange={(dateStr) => { setPeriod('custom'); setDateRange(current => ({ ...current, dateTo: dateStr })); }} style={{ width: 160 }} />
          {!loading && !loadFailed && <ExportMenuButton
            label="Xuất"
            fileName={`Tong_quan_tai_chinh_${period}`}
            title="Tổng quan tài chính doanh nghiệp"
            getMatrix={() => ({
              headers: ['Chỉ tiêu tài chính', 'Giá trị (VND)', 'Ghi chú'],
              rows: [
                ['Thực thu trong khoảng chọn', income, `${dateRange.dateFrom || ''} đến ${dateRange.dateTo || ''}`],
                ['Thực chi trong khoảng chọn', expense, `${dateRange.dateFrom || ''} đến ${dateRange.dateTo || ''}`],
                ['Dòng tiền thuần', income - expense, ''],
                ['Chứng từ chờ duyệt', pending, 'Phiếu thu chi chưa hoàn thành'],
                ['Tiền mặt tại quỹ', cashBalance, `${paymentAccounts.filter((a) => a.source === 'petty').length} quỹ hoạt động`],
                ['Tiền gửi ngân hàng', bankBalance, `${paymentAccounts.filter((a) => a.source === 'bank').length} tài khoản hoạt động`],
                ['Phải thu còn lại (TK 131)', outstandingReceivable, `Quá hạn: ${(Number(overdueReceivable) || 0).toLocaleString('vi-VN')} đ`],
                ['Phải trả còn lại (TK 331)', outstandingPayable, `Quá hạn: ${(Number(overduePayable) || 0).toLocaleString('vi-VN')} đ`],
                ['Tổng giá trị tồn kho', inventoryFailed ? 'Chưa tải được' : inventoryValue, inventoryFailed ? 'Không có dữ liệu mới' : `${inventoryRows.length} mặt hàng`],
              ],
            })}
          />}
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>Làm mới</Button>
        </div>
      </div>
      {loading ? <div role="status">Đang cập nhật dữ liệu tài chính…</div> : loadFailed ?
        <div role="alert">Không tải được số liệu. Kiểm tra lại kỳ đã chọn hoặc bấm Làm mới.</div> : <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: 12, marginBottom: 18 }}>
        {[
          { label: 'Phải thu quá hạn', total: outstandingReceivable, late: overdueReceivable, route: '/admin/finance/sales/debt' },
          { label: 'Phải trả quá hạn', total: outstandingPayable, late: overduePayable, route: '/admin/finance/purchasing/debt' },
        ].map(({label, total, late, route}) => (
          <button type="button" key={route} onClick={() => navigate(route)}
            style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'var(--text-primary, #0F172A)', padding: 16, borderRadius: 8, background: 'var(--bg-surface, #FFF)', border: '1px solid var(--border-color, #E2E8F0)' }}>
            <span>{label}</span>
            <span style={{ display: 'block', fontSize: 20, margin: '6px 0', color: late > 0 ? '#B45309' : 'inherit' }}>{formatMoney(late)}</span>
            <span>{total > 0 ? (late / total).toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 2 }) + ' số dư' : 'Không có dư nợ'} - Xem đối chiếu</span>
          </button>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 18 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Thực thu trong khoảng chọn</div>
          <div style={{ fontSize: 24, color: '#16A34A', marginTop: 4 }}>+{formatMoney(income)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Thực chi trong khoảng chọn</div>
          <div style={{ fontSize: 24, color: '#DC2626', marginTop: 4 }}>-{formatMoney(expense)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Dòng tiền thuần trong khoảng chọn</div>
          <div style={{ fontSize: 24, color: income - expense >= 0 ? '#009688' : '#DC2626', marginTop: 4 }}>{income - expense >= 0 ? '+' : ''}{formatMoney(income - expense)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Chứng từ chờ duyệt</div>
          <div style={{ fontSize: 24, color: '#D97706', marginTop: 4 }}>{pending}</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 18 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tiền mặt tại quỹ</div>
          <div style={{ fontSize: 21, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(cashBalance)}</div>
          <Button type="link" onClick={() => navigate('/admin/finance/cash/flow')} style={{ paddingLeft: 0, marginTop: 4 }}>Mở dòng tiền</Button>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tiền gửi ngân hàng</div>
          <div style={{ fontSize: 21, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(bankBalance)}</div>
          <Button type="link" onClick={() => navigate('/admin/finance/cash/flow')} style={{ paddingLeft: 0, marginTop: 4 }}>Mở dòng tiền</Button>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Phải thu còn lại</div>
          <div style={{ fontSize: 21, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(outstandingReceivable)}</div>
          <Button type="link" onClick={() => navigate('/admin/finance/sales/debt')} style={{ paddingLeft: 0, marginTop: 4 }}>Mở chứng từ phải thu</Button>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Phải trả còn lại</div>
          <div style={{ fontSize: 21, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(outstandingPayable)}</div>
          <Button type="link" onClick={() => navigate('/admin/finance/purchasing/debt')} style={{ paddingLeft: 0, marginTop: 4 }}>Mở chứng từ phải trả</Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 18 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Giá trị chứng từ bán hàng</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>{formatMoney(salesTotal)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Giá trị chứng từ mua hàng</div>
          <div style={{ fontSize: 22, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(purchaseTotal)}</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, marginBottom: 18 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 20 }}>
          <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 7 }}><ArrowDownOutlined style={{ color: '#16A34A' }} /> Cơ cấu thu hoạt động kinh doanh</div>
          {renderBreakdown(revenueBreakdown, operatingIncome, '#16A34A', 'Chưa có khoản thu hoạt động kinh doanh.')}
          {nonOperatingInflowBreakdown.length > 0 && (
            <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 10 }}>
                Thu tài chính, vốn góp chủ sở hữu (TK 411) và nội bộ (tách riêng khỏi doanh thu): {formatMoney(nonOperatingIncome)}
              </div>
              {renderBreakdown(nonOperatingInflowBreakdown, nonOperatingIncome, '#0284C7', '')}
            </div>
          )}
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 20 }}>
          <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 7 }}><ArrowUpOutlined style={{ color: '#DC2626' }} /> Cơ cấu thực chi</div>
          {renderBreakdown(expenseBreakdown, expense, '#DC2626', 'Chưa có phiếu chi hoàn thành.')}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, marginBottom: 18 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 20 }}>
          <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 14 }}>Dòng tiền theo tháng trong khoảng chọn</div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, monthlyCash.length)}, minmax(20px, 1fr))`, alignItems: 'end', gap: 8, height: 180, borderBottom: '1px solid #CBD5E1', paddingTop: 12 }}>
            {monthlyCash.map(month => {
              const ceiling = Math.max(1, ...monthlyCash.flatMap(item => [item.income, item.expense]));
              return <div key={month.label} title={`${month.label}: Thu ${formatMoney(month.income)} - Chi ${formatMoney(month.expense)}`} style={{ height: '100%', display: 'flex', alignItems: 'end', justifyContent: 'center', gap: 3 }}>
                <div style={{ width: '38%', minHeight: month.income ? 2 : 0, height: `${month.income / ceiling * 100}%`, background: '#10B981', borderRadius: '3px 3px 0 0' }} />
                <div style={{ width: '38%', minHeight: month.expense ? 2 : 0, height: `${month.expense / ceiling * 100}%`, background: '#FB923C', borderRadius: '3px 3px 0 0' }} />
              </div>;
            })}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, monthlyCash.length)}, minmax(20px, 1fr))`, gap: 8, marginTop: 6, fontSize: 10, color: 'var(--text-muted, #64748B)', textAlign: 'center' }}>{monthlyCash.map(month => <span key={month.label}>{month.label}</span>)}</div>
          <div style={{ display: 'flex', gap: 16, fontSize: 12, marginTop: 12 }}><span style={{ color: '#059669' }}>● Thu hoàn thành</span><span style={{ color: '#F97316' }}>● Chi hoàn thành</span></div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 20 }}>
          <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 8 }}>Hàng hóa tồn kho</div>
          <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)', marginBottom: 12 }}>{inventoryFailed ? 'Chưa tải được tồn kho' : formatMoney(inventoryValue)}</div>
          {inventoryRows.slice(0, 5).map(item => <div key={item.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '7px 0', borderBottom: '1px solid var(--border-color, #E2E8F0)', fontSize: 12 }}><span>{item.name}</span><span>{Number(item.stockQty).toLocaleString('vi-VN')} - {formatMoney(item.value)}</span></div>)}
          {!inventoryFailed && !inventoryRows.length && <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>Chưa có hàng tồn kho.</div>}
          <Button type="link" onClick={() => navigate('/admin/finance/inventory')} style={{ paddingLeft: 0, marginTop: 8 }}>Mở kho hàng</Button>
        </div>
      </div>

      <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Nghiệp vụ kế toán nhanh</div>
          <QuickAccountingButton />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button onClick={() => navigate('/admin/finance/cash/transactions')}>Thu, chi tiền</Button>
          <Button onClick={() => navigate('/admin/finance/sales/orders')}>Chứng từ bán hàng</Button>
          <Button onClick={() => navigate('/admin/finance/purchasing/orders')}>Chứng từ mua hàng</Button>
          <Button onClick={() => navigate('/admin/finance/e-invoice')}>Hóa đơn điện tử</Button>
          <Button onClick={() => navigate('/admin/finance/general/ledger?tab=opening')}>Số dư ban đầu</Button>
          <Button onClick={() => navigate('/admin/finance/general/ledger?tab=reconcile')}>Đối chiếu sổ sách</Button>
          <Button onClick={() => navigate('/admin/finance/tax/declaration')}>Khai thuế và HTKK</Button>
        </div>
      </div>
      </>}
    </div>
  );
};
