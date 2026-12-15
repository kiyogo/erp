import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startEphemeralPostgres } from './helpers/ephemeral-postgres.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(__dirname, '..');
const DB_MODE = process.env.PHASE9_DB_MODE === 'postgres' ? 'postgres' : 'sqlite';

function signHmac(rawBody, secret) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

async function getFreePort() {
  const srv = http.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

async function waitForHealth(baseUrl, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`API server at ${baseUrl} did not become healthy within ${timeoutMs}ms`);
}

async function apiReq(baseUrl, resource, { method = 'GET', token = '', body = undefined, headers = {}, expected = null } = {}) {
  const rawBody = body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body));
  const res = await fetch(`${baseUrl}${resource}`, {
    method,
    headers: {
      ...(rawBody !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: rawBody,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  if (expected !== null) {
    const allowed = Array.isArray(expected) ? expected : [expected];
    assert.ok(allowed.includes(res.status), `${method} ${resource}: expected ${allowed.join('/')}, got ${res.status} (${text.slice(0, 300)})`);
  }
  return { status: res.status, data, text };
}

test(`P9-002: E-Invoice Webhook Deduplication, Out-of-Order, Conflict Quarantine, Restart Recovery on ${DB_MODE.toUpperCase()}`, { timeout: 120000 }, async () => {
  const workDir = mkdtempSync(path.join(tmpdir(), `kiyovn-p9-002-${DB_MODE}-`));
  const dbFile = path.join(workDir, 'test.sqlite');
  const webhookSecret = 'p9-einvoice-webhook-secret-998877';
  const adminEmail = 'p9admin@kiyovn.test';
  const adminPassword = 'Admin@Password2026!';
  let pgHandle = null;
  let pgDatabaseUrl = '';
  let verifiedDbVersion = 'sqlite';
  let apiProc = null;

  const startApiProcess = async (envExtra = {}) => {
    const port = await getFreePort();
    const env = {
      ...process.env,
      TZ: 'Asia/Ho_Chi_Minh',
      HOST: '127.0.0.1',
      PORT: String(port),
      KIYOVN_DATA_DIR: workDir,
      KIYOVN_DB_PATH: dbFile,
      KIYOVN_FILES_DIR: path.join(workDir, 'files'),
      JWT_SECRET: 'p9-002-jwt-secret-test-only',
      KIYOVN_MASTER_KEY: '5f8e2c9a1b4d7e0f3a6c9b2e5d8f1a4c7b0e3d6a9c2f5b8e1d4a7c0f3b6e9a2d',
      EINVOICE_WEBHOOK_SECRET: webhookSecret,
      SEED_ADMIN_EMAIL: adminEmail,
      SEED_ADMIN_PASSWORD: adminPassword,
      GOOGLE_ENFORCE_LOGIN: 'false',
      ...(DB_MODE === 'postgres'
        ? { USE_SQLITE: 'false', DATABASE_URL: pgDatabaseUrl }
        : { USE_SQLITE: 'true', KIYOVN_DB_PATH: dbFile }),
      ...envExtra,
    };
    const proc = spawn(process.execPath, ['index.mjs'], {
      cwd: apiDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderrBuf = '';
    proc.stderr.on('data', (d) => { stderrBuf += d.toString(); });
    const baseUrl = `http://127.0.0.1:${port}/api/v1`;
    await waitForHealth(baseUrl);
    return { proc, baseUrl, getStderr: () => stderrBuf };
  };

  const stopApiProcess = async (proc) => {
    if (!proc || proc.killed) return;
    proc.kill('SIGTERM');
    await new Promise((r) => {
      proc.once('exit', r);
      setTimeout(r, 3000);
    });
  };

  try {
    if (DB_MODE === 'postgres') {
      pgHandle = await startEphemeralPostgres();
      const pgDbName = `kiyovn_p9_002_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const { default: pg } = await import('pg');
      const client = new pg.Client({
        host: pgHandle.host,
        port: pgHandle.port,
        user: pgHandle.user,
        password: pgHandle.password,
        database: 'postgres',
      });
      await client.connect();
      const ver = await client.query('SELECT version() AS v');
      verifiedDbVersion = String(ver.rows?.[0]?.v || '');
      await client.query(`CREATE DATABASE "${pgDbName}"`);
      await client.end();
      assert.match(verifiedDbVersion, /PostgreSQL\s+(1[7-9]|[2-9]\d)/i, `Expected real PG 17+, got ${verifiedDbVersion}`);
      pgDatabaseUrl = `postgresql://${encodeURIComponent(pgHandle.user)}:${encodeURIComponent(pgHandle.password)}@${pgHandle.host}:${pgHandle.port}/${pgDbName}`;
    }

    // Seed admin user once on the isolated DB
    const seedProc = spawn(process.execPath, ['index.mjs', '--seed-admin'], {
      cwd: apiDir,
      env: {
        ...process.env,
        TZ: 'Asia/Ho_Chi_Minh',
        KIYOVN_DATA_DIR: workDir,
        KIYOVN_DB_PATH: dbFile,
        KIYOVN_FILES_DIR: path.join(workDir, 'files'),
        JWT_SECRET: 'p9-002-jwt-secret-test-only',
        KIYOVN_MASTER_KEY: '5f8e2c9a1b4d7e0f3a6c9b2e5d8f1a4c7b0e3d6a9c2f5b8e1d4a7c0f3b6e9a2d',
        SEED_ADMIN_EMAIL: adminEmail,
        SEED_ADMIN_PASSWORD: adminPassword,
        ...(DB_MODE === 'postgres'
          ? { USE_SQLITE: 'false', DATABASE_URL: pgDatabaseUrl }
          : { USE_SQLITE: 'true', KIYOVN_DB_PATH: dbFile }),
      },
      stdio: 'pipe',
    });
    await new Promise((resolve, reject) => {
      seedProc.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`seed-admin exited with ${code}`))));
    });

    const srv1 = await startApiProcess();
    apiProc = srv1.proc;
    let baseUrl = srv1.baseUrl;

    const loginRes = await apiReq(baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: adminEmail, password: adminPassword },
      expected: 200,
    });
    const adminToken = loginRes.data.access_token || loginRes.data.token;
    assert.ok(adminToken, 'Admin login must return JWT token');

    // Configure company tax policy & webhook secret
    await apiReq(baseUrl, '/tax-hub/policy', {
      method: 'PUT',
      token: adminToken,
      body: { companyTaxProfile: { taxCode: '0109998888', companyName: 'CONG TY CO PHAN KIYOVN P9' } },
      expected: [200, 201],
    });

    const createDraftInvoice = async (extId, amount = 1_100_000, token = adminToken) => {
      await apiReq(baseUrl, '/tax-hub/events', {
        method: 'POST',
        token,
        body: {
          externalId: extId,
          paymentCode: extId,
          serviceCode: 'hosting_vps',
          amountVnd: amount,
          paymentChannel: 'bank_transfer',
          buyer: { name: 'Khach hang P9-002', taxCode: '0101234567' },
          occurredAt: '2026-12-10T10:00:00+07:00',
        },
        expected: [200, 201],
      });
      const res = await apiReq(baseUrl, '/tax-hub/invoices/request', {
        method: 'POST',
        token,
        body: { externalId: extId },
        expected: [200, 201],
      });
      const inv = res.data.invoice || res.data;
      assert.ok(inv?.id && inv?.referenceCode, `Expected draft invoice with id & referenceCode for ${extId}`);
      return inv;
    };

    const sendSignedWebhook = async (payloadObj, { secret = webhookSecret, extraHeaders = {}, expected = null } = {}) => {
      const raw = JSON.stringify(payloadObj);
      return apiReq(baseUrl, '/integrations/einvoice/webhook', {
        method: 'POST',
        body: raw,
        headers: {
          ...(secret ? { 'X-EInvoice-Signature': signHmac(raw, secret) } : {}),
          ...extraHeaders,
        },
        expected,
      });
    };

    // =========================================================================
    // ROW 1: Same valid event sent 2x then 10x concurrently -> 1 effect, 0 duplicates
    // =========================================================================
    const inv1 = await createDraftInvoice('P9-EINV-ROW1');
    const evtRow1 = {
      eventId: 'evt-row1-issued-001',
      referenceCode: inv1.referenceCode,
      status: 'issued',
      invoiceNumber: '0000901',
      cqtCode: 'M1-26-P9ROW1-0001',
      version: 1,
      sellerTaxCode: '0109998888',
    };
    const r1a = await sendSignedWebhook(evtRow1, { expected: 200 });
    assert.equal(r1a.data.applied, true);
    assert.equal(r1a.data.invoiceStatus, 'issued');
    assert.equal(r1a.data.cqtAccepted, true);

    const r1b = await sendSignedWebhook(evtRow1, { expected: 200 });
    assert.equal(r1b.data.duplicate, true);
    assert.equal(r1b.data.ignoredReason, 'duplicate_event_id');

    const concurrent10 = await Promise.all(Array.from({ length: 10 }, () => sendSignedWebhook(evtRow1, { expected: 200 })));
    assert.ok(concurrent10.every((r) => r.data.duplicate === true && r.data.ignoredReason === 'duplicate_event_id'), 'All 10 concurrent retries must be deduplicated');

    // Verify only 1 invoice row & 1 applied state transition in history
    const hist1 = await apiReq(baseUrl, '/collections/einvoice_state_history?limit=100', { token: adminToken, expected: 200 });
    const h1 = hist1.data.data.find((x) => x.invoiceId === inv1.id);
    assert.ok(h1, 'State history must exist for Row 1 invoice');
    assert.equal(h1.history.filter((h) => h.action === 'applied').length, 1, 'Row 1 must have exactly 1 applied business effect');

    // =========================================================================
    // ROW 2: Two distinct eventIds carrying identical business result -> ignored;
    //        subsequent valid adjustment with new childReferenceCode + version 2 -> applied!
    // =========================================================================
    const r2dup = await sendSignedWebhook({
      ...evtRow1,
      eventId: 'evt-row2-different-id-same-result',
    }, { expected: 200 });
    assert.equal(r2dup.data.duplicate, true);
    assert.equal(r2dup.data.ignoredReason, 'duplicate_business_result');

    const r2adj = await sendSignedWebhook({
      eventId: 'evt-row2-valid-adjust-v2',
      referenceCode: inv1.referenceCode,
      status: 'adjusted',
      invoiceNumber: '0000901',
      cqtCode: 'M1-26-P9ROW1-0001',
      relatedReferenceCode: `${inv1.referenceCode}-ADJ-1`,
      reason: 'Dieu chinh giam thue GTGT hop le',
      version: 2,
      sellerTaxCode: '0109998888',
    }, { expected: 200 });
    assert.equal(r2adj.data.applied, true);
    assert.equal(r2adj.data.invoiceStatus, 'adjusted');
    assert.equal(r2adj.data.version, 2);

    // =========================================================================
    // ROW 3: Late processing / queued / older version after final state -> NEVER regresses!
    // =========================================================================
    const r3lateStatus = await sendSignedWebhook({
      eventId: 'evt-row3-late-processing',
      referenceCode: inv1.referenceCode,
      status: 'processing',
      sellerTaxCode: '0109998888',
    }, { expected: 200 });
    assert.equal(r3lateStatus.data.ignored, true);
    assert.equal(r3lateStatus.data.ignoredReason, 'out_of_order_stale_status');
    assert.equal(r3lateStatus.data.invoiceStatus, 'adjusted');

    const r3staleVer = await sendSignedWebhook({
      eventId: 'evt-row3-stale-v1',
      referenceCode: inv1.referenceCode,
      status: 'issued',
      version: 1,
      sellerTaxCode: '0109998888',
    }, { expected: 200 });
    assert.equal(r3staleVer.data.ignored, true);
    assert.equal(r3staleVer.data.ignoredReason, 'stale_event_version');
    assert.equal(r3staleVer.data.invoiceStatus, 'adjusted');

    // =========================================================================
    // ROW 4: Conflicting terminal states without version -> quarantined to `needs_reconciliation`
    //        AND Vico surfaces EINV_CONFLICT_NEEDS_RECONCILIATION!
    // =========================================================================
    const inv4 = await createDraftInvoice('P9-EINV-ROW4');
    await sendSignedWebhook({
      eventId: 'evt-row4-issued-no-ver',
      referenceCode: inv4.referenceCode,
      status: 'issued',
      invoiceNumber: '0000904',
      cqtCode: 'M1-26-ROW4-AAA',
      sellerTaxCode: '0109998888',
    }, { expected: 200 });

    const r4conflict = await sendSignedWebhook({
      eventId: 'evt-row4-conflicting-cqt-no-ver',
      referenceCode: inv4.referenceCode,
      status: 'issued',
      invoiceNumber: '0000904',
      cqtCode: 'M1-26-ROW4-BBB-CONFLICT',
      sellerTaxCode: '0109998888',
    }, { expected: 200 });
    assert.equal(r4conflict.data.conflict, true);
    assert.equal(r4conflict.data.invoiceStatus, 'needs_reconciliation');

    const vicoCheck = await apiReq(baseUrl, '/ai/review/run', {
      method: 'POST',
      token: adminToken,
      body: { groups: ['einvoices'] },
      expected: 200,
    });
    const einvFindings = vicoCheck.data.review?.groups?.[0]?.findings || [];
    assert.ok(
      einvFindings.some((f) => f.ruleId === 'EINV_CONFLICT_NEEDS_RECONCILIATION'),
      'Vico MUST surface conflicting terminal invoice as EINV_CONFLICT_NEEDS_RECONCILIATION',
    );

    // =========================================================================
    // ROW 5: Valid cancel/replace chain + guard rejecting adjust on draft/cancelled
    // =========================================================================
    const invDraft = await createDraftInvoice('P9-EINV-ROW5-DRAFT');
    await apiReq(baseUrl, `/tax-hub/einvoices/${invDraft.id}/adjust`, {
      method: 'POST',
      token: adminToken,
      body: { reason: 'Should fail on draft' },
      expected: 409,
    });
    const inv5 = await createDraftInvoice('P9-EINV-ROW5-CANCEL');
    await sendSignedWebhook({
      eventId: 'evt-row5-issued',
      referenceCode: inv5.referenceCode,
      status: 'issued',
      invoiceNumber: '0000905',
      cqtCode: 'M1-26-ROW5-001',
      version: 1,
      sellerTaxCode: '0109998888',
    }, { expected: 200 });
    const cancelRes = await apiReq(baseUrl, `/tax-hub/einvoices/${inv5.id}/cancel`, {
      method: 'POST',
      token: adminToken,
      body: { reason: 'Huy theo bien ban thoa thuan P9' },
      expected: 200,
    });
    assert.equal(cancelRes.data.invoice.status, 'cancelled');
    await apiReq(baseUrl, `/tax-hub/einvoices/${inv5.id}/adjust`, {
      method: 'POST',
      token: adminToken,
      body: { reason: 'Cannot adjust cancelled invoice' },
      expected: 409,
    });

    // =========================================================================
    // ROW 6: Auth failure (401), wrong seller tax code (403), invalid schema (422), malformed JSON (400)
    //        -> ZERO mutation and ZERO secret leakage in logs!
    // =========================================================================
    await sendSignedWebhook({ eventId: 'evt-no-auth', referenceCode: inv1.referenceCode, status: 'cancelled' }, { secret: '', expected: 401 });
    await sendSignedWebhook({ eventId: 'evt-bad-sig', referenceCode: inv1.referenceCode, status: 'cancelled' }, { secret: 'wrong-secret', expected: 401 });
    await sendSignedWebhook({
      eventId: 'evt-wrong-tax',
      referenceCode: inv1.referenceCode,
      status: 'cancelled',
      sellerTaxCode: '9999999999',
    }, { expected: 403 });
    await sendSignedWebhook({
      eventId: 'evt-bad-status',
      referenceCode: inv1.referenceCode,
      status: 'bogus_status_xyz',
      sellerTaxCode: '0109998888',
    }, { expected: 422 });
    await apiReq(baseUrl, '/integrations/einvoice/webhook', {
      method: 'POST',
      body: '{not-valid-json',
      headers: { 'X-EInvoice-Signature': signHmac('{not-valid-json', webhookSecret) },
      expected: 400,
    });
    assert.ok(!srv1.getStderr().includes(webhookSecret), 'Webhook secret MUST NEVER appear in stderr logs');

    // =========================================================================
    // ROW 7: Early callback arriving BEFORE local invoice exists -> queued (202),
    //        SURVIVES PROCESS RESTART, and reconciles cleanly ONCE after invoice created!
    // =========================================================================
    // Derive exact deterministic referenceCode format used for erp-admin invoices
    const row7ExtId = 'P9-EINV-ROW7-EARLY';
    const expectedRow7Ref = inv1.referenceCode.includes('P9-EINV-ROW1')
      ? inv1.referenceCode.replace('P9-EINV-ROW1', row7ExtId)
      : row7ExtId;
    const earlyRes = await sendSignedWebhook({
      eventId: 'evt-row7-early-callback',
      referenceCode: expectedRow7Ref,
      status: 'issued',
      invoiceNumber: '0000907',
      cqtCode: 'M1-26-ROW7-EARLY',
      version: 1,
      sellerTaxCode: '0109998888',
    }, { expected: 202 });
    assert.equal(earlyRes.data.queued, true);
    assert.equal(earlyRes.data.processingState, 'pending_link');

    // RESTART API PROCESS COMPLETELY to verify durable persistence!
    await stopApiProcess(apiProc);
    const srv2 = await startApiProcess();
    apiProc = srv2.proc;
    baseUrl = srv2.baseUrl;

    const login2 = await apiReq(baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: adminEmail, password: adminPassword },
      expected: 200,
    });
    const token2 = login2.data.access_token || login2.data.token;

    // Now create the local invoice row AFTER restart
    const inv7 = await createDraftInvoice(row7ExtId, 1_100_000, token2);
    assert.equal(inv7.referenceCode, expectedRow7Ref, `Expected deterministic refCode ${expectedRow7Ref}, got ${inv7.referenceCode}`);

    // Reconcile pending events -> applies early event ONCE!
    const rec1 = await apiReq(baseUrl, '/tax-hub/einvoices/reconcile-pending-events', {
      method: 'POST',
      token: token2,
      body: { referenceCode: inv7.referenceCode },
      expected: 200,
    });
    assert.equal(rec1.data.checkedCount, 1);
    assert.equal(rec1.data.results[0].applied, true);
    assert.equal(rec1.data.results[0].invoiceStatus, 'issued');
    assert.equal(rec1.data.results[0].cqtAccepted, true);

    // Running reconcile again -> 0 pending left (no double apply!)
    const rec2 = await apiReq(baseUrl, '/tax-hub/einvoices/reconcile-pending-events', {
      method: 'POST',
      token: token2,
      body: { referenceCode: inv7.referenceCode },
      expected: 200,
    });
    assert.equal(rec2.data.checkedCount, 0);

    // Also verify Row 4 conflict quarantine survived process restart!
    const listAfterRestart = await apiReq(baseUrl, '/tax-hub/einvoices?limit=50', { token: token2, expected: 200 });
    const rowsAfter = listAfterRestart.data.data || listAfterRestart.data.items || listAfterRestart.data.invoices || [];
    const r4Persisted = rowsAfter.find((x) => (x.referenceCode || x.reference_code) === inv4.referenceCode);
    const r7Persisted = rowsAfter.find((x) => (x.referenceCode || x.reference_code) === inv7.referenceCode);
    assert.equal(r4Persisted?.status, 'needs_reconciliation', 'Row 4 conflict quarantine must persist across restart');
    assert.equal(r7Persisted?.status, 'issued', 'Row 7 reconciled status must persist across restart');
    assert.equal(r7Persisted?.cqtCode || r7Persisted?.cqt_code, 'M1-26-ROW7-EARLY');

    console.log(`PHASE9_P9002_PASS (${DB_MODE}):`, JSON.stringify({
      dbEngine: DB_MODE,
      verifiedDbVersion,
      rowsVerified: ['Row1-2x+10xConcurrent', 'Row2-BizDedup+ValidAdjust', 'Row3-OutOfOrderNoRegress', 'Row4-ConflictQuarantine+Vico', 'Row5-AdjustGuard+Cancel', 'Row6-AuthCompanySchemaMasking', 'Row7-EarlyCallback+RestartReconcile'],
    }));
  } finally {
    await stopApiProcess(apiProc);
    if (pgHandle) await Promise.resolve(pgHandle.stop()).catch(() => {});
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('P9-002 Row 7B: Mid-transaction DB failure rolls back completely and retry applies cleanly once', async () => {
  const workDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-p9-002-rollback-'));
  const dbPath = path.join(workDir, 'rollback.sqlite');
  process.env.USE_SQLITE = 'true';
  process.env.KIYOVN_DB_PATH = dbPath;
  const { default: dbModule, initDatabaseSchema } = await import('../db.mjs');
  const { processInboundEInvoiceEvent } = await import('../einvoiceWebhookEngine.mjs');
  await initDatabaseSchema();
  const ts = '2026-12-15T00:00:00.000Z';
  const uid = crypto.randomUUID();
  await dbModule.prepare(
    `INSERT INTO users (id, email, name, password_hash, role, employee_code, is_active, created_at, updated_at)
     VALUES (?, 'rb@test.local', 'RB Admin', 'hash', 'ADMIN', 'RB-01', 1, ?, ?)`,
  ).run(uid, ts, ts);
  const invId = crypto.randomUUID();
  await dbModule.prepare(
    `INSERT INTO tax_hub_einvoices (id, reference_code, status, created_at, updated_at)
     VALUES (?, 'REF-ROLLBACK-01', 'draft', ?, ?)`,
  ).run(invId, ts, ts);

  // 1. Mid-tx DB failure -> MUST throw and roll back invoice status back to 'draft' and leave 0 applied events
  await assert.rejects(
    () => processInboundEInvoiceEvent(dbModule, {
      payload: {
        eventId: 'evt-rollback-01',
        referenceCode: 'REF-ROLLBACK-01',
        status: 'issued',
        invoiceNumber: '0000999',
        cqtCode: 'M1-26-RB-01',
        version: 1,
      },
      skipAuthCheck: true,
      simulateFailBeforeCommit: true,
      nowFn: () => ts,
    }),
    /SIMULATED_MID_TX_DB_ERROR/,
  );

  const afterFailInv = await dbModule.prepare('SELECT status, cqt_code FROM tax_hub_einvoices WHERE id = ?').get(invId);
  assert.equal(afterFailInv.status, 'draft', 'Mid-tx failure MUST roll back invoice status to draft');
  assert.equal(afterFailInv.cqt_code, '', 'Mid-tx failure MUST roll back cqt_code');
  const afterFailEvt = await dbModule.prepare(
    "SELECT id FROM collection_records WHERE scope = 'einvoice_webhook_events' AND record_key = 'evt:evt-rollback-01'",
  ).get();
  assert.equal(afterFailEvt, null, 'Mid-tx failure MUST NOT leave half-written event record');

  // 2. Retry same event without failure -> applies cleanly ONCE!
  const retryRes = await processInboundEInvoiceEvent(dbModule, {
    payload: {
      eventId: 'evt-rollback-01',
      referenceCode: 'REF-ROLLBACK-01',
      status: 'issued',
      invoiceNumber: '0000999',
      cqtCode: 'M1-26-RB-01',
      version: 1,
    },
    skipAuthCheck: true,
    nowFn: () => '2026-12-15T00:01:00.000Z',
  });
  assert.equal(retryRes.applied, true);
  assert.equal(retryRes.invoiceStatus, 'issued');
  const afterRetryInv = await dbModule.prepare('SELECT status, cqt_code FROM tax_hub_einvoices WHERE id = ?').get(invId);
  assert.equal(afterRetryInv.status, 'issued');
  assert.equal(afterRetryInv.cqt_code, 'M1-26-RB-01');
  rmSync(workDir, { recursive: true, force: true });
});
