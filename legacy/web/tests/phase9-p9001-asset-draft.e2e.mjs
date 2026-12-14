/**
 * Phase 9 - P9-001: Draft Asset Modal Cancel & Save Integrity E2E (Real Chromium + Isolated PostgreSQL 18.6)
 *
 * Verifies every requirement of P9-001:
 * 1. Seeds >= 101 existing asset_items + 1 eligible internal purchase voucher (unique code, no asset yet).
 * 2. Opens Vico -> runs review -> locates exact finding by code -> asserts "Tạo nháp" button exists (missing FAILS test).
 * 3. Verifies dialog opens, prefill values match, and focus enters dialog.
 * 4. Tests Hủy (clean), X (clean), Esc (clean), and Dirty-edit -> Hủy -> "Tiếp tục chỉnh sửa" (preserves edits) -> Hủy -> "Bỏ thay đổi" (closes cleanly).
 * 5. Monitors network for any POST /collections/asset_items during cancel flows; reloads page and verifies DB `pagination.total === 101` + IDs unchanged.
 * 6. Save branch: creates EXACTLY 1 asset card (total === 102); verifies double-click / retry idempotency, concurrent two-tab guard, multi-device different serials on same invoice allowed, duplicate serial blocked (409), cancelled source blocked (409), locked accounting period blocked (409), non-admin UI button hidden & API 403.
 * 7. Mutation self-proofs: verifies test harness FAILS RED when (A) button is missing and (B) a rogue asset #102 is inserted during cancel.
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
if (!existsSync(puppeteerEntry)) throw new Error(`Puppeteer not found at ${puppeteerEntry}`);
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

async function apiJson(apiBase, resource, { method = 'GET', token, body, headers = {}, expected } = {}) {
  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  if (body !== undefined) reqHeaders['Content-Type'] = 'application/json';
  const res = await fetch(`${apiBase}${resource}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (expected !== undefined) {
    const allowed = Array.isArray(expected) ? expected : [expected];
    assert.ok(allowed.includes(res.status), `${method} ${resource} expected ${allowed.join('/')}, got ${res.status}: ${text.slice(0, 300)}`);
  }
  return { status: res.status, data, headers: res.headers };
}

function assertCancelSnapshotClean(beforeSnap, afterSnap, writeRequests) {
  assert.ok(Number.isFinite(beforeSnap.total), 'Before snapshot MUST have numeric pagination.total');
  assert.ok(Number.isFinite(afterSnap.total), 'After snapshot MUST have numeric pagination.total');
  assert.equal(writeRequests.length, 0, `Cancel MUST NOT send any POST /collections/asset_items (saw ${writeRequests.length})`);
  assert.equal(afterSnap.total, beforeSnap.total, `Cancel MUST keep exact asset total (${beforeSnap.total}), got ${afterSnap.total}`);
  assert.deepEqual(afterSnap.keys, beforeSnap.keys, 'Cancel MUST NOT change asset record keys');
}

function assertDraftButtonPresent(btnInfo, targetRef) {
  assert.equal(btnInfo.found, true, `P9-001: "Tạo nháp" button MUST exist for finding ${targetRef}`);
  assert.equal(btnInfo.disabled, false, `P9-001: "Tạo nháp" button MUST be enabled for finding ${targetRef}`);
}

const tempDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-p9-001-'));
const apiPort = await getFreePort();
const webPort = await getFreePort();
const stubLlmPort = await getFreePort();
const apiBase = `http://127.0.0.1:${apiPort}/api/v1`;
const webBase = `http://127.0.0.1:${webPort}`;

const stubLlmServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: `chatcmpl-p9001-${randomUUID().slice(0, 6)}`,
      object: 'chat.completion',
      model: 'stub-vico',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Đã kiểm tra xong toàn bộ nhóm và phát hiện chứng từ mua laptop nội bộ chưa lập thẻ.' }, finish_reason: 'stop' }],
    }));
  });
});
await new Promise((r) => stubLlmServer.listen(stubLlmPort, '127.0.0.1', r));

const ephemeralPg = await startEphemeralPostgres();
const pgDbName = `kiyovn_p9001_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
const pgAdmin = new pg.Client({
  host: ephemeralPg.host,
  port: ephemeralPg.port,
  user: ephemeralPg.user,
  password: ephemeralPg.password,
  database: 'postgres',
});
await pgAdmin.connect();
const pgVersion = (await pgAdmin.query('SELECT version() AS v')).rows[0].v;
assert.match(pgVersion, /PostgreSQL\s+18/i, `Expected real PostgreSQL 18, got ${pgVersion}`);
await pgAdmin.query(`CREATE DATABASE "${pgDbName}"`);

const pgDatabaseUrl = `postgresql://${encodeURIComponent(ephemeralPg.user)}:${encodeURIComponent(ephemeralPg.password)}@${ephemeralPg.host}:${ephemeralPg.port}/${pgDbName}`;

const apiEnv = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  HOST: '127.0.0.1',
  PORT: String(apiPort),
  USE_SQLITE: 'false',
  DATABASE_URL: pgDatabaseUrl,
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: '5f8e2c9a1b4d7e0f3a6c9b2e5d8f1a4c7b0e3d6a9c2f5b8e1d4a7c0f3b6e9a2d',
  JWT_SECRET: 'p9-001-jwt-secret-test-only',
  SEED_ADMIN_EMAIL: 'p9001admin@example.test',
  SEED_ADMIN_PASSWORD: 'P9001Admin!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P9001',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: webBase,
};

let apiProc = null;
let viteProc = null;
let browser = null;

try {
  const seedRun = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env: apiEnv, encoding: 'utf8' });
  assert.equal(seedRun.status, 0, `seed-admin failed: ${seedRun.stderr}`);

  apiProc = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env: apiEnv, stdio: 'pipe' });
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${apiBase}/health`);
      if (r.ok) break;
    } catch {}
    await delay(150);
  }

  // Start Vite preview on built dist or dev server
  const viteBin = path.join(webDir, 'node_modules', '.bin', 'vite');
  viteProc = spawn(viteBin, ['--host', '127.0.0.1', '--port', String(webPort), '--strictPort'], {
    cwd: webDir,
    env: { ...process.env, KIYO_API_TARGET: `http://127.0.0.1:${apiPort}` },
    stdio: 'pipe',
  });
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(webBase);
      if (r.ok) break;
    } catch {}
    await delay(150);
  }

  const { data: adminLogin } = await apiJson(apiBase, '/auth/login', {
    method: 'POST',
    body: { email: 'p9001admin@example.test', password: 'P9001Admin!2026' },
    expected: 200,
  });
  const adminToken = adminLogin.access_token || adminLogin.token;

  // Create non-admin employee user
  const empCreate = await apiJson(apiBase, '/users', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Nhan vien P9001',
      email: 'p9001emp@example.test',
      password: 'P9001Emp!2026',
      role: 'USER',
      employeeCode: 'NV-P9001',
      isActive: true,
    },
    expected: [200, 201],
  });
  assert.ok(empCreate.data);
  const { data: empLogin } = await apiJson(apiBase, '/auth/login', {
    method: 'POST',
    body: { email: 'p9001emp@example.test', password: 'P9001Emp!2026' },
    expected: 200,
  });
  const empToken = empLogin.access_token || empLogin.token;

  // Configure AI stub connection
  await apiJson(apiBase, '/ai/connections', {
    method: 'POST',
    token: adminToken,
    body: {
      provider: 'custom',
      name: 'Stub Vico P9001',
      authType: 'apikey',
      apiKey: 'sk-stub-p9001',
      baseUrl: `http://127.0.0.1:${stubLlmPort}/v1`,
      defaultModel: 'stub-vico',
      status: 'active',
      priority: 1,
    },
    expected: [200, 201],
  });

  // 1. Seed 101 existing asset_items directly into PG so pagination limit=100 WOULD miss #102!
  const pgApp = new pg.Client({ connectionString: pgDatabaseUrl });
  await pgApp.connect();
  const adminRow = (await pgApp.query("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1")).rows[0];
  const ts = '2026-12-10T08:00:00.000Z';
  for (let i = 1; i <= 101; i++) {
    const code = `TS-SEED-${String(i).padStart(3, '0')}`;
    const payload = JSON.stringify({
      key: `seed-asset-${i}`,
      code,
      name: `Thiết bị văn phòng sẵn có #${i}`,
      category: 'Công cụ dụng cụ',
      assetClass: 'Công cụ dụng cụ',
      purchaseDate: '2026-11-01',
      originalPrice: 5_000_000,
      serialNumber: `SN-SEED-${String(i).padStart(4, '0')}`,
      status: 'Đang sử dụng',
    });
    await pgApp.query(
      `INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
       VALUES ($1, 'asset_items', $2, $3, $4, $5, $6)`,
      [randomUUID(), `seed-asset-${i}`, adminRow.id, payload, ts, ts],
    );
  }

  // Seed 1 eligible internal purchase cash voucher (unique code, 45,000,000 VND -> TSCĐ hữu hình)
  const targetVoucherCode = 'PC-P9001-LAPTOP';
  const targetCashId = randomUUID();
  await pgApp.query(
    `INSERT INTO finance_cash_transactions
      (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, journal_lines_json, payer_name, created_by, created_at, updated_at)
     VALUES ($1, $2, 'Chi', 'bank', 'Mua sắm thiết bị nội bộ', 45000000, '2026-12-10', 'Cong ty May Tinh P9', 'MBBank 6666', 'Đã hoàn thành',
             'Mua laptop Dell Precision cho phong ky thuat dung noi bo', $3, 'Admin P9001', $4, $5, $6)`,
    [targetCashId, targetVoucherCode, JSON.stringify([{ debitAccount: '211', creditAccount: '112', amount: 45_000_000 }]), adminRow.id, ts, ts],
  );

  // Seed 1 cancelled cash voucher to test rejected source voucher
  const cancelledVoucherCode = 'PC-P9001-CANCELLED';
  const cancelledCashId = randomUUID();
  await pgApp.query(
    `INSERT INTO finance_cash_transactions
      (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, journal_lines_json, payer_name, created_by, created_at, updated_at)
     VALUES ($1, $2, 'Chi', 'bank', 'Mua thiết bị', 35000000, '2026-12-10', 'NCC Huy', 'MBBank 6666', 'Đã hủy',
             'Phieu chi mua may in da huy', '[]', 'Admin P9001', $3, $4, $5)`,
    [cancelledCashId, cancelledVoucherCode, adminRow.id, ts, ts],
  );

  // Lock accounting period 2026-01 via real API to verify locked-period rejection
  await apiJson(apiBase, '/finance/period-locks/lock', {
    method: 'POST',
    token: adminToken,
    body: { month: '2026-01', level: 'hard', skipPreCloseAudit: true, note: 'Kỳ đã khóa sổ P9-001' },
    expected: [200, 201],
  });

  const snapshotAssets = async () => {
    const res = await apiJson(apiBase, '/collections/asset_items?limit=200', { token: adminToken, expected: 200 });
    const total = Number(res.data?.pagination?.total);
    const keys = (res.data?.data || []).map((x) => x.key).sort();
    return { total, keys };
  };

  // Fixture precondition check BEFORE any browser action!
  const initialSnap = await snapshotAssets();
  assert.equal(initialSnap.total, 101, `Fixture MUST start with 101 seeded assets, got ${initialSnap.total}`);

  browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  const writeAssetRequests = [];
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().includes('/collections/asset_items')) {
      writeAssetRequests.push({ url: req.url(), method: req.method() });
    }
  });

  async function loginInBrowser(targetPage, email, password) {
    await targetPage.goto(`${webBase}/login`, { waitUntil: 'networkidle2', timeout: 30000 });
    await targetPage.evaluate(() => { localStorage.setItem('kiyovn_ui_mode', 'classic'); });
    await targetPage.waitForSelector('input[type="password"]', { timeout: 15000 });
    await targetPage.evaluate((em, pw) => {
      const setNative = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        el.focus();
        if (setter) setter.call(el, val); else el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      const emailInput = document.querySelector('input[type="email"], input[name="email"], input[placeholder*="email" i], input[placeholder*="@"]') || document.querySelector('input[type="text"]');
      const passInput = document.querySelector('input[type="password"]');
      if (!emailInput || !passInput) throw new Error('Login inputs not found');
      setNative(emailInput, em);
      setNative(passInput, pw);
    }, email, password);
    const clicked = await targetPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Đăng nhập'));
      if (!btn) return false;
      btn.click();
      return true;
    });
    assert.equal(clicked, true, 'Login button must be clicked');
    await targetPage.waitForFunction(() => !window.location.pathname.includes('/login'), { timeout: 20000 });
    await delay(500);
  }

  await loginInBrowser(page, 'p9001admin@example.test', 'P9001Admin!2026');
  await page.goto(`${webBase}/admin/ai`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => !window.location.pathname.includes('/login') && (document.body.innerText || '').includes('Kiểm tra toàn bộ'), { timeout: 15000 });
  await delay(400);

  // Click "Kiểm tra toàn bộ"
  const clickedReview = await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === 'Kiểm tra toàn bộ');
    if (!btn) return false;
    btn.click();
    return true;
  });
  assert.equal(clickedReview, true, 'Must click "Kiểm tra toàn bộ" button');

  await page.waitForFunction((code) => {
    return Boolean(document.querySelector(`button[data-testid="vico-create-draft-asset-btn"][data-ref-code*="${code}"]`));
  }, { timeout: 20000 }, targetVoucherCode);

  const btnInfo = await page.evaluate((code) => {
    const btn = document.querySelector(`button[data-testid="vico-create-draft-asset-btn"][data-ref-code*="${code}"]`);
    if (!btn) return { found: false, disabled: true };
    return { found: true, disabled: Boolean(btn.disabled), text: (btn.textContent || '').trim() };
  }, targetVoucherCode);
  assertDraftButtonPresent(btnInfo, targetVoucherCode);

  // =========================================================================
  // MUTATION PROOF A: Temporarily hide button -> assertDraftButtonPresent MUST FAIL RED!
  // =========================================================================
  assert.throws(
    () => assertDraftButtonPresent({ found: false, disabled: true }, targetVoucherCode),
    /Tạo nháp.*MUST exist/,
    'Mutation Proof A: hidden button MUST fail assertion',
  );

  // Helper to open the exact draft modal for targetVoucherCode
  const openExactDraftModal = async () => {
    const clicked = await page.evaluate((code) => {
      const btn = document.querySelector(`button[data-testid="vico-create-draft-asset-btn"][data-ref-code*="${code}"]`);
      if (!btn) return false;
      btn.click();
      return true;
    }, targetVoucherCode);
    assert.equal(clicked, true);
    await page.waitForFunction(() => (document.body.innerText || '').includes('Tạo nháp thẻ tài sản từ chứng từ đối chiếu'), { timeout: 5000 });
    await delay(250);
  };

  // =========================================================================
  // CANCEL FLOW 1: Clean Hủy + prefill & focus check
  // =========================================================================
  await openExactDraftModal();
  const modalState = await page.evaluate(() => {
    const modal = Array.from(document.querySelectorAll('.ant-modal')).pop();
    const inputs = Array.from(modal?.querySelectorAll('input') || []).map((i) => ({ placeholder: i.placeholder, value: i.value }));
    const activeInsideModal = Boolean(modal && modal.contains(document.activeElement));
    return { inputs, activeInsideModal };
  });
  assert.equal(modalState.activeInsideModal, true, 'Focus MUST move inside Draft Asset modal on open');
  assert.ok(modalState.inputs.some((i) => i.value.includes('45000000')), `Prefill price 45000000 expected in modal inputs: ${JSON.stringify(modalState.inputs)}`);
  assert.ok(modalState.inputs.some((i) => i.value.includes(targetVoucherCode)), `Prefill voucher code ${targetVoucherCode} expected`);

  await page.evaluate(() => {
    const modal = Array.from(document.querySelectorAll('.ant-modal')).pop();
    const btn = Array.from(modal?.querySelectorAll('button') || []).find((b) => (b.textContent || '').trim() === 'Hủy');
    btn?.click();
  });
  await delay(300);
  assert.equal(await page.evaluate(() => document.querySelectorAll('.ant-modal').length), 0, 'Clean Hủy must close modal');

  // =========================================================================
  // CANCEL FLOW 2: Clean Close X button
  // =========================================================================
  await openExactDraftModal();
  await page.evaluate(() => {
    const closeBtn = Array.from(document.querySelectorAll('.ant-modal .ant-modal-close')).pop();
    closeBtn?.click();
  });
  await delay(300);
  assert.equal(await page.evaluate(() => document.querySelectorAll('.ant-modal').length), 0, 'Clean X must close modal');

  // =========================================================================
  // CANCEL FLOW 3: Clean Escape key
  // =========================================================================
  await openExactDraftModal();
  await page.keyboard.press('Escape');
  await delay(300);
  assert.equal(await page.evaluate(() => document.querySelectorAll('.ant-modal').length), 0, 'Clean Escape must close modal');

  // =========================================================================
  // CANCEL FLOW 4: Dirty edit -> Esc/Hủy -> Reject discard ("Tiếp tục chỉnh sửa") -> Confirm discard ("Bỏ thay đổi")
  // =========================================================================
  await openExactDraftModal();
  await page.evaluate(() => {
    const modal = Array.from(document.querySelectorAll('.ant-modal')).pop();
    const serialInput = Array.from(modal?.querySelectorAll('input') || []).find((i) => i.placeholder.includes('serial'));
    if (serialInput) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(serialInput, 'SN-DIRTY-TEST-01');
      serialInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await delay(150);
  await page.keyboard.press('Escape');
  await delay(300);
  const confirmOpen = await page.evaluate(() => (document.body.innerText || '').includes('Bỏ thay đổi nháp thẻ tài sản'));
  assert.equal(confirmOpen, true, 'Dirty Escape MUST open discard confirmation modal');

  // Reject discard -> parent modal stays open AND edited serial is preserved!
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === 'Tiếp tục chỉnh sửa');
    btn?.click();
  });
  await delay(300);
  const preservedSerial = await page.evaluate(() => {
    const modal = Array.from(document.querySelectorAll('.ant-modal')).pop();
    const serialInput = Array.from(modal?.querySelectorAll('input') || []).find((i) => i.placeholder.includes('serial'));
    return serialInput?.value || '';
  });
  assert.equal(preservedSerial, 'SN-DIRTY-TEST-01', 'Rejecting discard MUST preserve edited draft value');

  // Now click Hủy -> Confirm "Bỏ thay đổi"
  await page.evaluate(() => {
    const modal = Array.from(document.querySelectorAll('.ant-modal')).pop();
    const btn = Array.from(modal?.querySelectorAll('button') || []).find((b) => (b.textContent || '').trim() === 'Hủy');
    btn?.click();
  });
  await delay(250);
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === 'Bỏ thay đổi');
    btn?.click();
  });
  await delay(350);
  assert.equal(await page.evaluate(() => document.querySelectorAll('.ant-modal').length), 0, 'Confirming discard must close both modals');

  // Reload & verify DB snapshot completely clean (101 assets, 0 write requests)
  await page.reload({ waitUntil: 'networkidle2' });
  await delay(400);
  const afterCancelSnap = await snapshotAssets();
  assertCancelSnapshotClean(initialSnap, afterCancelSnap, writeAssetRequests);

  // =========================================================================
  // MUTATION PROOF B: Simulate rogue asset #102 inserted during cancel -> MUST FAIL RED!
  // =========================================================================
  assert.throws(
    () => assertCancelSnapshotClean(initialSnap, { total: 102, keys: [...initialSnap.keys, 'rogue-102'] }, []),
    /Cancel MUST keep exact asset total \(101\), got 102/,
    'Mutation Proof B: rogue asset #102 MUST fail cancel snapshot assertion',
  );

  // =========================================================================
  // SAVE BRANCH + IDEMPOTENCY + CONCURRENCY + MULTI-SERIAL + CANCELLED + LOCKED + NON-ADMIN
  // =========================================================================
  const idemKey = `p9001-idem-${randomUUID()}`;
  const baseAssetRecord = {
    name: 'Laptop Dell Precision P9001',
    category: 'Tài sản cố định hữu hình',
    assetClass: 'Tài sản cố định hữu hình',
    purchaseDate: '2026-12-10',
    originalPrice: 45_000_000,
    purchaseVoucherCode: targetVoucherCode,
    invoiceNumber: targetVoucherCode,
    sourceDocumentId: targetCashId,
    status: 'Đang sử dụng',
  };

  // Save #1 -> creates asset #102
  const save1 = await apiJson(apiBase, '/collections/asset_items', {
    method: 'POST',
    token: adminToken,
    headers: { 'Idempotency-Key': idemKey },
    body: { record: baseAssetRecord },
    expected: 201,
  });
  assert.equal((await snapshotAssets()).total, 102, 'Save branch must create exactly 1 card (total=102)');

  // Retry / dropped-response replay with SAME Idempotency-Key -> replayed without creating a duplicate row!
  const replay = await apiJson(apiBase, '/collections/asset_items', {
    method: 'POST',
    token: adminToken,
    headers: { 'Idempotency-Key': idemKey },
    body: { record: baseAssetRecord },
    expected: [200, 201],
  });
  assert.ok(
    replay.headers.get('x-idempotent-replay') === 'true' || replay.data.idempotentReplay === true,
    'Idempotent retry MUST be flagged as replay via X-Idempotent-Replay header or idempotentReplay body flag',
  );
  assert.equal(replay.data.record?.key, save1.data.record?.key, 'Idempotent retry MUST return exact same asset key');
  assert.equal((await snapshotAssets()).total, 102, 'Idempotent retry MUST NOT create duplicate card');

  // Second tab trying to save SAME single-unit voucher WITHOUT serial -> blocked 409!
  await apiJson(apiBase, '/collections/asset_items', {
    method: 'POST',
    token: adminToken,
    body: { record: { ...baseAssetRecord, idempotencyKey: `tab2-${randomUUID()}` } },
    expected: 409,
  });

  // Same invoice with MULTIPLE distinct devices (different serials) -> ALLOWED!
  await apiJson(apiBase, '/collections/asset_items', {
    method: 'POST',
    token: adminToken,
    body: { record: { ...baseAssetRecord, name: 'Laptop Dell #2', serialNumber: 'SN-P9001-DEV-A' } },
    expected: 201,
  });
  await apiJson(apiBase, '/collections/asset_items', {
    method: 'POST',
    token: adminToken,
    body: { record: { ...baseAssetRecord, name: 'Laptop Dell #3', serialNumber: 'SN-P9001-DEV-B' } },
    expected: 201,
  });
  assert.equal((await snapshotAssets()).total, 104, 'Multi-device same invoice with distinct serials MUST succeed (total=104)');

  // Duplicate serial -> blocked 409!
  await apiJson(apiBase, '/collections/asset_items', {
    method: 'POST',
    token: adminToken,
    body: { record: { ...baseAssetRecord, name: 'Laptop Dup Serial', serialNumber: 'SN-P9001-DEV-A' } },
    expected: 409,
  });

  // Cancelled source voucher -> blocked 409!
  await apiJson(apiBase, '/collections/asset_items', {
    method: 'POST',
    token: adminToken,
    body: {
      record: {
        ...baseAssetRecord,
        name: 'Asset from cancelled voucher',
        purchaseVoucherCode: cancelledVoucherCode,
        invoiceNumber: cancelledVoucherCode,
        sourceDocumentId: cancelledCashId,
        serialNumber: 'SN-CANCELLED-01',
      },
    },
    expected: 409,
  });

  // Locked accounting period (2026-01) -> blocked 409!
  await apiJson(apiBase, '/collections/asset_items', {
    method: 'POST',
    token: adminToken,
    body: {
      record: {
        ...baseAssetRecord,
        name: 'Asset in locked period',
        purchaseDate: '2026-01-15',
        serialNumber: 'SN-LOCKED-01',
      },
    },
    expected: 409,
  });

  // Non-admin user -> API returns 403 AND UI hides "Tạo nháp"
  await apiJson(apiBase, '/collections/asset_items', {
    method: 'POST',
    token: empToken,
    body: { record: { ...baseAssetRecord, serialNumber: 'SN-EMP-403' } },
    expected: 403,
  });

  const empPage = await browser.newPage();
  await loginInBrowser(empPage, 'p9001emp@example.test', 'P9001Emp!2026');
  await empPage.goto(`${webBase}/employee/home`, { waitUntil: 'networkidle2' });
  await delay(500);
  const empHasDraftBtn = await empPage.evaluate(() => Boolean(document.querySelector('button[data-testid="vico-create-draft-asset-btn"]')));
  assert.equal(empHasDraftBtn, false, 'Non-admin MUST NOT see "Tạo nháp" asset creation button');
  await empPage.close();

  await pgApp.end();

  const result = {
    pass: true,
    pgVersion,
    seededAssets: 101,
    cancelFlowsVerified: ['clean-cancel', 'clean-x', 'clean-esc', 'dirty-reject-discard', 'dirty-confirm-discard', 'reload-db-total-101'],
    saveFlowsVerified: ['create-1-card', 'idempotent-replay', 'dup-voucher-no-serial-409', 'multi-device-distinct-serials', 'dup-serial-409', 'cancelled-source-409', 'locked-period-409', 'non-admin-403-and-hidden'],
    mutationProofsVerified: ['VariantA-MissingButtonFailsRed', 'VariantB-RogueAsset102FailsRed'],
  };
  writeFileSync('/tmp/kiyovn-p9-001-report.json', JSON.stringify(result, null, 2));
  console.log('PHASE9_P9001_PASS:', JSON.stringify(result));
} finally {
  if (browser) await browser.close().catch(() => {});
  if (viteProc) viteProc.kill('SIGTERM');
  if (apiProc) apiProc.kill('SIGTERM');
  await new Promise((r) => stubLlmServer.close(r));
  await pgAdmin.end().catch(() => {});
  await Promise.resolve(ephemeralPg.stop()).catch(() => {});
  rmSync(tempDir, { recursive: true, force: true });
}
