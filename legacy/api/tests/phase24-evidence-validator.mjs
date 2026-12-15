import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const docsDir = path.join(repoRoot, 'docs', 'phase15-24');

const REQUIRED_FILES = [
  'progress.md',
  'requirements.csv',
  'branch-integration.md',
  'parity.csv',
  'inventory.csv',
  'relations.csv',
  'rules.csv',
  'dashboard-metrics.csv',
  'legal.csv',
  'providers.csv',
  'defects.csv',
  'finance-133.csv',
  'routes-65.csv',
  'browser-cases.jsonl',
  'results.json',
  'migration-and-rollback.md',
  'restore.md',
  'performance.md',
  'handover.md',
];

function parseCsvLines(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { header: [], rows: [] };
  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  const header = splitLine(lines[0]);
  const rows = lines.slice(1).map((l) => {
    const cols = splitLine(l);
    const obj = {};
    header.forEach((h, idx) => { obj[h.trim()] = (cols[idx] ?? '').trim(); });
    return obj;
  });
  return { header, rows };
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function validateEvidenceBundle(input) {
  const errors = [];

  for (const f of REQUIRED_FILES) {
    if (!input.files.has(f)) errors.push(`MISSING_REQUIRED_FILE:${f}`);
  }

  // 1) Validate finance-133.csv
  const f133Text = input.files.get('finance-133.csv') || '';
  const f133 = parseCsvLines(f133Text);
  const opIds = new Set();
  for (const row of f133.rows) {
    const id = row.operation_id || row.id;
    if (!id) { errors.push('FIN133_EMPTY_ID'); continue; }
    if (opIds.has(id)) errors.push(`FIN133_DUPLICATE_ID:${id}`);
    opIds.add(id);
    if ((row.ui_entry || '').includes('UI phân hệ tương ứng')) {
      errors.push(`FIN133_GENERIC_UI_PLACEHOLDER:${id}`);
    }
    if (!row.ui_entry || !row.api_endpoint || !row.sqlite_status || !row.postgres_status) {
      errors.push(`FIN133_MISSING_FIELDS:${id}`);
    }
  }
  for (let i = 1; i <= 133; i += 1) {
    const expectedId = `OP-${String(i).padStart(3, '0')}`;
    if (!opIds.has(expectedId)) errors.push(`FIN133_MISSING_OP:${expectedId}`);
  }

  // 2) Validate routes-65.csv
  const r65Text = input.files.get('routes-65.csv') || '';
  const r65 = parseCsvLines(r65Text);
  const routeIds = new Set();
  for (const row of r65.rows) {
    const id = row.route_id || row.id;
    if (!id) { errors.push('ROUTES65_EMPTY_ID'); continue; }
    if (routeIds.has(id)) errors.push(`ROUTES65_DUPLICATE_ID:${id}`);
    routeIds.add(id);
    if (!row.url || !row.desktop_sqlite || !row.mobile_sqlite || !row.desktop_postgres || !row.mobile_postgres) {
      errors.push(`ROUTES65_MISSING_CELL:${id}`);
    }
  }
  for (let i = 1; i <= 65; i += 1) {
    const expectedId = `ROUTE-${String(i).padStart(2, '0')}`;
    if (!routeIds.has(expectedId)) errors.push(`ROUTES65_MISSING_ROUTE:${expectedId}`);
  }

  // 3) Validate browser-cases.jsonl
  const jsonlText = input.files.get('browser-cases.jsonl') || '';
  const jsonlLines = jsonlText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const caseIds = new Set();
  const seenDbEngines = new Set();
  const seenCommits = new Set();
  let artifactCount = 0;

  for (let idx = 0; idx < jsonlLines.length; idx += 1) {
    let rec;
    try {
      rec = JSON.parse(jsonlLines[idx]);
    } catch {
      errors.push(`JSONL_PARSE_ERROR:line_${idx + 1}`);
      continue;
    }
    if (!rec.caseId) errors.push(`JSONL_MISSING_CASE_ID:line_${idx + 1}`);
    else if (caseIds.has(rec.caseId)) errors.push(`JSONL_DUPLICATE_CASE_ID:${rec.caseId}`);
    else caseIds.add(rec.caseId);

    for (const reqKey of ['requirementId', 'route', 'role', 'expected', 'actual', 'browserVersion', 'viewport', 'dbEngine', 'dbVersion', 'commit', 'result', 'checksum']) {
      if (!rec[reqKey]) errors.push(`JSONL_MISSING_${reqKey}:${rec.caseId || idx + 1}`);
    }
    if (!Array.isArray(rec.assertions) || rec.assertions.length === 0) {
      errors.push(`JSONL_EMPTY_ASSERTIONS:${rec.caseId || idx + 1}`);
    }
    if (rec.dbEngine) seenDbEngines.add(rec.dbEngine);
    if (rec.commit) seenCommits.add(rec.commit);
    if (rec.artifact) {
      artifactCount += 1;
      const absArt = path.join(repoRoot, rec.artifact);
      if (!existsSync(absArt)) {
        errors.push(`ARTIFACT_MISSING:${rec.caseId}:${rec.artifact}`);
      } else {
        const realHash = sha256File(absArt);
        if (realHash !== rec.checksum) {
          errors.push(`ARTIFACT_CHECKSUM_MISMATCH:${rec.caseId}`);
        }
      }
    }
  }
  if (!seenDbEngines.has('sqlite')) errors.push('JSONL_MISSING_SQLITE_RUN');
  if (!seenDbEngines.has('postgres')) errors.push('JSONL_MISSING_POSTGRES_RUN');
  if (artifactCount < 6) errors.push(`INSUFFICIENT_SCREENSHOT_ARTIFACTS:${artifactCount}`);

  // 4) Validate providers.csv (no mock counted as live production)
  const provText = input.files.get('providers.csv') || '';
  const prov = parseCsvLines(provText);
  for (const row of prov.rows) {
    const mode = (row.mode || row.implementation_level || '').toLowerCase();
    const status = (row.status || '').toUpperCase();
    if ((mode.includes('mock') || mode.includes('local')) && status === 'LIVE_VERIFIED') {
      errors.push(`MOCK_COUNTED_AS_LIVE:${row.provider_id || row.provider}`);
    }
  }

  // 5) Validate results.json arithmetic and honesty
  const resultsRaw = input.files.get('results.json') || '{}';
  let results;
  try {
    results = JSON.parse(resultsRaw);
  } catch {
    errors.push('RESULTS_JSON_INVALID');
    results = null;
  }
  if (results) {
    if (!results.commit) errors.push('RESULTS_MISSING_COMMIT');
    if (!Array.isArray(results.suites) || results.suites.length < 10) {
      errors.push('RESULTS_INSUFFICIENT_SUITES');
    } else {
      let sumTotal = 0;
      let sumPass = 0;
      let sumFail = 0;
      let sumSkip = 0;
      let sumBlocked = 0;
      let sumNotRun = 0;
      let hasBlockedSoftHsm = false;
      for (const s of results.suites) {
        const rowSum = (s.passed || 0) + (s.failed || 0) + (s.skipped || 0) + (s.blocked || 0) + (s.notRun || 0);
        if (rowSum !== (s.total || 0)) {
          errors.push(`RESULTS_SUITE_SUM_MISMATCH:${s.name}`);
        }
        if (!s.command || typeof s.exitCode !== 'number' || !s.sha) {
          errors.push(`RESULTS_SUITE_META_MISSING:${s.name}`);
        }
        if ((s.name || '').includes('phase14') || (s.name || '').includes('softhsm')) {
          if ((s.blocked || 0) >= 1 && (s.passed || 0) === 0) hasBlockedSoftHsm = true;
        }
        sumTotal += s.total || 0;
        sumPass += s.passed || 0;
        sumFail += s.failed || 0;
        sumSkip += s.skipped || 0;
        sumBlocked += s.blocked || 0;
        sumNotRun += s.notRun || 0;
      }
      if (results.totals) {
        if (results.totals.total !== sumTotal) errors.push('RESULTS_TOTAL_MISMATCH');
        if (results.totals.passed !== sumPass) errors.push('RESULTS_PASSED_MISMATCH');
        if (results.totals.failed !== sumFail) errors.push('RESULTS_FAILED_MISMATCH');
        if (results.totals.blocked !== sumBlocked) errors.push('RESULTS_BLOCKED_MISMATCH');
      } else {
        errors.push('RESULTS_MISSING_TOTALS');
      }
      if (!hasBlockedSoftHsm) {
        errors.push('RESULTS_MISSING_HONEST_SOFTHSM_BLOCKED_RECORD');
      }
    }
  }

  return {
    valid: errors.length === 0,
    errorCount: errors.length,
    errors,
    stats: {
      finance133Count: opIds.size,
      routes65Count: routeIds.size,
      browserCasesCount: caseIds.size,
      screenshotArtifactsVerified: artifactCount,
      dbEnginesVerified: [...seenDbEngines],
      commitsSeen: [...seenCommits],
    },
  };
}

// Execute when run directly as CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = new Map();
  for (const f of REQUIRED_FILES) {
    const p = path.join(docsDir, f);
    if (existsSync(p)) files.set(f, readFileSync(p, 'utf8'));
  }

  const realCheck = validateEvidenceBundle({ files });
  console.log('LIVE_EVIDENCE_CHECK:', JSON.stringify(realCheck, null, 2));
  assert.equal(realCheck.valid, true, `Evidence validation failed:\n${realCheck.errors.join('\n')}`);

  // Mandatory Negative Self-Test: remove 1 evidence item (OP-075 + corrupt 1 checksum) and prove validator REJECTS it!
  const tamperedFiles = new Map(files);
  tamperedFiles.set(
    'finance-133.csv',
    (files.get('finance-133.csv') || '').split(/\r?\n/).filter((l) => !l.startsWith('OP-075,')).join('\n'),
  );
  const firstJsonl = (files.get('browser-cases.jsonl') || '').split(/\r?\n/);
  const tamperIdx = firstJsonl.findIndex((l) => l.includes('"artifact":"docs/'));
  if (tamperIdx >= 0) {
    const parsed = JSON.parse(firstJsonl[tamperIdx]);
    parsed.checksum = '0000000000000000000000000000000000000000000000000000000000000000';
    firstJsonl[tamperIdx] = JSON.stringify(parsed);
    tamperedFiles.set('browser-cases.jsonl', firstJsonl.join('\n'));
  }
  const negativeCheck = validateEvidenceBundle({ files: tamperedFiles });
  console.log('NEGATIVE_SELF_TEST:', JSON.stringify({ rejectedAsExpected: !negativeCheck.valid, caughtErrors: negativeCheck.errors }, null, 2));
  assert.equal(negativeCheck.valid, false, 'Validator MUST reject tampered/missing evidence!');
  assert.ok(negativeCheck.errors.includes('FIN133_MISSING_OP:OP-075'), 'Validator must catch missing OP-075');
  assert.ok(negativeCheck.errors.some((e) => e.startsWith('ARTIFACT_CHECKSUM_MISMATCH:')), 'Validator must catch corrupted checksum');
  console.log('PHASE24_VALIDATOR_OK');
}
