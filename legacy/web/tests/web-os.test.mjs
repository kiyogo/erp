import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OS_WALLPAPER_PRESETS, OS_ACCENT_PRESETS, getWallpaperPreset } from '../src/os/osWallpapers.ts';
import {
  DEFAULT_OS_PREFERENCES,
  computeInitialWindowRect,
  useOsStore,
} from '../src/os/osStore.ts';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const osDir = path.join(webRoot, 'src/os');

function listFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, out);
    else out.push(full);
  }
  return out;
}

const mockFilesApp = {
  id: 'files',
  title: 'Tệp tin',
  subtitle: 'This PC',
  iconId: 'files',
  category: 'Công việc hằng ngày',
  defaultPath: '/admin/files',
  matchPrefixes: ['/admin/files'],
  menuIds: [],
  customChrome: 'files',
  showOnDesktop: true,
  pinToTaskbar: true,
  defaultSize: { width: 1120, height: 700 },
  minSize: { width: 640, height: 440 },
  portal: 'admin',
};

const mockFinanceApp = {
  id: 'finance',
  title: 'Tài chính',
  subtitle: 'Kế toán',
  iconId: 'finance',
  category: 'Tài chính và Kinh doanh',
  defaultPath: '/admin/finance/overview',
  matchPrefixes: ['/admin/finance'],
  menuIds: ['finance'],
  showOnDesktop: true,
  pinToTaskbar: true,
  defaultSize: { width: 1240, height: 760 },
  minSize: { width: 720, height: 460 },
  portal: 'admin',
};

test('OS defaults to Web OS mode with KIYOVN #009688 accent and 8 curated wallpapers', () => {
  assert.equal(DEFAULT_OS_PREFERENCES.shellMode, 'os');
  assert.equal(DEFAULT_OS_PREFERENCES.accentColor, '#009688');
  assert.equal(DEFAULT_OS_PREFERENCES.taskbarAlign, 'center');
  assert.ok(OS_WALLPAPER_PRESETS.length >= 8);
  assert.ok(OS_ACCENT_PRESETS.some((p) => p.color === '#009688'));
  assert.equal(getWallpaperPreset('non-existent').id, OS_WALLPAPER_PRESETS[0].id);
});

test('Window manager supports open, single-instance focus, drag rect, snap, maximize/restore, history, minimize all and close', () => {
  const store = useOsStore;
  store.getState().closeAllWindows();

  const w1 = store.getState().openApp(mockFilesApp);
  const w2 = store.getState().openApp(mockFinanceApp, '/admin/finance/cash/transactions');

  assert.equal(store.getState().windows.length, 2);
  assert.equal(store.getState().activeWindowId, w2);

  // Opening already-open app focuses it instead of duplicating
  const w1Again = store.getState().openApp(mockFilesApp);
  assert.equal(w1Again, w1);
  assert.equal(store.getState().windows.length, 2);
  assert.equal(store.getState().activeWindowId, w1);

  // Navigation history Back & Forward inside window 2
  store.getState().navigateWindow(w2, '/admin/finance/e-invoice/list');
  let win2 = store.getState().windows.find((w) => w.id === w2);
  assert.equal(win2.currentPath, '/admin/finance/e-invoice/list');
  assert.equal(win2.historyIndex, 1);

  store.getState().goBackWindow(w2);
  win2 = store.getState().windows.find((w) => w.id === w2);
  assert.equal(win2.currentPath, '/admin/finance/cash/transactions');

  store.getState().goForwardWindow(w2);
  win2 = store.getState().windows.find((w) => w.id === w2);
  assert.equal(win2.currentPath, '/admin/finance/e-invoice/list');

  // Update rect, snap left, restore
  store.getState().updateWindowRect(w1, { x: 120, y: 80, width: 900, height: 600 });
  store.getState().snapWindow(w1, 'left');
  let win1 = store.getState().windows.find((w) => w.id === w1);
  assert.equal(win1.state, 'snapped-left');
  assert.deepEqual(win1.prevRect, { x: 120, y: 80, width: 900, height: 600 });

  store.getState().toggleMaximizeWindow(w1);
  win1 = store.getState().windows.find((w) => w.id === w1);
  assert.equal(win1.state, 'normal');
  assert.deepEqual(win1.rect, { x: 120, y: 80, width: 900, height: 600 });

  // Minimize maximized window and restore via focusWindow preserves maximized state
  store.getState().snapWindow(w1, 'full');
  store.getState().minimizeWindow(w1);
  win1 = store.getState().windows.find((w) => w.id === w1);
  assert.equal(win1.state, 'minimized');
  store.getState().focusWindow(w1);
  win1 = store.getState().windows.find((w) => w.id === w1);
  assert.equal(win1.state, 'maximized');

  // Quadrant & asymmetric Windows 11 Snap Layouts
  store.getState().snapWindow(w1, 'left-wide');
  assert.equal(store.getState().windows.find((w) => w.id === w1).state, 'snapped-left-wide');
  store.getState().snapWindow(w1, 'top-right');
  assert.equal(store.getState().windows.find((w) => w.id === w1).state, 'snapped-tr');
  store.getState().toggleMaximizeWindow(w1);
  assert.equal(store.getState().windows.find((w) => w.id === w1).state, 'normal');

  // Task View toggle & closeAllFlyouts
  store.getState().toggleTaskView();
  assert.equal(store.getState().taskViewOpen, true);
  store.getState().closeAllFlyouts();
  assert.equal(store.getState().taskViewOpen, false);

  // Minimize all -> Show desktop -> Restore all
  store.getState().minimizeAllWindows();
  assert.equal(store.getState().activeWindowId, null);
  assert.ok(store.getState().windows.every((w) => w.state === 'minimized'));

  store.getState().minimizeAllWindows();
  assert.ok(store.getState().windows.every((w) => w.state === 'normal'));

  // Close focused window activates remaining window
  store.getState().focusWindow(w2);
  store.getState().closeWindow(w2);
  assert.equal(store.getState().windows.length, 1);
  assert.equal(store.getState().activeWindowId, w1);

  store.getState().closeAllWindows();
});

test('computeInitialWindowRect keeps new windows comfortably inside viewport bounds', () => {
  const rect = computeInitialWindowRect({ width: 1200, height: 760 }, 2, 1366, 768);
  assert.ok(rect.x >= 12);
  assert.ok(rect.y >= 12);
  assert.ok(rect.width <= 1366 - 24);
  assert.ok(rect.height <= 768 - 48);
});

test('All Web OS source files strictly follow KIYOVN UI guardrails and integrate into App.tsx & main.tsx', () => {
  const osFiles = listFiles(osDir);
  assert.ok(osFiles.length >= 10);

  for (const full of osFiles) {
    if (!full.endsWith('.tsx') && !full.endsWith('.ts')) continue;
    const src = readFileSync(full, 'utf8');
    assert.doesNotMatch(src, /size=["']small["']/, full);
    assert.doesNotMatch(src, /fontWeight\s*:\s*['"]?(500|600|700|800|900|bold)/i, full);
    assert.doesNotMatch(src, /<(b|strong)\b/i, full);
    assert.doesNotMatch(src, /\u2014/, full);
  }

  const appSrc = readFileSync(path.join(webRoot, 'src/App.tsx'), 'utf8');
  const mainSrc = readFileSync(path.join(webRoot, 'src/main.tsx'), 'utf8');
  const menuSrc = readFileSync(path.join(webRoot, 'src/data/menuData.tsx'), 'utf8');
  const iconsSrc = readFileSync(path.join(webRoot, 'src/os/osIcons.tsx'), 'utf8');
  const wpSrc = readFileSync(path.join(webRoot, 'src/os/osWallpapers.ts'), 'utf8');

  assert.match(appSrc, /OsDesktopShell/);
  assert.match(appSrc, /OsFilesApp/);
  assert.match(appSrc, /OsChatApp/);
  assert.doesNotMatch(appSrc, /modules\/chat/);
  assert.equal(existsSync(path.join(webRoot, 'src/modules/chat')), false, 'Old chat module directory must stay deleted');
  const chatAppSrc = readFileSync(path.join(webRoot, 'src/os/apps/OsChatApp.tsx'), 'utf8');
  assert.match(chatAppSrc, /https:\/\/chat\.kiyo\.vn/);
  assert.match(mainSrc, /\.\/os\/os\.css/);
  assert.match(menuSrc, /title:\s*'Tệp tin'/);

  // Every static asset referenced by osIcons & osWallpapers must exist in public/
  const publicDir = path.join(webRoot, 'public');
  const assetMatches = [
    ...[...iconsSrc.matchAll(/\/os-icons\/[a-z0-9._-]+\.(png|svg)/gi)].map((m) => m[0]),
    ...[...wpSrc.matchAll(/\/os-wallpapers\/[a-z0-9._-]+\.(jpg|png|webp)/gi)].map((m) => m[0]),
  ];
  assert.ok(assetMatches.length >= 40);
  for (const rel of new Set(assetMatches)) {
    const buf = readFileSync(path.join(publicDir, rel.replace(/^\//, '')));
    assert.ok(buf.length > 100, `Missing or empty OS asset: ${rel}`);
  }
});
