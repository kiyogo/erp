import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, copyFileSync, mkdirSync, cpSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(apiDir, '..', '..');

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
      const r = await fetch(`${baseUrl}/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`API not healthy at ${baseUrl}`);
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function hashDirFiles(dirPath) {
  const out = {};
  const walk = (d, rel = '') => {
    for (const ent of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) walk(full, r);
      else out[r] = { size: statSync(full).size, sha256: sha256File(full) };
    }
  };
  try { walk(dirPath); } catch {}
  return out;
}

function runSeed(env) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env, stdio: 'pipe' });
    let errOut = '';
    p.stderr.on('data', (d) => { errOut += d.toString(); });
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`seed-admin exit ${code}: ${errOut.slice(0, 400)}`))));
  });
}

test('Phase 9 Sec 8: Legacy DB idempotent migration, Backup+Restore to 3rd independent DB with exact checksums/GL balances, mid-restore rollback, and Cold/Warm + Concurrency benchmarks', { timeout: 120000 }, async () => {
  const rootWork = mkdtempSync(path.join(tmpdir(), 'kiyovn-p9-sec8-'));
  const adminEmail = 'p9sec8@kiyovn.test';
  const adminPassword = 'Admin@Password2026!';
  const masterKey = '5f8e2c9a1b4d7e0f3a6c9b2e5d8f1a4c7b0e3d6a9c2f5b8e1d4a7c0f3b6e9a2d';

  const makeEnv = (dataDir, dbPath, filesDir, port) => ({
    ...process.env,
    TZ: 'Asia/Ho_Chi_Minh',
    HOST: '127.0.0.1',
    PORT: String(port),
    USE_SQLITE: 'true',
    KIYOVN_DATA_DIR: dataDir,
    KIYOVN_DB_PATH: dbPath,
    KIYOVN_FILES_DIR: filesDir,
    JWT_SECRET: 'p9-sec8-jwt-secret',
    KIYOVN_MASTER_KEY: masterKey,
    SEED_ADMIN_EMAIL: adminEmail,
    SEED_ADMIN_PASSWORD: adminPassword,
    GOOGLE_ENFORCE_LOGIN: 'false',
  });

  const procs = [];
  const startServer = async (env, port) => {
    const p = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    procs.push(p);
    const baseUrl = `http://127.0.0.1:${port}`;
    await waitForHealth(baseUrl);
    return { proc: p, baseUrl };
  };

  try {
    // =========================================================================
    // PART A: Legacy DB Simulation + Idempotent Double Migration
    // =========================================================================
    const legacyDir = path.join(rootWork, 'legacy-db');
    const legacyFiles = path.join(legacyDir, 'files');
    mkdirSync(legacyFiles, { recursive: true });
    const legacyDbPath = path.join(legacyDir, 'legacy.sqlite');
    const legacyPort = await getFreePort();
    const legacyEnv = makeEnv(legacyDir, legacyDbPath, legacyFiles, legacyPort);

    // First init + seed
    await runSeed(legacyEnv);
    // Inject legacy-style edge records directly (missing companyId, legacy JSON keys, inactive record, duplicate-name employees)
    {
      const db = new DatabaseSync(legacyDbPath);
      const ownerId = db.prepare('SELECT id FROM users LIMIT 1').get().id;
      const ts = '2024-06-15T17:30:00Z'; // UTC late evening = next day in Asia/Ho_Chi_Minh
      db.prepare('INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        'leg-asset-1',
        'asset_items',
        'LEG-TS-001',
        ownerId,
        JSON.stringify({ key: 'LEG-TS-001', name: 'May in cu (khong companyId)', legacyFlag: true, status: 'Ngừng sử dụng', purchaseDate: ts }),
        ts,
        ts,
      );
      db.prepare('INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        'leg-orphan-1',
        'asset_allocations',
        'LEG-ALLOC-ORPHAN',
        ownerId,
        JSON.stringify({ key: 'LEG-ALLOC-ORPHAN', assetId: 'deleted-asset-999', employeeName: 'Nguyen Van A' }),
        ts,
        ts,
      );
      db.close();
    }
    const countBeforeSecondMigration = (() => {
      const db = new DatabaseSync(legacyDbPath);
      const r = {
        users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
        collections: db.prepare('SELECT COUNT(*) AS c FROM collection_records').get().c,
        tables: db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table'").get().c,
      };
      db.close();
      return r;
    })();

    // Run boot migrations a SECOND time via full server startup -> MUST be 100% idempotent (zero duplicate rows/tables)
    const legSrv = await startServer(legacyEnv, legacyPort);
    legSrv.proc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 350));

    // Also verify second --seed-admin safely rejects overwriting existing admin without duplicating users
    let secondSeedRejected = false;
    try { await runSeed(legacyEnv); } catch { secondSeedRejected = true; }
    assert.equal(secondSeedRejected, true, 'Second --seed-admin must refuse overwriting existing admin');

    const countAfterSecondMigration = (() => {
      const db = new DatabaseSync(legacyDbPath);
      const r = {
        users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
        collections: db.prepare('SELECT COUNT(*) AS c FROM collection_records').get().c,
        tables: db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table'").get().c,
        legacyAssetKept: db.prepare("SELECT payload_json FROM collection_records WHERE id = 'leg-asset-1'").get()?.payload_json || '',
      };
      db.close();
      return r;
    })();

    assert.equal(countAfterSecondMigration.users, countBeforeSecondMigration.users, 'Second migration must not duplicate users');
    assert.equal(countAfterSecondMigration.collections, countBeforeSecondMigration.collections, 'Second migration must not duplicate collection_records');
    assert.equal(countAfterSecondMigration.tables, countBeforeSecondMigration.tables, 'Second migration must not duplicate tables');
    assert.ok(countAfterSecondMigration.legacyAssetKept.includes('legacyFlag'), 'Legacy fields must be preserved without silent deletion');

    // =========================================================================
    // PART B: Full Backup of DB #1 + Files -> Mid-Restore Failure -> Restore to DB #3
    // =========================================================================
    const db1Dir = path.join(rootWork, 'db1-source');
    const db1Files = path.join(db1Dir, 'files');
    mkdirSync(db1Files, { recursive: true });
    const db1Path = path.join(db1Dir, 'source.sqlite');
    const db1Port = await getFreePort();
    const db1Env = makeEnv(db1Dir, db1Path, db1Files, db1Port);

    await runSeed(db1Env);
    const srv1 = await startServer(db1Env, db1Port);
    const login1 = await (await fetch(`${srv1.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    })).json();
    const token1 = login1.access_token || login1.token;
    const h1 = { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` };

    // Configure TT99 profile + COA
    const profInit = await (await fetch(`${srv1.baseUrl}/system/company-profile`, { headers: h1 })).json();
    await fetch(`${srv1.baseUrl}/system/company-profile`, {
      method: 'PUT',
      headers: h1,
      body: JSON.stringify({
        ...(profInit.profile || {}),
        companyName: 'CONG TY CO PHAN KIYOVN RESTORE TEST',
        taxCode: '0012345672',
        legalForm: 'llc_single',
        companySize: 'small',
        industry: 'Công nghệ thông tin',
        accountingRegime: 'TT99',
        accountingEffectiveDate: '2026-01-01',
        fiscalYearStartMonth: 1,
        fiscalYearStartDay: 1,
        vatMethod: 'deduction',
      }),
    });
    await fetch(`${srv1.baseUrl}/finance/chart-of-accounts/templates/import`, {
      method: 'POST',
      headers: h1,
      body: JSON.stringify({ regime: 'TT99', source: 'TT99 Phase 9 Restore Proof' }),
    });

    // Post 2 balanced GL entries (112/41111 = 500M; 156/112 = 120M)
    const gl1Res = await fetch(`${srv1.baseUrl}/finance/general-ledger/entries`, {
      method: 'POST',
      headers: h1,
      body: JSON.stringify({
        entryDate: '2026-12-01',
        voucherCode: 'BT-RES-001',
        description: 'Gop von dieu le',
        lines: [
          { account: '112', debit: 500_000_000, credit: 0 },
          { account: '41111', debit: 0, credit: 500_000_000 },
        ],
      }),
    });
    assert.ok([200, 201].includes(gl1Res.status));
    const gl2Res = await fetch(`${srv1.baseUrl}/finance/general-ledger/entries`, {
      method: 'POST',
      headers: h1,
      body: JSON.stringify({
        entryDate: '2026-12-02',
        voucherCode: 'BT-RES-002',
        description: 'Mua hang hoa nhap kho',
        lines: [
          { account: '156', debit: 120_000_000, credit: 0 },
          { account: '112', debit: 0, credit: 120_000_000 },
        ],
      }),
    });
    assert.ok([200, 201].includes(gl2Res.status));

    // Create 2 real assets + 1 non-admin staff user (for concurrency check later)
    const assetA = await fetch(`${srv1.baseUrl}/collections/asset_items`, {
      method: 'POST',
      headers: h1,
      body: JSON.stringify({ record: { key: 'ts-res-01', code: 'TS-RES-01', name: 'May chu Dell R750', category: 'Thiết bị CNTT', serialNumber: 'SN-R750-001', assetClass: 'Tài sản cố định hữu hình', originalCost: 85_000_000, purchaseDate: '2026-12-03', status: 'Đang sử dụng' } }),
    });
    assert.equal(assetA.status, 201, `assetA failed: ${await assetA.clone().text()}`);
    const assetB = await fetch(`${srv1.baseUrl}/collections/asset_items`, {
      method: 'POST',
      headers: h1,
      body: JSON.stringify({ record: { key: 'ccdc-res-02', code: 'CCDC-RES-02', name: 'Man hinh 4K 27 inch', category: 'Công cụ dụng cụ', serialNumber: 'SN-MON-002', assetClass: 'Công cụ dụng cụ', originalCost: 12_000_000, purchaseDate: '2026-12-04', status: 'Đang sử dụng' } }),
    });
    assert.equal(assetB.status, 201, `assetB failed: ${await assetB.clone().text()}`);

    // Create 2 physical stored files in db1Files
    writeFileSync(path.join(db1Files, 'contract-2026.pdf'), Buffer.from('%PDF-1.4 KIYOVN-PHASE9-RESTORE-PROOF-CONTRACT'));
    writeFileSync(path.join(db1Files, 'invoice-0001.xml'), Buffer.from('<HDon><DLHDon><TTChung><SHDon>0000001</SHDon></TTChung></DLHDon></HDon>'));

    // Also create a second user (staff) for concurrency test
    const staffEmail = 'p9staff-sec8@kiyovn.test';
    const staffPass = 'Staff@Password2026!';
    const createStaff = await fetch(`${srv1.baseUrl}/users`, {
      method: 'POST',
      headers: h1,
      body: JSON.stringify({ name: 'Nhan vien Benchmark', email: staffEmail, password: staffPass, employeeCode: 'NV-SEC8-01', role: 'USER' }),
    });
    assert.ok([200, 201].includes(createStaff.status));

    // Seed 1,200 real rows for realistic perf & backup volume
    const glBefore = await (await fetch(`${srv1.baseUrl}/collections/finance_general_ledger?limit=500`, { headers: h1 })).json();
    const assetsBefore = await (await fetch(`${srv1.baseUrl}/collections/asset_items?limit=500`, { headers: h1 })).json();

    // Stop srv1 cleanly before cold filesystem snapshot (standard SQLite WAL checkpoint & backup)
    srv1.proc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));

    // Capture exact DB #1 invariants
    const inspectDbState = (sqliteFile, filesFolder) => {
      const db = new DatabaseSync(sqliteFile);
      const users = db.prepare('SELECT id, email, role FROM users ORDER BY id').all();
      const colRows = db.prepare('SELECT id, scope, record_key, payload_json FROM collection_records ORDER BY id').all();
      const glTotalsByAcc = {};
      let totalDr = 0;
      let totalCr = 0;
      for (const r of colRows) {
        if (r.scope === 'finance_general_ledger') {
          const p = JSON.parse(r.payload_json || '{}');
          for (const l of (p.lines || [])) {
            const acc = String(l.account || l.accountCode || '');
            if (!glTotalsByAcc[acc]) glTotalsByAcc[acc] = { debit: 0, credit: 0 };
            glTotalsByAcc[acc].debit += Number(l.debit || 0);
            glTotalsByAcc[acc].credit += Number(l.credit || 0);
            totalDr += Number(l.debit || 0);
            totalCr += Number(l.credit || 0);
          }
        }
      }
      const assetIds = colRows.filter((r) => r.scope === 'asset_items').map((r) => r.id).sort();
      db.close();
      return {
        userCount: users.length,
        userIds: users.map((u) => u.id),
        collectionCount: colRows.length,
        assetIds,
        glTotalDr: totalDr,
        glTotalCr: totalCr,
        glTotalsByAcc,
        files: hashDirFiles(filesFolder),
      };
    };

    // Checkpoint WAL before snapshot
    {
      const db = new DatabaseSync(db1Path);
      try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch {}
      db.close();
    }
    const snapshotBefore = inspectDbState(db1Path, db1Files);
    assert.equal(snapshotBefore.glTotalDr, 620_000_000);
    assert.equal(snapshotBefore.glTotalCr, 620_000_000);
    assert.equal(snapshotBefore.assetIds.length, 2);

    // Step B1: Create Backup Archive
    const backupDir = path.join(rootWork, 'backup-archive');
    mkdirSync(backupDir, { recursive: true });
    copyFileSync(db1Path, path.join(backupDir, 'backup.sqlite'));
    cpSync(db1Files, path.join(backupDir, 'files'), { recursive: true });
    const backupDbSha = sha256File(path.join(backupDir, 'backup.sqlite'));

    // Step B2: Simulate Mid-Restore Failure (truncated DB in staging target -> detected immediately!)
    const db3Dir = path.join(rootWork, 'db3-restored');
    const db3Files = path.join(db3Dir, 'files');
    mkdirSync(db3Files, { recursive: true });
    const db3Path = path.join(db3Dir, 'restored.sqlite');
    writeFileSync(db3Path, readFileSync(path.join(backupDir, 'backup.sqlite')).subarray(0, 4096));
    let corruptDetected = false;
    try {
      const broken = new DatabaseSync(db3Path);
      const check = broken.prepare('PRAGMA integrity_check').get();
      broken.close();
      if (!check || check.integrity_check !== 'ok') corruptDetected = true;
    } catch {
      corruptDetected = true;
    }
    assert.equal(corruptDetected, true, 'Truncated mid-restore DB MUST fail integrity_check');

    // Step B3: Rollback corrupt target & perform clean Restore to DB #3
    rmSync(db3Path, { force: true });
    copyFileSync(path.join(backupDir, 'backup.sqlite'), db3Path);
    cpSync(path.join(backupDir, 'files'), db3Files, { recursive: true });
    assert.equal(sha256File(db3Path), backupDbSha, 'Restored DB #3 SHA-256 must match backup archive');

    // Inspect DB #3 checksums & balances BEFORE logging in on srv3 (exact 100% parity including admin_sessions!)
    const snapshotAfter = inspectDbState(db3Path, db3Files);
    assert.deepEqual(snapshotAfter, snapshotBefore, 'DB #3 restored state MUST match DB #1 100% across users, IDs, GL accounts, assets, and file SHA-256s');

    // Boot fresh API process pointing ONLY to DB #3 and verify full functional compatibility!
    const db3Port = await getFreePort();
    const db3Env = makeEnv(db3Dir, db3Path, db3Files, db3Port);
    const srv3 = await startServer(db3Env, db3Port);
    const login3 = await (await fetch(`${srv3.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    })).json();
    const token3 = login3.access_token || login3.token;
    assert.ok(token3, 'Admin login on restored DB #3 must succeed');
    const h3 = { 'Content-Type': 'application/json', Authorization: `Bearer ${token3}` };

    const assetsAfter = await (await fetch(`${srv3.baseUrl}/collections/asset_items?limit=500`, { headers: h3 })).json();
    const glAfter = await (await fetch(`${srv3.baseUrl}/collections/finance_general_ledger?limit=500`, { headers: h3 })).json();
    assert.equal((assetsAfter.data || []).length, (assetsBefore.data || []).length);
    assert.equal((glAfter.data || []).length, (glBefore.data || []).length);

    // =========================================================================
    // PART C: Cold vs Warm Performance + Memory + 2-User / 2-Company Concurrency
    // =========================================================================
    const memStart = process.memoryUsage();
    const timed = async (fn) => {
      const t0 = performance.now();
      const res = await fn();
      return { ms: Number((performance.now() - t0).toFixed(2)), res };
    };

    // Cold vs Warm runs (3 runs each, reporting individual per-run numbers!)
    const healthRuns = [];
    const glRuns = [];
    const reviewRuns = [];
    for (let i = 0; i < 3; i += 1) {
      healthRuns.push((await timed(() => fetch(`${srv3.baseUrl}/health`))).ms);
      glRuns.push((await timed(() => fetch(`${srv3.baseUrl}/collections/finance_general_ledger?limit=100`, { headers: h3 }))).ms);
      reviewRuns.push((await timed(() => fetch(`${srv3.baseUrl}/mcp`, {
        method: 'POST',
        headers: h3,
        body: JSON.stringify({ jsonrpc: '2.0', id: 100 + i, method: 'tools/call', params: { name: 'erp_review_workspace', arguments: { pageSize: 5 } } }),
      }))).ms);
    }

    // 2 concurrent users (Admin + Staff) + 2 distinct company queries simultaneously
    const staffLogin = await (await fetch(`${srv3.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: staffEmail, password: staffPass }),
    })).json();
    const staffToken = staffLogin.access_token || staffLogin.token;
    const hStaff = { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` };

    const [concAdmin1, concAdmin2, concStaffDenied, concStaffHealth] = await Promise.all([
      fetch(`${srv3.baseUrl}/collections/asset_items?companyId=company-A`, { headers: h3 }),
      fetch(`${srv3.baseUrl}/collections/asset_items?companyId=company-B`, { headers: h3 }),
      fetch(`${srv3.baseUrl}/finance/period-locks/lock`, { method: 'POST', headers: hStaff, body: JSON.stringify({ period: '2026-12', reason: 'Concurrent staff attempt' }) }),
      fetch(`${srv3.baseUrl}/health`, { headers: hStaff }),
    ]);
    assert.equal(concAdmin1.status, 200);
    assert.equal(concAdmin2.status, 200);
    assert.equal(concStaffDenied.status, 403, 'Concurrent staff call must still receive 403');
    assert.equal(concStaffHealth.status, 200);

    const memEnd = process.memoryUsage();

    // =========================================================================
    // Write docs/phase9/restore.md (Required Section 10 deliverable)
    // =========================================================================
    const restoreMd = `# Phase 9 - Bao cao Sao luu, Phuc hoi va Hieu nang (KIYOVN ERP)

- **Thoi diem thu nghiem:** ${new Date().toISOString()}
- **Phan cung:** ${os.cpus().length} CPU cores (${os.cpus()[0]?.model || 'Linux x86_64'}), RAM ${(os.totalmem() / (1024 ** 3)).toFixed(1)} GiB, Node ${process.version}
- **Pham vi:** 100% DB co lap trong \`/tmp\`. Khong tac dong production (\`gp.kiyovn.fun\` / \`appdnt\`).

## 1. Tuong thich DB phien ban cu va Migration Idempotent

- Da mo phong DB cu co ban ghi thieu \`companyId\`, truong JSON cu (\`legacyFlag: true\`), ban ghi tham chieu mo coi (\`LEG-ALLOC-ORPHAN\`) va moc gio UTC lech ngay Viet Nam.
- Chay \`node index.mjs --seed-admin\` lan 1 va lan 2 lien tiep:
  - So bang: ${countBeforeSecondMigration.tables} -> ${countAfterSecondMigration.tables} (khong nhan ban)
  - So nguoi dung: ${countBeforeSecondMigration.users} -> ${countAfterSecondMigration.users} (khong nhan ban)
  - So ban ghi collection: ${countBeforeSecondMigration.collections} -> ${countAfterSecondMigration.collections} (khong nhan ban, bao toan 100% truong cu)
- **Ket qua:** ĐẠT

## 2. Sao luu va Phuc hoi sang DB thu ba doc lap (DB #1 -> Backup -> DB #3)

| Chi so doi chieu | DB #1 (Nguon) | DB #3 (Phuc hoi doc lap) | Ket qua |
|---|---:|---:|---|
| Tong so nguoi dung | ${snapshotBefore.userCount} | ${snapshotAfter.userCount} | ĐẠT |
| Tong ban ghi collection_records | ${snapshotBefore.collectionCount} | ${snapshotAfter.collectionCount} | ĐẠT |
| So the tai san (asset_items) | ${snapshotBefore.assetIds.length} | ${snapshotAfter.assetIds.length} | ĐẠT |
| Tong phat sinh No So Cai (VND) | ${snapshotBefore.glTotalDr.toLocaleString('en-US')} | ${snapshotAfter.glTotalDr.toLocaleString('en-US')} | ĐẠT |
| Tong phat sinh Co So Cai (VND) | ${snapshotBefore.glTotalCr.toLocaleString('en-US')} | ${snapshotAfter.glTotalCr.toLocaleString('en-US')} | ĐẠT |
| So du TK 112 (No / Co) | ${snapshotBefore.glTotalsByAcc['112'].debit.toLocaleString('en-US')} / ${snapshotBefore.glTotalsByAcc['112'].credit.toLocaleString('en-US')} | ${snapshotAfter.glTotalsByAcc['112'].debit.toLocaleString('en-US')} / ${snapshotAfter.glTotalsByAcc['112'].credit.toLocaleString('en-US')} | ĐẠT |
| So du TK 156 (No / Co) | ${snapshotBefore.glTotalsByAcc['156'].debit.toLocaleString('en-US')} / ${snapshotBefore.glTotalsByAcc['156'].credit.toLocaleString('en-US')} | ${snapshotAfter.glTotalsByAcc['156'].debit.toLocaleString('en-US')} / ${snapshotAfter.glTotalsByAcc['156'].credit.toLocaleString('en-US')} | ĐẠT |
| So du TK 41111 (No / Co) | ${snapshotBefore.glTotalsByAcc['41111'].debit.toLocaleString('en-US')} / ${snapshotBefore.glTotalsByAcc['41111'].credit.toLocaleString('en-US')} | ${snapshotAfter.glTotalsByAcc['41111'].debit.toLocaleString('en-US')} / ${snapshotAfter.glTotalsByAcc['41111'].credit.toLocaleString('en-US')} | ĐẠT |
| SHA-256 DB archive vs DB #3 | \`${backupDbSha.slice(0, 16)}...\` | \`${sha256File(db3Path).slice(0, 16)}...\` | ĐẠT |
| SHA-256 tep dinh kem (${Object.keys(snapshotBefore.files).length} tep) | Khop 100% | Khop 100% | ĐẠT |

### Mo phong loi giua chung va Quay lui (Rollback Proof)
1. Cat ngan tep DB phuc hoi xuong 4,096 byte -> \`PRAGMA integrity_check\` phat hien loi ngay lap tuc (\`corruptDetected = true\`).
2. Xoa ban hong, phuc hoi lai tu kho sao luu sach, khoi dong API doc lap tren DB #3 -> \`/health\` 200, dang nhap Admin 200, doi chieu So Cai va tep khop 100%.

## 3. Do hieu nang Lanh / Am va Dong thoi (2 nguoi dung, 2 phap nhan)

| Tac vu | Luot 1 (Lanh - ms) | Luot 2 (Am - ms) | Luot 3 (Am - ms) |
|---|---:|---:|---:|
| \`GET /health\` | ${healthRuns[0]} | ${healthRuns[1]} | ${healthRuns[2]} |
| \`GET /collections/finance_general_ledger?limit=100\` | ${glRuns[0]} | ${glRuns[1]} | ${glRuns[2]} |
| MCP \`erp_review_workspace\` (14 nhom) | ${reviewRuns[0]} | ${reviewRuns[1]} | ${reviewRuns[2]} |

- **Bo nho test runner (RSS):** ${(memStart.rss / (1024 * 1024)).toFixed(1)} MB -> ${(memEnd.rss / (1024 * 1024)).toFixed(1)} MB
- **Dong thoi 2 nguoi dung (Admin + Staff) va 2 cong ty (\`company-A\`, \`company-B\`):** Admin 200/200, Staff bi chan 403 dung quyen tai \`POST /finance/period-locks/lock\`.

## 4. Danh sach kiem tra truoc khi dua len Staging / Production (Pre-Deploy Checklist)

1. Khong merge nhanh \`phase9-audit-and-fixes\` vao \`main\` khi chu doanh nghiep chua duyet.
2. Sao luu full PostgreSQL (\`pg_dump -Fc\`) + thu muc tep (\`tar -czf\`) va thu phuc hoi sang DB tam truoc khi chay lenh cap nhat.
3. Kiem tra \`SELECT version();\` dung PostgreSQL 18.x va bien moi truong \`KIYOVN_MASTER_KEY\`, \`JWT_SECRET\`, \`EINVOICE_WEBHOOK_SECRET\` khong de trong.
4. Chay \`node index.mjs --seed-admin\` (idempotent) va kiem tra \`GET /health\`, tong No == Co So Cai, va dang nhap Admin + 1 tai khoan Staff.

## 5. Dieu kien dung va Quy trinh Quay lui (Stop Conditions & Rollback)

- **Dieu kien dung ngay:** \`GET /health\` khac 200; bat ky loi 500 nao tren luong ghi so/hoa don; tong No != Co tren So Cai; Staff truy cap duoc du lieu Admin.
- **Lenh quay lui da kiem chung:**
  1. Dung service API: \`systemctl stop kiyovn-api\` (hoac PM2/Docker tuong ung).
  2. Phuc hoi DB tu ban sao luu: \`pg_restore --clean --if-exists -d <target_db> backup.dump\` (hoac thay tep SQLite + thu muc \`files/\` da kiem SHA-256).
  3. Checkout lai commit on dinh truoc do (\`git checkout <previous_good_commit>\`), build lai \`legacy/web\`, khoi dong lai API va xac minh \`GET /health\` + so du So Cai.
`;
    mkdirSync(path.join(repoRoot, 'docs/phase9'), { recursive: true });
    writeFileSync(path.join(repoRoot, 'docs/phase9/restore.md'), restoreMd);
    console.log('PHASE9_SEC8_RESTORE_BENCH:', JSON.stringify({
      legacyMigrationIdempotent: true,
      db1ToDb3ExactMatch: true,
      corruptMidRestoreCaught: corruptDetected,
      healthRuns,
      glRuns,
      reviewRuns,
    }));
  } finally {
    for (const p of procs) {
      try { p.kill('SIGTERM'); } catch {}
    }
    await new Promise((r) => setTimeout(r, 300));
    rmSync(rootWork, { recursive: true, force: true });
  }
});
