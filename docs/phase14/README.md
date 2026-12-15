# Phase 14 · Ký XML và tiếp nhận CV

## Trạng thái

| Hạng mục | Bằng chứng | Giới hạn |
|---|---|---|
| Ký XML trong luồng D02 và HSB | Ký RSA qua PKCS#11 trên SoftHSM, kiểm tra bằng SignXML, đối chiếu với bản ERP, chuyển sang đầu nhận thử có HMAC | Gói KIYOVN nội bộ. Chưa phải biểu mẫu XML được một I-VAN chứng nhận |
| USB Token và HSM | Cùng tiện ích dòng lệnh cho thiết bị hỗ trợ SHA256_RSA_PKCS và trình điều khiển PKCS#11 | Chưa thử phần cứng, PIN pad, thiết bị ký từ xa hay giao thức riêng từng hãng |
| VietnamWorks và CareerViet | Hai hộp thư mẫu, nội dung text và HTML, tải tệp vào ERP, đối chiếu nguồn và phát lại | Không có OAuth hoặc API trực tiếp. Cần xác minh cấu trúc email thực tế và khả năng gửi tệp theo gói dịch vụ |
| BHXH Việt Nam, VNPT, Viettel, EFY và các I-VAN khác | Đã có luồng kiểm tra, chống gửi lặp và đối chiếu biên nhận qua giao thức KIYOVN | Chưa kiểm chứng endpoint riêng, XSD, loại chữ ký và xác thực của từng hãng. Không chuyển thẳng JSON hoặc XML KIYOVN tới cổng nghiệp vụ |

Xem [cấu hình đầu nối hiện có](../phase12/HR-GATEWAY.md) trước khi thử. Dùng một pháp nhân và môi trường riêng. Không bật gửi ra ngoài trên bản thử. Khi chưa có định dạng của đối tác, giữ enabled=false. Bản CMS cũ vẫn là định dạng mặc định.

## Ký hồ sơ trên máy có thiết bị

Cài Python 3.12 và gói phụ thuộc trên máy ký và máy xác minh. Chỉ máy ký cần thư viện PKCS#11 của nhà sản xuất. Chỉ máy xác minh cần bộ CA, CRL, chứng thư công khai, dấu vân tay đã được cấp quyền và OpenSSL 3.

```bash
cd legacy/api
python3 -m venv .venv
.venv/bin/python -m pip install -r hr/requirements.txt
export HR_PYTHON="$PWD/.venv/bin/python"
```

1. Thêm trường `"format":"xml"` trong cấu hình đối tác insurance đã có caFile, crlFile, signerFile, signerSha256. Giữ endpoint trỏ tới đầu chuyển đổi được phê duyệt. Chạy dịch vụ theo hướng dẫn Phase 12. Chế độ kiểm tra chỉ cần xác minh tại máy chủ.
2. Mở Vico → Nhân sự → Tổng quan bảo hiểm → Kết nối BHXH và biên nhận → Kiểm tra đầu nối. Chọn đối tác XML, chọn hồ sơ và bấm **Tải bản để ký**. Kiểm tra pháp nhân, nhân viên, số tiền, mã hồ sơ và loại nghiệp vụ.
3. Dùng trình điều khiển từ nhà cung cấp. Thay các biến bên dưới bằng đường dẫn tuyệt đối, tên token và CKA_ID dạng hex đã cấu hình. Kiểm tra nội dung hiển thị, gõ KY rồi nhập PIN ẩn tại máy có thiết bị. Không gửi PIN hoặc khóa riêng vào chat hay API.

```bash
"$HR_PYTHON" hr/xml_token.py sign --input "$XML_IN" --output "$XML_OUT" \
  --cert "$PUBLIC_CERT" --module "$PKCS11_LIBRARY" --token "$TOKEN_LABEL" --id "$KEY_ID_HEX"
```

4. Chọn XML đã ký trong Vico rồi bấm **Xác thực chữ ký**. Thiết bị ký tạo chữ ký bao trong tài liệu, tham chiếu toàn bộ gốc, RSA-SHA256 và chuẩn hóa độc quyền. Xác minh cục bộ trong tiện ích kiểm tra nội dung và chữ ký. Máy chủ kiểm tra thêm quyền ký, chuỗi CA, thời hạn và CRL. Thiếu thư viện, sai chứng thư, sai hồ sơ hoặc chứng thư bị thu hồi phải dừng.
5. Nút gửi chỉ hoạt động sau xác minh và khi đối tác được bật. Máy chủ đọc lại dữ liệu, kiểm tra chữ ký trước khi chuyển gói. Gói XML bổ sung format=KIYOVN-XML-1, signedBase64 chứa toàn bộ XML. Thay đổi dữ liệu yêu cầu tạo và ký lại. HTTP thành công không xác nhận hồ sơ đã được BHXH duyệt.

Trình ký không xuất khóa riêng. Tệp đầu ra phải là tệp mới. Định dạng gốc KIYOVN_HR phiên bản 1 chứa company, partner, scope, ref và values. Từng trường nghiệp vụ trong values dùng giá trị JSON để giữ kiểu số, chuỗi và null. Không chỉnh sửa hoặc định dạng lại XML đã ký.

## Nhận hồ sơ qua thư

Mỗi nguồn và tin tuyển dụng dùng một địa chỉ riêng. Cấu hình máy chủ thư kiểm tra xác thực nguồn gửi, chống giả mạo, kiểm tra tệp và chuyển email đã được xác thực vào Maildir riêng. Chỉ đặt authenticatedDelivery=true sau khi cấu hình thực sự hoạt động. Chương trình đọc thư cục bộ, không tự xác thực DKIM, không đăng nhập tài khoản tuyển dụng và không tải liên kết trong thư.

Tạo một cấu hình riêng cho trình đọc, quyền 0600. Mục partners của trình đọc phải trùng ID, khóa và ánh xạ tin với hrGateway. Không sao chép khóa BHXH sang trình đọc thư. Ví dụ chỉ minh họa, tên miền .invalid và các chuỗi giữ chỗ phải thay bằng giá trị thực đã xác minh. Mỗi hộp thư cần thư mục riêng do tài khoản dịch vụ sở hữu, quyền 0700.

```json
{
  "port":9187,
  "company":"demo",
  "partners":{
    "VietnamWorks":{"type":"cv","secret":"<VNW_SECRET>","jobs":{"qa":"job-qa"}},
    "CareerViet":{"type":"cv","secret":"<CV_SECRET>","jobs":{"qa":"job-qa"}}
  },
  "mailboxes":[
    {"source":"VietnamWorks","partner":"VietnamWorks","job":"qa","folder":"/srv/mail/vnw-qa","sender":"example@vnw.invalid","consentLine":"<VNW_CONFIRMED_CONSENT_LINE>","authenticatedDelivery":false},
    {"source":"CareerViet","partner":"CareerViet","job":"qa","folder":"/srv/mail/cv-qa","sender":"example@cv.invalid","consentLine":"<CV_CONFIRMED_CONSENT_LINE>","authenticatedDelivery":false}
  ]
}
```

```bash
python3 hr/mail_import.py /etc/kiyovn-demo/mail.json
```

Mỗi lần chạy xử lý thư mới từ thư mục new. Đặt lịch định kỳ ở máy chủ thư nếu cần. Đầu nối chỉ đọc email có trường họ tên và email riêng từng dòng, đúng người gửi, đúng một tệp CV PDF/DOC/DOCX không quá 10 MiB và dòng chấp thuận khớp hoàn toàn. Dòng đó phải thuộc mẫu do nhà cung cấp kiểm soát. Nếu không có bằng chứng phù hợp thì không tự động nhập. Không chọn một dòng chào hỏi hoặc nội dung ứng viên tự viết thay cho xác nhận.

- accepted chứa thư đã được ERP xác nhận, kể cả thư lặp cùng tin, email và nội dung CV. Dùng số hồ sơ trong ERP để đếm ứng viên.
- review chứa thư thiếu dữ liệu, sai người gửi, mơ hồ, tệp không phù hợp, chỉ có liên kết hoặc chưa chắc chắn kết quả. Xác minh thủ công, không tự chuyển thành đồng ý.
- Khi ERP phản hồi 429, thư quay lại new. Nếu dịch vụ bị dừng giữa chừng, kiểm tra processing và sổ giao dịch trước khi phát lại.
- Dữ liệu gốc chứa thông tin cá nhân. Phân quyền lưu trữ, sao lưu và áp dụng thời hạn lưu trữ của doanh nghiệp. Kho CV → Đồng bộ từ website tuyển dụng → Kiểm tra đầu nối để xem nguồn.

## Kiểm thử cô lập

Chạy từ legacy/api sau khi cấu hình HR_PYTHON. Với bài SoftHSM, chỉ trỏ đến thư viện và tiện ích SoftHSM thử nghiệm. Không trỏ bài khởi tạo token đến thiết bị thật.

```bash
export HR_TEST_HSM_MODULE=/path/to/softhsm/libsofthsm2.so
export HR_TEST_HSM_UTIL=/path/to/softhsm2-util
export TEST_CHROME_PATH=/path/to/chromium
node --test tests/phase14-token.e2e.mjs tests/phase12-hr-gateway.test.mjs
TEST_HR_XML=1 node tests/phase12-hr-browser.mjs
node tests/phase12-hr-browser.mjs
```

## Tài liệu đã đối chiếu

- [W3C XML Signature 1.1](https://www.w3.org/TR/xmldsig-core1/) và [Python PKCS#11](https://python-pkcs11.readthedocs.io/en/latest/api.html).
- [VietnamWorks trong luồng ATS của Base](https://help.base.vn/support/solutions/articles/63000283594-base-e-hiring-c%C3%A1ch-t%C3%ADch-h%E1%BB%A3p-hiring-v%E1%BB%9Bivietnamwork) và [mô hình địa chỉ nhận theo tin](https://helpamis.misa.vn/amis-tuyen-dung/kb/ket-noi-voi-mang-xa-hoi/). Hai tài liệu mô tả quy trình của dịch vụ khác, không cấp quyền API cho KIYOVN.
- [VNPT BHXH](https://vnpt-bhxh.vn/Home/FAQ), [Viettel vBHXH](https://shop.viettel.vn/vbhxh), [EFY](https://help-ebhxh.efy.com.vn/huongdanchung/dangky/). Hướng dẫn sử dụng không đủ để xác minh hợp đồng API.
