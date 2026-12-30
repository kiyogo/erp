# KiyoERP dễ dùng cho người mới

Bản kiểm tra ngày 30/12/2026 trên web cũ. Bản đầu tiên là `8323ca7`. Các ca kiểm tra được bổ sung sau từng đợt. Tài liệu phân biệt thay đổi đã phát hành với đề xuất theo 253 mục menu và 24 tình huống cần nghiệm thu.

## Cách dùng ngay

| Tôi muốn | Thao tác | Kết quả |
|---|---|---|
| Giữ việc đang làm khi đổi chiều rộng | Kéo hẹp cửa sổ. Bấm Hiện danh mục ứng dụng nếu cần, Esc để đóng danh mục. | Giữ kỳ, bộ lọc và ô nhập. Đóng ứng dụng hoặc tải lại trang vẫn cần lưu trước. |
| Đối chiếu từng nguồn | Tìm `khai thue`. Tại Đối chiếu theo nguồn, chọn KiyoMC, KiShop hoặc MAM rồi bấm Lọc khi cần cập nhật. | Giữ nguồn và loại đang xem. Nếu kỳ mới không có loại đó, chọn Tất cả loại phát sinh để xem lại. |
| Chốt tờ khai | Tìm `khai thue`, chọn kỳ nhanh, tất cả ứng dụng và đúng mẫu. | Ô kỳ nhanh hiện tên khi ngày khớp trọn kỳ. Chốt chỉ lưu bản đối chiếu trong ERP. Nếu số liệu thay đổi, kiểm tra nguyên nhân trước khi mở khóa. |
| Kiểm tra hợp đồng | Vào Văn bản, Tổng quan. Mở cảnh báo chờ ký hoặc duyệt để xem từng hợp đồng. | Một bên ký được tính là có chữ ký. Muốn biết đã ký đủ chưa, xem trạng thái từng bên ở Hợp đồng. |
| Xem sao kê | Bấm Tìm kiếm và gõ `sao ke`. Mở Tài khoản ngân hàng rồi chọn tài khoản và Sao kê. | Mở đúng khu vực. Không tự chọn tài khoản tiền. |
| Ghi nhận rút ví nội bộ | Tìm `rut tien` rồi mở Chuyển tiền nội bộ. | Mở màn hình ERP. Tìm kiếm không tạo lệnh. Đối chiếu giao dịch đã nhận trước khi lập phiếu. |
| Nhập hóa đơn mua | Gõ `hd mua`. Chọn nhập tay, XML hoặc bảng kê. | Xem lỗi theo tệp hoặc dòng. Dòng hợp lệ có thể đã được nhập. Chỉ sửa các mục lỗi rồi nhập lại. |
| Lập đơn khi chưa nhận hóa đơn | Gõ `don mua`, bấm Thêm chứng từ mua. Chọn Chờ hóa đơn nếu sẽ nhận sau. Nếu chọn Không có hóa đơn, chọn lý do hoặc Chưa rõ. | Nhận hàng và nhập kho được xét riêng. Ghi sổ tự động bị khóa ở nhánh thiếu hóa đơn. |
| Nhập giá nhanh | Nhập `250k` ở đơn giá rồi nhấn Enter. Dùng Hoàn tác khi xóa nhầm. | Giá là 250.000 đồng. Xóa dòng cuối làm trống số tiền tính theo dòng. |
| Tìm bằng bàn phím | Mở Tìm kiếm ở giao diện cửa sổ hoặc Ctrl + K ở giao diện cổ điển. Gõ không dấu, bấm lên xuống, Enter. | Dùng danh sách được cấp quyền. Esc xóa từ tìm ở menu bắt đầu, bấm lần nữa để đóng. |

Các thao tác trên giữ quyền cũ. Người xem không được cấp thêm quyền nhập, sửa, hủy, ghi sổ, ký hoặc chuyển tiền. Không có thay đổi hồi tố với các chứng từ đã lưu. Không lấy ví dụ trong hồ sơ thiết kế làm dữ liệu doanh nghiệp.

## Khi nào hệ thống nên hỏi

- Không có lựa chọn hợp lệ thì chỉ rõ danh mục còn thiếu. Có quyền tạo mới thì dùng nút thêm sẵn có.
- Một lựa chọn đã xác minh thì điền vào ô bắt buộc còn trống. Đã áp dụng có giới hạn cho đơn vị tính, nhóm, tiền tệ, phòng ban, chức danh và dự án ở biểu mẫu chung. Không tự chọn theo dòng còn lại sau khi gõ tìm kiếm.
- Có từ hai lựa chọn thì cho tìm bằng từ quen dùng. Tránh hỏi lại thông tin vừa nhập. Giữ nguyên số 0 và giá trị đã tải từ hồ sơ.
- Có tác động đến thuế, sổ, thanh toán, phân quyền hoặc chữ ký thì hiện căn cứ và yêu cầu xác nhận phù hợp. Không dùng giá trị duy nhất của một danh sách lọc làm bằng chứng nghiệp vụ.
- Chỉ hiện trường phụ đúng lúc. Ví dụ khi mua trả ngay mới cần tài khoản chi. Khi thiếu hóa đơn mới hỏi lý do. Khi có dòng hàng mới cần nhân bản. Khi có lịch sử mới hiện Hoàn tác.

## Các lỗi đã xử lý và cách phát hiện nếu tái diễn

| Tình huống | Xử lý đã phát hành | Kiểm tra lại |
|---|---|---|
| Tìm không dấu, khác thứ tự hoặc theo tên quen dùng | Tìm chung trên hai giao diện. Bỏ cắt ở 18 kết quả. | So tập 252 đường dẫn với danh mục từ khóa. Thử tập quyền rỗng. |
| Thanh cuộn làm co bảng | Canvas nổi ở vùng làm việc, bảng, thanh bên, hộp thoại và một số vùng Office. Cảm ứng, bánh xe và bàn phím vẫn cuộn bằng trình duyệt. | Đo chiều rộng và chiều cao khi hiện, ẩn, kéo hai trục. Kiểm tra cả chế độ tương phản bắt buộc. |
| Không biết vì sao lưu không được | Đưa con trỏ đến lỗi đầu tiên đang hiển thị ở biểu mẫu chung khi gửi. | Thử hai biểu mẫu cùng mở và trường bị ẩn. |
| Danh mục tải muộn đè giá trị cũ | Kiểm tra ngay trước khi điền. | Mở hồ sơ có giá trị cũ khác lựa chọn duy nhất. Kiểm tra cả số 0. |
| Chọn thiếu hóa đơn làm đổi tình trạng hàng | Tách nhận hàng, tự nhập kho, lý do và ghi sổ. Không tự phân loại chi phí bị loại. | Đổi qua lại ba tình trạng, kiểm tra nhập kho và nhật ký ở môi trường thử. |
| Thuế suất điền sẵn khi thiếu căn cứ | Bỏ mức mặc định ở các biểu mẫu mua, bán, hóa đơn nháp và nhập tay đã sửa. Kiểm tra lại theo ngày. | Đổi ngày qua mốc chính sách. Thử mức 0%, không chịu thuế và chưa biết. |
| Ghép sai vì gần ngày hoặc lệch ít tiền | Tự ghép cần đúng một khoản chi còn trống, đúng đơn vị, số tiền, MST và số hóa đơn trong khoảng 30 ngày. | Hai ứng viên, thiếu tham chiếu, chênh 1 đồng hoặc đã ghép phải dừng. Khoảng ngày là tiêu chí kỹ thuật. |
| Giá lẻ làm tròn quá sớm, xóa hết dòng còn tiền | Tính tích theo độ chính xác số lượng và giá, làm tròn một lần. Xóa và hoàn tác cập nhật tổng. | Thử 50 nhân 2,01 đồng cho 101 đồng, thử xóa dòng cuối và khôi phục. |
| Tệp trùng khác tiền hoặc không đọc được thuế | So ngày, tiền trước thuế, thuế suất, thuế, tổng và đồng tiền ở cùng khóa. Báo lỗi từng nguồn. | Nhập bản giống, bản sửa tiền và bản sai MST bên mua. Bản gốc phải còn nguyên. |
| Nhật ký có mã khó hiểu | Bổ sung tên tiếng Việt cho giao dịch ngân hàng tạo thủ công. | Đối chiếu các mã ghi nhật ký với danh mục nhãn trong kiểm thử API. |

Không có thống kê tần suất lỗi của người dùng trong đợt này. Ưu tiên bên dưới dựa trên rủi ro sai số liệu, mất thao tác và mức độ ảnh hưởng. Trong hai lần quan sát ban đầu, hộp nhập trống biến mất. Khi thử lại có nội dung, hộp vẫn mở hơn hai phút qua cả kiểm tra lỗi, đổi lựa chọn và cuộn. Cần tái hiện trước khi kết luận nguyên nhân.

## Đề xuất theo thứ tự triển khai

| Ưu tiên | Khu vực | Thay đổi đề xuất | Điều kiện chấp nhận |
|---|---|---|---|
| 1 | Thuế và hóa đơn | Một hồ sơ cho XML, PDF, ảnh và bản điều chỉnh. So từng nhóm thuế, hiện riêng phần chưa đọc được. | Tệp trùng không nhân công nợ. Mỗi số liệu trở về đúng trang hoặc trường gốc. Không suy diễn xác thực chữ ký từ sự hiện diện của thẻ XML. |
| 1 | Tiền và sổ | Cho phân bổ một khoản chi cho nhiều hóa đơn và ngược lại. Hiện số đã ghép, còn lại và phí. | Khóa giao dịch khi xác nhận. Thử phân bổ vượt 1 đồng và thử đồng thời hai phiên. Đảo đúng phần liên kết. |
| 1 | Kinh doanh | Phân biệt tiền nạp ví, thưởng, mua ngay gói tháng, chuyển sang tháng, sử dụng theo giờ, hoàn tiền và phí. | Đối chiếu theo mã nguồn, thời gian sử dụng và kỳ cung cấp. Tiền nạp không tự động tính là doanh thu. |
| 1 | Hệ thống | Hiện pháp nhân, kỳ, vai trò và phạm vi ủy quyền ngay nơi thao tác. Giữ phiên bản chính sách đã dùng. | Hai đơn vị trùng tên, ủy quyền hết hạn, mở lại URL cũ và đối chiếu sau khôi phục. |
| 2 | Hôm nay | Ưu tiên đến hạn, đang chờ tôi và cần bổ sung ngay trên bảng điều khiển. Một chứng từ chỉ có một việc chính. | Mở đúng hồ sơ, giữ bộ lọc khi quay lại, cập nhật sau khi người khác xử lý. |
| 2 | Kho và tài sản | Tách đặt, nhận, trả và bàn giao. Cho nhận một phần và quét số sê-ri. | Đặt 10 nhận 8 thì tồn tăng 8. Trùng số sê-ri phải chỉ ra nơi đang giữ. |
| 2 | Nhân sự | Một nguồn cho hồ sơ, hợp đồng, ca, phép, bảo hiểm và lương. Chỉ hỏi dữ liệu còn thiếu ở từng bước. | Sửa ca sau chốt tạo chênh lệch cần duyệt. Không ghi trùng lương hoặc tự duyệt đề nghị của mình. |
| 2 | Của tôi | Hiện việc cá nhân trước, giải thích thay đổi công và lương, mở đúng đơn cần bổ sung. | Nhân viên chỉ xem hồ sơ hợp lệ, không mở được dữ liệu người khác bằng đường dẫn cũ. |
| 3 | Cộng tác | Nối việc, trao đổi, tệp, ticket và lịch. Đặt hành động chính ở nơi đọc yêu cầu. | Mất quyền thì liên kết cũ không còn tải được. Đặt phòng trùng hiện khung giờ còn trống. |

### Quy tắc riêng cần đối soát với nguồn thực

- Với KiyoMC, mua ngay nghĩa là mua gói thuê tháng. Phân biệt với dùng theo giờ và chuyển đổi gói trong kỳ. Đối chiếu số dư tiền thật, phần tặng và dịch vụ đã cung cấp trước khi kết luận doanh thu.
- Với MAM, kiểm tra tiền tố ở đầu nội dung theo mô tả chủ hệ thống, rồi xác minh mã giao dịch và phiên máy chủ theo giờ. Chữ MAM nằm giữa nội dung chưa đủ căn cứ.
- Với KiShop, tách bán trực tiếp với thu hộ. Đối chiếu đơn, tiền phải trả đối tác, phí, hoàn và tranh chấp. Không lấy toàn bộ tiền về tài khoản làm doanh thu một cách mặc định.
- Với Thẻ Siêu Rẻ, nối lệnh rút, người chuyển hộ và sao kê nhận. Tách gốc, phí thực tế và tiền cá nhân. Không nhân đôi dòng nhận, không tính lệnh đã hủy. Không đặt một mức phí cố định cho mọi kênh.
- Khi chuyển sang kỳ khác, lưu nguồn văn bản, ngày áp dụng, loại đơn vị, chế độ sổ, phương pháp thuế và ngoại lệ. Thay đổi chính sách cần được thẩm định trước khi áp dụng vào chứng từ có thật.

## Theo dõi 24 tình huống trong thiết kế nghiệp vụ

“Đã thử” chỉ áp dụng cho phạm vi nêu trong cột cuối. “Một phần” cần thêm bước hoặc dữ liệu. “Cần thử” chưa có bằng chứng đủ trong đợt này.

| Ca | Trạng thái | Phạm vi và điều còn thiếu |
|---|---|---|
| 01 | Một phần | Phân biệt bản nhập trùng. Chưa ghép PDF và XML thành một hồ sơ nhiều tệp. |
| 02 | Đã thử | Cùng khóa khác số tiền báo xung đột, giữ tổng cũ. Cần xác minh quan hệ thay thế với nhà cung cấp. |
| 03 | Cần thử | PDF năm trang có trang ảnh, đối chiếu cả tổng trang cuối và nguồn từng ô. |
| 04 | Đã thử | XML có 8%, 10%, KCT và giảm chung 30.000 đồng. Tách theo tổng hợp của nhà cung cấp. Kiểm tra cả nhập lại, lệch tiền và bút toán cân. Không chia theo tỷ lệ tự suy diễn. |
| 05 | Đã thử | Phân biệt thuế suất 0%, không chịu thuế, không kê khai và không đọc được trong luồng nhập đã sửa. |
| 06 | Một phần | Chặn MST người mua được cung cấp khác hồ sơ. Chưa thử chuyển chứng từ giữa hai đơn vị có ủy quyền. |
| 07 | Đã thử | Chọn Không có hóa đơn vẫn Chờ xử lý, ghi sổ tự động bị khóa. Kiểm tra trên web không ghi chứng từ thật. |
| 08 | Một phần | Tách lý do theo người bán. Cần đường dẫn đến bộ hồ sơ và bảng kê đúng trường hợp. |
| 09 | Một phần | Đã thử 4.999.999 đồng, 5.000.000 đồng và 5.000.001 đồng trong bộ quy tắc. Cần thử ngoại lệ và từng phương pháp trên giao diện. |
| 10 | Đã thử | Hai hóa đơn 2,9 và 2,4 triệu cùng ngày. Thử khác phòng ban, MST, ngày và pháp nhân, có bằng chứng riêng một phần và gỡ lại trên dữ liệu thử. |
| 11 | Cần thử | Trả chậm, đến hạn thiếu một phần, sau đó có chứng từ bổ sung. Kiểm tra từng kỳ. |
| 12 | Đã thử | Chọn lại thuế suất theo ngày và từ chối mức 8% ngoài khoảng hiện cấu hình. Cần cập nhật khi có chính sách mới. |
| 13 | Đã thử | Hai khoản chi cùng tiền hoặc sai tham chiếu không tự ghép. |
| 14 | Đã thử | Chi 9 triệu cho hai hóa đơn 4 và 5 triệu, gỡ riêng, chia một hóa đơn cho hai khoản chi, chặn vượt 1 đồng. Hai phiên PostgreSQL tranh cùng số dư, chỉ một phiên lưu được. |
| 15 | Một phần | Kiểm tra ghép, gỡ và chặn tái sử dụng. Cần kiểm tra trọn luồng phiếu chi đã ghi sổ trước hóa đơn. |
| 16 | Đã thử | Hai yêu cầu ghi sổ cùng lúc trên PostgreSQL cô lập trả 201 và 409. Kiểm tra đúng một bút toán theo khóa nguồn. Chưa mô phỏng hai vai trò khác nhau. |
| 17 | Một phần | Đã so tổng thuê tháng sau hoàn và tiền tính theo giờ trên web với nguồn KiyoMC. Chưa có chuỗi từng giao dịch kèm phần tặng và hoàn một phần. |
| 18 | Một phần | Đã so tổng đơn hoàn thành với phí sàn và tiền người bán nhận. Cần kiểm tra tranh chấp và hoàn một phần theo từng đơn KiShop. |
| 19 | Cần thử | Sửa ca sau chốt công đã chạy lương. Phải duyệt lại đúng chênh lệch. |
| 20 | Cần thử | Nhận thiếu và quét lại số sê-ri đã cấp phát. |
| 21 | Cần thử | Mất phản hồi sau ký. Tra cứu bằng mã cũ trước khi thử lại ở môi trường nhà cung cấp. |
| 22 | Một phần | Đã kiểm tra kỳ tháng, quý, năm và chặn xuất nếu dữ liệu đổi sau chốt. Chưa xác minh phản hồi của HTKK, cơ quan thuế và ngân hàng. |
| 23 | Một phần | Kiểm tra khóa kỳ và nguồn đã ghi. Cần thử đầy đủ quyền điều chỉnh và lưu vết. |
| 24 | Cần thử | Khôi phục sang máy cô lập, so báo cáo, quyền, liên kết cũ và chứng từ gốc. |

## Phụ lục đối chiếu menu

Đã đối chiếu tên mã và đường dẫn tĩnh với `legacy/web/src/data/menuData.tsx`. Có 196 mục cuối quản trị, 21 mục cuối nhân viên và 36 nhóm. Nhóm quản trị không có URL riêng. Các bảng là đề xuất để nghiệm thu, không phải danh sách các tính năng đã triển khai. Đường dẫn vẫn giữ nguyên, quyền thực tế còn tùy vai trò. Các tuyến phụ và mục ủy quyền phát sinh cần kiểm tra riêng.

Ưu tiên 1 là đối chiếu số liệu và quyền, 2 là hoàn thành công việc, 3 là giảm thao tác. Khi thử từng hàng, kiểm tra cả dữ liệu trống, sai quyền, mất mạng sau khi lưu, hai người chỉnh cùng lúc và thao tác quay lại trên màn hình hẹp.

### Hôm nay với 11 mục và nhóm

| Mục hiện tại và mã | Tìm theo việc | Ưu tiên | Kiểm tra tại đường dẫn cũ |
|---|---|---|---|
| Bảng điều khiển `dashboard` | Việc của tôi | 2 | `/admin/dashboard` Mở thẳng chứng từ có việc đến hạn và giữ bộ lọc khi quay lại. |
| Vico `ai` | Hỏi Vico | 2 | `/admin/ai` Mỗi con số đi kèm nguồn và kỳ. Đề xuất thay đổi chỉ tạo nháp. |
| Đề xuất `hr-proposals` | Duyệt đề xuất | 2 | `/admin/hr/proposals` Lọc loại nhân sự trong hàng đợi chung. Người lập theo dõi được bước đang chờ. |
| Việc cần làm `ast-todo` | Việc của tôi | 2 | `/admin/assets/todo` Lọc việc thiết bị đến hạn, mở đúng hồ sơ. |
| Tổng quan `wf-overview` | Duyệt và theo dõi | 2 | `/admin/workflows/overview` Một yêu cầu có bước, người duyệt, hạn, lý do trả và lịch sử bất biến. |
| Danh sách quy trình `wf-list` | Duyệt và theo dõi | 2 | `/admin/workflows/list` Một yêu cầu có bước, người duyệt, hạn, lý do trả và lịch sử bất biến. |
| Yêu cầu `wf-requests` | Duyệt và theo dõi | 2 | `/admin/workflows/requests` Một yêu cầu có bước, người duyệt, hạn, lý do trả và lịch sử bất biến. |
| Lịch sử xử lý `wf-history` | Duyệt và theo dõi | 2 | `/admin/workflows/history` Một yêu cầu có bước, người duyệt, hạn, lý do trả và lịch sử bất biến. |
| Quy trình (nhóm) `workflows` | Yêu cầu | 2 | `/admin/workflows` Mặc định việc tôi phải duyệt, tab kế bên cho yêu cầu tôi gửi. |
| Thông báo của tôi `notif-my` | Thông báo | 2 | `/admin/notifications/my` Nhóm theo hồ sơ. Đọc thông báo không đồng nghĩa đã xử lý. |
| Thông báo (nhóm) `notifications` | Thông báo | 2 | `/admin/notifications` Mở thông báo cá nhân theo quyền. |

### Kinh doanh với 24 mục và nhóm

| Mục hiện tại và mã | Tìm theo việc | Ưu tiên | Kiểm tra tại đường dẫn cũ |
|---|---|---|---|
| Tổng quan `crm-overview` | Đối tác | 2 | `/admin/crm/overview` Một hồ sơ nhiều vai trò. So MST, chi nhánh, tài khoản và lịch sử trước khi gộp. |
| Khách hàng `crm-customers` | Đối tác | 2 | `/admin/crm/customers` Một hồ sơ nhiều vai trò. So MST, chi nhánh, tài khoản và lịch sử trước khi gộp. |
| Nhà cung cấp `crm-suppliers` | Đối tác | 2 | `/admin/crm/suppliers` Một hồ sơ nhiều vai trò. So MST, chi nhánh, tài khoản và lịch sử trước khi gộp. |
| Đối tác `crm-partners` | Đối tác | 2 | `/admin/crm/partners` Một hồ sơ nhiều vai trò. So MST, chi nhánh, tài khoản và lịch sử trước khi gộp. |
| Khuyến mại `crm-promotions` | Chính sách khách hàng | 2 | `/admin/crm/promotions` Lưu phiên bản ưu đãi theo dòng, tách tiền thật và quyền lợi tặng. |
| Khách hàng thân thiết `crm-loyalty` | Chính sách khách hàng | 2 | `/admin/crm/loyalty` Lưu phiên bản ưu đãi theo dòng, tách tiền thật và quyền lợi tặng. |
| Phản hồi khách hàng `crm-feedback` | Chăm sóc | 2 | `/admin/crm/feedback` Tạo yêu cầu hỗ trợ có hạn xử lý, liên kết đơn, tránh sao chép thông tin riêng tư. |
| Đánh giá nhà cung cấp `crm-suppliers-eval` | Nhà cung cấp | 2 | `/admin/crm/suppliers-eval` Điểm đánh giá thương mại tách riêng kết quả rà soát thuế có nguồn. |
| Hoa hồng bán hàng `crm-commissions` | Hoa hồng | 2 | `/admin/crm/commissions` Tính trên cơ sở đã duyệt. Đơn hoàn phát sinh dòng giảm có tham chiếu. |
| Khách hàng và đối tác (nhóm) `crm` | Đối tác | 2 | `/admin/crm` Giữ bộ lọc khách hàng, nhà cung cấp và đối tác. |
| Mua hàng › Đề nghị mua sắm `fin-pur-requests` | Đề nghị mua | 2 | `/admin/finance/purchasing/requests` Kiểm tra hạn mức và tồn kho, chuyển đề nghị đã duyệt thành đơn. |
| Mua hàng › Chứng từ mua hàng `fin-pur-orders` | Mua hàng | 2 | `/admin/finance/purchasing/orders` Hỏi hàng đã nhận chưa và có chứng từ gì. Đi theo cùng luồng với nút từ cảnh báo. |
| Mua hàng › Nhập khẩu và Thuế đặc biệt `fin-pur-customs` | Nhập khẩu | 1 | `/admin/finance/purchasing/customs` Nối tờ khai, trị giá, thuế đã nộp và phân bổ chi phí vào lô. |
| Mua hàng (nhóm) `fin-purchasing` | Mua hàng | 2 | `/admin/finance/purchasing` Lối tắt hóa đơn và công nợ dẫn cùng hồ sơ, giữ lọc nhà cung cấp. |
| Bán hàng › Chứng từ bán hàng `fin-sale-orders` | Bán hàng | 2 | `/admin/finance/sales/orders` Tách giao hàng, nghiệm thu dịch vụ, lịch lập hóa đơn và thu tiền. |
| Bán hàng › Chính sách giá bán `fin-sale-price` | Giá bán | 2 | `/admin/finance/sales/price-policies` Hiện giá gồm hay chưa gồm thuế. Tách chiết khấu và thời gian hiệu lực. |
| Bán hàng › Bán quầy POS `fin-sale-pos` | Bán tại quầy | 2 | `/admin/finance/sales/pos` Khóa ca và đối chiếu máy tính tiền, tiền mặt, ngân hàng, hoàn trả. |
| Bán hàng › Sàn thương mại điện tử `fin-sale-ecom` | Sàn | 2 | `/admin/finance/sales/ecommerce` Phân biệt bán trực tiếp và trung gian. Đối chiếu gộp, phí, phải trả, hoàn. |
| Bán hàng › Bảo hành và Đổi trả `fin-sale-rma` | Đổi trả và bảo hành | 2 | `/admin/finance/sales/rma` Liên kết đơn gốc, hàng trả, chứng từ sửa sai và hoàn tiền từng phần. |
| Bán hàng (nhóm) `fin-sales` | Bán hàng | 2 | `/admin/finance/sales` Mở danh sách đơn và trạng thái hoàn thành nghĩa vụ. |
| Hệ thống › Nhà cung cấp `ast-sys-prov` | Nhà cung cấp | 2 | `/admin/assets/system/suppliers` Mở cùng hồ sơ đối tác, lọc nguồn mua tài sản. |
| Danh mục dịch vụ `svc-catalog` | Dịch vụ | 2 | `/admin/services/catalog` Liên kết danh mục, cam kết, sự cố và bồi hoàn được duyệt. |
| Cam kết SLA `svc-sla` | Dịch vụ | 2 | `/admin/services/sla` Liên kết danh mục, cam kết, sự cố và bồi hoàn được duyệt. |
| Dịch vụ doanh nghiệp (nhóm) `services` | Dịch vụ | 2 | `/admin/services` Liên kết danh mục, cam kết, sự cố và bồi hoàn được duyệt. |

### Tiền và sổ với 34 mục và nhóm

| Mục hiện tại và mã | Tìm theo việc | Ưu tiên | Kiểm tra tại đường dẫn cũ |
|---|---|---|---|
| Tổng quan `fin-overview` | Tổng quan | 1 | `/admin/finance/overview` Số dư và chênh lệch mở được tới bút toán nguồn theo pháp nhân. |
| Tiền và Ngân hàng › Tổng quan dòng tiền `fin-cash-flow` | Dòng tiền | 1 | `/admin/finance/cash/flow` Tách dòng tiền thực, dự báo và chuyển nội bộ. So khớp số dư cuối ngày. |
| Tiền và Ngân hàng › Thu, chi tiền `fin-cash-trx` | Thu chi | 1 | `/admin/finance/cash/transactions` Phân loại nguồn và người nhận trước khi gợi ý đối ứng. Gắn lại khoản đã có. |
| Tiền và Ngân hàng › Tài khoản ngân hàng `fin-cash-bank` | Đối chiếu ngân hàng | 1 | `/admin/finance/cash/bank/accounts` Xếp giao dịch chưa ghép trước. Chỉ xác nhận khi chứng cứ khớp. |
| Tiền và Ngân hàng › Chuyển tiền nội bộ `fin-cash-transfer` | Chuyển nội bộ | 1 | `/admin/finance/cash/transfer` Ghép hai đầu, treo phần đang chuyển và tách phí. Loại khỏi doanh số. |
| Tiền và Ngân hàng › Kiểm kê quỹ `fin-cash-audit` | Kiểm kê quỹ | 1 | `/admin/finance/cash/audit` Khóa thời điểm đếm, so tồn sổ với biên bản có người duyệt chênh. |
| Tiền và Ngân hàng › Khoản vay `fin-cash-loans` | Khoản vay | 1 | `/admin/finance/cash/loans` Tách gốc, lãi và phí theo lịch. Rà nguồn cho vay trước khi ghi thu nhập. |
| Tiền và Ngân hàng (nhóm) `fin-cash` | Tiền | 1 | `/admin/finance/cash` Mở sổ quỹ và bảng đối chiếu ngân hàng. |
| Mua hàng › Công nợ phải trả `fin-pur-debt` | Phải trả | 1 | `/admin/finance/purchasing/debt` Tách hạn công nợ và hạn kiểm tra chứng từ thanh toán thuế. |
| Bán hàng › Doanh thu nhận trước `fin-sale-3387` | Tiền nhận trước | 1 | `/admin/finance/sales/deferred-revenue` Đối chiếu tiền thực, phần đã cung cấp và phần còn nghĩa vụ. |
| Bán hàng › Công nợ phải thu `fin-sale-debt` | Phải thu | 1 | `/admin/finance/sales/debt` Phân bổ một khoản cho nhiều chứng từ. Không cho phân bổ vượt số còn mở. |
| Tài sản và Chi phí › Chi phí trả trước `fin-prepaid` | Phân bổ | 1 | `/admin/finance/prepaid-expenses` Tổng các kỳ đúng giá trị gốc. Phần lẻ vào kỳ cuối theo chính sách. |
| Tài sản và Chi phí › Tạm ứng `fin-advances` | Tạm ứng | 1 | `/admin/finance/advances` Cấn trừ theo người và mục đích. Chứng từ công tác đã quyết toán không dùng lại. |
| Tài sản và Chi phí › Tính giá thành `fin-costing` | Giá thành | 1 | `/admin/finance/costing` Lưu tiêu thức, đối tượng và chi phí dở dang theo lần tính. |
| Tài sản và Chi phí (nhóm) `fin-assets-costs` | Chi phí | 1 | `/admin/finance/assets-costs` Liên kết sổ tài sản và lịch phân bổ, không sao chép hồ sơ. |
| Kế toán tổng hợp › Sổ Cái và Chứng từ khác `fin-gen-other` | Nhật ký và Sổ Cái | 1 | `/admin/finance/general/other` Hai góc nhìn của bút toán đã ghi, truy ngược hồ sơ và bút toán đảo. |
| Kế toán tổng hợp › Kết chuyển và Khóa sổ kỳ `fin-gen-pl` | Khóa kỳ | 1 | `/admin/finance/general/profit-loss` Kiểm tra các sổ chi tiết rồi mới khóa. Mở lại có phê duyệt và so chênh. |
| Kế toán tổng hợp › Kiểm tra đối chiếu sổ sách `fin-gen-11audit` | Kiểm tra sổ | 1 | `/admin/finance/general/eleven-audit` Gộp theo lỗi gốc. Mở đúng chứng từ gây lệch, chạy lại sau sửa. |
| Kế toán tổng hợp › Ghi sổ và Chuẩn hóa `fin-gen-batch-merge` | Ghi sổ hàng loạt | 1 | `/admin/finance/general/batch-merge` Xem trước từng dòng. Gửi lại chỉ xử lý dòng chưa thành công. |
| Kế toán tổng hợp › Tỷ giá ngoại tệ `fin-gen-fx` | Ngoại tệ | 1 | `/admin/finance/general/fx-revaluation` Lưu nguyên tệ, nguồn tỷ giá, ngày và khoản chênh lệch. |
| Kế toán tổng hợp › Bút toán định kỳ `fin-gen-rec-ai` | Bút toán định kỳ | 1 | `/admin/finance/general/recurring-ai` Một mẫu một kỳ một lần tạo. Thay mẫu chỉ tác động từ kỳ chọn. |
| Kế toán tổng hợp › Sổ quản trị và Hợp nhất `fin-gen-dual` | Hợp nhất | 1 | `/admin/finance/general/dual-book-branch` Xác nhận phạm vi pháp nhân và đối ứng nội bộ, không sửa sổ riêng. |
| Kế toán tổng hợp › Vốn góp cổ đông `fin-equity` | Vốn góp | 1 | `/admin/finance/equity` Nối cam kết, chứng từ góp thực và cổ đông. Không đưa vào bán hàng. |
| Kế toán tổng hợp (nhóm) `fin-general` | Kế toán tổng hợp | 1 | `/admin/finance/general` Truy cập kiểm tra, điều chỉnh và khóa ngay từ số liệu. |
| Báo cáo › Trung tâm báo cáo `fin-rep-center` | Trung tâm báo cáo | 1 | `/admin/finance/reports/center` Lưu tiêu chí và người nhận. Rà quyền lại tại lúc xuất hoặc gửi. |
| Báo cáo › Lịch gửi báo cáo tự động `fin-rep-schedules` | Trung tâm báo cáo | 1 | `/admin/finance/reports/schedules` Lưu tiêu chí và người nhận. Rà quyền lại tại lúc xuất hoặc gửi. |
| Báo cáo › Báo cáo tài chính `fin-gen-fs` | Báo cáo tài chính | 1 | `/admin/finance/general/statements` Mở tới bảng cân đối phát sinh và bút toán, đóng phiên bản đã duyệt. |
| Báo cáo › Phân tích tài chính `fin-analysis` | Phân tích | 1 | `/admin/finance/analysis` Tách thực tế với kế hoạch. Nêu nguồn và thời gian đồng bộ. |
| Báo cáo › Dự báo dòng tiền `fin-cash-forecast` | Phân tích | 1 | `/admin/finance/cash/forecast` Tách thực tế với kế hoạch. Nêu nguồn và thời gian đồng bộ. |
| Báo cáo › Ngân sách `fin-bud-plans` | Ngân sách | 1 | `/admin/finance/budget/plans` Theo dõi đã cam kết, đã chi, còn được dùng. Vượt mức chuyển duyệt. |
| Báo cáo › Báo cáo kho và Hóa đơn `fin-inv-reports` | Trung tâm báo cáo | 1 | `/admin/finance/inventory/reports` Dùng chế độ xem theo kho, hóa đơn hoặc pháp nhân từ một nguồn. |
| Báo cáo (nhóm) `fin-reports` | Trung tâm báo cáo | 1 | `/admin/finance/reports` Dùng chế độ xem theo kho, hóa đơn hoặc pháp nhân từ một nguồn. |
| Tài chính (nhóm) `finance` | Tổng quan | 1 | `/admin/finance` Tách các tác vụ mua, bán, kho, lương và thuế theo vai trò. |
| Báo cáo `reports` | Trung tâm báo cáo | 1 | `/admin/reports` Hiện báo cáo được phép theo vai trò, kể cả phi tài chính. Giữ lối tắt tại phân hệ. |

### Thuế và hóa đơn với 12 mục và nhóm

| Mục hiện tại và mã | Tìm theo việc | Ưu tiên | Kiểm tra tại đường dẫn cũ |
|---|---|---|---|
| Mua hàng › Hóa đơn đầu vào `fin-pur-input` | Hộp chứng từ | 1 | `/admin/finance/purchasing/input-invoices` Lọc đầu vào. Gắn đơn và phiếu nhận trước khi tạo khoản phải trả. |
| Bán hàng › Hóa đơn đầu ra `fin-sale-out` | Đầu ra | 1 | `/admin/finance/sales/output-invoices` Giữ chế độ chứng từ bán và liên kết hóa đơn pháp lý. Không tự nhân đôi bản phát hành. |
| Hóa đơn › Hóa đơn điện tử `fin-einv-list` | Đầu ra | 1 | `/admin/finance/e-invoice/list` Chế độ phát hành. Tách gửi, ký, mã và phản hồi nhà cung cấp theo loại hóa đơn. |
| Hóa đơn › Tra cứu hóa đơn `fin-einv-lookup` | Tra cứu | 1 | `/admin/finance/e-invoice/lookup` Lưu nguồn, giờ kiểm tra và phản hồi. Mất kết nối giữ trạng thái chưa xác minh. |
| Hóa đơn (nhóm) `fin-einvoice` | Hóa đơn | 1 | `/admin/finance/e-invoice` Đầu vào, đầu ra, sai sót và tra cứu dùng chung liên kết. |
| Thuế › Khai thuế và HTKK `fin-tax-decl` | Kỳ kê khai | 1 | `/admin/finance/tax/declaration` Hiện nguồn từng chỉ tiêu, phiên bản mẫu, lỗi chặn và lần bổ sung. |
| Thuế › Giấy nộp tiền thuế `fin-tax-orders` | Nộp tiền | 1 | `/admin/finance/tax/orders` Theo dõi lệnh, kết quả, biên nhận và phân bổ nghĩa vụ độc lập. |
| Thuế › NCC rủi ro về thuế `fin-tax-risky` | Rà soát đối tác | 1 | `/admin/finance/tax/risky` Mỗi dấu hiệu kèm nguồn, ngày, hiệu lực và người kết luận. |
| Thuế › Quyết toán và Chứng từ TNCN `fin-tax-pit-declaration` | TNCN | 1 | `/admin/finance/tax/pit-declaration` Đối chiếu trả thực, khấu trừ, ủy quyền và chứng từ đã cấp. |
| Thuế › Thuế nhà thầu và Vãng lai `fin-tax-contractor` | Nhà thầu và khoản khác | 1 | `/admin/finance/tax/contractor` Tách lựa chọn nhà thầu nước ngoài và khoản vãng lai. Gắn hợp đồng. |
| Thuế (nhóm) `fin-tax` | Theo kỳ | 1 | `/admin/finance/tax` Chọn pháp nhân và kỳ, xem nghĩa vụ còn mở trước. |
| Thiết lập › Chính sách thuế và Loại thuế `fin-tax-types` | Chính sách | 1 | `/admin/finance/tax/types` Chỉ người có quyền sửa phiên bản nháp. Duyệt và kiểm thử trước hiệu lực. |

### Kho và tài sản với 22 mục và nhóm

| Mục hiện tại và mã | Tìm theo việc | Ưu tiên | Kiểm tra tại đường dẫn cũ |
|---|---|---|---|
| Kho hàng › Danh mục hàng hóa `fin-inv-catalog` | Danh mục | 2 | `/admin/finance/inventory/catalog` Mỗi mã có đơn vị quy đổi, nhóm thuế theo hiệu lực và cách quản lý số sê-ri. |
| Kho hàng › Nhập, Xuất và Chuyển kho `fin-inv-in` | Phiếu kho | 2 | `/admin/finance/inventory/import` Chuyển hai kho đồng thời. Nhận một phần chỉ tăng số lượng thực nhận. |
| Kho hàng › Tính giá xuất kho `fin-inv-audit` | Giá xuất | 2 | `/admin/finance/inventory/costing` Chạy thử ảnh hưởng giá vốn trước khi khóa. Không tự tính lại kỳ đóng. |
| Kho hàng › Sơ đồ kho và Giao hàng `fin-inv-map` | Giao nhận | 2 | `/admin/finance/inventory/map` Gắn vị trí, lô hàng, biên nhận và ngoại lệ giao thiếu. |
| Kho hàng (nhóm) `fin-inventory` | Kho | 2 | `/admin/finance/inventory` Mở tồn và giao dịch đang chờ nhận. |
| Tài sản và Chi phí › Khấu hao tài sản cố định `fin-fixed-deprec` | Sổ tài sản | 2 | `/admin/finance/depreciation` Một hồ sơ chung với bộ phận sử dụng, một lịch khấu hao đã duyệt. |
| Tài sản và Chi phí › Đánh giá và Kiểm kê TSCĐ `fin-asset-depth` | Sổ tài sản | 2 | `/admin/finance/general/asset-depth` Một hồ sơ chung với bộ phận sử dụng, một lịch khấu hao đã duyệt. |
| Tổng quan `ast-overview` | Hồ sơ tài sản | 2 | `/admin/assets/overview` Tra từ số máy về phiếu mua, biên bản nhận, người giữ và lịch sử linh kiện. |
| Tài sản `ast-list` | Hồ sơ tài sản | 2 | `/admin/assets/list` Tra từ số máy về phiếu mua, biên bản nhận, người giữ và lịch sử linh kiện. |
| Vật tư, linh kiện `ast-materials` | Hồ sơ tài sản | 2 | `/admin/assets/materials` Tra từ số máy về phiếu mua, biên bản nhận, người giữ và lịch sử linh kiện. |
| Cấp phát, thu hồi `ast-allocation` | Bàn giao | 2 | `/admin/assets/allocation` Bên nhận xác nhận số sê-ri. Không cấp cùng thiết bị cho hai người. |
| Điều chuyển `ast-transfer` | Bàn giao | 2 | `/admin/assets/transfer` Bên nhận xác nhận số sê-ri. Không cấp cùng thiết bị cho hai người. |
| Sửa chữa `ast-repairs` | Bảo trì | 2 | `/admin/assets/repairs` Tách chi phí sửa chữa và đề nghị nâng cấp cần đánh giá lại. |
| Bảo dưỡng `ast-maint` | Bảo trì | 2 | `/admin/assets/maintenance` Tách chi phí sửa chữa và đề nghị nâng cấp cần đánh giá lại. |
| Mất, hủy, thanh lý `ast-disposal` | Giảm tài sản | 2 | `/admin/assets/disposal` Kiểm kê, phê duyệt, giá trị còn lại và chứng từ thanh lý có liên kết. |
| Bản quyền phần mềm `ast-licenses` | Bản quyền | 1 | `/admin/assets/licenses` Theo số chỗ, thời hạn và người dùng. Gắn chi phí gia hạn với kỳ phân bổ. |
| Vật phẩm tiêu hao `ast-consumables` | Vật tư | 2 | `/admin/assets/consumables` Xuất theo định mức và người nhận, không ghi thêm chi phí từ cùng phiếu. |
| Kiểm kê `ast-audit` | Kiểm kê | 2 | `/admin/assets/audit` So người giữ và vị trí thực tế, lập biên bản thừa thiếu có phê duyệt. |
| Khấu hao, phân bổ `ast-deprec` | Sổ tài sản | 2 | `/admin/assets/depreciation` Dùng cùng lịch và bút toán với kế toán, chặn chạy trùng kỳ. |
| Báo cáo `ast-reports` | Lịch sử sử dụng | 2 | `/admin/assets/reports` Báo cáo truy đến từng bàn giao, sửa chữa và ghi giảm. |
| Quá trình sử dụng `ast-usage` | Lịch sử sử dụng | 2 | `/admin/assets/usage` Báo cáo truy đến từng bàn giao, sửa chữa và ghi giảm. |
| Tài sản (nhóm) `assets` | Tài sản | 2 | `/admin/assets` Mở danh sách theo người giữ và trạng thái. |

### Nhân sự với 52 mục và nhóm

| Mục hiện tại và mã | Tìm theo việc | Ưu tiên | Kiểm tra tại đường dẫn cũ |
|---|---|---|---|
| Công tác `business-travel` | Công tác | 2 | `/admin/business/travel` Nối kế hoạch, hạn mức, tạm ứng và quyết toán. Chỉ bù phần chênh. |
| Tổng quan `hr-overview` | Hồ sơ | 2 | `/admin/hr/overview` Một mã nhân viên cho lịch sử, hợp đồng, công và lương. Giới hạn theo đơn vị. |
| Nhân viên `hr-employees` | Hồ sơ | 2 | `/admin/hr/employees` Một mã nhân viên cho lịch sử, hợp đồng, công và lương. Giới hạn theo đơn vị. |
| Hội nhập `hr-onboarding` | Tiếp nhận | 2 | `/admin/hr/onboarding` Hợp đồng, tài khoản, ca và thiết bị là các việc có người nhận, hạn và biên bản. |
| Hợp đồng `hr-contracts` | Hợp đồng lao động | 2 | `/admin/hr/contracts` Phiên bản có hiệu lực chuyển sang tính lương. Giữ bản đã ký. |
| Đồng phục `hr-uniforms` | Cấp phát | 2 | `/admin/hr/uniforms` Gắn cấp phát với phiếu xuất và người nhận, tránh xuất lần thứ hai. |
| Định biên `hr-headcount` | Định biên | 2 | `/admin/hr/headcount` So vị trí đã duyệt với hợp đồng hiệu lực, hiện chỗ trống trước khi tuyển. |
| Lao động nước ngoài `hr-foreign-workers` | Hồ sơ quốc tế | 2 | `/admin/hr/foreign-workers` Theo dõi giấy tờ hết hạn và tình trạng cư trú cần xác nhận riêng cho thuế. |
| Tuyển dụng `hr-recruitment` | Tuyển dụng | 2 | `/admin/hr/recruitment` Chuyển ứng viên trúng tuyển sang tiếp nhận một lần, không tạo hồ sơ trùng. |
| Đào tạo `hr-training` | Năng lực | 2 | `/admin/hr/training` Nối khóa học, kết quả, đánh giá và chứng chỉ. Nhắc gia hạn có người phụ trách. |
| Đánh giá nhân sự `hr-performance` | Năng lực | 2 | `/admin/hr/performance` Nối khóa học, kết quả, đánh giá và chứng chỉ. Nhắc gia hạn có người phụ trách. |
| Chứng chỉ `hr-certificates` | Năng lực | 2 | `/admin/hr/certificates` Nối khóa học, kết quả, đánh giá và chứng chỉ. Nhắc gia hạn có người phụ trách. |
| Quyết định khen thưởng `hr-rewards` | Thưởng và phụ cấp | 2 | `/admin/hr/rewards` Quyết định duyệt tạo khoản chờ tính lương một lần, cho xem kỳ áp dụng. |
| Lịch sử nhân viên › Chức vụ `hr-hist-position` | Biến động | 2 | `/admin/hr/history/position` Tách ngày quyết định và ngày hiệu lực. Đổi đơn vị phải rà quyền, bảng công và định mức. |
| Lịch sử nhân viên › Thuyên chuyển `hr-hist-transfer` | Biến động | 2 | `/admin/hr/history/transfer` Tách ngày quyết định và ngày hiệu lực. Đổi đơn vị phải rà quyền, bảng công và định mức. |
| Lịch sử nhân viên › Nghỉ việc `hr-hist-resignation` | Nghỉ việc | 2 | `/admin/hr/history/resignation` Bàn giao thiết bị, công nợ và công cuối kỳ. Thu hồi truy cập theo giờ hiệu lực. |
| Lịch sử nhân viên › Kỷ luật sự cố `hr-hist-discipline` | Hồ sơ hạn chế | 2 | `/admin/hr/history/discipline` Giới hạn quyền xem. Không sinh khoản khấu trừ lương chỉ từ biên bản. |
| Lịch sử nhân viên › Ngân hàng `hr-hist-bank` | Xác minh hồ sơ | 2 | `/admin/hr/history/bank` Xác minh thay đổi độc lập, che thông tin định danh và tài khoản nhận lương. |
| Lịch sử nhân viên › Xác thực danh tính `hr-hist-identity` | Xác minh hồ sơ | 2 | `/admin/hr/history/identity` Xác minh thay đổi độc lập, che thông tin định danh và tài khoản nhận lương. |
| Lịch sử nhân viên (nhóm) `hr-history` | Hồ sơ và lịch sử | 2 | `/admin/hr/history` Chọn nhân sự trước, đọc lịch sử theo mốc hiệu lực. |
| Nhân sự (nhóm) `hr` | Hồ sơ và lịch sử | 2 | `/admin/hr` Chọn nhân sự trước, đọc lịch sử theo mốc hiệu lực. |
| Tổng quan `ins-overview` | Bảo hiểm | 2 | `/admin/insurance/overview` Dùng chung mã người, kỳ, thay đổi và biên nhận. Phát hiện hai hồ sơ cùng hiệu lực. |
| Quản lý lao động `ins-labor` | Bảo hiểm | 2 | `/admin/insurance/labor` Dùng chung mã người, kỳ, thay đổi và biên nhận. Phát hiện hai hồ sơ cùng hiệu lực. |
| Tăng giảm điều chỉnh `ins-adjustments` | Bảo hiểm | 2 | `/admin/insurance/adjustments` Dùng chung mã người, kỳ, thay đổi và biên nhận. Phát hiện hai hồ sơ cùng hiệu lực. |
| Chế độ BHXH `ins-regimes` | Bảo hiểm | 2 | `/admin/insurance/regimes` Dùng chung mã người, kỳ, thay đổi và biên nhận. Phát hiện hai hồ sơ cùng hiệu lực. |
| Đổi số thẻ `ins-card` | Bảo hiểm | 2 | `/admin/insurance/card` Dùng chung mã người, kỳ, thay đổi và biên nhận. Phát hiện hai hồ sơ cùng hiệu lực. |
| BH tự nguyện `ins-voluntary` | Bảo hiểm | 2 | `/admin/insurance/voluntary` Dùng chung mã người, kỳ, thay đổi và biên nhận. Phát hiện hai hồ sơ cùng hiệu lực. |
| Theo dõi đóng BHXH `ins-contributions` | Đối chiếu bảo hiểm | 2 | `/admin/insurance/contributions` So thông báo, bảng lương, khoản đã nộp và đã chi. Hiện phần chênh để giải trình. |
| Theo dõi chi BHXH `ins-expenses` | Đối chiếu bảo hiểm | 2 | `/admin/insurance/expenses` So thông báo, bảng lương, khoản đã nộp và đã chi. Hiện phần chênh để giải trình. |
| Bảo hiểm xã hội (nhóm) `insurance` | Bảo hiểm | 2 | `/admin/insurance` Mở danh sách thay đổi đang chờ xác nhận. |
| Tổng quan `att-overview` | Bất thường công | 2 | `/admin/attendance/overview` Mỗi ngày thiếu lượt hiện một việc, cho về đúng bản ghi thiết bị để xử lý. |
| Giám sát tổng quan `att-monitoring` | Bất thường công | 2 | `/admin/attendance/monitoring` Mỗi ngày thiếu lượt hiện một việc, cho về đúng bản ghi thiết bị để xử lý. |
| Cảnh báo dữ liệu `att-alerts` | Bất thường công | 2 | `/admin/attendance/alerts` Mỗi ngày thiếu lượt hiện một việc, cho về đúng bản ghi thiết bị để xử lý. |
| Ca làm việc › Danh mục ca `att-shifts-cat` | Lịch ca | 2 | `/admin/attendance/shifts/categories` Chặn ca trùng và xử lý ca qua đêm. Tách ca đề xuất khỏi lịch đã duyệt. |
| Ca làm việc › Phân ca chi tiết `att-shifts-detail` | Lịch ca | 2 | `/admin/attendance/shifts/detail` Chặn ca trùng và xử lý ca qua đêm. Tách ca đề xuất khỏi lịch đã duyệt. |
| Ca làm việc › Bảng phân ca tổng hợp `att-shifts-sum` | Lịch ca | 2 | `/admin/attendance/shifts/summary` Chặn ca trùng và xử lý ca qua đêm. Tách ca đề xuất khỏi lịch đã duyệt. |
| Ca làm việc › Đăng ký ca `att-shifts-reg` | Lịch ca | 2 | `/admin/attendance/shifts/registration` Chặn ca trùng và xử lý ca qua đêm. Tách ca đề xuất khỏi lịch đã duyệt. |
| Ca làm việc (nhóm) `att-shifts` | Lịch ca | 2 | `/admin/attendance/shifts` Chặn ca trùng và xử lý ca qua đêm. Tách ca đề xuất khỏi lịch đã duyệt. |
| Chấm công › Bảng chấm công chi tiết `att-ts-detail` | Chốt công | 2 | `/admin/attendance/timesheet/detail` Giữ lượt quẹt gốc, lưu điều chỉnh riêng. Mỗi lần chốt tạo phiên bản cho bảng lương. |
| Chấm công › Bảng chấm công tổng hợp `att-ts-sum` | Chốt công | 2 | `/admin/attendance/timesheet/summary` Giữ lượt quẹt gốc, lưu điều chỉnh riêng. Mỗi lần chốt tạo phiên bản cho bảng lương. |
| Chấm công › Dữ liệu chấm công `att-ts-data` | Chốt công | 2 | `/admin/attendance/timesheet/data` Giữ lượt quẹt gốc, lưu điều chỉnh riêng. Mỗi lần chốt tạo phiên bản cho bảng lương. |
| Chấm công (nhóm) `att-timesheet` | Chốt công | 2 | `/admin/attendance/timesheet` Giữ lượt quẹt gốc, lưu điều chỉnh riêng. Mỗi lần chốt tạo phiên bản cho bảng lương. |
| Quản lý đơn › Đơn `att-req-list` | Nghỉ và làm thêm | 2 | `/admin/attendance/requests/list` Đơn được duyệt cập nhật lịch ca và số dư phép một lần. Cảnh báo trùng ngày. |
| Quản lý đơn › Bảng tổng hợp ngày nghỉ `att-req-leaves` | Nghỉ và làm thêm | 2 | `/admin/attendance/requests/leaves` Đơn được duyệt cập nhật lịch ca và số dư phép một lần. Cảnh báo trùng ngày. |
| Quản lý đơn › Bảng tổng hợp làm thêm `att-req-overtime` | Nghỉ và làm thêm | 2 | `/admin/attendance/requests/overtime` Đơn được duyệt cập nhật lịch ca và số dư phép một lần. Cảnh báo trùng ngày. |
| Quản lý đơn › Kế hoạch nghỉ phép `att-req-plans` | Nghỉ và làm thêm | 2 | `/admin/attendance/requests/plans` Đơn được duyệt cập nhật lịch ca và số dư phép một lần. Cảnh báo trùng ngày. |
| Quản lý đơn › Lịch nghỉ lễ `att-req-holidays` | Nghỉ và làm thêm | 2 | `/admin/attendance/requests/holidays` Đơn được duyệt cập nhật lịch ca và số dư phép một lần. Cảnh báo trùng ngày. |
| Quản lý đơn (nhóm) `att-requests` | Nghỉ và làm thêm | 2 | `/admin/attendance/requests` Đơn được duyệt cập nhật lịch ca và số dư phép một lần. Cảnh báo trùng ngày. |
| Chấm công (nhóm) `attendance` | Công và phép | 2 | `/admin/attendance` Mở theo tháng, đơn vị và quyền duyệt. |
| Tiền lương › Bảng công chuyển lương `fin-pay-timesheet-summary` | Chuyển công | 1 | `/admin/finance/payroll/timesheet` Chọn đúng bản công đã chốt. Bản thay đổi sau duyệt tạo yêu cầu tính lại. |
| Tiền lương › Bảng lương và Chi trả `fin-pay-calc` | Lương và chi trả | 1 | `/admin/finance/payroll/calculate` Tách tính lương, duyệt, trả tiền, ghi sổ và đối chiếu. Không trả hai lần. |
| Tiền lương (nhóm) `fin-payroll` | Lương và chi trả | 1 | `/admin/finance/payroll` Tách tính lương, duyệt, trả tiền, ghi sổ và đối chiếu. Không trả hai lần. |

### Cộng tác với 24 mục và nhóm

| Mục hiện tại và mã | Tìm theo việc | Ưu tiên | Kiểm tra tại đường dẫn cũ |
|---|---|---|---|
| Chat `chat` | Trao đổi | 3 | `/admin/chat` Gắn tin nhắn với công việc, kiểm tra lại quyền trước khi mở tệp. |
| Tổng quan `mr-overview` | Phòng họp | 3 | `/admin/meeting-rooms/overview` Chặn trùng phòng theo khung giờ, chuyển lịch báo người dự, lưu thay đổi. |
| Danh sách phòng họp `mr-list` | Phòng họp | 3 | `/admin/meeting-rooms/list` Chặn trùng phòng theo khung giờ, chuyển lịch báo người dự, lưu thay đổi. |
| Lịch phòng họp `mr-calendar` | Phòng họp | 3 | `/admin/meeting-rooms/calendar` Chặn trùng phòng theo khung giờ, chuyển lịch báo người dự, lưu thay đổi. |
| Lịch sử đặt phòng `mr-history` | Phòng họp | 3 | `/admin/meeting-rooms/history` Chặn trùng phòng theo khung giờ, chuyển lịch báo người dự, lưu thay đổi. |
| Thiết lập `mr-settings` | Phòng họp | 3 | `/admin/meeting-rooms/settings` Chặn trùng phòng theo khung giờ, chuyển lịch báo người dự, lưu thay đổi. |
| Phòng họp (nhóm) `meeting-rooms` | Phòng họp | 3 | `/admin/meeting-rooms` Chặn trùng phòng theo khung giờ, chuyển lịch báo người dự, lưu thay đổi. |
| Tổng quan `doc-overview` | Văn bản | 3 | `/admin/documents/overview` Theo dõi chủ sở hữu, nơi dùng, phiên bản và quyền tải. |
| Tài liệu `doc-list` | Văn bản | 3 | `/admin/documents/list` Theo dõi chủ sở hữu, nơi dùng, phiên bản và quyền tải. |
| Hợp đồng `doc-contracts` | Hợp đồng | 3 | `/admin/documents/contracts` Một hợp đồng liên kết đối tác, kỳ dịch vụ, thanh toán, nghiệm thu và chữ ký. |
| Ghi chép `doc-notes` | Ghi chép và văn thư | 3 | `/admin/documents/notes` Bản phát hành có số, nơi nhận và bản gốc. Ghi chép chưa duyệt giữ riêng. |
| Văn thư `doc-archives` | Ghi chép và văn thư | 3 | `/admin/documents/archives` Bản phát hành có số, nơi nhận và bản gốc. Ghi chép chưa duyệt giữ riêng. |
| Tài liệu (nhóm) `documents` | Tài liệu và tệp | 3 | `/admin/documents` Tham chiếu một tệp gốc có phiên bản, kiểm tra quyền tại hồ sơ đích. |
| Tệp tin `files` | Tài liệu và tệp | 3 | `/admin/files` Tham chiếu một tệp gốc có phiên bản, kiểm tra quyền tại hồ sơ đích. |
| Danh sách ticket `ticket-list` | Hỗ trợ và sự cố | 3 | `/admin/tickets/list` Mức độ, đồng hồ cam kết, người trực, nguyên nhân và xác nhận khắc phục. |
| Sự cố `ticket-incidents` | Hỗ trợ và sự cố | 3 | `/admin/tickets/incidents` Mức độ, đồng hồ cam kết, người trực, nguyên nhân và xác nhận khắc phục. |
| Ticket (nhóm) `tickets` | Hỗ trợ và sự cố | 3 | `/admin/tickets` Mức độ, đồng hồ cam kết, người trực, nguyên nhân và xác nhận khắc phục. |
| Nhiệm vụ `plan-tasks` | Dự án | 3 | `/admin/tasks` Mục tiêu nối mốc, nhiệm vụ, người phụ trách và tiến độ. Việc trễ về Hôm nay. |
| Danh sách kế hoạch `plan-list` | Dự án | 3 | `/admin/plans/list` Mục tiêu nối mốc, nhiệm vụ, người phụ trách và tiến độ. Việc trễ về Hôm nay. |
| Tiến độ thực hiện `plan-progress` | Dự án | 3 | `/admin/plans/progress` Mục tiêu nối mốc, nhiệm vụ, người phụ trách và tiến độ. Việc trễ về Hôm nay. |
| Mốc quan trọng `plan-milestones` | Dự án | 3 | `/admin/plans/milestones` Mục tiêu nối mốc, nhiệm vụ, người phụ trách và tiến độ. Việc trễ về Hôm nay. |
| Báo cáo `plan-reports` | Dự án | 3 | `/admin/plans/reports` Mục tiêu nối mốc, nhiệm vụ, người phụ trách và tiến độ. Việc trễ về Hôm nay. |
| OKR, lộ trình `plan-okr` | Dự án | 3 | `/admin/plans/okr` Mục tiêu nối mốc, nhiệm vụ, người phụ trách và tiến độ. Việc trễ về Hôm nay. |
| Kế hoạch (nhóm) `plans` | Dự án | 3 | `/admin/plans` Mục tiêu nối mốc, nhiệm vụ, người phụ trách và tiến độ. Việc trễ về Hôm nay. |

### Hệ thống với 51 mục và nhóm

| Mục hiện tại và mã | Tìm theo việc | Ưu tiên | Kiểm tra tại đường dẫn cũ |
|---|---|---|---|
| Đơn vị tổ chức `business-org-units` | Tổ chức | 2 | `/admin/business/org-units` Cùng dùng cây đơn vị có ngày hiệu lực. Chuyển phòng ban không viết lại báo cáo cũ. |
| Sơ đồ doanh nghiệp `business-org-chart` | Tổ chức | 2 | `/admin/business/org-chart` Cùng dùng cây đơn vị có ngày hiệu lực. Chuyển phòng ban không viết lại báo cáo cũ. |
| Doanh nghiệp (nhóm) `business` | Tổ chức | 2 | `/admin/business` Đưa công tác về Nhân sự, giữ đường dẫn cũ tới cây tổ chức. |
| Tiền và Ngân hàng › Tự động thu chi và Nguồn thu `fin-cash-settings` | Kết nối thu chi | 1 | `/admin/finance/cash/settings` Thử bằng dữ liệu mẫu riêng, duyệt quy tắc trước khi áp dụng. |
| Hóa đơn › Mẫu hóa đơn `fin-einv-tpl` | Mẫu hóa đơn | 1 | `/admin/finance/e-invoice/templates` Quản lý mẫu, ký hiệu, nhà cung cấp, pháp nhân và hiệu lực. |
| Kế toán tổng hợp › Quản lý số chứng từ `fin-gen-vctrl` | Danh mục kế toán | 2 | `/admin/finance/general/voucher-control` Quy tắc đánh số và chiều phân tích có phiên bản. Giữ mã đã dùng. |
| Kế toán tổng hợp › Mã phân tích kế toán `fin-gen-codes` | Danh mục kế toán | 2 | `/admin/finance/general/accounting-codes` Quy tắc đánh số và chiều phân tích có phiên bản. Giữ mã đã dùng. |
| Kế toán tổng hợp › Quy tắc đánh mã `fin-gen-catcodes` | Danh mục kế toán | 2 | `/admin/finance/general/catalog-codes` Quy tắc đánh số và chiều phân tích có phiên bản. Giữ mã đã dùng. |
| Thiết lập › Hệ thống tài khoản và Số dư `fin-set-coa` | Kế toán | 2 | `/admin/finance/general/ledger?tab=opening` Chọn chế độ và số dư đầu kỳ, so khớp công nợ, tồn, số dư ngân hàng. |
| Thiết lập › Cấu hình HĐĐT `fin-set-integrations` | Kết nối hóa đơn | 1 | `/admin/finance/settings` Phân biệt thử nghiệm và thật, hiển thị phản hồi gần nhất và việc còn treo. |
| Thiết lập › Chữ ký số `fin-set-digisig` | Chữ ký số | 2 | `/admin/finance/digital-signature` Liên kết kho chứng thư theo pháp nhân và quyền ký. |
| Thiết lập › Cấu hình kho `fin-inv-settings` | Kho | 2 | `/admin/finance/inventory/settings` Thiết lập quy đổi, kho, cách tính giá và ngày áp dụng. |
| Thiết lập (nhóm) `fin-settings` | Cấu hình tài chính | 2 | `/admin/finance/settings-group` Giữ phím tắt từ từng phân hệ. Lưu lịch sử phê duyệt. |
| Hệ thống › Loại tài sản `ast-sys-types` | Danh mục tài sản | 2 | `/admin/assets/system/types` Quản lý nhóm và loại theo ngày hiệu lực, tránh đổi hồi tố. |
| Hệ thống › Nhóm tài sản `ast-sys-groups` | Danh mục tài sản | 2 | `/admin/assets/system/groups` Quản lý nhóm và loại theo ngày hiệu lực, tránh đổi hồi tố. |
| Hệ thống › Cơ cấu tổ chức `ast-sys-org` | Tổ chức | 2 | `/admin/assets/system/org` Tham chiếu đơn vị tổ chức dùng chung, không tạo cây riêng. |
| Hệ thống › Vị trí tài sản `ast-sys-loc` | Vị trí | 2 | `/admin/assets/system/locations` Mã vị trí gắn kho, phòng và trạng thái sử dụng. |
| Hệ thống › Định mức cấp phát `ast-sys-quota` | Chính sách tài sản | 2 | `/admin/assets/system/quotas` Phiên bản định mức và mẫu bàn giao gắn đơn vị, chức danh. |
| Hệ thống › Mẫu văn bản `ast-sys-tpl` | Chính sách tài sản | 2 | `/admin/assets/system/templates` Phiên bản định mức và mẫu bàn giao gắn đơn vị, chức danh. |
| Hệ thống (nhóm) `ast-system` | Chính sách tài sản | 2 | `/admin/assets/system` Phiên bản định mức và mẫu bàn giao gắn đơn vị, chức danh. |
| Thiết lập `wf-settings` | Luồng duyệt | 2 | `/admin/workflows/settings` Khóa phiên bản khi có yêu cầu đang chạy. Kiểm soát ủy quyền hết hạn. |
| Thiết lập › Mẫu hợp đồng `doc-set-contract-templates` | Mẫu hợp đồng | 2 | `/admin/documents/settings/contract-templates` Hiện phiên bản dùng để tạo từng hợp đồng, không đổi văn bản đã ký. |
| Thiết lập › Chữ ký số `doc-set-sig` | Chữ ký số | 2 | `/admin/documents/settings/digital-signature` Mở cùng hồ sơ người ký, lọc mục đích ký văn bản. |
| Thiết lập (nhóm) `doc-settings` | Cấu hình tài liệu | 2 | `/admin/documents/settings` Phân quyền sửa mẫu và cấu hình người ký độc lập. |
| Tổng quan quản trị `adm-overview` | Người dùng và quyền | 1 | `/admin/overview` Xem thử quyền thực theo pháp nhân, đơn vị, nghiệp vụ và thời gian ủy quyền. |
| Quản lý người dùng `adm-users` | Người dùng và quyền | 1 | `/admin/users` Xem thử quyền thực theo pháp nhân, đơn vị, nghiệp vụ và thời gian ủy quyền. |
| Quản lý vị trí công việc `adm-job-positions` | Người dùng và quyền | 1 | `/admin/system/job-positions` Xem thử quyền thực theo pháp nhân, đơn vị, nghiệp vụ và thời gian ủy quyền. |
| Nhóm quyền và vai trò `adm-roles` | Người dùng và quyền | 1 | `/admin/roles` Xem thử quyền thực theo pháp nhân, đơn vị, nghiệp vụ và thời gian ủy quyền. |
| Phân quyền chức năng `adm-permissions` | Người dùng và quyền | 1 | `/admin/permissions` Xem thử quyền thực theo pháp nhân, đơn vị, nghiệp vụ và thời gian ủy quyền. |
| Nhật ký kiểm toán `adm-audit` | Nhật ký | 2 | `/admin/audit-logs` Tra người, hành động, trước và sau, lý do và hồ sơ nguồn. Che dữ liệu nhạy cảm. |
| Thùng rác `adm-trash` | Thùng rác | 2 | `/admin/trash` Chỉ khôi phục bản phù hợp, kiểm tra quan hệ trước. Sổ đã ghi đi qua điều chỉnh. |
| Phiên đăng nhập `adm-sessions` | Phiên và sử dụng | 2 | `/admin/sessions` Hiện thiết bị, lần hoạt động, chủ tài khoản. Ngắt phiên cần quyền và nhật ký. |
| Tình hình sử dụng `adm-usage` | Phiên và sử dụng | 2 | `/admin/system/usage` Hiện thiết bị, lần hoạt động, chủ tài khoản. Ngắt phiên cần quyền và nhật ký. |
| Sao lưu và phục hồi `adm-backup` | Sao lưu | 1 | `/admin/backup` Kiểm tra phục hồi trong môi trường tách biệt, đối chiếu tổng và tệp đính kèm. |
| Cấu hình menu thả `adm-drop-menu` | Quản trị | 2 | `/admin/drop-menu` Kiểm tra cả thanh bên và chế độ cửa sổ. Ẩn menu không thay thế kiểm tra quyền. |
| Quản trị hệ thống (nhóm) `admin` | Quản trị | 2 | Nhóm không có URL riêng Kiểm tra cả thanh bên và chế độ cửa sổ. Ẩn menu không thay thế kiểm tra quyền. |
| Danh sách chữ ký số `set-sig-list` | Chữ ký số | 1 | `/admin/digital-signature/list` Khớp pháp nhân, chứng thư, nhà cung cấp, hạn mức và người ký có hiệu lực. |
| Thông tin chứng thư số `set-sig-cert` | Chữ ký số | 2 | `/admin/digital-signature/certs` Khớp pháp nhân, chứng thư, nhà cung cấp, hạn mức và người ký có hiệu lực. |
| Nhà cung cấp chữ ký số `set-sig-prov` | Chữ ký số | 1 | `/admin/digital-signature/providers` Khớp pháp nhân, chứng thư, nhà cung cấp, hạn mức và người ký có hiệu lực. |
| Người được quyền ký `set-sig-signers` | Chữ ký số | 1 | `/admin/digital-signature/signers` Khớp pháp nhân, chứng thư, nhà cung cấp, hạn mức và người ký có hiệu lực. |
| Kiểm tra chữ ký số `set-sig-verify` | Kiểm tra chữ ký | 1 | `/admin/digital-signature/verify` Phân biệt có chữ ký, đã xác thực, hết hạn và chưa xác minh. Lưu phản hồi. |
| Lịch sử ký số `set-sig-hist` | Kiểm tra chữ ký | 1 | `/admin/digital-signature/history` Phân biệt có chữ ký, đã xác thực, hết hạn và chưa xác minh. Lưu phản hồi. |
| Cảnh báo hết hạn `set-sig-alert` | Kiểm tra chữ ký | 1 | `/admin/digital-signature/alerts` Phân biệt có chữ ký, đã xác thực, hết hạn và chưa xác minh. Lưu phản hồi. |
| Gia hạn chữ ký số `set-sig-renew` | Kiểm tra chữ ký | 1 | `/admin/digital-signature/renew` Phân biệt có chữ ký, đã xác thực, hết hạn và chưa xác minh. Lưu phản hồi. |
| Chữ ký số (nhóm) `digisig` | Kiểm tra chữ ký | 1 | `/admin/digital-signature` Phân biệt có chữ ký, đã xác thực, hết hạn và chưa xác minh. Lưu phản hồi. |
| Thông báo hệ thống `notif-system` | Thông báo hệ thống | 2 | `/admin/system/notifications` Xem trước đối tượng và ẩn nội dung nhạy cảm trên thông báo. |
| Tài khoản `set-account` | Cá nhân | 2 | `/admin/settings/account` Giữ tên mục đã khóa. Tùy chọn hiển thị không thay đổi quyền nghiệp vụ. |
| Bảo mật `set-security` | Cá nhân | 2 | `/admin/settings/security` Giữ tên mục đã khóa. Tùy chọn hiển thị không thay đổi quyền nghiệp vụ. |
| Giao diện `set-appearance` | Cá nhân | 2 | `/admin/settings/appearance` Giữ tên mục đã khóa. Tùy chọn hiển thị không thay đổi quyền nghiệp vụ. |
| Hệ thống `set-system` | Cấu hình | 2 | `/admin/settings/system` Ghi thay đổi, người duyệt và thời điểm hiệu lực cho cài đặt ảnh hưởng nhiều người. |
| Cài đặt (nhóm) `settings` | Cấu hình | 2 | `/admin/settings` Ghi thay đổi, người duyệt và thời điểm hiệu lực cho cài đặt ảnh hưởng nhiều người. |

### Của tôi với 23 mục và nhóm

| Mục hiện tại và mã | Tìm theo việc | Ưu tiên | Kiểm tra tại đường dẫn cũ |
|---|---|---|---|
| Trang chủ `emp-home` | Hôm nay | 2 | `/employee/home` Chỉ hiển thị công việc cá nhân và khu được ủy quyền còn hiệu lực. |
| Hồ sơ cá nhân `emp-profile` | Hồ sơ | 2 | `/employee/profile` Thay đổi tài khoản nhận tiền phải xác nhận trước khi tính lương. |
| Nhiệm vụ `emp-tasks` | Nhiệm vụ | 2 | `/employee/tasks` Đồng bộ trạng thái với dự án, giới hạn tài liệu theo quyền gốc. |
| Phiếu lương điện tử `emp-payslip` | Phiếu lương | 1 | `/employee/payslip` Chỉ xem phiếu của mình đã phát hành. Có nút gửi thắc mắc riêng. |
| Chấm công `emp-timesheet` | Công và phép | 2 | `/employee/timesheet` Xem lịch, công, số dư phép, gửi sửa và theo dõi kết quả duyệt. |
| Nghỉ phép `emp-leaves` | Công và phép | 2 | `/employee/leaves` Xem lịch, công, số dư phép, gửi sửa và theo dõi kết quả duyệt. |
| Làm thêm giờ `emp-overtime` | Công và phép | 2 | `/employee/overtime` Xem lịch, công, số dư phép, gửi sửa và theo dõi kết quả duyệt. |
| Hợp đồng `emp-contracts` | Hợp đồng | 2 | `/employee/contracts` Xem bản chờ ký, tải bản đã ký, không sửa nội dung sau ký. |
| Kiến nghị `emp-proposals` | Yêu cầu | 2 | `/employee/proposals` Đề xuất có người nhận, trạng thái, lý do trả lại và lịch sử. |
| Yêu cầu phê duyệt `emp-workflow-requests` | Yêu cầu | 2 | `/employee/workflows/requests` Đề xuất có người nhận, trạng thái, lý do trả lại và lịch sử. |
| Tài sản được giao `emp-assets` | Thiết bị | 2 | `/employee/assets` Xác nhận nhận hoặc trả đúng mã thiết bị, báo hỏng kèm ảnh. |
| Nhiệm vụ tài sản `emp-asset-tasks` | Thiết bị | 2 | `/employee/assets/tasks` Xác nhận nhận hoặc trả đúng mã thiết bị, báo hỏng kèm ảnh. |
| Tài liệu `emp-files` | Tài liệu | 2 | `/employee/files` Chỉ mở tệp đã cấp. Thu hồi quyền áp dụng cả liên kết cũ. |
| Thông báo `emp-notifications` | Thông báo | 2 | `/employee/notifications` Mở việc đúng ngữ cảnh và không lộ dữ liệu đồng nghiệp. |
| Chữ ký của tôi `emp-sig-my` | Chữ ký | 2 | `/employee/digital-signature/my-signature` Tách ký cá nhân và ký đại diện, hiển thị tài liệu và hiệu lực ủy quyền. |
| Kiểm tra chữ ký số `emp-sig-verify` | Chữ ký | 1 | `/employee/digital-signature/verify` Tách ký cá nhân và ký đại diện, hiển thị tài liệu và hiệu lực ủy quyền. |
| Lịch sử ký số `emp-sig-history` | Chữ ký | 2 | `/employee/digital-signature/history` Tách ký cá nhân và ký đại diện, hiển thị tài liệu và hiệu lực ủy quyền. |
| Chữ ký số (nhóm) `emp-digisig` | Chữ ký | 2 | `/employee/digital-signature` Tách ký cá nhân và ký đại diện, hiển thị tài liệu và hiệu lực ủy quyền. |
| Tài khoản `emp-set-account` | Cài đặt | 2 | `/employee/settings/account` Giới hạn nhật ký theo tài khoản và có thao tác thu hồi phiên của mình. |
| Bảo mật `emp-set-security` | Cài đặt | 2 | `/employee/settings/security` Giới hạn nhật ký theo tài khoản và có thao tác thu hồi phiên của mình. |
| Giao diện `emp-set-appearance` | Cài đặt | 2 | `/employee/settings/appearance` Giới hạn nhật ký theo tài khoản và có thao tác thu hồi phiên của mình. |
| Nhật ký hệ thống `emp-set-logs` | Cài đặt | 2 | `/employee/settings/logs` Giới hạn nhật ký theo tài khoản và có thao tác thu hồi phiên của mình. |
| Cài đặt (nhóm) `emp-settings` | Cài đặt | 2 | `/employee/settings` Giới hạn nhật ký theo tài khoản và có thao tác thu hồi phiên của mình. |
