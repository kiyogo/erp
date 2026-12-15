import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getFreePort, startEphemeralPostgres } from './helpers/ephemeral-postgres.mjs';

const DB_MODE = process.env.PHASE10_DB_MODE === 'postgres' ? 'postgres' : 'sqlite';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-phase10-shop-${DB_MODE}-`));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'phase10-shop.sqlite');

let ephemeralPg = null;
let pgAdmin = null;
let pgClient = null;
let sqliteConn = null;
let pgDbName = '';

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(apiPort),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_DB_PATH: dbPath,
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: 'phase10-shop-isolated-test-key-0123456789abcdef',
  JWT_SECRET: 'phase10-shop-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'phase10shopadmin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase10ShopAdmin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P10S',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_p10s_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
  pgAdmin = new pg.Client({
    host: ephemeralPg.host,
    port: ephemeralPg.port,
    user: ephemeralPg.user,
    password: ephemeralPg.password,
    database: 'postgres',
  });
  await pgAdmin.connect();
  await pgAdmin.query(`CREATE DATABASE "${pgDbName}"`);
  env.USE_SQLITE = 'false';
  env.DATABASE_URL = ephemeralPg.connectionString(pgDbName);
  env.PGHOST = ephemeralPg.host;
  env.PGPORT = String(ephemeralPg.port);
  env.PGUSER = ephemeralPg.user;
  env.PGPASSWORD = ephemeralPg.password;
  env.PGDATABASE = pgDbName;
} else {
  env.USE_SQLITE = 'true';
  env.DATABASE_URL = '';
}

const seeded = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seeded.status, 0, `seed-admin failed:\n${seeded.stdout}\n${seeded.stderr}`);
if (DB_MODE === 'postgres') {
  pgClient = new pg.Client({ connectionString: env.DATABASE_URL });
  await pgClient.connect();
} else {
  sqliteConn = new DatabaseSync(dbPath);
}

async function rawRun(sqlWithQMarks, params = []) {
  if (DB_MODE === 'postgres') {
    let idx = 0;
    const pgSql = sqlWithQMarks.replace(/\?/g, () => `$${++idx}`);
    await pgClient.query(pgSql, params);
  } else {
    sqliteConn.prepare(sqlWithQMarks).run(...params);
  }
}

async function rawOne(sqlWithQMarks, params = []) {
  if (DB_MODE === 'postgres') {
    let idx = 0;
    const pgSql = sqlWithQMarks.replace(/\?/g, () => `$${++idx}`);
    const r = await pgClient.query(pgSql, params);
    return r.rows[0] || null;
  }
  return sqliteConn.prepare(sqlWithQMarks).get(...params) || null;
}

const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLogs = '';
server.stdout.on('data', (d) => { serverLogs += d.toString(); });
server.stderr.on('data', (d) => { serverLogs += d.toString(); });

async function waitForHealth() {
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${apiPort}/api/v1/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`API failed to start on ${DB_MODE}:\n${serverLogs}`);
}
await waitForHealth();

after(async () => {
  server.kill('SIGTERM');
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 2500);
    server.once('exit', () => { clearTimeout(t); resolve(); });
  });
  if (sqliteConn) { try { sqliteConn.close(); } catch {} }
  if (pgClient) { await pgClient.end().catch(() => {}); }
  if (pgAdmin) {
    try {
      await pgAdmin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [pgDbName]);
      await pgAdmin.query(`DROP DATABASE IF EXISTS "${pgDbName}"`);
    } catch {}
    await pgAdmin.end().catch(() => {});
  }
  if (ephemeralPg) { try { await ephemeralPg.stop(); } catch {} }
  rmSync(tempDir, { recursive: true, force: true });
});

async function apiJson(route, opts = {}) {
  const res = await fetch(`http://127.0.0.1:${apiPort}/api/v1${route}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

const loginRes = await apiJson('/auth/login', {
  method: 'POST',
  body: { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD },
});
assert.equal(loginRes.status, 200);
const adminToken = loginRes.data.token;
const adminRow = await rawOne('SELECT id FROM users WHERE email = ?', [env.SEED_ADMIN_EMAIL]);
const adminId = adminRow.id;
const nowIso = '2026-12-14T10:00:00.000Z';

test(`Wave 3 Shop Master CRUD, Multi-Shop Cash Split, Bulk Assign, Per-Shop P&L Report & RBAC (${DB_MODE})`, async () => {
  // 1. Seed bank account + complete company accounting profile so cash voucher creation works cleanly
  const bankAccId = randomUUID();
  await rawRun(`
    INSERT INTO finance_bank_accounts (id, bank_name, account_number, account_holder, opening_balance, status, created_by, created_at, updated_at)
    VALUES (?, 'MBBank', '6666662018', 'Cong ty KIYOVN', 5000000, 'Đang hoạt động', ?, ?, ?)
  `, [bankAccId, adminId, nowIso, nowIso]);
  const profInit = await apiJson('/system/company-profile', { token: adminToken });
  assert.equal(profInit.status, 200);
  const saveProf = await apiJson('/system/company-profile', {
    method: 'PUT',
    token: adminToken,
    body: {
      ...(profInit.data.profile || {}),
      companyName: 'Cong ty Shop Allocation P10',
      taxCode: '0012345672',
      legalForm: 'llc_single',
      companySize: 'small',
      industry: 'Thuong mai',
      accountingRegime: 'TT99',
      accountingEffectiveDate: '2026-01-01',
      fiscalYearStartMonth: 1,
      fiscalYearStartDay: 1,
      vatMethod: 'deduction',
    },
  });
  assert.equal(saveProf.status, 200);

  // 2. Create 2 shops + 1 restricted employee allowed ONLY on KISHOP
  const staffRes = await apiJson('/users', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeCode: 'NV-KISHOP-1',
      name: 'Quan ly Kishop',
      email: 'kishop.staff@example.test',
      password: 'KishopStaff@123',
      role: 'USER',
      department: 'Kinh doanh',
      position: 'Nhan vien',
      status: 'Chính thức',
    },
  });
  assert.equal(staffRes.status, 201);
  const staffId = staffRes.data.user.id;

  const createKishop = await apiJson('/shop-sources', {
    method: 'POST',
    token: adminToken,
    body: {
      code: 'KISHOP',
      name: 'Cua hang Kishop',
      channelType: 'web',
      platform: 'Web',
      defaultRevenueAccount: '511',
      allowedUserIds: [adminId, staffId],
    },
  });
  assert.equal(createKishop.status, 201);
  const kishopId = createKishop.data.shop.id;

  const createKiyomc = await apiJson('/shop-sources', {
    method: 'POST',
    token: adminToken,
    body: {
      code: 'KIYOMC',
      name: 'Cua hang KiyoMC',
      channelType: 'other',
      platform: 'Minecraft',
      defaultRevenueAccount: '5113',
      allowedUserIds: [adminId],
    },
  });
  assert.equal(createKiyomc.status, 201);
  const kiyomcId = createKiyomc.data.shop.id;

  // Duplicate code rejected 409
  const dupShop = await apiJson('/shop-sources', {
    method: 'POST',
    token: adminToken,
    body: { code: 'kishop', name: 'Trung ma' },
  });
  assert.equal(dupShop.status, 409);

  // 3. Reject mismatched split sum (650k + 300k !== 1000k)
  const badSplit = await apiJson('/finance/cash-transactions', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'Thu',
      source: 'bank',
      sourceAccountId: bankAccId,
      account: 'MBBank',
      category: 'Thu ban hang',
      amount: 1000000,
      date: '2026-12-14',
      recipientOrPayer: 'Khach le nhieu kenh',
      status: 'Chờ duyệt',
      allocations: [
        { shopId: kishopId, amount: 650000 },
        { shopId: kiyomcId, amount: 300000 },
      ],
    },
  });
  assert.equal(badSplit.status, 422);

  // 4. Reject duplicate shop inside split
  const dupAlloc = await apiJson('/finance/cash-transactions', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'Thu',
      source: 'bank',
      sourceAccountId: bankAccId,
      account: 'MBBank',
      category: 'Thu ban hang',
      amount: 1000000,
      date: '2026-12-14',
      recipientOrPayer: 'Khach le',
      status: 'Chờ duyệt',
      allocations: [
        { shopId: kishopId, amount: 600000 },
        { shopId: kishopId, amount: 400000 },
      ],
    },
  });
  assert.equal(dupAlloc.status, 422);

  // 5. Save valid multi-shop split (650k Kishop + 350k KiyoMC = 1,000k) directly in DB as completed + verify via GET and report!
  const okSplit = await apiJson('/finance/cash-transactions', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'Thu',
      source: 'bank',
      sourceAccountId: bankAccId,
      account: 'MBBank',
      category: 'Thu ban hang',
      amount: 1000000,
      date: '2026-12-14',
      recipientOrPayer: 'Dai ly da kenh',
      status: 'Chờ duyệt',
      allocations: [
        { shopId: kishopId, amount: 650000, note: 'Don Kishop' },
        { shopId: kiyomcId, amount: 350000, note: 'Don KiyoMC' },
      ],
    },
  });
  assert.equal(okSplit.status, 201);
  assert.equal(okSplit.data.transaction.allocations.length, 2);
  // Mark completed directly to verify completed shop report math without requiring PIN prompt setup in isolated test
  await rawRun("UPDATE finance_cash_transactions SET status = 'Đã hoàn thành' WHERE id = ?", [okSplit.data.transaction.id]);

  // Deleting a shop referenced in allocations MUST fail 409 SHOP_IN_USE
  const delInUse = await apiJson(`/shop-sources/${encodeURIComponent(kishopId)}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delInUse.status, 409);

  // 6. Seed an unassigned voucher and verify bulk assign
  const unassignedCashId = randomUUID();
  await rawRun(`
    INSERT INTO finance_cash_transactions (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, created_by, created_at, updated_at)
    VALUES (?, 'PT-UNASSIGNED-1', 'Thu', 'bank', 'Thu khac', 200000, '2026-12-14', 'Khach chua ro shop', 'MBBank', 'Đã hoàn thành', ?, ?, ?)
  `, [unassignedCashId, adminId, nowIso, nowIso]);

  const reportBefore = await apiJson('/shop-sources/report', { token: adminToken });
  assert.equal(reportBefore.status, 200);
  const kishopRptBefore = reportBefore.data.report.find((r) => r.shopId === kishopId);
  const kiyomcRptBefore = reportBefore.data.report.find((r) => r.shopId === kiyomcId);
  const unassignedRpt = reportBefore.data.report.find((r) => r.shopId === '__unassigned__');
  assert.equal(kishopRptBefore.cashInVnd, 650000);
  assert.equal(kiyomcRptBefore.cashInVnd, 350000);
  assert.equal(unassignedRpt.cashInVnd, 200000);

  const bulkRes = await apiJson(`/shop-sources/${encodeURIComponent(kishopId)}/bulk-assign`, {
    method: 'POST',
    token: adminToken,
    body: { cashIds: [unassignedCashId] },
  });
  assert.equal(bulkRes.status, 200);
  assert.equal(bulkRes.data.updatedCash, 1);

  const reportAfter = await apiJson('/shop-sources/report', { token: adminToken });
  const kishopRptAfter = reportAfter.data.report.find((r) => r.shopId === kishopId);
  assert.equal(kishopRptAfter.cashInVnd, 850000);

  // 7. Strict RBAC shop isolation: staffId ONLY sees KISHOP on /shop-sources, never KIYOMC, and gets 403 on write!
  const staffLogin = await apiJson('/auth/login', {
    method: 'POST',
    body: { email: 'kishop.staff@example.test', password: 'KishopStaff@123' },
  });
  const staffShops = await apiJson('/shop-sources', { token: staffLogin.data.token });
  assert.equal(staffShops.status, 200);
  assert.equal(staffShops.data.shops.length, 1);
  assert.equal(staffShops.data.shops[0].code, 'KISHOP');

  const staffCreateShop = await apiJson('/shop-sources', {
    method: 'POST',
    token: staffLogin.data.token,
    body: { code: 'HACK', name: 'Hack' },
  });
  assert.equal(staffCreateShop.status, 403);
});
