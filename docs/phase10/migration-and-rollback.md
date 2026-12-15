# Hướng dẫn Di trú Dữ liệu (Migration) và Hoàn tác (Rollback) - Phase 10

## 1. Các bảng mới bổ sung (tương thích đồng thời SQLite và PostgreSQL 18.6)

Tất cả câu lệnh `CREATE TABLE IF NOT EXISTS` và `ALTER TABLE ADD COLUMN` trong `legacy/api/db.mjs` đều là idempotent (chạy lại nhiều lần không gây lỗi và không làm mất dữ liệu hiện có):

1. `shop_sources`: Danh mục shop và nguồn thu chi (`id`, `code`, `name`, `company_id`, `channel`, `app_code`, `bank_account_id`, `allowed_user_ids_json`, `status`, `effective_from`, `effective_to`).
2. `document_links`: Sổ liên kết chứng từ dùng chung toàn hệ thống (`id`, `company_id`, `shop_id`, `source_type`, `source_id`, `target_type`, `target_id`, `link_type`, `direction`, `allocated_amount`, `currency`, `fx_rate`, `allocated_amount_vnd`, `status`, `batch_id`, `reason`). Kèm partial unique index chống ghi trùng liên kết active.
3. `domain_events`: Nhật ký sự kiện nghiệp vụ liên phân hệ (`id`, `cursor_seq`, `event_type`, `entity_type`, `entity_id`, `company_id`, `shop_id`, `idempotency_key`, `payload_json`, `created_at`) phục vụ SSE invalidation và catchup.
4. `contextual_alerts` và `alert_exceptions`: Trung tâm cảnh báo ngữ cảnh toàn web và quản lý ngoại lệ có lý do bắt buộc + thời hạn tự hết hiệu lực.
5. `hr_applicants`, `ats_connections`, `ats_sync_logs`: Tách hồ sơ ứng viên gốc khỏi từng lượt ứng tuyển, quản lý cấu hình kết nối ATS (hỗ trợ adapter `mock` cục bộ) và nhật ký đồng bộ.
6. Cột bổ sung idempotent:
   - `finance_cash_transactions`: `company_id`, `shop_id`, `allocations_json`
   - `tax_hub_einvoices`: `company_id`, `shop_id`, `bank_tx_id`, `cash_transaction_id`
   - `tax_hub_bank_transactions`: `company_id`, `shop_id`
   - `finance_documents`: `company_id`, `shop_id`
   - `ai_agent_messages`: `ui_cards_json`

## 2. Quy trình Backfill lịch sử có thể hoàn tác

- Chạy chế độ chạy thử trước khi ghi:
  `POST /api/document-links/backfill` với `{ "dryRun": true }`
  Kiểm tra báo cáo dự kiến số liên kết tạo mới và các bản ghi mơ hồ cần xác minh thủ công.
- Chạy áp dụng thực tế:
  `POST /api/document-links/backfill` với `{ "dryRun": false }`
  Hệ thống trả về `batchId` (ví dụ `backfill-...`). Mọi bản ghi tạo ra đều gắn `batch_id` này và không ghi đè dữ liệu cũ.
- Hoàn tác (Rollback) toàn bộ đợt backfill nếu cần:
  `POST /api/document-links/backfill/:batchId/rollback`
  Chuyển toàn bộ liên kết của `batchId` sang trạng thái đã gỡ kèm nhật ký kiểm toán, khôi phục số liệu đối soát về đúng trạng thái trước đợt backfill.

## 3. Quy trình Rollback toàn bộ nhánh Phase 10

- Vì toàn bộ Phase 10 được phát triển cô lập trên nhánh `phase10-full-sync` và chưa hợp nhất vào `main` cũng như chưa triển khai lên production (`gp.kiyovn.fun`):
  1. Không cần tác động máy chủ thật cho tới khi nghiệm thu xong.
  2. Nếu cần hủy bỏ hoặc làm lại trên môi trường staging: chỉ cần checkout lại nhánh `main` (`git checkout main`). Các bảng mới của Phase 10 không làm gãy mã nguồn `main` vì dữ liệu cũ trong `finance_cash_transactions`, `tax_hub_einvoices`, `collection_records` và `users` đều được giữ nguyên 100%.
