/**
 * KIYOVN ERP Phase 6 - Real Chromium Browser + Isolated PostgreSQL 17 E2E Suite
 *
 * Strictly isolated:
 * - Ephemeral PostgreSQL 17 cluster on random loopback port
 * - Isolated legacy/api server with local OpenAI-compatible stub LLM
 * - Isolated Vite dev server
 * - NEVER touches production (gp.kiyovn.fun) or shared DBs
 */

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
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
const { default: pg } = await import(pathToFileURL(path.join(apiDir, 'node_modules', 'pg', 'lib', 'index.js')).href);
const { startEphemeralPostgres } = await import(pathToFileURL(path.join(apiDir, 'tests', 'helpers', 'ephemeral-postgres.mjs')).href);

async function getFreePort() {
  const srv = createServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

async function apiJson(apiBase, resource, { method = 'GET', token, body, expected } = {}) {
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
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (expected !== undefined) {
    assert.equal(res.status, expected, `${method} ${resource} expected ${expected}, got ${res.status}: ${text.slice(0, 300)}`);
  }
  return { status: res.status, data };
}

const tempDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-phase6-browser-'));
const apiPort = await getFreePort();
const webPort = await getFreePort();
const stubLlmPort = await getFreePort();
const apiBase = `http://127.0.0.1:${apiPort}/api/v1`;
const webBase = `http://127.0.0.1:${webPort}`;

// Local OpenAI-compatible stub LLM for deterministic Chromium E2E testing
const stubLlmServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch {}
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const content = `Đã rà soát toàn bộ phân hệ trên KIYOVN ERP cho yêu cầu "${String(lastUser?.content || '')}". Phát hiện ứng viên tài sản nội bộ Laptop 18.000.000đ chưa lập thẻ và công việc quá hạn cần xử lý.`;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: `chatcmpl-${randomUUID().slice(0, 8)}`,
      object: 'chat.completion',
      model: body.model || 'stub-vico-model',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140 },
    }));
  });
});
await new Promise((resolve) => stubLlmServer.listen(stubLlmPort, '127.0.0.1', resolve));

const ephemeralPg = await startEphemeralPostgres();
const pgDbName = `kiyovn_p6web_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
const pgAdmin = new pg.Client({
  host: ephemeralPg.host,
  port: ephemeralPg.port,
  user: ephemeralPg.user,
  password: ephemeralPg.password,
  database: 'postgres',
});
await pgAdmin.connect();
await pgAdmin.query(`CREATE DATABASE "${pgDbName}"`);

const apiEnv = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(apiPort),
  HOST: '127.0.0.1',
  USE_SQLITE: 'false',
  DATABASE_URL: ephemeralPg.connectionString(pgDbName),
  PGHOST: ephemeralPg.host,
  PGPORT: String(ephemeralPg.port),
  PGUSER: ephemeralPg.user,
  PGPASSWORD: ephemeralPg.password,
  PGDATABASE: pgDbName,
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: 'phase6-browser-isolated-master-key-0123456789abcdef',
  JWT_SECRET: 'phase6-browser-isolated-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'p6admin@example.test',
  SEED_ADMIN_PASSWORD: 'P6Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P6',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: webBase,
};

let apiProc = null;
let viteProc = null;
let browser = null;

try {
  const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env: apiEnv, encoding: 'utf8', timeout: 30000 });
  assert.equal(seed.status, 0, seed.stderr || seed.stdout);
  assert.ok(seed.stdout.includes('Connected successfully to PostgreSQL'), 'API must run on isolated PostgreSQL 17');

  apiProc = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env: apiEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i += 1) {
    try {
      const r = await fetch(`${apiBase}/health`);
      if (r.ok) break;
    } catch {}
    await delay(150);
  }

  // Seed admin login + company profile + laptop 18M + overdue task + stub LLM + employee USER
  const { data: adminLogin } = await apiJson(apiBase, '/auth/login', {
    method: 'POST',
    body: { email: 'p6admin@example.test', password: 'P6Admin-Safe!2026' },
    expected: 200,
  });
  const adminToken = adminLogin.token;

  const { data: profInit } = await apiJson(apiBase, '/system/company-profile', { token: adminToken, expected: 200 });
  await apiJson(apiBase, '/system/company-profile', {
    method: 'PUT',
    token: adminToken,
    body: {
      ...profInit.profile,
      companyName: 'Công ty Cổ phần KIYOVN Phase 6',
      taxCode: '0012345672',
      legalForm: 'llc_single',
      companySize: 'small',
      industry: 'Công nghệ thông tin',
      accountingRegime: 'TT99',
      accountingEffectiveDate: '2026-01-01',
      fiscalYearStartMonth: 1,
      fiscalYearStartDay: 1,
      vatMethod: 'deduction',
    },
    expected: 200,
  });

  const { data: empCreate } = await apiJson(apiBase, '/users', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeCode: 'NV-P6-EMP',
      name: 'Trần Minh Nhân Viên',
      email: 'p6emp@example.test',
      password: 'P6Emp-Safe!2026',
      role: 'USER',
      department: 'Phòng Hành chính',
      position: 'Chuyên viên',
      status: 'Chính thức',
    },
    expected: 201,
  });
  const empId = empCreate.user?.id || empCreate.employee?.id;

  await apiJson(apiBase, '/finance/documents', {
    method: 'POST',
    token: adminToken,
    body: {
      documentType: 'purchase',
      subtype: 'Hóa đơn mua hàng',
      code: 'MH-P6-LAPTOP',
      partnerName: 'Công ty Máy tính An Phát',
      documentDate: '2026-08-10',
      amount: 18_000_000,
      vatRate: 0,
      vatAmount: 0,
      description: 'Mua 01 Laptop ThinkPad X1 dùng nội bộ',
      status: 'Đã ghi nhận',
    },
    expected: 201,
  });

  await apiJson(apiBase, '/tasks', {
    method: 'POST',
    token: adminToken,
    body: {
      taskTitle: 'Kiểm kê tài sản cuối quý',
      assigneeId: empId,
      priority: 'Cao',
      dueDate: '2026-01-15',
    },
    expected: 201,
  });

  await apiJson(apiBase, '/ai/connections', {
    method: 'POST',
    token: adminToken,
    body: {
      provider: 'custom',
      name: 'Local Stub Vico LLM',
      authType: 'apikey',
      apiKey: 'stub-local-key',
      baseUrl: `http://127.0.0.1:${stubLlmPort}/v1`,
      defaultModel: 'stub-vico-model',
      status: 'active',
      priority: 1,
    },
    expected: 201,
  });

  // Launch Vite dev server proxying /api -> apiPort
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const viteLaunchScript = `
    import { createServer } from 'vite';
    const server = await createServer({
      configFile: './vite.config.ts',
      server: { port: ${webPort}, strictPort: true, host: '127.0.0.1', hmr: false, watch: { ignored: ['**/*'] } },
    });
    await server.listen();
  `;
  viteProc = spawn(
    process.execPath,
    ['--input-type=module', '-e', viteLaunchScript],
    { cwd: webDir, env: { ...process.env, VITE_API_URL: apiBase, KIYO_API_TARGET: apiOrigin }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  for (let i = 0; i < 200; i += 1) {
    try {
      const r = await fetch(`${webBase}/login`);
      if (r.ok) break;
    } catch {}
    await delay(150);
  }

  async function loginInBrowser(page, email, password, extraInit = null) {
    await page.goto(`${webBase}/login`, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.evaluate((fnPayload) => {
      localStorage.setItem('kiyovn_ui_mode', 'classic');
      if (fnPayload?.onboardingKey) {
        localStorage.setItem(fnPayload.onboardingKey, 'true');
      }
    }, extraInit);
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
    const clickedLogin = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Đăng nhập'));
      if (!btn) return false;
      btn.click();
      return true;
    });
    assert.equal(clickedLogin, true, 'Login button must be clicked');
    await page.waitForFunction(() => !window.location.pathname.includes('/login'), { timeout: 20000 });
    await delay(600);
  }

  browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  const report = {
    dbEngine: 'postgresql-17-ephemeral',
    adminVicoDesktop: {},
    adminVicoReload: {},
    adminVicoMobile: {},
    adminCashBankSelectPlus: {},
    employeeZero403Crawl: {},
  };

  // === PART 1: Admin Vico Desktop + 1-click Suggestion + WorkspaceReviewCard + Reload + Mobile ===
  const adminPage = await browser.newPage();
  await adminPage.setViewport({ width: 1440, height: 900 });
  const adminPageErrors = [];
  const admin5xx = [];
  adminPage.on('pageerror', (err) => adminPageErrors.push(err.message));
  adminPage.on('response', (res) => {
    if (res.status() >= 500) admin5xx.push(`${res.status()} ${res.url()}`);
  });

  await loginInBrowser(adminPage, 'p6admin@example.test', 'P6Admin-Safe!2026');

  await adminPage.goto(`${webBase}/admin/ai`, { waitUntil: 'networkidle2' });
  await delay(1200);

  // Verify 4 starter chips
  const chipsFound = await adminPage.evaluate(() => {
    const bodyText = document.body.innerText || '';
    return {
      conGiChuaLam: bodyText.includes('Còn gì chưa làm?'),
      khoCoGiSai: bodyText.includes('Kho có gì sai?'),
      kiemTraThuChi: bodyText.includes('Kiểm tra thu chi'),
      viecGapHomNay: bodyText.includes('Việc gấp hôm nay'),
      hasCompetitorBranding: /chuẩn MISA|MISA AMIS/i.test(bodyText),
    };
  });
  assert.equal(chipsFound.conGiChuaLam, true, 'Missing chip: Còn gì chưa làm?');
  assert.equal(chipsFound.khoCoGiSai, true, 'Missing chip: Kho có gì sai?');
  assert.equal(chipsFound.kiemTraThuChi, true, 'Missing chip: Kiểm tra thu chi');
  assert.equal(chipsFound.viecGapHomNay, true, 'Missing chip: Việc gấp hôm nay');
  assert.equal(chipsFound.hasCompetitorBranding, false, 'Competitor branding must not appear on Vico page');

  // 1-click "Còn gì chưa làm?" chip
  const clickedChip = await adminPage.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    const target = btns.find((b) => (b.textContent || '').includes('Còn gì chưa làm?'));
    if (!target) return false;
    target.click();
    return true;
  });
  assert.equal(clickedChip, true, 'Should click "Còn gì chưa làm?" chip');

  // Wait up to 15s for WorkspaceReviewCard + Export button + Open source button
  let cardCheck = null;
  for (let i = 0; i < 60; i += 1) {
    cardCheck = await adminPage.evaluate(() => {
      const txt = document.body.innerText || '';
      return {
        hasReviewSummary: txt.includes('Kết quả rà soát') || txt.includes('phân hệ'),
        hasExportBtn: txt.includes('Xuất danh sách kiểm tra'),
        hasOpenSourceBtn: txt.includes('Mở chứng từ nguồn') || txt.includes('Tài sản và công cụ'),
        hasAssistantReply: txt.includes('KIYOVN ERP'),
        hasCompetitorBranding: /chuẩn MISA|MISA AMIS/i.test(txt),
      };
    });
    if (cardCheck.hasReviewSummary && cardCheck.hasExportBtn && cardCheck.hasAssistantReply) break;
    await delay(250);
  }
  assert.equal(cardCheck.hasReviewSummary, true, 'WorkspaceReviewCard summary must render after 1-click');
  assert.equal(cardCheck.hasExportBtn, true, 'Export checklist button must render');
  assert.equal(cardCheck.hasCompetitorBranding, false, 'No competitor branding after review');

  // Phase 8 UI checks: quick topbar buttons + Evidence Modal + Draft Asset Modal (cancel does NOT save to DB!)
  const phase8UiCheck = await adminPage.evaluate(() => {
    const txt = document.body.innerText || '';
    return {
      hasKiemTraToanBo: txt.includes('Kiểm tra toàn bộ'),
      hasViecCanXuLy: txt.includes('Việc cần xử lý'),
      hasLanKiemTraTruoc: txt.includes('Lần kiểm tra trước'),
      hasXemBangChung: txt.includes('Xem bằng chứng'),
      hasTaoNhap: txt.includes('Tạo nháp'),
    };
  });
  assert.equal(phase8UiCheck.hasKiemTraToanBo, true, 'Phase 8 topbar button "Kiểm tra toàn bộ" must render');
  assert.equal(phase8UiCheck.hasViecCanXuLy, true, 'Phase 8 topbar button "Việc cần xử lý" must render');
  assert.equal(phase8UiCheck.hasLanKiemTraTruoc, true, 'Phase 8 topbar button "Lần kiểm tra trước" must render');
  assert.equal(phase8UiCheck.hasXemBangChung, true, 'Phase 8 "Xem bằng chứng" button must render');
  await adminPage.screenshot({ path: '/tmp/kiyovn-phase8-vico-review.png', fullPage: false });

  // Open Evidence modal & verify content + screenshot + close
  const openedEvidence = await adminPage.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === 'Xem bằng chứng');
    if (!btn) return false;
    btn.click();
    return true;
  });
  assert.equal(openedEvidence, true, 'Must open Evidence modal');
  await delay(350);
  const evidenceModalVisible = await adminPage.evaluate(() => (document.body.innerText || '').includes('Bằng chứng đối chiếu'));
  assert.equal(evidenceModalVisible, true, 'Evidence modal title "Bằng chứng đối chiếu" must display');
  await adminPage.screenshot({ path: '/tmp/kiyovn-phase8-vico-evidence.png', fullPage: false });
  await adminPage.evaluate(() => {
    const closeBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === 'Đóng');
    if (closeBtn) closeBtn.click();
  });
  await delay(250);

  // Open Draft Asset modal (MANDATORY — missing button MUST FAIL test; use pagination.total, NOT limit=100 slice!)
  assert.equal(phase8UiCheck.hasTaoNhap, true, 'P9-001: "Tạo nháp" button MUST be rendered for eligible internal asset candidate');
  const beforeRes = await apiJson(apiBase, '/collections/asset_items?limit=100', { token: adminToken, expected: 200 });
  const beforeTotal = Number(beforeRes.data?.pagination?.total);
  assert.ok(Number.isFinite(beforeTotal), 'P9-001: pagination.total MUST be present on /collections/asset_items');
  const clickedDraft = await adminPage.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === 'Tạo nháp');
    if (!btn) return false;
    btn.click();
    return true;
  });
  assert.equal(clickedDraft, true, 'P9-001: Must click "Tạo nháp" button');
  await delay(350);
  const draftVisible = await adminPage.evaluate(() => (document.body.innerText || '').includes('Tạo nháp thẻ tài sản từ chứng từ đối chiếu'));
  assert.equal(draftVisible, true, 'Draft Asset modal must open');
  await adminPage.screenshot({ path: '/tmp/kiyovn-phase8-vico-draft-modal.png', fullPage: false });
  await adminPage.evaluate(() => {
    const cancelBtn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === 'Hủy');
    if (cancelBtn) cancelBtn.click();
  });
  await delay(300);
  const afterRes = await apiJson(apiBase, '/collections/asset_items?limit=100', { token: adminToken, expected: 200 });
  const afterTotal = Number(afterRes.data?.pagination?.total);
  assert.ok(Number.isFinite(afterTotal), 'P9-001: pagination.total MUST be present after cancel');
  assert.equal(afterTotal, beforeTotal, 'Canceling Draft Asset modal MUST NOT create any asset record in DB');
  const draftCanceledCleanly = afterTotal === beforeTotal;

  report.adminVicoDesktop = { chipsFound, cardCheck, phase8UiCheck, draftCanceledCleanly, pageErrors: adminPageErrors.length, http5xx: admin5xx.length };

  // Full page reload preserves conversation history
  await adminPage.reload({ waitUntil: 'networkidle2' });
  await delay(1000);
  const afterReload = await adminPage.evaluate(() => {
    const txt = document.body.innerText || '';
    return {
      preservesUserPrompt: txt.includes('Còn gì chưa làm?'),
      preservesReviewOrReply: txt.includes('KIYOVN ERP') || txt.includes('Kết quả rà soát'),
      hasCompetitorBranding: /chuẩn MISA|MISA AMIS/i.test(txt),
    };
  });
  assert.equal(afterReload.preservesUserPrompt, true, 'Reload must preserve user message in history');
  assert.equal(afterReload.preservesReviewOrReply, true, 'Reload must preserve assistant message/review');
  assert.equal(afterReload.hasCompetitorBranding, false, 'Reloaded history must not display competitor labels');
  report.adminVicoReload = afterReload;

  // Mobile 390x844 viewport check
  await adminPage.setViewport({ width: 390, height: 844 });
  await delay(400);
  const mobileMetrics = await adminPage.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    textLen: (document.body.innerText || '').trim().length,
  }));
  assert.ok(mobileMetrics.textLen > 50, 'Mobile Vico page must render content cleanly');
  assert.ok(mobileMetrics.scrollWidth - mobileMetrics.clientWidth <= 1, `P9-003: Mobile Vico page must not overflow horizontally (overflow=${mobileMetrics.scrollWidth - mobileMetrics.clientWidth}px)`);
  report.adminVicoMobile = mobileMetrics;

  // Check CashTransactionsModule BankAccountSelect `+` button (MANDATORY — no silent skip)
  await adminPage.setViewport({ width: 1440, height: 900 });
  await adminPage.goto(`${webBase}/admin/finance/cash/transactions`, { waitUntil: 'networkidle2' });
  await delay(800);
  const openedCashModal = await adminPage.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => /Lập phiếu thu|Thêm phiếu thu/i.test(b.textContent || ''));
    if (!btn) return false;
    btn.click();
    return true;
  });
  assert.equal(openedCashModal, true, 'CashTransactions modal trigger button MUST exist and open');
  await delay(500);
  const hasBankPlus = await adminPage.evaluate(() => {
    const modals = Array.from(document.querySelectorAll('.ant-modal')).filter((m) => m.getBoundingClientRect().width > 0);
    const top = modals[modals.length - 1];
    if (!top) return false;
    const plusBtns = Array.from(top.querySelectorAll('button[aria-label*="thêm"], button[title*="Thêm"], button .anticon-plus'));
    return plusBtns.length > 0;
  });
  assert.equal(hasBankPlus, true, 'CashTransactions modal must include BankAccountSelect + quick-create button');
  report.adminCashBankSelectPlus = { openedCashModal, hasBankPlus };

  assert.equal(adminPageErrors.length, 0, `Admin page errors: ${adminPageErrors.join('; ')}`);
  assert.equal(admin5xx.length, 0, `Admin 5xx errors: ${admin5xx.join('; ')}`);
  await adminPage.close();

  // === PART 2: Employee (USER) Login & Zero-403 Route Crawl ===
  const { data: empLogin } = await apiJson(apiBase, '/auth/login', {
    method: 'POST',
    body: { email: 'p6emp@example.test', password: 'P6Emp-Safe!2026' },
    expected: 200,
  });
  const empPage = await browser.newPage();
  await empPage.setViewport({ width: 1440, height: 900 });
  const emp403s = [];
  const emp5xx = [];
  const empPageErrors = [];
  empPage.on('pageerror', (err) => empPageErrors.push(err.message));
  empPage.on('response', (res) => {
    if (res.status() === 403) emp403s.push(`${res.status()} ${res.url()}`);
    if (res.status() >= 500) emp5xx.push(`${res.status()} ${res.url()}`);
  });

  await loginInBrowser(empPage, 'p6emp@example.test', 'P6Emp-Safe!2026', {
    onboardingKey: `kiyovn_emp_onboarding_done_${empLogin.user.id}`,
  });

  const employeeRoutes = [
    '/employee/home',
    '/employee/profile',
    '/employee/leaves',
    '/employee/timesheet',
    '/employee/payslips',
    '/employee/assets',
    '/employee/contracts',
    '/employee/proposals',
    '/employee/files',
  ];
  for (const r of employeeRoutes) {
    await empPage.goto(`${webBase}${r}`, { waitUntil: 'networkidle2' });
    await delay(350);
  }
  await empPage.close();

  report.employeeZero403Crawl = {
    routesVisited: employeeRoutes.length,
    http403Count: emp403s.length,
    http403Urls: emp403s,
    http5xxCount: emp5xx.length,
    pageErrorsCount: empPageErrors.length,
  };

  assert.equal(emp403s.length, 0, `Employee portal triggered unexpected 403 background calls: ${emp403s.join(', ')}`);
  assert.equal(emp5xx.length, 0, `Employee portal triggered 5xx: ${emp5xx.join(', ')}`);
  assert.equal(empPageErrors.length, 0, `Employee portal page errors: ${empPageErrors.join('; ')}`);

  const reportPath = '/tmp/kiyovn-phase6-browser-e2e-report.json';
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log('PHASE6_BROWSER_E2E_PASS:', JSON.stringify(report));
} finally {
  if (browser) await browser.close().catch(() => {});
  if (viteProc && viteProc.exitCode === null) viteProc.kill('SIGTERM');
  if (apiProc && apiProc.exitCode === null) apiProc.kill('SIGTERM');
  await new Promise((resolve) => stubLlmServer.close(resolve));
  try {
    await pgAdmin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1`, [pgDbName]);
    await pgAdmin.query(`DROP DATABASE IF EXISTS "${pgDbName}"`);
    await pgAdmin.end();
  } catch {}
  try { await ephemeralPg.stop(); } catch {}
  rmSync(tempDir, { recursive: true, force: true });
}
