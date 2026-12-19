import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from './helpers/server.mjs';
import { validateSchedule, duePeriod, runSchedules, reportAttachment } from '../reportSchedules.mjs';

const item = { reportId: 'cash_book', recipients: 'a@example.org, A@example.org', frequency: 'quarterly', format: 'csv', sendTime: '08:00', enabledAt: '2026-12-01T00:00:00Z', active: true };
const at = new Date('2027-01-01T01:00:00Z');
const report = { reportId: 'cash_book', title: 'Sổ quỹ', headers: ['Mã', 'Tiền'], rows: [['=SUM(1)', 20]], to: '2026-12-31' };

test('Kỳ đã kết thúc theo giờ Việt Nam và lịch cũ chưa bật lại', () => {
  assert.deepEqual(duePeriod(item, at), { date: '2027-01-01', from: '2026-10-01', to: '2026-12-31' });
  assert.equal(duePeriod({ ...item, enabledAt: '' }, at), null);
  assert.equal(duePeriod(item, new Date(at - 1)), null);
  assert.equal(duePeriod({ ...item, frequency: 'monthly' }, at).from, '2026-12-01');
  assert.equal(duePeriod({ ...item, frequency: 'daily' }, at).from, '2026-12-31');
  assert.equal(duePeriod({ ...item, frequency: 'weekly' }, new Date('2027-01-04T02:00:00Z')).from, '2026-12-28');
  assert.throws(() => validateSchedule({ ...item, sendTime: '26:00' }));
  assert.throws(() => validateSchedule({ ...item, recipients: 'a@example.org\r\nBcc:x@example.org' }));
  assert.throws(() => validateSchedule({ ...item, reportId: 'payroll_summary' }));
});

test('Tệp báo cáo dùng đúng định dạng và CSV vô hiệu hóa công thức', async () => {
  assert.match((await reportAttachment(report, 'csv')).content.toString(), /'=SUM/);
  assert.equal((await reportAttachment(report, 'xlsx')).content.subarray(0, 2).toString(), 'PK');
  assert.equal((await reportAttachment(report, 'pdf')).content.subarray(0, 4).toString(), '%PDF');
});

test('Chỉ gửi một lần khi tranh lịch, bỏ qua khi mất quyền và không gửi lại sau lỗi', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec("CREATE TABLE users(id, role, is_active); INSERT INTO users VALUES (1, 'ADMIN', 1); CREATE TABLE collection_records(id, scope, owner_id, payload_json, updated_at)");
  const insert = db.prepare("INSERT INTO collection_records VALUES (?, 'finance_report_schedules', 1, ?, '')");
  const deliver = [];
  const run = () => runSchedules(db, async () => report, async mail => deliver.push(mail.to), at);
  insert.run('one', JSON.stringify(item));
  await Promise.all([run(), run()]);
  assert.deepEqual(deliver, ['a@example.org']);
  insert.run('two', JSON.stringify(item));
  db.exec('UPDATE users SET is_active = 0');
  await run();
  assert.match(db.prepare("SELECT payload_json FROM collection_records WHERE id = 'two'").get().payload_json, /Gửi lỗi/);
  db.exec('UPDATE users SET is_active = 1');
  await run();
  assert.equal(deliver.length, 1);
});

test('API kiểm tra quyền, dữ liệu báo cáo và chỉ kích hoạt qua công tắc', async t => {
  const server = await startServer('schedule');
  t.after(server.stop);
  const { admin, call } = server;
  const url = '/finance/reports/schedules';
  assert.equal((await call(await server.makeUser('schedstaff'), url)).status, 403);
  assert.equal((await call(admin, url, 'POST', { ...item, recipients: 'invalid' })).status, 422);
  const created = await call(admin, url, 'POST', item);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.item.active, false);
  assert.equal(created.body.item.recipients, 'a@example.org');
  const path = url + '/' + created.body.item.key;
  const enabled = await call(admin, path, 'PATCH', { active: true });
  assert.ok(enabled.body.item.enabledAt);
  assert.equal((await call(admin, path, 'DELETE')).status, 200);
  const catalog = await call(admin, '/finance/reports/center-catalog');
  const errors = [];
  for (const { id } of catalog.body.themes.flatMap(theme => theme.reports)) {
    const result = await call(admin, '/finance/reports/center-data?reportId=' + id);
    if (result.status !== 200) errors.push([id, result.status, result.body.message]);
  }
  assert.deepEqual(errors, []);
});
