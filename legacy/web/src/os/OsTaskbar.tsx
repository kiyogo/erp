import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellOutlined,
  BgColorsOutlined,
  CloseOutlined,
  DesktopOutlined,
  LayoutOutlined,
  MoonOutlined,
  SearchOutlined,
  SunOutlined,
} from '@ant-design/icons';
import { dataService, type AppNotification } from '../services/dataService';
import { alertsApi, type ContextualAlertRecord } from '../api/endpoints';
import { AlertQuickResolveModal } from '../components/AlertQuickResolveModal';
import { InlineBankCashSyncModal, parseBankSyncPresetFromRoute } from '../components/InlineBankCashSyncModal';
import { formatGroupedAlertDisplay, groupContextualAlerts } from '../components/ContextualAlertBanner';
import { useDomainEventInvalidation } from '../services/domainEvents';
import { useAppearanceSettings } from '../hooks/useAppearanceSettings';
import { OsAppIcon } from './osIcons';
import { findOsAppForPath, type OsAppDefinition } from './osApps';
import { useOsStore } from './osStore';

interface OsTaskbarProps {
  apps: OsAppDefinition[];
  isEmployeePortal: boolean;
}

/** Authentic thin-stroke Windows 11 system tray & task view glyphs */
const Win11TaskViewSvg = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
    <rect x="2" y="3.5" width="9.5" height="8" rx="1.6" fill="currentColor" opacity="0.22" stroke="currentColor" strokeWidth="1.25" />
    <rect x="6.5" y="6.5" width="9.5" height="8" rx="1.6" fill="var(--bg-surface, #FFFFFF)" stroke="currentColor" strokeWidth="1.25" />
  </svg>
);

const Win11WifiSvg = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M1.5 5.8C5.1 2.7 10.9 2.7 14.5 5.8" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    <path d="M3.8 8.4C6.2 6.4 9.8 6.4 12.2 8.4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    <path d="M6.1 10.9C7.2 10 8.8 10 9.9 10.9" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    <circle cx="8" cy="13" r="1.1" fill="currentColor" />
  </svg>
);

const Win11SpeakerSvg = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M2.5 6.2H5L8.5 3.3V12.7L5 9.8H2.5V6.2Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    <path d="M11 5.8C11.9 6.8 11.9 9.2 11 10.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    <path d="M12.8 4.2C14.3 6.2 14.3 9.8 12.8 11.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

const Win11BatterySvg = () => (
  <svg width="18" height="14" viewBox="0 0 18 14" fill="none" aria-hidden="true">
    <rect x="1" y="3" width="14" height="8" rx="1.6" stroke="currentColor" strokeWidth="1.2" />
    <rect x="3" y="5" width="9.5" height="4" rx="0.8" fill="currentColor" />
    <path d="M16.5 5.5V8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const OsTaskbar: React.FC<OsTaskbarProps> = ({ apps }) => {
  const windows = useOsStore((s) => s.windows);
  const activeWindowId = useOsStore((s) => s.activeWindowId);
  const startMenuOpen = useOsStore((s) => s.startMenuOpen);
  const quickSettingsOpen = useOsStore((s) => s.quickSettingsOpen);
  const notificationsOpen = useOsStore((s) => s.notificationsOpen);
  const taskViewOpen = useOsStore((s) => s.taskViewOpen);
  const preferences = useOsStore((s) => s.preferences);

  const openApp = useOsStore((s) => s.openApp);
  const focusWindow = useOsStore((s) => s.focusWindow);
  const requestMinimizeWindow = useOsStore((s) => s.requestMinimizeWindow);
  const requestCloseWindow = useOsStore((s) => s.requestCloseWindow);
  const minimizeAllWindows = useOsStore((s) => s.minimizeAllWindows);
  const toggleStartMenu = useOsStore((s) => s.toggleStartMenu);
  const toggleQuickSettings = useOsStore((s) => s.toggleQuickSettings);
  const toggleNotifications = useOsStore((s) => s.toggleNotifications);
  const toggleTaskView = useOsStore((s) => s.toggleTaskView);
  const closeAllFlyouts = useOsStore((s) => s.closeAllFlyouts);
  const updatePreferences = useOsStore((s) => s.updatePreferences);

  const { settings, setTheme } = useAppearanceSettings();

  const [now, setNow] = useState(() => new Date());
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [systemAlerts, setSystemAlerts] = useState<ContextualAlertRecord[]>([]);
  const [quickResolveAlert, setQuickResolveAlert] = useState<ContextualAlertRecord | null>(null);
  const [bankSyncState, setBankSyncState] = useState<{ open: boolean; transferType: 'all' | 'in' | 'out'; bankAccountId?: string }>({
    open: false,
    transferType: 'in',
  });
  const [bouncingAppId, setBouncingAppId] = useState<string | null>(null);
  const [hoveredAppId, setHoveredAppId] = useState<string | null>(null);
  const hoverCloseTimer = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadSystemAlerts = async () => {
    try {
      const res = await alertsApi.list({ moduleKey: 'all', status: 'open', limit: 200 });
      setSystemAlerts(Array.isArray(res.data?.alerts) ? res.data.alerts : []);
    } catch {
      // Ignore transient background fetch errors
    }
  };

  useEffect(() => {
    const load = () => setNotifications(dataService.getNotifications());
    load();
    void dataService.refreshNotifications().then(setNotifications);
    void loadSystemAlerts();
    const unsub = dataService.subscribe(load);
    const timer = window.setInterval(() => {
      if (!document.hidden) void dataService.refreshNotifications().then(setNotifications);
    }, 45000);
    const alertTimer = window.setInterval(() => {
      if (!document.hidden) void loadSystemAlerts();
    }, 60000);
    return () => {
      unsub();
      window.clearInterval(timer);
      window.clearInterval(alertTimer);
    };
  }, []);

  useDomainEventInvalidation(['alerts', 'shops', 'einvoices', 'cash', 'bank', 'hr', 'contracts', 'overviews'], () => {
    void loadSystemAlerts();
    void dataService.refreshNotifications().then(setNotifications);
  });

  const groupedSystemAlerts = useMemo(
    () => groupContextualAlerts(systemAlerts.filter((a) => a.severity !== 'info')),
    [systemAlerts],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => n.unread).length + groupedSystemAlerts.length,
    [notifications, groupedSystemAlerts],
  );

  const dockItems = useMemo(() => {
    const pinned = apps.filter((a) => a.pinToTaskbar);
    const pinnedIds = new Set(pinned.map((a) => a.id));
    const extraOpenApps = windows
      .filter((w) => w.animPhase !== 'closing')
      .map((w) => apps.find((a) => a.id === w.appId))
      .filter((a): a is OsAppDefinition => Boolean(a && !pinnedIds.has(a.id)));

    const seen = new Set<string>();
    return [...pinned, ...extraOpenApps].filter((a) => {
      if (seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });
  }, [apps, windows]);

  const timeText = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
  const dateText = now.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const settingsApp = apps.find((a) => a.customChrome === 'settings');
  const notificationsApp = apps.find((a) => a.id === 'notifications' || a.id === 'emp-notifications');

  const triggerBounce = (appId: string) => {
    if (!preferences.windowAnimation) return;
    setBouncingAppId(appId);
    window.setTimeout(() => {
      setBouncingAppId((curr) => (curr === appId ? null : curr));
    }, 360);
  };

  const handleDockClick = (app: OsAppDefinition) => {
    setHoveredAppId(null);
    const openWin = windows.find((w) => w.appId === app.id && w.animPhase !== 'closing');
    if (!openWin) {
      triggerBounce(app.id);
      openApp(app);
      return;
    }
    if (openWin.id === activeWindowId && openWin.state !== 'minimized' && openWin.animPhase !== 'minimizing') {
      requestMinimizeWindow(openWin.id);
    } else {
      triggerBounce(app.id);
      focusWindow(openWin.id);
    }
  };

  const handlePreviewEnter = (appId: string) => {
    if (hoverCloseTimer.current) window.clearTimeout(hoverCloseTimer.current);
    setHoveredAppId(appId);
  };

  const handlePreviewLeave = () => {
    if (hoverCloseTimer.current) window.clearTimeout(hoverCloseTimer.current);
    hoverCloseTimer.current = window.setTimeout(() => setHoveredAppId(null), 160);
  };

  const renderDock = () => (
    <div className="kiyovn-os-taskbar-dock">
      {/* Authentic Windows 11 Start Button */}
      <button
        type="button"
        className={`kiyovn-os-taskbar-btn ${startMenuOpen ? 'is-active' : ''}`}
        aria-label="Start"
        onClick={toggleStartMenu}
      >
        <OsAppIcon iconId="kiyovn" size={24} />
        <span className="kiyovn-os-taskbar-tooltip">Start</span>
      </button>

      {/* Authentic Windows 11 Search Pill */}
      <button
        type="button"
        className="kiyovn-os-taskbar-search"
        aria-label="Tìm kiếm"
        onClick={toggleStartMenu}
      >
        <SearchOutlined style={{ fontSize: 13 }} />
        <span>Tìm kiếm</span>
      </button>

      {/* Authentic Windows 11 Task View Button */}
      <button
        type="button"
        className={`kiyovn-os-taskbar-btn ${taskViewOpen ? 'is-active' : ''}`}
        aria-label="Chế độ xem tác vụ"
        onClick={toggleTaskView}
      >
        <Win11TaskViewSvg />
        <span className="kiyovn-os-taskbar-tooltip">Xem cửa sổ (Alt + W)</span>
      </button>

      {/* Pinned & Running App Icons + Live Window Preview */}
      {dockItems.map((app) => {
        const win = windows.find((w) => w.appId === app.id && w.animPhase !== 'closing');
        const isOpen = Boolean(win);
        const isActive = Boolean(win && win.id === activeWindowId && win.state !== 'minimized' && win.animPhase !== 'minimizing');
        const isPopIn = !app.pinToTaskbar && isOpen;
        const showPreview = isOpen && hoveredAppId === app.id && !startMenuOpen && !taskViewOpen;

        return (
          <div
            key={app.id}
            className="kiyovn-os-taskbar-item-wrap"
            onMouseEnter={() => {
              if (isOpen) handlePreviewEnter(app.id);
            }}
            onMouseLeave={handlePreviewLeave}
          >
            <button
              type="button"
              className={[
                'kiyovn-os-taskbar-btn',
                isActive ? 'is-active' : '',
                isPopIn ? 'is-popin' : '',
                bouncingAppId === app.id ? 'is-bouncing' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-label={app.title}
              onClick={() => handleDockClick(app)}
            >
              <OsAppIcon iconId={app.iconId} size={26} />
              {!isOpen && <span className="kiyovn-os-taskbar-tooltip">{app.title}</span>}
              {isOpen && <span className="kiyovn-os-taskbar-indicator" />}
            </button>

            {showPreview && win && (
              <div
                className="kiyovn-os-taskbar-preview"
                onMouseEnter={() => handlePreviewEnter(app.id)}
                onMouseLeave={handlePreviewLeave}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <OsAppIcon iconId={app.iconId} size={16} />
                    <span style={{ fontSize: 12, color: 'var(--text-primary, #111827)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {win.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Đóng ${win.title}`}
                    title="Đóng cửa sổ"
                    onClick={(e) => {
                      e.stopPropagation();
                      setHoveredAppId(null);
                      requestCloseWindow(win.id);
                    }}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 4,
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-secondary, #475569)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = '#C42B1C';
                      e.currentTarget.style.color = '#FFFFFF';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                      e.currentTarget.style.color = 'var(--text-secondary, #475569)';
                    }}
                  >
                    <CloseOutlined style={{ fontSize: 10 }} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setHoveredAppId(null);
                    focusWindow(win.id);
                  }}
                  style={{
                    width: '100%',
                    height: 92,
                    borderRadius: 5,
                    border: `1px solid ${isActive ? 'var(--os-accent, #009688)' : 'var(--border-color, #CBD5E1)'}`,
                    background: 'var(--bg-surface, #FFFFFF)',
                    padding: 10,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    textAlign: 'center',
                  }}
                >
                  <OsAppIcon iconId={app.iconId} size={34} />
                  <span style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {win.state === 'minimized' ? 'Đang thu nhỏ - Bấm để mở' : win.currentPath}
                  </span>
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      {/* Windows 11 Quick Settings Flyout (Smooth Open & Close) */}
      <div
        aria-hidden={!quickSettingsOpen}
        className={`kiyovn-os-quick-flyout ${quickSettingsOpen ? '' : 'is-hidden'}`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
          <button
            type="button"
            onClick={() => setTheme(settings.theme === 'dark' ? 'light' : 'dark')}
            style={{
              height: 48,
              padding: '0 12px',
              borderRadius: 6,
              border: '1px solid var(--os-glass-border)',
              background: settings.theme === 'dark' ? 'var(--os-accent, #009688)' : 'var(--bg-surface, #FFFFFF)',
              color: settings.theme === 'dark' ? '#FFFFFF' : 'var(--text-primary, #111827)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            {settings.theme === 'dark' ? <MoonOutlined /> : <SunOutlined />}
            <span>{settings.theme === 'dark' ? 'Chế độ Tối' : 'Chế độ Sáng'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              updatePreferences({
                taskbarAlign: preferences.taskbarAlign === 'center' ? 'left' : 'center',
              })
            }
            style={{
              height: 48,
              padding: '0 12px',
              borderRadius: 6,
              border: '1px solid var(--os-glass-border)',
              background: 'var(--bg-surface, #FFFFFF)',
              color: 'var(--text-primary, #111827)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            <DesktopOutlined />
            <span>{preferences.taskbarAlign === 'center' ? 'Taskbar: Giữa' : 'Taskbar: Trái'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              closeAllFlyouts();
              if (settingsApp) openApp(settingsApp, `${settingsApp.defaultPath}?section=personalization`);
            }}
            style={{
              height: 48,
              padding: '0 12px',
              borderRadius: 6,
              border: '1px solid var(--os-glass-border)',
              background: 'var(--bg-surface, #FFFFFF)',
              color: 'var(--text-primary, #111827)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            <BgColorsOutlined />
            <span>Đổi hình nền</span>
          </button>

          <button
            type="button"
            onClick={() => {
              closeAllFlyouts();
              updatePreferences({ shellMode: 'classic' });
            }}
            style={{
              height: 48,
              padding: '0 12px',
              borderRadius: 6,
              border: '1px solid var(--os-glass-border)',
              background: 'var(--bg-surface, #FFFFFF)',
              color: 'var(--text-primary, #111827)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            <LayoutOutlined />
            <span>Web cổ điển</span>
          </button>
        </div>
      </div>

      {/* Windows 11 Notification Center Flyout (Smooth Open & Close) */}
      <div
        aria-hidden={!notificationsOpen}
        className={`kiyovn-os-quick-flyout ${notificationsOpen ? '' : 'is-hidden'}`}
        style={{ maxHeight: 460 }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 14, color: 'var(--text-primary, #111827)' }}>
            Thông báo
          </span>
          {notificationsApp && (
            <button
              type="button"
              onClick={() => {
                closeAllFlyouts();
                openApp(notificationsApp);
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--os-accent, #009688)',
                cursor: 'pointer',
                fontSize: 12.5,
              }}
            >
              Xem tất cả
            </button>
          )}
        </div>

        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 370 }}>
          {groupedSystemAlerts.length === 0 && notifications.length === 0 ? (
            <div style={{ padding: '28px 8px', textAlign: 'center', color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
              Không có thông báo hoặc cảnh báo mới.
            </div>
          ) : (
            <>
              {groupedSystemAlerts.slice(0, 20).map((grp) => {
                const al = grp.representative;
                const disp = formatGroupedAlertDisplay(grp);
                const isErr = grp.highestSeverity === 'error' || grp.highestSeverity === 'blocker';
                return (
                  <button
                    key={`alert-${grp.alertCode}`}
                    type="button"
                    onClick={() => {
                      closeAllFlyouts();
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
                          const target = findOsAppForPath(route, apps);
                          if (target) openApp(target, route);
                          return;
                        }
                      }
                      setQuickResolveAlert(al);
                    }}
                    style={{
                      width: '100%',
                      border: '1px solid var(--os-glass-border)',
                      borderLeft: `3px solid ${isErr ? '#DC2626' : '#D97706'}`,
                      borderRadius: 6,
                      padding: '8px 10px',
                      background: 'var(--bg-surface, #FFFFFF)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                      textDecoration: 'none',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 12.5, color: isErr ? '#B91C1C' : '#92400E', textDecoration: 'none' }}>
                        {disp.title}
                      </span>
                      <span
                        style={{
                          fontSize: 11.5,
                          color: '#009688',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                          textDecoration: 'none',
                        }}
                      >
                        {al.actionLabel || 'Xử lý ngay'}
                      </span>
                    </div>
                    {disp.message && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', lineHeight: 1.4, textDecoration: 'none' }}>
                        {disp.message}
                      </div>
                    )}
                  </button>
                );
              })}
              {notifications.slice(0, 10).map((item) => (
                <button
                  key={item.id || item.key}
                  type="button"
                  onClick={() => {
                    dataService.markNotificationAsRead(item.id || item.key || '');
                    setNotifications(dataService.getNotifications());
                    closeAllFlyouts();
                    if (item.link) {
                      const target = findOsAppForPath(item.link, apps);
                      if (target) openApp(target, item.link);
                    }
                  }}
                  style={{
                    width: '100%',
                    border: '1px solid var(--os-glass-border)',
                    borderRadius: 6,
                    padding: '9px 11px',
                    background: item.unread ? 'var(--os-glass-active)' : 'var(--bg-surface, #FFFFFF)',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  <div style={{ fontSize: 13, color: 'var(--text-primary, #111827)' }}>{item.title}</div>
                  {item.message && (
                    <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', lineHeight: 1.4 }}>
                      {item.message}
                    </div>
                  )}
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      {/* Exact Windows 11 Edge-to-Edge 48px Taskbar */}
      <footer
        className={`kiyovn-os-taskbar ${preferences.taskbarAlign === 'left' ? 'is-left' : ''}`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {preferences.taskbarAlign === 'center' ? (
          <>
            <div />
            {renderDock()}
          </>
        ) : (
          <>
            {renderDock()}
            <div />
          </>
        )}

        {/* Authentic Windows 11 System Tray */}
        <div className="kiyovn-os-tray">
          <button
            type="button"
            className={`kiyovn-os-tray-btn ${quickSettingsOpen ? 'is-active' : ''}`}
            title="Cài đặt nhanh"
            onClick={toggleQuickSettings}
          >
            <Win11WifiSvg />
            <Win11SpeakerSvg />
            <Win11BatterySvg />
          </button>

          <button
            type="button"
            className={`kiyovn-os-tray-btn ${notificationsOpen ? 'is-active' : ''}`}
            title={`${timeText} - ${dateText}`}
            onClick={toggleNotifications}
            style={{ gap: 8, padding: '0 8px' }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.25 }}>
              <span style={{ fontSize: 12, color: 'var(--text-primary, #111827)' }}>{timeText}</span>
              <span style={{ fontSize: 11.5, color: 'var(--text-primary, #111827)', opacity: 0.85 }}>{dateText}</span>
            </div>
            <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
              <BellOutlined style={{ fontSize: 14 }} />
              {unreadCount > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -6,
                    minWidth: 14,
                    height: 14,
                    padding: '0 3px',
                    borderRadius: 99,
                    background: '#C42B1C',
                    color: '#FFFFFF',
                    fontSize: 9.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </span>
          </button>

          {/* Show Desktop Sliver */}
          <button
            type="button"
            className="kiyovn-os-show-desktop"
            title="Hiện màn hình chính (Thu nhỏ tất cả)"
            aria-label="Hiện màn hình chính"
            onClick={minimizeAllWindows}
          />
        </div>
      </footer>

      <AlertQuickResolveModal
        open={Boolean(quickResolveAlert)}
        alert={quickResolveAlert}
        onClose={() => setQuickResolveAlert(null)}
        onResolved={() => {
          void loadSystemAlerts();
          void dataService.refreshNotifications().then(setNotifications);
        }}
        onOpenRoute={(route) => {
          const target = findOsAppForPath(route, apps);
          if (target) openApp(target, route);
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
          const settingsRoute = tab ? `/admin/finance/cash/settings?tab=${tab}` : '/admin/finance/cash/settings';
          const target = findOsAppForPath(settingsRoute, apps);
          if (target) openApp(target, settingsRoute);
        }}
      />
    </>
  );
};
