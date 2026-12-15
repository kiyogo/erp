# Bao cao Hieu nang va Do kiem Tai trong (Phase 15-24)

## 1. Moi truong Do kiem

- He dieu hanh: Linux (x86_64)
- Runtime API: Node.js v24.22.3
- Co so du lieu kiem thu:
  - SQLite native (`node:sqlite`, moi truong co lap)
  - PostgreSQL 18.6 (ephemeral cluster co lap qua `ephemeral-postgres.mjs`)
- Trinh duyet that: Google Chrome (`/usr/bin/google-chrome`, headless Puppeteer)
- Bundle giao dien: Production build `legacy/web/dist` (Vite 8.3.4)

## 2. Ket qua Benchmark Truy van Lon va Vico

| Bai do | Du lieu / Quy mo | Nguon lenh do | Ket qua thuc te |
|---|---|---|---|
| Benchmark 50.000 dong bao cao / truy van Vico | 50.000 ban ghi giao dich trong DB co lap | `node --test legacy/api/tests/phase8-vico-7-acceptance-and-bench.test.mjs` | **83 ms** (vuot xa nguong muc tieu < 2.000 ms) |
| Benchmark 5.001 giao dich sao luu & truy van | 5.001 ban ghi thu chi & phuc hoi DB3 | `node --test legacy/api/tests/phase9-data-backup-restore-bench.test.mjs` | **DAT** (tong thoi luong toan bo suite + phuc hoi + checksum ~1.2 s) |
| Bo ma tran 133 nghiep vu ke toan | 133 nghiep vu + 22 ca chuyen sau + 6 ca E2E xuyen phan he | `accounting-all-133-matrix` + `accounting-133-depth` + `phase7-accounting-22-priority-and-e2e` | **20/20 PASS** (~7.8 s tong cong) |
| Kiem tra dong thoi va phan tach cong ty (SQLite vs PG 18.6) | Phase 15-17 + Phase 19 (2-tranche payroll) + Phase 10 Overviews | `PHASE10_DB_MODE=sqlite` va `PHASE10_DB_MODE=postgres` | SQLite: ~2.0 s/suite; PostgreSQL 18.6 (gom khoi tao cluster + migrate): ~4.0 s/suite |
| Build Production Web (`tsc` + 303 tests + `vite build`) | 5.404 module frontend | `cd legacy/web && npm run typecheck && npm test && npm run build` | Unit tests: **5.96 s** (303/303 PASS); Production build: **10.42 s** |

## 3. Kiem tra Ro ri Bo nho va Modal 30 Lan Lien Tiep (Chromium That)

- Kich ban `BR-P24-MODAL-30X` trong `legacy/api/tests/phase24-browser-suite.mjs` thuc hien mo va dong hop thoai `Modal` **30 lan lien tiep** (click mo -> cho `.ant-modal-root` -> nhan `Escape` -> cho go khoi DOM) tren ca SQLite va PostgreSQL 18.6:
  - Kiem tra so lop phu ket lai (`stuckModals === 0`).
  - Kiem tra do lech so node DOM truoc va sau 30 chu ky (`nodeDelta < 250`, khong phinh cay DOM).
  - Xem ket qua do cu the tung luot trong `docs/phase15-24/browser-cases.jsonl` (`caseId: BR-P24-MODAL-30X-sqlite` va `BR-P24-MODAL-30X-postgres`).

## 4. Nguyen tac Toi uu An toan

- Khong giam gioi han truy van (`limit`), khong bo qua dong loi, khong dung chung cache giua cac cong ty/nguoi dung, khong an canh bao de tang toc.
- Ket noi SSE (`/api/domain-events/stream`) tu dong huy va dong stream sach khi nguoi dung roi trang hoac dong phien, tranh ro ri ket noi.
