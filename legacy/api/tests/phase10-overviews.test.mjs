import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getFreePort, startEphemeralPostgres } from './helpers/ephemeral-postgres.mjs';

const DB_MODE = process.env.PHASE10_DB_MODE === 'postgres' ? 'postgres' : 'sqlite';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-phase10-w6-${DB_MODE}-`));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'phase10-w6.sqlite');

let ephemeralPg = null;
let pgAdmin = null;
let pgDbName = '';

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(apiPort),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_DB_PATH: dbPath,
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: 'phase10-w6-isolated-test-key-0123456789abcdef',
  JWT_SECRET: 'phase10-w6-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'phase10w6admin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase10W6Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P10W6',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_p10w6_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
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
  delete env.DATABASE_URL;
  delete env.PGHOST;
  delete env.PGPORT;
  delete env.PGUSER;
  delete env.PGPASSWORD;
  delete env.PGDATABASE;
}

const seedResult = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seedResult.status, 0, `seed-admin failed:\n${seedResult.stdout}\n${seedResult.stderr}`);

const apiProc = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
let apiLogs = '';
apiProc.stdout.on('data', (chunk) => { apiLogs += chunk.toString(); });
apiProc.stderr.on('data', (chunk) => { apiLogs += chunk.toString(); });

const baseUrl = `http://127.0.0.1:${apiPort}/api`;

async function waitForApi() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`API failed to start:\n${apiLogs}`);
}
await waitForApi();

after(async () => {
  apiProc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 250));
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
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

test(`Phase 10 Wave 6 (${DB_MODE}): All 9 overview domains, prior-period unavailable handling & preferences`, async () => {
  const login = await api('/auth/login', {
    method: 'POST',
    body: { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;

  const domains = [
    'executive',
    'finance',
    'einvoices',
    'commerce',
    'inventory_assets',
    'hr_payroll',
    'recruitment',
    'crm_projects',
    'portal_admin',
  ];

  const { readFileSync } = await import('node:fs');
  const menuSrc = readFileSync(path.resolve(cwd, '../web/src/data/menuData.tsx'), 'utf8');
  const validMenuRoutes = new Set([...menuSrc.matchAll(/['"](\/(?:admin|employee)\/[^'"]+)['"]/g)].map((m) => m[1].split('?')[0]));

  for (const domain of domains) {
    const res = await api(`/overviews/${domain}?period=2026-12`, { token });
    assert.equal(res.status, 200, `Domain ${domain} failed: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.data.domain, domain);
    assert.ok(res.data.data.updatedAt);
    assert.ok(Array.isArray(res.data.data.metrics) && res.data.data.metrics.length >= 3, `Domain ${domain} should return metrics`);
    for (const m of res.data.data.metrics) {
      assert.ok(m.key && m.label && m.formula && m.updatedAt, `Metric missing metadata in ${domain}`);
      if (m.drilldownRoute) {
        assert.ok(validMenuRoutes.has(m.drilldownRoute.split('?')[0]), `Nonexistent drilldownRoute ${m.drilldownRoute} in ${domain}.${m.key}`);
      }
      // When prior denominator is 0 or null, must honestly report "chưa tính được" (never NaN or fake 0%)
      if (m.priorValue === 0 || m.priorValue === null) {
        assert.equal(m.deltaPercent, null);
        assert.equal(m.deltaLabel, 'chưa tính được');
      }
    }
  }

  // Save & verify user preferences (pin/hide/order)
  const savePref = await api('/overviews/preferences', {
    method: 'PUT',
    token,
    body: { domain: 'executive', pinnedKeys: ['exec_net_revenue'], hiddenKeys: ['exec_unreconciled_bank'], orderKeys: ['exec_net_revenue', 'exec_cash_net'] },
  });
  assert.equal(savePref.status, 200);
  const reloadedExec = await api('/overviews/executive?period=2026-12', { token });
  assert.deepEqual(reloadedExec.data.data.preferences.pinnedKeys, ['exec_net_revenue']);
  assert.deepEqual(reloadedExec.data.data.preferences.hiddenKeys, ['exec_unreconciled_bank']);
});
