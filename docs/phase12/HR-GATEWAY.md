# KIYOVN · Đầu nối tuyển dụng và BHXH

## Phạm vi

| Nguồn | Hỗ trợ | Điều kiện |
|---|---|---|
| Trang tuyển dụng KIYOVN | Đọc vị trí, ứng tuyển và đính kèm tệp | API công khai hiện có |
| Website đối tác theo giao thức bên dưới | Nhận hồ sơ, ánh xạ tin, chống trùng và xem nguồn trong Kho CV | Máy chủ đối tác ký yêu cầu và giữ khóa riêng |
| TopCV, VietnamWorks, CareerViet, LinkedIn, Indeed và nền tảng khác | Chưa xác minh kết nối riêng | Cần quyền API, tài liệu trường dữ liệu và bộ chuyển đổi theo hợp đồng từng bên |
| BHXH qua đơn vị trung gian | Gửi tệp do người dùng chọn và nhận phản hồi theo giao thức KIYOVN | Cần đối tác hỗ trợ hợp đồng này hoặc dịch vụ chuyển đổi riêng |
| Cổng BHXH Việt Nam, VNPT, Viettel, EFY và các I-VAN khác | Chưa có xác nhận kết nối trực tiếp | Đối tác cấp môi trường, giao thức ký, mã đơn vị, hồ sơ mẫu và quyền dịch vụ |

Tham khảo [dịch vụ đồng bộ CV của TopCV](https://tuyendung.topcv.vn/help/cac-cau-hoi-thuong-gap/dich-vu-api/). Không dán URL KIYOVN trực tiếp vào trang cấu hình của nhà cung cấp khi chưa kiểm tra định dạng và cách xác thực của họ.

## Chạy thử trong mạng riêng

Dùng Node 24, một tiến trình và một kho SQLite riêng cho mỗi pháp nhân, gắn với đúng một API ERP đơn pháp nhân. Không dùng chung một API đa pháp nhân khi chưa bổ sung kiểm tra ràng buộc người dùng theo đơn vị. Chạy npm ci ở legacy/web sau khi nhận bản cập nhật.

Tạo tệp cấu hình riêng bên ngoài repo, quyền 0600. Thay thế từng chuỗi giữ chỗ bằng khóa ngẫu nhiên độc lập ít nhất 32 byte. Giữ enabled ở false trong khi chưa xác minh dịch vụ đích. Thư mục chứa file phải tồn tại và chỉ tài khoản chạy dịch vụ được đọc.

```json
{
  "company":"demo",
  "erp":"http://127.0.0.1:3001/api/v1",
  "port":9187,
  "file":"/var/lib/kiyovn-demo/hr.sqlite",
  "partners":{
    "portal":{"type":"cv","secret":"<CV_SECRET>","jobs":{"qa":"job-browser-qa"}},
    "ivan-demo":{"type":"insurance","enabled":false,"secret":"<INSURANCE_SECRET>","endpoint":"https://partner.invalid/v1/filings"}
  }
}
```

```bash
cd legacy/api
HR_GATEWAY_CONFIG=/etc/kiyovn-demo/hr.json node hrGateway.mjs
```

Vite thử nghiệm dùng VITE_API_URL=/api/v1, KIYO_API_TARGET=http://127.0.0.1:3001 và KIYO_HR_BRIDGE_TARGET=http://127.0.0.1:9187. Khi triển khai riêng, reverse proxy chuyển nguyên đường dẫn /api/v1/hr-bridge/ đến cổng 9187 trước quy tắc /api/. Bật HTTPS, giới hạn truy cập, tốc độ và kích thước thân yêu cầu 15 MiB. Không ghi nội dung yêu cầu hay thông tin xác thực vào nhật ký. Chỉ công bố hai đường dẫn apply và receipt cho máy chủ đối tác. status và submit chỉ phục vụ quản trị viên ERP. Khóa đối tác luôn ở phía máy chủ.

## Nhận CV

1. Website có thể đọc GET /api/v1/public/recruitment/jobs và GET /api/v1/public/recruitment/jobs/{key}. Biểu mẫu công khai của ERP dùng POST /api/v1/public/recruitment/jobs/{key}/applications.
2. Với đối tác đã định danh, ánh xạ mã tin bên ngoài vào key của tin đang mở trong jobs. Gửi JSON UTF-8 qua POST /api/v1/hr-bridge/apply/portal. Chỉ truyền dataConsent khi có sự đồng ý thực tế. talentPoolConsent là lựa chọn riêng. Tệp PDF, DOC hoặc DOCX tối đa 10 MiB, mã hóa base64 chuẩn, bỏ trường cv khi không có tệp.
3. Trong Vico mở Kho CV → Đồng bộ từ website tuyển dụng → Kiểm tra đầu nối. Nguồn đối tác trong bảng dùng mã hồ sơ đối chiếu với 1.000 sự kiện gần nhất. Trường nguồn gốc ở ERP vẫn giữ Website tuyển dụng. Khi vượt giới hạn này, đối chiếu mã sự kiện trong ghi chú và sổ giao dịch.

```json
{"company":"demo","job":"qa","event":"apply-101","name":"Ứng viên thử","email":"demo@example.test","phone":"0900000000","dataConsent":true,"talentPoolConsent":false}
```

## Giao thức xác thực

Áp dụng cho apply, receipt và yêu cầu đi từ KIYOVN đến đối tác BHXH. Ký chính xác các byte JSON đã gửi. X-HR-Time là thời gian Unix theo giây, X-HR-Signature là HMAC-SHA256 dạng hex chữ thường. Đường dẫn gồm cả /api/v1 nếu có, không kèm hostname hoặc query. Dung sai 300 giây. Mỗi sự kiện có mã duy nhất trong từng đối tác. Khi thử lại, giữ nguyên byte nội dung và ký với thời gian mới.

```js
import {createHmac} from 'node:crypto';
const raw = JSON.stringify(payload);
const time = String(Math.floor(Date.now()/1000));
const signature = createHmac('sha256', secret).update(time+'\\n'+pathname+'\\n').update(raw).digest('hex');
const headers = {'Content-Type':'application/json','X-HR-Time':time,'X-HR-Signature':signature};
```

## BHXH và biên nhận

Trong Vico chọn Tổng quan bảo hiểm → Kết nối BHXH và biên nhận → Kiểm tra đầu nối. Chọn hồ sơ tăng giảm D02 hoặc chế độ HSB, tệp đã ký và đối tác. Kiểm tra lại người, đơn vị, mã hồ sơ, tệp và xác nhận. Máy chủ đối chiếu quyền, hồ sơ nguồn và SHA-256 của tệp. Phần mềm chưa tạo XML nghiệp vụ, chưa ký số hoặc xác thực chứng thư. Đối tác phải xác minh chữ ký, nội dung và đúng pháp nhân trước khi chuyển tiếp. Không sử dụng với dữ liệu thật khi chưa kiểm thử bước này.

POST /api/v1/hr-bridge/submit/{partner} dùng Bearer quản trị của ERP và confirm=true. Gói gửi đi chứa company, event, scope, ref, code, signedBase64 và sha256. Idempotency-Key bằng event. Phản hồi HTTP 2xx giữ trạng thái pending đến khi có biên nhận khớp.

Ví dụ POST /api/v1/hr-bridge/receipt/ivan-demo đã ký với khóa của ivan-demo

```json
{"company":"demo","event":"receipt-0001","submission":"ma-su-kien-gui","receipt":"BN-123","code":"D02-TEST","state":"received"}
```

Trạng thái gồm pending, received, needs_info, rejected và approved. Đối tác phải giữ nguyên receipt trên các cập nhật của cùng hồ sơ. Sổ phản hồi độc lập với trạng thái nội bộ và thanh toán. Không dùng approved để xác nhận giải ngân hay C12. GET /api/v1/hr-bridge/status yêu cầu quyền quản trị. Khi mất kết nối, kiểm tra biên nhận với đối tác theo event trước khi xử lý tiếp. Không đổi mã để gửi lại hồ sơ đang chờ. Sao lưu sổ giao dịch cùng ERP. Dừng tiến trình và gỡ định tuyến riêng khi cần ngắt kết nối, giữ lại sổ đối soát.

## Kiểm thử

```bash
cd legacy/api
node --test tests/phase12-hr-gateway.test.mjs
export TEST_CHROME_PATH=/duong-dan/chromium
node tests/phase12-hr-browser.mjs
node tests/recruitment-browser.mjs
node tests/payroll-ledger-browser.mjs
cd ../web
npm run typecheck && npm test && npm run build
```

Bộ thử tạo tài khoản và dữ liệu giả trên SQLite cô lập. Kịch bản D02 và HSB dùng máy chủ đối tác mô phỏng trên loopback. Cần nghiệm thu riêng kết nối từng nhà cung cấp, PostgreSQL và chữ ký thật.
