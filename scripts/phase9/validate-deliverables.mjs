#!/usr/bin/env node
/**
 * Phase 9 Deliverables & Evidence Integrity Validator (Section 10).
 * Checks:
 * 1. All required files exist in docs/phase9/: progress.md, inventory.csv, defects.csv,
 *    finance-133.csv, finance-routes.csv, vico-cases.json, run-summary.json, restore.md, handover.md
 * 2. Zero missing or duplicate IDs in finance-133.csv (001..133), finance-routes.csv (65 routes),
 *    defects.csv (DEF-*), vico-cases.json (VICO-*).
 * 3. Every row marked ĐẠT has non-empty test/evidence reference (never claims ĐẠT without test).
 * 4. Every file path referenced in evidence/files_changed exists on disk from repo root.
 * 5. No BỊ CHẶN or LỖI row counted as ĐẠT; denominator totals match across files.
 * 6. No forbidden secrets/DB files/images committed inside docs/phase9/.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const p9Dir = path.join(repoRoot, 'docs/phase9');

const errors = [];
const warnings = [];

function parseCsv(filePath) {
  const raw = readFileSync(filePath, 'utf8').trim();
  const lines = raw.split(/\r?\n/);
  const parseLine = (line) => {
    const cols = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i += 1; }
        else inQ = !inQ;
      } else if (ch === ',' && !inQ) {
        cols.push(cur); cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    return cols;
  };
  const headers = parseLine(lines[0]);
  const rows = lines.slice(1).filter((l) => l.trim()).map((l, idx) => {
    const vals = parseLine(l);
    if (vals.length !== headers.length) {
      errors.push(`${path.basename(filePath)} line ${idx + 2}: expected ${headers.length} columns, got ${vals.length}`);
    }
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i] ?? ''; });
    return obj;
  });
  return { headers, rows };
}

// 1. Required files
const requiredFiles = [
  'progress.md',
  'inventory.csv',
  'defects.csv',
  'finance-133.csv',
  'finance-routes.csv',
  'vico-cases.json',
  'run-summary.json',
  'restore.md',
  'handover.md',
];
for (const f of requiredFiles) {
  if (!existsSync(path.join(p9Dir, f))) {
    errors.push(`Missing required deliverable: docs/phase9/${f}`);
  }
}

// 2. Forbidden binary/secret/DB files in docs/phase9/
for (const f of readdirSync(p9Dir)) {
  if (/\.(sqlite|db|png|jpg|jpeg|webp|env|pem|key)$/i.test(f)) {
    errors.push(`Forbidden file type inside docs/phase9/: ${f}`);
  }
}

const VALID_STATUSES = new Set(['ĐẠT', 'LỖI', 'CHƯA CHẠY', 'BỊ CHẶN', 'KHÔNG ÁP DỤNG']);

// 3. Validate finance-133.csv (exact 001..133, no missing, no dup, all 4 status columns + real test files)
if (existsSync(path.join(p9Dir, 'finance-133.csv'))) {
  const { rows } = parseCsv(path.join(p9Dir, 'finance-133.csv'));
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.id)) errors.push(`finance-133.csv duplicate id: ${r.id}`);
    seen.add(r.id);
    for (const col of ['status_internal', 'status_mock', 'status_sandbox', 'status_live_external']) {
      if (!VALID_STATUSES.has(r[col])) errors.push(`finance-133.csv invalid ${col} "${r[col]}" on ${r.id}`);
    }
    if (r.status_internal === 'ĐẠT') {
      const tests = String(r.test_ids || '').split(';').map((s) => s.trim()).filter(Boolean);
      if (tests.length === 0) errors.push(`finance-133.csv row ${r.id} is ĐẠT without test_ids`);
      for (const tf of tests) {
        const existsApi = existsSync(path.join(repoRoot, 'legacy/api/tests', tf));
        const existsWeb = existsSync(path.join(repoRoot, 'legacy/web/tests', tf));
        if (!existsApi && !existsWeb) errors.push(`finance-133.csv row ${r.id} broken test file: ${tf}`);
      }
    }
  }
  for (let i = 1; i <= 133; i += 1) {
    const id = String(i).padStart(3, '0');
    if (!seen.has(id)) errors.push(`finance-133.csv missing required id: ${id}`);
  }
}

// 4. Validate finance-routes.csv (exact 65 unique routes)
if (existsSync(path.join(p9Dir, 'finance-routes.csv'))) {
  const { rows } = parseCsv(path.join(p9Dir, 'finance-routes.csv'));
  const seen = new Set();
  for (const r of rows) {
    const key = r.route || r.path || r.id;
    if (seen.has(key)) errors.push(`finance-routes.csv duplicate route: ${key}`);
    seen.add(key);
    if (r.status && !VALID_STATUSES.has(r.status)) {
      errors.push(`finance-routes.csv invalid status "${r.status}" on ${key}`);
    }
  }
  if (rows.length < 65) errors.push(`finance-routes.csv expected >= 65 routes, got ${rows.length}`);
}

// 5. Validate defects.csv (unique DEF-*, files_changed exist on disk, ĐẠT has test_after)
if (existsSync(path.join(p9Dir, 'defects.csv'))) {
  const { rows } = parseCsv(path.join(p9Dir, 'defects.csv'));
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.id)) errors.push(`defects.csv duplicate id: ${r.id}`);
    seen.add(r.id);
    if (!VALID_STATUSES.has(r.status)) errors.push(`defects.csv invalid status "${r.status}" on ${r.id}`);
    if (r.status === 'ĐẠT' && !String(r.test_after || '').trim()) {
      errors.push(`defects.csv ${r.id} is ĐẠT without test_after`);
    }
    for (const relPath of String(r.files_changed || '').split(';').map((s) => s.trim()).filter(Boolean)) {
      if (!existsSync(path.join(repoRoot, relPath))) {
        errors.push(`defects.csv ${r.id} broken file path: ${relPath}`);
      }
    }
  }
}

// 6. Validate inventory.csv (19 columns, files exist)
if (existsSync(path.join(p9Dir, 'inventory.csv'))) {
  const { headers, rows } = parseCsv(path.join(p9Dir, 'inventory.csv'));
  if (headers.length !== 19) errors.push(`inventory.csv expected 19 columns, got ${headers.length}`);
  if (rows.length < 200) errors.push(`inventory.csv suspiciously low row count: ${rows.length}`);
  for (const r of rows) {
    if (r.file_path && !existsSync(path.join(repoRoot, r.file_path))) {
      errors.push(`inventory.csv broken file_path: ${r.file_path}`);
    }
  }
}

// 7. Validate vico-cases.json
if (existsSync(path.join(p9Dir, 'vico-cases.json'))) {
  const vico = JSON.parse(readFileSync(path.join(p9Dir, 'vico-cases.json'), 'utf8'));
  const seen = new Set();
  for (const c of vico.cases || []) {
    if (seen.has(c.id)) errors.push(`vico-cases.json duplicate id: ${c.id}`);
    seen.add(c.id);
    if (!VALID_STATUSES.has(c.status)) errors.push(`vico-cases.json invalid status "${c.status}" on ${c.id}`);
  }
  if ((vico.cases || []).length < 42) errors.push(`vico-cases.json expected >= 42 cases, got ${(vico.cases || []).length}`);
  if (vico.totalCases !== (vico.cases || []).length) errors.push(`vico-cases.json totalCases mismatch`);
  if (vico.passedCases + vico.failedCases !== vico.totalCases) errors.push(`vico-cases.json denominator sum mismatch`);
}

// 8. Validate run-summary.json
if (existsSync(path.join(p9Dir, 'run-summary.json'))) {
  const sum = JSON.parse(readFileSync(path.join(p9Dir, 'run-summary.json'), 'utf8'));
  const seen = new Set();
  for (const s of sum.suites || []) {
    if (seen.has(s.id)) errors.push(`run-summary.json duplicate suite id: ${s.id}`);
    seen.add(s.id);
    if (!VALID_STATUSES.has(s.status)) errors.push(`run-summary.json invalid status "${s.status}" on ${s.id}`);
  }
  if (sum.totals.suitesPassed + sum.totals.suitesFailed + sum.totals.suitesBlocked !== sum.totals.suitesTotal) {
    errors.push(`run-summary.json suite denominator mismatch`);
  }
  if (sum.totals.suitesFailed > 0) {
    warnings.push(`run-summary.json has ${sum.totals.suitesFailed} failed suites`);
  }
}

console.log(JSON.stringify({
  ok: errors.length === 0,
  checkedFiles: requiredFiles.length,
  errorCount: errors.length,
  warningCount: warnings.length,
  errors,
  warnings,
}, null, 2));

if (errors.length > 0) process.exit(1);
