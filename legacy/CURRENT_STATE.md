# TRẠNG THÁI HIỆN TẠI CỦA DỰ ÁN (CURRENT_STATE.MD)

> Verified after Stage 5 Finance & Accounting Refactor on `2026-12-08`.
> Báo cáo kiểm toán nguồn: `KIYOVN_FINANCE_FULL_AUDIT.md` · Báo cáo cải tổ mới nhất: `FINANCE_REFACTOR_REPORT.md`.

Tài liệu này đóng vai trò là **Bộ nhớ sống (Living Memory)** của phân hệ Web/API (`legacy/web` và `legacy/api`). Mọi con số dưới đây đều được đo trực tiếp từ mã nguồn và bộ kiểm thử tự động.

---

## I. TỔNG QUAN HIỆN TRẠNG ĐÃ XÁC MINH

- **Quy mô mã nguồn đo được**:
  - Backend (`legacy/api/`): **57** tệp `.mjs` (`index.mjs`: 18.628 dòng; `taxHub.mjs`: 4.397 dòng; `taxPolicyEngine.mjs`: 2.531 dòng; `db.mjs`: 1.394 dòng; `serializers.mjs`: 298 dòng; `paymentGatewaysConnector.mjs`: 398 dòng).
  - Frontend (`legacy/web/src/`): **435** tệp `.ts/.tsx/.mjs/.mts` (riêng `modules/finance/`: **78** tệp, **26.201** dòng); bộ danh mục dùng chung `FinanceMasterSelects.tsx` (618 dòng).
  - Cơ sở dữ liệu (`legacy/api/db.mjs`): **38** bảng SQL chạy kép trên PostgreSQL 18 (production `appdnt`) và SQLite (dev/test cô lập), có `ON DELETE RESTRICT` + trigger bảo vệ bảng `users`.
- **Bộ kiểm thử và kiểm soát tự động**:
  - Backend (`legacy/api/tests/*.test.mjs`): **84** tệp test, **477/477** ca pass (0 lỗi, 24,06s).
  - Frontend (`legacy/web`): `npx tsc --noEmit` (**0** lỗi), **71** tệp test `tests/*.test.mjs` + rule test `src/**/*.test.mts` (**262/262** ca pass, 5,22s), `vite build` sạch (**5.352** modules, 6,46s).
  - E2E Chrome cô lập (`phase2-browser-e2e.mjs --mode=all`): **245/245** Admin routes, **24/24** Employee routes, **4/4** Public routes, **6/6** luồng nghiệp vụ tương tác, **9/9** kiểm tra responsive, **0** `phase2Gaps`.
- **Toàn vẹn dữ liệu & Định danh chuẩn**:
  - `serializers.mjs` khóa cứng `id: row.id` và `key: row.record_key` từ DB; `FinanceMasterSelects.tsx` sinh ID qua `generateEntityUuid()` / `createSystemCode()` và hỗ trợ `+` thêm nhanh giữ nguyên form chứng từ.
  - Chính sách Zero Fake Data, Fail-closed AES-GCM (`crypto.mjs`), và kiểm tra phiên (`AuthContext.tsx` + `dataService.ts`) được áp dụng đồng bộ trên toàn bộ luồng.

---

## II. DANH SÁCH PHÂN HỆ VÀ HIỆN TRẠNG NGHIỆP VỤ

| Phân hệ | Vị trí | Trạng thái | Nguồn dữ liệu và Ghi chú trọng tâm |
|---|---|---|---|
| **Tài chính, Sổ cái & Tax Hub** | `legacy/web/src/modules/finance/`, `legacy/api/taxHub.mjs`, `taxPolicyEngine.mjs`, `costingRules.mjs` | Đã cải tổ toàn diện | Tổ chức lại từ 88 mục còn **12 phân hệ / 54 mục** kèm **39** `<Navigate>` tương thích ngược. Hợp nhất `Hóa đơn điện tử` & `Hóa đơn nháp` thành một danh sách duy nhất chuẩn MISA (hỗ trợ phát hành/CQT hàng loạt tối đa 100 HĐ & lọc theo ứng dụng `kiyomc`/`kishop`). Phân tách tenant Tax Hub (`403`), 8 quyền tài chính chi tiết (`DELEGABLE_FINANCE_ACTIONS`), khóa kỳ + đảo bút toán + mở lại kỳ có lý do, ND 181/2025 (>=5M & cộng dồn trong ngày), HTKK XML `01_GTGT`/`05_KK_TNCN`, đồng bộ Sổ cái cho Bán/Mua/Tài sản/CPTT (242)/Vốn (411)/Giá thành (`TT99`/`TT133`/`TT132`), BCTC (`B01-DN`/`B02-DN`/`B03-DN` theo đối tác & kỳ trước), và xuất PDF tiếng Việt Type3 138 glyph. |
| **CRM Đa vai trò** | `legacy/web/src/modules/crm/`, `crm_contacts` | Đã chuẩn hóa lõi | Hỗ trợ đa vai trò (`customer`/`supplier`/`partner` trong `roles_json`), kiểm tra trùng lặp phía server theo MST/CCCD (`GET /crm/contacts/check-duplicate`, `409 CRM_CONTACT_DUPLICATE`), thêm nhanh ngay trong form Thu/Chi & Mua/Bán. |
| **Nhân sự, Hợp đồng & Cổng NV** | `legacy/web/src/modules/hr/`, `employee/`, `business/` | Ổn định / liên thông | Định danh chuẩn `employeeId`, bảo toàn dữ liệu khi đổi tên phòng ban, sửa race condition chuyển phiên `AuthContext.tsx` và chặn gọi collection nội bộ khi chưa đăng nhập. |
| **Chấm công & Bảng lương** | `legacy/web/src/modules/attendance/`, `finance/Payroll*` | Đã hoàn thiện | Snapshot `attendance_timesheet_summary`, KPCĐ 2% (`3382`), thuế TNCN (`3335`), hỗ trợ chế độ `TT132`, chi lương trực tiếp ở bảng chính và xuất Excel đủ cột TNCN. |
| **Tài sản, Kho & Dịch vụ** | `legacy/web/src/modules/assets/`, `finance/InventoryModule.tsx` | Đã hoàn thiện | Hợp nhất TSCĐ/Khấu hao sang phân hệ Tài sản với redirect tương thích, kiểm soát chi phí vận chuyển `1562`, cấu hình `enableManufacturing`. |
| **Văn bản Canvas & Tệp tin** | `features/documents/editor/`, `pages/Files.tsx`, `modules/files/` | Ổn định | Dual-layer Canvas 2D (`documents`, `document_snapshots`, `document_operations`), quản lý tệp phân cấp có kiểm tra hạn mức. |
| **eKYC & Bảo mật phiên** | `modules/ekyc/`, `modules/settings/`, `api/webauthn.mjs` | Đã siết bảo mật | eKYC theo namespace người dùng, 2FA/Passkey phía server, giải mã fail-closed AES-GCM, đăng xuất/401 xóa sạch cache phiên. |

---

## III. BẢN ĐỒ DỊCH VỤ VÀ LỚP TRUY CẬP DỮ LIỆU

- `legacy/web/src/services/dataService.ts`: Cache theo `userId` + `role`, mở rộng `SENSITIVE_SCOPE_PATTERNS` cho khoản vay/vốn/tạm ứng/ngân sách/CPTT/giá thành/dự báo/khấu hao và chặn fetch unauthenticated trong trình duyệt.
- `legacy/web/src/modules/finance/FinanceMasterSelects.tsx`: Danh mục dùng chung toàn phân hệ (`BankAccountSelect`, `InventoryItemSelect`, `DepartmentSelect`, `CoaAccountSelect`).
- `legacy/api/serializers.mjs` & `taxPolicyEngine.mjs`: Nguồn quy tắc trung tâm cho tài chính, thuế suất, ngưỡng chứng từ không dùng tiền mặt và HTKK.

---

## IV. QUYẾT ĐỊNH KIẾN TRÚC BẤT BIẾN

1. **Giữ kiến trúc Web hiện tại (`legacy/web`, `legacy/api`)**: Không thay đổi giao diện tổng thể hay chuyển sang kiến trúc song song.
2. **Giữ nguyên Dual-Database (`legacy/api/db.mjs`)**: Đồng bộ 100% lược đồ giữa PostgreSQL 18 và SQLite.
3. **Định danh chuẩn do DB sở hữu (`serializers.mjs`)**: Không dùng `Date.now()`, `Math.random()` hay tên hiển thị làm khóa chính/khóa ngoại.
4. **Một mô hình RBAC thực thi ở backend**: Toàn bộ 8 quyền tài chính và quyền xem/tạo/sửa/xóa được kiểm tra trực tiếp ở API.
5. **Mọi thay đổi Web/API phải vượt qua Tier-3 AST Guardrails**: `legacy/web/tests/enterprise-guardrails.test.mjs` và `legacy/api/tests/enterprise-guardrails.test.mjs`.

---

## V. HẠNG MỤC PHÁP LÝ VÀ NGHIỆM THU CÒN MỞ

1. **Xác minh nhập XML trên phần mềm HTKK chính thức (Windows)**: Các mẫu `01_GTGT`, `01_CNKD_TMDT`, `01_NTNN`, `05_KK_TNCN` đã cập nhật đúng chỉ tiêu theo kỳ và có kiểm thử cấu trúc XML, vẫn giữ trạng thái `LEGAL_REVIEW_REQUIRED` cho đến khi kiểm thử nhập trực tiếp trên ứng dụng HTKK Windows thực tế.
2. **Làm sạch mục chuyển tiếp trong E2E/Guardrails**: `phase2-browser-e2e.mjs` vẫn giữ 1 probe cũ `GET /audit-events` trả `404` (endpoint đọc thực tế là `GET /admin/audit-logs` đã gắn `requireAdmin`), có thể cập nhật tên path probe ở đợt bảo trì E2E kế tiếp.

## Văn thư ngày 20/12/2026

API `/collections/doc_archives` dùng khóa logic của hồ sơ trong `collection_records`. Hai mảng tùy chọn `relatedKeys` và `replyToKeys` lưu liên kết chung và phản hồi từ văn bản đi tới văn bản đến. Mỗi đích phải còn trong sổ, khác chính hồ sơ và không bị xóa khi đang được tham chiếu. Gỡ liên kết bằng mảng rỗng. Khi khôi phục cần khôi phục đích trước. Các trường `documentName`, `storageLocation` và `processingResult` không bắt buộc, kết quả chỉ dành cho văn bản đến. Nhật ký ghi lại liên kết, nội dung chuyển và kết quả xử lý. Chức năng thuộc quyền quản trị sổ hiện có, không gửi văn bản ra ngoài.

Trang `/admin/documents/archives` cho chọn liên kết khi vào sổ hoặc chỉnh sửa. Mở Trích lục để đi từ công văn đến tới phản hồi và ngược lại. Danh sách liên kết ngược tính từ dữ liệu sổ đã tải trước khi lọc. Không ghi đè hồ sơ ở đầu kia. Tên văn bản, nơi lưu, kết quả và liên kết đi theo phiếu PDF và bảng xuất. Chưa phân quyền riêng theo từng sổ.

## Đề nghị mua sắm ngày 20/12/2026

Tại `/admin/finance/purchasing/requests`, quản trị viên có thể nhập `deliveryLocation` tối đa 500 ký tự khi tạo hồ sơ qua `/collections/finance_purchase_requests`. Không yêu cầu nhập trên hồ sơ cũ. PATCH vẫn chỉ chấp nhận nhà cung cấp một lần. Bộ lọc dùng định danh đơn vị và người yêu cầu của hồ sơ, kể cả khi danh mục hiện tại đã thay đổi. Tổng hợp chỉ tính yêu cầu chờ xác định nhà cung cấp. Chưa liên thông phê duyệt thành đơn mua hàng.

## Biểu mẫu CRM ngày 20/12/2026

`CRMContactsModule` dùng 34 tên trường hai phần trong `details`. Form dùng chuỗi cho trường phẳng hoặc cặp tên nhóm và tên con cho chi tiết. Cập nhật một trường con giữ nguyên các trường khác. Gán cả nhóm thay thế nhóm cũ để không lẫn dữ liệu giữa hai khách hàng. API `/crm/contacts` tiếp tục xác thực và lưu chi tiết. Không thể tự khôi phục các giá trị trước đây chưa được gửi tới máy chủ.

Bảng [đối chiếu AMIS ngày 20/12/2026](docs/amis-2026-12-20.md) ghi mức đã kiểm tra của từng ứng dụng. Ba nhóm thay đổi đã triển khai trong mã nguồn là Văn thư, Đề nghị mua sắm và biểu mẫu chi tiết CRM. Chưa xác nhận triển khai máy chủ hoặc vận hành trọn chu trình với dữ liệu thật.

## Lịch sử thanh toán theo chứng từ ngày 20/12/2026

API danh sách chứng từ mua và bán hỗ trợ tùy chọn `debtHistory=1` cho quản trị viên. Chỉ lấy phiếu hoàn thành ngoài nhóm AUTO, kiểm tra chiều tiền và tổng với số đã thanh toán. Phân bổ có hiệu lực từ ngày muộn hơn giữa giao dịch và đối trừ. Điều kiện ghi nhận dùng trạng thái hiện tại, kể cả chứng từ chuyển sang Hoàn thành khi đối trừ đủ. Chưa có lịch sử thay đổi trạng thái để tái dựng chứng từ đã hủy.

## Công nợ theo kỳ trên web cũ ngày 20/12/2026

Quản trị viên mở Bán hàng hoặc Mua hàng, chọn Công nợ, rồi Tuổi nợ và Đối chiếu. Ngày bắt đầu mặc định là đầu tháng Việt Nam, có thể xóa để lấy từ đầu dữ liệu. Ngày chốt bắt buộc, bao gồm giao dịch trong ngày và không được trước ngày bắt đầu. Bỏ chọn Chỉ hiện còn số dư để xem cả khoản đã tất toán trong kỳ. Tìm theo tên hoặc mã số thuế, chọn Chi tiết để xem ngày và mã từng phiếu trong kỳ. Tổng và xuất dữ liệu theo danh sách đã lọc. Báo cáo chỉ đọc, không tạo, sửa, hủy chứng từ hay tự động ghi sổ.

Cuối kỳ bằng đầu kỳ cộng mua hoặc bán và hoàn tiền, trừ thu hoặc chi, đối trừ theo hóa đơn, trả hàng và giảm giá. Tuổi nợ tính riêng trên số còn nợ dương của từng chứng từ, dùng ngày chứng từ khi thiếu hạn thanh toán. Dư ngược chiều trình bày riêng. Chứng từ thiếu căn cứ được liệt kê và loại khỏi phép tính, khóa xuất báo cáo. Đây là báo cáo nghiệp vụ theo chứng từ hiện có, chưa đối chiếu được tiền ứng trước chưa phân bổ, số dư sổ cái nhập riêng, bù trừ khác nguồn hay trạng thái từng thời điểm.

## Hộp thoại dùng chung ngày 20/12/2026

Modal đọc ngữ cảnh vùng hiển thị trước khi quyết định ẩn nội dung. Thứ tự gọi hook ổn định khi đóng, mở hoặc mở lại chi tiết chứng từ trong cửa sổ ứng dụng.

## Kiểm soát hồ sơ BHXH ngày 20/12/2026

Lưu hồ sơ qua API quản trị không tạo biên nhận và không xác nhận đã nộp, được duyệt hay đã chi tiền. Không tự thay đổi dữ liệu lịch sử. Hồ sơ cũ có trạng thái kết quả cần đối chiếu nguồn chứng minh riêng. Lịch sử do đối tác báo về nằm ở cổng kết nối, chưa khóa liên hệ theo mọi sự kiện ngoài hệ thống.

## Hồ sơ BHXH của lao động doanh nghiệp ngày 20/12/2026

Quản trị viên vào Tăng giảm điều chỉnh hoặc Chế độ BHXH. Hai nút lập hồ sơ mở lại biểu mẫu đã có. Lưu nội bộ không ký, gửi, duyệt hoặc chi tiền. Thông tin đối tác cần kiểm tra ở Kết nối BHXH và biên nhận. Số đề nghị chưa phải số tiền đã chi. Danh sách không thêm nút sửa, xóa. API quản trị vẫn áp dụng quy tắc trạng thái và chống trùng mã.

Giới hạn thời gian được kiểm tra theo dữ liệu khai. Chưa xác minh quá trình đóng, lịch làm việc từng người, danh mục nghề, giấy chứng sinh, số lần khám trùng trong cùng thai kỳ, số ngày nghỉ trùng giữa nhiều hồ sơ hoặc đủ điều kiện nhận trợ cấp. Không dùng để tự phê duyệt. Chưa áp dụng trọn bộ chế độ lịch sử trước 01/07/2025, đối tượng đặc thù hoặc đơn vị khác loại.

## Đơn nghỉ và sổ phép ngày 20/12/2026

Nhân viên vào `/employee/leaves` để xem quỹ, số ngày chờ và số còn đăng ký được trong năm. Quản trị viên vào Chấm công, Quản lý đơn, mục Đơn và Bảng tổng hợp ngày nghỉ. Chọn loại nghỉ, khoảng ngày, số ngày là bội của nửa ngày và lý do. Khi lập thay cần chọn nhân viên. Chỉ quản trị viên được duyệt hay từ chối. Phép năm qua giao thừa cần tách thành hai đơn vì hệ thống chỉ lưu một tổng ngày cho mỗi đơn. Đây là giới hạn nhập liệu, không phải điều kiện hưởng phép theo luật.

Sổ cũ không tự thay đổi. Cần đối chiếu các đơn đã duyệt qua năm và số chuyển tiếp tự nhập từ trước. Công thức tạm tính tháng vào làm chưa xét đầy đủ lịch công thực tế. Chưa xác minh toàn bộ điều kiện đặc thù, lịch sử thâm niên và điều kiện nghỉ theo từng loại hợp đồng.

## Hồ sơ kế toán ngày 20/12/2026

Hộp thoại Hồ sơ kế toán, Thiết lập hệ thống và API dùng cùng quy tắc chọn chế độ theo loại hình, quy mô, kỳ tại Việt Nam. Quản trị viên xác định quy mô theo ngành và điều kiện thực tế. Không tự áp cùng ngưỡng doanh thu thương mại cho mọi ngành. Chọn lại chế độ nếu đổi kỳ khiến lựa chọn cũ không hợp lệ.

Hộ và cá nhân kinh doanh được chọn TT58 theo khoản 2 Điều 2, khoản 4 Điều 4 và Điều 12 [Thông tư 58/2026/TT-BTC](https://congbao.chinhphu.vn/van-ban/thong-tu-so-58-2026-tt-btc-469663.htm). Với năm trùng năm dương lịch, kỳ đầu tiên bắt đầu từ 01/01/2027. Việc chọn chế độ chỉ xác định hồ sơ. Chưa kiểm chứng đủ bộ sổ, tờ khai hoặc quyết toán của từng loại hình. Không tự chuyển số dư, kê khai hay thay đổi hồ sơ có sẵn.

## Đóng gói và chọn cơ sở dữ liệu ngày 20/12/2026

Hai Dockerfile nhận thư mục dùng chung từ ngữ cảnh `legacy`. PostgreSQL phải báo sẵn sàng trước khi Compose chạy API. API dừng khi không kết nối được trong production hoặc với cấu hình PostgreSQL rõ ràng. Chỉ khi chủ động đặt `USE_SQLITE=true` mới dùng SQLite trong production. Đối chiếu dữ liệu cũ và volume theo [README](README.md) trước khi thay container. Chưa chạy container thật hoặc kiểm tra dữ liệu máy chủ.

## Nghỉ chăm vợ sinh con ngày 20/12/2026

Trên `/employee/leaves` hoặc `/admin/attendance/requests/list`, chọn Nghỉ chăm vợ sinh con, khai ngày sinh, số con sinh lần này, trường hợp sinh và số ngày làm việc đăng ký cho đợt này cùng thông tin bắt buộc của đơn nghỉ. Quản trị viên xem chi tiết, duyệt hoặc từ chối. Sửa đơn chờ qua API sẽ kiểm tra lại. Không thay đổi quyền sửa, xóa và không tự tạo hồ sơ chi BHXH.

Hỗ trợ lần sinh từ 01/07/2025. Cần đối chiếu lịch làm việc, chứng từ, tình trạng tham gia BHXH bắt buộc, điều kiện về con đẻ còn sống, đơn lịch sử thiếu ngày sinh và trường hợp người cha chăm con thay mẹ. Không dùng kiểm tra này để xác nhận tiền hưởng.

## 2026-12-21 - Phạm vi đối chiếu khoản vay

Báo cáo khoản đi vay tách kỳ hạn theo thời gian còn lại và đối chiếu TK 3411. Nợ thuê tài chính TK 3412 theo dõi riêng. Khế ước lịch sử sai tài khoản cần đối chiếu chứng từ trước khi điều chỉnh. Chưa tự xác định điều khoản buộc phải trả trong 12 tháng dù ngày đáo hạn muộn hơn, hệ thống tài khoản tùy biến hoặc các chế độ ngoài TT99 và TT133.

## 2026-12-21 - Giải ngân nhiều đợt

Tại Tài chính, Khoản vay, số gốc chưa phân kỳ hiển thị để đối chiếu lịch với giải ngân. Khi lịch không khớp dư gốc, dự báo có thể thiếu dòng tiền cho khế ước đó. Phải đối chiếu phụ lục và các lần giải ngân, không suy ra phần lãi từ tỷ lệ giải ngân.

## 2026-12-21 - Thuế TNCN theo ngày chi trả

Tại Tài chính, Thuế, Quyết toán và Chứng từ TNCN, chọn tháng, quý hoặc năm trả lương. Người có quyền lập chứng từ chọn người nhận, năm, khoảng tháng và ký hiệu. Phiếu chưa trả vẫn xem được ở phân hệ lương. Khi cần tách số liệu của một phiếu qua nhiều kỳ, phải đối chiếu thu nhập, bảo hiểm và thuế từng đợt vì hệ thống mới lưu tiền thực nhận. XML đang chờ kiểm tra trên HTKK chính thức, chưa ký hay nộp hồ sơ.

## 2026-12-21 - Lãi vay trả sau

Trong Khế ước vay, quản trị viên dùng Trích trước lãi, chọn khế ước đi vay đã giải ngân, kỳ, ngày và số tiền nguyên dương theo chứng từ. Diễn giải tùy chọn. Xác nhận bằng PIN. Khi trả lãi qua giao dịch khế ước, phần đã trích được ghi giảm TK 335. Có thể đảo khoản trích chưa thanh toán trong Sổ Cái và ghi lại nếu kỳ cho phép. Không sửa, xóa trực tiếp chứng từ đã liên kết.

Phạm vi là lãi tính vào chi phí, phân bổ theo thứ tự ngày trích trong từng khế ước. Chưa tự động tính lãi vốn hóa, khấu trừ thuế đối với người cho vay cá nhân hay sửa số liệu cũ. Phiếu cũ không đủ dấu vết thanh toán cần kế toán đối chiếu.

## 2026-12-21 - Rà soát thuế GTGT theo hóa đơn

Ở Thuế, chọn tất cả ứng dụng và khoảng ngày rồi mở Đối chiếu 3 chiều thuế GTGT. Hộp thoại hiện có trình bày tối đa 25 hóa đơn bán ra cần rà soát theo ký hiệu, số hóa đơn, ngày, tiền hàng và số thuế. Chênh lệch bằng thuế hóa đơn trừ số đã ghép với TK 33311. Nhóm 7 của Kiểm tra sổ sách có các ví dụ cần đối chiếu. Đây là báo cáo đọc dữ liệu với quyền xem hiện có. Chưa ghép được không có nghĩa chắc chắn chưa ghi sổ. Cần xem chứng từ thủ công, phân bổ nhiều hóa đơn hoặc hóa đơn khác kỳ trước khi điều chỉnh.

## 2026-12-21 - Đồng bộ hóa đơn vào Sổ Cái

Đồng bộ chỉ tự đảo bút toán do luồng hóa đơn tạo khi xác định được hóa đơn thay thế đã phát hành cùng tháng mở, ngày hợp lệ từ ngày gốc trở đi và có đủ tài khoản. Kỳ bị khóa, thay thế khác tháng, nhiều hóa đơn thay thế mâu thuẫn hoặc hủy thiếu ngày được giữ lại để đối chiếu. Không tự phục hồi bút toán đã bị phần mềm cũ xóa. Chưa chạy đồng bộ trên sổ thật.

## 2026-12-21 - Phân biệt lệch bảng kê và lệch sổ

Đối chiếu 3 chiều GTGT có thêm chi tiết hóa đơn trừ bảng kê theo mã nguồn trong cùng hộp thoại. Người có quyền xem chọn khoảng ngày, tất cả ứng dụng, mở đối chiếu và đọc mã tham chiếu, hóa đơn, số thuế, phần lệch. Các nhóm có độ lệch tuyệt đối lớn nhất xếp trước. Dấu âm ở dòng hoàn tiền thể hiện số bị trừ trên bảng kê. Chênh lệch cần xem xét theo kỳ và chứng từ, không tự động sửa hay xác nhận tờ khai.

## 2026-12-25 - Kiểm tra hóa đơn thay thế còn nháp

Trong Tài chính, Hóa đơn điện tử, danh sách hợp nhất hiển thị riêng trạng thái thanh toán và ghi sổ, phân biệt điều chỉnh với thay thế chưa phát hành. Xem liên kết để kiểm tra các dòng sổ còn hiệu lực. Có bút toán không bảo đảm đủ doanh thu và thuế. Cần đối chiếu tiếp số tiền ở Thuế, Khai thuế và HTKK, Đối chiếu 3 chiều. Kiểm thử hai hóa đơn có nháp thay thế và phiếu thu hoàn thành khớp 2.727 đồng giữa hóa đơn, bảng kê và tài khoản 33311. Chưa xác minh kết quả sau triển khai trên dữ liệu thật.

## 2026-12-25 - Rà soát sai sót hóa đơn điện tử

Trong Cảnh báo, kiểm tra ngày lập hoặc sai lệch thuế. Mở danh sách Hóa đơn điện tử để đối chiếu bản đã phát hành, bản đã cấp mã và hóa đơn cần xem chi tiết từng dòng. Với nháp đủ điều kiện, chọn từng hóa đơn và thuế suất, kiểm tra tổng tiền rồi áp dụng. Không tự ký, phát hành, gửi cơ quan thuế hoặc lập thỏa thuận. Cần phân loại người mua và trường hợp đặc thù trước khi chọn thủ tục xử lý sai sót.

Đã đối chiếu [Điều 10 Thông tư 91/2026/TT-BTC, trang 16 đến 18](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/7/91-btc.signed.pdf#page=16), [Nghị định 254/2026/NĐ-CP](https://vanban.chinhphu.vn/?docid=218689&pageid=27160) và [hướng dẫn thay thế của MISA](https://helpv4.meinvoice.vn/kb/nd-sua-doi-thay-the-hoa-don-co-ma-da-gui-nguoi-mua-sai-mst-so-tien-thue/). Chưa kiểm chứng quy trình phát hành thật.

## 2026-12-25 - Theo dõi nháp thay thế

Tại Cảnh báo, chọn hóa đơn lệch số tiền và đối chiếu số tiền với chứng từ. Khi sao kê và phiếu thu chi mâu thuẫn, mở chi tiết kiểm tra nguồn trước. Chỉ ghi nhận chênh lệch làm tròn khi có giải trình. Việc lập nháp giữ nguyên bản gốc và không gán ngày phát hành cho nháp. Cảnh báo hóa đơn thay thế chưa phát hành hiển thị mã và trạng thái để tiếp tục rà soát. Thao tác này không cấp thêm quyền, không xóa chứng từ, không thay đổi bút toán hay tự nộp dữ liệu. Luồng xử lý nhanh không tự đổi từ điều chỉnh sang thay thế. Xem thêm khoản 6 Điều 10 Thông tư 91/2026/TT-BTC, trang 21.

## 2026-12-25 - Đối chiếu lợi nhuận trước thuế

Trong Thuế, Khai thuế và HTKK, so sánh cùng năm và toàn bộ ứng dụng với Quyết toán 03/TNDN. Doanh thu gồm 511 trừ 521, cộng 515 và 711. Chi phí gồm 632, 635, 641, 642 và 811. Số chưa phân bổ của 622 và 627 chỉ để kiểm tra, không cộng thẳng vào giá vốn. Chênh lệch giữa khoảng ngày lẻ và cả năm không tự chứng minh sai sổ. Doanh thu suy từ sổ hoặc sự kiện vẫn cần kiểm tra với phụ lục quyết toán và thời gian hoạt động theo [Điều 11 Nghị định 320/2025/NĐ-CP](https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/12/320-ndcp.signed.pdf#page=41).

## 2026-12-25 - Điều kiện chọn thuế suất TNDN

Khi thiếu căn cứ doanh thu để xét bậc 15% hoặc 17%, phần ước tính dùng mức phổ thông 20% kèm cảnh báo. Không dùng kết quả làm xác nhận nghĩa vụ. Kỳ đầu của doanh nghiệp mới cần kiểm tra dự kiến cả năm khi tạm tính và doanh thu thực tế khi quyết toán. Tại cấu hình thuế TNDN, rà soát doanh thu quy năm, ngày đăng ký, trường hợp liên kết và điều kiện miễn giảm. Cấu hình cũ đã lưu được giữ nguyên, cần kiểm tra lại trạng thái xác nhận doanh nghiệp nhỏ và vừa thành lập lần đầu. Căn cứ khoản 4 Điều 11 Nghị định 320/2025/NĐ-CP và [Điều 3 Nghị định 398/2026/NĐ-CP](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/11/398_2026_nd-cp_29102026-signed.signed.pdf#page=3).

## 2026-12-25 - Phụ lục chuyển lỗ trong Quyết toán 03/TNDN

Quản trị viên mở Tài chính, Thuế, Khai thuế và HTKK, chọn Quyết toán 03/TNDN. Chọn năm, thêm hoặc sửa khoản chi và năm lỗ, dùng nút xóa trên dòng rồi lưu để cập nhật chỉ tiêu và xuất XML. Lưu điều chỉnh không ghi bút toán, không ký hay nộp thuế. Tờ khai đã chốt chỉ xem. Muốn sửa cần mở khóa đúng năm kèm lý do. Thay đổi chưa lưu cần xác nhận trước khi chuyển năm hoặc đóng.

Phạm vi là năm dương lịch, lỗ kinh doanh thông thường theo Điều 7 Nghị định 320/2025/NĐ-CP. Ưu tiên năm cũ trước là lựa chọn phân bổ của ứng dụng. Năm thứ năm được trừ lần cuối, quá hạn giữ lịch sử và không xuất vào phụ lục. Số lỗ, số đã chuyển và thuế tạm nộp do người dùng khai, chưa tự đối chiếu liên tục với hồ sơ đã nộp các năm trước. Cần kiểm tra riêng năm tài chính khác năm dương lịch, các hoạt động phải theo dõi lỗ riêng và nhập XML trên HTKK chính thức.

## 2026-12-26 - Kỳ quyết toán thuế năm

Đã đối chiếu thời hạn cho năm tài chính lệch năm dương lịch theo [điểm a khoản 2 Điều 44 Luật 38/2019/QH14](https://datafiles.chinhphu.vn/cpp/files/vbpq/2019/07/38.signed.pdf#page=30) và [điểm a khoản 5 Điều 10 Nghị định 252/2026/NĐ-CP](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/7/252-ndcp.signed.pdf#page=21). Áp dụng cho ước tính quyết toán năm thông thường. Quyết toán khi giải thể, chấm dứt hoạt động hoặc tổ chức lại cần xét theo trường hợp riêng.

## 2026-12-26 - Áp dụng số ước tính ở kỳ kê khai

Trong Khai thuế và HTKK, chọn Thêm kỳ kê khai thuế rồi điền loại thuế, chu kỳ và khoảng ngày để ước tính. Doanh thu năm trước là tùy chọn. Nếu đã điền số tiền hoặc hạn nộp, hệ thống giữ nội dung đó cho tới khi người dùng chọn Áp dụng số ước tính. Đổi loại thuế, năm, chu kỳ, khoảng ngày hoặc doanh thu làm mất hiệu lực kết quả cũ và xóa các giá trị hệ thống đã điền mà người dùng chưa sửa. Có thể tính lại hoặc nhập thủ công trước khi lưu. Thao tác ước tính không tạo giấy nộp tiền.

## 2026-12-26 - Trừ thu nhập miễn thuế trước khi chuyển lỗ

Tại Quyết toán 03/TNDN, nhập thu nhập được miễn theo chứng từ ở C2, không cộng lại vào điều chỉnh giảm B8. Lưu để tính lại số lỗ được dùng và thuế. Không dùng lỗ cũ khi C1 trừ C2 không dương. C4 âm hiển thị số lỗ của năm để đối chiếu, không tự ghi vào năm sau. Phạm vi là hoạt động kinh doanh thông thường. Tham khảo [Điều 7 Nghị định 320/2025/NĐ-CP](https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/12/320-ndcp.signed.pdf#page=17) và [hướng dẫn chuyển lỗ của MISA AMIS](https://helpact.misa.vn/kb/huong-dan-ke-khai-phu-luc-chuyen-lo-03-2a-tndn/).

## 2026-12-26 - Một tiến trình API trên cổng phục vụ

Lỗi cổng đang được sử dụng làm tiến trình mới thoát với mã khác 0. Kiểm tra cổng và tiến trình thực tế khi khởi động lại, vì chỉ kiểm tra đường dẫn sức khỏe có thể nhận phản hồi từ bản cũ. Kiểm soát này không thay thế cơ chế phân công tác vụ giữa các máy khác nhau.

## 2026-12-26 - Bố cục kiểm tra thuế

Hàng số tiền E1, B8 và C2 trong Quyết toán 03/TNDN căn theo đáy ô nhập khi nhãn dài. Bảng đối chiếu GTGT dùng thêm chiều rộng khả dụng và cho phép ghi chú xuống dòng. Khung hẹp giữ cuộn ngang trong vùng bảng.

## 2026-12-26 - Kiểm thử trình duyệt cho đối chiếu và quyết toán

Sau khi build web, chạy `USE_SQLITE=true node tests/cit-finalization-browser.mjs` từ thư mục API. Bài thử dùng Chrome do Puppeteer quản lý hoặc đường dẫn TEST_CHROME_PATH. Kiểm tra hai ghi chú GTGT và vị trí ô E1, B8, C2 ở 1280 px, sau đó kiểm tra khóa năm ở 720 px trên dữ liệu tạm.

## 2026-12-26 - Rà soát chứng từ phiếu chi

Cảnh báo khi nhập, danh sách cần kiểm tra và hộp xử lý lấy ngưỡng thanh toán từ chính sách GTGT theo ngày phiếu. Vẫn rà soát chứng từ mua hàng dưới ngưỡng. Tách nội dung khoản mục và diễn giải để phân biệt tiền thuê, nộp thuế và trả lương. Cảnh báo phục vụ đối chiếu, không xác nhận tính hợp lệ của hóa đơn hay tự thay đổi sổ.

## 2026-12-26 - Xử lý nhanh cảnh báo chi tiền mặt

Trong Tài chính, mở cảnh báo rà soát chi tiền mặt và chọn các phiếu của cùng đơn vị. Quản trị viên phải chọn cách xử lý. Tài khoản đang hoạt động và cùng loại tiền là bắt buộc khi chuyển nguồn. Chỉ đổi nguồn hoặc hủy phiếu chờ duyệt không gắn chứng từ nguồn. Phiếu đã hoàn thành cần đảo hoặc điều chỉnh qua nghiệp vụ gốc. Ghi chú là tùy chọn. Đánh dấu không khấu trừ GTGT trên phiếu giữ nguyên mục đích chi, không tự sửa hóa đơn hoặc quyết toán TNDN.

## 2026-12-26 - Đối chiếu sao kê với phiếu thu chi

Trong Tài chính, mở Thu chi và xem trước giao dịch ngân hàng chưa ghi. Mỗi giao dịch đã có phiếu hoàn thành hoặc chờ duyệt được loại khỏi danh sách theo mã nguồn sao kê hoặc liên kết đã xác nhận theo cả hai chiều. Phiếu đã hủy, liên kết đã gỡ, gợi ý hoặc liên kết thiếu phiếu không giữ chỗ. Đối chiếu mã tham chiếu trước khi ghi, nhất là khi nhiều giao dịch trùng ngày và số tiền. Quyền truy cập và các trường nhập giữ nguyên.

## 2026-12-26 - Ghi phiếu ngân hàng và Sổ Cái

Trong Thu chi, chọn đúng tài khoản và dòng sao kê, kiểm tra ngày, số tiền, người nộp hoặc nhận, diễn giải và tài khoản Nợ, Có trước khi ghi. Phiếu chờ duyệt chưa sinh bút toán. Khi hoàn thành, phiếu, bút toán và liên kết bắt buộc được lưu trong cùng giao dịch cho từng dòng. Lỗi tạo nháp hóa đơn được báo riêng. Từ cảnh báo tiền vào, xử lý nhanh dùng giao dịch gốc của cùng đơn vị và không tự lập nháp hóa đơn. Không tự sửa hoặc xóa lịch sử đã ghi.

## 2026-12-26 - Tài khoản đối ứng khi ghi từ sao kê

Thu chi giữ mã tài khoản của quy tắc khi xem trước. Nếu danh mục chỉ cho phép ghi tài khoản chi tiết, dòng có tài khoản tổng hợp sẽ báo lỗi. Đối chiếu chứng từ, chọn lại TK Nợ hoặc TK Có đang dùng trong danh sách rồi mới ghi. Không suy ra loại cổ phiếu hay thặng dư vốn từ nội dung chuyển khoản. Phiếu đã ghi sổ phải được đối chiếu riêng.

## 2026-12-26 - Thời điểm thu ví và thực hiện dịch vụ

Tax Hub phân biệt nạp ví và trừ phí. Kiểm tra chính sách hóa đơn theo từng dịch vụ trước khi tích hợp. Với chính sách lập khi thu, lần sử dụng chỉ kết chuyển doanh thu. Với chính sách lập lúc hoàn thành, khoản thu trước chờ tính thuế đến lần sử dụng. Dự báo TNDN tách doanh thu thực hiện khỏi cơ sở GTGT. Không đổi chính sách đang dùng hoặc tính lại chứng từ cũ.

## 2026-12-26 - Đối chiếu phát sinh máy chủ và sàn

Dữ liệu theo ngày được đọc từ từng ứng dụng bằng tài khoản chạy ứng dụng đó. Tổng ngày KiyoMC dùng giờ Việt Nam của nguồn, KiShop đổi giờ UTC của Prisma sang giờ Việt Nam. Chạy Node với --env-file=.env từ thư mục ứng dụng, truyền đường dẫn tuyệt đối tới legacy/api/scripts/export-tax-source.mjs, tên nguồn kiyomc hoặc kishop và thư mục riêng của nguồn trong KIYOVN_TAX_SOURCE_DIR. Chỉ cấp cho ERP quyền đọc snapshot.json. Chạy lại định kỳ 5 phút. Nếu lỗi đọc nguồn, giữ bản thành công gần nhất và kiểm tra thời điểm cập nhật. Dừng lịch và gỡ cấu hình thư mục khi ngừng tích hợp.

Phí thuê tháng gồm mua ngay và chuyển gói, trừ phần hoàn. Phí giờ là tổng các dòng tính phí, số dòng không đại diện cho số giờ sử dụng. Nạp ví lấy từ giao dịch nạp đã trả tiền, không cộng lại lịch sử khôi phục số dư. Đối soát sàn dùng biến động ví đã ghi và chỉ nhận phí của đơn hoàn thành khớp phần người bán. MAM dùng tiền vào có nội dung bắt đầu bằng MAM sau khi bỏ khoảng trắng đầu dòng.

## 2026-12-26 - Xem phát sinh trong Khai thuế và HTKK

Quản trị viên vào Tài chính, Thuế, Khai thuế và HTKK. Giữ Tất cả ứng dụng, chọn đủ ngày đầu và cuối rồi bấm Lọc. Tại Đối chiếu theo nguồn, chọn nguồn và loại phát sinh nếu cần. Lọc Thuê tháng sau hoàn tiền để xem tổng ròng hoặc chọn riêng mua ngay, chuyển gói và hoàn. Lọc Phí máy chủ theo giờ để xem riêng từng nguồn hoặc cả hai. Kiểm tra thời điểm cập nhật và khoản chưa rõ luồng. Chỉ số tiền cùng loại được cộng. Hai bộ lọc đối chiếu không đổi phạm vi xuất XML, ghi sổ, hóa đơn hay dữ liệu gốc.

Bộ lọc nạp ví theo kênh ngân hàng hoặc thẻ áp dụng cho cả hai ứng dụng khi chọn Tất cả nguồn. Mỗi nguồn giữ một dòng để so sánh. Tiền thanh toán đơn, tiền chuyển muộn hoàn vào ví và khoản chưa rõ luồng được tách riêng.

## 2026-12-26 - Kiểm tra phí sàn KiShop

Đối chiếu bảng quyết toán của người bán trước khi lập chứng từ phí sàn riêng. Với nguồn KiShop có loại sàn thương mại điện tử và nền tảng shop.kiyo.vn, toàn bộ số tiền vào ngân hàng không được dùng trực tiếp làm phí sàn. Kiểm tra trước khi phát hành hiển thị lý do chặn. Nháp cũ vẫn được lưu để đối chiếu. Khoản nạp ngân hàng KiShop cũ chỉ được phân vào nạp ví khi loại giao dịch, trạng thái, phương thức và chênh lệch số dư phù hợp.

## 2026-12-26 - Lệnh chuyển hộ theo sao kê

Trong Chuyển tiền nội bộ, phương thức Đối chiếu sao kê dành cho giao dịch đã nhận qua người chuyển hộ. Mỗi lệnh liên kết một đơn rút với một dòng tiền vào duy nhất theo mã tham chiếu, ngày, số tiền và tài khoản đích. Khi xác nhận ngày giờ rút và phí, sao kê nguồn trừ số tiền chuyển cùng phí. Phí được theo dõi riêng trên sổ cái. Kiểm tra riêng chứng từ và số dư trung gian trước khi xử lý kế toán. Hủy lệnh loại bỏ khoản rút bổ sung và đảo phí liên quan, giữ sao kê gốc.

Quản trị viên mở Chuyển tiền nội bộ, chọn Lập lệnh chuyển tiền rồi chọn Đối chiếu sao kê. Chọn nguồn và đích đã đăng ký, nhập số tiền thực nhận, ngày nhận, mã đơn nguồn, mã tham chiếu sao kê, người chuyển hộ và nội dung. Nhập phí thực tế nếu có và thời điểm rút tại nguồn. Kỳ phải mở và cần PIN nếu đã thiết lập. Dùng bộ lọc Đã nhận theo sao kê để xem tổng theo kết quả tìm kiếm, xem từng lệnh, in hoặc xuất danh sách. Nếu sai, hủy lệnh kèm lý do trước khi lập lại. Giữ lịch sử thay cho sửa hoặc xóa trực tiếp.

## 2026-12-30 - Số dư trên sao kê nguồn

Trong Tài chính, mở Tiền và Ngân hàng, Tài khoản ngân hàng rồi chọn Sao kê. Dòng rút nội bộ đã gồm phí. Từ lần rút được bổ sung đầu tiên, số dư tiếp tục cộng trừ theo thứ tự giao dịch. Khi tìm kiếm hoặc lọc, tổng tiền vào, ra và số dòng thay đổi theo kết quả. Số dư hiện tại vẫn tính trên toàn bộ sao kê.

## 2026-12-30 - Ghép khoản chi

Ở Hóa đơn đầu vào, khoản chi gần ngày chỉ để tra cứu. Tự ghép cần một giao dịch duy nhất, trùng tiền, mã số thuế và số hóa đơn trong nội dung hoặc tham chiếu, trong khoảng 30 ngày. Đây là tiêu chí kỹ thuật. Người có quyền vẫn có thể chọn khoản chi đã xác minh trong hộp liên kết. Chưa hỗ trợ phân bổ một phần ở hộp này. Không hồi tố liên kết cũ.

## 2026-12-30 - Mua và bán theo chứng từ

Tại đơn mua, chọn Chờ hóa đơn nếu người bán sẽ gửi sau. Không có hóa đơn chỉ hỏi lý do, có lựa chọn Chưa rõ. Xác nhận đã nhận hàng riêng trước khi tự nhập kho. Chưa có hóa đơn thì không tự ghi sổ từ cửa sổ này. Trạng thái thiếu chứng từ không tự loại chi phí TNDN. Chứng từ cũ giữ phân loại đã lập. Bật Hiển thị định khoản để xem trước.

## 2026-12-30 - Cuộn nội dung

Khi dùng chuột, di chuyển vào nội dung chính, bảng, thanh bên hoặc hộp thoại để thấy tay kéo. Cuộn bằng bàn phím, chuột và cảm ứng vẫn do trình duyệt xử lý. Khi không có canvas, ở thiết bị chỉ có cảm ứng và khi dùng màu tương phản bắt buộc, giữ giao diện cuộn của trình duyệt.

## 2026-12-30 - Điền biểu mẫu

Ô bắt buộc chọn đơn trong nhóm danh mục, đơn vị tính, tiền tệ, phòng ban, chức danh và dự án có thể tự điền khi đủ một lựa chọn hợp lệ. Bỏ qua trường đã nhập, đang tải, chỉ đọc hoặc có xử lý thay đổi riêng. Phòng ban, chức danh và dự án cần tải danh sách thành công. Không suy ra thuế, tài khoản chi, người duyệt hay trạng thái. Vẫn cần bấm lưu.

## 2026-12-30 - Tìm việc trên hai cổng

Ở ô tìm của menu bắt đầu hoặc Ctrl + K của giao diện cổ điển, nhập từ có dấu hoặc không dấu, ví dụ sao ke, rut tien, hd mua và xin nghi. Dùng phím lên xuống rồi Enter để mở. Chỉ tìm trong các mục được cung cấp cho tài khoản. Tên nhóm mới giúp tìm kiếm và không thay đổi URL.

## 2026-12-30 - Sửa dòng hàng

Trong chứng từ mua, bán và hóa đơn, xóa dòng cuối sẽ xóa số tiền tính theo dòng. Bấm Hoàn tác để khôi phục hoặc nhập lại tiền. Đơn giá có tối đa hai số thập phân, số lượng tối đa ba. Enter ở ô tiền chỉ áp dụng phép tính. Khi chưa có hóa đơn, đơn mua hiển thị tạm tính và tệp xuất ghi rõ tình trạng.

## 2026-12-30 - Nhập hóa đơn đầu vào

Trong Mua hàng, Hóa đơn đầu vào, nhập từng đợt tối đa 100 tệp XML hoặc 1.000 dòng bảng kê. Xem danh sách chưa nhập theo tên tệp hoặc số dòng trên trang tính đầu tiên. Dòng đúng có thể đã lưu. Khi nhập lại, cùng khóa nhưng khác ngày, tiền hoặc thuế sẽ được báo riêng. Đối chiếu mã số thuế bên mua với hồ sơ đơn vị khi được cung cấp. XML nhiều mức hiển thị các nhóm ngay cột Tiền hàng và Thuế. Bấm vào danh sách mức thuế để xem tiền chưa thuế, tiền thuế và phần giảm giá. Phân bổ chiết khấu chung chỉ khi có căn cứ từ tổng hợp từng nhóm. Hóa đơn ngoại tệ cần quy đổi trước.

## 30/12/2026 - Hóa đơn đầu vào đã ghi sổ

Luồng Hóa đơn đầu vào kiểm tra trạng thái khi đã có khóa ghi. Hai yêu cầu ghi sổ cùng một nguồn chỉ tạo một bút toán. Sau ghi sổ chỉ sửa ghi chú qua PATCH, giữ nguyên thanh toán, tài khoản và trạng thái khấu trừ.

## 30/12/2026 - Cảnh báo hóa đơn mua

Từ Cảnh báo, mở danh sách Hóa đơn đầu vào để đối chiếu tiền hoặc ghi sổ. Trạng thái posted thiếu khóa bút toán vẫn cần kiểm tra. Với tài sản chưa có chứng từ, chọn từng tài sản và nhập hóa đơn thật trên biểu mẫu chung. Chỉ khi lưu thành công cả hóa đơn và liên kết thì tài sản mới được tính là có chứng từ mua.

## 30/12/2026 - Phân bổ thanh toán

Quản trị viên mở Mua hàng, Hóa đơn đầu vào, Gắn NH. Chọn khoản chi VND. Số tiền gợi ý bằng số nhỏ hơn giữa phần còn lại của khoản chi và hóa đơn. Sửa số tiền nếu cần rồi lưu. Lặp lại cho các khoản khác. Chọn Gỡ và nhập lý do từ 3 ký tự để bỏ một phân bổ. Hóa đơn đã ghi sổ chỉ xem. Liên kết trực tiếp cũ cần gỡ trước khi chia. Không tự tạo phiếu chi, thay đổi số dư hoặc tự quyết khấu trừ cho khoản mới thanh toán một phần.

## 30/12/2026 - Chứng từ thanh toán cùng ngày

Hóa đơn đầu vào VND dưới ngưỡng được kiểm tra theo tổng trong ngày cùng mã số thuế người bán và pháp nhân khi có thay đổi. Khi gắn hoặc gỡ một khoản chi, xem lại cảnh báo ngay trên hóa đơn. Chữ CK và nội dung ghi chú giống số hóa đơn không tự chứng minh đã chuyển tiền. Các hóa đơn đã ghi sổ cần người phụ trách kiểm tra điều chỉnh nếu phát sinh thêm lần mua sau đó. Điều kiện thanh toán chỉ là một phần của việc xác định thuế đủ điều kiện khấu trừ.

## 30/12/2026 - Văn bản

Vào Văn bản, Tổng quan để xem hồ sơ theo quyền. Tỷ lệ có chữ ký tính theo số hợp đồng có ít nhất một bên ký, không đồng nghĩa đã đủ chữ ký. Nếu tài liệu hoặc hợp đồng chưa tải được, chọn Thử lại trước khi xuất Excel. Xem rồi chọn Xuất tóm tắt PDF để tải thông tin hồ sơ. Bản tóm tắt không thay thế bản gốc. Cảnh báo tổng hợp cho quản trị viên mở danh sách Hợp đồng để xử lý theo quyền hiện hành, không tự ký hoặc sửa trạng thái.

## 30/12/2026 - Cập nhật theo cửa hàng

Nhân viên chỉ nhận sự kiện chung và sự kiện của cửa hàng đang hoạt động được cấp quyền. Khi cấu hình cửa hàng thay đổi, trình duyệt kết nối lại để lấy quyền mới. Không phải chọn lại cửa hàng. Quyền xem tài chính không cấp quyền xem tổng hợp đồng toàn đơn vị.

## 30/12/2026 - Khởi động lại API

Máy chủ kết thúc các kết nối cập nhật dài hạn khi nhận tín hiệu dừng. Không cần đóng tất cả các tab ERP để tiến trình cũ thoát. Yêu cầu mở luồng mới trong lúc dừng nhận mã 503 để thử lại.

## 30/12/2026 - Kỳ khai thuế

Vào Tài chính, Thuế, Khai thuế và HTKK. Chọn kỳ nhanh để tải trọn tháng hoặc quý. Khi đổi ngày bằng tay, bấm Lọc. Mẫu năm lấy cả năm quyết toán. Chọn tất cả ứng dụng để chốt toàn đơn vị. Nếu trạng thái chốt chưa tải được, bấm Lọc để thử lại. Mở khóa cần có lý do. Khi dữ liệu đổi sau chốt hoặc bản cũ thiếu thông tin đối chiếu, cần kiểm tra bản đã lưu trước khi mở và chốt lại. Tệp XML phải được đối chiếu trên HTKK chính thức. Chốt trong ERP không ký, gửi hoặc nộp thuế.

## 30/12/2026 - Lọc theo nguồn

Tại Khai thuế và HTKK, phần Đối chiếu theo nguồn ghi nhớ lựa chọn trong cửa sổ đang mở. Chọn KiyoMC rồi chọn thuê tháng sau hoàn tiền hoặc phí theo giờ. Chọn KiShop để xem phí sàn, tổng đơn và phần người bán nhận. MAM tự chọn theo giờ. Chọn Tất cả loại phát sinh để bỏ bộ lọc. Đổi nguồn sẽ xóa lựa chọn loại cũ. Không lưu bộ lọc vào dữ liệu doanh nghiệp.

## 30/12/2026 - Cửa sổ trên màn hình hẹp

Trong chế độ cửa sổ, thu màn hình xuống 992 px hoặc hẹp hơn sẽ mở rộng ứng dụng vừa khung. Dùng nút Hiện danh mục ứng dụng để điều hướng. Khi kéo rộng lại, khôi phục vị trí cũ. Ứng dụng mở từ điện thoại vẫn giữ điều hướng điện thoại đến khi về màn hình chính. Đóng ứng dụng, tải lại trang hoặc đổi phiên vẫn có thể làm mất dữ liệu chưa lưu.

## 30/12/2026 - Kỳ nhanh trên tờ khai

Ô kỳ nhanh nhận biết tháng, quý hiện tại hoặc liền trước và cả năm nay từ hai ngày đang hiển thị. Ngày nhập tay vẫn phải bấm Lọc. Mở khóa chỉ áp dụng cho kỳ đã chốt và vẫn cần lý do.

## 30/12/2026 - Bổ sung hồ sơ khoản chi thiếu hóa đơn

Từ Việc cần xử lý, chọn Xử lý khoản chi, Sửa rồi Không có hóa đơn. Chọn lý do hoặc Chưa rõ, đối chiếu tên người bán, ngày và số tiền. Hồ sơ dùng lại phiếu chi đã có qua liên kết thanh toán, không tạo thêm dòng tiền. Không khấu trừ GTGT khi chưa có hóa đơn. Việc thiếu hóa đơn tự nó chưa xác nhận loại chi phí TNDN. Phải có lựa chọn loại chi phí riêng và hồ sơ căn cứ phù hợp.

## 30/12/2026 - Đối chiếu khoản chi nước ngoài

Trong Xử lý chi nước ngoài và Thuế nhà thầu, kiểm tra người nhận, quốc gia theo hồ sơ, loại dịch vụ, nghĩa vụ GTGT và giá đã gồm thuế hay chưa. Các lựa chọn thuế không tự điền từ tên Apple, Google hoặc hãng khác. Có thể dùng mã thanh toán ở Mã tham chiếu khi chưa có số Invoice. Dữ liệu này phục vụ hồ sơ tính thuế nội bộ. Cần xác minh tình trạng đăng ký thuế của đúng nhà cung cấp và nội dung dịch vụ trước khi chọn cách xử lý. Việc thiếu hóa đơn không tự chứng minh được miễn thuế nhà thầu.

## 2026-12-31 | Cổ phần nhân viên
Admin gửi từ Vốn góp cổ đông, thẻ Chia cổ phần. Nhân viên nhận thông báo và phản hồi một lần tại /employee/equity. Hồ sơ đề nghị độc lập với sổ cổ đông và bút toán. Admin xem trạng thái và thời điểm phản hồi.

## 2026-12-31 | Yêu cầu cập nhật hồ sơ
Hiển thị toàn bộ yêu cầu đang chờ cả khi mới kích hoạt, trên web cổ điển và Web OS. Đặt lại chỉ làm trống ô trên biểu mẫu trả lời. Đóng cửa sổ không hoàn thành yêu cầu. Các mục do quản trị viên quản lý, danh sách riêng và bảo mật chỉ yêu cầu kiểm tra, không nhập mật khẩu hoặc mã xác thực.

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
