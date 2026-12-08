# TRẠNG THÁI HIỆN TẠI CỦA DỰ ÁN (CURRENT_STATE.MD)

> Verified at commit `2bd80a6` on `2026-12-08`.
> Tài liệu kiểm toán chuẩn mực mới nhất là `docs/audits/ENTERPRISE_WEB_AUDIT_2026-12.md`, chính thức thay thế các ghi nhận cũ tháng 10/2026 (`docs/accounting-audit/00-executive-summary.md`, `11-defects.md` và mốc `2026-10-26`).

Tài liệu này đóng vai trò là **Bộ nhớ sống (Living Memory)** của phân hệ Web/API (`legacy/web` và `legacy/api`). Mọi con số dưới đây đều được đo trực tiếp từ mã nguồn và bộ kiểm thử tự động.

---

## I. TỔNG QUAN HIỆN TRẠNG ĐÃ XÁC MINH

- **Quy mô mã nguồn đo được**:
  - Backend (`legacy/api/`): **57** tệp `.mjs` (`index.mjs`: 17.915 dòng; `taxHub.mjs`: 4.192 dòng; `taxPolicyEngine.mjs`: 2.488 dòng; `db.mjs`: 1.353 dòng; `serializers.mjs`: 298 dòng; `paymentGatewaysConnector.mjs`: 398 dòng).
  - Frontend (`legacy/web/src/`): **424** tệp `.ts/.tsx/.mjs/.mts` trải trên **20** thư mục phân hệ nghiệp vụ; bộ UI kit `custom-ui/index.tsx` gồm 6.229 dòng.
  - Cơ sở dữ liệu (`legacy/api/db.mjs`): **38** bảng SQL chạy kép trên PostgreSQL 18 (production `appdnt`) và SQLite (dev/test cô lập), cùng **143** scope `collection_records` (xem `legacy/DATABASE_SCHEMA.md`).
  - API Surface: **279** endpoint đăng ký (`236` trong `index.mjs` + `43` trong `taxHub.mjs`, xem `legacy/API_CONTRACT.md`).
- **Bộ kiểm thử và kiểm soát tự động**:
  - Backend: **83** tệp unit/integration test (`legacy/api/tests/*.test.mjs`, bao gồm `enterprise-audit-regression.test.mjs` và `enterprise-guardrails.test.mjs`) + **37** kịch bản trình duyệt.
  - Frontend: **70** tệp test trong `legacy/web/tests/*.test.mjs` (bao gồm full-tree TypeScript AST guardrail `enterprise-guardrails.test.mjs`) + các bộ rule test `*.test.mts` trong `src/`.
- **Toàn vẹn dữ liệu & Định danh chuẩn**:
  - `serializers.mjs` khóa cứng `id: row.id` và `key: row.record_key` từ DB, ngăn chặn mọi hành vi giả mạo ID qua `payload_json`.
  - Chính sách Zero Fake Data được đồng bộ thống nhất trên `AGENTS.md`, `legacy/AGENTS.md`, `docs/WEB_UI_GUIDELINES.md` và `legacy/AI_PROJECT_RULES.md`: hiển thị empty state trung thực khi CSDL rỗng, cấm dữ liệu mẫu dự phòng, cấm lưu bí mật 2FA/TOTP/backup codes/passkey vào `localStorage`.
  - Sản phẩm production PG 18 (`appdnt`) đã được kiểm tra toàn vẹn tại Checkpoint #1 (`docs/audits/ENTERPRISE_WEB_AUDIT_2026-12.md` mục 8.1): 38 bảng, 851 sự kiện Tax Hub (830 hóa đơn nháp + 21 loại trừ hợp lệ), 0 bản ghi trùng/mồ côi, sổ cái cân đối `12,080,675 = 12,080,675`, và diễn tập khôi phục bản sao lưu cô lập thành công.

---

## II. DANH SÁCH PHÂN HỆ VÀ HIỆN TRẠNG NGHIỆP VỤ

| Phân hệ | Vị trí | Trạng thái | Nguồn dữ liệu và Ghi chú trọng tâm |
|---|---|---|---|
| **Tài chính, Sổ cái & Tax Hub** | `legacy/web/src/modules/finance/`, `legacy/api/taxHub.mjs`, `taxPolicyEngine.mjs` | Đang nâng cấp Phase 2 | Sổ quỹ, sổ cái có khóa kỳ (`409 CLOSED_ACCOUNTING_PERIOD`), Tax Hub Open API v1, webhook SePay/Pay2S chống trùng đa cổng, đối soát thủ công, tất toán TK 1388, HTKK XML lọc theo kỳ (`01_GTGT`, `01_CNKD_TMDT`, `01_NTNN`, `05_KK_TNCN`). Đang hoàn thiện phân trang hóa đơn điện tử hợp nhất (>200 dòng), kiểm tra điều kiện khấu trừ VAT đầu vào và TNDN nối sổ cái. |
| **CRM Đa vai trò** | `legacy/web/src/modules/crm/`, `crm_contacts` | Đã chuẩn hóa lõi | Hỗ trợ đa vai trò (`customer`/`supplier`/`partner` trong `roles_json`), kiểm tra trùng lặp phía server theo MST/CCCD (`GET /crm/contacts/check-duplicate`, `409 CRM_CONTACT_DUPLICATE`), không tự gộp theo tên. |
| **Nhân sự, Hợp đồng & Cổng NV** | `legacy/web/src/modules/hr/`, `employee/`, `business/` | Đang nâng cấp Phase 2 | Định danh chuẩn `employeeId` (`EmployeeSelect valueKey="id"`), loại bỏ mặc định giả trong `ContractsModule`/`OrgUnitsModule`/`EmployeesModule`, hợp đồng ký 2 bên + khóa bất biến `signedSnapshot`, chữ ký số ghi nhận trung thực metadata nội bộ (`caVerified: false`). |
| **Chấm công & Bảng lương** | `legacy/web/src/modules/attendance/`, `finance/Payroll*` | Đang nâng cấp Phase 2 | Tách bảng công nguồn (`attendance_timesheet_summary`) và ảnh chụp chốt lương (`Đã khóa công`), bổ sung xác minh snapshot phía backend (`POST /finance/payroll/calculate`, `snapshotVersionId`, `409 PAYROLL_TIMESHEET_INCOMPLETE` / `PAYROLL_PERIOD_FINALIZED`). |
| **Tài sản & Dịch vụ** | `legacy/web/src/modules/assets/`, `services/` | Đang nâng cấp Phase 2 | Liên kết chuẩn `assetId`/`employeeId`, kết nối `EnterpriseServicesModule` với `taxHubApi.getPolicy().serviceCatalog`, hợp nhất đơn vị tổ chức và nhà cung cấp về nguồn chuẩn. |
| **Văn bản Canvas & Tệp tin** | `features/documents/editor/`, `pages/Files.tsx`, `modules/files/` | Ổn định | Dual-layer Canvas 2D (`documents`, `document_snapshots`, `document_operations`), quản lý tệp phân cấp (`file_nodes`, `file_shares`, `trash_items`) có kiểm tra hạn mức dung lượng. |
| **eKYC & Bảo mật phiên** | `modules/ekyc/`, `modules/settings/`, `api/webauthn.mjs` | Đã siết bảo mật | eKYC lưu theo namespace người dùng (`ekycService`), 2FA/Passkey xác minh phía server, `twoFactorAuth.ts` đã tắt lưu bí mật `localStorage`, đăng xuất/401 tự động xóa sạch toàn bộ cache phiên. |
| **Công việc, Quy trình, Phiếu hỗ trợ, Bảo hiểm, Kế hoạch** | `modules/{plans,workflows,tickets,insurance,meetingRooms,chat,reports}/` | Đang rà soát Phase 2 | Rà soát bỏ toàn bộ ID `Date.now()`/`Math.random()`, silent `.catch(() => {})` và hợp nhất tuyến trùng lặp kèm redirect tương thích ngược. |

---

## III. BẢN ĐỒ DỊCH VỤ VÀ LỚP TRUY CẬP DỮ LIỆU

- `legacy/web/src/services/dataService.ts`: Lớp truy cập dữ liệu chung có phân vùng cache theo `userId` + `role`, loại trừ `SENSITIVE_CACHE_SCOPES` khỏi `localStorage`, và đang chuyển đổi các lời gọi ghi hàng loạt cũ sang CRUD theo từng bản ghi.
- `legacy/web/src/api/endpoints.ts` & `axios.ts`: Định nghĩa client API có kiểu đầy đủ, interceptor `401` xóa cache phiên và passkey proof.
- `legacy/api/serializers.mjs`: Chuẩn hóa DTO nhân sự/hợp đồng/collection, giải mã AES-256-GCM có kiểm soát và bảo vệ bất biến `id`/`key`.
- `legacy/api/taxPolicyEngine.mjs`: Nguồn quy tắc trung tâm cho thuế suất, ngưỡng hóa đơn, hạch toán và báo cáo Tax Hub.

---

## IV. QUYẾT ĐỊNH KIẾN TRÚC BẤT BIẾN

1. **Không thay thế Canvas Engine bằng `contenteditable`**: Giữ nguyên kiến trúc Dual-Layer Canvas 2D để bảo đảm phân trang toán học chuẩn in ấn.
2. **Giữ nguyên kiến trúc Dual-Database (`legacy/api/db.mjs`)**: Đồng bộ 100% lược đồ giữa PostgreSQL 18 và SQLite.
3. **Định danh chuẩn do DB sở hữu (`serializers.mjs`)**: Không dùng `Date.now()`, `Math.random()`, chỉ số mảng hay tên hiển thị làm khóa chính/khóa ngoại.
4. **Một mô hình RBAC duy nhất (`ADMIN` | `USER` + delegated `role_code`)**: Mọi kiểm tra quyền thực thi ở backend; tuyệt đối không dùng vai trò ảo chỉ tồn tại trên frontend.
5. **Mọi thay đổi Web/API phải vượt qua Tier-3 AST Guardrails**: `legacy/web/tests/enterprise-guardrails.test.mjs` và `legacy/api/tests/enterprise-guardrails.test.mjs`.

---

## V. HẠNG MỤC PHÁP LÝ VÀ NGHIỆM THU CÒN MỞ

1. **Xác minh nhập XML trên phần mềm HTKK chính thức (Windows)**: Các mẫu `01_GTGT`, `01_CNKD_TMDT`, `01_NTNN`, `05_KK_TNCN` đã lọc đúng kỳ và có kiểm thử cấu trúc XML, nhưng việc nhập trực tiếp vào ứng dụng HTKK chính thức trên Windows vẫn giữ trạng thái `LEGAL_REVIEW_REQUIRED` cho đến khi kiểm thử thực tế trên môi trường Windows.
2. **Hoàn tất thu gọn danh sách ngoại lệ (Allowlist) trong Guardrails**: Gỡ bỏ hoàn toàn các mục chuyển tiếp Phase 2 trong `BULK_OVERWRITE_ALLOWLIST`, `EMPLOYEE_SELECT_LEGACY_ALLOWLIST`, `CANONICAL_ID_ALLOWLIST` và `SILENT_WRITE_CATCH_ALLOWLIST` ngay khi các luồng nâng cấp Phase 2 hợp nhất xong.
3. **Kiểm thử E2E trình duyệt cô lập (Headless Chrome)**: Chạy kiểm thử toàn bộ tuyến Admin/Employee và luồng nghiệp vụ liên phân hệ trên ngăn xếp SQLite + Vite cục bộ độc lập (không chạm dữ liệu production).
