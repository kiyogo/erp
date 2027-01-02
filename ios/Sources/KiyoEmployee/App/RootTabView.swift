import SwiftUI

enum PortalTab: Hashable {
    case home, attendance, work, finance, more, approvals, management
}

struct RootTabView: View {
    @Environment(AppStore.self) private var store
    @State private var selectedTab: PortalTab = .home

    var body: some View {
        TabView(selection: $selectedTab) {
            if store.currentUser?.isAdmin == true {
                adminTabs
            } else {
                employeeTabs
            }

            MoreHubView()
                .tabItem { Label("Thêm", systemImage: "ellipsis.circle.fill") }
                .badge(store.unreadNotificationsCount)
                .tag(PortalTab.more)
        }
        .nativeLiquidTabBarBehavior()
    }

    @ViewBuilder
    private var adminTabs: some View {
        NavigationStack { AdminDashboardView(selectedTab: $selectedTab) }
            .tabItem { Label("Tổng quan", systemImage: "chart.bar.fill") }
            .tag(PortalTab.home)

        NavigationStack { ApprovalsView() }
            .tabItem { Label("Duyệt", systemImage: "checkmark.seal.fill") }
            .badge(store.approvals.count)
            .tag(PortalTab.approvals)

        NavigationStack { AdminMenuView() }
            .tabItem { Label("Quản lý", systemImage: "square.grid.2x2.fill") }
            .tag(PortalTab.management)

        WorkView()
            .tabItem { Label("Công việc", systemImage: "briefcase.fill") }
            .tag(PortalTab.work)
    }

    @ViewBuilder
    private var employeeTabs: some View {
        HomeView(selectedTab: $selectedTab)
            .tabItem { Label("Trang chủ", systemImage: "house.fill") }
            .tag(PortalTab.home)

        AttendanceView()
            .tabItem { Label("Chấm công", systemImage: "clock.fill") }
            .tag(PortalTab.attendance)

        WorkView()
            .tabItem { Label("Công việc", systemImage: "briefcase.fill") }
            .tag(PortalTab.work)

        FinanceView()
            .tabItem { Label("Lương", systemImage: "banknote.fill") }
            .tag(PortalTab.finance)
    }
}
