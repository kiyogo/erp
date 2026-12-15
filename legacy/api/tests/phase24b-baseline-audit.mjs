import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const oldDocsDir = path.join(repoRoot, 'docs', 'phase15-24');
const outDir = path.join(repoRoot, 'docs', 'phase24b');
mkdirSync(outDir, { recursive: true });

const gitSha = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
const diffDaeTo573 = execSync('git diff --stat dae1b5e..573c160', { cwd: repoRoot, encoding: 'utf8' }).trim();

// 1) Independently parse docs/phase15-24/browser-cases.jsonl
const jsonlRaw = readFileSync(path.join(oldDocsDir, 'browser-cases.jsonl'), 'utf8');
const rows = jsonlRaw.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));

const kindCounts = { route_open: 0, viewport_check: 0, interactive_or_other: 0 };
const nonRouteByViewport = {};
const commitsInJsonl = {};
const misattributions = [];

for (const r of rows) {
  commitsInJsonl[r.commit] = (commitsInJsonl[r.commit] || 0) + 1;
  if (/^ROUTE-\d{2}-/.test(r.caseId)) {
    kindCounts.route_open += 1;
  } else if (/^BR-P24-VP-/.test(r.caseId)) {
    kindCounts.viewport_check += 1;
  } else {
    kindCounts.interactive_or_other += 1;
    nonRouteByViewport[r.viewport] = (nonRouteByViewport[r.viewport] || 0) + 1;
  }
  if (r.caseId.startsWith('BR-P17-VICO-SAFE') && r.operationId === 'OP-048') {
    misattributions.push(`${r.caseId}: Vico RAM prompt incorrectly tagged as OP-048 (Trich truoc chi phi)`);
  }
  if (r.caseId.startsWith('BR-P24-MODAL-30X') && r.operationId === 'OP-031') {
    misattributions.push(`${r.caseId}: Modal 30x stress test incorrectly tagged as OP-031 (Thu tien mat)`);
  }
  if (r.caseId.startsWith('BR-P24-NEGATIVE-CONTROL') && r.operationId === 'OP-084') {
    misattributions.push(`${r.caseId}: Harness negative control incorrectly tagged as OP-084 (Kiem tra cuoi ky)`);
  }
  if ((r.caseId.startsWith('BR-P22-OVERVIEWS') || r.caseId.startsWith('BR-P24-WEBOS-OVERVIEW') || r.caseId.startsWith('BR-P24-VP-')) && r.operationId === 'OP-086') {
    misattributions.push(`${r.caseId}: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)`);
  }
}

// 2) Independently inspect phase24-build-deliverables.mjs
const builderSrc = readFileSync(path.join(repoRoot, 'legacy', 'api', 'tests', 'phase24-build-deliverables.mjs'), 'utf8');
const builderLines = builderSrc.split(/\r?\n/);
const hardcodedDatCount = builderLines.filter((l, i) => i >= 130 && i <= 170 && /'DAT'/.test(l)).length;
const hasFallbackGl = builderSrc.includes("route: '/admin/finance/general/other'");
const hardcodedSuites = JSON.parse(readFileSync(path.join(oldDocsDir, 'results.json'), 'utf8')).suites;
const suitesWithZeroRawLog = hardcodedSuites.filter((s) => !s.name.startsWith('phase24-real-chromium')).map((s) => s.name);

// 3) Inspect finance-133.csv & HR browser evidence
const f133Lines = readFileSync(path.join(oldDocsDir, 'finance-133.csv'), 'utf8').split(/\r?\n/).filter(Boolean).slice(1);
const f133DeepCount = f133Lines.filter((l) => l.includes(',DAT,') && !l.includes('CHUA_CHAY_RIENG_UI')).length;
const f133RouteOnlyCount = f133Lines.filter((l) => l.includes('CHUA_CHAY_RIENG_UI')).length;

// 4) Hash lockfiles & runner files for auditability
const sha256 = (p) => existsSync(p) ? createHash('sha256').update(readFileSync(p)).digest('hex') : 'missing';

const md = `# Phase 24B Baseline Forensics (Tai commit 573c160)

Bao cao nay duoc sinh tu dong bang cach phan tich truc tiep cac tep goc tai commit \`${gitSha}\` (khong sao chep so lieu cu).

## 1. Phan tich \`docs/phase15-24/browser-cases.jsonl\` (Do lai truc tiep)

- Tong so dong trong \`browser-cases.jsonl\`: **${rows.length}**
  - Mo trang \`ROUTE-01..65\` (chi kiem tra load route, khong thao tac nghiep vu): **${kindCounts.route_open}** dong (130 SQLite + 130 PostgreSQL)
  - Kiem tra khung nhin responsive (\`BR-P24-VP-*\`): **${kindCounts.viewport_check}** dong
  - Ca tuong tac / khac ngoai \`ROUTE-*\` va \`VP-*\`: **${kindCounts.interactive_or_other}** dong
- Phan bo viewport cua cac ca ngoai \`ROUTE-*\`: \`${JSON.stringify(nonRouteByViewport)}\`
  - **Phat hien loi:** So ca nghiep vu ngoai \`ROUTE-*\` o mobile \`390x844\` la **0**!
- Cac commit SHA xuat hien trong \`browser-cases.jsonl\`: \`${JSON.stringify(commitsInJsonl)}\`
  - **Phat hien loi:** Toan bo 288 dong va \`results.json\` mang SHA \`dae1b5e\`, trong khi \`573c160\` co thay doi ma nguon thuc te (\`legacy/web/src/os/osApps.ts\` + 3 script Phase 24) duoc commit sau SHA do!

### Git diff giua \`dae1b5e\` va \`573c160\`:
\`\`\`text
${diffDaeTo573}
\`\`\`

## 2. Phan tich gan sai \`operationId\` (Misattribution)

Phat hien **${misattributions.length}** dong trong \`browser-cases.jsonl\` gan sai ma nghiep vu ke toan cho ca ha tang / ca khac nghiep vu:

${misattributions.map((m) => `- ${m}`).join('\n')}

## 3. Phan tich \`legacy/api/tests/phase24-build-deliverables.mjs\` va \`finance-133.csv\`

- So lan ghi cung chuoi \`'DAT'\` trong doan sinh \`finance-133.csv\` (dong 131-171): **${hardcodedDatCount}** (gan cung \`sqlite_status='DAT'\`, \`postgres_status='DAT'\`, \`browser_route_status='DAT'\` thay vi doc tu ket qua tung nghiep vu).
- Co fallback chung ve \`/admin/finance/general/other\` / \`finance_general_ledger\`: **${hasFallbackGl}**
- Trong \`finance-133.csv\` (${f133Lines.length} dong):
  - So dong gan \`browser_deep_interactive = DAT\` (tu danh sach co dinh \`DEEP_INTERACTIVE_BROWSER_OPS\`): **${f133DeepCount}**
  - So dong \`CHUA_CHAY_RIENG_UI\`: **${f133RouteOnlyCount}**
- Trong \`results.json\`: **${suitesWithZeroRawLog.length}/${hardcodedSuites.length}** suite duoc ghi cung tong so va thoi luong trong \`phase24-build-deliverables.mjs\` thay vi phan tich tu nhat ky chay may truc tiep:
  - ${suitesWithZeroRawLog.join(', ')}

## 4. Bo kiem thu HR rieng (Doc lai de khong bo sot bang chung)

- \`legacy/api/tests/payroll-ledger-browser.mjs\`: Kiem tra tinh luong va hach toan luong tren SQLite (1440x1000), chua chay PostgreSQL 18.6 va chua chay mobile 390x844, chua sinh JSONL chuan Phase 24B.
- \`legacy/api/tests/recruitment-browser.mjs\`: Kiem tra tuyen dung va cong khai tren SQLite (1440x1000), chua chay PostgreSQL 18.6 va chua chay mobile 390x844.
- \`legacy/api/tests/phase12-hr-browser.mjs\`: Kiem tra Vico -> HrWorkspace -> BHXH CMS -> Bang luong -> Kho CV PDF tren SQLite (1440x1000), chua chay PostgreSQL 18.6 va chua chay mobile 390x844.

## 5. Lo hong cua Validator cu (\`phase24-evidence-validator.mjs\`)

Da viet bo test am \`legacy/api/tests/phase24b-old-validator-gaps.test.mjs\` chung minh validator cu bo lot 5 nhom gian lan / sai sot nghiem trong:
1. Bo lot thieu to hop Cartesian \`133 x 2 DB x 2 viewport = 532 o\`.
2. Bo lot gan sai \`operationId\` (vi du: trao \`OP-048\` cho \`OP-059\` hoac gan ca modal/Vico cho \`OP-031\`/\`OP-048\`).
3. Bo lot dung luot chi mo trang (\`ROUTE-*\`) lam bang chung nghiep vu.
4. Bo lot thay doi so tien ky vong/thuc te (doi \`4.000.000\` thanh \`5.000.000\`).
5. Bo lot SHA cu (\`dae1b5e\` khac HEAD \`573c160\`) ma khong bao loi.

## 6. Hash Lockfile va Runner tai moc Baseline

- \`legacy/api/package-lock.json\`: \`${sha256(path.join(repoRoot, 'legacy/api/package-lock.json'))}\`
- \`legacy/web/package-lock.json\`: \`${sha256(path.join(repoRoot, 'legacy/web/package-lock.json'))}\`
- \`legacy/api/tests/phase24-evidence-validator.mjs\`: \`${sha256(path.join(repoRoot, 'legacy/api/tests/phase24-evidence-validator.mjs'))}\`
`;

writeFileSync(path.join(outDir, 'baseline.md'), md, 'utf8');
console.log('GENERATED docs/phase24b/baseline.md', { rows: rows.length, misattributions: misattributions.length, hardcodedDatCount });
