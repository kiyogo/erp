import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getFreePort, startEphemeralPostgres } from './helpers/ephemeral-postgres.mjs';

const DB_MODE = process.env.PHASE6_DB_MODE === 'postgres' ? 'postgres' : 'sqlite';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-vico-sse-${DB_MODE}-`));
const apiPort = await getFreePort();
const stubLlmPort = await getFreePort();

let ephemeralPg = null;
let pgAdmin = null;
let pgDbName = '';
let stubMode = 'normal'; // 'normal' | 'offline_error'
let capturedSystemPrompts = [];

// Local OpenAI-compatible HTTP stub to verify aiAgent.mjs <-> aiRouter.mjs <-> SSE pipeline
const stubLlmServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (stubMode === 'offline_error') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Stub LLM temporarily offline' } }));
      return;
    }
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch {}
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const sysMsg = messages.find((m) => m.role === 'system');
    if (sysMsg?.content) capturedSystemPrompts.push(String(sysMsg.content));
    const toolMsgs = messages.filter((m) => m.role === 'tool');
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const userText = String(lastUser?.content || '');
    const replyText = toolMsgs.length > 0
      ? `Đã rà soát dữ liệu thực tế cho yêu cầu "${userText}" dựa trên ${toolMsgs.length} kết quả công cụ KIYOVN ERP.`
      : `Đã tiếp nhận yêu cầu hẹp "${userText}" mà không quét toàn doanh nghiệp.`;

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: `chatcmpl-${randomUUID().slice(0, 8)}`,
      object: 'chat.completion',
      model: body.model || 'stub-vico-model',
      choices: [{
        index: 0,
        message: { role: 'assistant', content: replyText },
        finish_reason: 'stop',
      }],
      usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 },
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
  KIYOVN_DB_PATH: path.join(tempDir, 'vico-sse.sqlite'),
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: 'phase6-vico-sse-isolated-test-key-0123456789abcdef',
  JWT_SECRET: 'phase6-vico-sse-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'vico6admin@example.test',
  SEED_ADMIN_PASSWORD: 'Vico6Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-VICO6',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_vico6_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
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
  assert.ok(seeded.stdout.includes('Connected successfully to PostgreSQL'), `Expected PostgreSQL connection, got: ${seeded.stdout}`);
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
  if (pgAdmin) {
    try {
      await pgAdmin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1`, [pgDbName]);
      await pgAdmin.query(`DROP DATABASE IF EXISTS ${pgDbName}`);
    } catch {}
    await pgAdmin.end().catch(() => {});
  }
  if (ephemeralPg) {
    try { await ephemeralPg.stop(); } catch {}
  }
  rmSync(tempDir, { recursive: true, force: true });
});

async function apiJson(resource, { method = 'GET', token, body, expected } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`http://127.0.0.1:${apiPort}/api/v1${resource}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (expected !== undefined) {
    assert.equal(res.status, expected, `${method} ${resource} expected ${expected}, got ${res.status}: ${text.slice(0, 400)}`);
  }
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
  assert.equal(res.status, 200, `SSE chat expected 200, got ${res.status}: ${raw.slice(0, 300)}`);
  const events = [];
  let currentEvent = 'message';
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      const jsonStr = line.slice(5).trim();
      if (jsonStr) {
        try {
          events.push({ event: currentEvent, data: JSON.parse(jsonStr) });
        } catch {
          events.push({ event: currentEvent, data: { raw: jsonStr } });
        }
      }
    }
  }
  return events;
}

test(`Phase 6 Vico SSE Multi-Turn, Session State, Narrow Query, Offline Fallback & RBAC on ${DB_MODE.toUpperCase()}`, async () => {
  // 1. Login Admin
  const { data: loginRes } = await apiJson('/auth/login', {
    method: 'POST',
    body: { email: 'vico6admin@example.test', password: 'Vico6Admin-Safe!2026' },
    expected: 200,
  });
  const adminToken = loginRes.token;
  assert.ok(adminToken);

  // 2. Create a regular non-ADMIN employee and verify HTTP 403 on /ai/sessions
  const { data: empRes } = await apiJson('/users', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeCode: 'NV-VICO-RBAC',
      name: 'Nhân viên Kiểm thử RBAC',
      email: 'rbac.vico@kiyovn.com',
      password: 'UserPass@123',
      role: 'USER',
      department: 'Phòng Hành chính',
      position: 'Chuyên viên',
      status: 'Chính thức',
    },
    expected: 201,
  });
  assert.ok(empRes.employee?.id || empRes.user?.id);
  const { data: empLogin } = await apiJson('/auth/login', {
    method: 'POST',
    body: { email: 'rbac.vico@kiyovn.com', password: 'UserPass@123' },
    expected: 200,
  });
  await apiJson('/ai/sessions', { method: 'GET', token: empLogin.token, expected: 403 });
  await apiJson('/ai/connections', { method: 'GET', token: empLogin.token, expected: 403 });

  // 3. Configure company accounting profile + seed realistic business data
  const { data: profInit } = await apiJson('/system/company-profile', { token: adminToken, expected: 200 });
  await apiJson('/system/company-profile', {
    method: 'PUT',
    token: adminToken,
    body: {
      ...profInit.profile,
      companyName: 'Công ty TNHH Kiểm thử Vico KIYOVN',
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

  await apiJson('/finance/documents', {
    method: 'POST',
    token: adminToken,
    body: {
      documentType: 'purchase',
      subtype: 'Hóa đơn mua hàng',
      code: 'MH-LAPTOP-18M',
      partnerName: 'Công ty Máy tính An Phát',
      documentDate: '2026-08-10',
      amount: 18_000_000,
      vatRate: 0,
      vatAmount: 0,
      description: 'Mua 01 Laptop Dell Latitude 5440 dùng nội bộ phòng kỹ thuật',
      status: 'Đã ghi nhận',
    },
    expected: 201,
  });
  await apiJson('/finance/documents', {
    method: 'POST',
    token: adminToken,
    body: {
      documentType: 'purchase',
      subtype: 'Hóa đơn mua hàng',
      code: 'MH-RESALE-156',
      partnerName: 'Nhà phân phối Laptop',
      documentDate: '2026-08-11',
      amount: 22_000_000,
      description: 'Nhập Laptop thương mại để bán lại TK 156',
      status: 'Đã ghi nhận',
    },
    expected: 201,
  });
  const empId = empRes.employee?.id || empRes.user?.id;
  await apiJson('/tasks', {
    method: 'POST',
    token: adminToken,
    body: {
      taskTitle: 'Hoàn tất đối chiếu chứng từ quý 3',
      assigneeId: empId,
      priority: 'Cao',
      dueDate: '2026-01-15',
    },
    expected: 201,
  });

  // 4. Configure local OpenAI-compatible stub connection in Vico
  const { data: connRes } = await apiJson('/ai/connections', {
    method: 'POST',
    token: adminToken,
    body: {
      provider: 'custom',
      name: 'Local Stub Vico LLM',
      authType: 'apikey',
      apiKey: 'stub-local-test-key',
      baseUrl: `http://127.0.0.1:${stubLlmPort}/v1`,
      defaultModel: 'stub-vico-model',
      status: 'active',
      priority: 1,
    },
    expected: 201,
  });
  assert.ok(connRes.connection?.id);

  // 5. Create Vico session
  const { data: sessRes } = await apiJson('/ai/sessions', {
    method: 'POST',
    token: adminToken,
    body: { title: 'Kiểm thử toàn diện Vico Phase 6' },
    expected: 201,
  });
  const sessionId = sessRes.session.id;

  // Scenario 1: "còn cái gì tôi chưa làm không á" -> server proactively executes erp_review_workspace across 14 groups
  capturedSystemPrompts = [];
  const turn1 = await postSseChat(sessionId, adminToken, {
    message: 'còn cái gì tôi chưa làm không á',
    connectionId: connRes.connection.id,
  });
  const t1ToolResults = turn1.filter((e) => e.event === 'tool_call_result');
  const reviewEvent1 = t1ToolResults.find((e) => e.data?.name === 'erp_review_workspace');
  assert.ok(reviewEvent1, 'Scenario 1 MUST proactively execute erp_review_workspace before LLM decides');
  assert.equal(reviewEvent1.data?.result?.groups?.length, 14, 'Proactive review MUST inspect all 14 business groups');
  assert.ok(capturedSystemPrompts.some((p) => p.includes('Bạn là Vico, trợ lý vận hành của KIYOVN ERP')), 'System prompt MUST use System-prompt-Vico.txt');
  const assetGrp1 = reviewEvent1.data.result.groups.find((g) => (g.key || g.groupId) === 'assets');
  assert.ok(assetGrp1 && assetGrp1.findings.some((f) => Number(f.amountVnd) === 18_000_000), 'Assets group MUST surface the 18M internal laptop candidate');
  assert.ok(!assetGrp1.findings.some((f) => Number(f.amountVnd) === 22_000_000), 'Assets group MUST exclude the 22M resale laptop');

  // Scenario 2 & 3: Follow-up "còn mấy cái khác..." + "làm co tôi toàn bộ đi" preserves session context
  const turn2 = await postSseChat(sessionId, adminToken, {
    message: 'còn mấy cái khác như chưa nhập tài sản ,.... kho ,... bán hàng mua hàng tất cả mọi thứ',
    connectionId: connRes.connection.id,
  });
  assert.ok(turn2.some((e) => e.event === 'tool_call_result' && e.data?.name === 'erp_review_workspace'), 'Scenario 2 MUST execute proactive review');

  const turn3 = await postSseChat(sessionId, adminToken, {
    message: 'làm co tôi toàn bộ đi',
    connectionId: connRes.connection.id,
  });
  assert.ok(turn3.some((e) => e.event === 'assistant_message'), 'Scenario 3 typo follow-up MUST complete cleanly without auto-mutating finances');

  // Scenario 8: Narrow single-invoice query "hóa đơn số 75" MUST NOT trigger 14-group proactive scan!
  const turnNarrow = await postSseChat(sessionId, adminToken, {
    message: 'hóa đơn số 75',
    connectionId: connRes.connection.id,
  });
  assert.equal(
    turnNarrow.some((e) => e.event === 'tool_call_result' && e.data?.name === 'erp_review_workspace'),
    false,
    'Scenario 8 narrow invoice lookup MUST NOT run full 14-group erp_review_workspace',
  );

  // Scenario 8b: LLM offline fallback MUST return deterministic review summary (never blank/500!)
  stubMode = 'offline_error';
  const turnOffline = await postSseChat(sessionId, adminToken, {
    message: 'còn gì chưa làm',
    connectionId: connRes.connection.id,
  });
  const offlineDone = turnOffline.find((e) => e.event === 'assistant_message');
  assert.ok(offlineDone, 'Offline LLM fallback must still emit assistant_message event');
  assert.ok(String(offlineDone.data?.content || offlineDone.data?.message?.content || '').includes('rà soát'), 'Offline LLM fallback must render deterministic review summary');
  stubMode = 'normal';

  // Single-group retry endpoint: POST /api/v1/ai/review/retry-group
  const { data: retryRes } = await apiJson('/ai/review/retry-group', {
    method: 'POST',
    token: adminToken,
    body: { groupKey: 'assets', sessionId },
    expected: 200,
  });
  assert.equal(retryRes.group?.key || retryRes.group?.groupId, 'assets');
  assert.ok(retryRes.group?.status);

  // Verify persisted chat history reloads cleanly & contains zero competitor marketing labels
  const { data: histRes } = await apiJson(`/ai/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: 'GET',
    token: adminToken,
    expected: 200,
  });
  assert.ok(Array.isArray(histRes.messages) && histRes.messages.length >= 10);
  const allAssistantText = histRes.messages.filter((m) => m.role === 'assistant').map((m) => String(m.content || '')).join('\n');
  assert.ok(!/chuẩn MISA|MISA AMIS/i.test(allAssistantText), 'Assistant replies must not contain competitor marketing strings');
});
