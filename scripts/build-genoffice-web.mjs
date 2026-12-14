#!/usr/bin/env node
/**
 * Build and patch official genspark-ai/genoffice web renderer bundles
 * (docs, sheets, pdf, markdown, html, whiteboard, slides) into
 * legacy/web/public/genoffice/<app>/ and build the pure-Node Slides engine
 * into legacy/api/genoffice-slides-runtime/.
 *
 * Usage:
 *   GENOFFICE_SRC=/path/to/genoffice GENOFFICE_DIST=/path/to/dist node scripts/build-genoffice-web.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const PUBLIC_GENOFFICE_DIR = path.join(REPO_ROOT, 'legacy', 'web', 'public', 'genoffice');
const API_SLIDES_RUNTIME_DIR = path.join(REPO_ROOT, 'legacy', 'api', 'genoffice-slides-runtime');

const GENOFFICE_REPO_URL = 'https://github.com/genspark-ai/genoffice.git';
const APPS = ['docs', 'sheets', 'pdf', 'markdown', 'html', 'whiteboard', 'slides'];

const APP_TITLES = {
  docs: 'KIYOVN Office - Word',
  sheets: 'KIYOVN Office - Excel',
  pdf: 'KIYOVN Office - PDF',
  markdown: 'KIYOVN Office - Markdown',
  html: 'KIYOVN Office - HTML',
  whiteboard: 'KIYOVN Office - Bảng trắng',
  slides: 'KIYOVN Office - PowerPoint',
};

const BROWSER_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: data: about:",
  "connect-src 'self' blob: data: https: http:",
].join('; ');

function copyDirRecursive(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Rebrand visible "Genspark" / "Genspark AI" / "GenOffice" display text in
 * built JS chunks to "KIYOVN AI" / "KIYOVN Office" while preserving all
 * internal protocol schemes (genoffice-slide-media:, genoffice-docx-media:,
 * genoffice-whiteboard format IDs, and lowercase provider IDs).
 */
function rebrandBuiltAssets(appOutDir) {
  const assetsDir = path.join(appOutDir, 'assets');
  if (!fs.existsSync(assetsDir)) return;
  for (const name of fs.readdirSync(assetsDir)) {
    if (!name.endsWith('.js') && !name.endsWith('.mjs')) continue;
    const full = path.join(assetsDir, name);
    const orig = fs.readFileSync(full, 'utf8');
    if (!orig.includes('Genspark') && !orig.includes('GenOffice')) continue;

    let patched = orig
      .replace(/Genspark AI/g, 'KIYOVN AI')
      .replace(/Tài khoản Genspark/g, 'Tài khoản KIYOVN AI')
      .replace(/Đăng nhập vào Genspark/g, 'Đăng nhập KIYOVN AI')
      .replace(/Đăng nhập Genspark/g, 'Đăng nhập KIYOVN AI')
      .replace(/tài khoản Genspark/g, 'tài khoản KIYOVN AI')
      .replace(/Genspark có thể/g, 'KIYOVN AI có thể')
      .replace(/Genspark sẽ/g, 'KIYOVN AI sẽ')
      .replace(/Genspark đang/g, 'KIYOVN AI đang')
      .replace(/"Genspark"/g, '"KIYOVN AI"')
      .replace(/'Genspark'/g, "'KIYOVN AI'")
      .replace(/`Genspark`/g, '`KIYOVN AI`')
      .replace(/Genspark Account/g, 'KIYOVN AI Account')
      .replace(/Sign in to Genspark/g, 'Sign in to KIYOVN AI')
      .replace(/GenOffice Docs/g, 'KIYOVN Word')
      .replace(/GenOffice Sheets/g, 'KIYOVN Excel')
      .replace(/GenOffice Slides/g, 'KIYOVN PowerPoint')
      .replace(/GenOffice PDF/g, 'KIYOVN PDF')
      .replace(/GenOffice Markdown/g, 'KIYOVN Markdown')
      .replace(/GenOffice HTML/g, 'KIYOVN HTML')
      .replace(/GenOffice Whiteboard/g, 'KIYOVN Bảng trắng')
      .replace(/GenOffice/g, 'KIYOVN Office');

    if (patched !== orig) {
      fs.writeFileSync(full, patched, 'utf8');
    }
  }
}

function patchIndexHtml(indexHtmlPath, appName) {
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(`Missing index.html for GenOffice app "${appName}": ${indexHtmlPath}`);
  }
  let html = fs.readFileSync(indexHtmlPath, 'utf8');

  // 1. Replace strict Electron-only CSP with browser-compatible same-origin CSP
  if (/http-equiv=["']Content-Security-Policy["']/i.test(html)) {
    html = html.replace(
      /<meta\s+[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/i,
      `<meta http-equiv="Content-Security-Policy" content="${BROWSER_CSP}" />`,
    );
  } else {
    html = html.replace(
      /<head>/i,
      `<head>\n    <meta http-equiv="Content-Security-Policy" content="${BROWSER_CSP}" />`,
    );
  }

  // 2. Replace title with clean KIYOVN Office title
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${APP_TITLES[appName] || 'KIYOVN Office'}</title>`);

  // 3. Inject synchronous KIYOVN Web Bridge BEFORE the module bundle loads
  const bridgeTag = `<script src="/genoffice/bridge.js" data-genoffice-app="${appName}"></script>`;
  if (!html.includes('/genoffice/bridge.js')) {
    html = html.replace(
      /<script\s+type=["']module["']/i,
      `${bridgeTag}\n    <script type="module"`,
    );
  }

  // 4. Inject KIYOVN visual harmonization stylesheet AFTER the app stylesheet
  const themeTag = `<link rel="stylesheet" href="/genoffice/kiyovn-theme.css" />`;
  if (!html.includes('/genoffice/kiyovn-theme.css')) {
    html = html.replace(/<\/head>/i, `    ${themeTag}\n  </head>`);
  }

  fs.writeFileSync(indexHtmlPath, html, 'utf8');
}

/**
 * Parse apps/slides/src/preload/index.ts with TypeScript AST to extract the
 * exact 100%-accurate slidesApi method -> IPC channel table.
 */
function generateSlidesRpcMap(srcDir) {
  const preloadPath = path.join(srcDir, 'apps', 'slides', 'src', 'preload', 'index.ts');
  if (!fs.existsSync(preloadPath)) return;

  const req = createRequire(path.join(REPO_ROOT, 'legacy', 'web', 'package.json'));
  const ts = req('typescript');
  const sourceText = fs.readFileSync(preloadPath, 'utf8');
  const sf = ts.createSourceFile(preloadPath, sourceText, ts.ScriptTarget.Latest, true);
  const rpcMap = {};

  function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'api' &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const prop of node.initializer.properties) {
        if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
        const methodName = prop.name.text;
        const text = prop.initializer.getText(sf);
        const invokeMatch = text.match(/ipcRenderer\.(invoke|send)\(\s*['"]([^'"]+)['"]/);
        if (invokeMatch && invokeMatch[2].startsWith('slides:')) {
          rpcMap[methodName] = { mode: invokeMatch[1], channel: invokeMatch[2] };
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  const outPath = path.join(PUBLIC_GENOFFICE_DIR, 'slides-rpc-map.json');
  fs.writeFileSync(outPath, JSON.stringify(rpcMap, null, 2) + '\n', 'utf8');
  console.log(`[genoffice] Generated slides-rpc-map.json (${Object.keys(rpcMap).length} methods)`);
}

/**
 * Bundle apps/slides/src/main/slides-main.ts into a pure-Node ESM runtime
 * (legacy/api/genoffice-slides-runtime/slides-engine-node.mjs) with a clean
 * in-process Electron IPC shim so KIYOVN API can serve all 260+ real GenOffice
 * Slides engine commands over HTTP.
 */
async function buildSlidesNodeRuntime(srcDir) {
  const slidesMainPath = path.join(srcDir, 'apps', 'slides', 'src', 'main', 'slides-main.ts');
  if (!fs.existsSync(slidesMainPath)) {
    throw new Error(`Missing slides-main.ts in ${srcDir}`);
  }

  fs.rmSync(API_SLIDES_RUNTIME_DIR, { recursive: true, force: true });
  fs.mkdirSync(API_SLIDES_RUNTIME_DIR, { recursive: true });

  const shimPath = path.join(API_SLIDES_RUNTIME_DIR, '_electron-shim.mjs');
  const entryPath = path.join(API_SLIDES_RUNTIME_DIR, '_entry.ts');

  fs.writeFileSync(
    shimPath,
    `import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const dataDir = path.join(os.tmpdir(), 'kiyovn-genoffice-slides-data');
fs.mkdirSync(dataDir, { recursive: true });

export const __ipcHandlers = new Map();
export const __ipcListeners = new Map();
export const __protocolHandlers = new Map();

export const ipcMain = {
  handle(channel, listener) {
    __ipcHandlers.set(channel, listener);
  },
  handleOnce(channel, listener) {
    __ipcHandlers.set(channel, listener);
  },
  removeHandler(channel) {
    __ipcHandlers.delete(channel);
  },
  on(channel, listener) {
    if (!__ipcListeners.has(channel)) __ipcListeners.set(channel, []);
    __ipcListeners.get(channel).push(listener);
  },
  removeListener(channel, listener) {
    const arr = __ipcListeners.get(channel);
    if (!arr) return;
    const i = arr.indexOf(listener);
    if (i >= 0) arr.splice(i, 1);
  },
};

export const app = {
  getPath(name) {
    const dir = path.join(dataDir, String(name || 'userData'));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  },
  getName: () => 'KIYOVN Office Slides',
  getVersion: () => '1.0.0',
  getLocale: () => 'vi-VN',
  isPackaged: true,
  whenReady: () => Promise.resolve(),
  on: () => {},
  once: () => {},
  quit: () => {},
  getAppMetrics: () => [],
  getGPUFeatureStatus: () => ({}),
};

export const BrowserWindow = {
  getAllWindows: () => [],
  getFocusedWindow: () => null,
  fromWebContents: () => null,
};
export const WebContentsView = class {};
export const webContents = {
  fromId: () => null,
  getAllWebContents: () => [],
};
export const dialog = {
  showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  showSaveDialog: async () => ({ canceled: true }),
  showMessageBox: async () => ({ response: 0 }),
};
export const clipboard = {
  readText: () => '',
  writeText: () => {},
  availableFormats: () => [],
  readBuffer: () => Buffer.alloc(0),
  writeBuffer: () => {},
  readImage: () => ({
    isEmpty: () => true,
    toPNG: () => Buffer.alloc(0),
    getSize: () => ({ width: 0, height: 0 }),
  }),
  writeImage: () => {},
  clear: () => {},
};
export const nativeImage = {
  createEmpty: () => ({
    isEmpty: () => true,
    toPNG: () => Buffer.alloc(0),
    toJPEG: () => Buffer.alloc(0),
    getSize: () => ({ width: 0, height: 0 }),
  }),
  createFromBuffer: () => ({
    isEmpty: () => true,
    toPNG: () => Buffer.alloc(0),
    toJPEG: () => Buffer.alloc(0),
    getSize: () => ({ width: 0, height: 0 }),
  }),
  createFromDataURL: () => ({
    isEmpty: () => true,
    toPNG: () => Buffer.alloc(0),
    toJPEG: () => Buffer.alloc(0),
    getSize: () => ({ width: 0, height: 0 }),
  }),
  createFromPath: () => ({
    isEmpty: () => true,
    toPNG: () => Buffer.alloc(0),
    toJPEG: () => Buffer.alloc(0),
    getSize: () => ({ width: 0, height: 0 }),
  }),
};
export const shell = { openExternal: async () => {}, openPath: async () => '' };
export const Menu = {
  buildFromTemplate: () => ({}),
  setApplicationMenu: () => {},
  getApplicationMenu: () => null,
};
export const desktopCapturer = { getSources: async () => [] };
export const systemPreferences = {
  getMediaAccessStatus: () => 'denied',
  askForMediaAccess: async () => false,
};
export const session = {
  defaultSession: {
    setDisplayMediaRequestHandler: () => {},
    protocol: {
      handle(scheme, fn) {
        __protocolHandlers.set(scheme, fn);
      },
    },
  },
};
export const protocol = {
  handle(scheme, fn) {
    __protocolHandlers.set(scheme, fn);
  },
  registerSchemesAsPrivileged: () => {},
};
export const net = { fetch: globalThis.fetch };
export const screen = {
  getPrimaryDisplay: () => ({ workAreaSize: { width: 1440, height: 900 }, scaleFactor: 1 }),
};
export const ipcRenderer = {};
export const webUtils = {};
export const contextBridge = {};

export default {
  ipcMain,
  app,
  BrowserWindow,
  WebContentsView,
  webContents,
  dialog,
  clipboard,
  nativeImage,
  shell,
  Menu,
  desktopCapturer,
  systemPreferences,
  session,
  protocol,
  net,
  screen,
  ipcRenderer,
  webUtils,
  contextBridge,
  __ipcHandlers,
  __ipcListeners,
  __protocolHandlers,
};
`,
    'utf8',
  );

  fs.writeFileSync(
    entryPath,
    `import { __ipcHandlers, __ipcListeners, __protocolHandlers } from 'electron';
import { registerSlidesIpc, saveSessionDeckTo } from ${JSON.stringify(slidesMainPath)};
registerSlidesIpc();
export { __ipcHandlers, __ipcListeners, __protocolHandlers, saveSessionDeckTo };
`,
    'utf8',
  );

  const req = createRequire(path.join(srcDir, 'package.json'));
  const esbuild = req('esbuild');

  function resolveSpec(spec, resolveDir) {
    if (spec.startsWith('.') || spec.startsWith('/')) return path.resolve(resolveDir, spec);
    if (spec.startsWith('@genoffice/ui/')) {
      const rel = spec.slice('@genoffice/ui/'.length);
      const p1 = path.join(srcDir, 'packages', 'ui', 'src', rel);
      return fs.existsSync(p1) ? p1 : path.join(srcDir, 'packages', 'ui', rel);
    }
    return req.resolve(spec, { paths: [resolveDir, srcDir] });
  }

  const viteQueryPlugin = {
    name: 'vite-query',
    setup(build) {
      build.onResolve({ filter: /\?raw$/ }, (args) => ({
        path: resolveSpec(args.path.replace(/\?raw$/, ''), args.resolveDir),
        namespace: 'raw-text',
      }));
      build.onLoad({ filter: /.*/, namespace: 'raw-text' }, (args) => ({
        contents: fs.readFileSync(args.path, 'utf8'),
        loader: 'text',
      }));
      build.onResolve({ filter: /\?asset$/ }, (args) => ({
        path: resolveSpec(args.path.replace(/\?asset$/, ''), args.resolveDir),
        namespace: 'asset-path',
      }));
      build.onLoad({ filter: /.*/, namespace: 'asset-path' }, (args) => {
        const base = path.basename(args.path);
        fs.copyFileSync(args.path, path.join(API_SLIDES_RUNTIME_DIR, base));
        return {
          contents: `const path = require("node:path"); module.exports = path.join(__dirname, ${JSON.stringify(base)});`,
          loader: 'js',
        };
      });
    },
  };

  await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    minify: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: path.join(API_SLIDES_RUNTIME_DIR, 'slides-engine-node.cjs'),
    alias: { electron: shimPath },
    plugins: [viteQueryPlugin],
  });

  fs.rmSync(shimPath, { force: true });
  fs.rmSync(entryPath, { force: true });
  const sizeMb = (
    fs.statSync(path.join(API_SLIDES_RUNTIME_DIR, 'slides-engine-node.cjs')).size /
    (1024 * 1024)
  ).toFixed(2);
  console.log(`[genoffice] Built Slides Node runtime (${sizeMb} MB)`);
}

function buildRenderersFromSource(srcDir) {
  console.log(`[genoffice] Building web apps from source: ${srcDir}`);
  if (!fs.existsSync(path.join(srcDir, 'node_modules'))) {
    execSync('npm install --ignore-scripts --no-audit --no-fund', {
      cwd: srcDir,
      stdio: 'inherit',
    });
  }
  const viteBin = path.join(srcDir, 'node_modules', '.bin', 'vite');
  for (const app of APPS) {
    const appDir = path.join(srcDir, 'apps', app);
    const outDir = path.join(PUBLIC_GENOFFICE_DIR, app);
    console.log(`[genoffice] Building ${app} -> ${outDir}`);
    execSync(
      `"${viteBin}" build --config vite.renderer.config.ts --base ./ --outDir "${outDir}"`,
      {
        cwd: appDir,
        stdio: 'inherit',
        env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=4096' },
      },
    );
    rebrandBuiltAssets(outDir);
    patchIndexHtml(path.join(outDir, 'index.html'), app);
  }
}

async function main() {
  fs.mkdirSync(PUBLIC_GENOFFICE_DIR, { recursive: true });

  let srcDir = process.env.GENOFFICE_SRC;
  const prebuiltDist = process.env.GENOFFICE_DIST;

  if (!srcDir && (!prebuiltDist || !fs.existsSync(prebuiltDist))) {
    srcDir = path.join('/tmp', 'kiyovn-genoffice-src');
    if (!fs.existsSync(path.join(srcDir, 'package.json'))) {
      console.log(`[genoffice] Cloning ${GENOFFICE_REPO_URL} into ${srcDir}`);
      fs.rmSync(srcDir, { recursive: true, force: true });
      execSync(`git clone --depth 1 ${GENOFFICE_REPO_URL} "${srcDir}"`, { stdio: 'inherit' });
    }
  }

  if (prebuiltDist && fs.existsSync(prebuiltDist)) {
    console.log(`[genoffice] Syncing prebuilt bundles from ${prebuiltDist}`);
    for (const app of APPS) {
      const srcApp = path.join(prebuiltDist, app);
      const destApp = path.join(PUBLIC_GENOFFICE_DIR, app);
      if (!fs.existsSync(srcApp)) {
        throw new Error(`Missing prebuilt GenOffice app directory: ${srcApp}`);
      }
      copyDirRecursive(srcApp, destApp);
      rebrandBuiltAssets(destApp);
      patchIndexHtml(path.join(destApp, 'index.html'), app);
      console.log(`[genoffice] Ready: ${app}`);
    }
  } else {
    buildRenderersFromSource(srcDir);
  }

  if (srcDir && fs.existsSync(srcDir)) {
    generateSlidesRpcMap(srcDir);
    await buildSlidesNodeRuntime(srcDir);
  }
}

main().catch((err) => {
  console.error('[genoffice] Build failed:', err);
  process.exit(1);
});
