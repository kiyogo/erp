# Bước 0: Báo cáo Hợp nhất Chức năng Hai Nhánh (branch-integration.md)

- Nhánh tích hợp mới: `phase15-24-kiyovn-integration`
- Nguồn A (`origin/phase10-full-sync`): `96080ab2d2564069053812f9538da2edca1318bf` (6 commit trên `main` `4bf83767035cca3a096ed30261d8d3959f90acde`)
- Nguồn B (`origin/phase10-invoice-vico-review`): `1298a6bd4a4f602142c9ae8542f08061539b720c` (4 commit HR trên `5882f13`, đã có trong `main` qua PR #1)
- Kết quả hợp nhất: Hợp nhất không fast-forward (`--no-ff`), giữ toàn bộ 6 Wave của `phase10-full-sync` và toàn bộ 4 commit HR (`e48b225`, `52a99e8`, `8d3d7ce`, `1298a6b`) từ `phase10-invoice-vico-review`.

## Đối chiếu 5 tệp giao nhau

| Tệp | Từ `phase10-full-sync` (96080ab) | Từ `phase10-invoice-vico-review` (1298a6b) | Kết quả sau hợp nhất |
|---|---|---|---|
| `legacy/web/src/modules/ai/AiAgentModule.tsx` | `VicoInteractiveCardDeck` (7 loại thẻ React, `ui_cards_json`) | `HrWorkspace` và `hrIntent` cho ADMIN, reset khi đổi phiên/quyền | Giữ cả hai, không mở trùng, `tsc` + test 303/303 đạt |
| `legacy/web/src/modules/finance/PayrollModule.tsx` | Tham số pháp lý hiệu lực theo kỳ, chi lương từng đợt liên kết `document_links`, SSE | `embeddedPage`, yêu cầu chọn tài khoản chi rõ ràng, `salaryReview` và `paymentIndex` đối soát BHXH | Giữ cả hai, không mất hành vi chi từng đợt hay yêu cầu chọn tài khoản |
| `legacy/web/src/modules/hr/RecruitmentModule.tsx` | Hồ sơ ứng viên gốc `hr_applicants`, kết nối ATS Mock, chuyển nhân sự idempotent, SSE | `Kho CV`, `CvPreview` (pdfjs-dist), `HrConnections` (gateway webhook/mail), `similarCandidates` | Giữ cả hai đồng thời trong cùng màn hình tuyển dụng |
| `legacy/web/src/modules/insurance/InsuranceModule.tsx` | Tách BHXH/BHYT/BHTN/KPCĐ 2%, chặn chồng khoảng hiệu lực, SSE (`reloadTick`) | `contributionReview`, đối chiếu phiếu chi bảo hiểm, `HrConnections` (ký CMS/XML và biên nhận) | Giải quyết 2 xung đột nội dung, giữ đầy đủ cả hai phía |
| `legacy/web/tests/recruitment.test.mjs` | Mock `domainEvents` | Mock `hrTools`, `CvPreview`, `HrConnections`, `useRef` | Giữ đủ toàn bộ mock và ca kiểm thử của hai phía |

## Xác nhận hạ tầng Gateway HR và Baseline

- `legacy/api/hrGateway.mjs`, `hrJobProviders.mjs`, `hrSignature.mjs`, `hr/xml_token.py`, `hr/mail_import.py`: đã được nạp đầy đủ.
- `legacy/web/vite.config.ts`: đã cấu hình proxy `/api/v1/hr-bridge/` theo biến `KIYO_HR_BRIDGE_TARGET` trước `/api`.
- `legacy/web/package.json`: đã cài `pdfjs-dist` qua `npm ci`.
- Baseline sau tích hợp:
  - `legacy/api` Phase 10 (6 suite SQLite): 11/11 PASS
  - `legacy/api` Phase 12 HR Gateway (`phase12-hr-gateway.test.mjs`): 9/9 PASS
  - `legacy/api` Enterprise AST Guardrails (`enterprise-guardrails.test.mjs`): 4/4 PASS
  - `legacy/web`: `tsc --noEmit` 0 lỗi, `npm test` 303/303 PASS, `npm run build` PASS (14.31s).
