import SwiftUI

struct ApprovalItem: Identifiable {
    enum Kind: String, CaseIterable {
        case leave, overtime, explanation, proposal, workflow, payment, cash

        var title: String {
            switch self {
            case .leave: return "Nghỉ phép"
            case .overtime: return "Làm thêm giờ"
            case .explanation: return "Giải trình công"
            case .proposal: return "Đề xuất, kiến nghị"
            case .workflow: return "Quy trình"
            case .payment: return "Đề nghị thanh toán"
            case .cash: return "Phiếu thu chi"
            }
        }

        var path: String {
            switch self {
            case .leave: return "/collections/leave_requests"
            case .overtime: return "/collections/attendance_overtime"
            case .explanation: return "/collections/attendance_explanations"
            case .proposal: return "/employee-proposals"
            case .workflow: return "/collections/workflow_requests"
            case .payment: return "/finance/payments"
            case .cash: return "/finance/cash-transactions"
            }
        }

        var query: [String: String?] {
            self == .cash ? ["status": "Chờ duyệt", "page": "1", "limit": "1000"] : ["limit": "1000"]
        }

        var pendingStatuses: [String] {
            switch self {
            case .overtime: return ["Chờ duyệt", "Chờ phê duyệt"]
            case .workflow: return ["Chờ bạn ký duyệt"]
            default: return ["Chờ duyệt"]
            }
        }

        /// Máy chủ bắt buộc có lý do khi từ chối đề nghị thanh toán.
        var requiresReason: Bool { self == .payment }
        var acceptsNote: Bool { [.proposal, .workflow, .payment].contains(self) }
        var rejectLabel: String { self == .cash ? "Hủy phiếu" : "Từ chối" }
    }

    let kind: Kind
    let record: AdminRecord
    var id: String { "\(kind.rawValue)-\(record.key)" }
}

struct ApprovalDecision {
    var approve: Bool
    var note = ""
    var hourlyRate = 0
    var multiplier = 1.5
}

extension AppStore {
    /// Tải song song; phân hệ nào không có quyền hoặc lỗi thì trả tên phân hệ đó để màn hình báo lại.
    @discardableResult
    func loadApprovals() async -> [String] {
        let api = self.api
        var loaded: [ApprovalItem] = []
        var failed: [String] = []
        await withTaskGroup(of: (ApprovalItem.Kind, [[String: AnyCodableValue]]?).self) { group in
            for kind in ApprovalItem.Kind.allCases {
                group.addTask {
                    let body: [String: AnyCodableValue]? = try? await api.request("GET", path: "/api/v1" + kind.path, query: kind.query)
                    return (kind, body?["data"]?.arrayValue?.compactMap(\.objectValue))
                }
            }
            for await (kind, rows) in group {
                guard let rows else { failed.append(kind.title); continue }
                loaded += rows.enumerated()
                    .map { ApprovalItem(kind: kind, record: AdminRecord($0.element, index: $0.offset)) }
                    .filter { kind.pendingStatuses.contains($0.record.text("status")) }
            }
        }
        if Task.isCancelled { return [] }
        approvals = loaded
        return failed.sorted()
    }

    func decide(_ item: ApprovalItem, _ decision: ApprovalDecision, onDone: @escaping @MainActor () -> Void) async {
        let key = item.record.key
        let result = decision.approve ? "Đã duyệt" : "Từ chối"
        let base = "/api/v1" + item.kind.path + "/\(key)"
        await run(retry: { await self.decide(item, decision, onDone: onDone) }) {
            switch item.kind {
            case .leave, .explanation:
                _ = try await api.requestRaw("PATCH", path: base, jsonBody: ["patch": ["status": result]])
            case .overtime:
                let patch: [String: Any] = decision.approve
                    ? ["status": "Đã duyệt OT", "baseHourlyRate": decision.hourlyRate, "multiplier": decision.multiplier]
                    : ["status": "Từ chối"]
                _ = try await api.requestRaw("PATCH", path: base, jsonBody: ["patch": patch])
            case .proposal:
                _ = try await api.requestRaw("PATCH", path: base + "/review", jsonBody: ["status": result, "reviewNote": decision.note])
            case .workflow:
                let patch = ["decision": decision.approve ? "Đã phê duyệt" : "Từ chối", "approvalNote": decision.note]
                _ = try await api.requestRaw("PATCH", path: base, jsonBody: ["patch": patch])
            case .payment:
                _ = try await api.requestRaw("POST", path: base + (decision.approve ? "/approve" : "/reject"), jsonBody: ["reason": decision.note])
            case .cash:
                if decision.approve {
                    _ = try await api.requestRaw("POST", path: base + "/approve", jsonBody: [:])
                } else {
                    _ = try await api.requestRaw("PATCH", path: base, jsonBody: ["status": "Đã hủy"])
                }
            }
            Haptics.notify(.success)
            showToast(decision.approve ? "Đã duyệt." : (item.kind == .cash ? "Đã hủy phiếu." : "Đã từ chối."))
            approvals.removeAll { $0.id == item.id }
            onDone()
        }
    }
}

struct ApprovalsView: View {
    @Environment(AppStore.self) private var store
    @State private var loaded = false
    @State private var failed: [String] = []

    var body: some View {
        List {
            if !failed.isEmpty {
                Section {
                    Label("Không tải được: \(failed.joined(separator: ", "))", systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            ForEach(ApprovalItem.Kind.allCases, id: \.self) { kind in
                let items = store.approvals.filter { $0.kind == kind }
                if !items.isEmpty {
                    Section("\(kind.title) (\(items.count))") {
                        ForEach(items) { item in
                            NavigationLink { ApprovalDetailView(item: item) } label: { AdminRow(record: item.record) }
                        }
                    }
                }
            }
        }
        .overlay {
            if !loaded {
                ProgressView()
            } else if store.approvals.isEmpty && failed.isEmpty {
                ContentUnavailableView("Không có yêu cầu chờ duyệt", systemImage: "checkmark.seal")
            }
        }
        .navigationTitle("Duyệt yêu cầu")
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        failed = await store.loadApprovals()
        loaded = true
    }
}

private struct ApprovalDetailView: View {
    let item: ApprovalItem
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var note = ""
    @State private var hourlyRate = ""
    @State private var multiplier = 1.5
    @State private var busy = false
    @State private var confirmReject = false

    private var canApprove: Bool { item.kind != .overtime || (Int(hourlyRate) ?? 0) > 0 }
    private var canReject: Bool { !item.kind.requiresReason || !note.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(item.record.title).font(.title3.weight(.semibold))
                    if let amount = item.record.amount { Text(amount).font(.title2.weight(.semibold)).foregroundStyle(.tint) }
                    StatusPill(status: item.record.status)
                }
                .padding(.vertical, 4)
            }
            if item.kind == .overtime {
                Section("Căn cứ tính tiền làm thêm") {
                    TextField("Lương cơ sở theo giờ (đồng) *", text: $hourlyRate).keyboardType(.numberPad)
                    Picker("Hệ số", selection: $multiplier) {
                        Text("150%").tag(1.5)
                        Text("200%").tag(2.0)
                        Text("300%").tag(3.0)
                    }
                }
            }
            if item.kind.acceptsNote {
                Section(item.kind.requiresReason ? "Lý do (bắt buộc khi từ chối)" : "Ghi chú") {
                    TextField("Nhập nội dung", text: $note, axis: .vertical).lineLimit(2...5)
                }
            }
            Section {
                Button("Duyệt") { decide(approve: true) }.disabled(busy || !canApprove)
                Button(item.kind.rejectLabel, role: .destructive) { confirmReject = true }.disabled(busy || !canReject)
            }
            AdminFieldsSections(fields: item.record.fields)
        }
        .navigationTitle(item.kind.title)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            if let rate = item.record.fields["baseHourlyRate"]?.doubleValue, rate > 0 { hourlyRate = String(Int(rate)) }
            let candidates = ["requestedMultiplier", "multiplier", "minMultiplier"].compactMap { item.record.fields[$0]?.doubleValue }
            if let requested = candidates.first(where: { [1.5, 2, 3].contains($0) }) { multiplier = requested }
        }
        .confirmationDialog("\(item.kind.rejectLabel)?", isPresented: $confirmReject, titleVisibility: .visible) {
            Button(item.kind.rejectLabel, role: .destructive) { decide(approve: false) }
            Button("Đóng", role: .cancel) {}
        }
    }

    private func decide(approve: Bool) {
        busy = true
        let decision = ApprovalDecision(approve: approve, note: note, hourlyRate: Int(hourlyRate) ?? 0, multiplier: multiplier)
        Task {
            await store.decide(item, decision) { dismiss() }
            busy = false
        }
    }
}
