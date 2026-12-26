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
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-phase10-alerts-${DB_MODE}-`));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'phase10-alerts.sqlite');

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
  KIYOVN_MASTER_KEY: 'phase10-alerts-isolated-test-key-0123456789abcdef',
  JWT_SECRET: 'phase10-alerts-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'phase10alertsadmin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase10AlertsAdmin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P10A',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_p10a_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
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

test(`Wave 2 Inline Context Validation (${DB_MODE})`, async () => {
  const highCash = await apiJson('/alerts/validate-inline', {
    method: 'POST',
    token: adminToken,
    body: {
      contextType: 'cash',
      draft: { transactionType: 'Chi', source: 'petty', amount: 5000000, transactionDate: '2026-12-14', note: 'Mua RAM 32GB ECC may chu' },
    },
  });
  assert.equal(highCash.status, 200);
  assert.ok(highCash.data.warnings.some((w) => w.alertCode === 'NON_CASH_VAT_THRESHOLD'));
  assert.ok(highCash.data.warnings.some((w) => w.alertCode === 'PURCHASE_PURPOSE_MISSING'));

  const belowCash = await apiJson('/alerts/validate-inline', {
    method: 'POST',
    token: adminToken,
    body: {
      contextType: 'cash',
      draft: { transactionType: 'Chi', source: 'petty', amount: 4999999, transactionDate: '2026-12-14', shopId: 'shop-kishop', note: 'Van phong pham' },
    },
  });
  assert.equal(belowCash.status, 200);
  assert.equal(belowCash.data.warnings.length, 0);

  const payrollWarn = await apiJson('/alerts/validate-inline', {
    method: 'POST',
    token: adminToken,
    body: {
      contextType: 'payroll',
      draft: { employeeJoinDate: '2026-12-12', period: '2026-12', actualWorkDays: 26, standardWorkDays: 26 },
    },
  });
  assert.equal(payrollWarn.status, 200);
  assert.ok(payrollWarn.data.warnings.some((w) => w.alertCode === 'HR_MID_MONTH_PRORATION'));
});

test(`Wave 2 Cross-Web Alert Evaluation, Auto-Close, Platform 1k Variance, Exceptions & RBAC (${DB_MODE})`, async () => {
  // 1. Seed 10M AR sale document with 6M paid -> 4M open alert
  const docId = randomUUID();
  const bank4mId = randomUUID();
  await rawRun(`
    INSERT INTO finance_documents (id, document_type, code, subtype, partner_name, amount, paid_amount, document_date, status, company_id, shop_id, created_by, created_at, updated_at)
    VALUES (?, 'sale', 'BH-P10-10M', 'Ban hang', 'Cong ty Minh Anh', 10000000, 6000000, '2026-12-01', 'Chưa thanh toán', 'comp-1', 'shop-kishop', ?, ?, ?)
  `, [docId, adminId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO tax_hub_bank_transactions (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, content, company_id, shop_id, created_at, updated_at)
    VALUES (?, 'sepay', 'FT-4M-AR', '2026-12-14', 'in', 4000000, 'BH-P10-10M', 'Tra not 4tr', 'comp-1', 'shop-kishop', ?, ?)
  `, [bank4mId, nowIso, nowIso]);

  // 2. Seed Platform / Marketplace netting mismatch: 100,000 gross - 4,000 fee = 96,000 expected vs 95,000 settled = 1,000 variance
  const evId = randomUUID();
  const bankSettleId = randomUUID();
  await rawRun(`
    INSERT INTO tax_hub_events (
      id, app_code, external_id, idempotency_key, event_type, occurred_at, payment_channel,
      gross_amount, seller_net_amount, platform_fee_amount, marketplace_vat_withheld,
      company_id, shop_id, created_at, updated_at
    ) VALUES (?, 'SHOPEE', 'SP-ORDER-999', 'idem-sp-999', 'order_paid', '2026-12-10T10:00:00Z', 'shopee',
      100000, 96000, 4000, 0, 'comp-1', 'shop-kishop', ?, ?)
  `, [evId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO tax_hub_bank_transactions (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, content, company_id, shop_id, created_at, updated_at)
    VALUES (?, 'sepay', 'FT-SP-95K', '2026-12-12', 'in', 95000, 'SP-SETTLE-999', 'Shopee payout', 'comp-1', 'shop-kishop', ?, ?)
  `, [bankSettleId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO tax_hub_intermediary_settlement_allocations (id, provider, settlement_bank_tx_id, receivable_event_id, allocated_amount, created_by, created_at)
    VALUES (?, 'shopee', ?, ?, 95000, ?, ?)
  `, [randomUUID(), bankSettleId, evId, adminId, nowIso]);

  // 3. Seed Cash Chi buying RAM hardware without asset/inventory purpose
  const cashRamId = randomUUID();
  await rawRun(`
    INSERT INTO finance_cash_transactions (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, company_id, created_by, created_at, updated_at)
    VALUES (?, 'PC-RAM-12M', 'Chi', 'bank', 'Mua thiet bi', 12000000, '2026-12-14', 'An Phat PC', 'MBBank', 'Đã hoàn thành', 'Mua 4 thanh RAM Server 64GB', 'comp-1', ?, ?, ?)
  `, [cashRamId, adminId, nowIso, nowIso]);

  // 4. Seed shop_sources with shop isolation & normal restricted employee
  const kishopId = 'shop-kishop';
  const kiyomcId = 'shop-kiyomc';
  await rawRun(`
    INSERT INTO shop_sources (id, company_id, code, name, channel_type, platform, allowed_user_ids_json, status, created_by, created_at, updated_at)
    VALUES (?, 'comp-1', 'KISHOP', 'Cua hang Kishop', 'web', 'web', ?, 'active', ?, ?, ?)
  `, [kishopId, JSON.stringify([]), adminId, nowIso, nowIso]);

  // Evaluate all alerts
  const eval1 = await apiJson('/alerts/evaluate', { method: 'POST', token: adminToken, body: {} });
  assert.equal(eval1.status, 200);
  assert.ok(eval1.data.totalActiveDetected >= 4);

  // Check AR partial alert (4M variance), platform mismatch (1k variance), bank inflow unclassified (4M), hardware purchase purpose missing
  const list1 = await apiJson('/alerts?status=open', { token: adminToken });
  assert.equal(list1.status, 200);
  const alerts1 = list1.data.alerts;
  const arAlert = alerts1.find((a) => a.ruleKey === `AR_PARTIAL_OPEN:finance_document:${docId}`);
  const netAlert = alerts1.find((a) => a.ruleKey === `PLATFORM_NET_MISMATCH:tax_hub_event:${evId}`);
  const bankInAlert = alerts1.find((a) => a.ruleKey === `BANK_INFLOW_UNCLASSIFIED:bank_transaction:${bank4mId}`);
  const hwAlert = alerts1.find((a) => a.ruleKey === `PURCHASE_PURPOSE_MISSING:cash_transaction:${cashRamId}`);

  assert.ok(arAlert, 'Expected AR partial open alert');
  assert.equal(arAlert.varianceAmount, 4000000);
  assert.ok(netAlert, 'Expected Platform 1k variance alert');
  assert.equal(netAlert.varianceAmount, 1000);
  assert.ok(bankInAlert, 'Expected unclassified bank inflow alert');
  assert.ok(hwAlert, 'Expected hardware purchase purpose alert');

  // Re-evaluate must be idempotent (openedCount === 0, zero duplicate open alerts)
  const eval2 = await apiJson('/alerts/evaluate', { method: 'POST', token: adminToken, body: {} });
  assert.equal(eval2.status, 200);
  assert.equal(eval2.data.openedCount, 0);

  // Confirm 4M link from bank4mId -> docId => both AR_PARTIAL_OPEN AND BANK_INFLOW_UNCLASSIFIED MUST AUTO-CLOSE!
  const settleRes = await apiJson('/document-links/confirm', {
    method: 'POST',
    token: adminToken,
    body: {
      companyId: 'comp-1',
      shopId: 'shop-kishop',
      sourceType: 'bank_transaction',
      sourceId: bank4mId,
      targetType: 'finance_document',
      targetId: docId,
      linkType: 'payment_settlement',
      allocatedAmount: 4000000,
    },
  });
  assert.equal(settleRes.status, 201);

  const afterAutoClose = await apiJson('/alerts?status=auto_closed', { token: adminToken });
  assert.equal(afterAutoClose.status, 200);
  assert.ok(afterAutoClose.data.alerts.some((a) => a.id === arAlert.id));
  assert.ok(afterAutoClose.data.alerts.some((a) => a.id === bankInAlert.id));

  // Grant controlled exception with expiry on hwAlert -> verify validation & expiry re-open
  const badEx = await apiJson(`/alerts/${encodeURIComponent(hwAlert.id)}/exception`, {
    method: 'POST',
    token: adminToken,
    body: { reason: 'ok', expiresAt: '2026-12-30' },
  });
  assert.equal(badEx.status, 400);

  const pastEx = await apiJson(`/alerts/${encodeURIComponent(hwAlert.id)}/exception`, {
    method: 'POST',
    token: adminToken,
    body: { reason: 'Tam cho phong IT kiem tra cau hinh', expiresAt: '2020-01-01' },
  });
  assert.equal(pastEx.status, 400);

  const goodEx = await apiJson(`/alerts/${encodeURIComponent(hwAlert.id)}/exception`, {
    method: 'POST',
    token: adminToken,
    body: { reason: 'Dang cho phong IT ban giao phieu nhap tai san RAM', expiresAt: '2027-06-30' },
  });
  assert.equal(goodEx.status, 200);
  assert.equal(goodEx.data.alert.status, 'excepted');
  const exceptionId = goodEx.data.exception.id;

  // Simulate exception expiration and run evaluate -> alert MUST re-open automatically!
  await rawRun('UPDATE alert_exceptions SET expires_at = ? WHERE id = ?', ['2020-01-01', exceptionId]);
  await apiJson('/alerts/evaluate', { method: 'POST', token: adminToken, body: {} });
  const reopenedList = await apiJson('/alerts?status=open', { token: adminToken });
  assert.ok(reopenedList.data.alerts.some((a) => a.id === hwAlert.id && a.status === 'open'));

  // RBAC: regular user without module read rights sees 0 restricted alerts & cannot grant exceptions
  const empRes = await apiJson('/users', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeCode: 'NV-P10A-USER',
      name: 'Nhan vien Han che Quyen',
      email: 'limited.p10a@example.test',
      password: 'LimitedUser@123',
      role: 'USER',
      department: 'Ban hang',
      position: 'Nhan vien',
      status: 'Chính thức',
    },
  });
  assert.equal(empRes.status, 201);
  const empLogin = await apiJson('/auth/login', {
    method: 'POST',
    body: { email: 'limited.p10a@example.test', password: 'LimitedUser@123' },
  });
  assert.equal(empLogin.status, 200);

  const empAlerts = await apiJson('/alerts?status=open', { token: empLogin.data.token });
  assert.equal(empAlerts.status, 200);
  assert.equal(empAlerts.data.alerts.length, 0, 'Restricted user without delegated module rights must not leak finance/HR alerts');

  const empGrantEx = await apiJson(`/alerts/${encodeURIComponent(hwAlert.id)}/exception`, {
    method: 'POST',
    token: empLogin.data.token,
    body: { reason: 'Co tinh vuot quyen', expiresAt: '2027-12-31' },
  });
  assert.equal(empGrantEx.status, 403);

  // Restrict kishop explicitly to adminId only, and create kiyomc allowed to empUser -> empUser accessing shop-kishop gets 403!
  const empUserId = empRes.data.employee?.id || empRes.data.user?.id || '';
  await rawRun('UPDATE shop_sources SET allowed_user_ids_json = ? WHERE id = ?', [JSON.stringify([adminId]), kishopId]);
  await rawRun(`
    INSERT INTO shop_sources (id, company_id, code, name, channel_type, platform, allowed_user_ids_json, status, created_by, created_at, updated_at)
    VALUES (?, 'comp-1', 'KIYOMC', 'Shop KiyoMC', 'other', 'game', ?, 'active', ?, ?, ?)
  `, [kiyomcId, JSON.stringify([empUserId]), adminId, nowIso, nowIso]);
  const crossShopAlertReq = await apiJson(`/alerts?shopId=${kishopId}`, { token: empLogin.data.token });
  assert.equal(crossShopAlertReq.status, 403);
});

test(`Cảnh báo chi tiền mặt không cho hủy phiếu khác đơn vị và hoàn tác cả lô (${DB_MODE})`, async () => {
  const ids = ['a-', 'b-'].map(prefix => prefix + randomUUID());
  for (const [i, id] of ids.entries()) {
    await rawRun(`INSERT INTO finance_cash_transactions
      (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, company_id, created_by, created_at, updated_at)
      VALUES (?, ?, 'Chi', 'petty', 'Chi dịch vụ', 5000000, '2026-12-14', 'Đối tác', 'Quỹ', 'Chờ duyệt', 'Thuê văn phòng', ?, ?, ?, ?)`,
    [id, 'PC-RENT-' + i, 'unit-' + i, adminId, nowIso, nowIso]);
  }
  const list = await apiJson('/alerts?status=open&refresh=1', { token: adminToken });
  const alert = list.data.alerts.find(a => a.alertCode === 'INPUT_VAT_NONCASH_RISK' && a.entityId === ids[0]);
  assert.ok(alert);
  const prefill = await apiJson(`/alerts/${alert.id}/prefill`, { token: adminToken });
  assert.deepEqual(prefill.data.affectedItems.map(item => item.entityId), [ids[0]]);
  const cancel = selected => apiJson(`/alerts/${alert.id}/quick-resolve`, {
    method: 'POST', token: adminToken,
    body: { dialogKind: 'fix_noncash_threshold_risk', values: { actionMode: 'cancel_voucher' }, selectedItemIds: selected },
  });
  const readStatus = async id => (await rawOne('SELECT status FROM finance_cash_transactions WHERE id = ?', [id])).status;
  const batch = await cancel(ids);
  assert.equal(batch.status, 409, batch.data.message);
  assert.equal(await readStatus(ids[0]), 'Chờ duyệt');
  assert.equal(await readStatus(ids[1]), 'Chờ duyệt');
  const single = await cancel([ids[0]]);
  assert.equal(single.status, 200, single.data.message);
  assert.equal(await readStatus(ids[0]), 'Đã hủy');
});

test(`Đối chiếu sao kê theo phiếu còn hiệu lực ở cả hai chiều liên kết (${DB_MODE})`, async () => {
  const fixtures = [
    { reverse: true, reserved: true },
    { reserved: true, status: 'Chờ duyệt' },
    { status: 'Đã hủy' },
    { missing: true },
    { certainty: 'suggested' },
    { linkStatus: 'unlinked' },
    { direct: true, reserved: true },
  ];
  for (const item of fixtures) {
    item.bank = randomUUID();
    item.cash = randomUUID();
    await rawRun(`INSERT INTO tax_hub_bank_transactions
      (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, content, created_at, updated_at)
      VALUES (?, 'sepay', ?, '2026-12-14', 'in', 65000, ?, 'Đối chiếu sao kê', ?, ?)`,
    [item.bank, item.bank, item.bank, nowIso, nowIso]);
    if (!item.missing) {
      await rawRun(`INSERT INTO finance_cash_transactions
        (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
         status, source_document, created_by, created_at, updated_at)
        VALUES (?, ?, 'Thu', 'bank', 'Thu tiền', 65000, '2026-12-14', 'Khách hàng', 'TGNH', ?, ?, ?, ?, ?)`,
      [item.cash, item.cash, item.status || 'Đã hoàn thành', item.direct ? 'bank-tx:' + item.bank : '', adminId, nowIso, nowIso]);
    }
    if (item.direct) continue;
    const bank = ['bank_transaction', item.bank];
    const cash = ['cash_transaction', item.cash];
    await rawRun(`INSERT INTO document_links
      (id, direction, source_type, source_id, target_type, target_id, link_type, allocated_amount, certainty, status, created_at, updated_at)
      VALUES (?, 'in', ?, ?, ?, ?, 'bank_to_cash_sync', 65000, ?, ?, ?, ?)`,
    [randomUUID(), ...(item.reverse ? [...cash, ...bank] : [...bank, ...cash]), item.certainty || 'confirmed', item.linkStatus || 'active', nowIso, nowIso]);
  }
  const alerts = await apiJson('/alerts?status=open&refresh=1', { token: adminToken });
  const preview = await apiJson('/tax-hub/bank-transactions/unposted-preview?limit=100', { token: adminToken });
  assert.equal(alerts.status, 200);
  assert.equal(preview.status, 200, preview.data.message);
  for (const item of fixtures) {
    assert.equal(alerts.data.alerts.some(a => a.alertCode === 'BANK_INFLOW_UNCLASSIFIED' && a.entityId === item.bank), !item.reserved);
    assert.equal(preview.data.items.some(row => row.bankTxId === item.bank), !item.reserved);
  }
  const reserved = fixtures.filter(item => item.reserved);
  for (const selection of [{ ids: reserved.map(row => row.bank) }, { items: reserved.map(row => ({ bankTxId: row.bank })) }]) {
    const res = await apiJson('/tax-hub/bank-transactions/post-to-cash', {
      method: 'POST', token: adminToken, body: { ...selection, skipAutoDraftEInvoice: true },
    });
    assert.equal(res.status, 200, res.data.message);
    assert.equal(res.data.skippedCount, reserved.length);
    assert.equal(res.data.postedCount, 0);
    assert.deepEqual(res.data.results.map(r => r.code).sort(), reserved.map(r => r.cash).sort());
  }
});

test(`Ghi sao kê đồng thời, khóa kỳ và hoàn tác khi ghi Sổ Cái lỗi (${DB_MODE})`, async () => {
  const addInflow = async date => {
    const id = randomUUID();
    await rawRun(`INSERT INTO tax_hub_bank_transactions
      (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, content, company_id, created_at, updated_at)
      VALUES (?, 'sepay', ?, ?, 'in', 72000, ?, 'Thu chuyển khoản', 'unit-post', ?, ?)`,
    [id, id, date, id, nowIso, nowIso]);
    return id;
  };
  const post = selection => apiJson('/tax-hub/bank-transactions/post-to-cash', {
    method: 'POST', token: adminToken, body: { ...selection, skipAutoDraftEInvoice: true },
  });
  const countCash = async id => Number((await rawOne(
    "SELECT COUNT(*) AS n FROM finance_cash_transactions WHERE source_document = ? AND status <> 'Đã hủy'", ['bank-tx:' + id],
  )).n);
  const id = await addInflow('2026-12-14');
  for (const selection of [{}, { ids: [] }, { items: [] }, { ids: [id, id] }, { ids: [id, randomUUID()] },
    { items: [{ bankTxId: id, date: '2026-02-30' }] }, { items: [{ bankTxId: id, status: 'Đã hủy' }] }]) {
    const invalid = await post(selection);
    assert.equal(invalid.status, 422, JSON.stringify(invalid.data));
  }
  assert.equal(await countCash(id), 0);
  const lockedId = await addInflow('2026-08-14');
  const key = 'finance_period_locks_v1';
  const prior = await rawOne('SELECT setting_value FROM system_settings WHERE setting_key = ?', [key]);
  await rawRun(`INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`,
  [key, JSON.stringify({ '2026-08': { level: 'hard' } }), nowIso]);
  try {
    const locked = await post({ ids: [lockedId] });
    assert.equal(locked.status, 422);
    assert.match(locked.data.message, /khóa cứng/);
    const preview = await apiJson('/tax-hub/bank-transactions/unposted-preview?limit=100', { token: adminToken });
    assert.equal(preview.data.items.find(r => r.bankTxId === lockedId).legalOk, false);
    const alertList = await apiJson('/alerts?status=open&refresh=1', { token: adminToken });
    const alert = alertList.data.alerts.find(a => a.alertCode === 'BANK_INFLOW_UNCLASSIFIED' && a.entityId === id);
    assert.ok(alert);
    const quick = await apiJson('/alerts/' + alert.id + '/quick-resolve', {
      method: 'POST', token: adminToken,
      body: { dialogKind: 'create_cash_voucher', selectedItemIds: [id, lockedId].map(x => 'bank_transaction:' + x) },
    });
    assert.equal(quick.status, 422, JSON.stringify(quick.data));
    assert.equal(await countCash(id), 0);
    assert.equal(await countCash(lockedId), 0);
  } finally {
    if (prior) await rawRun('UPDATE system_settings SET setting_value = ? WHERE setting_key = ?', [prior.setting_value, key]);
    else await rawRun('DELETE FROM system_settings WHERE setting_key = ?', [key]);
  }

  // Ép lỗi tại DB sau khi chèn phiếu, trước khi giao dịch được xác nhận.
  if (DB_MODE === 'postgres') {
    await rawRun(`CREATE FUNCTION reject_test_posting() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'test posting failure'; END; $$ LANGUAGE plpgsql`);
    await rawRun(`CREATE TRIGGER reject_test_posting BEFORE INSERT ON collection_records
      FOR EACH ROW WHEN (NEW.scope = 'finance_general_ledger') EXECUTE FUNCTION reject_test_posting()`);
  } else {
    await rawRun(`CREATE TRIGGER reject_test_posting BEFORE INSERT ON collection_records
      WHEN NEW.scope = 'finance_general_ledger' BEGIN SELECT RAISE(ABORT, 'test posting failure'); END`);
  }
  try {
    const failed = await post({ ids: [id] });
    assert.ok(failed.status >= 400, JSON.stringify(failed.data));
    assert.equal(await countCash(id), 0);
    assert.equal(await rawOne('SELECT id FROM document_links WHERE source_id = ?', [id]), null);
  } finally {
    await rawRun('DROP TRIGGER reject_test_posting' + (DB_MODE === 'postgres' ? ' ON collection_records' : ''));
    if (DB_MODE === 'postgres') await rawRun('DROP FUNCTION reject_test_posting()');
  }
  const results = await Promise.all([post({ ids: [id] }), post({ items: [{ bankTxId: id }] })]);
  for (const r of results) assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(results.reduce((sum, r) => sum + r.data.postedCount, 0), 1);
  assert.equal(results.reduce((sum, r) => sum + r.data.skippedCount, 0), 1);
  assert.equal(await countCash(id), 1);
  const cash = await rawOne('SELECT id, company_id FROM finance_cash_transactions WHERE source_document = ?', ['bank-tx:' + id]);
  assert.equal(cash.company_id, 'unit-post');
  const ledger = await rawOne("SELECT payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key = ?", ['cash-voucher:' + cash.id + ':1']);
  assert.equal(JSON.parse(ledger.payload_json).amount, 72000);
  const link = await rawOne("SELECT target_id FROM document_links WHERE link_type = 'bank_to_cash_sync' AND source_id = ?", [id]);
  assert.equal(link.target_id, cash.id);
});

test(`Không đổi vốn góp 4111 thành thặng dư vốn 4112 hoặc tự chọn loại cổ phiếu (${DB_MODE})`, async () => {
  const id = randomUUID();
  const rule = randomUUID();
  const key = 'company_profile';
  const old = await rawOne('SELECT setting_value FROM system_settings WHERE setting_key = ?', [key]);
  const profile = JSON.parse(old?.setting_value || '{}');
  await rawRun(`INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`,
  [key, JSON.stringify({ ...profile, accountingRegime: 'TT99' }), nowIso]);
  try {
    await rawRun(`INSERT INTO finance_cash_auto_rules
      (id, name, keywords, category, counter_account_code, priority, skip_einvoice_draft, created_at, updated_at)
      VALUES (?, 'Thu vốn', 'vontest', 'Nhận vốn góp', '4111', 1, 1, ?, ?)`, [rule, nowIso, nowIso]);
    await rawRun(`INSERT INTO tax_hub_bank_transactions
      (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, content, created_at, updated_at)
      VALUES (?, 'sepay', ?, '2026-12-14', 'in', 75000, ?, 'vontest', ?, ?)`, [id, id, id, nowIso, nowIso]);
    const preview = await apiJson('/tax-hub/bank-transactions/unposted-preview?limit=100', { token: adminToken });
    const item = preview.data.items.find(row => row.bankTxId === id);
    assert.equal(item.creditAccount, '4111');
    assert.equal(item.legalOk, false);
    assert.match(item.legalErrors.join(' '), /4111/);
    const post = body => apiJson('/tax-hub/bank-transactions/post-to-cash', { method: 'POST', token: adminToken, body });
    const rejected = await post({ ids: [id] });
    assert.equal(rejected.status, 422, JSON.stringify(rejected.data));
    assert.equal(await rawOne('SELECT id FROM finance_cash_transactions WHERE source_document = ?', ['bank-tx:' + id]), null);
    const manual = await post({ items: [{ ...item, creditAccount: '41112' }] });
    assert.equal(manual.status, 200, JSON.stringify(manual.data));
    assert.equal(manual.data.results[0].creditAccount, '41112');
    assert.equal(manual.data.draftEInvoiceCreatedCount, 0);
    assert.equal(manual.data.salesDocCreatedCount, 0);
  } finally {
    if (old) await rawRun('UPDATE system_settings SET setting_value = ? WHERE setting_key = ?', [old.setting_value, key]);
    else await rawRun('DELETE FROM system_settings WHERE setting_key = ?', [key]);
  }
});
