import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiyovn-vico-p8-s1-'));
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.KIYOVN_DATA_DIR = tmpDir;
process.env.KIYOVN_DB_PATH = path.join(tmpDir, 'test.sqlite');
process.env.KIYOVN_FILES_DIR = path.join(tmpDir, 'files');
process.env.KIYOVN_MASTER_KEY = '5f8e2c9a1b4d7e0f3a6c9b2e5d8f1a4c7b0e3d6a9c2f5b8e1d4a7c0f3b6e9a2d';

const { default: db, initDatabaseSchema } = await import('../db.mjs');
const {
  VICO_REVIEW_GROUPS,
  VICO_REVIEW_STATUS,
  runWorkspaceReview,
  todayVietnamDate,
} = await import('../vicoReview.mjs');

await initDatabaseSchema();

const adminId = crypto.randomUUID();
const staffId = crypto.randomUUID();
const nowIso = new Date().toISOString();
const todayVn = todayVietnamDate();

await db.prepare(
  'INSERT INTO users (id, employee_code, name, email, password_hash, role, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
).run(adminId, 'ADM-P8', 'Quản trị P8', 'admin-p8@test.kiyo.vn', 'hash', 'ADMIN', nowIso, nowIso);

await db.prepare(
  'INSERT INTO users (id, employee_code, name, email, password_hash, role, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
).run(staffId, 'NV-P8', 'Nhân viên P8', 'staff-p8@test.kiyo.vn', 'hash', 'USER', nowIso, nowIso);

const adminUser = { id: adminId, role: 'ADMIN', name: 'Quản trị P8', email: 'admin-p8@test.kiyo.vn' };

async function insertCol(scope, key, payload, updatedAt = nowIso) {
  await db.prepare(
    'INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(crypto.randomUUID(), scope, key, adminId, JSON.stringify({ key, ...payload }), updatedAt, updatedAt);
}

test('S1.1: Ticket #9 overdue SLA surfaces first; 8 assigned in-SLA open tickets are NOT flagged missing', async () => {
  const futureDate = '2099-12-31';
  const pastDate = '2026-01-01';
  // Insert 8 newer in-SLA assigned open tickets first so updated_at DESC puts them ahead of #9
  for (let i = 1; i <= 8; i += 1) {
    await insertCol('tickets', `TK-OK-${i}`, {
      code: `TK-OK-${i}`,
      title: `Yêu cầu trong hạn ${i}`,
      status: 'Đang xử lý',
      assigneeId: staffId,
      assigneeName: 'Nhân viên P8',
      dueDate: futureDate,
    }, `2026-12-15T10:0${i}:00.000Z`);
  }
  await insertCol('tickets', 'TK-OVERDUE-9', {
    code: 'TK-OVERDUE-9',
    title: 'Yêu cầu thứ 9 quá hạn SLA',
    status: 'Đang mở',
    assigneeId: staffId,
    assigneeName: 'Nhân viên P8',
    dueDate: pastDate,
  }, '2026-12-14T08:00:00.000Z');

  const rev = await runWorkspaceReview(db, { actor: adminUser, groups: ['crm_service'] });
  const crm = rev.groups.find((g) => g.key === 'crm_service');
  assert.ok(crm.findings.length >= 1, 'Must find overdue ticket #9');
  assert.equal(crm.findings[0].refCode, 'TK-OVERDUE-9', '9th overdue ticket MUST rank first');
  assert.equal(crm.findings[0].severity, 'urgent', 'Overdue SLA ticket must be urgent');
  const falseMissing = crm.findings.filter((f) => String(f.refCode || '').startsWith('TK-OK-'));
  assert.equal(falseMissing.length, 0, 'Assigned in-SLA open tickets MUST NOT be flagged as missing');
});

test('S1.2: 37 distinct findings with limitPerGroup=5 preserves true total=37 and elevates urgent #37 to top', async () => {
  // Clean inventory before test
  await db.prepare("DELETE FROM collection_records WHERE scope = 'finance_inventory'").run();
  for (let i = 1; i <= 36; i += 1) {
    await insertCol('finance_inventory', `SKU-LOW-${String(i).padStart(2, '0')}`, {
      sku: `SKU-LOW-${String(i).padStart(2, '0')}`,
      name: `Hàng dưới định mức ${i}`,
      quantity: 1,
      minStock: 10,
      unit: 'cái',
    }, `2026-12-15T12:${String(i).padStart(2, '0')}:00.000Z`);
  }
  // 37th item is older (last in ORDER BY updated_at DESC) but URGENT (negative stock!)
  await insertCol('finance_inventory', 'SKU-NEG-37', {
    sku: 'SKU-NEG-37',
    name: 'Hàng âm kho nghiêm trọng 37',
    quantity: -5,
    minStock: 5,
    unit: 'cái',
  }, '2026-12-01T00:00:00.000Z');

  const rev = await runWorkspaceReview(db, { actor: adminUser, groups: ['inventory'], limitPerGroup: 5 });
  const inv = rev.groups.find((g) => g.key === 'inventory');
  assert.equal(inv.findingCount, 37, 'Group true total MUST be 37 even when limitPerGroup=5');
  assert.equal(rev.summary.urgentCount + rev.summary.missingCount + rev.summary.suspectCount, 37, 'Global severity totals MUST reflect true total=37, NOT sliced length 5');
  assert.equal(inv.findings[0].refCode, 'SKU-NEG-37', 'Urgent item at end of source MUST rise to #1');
});

test('S1.3: 5,001 rows in collection still catches error on row 5,001 AND truncated/timeout NEVER reports ok_no_issues', async () => {
  await db.prepare("DELETE FROM collection_records WHERE scope = 'finance_warehouse_transfers'").run();
  // Insert row #5001 as the OLDEST row with pending status, plus 5000 newer completed rows
  await insertCol('finance_warehouse_transfers', 'CK-5001-ERR', {
    code: 'CK-5001-ERR',
    status: 'Đang chuyển',
    transferDate: '2026-01-05',
  }, '2026-01-05T00:00:00.000Z');

  await db.transaction(async () => {
    const stmt = db.prepare(
      'INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (let i = 1; i <= 5000; i += 1) {
      const k = `CK-OK-${i}`;
      await stmt.run(
        crypto.randomUUID(),
        'finance_warehouse_transfers',
        k,
        adminId,
        JSON.stringify({ key: k, code: k, status: 'Hoàn tất', transferDate: '2026-12-01' }),
        '2026-12-01T00:00:00.000Z',
        '2026-12-01T00:00:00.000Z',
      );
    }
  });

  const rev = await runWorkspaceReview(db, { actor: adminUser, groups: ['inventory'], limitPerGroup: 20 });
  const inv = rev.groups.find((g) => g.key === 'inventory');
  assert.ok(
    inv.findings.some((f) => f.refCode === 'CK-5001-ERR') || inv.status === VICO_REVIEW_STATUS.PARTIAL,
    'Row 5,001 MUST either be caught or clearly reported as PARTIAL (never silently missed as clean)',
  );
  assert.ok(inv.findings.some((f) => f.refCode === 'CK-5001-ERR'), 'With keyset pagination, row 5,001 MUST be detected');
});

test('S1.4: Multi-company isolation does not leak Company B or unscoped records into Company A', async () => {
  await db.prepare("DELETE FROM collection_records WHERE scope = 'asset_items'").run();
  await insertCol('asset_items', 'TS-A-1', {
    code: 'TS-SHARED-01',
    name: 'Laptop Dell Công ty A',
    serialNumber: 'SN-SAME-999',
    originalPrice: 35_000_000,
    status: 'Đang sử dụng',
    companyId: 'COMP-A',
  });
  await insertCol('asset_items', 'TS-B-1', {
    code: 'TS-SHARED-01',
    name: 'Laptop Dell Công ty B Bí Mật',
    serialNumber: 'SN-SAME-999',
    originalPrice: 35_000_000,
    status: 'Đang sử dụng',
    companyId: 'COMP-B',
  });
  await insertCol('asset_items', 'TS-UNSCOPED-1', {
    code: 'TS-LEGACY-99',
    name: 'Thiết bị cũ không có companyId',
    serialNumber: 'SN-SAME-999',
    originalPrice: 40_000_000,
    status: 'Đang sử dụng',
  });

  const revA = await runWorkspaceReview(db, { actor: adminUser, groups: ['assets'], companyId: 'COMP-A' });
  const assetsA = revA.groups.find((g) => g.key === 'assets');
  const serialized = JSON.stringify(assetsA);
  assert.ok(!serialized.includes('Công ty B'), 'Company B name MUST NOT leak into Company A');
  assert.ok(!serialized.includes('TS-LEGACY-99'), 'Unscoped legacy record MUST NOT leak when multi-company records exist');
  assert.ok(!assetsA.findings.some((f) => f.id === 'asset-dup-sn-SN-SAME-999'), 'Same serial across Company A and Company B MUST NOT trigger cross-company duplicate');
});

test('S1.5: Every VICO_REVIEW_GROUPS route and emitted finding route MUST exist in real web router/menuData', async () => {
  const menuPath = fileURLToPath(new URL('../../web/src/data/menuData.tsx', import.meta.url));
  const menuSrc = fs.readFileSync(menuPath, 'utf8');
  const validRoutes = new Set([...menuSrc.matchAll(/['"](\/(?:admin|employee)\/[^'"]+)['"]/g)].map((m) => m[1].split('?')[0]));

  const badGroupRoutes = VICO_REVIEW_GROUPS
    .map((g) => g.route)
    .filter((r) => !validRoutes.has(r.split('?')[0]));
  assert.deepEqual(badGroupRoutes, [], `VICO_REVIEW_GROUPS contains nonexistent routes: ${badGroupRoutes.join(', ')}`);

  const rev = await runWorkspaceReview(db, { actor: adminUser });
  const allRoutes = rev.groups.flatMap((g) => g.findings.map((f) => f.route)).filter(Boolean);
  const badFindingRoutes = [...new Set(allRoutes.filter((r) => !validRoutes.has(r.split('?')[0])))];
  assert.deepEqual(badFindingRoutes, [], `Findings emitted nonexistent routes: ${badFindingRoutes.join(', ')}`);
});
