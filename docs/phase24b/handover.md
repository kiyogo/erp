# Bao cao Ban giao Nghiem thu Phase 24B (KIYOVN ERP)

**Nhanh lam viec co lap (worktree rieng):** `phase24b-verified-workflows` (`/run/media/ngson/New Volume/source/dnwt-phase24b`)  
**SHA ma nguon duoc khoa truoc khi chay toan bo bo kiem thu:** `6b3fefa778a88778aaadd493745a6a471fb2089d` (`6b3fefa`)  
**Moi truong Production (`gp.kiyovn.fun` / `appdnt`) & nhanh `main`:** Giu nguyen ven 100%, chua merge `main`, chua trien khai production, khong cham du lieu/tien/cong that.  
**Ho so cu (`docs/phase15-24/`):** Giu nguyen, khong ghi de; toan bo bang chung moi nam trong `docs/phase24b/`.

---

## 1. Tai hien va Khac phuc Sai sot Bang chung cu (`docs/phase24b/baseline.md`)

Da tu dong phan tich lai tep goc tai commit `573c160` va chung minh bang bo test am `legacy/api/tests/phase24b-old-validator-gaps.test.mjs` (4/4 PASS):
- Phat hien 4 vi tri ghi cung `'DAT'`, fallback ve So Cai trong `phase24-build-deliverables.mjs`, 13/15 suite ghi cung so luong trong `results.json`.
- Phat hien 20 dong gan sai `operationId` (`BR-P17-VICO-SAFE` -> `OP-048`, `BR-P24-MODAL-30X` -> `OP-031`, `BR-P24-NEGATIVE-CONTROL` -> `OP-084`, `BR-P22-OVERVIEWS` -> `OP-086`) va **0** ca nghiep vu o mobile `390x844`.
- Phat hien lech SHA (`dae1b5e` vs `573c160`).
- Da thay the bang **Manifest doc lap** (`docs/phase24b/manifest.json`), **Validator tich Descartes 532 o** (`legacy/api/tests/phase24b-validator.mjs`, tu kiem thu 6 dot bien am tinh trong `phase24b-validator.test.mjs` 7/7 PASS) va **Bo dieu phoi chay that tu raw-logs** (`legacy/api/tests/phase24b-run-all-and-collect.mjs`).

---

## 2. Bang So lieu Nghiem thu Trung thuc tai SHA `6b3fefa`

> Luu y trung thuc: Day la bao cao nghiem thu **co dieu kien / mot phan**, KHONG tuyen bo "hoan tat toan bo 100%" vi con 1 loi flake (`DEF-P24B-002`), 1 hang muc `BI_CHAN` (`libsofthsm2.so`), 2 hang muc `CHUA_CHAY` (Firefox/WebKit) va 0 cong doi tac ngoai co bien nhan that.

| Chi so | Ket qua do truc tiep tu raw-logs & validator | Trang thai |
|---|---|---|
| So nghiep vu du 4/4 o Cartesian (`SQLite/PG 18.6 x 1440x900/390x844`) | **133 / 133** | DAT (tach do sau UI ben duoi) |
| Tong so o Cartesian hop le tren ma tran toi thieu | **532 / 532** (`validatorPassed = true`, `0` loi validator, SHA khop `6b3fefa`) | DAT |
| Trong do: o thao tac UI chuyen sau / ca doi chung rui ro cao (`highrisk`) | **44 / 532** o (11 nghiep vu: `OP-001, 031, 048, 055, 056, 057, 059, 071, 072, 084, 086` x 2 DB x 2 viewport, gom chi luong 2 dot 4M -> reload -> 6M + 950k tren UI that, 0 `pageErrors`) | DAT |
| Trong do: o mo be mat UI Chromium + nghiep vu API/DB truoc-sau + cong thuc doc lap (`matrix122`) | **488 / 532** o (122 nghiep vu con lai, gom 22 ca chuyen sau Phu luc C; ghi ro `uiInteractionDepth = ui_surface_and_domain_api_db` tren tung dong JSONL) | DAT (API/DB + UI surface; chua click form rieng tung o trong 122 ma) |
| Tong ket `docs/phase24b/results.json` (21 suite chay truc tiep tai `6b3fefa`) | **916 DAT / 1 LOI / 1 BI_CHAN / 2 CHUA_CHAY** (tong 920) | DAT CO DIEU KIEN |
| Tuy chon tuyen menu & phan loai truong (`field-classification.csv`) | **219** tuyen menu + **1.348** truong (343 reference dropdown, 209 ngay/ky, 148 so/tien, 125 lua chon, 442 van ban, 76 chi doc/tinh toan, 5 dong dong) | DAT (phan loai AST + kiem thu mau UI) |
| Dien tap `pg_dump` -> `pg_restore` DB3 PostgreSQL 18.6 (`restore-and-perf.md`) | **KHOP 100%** ID, `allocations_json`, 53 khoa ngoai, SHA-256 tep, ban sao hong bi tu choi, bat du `INSERT=1/UPDATE=1/DELETE=1`, `p50 = 11.76 ms`, `p95 = 29.88 ms`, 0 loi | DAT |
| Dien tap SQLite 3.54.1 `VACUUM INTO` DB3 & hieu nang 15 luot | `PRAGMA integrity_check = ok`, ban sao hong bi tu choi, `p50 = 3.97 ms`, `p95 = 38.66 ms`, 0 loi | DAT |
| Ky so CMS OpenSSL (`phase12-hr-gateway.test.mjs`) | **9 / 9 DAT** | DAT |
| Ky so XMLDSig Python (`signxml 5.4.0`) tren Chromium (`phase12-hr-browser.mjs`) | **LOI FLAKE (`DEF-P24B-002`)**: 1 luot FAIL trong orchestrator + 3 luot chay lai (2 PASS `Chữ ký XML hợp lệ`, 1 FAIL tai dong 133). Luu day du 4 raw-logs. | **LOI (FLAKY 2/4)** |
| SoftHSM2 PKCS#11 C library (`phase14-token.e2e.mjs`) | Thieu `/usr/lib/softhsm/libsofthsm2.so` tren may chu (khong co sudo khong mat khau) | **BI_CHAN** |
| Trinh duyet Firefox va WebKit | Chua cai dat tren may chu kiem thu (chi co Chrome `158.0.8127.36`) | **CHUA_CHAY** |
| Cong doi tac ngoai co bien nhan that (`providers.csv`) | **0** cong (toan bo `038, 060, 071, 072, 075, 076, 079, 093, 094, 095` o che do noi bo/mock, nut gui that bi khoa an toan) | **BI_CHAN** |

---

## 3. Loi San pham Thuc te da Phat hien & Sua trong Phase 24B (`docs/phase24b/defects.csv`)

1. **`DEF-P24B-001` (DA SUA - commit `f02fb91`):** Giao dien `legacy/web/src/modules/finance/PayrollModule.tsx` truoc day khong cho nhap so tien chi tung dot va khoa nut chi voi phieu trang thai `Chi tra mot phan`. Da bo sung o nhap `So tien chi dot nay`, hien thi `Da chi / Con lai`, mo khoa chi tiep dot 2 cho `Chi tra mot phan`, va xac minh bang thao tac Chromium that `OP-059` (4.000.000 d -> reload -> 6.000.000 d = 10.000.000 d, 2 `document_links`, lech +1d bi chan `422`, trung ma `409`, sai quyen `403`, ca `950.000 d` rieng) tren ca SQLite 3.54.1 va PostgreSQL 18.6 o ca Desktop 1440x900 va Mobile 390x844.
2. **`DEF-P24B-002` (MO - FLAKY 2/4):** `phase12-hr-browser.mjs` (XMLDSig) bi timeout khong on dinh tai dong 133 do `osStore.ts` bo qua `kiyovn_ui_mode='classic'` va modal trong Web OS co animation 220ms `k-modal-enter` lam lech click tuc thoi. Da luu toan bo 4 file log tho de xu ly triet de o dot tiep theo.
3. **`DEF-P24B-003` (DA SUA - commit `6b3fefa`):** Xoa bo ghi cung trang thai/tong suite cua Phase 24; toan bo `results.json` va 532 o JSONL duoc sinh truc tiep tu may chay tai dung SHA `6b3fefa`.
4. **`DEF-P24B-004` (BI_CHAN):** Thieu thu vien C `libsofthsm2.so` tren host (can `sudo apt-get install -y softhsm2`).
5. **`DEF-P24B-005` (CHUA_CHAY):** Thieu trinh duyet Firefox/WebKit cho Playwright.

---

## 4. Chu Doanh nghiep Co the Thu Ngay & Nhung gi Chua duoc Dung That

### Co the thu ngay tren ban `phase24b-verified-workflows`:
- **Chi tra luong nhieu dot (`/admin/finance/payroll/calculate`):** Lap phieu 10 trieu -> bam `Chi luong` -> nhap `4000000` -> tai lai trang xem `Con lai: 6.000.000 d` -> chi tiep `6000000` voi ma chung tu khac -> kiem tra `Da chi tra`, so du tai khoan ngan hang va Cong nhan vien.
- **Hoa don #75 vs #875 (`/admin/finance/e-invoice/list`):** Doi chieu rieng tung dong theo ID/phap nhan (`#75 = 4.000 d COMP-A`, `#875 = 12.500 d COMP-B`), bam `Xem lien ket` kiem tra chuoi thay the `#25 -> #75` va So Cai.
- **Thu chi tien mat, Trich truoc TK 335, Kiem tra 11 nhom, Ket chuyen 911 & 10 Bang tong quan:** Tat ca dung dung tai khoan chi tiet TT99 (`111, 511, 6421, 335, 331, 41111`), chan xoa truc tiep phieu da ghi so (`409`), chan ghi so trung ky da khoa (`409`).
- **Sao luu/phuc hoi PostgreSQL 18.6 (`pg_dump` -> `pg_restore` DB3) va SQLite (`VACUUM INTO`).**

### CHUA duoc dung cho giao dich that (con gioi han / chan):
- **Khong gui hoa don / to khai thue / ho so BHXH / lenh chuyen tien that ra CQT, eTax, I-VAN, ngan hang hoac trang tuyen dung ngoai** (0 cong doi tac co bien nhan that).
- **Chua xac nhan phap ly chinh thuc:** Bang `docs/phase24b/legal.csv` co URL van ban goc va test bien ngay hieu luc nhung **can ke toan truong / chuyen gia thue ra soat** (`expert_legal_review_required = true`).
- **Chua kiem thu USB Token / HSM vat ly va SoftHSM2 PKCS#11 C library (`DEF-P24B-004`).**

---

## 5. Lenh Tai tao Bang chung & Buoc Tiep theo

```bash
# Chay lai toan bo 21 suite, sinh results.json tu log tho va kiem dinh 532 o Cartesian
node legacy/api/tests/phase24b-run-all-and-collect.mjs

# Chay lai 6 tu kiem thu am tinh cua Validator moi
node --test legacy/api/tests/phase24b-validator.test.mjs

# Dien tap rieng PostgreSQL 18.6 pg_dump -> pg_restore DB3 + p50/p95
node legacy/api/tests/phase24b-pg-restore-and-perf.mjs
```

### Buoc tiep theo khuyen nghi truoc khi merge `main`:
1. Sua dut diem `DEF-P24B-002` (`osStore.ts` ho tro `kiyovn_ui_mode='classic'` va cho het animation 220ms cua Modal trong `phase12-hr-browser.mjs`), sau do chay lai 3/3 luot PASS lien tiep.
2. Cai `sudo apt-get install -y softhsm2` de chay `node legacy/api/tests/phase14-token.e2e.mjs` (mo khoa `DEF-P24B-004`).
3. Cai `npx playwright install firefox webkit` de chay cac luong trong yeu tren Firefox & WebKit (`DEF-P24B-005`).
4. Mo rong thao tac click form UI rieng cho tung ma trong 122 ma con lai neu can bao phu UI form 100%.
5. Chi merge `phase24b-verified-workflows` vao `main` sau khi chu repo xac nhan ro quyet dinh merge (vi yeu cau ban dau co ca dong `Chua merge main` va dong `dong bo toan bo len nhanh main`).
