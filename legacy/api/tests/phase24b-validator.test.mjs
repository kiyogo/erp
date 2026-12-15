import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validatePhase24B } from './phase24b-validator.mjs';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'docs', 'phase24b', 'manifest.json'), 'utf8'));

const tmpDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-p24b-val-test-'));
const dummyTrace = path.join(tmpDir, 'trace.json');
writeFileSync(dummyTrace, JSON.stringify({ ok: true }), 'utf8');
const dummyHash = createHash('sha256').update(readFileSync(dummyTrace)).digest('hex');

after(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

function buildClean532Records(sha = 'abc1234') {
  const records = [];
  for (const op of manifest.operations) {
    for (const db of ['sqlite', 'postgres']) {
      for (const vp of ['1440x900', '390x844']) {
        records.push({
          runId: 'run-selftest-1',
          attempt: 1,
          caseId: `${op.operationId}-${db}-${vp}`,
          operationId: op.operationId,
          kind: 'operation_e2e',
          dbEngine: db,
          dbVersion: db === 'postgres' ? 'PostgreSQL 18.6' : 'SQLite 3.54.1',
          browserVersion: 'Chrome/158.0.8127.36',
          viewport: vp,
          commit: sha,
          fixtureId: `fix-${op.operationId}-${db}`,
          role: op.role,
          route: op.route,
          actions: op.uiActions,
          expected: op.independentFormula,
          actual: 'verified',
          verifiedValues: { ...op.expectedValueAnchor },
          dbBefore: { count: 0 },
          dbAfter: { count: 1 },
          assertions: [{ name: 'invariant', passed: true }],
          result: 'PASS',
          exitCode: 0,
          durationMs: 120,
          artifact: dummyTrace,
          checksum: dummyHash,
        });
      }
    }
  }
  return records;
}

test('Phase 24B Validator accepts clean complete 532-cell synthetic bundle', () => {
  const records = buildClean532Records('deadbeef');
  assert.equal(records.length, 532);
  const res = validatePhase24B({ manifest, records, targetSha: 'deadbeef', baseDir: tmpDir });
  assert.equal(res.valid, true, JSON.stringify(res.errors.slice(0, 10)));
  assert.equal(res.summary.validCells, 532);
  assert.equal(res.summary.fullOperations4of4, 133);
});

test('Self-test #1: catches deletion of 1 mobile PostgreSQL cell (OP-059|postgres|390x844)', () => {
  const records = buildClean532Records('deadbeef').filter(
    (r) => !(r.operationId === 'OP-059' && r.dbEngine === 'postgres' && r.viewport === '390x844'),
  );
  const res = validatePhase24B({ manifest, records, targetSha: 'deadbeef', baseDir: tmpDir });
  assert.equal(res.valid, false);
  assert.ok(res.errors.includes('MISSING_CELL:OP-059|postgres|390x844'), JSON.stringify(res.errors));
});

test('Self-test #2: catches missing mobile PG cell + duplicate desktop cell EVEN WHEN total row count stays 532', () => {
  const records = buildClean532Records('deadbeef').filter(
    (r) => !(r.operationId === 'OP-059' && r.dbEngine === 'postgres' && r.viewport === '390x844'),
  );
  const dupDesktop = { ...records.find((r) => r.operationId === 'OP-059' && r.dbEngine === 'postgres' && r.viewport === '1440x900') };
  records.push(dupDesktop);
  assert.equal(records.length, 532);
  const res = validatePhase24B({ manifest, records, targetSha: 'deadbeef', baseDir: tmpDir });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.startsWith('DUPLICATE_CELL_KEY:')), JSON.stringify(res.errors));
  assert.ok(res.errors.includes('MISSING_CELL:OP-059|postgres|390x844'), JSON.stringify(res.errors));
});

test('Self-test #3: catches tampering 4.000.000 -> 5.000.000 in OP-059', () => {
  const records = buildClean532Records('deadbeef');
  const rec = records.find((r) => r.operationId === 'OP-059' && r.dbEngine === 'sqlite' && r.viewport === '1440x900');
  rec.verifiedValues.tranche1 = 5000000;
  const res = validatePhase24B({ manifest, records, targetSha: 'deadbeef', baseDir: tmpDir });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.startsWith('VALUE_ANCHOR_MISMATCH:OP-059:')), JSON.stringify(res.errors));
});

test('Self-test #4: catches swapping OP-048 and OP-059 even when total row count stays 532', () => {
  const records = buildClean532Records('deadbeef');
  for (const r of records) {
    if (r.operationId === 'OP-048') r.operationId = 'OP-059';
    else if (r.operationId === 'OP-059') r.operationId = 'OP-048';
  }
  assert.equal(records.length, 532);
  const res = validatePhase24B({ manifest, records, targetSha: 'deadbeef', baseDir: tmpDir });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.startsWith('MISATTRIBUTED_ROUTE:OP-059:')), JSON.stringify(res.errors));
  assert.ok(res.errors.some((e) => e.startsWith('VALUE_ANCHOR_MISMATCH:OP-048:')), JSON.stringify(res.errors));
});

test('Self-test #5: catches removed trace/artifact file', () => {
  const records = buildClean532Records('deadbeef');
  records[0].artifact = path.join(tmpDir, 'non-existent-trace.json');
  const res = validatePhase24B({ manifest, records, targetSha: 'deadbeef', baseDir: tmpDir });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.startsWith('ARTIFACT_NOT_FOUND:')), JSON.stringify(res.errors));
});

test('Self-test #6: catches mismatched commit SHA', () => {
  const records = buildClean532Records('deadbeef');
  records[10].commit = 'oldsha99';
  const res = validatePhase24B({ manifest, records, targetSha: 'deadbeef', baseDir: tmpDir });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.startsWith('SHA_MISMATCH:')), JSON.stringify(res.errors));
});
