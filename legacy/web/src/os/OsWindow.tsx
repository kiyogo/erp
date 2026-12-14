import React, { useMemo, useRef, useState } from 'react';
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
import { getAppSidebarMenuItems, type OsAppDefinition } from './osApps';
import { useOsStore, type OsWindowInstance } from './osStore';
import { WindowRouterHost } from './WindowRouterHost';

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

const TASKBAR_OFFSET = 54;

/** Crisp thin-stroke Fluent 2 caption SVGs */
const CaptionMinimizeIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <path d="M2 6H10" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
  </svg>
);

const CaptionMaximizeIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <rect x="2.25" y="2.25" width="7.5" height="7.5" rx="1.4" stroke="currentColor" strokeWidth="1.25" />
  </svg>
);

const CaptionRestoreIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <rect x="2" y="3.75" width="6.25" height="6.25" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
    <path d="M4.25 3.75V2.8C4.25 2.35 4.6 2 5.05 2H9.2C9.65 2 10 2.35 10 2.8V6.95C10 7.4 9.65 7.75 9.2 7.75H8.25" stroke="currentColor" strokeWidth="1.2" />
  </svg>
);

const CaptionCloseIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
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

export const OsWindow: React.FC<OsWindowProps> = ({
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
  const closeWindow = useOsStore((s) => s.closeWindow);
  const minimizeWindow = useOsStore((s) => s.minimizeWindow);
  const toggleMaximizeWindow = useOsStore((s) => s.toggleMaximizeWindow);
  const snapWindow = useOsStore((s) => s.snapWindow);
  const updateWindowRect = useOsStore((s) => s.updateWindowRect);
  const navigateWindow = useOsStore((s) => s.navigateWindow);
  const goBackWindow = useOsStore((s) => s.goBackWindow);
  const goForwardWindow = useOsStore((s) => s.goForwardWindow);
  const setSnapPreview = useOsStore((s) => s.setSnapPreview);
  const windowAnimation = useOsStore((s) => s.preferences.windowAnimation);

  const windowRef = useRef<HTMLDivElement>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [snapMenuOpen, setSnapMenuOpen] = useState(false);
  const snapHoverTimer = useRef<number | null>(null);

  const sidebarItems = useMemo(
    () => getAppSidebarMenuItems(app, isEmployeePortal, delegatedPermissions),
    [app, isEmployeePortal, delegatedPermissions],
  );
  const hasSidebar = sidebarItems.length > 0 && !app.customChrome;

  const activeSubTitle = useMemo(() => {
    if (!sidebarItems.length) return '';
    const cleanPath = win.currentPath.split('?')[0];
    const found = findItemByPath(sidebarItems, cleanPath);
    return found && found.title !== app.title ? found.title : '';
  }, [sidebarItems, win.currentPath, app.title]);

  const computedBoxStyle = useMemo((): React.CSSProperties => {
    if (win.state === 'maximized') {
      return {
        left: 0,
        top: 0,
        width: '100vw',
        height: `calc(100vh - ${TASKBAR_OFFSET}px)`,
        zIndex: win.zIndex,
      };
    }
    if (win.state === 'snapped-left') {
      return {
        left: 0,
        top: 0,
        width: '50vw',
        height: `calc(100vh - ${TASKBAR_OFFSET}px)`,
        zIndex: win.zIndex,
      };
    }
    if (win.state === 'snapped-right') {
      return {
        left: '50vw',
        top: 0,
        width: '50vw',
        height: `calc(100vh - ${TASKBAR_OFFSET}px)`,
        zIndex: win.zIndex,
      };
    }
    return {
      left: win.rect.x,
      top: win.rect.y,
      width: win.rect.width,
      height: win.rect.height,
      zIndex: win.zIndex,
    };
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
    const wasDocked = win.state !== 'normal';

    if (wasDocked) {
      const restored = win.prevRect || win.rect;
      currentWidth = restored.width;
      currentHeight = restored.height;
      originX = Math.max(0, Math.min(vw - currentWidth, startClientX - Math.round(currentWidth / 2)));
      originY = Math.max(0, startClientY - 20);
    }

    let moved = false;
    let lastDx = 0;
    let lastDy = 0;
    let pendingSnap: 'left' | 'right' | 'full' | null = null;

    e.currentTarget.setPointerCapture(e.pointerId);

    const onPointerMove = (moveEvt: PointerEvent) => {
      const dx = moveEvt.clientX - startClientX;
      const dy = moveEvt.clientY - startClientY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;

      if (wasDocked) {
        el.style.left = `${originX}px`;
        el.style.top = `${originY}px`;
        el.style.width = `${currentWidth}px`;
        el.style.height = `${currentHeight}px`;
        el.style.borderRadius = '12px';
      }

      lastDx = dx;
      lastDy = Math.max(-originY, Math.min(vh - 46 - originY, dy));
      el.style.transform = `translate3d(${lastDx}px, ${lastDy}px, 0)`;

      let nextSnap: 'left' | 'right' | 'full' | null = null;
      if (moveEvt.clientY <= 10) nextSnap = 'full';
      else if (moveEvt.clientX <= 14) nextSnap = 'left';
      else if (moveEvt.clientX >= vw - 14) nextSnap = 'right';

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
      el.style.transform = '';
      setSnapPreview(null);
      if (!moved) return;

      if (pendingSnap) {
        snapWindow(win.id, pendingSnap);
        return;
      }

      const finalX = Math.max(-currentWidth + 140, Math.min(vw - 140, Math.round(originX + lastDx)));
      const finalY = Math.max(0, Math.min(vh - 46, Math.round(originY + lastDy)));
      updateWindowRect(win.id, {
        x: finalX,
        y: finalY,
        width: currentWidth,
        height: currentHeight,
      });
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
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const isDocked = win.state === 'maximized' || win.state === 'snapped-left' || win.state === 'snapped-right';

  return (
    <div
      ref={windowRef}
      role="dialog"
      aria-label={win.title}
      className={[
        'kiyovn-os-window',
        isFocused ? 'is-focused' : '',
        isDocked ? 'is-maximized' : '',
        win.state === 'minimized' ? 'is-minimized' : '',
        windowAnimation ? 'is-animated' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={computedBoxStyle}
      onPointerDownCapture={() => {
        if (!isFocused) focusWindow(win.id);
      }}
    >
      {/* Fluent 2 Title Bar */}
      <div
        className="kiyovn-os-titlebar"
        onPointerDown={handleTitlebarPointerDown}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          toggleMaximizeWindow(win.id);
        }}
      >
        <div className="kiyovn-os-titlebar-left">
          <OsAppIcon iconId={win.iconId} size={22} />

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
          {activeSubTitle && <span className="kiyovn-os-window-subpath">{activeSubTitle}</span>}
        </div>

        {/* Crisp Fluent Caption Controls */}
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
            onClick={() => minimizeWindow(win.id)}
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
            <div
              style={{
                position: 'absolute',
                top: 36,
                right: 36,
                zIndex: 50,
                background: 'var(--os-acrylic-strong)',
                backdropFilter: 'blur(24px)',
                border: '1px solid var(--os-glass-border)',
                borderRadius: 10,
                padding: 8,
                boxShadow: 'var(--os-window-shadow)',
                display: 'flex',
                gap: 6,
              }}
            >
              <button
                type="button"
                title="Neo nửa trái màn hình"
                onClick={() => {
                  snapWindow(win.id, 'left');
                  setSnapMenuOpen(false);
                }}
                style={{
                  width: 48,
                  height: 32,
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #CBD5E1)',
                  background: 'var(--bg-subtle, #F8FAFC)',
                  padding: 3,
                  display: 'flex',
                  gap: 3,
                  cursor: 'pointer',
                }}
              >
                <span style={{ flex: 1, background: 'var(--os-accent, #009688)', borderRadius: 3 }} />
                <span style={{ flex: 1, background: 'var(--border-color, #CBD5E1)', borderRadius: 3 }} />
              </button>
              <button
                type="button"
                title="Neo nửa phải màn hình"
                onClick={() => {
                  snapWindow(win.id, 'right');
                  setSnapMenuOpen(false);
                }}
                style={{
                  width: 48,
                  height: 32,
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #CBD5E1)',
                  background: 'var(--bg-subtle, #F8FAFC)',
                  padding: 3,
                  display: 'flex',
                  gap: 3,
                  cursor: 'pointer',
                }}
              >
                <span style={{ flex: 1, background: 'var(--border-color, #CBD5E1)', borderRadius: 3 }} />
                <span style={{ flex: 1, background: 'var(--os-accent, #009688)', borderRadius: 3 }} />
              </button>
              <button
                type="button"
                title="Phóng to toàn màn hình"
                onClick={() => {
                  snapWindow(win.id, 'full');
                  setSnapMenuOpen(false);
                }}
                style={{
                  width: 48,
                  height: 32,
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #CBD5E1)',
                  background: 'var(--bg-subtle, #F8FAFC)',
                  padding: 3,
                  display: 'flex',
                  cursor: 'pointer',
                }}
              >
                <span style={{ flex: 1, background: 'var(--os-accent, #009688)', borderRadius: 3 }} />
              </button>
            </div>
          )}

          <button
            type="button"
            className="kiyovn-os-caption-btn is-close"
            title="Đóng"
            aria-label="Đóng"
            onClick={() => closeWindow(win.id)}
          >
            <CaptionCloseIcon />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="kiyovn-os-window-body">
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

        <div className={`kiyovn-os-app-content ${app.customChrome ? 'is-fullbleed' : ''}`}>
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
      </div>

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
