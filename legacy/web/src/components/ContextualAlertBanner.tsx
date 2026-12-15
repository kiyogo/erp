import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { BellOutlined, FormOutlined, LinkOutlined, SafetyCertificateOutlined, SyncOutlined, CheckOutlined } from '@ant-design/icons';
import { Alert, Button, DatePicker, Input, Modal, Select, Tag, message } from '../custom-ui';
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
  const [centerOpen, setCenterOpen] = useState(false);
  const [centerModule, setCenterModule] = useState(moduleKey || 'all');
  const [centerStatus, setCenterStatus] = useState('open');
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

  useDomainEventInvalidation(['alerts', 'einvoices', 'cash', 'bank', 'receivables', 'payables', 'payroll', 'insurance'], () => {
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

  const openAlerts = alerts.filter((a) => a.status === 'open');
  const prioritizedOpenAlerts = moduleKey && moduleKey !== 'all'
    ? [
        ...openAlerts.filter((a) => a.moduleKey === moduleKey),
        ...openAlerts.filter((a) => a.moduleKey !== moduleKey),
      ]
    : openAlerts;
  const openCountForScope = summary?.totalOpen || prioritizedOpenAlerts.length;

  if (openCountForScope === 0 && !centerOpen && !showCenterButton) {
    return null;
  }

  const topAlert = prioritizedOpenAlerts[0];
  const secondaryAlert = prioritizedOpenAlerts.find((a) => a.id !== topAlert?.id && a.alertCode !== topAlert?.alertCode) || null;
  const alertType = topAlert?.severity === 'blocker' || topAlert?.severity === 'error'
    ? 'error'
    : topAlert?.severity === 'warning'
      ? 'warning'
      : 'info';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {openCountForScope > 0 && topAlert ? (
        <Alert
          type={alertType}
          showIcon
          message={
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span
                style={{ cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3, display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                title="Bấm để mở hộp thoại xử lý và điền sẵn dữ liệu"
                onClick={() => setQuickResolveTarget(topAlert)}
              >
                {topAlert.moduleKey && MODULE_LABELS[topAlert.moduleKey] && topAlert.moduleKey !== moduleKey && (
                  <Tag color={alertType === 'error' ? 'error' : 'warning'}>{MODULE_LABELS[topAlert.moduleKey]}</Tag>
                )}
                <span>{title || `${openCountForScope} cảnh báo cần xử lý`}: {topAlert.title}</span>
              </span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Button
                  type="primary"
                  icon={<FormOutlined />}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={() => setQuickResolveTarget(topAlert)}
                >
                  {topAlert.actionLabel || 'Xử lý ngay'}
                </Button>
                {secondaryAlert && (
                  <Button
                    onClick={() => setQuickResolveTarget(secondaryAlert)}
                  >
                    {secondaryAlert.actionLabel || 'Xử lý tiếp'}
                  </Button>
                )}
                {topAlert.actionType === 'open_link_inspector' && (
                  <Button
                    icon={<LinkOutlined />}
                    onClick={() => setInspectTarget({
                      entityType: topAlert.entityType,
                      entityId: topAlert.entityId,
                      title: topAlert.title,
                    })}
                  >
                    Xem liên kết
                  </Button>
                )}
                <Button icon={<BellOutlined />} onClick={() => { setCenterModule('all'); setCenterOpen(true); }}>
                  Tất cả cảnh báo ({openCountForScope})
                </Button>
              </div>
            </div>
          }
          description={topAlert.message}
        />
      ) : showCenterButton ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button icon={<BellOutlined />} onClick={() => { setCenterModule('all'); setCenterOpen(true); }}>
            Trung tâm cảnh báo{summary?.totalOpen ? ` (${summary.totalOpen})` : ''}
          </Button>
        </div>
      ) : null}

      <Modal
        open={centerOpen}
        title="Trung tâm cảnh báo ngữ cảnh toàn hệ thống"
        width={1060}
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
              style={{ width: 200 }}
              onChange={(v: string) => setCenterStatus(v)}
              options={[
                { value: 'open', label: 'Đang mở' },
                { value: 'excepted', label: 'Đã cấp ngoại lệ' },
                { value: 'auto_closed', label: 'Đã tự đóng' },
                { value: 'all', label: 'Tất cả trạng thái' },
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
            dataSource={alerts}
            rowKey="id"
            loading={loading}
            locale={{ emptyText: 'Không có cảnh báo ngữ cảnh nào trong bộ lọc hiện tại.' }}
            pagination={{ pageSize: 10 }}
            columns={[
              {
                title: 'Mức độ',
                dataIndex: 'severity',
                key: 'severity',
                width: 120,
                render: (s: string) => {
                  const meta = SEVERITY_TAG[s] || SEVERITY_TAG.warning;
                  return <Tag color={meta.color}>{meta.label}</Tag>;
                },
              },
              {
                title: 'Phân hệ',
                dataIndex: 'moduleKey',
                key: 'moduleKey',
                width: 140,
                render: (m: string) => MODULE_LABELS[m] || m,
              },
              {
                title: 'Nội dung cảnh báo',
                key: 'content',
                render: (_: any, row: ContextualAlertRecord) => (
                  <div
                    style={{ display: 'flex', flexDirection: 'column', gap: 4, cursor: row.status === 'open' ? 'pointer' : 'default' }}
                    onClick={() => {
                      if (row.status === 'open') setQuickResolveTarget(row);
                    }}
                  >
                    <div style={{ color: 'var(--text-primary, #0F172A)' }}>{row.title}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>{row.message}</div>
                  </div>
                ),
              },
              {
                title: 'Chênh lệch / Mở',
                dataIndex: 'varianceAmount',
                key: 'varianceAmount',
                width: 130,
                render: (v: number) => (v ? `${Math.round(v).toLocaleString('vi-VN')} đ` : 'Kiểm tra'),
              },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 310,
                render: (_: any, row: ContextualAlertRecord) => (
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
                ),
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
              <Button onClick={() => setExceptionTarget(null)} disabled={busy}>Hủy</Button>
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
        onChanged={() => void loadAlerts(true)}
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
