import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getFreePort, startEphemeralPostgres } from './helpers/ephemeral-postgres.mjs';

const DB_MODE = process.env.PHASE10_DB_MODE === 'postgres' ? 'postgres' : 'sqlite';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-phase10-vico-${DB_MODE}-`));
const apiPort = await getFreePort();
const stubLlmPort = await getFreePort();
const dbPath = path.join(tempDir, 'phase10-vico.sqlite');

let ephemeralPg = null;
let pgAdmin = null;
let pgClient = null;
let sqliteConn = null;
let pgDbName = '';
let stubMode = 'normal';

const stubLlmServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (stubMode === 'offline_error') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Stub offline' } }));
      return;
    }
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch {}
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user')?.content || '';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: `chatcmpl-${randomUUID().slice(0, 8)}`,
      object: 'chat.completion',
      model: body.model || 'stub-vico-10',
      choices: [{
        index: 0,
        message: { role: 'assistant', content: `Vico da tong hop du lieu thuc te cho "${lastUser}".` },
        finish_reason: 'stop',
      }],
      usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 },
    }));
  });
});
await new Promise((resolve) => stubLlmServer.listen(stubLlmPort, '127.0.0.1', resolve));

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(apiPort),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_DB_PATH: dbPath,
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: 'phase10-vico-isolated-test-key-0123456789abcdef',
  JWT_SECRET: 'phase10-vico-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'phase10vicoadmin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase10VicoAdmin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P10V',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_p10v_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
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
  await new Promise((resolve) => stubLlmServer.close(resolve));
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

async function postSseChat(sessionId, token, payload) {
  const res = await fetch(`http://127.0.0.1:${apiPort}/api/v1/ai/sessions/${encodeURIComponent(sessionId)}/chat`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const raw = await res.text();
  assert.equal(res.status, 200, `SSE chat failed ${res.status}: ${raw}`);
  const events = [];
  let curEv = 'message';
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('event:')) curEv = line.slice(6).trim();
    else if (line.startsWith('data:')) {
      const dStr = line.slice(5).trim();
      if (dStr) {
        try { events.push({ event: curEv, data: JSON.parse(dStr) }); } catch {}
      }
    }
  }
  return events;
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

test(`Wave 4 Vico Interactive Cards, Offline Fallback, Session Continuity & MCP (${DB_MODE})`, async () => {
  // 1. Setup stub AI connection + session
  const connRes = await apiJson('/ai/connections', {
    method: 'POST',
    token: adminToken,
    body: {
      provider: 'newapi_proxy',
      name: 'Stub LLM P10',
      authType: 'apikey',
      baseUrl: `http://127.0.0.1:${stubLlmPort}/v1`,
      apiKey: 'sk-stub-phase10',
      selectedModel: 'stub-vico-10',
      models: [{ id: 'stub-vico-10', name: 'Stub Vico 10' }],
    },
  });
  assert.equal(connRes.status, 201);
  const sessRes = await apiJson('/ai/sessions', {
    method: 'POST',
    token: adminToken,
    body: { title: 'Test Phase 10 Cards', connectionId: connRes.data.connection.id, model: 'stub-vico-10' },
  });
  assert.equal(sessRes.status, 201);
  const sessionId = sessRes.data.session.id;

  // 2. Seed data for all 4 interactive card scenarios (#75, Kishop vs KiyoMC, RAM chi, unenrolled BHXH)
  const inv25Id = randomUUID();
  const inv75Id = randomUUID();
  await rawRun(`
    INSERT INTO tax_hub_einvoices (id, reference_code, invoice_series, invoice_number, issued_date, total_amount, status, created_at, updated_at)
    VALUES (?, 'KIYO-KISHOP-XD394H5FB', 'C26TKN', '25', '2026-12-01', 4000, 'replaced', ?, ?)
  `, [inv25Id, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO tax_hub_einvoices (id, reference_code, invoice_series, invoice_number, issued_date, total_amount, status, parent_einvoice_id, created_at, updated_at)
    VALUES (?, 'KIYO-KISHOP-XD394H5FB-TT1', 'C26TKN', '75', '2026-12-08', 4000, 'issued', ?, ?, ?)
  `, [inv75Id, inv25Id, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)
  `, [randomUUID(), `einvoice:${inv75Id}:rev`, adminId, JSON.stringify({ documentCode: 'C26TKN75', debitAccount: '131', creditAccount: '511', amount: 3636 }), nowIso, nowIso]);

  const kishopId = randomUUID();
  const kiyomcId = randomUUID();
  await rawRun(`
    INSERT INTO shop_sources (id, code, name, channel_type, status, created_by, created_at, updated_at)
    VALUES (?, 'KISHOP', 'Shop Kishop', 'web', 'active', ?, ?, ?)
  `, [kishopId, adminId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO shop_sources (id, code, name, channel_type, status, created_by, created_at, updated_at)
    VALUES (?, 'KIYOMC', 'Shop KiyoMC', 'other', 'active', ?, ?, ?)
  `, [kiyomcId, adminId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO finance_cash_transactions (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, shop_id, created_by, created_at, updated_at)
    VALUES (?, 'PT-KS-900', 'Thu', 'bank', 'Thu ban hang', 900000, '2026-12-10', 'Khach web', 'MBBank', 'Đã hoàn thành', ?, ?, ?, ?)
  `, [randomUUID(), kishopId, adminId, nowIso, nowIso]);
  await rawRun(`
    INSERT INTO finance_cash_transactions (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at)
    VALUES (?, 'PC-RAM-99', 'Chi', 'bank', 'Mua thiet bi', 3500000, '2026-12-11', 'Hanoicomputer', 'MBBank', 'Đã hoàn thành', 'Mua 2 thanh RAM DDR5', ?, ?, ?)
  `, [randomUUID(), adminId, nowIso, nowIso]);

  const empRes = await apiJson('/users', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeCode: 'NV-BHXH-MISS',
      name: 'Tran Van Chua Dong BHXH',
      email: 'bhxh.miss@example.test',
      password: 'BhxhUser@123',
      role: 'USER',
      department: 'Ky thuat',
      position: 'Ky su',
      status: 'Chính thức',
    },
  });
  assert.equal(empRes.status, 201);

  // 3. Test "4.000đ này sao báo thiếu phiếu"
  const evs75 = await postSseChat(sessionId, adminToken, { message: '4.000đ này sao báo thiếu phiếu' });
  const msg75 = evs75.find((e) => e.event === 'assistant_message')?.data;
  assert.ok(msg75, 'Expected assistant_message for #75');
  const linkCard = (msg75.uiCards || []).find((c) => c.cardType === 'link_inspector_card');
  assert.ok(linkCard, 'Expected link_inspector_card for #75');
  assert.equal(linkCard.postingStatus, 'posted');
  assert.equal(linkCard.paymentDeterminationLabel, 'Chưa xác định cách thanh toán');
  assert.equal(linkCard.replacementChain.length, 1);

  // 4. Test follow-up "mở phiếu đó" preserves context from previous turn
  const evsFollow = await postSseChat(sessionId, adminToken, { message: 'mở phiếu đó' });
  const msgFollow = evsFollow.find((e) => e.event === 'assistant_message')?.data;
  assert.ok(msgFollow.uiCards.some((c) => c.entityId === inv75Id));

  // 5. Test "So sánh Kishop và KiyoMC"
  const evsShop = await postSseChat(sessionId, adminToken, { message: 'So sánh Kishop và KiyoMC' });
  const msgShop = evsShop.find((e) => e.event === 'assistant_message')?.data;
  const shopCard = (msgShop.uiCards || []).find((c) => c.cardType === 'shop_comparison');
  assert.ok(shopCard, 'Expected shop_comparison card');
  assert.deepEqual(shopCard.shops.map(s => s.code).sort(), ['KISHOP', 'KIYOMC']);
  assert.equal(shopCard.shops.find((s) => s.shopId === kishopId)?.cashInVnd, 900000);

  // 6. Test "Mua RAM rồi còn thiếu gì" (offline LLM fallback STILL returns cards!)
  stubMode = 'offline_error';
  const evsRam = await postSseChat(sessionId, adminToken, { message: 'Mua RAM rồi còn thiếu gì' });
  const msgRam = evsRam.find((e) => e.event === 'assistant_message')?.data;
  assert.ok(msgRam.uiCards.some((c) => c.cardType === 'filterable_table'));
  assert.ok(msgRam.uiCards.some((c) => c.cardType === 'quick_action_form'));
  stubMode = 'normal';

  // 7. Test "Ai chưa đóng BHXH"
  const evsBhxh = await postSseChat(sessionId, adminToken, { message: 'Ai chưa đóng BHXH' });
  const msgBhxh = evsBhxh.find((e) => e.event === 'assistant_message')?.data;
  const bhxhTable = (msgBhxh.uiCards || []).find((c) => c.cardType === 'filterable_table');
  assert.ok(bhxhTable);
  assert.ok(bhxhTable.rows.some((r) => r.employeeCode === 'NV-BHXH-MISS'));

  // 8. Verify message history reloads persisted uiCards cleanly
  const histRes = await apiJson(`/ai/sessions/${encodeURIComponent(sessionId)}/messages`, { token: adminToken });
  assert.equal(histRes.status, 200);
  assert.ok(histRes.data.messages.some((m) => Array.isArray(m.uiCards) && m.uiCards.some((c) => c.cardType === 'link_inspector_card')));

  // 9. Verify new MCP tools execute cleanly & obey RBAC
  const mcpLinkRes = await apiJson('/ai/mcp/tools/execute', {
    method: 'POST',
    token: adminToken,
    body: { name: 'finance_inspect_document_links', arguments: { entityType: 'tax_hub_einvoice', entityId: inv75Id } },
  });
  assert.equal(mcpLinkRes.status, 200);
  assert.equal(mcpLinkRes.data.ok, true);
  assert.equal(mcpLinkRes.data.result.summary.isPostedToGl, true);

  const empLogin = await apiJson('/auth/login', {
    method: 'POST',
    body: { email: 'bhxh.miss@example.test', password: 'BhxhUser@123' },
  });
  const forbiddenAi = await apiJson('/ai/sessions', { token: empLogin.data.token });
  assert.equal(forbiddenAi.status, 403);
});
