import React, { useState } from 'react';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { Button, Modal } from '../../custom-ui';

export interface HelpGuideEntry {
  title: string;
  summary: string;
  steps: string[];
}

export const HELP_GUIDES: Record<string, HelpGuideEntry> = {
  fix_cross_doc_buyer_mismatch: {
    title: 'Sửa tên khách bị lệch',
    summary: 'Cùng 1 lần bán hàng nhưng Đơn bán, Hóa đơn và Phiếu thu đang ghi 2 tên khác nhau.',
    steps: [
      'Lấy tên người chuyển tiền: dùng tên thật từ ngân hàng (ví dụ: NGUYEN HUU DUY).',
      'Lấy tên trên Đơn bán / Hóa đơn: giữ tên đã ghi khi bán.',
      'Ghi Bán cho người tiêu dùng: dùng cho khách lẻ không lấy tên riêng.',
    ],
  },
  create_purchase_order: {
    title: 'Bổ sung hóa đơn mua hàng',
    summary: 'Khoản tiền đã chi ra cần có hóa đơn của người bán để tính chi phí hợp lệ.',
    steps: [
      'Bấm Chọn tệp để tải ảnh hoặc file PDF/XML hóa đơn mua vào.',
      'Chọn mục đích chi (mua hàng, thiết bị hoặc chi phí vận hành).',
      'Bấm Lưu để gắn hóa đơn vào khoản chi.',
    ],
  },
  create_sales_order: {
    title: 'Lập đơn bán hàng',
    summary: 'Tiền khách chuyển vào cần có Đơn bán hàng trước khi xuất Hóa đơn điện tử.',
    steps: [
      'Chọn Nguồn thu để hệ thống tự lấy tên hàng hóa và thuế suất.',
      'Bấm Áp dụng để tự tạo đơn bán cho các dòng đã chọn.',
    ],
  },
  assign_shop_source: {
    title: 'Chọn Nguồn thu',
    summary: 'Nguồn thu cho biết tiền này bán từ kênh nào để tự điền đúng tên hàng khi xuất hóa đơn.',
    steps: [
      'Chọn 1 Nguồn thu trong danh sách (hoặc bấm dấu + để tạo mới).',
      'Bấm Áp dụng để gắn cho toàn bộ các dòng đã chọn.',
    ],
  },
  fix_cash_missing_statement: {
    title: 'Kiểm tra phiếu ngân hàng thiếu sao kê',
    summary: 'Phiếu thu chi này ghi là tiền ngân hàng nhưng chưa khớp giao dịch trên sao kê.',
    steps: [
      'Nếu thực tế thu/chi bằng tiền mặt: chọn chuyển sang Quỹ tiền mặt.',
      'Nếu có chuyển khoản: chọn đúng dòng sao kê ngân hàng để gắn vào.',
    ],
  },
  fix_einvoice_buyer_name: {
    title: 'Sửa tên người mua trên hóa đơn',
    summary: 'Ví điện tử (MoMo, VNPay...) chỉ là bên chuyển tiền hộ, không phải khách mua hàng.',
    steps: [
      'Đổi tên người mua về "Bán cho người tiêu dùng" hoặc tên công ty/người mua thật.',
      'Bấm Lưu để cập nhật lại bản nháp hóa đơn.',
    ],
  },
  tax_declaration: {
    title: 'Khai thuế và Hạn nộp',
    summary: 'Theo dõi các kỳ thuế GTGT, TNDN, TNCN và ngày hết hạn nộp tiền.',
    steps: [
      'Bấm Thêm kỳ kê khai thuế, chọn loại thuế và khoảng ngày của kỳ.',
      'Bấm Ước tính thuế và tra hạn nộp để xem số tạm tính từ hóa đơn và sổ sách.',
      'Kiểm tra lại các mục cảnh báo màu vàng (nếu có) trước khi bấm Lưu tờ khai.',
    ],
  },
  general_ledger: {
    title: 'Sổ Cái và Bút toán',
    summary: 'Nơi gom toàn bộ thu, chi, mua, bán của công ty để lập Báo cáo tài chính.',
    steps: [
      'Bình thường phần mềm tự ghi Sổ Cái khi bạn lập phiếu thu chi hoặc mua bán.',
      'Chỉ cần bấm Hạch toán chứng từ mới khi có bút toán đặc biệt.',
      'Cân Nợ - Có nghĩa là tổng bên Nợ bằng tổng bên Có.',
    ],
  },
  cash_transactions: {
    title: 'Thu, chi tiền',
    summary: 'Ghi lại toàn bộ tiền thu vào và chi ra ở quỹ tiền mặt và ngân hàng.',
    steps: [
      'Bấm Thu chi tự động để lấy giao dịch từ ngân hàng ghi nhanh hàng loạt.',
      'Bấm Lập phiếu thu / chi khi cần ghi tay từng khoản.',
    ],
  },
  bank_sync_modal: {
    title: 'Đồng bộ sao kê ngân hàng',
    summary: 'Lấy các giao dịch mới từ ngân hàng để tạo nhanh phiếu thu chi và đơn bán.',
    steps: [
      'Chọn tài khoản ngân hàng và bấm Lấy sao kê mới từ API.',
      'Tích chọn các dòng cần ghi rồi bấm Ghi phiếu thu chi ở góc dưới.',
      'Bấm Bộ lọc nâng cao hoặc Gán nhanh khi cần xử lý nhiều dòng cùng lúc.',
    ],
  },
  sales_orders: {
    title: 'Chứng từ bán hàng',
    summary: 'Ghi nhận đơn bán hàng hóa hoặc dịch vụ cho khách và theo dõi tiền khách chưa trả.',
    steps: [
      'Bấm Thêm chứng từ bán, chọn khách hàng, nguồn thu và mặt hàng.',
      'Khi khách trả tiền, bấm Thu tiền ngay trên dòng đơn để tự tạo phiếu thu.',
    ],
  },
  purchasing_orders: {
    title: 'Chứng từ mua hàng',
    summary: 'Ghi nhận hàng hóa, dịch vụ mua vào từ nhà cung cấp và theo dõi tiền cần trả.',
    steps: [
      'Bấm Thêm chứng từ mua, chọn nhà cung cấp và nhập số tiền.',
      'Nếu có hóa đơn VAT, chọn Nhận kèm hóa đơn và nhập số hóa đơn để khấu trừ thuế.',
    ],
  },
  einvoice: {
    title: 'Hóa đơn điện tử',
    summary: 'Quản lý hóa đơn bán ra, bản nháp và đồng bộ trạng thái cơ quan thuế.',
    steps: [
      'Bấm Tạo nháp từ Thu chi hoặc Xuất hóa đơn từ ngân hàng để lên bản nháp nhanh.',
      'Kiểm tra tên người mua, tên hàng và thuế suất trước khi bấm Phát hành.',
    ],
  },
  cash_flow: {
    title: 'Tổng quan dòng tiền (VND)',
    summary: 'Xem tổng tiền mặt và tiền ngân hàng hiện có, tiền vào và tiền ra theo kỳ.',
    steps: [
      'Số liệu tổng hợp các khoản bằng VND đã hoàn thành.',
      'Nếu công ty có tài khoản ngoại tệ, xem mục cảnh báo ngoại tệ ở bên dưới.',
    ],
  },
  costing: {
    title: 'Tính giá thành',
    summary: 'Tính chi phí thực tế để làm ra sản phẩm hoặc hoàn thành đơn hàng/dự án.',
    steps: [
      'Nhập doanh thu kế hoạch riêng với doanh thu thực hiện để tính đúng lãi lỗ.',
      'Chạy tính giá thành cuối kỳ sau khi đã nhập đủ chi phí và xuất kho.',
    ],
  },
  inventory: {
    title: 'Kho hàng',
    summary: 'Theo dõi số lượng tồn kho, giá trị hàng và các phiếu nhập xuất.',
    steps: [
      'Thêm danh mục hàng hóa trước khi nhập kho hoặc bán hàng.',
      'Kiểm tra cảnh báo tồn thấp để đặt mua kịp thời.',
    ],
  },
  bank_accounts: {
    title: 'Tài khoản ngân hàng và Trung gian',
    summary: 'Quản lý các tài khoản ngân hàng công ty và ví/cổng thu hộ (MoMo, VNPay...).',
    steps: [
      'Bấm Thêm tài khoản để khai báo số tài khoản ngân hàng hoặc ví thu hộ.',
      'Chọn Cổng kết nối sao kê (SePay, Pay2S) nếu muốn tự lấy giao dịch về phần mềm.',
    ],
  },
  payroll: {
    title: 'Bảng lương và Chi trả',
    summary: 'Tính lương tháng, bảo hiểm, thuế TNCN và tạo phiếu chi trả lương.',
    steps: [
      'Kiểm tra bảng công trước khi chốt bảng lương.',
      'Sau khi duyệt lương, bấm ghi sổ hoặc chi trả để tự hạch toán vào tài chính.',
    ],
  },
  asset_depreciation: {
    title: 'Khấu hao tài sản cố định',
    summary: 'Chia đều giá trị máy móc, thiết bị vào chi phí hàng tháng theo thời gian sử dụng.',
    steps: [
      'Kiểm tra nguyên giá và số tháng khấu hao của từng tài sản.',
      'Bấm chạy khấu hao tháng để tự tạo bút toán chi phí vào Sổ Cái.',
    ],
  },
  contracts: {
    title: 'Quản lý Hợp đồng',
    summary: 'Lập, lưu trữ và theo dõi ngày hết hạn hợp đồng lao động, dịch vụ và đối tác.',
    steps: [
      'Chọn nhân sự hoặc đối tác từ danh sách sẵn có để tránh nhập sai thông tin.',
      'Khi ký điện tử công ty, chỉ các chứng thư số đang còn hiệu lực mới được chọn.',
    ],
  },
  attendance_overview: {
    title: 'Tổng quan chấm công',
    summary: 'Xem nhanh tình hình đi muộn, về sớm, nghỉ phép và giờ làm thêm của toàn công ty.',
    steps: [
      'Chọn Hôm nay, Tuần này hoặc Tháng này ở từng ô để xem theo kỳ.',
      'Nếu có cảnh báo thiếu nguồn dữ liệu, bấm Thử lại để tải lại chính xác.',
    ],
  },
  licenses: {
    title: 'Bản quyền phần mềm',
    summary: 'Quản lý số suất sử dụng phần mềm đã mua, ai đang dùng và ngày cần gia hạn.',
    steps: [
      'Bấm Xem suất trên từng phần mềm để cấp hoặc thu hồi suất cho nhân viên.',
      'Kiểm tra mục sắp hết hạn để kịp gia hạn trước khi gián đoạn công việc.',
    ],
  },
  openapi_connectors: {
    title: 'API mở kết nối thuế và ứng dụng',
    summary: 'Tạo khóa kết nối để website bán hàng hoặc ứng dụng ngoài tự gửi đơn và xuất hóa đơn.',
    steps: [
      'Bấm Thêm ứng dụng để tạo API Key và chọn đúng các quyền cần thiết.',
      'Sao chép và lưu khóa ngay sau khi tạo vì khóa chỉ hiển thị một lần.',
      'Thận trọng khi xóa ứng dụng: hệ thống ngoài đang dùng khóa đó sẽ ngắt kết nối ngay.',
    ],
  },
  finance_overview: {
    title: 'Tổng quan tài chính',
    summary: 'Xem nhanh tiền thu vào, tiền chi ra, giao dịch ngân hàng chưa ghi sổ và công nợ quá hạn.',
    steps: [
      'Chọn khoảng thời gian (Tháng này, Quý này, Năm nay...) ở góc trên phải.',
      'Nếu có cảnh báo màu đỏ hoặc vàng ở đầu trang, bấm trực tiếp vào nút xử lý trên từng dòng.',
    ],
  },
  cash_voucher_form: {
    title: 'Lập phiếu thu / chi',
    summary: 'Ghi một khoản tiền thực thu hoặc thực chi vào quỹ tiền mặt hay tài khoản ngân hàng.',
    steps: [
      'Chọn Phiếu thu tiền hoặc Phiếu chi tiền và loại lý do tương ứng.',
      'Chọn khách hàng/nhà cung cấp, số tiền, ngày và tài khoản tiền.',
      'Phần Hạch toán bên dưới được phần mềm gợi ý sẵn, chỉ cần bấm Lưu.',
    ],
  },
  bank_account_form: {
    title: 'Thêm tài khoản ngân hàng hoặc ví thu hộ',
    summary: 'Khai báo số tài khoản ngân hàng công ty hoặc ví/cổng thu hộ để theo dõi dòng tiền.',
    steps: [
      'Bước 1: Chọn Ngân hàng (hoặc Trung gian thu hộ) và tên ngân hàng.',
      'Bước 2: Nhập số tài khoản, chủ tài khoản và bật kết nối sao kê tự động nếu có.',
    ],
  },
  purchasing_form: {
    title: 'Thêm chứng từ mua hàng',
    summary: 'Ghi lại đơn mua hàng hóa, vật tư hoặc dịch vụ từ nhà cung cấp.',
    steps: [
      'Chọn hình thức mua (nhập kho hay dùng trực tiếp) và trạng thái hóa đơn.',
      'Chọn nhà cung cấp, thêm các dòng hàng hóa và thuế GTGT (nếu có).',
      'Bấm Lưu chứng từ để tự ghi công nợ và tồn kho.',
    ],
  },
  sales_form: {
    title: 'Thêm chứng từ bán hàng',
    summary: 'Ghi lại đơn bán hàng hóa hoặc dịch vụ cho khách hàng và tạo nháp hóa đơn.',
    steps: [
      'Chọn loại bán hàng, trạng thái thu tiền và Nguồn thu.',
      'Chọn khách hàng, thêm mặt hàng hoặc dịch vụ và số tiền.',
      'Bấm Lưu chứng từ để ghi nhận doanh thu và theo dõi thu tiền.',
    ],
  },
  contract_form: {
    title: 'Lập và quản lý Hợp đồng',
    summary: 'Tạo hợp đồng lao động hoặc hợp đồng đối tác từ mẫu sẵn có hoặc tải tệp PDF lên.',
    steps: [
      'Chọn nhân sự hoặc đối tác từ danh sách sẵn có để tự điền thông tin.',
      'Nếu đã ký bằng chữ ký số, chọn chứng thư còn hiệu lực ở phần Ký doanh nghiệp.',
      'Hợp đồng đã ký sẽ giữ nguyên nội dung chính và chỉ cho bổ sung ghi chú.',
    ],
  },
  costing_runs: {
    title: 'Tính giá thành theo kỳ sản xuất',
    summary: 'Tập hợp nguyên vật liệu, nhân công và chi phí xưởng trong tháng để tính giá vốn 1 sản phẩm.',
    steps: [
      'Chọn sản phẩm và khoảng ngày của kỳ tính giá thành.',
      'Bấm Lấy chi phí từ Sổ Cái để tự điền nhanh hoặc nhập trực tiếp các khoản chi phí.',
      'Bấm Tính thử để xem kết quả, sau đó bấm Lưu kết quả.',
    ],
  },
};

export interface HelpGuideButtonProps {
  guideKey?: string;
  title?: string;
  summary?: string;
  steps?: string[];
  label?: string;
}

export const HelpGuideButton: React.FC<HelpGuideButtonProps> = ({
  guideKey,
  title,
  summary,
  steps,
  label,
}) => {
  const [open, setOpen] = useState(false);
  const preset = guideKey ? HELP_GUIDES[guideKey] : undefined;
  const resolvedTitle = title || preset?.title || 'Hướng dẫn nhanh';
  const resolvedSummary = summary || preset?.summary || '';
  const resolvedSteps = steps && steps.length > 0 ? steps : (preset?.steps || []);

  if (!resolvedSummary && resolvedSteps.length === 0) return null;

  return (
    <>
      <Button
        htmlType="button"
        className={label ? undefined : 'ant-btn-square-icon'}
        icon={<QuestionCircleOutlined />}
        aria-label={`Hướng dẫn: ${resolvedTitle}`}
        title={`Hướng dẫn: ${resolvedTitle}`}
        onClick={(e: any) => {
          e?.stopPropagation?.();
          setOpen(true);
        }}
      >
        {label || null}
      </Button>
      <Modal
        open={open}
        title={resolvedTitle}
        width={520}
        onCancel={() => setOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setOpen(false)}>
              Đã hiểu
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5, color: 'var(--text-primary, #0F172A)', lineHeight: 1.55 }}>
          {resolvedSummary && <div>{resolvedSummary}</div>}
          {resolvedSteps.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {resolvedSteps.map((step, idx) => (
                <div key={idx} style={{ color: 'var(--text-secondary, #334155)' }}>
                  {`${idx + 1}. ${step}`}
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
};
