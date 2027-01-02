import Charts
import SwiftUI

struct AdminDashboardView: View {
    @Environment(AppStore.self) private var store
    @Binding var selectedTab: PortalTab
    @State private var stats: [String: AnyCodableValue] = [:]
    @State private var finance: [String: AnyCodableValue] = [:]
    @State private var loaded = false

    private struct Flow: Identifiable {
        let id = UUID()
        let kind: String
        let amount: Double
    }

    private var flows: [Flow] {
        [Flow(kind: "Thu", amount: number("monthlyRevenue")), Flow(kind: "Chi", amount: number("monthlyExpense"))]
    }

    private var documents: [String: AnyCodableValue] { finance["documents"]?.objectValue ?? [:] }
    private func number(_ key: String) -> Double { stats[key]?.doubleValue ?? 0 }
    private func count(_ key: String) -> String { String(Int(number(key))) }

    var body: some View {
        List {
            if loaded && !stats.isEmpty {
                Section {
                    Button { selectedTab = .approvals } label: {
                        HStack {
                            Label("Yêu cầu chờ duyệt", systemImage: "checkmark.seal")
                            Spacer()
                            Text("\(store.approvals.count)").font(.headline).monospacedDigit()
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                        }
                    }
                    .foregroundStyle(.primary)
                }
                Section("Thu chi tháng này") {
                    if flows.contains(where: { $0.amount > 0 }) {
                        Chart(flows) { flow in
                            BarMark(x: .value("Số tiền", flow.amount), y: .value("Loại", flow.kind))
                                .foregroundStyle(flow.kind == "Thu" ? Color.green : Color.orange)
                                .cornerRadius(4)
                        }
                        .chartXAxis(.hidden)
                        .frame(height: 90)
                        .accessibilityHidden(true)
                    }
                    InfoRow(label: "Thu", value: Formatters.formatVnd(number("monthlyRevenue")))
                    InfoRow(label: "Chi", value: Formatters.formatVnd(number("monthlyExpense")))
                }
                if !documents.isEmpty {
                    Section("Công nợ") {
                        InfoRow(label: "Phải thu", value: money("receivable"))
                        InfoRow(label: "Phải thu quá hạn", value: money("overdueReceivable"))
                        InfoRow(label: "Phải trả", value: money("payable"))
                        InfoRow(label: "Phải trả quá hạn", value: money("overduePayable"))
                    }
                }
                Section("Nhân sự và tài khoản") {
                    InfoRow(label: "Nhân viên", value: count("totalEmployees"))
                    InfoRow(label: "Nhân viên mới tháng này", value: count("newEmployeesThisMonth"))
                    InfoRow(label: "Tài khoản đang hoạt động", value: "\(count("activeUsers"))/\(count("totalUsers"))")
                }
                recentActivity
            }
        }
        .overlay {
            if !loaded {
                ProgressView()
            } else if stats.isEmpty {
                ContentUnavailableView {
                    Label("Không tải được tổng quan", systemImage: "exclamationmark.triangle")
                } description: {
                    Text("Kiểm tra kết nối tới máy chủ \(store.serverUrl).")
                } actions: {
                    Button("Thử lại") { Task { await load() } }.nativeGlassButton()
                }
            }
        }
        .navigationTitle(store.companyIdentity.companyName.isEmpty ? "Tổng quan" : store.companyIdentity.companyName)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                NavigationLink { NotificationsView() } label: {
                    Label("Thông báo", systemImage: store.unreadNotificationsCount > 0 ? "bell.badge" : "bell")
                }
            }
        }
        .task { await load() }
        .refreshable { await load() }
    }

    @ViewBuilder
    private var recentActivity: some View {
        let logs = (stats["recentAuditLogs"]?.arrayValue ?? []).compactMap(\.objectValue)
        if !logs.isEmpty {
            Section("Hoạt động gần đây") {
                ForEach(Array(logs.enumerated()), id: \.offset) { _, log in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(log["action"]?.stringValue ?? "").font(.subheadline)
                        Text(log["time"]?.stringValue ?? "").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
    }

    private func money(_ key: String) -> String { Formatters.formatVnd(documents[key]?.doubleValue ?? 0) }

    private func load() async {
        async let approvals: [String] = store.loadApprovals()
        await store.run {
            stats = try await store.api.request("GET", path: "/api/v1/dashboard/stats")
        }
        await store.run(silent: true) {
            finance = try await store.api.request("GET", path: "/api/v1/finance/overview")
        }
        _ = await approvals
        loaded = true
    }
}
