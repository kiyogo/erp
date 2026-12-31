# ĐẶC TẢ CƠ SỞ DỮ LIỆU (DATABASE_SCHEMA.MD)

> Tài liệu được đồng bộ trực tiếp từ `legacy/api/db.mjs`, `legacy/api/index.mjs` và `legacy/web/src`.
> Verified at commit `a79e99d` on `2026-12-08` | Tổng số bảng SQL: **38** | Tổng số scope `collection_records`: **143** (112 web + 94 API).

## Kiến trúc Dual-Database và Hợp đồng Định danh Chuẩn (Canonical ID Contract)

- **Động cơ CSDL kép**: `legacy/api/db.mjs` hỗ trợ đồng bộ 100% lược đồ giữa **SQLite** (local/dev/E2E test) và **PostgreSQL 18** (`pg`, production `appdnt`).
- **Định danh chuẩn do DB sở hữu (`serializers.mjs`)**:
  - `id`: khóa chính UUID/chuỗi bất biến do máy chủ/CSDL cấp (`users.id`, `collection_records.id`, `crm_contacts.id`, `contracts.id`, v.v.).
  - `key` (`record_key`): khóa địa chỉ bản ghi trong `collection_records` (`/api/v1/collections/:scope/:recordKey`).
  - `serializeCollectionRecord` luôn áp `id: row.id`, `key: row.record_key` **SAU** khi giải nén `payload_json` và tước bỏ `id`/`key` khỏi `payload_json` trước khi lưu; client không bao giờ ghi đè được `id` hoặc `key`.
  - Các khóa tạm từ client (`temp_*` / `temp-*`) bị máy chủ thay thế bằng định danh chuẩn ngay khi `POST`.
- **Khóa ngoại nghiệp vụ chuẩn**: Các mối quan hệ liên phân hệ bắt buộc tham chiếu theo định danh chuẩn (`employeeId`, `contactId`, `assetId`, `orgUnitId`, `supplierId`), không dùng tên hiển thị, chỉ số mảng hay mã có thể đổi làm khóa liên kết.
- **Mô hình phân quyền tại CSDL**: Cột `users.role` bị ràng buộc cứng `CHECK (role IN ('ADMIN', 'USER'))`, kết hợp `users.role_code` và bảng/scope phân quyền ủy quyền được thực thi hoàn toàn phía máy chủ.
- **Mã hóa dữ liệu nhạy cảm**: Các trường PII (CCCD, số điện thoại, số tài khoản ngân hàng, `employee_profiles.details_json`, trường bên B trong `contracts`) được mã hóa AES-256-GCM (`enc:v1:...` trong `legacy/api/crypto.mjs`) trước khi lưu và chỉ giải mã/che dấu qua `legacy/api/serializers.mjs`.

## Danh mục Tổng hợp Bảng SQL

| # | Tên bảng | Nhóm nghiệp vụ | Số cột | Số chỉ mục |
|---|---|---|---|---|
| 1 | `activation_tokens` | Người dùng, Xác thực và Hồ sơ Nhân sự (Auth & HR) | 8 | 1 |
| 2 | `employee_profiles` | Người dùng, Xác thực và Hồ sơ Nhân sự (Auth & HR) | 11 | 1 |
| 3 | `employee_proposals` | Người dùng, Xác thực và Hồ sơ Nhân sự (Auth & HR) | 13 | 3 |
| 4 | `users` | Người dùng, Xác thực và Hồ sơ Nhân sự (Auth & HR) | 10 | 2 |
| 5 | `contracts` | Hợp đồng Lao động và Chữ ký Điện tử (Contracts) | 63 | 4 |
| 6 | `file_nodes` | Quản lý Tệp tin, Chia sẻ và Thùng rác (Files & Storage) | 16 | 3 |
| 7 | `file_shares` | Quản lý Tệp tin, Chia sẻ và Thùng rác (Files & Storage) | 7 | 2 |
| 8 | `trash_items` | Quản lý Tệp tin, Chia sẻ và Thùng rác (Files & Storage) | 10 | 2 |
| 9 | `document_comments` | Soạn thảo Văn bản Cộng tác (Canvas Documents) | 8 | 1 |
| 10 | `document_members` | Soạn thảo Văn bản Cộng tác (Canvas Documents) | 5 | 2 |
| 11 | `document_operations` | Soạn thảo Văn bản Cộng tác (Canvas Documents) | 7 | 1 |
| 12 | `document_snapshots` | Soạn thảo Văn bản Cộng tác (Canvas Documents) | 5 | 1 |
| 13 | `documents` | Soạn thảo Văn bản Cộng tác (Canvas Documents) | 8 | 1 |
| 14 | `task_activities` | Quản lý Công việc và Cộng tác (Tasks) | 5 | 1 |
| 15 | `task_checklist_items` | Quản lý Công việc và Cộng tác (Tasks) | 5 | 1 |
| 16 | `task_collaborators` | Quản lý Công việc và Cộng tác (Tasks) | 4 | 1 |
| 17 | `task_comments` | Quản lý Công việc và Cộng tác (Tasks) | 5 | 1 |
| 18 | `task_due_date_history` | Quản lý Công việc và Cộng tác (Tasks) | 7 | 1 |
| 19 | `task_reports` | Quản lý Công việc và Cộng tác (Tasks) | 8 | 1 |
| 20 | `tasks` | Quản lý Công việc và Cộng tác (Tasks) | 13 | 3 |
| 21 | `crm_contacts` | Tài chính, Sổ quỹ, Chứng từ và CRM | 22 | 4 |
| 22 | `finance_bank_accounts` | Tài chính, Sổ quỹ, Chứng từ và CRM | 18 | 2 |
| 23 | `finance_cash_categories` | Tài chính, Sổ quỹ, Chứng từ và CRM | 5 | 1 |
| 24 | `finance_cash_transactions` | Tài chính, Sổ quỹ, Chứng từ và CRM | 28 | 5 |
| 25 | `finance_documents` | Tài chính, Sổ quỹ, Chứng từ và CRM | 17 | 4 |
| 26 | `tax_hub_apps` | Tax Hub, Hóa đơn Điện tử và Đối soát Ngân hàng (Tax Hub) | 13 | 1 |
| 27 | `tax_hub_bank_transactions` | Tax Hub, Hóa đơn Điện tử và Đối soát Ngân hàng (Tax Hub) | 18 | 3 |
| 28 | `tax_hub_einvoices` | Tax Hub, Hóa đơn Điện tử và Đối soát Ngân hàng (Tax Hub) | 30 | 3 |
| 29 | `tax_hub_events` | Tax Hub, Hóa đơn Điện tử và Đối soát Ngân hàng (Tax Hub) | 43 | 7 |
| 30 | `tax_hub_intermediary_settlement_allocations` | Tax Hub, Hóa đơn Điện tử và Đối soát Ngân hàng (Tax Hub) | 9 | 3 |
| 31 | `tax_hub_intermediary_statements` | Tax Hub, Hóa đơn Điện tử và Đối soát Ngân hàng (Tax Hub) | 18 | 2 |
| 32 | `audit_events` | Bộ lưu trữ Động, Thông báo, Cấu hình và Nhật ký (Collections, System & Audit) | 7 | 2 |
| 33 | `collection_records` | Bộ lưu trữ Động, Thông báo, Cấu hình và Nhật ký (Collections, System & Audit) | 7 | 2 |
| 34 | `notifications` | Bộ lưu trữ Động, Thông báo, Cấu hình và Nhật ký (Collections, System & Audit) | 8 | 1 |
| 35 | `outbound_mail_log` | Bộ lưu trữ Động, Thông báo, Cấu hình và Nhật ký (Collections, System & Audit) | 7 | 0 |
| 36 | `system_broadcast_recipients` | Bộ lưu trữ Động, Thông báo, Cấu hình và Nhật ký (Collections, System & Audit) | 15 | 2 |
| 37 | `system_broadcasts` | Bộ lưu trữ Động, Thông báo, Cấu hình và Nhật ký (Collections, System & Audit) | 13 | 2 |
| 38 | `system_settings` | Bộ lưu trữ Động, Thông báo, Cấu hình và Nhật ký (Collections, System & Audit) | 3 | 0 |

## I. Người dùng, Xác thực và Hồ sơ Nhân sự (Auth & HR)

### `activation_tokens`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `user_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE` |
| `token_hash` | `TEXT NOT NULL UNIQUE` |
| `issued_at` | `TEXT NOT NULL` |
| `expires_at` | `TEXT NOT NULL` |
| `first_opened_at` | `TEXT` |
| `session_expires_at` | `TEXT` |
| `used_at` | `TEXT` |
- **Chỉ mục (Indexes)**: `activation_tokens_user_idx` ON (user_id, issued_at DESC)

### `employee_profiles`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `user_id` | `TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE` |
| `phone` | `TEXT NOT NULL DEFAULT ''` |
| `department` | `TEXT NOT NULL DEFAULT ''` |
| `position` | `TEXT NOT NULL DEFAULT ''` |
| `employment_status` | `TEXT NOT NULL DEFAULT 'Chính thức'` |
| `join_date` | `TEXT NOT NULL DEFAULT ''` |
| `salary_base` | `BIGINT NOT NULL DEFAULT 0` |
| `avatar_url` | `TEXT NOT NULL DEFAULT ''` |
| `details_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `employee_profiles_department_idx` ON (department, employment_status)

### `employee_proposals`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `code` | `TEXT NOT NULL UNIQUE` |
| `title` | `TEXT NOT NULL` |
| `proposal_type` | `TEXT NOT NULL` |
| `estimated_amount` | `BIGINT NOT NULL DEFAULT 0 CHECK (estimated_amount >= 0)` |
| `content` | `TEXT NOT NULL` |
| `submitter_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `status` | `TEXT NOT NULL DEFAULT 'Chờ duyệt' CHECK (status IN ('Chờ duyệt', 'Đã duyệt', 'Từ chối'))` |
| `reviewer_id` | `TEXT REFERENCES users(id) ON DELETE RESTRICT` |
| `review_note` | `TEXT NOT NULL DEFAULT ''` |
| `reviewed_at` | `TEXT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `employee_proposals_submitter_idx` ON (submitter_id, created_at DESC); `employee_proposals_status_idx` ON (status, created_at DESC); `employee_proposals_code_idx` ON (LOWER(code)

### `users`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `email` | `TEXT NOT NULL UNIQUE` |
| `name` | `TEXT NOT NULL` |
| `employee_code` | `TEXT NOT NULL UNIQUE` |
| `role` | `TEXT NOT NULL CHECK (role IN ('ADMIN', 'USER'))` |
| `password_hash` | `TEXT NOT NULL` |
| `is_active` | `INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
| `role_code` | `TEXT NOT NULL DEFAULT (migration)` |
- **Chỉ mục (Indexes)**: `users_email_lower_idx` ON (LOWER(email); `users_code_lower_idx` ON (LOWER(employee_code)

## II. Hợp đồng Lao động và Chữ ký Điện tử (Contracts)

### `contracts`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `code` | `TEXT NOT NULL UNIQUE` |
| `name` | `TEXT NOT NULL` |
| `contract_category` | `TEXT NOT NULL DEFAULT 'labor'` |
| `contract_template` | `TEXT NOT NULL DEFAULT 'Hợp đồng lao động chính thức'` |
| `party_b_type` | `TEXT NOT NULL DEFAULT 'employee'` |
| `party_b_name` | `TEXT NOT NULL DEFAULT ''` |
| `party_b_tax_code` | `TEXT NOT NULL DEFAULT ''` |
| `party_b_representative` | `TEXT NOT NULL DEFAULT ''` |
| `party_b_position` | `TEXT NOT NULL DEFAULT ''` |
| `party_b_id_number` | `TEXT NOT NULL DEFAULT ''` |
| `party_b_phone` | `TEXT NOT NULL DEFAULT ''` |
| `party_b_email` | `TEXT NOT NULL DEFAULT ''` |
| `party_b_bank` | `TEXT NOT NULL DEFAULT ''` |
| `party_b_address` | `TEXT NOT NULL DEFAULT ''` |
| `employee_code` | `TEXT NOT NULL DEFAULT ''` |
| `employee_name` | `TEXT NOT NULL DEFAULT ''` |
| `employee_id_number` | `TEXT NOT NULL DEFAULT ''` |
| `employee_phone` | `TEXT NOT NULL DEFAULT ''` |
| `employee_email` | `TEXT NOT NULL DEFAULT ''` |
| `employee_bank` | `TEXT NOT NULL DEFAULT ''` |
| `employee_user_id` | `TEXT REFERENCES users(id) ON DELETE SET NULL` |
| `contract_type` | `TEXT NOT NULL DEFAULT 'Hợp đồng lao động chính thức'` |
| `position` | `TEXT NOT NULL DEFAULT ''` |
| `department` | `TEXT NOT NULL DEFAULT ''` |
| `job_level` | `TEXT NOT NULL DEFAULT ''` |
| `work_location` | `TEXT NOT NULL DEFAULT ''` |
| `start_date` | `TEXT NOT NULL DEFAULT ''` |
| `end_date` | `TEXT NOT NULL DEFAULT ''` |
| `probation_months` | `INTEGER NOT NULL DEFAULT 0` |
| `probation_days` | `INTEGER NOT NULL DEFAULT 0` |
| `probation_category` | `TEXT NOT NULL DEFAULT ''` |
| `probation_salary` | `BIGINT NOT NULL DEFAULT 0` |
| `contract_value` | `BIGINT NOT NULL DEFAULT 0` |
| `salary` | `BIGINT NOT NULL DEFAULT 0` |
| `allowance` | `BIGINT NOT NULL DEFAULT 0` |
| `stock_shares_percent` | `TEXT NOT NULL DEFAULT ''` |
| `payment_method` | `TEXT NOT NULL DEFAULT ''` |
| `payment_day` | `INTEGER NOT NULL DEFAULT 5` |
| `working_hours` | `TEXT NOT NULL DEFAULT ''` |
| `annual_leave_days` | `INTEGER NOT NULL DEFAULT 12` |
| `insurance_type` | `TEXT NOT NULL DEFAULT ''` |
| `nda_clause` | `INTEGER NOT NULL DEFAULT 1` |
| `non_compete_clause` | `INTEGER NOT NULL DEFAULT 0` |
| `status` | `TEXT NOT NULL DEFAULT 'Chờ ký'` |
| `employee_sign_status` | `TEXT NOT NULL DEFAULT 'Chưa ký'` |
| `employee_sign_date` | `TEXT` |
| `employee_sign_method` | `TEXT` |
| `employee_cert_name` | `TEXT` |
| `employee_signed_file_name` | `TEXT` |
| `company_sign_status` | `TEXT NOT NULL DEFAULT 'Chưa ký'` |
| `company_sign_date` | `TEXT` |
| `company_sign_method` | `TEXT` |
| `company_cert_name` | `TEXT` |
| `company_signed_file_name` | `TEXT` |
| `signer_name` | `TEXT NOT NULL DEFAULT ''` |
| `signer_position` | `TEXT NOT NULL DEFAULT ''` |
| `note` | `TEXT NOT NULL DEFAULT ''` |
| `custom_field_values_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `file_node_id` | `TEXT REFERENCES file_nodes(id) ON DELETE SET NULL` |
| `created_by` | `TEXT REFERENCES users(id) ON DELETE SET NULL` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `contracts_code_idx` ON (LOWER(code); `contracts_employee_code_idx` ON (LOWER(employee_code); `contracts_employee_user_id_idx` ON (employee_user_id); `contracts_status_idx` ON (status)

## III. Quản lý Tệp tin, Chia sẻ và Thùng rác (Files & Storage)

### `file_nodes`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `parent_id` | `TEXT REFERENCES file_nodes(id) ON DELETE RESTRICT` |
| `employee_id` | `TEXT REFERENCES users(id) ON DELETE RESTRICT` |
| `owner_id` | `TEXT REFERENCES users(id) ON DELETE RESTRICT` |
| `name` | `TEXT NOT NULL` |
| `node_type` | `TEXT NOT NULL CHECK (node_type IN ('dir', 'file'))` |
| `mime_type` | `TEXT NOT NULL DEFAULT ''` |
| `size` | `BIGINT NOT NULL DEFAULT 0 CHECK (size >= 0)` |
| `storage_key` | `TEXT UNIQUE` |
| `origin_module` | `TEXT NOT NULL DEFAULT 'files'` |
| `is_hidden` | `INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1))` |
| `is_system` | `INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1))` |
| `is_protected` | `INTEGER NOT NULL DEFAULT 0 CHECK (is_protected IN (0, 1))` |
| `deleted_at` | `TEXT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `file_nodes_parent_name_idx` (UNIQUE) ON (parent_id, LOWER(name); `file_nodes_parent_idx` ON (parent_id, deleted_at, name); `file_nodes_employee_idx` ON (employee_id, deleted_at, created_at DESC)

### `file_shares`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `file_id` | `TEXT NOT NULL REFERENCES file_nodes(id) ON DELETE CASCADE` |
| `token` | `TEXT NOT NULL UNIQUE` |
| `is_active` | `INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))` |
| `created_by` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `file_shares_file_idx` ON (file_id); `file_shares_token_idx` ON (token)

### `trash_items`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `original_id` | `TEXT NOT NULL` |
| `scope` | `TEXT NOT NULL` |
| `record_key` | `TEXT NOT NULL` |
| `owner_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE` |
| `payload_json` | `TEXT NOT NULL` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
| `deleted_by_id` | `TEXT REFERENCES users(id) ON DELETE SET NULL` |
| `deleted_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `trash_items_deleted_idx` ON (deleted_at DESC, scope, record_key); `trash_items_owner_idx` ON (owner_id, deleted_at DESC)

## IV. Soạn thảo Văn bản Cộng tác (Canvas Documents)

### `document_comments`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `document_id` | `TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE` |
| `author_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `anchor_data` | `TEXT NOT NULL` |
| `body` | `TEXT NOT NULL` |
| `resolved` | `INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0, 1))` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `document_comments_doc_idx` ON (document_id, created_at ASC)

### `document_members`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `document_id` | `TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE` |
| `user_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE` |
| `role` | `TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'commenter', 'viewer'))` |
| `created_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `UNIQUE(document_id, user_id)`
- **Chỉ mục (Indexes)**: `document_members_doc_idx` ON (document_id); `document_members_user_idx` ON (user_id)

### `document_operations`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `document_id` | `TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE` |
| `revision` | `INTEGER NOT NULL` |
| `client_id` | `TEXT NOT NULL` |
| `transaction_id` | `TEXT NOT NULL` |
| `data` | `TEXT NOT NULL` |
| `created_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `UNIQUE(document_id, transaction_id)`
- **Chỉ mục (Indexes)**: `document_operations_doc_idx` ON (document_id, revision ASC)

### `document_snapshots`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `document_id` | `TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE` |
| `revision` | `INTEGER NOT NULL` |
| `data` | `TEXT NOT NULL` |
| `created_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `UNIQUE(document_id, revision)`
- **Chỉ mục (Indexes)**: `document_snapshots_doc_idx` ON (document_id, revision DESC)

### `documents`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `owner_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `title` | `TEXT NOT NULL` |
| `current_revision` | `INTEGER NOT NULL DEFAULT 1` |
| `settings_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `deleted_at` | `TEXT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `documents_owner_idx` ON (owner_id, deleted_at, updated_at DESC)

## V. Quản lý Công việc và Cộng tác (Tasks)

### `task_activities`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `task_id` | `TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE` |
| `actor_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `content` | `TEXT NOT NULL` |
| `created_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `task_activities_task_idx` ON (task_id, created_at DESC)

### `task_checklist_items`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `task_id` | `TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE` |
| `title` | `TEXT NOT NULL` |
| `is_completed` | `INTEGER NOT NULL DEFAULT 0 CHECK (is_completed IN (0, 1))` |
| `sort_order` | `INTEGER NOT NULL DEFAULT 0` |
- **Chỉ mục (Indexes)**: `task_checklist_items_task_idx` ON (task_id, sort_order)

### `task_collaborators`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `task_id` | `TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE` |
| `collaborator_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `added_by` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `added_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `PRIMARY KEY (task_id, collaborator_id)`
- **Chỉ mục (Indexes)**: `task_collaborators_user_idx` ON (collaborator_id, task_id)

### `task_comments`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `task_id` | `TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE` |
| `author_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `content` | `TEXT NOT NULL` |
| `created_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `task_comments_task_idx` ON (task_id, created_at DESC)

### `task_due_date_history`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `task_id` | `TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE` |
| `previous_due_date` | `TEXT NOT NULL` |
| `new_due_date` | `TEXT NOT NULL` |
| `changed_by` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `changed_at` | `TEXT NOT NULL` |
| `is_postponement` | `INTEGER NOT NULL CHECK (is_postponement IN (0, 1))` |
- **Chỉ mục (Indexes)**: `task_due_date_history_task_idx` ON (task_id, changed_at)

### `task_reports`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `task_id` | `TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE` |
| `author_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `content` | `TEXT NOT NULL DEFAULT ''` |
| `attachments_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `progress` | `INTEGER NOT NULL CHECK (progress >= 0 AND progress <= 100)` |
| `status` | `TEXT NOT NULL CHECK (status IN ('Chưa bắt đầu', 'Đang thực hiện', 'Chờ nghiệm thu', 'Hoàn thành', 'Tạm dừng'))` |
| `created_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `task_reports_task_idx` ON (task_id, created_at DESC)

### `tasks`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `code` | `TEXT NOT NULL UNIQUE` |
| `title` | `TEXT NOT NULL` |
| `description` | `TEXT NOT NULL DEFAULT ''` |
| `project_name` | `TEXT NOT NULL DEFAULT ''` |
| `assignee_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `created_by` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `priority` | `TEXT NOT NULL CHECK (priority IN ('Khẩn cấp', 'Cao', 'Trung bình', 'Thấp'))` |
| `due_date` | `TEXT NOT NULL` |
| `progress` | `INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100)` |
| `status` | `TEXT NOT NULL DEFAULT 'Chưa bắt đầu' CHECK (status IN ('Chưa bắt đầu', 'Đang thực hiện', 'Chờ nghiệm thu', 'Hoàn thành', 'Tạm dừng'))` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `tasks_assignee_idx` ON (assignee_id, status, due_date); `tasks_due_date_idx` ON (due_date, status); `tasks_code_idx` ON (LOWER(code)

## VI. Tài chính, Sổ quỹ, Chứng từ và CRM

### `crm_contacts`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `code` | `TEXT NOT NULL UNIQUE` |
| `name` | `TEXT NOT NULL` |
| `contact_type` | `TEXT NOT NULL CHECK (contact_type IN ('customer', 'supplier', 'partner'))` |
| `roles_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `tax_code` | `TEXT NOT NULL DEFAULT ''` |
| `industry` | `TEXT NOT NULL DEFAULT ''` |
| `contact_person` | `TEXT NOT NULL DEFAULT ''` |
| `phone` | `TEXT NOT NULL DEFAULT ''` |
| `email` | `TEXT NOT NULL DEFAULT ''` |
| `address` | `TEXT NOT NULL DEFAULT ''` |
| `bank_account` | `TEXT NOT NULL DEFAULT ''` |
| `details_json` | `TEXT NOT NULL DEFAULT ''` |
| `credit_limit` | `BIGINT NOT NULL DEFAULT 0 CHECK (credit_limit >= 0)` |
| `total_value` | `BIGINT NOT NULL DEFAULT 0 CHECK (total_value >= 0)` |
| `debt_balance` | `BIGINT NOT NULL DEFAULT 0 CHECK (debt_balance >= 0)` |
| `tier` | `TEXT NOT NULL DEFAULT 'Tiêu chuẩn'` |
| `account_manager` | `TEXT NOT NULL DEFAULT ''` |
| `status` | `TEXT NOT NULL DEFAULT 'Đang hoạt động'` |
| `created_by` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `crm_contacts_type_idx` ON (contact_type, created_at DESC); `crm_contacts_name_idx` ON (LOWER(name); `crm_contacts_code_idx` ON (LOWER(code); `crm_contacts_tax_code_idx` ON (LOWER(tax_code)

### `finance_bank_accounts`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `bank_name` | `TEXT NOT NULL` |
| `account_number` | `TEXT NOT NULL UNIQUE` |
| `account_holder` | `TEXT NOT NULL` |
| `branch` | `TEXT NOT NULL DEFAULT ''` |
| `bank_code` | `TEXT NOT NULL DEFAULT ''` |
| `legal_entity` | `TEXT NOT NULL DEFAULT ''` |
| `currency` | `TEXT NOT NULL DEFAULT 'VND'` |
| `ledger_account_code` | `TEXT NOT NULL DEFAULT ''` |
| `opened_at` | `TEXT NOT NULL DEFAULT ''` |
| `closed_at` | `TEXT NOT NULL DEFAULT ''` |
| `manager` | `TEXT NOT NULL DEFAULT ''` |
| `notes` | `TEXT NOT NULL DEFAULT ''` |
| `opening_balance` | `BIGINT NOT NULL DEFAULT 0 CHECK (opening_balance >= 0)` |
| `status` | `TEXT NOT NULL DEFAULT 'Đang hoạt động'` |
| `created_by` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `finance_bank_accounts_bank_idx` ON (LOWER(bank_name); `finance_bank_accounts_acc_idx` ON (LOWER(account_number)

### `finance_cash_categories`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `transaction_type` | `TEXT NOT NULL CHECK (transaction_type IN ('Thu', 'Chi'))` |
| `name` | `TEXT NOT NULL` |
| `created_by` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `created_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `UNIQUE(transaction_type, name)`
- **Chỉ mục (Indexes)**: `finance_cash_categories_name_lower_idx` (UNIQUE) ON (transaction_type, LOWER(name)

### `finance_cash_transactions`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `code` | `TEXT NOT NULL UNIQUE` |
| `transaction_type` | `TEXT NOT NULL CHECK (transaction_type IN ('Thu', 'Chi'))` |
| `source` | `TEXT NOT NULL CHECK (source IN ('bank', 'petty'))` |
| `category` | `TEXT NOT NULL` |
| `amount` | `BIGINT NOT NULL CHECK (amount > 0)` |
| `transaction_date` | `TEXT NOT NULL` |
| `counterparty` | `TEXT NOT NULL` |
| `account_name` | `TEXT NOT NULL` |
| `status` | `TEXT NOT NULL CHECK (status IN ('Đã hoàn thành', 'Chờ duyệt', 'Đã hủy'))` |
| `note` | `TEXT NOT NULL DEFAULT ''` |
| `journal_lines_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `attachments_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `voucher_date` | `TEXT` |
| `currency` | `TEXT NOT NULL DEFAULT 'VND'` |
| `reference` | `TEXT NOT NULL DEFAULT ''` |
| `staff_employee_code` | `TEXT NOT NULL DEFAULT ''` |
| `payer_name` | `TEXT NOT NULL DEFAULT ''` |
| `counterparty_address` | `TEXT NOT NULL DEFAULT ''` |
| `attachment_count` | `INTEGER NOT NULL DEFAULT 0` |
| `source_document` | `TEXT NOT NULL DEFAULT ''` |
| `department` | `TEXT` |
| `employee_code` | `TEXT` |
| `employee_id` | `TEXT` |
| `staff_employee_id` | `TEXT` |
| `created_by` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `finance_cash_transactions_date_idx` ON (transaction_date DESC, created_at DESC); `finance_cash_transactions_source_idx` ON (source, transaction_type, status); `finance_cash_transactions_code_idx` ON (LOWER(code); `finance_cash_transactions_account_idx` ON (source_account_id); `finance_cash_transactions_contact_idx` ON (counterparty_contact_id)

### `finance_documents`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `document_type` | `TEXT NOT NULL CHECK (document_type IN ('sale', 'purchase', 'invoice'))` |
| `code` | `TEXT NOT NULL UNIQUE` |
| `subtype` | `TEXT NOT NULL` |
| `partner_name` | `TEXT NOT NULL` |
| `description` | `TEXT NOT NULL DEFAULT ''` |
| `amount` | `BIGINT NOT NULL CHECK (amount > 0)` |
| `paid_amount` | `BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount >= 0)` |
| `document_date` | `TEXT NOT NULL` |
| `due_date` | `TEXT` |
| `status` | `TEXT NOT NULL` |
| `tax_code` | `TEXT NOT NULL DEFAULT ''` |
| `vat_rate` | `INTEGER NOT NULL DEFAULT 0` |
| `vat_amount` | `BIGINT NOT NULL DEFAULT 0 CHECK (vat_amount >= 0)` |
| `created_by` | `TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `finance_documents_type_idx` ON (document_type, subtype, document_date DESC); `finance_documents_partner_idx` ON (LOWER(partner_name); `finance_documents_code_idx` ON (LOWER(code); `finance_documents_adjusts_idx` ON (adjusts_document_id)

## VII. Tax Hub, Hóa đơn Điện tử và Đối soát Ngân hàng (Tax Hub)

### `tax_hub_apps`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `app_code` | `TEXT NOT NULL UNIQUE` |
| `name` | `TEXT NOT NULL` |
| `api_key_hash` | `TEXT NOT NULL` |
| `api_key_prefix` | `TEXT NOT NULL DEFAULT ''` |
| `scopes_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `webhook_url` | `TEXT NOT NULL DEFAULT ''` |
| `webhook_secret_enc` | `TEXT NOT NULL DEFAULT ''` |
| `default_service_code` | `TEXT NOT NULL DEFAULT 'HOSTING_SERVER'` |
| `is_active` | `INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))` |
| `last_used_at` | `TEXT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `tax_hub_apps_code_idx` ON (LOWER(app_code)

### `tax_hub_bank_transactions`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `provider` | `TEXT NOT NULL` |
| `provider_tx_id` | `TEXT NOT NULL` |
| `bank_brand` | `TEXT NOT NULL DEFAULT ''` |
| `account_number` | `TEXT NOT NULL DEFAULT ''` |
| `transaction_date` | `TEXT NOT NULL` |
| `transfer_type` | `TEXT NOT NULL CHECK (transfer_type IN ('in', 'out'))` |
| `amount` | `BIGINT NOT NULL DEFAULT 0` |
| `reference_code` | `TEXT NOT NULL DEFAULT ''` |
| `payment_code` | `TEXT NOT NULL DEFAULT ''` |
| `content` | `TEXT NOT NULL DEFAULT ''` |
| `probable_app` | `TEXT NOT NULL DEFAULT ''` |
| `matched_event_id` | `TEXT` |
| `reconcile_status` | `TEXT NOT NULL DEFAULT 'unmatched'` |
| `flags_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `raw_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `UNIQUE(provider, provider_tx_id)`
- **Chỉ mục (Indexes)**: `tax_hub_bank_tx_date_idx` ON (transaction_date DESC); `tax_hub_bank_tx_code_idx` ON (payment_code); `tax_hub_bank_tx_reconcile_idx` ON (reconcile_status, transaction_date DESC)

### `tax_hub_einvoices`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `event_id` | `TEXT` |
| `app_code` | `TEXT NOT NULL DEFAULT ''` |
| `external_id` | `TEXT NOT NULL DEFAULT ''` |
| `reference_code` | `TEXT NOT NULL UNIQUE` |
| `provider` | `TEXT NOT NULL DEFAULT 'sepay'` |
| `environment` | `TEXT NOT NULL DEFAULT 'sandbox'` |
| `provider_account_id` | `TEXT NOT NULL DEFAULT ''` |
| `template_code` | `TEXT NOT NULL DEFAULT '1'` |
| `invoice_series` | `TEXT NOT NULL DEFAULT 'C26M'` |
| `invoice_number` | `TEXT NOT NULL DEFAULT ''` |
| `cqt_code` | `TEXT NOT NULL DEFAULT ''` |
| `issued_date` | `TEXT NOT NULL DEFAULT ''` |
| `currency` | `TEXT NOT NULL DEFAULT 'VND'` |
| `subtotal_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `vat_rate` | `INTEGER NOT NULL DEFAULT 8` |
| `vat_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `total_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `buyer_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `items_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `status` | `TEXT NOT NULL DEFAULT 'draft'` |
| `tracking_code` | `TEXT NOT NULL DEFAULT ''` |
| `pdf_url` | `TEXT NOT NULL DEFAULT ''` |
| `xml_url` | `TEXT NOT NULL DEFAULT ''` |
| `parent_einvoice_id` | `TEXT` |
| `adjustment_type` | `TEXT NOT NULL DEFAULT ''` |
| `last_error` | `TEXT NOT NULL DEFAULT ''` |
| `provider_response_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `tax_hub_einvoices_status_idx` ON (status, created_at DESC); `tax_hub_einvoices_app_ext_idx` ON (app_code, external_id); `tax_hub_einvoices_event_idx` ON (event_id)

### `tax_hub_events`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `app_code` | `TEXT NOT NULL` |
| `external_id` | `TEXT NOT NULL` |
| `idempotency_key` | `TEXT NOT NULL` |
| `event_type` | `TEXT NOT NULL` |
| `occurred_at` | `TEXT NOT NULL` |
| `service_code` | `TEXT NOT NULL DEFAULT 'HOSTING_SERVER'` |
| `payment_channel` | `TEXT NOT NULL DEFAULT 'sepay'` |
| `payment_code` | `TEXT NOT NULL DEFAULT ''` |
| `gateway_tx_id` | `TEXT NOT NULL DEFAULT ''` |
| `currency` | `TEXT NOT NULL DEFAULT 'VND'` |
| `gross_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `subtotal_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `vat_rate` | `INTEGER NOT NULL DEFAULT 0` |
| `vat_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `gateway_fee` | `BIGINT NOT NULL DEFAULT 0` |
| `net_proceeds` | `BIGINT NOT NULL DEFAULT 0` |
| `marketplace_category` | `TEXT NOT NULL DEFAULT ''` |
| `marketplace_vat_withheld` | `BIGINT NOT NULL DEFAULT 0` |
| `marketplace_pit_withheld` | `BIGINT NOT NULL DEFAULT 0` |
| `seller_net_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `buyer_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `seller_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `metadata_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `bank_tx_id` | `TEXT` |
| `einvoice_id` | `TEXT` |
| `reconcile_status` | `TEXT NOT NULL DEFAULT 'unmatched'` |
| `policy_version` | `INTEGER NOT NULL DEFAULT 1` |
| `business_nature` | `TEXT NOT NULL DEFAULT 'service_prepayment'` |
| `customer_credit_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `escrow_liability_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `refund_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `platform_fee_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `fee_invoice_status` | `TEXT NOT NULL DEFAULT 'not_applicable'` |
| `fee_invoice_ref` | `TEXT NOT NULL DEFAULT ''` |
| `invoice_timing` | `TEXT NOT NULL DEFAULT 'on_payment'` |
| `journal_lines_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `ledger_sync_status` | `TEXT NOT NULL DEFAULT 'pending'` |
| `ledger_entry_key` | `TEXT NOT NULL DEFAULT ''` |
| `tax_excluded_reason` | `TEXT NOT NULL DEFAULT ''` |
| `original_event_id` | `TEXT` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `UNIQUE(app_code, idempotency_key)`
- **Chỉ mục (Indexes)**: `tax_hub_events_occurred_idx` ON (occurred_at DESC); `tax_hub_events_app_ext_idx` ON (app_code, external_id); `tax_hub_events_payment_code_idx` ON (payment_code); `tax_hub_events_reconcile_idx` ON (reconcile_status, occurred_at DESC); `tax_hub_events_nature_idx` ON (business_nature, occurred_at DESC); `tax_hub_events_ledger_idx` ON (ledger_sync_status); `tax_hub_events_orig_event_idx` ON (original_event_id)

### `tax_hub_intermediary_settlement_allocations`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `provider` | `TEXT NOT NULL` |
| `settlement_bank_tx_id` | `TEXT` |
| `settlement_event_id` | `TEXT` |
| `receivable_event_id` | `TEXT NOT NULL` |
| `allocated_amount` | `BIGINT NOT NULL CHECK (allocated_amount > 0)` |
| `note` | `TEXT NOT NULL DEFAULT ''` |
| `created_by` | `TEXT NOT NULL DEFAULT ''` |
| `created_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `tax_hub_is_alloc_bank_idx` ON (settlement_bank_tx_id); `tax_hub_is_alloc_recv_idx` ON (receivable_event_id); `tax_hub_is_alloc_ev_idx` ON (settlement_event_id)

### `tax_hub_intermediary_statements`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `provider` | `TEXT NOT NULL` |
| `request_id` | `TEXT NOT NULL` |
| `serial` | `TEXT NOT NULL DEFAULT ''` |
| `telco` | `TEXT NOT NULL DEFAULT ''` |
| `declared_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `actual_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `fee_percent` | `REAL NOT NULL DEFAULT 0` |
| `penalty_percent` | `REAL NOT NULL DEFAULT 0` |
| `fee_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `net_amount` | `BIGINT NOT NULL DEFAULT 0` |
| `status_code` | `TEXT NOT NULL DEFAULT '1'` |
| `occurred_at` | `TEXT NOT NULL DEFAULT ''` |
| `matched_event_id` | `TEXT` |
| `fee_document_id` | `TEXT` |
| `raw_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `UNIQUE(provider, request_id)`
- **Chỉ mục (Indexes)**: `tax_hub_intermediary_stmt_provider_idx` ON (provider, status_code); `tax_hub_intermediary_stmt_event_idx` ON (matched_event_id)

## VIII. Bộ lưu trữ Động, Thông báo, Cấu hình và Nhật ký (Collections, System & Audit)

### `audit_events`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `actor_id` | `TEXT REFERENCES users(id) ON DELETE SET NULL` |
| `action` | `TEXT NOT NULL` |
| `resource_scope` | `TEXT NOT NULL` |
| `resource_id` | `TEXT NOT NULL DEFAULT ''` |
| `details_json` | `TEXT NOT NULL DEFAULT '{}'` |
| `created_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `audit_events_created_idx` ON (created_at DESC); `audit_events_actor_idx` ON (actor_id, created_at DESC)

### `collection_records`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `scope` | `TEXT NOT NULL` |
| `record_key` | `TEXT NOT NULL` |
| `owner_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE` |
| `payload_json` | `TEXT NOT NULL` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `UNIQUE(scope, record_key, owner_id)`
- **Chỉ mục (Indexes)**: `collection_records_scope_idx` ON (scope, updated_at DESC, record_key); `collection_records_owner_idx` ON (owner_id, scope, updated_at DESC)

### `notifications`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `user_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE` |
| `title` | `TEXT NOT NULL` |
| `message` | `TEXT NOT NULL` |
| `type` | `TEXT NOT NULL DEFAULT 'system'` |
| `link` | `TEXT NOT NULL DEFAULT ''` |
| `is_read` | `INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1))` |
| `created_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `notifications_user_idx` ON (user_id, is_read, created_at DESC)

### `outbound_mail_log`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `category` | `TEXT NOT NULL` |
| `recipient` | `TEXT NOT NULL` |
| `subject` | `TEXT NOT NULL` |
| `status` | `TEXT NOT NULL` |
| `error_message` | `TEXT NOT NULL DEFAULT ''` |
| `created_at` | `TEXT NOT NULL` |

### `system_broadcast_recipients`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `broadcast_id` | `TEXT NOT NULL REFERENCES system_broadcasts(id) ON DELETE CASCADE` |
| `user_id` | `TEXT REFERENCES users(id) ON DELETE SET NULL` |
| `recipient_name` | `TEXT NOT NULL` |
| `recipient_email` | `TEXT NOT NULL` |
| `employee_code` | `TEXT NOT NULL DEFAULT ''` |
| `department` | `TEXT NOT NULL DEFAULT ''` |
| `in_app_status` | `TEXT NOT NULL DEFAULT 'not_requested'` |
| `email_status` | `TEXT NOT NULL DEFAULT 'not_requested'` |
| `email_error` | `TEXT NOT NULL DEFAULT ''` |
| `email_attempted_at` | `TEXT` |
| `email_sent_at` | `TEXT` |
| `notification_id` | `TEXT REFERENCES notifications(id) ON DELETE SET NULL` |
| `read_at` | `TEXT` |
| `created_at` | `TEXT NOT NULL` |

- **Ràng buộc bảng**: `UNIQUE(broadcast_id, user_id)`
- **Chỉ mục (Indexes)**: `system_broadcast_recipients_broadcast_idx` ON (broadcast_id, recipient_name); `system_broadcast_recipients_user_idx` ON (user_id, broadcast_id)

### `system_broadcasts`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `id` | `TEXT PRIMARY KEY` |
| `title` | `TEXT NOT NULL` |
| `content` | `TEXT NOT NULL` |
| `type` | `TEXT NOT NULL` |
| `target_type` | `TEXT NOT NULL CHECK (target_type IN ('all', 'employee', 'unit'))` |
| `target_ids_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `target_audience` | `TEXT NOT NULL` |
| `channels_json` | `TEXT NOT NULL DEFAULT '[]'` |
| `sender_label` | `TEXT NOT NULL` |
| `created_by_id` | `TEXT REFERENCES users(id) ON DELETE SET NULL` |
| `status` | `TEXT NOT NULL CHECK (status IN ('Nháp', 'Đang xử lý', 'Đã gửi', 'Gửi một phần', 'Gửi thất bại'))` |
| `created_at` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |
- **Chỉ mục (Indexes)**: `system_broadcasts_created_idx` ON (created_at DESC, id); `system_broadcasts_status_idx` ON (status, created_at DESC)

### `system_settings`

| Cột | Kiểu dữ liệu và Ràng buộc |
|---|---|
| `setting_key` | `TEXT PRIMARY KEY` |
| `setting_value` | `TEXT NOT NULL` |
| `updated_at` | `TEXT NOT NULL` |

## IX. Danh bạ Scope chuẩn trong `collection_records` (Canonical Scope Registry)

Tổng số scope đang sử dụng: **143** (trong đó **112** scope tham chiếu từ `legacy/web/src`, **94** scope truy vấn trực tiếp từ `legacy/api/index.mjs`, **22** scope thuộc `ADMIN_ONLY_COLLECTION_SCOPES`, và **0** scope nhạy cảm cấm lưu `localStorage` trong `SENSITIVE_CACHE_SCOPES`).

| Scope | Nguồn sử dụng | Quyền ghi/đọc nhạy cảm |
|---|---|---|
| `admin_backups` | Web | Standard RBAC |
| `admin_roles` | Web, API | Standard RBAC |
| `admin_sessions` | Web, API | Standard RBAC |
| `admin_users` | Web | Standard RBAC |
| `application_usage` | API | Standard RBAC |
| `asset_allocations` | Web, API | Standard RBAC |
| `asset_audits` | Web | Standard RBAC |
| `asset_consumables` | Web | Standard RBAC |
| `asset_depreciations` | Web, API | Standard RBAC |
| `asset_disposals` | Web, API | Standard RBAC |
| `asset_items` | Web, API | Standard RBAC |
| `asset_licenses` | API | Standard RBAC |
| `asset_maintenances` | Web, API | Standard RBAC |
| `asset_materials` | Web | Standard RBAC |
| `asset_repairs` | Web, API | Standard RBAC |
| `asset_systems` | Web, API | Standard RBAC |
| `asset_todos` | Web, API | Standard RBAC |
| `asset_transfers` | Web, API | Standard RBAC |
| `assets` | Web | Standard RBAC |
| `attendance_alerts` | Web | Standard RBAC |
| `attendance_explanations` | Web | Standard RBAC |
| `attendance_leave_plans` | Web | Standard RBAC |
| `attendance_leave_summary` | Web, API | Standard RBAC |
| `attendance_overtime` | Web, API | Standard RBAC |
| `attendance_raw_data` | Web | Standard RBAC |
| `attendance_shift_assignments` | Web, API | Standard RBAC |
| `attendance_shift_details` | Web | Standard RBAC |
| `attendance_shift_registrations` | Web | Standard RBAC |
| `attendance_shifts` | Web, API | Standard RBAC |
| `attendance_timesheet_summary` | Web, API | Standard RBAC |
| `business_org_units` | Web, API | Standard RBAC |
| `business_travels` | Web, API | Standard RBAC |
| `contract_templates` | Web | Standard RBAC |
| `crm_commission_policies` | Web, API | Standard RBAC |
| `crm_feedback` | Web, API | Standard RBAC |
| `crm_loyalty_ledger` | API | Standard RBAC |
| `crm_payment_terms` | Web | Standard RBAC |
| `crm_promotions` | API | Standard RBAC |
| `crm_sales_targets` | Web | Standard RBAC |
| `crm_supplier_evaluations` | Web, API | Standard RBAC |
| `digital_signature_audit_trail` | Web | Standard RBAC |
| `doc_archives` | Web, API | Standard RBAC |
| `doc_notes` | Web, API | Standard RBAC |
| `dropdown_positions` | API | Standard RBAC |
| `employee_assets` | Web | Standard RBAC |
| `employee_bank_accounts` | Web, API | Standard RBAC |
| `employee_digisigs` | Web | Standard RBAC |
| `employee_my_profile` | Web | Standard RBAC |
| `employee_notes` | Web | Standard RBAC |
| `employee_passkeys` | Web | Standard RBAC |
| `employee_payslips` | Web | Standard RBAC |
| `employee_proposals` | Web | Standard RBAC |
| `employee_signing_logs` | Web | Standard RBAC |
| `employee_timesheets` | Web, API | Standard RBAC |
| `enterprise_contracts` | Web | Standard RBAC |
| `enterprise_documents` | Web, API | Standard RBAC |
| `enterprise_services` | Web, API | Standard RBAC |
| `enterprise_settings` | API Policy | ADMIN_ONLY |
| `enterprise_tasks` | Web | Standard RBAC |
| `finance_advances` | Web, API | Standard RBAC |
| `finance_bank_statement_matches` | API | Standard RBAC |
| `finance_bank_statements` | API | Standard RBAC |
| `finance_budgets` | Web | ADMIN_ONLY |
| `finance_cash_counts` | Web, API | Standard RBAC |
| `finance_cash_forecast_scenarios` | Web, API | Standard RBAC |
| `finance_casual_income_payments` | API | ADMIN_ONLY |
| `finance_chart_of_accounts` | Web, API | ADMIN_ONLY |
| `finance_contractor_taxes` | API | ADMIN_ONLY |
| `finance_costing` | Web, API | Standard RBAC |
| `finance_costing_runs` | API | Standard RBAC |
| `finance_digital_signatures` | Web, API | Standard RBAC |
| `finance_document_terms` | API | Standard RBAC |
| `finance_einvoice_templates` | Web, API | ADMIN_ONLY |
| `finance_einvoices` | Web, API | ADMIN_ONLY |
| `finance_equity` | Web, API | ADMIN_ONLY |
| `finance_fixed_assets` | API | ADMIN_ONLY |
| `finance_forecasts` | Web | Standard RBAC |
| `finance_general_ledger` | Web, API | ADMIN_ONLY |
| `finance_internal_transfers` | API | ADMIN_ONLY |
| `finance_inventory` | Web, API | Standard RBAC |
| `finance_inventory_locations` | Web, API | Standard RBAC |
| `finance_inventory_provisions` | API | Standard RBAC |
| `finance_inventory_settings` | Web, API | Standard RBAC |
| `finance_inventory_transactions` | Web, API | Standard RBAC |
| `finance_loan_events` | Web, API | ADMIN_ONLY |
| `finance_loans` | Web, API | ADMIN_ONLY |
| `finance_payments` | API | Standard RBAC |
| `finance_payroll_adjustments` | API | ADMIN_ONLY |
| `finance_payroll_postings` | API | ADMIN_ONLY |
| `finance_payroll_sheets` | Web | Standard RBAC |
| `finance_payroll_timesheet_boards` | API Policy | ADMIN_ONLY |
| `finance_payroll_timesheet_summaries` | API Policy | ADMIN_ONLY |
| `finance_pit_vouchers` | API | ADMIN_ONLY |
| `finance_prepaid` | Web | ADMIN_ONLY |
| `finance_purchase_requests` | Web, API | Standard RBAC |
| `finance_sale_customer_links` | API | Standard RBAC |
| `finance_sale_promotions` | API | Standard RBAC |
| `finance_tax` | Web, API | ADMIN_ONLY |
| `finance_tax_supplier_reviews` | Web, API | ADMIN_ONLY |
| `finance_tax_types` | Web, API | ADMIN_ONLY |
| `hr_certificates` | Web, API | Standard RBAC |
| `hr_employee_history` | Web, API | Standard RBAC |
| `hr_employees` | Web | Standard RBAC |
| `hr_headcount_quotas` | Web | Standard RBAC |
| `hr_job_openings` | Web, API | Standard RBAC |
| `hr_onboarding_tasks` | Web | Standard RBAC |
| `hr_performance_reviews` | Web, API | Standard RBAC |
| `hr_pit_authorizations` | API | Standard RBAC |
| `hr_recruitment_candidates` | Web, API | Standard RBAC |
| `hr_rewards` | Web, API | Standard RBAC |
| `hr_sales_commissions` | API | Standard RBAC |
| `hr_training_courses` | Web | Standard RBAC |
| `hr_uniforms` | Web | Standard RBAC |
| `insurance_adjustments` | Web | Standard RBAC |
| `insurance_regimes` | Web, API | Standard RBAC |
| `leave_requests` | Web, API | Standard RBAC |
| `meeting_room_settings` | API | Standard RBAC |
| `meeting_rooms` | Web, API | Standard RBAC |
| `mfa_login_challenges` | API | Standard RBAC |
| `payroll` | Web, API | Standard RBAC |
| `plan_items` | Web | Standard RBAC |
| `plan_milestones` | Web | Standard RBAC |
| `plan_okrs` | Web | Standard RBAC |
| `plan_progress` | Web | Standard RBAC |
| `plan_reports` | Web | Standard RBAC |
| `plans` | Web | Standard RBAC |
| `profile_update_requests` | Web | Standard RBAC |
| `reports_catalog` | Web | Standard RBAC |
| `room_bookings` | Web, API | Standard RBAC |
| `services_sla` | Web, API | Standard RBAC |
| `system_broadcasts` | Web | Standard RBAC |
| `ticket_incidents` | Web, API | Standard RBAC |
| `tickets` | Web, API | Standard RBAC |
| `user_passkey_policy` | API | Standard RBAC |
| `user_passkeys` | API | Standard RBAC |
| `user_security_pin` | API | Standard RBAC |
| `user_two_factor_auth` | API | Standard RBAC |
| `workflow_blueprints` | Web, API | Standard RBAC |
| `workflow_delegations` | Web, API | Standard RBAC |
| `workflow_requests` | Web, API | Standard RBAC |
| `workflow_security_settings` | Web, API | Standard RBAC |
| `workflow_settings` | Web, API | Standard RBAC |
| `workflows` | Web | Standard RBAC |

## 30/12/2026 - Tách nhóm thuế đầu vào

finance_input_einvoices thêm vat_groups_json dạng TEXT mặc định mảng rỗng, dùng cùng cơ chế bổ sung cột cho SQLite và PostgreSQL. vat_rate lưu -3 khi có nhiều nhóm, chỉ là dấu hiệu nội bộ. Giá trị -2 và -1 giữ nghĩa riêng. items_json vẫn là mảng dòng hàng. Không cập nhật chứng từ cũ.

## share_offers
Scope do máy chủ quản lý trong collection_records. owner_id là tài khoản nhân viên, record_key là UUID do máy chủ cấp. Hồ sơ lưu số lượng hoặc tỷ lệ, điều kiện, người gửi, thời điểm gửi, trạng thái pending, accepted hoặc declined và thời điểm phản hồi. Không truy cập qua API collections.
