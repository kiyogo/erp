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
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-p15-17-${DB_MODE}-`));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'p15-17.sqlite');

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
  KIYOVN_MASTER_KEY: 'phase15-17-isolated-test-key-0123456789abcdef',
  JWT_SECRET: 'phase15-17-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'p15admin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase15Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P15',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_p15_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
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

const seedResult = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seedResult.status, 0, seedResult.stderr);

if (DB_MODE === 'postgres') {
  pgClient = new pg.Client({ connectionString: env.DATABASE_URL });
  await pgClient.connect();
} else {
  sqliteConn = new DatabaseSync(dbPath);
}

async function rawRun(sql, params = []) {
  if (DB_MODE === 'postgres') {
    let idx = 0;
    await pgClient.query(sql.replace(/\?/g, () => `$${++idx}`), params);
  } else {
    sqliteConn.prepare(sql).run(...params);
  }
}

async function rawGet(sql, params = []) {
  if (DB_MODE === 'postgres') {
    let idx = 0;
    const r = await pgClient.query(sql.replace(/\?/g, () => `$${++idx}`), params);
    return r.rows[0] || null;
  }
  return sqliteConn.prepare(sql).get(...params) || null;
}

const apiProc = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
const baseUrl = `http://127.0.0.1:${apiPort}/api`;
for (let i = 0; i < 80; i += 1) {
  try {
    const r = await fetch(`${baseUrl}/health`);
    if (r.ok) break;
  } catch { /* wait */ }
  await new Promise((r) => setTimeout(r, 150));
}

after(async () => {
  apiProc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 250));
  if (sqliteConn) sqliteConn.close();
  if (pgClient) await pgClient.end();
  if (pgAdmin) {
    try {
      await pgAdmin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1`, [pgDbName]);
      await pgAdmin.query(`DROP DATABASE IF EXISTS "${pgDbName}"`);
    } catch { /* ignore */ }
    await pgAdmin.end();
  }
  if (ephemeralPg) await ephemeralPg.stop();
  rmSync(tempDir, { recursive: true, force: true });
});

async function api(route, { method = 'GET', token = '', body = null } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

test(`Phase 15-17 (${DB_MODE}): Unified invoices (P15-075 + anti-hardcode P15-875 + multi-company), Shop hardening & Alert exception rules`, async () => {
  const { evaluatePlatformNettingVariance } = await import('../shopSourcesEngine.mjs');
  const login = await api('/auth/login', {
    method: 'POST',
    body: { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;
  const adminRow = await rawGet('SELECT id FROM users LIMIT 1');

  const bankAccId = randomUUID();
  const nowSeedIso = new Date().toISOString();
  await rawRun(`INSERT INTO finance_bank_accounts (id, bank_name, account_number, account_holder, opening_balance, status, created_by, created_at, updated_at)
    VALUES (?, 'MBBank', '6666662018', 'Cong ty KIYOVN Test', 5000000, 'Đang hoạt động', ?, ?, ?)`,
    [bankAccId, adminRow.id, nowSeedIso, nowSeedIso]);

  const profInit = await api('/system/company-profile', { token });
  const prof = await api('/system/company-profile', {
    method: 'PUT',
    token,
    body: {
      ...(profInit.data?.profile || {}),
      companyName: 'Công ty Cổ phần KIYOVN Test',
      taxCode: '0012345672',
      legalForm: 'llc_single',
      companySize: 'small',
      industry: 'Thương mại',
      accountingRegime: 'TT99',
      accountingEffectiveDate: '2026-01-01',
      fiscalYearStartMonth: 1,
      fiscalYearStartDay: 1,
      vatMethod: 'deduction',
    },
  });
  assert.equal(prof.status, 200, `company-profile failed: ${JSON.stringify(prof.data)}`);

  // --- PHASE 15: Multi-company + P15-075 + anti-hardcode P15-875 ---
  const nowIso = new Date().toISOString();
  const inv25Id = randomUUID();
  const inv75Id = randomUUID();
  const inv875Id = randomUUID();

  await rawRun(`INSERT INTO tax_hub_einvoices (
    id, company_id, app_code, reference_code, provider, environment, template_code, invoice_series, invoice_number,
    cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount,
    buyer_json, status, created_at, updated_at
  ) VALUES (?, 'COMP-A', 'kishop', 'KIYO-KISHOP-OLD25', 'sepay', 'sandbox', '1', 'C26M', '25',
    'CQT25', '2026-12-07', 'VND', 4000, 0, 0, 4000, ?, 'replaced', ?, ?)`, [inv25Id, JSON.stringify({ name: 'Khách A' }), nowIso, nowIso]);

  await rawRun(`INSERT INTO tax_hub_einvoices (
    id, company_id, app_code, reference_code, provider, environment, template_code, invoice_series, invoice_number,
    cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount,
    buyer_json, status, parent_einvoice_id, created_at, updated_at
  ) VALUES (?, 'COMP-A', 'kishop', 'KIYO-KISHOP-XD394H5FB-TT1', 'sepay', 'sandbox', '1', 'C26M', '75',
    '00378D7C83B2464FA898112F6722A8B2BC', '2026-12-08', 'VND', 4000, 0, 0, 4000, ?, 'issued', ?, ?, ?)`,
    [inv75Id, JSON.stringify({ name: 'Bán cho người tiêu dùng' }), inv25Id, nowIso, nowIso]);

  await rawRun(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'finance_general_ledger', 'gl-p15-75', ?, ?, ?, ?)`,
    [randomUUID(), adminRow.id, JSON.stringify({
      key: 'gl-p15-75', voucherCode: 'HD-75', entryDate: '2026-12-08',
      description: 'Doanh thu HD 75', debitAccount: 'TK 131', creditAccount: 'TK 511', amount: 4000,
      status: 'Đã ghi sổ cái', sourceReference: inv75Id,
    }), nowIso, nowIso]);

  // Anti-hardcode invoice #875 in COMP-B, different amount 19,500, NO GL entry
  await rawRun(`INSERT INTO tax_hub_einvoices (
    id, company_id, app_code, reference_code, provider, environment, template_code, invoice_series, invoice_number,
    cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount,
    buyer_json, status, created_at, updated_at
  ) VALUES (?, 'COMP-B', 'otherapp', 'OTHER-INV-875', 'sepay', 'sandbox', '1', 'C26M', '875',
    'CQT875', '2026-12-09', 'VND', 19500, 0, 0, 19500, ?, 'issued', ?, ?)`,
    [inv875Id, JSON.stringify({ name: 'Công ty Đối tác B' }), nowIso, nowIso]);

  const listCompA = await api('/tax-hub/einvoices/unified?companyId=COMP-A', { token });
  assert.equal(listCompA.status, 200);
  const row75 = listCompA.data.data.find((x) => x.id === inv75Id);
  assert.ok(row75, 'Invoice #75 must appear in COMP-A');
  assert.equal(row75.postingStatus, 'posted');
  assert.equal(row75.paymentDetermination, 'undetermined');
  assert.equal(row75.paymentDeterminationLabel, 'Chưa xác định cách thanh toán');
  assert.equal(listCompA.data.data.some((x) => x.id === inv875Id), false, 'COMP-A must not see COMP-B #875');

  const listCompB = await api('/tax-hub/einvoices/unified?companyId=COMP-B', { token });
  assert.equal(listCompB.status, 200);
  const row875 = listCompB.data.data.find((x) => x.id === inv875Id);
  assert.ok(row875, 'Invoice #875 must appear in COMP-B');
  assert.equal(row875.postingStatus, 'pending');
  assert.equal(row875.paymentDetermination, 'undetermined');
  assert.equal(row875.paymentDeterminationLabel, 'Chưa xác định cách thanh toán');
  assert.equal(listCompB.data.data.some((x) => x.id === inv75Id), false, 'COMP-B must not see COMP-A #75');

  // --- PHASE 16: Multi-shop allocation guards + effective dates + internal transfer exclusion + 999/1000/1001 ---
  const shop1 = (await api('/shop-sources', { method: 'POST', token, body: { code: 'KISHOP-P16', name: 'Kishop P16', status: 'active', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' } })).data.shop;
  const shop2 = (await api('/shop-sources', { method: 'POST', token, body: { code: 'KIYOMC-P16', name: 'KiyoMC P16', status: 'active', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' } })).data.shop;
  const shopExpired = (await api('/shop-sources', { method: 'POST', token, body: { code: 'OLD-SHOP', name: 'Shop Hết Hạn', status: 'inactive', effectiveFrom: '2025-01-01', effectiveTo: '2025-12-31' } })).data.shop;

  // Off-by-1 split MUST fail (600,001 + 400,000 != 1,000,000)
  const badSplit = await api('/finance/cash-transactions', {
    method: 'POST', token,
    body: {
      type: 'Thu', source: 'bank', sourceAccountId: bankAccId, account: 'MBBank',
      category: 'Doanh thu bán hàng', amount: 1_000_000,
      date: '2026-12-10', recipientOrPayer: 'Khách hàng đa shop', status: 'Chờ duyệt',
      allocations: [{ shopId: shop1.id, amount: 600_001 }, { shopId: shop2.id, amount: 400_000 }],
    },
  });
  assert.equal(badSplit.status, 422);

  // Inactive shop MUST fail
  const badInactive = await api('/finance/cash-transactions', {
    method: 'POST', token,
    body: {
      type: 'Thu', source: 'bank', sourceAccountId: bankAccId, account: 'MBBank',
      category: 'Doanh thu bán hàng', amount: 100_000,
      date: '2026-12-10', recipientOrPayer: 'Khách', status: 'Chờ duyệt', shopId: shopExpired.id,
    },
  });
  assert.equal(badInactive.status, 422);

  // Valid split 600k + 400k succeeds
  const okSplit = await api('/finance/cash-transactions', {
    method: 'POST', token,
    body: {
      type: 'Thu', source: 'bank', sourceAccountId: bankAccId, account: 'MBBank',
      category: 'Doanh thu bán hàng', amount: 1_000_000,
      date: '2026-12-10', recipientOrPayer: 'Khách đa shop', status: 'Chờ duyệt',
      allocations: [{ shopId: shop1.id, amount: 600_000 }, { shopId: shop2.id, amount: 400_000 }],
    },
  });
  assert.equal(okSplit.status, 201, `okSplit failed: ${JSON.stringify(okSplit.data)}`);
  await rawRun("UPDATE finance_cash_transactions SET status = 'Đã hoàn thành' WHERE id = ?", [okSplit.data.transaction.id]);

  // Deleting shop2 MUST fail with 409 SHOP_IN_USE because it is referenced in allocations_json!
  const delShop2 = await api(`/shop-sources/${shop2.id}`, { method: 'DELETE', token });
  assert.equal(delShop2.status, 409);

  // Internal transfer MUST NOT inflate shop revenue cashInVnd
  const internalTx = await api('/finance/cash-transactions', {
    method: 'POST', token,
    body: {
      type: 'Thu', source: 'bank', sourceAccountId: bankAccId, account: 'MBBank',
      category: 'Chuyển tiền nội bộ', amount: 500_000,
      date: '2026-12-10', recipientOrPayer: 'Nội bộ', status: 'Chờ duyệt', shopId: shop1.id,
    },
  });
  assert.equal(internalTx.status, 201, `internalTx failed: ${JSON.stringify(internalTx.data)}`);
  await rawRun("UPDATE finance_cash_transactions SET status = 'Đã hoàn thành' WHERE id = ?", [internalTx.data.transaction.id]);

  const reportRes = await api('/shop-sources/report?dateFrom=2026-12-01&dateTo=2026-12-31', { token });
  assert.equal(reportRes.status, 200);
  const reportRows = reportRes.data.report?.rows || reportRes.data.report || [];
  const s1Row = reportRows.find((r) => r.shopId === shop1.id);
  assert.equal(s1Row.cashInVnd, 600_000, 'Internal transfer must not be counted in cashInVnd');
  assert.equal(s1Row.internalTransferVnd, 500_000);

  // Platform variance 999 / 1000 / 1001 boundaries + missing statement evidence
  const vReconciled = evaluatePlatformNettingVariance({ grossOrderVnd: 100_000, platformFeeVnd: 4_000, actualReceivedVnd: 96_000, hasStatementEvidence: true });
  assert.equal(vReconciled.status, 'reconciled');
  assert.equal(vReconciled.varianceVnd, 0);
  const vMissing = evaluatePlatformNettingVariance({ grossOrderVnd: 100_000, platformFeeVnd: 0, actualReceivedVnd: 96_000, hasStatementEvidence: false });
  assert.equal(vMissing.status, 'missing_statement_evidence');
  const v999 = evaluatePlatformNettingVariance({ grossOrderVnd: 100_000, platformFeeVnd: 4_000, actualReceivedVnd: 95_001, hasStatementEvidence: true, toleranceVnd: 1000 });
  assert.equal(v999.varianceVnd, 999);
  assert.equal(v999.withinTolerance, true);
  const v1000 = evaluatePlatformNettingVariance({ grossOrderVnd: 100_000, platformFeeVnd: 4_000, actualReceivedVnd: 95_000, hasStatementEvidence: true, toleranceVnd: 1000 });
  assert.equal(v1000.varianceVnd, 1000);
  assert.equal(v1000.withinTolerance, true);
  const v1001 = evaluatePlatformNettingVariance({ grossOrderVnd: 100_000, platformFeeVnd: 4_000, actualReceivedVnd: 94_999, hasStatementEvidence: true, toleranceVnd: 1000 });
  assert.equal(v1001.varianceVnd, 1001);
  assert.equal(v1001.withinTolerance, false);

  // --- PHASE 17: RAM multi-purpose inline validator + hard-error exception block ---
  const ramInline = await api('/alerts/validate-inline', {
    method: 'POST', token,
    body: {
      contextType: 'cash',
      draft: {
        transactionType: 'Chi', source: 'bank', amount: 1_000_000, transactionDate: '2026-12-10',
        description: 'Mua 2 thanh RAM 16GB', sourceDocumentId: 'non-existent-doc-id',
      },
    },
  });
  assert.equal(ramInline.status, 200);
  const ramWarn = ramInline.data.warnings.find((w) => w.alertCode === 'PURCHASE_PURPOSE_MISSING');
  assert.ok(ramWarn && Array.isArray(ramWarn.suggestedPurposes) && ramWarn.suggestedPurposes.length === 9);
  assert.ok(ramInline.data.warnings.some((w) => w.alertCode === 'SOURCE_DOCUMENT_NOT_FOUND'));

  // Insert a hard blocker alert and verify exception grant is STRICTLY REJECTED (409)
  const hardAlertId = randomUUID();
  await rawRun(`INSERT INTO contextual_alerts (
    id, rule_key, alert_code, module_key, severity, status, title, message, entity_type, entity_id, detected_at, updated_at
  ) VALUES (?, 'rule:unbalanced:test', 'UNBALANCED_GL', 'finance', 'blocker', 'open', 'Lệch Nợ Có', 'Bút toán mất cân đối', 'gl_entry', 'gl-1', ?, ?)`,
    [hardAlertId, nowIso, nowIso]);

  const badEx = await api(`/alerts/${hardAlertId}/exception`, {
    method: 'POST', token,
    body: { reason: 'Cố tình bỏ qua lỗi mất cân đối', expiresAt: '2027-12-31' },
  });
  assert.equal(badEx.status, 409, `Expected 409 for hard blocker exception, got ${badEx.status}: ${JSON.stringify(badEx.data)}`);
});
