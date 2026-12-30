import React, { useState, useEffect } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import {
  TeamOutlined,
  DollarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloudServerOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { OsSidebarSvgIcon } from '../../os/osSidebarIcons';
import { dataService, WorkflowItem } from '../../services/dataService';
import { dashboardApi, generalLedgerApi, type DashboardStatsData } from '../../api/endpoints';
import { useCompanyName } from '../../hooks/useCompanyName';
import { useAuth } from '../../context/AuthContext';
import { todayVietnamIso } from '../../utils/vnDate';
import { GuidedPurchaseWizardModal } from '../../modules/finance/GuidedPurchaseWizardModal';
import { InputEInvoiceCreateModal } from '../../modules/finance/InputEInvoicePanel';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const companyName = useCompanyName();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [serverStats, setServerStats] = useState<DashboardStatsData | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [compilerChecks, setCompilerChecks] = useState<any[]>([]);
  const [compilerError, setCompilerError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [guidedPurchaseOpen, setGuidedPurchaseOpen] = useState(false);
  const [practiceSandboxOpen, setPracticeSandboxOpen] = useState(false);
  const [droppedFile, setDroppedFile] = useState<File | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [importInvoiceOpen, setImportInvoiceOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinSlotIndex, setPinSlotIndex] = useState<0 | 1>(0);
  const [pinLabelInput, setPinLabelInput] = useState('');
  const [pinPathInput, setPinPathInput] = useState('/admin/finance/cash/bank/accounts');
  const [loading, setLoading] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window === 'undefined' ? 1024 : window.innerWidth));

  // Blueprint V2 Page 2 & 10: 2 default shortcuts by role, user can pin/rename without reordering during work
  const roleDefaultShortcuts = React.useMemo<Array<{ label: string; path: string }>>(() => {
    const pos = String((user as any)?.position || (user as any)?.roleCode || '').toLowerCase();
    if (/kho|warehouse/.test(pos)) {
      return [
        { label: 'Nhận hàng', path: '/admin/finance/inventory/import' },
        { label: 'Kiểm kê', path: '/admin/assets/audit' },
      ];
    }
    if (/thu ngan|cashier/.test(pos)) {
      return [
        { label: 'Thu tiền', path: '/admin/finance/cash/transactions?type=Thu' },
        { label: 'Đóng ca', path: '/admin/finance/cash/audit' },
      ];
    }
    if (/nhan su|hr/.test(pos)) {
      return [
        { label: 'Tiếp nhận', path: '/admin/hr/employees' },
        { label: 'Chốt công', path: '/admin/attendance/timesheet/summary' },
      ];
    }
    if (/mua|purchas/.test(pos)) {
      return [
        { label: 'Thêm tệp', path: '/admin/finance/purchasing/input-invoices' },
        { label: 'Chờ hóa đơn', path: '/admin/finance/purchasing/orders' },
      ];
    }
    return [
      { label: 'Đối chiếu', path: '/admin/finance/cash/bank/accounts' },
      { label: 'Kiểm tra kỳ', path: '/admin/finance/general/profit-loss' },
    ];
  }, [user]);

  const pinStorageKey = `kiyovn_v2_pinned_shortcuts_${user?.id || 'default'}`;
  const [pinnedShortcuts, setPinnedShortcuts] = useState<Array<{ label: string; path: string }>>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(`kiyovn_v2_pinned_shortcuts_${user?.id || 'default'}`) || 'null');
      if (Array.isArray(raw) && raw.length === 2 && raw.every((x: any) => x?.label && x?.path)) return raw;
    } catch {}
    return roleDefaultShortcuts;
  });

  const PINNABLE_ROUTES = [
    { value: '/admin/finance/cash/bank/accounts', label: 'Đối chiếu ngân hàng' },
    { value: '/admin/finance/general/profit-loss', label: 'Kiểm tra kỳ và Khóa sổ' },
    { value: '/admin/finance/purchasing/input-invoices', label: 'Hộp hóa đơn đầu vào' },
    { value: '/admin/finance/purchasing/orders', label: 'Chứng từ mua hàng' },
    { value: '/admin/finance/sales/orders', label: 'Chứng từ bán hàng' },
    { value: '/admin/finance/e-invoice/list', label: 'Hóa đơn điện tử đầu ra' },
    { value: '/admin/finance/tax/declaration', label: 'Khai thuế và HTKK' },
    { value: '/admin/finance/inventory/import', label: 'Nhập xuất kho' },
    { value: '/admin/workflows/requests', label: 'Hồ sơ chờ duyệt' },
    { value: '/admin/hr/employees', label: 'Hồ sơ nhân sự' },
    { value: '/admin/attendance/timesheet/summary', label: 'Chốt công' },
    { value: '/admin/users', label: 'Người dùng và quyền' },
  ];

  const openPinEditor = (idx: 0 | 1) => {
    setPinSlotIndex(idx);
    setPinLabelInput(pinnedShortcuts[idx]?.label || '');
    setPinPathInput(pinnedShortcuts[idx]?.path || '/admin/finance/cash/bank/accounts');
    setPinModalOpen(true);
  };

  const savePinnedShortcut = () => {
    const cleanLabel = pinLabelInput.trim();
    if (!cleanLabel) {
      message.warning('Nhập tên hiển thị cho lối tắt.');
      return;
    }
    const next = [...pinnedShortcuts];
    next[pinSlotIndex] = { label: cleanLabel, path: pinPathInput };
    setPinnedShortcuts(next);
    try { localStorage.setItem(pinStorageKey, JSON.stringify(next)); } catch {}
    setPinModalOpen(false);
    message.success(`Đã ghim lối tắt "${cleanLabel}".`);
  };

  useEffect(() => {
    const sp = new URLSearchParams(location.search || '');
    if (sp.get('guidedPurchase') === '1') {
      setDroppedFile(null);
      setGuidedPurchaseOpen(true);
      sp.delete('guidedPurchase');
      const next = sp.toString();
      navigate(`${location.pathname}${next ? `?${next}` : ''}`, { replace: true });
    }
  }, [location.search, location.pathname, navigate]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [statsRes, compilerRes] = await Promise.allSettled([
        dashboardApi.getStats(),
        isAdmin ? generalLedgerApi.getAccountingCompiler() : Promise.resolve({ data: { checks: [] } }),
      ]);
      if (statsRes.status === 'fulfilled' && statsRes.value.data) {
        setServerStats(statsRes.value.data);
        setStatsError(null);
      } else {
        setStatsError('Chưa tải được dữ liệu thống kê.');
      }
      if (compilerRes.status === 'fulfilled') {
        const list = Array.isArray((compilerRes.value as any)?.data?.checks) ? (compilerRes.value as any).data.checks : [];
        setCompilerChecks(list.filter((c: any) => ['ERROR', 'WARNING', 'REVIEW'].includes(String(c.status || ''))));
        setCompilerError(null);
      } else {
        setCompilerError('Chưa tải được kết quả kiểm tra sổ sách.');
      }
      if (statsRes.status === 'fulfilled' && compilerRes.status === 'fulfilled') {
        setLastSyncedAt(new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }));
      }
    } finally {
      setLoading(false);
    }
    const localWfs = dataService.getWorkflows();
    setWorkflows(localWfs);
  };

  useEffect(() => {
    loadData();
    const unsub = dataService.subscribe(loadData);
    return unsub;
  }, []);

  useEffect(() => {
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const openWorkflowQueue = (wf?: any) => {
    const reqId = String(wf?.id || wf?.key || '').trim();
    const code = String(wf?.code || '').trim();
    const params = new URLSearchParams();
    if (reqId) params.set('requestId', reqId);
    if (code) params.set('code', code);
    const qs = params.toString();
    if (wf?.code || wf?.title) {
      message.info(`Đang mở hồ sơ ${wf.code || wf.title}.`);
    }
    navigate(`/admin/workflows/requests${qs ? `?${qs}` : ''}`);
  };

  // Never replace an empty list returned by the server with stale local pending workflows.
  const hasServerPending = Boolean(serverStats && Array.isArray(serverStats.pendingWorkflows));
  const pendingList = hasServerPending
    ? serverStats!.pendingWorkflows!
    : (statsError ? [] : workflows.filter((w) => w.status === 'Đang xử lý'));

  const totalEmp = serverStats ? (serverStats.totalEmployees ?? 0) : null;
  const newEmp = serverStats ? (serverStats.newEmployeesThisMonth ?? 0) : 0;
  const revenue = serverStats ? (serverStats.monthlyRevenue ?? 0) : null;
  const activeUsers = serverStats ? (serverStats.activeUsers ?? 0) : null;
  const pendingCount = serverStats ? (serverStats.pendingApprovalsCount ?? pendingList.length) : (statsError ? null : pendingList.length);

  const formatMoney = (amount: number | null) => {
    if (amount === null) return statsError ? 'Chưa tải được' : '...';
    if (amount >= 1000000000) return `${(amount / 1000000000).toFixed(2)} tỷ ₫`;
    if (amount >= 1000000) return `${(amount / 1000000).toFixed(1)} tr ₫`;
    return `${(Number(amount) || 0).toLocaleString('vi-VN')} ₫`;
  };

  const stats = [
    {
      title: 'Tổng số cán bộ nhân viên',
      value: totalEmp === null ? (statsError ? 'Chưa tải được' : '...') : `${totalEmp} nhân sự`,
      change: totalEmp === null ? 'Bấm thử lại để cập nhật' : (newEmp > 0 ? `+${newEmp} tuyển dụng mới` : 'Hồ sơ nhân sự'),
      icon: <TeamOutlined style={{ fontSize: 20, color: '#009688' }} />,
      bg: '#E0F2F1',
      link: '/admin/hr/employees',
    },
    {
      title: 'Doanh thu phát sinh thực tế',
      value: formatMoney(revenue),
      change: revenue === null ? 'Chưa tải được doanh thu' : (revenue > 0 ? 'Thu chi tài chính thực tế' : 'Chưa có phát sinh thu'),
      icon: <DollarOutlined style={{ fontSize: 20, color: '#10B981' }} />,
      bg: '#D1FAE5',
      link: '/admin/finance/overview',
    },
    {
      title: 'Hồ sơ chờ phê duyệt',
      value: pendingCount === null ? 'Chưa tải được' : `${pendingCount} hồ sơ`,
      change: pendingCount === null ? 'Chưa xác định' : (pendingCount > 0 ? 'Cần giải quyết' : 'Không còn việc chờ'),
      icon: <ClockCircleOutlined style={{ fontSize: 20, color: '#F59E0B' }} />,
      bg: '#FEF3C7',
      link: '/admin/workflows/requests',
    },
    {
      title: 'Tài khoản đang hoạt động',
      value: activeUsers === null ? (statsError ? 'Chưa tải được' : '...') : `${activeUsers} tài khoản`,
      change: 'Được phép đăng nhập hệ thống',
      icon: <CheckCircleOutlined style={{ fontSize: 20, color: '#6366F1' }} />,
      bg: '#EEF2FF',
      link: '/admin/users',
    },
  ];

  const quickActions = [
    { label: 'Thêm nhân viên mới', path: '/admin/hr/employees' },
    { label: 'Tạo đơn mua hàng', path: '/admin/finance/purchasing/orders' },
    { label: 'Lập chứng từ bán hàng', path: '/admin/finance/sales/orders' },
    { label: 'Lập hóa đơn điện tử', path: '/admin/finance/e-invoice/list' },
    { label: 'Đặt phòng họp hội nghị', path: '/admin/meeting-rooms/calendar' },
    { label: 'Đám mây Cloud Drive', path: '/admin/files' },
    { label: 'Tùy biến giao diện', path: '/admin/settings/appearance' },
  ];

  const recentLogs = serverStats?.recentAuditLogs && serverStats.recentAuditLogs.length > 0
    ? serverStats.recentAuditLogs
    : dataService.getAuditLogs().slice(0, 6).map((l) => ({
        key: l.key,
        time: l.timestamp ? l.timestamp.slice(11, 16) : 'Vừa xong',
        action: `${l.action}: ${l.detail}`,
        type: l.module,
        user: l.user,
      }));
  const isCompactLayout = viewportWidth <= 992;

  return (
    <div className="kiyovn-dashboard-page" style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="all" title="Cảnh báo nghiệp vụ toàn hệ thống" /></div>
      {/* System Health Banner */}
      <div
        className="kiyovn-dashboard-banner"
        style={{
          background: 'linear-gradient(135deg, #004D40 0%, #00796B 100%)',
          color: '#FFFFFF',
          borderRadius: 8,
          padding: '14px 20px',
          marginBottom: 20,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
          minWidth: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 240px' }}>
          <CloudServerOutlined style={{ fontSize: 24, color: '#A7F3D0', flexShrink: 0 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15, whiteSpace: 'normal', wordBreak: 'break-word' }}>
              Hôm nay / {companyName || 'KiyoERP'} / Tháng {todayVietnamIso().slice(5, 7)}-{todayVietnamIso().slice(0, 4)}
            </div>
            <div style={{ fontSize: 12, color: '#E0F2F1', whiteSpace: 'normal', wordBreak: 'break-word', marginTop: 2 }}>
              {statsError
                ? `${statsError} Chưa thể hiển thị số liệu 0 thay cho dữ liệu lỗi.`
                : `${activeUsers ?? '...'} tài khoản hoạt động - ${pendingCount ?? '...'} hồ sơ chờ xử lý - Thu tháng ${formatMoney(revenue)}`}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
          <div className="kiyovn-dashboard-banner-actions" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {statsError && (
              <Button
                loading={loading}
                onClick={() => void loadData()}
                style={{ background: 'rgba(255,255,255,0.2)', borderColor: 'rgba(255,255,255,0.45)', color: '#FFFFFF' }}
              >
                Thử lại
              </Button>
            )}
            <Button
              onClick={() => setPracticeSandboxOpen(true)}
              style={{ background: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.32)', color: '#FFFFFF' }}
            >
              Thử với mẫu
            </Button>
            <Button
              onClick={() => setGuidedPurchaseOpen(true)}
              style={{ background: 'rgba(255,255,255,0.15)', borderColor: 'rgba(255,255,255,0.35)', color: '#FFFFFF' }}
            >
              Thêm phiếu mua
            </Button>
            <Button
              type="primary"
              onClick={() => setImportInvoiceOpen(true)}
              style={{ backgroundColor: '#10B981', borderColor: '#10B981' }}
            >
              Nhập chứng từ
            </Button>
          </div>
        </div>
      </div>

      {/* V2 Today Unified Dropzone (XML, PDF, Image -> Guided Purchase Wizard) */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDropActive(true); }}
        onDragLeave={() => setDropActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDropActive(false);
          const f = e.dataTransfer?.files?.[0];
          if (!f) return;
          setDroppedFile(f);
          setGuidedPurchaseOpen(true);
        }}
        onClick={() => { setDroppedFile(null); setGuidedPurchaseOpen(true); }}
        style={{
          padding: '12px 16px',
          marginBottom: 16,
          borderRadius: 8,
          border: `1px dashed ${dropActive ? '#009688' : 'var(--border-color, #CBD5E1)'}`,
          background: dropActive ? '#F0FDFA' : 'var(--bg-surface, #FFFFFF)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          cursor: 'pointer',
          fontSize: 13.5,
          color: 'var(--text-secondary, #475569)',
        }}
      >
        <span>
          <UploadOutlined style={{ color: '#009688', marginRight: 8 }} />
          Kéo thả tệp hóa đơn XML, PDF hoặc ảnh vào đây để tự đọc, so khớp phiếu mua và kiểm tra thuế
        </span>
        <span style={{ fontSize: 12.5, color: '#009688' }}>Chọn tệp hoặc lập nháp →</span>
      </div>

      {/* V2 Today Priority Queue (real accounting compiler + workflow pending items) */}
      <div className="kiyovn-dashboard-card" style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 20px', marginBottom: 18, width: '100%', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>
            Việc cần xử lý ({compilerChecks.length + pendingList.length})
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {pinnedShortcuts.map((sc, idx) => (
              <Button key={`${sc.path}-${idx}`} type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => navigate(sc.path)}>
                {sc.label}
              </Button>
            ))}
            <Button onClick={() => openPinEditor(0)}>Ghim lối tắt</Button>
            <Button onClick={() => navigate('/admin/finance/purchasing/orders')}>Mua hàng</Button>
            <Button onClick={() => navigate('/admin/finance/sales/orders')}>Bán hàng</Button>
            <Button onClick={() => navigate('/admin/finance/cash/transactions?type=Thu')}>Thu tiền</Button>
            <Button onClick={() => navigate('/admin/finance/cash/transactions?type=Chi')}>Chi tiền</Button>
            <Button onClick={() => navigate('/admin/workflows/requests')}>Đề nghị</Button>
          </div>
        </div>
        {compilerError && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '8px 12px', marginBottom: 10, borderRadius: 6, background: '#FFFBEB', color: '#B45309', fontSize: 13 }}>
            <span>{compilerError}</span>
            <Button onClick={() => void loadData()}>Tải lại</Button>
          </div>
        )}
        {!statsError && !compilerError && compilerChecks.length === 0 && pendingList.length === 0 ? (
          <div style={{ fontSize: 13.5, color: '#059669' }}>
            Đã xong hôm nay{lastSyncedAt ? ` (cập nhật lúc ${lastSyncedAt})` : ''}.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {compilerChecks.slice(0, 5).map((chk: any) => (
              <div key={chk.code} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 280px', minWidth: 0 }}>
                  <Tag color={chk.status === 'ERROR' ? 'error' : chk.status === 'WARNING' ? 'warning' : 'processing'}>
                    {chk.compilerCode || chk.code}
                  </Tag>
                  <span style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{chk.title}</span>
                </div>
                <Button onClick={() => navigate(chk.actionRoute || '/admin/finance/general/ledger?tab=compiler')}>
                  {chk.actionLabel || 'Mở xử lý'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div
        className="kiyovn-dashboard-kpi-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: isCompactLayout ? '1fr' : 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: 14,
          marginBottom: 24,
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
          minWidth: 0,
        }}
      >
        {stats.map((st, i) => (
          <div
            className="kiyovn-dashboard-card"
            key={i}
            onClick={() => navigate(st.link)}
            style={{
              background: 'var(--bg-surface, #FFFFFF)',
              border: '1px solid var(--border-color, #E2E8F0)',
              borderRadius: 8,
              padding: '18px 20px',
              cursor: 'pointer',
              boxShadow: 'none',
              transition: 'all 0.15s ease',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              width: '100%',
              maxWidth: '100%',
              boxSizing: 'border-box',
              minWidth: 0,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = '#009688';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = 'var(--border-color, #E2E8F0)';
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, width: '100%', minWidth: 0 }}>
              <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {st.title}
              </span>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  background: st.bg || 'var(--color-accent-soft, #E0F2F1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginLeft: 8,
                }}
              >
                {st.icon}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 24, color: 'var(--text-primary, #0F172A)' }}>
                {st.value}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Quick Approval Feed Widget */}
      {pendingList.length > 0 && (
        <div className="kiyovn-dashboard-card" style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '18px 20px', marginBottom: 20, width: '100%', boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <ClockCircleOutlined style={{ color: '#D97706' }} /> Hàng chờ xử lý
            </h2>
            <span style={{ fontSize: 12, color: '#009688', cursor: 'pointer' }} onClick={() => navigate('/admin/workflows/requests')}>
              Xem tất cả →
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', boxSizing: 'border-box' }}>
            {pendingList.slice(0, 3).map((wf) => (
              <div
                key={wf.key || wf.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 0',
                  borderBottom: '1px solid var(--border-color, #F1F5F9)',
                  flexWrap: 'wrap',
                  gap: 8,
                  width: '100%',
                  boxSizing: 'border-box',
                }}
              >
                <div>
                  <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 13 }}>{wf.title} ({wf.code || 'HS'})</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>Người lập: {wf.requester || 'Nhân sự'} - {wf.department || 'Doanh nghiệp'}</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button type="primary" onClick={() => openWorkflowQueue(wf)} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                    Mở hồ sơ
                  </Button>
                  <Button onClick={() => navigate('/admin/workflows/overview')}>
                    Tổng quan
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2-Column Content */}
      <div className="kiyovn-dashboard-content-grid" style={{ display: 'grid', gridTemplateColumns: isCompactLayout ? '1fr' : 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14, width: '100%', maxWidth: '100%', boxSizing: 'border-box', minWidth: 0 }}>
        {/* Quick Actions */}
        <div
          className="kiyovn-dashboard-card"
          style={{
            background: 'var(--bg-surface, #FFFFFF)',
            border: '1px solid var(--border-color, #E2E8F0)',
            borderRadius: 8,
            padding: 20,
            boxShadow: 'none',
          }}
        >
          <h2 style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', margin: '0 0 16px 0' }}>
            Lối tắt hành động nhanh
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {quickActions.map((qa, idx) => (
              <div
                key={idx}
                onClick={() => navigate(qa.path)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #E2E8F0)',
                  background: 'var(--bg-surface, #FFFFFF)',
                  cursor: 'pointer',
                  fontSize: 13,
                  color: 'var(--text-primary, #0F172A)',
                  transition: 'all 0.12s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--bg-subtle, #F1F5F9)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'var(--bg-surface, #FFFFFF)';
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <OsSidebarSvgIcon path={qa.path} title={qa.label} size={17} />
                  <span>{qa.label}</span>
                </span>
                <span style={{ fontSize: 12, color: '#009688' }}>Truy cập →</span>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Activities */}
        <div
          className="kiyovn-dashboard-card"
          style={{
            background: 'var(--bg-surface, #FFFFFF)',
            border: '1px solid var(--border-color, #E2E8F0)',
            borderRadius: 8,
            padding: 20,
            boxShadow: 'none',
          }}
        >
          <h2 style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', margin: '0 0 16px 0' }}>
            Hoạt động hệ thống gần đây
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: 260, overflowY: 'auto', paddingRight: 4 }}>
            {recentLogs.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
                Chưa có nhật ký hoạt động gần đây
              </div>
            ) : (
              recentLogs.map((log, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    paddingBottom: 12,
                    borderBottom: idx === recentLogs.length - 1 ? 'none' : '1px solid var(--border-color, #F1F5F9)',
                    gap: 12,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginBottom: 2 }}>
                      {log.action}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
                      Bởi <span style={{ color: 'var(--text-primary, #0F172A)' }}>{log.user}</span> - Phân hệ {log.type}
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: 11,
                      color: 'var(--text-muted, #64748B)',
                      background: 'var(--bg-subtle, #F1F5F9)',
                      padding: '2px 8px',
                      borderRadius: 4,
                      flexShrink: 0,
                    }}
                  >
                    {log.time}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
      <GuidedPurchaseWizardModal
        open={guidedPurchaseOpen}
        initialFile={droppedFile}
        onCancel={() => { setGuidedPurchaseOpen(false); setDroppedFile(null); }}
        onSaved={() => void loadData()}
      />
      <GuidedPurchaseWizardModal
        open={practiceSandboxOpen}
        practiceMode
        onCancel={() => setPracticeSandboxOpen(false)}
      />
      <InputEInvoiceCreateModal
        open={importInvoiceOpen}
        onCancel={() => setImportInvoiceOpen(false)}
        onSaved={() => void loadData()}
      />
      <Modal
        open={pinModalOpen}
        title="Ghim và đổi tên lối tắt trên Hôm nay"
        onCancel={() => setPinModalOpen(false)}
        footer={null}
        width={480}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
            Chọn vị trí lối tắt, trang đích và tên hiển thị ngắn gọn. Quyền truy cập gốc vẫn được giữ nguyên.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button type={pinSlotIndex === 0 ? 'primary' : 'default'} style={pinSlotIndex === 0 ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined} onClick={() => openPinEditor(0)}>
              Lối tắt 1: {pinnedShortcuts[0]?.label}
            </Button>
            <Button type={pinSlotIndex === 1 ? 'primary' : 'default'} style={pinSlotIndex === 1 ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined} onClick={() => openPinEditor(1)}>
              Lối tắt 2: {pinnedShortcuts[1]?.label}
            </Button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Trang đích</span>
            <Select
              value={pinPathInput}
              options={PINNABLE_ROUTES}
              onChange={(val: string) => {
                setPinPathInput(val);
                const found = PINNABLE_ROUTES.find((r) => r.value === val);
                if (found && !pinLabelInput.trim()) setPinLabelInput(found.label);
              }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tên hiển thị</span>
            <Input value={pinLabelInput} onChange={(e) => setPinLabelInput(e.target.value)} placeholder="Ví dụ: Đối chiếu, Nhận hàng, Chốt công" />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setPinModalOpen(false)}>Hủy</Button>
            <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={savePinnedShortcut}>Lưu lối tắt</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
