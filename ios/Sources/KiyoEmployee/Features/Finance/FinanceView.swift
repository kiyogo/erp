import SwiftUI

private struct PDFPreviewItem: Identifiable {
    let id = UUID()
    let title: String
    let url: URL
}

struct FinanceView: View {
    @Environment(AppStore.self) private var store
    @State private var segment = 0
    @State private var selectedPayslip: PayslipItem?
    @State private var selectedContract: ContractItem?
    @State private var pdfPreview: PDFPreviewItem?

    @State private var showPitSheet = false
    @State private var showVouchersSheet = false
    @State private var showBankSheet = false
    @State private var showSignatureSheet = false
    @State private var pitYear = Calendar.current.component(.year, from: Date())

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("Mục", selection: $segment) {
                    Text("Phiếu lương").tag(0)
                    Text("Hợp đồng").tag(1)
                    Text("Chữ ký số").tag(2)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)

                ScrollView {
                    VStack(spacing: 14) {
                        switch segment {
                        case 0: payslipsSection
                        case 1: contractsSection
                        default: signatureSection
                        }
                    }
                    .padding(16)
                }
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Lương")
            .refreshable { await loadCurrentSegment() }
            .task(id: segment) { await loadCurrentSegment() }
            .sheet(item: $selectedPayslip) { p in
                PayslipDetailSheet(payslip: p) { url in
                    selectedPayslip = nil
                    pdfPreview = PDFPreviewItem(title: "Phiếu lương \(p.month)", url: url)
                }
            }
            .sheet(item: $selectedContract) { c in
                ContractDetailSheet(contract: c) { url in
                    selectedContract = nil
                    pdfPreview = PDFPreviewItem(title: "Hợp đồng \(c.code)", url: url)
                }
            }
            .sheet(item: $pdfPreview) { item in
                PDFPreviewSheet(title: item.title, url: item.url)
            }
            .sheet(isPresented: $showPitSheet) {
                PitFinalizationSheet(year: $pitYear)
            }
            .sheet(isPresented: $showVouchersSheet) {
                PitVouchersSheet { v, url in
                    showVouchersSheet = false
                    pdfPreview = PDFPreviewItem(title: "Chứng từ \(v.series)-\(v.number)", url: url)
                }
            }
            .sheet(isPresented: $showBankSheet) {
                BankAccountsManagerSheet()
            }
            .sheet(isPresented: $showSignatureSheet) {
                SignaturePadSheet(
                    initialName: store.digisig?.signatureText?.isEmpty == false ? (store.digisig?.signatureText ?? "") : store.profile.resolvedName,
                    initialImage: store.digisig?.signatureImage
                ) { text, type, b64 in
                    Task { _ = await store.savePersonalSignature(signatureText: text, signatureType: type, imageBase64: b64) }
                }
            }
        }
    }

    private func loadCurrentSegment() async {
        switch segment {
        case 0:
            await store.loadPayslips()
            await store.loadBankAccounts()
        case 1:
            await store.loadContracts()
        default:
            await store.loadDigitalSignature()
        }
    }

    @ViewBuilder
    private var payslipsSection: some View {
        AdaptiveGlassContainer(spacing: 10) {
            HStack(spacing: 10) {
                Button {
                    Task { await store.loadPitFinalization(year: pitYear) }
                    showPitSheet = true
                } label: {
                    Text("Quyết toán thuế").frame(maxWidth: .infinity)
                }
                .nativeGlassButton()

                Button {
                    Task { await store.loadPitVouchers() }
                    showVouchersSheet = true
                } label: {
                    Text("Chứng từ thuế").frame(maxWidth: .infinity)
                }
                .nativeGlassButton()
            }
        }

        Button {
            Task { await store.loadBankAccounts() }
            showBankSheet = true
        } label: {
            Label("Quản lý tài khoản ngân hàng", systemImage: "building.columns")
                .frame(maxWidth: .infinity)
        }
        .nativeGlassButton()

        HStack {
            Text("Phiếu lương điện tử").font(.headline)
            Spacer()
        }

        if store.payslips.isEmpty {
            EmptyStateCard(systemImage: "banknote", title: "Chưa có phiếu lương nào", subtitle: "Phiếu lương đã duyệt sẽ hiển thị tại đây.")
        } else {
            ForEach(store.payslips) { item in
                let bonusAllow = item.allowance + item.resolvedBonus + item.overtimePay
                let deduct = item.insuranceDeduction + item.resolvedTax
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("Kỳ lương \(item.month)").font(.headline)
                        Spacer()
                        StatusPill(status: item.status.isEmpty ? "Đã chốt" : item.status)
                    }
                    Text("Thực lĩnh: \(Formatters.formatVnd(item.netSalary))")
                        .font(.title2.weight(.bold))
                        .foregroundStyle(.tint)

                    InfoRow(label: "Lương cơ bản", value: Formatters.formatVnd(item.resolvedBasic))
                    InfoRow(label: "Phụ cấp và thưởng", value: "+\(Formatters.formatVnd(bonusAllow))")
                    InfoRow(label: "Bảo hiểm và thuế", value: "-\(Formatters.formatVnd(deduct))")

                    HStack(spacing: 10) {
                        Button {
                            selectedPayslip = item
                        } label: {
                            Text("Xem chi tiết").frame(maxWidth: .infinity)
                        }
                        .nativeGlassButton()

                        if !item.isConfirmed {
                            Button {
                                Task { await store.confirmPayslip(key: item.id) }
                            } label: {
                                Text("Xác nhận lương").frame(maxWidth: .infinity)
                            }
                            .nativeGlassProminentButton()
                        } else {
                            Button {
                                if let url = PDFExporter.exportPayslipPDF(company: store.companyIdentity, profile: store.profile, payslip: item) {
                                    pdfPreview = PDFPreviewItem(title: "Phiếu lương \(item.month)", url: url)
                                }
                            } label: {
                                Label("Xuất PDF", systemImage: "doc.richtext").frame(maxWidth: .infinity)
                            }
                            .nativeGlassProminentButton()
                        }
                    }
                    .padding(.top, 4)
                }
                .padding(16)
                .nativeGlassCard(cornerRadius: 20)
            }
        }
    }

    @ViewBuilder
    private var contractsSection: some View {
        HStack {
            Text("Hợp đồng lao động").font(.headline)
            Spacer()
        }
        if store.contracts.isEmpty {
            EmptyStateCard(systemImage: "doc.text", title: "Chưa có hợp đồng nào", subtitle: "Các hợp đồng lao động và phụ lục của bạn sẽ hiển thị tại đây.")
        } else {
            ForEach(store.contracts) { c in
                Button { selectedContract = c } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(c.code).font(.caption.weight(.semibold)).foregroundStyle(.tint)
                            Spacer()
                            StatusPill(status: c.status.isEmpty ? "Chờ ký" : c.status)
                        }
                        Text(c.name.isEmpty ? c.type : c.name).font(.headline).foregroundStyle(.primary)
                        Text("\(c.position) • \(c.department)").font(.caption).foregroundStyle(.secondary)
                        Text("Thời hạn: \(Formatters.formatIsoDate(c.startDate)) → \(c.endDate.isEmpty ? "Không thời hạn" : Formatters.formatIsoDate(c.endDate))")
                            .font(.caption).foregroundStyle(.secondary)
                        HStack {
                            Text("Lương: \(Formatters.formatVnd(c.resolvedSalary))").font(.caption.weight(.semibold)).foregroundStyle(.tint)
                            Spacer()
                            Text("NLĐ: \(c.employeeSignStatus ?? "Chưa ký")").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    .padding(14)
                    .nativeGlassCard(cornerRadius: 18, interactive: true)
                }
                .buttonStyle(.plain)
            }
        }
    }

    @ViewBuilder
    private var signatureSection: some View {
        let digisig = store.digisig
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Chữ ký số cá nhân").font(.headline)
                Spacer()
                StatusPill(status: digisig?.status ?? "Chưa cấp CA")
            }
            Base64SignaturePreview(
                dataUri: digisig?.signatureImage,
                fallbackText: digisig?.signatureText?.isEmpty == false ? (digisig?.signatureText ?? "") : store.profile.resolvedName
            )
            InfoRow(label: "Số chứng thư", value: digisig?.certNumber ?? "Chưa được cấp")
            InfoRow(label: "Nhà cung cấp", value: digisig?.provider ?? "Chưa kết nối CA")
            Button { showSignatureSheet = true } label: {
                Label("Tùy chỉnh mẫu chữ ký", systemImage: "signature").frame(maxWidth: .infinity)
            }
            .nativeGlassProminentButton()
        }
        .padding(16)
        .nativeGlassCard(cornerRadius: 20)

        if let pk = store.passkeys {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Yêu cầu khóa truy cập khi ký số").font(.subheadline.weight(.medium))
                    Text("Hiện có \(pk.passkeys.count) khóa truy cập đã đăng ký").font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Toggle("", isOn: Binding(
                    get: { pk.policy.requireForSigning },
                    set: { next in Task { await store.setPasskeySigningPolicy(next) } }
                ))
                .labelsHidden()
            }
            .padding(14)
            .nativeGlassCard(cornerRadius: 18)
        }

        HStack {
            Text("Lịch sử ký số").font(.headline)
            Spacer()
        }
        if store.signingLogs.isEmpty {
            EmptyStateCard(systemImage: "checkmark.seal", title: "Chưa có lịch sử ký số", subtitle: "Các văn bản và hợp đồng bạn đã ký sẽ được ghi nhận tại đây.")
        } else {
            ForEach(store.signingLogs) { log in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(log.resolvedDocName).font(.subheadline.weight(.semibold))
                        Spacer()
                        StatusPill(status: log.status.isEmpty ? "Thành công" : log.status)
                    }
                    Text("\(log.docType ?? "") • \(log.timestamp)").font(.caption).foregroundStyle(.secondary)
                }
                .padding(14)
                .nativeGlassCard(cornerRadius: 16)
            }
        }
    }
}

private struct PayslipDetailSheet: View {
    let payslip: PayslipItem
    let onOpenPDF: (URL) -> Void
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section("Thu nhập") {
                    InfoRow(label: "Lương cơ bản", value: Formatters.formatVnd(payslip.resolvedBasic))
                    if let wd = payslip.workDays {
                        InfoRow(label: "Ngày công thực tế", value: "\(Formatters.formatCleanNumber(wd)) ngày")
                    }
                    InfoRow(label: "Phụ cấp", value: Formatters.formatVnd(payslip.allowance))
                    InfoRow(label: "Thưởng KPI", value: Formatters.formatVnd(payslip.resolvedBonus))
                    InfoRow(label: "Làm thêm giờ", value: Formatters.formatVnd(payslip.overtimePay))
                    InfoRow(label: "Tổng thu nhập gộp", value: Formatters.formatVnd(payslip.grossIncome))
                }
                Section("Khấu trừ và thực lĩnh") {
                    InfoRow(label: "Bảo hiểm bắt buộc", value: "-\(Formatters.formatVnd(payslip.insuranceDeduction))")
                    InfoRow(label: "Thuế TNCN khấu trừ", value: "-\(Formatters.formatVnd(payslip.resolvedTax))")
                    InfoRow(label: "Tổng thực lĩnh", value: Formatters.formatVnd(payslip.netSalary))
                    InfoRow(label: "Trạng thái", value: payslip.status)
                    InfoRow(label: "Xác nhận cá nhân", value: payslip.isConfirmed ? "Đã xác nhận lúc \(Formatters.formatIsoTimestamp(payslip.signedDate))" : "Chưa xác nhận")
                }
                Section {
                    Button {
                        if let url = PDFExporter.exportPayslipPDF(company: store.companyIdentity, profile: store.profile, payslip: payslip) {
                            onOpenPDF(url)
                        }
                    } label: {
                        Label("Xem và chia sẻ PDF phiếu lương", systemImage: "doc.richtext")
                    }
                    if !payslip.isConfirmed {
                        Button("Xác nhận phiếu lương") {
                            Task {
                                await store.confirmPayslip(key: payslip.id)
                                dismiss()
                            }
                        }
                    }
                }
            }
            .navigationTitle("Phiếu lương \(payslip.month)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() } } }
        }
    }
}

private struct ContractDetailSheet: View {
    let contract: ContractItem
    let onOpenPDF: (URL) -> Void
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section("Thông tin hợp đồng") {
                    StatusPill(status: contract.status)
                    InfoRow(label: "Số hợp đồng", value: contract.code)
                    InfoRow(label: "Loại hợp đồng", value: contract.type)
                    InfoRow(label: "Phòng ban", value: contract.department)
                    InfoRow(label: "Chức vụ", value: contract.position)
                    InfoRow(label: "Hiệu lực từ", value: Formatters.formatIsoDate(contract.startDate))
                    InfoRow(label: "Đến ngày", value: contract.endDate.isEmpty ? "Không thời hạn" : Formatters.formatIsoDate(contract.endDate))
                    InfoRow(label: "Mức lương", value: Formatters.formatVnd(contract.resolvedSalary))
                    InfoRow(label: "Phụ cấp", value: Formatters.formatVnd(contract.allowance))
                }
                Section("Chữ ký điện tử") {
                    InfoRow(label: "Người lao động", value: contract.employeeSignStatus ?? "Chưa ký")
                    InfoRow(label: "Doanh nghiệp", value: contract.companySignStatus ?? "Chưa ký")
                }
                Section {
                    Button {
                        if let url = PDFExporter.exportContractPDF(company: store.companyIdentity, profile: store.profile, contract: contract) {
                            onOpenPDF(url)
                        }
                    } label: {
                        Label("Xem và chia sẻ PDF hợp đồng", systemImage: "doc.richtext")
                    }
                    if !contract.employeeSigned {
                        Button("Ký xác nhận hợp đồng") {
                            let cert = "\(store.profile.resolvedName) - CCCD \(store.profile.idNumber.isEmpty ? "Điện tử" : store.profile.idNumber)"
                            Task {
                                if await store.signContract(contract, certName: cert) { dismiss() }
                            }
                        }
                    }
                }
            }
            .navigationTitle(contract.name.isEmpty ? contract.code : contract.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() } } }
        }
    }
}

private struct PitFinalizationSheet: View {
    @Binding var year: Int
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var onlyIncome = true

    var body: some View {
        let curYear = Calendar.current.component(.year, from: Date())
        NavigationStack {
            List {
                Picker("Năm quyết toán", selection: $year) {
                    Text("Năm \(curYear - 1)").tag(curYear - 1)
                    Text("Năm \(curYear)").tag(curYear)
                }
                .pickerStyle(.segmented)
                .onChange(of: year) { _, yr in Task { await store.loadPitFinalization(year: yr) } }

                if let pit = store.pitFinalization {
                    Section("Số liệu quyết toán năm \(year)") {
                        InfoRow(label: "Số tháng đã chốt", value: "\(pit.months) tháng")
                        InfoRow(label: "Tổng thu nhập chịu thuế", value: Formatters.formatVnd(pit.totalIncome))
                        InfoRow(label: "Thu nhập miễn thuế", value: Formatters.formatVnd(pit.exemptIncome))
                        InfoRow(label: "Bảo hiểm bắt buộc", value: Formatters.formatVnd(pit.insurance))
                        InfoRow(label: "Giảm trừ bản thân", value: Formatters.formatVnd(pit.personalDeduction))
                        InfoRow(label: "Giảm trừ phụ thuộc", value: Formatters.formatVnd(pit.dependentDeduction))
                        InfoRow(label: "Thu nhập tính thuế", value: Formatters.formatVnd(pit.taxableIncome))
                        InfoRow(label: "Thuế phải nộp cả năm", value: Formatters.formatVnd(pit.annualTax))
                        InfoRow(label: "Thuế đã khấu trừ", value: Formatters.formatVnd(pit.withheld))
                        InfoRow(label: pit.result.isEmpty ? "Chênh lệch" : pit.result, value: Formatters.formatVnd(abs(pit.difference)))
                    }
                    Section("Ủy quyền quyết toán") {
                        if pit.authorization?.authorized == true {
                            Text("Đã ủy quyền doanh nghiệp quyết toán thay vào ngày \(Formatters.formatIsoDate(pit.authorization?.at)).")
                                .foregroundStyle(.green)
                        } else if !pit.authorizationProblems.isEmpty {
                            Text("Không đủ điều kiện ủy quyền: \(pit.authorizationProblems.joined(separator: "; "))")
                                .foregroundStyle(.red)
                        } else {
                            Toggle("Cam kết chỉ có thu nhập tại doanh nghiệp theo mẫu 08/UQ-QTT-TNCN", isOn: $onlyIncome)
                            Button("Ủy quyền doanh nghiệp quyết toán") {
                                Task { await store.authorizePitFinalization(year: year, onlyIncome: onlyIncome) }
                            }
                            .disabled(!onlyIncome)
                        }
                    }
                } else {
                    Text("Chưa có dữ liệu quyết toán cho năm \(year).")
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Quyết toán thuế TNCN")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() } } }
        }
    }
}

private struct PitVouchersSheet: View {
    let onExportPDF: (PitVoucherItem, URL) -> Void
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if store.pitVouchers.isEmpty {
                    Text("Chưa có chứng từ khấu trừ thuế nào.")
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(store.pitVouchers) { v in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text("\(v.series)-\(v.number)").font(.headline)
                                Spacer()
                                StatusPill(status: v.status)
                            }
                            Text("Kỳ: \(v.paymentPeriod)").font(.caption)
                            Text("Thu nhập chịu thuế: \(Formatters.formatVnd(v.taxableIncome))").font(.caption)
                            Text("Thuế đã khấu trừ: \(Formatters.formatVnd(v.taxWithheld))").font(.caption.weight(.semibold)).foregroundStyle(.tint)
                            Button {
                                if let url = PDFExporter.exportPitVoucherPDF(company: store.companyIdentity, profile: store.profile, voucher: v) {
                                    onExportPDF(v, url)
                                }
                            } label: {
                                Label("Xuất PDF chứng từ", systemImage: "doc.richtext")
                            }
                            .font(.subheadline)
                        }
                    }
                }
            }
            .navigationTitle("Chứng từ thuế TNCN")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() } } }
        }
    }
}

private struct BankAccountsManagerSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var showForm = false
    @State private var editing: EmployeeBankAccount?
    @State private var bankName = ""
    @State private var accNum = ""
    @State private var holder = ""
    @State private var branch = ""
    @State private var reason = ""

    var body: some View {
        NavigationStack {
            List {
                if !store.profile.bankAccount.isEmpty {
                    Section("Tài khoản hiện đang sử dụng") {
                        InfoRow(label: "Ngân hàng", value: store.profile.bankName)
                        InfoRow(label: "Số tài khoản", value: store.profile.bankAccount)
                        InfoRow(label: "Chủ tài khoản", value: store.profile.accountHolder)
                    }
                }
                Section("Yêu cầu đã gửi") {
                    if store.bankAccounts.isEmpty {
                        Text("Chưa có yêu cầu thay đổi tài khoản nào.").foregroundStyle(.secondary)
                    } else {
                        ForEach(store.bankAccounts) { acc in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(acc.bankName).font(.headline)
                                    Spacer()
                                    StatusPill(status: acc.status)
                                }
                                Text("\(acc.accountNumber) • \(acc.accountHolder)").font(.subheadline)
                                HStack {
                                    Spacer()
                                    Button("Sửa") {
                                        editing = acc
                                        bankName = acc.bankName; accNum = acc.accountNumber
                                        holder = acc.accountHolder; branch = acc.branch; reason = acc.reason
                                        showForm = true
                                    }
                                    Button("Xóa", role: .destructive) {
                                        Task { await store.deleteBankAccount(key: acc.key) }
                                    }
                                }
                                .font(.subheadline)
                            }
                        }
                    }
                }
            }
            .navigationTitle("Tài khoản ngân hàng")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() } }
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        editing = nil
                        bankName = store.profile.bankName
                        accNum = store.profile.bankAccount
                        holder = store.profile.accountHolder.isEmpty ? store.profile.resolvedName.uppercased() : store.profile.accountHolder
                        branch = ""; reason = ""
                        showForm = true
                    } label: { Image(systemName: "plus") }
                }
            }
            .sheet(isPresented: $showForm) {
                NavigationStack {
                    Form {
                        TextField("Tên ngân hàng", text: $bankName)
                        TextField("Số tài khoản", text: $accNum)
                        TextField("Tên chủ tài khoản viết hoa", text: $holder)
                        TextField("Chi nhánh", text: $branch)
                        TextField("Lý do thay đổi", text: $reason)
                    }
                    .navigationTitle(editing != nil ? "Sửa tài khoản" : "Thêm tài khoản")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("Hủy") { showForm = false } }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Gửi duyệt") {
                                Task {
                                    if await store.saveBankAccount(editingKey: editing?.key, bankName: bankName, accountNumber: accNum, accountHolder: holder, branch: branch, reason: reason) {
                                        showForm = false
                                    }
                                }
                            }
                            .disabled(bankName.isEmpty || accNum.isEmpty || holder.isEmpty)
                        }
                    }
                }
            }
        }
    }
}
