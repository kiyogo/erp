import Foundation

/// Một danh sách dữ liệu quản trị: đọc từ đúng API mà bản web đang dùng.
struct AdminModule: Identifiable, Hashable {
    enum Paging: Hashable {
        /// Máy chủ trả toàn bộ, tìm kiếm trên máy.
        case none
        /// Máy chủ chia trang và tìm kiếm theo `q`.
        case server
    }

    let title: String
    let path: String
    var listKey = "data"
    var query: [String: String] = [:]
    var paging: Paging = .none
    /// Chỉ giữ bản ghi có trường này bằng (hoặc chứa) giá trị.
    var filter: [String] = []
    var form: AdminForm.Kind?

    var id: String { title + path + filter.joined() + query.keys.sorted().joined() }

    static func collection(_ title: String, _ scope: String) -> AdminModule {
        AdminModule(title: title, path: "/collections/\(scope)", paging: .server)
    }

    static func list(_ title: String, _ path: String, _ key: String = "data") -> AdminModule {
        AdminModule(title: title, path: path, listKey: key)
    }
}

struct AdminSection: Identifiable {
    let title: String
    let icon: String
    let modules: [AdminModule]
    var id: String { title }
}

enum AdminCatalog {
    static let sections: [AdminSection] = [
        AdminSection(title: "Nhân sự", icon: "person.2.fill", modules: [
            AdminModule(title: "Nhân viên", path: "/employees", paging: .server, form: .employee),
            .list("Hợp đồng lao động", "/contracts"),
            .list("Đề xuất, kiến nghị", "/employee-proposals"),
            .collection("Hội nhập", "hr_onboarding_tasks"),
            .collection("Công tác", "business_travels"),
            .collection("Đồng phục", "hr_uniforms"),
            .collection("Định biên", "hr_headcount_quotas"),
            .collection("Vị trí tuyển dụng", "hr_job_openings"),
            .collection("Ứng viên", "hr_recruitment_candidates"),
            .collection("Đào tạo", "hr_training_courses"),
            .collection("Đánh giá nhân sự", "hr_performance_reviews"),
            .collection("Chứng chỉ", "hr_certificates"),
            .collection("Khen thưởng", "hr_rewards"),
            .collection("Lịch sử nhân viên", "hr_employee_history"),
            .collection("Đơn vị tổ chức", "business_org_units")
        ]),
        AdminSection(title: "Bảo hiểm xã hội", icon: "cross.case.fill", modules: [
            .collection("Tăng giảm, điều chỉnh", "insurance_adjustments"),
            .collection("Chế độ bảo hiểm", "insurance_regimes")
        ]),
        AdminSection(title: "Chấm công", icon: "clock.fill", modules: [
            .collection("Đơn nghỉ phép", "leave_requests"),
            .collection("Đơn làm thêm giờ", "attendance_overtime"),
            .collection("Giải trình công", "attendance_explanations"),
            .collection("Cảnh báo dữ liệu", "attendance_alerts"),
            .collection("Danh mục ca", "attendance_shifts"),
            .collection("Phân ca", "attendance_shift_assignments"),
            .collection("Phân ca chi tiết", "attendance_shift_details"),
            .collection("Đăng ký ca", "attendance_shift_registrations"),
            .collection("Bảng công chi tiết", "employee_timesheets"),
            .collection("Bảng công tổng hợp", "attendance_timesheet_summary"),
            .collection("Dữ liệu chấm công", "attendance_raw_data"),
            .collection("Tổng hợp ngày nghỉ", "attendance_leave_summary"),
            .collection("Kế hoạch nghỉ phép", "attendance_leave_plans"),
            .list("Lịch nghỉ lễ", "/attendance/holidays", "holidays")
        ]),
        AdminSection(title: "Khách hàng và đối tác", icon: "person.crop.rectangle.stack.fill", modules: [
            AdminModule(title: "Khách hàng", path: "/crm/contacts", filter: ["roles", "customer"], form: .contact("customer")),
            AdminModule(title: "Nhà cung cấp", path: "/crm/contacts", filter: ["roles", "supplier"], form: .contact("supplier")),
            AdminModule(title: "Đối tác", path: "/crm/contacts", filter: ["roles", "partner"], form: .contact("partner")),
            .collection("Khuyến mại", "crm_promotions"),
            .list("Khách hàng thân thiết", "/crm/loyalty", "customers"),
            .collection("Phản hồi khách hàng", "crm_feedback"),
            .collection("Đánh giá nhà cung cấp", "crm_supplier_evaluations"),
            .collection("Chính sách hoa hồng", "crm_commission_policies"),
            .collection("Chỉ tiêu bán hàng", "crm_sales_targets")
        ]),
        AdminSection(title: "Tiền và ngân hàng", icon: "banknote.fill", modules: [
            AdminModule(title: "Thu, chi tiền", path: "/finance/cash-transactions", paging: .server, form: .cashVoucher),
            .list("Số dư tài khoản và quỹ", "/finance/payment-accounts", "accounts"),
            .list("Tài khoản ngân hàng", "/finance/bank-accounts"),
            .list("Chuyển tiền nội bộ", "/finance/internal-transfers"),
            AdminModule(title: "Đề nghị thanh toán", path: "/finance/payments", query: ["limit": "1000"]),
            .collection("Kiểm kê quỹ", "finance_cash_counts"),
            .collection("Khoản vay", "finance_loans"),
            .collection("Tạm ứng", "finance_advances"),
            .collection("Ngân sách", "finance_budgets")
        ]),
        AdminSection(title: "Mua hàng", icon: "cart.fill", modules: [
            .collection("Đề nghị mua sắm", "finance_purchase_requests"),
            AdminModule(title: "Chứng từ mua hàng", path: "/finance/documents", query: ["documentType": "purchase"]),
            .list("Hóa đơn đầu vào", "/finance/input-einvoices"),
            .list("Nhập khẩu và thuế đặc biệt", "/finance/trade/customs-vouchers", "items")
        ]),
        AdminSection(title: "Bán hàng", icon: "bag.fill", modules: [
            AdminModule(title: "Chứng từ bán hàng", path: "/finance/documents", query: ["documentType": "sale"]),
            .collection("Hóa đơn điện tử", "finance_einvoices"),
            .collection("Mẫu hóa đơn", "finance_einvoice_templates"),
            .list("Chính sách giá bán", "/finance/sales/price-policies", "items"),
            .list("Doanh thu nhận trước", "/finance/deferred-revenue", "items"),
            .list("Ca bán quầy POS", "/finance/pos/shifts", "shifts"),
            .list("Đơn bán quầy POS", "/finance/pos/shifts", "orders"),
            .list("Sàn thương mại điện tử", "/finance/ecommerce/channels", "channels"),
            .list("Bảo hành và đổi trả", "/finance/rma/tickets", "tickets"),
            .list("Hạn mức tín dụng", "/finance/credit-limits", "items")
        ]),
        AdminSection(title: "Kho hàng", icon: "shippingbox.fill", modules: [
            .collection("Danh mục hàng hóa", "finance_inventory"),
            .collection("Nhập, xuất, chuyển kho", "finance_inventory_transactions"),
            .collection("Vị trí kho", "finance_inventory_locations"),
            .list("Dự phòng giảm giá", "/finance/inventory/provisions")
        ]),
        AdminSection(title: "Tiền lương", icon: "creditcard.fill", modules: [
            .collection("Bảng lương", "finance_payroll_sheets"),
            .collection("Bảng công chuyển lương", "finance_payroll_timesheet_boards"),
            .collection("Tổng hợp công tính lương", "finance_payroll_timesheet_summaries"),
            .collection("Phiếu lương", "employee_payslips")
        ]),
        AdminSection(title: "Thuế", icon: "percent", modules: [
            .collection("Tờ khai thuế", "finance_tax"),
            .list("Giấy nộp tiền thuế", "/finance/tax/treasury-payments", "items"),
            .list("Nhà cung cấp rủi ro", "/finance/tax/risky-exposure", "matches"),
            .list("Chứng từ khấu trừ TNCN", "/finance/pit-vouchers"),
            .list("Thuế nhà thầu", "/finance/contractor-taxes"),
            .collection("Loại thuế", "finance_tax_types")
        ]),
        AdminSection(title: "Kế toán tổng hợp", icon: "book.closed.fill", modules: [
            .collection("Sổ cái", "finance_general_ledger"),
            .collection("Hệ thống tài khoản", "finance_chart_of_accounts"),
            .list("Khóa sổ kỳ", "/finance/period-locks", "months"),
            .list("Năm tài chính", "/finance/fiscal-years"),
            .list("Bút toán định kỳ", "/finance/recurring-entries", "items"),
            .list("Tỷ giá ngoại tệ", "/finance/fx-rates", "rates"),
            .list("Mã nghiệp vụ", "/finance/transaction-codes", "items"),
            .list("Mã thống kê", "/finance/stat-codes", "items"),
            .list("Số chứng từ", "/finance/voucher-numbering", "rules"),
            .collection("Giá thành", "finance_costing"),
            .list("Chi phí trả trước", "/finance/prepaid-expenses/schedule", "items"),
            .list("Kiểm kê tài sản cố định", "/finance/assets/stocktakes", "items"),
            .collection("Vốn góp cổ đông", "finance_equity"),
            .list("Lịch gửi báo cáo", "/finance/reports/schedules", "items")
        ]),
        AdminSection(title: "Tài sản", icon: "desktopcomputer", modules: [
            .collection("Danh sách tài sản", "asset_items"),
            .collection("Vật tư, linh kiện", "asset_materials"),
            .collection("Cấp phát, thu hồi", "asset_allocations"),
            .collection("Điều chuyển", "asset_transfers"),
            .collection("Sửa chữa", "asset_repairs"),
            .collection("Bảo dưỡng", "asset_maintenances"),
            .collection("Mất, hủy, thanh lý", "asset_disposals"),
            .list("Bản quyền phần mềm", "/assets/licenses"),
            .collection("Vật phẩm tiêu hao", "asset_consumables"),
            .collection("Việc cần làm", "asset_todos"),
            .collection("Kiểm kê", "asset_audits"),
            .collection("Khấu hao, phân bổ", "asset_depreciations"),
            .collection("Danh mục tài sản", "asset_systems")
        ]),
        AdminSection(title: "Quy trình", icon: "arrow.triangle.branch", modules: [
            .collection("Yêu cầu phê duyệt", "workflow_requests"),
            .collection("Danh sách quy trình", "workflow_blueprints"),
            .collection("Ủy quyền duyệt", "workflow_delegations")
        ]),
        AdminSection(title: "Phòng họp và dịch vụ", icon: "door.left.hand.open", modules: [
            .collection("Phòng họp", "meeting_rooms"),
            .collection("Lịch đặt phòng", "room_bookings"),
            .collection("Danh mục dịch vụ", "enterprise_services"),
            .collection("Cam kết SLA", "services_sla")
        ]),
        AdminSection(title: "Tài liệu", icon: "folder.fill", modules: [
            .collection("Tài liệu", "enterprise_documents"),
            .collection("Ghi chép", "doc_notes"),
            .collection("Văn thư", "doc_archives"),
            .collection("Mẫu hợp đồng", "contract_templates")
        ]),
        AdminSection(title: "Ticket", icon: "ticket.fill", modules: [
            .collection("Danh sách ticket", "tickets"),
            .collection("Sự cố", "ticket_incidents")
        ]),
        AdminSection(title: "Kế hoạch", icon: "calendar", modules: [
            .list("Nhiệm vụ", "/tasks"),
            .collection("Danh sách kế hoạch", "plan_items"),
            .collection("Tiến độ thực hiện", "plan_progress"),
            .collection("Mốc quan trọng", "plan_milestones"),
            .collection("Báo cáo kế hoạch", "plan_reports"),
            .collection("OKR, lộ trình", "plan_okrs")
        ]),
        AdminSection(title: "Quản trị hệ thống", icon: "gearshape.fill", modules: [
            AdminModule(title: "Người dùng", path: "/users", query: ["limit": "5000"], form: .user),
            .list("Nhóm quyền và vai trò", "/admin/roles/overview", "roles"),
            AdminModule(title: "Nhật ký kiểm toán", path: "/admin/audit-logs", paging: .server),
            .list("Phiên đăng nhập", "/admin/sessions"),
            .list("Tình hình sử dụng", "/admin/usage"),
            .list("Thông báo hệ thống", "/admin/system/broadcasts"),
            AdminModule(title: "Thùng rác", path: "/admin/trash", paging: .server)
        ])
    ]
}
