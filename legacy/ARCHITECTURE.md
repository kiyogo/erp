# KIẾN TRÚC HỆ THỐNG KIYOVN ENTERPRISE (ARCHITECTURE.MD)

> Verified at commit `2bd80a6` on `2026-12-08`. Đánh giá kiểm toán đầy đủ thay thế các ghi nhận cũ tháng 10/2026 được lưu tại `docs/audits/ENTERPRISE_WEB_AUDIT_2026-12.md`.

Tài liệu này định nghĩa cấu trúc kỹ thuật tổng thể, phân luồng dữ liệu, ranh giới bảo mật và kiến trúc công nghệ cốt lõi của nền tảng Web/API **KIYOVN Enterprise** (`legacy/web` và `legacy/api`).

---

## I. TỔNG QUAN HỆ THỐNG

KIYOVN Enterprise là hệ sinh thái quản trị doanh nghiệp tập trung gồm 2 cổng người dùng và 4 khối động cơ lõi:
1. **Employee Portal (Cổng thông tin nhân viên)**: Tự phục vụ (Self-service), hoàn tất Onboarding số, eKYC sinh trắc học (CCCD + Face Match), hồ sơ nhân sự, hợp đồng lao động, chấm công, đề xuất, phiếu lương điện tử và tài liệu cá nhân.
2. **Admin Portal (Cổng quản trị doanh nghiệp)**: 20 phân hệ nghiệp vụ trong `legacy/web/src/modules/` (Admin, Assets, Attendance, Business, Chat, CRM, Documents, eKYC, Employee, Files, Finance, HR, Insurance, Meeting Rooms, Plans, Reports, Services, Settings, Tickets, Workflows).
3. **Tax Hub, Policy Engine và Payment Gateways (`legacy/api/taxHub.mjs`, `taxPolicyEngine.mjs`, `paymentGatewaysConnector.mjs`)**:
   - Tập trung hóa quy tắc thuế GTGT, TNDN, TNCN, FCT, hạch toán sổ cái và xuất XML HTKK theo kỳ (`01_GTGT`, `01_CNKD_TMDT`, `01_NTNN`, `05_KK_TNCN`).
   - Open API v1 xác thực bằng API key `kyk_*` (`tax_hub_apps`), webhook SePay & Pay2S chống trùng lặp đa nhà cung cấp, đối soát ngân hàng (`needs_manual_review` + khớp thủ công), tất toán trung gian TK 1388 và hóa đơn điện tử.
4. **Core Engines nội bộ**:
   - **Canvas Document Editor** (`legacy/web/src/features/documents/editor/`): Soạn thảo WYSIWYG trên HTML5 Canvas 2D theo kiến trúc Dual-Layer, phân trang toán học, bộ gõ Tiếng Việt Telex/VNI, lịch sử thao tác nguyên tử (`document_snapshots`, `document_operations`).
   - **Cloud File Storage** (`legacy/web/src/pages/Files.tsx`, `file_nodes`, `file_shares`, `trash_items`): Quản lý tệp phân cấp, chia sẻ theo token, thùng rác xóa mềm và giới hạn dung lượng.

---

## II. NGĂN XẾP CÔNG NGHỆ (TECH STACK)

### 1. Frontend Layer (`legacy/web/`)
- **Core Framework**: React 18, TypeScript 5, Vite 8, React Router v7 (`424` tệp nguồn `.ts/.tsx/.mjs/.mts` dưới `legacy/web/src/`).
- **Styling & UI Components**: Tailwind CSS, `@ant-design/icons`, `lucide-react`, Custom UI Kit (`src/custom-ui/index.tsx` ~6.229 dòng & `src/custom-ui/theme.css`) cùng `KTable.tsx` chuẩn hóa `resolveTableRowKey` / `resolveSelectedRows`.
- **Client-Side AI & Computer Vision**:
  - `@tensorflow/tfjs`, `@tensorflow-models/blazeface` cho Face Tracking và Liveness Check.
  - `tesseract.js` cho OCR CCCD tiếng Việt; `jsqr` cho quét QR CCCD gắn chip.
- **State, Cache Isolation & Canonical Selectors**:
  - `AuthContext.tsx`, `axios.ts`, `dataService.ts`: phân vùng cache theo `userId` và `role`, cấm lưu scope nhạy cảm (`SENSITIVE_CACHE_SCOPES`) và bí mật 2FA/passkey vào `localStorage`, tự động xóa sạch toàn bộ cache phiên khi đăng xuất hoặc gặp `401`.
  - Chuẩn hóa bộ chọn quan hệ bằng ID chuẩn: `EmployeeSelect` (`valueKey="id"`), `ContactSelect` (CRM đa vai trò, chống trùng theo MST/CCCD qua server, không tự gộp theo tên).

### 2. Backend Layer (`legacy/api/`)
- **Kernel Engine**: Node.js Native HTTP Server (`57` tệp `.mjs`; lõi gồm `index.mjs` ~17.915 dòng, `taxHub.mjs` ~4.192 dòng, `taxPolicyEngine.mjs` ~2.488 dòng, `db.mjs` ~1.353 dòng, `serializers.mjs` ~298 dòng, `paymentGatewaysConnector.mjs` ~398 dòng).
- **Bảo mật, Mã hóa và Xác thực**:
  - Băm mật khẩu bằng `scrypt` với salt ngẫu nhiên; chính sách mật khẩu tối thiểu 8 ký tự và bắt buộc `currentPassword` khi tự đổi.
  - Phiên xác thực JWT/Session kèm 2FA TOTP server-side (`user_two_factor_auth`) và WebAuthn Passkey (`webauthn.mjs`).
  - Mã hóa PII ở mức trường bằng **AES-256-GCM** (`enc:v1:...` trong `crypto.mjs` & `profileCrypto.mjs`), giải mã và che dấu (masking) tập trung tại `serializers.mjs`.
  - Phân quyền nghiêm ngặt theo vai trò DB (`ADMIN` | `USER`) kết hợp `role_code` ủy quyền phía máy chủ, `ADMIN_ONLY_COLLECTION_SCOPES` và chống IDOR trên hợp đồng/thông báo/tệp/phiếu lương.
- **Hợp đồng Định danh Chuẩn (`serializers.mjs`)**:
  - `serializeCollectionRecord` luôn ghi đè `id: row.id`, `key: row.record_key` sau khi spread `payload_json`, bảo đảm client không thể giả mạo định danh DB.

### 3. Database Layer (Dual-Database Architecture — `legacy/api/db.mjs`)
- **38 bảng SQL đồng bộ** giữa **PostgreSQL 18** (`pg`, production `appdnt`) và **SQLite** cục bộ (`node:sqlite DatabaseSync`, dùng cho dev và kiểm thử cô lập).
- **Chuyển đổi cú pháp SQL (`convertSql`)**: tự động ánh xạ placeholder `?` sang `$1, $2...` và các hàm JSON sang cú pháp PostgreSQL.
- **Cô lập Transaction**: dùng `AsyncLocalStorage` bảo đảm mọi truy vấn trong cùng giao dịch chạy trên một connection client duy nhất.
- Chi tiết toàn bộ 38 bảng và danh bạ scope `collection_records` xem tại `legacy/DATABASE_SCHEMA.md`.

### 4. Lớp Kiểm soát Tự động (Tier-3 AST Guardrails & Regression Suites)
- **Frontend AST Guardrails (`legacy/web/tests/enterprise-guardrails.test.mjs`)**: dùng TypeScript Compiler API quét toàn bộ cây `legacy/web/src/**` (không dùng danh sách file cứng) để chặn ID `Date.now()`/`Math.random()`, `collectionsApi.replace`/`saveGenericData` ngoài danh sách ngoại lệ có hạn, bí mật/PII trong `localStorage`, silent `.catch(() => {})` trên luồng ghi, giá trị giả trong production, trùng đường dẫn menu, emoji UI, và hồi quy `<EmployeeSelect>`.
- **Backend AST Guardrails (`legacy/api/tests/enterprise-guardrails.test.mjs`)**: quét toàn bộ `legacy/api/*.mjs` để kiểm tra phủ middleware xác thực trên mọi HTTP route, không chứa khóa bí mật cứng, tập trung quy tắc thuế trong `taxPolicyEngine.mjs` (+ các module quy tắc luật định), và bảo vệ bất biến `id`/`key` trong `serializers.mjs` + `db.mjs`.

---

## III. PHÂN LUỒNG DỮ LIỆU ĐIỂN HÌNH (END-TO-END DATA FLOW)

```text
[Người dùng thao tác UI (legacy/web/src/modules/*)]
       |
       v
[React Component / Custom UI Kit (KTable, EmployeeSelect, ContactSelect)]
       |
       v
[Service Layer (dataService.ts / addressService.ts / ekycService.ts)]
       | (User/Role Cache Namespace, Sensitive Scope Exclusion)
       v
[API Client (legacy/web/src/api/endpoints.ts -> axios.ts)]
       | (Session Cookie / Bearer Token; 401 -> Full Cache Purge)
       v
[Node.js HTTP Dispatcher (legacy/api/index.mjs handleRequest + taxHub.mjs handleTaxHubRequest)]
       |
       +-- Auth & RBAC Guards: requireAdmin / requireUser / requireCollectionActor /
       |   authenticateOpenApi / verifySePayWebhook / verifyPay2SWebhook
       +-- Domain Rule Engines: taxPolicyEngine.mjs, payrollRules.mjs, vatRules.mjs, ...
       +-- DTO & PII Masking: serializers.mjs (DB-owned id/key, AES-256-GCM decrypt/mask)
       v
[Dual-Database Layer (legacy/api/db.mjs — AsyncLocalStorage Transactions)]
       |
       v
[PostgreSQL 18 (Production) / SQLite (Local & Isolated E2E)]
```
