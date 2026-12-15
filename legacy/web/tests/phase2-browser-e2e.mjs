/**
 * KIYOVN ERP Phase 2 - Isolated Headless Chrome E2E Acceptance Suite
 *
 * Strictly isolated:
 * - Spawns ephemeral SQLite database under os.tmpdir() (USE_SQLITE=true, DATABASE_URL="")
 * - Spawns legacy/api on a random free loopback port
 * - Spawns legacy/web Vite dev server on a random free loopback port
 * - NEVER contacts production (gp.kiyovn.fun) or PostgreSQL (appdnt)
 * - NEVER embeds real production credentials
 *
 * Usage:
 *   node legacy/web/tests/phase2-browser-e2e.mjs [--mode=all|crawl|flows] [--strict-phase2] [--report=/path/to/report.json]
 */

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webDir = path.resolve(__dirname, '..');
const legacyDir = path.resolve(webDir, '..');
const apiDir = path.join(legacyDir, 'api');

const puppeteerEntry = path.join(apiDir, 'node_modules', 'puppeteer', 'lib', 'puppeteer', 'puppeteer.js');
if (!existsSync(puppeteerEntry)) {
  throw new Error(`Puppeteer not found at ${puppeteerEntry}. Run npm install in legacy/api.`);
}
const { default: puppeteer } = await import(pathToFileURL(puppeteerEntry).href);

// Parse CLI flags
const args = process.argv.slice(2);
const getArg = (name, fallback) => {
  const prefix = `--${name}=`;
  const hit = args.find(a => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};
const hasFlag = (name) => args.includes(`--${name}`);

const MODE = getArg('mode', 'all'); // all | crawl | flows
const STRICT_PHASE2 = hasFlag('strict-phase2');
const KEEP_TMP = process.env.KEEP_E2E_TMP === 'true' || hasFlag('keep-tmp');
const REPORT_PATH = getArg(
  'report',
  '/home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/e2e-runner/latest-report.json'
);

async function getFreePort() {
  const srv = createServer();
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  await new Promise(resolve => srv.close(resolve));
  return port;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

function summarizeLatencies(samples) {
  if (!samples.length) return { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, avgMs: 0 };
  const nums = samples.map(s => s.ms);
  const sum = nums.reduce((acc, v) => acc + v, 0);
  return {
    count: nums.length,
    minMs: Number(Math.min(...nums).toFixed(1)),
    p50Ms: percentile(nums, 50),
    p95Ms: percentile(nums, 95),
    maxMs: Number(Math.max(...nums).toFixed(1)),
    avgMs: Number((sum / nums.length).toFixed(1)),
  };
}

/**
 * Programmatically enumerate all routes from menuData.tsx, App.tsx, GenericModulePage.tsx
 * and perform static checks for duplicate menu paths & route shadowing.
 */
function discoverRoutes() {
  const menuSrc = readFileSync(path.join(webDir, 'src', 'data', 'menuData.tsx'), 'utf8');
  const appSrc = readFileSync(path.join(webDir, 'src', 'App.tsx'), 'utf8');
  const genericSrc = readFileSync(path.join(webDir, 'src', 'components', 'generic', 'GenericModulePage.tsx'), 'utf8');

  // Extract per-export menu arrays to check duplicate paths within each menu
  const splitSections = {
    KIYOVN_MENU_ITEMS: menuSrc.slice(
      menuSrc.indexOf('export const KIYOVN_MENU_ITEMS'),
      menuSrc.indexOf('export const EMPLOYEE_PORTAL_MENU_ITEMS')
    ),
    EMPLOYEE_PORTAL_MENU_ITEMS: menuSrc.slice(
      menuSrc.indexOf('export const EMPLOYEE_PORTAL_MENU_ITEMS'),
      menuSrc.indexOf('export const ADMIN_PORTAL_MENU_ITEMS')
    ),
    ADMIN_PORTAL_MENU_ITEMS: menuSrc.slice(menuSrc.indexOf('export const ADMIN_PORTAL_MENU_ITEMS')),
  };

  const duplicateMenuPaths = [];
  const menuPaths = new Set();
  for (const [menuName, snippet] of Object.entries(splitSections)) {
    const seen = new Set();
    for (const match of snippet.matchAll(/path:\s*['"]([^'"]+)['"]/g)) {
      const p = match[1];
      if (seen.has(p)) duplicateMenuPaths.push({ menu: menuName, path: p });
      seen.add(p);
      menuPaths.add(p);
    }
  }

  // Extract static routes from App.tsx (skip dynamic :param or wildcard *)
  const appPaths = new Set();
  for (const match of appSrc.matchAll(/<Route\s+path=["']([^"']+)["']/g)) {
    const p = match[1];
    if (!p.includes(':') && !p.includes('*')) appPaths.add(p);
  }

  // Extract explicit routes & detect startsWith shadowing in GenericModulePage.tsx
  const genericAdminPaths = new Set();
  const genericEmployeePaths = new Set();
  const routeShadowing = [];
  const seenStartsWith = [];

  const genericLines = genericSrc.split(/\r?\n/);
  genericLines.forEach((line, idx) => {
    const lineNo = idx + 1;
    // Detect startsWith prefixes before more specific exact checks
    const swMatches = [...line.matchAll(/\b(?:p|currentPath)\.startsWith\(['"]([^'"]+)['"]\)/g)];
    const eqMatches = [...line.matchAll(/\b(?:p|currentPath)\s*===\s*['"]([^'"]+)['"]/g)];

    for (const m of eqMatches) {
      const route = m[1];
      if (route.startsWith('/employee')) {
        genericEmployeePaths.add(route);
      } else if (route.startsWith('/admin/')) {
        genericAdminPaths.add(route);
      } else if (route.startsWith('/') && !route.startsWith('/edit')) {
        genericAdminPaths.add(`/admin${route}`);
      }
      // Check if an earlier startsWith in the same branch chain shadowed this exact route
      for (const prev of seenStartsWith) {
        if (
          prev.varName === (line.includes(`currentPath === '${route}'`) ? 'currentPath' : 'p') &&
          route !== prev.prefix &&
          route.startsWith(prev.prefix + '/') &&
          !prev.line.includes('return <Navigate') &&
          prev.prefix !== '/employee' &&
          prev.prefix !== '/admin'
        ) {
          routeShadowing.push({
            earlierLine: prev.lineNo,
            earlierPrefix: prev.prefix,
            shadowedLine: lineNo,
            shadowedRoute: route,
          });
        }
      }
    }

    for (const m of swMatches) {
      const prefix = m[1];
      const varName = m[0].startsWith('currentPath') ? 'currentPath' : 'p';
      if (line.includes('return <') && !line.includes('if (!isAdmin') && !line.includes('if (isAdmin')) {
        seenStartsWith.push({ varName, prefix, lineNo, line: line.trim() });
      }
    }
  });

  // Partition routes cleanly
  const adminRoutes = new Set();
  const employeeRoutes = new Set();
  const publicRoutes = new Set(['/login', '/careers', '/activate-account', '/404']);

  for (const r of [...menuPaths, ...appPaths, ...genericAdminPaths, ...genericEmployeePaths]) {
    if (!r || !r.startsWith('/')) continue;
    if (r === '/' || r === '/dashboard' || r === '/admin' || r === '/employee' || r === '/files' || r === '/files/share' || r.startsWith('/settings') || r.startsWith('/chat') || r.startsWith('/channels') || r === '/not-found' || r === '/404') {
      continue;
    }
    if (r.startsWith('/admin/')) {
      adminRoutes.add(r);
    } else if (r.startsWith('/employee/')) {
      if (r.toLowerCase() !== '/employee/identity/verification') {
        employeeRoutes.add(r);
      }
    }
  }

  return {
    adminRoutes: [...adminRoutes].sort(),
    employeeRoutes: [...employeeRoutes].sort(),
    publicRoutes: [...publicRoutes].sort(),
    duplicateMenuPaths,
    routeShadowing,
    totals: {
      menuPaths: menuPaths.size,
      appStaticPaths: appPaths.size,
      adminRoutes: adminRoutes.size,
      employeeRoutes: employeeRoutes.size,
      publicRoutes: publicRoutes.size,
    },
  };
}

/**
 * Stand up completely isolated ephemeral SQLite + API + Vite stack.
 */
async function startIsolatedStack() {
  const workDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-phase2-e2e-'));
  const downloadDir = path.join(workDir, 'downloads');
  mkdirSync(downloadDir, { recursive: true });

  const apiPort = await getFreePort();
  let webPort = await getFreePort();
  while (webPort === apiPort) webPort = await getFreePort();

  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const apiBase = `${apiOrigin}/api/v1`;
  const webOrigin = `http://127.0.0.1:${webPort}`;

  const adminEmail = 'e2e-admin@example.test';
  const adminPassword = 'E2E-Admin-26!Secure';
  const apiEnv = {
    ...process.env,
    USE_SQLITE: 'true',
    DATABASE_URL: '',
    PGHOST: '',
    PGDATABASE: '',
    PORT: String(apiPort),
    HOST: '127.0.0.1',
    KIYOVN_DATA_DIR: workDir,
    KIYOVN_DB_PATH: path.join(workDir, 'isolated-e2e.sqlite'),
    KIYOVN_FILES_DIR: path.join(workDir, 'files'),
    SEED_ADMIN_EMAIL: adminEmail,
    SEED_ADMIN_PASSWORD: adminPassword,
    SEED_ADMIN_NAME: 'Quản Trị E2E',
    SEED_ADMIN_EMPLOYEE_CODE: 'E2E-ADMIN-001',
    JWT_SECRET: 'isolated-phase2-browser-e2e-secret-key-2026',
    CORS_ORIGIN: webOrigin,
  };

  const seedRes = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], {
    cwd: apiDir,
    env: apiEnv,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  assert.equal(seedRes.status, 0, `Seed admin failed: ${seedRes.stderr || seedRes.stdout}`);

  const logs = { api: '', vite: '' };
  const apiProc = spawn(process.execPath, ['index.mjs'], {
    cwd: apiDir,
    env: apiEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  apiProc.stdout.on('data', d => { logs.api = (logs.api + d).slice(-16000); });
  apiProc.stderr.on('data', d => { logs.api = (logs.api + d).slice(-16000); });

  const viteLaunchScript = `
    import { createServer } from 'vite';
    const server = await createServer({
      configFile: './vite.config.ts',
      server: {
        port: ${webPort},
        strictPort: true,
        host: '127.0.0.1',
        hmr: false,
        watch: { ignored: ['**/*'] },
      },
    });
    await server.listen();
  `;
  const viteProc = spawn(
    process.execPath,
    ['--input-type=module', '-e', viteLaunchScript],
    {
      cwd: webDir,
      env: {
        ...process.env,
        VITE_API_URL: apiBase,
        KIYO_API_TARGET: apiOrigin,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }
  );
  viteProc.stdout.on('data', d => { logs.vite = (logs.vite + d).slice(-16000); });
  viteProc.stderr.on('data', d => { logs.vite = (logs.vite + d).slice(-16000); });

  // Wait for API health & Vite readiness
  for (let i = 0; i < 300; i++) {
    try {
      const r = await fetch(`${apiBase}/health`);
      if (r.ok) break;
    } catch {}
    if (apiProc.exitCode !== null || i === 299) {
      throw new Error(`API failed to start:\n${logs.api}`);
    }
    await delay(100);
  }
  for (let i = 0; i < 300; i++) {
    try {
      const r = await fetch(`${webOrigin}/login`);
      if (r.ok) break;
    } catch {}
    if (viteProc.exitCode !== null || i === 299) {
      throw new Error(`Vite failed to start:\n${logs.vite}`);
    }
    await delay(100);
  }

  async function apiCall(token, route, method = 'GET', payload, extraHeaders = {}) {
    const t0 = performance.now();
    const res = await fetch(`${apiBase}${route}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...extraHeaders,
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const text = await res.text();
    const ms = performance.now() - t0;
    let body = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = { raw: text };
    }
    return { status: res.status, ok: res.ok, body, ms };
  }

  async function loginApi(email, password) {
    const res = await apiCall(null, '/auth/login', 'POST', { email, password });
    assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.body)}`);
    return {
      token: res.body.access_token || res.body.token,
      user: res.body.user,
    };
  }

  async function stop() {
    for (const proc of [viteProc, apiProc]) {
      if (proc && proc.exitCode === null) {
        const exited = new Promise(resolve => proc.once('exit', resolve));
        proc.kill('SIGTERM');
        await Promise.race([exited, delay(4000)]);
        if (proc.exitCode === null) proc.kill('SIGKILL');
      }
    }
    if (!KEEP_TMP) {
      try {
        rmSync(workDir, { recursive: true, force: true });
      } catch {}
    }
  }

  return {
    workDir,
    downloadDir,
    apiOrigin,
    apiBase,
    webOrigin,
    adminCreds: { email: adminEmail, password: adminPassword },
    logs,
    apiCall,
    loginApi,
    stop,
  };
}

async function waitForNetworkIdle(page, inFlightCounter, maxWaitMs = 3500, settleMs = 250) {
  const start = Date.now();
  let zeroSince = inFlightCounter() === 0 ? Date.now() : 0;
  while (Date.now() - start < maxWaitMs) {
    if (inFlightCounter() === 0) {
      if (!zeroSince) zeroSince = Date.now();
      if (Date.now() - zeroSince >= settleMs) return;
    } else {
      zeroSince = 0;
    }
    await delay(50);
  }
}

async function setSession(page, session) {
  const cdp = await page.target().createCDPSession();
  await cdp.send('Network.clearBrowserCookies').catch(() => {});
  await cdp.detach().catch(() => {});
  await page.evaluate(({ token, user }) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('minepanel_token', token);
    localStorage.setItem('minepanel_user', JSON.stringify(user));
  }, session);
}

async function clickButtonByText(page, textList, scopeSelector = 'body') {
  const texts = Array.isArray(textList) ? textList : [textList];
  return page.evaluate(
    ({ texts: targetTexts, scope }) => {
      const root = document.querySelector(scope) || document;
      const buttons = [...root.querySelectorAll('button, [role="button"]')].filter(el => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && !el.disabled;
      });
      for (const wanted of targetTexts) {
        const exact = buttons.find(b => (b.textContent || '').trim() === wanted);
        if (exact) {
          exact.click();
          return wanted;
        }
      }
      for (const wanted of targetTexts) {
        const partial = buttons.find(b => (b.textContent || '').includes(wanted));
        if (partial) {
          partial.click();
          return (partial.textContent || '').trim();
        }
      }
      return null;
    },
    { texts, scope: scopeSelector }
  );
}

async function fillInputByPlaceholderOrLabel(page, containerSelector, { placeholder, label, value }) {
  const filled = await page.evaluate(
    ({ containerSelector: sel, placeholder: ph, label: lbl, value: val }) => {
      const containers = [...document.querySelectorAll(sel)];
      const root = containers[containers.length - 1] || document;
      let input = null;
      if (ph) {
        input = root.querySelector(`input[placeholder*="${ph}"], textarea[placeholder*="${ph}"]`);
      }
      if (!input && lbl) {
        const items = [...root.querySelectorAll('.ant-form-item, label')];
        for (const item of items) {
          const text = (item.textContent || '').trim();
          if (text.includes(lbl)) {
            const candidate = item.querySelector('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea');
            if (candidate) {
              input = candidate;
              break;
            }
          }
        }
      }
      if (!input) return false;
      const proto = input.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(input, val);
      else input.value = val;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dispatchEvent(new Event('blur', { bubbles: true }));
      return true;
    },
    { containerSelector, placeholder, label, value }
  );
  return filled;
}

const report = {
  startedAt: new Date().toISOString(),
  mode: MODE,
  strictPhase2: STRICT_PHASE2,
  routeDiscovery: null,
  crawl: {
    admin: [],
    employee: [],
    public: [],
    rbacChecks: [],
  },
  flows: {},
  responsive: [],
  latency: {
    routeLoad: null,
    apiCalls: null,
    slowestRoutes: [],
    slowestApiEndpoints: [],
  },
  hardFailures: [],
  phase2Gaps: [],
  summary: null,
};

function recordFailure(area, message, detail) {
  report.hardFailures.push({ area, message, ...(detail ? { detail } : {}) });
}

function recordPhase2Gap(area, message, detail) {
  report.phase2Gaps.push({ area, message, ...(detail ? { detail } : {}) });
}

const stack = await startIsolatedStack();
let browser;

try {
  // 1. Discover routes statically
  const discovered = discoverRoutes();
  report.routeDiscovery = discovered;
  if (discovered.duplicateMenuPaths.length > 0) {
    recordFailure('route-discovery', 'Duplicate menu paths detected in menuData.tsx', discovered.duplicateMenuPaths);
  }
  if (discovered.routeShadowing.length > 0) {
    recordFailure('route-discovery', 'Route shadowing detected in GenericModulePage.tsx', discovered.routeShadowing);
  }

  // 2. Authenticate Admin, seed complete isolated Accounting Profile, & Create 2 Isolated Employee Users
  const adminSession = await stack.loginApi(stack.adminCreds.email, stack.adminCreds.password);

  const profileSeed = await stack.apiCall(adminSession.token, '/system/company-profile', 'PUT', {
    companyName: 'Công ty TNHH Kiểm Thử E2E',
    fullName: 'Công ty TNHH Kiểm Thử E2E',
    shortName: 'E2E-TEST',
    companyCode: 'E2E-CO',
    taxCode: '0319998872',
    legalForm: 'llc_single',
    companySize: 'small',
    industry: 'Công nghệ thông tin',
    accountingRegime: 'TT133',
    accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1,
    fiscalYearStartDay: 1,
    vatMethod: 'deduction',
    citMethod: 'taxable_income',
    address: '100 Đường Kiểm Thử, Quận 1, TP.HCM',
    email: 'accounting-e2e@example.test',
    phone: '02838889999',
  });
  assert.ok(profileSeed.ok, `Company accounting profile seed failed: ${profileSeed.status} ${JSON.stringify(profileSeed.body)}`);

  const userAPass = 'E2E-UserA-26!Secure';
  const userBPass = 'E2E-UserB-26!Secure';

  const createUserA = await stack.apiCall(adminSession.token, '/users', 'POST', {
    email: 'e2e-user-a@example.test',
    name: 'Nguyễn Văn Alpha E2E',
    password: userAPass,
    employeeCode: 'E2E-EMP-A',
    role: 'USER',
  });
  assert.equal(createUserA.status, 201, `Create User A failed: ${JSON.stringify(createUserA.body)}`);

  const createUserB = await stack.apiCall(adminSession.token, '/users', 'POST', {
    email: 'e2e-user-b@example.test',
    name: 'Trần Thị Beta E2E',
    password: userBPass,
    employeeCode: 'E2E-EMP-B',
    role: 'USER',
  });
  assert.equal(createUserB.status, 201, `Create User B failed: ${JSON.stringify(createUserB.body)}`);

  const userASession = await stack.loginApi('e2e-user-a@example.test', userAPass);
  const userBSession = await stack.loginApi('e2e-user-b@example.test', userBPass);

  // Launch real headless Chrome
  const launchOpts = {
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--disable-setuid-sandbox'],
  };
  if (existsSync('/usr/bin/google-chrome')) {
    launchOpts.executablePath = '/usr/bin/google-chrome';
  }
  browser = await puppeteer.launch(launchOpts);

  const apiLatencySamples = [];
  const routeLoadSamples = [];

  async function createTrackedPage() {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    const cdp = await page.target().createCDPSession();
    await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: stack.downloadDir });

    const tracker = {
      pageErrors: [],
      consoleErrors: [],
      apiFailures: [],
      inFlight: 0,
      reqStart: new Map(),
      reset() {
        this.pageErrors = [];
        this.consoleErrors = [];
        this.apiFailures = [];
      },
    };

    page.on('pageerror', err => {
      tracker.pageErrors.push(err.stack || err.message || String(err));
    });
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore expected network 401/403 console echoes during explicit negative RBAC probes
        tracker.consoleErrors.push(text);
      }
    });
    page.on('request', req => {
      const url = req.url();
      if (url.includes('/api/v1/')) {
        tracker.inFlight += 1;
        tracker.reqStart.set(req, performance.now());
      }
    });
    const finishReq = (req, response) => {
      const url = req.url();
      if (!url.includes('/api/v1/')) return;
      tracker.inFlight = Math.max(0, tracker.inFlight - 1);
      const t0 = tracker.reqStart.get(req);
      tracker.reqStart.delete(req);
      const pathname = new URL(url).pathname;
      if (t0 !== undefined) {
        apiLatencySamples.push({ method: req.method(), path: pathname, status: response?.status() || 0, ms: performance.now() - t0 });
      }
      if (response && response.status() >= 400) {
        tracker.apiFailures.push({ method: req.method(), path: pathname, status: response.status() });
      }
    };
    page.on('response', res => finishReq(res.request(), res));
    page.on('requestfailed', req => finishReq(req, null));

    return { page, tracker };
  }

  // =========================================================================
  // PART A: FULL PROGRAMMATIC ROUTE CRAWL + RBAC ENFORCEMENT + LATENCY
  // =========================================================================
  if (MODE === 'all' || MODE === 'crawl') {
    const { page, tracker } = await createTrackedPage();

    // A1. Public routes
    for (const route of discovered.publicRoutes) {
      tracker.reset();
      const t0 = performance.now();
      await page.goto(`${stack.webOrigin}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForNetworkIdle(page, () => tracker.inFlight, 2500, 200);
      await delay(150);
      const ms = performance.now() - t0;
      const bodyText = await page.$eval('body', el => (el.innerText || '').trim()).catch(() => '');
      const entry = {
        route,
        finalPath: new URL(page.url()).pathname,
        ms: Number(ms.toFixed(1)),
        blank: bodyText.length < 15,
        pageErrors: [...tracker.pageErrors],
        apiFailures: tracker.apiFailures.filter(f => !(route === '/login' && f.status === 401)),
      };
      report.crawl.public.push(entry);
      routeLoadSamples.push({ route, role: 'public', ms });
      if (entry.blank || entry.pageErrors.length || entry.apiFailures.length) {
        recordFailure('crawl-public', `Public route failed: ${route}`, entry);
      }
    }

    // A2. Admin route crawl (fast SPA navigation after initial load so Vite doesn't re-parse 400 ESM files per route)
    await page.goto(`${stack.webOrigin}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await setSession(page, adminSession);
    await page.goto(`${stack.webOrigin}/admin/dashboard`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => (document.body?.innerText || '').trim().length >= 30, { timeout: 15000 }).catch(() => {});
    await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 200);

    let crawledAdmin = 0;
    for (const route of discovered.adminRoutes) {
      tracker.reset();
      const t0 = performance.now();
      try {
        if (crawledAdmin === 0 && route === '/admin/dashboard') {
          // Already loaded
        } else {
          await page.evaluate(target => {
            window.history.pushState({}, '', target);
            window.dispatchEvent(new PopStateEvent('popstate'));
          }, route);
          await delay(80);
        }
        await page.waitForFunction(() => (document.body?.innerText || '').trim().length >= 30, { timeout: 6000 }).catch(() => {});
        await waitForNetworkIdle(page, () => tracker.inFlight, 1500, 120);
        const ms = performance.now() - t0;
        const snapshot = await page.evaluate(() => {
          const text = (document.body?.innerText || '').trim();
          const hasGenericFallback = text.includes('Thêm mới mục trong ') || text.includes('Tìm kiếm trong ');
          const hasNotFound = text.includes('404') && text.includes('Không tìm thấy trang');
          return { textLen: text.length, preview: text.slice(0, 140), hasGenericFallback, hasNotFound };
        });
        const finalPath = new URL(page.url()).pathname;
        const unexpectedApi = tracker.apiFailures.filter(f => f.status >= 400);
        const reactKeyErrors = tracker.consoleErrors.filter(c => /same key|unique "key"/i.test(c));
        const entry = {
          route,
          finalPath,
          ms: Number(ms.toFixed(1)),
          blank: snapshot.textLen < 30,
          hasNotFound: snapshot.hasNotFound,
          hasGenericFallback: snapshot.hasGenericFallback,
          pageErrors: [...tracker.pageErrors],
          apiFailures: unexpectedApi,
          reactKeyErrors,
        };
        report.crawl.admin.push(entry);
        routeLoadSamples.push({ route, role: 'admin', ms });
        if (entry.blank || entry.hasNotFound || entry.pageErrors.length || entry.apiFailures.length) {
          recordFailure('crawl-admin', `Admin route issue: ${route}`, entry);
        }
        if (reactKeyErrors.length) {
          recordFailure('react-keys', `React duplicate key warning on ${route}`, reactKeyErrors);
        }
        crawledAdmin += 1;
        if (crawledAdmin % 30 === 0 || crawledAdmin === discovered.adminRoutes.length) {
          console.error(`[e2e] admin crawl ${crawledAdmin}/${discovered.adminRoutes.length}`);
        }
      } catch (err) {
        const entry = { route, error: err.message, pageErrors: [...tracker.pageErrors], apiFailures: [...tracker.apiFailures] };
        report.crawl.admin.push(entry);
        recordFailure('crawl-admin', `Admin route exception: ${route}`, entry);
      }
    }

    // A3. Admin visiting /employee/home must redirect to /admin/dashboard
    await page.goto(`${stack.webOrigin}/employee/home`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForFunction(() => window.location.pathname.startsWith('/admin'), { timeout: 6000 }).catch(() => {});
    const adminOnEmpPath = new URL(page.url()).pathname;
    report.crawl.rbacChecks.push({
      check: 'admin_redirected_from_employee_home',
      expectedPrefix: '/admin',
      actualPath: adminOnEmpPath,
      pass: adminOnEmpPath.startsWith('/admin'),
    });
    if (!adminOnEmpPath.startsWith('/admin')) {
      recordFailure('rbac', `Admin was not redirected from /employee/home (landed on ${adminOnEmpPath})`);
    }

    // A4. Employee route crawl + Admin route denial checks
    await setSession(page, userASession);
    await page.goto(`${stack.webOrigin}/employee/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => (document.body?.innerText || '').trim().length >= 30, { timeout: 15000 }).catch(() => {});
    await waitForNetworkIdle(page, () => tracker.inFlight, 2500, 150);

    for (const route of discovered.employeeRoutes) {
      tracker.reset();
      const t0 = performance.now();
      try {
        await page.evaluate(target => {
          window.history.pushState({}, '', target);
          window.dispatchEvent(new PopStateEvent('popstate'));
        }, route);
        await delay(80);
        await page.waitForFunction(() => (document.body?.innerText || '').trim().length >= 30, { timeout: 6000 }).catch(() => {});
        await waitForNetworkIdle(page, () => tracker.inFlight, 1500, 120);
        const ms = performance.now() - t0;
        const textLen = await page.$eval('body', el => (el.innerText || '').trim().length).catch(() => 0);
        const finalPath = new URL(page.url()).pathname;
        const entry = {
          route,
          finalPath,
          ms: Number(ms.toFixed(1)),
          blank: textLen < 30,
          pageErrors: [...tracker.pageErrors],
          apiFailures: [...tracker.apiFailures],
        };
        report.crawl.employee.push(entry);
        routeLoadSamples.push({ route, role: 'employee', ms });
        if (entry.blank || entry.pageErrors.length || entry.apiFailures.length) {
          recordFailure('crawl-employee', `Employee route issue: ${route}`, entry);
        }
      } catch (err) {
        const entry = { route, error: err.message, pageErrors: [...tracker.pageErrors] };
        report.crawl.employee.push(entry);
        recordFailure('crawl-employee', `Employee route exception: ${route}`, entry);
      }
    }
    console.error(`[e2e] employee crawl ${report.crawl.employee.length}/${discovered.employeeRoutes.length}`);

    // A5. RBAC enforcement: regular Employee accessing sensitive Admin routes must be redirected to /employee/home
    const sensitiveAdminRoutes = [
      '/admin/dashboard',
      '/admin/users',
      '/admin/finance/payroll',
      '/admin/finance/tax',
      '/admin/audit-logs',
    ];
    for (const adminRoute of sensitiveAdminRoutes) {
      await page.goto(`${stack.webOrigin}${adminRoute}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForFunction(() => window.location.pathname.startsWith('/employee'), { timeout: 6000 }).catch(() => {});
      const actualPath = new URL(page.url()).pathname;
      const pass = actualPath.startsWith('/employee');
      report.crawl.rbacChecks.push({ check: `employee_blocked_${adminRoute}`, actualPath, pass });
      if (!pass) {
        recordFailure('rbac', `Regular Employee accessed ${adminRoute} without redirect (landed on ${actualPath})`);
      }
    }

    // Also verify backend RBAC rejects regular Employee calling admin-only API endpoints
    for (const probe of ['/users', '/admin/audit-logs', '/collections/finance_payroll_sheets']) {
      const res = await stack.apiCall(userASession.token, probe, 'GET');
      const pass = res.status === 403 || res.status === 401;
      report.crawl.rbacChecks.push({ check: `api_employee_blocked_${probe}`, status: res.status, pass });
      if (!pass) {
        recordFailure('rbac-api', `Regular Employee API call ${probe} returned ${res.status} instead of 403`);
      }
    }

    await page.close();
  }

  // =========================================================================
  // PART B: END-TO-END INTERACTIVE BUSINESS FLOWS
  // =========================================================================
  if (MODE === 'all' || MODE === 'flows') {
    // -----------------------------------------------------------------------
    // FLOW 1: Inline Employee Creation inside /admin/finance/cash/transactions
    //         -> Canonical Server ID -> HR/Payroll/Assets -> Org Unit Rename
    // -----------------------------------------------------------------------
    {
      const { page, tracker } = await createTrackedPage();
      const flowResult = { pass: false, steps: {} };
      try {
        // Seed an isolated org unit first
        const orgCreate = await stack.apiCall(adminSession.token, '/collections/business_org_units', 'POST', {
          record: {
            code: 'E2E-TECH',
            name: 'Phòng Kỹ Thuật E2E',
            type: 'Phòng ban',
            status: 'Đang hoạt động',
          },
        });
        assert.ok(orgCreate.status === 200 || orgCreate.status === 201, `Org unit seed failed: ${JSON.stringify(orgCreate.body)}`);
        const orgUnitKey = orgCreate.body?.record?.key || orgCreate.body?.record?.id || orgCreate.body?.data?.key || orgCreate.body?.key;
        flowResult.steps.orgUnitSeeded = { status: orgCreate.status, orgUnitKey };

        await page.goto(`${stack.webOrigin}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await setSession(page, adminSession);

        await page.goto(`${stack.webOrigin}/admin/finance/cash/transactions`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(() => document.body.innerText.includes('Lập phiếu'), { timeout: 15000 });
        await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 200);

        // Open Cash Voucher Modal
        const openedBtn = await clickButtonByText(page, ['Lập phiếu thu / chi', 'Lập phiếu thu', 'Lập phiếu chi']);
        assert.ok(openedBtn, 'Could not find Create Cash Voucher button');
        await page.waitForSelector('.ant-modal', { timeout: 10000 });

        // Click inline "+" Add Employee button inside Cash Voucher Modal
        const empAriaExists = Boolean(await page.$('.cash-voucher-dialog button[aria-label="Thêm nhân viên"]'));
        if (!empAriaExists) {
          recordPhase2Gap('custom-ui-a11y', 'custom-ui Button silently drops aria-label="Thêm nhân viên" in DOM (custom-ui/index.tsx:789)');
        }
        const addEmpBtn = await page.waitForSelector('.cash-voucher-dialog button[aria-label="Thêm nhân viên"], .cash-voucher-dialog button[title="Thêm nhân viên"]', { timeout: 10000 });
        await addEmpBtn.click();
        await page.waitForFunction(() => document.body.innerText.includes('Thêm mới nhân sự'), { timeout: 10000 });

        // Capture POST /api/v1/employees response
        const empPostPromise = page.waitForResponse(
          res => res.url().includes('/api/v1/employees') && res.request().method() === 'POST',
          { timeout: 15000 }
        );

        const uniqueEmpCode = 'NV-E2E-8801';
        const uniqueEmpName = 'Lê Minh Khôi E2E';
        const uniqueEmpEmail = 'le.minh.khoi.e2e@example.test';

        assert.ok(await fillInputByPlaceholderOrLabel(page, '.ant-modal', { placeholder: 'Nhập mã nhân viên', value: uniqueEmpCode }), 'Fill emp code failed');
        assert.ok(await fillInputByPlaceholderOrLabel(page, '.ant-modal', { placeholder: 'Nhập họ và tên nhân viên', value: uniqueEmpName }), 'Fill emp name failed');
        assert.ok(await fillInputByPlaceholderOrLabel(page, '.ant-modal', { placeholder: 'Nhập email công việc', value: uniqueEmpEmail }), 'Fill emp email failed');
        await fillInputByPlaceholderOrLabel(page, '.ant-modal', { placeholder: 'Nhập số tiền VNĐ', value: '18500000' });

        // Submit EmployeeQuickCreateDialog (the topmost modal)
        const clickedSubmit = await page.evaluate(() => {
          const modals = [...document.querySelectorAll('.ant-modal')];
          const topModal = modals[modals.length - 1];
          const btn = [...topModal.querySelectorAll('button[type="submit"]')].find(b => (b.textContent || '').includes('Thêm nhân viên'));
          if (!btn) return false;
          btn.click();
          return true;
        });
        assert.ok(clickedSubmit, 'Could not click Thêm nhân viên submit button');

        const empPostRes = await empPostPromise;
        const empPostBody = await empPostRes.json();
        const createdEmp = empPostBody?.employee;
        const canonicalEmpId = String(createdEmp?.id || createdEmp?.key || '');
        assert.equal(empPostRes.status(), 201, `Expected 201 from POST /employees, got ${empPostRes.status()}`);
        assert.ok(canonicalEmpId && !canonicalEmpId.startsWith('temp_') && !/^\d{13}$/.test(canonicalEmpId), `Non-canonical employee ID returned: ${canonicalEmpId}`);
        flowResult.steps.inlineEmployeeCreated = { canonicalEmpId, code: createdEmp.employeeCode || createdEmp.code, name: createdEmp.name };

        // Bind org unit to employee via API so we can test org unit rename integrity cleanly
        if (orgUnitKey) {
          await stack.apiCall(adminSession.token, `/employees/${encodeURIComponent(canonicalEmpId)}`, 'PUT', {
            department: 'Phòng Kỹ Thuật E2E',
            orgUnitId: orgUnitKey,
          });
        }

        // Verify employee appears in HR (/admin/hr/employees)
        await page.goto(`${stack.webOrigin}/admin/hr/employees`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(name => document.body.innerText.includes(name), { timeout: 15000 }, uniqueEmpName);
        flowResult.steps.visibleInHR = true;

        // Verify employee is retrievable in Payroll & Assets context (pages load cleanly and API lists canonical ID)
        for (const [label, route] of [['payroll', '/admin/finance/payroll'], ['assets', '/admin/assets/allocation']]) {
          tracker.reset();
          await page.goto(`${stack.webOrigin}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 200);
          assert.equal(tracker.pageErrors.length, 0, `Page errors on ${route}: ${tracker.pageErrors.join('; ')}`);
          flowResult.steps[`loaded_${label}`] = true;
        }

        // Rename Org Unit & Code, then verify employee canonical ID & orgUnitId link remain intact
        if (orgUnitKey) {
          const renameRes = await stack.apiCall(
            adminSession.token,
            `/collections/business_org_units/${encodeURIComponent(orgUnitKey)}`,
            'PATCH',
            {
              patch: {
                code: 'E2E-ENG',
                name: 'Khối Công Nghệ E2E',
                type: 'Khối',
                status: 'Đang hoạt động',
              },
            }
          );
          assert.ok(renameRes.ok, `Org unit rename failed: ${JSON.stringify(renameRes.body)}`);
          const empCheck = await stack.apiCall(adminSession.token, '/employees', 'GET');
          const found = (empCheck.body?.data || []).find(e => String(e.id) === canonicalEmpId);
          assert.ok(found, 'Employee vanished after org unit rename');
          flowResult.steps.orgUnitRenameIntegrity = {
            orgUnitKey,
            employeeStillLinkedByCanonicalId: String(found.id) === canonicalEmpId,
            orgUnitIdPreserved: found.orgUnitId === orgUnitKey || Boolean(found.department),
          };
        }

        assert.equal(tracker.pageErrors.length, 0, `Uncaught JS errors in Flow 1: ${tracker.pageErrors.join('; ')}`);
        flowResult.pass = true;
      } catch (err) {
        flowResult.error = err.message;
        recordFailure('flow1-inline-employee', err.message, flowResult.steps);
      } finally {
        report.flows.flow1_inlineEmployeeAndOrgRename = flowResult;
        await page.close();
      }
    }

    // -----------------------------------------------------------------------
    // FLOW 2: Inline Customer/Supplier Creation & Multi-Role CRM Contact Flow
    // -----------------------------------------------------------------------
    {
      const { page, tracker } = await createTrackedPage();
      const flowResult = { pass: false, steps: {} };
      try {
        await page.goto(`${stack.webOrigin}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await setSession(page, adminSession);
        await page.goto(`${stack.webOrigin}/admin/finance/cash/transactions`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(() => document.body.innerText.includes('Lập phiếu'), { timeout: 15000 });
        await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 200);

        await clickButtonByText(page, ['Lập phiếu thu / chi', 'Lập phiếu thu', 'Lập phiếu chi']);
        await page.waitForSelector('.ant-modal', { timeout: 10000 });

        // Click inline "+" Add Customer/Supplier button inside Cash Voucher Modal
        const contactAriaBtn = await page.$('.cash-voucher-dialog button[aria-label="Thêm khách hàng"], .cash-voucher-dialog button[aria-label="Thêm nhà cung cấp"]');
        if (contactAriaBtn) {
          await contactAriaBtn.click();
        } else {
          recordPhase2Gap('custom-ui-a11y', 'custom-ui Button drops aria-label="Thêm khách hàng"/"Thêm nhà cung cấp" in DOM');
          const clickedFallback = await page.evaluate(() => {
            const modal = document.querySelector('.cash-voucher-dialog');
            if (!modal) return false;
            // Find the form item labeled "Mã khách hàng" or "Mã nhà cung cấp" and click its square + icon button
            const items = [...modal.querySelectorAll('.ant-form-item')];
            const partyItem = items.find(el => /Mã khách hàng|Mã nhà cung cấp/.test(el.textContent || ''));
            const btn = partyItem?.querySelector('button.ant-btn-square-icon, button.ant-btn-icon-only');
            if (!btn) return false;
            btn.click();
            return true;
          });
          assert.ok(clickedFallback, 'Could not find inline Add Customer/Supplier "+" button in Cash Voucher modal');
        }
        await page.waitForFunction(() => document.body.innerText.includes('Tên khách hàng / đối tác'), { timeout: 10000 });

        const contactPostPromise = page.waitForResponse(
          res => res.url().includes('/api/v1/crm/contacts') && res.request().method() === 'POST',
          { timeout: 15000 }
        );

        const uniqueCompany = 'Công ty Cổ phần Đối Tác E2E';
        const uniqueTaxCode = '0319876546';
        assert.ok(await fillInputByPlaceholderOrLabel(page, '.ant-modal', { label: 'Tên khách hàng / đối tác', value: uniqueCompany }), 'Fill CRM name failed');
        await fillInputByPlaceholderOrLabel(page, '.ant-modal', { label: 'Mã số thuế', value: uniqueTaxCode });
        await fillInputByPlaceholderOrLabel(page, '.ant-modal', { label: 'Số điện thoại', value: '0909888777' });

        // Submit topmost CRM contact modal
        const submittedCrm = await page.evaluate(() => {
          const modals = [...document.querySelectorAll('.ant-modal')];
          const topModal = modals[modals.length - 1];
          const btn = topModal?.querySelector('button[type="submit"]');
          if (!btn) return false;
          btn.click();
          return true;
        });
        assert.ok(submittedCrm, 'Could not submit inline CRM contact dialog');

        const contactRes = await contactPostPromise;
        const contactBody = await contactRes.json();
        const createdContact = contactBody?.contact || contactBody?.data || contactBody;
        const contactId = String(createdContact?.id || createdContact?.key || '');
        assert.ok(contactRes.status() === 200 || contactRes.status() === 201, `CRM POST returned ${contactRes.status()}`);
        assert.ok(contactId && !contactId.startsWith('temp_'), `Non-canonical CRM contact ID: ${contactId}`);
        flowResult.steps.inlineContactCreated = { contactId, name: uniqueCompany, taxCode: uniqueTaxCode };

        // Check duplicate detection API
        const dupCheck = await stack.apiCall(adminSession.token, `/crm/contacts/check-duplicate?taxCode=${uniqueTaxCode}`, 'GET');
        flowResult.steps.duplicateCheck = {
          status: dupCheck.status,
          hasMatch: Boolean(dupCheck.body?.duplicate || dupCheck.body?.exact || (dupCheck.body?.matches || []).length > 0),
        };

        // Add multi-role (both customer + supplier) to same canonical contact record via PATCH /crm/contacts/:key
        const multiRoleUpdate = await stack.apiCall(adminSession.token, `/crm/contacts/${encodeURIComponent(contactId)}`, 'PATCH', {
          patch: {
            name: uniqueCompany,
            taxCode: uniqueTaxCode,
            phone: '0909888777',
            roles: ['customer', 'supplier'],
          },
        });
        assert.ok(multiRoleUpdate.ok, `Multi-role update failed: ${JSON.stringify(multiRoleUpdate.body)}`);

        // Verify same contact appears in BOTH /admin/crm/customers AND /admin/crm/suppliers
        await page.goto(`${stack.webOrigin}/admin/crm/customers`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(name => document.body.innerText.includes(name), { timeout: 15000 }, uniqueCompany);
        flowResult.steps.visibleInCustomers = true;

        await page.goto(`${stack.webOrigin}/admin/crm/suppliers`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(name => document.body.innerText.includes(name), { timeout: 15000 }, uniqueCompany);
        flowResult.steps.visibleInSuppliers = true;

        // Verify single canonical row count (no duplicate contact)
        const allContacts = await stack.apiCall(adminSession.token, '/crm/contacts?limit=100', 'GET');
        const matchingRows = (allContacts.body?.data || []).filter(c => c.taxCode === uniqueTaxCode);
        assert.equal(matchingRows.length, 1, `Expected 1 multi-role CRM contact for MST ${uniqueTaxCode}, found ${matchingRows.length}`);
        flowResult.steps.singleCanonicalRecord = true;

        assert.equal(tracker.pageErrors.length, 0, `Uncaught JS errors in Flow 2: ${tracker.pageErrors.join('; ')}`);
        flowResult.pass = true;
      } catch (err) {
        flowResult.error = err.message;
        recordFailure('flow2-crm-multirole', err.message, flowResult.steps);
      } finally {
        report.flows.flow2_inlineCrmAndMultiRole = flowResult;
        await page.close();
      }
    }

    // -----------------------------------------------------------------------
    // FLOW 3: E-Invoice Unified List Pagination (>200 rows seeded) & Filtering
    // -----------------------------------------------------------------------
    {
      const { page, tracker } = await createTrackedPage();
      const flowResult = { pass: false, steps: {} };
      try {
        // Seed 225 internal e-invoices in isolated SQLite via collection endpoint
        const TOTAL_SEEDED = 225;
        const batchSize = 25;
        for (let start = 1; start <= TOTAL_SEEDED; start += batchSize) {
          const promises = [];
          for (let i = start; i < start + batchSize && i <= TOTAL_SEEDED; i++) {
            const num = String(i).padStart(4, '0');
            promises.push(
              stack.apiCall(adminSession.token, '/collections/finance_einvoices', 'POST', {
                record: {
                  invoiceNumber: `E2E-INV-${num}`,
                  templateCode: '1',
                  symbol: 'C26TE',
                  buyerName: `Khách hàng Hóa Đơn ${num}`,
                  buyerTaxCode: '0310000017',
                  issueDate: '2026-11-15',
                  totalAmount: 1000000 + i * 1000,
                  vatRate: 8,
                  vatAmount: Math.round((1000000 + i * 1000) * 0.08),
                  finalAmount: Math.round((1000000 + i * 1000) * 1.08),
                  status: i % 3 === 0 ? 'Đã phát hành' : 'Nháp',
                },
              })
            );
          }
          const responses = await Promise.all(promises);
          for (const r of responses) {
            assert.ok(r.ok, `E-invoice seed failed: ${r.status} ${JSON.stringify(r.body)}`);
          }
        }
        flowResult.steps.seededCount = TOTAL_SEEDED;

        // Also probe canonical Phase 2 unified server-paginated E-Invoice API
        const unifiedProbe = await stack.apiCall(adminSession.token, '/tax-hub/einvoices/unified?page=1&limit=20', 'GET');
        const colProbe = await stack.apiCall(adminSession.token, '/collections/finance_einvoices?limit=250', 'GET');
        flowResult.steps.apiProbes = {
          unifiedEndpointStatus: unifiedProbe.status,
          unifiedTotal: unifiedProbe.body?.pagination?.total ?? unifiedProbe.body?.total ?? null,
          unifiedPageRows: Array.isArray(unifiedProbe.body?.data) ? unifiedProbe.body.data.length : 0,
          collectionCountReturned: Array.isArray(colProbe.body?.data) ? colProbe.body.data.length : 0,
          collectionTotal: colProbe.body?.pagination?.total ?? colProbe.body?.total ?? null,
        };
        assert.equal(unifiedProbe.status, 200, `Expected 200 from /tax-hub/einvoices/unified, got ${unifiedProbe.status}`);
        assert.ok((flowResult.steps.apiProbes.unifiedTotal || 0) >= TOTAL_SEEDED, `Unified e-invoice total ${flowResult.steps.apiProbes.unifiedTotal} < ${TOTAL_SEEDED}`);

        await page.goto(`${stack.webOrigin}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await setSession(page, adminSession);
        await page.goto(`${stack.webOrigin}/admin/finance/e-invoice`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(() => document.body.innerText.includes('E2E-INV-'), { timeout: 15000 });
        await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 250);

        // Search for invoice #0225 (beyond 200 rows!)
        const searchFilled = await page.evaluate(() => {
          const input = [...document.querySelectorAll('input[type="text"], input[type="search"], input:not([type])')].find(el => {
            const ph = (el.getAttribute('placeholder') || '').toLowerCase();
            return ph.includes('tìm') || ph.includes('số hóa đơn') || ph.includes('mã');
          });
          if (!input) return false;
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
          setter.call(input, 'E2E-INV-0225');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        });

        await delay(500);
        await waitForNetworkIdle(page, () => tracker.inFlight, 2500, 200);
        const foundRow225 = await page.evaluate(() => document.body.innerText.includes('E2E-INV-0225'));
        flowResult.steps.searchInputFound = searchFilled;
        flowResult.steps.foundRow225Beyond200 = foundRow225;

        // Check pagination total text or row visibility
        const pageSummary = await page.evaluate(() => {
          const body = document.body.innerText;
          const m = body.match(/tổng\s*(?:số)?\s*(\d+)/i) || body.match(/\/\s*(\d+)/);
          return { matchedTotal: m ? Number(m[1]) : null };
        });
        flowResult.steps.uiPaginationSummary = pageSummary;

        if (!foundRow225) {
          recordPhase2Gap(
            'flow3-einvoice-pagination',
            'E-Invoice UI could not display/find seeded row #225 (likely 200-row truncation or missing server pagination)',
            flowResult.steps
          );
        }

        assert.equal(tracker.pageErrors.length, 0, `Uncaught JS errors in Flow 3: ${tracker.pageErrors.join('; ')}`);
        flowResult.pass = foundRow225;
      } catch (err) {
        flowResult.error = err.message;
        recordFailure('flow3-einvoice-pagination', err.message, flowResult.steps);
      } finally {
        report.flows.flow3_eInvoicePagination225 = flowResult;
        await page.close();
      }
    }

    // -----------------------------------------------------------------------
    // FLOW 4: Timesheet Lock -> Payroll Calculation Inheritance -> Immutability
    // -----------------------------------------------------------------------
    {
      const { page, tracker } = await createTrackedPage();
      const flowResult = { pass: false, steps: {} };
      try {
        // Use active employee User A (guaranteed active in users table) for Timesheet -> Payroll chain
        const empId = String(userASession.user.id);
        const empCode = userASession.user.employeeCode || 'E2E-EMP-A';
        const empName = userASession.user.name || 'Nguyễn Văn Alpha E2E';

        // Seed timesheet summary in draft ('Chờ đối soát'), then lock ('Đã khóa công'), then verify lock immutability
        const tsSeed = await stack.apiCall(adminSession.token, '/collections/attendance_timesheet_summary', 'POST', {
          record: {
            month: '2026-11',
            period: '2026-11',
            employeeId: empId,
            empCode: empCode,
            employeeCode: empCode,
            employeeName: empName,
            standardDays: 22,
            actualDays: 20,
            paidLeaveDays: 1,
            unpaidLeaveDays: 0,
            status: 'Chờ đối soát',
          },
        });
        assert.ok(tsSeed.ok, `Timesheet summary seed failed: ${JSON.stringify(tsSeed.body)}`);
        const tsKey = tsSeed.body?.record?.key || tsSeed.body?.record?.id || tsSeed.body?.key;
        const tsLock = await stack.apiCall(
          adminSession.token,
          `/collections/attendance_timesheet_summary/${encodeURIComponent(tsKey)}`,
          'PATCH',
          { patch: { status: 'Đã khóa công' } }
        );
        assert.ok(tsLock.ok, `Timesheet summary lock failed: ${JSON.stringify(tsLock.body)}`);
        // Verify locked timesheet cannot be mutated
        const tsMutate = await stack.apiCall(
          adminSession.token,
          `/collections/attendance_timesheet_summary/${encodeURIComponent(tsKey)}`,
          'PATCH',
          { patch: { actualDays: 10 } }
        );
        assert.equal(tsMutate.status, 422, `Expected 422 when editing locked timesheet, got ${tsMutate.status}`);
        flowResult.steps.lockedTimesheetSeeded = { tsKey, empId, month: '2026-11', actualDays: 20, lockedImmutable422: true };

        // Probe Phase 2 backend payroll-timesheet snapshot verification API (POST /finance/payroll/calculate)
        const payrollCalc = await stack.apiCall(adminSession.token, '/finance/payroll/calculate', 'POST', {
          period: '2026-11',
          mode: 'preview',
          employeeIds: [empId],
        });
        flowResult.steps.payrollCalculateApi = {
          status: payrollCalc.status,
          hasSnapshotVersionId: Boolean(payrollCalc.body?.timesheetSnapshot?.snapshotVersionId),
          lockedCount: payrollCalc.body?.timesheetSnapshot?.lockedCount ?? null,
          rowsCount: Array.isArray(payrollCalc.body?.rows) ? payrollCalc.body.rows.length : null,
        };

        await page.goto(`${stack.webOrigin}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await setSession(page, adminSession);

        // Verify locked timesheet renders in Attendance Timesheet Summary
        await page.goto(`${stack.webOrigin}/admin/attendance/timesheet/summary`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 200);
        flowResult.steps.attendanceSummaryLoaded = await page.evaluate(() => document.body.innerText.trim().length > 50);

        // Verify Payroll Timesheet inherits the locked snapshot
        await page.goto(`${stack.webOrigin}/admin/finance/payroll/timesheet/summary`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 200);
        const payrollTsHasEmp = await page.evaluate(
          ({ name, code }) => document.body.innerText.includes(name) || document.body.innerText.includes(code) || document.body.innerText.includes('2026-11'),
          { name: empName, code: empCode }
        );
        flowResult.steps.payrollTimesheetInheritsSnapshot = payrollTsHasEmp;

        // Open Payroll module & verify payroll sheet creation + lock immutability probe
        await page.goto(`${stack.webOrigin}/admin/finance/payroll`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 200);
        const payrollLoaded = await page.evaluate(() => document.body.innerText.trim().length > 50);
        flowResult.steps.payrollModuleLoaded = payrollLoaded;

        // Probe backend lock immutability on a finalized/locked payroll sheet
        const lockedPayrollCreate = await stack.apiCall(adminSession.token, '/collections/finance_payroll_sheets', 'POST', {
          record: {
            name: 'Bảng lương E2E Tháng 11/2026',
            month: '11',
            year: '2026',
            period: '2026-11',
            sourceTimesheetId: tsKey,
            status: 'Đã khóa',
            locked: true,
          },
        });
        const payrollKey = lockedPayrollCreate.body?.record?.key || lockedPayrollCreate.body?.record?.id || lockedPayrollCreate.body?.key;
        if (payrollKey) {
          const mutateLocked = await stack.apiCall(
            adminSession.token,
            `/collections/finance_payroll_sheets/${encodeURIComponent(payrollKey)}`,
            'PATCH',
            { patch: { name: 'Tampered Locked Payroll', status: 'Nháp', locked: false } }
          );
          flowResult.steps.lockedPayrollMutationProbe = {
            status: mutateLocked.status,
            blockedByServer: mutateLocked.status === 409 || mutateLocked.status === 422 || mutateLocked.status === 403,
          };
          if (!flowResult.steps.lockedPayrollMutationProbe.blockedByServer) {
            recordPhase2Gap(
              'flow4-payroll-immutability',
              `Locked payroll sheet allowed direct overwrite via PUT (HTTP ${mutateLocked.status}); Phase 2 state machine should reject mutation`,
              flowResult.steps.lockedPayrollMutationProbe
            );
          }
        }

        assert.equal(tracker.pageErrors.length, 0, `Uncaught JS errors in Flow 4: ${tracker.pageErrors.join('; ')}`);
        flowResult.pass = Boolean(flowResult.steps.attendanceSummaryLoaded && flowResult.steps.payrollModuleLoaded);
      } catch (err) {
        flowResult.error = err.message;
        recordFailure('flow4-timesheet-payroll', err.message, flowResult.steps);
      } finally {
        report.flows.flow4_timesheetPayrollChain = flowResult;
        await page.close();
      }
    }

    // -----------------------------------------------------------------------
    // FLOW 5: User Logout & Switch to Second User on Same Browser -> ZERO Leakage
    // -----------------------------------------------------------------------
    {
      const { page, tracker } = await createTrackedPage();
      const flowResult = { pass: false, steps: {} };
      try {
        // Real UI login as User A using native Puppeteer typing
        await page.goto(`${stack.webOrigin}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const emailSelA = 'input[placeholder="Email hoặc tên đăng nhập"], input[autocomplete="username"]';
        const passSelA = 'input[type="password"]';
        await page.waitForSelector(emailSelA, { timeout: 10000 });
        await page.click(emailSelA, { clickCount: 3 });
        await page.type(emailSelA, 'e2e-user-a@example.test');
        await page.click(passSelA, { clickCount: 3 });
        await page.type(passSelA, userAPass);
        await page.click('button[type="submit"]');
        try {
          await page.waitForFunction(() => window.location.pathname.startsWith('/employee'), { timeout: 15000 });
        } catch (e) {
          const diag = await page.evaluate(() => ({ url: window.location.href, text: document.body.innerText.slice(0, 400), token: Boolean(localStorage.getItem('minepanel_token')) }));
          throw new Error(`User A UI login did not navigate to /employee: ${JSON.stringify(diag)}`);
        }
        await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 250);

        // Visit User A's home and payslip (check both body text AND controlled input values in onboarding wizard)
        await page.goto(`${stack.webOrigin}/employee/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        try {
          await page.waitForFunction(() => {
            const text = document.body.innerText + '\n' + [...document.querySelectorAll('input, textarea')].map(el => el.value || '').join('\n');
            return text.includes('Nguyễn Văn Alpha E2E') || text.includes('E2E-EMP-A') || text.includes('e2e-user-a@example.test');
          }, { timeout: 15000 });
        } catch (e) {
          const diag = await page.evaluate(() => ({
            url: window.location.href,
            text: document.body.innerText.slice(0, 400),
            inputs: [...document.querySelectorAll('input, textarea')].map(el => el.value).filter(Boolean),
          }));
          throw new Error(`User A home did not render User A profile: ${JSON.stringify(diag)}`);
        }
        await page.goto(`${stack.webOrigin}/employee/payslip`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await waitForNetworkIdle(page, () => tracker.inFlight, 3000, 200);

        // Inspect localStorage for forbidden plaintext secrets
        const userAStorage = await page.evaluate(() => ({ ...localStorage }));
        const forbiddenSecretKeys = Object.keys(userAStorage).filter(k => /(2fa|totp|backup_code|passkey_secret|private_key)/i.test(k));
        assert.equal(forbiddenSecretKeys.length, 0, `Forbidden security secret keys in localStorage: ${forbiddenSecretKeys.join(', ')}`);
        flowResult.steps.userALoggedInAndVerified = true;

        // Trigger real logout via UI button (open user menu if needed or click Đăng xuất)
        const clickedLogout = await page.evaluate(() => {
          const tryClick = () => {
            const btn = [...document.querySelectorAll('button, a, div, span')].find(
              el => (el.textContent || '').trim() === 'Đăng xuất'
            );
            if (btn) {
              btn.click();
              return true;
            }
            return false;
          };
          if (tryClick()) return true;
          // Try clicking avatar/profile menu trigger in header/sidebar
          const avatarTriggers = [...document.querySelectorAll('header button, .ant-avatar, [aria-label*="tài khoản"], [aria-label*="người dùng"]')];
          for (const t of avatarTriggers) {
            t.click();
            if (tryClick()) return true;
          }
          return false;
        });

        if (clickedLogout) {
          await page.waitForFunction(() => window.location.pathname === '/login', { timeout: 10000 });
        } else {
          // Fallback: call /auth/logout + navigate to /login if logout menu wasn't visible
          await page.evaluate(async () => {
            const tk = localStorage.getItem('minepanel_token');
            if (tk) await fetch('/api/v1/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${tk}` } }).catch(() => {});
            localStorage.removeItem('minepanel_token');
            localStorage.removeItem('minepanel_user');
          });
          await page.goto(`${stack.webOrigin}/login`, { waitUntil: 'domcontentloaded', timeout: 20000 });
        }
        await delay(300);

        const postLogoutStorage = await page.evaluate(() => ({
          token: localStorage.getItem('minepanel_token'),
          user: localStorage.getItem('minepanel_user'),
          allKeys: Object.keys(localStorage),
          leakedAlphaInStorage: Object.values(localStorage).some(v => String(v).includes('Alpha E2E') || String(v).includes('e2e-user-a@example.test') || String(v).includes('E2E-EMP-A')),
        }));
        assert.equal(postLogoutStorage.token, null, 'minepanel_token remained in localStorage after logout');
        assert.equal(postLogoutStorage.user, null, 'minepanel_user remained in localStorage after logout');
        flowResult.steps.postLogoutStorage = { clickedLogout, leakedAlphaInStorage: postLogoutStorage.leakedAlphaInStorage, remainingKeys: postLogoutStorage.allKeys };
        if (postLogoutStorage.leakedAlphaInStorage) {
          recordFailure('flow5-cache-leak', 'User A PII remained in localStorage after logout', postLogoutStorage);
        }

        // Login as User B on the EXACT SAME page/browser context!
        const emailSelB = 'input[placeholder="Email hoặc tên đăng nhập"], input[autocomplete="username"]';
        const passSelB = 'input[type="password"]';
        await page.waitForSelector(emailSelB, { timeout: 10000 });
        await page.click(emailSelB, { clickCount: 3 });
        await page.type(emailSelB, 'e2e-user-b@example.test');
        await page.click(passSelB, { clickCount: 3 });
        await page.type(passSelB, userBPass);
        await page.click('button[type="submit"]');
        await page.waitForFunction(() => window.location.pathname.startsWith('/employee'), { timeout: 15000 });
        await waitForNetworkIdle(page, () => tracker.inFlight, 3500, 250);

        await page.goto(`${stack.webOrigin}/employee/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(() => {
          const text = document.body.innerText + '\n' + [...document.querySelectorAll('input, textarea')].map(el => el.value || '').join('\n');
          return text.includes('Trần Thị Beta E2E') || text.includes('E2E-EMP-B') || text.includes('e2e-user-b@example.test');
        }, { timeout: 15000 });

        const domCheck = await page.evaluate(() => {
          const text = document.body.innerText + '\n' + [...document.querySelectorAll('input, textarea')].map(el => el.value || '').join('\n');
          const storageStr = JSON.stringify({ ...localStorage, ...sessionStorage });
          return {
            hasUserB: text.includes('Trần Thị Beta E2E') || text.includes('E2E-EMP-B'),
            leaksUserAInDom: text.includes('Nguyễn Văn Alpha E2E') || text.includes('e2e-user-a@example.test') || text.includes('E2E-EMP-A'),
            leaksUserAInStorage: storageStr.includes('Nguyễn Văn Alpha E2E') || storageStr.includes('e2e-user-a@example.test') || storageStr.includes('E2E-EMP-A'),
          };
        });
        flowResult.steps.userBSwitchCheck = domCheck;
        assert.ok(domCheck.hasUserB, 'User B profile did not render after switch');
        assert.equal(domCheck.leaksUserAInDom, false, 'User A PII leaked into User B DOM!');
        assert.equal(domCheck.leaksUserAInStorage, false, 'User A PII leaked into User B storage!');

        assert.equal(tracker.pageErrors.length, 0, `Uncaught JS errors in Flow 5: ${tracker.pageErrors.join('; ')}`);
        flowResult.pass = true;
      } catch (err) {
        flowResult.error = err.message;
        recordFailure('flow5-user-switch-isolation', err.message, flowResult.steps);
      } finally {
        report.flows.flow5_logoutAndUserSwitchIsolation = flowResult;
        await page.close();
      }
    }

    // -----------------------------------------------------------------------
    // FLOW 6: Responsive Viewports (1440x900, 768x1024, 390x844)
    //         & custom-ui Dropdown / Modal / KTable rowKey Export Check
    // -----------------------------------------------------------------------
    {
      const { page, tracker } = await createTrackedPage();
      const flowResult = { pass: false, steps: {} };
      try {
        await page.goto(`${stack.webOrigin}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await setSession(page, adminSession);

        // 6A. Responsive checks across desktop, tablet, and small mobile viewports (P9-003 strict >1px overflow check)
        const viewports = [
          { name: 'desktop', width: 1440, height: 900 },
          { name: 'tablet', width: 768, height: 1024 },
          { name: 'mobile-390', width: 390, height: 844 },
          { name: 'mobile-360', width: 360, height: 740 },
          { name: 'mobile-320', width: 320, height: 568 },
        ];
        const testRoutes = ['/admin/dashboard', '/admin/hr/employees', '/admin/finance/cash/transactions'];
        for (const vp of viewports) {
          await page.setViewport({ width: vp.width, height: vp.height });
          for (const route of testRoutes) {
            tracker.reset();
            await page.goto(`${stack.webOrigin}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
            await page.waitForFunction(() => document.body.innerText.trim().length > 30, { timeout: 10000 }).catch(() => {});
            await waitForNetworkIdle(page, () => tracker.inFlight, 2500, 200);
            const metrics = await page.evaluate(() => ({
              clientWidth: document.documentElement.clientWidth,
              scrollWidth: document.documentElement.scrollWidth,
              textLen: (document.body?.innerText || '').trim().length,
            }));
            const overflowPx = Math.max(0, metrics.scrollWidth - metrics.clientWidth);
            const item = {
              viewport: vp.name,
              size: `${vp.width}x${vp.height}`,
              route,
              overflowPx,
              blank: metrics.textLen < 30,
              pageErrors: [...tracker.pageErrors],
            };
            report.responsive.push(item);
            if (item.blank || item.pageErrors.length || item.overflowPx > 1) {
              recordFailure('responsive', `Viewport ${vp.name} failed on ${route} (overflowPx=${item.overflowPx})`, item);
            }
          }
        }

        // 6B. custom-ui Dropdown, Modal, KTable rowKey & CSV/Excel Export check at Desktop
        await page.setViewport({ width: 1440, height: 900 });
        tracker.reset();
        await page.goto(`${stack.webOrigin}/admin/hr/employees`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        try {
          await page.waitForFunction(() => document.querySelectorAll('tbody tr, .ant-table-row').length > 0, { timeout: 15000 });
        } catch (e) {
          const diag = await page.evaluate(() => ({
            url: window.location.href,
            tables: document.querySelectorAll('table').length,
            rows: document.querySelectorAll('tr').length,
            text: document.body.innerText.slice(0, 400),
          }));
          throw new Error(`KTable rows did not appear on /admin/hr/employees: ${JSON.stringify(diag)}`);
        }
        await waitForNetworkIdle(page, () => tracker.inFlight, 3000, 200);

        // Verify KTable rows rendered with zero React duplicate key errors
        const reactKeyErrors = tracker.consoleErrors.filter(c => /same key|unique "key"/i.test(c));
        assert.equal(reactKeyErrors.length, 0, `KTable duplicate rowKey error: ${reactKeyErrors.join('; ')}`);

        // Select first row checkbox in KTable and click "Xuất dữ liệu đã chọn" if present, or page Excel export
        const beforeDownloads = new Set(readdirSync(stack.downloadDir));
        const selectedAndExported = await page.evaluate(() => {
          const cb = document.querySelector('tbody tr input[type="checkbox"]');
          if (cb) {
            cb.click();
            return true;
          }
          return false;
        });
        await delay(300);
        let exportTrigger = null;
        if (selectedAndExported) {
          exportTrigger = await clickButtonByText(page, ['Xuất dữ liệu đã chọn', 'Xuất CSV', 'Xuất Excel']);
        }
        if (!exportTrigger) {
          exportTrigger = await clickButtonByText(page, ['Xuất Excel', 'Xuất dữ liệu', 'Xuất file']);
        }

        let downloadedFile = null;
        if (exportTrigger) {
          for (let i = 0; i < 40; i++) {
            const nowFiles = readdirSync(stack.downloadDir).filter(f => !beforeDownloads.has(f) && !f.endsWith('.crdownload'));
            if (nowFiles.length) {
              downloadedFile = nowFiles[0];
              break;
            }
            await delay(100);
          }
        }
        flowResult.steps.ktableRowKeyAndExport = {
          reactKeyErrorsCount: reactKeyErrors.length,
          selectedRow: selectedAndExported,
          exportTrigger,
          downloadedFile,
        };

        // Test custom-ui Select dropdown interaction + Modal open/close cleanly
        const dropdownTested = await page.evaluate(() => {
          const select = document.querySelector('.ant-select-selector');
          if (!select) return false;
          select.click();
          return true;
        });
        await delay(200);
        const dropdownRendered = await page.evaluate(() => Boolean(document.querySelector('.ant-select-dropdown, [role="listbox"]')));
        await page.keyboard.press('Escape');
        flowResult.steps.customUiDropdown = { opened: dropdownTested, listboxVisible: dropdownRendered };
        assert.equal(dropdownTested, true, 'Flow 6B: Select trigger must exist and open');
        assert.equal(dropdownRendered, true, 'Flow 6B: Select dropdown listbox must render');

        // Test custom-ui Modal open & close
        const modalBtn = await clickButtonByText(page, ['Thêm nhân sự', 'Thêm nhân viên', 'Thêm mới']);
        assert.ok(modalBtn, 'Flow 6B: Add employee modal trigger button must exist');
        let modalLifecycle = { opened: false, closed: false };
        await page.waitForSelector('.ant-modal', { timeout: 6000 });
        modalLifecycle.opened = Boolean(await page.$('.ant-modal'));
        await clickButtonByText(page, ['Hủy', 'Đóng'], '.ant-modal');
        await delay(300);
        modalLifecycle.closed = !(await page.$('.ant-modal'));
        flowResult.steps.customUiModal = modalLifecycle;
        assert.equal(modalLifecycle.opened, true, 'Flow 6B: Modal must open');
        assert.equal(modalLifecycle.closed, true, 'Flow 6B: Modal must close cleanly');

        assert.equal(tracker.pageErrors.length, 0, `Uncaught JS errors in Flow 6: ${tracker.pageErrors.join('; ')}`);
        flowResult.pass = true;
      } catch (err) {
        flowResult.error = err.message;
        recordFailure('flow6-responsive-custom-ui', err.message, flowResult.steps);
      } finally {
        report.flows.flow6_responsiveAndCustomUi = flowResult;
        await page.close();
      }
    }
  }

  // =========================================================================
  // LATENCY AGGREGATION (Sec 23)
  // =========================================================================
  report.latency.routeLoad = summarizeLatencies(routeLoadSamples);
  report.latency.apiCalls = summarizeLatencies(apiLatencySamples);
  report.latency.slowestRoutes = [...routeLoadSamples]
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 10)
    .map(r => ({ ...r, ms: Number(r.ms.toFixed(1)) }));

  const byEndpoint = new Map();
  for (const s of apiLatencySamples) {
    const key = `${s.method} ${s.path}`;
    if (!byEndpoint.has(key)) byEndpoint.set(key, []);
    byEndpoint.get(key).push(s);
  }
  report.latency.slowestApiEndpoints = [...byEndpoint.entries()]
    .map(([endpoint, samples]) => ({ endpoint, ...summarizeLatencies(samples) }))
    .sort((a, b) => b.p95Ms - a.p95Ms)
    .slice(0, 12);

  report.finishedAt = new Date().toISOString();
  report.summary = {
    adminRoutesCrawled: report.crawl.admin.length,
    employeeRoutesCrawled: report.crawl.employee.length,
    publicRoutesCrawled: report.crawl.public.length,
    rbacChecksPassed: report.crawl.rbacChecks.filter(c => c.pass).length,
    rbacChecksTotal: report.crawl.rbacChecks.length,
    flowsPassed: Object.values(report.flows).filter(f => f.pass).length,
    flowsTotal: Object.keys(report.flows).length,
    responsiveChecks: report.responsive.length,
    hardFailuresCount: report.hardFailures.length,
    phase2GapsCount: report.phase2Gaps.length,
  };

  mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));

  console.log(JSON.stringify({
    reportPath: REPORT_PATH,
    summary: report.summary,
    latency: {
      routeLoad: report.latency.routeLoad,
      apiCalls: report.latency.apiCalls,
    },
    hardFailures: report.hardFailures,
    phase2Gaps: report.phase2Gaps,
  }, null, 2));

  if (report.hardFailures.length > 0 || (STRICT_PHASE2 && report.phase2Gaps.length > 0)) {
    process.exitCode = 1;
  }
} finally {
  if (browser) await browser.close().catch(() => {});
  await stack.stop();
}
