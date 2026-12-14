import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftOutlined,
  BgColorsOutlined,
  LayoutOutlined,
  LogoutOutlined,
  ReloadOutlined,
  RightOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { useAuth } from '../context/AuthContext';
import { useAppearanceSettings } from '../hooks/useAppearanceSettings';
import { OsAppIcon } from './osIcons';
import {
  findOsAppForPath,
  getAvailableOsApps,
  type OsAppDefinition,
} from './osApps';
import {
  applyOsAccentToDocument,
  useOsStore,
} from './osStore';
import { getWallpaperPreset } from './osWallpapers';
import { OsWindow } from './OsWindow';
import { OsStartMenu } from './OsStartMenu';
import { OsTaskbar } from './OsTaskbar';
import { WindowRouterHost } from './WindowRouterHost';

interface OsDesktopShellProps {
  isEmployeePortal: boolean;
  isAdmin: boolean;
  delegatedPermissions?: Record<string, any> | null;
  initialPath: string;
  onOuterNavigate: (path: string) => void;
  onLogout: () => void;
  filesRenderer?: React.ReactNode;
  settingsRenderer?: React.ReactNode;
}

const MOBILE_BREAKPOINT = 992;

function getGreetingVi(date: Date): string {
  const h = date.getHours();
  if (h < 12) return 'Chào buổi sáng';
  if (h < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}

export const OsDesktopShell: React.FC<OsDesktopShellProps> = ({
  isEmployeePortal,
  isAdmin,
  delegatedPermissions,
  initialPath,
  onOuterNavigate,
  onLogout,
  filesRenderer,
  settingsRenderer,
}) => {
  const { user } = useAuth();
  const { settings } = useAppearanceSettings();
  const windows = useOsStore((s) => s.windows);
  const activeWindowId = useOsStore((s) => s.activeWindowId);
  const selectedDesktopIconId = useOsStore((s) => s.selectedDesktopIconId);
  const snapPreview = useOsStore((s) => s.snapPreview);
  const preferences = useOsStore((s) => s.preferences);

  const openApp = useOsStore((s) => s.openApp);
  const closeAllFlyouts = useOsStore((s) => s.closeAllFlyouts);
  const setSelectedDesktopIconId = useOsStore((s) => s.setSelectedDesktopIconId);
  const updatePreferences = useOsStore((s) => s.updatePreferences);
  const syncPreferencesFromStorage = useOsStore((s) => s.syncPreferencesFromStorage);

  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT,
  );
  const [mobileOpenApp, setMobileOpenApp] = useState<{ app: OsAppDefinition; path: string } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [sortAlphabetical, setSortAlphabetical] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const initializedRef = useRef(false);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(t);
  }, []);

  const availableApps = useMemo(
    () => getAvailableOsApps(isEmployeePortal, delegatedPermissions),
    [isEmployeePortal, delegatedPermissions],
  );

  const desktopApps = useMemo(() => {
    const visible = availableApps.filter((a) => a.showOnDesktop);
    if (!sortAlphabetical) return visible;
    return [...visible].sort((a, b) => a.title.localeCompare(b.title, 'vi'));
  }, [availableApps, sortAlphabetical]);

  useEffect(() => {
    applyOsAccentToDocument(preferences.accentColor);
  }, [preferences.accentColor]);

  useEffect(() => {
    const onPrefsSync = () => syncPreferencesFromStorage();
    window.addEventListener('storage', onPrefsSync);
    window.addEventListener('kiyovn-os-prefs-updated', onPrefsSync);
    return () => {
      window.removeEventListener('storage', onPrefsSync);
      window.removeEventListener('kiyovn-os-prefs-updated', onPrefsSync);
    };
  }, [syncPreferencesFromStorage]);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= MOBILE_BREAKPOINT);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const clean = initialPath.replace(/\/+$/, '') || '/';
    const isLandingDesktop =
      clean === '/' ||
      clean === '/admin' ||
      clean === '/admin/dashboard' ||
      clean === '/employee' ||
      clean === '/employee/home';
    if (!isLandingDesktop) {
      const target = findOsAppForPath(clean, availableApps);
      if (target) {
        if (window.innerWidth <= MOBILE_BREAKPOINT) {
          setMobileOpenApp({ app: target, path: initialPath });
        } else {
          openApp(target, initialPath);
        }
      }
    }
  }, [availableApps, initialPath, openApp]);

  const activePreset = useMemo(() => getWallpaperPreset(preferences.wallpaperId), [preferences.wallpaperId]);
  const isSystemDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const effectivePreset =
    isSystemDark && preferences.wallpaperId === 'kiyovn-bloom-light'
      ? getWallpaperPreset('kiyovn-bloom-dark')
      : activePreset;

  const isDarkWallpaper = preferences.customWallpaperUrl ? true : effectivePreset.tone === 'dark';

  const wallpaperStyle = useMemo((): React.CSSProperties => {
    const blurFilter = preferences.wallpaperBlur > 0 ? `blur(${preferences.wallpaperBlur}px)` : undefined;
    if (preferences.customWallpaperUrl) {
      return {
        backgroundImage: `url("${preferences.customWallpaperUrl.replace(/"/g, '\\"')}")`,
        backgroundSize: preferences.wallpaperFit === 'center' ? 'auto' : preferences.wallpaperFit,
        backgroundPosition: 'center',
        backgroundColor: isSystemDark ? '#0D1117' : '#E2E8F0',
        filter: blurFilter,
        transform: preferences.wallpaperBlur > 0 ? 'scale(1.04)' : undefined,
      };
    }
    return {
      backgroundColor: effectivePreset.background,
      backgroundImage: effectivePreset.backgroundImage,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      filter: blurFilter,
      transform: preferences.wallpaperBlur > 0 ? 'scale(1.04)' : undefined,
    };
  }, [preferences.customWallpaperUrl, preferences.wallpaperFit, preferences.wallpaperBlur, effectivePreset, isSystemDark]);

  const iconGlyphSize =
    preferences.desktopIconSize === 'small' ? 36 : preferences.desktopIconSize === 'large' ? 50 : 44;

  const settingsApp = availableApps.find((a) => a.customChrome === 'settings');
  const quickWidgetApps = useMemo(() => {
    const ids = isEmployeePortal
      ? ['emp-files', 'emp-tasks', 'emp-attendance', 'emp-settings']
      : ['files', 'finance', 'ai', 'settings'];
    return ids
      .map((id) => availableApps.find((a) => a.id === id))
      .filter((a): a is OsAppDefinition => Boolean(a));
  }, [availableApps, isEmployeePortal]);

  const userName = user?.name || user?.email || (isAdmin ? 'Quản trị viên' : 'Nhân viên');
  const userRoleLabel = isAdmin ? 'Quản trị hệ thống' : 'Cổng nhân viên';
  const clockHm = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
  const dateFull = now.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  const anyVisibleWindow = windows.some((w) => w.state !== 'minimized');

  if (isMobile) {
    return (
      <div className="kiyovn-os-root">
        <div className="kiyovn-os-wallpaper" style={wallpaperStyle} />
        <div className="kiyovn-os-mobile-shell">
          {mobileOpenApp ? (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-page, #F8FAFC)' }}>
              <div
                style={{
                  height: 46,
                  padding: '0 10px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  background: 'var(--bg-surface, #FFFFFF)',
                  borderBottom: '1px solid var(--border-color, #E2E8F0)',
                  flexShrink: 0,
                }}
              >
                <button
                  type="button"
                  onClick={() => setMobileOpenApp(null)}
                  style={{
                    height: 32,
                    padding: '0 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color, #E2E8F0)',
                    background: 'var(--bg-surface, #FFFFFF)',
                    color: 'var(--text-primary, #0F172A)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                    fontSize: 13,
                  }}
                >
                  <ArrowLeftOutlined />
                  <span>Màn hình chính</span>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <OsAppIcon iconId={mobileOpenApp.app.iconId} size={22} />
                  <span style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {mobileOpenApp.app.title}
                  </span>
                </div>
              </div>
              <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                <WindowRouterHost
                  windowId={`mobile_${mobileOpenApp.app.id}`}
                  app={mobileOpenApp.app}
                  currentPath={mobileOpenApp.path}
                  availableApps={availableApps}
                  onOuterNavigate={onOuterNavigate}
                  filesRenderer={filesRenderer}
                  settingsRenderer={settingsRenderer}
                />
              </div>
            </div>
          ) : (
            <>
              <div
                style={{
                  padding: '16px 16px 8px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <OsAppIcon iconId="kiyovn" size={28} />
                  <div>
                    <div style={{ fontSize: 15, color: isDarkWallpaper ? '#F8FAFC' : '#0F172A' }}>KIYOVN OS</div>
                    <div style={{ fontSize: 11.5, color: isDarkWallpaper ? 'rgba(248,250,252,0.75)' : '#475569' }}>{dateFull}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => updatePreferences({ shellMode: 'classic' })}
                    style={{
                      height: 32,
                      padding: '0 10px',
                      borderRadius: 8,
                      border: '1px solid var(--os-glass-border)',
                      background: 'var(--os-acrylic-bg)',
                      backdropFilter: 'blur(16px)',
                      color: 'var(--text-primary, #0F172A)',
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    Web cổ điển
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    aria-label="Đăng xuất"
                    style={{
                      height: 32,
                      width: 32,
                      borderRadius: 8,
                      border: '1px solid var(--os-glass-border)',
                      background: 'var(--os-acrylic-bg)',
                      backdropFilter: 'blur(16px)',
                      color: '#DC2626',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <LogoutOutlined />
                  </button>
                </div>
              </div>

              <div className="kiyovn-os-mobile-grid">
                {availableApps.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    className={`kiyovn-os-desktop-icon ${isDarkWallpaper ? 'is-dark-wallpaper' : ''}`}
                    onClick={() => setMobileOpenApp({ app, path: app.defaultPath })}
                  >
                    <OsAppIcon iconId={app.iconId} size={46} />
                    <span className="kiyovn-os-desktop-label">{app.title}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="kiyovn-os-root"
      onPointerDown={() => {
        closeAllFlyouts();
        setContextMenu(null);
      }}
    >
      {/* HD Vector / Custom Photo Wallpaper */}
      <div className="kiyovn-os-wallpaper" style={wallpaperStyle} />
      <div
        className="kiyovn-os-wallpaper-scrim"
        style={{
          background: preferences.customWallpaperUrl
            ? 'linear-gradient(180deg, rgba(15, 23, 42, 0.22) 0%, rgba(15, 23, 42, 0.1) 50%, rgba(15, 23, 42, 0.28) 100%)'
            : 'transparent',
        }}
      />

      {/* Desktop Icon Workspace + Floating Glass Widgets */}
      <main
        className="kiyovn-os-desktop"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setSelectedDesktopIconId(null);
          }
        }}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('.kiyovn-os-window')) return;
          e.preventDefault();
          closeAllFlyouts();
          const clampedX = Math.min(e.clientX, window.innerWidth - 252);
          const clampedY = Math.min(e.clientY, window.innerHeight - 300);
          setContextMenu({ x: clampedX, y: clampedY });
        }}
      >
        {preferences.showDesktopIcons ? (
          <div className={`kiyovn-os-icon-grid is-${preferences.desktopIconSize}`}>
            {desktopApps.map((app) => {
              const isSelected = selectedDesktopIconId === app.id;
              return (
                <button
                  key={app.id}
                  type="button"
                  className={[
                    'kiyovn-os-desktop-icon',
                    isDarkWallpaper ? 'is-dark-wallpaper' : '',
                    isSelected ? 'is-selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  title={`${app.title} · Nhấn đúp để mở`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedDesktopIconId(app.id);
                    setContextMenu(null);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    openApp(app);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      openApp(app);
                    }
                  }}
                >
                  <OsAppIcon iconId={app.iconId} size={iconGlyphSize} />
                  <span className="kiyovn-os-desktop-label">{app.title}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div />
        )}

        {/* Right Floating Studio Widgets (subtle glass clock + quick open) */}
        {!anyVisibleWindow && (
          <aside className="kiyovn-os-desktop-widgets" onClick={(e) => e.stopPropagation()}>
            <div className="kiyovn-os-widget-card">
              <div style={{ fontSize: 38, lineHeight: 1.05, letterSpacing: '-0.02em', color: 'var(--text-primary, #0F172A)' }}>
                {clockHm}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', marginTop: 4, textTransform: 'capitalize' }}>
                {dateFull}
              </div>
              <div style={{ height: 1, background: 'var(--os-glass-border)', margin: '12px 0' }} />
              <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
                {getGreetingVi(now)}, {userName}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                {userRoleLabel} · Nhấp đúp biểu tượng để mở cửa sổ
              </div>
            </div>

            <div className="kiyovn-os-widget-card" style={{ padding: '12px 12px' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', padding: '2px 10px 8px 10px' }}>
                Mở nhanh không gian làm việc
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {quickWidgetApps.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    className="kiyovn-os-widget-quick-btn"
                    onClick={() => openApp(app)}
                  >
                    <OsAppIcon iconId={app.iconId} size={28} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>{app.title}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {app.subtitle}
                      </div>
                    </div>
                    <RightOutlined style={{ fontSize: 11, color: 'var(--text-muted, #94A3B8)' }} />
                  </button>
                ))}
              </div>
            </div>
          </aside>
        )}
      </main>

      {/* Snap Preview Overlay */}
      {snapPreview && (
        <div
          className="kiyovn-os-snap-preview"
          style={
            snapPreview === 'left'
              ? { left: 10, top: 10, width: 'calc(50vw - 14px)', height: 'calc(100vh - 70px)' }
              : snapPreview === 'right'
                ? { left: 'calc(50vw + 4px)', top: 10, width: 'calc(50vw - 14px)', height: 'calc(100vh - 70px)' }
                : { left: 10, top: 10, width: 'calc(100vw - 20px)', height: 'calc(100vh - 70px)' }
          }
        />
      )}

      {/* Open Floating Application Windows */}
      {windows.map((win) => {
        const app = availableApps.find((a) => a.id === win.appId);
        if (!app) return null;
        return (
          <OsWindow
            key={win.id}
            win={win}
            app={app}
            isFocused={win.id === activeWindowId}
            isEmployeePortal={isEmployeePortal}
            delegatedPermissions={delegatedPermissions}
            availableApps={availableApps}
            onOuterNavigate={onOuterNavigate}
            filesRenderer={filesRenderer}
            settingsRenderer={settingsRenderer}
          />
        );
      })}

      {/* Desktop Right-Click Context Menu */}
      {contextMenu && (
        <div
          className="kiyovn-os-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setSortAlphabetical((prev) => !prev);
              setContextMenu(null);
            }}
          >
            <span>{sortAlphabetical ? 'Sắp xếp biểu tượng mặc định' : 'Sắp xếp biểu tượng theo tên'}</span>
          </button>
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              const order = ['small', 'medium', 'large'] as const;
              const nextIdx = (order.indexOf(preferences.desktopIconSize) + 1) % order.length;
              updatePreferences({ desktopIconSize: order[nextIdx] });
              setContextMenu(null);
            }}
          >
            <span>Kích thước biểu tượng ({preferences.desktopIconSize === 'small' ? 'Nhỏ' : preferences.desktopIconSize === 'large' ? 'Lớn' : 'Vừa'})</span>
          </button>
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              updatePreferences({ showDesktopIcons: !preferences.showDesktopIcons });
              setContextMenu(null);
            }}
          >
            <span>{preferences.showDesktopIcons ? 'Ẩn biểu tượng Desktop' : 'Hiện biểu tượng Desktop'}</span>
          </button>
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setContextMenu(null);
              window.location.reload();
            }}
          >
            <span>Tải lại màn hình</span>
            <ReloadOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>
          <div style={{ height: 1, background: 'var(--os-glass-border)', margin: '3px 6px' }} />
          {settingsApp && (
            <button
              type="button"
              className="kiyovn-os-context-item"
              onClick={() => {
                setContextMenu(null);
                openApp(settingsApp, `${settingsApp.defaultPath}?section=personalization`);
              }}
            >
              <span>Cá nhân hóa và Đổi hình nền</span>
              <BgColorsOutlined style={{ fontSize: 12, opacity: 0.7 }} />
            </button>
          )}
          {settingsApp && (
            <button
              type="button"
              className="kiyovn-os-context-item"
              onClick={() => {
                setContextMenu(null);
                openApp(settingsApp);
              }}
            >
              <span>Cài đặt hệ thống</span>
              <SettingOutlined style={{ fontSize: 12, opacity: 0.7 }} />
            </button>
          )}
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setContextMenu(null);
              updatePreferences({ shellMode: 'classic' });
            }}
          >
            <span>Chuyển sang giao diện Web cổ điển</span>
            <LayoutOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>
        </div>
      )}

      {/* Start Menu */}
      <OsStartMenu
        apps={availableApps}
        isEmployeePortal={isEmployeePortal}
        delegatedPermissions={delegatedPermissions}
        userName={userName}
        userRoleLabel={userRoleLabel}
        onLogout={onLogout}
      />

      {/* Floating Acrylic Taskbar */}
      <OsTaskbar apps={availableApps} isEmployeePortal={isEmployeePortal} />
    </div>
  );
};
