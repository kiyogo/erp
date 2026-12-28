import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  DollarOutlined,
  FileTextOutlined,
  BellOutlined,
  CheckOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { dataService, AppNotification } from '../../services/dataService';
import { alertsApi, type ContextualAlertRecord } from '../../api/endpoints';
import { AlertQuickResolveModal } from '../AlertQuickResolveModal';
import { InlineBankCashSyncModal, parseBankSyncPresetFromRoute } from '../InlineBankCashSyncModal';
import { formatGroupedAlertDisplay, groupContextualAlerts } from '../ContextualAlertBanner';
import { useDomainEventInvalidation } from '../../services/domainEvents';

export const NotificationDropdown: React.FC = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [systemAlerts, setSystemAlerts] = useState<ContextualAlertRecord[]>([]);
  const [quickResolveAlert, setQuickResolveAlert] = useState<ContextualAlertRecord | null>(null);
  const [bankSyncState, setBankSyncState] = useState<{ open: boolean; transferType: 'all' | 'in' | 'out'; bankAccountId?: string }>({
    open: false,
    transferType: 'in',
  });
  const containerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = () => {
    setNotifications(dataService.getNotifications());
  };

  const loadSystemAlerts = async () => {
    try {
      const res = await alertsApi.list({ moduleKey: 'all', status: 'open', limit: 200 });
      setSystemAlerts(Array.isArray(res.data?.alerts) ? res.data.alerts : []);
    } catch {
      // Ignore transient errors
    }
  };

  useEffect(() => {
    loadNotifications();
    void dataService.refreshNotifications().then(setNotifications);
    void loadSystemAlerts();
    const unsub = dataService.subscribe(loadNotifications);
    const interval = setInterval(() => {
      if (!document.hidden) void dataService.refreshNotifications().then(setNotifications);
    }, 45000);
    const alertTimer = setInterval(() => {
      if (!document.hidden) void loadSystemAlerts();
    }, 60000);
    return () => {
      unsub();
      clearInterval(interval);
      clearInterval(alertTimer);
    };
  }, []);

  useDomainEventInvalidation(['alerts', 'shops', 'einvoices', 'cash', 'bank', 'hr', 'contracts', 'overviews'], () => {
    void loadSystemAlerts();
    void dataService.refreshNotifications().then(setNotifications);
  });

  // Close on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  const groupedSystemAlerts = useMemo(
    () => groupContextualAlerts(systemAlerts.filter((a) => a.severity !== 'info')),
    [systemAlerts],
  );
  const unreadCount = notifications.filter((n) => n.unread).length + groupedSystemAlerts.length;

  const handleMarkAsRead = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const updated = dataService.markNotificationAsRead(id);
    setNotifications(updated);
  };

  const handleNotificationClick = (item: AppNotification) => {
    handleMarkAsRead(item.id || item.key || '');
    setOpen(false);
    if (item.link) {
      navigate(item.link);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'payroll':
        return <DollarOutlined style={{ color: '#009688' }} />;
      case 'approval':
        return <CheckCircleOutlined style={{ color: '#2E7D32' }} />;
      case 'timesheet':
        return <ClockCircleOutlined style={{ color: '#E65100' }} />;
      case 'proposal':
        return <FileTextOutlined style={{ color: '#1565C0' }} />;
      default:
        return <BellOutlined style={{ color: '#009688' }} />;
    }
  };

  const getIconBg = (type: string) => {
    switch (type) {
      case 'payroll':
        return '#E0F2F1';
      case 'approval':
        return '#E8F5E9';
      case 'timesheet':
        return '#FFF3E0';
      case 'proposal':
        return '#E3F2FD';
      default:
        return '#E0F2F1';
    }
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      {/* Bell Button (Clean Flat Minepanel Style, matching header icons) */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        title="Thông báo hệ thống"
        style={{
          position: 'relative',
          width: 32,
          height: 32,
          borderRadius: 4,
          background: open ? 'var(--antd-bg-hover, #F3F4F6)' : 'transparent',
          border: 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
          color: open ? '#009688' : 'var(--antd-text-secondary, #757575)',
          transition: 'background 0.12s ease, color 0.12s ease',
          outline: 'none',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'var(--antd-bg-hover, #F3F4F6)';
          e.currentTarget.style.color = 'var(--antd-text, #212121)';
        }}
        onMouseLeave={(e) => {
          if (!open) {
            e.currentTarget.style.background = 'transparent';
            e.currentTarget.style.color = 'var(--antd-text-secondary, #757575)';
          }
        }}
      >
        {/* Crisp Clean Bell Icon */}
        <BellOutlined style={{ fontSize: 17 }} />

        {/* Flat Red Badge */}
        {unreadCount > 0 && (
          <span
            style={{
              position: 'absolute',
              top: 1,
              right: 1,
              background: '#EF4444',
              color: '#FFFFFF',
              fontSize: 10,
              fontWeight: 400,
              minWidth: 15,
              height: 15,
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 3px',
              border: '1.5px solid #FFFFFF',
              boxSizing: 'border-box',
              lineHeight: 1,
            }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Flyout Notification Popover */}
      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            width: 360,
            maxWidth: 'calc(100vw - 24px)',
            background: 'var(--bg-surface, #FFFFFF)',
            borderRadius: 6,
            border: '1px solid var(--border-color, #E2E8F0)',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
            zIndex: 10000,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '10px 14px',
              borderBottom: '1px solid var(--border-color, #E2E8F0)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: '#FAFAFA',
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>Thông báo</span>
          </div>

          {/* Notifications List */}
          <div style={{ maxHeight: 360, overflowY: 'auto' }}>
            {groupedSystemAlerts.length === 0 && notifications.length === 0 ? (
              <div style={{ padding: '28px 16px', textAlign: 'center', color: '#9E9E9E', fontSize: 13 }}>
                <BellOutlined style={{ fontSize: 22, marginBottom: 6, color: '#BDBDBD', display: 'block' }} />
                Không có thông báo nào
              </div>
            ) : (
              <>
                {groupedSystemAlerts.slice(0, 20).map((grp) => {
                  const al = grp.representative;
                  const disp = formatGroupedAlertDisplay(grp);
                  const isErr = grp.highestSeverity === 'error' || grp.highestSeverity === 'blocker';
                  return (
                    <div
                      key={`sys-alert-${grp.alertCode}`}
                      onClick={() => {
                        setOpen(false);
                        const route = typeof al.actionPayload?.route === 'string' ? al.actionPayload.route : '';
                        const syncPreset = parseBankSyncPresetFromRoute(route);
                        if (al.alertCode === 'BANK_INFLOW_UNCLASSIFIED' || al.actionType === 'open_native_dialog') {
                          if (syncPreset || al.alertCode === 'BANK_INFLOW_UNCLASSIFIED') {
                            setBankSyncState({
                              open: true,
                              transferType: syncPreset?.transferType || 'in',
                              bankAccountId: syncPreset?.bankAccountId,
                            });
                            return;
                          }
                          if (route) {
                            navigate(route);
                            return;
                          }
                        }
                        setQuickResolveAlert(al);
                      }}
                      style={{
                        padding: '10px 12px',
                        borderBottom: '1px solid var(--border-color, #E2E8F0)',
                        borderLeft: `3px solid ${isErr ? '#DC2626' : '#D97706'}`,
                        cursor: 'pointer',
                        background: '#FFFFFF',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                        textDecoration: 'none',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 13, color: isErr ? '#B91C1C' : '#92400E', textDecoration: 'none' }}>
                          {disp.title}
                        </span>
                        <span style={{ fontSize: 12, color: '#009688', whiteSpace: 'nowrap', textDecoration: 'none' }}>
                          {al.actionLabel || 'Xử lý ngay'}
                        </span>
                      </div>
                      {disp.message && (
                        <div style={{ fontSize: 12, color: '#616161', lineHeight: 1.35, textDecoration: 'none' }}>{disp.message}</div>
                      )}
                    </div>
                  );
                })}
                {notifications.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleNotificationClick(item)}
                  style={{
                    padding: '10px 12px',
                    borderBottom: '1px solid var(--border-color, #E2E8F0)',
                    cursor: 'pointer',
                    background: item.unread ? 'var(--antd-primary-bg, #F7FDFD)' : 'var(--antd-bg-elevated, #FFFFFF)',
                    display: 'flex',
                    gap: 10,
                    alignItems: 'flex-start',
                    transition: 'background 0.1s',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--antd-bg-hover, #F5F5F5)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = item.unread ? 'var(--antd-primary-bg, #F7FDFD)' : 'var(--antd-bg-elevated, #FFFFFF)')}
                >
                  {/* Left Icon Badge */}
                  <div
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 4,
                      background: getIconBg(item.type),
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      fontSize: 14,
                    }}
                  >
                    {getIcon(item.type)}
                  </div>

                  {/* Content */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 400,
                          color: item.unread ? '#009688' : '#212121',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.title}
                      </span>
                      {item.unread && (
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            background: '#009688',
                            flexShrink: 0,
                          }}
                        />
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: '#616161',
                        marginTop: 2,
                        lineHeight: 1.35,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {item.message}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginTop: 4,
                        fontSize: 11,
                        color: '#9E9E9E',
                      }}
                    >
                      <span>{item.time}</span>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        {item.unread && (
                          <span
                            onClick={(e) => handleMarkAsRead(item.id, e)}
                            style={{ color: '#009688', fontWeight: 400, cursor: 'pointer' }}
                          >
                            <CheckOutlined style={{ fontSize: 10 }} /> Đánh dấu đã đọc
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                ))}
              </>
            )}
          </div>

          {/* Footer (Xem tất cả thông báo -> /employee/notifications) */}
          <div
            style={{
              padding: '9px 14px',
              borderTop: '1px solid var(--border-color, #E2E8F0)',
              background: '#FAFAFA',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <span
              onClick={() => {
                setOpen(false);
                navigate(window.location.pathname.startsWith('/employee') ? '/employee/notifications' : '/admin/notifications/my');
              }}
              style={{
                fontSize: 12,
                color: '#009688',
                fontWeight: 400,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                textDecoration: 'none',
              }}
            >
              Xem tất cả thông báo <RightOutlined style={{ fontSize: 10 }} />
            </span>
          </div>
        </div>
      )}
      <AlertQuickResolveModal
        open={Boolean(quickResolveAlert)}
        alert={quickResolveAlert}
        onClose={() => setQuickResolveAlert(null)}
        onResolved={() => {
          void loadSystemAlerts();
          void dataService.refreshNotifications().then(setNotifications);
        }}
      />

      <InlineBankCashSyncModal
        open={bankSyncState.open}
        transferType={bankSyncState.transferType}
        bankAccountId={bankSyncState.bankAccountId}
        onClose={() => setBankSyncState((prev) => ({ ...prev, open: false }))}
        onPosted={() => {
          void loadSystemAlerts();
          void dataService.refreshNotifications().then(setNotifications);
        }}
        onOpenSettings={(tab) => {
          setBankSyncState((prev) => ({ ...prev, open: false }));
          navigate(tab ? `/admin/finance/cash/settings?tab=${tab}` : '/admin/finance/cash/settings');
        }}
      />
    </div>
  );
};
