import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftOutlined,
  BgColorsOutlined,
  CloseOutlined,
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
  type OsSnapZone,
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

function getSnapPreviewBox(snap: OsSnapZone): React.CSSProperties {
  const halfH = 'calc((100vh - 64px) / 2 - 4px)';
  const fullH = 'calc(100vh - 64px)';
  switch (snap) {
    case 'left':
      return { left: 8, top: 8, width: 'calc(50vw - 12px)', height: fullH };
    case 'right':
      return { left: 'calc(50vw + 4px)', top: 8, width: 'calc(50vw - 12px)', height: fullH };
    case 'left-wide':
      return { left: 8, top: 8, width: 'calc(66vw - 12px)', height: fullH };
    case 'right-narrow':
      return { left: 'calc(66vw + 4px)', top: 8, width: 'calc(34vw - 12px)', height: fullH };
    case 'top-left':
      return { left: 8, top: 8, width: 'calc(50vw - 12px)', height: halfH };
    case 'top-right':
      return { left: 'calc(50vw + 4px)', top: 8, width: 'calc(50vw - 12px)', height: halfH };
    case 'bottom-left':
      return { left: 8, top: 'calc((100vh - 64px) / 2 + 12px)', width: 'calc(50vw - 12px)', height: halfH };
    case 'bottom-right':
      return { left: 'calc(50vw + 4px)', top: 'calc((100vh - 64px) / 2 + 12px)', width: 'calc(50vw - 12px)', height: halfH };
    case 'full':
    default:
      return { left: 8, top: 8, width: 'calc(100vw - 16px)', height: fullH };
  }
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
  const taskViewOpen = useOsStore((s) => s.taskViewOpen);
  const preferences = useOsStore((s) => s.preferences);

  const openApp = useOsStore((s) => s.openApp);
  const focusWindow = useOsStore((s) => s.focusWindow);
  const requestCloseWindow = useOsStore((s) => s.requestCloseWindow);
  const closeAllFlyouts = useOsStore((s) => s.closeAllFlyouts);
  const toggleTaskView = useOsStore((s) => s.toggleTaskView);
  const setTaskViewOpen = useOsStore((s) => s.setTaskViewOpen);
  const setSelectedDesktopIconId = useOsStore((s) => s.setSelectedDesktopIconId);
  const updatePreferences = useOsStore((s) => s.updatePreferences);
  const syncPreferencesFromStorage = useOsStore((s) => s.syncPreferencesFromStorage);

  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT,
  );
  const [mobileOpenApp, setMobileOpenApp] = useState<{ app: OsAppDefinition; path: string } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [sortAlphabetical, setSortAlphabetical] = useState(false);
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [marqueeSelectedIds, setMarqueeSelectedIds] = useState<string[]>([]);
  const iconButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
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

  // Windows 11 Keyboard Shortcuts (Escape closes overlays, Alt+W toggles Task View)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAllFlyouts();
        setContextMenu(null);
      } else if (e.altKey && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        toggleTaskView();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeAllFlyouts, toggleTaskView]);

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

  // Windows 11 Desktop Rubber-Band Selection
  const handleDesktopPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('.kiyovn-os-desktop-icon') || target.closest('.kiyovn-os-window')) return;

    setSelectedDesktopIconId(null);
    setMarqueeSelectedIds([]);
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!active && Math.hypot(dx, dy) < 6) return;
      active = true;

      const left = Math.min(startX, ev.clientX);
      const top = Math.min(startY, ev.clientY);
      const width = Math.abs(dx);
      const height = Math.abs(dy);
      setMarquee({ left, top, width, height });

      const hitIds: string[] = [];
      for (const app of desktopApps) {
        const el = iconButtonRefs.current[app.id];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.right >= left && r.left <= left + width && r.bottom >= top && r.top <= top + height) {
          hitIds.push(app.id);
        }
      }
      setMarqueeSelectedIds(hitIds);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setMarquee(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (isMobile) {
    return (
      <div className="kiyovn-os-root">
        <div className="kiyovn-os-wallpaper" style={wallpaperStyle} />
        <div className="kiyovn-os-wallpaper-scrim" />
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
              <div
                className={mobileOpenApp.app.customChrome ? '' : 'kiyovn-main-content'}
                style={{ flex: 1, minHeight: 0, overflow: mobileOpenApp.app.customChrome ? 'hidden' : 'auto' }}
              >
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
                  <span style={{ fontSize: 15, color: '#FFFFFF', textShadow: '0 1px 2px rgba(0, 0, 0, 0.72)' }}>KIYOVN</span>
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
                    className="kiyovn-os-desktop-icon"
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

      {/* Pure Windows 11 Desktop Icon Grid + Rubber-Band Selection */}
      <main
        className="kiyovn-os-desktop"
        onPointerDown={handleDesktopPointerDown}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('.kiyovn-os-window')) return;
          e.preventDefault();
          closeAllFlyouts();
          const clampedX = Math.min(e.clientX, window.innerWidth - 250);
          const clampedY = Math.min(e.clientY, window.innerHeight - 300);
          setContextMenu({ x: clampedX, y: clampedY });
        }}
      >
        {preferences.showDesktopIcons && (
          <div className={`kiyovn-os-icon-grid is-${preferences.desktopIconSize}`}>
            {desktopApps.map((app) => {
              const isSelected = selectedDesktopIconId === app.id || marqueeSelectedIds.includes(app.id);
              return (
                <button
                  key={app.id}
                  ref={(el) => {
                    iconButtonRefs.current[app.id] = el;
                  }}
                  type="button"
                  className={`kiyovn-os-desktop-icon ${isSelected ? 'is-selected' : ''}`}
                  title={`${app.title} · Nhấp đúp để mở`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedDesktopIconId(app.id);
                    setMarqueeSelectedIds([]);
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

        {marquee && (
          <div
            className="kiyovn-os-marquee"
            style={{
              left: marquee.left,
              top: marquee.top,
              width: marquee.width,
              height: marquee.height,
            }}
          />
        )}
      </main>

      {/* Snap Preview Overlay (All 9 Windows 11 Zones) */}
      {snapPreview && (
        <div
          className="kiyovn-os-snap-preview"
          style={getSnapPreviewBox(snapPreview)}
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

      {/* Windows 11 Task View Overview Overlay (Alt + W or Taskbar Task View Button) */}
      {taskViewOpen && (
        <div
          className="kiyovn-os-taskview-backdrop"
          onPointerDown={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setTaskViewOpen(false);
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', maxWidth: 1200, width: '100%', margin: '0 auto' }}>
            <div>
              <div style={{ fontSize: 18, color: '#FFFFFF' }}>
                Cửa sổ đang mở ({windows.filter((w) => w.animPhase !== 'closing').length})
              </div>
              <div style={{ fontSize: 12.5, color: 'rgba(255, 255, 255, 0.78)', marginTop: 2 }}>
                Chọn cửa sổ để chuyển nhanh hoặc nhấn Esc để quay lại màn hình chính
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTaskViewOpen(false)}
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 6,
                border: '1px solid rgba(255, 255, 255, 0.25)',
                background: 'rgba(255, 255, 255, 0.14)',
                color: '#FFFFFF',
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              Đóng
            </button>
          </div>

          {windows.filter((w) => w.animPhase !== 'closing').length === 0 ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255, 255, 255, 0.85)', fontSize: 14 }}>
              Chưa có cửa sổ ứng dụng nào đang mở. Nhấp đúp biểu tượng trên màn hình để bắt đầu.
            </div>
          ) : (
            <div
              style={{
                maxWidth: 1200,
                width: '100%',
                margin: '0 auto',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: 18,
              }}
            >
              {windows
                .filter((w) => w.animPhase !== 'closing')
                .map((win) => (
                  <div
                    key={win.id}
                    className="kiyovn-os-taskview-card"
                    onClick={() => focusWindow(win.id)}
                  >
                    <div
                      style={{
                        height: 36,
                        padding: '0 10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        borderBottom: '1px solid var(--os-glass-border)',
                        background: 'var(--os-mica-sidebar)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <OsAppIcon iconId={win.iconId} size={18} />
                        <span style={{ fontSize: 12.5, color: 'var(--text-primary, #111827)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {win.title}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Đóng ${win.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          requestCloseWindow(win.id);
                        }}
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 4,
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--text-secondary, #475569)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <CloseOutlined style={{ fontSize: 11 }} />
                      </button>
                    </div>
                    <div
                      style={{
                        height: 142,
                        padding: 16,
                        background: 'var(--bg-surface, #FFFFFF)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 10,
                        textAlign: 'center',
                      }}
                    >
                      <OsAppIcon iconId={win.iconId} size={46} />
                      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {win.state === 'minimized' ? 'Đang thu nhỏ dưới thanh tác vụ' : win.currentPath}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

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

      {/* Exact Windows 11 48px Taskbar */}
      <OsTaskbar apps={availableApps} isEmployeePortal={isEmployeePortal} />
    </div>
  );
};
