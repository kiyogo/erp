import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

function findPgBin(name) {
  const candidates = [
    path.join(homedir(), '.local', 'bin', name),
    `/usr/lib/postgresql/17/bin/${name}`,
    `/usr/lib/postgresql/16/bin/${name}`,
    `/usr/lib/postgresql/15/bin/${name}`,
    `/usr/bin/${name}`,
    name,
  ];
  for (const candidate of candidates) {
    if (candidate === name || existsSync(candidate)) {
      const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
      if (probe.status === 0) return candidate;
    }
  }
  return null;
}

export async function getFreePort() {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

export async function startEphemeralPostgres() {
  const initdb = findPgBin('initdb');
  const pgCtl = findPgBin('pg_ctl');
  if (!initdb || !pgCtl) {
    throw new Error('PostgreSQL binaries (initdb / pg_ctl) not found on this machine.');
  }
  const rootDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-ephemeral-pg-'));
  const dataDir = path.join(rootDir, 'pgdata');
  const sockDir = path.join(rootDir, 'sock');
  const logFile = path.join(rootDir, 'postgres.log');
  mkdirSync(sockDir, { recursive: true });
  const port = await getFreePort();

  const init = spawnSync(initdb, ['-D', dataDir, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--no-locale'], {
    encoding: 'utf8',
    timeout: 30000,
  });
  if (init.status !== 0) {
    rmSync(rootDir, { recursive: true, force: true });
    throw new Error(`initdb failed: ${init.stderr || init.stdout}`);
  }

  const start = spawnSync(
    pgCtl,
    ['-D', dataDir, '-l', logFile, '-o', `-h 127.0.0.1 -p ${port} -k ${sockDir} -c fsync=off -c synchronous_commit=off`, 'start'],
    { encoding: 'utf8', timeout: 30000 },
  );
  if (start.status !== 0) {
    rmSync(rootDir, { recursive: true, force: true });
    throw new Error(`pg_ctl start failed: ${start.stderr || start.stdout}`);
  }

  return {
    host: '127.0.0.1',
    port,
    user: 'postgres',
    password: '',
    dataDir,
    rootDir,
    connectionString(database = 'postgres') {
      return `postgres://postgres@127.0.0.1:${port}/${database}`;
    },
    stop() {
      spawnSync(pgCtl, ['-D', dataDir, '-m', 'immediate', 'stop'], { encoding: 'utf8', timeout: 15000 });
      rmSync(rootDir, { recursive: true, force: true });
    },
  };
}
