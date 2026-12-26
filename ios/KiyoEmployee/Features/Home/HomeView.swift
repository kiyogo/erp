import SwiftUI
import Combine

struct HomeView: View {
    @Environment(AppStore.self) private var store
    @Binding var selectedTab: PortalTab
    @State private var nowTime: String = Formatters.currentTime()
    @State private var confirmClockType: String?
    @State private var showNotifications = false

    private let clockTimer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private var todayIso: String { Formatters.todayIso() }
    private var todayRecord: TimesheetRecord? {
        store.timesheets.first { $0.date.hasPrefix(todayIso) }
    }
    private var hasCheckedIn: Bool {
        guard let ci = todayRecord?.checkIn else { return false }
        return !ci.isEmpty && ci != "Chưa quẹt"
    }
    private var hasCheckedOut: Bool {
        guard let co = todayRecord?.checkOut else { return false }
        return !co.isEmpty && co != "Chưa quẹt"
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    // Employee Header Card
                    NavigationLink(destination: ProfileDetailView()) {
                        HStack(spacing: 14) {
                            ZStack {
                                Circle()
                                    .fill(Color.accentColor.opacity(0.16))
                                Text(String(store.profile.resolvedName.prefix(1)).uppercased())
                                    .font(.title2.weight(.semibold))
                                    .foregroundStyle(.tint)
                            }
                            .frame(width: 54, height: 54)

                            VStack(alignment: .leading, spacing: 4) {
                                Text(store.profile.resolvedName)
                                    .font(.headline)
                                    .foregroundStyle(.primary)
                                Text("\(store.profile.position.isEmpty ? "Nhân viên" : store.profile.position) • \(store.profile.resolvedDept)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                                HStack(spacing: 6) {
                                    Text(store.profile.resolvedCode)
                                        .font(.caption2.weight(.medium))
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 3)
                                        .background(.quaternary, in: Capsule())
                                    StatusPill(status: store.profile.status.isEmpty ? "Chính thức" : store.profile.status)
                                }
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.tertiary)
                        }
                        .padding(16)
                        .nativeGlassCard(cornerRadius: 22, interactive: true)
                    }
                    .buttonStyle(.plain)

                    // Safe Mutual-Exclusion Check-in / Check-out Card
                    VStack(spacing: 14) {
                        HStack(alignment: .top) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Chấm công hôm nay")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                                Text(nowTime)
                                    .font(.system(size: 32, weight: .semibold, design: .rounded).monospacedDigit())
                                Text(Formatters.formatIsoDate(todayIso))
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            VStack(alignment: .trailing, spacing: 4) {
                                Text("Vào: \(hasCheckedIn ? (todayRecord?.checkIn ?? "") : "Chưa vào")")
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(.tint)
                                Text("Ra: \(hasCheckedOut ? (todayRecord?.checkOut ?? "") : "Chưa ra")")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                            }
                        }

                        if !hasCheckedIn {
                            Button {
                                Haptics.impact(.medium)
                                confirmClockType = "in"
                            } label: {
                                Label("Chấm công vào ca", systemImage: "arrow.right.circle.fill")
                                    .frame(maxWidth: .infinity)
                            }
                            .nativeGlassProminentButton()
                            .controlSize(.large)
                            .disabled(store.isLoading)
                        } else if !hasCheckedOut {
                            Button {
                                Haptics.impact(.medium)
                                confirmClockType = "out"
                            } label: {
                                Label("Chấm công ra ca", systemImage: "arrow.left.circle.fill")
                                    .frame(maxWidth: .infinity)
                            }
                            .nativeGlassButton()
                            .controlSize(.large)
                            .disabled(store.isLoading)
                        } else {
                            Label(
                                "Đã hoàn tất chấm công hôm nay • \(todayRecord?.duration.isEmpty == false ? (todayRecord?.duration ?? "") : "Đã ghi nhận")",
                                systemImage: "checkmark.circle.fill"
                            )
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(.green)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(12)
                            .background(.green.opacity(0.12), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        }
                    }
                    .padding(16)
                    .nativeGlassCard(cornerRadius: 22)

                    // KPI Grid
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Tổng quan cá nhân")
                            .font(.headline)

                        AdaptiveGlassContainer(spacing: 10) {
                            let activeTasks = store.tasks.filter { $0.status != "Hoàn thành" && $0.status != "Đã hủy" }.count
                            let activeContracts = store.contracts.filter { $0.status == "Còn hiệu lực" }.count
                            let yr = Calendar.current.component(.year, from: Date())

                            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                                MetricCard(
                                    label: "Phép năm \(yr)",
                                    value: store.leaveBalance.map { "\(Formatters.formatCleanNumber($0.remaining)) ngày" } ?? "—",
                                    subtitle: store.leaveBalance.map {
                                        "Đã dùng \(Formatters.formatCleanNumber($0.used)) / \(Formatters.formatCleanNumber($0.entitled)) ngày"
                                    }
                                )
                                MetricCard(
                                    label: "Nhiệm vụ đang mở",
                                    value: "\(activeTasks)",
                                    subtitle: "Tổng \(store.tasks.count) nhiệm vụ"
                                )
                                MetricCard(
                                    label: "Thông báo mới",
                                    value: "\(store.unreadNotificationsCount)",
                                    subtitle: "Tổng \(store.notifications.count) thông báo"
                                )
                                MetricCard(
                                    label: "Hợp đồng hiệu lực",
                                    value: "\(activeContracts)",
                                    subtitle: "Tổng \(store.contracts.count) hợp đồng"
                                )
                            }
                        }
                    }

                    // Quick Shortcuts Grid
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Chức năng cổng nhân viên")
                            .font(.headline)

                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                            ShortcutTabButton(title: "Phiếu lương", icon: "banknote") { selectedTab = .finance }
                            ShortcutTabButton(title: "Nghỉ phép", icon: "calendar.badge.clock") { selectedTab = .attendance }
                            ShortcutTabButton(title: "Nhiệm vụ", icon: "checklist") { selectedTab = .work }
                            NavigationLink(destination: MeetingRoomsView()) {
                                ShortcutLabel(title: "Phòng họp", icon: "door.left.hand.open")
                            }
                            .buttonStyle(.plain)
                            NavigationLink(destination: BusinessTravelView()) {
                                ShortcutLabel(title: "Công tác", icon: "airplane.departure")
                            }
                            .buttonStyle(.plain)
                            NavigationLink(destination: AssetsView()) {
                                ShortcutLabel(title: "Tài sản giao", icon: "laptopcomputer")
                            }
                            .buttonStyle(.plain)
                            NavigationLink(destination: FilesView()) {
                                ShortcutLabel(title: "Kho tài liệu", icon: "folder")
                            }
                            .buttonStyle(.plain)
                            NavigationLink(destination: SupportTicketView()) {
                                ShortcutLabel(title: "Hỗ trợ IT", icon: "wrench.and.screwdriver")
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Trang chủ")
            .refreshable { await store.refreshHomeData() }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showNotifications = true } label: {
                        ZStack(alignment: .topTrailing) {
                            Image(systemName: "bell.fill")
                            if store.unreadNotificationsCount > 0 {
                                Circle()
                                    .fill(.red)
                                    .frame(width: 9, height: 9)
                                    .offset(x: 3, y: -3)
                            }
                        }
                    }
                }
            }
            .sheet(isPresented: $showNotifications) {
                NavigationStack {
                    NotificationsView()
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button("Đóng") { showNotifications = false }
                            }
                        }
                }
            }
            .confirmationDialog(
                confirmClockType == "in" ? "Xác nhận vào ca" : "Xác nhận ra ca",
                isPresented: Binding(get: { confirmClockType != nil }, set: { if !$0 { confirmClockType = nil } }),
                titleVisibility: .visible
            ) {
                if let type = confirmClockType {
                    Button(type == "in" ? "Xác nhận vào ca lúc \(nowTime)" : "Xác nhận ra ca lúc \(nowTime)") {
                        Task { await store.checkIn(type: type) }
                        confirmClockType = nil
                    }
                }
                Button("Hủy", role: .cancel) { confirmClockType = nil }
            } message: {
                Text(
                    confirmClockType == "in"
                    ? "Ghi nhận giờ vào ca ngày \(Formatters.formatIsoDate(todayIso))."
                    : "Bạn đã vào ca lúc \(todayRecord?.checkIn ?? ""). Thao tác ra ca không thể hoàn tác."
                )
            }
            .onReceive(clockTimer) { _ in
                nowTime = Formatters.currentTime()
            }
        }
    }
}

private struct ShortcutLabel: View {
    let title: String
    let icon: String

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: icon)
                .font(.title3)
                .foregroundStyle(.tint)
                .frame(width: 28)
            Text(title)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(.primary)
                .lineLimit(1)
            Spacer()
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 14)
        .nativeGlassCard(cornerRadius: 16, interactive: true)
    }
}

private struct ShortcutTabButton: View {
    let title: String
    let icon: String
    let action: () -> Void

    var body: some View {
        Button(action: {
            Haptics.selection()
            action()
        }) {
            ShortcutLabel(title: title, icon: icon)
        }
        .buttonStyle(.plain)
    }
}
