# NHẬT KÝ THAY ĐỔI DỰ ÁN (CHANGELOG_AI.MD)

Tài liệu này ghi lại toàn bộ lịch sử các tác vụ chỉnh sửa, sửa lỗi và nâng cấp được thực hiện trên dự án bởi AI Coding Assistant.

---

## [2026-12-08] - Cải tổ toàn diện phân hệ Kế toán & Tài chính (`legacy/web`, `legacy/api`)

- **Kiến trúc & Bảo mật (Stage 1A–1B, commits `0a24dcd`, `62ea44e`)**:
  - `legacy/api/crypto.mjs`: Fail-closed AES-256-GCM decrypt (không trả plaintext cũ khi giải mã lỗi); `legacy/api/db.mjs`: bổ sung `ON DELETE RESTRICT` + trigger bảo vệ bảng `users` khỏi cascade xóa dữ liệu doanh nghiệp.
  - `legacy/api/taxHub.mjs`: Siết phân tách `sourceApp` trên Tax Hub (`403` cross-app); `legacy/api/index.mjs` + `AdminPermissionsModule.tsx` + `delegatedAccess.ts`: triển khai 8 quyền chi tiết Tài chính (`approve`, `pay`, `post`, `reverse`, `closePeriod`, `reopenPeriod`, `issueInvoice`, `fileTax`), tách quyền lập/duyệt phiếu thu chi (Cash SoD), bỏ stub chữ ký số `CA-2026`.
  - Khóa kỳ kế toán đồng bộ (`requireOpenLedgerPeriod`) trên khấu hao, lương, chuyển tiền nội bộ; bổ sung `POST /finance/general-ledger/reopen` và `/entries/:key/reverse`; hoàn thiện kết chuyển & bảng lương `TT132`; chặn bypass tuyến không tiền tố `/admin` ở `App.tsx`; thêm scope nhạy cảm trong `dataService.ts`; xuất PDF Unicode Type3 138 glyph tiếng Việt thật trong `fileExporter.ts`.
- **Thuế, Ngân hàng & Chứng từ (Stage 2, commit `b3a2bba`)**:
  - `taxPolicyEngine.mjs`, `tradeRules.mjs`, `taxHub.mjs`: Thực thi `bankProofVerified` và cộng dồn thanh toán tiền mặt cùng NCC trong ngày theo Điều 26 NĐ 181/2025 (`SAME_DAY_AGGREGATE_OVER_THRESHOLD`); sửa XML HTKK `01_GTGT` (`<soThueGTGTDuocGiam2PhanTram>`) và `05_KK_TNCN` (`[21]..[34]`); giữ trạng thái chưa khớp SePay (`paymentStatus !== 'paid'`); mở rộng `PATCH`/`DELETE` cho `/finance/bank-accounts/:id` và `/finance/documents/:id`; sửa `bankStatementImport.ts` (lỗi cột 0) và múi giờ VN (`todayInVietnam`).
- **Tái cấu trúc 12 phân hệ, Danh mục dùng chung & Thương mại (Stage 3, commit `9b6b1ea`)**:
  - `legacy/web/src/data/menuData.tsx` + `GenericModulePage.tsx`: Gom **88** mục menu tài chính cũ thành **12** phân hệ / **54** mục hợp nhất (`Tổng quan`, `Tiền và Ngân hàng`, `Mua hàng`, `Bán hàng`, `Hóa đơn`, `Kho hàng`, `Tiền lương`, `Tài sản và Chi phí`, `Thuế`, `Kế toán tổng hợp`, `Báo cáo`, `Thiết lập`) kèm **39** `<Navigate>` giữ tương thích ngược mọi URL cũ và hợp nhất `FinanceIntegrationsHub`.
  - `legacy/web/src/modules/finance/FinanceMasterSelects.tsx`: Tạo bộ danh mục dùng chung (`BankAccountSelect`, `InventoryItemSelect`, `DepartmentSelect`, `CoaAccountSelect`) dùng UUID chuẩn + nút `+` thêm nhanh không mất dữ liệu form đang nhập; gắn vào `DocumentLinesEditor.tsx`, `CashTransactionsModule.tsx`, `BudgetModule.tsx`, `SalesModule.tsx`, `PurchasingModule.tsx`.
  - Hoàn thiện CRUD/Hủy/GL/COGS/chi phí mua hàng `1562`/hóa đơn điện tử nháp ở `SalesModule.tsx`, `PurchasingModule.tsx`, `BankAccountsModule.tsx`, `tradeAdjustments.ts`.
- **Đồng bộ Sổ Cái, BCTC, Giá thành, Lương, Kho & Ổn định E2E (Stage 4–5, commit `b467892` + Stage 5)**:
  - `legacy/api/index.mjs`, `costingRules.mjs`: Thêm `GET /finance/costing/gl-summary`, `POST /finance/costing/:key/ledger-entry` (hỗ trợ cả `TT133` trực tiếp `154 -> 155/632` và `TT132` `1524 -> 1526/91121`), `POST /finance/prepaid-expenses/:key/amortize` (`242 -> 6422/6427`), `POST /finance/equity/:key/ledger-entry` (`4111/421/3388`); thêm UI kết nối ở `PrepaidExpensesModule.tsx`, `EquityModule.tsx`, `CostingRunsModule.tsx`, `CostingModule.tsx`.
  - `financialStatementsRules.mts`, `FinancialStatementsPanel.tsx`, `BudgetModule.tsx`: Bù trừ công nợ `131`/`331` theo từng đối tác không bù trừ chéo, trừ dự phòng `229`, đối chiếu `113` & số kỳ trước trên `B01-DN`/`B02-DN`/`B03-DN`; tổng hợp `actualSpent` thật ở `BudgetModule.tsx`.
  - `PayrollModule.tsx`, `payrollExports.ts`, `LoansModule.tsx`, `InventoryModule.tsx`, `DigitalSignatureModule.tsx`, `TaxModule.tsx`: Thêm KPCĐ 2% (`3382`), thuế TNCN (`3335`), chi lương trực tiếp ở bảng chính, giữ tab trạng thái ở Khoản vay, xuất XLSX/ICS thay stub chết ở Thuế.
  - `AuthContext.tsx` & `dataService.ts`: Sửa race condition ghi đè token cũ trong `validateStoredSession` khi chuyển tài khoản nhanh và chặn gọi `employee_my_profile` khi chưa đăng nhập trên trang công khai.
- **Hợp nhất Hóa đơn điện tử & Hóa đơn nháp, Phát hành hàng loạt & Bộ lọc ứng dụng (`kiyomc` / `kishop`) (`7cd6fcd` + follow-up)**:
  - **Một màn hình `Danh sách hóa đơn` duy nhất chuẩn MISA** (`menuData.tsx`, `EInvoiceModule.tsx`, `GenericModulePage.tsx`, `AccountingProcessFlow.tsx`): Loại bỏ menu và tab trùng lặp `Hóa đơn nháp` (`/e-invoice/drafts`), `Nhà cung cấp` và `Báo cáo` khỏi thanh chuyển trang của `EInvoiceModule` (giữ `<Navigate>` từ `/finance/e-invoice/drafts` -> `/admin/finance/e-invoice/list?status=draft` và nút mở nhanh sang Tích hợp/Báo cáo); gộp toàn bộ lọc `Tất cả`, `Đã phát hành`, `Chờ phát hành / Nháp`, `Nháp không xuất` ngay trên `Danh sách hóa đơn` cùng nút `Phát hành nhanh (50 nháp)` và xóa nháp nội bộ trực tiếp.
  - `legacy/api/taxHub.mjs` + `legacy/api/auditLabels.mjs`: Sắp xếp ưu tiên hóa đơn đã phát hành / chờ CQT / điều chỉnh / thay thế lên trước nháp khi xem `Tất cả`, hỗ trợ `legalStatus=issued_all`, lọc `appCode` xuyên suốt HĐĐT / đồng bộ sổ cái (`POST /tax-hub/ledger/sync`) / HTKK XML (`01_GTGT`, `01_CNKD_TMDT`); bổ sung `POST /tax-hub/einvoices/batch-issue` (tối đa 100 dòng/lượt) và `POST /tax-hub/einvoices/batch-sync`.
  - `legacy/web/src/api/endpoints.ts`, `EInvoiceModule.tsx`, `SePayEInvoicePanel.tsx`, `TaxDynamicPanels.tsx`: Chọn nhiều dòng (`rowSelection`), `Phát hành đã chọn`, `Phát hành nhanh (50 nháp)`, `Cập nhật CQT hàng loạt` và bộ lọc `kiyomc` / `kishop` đồng bộ trên HĐĐT, Kê khai & HTKK XML.
- **Kết quả xác minh**:
  - Backend: `legacy/api` `npm test` đạt **477/477** ca test (0 lỗi, 24.06s).
  - Frontend: `npx tsc --noEmit` (**0 lỗi**), `npm test` đạt **262/262** ca test (5.22s), `vite build` (**5,352** modules, 6.46s).
  - Chrome E2E cô lập (`phase2-browser-e2e.mjs --mode=all`): **245/245** Admin, **24/24** Employee, **4/4** Public, **6/6** luồng tương tác (`flow3_eInvoicePagination225` + 5 luồng còn lại), **9/9** viewport responsive, **0** `phase2Gaps`. Chi tiết xem [FINANCE_REFACTOR_REPORT.md](../FINANCE_REFACTOR_REPORT.md).

---

## [2026-10-29] - Cấu hình mail server trong web cũ

- Chỉ sửa trong `legacy/`: giữ mật khẩu SMTP ở máy chủ, mã hóa bằng AES-GCM, không trả lại bí mật từ API sau khi đọc hoặc lưu cấu hình. Cả hai màn cấu hình SMTP cho phép thay đổi các trường còn lại mà không cần nhập lại mật khẩu đã lưu; mật khẩu mới chỉ bắt buộc khi chưa cấu hình.
- Thêm kiểm tra API cho mật khẩu mã hóa, lưu/đọc và cập nhật khi mật khẩu để trống, dữ liệu lỗi không ghi đè cấu hình hợp lệ, quyền Admin và lỗi kết nối gửi thử. E2E trình duyệt xác minh lưu, tải lại, thay cấu hình, không lộ mật khẩu và hiển thị lỗi SMTP không hoạt động.
- Checklist ID 67 được ghi nhận 1/1 cho chức năng cấu hình; mức sàn tăng từ 98/982 lên 99/982 (10.1%), còn 883 mục chưa được đối chiếu đồng nhất. Chưa xác nhận gửi thành công bằng máy chủ SMTP thật và chưa thể chốt ngày hoàn tất toàn web.
- Kiểm tra đạt: API 121/121, web/domain 149/149, PostgreSQL smoke 84 checkpoint, E2E cấu hình mail, typecheck, API syntax và production build. Bundle JavaScript 5,058.51 kB; còn cảnh báo chunk trên 500 kB.

---

## [2026-10-29] - Quản lý tài khoản và hồ sơ nhân viên trong web cũ

- Chỉ sửa trong `legacy/`: mở rộng form tạo/sửa tài khoản theo hồ sơ nhân viên hiện có, gồm mã, họ tên, ảnh, ngày sinh, giới tính, địa chỉ, điện thoại/email cá nhân, phòng ban, vị trí, quản lý, chức danh, trạng thái lao động, ngày thử việc/chính thức và thông tin công ty. Hồ sơ được tải đầy đủ trước khi sửa; Hủy bỏ bản nháp; Lưu và Lưu và phân quyền đều ghi qua API, thao tác sau mở hồ sơ tài khoản đã lưu.
- Nối các trường vào API hồ sơ nhân viên hiện có; kiểm tra định dạng ngày/email; cập nhật trạng thái nghỉ việc đồng thời khóa đăng nhập. Vai trò ADMIN/USER được lưu theo kiểm tra máy chủ hiện có; MFA vẫn được nêu đúng là chưa có bộ thực thi máy chủ.
- Thêm kiểm tra trình duyệt với SQLite tạm: 25 trường/actions, tạo/sửa, tải ảnh, Hủy, tải lại và xác nhận dữ liệu máy chủ; bổ sung test API cho lỗi xác thực, bảo toàn hồ sơ khi cập nhật không hợp lệ và thu hồi đăng nhập khi nghỉ việc.
- Checklist IDs 20–44 được ghi nhận 25/25 (100% nhóm này); mức sàn tăng từ 73/982 lên 98/982 (10.0%), còn 884 mục chưa được đối chiếu đồng nhất. Chưa thể chốt ngày hoàn thành toàn web cũ.
- Kiểm tra đạt: API 120/120, web/domain 149/149, PostgreSQL smoke 84 checkpoint, E2E hồ sơ tài khoản, typecheck, API syntax và production build. Bundle JavaScript 5,058.30 kB; còn cảnh báo chunk trên 500 kB.

---

## [2026-10-29] - Kiểm tra hồ sơ doanh nghiệp trên web cũ

- Chỉ sửa trong `legacy/`: chuyển `aria-label`, `id` và `name` của trường ngày đến DatePicker; hỗ trợ mở bằng bàn phím và đóng bằng Escape để nhãn truy cập được trong hồ sơ công ty.
- Thêm E2E trình duyệt với SQLite riêng: đăng nhập Admin, nhập 17 trường hồ sơ, lưu, xác nhận dữ liệu máy chủ và tải lại trang; không có lỗi JavaScript hoặc API hồ sơ.
- Đánh dấu 19/19 mục hồ sơ doanh nghiệp (checklist IDs 1–19). Mức sàn tăng từ 54/982 lên 73/982 (7.4%); còn 909 mục chưa được đối chiếu đồng nhất, chưa thể ước lượng ngày hoàn tất toàn web cũ.
- Kiểm tra đạt: API 120/120, web/domain 149/149, PostgreSQL smoke 84 checkpoint, E2E hồ sơ doanh nghiệp, typecheck, API syntax và production build. Bundle JavaScript 5,051.66 kB; còn cảnh báo chunk trên 500 kB.

---

## [2026-10-29] - Sơ đồ kho và bố trí vị trí trong web cũ

- Chỉ cập nhật trong `legacy/`: thêm màn Sơ đồ kho vào module Kho hiện tại và menu sẵn có; cho phép cấu hình vị trí theo kho, khu, kệ/ngăn, sức chứa SKU, thứ tự lấy hàng và trạng thái. Vị trí đã gán không bị xóa; mã đang được SKU sử dụng không thể đổi.
- Gán vị trí SKU theo từng kho từ danh mục mặt hàng. Bản đồ hiển thị sức chứa, số SKU/tồn thật, mặt hàng chưa gán và đề xuất bố trí theo giao dịch xuất, giao hàng, lắp ráp, tháo dỡ và kiểm kê giảm trong 365 ngày. Đề xuất không tự sửa dữ liệu; người dùng xác nhận gán qua form mặt hàng. Nối sang biểu đồ luân chuyển đã có.
- Bảo vệ API bằng quyền Admin, kiểm tra kho cấu hình, mã vị trí trùng, sức chứa đầu vào, trạng thái và assignment. Thêm test đơn vị quy tắc bố trí, API SQLite/PostgreSQL và E2E trình duyệt.
- Kiểm tra đạt: API 120/120, web/domain 149/149, PostgreSQL smoke 84 checkpoint, E2E sơ đồ kho, typecheck, production build và `git diff --check`. Build JavaScript 5,051.32 kB, còn cảnh báo chunk trên 500 kB.
- Đánh dấu 3/3 mục sơ đồ kho trong checklist IDs 694–696. Tổng mức sàn đã xác minh 54/982 (5.5%); 928 mục vẫn chưa được đối chiếu đồng nhất nên chưa thể ước lượng ngày hoàn tất toàn web cũ.

## [2026-10-29] - Người liên quan và báo cáo AMIS Công việc

- Tạo nhiệm vụ cho phép chọn tối đa 50 người liên quan đang hoạt động; API chuẩn hóa định danh, chống lặp, lưu trong transaction và trả người liên quan trong danh sách/chi tiết.
- Người liên quan xem được nhiệm vụ chung, có thể trao đổi và gửi báo cáo; quyền cập nhật tiến độ vẫn thuộc người thực hiện hoặc Quản trị viên. Tài khoản trùng người thực hiện, nghỉ việc hoặc không hợp lệ bị từ chối.
- Báo cáo “Theo người liên quan” đếm nhiệm vụ, tỷ trọng và tiến độ trung bình từ dữ liệu máy chủ; có xuất XLSX. Giữ nguyên ma trận, danh sách và các loại báo cáo khác.
- Kiểm tra: SQLite API 120/120, web/domain 146/146, PostgreSQL 83 checkpoint, typecheck, production build và E2E nhiệm vụ trên trình duyệt đạt. Build JavaScript 5,035.57 kB và còn cảnh báo chunk trên 500 kB.
- Mốc checklist tăng từ 50/982 lên 51/982 (5.2% mức sàn đã xác minh); 931 mục chưa được đối chiếu đồng nhất. Chưa có cơ sở chốt ngày xong toàn bộ web cũ.

## [2026-10-28] - Trung tâm báo cáo công việc và kiểm tra luồng quy trình

- TasksModule: thêm màn Báo cáo theo trạng thái, người thực hiện, dự án/đơn vị và tháng tạo; hiển thị tỷ trọng và tiến độ trung bình từ danh sách đã lọc; xuất XLSX từ đúng dữ liệu trên màn và báo rõ khi chỉ tải được cache cục bộ. Giữ danh sách, ma trận Eisenhower và các thao tác nhiệm vụ hiện có.
- Bổ sung hai loại lọc bằng định danh máy chủ: nhiệm vụ giao cho tài khoản hiện tại và nhiệm vụ do tài khoản hiện tại tạo; E2E phân biệt người giao việc với người được giao. Danh sách task trả creator ID trong phạm vi quyền xem đã có.
- API lưu lịch sử hạn trong cùng transaction cập nhật task; chỉ ngày mới muộn hơn ngày cũ mới tính là lùi hạn. Báo cáo liệt kê task, số lần lùi, ngày cũ/mới, người đổi và thời điểm; thêm kiểm thử SQLite và PostgreSQL.
- Thêm quy tắc tổng hợp có kiểm tra ngày tạo không hợp lệ, trường phân loại thiếu và tập dữ liệu rỗng; bổ sung test tổng hợp và xuất dữ liệu.
- E2E trên SQLite tạm xác minh số đếm, tiến độ trung bình, nhóm chưa có dự án, báo cáo tháng và tải XLSX. Mở rộng E2E AMIS Quy trình kiểm tra cả yêu cầu bổ sung/gửi lại/phê duyệt lẫn từ chối có lý do.
- Kiểm tra: API 119/119, web/domain 145/145, typecheck, production build, E2E nhiệm vụ/quy trình và PostgreSQL smoke 80 checkpoint đạt. Bundle 5,034.19 kB; còn cảnh báo chunk trên 500 kB.
- Giới hạn: đã xác minh 8 mục báo cáo công việc (IDs 366, 383, 384, 388, 389, 390, 391, 394) và một luồng quy trình (ID 982); báo cáo cộng tác viên, thời lượng, năng lực nguồn lực, Gantt, hoạt động dự án, chia sẻ/dashboard và phần lớn các mục khác của 29 ứng dụng vẫn chưa được nghiệm thu. Mốc sàn cập nhật 50/982 (5.1%), không phải tỷ lệ hoàn thành toàn web.

## [2026-10-28] - Quản trị thông báo hệ thống trong web cũ

- Chuyển danh sách/thao tác broadcast khỏi cache trình duyệt sang API và bảng riêng trong SQLite/PostgreSQL; lưu tập người nhận thực từ user đang hoạt động, sender, kênh, trạng thái từng kênh và lượt đọc.
- In-app được tạo cho đúng người nhận. Sửa bản tin cập nhật thông báo trong ứng dụng đã phát, phát lại dùng snapshot người nhận đã lưu, xóa lịch sử không xóa tin đã tới hộp thư.
- Email được gửi theo từng người và lưu trạng thái SMTP vào outbound mail log; API/UI báo gửi một phần hoặc thất bại khi có lỗi. Thống kê đọc chỉ dùng notification In-app thật. SMS báo chưa có nhà cung cấp.
- Giữ bản ghi từ cache/local collection cũ ở chế độ chỉ xem, đánh dấu chưa xác minh và loại khỏi thống kê cho tới khi có căn cứ xác nhận.
- Kiểm tra: API 119/119, web/domain 143/143, E2E trình duyệt giữ và khóa bản ghi cũ + phát/đọc/phát lại/xóa, TypeScript, production build và PostgreSQL smoke 72 checkpoint đạt. Build còn cảnh báo chunk JavaScript khoảng 5.03 MB.
- Giới hạn: SMTP trả tiếp nhận không chứng minh thư đã vào inbox; SMS chưa tích hợp; toàn bộ 982 mục trong video/checklist vẫn chưa được nghiệm thu.
- Mở rộng kiểm tra `api/tests/workflow-browser.mjs` cho nhánh từ chối: người duyệt nhập lý do, lịch sử ghi actor/quyết định, người gửi thấy hồ sơ đã kết thúc sau khi tải lại. Checklist ID 982 được đánh dấu 1/1 đã xác minh; các màn và cấu hình Workflow khác vẫn còn trong phạm vi cần đối chiếu.

## [2026-10-26, tiếp tục] - Tệp gốc, quản trị, hồ sơ công ty và đánh giá

- DocumentsModule/DocumentArchivesModule: CRUD từng bản ghi, tệp gốc thật, metadata/hash từ máy chủ, số văn thư theo sổ/năm chống trùng, chuyển xử lý/hoàn tất có lịch sử, XLSX/PDF/clipboard thật. Word upload/download vào kho máy chủ, lưu chờ callback; IndexedDB chờ commit và truyền lỗi lên editor, chặn save đồng thời. Giữ Canvas.
- RewardsModule: người nhận thật; chờ duyệt → duyệt nội bộ → trao, metadata actor/time từ server; snapshot người nhận không đổi sau phê duyệt; chặn sửa/xóa quyết định đã duyệt; báo cáo thật, không tự xác nhận CA/eNPS.
- AdminUsersModule + backend: phân trang đầy đủ, profile/role/status/activation/password qua API, không giả MFA. Chốt giao dịch theo trạng thái mới, chống phục hồi mật khẩu/khóa cũ khi cập nhật đồng thời, bảo vệ Admin cuối và hồ sơ nghiệp vụ khi xóa tài khoản.
- AdminBackupModule + `api/backups.mjs`, `db.backupTo`: SQLite snapshot thực + ZIP kho file/manifest/checksum, quyền Admin, xác minh trước khi tải, chặn tệp bị đổi. Giữ các mục khôi phục/lịch ở trạng thái chưa hỗ trợ rõ ràng; PostgreSQL chưa có cơ chế dump, không tạo metadata giả. ZIP đã tạo/tải qua UI và kiểm tra CRC/SHA/manifest.
- `api/document-files.mjs`, contract sync/API/UI: OOXML DOCX có Unicode, dữ liệu thật thay người ký/địa chỉ cố định; giữ bytes trước cập nhật, không ghi đè Word hợp lệ lúc khởi động. Không tự gán đối tác không xác định cho user đầu tiên. Tải Word qua kho file, giữ xuất TXT theo mẫu. Dừng tự seed demo khi khởi động bình thường, giữ dữ liệu cũ.
- SystemSettingsModule + `/system/company-profile`: các trường tên/pháp nhân/đăng ký/đại diện/liên hệ, website/tên miền, tùy chọn múi giờ/tiền tệ và ngân hàng mặc định lưu máy chủ có revision. Dùng profile khi sinh hợp đồng. SMTP dùng API cấu hình hiện tại, không giả kết nối; PDF/thời gian phản hồi lấy từ dữ liệu thật. Không tự đổi DNS/NTP hoặc quy đổi sổ quỹ.
- PerformanceReviewModule: nhân viên/người đánh giá thật; không điền điểm/tiền/nhận xét mặc định. Điểm 0 và điểm thiếu phân biệt; tổng/xếp loại tính server, ba trụ cột có bounds; CRUD phiếu chờ duyệt, khóa kết quả sau chốt, actor/history và báo cáo thật. Thưởng là đề xuất, chưa chuyển payroll hoặc tạo chứng từ chi.
- HTTP error handler không trả stack; nhận đúng lỗi 4xx của backup manager và xử lý download bị ngắt sau khi đã gửi headers.
- Kiểm tra mốc mới: 75 API + 38 web/domain đạt, 15 workflow PostgreSQL thật đạt, TypeScript/build đạt; bundle còn lớn. Ghi bằng chứng `*-latest.txt`, screenshot và tiến độ; chưa nghiệm thu toàn bộ video/txt, tất cả route/nút mới hoặc nhà cung cấp bên ngoài.

## [2026-10-26] - Luồng nghiệp vụ thật, xác thực và kiểm thử hai database

- Giữ React/custom UI, Node HTTP, service/collections, schema hiện tại và Canvas. Không sửa lại các thay đổi KTable/smart-table hoặc dự án Rust có sẵn trước task.
- FormStore/custom-ui: áp dụng rules/validation, initial values, reset, submit từ footer Modal, hiển thị lỗi trường và trạng thái ARIA. Khắc phục các biểu mẫu trước đây gửi dữ liệu trống hoặc không submit được.
- ContractsModule + API: cắt vòng lặp GET→ghi collection→GET; lỗi lưu không báo thành công; xóa qua API; duy trì mã hóa PII khi sửa và giải mã đúng khi tạo nội dung đồng bộ.
- RecruitmentModule, OnboardingModule, EmployeeHistoryModule + API: ứng viên/CV/pipeline, checklist/đánh giá/điều kiện nghiệm thu, lịch sử nhân viên CRUD/export lưu thật; metadata danh tính/actor và validation máy chủ. Chưa có cổng tuyển công khai, AI tuyển dụng hoặc tự cấp tài khoản/thiết bị.
- Toàn bộ 11 module attendance, EmployeeLeaves/Overtime/Timesheet và dataService: thao tác từng bản ghi chờ API; lịch/matrix theo dữ liệu thật; phê duyệt, ca/đổi ca, đối soát/khóa, giải trình và xuất file thật. Check-in/out do máy chủ ghi giờ/danh tính. Nâng dữ liệu mirror một lần sang scope chuẩn và giữ nguồn cũ. Sổ phép/công điều chỉnh còn thủ công; chưa gắn nhà cung cấp IoT/FaceID hay tự trả lương.
- BankAccountsModule/InternalTransferModule + API: ghi hai vế/phí/audit trong transaction, chống chi quá số dư và lệnh trùng, hủy đảo toàn bộ vế; giữ lịch sử cũ. Đây là sổ quỹ nội bộ; không giả nhận đã chuyển tiền tại ngân hàng.
- AdminSessionsModule, Login/AuthContext, AdminSystemModule + API: phiên sid thật có thu hồi/logout bền vững; kiểm tra credential Google RS256/claims; GIS thật; cấu hình Google máy chủ và kiểm tra kết nối thật; chặn bật chế độ Google bắt buộc trước khi Admin đăng nhập Google xác minh cùng cấu hình. Không dùng Client Secret trong trình duyệt.
- API async normalization/transaction bảo vệ cập nhật đồng thời và lịch sử; sửa JSON text casting PostgreSQL và ON CONFLICT của Canvas operations/snapshots, chống retry tạo revision trùng.
- Kiểm tra: 41 API + 20 web/domain đạt; build/typecheck đạt; tám luồng PostgreSQL thật đạt trong database tạm riêng rồi xóa; 246 route production không lỗi JavaScript/trang trắng, blank Form không gửi POST. Bằng chứng `outputs/legacy-progress-2026-10-26/`. Test bổ sung dùng Node runner, TypeScript, pdf-lib, Puppeteer và pg đã có, không thêm dependency.
- Chưa hoàn thành 29 ứng dụng/mọi bullet trong video/txt. Các tác vụ con đã chạm hạn mức sử dụng khi chuyển sang đính kèm văn thư; phần đó chưa được triển khai. Báo cáo tiến độ nêu rõ phần còn lại, không tuyên bố parity100%.

## [2026-10-25] - Sửa nền tảng web legacy và bổ sung kiểm thử hồi quy

- Task: bắt đầu hoàn thiện tính năng theo yêu cầu video/txt, giữ kiến trúc, UI và module hiện có. Toàn bộ phạm vi chưa hoàn thành; xem `IMPLEMENTATION_PROGRESS.md`.
- `api/db.mjs`, `api/index.mjs`: thay 12 transaction thủ công bằng helper hiện có; cô lập transaction SQLite khỏi yêu cầu đồng thời; chờ insert collection/checklist/chứng từ; kiểm tra và tính lại số tiền ngân sách ở API. Không đổi schema.
- `web/src/utils/fileExporter.ts`: PDF nhiều trang, xuống dòng, bỏ khẳng định chữ ký không được xác minh; thêm XLSX OpenXML bằng ZIP helper hiện có.
- `web/src/modules/finance/BudgetModule.tsx`: xuất XLSX dữ liệu thực, dùng collection cho biểu đồ/kế hoạch, kiểm tra số tiền và hiển thị lỗi tải.
- `web/src/modules/employee/EmployeePayslipModule.tsx`, `web/src/services/dataService.ts`: xuất dữ liệu phiếu lương, xác nhận đúng key qua PATCH, chỉ cập nhật sau khi lưu, không tự đánh dấu phiếu có key 2/3 là đã ký.
- `web/src/utils/twoFactorAuth.ts`: chặn khóa rỗng được chấp nhận với mã 000000; sửa BufferSource cho Web Crypto.
- `web/src/custom-ui/index.tsx`, `web/src/api/endpoints.ts`, các module AdminSessions, LeaveRequests, Overtime, EmployeeFullEdit, EmployeeHistory, Recruitment, Rewards: sửa biến/kiểu chưa khớp; bỏ thông tin cá nhân tự dựng trong đơn nghỉ phép; phiên đăng nhập tải lại dữ liệu collection.
- Bổ sung `api/tests/database.test.mjs`, `api/tests/api-smoke.test.mjs`, `api/tests/browser-routes.mjs`, `web/tests/export-and-auth.test.mjs`, `web/tests/payslip.test.mjs`.
- Dependency: tái sử dụng TypeScript, pdf-lib, Puppeteer, Node test runner và các API hiện có; không thêm framework. Chưa kiểm thử PostgreSQL thực tế hoặc tích hợp CA/ngân hàng/thuế/bảo hiểm.


## [2026-08-31] - Loại Bỏ Văn Bản Gợi Ý (VD: ...) Rườm Rà Trong Các Khung Nhập Liệu

### 1. Mục Tiêu Task
- Loại bỏ toàn bộ các chuỗi placeholder dài dòng như `(VD: Công nghệ thông tin, Quản trị kinh doanh...)`, `(VD: Đại học Bách Khoa...)`, `(VD: Cục Cảnh sát QLHC...)` trong các ô nhập liệu: Chuyên ngành, Nơi đào tạo, Khoa, Nơi cấp giấy tờ, Nơi cấp hộ chiếu.
- Giữ giao diện khung nhập liệu hoàn toàn sạch sẽ, thoáng đãng, đồng bộ với toàn bộ các ô nhập liệu khác trong hệ thống.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/modules/employee/EmployeeProfileWizard.tsx`**: Xóa bỏ thuộc tính placeholder ở các ô Chuyên ngành, Nơi đào tạo, Khoa, Nơi cấp giấy tờ, Nơi cấp hộ chiếu.
2. **`src/modules/hr/EmployeeFullEditModule.tsx`**: Xóa bỏ thuộc tính placeholder ở các ô Chuyên ngành, Nơi đào tạo, Khoa, Nơi cấp giấy tờ, Nơi cấp hộ chiếu.

---

## [2026-08-31] - Chuẩn Hóa Tỉ Lệ Khung Quét CCCD Chuẩn Quốc Tế Trên Điện Thoại, Máy Tính & Link QR

### 1. Mục Tiêu Task
- Khắc phục tình trạng khung ngắm quét thẻ Căn cước công dân (CCCD) bị méo, méo tỉ lệ, bị cắt xén hình ảnh trên điện thoại, máy tính và trang quét qua link QR (`IdentityVerificationPage.tsx` & `EmployeeProfileWizard.tsx`).
- **Các điểm đã hoàn thành**:
  1. Loại bỏ kích thước cố định (`height: 240px`), áp dụng tỉ lệ chuẩn quốc tế ISO/IEC 7810 ID-1 của thẻ CCCD (`aspectRatio: '85.6 / 54'`) cho `CardScanningViewfinder.tsx`, đảm bảo co giãn responsive hoàn hảo trên mọi kích thước màn hình điện thoại và máy tính.
  2. Bổ sung 4 góc ngắm căn cước chuyên nghiệp (corner focus brackets) màu `#2DD4BF` và viền định hướng nét đứt giúp người dùng căn chỉnh thẻ chính xác.
  3. Chuẩn hóa độ phân giải chụp ảnh thẻ sang `1024x646` theo đúng tỉ lệ vàng 85.6/54, giúp ảnh trích xuất OCR và quét QR sắc nét, không bị kéo dãn.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/modules/ekyc/components/CardScanningViewfinder.tsx`**: Đặt `aspectRatio: '85.6 / 54'`, responsive 100% chiều ngang, thêm corner markers.
2. **`src/modules/employee/IdentityVerificationPage.tsx`**: Chuẩn hóa độ phân giải chụp frame mặt trước và mặt sau sang 1024x646.
3. **`src/modules/employee/EmployeeProfileWizard.tsx`**: Chuẩn hóa độ phân giải chụp frame mặt trước và mặt sau sang 1024x646.

---

## [2026-08-31] - Chuyển 'Chuyên Ngành', 'Nơi Đào Tạo' & 'Khoa' Sang Ô Nhập Tay (Input)

### 1. Mục Tiêu Task
- Chuyển đổi các trường "Chuyên ngành" (`major`), "Nơi đào tạo" (`trainingPlace`) và "Khoa" (`faculty`) từ danh sách thả (`<Select />`) sang ô văn bản tự do (`<Input />`) trên toàn hệ thống (`/employee/home` và màn hình quản lý hồ sơ nhân sự Admin).
- Người dùng có thể tự do nhập tên trường đại học/cao đẳng, khoa chuyên ngành thực tế mà không bị giới hạn bởi danh sách mẫu tĩnh.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/modules/employee/EmployeeProfileWizard.tsx`**: Đổi các ô Chuyên ngành, Nơi đào tạo và Khoa sang `<Input />` tự nhập kèm placeholder hướng dẫn.
2. **`src/modules/hr/EmployeeFullEditModule.tsx`**: Đổi các ô Chuyên ngành, Nơi đào tạo và Khoa sang `<Input />` tự nhập.

---

## [2026-08-31] - Chuyển 'Nơi Cấp Giấy Tờ' & 'Nơi Cấp Hộ Chiếu' Sang Ô Nhập Tay (Input)

### 1. Mục Tiêu Task
- Chuyển đổi các ô "Nơi cấp giấy tờ" (`docIssuePlace`) và "Nơi cấp hộ chiếu" (`passportIssuePlace`) từ danh sách chọn thả (`<Select />`) sang ô văn bản tự nhập (`<Input />`) trên toàn bộ hệ thống (`/employee/home`, hồ sơ nhân sự Admin, v.v.).
- Cho phép người dùng linh hoạt nhập mọi cơ quan cấp giấy tờ (VD: `Bộ Công an`, `Cục Cảnh sát Quản lý hành chính về trật tự xã hội`, `Cục Quản lý Xuất nhập cảnh`, `Công an Tỉnh...`) mà không bị bó hẹp trong menu cố định.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/modules/employee/EmployeeProfileWizard.tsx`**: Đổi các ô Nơi cấp giấy tờ và Nơi cấp hộ chiếu sang `<Input />` tự nhập kèm placeholder hướng dẫn.
2. **`src/modules/hr/EmployeeFullEditModule.tsx`**: Đổi các ô Nơi cấp giấy tờ và Nơi cấp hộ chiếu sang `<Input />` tự nhập.

---

## [2026-08-31] - Chuẩn Hóa Định Dạng Mã Nhân Viên & Bỏ In Đậm Ô Mã Nhân Viên

### 1. Mục Tiêu Task
- Khắc phục lỗi sinh mã nhân sự bị full 5 số 0 (`NV-00000`) và loại bỏ kiểu chữ in đậm (`bold`) trên ô hiển thị Mã nhân viên.
- **Các điểm đã hoàn thành**:
  1. Chuẩn hóa hàm `generateEmployeeCode()` trong `server/index.mjs` sử dụng padding 3 chữ số (`padStart(3, '0')`) bắt đầu từ `1`, sinh mã chuẩn dạng `NV-001`, `NV-002`, `NV-003`,... thay vì 5 số 0.
  2. Bỏ thuộc tính in đậm (`fontWeight: 700`), chuyển sang kiểu chữ thường tiêu chuẩn (`fontWeight: 'normal'`) và màu chữ tối tự nhiên (`#0F172A`) trên nền xám `#F8FAFC` cho cả `EmployeeProfileWizard.tsx` và `EmployeeFullEditModule.tsx`.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`server/index.mjs`**: Chuẩn hóa hàm sinh mã nhân sự `generateEmployeeCode`.
2. **`src/modules/employee/EmployeeProfileWizard.tsx`**: Bỏ in đậm ở ô Mã nhân viên.
3. **`src/modules/hr/EmployeeFullEditModule.tsx`**: Bỏ in đậm ở ô Mã nhân viên.

---

## [2026-08-31] - Khắc Phục Lỗi Không Hiển Thị Mã Nhân Viên Tại /employee/home

### 1. Mục Tiêu Task
- Khắc phục tình trạng ô "Mã nhân viên" tại `/employee/home` (Bước 1: Thông tin chung) và màn hình hồ sơ nhân viên bị trống hoặc không nạp được mã nhân sự.
- Đảm bảo ô Mã nhân viên luôn ở trạng thái chỉ đọc (`readOnly`, `disabled`), giao diện màu xám nhạt với chữ đậm đặc trưng (`#009688`) và tuyệt đối không cho phép nhân viên tự ý chỉnh sửa.
- **Các điểm đã hoàn thành**:
  1. Đồng bộ mã nhân viên từ `user.employeeCode` / `user.code` vào `formData` ngay khi khởi tạo State trong `EmployeeProfileWizard.tsx`.
  2. Lắng nghe và cập nhật mã nhân viên từ phản hồi của API `employeesApi.getMyProfile()`.
  3. Áp dụng cơ chế fallback thông minh `formData.code || formData.employeeCode || user?.employeeCode || user?.code || ''` cho ô Input Mã nhân viên trong cả `EmployeeProfileWizard.tsx` và `EmployeeFullEditModule.tsx`.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/context/AuthContext.tsx`**: Bổ sung `employeeCode` và `code` vào interface `User` và chuẩn hóa trong `normalizeUser`.
2. **`src/modules/employee/EmployeeProfileWizard.tsx`**: Khởi tạo và đồng bộ mã nhân sự vào formData; áp dụng `readOnly`, `disabled` cho Input Mã nhân viên.
3. **`src/modules/hr/EmployeeFullEditModule.tsx`**: Áp dụng fallback và trạng thái `readOnly`, `disabled` cho ô Mã nhân viên.

---

## [2026-08-31] - Cập Nhật Dữ Liệu Tỉnh Thành Việt Nam (Nguyên Quán, Nơi Sinh, Hộ Khẩu, Chỗ Ở)

### 1. Mục Tiêu Task
- Khắc phục tình trạng các ô chọn "Nguyên quán", "Nơi sinh", "Hộ khẩu thường trú", "Chỗ ở hiện nay" trong wizard cập nhật thông tin nhân viên (`/employee/home` và hồ sơ nhân sự) không có dữ liệu chọn tỉnh/thành.
- **Các điểm đã hoàn thành**:
  1. Cập nhật đầy đủ 34 tỉnh/thành phố chuẩn theo định dạng JSON người dùng yêu cầu vào `src/services/addressService.ts`.
  2. Khởi tạo sẵn `VIETNAM_PROVINCES`, `PROVINCE_OPTIONS`, `provincesCache` ngay từ đầu để đảm bảo dữ liệu luôn sẵn sàng ngay khi giao diện hiển thị mà không phụ thuộc vào độ trễ API.
  3. Khởi tạo `provinceOptions` trong `EmployeeProfileWizard.tsx` và `EmployeeFullEditModule.tsx` từ `addressService.getProvinceOptions()`.
  4. Bổ sung các tính năng chọn lựa tiện ích: tìm kiếm nhanh (`showSearch`, `filterOption`), xóa nhanh (`allowClear`) và gợi ý placeholder cho tất cả dropdown chọn Tỉnh / Thành phố.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/services/addressService.ts`**: Nạp 34 tỉnh thành và chuẩn hóa bộ nhớ đệm.
2. **`src/modules/employee/EmployeeProfileWizard.tsx`**: Khởi tạo `provinceOptions` đồng bộ và bổ sung tìm kiếm trên Select `originPlace`, `birthPlace`, `hkttCity`, `resCity`.
3. **`src/modules/hr/EmployeeFullEditModule.tsx`**: Khởi tạo `provinceOptions` đồng bộ.

---

## [2026-08-31] - Khắc Phục Lỗi Báo 'Chưa cấu hình cổng gửi email doanh nghiệp' Khi Gửi Lại Mã Kích Hoạt

### 1. Mục Tiêu Task
- Khắc phục lỗi khi quản trị viên bấm gửi lại link kích hoạt nhân sự hoặc tạo nhân sự mới thì nhận thông báo "Đã tạo lại mã kích hoạt. Chưa cấu hình cổng gửi email doanh nghiệp." dù đã cấu hình SMTP.
- **Các điểm đã tối ưu**:
  1. Cố định đường dẫn `DATA_DIR` trong `server/index.mjs` dựa trên `import.meta.url` (`__dirname`) thay vì `path.resolve('data')` tương đối theo CWD, đảm bảo luôn đọc đúng file khóa `.jwt-secret` để giải mã mật khẩu SMTP.
  2. Nâng cấp `getEmailConfig()` đọc linh hoạt cả mật khẩu mã hóa (`passwordEncrypted`) và fallback mật khẩu thô (`password`), tự động làm sạch khoảng trắng (`trim()`).
  3. Sử dụng `resolveUser(employeeId)` trong endpoint `POST /employees/:id/activation` để định danh linh hoạt nhân sự qua cả User UUID, Profile ID hoặc Mã nhân viên (`NV-xxx`).
  4. Cập nhật giao diện `EmployeesModule.tsx` và `AdminUsersModule.tsx` hiển thị chính xác kết quả gửi thành công hoặc chi tiết lỗi SMTP nếu gửi thất bại thay vì nhầm lẫn sang trạng thái chưa cấu hình.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`server/index.mjs`**: Tối ưu `DATA_DIR`, `getEmailConfig()` và endpoint `POST /employees/:id/activation`.
2. **`src/modules/hr/EmployeesModule.tsx`**: Tối ưu `handleResendActivation` và `handleCreateOrUpdate`.
3. **`src/modules/admin/AdminUsersModule.tsx`**: Tối ưu `handleResetPassword`.

---

## [2026-08-31] - Khắc Phục Lỗi Đăng Nhập /login Tự Động Tạo Tài Khoản Mới Khi Nhập Sai

### 1. Mục Tiêu Task
- Khắc phục triệt để lỗi khi người dùng nhập sai thông tin tài khoản hoặc mật khẩu tại `/login` nhưng hệ thống vẫn tự động tạo mới tài khoản ADMIN.
- **Quy tắc bảo mật mới**:
  - Chỉ cho phép tạo tài khoản mới duy nhất 1 lần khi hệ thống **hoàn toàn chưa có tài khoản nào** (`COUNT(users) === 0`) và gán tài khoản đầu tiên này làm Super Admin (`ADMIN-001`).
  - Khi hệ thống đã có tài khoản: bắt buộc kiểm tra chính xác email/tài khoản và so khớp mật khẩu bằng `verifyPassword`. Nếu sai tài khoản hoặc sai mật khẩu, trả về lỗi HTTP 401 (`"Email/tài khoản hoặc mật khẩu không chính xác."`) và tuyệt đối không tạo mới hay ghi đè mật khẩu.
  - Kiểm tra trạng thái `is_active` (nếu bị khóa hoặc chưa kích hoạt thì từ chối đăng nhập với HTTP 403).
  - Đã dọn dẹp các tài khoản test tự sinh trước đây trong CSDL.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`server/index.mjs`**: Cập nhật route handler `POST /auth/login` tuân thủ đúng 100% logic bảo mật và kiểm tra tài khoản.

---

## [2026-08-31] - Khắc Phục Triệt Để Lỗi Menu Thả Đơn Vị Vẫn Hiện Phòng Ban Đã Xóa

### 1. Mục Tiêu Task
- Khắc phục triệt để lỗi khi người dùng đã xóa đơn vị ("Phòng kế toán" / "Phòng Tài Chính Kế Toán") nhưng ở các menu thả (Select dropdown) trên toàn hệ thống vẫn hiển thị.
- Ngăn chặn cơ chế tự động gom `employee.department` trong `OrgUnitsModule.tsx` làm hồi sinh các đơn vị đã xóa.
- Bỏ mảng tĩnh hardcode `defaults` trong `dataService.ts` (`getOrgUnitsList` và `fetchOrgUnitsList`).
- Chuyển đổi 100% các select dropdown tĩnh ở toàn bộ các module (Chấm công, Tài chính, Nhiệm vụ, Tickets, Cloud Drive, v.v.) sang nạp động từ CSDL qua `dataService.fetchOrgUnitsList()`.
- Làm sạch các bản ghi phòng ban kế toán cũ trong CSDL SQLite.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/services/dataService.ts`**: Bỏ fallback tĩnh chứa `'Phòng Kế toán'`; trả về đúng danh sách đơn vị thực tế từ `business_org_units`.
2. **`src/modules/business/OrgUnitsModule.tsx`**: Thiết lập `storedUnits` là Single Source of Truth duy nhất; không gom lại phòng ban cũ của nhân viên khi tải; cập nhật nhân viên về chưa phân bổ khi xóa đơn vị.
3. **`src/modules/hr/EmployeesModule.tsx`**: `applyOrgUnitOptions` lấy 100% từ danh sách đơn vị thực tế của `fetchOrgUnitsList()`.
4. **Các module Chấm công & Tài chính & Hỗ trợ & Kế hoạch**:
   - `AttendanceAlertsModule.tsx`, `LeavePlansModule.tsx`, `LeaveRequestsModule.tsx`, `LeaveSummaryModule.tsx`, `OvertimeModule.tsx`, `ShiftAssignmentModule.tsx`, `TimesheetModule.tsx`, `TimesheetSummaryModule.tsx`.
   - `AdvancesModule.tsx`, `FixedAssetsModule.tsx`, `PettyCashModule.tsx`.
   - `PlansModule.tsx`, `TicketsModule.tsx`, `GenericModulePage.tsx`, `CloudDriveModule.tsx`.

---

## [2026-08-31] - Xác Minh & Tối Ưu Hóa 100% Tính Toàn Vẹn Dữ Liệu Trang Chỉnh Sửa Nhân Sự (/admin/hr/employees/edit)

### 1. Mục Tiêu Task
- Xác minh và kiểm tra toàn diện trang chỉnh sửa hồ sơ nhân viên (`/admin/hr/employees/edit/:id` và `/employee/profile`).
- Đảm bảo 100% dữ liệu nạp và lưu trữ là dữ liệu thực từ CSDL Backend (`employee_profiles`, `users`, `details_json`), không tồn tại dữ liệu giả / mock data.
- Nâng cấp cơ chế truy vấn `employeeProfileRowByUserId` và `updateEmployeeProfileRecord` để hỗ trợ linh hoạt cả User UUID, Mã nhân viên (`NV-xxxx`) và Profile ID.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`server/index.mjs`**:
   - Mở rộng mệnh đề WHERE của `employeeProfileRowByUserId` để tìm kiếm chính xác qua `u.id`, `u.employee_code` và `p.id`.
   - Chuẩn hóa `realUserId` trong `updateEmployeeProfileRecord` đảm bảo ghi nhận đồng bộ dữ liệu vào `users` và `employee_profiles`.

---

## [2026-08-31] - Hoàn Thiện 100% Hệ Thống Nhiệm Vụ & Đồng Bộ Thời Gian Thực Giữa /employees/tasks và /admin/tasks

### 1. Mục Tiêu Task
- Đảm bảo hệ thống Nhiệm vụ (`admin/tasks` và `/employees/tasks` hoặc `/employee/tasks`) hoạt động 100% thực tế, kết nối trực tiếp CSDL Backend (SQLite/Postgres).
- Khi nhân viên tự tạo nhiệm vụ tại `/employees/tasks`, nhiệm vụ được lưu vĩnh viễn vào CSDL và lập tức hiển thị trên giao diện quản trị `admin/tasks` trong thời gian thực.
- Hỗ trợ đầy đủ các tính năng: Thêm mới, giao việc, gửi báo cáo đính kèm tệp, trao đổi (comments), nghiệm thu hoàn thành và xóa nhiệm vụ.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`server/index.mjs`**:
   - Thêm hàm `resolveUser` hỗ trợ định danh linh hoạt nhân sự (User ID, Mã NV, Employee Profile ID, Email, Họ tên) khi tạo và gán nhiệm vụ.
   - Thêm endpoint `DELETE /tasks/:id` cho phép quản trị viên và người tạo xóa nhiệm vụ.
   - Hoàn thiện `GET /tasks`, `POST /tasks`, `PATCH /tasks/:id`, `POST /tasks/:id/reports`, `POST /tasks/:id/comments`.
2. **`src/modules/plans/TasksModule.tsx`**:
   - Tối ưu `loadData` và đồng bộ tức thì qua kênh sự kiện `kiyovn_task_updated` & `storage`.
   - Bổ sung nút hành động "Xóa" kèm hộp thoại xác nhận an toàn.
3. **`src/services/dataService.ts` & `src/api/endpoints.ts`**:
   - Bổ sung phương thức `deleteEnterpriseTask` và `tasksApi.remove`.

---

## [2026-08-31] - Đồng Bộ Hash #settings Lên Đường Dẫn & Nâng Cấp 100% Tính Năng Mục 'Thiết Lập'

### 1. Mục Tiêu Task
- Khắc phục lỗi ScrollSpy khiến tab "Thiết lập" không giữ và không ghi nhận hash `#settings` lên URL khi cuộn hoặc bấm chọn.
- Nâng cấp Section "Thiết lập" (`#section-settings`) hoạt động 100% với đầy đủ các thao tác: Đặt lại thiết lập hồ sơ (Reset), Gửi yêu cầu cập nhật (Update Request), Điều chỉnh hạn mức dung lượng lưu trữ (Storage Quota), Khóa/Mở khóa trạng thái tài khoản trực tiếp và hiển thị trực quan thông số.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/modules/hr/EmployeeFullEditModule.tsx`**:
   - Cải tiến bộ phát hiện cuộn ScrollSpy (`rect.top <= 140 && rect.bottom > 90`) để giữ chính xác `#settings` khi ở đầu trang.
   - Bổ sung mặc định `#settings` khi tải trang quản trị.
   - Thêm nút chuyển đổi trạng thái tài khoản (Khóa / Kích hoạt) và badge hiển thị hạn mức dung lượng trong `#section-settings`.

---

## [2026-08-31] - Thu Gọn Chiều Rộng Sidebar & Ẩn Thanh Điều Hướng Trên Mobile Trong Hồ Sơ Nhân Viên

### 1. Mục Tiêu Task
- Thu gọn chiều rộng sidebar điều hướng tại trang chỉnh sửa hồ sơ nhân viên (`/admin/hr/employees/edit/:id` và `/employee/profile`) để ôm vừa khít với dòng chữ dài nhất, không bị thừa khoảng trắng bên phải.
- Ẩn hoàn toàn danh sách điều hướng ("Quay lại, Thiết lập, Thông tin cơ bản, ...") khi xem trên màn hình điện thoại (mobile).

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/modules/hr/EmployeeFullEditModule.tsx`**:
   - Chuyển `width: 240` sang `width: 'fit-content'`, `minWidth: 'fit-content'`, `maxWidth: 220`, padding `10px 8px` để sidebar ôm sát nội dung.
   - Thêm quy tắc CSS media query `@media (max-width: 900px)` và điều kiện `isMobile` để ẩn hoàn toàn danh sách tab điều hướng trên màn hình điện thoại.

---

## [2026-08-31] - Cập Nhật Nhãn Tab 'Chính trị, quân sự, y tế' Trong Hồ Sơ Nhân Viên

### 1. Mục Tiêu Task
- Đổi nhãn tab và tiêu đề Section `#politics` từ "Thông tin chính trị, quân sự, y tế" thành "Chính trị, quân sự, y tế" tại trang chỉnh sửa hồ sơ nhân viên (`/admin/hr/employees/edit/:id#politics`).

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/modules/hr/EmployeeFullEditModule.tsx`**:
   - Cập nhật nhãn trong `allNavTabs` thành `Chính trị, quân sự, y tế`.
   - Cập nhật tiêu đề Card `h2` của `#section-politics` thành `Chính trị, quân sự, y tế`.
   - Đồng bộ danh mục `SECTION_OPTIONS` và điều kiện lọc `selectedSections`.

---

## [2026-08-31] - Kiểm Tra Toàn Diện & Loại Bỏ 100% Dữ Liệu Giả/Mock/Hardcode & Kết Nối Single Source of Truth

### 1. Mục Tiêu Task
- Kiểm tra toàn bộ Frontend, Backend, Database, APIs, Services, Forms, Dropdowns và Dashboards.
- Loại bỏ toàn bộ các mảng dữ liệu mẫu `INITIAL_*` và thiết lập kết nối lưu trữ trực tiếp xuống `dataService` và CSDL thật (SQLite/PostgreSQL qua `collectionsApi` và các dedicated tables).
- Loại bỏ toàn bộ các lời gọi `Math.random()` trong việc sinh mã nhân viên/tài sản/hợp đồng/vé sự cố, chuyển sang cơ chế tuần tự và timestamp `createSystemCode` / database sequence.
- Xóa bỏ các danh sách thiết bị/mã backup giả và hardcode thông tin liên hệ trong 2FA settings.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/utils/systemCode.ts`**:
   - Sử dụng chuỗi tuần tự theo thời gian và số thứ tự DB thay vì `Math.random()`.
2. **`src/modules/settings/TwoStepVerificationModule.tsx`**:
   - Xóa bỏ thiết bị ảo `iPhone 15 Pro Max`, `MacBook Pro M3 Max`. Chỉ hiển thị phiên làm việc thực tế từ User Agent.
   - Thay thế `Math.random()` bằng `window.crypto.getRandomValues` chuẩn mật mã học cho mã khôi phục 2FA.
   - Xóa hardcode email/số điện thoại fallback.
3. **`server/index.mjs`**:
   - Thay thế `generateEmployeeCode` và admin registration từ `Math.random()` sang truy vấn đếm trực tiếp số lượng tài khoản trong CSDL SQLite/PostgreSQL để sinh mã `NV-XXXXX` và `EMP-XXXXXX` tuần tự.
4. **`src/components/generic/GenericModulePage.tsx`**:
   - Tích hợp `createSystemCode` thay thế `Math.random()` khi sinh mã đối tượng mới trong form.
5. **Toàn bộ 56 Module thuộc Phân hệ Assets, Attendance, Finance, CRM, Documents, Plans, Workflows, Tickets, Reports, Services, Business**:
   - Loại bỏ hoàn toàn việc lưu trữ cục bộ trong RAM; đồng bộ dữ liệu hai chiều với `dataService.getGenericData(scope)` và `dataService.saveGenericData(scope, ...)`.
   - Bổ sung `useEffect` và cơ chế đăng ký lắng nghe thay đổi `dataService.subscribe(...)` để giao diện phản ứng thời gian thực.
6. **`src/utils/ekycEngine.ts` & `src/utils/pdfSigner.ts`**:
   - Chuẩn hóa mã chứng thực sinh trắc học và chữ ký số.

---

## [2026-08-31] - Khắc phục Toàn Diện Lỗi TypeScript & Chuẩn Hóa API Layer

### 1. Mục Tiêu Task
- Sửa toàn bộ hơn 25 lỗi TypeScript compile-time để đưa lệnh `npx tsc --noEmit` và `npm run build` về trạng thái 0 lỗi.
- Chuẩn hóa các interface và phương thức gọi API DataService.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/api/endpoints.ts`**:
   - *Lý do*: Mở rộng `collectionsApi` hỗ trợ thêm phương thức `save`, `update` và cho phép tham số `recordKey` tùy chọn trong `create`.
   - *Behavior trước*: Báo lỗi thiếu method khi các module HR/Business gọi `collectionsApi.save` hay `collectionsApi.update`.
   - *Behavior sau*: Mọi module gọi `create`, `update`, `save`, `patch`, `replace` đều hợp lệ và tương thích 100%.
2. **`src/modules/ekyc/types/ekyc.types.ts`**:
   - *Lý do*: Bổ sung thuộc tính `ekycVerified?: boolean;` vào `EkycExtractedData`.
3. **`src/modules/employee/EmployeeProfileModule.tsx`**:
   - *Lý do*: Import `dataService` từ `../../services/dataService`.
4. **`src/modules/employee/EmployeeProfileWizard.tsx`**:
   - *Lý do*: Import đầy đủ `dataService` và `QRCode`.
5. **`src/modules/employee/IdentityVerificationPage.tsx`**:
   - *Lý do*: Xóa bỏ lời gọi hàm chưa định nghĩa `setLivenessStage('COMPLETED')`, sử dụng `setLivenessCompleted(true)`.
6. **`src/modules/employee/IdentityVerificationSuccessPage.tsx`**:
   - *Lý do*: Sửa đường dẫn import từ `../ekyc/types` thành `../ekyc/types/ekyc.types`.
7. **`src/modules/employee/EmployeePayslipModule.tsx`**:
   - *Lý do*: Khai báo interface `BankFormState` và sửa các hàm cập nhật `setBankForm` tránh type mismatch.
8. **`src/modules/hr/EmployeeHistoryModule.tsx`**:
   - *Lý do*: Bổ sung trường `salaryBase: Number(item.salaryBase) || 0` khi map dữ liệu nhân viên.
9. **`src/modules/hr/OnboardingModule.tsx`**:
   - *Lý do*: Loại bỏ 18 dòng khai báo biến trùng lặp trong interface `EnterpriseOnboardingTask`.
10. **`src/modules/hr/RewardsModule.tsx`**:
    - *Lý do*: Chuẩn hóa các phép so sánh trạng thái khen thưởng sang `'Đã trao giải'`, `'Chờ duyệt'` và `'Đã ký quyết định'`.
11. **`src/modules/admin/AdminSystemModule.tsx`**:
    - *Lý do*: Bổ sung import `Tooltip` từ `../../custom-ui`.
12. **`src/modules/settings/TwoStepVerificationModule.tsx`**:
    - *Lý do*: Đóng gói callback ref của input OTP trong block `{ inputRefs.current[idx] = el; }` để trả về `void`.

### 3. Kết Quả Xác Minh
- `npx tsc --noEmit`: **Exit code 0 (0 lỗi)**.
- `npm run build`: **Exit code 0 (Build thành công toàn bộ bundle trong 7.05s)**.

---

## [2026-08-31] - Loại Bỏ Thanh Tiêu Đề Trên Cùng Khi Xem Tệp PDF

### 1. Mục Tiêu Task
- Loại bỏ thanh header màu tối ở trên cùng khi mở xem tệp tin PDF trên đường dẫn `/files/document/pdf/:fileKey/edit` theo đúng yêu cầu người dùng, giúp trình đọc PDF hiển thị toàn màn hình (100% viewport).

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/pages/DocumentEditorPage.tsx`**:
   - *Lý do*: Giao diện PDF Viewer trước đó có một thanh header 48px tùy chỉnh (`h-[48px] bg-[#202124]`) chứa nút quay lại, tiêu đề, nút Google Tài liệu, In, Tải về, Đóng.
   - *Behavior trước*: Khi mở PDF, xuất hiện thanh header tối màu ở trên cùng chắn phần trên của trình đọc PDF.
   - *Behavior sau*: Trình đọc PDF chiếm toàn màn hình (`w-screen h-screen`), thanh header trên cùng đã được loại bỏ hoàn toàn, giao diện PDF hiển thị trực tiếp thanh công cụ native sạch sẽ.

### 3. Kết Quả Xác Minh
- `npx tsc --noEmit`: **Exit code 0 (0 lỗi)**.

---

## [2026-08-31] - Chuẩn Hóa 100% Dữ Liệu Thật Cho Module Hợp Đồng Nhân Sự (/employee/contracts)

### 1. Mục Tiêu Task
- Chuyển đổi toàn bộ luồng dữ liệu của module `/employee/contracts` sang 100% dữ liệu thực tế từ backend API (`contractsApi.getAll()`), loại bỏ hoàn toàn việc fallback sang mock data hoặc dữ liệu hardcode.
- Động hóa toàn bộ danh sách chứng thư số cá nhân theo thông tin nhân sự đăng nhập thực tế (Tên, CCCD từ eKYC, chứng thư số digisig).

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/modules/employee/EmployeeContractsModule.tsx`**:
   - *Lý do*: Loại bỏ mock fallback data khi danh sách hợp đồng rỗng; tích hợp `useAuth` và `dataService.getEmployeeProfile` / `digisig` để sinh danh sách chứng thư số động cho nhân viên.
   - *Behavior trước*: Dùng mảng hardcode danh sách chứng thư của một người cụ thể (`PERSONAL_SIGNATURE_OPTIONS`) và fallback sang mock contracts.
   - *Behavior sau*: 100% dữ liệu lấy trực tiếp từ bảng `contracts` trong SQLite thông qua `contractsApi.getAll()`, cập nhật ký số qua `contractsApi.sign()` và hiển thị đúng thông tin của tài khoản nhân sự đang đăng nhập.

### 3. Kết Quả Xác Minh
- `npx tsc --noEmit`: **Exit code 0 (0 lỗi)**.

---

## [2026-08-31] - Phân Quyền Và Ẩn Cổng Nhân Viên Đối Với Tài Khoản Admin

### 1. Mục Tiêu Task
- Tài khoản quản trị viên (Admin) không hiển thị trong danh sách nhân sự `admin/hr/employees` nên không được hiển thị nút "Cổng Nhân viên" và không được truy cập vào các đường dẫn cổng nhân viên (`/employee/*`, `/employee/home`).
- Chỉ những tài khoản là nhân sự (có trong `admin/hr/employees`) mới được phép truy cập vào `/employee/home`.
- Nếu tài khoản Admin cố tình truy cập vào bất kỳ route nào thuộc `/employee/*`, hệ thống tự động chặn và điều hướng về `/admin/dashboard`.

### 2. Các Tệp Tin Đã Sửa Đổi
1. **`src/App.tsx`**:
   - *Lý do*: Ẩn nút "Cổng Nhân viên" trên thanh header; ẩn mục chuyển sang Cổng Nhân viên trong menu dropdown tài khoản góc trên bên phải; thêm cơ chế điều hướng bảo vệ router chuyển hướng Admin về `/admin/dashboard` khi truy cập `/employee/*`.
   - *Behavior trước*: Header có nút "Cổng Nhân viên" cho Admin bấm chuyển qua lại, và dropdown góc phải có link Cổng Nhân viên.
   - *Behavior sau*: Header và dropdown hoàn toàn không còn nút/link Cổng Nhân viên cho tài khoản Admin; route guard chặn Admin vào `/employee/*`.
2. **`src/components/generic/GenericModulePage.tsx`**:
   - *Lý do*: Bổ sung route guard trong component định tuyến chung `GenericModulePage` để điều hướng tài khoản Admin về `/admin/dashboard` nếu cố tình truy cập subpath `/employee/*`.

### 3. Kết Quả Xác Minh
- `npx tsc --noEmit`: **Exit code 0 (0 lỗi)**.
- `npm run build`: **Exit code 0 (Build thành công toàn bộ bundle trong 6.89s)**.

## 2026-12-20 - Liên kết và phản hồi văn thư

Trong `api/index.mjs` và `api/tests/document-archives.test.mjs`, bổ sung kiểm tra đích liên kết, chiều phản hồi, kết quả xử lý và lịch sử vào API sổ hiện tại. Trước đây sổ chỉ lưu từng văn bản riêng lẻ, hồ sơ đã hoàn tất có thể bị từ chối khi khôi phục như bản ghi mới. Nay kiểm tra cả lúc ghi, xóa và khôi phục trong giao dịch của bộ sưu tập. Không thêm bảng hoặc thư viện. Đối chiếu cách Paperless-ngx kiểm tra đích liên kết và Frappe truy ngược tham chiếu.

## 2026-12-20 - Tra cứu liên kết trên sổ văn thư

Mở rộng `web/src/modules/documents/DocumentArchivesModule.tsx` và `web/tests/document-archives.test.mjs`. Trước đây trích lục chỉ hiển thị một hồ sơ. Nay biểu mẫu dùng bộ chọn nhiều văn bản thật, trích lục mở được liên kết hai chiều, tìm kiếm và xuất theo bộ lọc đơn vị, tình trạng và thể loại. Ngày quá hạn tính theo Việt Nam. Khóa hồ sơ mới do API cấp. Dùng lại Form, Select, Drawer, KTable và bộ xuất hiện có.

## 2026-12-20 - Đề nghị mua sắm

Cập nhật `api/index.mjs`, `web/src/api/endpoints.ts`, `web/src/modules/finance/PurchaseRequestsModule.tsx`, `purchaseRequestRules.ts`, `web/src/components/common/helpGuidesCatalog.ts`, `api/tests/api-smoke.test.mjs` và `web/tests/purchase-request-rules.test.mjs`. Trước đây số tổng và chi tiết có thể nằm ngoài danh sách lọc. Nay số tổng, chi tiết và bảng dùng cùng tập hồ sơ. Có lọc theo khóa đơn vị và người yêu cầu, tra cứu địa điểm giao, cộng số tiền nguyên chính xác. Sửa hướng dẫn tại đường dẫn đang dùng. Đối chiếu ERPNext Material Request và Odoo Purchase Order, giữ nguyên bước xác định nhà cung cấp của ERP.

## 2026-12-20 - Lưu chi tiết khách hàng, nhà cung cấp và đối tác

Sửa `web/src/custom-ui/index.tsx`, bổ sung kiểm thử `web/tests/form-validation.test.mjs` và `api/tests/api-smoke.test.mjs`. Trước đây tên trường gồm nhóm và tên con bị ép thành một chuỗi có dấu phẩy, phần chi tiết gửi đi thiếu thay đổi. FormStore và Form.Item nay cùng đọc, ghi, kiểm tra và đặt lại dữ liệu theo đường dẫn hai phần. Đối chiếu cách rc-field-form và React Hook Form quản lý tên trường. Không thêm thư viện. Kiểm thử CRM tạo dữ liệu nhà cung cấp độc lập, kiểm tra trùng và đọc lại đồng ý tiếp thị sau khi bỏ chọn.

## 2026-12-20 - Đối chiếu danh mục AMIS

Tạo `docs/amis-2026-12-20.md` để phân biệt đường vào ứng dụng, mức khảo sát, thay đổi đã kiểm thử và các phần chưa thể xác minh. Đối chiếu 50 mục riêng biệt, 38 đường dẫn trong menu ERP và 8 thông báo chưa cài. Không lưu dữ liệu riêng của đơn vị trên AMIS.

## [2026-12-20] - Lịch sử thu chi để đối chiếu công nợ

- Bổ sung dữ liệu đọc tùy chọn trên API chứng từ. Phân bổ phiếu theo hóa đơn, tránh tính trùng tham chiếu trực tiếp, đánh dấu thiếu căn cứ khi số tiền không khớp. Không cập nhật sổ, phiếu hoặc số dư.
- Bổ sung kiểm thử quy tắc phân bổ và kiểm thử API cho bán, thu tiền, trả hàng, hoàn tiền và chi trả nhà cung cấp.

## [2026-12-20] - Đối chiếu công nợ theo kỳ trên web cũ

- Dùng chung truy vấn chứng từ cho bán và mua, chỉ yêu cầu lịch sử khi mở công nợ. Tải lại khi quay về tuổi nợ. Tách số dư đầu kỳ, thu chi, đối trừ, điều chỉnh, hoàn tiền và dư ngược chiều. Cùng một nguồn cho chỉ tiêu theo bộ lọc, bảng, Excel và biên bản.
- Bổ sung kiểm thử theo ngày, phân tách nhà cung cấp, thiếu dữ liệu và năm không nhuận. Kiểm tra cục bộ thao tác chọn ngày, tìm kiếm, mở chi tiết và khóa xuất khi thiếu phiếu.

## [2026-12-20] - Sửa thứ tự hook của Modal

- Chuyển usePortalContainer lên trước nhánh trả về khi đóng. Bổ sung kiểm thử hồi quy cho nhánh đóng và mở. Giữ nguyên vị trí hiển thị, quản lý tiêu điểm và thao tác đóng.

## [2026-12-20] - Kiểm soát trạng thái D02 và HSB

- Từ chối trạng thái kết quả, ngày giải ngân do biểu mẫu tự truyền và thay thế hàng loạt. Bảo vệ hồ sơ đã ghi kết quả khi chỉnh sửa hoặc xóa. Kiểm tra lại số ngày ốm khi đổi nhân viên.
- Kiểm thử tạo, sửa, thay thế danh sách, đọc lại sau khi từ chối và luồng cổng kết nối riêng. Không gọi dịch vụ BHXH thật.

## [2026-12-20] - Khôi phục lập hồ sơ BHXH và kiểm tra thời gian hưởng

- Phân loại ngày ốm theo nhóm công việc và tháng đóng. Tính nghỉ sinh theo lịch, ngày sinh, số con đẻ còn sống và số con trong lần sinh. Kiểm tra nhóm dưỡng sức, lần khám thai và thời điểm đăng ký tham gia. Đưa căn cứ có giá trị vào nội dung ký, giữ định dạng hồ sơ cũ khi không có trường mới.
- Nối lại nút lập hồ sơ D02 và HSB. Phân biệt lưu nội bộ với ký nộp, khoản đề nghị với tiền đã chi. Thử mở, hủy, chuyển chế độ và kiểm tra lỗi thiếu dữ liệu ở bản cục bộ. Kiểm thử API và cổng HR dùng dữ liệu thử riêng.

## [2026-12-20] - Kiểm tra quỹ phép theo người và năm khi gửi, sửa và duyệt

- Kiểm tra cả đơn khác đang chờ khi đổi năm, đổi nhân viên và duyệt. Chặn trừ sai năm, ghi đè số chuyển tiếp, sửa sai sổ và xóa lịch sử phép. Khi chuyển phép, tính và ghi nhận hai sổ cùng nhật ký trong giao dịch.
- Hai biểu mẫu hiện có nhắc tách đơn phép năm. Trang nhân viên ưu tiên dữ liệu chuẩn của API cho bảng, chi tiết và bản in, hiển thị số ngày còn đăng ký được sau khi trừ đơn chờ. Không tính một ngày mặc định khi thiếu số liệu.

## [2026-12-20] - Đồng bộ lựa chọn chế độ kế toán theo năm tài chính

- Dùng lại phép tính đầu năm tài chính của API trong hai biểu mẫu và báo cáo ngân sách. Bỏ gợi ý TT133 sai kỳ cho hợp tác xã quy mô lớn và bỏ tự chọn phương pháp TNDN khi chưa khai.
- Bổ sung quyền lựa chọn TT58 của hộ kinh doanh đúng kỳ, phân biệt với chuyển số dư TT132 của doanh nghiệp. Kiểm thử 15 loại hình, các mốc chuyển kỳ của TT71 và TT58, từ chối đổi giữa kỳ và kiểm tra hồ sơ thuế của doanh nghiệp siêu nhỏ.

## [2026-12-20] - Tránh mở nhầm sổ khi khởi động

- Sửa ngữ cảnh dựng hai dịch vụ để lấy được `shared/finance-periods.mjs`. Giới hạn tệp đi vào quá trình dựng, dùng gói theo lockfile và gắn thư mục dữ liệu API vào volume.
- Compose đợi PostgreSQL, yêu cầu khai báo mật khẩu và chuyển tham số kết nối riêng. Thử mất kết nối bằng tiến trình cô lập, kiểm tra không sinh SQLite và kiểm tra chế độ SQLite được chọn rõ ràng.
- So sánh cách kiểm tra sẵn sàng trong [Docker Awesome Compose](https://github.com/docker/awesome-compose/tree/master/nginx-golang-postgres) và [Immich](https://github.com/immich-app/immich/blob/main/docker/docker-compose.yml). Giữ kiểm tra phía API để bảo vệ cả khi chạy ngoài Compose.

## [2026-12-20] - Bổ sung kiểm chứng MISA AMIS

- Cập nhật bảng 50 ứng dụng, bảy mẫu đơn nhân viên, vòng đời ghi chép chưa phát hành, BHXH và phạm vi chế độ kế toán. Bổ sung 85 liên kết thuộc 30 nhóm hướng dẫn, ghi rõ tình huống còn cần kiểm tra.

## [2026-12-20] - Nghỉ khi vợ sinh con theo từng lần sinh

- Thay trần 14 ngày cố định trong danh mục đơn nghỉ bằng kiểm tra theo trường hợp sinh và số con. Hai biểu mẫu cũ dùng chung ba trường và thông tin xem lại trong chi tiết đơn.
- Kiểm tra mốc ngày sinh, ngày bắt đầu từng đợt, số ngày đã duyệt và đang chờ, khoảng nghỉ trùng, thay đổi thông tin và trả lại phần giữ chỗ khi từ chối. Không trừ phép năm.

## 2026-12-21 - Tài khoản khế ước và đối chiếu sổ vay

- Đối chiếu Danh mục, Hệ thống tài khoản trên AMIS Kế toán với [TT99, hướng dẫn TK 341](https://congbao.chinhphu.vn/van-ban/thong-tu-so-99-2025-tt-btc-46529/59643.htm) và [TT133, hướng dẫn TK 128 và 341](https://vanban.chinhphu.vn/?docid=186679&pageid=27160). Tham khảo [Odoo Việt Nam](https://github.com/odoo/odoo/blob/master/addons/l10n_vn/data/template/account.account-vn.csv) về tài khoản chi tiết và [Frappe Lending](https://github.com/frappe/lending/blob/develop/lending/loan_management/doctype/loan_repayment/loan_repayment.py) về ngày ghi nhận trả nợ.
- Tài chính, Khoản vay dùng bộ chọn cũ và kiểm tra phía máy chủ cho tài khoản gốc. Chọn tài khoản chi tiết còn hoạt động thuộc 3411 khi đi vay, 1283 khi cho vay theo TT99 hoặc 1288 khi cho vay theo TT133. Giữ nguyên quyền, kiểm tra mã PIN, khóa điều khoản sau ghi sổ và lịch sử chứng từ.
- [Phụ lục III TT99](https://congbao.chinhphu.vn/van-ban/thong-tu-so-99-2025-tt-btc-46529/59649.htm) dùng S11-DN cho bảng tổng hợp chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa. Báo cáo kỳ hạn là báo cáo quản trị.

## 2026-12-21 - Dư nợ theo lịch thực tế

- Dự báo dòng tiền, báo cáo đến hạn và tách kỳ hạn dùng chung lịch có hiệu lực tại ngày xem. Trả trước kỳ sau chỉ trừ gốc, lãi của kỳ được chọn. Không tự gán giải ngân một phần vào kỳ đầu. Có kiểm thử riêng cho phần chưa phân kỳ, cuối tháng, năm nhuận và lãi còn thiếu.
- Dữ liệu thử dự báo dòng tiền trước đây chỉ có lần trả nợ. Đã bổ sung lần giải ngân và kỳ cuối hợp đồng, giữ nguyên kết quả mong đợi của dự báo.

## 2026-12-21 - Ghi nhận thu nhập từ lương khi chi trả

- Kiểm tra trực tiếp biểu thuế hai giai đoạn của AMIS Kế toán. Đối chiếu [VBHN 112/VBHN-VPQH, khoản 3 Điều 8, Điều 9 và 10, trang 8](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/5/112-vbhn-vpqh.pdf#page=8). Tham khảo [Frappe HRMS](https://github.com/frappe/hrms/blob/develop/hrms/payroll/doctype/payroll_entry/payroll_entry.py) về tách phiếu lương và chi ngân hàng, [Odoo](https://github.com/odoo/odoo/blob/master/addons/account/models/account_payment.py) về trạng thái và ngày thanh toán.
- Dùng chung cách xác định khoản lương trong kỳ. XML quyết toán sử dụng cùng hàm tính năm, thông tin phụ thuộc và nguồn ủy quyền với màn hình. Không thay đổi chứng từ lịch sử. Có kiểm thử không cộng lương chưa chi, chuyển năm, trả nhiều đợt, miễn thuế và chặn số liệu chưa phân bổ.

## 2026-12-21 - Thanh toán lãi vay đã trích

- Đối chiếu [Thông tư 99/2025/TT-BTC, hướng dẫn TK 335 và 341](https://congbao.chinhphu.vn/van-ban/thong-tu-so-99-2025-tt-btc-46529/59643.htm). Tham khảo cách [Frappe Lending](https://github.com/frappe/lending/tree/develop/lending/loan_management/doctype) liên kết trích lãi và thanh toán. ERP lưu từng phần phân bổ trong giao dịch trả nợ hiện có.
- Chỉ trích cho khoản đi vay có dư gốc, kiểm tra kỳ, tài khoản và tổng lãi theo lịch. Khi trả, giảm khoản phải trả đã trích trước khi ghi thêm chi phí. Kiểm thử trích trùng, đảo và ghi lại khi chưa chi, trả hai đợt, chặn đảo rời và hạ lịch dưới số đã ghi nhận.

## 2026-12-21 - Chênh lệch thuế theo hóa đơn

- Đối chiếu cách [Odoo liên kết bút toán đảo với bản gốc](https://github.com/odoo/odoo/blob/master/addons/account/models/account_move.py) và [ERPNext đảo Nợ và Có](https://github.com/frappe/erpnext/blob/develop/erpnext/accounts/general_ledger.py). Dùng khóa sổ gốc của ERP để phân loại, ghi tác động của dòng đảo vào ngày đảo. Loại số dư đầu kỳ, kết chuyển và đảo khoản nộp thuế khỏi doanh số thuế.
- Phân biệt hóa đơn trùng số khác ký hiệu, cảnh báo chênh lệch bù trừ nhau, chưa ghép và giới hạn phạm vi đối chiếu toàn doanh nghiệp. Kiểm tra nhóm 7 dùng cùng dữ liệu chi tiết. Không sửa số đã hạch toán.

## 2026-12-21 - Bảo toàn sổ khi đồng bộ hóa đơn thay thế

- Dùng chung thao tác đảo sổ giữa Sổ Cái và đồng bộ hóa đơn, theo cách liên kết chứng từ gốc của Odoo và đảo bên Nợ, Có của ERPNext đã đối chiếu. Giữ bản gốc, ghi lý do, người xử lý, thời gian và khóa đối ứng. Không xóa dòng sổ khi hóa đơn bị thay thế hoặc hủy.
- Kiểm thử đồng bộ đồng thời, thay thế đang xử lý, khóa tháng, thiếu tài khoản thuế, đảo doanh thu và GTGT, điều chỉnh giảm, hủy không có ngày và thay thế khác tháng. Các dòng đã đảo hết cùng kỳ không còn bị liệt kê là bút toán chưa ghép.

## 2026-12-21 - Truy nguyên thuế đầu ra từ bảng kê

- So sánh nguồn thực tế của bảng kê 01/GTGT và số hóa đơn hiệu lực theo mã giao dịch. Sử dụng chính số có dấu mà báo cáo đã cộng. Không thay đổi số thuế hay tự tạo bút toán.
- Kiểm thử qua HTTP với nhiều hóa đơn cùng giao dịch, giao dịch bị loại, hoàn tiền, ghi nhận dịch vụ và hóa đơn độc lập. Kiểm tra tổng các khoản lệch bằng chênh lệch toàn kỳ trên tập thử.

## 2026-12-25 - Kiểm tra căn cứ ghi sổ hóa đơn

Dùng chung bộ lọc bút toán cho danh sách hóa đơn và chi tiết liên kết, loại bỏ kết quả chỉ khớp diễn giải, phiếu tiền hoặc liên kết không còn hiệu lực. Bỏ nhãn ghi sổ lặp và hiển thị quan hệ với hóa đơn gốc theo trạng thái phát hành. Thêm kiểm thử HTTP cho khoản thuế 1.818 và 909 đồng, nháp thay thế, bút toán đảo và liên kết ngược của hóa đơn nội bộ. Không sửa dữ liệu cũ.

## 2026-12-25 - Bảo vệ ngày và thuế trên hóa đơn đã phát hành

Chuyển cảnh báo ngày lập sang rà soát, loại chứng từ không đủ điều kiện khỏi thao tác tính lại thuế, không mặc định đổi 0% thành 10%. Kiểm tra lại trạng thái khi ghi, cập nhật cả chi tiết nháp và tổng tiền trong giao dịch. Kiểm thử API với lô hỗn hợp, nháp đã cấp mã, thuế suất sai và thao tác từ màn hình cũ.

## 2026-12-25 - Chống trùng nháp trong xử lý chênh lệch

Đối chiếu cùng chứng từ ở cảnh báo, danh sách và lúc ghi. Tách theo dõi bản thay thế đang chờ khỏi trạng thái hiệu lực của hóa đơn. Kiểm tra lịch sử điều chỉnh, giữ nguồn và môi trường phát hành, cập nhật đồng thời số tiền và chi tiết nháp đơn giản. Thực hiện ghi và nhật ký trong giao dịch, làm mới cảnh báo sau khi hoàn tất. Kiểm thử hai yêu cầu đồng thời trên SQLite và PostgreSQL, phiếu thu khác sao kê, phiếu đã hủy, số tiền cũ và bản đã điều chỉnh.

## 2026-12-25 - Đối chiếu TNDN cùng kỳ

Thống nhất cách tính lợi nhuận của ước tính thuế, báo cáo và quyết toán theo tài khoản của báo cáo kết quả kinh doanh. Không cộng nguồn sự kiện trùng doanh thu sổ. Kiểm thử HTTP và XML với bút toán hoàn nhập, chi phí tài chính, chi phí sản xuất chưa chuyển, ngày sai, bút toán đảo kết chuyển và doanh thu kỳ trước vượt ngưỡng 3 tỷ một đồng.

## 2026-12-25 - Thuế suất TNDN khi thiếu doanh thu

Không xem sổ rỗng là doanh thu bằng không hoặc suy bậc 15% chỉ từ nhãn siêu nhỏ. Phân biệt kỳ trước năm 2025 và năm đăng ký thực tế. Tắt mặc định xác nhận doanh nghiệp nhỏ và vừa thành lập lần đầu trên cấu hình mới. Hiển thị lưu ý về căn cứ tính thuế trong báo cáo và hộp thoại quyết toán. Cập nhật các kiểm thử từng kỳ vọng tự áp 15% khi thiếu số liệu, giữ ca kiểm tra doanh thu khai báo bằng 0.

## 2026-12-25 - Kiểm soát chuyển lỗ, khóa và xuất 03/TNDN

Chặn trùng năm lỗ, số đã dùng vượt số lỗ, khoản chi thiếu nội dung, số âm, ngày sai và ghi đè hồ sơ đã chốt. Dùng giao dịch chung cho chốt, mở khóa và lưu điều chỉnh kèm nhật ký. Giữ dòng cũ có lỗi để sửa. Hộp quyết toán tải theo năm, bỏ phản hồi cũ, kiểm tra phiên bản khi lưu và xuất. Bổ sung kiểm thử HTTP và XML, ghi đồng thời trên SQLite và PostgreSQL, kiểm thử Chrome với cơ sở dữ liệu tạm.

## 2026-12-26 - Sửa cách tính hạn quyết toán TNDN

Thay phép cộng 90 ngày bằng ngày cuối tháng thứ ba theo luật áp dụng cho kỳ trước tháng 7/2026. Kiểm tra năm tài chính kết thúc tháng 3, 6 và 9, mốc đổi văn bản và ngày không tồn tại. Giữ quy tắc chuyển ngày nghỉ theo lịch dùng chung.

## 2026-12-26 - Ngăn áp dụng kết quả cũ và số tiền điều chỉnh sai

Theo dõi đầu vào ước tính qua biểu mẫu có sẵn. Hủy nhận kết quả khi đổi thông tin tính thuế hoặc đóng hộp thoại. Kiểm tra số tiền theo đồng và số tháng quy năm ngay tại API, giữ số 0 khai báo riêng với trường trống. Thêm ca thử tham số trùng, giá trị sai, số vượt ngưỡng và giữ lại tiền nhập tay khi đổi doanh thu.

## 2026-12-26 - Tính chuyển lỗ sau thu nhập miễn thuế

Bổ sung C2 vào quyết toán, kiểm tra dữ liệu, công thức và XML nội bộ. Kiểm thử trường hợp có lỗ nhiều năm, có khoản miễn thuế, kết quả âm, thay đổi chỉ tiêu XML và máy khách cũ không gửi C2.

## 2026-12-26 - Dừng tiến trình không mở được cổng

Đợi sự kiện lắng nghe thành công trước khi khởi chạy các lịch nền. Kiểm tra cổng bị chiếm với máy chủ tạm, đồng thời kiểm tra đăng nhập, sức khỏe và tính thuế khi khởi động bình thường.

## 2026-12-26 - Hiển thị số liệu trên Khai thuế và HTKK

Căn hàng ô nhập trên quyết toán và mở rộng hộp đối chiếu GTGT để xem được chi tiết rà soát ở khung hình 1280 px. Giữ các thao tác, dữ liệu và hợp đồng API hiện có.

## 2026-12-26 - Kiểm thử Chrome cho Khai thuế và HTKK

Chờ số liệu tổng hợp hiển thị trước khi nhấn nút thêm kỳ, dùng cơ chế tìm Chrome mặc định của Puppeteer và kiểm tra vị trí thực tế của hai ghi chú GTGT cùng ba ô điều chỉnh 03/TNDN.

## 2026-12-26 - Cảnh báo tiền thuê và ngưỡng thanh toán

Dùng chung bộ lọc chứng từ mua hàng và rủi ro tiền mặt giữa cảnh báo và hộp xử lý. Bỏ mốc cố định cho kỳ trước 01/07/2025. Kiểm thử ranh giới 20 triệu và 5 triệu, diễn giải không dấu, Unicode tổ hợp, tiền thuê, thuế và lương.

## 2026-12-26 - Kiểm soát sửa và hủy phiếu từ cảnh báo GTGT

Bỏ lựa chọn tự động phương thức xử lý và tài khoản ngân hàng. Kiểm tra trạng thái, đơn vị, khóa sổ và nguồn liên kết trước khi xử lý. Hủy cả giao dịch nếu có lỗi giữa lô. Đồng bộ tài khoản Có của phiếu chờ duyệt khi chuyển từ tiền mặt sang ngân hàng. Bổ sung kiểm thử SQLite và PostgreSQL, kể cả hai phiếu khác đơn vị.

## 2026-12-26 - Thống nhất liên kết ngân hàng với phiếu thu chi

Dùng chung chỉ mục phiếu theo sao kê cho cảnh báo, xem trước, đồng bộ, hóa đơn và xử lý nhanh. Không ghép lại phiếu đã có nguồn khi dò sao kê khác theo nội dung. Kiểm thử SQLite và PostgreSQL với liên kết xuôi, ngược, đã gỡ, chưa xác nhận, phiếu thiếu, chờ duyệt, đã hủy và nguồn trực tiếp.

## 2026-12-26 - Chống ghi trùng và thiếu Sổ Cái khi đồng bộ ngân hàng

Đọc lại sao kê, kiểm tra khóa tháng và quý khi ghi, dùng khóa giao dịch chung của Sổ Cái và bỏ cơ chế thử lại bản ghi thiếu trường. Dùng chung luồng ghi thu từ cảnh báo và Thu chi. Đồng bộ mã phiếu trong danh sách và số lượng trên tổng quan. Kiểm thử hai yêu cầu đồng thời, ngày sai, lựa chọn rỗng hoặc trùng, lỗi ghi Sổ Cái và hủy cả lô xử lý nhanh khi gặp kỳ khóa trên SQLite và PostgreSQL tạm.

## 2026-12-26 - Dừng thay tài khoản đối ứng theo ba chữ số đầu

Bỏ việc lấy tài khoản cùng tiền tố hoặc chuyển sang công nợ khi tài khoản đối ứng cấu hình không thể ghi trực tiếp. Kiểm thử quy tắc vốn góp 4111 trong danh mục có 41111, 41112 và 4112. Ghi tự động bị chặn, kế toán có thể chọn tài khoản chi tiết khi đã đối chiếu hồ sơ. Giữ trường hợp 4111 là tài khoản chi tiết trong danh mục khác.

## 2026-12-26 - Tách thời điểm nạp ví và tiêu dùng

Sửa nhận diện wallet.topup_paid, tránh lập hai hóa đơn và cộng GTGT hai lần khi cấu hình on_completion. Dự báo TNDN và doanh thu năm trước từ sự kiện dùng phần đã thực hiện. Bổ sung kiểm thử nạp ví, phí trung gian, trừ một phần ở năm sau và đối chiếu bút toán.

## 2026-12-26 - Nguồn đối chiếu KiyoMC, KiShop và MAM

Thêm truy vấn chỉ đọc chạy tại ứng dụng nguồn, thay toàn bộ tổng theo ngày bằng đổi tên nguyên tử để không cộng dồn hai lần khi phí giờ được cập nhật. Tách phần hoàn, tiền đặt đơn, nạp ví và phí sàn. Bổ sung API quản trị kiểm tra kỳ, trạng thái nguồn, tính hợp lệ của tổng và tiền vào theo đầu nội dung sao kê. Thử trực tiếp truy vấn MySQL và PostgreSQL chỉ đọc, kiểm thử API cô lập và đối chiếu không làm thay đổi GTGT.

## 2026-12-26 - Bộ lọc đối chiếu trong Khai thuế

Mở rộng bảng trên trang có sẵn, lấy tên nguồn và nhãn nghiệp vụ từ API. Hiển thị khoản hoàn âm, tổng thuê tháng sau hoàn tiền, phí theo giờ và các cột tổng đơn, phí sàn, người bán nhận. Báo rõ lỗi nguồn và thời điểm đồng bộ. Bỏ qua phản hồi cũ khi đổi kỳ nhanh. Kiểm thử phân nhóm và loại trừ các khoản nạp khỏi phí dịch vụ.

## 2026-12-26 - Hợp nhất lựa chọn nạp ví theo kênh

Kiểm thử thực tế phát hiện các mã nguồn khác nhau tạo lựa chọn trùng nhãn. Chuẩn hóa khóa lọc cho hai kênh nạp ngân hàng và thẻ, giữ nguyên mã nghiệp vụ gốc và từng dòng theo nguồn. Thêm kiểm thử chọn một và nhiều nguồn.

## 2026-12-26 - Chặn nhầm tiền khách thanh toán với phí sàn

Dùng thông tin kênh, nền tảng, dòng dịch vụ và số tiền gốc để kiểm tra nháp ngân hàng và chứng từ bán hàng KiShop, cả lúc đồng bộ, xem trước, phát hành lẻ và theo lô. Kiểm thử chặn trước khi đổi nguồn, trước khi gửi nhà cung cấp và khi xác nhận bỏ qua cảnh báo. Tách nạp ngân hàng kiểu cũ đã cộng đủ số dư khỏi khoản chưa xác định.

## 2026-12-26 - Tiền đã nhận qua người chuyển hộ

Mở rộng API Chuyển tiền nội bộ cho lệnh có chứng cứ từ sao kê. Dùng chung kiểm tra quản trị, PIN, khóa kỳ và khóa đồng thời. Kiểm tra mã đơn, người chuyển hộ, dòng sao kê duy nhất, đúng tiền vào, tiền tệ, ngày, đơn vị và tài khoản. Chống trùng theo đơn và giao dịch ngân hàng. Kiểm thử riêng việc ghi nhận, gửi lại, hủy và gửi đồng thời trên PostgreSQL.

Giao diện Chuyển tiền nội bộ hỗ trợ nhập thông tin chuyển hộ, tìm kiếm theo mã đơn và người chuyển hộ, lọc và cộng riêng tiền đã nhận theo sao kê. Tách trạng thái đối chiếu khỏi ghi sổ trên danh sách, chi tiết, bản in và tệp xuất. Sửa liên kết từ sơ đồ quy trình kế toán về trang chuyển tiền hiện có.

## 2026-12-30 - Sửa số dư sau chuyển tiền nội bộ

Tính số dư liên tục từ dòng rút bổ sung đầu tiên để số dư cộng dồn lưu lúc nhập tệp không ghi đè khoản đã trừ. Tách số dư hiện tại khỏi bộ lọc, dùng chung kết quả cho bảng, chi tiết và xuất sao kê. Kiểm thử nhiều lần rút, phí gộp trong tiền ra, số dư bằng không và tài khoản không có lệnh rút.

## 2026-12-30 - Ghép thanh toán hóa đơn đầu vào

Bỏ quy tắc tự chọn khoản gần ngày hoặc chênh tiền. Kiểm tra đồng thời khi tạo, nhập và sửa liên kết. Bỏ liên kết phải xóa cả tham chiếu phiếu chi đi kèm. Có ca kiểm thử thiếu, sai, trùng và đủ căn cứ.

## 2026-12-30 - Ngăn mặc định sai khi lập chứng từ

Bỏ mặc định 8% trong đơn mua, đơn bán và hóa đơn đầu vào nhập tay. Kiểm tra lại thuế suất khi đổi ngày. Tách lý do thiếu hóa đơn khỏi nhận hàng và phân loại chi phí. Hiển thị lỗi khi liên kết chứng từ mua không thành công.

## 2026-12-30 - Thanh cuộn nổi

Vẽ hai tay kéo canvas theo vùng đang dùng, không chèn cột vào bố cục. Kiểm thử hành trình kéo, giới hạn đầu cuối và nội dung vừa khung.

## 2026-12-30 - Hướng dẫn nhập

Sau khi bấm lưu trên biểu mẫu chung, đưa con trỏ đến lỗi đầu tiên đang hiện. Có thể dùng phím mũi tên, Enter và Escape trên danh sách chọn. Không chọn dòng bị vô hiệu hóa. Bổ sung kiểm thử lựa chọn duy nhất và ngoại lệ nhạy cảm.

## 2026-12-30 - Nhật ký và phiếu chờ

Hiển thị tên tiếng Việt khi thêm giao dịch ngân hàng thủ công. Đối chiếu đầy đủ các trường tổng hợp thu chi khi tìm phiếu chờ duyệt theo mã, kể cả số dư và chuyển tiền nội bộ.

## 2026-12-30 - Từ khóa theo công việc

Khớp cả 252 đường dẫn tĩnh với tên nhóm nghiệp vụ, trong 253 mục có một nhóm không có URL riêng. Tìm từ không dấu, từ đảo thứ tự và tên quen dùng. Bỏ giới hạn 18 kết quả. Khi không có menu được cấp quyền thì danh sách lập nhanh cũng rỗng.

## 2026-12-30 - Tổng tiền khi sửa chứng từ

Dùng cùng độ chính xác cho dòng hàng, tổng và máy chủ. Kiểm tra giới hạn số nguyên an toàn, ký tự sai ở ô giá, xóa rồi hoàn tác và giá lẻ. Bỏ mặc định 10% trên hóa đơn nháp. Đặt trạng thái nhận hàng cạnh tùy chọn nhập kho, rút gọn nhãn và chỉ hiện thao tác nhân bản, hoàn tác khi dùng được.

## 2026-12-30 - Ngăn nhập sai hóa đơn

Kiểm tra thuế suất, kỳ, mã số thuế bên mua được cung cấp và số tiền trước khi ghép thanh toán. Không lấy thuế suất dòng đầu cho XML nhiều nhóm. Không cắt âm thầm tệp hoặc dòng vượt giới hạn. Hiện lỗi theo nguồn nhập và ngăn ghi đè hóa đơn có số tiền khác.

## 2026-12-30 - Đề xuất và phạm vi kiểm chứng

Đã đối chiếu 253 mã và 252 đường dẫn. Tài liệu docs/ERP_DE_DUNG.md ghi hướng dẫn, rủi ro mở, 24 tình huống cần nghiệm thu và ưu tiên cho từng khu vực.

## 30/12/2026 - Ghi sổ một lần cho hóa đơn mua

- Trong api/index.mjs, chuyển kiểm tra và đọc hóa đơn vào cùng giao dịch với khóa, ghi sổ và nhật ký. Xóa dùng cùng khóa. Trước đây hai thao tác có thể đọc cùng bản chưa ghi. Chặn tài khoản đối ứng trùng nhau và thay đổi tài khoản sau ghi sổ. Sửa ghi chú giữ nguyên số liệu đã chốt.
- Kiểm tra trong api/tests/finance-transfers.test.mjs và api/tests/postgres-smoke.mjs. Cập nhật CURRENT_STATE.md, API_CONTRACT.md và ca 16 của tài liệu dễ dùng. Không sửa chứng từ lịch sử.

## 30/12/2026 - Tách lưu hóa đơn khỏi ghi sổ tại Cảnh báo

- api/alertQuickResolveEngine.mjs và api/contextualAlertsEngine.mjs dùng khóa sổ cái để tìm bản chưa ghi. Trước đây thao tác nhanh có thể gán posted mà chưa lập bút toán. Chuyển tới Hóa đơn đầu vào, chặn yêu cầu cũ và giữ nguyên dữ liệu lịch sử.
- api/index.mjs và web/src/components/AlertQuickResolveModal.tsx chuyển ID tài sản thật vào web/src/modules/finance/InputEInvoicePanel.tsx. Lưu liên kết mua tài sản trong giao dịch tạo hóa đơn, không tự suy ra số tiền và thuế. Sửa tên loại liên kết phiếu chi và việc đóng nhầm hàng đợi sau khi lưu.
- Kiểm tra trong api/tests/stage-d1-compliance-alerts.test.mjs và api/tests/finance-transfers.test.mjs. Cập nhật CURRENT_STATE.md và API_CONTRACT.md.

## 30/12/2026 - Hóa đơn XML có nhiều nhóm thuế

- api/inputEInvoiceRules.mjs đối chiếu từng nhóm và chiết khấu theo phần tổng hợp XML. Không chọn thuế suất đại diện. Từ chối tiền, ngày, thuế sai và ngoại tệ chưa quy đổi. api/index.mjs trả đúng mảng dòng hàng và so nhóm khi trùng khóa. api/db.mjs bổ sung cột tùy chọn. api/taxHub.mjs vẫn tính một hóa đơn một lần.
- web/src/modules/finance/InputEInvoicePanel.tsx cho mở từng nhóm ngay trên bảng và liệt kê các nhóm trong tệp xuất. Kiểm tra nhập, trùng, chiết khấu, ghi sổ trong api/tests/input-einvoice.test.mjs và api/tests/finance-transfers.test.mjs. Cập nhật CURRENT_STATE.md, API_CONTRACT.md, DATABASE_SCHEMA.md và ca 04.

## 30/12/2026 - Phân bổ khoản chi cho hóa đơn đầu vào

- api/documentLinksEngine.mjs và api/index.mjs dùng document_links để phân bổ từng phần. Trước đây chỉ ghép trọn một khoản. Kiểm tra số còn lại ở cả hai đầu trong giao dịch, khóa khi ghi sổ, gỡ có lý do và cập nhật bằng chứng khi đã thanh toán đủ. Liên kết không ghi giảm tiền lần nữa.
- web/src/api/endpoints.ts và web/src/modules/finance/InputEInvoicePanel.tsx hiển thị số còn lại, gợi ý phần có thể gắn trong hộp Gắn NH và cho xem, gỡ từng khoản. Giữ đường gỡ trực tiếp trên hồ sơ cũ.
- Kiểm tra API trong api/tests/finance-transfers.test.mjs và api/tests/postgres-smoke.mjs. Cập nhật CURRENT_STATE.md, API_CONTRACT.md và ca 14.

## 30/12/2026 - Cộng hóa đơn theo ngày, người bán và đơn vị

- api/inputEInvoiceRules.mjs, api/documentLinksEngine.mjs và api/index.mjs tính lại nhóm dưới ngưỡng khi thêm, đổi thanh toán, phân bổ, gỡ, xóa, khôi phục hoặc ghi sổ. Không tự sửa bút toán đã ghi.
- api/taxRules.mjs, api/taxPolicyEngine.mjs và api/taxHub.mjs tách pháp nhân, không lấy chữ CK hay nội dung gần giống thay bằng chứng. Trước đây lỗi đọc nguồn đầu vào có thể bị bỏ qua khi ước tính thuế. Nay dừng tính và báo lỗi.
- Đã thử sát ngưỡng và hai nhà cung cấp trong api/tests/tax-rules.test.mjs, luồng gắn và gỡ thật trên dữ liệu cô lập trong api/tests/finance-transfers.test.mjs. Cập nhật CURRENT_STATE.md và ca 09, 10.

## 30/12/2026 - Hợp đồng chờ ký và tổng quan văn bản

- Dùng hợp đồng thật để tính số chờ ký hoặc duyệt và tỷ lệ có chữ ký. Loại bỏ truy vấn cột không có trong bảng tài liệu và đường duyệt nhanh sai nguồn.
- Tổng quan hiển thị ngày tải theo giờ Việt Nam, giới hạn hiệu lực theo ngày đầu và cuối, báo nguồn lỗi, hỗ trợ thử lại và chặn xuất bảng tổng hợp thiếu hồ sơ.
- Bỏ tên tệp tự tạo và số tệp suy từ phiên bản. Nút xuất PDF ghi rõ đây là tóm tắt.

## 30/12/2026 - Phạm vi cập nhật

Dùng cùng danh sách cửa hàng cho cảnh báo, tải lại và cập nhật trực tiếp. Lọc trước khi phân trang, đóng luồng nhân viên khi cấu hình cửa hàng đổi để kiểm tra lại quyền. Phân biệt quản trị viên với người được ủy quyền tài chính khi mở cảnh báo hợp đồng.

## 30/12/2026 - Kết nối khi cập nhật máy chủ

Tái hiện tiến trình không dừng được khi còn mở luồng cập nhật ERP và tài liệu. Đóng đúng các luồng dài hạn khi dừng máy chủ, hủy lịch chờ và để các yêu cầu thông thường hoàn tất trước khi đóng cơ sở dữ liệu.

## 30/12/2026 - Kỳ kê khai và chốt tờ khai

- Web, đối chiếu GTGT và API dùng chung kỳ tháng hoặc quý. Mẫu năm dùng dữ liệu cả năm. Ngăn hiển thị kết quả cũ dưới ngày mới, chặn thao tác khi chưa kiểm tra được trạng thái chốt.
- Máy chủ tự tạo bản chốt theo số liệu tờ khai. Kiểm tra trùng kỳ, khoảng chồng nhau, mở nhầm và thay đổi sau chốt. Không dùng tên người nộp thuế giả trong XML.
- Khi một nguồn chỉ có một loại phát sinh, tự chọn loại đó. Không hiển thị tổng đã lọc nếu nguồn đang trễ hoặc lỗi. Tính thử để trống số tiền và yêu cầu chọn kênh.

## 30/12/2026 - Giữ bộ lọc đối chiếu

Giữ nguồn và loại đã chọn khi bấm Lọc, đổi khoảng ngày hoặc tải lại báo cáo trong màn hình Khai thuế. Không chuyển sang loại phát sinh khác khi lựa chọn cũ không có dữ liệu. Không điền thuế suất TNDN khi nguồn thiếu số liệu.

## 30/12/2026 - Giữ ứng dụng khi thay đổi chiều rộng

Khi còn cửa sổ đang mở, kể cả cửa sổ thu nhỏ, giao diện thu gọn trong cùng cây React. Giữ bộ lọc, nội dung đang nhập và vị trí cửa sổ cũ. Danh mục mở theo yêu cầu trên màn hình hẹp và đóng bằng Esc. Không ghi nội dung biểu mẫu vào trình duyệt.

## 30/12/2026 - Kỳ đã chọn và thao tác HTKK trên màn hình hẹp

Hiện đúng kỳ nhanh khi hai ngày khớp trọn kỳ, dùng chung cách tính ngày cuối kỳ với đối chiếu thuế. Cho mẫu, nút chốt hoặc mở khóa và Xuất HTKK xuống dòng để giữ đủ chữ. Trạng thái chốt nằm cùng mã kỳ.

## 30/12/2026 - Hồ sơ mua từ phiếu chi đã thanh toán

- Sửa `PurchasingModule.tsx` để tạo chứng từ với số đã trả bằng 0, sau đó dùng liên kết thanh toán chung để lấy số đã trả từ phiếu chi có sẵn. Trước đây API từ chối lưu vì biểu mẫu tự gửi số đã trả khi tạo.
- Sửa `documentLinksEngine.mjs` để chỉ chuyển cờ loại chi phí TNDN sang phiếu chi khi hồ sơ đã xác nhận `citNonDeductible`. Trạng thái không có hóa đơn riêng lẻ không tự xác nhận loại chi phí.
- Bổ sung kiểm thử HTTP tạo hồ sơ, gắn phiếu, gửi lại liên kết, giữ số lượng phiếu và bút toán, giữ thuế đầu vào bằng 0 và phân biệt hồ sơ chờ xét với hồ sơ đã xác nhận loại.
- Bổ sung ba nhãn nhật ký tiếng Việt còn thiếu cho bổ sung hóa đơn, phân loại trả trước và lập lịch phân bổ, được phát hiện khi chạy toàn bộ kiểm thử API.

## 30/12/2026 - Không suy đoán thuế nhà thầu từ thương hiệu

- Bỏ tự chọn quốc gia, ngành nghề, giá đã gồm thuế và điều kiện GTGT khi mở cảnh báo chi nước ngoài hoặc lấy khoản chi từ sao kê trong sổ thuế nhà thầu. Tên hãng chỉ hỗ trợ nhận diện người nhận.
- Chặn lưu xử lý nhanh nếu thiếu các lựa chọn trên hoặc cách xử lý không hợp lệ. Giữ số tiền và ngày thanh toán đã biết. Đổi nhãn mã tham chiếu để phân biệt mã thanh toán với số Invoice thực.
- Kiểm thử phiếu chi Apple không tự thành tiền bản quyền, từ chối từng trường thiếu và không tạo hồ sơ thuế trong các yêu cầu bị từ chối.

## 2026-12-31 | Employee
Tin nhắn mở Chat KIYO tại /employee/chat trên menu và màn hình làm việc, dùng phiên của chat.kiyo.vn.

## 2026-12-31 | Đề nghị mua sắm
Thẻ Kiến nghị nhân viên dùng chung hồ sơ và quyền duyệt với Nhân sự. Hỗ trợ AI, phần mềm và dịch vụ cùng các kiến nghị không có dự toán. Không tự tạo đơn hàng.

## 2026-12-31 | Cổ phần nhân viên
Admin gửi từ Vốn góp cổ đông, thẻ Chia cổ phần. Nhân viên nhận thông báo và phản hồi một lần tại /employee/equity. Hồ sơ đề nghị độc lập với sổ cổ đông và bút toán. Admin xem trạng thái và thời điểm phản hồi.

## 2026-12-31 | Điều hướng
Web cổ điển là mặc định cho cả hai cổng. Giữ tùy chọn Web OS đã lưu. Nhiệm vụ tài sản chuyển vào /employee/tasks?tab=assets, liên kết cũ chuyển tiếp.

## 2026-12-31 | Kiến nghị
Admin quản lý Hạng mục kiến nghị tại Cấu hình menu thả. defaultAmount là số tiền gợi ý tùy chọn, cho phép sửa trên phiếu nhân viên.

## 2026-12-31 | Kích hoạt
Kích hoạt email chưa hoàn tất hồ sơ sẽ mở thiết lập kể cả đã có số điện thoại. Chỉ báo hoàn thành sau khi máy chủ lưu. Giữ danh sách người thân và ngân hàng khi mở lại.

## 2026-12-31 | Yêu cầu cập nhật hồ sơ
Hiển thị toàn bộ yêu cầu đang chờ cả khi mới kích hoạt, trên web cổ điển và Web OS. Đặt lại chỉ làm trống ô trên biểu mẫu trả lời. Đóng cửa sổ không hoàn thành yêu cầu. Các mục do quản trị viên quản lý, danh sách riêng và bảo mật chỉ yêu cầu kiểm tra, không nhập mật khẩu hoặc mã xác thực.

## 2026-12-31 | Dự toán kiến nghị
Nhập số đồng nguyên hoặc số phân nhóm bằng dấu chấm, phẩy, khoảng trắng. Xem trước tiền và giữ số đã sửa khi chọn lại hạng mục. API kiểm tra cùng quy tắc.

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
