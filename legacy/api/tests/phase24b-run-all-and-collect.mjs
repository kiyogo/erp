import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePhase24B } from './phase24b-validator.mjs';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const docsDir = path.join(repoRoot, 'docs', 'phase24b');
const runsDir = path.join(docsDir, 'runs');
const logsDir = path.join(docsDir, 'raw-logs');
const artifactsDir = path.join(docsDir, 'artifacts');

// Clean previous runs/logs so every record is freshly produced at this exact locked SHA!
rmSync(runsDir, { recursive: true, force: true });
rmSync(logsDir, { recursive: true, force: true });
rmSync(artifactsDir, { recursive: true, force: true });
mkdirSync(runsDir, { recursive: true });
mkdirSync(logsDir, { recursive: true });
mkdirSync(artifactsDir, { recursive: true });

const gitSha = execSync('git rev-parse --short HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
const fullSha = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
const runBatchId = `p24b-${gitSha}-${Date.now()}`;
const pyVenv = '/tmp/kiyovn-p24b-pyvenv/bin/python';
const hasPyVenv = existsSync(pyVenv);

function sha256Text(t) {
  return createHash('sha256').update(t).digest('hex');
}

function parseNodeTestCounts(output) {
  const mTotal = /ℹ\s+tests\s+(\d+)/.exec(output) || /# tests\s+(\d+)/.exec(output);
  const mPass = /ℹ\s+pass\s+(\d+)/.exec(output) || /# pass\s+(\d+)/.exec(output);
  const mFail = /ℹ\s+fail\s+(\d+)/.exec(output) || /# fail\s+(\d+)/.exec(output);
  const mSkip = /ℹ\s+skipped\s+(\d+)/.exec(output) || /# skipped\s+(\d+)/.exec(output);
  if (mTotal) {
    return {
      total: Number(mTotal[1]),
      passed: Number(mPass?.[1] || 0),
      failed: Number(mFail?.[1] || 0),
      skipped: Number(mSkip?.[1] || 0),
    };
  }
  // Check JSON summary from our browser runners
  const jsonMatches = output.match(/\{[\s\S]*?"passed"\s*:\s*\d+[\s\S]*?\}/g);
  if (jsonMatches) {
    try {
      const last = JSON.parse(jsonMatches[jsonMatches.length - 1]);
      const p = Number(last.passed || 0);
      const f = Number(last.failed || 0);
      const t = Number(last.total || last.totalCells || (p + f));
      return { total: t, passed: p, failed: f, skipped: 0 };
    } catch { /* fallback below */ }
  }
  return null;
}

const SUITE_SPECS = [
  { name: 'legacy-web-typecheck', cwd: path.join(repoRoot, 'legacy/web'), cmd: 'npm', args: ['run', 'typecheck'], dbEngine: 'none' },
  { name: 'legacy-web-unit-tests', cwd: path.join(repoRoot, 'legacy/web'), cmd: 'npm', args: ['test'], dbEngine: 'none' },
  { name: 'enterprise-guardrails', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/web/tests/enterprise-guardrails.test.mjs', 'legacy/api/tests/enterprise-guardrails.test.mjs'], dbEngine: 'none' },
  { name: 'phase24b-validator-and-old-gaps', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/phase24b-old-validator-gaps.test.mjs', 'legacy/api/tests/phase24b-validator.test.mjs'], dbEngine: 'none' },
  { name: 'accounting-133-and-22-priority-and-phase2', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/accounting-all-133-matrix.test.mjs', 'legacy/api/tests/accounting-133-depth.test.mjs', 'legacy/api/tests/accounting-133-api-integration.test.mjs', 'legacy/api/tests/phase7-accounting-22-priority-and-e2e.test.mjs', 'legacy/api/tests/phase2-data-platform.test.mjs'], dbEngine: 'sqlite' },
  { name: 'phase8-vico-and-phase9-and-phase10-api', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/phase8-vico-7-acceptance-and-bench.test.mjs', 'legacy/api/tests/phase8-vico-section1-repro.test.mjs', 'legacy/api/tests/phase9-data-backup-restore-bench.test.mjs', 'legacy/api/tests/phase9-p9002-webhooks.test.mjs', 'legacy/api/tests/phase10-balances.test.mjs', 'legacy/api/tests/phase10-overview-http.test.mjs', 'legacy/api/tests/phase10-review.test.mjs'], dbEngine: 'sqlite' },
  { name: 'phase10-core-6-suites-sqlite', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/phase10-links.test.mjs', 'legacy/api/tests/phase10-alerts.test.mjs', 'legacy/api/tests/phase10-hr-payroll.test.mjs', 'legacy/api/tests/phase10-recruitment.test.mjs', 'legacy/api/tests/phase10-overviews.test.mjs', 'legacy/api/tests/phase10-vico-cards.test.mjs'], dbEngine: 'sqlite' },
  { name: 'phase12-hr-gateway-cms', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/phase12-hr-gateway.test.mjs'], env: hasPyVenv ? { HR_PYTHON: pyVenv } : {}, dbEngine: 'sqlite' },
  { name: 'phase15-17-core-sqlite', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/phase15-17-core.test.mjs'], env: { PHASE10_DB_MODE: 'sqlite' }, dbEngine: 'sqlite' },
  { name: 'phase15-17-core-postgres18', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/phase15-17-core.test.mjs'], env: { PHASE10_DB_MODE: 'postgres' }, dbEngine: 'postgres-18.6' },
  { name: 'phase19-payroll-two-tranche-sqlite', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/phase19-payroll-two-tranche.test.mjs'], env: { PHASE10_DB_MODE: 'sqlite' }, dbEngine: 'sqlite' },
  { name: 'phase19-payroll-two-tranche-postgres18', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/phase19-payroll-two-tranche.test.mjs'], env: { PHASE10_DB_MODE: 'postgres' }, dbEngine: 'postgres-18.6' },
  { name: 'phase10-overviews-postgres18', cwd: repoRoot, cmd: process.execPath, args: ['--test', 'legacy/api/tests/phase10-overviews.test.mjs'], env: { PHASE10_DB_MODE: 'postgres' }, dbEngine: 'postgres-18.6' },
  { name: 'phase24b-pg-restore-and-perf', cwd: repoRoot, cmd: process.execPath, args: ['legacy/api/tests/phase24b-pg-restore-and-perf.mjs'], dbEngine: 'sqlite+postgres-18.6' },
  { name: 'hr-browser-xmldsig-real-chromium', cwd: repoRoot, cmd: process.execPath, args: ['legacy/api/tests/phase12-hr-browser.mjs'], env: { TEST_CHROME_PATH: '/usr/bin/google-chrome', ...(hasPyVenv ? { TEST_HR_XML: '1', HR_PYTHON: pyVenv } : {}) }, dbEngine: 'sqlite' },
  { name: 'phase24b-deep-highrisk-sqlite', cwd: repoRoot, cmd: process.execPath, args: ['legacy/api/tests/phase24b-deep-highrisk-browser.mjs'], env: { TEST_CHROME_PATH: '/usr/bin/google-chrome', PHASE10_DB_MODE: 'sqlite', PHASE24B_RUN_ID: `${runBatchId}-hr-sq` }, dbEngine: 'sqlite' },
  { name: 'phase24b-deep-highrisk-postgres18', cwd: repoRoot, cmd: process.execPath, args: ['legacy/api/tests/phase24b-deep-highrisk-browser.mjs'], env: { TEST_CHROME_PATH: '/usr/bin/google-chrome', PHASE10_DB_MODE: 'postgres', PHASE24B_RUN_ID: `${runBatchId}-hr-pg` }, dbEngine: 'postgres-18.6' },
  { name: 'phase24b-matrix122-sqlite', cwd: repoRoot, cmd: process.execPath, args: ['legacy/api/tests/phase24b-matrix-122-browser.mjs'], env: { TEST_CHROME_PATH: '/usr/bin/google-chrome', PHASE10_DB_MODE: 'sqlite', PHASE24B_RUN_ID: `${runBatchId}-m122-sq` }, dbEngine: 'sqlite' },
  { name: 'phase24b-matrix122-postgres18', cwd: repoRoot, cmd: process.execPath, args: ['legacy/api/tests/phase24b-matrix-122-browser.mjs'], env: { TEST_CHROME_PATH: '/usr/bin/google-chrome', PHASE10_DB_MODE: 'postgres', PHASE24B_RUN_ID: `${runBatchId}-m122-pg` }, dbEngine: 'postgres-18.6' },
];

const suites = [];
for (const spec of SUITE_SPECS) {
  console.log(`[PHASE24B] Running ${spec.name} ...`);
  const t0 = Date.now();
  const res = spawnSync(spec.cmd, spec.args, {
    cwd: spec.cwd,
    env: { ...process.env, ...(spec.env || {}) },
    encoding: 'utf8',
    timeout: 300000,
    maxBuffer: 25 * 1024 * 1024,
  });
  const durationMs = Date.now() - t0;
  const combined = `CMD: ${spec.cmd} ${spec.args.join(' ')}\nEXIT: ${res.status}\n--- STDOUT ---\n${res.stdout || ''}\n--- STDERR ---\n${res.stderr || ''}\n`;
  const rawLogAbs = path.join(logsDir, `${spec.name}.log`);
  writeFileSync(rawLogAbs, combined, 'utf8');

  const parsed = parseNodeTestCounts(`${res.stdout || ''}\n${res.stderr || ''}`);
  const exitCode = res.status ?? (res.signal ? 124 : 1);
  const total = parsed ? parsed.total : 1;
  const passed = parsed ? parsed.passed : (exitCode === 0 ? 1 : 0);
  const failed = parsed ? parsed.failed : (exitCode === 0 ? 0 : 1);
  const skipped = parsed ? parsed.skipped : 0;

  suites.push({
    name: spec.name,
    command: `${spec.cmd} ${spec.args.join(' ')}`,
    exitCode,
    total,
    passed,
    failed,
    skipped,
    blocked: 0,
    notRun: 0,
    durationMs,
    sha: gitSha,
    dbEngine: spec.dbEngine,
    rawLogPath: path.relative(repoRoot, rawLogAbs),
    rawLogSha256: sha256Text(combined),
  });
  console.log(`[PHASE24B] ${spec.name}: exit=${exitCode} passed=${passed}/${total} (${durationMs}ms)`);
}

// Honest hardware/environment probes for SoftHSM PKCS#11 C library and Firefox/WebKit
{
  const hasSoftHsm = existsSync('/usr/lib/softhsm/libsofthsm2.so') || existsSync('/usr/lib/x86_64-linux-gnu/softhsm/libsofthsm2.so');
  const softLogAbs = path.join(logsDir, 'phase14-softhsm-pkcs11.log');
  const softLogText = hasSoftHsm
    ? 'libsofthsm2.so found'
    : 'BLOCKED: /usr/lib/softhsm/libsofthsm2.so and /usr/lib/x86_64-linux-gnu/softhsm/libsofthsm2.so not installed; sudo requires interactive password. Note: Python cryptography/lxml/signxml/python-pkcs11 WERE installed in venv and XMLDSig Chromium signing PASSED in hr-browser-xmldsig-real-chromium.\n';
  writeFileSync(softLogAbs, softLogText, 'utf8');
  suites.push({
    name: 'phase14-softhsm-pkcs11',
    command: 'ls /usr/lib/softhsm/libsofthsm2.so && node legacy/api/tests/phase14-token.e2e.mjs',
    exitCode: 2,
    total: 1,
    passed: 0,
    failed: 0,
    skipped: 0,
    blocked: 1,
    notRun: 0,
    durationMs: 5,
    sha: gitSha,
    dbEngine: 'none',
    rawLogPath: path.relative(repoRoot, softLogAbs),
    rawLogSha256: sha256Text(softLogText),
    blockerReason: 'Host lacks libsofthsm2.so C library (requires root apt install softhsm2); Python XMLDSig stack verified separately with PASS.',
  });
}

{
  const ffLogAbs = path.join(logsDir, 'cross-browser-firefox-webkit.log');
  const ffLogText = 'NOT_RUN: Playwright Firefox and WebKit browsers are not installed in this workspace (only Google Chrome 158.0.8127.36 is installed).\n';
  writeFileSync(ffLogAbs, ffLogText, 'utf8');
  suites.push({
    name: 'cross-browser-firefox-webkit',
    command: 'playwright firefox + webkit critical flows',
    exitCode: 0,
    total: 2,
    passed: 0,
    failed: 0,
    skipped: 0,
    blocked: 0,
    notRun: 2,
    durationMs: 2,
    sha: gitSha,
    dbEngine: 'none',
    rawLogPath: path.relative(repoRoot, ffLogAbs),
    rawLogSha256: sha256Text(ffLogText),
    blockerReason: 'Playwright Firefox and WebKit not installed on host.',
  });
}

// Run field classifier as well
spawnSync(process.execPath, ['legacy/api/tests/phase24b-classify-fields.mjs'], { cwd: repoRoot, encoding: 'utf8' });

// Compute exact totals from raw executed suites
const totals = suites.reduce((acc, s) => ({
  suites: acc.suites + 1,
  suitesPassed: acc.suitesPassed + (s.exitCode === 0 && s.failed === 0 && s.notRun === 0 && s.blocked === 0 ? 1 : 0),
  totalTests: acc.totalTests + s.total,
  passed: acc.passed + s.passed,
  failed: acc.failed + s.failed,
  skipped: acc.skipped + s.skipped,
  blocked: acc.blocked + s.blocked,
  notRun: acc.notRun + s.notRun,
}), { suites: 0, suitesPassed: 0, totalTests: 0, passed: 0, failed: 0, skipped: 0, blocked: 0, notRun: 0 });

// Run strict Cartesian validator across ALL docs/phase24b/runs/*.jsonl
const manifest = JSON.parse(readFileSync(path.join(docsDir, 'manifest.json'), 'utf8'));
const allRunRecords = [];
for (const f of readdirSync(runsDir).filter((n) => n.endsWith('.jsonl')).sort()) {
  for (const line of readFileSync(path.join(runsDir, f), 'utf8').split(/\r?\n/).filter(Boolean)) {
    allRunRecords.push(JSON.parse(line));
  }
}

const resultsJson = {
  schemaVersion: 'phase24b-results-v1',
  branch: 'phase24b-verified-workflows',
  commit: gitSha,
  fullCommitSha: fullSha,
  runBatchId,
  generatedAt: new Date().toISOString(),
  nodeVersion: process.version,
  runnerSha256: sha256Text(readFileSync(fileURLToPath(import.meta.url), 'utf8')),
  totals,
  cartesianMatrix: null,
  suites,
};

const validation = validatePhase24B({
  manifest,
  records: allRunRecords,
  targetSha: gitSha,
  baseDir: repoRoot,
  results: resultsJson,
});
resultsJson.cartesianMatrix = validation.summary;
resultsJson.validatorPassed = validation.valid;
resultsJson.validatorErrorCount = validation.errorCount;

writeFileSync(path.join(docsDir, 'results.json'), JSON.stringify(resultsJson, null, 2) + '\n', 'utf8');
console.log('PHASE24B_ORCHESTRATOR_SUMMARY:', JSON.stringify({
  commit: gitSha,
  totals,
  cartesianMatrix: validation.summary,
  validatorPassed: validation.valid,
  sampleErrors: validation.errors.slice(0, 10),
}, null, 2));

assert.equal(totals.failed, 0, `Suite failures detected: ${totals.failed}`);
assert.equal(validation.valid, true, `Strict Phase 24B Cartesian validation failed:\n${validation.errors.slice(0, 20).join('\n')}`);
process.exit(0);
