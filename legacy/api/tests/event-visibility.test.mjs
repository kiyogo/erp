import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { startServer } from './helpers/server.mjs';

test('Cập nhật trực tiếp và tải lại chỉ trả cửa hàng còn được phép xem', async t => {
  const { base, call, admin, makeUser, directory, stop } = await startServer('event-shop');
  const store = new DatabaseSync(path.join(directory, 'test.sqlite'));
  const controller = new AbortController();
  t.after(async () => {
    controller.abort();
    store.close();
    await stop();
    rmSync(directory, { recursive: true, force: true });
  });
  const user = await makeUser('reader');
  const stamp = new Date().toISOString();
  const insertShop = store.prepare('INSERT INTO shop_sources (id,code,name,allowed_user_ids_json,created_at,updated_at) VALUES (?,?,?,?,?,?)');
  insertShop.run('hidden', 'HIDDEN', 'Riêng', JSON.stringify([admin.id]), stamp, stamp);
  insertShop.run('broken', 'BROKEN', 'Lỗi phân quyền', '{', stamp, stamp);
  const insertEvent = store.prepare(`INSERT INTO domain_events
    (id,cursor_seq,event_type,entity_type,entity_id,shop_id,created_at) VALUES (?,?, 'test.update','shop_source',?,?,?)`);
  const before = (await call(admin, '/events/since')).body.latestCursor;
  for (const [index, shop] of ['hidden', 'broken', '', 'public'].entries()) {
    insertEvent.run('evt' + index, before + index + 1, shop, shop, stamp);
  }
  const history = async (session, limit) => {
    const result = await call(session, '/events/since?sinceCursor=' + before + '&limit=' + limit);
    assert.equal(result.status, 200);
    return result.body.events.map(event => event.shopId);
  };
  assert.deepEqual(await history(user, 1), ['']);
  assert.deepEqual(await history(user, 20), ['']);
  assert.deepEqual(await history(admin, 20), ['hidden', 'broken', '', 'public']);
  assert.equal((await call(user, '/events/since?shopId=hidden')).status, 403);
  insertShop.run('public', 'PUBLIC', 'Được xem', JSON.stringify([user.id]), stamp, stamp);
  assert.deepEqual(await history(user, 2), ['', 'public']);
  const response = await fetch(base + '/events/stream?sinceCursor=' + before, {
    headers: user.headers, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
  });
  assert.equal(response.status, 200);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  while (!text.includes('"shopId":"public"')) {
    const part = await reader.read();
    assert.equal(part.done, false);
    text += part.value;
  }
  assert.doesNotMatch(text, /hidden|broken/);
  const update = await call(admin, '/shop-sources/public', 'PATCH', { allowedUserIds: [admin.id], name: 'Sau thu hồi' });
  assert.equal(update.status, 200);
  assert.equal((await reader.read()).done, true);
  assert.deepEqual(await history(user, 20), ['']);
  assert.equal((await call(user, '/events/stream?shopId=public')).status, 403);
});

test('Quyền đọc tài chính không cấp quyền đọc cảnh báo hợp đồng toàn đơn vị', async t => {
  const { call, admin, makeUser, directory, stop } = await startServer('event-role');
  const store = new DatabaseSync(path.join(directory, 'test.sqlite'));
  t.after(async () => {
    store.close();
    await stop();
    rmSync(directory, { recursive: true, force: true });
  });
  const role = await call(admin, '/collections/admin_roles', 'POST', {
    record: { roleCode: 'FINREADER', name: 'Xem tài chính', permissions: { finance: { read: true } } },
  });
  assert.equal(role.status, 201);
  const reader = await makeUser('restricted', { roleCode: 'FINREADER' });
  const stamp = new Date().toISOString();
  store.prepare("INSERT INTO contracts (id,code,name,status,created_at,updated_at) VALUES ('c1','HD1','Nội bộ','Chờ ký',?,?)").run(stamp, stamp);
  assert.equal((await call(admin, '/alerts/evaluate', 'POST', {})).status, 200);
  const pending = async session => (await call(session, '/alerts?status=open')).body.alerts.find(a => a.alertCode === 'DOCUMENT_PENDING_REVIEW');
  const alert = await pending(admin);
  assert.ok(alert);
  assert.equal(await pending(reader), undefined);
  assert.equal((await call(reader, '/alerts/' + alert.id + '/prefill')).status, 403);
  assert.equal((await call(reader, '/alerts/prefill-by-code?alertCode=DOCUMENT_PENDING_REVIEW')).status, 403);
});
