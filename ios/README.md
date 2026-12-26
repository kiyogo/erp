# Cổng Nhân Viên — iOS Native App (`xtool` + SwiftUI Liquid Glass)

Ứng dụng iPhone native chuẩn Apple 100% (hiệu ứng kính mờ **Apple Liquid Glass iOS 26 / iOS 27**, 0 thư viện ngoài), được cấu trúc chuẩn **`xtool` (`xtool-org/xtool`)** với `Package.swift`, `xtool.yml`, `Info.plist` và `Sources/KiyoEmployee`.

## Cấu trúc chuẩn `xtool`
- `Package.swift`: Swift Package Manager manifest (`platforms: [.iOS(.v17)]`, `.library(name: "KiyoEmployee", targets: ["KiyoEmployee"])`).
- `xtool.yml`: Cấu hình ứng dụng iOS (`bundleID: vn.kiyo.employee`, `product: KiyoEmployee`, `infoPath: Info.plist`).
- `Info.plist`: Quyền Face ID, Thư viện ảnh, Camera, `UIDesignRequiresCompatibility = false` (bật full Liquid Glass iOS 26/27).
- `Sources/KiyoEmployee/`: Toàn bộ 20 tệp Swift / SwiftUI (100% framework mặc định của Apple).

## Chạy và cài trực tiếp lên iPhone bằng `xtool`
```bash
cd ios
xtool setup   # Thiết lập Darwin SDK & tài khoản Apple Developer (lần đầu)
xtool dev     # Biên dịch, ký và cài trực tiếp lên iPhone đang cắm cáp USB
```
- Chạy trên iOS Simulator (macOS): `xtool dev --simulator`
- Trên **Windows**: chạy qua WSL2 (Ubuntu) + `usbipd-win` + `usbmuxd`.
- Trên **GitHub Actions**: workflow [.github/workflows/xcode-ios-build.yml](../.github/workflows/xcode-ios-build.yml) chạy tự động trên `macos-26` (cài `xtool` + Xcode 26) và xuất file **`KiyoEmployee-iOS-v2.0.0-unsigned.ipa`**.
