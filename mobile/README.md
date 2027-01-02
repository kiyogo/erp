# KIYO ERP cho Android và iOS

Ứng dụng đóng gói web `legacy/web` bằng Capacitor. Mã nguồn web không bị sửa: `scripts/build-web.mjs` dựng web vào `www/` và gắn thêm cầu nối trong `src/`. Web thay đổi thì chỉ cần chạy lại build.

## Máy chủ

- Người dùng nhập địa chỉ ERP ở lần mở đầu tiên, và đổi bằng nút Máy chủ ở màn đăng nhập. Không ghi giao thức thì IP và tên máy nội bộ dùng `http`, tên miền dùng `https`.
- Máy chủ API phải nghe ở `HOST=0.0.0.0` để điện thoại kết nối được.
- iPhone cần thêm `capacitor://localhost` vào biến `CORS_ORIGIN` của `legacy/api`. Android không cần.

## Lệnh

```bash
npm ci --prefix ../legacy/web && npm ci
npm test
npm run sync
```

Sau đó mở `android/` bằng Android Studio hoặc `ios/App/App.xcodeproj` bằng Xcode. Workflow `.github/workflows/mobile-app.yml` build và thử cả hai trên máy ảo.

## Ký bản Android

Workflow cần hai secret `KIYO_KEYSTORE_BASE64` (tệp PKCS12, alias `kiyo-erp`) và `KIYO_KEYSTORE_PASSWORD`. Mất khóa này thì không phát hành được bản cập nhật cài đè lên bản cũ.

## Giới hạn

- Đăng nhập Google và khóa truy cập (passkey) không hoạt động trong ứng dụng nên được ẩn.
- Chưa có thông báo đẩy vì máy chủ chưa có phần gửi.
- Đổi icon: đặt `assets/logo.png` (1024x1024) rồi chạy `node scripts/make-icons.mjs`.
