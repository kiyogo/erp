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
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-phase10-links-${DB_MODE}-`));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'phase10-links.sqlite');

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
  KIYOVN_MASTER_KEY: 'phase10-links-isolated-test-key-0123456789abcdef',
  JWT_SECRET: 'phase10-links-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'phase10admin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase10Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P10',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_phase10_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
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
  assert.ok(seeded.stdout.includes('Connected successfully to PostgreSQL'), `Expected PG connection, got: ${seeded.stdout}`);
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

let dbModuleRef = null;

after(async () => {
  server.kill('SIGTERM');
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 2500);
    server.once('exit', () => { clearTimeout(t); resolve(); });
  });
  if (dbModuleRef?.close) {
    try { await dbModuleRef.close(); } catch {}
  }
  if (sqliteConn) {
    try { sqliteConn.close(); } catch {}
  }
  if (pgClient) {
    await pgClient.end().catch(() => {});
  }
  if (pgAdmin) {
    try {
      await pgAdmin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [pgDbName]);
      await pgAdmin.query(`DROP DATABASE IF EXISTS "${pgDbName}"`);
    } catch {}
    await pgAdmin.end().catch(() => {});
  }
  if (ephemeralPg) {
    try { await ephemeralPg.stop(); } catch {}
  }
  rmSync(tempDir, { recursive: true, force: true });
});

async function apiJson(route, opts = {}) {
  const res = await fetch(`http://127.0.0.1:${apiPort}/api/v1${route}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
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
assert.equal(loginRes.status, 200, `Login failed: ${JSON.stringify(loginRes.data)}`);
const token = loginRes.data.token;
assert.ok(token, 'Expected loginRes.data.token');
const adminRow = await rawOne('SELECT id FROM users WHERE email = ?', [env.SEED_ADMIN_EMAIL]);
const adminId = adminRow.id;
const nowIso = '2026-12-14T10:00:00.000Z';

Object.assign(process.env, env);
dbModuleRef = (await import('../db.mjs')).default;
const {
  allocateProportionalVnd,
  computeDeduplicatedSettledVnd,
  computeVndEquivalent,
} = await import('../documentLinksEngine.mjs');

test('Wave 1 Pure Helpers: integer VND allocation, FX unknown guard, bank/cash double-count prevention', () => {
  const split = allocateProportionalVnd(100000, [1, 1, 1]);
  assert.deepEqual(split, [33334, 33333, 33333]);
  assert.equal(split.reduce((a, b) => a + b, 0), 100000);

  const fxMissing = computeVndEquivalent({ amount: 500, currency: 'USD', exchangeRate: 0 });
  assert.equal(fxMissing.status, 'unknown');
  assert.equal(fxMissing.vndAmount, null);

  const fxValid = computeVndEquivalent({ amount: 100.5, currency: 'USD', exchangeRate: 25450 });
  assert.equal(fxValid.status, 'converted');
  assert.equal(fxValid.vndAmount, 2557725);

  const dedup = computeDeduplicatedSettledVnd([
    { source_type: 'bank_transaction', source_id: 'bank-1', target_type: 'tax_hub_einvoice', target_id: 'inv-1', link_type: 'payment_settlement', status: 'active', allocated_amount: 500000 },
    { source_type: 'cash_transaction', source_id: 'cash-1', target_type: 'tax_hub_einvoice', target_id: 'inv-1', link_type: 'payment_settlement', status: 'active', allocated_amount: 500000 },
  ], { cashToBankMap: new Map([['cash-1', 'bank-1']]) });
  assert.equal(dedup.settledVnd, 500000);
  assert.equal(dedup.deduplicatedBankCashPairs, 1);
});

test('Wave 1 Live Invoice #75 Fix: GL posted state, replacement chain (#25 -> #75), and undetermined payment label', async () => {
  const inv25Id = randomUUID();
  const inv75Id = randomUUID();

  await rawRun(`
    INSERT INTO tax_hub_einvoices (
      id, app_code, external_id, reference_code, provider, environment, template_code,
      invoice_series, invoice_number, cqt_code, issued_date, currency, subtotal_amount,
      vat_rate, vat_amount, total_amount, buyer_json, items_json, status,
      company_id, shop_id, created_at, updated_at
    ) VALUES (?, 'SEPAY_SYNC', 'XD394H5FB', 'KIYO-KISHOP-XD394H5FB', 'sepay', 'production', '1',
      'C26TKN', '25', '00378CQT25', '2026-12-01', 'VND', 3636, 10, 364, 4000,
      ?, ?, 'replaced', 'comp-a', 'shop-kishop', ?, ?)
  `, [
    inv25Id,
    JSON.stringify({ name: 'Bán cho người tiêu dùng' }),
    JSON.stringify([{ name: 'Phí sàn thương mại điện tử', amount: 3636, vatAmount: 364 }]),
    nowIso,
    nowIso,
  ]);

  await rawRun(`
    INSERT INTO tax_hub_einvoices (
      id, app_code, external_id, reference_code, provider, environment, template_code,
      invoice_series, invoice_number, cqt_code, issued_date, currency, subtotal_amount,
      vat_rate, vat_amount, total_amount, buyer_json, items_json, status, parent_einvoice_id,
      company_id, shop_id, created_at, updated_at
    ) VALUES (?, 'SEPAY_SYNC', 'XD394H5FB-TT1', 'KIYO-KISHOP-XD394H5FB-TT1', 'sepay', 'production', '1',
      'C26TKN', '75', '00378D7C83B2464FA898112F6722A8B2BC', '2026-12-08', 'VND', 3636, 10, 364, 4000,
      ?, ?, 'issued', ?, 'comp-a', 'shop-kishop', ?, ?)
  `, [
    inv75Id,
    JSON.stringify({ name: 'Bán cho người tiêu dùng' }),
    JSON.stringify([{ name: 'Phí sàn thương mại điện tử', amount: 3636, vatAmount: 364 }]),
    inv25Id,
    nowIso,
    nowIso,
  ]);

  // Seed existing finance_general_ledger rows matching real DB format (einvoice:<id>:rev & :vat)
  await rawRun(`
    INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)
  `, [
    randomUUID(),
    `einvoice:${inv75Id}:rev`,
    adminId,
    JSON.stringify({ documentCode: 'C26TKN75', postingDate: '2026-12-08', debitAccount: '131', creditAccount: '511', amount: 3636, description: 'Doanh thu phi san HD 75' }),
    nowIso,
    nowIso,
  ]);
  await rawRun(`
    INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)
  `, [
    randomUUID(),
    `einvoice:${inv75Id}:vat`,
    adminId,
    JSON.stringify({ documentCode: 'C26TKN75', postingDate: '2026-12-08', debitAccount: '131', creditAccount: '33311', amount: 364, description: 'Thue GTGT dau ra HD 75' }),
    nowIso,
    nowIso,
  ]);

  const unifiedRes = await apiJson('/tax-hub/einvoices/unified?search=XD394H5FB-TT1', { token });
  assert.equal(unifiedRes.status, 200);
  const inv75Row = unifiedRes.data.data.find((d) => d.id === inv75Id);
  assert.ok(inv75Row, 'Expected invoice #75 in unified list');
  assert.equal(inv75Row.postingStatus, 'posted', '#75 MUST reflect posted GL state from finance_general_ledger');
  assert.equal(inv75Row.links.glEntryKeys.length, 2);
  assert.equal(inv75Row.paymentDetermination, 'undetermined');
  assert.equal(inv75Row.paymentDeterminationLabel, 'Chưa xác định cách thanh toán');
  assert.equal(inv75Row.links.parentEinvoiceId, inv25Id);
  assert.equal(inv75Row.links.parentInvoiceNumber, '25');

  const inspectRes = await apiJson(`/tax-hub/einvoices/${encodeURIComponent(inv75Id)}/links`, { token });
  assert.equal(inspectRes.status, 200);
  assert.equal(inspectRes.data.summary.isPostedToGl, true);
  assert.equal(inspectRes.data.glEntries.length, 2);
  assert.equal(inspectRes.data.replacementChain.length, 1);
  assert.equal(inspectRes.data.replacementChain[0].invoiceNumber, '25');
});

test('Wave 1 Shared Link Ledger: cross-company/cross-shop guards, many-to-1, 1-to-many, double-count, over-allocation & unlink', async () => {
  const bankInShopAId = randomUUID();
  const bankOutShopAId = randomUUID();
  const bankInCompBId = randomUUID();
  const bankInShopBId = randomUUID();
  const cashPairedAId = randomUUID();
  const cashSecondAId = randomUUID();
  const invA1Id = randomUUID();
  const invA2Id = randomUUID();

  // Seed invoices in comp-a/shop-kishop
  await rawRun(`
    INSERT INTO tax_hub_einvoices (id, reference_code, invoice_series, invoice_number, issued_date, subtotal_amount, vat_rate, vat_amount, total_amount, status, company_id, shop_id, created_at, updated_at)
    VALUES (?, 'INV-A1', 'C26M', '101', '2026-12-10', 100000, 0, 0, 100000, 'issued', 'comp-a', 'shop-kishop', ?, ?)
  `, [invA1Id, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO tax_hub_einvoices (id, reference_code, invoice_series, invoice_number, issued_date, subtotal_amount, vat_rate, vat_amount, total_amount, status, company_id, shop_id, created_at, updated_at)
    VALUES (?, 'INV-A2', 'C26M', '102', '2026-12-10', 60000, 0, 0, 60000, 'issued', 'comp-a', 'shop-kishop', ?, ?)
  `, [invA2Id, nowIso, nowIso]);

  // Seed bank transactions: same amount (100,000) across comp-a/shop-kishop, comp-a/shop-kiyomc, comp-b/shop-b, plus OUT direction
  await rawRun(`
    INSERT INTO tax_hub_bank_transactions (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, payment_code, content, company_id, shop_id, created_at, updated_at)
    VALUES (?, 'sepay', 'FT-A-IN', '2026-12-10', 'in', 100000, 'FT-A-IN', '', 'Thu tien cung ngay cung so tien', 'comp-a', 'shop-kishop', ?, ?)
  `, [bankInShopAId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO tax_hub_bank_transactions (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, payment_code, content, company_id, shop_id, created_at, updated_at)
    VALUES (?, 'sepay', 'FT-A-OUT', '2026-12-10', 'out', 100000, 'FT-A-OUT', '', 'Chi mua hang', 'comp-a', 'shop-kishop', ?, ?)
  `, [bankOutShopAId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO tax_hub_bank_transactions (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, payment_code, content, company_id, shop_id, created_at, updated_at)
    VALUES (?, 'sepay', 'FT-B-IN', '2026-12-10', 'in', 100000, 'INV-A1', 'INV-A1', 'Khac cong ty', 'comp-b', 'shop-other', ?, ?)
  `, [bankInCompBId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO tax_hub_bank_transactions (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, payment_code, content, company_id, shop_id, created_at, updated_at)
    VALUES (?, 'sepay', 'FT-MC-IN', '2026-12-10', 'in', 100000, 'INV-A1', 'INV-A1', 'KiyoMC cung SKU', 'comp-a', 'shop-kiyomc', ?, ?)
  `, [bankInShopBId, nowIso, nowIso]);

  // Seed cash vouchers in comp-a/shop-kishop: cashPairedAId linked to bankInShopAId, cashSecondAId independent
  await rawRun(`
    INSERT INTO finance_cash_transactions (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, source_document, company_id, shop_id, created_by, created_at, updated_at)
    VALUES (?, 'PT-P10-PAIRED', 'Thu', 'bank', 'Thu ban hang', 100000, '2026-12-10', 'Khach A', 'MBBank', 'Đã hoàn thành', ?, 'comp-a', 'shop-kishop', ?, ?, ?)
  `, [cashPairedAId, `bank-tx:${bankInShopAId}`, adminId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO finance_cash_transactions (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, source_document, company_id, shop_id, created_by, created_at, updated_at)
    VALUES (?, 'PT-P10-CASH2', 'Thu', 'petty', 'Thu ban hang', 70000, '2026-12-10', 'Khach A', 'Quy TM', 'Đã hoàn thành', '', 'comp-a', 'shop-kishop', ?, ?, ?)
  `, [cashSecondAId, adminId, nowIso, nowIso]);

  // 1. Suggest links on invA1Id MUST reject comp-b & shop-kiyomc, and keep amount+date match unverified (never auto-confirmed!)
  const sugRes = await apiJson(`/document-links/suggest?sourceType=tax_hub_einvoice&sourceId=${encodeURIComponent(invA1Id)}`, { token });
  assert.equal(sugRes.status, 200);
  assert.ok(sugRes.data.rejectedCrossScopeCount >= 2, 'Should reject cross-company and cross-shop candidates');
  assert.ok(!sugRes.data.candidates.some((c) => c.candidateId === bankInCompBId || c.candidateId === bankInShopBId));
  const bareAmountCand = sugRes.data.candidates.find((c) => c.candidateId === bankInShopAId);
  assert.ok(bareAmountCand);
  assert.equal(bareAmountCand.certainty, 'unverified');
  assert.equal(bareAmountCand.requiresUserConfirmation, true);

  // 2. Cross-company blocked 409
  const crossComp = await apiJson('/document-links/confirm', {
    method: 'POST',
    token,
    body: { sourceType: 'bank_transaction', sourceId: bankInCompBId, targetType: 'tax_hub_einvoice', targetId: invA1Id, linkType: 'payment_settlement', allocatedAmount: 100000 },
  });
  assert.equal(crossComp.status, 409);
  assert.equal(crossComp.data.code, 'CROSS_COMPANY_FORBIDDEN');

  // 3. Cross-shop blocked 409
  const crossShop = await apiJson('/document-links/confirm', {
    method: 'POST',
    token,
    body: { sourceType: 'bank_transaction', sourceId: bankInShopBId, targetType: 'tax_hub_einvoice', targetId: invA1Id, linkType: 'payment_settlement', allocatedAmount: 100000 },
  });
  assert.equal(crossShop.status, 409);
  assert.equal(crossShop.data.code, 'CROSS_SHOP_FORBIDDEN');

  // 4. Wrong direction (Chi vs output e-invoice) blocked 409
  const wrongDir = await apiJson('/document-links/confirm', {
    method: 'POST',
    token,
    body: { sourceType: 'bank_transaction', sourceId: bankOutShopAId, targetType: 'tax_hub_einvoice', targetId: invA1Id, linkType: 'payment_settlement', allocatedAmount: 100000 },
  });
  assert.equal(wrongDir.status, 409);
  assert.equal(wrongDir.data.code, 'DIRECTION_MISMATCH');

  // 5. Partial & 1-to-Many: bankInShopAId (100,000) settles 40,000 of invA1Id AND 60,000 of invA2Id
  const link1 = await apiJson('/document-links/confirm', {
    method: 'POST',
    token,
    body: { sourceType: 'bank_transaction', sourceId: bankInShopAId, targetType: 'tax_hub_einvoice', targetId: invA1Id, linkType: 'payment_settlement', allocatedAmount: 40000 },
  });
  assert.equal(link1.status, 201);

  const link2 = await apiJson('/document-links/confirm', {
    method: 'POST',
    token,
    body: { sourceType: 'bank_transaction', sourceId: bankInShopAId, targetType: 'tax_hub_einvoice', targetId: invA2Id, linkType: 'payment_settlement', allocatedAmount: 60000 },
  });
  assert.equal(link2.status, 201);

  // 6. Double-count block: linking paired cashPairedAId onto invA1Id MUST fail 409 DOUBLE_COUNT_BANK_CASH
  const dblCount = await apiJson('/document-links/confirm', {
    method: 'POST',
    token,
    body: { sourceType: 'cash_transaction', sourceId: cashPairedAId, targetType: 'tax_hub_einvoice', targetId: invA1Id, linkType: 'payment_settlement', allocatedAmount: 60000 },
  });
  assert.equal(dblCount.status, 409);
  assert.equal(dblCount.data.code, 'DOUBLE_COUNT_BANK_CASH');

  // 7. Many-to-1 + Over-allocation guard: cashSecondAId (70,000) can allocate 60,000 to finish invA1Id (40k + 60k = 100k), NOT 65,000
  const overTarget = await apiJson('/document-links/confirm', {
    method: 'POST',
    token,
    body: { sourceType: 'cash_transaction', sourceId: cashSecondAId, targetType: 'tax_hub_einvoice', targetId: invA1Id, linkType: 'payment_settlement', allocatedAmount: 65000 },
  });
  assert.equal(overTarget.status, 409);
  assert.equal(overTarget.data.code, 'TARGET_OVER_ALLOCATION');

  const link3 = await apiJson('/document-links/confirm', {
    method: 'POST',
    token,
    body: { sourceType: 'cash_transaction', sourceId: cashSecondAId, targetType: 'tax_hub_einvoice', targetId: invA1Id, linkType: 'payment_settlement', allocatedAmount: 60000 },
  });
  assert.equal(link3.status, 201);

  // Check invA1Id now reports paid (40k + 60k = 100k)
  const checkInvA1 = await apiJson(`/document-links?entityType=tax_hub_einvoice&entityId=${encodeURIComponent(invA1Id)}`, { token });
  assert.equal(checkInvA1.status, 200);
  assert.equal(checkInvA1.data.summary.settledAmountVnd, 100000);
  assert.equal(checkInvA1.data.summary.remainingOpenVnd, 0);
  assert.equal(checkInvA1.data.summary.paymentDetermination, 'paid');

  // 8. Unlink requires reason & reverts settled amount cleanly
  const badUnlink = await apiJson('/document-links/unlink', {
    method: 'POST',
    token,
    body: { linkId: link3.data.link.id, reason: 'no' },
  });
  assert.equal(badUnlink.status, 400);

  const okUnlink = await apiJson('/document-links/unlink', {
    method: 'POST',
    token,
    body: { linkId: link3.data.link.id, reason: 'Chuyen khoan nham ky, tach lai phieu thu' },
  });
  assert.equal(okUnlink.status, 200);
  assert.equal(okUnlink.data.link.status, 'unlinked');

  const afterUnlink = await apiJson(`/document-links?entityType=tax_hub_einvoice&entityId=${encodeURIComponent(invA1Id)}`, { token });
  assert.equal(afterUnlink.data.summary.settledAmountVnd, 40000);
  assert.equal(afterUnlink.data.summary.remainingOpenVnd, 60000);
  assert.equal(afterUnlink.data.summary.paymentDetermination, 'partially_paid');
});

test('Wave 1 Reversible Historical Backfill (dryRun, idempotency, rollback) & Live SSE Event Stream + Catchup', async () => {
  // Open SSE stream BEFORE confirming a new backfill/link and verify real-time domain_event delivery
  const sseAbort = new AbortController();
  const sseRes = await fetch(`http://127.0.0.1:${apiPort}/api/v1/events/stream?sinceCursor=0`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: sseAbort.signal,
  });
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder('utf-8');

  const readUntilEvent = async (matchSubstring, timeoutMs = 4000) => {
    let acc = '';
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const { value, done } = await Promise.race([
        reader.read(),
        new Promise((resolve) => setTimeout(() => resolve({ value: null, done: true }), Math.max(50, deadline - Date.now()))),
      ]);
      if (value) {
        acc += decoder.decode(value, { stream: true });
        if (acc.includes(matchSubstring)) return acc;
      }
      if (done) break;
    }
    return acc;
  };

  const connectedFrame = await readUntilEvent('event: connected');
  assert.ok(connectedFrame.includes('latestCursor'), `Expected connected frame, got: ${connectedFrame}`);

  // 1. Dry-run backfill MUST not insert anything
  const batchId = `test-batch-${randomUUID().slice(0, 8)}`;
  const dryRes = await apiJson('/document-links/backfill', {
    method: 'POST',
    token,
    body: { dryRun: true, batchId },
  });
  assert.equal(dryRes.status, 200);
  assert.equal(dryRes.data.dryRun, true);
  assert.ok(dryRes.data.stats.replacementChainsFound >= 1);
  assert.ok(dryRes.data.stats.glPostingsFound >= 1);
  assert.equal(dryRes.data.stats.insertedCount, 0);

  // 2. Apply backfill -> idempotent re-run -> rollback
  const applyRes = await apiJson('/document-links/backfill', {
    method: 'POST',
    token,
    body: { dryRun: false, batchId },
  });
  assert.equal(applyRes.status, 200);
  assert.ok(applyRes.data.stats.insertedCount >= 3);

  const rerunRes = await apiJson('/document-links/backfill', {
    method: 'POST',
    token,
    body: { dryRun: false, batchId },
  });
  assert.equal(rerunRes.status, 200);
  assert.equal(rerunRes.data.stats.insertedCount, 0, 'Re-running backfill must be idempotent');
  assert.ok(rerunRes.data.stats.skippedExistingCount >= 3);

  const rollbackRes = await apiJson('/document-links/backfill/rollback', {
    method: 'POST',
    token,
    body: { batchId },
  });
  assert.equal(rollbackRes.status, 200);
  assert.ok(rollbackRes.data.revertedCount >= 3);

  const liveStreamChunk = await readUntilEvent('document_link.backfill_rolled_back');
  assert.ok(liveStreamChunk.includes('document_link.backfill_rolled_back'));
  sseAbort.abort();

  // Catchup polling check
  const sinceRes = await apiJson('/events/since?sinceCursor=0&limit=50', { token });
  assert.equal(sinceRes.status, 200);
  assert.ok(sinceRes.data.events.length >= 2);
});

test('Hai yêu cầu xử lý cùng chênh lệch chỉ lập một nháp thay thế', async () => {
  const bank = randomUUID();
  const original = randomUUID();
  await rawRun(`INSERT INTO tax_hub_bank_transactions
    (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, created_at, updated_at)
    VALUES (?, 'sepay', ?, '2026-12-08', 'in', 7650, 'TEST-CONCURRENT', ?, ?)`, [bank, bank, nowIso, nowIso]);
  await rawRun(`INSERT INTO tax_hub_einvoices
    (id, reference_code, invoice_series, invoice_number, status, issued_date, total_amount, subtotal_amount, vat_rate, vat_amount,
     bank_tx_id, items_json, created_at, updated_at)
    VALUES (?, ?, 'TEST', '852', 'issued', '2026-12-08', 20000, 18182, 10, 1818, ?, ?, ?, ?)`,
    [original, original, bank, JSON.stringify([{ quantity: 1, amount: 18182 }]), nowIso, nowIso]);
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const list = await apiJson('/alerts?status=open', { token });
  const alert = list.data.alerts.find(a => a.alertCode === 'EINVOICE_AMOUNT_MISMATCH');
  assert.ok(alert);
  const submit = () => apiJson('/alerts/' + alert.id + '/quick-resolve', {
    method: 'POST', token, body: {
      dialogKind: 'fix_einvoice_amount_mismatch', selectedItemIds: ['tax_hub_einvoice:' + original],
      values: { actionMode: 'create_replacement_draft', correctTotalAmount: 7650 },
    },
  });
  const results = await Promise.all([submit(), submit()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409], JSON.stringify(results.map(r => r.data.message)));
  const detail = await apiJson('/tax-hub/einvoices/' + original + '/links', { token });
  assert.deepEqual(detail.data.replacementChain.map(r => [r.status, r.totalAmount]), [['draft', 7650]]);
  assert.equal(detail.data.entity.amount, 20000);
});

test('03/TNDN ghi đồng thời không làm mất năm khác và từ chối phiên bản cũ của cùng năm', async () => {
  const route = '/tax-hub/cit-finalization';
  const save = (year, paid, updatedAt) => apiJson(route + '/adjustments', {
    method: 'PUT', token, body: {
      year, updatedAt, provisionalTaxPaid: paid, lossCarryforwards: [], nonDeductibleItems: [],
    },
  });
  const read = async year => (await apiJson(route + '?year=' + year, { token })).data;
  const results = await Promise.all([save('2026', 100, null), save('2027', 200, null)]);
  assert.deepEqual(results.map(result => result.status), [200, 200], JSON.stringify(results.map(result => result.data.message)));
  const first = await read('2026');
  assert.equal(first.summary.E1_provisionalTaxPaid, 100);
  assert.equal((await read('2027')).summary.E1_provisionalTaxPaid, 200);
  const edits = await Promise.all([save('2026', 300, first.updatedAt), save('2026', 400, first.updatedAt)]);
  assert.deepEqual(edits.map(result => result.status).sort(), [200, 409]);
  assert.equal((await read('2026')).summary.E1_provisionalTaxPaid, edits.find(result => result.status === 200).data.summary.E1_provisionalTaxPaid);
});
