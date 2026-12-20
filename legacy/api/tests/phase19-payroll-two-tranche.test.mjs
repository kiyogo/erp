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
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-p19-${DB_MODE}-`));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'p19.sqlite');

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
  KIYOVN_MASTER_KEY: 'phase19-isolated-test-key-0123456789abcdef',
  JWT_SECRET: 'phase19-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'p19admin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase19Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P19',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_p19_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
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

async function rawAll(sql, params = []) {
  if (DB_MODE === 'postgres') {
    let idx = 0;
    const r = await pgClient.query(sql.replace(/\?/g, () => `$${++idx}`), params);
    return r.rows;
  }
  return sqliteConn.prepare(sql).all(...params);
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

test(`Phase 19 (${DB_MODE}): Two-tranche salary disbursement (4M + 6M = 10M), 950k explicit bank account, over-disburse & inactive guards`, async () => {
  const login = await api('/auth/login', {
    method: 'POST',
    body: { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;

  const profInit = await api('/system/company-profile', { token });
  const saveProf = await api('/system/company-profile', {
    method: 'PUT',
    token,
    body: {
      ...(profInit.data?.profile || {}),
      companyName: 'Công ty KIYOVN Phase 19',
      taxCode: '0012345672',
      legalForm: 'llc_single',
      companySize: 'small',
      industry: 'Công nghệ',
      accountingRegime: 'TT99',
      accountingEffectiveDate: '2026-01-01',
      fiscalYearStartMonth: 1,
      fiscalYearStartDay: 1,
      vatMethod: 'deduction',
    },
  });
  assert.equal(saveProf.status, 200);
  const coaRes = await api('/finance/chart-of-accounts/templates/import', { method: 'POST', token, body: {} });
  assert.ok([200, 201].includes(coaRes.status), `COA import failed: ${JSON.stringify(coaRes.data)}`);

  // Create active bank account (balance 20M), low-balance bank account (500k), and inactive bank account
  const activeBank = (await api('/finance/bank-accounts', {
    method: 'POST', token,
    body: { bankName: 'MBBank Lương', accountNumber: '7770001111', accountHolder: 'KIYOVN', balance: 20_000_000, status: 'Đang hoạt động' },
  })).data.account;
  const lowBank = (await api('/finance/bank-accounts', {
    method: 'POST', token,
    body: { bankName: 'ACB Thấp', accountNumber: '7770002222', accountHolder: 'KIYOVN', balance: 500_000, status: 'Đang hoạt động' },
  })).data.account;
  const inactiveBank = (await api('/finance/bank-accounts', {
    method: 'POST', token,
    body: { bankName: 'VCB Ngừng', accountNumber: '7770003333', accountHolder: 'KIYOVN', balance: 50_000_000, status: 'Ngừng hoạt động' },
  })).data.account;

  const period = '12/2026';
  // Seed 2 payslips: 10,000,000 net (2-tranche test) and 950,000 net (explicit bank account test)
  const p10m = await api('/collections/payroll', {
    method: 'POST', token,
    body: { record: { key: 'slip-10m', employeeCode: 'NV-10M', employeeName: 'Nguyễn Văn Mười', department: 'CNTT', month: period, status: 'Chưa chi trả', baseSalary: 11_000_000, allowance: 500_000, bonus: 0, insuranceDeduction: 1_000_000, taxDeduction: 500_000, netSalary: 10_000_000, workDays: 22 } },
  });
  assert.equal(p10m.status, 201);
  const p950k = await api('/collections/payroll', {
    method: 'POST', token,
    body: { record: { key: 'slip-950k', employeeCode: 'NV-950K', employeeName: 'Trần Thị Chín', department: 'CNTT', month: period, status: 'Chưa chi trả', baseSalary: 1_000_000, allowance: 100_000, bonus: 0, insuranceDeduction: 100_000, taxDeduction: 50_000, netSalary: 950_000, workDays: 20 } },
  });
  assert.equal(p950k.status, 201);

  const insuranceBreakdown = {
    employerSocial: 1_750_000,
    employerHealth: 300_000,
    employerUnemployment: 150_000,
    employeeSocial: 840_000,
    employeeHealth: 160_000,
    employeeUnemployment: 100_000,
  };
  // Preview and post payroll period to GL
  const preview = await api('/finance/payroll/ledger-preview', {
    method: 'POST', token,
    body: { period, employerInsurance: 2_200_000, insuranceBreakdown, costAccount: '6421' },
  });
  assert.equal(preview.status, 200, `preview failed: ${JSON.stringify(preview.data)}`);
  const postRes = await api('/finance/payroll/ledger-post', {
    method: 'POST', token,
    body: { period, employerInsurance: 2_200_000, insuranceBreakdown, costAccount: '6421', fingerprint: preview.data.fingerprint },
  });
  assert.equal(postRes.status, 201, `post failed: ${JSON.stringify(postRes.data)}`);

  // Tranche 1: disburse 4,000,000 of 10,000,000
  const d1 = await api('/finance/payroll/slip-10m/disburse', {
    method: 'POST', token,
    body: { sourceAccountId: activeBank.key, paymentDate: '2026-12-15', settlementReference: 'PAY-10M-TRANCHE-1', amount: 4_000_000 },
  });
  assert.equal(d1.status, 201, `d1 failed: ${JSON.stringify(d1.data)}`);
  assert.equal(d1.data.payroll.status, 'Chi trả một phần');
  assert.equal(d1.data.payroll.paidAmount, 4_000_000);
  assert.equal(d1.data.payroll.remainingAmount, 6_000_000);

  const partialDeclaration = await api('/finance/pit-declaration?period=2026-12', { method: 'GET', token });
  assert.equal(partialDeclaration.status, 422);
  assert.match(partialDeclaration.data.message, /từng đợt/);
  const partialXml = await api('/tax-hub/htkk-export?form=05_KK_TNCN&period=2026-12', { method: 'GET', token });
  assert.equal(partialXml.status, 422);
  const unrelated = await api('/finance/pit-declaration?period=2026-11', { method: 'GET', token });
  assert.equal(unrelated.status, 200);

  // Over-disbursement by +1 VND (6,000,001 > 6,000,000 remaining) MUST be rejected (422)
  const dOver = await api('/finance/payroll/slip-10m/disburse', {
    method: 'POST', token,
    body: { sourceAccountId: activeBank.key, paymentDate: '2026-12-16', settlementReference: 'PAY-10M-OVER', amount: 6_000_001 },
  });
  assert.equal(dOver.status, 422);

  // Duplicate settlementReference MUST be rejected (409)
  const dDupRef = await api('/finance/payroll/slip-10m/disburse', {
    method: 'POST', token,
    body: { sourceAccountId: activeBank.key, paymentDate: '2026-12-16', settlementReference: 'PAY-10M-TRANCHE-1', amount: 1_000_000 },
  });
  assert.equal(dDupRef.status, 409);

  // Tranche 2: disburse remaining 6,000,000 -> status 'Đã chi trả', remaining 0
  const d2 = await api('/finance/payroll/slip-10m/disburse', {
    method: 'POST', token,
    body: { sourceAccountId: activeBank.key, paymentDate: '2026-12-20', settlementReference: 'PAY-10M-TRANCHE-2', amount: 6_000_000 },
  });
  assert.equal(d2.status, 201, `d2 failed: ${JSON.stringify(d2.data)}`);
  assert.equal(d2.data.payroll.status, 'Đã chi trả');
  assert.equal(d2.data.payroll.paidAmount, 10_000_000);
  assert.equal(d2.data.payroll.remainingAmount, 0);
  assert.equal(d2.data.payroll.disbursements.length, 2);

  // Verify 2 distinct document_links entries exist in DB for slip-10m
  const links = await rawAll("SELECT * FROM document_links WHERE target_type = 'payroll_payslip' AND target_id = 'slip-10m' AND status = 'active'");
  assert.equal(links.length, 2);
  assert.equal(links.reduce((s, l) => s + Number(l.allocated_amount), 0), 10_000_000);

  // Trying to disburse again after fully paid MUST fail 409
  const d3 = await api('/finance/payroll/slip-10m/disburse', {
    method: 'POST', token,
    body: { sourceAccountId: activeBank.key, paymentDate: '2026-12-21', settlementReference: 'PAY-10M-EXTRA', amount: 1 },
  });
  assert.equal(d3.status, 409);

  // Ca 950,000: inactive bank account rejected (422), insufficient balance rejected (422), valid active bank succeeds (Nợ 334 / Có 112)
  const d950Inactive = await api('/finance/payroll/slip-950k/disburse', {
    method: 'POST', token,
    body: { sourceAccountId: inactiveBank.key, paymentDate: '2026-12-15', settlementReference: 'PAY-950K-INACT' },
  });
  assert.equal(d950Inactive.status, 422);

  const d950Low = await api('/finance/payroll/slip-950k/disburse', {
    method: 'POST', token,
    body: { sourceAccountId: lowBank.key, paymentDate: '2026-12-15', settlementReference: 'PAY-950K-LOW' },
  });
  assert.equal(d950Low.status, 422);

  const d950Ok = await api('/finance/payroll/slip-950k/disburse', {
    method: 'POST', token,
    body: { sourceAccountId: activeBank.key, paymentDate: '2026-12-15', settlementReference: 'PAY-950K-OK' },
  });
  assert.equal(d950Ok.status, 201);
  assert.equal(d950Ok.data.ledgerEntry.debitAccount, 'TK 334');
  assert.ok(String(d950Ok.data.ledgerEntry.creditAccount).startsWith('TK 112'));
  assert.equal(d950Ok.data.payroll.sourceAccountId, activeBank.key);
});
