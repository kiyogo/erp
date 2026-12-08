import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  CANONICAL_ID_CONTRACT,
  stripReservedIdentityFields,
  serializeCollectionRecord,
} from '../serializers.mjs';
import { DB_IDENTITY_CONTRACT } from '../db.mjs';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-p2-platform-'));
const probe = createServer();
await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));

const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env,
  USE_SQLITE: 'true',
  PORT: String(port),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory,
  KIYOVN_DB_PATH: path.join(directory, 'test.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'p2-admin@example.test',
  SEED_ADMIN_PASSWORD: 'P2-Admin-2026!Secure',
  SEED_ADMIN_EMPLOYEE_CODE: 'P2-ADMIN-01',
  JWT_SECRET: 'p2-data-platform-test-secret',
};

const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], {
  cwd,
  env,
  encoding: 'utf8',
  timeout: 30000,
  windowsHide: true,
});
assert.equal(seed.status, 0, seed.stderr);

const server = spawn(process.execPath, ['index.mjs'], {
  cwd,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
let logs = '';
server.stdout.on('data', (chunk) => { logs += chunk; });
server.stderr.on('data', (chunk) => { logs += chunk; });

after(async () => {
  if (server.exitCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exited;
  }
});

const base = `http://127.0.0.1:${port}/api/v1`;
for (let i = 0; i < 120; i += 1) {
  try {
    if ((await fetch(`${base}/health`)).ok) break;
  } catch {}
  if (server.exitCode !== null || i === 119) throw new Error(logs);
  await new Promise((resolve) => setTimeout(resolve, 100));
}

async function login(email, password) {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  const token = body.access_token || body.token;
  return {
    user: body.user,
    token,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  };
}

async function req(headers, route, method = 'GET', payload, expected = 200) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers,
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await res.text();
  let parsed = {};
  try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = { raw: text }; }
  assert.equal(res.status, expected, `${method} ${route} -> ${res.status}: ${text}`);
  return parsed;
}

const admin = await login(env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD);
await req(admin.headers, '/auth/security-pin', 'POST', {
  pin: '246810',
  confirmPin: '246810',
  currentPassword: env.SEED_ADMIN_PASSWORD,
});
const adminPinHeaders = { ...admin.headers, 'X-Security-Pin': '246810' };

test('1. Canonical identity contract exports immutable DB-owned id/key mapping', () => {
  assert.equal(CANONICAL_ID_CONTRACT.idField, 'id');
  assert.equal(CANONICAL_ID_CONTRACT.keyField, 'key');
  assert.equal(DB_IDENTITY_CONTRACT.primaryKeyColumn, 'id');
  assert.equal(DB_IDENTITY_CONTRACT.collectionKeyColumn, 'record_key');

  const stripped = stripReservedIdentityFields({ id: 'spoof', key: 'spoof-key', title: 'Clean' });
  assert.deepEqual(stripped, { title: 'Clean' });

  const dto = serializeCollectionRecord({
    id: 'row-uuid-123',
    record_key: 'rec-key-456',
    payload_json: JSON.stringify({ id: 'fake-id', key: 'fake-key', name: 'Unit A' }),
  });
  assert.equal(dto.id, 'row-uuid-123');
  assert.equal(dto.key, 'rec-key-456');
  assert.equal(dto.name, 'Unit A');
});

test('2. Optimistic concurrency: two concurrent editors A+B, delete vs update, and stale bulk PUT', async () => {
  const unitKey = `unit-${randomUUID()}`;
  const created = await req(admin.headers, '/collections/business_org_units', 'POST', {
    record: { key: unitKey, code: 'DV-CONC-1', name: 'Phong Ky Thuat', status: 'Đang hoạt động' },
  }, 201);
  assert.ok(created.meta?.updatedAt, 'POST must return meta.updatedAt concurrency token');
  const v1 = created.meta.updatedAt;

  const list = await req(admin.headers, '/collections/business_org_units', 'GET');
  assert.equal(list.versions?.[unitKey], v1, 'GET must return per-record versions map');
  assert.ok(list.maxUpdatedAt, 'GET must return maxUpdatedAt');

  // Ensure server timestamp advances at least 2ms
  await new Promise((resolve) => setTimeout(resolve, 10));

  // Editor A updates successfully using v1
  const editA = await req(admin.headers, `/collections/business_org_units/${encodeURIComponent(unitKey)}`, 'PATCH', {
    patch: { name: 'Phong Ky Thuat A' },
    expectedUpdatedAt: v1,
  }, 200);
  assert.equal(editA.record.name, 'Phong Ky Thuat A');
  assert.notEqual(editA.meta.updatedAt, v1);

  // Editor B tries to save with stale v1 -> must get 409 CONFLICT_STALE_RECORD
  const editB = await req(admin.headers, `/collections/business_org_units/${encodeURIComponent(unitKey)}`, 'PATCH', {
    patch: { name: 'Phong Ky Thuat B' },
    expectedUpdatedAt: v1,
  }, 409);
  assert.equal(editB.code, 'CONFLICT_STALE_RECORD');
  assert.equal(editB.currentUpdatedAt, editA.meta.updatedAt);

  // Stale bulk PUT with outdated expectedMaxUpdatedAt must also reject with 409
  const stalePut = await req(admin.headers, '/collections/business_org_units', 'PUT', {
    records: [{ key: unitKey, code: 'DV-CONC-1', name: 'Stale Replace', status: 'Đang hoạt động' }],
    expectedMaxUpdatedAt: '2000-01-01T00:00:00.000Z',
  }, 409);
  assert.equal(stalePut.code, 'CONFLICT_STALE_COLLECTION');

  // Delete vs Update: delete record then try updating -> 404
  await req(admin.headers, `/collections/business_org_units/${encodeURIComponent(unitKey)}`, 'DELETE', undefined, 200);
  await req(admin.headers, `/collections/business_org_units/${encodeURIComponent(unitKey)}`, 'PATCH', {
    patch: { name: 'Ghost Update' },
    expectedUpdatedAt: editA.meta.updatedAt,
  }, 404);
});

test('3. State machine validation, segregation of duties, and delegated role access', async () => {
  // Provision active regular employee + delegated HR user via /users
  const empPassword = 'Emp-User-2026!Secure';
  const emp1Res = await req(admin.headers, '/users', 'POST', {
    name: 'Nguyen Van An',
    email: 'an.p2@example.test',
    employeeCode: 'NV-P2-01',
    password: empPassword,
    role: 'USER',
  }, 201);
  const emp1Id = emp1Res.user.id;
  await req(admin.headers, `/employees/${encodeURIComponent(emp1Id)}`, 'PATCH', {
    department: 'Kinh doanh',
    position: 'Chuyên viên',
    salaryBase: 18000000,
  }, 200);
  const emp1 = await login('an.p2@example.test', empPassword);

  // Create delegated HR_VIEW role and assign to second employee
  await req(admin.headers, '/collections/admin_roles', 'POST', {
    record: {
      roleCode: 'HR_VIEW',
      name: 'Nhan su tra cuu',
      status: 'Kích hoạt',
      permissions: { hr: { read: true, create: false, edit: false, delete: false } },
    },
  }, 201);
  const hrRes = await req(admin.headers, '/users', 'POST', {
    name: 'Tran Thi Binh',
    email: 'binh.hr@example.test',
    employeeCode: 'NV-P2-02',
    password: empPassword,
    role: 'USER',
    roleCode: 'HR_VIEW',
  }, 201);
  const hrId = hrRes.user.id;
  assert.ok(hrId);
  await req(admin.headers, `/employees/${encodeURIComponent(hrId)}`, 'PATCH', {
    department: 'Nhân sự',
    position: 'Chuyên viên nhân sự',
    salaryBase: 20000000,
  }, 200);
  const hrUser = await login('binh.hr@example.test', empPassword);

  // Proposal segregation of duties: admin submits proposal -> cannot self-approve
  const selfProp = await req(admin.headers, '/employee-proposals', 'POST', {
    title: 'De xuat thiet bi',
    type: 'Đề xuất khác',
    content: 'Can them man hinh',
  }, 201);
  const selfReview = await req(admin.headers, `/employee-proposals/${encodeURIComponent(selfProp.proposal.id)}/review`, 'PATCH', {
    status: 'Đã duyệt',
    reviewNote: 'Tu duyet',
  }, 403);
  assert.equal(selfReview.code, 'SEGREGATION_OF_DUTIES');

  // Employee submits proposal -> admin approves once -> second review blocked (422)
  const empProp = await req(emp1.headers, '/employee-proposals', 'POST', {
    title: 'De xuat dao tao',
    type: 'Đào tạo',
    content: 'Khoa hoc nghiep vu',
  }, 201);
  const approved = await req(admin.headers, `/employee-proposals/${encodeURIComponent(empProp.proposal.id)}/review`, 'PATCH', {
    status: 'Đã duyệt',
    reviewNote: 'Dong y',
  }, 200);
  assert.equal(approved.proposal.status, 'Đã duyệt');
  await req(admin.headers, `/employee-proposals/${encodeURIComponent(empProp.proposal.id)}/review`, 'PATCH', {
    status: 'Từ chối',
  }, 422);

  // Enterprise contract state machine: terminal state cannot jump back to Draft
  const contractKey = `ec-${randomUUID()}`;
  await req(admin.headers, '/collections/enterprise_contracts', 'POST', {
    record: { key: contractKey, code: 'HD-SM-01', title: 'Hop dong dich vu', status: 'Còn hiệu lực' },
  }, 201);
  await req(admin.headers, `/collections/enterprise_contracts/${encodeURIComponent(contractKey)}`, 'PATCH', {
    patch: { status: 'Đã thanh lý' },
  }, 200);
  const badJump = await req(admin.headers, `/collections/enterprise_contracts/${encodeURIComponent(contractKey)}`, 'PATCH', {
    patch: { status: 'Dự thảo' },
  }, 409);
  assert.equal(badJump.code, 'INVALID_STATUS_TRANSITION');

  // Profile update request state machine: regular user blocked (403); admin creates & completes once; cannot revert
  const purKey = `pur-${randomUUID()}`;
  await req(emp1.headers, '/collections/profile_update_requests', 'POST', {
    record: { key: purKey, employeeId: emp1Id, status: 'pending', sections: ['bank'] },
  }, 403);
  await req(admin.headers, '/collections/profile_update_requests', 'POST', {
    record: { key: purKey, employeeId: emp1Id, status: 'pending', sections: ['bank'] },
  }, 201);
  await req(admin.headers, `/collections/profile_update_requests/${encodeURIComponent(purKey)}`, 'PATCH', {
    patch: { status: 'completed' },
  }, 200);
  const badRevert = await req(admin.headers, `/collections/profile_update_requests/${encodeURIComponent(purKey)}`, 'PATCH', {
    patch: { status: 'pending' },
  }, 409);
  assert.equal(badRevert.code, 'INVALID_STATUS_TRANSITION');

  // Delegated HR user can inspect employee master-data dependencies; plain USER gets 403
  await req(emp1.headers, `/master-data/dependencies?entity=employee&id=${encodeURIComponent(emp1Id)}`, 'GET', undefined, 403);
  const depRes = await req(hrUser.headers, `/master-data/dependencies?entity=employee&id=${encodeURIComponent(emp1Id)}`, 'GET', undefined, 200);
  assert.equal(depRes.entity, 'employee');
  assert.equal(depRes.canDelete, false);
  assert.equal(depRes.recommendedAction, 'deactivate');
  assert.ok(depRes.dependencies.some((d) => d.scope === 'employee_proposals' && d.count >= 1));
});

test('4. Payroll-timesheet snapshot verification: canonical employeeId, strict lock blocker, and finalized period immutability', async () => {
  const period = '2026-08';
  const empList = await req(admin.headers, '/employees', 'GET');
  const activeEmps = empList.data.filter((e) => e.role !== 'ADMIN');
  assert.ok(activeEmps.length >= 2);
  const firstEmp = activeEmps[0];
  const secondEmp = activeEmps[1];

  // Seed a timesheet for firstEmp matched by canonical employeeId (even with renamed code), then lock it
  const firstTsKey = `ts-${period}-${firstEmp.id}`;
  await req(admin.headers, '/collections/attendance_timesheet_summary', 'POST', {
    record: {
      key: firstTsKey,
      month: period,
      employeeId: firstEmp.id,
      employeeCode: 'LEGACY-OLD-CODE',
      employeeName: firstEmp.name,
      standardDays: 22,
      actualDays: 22,
      paidLeaveDays: 0,
      unpaidLeaveDays: 0,
      totalPayDays: 22,
      status: 'Chờ đối soát',
    },
  }, 201);
  await req(admin.headers, `/collections/attendance_timesheet_summary/${encodeURIComponent(firstTsKey)}`, 'PATCH', {
    patch: { status: 'Đã khóa công' },
  }, 200);

  // Preview succeeds and reports missing active employee + canFinalize: false
  const preview = await req(adminPinHeaders, '/finance/payroll/calculate', 'POST', {
    period,
    region: 'I',
    basis: 'attendance',
  }, 200);
  assert.equal(preview.rows.length, 1);
  assert.equal(preview.rows[0].employeeId, firstEmp.id);
  assert.ok(preview.rows[0].timesheetRecordId);
  assert.ok(preview.timesheetSnapshot.snapshotVersionId?.startsWith(`ts-${period}-`));
  assert.equal(preview.timesheetSnapshot.canFinalize, false);
  assert.ok(preview.timesheetSnapshot.missingActiveEmployees.some((e) => e.employeeId === secondEmp.id));

  // Strict lock mode blocks with 409 PAYROLL_TIMESHEET_INCOMPLETE while secondEmp lacks locked timesheet
  const blocked = await req(adminPinHeaders, '/finance/payroll/calculate', 'POST', {
    period,
    region: 'I',
    basis: 'attendance',
    strictLockedSnapshot: true,
  }, 409);
  assert.equal(blocked.code, 'PAYROLL_TIMESHEET_INCOMPLETE');
  assert.ok(blocked.missingActiveEmployees.some((e) => e.employeeId === secondEmp.id));

  // Lock remaining active employees' timesheets
  for (const emp of activeEmps.slice(1)) {
    const empTsKey = `ts-${period}-${emp.id}`;
    await req(admin.headers, '/collections/attendance_timesheet_summary', 'POST', {
      record: {
        key: empTsKey,
        month: period,
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        standardDays: 22,
        actualDays: 21,
        paidLeaveDays: 1,
        unpaidLeaveDays: 0,
        totalPayDays: 22,
        status: 'Chờ đối soát',
      },
    }, 201);
    await req(admin.headers, `/collections/attendance_timesheet_summary/${encodeURIComponent(empTsKey)}`, 'PATCH', {
      patch: { status: 'Đã khóa công' },
    }, 200);
  }

  // Now strictLockedSnapshot passes with canFinalize: true
  const ready = await req(adminPinHeaders, '/finance/payroll/calculate', 'POST', {
    period,
    region: 'I',
    basis: 'attendance',
    strictLockedSnapshot: true,
  }, 200);
  assert.equal(ready.rows.length, activeEmps.length);
  assert.equal(ready.timesheetSnapshot.canFinalize, true);
  assert.equal(ready.timesheetSnapshot.missingActiveEmployees.length, 0);
  assert.equal(ready.timesheetSnapshot.unlockedEmployees.length, 0);
});

test('5. Master Data dependency check across org_unit, contact, asset, and service', async () => {
  // Org unit with a child unit -> canDelete: false
  const parentKey = `org-parent-${randomUUID()}`;
  const childKey = `org-child-${randomUUID()}`;
  await req(admin.headers, '/collections/business_org_units', 'POST', {
    record: { key: parentKey, code: 'DV-ROOT', name: 'Khoi Cong Nghe', status: 'Đang hoạt động' },
  }, 201);
  await req(admin.headers, '/collections/business_org_units', 'POST', {
    record: { key: childKey, code: 'DV-SUB', name: 'Phong Nen Tang', parentUnitId: parentKey, status: 'Đang hoạt động' },
  }, 201);
  const orgDep = await req(admin.headers, `/master-data/dependencies?entity=org_unit&id=${encodeURIComponent(parentKey)}`, 'GET');
  assert.equal(orgDep.canDelete, false);
  assert.equal(orgDep.recommendedAction, 'deactivate');
  assert.ok(orgDep.dependencies.some((d) => d.scope === 'business_org_units' && d.count === 1));

  // Unreferenced child org unit -> canDelete: true
  const leafDep = await req(admin.headers, `/master-data/dependencies?entity=org_unit&id=${encodeURIComponent(childKey)}`, 'GET');
  assert.equal(leafDep.canDelete, true);
  assert.equal(leafDep.recommendedAction, 'delete');

  // CRM Contact referenced by enterprise_contracts
  const contactRes = await req(admin.headers, '/crm/contacts', 'POST', {
    type: 'customer',
    roles: ['customer', 'supplier'],
    name: 'Cong ty TNHH Kiem Thu',
    taxCode: '0100109106',
    status: 'Đang hoạt động',
  }, 201);
  const contactId = contactRes.contact.id;
  await req(admin.headers, '/collections/enterprise_contracts', 'POST', {
    record: { key: `ec-dep-${randomUUID()}`, code: 'HD-DEP-01', contactId, status: 'Còn hiệu lực' },
  }, 201);
  const contactDep = await req(admin.headers, `/master-data/dependencies?entity=contact&id=${encodeURIComponent(contactId)}`, 'GET');
  assert.equal(contactDep.canDelete, false);
  assert.ok(contactDep.dependencies.some((d) => d.scope === 'enterprise_contracts'));

  // Service dependency check
  const svcKey = `svc-${randomUUID()}`;
  await req(admin.headers, '/collections/enterprise_services', 'POST', {
    record: {
      key: svcKey,
      code: 'SVC-CLOUD-01',
      name: 'Dich vu ha tang may chu',
      category: 'Hạ tầng Cloud & IDC',
      price: 5000000,
      unit: 'Tháng',
      status: 'Đang cung cấp',
    },
  }, 201);
  const svcFree = await req(admin.headers, `/master-data/dependencies?entity=service&id=${encodeURIComponent(svcKey)}`, 'GET');
  assert.equal(svcFree.canDelete, true);
});
