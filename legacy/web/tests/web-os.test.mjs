import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OS_WALLPAPER_PRESETS, OS_ACCENT_PRESETS, getWallpaperPreset } from '../src/os/osWallpapers.ts';
import {
  DEFAULT_OS_PREFERENCES,
  computeInitialWindowRect,
  resolveOsLayout,
  useOsStore,
} from '../src/os/osStore.ts';
import {
  evaluateCellDisplayValue,
  inferOfficeDocKind,
  colIndexToLabel,
} from '../src/os/office/officeFormula.ts';
import {
  downloadFile,
  generateMultiSheetXlsxBlob,
  registerExportInterceptor,
} from '../src/utils/fileExporter.ts';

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

test('OS defaults to classic mode with KIYOVN #009688 accent and 8 curated wallpapers', () => {
  assert.equal(DEFAULT_OS_PREFERENCES.shellMode, 'classic');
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

test('Changing viewport never replaces a running desktop or mobile application', () => {
  const os = useOsStore.getState;
  os().closeAllWindows();
  const layout = (narrow) => resolveOsLayout(narrow, false, os().windows.length > 0);
  assert.equal(layout(true), 'mobile');
  const id = os().openApp(mockFinanceApp);
  const original = os().windows[0];
  assert.equal(layout(false), 'desktop');
  assert.equal(layout(true), 'compact');
  assert.equal(layout(false), 'desktop');
  assert.equal(os().windows[0], original);
  os().minimizeWindow(id);
  assert.equal(layout(true), 'compact');
  os().closeWindow(id);
  assert.equal(layout(true), 'mobile');
  assert.equal(resolveOsLayout(false, true, false), 'mobile');
  assert.equal(layout(false), 'desktop');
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
  assert.match(appSrc, /OsOfficeApp/);
  assert.match(appSrc, /OsBrowserApp/);
  assert.match(appSrc, /ExportToOfficeModal/);
  assert.doesNotMatch(appSrc, /modules\/chat/);
  assert.equal(existsSync(path.join(webRoot, 'src/modules/chat')), false, 'Old chat module directory must stay deleted');
  const chatAppSrc = readFileSync(path.join(webRoot, 'src/os/apps/OsChatApp.tsx'), 'utf8');
  assert.match(chatAppSrc, /https:\/\/chat\.kiyo\.vn/);
  const appsSrc = readFileSync(path.join(webRoot, 'src/os/osApps.ts'), 'utf8');
  assert.match(appsSrc, /id:\s*'office'/);
  assert.match(appsSrc, /id:\s*'word'/);
  assert.match(appsSrc, /id:\s*'excel'/);
  assert.match(appsSrc, /id:\s*'slides'/);
  assert.match(appsSrc, /id:\s*'browser'/);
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

test('KIYOVN Office formula engine, XLSX builder and global export interceptor work reliably', async () => {
  assert.equal(inferOfficeDocKind('tong_hop.xlsx'), 'excel');
  assert.equal(inferOfficeDocKind('ke_hoach.pptx'), 'slides');
  assert.equal(inferOfficeDocKind('cong_van.docx'), 'word');
  assert.equal(inferOfficeDocKind('hoa_don.pdf'), 'pdf');
  assert.equal(colIndexToLabel(0), 'A');
  assert.equal(colIndexToLabel(25), 'Z');
  assert.equal(colIndexToLabel(26), 'AA');

  const grid = [
    ['Hạng mục', 'SL', 'Đơn giá', 'Thành tiền'],
    ['A', '2', '150000', '=B2*C2'],
    ['B', '3', '200000', '=B3*C3'],
    ['Tổng', '=SUM(B2:B3)', '=AVERAGE(C2:C3)', '=SUM(D2:D3)'],
    ['Kiểm tra', '=IF(D4>500000,"Đạt","Chưa đạt")', '=MIN(B2:B3)', '=MAX(C2:C3)'],
  ];
  assert.equal(evaluateCellDisplayValue('=B2*C2', grid), '300000');
  assert.equal(evaluateCellDisplayValue('=SUM(D2:D3)', grid), '900000');
  assert.equal(evaluateCellDisplayValue('=AVERAGE(C2:C3)', grid), '175000');
  assert.equal(evaluateCellDisplayValue('=IF(D4>500000,"Đạt","Chưa đạt")', grid), 'Đạt');
  assert.equal(evaluateCellDisplayValue('=MIN(B2:B3)', grid), '2');
  assert.equal(evaluateCellDisplayValue('=MAX(C2:C3)', grid), '200000');

  const multiXlsx = generateMultiSheetXlsxBlob([
    { name: 'TongHop', rows: [['STT', 'So tien'], [1, 500000]] },
    { name: 'ChiTiet', rows: [['Ma', 'Ten'], ['A1', 'San pham']] },
  ]);
  const xlsxBytes = new Uint8Array(await multiXlsx.arrayBuffer());
  assert.equal(xlsxBytes[0], 0x50); // 'P'
  assert.equal(xlsxBytes[1], 0x4b); // 'K' (ZIP magic)

  // Verify global Export -> Choose Folder -> Office interceptor catches downloadFile()
  let intercepted = null;
  registerExportInterceptor((payload) => {
    intercepted = payload;
    return true;
  });
  try {
    downloadFile('bao_cao_thu_chi.csv', 'STT,Noi dung,So tien\n1,Thu,100000');
    assert.ok(intercepted);
    assert.equal(intercepted.filename, 'bao_cao_thu_chi.csv');
    assert.ok(intercepted.blob.size > 10);
  } finally {
    registerExportInterceptor(null);
  }
});

test('100% of Office document types run official GenOffice with AI auto-open disabled and KIYOVN AI theme', () => {
  assert.equal(existsSync(path.join(webRoot, 'src/os/office/OfficeSlidesEditor.tsx')), false);
  assert.equal(existsSync(path.join(webRoot, 'src/os/office/OfficeAiSidePanel.tsx')), false);

  const officeAppSrc = readFileSync(path.join(webRoot, 'src/os/office/OsOfficeApp.tsx'), 'utf8');
  const hostSrc = readFileSync(path.join(webRoot, 'src/os/office/genOfficeHost.ts'), 'utf8');
  const bridgeSrc = readFileSync(path.join(webRoot, 'public/genoffice/bridge.js'), 'utf8');
  const themeCss = readFileSync(path.join(webRoot, 'public/genoffice/kiyovn-theme.css'), 'utf8');
  const rpcMap = JSON.parse(readFileSync(path.join(webRoot, 'public/genoffice/slides-rpc-map.json'), 'utf8'));

  assert.match(officeAppSrc, /case 'slides':\s*return 'slides'/);
  assert.match(hostSrc, /\/genoffice\/slides\/session/);
  assert.match(hostSrc, /aiAgentApi\.listConnections/);
  assert.match(bridgeSrc, /openInNewDocs:\s*false/);
  assert.match(bridgeSrc, /loggedIn:\s*false/);
  assert.match(themeCss, /#009688/);
  assert.ok(Object.keys(rpcMap).length >= 200, 'Expected full GenOffice Slides RPC map');
});
