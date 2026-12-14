import React, { useEffect, useMemo, useState } from 'react';
import {
  BellOutlined,
  BgColorsOutlined,
  ControlOutlined,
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

  // Combine pinned apps + any currently open unpinned apps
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

  return (
    <>
      {/* Quick Settings Flyout */}
      {quickSettingsOpen && (
        <div
          className="kiyovn-os-quick-flyout"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Điều khiển nhanh</span>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>KIYOVN OS</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <button
              type="button"
              onClick={() => setTheme(settings.theme === 'dark' ? 'light' : 'dark')}
              style={{
                height: 44,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: settings.theme === 'dark' ? 'var(--color-accent-soft, #E0F2F1)' : 'var(--bg-surface, #FFFFFF)',
                color: settings.theme === 'dark' ? 'var(--os-accent, #009688)' : 'var(--text-primary, #0F172A)',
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
                height: 44,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: 'var(--bg-surface, #FFFFFF)',
                color: 'var(--text-primary, #0F172A)',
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
                height: 44,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: 'var(--bg-surface, #FFFFFF)',
                color: 'var(--text-primary, #0F172A)',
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
                height: 44,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: 'var(--bg-surface, #FFFFFF)',
                color: 'var(--text-primary, #0F172A)',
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

      {/* Notification Center Flyout */}
      {notificationsOpen && (
        <div
          className="kiyovn-os-quick-flyout"
          style={{ maxHeight: 460 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
              Trung tâm thông báo {unreadCount > 0 ? `(${unreadCount})` : ''}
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
              <div style={{ padding: '24px 8px', textAlign: 'center', color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
                Hiện chưa có thông báo mới.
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
                    border: '1px solid var(--border-color, #E2E8F0)',
                    borderRadius: 8,
                    padding: '9px 11px',
                    background: item.unread ? 'var(--color-accent-soft, #E0F2F1)' : 'var(--bg-surface, #FFFFFF)',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>{item.title}</div>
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

      {/* Main Bottom Taskbar */}
      <footer
        className="kiyovn-os-taskbar"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {preferences.taskbarAlign === 'center' && (
          <div style={{ width: 140, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', whiteSpace: 'nowrap' }}>
              KIYOVN OS
            </span>
          </div>
        )}

        {/* Center/Left App Dock */}
        <div className={`kiyovn-os-taskbar-center ${preferences.taskbarAlign === 'left' ? 'is-left' : ''}`}>
          {/* Start Button */}
          <button
            type="button"
            className={`kiyovn-os-taskbar-btn ${startMenuOpen ? 'is-active' : ''}`}
            title="Start (Danh sách ứng dụng)"
            aria-label="Start"
            onClick={toggleStartMenu}
          >
            <OsAppIcon iconId="kiyovn" size={24} />
          </button>

          {/* Search Button */}
          <button
            type="button"
            className="kiyovn-os-taskbar-btn"
            title="Tìm ứng dụng và chức năng"
            onClick={() => toggleStartMenu()}
            style={{
              padding: '0 10px',
              background: 'var(--bg-subtle, rgba(241, 245, 249, 0.72))',
              border: '1px solid var(--os-glass-border)',
              height: 32,
              borderRadius: 16,
              marginRight: 4,
            }}
          >
            <SearchOutlined style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }} />
            <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tìm kiếm</span>
          </button>

          {/* Pinned & Running Apps */}
          {dockItems.map((app) => {
            const win = windows.find((w) => w.appId === app.id);
            const isOpen = Boolean(win);
            const isActive = Boolean(win && win.id === activeWindowId && win.state !== 'minimized');
            return (
              <button
                key={app.id}
                type="button"
                className={`kiyovn-os-taskbar-btn ${isActive ? 'is-active' : ''}`}
                title={app.title}
                aria-label={app.title}
                onClick={() => handleDockClick(app)}
              >
                <OsAppIcon iconId={app.iconId} size={26} />
                {isOpen && <span className="kiyovn-os-taskbar-indicator" />}
              </button>
            );
          })}
        </div>

        {/* Right System Tray */}
        <div className="kiyovn-os-tray">
          <button
            type="button"
            className="kiyovn-os-tray-btn"
            title="Điều khiển nhanh (Sáng/Tối, Hình nền, Web cổ điển)"
            onClick={toggleQuickSettings}
          >
            <ControlOutlined style={{ fontSize: 14 }} />
            {settings.theme === 'dark' ? <MoonOutlined style={{ fontSize: 13 }} /> : <SunOutlined style={{ fontSize: 13 }} />}
          </button>

          <button
            type="button"
            className="kiyovn-os-tray-btn"
            title="Thông báo"
            onClick={toggleNotifications}
            style={{ position: 'relative' }}
          >
            <BellOutlined style={{ fontSize: 15 }} />
            {unreadCount > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: 4,
                  right: 3,
                  minWidth: 15,
                  height: 15,
                  padding: '0 4px',
                  borderRadius: 99,
                  background: '#DC2626',
                  color: '#FFFFFF',
                  fontSize: 10,
                  lineHeight: '15px',
                  textAlign: 'center',
                }}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className="kiyovn-os-tray-btn"
            title={`${timeText} · ${dateText}`}
            onClick={toggleNotifications}
            style={{ flexDirection: 'column', gap: 0, lineHeight: 1.2, alignItems: 'flex-end', padding: '0 8px' }}
          >
            <span style={{ fontSize: 12, color: 'var(--text-primary, #0F172A)' }}>{timeText}</span>
            <span style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>{dateText}</span>
          </button>

          <button
            type="button"
            className="kiyovn-os-show-desktop"
            title="Hiện màn hình Desktop (thu nhỏ tất cả cửa sổ)"
            aria-label="Hiện Desktop"
            onClick={minimizeAllWindows}
          />
        </div>
      </footer>
    </>
  );
};
