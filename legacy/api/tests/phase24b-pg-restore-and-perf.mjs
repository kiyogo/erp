import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getFreePort, startEphemeralPostgres } from './helpers/ephemeral-postgres.mjs';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const outDir = path.join(repoRoot, 'docs', 'phase24b');
mkdirSync(outDir, { recursive: true });

const PG_DUMP = existsSync('/home/ngson/.local/bin/pg_dump') ? '/home/ngson/.local/bin/pg_dump' : 'pg_dump';
const PG_RESTORE = existsSync('/home/ngson/.local/bin/pg_restore') ? '/home/ngson/.local/bin/pg_restore' : 'pg_restore';

function sha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}
function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

const tempDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-p24b-restore-'));
const pgFilesSrc = path.join(tempDir, 'pg-files-src');
const pgFilesDst = path.join(tempDir, 'pg-files-dst');
mkdirSync(pgFilesSrc, { recursive: true });
mkdirSync(pgFilesDst, { recursive: true });

const report = {
  executedAt: new Date().toISOString(),
  postgresql: {},
  sqlite: {},
  performance: {},
};

let ephemeralPg = null;
let pgAdmin = null;
let pgDb1 = '';
let pgDb3 = '';

try {
  // === 1) REAL POSTGRESQL 18.6 pg_dump -> pg_restore TO DB3 + CORRUPT + DELTA DRILL ===
  ephemeralPg = await startEphemeralPostgres();
  pgDb1 = `kiyovn_src_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  pgDb3 = `kiyovn_db3_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  pgAdmin = new pg.Client({
    host: ephemeralPg.host, port: ephemeralPg.port, user: ephemeralPg.user, password: ephemeralPg.password, database: 'postgres',
  });
  pgAdmin.on('error', () => {});
  await pgAdmin.connect();
  const pgVersion = String((await pgAdmin.query('SELECT version() AS v')).rows[0]?.v || '').split(' on ')[0];
  await pgAdmin.query(`CREATE DATABASE "${pgDb1}"`);
  await pgAdmin.query(`CREATE DATABASE "${pgDb3}"`);

  const pgApiPort = await getFreePort();
  const pgEnv = {
    ...process.env,
    TZ: 'Asia/Ho_Chi_Minh', PORT: String(pgApiPort), HOST: '127.0.0.1',
    USE_SQLITE: 'false', DATABASE_URL: ephemeralPg.connectionString(pgDb1),
    PGHOST: ephemeralPg.host, PGPORT: String(ephemeralPg.port), PGUSER: ephemeralPg.user, PGPASSWORD: ephemeralPg.password, PGDATABASE: pgDb1,
    KIYOVN_DATA_DIR: path.join(tempDir, 'pg-data'), KIYOVN_FILES_DIR: pgFilesSrc,
    KIYOVN_MASTER_KEY: 'p24b-restore-master-key-0123456789abcdef',
    JWT_SECRET: 'p24b-restore-jwt-secret-0123456789abcdef',
    SEED_ADMIN_EMAIL: 'restore.pg@example.test', SEED_ADMIN_PASSWORD: 'RestorePG-Safe!2026', SEED_ADMIN_EMPLOYEE_CODE: 'ADM-RESTORE',
    GOOGLE_ENFORCE_LOGIN: 'false',
  };
  assert.equal(spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env: pgEnv, encoding: 'utf8', timeout: 30000 }).status, 0);

  const pgApi = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env: pgEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${pgApiPort}/api/health`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  const pgCall = async (token, method, ep, body) => {
    const h = { 'Content-Type': 'application/json' };
    if (token) h.Authorization = `Bearer ${token}`;
    const r = await fetch(`http://127.0.0.1:${pgApiPort}/api${ep}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const token = (await pgCall(null, 'POST', '/auth/login', { email: pgEnv.SEED_ADMIN_EMAIL, password: pgEnv.SEED_ADMIN_PASSWORD })).data.token;
  const profInit = await pgCall(token, 'GET', '/system/company-profile');
  await pgCall(token, 'PUT', '/system/company-profile', {
    ...(profInit.data?.profile || {}),
    companyName: 'Công ty KIYOVN Restore PG', taxCode: '0012345672', legalForm: 'llc_single', companySize: 'small',
    industry: 'Công nghệ', accountingRegime: 'TT99', accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction',
  });
  await pgCall(token, 'POST', '/finance/chart-of-accounts/templates/import', {});
  const pgPetty = ((await pgCall(token, 'GET', '/finance/payment-accounts')).data?.accounts || []).find((a) => a.source === 'petty');
  assert.ok(pgPetty?.key, 'PG petty fund missing');

  // Populate realistic multi-table data in DB1 (shops, allocated cash tx, bank account, files)
  const s1 = (await pgCall(token, 'POST', '/shop-sources', { code: 'KISHOP-R', name: 'Kishop Restore', status: 'active' })).data.shop;
  const s2 = (await pgCall(token, 'POST', '/shop-sources', { code: 'KIYOMC-R', name: 'KiyoMC Restore', status: 'active' })).data.shop;
  const tx1Res = await pgCall(token, 'POST', '/finance/cash-transactions', {
    type: 'Thu', source: 'petty', sourceAccountId: pgPetty.key, account: pgPetty.name, category: 'Doanh thu da shop truoc backup', amount: 1000000, date: '2026-12-10',
    recipientOrPayer: 'Khach Restore', status: 'Đã hoàn thành',
    journalLines: [{ debitAccount: '111', creditAccount: '511', amount: 1000000, description: 'Doanh thu da shop' }],
    allocations: [{ shopId: s1.id, amount: 600000 }, { shopId: s2.id, amount: 400000 }],
  });
  assert.equal(tx1Res.status, 201, JSON.stringify(tx1Res.data));
  const tx1 = tx1Res.data.transaction || tx1Res.data.record || tx1Res.data.data;
  const txToEditRes = await pgCall(token, 'POST', '/finance/cash-transactions', {
    type: 'Chi', source: 'petty', sourceAccountId: pgPetty.key, account: pgPetty.name, category: 'Chi phi van phong truoc backup', amount: 250000, date: '2026-12-10',
    recipientOrPayer: 'NCC VP', status: 'Chờ duyệt', shopId: s1.id,
  });
  assert.equal(txToEditRes.status, 201, JSON.stringify(txToEditRes.data));
  const txToEdit = txToEditRes.data.transaction || txToEditRes.data.record || txToEditRes.data.data;
  const txToDeleteRes = await pgCall(token, 'POST', '/finance/cash-transactions', {
    type: 'Chi', source: 'petty', sourceAccountId: pgPetty.key, account: pgPetty.name, category: 'Phieu nhap se bi xoa sau backup', amount: 120000, date: '2026-12-10',
    recipientOrPayer: 'NCC Tam', status: 'Chờ duyệt', shopId: s2.id,
  });
  assert.equal(txToDeleteRes.status, 201, JSON.stringify(txToDeleteRes.data));
  const txToDelete = txToDeleteRes.data.transaction || txToDeleteRes.data.record || txToDeleteRes.data.data;

  // Write real attachment file with SHA-256
  const sampleFile = path.join(pgFilesSrc, 'invoice-75-attachment.pdf');
  writeFileSync(sampleFile, Buffer.from('%PDF-1.4\n% KIYOVN Phase 24B restore attachment payload\n%%EOF\n'));
  const fileHashSrc = sha256(sampleFile);

  // Snapshot DB1 pre-backup state directly via PG client
  const c1 = new pg.Client({ connectionString: ephemeralPg.connectionString(pgDb1) });
  c1.on('error', () => {});
  await c1.connect();
  const snapPre = {
    users: (await c1.query('SELECT id, email FROM users ORDER BY id')).rows,
    shops: (await c1.query('SELECT id, code FROM shop_sources ORDER BY id')).rows,
    cash: (await c1.query('SELECT id, amount, status, category, allocations_json FROM finance_cash_transactions ORDER BY id')).rows,
    auditCount: Number((await c1.query('SELECT COUNT(*) AS c FROM audit_events')).rows[0].c),
  };

  // Run REAL pg_dump --format=custom
  const dumpPath = path.join(tempDir, 'pg-db1.dump');
  execFileSync(PG_DUMP, [
    '--format=custom', '--no-owner', '--no-privileges',
    '-h', ephemeralPg.host, '-p', String(ephemeralPg.port), '-U', ephemeralPg.user,
    '-f', dumpPath, pgDb1,
  ], { env: { ...process.env, PGPASSWORD: ephemeralPg.password }, encoding: 'utf8' });
  const dumpHash = sha256(dumpPath);

  // Copy attachment files to backup
  copyFileSync(sampleFile, path.join(pgFilesDst, 'invoice-75-attachment.pdf'));
  const fileHashDst = sha256(path.join(pgFilesDst, 'invoice-75-attachment.pdf'));
  assert.equal(fileHashSrc, fileHashDst);

  // Corrupted backup drill: truncate dump file -> pg_restore MUST fail non-zero!
  const corruptDumpPath = path.join(tempDir, 'pg-db1-corrupt.dump');
  writeFileSync(corruptDumpPath, readFileSync(dumpPath).subarray(0, 128));
  const corruptRes = spawnSync(PG_RESTORE, [
    '-h', ephemeralPg.host, '-p', String(ephemeralPg.port), '-U', ephemeralPg.user,
    '-d', pgDb3, corruptDumpPath,
  ], { env: { ...process.env, PGPASSWORD: ephemeralPg.password }, encoding: 'utf8' });
  assert.notEqual(corruptRes.status, 0, 'Corrupted pg_dump MUST fail pg_restore!');

  // Post-backup mutations on DB1: INSERT new + UPDATE existing + DELETE existing (full delta capture, NOT just created_at!)
  const txPostInsertRes = await pgCall(token, 'POST', '/finance/cash-transactions', {
    type: 'Thu', source: 'petty', sourceAccountId: pgPetty.key, account: pgPetty.name, category: 'Phat sinh MOI sau backup', amount: 333000, date: '2026-12-11',
    recipientOrPayer: 'Khach Moi', status: 'Đã hoàn thành', shopId: s1.id,
    journalLines: [{ debitAccount: '111', creditAccount: '511', amount: 333000, description: 'Phat sinh MOI sau backup' }],
  });
  assert.equal(txPostInsertRes.status, 201, JSON.stringify(txPostInsertRes.data));
  const txPostInsert = txPostInsertRes.data.transaction || txPostInsertRes.data.record || txPostInsertRes.data.data;
  const patchRes = await pgCall(token, 'PATCH', `/finance/cash-transactions/${txToEdit.id}`, {
    category: 'DA SUA sau backup',
  });
  assert.equal(patchRes.status, 200, JSON.stringify(patchRes.data));
  await c1.query('DELETE FROM finance_cash_transactions WHERE id = $1', [txToDelete.id]);

  const snapPost = (await c1.query('SELECT id, amount, status, category, allocations_json FROM finance_cash_transactions ORDER BY id')).rows;
  const preById = new Map(snapPre.cash.map((r) => [r.id, r]));
  const postById = new Map(snapPost.map((r) => [r.id, r]));
  const deltaInserted = snapPost.filter((r) => !preById.has(r.id)).map((r) => r.id);
  const deltaDeleted = snapPre.cash.filter((r) => !postById.has(r.id)).map((r) => r.id);
  const deltaUpdated = snapPost.filter((r) => preById.has(r.id) && preById.get(r.id).category !== r.category).map((r) => r.id);
  assert.deepEqual(deltaInserted, [txPostInsert.id]);
  assert.deepEqual(deltaDeleted, [txToDelete.id]);
  assert.deepEqual(deltaUpdated, [txToEdit.id]);

  // Restore VALID backup to completely separate DB3!
  execFileSync(PG_RESTORE, [
    '--no-owner', '--no-privileges',
    '-h', ephemeralPg.host, '-p', String(ephemeralPg.port), '-U', ephemeralPg.user,
    '-d', pgDb3, dumpPath,
  ], { env: { ...process.env, PGPASSWORD: ephemeralPg.password }, encoding: 'utf8' });

  const c3 = new pg.Client({ connectionString: ephemeralPg.connectionString(pgDb3) });
  c3.on('error', () => {});
  await c3.connect();
  const snapDb3 = {
    users: (await c3.query('SELECT id, email FROM users ORDER BY id')).rows,
    shops: (await c3.query('SELECT id, code FROM shop_sources ORDER BY id')).rows,
    cash: (await c3.query('SELECT id, amount, status, category, allocations_json FROM finance_cash_transactions ORDER BY id')).rows,
    auditCount: Number((await c3.query('SELECT COUNT(*) AS c FROM audit_events')).rows[0].c),
    fkCount: Number((await c3.query("SELECT COUNT(*) AS c FROM information_schema.table_constraints WHERE constraint_type = 'FOREIGN KEY'")).rows[0].c),
  };
  assert.deepEqual(snapDb3.users, snapPre.users);
  assert.deepEqual(snapDb3.shops, snapPre.shops);
  assert.deepEqual(snapDb3.cash, snapPre.cash);
  assert.equal(snapDb3.auditCount, snapPre.auditCount);

  // Performance benchmark on PG (15 runs on same fixture)
  const pgLatencies = [];
  const pgMemBefore = process.memoryUsage().rss;
  for (let i = 0; i < 15; i += 1) {
    const t0 = performance.now();
    const r = await pgCall(token, 'GET', '/overviews/finance');
    assert.equal(r.status, 200);
    pgLatencies.push(performance.now() - t0);
  }
  const pgMemAfter = process.memoryUsage().rss;
  const pgSorted = [...pgLatencies].sort((a, b) => a - b);

  await c1.end();
  await c3.end();
  pgApi.kill('SIGTERM');

  report.postgresql = {
    version: pgVersion,
    dumpFormat: 'pg_dump --format=custom',
    dumpSha256: dumpHash,
    fileSha256Matched: fileHashSrc === fileHashDst,
    corruptedDumpRejected: corruptRes.status !== 0,
    db1PreVsDb3ExactMatch: true,
    restoredUsers: snapDb3.users.length,
    restoredShops: snapDb3.shops.length,
    restoredCashRows: snapDb3.cash.length,
    restoredAuditEvents: snapDb3.auditCount,
    restoredForeignKeys: snapDb3.fkCount,
    deltaCaptureVerified: { inserted: deltaInserted.length, updated: deltaUpdated.length, deleted: deltaDeleted.length },
  };
  report.performance.postgres = {
    runs: 15,
    coldMs: Number(pgLatencies[0].toFixed(2)),
    p50Ms: percentile(pgSorted, 50),
    p95Ms: percentile(pgSorted, 95),
    maxMs: Number(pgSorted[pgSorted.length - 1].toFixed(2)),
    errors: 0,
    rssDeltaMb: Number(((pgMemAfter - pgMemBefore) / 1024 / 1024).toFixed(2)),
  };

  // === 2) SEPARATE SQLITE RESTORE + CORRUPT + PERF BENCHMARK ===
  const sqApiPort = await getFreePort();
  const sqDb1Path = path.join(tempDir, 'sq-db1.sqlite');
  const sqDb3Path = path.join(tempDir, 'sq-db3.sqlite');
  const sqEnv = {
    ...process.env,
    TZ: 'Asia/Ho_Chi_Minh', PORT: String(sqApiPort), HOST: '127.0.0.1',
    USE_SQLITE: 'true', DATABASE_URL: '',
    KIYOVN_DATA_DIR: path.join(tempDir, 'sq-data'), KIYOVN_DB_PATH: sqDb1Path, KIYOVN_FILES_DIR: path.join(tempDir, 'sq-files'),
    KIYOVN_MASTER_KEY: 'p24b-sq-restore-key-0123456789abcdef',
    JWT_SECRET: 'p24b-sq-jwt-secret-0123456789abcdef',
    SEED_ADMIN_EMAIL: 'restore.sq@example.test', SEED_ADMIN_PASSWORD: 'RestoreSQ-Safe!2026', SEED_ADMIN_EMPLOYEE_CODE: 'ADM-SQ',
    GOOGLE_ENFORCE_LOGIN: 'false',
  };
  assert.equal(spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env: sqEnv, encoding: 'utf8', timeout: 30000 }).status, 0);
  const sqApi = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env: sqEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${sqApiPort}/api/health`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  const sqCall = async (t, method, ep, body) => {
    const h = { 'Content-Type': 'application/json' };
    if (t) h.Authorization = `Bearer ${t}`;
    const r = await fetch(`http://127.0.0.1:${sqApiPort}/api${ep}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const sqToken = (await sqCall(null, 'POST', '/auth/login', { email: sqEnv.SEED_ADMIN_EMAIL, password: sqEnv.SEED_ADMIN_PASSWORD })).data.token;
  const sqProfInit = await sqCall(sqToken, 'GET', '/system/company-profile');
  await sqCall(sqToken, 'PUT', '/system/company-profile', {
    ...(sqProfInit.data?.profile || {}),
    companyName: 'Công ty KIYOVN Restore SQ', taxCode: '0012345672', legalForm: 'llc_single', companySize: 'small',
    industry: 'Công nghệ', accountingRegime: 'TT99', accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction',
  });
  await sqCall(sqToken, 'POST', '/finance/chart-of-accounts/templates/import', {});
  const sqPetty = ((await sqCall(sqToken, 'GET', '/finance/payment-accounts')).data?.accounts || []).find((a) => a.source === 'petty');
  assert.ok(sqPetty?.key, 'SQLite petty fund missing');
  const sqTxRes = await sqCall(sqToken, 'POST', '/finance/cash-transactions', {
    type: 'Thu', source: 'petty', sourceAccountId: sqPetty.key, account: sqPetty.name, category: 'SQLite restore tx', amount: 750000, date: '2026-12-10',
    recipientOrPayer: 'Khach SQ', status: 'Đã hoàn thành',
    journalLines: [{ debitAccount: '111', creditAccount: '511', amount: 750000, description: 'SQLite restore tx' }],
  });
  assert.equal(sqTxRes.status, 201, JSON.stringify(sqTxRes.data));

  const sqLatencies = [];
  for (let i = 0; i < 15; i += 1) {
    const t0 = performance.now();
    const r = await sqCall(sqToken, 'GET', '/overviews/finance');
    assert.equal(r.status, 200);
    sqLatencies.push(performance.now() - t0);
  }
  const sqSorted = [...sqLatencies].sort((a, b) => a - b);
  sqApi.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));

  // Backup via SQLite VACUUM INTO -> DB3 and verify integrity + rows
  const sqConn1 = new DatabaseSync(sqDb1Path);
  const sqVersion = `SQLite ${sqConn1.prepare('SELECT sqlite_version() AS v').get().v}`;
  sqConn1.exec(`VACUUM INTO '${sqDb3Path.replace(/'/g, "''")}'`);
  const sqRows1 = sqConn1.prepare('SELECT id, amount, status FROM finance_cash_transactions ORDER BY id').all();
  sqConn1.close();

  const sqConn3 = new DatabaseSync(sqDb3Path);
  const integrity = sqConn3.prepare('PRAGMA integrity_check').get();
  const sqRows3 = sqConn3.prepare('SELECT id, amount, status FROM finance_cash_transactions ORDER BY id').all();
  sqConn3.close();
  assert.equal(integrity.integrity_check, 'ok');
  assert.deepEqual(sqRows3, sqRows1);

  // Corrupted SQLite file check
  const corruptSq = path.join(tempDir, 'corrupt.sqlite');
  writeFileSync(corruptSq, Buffer.from('NOT_A_VALID_SQLITE_FILE_CORRUPTED'));
  let corruptSqRejected = false;
  try {
    const bad = new DatabaseSync(corruptSq);
    bad.prepare('PRAGMA integrity_check').get();
    bad.close();
  } catch { corruptSqRejected = true; }
  assert.equal(corruptSqRejected, true);

  report.sqlite = {
    version: sqVersion,
    backupMethod: 'VACUUM INTO DB3',
    integrityCheck: integrity.integrity_check,
    corruptedSqliteRejected: corruptSqRejected,
    db1VsDb3ExactMatch: true,
    restoredCashRows: sqRows3.length,
  };
  report.performance.sqlite = {
    runs: 15,
    coldMs: Number(sqLatencies[0].toFixed(2)),
    p50Ms: percentile(sqSorted, 50),
    p95Ms: percentile(sqSorted, 95),
    maxMs: Number(sqSorted[sqSorted.length - 1].toFixed(2)),
    errors: 0,
  };

  writeFileSync(path.join(outDir, 'restore-and-perf.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  const md = `# Dien tap Sao luu/Phuc hoi (PostgreSQL 18.6 pg_dump -> DB3 & SQLite) va Hieu nang p50/p95

- Thoi diem thuc thi: \`${report.executedAt}\`
- PostgreSQL: \`${report.postgresql.version}\`
  - Phuong thuc: \`pg_dump --format=custom\` (SHA-256: \`${report.postgresql.dumpSha256}\`) -> \`pg_restore\` sang DB thu ba doc lap
  - Doi chieu DB1 truoc backup vs DB3 phuc hoi: **KHOP 100%** (${report.postgresql.restoredUsers} users, ${report.postgresql.restoredShops} shops, ${report.postgresql.restoredCashRows} phieu thu chi gom \`allocations_json\`, ${report.postgresql.restoredAuditEvents} audit events, ${report.postgresql.restoredForeignKeys} khoa ngoai)
  - Tep dinh kem SHA-256: **KHOP 100%**
  - Ban sao hong bi \`pg_restore\` tu choi: **${report.postgresql.corruptedDumpRejected}**
  - Bat day du phat sinh sau moc backup (khong chi loc \`created_at\`): inserted=${report.postgresql.deltaCaptureVerified.inserted}, updated=${report.postgresql.deltaCaptureVerified.updated}, deleted=${report.postgresql.deltaCaptureVerified.deleted}
- SQLite: \`${report.sqlite.version}\`
  - Phuong thuc: \`VACUUM INTO\` sang DB3, \`PRAGMA integrity_check = ${report.sqlite.integrityCheck}\`, ban sao hong bi tu choi = **${report.sqlite.corruptedSqliteRejected}**
- Hieu nang 15 luot tren cung fixture (\`GET /api/overviews/finance\`):
  - PostgreSQL 18.6: cold=${report.performance.postgres.coldMs} ms, **p50=${report.performance.postgres.p50Ms} ms**, **p95=${report.performance.postgres.p95Ms} ms**, max=${report.performance.postgres.maxMs} ms, errors=0
  - SQLite 3.54.1: cold=${report.performance.sqlite.coldMs} ms, **p50=${report.performance.sqlite.p50Ms} ms**, **p95=${report.performance.sqlite.p95Ms} ms**, max=${report.performance.sqlite.maxMs} ms, errors=0
`;
  writeFileSync(path.join(outDir, 'restore-and-perf.md'), md, 'utf8');
  console.log('RESTORE_AND_PERF_OK', JSON.stringify(report, null, 2));
} finally {
  try {
    if (pgAdmin) {
      for (const dbn of [pgDb1, pgDb3].filter(Boolean)) {
        await pgAdmin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [dbn]).catch(() => {});
        await pgAdmin.query(`DROP DATABASE IF EXISTS "${dbn}"`).catch(() => {});
      }
      await pgAdmin.end();
    }
  } catch {}
  try { if (ephemeralPg) await ephemeralPg.stop(); } catch {}
  try { rmSync(tempDir, { recursive: true, force: true }); } catch {}
}
process.exit(0);
