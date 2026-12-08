# CẤU TRÚC DỰ ÁN (PROJECT_STRUCTURE.MD)

> Verified at commit `2bd80a6` on `2026-12-08`.

Tài liệu này mô tả cây thư mục thực tế của phân hệ Web/API (`legacy/`) trong kho mã nguồn **KIYOVN Enterprise**.

---

## I. CẤU TRÚC THƯ MỤC TỔNG THỂ (`legacy/`)

```text
legacy/
├── api/                                # Backend Node.js Native HTTP API (57 tệp .mjs)
│   ├── index.mjs                       # HTTP Server, Dispatcher chính (~17.915 dòng), Business APIs
│   ├── taxHub.mjs                      # Tax Hub Open API v1, E-Invoice, SePay/Pay2S, HTKK XML (~4.192 dòng)
│   ├── taxPolicyEngine.mjs             # Động cơ quy tắc thuế và hạch toán tập trung (~2.488 dòng)
│   ├── db.mjs                          # Dual-Database Engine PostgreSQL 18 + SQLite (38 bảng SQL)
│   ├── serializers.mjs                 # DTO, che dấu PII, hợp đồng định danh DB-owned id/key
│   ├── crypto.mjs                      # Mã hóa AES-256-GCM (enc:v1:...) và băm mật khẩu scrypt
│   ├── profileCrypto.mjs               # Mã hóa/giải mã trường hồ sơ nhân sự và lọc ảnh sinh trắc
│   ├── paymentGatewaysConnector.mjs    # Kết nối API và xác thực webhook SePay / Pay2S
│   ├── webauthn.mjs                    # Xác thực WebAuthn / Passkey phía máy chủ
│   ├── backups.mjs                     # Sao lưu và khôi phục CSDL + tệp
│   ├── document-files.mjs              # Lưu trữ và bảo vệ tệp đính kèm
│   ├── *Rules.mjs                      # Các module quy tắc nghiệp vụ thuần (payroll, vat, tax, asset, ...)
│   ├── scripts/                        # Kịch bản vận hành và migrate SQLite -> PostgreSQL
│   │   └── migrate-sqlite-to-pg.mjs
│   ├── tests/                          # Bộ kiểm thử backend (83 tệp *.test.mjs + 37 kịch bản browser)
│   │   ├── enterprise-guardrails.test.mjs       # Tier-3 AST guardrails (routes, secrets, tax, serializers)
│   │   ├── enterprise-audit-regression.test.mjs # Kiểm thử hồi quy RBAC/IDOR/Thuế/Kế toán
│   │   ├── tax-hub.test.mjs & tax-policy-engine.test.mjs
│   │   └── postgres-smoke.mjs                   # Kiểm thử luồng thật trên PostgreSQL
│   ├── Dockerfile
│   └── package.json
├── web/                                # Frontend React 18 + TypeScript + Vite 8 (424 tệp src)
│   ├── src/
│   │   ├── api/                        # Axios client (401 cache purge) và typed endpoints.ts
│   │   ├── assets/                     # Hình ảnh tĩnh, tài nguyên đồ họa
│   │   ├── components/                 # KTable, GenericModulePage, Sidebar, Navigation, Modals
│   │   ├── context/                    # AuthContext (kích hoạt/xóa phiên an toàn)
│   │   ├── custom-ui/                  # Bộ UI Kit tùy biến (index.tsx ~6.229 dòng, DatePicker, theme.css)
│   │   ├── data/                       # menuData.tsx (KIYOVN_MENU_ITEMS, EMPLOYEE_PORTAL_MENU_ITEMS)
│   │   ├── features/                   # Canvas Document Editor (features/documents/editor/)
│   │   ├── hooks/                      # Custom React Hooks
│   │   ├── modules/                    # 20 thư mục phân hệ nghiệp vụ
│   │   │   ├── admin/                  # Quản trị hệ thống, tài khoản, phân quyền, sao lưu, audit logs, Open API
│   │   │   ├── assets/                 # Tài sản, cấp phát, điều chuyển, sửa chữa, bảo trì, kiểm kê, khấu hao
│   │   │   ├── attendance/             # Chấm công, bảng công, ca làm việc, nghỉ phép, tăng ca
│   │   │   ├── business/               # Đơn vị tổ chức (business_org_units), công tác, hợp đồng thương mại
│   │   │   ├── chat/                   # Kênh chat nội bộ và tin nhắn trực tiếp
│   │   │   ├── crm/                    # Danh bạ CRM đa vai trò (ContactSelect), đánh giá, phản hồi, tích điểm
│   │   │   ├── documents/              # Quản lý văn bản, mẫu hợp đồng và phân quyền tài liệu
│   │   │   ├── ekyc/                   # Liveness check, OCR CCCD, quét QR, ekycService (scoped storage)
│   │   │   ├── employee/               # Cổng nhân viên: Onboarding, hồ sơ, phiếu lương, chấm công, tài sản
│   │   │   ├── files/                  # Quản lý tệp tin, chia sẻ, thùng rác
│   │   │   ├── finance/                # Sổ quỹ, ngân hàng, sổ cái, hóa đơn điện tử, thuế, Tax Hub, bảng lương
│   │   │   ├── hr/                     # Nhân sự (EmployeeSelect, EmployeeFullEdit), hợp đồng, khen thưởng, đào tạo
│   │   │   ├── insurance/              # BHXH, BHYT, BHTN, chế độ và đối soát
│   │   │   ├── meetingRooms/           # Phòng họp và đặt lịch
│   │   │   ├── plans/                  # Công việc (Tasks), kế hoạch chiến lược, OKR, tiến độ
│   │   │   ├── reports/                # Báo cáo tổng hợp doanh nghiệp
│   │   │   ├── services/               # Danh mục dịch vụ doanh nghiệp liên kết Tax Hub serviceCatalog
│   │   │   ├── settings/               # Cài đặt hệ thống, bảo mật, xác thực 2 bước
│   │   │   ├── tickets/                # Phiếu hỗ trợ nội bộ và SLA
│   │   │   └── workflows/              # Quy trình phê duyệt đa cấp và ủy quyền
│   │   ├── pages/                      # Các trang cấp Route (Login, ActivateAccount, Dashboard, Files, Editor)
│   │   ├── services/                   # dataService.ts, addressService.ts
│   │   ├── types/                      # Kiểu TypeScript dùng chung
│   │   ├── utils/                      # twoFactorAuth.ts (cleanup-only), documentViewer.ts, routeHelper.ts, ...
│   │   ├── App.tsx                     # Định tuyến chính và cổng phân quyền ADMIN/USER
│   │   └── main.tsx
│   ├── tests/                          # Bộ kiểm thử frontend (70 tệp *.test.mjs + *.test.mts trong src/)
│   │   └── enterprise-guardrails.test.mjs       # Tier-3 full-tree TypeScript AST guardrails
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── shared/                             # Tài nguyên dùng chung của legacy
├── docs/                               # Tài liệu kỹ thuật nội bộ (Canvas Editor)
├── AGENTS.md                           # Quy chuẩn UI/UX và Zero Fake Data đồng bộ với root AGENTS.md
├── AI_PROJECT_RULES.md                 # Nguyên tắc phát triển, bảo mật và kiểm soát AST
├── API_CONTRACT.md                     # Đặc tả đầy đủ toàn bộ HTTP endpoints (sinh từ AST)
├── ARCHITECTURE.md                     # Kiến trúc kỹ thuật và luồng dữ liệu
├── CHANGELOG_AI.md                     # Nhật ký thay đổi
├── CURRENT_STATE.md                    # Bộ nhớ sống và hiện trạng hệ thống
├── DATABASE_SCHEMA.md                  # Đặc tả toàn bộ 38 bảng SQL và danh bạ scope (sinh từ db.mjs)
├── IMPLEMENTATION_PROGRESS.md          # Tiến độ triển khai
├── PROJECT_STRUCTURE.md                # Tài liệu này
└── docker-compose.yml                  # Triển khai Docker Compose cho legacy stack
```

---

## II. TÀI LIỆU KIỂM TOÁN VÀ QUY CHUẨN LIÊN KẾT Ở THƯ MỤC GỐC

- `AGENTS.md`: Quy chuẩn toàn kho nguồn (UI, Zero Fake Data, tiếng Việt có dấu, kiểm soát guardrail).
- `docs/WEB_UI_GUIDELINES.md`: Quy chuẩn thiết kế giao diện web chi tiết.
- `docs/ROLE_PERMISSION_MATRIX.md`: Ma trận vai trò `ADMIN` / `USER`, delegated `role_code`, Open API v1 và webhook.
- `docs/audits/ENTERPRISE_WEB_AUDIT_2026-12.md`: Báo cáo kiểm toán kiến trúc & bảo mật toàn diện 2026-12 (thay thế các đánh giá cũ tháng 10/2026).
