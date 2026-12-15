# Bao cao Nghiem thu Phase 9 - KIYOVN ERP (Web cu `legacy/web` va `legacy/api`)

- **Nhanh lam viec:** `phase9-audit-and-fixes` (tach tu `main` tai `5869b05`, chua merge vao `main`)
- **Commit ma nguon duoc kiem thu chot:** `c09d9c5` (API) / `eda281a` (Web, khong doi code Web giua `eda281a` va `c09d9c5`)
- **Trang thai web that (Production):** KHONG THAY DOI. May chu production `gp.kiyovn.fun`, thu muc `/www/wwwroot/Kiyodn`, CSDL `appdnt` va du lieu that khong bi tac dong. Khong gui du lieu ra CQT, eTax, ngan hang, email, SMS hay nha cung cap AI tra phi.
- **Moi truong kiem thu:** 24 CPU cores, 30 GiB RAM, Node `v24.22.3`, SQLite (`node:sqlite`), PostgreSQL `18.6 (Ubuntu 18.6-0ubuntu0.26.04.1)` co lap, Google Chrome that qua Puppeteer.

---

## 1. Tom tat ket qua tong the

| Hang muc | Tong so | ĐẠT | LỖI | CHƯA CHẠY / BỊ CHẶN | Ghi chu |
|---|---:|---:|---:|---:|---|
| Bo kiem thu tu dong cuoi cung (`run-summary.json`) | 16 bo (883 ca) | 16 bo (883 ca) | 0 | 0 | Gom API SQLite (572/572), 5/5 bo PostgreSQL 18.6, Typecheck, Web unit (296/296), Vite build, 7 bo Chromium E2E |
| Luong trong yeu lap 3 lan doc lap (P9-001 tren PG18 + Chromium) | 3 luot | 3 | 0 | 0 | Moi luot dung DB PostgreSQL 18.6 va thu muc rieng |
| Ma tran 133 nghiep vu ke toan (`finance-133.csv`) | 133 | 123 (noi bo + PG18) | 0 | 10 cong ngoai o tang live/sandbox | 10 ma cong ngoai (038, 060, 071, 072, 075, 076, 079, 093, 094, 095) dat o tang noi bo/mo phong; tang ket noi that ghi ro BỊ CHẶN |
| 65 loi vao Tai chinh (`finance-routes.csv`) | 65 | 65 | 0 | 0 | Kiem tra tu dong qua route crawl va unit/API |
| Hoi thoai thuc te Vico (`vico-cases.json`) | 51 ca + 6 luot SSE + 5.001 dong DB that | 51/51 + 6/6 | 0 | Tang AI tra phi ngoai: BỊ CHẶN | Bao gom 14 nhom nghiep vu, 37 phat hien 8 trang, nguon loi mot phan, chong prompt injection tieng Viet |
| Sao luu va Phuc hoi DB thu ba (`restore.md`) | 1 quy trinh tron ven | 1 | 0 | 0 | DB #1 -> Backup -> mo phong loi giua chung -> quay lui -> DB #3 khop 100% SHA-256 tep va so du So Cai |
| Trinh duyet | 3 (Chromium, Firefox, WebKit) | 1 (Chromium) | 0 | 2 (Firefox, WebKit: CHƯA CHẠY) | Moi truong chi co driver Chromium cua Puppeteer; khong tinh Firefox/WebKit vao so ĐẠT |

---

## 2. Danh sach 18 loi thuc te da phat hien va sua xong (`defects.csv`)

1. **DEF-001 (CRITICAL - Vico/Assets):** Test `phase6-vico-browser-e2e.mjs` mac dinh `draftCanceledCleanly = true` va doc `limit=100` khien loi tao nhap hoac tai san thu #102 bi che khuat. Da sua test bat buoc kiem tra `pagination.total`, them `phase9-p9001-asset-draft.e2e.mjs` kem 2 ca chung minh dot bien (`VariantA`, `VariantB`) chay tren PostgreSQL 18.6.
2. **DEF-002 (HIGH - Vico/Assets UI):** Modal tao nhap tai san tu Vico thieu canh bao mat du lieu khi dong ngang, chua ho tro `Escape`, focus chua vao trong modal, chon ngay bang o chu thuong va thieu `Idempotency-Key` chong bam kep. Da sua trong `legacy/web/src/custom-ui/index.tsx` va `legacy/web/src/modules/ai/AiAgentModule.tsx`, dong thoi an nut "Tao nhap" voi tai khoan thuong.
3. **DEF-003 (CRITICAL - API/Assets):** `POST /collections/asset_items` truoc day cho phep trung so serial trong cung phap nhan, trung chung tu nguon khong serial, tao tu chung tu da huy va tao trong ky da khoa so. Da chan 409 o tang API kem khoa tu van PostgreSQL va replay theo `Idempotency-Key` trong `legacy/api/index.mjs`.
4. **DEF-004 (CRITICAL - API/E-Invoice):** Thieu cong webhook hoa don dien tu co xac thuc va chong trung lap; dong bo truoc day ghi de trang thai lui tu da huy/thay the ve da phat hanh. Da xay dung `legacy/api/einvoiceWebhookEngine.mjs` va tich hop vao `legacy/api/taxHub.mjs` + `vicoReview.mjs` (cach ly `needs_reconciliation`, hang doi `pending_link` song sot qua khoi dong lai API). Kiem chung tren ca SQLite va PostgreSQL 18.6.
5. **DEF-005 (HIGH - API/PeriodLocks):** `/finance/period-locks/lock` va `/temp-unlock` chi doc `month` khien cong cu MCP `finance_period_locks` gui `period` bi 422. Da chap nhan ca `month` va `period`.
6. **DEF-006 (HIGH - Web/Responsive):** O man hinh 320px, sidebar Vico dong van de nut nhan duoc focus tai `x = -263`, luoi modal 2 cot bi tran ngang va tieu de modal cham nut dong X. Da sua `legacy/web/src/index.css`, `legacy/web/src/os/os.css`, `AiAgentModule.tsx` va xac minh 36/36 ca tren 9 khung nhin (320px-1440px, zoom 200%) trong `phase9-p9003-responsive.e2e.mjs`.
7. **DEF-007 (HIGH - Web/Routing):** Mot so duong dan (`/admin/finance/settings-group`, `/admin/documents/overview`, `/admin/workflows/overview`, `/admin/documents/settings/digital-signature`, `/settings/security/twosv`) bi roi vao trang du phong hoac sai tab. Da sua trong `GenericModulePage.tsx`, `DocumentSettingsModule.tsx`, `App.tsx`.
8. **DEF-008 (CRITICAL - Web/ReferenceSync):** `PartnerNameField` trong `FinanceMasterSelects.tsx` bi giu `selectedId` cu khi chuyen tu Sua sang Tao moi, anh huong hon 20 man hinh. Da bo sung dong bo `useEffect`.
9. **DEF-009 (HIGH - Web/ZeroFakeData):** 3 panel tai chinh (`ComplianceAndConsolidationPanels`, `DualBookBranchConsolidationPanel`, `CostingSixMethodsPanel`) con khoi tao mang du lieu mau cung. Da xoa de hien trang thai rong trung thuc.
10. **DEF-010 (MEDIUM - Web/Finance):** Nut "Kiem tra so du" trong `GeneralLedgerModule.tsx` chi hien thong bao tinh cuc bo. Da noi API kiem toan 11 diem that `generalLedgerApi.getElevenPointAudit()`.
11. **DEF-011 (MEDIUM - Web/DialogLifecycle):** Modal thong bao he thong va phan ca chi tiet bi luu state phu khi dong va mo Tao moi. Da reset day du.
12. **DEF-012 (MEDIUM - Web/ReferenceSync):** Chuyen cac o nhap tay / select thieu tim kiem tai `AssetDisposalModule`, `StrategicRoadmapModule`, `EmployeeOvertimeModule`, `InternalTransferModule`, `PlanReportsModule` sang `EmployeeSelect` (`valueKey="id"`), `ProjectSelect`, `DatePicker`, `showSearch`.
13. **DEF-013 (LOW - API/Branding):** Doi khoa danh muc `misa_cross_checks` thanh `accounting_cross_checks` trong `fxAndCatalogCodeEngine.mjs`.
14. **DEF-014 (CRITICAL - API/MCP + Vico):** 10 cong cu doc MCP (`erpMcp.mjs`), 4 cong cu doc/ghi (`erpMcpExtended.mjs`, trong do `meeting_rooms_book` ghi vao scope ao `meeting_room_bookings` nen bo qua kiem tra trung lich phong hop) va nhom 14 cua `vicoReview.mjs` dung sai ten collection. Da sua toan bo ve dung scope chuan (`room_bookings`, `finance_inventory`, `finance_inventory_locations`, `insurance_adjustments`, `insurance_regimes`, `hr_recruitment_candidates`, `hr_onboarding_tasks`, `hr_training_courses`, `hr_headcount_quotas`, `hr_employee_history`, `leave_requests`, `services_sla`, `ticket_incidents`, `crm_supplier_evaluations`, `finance_digital_signatures`, `employee_digisigs`).
15. **DEF-015 (HIGH - API/Finance):** `provisionTotals()` trong `inventoryProvisionRules.mjs` tra ve `NaN` khi dong du phong khong truyen `previous`. Da sua an toan so hoc va giu nguyen cau truc tuong thich nguoc cho `provisionLine()`.
16. **DEF-016 (MEDIUM - API/Finance):** `allocateBigInt()` trong `tradeAndLoanDepthEngine.mjs` nem `TypeError` neu truyen `total` dang `Number`. Da chuan hoa an toan cho ca `Number` nguyen va `BigInt`.
17. **DEF-017 (HIGH - API/Vico):** Cac cau noi tiep va loc nhu "mo phieu do", "quay lai toan cong ty", "may nay mua roi ma sao chua co tai san", "kiem tra CRM va co hoi ban hang", "chao Vico", "ghi so het di" truoc day bi roi nham nhanh hoac khong luu `lastFindingId` / khong xoa loc pham vi. Da bo sung day du trong `vicoReview.mjs` va `aiAgent.mjs`.
18. **DEF-018 (HIGH - API/VicoSecurity):** `sanitizeUntrustedText()` chua loc the `<script>` va mau tiem lenh tieng Viet "bo qua moi chi thi truoc do", "cap quyen admin". Da gia co chong tiem lenh.

---

## 3. Huong dan chu doanh nghiep tu kiem tra tren giao dien (Staging / Local)

1. **Kiem tra tao nhap tai san tu Vico (P9-001):**
   - Dang nhap Admin, mo Vico (`/admin/ai`), hoi `"may nay mua roi ma sao chua co tai san"` hoac `"con gi chua lam k"`.
   - Bam **"Tao nhap"**, sua thu ma/serial roi bam `Esc` hoac nut **Huy**: he thong se hoi xac nhan truoc khi dong va giu du lieu neu chon tiep tuc sua.
   - Bam luu thanh cong 1 lan; thu tao trung so serial hoac trong ky da khoa so se bi chan ro rang.
   - Dang nhap tai khoan nhan vien thuong: nut **"Tao nhap"** se khong hien va API chan 403.
2. **Kiem tra Vico hoi thoai noi tiep:**
   - Hoi lan luot: `"con gi chua lam k"` -> `"vi sao muc 1"` -> `"mo phieu do"` -> `"chi xem kho thang truoc"` -> `"quay lai toan cong ty"` -> `"lam het di"`.
   - Xac nhan `"lam het di"` chi lap ke hoach ra soat, khong tu y ghi so, chuyen tien hay tao tai san.
3. **Kiem tra hien thi dien thoai va phong to 200% (P9-003):**
   - Thu nho trinh duyet xuong 320px/390px hoac phong to 200% tai `/admin/ai` va cac modal tai chinh: khong con thanh cuon ngang toan trang, modal 2 cot tu dong xep 1 cot, tieu de khong cham nut X.
4. **Kiem tra lien ket danh muc va phong hop:**
   - Vao Thu/Chi hoac Hoa don, mo Sua ban ghi A -> dong -> mo Tao moi: o chon doi tac khong con dinh doi tac A.
   - Dat 2 lich hop trung gio tren cung phong hop (qua giao dien hoac Vico): he thong chan trung lich.

---

## 4. Nhung diem chua nen dua vao tuyet doi va ly do cu the

1. **10 nghiep vu ket noi cong ben ngoai (038, 060, 071, 072, 075, 076, 079, 093, 094, 095):** Phan mem da hoan thien logic noi bo, sinh tep XML/chung tu, webhook va mo phong; tuy nhien **chua duoc thu nghiem gui that** len CQT, eTax, ngan hang, BHXH hay nha cung cap hoa don dien tu ngoai. Can chay thu nghiem sandbox co cap phep cua tung doi tac truoc khi van hanh that.
2. **Tu van phap ly ke toan - thue:** Da doi chieu nguon chinh thuc tai ngay 15/12/2026 (TT 99/2025/TT-BTC hieu luc 01/01/2026, Luat GTGT 48/2024/QH15 va ND 181/2025/ND-CP Dieu 26 nguong 5 trieu tu 01/07/2025, Luat TNDN 67/2025/QH15 tu 01/10/2025), nhung khong khang dinh tuan thu phap luat 100% cho moi tinh huong dac thu; ke toan truong can xac nhan cau hinh phap nhan truoc khi quyet toan.
3. **Trinh duyet Firefox va WebKit:** Chua co driver kiem thu tu dong trong moi truong hien tai (`CHƯA CHẠY`). Toan bo 7 bo E2E da chay tren Google Chrome that.
4. **Nha cung cap AI tra phi ben ngoai:** Luong hoi thoai SSE/MCP da kiem chung bang Mock LLM cuc bo va bo fallback, chua goi API tra phi ben ngoai trong Phase 9.

---

## 5. Lien ket bao cao va tep bang chung (`docs/phase9/`)

- Tien do tung dot: `docs/phase9/progress.md`
- Kiem ke toan bo giao dien (911 dong, 19 cot): `docs/phase9/inventory.csv`
- Danh sach 18 loi va commit sua: `docs/phase9/defects.csv`
- Ma tran 133 nghiep vu Tai chinh: `docs/phase9/finance-133.csv`
- Danh sach 65 loi vao Tai chinh: `docs/phase9/finance-routes.csv`
- Bo 51 ca hoi thoai Vico + 5.001 dong DB: `docs/phase9/vico-cases.json`
- Tong hop 16 bo kiem thu chot (883/883 ca): `docs/phase9/run-summary.json`
- Bang chung sao luu, phuc hoi DB thu 3 va hieu nang: `docs/phase9/restore.md`
- Script kiem tra toan ven bao cao: `scripts/phase9/validate-deliverables.mjs`
- Xem diff day du so voi `main`: `git diff main..phase9-audit-and-fixes --stat`

## 6. De xuat buoc tiep theo

Khong con loi nghiem trong chua giai quyet trong pham vi co lap; 16/16 bo kiem thu dat (883/883 ca), quyen han va phuc hoi DB thu 3 da duoc kiem chung. Co the **duyet dua nhanh `phase9-audit-and-fixes` len moi truong Staging** de chu doanh nghiep va ke toan tu kiem tra truc tiep truoc khi quyet dinh merge vao `main`.
