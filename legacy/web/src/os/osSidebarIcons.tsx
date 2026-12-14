import React from 'react';

interface SidebarIconProps {
  id?: string;
  path?: string;
  title?: string;
  size?: number;
}

/**
 * Minimalist Apple SF-Symbols / iOS-style 1.6px-stroke SVG icons for Web OS left sidebars.
 * Uses currentColor so inactive items stay crisp slate and active items adopt KIYOVN Teal.
 */
export const OsSidebarSvgIcon: React.FC<SidebarIconProps> = ({ id = '', path = '', title = '', size = 15 }) => {
  const key = `${id} ${path} ${title}`.toLowerCase();

  const svgProps: React.SVGProps<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.55,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    style: { flexShrink: 0, display: 'block' },
  };

  // Overview / Dashboard
  if (/overview|dashboard|tổng quan|bảng điều khiển/.test(key)) {
    return (
      <svg {...svgProps}>
        <rect x="2.75" y="2.75" width="6" height="6" rx="1.5" />
        <rect x="11.25" y="2.75" width="6" height="6" rx="1.5" />
        <rect x="2.75" y="11.25" width="6" height="6" rx="1.5" />
        <rect x="11.25" y="11.25" width="6" height="6" rx="1.5" />
      </svg>
    );
  }

  // Bank Accounts
  if (/bank|ngân hàng/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M2.5 7.5L10 3L17.5 7.5" />
        <path d="M3.5 16.5H16.5" />
        <path d="M5.5 7.5V14M10 7.5V14M14.5 7.5V14" />
      </svg>
    );
  }

  // Internal Transfers
  if (/transfer|chuyển tiền|điều chuyển|luân chuyển/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M3.5 7H16.5M13.5 4L16.5 7L13.5 10" />
        <path d="M16.5 13H3.5M6.5 10L3.5 13L6.5 16" />
      </svg>
    );
  }

  // Cash / Money / Payroll / Loans / Wallet
  if (/cash|thu,? chi|tiền|dòng tiền|quỹ|vay|lương|advance|tạm ứng|payment|thanh toán/.test(key)) {
    return (
      <svg {...svgProps}>
        <rect x="2.5" y="4.5" width="15" height="11" rx="2.2" />
        <path d="M2.5 8.5H17.5" />
        <circle cx="13.5" cy="12" r="1" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  // Invoices / E-Invoice / Bills / Receipts
  if (/invoice|hóa đơn|chứng từ|biên lai/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M5 2.75H15V17.25L12.5 15.75L10 17.25L7.5 15.75L5 17.25V2.75Z" />
        <path d="M7.75 7H12.25M7.75 10.25H12.25M7.75 13H10.5" />
      </svg>
    );
  }

  // Purchase / Shopping / Procurement
  if (/purchase|mua hàng|mua sắm|nhà cung cấp|supplier/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M3 4H5L6.6 12.5H15.2L17 6.5H5.5" />
        <circle cx="7.5" cy="15.75" r="1.15" />
        <circle cx="14.5" cy="15.75" r="1.15" />
      </svg>
    );
  }

  // Sales / Orders / Promotions / Loyalty
  if (/sales|bán hàng|đơn hàng|khuyến mãi|promo|loyalty|tích điểm/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M4.5 7.5H15.5L14.5 16.5H5.5L4.5 7.5Z" />
        <path d="M7.5 7.5V5.75C7.5 4.37 8.62 3.25 10 3.25C11.38 3.25 12.5 4.37 12.5 5.75V7.5" />
      </svg>
    );
  }

  // Warehouse / Inventory / Assets / Stock / Equipment
  if (/warehouse|kho|tài sản|asset|vật tư|linh kiện|kiểm kê|khấu hao|bảo dưỡng|sửa chữa/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M10 2.75L16.75 6.25V13.75L10 17.25L3.25 13.75V6.25L10 2.75Z" />
        <path d="M10 10L16.75 6.25M10 10L3.25 6.25M10 10V17.25" />
      </svg>
    );
  }

  // Tax / Accounting / Ledger / Debt / Costing
  if (/tax|thuế|kế toán|sổ cái|ledger|công nợ|đối trừ|chi phí|giá thành|báo cáo tài chính/.test(key)) {
    return (
      <svg {...svgProps}>
        <rect x="3.5" y="2.75" width="13" height="14.5" rx="2" />
        <path d="M6.5 6.5H13.5M6.5 10H9M11 10H13.5M6.5 13.5H9M11 13.5H13.5" />
      </svg>
    );
  }

  // HR / Employees / Users / Customers / Partners / Contacts / Org
  if (/employee|nhân sự|nhân viên|user|người dùng|customer|khách hàng|đối tác|contact|crm|tuyển dụng|hội nhập|hồ sơ|tài khoản|phòng ban/.test(key)) {
    return (
      <svg {...svgProps}>
        <circle cx="10" cy="6.5" r="3" />
        <path d="M4.25 16.25C4.25 13.2 6.8 11.25 10 11.25C13.2 11.25 15.75 13.2 15.75 16.25" />
      </svg>
    );
  }

  // Attendance / Clock / Shifts / Overtime / Leave / Schedule / Calendar
  if (/attendance|chấm công|ca làm|tăng ca|ot|nghỉ phép|phép|lịch|calendar|kế hoạch|plan|milestone|roadmap/.test(key)) {
    return (
      <svg {...svgProps}>
        <circle cx="10" cy="10" r="7" />
        <path d="M10 6.25V10.25L12.75 12" />
      </svg>
    );
  }

  // Workflows / Automation / Tasks / Proposals / Approvals
  if (/workflow|quy trình|task|công việc|việc cần làm|đề xuất|proposal|duyệt/.test(key)) {
    return (
      <svg {...svgProps}>
        <circle cx="5.25" cy="5.5" r="2" />
        <circle cx="14.75" cy="5.5" r="2" />
        <circle cx="10" cy="14.75" r="2" />
        <path d="M7.25 5.5H12.75M10 7.5V12.75" />
      </svg>
    );
  }

  // Documents / Contracts / Digital Signature / Archives / Notes
  if (/doc|văn bản|hợp đồng|contract|chữ ký|signature|lưu trữ|archive|ghi chú|note/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M5.5 2.75H11.5L15 6.25V17.25H5.5V2.75Z" />
        <path d="M11.5 2.75V6.25H15M8 10H12.5M8 13.25H11.5" />
      </svg>
    );
  }

  // Reports / Analytics / Charts / Usage / Performance
  if (/report|báo cáo|phân tích|thống kê|đánh giá|kpi|khen thưởng|vòng đời|biểu đồ/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M3.5 16.5H16.5" />
        <path d="M6 16.5V11M10 16.5V7.5M14 16.5V4.5" />
      </svg>
    );
  }

  // Security / 2FA / Permissions / Roles / Audit / Logs / Backup
  if (/security|bảo mật|quyền|role|audit|nhật ký|log|sao lưu|backup|xác minh|2fa|passkey/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M10 2.75L16 5.25V9.75C16 13.4 13.4 16.2 10 17.25C6.6 16.2 4 13.4 4 9.75V5.25L10 2.75Z" />
        <path d="M7.75 10L9.25 11.5L12.5 8.25" />
      </svg>
    );
  }

  // Tickets / Incidents / Support / Meeting Rooms / Services / Notifications
  if (/ticket|sự cố|incident|phòng họp|dịch vụ|service|thông báo|notification|vận hành/.test(key)) {
    return (
      <svg {...svgProps}>
        <path d="M3.5 6H16.5M3.5 10H16.5M3.5 14H16.5" />
        <circle cx="7" cy="6" r="1.4" fill="currentColor" stroke="none" />
        <circle cx="13" cy="10" r="1.4" fill="currentColor" stroke="none" />
        <circle cx="8.5" cy="14" r="1.4" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  // Settings / System / Config / Import-Export
  if (/setting|thiết lập|cài đặt|cấu hình|hệ thống|system|tích hợp|api|smtp/.test(key)) {
    return (
      <svg {...svgProps}>
        <circle cx="10" cy="10" r="2.6" />
        <path d="M10 3.25V4.9M10 15.1V16.75M3.25 10H4.9M15.1 10H16.75M5.2 5.2L6.4 6.4M13.6 13.6L14.8 14.8M14.8 5.2L13.6 6.4M6.4 13.6L5.2 14.8" />
      </svg>
    );
  }

  // Default minimalist dot/folder-item SF symbol
  return (
    <svg {...svgProps}>
      <circle cx="10" cy="10" r="6.5" />
      <circle cx="10" cy="10" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
};
