#!/usr/bin/env node
/**
 * Build and patch official genspark-ai/genoffice web renderer bundles
 * into legacy/web/public/genoffice/{docs,sheets,pdf,markdown,html,whiteboard,slides}.
 *
 * Usage:
 *   node scripts/build-genoffice-web.mjs
 *   GENOFFICE_DIST=/path/to/prebuilt-genoffice-dist node scripts/build-genoffice-web.mjs
 *   GENOFFICE_SRC=/path/to/genoffice-repo node scripts/build-genoffice-web.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const PUBLIC_GENOFFICE_DIR = path.join(REPO_ROOT, 'legacy', 'web', 'public', 'genoffice');

const GENOFFICE_REPO_URL = 'https://github.com/genspark-ai/genoffice.git';
const APPS = ['docs', 'sheets', 'pdf', 'markdown', 'html', 'whiteboard'];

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

  // 2. Inject synchronous KIYOVN Web Bridge BEFORE the module bundle loads
  const bridgeTag = `<script src="/genoffice/bridge.js" data-genoffice-app="${appName}"></script>`;
  if (!html.includes('/genoffice/bridge.js')) {
    html = html.replace(
      /<script\s+type=["']module["']/i,
      `${bridgeTag}\n    <script type="module"`,
    );
  }

  fs.writeFileSync(indexHtmlPath, html, 'utf8');
}

function buildFromSource(srcDir) {
  console.log(`[genoffice] Building apps from source: ${srcDir}`);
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
    patchIndexHtml(path.join(outDir, 'index.html'), app);
  }
}

function main() {
  fs.mkdirSync(PUBLIC_GENOFFICE_DIR, { recursive: true });

  const prebuiltDist = process.env.GENOFFICE_DIST;
  if (prebuiltDist && fs.existsSync(prebuiltDist)) {
    console.log(`[genoffice] Syncing prebuilt bundles from ${prebuiltDist}`);
    for (const app of APPS) {
      const srcApp = path.join(prebuiltDist, app);
      const destApp = path.join(PUBLIC_GENOFFICE_DIR, app);
      if (!fs.existsSync(srcApp)) {
        throw new Error(`Missing prebuilt GenOffice app directory: ${srcApp}`);
      }
      copyDirRecursive(srcApp, destApp);
      patchIndexHtml(path.join(destApp, 'index.html'), app);
      console.log(`[genoffice] Ready: ${app}`);
    }
    return;
  }

  let srcDir = process.env.GENOFFICE_SRC;
  if (!srcDir) {
    srcDir = path.join('/tmp', 'kiyovn-genoffice-src');
    if (!fs.existsSync(path.join(srcDir, 'package.json'))) {
      console.log(`[genoffice] Cloning ${GENOFFICE_REPO_URL} into ${srcDir}`);
      fs.rmSync(srcDir, { recursive: true, force: true });
      execSync(`git clone --depth 1 ${GENOFFICE_REPO_URL} "${srcDir}"`, { stdio: 'inherit' });
    }
  }
  buildFromSource(srcDir);
}

main();
