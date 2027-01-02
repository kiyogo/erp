import SwiftUI

struct AdminForm {
    enum Kind: Hashable {
        case employee
        case contact(String)
        case cashVoucher
        case user

        var canEdit: Bool {
            switch self {
            case .employee, .contact: return true
            case .cashVoucher, .user: return false
            }
        }
    }

    enum Input: Equatable {
        case text, phone, email, number, date
        case choice([String])
        case account
    }

    struct Field: Identifiable {
        let key: String
        let label: String
        var input: Input = .text
        var required = false
        var id: String { key }
    }

    let kind: Kind
    var record: AdminRecord?

    var title: String {
        let noun: String
        switch kind {
        case .employee: noun = "nhân viên"
        case .contact("supplier"): noun = "nhà cung cấp"
        case .contact("partner"): noun = "đối tác"
        case .contact: noun = "khách hàng"
        case .cashVoucher: noun = "phiếu thu chi"
        case .user: noun = "tài khoản"
        }
        return (record == nil ? "Thêm " : "Sửa ") + noun
    }

    var fields: [Field] {
        switch kind {
        case .employee:
            return [
                Field(key: "employeeCode", label: "Mã nhân viên", required: true),
                Field(key: "name", label: "Họ tên", required: true),
                Field(key: "email", label: "Email công việc", input: .email, required: true),
                Field(key: "phone", label: "Số điện thoại", input: .phone),
                Field(key: "department", label: "Phòng ban"),
                Field(key: "position", label: "Chức danh"),
                Field(key: "status", label: "Trạng thái", input: .choice(["Chính thức", "Thử việc"])),
                Field(key: "joinDate", label: "Ngày vào làm", input: .date)
            ].filter { record == nil || !["employeeCode", "email"].contains($0.key) }
        case .contact:
            return [
                Field(key: "name", label: "Tên", required: true),
                Field(key: "taxCode", label: "Mã số thuế"),
                Field(key: "contactPerson", label: "Người liên hệ"),
                Field(key: "phone", label: "Số điện thoại", input: .phone),
                Field(key: "email", label: "Email", input: .email),
                Field(key: "address", label: "Địa chỉ"),
                Field(key: "bankAccount", label: "Tài khoản ngân hàng"),
                Field(key: "creditLimit", label: "Hạn mức tín dụng", input: .number)
            ]
        case .cashVoucher:
            return [
                Field(key: "type", label: "Loại phiếu", input: .choice(["Thu", "Chi"]), required: true),
                Field(key: "account", label: "Tài khoản hoặc quỹ", input: .account, required: true),
                Field(key: "amount", label: "Số tiền", input: .number, required: true),
                Field(key: "category", label: "Nội dung thu chi", required: true),
                Field(key: "recipientOrPayer", label: "Người nộp hoặc nhận", required: true),
                Field(key: "date", label: "Ngày hạch toán", input: .date, required: true),
                Field(key: "debitAccount", label: "Tài khoản Nợ", input: .number),
                Field(key: "creditAccount", label: "Tài khoản Có", input: .number),
                Field(key: "note", label: "Ghi chú")
            ]
        case .user:
            return []
        }
    }
}

struct AdminFormView: View {
    let form: AdminForm
    let onSaved: () async -> Void
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var values: [String: String] = [:]
    @State private var accounts: [AdminRecord] = []
    @State private var saving = false
    @State private var error: String?

    private var missing: Bool {
        form.fields.contains { $0.required && (values[$0.key] ?? "").trimmingCharacters(in: .whitespaces).isEmpty }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    ForEach(form.fields) { field(for: $0) }
                } footer: {
                    Text(form.kind == .cashVoucher ? "Phiếu được lập ở trạng thái Chờ duyệt và chỉ duyệt được khi đã có tài khoản Nợ và Có. Mục có dấu * là bắt buộc." : "Mục có dấu * là bắt buộc.")
                }
                if let error {
                    Section { Label(error, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red) }
                }
            }
            .navigationTitle(form.title)
            .navigationBarTitleDisplayMode(.inline)
            .interactiveDismissDisabled(saving)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() }.disabled(saving) }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Lưu") { Task { await save() } }.disabled(saving || missing)
                }
            }
            .task { await prepare() }
        }
    }

    private func binding(_ key: String) -> Binding<String> {
        Binding(get: { values[key] ?? "" }, set: { values[key] = $0 })
    }

    @ViewBuilder
    private func field(for field: AdminForm.Field) -> some View {
        let label = field.required ? "\(field.label) *" : field.label
        switch field.input {
        case .choice(let options):
            Picker(label, selection: binding(field.key)) {
                ForEach(options, id: \.self) { Text($0).tag($0) }
            }
        case .account:
            Picker(label, selection: binding(field.key)) {
                Text("Chọn").tag("")
                ForEach(accounts) { Text($0.text("name")).tag($0.key) }
            }
        case .date:
            DatePicker(label, selection: Binding(
                get: { Formatters.isoToDate(values[field.key] ?? "") },
                set: { values[field.key] = Formatters.dateToIso($0) }
            ), displayedComponents: .date)
        default:
            TextField(label, text: binding(field.key))
                .keyboardType(keyboard(field.input))
                .textInputAutocapitalization(field.input == .email ? .never : .sentences)
                .autocorrectionDisabled()
        }
    }

    private func keyboard(_ input: AdminForm.Input) -> UIKeyboardType {
        switch input {
        case .phone: return .phonePad
        case .email: return .emailAddress
        case .number: return .numberPad
        default: return .default
        }
    }

    private func prepare() async {
        guard values.isEmpty else { return }
        for field in form.fields {
            if let record = form.record {
                values[field.key] = record.text(field.key)
            } else if field.input == .date {
                values[field.key] = Formatters.todayIso()
            }
            if case .choice(let options) = field.input, (values[field.key] ?? "").isEmpty { values[field.key] = options[0] }
        }
        if form.kind == .cashVoucher {
            await store.run {
                let body: [String: AnyCodableValue] = try await store.api.request("GET", path: "/api/v1/finance/payment-accounts")
                accounts = (body["accounts"]?.arrayValue ?? []).compactMap(\.objectValue).enumerated()
                    .map { AdminRecord($0.element, index: $0.offset) }
                    .filter { $0.text("status").isEmpty || $0.text("status") == "Đang hoạt động" }
                if accounts.count == 1 { values["account"] = accounts[0].key }
            }
        }
    }

    private func save() async {
        guard !saving else { return }
        saving = true
        error = nil
        defer { saving = false }

        var body: [String: Any] = [:]
        for field in form.fields {
            let value = (values[field.key] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            // Khi sửa chỉ gửi trường đã đổi để không ghi đè thay đổi của người khác.
            if let record = form.record, record.text(field.key) == value { continue }
            if field.input == .number {
                let digits = value.filter(\.isNumber)
                body[field.key] = Int(digits) ?? 0
            } else {
                body[field.key] = value
            }
        }
        if form.record != nil && body.isEmpty {
            dismiss()
            return
        }

        var method = form.record == nil ? "POST" : "PATCH"
        var path: String
        switch form.kind {
        case .employee:
            path = "/employees"
        case .contact(let type):
            path = "/crm/contacts"
            if form.record == nil { body["type"] = type } else { body = ["patch": body] }
        case .cashVoucher:
            path = "/finance/cash-transactions"
            guard let account = accounts.first(where: { $0.key == values["account"] }) else { return }
            body["account"] = account.text("name")
            body["sourceAccountId"] = account.key
            body["source"] = account.text("source")
            body["status"] = "Chờ duyệt"
            body["debitAccount"] = nil
            body["creditAccount"] = nil
            let debit = values["debitAccount"] ?? "", credit = values["creditAccount"] ?? ""
            if debit.isEmpty != credit.isEmpty {
                error = "Nhập đủ cả tài khoản Nợ và tài khoản Có, hoặc để trống cả hai."
                return
            }
            if !debit.isEmpty {
                body["journalLines"] = [["description": values["category"] ?? "", "debitAccount": debit, "creditAccount": credit, "amount": body["amount"] ?? 0]]
            }
            method = "POST"
        case .user:
            return
        }
        if let record = form.record { path += "/\(record.key)" }

        do {
            _ = try await store.api.requestRaw(method, path: "/api/v1" + path, jsonBody: body)
            Haptics.notify(.success)
            store.showToast("Đã lưu.")
            await onSaved()
            dismiss()
        } catch let failure as APIError {
            Haptics.notify(.error)
            error = failure.message
        } catch {
            self.error = "Không lưu được. Vui lòng thử lại."
        }
    }
}
