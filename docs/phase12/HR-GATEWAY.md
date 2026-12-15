# KIYOVN · Đầu nối tuyển dụng và BHXH

## Phạm vi

| Nguồn | Hỗ trợ | Điều kiện |
|---|---|---|
| Trang tuyển dụng KIYOVN | Đọc vị trí, ứng tuyển và đính kèm tệp | API công khai hiện có |
| Website đối tác theo giao thức bên dưới | Nhận hồ sơ, ánh xạ tin, chống trùng và xem nguồn trong Kho CV | Máy chủ đối tác ký yêu cầu và giữ khóa riêng |
| TopCV SRP, Indeed Apply, LinkedIn Apply Connect | Có bộ nhận dữ liệu theo giao thức riêng, đã thử bằng mô phỏng | Cần kích hoạt từ tài khoản đối tác và nghiệm thu riêng |
| VietnamWorks, CareerViet | Nhập từ Maildir theo tin, thử bằng thư mẫu | [Cấu hình Phase 14](../phase14/README.md). Chưa có API trực tiếp |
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

Vite thử nghiệm dùng VITE_API_URL=/api/v1, KIYO_API_TARGET=http://127.0.0.1:3001 và KIYO_HR_BRIDGE_TARGET=http://127.0.0.1:9187. Khi triển khai riêng, reverse proxy chuyển nguyên đường dẫn /api/v1/hr-bridge/ đến cổng 9187 trước quy tắc /api/. Bật HTTPS, giới hạn truy cập, tốc độ và kích thước thân yêu cầu 15 MiB. Không ghi nội dung yêu cầu hay thông tin xác thực vào nhật ký. Chỉ công bố hai đường dẫn apply và receipt cho máy chủ đối tác. status, prepare, verify và submit chỉ phục vụ quản trị viên ERP. Khóa đối tác luôn ở phía máy chủ.

## Nhận CV

1. Website có thể đọc GET /api/v1/public/recruitment/jobs và GET /api/v1/public/recruitment/jobs/{key}. Biểu mẫu công khai của ERP dùng POST /api/v1/public/recruitment/jobs/{key}/applications.
2. Với đối tác đã định danh, ánh xạ mã tin bên ngoài vào key của tin đang mở trong jobs. Gửi JSON UTF-8 qua POST /api/v1/hr-bridge/apply/portal. Chỉ truyền dataConsent khi có sự đồng ý thực tế. talentPoolConsent là lựa chọn riêng. Tệp PDF, DOC hoặc DOCX tối đa 10 MiB, mã hóa base64 chuẩn, bỏ trường cv khi không có tệp.
3. Trong Vico mở Kho CV → Đồng bộ từ website tuyển dụng → Kiểm tra đầu nối. Nguồn đối tác trong bảng dùng mã hồ sơ đối chiếu với 1.000 sự kiện gần nhất. Trường nguồn gốc ở ERP vẫn giữ Website tuyển dụng. Khi vượt giới hạn này, đối chiếu mã sự kiện trong ghi chú và sổ giao dịch.

```json
{"company":"demo","job":"qa","event":"apply-101","name":"Ứng viên thử","email":"demo@example.test","phone":"0900000000","dataConsent":true,"talentPoolConsent":false}
```

## Cấu hình giao thức website tuyển dụng

Máy chủ nhận POST tại /api/v1/hr-bridge/apply/{id}. Mỗi đối tác dùng id và secret riêng. Đặt mapping jobs từ ID tin bên ngoài sang key tin đang tuyển của ERP. Bí mật do đối tác cấp phải khớp chính xác và đáp ứng giới hạn tối thiểu 32 ký tự của bản này. Các giá trị bên dưới là chỗ điền, không phải khóa sử dụng được. Đặt từng khối bên trong partners và chỉ bật dịch vụ đã được cấp quyền.

```json
{
  "topcv": {
    "type": "cv", "protocol": "topcv", "jobs": {"42": "job-qa"},
    "secret": "<TOPCV_SECRET_KEY>", "cacheKey": "<64_HEX_RIENG_CHO_CACHE>"
  },
  "indeed": {
    "type": "cv", "protocol": "indeed", "jobs": {"qa": "job-qa"},
    "secret": "<INDEED_APPLY_SECRET>", "consentQuestion": "consent", "consentValue": "YES"
  },
  "linkedin": {
    "type": "cv", "protocol": "linkedin", "jobs": {"external-qa": "job-qa"},
    "secret": "<LINKEDIN_CLIENT_SECRET>", "applicationId": "<APP_ID>",
    "accessToken": "<MEDIA_TOKEN>", "consentQuestion": "consent", "consentValue": "YES"
  }
}
```

### TopCV SRP

Trong [Đồng bộ CV](https://docs-tuyendung.topcv.vn/webhook/setup.html), chọn Webhook và API key, cấu hình URL HTTPS của máy chủ kèm đường dẫn nhận. Dùng chức năng gửi thử trên môi trường riêng. [Tài liệu trường dữ liệu](https://docs-tuyendung.topcv.vn/webhook/request.html) mô tả địa chỉ tải dùng một lần. Đầu nối yêu cầu Secret-Key, job_id số nguyên, tên, email, thời gian nộp và chấp thuận dạng YYYY-MM-DD HH:mm:ss. Xác minh phạm vi chấp thuận phù hợp với doanh nghiệp trước khi kích hoạt. Không tự thêm ứng viên vào kho tiềm năng.

Đầu nối chỉ tải từ đường dẫn HTTPS onetime-download đã định danh. Nếu ERP trả 429, đối tác có thể gửi lại cùng dữ liệu sau khi hết giới hạn. Tệp chờ được mã hóa AES-256-GCM bằng cacheKey ngẫu nhiên riêng của máy chủ. Tệp được xóa khi nhập thành công hoặc sau 24 giờ. Không đổi khóa trong lúc còn tệp chờ. Nếu lượt tải ban đầu bị gián đoạn hoặc tệp hết hạn, cần đối soát và xin đường dẫn mới. Không tự động phát lại khi chưa biết ERP đã nhận hay chưa.

### Indeed Apply

Đặt postUrl của tin vào đường dẫn nhận và ánh xạ job.jobId. Kiểm tra [chữ ký Indeed](https://docs.indeed.com/indeed-apply/message-signature-generation) trên byte JSON gốc. Đọc [dữ liệu ứng viên](https://docs.indeed.com/indeed-apply/application-data), gồm applicant.resume.file và câu trả lời screenerQuestionsAndAnswers. Câu hỏi đồng ý phải được cấu hình rõ trên tin. Chỉ nhận khi đúng một câu trả lời khớp giá trị quy định. Gửi lại cùng ID đã nhập trả 409. Hiện ERP nhận PDF, DOC và DOCX. Chưa nhận TXT/RTF và chưa qua chứng nhận [Indeed Apply](https://docs.indeed.com/indeed-apply/direct-employer).

### LinkedIn Apply Connect

Cấu hình jobApplicationWebhookUrl, dùng externalJobId để ghép tin. Cho phép GET challengeCode trên cùng đường dẫn nhận. Hỗ trợ [xác minh endpoint](https://learn.microsoft.com/en-us/linkedin/shared/api-guide/webhook-validation) và [nhận đơn](https://learn.microsoft.com/en-us/linkedin/talent/apply-connect/receive-applications) loại EXPORT_JOB_APPLICATION. Trường đồng ý dùng câu hỏi tùy chỉnh một lựa chọn, so questionIdentifier và symbolicNames. Khóa trùng là jobApplicationId. Tải CV qua mediaUrl chính thức tại www.linkedin.com/ambry/ bằng token của ứng dụng đã nhận hồ sơ, không đi theo chuyển hướng. Cần duy trì token hợp lệ ngoài ERP. Chưa có cơ chế tự làm mới OAuth, đăng tin hay đồng bộ trạng thái hai chiều.

### Kiểm tra kết nối

Trong Vico → Kho CV → Đồng bộ từ website tuyển dụng → Kiểm tra đầu nối, xem giao thức, mã nguồn và giao dịch gần nhất. Danh sách cấu hình không chứng minh nhà cung cấp đã xác nhận kết nối. Chỉ đánh dấu nghiệm thu sau khi đối tác gửi thử thành công, đối chiếu đúng tin, tên, CV, nguồn, quyền truy cập và số lần ghi. Không lưu khóa vào trình duyệt, git hoặc nội dung chat.

## Giao thức xác thực KIYOVN

Áp dụng cho apply khi không có protocol riêng, receipt và yêu cầu đi từ KIYOVN đến đối tác BHXH. Ký chính xác các byte JSON đã gửi. X-HR-Time là thời gian Unix theo giây, X-HR-Signature là HMAC-SHA256 dạng hex chữ thường. Đường dẫn gồm cả /api/v1 nếu có, không kèm hostname hoặc query. Dung sai 300 giây. Mỗi sự kiện có mã duy nhất trong từng đối tác. Khi thử lại, giữ nguyên byte nội dung và ký với thời gian mới.

```js
import {createHmac} from 'node:crypto';
const raw = JSON.stringify(payload);
const time = String(Math.floor(Date.now()/1000));
const signature = createHmac('sha256', secret).update(time+'\\n'+pathname+'\\n').update(raw).digest('hex');
const headers = {'Content-Type':'application/json','X-HR-Time':time,'X-HR-Signature':signature};
```

## Xác thực chữ ký của hồ sơ nội bộ

Máy chạy đầu nối cần OpenSSL 3 có lệnh cms, verify, x509. Trong mỗi cấu hình type=insurance, thêm bốn trường dưới đây và duy trì enabled=false khi chưa nghiệm thu. Chế độ này cho phép kiểm tra mà không gửi.

| Trường | Nội dung |
|---|---|
| caFile | Đường dẫn tuyệt đối tới PEM chứa các CA được tin cậy cho đầu nối |
| signerFile | Đường dẫn tuyệt đối tới PEM chứng thư công khai đã xác nhận quyền ký cho pháp nhân |
| signerSha256 | Dấu vân tay SHA-256 của chứng thư được phép, 64 ký tự hex không dấu phân cách |
| crlFile | Đường dẫn tuyệt đối tới bộ CRL dạng PEM còn hạn cho chuỗi chứng thư |

Duy trì bộ CA và CRL từ nguồn tin cậy của tổ chức chứng thực. Không đưa khóa ký riêng vào máy chủ. Kiểm tra trạng thái chứng thư thực hiện tại thời điểm xác minh, không thay thế xác thực dấu thời gian hay kiểm tra pháp lý về thẩm quyền người ký. Không tự cập nhật CRL và không gọi OCSP. Xem [OpenSSL CMS](https://docs.openssl.org/3.5/man1/openssl-cms/) và [OpenSSL verify](https://docs.openssl.org/3.5/man1/openssl-verify/).

1. Trong Vico chọn Tổng quan bảo hiểm → Kết nối BHXH và biên nhận → Kiểm tra đầu nối. Chọn đối tác, hồ sơ D02 hoặc HSB rồi bấm Tải bản để ký. POST prepare/{partner} tạo nội dung KIYOVN-HR-1 từ trường nghiệp vụ của bản ghi ERP, mã công ty, đối tác và mã hồ sơ. Tệp có dữ liệu nhân sự, cần lưu ở nơi được bảo vệ.
2. Kiểm tra nội dung và ký giữ nguyên byte bằng phần mềm ký ngoài. Chọn CMS SignedData dạng DER đính kèm nội dung, một người ký, SHA-256/384/512. Đầu nối không tự ký thay người dùng.
3. Chọn tệp .p7m/.cms/.der và bấm Xác thực chữ ký. POST verify/{partner} xác minh cục bộ, không chuyển hồ sơ. Tệp bị thay đổi, sai nội dung, chữ ký không khớp, thiếu CRL, chứng thư không tin cậy hoặc đã thu hồi sẽ bị chặn.
4. Chỉ khi đã thử nghiệm với đối tác chấp nhận đúng giao thức và nội dung KIYOVN mới cân nhắc bật gửi. POST submit/{partner} xác minh lại chữ ký, đọc lại hồ sơ và chỉ chuyển khi người dùng xác nhận. Hồ sơ thay đổi cần tải lại bản để ký.

Đây là gói trao đổi nội bộ. Có thêm [XMLDSig và tiện ích ký PKCS#11](../phase14/README.md) cho gói KIYOVN. Chưa sinh XML chính thức của từng cổng, ký PAdES hoặc gửi trực tiếp tới BHXH Việt Nam. Cần bộ chuyển đổi riêng theo hợp đồng của từng I-VAN. Không dùng file JSON nội bộ làm tờ khai chính thức.

### Biên nhận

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

## Bổ sung Phase 14

[Hướng dẫn ký XML với PKCS#11 và đọc thư tuyển dụng](../phase14/README.md). Phần hướng dẫn CMS trên áp dụng khi cấu hình sử dụng CMS.
