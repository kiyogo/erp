import React from 'react';

interface SidebarIconProps {
  id?: string;
  path?: string;
  title?: string;
  size?: number;
}

/**
 * Vibrant iOS / Apple SF-Symbols-inspired minimalist SVG icons for Web OS sidebars.
 * Each business capability gets a unique geometric shape and its own crisp, vivid color.
 */
export const OsSidebarSvgIcon: React.FC<SidebarIconProps> = ({ id = '', path = '', title = '', size = 16 }) => {
  const key = `${id} ${path} ${title}`.toLowerCase();

  const makeProps = (color: string): React.SVGProps<SVGSVGElement> => ({
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: color,
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    style: { flexShrink: 0, display: 'block' },
  });

  // 1. Settings / System / Config (MUST check before generic words like "tiền" in path)
  if (/setting|thiết lập|cài đặt|cấu hình|hệ thống|system|tích hợp|api|smtp/.test(key)) {
    return (
      <svg {...makeProps('#64748B')}>
        <circle cx="10" cy="10" r="2.7" />
        <path d="M10 3V4.8M10 15.2V17M3 10H4.8M15.2 10H17M5.1 5.1L6.4 6.4M13.6 13.6L14.9 14.9M14.9 5.1L13.6 6.4M6.4 13.6L5.1 14.9" />
      </svg>
    );
  }

  // 2. Cash Flow / Trend
  if (/dòng tiền|cash\/flow|cashflow/.test(key)) {
    return (
      <svg {...makeProps('#06B6D4')}>
        <path d="M3 14L7.5 9.5L11 12.5L17 6" />
        <path d="M13 6H17V10" />
      </svg>
    );
  }

  // 3. Overview / Dashboard
  if (/overview|dashboard|tổng quan|bảng điều khiển/.test(key)) {
    return (
      <svg {...makeProps('#0EA5E9')}>
        <rect x="2.75" y="2.75" width="6" height="6" rx="1.6" />
        <rect x="11.25" y="2.75" width="6" height="6" rx="1.6" />
        <rect x="2.75" y="11.25" width="6" height="6" rx="1.6" />
        <rect x="11.25" y="11.25" width="6" height="6" rx="1.6" />
      </svg>
    );
  }

  // 4. Internal Transfers
  if (/transfer|chuyển tiền|điều chuyển|luân chuyển/.test(key)) {
    return (
      <svg {...makeProps('#6366F1')}>
        <path d="M3.5 7H16.5M13.5 4L16.5 7L13.5 10" />
        <path d="M16.5 13H3.5M6.5 10L3.5 13L6.5 16" />
      </svg>
    );
  }

  // 5. Fund Audit / Cash Count (Kiểm kê quỹ / Kiểm kê)
  if (/kiểm kê|audit-count|cash-count/.test(key)) {
    return (
      <svg {...makeProps('#F59E0B')}>
        <rect x="4" y="3.5" width="12" height="13.5" rx="2" />
        <path d="M7.5 3.5V2.5H12.5V3.5" />
        <path d="M7.5 10.5L9.3 12.3L12.8 8.6" />
      </svg>
    );
  }

  // 6. Loans / Credit (Khoản vay)
  if (/loan|khoản vay|tín dụng|vay/.test(key)) {
    return (
      <svg {...makeProps('#F43F5E')}>
        <circle cx="10" cy="10" r="7" />
        <path d="M7.25 12.75L12.75 7.25" />
        <circle cx="7.5" cy="7.5" r="1" fill="#F43F5E" stroke="none" />
        <circle cx="12.5" cy="12.5" r="1" fill="#F43F5E" stroke="none" />
      </svg>
    );
  }

  // 7. Bank Accounts (Tài khoản ngân hàng)
  if (/tài khoản ngân hàng|bank-account|banks/.test(key)) {
    return (
      <svg {...makeProps('#2563EB')}>
        <path d="M2.5 7.5L10 3L17.5 7.5" />
        <path d="M3.5 16.5H16.5" />
        <path d="M5.5 7.5V14M10 7.5V14M14.5 7.5V14" />
      </svg>
    );
  }

  // 8. Cash & Bank group (Tiền và Ngân hàng)
  if (/tiền và ngân hàng|cash-bank/.test(key)) {
    return (
      <svg {...makeProps('#10B981')}>
        <rect x="2.5" y="4.5" width="15" height="11" rx="2.3" />
        <path d="M2.5 8.5H17.5" />
        <circle cx="13.5" cy="12" r="1.2" fill="#10B981" stroke="none" />
      </svg>
    );
  }

  // 9. Payroll (Tiền lương)
  if (/lương|payroll|payslip|tạm ứng|advance/.test(key)) {
    return (
      <svg {...makeProps('#059669')}>
        <rect x="2.5" y="5" width="15" height="10" rx="2" />
        <circle cx="10" cy="10" r="2.2" />
        <path d="M5.5 8V12M14.5 8V12" />
      </svg>
    );
  }

  // 10. Cash Transactions (Thu, chi tiền)
  if (/thu,? chi|cash|tiền|quỹ|thanh toán/.test(key)) {
    return (
      <svg {...makeProps('#009688')}>
        <path d="M3.5 6.5H16.5V15.5H3.5V6.5Z" />
        <path d="M6 4H14" />
        <circle cx="10" cy="11" r="2" />
      </svg>
    );
  }

  // 11. Tax (Thuế)
  if (/tax|thuế/.test(key)) {
    return (
      <svg {...makeProps('#EF4444')}>
        <rect x="3.5" y="2.75" width="13" height="14.5" rx="2" />
        <path d="M6.5 6.5H13.5M6.5 10H9M11 10H13.5M6.5 13.5H9M11 13.5H13.5" />
      </svg>
    );
  }

  // 12. General Ledger / Accounting (Kế toán tổng hợp / Sổ cái)
  if (/kế toán|sổ cái|ledger|công nợ|đối trừ|báo cáo tài chính/.test(key)) {
    return (
      <svg {...makeProps('#9333EA')}>
        <path d="M4.5 3.5H14.5C15.6 3.5 16.5 4.4 16.5 5.5V16.5H6C4.9 16.5 4 15.6 4 14.5V4C4 3.7 4.2 3.5 4.5 3.5Z" />
        <path d="M4 14H16.5M7.5 7.5H13M7.5 10.5H11.5" />
      </svg>
    );
  }

  // 13. Invoices / E-Invoice (Hóa đơn / Chứng từ)
  if (/invoice|hóa đơn|chứng từ|biên lai/.test(key)) {
    return (
      <svg {...makeProps('#3B82F6')}>
        <path d="M5 2.75H15V17.25L12.5 15.75L10 17.25L7.5 15.75L5 17.25V2.75Z" />
        <path d="M7.75 7H12.25M7.75 10.25H12.25M7.75 13H10.5" />
      </svg>
    );
  }

  // 14. Purchasing (Mua hàng / Đề nghị mua sắm)
  if (/purchase|mua hàng|mua sắm|nhà cung cấp|supplier|nhập khẩu/.test(key)) {
    return (
      <svg {...makeProps('#F97316')}>
        <path d="M3 4H5L6.6 12.5H15.2L17 6.5H5.5" />
        <circle cx="7.5" cy="15.75" r="1.2" />
        <circle cx="14.5" cy="15.75" r="1.2" />
      </svg>
    );
  }

  // 15. Sales (Bán hàng / Đơn hàng / Khuyến mãi)
  if (/sales|bán hàng|đơn hàng|khuyến mãi|promo|loyalty|tích điểm/.test(key)) {
    return (
      <svg {...makeProps('#16A34A')}>
        <path d="M4.5 7.5H15.5L14.5 16.5H5.5L4.5 7.5Z" />
        <path d="M7.5 7.5V5.75C7.5 4.37 8.62 3.25 10 3.25C11.38 3.25 12.5 4.37 12.5 5.75V7.5" />
      </svg>
    );
  }

  // 16. Warehouse (Kho hàng / Vật tư)
  if (/warehouse|kho|vật tư|linh kiện/.test(key)) {
    return (
      <svg {...makeProps('#D97706')}>
        <path d="M10 2.75L16.75 6.25V13.75L10 17.25L3.25 13.75V6.25L10 2.75Z" />
        <path d="M10 10L16.75 6.25M10 10L3.25 6.25M10 10V17.25" />
      </svg>
    );
  }

  // 17. Assets & Costs (Tài sản / Chi phí / Khấu hao / Bảo dưỡng)
  if (/tài sản|asset|chi phí|khấu hao|bảo dưỡng|sửa chữa|cấp phát/.test(key)) {
    return (
      <svg {...makeProps('#8B5CF6')}>
        <path d="M10 3L17 6.75L10 10.5L3 6.75L10 3Z" />
        <path d="M3 10.5L10 14.25L17 10.5" />
        <path d="M3 14L10 17.25L17 14" />
      </svg>
    );
  }

  // 18. HR / Employees / Users / Customers / Partners
  if (/employee|nhân sự|nhân viên|user|người dùng|customer|khách hàng|đối tác|contact|crm|tuyển dụng|hội nhập|hồ sơ|tài khoản|phòng ban/.test(key)) {
    return (
      <svg {...makeProps('#3B82F6')}>
        <circle cx="10" cy="6.5" r="3" />
        <path d="M4.25 16.25C4.25 13.2 6.8 11.25 10 11.25C13.2 11.25 15.75 13.2 15.75 16.25" />
      </svg>
    );
  }

  // 19. Attendance / Schedule / Plans / Calendar
  if (/attendance|chấm công|ca làm|tăng ca|ot|nghỉ phép|phép|lịch|calendar|kế hoạch|plan|milestone|roadmap/.test(key)) {
    return (
      <svg {...makeProps('#0891B2')}>
        <circle cx="10" cy="10" r="7" />
        <path d="M10 6.25V10.25L12.75 12" />
      </svg>
    );
  }

  // 20. Workflows / Tasks / Proposals
  if (/workflow|quy trình|task|công việc|việc cần làm|đề xuất|proposal|duyệt/.test(key)) {
    return (
      <svg {...makeProps('#7C3AED')}>
        <circle cx="5.25" cy="5.5" r="2" />
        <circle cx="14.75" cy="5.5" r="2" />
        <circle cx="10" cy="14.75" r="2" />
        <path d="M7.25 5.5H12.75M10 7.5V12.75" />
      </svg>
    );
  }

  // 21. Documents / Contracts / Digital Signature
  if (/doc|văn bản|hợp đồng|contract|chữ ký|signature|lưu trữ|archive|ghi chú|note/.test(key)) {
    return (
      <svg {...makeProps('#4F46E5')}>
        <path d="M5.5 2.75H11.5L15 6.25V17.25H5.5V2.75Z" />
        <path d="M11.5 2.75V6.25H15M8 10H12.5M8 13.25H11.5" />
      </svg>
    );
  }

  // 22. Reports / Analytics / Charts
  if (/report|báo cáo|phân tích|thống kê|đánh giá|kpi|khen thưởng|vòng đời|biểu đồ/.test(key)) {
    return (
      <svg {...makeProps('#0284C7')}>
        <path d="M3.5 16.5H16.5" />
        <path d="M6 16.5V11M10 16.5V7.5M14 16.5V4.5" />
      </svg>
    );
  }

  // 23. Security / 2FA / Permissions / Audit / Backup
  if (/security|bảo mật|quyền|role|audit|nhật ký|log|sao lưu|backup|xác minh|2fa|passkey/.test(key)) {
    return (
      <svg {...makeProps('#10B981')}>
        <path d="M10 2.75L16 5.25V9.75C16 13.4 13.4 16.2 10 17.25C6.6 16.2 4 13.4 4 9.75V5.25L10 2.75Z" />
        <path d="M7.75 10L9.25 11.5L12.5 8.25" />
      </svg>
    );
  }

  // 24. Operations / Tickets / Incidents / Services / Meeting Rooms
  if (/ticket|sự cố|incident|phòng họp|dịch vụ|service|thông báo|notification|vận hành/.test(key)) {
    return (
      <svg {...makeProps('#EC4899')}>
        <path d="M3.5 6H16.5M3.5 10H16.5M3.5 14H16.5" />
        <circle cx="7" cy="6" r="1.5" fill="#EC4899" stroke="none" />
        <circle cx="13" cy="10" r="1.5" fill="#EC4899" stroke="none" />
        <circle cx="8.5" cy="14" r="1.5" fill="#EC4899" stroke="none" />
      </svg>
    );
  }

  return (
    <svg {...makeProps('#0EA5E9')}>
      <circle cx="10" cy="10" r="6.5" />
      <circle cx="10" cy="10" r="1.8" fill="#0EA5E9" stroke="none" />
    </svg>
  );
};
