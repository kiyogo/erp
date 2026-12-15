# Tiến độ Thực thi Phase 15-24 - KIYOVN ERP

- Nhánh làm việc: `phase15-24-kiyovn-integration`
- Trạng thái production: Không tác động dữ liệu thật, không triển khai production, chưa merge `main`.

| Giai đoạn | Trạng thái | Tóm tắt thực hiện | Bằng chứng / Commit |
|---|---|---|---|
| Bước 0: Hợp nhất chức năng | ĐẠT | Hợp nhất `96080ab` và `1298a6b`, giữ đủ 5 tệp giao nhau, cài `pdfjs-dist`, baseline SQLite + HR Gateway + Web 303/303 đạt | Commit Step 0 (hiện tại) |
| Phase 15: Một nguồn đối chiếu hóa đơn và thanh toán | ĐANG LÀM | Đang kiểm tra đa công ty, `/admin/finance/sales/output-invoices`, P15-075 + P15-875, `issuedWithoutCash`, đồng bộ liên tab SSE | Đang triển khai |
| Phase 16: Shop, nguồn thu chi và đối soát sàn | CHƯA CHẠY | Phân bổ đa shop, chặn xóa khi dùng trong `allocations_json`, lệch 999/1000/1001, P&L shop | - |
| Phase 17: Cảnh báo theo ngữ cảnh toàn web | CHƯA CHẠY | Ma trận cảnh báo, mua RAM đa mục đích, kiểm tra `source_document`, ngoại lệ và cấm miễn lỗi cân đối | - |
| Phase 18: Nghiệm thu 133 nghiệp vụ và pháp lý | CHƯA CHẠY | `parity.csv`, `legal.csv`, 5 ô ngoại lệ Phase 5, 22 ca chuyên sâu Phụ lục C | - |
| Phase 19: Lương, BHXH, tuyển dụng, CV và nhận việc | CHƯA CHẠY | Chi lương 2 đợt (4tr + 6tr), ca 950.000đ tài khoản chi rõ ràng, BHXH, ATS + Maildir + chuyển nhân sự | - |
| Phase 20: Vico và MCP toàn web | CHƯA CHẠY | 5 lỗi lịch sử Vico (openTickets slice, 37 findings phân trang, 5001 dòng, companyId, route), 14 nhóm quy tắc, 7 ca nghiệm thu | - |
| Phase 21: Kiểm kê từng ô nhập, dropdown, dialog và nút + | CHƯA CHẠY | `inventory.csv` từ AST + runtime, chuẩn nút `+`, `EmployeeQuickCreateDialog`, 10+ trường nhân sự cụ thể | - |
| Phase 22: Nâng cấp 9 trang tổng quan | CHƯA CHẠY | Đối chiếu 40 chỉ số Phụ lục D, sửa công thức lệch, kiểm tra route `/admin/finance/cash/transactions` | - |
| Phase 23: Kết nối đối tác, XML và ký số | CHƯA CHẠY | `providers.csv`, SoftHSM XMLDSig/PKCS#11 (`phase14-token.e2e.mjs`), phân tách mock/sandbox/thật | - |
| Phase 24: Kiểm thử trình duyệt thật và bàn giao | CHƯA CHẠY | `finance-133.csv`, `routes-65.csv`, `browser-cases.jsonl`, `results.json`, validator, `handover.md` | - |
