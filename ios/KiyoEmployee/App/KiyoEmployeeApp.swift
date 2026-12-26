import SwiftUI

@main
struct KiyoEmployeeApp: App {
    @State private var store = AppStore()
    @State private var unlocked: Bool = true
    @State private var didCheckBiometric = false

    private var colorScheme: ColorScheme? {
        switch store.appearance {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }

    var body: some Scene {
        WindowGroup {
            ZStack(alignment: .bottom) {
                if !unlocked {
                    BiometricLockView {
                        Task {
                            unlocked = await BiometricAuth.authenticate()
                        }
                    }
                } else {
                    switch store.authState {
                    case .checking:
                        ProgressView("Đang tải phiên làm việc...")
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    case .unauthenticated, .mfaChallenge:
                        LoginView()
                    case .authenticated:
                        RootTabView()
                    }
                }

                if let toast = store.toastMessage {
                    ToastOverlayBanner(message: toast)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(.snappy, value: store.toastMessage)
            .environment(store)
            .preferredColorScheme(colorScheme)
            .sheet(item: $store.activeChallenge) { ch in
                SecurityChallengeSheet(challenge: ch) { secret in
                    store.submitChallenge(secret: secret)
                }
            }
            .task {
                if !didCheckBiometric {
                    didCheckBiometric = true
                    if store.biometricEnabled && store.store.getToken() != nil {
                        unlocked = false
                        unlocked = await BiometricAuth.authenticate()
                    }
                    await store.restoreSession()
                }
            }
        }
    }
}

private struct BiometricLockView: View {
    let onUnlock: () -> Void

    var body: some View {
        VStack(spacing: 20) {
            Image(systemName: BiometricAuth.biometrySystemImage)
                .font(.system(size: 56))
                .foregroundStyle(.tint)
            Text("Ứng dụng đang được khóa")
                .font(.title2.weight(.semibold))
            Text("Xác thực bằng \(BiometricAuth.biometryLabel) để tiếp tục")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Button("Mở khóa bằng \(BiometricAuth.biometryLabel)", action: onUnlock)
                .nativeGlassProminentButton()
                .controlSize(.large)
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemGroupedBackground))
    }
}
