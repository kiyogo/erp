import SwiftUI

enum PortalTab: Hashable {
    case home, attendance, work, finance, more
}

struct RootTabView: View {
    @Environment(AppStore.self) private var store
    @State private var selectedTab: PortalTab = .home

    var body: some View {
        TabView(selection: $selectedTab) {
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

            MoreHubView()
                .tabItem { Label("Thêm", systemImage: "square.grid.2x2.fill") }
                .badge(store.unreadNotificationsCount > 0 ? store.unreadNotificationsCount : 0)
                .tag(PortalTab.more)
        }
        .nativeLiquidTabBarBehavior()
    }
}
