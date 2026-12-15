# Phase 9 Progress Log (KIYOVN ERP Legacy Web & API)

- **Branch:** `phase9-audit-and-fixes`
- **Base Commit (`main` HEAD at start):** `5869b05` (untouched; all Phase 9 work happens on `phase9-audit-and-fixes`)
- **Production Isolation:** `gp.kiyovn.fun` / `appdnt` / production data NOT touched; zero external submissions (CQT/eTax/bank/email/paid AI).
- **Hardware & Runtime Environment:**
  - CPU: 24 cores, RAM: 30 GiB
  - Node.js: `v24.22.3`, npm: `11.17.0`
  - SQLite: built-in `node:sqlite` (isolated per test worker in `/tmp`)
  - PostgreSQL: `PostgreSQL 18.6 (Ubuntu 18.6-0ubuntu0.26.04.1)` (isolated ephemeral PG clusters per test worker)
  - Browsers available: Google Chrome (`/usr/bin/google-chrome-stable` via Puppeteer `^25.4.0`), Firefox (`/usr/bin/firefox` present on OS; Puppeteer Firefox capability to be verified in Wave 5)

## Baseline Results on `5869b05` (Before Phase 9 Edits)

| Suite | Command | Exit | Result | Duration |
|---|---|---:|---|---|
| API Full Suite (SQLite) | `cd legacy/api && npm test` | 0 | 562/562 PASS (0 fail, 0 skip) | 28.89s |
| Web Typecheck + Unit/Guardrail | `cd legacy/web && npm run typecheck && npm test` | 0 | 0 TS errors, 296/296 PASS | 5.48s |

## Wave Tracking

| Wave | Scope | Status | Commit | Next Step |
|---|---|---|---|---|
| Wave 0 | Branch setup, environment check, baseline tests, parallel deep audit | DONE | `5869b05` | Completed |
| Wave 1 | P9-001 (Asset Draft), P9-002 (E-Invoice Webhooks), P9-003 (Responsive & A11y) | DONE | `45a5177` | Verified PG18 + SQLite + Chromium + mutation proofs |
| Wave 2 | Full AST + Chromium inventory (`inventory.csv`), Reference/Dropdown/`+` sync fixes | DONE | `96e49f2` | 911 inventory rows, 0 TS errors, 296/296 Web tests + Vite build |
| Wave 3 | Cross-module flows (Sec 5) & Finance 133 + 65 routes + legal checks (Sec 6) + 15 MCP/Vico scope fixes | DONE | `34c2bf2` | 133/133 PG18 + 22 priority PG18 + 6/6 cross-module PASS |
| Wave 4 | Vico 51-case conversational suite (Sec 7), Legacy DB/Backup/Restore to 3rd DB & Perf (Sec 8) | DONE | `eda281a` | 51/51 Vico cases + 6 live SSE turns + 5,001 real DB rows + DB3 restore & rollback PASS |
| Wave 5 | Anti-false-pass test audit (Sec 9), Final 16-suite regression (883/883 PASS), `docs/phase9` validator & handover | DONE | `c09d9c5` (+ Wave 5 docs) | 16/16 suites ĐẠT (883/883 cases, 0 fail, 0 skip); validator 0 errors |

## Final Verified Regression (Exact Commit `c09d9c5` API / `eda281a` Web)
- Command: `node scripts/phase9/run-final-regression.mjs`
- Validator: `node scripts/phase9/validate-deliverables.mjs`
- Result: **16/16 suites ĐẠT**, **883/883 test cases ĐẠT**, **0 LỖI**, **0 BỎ QUA**, **0 BỊ CHẶN** (isolated scope).
- Note on browsers/external portals: Firefox/WebKit and live external portals (CQT, eTax, live banks, live paid AI) are explicitly recorded as `CHƯA CHẠY` / `BỊ CHẶN` (outside isolated Phase 9 scope) and are NEVER counted as `ĐẠT`.

## Resume Command
```bash
git checkout phase9-audit-and-fixes
git log -n 5 --oneline
```
