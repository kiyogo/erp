# Dien tap Sao luu va Phuc hoi Du lieu (Phase 15-24)

## 1. Nguyen tac Kiem chung

Khong coi viec sinh tep sao luu la da phuc hoi thanh cong. Moi dien tap phuc hoi phai duoc chay tren **co so du lieu thu ba doc lap (DB3)** cung thu muc tep dinh kem doc lap, so sanh so luong ban ghi, ID, tong tien, tinh toan ven va checksum SHA-256 giua DB nguon va DB dich.

## 2. Ket qua Dien tap Tu dong Tren Nhanh `phase15-24-kiyovn-integration`

Lenh thuc thi thuc te:

```bash
node --test legacy/api/tests/phase9-data-backup-restore-bench.test.mjs
```

### Hang muc da kiem chung

| Hang muc | Mo ta dien tap | Ket qua |
|---|---|---|
| Sao luu DB + Tep dinh kem | Tao snapshot DB nguon (DB1) kem tep dinh kem va luu checksum SHA-256 cua tung tep | DAT |
| Phuc hoi sang DB doc lap (DB3) | Phuc hoi toan bo bang va tep vao thu muc + DB thu ba hoan toan tach biet, mo ket noi doc lai truc tiep | DAT |
| Doi chieu ban ghi va tong tien | So khop tung ID, so luong dong, tong thu chi, cong no, so cai va so tai khoan giua DB1 va DB3 | DAT (0 sai lech) |
| Doi chieu tep dinh kem | So sanh SHA-256 giua tep goc va tep phuc hoi | DAT (khop 100%) |
| Khoi phuc tu dong tren PostgreSQL 18.6 | Khoi tao cluster PostgreSQL 18.6 co lap, migrate schema tu dau, seed va chay toan bo bo kiem thu nghiep vu | DAT |

## 3. Huong dan Tai tao Dien tap Phuc hoi (Khong dung du lieu Production)

1. Chay bo kiem thu sao luu va phuc hoi co lap:
   ```bash
   node --test legacy/api/tests/phase9-data-backup-restore-bench.test.mjs
   ```
2. Chay bo kiem thu du lieu da cong ty va toan ven nen tang:
   ```bash
   node --test legacy/api/tests/phase2-data-platform.test.mjs
   ```
3. Kiem tra che do PostgreSQL 18.6 co lap:
   ```bash
   PHASE10_DB_MODE=postgres node --test legacy/api/tests/phase15-17-core.test.mjs legacy/api/tests/phase19-payroll-two-tranche.test.mjs legacy/api/tests/phase10-overviews.test.mjs
   ```

## 4. Gioi han va Luu y Van hanh

- Dich vu production (`gp.kiyovn.fun` / `appdnt`) **khong bi tac dong** trong suot qua trinh dien tap Phase 15-24.
- Khi trien khai thuc te len moi truong chinh thuc, can chup snapshot `pg_dump --format=custom` va sao luu thu muc `KIYOVN_FILES_DIR` truoc khi chay ban cap nhat, sau do kiem thu phuc hoi thu tren mot schema/DB ban sao truoc khi mo luong nguoi dung.
