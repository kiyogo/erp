import Foundation

struct AdminRecord: Identifiable {
    let id: String
    let fields: [String: AnyCodableValue]

    init(_ fields: [String: AnyCodableValue], index: Int) {
        self.fields = fields
        let key = Self.key(of: fields)
        id = "\(index)-\(key)"
    }

    /// Mã dùng trong đường dẫn API.
    var key: String { Self.key(of: fields) }

    private static func key(of fields: [String: AnyCodableValue]) -> String {
        for name in ["key", "id", "code"] {
            if let value = fields[name]?.stringValue, !value.isEmpty { return value }
        }
        return ""
    }

    func text(_ key: String) -> String { fields[key]?.stringValue ?? "" }

    private func first(_ keys: [String], excluding used: [String] = []) -> String? {
        keys.lazy.map { self.text($0) }.first { !$0.isEmpty && !used.contains($0) }
    }

    var title: String {
        first(["fullName", "title", "meetingTitle", "contractTitle", "employeeName", "assetName", "partnerName", "beneficiary",
               "candidateName", "courseName", "itemName", "customerName", "supplierName", "recipientOrPayer", "orgName",
               "roomName", "action", "user", "name", "label", "accountName", "description", "category"])
            ?? fields.sorted { AdminLabels.order($0.key) < AdminLabels.order($1.key) }
                .first { AdminLabels.label($0.key) != nil && !$0.value.stringValue.isEmpty }?.value.stringValue
            ?? "Bản ghi"
    }

    var subtitle: String {
        let title = self.title
        let code = first(["employeeCode", "code", "contractCode", "assetCode", "documentCode", "travelCode", "ticketCode", "accountCode", "month"], excluding: [title])
        let extra = first(["leaveType", "position", "category", "description", "department", "module", "type"], excluding: [title, code ?? ""])
        let date = first(["date", "documentDate", "startDate", "submittedDate", "timestamp", "loginTime", "createdAt", "updatedAt"])
        return [code, extra.map { AdminValue.translate($0) }, date.map { AdminValue.date($0) ?? $0 }]
            .compactMap { $0 }.joined(separator: " • ")
    }

    var status: String {
        let value = first(["activationStatus", "status", "effectiveStatus"]) ?? ""
        return AdminValue.translate(value)
    }

    var amount: String? {
        for key in ["amount", "totalAmount", "currentBalance", "netSalary", "estimatedAmount", "balance", "value"] {
            if case .string = fields[key] { continue }
            if let number = fields[key]?.doubleValue, number != 0 || key.lowercased().contains("balance") { return AdminValue.money(number) }
        }
        return nil
    }

    func matches(_ query: String) -> Bool {
        let needle = AdminValue.fold(query)
        return needle.isEmpty || fields.values.contains { AdminValue.fold($0.stringValue).contains(needle) }
    }

    func matches(filter: [String]) -> Bool {
        guard filter.count == 2 else { return true }
        if let values = fields[filter[0]]?.arrayValue { return values.contains { $0.stringValue == filter[1] } }
        return text(filter[0]) == filter[1]
    }
}

enum AdminValue {
    private static let moneyWords = ["amount", "balance", "salary", "price", "cost", "debt", "credit", "value", "total", "income", "expense", "budget", "payable", "receivable", "tax", "fee", "revenue", "payment", "paid", "allowance", "deduction", "net", "limit"]
    private static let countWords = ["rate", "count", "days", "hours", "quantity", "year", "code", "month", "percent", "point", "number", "level"]
    private static let words: [String: String] = [
        "customer": "Khách hàng", "supplier": "Nhà cung cấp", "partner": "Đối tác", "employee": "Nhân viên",
        "sale": "Bán hàng", "purchase": "Mua hàng", "invoice": "Hóa đơn", "bank": "Ngân hàng", "petty": "Quỹ tiền mặt",
        "ADMIN": "Quản trị viên", "USER": "Nhân viên", "pending": "Chờ duyệt", "approved": "Đã duyệt", "rejected": "Từ chối",
        "completed": "Hoàn thành", "active": "Đang hoạt động", "inactive": "Ngừng hoạt động", "draft": "Bản nháp",
        "open": "Đang mở", "closed": "Đã đóng", "locked": "Đã khóa", "unlocked": "Chưa khóa", "true": "Có", "false": "Không"
    ]

    static func translate(_ raw: String) -> String { words[raw] ?? raw }

    static func fold(_ text: String) -> String {
        text.replacingOccurrences(of: "đ", with: "d").replacingOccurrences(of: "Đ", with: "D")
            .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "vi_VN"))
            .trimmingCharacters(in: .whitespaces)
    }

    static func money(_ value: Double) -> String { Formatters.formatVnd(value) }

    static func date(_ raw: String) -> String? {
        guard raw.range(of: #"^\d{4}-\d{2}-\d{2}($|[T ])"#, options: .regularExpression) != nil else { return nil }
        return raw.count > 10 ? Formatters.formatIsoTimestamp(raw) : Formatters.formatIsoDate(raw)
    }

    static func display(_ key: String, _ value: AnyCodableValue) -> String {
        switch value {
        case .int, .double:
            let number = value.doubleValue ?? 0
            let name = key.lowercased()
            if !countWords.contains(where: name.contains), moneyWords.contains(where: name.contains) { return money(number) }
            return name.contains("year") ? value.stringValue : number.formatted(.number.locale(Locale(identifier: "vi_VN")))
        case .bool(let flag):
            return flag ? "Có" : "Không"
        case .string(let text):
            return date(text) ?? translate(text)
        case .array(let items):
            let simple = items.map(\.stringValue).filter { !$0.isEmpty }
            return simple.count == items.count ? simple.map(translate).joined(separator: ", ") : ""
        case .object, .null:
            return ""
        }
    }
}
