# Cổng Nhân Viên — Ứng Dụng iPhone Native (Swift / SwiftUI Liquid Glass)

Ứng dụng iPhone native chuẩn Apple 100%, biên dịch bằng **Xcode 26 trên GitHub Actions (`macos-26`)**, sử dụng **hoàn toàn các framework mặc định của Apple** (không dùng bất kỳ thư viện bên thứ ba nào).

## Công nghệ Apple Native 100%
- **Swift & SwiftUI (iOS 26 / iOS 27 Liquid Glass)**:
  - `GlassEffectContainer`, `.glassEffect(.regular.interactive(), in: ...)`, `.buttonStyle(.glassProminent)`, `.buttonStyle(.glass)`, `.tabBarMinimizeBehavior(.onScrollDown)`
  - Tự động tương thích mượt trên iOS 17/18 qua `.ultraThinMaterial` của Apple
- **100% Apple Frameworks**: `SwiftUI`, `Observation`, `Foundation` (`URLSession` async/await), `Security` (Keychain), `LocalAuthentication` (Face ID / Touch ID), `PDFKit` & `UIGraphicsPDFRenderer`, `PhotosUI` (`PhotosPicker`), `UniformTypeIdentifiers` (`fileImporter`), `UIKit` Haptics.

## Build bằng Xcode 26 trên GitHub Actions
Workflow có sẵn tại [.github/workflows/xcode-ios-build.yml](.github/workflows/xcode-ios-build.yml):
1. Tự chạy trên runner **`macos-26`** (Apple Silicon + **Xcode 26**).
2. Sinh dự án Xcode từ `project.yml` bằng `XcodeGen`.
3. Biên dịch kiểm chứng cho iOS Simulator (`arm64`) và iPhone thật (`iphoneos` Release).
4. Đóng gói và tải lên artifact **`KiyoEmployee-iOS-IPA`** (`KiyoEmployee-iOS-v2.0.0-unsigned.ipa`) để cài trực tiếp lên iPhone qua AltStore / SideStore / Sideloadly hoặc ký chứng chỉ Apple Developer lên TestFlight / App Store.
