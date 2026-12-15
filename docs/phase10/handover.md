# Báo cáo Nghiệm thu và Bàn giao Phase 10 - KIYOVN ERP

- Nhánh làm việc độc lập: `phase10-full-sync` (tách từ `main` tại commit `4bf8376`)
- Trạng thái hợp nhất vào `main`: Chưa hợp nhất (chờ duyệt nghiệm thu)
- Trạng thái triển khai production (`gp.kiyovn.fun` / `appdnt`): Chưa triển khai (tuyệt đối không tác động dữ liệu thật)

## 1. Tóm tắt 6 Wave đã triển khai và kiểm thử

1. **Wave 1 (`db9ad7a`) - Sổ liên kết chứng từ dùng chung, SSE Invalidation và sửa dứt điểm Hóa đơn #75:**
   - Bổ sung bảng `document_links` (có partial unique index chống trùng), `domain_events` (cursor tăng dần + idempotency) và `shop_sources` trên cả SQLite và PostgreSQL 18.6.
   - Chặn liên kết chéo pháp nhân (`409 CROSS_COMPANY_FORBIDDEN`), chéo shop (`409 CROSS_SHOP_FORBIDDEN`), lệch chiều (`409 DIRECTION_MISMATCH`), tính trùng ngân hàng và phiếu thu chi (`409 DOUBLE_COUNT_BANK_CASH`), phân bổ vượt giá trị (`409 TARGET_OVER_ALLOCATION` / `SOURCE_OVER_ALLOCATION`).
   - Sửa lỗi hóa đơn `#75` (`4.000 ₫`, `KIYO-KISHOP-XD394H5FB-TT1`): kiểm tra `finance_general_ledger`, `document_links` và chuỗi thay thế `#25 -> #75`; hiển thị đúng `Đã ghi sổ cái`, `Chưa xác định cách thanh toán`, nút `Xem liên kết` và mở rộng chiều rộng Select lọc (`255px`).
   - Cung cấp backfill lịch sử có `dryRun` và `rollback` theo `batchId`.

2. **Wave 2 (`495c488`) - Trung tâm Cảnh báo Ngữ cảnh Toàn Web:**
   - Bổ sung bảng `contextual_alerts` và `alert_exceptions`, engine đánh giá tự mở và tự đóng cảnh báo (công nợ AR/AP, ngưỡng thanh toán không dùng tiền mặt 5 triệu đồng từ `01/07/2025`, mục đích mua thiết bị/RAM, lệch phí sàn 1.000đ, sao kê chưa phân loại, hóa đơn chưa xác định cách thanh toán, BHXH chưa tham gia, hợp đồng sắp hết hạn).
   - Bảo toàn `paid_amount` lịch sử khi `confirmLink` / `unlinkWithAudit` và tự động đánh giá lại cảnh báo ngay sau khi ghi chứng từ.
   - Nhúng `ContextualAlertBanner` và hộp thoại ngoại lệ (bắt buộc lý do >= 5 ký tự và ngày hết hạn tự mở lại) vào Hóa đơn điện tử và Thu chi.

3. **Wave 3 (`4bff0b9`) - Danh mục Shop, Nguồn thu chi và Phân bổ đa shop:**
   - CRUD `/api/shop-sources` kèm chặn xóa khi đang sử dụng (`409 SHOP_IN_USE`), báo cáo `/api/shop-sources/report` tách rõ nhóm chưa phân bổ (`__unassigned__`), phân quyền chặt theo `allowed_user_ids_json`.
   - Hỗ trợ tách nhiều shop (`allocations_json`) trên phiếu thu chi với kiểm tra tổng phân bổ khớp tuyệt đối số tiền phiếu (`422`), cùng giao diện `ShopSourcesPanel` trong Cài đặt tiền và `ShopSourceSelect` có nút `+`.

4. **Wave 4 (`1cf2319`) - Thẻ giao diện React thật trong Chat Vico và 3 MCP mới:**
   - Mở rộng `ai_agent_messages.ui_cards_json`, allowlist nghiêm ngặt 7 loại thẻ React (`kpi_summary`, `filterable_table`, `link_inspector_card`, `reconciliation_diff`, `shop_comparison`, `timeline_history`, `quick_action_form`) dùng component thật của web, không render HTML hay mã từ mô hình.
   - Xử lý trực tiếp các truy vấn thực tế (`4.000đ này sao báo thiếu phiếu`, `mở phiếu đó`, `So sánh Kishop và KiyoMC`, `Mua RAM rồi còn thiếu gì`, `Ai chưa đóng BHXH`) kèm 3 công cụ MCP mới (`finance_inspect_document_links`, `finance_shop_revenue_report`, `erp_alerts_summary`).

5. **Wave 5 (`6db654e`) - Hoàn thiện Lương, BHXH và Tuyển dụng / CV / ATS:**
   - Bổ sung tham chiếu văn bản pháp luật theo ngày hiệu lực (`Luật BHXH 41/2024/QH15`, `NĐ 73/2024`, `NĐ 74/2024`, `NĐ 293/2025`, `NĐ 161/2026`, `Luật Thuế TNCN 109/2025`, `Luật Công đoàn 50/2024`), tách riêng KPCĐ 2% phần doanh nghiệp (không trừ lương NLĐ), `formulaLines` minh bạch cho từng dòng phiếu lương, kiểm tra điều kiện chốt lương, cấm chồng lấn khoảng hiệu lực BHXH (`409 INSURANCE_INTERVAL_OVERLAP`), và hỗ trợ chi lương từng phần liên kết `document_links`.
   - Tách hồ sơ ứng viên gốc (`hr_applicants`) khỏi từng lần ứng tuyển (`hr_recruitment_candidates`), gợi ý trùng lặp không tự gộp, kiểm tra trùng phòng/người phỏng vấn (`409 INTERVIEW_CONFLICT`), cấu hình kết nối ATS (`ats_connections`, `ats_sync_logs`) có adapter `mock` cục bộ chạy được, chuyển ứng viên đã nhận việc sang Nhân sự idempotent (`409 ALREADY_TRANSFERRED`) tôn trọng ngày hiệu lực nhận việc, và quy trình xóa dữ liệu cá nhân (`purge`).

6. **Wave 6 (commit hiện tại) - Nâng cấp 9 Tổng quan và Cổng Nghiệm thu:**
   - Triển khai `overviewMetricsEngine.mjs` và `/api/overviews/:domain` cho đủ 9 phân hệ (`executive`, `finance`, `einvoices`, `commerce`, `inventory_assets`, `hr_payroll`, `recruitment`, `crm_projects`, `portal_admin`) với công thức, thời điểm cập nhật, chênh lệch kỳ trước (báo trung thực `chưa tính được` khi mẫu số kỳ trước bằng 0/thiếu), phân quyền chặt cổng nhân viên và lưu tùy chỉnh ghim/ẩn/sắp xếp thẻ (`/api/overviews/preferences`).
   - Nhúng `OverviewMetricDeck` dùng chung vào các màn hình tổng quan hiện hữu (Điều hành, Tài chính, Kho và Tài sản, Nhân sự, CRM và Dự án) có tự động làm mới qua SSE.

## 2. Kết quả Kiểm thử Thực tế (Bằng chứng)

| Hạng mục kiểm thử | Kết quả | Ghi chú |
|---|---|---|
| Phase 10 API Suites + Guardrails (SQLite) | 15/15 PASS (0 fail) | Gồm đủ 6 suite Phase 10 và 4 AST guardrails |
| Phase 10 API Suites (PostgreSQL 18.6 cô lập) | 11/11 PASS (0 fail) | Chạy trên PostgreSQL 18.6 thực tế |
| Hồi quy 133 nghiệp vụ + Tax Hub + Vico SSE + MCP + HR | 43/43 PASS (0 fail) | 133/133 nghiệp vụ kế toán, 0 lỗi toàn vẹn |
| Web TypeScript (`tsc --noEmit`) | 0 lỗi | Sạch lỗi kiểu |
| Web Unit & UI Guardrail Tests (`npm test`) | 296/296 PASS (0 fail) | Đạt chuẩn 32px, font-weight 400, không em-dash |
| Web Production Build (`vite build`) | PASS | Đóng gói sạch không lỗi |
| Headless Chrome Desktop 1440x900 và Mobile 390x844 | 0 `pageErrors` | Đã xác thực phiên quản trị thật trên DOM |

## 3. Phân tách ranh giới Mock, Sandbox và Kết nối thật

- **Mock (giả lập cục bộ có kiểm soát):** Adapter ATS chế độ `mode: 'mock'` trong `ats_connections` / `ats_sync_logs`; fallback thẻ giao diện Vico khi không gọi LLM trả phí.
- **Sandbox (môi trường kiểm thử cô lập):** Các test tích hợp SePay / Tax Hub / Bank / eInvoice chạy trên SQLite và PostgreSQL 18.6 tạm thời.
- **Kết nối thật (chưa gọi trong quá trình kiểm thử):** CQT / eTax chính thức, chuyển khoản ngân hàng thật, gửi email/SMS thật, gọi LLM trả phí.

## 4. Danh mục tài liệu bàn giao tại `docs/phase10/`

- `docs/phase10/relations.csv`
- `docs/phase10/rules.csv`
- `docs/phase10/dashboard-metrics.csv`
- `docs/phase10/defects.csv`
- `docs/phase10/results.json`
- `docs/phase10/migration-and-rollback.md`
- `docs/phase10/handover.md`
