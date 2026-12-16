import React, { useLayoutEffect, useMemo, useRef } from 'react';
import {
  Router,
  NavigationType,
  useLocation,
  parsePath,
  createPath,
  UNSAFE_LocationContext,
  UNSAFE_NavigationContext,
  UNSAFE_RouteContext,
  type Navigator,
  type To,
} from 'react-router-dom';
import { GenericModulePage } from '../components/generic/GenericModulePage';
import { ElevatedAuthScope, useAuth } from '../context/AuthContext';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { OsBrowserApp } from './apps/OsBrowserApp';
import { OsChatApp } from './apps/OsChatApp';
import { OsFilesApp } from './apps/OsFilesApp';
import { OsSettingsApp } from './apps/OsSettingsApp';
import { OsOfficeApp } from './office/OsOfficeApp';
import type { OsAppDefinition } from './osApps';
import { findOsAppForPath } from './osApps';
import { useOsStore } from './osStore';

class WindowErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset?: () => void },
  { hasError: boolean; errorText: string }
> {
  constructor(props: { children: React.ReactNode; onReset?: () => void }) {
    super(props);
    this.state = { hasError: false, errorText: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorText: error?.message || String(error) };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 20 }}>
          <div
            style={{
              padding: 16,
              borderRadius: 8,
              border: '1px solid var(--border-color, #E2E8F0)',
              background: 'var(--bg-surface, #FFFFFF)',
              color: '#DC2626',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 15 }}>Ứng dụng gặp sự cố hiển thị</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', fontFamily: 'monospace' }}>
              {this.state.errorText}
            </div>
            <div>
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, errorText: '' });
                  this.props.onReset?.();
                }}
                style={{
                  height: 32,
                  padding: '4px 14px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #CBD5E1)',
                  background: 'var(--bg-surface, #FFFFFF)',
                  color: 'var(--text-primary, #0F172A)',
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                Tải lại cửa sổ
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface BridgeProps {
  windowId: string;
  app: OsAppDefinition;
  currentPath: string;
  availableApps: OsAppDefinition[];
  onOuterNavigate: (path: string) => void;
  filesRenderer?: React.ReactNode;
  settingsRenderer?: React.ReactNode;
}

const normalizeTo = (to: To, basePathname: string): { pathname: string; search: string; hash: string; full: string } => {
  if (typeof to === 'string') {
    const parsed = parsePath(to);
    const pathname = parsed.pathname || basePathname || '/';
    const search = parsed.search || '';
    const hash = parsed.hash || '';
    return { pathname, search, hash, full: createPath({ pathname, search, hash }) };
  }
  const pathname = to.pathname || basePathname || '/';
  const search = to.search || '';
  const hash = to.hash || '';
  return { pathname, search, hash, full: createPath({ pathname, search, hash }) };
};

const isOuterFullscreenPath = (pathname: string): boolean => (
  pathname === '/login' ||
  pathname.startsWith('/files/document') ||
  pathname.startsWith('/document/') ||
  pathname.startsWith('/share/')
);

const WindowLocationContent: React.FC<BridgeProps> = ({
  windowId,
  app,
  currentPath,
  availableApps,
  filesRenderer,
  settingsRenderer,
}) => {
  const location = useLocation();
  const { user } = useAuth();
  const isAdmin = String(user?.role || '').trim().toUpperCase() === 'ADMIN';
  const navigateWindow = useOsStore((s) => s.navigateWindow);
  const openApp = useOsStore((s) => s.openApp);

  const foreignOwner = findOsAppForPath(location.pathname, availableApps);
  const isForeignRoute = Boolean(foreignOwner && foreignOwner.id !== app.id);

  // Guard in case window was opened/initialized directly with a foreign path
  useLayoutEffect(() => {
    if (!isForeignRoute || !foreignOwner) return;
    const locFull = `${location.pathname}${location.search}${location.hash}`;
    openApp(foreignOwner, locFull);
    navigateWindow(windowId, app.defaultPath, undefined, { replace: true });
  }, [isForeignRoute, foreignOwner, location.pathname, location.search, location.hash, app.defaultPath, openApp, navigateWindow, windowId]);

  if (isForeignRoute) {
    return null;
  }

  if (app.customChrome === 'files') {
    return <>{filesRenderer || <OsFilesApp />}</>;
  }

  if (app.customChrome === 'settings') {
    return <>{settingsRenderer || <OsSettingsApp />}</>;
  }

  if (app.id === 'dashboard' && (location.pathname === '/admin/dashboard' || location.pathname === '/dashboard')) {
    return <DashboardPage />;
  }

  if (app.id === 'chat' || app.customChrome === 'chat') {
    return <OsChatApp />;
  }

  if (app.customChrome === 'office') {
    return <OsOfficeApp />;
  }

  if (app.customChrome === 'browser') {
    return <OsBrowserApp />;
  }

  if (!isAdmin && location.pathname.startsWith('/admin')) {
    return (
      <ElevatedAuthScope>
        <GenericModulePage />
      </ElevatedAuthScope>
    );
  }

  return <GenericModulePage />;
};

export interface WindowRouterHostProps {
  windowId: string;
  app: OsAppDefinition;
  currentPath: string;
  availableApps: OsAppDefinition[];
  onOuterNavigate: (path: string) => void;
  filesRenderer?: React.ReactNode;
  settingsRenderer?: React.ReactNode;
}

export const WindowRouterHost: React.FC<WindowRouterHostProps> = ({
  windowId,
  app,
  currentPath,
  availableApps,
  onOuterNavigate,
  filesRenderer,
  settingsRenderer,
}) => {
  const navigateWindow = useOsStore((s) => s.navigateWindow);
  const openApp = useOsStore((s) => s.openApp);
  const goBackWindow = useOsStore((s) => s.goBackWindow);
  const goForwardWindow = useOsStore((s) => s.goForwardWindow);

  const effectivePath = currentPath || app.defaultPath;
  const parsedPath = useMemo(() => parsePath(effectivePath), [effectivePath]);
  const navSeqRef = useRef(0);
  const locStateRef = useRef<{ path: string; state: unknown; key: string }>({
    path: effectivePath,
    state: null,
    key: 'win-init',
  });
  const navTypeRef = useRef<NavigationType>(NavigationType.Pop);

  const currentLocation = useMemo(() => ({
    pathname: parsedPath.pathname || '/',
    search: parsedPath.search || '',
    hash: parsedPath.hash || '',
    state: locStateRef.current.path === effectivePath ? locStateRef.current.state : null,
    key: locStateRef.current.path === effectivePath ? locStateRef.current.key : `${windowId}:${effectivePath}`,
  }), [parsedPath.pathname, parsedPath.search, parsedPath.hash, effectivePath, windowId]);

  const currentBasePathname = currentLocation.pathname;

  const windowNavigator = useMemo<Navigator>(() => {
    const handleNavigate = (to: To, replace: boolean, state?: unknown) => {
      const target = normalizeTo(to, currentBasePathname);
      if (isOuterFullscreenPath(target.pathname)) {
        onOuterNavigate(target.full);
        return;
      }
      const ownerApp = findOsAppForPath(target.pathname, availableApps);
      if (ownerApp && ownerApp.id !== app.id) {
        // Intercept BEFORE changing current window location -> zero flash/render in wrong window
        openApp(ownerApp, target.full);
        return;
      }
      navTypeRef.current = replace ? NavigationType.Replace : NavigationType.Push;
      navSeqRef.current += 1;
      locStateRef.current = {
        path: target.full,
        state: state ?? null,
        key: `${windowId}:${navSeqRef.current}`,
      };
      navigateWindow(windowId, target.full, undefined, { replace });
    };

    return {
      createHref: (to: To) => normalizeTo(to, currentBasePathname).full,
      push: (to: To, state?: unknown) => handleNavigate(to, false, state),
      replace: (to: To, state?: unknown) => handleNavigate(to, true, state),
      go: (delta: number) => {
        navTypeRef.current = NavigationType.Pop;
        if (delta < 0) goBackWindow(windowId);
        else if (delta > 0) goForwardWindow(windowId);
      },
      encodeLocation: (to: To) => {
        const norm = normalizeTo(to, currentBasePathname);
        return { pathname: norm.pathname, search: norm.search, hash: norm.hash };
      },
    };
  }, [currentBasePathname, availableApps, app.id, windowId, onOuterNavigate, openApp, navigateWindow, goBackWindow, goForwardWindow]);

  return (
    <WindowErrorBoundary>
      <UNSAFE_LocationContext.Provider value={null as any}>
        <UNSAFE_NavigationContext.Provider value={null as any}>
          <UNSAFE_RouteContext.Provider value={{ outlet: null, matches: [], isDataRoute: false }}>
            <Router
              location={currentLocation}
              navigationType={navTypeRef.current}
              navigator={windowNavigator}
            >
              <WindowLocationContent
                windowId={windowId}
                app={app}
                currentPath={effectivePath}
                availableApps={availableApps}
                onOuterNavigate={onOuterNavigate}
                filesRenderer={filesRenderer}
                settingsRenderer={settingsRenderer}
              />
            </Router>
          </UNSAFE_RouteContext.Provider>
        </UNSAFE_NavigationContext.Provider>
      </UNSAFE_LocationContext.Provider>
    </WindowErrorBoundary>
  );
};
