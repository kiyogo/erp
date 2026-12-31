import { KIYOVN_MENU_ITEMS, EMPLOYEE_PORTAL_MENU_ITEMS } from '../data/menuData';
import { getNavigationV2Breadcrumb } from '../data/navigationMapV2';
import { delegatedMenuItems, canOpenAdminPath } from '../modules/admin/delegatedAccess';
import type { MenuItem } from '../types/menu';
import type { OsAppIconId } from './osIcons';

export type OsAppCategory =
  | 'Công việc hằng ngày'
  | 'Tài chính và Kinh doanh'
  | 'Nhân sự và Vận hành'
  | 'Hệ thống';

export interface OsAppDefinition {
  id: string;
  title: string;
  subtitle: string;
  iconId: OsAppIconId;
  category: OsAppCategory;
  defaultPath: string;
  /** Path prefixes owned by this app for automatic URL-to-window resolution */
  matchPrefixes: string[];
  /** KIYOVN_MENU_ITEMS ids whose children are mounted as this app's in-window left navigation */
  menuIds: string[];
  /** Custom standalone OS chrome (no generic ERP sidebar inside window) */
  customChrome?: 'files' | 'settings' | 'chat' | 'office' | 'browser';
  showOnDesktop: boolean;
  pinToTaskbar: boolean;
  defaultSize: { width: number; height: number };
  minSize: { width: number; height: number };
  portal: 'admin' | 'employee';
}

export const ADMIN_OS_APPS: OsAppDefinition[] = [
  {
    id: 'dashboard',
    title: 'Bảng điều khiển',
    subtitle: 'Tổng quan chỉ số điều hành doanh nghiệp',
    iconId: 'dashboard',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/dashboard',
    matchPrefixes: ['/admin/dashboard', '/admin/overview', '/dashboard', '/overview'],
    menuIds: [],
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1180, height: 740 },
    minSize: { width: 640, height: 420 },
    portal: 'admin',
  },
  {
    id: 'files',
    title: 'Tệp tin',
    subtitle: 'Trình quản lý tệp và ổ lưu trữ kiểu This PC',
    iconId: 'files',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/files',
    matchPrefixes: ['/admin/files', '/files'],
    menuIds: [],
    customChrome: 'files',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1120, height: 700 },
    minSize: { width: 640, height: 440 },
    portal: 'admin',
  },
  {
    id: 'office',
    title: 'KIYOVN Office',
    subtitle: 'Bộ ứng dụng văn phòng Word, Excel, PowerPoint, PDF và AI',
    iconId: 'office',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/office',
    matchPrefixes: ['/admin/office', '/office'],
    menuIds: [],
    customChrome: 'office',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1220, height: 760 },
    minSize: { width: 720, height: 480 },
    portal: 'admin',
  },
  {
    id: 'word',
    title: 'Word',
    subtitle: 'Soạn thảo văn bản và tài liệu (.docx)',
    iconId: 'word',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/office?mode=word',
    matchPrefixes: ['/admin/office-word'],
    menuIds: [],
    customChrome: 'office',
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1180, height: 750 },
    minSize: { width: 700, height: 460 },
    portal: 'admin',
  },
  {
    id: 'excel',
    title: 'Excel',
    subtitle: 'Bảng tính công thức và phân tích số liệu (.xlsx)',
    iconId: 'excel',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/office?mode=excel',
    matchPrefixes: ['/admin/office-excel'],
    menuIds: [],
    customChrome: 'office',
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1220, height: 750 },
    minSize: { width: 700, height: 460 },
    portal: 'admin',
  },
  {
    id: 'slides',
    title: 'PowerPoint',
    subtitle: 'Thiết kế trang chiếu và thuyết trình (.pptx)',
    iconId: 'slides',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/office?mode=slides',
    matchPrefixes: ['/admin/office-slides'],
    menuIds: [],
    customChrome: 'office',
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1200, height: 740 },
    minSize: { width: 700, height: 460 },
    portal: 'admin',
  },
  {
    id: 'browser',
    title: 'Chrome',
    subtitle: 'Trình duyệt web đa thẻ ngay trên KIYOVN OS',
    iconId: 'browser',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/browser',
    matchPrefixes: ['/admin/browser', '/browser'],
    menuIds: [],
    customChrome: 'browser',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1200, height: 750 },
    minSize: { width: 660, height: 460 },
    portal: 'admin',
  },
  {
    id: 'finance',
    title: 'Tài chính',
    subtitle: 'Tiền, ngân hàng, hóa đơn, thuế và sổ kế toán',
    iconId: 'finance',
    category: 'Tài chính và Kinh doanh',
    defaultPath: '/admin/finance/overview',
    matchPrefixes: ['/admin/finance'],
    menuIds: ['finance'],
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1240, height: 760 },
    minSize: { width: 720, height: 460 },
    portal: 'admin',
  },
  {
    id: 'hr',
    title: 'Nhân sự',
    subtitle: 'Hồ sơ nhân sự, hợp đồng, BHXH và cơ cấu doanh nghiệp',
    iconId: 'hr',
    category: 'Nhân sự và Vận hành',
    defaultPath: '/admin/hr/overview',
    matchPrefixes: ['/admin/hr', '/admin/insurance', '/admin/business'],
    menuIds: ['hr', 'insurance', 'business'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1200, height: 750 },
    minSize: { width: 700, height: 460 },
    portal: 'admin',
  },
  {
    id: 'attendance',
    title: 'Chấm công',
    subtitle: 'Bảng công, ca trực, tăng ca và nghỉ phép',
    iconId: 'attendance',
    category: 'Nhân sự và Vận hành',
    defaultPath: '/admin/attendance/overview',
    matchPrefixes: ['/admin/attendance'],
    menuIds: ['attendance'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1200, height: 740 },
    minSize: { width: 700, height: 440 },
    portal: 'admin',
  },
  {
    id: 'crm',
    title: 'Khách hàng và đối tác',
    subtitle: 'Khách hàng, nhà cung cấp, khuyến mại và hoa hồng',
    iconId: 'crm',
    category: 'Tài chính và Kinh doanh',
    defaultPath: '/admin/crm/overview',
    matchPrefixes: ['/admin/crm'],
    menuIds: ['crm'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1200, height: 740 },
    minSize: { width: 700, height: 440 },
    portal: 'admin',
  },
  {
    id: 'assets',
    title: 'Tài sản',
    subtitle: 'Quản lý tài sản, khấu hao, bảo trì và kiểm kê',
    iconId: 'assets',
    category: 'Tài chính và Kinh doanh',
    defaultPath: '/admin/assets/overview',
    matchPrefixes: ['/admin/assets'],
    menuIds: ['assets'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1180, height: 740 },
    minSize: { width: 700, height: 440 },
    portal: 'admin',
  },
  {
    id: 'plans',
    title: 'Kế hoạch',
    subtitle: 'Nhiệm vụ, mục tiêu OKR và lộ trình triển khai',
    iconId: 'plans',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/plans/list',
    matchPrefixes: ['/admin/plans', '/admin/tasks', '/tasks'],
    menuIds: ['plans'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1160, height: 720 },
    minSize: { width: 680, height: 440 },
    portal: 'admin',
  },
  {
    id: 'workflows',
    title: 'Quy trình',
    subtitle: 'Quy trình phê duyệt và luồng xử lý yêu cầu',
    iconId: 'workflows',
    category: 'Nhân sự và Vận hành',
    defaultPath: '/admin/workflows/overview',
    matchPrefixes: ['/admin/workflows'],
    menuIds: ['workflows'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1160, height: 720 },
    minSize: { width: 680, height: 440 },
    portal: 'admin',
  },
  {
    id: 'operations',
    title: 'Vận hành',
    subtitle: 'Phòng họp, dịch vụ doanh nghiệp và Ticket hỗ trợ',
    iconId: 'operations',
    category: 'Nhân sự và Vận hành',
    defaultPath: '/admin/tickets/list',
    matchPrefixes: ['/admin/tickets', '/admin/meeting-rooms', '/admin/services'],
    menuIds: ['tickets', 'meeting-rooms', 'services'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1160, height: 720 },
    minSize: { width: 680, height: 440 },
    portal: 'admin',
  },
  {
    id: 'documents',
    title: 'Văn bản và Chữ ký số',
    subtitle: 'Tài liệu nội bộ, công văn và ký số điện tử',
    iconId: 'documents',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/documents/overview',
    matchPrefixes: ['/admin/documents', '/admin/digital-signature'],
    menuIds: ['documents', 'digisig'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1160, height: 720 },
    minSize: { width: 680, height: 440 },
    portal: 'admin',
  },
  {
    id: 'chat',
    title: 'Chat',
    subtitle: 'Nhắn tin và trao đổi trực tuyến trên chat.kiyo.vn',
    iconId: 'chat',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/chat',
    matchPrefixes: ['/admin/chat', '/chat'],
    menuIds: [],
    customChrome: 'chat',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1180, height: 740 },
    minSize: { width: 640, height: 460 },
    portal: 'admin',
  },
  {
    id: 'ai',
    title: 'Vico',
    subtitle: 'Trợ lý Vico thao tác trực tiếp trên toàn bộ ERP',
    iconId: 'ai',
    category: 'Công việc hằng ngày',
    defaultPath: '/admin/ai',
    matchPrefixes: ['/admin/ai'],
    menuIds: [],
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1120, height: 730 },
    minSize: { width: 600, height: 460 },
    portal: 'admin',
  },
  {
    id: 'reports',
    title: 'Báo cáo',
    subtitle: 'Hệ thống 46 báo cáo tài chính, thuế và quản trị',
    iconId: 'reports',
    category: 'Tài chính và Kinh doanh',
    defaultPath: '/admin/reports',
    matchPrefixes: ['/admin/reports'],
    menuIds: [],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1200, height: 750 },
    minSize: { width: 680, height: 440 },
    portal: 'admin',
  },
  {
    id: 'admin',
    title: 'Quản trị hệ thống',
    subtitle: 'Người dùng, phân quyền, sao lưu và nhật ký hệ thống',
    iconId: 'admin',
    category: 'Hệ thống',
    defaultPath: '/admin/overview',
    matchPrefixes: [
      '/admin/overview',
      '/admin/system',
      '/admin/admin',
      '/admin/users',
      '/admin/roles',
      '/admin/permissions',
      '/admin/backup',
      '/admin/audit',
      '/admin/trash',
      '/admin/usage',
      '/admin/sessions',
      '/admin/drop-menu',
    ],
    menuIds: ['admin'],
    showOnDesktop: false,
    pinToTaskbar: false,
    defaultSize: { width: 1160, height: 720 },
    minSize: { width: 680, height: 440 },
    portal: 'admin',
  },
  {
    id: 'notifications',
    title: 'Thông báo',
    subtitle: 'Trung tâm thông báo và quản lý thông báo hệ thống',
    iconId: 'notifications',
    category: 'Hệ thống',
    defaultPath: '/admin/notifications',
    matchPrefixes: ['/admin/notifications'],
    menuIds: ['notifications'],
    showOnDesktop: false,
    pinToTaskbar: false,
    defaultSize: { width: 1020, height: 660 },
    minSize: { width: 600, height: 420 },
    portal: 'admin',
  },
  {
    id: 'settings',
    title: 'Cài đặt',
    subtitle: 'Hình nền, giao diện OS, tài khoản, bảo mật và hệ thống',
    iconId: 'settings',
    category: 'Hệ thống',
    defaultPath: '/admin/settings/appearance',
    matchPrefixes: ['/admin/settings', '/settings'],
    menuIds: [],
    customChrome: 'settings',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1080, height: 700 },
    minSize: { width: 640, height: 460 },
    portal: 'admin',
  },
];

export const EMPLOYEE_OS_APPS: OsAppDefinition[] = [
  {
    id: 'emp-home',
    title: 'Trang chủ',
    subtitle: 'Hồ sơ và bảng tin nhân viên',
    iconId: 'emp-home',
    category: 'Công việc hằng ngày',
    defaultPath: '/employee/home',
    matchPrefixes: ['/employee/home', '/employee/profile'],
    menuIds: [],
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1120, height: 720 },
    minSize: { width: 620, height: 440 },
    portal: 'employee',
  },
  {
    id: 'emp-files',
    title: 'Tệp tin',
    subtitle: 'Thư mục và tài liệu cá nhân kiểu This PC',
    iconId: 'files',
    category: 'Công việc hằng ngày',
    defaultPath: '/employee/files',
    matchPrefixes: ['/employee/files'],
    menuIds: [],
    customChrome: 'files',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1080, height: 680 },
    minSize: { width: 620, height: 440 },
    portal: 'employee',
  },
  {
    id: 'emp-office',
    title: 'KIYOVN Office',
    subtitle: 'Word, Excel, PowerPoint, PDF và AI tài liệu',
    iconId: 'office',
    category: 'Công việc hằng ngày',
    defaultPath: '/employee/office',
    matchPrefixes: ['/employee/office'],
    menuIds: [],
    customChrome: 'office',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1180, height: 740 },
    minSize: { width: 700, height: 460 },
    portal: 'employee',
  },
  {
    id: 'emp-browser',
    title: 'Chrome',
    subtitle: 'Trình duyệt web đa thẻ ngay trên KIYOVN OS',
    iconId: 'browser',
    category: 'Công việc hằng ngày',
    defaultPath: '/employee/browser',
    matchPrefixes: ['/employee/browser'],
    menuIds: [],
    customChrome: 'browser',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1160, height: 740 },
    minSize: { width: 640, height: 460 },
    portal: 'employee',
  },
  {
    id: 'emp-tasks',
    title: 'Nhiệm vụ',
    subtitle: 'Công việc được giao và tiến độ',
    iconId: 'plans',
    category: 'Công việc hằng ngày',
    defaultPath: '/employee/tasks',
    matchPrefixes: ['/employee/tasks'],
    menuIds: [],
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1120, height: 700 },
    minSize: { width: 620, height: 420 },
    portal: 'employee',
  },
  {
    id: 'emp-attendance',
    title: 'Chấm công và Phép',
    subtitle: 'Bảng công, nghỉ phép và làm thêm giờ',
    iconId: 'attendance',
    category: 'Nhân sự và Vận hành',
    defaultPath: '/employee/timesheet',
    matchPrefixes: ['/employee/timesheet', '/employee/leaves', '/employee/overtime'],
    menuIds: ['emp-timesheet', 'emp-leaves', 'emp-overtime'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1120, height: 700 },
    minSize: { width: 640, height: 440 },
    portal: 'employee',
  },
  {
    id: 'emp-payslip',
    title: 'Lương và cổ phần',
    subtitle: 'Phiếu lương, hợp đồng và đề nghị cổ phần',
    iconId: 'emp-payslip',
    category: 'Tài chính và Kinh doanh',
    defaultPath: '/employee/payslip',
    matchPrefixes: ['/employee/payslip', '/employee/contracts', '/employee/equity'],
    menuIds: ['emp-payslip', 'emp-contracts', 'emp-equity'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1080, height: 680 },
    minSize: { width: 620, height: 420 },
    portal: 'employee',
  },
  {
    id: 'emp-requests',
    title: 'Yêu cầu và Kiến nghị',
    subtitle: 'Gửi kiến nghị và phê duyệt quy trình',
    iconId: 'workflows',
    category: 'Nhân sự và Vận hành',
    defaultPath: '/employee/workflows/requests',
    matchPrefixes: ['/employee/workflows/requests', '/employee/proposals'],
    menuIds: ['emp-workflow-requests', 'emp-proposals'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1080, height: 680 },
    minSize: { width: 620, height: 420 },
    portal: 'employee',
  },
  {
    id: 'emp-assets',
    title: 'Tài sản được giao',
    subtitle: 'Thiết bị đang sử dụng và nhiệm vụ tài sản',
    iconId: 'assets',
    category: 'Nhân sự và Vận hành',
    defaultPath: '/employee/assets',
    matchPrefixes: ['/employee/assets'],
    menuIds: ['emp-assets', 'emp-asset-tasks'],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1080, height: 680 },
    minSize: { width: 620, height: 420 },
    portal: 'employee',
  },
  {
    id: 'emp-digisig',
    title: 'Chữ ký số',
    subtitle: 'Chứng thư và ký số cá nhân',
    iconId: 'digisig',
    category: 'Công việc hằng ngày',
    defaultPath: '/employee/digital-signature',
    matchPrefixes: ['/employee/digital-signature'],
    menuIds: [],
    showOnDesktop: true,
    pinToTaskbar: false,
    defaultSize: { width: 1040, height: 680 },
    minSize: { width: 600, height: 420 },
    portal: 'employee',
  },
  {
    id: 'emp-chat',
    title: 'Tin nhắn',
    subtitle: 'Chat KIYO',
    iconId: 'chat',
    category: 'Công việc hằng ngày',
    defaultPath: '/employee/chat',
    matchPrefixes: ['/employee/chat'],
    menuIds: [],
    customChrome: 'chat',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1180, height: 740 },
    minSize: { width: 640, height: 460 },
    portal: 'employee',
  },
  {
    id: 'emp-notifications',
    title: 'Thông báo',
    subtitle: 'Thông báo cá nhân và công ty',
    iconId: 'notifications',
    category: 'Hệ thống',
    defaultPath: '/employee/notifications',
    matchPrefixes: ['/employee/notifications'],
    menuIds: [],
    showOnDesktop: false,
    pinToTaskbar: false,
    defaultSize: { width: 960, height: 640 },
    minSize: { width: 580, height: 400 },
    portal: 'employee',
  },
  {
    id: 'emp-settings',
    title: 'Cài đặt',
    subtitle: 'Hình nền, giao diện OS, tài khoản và bảo mật',
    iconId: 'settings',
    category: 'Hệ thống',
    defaultPath: '/employee/settings/appearance',
    matchPrefixes: ['/employee/settings'],
    menuIds: [],
    customChrome: 'settings',
    showOnDesktop: true,
    pinToTaskbar: true,
    defaultSize: { width: 1040, height: 680 },
    minSize: { width: 620, height: 440 },
    portal: 'employee',
  },
];

export function getAvailableOsApps(
  isEmployeePortal: boolean,
  delegatedPermissions?: Record<string, any> | null,
): OsAppDefinition[] {
  if (!isEmployeePortal) {
    return ADMIN_OS_APPS;
  }
  const base = [...EMPLOYEE_OS_APPS];
  const delegated = delegatedMenuItems(KIYOVN_MENU_ITEMS, delegatedPermissions);
  if (delegated.length > 0) {
    for (const adminApp of ADMIN_OS_APPS) {
      if (adminApp.id === 'settings' || adminApp.id === 'notifications' || adminApp.id === 'files') continue;
      const allowed = adminApp.matchPrefixes.some((prefix) =>
        canOpenAdminPath(delegatedPermissions, prefix.startsWith('/admin') ? prefix : `/admin${prefix}`),
      );
      if (allowed && !base.some((b) => b.id === adminApp.id)) {
        base.push({
          ...adminApp,
          showOnDesktop: true,
        });
      }
    }
  }
  return base;
}

export function findOsAppForPath(
  pathname: string,
  apps: OsAppDefinition[],
): OsAppDefinition | null {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  let best: OsAppDefinition | null = null;
  let bestLen = -1;
  for (const app of apps) {
    for (const prefix of app.matchPrefixes) {
      if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
        if (prefix.length > bestLen) {
          best = app;
          bestLen = prefix.length;
        }
      }
    }
  }
  return best;
}

export function getAppSidebarMenuItems(
  app: OsAppDefinition,
  isEmployeePortal: boolean,
  delegatedPermissions?: Record<string, any> | null,
): MenuItem[] {
  if (!app.menuIds.length) return [];
  const source = app.portal === 'employee'
    ? EMPLOYEE_PORTAL_MENU_ITEMS
    : isEmployeePortal
      ? delegatedMenuItems(KIYOVN_MENU_ITEMS, delegatedPermissions)
      : KIYOVN_MENU_ITEMS;

  const picked = app.menuIds
    .map((id) => source.find((item) => item.id === id))
    .filter((item): item is MenuItem => Boolean(item));

  if (picked.length === 1 && picked[0].children?.length) {
    return picked[0].children;
  }
  return picked;
}

export interface FlattenedOsSearchEntry {
  key: string;
  title: string;
  breadcrumb: string;
  path: string;
  appId: string;
  iconId: OsAppIconId;
}

export function buildOsSearchIndex(
  apps: OsAppDefinition[],
  isEmployeePortal: boolean,
  delegatedPermissions?: Record<string, any> | null,
): FlattenedOsSearchEntry[] {
  const results: FlattenedOsSearchEntry[] = [];
  const seen = new Set<string>();

  for (const app of apps) {
    seen.add(app.defaultPath);
    results.push({
      key: `app:${app.id}`,
      title: app.title,
      breadcrumb: app.subtitle,
      path: app.defaultPath,
      appId: app.id,
      iconId: app.iconId,
    });

    const walk = (items: MenuItem[], trail: string[]) => {
      for (const item of items) {
        const nextTrail = [...trail, item.title];
        if (item.path && !seen.has(item.path)) {
          seen.add(item.path);
          const v2Crumb = getNavigationV2Breadcrumb(item.path);
          results.push({
            key: `route:${item.id}:${item.path}`,
            title: item.title,
            breadcrumb: v2Crumb || nextTrail.slice(0, -1).join(' / ') || app.title,
            path: item.path,
            appId: app.id,
            iconId: app.iconId,
          });
        }
        if (item.children?.length) {
          walk(item.children, nextTrail);
        }
      }
    };

    const sidebarItems = getAppSidebarMenuItems(app, isEmployeePortal, delegatedPermissions);
    if (sidebarItems.length) {
      walk(sidebarItems, [app.title]);
    }
  }
  return results;
}
