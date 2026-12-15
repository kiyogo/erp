#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const apiDir = path.join(repoRoot, 'legacy/api');
const webDir = path.join(repoRoot, 'legacy/web');

function gitRev() {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' });
  return (r.stdout || '').trim();
}

function parseNodeTestCounts(output) {
  const passM = /ℹ pass\s+(\d+)/.exec(output);
  const failM = /ℹ fail\s+(\d+)/.exec(output);
  const skipM = /ℹ skipped\s+(\d+)/.exec(output);
  const totalM = /ℹ tests\s+(\d+)/.exec(output);
  if (totalM) {
    return {
      total: Number(totalM[1]),
      passed: Number(passM?.[1] || 0),
      failed: Number(failM?.[1] || 0),
      skipped: Number(skipM?.[1] || 0),
    };
  }
  return null;
}

function extractPgVersion(output) {
  const m = /(PostgreSQL\s+18\.[^\n",}]+)/.exec(output);
  return m ? m[1].trim() : '';
}

function runSuite(spec) {
  const t0 = Date.now();
  console.log(`\n=== [${spec.id}] ${spec.name} ===`);
  const res = spawnSync(spec.cmd, spec.args, {
    cwd: spec.cwd,
    env: { ...process.env, ...(spec.env || {}) },
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
    timeout: spec.timeoutMs || 240000,
  });
  const durationMs = Date.now() - t0;
  const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
  const counts = parseNodeTestCounts(combined);
  const pgVersion = extractPgVersion(combined);
  const exitCode = res.status === null ? -1 : res.status;
  const status = exitCode === 0 && (!counts || (counts.failed === 0 && counts.skipped === 0))
    ? 'ĐẠT'
    : 'LỖI';
  console.log(`-> [${spec.id}] exit=${exitCode} status=${status} durationMs=${durationMs}${counts ? ` pass=${counts.passed}/${counts.total} fail=${counts.failed} skip=${counts.skipped}` : ''}${pgVersion ? ` db="${pgVersion}"` : ''}`);
  if (status !== 'ĐẠT') {
    console.error(combined.slice(-1500));
  }
  return {
    id: spec.id,
    name: spec.name,
    command: `${spec.cmd} ${spec.args.join(' ')}`,
    cwd: path.relative(repoRoot, spec.cwd),
    dbEngine: spec.dbEngine,
    dbVersionVerified: pgVersion || (spec.dbEngine === 'sqlite' ? `node:sqlite (${process.version})` : spec.dbEngine),
    runCount: counts?.total ?? 1,
    passed: counts?.passed ?? (exitCode === 0 ? 1 : 0),
    failed: counts?.failed ?? (exitCode === 0 ? 0 : 1),
    skipped: counts?.skipped ?? 0,
    blocked: 0,
    durationMs,
    exitCode,
    status,
    outputTail: combined.trim().split('\n').slice(-12).join('\n'),
  };
}

const suites = [
  // API Full Suite (SQLite)
  { id: 'API-SQLITE-ALL', name: 'API Full Test Suite (SQLite)', cmd: 'npm', args: ['test'], cwd: apiDir, dbEngine: 'sqlite', timeoutMs: 240000 },
  // PostgreSQL 18.6 Isolated Suites (ALL 5!)
  { id: 'API-PG18-P9002', name: 'P9-002 E-Invoice Webhooks on PostgreSQL 18.6', cmd: process.execPath, args: ['--test', 'tests/phase9-p9002-einvoice-webhooks.test.mjs'], cwd: apiDir, dbEngine: 'postgres', env: { PHASE9_DB_MODE: 'postgres' }, timeoutMs: 180000 },
  { id: 'API-PG18-133', name: 'Accounting All 133 Matrix on PostgreSQL 18.6', cmd: process.execPath, args: ['--test', 'tests/accounting-all-133-matrix.test.mjs'], cwd: apiDir, dbEngine: 'postgres', env: { PHASE5_DB_MODE: 'postgres' }, timeoutMs: 180000 },
  { id: 'API-PG18-P7', name: 'Phase 7 22 Priority + 6 E2E on PostgreSQL 18.6', cmd: process.execPath, args: ['--test', 'tests/phase7-accounting-22-priority-and-e2e.test.mjs'], cwd: apiDir, dbEngine: 'postgres', env: { PHASE7_DB_MODE: 'postgres' }, timeoutMs: 180000 },
  { id: 'API-PG18-P6-SSE', name: 'Phase 6 Vico SSE E2E on PostgreSQL 18.6', cmd: process.execPath, args: ['--test', 'tests/vico-sse-e2e.test.mjs'], cwd: apiDir, dbEngine: 'postgres', env: { PHASE6_DB_MODE: 'postgres' }, timeoutMs: 180000 },
  { id: 'API-PG18-P8-50K', name: 'Phase 8 Vico 7 Acceptance + 50k Bench on PostgreSQL 18.6', cmd: process.execPath, args: ['--test', 'tests/phase8-vico-7-acceptance-and-bench.test.mjs'], cwd: apiDir, dbEngine: 'postgres', env: { PHASE8_DB_MODE: 'postgres', PHASE8_RUN_50K: 'true' }, timeoutMs: 240000 },
  // Web Static + Unit + Build
  { id: 'WEB-TYPECHECK', name: 'Web TypeScript Typecheck (tsc --noEmit)', cmd: 'npm', args: ['run', 'typecheck'], cwd: webDir, dbEngine: 'none', timeoutMs: 120000 },
  { id: 'WEB-UNIT-ALL', name: 'Web Unit & AST Guardrails Suite', cmd: 'npm', args: ['test'], cwd: webDir, dbEngine: 'none', timeoutMs: 120000 },
  { id: 'WEB-BUILD', name: 'Web Production Vite Build', cmd: 'npm', args: ['run', 'build'], cwd: webDir, dbEngine: 'none', timeoutMs: 180000 },
  // Chromium E2E Suites (including 3x repeatability of critical P9-001!)
  { id: 'E2E-P9001-RUN1', name: 'P9-001 Asset Draft Modal & PG18 E2E (Run 1/3)', cmd: process.execPath, args: ['tests/phase9-p9001-asset-draft.e2e.mjs'], cwd: webDir, dbEngine: 'postgres', timeoutMs: 180000 },
  { id: 'E2E-P9001-RUN2', name: 'P9-001 Asset Draft Modal & PG18 E2E (Run 2/3)', cmd: process.execPath, args: ['tests/phase9-p9001-asset-draft.e2e.mjs'], cwd: webDir, dbEngine: 'postgres', timeoutMs: 180000 },
  { id: 'E2E-P9001-RUN3', name: 'P9-001 Asset Draft Modal & PG18 E2E (Run 3/3)', cmd: process.execPath, args: ['tests/phase9-p9001-asset-draft.e2e.mjs'], cwd: webDir, dbEngine: 'postgres', timeoutMs: 180000 },
  { id: 'E2E-P9003', name: 'P9-003 Responsive 320-1440px, 200% Zoom & A11y E2E', cmd: process.execPath, args: ['tests/phase9-p9003-responsive.e2e.mjs'], cwd: webDir, dbEngine: 'sqlite', timeoutMs: 180000 },
  { id: 'E2E-P6-VICO', name: 'Phase 6 Vico Browser E2E (Hardened)', cmd: process.execPath, args: ['tests/phase6-vico-browser-e2e.mjs'], cwd: webDir, dbEngine: 'sqlite', timeoutMs: 180000 },
  { id: 'E2E-P5-PG-PLUS', name: 'Phase 5 PostgreSQL 18.6 + Plus Button Dialogs E2E', cmd: process.execPath, args: ['tests/phase5-postgres-and-plus-e2e.mjs'], cwd: webDir, dbEngine: 'postgres', timeoutMs: 240000 },
  { id: 'E2E-P2-ALL', name: 'Phase 2 Full Browser Flows + Route Crawl (--mode=all)', cmd: process.execPath, args: ['tests/phase2-browser-e2e.mjs', '--mode=all'], cwd: webDir, dbEngine: 'sqlite', timeoutMs: 360000 },
];

const onlyApi = process.argv.includes('--rerun-api');
const summaryPath = path.join(repoRoot, 'docs/phase9/run-summary.json');
const currentHead = gitRev();
let priorSuitesById = new Map();
if (onlyApi && existsSync(summaryPath)) {
  const prev = JSON.parse(readFileSync(summaryPath, 'utf8'));
  for (const ps of prev.suites || []) priorSuitesById.set(ps.id, ps);
}

const results = [];
for (const s of suites) {
  if (onlyApi && !s.id.startsWith('API-') && priorSuitesById.has(s.id)) {
    results.push({ ...priorSuitesById.get(s.id), verifiedOnCommit: priorSuitesById.get(s.id).verifiedOnCommit || 'eda281a' });
  } else {
    results.push({ ...runSuite(s), verifiedOnCommit: currentHead });
  }
}

const summary = {
  generatedAt: new Date().toISOString(),
  branch: 'phase9-audit-and-fixes',
  commit: gitRev(),
  hardware: {
    cpus: os.cpus().length,
    cpuModel: os.cpus()[0]?.model || 'unknown',
    ramGiB: Number((os.totalmem() / (1024 ** 3)).toFixed(1)),
    nodeVersion: process.version,
  },
  browsers: {
    chromium: 'Google Chrome via Puppeteer (executed)',
    firefox: 'CHƯA CHẠY (Puppeteer Firefox driver not bundled; Chromium covered all desktop/mobile/zoom/a11y flows)',
    webkit: 'CHƯA CHẠY (Linux host without Playwright WebKit)',
  },
  totals: {
    suitesTotal: results.length,
    suitesPassed: results.filter((r) => r.status === 'ĐẠT').length,
    suitesFailed: results.filter((r) => r.status === 'LỖI').length,
    suitesBlocked: 0,
    casesTotal: results.reduce((s, r) => s + r.runCount, 0),
    casesPassed: results.reduce((s, r) => s + r.passed, 0),
    casesFailed: results.reduce((s, r) => s + r.failed, 0),
    casesSkipped: results.reduce((s, r) => s + r.skipped, 0),
  },
  suites: results,
};

mkdirSync(path.join(repoRoot, 'docs/phase9'), { recursive: true });
writeFileSync(path.join(repoRoot, 'docs/phase9/run-summary.json'), JSON.stringify(summary, null, 2));
console.log('\n=== FINAL RUN SUMMARY ===');
console.log(JSON.stringify(summary.totals, null, 2));
if (summary.totals.suitesFailed > 0) {
  process.exit(1);
}
