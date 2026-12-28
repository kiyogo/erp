import type { HelpVisualSceneSpec } from './HelpVisualScene';

export interface HelpGuideEntry {
  title: string;
  summary: string;
  steps: string[];
  visual: HelpVisualSceneSpec;
}

export const HELP_GUIDES: Record<string, HelpGuideEntry> = {
  /* ===================== ALERT QUICK-RESOLVE GUIDES ===================== */
  fix_cross_doc_buyer_mismatch: {
    title: 'Sửa tên khách bị lệch',
    summary: 'Cùng 1 lần bán hàng nhưng Đơn bán, Hóa đơn và Phiếu thu đang ghi 2 tên khác nhau.',
    steps: [
      'Chọn Tên khách cần giữ (nên chọn Lấy tên người chuyển tiền hoặc Ghi Bán cho người tiêu dùng).',
      'Bấm nút Sửa / Áp dụng ở góc dưới phải để phần mềm tự sửa khớp cả Đơn bán, Hóa đơn và Phiếu thu.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Sửa tên khách bị lệch',
      wrongTitle: 'Đang bị lệch tên',
      wrongRows: [
        { label: 'Đơn bán hàng', value: 'Bán cho người tiêu dùng' },
        { label: 'Phiếu thu ngân hàng', value: 'NGUYEN VAN AN', isError: true },
      ],
      wrongNote: 'Hai chứng từ cùng 1 giao dịch phải khớp tên khách.',
      rightTitle: 'Tự đồng bộ 1 chạm',
      rightFieldLabel: 'Tên khách cần giữ',
      rightFieldValue: 'Lấy tên người chuyển tiền',
      rightFieldKind: 'select',
      rightActionLabel: 'Áp dụng cho các mục đã chọn',
      rightActionIcon: 'save',
    },
  },
  create_purchase_order: {
    title: 'Bổ sung hóa đơn mua hàng',
    summary: 'Khoản tiền đã chi ra cần có hóa đơn của người bán để được tính chi phí hợp lệ.',
    steps: [
      'Bấm Chọn tệp để tải ảnh hoặc file PDF/XML hóa đơn mua vào của nhà cung cấp.',
      'Kiểm tra Nhà cung cấp và bấm Lưu hóa đơn để gắn chứng từ hợp lệ vào khoản chi.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Bổ sung hóa đơn mua hàng',
      wrongTitle: 'Thiếu hóa đơn đầu vào',
      wrongRows: [
        { label: 'Khoản chi ngân hàng', value: 'PCNH-20261215 (-1.150.000 ₫)' },
        { label: 'Hóa đơn mua vào', value: 'Chưa có tệp hóa đơn', isError: true },
      ],
      wrongNote: 'Khoản chi chưa có hóa đơn sẽ không được tính chi phí hợp lệ.',
      rightTitle: 'Gắn hóa đơn ngay',
      rightFieldLabel: 'Hóa đơn mua hàng',
      rightFieldValue: 'Chọn tệp (hoa_don_mua.pdf)',
      rightFieldKind: 'upload',
      rightActionLabel: 'Lưu hóa đơn',
      rightActionIcon: 'save',
    },
  },
  create_or_post_input_invoice: {
    title: 'Bổ sung hóa đơn đầu vào',
    summary: 'Đơn mua hàng chưa gắn hóa đơn thuế giá trị gia tăng của nhà cung cấp.',
    steps: [
      'Tải file PDF hoặc XML hóa đơn mua hàng từ nhà cung cấp.',
      'Bấm Lưu hóa đơn để tự ghi nhận chứng từ hợp lệ.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Bổ sung hóa đơn đầu vào',
      wrongTitle: 'Chưa gắn hóa đơn',
      wrongRows: [
        { label: 'Đơn mua hàng', value: 'DMH-001 (5.400.000 ₫)' },
        { label: 'Hóa đơn VAT', value: 'Chưa đính kèm', isError: true },
      ],
      rightTitle: 'Đính kèm hóa đơn',
      rightFieldLabel: 'Tệp hóa đơn mua vào',
      rightFieldValue: 'Chọn tệp PDF hoặc XML',
      rightFieldKind: 'upload',
      rightActionLabel: 'Lưu hóa đơn',
      rightActionIcon: 'save',
    },
  },
  create_sales_order: {
    title: 'Lập đơn bán hàng',
    summary: 'Tiền khách chuyển vào cần có Đơn bán hàng trước khi xuất Hóa đơn điện tử.',
    steps: [
      'Chọn Nguồn thu để phần mềm tự lấy đúng tên hàng hóa và thuế suất.',
      'Bấm Áp dụng để tự tạo Đơn bán cho toàn bộ khoản thu đã chọn.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Lập đơn bán hàng từ tiền thu',
      wrongTitle: 'Có tiền vào nhưng chưa có đơn bán',
      wrongRows: [
        { label: 'Phiếu thu tiền', value: 'PTNH-001 (+500.000 ₫)' },
        { label: 'Đơn bán / Hóa đơn', value: 'Chưa tạo đơn bán hàng', isError: true },
      ],
      rightTitle: 'Tạo đơn bán tự động',
      rightFieldLabel: 'Nguồn thu',
      rightFieldValue: 'Kênh bán hàng chính',
      rightFieldKind: 'select',
      rightActionLabel: 'Tạo Đơn bán hàng',
      rightActionIcon: 'save',
    },
  },
  assign_shop_source: {
    title: 'Chọn Nguồn thu',
    summary: 'Nguồn thu cho biết khoản tiền này bán từ kênh nào để tự điền đúng tên hàng khi xuất hóa đơn.',
    steps: [
      'Chọn 1 Nguồn thu trong ô chọn (hoặc bấm dấu + để thêm nguồn thu mới).',
      'Bấm nút Gắn Nguồn thu ở góc dưới phải để gắn cho toàn bộ các dòng đã chọn.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Gắn Nguồn thu cho chứng từ',
      wrongTitle: 'Chưa rõ nguồn bán',
      wrongRows: [
        { label: 'Chứng từ', value: 'PTNH-008 (+250.000 ₫)' },
        { label: 'Nguồn thu', value: 'Chưa chọn nguồn thu', isError: true },
      ],
      wrongNote: 'Phải có Nguồn thu mới lấy đúng tên hàng khi xuất hóa đơn.',
      rightTitle: 'Gắn Nguồn thu chuẩn',
      rightFieldLabel: 'Nguồn thu',
      rightFieldValue: 'Website bán hàng',
      rightFieldKind: 'select',
      rightActionLabel: 'Áp dụng',
      rightActionIcon: 'save',
    },
  },
  create_shop_source: {
    title: 'Thêm Nguồn thu mới',
    summary: 'Tạo ít nhất 1 Nguồn thu để gắn với sản phẩm, phiếu thu và hóa đơn điện tử.',
    steps: [
      'Nhập Tên nguồn thu (ví dụ: Cửa hàng trực tiếp hoặc Website bán hàng).',
      'Bấm Lưu nguồn thu để hệ thống tự áp dụng cho các đơn mới.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Thêm Nguồn thu mới',
      fields: [
        { label: 'Tên nguồn thu', value: 'Cửa hàng bán lẻ', kind: 'input', stepIndex: 1 },
        { label: 'Thuộc đơn vị', value: 'Trụ sở chính', kind: 'select' },
        { label: 'Tên người mua mặc định', value: 'Bán cho người tiêu dùng', kind: 'input', span: 2 },
      ],
      footerButtons: [
        { label: 'Hủy' },
        { label: 'Lưu nguồn thu', primary: true, icon: 'save', stepIndex: 2 },
      ],
    },
  },
  create_cash_voucher: {
    title: 'Ghi giao dịch ngân hàng vào sổ thu chi',
    summary: 'Tiền đã biến động trên sao kê ngân hàng nhưng chưa được ghi thành Phiếu thu hoặc Phiếu chi.',
    steps: [
      'Kiểm tra Loại phiếu (Thu hoặc Chi), Nguồn thu và tên khách hàng.',
      'Bấm Lưu để tự tạo phiếu thu chi và cập nhật số dư Sổ Cái.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Ghi vào Sổ thu chi',
      wrongTitle: 'Tiền ở ngân hàng chưa vào sổ',
      wrongRows: [
        { label: 'Sao kê ngân hàng', value: '+350.000 ₫ (Chuyển khoản)' },
        { label: 'Trạng thái sổ sách', value: 'Chưa lập phiếu thu', isError: true },
      ],
      rightTitle: 'Tạo phiếu thu chi khớp sao kê',
      rightFieldLabel: 'Nguồn thu',
      rightFieldValue: 'Kênh bán hàng chính',
      rightFieldKind: 'select',
      rightActionLabel: 'Lưu Phiếu thu',
      rightActionIcon: 'save',
    },
  },
  fix_cash_missing_statement: {
    title: 'Kiểm tra phiếu ngân hàng chưa có sao kê',
    summary: 'Chọn đúng nguồn tiền thực tế cho phiếu (đối chiếu Nguồn thu và Sản phẩm hợp lệ, Quỹ tiền mặt, hoặc Bù trừ công nợ).',
    steps: [
      'Chọn Cách xử lý (Đối chiếu Nguồn thu và Sản phẩm hợp lệ, Quỹ tiền mặt, hoặc Bù trừ công nợ).',
      'Bấm Áp dụng xử lý để cập nhật sổ sách.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Phiếu ngân hàng chưa có sao kê',
      wrongTitle: 'Thiếu sao kê ngân hàng',
      wrongRows: [
        { label: 'Phiếu thu / chi', value: 'PTNH-004 (120.000 ₫)' },
        { label: 'Nguồn đối chiếu', value: 'Chưa gắn sao kê hoặc chứng từ đối soát', isError: true },
      ],
      rightTitle: 'Chuyển đúng nguồn thực tế',
      rightFieldLabel: 'Cách xử lý',
      rightFieldValue: 'Đối chiếu Nguồn thu và Sản phẩm / Quỹ tiền mặt / Bù trừ công nợ',
      rightFieldKind: 'select',
      rightActionLabel: 'Áp dụng xử lý',
      rightActionIcon: 'save',
    },
  },
  fix_einvoice_buyer_name: {
    title: 'Sửa tên người mua trên hóa đơn',
    summary: 'Ví điện tử (MoMo, VNPay, ZaloPay...) chỉ là bên chuyển tiền hộ, không phải khách mua hàng.',
    steps: [
      'Đổi Tên người mua thành "Bán cho người tiêu dùng" hoặc tên khách thật.',
      'Bấm Lưu để cập nhật lại bản nháp hóa đơn trước khi phát hành.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Sửa tên người mua hóa đơn',
      wrongTitle: 'Ghi nhầm tên ví thanh toán',
      wrongRows: [
        { label: 'Hóa đơn nháp', value: 'HD-NHAP-015 (200.000 ₫)' },
        { label: 'Tên người mua', value: 'Ví MoMo', isError: true },
      ],
      wrongNote: 'Không được xuất hóa đơn đứng tên ví/cổng thanh toán.',
      rightTitle: 'Đổi về đúng người mua',
      rightFieldLabel: 'Tên người mua chuẩn',
      rightFieldValue: 'Bán cho người tiêu dùng',
      rightFieldKind: 'input',
      rightActionLabel: 'Cập nhật hóa đơn',
      rightActionIcon: 'save',
    },
  },
  fix_sales_doc_buyer: {
    title: 'Sửa tên khách hàng trên đơn bán',
    summary: 'Đơn bán hàng đang ghi tên ví điện tử hoặc cổng thanh toán thay vì tên khách mua thật.',
    steps: [
      'Đổi tên khách hàng thành tên người mua thật hoặc "Bán cho người tiêu dùng".',
      'Bấm Áp dụng để cập nhật toàn bộ đơn bán bị nhầm.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Chuẩn hóa tên khách đơn bán',
      wrongTitle: 'Nhầm tên ví trung gian',
      wrongRows: [
        { label: 'Đơn bán hàng', value: 'DBH-021 (150.000 ₫)' },
        { label: 'Khách hàng', value: 'VNPay / ZaloPay', isError: true },
      ],
      rightTitle: 'Đổi về khách hàng chuẩn',
      rightFieldLabel: 'Tên khách hàng',
      rightFieldValue: 'Bán cho người tiêu dùng',
      rightFieldKind: 'input',
      rightActionLabel: 'Áp dụng',
      rightActionIcon: 'save',
    },
  },
  fix_cash_intermediary_buyer: {
    title: 'Sửa tên người nộp tiền trên phiếu thu',
    summary: 'Phiếu thu đang ghi tên cổng trung gian thanh toán thay vì khách hàng thực tế.',
    steps: [
      'Đổi đối tượng nộp tiền về "Bán cho người tiêu dùng" hoặc tên khách chuyển khoản.',
      'Bấm Áp dụng để đồng bộ lại sổ thu chi.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Chuẩn hóa đối tượng phiếu thu',
      wrongTitle: 'Ghi tên ví thu hộ',
      wrongRows: [
        { label: 'Phiếu thu', value: 'PTNH-099 (+80.000 ₫)' },
        { label: 'Người nộp tiền', value: 'Ví MoMo', isError: true },
      ],
      rightTitle: 'Khớp tên người mua',
      rightFieldLabel: 'Người nộp tiền',
      rightFieldValue: 'Bán cho người tiêu dùng',
      rightFieldKind: 'input',
      rightActionLabel: 'Áp dụng',
      rightActionIcon: 'save',
    },
  },
  fix_crm_intermediary_customer: {
    title: 'Chuyển ví thanh toán sang Đối tác trung gian',
    summary: 'Đơn vị trung gian thanh toán (MoMo, VNPay...) đang bị xếp nhầm vào danh sách Khách hàng.',
    steps: [
      'Giữ phân loại chuyển sang Đối tác trung gian.',
      'Bấm Áp dụng để tách đúng danh bạ khách hàng và đối tác.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Phân loại lại danh bạ',
      wrongTitle: 'Xếp nhầm nhóm',
      wrongRows: [
        { label: 'Tên trong danh bạ', value: 'Ví MoMo / VNPay' },
        { label: 'Nhóm hiện tại', value: 'Khách hàng', isError: true },
      ],
      rightTitle: 'Đúng nhóm đối tác',
      rightFieldLabel: 'Chuyển sang nhóm',
      rightFieldValue: 'Đối tác trung gian',
      rightFieldKind: 'select',
      rightActionLabel: 'Áp dụng',
      rightActionIcon: 'save',
    },
  },
  reset_shop_buyer_default: {
    title: 'Đặt lại tên khách mặc định của Nguồn thu',
    summary: 'Nguồn thu nên dùng mặc định "Bán cho người tiêu dùng" để tránh nhầm tên khi xuất hóa đơn lẻ.',
    steps: [
      'Kiểm tra lại tên người mua mặc định ở ô bên dưới.',
      'Bấm Lưu để đặt lại về "Bán cho người tiêu dùng".',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Cài đặt Nguồn thu',
      wrongTitle: 'Tên mặc định không chuẩn',
      wrongRows: [
        { label: 'Tên khách mặc định', value: 'Ví trung gian / tên riêng cố định', isError: true },
      ],
      rightTitle: 'Đặt lại mặc định chuẩn',
      rightFieldLabel: 'Tên khách mặc định',
      rightFieldValue: 'Bán cho người tiêu dùng',
      rightFieldKind: 'input',
      rightActionLabel: 'Lưu cấu hình',
      rightActionIcon: 'save',
    },
  },
  approve_cash_vouchers: {
    title: 'Duyệt các phiếu thu chi chờ duyệt',
    summary: 'Phiếu đang ở trạng thái Chờ duyệt sẽ chưa được cộng vào tổng doanh thu, dòng tiền và báo cáo.',
    steps: [
      'Rà nhanh danh sách phiếu đã tích chọn xem số tiền đã khớp thực tế chưa.',
      'Bấm Áp dụng để chuyển sang Đã hoàn thành và tự ghi Sổ Cái.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Duyệt phiếu thu chi',
      wrongTitle: 'Chưa cộng vào báo cáo',
      wrongRows: [
        { label: 'Phiếu thu chi', value: 'PTNH-012 (+500.000 ₫)' },
        { label: 'Trạng thái', value: 'Chờ duyệt', isError: true },
      ],
      rightTitle: 'Hoàn thành và ghi sổ',
      rightRows: [
        { label: 'Trạng thái mới', value: 'Đã hoàn thành (đã ghi Sổ Cái)', isSuccess: true },
      ],
      rightActionLabel: 'Duyệt các phiếu đã chọn',
      rightActionIcon: 'save',
    },
  },
  cancel_duplicate_vouchers: {
    title: 'Hủy phiếu bị tạo trùng',
    summary: 'Cùng 1 giao dịch ngân hàng bị lập nhiều hơn 1 phiếu thu chi khiến số tiền bị tính gấp đôi.',
    steps: [
      'Giữ lại 1 phiếu gốc đúng nhất, tích chọn các phiếu bị trùng thừa.',
      'Bấm Áp dụng để hủy bản trùng và cân lại số dư sổ sách.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Xử lý phiếu trùng lặp',
      wrongTitle: 'Một giao dịch ghi 2 lần',
      wrongRows: [
        { label: 'Phiếu 1 (gốc)', value: 'PTNH-101 (+200.000 ₫)' },
        { label: 'Phiếu 2 (trùng)', value: 'PTNH-102 (+200.000 ₫)', isError: true },
      ],
      rightTitle: 'Chỉ giữ 1 phiếu duy nhất',
      rightRows: [
        { label: 'Phiếu 1', value: 'Giữ nguyên (+200.000 ₫)', isSuccess: true },
        { label: 'Phiếu 2', value: 'Đã hủy bỏ' },
      ],
      rightActionLabel: 'Hủy các phiếu trùng',
      rightActionIcon: 'save',
    },
  },
  fix_einvoice_draft_item: {
    title: 'Sửa tên hàng hóa trên bản nháp hóa đơn',
    summary: 'Tên hàng hóa trên hóa đơn phải ghi rõ đúng sản phẩm hoặc dịch vụ thực tế bán cho khách.',
    steps: [
      'Nhập đúng tên sản phẩm, dịch vụ và đơn vị tính.',
      'Bấm Lưu để cập nhật bản nháp hóa đơn trước khi phát hành.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Sửa tên hàng hóa đơn nháp',
      wrongTitle: 'Tên hàng quá chung chung',
      wrongRows: [
        { label: 'Tên hàng trên nháp', value: 'Dịch vụ chung chung', isError: true },
      ],
      rightTitle: 'Ghi rõ tên hàng thực tế',
      rightFieldLabel: 'Tên hàng hóa, dịch vụ',
      rightFieldValue: 'Gói dịch vụ theo đúng Nguồn thu',
      rightFieldKind: 'input',
      rightActionLabel: 'Cập nhật bản nháp',
      rightActionIcon: 'save',
    },
  },
  fix_einvoice_vat_math: {
    title: 'Tính lại tiền thuế trên hóa đơn nháp',
    summary: 'Tiền hàng cộng tiền thuế GTGT đang lệch so với tổng tiền thanh toán.',
    steps: [
      'Chọn thuế suất đúng cho từng bản nháp (0%, 5%, 8% hoặc 10%).',
      'Bấm Áp dụng để hệ thống tự tính tròn số chính xác.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Cân lại công thức thuế GTGT',
      wrongTitle: 'Lệch công thức cộng tiền',
      wrongRows: [
        { label: 'Tiền hàng + Thuế', value: '100.000 + 8.000 != 110.000 ₫', isError: true },
      ],
      rightTitle: 'Tự tính khớp từng đồng',
      rightRows: [
        { label: 'Sau khi tính lại', value: '101.852 + 8.148 = 110.000 ₫', isSuccess: true },
      ],
      rightActionLabel: 'Tính lại tiền thuế',
      rightActionIcon: 'save',
    },
  },
  record_einvoice_04ss_evidence: {
    title: 'Lưu bằng chứng Mẫu 04/SS-HĐĐT hoặc hóa đơn điều chỉnh giảm về 0',
    summary: 'Hóa đơn đã cấp mã CQT không được xóa trực tiếp. Cần xử lý trên cổng nhà cung cấp HĐĐT hoặc Cổng Thuế điện tử rồi tải tệp xác nhận vào đây.',
    steps: [
      'Bấm Mở hóa đơn để đối chiếu đúng số hóa đơn và mã CQT.',
      'Nộp Mẫu 04/SS-HĐĐT hoặc lập hóa đơn điều chỉnh giảm về 0 trên cổng HĐĐT / Cổng Thuế điện tử.',
      'Tải PDF/XML xác nhận và nhập số thông báo rồi bấm Lưu xác nhận 04/SS.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Xử lý hóa đơn xuất nhầm giao dịch không phải doanh thu',
      wrongTitle: 'Cảnh báo chặn',
      wrongRows: [{ label: 'Hóa đơn đã cấp mã CQT', value: 'Chưa có 04/SS hoặc HĐ điều chỉnh', isError: true }],
      rightTitle: 'Sau khi lưu bằng chứng',
      rightRows: [{ label: 'Hóa đơn gốc', value: 'Giữ nguyên dữ liệu CQT, đã đính kèm bằng chứng', isSuccess: true }],
      rightActionLabel: 'Lưu xác nhận 04/SS',
      rightActionIcon: 'save',
    },
  },
  navigate_invoice_review: {
    title: 'Rà soát hóa đơn điện tử',
    summary: 'Đối chiếu nội dung hóa đơn với chứng từ gốc và dữ liệu của nhà cung cấp trước khi xử lý sai sót.',
    steps: [
      'Mở danh sách hóa đơn và tìm theo số hóa đơn hoặc mã tham chiếu.',
      'Kiểm tra từng dòng hàng trên bản nháp. Với hóa đơn đã phát hành, xác định trường hợp cần thông báo, điều chỉnh hoặc thay thế.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Đối chiếu hóa đơn điện tử',
      wrongTitle: 'Cần rà soát',
      wrongRows: [{ label: 'Ngày lập hoặc tiền thuế', value: 'Có chênh lệch', isError: true }],
      rightTitle: 'Kiểm tra chứng từ gốc',
      rightRows: [{ label: 'Hóa đơn đã phát hành', value: 'Giữ nguyên bản gốc', isSuccess: true }],
      rightActionLabel: 'Mở danh sách hóa đơn',
      rightActionIcon: 'eye',
    },
  },
  navigate_intermediary_issued: {
    title: 'Xử lý hóa đơn đã phát hành bị ghi tên ví thanh toán',
    summary: 'Hóa đơn đã gửi cơ quan thuế không được sửa trực tiếp mà cần lập biên bản điều chỉnh hoặc thay thế.',
    steps: [
      'Bấm Mở danh sách để đi tới đúng các hóa đơn đã phát hành bị lỗi.',
      'Dùng chức năng Điều chỉnh hoặc Thay thế hóa đơn theo hướng dẫn cơ quan thuế.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Hóa đơn đã phát hành sai tên người mua',
      wrongTitle: 'Đã cấp mã cơ quan thuế',
      wrongRows: [
        { label: 'Người mua đã phát hành', value: 'Ví MoMo / VNPay', isError: true },
      ],
      rightTitle: 'Lập hóa đơn điều chỉnh / thay thế',
      rightRows: [
        { label: 'Thao tác cần làm', value: 'Mở trang Hóa đơn điện tử -> Điều chỉnh tên người mua', isSuccess: true },
      ],
      rightActionLabel: 'Mở danh sách hóa đơn',
      rightActionIcon: 'eye',
    },
  },
  navigate_generic_issued: {
    title: 'Kiểm tra hóa đơn đã phát hành có tên hàng chung chung',
    summary: 'Hóa đơn đã phát hành cần rà soát lại nội dung hàng hóa và điều chỉnh nếu ghi sai bản chất.',
    steps: [
      'Bấm Mở danh sách để xem các hóa đơn đã phát hành cần rà soát.',
      'Kiểm tra từng số hóa đơn và lập điều chỉnh khi cần thiết.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Rà soát hóa đơn đã phát hành',
      wrongTitle: 'Tên hàng chưa cụ thể',
      wrongRows: [
        { label: 'Tên hàng đã xuất', value: 'Mô tả chung chung', isError: true },
      ],
      rightTitle: 'Đối chiếu và điều chỉnh',
      rightRows: [
        { label: 'Bước tiếp theo', value: 'Mở danh sách hóa đơn -> Kiểm tra chi tiết từng số', isSuccess: true },
      ],
      rightActionLabel: 'Mở danh sách',
      rightActionIcon: 'eye',
    },
  },
  update_employee_dept: {
    title: 'Gán phòng ban cho nhân sự',
    summary: 'Nhân viên chưa thuộc phòng ban nào sẽ không lên đúng bảng chấm công và báo cáo nhân sự.',
    steps: [
      'Chọn Phòng ban làm việc của nhân sự (hoặc bấm dấu + tạo phòng mới).',
      'Bấm Áp dụng để cập nhật hồ sơ.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Gán phòng ban nhân sự',
      wrongTitle: 'Chưa xếp phòng ban',
      wrongRows: [
        { label: 'Phòng ban', value: 'Đang để trống', isError: true },
      ],
      rightTitle: 'Gán đúng đơn vị',
      rightFieldLabel: 'Phòng ban',
      rightFieldValue: 'Phòng Kinh doanh',
      rightFieldKind: 'select',
      rightActionLabel: 'Cập nhật phòng ban',
      rightActionIcon: 'save',
    },
  },
  create_or_update_contract: {
    title: 'Cập nhật hoặc gia hạn hợp đồng',
    summary: 'Hợp đồng sắp hết hạn hoặc đang chờ ký cần được gia hạn hoặc hoàn tất ký kết.',
    steps: [
      'Kiểm tra ngày hết hạn mới hoặc trạng thái ký.',
      'Bấm Lưu để cập nhật hợp đồng.',
    ],
    visual: {
      mode: 'diff_fix',
      screenTitle: 'Gia hạn hợp đồng',
      wrongTitle: 'Sắp hết hiệu lực',
      wrongRows: [
        { label: 'Tình trạng hợp đồng', value: 'Sắp hết hạn hoặc Chờ ký', isError: true },
      ],
      rightTitle: 'Cập nhật thời hạn mới',
      rightFieldLabel: 'Ngày hết hạn mới',
      rightFieldValue: 'Gia hạn thêm 12 tháng',
      rightFieldKind: 'input',
      rightActionLabel: 'Cập nhật hợp đồng',
      rightActionIcon: 'save',
    },
  },

  /* ===================== FINANCE MODULES & MODALS ===================== */
  finance_overview: {
    title: 'Tổng quan tài chính',
    summary: 'Xem nhanh tiền thu vào, tiền chi ra, sao kê chưa ghi sổ và công nợ quá hạn của công ty.',
    steps: [
      'Chọn khoảng thời gian (Tháng này, Quý này, Năm nay...) ở góc trên phải.',
      'Xem 4 thẻ số liệu chính để biết ngay sức khỏe dòng tiền hiện tại.',
      'Nếu có cảnh báo màu đỏ hoặc vàng ở đầu trang, bấm trực tiếp nút xử lý trên dòng cảnh báo.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Tổng quan tài chính',
      toolbarButtons: [
        { label: 'Tháng này', stepIndex: 1 },
        { label: 'Xuất', icon: 'download' },
        { label: 'Làm mới', icon: 'sync' },
      ],
      metrics: [
        { label: 'Tổng thực thu', value: '125.000.000 ₫', tone: 'success', stepIndex: 2 },
        { label: 'Tổng thực chi', value: '48.500.000 ₫', tone: 'danger', stepIndex: 2 },
        { label: 'Sao kê chưa ghi', value: '3 giao dịch', tone: 'warning', stepIndex: 3 },
        { label: 'Công nợ quá hạn', value: '0 ₫', tone: 'accent' },
      ],
      columns: [
        { label: 'Cảnh báo cần xử lý' },
        { label: 'Mức độ', width: '110px' },
      ],
      rows: [
        {
          cells: [
            { text: '3 giao dịch ngân hàng chưa ghi sổ thu' },
            { text: 'Cần xử lý', tone: 'warning', tag: true },
          ],
          actionLabel: 'Mở Thu chi',
          actionPrimary: true,
          actionStepIndex: 3,
        },
      ],
    },
  },
  cash_transactions: {
    title: 'Thu, chi tiền',
    summary: 'Ghi lại toàn bộ tiền thu vào và chi ra ở quỹ tiền mặt và tài khoản ngân hàng.',
    steps: [
      'Bấm Thu chi tự động để lấy giao dịch từ ngân hàng ghi nhanh hàng loạt.',
      'Bấm Lập phiếu thu / chi khi cần ghi tay 1 khoản thu hoặc chi mới.',
      'Dùng ô tìm kiếm hoặc bộ lọc ngày để tra lại phiếu cũ bất kỳ lúc nào.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Thu, chi tiền',
      searchPlaceholder: 'Tìm mã phiếu, khách hàng...',
      searchStepIndex: 3,
      toolbarButtons: [
        { label: 'Thu chi tự động', icon: 'sync', stepIndex: 1 },
        { label: 'Lập phiếu thu / chi', primary: true, icon: 'plus', stepIndex: 2 },
      ],
      columns: [
        { label: 'Mã phiếu' },
        { label: 'Đối tượng' },
        { label: 'Số tiền' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'PTNH-001', tone: 'accent' },
            { text: 'Bán cho người tiêu dùng' },
            { text: '+1.500.000 ₫', tone: 'success' },
            { text: 'Đã hoàn thành', tone: 'success', tag: true },
          ],
          actionLabel: 'Xem',
        },
      ],
    },
  },
  bank_sync_modal: {
    title: 'Thu chi tự động từ sao kê ngân hàng',
    summary: 'Lấy các giao dịch mới từ ngân hàng về để tạo nhanh phiếu thu chi và đơn bán hàng loạt.',
    steps: [
      'Chọn tài khoản ngân hàng và bấm Lấy sao kê mới từ API.',
      'Tích chọn các dòng giao dịch muốn ghi sổ trong bảng.',
      'Bấm Ghi phiếu thu chi ở góc dưới phải để hoàn tất tự động.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Đồng bộ sao kê ngân hàng',
      toolbarButtons: [
        { label: 'Lấy sao kê mới từ API', icon: 'sync', stepIndex: 1 },
        { label: 'Ghi phiếu thu chi', primary: true, icon: 'save', stepIndex: 3 },
      ],
      columns: [
        { label: 'Ngày' },
        { label: 'Nội dung chuyển tiền' },
        { label: 'Số tiền' },
        { label: 'Nguồn thu' },
      ],
      rows: [
        {
          cells: [
            { text: '16/12/2026' },
            { text: 'DH1029 Thanh toan don hang', stepIndex: 2 },
            { text: '+500.000 ₫', tone: 'success' },
            { text: 'Kênh bán hàng', tone: 'accent', tag: true },
          ],
        },
      ],
    },
  },
  cash_voucher_form: {
    title: 'Lập phiếu thu / chi',
    summary: 'Ghi một khoản tiền thực thu hoặc thực chi vào quỹ tiền mặt hay tài khoản ngân hàng.',
    steps: [
      'Chọn Phiếu thu tiền hoặc Phiếu chi tiền và chọn lý do tương ứng.',
      'Chọn khách hàng/nhà cung cấp, nhập số tiền và chọn tài khoản nhận/chi.',
      'Bấm Lưu (phần hạch toán kế toán bên dưới đã được phần mềm gợi ý sẵn).',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Lập phiếu thu / chi',
      fields: [
        { label: 'Loại phiếu', value: 'Phiếu thu tiền', kind: 'select', stepIndex: 1 },
        { label: 'Lý do thu / chi', value: 'Thu tiền bán hàng', kind: 'select', stepIndex: 1 },
        { label: 'Khách hàng / Nhà cung cấp', value: 'Bán cho người tiêu dùng', kind: 'select', stepIndex: 2 },
        { label: 'Số tiền (VNĐ)', value: '1.500.000', kind: 'input', stepIndex: 2 },
        { label: 'Tài khoản tiền', value: 'Ngân hàng công ty', kind: 'select', stepIndex: 2 },
        { label: 'Nguồn thu', value: 'Kênh bán hàng chính', kind: 'select' },
      ],
      footerButtons: [
        { label: 'Đóng' },
        { label: 'Lưu', primary: true, icon: 'save', stepIndex: 3 },
      ],
    },
  },
  bank_accounts: {
    title: 'Tài khoản ngân hàng và Trung gian',
    summary: 'Quản lý các tài khoản ngân hàng công ty và ví/cổng thu hộ (MoMo, VNPay...).',
    steps: [
      'Bấm Thêm tài khoản để khai báo số tài khoản ngân hàng hoặc ví thu hộ.',
      'Mở Sửa trên dòng tài khoản để bật lấy sao kê tự động qua SePay hoặc Pay2S.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Tài khoản ngân hàng',
      toolbarButtons: [
        { label: 'Thêm tài khoản', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Ngân hàng' },
        { label: 'Số tài khoản' },
        { label: 'Số dư' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'MBBank' },
            { text: '0123456789', tone: 'accent' },
            { text: '45.000.000 ₫', tone: 'success' },
            { text: 'Đang dùng', tone: 'success', tag: true },
          ],
          actionLabel: 'Sửa',
          actionStepIndex: 2,
        },
      ],
    },
  },
  bank_account_form: {
    title: 'Thêm tài khoản ngân hàng hoặc ví thu hộ',
    summary: 'Khai báo số tài khoản ngân hàng công ty hoặc ví/cổng thu hộ để theo dõi dòng tiền.',
    steps: [
      'Bước 1: Chọn Ngân hàng (hoặc Trung gian thu hộ), chọn tên ngân hàng rồi bấm Tiếp tục.',
      'Bước 2: Nhập số tài khoản, tên chủ tài khoản và bấm Thêm tài khoản.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Thêm tài khoản mới',
      fields: [
        { label: 'Loại kết nối', value: 'Ngân hàng', kind: 'select', stepIndex: 1 },
        { label: 'Tên ngân hàng', value: 'Vietcombank / MBBank...', kind: 'select', stepIndex: 1 },
        { label: 'Số tài khoản', value: '0123456789', kind: 'input', stepIndex: 2 },
        { label: 'Chủ tài khoản', value: 'CONG TY TNHH ABC', kind: 'input', stepIndex: 2 },
      ],
      footerButtons: [
        { label: 'Hủy' },
        { label: 'Thêm tài khoản', primary: true, icon: 'save', stepIndex: 2 },
      ],
    },
  },
  purchasing_orders: {
    title: 'Chứng từ mua hàng',
    summary: 'Ghi nhận hàng hóa, dịch vụ mua vào từ nhà cung cấp và theo dõi tiền chưa trả.',
    steps: [
      'Bấm Thêm chứng từ mua để ghi 1 đơn mua mới từ nhà cung cấp.',
      'Nếu chưa trả tiền ngay, khi thanh toán bấm Trả tiền ngay trên dòng đơn để tự tạo phiếu chi.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Chứng từ mua hàng',
      toolbarButtons: [
        { label: 'Thêm chứng từ mua', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Mã đơn mua' },
        { label: 'Nhà cung cấp' },
        { label: 'Tổng tiền' },
        { label: 'Công nợ' },
      ],
      rows: [
        {
          cells: [
            { text: 'DMH-001', tone: 'accent' },
            { text: 'Công ty Cung ứng Minh Phát' },
            { text: '10.800.000 ₫' },
            { text: 'Còn nợ', tone: 'warning', tag: true },
          ],
          actionLabel: 'Trả tiền',
          actionPrimary: true,
          actionStepIndex: 2,
        },
      ],
    },
  },
  purchasing_form: {
    title: 'Thêm chứng từ mua hàng',
    summary: 'Ghi lại đơn mua hàng hóa, vật tư hoặc dịch vụ từ nhà cung cấp.',
    steps: [
      'Chọn hình thức mua (nhập kho hay dùng ngay) và chọn Nhận kèm hóa đơn nếu có hóa đơn VAT.',
      'Chọn Nhà cung cấp, nhập số tiền và thuế GTGT.',
      'Bấm Lưu chứng từ để tự ghi công nợ và tồn kho.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Chứng từ mua hàng hợp nhất',
      fields: [
        { label: 'Nghiệp vụ mua hàng', value: 'Mua hàng trong nước nhập kho', kind: 'select', stepIndex: 1 },
        { label: 'Hóa đơn đầu vào', value: 'Nhận kèm hóa đơn', kind: 'select', stepIndex: 1 },
        { label: 'Nhà cung cấp', value: 'Công ty Cung ứng Minh Phát', kind: 'select', stepIndex: 2 },
        { label: 'Tiền hàng (VNĐ)', value: '10.000.000', kind: 'input', stepIndex: 2 },
      ],
      footerButtons: [
        { label: 'Hủy' },
        { label: 'Lưu chứng từ', primary: true, icon: 'save', stepIndex: 3 },
      ],
    },
  },
  sales_orders: {
    title: 'Chứng từ bán hàng',
    summary: 'Ghi nhận đơn bán hàng hóa hoặc dịch vụ cho khách và theo dõi tiền khách chưa trả.',
    steps: [
      'Bấm Thêm chứng từ bán để lập đơn bán mới cho khách.',
      'Khi khách trả tiền, bấm Thu tiền ngay trên dòng đơn để tự tạo phiếu thu.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Chứng từ bán hàng',
      toolbarButtons: [
        { label: 'Thêm chứng từ bán', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Mã đơn bán' },
        { label: 'Khách hàng' },
        { label: 'Nguồn thu' },
        { label: 'Tổng tiền' },
      ],
      rows: [
        {
          cells: [
            { text: 'DBH-001', tone: 'accent' },
            { text: 'Nguyễn Văn An' },
            { text: 'Website bán hàng', tone: 'accent', tag: true },
            { text: '2.500.000 ₫', tone: 'success' },
          ],
          actionLabel: 'Thu tiền',
          actionPrimary: true,
          actionStepIndex: 2,
        },
      ],
    },
  },
  sales_form: {
    title: 'Thêm chứng từ bán hàng',
    summary: 'Ghi lại đơn bán hàng hóa hoặc dịch vụ cho khách hàng và tạo sẵn bản nháp hóa đơn.',
    steps: [
      'Chọn Nguồn thu và hình thức thu tiền (Thu tiền ngay hoặc Chưa thu tiền).',
      'Chọn Khách hàng, nhập mặt hàng hoặc số tiền bán.',
      'Bấm Lưu chứng từ để tự ghi doanh thu và bản nháp hóa đơn.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Chứng từ bán hàng hợp nhất',
      fields: [
        { label: 'Trạng thái thu tiền', value: 'Thu tiền ngay', kind: 'select', stepIndex: 1 },
        { label: 'Nguồn thu', value: 'Website bán hàng', kind: 'select', stepIndex: 1 },
        { label: 'Khách hàng', value: 'Bán cho người tiêu dùng', kind: 'select', stepIndex: 2 },
        { label: 'Tổng tiền (VNĐ)', value: '2.500.000', kind: 'input', stepIndex: 2 },
      ],
      footerButtons: [
        { label: 'Hủy' },
        { label: 'Lưu chứng từ', primary: true, icon: 'save', stepIndex: 3 },
      ],
    },
  },
  einvoice: {
    title: 'Hóa đơn điện tử',
    summary: 'Quản lý hóa đơn bán ra, bản nháp và đồng bộ trạng thái cơ quan thuế.',
    steps: [
      'Bấm Tạo nháp từ Thu chi hoặc Xuất hóa đơn từ ngân hàng để lên nhanh bản nháp.',
      'Kiểm tra tên người mua, tên hàng và thuế suất trên từng dòng bản nháp.',
      'Bấm Phát hành để gửi hóa đơn điện tử sang cơ quan thuế.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Hóa đơn điện tử',
      toolbarButtons: [
        { label: 'Tạo nháp từ Thu chi', icon: 'sync', stepIndex: 1 },
        { label: 'Xuất hóa đơn từ ngân hàng', icon: 'sync', stepIndex: 1 },
        { label: 'Phát hành', primary: true, icon: 'save', stepIndex: 3 },
      ],
      columns: [
        { label: 'Số HĐ' },
        { label: 'Người mua' },
        { label: 'Tổng tiền' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Bản nháp #01', tone: 'accent' },
            { text: 'Bán cho người tiêu dùng', stepIndex: 2 },
            { text: '540.000 ₫' },
            { text: 'Chờ phát hành', tone: 'warning', tag: true },
          ],
          actionLabel: 'Phát hành',
          actionPrimary: true,
          actionStepIndex: 3,
        },
      ],
    },
  },
  inventory: {
    title: 'Kho hàng',
    summary: 'Theo dõi số lượng tồn kho, giá trị hàng và các phiếu nhập xuất.',
    steps: [
      'Thêm danh mục mặt hàng trước khi nhập kho hoặc bán hàng.',
      'Lập phiếu Nhập kho khi hàng về, phiếu Xuất kho khi giao cho khách.',
      'Kiểm tra cột Trạng thái để biết mặt hàng nào sắp hết cần đặt mua thêm.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Kho hàng',
      toolbarButtons: [
        { label: 'Nhập / Xuất kho', icon: 'plus', stepIndex: 2 },
        { label: 'Thêm mặt hàng', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Mã hàng' },
        { label: 'Tên mặt hàng' },
        { label: 'Tồn kho' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'SP-001', tone: 'accent' },
            { text: 'Sản phẩm mẫu A' },
            { text: '5 cái' },
            { text: 'Sắp hết hàng', tone: 'error', tag: true, stepIndex: 3 },
          ],
        },
      ],
    },
  },
  tax_declaration: {
    title: 'Khai thuế và Hạn nộp',
    summary: 'Theo dõi các kỳ thuế GTGT, TNDN, TNCN và ngày hết hạn nộp tiền.',
    steps: [
      'Bấm Thêm kỳ kê khai thuế, chọn loại thuế và ngày bắt đầu, ngày kết thúc của kỳ.',
      'Bấm Ước tính thuế và tra hạn nộp để phần mềm tự tính số tạm tính và hạn nộp.',
      'Kiểm tra kỹ khung cảnh báo màu vàng (nếu có) rồi bấm Lưu tờ khai.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Thêm kỳ kê khai thuế doanh nghiệp mới',
      fields: [
        { label: 'Loại thuế', value: 'Quyết toán thuế TNDN', kind: 'select', stepIndex: 1 },
        { label: 'Kỳ kê khai từ / đến', value: '01/01/2026 - 31/12/2026', kind: 'date', stepIndex: 1 },
        { label: 'Doanh thu năm trước (VNĐ)', value: '2.500.000.000', kind: 'input' },
        { label: 'Số tiền phải nộp (VNĐ)', value: '12.500.000', kind: 'input', successText: 'Đã tính từ Sổ Cái' },
      ],
      bannerText: 'Hạn nộp: 31/03/2027 | Kiểm tra lại các mục cảnh báo màu vàng trước khi lưu.',
      bannerTone: 'warning',
      bannerStepIndex: 3,
      footerButtons: [
        { label: 'Ước tính thuế và tra hạn nộp', stepIndex: 2 },
        { label: 'Lưu tờ khai', primary: true, icon: 'save', stepIndex: 3 },
      ],
    },
  },
  general_ledger: {
    title: 'Sổ Cái và Bút toán',
    summary: 'Nơi gom toàn bộ thu, chi, mua, bán của công ty để lập Báo cáo tài chính.',
    steps: [
      'Bình thường phần mềm tự ghi Sổ Cái khi bạn tạo phiếu thu chi, mua hàng hoặc bán hàng.',
      'Kiểm tra thẻ Cân Nợ - Có: tổng bên Nợ phải luôn bằng tổng bên Có.',
      'Chỉ bấm Hạch toán chứng từ mới khi có bút toán điều chỉnh đặc biệt.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Sổ Cái và Bút toán',
      toolbarButtons: [
        { label: 'Xuất Sổ Cái', icon: 'download' },
        { label: 'Hạch toán chứng từ mới', primary: true, icon: 'plus', stepIndex: 3 },
      ],
      metrics: [
        { label: 'Tổng phát sinh Nợ', value: '150.000.000 ₫', tone: 'accent', stepIndex: 2 },
        { label: 'Tổng phát sinh Có', value: '150.000.000 ₫', tone: 'accent', stepIndex: 2 },
        { label: 'Trạng thái sổ', value: 'Cân Nợ - Có', tone: 'success', stepIndex: 2 },
      ],
      columns: [
        { label: 'Ngày' },
        { label: 'Chứng từ' },
        { label: 'Diễn giải' },
        { label: 'Số tiền' },
      ],
      rows: [
        {
          cells: [
            { text: '16/12/2026' },
            { text: 'PTNH-001', tone: 'accent', stepIndex: 1 },
            { text: 'Thu tiền bán hàng (tự ghi sổ)' },
            { text: '1.500.000 ₫' },
          ],
        },
      ],
    },
  },
  cash_flow: {
    title: 'Tổng quan dòng tiền (VND)',
    summary: 'Xem tổng tiền mặt và tiền ngân hàng hiện có, tiền vào và tiền ra theo kỳ.',
    steps: [
      'Chọn kỳ thời gian (Tháng này, Quý này...) và nguồn tiền muốn xem.',
      'Xem nhanh 4 ô: Tiền vào, Tiền ra, Chênh lệch thuần và Phiếu chờ duyệt.',
      'Nếu có tài khoản ngoại tệ, kiểm tra dòng thông báo ngoại tệ ở cuối trang.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Tổng quan dòng tiền (VND)',
      toolbarButtons: [
        { label: 'Tháng này', stepIndex: 1 },
        { label: 'Xuất', icon: 'download' },
      ],
      metrics: [
        { label: 'Tổng thu (VND)', value: '+85.000.000 ₫', tone: 'success', stepIndex: 2 },
        { label: 'Tổng chi (VND)', value: '-32.000.000 ₫', tone: 'danger', stepIndex: 2 },
        { label: 'Dòng tiền thuần', value: '+53.000.000 ₫', tone: 'accent', stepIndex: 2 },
        { label: 'Chờ duyệt', value: '0 phiếu', tone: 'neutral' },
      ],
    },
  },
  costing: {
    title: 'Tính giá thành',
    summary: 'Tính tổng chi phí thực tế để làm ra sản phẩm, hoàn thành đơn hàng hoặc công trình.',
    steps: [
      'Chọn đúng tab phương pháp tính (Sản xuất giản đơn, Công trình, Đơn đặt hàng...).',
      'Nhập riêng Doanh thu kế hoạch và Doanh thu thực hiện để tính đúng lãi lỗ.',
      'Bấm Lưu hồ sơ giá thành để xem biên lợi nhuận gộp từng công việc.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Tập hợp chi phí và tính giá thành',
      fields: [
        { label: 'Chi phí vật tư + nhân công', value: '18.000.000 ₫', kind: 'input', stepIndex: 1 },
        { label: 'Chi phí máy móc, vận hành', value: '2.000.000 ₫', kind: 'input', stepIndex: 1 },
        { label: 'Doanh thu kế hoạch (VNĐ)', value: '30.000.000', kind: 'input', stepIndex: 2 },
        { label: 'Doanh thu thực hiện (VNĐ)', value: '28.000.000', kind: 'input', successText: 'Biên lãi gộp: 28,6%', stepIndex: 2 },
      ],
      footerButtons: [
        { label: 'Hủy' },
        { label: 'Lưu hồ sơ giá thành', primary: true, icon: 'save', stepIndex: 3 },
      ],
    },
  },
  costing_runs: {
    title: 'Tính giá thành theo kỳ sản xuất',
    summary: 'Gom chi phí vật tư, nhân công và chi phí xưởng trong tháng để tính giá vốn 1 sản phẩm.',
    steps: [
      'Chọn sản phẩm và khoảng ngày, sau đó bấm Lấy chi phí từ Sổ Cái để điền nhanh.',
      'Nhập sản lượng hoàn thành trong kỳ rồi bấm Tính thử để xem giá vốn 1 sản phẩm.',
      'Kiểm tra kết quả hiển thị và bấm Lưu kết quả.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Tính giá thành giản đơn',
      fields: [
        { label: 'Sản phẩm', value: 'Thành phẩm A', kind: 'select', stepIndex: 1 },
        { label: 'Chi phí nguyên vật liệu trực tiếp', value: '12.000.000', kind: 'input', stepIndex: 1 },
        { label: 'Sản lượng hoàn thành trong kỳ', value: '100', kind: 'input', stepIndex: 2 },
        { label: 'Giá thành 1 đơn vị', value: '150.000 ₫ / cái', kind: 'input', successText: 'Tự tính sau khi bấm Tính thử' },
      ],
      footerButtons: [
        { label: 'Hủy' },
        { label: 'Tính thử', stepIndex: 2 },
        { label: 'Lưu kết quả', primary: true, icon: 'save', stepIndex: 3 },
      ],
    },
  },
  payroll: {
    title: 'Bảng lương và Chi trả',
    summary: 'Tính lương tháng, bảo hiểm, thuế thu nhập cá nhân và tạo phiếu chi trả lương.',
    steps: [
      'Chọn tháng tính lương và kiểm tra đủ ngày công của nhân sự.',
      'Rà lại tổng thực lĩnh của từng nhân viên trong bảng.',
      'Bấm Chốt bảng lương (Khóa kỳ) và ghi sổ chi lương vào tài chính.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Bảng lương tháng',
      toolbarButtons: [
        { label: 'Tháng 12/2026', stepIndex: 1 },
        { label: 'Chốt bảng lương (Khóa kỳ)', primary: true, icon: 'save', stepIndex: 3 },
      ],
      columns: [
        { label: 'Nhân viên' },
        { label: 'Ngày công' },
        { label: 'Thực lĩnh' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Nguyễn Văn An' },
            { text: '22 công', stepIndex: 1 },
            { text: '14.200.000 ₫', tone: 'accent', stepIndex: 2 },
            { text: 'Đã tính', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  asset_depreciation: {
    title: 'Khấu hao tài sản cố định',
    summary: 'Chia đều tiền mua máy móc, thiết bị vào chi phí mỗi tháng theo số tháng sử dụng.',
    steps: [
      'Kiểm tra giá mua ban đầu và số tháng phân bổ của từng tài sản.',
      'Bấm chạy khấu hao tháng để phần mềm tự ghi bút toán chi phí vào Sổ Cái.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Khấu hao tài sản cố định',
      toolbarButtons: [
        { label: 'Chạy khấu hao tháng', primary: true, icon: 'sync', stepIndex: 2 },
      ],
      columns: [
        { label: 'Tài sản' },
        { label: 'Giá mua ban đầu' },
        { label: 'Khấu hao tháng' },
        { label: 'Còn lại' },
      ],
      rows: [
        {
          cells: [
            { text: 'Máy tính làm việc' },
            { text: '36.000.000 ₫', stepIndex: 1 },
            { text: '1.000.000 ₫', tone: 'warning' },
            { text: '30.000.000 ₫', tone: 'accent' },
          ],
        },
      ],
    },
  },

  /* ===================== HR, ATTENDANCE, CONTRACTS, ASSETS, ADMIN ===================== */
  contracts: {
    title: 'Quản lý Hợp đồng',
    summary: 'Lập, lưu trữ và theo dõi ngày hết hạn hợp đồng lao động, dịch vụ và đối tác.',
    steps: [
      'Bấm Lập hợp đồng mẫu (hoặc Lập hợp đồng lao động) để tạo hợp đồng mới.',
      'Dùng ô tìm kiếm và bộ lọc trạng thái để tìm hợp đồng sắp hết hạn hoặc chờ ký.',
      'Bấm Xem hoặc Sửa trên từng dòng để theo dõi trạng thái ký của 2 bên.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Danh sách Hợp đồng',
      searchPlaceholder: 'Tìm mã HĐ, đối tác, nhân sự...',
      searchStepIndex: 2,
      toolbarButtons: [
        { label: 'Xuất Excel', icon: 'download' },
        { label: 'Lập hợp đồng mẫu', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Số HĐ' },
        { label: 'Đối tác / Nhân sự' },
        { label: 'Hiệu lực' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'HDLD-2026/01', tone: 'accent' },
            { text: 'Nguyễn Văn An' },
            { text: '01/01/2026 - 01/01/2027' },
            { text: 'Còn hiệu lực', tone: 'success', tag: true },
          ],
          actionLabel: 'Xem',
          actionStepIndex: 3,
        },
      ],
    },
  },
  contract_form: {
    title: 'Lập và quản lý Hợp đồng',
    summary: 'Tạo hợp đồng lao động hoặc hợp đồng đối tác từ mẫu sẵn có hoặc tải tệp PDF lên.',
    steps: [
      'Chọn nhân sự hoặc đối tác từ danh sách sẵn có để tự điền thông tin.',
      'Nếu đã ký bằng chữ ký số, chọn chứng thư đang còn hiệu lực ở phần Ký doanh nghiệp.',
      'Bấm Xác nhận tạo hợp đồng (hợp đồng đã ký sẽ khóa nội dung chính để đảm bảo pháp lý).',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Lập hợp đồng mới',
      fields: [
        { label: 'Mẫu hợp đồng', value: 'Hợp đồng lao động chính thức', kind: 'select', stepIndex: 1 },
        { label: 'Nhân sự / Đối tác', value: 'Nguyễn Văn An (NV-001)', kind: 'select', stepIndex: 1 },
        { label: 'Ngày bắt đầu', value: '01/01/2026', kind: 'date' },
        { label: 'Chứng thư số công ty', value: 'Chọn chứng thư còn hiệu lực', kind: 'select', stepIndex: 2 },
      ],
      footerButtons: [
        { label: 'Đóng' },
        { label: 'Xác nhận tạo hợp đồng', primary: true, icon: 'save', stepIndex: 3 },
      ],
    },
  },
  attendance_overview: {
    title: 'Tổng quan chấm công',
    summary: 'Xem nhanh tình hình đi muộn, về sớm, nghỉ phép và giờ làm thêm của toàn công ty.',
    steps: [
      'Chọn Hôm nay, Tuần này hoặc Tháng này ngay trên từng thẻ số liệu.',
      'Nếu có cảnh báo thiếu nguồn dữ liệu, bấm Thử lại để tải lại đầy đủ.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Tổng quan chấm công',
      toolbarButtons: [
        { label: 'Xuất', icon: 'download' },
        { label: 'Làm mới', icon: 'sync', stepIndex: 2 },
      ],
      metrics: [
        { label: 'Đi muộn, về sớm (Hôm nay)', value: '1 lượt', tone: 'warning', stepIndex: 1 },
        { label: 'Thực tế nghỉ (Hôm nay)', value: '0 người', tone: 'neutral', stepIndex: 1 },
        { label: 'Kế hoạch nghỉ (Ngày mai)', value: '2 người', tone: 'accent', stepIndex: 1 },
      ],
    },
  },
  licenses: {
    title: 'Bản quyền phần mềm',
    summary: 'Quản lý số suất sử dụng phần mềm đã mua, ai đang dùng và ngày cần gia hạn.',
    steps: [
      'Bấm Đăng ký bản quyền mới khi công ty mua thêm phần mềm.',
      'Bấm Xem suất trên từng phần mềm để cấp hoặc thu hồi suất cho nhân viên.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Bản quyền phần mềm',
      toolbarButtons: [
        { label: 'Đăng ký bản quyền mới', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Phần mềm' },
        { label: 'Số suất sử dụng' },
        { label: 'Hết hạn' },
      ],
      rows: [
        {
          cells: [
            { text: 'Google Workspace' },
            { text: '12 / 15 suất', tone: 'accent' },
            { text: '31/12/2026', tone: 'success', tag: true },
          ],
          actionLabel: 'Xem suất',
          actionStepIndex: 2,
        },
      ],
    },
  },
  openapi_connectors: {
    title: 'API mở kết nối thuế và ứng dụng',
    summary: 'Tạo khóa kết nối để website bán hàng hoặc ứng dụng ngoài tự gửi đơn và xuất hóa đơn.',
    steps: [
      'Bấm Thêm ứng dụng, đặt tên và chọn đúng các quyền cần dùng rồi bấm Lưu.',
      'Sao chép và lưu lại API Key ngay lập tức vì khóa chỉ hiển thị một lần.',
      'Khi xóa ứng dụng, cần nhập đúng tên để tránh ngắt kết nối nhầm hệ thống đang chạy.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'API mở kết nối thuế và ứng dụng',
      toolbarButtons: [
        { label: 'Tài liệu API', icon: 'download' },
        { label: 'Thêm ứng dụng', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Mã' },
        { label: 'Ứng dụng' },
        { label: 'Khóa' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'web-shop', tone: 'accent' },
            { text: 'Website bán hàng' },
            { text: 'kyk_live_8a9f...', stepIndex: 2 },
            { text: 'Bật', tone: 'success', tag: true },
          ],
          actionLabel: 'Đổi khóa',
          actionStepIndex: 3,
        },
      ],
    },
  },
  employees: {
    title: 'Hồ sơ Nhân sự',
    summary: 'Quản lý toàn bộ thông tin nhân viên, phòng ban, chức danh và trạng thái làm việc.',
    steps: [
      'Bấm Thêm nhân viên để tạo hồ sơ mới kèm email công ty và phòng ban.',
      'Dùng ô tìm kiếm hoặc lọc theo phòng ban để tìm nhanh từng người.',
      'Bấm vào tên nhân viên để xem hồ sơ chi tiết, hợp đồng và tài sản đang giữ.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Danh sách Nhân sự',
      searchPlaceholder: 'Tìm tên, mã NV, email...',
      searchStepIndex: 2,
      toolbarButtons: [
        { label: 'Thêm nhân viên', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Mã NV' },
        { label: 'Họ và tên' },
        { label: 'Phòng ban' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'NV-001', tone: 'accent' },
            { text: 'Nguyễn Văn An', stepIndex: 3 },
            { text: 'Phòng Kinh doanh' },
            { text: 'Chính thức', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  crm_contacts: {
    title: 'Danh bạ Khách hàng và Nhà cung cấp',
    summary: 'Lưu thông tin liên hệ, mã số thuế và hạn mức công nợ để dùng chung khi mua bán và xuất hóa đơn.',
    steps: [
      'Bấm Thêm mới để lưu tên, mã số thuế, số điện thoại và địa chỉ.',
      'Dùng ô tìm kiếm để tra nhanh thông tin trước khi tạo mới nhằm tránh trùng lặp.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Khách hàng và Nhà cung cấp',
      searchPlaceholder: 'Tìm tên, MST, SĐT...',
      searchStepIndex: 2,
      toolbarButtons: [
        { label: 'Thêm mới', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Mã' },
        { label: 'Tên đơn vị / Cá nhân' },
        { label: 'Mã số thuế' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'KH-001', tone: 'accent' },
            { text: 'Công ty TNHH Minh Anh' },
            { text: '0101234567' },
            { text: 'Đang hợp tác', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  assets_list: {
    title: 'Quản lý Tài sản doanh nghiệp',
    summary: 'Theo dõi máy móc, thiết bị, người đang giữ, tình trạng bảo trì và khấu hao.',
    steps: [
      'Bấm Thêm tài sản mới để ghi mã tài sản, giá mua và ngày đưa vào sử dụng.',
      'Chọn dòng tài sản để bàn giao cho nhân viên hoặc lập lịch sửa chữa, khấu hao.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Danh mục Tài sản',
      toolbarButtons: [
        { label: 'Thêm tài sản', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Mã tài sản' },
        { label: 'Tên tài sản' },
        { label: 'Người giữ' },
        { label: 'Tình trạng' },
      ],
      rows: [
        {
          cells: [
            { text: 'TS-001', tone: 'accent' },
            { text: 'Laptop làm việc' },
            { text: 'Nguyễn Văn An' },
            { text: 'Đang sử dụng', tone: 'success', tag: true },
          ],
          actionLabel: 'Xem',
          actionStepIndex: 2,
        },
      ],
    },
  },
  documents: {
    title: 'Quản lý Văn bản',
    summary: 'Lưu trữ công văn, quyết định, biên bản và soạn thảo trực tiếp ngay trên phần mềm.',
    steps: [
      'Bấm Soạn văn bản mới hoặc Tải lên tệp để lưu vào kho văn bản công ty.',
      'Dùng bộ lọc loại văn bản và trạng thái để tra cứu nhanh khi cần.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Kho Văn bản',
      searchPlaceholder: 'Tìm số hiệu, tiêu đề...',
      searchStepIndex: 2,
      toolbarButtons: [
        { label: 'Tạo văn bản mới', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Số hiệu' },
        { label: 'Tiêu đề văn bản' },
        { label: 'Ngày ban hành' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'VB-2026/01', tone: 'accent' },
            { text: 'Quyết định ban hành quy chế nội bộ' },
            { text: '16/12/2026' },
            { text: 'Đang hiệu lực', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  tasks: {
    title: 'Quản lý Công việc',
    summary: 'Giao việc cho nhân sự, đặt hạn hoàn thành và theo dõi tiến độ từng đầu việc.',
    steps: [
      'Bấm Tạo công việc mới, chọn người phụ trách và hạn hoàn thành.',
      'Bấm vào từng công việc để trao đổi bình luận hoặc đánh dấu hoàn thành.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Danh sách Công việc',
      toolbarButtons: [
        { label: 'Tạo công việc', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Công việc' },
        { label: 'Phụ trách' },
        { label: 'Hạn chót' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Đối chiếu công nợ cuối tháng', stepIndex: 2 },
            { text: 'Nguyễn Văn An' },
            { text: '30/12/2026', tone: 'warning' },
            { text: 'Đang làm', tone: 'accent', tag: true },
          ],
        },
      ],
    },
  },
  workflows: {
    title: 'Quy trình phê duyệt',
    summary: 'Thiết lập các bước duyệt tự động cho đề xuất chi tiền, nghỉ phép và mua hàng.',
    steps: [
      'Bấm Thiết kế quy trình mới và chọn loại yêu cầu áp dụng.',
      'Chọn người phê duyệt cho từng cấp rồi bấm Lưu.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Thiết lập quy trình duyệt',
      fields: [
        { label: 'Tên quy trình', value: 'Duyệt đề nghị thanh toán', kind: 'input', stepIndex: 1 },
        { label: 'Cấp duyệt 1', value: 'Trưởng bộ phận', kind: 'select', stepIndex: 2 },
        { label: 'Cấp duyệt 2', value: 'Giám đốc', kind: 'select', stepIndex: 2 },
        { label: 'Trạng thái', value: 'Đang áp dụng', kind: 'select' },
      ],
      footerButtons: [
        { label: 'Hủy' },
        { label: 'Lưu quy trình', primary: true, icon: 'save', stepIndex: 2 },
      ],
    },
  },
  admin_users: {
    title: 'Quản lý Tài khoản và Phân quyền',
    summary: 'Tạo tài khoản đăng nhập cho nhân sự và giới hạn đúng các mục họ được phép xem hoặc sửa.',
    steps: [
      'Bấm Thêm tài khoản mới để cấp tên đăng nhập, email và mật khẩu ban đầu.',
      'Chọn Vai trò nghiệp vụ phù hợp để nhân viên chỉ thấy đúng phần việc của mình.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Tài khoản hệ thống',
      toolbarButtons: [
        { label: 'Thêm tài khoản', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Nhân viên' },
        { label: 'Email' },
        { label: 'Vai trò' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Nguyễn Văn An' },
            { text: 'an@congty.vn' },
            { text: 'Kế toán viên', tone: 'accent', tag: true, stepIndex: 2 },
            { text: 'Đang hoạt động', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  admin_trash: {
    title: 'Thùng rác hệ thống',
    summary: 'Lưu tạm các mục vừa xóa để bạn có thể khôi phục lại nếu lỡ xóa nhầm, hoặc xóa vĩnh viễn.',
    steps: [
      'Chọn phân hệ hoặc gõ tên bản ghi vào ô tìm kiếm để tìm lại mục đã xóa.',
      'Bấm Khôi phục để đưa dữ liệu trở lại như cũ, hoặc Xóa vĩnh viễn nếu chắc chắn không dùng nữa.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Thùng rác',
      searchPlaceholder: 'Tìm tên, mã bản ghi đã xóa...',
      searchStepIndex: 1,
      columns: [
        { label: 'Bản ghi' },
        { label: 'Phân hệ' },
        { label: 'Ngày xóa' },
      ],
      rows: [
        {
          cells: [
            { text: 'Hợp đồng HD-002' },
            { text: 'Hợp đồng', tone: 'muted', tag: true },
            { text: '16/12/2026' },
          ],
          actionLabel: 'Khôi phục',
          actionPrimary: true,
          actionStepIndex: 2,
        },
      ],
    },
  },
  system_settings: {
    title: 'Cấu hình Doanh nghiệp và Hệ thống',
    summary: 'Khai báo tên công ty, mã số thuế, chế độ kế toán và phương pháp tính thuế áp dụng cho toàn phần mềm.',
    steps: [
      'Điền đủ thông tin pháp lý công ty ở tab Pháp nhân và Doanh nghiệp.',
      'Chọn đúng Loại hình pháp nhân, Chế độ kế toán và Phương pháp thuế GTGT ở tab Hồ sơ kế toán và Thuế.',
      'Bấm Lưu cấu hình hệ thống ở góc trên phải để áp dụng.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Cấu hình doanh nghiệp và kế toán',
      fields: [
        { label: 'Tên doanh nghiệp', value: 'Công ty TNHH ABC', kind: 'input', stepIndex: 1 },
        { label: 'Mã số thuế', value: '0101234567', kind: 'input', stepIndex: 1 },
        { label: 'Chế độ kế toán', value: 'Thông tư 99/2025/TT-BTC', kind: 'select', stepIndex: 2 },
        { label: 'Phương pháp thuế GTGT', value: 'Phương pháp khấu trừ', kind: 'select', stepIndex: 2 },
      ],
      footerButtons: [
        { label: 'Lưu cấu hình hệ thống', primary: true, icon: 'save', stepIndex: 3 },
      ],
    },
  },
  insurance: {
    title: 'Bảo hiểm xã hội',
    summary: 'Theo dõi danh sách nhân sự đóng BHXH, mức đóng hàng tháng và các hồ sơ chế độ.',
    steps: [
      'Kiểm tra danh sách nhân sự tham gia BHXH và mức lương đóng bảo hiểm.',
      'Tạo hồ sơ báo tăng, báo giảm hoặc chế độ khi có biến động nhân sự.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Quản lý BHXH',
      toolbarButtons: [
        { label: 'Thêm hồ sơ BHXH', primary: true, icon: 'plus', stepIndex: 2 },
      ],
      columns: [
        { label: 'Nhân viên' },
        { label: 'Số sổ BHXH' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Nguyễn Văn An', stepIndex: 1 },
            { text: '7912345678' },
            { text: 'Đang đóng', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  org_units: {
    title: 'Cơ cấu tổ chức và Phòng ban',
    summary: 'Khai báo công ty, chi nhánh và các phòng ban để phân quyền, chấm công và tách báo cáo.',
    steps: [
      'Bấm Thêm đơn vị để tạo chi nhánh hoặc phòng ban mới.',
      'Chọn đơn vị cấp trên để phần mềm tự vẽ sơ đồ tổ chức.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Đơn vị và Phòng ban',
      toolbarButtons: [
        { label: 'Thêm đơn vị', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Tên đơn vị' },
        { label: 'Trực thuộc' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Phòng Kinh doanh' },
            { text: 'Trụ sở chính', stepIndex: 2 },
            { text: 'Đang hoạt động', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  tickets: {
    title: 'Yêu cầu hỗ trợ nội bộ',
    summary: 'Tiếp nhận và theo dõi tiến độ xử lý các yêu cầu hỗ trợ kỹ thuật, hành chính của nhân viên.',
    steps: [
      'Bấm Tạo yêu cầu mới khi cần bộ phận liên quan hỗ trợ.',
      'Cập nhật trạng thái Đang xử lý và Hoàn thành để người gửi theo dõi.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Danh sách Yêu cầu hỗ trợ',
      toolbarButtons: [
        { label: 'Tạo yêu cầu', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Mã phiếu' },
        { label: 'Nội dung' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'TK-001', tone: 'accent' },
            { text: 'Cấp quyền truy cập phần mềm' },
            { text: 'Đang xử lý', tone: 'warning', tag: true, stepIndex: 2 },
          ],
        },
      ],
    },
  },
  meeting_rooms: {
    title: 'Đặt phòng họp',
    summary: 'Xem lịch trống phòng họp và đặt lịch nhanh để tránh trùng giờ giữa các bộ phận.',
    steps: [
      'Bấm Đặt phòng họp, chọn phòng, ngày và khung giờ sử dụng.',
      'Xem lịch trên bảng để biết phòng nào đang trống hoặc đã có người đặt.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Lịch đặt phòng họp',
      toolbarButtons: [
        { label: 'Đặt phòng họp', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Phòng' },
        { label: 'Thời gian' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Phòng họp A' },
            { text: '09:00 - 10:30', stepIndex: 2 },
            { text: 'Đã xác nhận', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  shifts: {
    title: 'Ca làm việc và Phân ca',
    summary: 'Thiết lập khung giờ ca làm việc và phân lịch làm việc cho từng nhóm nhân sự.',
    steps: [
      'Bấm Thêm ca hoặc Phân ca mới, chọn khung giờ và các ngày áp dụng.',
      'Kiểm tra xem trước lịch bên phải rồi bấm Lưu.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Thiết lập ca làm việc',
      fields: [
        { label: 'Tên ca', value: 'Ca hành chính', kind: 'input', stepIndex: 1 },
        { label: 'Khung giờ', value: '08:00 - 17:30', kind: 'select', stepIndex: 1 },
        { label: 'Áp dụng cho', value: 'Toàn công ty', kind: 'select', stepIndex: 2 },
        { label: 'Ngày áp dụng', value: 'Thứ 2 đến Thứ 6', kind: 'input' },
      ],
      footerButtons: [
        { label: 'Hủy' },
        { label: 'Lưu ca làm việc', primary: true, icon: 'save', stepIndex: 2 },
      ],
    },
  },
  leaves: {
    title: 'Quản lý Đơn nghỉ phép',
    summary: 'Xem, duyệt đơn xin nghỉ của nhân sự và tự động trừ vào quỹ phép năm.',
    steps: [
      'Kiểm tra loại nghỉ, số ngày nghỉ và quỹ phép còn lại của nhân viên.',
      'Bấm Duyệt hoặc Từ chối trực tiếp trên dòng đơn.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Đơn nghỉ phép',
      columns: [
        { label: 'Nhân viên' },
        { label: 'Thời gian nghỉ' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Nguyễn Văn An' },
            { text: '18/12/2026 (1 ngày)', stepIndex: 1 },
            { text: 'Chờ duyệt', tone: 'warning', tag: true },
          ],
          actionLabel: 'Duyệt',
          actionPrimary: true,
          actionStepIndex: 2,
        },
      ],
    },
  },
  timesheet: {
    title: 'Bảng chấm công',
    summary: 'Tổng hợp ngày công, đi muộn, về sớm và giờ tăng ca để chuyển sang tính lương cuối tháng.',
    steps: [
      'Chọn tháng và phòng ban muốn kiểm tra công.',
      'Bấm vào ô ngày công bị thiếu để bổ sung hoặc đối chiếu dữ liệu chấm công.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Bảng chấm công tháng',
      toolbarButtons: [
        { label: 'Tháng 12/2026', stepIndex: 1 },
        { label: 'Đồng bộ công', primary: true, icon: 'sync', stepIndex: 2 },
      ],
      columns: [
        { label: 'Nhân viên' },
        { label: 'Công chuẩn' },
        { label: 'Đi muộn' },
      ],
      rows: [
        {
          cells: [
            { text: 'Nguyễn Văn An' },
            { text: '22 / 22 công', tone: 'success' },
            { text: '0 lần', tone: 'muted' },
          ],
        },
      ],
    },
  },
  budget: {
    title: 'Quản lý Ngân sách',
    summary: 'Đặt hạn mức chi tiêu theo tháng hoặc phòng ban để cảnh báo ngay khi sắp vượt ngân sách.',
    steps: [
      'Bấm Thêm ngân sách để nhập hạn mức cho từng phòng ban hoặc khoản chi.',
      'Theo dõi cột Đã chi và Tỷ lệ sử dụng để kiểm soát chi phí kịp thời.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Ngân sách doanh nghiệp',
      toolbarButtons: [
        { label: 'Thêm ngân sách', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      metrics: [
        { label: 'Tổng ngân sách', value: '500.000.000 ₫', tone: 'accent' },
        { label: 'Đã sử dụng', value: '320.000.000 ₫', tone: 'success', stepIndex: 2 },
        { label: 'Còn lại', value: '180.000.000 ₫', tone: 'neutral' },
      ],
      columns: [
        { label: 'Phòng ban' },
        { label: 'Hạn mức' },
        { label: 'Đã chi' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Phòng Kinh doanh' },
            { text: '150.000.000 ₫' },
            { text: '96.000.000 ₫', stepIndex: 2 },
            { text: 'Trong hạn mức', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  loans: {
    title: 'Quản lý Khoản vay và Khế ước',
    summary: 'Theo dõi các khoản đi vay, cho vay, lịch trả gốc lãi và tự tách nợ ngắn hạn, dài hạn.',
    steps: [
      'Bấm Thêm khế ước vay để khai báo số tiền vay, lãi suất và ngày đáo hạn.',
      'Bấm Trích trước lãi hoặc Ghi trả gốc lãi khi đến kỳ thanh toán.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Khoản vay và Khế ước',
      toolbarButtons: [
        { label: 'Trích trước lãi', icon: 'sync', stepIndex: 2 },
        { label: 'Thêm khế ước', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Số khế ước' },
        { label: 'Ngân hàng / Đối tác' },
        { label: 'Dư nợ gốc' },
        { label: 'Đáo hạn' },
      ],
      rows: [
        {
          cells: [
            { text: 'KU-2026-01', tone: 'accent' },
            { text: 'Ngân hàng TMCP Quân Đội' },
            { text: '300.000.000 ₫' },
            { text: '31/12/2027' },
          ],
          actionLabel: 'Trả nợ',
          actionPrimary: true,
          actionStepIndex: 2,
        },
      ],
    },
  },
  advances: {
    title: 'Tạm ứng và Hoàn ứng nhân viên',
    summary: 'Quản lý tiền ứng trước cho nhân viên đi công tác, mua hàng và đối chiếu chứng từ hoàn ứng.',
    steps: [
      'Bấm Lập phiếu tạm ứng khi chi tiền ứng cho nhân viên.',
      'Khi nhân viên nộp lại hóa đơn, bấm Hoàn ứng để quyết toán số tiền còn thừa hoặc thiếu.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Tạm ứng và Hoàn ứng',
      toolbarButtons: [
        { label: 'Lập phiếu tạm ứng', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Nhân viên' },
        { label: 'Số tiền ứng' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Nguyễn Văn An' },
            { text: '5.000.000 ₫' },
            { text: 'Chờ hoàn ứng', tone: 'warning', tag: true },
          ],
          actionLabel: 'Hoàn ứng',
          actionPrimary: true,
          actionStepIndex: 2,
        },
      ],
    },
  },
  prepaid_expenses: {
    title: 'Chi phí trả trước và Phân bổ',
    summary: 'Chia đều các khoản chi dùng nhiều tháng (thuê văn phòng, phần mềm, chữ ký số) vào chi phí từng tháng.',
    steps: [
      'Bấm Thêm khoản trả trước, nhập tổng tiền và số tháng phân bổ.',
      'Cuối mỗi tháng bấm Phân bổ kỳ này để tự động ghi nhận chi phí đều đặn.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Chi phí trả trước',
      toolbarButtons: [
        { label: 'Phân bổ kỳ này', icon: 'sync', stepIndex: 2 },
        { label: 'Thêm khoản trả trước', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Khoản chi' },
        { label: 'Tổng giá trị' },
        { label: 'Số kỳ' },
        { label: 'Còn lại' },
      ],
      rows: [
        {
          cells: [
            { text: 'Chữ ký số 3 năm' },
            { text: '1.800.000 ₫' },
            { text: '36 tháng' },
            { text: '1.750.000 ₫', tone: 'accent' },
          ],
        },
      ],
    },
  },
  cash_count: {
    title: 'Kiểm kê quỹ tiền mặt',
    summary: 'Đối chiếu số tiền mặt thực tế trong két với số dư trên sổ quỹ để phát hiện thừa thiếu ngay.',
    steps: [
      'Bấm Lập biên bản kiểm kê và nhập số tờ theo từng mệnh giá đang có trong két.',
      'So sánh tổng tiền thực tế với sổ sách và bấm Lưu biên bản.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Biên bản kiểm kê quỹ tiền mặt',
      fields: [
        { label: 'Ngày kiểm kê', value: '16/12/2026', kind: 'date', stepIndex: 1 },
        { label: 'Tiền thực đếm trong két', value: '12.500.000 ₫', kind: 'input', stepIndex: 1 },
        { label: 'Số dư theo sổ quỹ', value: '12.500.000 ₫', kind: 'input' },
        { label: 'Chênh lệch', value: '0 ₫ (Khớp quỹ)', kind: 'input', successText: 'Khớp số liệu' },
      ],
      footerButtons: [
        { label: 'Đóng' },
        { label: 'Lưu biên bản', primary: true, icon: 'save', stepIndex: 2 },
      ],
    },
  },
  cash_forecast: {
    title: 'Dự báo dòng tiền',
    summary: 'Ước tính tiền sắp thu về và tiền sắp phải chi trong 30 đến 90 ngày tới để không bị hụt tiền mặt.',
    steps: [
      'Xem tổng tiền hiện có, khoản sắp thu từ khách và khoản sắp chi cho nhà cung cấp.',
      'Chọn khoảng thời gian dự báo để lên kế hoạch xoay vòng vốn sớm.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Dự báo dòng tiền',
      toolbarButtons: [
        { label: '30 ngày tới', stepIndex: 2 },
        { label: '90 ngày tới', primary: true, stepIndex: 2 },
      ],
      metrics: [
        { label: 'Tiền hiện có', value: '185.000.000 ₫', tone: 'accent', stepIndex: 1 },
        { label: 'Dự kiến thu', value: '+90.000.000 ₫', tone: 'success', stepIndex: 1 },
        { label: 'Dự kiến chi', value: '-45.000.000 ₫', tone: 'warning', stepIndex: 1 },
      ],
    },
  },
  digital_signature: {
    title: 'Chữ ký số và Kiểm tra văn bản',
    summary: 'Quản lý chứng thư số công ty và kiểm tra xem tệp PDF/XML đã được ký số hợp lệ hay chưa.',
    steps: [
      'Tải tệp PDF hoặc XML cần kiểm tra lên vùng kiểm tra chữ ký số.',
      'Xem kết quả xác thực tên tổ chức ký, thời gian ký và hiệu lực chứng thư.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Kiểm tra chữ ký số điện tử',
      fields: [
        { label: 'Chọn tệp PDF hoặc XML', value: 'hop_dong_da_ky.pdf', kind: 'upload', span: 2, stepIndex: 1 },
        { label: 'Trạng thái chữ ký', value: 'Hợp lệ - Chưa bị chỉnh sửa', kind: 'input', successText: 'Đúng chữ ký gốc', stepIndex: 2 },
        { label: 'Hiệu lực chứng thư', value: 'Còn hiệu lực', kind: 'input' },
      ],
      footerButtons: [
        { label: 'Kiểm tra lại', primary: true, icon: 'sync', stepIndex: 2 },
      ],
    },
  },
  equity: {
    title: 'Vốn góp cổ đông và Lợi nhuận',
    summary: 'Theo dõi tỷ lệ góp vốn của từng thành viên, cổ đông và lịch sử chia lợi nhuận.',
    steps: [
      'Bấm Thêm cổ đông hoặc Ghi nhận góp vốn để cập nhật sổ đăng ký vốn.',
      'Xem tỷ lệ sở hữu tự tính theo tổng vốn điều lệ công ty.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Vốn góp và Cổ đông',
      toolbarButtons: [
        { label: 'Thêm đợt góp vốn', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Thành viên / Cổ đông' },
        { label: 'Số vốn đã góp' },
        { label: 'Tỷ lệ' },
      ],
      rows: [
        {
          cells: [
            { text: 'Nguyễn Văn A' },
            { text: '1.000.000.000 ₫' },
            { text: '100%', tone: 'accent', tag: true, stepIndex: 2 },
          ],
        },
      ],
    },
  },
  purchase_requests: {
    title: 'Đề nghị mua sắm',
    summary: 'Quản trị viên ghi nhận nhu cầu mua sắm và xác định nhà cung cấp. Bước này chưa tạo đơn mua hàng hay bút toán.',
    steps: [
      'Chọn Tạo yêu cầu, chọn đơn vị, hạn giao và nhập mục đích. Có thể bổ sung địa điểm giao và ghi chú.',
      'Chọn từ 1 đến 100 dòng hàng hóa hoặc dịch vụ, nhập đơn vị tính, số lượng nguyên dương và đơn giá dự kiến nguyên không âm. Chọn Lưu yêu cầu.',
      'Lọc theo đơn vị, người yêu cầu, năm hoặc từ khóa. Mở Tổng hợp yêu cầu và xác định nhà cung cấp để xem các yêu cầu còn chờ.',
      'Kiểm tra Chi tiết rồi chọn Xác định NCC. Chọn nhà cung cấp đang hoạt động và xác nhận. Sau khi xác nhận, không thể đổi nhà cung cấp trên yêu cầu này.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Yêu cầu mua sắm',
      toolbarButtons: [
        { label: 'Tạo yêu cầu', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Số yêu cầu' },
        { label: 'Đơn vị yêu cầu' },
        { label: 'Người yêu cầu' },
        { label: 'Hạn giao hàng' },
      ],
      rows: [],
    },
  },
  admin_roles: {
    title: 'Vai trò và Phân quyền',
    summary: 'Quy định rõ mỗi vị trí (Kế toán, Nhân sự, Kinh doanh, Quản trị) được xem, thêm, sửa hay xóa mục nào.',
    steps: [
      'Chọn 1 vai trò trong danh sách hoặc bấm Thêm vai trò mới.',
      'Tích chọn các quyền được phép sử dụng rồi bấm Lưu phân quyền.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Vai trò và Phân quyền',
      toolbarButtons: [
        { label: 'Thêm vai trò', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Tên vai trò' },
        { label: 'Số tài khoản' },
        { label: 'Phạm vi quyền' },
      ],
      rows: [
        {
          cells: [
            { text: 'Kế toán viên' },
            { text: '2 người' },
            { text: 'Tài chính, Hóa đơn, Thuế', tone: 'accent', tag: true },
          ],
          actionLabel: 'Sửa quyền',
          actionPrimary: true,
          actionStepIndex: 2,
        },
      ],
    },
  },
  admin_backup: {
    title: 'Sao lưu và Khôi phục dữ liệu',
    summary: 'Tạo bản sao lưu định kỳ toàn bộ dữ liệu công ty để an tâm khôi phục khi cần thiết.',
    steps: [
      'Bấm Tạo bản sao lưu ngay để lưu lại toàn bộ dữ liệu hiện tại.',
      'Tải bản sao lưu về máy tính cá nhân hoặc khôi phục khi gặp sự cố.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Sao lưu dữ liệu',
      toolbarButtons: [
        { label: 'Tạo bản sao lưu ngay', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Thời điểm sao lưu' },
        { label: 'Dung lượng' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: '16/12/2026 09:00' },
            { text: '14,2 MB' },
            { text: 'An toàn', tone: 'success', tag: true },
          ],
          actionLabel: 'Tải về',
          actionStepIndex: 2,
        },
      ],
    },
  },
  admin_audit_logs: {
    title: 'Nhật ký hoạt động hệ thống',
    summary: 'Ghi lại đầy đủ ai đã thêm, sửa, xóa chứng từ hoặc đăng nhập vào thời điểm nào để dễ tra soát.',
    steps: [
      'Dùng ô tìm kiếm hoặc lọc theo người dùng, ngày giờ để tìm thao tác cần kiểm tra.',
      'Bấm Xem chi tiết để đối chiếu dữ liệu trước và sau khi thay đổi.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Nhật ký hệ thống',
      searchPlaceholder: 'Tìm tài khoản, thao tác...',
      searchStepIndex: 1,
      columns: [
        { label: 'Thời gian' },
        { label: 'Người thực hiện' },
        { label: 'Thao tác' },
      ],
      rows: [
        {
          cells: [
            { text: '16/12/2026 14:20' },
            { text: 'Quản Trị Viên' },
            { text: 'Cập nhật phiếu thu PTNH-001', tone: 'accent' },
          ],
          actionLabel: 'Xem',
          actionStepIndex: 2,
        },
      ],
    },
  },
  recruitment: {
    title: 'Tuyển dụng nhân sự',
    summary: 'Quản lý tin tuyển dụng, hồ sơ ứng viên, lịch phỏng vấn và chuyển ứng viên trúng tuyển thành nhân viên.',
    steps: [
      'Bấm Tạo đợt tuyển dụng hoặc Thêm ứng viên mới.',
      'Cập nhật kết quả phỏng vấn và chuyển sang nhận việc ngay khi đạt.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Tuyển dụng',
      toolbarButtons: [
        { label: 'Thêm ứng viên', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Ứng viên' },
        { label: 'Vị trí ứng tuyển' },
        { label: 'Vòng hiện tại' },
      ],
      rows: [
        {
          cells: [
            { text: 'Trần Minh Anh' },
            { text: 'Nhân viên Kinh doanh' },
            { text: 'Phỏng vấn', tone: 'accent', tag: true },
          ],
          actionLabel: 'Cập nhật',
          actionPrimary: true,
          actionStepIndex: 2,
        },
      ],
    },
  },
  onboarding: {
    title: 'Hội nhập nhân viên mới',
    summary: 'Theo dõi danh sách việc cần chuẩn bị cho nhân viên mới (hợp đồng, tài khoản, máy tính, đào tạo).',
    steps: [
      'Bấm Tạo lộ trình hội nhập cho nhân sự mới nhận việc.',
      'Tích hoàn thành từng đầu việc để không bỏ sót bàn giao.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Hội nhập nhân viên mới',
      toolbarButtons: [
        { label: 'Tạo lộ trình', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Nhân viên mới' },
        { label: 'Tiến độ chuẩn bị' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Lê Thu Hà' },
            { text: '4 / 5 mục hoàn thành', tone: 'success', stepIndex: 2 },
            { text: 'Đang hội nhập', tone: 'accent', tag: true },
          ],
        },
      ],
    },
  },
  suppliers: {
    title: 'Danh bạ Nhà cung cấp',
    summary: 'Lưu thông tin nhà cung cấp, mã số thuế, tài khoản nhận tiền và công nợ phải trả.',
    steps: [
      'Bấm Thêm nhà cung cấp và nhập tên, mã số thuế, số tài khoản.',
      'Khi lập đơn mua hàng hoặc chi tiền, chỉ cần chọn nhanh nhà cung cấp từ danh bạ này.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Danh bạ Nhà cung cấp',
      searchPlaceholder: 'Tìm tên, mã số thuế...',
      toolbarButtons: [
        { label: 'Thêm nhà cung cấp', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Nhà cung cấp' },
        { label: 'Mã số thuế' },
        { label: 'Công nợ phải trả' },
      ],
      rows: [
        {
          cells: [
            { text: 'Công ty TNHH Thiết Bị Việt', stepIndex: 2 },
            { text: '0101234567' },
            { text: '12.500.000 ₫', tone: 'warning' },
          ],
        },
      ],
    },
  },
  plans: {
    title: 'Kế hoạch và Mục tiêu',
    summary: 'Đặt mục tiêu theo quý/năm, chia nhỏ mốc tiến độ và theo dõi tỷ lệ hoàn thành toàn công ty.',
    steps: [
      'Bấm Tạo kế hoạch mới, đặt mốc thời gian và người chịu trách nhiệm.',
      'Cập nhật tiến độ từng mốc để thấy ngay mục tiêu nào đang chậm.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Kế hoạch và Tiến độ',
      toolbarButtons: [
        { label: 'Tạo kế hoạch', primary: true, icon: 'plus', stepIndex: 1 },
      ],
      columns: [
        { label: 'Kế hoạch' },
        { label: 'Tiến độ' },
        { label: 'Trạng thái' },
      ],
      rows: [
        {
          cells: [
            { text: 'Mở rộng kênh bán hàng Quý 4' },
            { text: '75%', tone: 'success', stepIndex: 2 },
            { text: 'Đúng tiến độ', tone: 'success', tag: true },
          ],
        },
      ],
    },
  },
  reports: {
    title: 'Báo cáo tổng hợp doanh nghiệp',
    summary: 'Xem nhanh bức tranh doanh thu, chi phí, nhân sự và tiến độ công việc trên một màn hình duy nhất.',
    steps: [
      'Chọn khoảng thời gian (tháng, quý hoặc năm) cần xem báo cáo.',
      'Bấm Xuất file để tải bảng số liệu về máy khi cần họp hoặc lưu trữ.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Báo cáo tổng hợp',
      toolbarButtons: [
        { label: 'Tháng này', stepIndex: 1 },
        { label: 'Xuất file', primary: true, icon: 'download', stepIndex: 2 },
      ],
      metrics: [
        { label: 'Doanh thu', value: '245.000.000 ₫', tone: 'success' },
        { label: 'Chi phí', value: '112.000.000 ₫', tone: 'warning' },
        { label: 'Lợi nhuận', value: '133.000.000 ₫', tone: 'accent' },
      ],
    },
  },
  employee_portal: {
    title: 'Cổng thông tin nhân viên',
    summary: 'Nhân viên tự xem phiếu lương, ngày công, hợp đồng, gửi đơn nghỉ phép và cập nhật hồ sơ cá nhân.',
    steps: [
      'Chọn mục tương ứng ở cột bên trái (Phiếu lương, Nghỉ phép, Chấm công, Hồ sơ).',
      'Bấm Gửi đơn hoặc Tải phiếu khi cần nộp đề xuất hoặc lưu chứng từ cá nhân.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Cổng nhân viên',
      toolbarButtons: [
        { label: 'Gửi đơn nghỉ phép', primary: true, icon: 'plus', stepIndex: 2 },
      ],
      metrics: [
        { label: 'Ngày công tháng này', value: '20 / 22', tone: 'accent', stepIndex: 1 },
        { label: 'Phép năm còn lại', value: '8 ngày', tone: 'success', stepIndex: 1 },
      ],
    },
  },
  vico_ai: {
    title: 'Trợ lý điều hành Vico AI',
    summary: 'Hỏi Vico bằng tiếng Việt tự nhiên để kiểm tra lỗi sổ sách, tổng hợp thu chi, công nợ, nhân sự và xử lý việc nhanh.',
    steps: [
      'Gõ câu hỏi tự nhiên (ví dụ: Còn việc gì chưa làm, Kiểm tra thu chi tháng này) rồi bấm Gửi.',
      'Xem bảng tổng hợp và bấm vào nút hành động gợi ý để mở đúng màn hình cần xử lý.',
    ],
    visual: {
      mode: 'form_walkthrough',
      screenTitle: 'Trợ lý AI Vico',
      fields: [
        { label: 'Bạn hỏi Vico', value: 'Kiểm tra giúp tôi tháng này còn khoản nào thiếu hóa đơn không?', kind: 'input', span: 2, stepIndex: 1 },
      ],
      bannerText: 'Vico tự kiểm tra toàn bộ sổ sách, ngân hàng, hóa đơn, nhân sự và liệt kê rõ từng việc cần làm.',
      bannerTone: 'info',
      bannerStepIndex: 2,
      footerButtons: [
        { label: 'Gửi câu hỏi', primary: true, icon: 'save', stepIndex: 1 },
      ],
    },
  },
  cloud_drive: {
    title: 'Kho tệp và Tài liệu dùng chung',
    summary: 'Lưu trữ, phân thư mục và chia sẻ hợp đồng, hóa đơn, ảnh chứng từ tập trung cho toàn công ty.',
    steps: [
      'Bấm Tải tệp lên hoặc Tạo thư mục mới để sắp xếp tài liệu.',
      'Bấm vào tệp để xem trước, chỉnh sửa trực tiếp hoặc chia sẻ link nội bộ.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Kho tệp dùng chung',
      searchPlaceholder: 'Tìm tên tệp, thư mục...',
      toolbarButtons: [
        { label: 'Tạo thư mục', icon: 'plus', stepIndex: 1 },
        { label: 'Tải tệp lên', primary: true, icon: 'upload', stepIndex: 1 },
      ],
      columns: [
        { label: 'Tên tệp' },
        { label: 'Loại' },
        { label: 'Cập nhật' },
      ],
      rows: [
        {
          cells: [
            { text: 'Hoa_don_thang_12.pdf', tone: 'accent' },
            { text: 'PDF' },
            { text: '16/12/2026' },
          ],
          actionLabel: 'Xem',
          actionStepIndex: 2,
        },
      ],
    },
  },
  dashboard: {
    title: 'Bảng điều khiển doanh nghiệp',
    summary: 'Nắm ngay tình hình thu chi, cảnh báo cần xử lý, công việc và nhân sự trong ngày ngay khi mở phần mềm.',
    steps: [
      'Xem mục Cần xử lý ở trên cùng để giải quyết ngay các cảnh báo tài chính và hợp đồng.',
      'Bấm vào các thẻ chỉ số hoặc mở ứng dụng cần dùng ở thanh dưới cùng.',
    ],
    visual: {
      mode: 'screen_walkthrough',
      screenTitle: 'Bảng điều khiển',
      metrics: [
        { label: 'Thực thu tháng này', value: '150.000.000 ₫', tone: 'success', stepIndex: 2 },
        { label: 'Thực chi tháng này', value: '62.000.000 ₫', tone: 'warning', stepIndex: 2 },
        { label: 'Cảnh báo cần xử lý', value: '3 mục', tone: 'danger', stepIndex: 1 },
      ],
      columns: [
        { label: 'Việc cần xử lý ngay' },
        { label: 'Phân hệ' },
      ],
      rows: [
        {
          cells: [
            { text: 'Giao dịch ngân hàng chưa ghi sổ thu' },
            { text: 'Tài chính', tone: 'accent', tag: true },
          ],
          actionLabel: 'Xử lý ngay',
          actionPrimary: true,
          actionStepIndex: 1,
        },
      ],
    },
  },
};

export const ROUTE_GUIDE_RULES: Array<{ match: (path: string) => boolean; guideKey: string }> = [
  { match: (p) => p === '/admin/dashboard' || p === '/dashboard', guideKey: 'dashboard' },
  { match: (p) => p.includes('/finance/overview') || p === '/admin/finance', guideKey: 'finance_overview' },
  { match: (p) => p.includes('/finance/cash-flow') || p.includes('/finance/cashflow'), guideKey: 'cash_flow' },
  { match: (p) => p.includes('/finance/cash-transactions') || p.includes('/finance/cash/transactions'), guideKey: 'cash_transactions' },
  { match: (p) => p.includes('/finance/cash-count'), guideKey: 'cash_count' },
  { match: (p) => p.includes('/finance/cash-forecast'), guideKey: 'cash_forecast' },
  { match: (p) => p.includes('/finance/bank-accounts') || p.includes('/finance/banks'), guideKey: 'bank_accounts' },
  { match: (p) => p.includes('/finance/revenue-sources') || p.includes('/finance/shops'), guideKey: 'assign_shop_source' },
  { match: (p) => p.includes('/finance/sales') || p.includes('/finance/orders'), guideKey: 'sales_orders' },
  { match: (p) => p.includes('/finance/purchasing/requests') || p.includes('/finance/purchase-requests'), guideKey: 'purchase_requests' },
  { match: (p) => p.includes('/finance/purchasing') || p.includes('/finance/purchases'), guideKey: 'purchasing_orders' },
  { match: (p) => p.includes('/finance/einvoice') || p.includes('/finance/invoices'), guideKey: 'einvoice' },
  { match: (p) => p.includes('/finance/inventory'), guideKey: 'inventory' },
  { match: (p) => p.includes('/finance/tax') || p.includes('/finance/pit') || p.includes('/finance/contractor-tax'), guideKey: 'tax_declaration' },
  { match: (p) => p.includes('/finance/payroll'), guideKey: 'payroll' },
  { match: (p) => p.includes('/finance/costing/runs') || p.includes('/finance/costing-runs'), guideKey: 'costing_runs' },
  { match: (p) => p.includes('/finance/costing'), guideKey: 'costing' },
  { match: (p) => p.includes('/finance/ledger') || p.includes('/finance/general-ledger') || p.includes('/finance/journal') || p.includes('/finance/statements'), guideKey: 'general_ledger' },
  { match: (p) => p.includes('/finance/budget'), guideKey: 'budget' },
  { match: (p) => p.includes('/finance/loans'), guideKey: 'loans' },
  { match: (p) => p.includes('/finance/advances'), guideKey: 'advances' },
  { match: (p) => p.includes('/finance/prepaid'), guideKey: 'prepaid_expenses' },
  { match: (p) => p.includes('/finance/digital-signature'), guideKey: 'digital_signature' },
  { match: (p) => p.includes('/finance/equity'), guideKey: 'equity' },
  { match: (p) => p.includes('/finance/open-api') || p.includes('/admin/system/open-api'), guideKey: 'openapi_connectors' },
  { match: (p) => p.includes('/finance/settings') || p.includes('/finance/cash-settings'), guideKey: 'system_settings' },
  { match: (p) => p.includes('/admin/trash'), guideKey: 'admin_trash' },
  { match: (p) => p.includes('/admin/users') || p.includes('/admin/accounts'), guideKey: 'admin_users' },
  { match: (p) => p.includes('/admin/roles') || p.includes('/admin/permissions'), guideKey: 'admin_roles' },
  { match: (p) => p.includes('/admin/backup'), guideKey: 'admin_backup' },
  { match: (p) => p.includes('/admin/audit') || p.includes('/admin/logs') || p.includes('/settings/logs'), guideKey: 'admin_audit_logs' },
  { match: (p) => p.includes('/admin/system') || p.includes('/settings'), guideKey: 'system_settings' },
  { match: (p) => p.includes('/hr/recruitment'), guideKey: 'recruitment' },
  { match: (p) => p.includes('/hr/onboarding'), guideKey: 'onboarding' },
  { match: (p) => p.includes('/hr/contracts') || p.includes('/contracts'), guideKey: 'contracts' },
  { match: (p) => p.includes('/hr/insurance') || p.includes('/insurance'), guideKey: 'insurance' },
  { match: (p) => p.includes('/hr/org') || p.includes('/business/org'), guideKey: 'org_units' },
  { match: (p) => p.includes('/hr/'), guideKey: 'employees' },
  { match: (p) => p.includes('/attendance/shift'), guideKey: 'shifts' },
  { match: (p) => p.includes('/attendance/leave'), guideKey: 'leaves' },
  { match: (p) => p.includes('/attendance/overview'), guideKey: 'attendance_overview' },
  { match: (p) => p.includes('/attendance'), guideKey: 'timesheet' },
  { match: (p) => p.includes('/assets/depreciation'), guideKey: 'asset_depreciation' },
  { match: (p) => p.includes('/assets/licenses'), guideKey: 'licenses' },
  { match: (p) => p.includes('/assets'), guideKey: 'assets_list' },
  { match: (p) => p.includes('/crm/suppliers'), guideKey: 'suppliers' },
  { match: (p) => p.includes('/crm'), guideKey: 'crm_contacts' },
  { match: (p) => p.includes('/documents'), guideKey: 'documents' },
  { match: (p) => p.includes('/tickets') || p.includes('/incidents'), guideKey: 'tickets' },
  { match: (p) => p.includes('/meeting'), guideKey: 'meeting_rooms' },
  { match: (p) => p.includes('/workflows'), guideKey: 'workflows' },
  { match: (p) => p.includes('/tasks'), guideKey: 'tasks' },
  { match: (p) => p.includes('/plans'), guideKey: 'plans' },
  { match: (p) => p.includes('/reports'), guideKey: 'reports' },
  { match: (p) => p.includes('/employee'), guideKey: 'employee_portal' },
  { match: (p) => p.includes('/ai') || p.includes('/vico'), guideKey: 'vico_ai' },
  { match: (p) => p.includes('/files') || p.includes('/drive'), guideKey: 'cloud_drive' },
];

export function resolveHelpGuideForPath(
  pathname: string,
  fallbackTitle?: string,
): { guideKey?: string; title: string; summary: string; steps: string[] } {
  const cleanPath = String(pathname || '').split('?')[0].toLowerCase();
  const matched = ROUTE_GUIDE_RULES.find((rule) => rule.match(cleanPath));
  if (matched && HELP_GUIDES[matched.guideKey]) {
    const entry = HELP_GUIDES[matched.guideKey];
    return {
      guideKey: matched.guideKey,
      title: entry.title,
      summary: entry.summary,
      steps: entry.steps,
    };
  }
  const safeTitle = (fallbackTitle || 'Màn hình làm việc').trim();
  return {
    title: safeTitle,
    summary: `Quản lý danh sách và thao tác trực tiếp tại mục ${safeTitle}.`,
    steps: [
      'Dùng ô tìm kiếm hoặc bộ lọc ở đầu bảng để tìm nhanh bản ghi cần xem.',
      'Bấm nút Thêm mới ở góc trên phải để tạo bản ghi, hoặc bấm Xem / Sửa ngay trên từng dòng.',
    ],
  };
}

export function buildDynamicFallbackVisual(
  title: string,
  summary: string,
  steps: string[],
  liveContext?: {
    wrongLabel?: string;
    wrongValue?: string;
    rightLabel?: string;
    rightValue?: string;
    primaryActionLabel?: string;
    docCode?: string;
    amountText?: string;
  },
): HelpVisualSceneSpec {
  if (liveContext?.wrongValue || liveContext?.rightValue) {
    return {
      mode: 'diff_fix',
      screenTitle: title,
      wrongTitle: 'Mục cần xử lý',
      wrongRows: [
        ...(liveContext.docCode ? [{ label: 'Chứng từ', value: liveContext.docCode }] : []),
        {
          label: liveContext.wrongLabel || 'Tình trạng hiện tại',
          value: liveContext.wrongValue || summary,
          isError: true,
        },
        ...(liveContext.amountText ? [{ label: 'Số tiền', value: liveContext.amountText }] : []),
      ],
      rightTitle: 'Sau khi xử lý',
      rightRows: [
        {
          label: liveContext.rightLabel || 'Kết quả',
          value: liveContext.rightValue || (steps[0] || 'Hệ thống tự động cập nhật khớp dữ liệu.'),
          isSuccess: true,
        },
      ],
      rightActionLabel: liveContext.primaryActionLabel || 'Áp dụng',
      rightActionIcon: 'save',
    };
  }
  return {
    mode: 'screen_walkthrough',
    screenTitle: title,
    toolbarButtons: [
      { label: liveContext?.primaryActionLabel || 'Thực hiện', primary: true, icon: 'plus', stepIndex: 1 },
    ],
    columns: [
      { label: 'Mục thao tác' },
      { label: 'Trạng thái' },
    ],
    rows: [
      {
        cells: [
          { text: summary || title, stepIndex: 1 },
          { text: 'Sẵn sàng', tone: 'accent', tag: true, stepIndex: 2 },
        ],
        actionLabel: 'Lưu',
        actionPrimary: true,
        actionStepIndex: steps.length >= 2 ? 2 : 1,
      },
    ],
  };
}
