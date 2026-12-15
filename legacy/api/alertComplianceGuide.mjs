import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import db from './db.mjs';
import { createLinkError, toVndInt } from './documentLinksEngine.mjs';
import { DEFAULT_CONSUMER_BUYER_NAME, detectPaymentIntermediaryBuyer } from './invoiceComplianceRules.mjs';

const ALLOWED_EVIDENCE_EXTS = new Set([
  '.pdf', '.xml', '.png', '.jpg', '.jpeg', '.webp', '.xlsx', '.xls', '.csv', '.docx', '.doc', '.txt',
]);
const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;

function getEvidenceStorageDir() {
  const base = process.env.KIYOVN_FILES_DIR || path.resolve(process.cwd(), 'data', 'files');
  const dir = path.join(base, 'alert-evidence');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function sanitizeFileName(rawName) {
  const base = path.basename(String(rawName || 'chung-tu.pdf').trim());
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+/, '').slice(0, 140);
  return cleaned || 'chung-tu.pdf';
}

export const EVIDENCE_REQUIRED_DIALOG_KINDS = new Set([
  'create_sales_order',
  'create_purchase_order',
  'create_cash_voucher',
  'assign_shop_source',
  'create_or_post_input_invoice',
  'create_gl_adjustment',
  'create_inventory_receipt',
  'record_tax_payment',
  'create_asset_depreciation',
  'create_asset_repair',
  'fix_overpaid_doc',
  'fix_einvoice_vat_math',
  'fix_einvoice_future_date',
  'fix_gl_entry_date',
]);

export function getAlertComplianceGuide(alertCode, dialogKind) {
  const code = String(alertCode || '').trim();
  const kind = String(dialogKind || '').trim();
  const requiresEvidence = EVIDENCE_REQUIRED_DIALOG_KINDS.has(kind);

  // 1. Payment intermediary buyer alerts across E-Invoices, Sales Docs, Cash Receipts, CRM
  if (code === 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER') {
    return {
      requiresEvidence: false,
      legalBasis: 'Nghị định 123/2020/NĐ-CP (Điều 10, Điều 19) và Nghị định 70/2025/NĐ-CP về thông tin người mua trên hóa đơn điện tử',
      evidenceRuleSummary: 'Hệ thống đã có sẵn hóa đơn điện tử và sao kê ngân hàng để đối chiếu. Không được ghi tên ví điện tử hoặc đơn vị trung gian thanh toán làm người mua.',
      requiredDocuments: [
        'Hóa đơn điện tử gốc đã cấp mã CQT (nếu đã phát hành cần lập hóa đơn thay thế)',
        'Bản nháp hóa đơn chưa gửi CQT (có thể đặt lại tên người mua trực tiếp)',
      ],
      steps: [
        { step: 1, title: 'Kiểm tra danh sách hóa đơn sai người mua', detail: 'Bấm nút Xem ở bên phải từng dòng để đối chiếu mã CQT, tên ví trung gian đang ghi sai và tổng tiền.' },
        { step: 2, title: 'Đặt lại bản nháp về "Bán cho người tiêu dùng"', detail: 'Chọn các bản nháp chưa phát hành và đặt lại tên người mua chuẩn ngay tại đây.' },
        { step: 3, title: 'Thay thế hóa đơn đã cấp mã CQT', detail: 'Với hóa đơn đã cấp mã CQT, bấm Mở trang danh sách đã lọc, chọn hóa đơn và dùng Thay thế hàng loạt (bật tùy chọn đặt lại "Bán cho người tiêu dùng").' },
      ],
    };
  }

  if (code === 'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER') {
    return {
      requiresEvidence: false,
      legalBasis: 'Luật Kế toán 88/2015/QH13 (Điều 16, Điều 18) và Thông tư 200/2014/TT-BTC, Thông tư 133/2016/TT-BTC về ghi nhận đối tượng khách hàng TK 131 / 511',
      evidenceRuleSummary: 'Không được ghi tên Ví MoMo, ShopeePay, ZaloPay (Zion) hay công ty thanh toán trung gian làm khách hàng bán hàng. Có thể chuẩn hóa về "Bán cho người tiêu dùng" hoặc hủy đơn lập thừa.',
      requiredDocuments: [
        'Hóa đơn điện tử đầu ra hoặc sao kê đơn hàng gốc đã lưu trong hệ thống',
      ],
      steps: [
        { step: 1, title: 'Rà soát danh sách chứng từ bán hàng sai khách hàng', detail: 'Bấm nút Xem ở bên phải mỗi dòng để kiểm tra chứng từ liên kết (hóa đơn CQT, phiếu thu, sao kê).' },
        { step: 2, title: 'Chọn phương án xử lý phù hợp', detail: 'Chọn đặt lại tên khách hàng thành "Bán cho người tiêu dùng" (hoặc tên khách thực tế), hoặc chọn Hủy các đơn bán lẻ lập thừa.' },
        { step: 3, title: 'Lưu đồng bộ', detail: 'Hệ thống tự động cập nhật chứng từ bán hàng và đóng cảnh báo khi toàn bộ đối tượng đã hợp lệ.' },
      ],
    };
  }

  if (code === 'CASH_PAYMENT_INTERMEDIARY_BUYER') {
    return {
      requiresEvidence: false,
      legalBasis: 'Luật Kế toán 88/2015/QH13 (Điều 16, Điều 19) và Thông tư 200/133/99 về lập chứng từ thu tiền bán hàng',
      evidenceRuleSummary: 'Ví điện tử chỉ là kênh chuyển tiền hộ, không phải người mua hàng. Chuẩn hóa đối tượng phiếu thu về "Bán cho người tiêu dùng" và vẫn giữ nguyên mã giao dịch sao kê để đối chiếu.',
      requiredDocuments: [
        'Sao kê ngân hàng gốc (đã tự động lưu trong mã nguồn chứng từ bank-tx)',
      ],
      steps: [
        { step: 1, title: 'Xem chi tiết phiếu thu bị gắn tên ví trung gian', detail: 'Bấm nút Xem ở bên phải để kiểm tra nội dung chuyển khoản gốc và số tiền.' },
        { step: 2, title: 'Chọn các phiếu thu cần chuẩn hóa', detail: 'Tích chọn từng phiếu hoặc chọn tất cả trong danh sách.' },
        { step: 3, title: 'Cập nhật đối tượng nộp tiền chuẩn', detail: 'Đặt lại đối tượng về "Bán cho người tiêu dùng" để khớp 100% với hóa đơn điện tử.' },
      ],
    };
  }

  if (code === 'CROSS_DOC_BUYER_MISMATCH') {
    return {
      requiresEvidence: false,
      legalBasis: 'Luật Kế toán 88/2015/QH13 (Điều 18) và Nghị định 123/2020/NĐ-CP về tính thống nhất giữa chứng từ bán hàng, hóa đơn và sổ thu chi',
      evidenceRuleSummary: 'Chứng từ bán hàng, hóa đơn điện tử CQT và phiếu thu phải thống nhất cùng một đối tượng khách hàng. Hóa đơn đã cấp mã CQT là căn cứ ưu tiên để đồng bộ.',
      requiredDocuments: [
        'Hóa đơn điện tử đã cấp mã CQT đang liên kết trực tiếp trong hệ thống',
      ],
      steps: [
        { step: 1, title: 'Đối chiếu tên khách hàng hai bên', detail: 'Bấm nút Xem ở bên phải mỗi cặp chứng từ để xem rõ tên trên Chứng từ bán hàng so với Hóa đơn CQT / Phiếu thu.' },
        { step: 2, title: 'Chọn cách đồng bộ', detail: 'Đồng bộ theo tên người mua hợp pháp trên Hóa đơn CQT hoặc chuẩn hóa về "Bán cho người tiêu dùng" nếu cả hai đều là bán lẻ.' },
        { step: 3, title: 'Xác nhận đồng bộ', detail: 'Hệ thống cập nhật đồng nhất tên khách hàng giữa các phân hệ liên kết.' },
      ],
    };
  }

  // 2. Revenue source missing (Ảnh 2) — MUST show exact invoices + evidence!
  if (['EINVOICE_MISSING_REVENUE_SOURCE', 'BANK_TX_MISSING_REVENUE_SOURCE', 'CASH_TX_MISSING_REVENUE_SOURCE'].includes(code)) {
    return {
      requiresEvidence: true,
      legalBasis: 'Luật Kế toán 88/2015/QH13 (Điều 16, Điều 18) và Thông tư 200/133/99 về theo dõi chi tiết doanh thu theo từng hoạt động / nguồn thu',
      evidenceRuleSummary: 'Bắt buộc kiểm tra chính xác từng chứng từ trong danh sách và đính kèm bằng chứng đối chiếu (hoặc xác nhận theo chứng từ gốc đang có trong hệ thống) trước khi gắn Nguồn thu.',
      requiredDocuments: [
        'Bảng kê đơn hàng / Nhật ký giao dịch từ website hoặc sàn TMĐT đối chiếu nguồn phát sinh',
        'Hoặc Sao kê ngân hàng / Hóa đơn điện tử gốc thể hiện mã đơn hàng thuộc Nguồn thu',
      ],
      steps: [
        { step: 1, title: 'Xác định đích danh từng chứng từ chưa có Nguồn thu', detail: 'Xem danh sách bảng bên dưới và bấm nút Xem bên phải từng dòng để kiểm tra nội dung chuyển khoản, mã ứng dụng và mặt hàng.' },
        { step: 2, title: 'Tải lên hoặc chọn bằng chứng đối chiếu', detail: 'Tải tệp bảng kê đối chiếu / ảnh chụp đơn hàng (PDF, Excel, Ảnh) hoặc chọn chứng từ sao kê / hóa đơn gốc làm căn cứ.' },
        { step: 3, title: 'Chọn Nguồn thu và gắn cho đúng các dòng đã tích', detail: 'Hệ thống chỉ gắn Nguồn thu cho những dòng bạn đã kiểm tra và chọn, lưu kèm tệp bằng chứng kiểm toán.' },
      ],
    };
  }

  // 3. Cash-Out missing input VAT invoice / purchase evidence (5M VAT threshold!)
  if (['CASH_OUT_WITHOUT_PURCHASE_DOC', 'PURCHASE_REQUEST_WITHOUT_PO', 'PURCHASE_PURPOSE_MISSING'].includes(code)) {
    return {
      requiresEvidence: true,
      legalBasis: 'Luật Thuế GTGT 48/2024/QH15 và NĐ 181/2025/NĐ-CP (hiệu lực từ 01/07/2025: ngưỡng không dùng tiền mặt 5 triệu đồng); Luật Thuế TNDN (Điều 9); Luật Kế toán 88/2015/QH13 (Điều 18)',
      evidenceRuleSummary: 'Tuyệt đối không tự tạo Đơn mua hàng từ hư không. Mọi khoản chi phí hợp lệ đều phải đính kèm Hóa đơn GTGT đầu vào (PDF/XML), Ủy nhiệm chi/Sao kê ngân hàng hoặc Bảng kê 01/TNDN.',
      requiredDocuments: [
        'Hóa đơn GTGT / Hóa đơn bán hàng đầu vào (file XML và PDF từ nhà cung cấp)',
        'Ủy nhiệm chi hoặc Sao kê ngân hàng (bắt buộc với khoản chi từ 5.000.000 đ trở lên từ 01/07/2025)',
        'Hợp đồng mua bán / Biên bản nghiệm thu bàn giao (với tài sản, thiết bị, dịch vụ dài hạn)',
        'Hoặc Bảng kê thu mua 01/TNDN + CCCD người bán (nếu mua hàng của cá nhân không kinh doanh)',
      ],
      steps: [
        { step: 1, title: 'Kiểm tra từng phiếu chi trong bảng', detail: 'Bấm nút Xem bên phải phiếu chi để đọc đúng nội dung chuyển khoản, số tiền và ngày chi thực tế.' },
        { step: 2, title: 'Đính kèm Hóa đơn đầu vào hoặc Bằng chứng chi phí', detail: 'Tải lên file Hóa đơn đầu vào (XML/PDF), Ủy nhiệm chi hoặc Bảng kê 01/TNDN, hoặc chọn Hóa đơn đầu vào đã nhập trong hệ thống.' },
        { step: 3, title: 'Xác nhận liên kết hồ sơ mua hàng', detail: 'Nhập số hóa đơn / số chứng từ gốc và lưu để hồ sơ chi phí đủ điều kiện khấu trừ thuế GTGT và thuế TNDN.' },
      ],
    };
  }

  // 4. Missing Sales Order / Revenue evidence (B2B / Uninvoiced cash)
  if (['CASH_IN_WITHOUT_SALES_ORDER', 'EINVOICE_WITHOUT_SALES_ORDER', 'BANK_IN_WITHOUT_CASH_OR_ORDER', 'STOCK_MOVEMENT_WITHOUT_ORDER'].includes(code)) {
    return {
      requiresEvidence: true,
      legalBasis: 'Luật Kế toán 88/2015/QH13 (Điều 16-19); Nghị định 123/2020/NĐ-CP & 70/2025/NĐ-CP (Điều 9 thời điểm lập hóa đơn)',
      evidenceRuleSummary: 'Không được tạo Đơn bán hàng hay phiếu thu từ hư không. Bắt buộc đính kèm bằng chứng giao dịch (Hợp đồng, Đơn đặt hàng, Biên bản nghiệm thu, Bảng kê bán lẻ hoặc Sao kê gốc) trước khi hạch toán.',
      requiredDocuments: [
        'Hợp đồng kinh tế / Đơn đặt hàng đã xác nhận với khách hàng (với giao dịch B2B hoặc >= 20 triệu đồng)',
        'Biên bản giao hàng / Biên bản nghiệm thu dịch vụ',
        'Hoặc Bảng kê bán lẻ / Sao kê ngân hàng / Hóa đơn điện tử đối chiếu nguồn tiền',
      ],
      steps: [
        { step: 1, title: 'Xem chi tiết từng giao dịch / chứng từ', detail: 'Bấm nút Xem ở bên phải mỗi dòng để kiểm tra khách hàng, nội dung chuyển khoản, số tiền và chứng từ liên quan.' },
        { step: 2, title: 'Tải lên bằng chứng giao dịch gốc', detail: 'Đính kèm file Hợp đồng, Đơn đặt hàng, Biên bản nghiệm thu hoặc Bảng kê giao dịch (PDF/Ảnh/Excel) hoặc chọn chứng từ gốc đã có.' },
        { step: 3, title: 'Xác nhận ghi nhận và liên kết', detail: 'Hệ thống kiểm tra tên khách hàng (chặn tên ví trung gian), lưu tệp bằng chứng và tạo liên kết chuẩn kế toán.' },
      ],
    };
  }

  // 5. Cash Voucher from Bank Unclassified / E-Invoice Undetermined Payment / AR/AP / Platform Netting
  if (['BANK_INFLOW_UNCLASSIFIED', 'EINVOICE_UNDETERMINED_PAYMENT', 'AR_PARTIAL_OPEN', 'DEBT_OVERDUE', 'PLATFORM_NET_MISMATCH'].includes(code)) {
    return {
      requiresEvidence: true,
      legalBasis: 'Luật Kế toán 88/2015/QH13 (Điều 18, Điều 19); Thông tư 200/2014/TT-BTC và Thông tư 133/2016/TT-BTC về đối chiếu công nợ TK 131/331 và tiền gửi TK 112',
      evidenceRuleSummary: 'Bắt buộc đối chiếu với sao kê ngân hàng, biên lai sàn TMĐT hoặc chứng từ thu/chi thực tế. Không tự ý ghi nhận đã thanh toán khi chưa có bằng chứng.',
      requiredDocuments: [
        'Sao kê ngân hàng / Giấy báo Có hoặc Giấy báo Nợ thể hiện đúng số tiền và ngày thanh toán',
        'Hoặc Bảng kê đối soát thanh toán sàn TMĐT / Biên bản cấn trừ công nợ có xác nhận hai bên',
        'Hoặc Phiếu thu / Phiếu chi tiền mặt có đủ chữ ký theo quy định',
      ],
      steps: [
        { step: 1, title: 'Kiểm tra từng chứng từ chưa đối chiếu', detail: 'Bấm nút Xem ở bên phải để kiểm tra số hóa đơn, mã giao dịch ngân hàng, số tiền và nội dung chuyển khoản.' },
        { step: 2, title: 'Đính kèm chứng từ thanh toán hoặc chọn giao dịch sao kê khớp', detail: 'Tải lên sao kê/biên lai đối soát hoặc chọn đúng giao dịch ngân hàng/hóa đơn gốc có sẵn trong hệ thống.' },
        { step: 3, title: 'Ghi sổ Thu chi và đối chiếu', detail: 'Hệ thống lập phiếu thu/chi chuẩn (không dùng tên ví làm khách hàng) và gắn tệp bằng chứng kiểm toán.' },
      ],
    };
  }

  // 6. Input Invoice / Asset Acquisition / Inventory / Tax Payment / GL Adjustments
  if (['TAX_INPUT_EINVOICE_UNPOSTED', 'ASSET_WITHOUT_ACQUISITION_DOC', 'INPUT_VAT_NONCASH_RISK', 'INPUT_VAT_NONCASH_COMPLIANCE'].includes(code)) {
    return {
      requiresEvidence: true,
      legalBasis: 'Luật Thuế GTGT 48/2024/QH15; Nghị định 123/2020/NĐ-CP; Thông tư 45/2013/TT-BTC về hồ sơ tài sản cố định',
      evidenceRuleSummary: 'Bắt buộc có tệp Hóa đơn GTGT đầu vào (PDF/XML) và chứng từ thanh toán không dùng tiền mặt (>= 5 triệu đồng) để hợp lệ khấu trừ thuế và trích khấu hao.',
      requiredDocuments: [
        'Hóa đơn GTGT đầu vào gốc (file XML và PDF)',
        'Ủy nhiệm chi / Sao kê ngân hàng thanh toán cho nhà cung cấp',
        'Biên bản bàn giao tài sản đưa vào sử dụng (đối với Tài sản cố định / CCDC)',
      ],
      steps: [
        { step: 1, title: 'Xem chi tiết tài sản hoặc hóa đơn đầu vào', detail: 'Bấm nút Xem ở bên phải để kiểm tra nhà cung cấp, MST, nguyên giá và thuế GTGT.' },
        { step: 2, title: 'Đính kèm Hóa đơn đầu vào XML/PDF và chứng từ thanh toán', detail: 'Tải tệp hóa đơn/UNC từ máy lên để lưu trữ vĩnh viễn cùng chứng từ.' },
        { step: 3, title: 'Ghi nhận hạch toán và liên kết', detail: 'Lưu hóa đơn đầu vào và tự động đóng cảnh báo.' },
      ],
    };
  }

  if (['UNBALANCED_GL', 'GL_FUTURE_OR_MISSING_DATE', 'EINVOICE_VAT_MATH_MISMATCH', 'EINVOICE_FUTURE_DATE', 'FINANCE_DOC_OVERPAID', 'TAX_DECLARATION_UNFILED', 'INVENTORY_LOW_OR_NEGATIVE', 'ASSET_MISSING_DEPRECIATION', 'ASSET_BROKEN_NO_REPAIR'].includes(code)) {
    return {
      requiresEvidence: requiresEvidence,
      legalBasis: 'Luật Kế toán 88/2015/QH13 (Điều 27 sửa chữa sổ kế toán); Luật Quản lý thuế 38/2019/QH14; Thông tư 200/133/99',
      evidenceRuleSummary: requiresEvidence
        ? 'Mọi bút toán điều chỉnh sổ cái, nộp thuế, nhập kho hay khấu hao bắt buộc có chứng từ gốc / giấy nộp tiền NSNN / biên bản đối chiếu đính kèm.'
        : 'Kiểm tra và cập nhật dữ liệu chuẩn xác theo chứng từ gốc đã lưu.',
      requiredDocuments: [
        code === 'TAX_DECLARATION_UNFILED'
          ? 'Giấy nộp tiền vào Ngân sách Nhà nước (PDF/XML từ cổng Thuế điện tử)'
          : 'Biên bản đối chiếu / Chứng từ kế toán gốc / Phiếu kiểm kê có phê duyệt',
      ],
      steps: [
        { step: 1, title: 'Xem chi tiết bản ghi sai lệch', detail: 'Bấm nút Xem ở bên phải từng dòng để xác định nguyên nhân chênh lệch.' },
        { step: 2, title: 'Đính kèm bằng chứng đối chiếu', detail: 'Tải lên giấy nộp tiền NSNN, biên bản đối chiếu hoặc phiếu kiểm kê làm căn cứ.' },
        { step: 3, title: 'Thực hiện điều chỉnh', detail: 'Lưu bút toán/cập nhật chuẩn theo nguyên tắc kế toán Việt Nam.' },
      ],
    };
  }

  // 7. Administrative / HR / Departments / Tasks / Backups / System (NO file evidence required!)
  if (['HR_EMPLOYEE_MISSING_DEPARTMENT', 'HR_ACTIVE_NO_CONTRACT', 'HR_CONTRACT_EXPIRED_OR_UNSIGNED', 'CONTRACT_EXPIRING_SOON', 'CONTRACT_INVALID_DATE_RANGE', 'CONTRACT_ZERO_VALUE_ACTIVE', 'BHXH_UNENROLLED_ACTIVE', 'EMPLOYEE_DUPLICATE_IDENTITY', 'USER_ACCOUNT_INACTIVE_PENDING', 'ORG_UNITS_MISSING'].includes(code)) {
    return {
      requiresEvidence: false,
      legalBasis: 'Bộ luật Lao động 45/2019/QH14 (Điều 13, 14, 20) và Luật Bảo hiểm xã hội 41/2024/QH15',
      evidenceRuleSummary: 'Nhóm nghiệp vụ Quản trị nhân sự, Phòng ban và Tài khoản nội bộ không yêu cầu tải tệp bằng chứng — có thể kiểm tra và cập nhật trực tiếp ngay.',
      requiredDocuments: [],
      steps: [
        { step: 1, title: 'Xem danh sách nhân sự / hợp đồng cần bổ sung', detail: 'Bấm nút Xem bên phải từng dòng nếu muốn xem chi tiết hồ sơ hiện tại.' },
        { step: 2, title: 'Chọn các dòng cần cập nhật và điền thông tin', detail: 'Chọn phòng ban, trạng thái kích hoạt hoặc thông tin hợp đồng / BHXH phù hợp.' },
        { step: 3, title: 'Lưu cập nhật', detail: 'Hệ thống cập nhật đồng bộ ngay lập tức và đóng cảnh báo.' },
      ],
    };
  }

  return {
    requiresEvidence,
    legalBasis: requiresEvidence
      ? 'Luật Kế toán 88/2015/QH13 (Điều 16-19) về chứng từ kế toán hợp pháp'
      : 'Quy chế quản trị nội bộ và kiểm soát vận hành doanh nghiệp',
    evidenceRuleSummary: requiresEvidence
      ? 'Nghiệp vụ tài chính - kế toán này yêu cầu đính kèm tệp chứng từ gốc hoặc chọn chứng từ đối chiếu có sẵn trong hệ thống.'
      : 'Nhóm nghiệp vụ quản trị / cấu hình nội bộ này không bắt buộc tải tệp bằng chứng — có thể rà soát và cập nhật trực tiếp.',
    requiredDocuments: requiresEvidence ? ['Tệp chứng từ gốc đối chiếu (PDF, XML, Ảnh hoặc Excel)'] : [],
    steps: [
      { step: 1, title: 'Kiểm tra danh sách mục cần xử lý', detail: 'Bấm nút Xem bên phải từng dòng để kiểm tra đầy đủ thông tin.' },
      ...(requiresEvidence
        ? [{ step: 2, title: 'Đính kèm bằng chứng đối chiếu', detail: 'Tải lên tệp chứng từ gốc hoặc chọn chứng từ có sẵn trong hệ thống.' }]
        : []),
      { step: requiresEvidence ? 3 : 2, title: 'Xác nhận lưu xử lý', detail: 'Hệ thống cập nhật dữ liệu và tự động rà soát đóng cảnh báo.' },
    ],
  };
}

export async function saveAlertEvidenceAttachment(dbConn = db, {
  alertId = '',
  alertCode = '',
  entityType = '',
  entityId = '',
  evidenceType = 'supporting_document',
  documentNumber = '',
  fileName = '',
  mimeType = 'application/octet-stream',
  contentBase64 = '',
  note = '',
  actorId = '',
} = {}) {
  const safeName = sanitizeFileName(fileName);
  const ext = path.extname(safeName).toLowerCase();
  if (!ALLOWED_EVIDENCE_EXTS.has(ext)) {
    throw createLinkError(422, `Định dạng tệp "${ext || 'không xác định'}" không được hỗ trợ. Chỉ chấp nhận PDF, XML, PNG, JPG, WEBP, XLSX, XLS, CSV, DOCX, TXT.`);
  }
  const cleanB64 = String(contentBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanB64) {
    throw createLinkError(422, 'Nội dung tệp bằng chứng bị trống.');
  }
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0) {
    throw createLinkError(422, 'Tệp bằng chứng không có dữ liệu hợp lệ.');
  }
  if (buf.length > MAX_EVIDENCE_BYTES) {
    throw createLinkError(422, 'Dung lượng tệp bằng chứng vượt quá giới hạn 10 MB.');
  }

  const id = randomUUID();
  const dir = getEvidenceStorageDir();
  const storedFile = `${id}_${safeName}`;
  const fullPath = path.join(dir, storedFile);
  writeFileSync(fullPath, buf);

  const now = new Date().toISOString();
  await dbConn.prepare(`
    INSERT INTO alert_evidence_attachments (
      id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
      file_name, stored_path, mime_type, file_size, note, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(alertId || '').trim(),
    String(alertCode || '').trim(),
    String(entityType || '').trim(),
    String(entityId || '').trim(),
    String(evidenceType || 'supporting_document').trim(),
    String(documentNumber || '').trim().slice(0, 120),
    safeName,
    storedFile,
    String(mimeType || 'application/octet-stream').trim().slice(0, 120),
    buf.length,
    String(note || '').trim().slice(0, 500),
    actorId || null,
    now,
  );

  return {
    id,
    alertId: String(alertId || '').trim(),
    alertCode: String(alertCode || '').trim(),
    entityType: String(entityType || '').trim(),
    entityId: String(entityId || '').trim(),
    evidenceType: String(evidenceType || 'supporting_document').trim(),
    documentNumber: String(documentNumber || '').trim(),
    fileName: safeName,
    mimeType: String(mimeType || 'application/octet-stream').trim(),
    fileSize: buf.length,
    note: String(note || '').trim(),
    createdAt: now,
    downloadUrl: `/api/v1/alerts/evidence/${id}/download`,
  };
}

export async function listAlertEvidenceAttachments(dbConn = db, { entityType = '', entityId = '', alertCode = '' } = {}) {
  const where = [];
  const params = [];
  if (entityType) { where.push('entity_type = ?'); params.push(entityType); }
  if (entityId) { where.push('entity_id = ?'); params.push(entityId); }
  if (alertCode) { where.push('alert_code = ?'); params.push(alertCode); }
  const sql = `SELECT id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number, file_name, mime_type, file_size, note, created_by, created_at
    FROM alert_evidence_attachments ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 100`;
  const rows = await dbConn.prepare(sql).all(...params).catch(() => []);
  return rows.map((r) => ({
    id: r.id,
    alertId: r.alert_id || '',
    alertCode: r.alert_code || '',
    entityType: r.entity_type || '',
    entityId: r.entity_id || '',
    evidenceType: r.evidence_type || 'supporting_document',
    documentNumber: r.document_number || '',
    fileName: r.file_name,
    mimeType: r.mime_type || 'application/octet-stream',
    fileSize: Number(r.file_size || 0),
    note: r.note || '',
    createdAt: r.created_at,
    downloadUrl: `/api/v1/alerts/evidence/${r.id}/download`,
  }));
}

export async function readAlertEvidenceFile(dbConn = db, id) {
  const cleanId = String(id || '').trim();
  const row = await dbConn.prepare('SELECT * FROM alert_evidence_attachments WHERE id = ? LIMIT 1').get(cleanId);
  if (!row) throw createLinkError(404, 'Không tìm thấy tệp bằng chứng.');
  const fullPath = path.join(getEvidenceStorageDir(), path.basename(row.stored_path || ''));
  if (!existsSync(fullPath)) {
    throw createLinkError(404, 'Tệp bằng chứng không tồn tại trên đĩa lưu trữ.');
  }
  return {
    fileName: row.file_name,
    mimeType: row.mime_type || 'application/octet-stream',
    buffer: readFileSync(fullPath),
  };
}

export async function deleteAlertEvidenceAttachment(dbConn = db, id) {
  const cleanId = String(id || '').trim();
  const row = await dbConn.prepare('SELECT * FROM alert_evidence_attachments WHERE id = ? LIMIT 1').get(cleanId);
  if (!row) throw createLinkError(404, 'Không tìm thấy tệp bằng chứng.');
  await dbConn.prepare('DELETE FROM alert_evidence_attachments WHERE id = ?').run(cleanId);
  const refs = await dbConn.prepare('SELECT COUNT(*) AS cnt FROM alert_evidence_attachments WHERE stored_path = ?').get(row.stored_path).catch(() => ({ cnt: 0 }));
  if (Number(refs?.cnt || 0) === 0 && row.stored_path) {
    const fullPath = path.join(getEvidenceStorageDir(), path.basename(row.stored_path));
    if (existsSync(fullPath)) {
      try { unlinkSync(fullPath); } catch {}
    }
  }
  return { deleted: true, id: cleanId };
}

export async function verifyAndBindEvidence(dbConn = db, {
  alertId = '',
  alertCode = '',
  dialogKind = '',
  evidenceAttachmentIds = [],
  linkedEvidenceId = '',
  evidenceDocumentNumber = '',
  evidenceNote = '',
  targetEntities = [],
  actorId = '',
} = {}) {
  const guide = getAlertComplianceGuide(alertCode, dialogKind);
  const cleanAttIds = Array.isArray(evidenceAttachmentIds)
    ? [...new Set(evidenceAttachmentIds.map((x) => String(x || '').trim()).filter(Boolean))]
    : [];
  const cleanLinkedId = String(linkedEvidenceId || '').trim();

  const validAttachments = [];
  for (const attId of cleanAttIds) {
    const row = await dbConn.prepare('SELECT * FROM alert_evidence_attachments WHERE id = ? LIMIT 1').get(attId).catch(() => null);
    if (row) validAttachments.push(row);
  }

  let verifiedSystemEvidence = null;
  if (cleanLinkedId && cleanLinkedId.includes(':')) {
    const sep = cleanLinkedId.indexOf(':');
    const evType = cleanLinkedId.slice(0, sep);
    const evId = cleanLinkedId.slice(sep + 1);
    const tableMap = {
      finance_input_einvoice: 'finance_input_einvoices',
      bank_transaction: 'tax_hub_bank_transactions',
      tax_hub_einvoice: 'tax_hub_einvoices',
      finance_document: 'finance_documents',
      contract: 'contracts',
      cash_transaction: 'finance_cash_transactions',
    };
    const tbl = tableMap[evType];
    if (tbl && evId) {
      const found = await dbConn.prepare(`SELECT id FROM ${tbl} WHERE id = ? LIMIT 1`).get(evId).catch(() => null);
      if (found?.id) verifiedSystemEvidence = { entityType: evType, entityId: evId };
    }
  }

  if (guide.requiresEvidence && validAttachments.length === 0 && !verifiedSystemEvidence) {
    throw createLinkError(
      422,
      `Thiếu bằng chứng đối chiếu theo ${guide.legalBasis}: Nghiệp vụ này bắt buộc phải tải lên ít nhất 1 tệp chứng từ gốc (PDF/XML/Ảnh/Excel) hoặc chọn chứng từ gốc có sẵn trong hệ thống. Tuyệt đối không được tạo chứng từ từ hư không.`,
      'EVIDENCE_REQUIRED',
    );
  }

  const now = new Date().toISOString();
  const cleanTargets = (Array.isArray(targetEntities) ? targetEntities : [])
    .filter((t) => t && t.entityType && t.entityId);

  // Bind uploaded evidence files to every affected target entity so alerts auto-close reliably
  if (validAttachments.length > 0 && cleanTargets.length > 0) {
    for (let i = 0; i < validAttachments.length; i += 1) {
      const att = validAttachments[i];
      for (let j = 0; j < cleanTargets.length; j += 1) {
        const tgt = cleanTargets[j];
        if (j === 0 && (!att.entity_id || att.entity_id === tgt.entityId)) {
          await dbConn.prepare(`
            UPDATE alert_evidence_attachments
            SET alert_id = COALESCE(NULLIF(?, ''), alert_id),
                alert_code = COALESCE(NULLIF(?, ''), alert_code),
                entity_type = ?,
                entity_id = ?,
                document_number = COALESCE(NULLIF(?, ''), document_number),
                note = COALESCE(NULLIF(?, ''), note)
            WHERE id = ?
          `).run(alertId, alertCode, tgt.entityType, tgt.entityId, evidenceDocumentNumber, evidenceNote, att.id);
        } else {
          const exists = await dbConn.prepare(
            'SELECT id FROM alert_evidence_attachments WHERE entity_type = ? AND entity_id = ? AND stored_path = ? LIMIT 1',
          ).get(tgt.entityType, tgt.entityId, att.stored_path).catch(() => null);
          if (!exists) {
            await dbConn.prepare(`
              INSERT INTO alert_evidence_attachments (
                id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
                file_name, stored_path, mime_type, file_size, note, created_by, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              randomUUID(),
              alertId || att.alert_id || '',
              alertCode || att.alert_code || '',
              tgt.entityType,
              tgt.entityId,
              att.evidence_type || 'supporting_document',
              evidenceDocumentNumber || att.document_number || '',
              att.file_name,
              att.stored_path,
              att.mime_type,
              att.file_size,
              evidenceNote || att.note || '',
              actorId || att.created_by || null,
              now,
            );
          }
        }
      }
    }
  } else if (verifiedSystemEvidence && cleanTargets.length > 0) {
    // Also record a verified system-link evidence row so compliance checks recognize it
    for (const tgt of cleanTargets) {
      const exists = await dbConn.prepare(
        'SELECT id FROM alert_evidence_attachments WHERE entity_type = ? AND entity_id = ? AND evidence_type = ? AND document_number = ? LIMIT 1',
      ).get(tgt.entityType, tgt.entityId, 'system_linked_doc', `${verifiedSystemEvidence.entityType}:${verifiedSystemEvidence.entityId}`).catch(() => null);
      if (!exists) {
        await dbConn.prepare(`
          INSERT INTO alert_evidence_attachments (
            id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
            file_name, stored_path, mime_type, file_size, note, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, 'system_linked_doc', ?, ?, '', 'application/json', 0, ?, ?, ?)
        `).run(
          randomUUID(),
          alertId || '',
          alertCode || '',
          tgt.entityType,
          tgt.entityId,
          `${verifiedSystemEvidence.entityType}:${verifiedSystemEvidence.entityId}`,
          evidenceDocumentNumber || `${verifiedSystemEvidence.entityType}:${verifiedSystemEvidence.entityId}`,
          evidenceNote || 'Liên kết chứng từ gốc trong hệ thống',
          actorId || null,
          now,
        );
      }
    }
  }

  return {
    guide,
    attachmentsCount: validAttachments.length,
    verifiedSystemEvidence,
  };
}

export function enrichAffectedItemRow(item, fallbackSeverity = 'warning') {
  if (!item || typeof item !== 'object') return item;
  const vals = item.values || {};
  const label = String(item.label || '');
  const parts = label.split('·').map((s) => s.trim()).filter(Boolean);

  const code = String(
    item.code
    || vals.invoiceNumber
    || vals.referenceCode
    || vals.code
    || vals.employeeCode
    || parts[0]
    || item.id
    || '',
  ).trim();

  const date = String(
    item.date
    || vals.docDate
    || vals.transactionDate
    || vals.issuedDate
    || vals.dueDate
    || vals.startDate
    || vals.endDate
    || vals.entryDate
    || parts.find((p) => /^\d{4}-\d{2}-\d{2}/.test(p))
    || '',
  ).slice(0, 10);

  const party = String(
    item.party
    || vals.partnerName
    || vals.buyerName
    || vals.counterparty
    || vals.employeeName
    || vals.fullName
    || vals.name
    || vals.accountHolder
    || '',
  ).trim();

  const amountNum = item.amount !== undefined
    ? toVndInt(item.amount)
    : (vals.amount !== undefined
      ? toVndInt(vals.amount)
      : (vals.salary !== undefined ? toVndInt(vals.salary) : undefined));

  const summary = String(
    item.summary
    || vals.description
    || vals.title
    || vals.itemName
    || vals.note
    || (parts.length > 2 ? parts.slice(2).join(' · ') : label),
  ).trim();

  let warningTag = String(item.warningTag || '').trim();
  let severity = item.severity || fallbackSeverity;
  if (!warningTag && party) {
    const inter = detectPaymentIntermediaryBuyer(party);
    if (inter.isIntermediary) {
      warningTag = `Sai khách hàng · ${inter.matchedProvider}`;
      severity = 'error';
    }
  }

  let entityType = String(item.entityType || vals.sourceEntityType || '').trim();
  let entityId = String(item.entityId || vals.sourceEntityId || '').trim();
  if (!entityType && typeof item.id === 'string' && item.id.includes(':')) {
    const sep = item.id.indexOf(':');
    entityType = item.id.slice(0, sep);
    entityId = item.id.slice(sep + 1);
  }

  const details = Array.isArray(item.details) && item.details.length > 0
    ? item.details
    : [
        { label: 'Mã / Số chứng từ', value: code || '-' },
        ...(date ? [{ label: 'Ngày chứng từ', value: date }] : []),
        ...(party ? [{ label: 'Đối tượng / Khách hàng', value: party }] : []),
        ...(amountNum !== undefined && amountNum > 0 ? [{ label: 'Số tiền', value: `${amountNum.toLocaleString('vi-VN')} đ` }] : []),
        ...(summary ? [{ label: 'Nội dung / Diễn giải', value: summary }] : []),
        ...(item.evidenceSummary ? [{ label: 'Bằng chứng hiện có', value: item.evidenceSummary }] : []),
        ...(item.status ? [{ label: 'Trạng thái hiện tại', value: item.status }] : []),
        ...(warningTag ? [{ label: 'Cảnh báo', value: warningTag }] : []),
      ];

  return {
    ...item,
    code,
    date,
    party,
    summary,
    ...(amountNum !== undefined ? { amount: amountNum } : {}),
    status: item.status || '',
    severity,
    warningTag,
    evidenceSummary: item.evidenceSummary || '',
    entityType,
    entityId,
    details,
  };
}

export function enrichPrefillResponse(prefill) {
  if (!prefill || typeof prefill !== 'object') return prefill;
  const alertCode = prefill.alert?.alertCode || '';
  const dialogKind = prefill.dialogKind || '';
  const fallbackSev = prefill.alert?.severity || 'warning';
  const complianceGuide = prefill.complianceGuide || getAlertComplianceGuide(alertCode, dialogKind);
  const rawItems = Array.isArray(prefill.affectedItems) ? prefill.affectedItems : [];
  const enrichedItems = rawItems.map((it) => enrichAffectedItemRow(it, fallbackSev));
  return {
    ...prefill,
    affectedItems: enrichedItems,
    totalAffectedCount: typeof prefill.totalAffectedCount === 'number' ? prefill.totalAffectedCount : enrichedItems.length,
    complianceGuide,
    existingEvidenceOptions: Array.isArray(prefill.existingEvidenceOptions) ? prefill.existingEvidenceOptions : [],
  };
}

export function sanitizeIntermediaryBuyerForPrefill(rawName) {
  const s = String(rawName || '').trim();
  if (!s) return DEFAULT_CONSUMER_BUYER_NAME;
  if (detectPaymentIntermediaryBuyer(s).isIntermediary) {
    return DEFAULT_CONSUMER_BUYER_NAME;
  }
  return s;
}
