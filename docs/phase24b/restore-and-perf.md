# Dien tap Sao luu/Phuc hoi (PostgreSQL 18.6 pg_dump -> DB3 & SQLite) va Hieu nang p50/p95

- Thoi diem thuc thi: `2026-12-15T09:32:59.245Z`
- PostgreSQL: `PostgreSQL 18.6 (Ubuntu 18.6-0ubuntu0.26.04.1)`
  - Phuong thuc: `pg_dump --format=custom` (SHA-256: `9b8a35ae80be755e822cb30cf55d16d43bdd1e8df5dcbacc33b708275c03945e`) -> `pg_restore` sang DB thu ba doc lap
  - Doi chieu DB1 truoc backup vs DB3 phuc hoi: **KHOP 100%** (1 users, 2 shops, 3 phieu thu chi gom `allocations_json`, 8 audit events, 53 khoa ngoai)
  - Tep dinh kem SHA-256: **KHOP 100%**
  - Ban sao hong bi `pg_restore` tu choi: **true**
  - Bat day du phat sinh sau moc backup (khong chi loc `created_at`): inserted=1, updated=1, deleted=1
- SQLite: `SQLite 3.54.1`
  - Phuong thuc: `VACUUM INTO` sang DB3, `PRAGMA integrity_check = ok`, ban sao hong bi tu choi = **true**
- Hieu nang 15 luot tren cung fixture (`GET /api/overviews/finance`):
  - PostgreSQL 18.6: cold=29.88 ms, **p50=11.76 ms**, **p95=29.88 ms**, max=29.88 ms, errors=0
  - SQLite 3.54.1: cold=10.77 ms, **p50=3.97 ms**, **p95=38.66 ms**, max=38.66 ms, errors=0
