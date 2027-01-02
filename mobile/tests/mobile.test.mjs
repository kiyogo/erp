import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeServer, safeFileName, toServerUrl } from '../src/server.js';
import { transformHtml, transformSource } from '../scripts/transforms.mjs';

test('địa chỉ mạng nội bộ mặc định dùng http, tên miền dùng https', () => {
  assert.equal(normalizeServer(' 192.168.1.10:8080 '), 'http://192.168.1.10:8080');
  assert.equal(normalizeServer('may-chu:3011'), 'http://may-chu:3011');
  assert.equal(normalizeServer('erp.congty.vn/login'), 'https://erp.congty.vn');
  assert.equal(normalizeServer('http://erp.congty.vn'), 'http://erp.congty.vn');
  for (const bad of ['', 'javascript://x', 'http://a:b@c.vn', 'http://']) assert.throws(() => normalizeServer(bad));
});

test('chỉ đường dẫn /api được chuyển tới máy chủ', () => {
  const map = (url) => toServerUrl(url, 'http://10.0.0.2:3001', 'http://localhost');
  assert.equal(map('/api/v1/tasks'), 'http://10.0.0.2:3001/api/v1/tasks');
  assert.equal(map('http://localhost/api/v1/a?b=1'), 'http://10.0.0.2:3001/api/v1/a?b=1');
  for (const same of ['/fonts/a.woff2', '/apix', 'https://api.vietqr.io/v2/banks', 'blob:http://localhost/1', 'data:,x']) assert.equal(map(same), same);
});

test('tên tệp an toàn', () => {
  assert.equal(safeFileName('../bảng lương 12/2026.xlsx'), '_bảng lương 12_2026.xlsx');
  assert.equal(safeFileName(''), 'tai_lieu');
});

test('liên kết chia sẻ dùng địa chỉ máy chủ, mất đoạn cần thay thì báo lỗi', () => {
  assert.match(transformSource('a.ts', 'const a = window.location.origin;'), /__KIYO_SERVER_ORIGIN__/);
  assert.throws(() => transformSource('pages/Login.tsx', 'khác'));
  const html = transformHtml('<meta name="viewport" content="x" /><body><script type="module" crossorigin src="/assets/i.js"></script></body>');
  assert.match(html, /__KIYO_ENTRY__ = "\/assets\/i\.js"/);
  assert.doesNotMatch(html, /type="module"/);
});
