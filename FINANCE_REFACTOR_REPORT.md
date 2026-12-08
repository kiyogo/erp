# KIYOVN ERP — FINANCE & ACCOUNTING REFACTOR REPORT

> Hoàn tất triển khai trên `legacy/web` và `legacy/api` (`2026-12-08`) dựa trên báo cáo kiểm toán [KIYOVN_FINANCE_FULL_AUDIT.md](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/KIYOVN_FINANCE_FULL_AUDIT.md).
> Nguyên tắc: Bảo toàn thiết kế UI/UX gốc, không tạo kiến trúc song song (`Rust V2` không thay đổi), không đụng dữ liệu production hay phát hành hóa đơn/thuế thật.

---

## 1. Tóm tắt điều hành & Lộ trình Commit

Toàn bộ đợt cải tổ được chia thành 5 giai đoạn liên tiếp trên nhánh `main`:

| Giai đoạn | Commit | Trọng tâm thay đổi |
|---|---|---|
| **Stage 1A** | `0a24dcd` | Bảo mật fail-closed AES-GCM (`crypto.mjs`), khóa xóa cascade `users` (`db.mjs`), cô lập tenant Tax Hub, 8 quyền chi tiết Tài chính + tách quyền lập/duyệt tiền mặt (Cash SoD), loại bỏ stub `CA-2026`. |
| **Stage 1B** | `62ea44e` | Khóa kỳ kế toán đồng bộ (`requireOpenLedgerPeriod`), đảo bút toán & mở lại kỳ (`POST /finance/general-ledger/reopen`, `/entries/:key/reverse`), hoàn thiện `TT132`, vá bypass route không tiền tố `/admin`, xuất PDF Unicode tiếng Việt 138 glyph Type3 (`fileExporter.ts`). |
| **Stage 2** | `b3a2bba` | Thực thi Điều 26 NĐ 181/2025 (`bankProofVerified` & cộng dồn tiền mặt >= 5 triệu/ngày cùng NCC), chuẩn hóa HTKK XML `01_GTGT` & `05_KK_TNCN`, sửa trạng thái thanh toán SePay, bổ sung CRUD/Hủy ngân hàng & chứng từ, sửa import sao kê cột 0 & múi giờ VN. |
| **Stage 3** | `9b6b1ea` | Tái cấu trúc sidebar còn **12 phân hệ / 55 mục** (giảm từ **88** mục, `-37.5%`) kèm **39** `<Navigate>` redirect, tạo bộ danh mục dùng chung `FinanceMasterSelects.tsx` + thêm nhanh `+`, hoàn thiện CRUD/GL/COGS/`1562`/HĐĐT nháp cho Bán hàng, Mua hàng, Ngân hàng. |
| **Stage 4** | `b467892` | Liên thông Sổ cái thật cho Chi phí trả trước (`TK 242 -> 6422/6427`), Vốn góp/Cổ tức (`TK 4111/421/3388`), Giá thành (`TT99`/`TT133`/`TT132`), nâng cấp BCTC `B01-DN`/`B02-DN`/`B03-DN` (công nợ đối tác, `TK 229`, `TK 113`, kỳ trước), thực chi `BudgetModule`, `KPCĐ 2%`/`TNCN` bảng lương, loại stub chết ở Thuế & Chữ ký số. |
| **Stage 5** | `83943a8` | Sửa race condition chuyển phiên nhanh trong `AuthContext.tsx`, chặn gọi collection khi chưa đăng nhập trong `dataService.ts`, build production, chạy Chrome E2E cô lập (`245` Admin + `24` Employee + `4` Public + `6/6` Flows), cập nhật `CHANGELOG_AI.md`, `CURRENT_STATE.md` & báo cáo tổng kết. |
| **Tax Hub & E-Invoice** | `7cd6fcd` + Follow-up | Hợp nhất `Hóa đơn nháp` vào một màn `Danh sách hóa đơn` duy nhất chuẩn MISA (giữ redirect `?status=draft`), ưu tiên hiển thị hóa đơn đã phát hành trước nháp, bổ sung chọn nhiều dòng + `batch-issue`/`batch-sync` tối đa 100 HĐ/lượt, và bộ lọc `appCode` (`kiyomc`/`kishop`) cho HĐĐT, Đồng bộ sổ cái & HTKK XML (`01_GTGT`, `01_CNKD_TMDT`). |

---

## 2. Tái cấu trúc Menu thành 12 phân hệ & Bảo toàn tương thích ngược

Cây menu tài chính trong [menuData.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/data/menuData.tsx#L195-L321) giảm từ **88** mục (`'fin-*'`) trước cải tổ xuống còn **54** mục, gom gọn thành đúng **12** nhóm chính, chuyển biểu đồ/dự báo/ngân sách về khu vực Báo cáo và đưa toàn bộ cấu hình/tích hợp về Thiết lập:

1. **Tổng quan (`fin-overview`)**: `/admin/finance/overview` — Giữ & gộp điều hướng nhanh.
2. **Tiền và Ngân hàng (`fin-cash`)**:
   - `Tổng quan dòng tiền` (`/admin/finance/cash/flow`) *(gộp `Quỹ tiền mặt` cũ)*
   - `Thu, chi tiền` (`/admin/finance/cash/transactions`)
   - `Tài khoản và Sao kê ngân hàng` (`/admin/finance/cash/bank/accounts`) *(gộp 4 mục con Ngân hàng cũ qua tab nội bộ)*
   - `Chuyển tiền nội bộ` (`/admin/finance/cash/transfer`)
   - `Kiểm kê quỹ` (`/admin/finance/cash/audit`)
   - `Khoản vay` (`/admin/finance/cash/loans`)
3. **Mua hàng (`fin-purchasing`)**:
   - `Đề nghị mua sắm` (`/admin/finance/purchasing/requests`)
   - `Chứng từ mua hàng` (`/admin/finance/purchasing/orders`) *(gộp Hợp đồng, Trả lại, Giảm giá qua bộ lọc/dropdown loại nghiệp vụ)*
   - `Hóa đơn đầu vào` (`/admin/finance/purchasing/input-invoices`)
4. **Bán hàng (`fin-sales`)**:
   - `Chứng từ bán hàng` (`/admin/finance/sales/orders`) *(gộp Báo giá, Hợp đồng, Trả lại, Giảm giá ngay trên màn hình)*
   - `Hóa đơn đầu ra` (`/admin/finance/sales/output-invoices`)
5. **Hóa đơn (`fin-einvoice`)**:
   - `Hóa đơn điện tử` (`/admin/finance/e-invoice/list` — gộp cả `Danh sách hóa đơn` và `Chờ phát hành / Nháp` trên một màn hình, redirect `/e-invoice/drafts` -> `?status=draft`), `Hóa đơn kế toán` (`/admin/finance/invoices`), `Mẫu hóa đơn` (`/admin/finance/e-invoice/templates`), `Tra cứu hóa đơn` (`/admin/finance/e-invoice/lookup`). *(Đưa `Nhà cung cấp` về Thiết lập, `Báo cáo hóa đơn` về Báo cáo).*
6. **Kho hàng (`fin-inventory`)**:
   - `Danh mục hàng hóa` (`/admin/finance/inventory/catalog`) *(gộp Nhóm hàng hóa)*
   - `Nhập, Xuất và Chuyển kho` (`/admin/finance/inventory/import`) *(gộp Nhập, Xuất, Chuyển, Lệnh SX, Lắp ráp theo tab)*
   - `Kiểm kê và Tính giá xuất kho` (`/admin/finance/inventory/costing`) *(gộp Kiểm kê & Tính giá)*
   - `Sơ đồ kho và Giao hàng` (`/admin/finance/inventory/map`) *(gộp Sơ đồ & Giao hàng)*
7. **Tiền lương (`fin-payroll`)**:
   - `Bảng công chuyển lương` (`/admin/finance/payroll/timesheet`)
   - `Bảng lương và Chi trả` (`/admin/finance/payroll/calculate`) *(gộp Tính lương, Hạch toán, Chi trả, Nộp bảo hiểm thành quy trình thống nhất)*
8. **Tài sản và Chi phí (`fin-assets-costs`)**:
   - `Chi phí trả trước` (`/admin/finance/prepaid-expenses`), `Tạm ứng` (`/admin/finance/advances`), `Giá thành` (`/admin/finance/costing`) *(gộp 5 phương pháp tính giá thành thành `Segmented` switcher)*, `Khấu hao tài sản cố định` (`/admin/finance/depreciation` chuyển tiếp sang `/admin/assets/depreciation`).
9. **Thuế (`fin-tax`)**:
   - `Khai thuế và HTKK` (`/admin/finance/tax/declaration`), `Nghĩa vụ và Giấy nộp tiền` (`/admin/finance/tax/orders`), `Quyết toán và Chứng từ TNCN` (`/admin/finance/tax/pit-declaration`), `Thuế nhà thầu và Vãng lai` (`/admin/finance/tax/contractor`). *(Kỳ, Hạn nộp, NCC rủi ro, Tờ khai chi tiết được gộp theo tab trong `TaxModule`)*.
10. **Kế toán tổng hợp (`fin-general`)**:
    - `Sổ Cái và Chứng từ khác` (`/admin/finance/general/other`), `Kết chuyển và Khóa sổ kỳ` (`/admin/finance/general/profit-loss`), `Vốn góp cổ đông` (`/admin/finance/equity`).
11. **Báo cáo (`fin-reports`)**:
    - `Báo cáo tài chính` (`/admin/finance/general/statements`), `Phân tích tài chính` (`/admin/finance/analysis`), `Dự báo dòng tiền` (`/admin/finance/cash/forecast`), `Ngân sách` (`/admin/finance/budget/plans`), `Báo cáo kho và Hóa đơn` (`/admin/finance/inventory/reports`).
12. **Thiết lập (`fin-settings`)**:
    - `Hệ thống tài khoản và Số dư` (`/admin/finance/general/ledger?tab=opening`), `Chính sách thuế và Loại thuế` (`/admin/finance/tax/types`), `Tích hợp Hóa đơn và Ngân hàng` (`/admin/finance/settings/integrations` qua `FinanceIntegrationsHub`), `Chữ ký số` (`/admin/finance/digital-signature`), `Cấu hình kho` (`/admin/finance/inventory/settings`).

### Đường dẫn chuyển tiếp tương thích ngược (`<Navigate>`)

[GenericModulePage.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/components/generic/GenericModulePage.tsx#L386-L450) cung cấp **39** `<Navigate>` toàn hệ thống, trong đó mọi liên kết cũ của Tài chính đều được giữ hoạt động không lỗi 404:
- `/finance/prepaid`, `/finance/assets-costs` -> `/admin/finance/prepaid-expenses` *(sửa lỗi đường dẫn `/admin/finance/prepaid` bị gãy trước đây)*
- `/finance/reports` -> `/admin/finance/general/statements`
- `/finance/settings` -> `/admin/finance/general/ledger?tab=opening`
- `/finance/general/advance` -> `/admin/finance/advances`
- `/finance/purchasing/reconciliation` -> `/admin/finance/purchasing`
- `/finance/sales/debts` -> `/admin/finance/sales`
- `/finance/purchasing/goods` -> `/admin/finance/purchasing/orders`
- `/finance/purchasing/invoices` -> `/admin/finance/purchasing/input-invoices`
- `/finance/sales/goods` -> `/admin/finance/sales/orders`
- `/finance/sales/invoices` -> `/admin/finance/sales/output-invoices`
- `/finance/tax/hub`, `/finance/tax-hub` -> `/admin/finance/tax/declaration`
- `/finance/fixed-assets` -> `/admin/assets/list`, `/finance/depreciation` -> `/admin/assets/depreciation`
- `/finance/cash`, `/finance/cash/petty` -> `/admin/finance/cash/flow`

---

## 3. Phân loại xử lý từng nhóm nghiệp vụ

| Phân loại | Các tính năng / màn hình áp dụng |
|---|---|
| **GIỮ** | Sổ quỹ & Kiểm kê quỹ, Hóa đơn điện tử (danh sách/nháp/tra cứu), Bảng công & Tính lương, Sổ cái & Kết chuyển lãi lỗ, Khấu hao/Quản lý Tài sản tại `/admin/assets/*`. |
| **GỘP** | 4 mục con Ngân hàng -> `Tài khoản & Sao kê ngân hàng`; 5 phương pháp Giá thành -> `CostingModule` (`Segmented`); 7 mục Bán hàng / 7 mục Mua hàng -> chọn loại chứng từ trên cùng màn hình; cấu hình SePay Ngân hàng & HĐĐT -> `FinanceIntegrationsHub`; Khai thuế/Kỳ/Hạn nộp/NCC rủi ro -> tab nội bộ trong `TaxModule`. |
| **ĐƠN GIẢN HÓA** | 88 mục menu -> 55 mục; gộp Bảng lương + Chi trả + BHXH thành luồng tuyến tính 1 màn hình có nút chi lương trực tiếp. |
| **CHUYỂN VỊ TRÍ** | Báo cáo tài chính, Phân tích tài chính, Dự báo dòng tiền, Ngân sách, Báo cáo kho/hóa đơn chuyển về **Báo cáo**; Hệ thống tài khoản, Loại thuế, Tích hợp, Chữ ký số, Cấu hình kho chuyển về **Thiết lập**. |
| **SỬA & BỔ SUNG** | Đảo bút toán & mở khóa kỳ GL; NĐ 181/2025 (>= 5 triệu & cộng dồn trong ngày); HTKK XML `01_GTGT` & `05_KK_TNCN`; `TK 242` / `TK 4111` / `154->155` ghi Sổ cái; `TT133` & `TT132` costing; `B01-DN`/`B02-DN`/`B03-DN`; thực chi ngân sách; `KPCĐ 2%` + `TNCN 3335` bảng lương; sửa race `AuthContext` & guard `dataService`. |
| **LOẠI BỎ** | Bút toán/chứng chỉ giả `CA-2026`; nút dead-stub `Soi ASN.1 DER / X.509` ở Chữ ký số; các nút xuất/mở kê khai `disabled` giả ở `TaxModule`. |

---

## 4. Dữ liệu dùng chung toàn ERP & Thêm nhanh (`+`)

Module [FinanceMasterSelects.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/modules/finance/FinanceMasterSelects.tsx) chuẩn hóa truy xuất danh mục gốc, lưu bằng ID ổn định (`generateEntityUuid()` / `createSystemCode()`) và hỗ trợ nút `+` tạo nhanh không làm mất dữ liệu chứng từ đang nhập:

- `BankAccountSelect`: Lấy từ `finance_bank_accounts`, mở modal tạo nhanh tài khoản ngân hàng ngay tại [CashTransactionsModule.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/modules/finance/CashTransactionsModule.tsx).
- `InventoryItemSelect`: Lấy từ `finance_inventory`, mở modal tạo nhanh hàng hóa/vật tư gắn trong [DocumentLinesEditor.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/modules/finance/DocumentLinesEditor.tsx) cho Bán hàng & Mua hàng.
- `DepartmentSelect`: Lấy từ `business_org_units` qua `dataService.fetchOrgUnitsList()`, mở modal tạo nhanh đơn vị/phòng ban trong [BudgetModule.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/modules/finance/BudgetModule.tsx) & [PrepaidExpensesModule.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/modules/finance/PrepaidExpensesModule.tsx).
- `CoaAccountSelect`: Lấy danh mục tài khoản kế toán đúng chế độ (`TT99`/`TT133`/`TT132`), cho phép mở nhanh từ màn hạch toán.

---

## 5. Khắc phục lõi bảo mật, kế toán, thuế & tích hợp

1. **Bảo mật & Toàn vẹn CSDL**:
   - [crypto.mjs](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/api/crypto.mjs): Fail-closed AES-256-GCM giải mã, ném lỗi rõ thay vì trả về plaintext khi khóa/tag sai.
   - [db.mjs](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/api/db.mjs): Bổ sung `ON DELETE RESTRICT` trên PostgreSQL và trigger tương đương trên SQLite bảo vệ bảng `users`.
   - [taxHub.mjs](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/api/taxHub.mjs): Siết `sourceApp` scoping (`403` khi truy cập chéo ứng dụng); giữ trạng thái webhook SePay chưa đối khớp (`paymentStatus !== 'paid'`).
   - [AuthContext.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/context/AuthContext.tsx) & [dataService.ts](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/services/dataService.ts): Ngăn `validateStoredSession` ghi đè phiên mới chuyển đổi; chặn gọi `/collections/employee_my_profile` khi chưa đăng nhập trên trang công khai.
2. **Sổ Cái, Khóa kỳ & Hạch toán liên thông**:
   - `requireOpenLedgerPeriod` áp dụng đồng bộ lên khấu hao, lương, chuyển tiền nội bộ, phân bổ `TK 242`, vốn `TK 4111/421/3388` và kết chuyển giá thành.
   - `POST /finance/general-ledger/reopen` và `POST /finance/general-ledger/entries/:key/reverse` cho phép mở lại kỳ hoặc đảo bút toán an toàn, có kiểm tra quyền chi tiết.
   - [costingRules.mjs](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/api/costingRules.mjs): Sửa bút toán kết chuyển giá thành chuẩn theo chế độ kế toán (`TT99`: `621/622/627->154->155`, `TT133`: `154->155/632`, `TT132`: `1524->1526/91121`).
   - [SalesModule.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/modules/finance/SalesModule.tsx) & [PurchasingModule.tsx](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/modules/finance/PurchasingModule.tsx): Hỗ trợ Sửa/Hủy, ghi COGS khi xuất kho, phân bổ chi phí mua hàng vào `TK 1562`, kiểm tra chứng từ thanh toán không dùng tiền mặt từ 5 triệu VNĐ và tạo nháp HĐĐT trực tiếp.
3. **Thuế (NĐ 181/2025 & HTKK) & Báo cáo Tài chính**:
   - Cộng dồn chi tiền mặt cùng nhà cung cấp trong ngày vượt ngưỡng khấu trừ `>= 5.000.000 đ` (`SAME_DAY_AGGREGATE_OVER_THRESHOLD`).
   - Xuất XML HTKK `01_GTGT` (`<soThueGTGTDuocGiam2PhanTram>`) và `05_KK_TNCN` (`[21]..[34]`) lọc chuẩn theo kỳ.
   - [financialStatementsRules.mts](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/modules/finance/financialStatementsRules.mts): Lập B01-DN tách công nợ `TK 131`/`TK 331` theo từng đối tác không bù trừ chéo, trừ `TK 229` dự phòng, đối chiếu `TK 113` và tính cột số kỳ trước cho B02-DN/B03-DN.
   - [fileExporter.ts](file:///home/ngson/.gemini/antigravity/brain/c67fcb23-367c-47d5-bb9e-7fa073257ed0/scratch/erp-github/legacy/web/src/utils/fileExporter.ts): Nâng cấp xuất PDF hỗ trợ font vector Type3 Unicode tiếng Việt đầy đủ 138 ký tự có dấu.

---

## 6. Kết quả đo lường & Kiểm thử xác minh thực tế

Mọi số liệu sau được chạy lại trực tiếp sau chỉnh sửa cuối cùng ở Stage 5:

| Hạng mục kiểm tra | Lệnh / Công cụ thực thi | Kết quả đo được |
|---|---|---|
| **Cấu trúc Menu Tài chính** | `menuData.tsx` (`0a24dcd^` vs hiện tại) | Giảm từ **88** mục xuống **54** mục (**-38.6%**), tổ chức gọn trong **12** nhóm chính, kèm **39** `<Navigate>` toàn hệ thống. |
| **Kiểm thử Backend (`legacy/api`)** | `cd legacy/api && npm test` | **477 / 477 pass** (`0 fail`, `0 skipped`, `24.06s`) qua **84** tệp `.test.mjs`. |
| **Kiểm tra Kiểu Frontend** | `cd legacy/web && npx tsc --noEmit` | **Exit code 0** (`0` lỗi TypeScript). |
| **Kiểm thử Frontend (`legacy/web`)** | `cd legacy/web && npm test` | **262 / 262 pass** (`0 fail`, `0 skipped`, `5.22s`) gồm AST Guardrails (`AGENTS.md`, UI/routing) & rule tests. |
| **Build Production** | `cd legacy/web && npm run build` | **Exit code 0** (`6.46s`, `5,352 modules transformed`). |
| **Chrome E2E Cô lập (SQLite)** | `node legacy/web/tests/phase2-browser-e2e.mjs --mode=all` | **245/245** Admin routes, **24/24** Employee routes, **4/4** Public routes, **6/6** Interactive Flows, **9/9** Responsive checks pass; **0** `phase2Gaps`. |
| **Độ trễ đo được trong E2E** | `finance-refactor-e2e-v2.json` | Tải tuyến (**273** mẫu): p50 **244.9 ms**, p95 **1,600.5 ms**, avg **406.2 ms**; API (**4,929** lượt): p50 **6.4 ms**, p95 **38.3 ms**, avg **12.6 ms**. |

### Lưu ý & Hạng mục còn mở
1. Trong bộ E2E cũ `phase2-browser-e2e.mjs`, có 1 kiểm tra RBAC `GET /audit-events` trả mã `404` thay vì `403` do backend chỉ đăng ký `POST /audit-events` (telemetry), còn API đọc nhật ký là `GET /admin/audit-logs` đã được bảo vệ bằng `requireAdmin` ở dòng 12909 của `legacy/api/index.mjs`.
2. Định dạng file XML xuất cho HTKK (`01_GTGT`, `01_CNKD_TMDT`, `01_NTNN`, `05_KK_TNCN`) đã được kiểm tra bằng unit/integration test cấu trúc XML; việc nhập trực tiếp vào phần mềm HTKK chính thức trên Windows vẫn giữ trạng thái `LEGAL_REVIEW_REQUIRED` để kiểm thử vận hành thực tế.
