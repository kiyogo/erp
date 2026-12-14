# Phase 9 - Bao cao Sao luu, Phuc hoi va Hieu nang (KIYOVN ERP)

- **Thoi diem thu nghiem:** 2026-12-14T19:47:17.237Z
- **Phan cung:** 24 CPU cores (Intel(R) Xeon(R) CPU E5-2676 v3 @ 2.40GHz), RAM 30.2 GiB, Node v24.22.3
- **Pham vi:** 100% DB co lap trong `/tmp`. Khong tac dong production (`gp.kiyovn.fun` / `appdnt`).

## 1. Tuong thich DB phien ban cu va Migration Idempotent

- Da mo phong DB cu co ban ghi thieu `companyId`, truong JSON cu (`legacyFlag: true`), ban ghi tham chieu mo coi (`LEG-ALLOC-ORPHAN`) va moc gio UTC lech ngay Viet Nam.
- Chay `node index.mjs --seed-admin` lan 1 va lan 2 lien tiep:
  - So bang: 48 -> 48 (khong nhan ban)
  - So nguoi dung: 1 -> 1 (khong nhan ban)
  - So ban ghi collection: 2 -> 2 (khong nhan ban, bao toan 100% truong cu)
- **Ket qua:** ĐẠT

## 2. Sao luu va Phuc hoi sang DB thu ba doc lap (DB #1 -> Backup -> DB #3)

| Chi so doi chieu | DB #1 (Nguon) | DB #3 (Phuc hoi doc lap) | Ket qua |
|---|---:|---:|---|
| Tong so nguoi dung | 2 | 2 | ĐẠT |
| Tong ban ghi collection_records | 189 | 189 | ĐẠT |
| So the tai san (asset_items) | 2 | 2 | ĐẠT |
| Tong phat sinh No So Cai (VND) | 620,000,000 | 620,000,000 | ĐẠT |
| Tong phat sinh Co So Cai (VND) | 620,000,000 | 620,000,000 | ĐẠT |
| So du TK 112 (No / Co) | 500,000,000 / 120,000,000 | 500,000,000 / 120,000,000 | ĐẠT |
| So du TK 156 (No / Co) | 120,000,000 / 0 | 120,000,000 / 0 | ĐẠT |
| So du TK 41111 (No / Co) | 0 / 500,000,000 | 0 / 500,000,000 | ĐẠT |
| SHA-256 DB archive vs DB #3 | `34d6beecd148bf59...` | `4bef125d2a7fb0fb...` | ĐẠT |
| SHA-256 tep dinh kem (2 tep) | Khop 100% | Khop 100% | ĐẠT |

### Mo phong loi giua chung va Quay lui (Rollback Proof)
1. Cat ngan tep DB phuc hoi xuong 4,096 byte -> `PRAGMA integrity_check` phat hien loi ngay lap tuc (`corruptDetected = true`).
2. Xoa ban hong, phuc hoi lai tu kho sao luu sach, khoi dong API doc lap tren DB #3 -> `/health` 200, dang nhap Admin 200, doi chieu So Cai va tep khop 100%.

## 3. Do hieu nang Lanh / Am va Dong thoi (2 nguoi dung, 2 phap nhan)

| Tac vu | Luot 1 (Lanh - ms) | Luot 2 (Am - ms) | Luot 3 (Am - ms) |
|---|---:|---:|---:|
| `GET /health` | 1.82 | 1.49 | 1.35 |
| `GET /collections/finance_general_ledger?limit=100` | 2.84 | 2.74 | 2.66 |
| MCP `erp_review_workspace` (14 nhom) | 28.51 | 13.28 | 12.98 |

- **Bo nho test runner (RSS):** 85.0 MB -> 85.0 MB
- **Dong thoi 2 nguoi dung (Admin + Staff) va 2 cong ty (`company-A`, `company-B`):** Admin 200/200, Staff bi chan 403 dung quyen tai `POST /finance/period-locks/lock`.

## 4. Danh sach kiem tra truoc khi dua len Staging / Production (Pre-Deploy Checklist)

1. Khong merge nhanh `phase9-audit-and-fixes` vao `main` khi chu doanh nghiep chua duyet.
2. Sao luu full PostgreSQL (`pg_dump -Fc`) + thu muc tep (`tar -czf`) va thu phuc hoi sang DB tam truoc khi chay lenh cap nhat.
3. Kiem tra `SELECT version();` dung PostgreSQL 18.x va bien moi truong `KIYOVN_MASTER_KEY`, `JWT_SECRET`, `EINVOICE_WEBHOOK_SECRET` khong de trong.
4. Chay `node index.mjs --seed-admin` (idempotent) va kiem tra `GET /health`, tong No == Co So Cai, va dang nhap Admin + 1 tai khoan Staff.

## 5. Dieu kien dung va Quy trinh Quay lui (Stop Conditions & Rollback)

- **Dieu kien dung ngay:** `GET /health` khac 200; bat ky loi 500 nao tren luong ghi so/hoa don; tong No != Co tren So Cai; Staff truy cap duoc du lieu Admin.
- **Lenh quay lui da kiem chung:**
  1. Dung service API: `systemctl stop kiyovn-api` (hoac PM2/Docker tuong ung).
  2. Phuc hoi DB tu ban sao luu: `pg_restore --clean --if-exists -d <target_db> backup.dump` (hoac thay tep SQLite + thu muc `files/` da kiem SHA-256).
  3. Checkout lai commit on dinh truoc do (`git checkout <previous_good_commit>`), build lai `legacy/web`, khoi dong lai API va xac minh `GET /health` + so du So Cai.
