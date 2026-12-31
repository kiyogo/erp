# ĐẶC TẢ API GIAO TIẾP (API_CONTRACT.MD)

> Tài liệu được đồng bộ trực tiếp bằng AST từ `legacy/api/index.mjs` và `legacy/api/taxHub.mjs`.
> Verified at commit `a79e99d` on `2026-12-08` | Base Prefix: `/api/v1` | Tổng số endpoint đăng ký: **279** (`index.mjs`: **236**, `taxHub.mjs`: **43**, Public/Token-Gated: **15**).

## Quy ước Chung, Xác thực và Mã lỗi Chuẩn

- **Xác thực phiên (Session Auth)**: Cookie phiên HTTP-only hoặc `Authorization: Bearer <token>` được kiểm tra bởi `requireUser`, `requireAdmin`, `requireCollectionActor`, `requireDocumentAccess`, `requireFileAccess`.
- **Tax Hub Open API v1**: Sử dụng khóa ứng dụng `Authorization: Bearer kyk_<key>` (hoặc `X-API-Key`) xác thực bởi `authenticateOpenApi(request, scope)` với cơ chế giới hạn scope và xoay khóa.
- **Webhooks cổng thanh toán**: `POST /api/v1/integrations/sepay/webhook` xác thực qua `verifySePayWebhook`; `POST /api/v1/integrations/pay2s/webhook` xác thực qua `verifyPay2SWebhook`. Chống trùng lặp giao dịch ngân hàng đa nhà cung cấp (SePay + Pay2S).
- **Định danh chuẩn & Chống giả mạo ID**:
  - `POST /api/v1/collections/:scope`: tự động thay thế mọi khóa tạm `temp_*` bằng khóa do máy chủ cấp và tước bỏ `id` khỏi `payload_json`.
  - `PATCH /api/v1/collections/:scope/:key`: trả về `422` nếu payload cố tình gửi `id` hoặc `key` giả mạo.
- **Phụ thuộc Dữ liệu Chủ (Master-Data Dependencies)**:
  - **CRM Đa vai trò (`crm_contacts`)**: hỗ trợ đồng thời `roles: ["customer", "supplier", "partner"]` (tương thích ngược `contact_type`). Kiểm tra trùng lặp bắt buộc theo `taxCode` hoặc `identityNumber`/`citizenId` qua `GET /api/v1/crm/contacts/check-duplicate` (trả về `{ duplicate, matches: [{ id, key, code, name, type, roles, taxCode, matchedBy: "taxCode" | "identityNumber" }] }`), tuyệt đối không tự gộp theo tên; trùng cứng trả `409 CRM_CONTACT_DUPLICATE`.
  - **Nhân sự & Hợp đồng**: `contracts`, `finance_cash_transactions`, tài sản, công việc, chấm công và bảng lương liên kết bằng `employeeId` chuẩn; ký hợp đồng yêu cầu đủ 2 bên mới kích hoạt hiệu lực, và khóa bất biến các trường cốt lõi khi đã ký (`409`).
  - **Khóa kỳ Sổ cái (`general_ledger_close`)**: Mọi thao tác ghi sổ cái hoặc đồng bộ từ Tax Hub (`syncTaxHubToGeneralLedger`) vào kỳ đã khóa đều bị từ chối với mã `409 CLOSED_ACCOUNTING_PERIOD`.
  - **Đối soát ngân hàng & Thanh toán trung gian TK 1388**: Giao dịch mơ hồ không tự đoán mà chuyển `needs_manual_review` và khớp thủ công qua `POST /api/v1/tax-hub/bank-transactions/:id/match`; tất toán một phần/nhiều sự kiện qua `POST /api/v1/tax-hub/intermediary/settle`.
- **Bảo mật & Chống IDOR**:
  - Tài khoản `USER` thường bị chặn `403` trên toàn bộ route `requireAdmin` (kể cả `POST /finance/payments` với `sourceModule: "finance_tax"` kiểm tra `403` trước `requireAccountingProfile`), bảng lương/sổ cái/e-invoice, và các scope thuộc `ADMIN_ONLY_COLLECTION_SCOPES`.
  - Chính sách mật khẩu tối thiểu 8 ký tự (`422`), tự đổi mật khẩu bắt buộc cung cấp `currentPassword` (`422`/`401`).

## I. Hệ thống, Quản trị, Thông báo và Nhật ký (System, Admin & Audit) (38 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `GET` | `/health` | Public / Token-Gated | `index.mjs:9286` |
| `PUT` | `/system/google-config` | requireAdmin | `index.mjs:9587` |
| `POST` | `/admin/usage/activity` | requireUser | `index.mjs:10068` |
| `GET` | `/admin/usage` | requireAdmin | `index.mjs:10088` |
| `GET` | `/admin/roles/overview` | requireAdmin | `index.mjs:10146` |
| `GET` | `/admin/sessions` | requireAdmin | `index.mjs:10164` |
| `POST` | `/admin/sessions/:param/revoke` | requireAdmin | `index.mjs:10205` |
| `GET` | `/admin/backups` | requireAdmin | `index.mjs:10511` |
| `POST` | `/admin/backups` | requireAdmin | `index.mjs:10511` |
| `POST` | `/admin/reminders/run` | requireAdmin | `index.mjs:10521` |
| `GET` | `/admin/integrity` | requireAdmin | `index.mjs:10526` |
| `POST` | `/admin/backups/:param/(verify|download|restore)` | requireAdmin | `index.mjs:10532` |
| `GET` | `/admin/backups/:param/(verify|download|restore)` | requireAdmin | `index.mjs:10532` |
| `GET` | `/dashboard/stats` | requireAdmin | `index.mjs:12134` |
| `GET` | `/admin/system/broadcasts` | requireAdmin | `index.mjs:12249` |
| `POST` | `/admin/system/broadcasts` | requireAdmin | `index.mjs:12256` |
| `POST` | `/admin/system/broadcasts/:param(/(resend))?` | requireAdmin | `index.mjs:12292` |
| `PATCH` | `/admin/system/broadcasts/:param(/(resend))?` | requireAdmin | `index.mjs:12292` |
| `DELETE` | `/admin/system/broadcasts/:param(/(resend))?` | requireAdmin | `index.mjs:12292` |
| `GET` | `/notifications` | requireUser | `index.mjs:12337` |
| `POST` | `/notifications` | requireUser | `index.mjs:12344` |
| `PATCH` | `/notifications/:param/read` | requireUser | `index.mjs:12365` |
| `POST` | `/notifications/mark-all-read` | requireUser | `index.mjs:12377` |
| `DELETE` | `/notifications/:param` | requireUser | `index.mjs:12388` |
| `DELETE` | `/notifications` | requireUser | `index.mjs:12396` |
| `GET` | `/admin/trash` | requireAdmin | `index.mjs:12403` |
| `POST` | `/admin/trash/:param/restore` | requireAdmin, requireFileAccess (via normalizeCollectionRecord) | `index.mjs:12440` |
| `DELETE` | `/admin/trash/:param` | requireAdmin | `index.mjs:12475` |
| `GET` | `/admin/audit-logs` | requireAdmin | `index.mjs:12490` |
| `GET` | `/system/company-identity` | requireUser | `index.mjs:16120` |
| `GET` | `/system/company-profile` | requireAdmin | `index.mjs:16127` |
| `PUT` | `/system/company-profile` | requireAdmin | `index.mjs:16127` |
| `GET` | `/system/email-config` | requireAdmin | `index.mjs:16217` |
| `PUT` | `/system/email-config` | requireAdmin | `index.mjs:16223` |
| `POST` | `/system/email-config/test` | requireAdmin | `index.mjs:16230` |
| `POST` | `/system/send-email` | requireAdmin | `index.mjs:16254` |
| `GET` | `/system/notification-templates/account-activation` | requireAdmin | `index.mjs:16310` |
| `PUT` | `/system/notification-templates/account-activation` | requireAdmin | `index.mjs:16316` |

## II. Xác thực, Bảo mật 2FA/Passkey, Phân quyền và eKYC (Auth & Security) (41 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `POST` | `/auth/login` | Public / Token-Gated | `index.mjs:9433` |
| `GET` | `/auth/google/config` | Public / Token-Gated | `index.mjs:9582` |
| `POST` | `/auth/google` | Public / Token-Gated | `index.mjs:9611` |
| `POST` | `/auth/2fa/login` | Public / Token-Gated | `index.mjs:9665` |
| `GET` | `/auth/account-overview` | requireUser | `index.mjs:9734` |
| `GET` | `/auth/activity` | requireUser | `index.mjs:9759` |
| `GET` | `/auth/2fa` | requireUser | `index.mjs:9770` |
| `POST` | `/auth/security-pin/verify` | requireUser | `index.mjs:9777` |
| `GET` | `/auth/passkeys` | requireUser | `index.mjs:9786` |
| `POST` | `/auth/passkeys/registration/options` | requireUser | `index.mjs:9792` |
| `POST` | `/auth/passkeys/registration/verify` | requireUser | `index.mjs:9813` |
| `DELETE` | `/auth/passkeys/:param` | requireUser | `index.mjs:9847` |
| `POST` | `/auth/passkeys/assertion/options` | requireUser | `index.mjs:9864` |
| `POST` | `/auth/passkeys/assertion/verify` | requireUser | `index.mjs:9880` |
| `PUT` | `/auth/passkeys/policy` | requireUser | `index.mjs:9897` |
| `POST` | `/auth/passkeys/login/options` | Public / Token-Gated | `index.mjs:9910` |
| `POST` | `/auth/passkeys/login/verify` | Public / Token-Gated | `index.mjs:9918` |
| `GET` | `/auth/security-pin` | requireUser | `index.mjs:9947` |
| `POST` | `/auth/security-pin` | requireUser | `index.mjs:9954` |
| `POST` | `/auth/2fa/enrollment` | requireUser | `index.mjs:9994` |
| `POST` | `/auth/2fa/enrollment/verify` | requireUser | `index.mjs:10007` |
| `POST` | `/auth/2fa/disable` | requireUser | `index.mjs:10029` |
| `POST` | `/auth/2fa/recovery-codes` | requireUser | `index.mjs:10041` |
| `GET` | `/auth/profile` | requireUser | `index.mjs:10054` |
| `POST` | `/auth/logout` | requireUser | `index.mjs:10061` |
| `GET` | `/auth/sessions` | requireUser | `index.mjs:10179` |
| `POST` | `/auth/sessions/:param/revoke` | requireUser | `index.mjs:10190` |
| `POST` | `/auth/activation/authorize` | Public / Token-Gated | `index.mjs:10221` |
| `POST` | `/auth/activation/set-password` | requireActivationSession | `index.mjs:10235` |
| `POST` | `/auth/change-password` | requireUser | `index.mjs:10268` |
| `GET` | `/ekyc/lan-info` | requireUser | `index.mjs:10312` |
| `POST` | `/ekyc/session` | requireUser | `index.mjs:10331` |
| `POST` | `/ekyc/session/:token/verify` | Public / Token-Gated | `index.mjs:10359` |
| `POST` | `/ekyc/session/:token/connect` | Public / Token-Gated | `index.mjs:10417` |
| `POST` | `/ekyc/withdraw` | requireUser | `index.mjs:10427` |
| `GET` | `/ekyc/session/:token/status` | requireUser | `index.mjs:10447` |
| `GET` | `/users` | requireAdmin | `index.mjs:16905` |
| `POST` | `/users` | requireAdmin | `index.mjs:16918` |
| `GET` | `/users/:param` | requireUser, requireAdmin | `index.mjs:16926` |
| `PATCH` | `/users/:param` | requireUser, requireAdmin | `index.mjs:16926` |
| `DELETE` | `/users/:param` | requireUser, requireAdmin | `index.mjs:16926` |

## III. Nhân sự, Chấm công, Tiền lương, Hợp đồng và Tuyển dụng (HR & Payroll) (32 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `GET` | `/public/recruitment/jobs` | Public / Token-Gated | `index.mjs:9318` |
| `GET` | `/public/recruitment/jobs/:param` | Public / Token-Gated | `index.mjs:9329` |
| `POST` | `/public/recruitment/jobs/:param/applications` | requireFileAccess (via normalizeCollectionRecord) | `index.mjs:9339` |
| `POST` | `/attendance/check-in` | requireUser | `index.mjs:10479` |
| `GET` | `/contracts` | requireUser | `index.mjs:15647` |
| `GET` | `/attendance/leave-entitlement` | requireAdmin | `index.mjs:15661` |
| `POST` | `/attendance/leave-carryover` | requireAdmin | `index.mjs:15671` |
| `GET` | `/employees/me/leave-balance` | requireUser | `index.mjs:15697` |
| `POST` | `/contracts/termination-settlement` | requireAdmin | `index.mjs:15720` |
| `POST` | `/contracts` | requireAdmin | `index.mjs:15727` |
| `GET` | `/contracts/:param` | requireUser, requireAdmin | `index.mjs:15842` |
| `PUT` | `/contracts/:param` | requireUser, requireAdmin | `index.mjs:15842` |
| `PATCH` | `/contracts/:param` | requireUser, requireAdmin | `index.mjs:15842` |
| `DELETE` | `/contracts/:param` | requireUser, requireAdmin | `index.mjs:15842` |
| `POST` | `/contracts/:param/sign` | requireUser | `index.mjs:16007` |
| `GET` | `/employees` | requireUser | `index.mjs:16323` |
| `POST` | `/employees` | requireAdmin | `index.mjs:16335` |
| `GET` | `/hr/foreign-workers/report` | requireAdmin | `index.mjs:16557` |
| `GET` | `/attendance/timesheet-suggestion` | requireAdmin | `index.mjs:16601` |
| `GET` | `/attendance/holidays` | requireUser | `index.mjs:16617` |
| `GET` | `/employees/me/payslips` | requireUser | `index.mjs:16729` |
| `GET` | `/employees/me/assets` | requireUser | `index.mjs:16736` |
| `POST` | `/employees/me/payslips/:param/confirm` | requireUser | `index.mjs:16743` |
| `GET` | `/employees/:param/storage-quota` | requireUser, requireAdmin | `index.mjs:16764` |
| `PUT` | `/employees/:param/storage-quota` | requireUser, requireAdmin | `index.mjs:16764` |
| `GET` | `/employees/me` | requireUser | `index.mjs:16783` |
| `PATCH` | `/employees/me` | requireUser | `index.mjs:16790` |
| `GET` | `/employees/:param` | requireUser, requireAdmin | `index.mjs:16799` |
| `PATCH` | `/employees/:param` | requireUser, requireAdmin | `index.mjs:16799` |
| `DELETE` | `/employees/:param` | requireUser, requireAdmin | `index.mjs:16799` |
| `POST` | `/employees/:param/activation` | requireAdmin | `index.mjs:16840` |
| `POST` | `/employees/:param/password` | requireUser | `index.mjs:16866` |

## IV. Tax Hub Open API v1, Hóa đơn Điện tử và Cổng Ngân hàng (SePay / Pay2S) (43 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `GET` | `/tax-hub/openapi.json` | Public / Token-Gated | `taxHub.mjs:2613` |
| `POST` | `/integrations/sepay/webhook` | verifySePayWebhook | `taxHub.mjs:2621` |
| `POST` | `/integrations/pay2s/webhook` | verifyPay2SWebhook | `taxHub.mjs:2643` |
| `GET` | `/tax-hub/rules` | authenticateOpenApi | `taxHub.mjs:2665` |
| `POST` | `/tax-hub/quote` | authenticateOpenApi | `taxHub.mjs:2694` |
| `POST` | `/tax-hub/events` | authenticateOpenApi | `taxHub.mjs:2703` |
| `POST` | `/tax-hub/events/batch` | authenticateOpenApi | `taxHub.mjs:2719` |
| `GET` | `/tax-hub/events` | authenticateOpenApi | `taxHub.mjs:2745` |
| `POST` | `/tax-hub/invoices/request` | authenticateOpenApi | `taxHub.mjs:2797` |
| `GET` | `/tax-hub/invoices/:param(/(pdf|xml))?` | authenticateOpenApi | `taxHub.mjs:2820` |
| `GET` | `/tax-hub/reports/summary` | authenticateOpenApi | `taxHub.mjs:2853` |
| `GET` | `/tax-hub/reports/vat` | authenticateOpenApi | `taxHub.mjs:2864` |
| `GET` | `/tax-hub/intermediary/receivables` | authenticateOpenApi | `taxHub.mjs:2893` |
| `GET` | `/tax-hub/reports/marketplace-withholding` | authenticateOpenApi | `taxHub.mjs:2900` |
| `GET` | `/tax-hub/reconciliation` | authenticateOpenApi | `taxHub.mjs:2950` |
| `GET` | `/tax-hub/policy` | requireAdmin | `taxHub.mjs:2986` |
| `PUT` | `/tax-hub/policy` | requireAdmin | `taxHub.mjs:2996` |
| `POST` | `/tax-hub/policy/reset` | requireAdmin | `taxHub.mjs:3004` |
| `POST` | `/tax-hub/policy/versions/(\d+)/restore` | requireAdmin | `taxHub.mjs:3012` |
| `GET` | `/tax-hub/apps` | requireAdmin | `taxHub.mjs:3026` |
| `POST` | `/tax-hub/apps` | requireAdmin | `taxHub.mjs:3032` |
| `POST` | `/tax-hub/apps/:param/rotate-key` | requireAdmin | `taxHub.mjs:3068` |
| `PATCH` | `/tax-hub/apps/:param` | requireAdmin | `taxHub.mjs:3083` |
| `DELETE` | `/tax-hub/apps/:param` | requireAdmin | `taxHub.mjs:3083` |
| `GET` | `/integrations/sepay/config` | requireAdmin | `taxHub.mjs:3113` |
| `PUT` | `/integrations/sepay/config` | requireAdmin | `taxHub.mjs:3119` |
| `POST` | `/integrations/sepay/sync-bank` | requireAdmin | `taxHub.mjs:3127` |
| `POST` | `/integrations/sepay/test-einvoice` | requireAdmin | `taxHub.mjs:3144` |
| `GET` | `/integrations/pay2s/config` | requireAdmin | `taxHub.mjs:3167` |
| `PUT` | `/integrations/pay2s/config` | requireAdmin | `taxHub.mjs:3173` |
| `POST` | `/integrations/pay2s/sync-bank` | requireAdmin | `taxHub.mjs:3181` |
| `GET` | `/tax-hub/bank-transactions` | requireAdmin | `taxHub.mjs:3199` |
| `POST` | `/tax-hub/reconcile` | requireAdmin | `taxHub.mjs:3214` |
| `POST` | `/tax-hub/bank-transactions/:param/match` | requireAdmin | `taxHub.mjs:3222` |
| `POST` | `/tax-hub/intermediary/settle` | requireAdmin | `taxHub.mjs:3315` |
| `PATCH` | `/tax-hub/events/:param/nature` | requireAdmin | `taxHub.mjs:3334` |
| `POST` | `/tax-hub/intermediary/import-csv` | requireAdmin | `taxHub.mjs:3435` |
| `POST` | `/tax-hub/intermediary/record-fee-invoice` | requireAdmin | `taxHub.mjs:3452` |
| `POST` | `/tax-hub/ledger/sync` | requireAdmin | `taxHub.mjs:3518` |
| `POST` | `/tax-hub/migration/reclassify-legacy` | requireAdmin | `taxHub.mjs:3533` |
| `GET` | `/tax-hub/einvoices/unified` | requireAdmin | `taxHub.mjs:3552` |
| `POST` | `/tax-hub/einvoices/:param/(issue|sync|adjust|replace)` | requireAdmin | `taxHub.mjs:3930` |
| `GET` | `/tax-hub/htkk-export` | requireAdmin | `taxHub.mjs:4042` |

## V. Tài chính, Kế toán, Sổ cái, Sổ quỹ và Thuế (Finance & Accounting) (56 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `POST` | `/finance/chart-of-accounts/templates/import` | requireAdmin | `index.mjs:10567` |
| `POST` | `/finance/chart-of-accounts(/:param)?` | requireAdmin | `index.mjs:10576` |
| `PATCH` | `/finance/chart-of-accounts(/:param)?` | requireAdmin | `index.mjs:10576` |
| `DELETE` | `/finance/chart-of-accounts(/:param)?` | requireAdmin | `index.mjs:10576` |
| `GET` | `/finance/tax/estimate` | requireAdmin | `index.mjs:10648` |
| `GET` | `/finance/accounting-transitions/tt132-to-tt58` | requireAdmin | `index.mjs:10703` |
| `POST` | `/finance/(documents|asset-disposals|inventory-transactions|inventory-provisions)/:param/ledger-entry` | requireAdmin | `index.mjs:10723` |
| `GET` | `/finance/costing/runs` | requireAdmin | `index.mjs:10784` |
| `POST` | `/finance/costing/runs` | requireAdmin | `index.mjs:10790` |
| `GET` | `/finance/inventory/provisions` | requireAdmin | `index.mjs:10819` |
| `POST` | `/finance/inventory/provisions` | requireAdmin | `index.mjs:10825` |
| `GET` | `/finance/inventory/ledger-reconciliation` | requireAdmin | `index.mjs:10874` |
| `GET` | `/finance/ledger-postings` | requireAdmin | `index.mjs:10886` |
| `POST` | `/finance/general-ledger/entries` | requireAdmin | `index.mjs:10893` |
| `POST` | `/finance/general-ledger/close` | requireAdmin | `index.mjs:10952` |
| `GET` | `/finance/payment-accounts` | requireAdmin | `index.mjs:12559` |
| `GET` | `/finance/payments` | requireUser | `index.mjs:12566` |
| `POST` | `/finance/payments` | requireUser | `index.mjs:12588` |
| `POST` | `/finance/payments/:param/(approve|reject|execute)` | requireAdmin | `index.mjs:12660` |
| `GET` | `/finance/cash-categories` | requireAdmin | `index.mjs:12830` |
| `POST` | `/finance/cash-categories` | requireAdmin | `index.mjs:12843` |
| `POST` | `/finance/loans/:param/schedule-adjustments` | requireAdmin | `index.mjs:12868` |
| `POST` | `/finance/loans/:param/events` | requireAdmin | `index.mjs:12967` |
| `GET` | `/finance/overview` | requireAdmin | `index.mjs:13143` |
| `GET` | `/finance/cash-transactions` | requireAdmin | `index.mjs:13272` |
| `POST` | `/finance/cash-transactions` | requireAdmin, requireFileAccess (via resolveCashAttachments) | `index.mjs:13350` |
| `POST` | `/finance/documents/:param/salesperson` | requireAdmin | `index.mjs:13384` |
| `POST` | `/finance/documents/:param/payments` | requireAdmin | `index.mjs:13412` |
| `POST` | `/finance/advances/:param/(disburse|settle)` | requireAdmin | `index.mjs:13459` |
| `POST` | `/finance/bank-statements/:param/lines/:param/post` | requireAdmin | `index.mjs:13531` |
| `POST` | `/finance/cash-transactions/:param/approve` | requireAdmin | `index.mjs:13582` |
| `GET` | `/finance/cash-count-book-balance` | requireCollectionActor | `index.mjs:13603` |
| `POST` | `/finance/cash-counts/:param/approve` | requireCollectionActor | `index.mjs:13623` |
| `PATCH` | `/finance/cash-transactions/:param` | requireAdmin, requireFileAccess (via resolveCashAttachments) | `index.mjs:13664` |
| `GET` | `/finance/internal-transfers` | requireAdmin | `index.mjs:13717` |
| `POST` | `/finance/internal-transfers` | requireAdmin | `index.mjs:13724` |
| `POST` | `/finance/internal-transfers/:param/cancel` | requireAdmin | `index.mjs:13791` |
| `POST` | `/finance/inventory/transactions/:param/shipment-status` | requireAdmin | `index.mjs:13821` |
| `POST` | `/finance/inventory/transactions/:param/returns` | requireAdmin | `index.mjs:13847` |
| `POST` | `/finance/inventory/transactions` | requireAdmin | `index.mjs:13856` |
| `GET` | `/finance/payroll/posted-periods` | requireAdmin | `index.mjs:14311` |
| `POST` | `/finance/payroll/:param/disburse` | requireAdmin | `index.mjs:14319` |
| `POST` | `/finance/sales/promotion-preview` | requireAdmin | `index.mjs:14545` |
| `GET` | `/finance/document-references` | requireAdmin | `index.mjs:14557` |
| `GET` | `/finance/documents` | requireAdmin | `index.mjs:14615` |
| `POST` | `/finance/documents` | requireAdmin | `index.mjs:14678` |
| `POST` | `/finance/sales/:param/customer` | requireAdmin | `index.mjs:14823` |
| `POST` | `/finance/payroll/calculate` | requireAdmin | `index.mjs:14849` |
| `GET` | `/finance/bank-accounts` | requireAdmin | `index.mjs:15022` |
| `POST` | `/finance/bank-accounts` | requireAdmin | `index.mjs:15030` |
| `GET` | `/finance/casual-income` | requireAdmin | `index.mjs:16345` |
| `GET` | `/finance/contractor-taxes` | requireAdmin | `index.mjs:16401` |
| `GET` | `/finance/pit-vouchers` | requireUser | `index.mjs:16463` |
| `GET` | `/finance/pit-declaration` | requireAdmin | `index.mjs:16575` |
| `GET` | `/finance/pit-finalization` | requireUser | `index.mjs:16651` |
| `POST` | `/finance/pit-finalization` | requireUser | `index.mjs:16651` |

## VI. Quản trị Khách hàng và Đối tác Đa vai trò (CRM) (9 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `GET` | `/crm/commissions` | requireAdmin | `index.mjs:14650` |
| `POST` | `/crm/commissions/close` | requireAdmin | `index.mjs:14659` |
| `GET` | `/crm/loyalty` | requireAdmin | `index.mjs:15055` |
| `POST` | `/crm/loyalty/entries` | requireAdmin | `index.mjs:15070` |
| `POST` | `/crm/loyalty/entries/:param/(fulfill|cancel)` | requireAdmin | `index.mjs:15140` |
| `GET` | `/crm/contacts/check-duplicate` | requireAdmin | `index.mjs:15190` |
| `GET` | `/crm/contacts` | requireAdmin | `index.mjs:15212` |
| `PATCH` | `/crm/contacts/:param` | requireAdmin | `index.mjs:15223` |
| `POST` | `/crm/contacts` | requireAdmin | `index.mjs:15271` |

## VII. Tài sản, Kho vận và Danh mục Dịch vụ (Assets & Operations) (6 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `POST` | `/assets/depreciation-runs` | requireAdmin (via runAssetDepreciationBatch) | `index.mjs:9428` |
| `POST` | `/assets/allocations` | requireAdmin | `index.mjs:13866` |
| `POST` | `/assets/repairs` | requireAdmin | `index.mjs:13993` |
| `POST` | `/assets/transfers` | requireAdmin | `index.mjs:14141` |
| `GET` | `/assets/licenses` | requireAdmin | `index.mjs:14231` |
| `POST` | `/assets/licenses` | requireAdmin | `index.mjs:14231` |

## VIII. Tệp tin, Văn bản, Công việc và Quy trình (Files, Docs, Tasks & Workflows) (38 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `GET` | `/files/share/:param` | Public / Token-Gated | `index.mjs:11811` |
| `GET` | `/files/share/:param/download` | Public / Token-Gated | `index.mjs:11822` |
| `GET` | `/files/:param/share` | requireUser, requireFileAccess | `index.mjs:11853` |
| `POST` | `/files/:param/share` | requireUser, requireFileAccess | `index.mjs:11853` |
| `PATCH` | `/files/:param/share` | requireUser, requireFileAccess | `index.mjs:11853` |
| `GET` | `/files/:param/download` | requireUser | `index.mjs:11890` |
| `PUT` | `/files/:param/content` | requireUser, requireFileAccess | `index.mjs:11920` |
| `GET` | `/files` | requireUser, requireFileAccess | `index.mjs:11938` |
| `POST` | `/files/folders` | requireUser, requireFileAccess (via ensureDirectoryWriteAccess) | `index.mjs:11975` |
| `POST` | `/files/upload` | requireUser, requireFileAccess (via ensureDirectoryWriteAccess) | `index.mjs:12000` |
| `PATCH` | `/files/:param` | requireUser, requireFileAccess | `index.mjs:12058` |
| `POST` | `/files/:param/(move|copy)` | requireUser, requireFileAccess, requireFileAccess (via ensureDirectoryWriteAccess) | `index.mjs:12077` |
| `DELETE` | `/files/:param` | requireUser, requireFileAccess | `index.mjs:12121` |
| `GET` | `/tasks/assignees` | requireUser | `index.mjs:15311` |
| `GET` | `/tasks` | requireUser | `index.mjs:15326` |
| `POST` | `/tasks` | requireUser | `index.mjs:15356` |
| `GET` | `/tasks/:param` | requireUser | `index.mjs:15404` |
| `DELETE` | `/tasks/:param` | requireUser | `index.mjs:15413` |
| `PATCH` | `/tasks/:param` | requireUser | `index.mjs:15432` |
| `POST` | `/tasks/:param/reports` | requireUser | `index.mjs:15496` |
| `PATCH` | `/tasks/:param/checklists/:param` | requireUser | `index.mjs:15527` |
| `POST` | `/tasks/:param/comments` | requireUser | `index.mjs:15556` |
| `GET` | `/documents` | requireUser | `index.mjs:17083` |
| `POST` | `/documents` | requireUser | `index.mjs:17109` |
| `GET` | `/documents/:param/events` | requireUser, requireDocumentAccess | `index.mjs:17156` |
| `POST` | `/documents/:param/presence` | requireUser, requireDocumentAccess | `index.mjs:17197` |
| `GET` | `/documents/:param` | requireUser, requireDocumentAccess | `index.mjs:17220` |
| `PATCH` | `/documents/:param` | requireUser, requireDocumentAccess | `index.mjs:17220` |
| `DELETE` | `/documents/:param` | requireUser, requireDocumentAccess | `index.mjs:17220` |
| `POST` | `/documents/:param/operations` | requireUser, requireDocumentAccess | `index.mjs:17286` |
| `POST` | `/documents/:param/snapshots` | requireUser, requireDocumentAccess | `index.mjs:17341` |
| `GET` | `/documents/:param/history` | requireUser, requireDocumentAccess | `index.mjs:17359` |
| `GET` | `/documents/:param/comments` | requireUser, requireDocumentAccess | `index.mjs:17375` |
| `POST` | `/documents/:param/comments` | requireUser, requireDocumentAccess | `index.mjs:17375` |
| `PATCH` | `/documents/:param/comments/:param` | requireUser, requireDocumentAccess | `index.mjs:17423` |
| `DELETE` | `/documents/:param/comments/:param` | requireUser, requireDocumentAccess | `index.mjs:17423` |
| `POST` | `/documents/:param/share` | requireUser, requireDocumentAccess | `index.mjs:17475` |
| `GET` | `/documents/:param/members` | requireUser, requireDocumentAccess | `index.mjs:17498` |

## IX. Bộ lưu trữ Động (Canonical Collections API) (7 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `GET` | `/collections/:param` | requireCollectionActor | `index.mjs:11087` |
| `PUT` | `/collections/:param` | requireCollectionActor, requireFileAccess (via normalizeCollectionRecord) | `index.mjs:11166` |
| `POST` | `/collections/:param` | requireCollectionActor, requireFileAccess (via normalizeCollectionRecord) | `index.mjs:11235` |
| `POST` | `/collections/:param/:param` | requireCollectionActor, requireFileAccess (via normalizeCollectionRecord) | `index.mjs:11278` |
| `GET` | `/collections/:param/:param` | requireCollectionActor, requireFileAccess (via normalizeCollectionRecord) | `index.mjs:11307` |
| `DELETE` | `/collections/:param/:param` | requireCollectionActor, requireFileAccess (via normalizeCollectionRecord) | `index.mjs:11307` |
| `PATCH` | `/collections/:param/:param` | requireCollectionActor, requireFileAccess (via normalizeCollectionRecord) | `index.mjs:11307` |

## X. Endpoints Bổ trợ khác (Other) (9 endpoints)

| Method | Path (sau `/api/v1`) | Auth Middleware / Guard | Nguồn |
|---|---|---|---|
| `POST` | `/document-notes/:param/remind` | requireAdmin | `index.mjs:12205` |
| `POST` | `/audit-events` | requireUser | `index.mjs:12542` |
| `GET` | `/employee-proposals` | requireUser | `index.mjs:15570` |
| `POST` | `/employee-proposals` | requireUser | `index.mjs:15594` |
| `GET` | `/employee-proposals/:param` | requireUser | `index.mjs:15610` |
| `PATCH` | `/employee-proposals/:param/review` | requireAdmin | `index.mjs:15622` |
| `GET` | `/marketing/onboarding` | requireAdmin | `index.mjs:16080` |
| `PUT` | `/marketing/onboarding` | requireAdmin | `index.mjs:16080` |
| `GET` | `/master-data/dependencies` | requireUser | `index.mjs:17518` |

## Lịch sử công nợ chứng từ bán và mua

`GET /finance/documents?documentType=sale&debtHistory=1` hoặc `documentType=purchase` yêu cầu quyền quản trị và không dùng kèm bộ lọc `subtype`. Mỗi chứng từ có thêm `debtHistory.eligible` theo điều kiện ghi nhận hiện tại và `debtHistory.payments` là danh sách gồm mã phiếu `code`, ngày hiệu lực `date`, số tiền nguyên dương `amount` và loại `kind` (`payment` hoặc `clearing`). Giá trị `null` báo thiếu căn cứ xác định lịch sử, khác danh sách rỗng đã đối chiếu. Chứng từ điều chỉnh có lịch sử hoàn tiền riêng và liên kết với bản gốc qua `adjustsDocumentId`. Bỏ tham số để lấy phản hồi cũ.

## Trạng thái hồ sơ BHXH

Khi tạo hoặc sửa từng hồ sơ trên `/collections/insurance_adjustments` và `/collections/insurance_regimes`, API chỉ nhận trạng thái nội bộ ban đầu (Chờ nộp đối với D02, Đang thẩm định đối với HSB) và ngày giải ngân trống. Gửi kèm kết quả sẽ nhận 422. Không cho thay cả danh sách bằng PUT hoặc sửa, xóa hồ sơ đã ghi kết quả (409). Khôi phục từ thùng rác dùng bản lưu của máy chủ. Cổng ký và biên nhận điện tử có trạng thái riêng.

## Căn cứ thời gian hưởng BHXH của lao động doanh nghiệp

Triển khai web, API và cổng HR cùng phiên bản. Khi tạo hoặc sửa hồ sơ trong `insurance_regimes`, ngoài các trường chung, bổ sung thông tin theo loại. Dữ liệu loại khác bị loại bỏ. Không tự suy ra số tháng đóng, điều kiện lao động hoặc số con. Các trường mới có giá trị được đưa vào nội dung ký JSON và XML. Hồ sơ cũ chưa có các trường này vẫn đọc được. Khi cập nhật cần khai bổ sung.

| Loại | Bắt buộc |
| --- | --- |
| Ốm đau ngắn ngày | `contributionMonths` nguyên không âm và `workCondition` là `normal` hoặc `special`. Tách số ngày làm việc theo năm dương lịch. |
| Thai sản khi sinh con | `birthDate` dạng YYYY-MM-DD, `previousLivingChildren` nguyên không âm và `childrenCount` nguyên dương. Chấp nhận tên cũ Thai sản (6 tháng) ở đầu vào với cùng căn cứ. |
| Dưỡng sức sau sinh | `recoveryCase` là `multiple`, `surgery` hoặc `other`. |
| Khám thai định kỳ | `visitNumber` từ 1 đến 5, do đơn vị đối chiếu trong từng thai kỳ. |

Báo tăng mới tại `insurance_adjustments` có ngày thuộc diện tham gia `participationDate` tùy chọn, cùng tháng áp dụng. Nếu đã khai ngày nộp mà thiếu ngày này, hệ thống cảnh báo không đủ căn cứ kiểm tra thời hạn.

## Sổ phép và đơn nghỉ ngày 20/12/2026

- `POST /collections/leave_requests` và `PATCH /collections/leave_requests/:key` kiểm tra nhân viên, loại nghỉ, ngày đầu và cuối, tổng ngày, lý do và trạng thái. Đơn phép năm phải thuộc một năm theo cấu trúc sổ. Khi tạo, sửa hoặc duyệt, số khả dụng bằng số còn lại trừ các đơn phép năm khác đang chờ của đúng nhân viên và năm. Từ chối không trừ phép. Không tự phân bổ lại đơn lịch sử.
- `GET /employees/me/leave-balance?year=YYYY` trả `remaining` sau khi trừ đã dùng và đã chuyển đi, `pendingDays` là phần chờ duyệt trong số còn lại. Chưa có sổ thì số tính từ hợp đồng chỉ là tạm tính.
- `attendance_leave_summary` chỉ quản trị viên được điều chỉnh từng sổ. Trả 405 khi thay toàn bộ hoặc xóa, 422 nếu đổi người hoặc năm, giảm đã dùng dưới số ngày đã duyệt, giảm số còn lại dưới số ngày chờ hoặc sửa số chuyển từ sổ năm trước.
- `POST /attendance/leave-carryover` cho xem trước bằng `preview`. Khi ghi cần `basis`, tính lại trong cùng giao dịch với hai sổ và nhật ký. Dòng có số chuyển tiếp ở năm đích trả `status=error` để đối chiếu, bỏ qua khi ghi. Nếu không còn dòng có thể chuyển thì trả 422.

## Chọn chế độ kế toán ngày 20/12/2026

`PUT /system/company-profile` dùng ngày hiện tại ở Việt Nam và tháng, ngày bắt đầu năm tài chính để xác định kỳ đang áp dụng. Hồ sơ `household_business` có thể chọn `TT58` từ kỳ bắt đầu ngày 01/07/2026 trở đi, ngoài lựa chọn TT152. Không áp đặt phương pháp thuế TNDN lên hộ chọn TT58. API lưu `citMethod` rỗng trong trường hợp này. Với doanh nghiệp siêu nhỏ chọn TT58 vẫn phải khai phương pháp thuế GTGT và TNDN phù hợp để hoàn thành hồ sơ.

Hộ đã cấu hình cơ sở kế toán đổi sang hoặc rời TT58 phải dùng ngày đầu kỳ mới, sau ngày hiệu lực cũ và khớp kỳ đã lưu. Sai kỳ trả 422. Giữ kiểm tra phiên bản và sổ cái hiện có. Hộ gọi `GET /finance/accounting-transitions/tt132-to-tt58` bị từ chối với 409 vì đây là chuyển số dư doanh nghiệp.

## Nghỉ khi vợ sinh con ngày 20/12/2026

`POST /collections/leave_requests` và `PATCH /collections/leave_requests/:key` với `leaveType` là `Nghỉ chăm vợ sinh con` yêu cầu `birthDate` theo ngày ISO, `childrenCount` nguyên dương và `birthCase` thuộc các trường hợp sau.

| Giá trị | Căn cứ người lập đơn khai | Ngày làm việc |
| --- | --- | --- |
| `standard` | Sinh một con thông thường | 5 |
| `special` | Sinh một con phải phẫu thuật hoặc dưới 32 tuần | 7 |
| `second` | Sinh một con từ 01/07/2026 khi vợ đã có một con đẻ còn sống | 10 |
| `multiple` | Sinh từ hai con, không phẫu thuật | 10 cộng 3 mỗi con từ con thứ ba |
| `multipleSurgery` | Sinh từ hai con, phải phẫu thuật | 14 cộng 3 mỗi con từ con thứ ba |

Máy chủ kiểm tra lại khi duyệt. Mỗi đợt bắt đầu từ ngày sinh đến hết ngày thứ 60, có thể kết thúc sau đó. Đơn cùng nhân viên và ngày sinh cần thống nhất số con và trường hợp, không trùng khoảng nghỉ, không vượt tổng số ngày đã duyệt và đang chờ cộng với đợt này. Trả 422 khi sai. Bỏ qua đơn bị từ chối và chính đơn đang sửa. Không trừ quỹ phép năm. Xóa ba trường riêng khỏi loại đơn khác khi chuẩn hóa. Đơn cũ thiếu căn cứ có thể từ chối để lập lại, không tự sửa đơn đã duyệt.

## 2026-12-21 - Đối chiếu khế ước

- Ghi khế ước và POST /finance/loans/:key/events kiểm tra nhóm tài khoản gốc theo TT99, TT133. Sai nhóm trả 422 kể cả khi dùng tài khoản đang hoạt động.
- GET /finance/loans/maturity-split nhận asOfDate dạng YYYY-MM-DD, mặc định ngày Việt Nam. Bỏ qua sự kiện và phát sinh sổ sau ngày này. Trường gl341BalanceVnd giữ tên cũ, chỉ tính dư Có thuần 3411 và chi tiết, loại 3412. Mã báo cáo quản trị QT-VAY giữ nguyên định danh loans_maturity.

## 2026-12-21 - Lịch trả nợ theo ngày

GET /finance/loans/maturity-split bổ sung items[].unallocatedPrincipal và summary.totalBorrowUnallocatedVnd. Dư gốc chưa đủ căn cứ phân kỳ vẫn nằm trong tổng đối chiếu, không đưa vào dự báo theo ngày. POST /finance/loans/:key/events trả 422 nếu trả trước giải ngân hoặc làm âm dư gốc tại một ngày ghi sổ. Trả nợ trước hiệu lực lịch hiện hành và ghi đè lịch sử điều chỉnh bị chặn với 409.

## 2026-12-21 - Kỳ trả thu nhập tiền lương

- 05/KK-TNCN, quyết toán năm, chứng từ khấu trừ và XML 05_KK_TNCN, 05_QTT_TNCN lấy ngày trả từ các đợt chi hoặc ngày chi của phiếu đã thanh toán. Không suy từ tháng công hay thời điểm cập nhật. Số lần trả tính theo đợt, số tháng nhận lương tính theo tháng riêng biệt.
- Phiếu trả một phần hoặc các đợt nằm cả trong lẫn ngoài khoảng được hỏi trả 422 nếu chưa đủ dữ liệu phân bổ. Phiếu đã trả thiếu ngày hợp lệ cần đối chiếu trước khi lập hồ sơ. Phiếu chưa chi và bản nháp không cộng vào thu nhập.
- API chung không nhận trạng thái thanh toán, ngày chi, số đã trả, số còn lại hay danh sách đợt chi do máy khách tự khai. Khóa sửa trực tiếp cả phiếu đã chi một phần.

## 2026-12-21 - Trích và trả lãi khế ước

- POST /finance/loans/:key/accrue-interest yêu cầu ADMIN và PIN. amount là số nguyên dương, entryDate mặc định ngày Việt Nam, period dạng YYYY-MM mặc định theo entryDate, description tùy chọn. Nợ TK 635 hoặc chi tiết theo khế ước, Có TK 335. Chỉ một lần trích còn hiệu lực mỗi tháng. Trả 201 kèm record, 422 nếu sai kỳ, số tiền, tài khoản hoặc thiếu dư gốc, 409 nếu trùng hay cần đối chiếu.
- POST /finance/loans/:key/events trả event.interestAllocations gồm entryKey và amount của từng khoản trích được thanh toán. Phiếu chi, bút toán và phân bổ ghi cùng giao dịch. Chặn đảo riêng phiếu tiền gắn khế ước và khoản trích đã chi. Lịch mới không được thấp hơn tổng lãi đã trả và còn trích.

## 2026-12-21 - Đối chiếu thuế theo từng hóa đơn

GET /tax-hub/vat-three-way-reconcile dùng from, to và toàn bộ ứng dụng. appCode riêng trả 422 do không cùng phạm vi với sổ. output.discrepancyCount và discrepancySample gồm tối đa 25 mẫu có invoiceSeries, invoiceNumber, vatAmount, ledgerVat, difference. Ưu tiên mã hóa đơn, chỉ dùng số chứng từ khi nhận diện duy nhất. Giữ unpostedCount và unpostedSample cho trường hợp chưa ghép được số thuế khác không. Mỗi bút toán đảo lấy loại nghiệp vụ của bút toán gốc và ngày của bản đảo.

## 2026-12-21 - Bảo toàn lịch sử đồng bộ hóa đơn

POST /tax-hub/einvoices/sync-to-ledger giữ quyền hiện hành. Trả postedCount, skippedCount, totalInvoices, reversedCount theo số dòng đảo, reviewCount theo số mã hóa đơn cần đối chiếu và reviewInvoiceIds tối đa 50 mã. removedReplacedCount giữ tương thích và bằng 0. Thao tác ghi sổ, đảo và đánh dấu bản gốc cùng giao dịch. Không suy ngày hạch toán từ ngày tạo bản ghi khi thiếu ngày phát hành.

## 2026-12-21 - Nguồn tính bảng kê GTGT

GET /tax-hub/vat-three-way-reconcile bổ sung output.registerDiscrepancyCount và registerDiscrepancySample. Tối đa 25 nhóm theo giao dịch hoặc hóa đơn độc lập. Mỗi nhóm có key, date, reference, appCode, source, invoices, invoiceVat, registerVat và difference bằng invoiceVat trừ registerVat. Không cộng lặp giá trị giao dịch khi nhiều hóa đơn cùng event_id. Các API tổng hợp khác không trả danh sách nguồn tính.

## 2026-12-25 - Trạng thái ghi sổ hóa đơn

GET /tax-hub/einvoices/unified và GET /tax-hub/einvoices/:id/links kiểm tra dòng Sổ Cái còn hiệu lực. postingStatus bằng posted khi tìm thấy ít nhất một dòng, links.ledgerEntryKey lấy khóa đầu tiên trong links.glEntryKeys. Nếu không có, khóa rỗng và danh sách rỗng. summary.isPostedToGl dựa trên glEntries. Phiếu thu hoàn thành, cờ đồng bộ, liên kết treo, dòng nháp, dòng đã đảo và dòng đảo không tự xác nhận ghi sổ. Giữ các dòng cũ thiếu trạng thái khi có tham chiếu trực tiếp. Không đổi quyền hoặc tham số.

## 2026-12-25 - Xử lý nhanh ngày lập và tiền thuế

GET /alerts/:id/prefill trả navigate_invoice_review khi cảnh báo ngày lập ở tương lai hoặc khi không có bản nháp đơn giản đủ điều kiện tính lại. Trên POST /alerts/:id/quick-resolve, fix_einvoice_future_date và thao tác ghi từ chế độ rà soát trả 409. fix_einvoice_vat_math chỉ nhận đúng cảnh báo, hóa đơn nháp chưa cấp mã, tổng dương, tối đa một dòng hàng với số lượng một. Chọn thuế suất 0, 5, 8 hoặc 10 theo lựa chọn sẵn có. Sai đầu vào trả 422, trạng thái không phù hợp trả 409. Lỗi trong lô hoàn tác toàn bộ thao tác. Không thay đổi quyền truy cập.

## 2026-12-25 - Nháp thay thế và đối chiếu chứng từ

EINVOICE_REPLACEMENT_PENDING liệt kê nháp thay thế, bản chờ gửi, đang xử lý hoặc phát hành lỗi. GET /alerts/:id/prefill dùng navigate_invoice_review để mở danh sách khi không có mục đủ điều kiện sửa nhanh. EINVOICE_AMOUNT_MISMATCH đối chiếu cả sao kê và phiếu thu chi chưa hủy. Không đề xuất lập trùng nháp trong lúc chờ.

POST /alerts/:id/quick-resolve với fix_einvoice_amount_mismatch yêu cầu mã hóa đơn và actionMode. create_replacement_draft chỉ lập nháp cho hóa đơn đã phát hành đủ điều kiện, sync_draft_amount chỉ cập nhật nháp chưa cấp mã, mark_verified_rounding cần ghi chú giải trình. Nếu gửi correctTotalAmount cho một hóa đơn thì phải khớp chứng từ hiện tại. Trả 409 khi dữ liệu mâu thuẫn, hết chênh lệch, có bản thay thế đang xử lý hoặc đã phát hành. Kiểm tra lại từng hóa đơn trong giao dịch. Không tự phát hành hay tạo giao dịch thuế cho nháp.

## 2026-12-25 - Lợi nhuận tính thuế từ Sổ Cái

GET /finance/tax/estimate, /tax-hub/reports/summary và /tax-hub/cit-finalization dùng chung phát sinh kết quả kinh doanh. Chỉ sử dụng bút toán đã ghi sổ có ngày thực trong kỳ, loại số dư đầu kỳ, kết chuyển và dòng đảo của các bút toán này. Giữ dấu hoàn nhập. Doanh thu kỳ trước của Tax Hub ưu tiên cấu hình rồi đến sổ có phát sinh doanh thu, dùng sự kiện nếu thiếu nguồn sổ. xmlPayload bổ sung financialExpenses. Phụ lục XML nội bộ bổ sung chi phí tài chính, chưa kiểm định nhập HTKK.

## 2026-12-25 - Phân biệt chưa biết doanh thu và doanh thu bằng không

GET /finance/tax/estimate trả previousYearRevenue và annualizedPreviousRevenue bằng null nếu không có căn cứ kỳ trước, previousRevenueSource bằng missing, kèm yêu cầu rà soát. Giá trị 0 do người dùng khai báo vẫn là số đã biết. Ưu tiên số nhập rồi đến cấu hình toàn công ty hoặc sổ phù hợp. Số tháng hoạt động nếu gửi phải là số nguyên từ 1 đến 12. GET /tax-hub/cit-finalization bổ sung citWarning, citBasis, previousYearRevenue và previousYearRevenueSource trong summary.

## 2026-12-25 - Điều chỉnh và chốt 03/TNDN

GET /tax-hub/cit-finalization nhận năm 2024 đến 2200, trả locked, updatedAt, reportVersion và lockMismatch. Hồ sơ cũ có dòng sai trả adjustmentError cùng dữ liệu để sửa, summary và xmlPayload bằng null. PUT /tax-hub/cit-finalization/adjustments yêu cầu year, nonDeductibleItems, lossCarryforwards và provisionalTaxPaid. totalDecreaseAdjustments mặc định 0. Số tiền là số nguyên an toàn theo đồng. Mỗi năm phát sinh lỗ chỉ một dòng trước năm quyết toán, lossAmount dương, usedPrior từ 0 đến lossAmount. Khoản chi cần description và amount dương, basis tùy chọn. Gửi updatedAt của bản đã đọc, kể cả null cho năm chưa lưu. Bản cũ hoặc năm đã chốt trả 409, dữ liệu không hợp lệ trả 422.

POST /tax-hub/return-locks/lock với formCode 03_TNDN lưu số liệu quyết toán cả năm do máy chủ tính. Muốn sửa cần mở khóa có lý do. Kiểm tra và xuất XML dùng cùng năm. Truyền reportVersion khi tải XML từ hộp quyết toán để chặn thay đổi sau khi xem. Không xuất khi số liệu không khớp bản chốt hoặc bản chốt cũ chưa lưu phiên bản. Không tự thay đổi dữ liệu đã chốt.

## 2026-12-26 - Hạn quyết toán năm TNDN

GET /finance/tax/estimate trả deadline của hồ sơ quyết toán năm thông thường là ngày cuối tháng thứ ba sau kỳ, chuyển sang ngày làm việc kế tiếp khi trùng ngày nghỉ. deadlineBasis theo thời điểm áp dụng. Giữ nguyên cấu trúc phản hồi.

## 2026-12-26 - Kiểm tra đầu vào ước tính TNDN

GET /finance/tax/estimate với thuế TNDN chỉ nhận mỗi tham số previousYearRevenue, nonDeductibleExpenses, exemptIncome, lossCarryForward và taxIncentive một lần, theo đồng nguyên không âm. Bỏ trống doanh thu để lấy theo nguồn cấu hình hoặc sổ, các điều chỉnh bỏ trống mặc định 0. previousYearActiveMonths là số tháng từ 1 đến 12. Trả 422 với dữ liệu sai, phép quy năm vượt phạm vi số nguyên an toàn, lỗ chuyển kỳ này vượt thu nhập có thể bù trừ hoặc ưu đãi vượt thuế trước ưu đãi. PUT /tax-hub/policy trả 422 nếu doanh thu năm trước không hợp lệ và giữ nguyên cấu hình cũ.

## 2026-12-26 - Thu nhập miễn thuế khi quyết toán

PUT /tax-hub/cit-finalization/adjustments nhận thêm exemptIncome, số nguyên không âm theo đồng. Nếu không gửi thì giữ số đã lưu, năm chưa nhập mặc định 0. Dùng giá trị 0 để xóa số cũ. GET /tax-hub/cit-finalization trả summary.C2_exemptIncome. C1 và C4 giữ dấu, C3 chỉ dùng trong giới hạn phần dương của C1 trừ C2. XML nội bộ có thêm C2, đối chiếu C4 bằng C1 trừ C2 và C3. Thuế chỉ tính trên phần dương.

## 2026-12-26 - Khởi động dịch vụ API

Không đổi hợp đồng HTTP. Tiến trình phải mở thành công địa chỉ và cổng đã cấu hình trước khi bắt đầu lịch báo cáo, nhắc hạn và chuyển cấp phê duyệt. Nếu không mở được cổng, tiến trình khởi động thất bại.

## 2026-12-26 - Cảnh báo chứng từ chi

Giữ nguyên cấu trúc của /alerts/validate-inline, /alerts/evaluate và /alerts/:id/prefill. Ngưỡng được tra theo ngày giao dịch trong chính sách GTGT. CASH_OUT_WITHOUT_PURCHASE_DOC phản ánh khoản chi chưa liên kết chứng từ, còn INPUT_VAT_NONCASH_RISK là gợi ý kiểm tra việc chi tiền mặt. Cả hai đều cần đối chiếu với hồ sơ thực tế.

## 2026-12-26 - Xử lý INPUT_VAT_NONCASH_RISK

POST /alerts/:id/quick-resolve với dialogKind fix_noncash_threshold_risk yêu cầu chọn values.actionMode gồm mark_non_deductible, switch_to_bank hoặc cancel_voucher. Tài khoản values.bankAccountId bắt buộc khi đổi nguồn. Trả 422 khi thiếu lựa chọn hoặc sai tài khoản, 409 nếu kỳ khóa, chứng từ ngoài đơn vị, không còn đủ điều kiện hoặc đã ghi sổ mà yêu cầu hủy hay đổi nguồn. Giao dịch thất bại hoàn tác cả lô. Quyền quản trị và định dạng selectedItemIds giữ nguyên.

## 2026-12-26 - Nhận diện giao dịch ngân hàng đã có phiếu

GET /tax-hub/bank-transactions/unposted-preview và POST /tax-hub/bank-transactions/post-to-cash dùng chung điều kiện nhận diện phiếu còn hiệu lực. Nguồn bank-tx hoặc liên kết bank_to_cash_sync có status active và certainty confirmed theo hai chiều đều được tính. Với cả ids và items, giao dịch đã có phiếu được tính vào skippedCount. Giữ nguyên quyền và cấu trúc phản hồi.

## 2026-12-26 - Kiểm soát ghi sổ ngân hàng

POST /tax-hub/bank-transactions/post-to-cash nhận một trong hai danh sách ids hoặc items từ 1 đến 10.000 mã phân biệt. Khi không truyền danh sách phải xác định duy nhất tài khoản đang hoạt động bằng bankAccountId hoặc accountNumber. Không dùng danh sách trống để ghi tất cả. Ngày, trạng thái và tài khoản không hợp lệ trả 422. Lỗi kiểm tra trước khi ghi items trả violations. Nếu có dòng bị từ chối trong lúc ghi, phản hồi 422 kèm postedCount, skippedCount và results để đối chiếu những dòng đã xử lý. Từng phiếu và bút toán phải lưu cùng nhau. POST /alerts/:id/quick-resolve với create_cash_voucher xử lý cả lô trong một giao dịch, chỉ nhận sao kê còn cảnh báo tiền vào cùng đơn vị và phương thức chuyển khoản khi xử lý BANK_INFLOW_UNCLASSIFIED.

## 2026-12-26 - Kiểm tra tài khoản đối ứng từ quy tắc

GET /tax-hub/bank-transactions/unposted-preview giữ mã đã cấu hình và trả legalOk false cùng legalErrors khi mã không phải tài khoản chi tiết đang sử dụng. POST /tax-hub/bank-transactions/post-to-cash không ghi dòng lỗi, trả 422. Có thể gửi items với debitAccount và creditAccount hợp lệ sau khi đối chiếu. Không thay đổi dữ liệu lịch sử.

## 2026-12-26 - Sự kiện ví dịch vụ

POST /tax-hub/events nhận wallet.topup_paid như wallet.topup nếu không chỉ định bản chất khác. Với service_prepayment lập hóa đơn lúc hoàn thành, requestEinvoice không tạo hóa đơn khi thu. Gửi service.consumption cho phần đã thực hiện. GET /tax-hub/reports/summary phân biệt cơ sở GTGT taxableRevenue và doanh thu thực hiện realizedRevenue dùng để dự báo TNDN khi thiếu Sổ Cái.

## 2026-12-26 - Đối chiếu nguồn máy chủ và sàn

GET /tax-hub/reports/sources chỉ dành cho quản trị bằng phiên ERP. Bắt buộc from và to dạng YYYY-MM-DD, gồm cả hai ngày theo giờ Việt Nam. Trả 422 nếu sai kỳ. Mỗi phần tử sources có source, status (ok, stale quá 15 phút, missing hoặc invalid), asOf khi đọc được và rows tổng hợp theo kind, label, count, amount bằng đồng. Dòng phí sàn trả thêm gross và seller. Khoản hoàn ghi âm. Với MAM, asOf là lúc truy vấn sao kê ERP. Không trả thông tin người mua hay người bán, không lập hóa đơn, tạo bút toán hoặc cộng vào tờ khai.

Mỗi nguồn trong GET /tax-hub/reports/sources trả thêm name để giao diện dùng tên hiển thị do máy chủ cung cấp, kể cả khi nguồn đang thiếu dữ liệu.

## 2026-12-26 - Kiểm tra bằng chứng phí sàn

POST /tax-hub/einvoices/pre-issue-check trả blockingCode tương ứng lý do đầu tiên. PLATFORM_FEE_EVIDENCE_REQUIRED chặn dùng cả tiền vào KiShop làm phí sàn. Tạo từ ngân hàng, chứng từ bán hàng hoặc phát hành khi gặp lỗi trả 422, confirmWarnings không cho phép bỏ qua. POST /tax-hub/einvoices/sync-drafts-from-cash trả thêm skippedFeeEvidenceCount.

## 2026-12-26 - Đối chiếu sao kê trong chuyển tiền nội bộ

POST /finance/internal-transfers với transferMethod là Đối chiếu sao kê nhận thêm sourceReference (mã đơn nguồn), bankReference (tham chiếu sao kê tiền vào) và intermediary (người chuyển hộ). Phí bằng 0, amount là số tiền đến đích. Giữ yêu cầu requestId, ngày nhận, tài khoản nguồn và đích, nội dung, quyền ADMIN và mã PIN khi đã thiết lập. Trả 422 nếu không khớp sao kê, 409 nếu dùng lại chứng từ. Lệnh trả về có status Đã nhận theo sao kê, executionStatus statement_received, ledgerRecorded false và bankTxId. Hủy qua API hiện tại không đảo phiếu hoặc bút toán của sao kê.

## 2026-12-30 - Liên kết thanh toán đầu vào

POST và PATCH /finance/input-einvoices kiểm tra khoản chi cùng đơn vị, đúng tiền, chưa ghép vào hóa đơn khác. PATCH nhận bankTxId rỗng để tháo liên kết trước ghi sổ. Phiếu chi được xác minh từ nguồn sao kê. Trả 422 khi không khớp và 409 khi thay đổi thanh toán đã ghi sổ. Nhập XML và bảng kê chỉ tự ghép khi có đúng một kết quả đủ căn cứ.

## 2026-12-30 - Nhập chứng từ mua

Điều khoản invoiceMode bằng without_invoice nhận invoiceAbsenceReason gồm personal_asset, direct_producer, not_issued, alternative_document hoặc unknown. Trạng thái without_invoice và pending_invoice không nhận số thuế đầu vào dương hoặc cờ đủ điều kiện khấu trừ. Hóa đơn đầu vào nhập tay yêu cầu thuế suất theo ngày hoặc loại không tính thuế hợp lệ.

## 2026-12-30 - Hóa đơn đầu vào

POST /finance/input-einvoices yêu cầu ngày, thuế suất rõ ràng và số tiền khớp. Mã bên mua nếu truyền phải khớp hồ sơ. Dữ liệu thiếu hoặc sai trả 422, trùng khóa khác giá trị trả 409. Hai điểm nhập lô import-xml và import-rows giới hạn lần lượt 100 tệp và 1.000 dòng, trả 422 trước khi xử lý lô quá lớn. Lô hợp lệ trả kết quả từng lỗi trong errors, số dòng API bắt đầu từ 1. Chỉ bản trùng khớp mới tính vào skippedCount.

## 30/12/2026 - Ghi sổ hóa đơn đầu vào

POST /finance/input-einvoices/:id/post-gl trả 201 khi ghi thành công, 409 nếu đã ghi hoặc đã hủy và 422 khi tài khoản đối ứng trùng. Tách thuế từ phiếu chi dùng mode split_from_paid. PATCH không thể đổi tài khoản hay liên kết của bản đã ghi sổ.

## 30/12/2026 - Cảnh báo và tài sản

POST /finance/input-einvoices nhận assetId tùy chọn là ID gốc của tài sản. Ghi liên kết asset_acquisition cùng giao dịch, từ chối khi khác đơn vị hoặc đã có chứng từ. Yêu cầu ghi sổ qua create_or_post_input_invoice cũ trả 409. Cảnh báo hóa đơn hiện có mở trang Hóa đơn đầu vào.

## 30/12/2026 - Nhập XML nhiều mức thuế

Trong /finance/input-einvoices, items luôn là mảng. Hóa đơn XML nhiều nhóm trả vatRate bằng null cùng vatGroups gồm vatRate, subtotalAmount, vatAmount, discountAmount. Chỉ nhận phân nhóm do máy chủ đối chiếu từ XML. Dòng sai trả lỗi theo tệp. Tệp xuất vẫn giữ một hàng cho một hóa đơn.

## 30/12/2026 - Phân bổ qua liên kết chứng từ

GET /finance/input-einvoices trả allocations, allocatedAmount, remainingAmount cho từng dòng và remainingAmount cho tối đa 200 khoản chi còn tiền. PATCH cùng bankTxId và allocatedAmount nguyên dương tạo payment_settlement qua document_links. Cùng cặp và cùng tiền không ghi hai lần. Vượt nguồn hoặc hóa đơn trả 409. POST /document-links/unlink nhận linkId và reason. Hóa đơn đã ghi sổ không đổi phân bổ. Bỏ allocatedAmount giữ cách ghép toàn phần cũ.

## 30/12/2026 - Cảnh báo hợp đồng

`DOCUMENT_PENDING_REVIEW` đếm trạng thái Chờ ký và Chờ duyệt của hợp đồng. Chỉ quản trị viên nhận tổng toàn đơn vị. Prefill trả về `navigate_contract_review` và đường dẫn `/admin/documents/contracts`. Gửi quick-resolve với cảnh báo này hoặc thao tác cũ `approve_pending_documents` trả 409. Trạng thái được đánh giá lại từ hợp đồng gốc.

## 30/12/2026 - Phạm vi sự kiện

`GET /events/since` và `GET /events/stream` áp dụng quyền trước giới hạn số kết quả. Danh sách quyền rỗng chỉ cho phép sự kiện chung. Truy vấn đích danh cửa hàng ngoài quyền trả 403. Khi tạo hoặc cập nhật cấu hình cửa hàng, luồng của nhân viên đóng để kết nối lại và kiểm tra quyền mới.

## 30/12/2026 - Kỳ HTKK và phiên bản chốt

Ba thao tác kiểm tra, xuất XML và chốt dùng chung mã tháng YYYY-MM, quý YYYY-Qn hoặc năm YYYY cho mẫu năm. Chỉ truyền mã kỳ thì máy chủ tự tính ngày đầu và cuối. Từ chối ngày không hợp lệ hoặc không thuộc kỳ với 422. Chốt tháng hoặc quý yêu cầu trọn kỳ và toàn bộ ứng dụng. Máy chủ bỏ qua snapshot từ trình duyệt, tính lại dữ liệu và lưu phiên bản. Cùng mẫu chồng kỳ, mở khi chưa chốt, hoặc số liệu khác bản chốt khi kiểm tra và xuất trả 409. Bản cũ không có phiên bản cần đối chiếu và chốt lại thủ công.

## Bổ sung hồ sơ mua từ phiếu chi có sẵn

POST /finance/documents vẫn yêu cầu paidAmount bằng 0 khi tạo. Sau khi tạo hồ sơ, POST /document-links/confirm dùng sourceType cash_transaction, targetType finance_document và linkType payment_settlement để đối chiếu tiền đã trả. Gửi lại cùng liên kết, số tiền không tạo thêm phân bổ. Không tạo phiếu chi hoặc bút toán mới. Liên kết hồ sơ mua chỉ lan cờ loại chi phí khi terms.citNonDeductible là true, không dùng riêng invoiceMode without_invoice làm căn cứ loại chi phí TNDN.

## Lựa chọn thuế nhà thầu trong xử lý cảnh báo

GET /alerts/:id/prefill cho CASH_OUT_FOREIGN_FCT_REQUIRED để trống country, businessType, priceIncludesTax và vatApplicable. POST /alerts/:id/quick-resolve với dialogKind declare_foreign_contractor_tax chỉ nhận actionMode create_fct_record, foreign_vendor_self_declared hoặc not_foreign_fct. Nhánh create_fct_record yêu cầu country có giá trị, businessType trong danh mục và hai lựa chọn thuế là yes/no hoặc boolean. Thiếu hoặc sai trả 422, không tạo hồ sơ. Mã tham chiếu có thể là số Invoice, hợp đồng hoặc mã thanh toán, không xác nhận sự tồn tại của hóa đơn.

## Đề nghị cổ phần nhân viên
GET /share-offers trả tất cả cho Admin, chỉ hồ sơ của người nhận cho nhân viên. POST /share-offers dành cho Admin, nhận employeeId, unit (shares hoặc percent), value và terms. POST /share-offers/:key/reply chỉ dành cho người nhận, với status accepted hoặc declined. Trả 409 khi đã phản hồi hoặc gửi trùng đề nghị đang chờ. Không ghi sổ cổ đông.

## Yêu cầu hồ sơ
POST /collections/profile_update_requests lưu yêu cầu và thông báo cùng giao dịch. fields ánh xạ tên nhóm tới danh sách khóa trường. GET /employees/me/profile-requests chỉ trả yêu cầu chờ của chính người đăng nhập. POST /employees/me/profile-requests/:key nhận values cho trường được phép và reviewed cho mục chỉ kiểm tra. Máy chủ cập nhật hồ sơ và hoàn thành yêu cầu cùng giao dịch, từ chối sửa ngoài phạm vi.

## 2026-12-31 | Đăng nhập Google
Google Identity Services dùng popup, Client ID công khai và JavaScript origin. Không dùng Client Secret hoặc URI chuyển hướng. POST /auth/google yêu cầu chứng thực hợp lệ, email đăng nhập ERP khớp duy nhất và tài khoản hoạt động. Không tự tạo nhân viên. Giữ điều kiện tên miền, danh tính đã liên kết và xác minh hai bước.

## 2026-12-31 | Đổi email đăng nhập
Khi quản trị viên đổi email qua tài khoản hoặc hồ sơ nhân viên, ERP cập nhật các trường email đăng nhập và gỡ liên kết Google cũ. Email cá nhân độc lập. Lần đăng nhập Google tiếp theo phải xác minh đúng email mới.

## 2026-12-31 | Chọn tài khoản Google
POST /auth/google kiểm tra nonce của lần mở cửa sổ và expectedEmail nếu được gửi. Email nhập chỉ dùng để giới hạn lựa chọn. Quyền đăng nhập luôn căn cứ vào email đã xác minh trong chứng thực Google và tài khoản ERP đang hoạt động.

## 2026-12-31 | Chọn đúng email ERP
Web yêu cầu email ERP trong cửa sổ đăng nhập Google nếu ô tài khoản chưa có email hợp lệ. Mỗi lần xác nhận gửi cùng địa chỉ cho Google và API. Khi email không khớp, người dùng có thể sửa ngay trong cửa sổ.

## 2026-12-31 | Nhiều email Google cho một tài khoản
Nút Google mở trực tiếp trình xác thực, bỏ bước nhập email ở ERP. Quản trị viên xem googleEmails qua GET /employees/:id và cập nhật qua PATCH /users/:id với googleEmails và previousGoogleEmails. Mỗi địa chỉ phụ chỉ thuộc một tài khoản, xác minh và liên kết riêng theo Google sub. Gỡ địa chỉ sẽ chặn các lần đăng nhập mới bằng địa chỉ đó. Giữ nguyên email chính, quyền và xác minh hai bước.
