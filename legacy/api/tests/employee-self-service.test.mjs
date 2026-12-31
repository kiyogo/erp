import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { startServer } from './helpers/server.mjs';

const server = await startServer('selfservice');
after(server.stop);
const { admin, call } = server;

const managed = (employee) => ({
  salaryBase: employee.salaryBase, position: employee.position, department: employee.department, status: employee.status, joinDate: employee.joinDate,
});

test('nhân viên tự cập nhật hồ sơ không đổi được lương, chức danh, phòng ban, trạng thái và ngày vào làm', async () => {
  const staff = await server.makeUser('nv');
  const before = managed((await call(staff, '/employees/me')).body.employee);

  const attempt = await call(staff, '/employees/me', 'PATCH', {
    phone: '0900000001', salaryBase: 999_999_999, position: 'Giám đốc', department: 'Ban lãnh đạo', status: 'Thử việc', joinDate: '2001-01-01',
  });
  assert.equal(attempt.status, 200, JSON.stringify(attempt.body));
  assert.deepEqual(managed((await call(staff, '/employees/me')).body.employee), before, 'các trường do quản trị viên quyết định phải giữ nguyên');

  // Cùng quy tắc khi nhân viên sửa hồ sơ của chính mình qua đường dẫn theo mã.
  const byId = await call(staff, `/employees/${staff.id}`, 'PATCH', { salaryBase: 1, position: 'Trưởng phòng' });
  assert.equal(byId.status, 200, JSON.stringify(byId.body));
  assert.deepEqual(managed((await call(staff, '/employees/me')).body.employee), before);

  // Quản trị viên vẫn đặt được các trường này.
  const set = await call(admin, `/employees/${staff.id}`, 'PATCH', { salaryBase: 15_000_000, position: 'Kế toán viên', department: 'Kế toán' });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const after = managed((await call(staff, '/employees/me')).body.employee);
  assert.equal(after.salaryBase, 15_000_000);
  assert.equal(after.position, 'Kế toán viên');
  assert.equal(after.department, 'Kế toán');
});

test('người phụ thuộc nhân viên tự khai chờ xác minh, bị kiểm tra điều kiện và không khai trùng giữa hai nhân viên', async () => {
  const first = await server.makeUser('pt1');
  const second = await server.makeUser('pt2');
  const child = { id: 'kid-1', name: 'Con nhỏ', relation: 'Con đẻ', gender: 'Nam', birthDate: '2018-05-01', idNumber: '001218000321', isDependent: true, dependentStartDate: '2026-01-01' };
  const members = (employee) => call(admin, `/employees/${employee.id}`).then((response) => response.body.employee.details.familyMembers);

  const incomplete = await call(first, '/employees/me', 'PATCH', { details: { familyMembers: [{ ...child, idNumber: '' }] } });
  assert.equal(incomplete.status, 422, JSON.stringify(incomplete.body));
  const adult = await call(first, '/employees/me', 'PATCH', { details: { familyMembers: [{ ...child, birthDate: '2000-01-01' }] } });
  assert.equal(adult.status, 422, JSON.stringify(adult.body));

  const declared = await call(first, '/employees/me', 'PATCH', { details: { familyMembers: [{ ...child, dependentVerified: true }] } });
  assert.equal(declared.status, 200, JSON.stringify(declared.body));
  assert.equal((await members(first))[0].dependentVerified, false, 'nhân viên không tự xác nhận được');

  const duplicate = await call(second, '/employees/me', 'PATCH', { details: { familyMembers: [{ ...child, id: 'kid-2' }] } });
  assert.equal(duplicate.status, 409, JSON.stringify(duplicate.body));
  assert.match(duplicate.body.message, /chỉ tính cho một người nộp thuế/);

  const confirmed = await call(admin, `/employees/${first.id}`, 'PATCH', { details: { familyMembers: [{ ...child, dependentVerified: true }] } });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal((await members(first))[0].dependentVerified, true);

  const badId = await call(first, '/employees/me', 'PATCH', { details: { idNumber: '123' } });
  assert.equal(badId.status, 422, JSON.stringify(badId.body));
});

test('admin nhận cả đề nghị AI và kiến nghị không có dự toán, nhân viên chỉ xem được của mình', async () => {
  const author = await server.makeUser('author');
  const peer = await server.makeUser('peer');
  for (const [type, amount] of [['AI, phần mềm và dịch vụ', 500000], ['Cải tiến quy trình', 0]]) {
    const path = '/employee-proposals';
    const result = await call(author, path, 'POST', { type, title: type, amount, content: 'Đề xuất của nhóm' });
    assert.equal(result.status, 201);
    const { key } = result.body.proposal;
    const mine = (await call(admin, path)).body.data.filter(row => row.key === key);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].amount, amount);
    assert.equal((await call(peer, path)).body.data.length, 0);
    const review = { status: 'Đã duyệt', reviewNote: 'Đã tiếp nhận' };
    assert.equal((await call(peer, path + '/' + key + '/review', 'PATCH', review)).status, 403);
    assert.equal((await call(admin, path + '/' + key + '/review', 'PATCH', review)).status, 200);
    assert.equal((await call(author, path + '/' + key)).body.proposal.reviewNote, review.reviewNote);
  }
});

test('đề nghị cổ phần riêng tư, chỉ người nhận phản hồi một lần, không tự ghi sổ', async () => {
  const owner = await server.makeUser('owner');
  const other = await server.makeUser('other');
  const path = '/share-offers';
  const input = { employeeId: owner.id, unit: 'shares', value: 100, terms: 'Theo nghị quyết công ty' };
  const ledger = async () => (await call(admin, '/collections/finance_equity')).body.data;
  const before = await ledger();
  assert.ok(Array.isArray(before));
  assert.equal((await call(other, path, 'POST', input)).status, 403);
  for (const bad of [{ value: 0 }, { value: 0.1 }, { value: 101, unit: 'percent' }, { employeeId: admin.id }, { terms: '' }]) {
    assert.equal((await call(admin, path, 'POST', { ...input, ...bad })).status, 422);
  }
  for (const [unit, value, status] of [['shares', 100, 'accepted'], ['percent', 1.25, 'declined']]) {
    const body = { ...input, unit, value };
    const created = await call(admin, path, 'POST', body);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal((await call(admin, path, 'POST', body)).status, 409);
    const { key } = created.body.offer;
    assert.deepEqual((await call(other, path)).body.data, []);
    assert.equal((await call(owner, path)).body.data[0].value, value);
    const reply = path + '/' + key + '/reply';
    assert.equal((await call(other, reply, 'POST', { status })).status, 404);
    assert.equal((await call(admin, reply, 'POST', { status })).status, 404);
    assert.equal((await call(owner, reply, 'POST', { status: 'pending' })).status, 422);
    const responses = await Promise.all([1, 2].map(() => call(owner, reply, 'POST', { status })));
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
    assert.equal((await call(admin, path)).body.data.find(o => o.key === key).status, status);
  }
  assert.equal((await call(admin, '/collections/share_offers')).status, 403);
  assert.equal((await call(owner, '/collections/share_offers', 'POST', { record: input })).status, 403);
  assert.equal((await call(owner, '/notifications')).body.data.filter(n => n.link === '/employee/equity').length, 2);
  assert.deepEqual(await ledger(), before);
});

test('chỉ admin cấu hình kinh phí gợi ý, nhân viên gửi được dự toán khác', async () => {
  const staff = await server.makeUser('cost');
  const path = '/collections/dropdown_proposal_categories';
  const record = { name: 'Gói AI', defaultAmount: 500000, id: '' };
  assert.equal((await call(staff, path, 'POST', { record })).status, 403);
  assert.equal((await call(admin, path, 'POST', { record: { ...record, defaultAmount: -1 } })).status, 422);
  const saved = await call(admin, path, 'POST', { record });
  assert.equal(saved.status, 201);
  assert.ok(saved.body.record.id);
  assert.equal((await call(staff, path)).body.data[0].defaultAmount, 500000);
  const result = await call(staff, '/employee-proposals', 'POST', { title: record.name, type: record.name, content: 'Dùng cho nhóm', amount: 450000 });
  assert.equal(result.body.proposal.amount, 450000);
});

test('kích hoạt email không xem số điện thoại có sẵn là hoàn thành thiết lập', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { randomUUID, createHash } = await import('node:crypto');
  const staff = await server.makeUser('activate');
  await call(admin, '/employees/' + staff.id, 'PATCH', { phone: '0900000002' });
  const db = new DatabaseSync(server.env.KIYOVN_DB_PATH);
  const token = randomUUID();
  db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(staff.id);
  db.prepare('INSERT INTO activation_tokens (id,user_id,token_hash,issued_at,expires_at) VALUES (?,?,?,?,?)')
    .run(randomUUID(), staff.id, createHash('sha256').update(token).digest('hex'), new Date().toISOString(), new Date(Date.now() + 60000).toISOString());
  db.close();
  for (const type of ['reset_setup', 'update_request']) {
    const sent = await call(admin, '/collections/profile_update_requests', 'POST', {
      record: { employeeId: staff.id, type, fields: { 'Thông tin cơ bản': ['firstName'] } },
    });
    assert.equal(sent.status, 201);
  }
  const auth = await call(null, '/auth/activation/authorize', 'POST', { token });
  assert.equal(auth.status, 200);
  const activated = await call(null, '/auth/activation/set-password', 'POST', { activationToken: auth.body.activation_token, password: staff.password });
  assert.equal(activated.status, 200);
  assert.equal(activated.body.user.onboardingCompleted, false);
  const session = { headers: { Authorization: 'Bearer ' + activated.body.access_token } };
  assert.equal((await call(session, '/employees/me')).body.employee.details.onboardingDone, false);
  assert.equal((await call(session, '/employees/me/profile-requests')).body.data.length, 2);
  assert.equal((await call(session, '/employees/me', 'PATCH', { details: { onboardingDone: true, onboardingCompleted: true } })).status, 200);
  assert.equal((await call(session, '/employees/me')).body.employee.details.onboardingCompleted, true);
});

test('đặt lại và cập nhật đúng trường, giữ bản cũ đến khi lưu, cách ly nhân viên và chống nộp trùng', async () => {
  const user = await server.makeUser('request');
  const peer = await server.makeUser('unrelated');
  const path = '/employees/me/profile-requests';
  const send = (type, fields) => call(admin, '/collections/profile_update_requests', 'POST', {
    record: { employeeId: user.id, type, note: 'Kiểm tra hồ sơ', fields },
  });
  const read = async () => (await call(user, '/employees/me')).body.employee;
  await call(admin, '/employees/' + user.id, 'PATCH', { phone: '0900000003', details: { personalEmail: 'before@example.test', major: 'Kế toán' } });
  const reset = await send('reset_setup', { 'Thông tin liên hệ & Địa chỉ': ['mobilePhone', 'personalEmail'] });
  assert.equal(reset.status, 201, JSON.stringify(reset.body));
  const update = await send('update_request', { 'Thông tin công việc': ['department'] });
  assert.equal(update.status, 201);
  assert.equal((await send('reset_setup', { 'Thông tin cơ bản': ['salaryBase'] })).status, 422);
  assert.equal((await call(user, path)).body.data.length, 2);
  assert.equal((await call(user, '/notifications')).body.data.filter(n => n.link.includes('requests=1')).length, 2);
  assert.deepEqual((await call(peer, path)).body.data, []);
  const url = path + '/' + reset.body.record.key;
  const values = { mobilePhone: '0900000004', personalEmail: 'after@example.test' };
  assert.equal((await call(peer, url, 'POST', { values })).status, 404);
  for (const invalid of [{}, { ...values, personalEmail: 'invalid' }, { ...values, salaryBase: '10' }]) {
    assert.equal((await call(user, url, 'POST', { values: invalid })).status, 422);
    assert.equal((await read()).phone, '0900000003');
  }
  assert.equal((await call(user, url, 'POST', { values })).status, 200);
  assert.equal((await call(user, url, 'POST', { values })).status, 409);
  const profile = await read();
  assert.equal(profile.phone, values.mobilePhone);
  assert.equal(profile.details.personalEmail, values.personalEmail);
  assert.equal(profile.details.major, 'Kế toán');
  assert.equal((await call(user, path)).body.data.length, 1);
  const review = path + '/' + update.body.record.key;
  assert.equal((await call(user, review, 'POST', { values: { department: 'Khác' }, reviewed: true })).status, 422);
  assert.equal((await call(user, review, 'POST', { reviewed: true })).status, 200);
  assert.deepEqual((await call(user, path)).body.data, []);
});

test('dự toán giữ đúng số đồng khi nhân viên gõ hoặc dán số đã phân nhóm', async () => {
  const staff = await server.makeUser('vnd');
  const submit = amount => call(staff, '/employee-proposals', 'POST', { amount, type: 'AI', title: 'AI code', content: 'Gia hạn' });
  for (const amount of ['521.000', '521,000', '521 000 đ', '521000', 521000]) {
    const saved = await submit(amount);
    assert.equal(saved.status, 201);
    assert.equal((await call(admin, '/employee-proposals/' + saved.body.proposal.key)).body.proposal.amount, 521000);
  }
  assert.equal((await submit('521')).body.proposal.amount, 521);
  for (const amount of ['521.00', '2e6', '1.000,000', '-500', '1000000000001']) assert.equal((await submit(amount)).status, 422);
  const category = await call(admin, '/collections/dropdown_proposal_categories', 'POST', { record: { name: 'AI code', defaultAmount: '521.000' } });
  assert.equal(category.body.record.defaultAmount, 521000);
});
