import React, { useEffect, useRef } from 'react';
import {
  MemoryRouter,
  Routes,
  Route,
  useLocation,
  useNavigate,
  UNSAFE_LocationContext,
  UNSAFE_NavigationContext,
  UNSAFE_RouteContext,
} from 'react-router-dom';
import { GenericModulePage } from '../components/generic/GenericModulePage';
import { ElevatedAuthScope, useAuth } from '../context/AuthContext';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { ChatPage } from '../modules/chat';
import { ChatAdminModule } from '../modules/chat/ChatAdminModule';
import { OsFilesApp } from './apps/OsFilesApp';
import { OsSettingsApp } from './apps/OsSettingsApp';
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

const WindowLocationBridge: React.FC<BridgeProps> = ({
  windowId,
  app,
  currentPath,
  availableApps,
  onOuterNavigate,
  filesRenderer,
  settingsRenderer,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = String(user?.role || '').trim().toUpperCase() === 'ADMIN';
  const navigateWindow = useOsStore((s) => s.navigateWindow);
  const openApp = useOsStore((s) => s.openApp);
  const lastSyncedStorePath = useRef(currentPath);

  // Store -> MemoryRouter sync (Back/Forward buttons or in-app sidebar click)
  useEffect(() => {
    const locFull = `${location.pathname}${location.search}${location.hash}`;
    if (currentPath && currentPath !== locFull && currentPath !== lastSyncedStorePath.current) {
      lastSyncedStorePath.current = currentPath;
      navigate(currentPath, { replace: true });
    }
  }, [currentPath, location.pathname, location.search, location.hash, navigate]);

  // MemoryRouter -> Store sync (internal module navigate() calls)
  useEffect(() => {
    const locFull = `${location.pathname}${location.search}${location.hash}`;
    if (!locFull || locFull === currentPath) {
      lastSyncedStorePath.current = currentPath;
      return;
    }

    // Full-screen routes outside OS window
    if (
      location.pathname === '/login' ||
      location.pathname.startsWith('/files/document') ||
      location.pathname.startsWith('/document/') ||
      location.pathname.startsWith('/share/')
    ) {
      onOuterNavigate(locFull);
      return;
    }

    const ownerApp = findOsAppForPath(location.pathname, availableApps);
    if (ownerApp && ownerApp.id !== app.id) {
      // Cross-app navigation: open target app window and restore this window path
      openApp(ownerApp, locFull);
      navigate(currentPath, { replace: true });
      return;
    }

    lastSyncedStorePath.current = locFull;
    navigateWindow(windowId, locFull);
  }, [
    location.pathname,
    location.search,
    location.hash,
    currentPath,
    app.id,
    availableApps,
    navigate,
    navigateWindow,
    onOuterNavigate,
    openApp,
    windowId,
  ]);

  if (app.customChrome === 'files') {
    return <>{filesRenderer || <OsFilesApp />}</>;
  }

  if (app.customChrome === 'settings') {
    return <>{settingsRenderer || <OsSettingsApp />}</>;
  }

  if (app.id === 'dashboard' && (location.pathname === '/admin/dashboard' || location.pathname === '/dashboard')) {
    return <DashboardPage />;
  }

  if (app.id === 'chat') {
    if (location.pathname.startsWith('/admin/chat/admin')) {
      return <ChatAdminModule />;
    }
    return (
      <div className="kiyovn-os-chat-host" style={{ width: '100%', height: '100%', minHeight: 0, overflow: 'hidden', position: 'relative' }}>
        <Routes>
          <Route path="/admin/chat" element={<ChatPage slug="@me" />} />
          <Route path="/admin/chat/channels/@me" element={<ChatPage slug="@me" />} />
          <Route path="/admin/chat/channels/@me/:channelId" element={<ChatPage slug="@me" />} />
          <Route path="/admin/chat/channels/:slug/:channelId" element={<ChatPage />} />
          <Route path="/admin/chat/channels/:slug" element={<ChatPage />} />
          <Route path="*" element={<ChatPage slug="@me" />} />
        </Routes>
      </div>
    );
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
  return (
    <WindowErrorBoundary>
      <UNSAFE_LocationContext.Provider value={null as any}>
        <UNSAFE_NavigationContext.Provider value={null as any}>
          <UNSAFE_RouteContext.Provider value={{ outlet: null, matches: [], isDataRoute: false }}>
            <MemoryRouter initialEntries={[currentPath || app.defaultPath]}>
              <WindowLocationBridge
                windowId={windowId}
                app={app}
                currentPath={currentPath}
                availableApps={availableApps}
                onOuterNavigate={onOuterNavigate}
                filesRenderer={filesRenderer}
                settingsRenderer={settingsRenderer}
              />
            </MemoryRouter>
          </UNSAFE_RouteContext.Provider>
        </UNSAFE_NavigationContext.Provider>
      </UNSAFE_LocationContext.Provider>
    </WindowErrorBoundary>
  );
};
