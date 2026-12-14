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
      <button
        type="button"
        className={`kiyovn-os-taskbar-btn ${startMenuOpen ? 'is-active' : ''}`}
        aria-label="Start"
        onClick={toggleStartMenu}
      >
        <OsAppIcon iconId="kiyovn" size={25} />
        <span className="kiyovn-os-taskbar-tooltip">Start · Danh sách ứng dụng</span>
      </button>

      <button
        type="button"
        className="kiyovn-os-taskbar-btn"
        aria-label="Tìm kiếm"
        onClick={() => toggleStartMenu()}
        style={{
          height: 34,
          padding: '0 12px',
          borderRadius: 99,
          background: 'var(--bg-subtle, rgba(241, 245, 249, 0.72))',
          border: '1px solid var(--os-glass-border)',
          marginRight: 2,
        }}
      >
        <SearchOutlined style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }} />
        <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tìm kiếm</span>
      </button>

      <div style={{ width: 1, height: 22, background: 'var(--os-glass-border)', margin: '0 4px' }} />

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
            <OsAppIcon iconId={app.iconId} size={27} />
            <span className="kiyovn-os-taskbar-tooltip">{app.title}</span>
            {isOpen && <span className="kiyovn-os-taskbar-indicator" />}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      {/* Quick Settings Acrylic Flyout */}
      {quickSettingsOpen && (
        <div
          className="kiyovn-os-quick-flyout"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)' }}>Điều khiển nhanh</span>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>KIYOVN OS</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <button
              type="button"
              onClick={() => setTheme(settings.theme === 'dark' ? 'light' : 'dark')}
              style={{
                height: 46,
                padding: '0 12px',
                borderRadius: 10,
                border: '1px solid var(--os-glass-border)',
                background: settings.theme === 'dark' ? 'var(--os-glass-active)' : 'var(--bg-surface, #FFFFFF)',
                color: settings.theme === 'dark' ? 'var(--os-accent, #009688)' : 'var(--text-primary, #0F172A)',
                display: 'flex',
                alignItems: 'center',
                gap: 9,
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
                height: 46,
                padding: '0 12px',
                borderRadius: 10,
                border: '1px solid var(--os-glass-border)',
                background: 'var(--bg-surface, #FFFFFF)',
                color: 'var(--text-primary, #0F172A)',
                display: 'flex',
                alignItems: 'center',
                gap: 9,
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
                height: 46,
                padding: '0 12px',
                borderRadius: 10,
                border: '1px solid var(--os-glass-border)',
                background: 'var(--bg-surface, #FFFFFF)',
                color: 'var(--text-primary, #0F172A)',
                display: 'flex',
                alignItems: 'center',
                gap: 9,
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
                height: 46,
                padding: '0 12px',
                borderRadius: 10,
                border: '1px solid var(--os-glass-border)',
                background: 'var(--bg-surface, #FFFFFF)',
                color: 'var(--text-primary, #0F172A)',
                display: 'flex',
                alignItems: 'center',
                gap: 9,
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

      {/* Notification Center Acrylic Flyout */}
      {notificationsOpen && (
        <div
          className="kiyovn-os-quick-flyout"
          style={{ maxHeight: 470 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)' }}>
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
                Mở toàn bộ
              </button>
            )}
          </div>

          <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 376 }}>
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
                    borderRadius: 10,
                    padding: '10px 12px',
                    background: item.unread ? 'var(--os-glass-active)' : 'var(--bg-surface, #FFFFFF)',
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

      {/* Floating Acrylic Taskbar */}
      <footer
        className="kiyovn-os-taskbar-wrap"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className={`kiyovn-os-taskbar-bar ${preferences.taskbarAlign === 'left' ? 'is-left' : ''}`}>
          {preferences.taskbarAlign === 'center' ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 4 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: 'var(--os-accent, #009688)',
                  }}
                />
                <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                  {windows.length > 0 ? `${windows.length} cửa sổ đang mở` : 'KIYOVN OS'}
                </span>
              </div>
              {renderDock()}
            </>
          ) : (
            <>
              {renderDock()}
              <div />
            </>
          )}

          {/* Right System Tray */}
          <div className="kiyovn-os-tray">
            <button
              type="button"
              className={`kiyovn-os-tray-btn ${quickSettingsOpen ? 'is-active' : ''}`}
              title="Điều khiển nhanh"
              onClick={toggleQuickSettings}
            >
              <ControlOutlined style={{ fontSize: 14 }} />
              {settings.theme === 'dark' ? <MoonOutlined style={{ fontSize: 13 }} /> : <SunOutlined style={{ fontSize: 13 }} />}
            </button>

            <button
              type="button"
              className={`kiyovn-os-tray-btn ${notificationsOpen ? 'is-active' : ''}`}
              title="Trung tâm thông báo"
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
                    background: '#E11D48',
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
              <span style={{ fontSize: 12.5, color: 'var(--text-primary, #0F172A)' }}>{timeText}</span>
              <span style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>{dateText}</span>
            </button>

            <button
              type="button"
              className="kiyovn-os-show-desktop"
              title="Hiện màn hình Desktop"
              aria-label="Hiện Desktop"
              onClick={minimizeAllWindows}
            />
          </div>
        </div>
      </footer>
    </>
  );
};
