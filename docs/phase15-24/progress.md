# Tien do Thuc hien KIYOVN ERP Phase 15-24

Nhanh lam viec co lap: `phase15-24-kiyovn-integration` (khong merge `main`, khong tac dong production `gp.kiyovn.fun` / `appdnt`).

| Giai doan | Noi dung chinh | Trang thai | Bang chung / Commit |
|---|---|---|---|
| Buoc 0 | Tich hop nhanh `96080ab` + `1298a6b`, giai quyet xung dot `InsuranceModule.tsx`, xac minh nen | DAT | Commit `c5315f6`; Web 303/303, HR Gateway 9/9, Guardrails 4/4, Phase 10 11/11 |
| Phase 15 | Hop nhat hoa don `#75` (`4.000 d`, `KIYO-KISHOP-XD394H5FB-TT1`), anti-hardcode `#875`, GL + chuoi thay the + SSE | DAT | Commit `457dbb9`; `phase15-17-core.test.mjs` (SQLite + PG 18.6) + `BR-P15-075` Chromium |
| Phase 16 | Danh muc Cua hang / Nguon thu (`KISHOP`, `KIYOMC`), hieu luc ngay, phan bo da shop, loai chuyen noi bo, bien 999/1000/1001 | DAT | Commit `457dbb9`; `phase15-17-core.test.mjs` (SQLite + PG 18.6) + `BR-P16-SHOP-UI` Chromium |
| Phase 17 | Canh bao ngu canh, chan ngoai le loi cung `blocker` (HTTP 409), kiem tra 9 muc dich mua thiet bi RAM/SSD/PC | DAT | Commit `457dbb9`; `phase15-17-core.test.mjs` (SQLite + PG 18.6) + `BR-P17-VICO-SAFE` Chromium |
| Phase 18 | Doi chieu 133 nghiep vu ke toan va 22 ca chuyen sau + 6 luong E2E xuyen phan he | DAT (API+DB+Ma tran; 11/133 co ca tuong tac UI rieng) | Commit `971ddeb`; 20/20 PASS (`accounting-all-133-matrix`, `accounting-133-depth`, `phase7-accounting-22-priority-and-e2e`) |
| Phase 19 | Sua loi 500 `POST /finance/payroll/:key/disburse` (`DEF-P19-001`), chi luong 2 dot (4M + 6M = 10M), 950k TK ngan hang | DAT | Commit `971ddeb`; `phase19-payroll-two-tranche.test.mjs` (SQLite + PG 18.6) + `BR-P19-PAYROLL-UI` Chromium |
| Phase 20 | Kiem thu Vico AI Agent (51 ca hoi thoai, 5 loi lich su S1.1-S1.5, benchmark 50.000 dong 83ms, an toan khong tu ghi) | DAT | Commit `971ddeb`; 31/31 PASS + `BR-P17-VICO-SAFE` Chromium |
| Phase 21 | Kiem ke AST toan bo giao dien (1.567 dong: 219 route + 1.348 truong / 203 file `.tsx`), sua SSE `reloadTick` BHXH (`DEF-P21-001`) | DAT | Commit `dae1b5e`; `inventory.csv`, `parity.csv`, `phase12-hr-browser.mjs` PASS |
| Phase 22 | Sua toan bo duong dan drilldown va cong thuc trong `overviewMetricsEngine.mjs` (`DEF-P22-001`), co lap Cong nhan vien | DAT | Commit `971ddeb` + `dae1b5e`; `phase10-overviews.test.mjs` + `BR-P22-OVERVIEWS` + `BR-P22-EMPLOYEE-RBAC` |
| Phase 23 | Doi chieu phap ly (`legal.csv`), doi tac (`providers.csv`), ky so CMS OpenSSL 9/9 PASS; SoftHSM XMLDSig ghi nhan `BI_CHAN` | DAT MOT PHAN (SoftHSM BI_CHAN) | Commit `dae1b5e`; `phase12-hr-gateway.test.mjs` 9/9 PASS; `phase14-token.e2e.mjs` `BI_CHAN` |
| Phase 24 | Kiem thu Chromium that (144 ca x 2 DB = 288/288 PASS: 65/65 tuyen Desktop & Mobile tren SQLite 3.54.1 & PG 18.6), sua `DEF-P24-001`, sinh `results.json` + validator + `handover.md` | DAT (Firefox/WebKit CHUA_CHAY; SoftHSM BI_CHAN) | `phase24-browser-suite.mjs` 288/288 PASS + `phase24-evidence-validator.mjs` PASS |
