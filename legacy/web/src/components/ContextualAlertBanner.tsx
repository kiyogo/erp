import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  BellOutlined,
  CheckOutlined,
  DownOutlined,
  ExclamationCircleOutlined,
  FormOutlined,
  InfoCircleOutlined,
  LinkOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  UpOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Button, DatePicker, Input, Modal, Select, Tag, message } from '../custom-ui';
import { alertsApi, type ContextualAlertRecord, type ContextualAlertSummary } from '../api/endpoints';
import { DocumentLinkInspectorModal } from './DocumentLinkInspectorModal';
import { AlertQuickResolveModal } from './AlertQuickResolveModal';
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
      title: `${group.count} khoản tiền vào ngân hàng (tổng ${totalVnd} đ) chưa ghi vào sổ thu`,
      message: `Tài khoản ngân hàng đã nhận ${group.count} khoản chuyển khoản nhưng chưa tạo phiếu thu trong sổ. Bấm nút bên phải để xem danh sách và ghi vào sổ thu.`,
    };
  }
  if (code === 'CONTRACT_EXPIRING_SOON') {
    const sampleContracts = group.items
      .slice(0, 2)
      .map((it) => it.title.replace(/^Hợp đồng với\s+/i, '').replace(/^Hợp đồng\s+/i, ''))
      .join('; ');
    return {
      title: `${group.count} hợp đồng sắp hết hạn trong 30 ngày tới`,
      message: `Gồm: ${sampleContracts}${group.count > 2 ? ` và ${group.count - 2} hợp đồng khác` : ''}. Bấm để xem chi tiết, gia hạn thêm thời gian hoặc đánh dấu đã thanh lý.`,
    };
  }
  if (code === 'EINVOICE_UNDETERMINED_PAYMENT') {
    return {
      title: `${group.count} hóa đơn đã xuất (tổng ${totalVnd} đ) chưa thấy tiền vào`,
      message: `Đã xuất ${group.count} hóa đơn cho khách nhưng hệ thống chưa thấy khoản chuyển khoản hay phiếu thu tiền nào khớp. Bấm để xem và ghi nhận đã thu tiền.`,
    };
  }
  if (code === 'AR_PARTIAL_OPEN') {
    return {
      title: `${group.count} đơn hàng mới thanh toán một phần (còn thiếu ${totalVnd} đ)`,
      message: 'Khách hàng hoặc công ty mới thanh toán một phần giá trị đơn. Bấm để xem danh sách và ghi nhận số tiền còn lại.',
    };
  }
  if (code === 'DEBT_OVERDUE') {
    return {
      title: `${group.count} khoản công nợ đã quá hạn thanh toán (tổng ${totalVnd} đ)`,
      message: 'Các chứng từ mua bán này đã qua ngày hẹn thanh toán. Bấm để xem chi tiết và ghi nhận thu chi.',
    };
  }
  if (code === 'PURCHASE_PURPOSE_MISSING') {
    return {
      title: `${group.count} khoản chi mua thiết bị / linh kiện (tổng ${totalVnd} đ) chưa chọn mục đích dùng`,
      message: 'Chưa rõ các khoản mua này dùng làm tài sản công ty, nhập kho bán lại hay tính chi phí vận hành. Bấm để phân loại.',
    };
  }
  if (code === 'EINVOICE_GENERIC_ITEM_NAME') {
    return {
      title: `${group.count} bản nháp hóa đơn đang dùng tên hàng hóa chung chung`,
      message: 'Cần sửa thành tên sản phẩm hoặc dịch vụ thực tế đã bán trước khi xuất hóa đơn chính thức.',
    };
  }
  if (code === 'PLATFORM_NET_MISMATCH') {
    return {
      title: `${group.count} đơn sàn bị lệch tiền thực nhận (tổng lệch ${totalVnd} đ)`,
      message: 'Số tiền nhận về ngân hàng khác với số tiền dự kiến sau khi trừ phí sàn. Bấm để đối chiếu.',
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
  const hostCtx = useContext(AlertBannerHostContext);
  useEffect(() => {
    if (isHostFallback || !hostCtx) return;
    return hostCtx.registerLocalBanner();
  }, [isHostFallback, hostCtx]);

  const [loading, setLoading] = useState(false);
  const [alerts, setAlerts] = useState<ContextualAlertRecord[]>([]);
  const [summary, setSummary] = useState<ContextualAlertSummary | null>(null);
  const [bannerExpanded, setBannerExpanded] = useState(false);
  const [centerOpen, setCenterOpen] = useState(false);
  const [centerModule, setCenterModule] = useState(moduleKey || 'all');
  const [centerStatus, setCenterStatus] = useState('open');
  const [centerGrouped, setCenterGrouped] = useState<'grouped' | 'detailed'>('grouped');
  const [inspectTarget, setInspectTarget] = useState<{ entityType: string; entityId: string; title: string } | null>(null);
  const [quickResolveTarget, setQuickResolveTarget] = useState<ContextualAlertRecord | null>(null);
  const [exceptionTarget, setExceptionTarget] = useState<ContextualAlertRecord | null>(null);
  const [exceptionReason, setExceptionReason] = useState('');
  const [exceptionExpiry, setExceptionExpiry] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAlerts = async (forceRefresh = false, opts?: { mod?: string; status?: string }) => {
    setLoading(true);
    try {
      const res = await alertsApi.list({
        moduleKey: centerOpen ? (opts?.mod ?? centerModule) : 'all',
        status: centerOpen ? (opts?.status ?? centerStatus) : 'open',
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
  };

  useEffect(() => {
    void loadAlerts(false);
  }, [moduleKey, companyId, shopId]);

  useEffect(() => {
    if (centerOpen) {
      void loadAlerts(false, { mod: centerModule, status: centerStatus });
    }
  }, [centerOpen, centerModule, centerStatus]);

  useDomainEventInvalidation(['alerts', 'einvoices', 'cash', 'bank', 'receivables', 'payables', 'payroll', 'insurance', 'contracts', 'hr'], () => {
    void loadAlerts(false);
  });

  const handleEvaluateNow = async () => {
    setBusy(true);
    try {
      const { data } = await alertsApi.evaluate({ companyId: companyId || undefined, shopId: shopId || undefined });
      message.success(`Đã rà soát lại: phát hiện ${data.totalActiveDetected} cảnh báo, tự đóng ${data.autoClosedCount} mục đã xử lý.`);
      await loadAlerts(false);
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
      await loadAlerts(false);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể cấp ngoại lệ.');
    } finally {
      setBusy(false);
    }
  };

  const openAlerts = useMemo(() => alerts.filter((a) => a.status === 'open'), [alerts]);
  const groupedOpenAlerts = useMemo(() => {
    const grouped = groupContextualAlerts(openAlerts);
    if (!moduleKey || moduleKey === 'all') return grouped;
    return [
      ...grouped.filter((g) => g.representative.moduleKey === moduleKey),
      ...grouped.filter((g) => g.representative.moduleKey !== moduleKey),
    ];
  }, [openAlerts, moduleKey]);

  const centerDisplayRows = useMemo(() => {
    if (centerGrouped === 'detailed') {
      return alerts.map((a) => ({
        rowId: a.id,
        record: a,
        displayTitle: a.title,
        displayMessage: a.message,
        count: 1,
        variance: a.varianceAmount,
      }));
    }
    return groupContextualAlerts(alerts).map((g) => {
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
  }, [alerts, centerGrouped]);

  const totalOpenGroups = groupedOpenAlerts.length;
  const totalOpenRaw = summary?.totalOpen || openAlerts.length;

  if (totalOpenGroups === 0 && !centerOpen && !showCenterButton) {
    return null;
  }

  const visibleGroups = bannerExpanded
    ? groupedOpenAlerts
    : groupedOpenAlerts.slice(0, MAX_COLLAPSED_BANNER_ROWS);
  const hiddenGroupCount = Math.max(0, groupedOpenAlerts.length - visibleGroups.length);
  const redGroupCount = groupedOpenAlerts.filter((g) => g.highestSeverity === 'error' || g.highestSeverity === 'blocker').length;
  const amberGroupCount = groupedOpenAlerts.filter((g) => g.highestSeverity === 'warning').length;
  const blueGroupCount = groupedOpenAlerts.filter((g) => g.highestSeverity === 'info').length;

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
                {title || `Việc cần kiểm tra và xử lý (${totalOpenGroups} nhóm)`}
              </span>
              {redGroupCount > 0 && <Tag color="error">Nghiêm trọng: {redGroupCount}</Tag>}
              {amberGroupCount > 0 && <Tag color="warning">Cảnh báo: {amberGroupCount}</Tag>}
              {blueGroupCount > 0 && <Tag color="processing">Lưu ý: {blueGroupCount}</Tag>}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {groupedOpenAlerts.length > MAX_COLLAPSED_BANNER_ROWS && (
                <Button
                  icon={bannerExpanded ? <UpOutlined /> : <DownOutlined />}
                  onClick={() => setBannerExpanded((prev) => !prev)}
                >
                  {bannerExpanded ? 'Thu gọn' : `Xem thêm ${hiddenGroupCount} nhóm`}
                </Button>
              )}
              <Button icon={<BellOutlined />} onClick={() => { setCenterModule('all'); setCenterOpen(true); }}>
                Tất cả cảnh báo ({totalOpenGroups})
              </Button>
            </div>
          </div>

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
                    onClick={() => setQuickResolveTarget(al)}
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
                    <div style={{ fontSize: 12.5, color: palette.descColor, paddingLeft: 21, lineHeight: 1.45, textDecoration: 'none' }}>
                      {disp.message}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                    <Button
                      type="primary"
                      icon={<FormOutlined />}
                      style={{
                        backgroundColor: group.highestSeverity === 'error' || group.highestSeverity === 'blocker' ? '#DC2626' : '#009688',
                        borderColor: group.highestSeverity === 'error' || group.highestSeverity === 'blocker' ? '#DC2626' : '#009688',
                      }}
                      onClick={() => setQuickResolveTarget(al)}
                    >
                      {al.actionLabel || 'Xử lý ngay'}
                    </Button>
                    {al.actionType === 'open_link_inspector' && (
                      <Button
                        icon={<LinkOutlined />}
                        onClick={() => setInspectTarget({
                          entityType: al.entityType,
                          entityId: al.entityId,
                          title: al.title,
                        })}
                      >
                        Liên kết
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : showCenterButton ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button icon={<BellOutlined />} onClick={() => { setCenterModule('all'); setCenterOpen(true); }}>
            Trung tâm cảnh báo{summary?.totalOpen ? ` (${summary.totalOpen})` : ''}
          </Button>
        </div>
      ) : null}

      <Modal
        open={centerOpen}
        title="Danh sách việc cần kiểm tra và xử lý toàn hệ thống"
        width={1140}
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <Select
              aria-label="Lọc theo phân hệ"
              value={centerModule}
              style={{ width: 220 }}
              onChange={(v: string) => setCenterModule(v)}
              options={[
                { value: 'all', label: 'Tất cả phân hệ' },
                ...Object.entries(MODULE_LABELS).map(([k, label]) => ({ value: k, label })),
              ]}
            />
            <Select
              aria-label="Lọc trạng thái cảnh báo"
              value={centerStatus}
              style={{ width: 185 }}
              onChange={(v: string) => setCenterStatus(v)}
              options={[
                { value: 'open', label: 'Đang mở' },
                { value: 'excepted', label: 'Đã cấp ngoại lệ' },
                { value: 'auto_closed', label: 'Đã tự đóng' },
                { value: 'all', label: 'Tất cả trạng thái' },
              ]}
            />
            <Select
              aria-label="Chế độ hiển thị danh sách"
              value={centerGrouped}
              style={{ width: 210 }}
              onChange={(v: any) => setCenterGrouped(v)}
              options={[
                { value: 'grouped', label: 'Gộp theo loại nghiệp vụ' },
                { value: 'detailed', label: 'Xem chi tiết từng dòng' },
              ]}
            />
            {summary && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Tag color={summary.errorCount + summary.blockerCount > 0 ? 'error' : 'default'}>
                  Nghiêm trọng: {summary.errorCount + summary.blockerCount}
                </Tag>
                <Tag color={summary.warningCount > 0 ? 'warning' : 'default'}>
                  Cảnh báo: {summary.warningCount}
                </Tag>
                <Tag color="processing">
                  Cần xác nhận: {summary.infoCount}
                </Tag>
                <Tag color="success">
                  Đã tự đóng: {summary.autoClosedCount}
                </Tag>
              </div>
            )}
          </div>

          <KTable
            dataSource={centerDisplayRows}
            rowKey="rowId"
            loading={loading}
            enableFloatingActionBar={false}
            enableExport={false}
            locale={{ emptyText: 'Không có cảnh báo nào trong bộ lọc hiện tại.' }}
            pagination={{ pageSize: 15 }}
            columns={[
              {
                title: 'Mức độ',
                key: 'severity',
                width: 120,
                render: (_: any, item: { record: ContextualAlertRecord }) => {
                  const meta = SEVERITY_TAG[item.record.severity] || SEVERITY_TAG.warning;
                  return <Tag color={meta.color}>{meta.label}</Tag>;
                },
              },
              {
                title: 'Phân hệ',
                key: 'moduleKey',
                width: 145,
                render: (_: any, item: { record: ContextualAlertRecord }) => MODULE_LABELS[item.record.moduleKey] || item.record.moduleKey,
              },
              {
                title: 'Nội dung cần xử lý',
                key: 'content',
                render: (_: any, item: { record: ContextualAlertRecord; displayTitle: string; displayMessage: string; count: number }) => (
                  <div
                    style={{ display: 'flex', flexDirection: 'column', gap: 4, cursor: item.record.status === 'open' ? 'pointer' : 'default', textDecoration: 'none' }}
                    onClick={() => {
                      if (item.record.status === 'open') setQuickResolveTarget(item.record);
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {item.count > 1 && <Tag color="processing">{item.count} mục</Tag>}
                      <span style={{ color: 'var(--text-primary, #0F172A)', textDecoration: 'none' }}>{item.displayTitle}</span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', lineHeight: 1.45, textDecoration: 'none' }}>{item.displayMessage}</div>
                  </div>
                ),
              },
              {
                title: 'Số tiền liên quan',
                key: 'varianceAmount',
                width: 135,
                render: (_: any, item: { variance: number }) => (item.variance ? `${Math.round(item.variance).toLocaleString('vi-VN')} đ` : 'Kiểm tra'),
              },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 310,
                render: (_: any, item: { record: ContextualAlertRecord }) => {
                  const row = item.record;
                  return (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {row.status === 'open' && (
                        <Button
                          type="primary"
                          icon={<FormOutlined />}
                          style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                          onClick={() => setQuickResolveTarget(row)}
                        >
                          {row.actionLabel || 'Xử lý ngay'}
                        </Button>
                      )}
                      {row.actionType === 'open_link_inspector' && (
                        <Button
                          icon={<LinkOutlined />}
                          onClick={() => setInspectTarget({
                            entityType: row.entityType,
                            entityId: row.entityId,
                            title: row.title,
                          })}
                        >
                          Liên kết
                        </Button>
                      )}
                      {row.status === 'open' && (
                        <>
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
                          <Button
                            icon={<CheckOutlined />}
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await alertsApi.resolve(row.id, 'Đã kiểm tra và xác nhận xử lý');
                                await loadAlerts(false);
                              } finally {
                                setBusy(false);
                              }
                            }}
                          >
                            Đã xử lý
                          </Button>
                        </>
                      )}
                    </div>
                  );
                },
              },
            ]}
          />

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

      <DocumentLinkInspectorModal
        open={Boolean(inspectTarget)}
        entityType={inspectTarget?.entityType || ''}
        entityId={inspectTarget?.entityId || ''}
        title={inspectTarget?.title}
        onClose={() => setInspectTarget(null)}
        onChanged={() => void loadAlerts(false)}
      />

      <AlertQuickResolveModal
        open={Boolean(quickResolveTarget)}
        alert={quickResolveTarget}
        onClose={() => setQuickResolveTarget(null)}
        onResolved={() => void loadAlerts(false)}
      />
    </div>
  );
};
