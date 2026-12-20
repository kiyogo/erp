import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { after, test } from 'node:test';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-enterprise-operations-test-'));
const probe = createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env, USE_SQLITE: 'true', PORT: String(port), HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory, KIYOVN_DB_PATH: path.join(directory, 'test.sqlite'), KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'enterprise-operations@example.test', SEED_ADMIN_PASSWORD: 'Operations-Test-26!Safe',
  SEED_ADMIN_EMPLOYEE_CODE: 'TEST-RECRUITMENT', JWT_SECRET: 'isolated-enterprise-operations-test-secret-not-for-deployment',
};
const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(seed.status, 0, seed.stderr);
const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let logs = '';
server.stdout.on('data', chunk => { logs += chunk; }); server.stderr.on('data', chunk => { logs += chunk; });
after(async () => {
  if (server.exitCode === null) { const exit = new Promise(resolve => server.once('exit', resolve)); server.kill(); await exit; }
  console.log(`Operations API evidence: ${directory}`);
});
const base = `http://127.0.0.1:${port}/api/v1`;
for (let attempt = 0; attempt < 100; attempt++) {
  try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
  if (server.exitCode !== null || attempt === 99) throw new Error(logs);
  await new Promise(resolve => setTimeout(resolve, 100));
}
const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }) });
assert.equal(login.status, 200);
const session = await login.json();
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token || session.token}` };
async function request(route, method = 'GET', payload, expected = 200) {
  const response = await fetch(`${base}${route}`, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const body = await response.json();
  if (response.status >= 500) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(response.status, expected, JSON.stringify({ body, server: response.status >= 500 ? logs : undefined }));
  return body;
}

test('enterprise register persists metadata and exact original / Word files without fabricated signature claims', async () => {
  const record = { key: 'doc-1', docCode: 'VB-TEST-1', title: 'Actual test record', docCategory: 'Công văn điều hành', direction: 'Nội bộ ban hành', issuingAuthority: 'Test office', issuedDate: '2026-10-20', effectiveDate: '2026-10-21', securityLevel: 'Nội bộ công ty', status: 'Dự thảo thẩm định', tags: ['Test'], caSigned: true, fileSize: 'FAKE', sha256Hash: 'FAKE' };
  let saved = (await request('/collections/enterprise_documents', 'POST', { record }, 201)).record;
  assert.equal(saved.caSigned, false); assert.equal(saved.sha256Hash, ''); assert.equal(saved.fileSizeBytes, 0);
  const route = '/collections/enterprise_documents/doc-1';
  await request(route, 'PATCH', { patch: { effectiveDate: '2026-10-19' } }, 422);
  await request(route, 'PATCH', { patch: { expirationDate: '2026-10-01' } }, 422);
  await request(route, 'PATCH', { patch: { fileNodeId: 'missing' } }, 404);
  await request('/collections/enterprise_documents', 'POST', { record: { ...record, key: 'duplicate' } }, 409);
  await request('/collections/enterprise_documents', 'PUT', { records: [] }, 405);
  const workspace = await request('/files?scope=employee');
  async function upload(name, bytes, mime) {
    const response = await fetch(`${base}/files/upload`, { method: 'POST', headers: { Authorization: headers.Authorization, 'Content-Type': mime, 'X-File-Name': encodeURIComponent(name), 'X-Parent-Id': workspace.context.parentId }, body: bytes });
    assert.equal(response.status, 201); return (await response.json()).file;
  }
  const scan = Buffer.from('ORIGINAL PDF bytes including Tiếng Việt');
  const file = await upload('Tài liệu gốc.pdf', scan, 'application/pdf');
  const wordBytes = Buffer.from('PK actual byte equality fixture');
  const word = await upload('soan-thao.docx', wordBytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  saved = (await request(route, 'PATCH', { patch: { fileNodeId: file.id, wordFileNodeId: word.id, fileSizeBytes: 999, caSigned: true, summary: 'saved detail', status: 'Mới ban hành' } })).record;
  const { createHash } = await import('node:crypto');
  assert.equal(saved.fileName, file.name); assert.equal(saved.fileSizeBytes, scan.length);
  assert.equal(saved.sha256Hash, createHash('sha256').update(scan).digest('hex'));
  assert.equal(saved.wordSha256Hash, createHash('sha256').update(wordBytes).digest('hex'));
  assert.equal(saved.caSigned, false); assert.equal(saved.updatedBy, session.user.name);
  assert.ok(saved.history.every(item => item.actorId === session.user.id));
  for (const [id, bytes] of [[file.id, scan], [word.id, wordBytes]]) {
    const response = await fetch(`${base}/files/${id}/download`, { headers });
    assert.equal(response.status, 200); assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  }
  await request(route, 'DELETE');
  assert.equal((await request('/collections/enterprise_documents')).data.length, 0);
  assert.equal((await fetch(`${base}/files/${file.id}/download`, { headers })).status, 200, 'deleting metadata must retain physical attachments');
});

test('user administration preserves profile fields, paginates and retains an active administrator', async () => {
  await request(`/users/${session.user.id}`, 'PATCH', { role: 'USER' }, 422);
  await request(`/users/${session.user.id}`, 'PATCH', { isActive: false }, 422);
  await request('/users', 'POST', { email: 'invalid@example.test', name: 'Invalid role', password: 'Operations-Test-26!Safe', role: 'OWNER' }, 422);
  const created = (await request('/users', 'POST', {
    email: 'staff@example.test', name: 'Actual staff', password: 'Operations-Test-26!Safe', role: 'USER', employeeCode: 'STAFF-TEST',
    department: 'Old office', position: 'Assistant', phone: '0900000000', status: 'Thử việc',
    joinDate: '2026-11-01', avatar: 'data:image/png;base64,aGVsbG8=',
    details: {
      firstName: 'staff', middleLastName: 'Actual', birthDate: '1998-02-03', gender: 'Nữ',
      resAddress: 'Hà Nội', personalEmail: 'staff.personal@example.test', manager: session.user.name,
      managerId: session.user.id, jobTitle: 'Trợ lý', probationDate: '2026-10-01', officialDate: '2026-11-01',
      workPhone: '02430000000', workEmail: 'staff@example.test',
    },
  }, 201)).user;
  let employeeProfile = (await request(`/employees/${created.id}`)).employee;
  assert.equal(employeeProfile.status, 'Thử việc');
  assert.equal(employeeProfile.phone, '0900000000');
  assert.equal(employeeProfile.avatar, 'data:image/png;base64,aGVsbG8=');
  assert.equal(employeeProfile.details.firstName, 'staff');
  assert.equal(employeeProfile.details.middleLastName, 'Actual');
  assert.equal(employeeProfile.details.birthDate, '1998-02-03');
  assert.equal(employeeProfile.details.gender, 'Nữ');
  assert.equal(employeeProfile.details.resAddress, 'Hà Nội');
  assert.equal(employeeProfile.details.personalEmail, 'staff.personal@example.test');
  assert.equal(employeeProfile.details.managerId, session.user.id);
  assert.equal(employeeProfile.details.workEmail, 'staff@example.test');
  await request(`/users/${created.id}`, 'PATCH', { isActive: 'false' }, 422);
  const updated = (await request(`/users/${created.id}`, 'PATCH', {
    department: 'Updated office', position: 'Manager', phone: '0911111111', status: 'Chính thức',
    joinDate: '2026-11-02', details: {
      firstName: 'Staff', birthDate: '1998-02-04', gender: 'Nam', resAddress: 'Đà Nẵng',
      personalEmail: 'staff.updated@example.test', workEmail: 'staff@example.test',
      manager: session.user.name, managerId: session.user.id, jobTitle: 'Quản lý',
      probationDate: '2026-10-01', officialDate: '2026-11-02', workPhone: '02431111111',
    },
  })).user;
  assert.equal(updated.department, 'Updated office'); assert.equal(updated.position, 'Manager'); assert.equal(updated.isActive, true);
  employeeProfile = (await request(`/employees/${created.id}`)).employee;
  assert.equal(employeeProfile.status, 'Chính thức');
  assert.equal(employeeProfile.phone, '0911111111');
  assert.equal(employeeProfile.joinDate, '2026-11-02');
  assert.equal(employeeProfile.details.birthDate, '1998-02-04');
  assert.equal(employeeProfile.details.resAddress, 'Đà Nẵng');
  assert.equal(employeeProfile.details.personalEmail, 'staff.updated@example.test');
  assert.equal(employeeProfile.details.jobTitle, 'Quản lý');
  await request(`/users/${created.id}`, 'PATCH', { details: { birthDate: '31/02/1998' } }, 422);
  await request(`/users/${created.id}`, 'PATCH', { details: { workEmail: 'not-an-email' } }, 422);
  await request(`/users/${created.id}`, 'PATCH', { status: 'Đã nghỉ việc', isActive: true }, 422);
  employeeProfile = (await request(`/employees/${created.id}`)).employee;
  assert.equal(employeeProfile.details.birthDate, '1998-02-04', 'rejected updates must preserve the previous profile');
  const first = await request('/users?page=1&limit=1'); const second = await request('/users?page=2&limit=1');
  assert.equal(first.pagination.total, 2); assert.equal(first.data.length, 1); assert.equal(second.data.length, 1);
  assert.notEqual(first.data[0].id, second.data[0].id);
  assert.equal([first.data[0], second.data[0]].find(user => user.id === created.id).department, 'Updated office');
  await request(`/users/${created.id}`, 'PATCH', { isActive: false });
  const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: created.email, password: 'Operations-Test-26!Safe' }) });
  assert.equal(login.status, 403);
  await request(`/users/${created.id}`, 'PATCH', { isActive: true });
  const activeLogin = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: created.email, password: 'Operations-Test-26!Safe' }) });
  assert.equal(activeLogin.status, 200);
  const stats = await request('/dashboard/stats');
  assert.equal(stats.totalUsers, 2); assert.equal(stats.activeUsers, 2);
  const active = await activeLogin.json();
  for (const route of ['/collections/enterprise_documents', '/admin/backups']) {
    assert.equal((await fetch(`${base}${route}`, { headers: { Authorization: `Bearer ${active.access_token}` } })).status, 403);
  }
  const retired = await request(`/users/${created.id}`, 'PATCH', { status: 'Đã nghỉ việc' });
  assert.equal(retired.user.isActive, false);
  assert.equal((await request(`/employees/${created.id}`)).employee.status, 'Đã nghỉ việc');
  const retiredLogin = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: created.email, password: 'Operations-Test-26!Safe' }) });
  assert.equal(retiredLogin.status, 403, 'retirement must revoke account access');
  await request(`/users/${created.id}`, 'PATCH', { status: 'Chính thức', isActive: true });
});

test('admin backup endpoints produce a physical ZIP and refuse forged generic snapshots or an unconfirmed restore', async () => {
  const listing = await request('/admin/backups');
  assert.equal(listing.data.length, 0); assert.equal(listing.capabilities.restore, true);
  assert.equal((await request('/admin/backups', 'POST', { name: 'Invalid', type: 'Invented' }, 422)).details, undefined);
  await request('/admin/backups/not-a-key/verify', 'POST', {}, 422);
  await request('/admin/backups/00000000-0000-0000-0000-000000000000/download', 'GET', undefined, 404);
  await request('/collections/admin_backups', 'POST', { record: { name: 'Fake', status: 'Success' } }, 409);
  const backup = (await request('/admin/backups', 'POST', { name: 'Actual API snapshot', type: 'Full System' }, 201)).backup;
  assert.ok(backup.sizeBytes > 100); assert.match(backup.checksumSha256, /^[0-9a-f]{64}$/);
  assert.equal(backup.createdBy, session.user.id);
  const verified = (await request(`/admin/backups/${backup.key}/verify`, 'POST', {})).backup;
  assert.equal(verified.checksumSha256, verified.actualChecksumSha256);
  const download = await fetch(`${base}/admin/backups/${backup.key}/download`, { headers });
  assert.equal(download.status, 200); assert.equal(download.headers.get('Content-Type'), 'application/zip');
  const bytes = Buffer.from(await download.arrayBuffer());
  assert.equal(bytes.readUInt32LE(), 0x04034b50); assert.equal(bytes.length, backup.sizeBytes);
  await request(`/admin/backups/${backup.key}/restore`, 'POST', {}, 422);
  assert.equal((await request('/admin/backups')).data.length, 1);
  const { appendFile } = await import('node:fs/promises');
  await appendFile(path.join(directory, 'backups', `${backup.key}.zip`), 'tampered');
  assert.equal((await request(`/admin/backups/${backup.key}/verify`, 'POST', {})).backup.status, 'Không khớp SHA-256');
  const rejected = await request(`/admin/backups/${backup.key}/download`, 'GET', undefined, 409);
  assert.equal(rejected.details, undefined);
});

test('contracts download real Unicode DOCX, keep previous bytes during updates and never attach an unknown recipient to an arbitrary user', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { readFile } = await import('node:fs/promises');
  const payload = { code: 'HD-UNICODE-1', name: 'Hợp đồng kiểm thử tiếng Việt', contractTemplate: 'Mẫu thử', partyBType: 'employee', employeeCode: 'STAFF-TEST', employeeName: 'Actual staff', salary: 100, signerName: 'Người đại diện thật', signerPosition: 'Trưởng đơn vị' };
  const created = (await request('/contracts', 'POST', payload, 201)).contract;
  assert.ok(created.fileNodeId);
  const download = async id => {
    const response = await fetch(`${base}/files/${id}/download`, { headers });
    assert.equal(response.status, 200); return Buffer.from(await response.arrayBuffer());
  };
  function documentXml(bytes) {
    assert.equal(bytes.readUInt32LE(), 0x04034b50, 'DOCX must be a ZIP, not renamed text');
    for (let offset = 0; bytes.readUInt32LE(offset) === 0x04034b50;) {
      const size = bytes.readUInt32LE(offset + 18), nameSize = bytes.readUInt16LE(offset + 26), extraSize = bytes.readUInt16LE(offset + 28);
      const name = bytes.toString('utf8', offset + 30, offset + 30 + nameSize), start = offset + 30 + nameSize + extraSize;
      if (name === 'word/document.xml') return bytes.toString('utf8', start, start + size);
      offset = start + size;
    }
    throw new Error('Missing document XML');
  }
  const original = await download(created.fileNodeId);
  const xml = documentXml(original);
  assert.match(xml, /HỢP ĐỒNG KIỂM THỬ TIẾNG VIỆT/); assert.match(xml, /Người đại diện thật/);
  assert.ok(!xml.includes('Trần Tuấn Anh')); assert.ok(!xml.includes('Keangnam')); assert.match(xml, /Chưa ghi nhận/);
  const storage = new DatabaseSync(env.KIYOVN_DB_PATH, { readOnly: true });
  const oldFile = storage.prepare('SELECT storage_key FROM file_nodes WHERE id = ?').get(created.fileNodeId);
  storage.close();
  const edited = (await request(`/contracts/${created.id}`, 'PUT', { ...payload, salary: 200 })).contract;
  assert.equal(edited.fileNodeId, created.fileNodeId);
  const updated = await download(edited.fileNodeId);
  assert.match(documentXml(updated), /200 VNĐ/); assert.notDeepEqual(updated, original);
  assert.deepEqual(await readFile(path.join(directory, 'files', oldFile.storage_key)), original, 'previous bytes survive until the metadata transaction commits');
  await request('/contracts', 'POST', payload, 409);
  const unknown = (await request('/contracts', 'POST', { ...payload, code: 'HD-UNKNOWN', employeeCode: 'UNKNOWN', employeeName: 'Unknown person' }, 201)).contract;
  const check = new DatabaseSync(env.KIYOVN_DB_PATH, { readOnly: true });
  try { assert.equal(check.prepare('SELECT employee_user_id FROM contracts WHERE id = ?').get(unknown.id).employee_user_id, null); }
  finally { check.close(); }
});

test('company profile stores all legal fields, validates dates and settings, rejects stale writes and feeds generated Word contracts', async () => {
  const initial = (await request('/system/company-profile')).profile;
  assert.equal(initial.companyName, ''); assert.equal(initial.taxCode, ''); assert.equal(initial.address, '');
  assert.equal(initial.accountingProfileComplete, false);
  assert.ok(initial.accountingProfileMissing.includes('Loại hình pháp nhân'));
  await request('/finance/general-ledger/entries', 'POST', { voucherCode: 'NO-PROFILE', entryDate: '2026-10-01', description: 'Thiếu hồ sơ', debitAccount: 'TK 642', creditAccount: 'TK 112', amount: 100 }, 409);
  await request('/collections/finance_advances', 'POST', { record: { key: 'advance-no-profile' } }, 409);
  for (const [route, payload] of [
    ['/finance/payments', {}], ['/finance/cash-transactions', {}], ['/finance/internal-transfers', {}],
    ['/finance/inventory/transactions', {}], ['/finance/payroll/ledger-preview', {}],
    ['/finance/payroll/adjustment-preview', {}], ['/finance/documents', {}],
  ]) await request(route, 'POST', payload, 409);
  await request('/system/company-profile', 'PUT', { ...initial, companyName: '' }, 422);
  const bank = (await request('/finance/bank-accounts', 'POST', { bankName: 'Configured Bank', accountNumber: '0012345', accountHolder: 'Configured Company', balance: 0, status: 'Đang hoạt động' }, 201)).account;
  const profile = { ...initial, companyName: 'Doanh nghiệp cấu hình', fullName: 'Tên pháp nhân đầy đủ', shortName: 'DN', companyCode: 'DN-001', taxCode: '0012345672', businessType: 'Công nghệ', establishedDate: '2020-02-29', registrationDate: '2020-03-01', registrationNo: 'DK-001', registrationIssuer: 'Nơi cấp đã nhập', representative: 'Đại diện đã nhập', representativeTitle: 'Giám đốc đã nhập', address: 'Địa chỉ đã nhập', phone: '+84900000000', fax: '0100000000', email: 'office@example.test', website: 'https://example.test/vi', domain: 'portal.example.test', timezone: 'UTC', currency: 'USD', bankAccountId: bank.key, legalForm: 'llc_single', companySize: 'small', industry: 'Công nghệ', accountingRegime: 'TT99', accountingEffectiveDate: '2026-01-01', fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction', updatedBy: 'forged' };
  for (const invalid of [
    { establishedDate: '2026-02-30' }, { email: 'invalid' }, { website: 'javascript:alert(1)' },
    { domain: 'user:password@example.test' }, { domain: 'example.test/path' }, { timezone: 'Invented' },
    { currency: 'Invented' }, { bankAccountId: 'missing' }, { legalForm: 'invented' }, { citMethod: 'invented' },
    { accountingRegime: 'TT58' }, { legalForm: 'household_business', accountingRegime: 'TT99' },
    { companySize: 'medium', accountingRegime: 'TT132' },
    { companySize: 'micro', accountingRegime: 'TT58', fiscalYearStartMonth: 7, accountingEffectiveDate: '2026-06-30' },
    { companySize: 'micro', accountingRegime: 'TT58', fiscalYearStartMonth: 1, fiscalYearStartDay: 1 },
    { legalForm: 'cooperative', companySize: 'small', accountingRegime: 'TT133' },
    { legalForm: 'cooperative', companySize: 'large', accountingRegime: 'TT24' },
    { fiscalYearStartMonth: 2, fiscalYearStartDay: 30 }, { fiscalYearStartMonth: 1, fiscalYearStartDay: null },
  ]) await request('/system/company-profile', 'PUT', { ...profile, ...invalid }, 422);
  const household = (await request('/system/company-profile', 'PUT', { ...profile, legalForm: 'household_business', companySize: 'micro', accountingRegime: 'TT152' })).profile;
  assert.equal(household.accountingProfileComplete, true);
  const change = { accountingRegime: 'TT58', accountingEffectiveDate: '2026-07-01', fiscalYearStartMonth: 7 };
  await request('/system/company-profile', 'PUT', { ...household, ...change }, 422);
  const priorHousehold = (await request('/system/company-profile', 'PUT', { ...household, accountingEffectiveDate: '2025-07-01', fiscalYearStartMonth: 7 })).profile;
  await request('/system/company-profile', 'PUT', { ...priorHousehold, ...change, accountingEffectiveDate: '2026-07-02' }, 422);
  const household58 = (await request('/system/company-profile', 'PUT', { ...priorHousehold, ...change, vatMethod: 'direct_revenue', citMethod: 'taxable_income' })).profile;
  assert.equal(household58.accountingProfileComplete, true);
  assert.equal(household58.citMethod, '');
  await request('/finance/accounting-transitions/tt132-to-tt58', 'GET', undefined, 409);
  await request('/system/company-profile', 'PUT', { ...household58, accountingRegime: 'TT152' }, 422);
  const tt58WithoutCitMethod = (await request('/system/company-profile', 'PUT', { ...household58, legalForm: 'llc_single', companySize: 'micro', accountingRegime: 'TT58', accountingEffectiveDate: '2026-07-01', fiscalYearStartMonth: 7, fiscalYearStartDay: 1, citMethod: '' })).profile;
  assert.equal(tt58WithoutCitMethod.accountingProfileComplete, false);
  assert.ok(tt58WithoutCitMethod.accountingProfileMissing.includes('Phương pháp thuế TNDN'));
  await request('/collections/finance_tax', 'POST', { record: { key: 'tax-tt58-incomplete', code: 'TAX-TT58-INCOMPLETE' } }, 409);
  const tt58UnsupportedVat = (await request('/system/company-profile', 'PUT', { ...tt58WithoutCitMethod, citMethod: 'taxable_income', vatMethod: 'direct_added_value' })).profile;
  assert.equal(tt58UnsupportedVat.accountingProfileComplete, false);
  assert.ok(tt58UnsupportedVat.accountingProfileMissing.includes('Phương pháp thuế GTGT phù hợp với sổ TT58'));
  const microTT58 = (await request('/system/company-profile', 'PUT', { ...tt58UnsupportedVat, vatMethod: 'deduction' })).profile;
  assert.equal(microTT58.accountingProfileComplete, true);
  const cooperative = (await request('/system/company-profile', 'PUT', { ...microTT58, legalForm: 'cooperative', companySize: 'large', accountingRegime: 'TT71' })).profile;
  assert.equal(cooperative.accountingProfileComplete, true);
  await request('/system/company-profile', 'PUT', { ...cooperative, accountingRegime: 'TT24' }, 422);
  await request('/system/company-profile', 'PUT', { ...cooperative, accountingRegime: 'TT133', cooperativeUsesTT133: true }, 422);
  const saved = (await request('/system/company-profile', 'PUT', { ...profile, updatedAt: cooperative.updatedAt, revision: cooperative.revision })).profile;
  assert.equal(saved.taxCode, '0012345672'); assert.equal(saved.updatedBy, session.user.name); assert.equal(saved.revision, 8);
  assert.equal(saved.accountingProfileComplete, true);
  for (const key of ['fullName', 'shortName', 'companyCode', 'businessType', 'establishedDate', 'registrationDate', 'registrationNo', 'registrationIssuer', 'representative', 'representativeTitle', 'phone', 'fax', 'email', 'website', 'domain', 'timezone', 'currency', 'bankAccountId', 'legalForm', 'companySize', 'industry', 'accountingRegime', 'cooperativeUsesTT133', 'fiscalYearStartMonth', 'fiscalYearStartDay', 'vatMethod', 'citMethod']) assert.equal(saved[key], profile[key], key);
  assert.deepEqual((await request('/system/company-profile')).profile, saved);
  await request('/system/company-profile', 'PUT', { ...profile, companyName: 'Stale' }, 409);
  const second = (await request('/system/company-profile', 'PUT', { ...saved, shortName: 'NEW' })).profile;
  assert.equal(second.revision, saved.revision + 1);
  await request('/system/company-profile', 'PUT', { ...saved, companyName: 'Stale again' }, 409);
  assert.equal((await request('/system/company-profile')).profile.shortName, 'NEW');
  const taxDraft = (await request('/collections/finance_tax', 'POST', { record: { key: 'tax-draft-profile', code: 'TAX-TEST', taxType: 'Thuế GTGT', period: 'Quý IV/2026', deadline: '2027-01-30', amountPayable: 1200, amountPaid: 1200, status: 'Đã nộp đủ' } }, 201)).record;
  assert.equal(taxDraft.amountPaid, 0);
  assert.equal(taxDraft.status, 'Chờ nộp thuế');
  // Lệ phí môn bài không còn thu từ 01/01/2026; kỳ trước vẫn lưu được.
  const licenseFiling = (taxYear) => ({ record: { key: `tax-license-${taxYear}`, code: `TAX-LICENSE-${taxYear}`, taxType: 'Lệ phí Môn bài', period: String(taxYear), deadline: `${taxYear}-01-30`, amountPayable: 3_000_000, taxYear } });
  await request('/collections/finance_tax', 'POST', licenseFiling(2026), 422);
  await request('/collections/finance_tax', 'POST', licenseFiling(2025), 201);
  await request('/collections/finance_tax', 'POST', { record: { key: 'tax-invalid', code: 'TAX-INVALID', taxType: 'Thuế GTGT', period: 'Quý IV/2026', deadline: '2027-02-30', amountPayable: 1200 } }, 422);
  const invoiceDraft = (await request('/collections/finance_einvoices', 'POST', { record: { key: 'invoice-draft-profile', invoiceNumber: 'DRAFT-1', buyerName: 'Khách kiểm thử', buyerTaxCode: '0012345672', issueDate: '2026-10-10', totalAmount: 1000, vatRate: '10%', vatAmount: 5, finalAmount: 9999, status: 'Đã phát hành & Ký số', cqtCode: 'forged' } }, 201)).record;
  assert.equal(invoiceDraft.status, 'Hóa đơn nháp');
  assert.equal(invoiceDraft.externalStatus, 'Chưa gửi nhà cung cấp');
  assert.equal(invoiceDraft.vatAmount, 100);
  assert.equal(invoiceDraft.finalAmount, 1100);
  assert.equal(invoiceDraft.cqtCode, undefined);
  // Nội dung bắt buộc của hóa đơn: số tiền bằng chữ, thuế theo từng thuế suất, thông tin người bán từ hồ sơ doanh nghiệp, danh sách nội dung còn thiếu.
  assert.equal(invoiceDraft.finalAmountInWords, 'Một nghìn một trăm đồng chẵn');
  assert.deepEqual(invoiceDraft.vatBreakdown, [{ rate: 10, base: 1000, vat: 100 }]);
  assert.ok(invoiceDraft.contentIssues.some(issue => issue.includes('ký hiệu')));
  assert.equal(typeof invoiceDraft.sellerTaxCode, 'string');
  const invoiceWithBuyer = (key, extra) => ({ record: { key, invoiceNumber: key, buyerName: 'Khách kiểm thử', issueDate: '2026-10-10', totalAmount: 1000, vatRate: 10, ...extra } });
  await request('/collections/finance_einvoices', 'POST', invoiceWithBuyer('invoice-bad-mst', { buyerType: 'organization', buyerTaxCode: '0012345679' }), 422);
  await request('/collections/finance_einvoices', 'POST', invoiceWithBuyer('invoice-org-id', { buyerType: 'organization', buyerTaxCode: '079123456789' }), 422);
  const personInvoice = (await request('/collections/finance_einvoices', 'POST', invoiceWithBuyer('invoice-person-id', { buyerType: 'person', buyerTaxCode: '079123456789', paymentMethod: 'Chuyển khoản' }), 201)).record;
  assert.equal(personInvoice.paymentMethod, 'Chuyển khoản');
  await request('/collections/finance_einvoices', 'POST', invoiceWithBuyer('invoice-bad-payment', { paymentMethod: 'Bitcoin' }), 422);
  // Thuế suất chỉ nhận 0, 5, 10; 8% chỉ trong giai đoạn giảm thuế (Nghị quyết 204/2025/QH15, đến hết 31/12/2026).
  const invoiceWithRate = (key, issueDate, vatRate) => ({ record: { key, invoiceNumber: key, buyerName: 'Khách kiểm thử', issueDate, totalAmount: 1000, vatRate } });
  await request('/collections/finance_einvoices', 'POST', invoiceWithRate('invoice-custom-rate', '2026-10-10', 7.25), 422);
  const reducedRateDraft = (await request('/collections/finance_einvoices', 'POST', invoiceWithRate('invoice-reduced-rate', '2026-10-10', 8), 201)).record;
  assert.equal(reducedRateDraft.vatAmount, 80);
  await request('/collections/finance_einvoices', 'POST', invoiceWithRate('invoice-reduced-late', '2027-01-05', 8), 422);
  await request('/collections/finance_einvoices', 'POST', invoiceWithRate('invoice-reduced-early', '2022-01-31', 8), 422);
  assert.equal((await request('/collections/finance_einvoices', 'POST', invoiceWithRate('invoice-standard-2027', '2027-01-05', 10), 201)).record.vatAmount, 100);
  await request('/collections/finance_einvoices', 'POST', { record: { key: 'invoice-invalid', invoiceNumber: 'DRAFT-INVALID', buyerName: 'Khách kiểm thử', issueDate: '2026-10-10', totalAmount: 1000, vatRate: 120 } }, 422);
  await request('/collections/finance_chart_of_accounts', 'POST', { record: { key: 'bypass-chart' } }, 409);
  const existingCash = (await request('/finance/chart-of-accounts', 'POST', { record: {
    code: '111', name: 'Tiền mặt', accountType: 'Tài sản', balanceNature: 'Chưa xác định', effectiveDate: '2026-01-01',
    status: 'Đang sử dụng', tracksParty: true,
  } }, 201)).record;
  await request('/finance/chart-of-accounts', 'POST', { record: {
    code: '112', name: 'Tên tùy chỉnh xung đột', accountType: 'Tài sản', balanceNature: 'Chưa xác định', effectiveDate: '2026-01-01',
  } }, 201);
  await request('/finance/chart-of-accounts/templates/import', 'POST', {}, 409);
  assert.equal((await request('/collections/finance_chart_of_accounts?limit=500')).data.length, 2, 'a template conflict must not leave a partial import');
  await request('/finance/chart-of-accounts/112', 'DELETE', undefined, 200);
  const parallelImports = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/finance/chart-of-accounts/templates/import`, {
      method: 'POST', headers, body: JSON.stringify({}),
    });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(parallelImports.map((result) => result.status).sort(), [200, 201]);
  const importedChart = parallelImports.find((result) => result.status === 201).body;
  assert.equal(importedChart.template.name, 'Thông tư 99/2025/TT-BTC');
  assert.equal(importedChart.createdCount, 183);
  assert.equal(importedChart.skippedCount, 1);
  const repeatedChartImport = parallelImports.find((result) => result.status === 200).body;
  assert.equal(repeatedChartImport.createdCount, 0);
  assert.equal(repeatedChartImport.skippedCount, 184);
  const fullChart = (await request('/collections/finance_chart_of_accounts?limit=500')).data;
  assert.equal(fullChart.length, 184);
  assert.equal(fullChart.find((account) => account.code === '111').key, existingCash.key);
  assert.equal(fullChart.find((account) => account.code === '111').tracksParty, true, 'a matching manual account must not be overwritten');
  const loanDraft = (await request('/collections/finance_loans', 'POST', { record: {
    key: 'loan-draft-1', direction: 'borrow', contractCode: 'LOAN-TEST-1', counterpartyName: 'Ngân hàng kiểm thử', counterpartyType: 'credit_institution',
    principalAmount: 100000, termMonths: 12, disbursedDate: '2026-10-01', dueDate: '2027-10-01',
    principalAccount: '3411', interestAccount: '635', accountingRegime: 'Forged',
    loanSchedules: [
      { key: 'loan-schedule-1', dueDate: '2027-04-01', principalAmount: 20000, interestAmount: 2000 },
      { key: 'loan-schedule-2', dueDate: '2027-10-01', principalAmount: 80000, interestAmount: 3000 },
    ],
    rates: [{ rate: 7.25, overdueRate: 10, effectiveFrom: '2026-10-01', note: 'Theo hợp đồng' }],
  } }, 201)).record;
  assert.equal(loanDraft.accountingRegime, 'TT99');
  assert.equal(loanDraft.principalAccount, '3411');
  for (const [direction, principalAccount, interestAccount] of [['borrow', '3412', '635'], ['borrow', '331', '635'], ['lend', '1288', '515']]) {
    await request('/collections/finance_loans', 'POST', { record: {
      ...loanDraft, key: 'wrong-root-' + principalAccount, contractCode: 'WRONG-' + principalAccount, direction, principalAccount, interestAccount,
    } }, 422);
  }
  await request('/collections/finance_loans', 'POST', { record: { ...loanDraft, key: 'loan-duplicate', contractCode: 'loan-test-1' } }, 409);
  await request('/collections/finance_loans', 'POST', { record: { ...loanDraft, key: 'loan-group-account', contractCode: 'LOAN-GROUP', principalAccount: '341' } }, 422);
  await request('/collections/finance_loans', 'POST', { record: { ...loanDraft, key: 'loan-invalid-rate', contractCode: 'LOAN-RATE', rates: [{ rate: 7.25, overdueRate: null, effectiveFrom: '2026-10-01' }, { rate: 8, overdueRate: null, effectiveFrom: '2026-10-01' }] } }, 422);
  await request('/collections/finance_loans', 'POST', { record: { ...loanDraft, key: 'loan-invalid-schedule', contractCode: 'LOAN-SCHEDULE', loanSchedules: [{ key: 'schedule-only', dueDate: '2027-10-01', principalAmount: 99999, interestAmount: 5000 }] } }, 422);
  await request('/collections/finance_loans', 'POST', { record: { ...loanDraft, key: 'loan-no-party-type', contractCode: 'LOAN-NO-TYPE', counterpartyType: '' } }, 422);
  await request('/collections/finance_loans', 'POST', { record: { ...loanDraft, key: 'loan-usury', contractCode: 'LOAN-USURY', counterpartyType: 'individual', rates: [{ rate: 25, overdueRate: null, effectiveFrom: '2026-10-01' }] } }, 422);
  await request('/collections/finance_loans', 'POST', { record: { ...loanDraft, key: 'loan-overdue', contractCode: 'LOAN-OVERDUE', rates: [{ rate: 8, overdueRate: 20, effectiveFrom: '2026-10-01' }] } }, 422);
  const personalLoan = (await request('/collections/finance_loans', 'POST', { record: { ...loanDraft, key: 'loan-personal', contractCode: 'LOAN-PERSONAL', counterpartyType: 'individual' } }, 201)).record;
  assert.ok(personalLoan.legalWarnings.some((warning) => /5%/.test(warning)));
  const addAccount = (code, accountType, parentCode = '', status = 'Đang sử dụng') => request('/finance/chart-of-accounts', 'POST', { record: {
    code, name: `Tài khoản ${code}`, parentCode, accountType, balanceNature: 'Chưa xác định',
    effectiveDate: '2026-01-01', status, tracksParty: false,
    tracksForeignCurrency: false, tracksDebt: false, tracksDetails: false,
  } }, 201);
  await addAccount('1111', 'Tài sản', '111');
  await addAccount('999', 'Tài sản', '', 'Ngừng sử dụng');
  await request('/finance/chart-of-accounts', 'POST', { record: { code: '21101', name: 'Mã sai cấp', parentCode: '111', accountType: 'Tài sản', effectiveDate: '2026-01-01' } }, 422);
  await request('/auth/security-pin', 'POST', { pin: '246810', confirmPin: '246810', currentPassword: env.SEED_ADMIN_PASSWORD }, 200);
  headers['X-Security-Pin'] = '246810';
  const loanDisbursement = (await request('/finance/loans/loan-draft-1/events', 'POST', {
    eventType: 'disbursement', eventDate: '2026-10-10', principalAmount: 100000, interestAmount: 0,
    reference: 'UNC-LOAN-001', sourceAccountId: bank.key,
  }, 201));
  assert.deepEqual(loanDisbursement.balance, { principalDrawn: 100000, principalRepaid: 0, outstandingPrincipal: 100000 });
  assert.equal(loanDisbursement.transaction.type, 'Thu');
  assert.deepEqual(loanDisbursement.transaction.journalLines.map((line) => [line.debitAccount, line.creditAccount, line.amount]), [['112', '3411', 100000]]);
  await request(`/finance/cash-transactions/${loanDisbursement.event.cashTransactionId}`, 'PATCH', { status: 'Đã hủy' }, 409);
  await request('/finance/loans/loan-draft-1/events', 'POST', {
    eventType: 'disbursement', eventDate: '2026-10-10', principalAmount: 100000, interestAmount: 0,
    reference: 'unc-loan-001', sourceAccountId: bank.key,
  }, 409);
  await request('/finance/loans/loan-draft-1/events', 'POST', {
    eventType: 'disbursement', eventDate: '2026-10-10', principalAmount: 1, interestAmount: 0,
    reference: 'UNC-LOAN-002', sourceAccountId: bank.key,
  }, 422);
  await request('/finance/loans/loan-draft-1/events', 'POST', {
    eventType: 'repayment', eventDate: '2026-10-11', principalAmount: 100001, interestAmount: 0,
    scheduleKey: 'loan-schedule-1', reference: 'UNC-LOAN-003', sourceAccountId: bank.key,
  }, 422);
  await request('/finance/loans/loan-draft-1/events', 'POST', {
    eventType: 'repayment', eventDate: '2026-10-09', principalAmount: 500, interestAmount: 0,
    scheduleKey: 'loan-schedule-1', reference: 'UNC-EARLY', sourceAccountId: bank.key,
  }, 422);
  const loanRepayment = await request('/finance/loans/loan-draft-1/events', 'POST', {
    eventType: 'repayment', eventDate: '2026-10-11', principalAmount: 15000, interestAmount: 1250,
    scheduleKey: 'loan-schedule-1', reference: 'UNC-LOAN-004', sourceAccountId: bank.key,
  }, 201);
  assert.equal(loanRepayment.event.scheduleKey, 'loan-schedule-1');
  assert.deepEqual(loanRepayment.balance, { principalDrawn: 100000, principalRepaid: 15000, outstandingPrincipal: 85000 });
  assert.equal(loanRepayment.transaction.amount, 16250);
  await request('/finance/loans/maturity-split?asOfDate=2026-02-30', 'GET', undefined, 422);
  const beforePayment = await request('/finance/loans/maturity-split?asOfDate=2026-10-10');
  assert.equal(beforePayment.summary.totalBorrowOutstandingVnd, 100000);
  assert.equal(beforePayment.summary.gl341BalanceVnd, 100000);
  assert.equal(beforePayment.summary.reconciled, true);
  assert.deepEqual(loanRepayment.transaction.journalLines.map((line) => [line.debitAccount, line.creditAccount, line.amount]), [['3411', '112', 15000], ['635', '112', 1250]]);
  const loanScheduleAdjustment = await request('/finance/loans/loan-draft-1/schedule-adjustments', 'POST', {
    effectiveDate: '2026-10-12', reason: 'Điều chỉnh ngày theo phụ lục hợp đồng',
    loanSchedules: [
      { ...loanDraft.loanSchedules[0], dueDate: '2027-05-01' },
      loanDraft.loanSchedules[1],
    ],
  }, 201);
  assert.equal(loanScheduleAdjustment.adjustment.previousSchedules[0].dueDate, '2027-04-01');
  assert.equal(loanScheduleAdjustment.adjustment.newSchedules[0].dueDate, '2027-05-01');
  assert.equal(loanScheduleAdjustment.loan.loanScheduleAdjustments.length, 1);
  await request('/finance/loans/loan-draft-1/schedule-adjustments', 'POST', {
    effectiveDate: '2026-10-12', reason: 'Không tạo lịch sử nếu không có thay đổi',
    loanSchedules: loanScheduleAdjustment.loan.loanSchedules,
  }, 422);
  const businessDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const futureEffectiveDate = new Date(`${businessDate}T00:00:00Z`);
  futureEffectiveDate.setUTCDate(futureEffectiveDate.getUTCDate() + 1);
  await request('/finance/loans/loan-draft-1/schedule-adjustments', 'POST', {
    effectiveDate: futureEffectiveDate.toISOString().slice(0, 10), reason: 'Không được áp dụng lịch tương lai ngay',
    loanSchedules: loanDraft.loanSchedules,
  }, 422);
  await request('/finance/loans/loan-draft-1/schedule-adjustments', 'POST', {
    effectiveDate: '2026-10-12', reason: 'Không được giảm thấp hơn số đã trả',
    loanSchedules: [
      { ...loanDraft.loanSchedules[0], principalAmount: 10000 },
      { ...loanDraft.loanSchedules[1], principalAmount: 90000 },
    ],
  }, 422);
  await request('/collections/finance_loans/loan-draft-1', 'PATCH', { patch: { loanScheduleAdjustments: [] } }, 409);
  await request('/finance/loans/loan-draft-1/events', 'POST', {
    eventType: 'repayment', eventDate: '2026-10-12', principalAmount: 6000, interestAmount: 0,
    scheduleKey: 'loan-schedule-1', reference: 'UNC-LOAN-005', sourceAccountId: bank.key,
  }, 422);
  await request('/finance/loans/loan-draft-1/events', 'POST', {
    eventType: 'repayment', eventDate: '2026-10-11', principalAmount: 500, interestAmount: 0,
    scheduleKey: 'loan-schedule-1', reference: 'UNC-OLD-SCHEDULE', sourceAccountId: bank.key,
  }, 409);
  const loanLedger = (await request('/collections/finance_general_ledger')).data.filter((entry) => [loanDisbursement.event.cashTransactionId, loanRepayment.event.cashTransactionId].some(id => entry.sourceReference === `cash-voucher:${id}`));
  assert.equal(loanLedger.length, 3, 'loan cash vouchers should create balanced, linked ledger lines');
  await request(`/collections/finance_loan_events/${loanDisbursement.event.key}`, 'DELETE', undefined, 409);
  await request('/collections/finance_loans/loan-draft-1', 'PATCH', { patch: { principalAmount: 90000 } }, 409);
  await request('/collections/finance_loans/loan-draft-1', 'PATCH', { patch: { loanSchedules: [{ ...loanDraft.loanSchedules[0], interestAmount: 2500 }, loanDraft.loanSchedules[1]] } }, 409);
  await request('/collections/finance_loans/loan-draft-1', 'DELETE', undefined, 409);
  await request('/collections/finance_loans', 'PUT', { records: [] }, 405);
  await request('/collections/finance_loan_events', 'POST', { record: { key: 'bypass-loan-event' } }, 409);
  const accruePath = '/finance/loans/loan-draft-1/accrue-interest';
  const accrual = { period: '2026-10', entryDate: '2026-10-13', amount: 500 };
  await request('/finance/loans/loan-personal/accrue-interest', 'POST', accrual, 422);
  for (const overrides of [{ period: '2026-11' }, { amount: 3751 }, { amount: 1.5 }, { creditAccount: '331' }, { debitAccount: '642' }]) {
    await request(accruePath, 'POST', { ...accrual, ...overrides }, 422);
  }
  const mistaken = (await request(accruePath, 'POST', { ...accrual, amount: 400 }, 201)).record;
  const reversal = await request('/finance/general-ledger/entries/' + mistaken.key + '/reverse', 'POST', {
    reversalDate: accrual.entryDate, reason: 'Điều chỉnh số lãi chưa trả',
  }, 201);
  assert.equal(reversal.record.reversesEntryKey, mistaken.key);
  const accrued = (await request(accruePath, 'POST', accrual, 201)).record;
  assert.deepEqual(accrued.lines, [{ account: '635', debit: 500, credit: 0 }, { account: '335', debit: 0, credit: 500 }]);
  await request(accruePath, 'POST', accrual, 409);
  await request('/finance/loans/loan-draft-1/schedule-adjustments', 'POST', {
    effectiveDate: '2026-10-14', reason: 'Không giảm dưới tổng lãi đã chi và đang trích',
    loanSchedules: loanScheduleAdjustment.loan.loanSchedules.map((row, i) => ({ ...row, interestAmount: i ? 0 : 1500 })),
  }, 422);
  const repayInterest = (eventDate, interestAmount, status = 201) => request('/finance/loans/loan-draft-1/events', 'POST', {
    eventType: 'repayment', eventDate, principalAmount: 0, interestAmount, scheduleKey: 'loan-schedule-1',
    reference: 'UNC-INTEREST-' + eventDate, sourceAccountId: bank.key,
  }, status);
  await repayInterest('2026-10-12', 100, 409);
  const firstInterest = await repayInterest('2026-10-14', 200);
  const secondInterest = await repayInterest('2026-10-15', 450);
  const interestLines = result => result.transaction.journalLines.map(line => [line.debitAccount, line.creditAccount, line.amount]);
  assert.deepEqual(interestLines(firstInterest), [['335', '112', 200]]);
  assert.deepEqual(interestLines(secondInterest), [['335', '112', 300], ['635', '112', 150]]);
  assert.deepEqual(firstInterest.event.interestAllocations, [{ entryKey: accrued.key, amount: 200 }]);
  assert.deepEqual(secondInterest.event.interestAllocations, [{ entryKey: accrued.key, amount: 300 }]);
  const paidLines = (await request('/collections/finance_general_ledger')).data.filter(entry =>
    entry.sourceReference === 'cash-voucher:' + secondInterest.event.cashTransactionId);
  assert.equal(paidLines.length, 2);
  for (const entry of [accrued, ...paidLines]) {
    await request('/finance/general-ledger/entries/' + entry.key + '/reverse', 'POST', {
      reversalDate: '2026-10-16', reason: 'Không đảo rời chứng từ khế ước',
    }, 409);
  }

  await request('/collections/payroll', 'POST', { record: {
    key: 'tt99-payroll-ledger', employeeCode: 'TT99-PAY-1', employeeName: 'Nhân viên kiểm thử', month: '2032-09', status: 'Chưa chi trả',
    baseSalary: 1000, allowance: 0, bonus: 0, insuranceDeduction: 100, taxDeduction: 0, netSalary: 900,
  } }, 201);
  const tt99Payroll = {
    period: '09/2032', employerInsurance: 200, costAccount: '6421',
    insuranceBreakdown: { employerSocial: 150, employerHealth: 40, employerUnemployment: 10, employeeSocial: 75, employeeHealth: 20, employeeUnemployment: 5 },
  };
  const tt99PayrollPreview = await request('/finance/payroll/ledger-preview', 'POST', tt99Payroll);
  assert.deepEqual(tt99PayrollPreview.lines.map((line) => [line.debitAccount, line.creditAccount, line.amount]), [
    ['TK 6421', 'TK 334', 1000], ['TK 6421', 'TK 3383', 150], ['TK 6421', 'TK 3384', 40], ['TK 6421', 'TK 3386', 10],
    ['TK 334', 'TK 3383', 75], ['TK 334', 'TK 3384', 20], ['TK 334', 'TK 3386', 5],
  ]);
  await request('/finance/payroll/ledger-preview', 'POST', { ...tt99Payroll, insuranceBreakdown: { ...tt99Payroll.insuranceBreakdown, employeeSocial: 70 } }, 422);
  await request('/finance/payroll/ledger-preview', 'POST', { ...tt99Payroll, costAccount: '642' }, 422);
  await request('/finance/payroll/ledger-post', 'POST', { ...tt99Payroll, fingerprint: tt99PayrollPreview.fingerprint }, 201);
  // Phiếu có tiền làm thêm giờ: tổng thu nhập ghi sổ phải gồm cả khoản này và phiếu phải cân đối.
  await request('/collections/payroll', 'POST', { record: {
    key: 'tt99-payroll-overtime', employeeCode: 'TT99-PAY-2', employeeName: 'Nhân viên làm thêm', month: '2032-10', status: 'Chưa chi trả',
    baseSalary: 1000, allowance: 0, bonus: 0, overtimePay: 300, insuranceDeduction: 100, taxDeduction: 0, netSalary: 1200,
  } }, 201);
  const overtimePayroll = { ...tt99Payroll, period: '10/2032' };
  const overtimePreview = await request('/finance/payroll/ledger-preview', 'POST', overtimePayroll);
  assert.deepEqual(overtimePreview.lines[0] && [overtimePreview.lines[0].debitAccount, overtimePreview.lines[0].creditAccount, overtimePreview.lines[0].amount], ['TK 6421', 'TK 334', 1300]);
  await request('/collections/payroll', 'POST', { record: { key: 'tt99-payroll-unbalanced', employeeCode: 'TT99-PAY-3', employeeName: 'Phiếu lệch', month: '2032-11', status: 'Chưa chi trả', baseSalary: 1000, allowance: 0, bonus: 0, overtimePay: 300, insuranceDeduction: 100, taxDeduction: 0, netSalary: 900 } }, 201);
  await request('/finance/payroll/ledger-preview', 'POST', { ...tt99Payroll, period: '11/2032' }, 422);
  const tt99PayrollEntries = (await request('/collections/finance_general_ledger')).data.filter((entry) => entry.sourceReference === 'payroll:09/2032');
  assert.equal(tt99PayrollEntries.length, 7);
  assert.ok(tt99PayrollEntries.every((entry) => {
    const debit = entry.debitAccount.replace(/^TK\s*/, '');
    const credit = entry.creditAccount.replace(/^TK\s*/, '');
    return !['642', '338'].includes(debit) && !['642', '338'].includes(credit);
  }));
  const autoCashVoucher = {
    type: 'Thu', source: 'bank', sourceAccountId: bank.key, account: bank.accountNumber, category: 'Thu tiền hàng', amount: 100,
    date: '2026-10-10', status: 'Đã hoàn thành', recipientOrPayer: 'Khách kiểm thử', counterpartyType: 'other',
    journalLines: [{ description: 'Thu tiền', debitAccount: '112', creditAccount: '999', amount: 100 }],
  };
  await request('/finance/cash-transactions', 'POST', autoCashVoucher, 422);
  const postedCashVoucher = (await request('/finance/cash-transactions', 'POST', { ...autoCashVoucher, journalLines: [{ ...autoCashVoucher.journalLines[0], creditAccount: '131' }] }, 201)).transaction;
  assert.equal(postedCashVoucher.status, 'Đã hoàn thành');
  assert.equal((await request('/collections/finance_general_ledger')).data.filter((entry) => entry.sourceReference === `cash-voucher:${postedCashVoucher.key}`).length, 1);
  const journalEntry = async (voucherCode, debitAccount, creditAccount, amount) => request('/finance/general-ledger/entries', 'POST', {
    voucherCode, entryDate: '2026-10-10', description: `Kiểm thử ${voucherCode}`, debitAccount, creditAccount, amount,
  }, 201);
  await request('/finance/general-ledger/entries', 'POST', { voucherCode: 'INVALID-JOURNAL', entryDate: '2026-10-10', description: 'Sai', debitAccount: 'TK 642', creditAccount: 'TK 642', amount: 100 }, 422);
  await request('/finance/general-ledger/entries', 'POST', { voucherCode: 'UNKNOWN-ACCOUNT', entryDate: '2026-10-10', description: 'Tài khoản chưa khai báo', debitAccount: 'TK 999', creditAccount: 'TK 112', amount: 100 }, 422);
  await request('/finance/general-ledger/entries', 'POST', { voucherCode: 'GROUP-ACCOUNT', entryDate: '2026-10-10', description: 'Tài khoản tổng hợp', debitAccount: 'TK 111', creditAccount: 'TK 112', amount: 100 }, 422);
  await request('/finance/general-ledger/entries', 'POST', { voucherCode: 'INACTIVE-ACCOUNT', entryDate: '2026-10-10', description: 'Tài khoản ngừng', debitAccount: 'TK 999', creditAccount: 'TK 112', amount: 100 }, 422);
  await journalEntry('SALE-Q4-1', 'TK 131', 'TK 511', 1000);
  await journalEntry('EXPENSE-Q4-1', 'TK 6428', 'TK 112', 400);
  const multiLineJournal = (await request('/finance/general-ledger/entries', 'POST', {
    voucherCode: 'EXPENSE-Q4-MULTI', entryDate: '2026-10-11', description: 'Bút toán nhiều tài khoản', lines: [
      { account: 'TK 6418', debit: 200, credit: 0 },
      { account: 'TK 6428', debit: 100, credit: 0 },
      { account: 'TK 112', debit: 0, credit: 300 },
    ],
  }, 201)).record;
  assert.equal(multiLineJournal.amount, 300);
  assert.equal(multiLineJournal.lines.length, 3);
  assert.equal(multiLineJournal.lines.reduce((sum, line) => sum + line.debit, 0), multiLineJournal.lines.reduce((sum, line) => sum + line.credit, 0));
  await request('/finance/general-ledger/entries', 'POST', {
    voucherCode: 'EXPENSE-Q4-UNBALANCED', entryDate: '2026-10-11', description: 'Bút toán mất cân', lines: [
      { account: 'TK 6418', debit: 200, credit: 0 }, { account: 'TK 112', debit: 0, credit: 199 },
    ],
  }, 422);
  await request('/finance/general-ledger/entries', 'POST', { voucherCode: 'SALE-Q4-1', entryDate: '2026-10-10', description: 'Trùng', debitAccount: 'TK 131', creditAccount: 'TK 511', amount: 1000 }, 409);
  const closeResult = await request('/finance/general-ledger/close', 'POST', { period: '2026-Q4' }, 201);
  assert.equal(closeResult.entries, 6, 'posted loan interest expense must be included in the period close');
  assert.ok(closeResult.records.every(record => record.status === 'Đã ghi sổ cái'));
  await request('/finance/general-ledger/close', 'POST', { period: '2026-Q4' }, 409);
  await request('/collections/finance_general_ledger', 'PUT', { records: [] }, 409);
  await request('/collections/finance_general_ledger/SALE-Q4-1', 'DELETE', undefined, 409);
  await request('/finance/chart-of-accounts/112', 'DELETE', undefined, 409);
  const currentProfile = (await request('/system/company-profile')).profile;
  await request('/system/company-profile', 'PUT', { ...currentProfile, accountingRegime: 'TT133' }, 409);
  const contract = (await request('/contracts', 'POST', { code: 'HD-COMPANY-CONFIG', name: 'Company profile output', contractTemplate: 'Test', employeeCode: 'STAFF-TEST', employeeName: 'Actual staff' }, 201)).contract;
  const word = await fetch(`${base}/files/${contract.fileNodeId}/download`, { headers });
  const bytes = Buffer.from(await word.arrayBuffer());
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  for (const field of ['fullName', 'taxCode', 'representative', 'representativeTitle', 'address']) assert.ok(bytes.toString('utf8').includes(profile[field]), field);
  await request('/users', 'POST', { email: 'chart-import-user@example.test', name: 'Chart import user', employeeCode: 'CHART-IMPORT-USER', role: 'USER', password: 'Chart-Import-26!Secure' }, 201);
  const staffLogin = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'chart-import-user@example.test', password: 'Chart-Import-26!Secure' }) });
  const staff = await staffLogin.json();
  assert.equal(staffLogin.status, 200, JSON.stringify(staff));
  const staffHeaders = { Authorization: `Bearer ${staff.access_token || staff.token}`, 'Content-Type': 'application/json' };
  for (const method of ['GET', 'PUT']) assert.equal((await fetch(`${base}/system/company-profile`, { method, headers: staffHeaders, body: method === 'PUT' ? JSON.stringify(second) : undefined })).status, 403);
  assert.equal((await fetch(`${base}/finance/chart-of-accounts/templates/import`, { method: 'POST', headers: staffHeaders, body: '{}' })).status, 403);
});

test('SMTP configuration keeps credentials encrypted, supports updates without revealing the saved password and reports failed delivery', async () => {
  const initial = (await request('/system/email-config')).config;
  assert.equal(initial.password, '');
  assert.equal(initial.passwordConfigured, false);
  const password = 'SMTP-Secret-26!NeverReturn';
  const payload = {
    host: 'smtp.example.test', port: 587, username: 'mailer@example.test', senderEmail: 'mailer@example.test',
    senderName: 'KIYOVN test mailer', security: 'STARTTLS', portalUrl: 'https://portal.example.test', enabled: true, password,
  };
  const saved = (await request('/system/email-config', 'PUT', payload)).config;
  assert.equal(saved.password, '');
  assert.equal(saved.passwordConfigured, true);
  assert.equal(saved.configured, true);
  const { DatabaseSync } = await import('node:sqlite');
  const check = new DatabaseSync(env.KIYOVN_DB_PATH, { readOnly: true });
  let encryptedSetting;
  try {
    encryptedSetting = JSON.parse(check.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'email_config'").get().setting_value);
  } finally { check.close(); }
  assert.ok(encryptedSetting.passwordEncrypted);
  assert.ok(!JSON.stringify(encryptedSetting).includes(password), 'database settings must not contain the SMTP password as plaintext');
  assert.ok(!JSON.stringify(saved).includes(password), 'API responses must never return the SMTP password');
  const updated = (await request('/system/email-config', 'PUT', { ...payload, host: 'mail2.example.test', password: '' })).config;
  assert.equal(updated.host, 'mail2.example.test');
  assert.equal(updated.password, '');
  assert.equal(updated.passwordConfigured, true, 'empty password update must retain the encrypted server credential');
  await request('/system/email-config', 'PUT', { ...payload, senderEmail: 'invalid-email', password: '' }, 422);
  assert.equal((await request('/system/email-config')).config.host, 'mail2.example.test');

  const user = (await request('/users', 'POST', {
    email: 'smtp-user@example.test', name: 'SMTP settings user', employeeCode: 'SMTP-USER', role: 'USER', password: 'SMTP-User-26!Strong',
  }, 201)).user;
  const userLogin = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email, password: 'SMTP-User-26!Strong' }) });
  const userSession = await userLogin.json();
  const userHeaders = { Authorization: `Bearer ${userSession.access_token || userSession.token}`, 'Content-Type': 'application/json' };
  for (const [method, route, body] of [['GET', '/system/email-config'], ['PUT', '/system/email-config', payload]]) {
    const response = await fetch(`${base}${route}`, { method, headers: userHeaders, body: body === undefined ? undefined : JSON.stringify(body) });
    assert.equal(response.status, 403);
  }

  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const unusedPort = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  await request('/system/email-config', 'PUT', { ...payload, host: '127.0.0.1', port: unusedPort, security: 'SSL', password: '' });
  await request('/system/email-config/test', 'POST', { recipient: 'mailer@example.test' }, 422);
});


test('public share links only render safe file types inline and force a download for HTML or SVG', async () => {
  const workspace = await request('/files?scope=employee');
  const upload = async (name, body, mime) => {
    const response = await fetch(`${base}/files/upload`, { method: 'POST', headers: { Authorization: headers.Authorization, 'Content-Type': mime, 'X-File-Name': encodeURIComponent(name), 'X-Parent-Id': workspace.context.parentId }, body });
    assert.equal(response.status, 201); return (await response.json()).file;
  };
  const shareOf = async (file) => (await request(`/files/${file.id}/share`, 'POST', {})).share;
  const html = await upload('trang.html', Buffer.from('<script>alert(1)</script>'), 'text/html');
  const htmlShare = await shareOf(html);
  const htmlResponse = await fetch(`${base}/files/share/${encodeURIComponent(htmlShare.token)}/download`);
  assert.equal(htmlResponse.status, 200);
  assert.equal(htmlResponse.headers.get('content-type'), 'application/octet-stream');
  assert.match(htmlResponse.headers.get('content-disposition'), /^attachment;/);
  const svgShare = await shareOf(await upload('hinh.svg', Buffer.from('<svg onload="alert(1)"/>'), 'image/svg+xml'));
  assert.match((await fetch(`${base}/files/share/${encodeURIComponent(svgShare.token)}/download`)).headers.get('content-disposition'), /^attachment;/);
  const pdfShare = await shareOf(await upload('tai-lieu.pdf', Buffer.from('%PDF-1.4'), 'application/pdf'));
  const pdfResponse = await fetch(`${base}/files/share/${encodeURIComponent(pdfShare.token)}/download`);
  assert.equal(pdfResponse.headers.get('content-type'), 'application/pdf');
  assert.match(pdfResponse.headers.get('content-disposition'), /^inline;/);
});
