import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateEvidenceBundle } from './phase24-evidence-validator.mjs';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const docsDir = path.join(repoRoot, 'docs', 'phase15-24');

const REQUIRED_FILES = [
  'progress.md', 'requirements.csv', 'branch-integration.md', 'parity.csv', 'inventory.csv',
  'relations.csv', 'rules.csv', 'dashboard-metrics.csv', 'legal.csv', 'providers.csv',
  'defects.csv', 'finance-133.csv', 'routes-65.csv', 'browser-cases.jsonl', 'results.json',
  'migration-and-rollback.md', 'restore.md', 'performance.md', 'handover.md',
];

function loadOldBundle() {
  const files = new Map();
  for (const f of REQUIRED_FILES) {
    const p = path.join(docsDir, f);
    if (existsSync(p)) files.set(f, readFileSync(p, 'utf8'));
  }
  return files;
}

test('Proof of old validator flaw #1: accepts bundle with 0 mobile 390x844 operation cases and missing 532 Cartesian cells', () => {
  const res = validateEvidenceBundle({ files: loadOldBundle() });
  assert.equal(res.valid, true, 'Old validator falsely returned valid=true even though 0 mobile non-route cases exist');
});

test('Proof of old validator flaw #2: accepts swapped operationId (OP-048 <-> OP-059) without error', () => {
  const files = loadOldBundle();
  const mutated = files.get('browser-cases.jsonl')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const obj = JSON.parse(line);
      if (obj.operationId === 'OP-048') obj.operationId = 'OP-059';
      else if (obj.operationId === 'OP-059') obj.operationId = 'OP-048';
      return JSON.stringify(obj);
    })
    .join('\n') + '\n';
  files.set('browser-cases.jsonl', mutated);
  const res = validateEvidenceBundle({ files });
  assert.equal(res.valid, true, 'Old validator failed to reject swapped OP-048/OP-059!');
});

test('Proof of old validator flaw #3: accepts mutated financial value (4.000.000 -> 5.000.000) in actual/expected', () => {
  const files = loadOldBundle();
  const mutated = files.get('browser-cases.jsonl')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const obj = JSON.parse(line);
      if (obj.caseId.startsWith('BR-P19-PAYROLL-UI')) {
        obj.expected = obj.expected.replace('4M', '5M');
        obj.actual = 'hasEmp=true hasPartial=5.000.000';
      }
      return JSON.stringify(obj);
    })
    .join('\n') + '\n';
  files.set('browser-cases.jsonl', mutated);
  const res = validateEvidenceBundle({ files });
  assert.equal(res.valid, true, 'Old validator failed to reject altered monetary amount!');
});

test('Proof of old validator flaw #4: accepts stale commit SHA (dae1b5e vs HEAD 573c160) without error', () => {
  const files = loadOldBundle();
  const results = JSON.parse(files.get('results.json'));
  results.commit = '0000000';
  files.set('results.json', JSON.stringify(results));
  const res = validateEvidenceBundle({ files });
  assert.equal(res.valid, true, 'Old validator failed to reject mismatched/stale commit SHA!');
});
