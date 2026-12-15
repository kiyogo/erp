# Quy trinh Migration va Rollback (Phase 15-24)

## 1. Pham vi thay doi Schema va Migration Idempotent

Toan bo thay doi luoc do (schema) cua nhanh `phase15-24-kiyovn-integration` duoc thiet ke **chi bo sung (additive) va idempotent** trong `legacy/api/db.mjs`, tuong thich dong thoi **SQLite** va **PostgreSQL 18.6**:

| Bang / Tai nguyen | Thay doi Schema | Tuong thich du lieu cu | Kiem chung |
|---|---|---|---|
| `shop_sources` | Bo sung cot `effective_from TEXT`, `effective_to TEXT` bang lenh kiem tra cot truoc khi `ALTER TABLE` | Ban ghi cu de `NULL` duoc coi la con hieu luc khong gioi han ngay | `phase15-17-core.test.mjs` (SQLite + PG 18.6) |
| `document_links` | Giu nguyen luoc do chuan (`direction`, `exchange_rate`, `certainty`, `status`, `match_rule`, `note`, `confirmed_by`, `confirmed_at`), sua loi ten cot sai khi chi tra luong (`DEF-P19-001`) | Khong doi cau truc bang, khong xoa dong lien ket cu | `phase19-payroll-two-tranche.test.mjs` (SQLite + PG 18.6) |
| `tax_hub_einvoices` | Su dung dung `company_id`, `parent_einvoice_id` va lien ket `finance_general_ledger` qua `sourceReference`/`einvoiceId`/`voucherCode` | Du lieu hoa don cu tiep tuc hien thi day du | `phase15-17-core.test.mjs` (SQLite + PG 18.6) |
| `contextual_alerts` & `alert_exceptions` | Bo sung chan ngoai le loi cung `severity = blocker` va `NON_EXEMPTABLE_ALERT_CODES` (HTTP 409) | Ngoai le canh bao cu van hoat dong binh thuong | `phase15-17-core.test.mjs` + `phase10-alerts.test.mjs` |
| `overview_user_preferences` | Luu cau hinh ghim/an chi so theo `user_id` va `domain` | Khong anh huong du lieu nghiep vu | `phase10-overviews.test.mjs` (SQLite + PG 18.6) |

## 2. Kiem tra Idempotency (Chay Migration nhieu lan)

- Khi khoi dong `node legacy/api/index.mjs --seed-admin` va `node legacy/api/index.mjs` lan 1, lan 2, lan 3 tren cung mot DB (SQLite va PostgreSQL 18.6):
  - Khong nhan doi bang, khong nhan doi chi muc, khong tao trung ban ghi seed admin.
  - Khong mat du lieu da ghi nhan truoc do.
- Da duoc kiem chung tren ca SQLite va PostgreSQL 18.6 trong cac bo `phase2-data-platform.test.mjs`, `phase9-data-backup-restore-bench.test.mjs`, `phase15-17-core.test.mjs`, `phase19-payroll-two-tranche.test.mjs`.

## 3. Dieu kien Dung Khan Cap (Stop-the-Line Conditions)

Ngung trien khai va khong chuyen luong nguoi dung neu phat hien bat ky dieu kien nao sau day:

1. **Sai lech so du hoac mat can doi So Cai:** Tong No != Tong Co hoac so du dau ky / cuoi ky tai khoan tien (111, 112), cong no (131, 331), ton kho (156) khong khop giua truoc va sau nang cap.
2. **Sai quyen truy cap (RBAC / Co lap cong ty):** Tai khoan nhan vien (`USER`) truy cap duoc man hinh/API quan tri hoac du lieu cong ty A lo sang cong ty B.
3. **Mat ID hoac gay lien ket chung tu:** So luong ban ghi `tax_hub_einvoices`, `finance_cash_transactions`, `finance_documents`, `document_links`, `users`, `contracts` giam bat thuong hoac phat sinh tham chieu mo coi.
4. **Nhan doi but toan / chi tra trung:** Cung mot ky luong, hoa don hoac phieu thu chi sinh 2 but toan trung lap.
5. **Loi Migration PostgreSQL/SQLite:** Phat sinh loi DDL, `25P02 aborted transaction` hoac `42703 undefined column`.

## 4. Quy trinh Rollback va Bao toan Phat sinh Moi

**Tuyet doi khong thuc thi lenh xoa du lieu that hoac ghi de ban sao luu truoc khi chot phat sinh moi.**

1. **Buoc 1 - Chuyen che do chi doc / Tam dung ghi:** Dung dich vu API hoac bat che do bao tri de ngan giao dich moi phat sinh trong luc khoi phuc.
2. **Buoc 2 - Trich xuat giao dich phat sinh sau moc nang cap (Delta Capture):**
   - Truoc khi khoi phuc ban sao luu, xuat toan bo ban ghi moi tao sau thoi diem nang cap (`created_at >= <upgrade_timestamp>`) tu cac bang `finance_cash_transactions`, `tax_hub_einvoices`, `tax_hub_bank_transactions`, `finance_documents`, `document_links`, `collection_records`, `audit_events` ra tep JSON/CSV luu tru rieng de doi soat va nhap lai sau rollback.
3. **Buoc 3 - Khoi phuc ma nguon:** Chuyen nhanh/commit ve moc on dinh truoc do (`git checkout <previous_stable_tag>`), build lai `legacy/web/dist`.
4. **Buoc 4 - Khoi phuc DB (neu can):**
   - Do toan bo migration cua Phase 15-24 deu la bo sung cot nullable (`effective_from`, `effective_to`), ban ma nguon cu van doc duoc DB ma **khong can xoa cot** (zero-downtime backward compatible).
   - Chi khoi phuc ban dump DB truoc nang cap (da kiem tra checksum) khi xay ra sai lech du lieu nghiep vu; sau do doi chieu va bo sung lai danh sach phat sinh tu Buoc 2.
5. **Buoc 5 - Xac minh sau Rollback:** Kiem tra `/api/health`, so dem ban ghi tung bang chinh, tong No/Co So Cai va dang nhap thu quyen Admin/User truoc khi mo lai luong nguoi dung.
