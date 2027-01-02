# KIYO ERP cho iPhone (`xtool` + SwiftUI Liquid Glass)

Ứng dụng iPhone native chuẩn Apple 100% (hiệu ứng kính mờ **Apple Liquid Glass iOS 26 / iOS 27**, 0 thư viện ngoài), được cấu trúc chuẩn **`xtool` (`xtool-org/xtool`)** với `Package.swift`, `xtool.yml`, `Info.plist` và `Sources/KiyoEmployee`.

## Cấu trúc chuẩn `xtool`
- `Package.swift`: Swift Package Manager manifest (`platforms: [.iOS(.v17)]`, `.library(name: "KiyoEmployee", targets: ["KiyoEmployee"])`).
- `xtool.yml`: Cấu hình ứng dụng iOS (`bundleID: vn.kiyo.erp`, `product: KiyoEmployee`, `infoPath: Info.plist`).
- `Info.plist`: Quyền Face ID, Thư viện ảnh, Camera, `UIDesignRequiresCompatibility = false` (bật full Liquid Glass iOS 26/27).
- `Sources/KiyoEmployee/`: Toàn bộ mã Swift / SwiftUI (100% framework mặc định của Apple).

## Chạy và cài trực tiếp lên iPhone bằng `xtool`
```bash
cd ios
xtool setup   # Thiết lập Darwin SDK & tài khoản Apple Developer (lần đầu)
xtool dev     # Biên dịch, ký và cài trực tiếp lên iPhone đang cắm cáp USB
```
- Chạy trên iOS Simulator (macOS): `xtool dev --simulator`
- Trên **Windows**: chạy qua WSL2 (Ubuntu) + `usbipd-win` + `usbmuxd`.
- Trên **GitHub Actions**: workflow [.github/workflows/xcode-ios-build.yml](../.github/workflows/xcode-ios-build.yml) chạy tự động trên `macos-26` (cài `xtool` + Xcode 26) và xuất file **`KiyoEmployee-iOS-v2.0.0-unsigned.ipa`**.

## Quản trị
- Quản trị viên có các tab Tổng quan, Duyệt, Quản lý, Công việc. Nhân viên được giao vai trò nghiệp vụ mở phần quản lý trong tab Thêm.
- `Features/Admin/AdminCatalog.swift` khai báo từng danh sách và API của nó; thêm màn hình mới chỉ cần thêm một dòng. `AdminLabels.swift` giữ nhãn tiếng Việt của các trường.
- Thêm và sửa: nhân viên, khách hàng, nhà cung cấp, đối tác. Lập phiếu thu chi. Khóa và mở tài khoản. Các nghiệp vụ nhập liệu khác làm trên bản web.

## Máy chủ và kiểm thử
- Dùng API của `legacy/api`, chạy với `HOST=0.0.0.0` để điện thoại kết nối được.
- `e2e/seed.mjs` tạo dữ liệu mẫu trên máy chủ thử, `e2e/*.yaml` là kịch bản Maestro. Workflow `ios-app.yml` build và chạy trên iPhone ảo.
