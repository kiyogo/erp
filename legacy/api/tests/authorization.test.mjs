import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-authz-test-'));
const probe = createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env, USE_SQLITE: 'true', PORT: String(port), HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory, KIYOVN_DB_PATH: path.join(directory, 'test.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'authz@example.test', SEED_ADMIN_PASSWORD: 'Authz-Test-26!Secure',
  SEED_ADMIN_EMPLOYEE_CODE: 'TEST-AUTHZ', JWT_SECRET: 'isolated-authz-test-secret',
};
const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(seed.status, 0, seed.stderr);
const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let logs = '';
server.stdout.on('data', chunk => { logs += chunk; });
server.stderr.on('data', chunk => { logs += chunk; });
const storage = new DatabaseSync(env.KIYOVN_DB_PATH);
after(async () => {
  storage.close();
  if (server.exitCode === null) {
    const exited = new Promise(resolve => server.once('exit', resolve));
    server.kill();
    await exited;
  }
  console.log(`Isolated authz evidence: ${directory}`);
});
const base = `http://127.0.0.1:${port}/api/v1`;
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
  if (server.exitCode !== null || i === 99) throw new Error(logs);
  await new Promise(resolve => setTimeout(resolve, 100));
}
const loginResponse = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }) });
assert.equal(loginResponse.status, 200);
const session = await loginResponse.json();
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token || session.token}` };
async function request(route, method = 'GET', payload, expected = 200, headerOverrides = {}) {
  const response = await fetch(`${base}${route}`, { method, headers: { ...headers, ...headerOverrides }, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body));
  return body;
}
const staffEmail = 'staff-authz@example.test';
const staffPassword = 'Staff-Authz-26!Secure';
await request('/users', 'POST', { email: staffEmail, name: 'Nhân viên thường', password: staffPassword, employeeCode: 'AUTHZ-USER', role: 'USER' }, 201);
const staffLogin = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: staffEmail, password: staffPassword }) });
assert.equal(staffLogin.status, 200);
const staffSession = await staffLogin.json();
const staffHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${staffSession.access_token || staffSession.token}` };
async function asStaff(route, method = 'GET', payload) {
  const response = await fetch(`${base}${route}`, { method, headers: staffHeaders, body: payload === undefined ? undefined : JSON.stringify(payload) });
  return response.status;
}

const adminOnlyReads = [
  '/users', '/finance/bank-accounts', '/finance/cash-transactions', '/finance/internal-transfers', '/finance/chart-of-accounts',
  '/collections/payroll', '/collections/finance_cash_counts', '/collections/hr_rewards',
  '/admin/audit-logs', '/admin/system/status', '/system/company-profile', '/crm/contacts', '/finance/payroll/posted-periods',
];
test('nhân viên thường không đọc được dữ liệu quản trị tài chính, nhân sự và hệ thống', async () => {
  const exposed = [];
  for (const route of adminOnlyReads) {
    const status = await asStaff(route);
    if (status === 200) exposed.push(route);
  }
  assert.deepEqual(exposed, [], `Các đường dẫn nhân viên thường đọc được: ${exposed.join(', ')}`);
});

test('nhân viên thường không ghi hoặc tính được nghiệp vụ quản trị', async () => {
  const writes = [
    ['/finance/payroll/calculate', 'POST', { period: '2026-03', region: 'I' }],
    ['/finance/bank-accounts', 'POST', { bankName: 'X', accountNumber: '1', accountHolder: 'X', balance: 0 }],
    ['/finance/cash-transactions', 'POST', {}],
    ['/users', 'POST', { email: 'x@example.test', name: 'X', password: 'Xxxxxxxx-26!Secure', employeeCode: 'X', role: 'ADMIN' }],
    ['/crm/contacts', 'POST', { type: 'customer', name: 'X' }],
    ['/collections/payroll', 'POST', { record: { employeeCode: 'X' } }],
  ];
  const accepted = [];
  for (const [route, method, payload] of writes) {
    const status = await asStaff(route, method, payload);
    if (status < 400) accepted.push(`${method} ${route} -> ${status}`);
  }
  assert.deepEqual(accepted, []);
});

test('không có phiên đăng nhập thì mọi dữ liệu quản trị bị từ chối', async () => {
  const open = [];
  for (const route of ['/users', '/finance/bank-accounts', '/collections/payroll', '/employees', '/crm/contacts']) {
    const status = (await fetch(`${base}${route}`)).status;
    if (status !== 401) open.push(`${route} -> ${status}`);
  }
  assert.deepEqual(open, []);
});

test('nhân viên thường không tạo, sửa hoặc xóa được dữ liệu quản trị trong kho dữ liệu chung', async () => {
  const blocked = ['finance_loans', 'finance_equity', 'finance_budgets', 'hr_employees', 'hr_headcount_quotas', 'hr_training_courses', 'hr_certificates',
    'hr_uniforms', 'asset_items', 'asset_audits', 'business_org_units', 'payroll', 'attendance_shifts', 'attendance_shift_details',
    'crm_feedback', 'admin_roles', 'contract_templates', 'insurance_adjustments', 'insurance_regimes', 'plan_items', 'plan_milestones', 'plan_progress', 'reports_catalog'];
  const accepted = [];
  for (const scope of blocked) {
    for (const [method, route, payload] of [['POST', `/collections/${scope}`, { record: { key: 'x', name: 'x' } }], ['PUT', `/collections/${scope}`, { records: [] }], ['PATCH', `/collections/${scope}/x`, { patch: { name: 'y' } }], ['DELETE', `/collections/${scope}/x`]]) {
      const status = await asStaff(route, method, payload);
      if (status < 400 || status === 404) accepted.push(`${method} ${scope} -> ${status}`);
    }
  }
  assert.deepEqual(accepted, []);
});

test('quản trị viên tạo dữ liệu thì nhân viên thường không thấy bản ghi của người khác', async () => {
  await request('/collections/hr_training_courses', 'POST', { record: { key: 'admin-course', courseCode: 'KH-1', courseName: 'Khóa của quản trị' } }, 201);
  const response = await fetch(`${base}/collections/hr_training_courses?limit=50`, { headers: staffHeaders });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.length, 0);
});

test('nhân viên thường vẫn gửi được các yêu cầu thuộc nghiệp vụ của chính họ', async () => {
  for (const scope of ['leave_requests', 'attendance_overtime', 'attendance_explanations']) {
    const status = await asStaff(`/collections/${scope}`, 'POST', { record: { key: `own-${scope}`, employeeName: 'Nhân viên thường', status: 'Chờ duyệt' } });
    assert.ok(status < 400 || status === 422, `${scope} -> ${status}`);
  }
});

test('hội nhập không tự tạo tài khoản người dùng từ mã nhân viên mẫu', async () => {
  await request('/collections/hr_onboarding_tasks', 'POST', { record: { key: 'sample-task', employeeId: 'emp-sys-9', employeeName: 'Nhân viên giả', empCode: 'NV999999', department: 'Phòng A', position: 'Nhân viên', startDate: '2026-01-05', evaluationDate: '2026-03-05', mentor: 'Người hướng dẫn' } }, 422);
  const body = await request('/users');
  const users = body.data || body.users;
  assert.ok(Array.isArray(users) && users.length > 0, 'danh sách người dùng phải có dữ liệu để phép kiểm tra có ý nghĩa');
  assert.equal(users.some(user => user.employeeCode === 'NV999999' || user.id === 'emp-sys-9'), false);
});

test('nhân viên chỉ tạo được ticket hỗ trợ mới, không sửa hoặc xóa được', async () => {
  await request('/collections/business_org_units', 'POST', { record: { key: 'unit-it', code: 'IT', name: 'Phòng Công nghệ', status: 'Đang hoạt động' } }, 201);
  const created = await fetch(`${base}/collections/tickets`, { method: 'POST', headers: staffHeaders, body: JSON.stringify({ record: { code: 'IT-AUTHZ-1', title: 'Máy tính hỏng', description: 'Không khởi động được', priority: 'Trung bình', department: 'Phòng Công nghệ' } }) });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).record.requester, 'Nhân viên thường');
  assert.equal(await asStaff('/collections/tickets/IT-AUTHZ-1', 'PATCH', { patch: { status: 'Đã hoàn thành' } }), 403);
  assert.equal(await asStaff('/collections/tickets/IT-AUTHZ-1', 'DELETE'), 403);
});

test('nhân viên thấy tài sản được bàn giao cho chính mình sau khi biên bản được xác nhận', async () => {
  const before = await fetch(`${base}/employees/me/assets`, { headers: staffHeaders });
  assert.equal(before.status, 200);
  assert.deepEqual((await before.json()).data, []);
  const asset = { key: 'authz-asset', code: 'TS-AUTHZ-1', name: 'Máy tính xách tay', category: 'Laptop', serialNo: 'SN-AUTHZ-1', status: 'Trong kho', location: 'Kho A', department: 'IT', assignedTo: '', originalPrice: 1000, history: [] };
  await request('/collections/asset_items', 'POST', { record: asset }, 201);
  const allocation = (await request('/assets/allocations', 'POST', { ticketCode: 'CP-AUTHZ-1', type: 'Cấp phát', assetCode: asset.code, employeeCode: 'AUTHZ-USER', department: 'Phòng Công nghệ', position: 'Nhân viên', handoverPerson: 'Thủ kho', allocatedDate: '2026-11-02', expectedReturnDate: 'Vô thời hạn', purpose: 'Cấp phát chính thức cho nhân viên mới', condition: 'Tốt', accessories: 'Sạc' }, 201)).record;
  assert.deepEqual((await (await fetch(`${base}/employees/me/assets`, { headers: staffHeaders })).json()).data, []);
  await request(`/assets/allocations/${allocation.key}/confirm`, 'POST', { receiverName: 'Nhân viên thường' });
  const own = (await (await fetch(`${base}/employees/me/assets`, { headers: staffHeaders })).json()).data;
  assert.equal(own.length, 1);
  assert.equal(own[0].code, 'TS-AUTHZ-1');
  assert.equal(own[0].serial, 'SN-AUTHZ-1');
  assert.equal(own[0].handoverDate, '2026-11-02');
});

test('chặn lỗ hổng RBAC/IDOR trên sổ cái, dashboard, thông báo, kho tài chính, eKYC, hợp đồng trùng tên và đổi mật khẩu', async () => {
  // 1. Sổ cái & khóa kỳ & dashboard stats phải chặn nhân viên thường (403)
  assert.equal(await asStaff('/finance/general-ledger/entries', 'POST', { voucherCode: 'HACK-GL', entryDate: '2026-12-08', description: 'Fake', debitAccount: 'TK 1111', creditAccount: 'TK 5113', amount: 1000 }), 403);
  assert.equal(await asStaff('/finance/general-ledger/close', 'POST', { period: '2026-Q4' }), 403);
  assert.equal(await asStaff('/dashboard/stats', 'GET'), 403);

  // 2. /ekyc/lan-info yêu cầu đăng nhập (401 khi không có token)
  assert.equal((await fetch(`${base}/ekyc/lan-info`)).status, 401);

  // 3. Các phạm vi tài chính/thuế/cấu hình quản trị phải chặn GET từ nhân viên thường (403)
  for (const scope of [
    'finance_general_ledger', 'finance_chart_of_accounts', 'finance_einvoices',
    'finance_einvoice_templates', 'finance_tax', 'finance_tax_types',
    'finance_tax_supplier_reviews', 'enterprise_settings',
  ]) {
    assert.equal(await asStaff(`/collections/${scope}`, 'GET'), 403, `GET /collections/${scope} phải trả 403`);
  }

  // 4. Nhân viên thường không thể ghi/giả mạo employee_payslips (403)
  assert.equal(await asStaff('/collections/employee_payslips', 'POST', { record: { key: 'forged-payslip', gross: 999999999 } }), 403);

  // 5. PATCH /notifications/:id/read không được đọc hoặc đánh dấu thông báo của người khác (IDOR -> 404)
  const adminNotif = (await request('/notifications', 'POST', { title: 'Mật quản trị', message: 'Nội dung bí mật của admin' }, 201)).notification;
  const leakResp = await fetch(`${base}/notifications/${encodeURIComponent(adminNotif.id)}/read`, { method: 'PATCH', headers: staffHeaders });
  assert.equal(leakResp.status, 404);

  // 6. Hợp đồng trùng tên không gây IDOR: 2 nhân viên cùng tên, hợp đồng của A thì B không xem/ký được
  const empA = (await request('/users', 'POST', { email: 'trung-a@example.test', name: 'Nguyễn Văn Trùng', password: 'Trung-A-26!Secure', employeeCode: 'TRUNG-A', role: 'USER' }, 201)).user;
  const empB = (await request('/users', 'POST', { email: 'trung-b@example.test', name: 'Nguyễn Văn Trùng', password: 'Trung-B-26!Secure', employeeCode: 'TRUNG-B', role: 'USER' }, 201)).user;
  const loginB = await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'trung-b@example.test', password: 'Trung-B-26!Secure' }) })).json();
  const headersB = { 'Content-Type': 'application/json', Authorization: `Bearer ${loginB.access_token || loginB.token}` };

  const contractA = (await request('/contracts', 'POST', {
    name: 'Hợp đồng lao động A', contractCategory: 'labor', contractTemplate: 'Hợp đồng lao động chính thức',
    employeeId: empA.id, employeeCode: 'TRUNG-A', employeeName: 'Nguyễn Văn Trùng',
    salary: 25_000_000, startDate: '2026-01-01', annualLeaveDays: 12,
  }, 201)).contract;
  assert.equal(contractA.employeeId, empA.id);

  // Employee B (same full name) must NOT see contractA in list, detail (403), or sign (403)
  const listB = await (await fetch(`${base}/contracts`, { headers: headersB })).json();
  assert.equal(listB.data.some((c) => c.id === contractA.id), false);
  assert.equal((await fetch(`${base}/contracts/${contractA.id}`, { headers: headersB })).status, 403);
  assert.equal((await fetch(`${base}/contracts/${contractA.id}/sign`, { method: 'POST', headers: headersB, body: '{}' })).status, 403);

  // Single-party sign must NOT prematurely mark 'Còn hiệu lực', and signed contract rejects core edits with 409
  const signedA = (await request(`/contracts/${contractA.id}/sign`, 'POST', { signAs: 'company' }, 200)).contract;
  assert.equal(signedA.companySignStatus, 'Đã ký');
  assert.notEqual(signedA.status, 'Còn hiệu lực');
  await request(`/contracts/${contractA.id}`, 'PUT', {
    name: 'Hợp đồng lao động A', contractCategory: 'labor', contractTemplate: 'Hợp đồng lao động chính thức',
    employeeId: empA.id, employeeCode: 'TRUNG-A', employeeName: 'Nguyễn Văn Trùng',
    salary: 99_000_000, startDate: '2026-01-01', annualLeaveDays: 12,
  }, 409);

  // 7. Self password change via /employees/:id/password requires currentPassword (422 missing, 401 wrong) and rejects weak <8-char password (422)
  const noCurrResp = await fetch(`${base}/employees/${empB.id}/password`, {
    method: 'POST', headers: headersB, body: JSON.stringify({ newPassword: 'New-B-26!Secure', confirmPassword: 'New-B-26!Secure' }),
  });
  assert.equal(noCurrResp.status, 422);
  const weakResp = await fetch(`${base}/employees/${empB.id}/password`, {
    method: 'POST', headers: headersB, body: JSON.stringify({ currentPassword: 'Trung-B-26!Secure', newPassword: 'short1', confirmPassword: 'short1' }),
  });
  assert.equal(weakResp.status, 422);
  const wrongCurrResp = await fetch(`${base}/employees/${empB.id}/password`, {
    method: 'POST', headers: headersB, body: JSON.stringify({ currentPassword: 'Wrong-Password!', newPassword: 'New-B-26!Secure', confirmPassword: 'New-B-26!Secure' }),
  });
  assert.equal(wrongCurrResp.status, 401);
  const okCurrResp = await fetch(`${base}/employees/${empB.id}/password`, {
    method: 'POST', headers: headersB, body: JSON.stringify({ currentPassword: 'Trung-B-26!Secure', newPassword: 'New-B-26!Secure', confirmPassword: 'New-B-26!Secure' }),
  });
  assert.equal(okCurrResp.status, 200);

  // 8. /auth/profile decrypts sensitive profile fields (docNumber/idNumber) instead of leaking ciphertext
  await request(`/employees/${empA.id}`, 'PATCH', { details: { docNumber: '079095001234', idNumber: '079095001234', livePhotoUrl: 'data:image/png;base64,AAAA' } }, 200);
  const loginA = await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'trung-a@example.test', password: 'Trung-A-26!Secure' }) })).json();
  const profileA = await (await fetch(`${base}/auth/profile`, { headers: { Authorization: `Bearer ${loginA.access_token || loginA.token}` } })).json();
  assert.equal(profileA.user.details.docNumber, '079095001234');
  assert.equal(profileA.user.details.livePhotoUrl, undefined);
});

test('bảo vệ id/key do máy chủ sở hữu trong collection_records, CRM đa vai trò, chống trùng MST/CCCD, dịch vụ Tax Hub và tài sản canonical ID', async () => {
  // 1. collection_records DB-owned id/key spoof protection
  const createdRec = (await request('/collections/dropdown_custom_items', 'POST', {
    record: { id: 'forged-client-id-999', key: 'temp_1700000001', label: 'Hạng mục thật' },
  }, 201)).record;
  assert.notEqual(createdRec.id, 'forged-client-id-999');
  assert.equal(/^temp_/i.test(createdRec.key), false);
  // PATCH attempting to forge id or key must fail with 422
  await request(`/collections/dropdown_custom_items/${createdRec.key}`, 'PATCH', { patch: { id: 'hijack-id-1' } }, 422);
  await request(`/collections/dropdown_custom_items/${createdRec.key}`, 'PATCH', { patch: { key: 'hijack-key-1' } }, 422);

  // 2. CRM multi-role on ONE legal entity + check-duplicate by MST/CCCD (never by name)
  const multiContact = (await request('/crm/contacts', 'POST', {
    name: 'Công ty Cổ phần Đa Vai Trò',
    roles: ['customer', 'supplier', 'partner'],
    taxCode: '0312345673',
    details: { entityKind: 'organization', citizenId: '079090009999' },
  }, 201)).contact;
  assert.equal(multiContact.id, multiContact.key);
  assert.deepEqual(multiContact.roles, ['customer', 'supplier', 'partner']);

  for (const role of ['customer', 'supplier', 'partner']) {
    const list = await request(`/crm/contacts?type=${role}`);
    assert.equal(list.data.some((c) => c.id === multiContact.id), true, `Multi-role contact phải hiện ở ?type=${role}`);
  }

  // check-duplicate detects MST & CCCD with canonical flat match shape
  const dupMst = await request('/crm/contacts/check-duplicate?taxCode=0312345673');
  assert.equal(dupMst.duplicate, true);
  assert.equal(dupMst.matches[0].id, multiContact.id);
  assert.equal(dupMst.matches[0].matchedBy, 'taxCode');
  const dupCccd = await request('/crm/contacts/check-duplicate?identityNumber=079090009999');
  assert.equal(dupCccd.duplicate, true);
  assert.equal(dupCccd.matches[0].id, multiContact.id);
  assert.equal(dupCccd.matches[0].matchedBy, 'identityNumber');
  // Duplicate CCCD across different role must return 409
  const cccd409 = await request('/crm/contacts', 'POST', {
    name: 'Pháp nhân khác trùng CCCD', type: 'partner', details: { entityKind: 'person', citizenId: '079090009999' },
  }, 409);
  assert.equal(cccd409.code, 'CRM_CONTACT_DUPLICATE');
  // Same name with DIFFERENT/empty MST & CCCD must NOT be auto-blocked or merged
  const sameNameDifferentEntity = (await request('/crm/contacts', 'POST', {
    name: 'Công ty Cổ phần Đa Vai Trò', type: 'customer',
  }, 201)).contact;
  assert.notEqual(sameNameDifferentEntity.id, multiContact.id);

  // 3. enterprise_services accepts Tax Hub serviceCatalog code/name + taxHubServiceCode
  const svc = (await request('/collections/enterprise_services', 'POST', {
    record: {
      code: 'SVC-HOSTING-PRO', name: 'Gói Hosting Pro', category: 'HOSTING_SERVER',
      taxHubServiceCode: 'HOSTING_SERVER', priceMonthly: 500_000, activeContracts: 0, status: 'Đang cung cấp',
    },
  }, 201)).record;
  assert.equal(svc.taxHubServiceCode, 'HOSTING_SERVER');

  // 4. Assets accept canonical assetId + employeeId
  const asset2 = (await request('/collections/asset_items', 'POST', {
    record: { key: 'authz-asset-2', code: 'TS-AUTHZ-2', name: 'Màn hình 4K', category: 'Monitor', serialNo: 'SN-AUTHZ-2', status: 'Trong kho', location: 'Kho A', department: 'IT', assignedTo: '', originalPrice: 5_000_000, history: [] },
  }, 201)).record;
  const staffList = (await request('/users')).data;
  const targetStaff = staffList.find((u) => u.employeeCode === 'AUTHZ-USER');
  const alloc2 = (await request('/assets/allocations', 'POST', {
    ticketCode: 'CP-CANON-1', type: 'Cấp phát', assetId: asset2.id, employeeId: targetStaff.id,
    department: 'Phòng Công nghệ', position: 'Nhân viên', handoverPerson: 'Thủ kho',
    allocatedDate: '2026-11-05', expectedReturnDate: 'Vô thời hạn',
    purpose: 'Cấp phát chính thức cho nhân viên mới', condition: 'Mới',
  }, 201)).record;
  assert.equal(alloc2.assetId, asset2.id);
  assert.equal(alloc2.assetKey, asset2.key);
  assert.equal(alloc2.employeeId, targetStaff.id);

  // 5. Cash transactions accept canonical contactId (on multi-role CRM contact as both customer & supplier), employeeId, staffEmployeeId
  const curProf = (await request('/system/company-profile')).profile;
  await request('/system/company-profile', 'PUT', {
    ...curProf, companyName: 'Authz Test Co', taxCode: '0100109106', legalForm: 'llc_single',
    companySize: 'small', industry: 'Cong nghe', accountingRegime: 'TT133', accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction',
  });
  const bankAcc = (await request('/finance/bank-accounts', 'POST', {
    bankName: 'ACB MultiRole', accountNumber: '9988776655', accountHolder: 'KIYOVN', balance: 10_000_000, status: 'Đang hoạt động',
  }, 201)).account;
  const txCust = (await request('/finance/cash-transactions', 'POST', {
    type: 'Thu', source: 'bank', category: 'Thu tiền khách hàng', amount: 1_000_000, date: '2026-12-08',
    recipientOrPayer: multiContact.name, account: bankAcc.bankName, sourceAccountId: bankAcc.key,
    counterpartyType: 'customer', contactId: multiContact.id, staffEmployeeId: targetStaff.id,
  }, 201)).transaction;
  assert.equal(txCust.id, txCust.key);
  assert.equal(txCust.contactId, multiContact.id);
  assert.equal(txCust.counterpartyContactId, multiContact.id);
  assert.equal(txCust.staffEmployeeId, targetStaff.id);
  assert.equal(txCust.staffEmployeeCode, 'AUTHZ-USER');

  const txSupp = (await request('/finance/cash-transactions', 'POST', {
    type: 'Chi', source: 'bank', category: 'Chi trả nhà cung cấp', amount: 500_000, date: '2026-12-08',
    recipientOrPayer: multiContact.name, account: bankAcc.bankName, sourceAccountId: bankAcc.key,
    counterpartyType: 'supplier', contactId: multiContact.id,
  }, 201)).transaction;
  assert.equal(txSupp.contactId, multiContact.id);

  const txEmp = (await request('/finance/cash-transactions', 'POST', {
    type: 'Chi', source: 'bank', category: 'Tạm ứng nhân viên', amount: 200_000, date: '2026-12-08',
    recipientOrPayer: 'ignored', account: bankAcc.bankName, sourceAccountId: bankAcc.key,
    counterpartyType: 'employee', employeeId: targetStaff.id,
  }, 201)).transaction;
  assert.equal(txEmp.employeeId, targetStaff.id);
  assert.equal(txEmp.employeeCode, 'AUTHZ-USER');
});
