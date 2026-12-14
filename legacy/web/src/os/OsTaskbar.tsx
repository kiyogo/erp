import React, { useEffect, useMemo, useState } from 'react';
import {
  BellOutlined,
  BgColorsOutlined,
  DesktopOutlined,
  LayoutOutlined,
  MoonOutlined,
  SearchOutlined,
  SunOutlined,
} from '@ant-design/icons';
import { dataService, type AppNotification } from '../services/dataService';
import { useAppearanceSettings } from '../hooks/useAppearanceSettings';
import { OsAppIcon } from './osIcons';
import { findOsAppForPath, type OsAppDefinition } from './osApps';
import { useOsStore } from './osStore';

interface OsTaskbarProps {
  apps: OsAppDefinition[];
  isEmployeePortal: boolean;
}

/** Authentic thin-stroke Windows 11 system tray glyphs */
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
  const preferences = useOsStore((s) => s.preferences);

  const openApp = useOsStore((s) => s.openApp);
  const focusWindow = useOsStore((s) => s.focusWindow);
  const minimizeWindow = useOsStore((s) => s.minimizeWindow);
  const minimizeAllWindows = useOsStore((s) => s.minimizeAllWindows);
  const toggleStartMenu = useOsStore((s) => s.toggleStartMenu);
  const toggleQuickSettings = useOsStore((s) => s.toggleQuickSettings);
  const toggleNotifications = useOsStore((s) => s.toggleNotifications);
  const closeAllFlyouts = useOsStore((s) => s.closeAllFlyouts);
  const updatePreferences = useOsStore((s) => s.updatePreferences);

  const { settings, setTheme } = useAppearanceSettings();

  const [now, setNow] = useState(() => new Date());
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const load = () => setNotifications(dataService.getNotifications());
    load();
    const timer = window.setInterval(load, 8000);
    return () => window.clearInterval(timer);
  }, []);

  const unreadCount = useMemo(() => notifications.filter((n) => n.unread).length, [notifications]);

  const dockItems = useMemo(() => {
    const pinned = apps.filter((a) => a.pinToTaskbar);
    const pinnedIds = new Set(pinned.map((a) => a.id));
    const extraOpenApps = windows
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

  const handleDockClick = (app: OsAppDefinition) => {
    const openWin = windows.find((w) => w.appId === app.id);
    if (!openWin) {
      openApp(app);
      return;
    }
    if (openWin.id === activeWindowId && openWin.state !== 'minimized') {
      minimizeWindow(openWin.id);
    } else {
      focusWindow(openWin.id);
    }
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

      {/* Pinned & Running App Icons */}
      {dockItems.map((app) => {
        const win = windows.find((w) => w.appId === app.id);
        const isOpen = Boolean(win);
        const isActive = Boolean(win && win.id === activeWindowId && win.state !== 'minimized');
        return (
          <button
            key={app.id}
            type="button"
            className={`kiyovn-os-taskbar-btn ${isActive ? 'is-active' : ''}`}
            aria-label={app.title}
            onClick={() => handleDockClick(app)}
          >
            <OsAppIcon iconId={app.iconId} size={26} />
            <span className="kiyovn-os-taskbar-tooltip">{app.title}</span>
            {isOpen && <span className="kiyovn-os-taskbar-indicator" />}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      {/* Windows 11 Quick Settings Flyout */}
      {quickSettingsOpen && (
        <div
          className="kiyovn-os-quick-flyout"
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
      )}

      {/* Windows 11 Notification Center Flyout */}
      {notificationsOpen && (
        <div
          className="kiyovn-os-quick-flyout"
          style={{ maxHeight: 460 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 14, color: 'var(--text-primary, #111827)' }}>
              Thông báo {unreadCount > 0 ? `(${unreadCount})` : ''}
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
            {notifications.length === 0 ? (
              <div style={{ padding: '28px 8px', textAlign: 'center', color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
                Không có thông báo mới.
              </div>
            ) : (
              notifications.slice(0, 12).map((item) => (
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
              ))
            )}
          </div>
        </div>
      )}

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
            title={`${timeText} · ${dateText}`}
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
                    lineHeight: '14px',
                    textAlign: 'center',
                  }}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </span>
          </button>

          <button
            type="button"
            className="kiyovn-os-show-desktop"
            title="Hiện màn hình nền"
            aria-label="Hiện màn hình nền"
            onClick={minimizeAllWindows}
          />
        </div>
      </footer>
    </>
  );
};
