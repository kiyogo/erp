import { create } from 'zustand';
import type { OsAppDefinition } from './osApps';
import type { OsAppIconId } from './osIcons';

export type OsWindowState = 'normal' | 'minimized' | 'maximized' | 'snapped-left' | 'snapped-right';
export type OsShellMode = 'os' | 'classic';
export type OsTaskbarAlign = 'center' | 'left';
export type OsDesktopIconSize = 'small' | 'medium' | 'large';
export type OsWallpaperFit = 'cover' | 'contain' | 'center';

export interface OsWindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OsWindowInstance {
  id: string;
  appId: string;
  title: string;
  iconId: OsAppIconId;
  currentPath: string;
  history: string[];
  historyIndex: number;
  rect: OsWindowRect;
  prevRect: OsWindowRect | null;
  state: OsWindowState;
  zIndex: number;
  minWidth: number;
  minHeight: number;
}

export interface OsPreferences {
  shellMode: OsShellMode;
  wallpaperId: string;
  customWallpaperUrl: string;
  wallpaperFit: OsWallpaperFit;
  wallpaperBlur: number;
  taskbarAlign: OsTaskbarAlign;
  desktopIconSize: OsDesktopIconSize;
  showDesktopIcons: boolean;
  accentColor: string;
  windowAnimation: boolean;
}

export const OS_PREFS_STORAGE_KEY = 'kiyovn_os_preferences_v1';

export const DEFAULT_OS_PREFERENCES: OsPreferences = {
  shellMode: 'os',
  wallpaperId: 'kiyovn-bloom-light',
  customWallpaperUrl: '',
  wallpaperFit: 'cover',
  wallpaperBlur: 0,
  taskbarAlign: 'center',
  desktopIconSize: 'medium',
  showDesktopIcons: true,
  accentColor: '#009688',
  windowAnimation: true,
};

export function readStoredOsPreferences(): OsPreferences {
  if (typeof window === 'undefined') return DEFAULT_OS_PREFERENCES;
  try {
    const raw = localStorage.getItem(OS_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_OS_PREFERENCES;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_OS_PREFERENCES;
    return {
      shellMode: parsed.shellMode === 'classic' ? 'classic' : 'os',
      wallpaperId: typeof parsed.wallpaperId === 'string' && parsed.wallpaperId ? parsed.wallpaperId : DEFAULT_OS_PREFERENCES.wallpaperId,
      customWallpaperUrl: typeof parsed.customWallpaperUrl === 'string' ? parsed.customWallpaperUrl : '',
      wallpaperFit: ['cover', 'contain', 'center'].includes(parsed.wallpaperFit) ? parsed.wallpaperFit : 'cover',
      wallpaperBlur: typeof parsed.wallpaperBlur === 'number' && parsed.wallpaperBlur >= 0 && parsed.wallpaperBlur <= 20 ? parsed.wallpaperBlur : 0,
      taskbarAlign: parsed.taskbarAlign === 'left' ? 'left' : 'center',
      desktopIconSize: ['small', 'medium', 'large'].includes(parsed.desktopIconSize) ? parsed.desktopIconSize : 'medium',
      showDesktopIcons: parsed.showDesktopIcons !== false,
      accentColor: typeof parsed.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accentColor) ? parsed.accentColor : '#009688',
      windowAnimation: parsed.windowAnimation !== false,
    };
  } catch {
    return DEFAULT_OS_PREFERENCES;
  }
}

export function saveOsPreferencesToStorage(prefs: OsPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(OS_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new Event('kiyovn-os-prefs-updated'));
  } catch (err) {
    console.warn('Không lưu được cấu hình KIYOVN OS:', err);
  }
}

export function applyOsAccentToDocument(accentColor: string): void {
  if (typeof document === 'undefined') return;
  const safe = /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#009688';
  const root = document.documentElement;
  root.style.setProperty('--color-accent', safe);
  root.style.setProperty('--antd-primary', safe);
  root.style.setProperty('--os-accent', safe);
}

const TASKBAR_HEIGHT = 48;

export function computeInitialWindowRect(
  defaultSize: { width: number; height: number },
  openCount: number,
  viewportW = typeof window !== 'undefined' ? window.innerWidth : 1440,
  viewportH = typeof window !== 'undefined' ? window.innerHeight : 900,
): OsWindowRect {
  const usableH = Math.max(420, viewportH - TASKBAR_HEIGHT);
  const width = Math.min(defaultSize.width, Math.max(540, viewportW - 48));
  const height = Math.min(defaultSize.height, Math.max(400, usableH - 36));
  const offset = (openCount % 6) * 28;
  const baseX = Math.max(16, Math.round((viewportW - width) / 2) + offset - 42);
  const baseY = Math.max(12, Math.round((usableH - height) / 2) + offset - 32);
  return {
    x: Math.min(baseX, Math.max(12, viewportW - width - 12)),
    y: Math.min(baseY, Math.max(12, usableH - height - 12)),
    width,
    height,
  };
}

interface OsStoreState {
  windows: OsWindowInstance[];
  activeWindowId: string | null;
  topZ: number;
  startMenuOpen: boolean;
  quickSettingsOpen: boolean;
  notificationsOpen: boolean;
  selectedDesktopIconId: string | null;
  snapPreview: 'left' | 'right' | 'full' | null;
  preferences: OsPreferences;

  openApp: (app: OsAppDefinition, path?: string, options?: { maximize?: boolean; forceNew?: boolean }) => string;
  closeWindow: (id: string) => void;
  focusWindow: (id: string) => void;
  minimizeWindow: (id: string) => void;
  toggleMaximizeWindow: (id: string) => void;
  snapWindow: (id: string, snap: 'left' | 'right' | 'full') => void;
  restoreWindow: (id: string) => void;
  updateWindowRect: (id: string, rect: OsWindowRect) => void;
  navigateWindow: (id: string, nextPath: string, titleOverride?: string) => void;
  goBackWindow: (id: string) => void;
  goForwardWindow: (id: string) => void;
  minimizeAllWindows: () => void;
  closeAllWindows: () => void;

  setStartMenuOpen: (open: boolean) => void;
  toggleStartMenu: () => void;
  setQuickSettingsOpen: (open: boolean) => void;
  toggleQuickSettings: () => void;
  setNotificationsOpen: (open: boolean) => void;
  toggleNotifications: () => void;
  closeAllFlyouts: () => void;
  setSelectedDesktopIconId: (id: string | null) => void;
  setSnapPreview: (snap: 'left' | 'right' | 'full' | null) => void;

  updatePreferences: (partial: Partial<OsPreferences>) => void;
  resetPreferences: () => void;
  syncPreferencesFromStorage: () => void;
}

export const useOsStore = create<OsStoreState>((set, get) => ({
  windows: [],
  activeWindowId: null,
  topZ: 100,
  startMenuOpen: false,
  quickSettingsOpen: false,
  notificationsOpen: false,
  selectedDesktopIconId: null,
  snapPreview: null,
  preferences: readStoredOsPreferences(),

  openApp: (app, path, options) => {
    const state = get();
    const targetPath = path || app.defaultPath;
    const existing = !options?.forceNew
      ? state.windows.find((w) => w.appId === app.id)
      : undefined;

    if (existing) {
      const nextZ = state.topZ + 1;
      const shouldPushPath = Boolean(path && path !== existing.currentPath);
      const nextHistory = shouldPushPath
        ? [...existing.history.slice(0, existing.historyIndex + 1), targetPath]
        : existing.history;
      const nextIndex = shouldPushPath ? nextHistory.length - 1 : existing.historyIndex;

      set({
        topZ: nextZ,
        activeWindowId: existing.id,
        startMenuOpen: false,
        quickSettingsOpen: false,
        notificationsOpen: false,
        windows: state.windows.map((w) =>
          w.id === existing.id
            ? {
                ...w,
                state: w.state === 'minimized' ? (w.prevRect ? 'maximized' : 'normal') : w.state,
                zIndex: nextZ,
                currentPath: shouldPushPath ? targetPath : w.currentPath,
                history: nextHistory,
                historyIndex: nextIndex,
              }
            : w,
        ),
      });
      return existing.id;
    }

    const nextZ = state.topZ + 1;
    const id = `win_${app.id}_${nextZ}`;
    const rect = computeInitialWindowRect(app.defaultSize, state.windows.length);
    const shouldMax = Boolean(options?.maximize) || (typeof window !== 'undefined' && window.innerWidth <= 1080);

    const newWin: OsWindowInstance = {
      id,
      appId: app.id,
      title: app.title,
      iconId: app.iconId,
      currentPath: targetPath,
      history: [targetPath],
      historyIndex: 0,
      rect,
      prevRect: shouldMax ? rect : null,
      state: shouldMax ? 'maximized' : 'normal',
      zIndex: nextZ,
      minWidth: app.minSize.width,
      minHeight: app.minSize.height,
    };

    set({
      windows: [...state.windows, newWin],
      activeWindowId: id,
      topZ: nextZ,
      startMenuOpen: false,
      quickSettingsOpen: false,
      notificationsOpen: false,
    });
    return id;
  },

  closeWindow: (id) =>
    set((state) => {
      const remaining = state.windows.filter((w) => w.id !== id);
      let nextActive = state.activeWindowId === id ? null : state.activeWindowId;
      if (state.activeWindowId === id) {
        const visible = remaining.filter((w) => w.state !== 'minimized');
        if (visible.length > 0) {
          nextActive = visible.reduce((top, w) => (w.zIndex > top.zIndex ? w : top), visible[0]).id;
        }
      }
      return { windows: remaining, activeWindowId: nextActive };
    }),

  focusWindow: (id) =>
    set((state) => {
      const target = state.windows.find((w) => w.id === id);
      if (!target) return state;
      const nextZ = state.topZ + 1;
      return {
        topZ: nextZ,
        activeWindowId: id,
        startMenuOpen: false,
        quickSettingsOpen: false,
        notificationsOpen: false,
        windows: state.windows.map((w) =>
          w.id === id
            ? {
                ...w,
                zIndex: nextZ,
                state: w.state === 'minimized' ? 'normal' : w.state,
              }
            : w,
        ),
      };
    }),

  minimizeWindow: (id) =>
    set((state) => {
      const updated = state.windows.map((w) =>
        w.id === id ? { ...w, state: 'minimized' as const } : w,
      );
      const visible = updated.filter((w) => w.state !== 'minimized');
      const nextActive =
        state.activeWindowId === id
          ? visible.length > 0
            ? visible.reduce((top, w) => (w.zIndex > top.zIndex ? w : top), visible[0]).id
            : null
          : state.activeWindowId;
      return { windows: updated, activeWindowId: nextActive };
    }),

  toggleMaximizeWindow: (id) =>
    set((state) => {
      const nextZ = state.topZ + 1;
      return {
        topZ: nextZ,
        activeWindowId: id,
        windows: state.windows.map((w) => {
          if (w.id !== id) return w;
          if (w.state === 'maximized' || w.state === 'snapped-left' || w.state === 'snapped-right') {
            return {
              ...w,
              state: 'normal',
              rect: w.prevRect || w.rect,
              prevRect: null,
              zIndex: nextZ,
            };
          }
          return {
            ...w,
            state: 'maximized',
            prevRect: w.rect,
            zIndex: nextZ,
          };
        }),
      };
    }),

  snapWindow: (id, snap) =>
    set((state) => {
      const nextZ = state.topZ + 1;
      const nextState: OsWindowState =
        snap === 'left' ? 'snapped-left' : snap === 'right' ? 'snapped-right' : 'maximized';
      return {
        topZ: nextZ,
        activeWindowId: id,
        snapPreview: null,
        windows: state.windows.map((w) =>
          w.id === id
            ? {
                ...w,
                state: nextState,
                prevRect: w.state === 'normal' ? w.rect : w.prevRect || w.rect,
                zIndex: nextZ,
              }
            : w,
        ),
      };
    }),

  restoreWindow: (id) =>
    set((state) => {
      const nextZ = state.topZ + 1;
      return {
        topZ: nextZ,
        activeWindowId: id,
        windows: state.windows.map((w) =>
          w.id === id
            ? {
                ...w,
                state: 'normal',
                rect: w.prevRect || w.rect,
                prevRect: null,
                zIndex: nextZ,
              }
            : w,
        ),
      };
    }),

  updateWindowRect: (id, rect) =>
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id ? { ...w, rect, state: 'normal', prevRect: null } : w,
      ),
    })),

  navigateWindow: (id, nextPath, titleOverride) =>
    set((state) => ({
      windows: state.windows.map((w) => {
        if (w.id !== id) return w;
        if (w.currentPath === nextPath) {
          return titleOverride ? { ...w, title: titleOverride } : w;
        }
        const history = [...w.history.slice(0, w.historyIndex + 1), nextPath];
        return {
          ...w,
          currentPath: nextPath,
          history,
          historyIndex: history.length - 1,
          title: titleOverride || w.title,
        };
      }),
    })),

  goBackWindow: (id) =>
    set((state) => ({
      windows: state.windows.map((w) => {
        if (w.id !== id || w.historyIndex <= 0) return w;
        const nextIndex = w.historyIndex - 1;
        return { ...w, historyIndex: nextIndex, currentPath: w.history[nextIndex] };
      }),
    })),

  goForwardWindow: (id) =>
    set((state) => ({
      windows: state.windows.map((w) => {
        if (w.id !== id || w.historyIndex >= w.history.length - 1) return w;
        const nextIndex = w.historyIndex + 1;
        return { ...w, historyIndex: nextIndex, currentPath: w.history[nextIndex] };
      }),
    })),

  minimizeAllWindows: () =>
    set((state) => {
      const anyVisible = state.windows.some((w) => w.state !== 'minimized');
      if (anyVisible) {
        return {
          windows: state.windows.map((w) => ({ ...w, state: 'minimized' as const })),
          activeWindowId: null,
          startMenuOpen: false,
          quickSettingsOpen: false,
          notificationsOpen: false,
        };
      }
      const nextZ = state.topZ + 1;
      return {
        topZ: nextZ,
        windows: state.windows.map((w, idx) => ({ ...w, state: 'normal' as const, zIndex: nextZ + idx })),
        activeWindowId: state.windows.length ? state.windows[state.windows.length - 1].id : null,
      };
    }),

  closeAllWindows: () => set({ windows: [], activeWindowId: null }),

  setStartMenuOpen: (open) =>
    set({ startMenuOpen: open, quickSettingsOpen: false, notificationsOpen: false }),
  toggleStartMenu: () =>
    set((s) => ({ startMenuOpen: !s.startMenuOpen, quickSettingsOpen: false, notificationsOpen: false })),
  setQuickSettingsOpen: (open) =>
    set({ quickSettingsOpen: open, startMenuOpen: false, notificationsOpen: false }),
  toggleQuickSettings: () =>
    set((s) => ({ quickSettingsOpen: !s.quickSettingsOpen, startMenuOpen: false, notificationsOpen: false })),
  setNotificationsOpen: (open) =>
    set({ notificationsOpen: open, startMenuOpen: false, quickSettingsOpen: false }),
  toggleNotifications: () =>
    set((s) => ({ notificationsOpen: !s.notificationsOpen, startMenuOpen: false, quickSettingsOpen: false })),
  closeAllFlyouts: () =>
    set({ startMenuOpen: false, quickSettingsOpen: false, notificationsOpen: false }),
  setSelectedDesktopIconId: (id) => set({ selectedDesktopIconId: id }),
  setSnapPreview: (snap) => set({ snapPreview: snap }),

  updatePreferences: (partial) =>
    set((state) => {
      const next: OsPreferences = { ...state.preferences, ...partial };
      saveOsPreferencesToStorage(next);
      if (partial.accentColor) applyOsAccentToDocument(partial.accentColor);
      return { preferences: next };
    }),

  resetPreferences: () => {
    saveOsPreferencesToStorage(DEFAULT_OS_PREFERENCES);
    applyOsAccentToDocument(DEFAULT_OS_PREFERENCES.accentColor);
    set({ preferences: DEFAULT_OS_PREFERENCES });
  },

  syncPreferencesFromStorage: () => {
    const prefs = readStoredOsPreferences();
    applyOsAccentToDocument(prefs.accentColor);
    set({ preferences: prefs });
  },
}));
