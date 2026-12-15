# Phase 24B Baseline Forensics (Tai commit 573c160)

Bao cao nay duoc sinh tu dong bang cach phan tich truc tiep cac tep goc tai commit `573c1603dff062032b2402496de03e46a707e451` (khong sao chep so lieu cu).

## 1. Phan tich `docs/phase15-24/browser-cases.jsonl` (Do lai truc tiep)

- Tong so dong trong `browser-cases.jsonl`: **288**
  - Mo trang `ROUTE-01..65` (chi kiem tra load route, khong thao tac nghiep vu): **260** dong (130 SQLite + 130 PostgreSQL)
  - Kiem tra khung nhin responsive (`BR-P24-VP-*`): **10** dong
  - Ca tuong tac / khac ngoai `ROUTE-*` va `VP-*`: **18** dong
- Phan bo viewport cua cac ca ngoai `ROUTE-*`: `{"1440x900":18}`
  - **Phat hien loi:** So ca nghiep vu ngoai `ROUTE-*` o mobile `390x844` la **0**!
- Cac commit SHA xuat hien trong `browser-cases.jsonl`: `{"dae1b5e":288}`
  - **Phat hien loi:** Toan bo 288 dong va `results.json` mang SHA `dae1b5e`, trong khi `573c160` co thay doi ma nguon thuc te (`legacy/web/src/os/osApps.ts` + 3 script Phase 24) duoc commit sau SHA do!

### Git diff giua `dae1b5e` va `573c160`:
```text
docs/phase15-24/browser-cases.jsonl                |  288 ++++
 docs/phase15-24/browser-summary-postgres.json      | 1448 ++++++++++++++++++++
 docs/phase15-24/browser-summary-sqlite.json        | 1448 ++++++++++++++++++++
 docs/phase15-24/defects.csv                        |    3 +-
 docs/phase15-24/finance-133.csv                    |  134 ++
 docs/phase15-24/handover.md                        |  110 ++
 docs/phase15-24/migration-and-rollback.md          |   43 +
 docs/phase15-24/performance.md                     |   33 +
 docs/phase15-24/progress.md                        |   29 +-
 docs/phase15-24/requirements.csv                   |   29 +-
 docs/phase15-24/restore.md                         |   43 +
 docs/phase15-24/results.json                       |  246 ++++
 docs/phase15-24/routes-65.csv                      |   66 +
 .../screenshots/p15-invoice-75-postgres.png        |  Bin 0 -> 236963 bytes
 .../screenshots/p15-invoice-75-sqlite.png          |  Bin 0 -> 244910 bytes
 docs/phase15-24/screenshots/p16-shops-postgres.png |  Bin 0 -> 139511 bytes
 docs/phase15-24/screenshots/p16-shops-sqlite.png   |  Bin 0 -> 140018 bytes
 .../screenshots/p19-payroll-postgres.png           |  Bin 0 -> 154451 bytes
 docs/phase15-24/screenshots/p19-payroll-sqlite.png |  Bin 0 -> 154489 bytes
 .../screenshots/p20-vico-chat-postgres.png         |  Bin 0 -> 248905 bytes
 .../screenshots/p20-vico-chat-sqlite.png           |  Bin 0 -> 248937 bytes
 .../screenshots/p22-employee-rbac-postgres.png     |  Bin 0 -> 37304 bytes
 .../screenshots/p22-employee-rbac-sqlite.png       |  Bin 0 -> 37304 bytes
 .../screenshots/p22-overview-postgres.png          |  Bin 0 -> 167556 bytes
 .../phase15-24/screenshots/p22-overview-sqlite.png |  Bin 0 -> 167141 bytes
 legacy/api/tests/phase24-browser-suite.mjs         | 1079 +++++++++++++++
 legacy/api/tests/phase24-build-deliverables.mjs    |  421 ++++++
 legacy/api/tests/phase24-evidence-validator.mjs    |  275 ++++
 legacy/web/src/os/osApps.ts                        |    4 +-
 29 files changed, 5668 insertions(+), 31 deletions(-)
```

## 2. Phan tich gan sai `operationId` (Misattribution)

Phat hien **20** dong trong `browser-cases.jsonl` gan sai ma nghiep vu ke toan cho ca ha tang / ca khac nghiep vu:

- BR-P24-VP-320x568-sqlite: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-VP-360x740-sqlite: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-VP-768x1024-sqlite: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-VP-1366x768-sqlite: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-VP-1920x1080-sqlite: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P17-VICO-SAFE-sqlite: Vico RAM prompt incorrectly tagged as OP-048 (Trich truoc chi phi)
- BR-P22-OVERVIEWS-sqlite: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-MODAL-30X-sqlite: Modal 30x stress test incorrectly tagged as OP-031 (Thu tien mat)
- BR-P24-WEBOS-OVERVIEW-sqlite: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-NEGATIVE-CONTROL-sqlite: Harness negative control incorrectly tagged as OP-084 (Kiem tra cuoi ky)
- BR-P24-VP-320x568-postgres: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-VP-360x740-postgres: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-VP-768x1024-postgres: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-VP-1366x768-postgres: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-VP-1920x1080-postgres: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P17-VICO-SAFE-postgres: Vico RAM prompt incorrectly tagged as OP-048 (Trich truoc chi phi)
- BR-P22-OVERVIEWS-postgres: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-MODAL-30X-postgres: Modal 30x stress test incorrectly tagged as OP-031 (Thu tien mat)
- BR-P24-WEBOS-OVERVIEW-postgres: Overview/viewport check incorrectly tagged as OP-086 (Ket chuyen)
- BR-P24-NEGATIVE-CONTROL-postgres: Harness negative control incorrectly tagged as OP-084 (Kiem tra cuoi ky)

## 3. Phan tich `legacy/api/tests/phase24-build-deliverables.mjs` va `finance-133.csv`

- So lan ghi cung chuoi `'DAT'` trong doan sinh `finance-133.csv` (dong 131-171): **4** (gan cung `sqlite_status='DAT'`, `postgres_status='DAT'`, `browser_route_status='DAT'` thay vi doc tu ket qua tung nghiep vu).
- Co fallback chung ve `/admin/finance/general/other` / `finance_general_ledger`: **true**
- Trong `finance-133.csv` (133 dong):
  - So dong gan `browser_deep_interactive = DAT` (tu danh sach co dinh `DEEP_INTERACTIVE_BROWSER_OPS`): **11**
  - So dong `CHUA_CHAY_RIENG_UI`: **122**
- Trong `results.json`: **13/15** suite duoc ghi cung tong so va thoi luong trong `phase24-build-deliverables.mjs` thay vi phan tich tu nhat ky chay may truc tiep:
  - legacy-web-typecheck-unit-build, enterprise-guardrails, accounting-133-and-22-priority-and-phase2, phase8-vico-and-phase9-and-phase10-api, phase10-core-6-suites-sqlite, phase12-hr-gateway-cms, phase15-17-core-sqlite, phase15-17-core-postgres18, phase19-payroll-two-tranche-sqlite, phase19-payroll-two-tranche-postgres18, phase10-overviews-postgres18, hr-real-chromium-3-suites, phase14-softhsm-xmldsig-token-e2e

## 4. Bo kiem thu HR rieng (Doc lai de khong bo sot bang chung)

- `legacy/api/tests/payroll-ledger-browser.mjs`: Kiem tra tinh luong va hach toan luong tren SQLite (1440x1000), chua chay PostgreSQL 18.6 va chua chay mobile 390x844, chua sinh JSONL chuan Phase 24B.
- `legacy/api/tests/recruitment-browser.mjs`: Kiem tra tuyen dung va cong khai tren SQLite (1440x1000), chua chay PostgreSQL 18.6 va chua chay mobile 390x844.
- `legacy/api/tests/phase12-hr-browser.mjs`: Kiem tra Vico -> HrWorkspace -> BHXH CMS -> Bang luong -> Kho CV PDF tren SQLite (1440x1000), chua chay PostgreSQL 18.6 va chua chay mobile 390x844.

## 5. Lo hong cua Validator cu (`phase24-evidence-validator.mjs`)

Da viet bo test am `legacy/api/tests/phase24b-old-validator-gaps.test.mjs` chung minh validator cu bo lot 5 nhom gian lan / sai sot nghiem trong:
1. Bo lot thieu to hop Cartesian `133 x 2 DB x 2 viewport = 532 o`.
2. Bo lot gan sai `operationId` (vi du: trao `OP-048` cho `OP-059` hoac gan ca modal/Vico cho `OP-031`/`OP-048`).
3. Bo lot dung luot chi mo trang (`ROUTE-*`) lam bang chung nghiep vu.
4. Bo lot thay doi so tien ky vong/thuc te (doi `4.000.000` thanh `5.000.000`).
5. Bo lot SHA cu (`dae1b5e` khac HEAD `573c160`) ma khong bao loi.

## 6. Hash Lockfile va Runner tai moc Baseline

- `legacy/api/package-lock.json`: `4d812194752ab8aa6f259bcfade5af6ff0cd1881805ca68cb6c2de4580818d5d`
- `legacy/web/package-lock.json`: `96ba6835064ec206363ab5ac3a96fc589b53b932a179eddf64676f2ff160c2b4`
- `legacy/api/tests/phase24-evidence-validator.mjs`: `f96bf9b1c3b4529b7b06d4cebf2edaf345fcdf9b9d150010b8ff7030c50ceb76`
