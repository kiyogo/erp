import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function deepMatchAnchor(expectedAnchor, verifiedValues) {
  if (!expectedAnchor || typeof expectedAnchor !== 'object') return true;
  if (!verifiedValues || typeof verifiedValues !== 'object') return false;
  for (const [k, v] of Object.entries(expectedAnchor)) {
    if (k === 'opId' || k === 'verifiedDeltaGtZeroOrReadOnly') continue;
    if (verifiedValues[k] !== v) return false;
  }
  return true;
}

/**
 * Strict Phase 24B Cartesian Validator.
 * Takes:
 *  - manifest: parsed docs/phase24b/manifest.json
 *  - records: array of parsed JSONL run records
 *  - targetSha: exact git SHA (short or full) required for valid passing records
 *  - baseDir: root directory to resolve artifact paths
 *  - results: optional parsed docs/phase24b/results.json
 *  - providersRows: optional parsed providers.csv rows
 */
export function validatePhase24B({ manifest, records, targetSha, baseDir = repoRoot, results = null, providersRows = [] }) {
  const errors = [];
  const opMap = new Map();
  for (const op of manifest.operations || []) {
    opMap.set(op.operationId, op);
  }

  // Build exact Cartesian product (133 x 2 DBs x 2 viewports = 532 cells)
  const requiredCells = new Map();
  for (const op of manifest.operations || []) {
    for (const db of op.requiredDbEngines || manifest.dbEngines || ['sqlite', 'postgres']) {
      for (const vp of op.requiredViewports || manifest.viewports || ['1440x900', '390x844']) {
        requiredCells.set(`${op.operationId}|${db}|${vp}`, { op, db, vp });
      }
    }
  }

  // Track duplicates per (runId, attempt, operationId, dbEngine, viewport) AND keep latest valid attempt
  const seenRunAttemptKeys = new Set();
  const latestValidByCell = new Map();
  const allByCell = new Map();

  for (let i = 0; i < records.length; i += 1) {
    const r = records[i];
    if (!r || typeof r !== 'object') {
      errors.push(`INVALID_RECORD_OBJECT:index_${i}`);
      continue;
    }

    // Ignore non-operation records for Cartesian coverage, but still check they NEVER claim operation_e2e
    const isOpRecord = r.kind === 'operation_e2e' || Boolean(r.operationId && opMap.has(r.operationId));
    if (!isOpRecord) continue;

    // 1) Required fields
    const requiredFields = [
      'runId', 'attempt', 'caseId', 'operationId', 'kind', 'dbEngine', 'dbVersion',
      'browserVersion', 'viewport', 'commit', 'fixtureId', 'role', 'route',
      'actions', 'expected', 'actual', 'assertions', 'result', 'durationMs', 'checksum',
    ];
    for (const f of requiredFields) {
      if (r[f] === undefined || r[f] === null || r[f] === '') {
        errors.push(`MISSING_FIELD:${f}:${r.caseId || i}`);
      }
    }

    const opSpec = opMap.get(r.operationId);
    if (!opSpec) {
      errors.push(`UNKNOWN_OPERATION_ID:${r.operationId}:${r.caseId || i}`);
      continue;
    }

    // 2) Route-only / infra checks CANNOT satisfy operation_e2e!
    if (r.kind !== 'operation_e2e') {
      errors.push(`ROUTE_ONLY_OR_WRONG_KIND:${r.operationId}:${r.kind}:${r.caseId}`);
      continue;
    }

    // 3) Duplicate key detection inside same runId + attempt
    const runAttemptKey = `${r.runId}|${r.attempt}|${r.operationId}|${r.dbEngine}|${r.viewport}`;
    if (seenRunAttemptKeys.has(runAttemptKey)) {
      errors.push(`DUPLICATE_CELL_KEY:${runAttemptKey}`);
    } else {
      seenRunAttemptKeys.add(runAttemptKey);
    }

    // 4) SHA enforcement
    if (targetSha && r.commit !== targetSha && !String(targetSha).startsWith(String(r.commit)) && !String(r.commit).startsWith(String(targetSha))) {
      errors.push(`SHA_MISMATCH:${r.caseId}:got=${r.commit}:expected=${targetSha}`);
    }

    // 5) Role check
    if (r.role !== opSpec.role) {
      errors.push(`WRONG_ROLE:${r.operationId}:${r.caseId}:got=${r.role}:expected=${opSpec.role}`);
    }

    // 6) Route alignment check (prevents swapping OP-048 with OP-059!)
    const expectedBaseRoute = String(opSpec.route || '').split('?')[0];
    const actualBaseRoute = String(r.route || '').split('?')[0];
    if (expectedBaseRoute && actualBaseRoute !== expectedBaseRoute) {
      errors.push(`MISATTRIBUTED_ROUTE:${r.operationId}:${r.caseId}:got=${actualBaseRoute}:expected=${expectedBaseRoute}`);
    }

    // 7) Real DB engine/version alignment (no SQLite fallback masquerading as PostgreSQL!)
    if (r.dbEngine === 'postgres' && !/^PostgreSQL\s+18/i.test(String(r.dbVersion || ''))) {
      errors.push(`WRONG_DB_VERSION:${r.caseId}:postgres_got=${r.dbVersion}`);
    }
    if (r.dbEngine === 'sqlite' && !/^SQLite/i.test(String(r.dbVersion || ''))) {
      errors.push(`WRONG_DB_VERSION:${r.caseId}:sqlite_got=${r.dbVersion}`);
    }

    // 8) Independent DB before/after proof required
    if (!r.dbBefore || typeof r.dbBefore !== 'object' || Object.keys(r.dbBefore).length === 0) {
      errors.push(`MISSING_DB_BEFORE:${r.caseId}`);
    }
    if (!r.dbAfter || typeof r.dbAfter !== 'object' || Object.keys(r.dbAfter).length === 0) {
      errors.push(`MISSING_DB_AFTER:${r.caseId}`);
    }

    // 9) Assertions must be non-empty and all passed when result === PASS
    if (!Array.isArray(r.assertions) || r.assertions.length === 0) {
      errors.push(`EMPTY_ASSERTIONS:${r.caseId}`);
    } else if (r.result === 'PASS' && r.assertions.some((a) => !a || a.passed !== true)) {
      errors.push(`FAKE_PASS_WITH_FAILED_ASSERTION:${r.caseId}`);
    }

    // 10) Exit code / timeout / skip guards
    if (r.exitCode === 124 || r.result === 'SKIP' || r.result === 'TIMEOUT') {
      errors.push(`INVALID_RUN_STATUS:${r.caseId}:result=${r.result}:exitCode=${r.exitCode}`);
    }

    // 11) Value anchor verification (catches 4M -> 5M tampering AND OP-048 <-> OP-059 swaps!)
    if (r.result === 'PASS' && opSpec.deepSpecDefined) {
      if (!deepMatchAnchor(opSpec.expectedValueAnchor, r.verifiedValues)) {
        errors.push(`VALUE_ANCHOR_MISMATCH:${r.operationId}:${r.caseId}`);
      }
    }

    // 12) Artifact / trace existence & SHA-256 verification
    if (!r.artifact) {
      errors.push(`MISSING_ARTIFACT_PATH:${r.caseId}`);
    } else {
      const absPath = path.isAbsolute(r.artifact) ? r.artifact : path.join(baseDir, r.artifact);
      if (!existsSync(absPath)) {
        errors.push(`ARTIFACT_NOT_FOUND:${r.caseId}:${r.artifact}`);
      } else {
        const realHash = sha256File(absPath);
        if (realHash !== r.checksum) {
          errors.push(`ARTIFACT_CHECKSUM_MISMATCH:${r.caseId}`);
        }
      }
    }

    const cellKey = `${r.operationId}|${r.dbEngine}|${r.viewport}`;
    if (!allByCell.has(cellKey)) allByCell.set(cellKey, []);
    allByCell.get(cellKey).push(r);

    // Latest attempt wins ONLY if on targetSha and result === PASS
    const prev = latestValidByCell.get(cellKey);
    if (!prev || (r.attempt || 0) >= (prev.attempt || 0)) {
      latestValidByCell.set(cellKey, r);
    }
  }

  // 13) Verify ALL 532 Cartesian cells
  let validCellsCount = 0;
  const fullOps = new Set();
  const opCellCounts = new Map();

  for (const [cellKey, meta] of requiredCells.entries()) {
    const latest = latestValidByCell.get(cellKey);
    if (!latest) {
      errors.push(`MISSING_CELL:${cellKey}`);
      continue;
    }
    if (latest.result !== 'PASS') {
      errors.push(`CELL_NOT_PASS:${cellKey}:result=${latest.result}`);
      continue;
    }
    validCellsCount += 1;
    const c = (opCellCounts.get(meta.op.operationId) || 0) + 1;
    opCellCounts.set(meta.op.operationId, c);
    if (c === 4) fullOps.add(meta.op.operationId);
  }

  // 14) Providers honesty check: no mock/sandbox counted as live
  for (const p of providersRows || []) {
    const mode = String(p.mode || p.implementation_level || '').toLowerCase();
    const st = String(p.status || '').toUpperCase();
    if ((mode.includes('mock') || mode.includes('sandbox') || mode.includes('local')) && (st === 'LIVE_VERIFIED' || st === 'LIVE_PRODUCTION')) {
      errors.push(`SANDBOX_MARKED_LIVE:${p.provider_id || p.provider}`);
    }
  }

  // 15) Results.json machine-generated consistency check (when provided)
  if (results) {
    if (!results.commit || (targetSha && results.commit !== targetSha && !String(targetSha).startsWith(String(results.commit)))) {
      errors.push(`RESULTS_SHA_MISMATCH:got=${results.commit}:expected=${targetSha}`);
    }
    for (const s of results.suites || []) {
      if (typeof s.exitCode !== 'number' || !s.rawLogPath) {
        errors.push(`RESULTS_SUITE_MISSING_RAW_LOG:${s.name}`);
      }
      if (s.exitCode === 124) {
        errors.push(`RESULTS_SUITE_TIMEOUT_124:${s.name}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errorCount: errors.length,
    errors,
    summary: {
      requiredCells: requiredCells.size,
      validCells: validCellsCount,
      fullOperations4of4: fullOps.size,
      totalOperations: opMap.size,
      recordsInspected: records.length,
    },
  };
}

// CLI entrypoint
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const docsDir = path.join(repoRoot, 'docs', 'phase24b');
  const manifest = JSON.parse(readFileSync(path.join(docsDir, 'manifest.json'), 'utf8'));
  const runsDir = path.join(docsDir, 'runs');
  const records = [];
  if (existsSync(runsDir)) {
    for (const f of readdirSync(runsDir).filter((n) => n.endsWith('.jsonl')).sort()) {
      const text = readFileSync(path.join(runsDir, f), 'utf8');
      for (const line of text.split(/\r?\n/).filter(Boolean)) {
        records.push(JSON.parse(line));
      }
    }
  }
  const resultsPath = path.join(docsDir, 'results.json');
  const results = existsSync(resultsPath) ? JSON.parse(readFileSync(resultsPath, 'utf8')) : null;
  const targetSha = process.env.PHASE24B_TARGET_SHA || results?.commit || '';
  const out = validatePhase24B({ manifest, records, targetSha, baseDir: repoRoot, results });
  console.log(JSON.stringify({
    valid: out.valid,
    errorCount: out.errorCount,
    summary: out.summary,
    sampleErrors: out.errors.slice(0, 25),
  }, null, 2));
  if (!out.valid && process.env.PHASE24B_ALLOW_PARTIAL !== '1') {
    process.exit(1);
  }
}
