# Bao cao Ban giao Nghiem thu KIYOVN ERP (Phase 15-24)

**Nhanh phat trien co lap:** `phase15-24-kiyovn-integration`  
**Moi truong Production (`gp.kiyovn.fun` / `appdnt`):** Duoc giu nguyen ven 100%, chua merge vao `main`, chua trien khai production.  
**Co so du lieu da kiem thu doc lap:** `SQLite 3.54.1` va `PostgreSQL 18.6`  
**Trinh duyet that da kiem thu:** Google Chrome `158.0.8127.36` (Puppeteer headless, chay truc tiep tren ban build production `legacy/web/dist`)

---

## 1. Tom tat Ket qua Trung thuc (Khong che giau gioi han)

| Hang muc | Ket qua thuc te | Trang thai |
|---|---|---|
| Tong so ca kiem thu trong `results.json` | **676 DAT / 0 LOI / 1 BI_CHAN** (tong 677) | DAT CO DIEU KIEN |
| 65 tuyen Tai chinh (Appendix B) tren Chromium that | **65/65** Desktop 1440x900 va **65/65** Mobile 390x844 tren ca SQLite 3.54.1 va PostgreSQL 18.6 (**0 `pageerror`**, **0 HTTP 5xx**) | DAT |
| 133 nghiep vu ke toan (Appendix A) | **133/133** dat tang API + DB + hach toan + ma tran (`20/20` bo kiem thu); **11/133** co ca tuong tac UI chuyen sau rieng tren Chromium; **122/133** da xac minh mo tuyen UI Chromium + API/DB (ghi trung thuc `CHUA_CHAY_RIENG_UI` cho tuong tac tung nut rieng le) | DAT MOT PHAN (API+DB 133/133; UI chuyen sau 11/133) |
| Kiem ke giao dien AST (`inventory.csv`) | **1.567** muc (**219** tuyen menu + **1.348** truong bieu mau tren **203** tep `.tsx`) | DAT |
| Bo kiem thu Frontend (`tsc` + unit + `vite build`) | **0** loi TypeScript, **303/303** unit/UI test DAT, build production thanh cong (10.10 s) | DAT |
| Bo kiem thu Chromium HR (Luong + Tuyen dung + BHXH/CMS/CV PDF) | **3/3** bo DAT (`payroll-ledger-browser`, `recruitment-browser`, `phase12-hr-browser`) | DAT |
| Sao luu va phuc hoi sang DB thu 3 (`restore.md`) | Phuc hoi DB + tep dinh kem sang DB3 doc lap, khop 100% ID, tong tien va SHA-256 | DAT |
| Ky so CMS OpenSSL (`phase12-hr-gateway.test.mjs`) | **9/9** DAT | DAT |
| Ky so XMLDSig PKCS#11 voi SoftHSM (`phase14-token.e2e.mjs`) | Thieu goi he thong `softhsm2-util`, `libsofthsm2.so` va thu vien Python `pkcs11`/`signxml` tren may kiem thu | **BI_CHAN** |
| Kiem thu trinh duyet Firefox va WebKit | May chu kiem thu hien chi cai Google Chrome `158.0.8127.36` | **CHUA_CHAY** |
| Cong doi tac ben ngoai co bien nhan that (BHXH I-VAN, CQT/eTax, VietnamWorks/TopCV/CareerViet/LinkedIn/Indeed) | **0** cong ket noi that; toan bo o che do noi bo/mock va khoa nut gui that an toan | **BI_CHAN** (phu thuoc tai khoan & phap ly ben ngoai) |

---

## 2. Cac tinh nang da hoan thien va Huong dan Kiem thu Thu cong theo Menu

### 2.1. Hoa don dien tu hop nhat & Ca #75 (4.000 d)
- **Duong dan menu:** Tai chinh -> Hoa don -> Hoa don dien tu (`/admin/finance/e-invoice/list`) va Hoa don ke toan (`/admin/finance/invoices`).
- **Da xu ly:**
  - Loai bo gia dinh cung phi KISHOP khi tinh goi y thanh toan.
  - Mo rong truy van So Cai de lien ket day du theo `sourceReference`, `einvoiceId`, `voucherCode` va chuoi hoa don thay the `#25 -> #75`.
  - Bo sung loc theo `companyId`, `shopId`, `direction` va cap nhat tu dong qua SSE khong can tai lai trang.
- **Cach kiem thu nhanh:**
  1. Mo `/admin/finance/e-invoice/list`, tim hoa don `#75` (`4.000 d`, ma tham chieu `KIYO-KISHOP-XD394H5FB-TT1`).
  2. Xac minh nhan hien thi **Da ghi so cai** va **Chua xac dinh cach thanh toan** (khong bao sai "Chua ghi so").
  3. Bam nut **Xem lien ket** de kiem tra chuoi thay the `#25 -> #75` va but toan So Cai lien ket.
  4. Kiem tra hoa don thu nghiem phap nhan khac (`#875`, `COMP-B`) de dam bao he thong khong hardcode rieng so `#75`.

### 2.2. Cua hang va Nguon doanh thu (Kishop / KiyoMC)
- **Duong dan menu:** Tai chinh -> Tien va Ngan hang -> Cai dat tien -> tab **Cua hang va Nguon thu** (`/admin/finance/cash/settings`) va Thu, chi tien (`/admin/finance/cash/transactions`).
- **Da xu ly:**
  - Them cot hieu luc `effective_from` / `effective_to` cho bang `shop_sources` (migration idempotent SQLite + PostgreSQL 18.6).
  - Chan phieu thu chi dung shop ngung hoat dong (`SHOP_INACTIVE`), ngoai ngay hieu luc (`SHOP_OUT_OF_EFFECTIVE_RANGE`), sai quyen (`SHOP_FORBIDDEN`), hoac tong `allocations_json` khong khop 100% so tien phieu (`ALLOCATION_SUM_MISMATCH`, ke ca lech 1 d).
  - Chan xoa shop dang duoc tham chieu trong phieu thu chi hoac mang phan bo (`HTTP 409 SHOP_IN_USE`).
  - Loai bo giao dich chuyen tien noi bo khoi doanh thu `cashInVnd` cua tung shop.
  - Bo sung ham danh gia chenh lech phi san trung gian theo nguong cau hinh (mac dinh `1.000 d`: thu nghiem bien `999 / 1000 / 1001 d`), khong tu doan phi khi thieu sao ke.

### 2.3. Mua thiet bi / linh kien (RAM, SSD, PC) va Canh bao ngu canh
- **Duong dan menu:** Tai chinh -> Thu, chi tien (`/admin/finance/cash/transactions`) va Tro ly Vico (`/admin/ai`).
- **Da xu ly:**
  - Mo rong kiem tra 9 muc dich hop le khi mua linh kien/thiet bi va kiem tra chung tu goc (khong cho dung chung tu da huy hoac chi co dong sao ke ngan hang).
  - Chan hoan toan xin ngoai le bo qua cac loi cung `severity = blocker` va danh sach `NON_EXEMPTABLE_ALERT_CODES` (`UNBALANCED_GL`, `DUPLICATE_POSTING`, `OVER_ALLOCATION_BLOCKED`, `PERIOD_LOCKED`, `CROSS_COMPANY_FORBIDDEN`, `UNAUTHORIZED_ACCESS`, `DOUBLE_COUNT_BANK_CASH`) bang `HTTP 409 EXCEPTION_FORBIDDEN_FOR_HARD_ERROR`.
  - Khi hoi Vico *"Mua RAM roi con thieu gi"*, Vico chi de xuat / hoi xac nhan 1 buoc va **khong bao gio tu dong tao the tai san trong DB**.

### 2.4. Chi tra luong 2 dot & Tai khoan ngan hang chi luong
- **Duong dan menu:** Tai chinh -> Tien luong -> Bang luong va Chi tra (`/admin/finance/payroll/calculate`).
- **Da xu ly:**
  - Sua loi nghiem trong `HTTP 500` (`DEF-P19-001`) khi ghi lien ket `document_links` trong `POST /finance/payroll/:key/disburse`.
  - Xac minh chi tra luong thuc linh `10.000.000 d` qua 2 dot: dot 1 chi `4.000.000 d` -> trang thai **Chi tra mot phan**, dot 2 chi `6.000.000 d` -> trang thai **Da chi tra**; chi vuot `+1 d` bi chan `422`, trung ma tham chieu bi chan `409`.
  - Xac minh chi luong `950.000 d` tu tai khoan ngan hang chi dinh (`No TK 334 / Co TK 112`), chan tai khoan ngung hoat dong hoac khong du so du (`422`).

### 2.5. Tuyen dung, Kho CV PDF va Bao hiem xa hoi (BHXH)
- **Duong dan menu:** Nhan su -> Tuyen dung (`/admin/hr/recruitment`) va Bao hiem -> Tong quan bao hiem (`/admin/insurance/overview`).
- **Da xu ly:**
  - Nhan CV tu cong tuyen dung co xac thuc chu ky HMAC, xem truoc tep PDF bang canvas that (`pdfjs-dist`), canh bao trung ung vien (khong tu dong gop), chuyen ung vien da nhan viec sang ho so nhan vien 1 lan duy nhat.
  - Doi chieu BHXH (BHXH 25.5%, BHYT 4.5%, BHTN 2%, KPCD 2%), sua loi khong tu dong tai lai du lieu khi nhan su kien SSE (`DEF-P21-001`), kiem thu dau noi BHXH ky so CMS OpenSSL (`9/9` API + Chromium E2E).

### 2.6. Tro ly Vico & 10 Bang Tong quan + Cong nhan vien
- **Duong dan menu:** Bang dieu khien (`/admin/overview`), Tong quan Tai chinh (`/admin/finance/overview`), Nhan su (`/admin/hr/overview`), Tai san (`/admin/assets/overview`), CRM (`/admin/crm/overview`), Tro ly Vico (`/admin/ai`) va Cong nhan vien (`/employee/payslip`, `/employee/leaves`).
- **Da xu ly:**
  - Sua toan bo duong dan drilldown trong `overviewMetricsEngine.mjs` khop 100% voi `menuData.tsx` (`DEF-P22-001`).
  - Sua cong thuc tong tien (chi tinh phieu `Da hoan thanh`, loai chuyen noi bo), loai trung tai san giua `assets` va `asset_items`, dem so `employeeId` BHXH dang tham gia duy nhat.
  - Sua loi dieu huong sau Web OS (`DEF-P24-001`) cho `/admin/overview` va `/admin/tasks` trong `legacy/web/src/os/osApps.ts`.
  - Xac minh tren Chromium tai khoan nhan vien (`USER`) chi xem duoc phieu luong / don nghi cua minh va bi chan khoi `/admin/settings/system`.

---

## 3. Danh sach Loi da Phat hien va Xu ly (`defects.csv`)

Tong cong **11** van de da duoc ghi nhan trong `docs/phase15-24/defects.csv`:
- **10 loi da sua va kiem thu lai DAT:** `DEF-P15-001`, `DEF-P15-002`, `DEF-P15-003`, `DEF-P16-001`, `DEF-P17-001`, `DEF-P19-001` (critical 500 chi tra luong), `DEF-P20-001`, `DEF-P21-001` (SSE BHXH), `DEF-P22-001` (drilldown & cong thuc tong quan), `DEF-P24-001` (Web OS deep-link `/admin/overview` va `/admin/tasks`).
- **1 muc mo o trang thai BI_CHAN moi truong:** `DEF-P23-001` (`phase14-token.e2e.mjs` thieu SoftHSM2 + Python `pkcs11`/`signxml`).

---

## 4. Cac buoc Tiep theo de Hoan tat Truoc khi Merge `main`

1. **Kich hoat kiem thu XMLDSig SoftHSM (khoi thong `DEF-P23-001`):**
   - Cai dat tren may chu/CI: `sudo apt-get install -y softhsm2` va `pip install python-pkcs11 signxml cryptography`.
   - Chay `node legacy/api/tests/phase14-token.e2e.mjs` va cap nhat ket qua trong `results.json`.
2. **Mo rong kiem thu da trinh duyet (Firefox va WebKit):**
   - Cai Playwright browsers (`npx playwright install firefox webkit`) va chay cac luong trong yeu (`BR-P15-075`, `BR-P19-PAYROLL-UI`, `BR-P22-EMPLOYEE-RBAC`, `phase12-hr-browser`).
3. **Dau noi sandbox / production doi tac ngoai (khi co hop dong & chung thu that):**
   - Nap thong tin xac thuc sandbox chinh thuc cho I-VAN BHXH, CQT/eTax, SePay va cac cong tuyen dung; chay thu nhan bien nhan that truoc khi mo khoa nut gui that.
4. **Duyet Pull Request & Trien khai:**
   - Ra soat diff nhanh `phase15-24-kiyovn-integration` so voi `main`, sao luu DB production theo `docs/phase15-24/migration-and-rollback.md` va `docs/phase15-24/restore.md` truoc khi merge.

---

## 5. Danh muc Ho so Bang chung trong `docs/phase15-24/`

- `branch-integration.md`, `progress.md`, `requirements.csv`, `defects.csv`
- `parity.csv`, `inventory.csv` (1.567 muc AST), `relations.csv`, `rules.csv`, `dashboard-metrics.csv`
- `legal.csv`, `providers.csv`, `finance-133.csv` (133 nghiep vu), `routes-65.csv` (65 tuyen x 2 viewport x 2 DB)
- `browser-cases.jsonl` (288 ca Chromium that kem SHA-256), `browser-summary-sqlite.json`, `browser-summary-postgres.json`, `screenshots/*.png` (12 anh chup co lap da kiem hash)
- `results.json` (duoc kiem dinh boi `legacy/api/tests/phase24-evidence-validator.mjs` kem ca tu kiem thu am tinh)
- `migration-and-rollback.md`, `restore.md`, `performance.md`, `handover.md`
