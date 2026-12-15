# Phạm vi kiểm tra KIYOVN ERP trên web cũ

Mốc đầu 6504d15. Chỉ nghiệm thu trong môi trường cô lập. Không phát hành nhánh này khi chưa xử lý phần kết nối API bên dưới.

## Điểm chặn tổng quan

Tệp legacy/api/index.mjs trên nhánh vẫn còn SQL cũ. Module overviewDocuments.mjs đã được đưa lên nhánh. Bản sửa kết nối nằm trong docs/phase10/overview-api.patch. Từ thư mục gốc, kiểm tra hash nguồn và chỉ áp dụng khi còn đúng phiên bản. Dừng nếu tệp có thay đổi khác để tránh ghi đè.

~~~sh
git hash-object legacy/api/index.mjs
git apply --check docs/phase10/overview-api.patch
git apply docs/phase10/overview-api.patch
git hash-object legacy/api/index.mjs
node --check legacy/api/index.mjs
cd legacy/api
node --test tests/overviewDocuments.test.mjs tests/phase10-balances.test.mjs tests/phase10-review.test.mjs tests/phase8-vico-section1-repro.test.mjs
~~~

Hash Git trước 9bc4c6057199f0bcc8f84fef2685ccf9486a80ff. Sau 904202f9fab5f1d948d41237d4315880db5faae8. Đã kiểm tra cú pháp bản nối cục bộ, chưa chạy thử chính tệp patch hoặc nghiệm thu HTTP. Sau khi tích hợp, chạy lại GET /finance/overview bằng máy chủ cô lập, xác minh cả màn hình và tệp xuất. Fixture SQLite phải thu 520.000đ, phải trả 180.000đ, giá trị chứng từ bán trong kỳ 670.000đ và mua trong kỳ 100.000đ. Kiểm tra đổi ngày 0 giờ Việt Nam và lặp lại với PostgreSQL. Không cộng doanh thu hai lần khi một chứng từ bán và hóa đơn cùng đại diện một nghiệp vụ. Vấn đề liên kết trùng này cần ca kiểm tra riêng, chưa được giải quyết chỉ bằng sửa SQL.

## Những gì đã thử

- Tái hiện 5 ca công nợ sai trên 7 ca ban đầu. Thêm 5 ca đối chiếu hóa đơn, trong đó 3 ca lỗi trước sửa. Sau sửa 12 ca đều đạt. Tổng 20 ca backend chọn lọc gồm 12 ca trên, 2 ca phân loại Vico, 5 ca Phase 8 và 1 ca tổng quan.
- Vico đối chiếu công nợ sau trả hàng và giảm giá, bỏ báo giá và chứng từ điều chỉnh khỏi danh sách nợ độc lập. Đối chiếu hóa đơn mua theo mã số thuế, ký hiệu và số hóa đơn đã khai. Đầu ra đã phát hành thiếu tham chiếu bán hàng được xếp cần xác minh. Không coi đó là yêu cầu lập phiếu thu. Chưa chứng minh hết các trường hợp đơn gộp, POS, phí sàn, đại lý, trả nhiều đợt hoặc chứng từ ngoài kỳ.
- Giao diện tài chính thêm thẻ quá hạn, số tiền và tỷ lệ trên số dư hiện tại, thời điểm cập nhật, đúng đường dẫn công nợ hai bên, cảnh báo khi tải lỗi và bỏ phản hồi cũ. Web 296 test đạt, typecheck và production build thành công. Chưa xác minh bằng trình duyệt.
- Chưa có kết quả toàn bộ API. Không chạy bộ gọi ra SePay khi chưa chứng minh cách ly. Cần máy chủ giả lập, chặn toàn bộ kết nối ra ngoài môi trường giả lập và kiểm tra lại các biến endpoint. Chromium thiếu tệp thực thi, chưa có bằng chứng E2E. Không dùng lại nhãn đạt Phase 9.

## Đối chiếu phạm vi chức năng còn mở

Tham chiếu danh mục sản phẩm công khai https://amis.misa.vn/ và danh sách nghiệp vụ của chủ dự án. Đây là danh sách cần nghiệm thu, không phải kết luận các tính năng trong cột đầu đều đang thiếu. Từng nhóm cần lập bảng menu → quyền → form → API → dữ liệu lưu → báo cáo → test với bằng chứng cho đúng phiên bản.

| Nhóm | Ca chốt cần thực hiện |
|---|---|
| Kế toán doanh nghiệp | Kiểm tra lại 133 ID trên nhánh hiện tại. Số dư ban đầu, sổ chi tiết, tổng hợp, dữ liệu nhiều kỳ, khóa và chuyển năm |
| Hộ kinh doanh, hợp tác xã | Tách hồ sơ áp dụng, phương pháp tính và mẫu sổ. Xác minh căn cứ trước khi sử dụng |
| Mua, bán, hóa đơn | Một đơn nhiều lần giao, nhiều đơn một hóa đơn, hóa đơn nhập tay và điện tử trùng, điều chỉnh và thay thế |
| Ngân hàng, ví, thu chi | Đối soát hai chiều, chuyển nội bộ, chi phí, sao kê, ứng trước, khoản vay và ngoại tệ |
| Sàn, bán lẻ, POS | Đơn 100.000đ, phí bù trừ 4.000đ, ngân hàng nhận 96.000đ. Không ghi phí hai lần. Kiểm tra shop Kishop và KiyoMC tách biệt |
| Kho, tài sản, CCDC | Lô, serial, tồn, tính giá, kiểm kê, phân bổ, khấu hao. Chi mua linh kiện phân biệt sửa máy, nhập kho, ứng trước |
| Sản xuất, công trình | Định mức, vật tư, sản phẩm dở dang, giá thành theo lệnh và hợp đồng, phế liệu |
| Thuế, chữ ký, cổng ngoài | Tách lập nội bộ, tệp xuất, ký giả lập, sandbox, kết quả tiếp nhận. Không tự gửi hồ sơ thật |
| CRM, marketing, khuyến mại | Tiềm năng đến báo giá, chốt đơn, chính sách giá, chiết khấu, công nợ, hoàn hàng và chăm sóc sau bán |
| Tuyển dụng và nhân sự | API nguồn tuyển, CV, chống trùng, lịch phỏng vấn, tiếp nhận, hồ sơ và hợp đồng theo ID |
| Công, lương, BHXH, thuế cá nhân | Đổi hợp đồng giữa kỳ, ca đêm, nghỉ, khóa công, tính lương, bảo hiểm, truy thu, chi hai lần từng phần và đối chiếu |
| Mục tiêu, đánh giá | Chu kỳ, người đánh giá, bằng chứng, phê duyệt và quyền xem kết quả |
| Văn phòng, công việc, quy trình | Giao việc, phê duyệt nhiều cấp, ủy quyền, lịch phòng, tệp, ký, tìm kiếm và lưu trữ |
| Chat, Vico và báo cáo | Thẻ tương tác, mở đúng chứng từ, cập nhật khi sửa, xem tiếp, cảnh báo tại nguồn, quyền theo pháp nhân và shop |
| Quản trị và tích hợp | Phân quyền, lịch sử thay đổi, nhập xuất, khôi phục bản sao, cấu hình kết nối và hồi quy trên trình duyệt |

Mỗi dòng phải thử nhánh hợp lệ, không hợp lệ, ngoại lệ và lỗi nguồn. Không dùng số trang mở được thay cho số nghiệp vụ đã làm đúng.
