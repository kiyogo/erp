import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftOutlined,
  BgColorsOutlined,
  LayoutOutlined,
  LogoutOutlined,
  ReloadOutlined,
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
  const initializedRef = useRef(false);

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
        backgroundColor: isSystemDark ? '#0D1117' : '#DCE8F5',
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
    preferences.desktopIconSize === 'small' ? 32 : preferences.desktopIconSize === 'large' ? 48 : 40;

  const settingsApp = availableApps.find((a) => a.customChrome === 'settings');
  const userName = user?.name || user?.email || (isAdmin ? 'Quản trị viên' : 'Nhân viên');
  const userRoleLabel = isAdmin ? 'Quản trị hệ thống' : 'Cổng nhân viên';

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
                    borderRadius: 6,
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
                  padding: '14px 16px 8px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <OsAppIcon iconId="kiyovn" size={24} />
                  <span style={{ fontSize: 15, color: isDarkWallpaper ? '#FFFFFF' : '#111827' }}>KIYOVN</span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => updatePreferences({ shellMode: 'classic' })}
                    style={{
                      height: 32,
                      padding: '0 10px',
                      borderRadius: 6,
                      border: '1px solid var(--os-glass-border)',
                      background: 'var(--os-acrylic-bg)',
                      backdropFilter: 'blur(16px)',
                      color: 'var(--text-primary, #111827)',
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
                      borderRadius: 6,
                      border: '1px solid var(--os-glass-border)',
                      background: 'var(--os-acrylic-bg)',
                      backdropFilter: 'blur(16px)',
                      color: '#C42B1C',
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
                    <OsAppIcon iconId={app.iconId} size={42} />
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
      {/* Authentic Windows 11 Full-Bleed Wallpaper */}
      <div className="kiyovn-os-wallpaper" style={wallpaperStyle} />
      <div className="kiyovn-os-wallpaper-scrim" />

      {/* Pure Windows 11 Desktop Icon Grid */}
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
          const clampedX = Math.min(e.clientX, window.innerWidth - 245);
          const clampedY = Math.min(e.clientY, window.innerHeight - 290);
          setContextMenu({ x: clampedX, y: clampedY });
        }}
      >
        {preferences.showDesktopIcons && (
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
                  title={`${app.title} · Nhấp đúp để mở`}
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
        )}
      </main>

      {/* Snap Preview Overlay */}
      {snapPreview && (
        <div
          className="kiyovn-os-snap-preview"
          style={
            snapPreview === 'left'
              ? { left: 8, top: 8, width: 'calc(50vw - 12px)', height: 'calc(100vh - 64px)' }
              : snapPreview === 'right'
                ? { left: 'calc(50vw + 4px)', top: 8, width: 'calc(50vw - 12px)', height: 'calc(100vh - 64px)' }
                : { left: 8, top: 8, width: 'calc(100vw - 16px)', height: 'calc(100vh - 64px)' }
          }
        />
      )}

      {/* Open Windows 11 Application Windows */}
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

      {/* Windows 11 Right-Click Context Menu */}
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
              const order = ['small', 'medium', 'large'] as const;
              const nextIdx = (order.indexOf(preferences.desktopIconSize) + 1) % order.length;
              updatePreferences({ desktopIconSize: order[nextIdx] });
              setContextMenu(null);
            }}
          >
            <span>Chế độ xem ({preferences.desktopIconSize === 'small' ? 'Biểu tượng nhỏ' : preferences.desktopIconSize === 'large' ? 'Biểu tượng lớn' : 'Biểu tượng vừa'})</span>
          </button>
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setSortAlphabetical((prev) => !prev);
              setContextMenu(null);
            }}
          >
            <span>{sortAlphabetical ? 'Sắp xếp mặc định' : 'Sắp xếp theo tên'}</span>
          </button>
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setContextMenu(null);
              window.location.reload();
            }}
          >
            <span>Làm mới</span>
            <ReloadOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              updatePreferences({ showDesktopIcons: !preferences.showDesktopIcons });
              setContextMenu(null);
            }}
          >
            <span>{preferences.showDesktopIcons ? 'Ẩn biểu tượng màn hình' : 'Hiện biểu tượng màn hình'}</span>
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
              <span>Cá nhân hóa (Đổi hình nền)</span>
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
              <span>Cài đặt hiển thị</span>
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

      {/* Windows 11 Start Menu */}
      <OsStartMenu
        apps={availableApps}
        isEmployeePortal={isEmployeePortal}
        delegatedPermissions={delegatedPermissions}
        userName={userName}
        userRoleLabel={userRoleLabel}
        onLogout={onLogout}
      />

      {/* Exact Windows 11 48px Edge-to-Edge Taskbar */}
      <OsTaskbar apps={availableApps} isEmployeePortal={isEmployeePortal} />
    </div>
  );
};
