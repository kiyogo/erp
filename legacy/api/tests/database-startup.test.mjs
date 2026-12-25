import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

function startDatabase(t, configuration) {
  const dir = mkdtempSync(path.join(tmpdir(), 'kiyovn-storage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sqlite = path.join(dir, 'test.sqlite');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', "import './db.mjs'"], {
    cwd: new URL('../', import.meta.url),
    env: {
      ...process.env, KIYOVN_DATA_DIR: dir, KIYOVN_DB_PATH: sqlite, DATABASE_URL: '',
      PGHOST: path.join(dir, 'missing-socket'), PGPORT: '5432', USE_SQLITE: '', ...configuration,
    },
    encoding: 'utf8', timeout: 10000,
  });
  assert.ifError(result.error);
  return { ...result, sqliteCreated: existsSync(sqlite) };
}

test('an unavailable production or explicitly configured PostgreSQL never starts a second ledger', t => {
  for (const config of [{ NODE_ENV: 'production' }, { NODE_ENV: 'development' }, { NODE_ENV: 'production', DATABASE_URL: 'postgres://user:private-test-value@127.0.0.1:0/test' }]) {
    const result = startDatabase(t, config);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /PostgreSQL không sẵn sàng/);
    assert.doesNotMatch(result.stderr, /private-test-value/);
    assert.equal(result.sqliteCreated, false);
  }
});

test('an explicitly selected SQLite instance still opens its own data file', t => {
  const result = startDatabase(t, { USE_SQLITE: 'true', NODE_ENV: 'production' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.sqliteCreated, true);
});

test('API thoát khi cổng đã có tiến trình khác thay vì tiếp tục chạy lịch nền', async t => {
  const reserved = createServer();
  await new Promise((resolve, reject) => {
    reserved.once('error', reject);
    reserved.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => reserved.close());
  const dir = mkdtempSync(path.join(tmpdir(), 'kiyovn-occupied-port-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, ['index.mjs'], {
    cwd: new URL('../', import.meta.url),
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(reserved.address().port), USE_SQLITE: 'true',
      DATABASE_URL: '', KIYOVN_DATA_DIR: dir, KIYOVN_DB_PATH: path.join(dir, 'test.sqlite'),
      KIYOVN_FILES_DIR: path.join(dir, 'files'), JWT_SECRET: 'isolated-startup-test-signing-key',
    },
    encoding: 'utf8', timeout: 30000,
  });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /EADDRINUSE/);
  assert.doesNotMatch(result.stdout, /API listening/);
});
