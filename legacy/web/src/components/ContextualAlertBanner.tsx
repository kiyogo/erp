import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BellOutlined,
  DownOutlined,
  ExclamationCircleOutlined,
  FormOutlined,
  InfoCircleOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  UpOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Button, DatePicker, Input, Modal, Select, Tag, message } from '../custom-ui';
import { alertsApi, type ContextualAlertRecord, type ContextualAlertSummary } from '../api/endpoints';
import { AlertQuickResolveModal } from './AlertQuickResolveModal';
import { InlineBankCashSyncModal, parseBankSyncPresetFromRoute } from './InlineBankCashSyncModal';
import { useDomainEventInvalidation } from '../services/domainEvents';
import { KTable } from './KTable';

const AlertBannerHostContext = createContext<{ registerLocalBanner: () => () => void } | null>(null);

export const GlobalAlertBannerHost: React.FC<{ routePath?: string; children: React.ReactNode }> = ({
  routePath = '',
  children,
}) => {
  const [localCount, setLocalCount] = useState(0);
  const registerLocalBanner = useCallback(() => {
    setLocalCount((c) => c + 1);
    return () => setLocalCount((c) => Math.max(0, c - 1));
  }, []);

  const hideHost = routePath === '/chat' || routePath.startsWith('/chat/') || routePath === '/ai' || routePath.startsWith('/ai/');

  return (
    <AlertBannerHostContext.Provider value={{ registerLocalBanner }}>
      {!hideHost && localCount === 0 && (
        <div style={{ padding: '12px 10px 0', width: '100%', boxSizing: 'border-box' }}>
          <ContextualAlertBanner moduleKey="all" showCenterButton={false} isHostFallback />
        </div>
      )}
      {children}
    </AlertBannerHostContext.Provider>
  );
};

export interface GroupedContextualAlert {
  alertCode: string;
  representative: ContextualAlertRecord;
  items: ContextualAlertRecord[];
  count: number;
  totalVariance: number;
  highestSeverity: 'blocker' | 'error' | 'warning' | 'info';
}

const SEVERITY_RANK: Record<string, number> = {
  blocker: 0,
  error: 1,
  warning: 2,
  info: 3,
};

export function groupContextualAlerts(list: ContextualAlertRecord[]): GroupedContextualAlert[] {
  const byCode = new Map<string, GroupedContextualAlert>();
  for (const item of list) {
    const code = item.alertCode || item.id;
    const existing = byCode.get(code);
    if (!existing) {
      byCode.set(code, {
        alertCode: code,
        representative: item,
        items: [item],
        count: 1,
        totalVariance: Number(item.varianceAmount || 0),
        highestSeverity: item.severity || 'warning',
      });
    } else {
      existing.items.push(item);
      existing.count += 1;
      existing.totalVariance += Number(item.varianceAmount || 0);
      if ((SEVERITY_RANK[item.severity] ?? 3) < (SEVERITY_RANK[existing.highestSeverity] ?? 3)) {
        existing.highestSeverity = item.severity;
        existing.representative = item;
      }
    }
  }
  return Array.from(byCode.values()).sort((a, b) => {
    const sevDiff = (SEVERITY_RANK[a.highestSeverity] ?? 3) - (SEVERITY_RANK[b.highestSeverity] ?? 3);
    if (sevDiff !== 0) return sevDiff;
    return b.count - a.count;
  });
}

export function formatGroupedAlertDisplay(group: GroupedContextualAlert): { title: string; message: string } {
  const al = group.representative;
  if (group.count <= 1) {
    return { title: al.title, message: al.message };
  }
  const totalVnd = Math.round(group.totalVariance || 0).toLocaleString('vi-VN');
  const code = group.alertCode;
  if (code === 'BANK_INFLOW_UNCLASSIFIED') {
    return {
      title: `${group.count} khoản tiền vào ngân hàng chưa ghi sổ thu (${totalVnd} đ)`,
      message: '',
    };
  }
  if (code === 'CONTRACT_EXPIRING_SOON') {
    const sampleContracts = group.items
      .slice(0, 2)
      .map((it) => it.title.replace(/^Hợp đồng\s+(?:với\s+)?/i, ''))
      .join('; ');
    return {
      title: `${group.count} hợp đồng sắp hết hạn trong 30 ngày`,
      message: `${sampleContracts}${group.count > 2 ? ` và ${group.count - 2} hợp đồng khác` : ''}`,
    };
  }
  if (code === 'EINVOICE_UNDETERMINED_PAYMENT') {
    return {
      title: `${group.count} hóa đơn đã xuất chưa thấy tiền vào (${totalVnd} đ)`,
      message: '',
    };
  }
  if (code === 'AR_PARTIAL_OPEN') {
    return {
      title: `${group.count} đơn hàng mới thanh toán một phần (còn ${totalVnd} đ)`,
      message: '',
    };
  }
  if (code === 'DEBT_OVERDUE') {
    return {
      title: `${group.count} khoản công nợ quá hạn (${totalVnd} đ)`,
      message: '',
    };
  }
  if (code === 'PURCHASE_PURPOSE_MISSING') {
    return {
      title: `${group.count} khoản chi mua tài sản, thiết bị chưa chọn mục đích (${totalVnd} đ)`,
      message: '',
    };
  }
  if (code === 'EINVOICE_GENERIC_ITEM_NAME') {
    return {
      title: `${group.count} bản nháp hóa đơn dùng tên hàng chung chung`,
      message: '',
    };
  }
  if (code === 'PLATFORM_NET_MISMATCH') {
    return {
      title: `${group.count} đơn sàn lệch tiền thực nhận (${totalVnd} đ)`,
      message: '',
    };
  }
  return {
    title: `${al.title} (${group.count} mục)`,
    message: al.message,
  };
}

export interface ContextualAlertBannerProps {
  moduleKey?: string;
  companyId?: string;
  shopId?: string;
  title?: string;
  showCenterButton?: boolean;
  isHostFallback?: boolean;
}

const SEVERITY_TAG: Record<string, { color: string; label: string }> = {
  blocker: { color: 'error', label: 'Chặn thao tác' },
  error: { color: 'error', label: 'Cảnh báo đỏ' },
  warning: { color: 'warning', label: 'Cảnh báo' },
  info: { color: 'processing', label: 'Cần xác nhận' },
};

const MODULE_LABELS: Record<string, string> = {
  einvoices: 'Hóa đơn điện tử',
  cash: 'Sổ Thu chi',
  bank: 'Ngân hàng và Đối soát',
  sales: 'Bán hàng',
  receivables: 'Công nợ phải thu',
  payables: 'Công nợ phải trả',
  purchasing: 'Mua hàng',
  inventory: 'Kho hàng',
  assets: 'Tài sản cố định',
  ledger: 'Sổ cái tổng hợp',
  tax: 'Thuế',
  loans: 'Khoản vay',
  advances: 'Tạm ứng',
  prepaid: 'Chi phí trả trước',
  budget: 'Ngân sách',
  digital_signature: 'Chữ ký số',
  hr: 'Nhân sự',
  attendance: 'Chấm công',
  payroll: 'Tiền lương',
  insurance: 'Bảo hiểm xã hội',
  contracts: 'Hợp đồng',
  crm: 'Khách hàng và Đối tác',
  tasks: 'Công việc',
  plans: 'Kế hoạch chiến lược',
  proposals: 'Tờ trình và Đề xuất',
  documents: 'Tài liệu',
  tickets: 'Hỗ trợ và Sự cố',
  workflows: 'Quy trình phê duyệt',
  system: 'Hệ thống và Pháp nhân',
};

const SEVERITY_STYLE: Record<string, { bg: string; border: string; accent: string; titleColor: string; descColor: string; tagColor: string; tagLabel: string }> = {
  blocker: {
    bg: '#FEE2E2',
    border: '#FCA5A5',
    accent: '#B91C1C',
    titleColor: '#7F1D1D',
    descColor: '#991B1B',
    tagColor: 'error',
    tagLabel: 'Chặn thao tác',
  },
  error: {
    bg: '#FEF2F2',
    border: '#FECACA',
    accent: '#DC2626',
    titleColor: '#991B1B',
    descColor: '#7F1D1D',
    tagColor: 'error',
    tagLabel: 'Cảnh báo đỏ',
  },
  warning: {
    bg: '#FFFBEB',
    border: '#FDE68A',
    accent: '#D97706',
    titleColor: '#92400E',
    descColor: '#78350F',
    tagColor: 'warning',
    tagLabel: 'Cảnh báo',
  },
  info: {
    bg: '#EFF6FF',
    border: '#BFDBFE',
    accent: '#2563EB',
    titleColor: '#1E40AF',
    descColor: '#1E3A8A',
    tagColor: 'processing',
    tagLabel: 'Lưu ý',
  },
};

const MAX_COLLAPSED_BANNER_ROWS = 4;

export const ContextualAlertBanner: React.FC<ContextualAlertBannerProps> = ({
  moduleKey = 'all',
  companyId = '',
  shopId = '',
  title,
  showCenterButton = true,
  isHostFallback = false,
}) => {
  const navigate = useNavigate();
  const hostCtx = useContext(AlertBannerHostContext);
  useEffect(() => {
    if (isHostFallback || !hostCtx) return;
    return hostCtx.registerLocalBanner();
  }, [isHostFallback, hostCtx]);

  const [loading, setLoading] = useState(false);
  const [alerts, setAlerts] = useState<ContextualAlertRecord[]>([]);
  const [centerLoading, setCenterLoading] = useState(false);
  const [centerAlerts, setCenterAlerts] = useState<ContextualAlertRecord[]>([]);
  const [summary, setSummary] = useState<ContextualAlertSummary | null>(null);
  const [bannerExpanded, setBannerExpanded] = useState(false);
  const [centerOpen, setCenterOpen] = useState(false);
  const [centerModule, setCenterModule] = useState(moduleKey || 'all');
  const [centerStatus, setCenterStatus] = useState('open');
  const [centerGrouped, setCenterGrouped] = useState<'grouped' | 'detailed'>('grouped');
  const [centerPage, setCenterPage] = useState(1);
  const [centerPageSize, setCenterPageSize] = useState(15);
  const [quickResolveTarget, setQuickResolveTarget] = useState<ContextualAlertRecord | null>(null);
  const [bankSyncState, setBankSyncState] = useState<{ open: boolean; transferType: 'all' | 'in' | 'out'; bankAccountId?: string }>({
    open: false,
    transferType: 'in',
  });
  const [exceptionTarget, setExceptionTarget] = useState<ContextualAlertRecord | null>(null);
  const [exceptionReason, setExceptionReason] = useState('');
  const [exceptionExpiry, setExceptionExpiry] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAlerts = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const res = await alertsApi.list({
        moduleKey: 'all',
        status: 'open',
        companyId: companyId || undefined,
        shopId: shopId || undefined,
        refresh: forceRefresh ? '1' : '0',
        limit: 200,
      });
      setAlerts(Array.isArray(res.data?.alerts) ? res.data.alerts : []);
      setSummary(res.data?.summary || null);
    } catch {
      // Do not disturb primary workflow if alerts endpoint fails transiently
    } finally {
      setLoading(false);
    }
  }, [companyId, shopId]);

  const loadCenterAlerts = useCallback(async (forceRefresh = false, opts?: { mod?: string; status?: string }) => {
    setCenterLoading(true);
    try {
      const res = await alertsApi.list({
        moduleKey: opts?.mod ?? centerModule,
        status: (opts?.status ?? centerStatus) === 'info' ? 'open' : (opts?.status ?? centerStatus),
        companyId: companyId || undefined,
        shopId: shopId || undefined,
        refresh: forceRefresh ? '1' : '0',
        limit: 200,
      });
      setCenterAlerts(Array.isArray(res.data?.alerts) ? res.data.alerts : []);
      if (res.data?.summary) setSummary(res.data.summary);
    } catch {
      // Ignore transient center load error
    } finally {
      setCenterLoading(false);
    }
  }, [centerModule, centerStatus, companyId, shopId]);

  const reloadAllViews = useCallback(async (forceRefresh = false) => {
    await loadAlerts(forceRefresh);
    if (centerOpen) {
      await loadCenterAlerts(false);
    }
  }, [loadAlerts, loadCenterAlerts, centerOpen]);

  const reloadRef = useRef(reloadAllViews);
  reloadRef.current = reloadAllViews;

  useEffect(() => {
    void loadAlerts(false);
  }, [moduleKey, loadAlerts]);

  useEffect(() => {
    if (centerOpen) {
      void loadCenterAlerts(false, { mod: centerModule, status: centerStatus });
    }
  }, [centerOpen, centerModule, centerStatus, loadCenterAlerts]);

  useDomainEventInvalidation(['alerts', 'einvoices', 'cash', 'bank', 'receivables', 'payables', 'payroll', 'insurance', 'contracts', 'hr'], () => {
    void reloadRef.current(false);
  });

  const handleEvaluateNow = async () => {
    setBusy(true);
    try {
      const { data } = await alertsApi.evaluate({ companyId: companyId || undefined, shopId: shopId || undefined });
      message.success(`Đã rà soát lại: phát hiện ${data.totalActiveDetected} cảnh báo, tự đóng ${data.autoClosedCount} mục đã xử lý.`);
      await reloadAllViews(false);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể chạy rà soát cảnh báo.');
    } finally {
      setBusy(false);
    }
  };

  const handleGrantException = async () => {
    if (!exceptionTarget) return;
    if (exceptionReason.trim().length < 5) {
      message.warning('Vui lòng nhập lý do xin ngoại lệ tối thiểu 5 ký tự.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}/.test(exceptionExpiry.trim())) {
      message.warning('Vui lòng chọn ngày hết hạn ngoại lệ.');
      return;
    }
    setBusy(true);
    try {
      await alertsApi.grantException(exceptionTarget.id, {
        reason: exceptionReason.trim(),
        expiresAt: exceptionExpiry.trim(),
      });
      message.success('Đã phê duyệt ngoại lệ tạm thời có thời hạn và ghi nhật ký.');
      setExceptionTarget(null);
      setExceptionReason('');
      setExceptionExpiry('');
      await reloadAllViews(false);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể cấp ngoại lệ.');
    } finally {
      setBusy(false);
    }
  };

  const handlePrimaryAlertAction = (al: ContextualAlertRecord) => {
    if (al.alertCode === 'BANK_INFLOW_UNCLASSIFIED' || al.alertCode === 'BANK_OUT_WITHOUT_CASH_VOUCHER' || al.actionType === 'open_native_dialog') {
      const defaultRoute = al.alertCode === 'BANK_OUT_WITHOUT_CASH_VOUCHER'
        ? '/admin/finance/cash/transactions?openBankSync=1&transferType=out'
        : '/admin/finance/cash/transactions?openBankSync=1&transferType=in';
      const route = typeof al.actionPayload?.route === 'string' && al.actionPayload.route.trim()
        ? al.actionPayload.route.trim()
        : defaultRoute;
      const syncPreset = parseBankSyncPresetFromRoute(route);
      if (syncPreset || al.alertCode === 'BANK_INFLOW_UNCLASSIFIED' || al.alertCode === 'BANK_OUT_WITHOUT_CASH_VOUCHER') {
        setCenterOpen(false);
        setBankSyncState({
          open: true,
          transferType: syncPreset?.transferType || (al.alertCode === 'BANK_OUT_WITHOUT_CASH_VOUCHER' ? 'out' : 'in'),
          bankAccountId: syncPreset?.bankAccountId,
        });
        return;
      }
      setCenterOpen(false);
      navigate(route);
      return;
    }
    setQuickResolveTarget(al);
  };

  const FINANCE_MODULE_KEYS = useMemo(() => new Set([
    'einvoices', 'cash', 'bank', 'sales', 'receivables', 'payables', 'purchasing',
    'inventory', 'assets', 'ledger', 'tax', 'loans', 'advances', 'prepaid', 'budget', 'digital_signature',
  ]), []);

  const openAlerts = useMemo(() => alerts.filter((a) => a.status === 'open'), [alerts]);
  const actionableOpenAlerts = useMemo(() => openAlerts.filter((a) => a.severity !== 'info'), [openAlerts]);
  const allSystemOpenGroups = useMemo(() => groupContextualAlerts(actionableOpenAlerts), [actionableOpenAlerts]);
  const groupedOpenAlerts = useMemo(() => {
    if (!moduleKey || moduleKey === 'all') return allSystemOpenGroups;
    if (FINANCE_MODULE_KEYS.has(moduleKey)) {
      const exact = allSystemOpenGroups.filter((g) => g.representative.moduleKey === moduleKey);
      const relatedFinance = allSystemOpenGroups.filter((g) => g.representative.moduleKey !== moduleKey && FINANCE_MODULE_KEYS.has(g.representative.moduleKey));
      return exact.length > 0 ? exact : relatedFinance;
    }
    return allSystemOpenGroups.filter((g) => g.representative.moduleKey === moduleKey);
  }, [allSystemOpenGroups, moduleKey, FINANCE_MODULE_KEYS]);

  const centerDisplayRows = useMemo(() => {
    const rawRows = centerOpen ? centerAlerts : actionableOpenAlerts;
    const sourceRows = centerStatus === 'open'
      ? rawRows.filter((a) => a.severity !== 'info')
      : centerStatus === 'info'
        ? rawRows.filter((a) => a.severity === 'info')
        : rawRows;
    if (centerGrouped === 'detailed') {
      return sourceRows.map((a) => ({
        rowId: a.id,
        record: a,
        displayTitle: a.title,
        displayMessage: a.message,
        count: 1,
        variance: a.varianceAmount,
      }));
    }
    return groupContextualAlerts(sourceRows).map((g) => {
      const disp = formatGroupedAlertDisplay(g);
      return {
        rowId: `${g.alertCode}:${g.representative.id}`,
        record: g.representative,
        displayTitle: disp.title,
        displayMessage: disp.message,
        count: g.count,
        variance: g.totalVariance || g.representative.varianceAmount,
      };
    });
  }, [centerOpen, centerAlerts, actionableOpenAlerts, centerStatus, centerGrouped]);

  const totalOpenGroups = groupedOpenAlerts.length;
  const allSystemOpenGroupCount = allSystemOpenGroups.length;

  if (totalOpenGroups === 0 && !centerOpen && !showCenterButton) {
    return null;
  }

  const collapsedLimit = 0;
  const visibleGroups = bannerExpanded
    ? groupedOpenAlerts
    : groupedOpenAlerts.slice(0, collapsedLimit);
  const hiddenGroupCount = Math.max(0, groupedOpenAlerts.length - visibleGroups.length);
  const redGroupCount = groupedOpenAlerts.filter((g) => g.highestSeverity === 'error' || g.highestSeverity === 'blocker').length;
  const amberGroupCount = groupedOpenAlerts.filter((g) => g.highestSeverity === 'warning').length;

  const renderSeverityIcon = (sev: string) => {
    if (sev === 'blocker') {
      return <ExclamationCircleOutlined style={{ color: '#B91C1C', fontSize: 15, flexShrink: 0 }} />;
    }
    if (sev === 'error') {
      return <ExclamationCircleOutlined style={{ color: '#DC2626', fontSize: 15, flexShrink: 0 }} />;
    }
    if (sev === 'warning') {
      return <WarningOutlined style={{ color: '#D97706', fontSize: 15, flexShrink: 0 }} />;
    }
    return <InfoCircleOutlined style={{ color: '#2563EB', fontSize: 15, flexShrink: 0 }} />;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {totalOpenGroups > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', textDecoration: 'none' }}>
                {title || `Cần xử lý (${totalOpenGroups})`}
              </span>
              {redGroupCount > 0 && <Tag color="error">Nghiêm trọng: {redGroupCount}</Tag>}
              {amberGroupCount > 0 && <Tag color="warning">Cảnh báo: {amberGroupCount}</Tag>}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {groupedOpenAlerts.length > collapsedLimit && (
                <Button
                  icon={bannerExpanded ? <UpOutlined /> : <DownOutlined />}
                  onClick={() => setBannerExpanded((prev) => !prev)}
                >
                  {bannerExpanded ? 'Thu gọn' : `Xem (${hiddenGroupCount})`}
                </Button>
              )}
              <Button icon={<BellOutlined />} onClick={() => { setCenterModule('all'); setCenterStatus('open'); setCenterOpen(true); }}>
                Tất cả ({allSystemOpenGroupCount})
              </Button>
            </div>
          </div>

          {visibleGroups.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {visibleGroups.map((group) => {
              const al = group.representative;
              const palette = SEVERITY_STYLE[group.highestSeverity] || SEVERITY_STYLE.warning;
              const disp = formatGroupedAlertDisplay(group);
              return (
                <div
                  key={group.alertCode}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    flexWrap: 'wrap',
                    padding: '9px 12px',
                    borderRadius: 6,
                    background: palette.bg,
                    border: `1px solid ${palette.border}`,
                    borderLeft: `3px solid ${palette.accent}`,
                  }}
                >
                  <div
                    style={{
                      flex: 1,
                      minWidth: 260,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                      cursor: 'pointer',
                      textDecoration: 'none',
                    }}
                    onClick={() => handlePrimaryAlertAction(al)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {renderSeverityIcon(group.highestSeverity)}
                      <Tag color={palette.tagColor}>{palette.tagLabel}</Tag>
                      {al.moduleKey && MODULE_LABELS[al.moduleKey] && (
                        <Tag color="default">{MODULE_LABELS[al.moduleKey]}</Tag>
                      )}
                      {group.count > 1 && (
                        <Tag color={palette.tagColor}>{group.count} mục</Tag>
                      )}
                      <span style={{ fontSize: 13.5, color: palette.titleColor, textDecoration: 'none' }}>
                        {disp.title}
                      </span>
                    </div>
                    {disp.message && (
                      <div style={{ fontSize: 12.5, color: palette.descColor, paddingLeft: 21, lineHeight: 1.4, textDecoration: 'none' }}>
                        {disp.message}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0, flexWrap: 'wrap' }}>
                    <Button
                      type="primary"
                      icon={al.alertCode === 'BANK_INFLOW_UNCLASSIFIED' || al.actionType === 'open_native_dialog' ? <SyncOutlined /> : <FormOutlined />}
                      style={{
                        backgroundColor: group.highestSeverity === 'error' || group.highestSeverity === 'blocker' ? '#DC2626' : '#009688',
                        borderColor: group.highestSeverity === 'error' || group.highestSeverity === 'blocker' ? '#DC2626' : '#009688',
                      }}
                      onClick={() => handlePrimaryAlertAction(al)}
                    >
                      {al.alertCode === 'BANK_INFLOW_UNCLASSIFIED' ? 'Mở Thu chi' : (al.actionLabel || 'Xử lý ngay')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          )}
        </div>
      ) : showCenterButton ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button icon={<BellOutlined />} onClick={() => { setCenterModule('all'); setCenterStatus('open'); setCenterOpen(true); }}>
            Trung tâm cảnh báo{allSystemOpenGroupCount > 0 ? ` (${allSystemOpenGroupCount})` : ''}
          </Button>
        </div>
      ) : null}

      <Modal
        open={centerOpen}
        title="Việc cần xử lý"
        width={1180}
        autoCloseAfterSubmit={false}
        onCancel={() => setCenterOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
            <Button icon={<SyncOutlined spin={busy || loading} />} onClick={() => void handleEvaluateNow()} disabled={busy}>
              Rà soát lại toàn hệ thống
            </Button>
            <Button onClick={() => setCenterOpen(false)}>Đóng</Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', flexShrink: 0 }}>
            <Select
              aria-label="Lọc theo phân hệ"
              value={centerModule}
              style={{ width: 220 }}
              onChange={(v: string) => { setCenterModule(v); setCenterPage(1); }}
              options={[
                { value: 'all', label: 'Tất cả phân hệ' },
                ...Object.entries(MODULE_LABELS).map(([k, label]) => ({ value: k, label })),
              ]}
            />
            <Select
              aria-label="Lọc trạng thái cảnh báo"
              value={centerStatus}
              style={{ width: 185 }}
              onChange={(v: string) => { setCenterStatus(v); setCenterPage(1); }}
              options={[
                { value: 'open', label: 'Cần xử lý' },
                { value: 'info', label: 'Lưu ý khác' },
                { value: 'excepted', label: 'Đã cấp ngoại lệ' },
                { value: 'auto_closed', label: 'Đã tự đóng' },
                { value: 'all', label: 'Tất cả trạng thái' },
              ]}
            />
            <Select
              aria-label="Chế độ hiển thị danh sách"
              value={centerGrouped}
              style={{ width: 210 }}
              onChange={(v: any) => { setCenterGrouped(v); setCenterPage(1); }}
              options={[
                { value: 'grouped', label: 'Gộp theo loại nghiệp vụ' },
                { value: 'detailed', label: 'Xem chi tiết từng dòng' },
              ]}
            />
            {(() => {
              const displayedErrorCount = centerDisplayRows.filter((r) => r.record.severity === 'error' || r.record.severity === 'blocker').length;
              const displayedWarningCount = centerDisplayRows.filter((r) => r.record.severity === 'warning').length;
              const displayedInfoCount = centerDisplayRows.filter((r) => r.record.severity === 'info').length;
              return (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {displayedErrorCount > 0 && (
                    <Tag color="error">
                      Nghiêm trọng: {displayedErrorCount}
                    </Tag>
                  )}
                  {displayedWarningCount > 0 && (
                    <Tag color="warning">
                      Cảnh báo: {displayedWarningCount}
                    </Tag>
                  )}
                  {displayedInfoCount > 0 && (
                    <Tag color="processing">
                      Lưu ý: {displayedInfoCount}
                    </Tag>
                  )}
                </div>
              );
            })()}
          </div>

          {(() => {
            const totalPages = Math.max(1, Math.ceil(centerDisplayRows.length / centerPageSize));
            const safeCenterPage = Math.min(centerPage, totalPages);
            const pagedCenterRows = centerDisplayRows.slice((safeCenterPage - 1) * centerPageSize, safeCenterPage * centerPageSize);
            return (
              <>
          <div className="kiyovn-alert-center-scroll" style={{ minWidth: 0, maxHeight: '54vh', overflowY: 'auto', overflowX: 'hidden', margin: '0 -22px' }}>
          <div className="transparent-table-card modal-edge-to-edge" style={{ minWidth: 0 }}>
          <KTable
            dataSource={pagedCenterRows}
            rowKey="rowId"
            loading={centerLoading}
            enableFloatingActionBar={false}
            enableExport={false}
            locale={{ emptyText: 'Không có cảnh báo nào trong bộ lọc hiện tại.' }}
            pagination={false}
            columns={[
              {
                title: 'Mức độ',
                key: 'severity',
                width: 108,
                render: (_: any, item: { record: ContextualAlertRecord }) => {
                  const meta = SEVERITY_TAG[item.record.severity] || SEVERITY_TAG.warning;
                  return <Tag color={meta.color}>{meta.label}</Tag>;
                },
              },
              {
                title: 'Phân hệ',
                key: 'moduleKey',
                width: 120,
                render: (_: any, item: { record: ContextualAlertRecord }) => MODULE_LABELS[item.record.moduleKey] || item.record.moduleKey,
              },
              {
                title: 'Nội dung',
                key: 'content',
                onCell: () => ({
                  style: { whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal' },
                }),
                render: (_: any, item: { record: ContextualAlertRecord; displayTitle: string; displayMessage: string; count: number }) => (
                  <div
                    style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal', cursor: item.record.status === 'open' ? 'pointer' : 'default', textDecoration: 'none' }}
                    onClick={() => {
                      if (item.record.status === 'open') handlePrimaryAlertAction(item.record);
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {item.count > 1 && <Tag color="processing">{item.count} mục</Tag>}
                      <span style={{ color: 'var(--text-primary, #0F172A)', textDecoration: 'none' }}>{item.displayTitle}</span>
                    </div>
                    {item.displayMessage && (
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', lineHeight: 1.4, textDecoration: 'none' }}>{item.displayMessage}</div>
                    )}
                  </div>
                ),
              },
              {
                title: 'Số tiền',
                key: 'varianceAmount',
                width: 118,
                render: (_: any, item: { variance: number }) => (item.variance ? `${Math.round(item.variance).toLocaleString('vi-VN')} đ` : '-'),
              },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 225,
                render: (_: any, item: { record: ContextualAlertRecord }) => {
                  const row = item.record;
                  return (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6, flexWrap: 'nowrap' }}>
                      {row.status === 'open' && row.severity !== 'blocker' && (
                        <Button
                          icon={<SafetyCertificateOutlined />}
                          onClick={() => {
                            setExceptionTarget(row);
                            setExceptionReason('');
                            setExceptionExpiry('');
                          }}
                        >
                          Ngoại lệ
                        </Button>
                      )}
                      {row.status === 'open' && (
                        <Button
                          type="primary"
                          icon={row.alertCode === 'BANK_INFLOW_UNCLASSIFIED' || row.actionType === 'open_native_dialog' ? <SyncOutlined /> : <FormOutlined />}
                          style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                          onClick={() => handlePrimaryAlertAction(row)}
                        >
                          {row.alertCode === 'BANK_INFLOW_UNCLASSIFIED' ? 'Mở Thu chi' : (row.actionLabel || 'Xử lý')}
                        </Button>
                      )}
                    </div>
                  );
                },
              },
            ]}
          />
          </div>
          </div>
          {centerDisplayRows.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13, color: '#64748B', flexShrink: 0 }}>
              <span>
                {(safeCenterPage - 1) * centerPageSize + 1} - {Math.min(safeCenterPage * centerPageSize, centerDisplayRows.length)} / {centerDisplayRows.length} (Trang {safeCenterPage} / {totalPages})
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Button disabled={safeCenterPage <= 1} onClick={() => setCenterPage((p) => Math.max(1, p - 1))}>Trang trước</Button>
                <Button disabled={safeCenterPage >= totalPages} onClick={() => setCenterPage((p) => Math.min(totalPages, p + 1))}>Trang sau</Button>
                <Select
                  value={centerPageSize}
                  style={{ width: 136 }}
                  onChange={(val: number) => {
                    const next = Number(val);
                    if (!Number.isFinite(next) || next <= 0) return;
                    setCenterPageSize(next);
                    setCenterPage(1);
                  }}
                  options={[
                    { value: 15, label: '15 / trang' },
                    { value: 30, label: '30 / trang' },
                    { value: 50, label: '50 / trang' },
                    { value: 200, label: 'Tất cả' },
                  ]}
                />
              </div>
            </div>
          )}
              </>
            );
          })()}

          {exceptionTarget && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Input
                placeholder={`Lý do xin ngoại lệ cho "${exceptionTarget.title}" (tối thiểu 5 ký tự)...`}
                value={exceptionReason}
                onChange={(e) => setExceptionReason(e.target.value)}
                style={{ flex: 1, minWidth: 260 }}
              />
              <DatePicker
                placeholder="Hết hạn ngoại lệ"
                value={exceptionExpiry || undefined}
                onChange={(val: string) => setExceptionExpiry(String(val || ''))}
                style={{ width: 165 }}
              />
              <Button
                type="primary"
                loading={busy}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void handleGrantException()}
              >
                Phê duyệt ngoại lệ
              </Button>
              <Button onClick={() => setExceptionTarget(null)}>Hủy</Button>
            </div>
          )}
        </div>
      </Modal>

      <AlertQuickResolveModal
        open={Boolean(quickResolveTarget)}
        alert={quickResolveTarget}
        onClose={() => {
          setQuickResolveTarget(null);
          void reloadAllViews(true);
        }}
        onResolved={() => void reloadAllViews(true)}
      />

      <InlineBankCashSyncModal
        open={bankSyncState.open}
        transferType={bankSyncState.transferType}
        bankAccountId={bankSyncState.bankAccountId}
        onClose={() => setBankSyncState((prev) => ({ ...prev, open: false }))}
        onPosted={() => void reloadAllViews(true)}
        onOpenSettings={(tab) => {
          setBankSyncState((prev) => ({ ...prev, open: false }));
          navigate(tab ? `/admin/finance/cash/settings?tab=${tab}` : '/admin/finance/cash/settings');
        }}
      />
    </div>
  );
};
