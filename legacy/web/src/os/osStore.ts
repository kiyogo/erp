import { create } from 'zustand';
import type { OsAppDefinition } from './osApps';
import type { OsAppIconId } from './osIcons';

export type OsWindowState =
  | 'normal'
  | 'minimized'
  | 'maximized'
  | 'snapped-left'
  | 'snapped-right'
  | 'snapped-left-wide'
  | 'snapped-right-narrow'
  | 'snapped-tl'
  | 'snapped-tr'
  | 'snapped-bl'
  | 'snapped-br';

export type OsSnapZone =
  | 'left'
  | 'right'
  | 'full'
  | 'left-wide'
  | 'right-narrow'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export type OsWindowAnimPhase = 'opening' | 'restoring' | 'minimizing' | 'closing' | 'idle';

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
  preMinimizeState?: Exclude<OsWindowState, 'minimized'> | null;
  state: OsWindowState;
  animPhase?: OsWindowAnimPhase;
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

// Keep the same React tree until the user closes the current workspace.
export function resolveOsLayout(narrow: boolean, mobileAppOpen: boolean, desktopInUse: boolean) {
  if (mobileAppOpen || (narrow && !desktopInUse)) return 'mobile';
  return narrow ? 'compact' : 'desktop';
}

export function isDockedWindowState(state: OsWindowState): boolean {
  return state !== 'normal' && state !== 'minimized';
}

function mapSnapToState(snap: OsSnapZone): Exclude<OsWindowState, 'normal' | 'minimized'> {
  switch (snap) {
    case 'left':
      return 'snapped-left';
    case 'right':
      return 'snapped-right';
    case 'left-wide':
      return 'snapped-left-wide';
    case 'right-narrow':
      return 'snapped-right-narrow';
    case 'top-left':
      return 'snapped-tl';
    case 'top-right':
      return 'snapped-tr';
    case 'bottom-left':
      return 'snapped-bl';
    case 'bottom-right':
      return 'snapped-br';
    case 'full':
    default:
      return 'maximized';
  }
}

function allocateNextZ(windows: OsWindowInstance[], topZ: number): { windows: OsWindowInstance[]; nextZ: number } {
  if (topZ < 650) {
    return { windows, nextZ: topZ + 1 };
  }
  const sorted = [...windows].sort((a, b) => a.zIndex - b.zIndex);
  const zMap = new Map<string, number>();
  sorted.forEach((w, idx) => zMap.set(w.id, 100 + idx));
  return {
    windows: windows.map((w) => ({ ...w, zIndex: zMap.get(w.id) ?? 100 })),
    nextZ: 100 + sorted.length + 1,
  };
}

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
  taskViewOpen: boolean;
  selectedDesktopIconId: string | null;
  snapPreview: OsSnapZone | null;
  preferences: OsPreferences;

  openApp: (app: OsAppDefinition, path?: string, options?: { maximize?: boolean; forceNew?: boolean }) => string;
  closeWindow: (id: string) => void;
  requestCloseWindow: (id: string) => void;
  focusWindow: (id: string) => void;
  minimizeWindow: (id: string) => void;
  requestMinimizeWindow: (id: string) => void;
  clearWindowAnim: (id: string) => void;
  toggleMaximizeWindow: (id: string) => void;
  snapWindow: (id: string, snap: OsSnapZone) => void;
  restoreWindow: (id: string) => void;
  updateWindowRect: (id: string, rect: OsWindowRect) => void;
  navigateWindow: (id: string, nextPath: string, titleOverride?: string, options?: { replace?: boolean }) => void;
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
  setTaskViewOpen: (open: boolean) => void;
  toggleTaskView: () => void;
  closeAllFlyouts: () => void;
  setSelectedDesktopIconId: (id: string | null) => void;
  setSnapPreview: (snap: OsSnapZone | null) => void;

  updatePreferences: (partial: Partial<OsPreferences>) => void;
  resetPreferences: () => void;
  syncPreferencesFromStorage: () => void;
}

const pendingWindowTimers = new Map<string, ReturnType<typeof setTimeout>>();
let windowSequenceCounter = 0;

function clearTimerFor(id: string): void {
  const existing = pendingWindowTimers.get(id);
  if (existing) {
    clearTimeout(existing);
    pendingWindowTimers.delete(id);
  }
}

export const useOsStore = create<OsStoreState>((set, get) => ({
  windows: [],
  activeWindowId: null,
  topZ: 100,
  startMenuOpen: false,
  quickSettingsOpen: false,
  notificationsOpen: false,
  taskViewOpen: false,
  selectedDesktopIconId: null,
  snapPreview: null,
  preferences: readStoredOsPreferences(),

  openApp: (app, path, options) => {
    const state = get();
    const targetPath = path || app.defaultPath;
    const existing = !options?.forceNew
      ? state.windows.find((w) => w.appId === app.id && w.animPhase !== 'closing')
      : undefined;

    if (existing) {
      clearTimerFor(existing.id);
      const { windows: normWins, nextZ } = allocateNextZ(state.windows, state.topZ);
      const shouldPushPath = Boolean(path && path !== existing.currentPath);
      const nextHistory = shouldPushPath
        ? [...existing.history.slice(0, existing.historyIndex + 1), targetPath]
        : existing.history;
      const nextIndex = shouldPushPath ? nextHistory.length - 1 : existing.historyIndex;
      const wasMinimized = existing.state === 'minimized' || existing.animPhase === 'minimizing';
      const restoredState: OsWindowState = wasMinimized
        ? existing.preMinimizeState || (existing.prevRect ? 'maximized' : 'normal')
        : existing.state;

      set({
        topZ: nextZ,
        activeWindowId: existing.id,
        startMenuOpen: false,
        quickSettingsOpen: false,
        notificationsOpen: false,
        taskViewOpen: false,
        windows: normWins.map((w) =>
          w.id === existing.id
            ? {
                ...w,
                state: restoredState,
                preMinimizeState: null,
                animPhase: wasMinimized && state.preferences.windowAnimation ? 'restoring' : 'idle',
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

    const { windows: normWins, nextZ } = allocateNextZ(state.windows, state.topZ);
    windowSequenceCounter += 1;
    const id = `win_${app.id}_${windowSequenceCounter}`;
    const rect = computeInitialWindowRect(app.defaultSize, normWins.length);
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
      preMinimizeState: null,
      state: shouldMax ? 'maximized' : 'normal',
      animPhase: state.preferences.windowAnimation ? 'opening' : 'idle',
      zIndex: nextZ,
      minWidth: app.minSize.width,
      minHeight: app.minSize.height,
    };

    set({
      windows: [...normWins, newWin],
      activeWindowId: id,
      topZ: nextZ,
      startMenuOpen: false,
      quickSettingsOpen: false,
      notificationsOpen: false,
      taskViewOpen: false,
    });
    return id;
  },

  closeWindow: (id) => {
    clearTimerFor(id);
    set((state) => {
      const remaining = state.windows.filter((w) => w.id !== id);
      let nextActive = state.activeWindowId === id ? null : state.activeWindowId;
      if (state.activeWindowId === id) {
        const visible = remaining.filter((w) => w.state !== 'minimized' && w.animPhase !== 'closing');
        if (visible.length > 0) {
          nextActive = visible.reduce((top, w) => (w.zIndex > top.zIndex ? w : top), visible[0]).id;
        }
      }
      return { windows: remaining, activeWindowId: nextActive };
    });
  },

  requestCloseWindow: (id) => {
    const state = get();
    if (!state.preferences.windowAnimation || typeof window === 'undefined') {
      state.closeWindow(id);
      return;
    }
    const target = state.windows.find((w) => w.id === id);
    if (!target || target.animPhase === 'closing') return;

    clearTimerFor(id);
    set((s) => {
      const updated = s.windows.map((w) => (w.id === id ? { ...w, animPhase: 'closing' as const } : w));
      let nextActive = s.activeWindowId === id ? null : s.activeWindowId;
      if (s.activeWindowId === id) {
        const visible = updated.filter((w) => w.id !== id && w.state !== 'minimized' && w.animPhase !== 'closing');
        if (visible.length > 0) {
          nextActive = visible.reduce((top, w) => (w.zIndex > top.zIndex ? w : top), visible[0]).id;
        }
      }
      return { windows: updated, activeWindowId: nextActive };
    });

    const timer = setTimeout(() => {
      pendingWindowTimers.delete(id);
      get().closeWindow(id);
    }, 170);
    pendingWindowTimers.set(id, timer);
  },

  focusWindow: (id) => {
    clearTimerFor(id);
    set((state) => {
      const target = state.windows.find((w) => w.id === id);
      if (!target || target.animPhase === 'closing') return state;
      const { windows: normWins, nextZ } = allocateNextZ(state.windows, state.topZ);
      const wasMinimized = target.state === 'minimized' || target.animPhase === 'minimizing';
      const restoredState: OsWindowState = wasMinimized
        ? target.preMinimizeState || 'normal'
        : target.state;

      return {
        topZ: nextZ,
        activeWindowId: id,
        startMenuOpen: false,
        quickSettingsOpen: false,
        notificationsOpen: false,
        taskViewOpen: false,
        windows: normWins.map((w) =>
          w.id === id
            ? {
                ...w,
                zIndex: nextZ,
                state: restoredState,
                preMinimizeState: null,
                animPhase: wasMinimized && state.preferences.windowAnimation ? 'restoring' : w.animPhase === 'minimizing' ? 'idle' : w.animPhase,
              }
            : w,
        ),
      };
    });
  },

  minimizeWindow: (id) => {
    clearTimerFor(id);
    set((state) => {
      const updated = state.windows.map((w) => {
        if (w.id !== id) return w;
        const savedState = w.state === 'minimized' ? w.preMinimizeState || 'normal' : w.state;
        return {
          ...w,
          preMinimizeState: savedState,
          state: 'minimized' as const,
          animPhase: 'idle' as const,
        };
      });
      const visible = updated.filter((w) => w.state !== 'minimized' && w.animPhase !== 'closing');
      const nextActive =
        state.activeWindowId === id
          ? visible.length > 0
            ? visible.reduce((top, w) => (w.zIndex > top.zIndex ? w : top), visible[0]).id
            : null
          : state.activeWindowId;
      return { windows: updated, activeWindowId: nextActive };
    });
  },

  requestMinimizeWindow: (id) => {
    const state = get();
    if (!state.preferences.windowAnimation || typeof window === 'undefined') {
      state.minimizeWindow(id);
      return;
    }
    const target = state.windows.find((w) => w.id === id);
    if (!target || target.state === 'minimized' || target.animPhase === 'minimizing') return;

    clearTimerFor(id);
    set((s) => {
      const updated = s.windows.map((w) =>
        w.id === id
          ? {
              ...w,
              preMinimizeState: w.state === 'minimized' ? w.preMinimizeState || 'normal' : w.state,
              animPhase: 'minimizing' as const,
            }
          : w,
      );
      const visible = updated.filter(
        (w) => w.id !== id && w.state !== 'minimized' && w.animPhase !== 'minimizing' && w.animPhase !== 'closing',
      );
      const nextActive =
        s.activeWindowId === id
          ? visible.length > 0
            ? visible.reduce((top, w) => (w.zIndex > top.zIndex ? w : top), visible[0]).id
            : null
          : s.activeWindowId;
      return { windows: updated, activeWindowId: nextActive };
    });

    const timer = setTimeout(() => {
      pendingWindowTimers.delete(id);
      get().minimizeWindow(id);
    }, 185);
    pendingWindowTimers.set(id, timer);
  },

  clearWindowAnim: (id) =>
    set((state) => ({
      windows: state.windows.map((w) =>
        w.id === id && (w.animPhase === 'opening' || w.animPhase === 'restoring')
          ? { ...w, animPhase: 'idle' as const }
          : w,
      ),
    })),

  toggleMaximizeWindow: (id) =>
    set((state) => {
      const { windows: normWins, nextZ } = allocateNextZ(state.windows, state.topZ);
      return {
        topZ: nextZ,
        activeWindowId: id,
        windows: normWins.map((w) => {
          if (w.id !== id) return w;
          if (isDockedWindowState(w.state)) {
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
      const { windows: normWins, nextZ } = allocateNextZ(state.windows, state.topZ);
      const nextState = mapSnapToState(snap);
      return {
        topZ: nextZ,
        activeWindowId: id,
        snapPreview: null,
        windows: normWins.map((w) =>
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
      const { windows: normWins, nextZ } = allocateNextZ(state.windows, state.topZ);
      return {
        topZ: nextZ,
        activeWindowId: id,
        windows: normWins.map((w) =>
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

  navigateWindow: (id, nextPath, titleOverride, options) =>
    set((state) => ({
      windows: state.windows.map((w) => {
        if (w.id !== id) return w;
        if (w.currentPath === nextPath) {
          return titleOverride ? { ...w, title: titleOverride } : w;
        }
        const history = options?.replace && w.history.length > 0
          ? [...w.history.slice(0, w.historyIndex), nextPath, ...w.history.slice(w.historyIndex + 1)]
          : [...w.history.slice(0, w.historyIndex + 1), nextPath];
        const historyIndex = options?.replace ? Math.max(0, w.historyIndex) : history.length - 1;
        return {
          ...w,
          currentPath: nextPath,
          history,
          historyIndex,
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
          windows: state.windows.map((w) => ({
            ...w,
            preMinimizeState: w.state === 'minimized' ? w.preMinimizeState || 'normal' : w.state,
            state: 'minimized' as const,
            animPhase: 'idle' as const,
          })),
          activeWindowId: null,
          startMenuOpen: false,
          quickSettingsOpen: false,
          notificationsOpen: false,
          taskViewOpen: false,
        };
      }
      const { windows: normWins, nextZ } = allocateNextZ(state.windows, state.topZ);
      return {
        topZ: nextZ + normWins.length,
        windows: normWins.map((w, idx) => ({
          ...w,
          state: w.preMinimizeState || 'normal',
          preMinimizeState: null,
          animPhase: state.preferences.windowAnimation ? ('restoring' as const) : ('idle' as const),
          zIndex: nextZ + idx,
        })),
        activeWindowId: normWins.length ? normWins[normWins.length - 1].id : null,
      };
    }),

  closeAllWindows: () => {
    pendingWindowTimers.forEach((timer) => clearTimeout(timer));
    pendingWindowTimers.clear();
    set({ windows: [], activeWindowId: null, taskViewOpen: false });
  },

  setStartMenuOpen: (open) =>
    set({ startMenuOpen: open, quickSettingsOpen: false, notificationsOpen: false, taskViewOpen: false }),
  toggleStartMenu: () =>
    set((s) => ({ startMenuOpen: !s.startMenuOpen, quickSettingsOpen: false, notificationsOpen: false, taskViewOpen: false })),
  setQuickSettingsOpen: (open) =>
    set({ quickSettingsOpen: open, startMenuOpen: false, notificationsOpen: false, taskViewOpen: false }),
  toggleQuickSettings: () =>
    set((s) => ({ quickSettingsOpen: !s.quickSettingsOpen, startMenuOpen: false, notificationsOpen: false, taskViewOpen: false })),
  setNotificationsOpen: (open) =>
    set({ notificationsOpen: open, startMenuOpen: false, quickSettingsOpen: false, taskViewOpen: false }),
  toggleNotifications: () =>
    set((s) => ({ notificationsOpen: !s.notificationsOpen, startMenuOpen: false, quickSettingsOpen: false, taskViewOpen: false })),
  setTaskViewOpen: (open) =>
    set({ taskViewOpen: open, startMenuOpen: false, quickSettingsOpen: false, notificationsOpen: false }),
  toggleTaskView: () =>
    set((s) => ({ taskViewOpen: !s.taskViewOpen, startMenuOpen: false, quickSettingsOpen: false, notificationsOpen: false })),
  closeAllFlyouts: () =>
    set({ startMenuOpen: false, quickSettingsOpen: false, notificationsOpen: false, taskViewOpen: false }),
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
