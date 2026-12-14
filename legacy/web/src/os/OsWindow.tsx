import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  DownOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  RightOutlined,
} from '@ant-design/icons';
import type { MenuItem } from '../types/menu';
import { findItemByPath } from '../utils/routeHelper';
import { OsAppIcon } from './osIcons';
import { OsSidebarSvgIcon } from './osSidebarIcons';
import { getAppSidebarMenuItems, type OsAppDefinition } from './osApps';
import {
  isDockedWindowState,
  useOsStore,
  type OsSnapZone,
  type OsWindowInstance,
} from './osStore';
import { WindowRouterHost } from './WindowRouterHost';
import {
  PortalContainerContext,
  setActiveOsWindowPortalTarget,
  clearActiveOsWindowPortalTarget,
} from '../custom-ui/portalContext';

interface OsWindowProps {
  win: OsWindowInstance;
  app: OsAppDefinition;
  isFocused: boolean;
  isEmployeePortal: boolean;
  delegatedPermissions?: Record<string, any> | null;
  availableApps: OsAppDefinition[];
  onOuterNavigate: (path: string) => void;
  filesRenderer?: React.ReactNode;
  settingsRenderer?: React.ReactNode;
}

const TASKBAR_OFFSET = 48;

/** Razor-sharp 10x10 1px Fluent 2 caption glyphs aligned on exact half-pixel grid */
const CaptionMinimizeIcon = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <line x1="0" y1="5.5" x2="10" y2="5.5" stroke="currentColor" strokeWidth="1" shapeRendering="crispEdges" />
  </svg>
);

const CaptionMaximizeIcon = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <rect x="0.5" y="0.5" width="9" height="9" rx="1" stroke="currentColor" strokeWidth="1" />
  </svg>
);

const CaptionRestoreIcon = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <rect x="0.5" y="2.5" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1" />
    <path d="M2.5 2.5V1.5C2.5 0.95 2.95 0.5 3.5 0.5H8.5C9.05 0.5 9.5 0.95 9.5 1.5V6.5C9.5 7.05 9.05 7.5 8.5 7.5H7.5" stroke="currentColor" strokeWidth="1" />
  </svg>
);

const CaptionCloseIcon = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <path d="M0.8 0.8L9.2 9.2M9.2 0.8L0.8 9.2" stroke="currentColor" strokeWidth="1.05" strokeLinecap="butt" />
  </svg>
);

interface SidebarNavTreeProps {
  items: MenuItem[];
  currentPath: string;
  onSelect: (path: string) => void;
  depth?: number;
}

const SidebarNavTree: React.FC<SidebarNavTreeProps> = ({
  items,
  currentPath,
  onSelect,
  depth = 0,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    const markParents = (list: MenuItem[]): boolean => {
      let matchedAny = false;
      for (const item of list) {
        const directMatch = Boolean(item.path && (currentPath === item.path || currentPath.startsWith(`${item.path}/`)));
        const childMatch = item.children?.length ? markParents(item.children) : false;
        if (directMatch || childMatch) {
          init[item.id] = true;
          matchedAny = true;
        }
      }
      return matchedAny;
    };
    markParents(items);
    if (items.length <= 4) {
      items.forEach((it) => {
        if (it.children?.length) init[it.id] = true;
      });
    }
    return init;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {items.map((item) => {
        const hasChildren = Boolean(item.children && item.children.length > 0);
        const isOpen = Boolean(expanded[item.id]);
        const isActive = Boolean(item.path && (currentPath === item.path || currentPath.startsWith(`${item.path}?`)));

        return (
          <div key={item.id}>
            <button
              type="button"
              className={`kiyovn-os-app-sidebar-item ${isActive ? 'is-active' : ''}`}
              style={{ paddingLeft: 12 + depth * 14 }}
              onClick={() => {
                if (hasChildren) {
                  setExpanded((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                  if (item.path && !isOpen) {
                    onSelect(item.path);
                  }
                } else if (item.path) {
                  onSelect(item.path);
                }
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <OsSidebarSvgIcon id={item.id} path={item.path} title={item.title} size={depth === 0 ? 16 : 15} />
              </span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                {item.title}
              </span>
              {hasChildren && (
                <span style={{ fontSize: 10, opacity: 0.65, flexShrink: 0 }}>
                  {isOpen ? <DownOutlined /> : <RightOutlined />}
                </span>
              )}
            </button>
            {hasChildren && isOpen && (
              <SidebarNavTree
                items={item.children!}
                currentPath={currentPath}
                onSelect={onSelect}
                depth={depth + 1}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};

const OsWindowInner: React.FC<OsWindowProps> = ({
  win,
  app,
  isFocused,
  isEmployeePortal,
  delegatedPermissions,
  availableApps,
  onOuterNavigate,
  filesRenderer,
  settingsRenderer,
}) => {
  const focusWindow = useOsStore((s) => s.focusWindow);
  const requestCloseWindow = useOsStore((s) => s.requestCloseWindow);
  const requestMinimizeWindow = useOsStore((s) => s.requestMinimizeWindow);
  const clearWindowAnim = useOsStore((s) => s.clearWindowAnim);
  const toggleMaximizeWindow = useOsStore((s) => s.toggleMaximizeWindow);
  const snapWindow = useOsStore((s) => s.snapWindow);
  const updateWindowRect = useOsStore((s) => s.updateWindowRect);
  const navigateWindow = useOsStore((s) => s.navigateWindow);
  const goBackWindow = useOsStore((s) => s.goBackWindow);
  const goForwardWindow = useOsStore((s) => s.goForwardWindow);
  const setSnapPreview = useOsStore((s) => s.setSnapPreview);
  const windowAnimation = useOsStore((s) => s.preferences.windowAnimation);

  const windowRef = useRef<HTMLDivElement>(null);
  const [portalEl, setPortalEl] = useState<HTMLDivElement | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (isFocused && portalEl) {
      setActiveOsWindowPortalTarget(portalEl);
    }
    return () => {
      if (portalEl) clearActiveOsWindowPortalTarget(portalEl);
    };
  }, [isFocused, portalEl]);
  const [snapMenuOpen, setSnapMenuOpen] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const snapHoverTimer = useRef<number | null>(null);

  const sidebarItems = useMemo(
    () => getAppSidebarMenuItems(app, isEmployeePortal, delegatedPermissions),
    [app, isEmployeePortal, delegatedPermissions],
  );
  const hasSidebar = sidebarItems.length > 0 && !app.customChrome;
  const isFullbleedChrome = Boolean(app.customChrome);

  const activeSubTitle = useMemo(() => {
    if (!sidebarItems.length) return '';
    const cleanPath = win.currentPath.split('?')[0];
    const found = findItemByPath(sidebarItems, cleanPath);
    return found && found.title !== app.title ? found.title : '';
  }, [sidebarItems, win.currentPath, app.title]);

  const computedBoxStyle = useMemo((): React.CSSProperties => {
    const halfH = `calc((100% - ${TASKBAR_OFFSET}px) / 2)`;
    const fullH = `calc(100% - ${TASKBAR_OFFSET}px)`;

    switch (win.state) {
      case 'maximized':
        return { left: 0, top: 0, right: 0, width: '100%', maxWidth: '100%', height: fullH, zIndex: win.zIndex };
      case 'snapped-left':
        return { left: 0, top: 0, width: '50%', height: fullH, zIndex: win.zIndex };
      case 'snapped-right':
        return { left: '50%', top: 0, width: '50%', height: fullH, zIndex: win.zIndex };
      case 'snapped-left-wide':
        return { left: 0, top: 0, width: '66%', height: fullH, zIndex: win.zIndex };
      case 'snapped-right-narrow':
        return { left: '66%', top: 0, width: '34%', height: fullH, zIndex: win.zIndex };
      case 'snapped-tl':
        return { left: 0, top: 0, width: '50%', height: halfH, zIndex: win.zIndex };
      case 'snapped-tr':
        return { left: '50%', top: 0, width: '50%', height: halfH, zIndex: win.zIndex };
      case 'snapped-bl':
        return { left: 0, top: halfH, width: '50%', height: halfH, zIndex: win.zIndex };
      case 'snapped-br':
        return { left: '50%', top: halfH, width: '50%', height: halfH, zIndex: win.zIndex };
      default:
        return {
          left: win.rect.x,
          top: win.rect.y,
          width: win.rect.width,
          height: win.rect.height,
          zIndex: win.zIndex,
        };
    }
  }, [win.state, win.rect, win.zIndex]);

  const handleTitlebarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input')) return;

    focusWindow(win.id);
    const el = windowRef.current;
    if (!el) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const vw = window.innerWidth;
    const vh = window.innerHeight - TASKBAR_OFFSET;

    let originX = win.rect.x;
    let originY = win.rect.y;
    let currentWidth = win.rect.width;
    let currentHeight = win.rect.height;
    const wasDocked = isDockedWindowState(win.state);

    if (wasDocked) {
      const restored = win.prevRect || win.rect;
      currentWidth = restored.width;
      currentHeight = restored.height;
      originX = Math.max(0, Math.min(vw - currentWidth, startClientX - Math.round(currentWidth / 2)));
      originY = Math.max(0, startClientY - 18);
    }

    let moved = false;
    let lastDx = 0;
    let lastDy = 0;
    let pendingSnap: OsSnapZone | null = null;

    e.currentTarget.setPointerCapture(e.pointerId);

    const onPointerMove = (moveEvt: PointerEvent) => {
      const dx = moveEvt.clientX - startClientX;
      const dy = moveEvt.clientY - startClientY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) {
        moved = true;
        setIsInteracting(true);
        setSnapMenuOpen(false);
      }

      if (wasDocked) {
        el.style.left = `${originX}px`;
        el.style.top = `${originY}px`;
        el.style.width = `${currentWidth}px`;
        el.style.height = `${currentHeight}px`;
        el.style.borderRadius = '8px';
      }

      lastDx = dx;
      lastDy = Math.max(-originY, Math.min(vh - 46 - originY, dy));
      el.style.transform = `translate3d(${lastDx}px, ${lastDy}px, 0)`;

      let nextSnap: OsSnapZone | null = null;
      const nearTop = moveEvt.clientY <= 12;
      const nearBottom = moveEvt.clientY >= vh - 36;
      const nearLeft = moveEvt.clientX <= 16;
      const nearRight = moveEvt.clientX >= vw - 16;

      if (nearLeft && nearTop) nextSnap = 'top-left';
      else if (nearRight && nearTop) nextSnap = 'top-right';
      else if (nearLeft && nearBottom) nextSnap = 'bottom-left';
      else if (nearRight && nearBottom) nextSnap = 'bottom-right';
      else if (nearTop) nextSnap = 'full';
      else if (nearLeft) nextSnap = 'left';
      else if (nearRight) nextSnap = 'right';

      if (nextSnap !== pendingSnap) {
        pendingSnap = nextSnap;
        setSnapPreview(nextSnap);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };

    const onPointerUp = () => {
      cleanup();
      setSnapPreview(null);
      if (!moved) {
        el.style.transform = '';
        el.style.borderRadius = '';
        setIsInteracting(false);
        return;
      }

      if (pendingSnap) {
        el.style.transform = '';
        el.style.borderRadius = '';
        setIsInteracting(false);
        snapWindow(win.id, pendingSnap);
        return;
      }

      const finalX = Math.max(-currentWidth + 140, Math.min(vw - 140, Math.round(originX + lastDx)));
      const finalY = Math.max(0, Math.min(vh - 46, Math.round(originY + lastDy)));
      // Commit final coordinates directly to DOM before clearing transform so zero jump/slide-back occurs
      el.style.left = `${finalX}px`;
      el.style.top = `${finalY}px`;
      el.style.width = `${currentWidth}px`;
      el.style.height = `${currentHeight}px`;
      el.style.transform = '';
      el.style.borderRadius = '';
      updateWindowRect(win.id, {
        x: finalX,
        y: finalY,
        width: currentWidth,
        height: currentHeight,
      });
      requestAnimationFrame(() => setIsInteracting(false));
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  const startResize = (dir: string) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || win.state !== 'normal') return;
    e.stopPropagation();
    e.preventDefault();
    focusWindow(win.id);

    const el = windowRef.current;
    if (!el) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = { ...win.rect };
    const maxH = window.innerHeight - TASKBAR_OFFSET;
    let liveRect = { ...startRect };

    setIsInteracting(true);
    e.currentTarget.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      let { x, y, width, height } = startRect;

      if (dir.includes('e')) {
        width = Math.max(win.minWidth, startRect.width + dx);
      }
      if (dir.includes('s')) {
        height = Math.max(win.minHeight, Math.min(maxH - startRect.y, startRect.height + dy));
      }
      if (dir.includes('w')) {
        const nextW = Math.max(win.minWidth, startRect.width - dx);
        x = startRect.x + (startRect.width - nextW);
        width = nextW;
      }
      if (dir.includes('n')) {
        const clampedTop = Math.max(0, startRect.y + dy);
        const nextH = Math.max(win.minHeight, startRect.y + startRect.height - clampedTop);
        y = startRect.y + startRect.height - nextH;
        height = nextH;
      }

      liveRect = { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
      el.style.left = `${liveRect.x}px`;
      el.style.top = `${liveRect.y}px`;
      el.style.width = `${liveRect.width}px`;
      el.style.height = `${liveRect.height}px`;
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      updateWindowRect(win.id, liveRect);
      requestAnimationFrame(() => setIsInteracting(false));
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const isDocked = isDockedWindowState(win.state);
  const animClass =
    win.animPhase === 'opening'
      ? 'is-opening'
      : win.animPhase === 'restoring'
        ? 'is-restoring'
        : win.animPhase === 'minimizing'
          ? 'is-minimizing'
          : win.animPhase === 'closing'
            ? 'is-closing'
            : '';

  const applySnap = (zone: OsSnapZone) => {
    snapWindow(win.id, zone);
    setSnapMenuOpen(false);
  };

  return (
    <div
      ref={windowRef}
      role="dialog"
      aria-label={win.title}
      className={[
        'kiyovn-os-window',
        isFocused ? 'is-focused' : '',
        win.state === 'maximized' ? 'is-maximized' : '',
        isDocked && win.state !== 'maximized' ? 'is-snapped' : '',
        win.state === 'minimized' ? 'is-minimized' : '',
        windowAnimation ? 'is-animated' : '',
        isInteracting ? 'is-interacting' : '',
        animClass,
      ]
        .filter(Boolean)
        .join(' ')}
      style={computedBoxStyle}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && (win.animPhase === 'opening' || win.animPhase === 'restoring')) {
          clearWindowAnim(win.id);
        }
      }}
      onPointerDownCapture={() => {
        if (!isFocused && win.animPhase !== 'closing') focusWindow(win.id);
      }}
    >
      {/* Windows 11 Mica Title Bar */}
      <div
        className="kiyovn-os-titlebar"
        onPointerDown={handleTitlebarPointerDown}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          toggleMaximizeWindow(win.id);
        }}
      >
        <div className="kiyovn-os-titlebar-left">
          <OsAppIcon iconId={win.iconId} size={20} />

          <div className="kiyovn-os-titlebar-nav">
            <button
              type="button"
              className="kiyovn-os-titlebar-nav-btn"
              title="Quay lại"
              disabled={win.historyIndex <= 0}
              onClick={() => goBackWindow(win.id)}
            >
              <ArrowLeftOutlined style={{ fontSize: 11 }} />
            </button>
            <button
              type="button"
              className="kiyovn-os-titlebar-nav-btn"
              title="Tiến tới"
              disabled={win.historyIndex >= win.history.length - 1}
              onClick={() => goForwardWindow(win.id)}
            >
              <ArrowRightOutlined style={{ fontSize: 11 }} />
            </button>
            {hasSidebar && (
              <button
                type="button"
                className="kiyovn-os-titlebar-nav-btn"
                title={sidebarCollapsed ? 'Hiện danh mục ứng dụng' : 'Thu gọn danh mục ứng dụng'}
                onClick={() => setSidebarCollapsed((c) => !c)}
              >
                {sidebarCollapsed ? <MenuUnfoldOutlined style={{ fontSize: 11 }} /> : <MenuFoldOutlined style={{ fontSize: 11 }} />}
              </button>
            )}
          </div>

          <span className="kiyovn-os-window-title">{win.title}</span>
          {activeSubTitle && (
            <span className="kiyovn-os-window-subpath">· {activeSubTitle}</span>
          )}
        </div>

        {/* Flush 46x36 Windows 11 Caption Controls + Snap Layouts */}
        <div
          className="kiyovn-os-caption-controls"
          onMouseLeave={() => {
            if (snapHoverTimer.current) window.clearTimeout(snapHoverTimer.current);
            setSnapMenuOpen(false);
          }}
        >
          <button
            type="button"
            className="kiyovn-os-caption-btn"
            title="Thu nhỏ"
            aria-label="Thu nhỏ"
            onClick={() => requestMinimizeWindow(win.id)}
          >
            <CaptionMinimizeIcon />
          </button>

          <button
            type="button"
            className="kiyovn-os-caption-btn"
            title={isDocked ? 'Khôi phục' : 'Phóng to'}
            aria-label={isDocked ? 'Khôi phục' : 'Phóng to'}
            onClick={() => toggleMaximizeWindow(win.id)}
            onMouseEnter={() => {
              if (snapHoverTimer.current) window.clearTimeout(snapHoverTimer.current);
              snapHoverTimer.current = window.setTimeout(() => setSnapMenuOpen(true), 240);
            }}
          >
            {isDocked ? <CaptionRestoreIcon /> : <CaptionMaximizeIcon />}
          </button>

          {snapMenuOpen && (
            <div className="kiyovn-os-snap-flyout" onPointerDown={(e) => e.stopPropagation()}>
              {/* Preset 1: 50 / 50 */}
              <div className="kiyovn-os-snap-preset" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <button type="button" className="kiyovn-os-snap-zone" title="Chia đôi trái (50%)" onClick={() => applySnap('left')} />
                <button type="button" className="kiyovn-os-snap-zone" title="Chia đôi phải (50%)" onClick={() => applySnap('right')} />
              </div>

              {/* Preset 2: 66 / 34 */}
              <div className="kiyovn-os-snap-preset" style={{ gridTemplateColumns: '2fr 1fr' }}>
                <button type="button" className="kiyovn-os-snap-zone" title="Cột lớn bên trái (66%)" onClick={() => applySnap('left-wide')} />
                <button type="button" className="kiyovn-os-snap-zone" title="Cột nhỏ bên phải (34%)" onClick={() => applySnap('right-narrow')} />
              </div>

              {/* Preset 3: 4 Quadrants */}
              <div className="kiyovn-os-snap-preset" style={{ gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' }}>
                <button type="button" className="kiyovn-os-snap-zone" title="Góc trên trái" onClick={() => applySnap('top-left')} />
                <button type="button" className="kiyovn-os-snap-zone" title="Góc trên phải" onClick={() => applySnap('top-right')} />
                <button type="button" className="kiyovn-os-snap-zone" title="Góc dưới trái" onClick={() => applySnap('bottom-left')} />
                <button type="button" className="kiyovn-os-snap-zone" title="Góc dưới phải" onClick={() => applySnap('bottom-right')} />
              </div>

              {/* Preset 4: Fullscreen */}
              <div className="kiyovn-os-snap-preset" style={{ gridTemplateColumns: '1fr' }}>
                <button type="button" className="kiyovn-os-snap-zone" title="Phóng to toàn màn hình" onClick={() => applySnap('full')} />
              </div>
            </div>
          )}

          <button
            type="button"
            className="kiyovn-os-caption-btn is-close"
            title="Đóng"
            aria-label="Đóng"
            onClick={() => requestCloseWindow(win.id)}
          >
            <CaptionCloseIcon />
          </button>
        </div>
      </div>

      {/* Window Body */}
      <div
        className="kiyovn-os-window-body"
        onPointerDownCapture={() => {
          if (portalEl) setActiveOsWindowPortalTarget(portalEl);
        }}
      >
        <PortalContainerContext.Provider value={portalEl}>
          {hasSidebar && !sidebarCollapsed && (
            <aside className="kiyovn-os-app-sidebar">
              <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', padding: '2px 12px 6px 12px' }}>
                {app.title}
              </div>
              <SidebarNavTree
                items={sidebarItems}
                currentPath={win.currentPath.split('?')[0]}
                onSelect={(nextPath) => navigateWindow(win.id, nextPath)}
              />
            </aside>
          )}

          <div
            className={[
              'kiyovn-os-app-content',
              isFullbleedChrome ? 'is-fullbleed' : 'kiyovn-main-content',
            ].join(' ')}
          >
          <WindowRouterHost
            windowId={win.id}
            app={app}
            currentPath={win.currentPath}
            availableApps={availableApps}
            onOuterNavigate={onOuterNavigate}
            filesRenderer={filesRenderer}
            settingsRenderer={settingsRenderer}
          />
        </div>
        </PortalContainerContext.Provider>
      </div>

      {/* Full-window overlay portal layer (covers titlebar + body seamlessly inside this app window) */}
      <div ref={setPortalEl} className="kiyovn-os-window-portal-layer" />

      {/* 8-direction resize handles */}
      {win.state === 'normal' && (
        <>
          <div className="kiyovn-os-resize-handle kiyovn-os-resize-n" onPointerDown={startResize('n')} />
          <div className="kiyovn-os-resize-handle kiyovn-os-resize-s" onPointerDown={startResize('s')} />
          <div className="kiyovn-os-resize-handle kiyovn-os-resize-e" onPointerDown={startResize('e')} />
          <div className="kiyovn-os-resize-handle kiyovn-os-resize-w" onPointerDown={startResize('w')} />
          <div className="kiyovn-os-resize-handle kiyovn-os-resize-ne" onPointerDown={startResize('ne')} />
          <div className="kiyovn-os-resize-handle kiyovn-os-resize-nw" onPointerDown={startResize('nw')} />
          <div className="kiyovn-os-resize-handle kiyovn-os-resize-se" onPointerDown={startResize('se')} />
          <div className="kiyovn-os-resize-handle kiyovn-os-resize-sw" onPointerDown={startResize('sw')} />
        </>
      )}
    </div>
  );
};

export const OsWindow = React.memo(OsWindowInner);
