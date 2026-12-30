import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { startServer } from './helpers/server.mjs';

test('Máy chủ dừng bình thường khi còn cả luồng cập nhật ERP và tài liệu', async t => {
  const { admin, base, call, stop, directory } = await startServer('drain');
  const abort = new AbortController();
  t.after(async () => {
    abort.abort();
    await stop();
    rmSync(directory, { recursive: true, force: true });
  });
  const doc = await call(admin, '/documents', 'POST', { title: 'Phiên mở khi cập nhật' });
  assert.equal(doc.status, 201);
  const readers = await Promise.all(['/events/stream', '/documents/' + doc.body.document.id + '/events'].map(async route => {
    const response = await fetch(base + route, { headers: admin.headers, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]) });
    assert.equal(response.status, 200);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    assert.match((await reader.read()).value, /event: connected/);
    return reader;
  }));
  let timer;
  try {
    await Promise.race([stop(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Máy chủ vẫn đợi kết nối đang mở')), 3000);
    })]);
    for (const reader of readers) {
      while (!(await reader.read()).done) { /* Consume buffered events before EOF. */ }
    }
  } finally {
    clearTimeout(timer);
  }
});
