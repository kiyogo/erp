/**
 * KIYOVN ERP Phase 5 - Isolated PostgreSQL 17 Real Browser E2E Suite
 *
 * Strictly isolated:
 * - Spawns an ephemeral PostgreSQL 17 cluster on a random free loopback port via startEphemeralPostgres()
 * - Spawns legacy/api with USE_SQLITE=false and DATABASE_URL pointing to that ephemeral PG17 DB
 * - Spawns legacy/web Vite server on a random free loopback port
 * - NEVER touches port 5432/5433 or production (gp.kiyovn.fun)
 *
 * Verifies:
 * 1. Real Chromium `+` quick-create dialogs (Department, Employee x2 duplicate names, Bank Account,
 *    Project/Costing, Supplier/CRM Contact, Inventory Item) auto-select without losing parent form draft
 *    and persist canonical server IDs in PostgreSQL across full reload.
 * 2. Duplicate-name employee disambiguation (`Nguyễn Văn Trùng Tên` x2) in BankAccountsModule managers.
 * 3. Restricted Employee (`USER`) RBAC: `+` buttons hidden in DOM AND direct API writes return 403.
 * 4. PostgreSQL UI route crawl across all Finance, key HR/Assets/CRM/Admin, and Employee routes:
 *    0 uncaught page errors, 0 HTTP 5xx, 0 blank pages.
 */

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  throw new Error(`Puppeteer not found at ${puppeteerEntry}`);
}
const { default: puppeteer } = await import(pathToFileURL(puppeteerEntry).href);
const { startEphemeralPostgres } = await import(pathToFileURL(path.join(apiDir, 'tests', 'helpers', 'ephemeral-postgres.mjs')).href);

const args = process.argv.slice(2);
const getArg = (name, fallback) => {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};
const REPORT_PATH = getArg('report', path.join(tmpdir(), 'kiyovn-phase5-postgres-browser-report.json'));

async function getFreePort() {
  const srv = createServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

function discoverPostgresCrawlRoutes() {
  const menuSrc = readFileSync(path.join(webDir, 'src', 'data', 'menuData.tsx'), 'utf8');
  const adminRoutes = new Set();
  const employeeRoutes = new Set();
  for (const m of menuSrc.matchAll(/path:\s*['"]([^'"]+)['"]/g)) {
    const p = m[1];
    if (p.startsWith('/admin/finance')) adminRoutes.add(p);
    else if (p.startsWith('/employee/')) employeeRoutes.add(p);
  }
  // Key cross-module admin routes
  for (const r of [
    '/admin/dashboard',
    '/admin/hr/employees',
    '/admin/hr/org-units',
    '/admin/hr/positions',
    '/admin/hr/attendance/shifts',
    '/admin/crm/customers',
    '/admin/crm/suppliers',
    '/admin/assets/list',
    '/admin/assets/allocations',
    '/admin/assets/transfers',
    '/admin/settings/users',
    '/admin/settings/company',
  ]) {
    adminRoutes.add(r);
  }
  return {
    adminRoutes: [...adminRoutes].sort(),
    employeeRoutes: [...employeeRoutes].sort(),
  };
}

async function apiJson(apiBase, resource, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${apiBase}${resource}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

async function waitForSelectorText(page, selector, textFragment, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const found = await page.evaluate((sel, frag) => {
      const els = Array.from(document.querySelectorAll(sel));
      return els.some((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && (el.textContent || '').includes(frag);
      });
    }, selector, textFragment);
    if (found) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${selector} containing "${textFragment}"`);
}

async function clickVisibleButtonByText(page, textFragment, { exact = false, withinModalIndex = null } = {}) {
  const clicked = await page.evaluate((frag, isExact, modalIdx) => {
    let root = document;
    if (modalIdx !== null) {
      const modals = Array.from(document.querySelectorAll('.ant-modal'))
        .filter((m) => m.getBoundingClientRect().width > 0);
      root = modalIdx === -1 ? modals[modals.length - 1] : modals[modalIdx];
      if (!root) return false;
    }
    const btns = Array.from(root.querySelectorAll('button')).filter((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !b.disabled;
    });
    const hit = btns.find((b) => {
      const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
      return isExact ? t === frag : t.includes(frag);
    });
    if (!hit) return false;
    hit.click();
    return true;
  }, textFragment, exact, withinModalIndex);
  if (!clicked) {
    throw new Error(`Could not find visible button matching "${textFragment}" (modal=${withinModalIndex})`);
  }
}

async function clickVisibleByAriaLabel(page, ariaLabel, { withinModalIndex = -1 } = {}) {
  const clicked = await page.evaluate((label, modalIdx) => {
    let root = document;
    if (modalIdx !== null) {
      const modals = Array.from(document.querySelectorAll('.ant-modal'))
        .filter((m) => m.getBoundingClientRect().width > 0);
      if (modals.length > 0) {
        root = modalIdx === -1 ? modals[modals.length - 1] : modals[modalIdx];
      }
    }
    const btn = Array.from(root.querySelectorAll(`button[aria-label="${label}"]`)).find((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !b.disabled;
    });
    if (!btn) return false;
    btn.click();
    return true;
  }, ariaLabel, withinModalIndex);
  if (!clicked) {
    throw new Error(`Could not find visible button[aria-label="${ariaLabel}"]`);
  }
}

async function pickFutureDateInTopModal(page, labelText) {
  const opened = await page.evaluate((needle) => {
    const modals = Array.from(document.querySelectorAll('.ant-modal')).filter((m) => m.getBoundingClientRect().width > 0);
    const root = modals.length > 0 ? modals[modals.length - 1] : document;
    const divs = Array.from(root.querySelectorAll('div, label'));
    for (const d of divs) {
      if (d.children.length === 0 && (d.textContent || '').trim().toLowerCase().includes(needle.toLowerCase())) {
        const picker = d.parentElement?.querySelector('.kiyovn-datepicker-input') || d.closest('.ant-form-item')?.querySelector('.kiyovn-datepicker-input');
        if (picker) { picker.click(); return true; }
      }
    }
    return false;
  }, labelText);
  if (!opened) throw new Error(`Could not open DatePicker for "${labelText}"`);
  await delay(200);
  await page.evaluate(() => {
    const popup = document.querySelector('.kiyovn-datepicker-popup');
    const nextYearBtn = popup?.querySelector('button[title="Năm sau"]') || popup?.querySelector('button[title="Tháng sau"]');
    if (nextYearBtn) nextYearBtn.click();
  });
  await delay(150);
  const picked = await page.evaluate(() => {
    const popup = document.querySelector('.kiyovn-datepicker-popup');
    if (!popup) return false;
    const dayBtns = Array.from(popup.querySelectorAll('button, div')).filter((el) => el.children.length === 0 && (el.textContent || '').trim() === '15' && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().width < 60);
    if (!dayBtns.length) return false;
    dayBtns[0].click();
    return true;
  });
  if (!picked) throw new Error(`Could not pick day 15 in DatePicker for "${labelText}"`);
  await delay(200);
}

async function selectDropdownOptionInTopModal(page, matchLabel, optionText) {
  const opened = await page.evaluate((needle) => {
    const modals = Array.from(document.querySelectorAll('.ant-modal'))
      .filter((m) => m.getBoundingClientRect().width > 0);
    const root = modals.length > 0 ? modals[modals.length - 1] : document;
    const labels = Array.from(root.querySelectorAll('label'));
    for (const lbl of labels) {
      if ((lbl.textContent || '').toLowerCase().includes(needle.toLowerCase())) {
        const container = lbl.closest('.ant-form-item') || lbl.parentElement?.parentElement || lbl.parentElement;
        const trigger = container?.querySelector('.ant-select, .ant-select-selector, [role="combobox"]');
        if (trigger) {
          trigger.click();
          return true;
        }
      }
    }
    return false;
  }, matchLabel);
  if (!opened) throw new Error(`Could not open Select dropdown for "${matchLabel}"`);
  await delay(250);
  const picked = await page.evaluate((optNeedle) => {
    const opts = Array.from(document.querySelectorAll('.ant-select-item, .ant-select-item-option, [role="option"]'))
      .filter((el) => el.getBoundingClientRect().width > 0);
    const hit = opts.find((el) => (el.textContent || '').toLowerCase().includes(optNeedle.toLowerCase()));
    if (!hit) return false;
    hit.click();
    return true;
  }, optionText);
  if (!picked) throw new Error(`Could not pick option "${optionText}" in dropdown "${matchLabel}"`);
  await delay(200);
}

async function fillInputInTopModalByLabelOrPlaceholder(page, matchText, value, modalTitleHint = '') {
  const result = await page.evaluate((needle, val, titleHint) => {
    const modals = Array.from(document.querySelectorAll('.ant-modal'))
      .filter((m) => m.getBoundingClientRect().width > 0);
    let root = modals.length > 0 ? modals[modals.length - 1] : document;
    if (titleHint && modals.length > 0) {
      const matchedModal = modals.find((m) => (m.querySelector('.ant-modal-title')?.textContent || '').toLowerCase().includes(titleHint.toLowerCase()));
      if (matchedModal) root = matchedModal;
    }

    const setNativeValue = (el, nextVal) => {
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      el.focus();
      if (setter) setter.call(el, String(nextVal));
      else el.value = String(nextVal);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
    };

    // 1. Try any <label> match
    const labels = Array.from(root.querySelectorAll('label'));
    for (const labelEl of labels) {
      const labelText = (labelEl.textContent || '').replace(/\s+/g, ' ').trim();
      if (labelText && labelText.toLowerCase().includes(needle.toLowerCase())) {
        const container = labelEl.closest('.ant-form-item') || labelEl.parentElement?.parentElement || labelEl.parentElement;
        const input = container?.querySelector('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([readonly]), textarea');
        if (input && input.getBoundingClientRect().width > 0 && !input.disabled) {
          setNativeValue(input, val);
          return { ok: true };
        }
      }
    }

    // 2. Try sibling div label (used in AccountingDepthPanels plain divs)
    const divs = Array.from(root.querySelectorAll('div'));
    for (const d of divs) {
      if (d.children.length === 0 && (d.textContent || '').trim().toLowerCase().includes(needle.toLowerCase())) {
        const parent = d.parentElement;
        const input = parent?.querySelector('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([readonly]), textarea');
        if (input && input.getBoundingClientRect().width > 0 && !input.disabled) {
          setNativeValue(input, val);
          return { ok: true };
        }
      }
    }

    // 3. Try placeholder match
    const inputs = Array.from(root.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([readonly]), textarea'));
    const byPh = inputs.find((el) => (el.getAttribute('placeholder') || '').toLowerCase().includes(needle.toLowerCase()) && el.getBoundingClientRect().width > 0 && !el.disabled);
    if (byPh) {
      setNativeValue(byPh, val);
      return { ok: true };
    }

    return {
      ok: false,
      modalCount: modals.length,
      modalTitles: modals.map((m) => (m.querySelector('.ant-modal-title')?.textContent || '').trim()),
      rootLabels: labels.map((l) => (l.textContent || '').trim()),
      rootInputs: Array.from(root.querySelectorAll('input, textarea')).map((el) => ({
        tag: el.tagName,
        type: el.type,
        placeholder: el.placeholder,
        disabled: el.disabled,
        readOnly: el.readOnly,
        width: el.getBoundingClientRect().width,
      })),
    };
  }, matchText, value, modalTitleHint);
  if (!result.ok) {
    throw new Error(`Could not fill input matching "${matchText}" in top modal (modals=${JSON.stringify(result.modalTitles)}, labels=${JSON.stringify(result.rootLabels)}, inputs=${JSON.stringify(result.rootInputs)})`);
  }
}

async function readInputValueInTopModalByLabel(page, matchText) {
  return page.evaluate((needle) => {
    const modals = Array.from(document.querySelectorAll('.ant-modal'))
      .filter((m) => m.getBoundingClientRect().width > 0);
    const root = modals.length > 0 ? modals[modals.length - 1] : document;
    const labels = Array.from(root.querySelectorAll('label'));
    for (const lbl of labels) {
      if ((lbl.textContent || '').trim().toLowerCase().includes(needle.toLowerCase())) {
        const container = lbl.closest('.ant-form-item') || lbl.parentElement?.parentElement || lbl.parentElement;
        const input = container?.querySelector('input, textarea');
        if (input) return input.value;
      }
    }
    const divs = Array.from(root.querySelectorAll('div'));
    for (const d of divs) {
      if (d.children.length === 0 && (d.textContent || '').trim().toLowerCase().includes(needle.toLowerCase())) {
        const input = d.parentElement?.querySelector('input, textarea');
        if (input) return input.value;
      }
    }
    return null;
  }, matchText);
}

async function countVisibleModals(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.ant-modal'))
      .filter((m) => m.getBoundingClientRect().width > 0).length
  );
}

async function waitForModalCount(page, expectedCount, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await countVisibleModals(page) === expectedCount) return;
    await delay(120);
  }
  const actual = await countVisibleModals(page);
  throw new Error(`Expected ${expectedCount} open modal(s), got ${actual}`);
}

async function loginInBrowser(page, webOrigin, email, password) {
  await page.goto(`${webOrigin}/login`, { waitUntil: 'networkidle2', timeout: 30000 });
  await page.waitForSelector('input[type="email"], input[name="email"], input[placeholder*="email" i], input[placeholder*="@"]', { timeout: 15000 });
  await page.evaluate((em, pw) => {
    const setNative = (el, val) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      el.focus();
      if (setter) setter.call(el, val);
      else el.value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const emailInput = document.querySelector('input[type="email"], input[name="email"], input[placeholder*="email" i], input[placeholder*="@"]')
      || document.querySelector('input[type="text"]');
    const passInput = document.querySelector('input[type="password"]');
    if (!emailInput || !passInput) throw new Error('Login inputs not found');
    setNative(emailInput, em);
    setNative(passInput, pw);
  }, email, password);
  await clickVisibleButtonByText(page, 'Đăng nhập');
  await page.waitForFunction(() => !window.location.pathname.includes('/login'), { timeout: 20000 });
  await delay(600);
}

async function main() {
  const workDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-phase5-pg-browser-'));
  let pg = null;
  let apiProc = null;
  let viteProc = null;
  let browser = null;
  const logs = { api: '', vite: '' };
  const results = {
    databaseEngine: 'PostgreSQL',
    scenarios: [],
    crawl: { adminTotal: 0, adminFailures: [], employeeTotal: 0, employeeFailures: [] },
    hardFailures: [],
  };

  try {
    console.log('[phase5-pg] Starting isolated ephemeral PostgreSQL 17...');
    pg = await startEphemeralPostgres();

    const apiPort = await getFreePort();
    let webPort = await getFreePort();
    while (webPort === apiPort) webPort = await getFreePort();

    const apiOrigin = `http://127.0.0.1:${apiPort}`;
    const apiBase = `${apiOrigin}/api/v1`;
    const webOrigin = `http://127.0.0.1:${webPort}`;

    const adminEmail = 'pg-admin@example.test';
    const adminPassword = 'PG-Admin-2026!Secure';

    const apiEnv = {
      ...process.env,
      USE_SQLITE: 'false',
      DATABASE_URL: pg.databaseUrl,
      PGHOST: pg.host,
      PGPORT: String(pg.port),
      PGUSER: pg.user,
      PGDATABASE: pg.database,
      PGPASSWORD: '',
      PORT: String(apiPort),
      HOST: '127.0.0.1',
      KIYOVN_DATA_DIR: workDir,
      KIYOVN_FILES_DIR: path.join(workDir, 'files'),
      SEED_ADMIN_EMAIL: adminEmail,
      SEED_ADMIN_PASSWORD: adminPassword,
      SEED_ADMIN_NAME: 'Quản Trị PostgreSQL',
      SEED_ADMIN_EMPLOYEE_CODE: 'PG-ADMIN-001',
      JWT_SECRET: 'isolated-phase5-postgres-browser-secret-2026',
      CORS_ORIGIN: webOrigin,
    };

    const seedRes = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], {
      cwd: apiDir,
      env: apiEnv,
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(seedRes.status, 0, `PG seed-admin failed: ${seedRes.stderr || seedRes.stdout}`);

    apiProc = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env: apiEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    apiProc.stdout.on('data', (d) => { logs.api = (logs.api + d).slice(-16000); });
    apiProc.stderr.on('data', (d) => { logs.api = (logs.api + d).slice(-16000); });

    const viteLaunchScript = `
      import { createServer } from 'vite';
      const server = await createServer({
        configFile: './vite.config.ts',
        server: { port: ${webPort}, strictPort: true, host: '127.0.0.1', hmr: false, watch: { ignored: ['**/*'] } },
      });
      await server.listen();
    `;
    viteProc = spawn(process.execPath, ['--input-type=module', '-e', viteLaunchScript], {
      cwd: webDir,
      env: { ...process.env, VITE_API_URL: apiBase, KIYO_API_TARGET: apiOrigin },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    viteProc.stdout.on('data', (d) => { logs.vite = (logs.vite + d).slice(-16000); });
    viteProc.stderr.on('data', (d) => { logs.vite = (logs.vite + d).slice(-16000); });

    let healthData = null;
    for (let i = 0; i < 300; i++) {
      try {
        const r = await fetch(`${apiBase}/health`);
        if (r.ok) { healthData = await r.json(); break; }
      } catch {}
      if (apiProc.exitCode !== null || i === 299) throw new Error(`API failed to start:\n${logs.api}`);
      await delay(100);
    }
    assert.equal(healthData?.status, 'ok', `Expected health status ok, got ${JSON.stringify(healthData)}`);
    assert.ok(/PostgreSQL/i.test(logs.api), `Expected API startup log to confirm PostgreSQL, got:\n${logs.api}`);
    for (let i = 0; i < 300; i++) {
      try {
        const r = await fetch(`${webOrigin}/login`);
        if (r.ok) break;
      } catch {}
      if (viteProc.exitCode !== null || i === 299) throw new Error(`Vite failed to start:\n${logs.vite}`);
      await delay(100);
    }
    console.log(`[phase5-pg] Stack ready: API=${apiOrigin} (PostgreSQL 17 port ${pg.port}), Web=${webOrigin}`);

    // Seed accounting profile + TT99 COA via API so GL postings in UI work cleanly
    const { data: loginApi } = await apiJson(apiBase, '/auth/login', {
      method: 'POST',
      body: { email: adminEmail, password: adminPassword },
    });
    const adminToken = loginApi.token;
    assert.ok(adminToken, 'Admin API token required');
    const { data: profInit } = await apiJson(apiBase, '/system/company-profile', { token: adminToken });
    const profRes = await apiJson(apiBase, '/system/company-profile', {
      method: 'PUT',
      token: adminToken,
      body: {
        ...(profInit?.profile || {}),
        companyName: 'Công ty TNHH KIYOVN PG',
        taxCode: '0012345672',
        legalForm: 'llc_single',
        companySize: 'small',
        industry: 'Công nghệ thông tin',
        accountingRegime: 'TT99',
        accountingEffectiveDate: '2026-01-01',
        fiscalYearStartMonth: 1,
        fiscalYearStartDay: 1,
        vatMethod: 'deduction',
        vatFilingPeriod: 'quarter',
      },
    });
    assert.equal(profRes.status, 200, `Accounting profile setup failed: ${JSON.stringify(profRes)}`);
    const coaRes = await apiJson(apiBase, '/finance/chart-of-accounts/templates/import', { method: 'POST', token: adminToken });
    assert.ok([200, 201].includes(coaRes.status), `COA import failed: ${JSON.stringify(coaRes)}`);

    browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });

    const pageErrors = [];
    const server5xx = [];
    page.on('pageerror', (err) => pageErrors.push({ url: page.url(), message: String(err?.message || err) }));
    page.on('response', async (res) => {
      if (res.status() >= 500) server5xx.push({ url: res.url(), status: res.status(), pageUrl: page.url() });
      if (res.status() >= 400 && res.url().includes('/api/v1/finance/')) {
        try {
          const txt = await res.text();
          console.log(`[phase5-pg] API ${res.status()} ${res.request().method()} ${res.url()}: ${txt.slice(0, 200)}`);
        } catch {}
      }
    });

    // =========================================================================
    // SCENARIO 1: Admin Login + BankAccountsModule + Department `+` + Duplicate-Name Employee `+` x2
    //             Verify draft preserved & canonical managerIds persisted in PostgreSQL
    // =========================================================================
    await loginInBrowser(page, webOrigin, adminEmail, adminPassword);
    await page.goto(`${webOrigin}/admin/finance/cash/bank`, { waitUntil: 'networkidle2', timeout: 30000 });
    await delay(500);

    await clickVisibleButtonByText(page, 'Thêm tài khoản');
    await waitForModalCount(page, 1);
    // Step 1: Select Bank (Techcombank) and click Tiếp tục
    await selectDropdownOptionInTopModal(page, 'Ngân hàng', 'Techcombank');
    await clickVisibleButtonByText(page, 'Tiếp tục', { withinModalIndex: 0 });
    await delay(300);

    // Step 2: Fill parent draft fields
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Số tài khoản', '190388899911');
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Tên chủ tài khoản', 'CONG TY KIYOVN PG');

    // Add legal entity via its + button if empty
    const clickedLegalPlus = await page.evaluate(() => {
      const btn = document.querySelector('button[title="Thêm pháp nhân mới"]');
      if (btn && btn.getBoundingClientRect().width > 0) { btn.click(); return true; }
      return false;
    });
    if (clickedLegalPlus) {
      await waitForModalCount(page, 2);
      await fillInputInTopModalByLabelOrPlaceholder(page, 'Tên', 'CÔNG TY TNHH KIYOVN PG');
      await clickVisibleButtonByText(page, 'Lưu', { withinModalIndex: -1 }).catch(async () => {
        await clickVisibleButtonByText(page, 'Thêm', { withinModalIndex: -1 });
      });
      await waitForModalCount(page, 1);
      await delay(250);
    }

    // Click `+` on DepartmentSelect inside the open Bank Account modal
    await clickVisibleByAriaLabel(page, 'Thêm phòng ban', { withinModalIndex: 0 });
    await waitForModalCount(page, 2);
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Tên phòng ban', 'Phòng Tài chính PG');
    await clickVisibleButtonByText(page, 'Lưu và chọn', { withinModalIndex: -1 });
    await waitForModalCount(page, 1);
    await delay(300);

    // Verify parent draft was NOT lost!
    const accNumAfterDept = await readInputValueInTopModalByLabel(page, 'Số tài khoản');
    const holderAfterDept = await readInputValueInTopModalByLabel(page, 'Tên chủ tài khoản');
    assert.equal(accNumAfterDept, '190388899911', 'Parent form accountNumber must not be lost after + Department');
    assert.equal(holderAfterDept, 'CONG TY KIYOVN PG', 'Parent form accountHolder must not be lost after + Department');

    // Click `+` on EmployeeSelect TWICE to create TWO employees with the EXACT SAME NAME
    const dupPassword = 'EmpPG-2026!Secure';
    for (const [idx, email] of [
      [1, 'dup1@pg.test'],
      [2, 'dup2@pg.test'],
    ]) {
      await clickVisibleByAriaLabel(page, 'Thêm nhân viên', { withinModalIndex: 0 });
      await waitForModalCount(page, 2);
      await fillInputInTopModalByLabelOrPlaceholder(page, 'Họ và tên', 'Nguyễn Văn Trùng Tên');
      await fillInputInTopModalByLabelOrPlaceholder(page, 'Email', email);
      await clickVisibleButtonByText(page, 'Thêm nhân viên', { withinModalIndex: -1 });
      await waitForModalCount(page, 1);
      await delay(400);
      assert.equal(await readInputValueInTopModalByLabel(page, 'Số tài khoản'), '190388899911', `Parent draft preserved after + Employee #${idx}`);
    }

    // Save Bank Account modal
    await clickVisibleButtonByText(page, 'Thêm tài khoản', { withinModalIndex: 0 });
    await waitForModalCount(page, 0);
    await delay(500);

    // Reload page and verify persisted in PostgreSQL via API
    await page.reload({ waitUntil: 'networkidle2' });
    const { data: banksAfter } = await apiJson(apiBase, '/finance/bank-accounts', { token: adminToken });
    const savedBank = (banksAfter.data || []).find((b) => String(b.accountNumber || '').includes('190388899911'));
    assert.ok(savedBank, 'Bank account must be persisted in PostgreSQL');
    assert.equal(savedBank.owningUnit, 'Phòng Tài chính PG', 'Auto-selected Department must persist');
    assert.equal(Array.isArray(savedBank.managerIds) ? savedBank.managerIds.length : 0, 2, `Expected 2 canonical managerIds for duplicate-name employees, got ${JSON.stringify(savedBank.managerIds)}`);
    assert.notEqual(savedBank.managerIds[0], savedBank.managerIds[1], 'Duplicate-name managers MUST have 2 distinct canonical UUIDs');
    results.scenarios.push({ name: 'BankAccount + Department + Duplicate-Name Employee x2 (PG17)', status: 'PASS', detail: `managerIds=${savedBank.managerIds.join(', ')}, owningUnit=${savedBank.owningUnit}` });
    console.log('[phase5-pg] Scenario 1 PASS: BankAccount + Department + Duplicate-Name Employee x2');

    // =========================================================================
    // SCENARIO 2: TermDeposits1281Panel + BankAccountSelect `+` on PostgreSQL
    // =========================================================================
    await clickVisibleButtonByText(page, 'Mở sổ tiền gửi 1281');
    await waitForModalCount(page, 1);
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Số tiền gốc', '100000000');
    await pickFutureDateInTopModal(page, 'Ngày đáo hạn');
    await clickVisibleByAriaLabel(page, 'Thêm tài khoản ngân hàng', { withinModalIndex: 0 });
    await waitForModalCount(page, 2);
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Tên ngân hàng', 'Vietcombank PG 1281');
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Số tài khoản', '001100889977');
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Chủ tài khoản', 'CONG TY KIYOVN PG');
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Số dư', '200000000');
    await clickVisibleButtonByText(page, 'Lưu và chọn', { withinModalIndex: -1 });
    await waitForModalCount(page, 1);
    await delay(300);
    // Verify parent principal draft preserved
    assert.equal(await readInputValueInTopModalByLabel(page, 'Số tiền gốc'), '100000000', 'Term deposit principal preserved after + BankAccount');
    await clickVisibleButtonByText(page, 'Lưu và ghi sổ 1281', { withinModalIndex: 0 });
    await waitForModalCount(page, 0);
    await delay(400);
    const { data: tdAfter } = await apiJson(apiBase, '/finance/treasury/term-deposits', { token: adminToken });
    const savedTd = (tdAfter.data || []).find((t) => String(t.bankName || '').includes('Vietcombank PG 1281'));
    assert.ok(savedTd && savedTd.bankAccountKey, `Term deposit 1281 must store canonical bankAccountKey in PostgreSQL: ${JSON.stringify(savedTd)}`);
    results.scenarios.push({ name: 'TermDeposit 1281 + BankAccountSelect `+` (PG17)', status: 'PASS', detail: `code=${savedTd.code}, bankAccountKey=${savedTd.bankAccountKey}` });
    console.log('[phase5-pg] Scenario 2 PASS: TermDeposit 1281 + BankAccountSelect +');

    // =========================================================================
    // SCENARIO 3: Cip241Panel + ProjectSelect `+` + Supplier `+` on PostgreSQL
    // =========================================================================
    await page.goto(`${webOrigin}/admin/finance/general/asset-depth`, { waitUntil: 'networkidle2', timeout: 30000 });
    await delay(500);
    await clickVisibleButtonByText(page, 'Mở dự án XDCB 241');
    await waitForModalCount(page, 1);
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Dự toán ngân sách', '150000000');

    // Click `+` on ProjectSelect
    await clickVisibleByAriaLabel(page, 'Thêm dự án hoặc công trình', { withinModalIndex: 0 });
    await waitForModalCount(page, 2);
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Tên dự án', 'Nhà xưởng PG 241');
    await clickVisibleButtonByText(page, 'Lưu và chọn', { withinModalIndex: -1 });
    await waitForModalCount(page, 1);
    await delay(300);
    assert.equal(await readInputValueInTopModalByLabel(page, 'Dự toán ngân sách'), '150000000', 'CIP 241 budget preserved after + Project');

    // Click `+` on Supplier (PartnerNameField / ContactSelect)
    await clickVisibleByAriaLabel(page, 'Thêm nhà cung cấp', { withinModalIndex: 0 });
    await waitForModalCount(page, 2);
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Tên', 'Công ty Xây dựng PG 241');
    await clickVisibleButtonByText(page, 'Lưu', { withinModalIndex: -1 });
    await waitForModalCount(page, 1);
    await delay(300);

    await clickVisibleButtonByText(page, 'Lưu dự án 241', { withinModalIndex: 0 });
    await waitForModalCount(page, 0);
    await delay(400);
    const { data: cipAfter } = await apiJson(apiBase, '/finance/assets/cip-241', { token: adminToken });
    const savedCip = (cipAfter.data || []).find((c) => c.projectName === 'Nhà xưởng PG 241');
    assert.ok(savedCip && savedCip.projectKey && savedCip.contractorId, `CIP 241 must persist canonical projectKey & contractorId in PG: ${JSON.stringify(savedCip)}`);
    results.scenarios.push({ name: 'CIP 241 + ProjectSelect `+` + Supplier `+` (PG17)', status: 'PASS', detail: `projectKey=${savedCip.projectKey}, contractorId=${savedCip.contractorId}` });
    console.log('[phase5-pg] Scenario 3 PASS: CIP 241 + ProjectSelect + Supplier +');

    // =========================================================================
    // SCENARIO 4: InventoryItemSelect `+` on ThirdPartyStockPanel (/admin/finance/inventory)
    // =========================================================================
    await page.goto(`${webOrigin}/admin/finance/inventory`, { waitUntil: 'networkidle2', timeout: 30000 });
    await delay(500);
    await clickVisibleButtonByText(page, 'Thêm phiếu theo dõi');
    await waitForModalCount(page, 1);
    await clickVisibleByAriaLabel(page, 'Thêm hàng hóa hoặc dịch vụ', { withinModalIndex: 0 });
    await waitForModalCount(page, 2);
    await fillInputInTopModalByLabelOrPlaceholder(page, 'Tên hàng hóa', 'Máy chủ Dell PG Test');
    await clickVisibleButtonByText(page, 'Lưu và chọn', { withinModalIndex: -1 });
    await waitForModalCount(page, 1);
    await delay(300);
    const { data: invAfter } = await apiJson(apiBase, '/collections/finance_inventory', { token: adminToken });
    const savedSku = (invAfter.data || []).find((i) => i.name === 'Máy chủ Dell PG Test');
    assert.ok(savedSku && savedSku.key, `InventoryItemSelect quick-create must persist SKU in PostgreSQL: ${JSON.stringify(invAfter.data)}`);
    // Close parent modal cleanly
    await clickVisibleButtonByText(page, 'Hủy', { withinModalIndex: 0 }).catch(() => {});
    results.scenarios.push({ name: 'InventoryItemSelect `+` quick-create (PG17)', status: 'PASS', detail: `sku=${savedSku.sku}, key=${savedSku.key}` });
    console.log('[phase5-pg] Scenario 4 PASS: InventoryItemSelect +');

    // =========================================================================
    // SCENARIO 5: Admin PostgreSQL UI Route Crawl (all 65 Finance + key ERP routes)
    // =========================================================================
    const { adminRoutes, employeeRoutes } = discoverPostgresCrawlRoutes();
    results.crawl.adminTotal = adminRoutes.length;
    console.log(`[phase5-pg] Crawling ${adminRoutes.length} admin routes on PostgreSQL 17...`);
    for (let i = 0; i < adminRoutes.length; i++) {
      const route = adminRoutes[i];
      const errBefore = pageErrors.length;
      const s5Before = server5xx.length;
      await page.goto(`${webOrigin}${route}`, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await delay(250);
      const bodyLen = await page.evaluate(() => (document.body.innerText || '').trim().length);
      const hasFatalText = await page.evaluate(() => /something went wrong|unexpected application error|không thể tải ứng dụng/i.test(document.body.innerText || ''));
      if (bodyLen < 20 || hasFatalText || pageErrors.length > errBefore || server5xx.length > s5Before) {
        results.crawl.adminFailures.push({
          route,
          bodyLen,
          hasFatalText,
          pageErrors: pageErrors.slice(errBefore),
          server5xx: server5xx.slice(s5Before),
        });
      }
      if ((i + 1) % 25 === 0 || i + 1 === adminRoutes.length) {
        console.log(`[phase5-pg] admin crawl ${i + 1}/${adminRoutes.length}`);
      }
    }

    // =========================================================================
    // SCENARIO 6: Restricted Employee RBAC (UI hides `+` & Backend returns 403) + Employee Crawl on PG17
    // =========================================================================
    // Activate Employee #1 cleanly via Admin API so Employee can log in
    const { data: usersList } = await apiJson(apiBase, '/users', { token: adminToken });
    const emp1 = (usersList.data || []).find((u) => u.email === 'dup1@pg.test');
    assert.ok(emp1, 'Employee dup1@pg.test must exist in PostgreSQL');
    await apiJson(apiBase, `/users/${emp1.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { isActive: true, password: dupPassword },
    });

    const { data: empLoginApi } = await apiJson(apiBase, '/auth/login', {
      method: 'POST',
      body: { email: 'dup1@pg.test', password: dupPassword },
    });
    const empToken = empLoginApi.token;
    assert.ok(empToken, 'Employee API login must succeed on PG17');

    // Direct API RBAC checks (must be 403)
    for (const [method, endpoint, payload] of [
      ['POST', '/finance/bank-accounts', { bankName: 'Blocked', accountNumber: '99998888', accountHolder: 'X', balance: 0 }],
      ['POST', '/collections/business_org_units', { record: { code: 'BLOCK', name: 'Blocked' } }],
      ['POST', '/finance/assets/cip-241', { projectName: 'Blocked' }],
      ['POST', '/finance/treasury/term-deposits', { bankName: 'Blocked', principalVnd: 1000000 }],
      ['GET', '/admin/audit-logs', undefined],
    ]) {
      const r = await apiJson(apiBase, endpoint, { method, token: empToken, body: payload });
      assert.equal(r.status, 403, `Restricted employee ${method} ${endpoint} expected 403, got ${r.status}`);
    }

    // Log out Admin in browser & log in as Employee #1
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await loginInBrowser(page, webOrigin, 'dup1@pg.test', dupPassword);

    // Employee route crawl + assert ZERO master-catalog `+` buttons rendered anywhere in DOM
    results.crawl.employeeTotal = employeeRoutes.length;
    let leakedPlusButtons = [];
    for (const route of employeeRoutes) {
      const errBefore = pageErrors.length;
      const s5Before = server5xx.length;
      await page.goto(`${webOrigin}${route}`, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await delay(220);
      const bodyLen = await page.evaluate(() => (document.body.innerText || '').trim().length);
      const plusHits = await page.evaluate(() => {
        const forbidden = ['Thêm phòng ban', 'Thêm nhân viên', 'Thêm tài khoản ngân hàng', 'Thêm tài khoản kế toán', 'Thêm dự án hoặc công trình', 'Thêm hàng hóa hoặc dịch vụ', 'Thêm tài sản', 'Thêm nhà cung cấp', 'Thêm khách hàng'];
        return Array.from(document.querySelectorAll('button[aria-label]'))
          .filter((b) => b.getBoundingClientRect().width > 0 && forbidden.includes(b.getAttribute('aria-label') || ''))
          .map((b) => b.getAttribute('aria-label'));
      });
      if (plusHits.length > 0) leakedPlusButtons.push({ route, plusHits });
      if (bodyLen < 20 || pageErrors.length > errBefore || server5xx.length > s5Before) {
        results.crawl.employeeFailures.push({ route, bodyLen, pageErrors: pageErrors.slice(errBefore), server5xx: server5xx.slice(s5Before) });
      }
    }
    assert.equal(leakedPlusButtons.length, 0, `Restricted employee must NOT see master-catalog + buttons: ${JSON.stringify(leakedPlusButtons)}`);
    results.scenarios.push({ name: 'Restricted Employee RBAC (UI hides + & API 403 on PG17)', status: 'PASS', detail: `0 leaked + buttons across ${employeeRoutes.length} employee routes, 5/5 direct API probes 403` });

    if (results.crawl.adminFailures.length > 0 || results.crawl.employeeFailures.length > 0) {
      results.hardFailures.push(...results.crawl.adminFailures, ...results.crawl.employeeFailures);
    }

    mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
    writeFileSync(REPORT_PATH, JSON.stringify(results, null, 2));
    console.log('PHASE5_POSTGRES_BROWSER_SUMMARY:', JSON.stringify({
      databaseEngine: results.databaseEngine,
      scenariosPassed: results.scenarios.filter((s) => s.status === 'PASS').length,
      scenariosTotal: results.scenarios.length,
      adminRoutesCrawled: results.crawl.adminTotal,
      adminFailures: results.crawl.adminFailures.length,
      employeeRoutesCrawled: results.crawl.employeeTotal,
      employeeFailures: results.crawl.employeeFailures.length,
      hardFailures: results.hardFailures.length,
      reportPath: REPORT_PATH,
    }));

    if (results.hardFailures.length > 0) {
      console.error('Hard failures:', JSON.stringify(results.hardFailures, null, 2));
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (viteProc) { try { viteProc.kill('SIGTERM'); } catch {} }
    if (apiProc) { try { apiProc.kill('SIGTERM'); } catch {} }
    if (pg) { try { await pg.stop(); } catch {} }
    try { rmSync(workDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('[phase5-pg] FATAL:', err);
  process.exit(1);
});
