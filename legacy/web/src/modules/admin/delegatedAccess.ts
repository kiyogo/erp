import type { MenuItem } from '../../types/menu';

export type RoleAction = 'read' | 'create' | 'edit' | 'delete';
export type FinanceGranularAction =
  | 'approve'
  | 'pay'
  | 'post'
  | 'reverse'
  | 'closePeriod'
  | 'reopenPeriod'
  | 'issueInvoice'
  | 'fileTax';
export type AnyRoleAction = RoleAction | FinanceGranularAction;
export type RolePermissions = Record<string, Partial<Record<AnyRoleAction, boolean>>>;

export const ROLE_ACTIONS: Array<{ key: RoleAction; label: string }> = [
  { key: 'read', label: 'Xem' },
  { key: 'create', label: 'Thêm mới' },
  { key: 'edit', label: 'Sửa và duyệt' },
  { key: 'delete', label: 'Xóa' },
];

export const FINANCE_GRANULAR_ACTIONS: Array<{ key: FinanceGranularAction; label: string }> = [
  { key: 'approve', label: 'Duyệt chứng từ' },
  { key: 'pay', label: 'Thanh toán và chi trả' },
  { key: 'post', label: 'Ghi sổ cái' },
  { key: 'reverse', label: 'Bỏ ghi sổ và đảo bút toán' },
  { key: 'closePeriod', label: 'Khóa sổ kỳ kế toán' },
  { key: 'reopenPeriod', label: 'Mở khóa kỳ kế toán' },
  { key: 'issueInvoice', label: 'Phát hành hóa đơn điện tử' },
  { key: 'fileTax', label: 'Kê khai và nộp thuế' },
];

// Khớp với quy tắc ở máy chủ (legacy/api/index.mjs): mỗi tiền tố trang quản trị thuộc đúng một module có thể ủy quyền.
const ADMIN_PATH_MODULES: Array<[string, RegExp]> = [
  ['hr', /^\/admin\/hr(\/|$)/],
  ['insurance', /^\/admin\/insurance(\/|$)/],
  ['attendance', /^\/admin\/attendance(\/|$)/],
  ['crm', /^\/admin\/crm(\/|$)/],
  ['finance', /^\/admin\/finance(\/|$)/],
  ['assets', /^\/admin\/assets(\/|$)/],
  ['workflows', /^\/admin\/workflows(\/|$)/],
  ['documents', /^\/admin\/documents(\/|$)/],
  ['tickets', /^\/admin\/tickets(\/|$)/],
  ['plans', /^\/admin\/(tasks|plans)(\/|$)/],
  ['reports', /^\/admin\/reports(\/|$)/],
  ['business', /^\/admin\/business(\/|$)/],
];

export const moduleForAdminPath = (pathname: string | undefined): string | null =>
  (pathname && ADMIN_PATH_MODULES.find(([, pattern]) => pattern.test(pathname))?.[0]) || null;

export const canOpenAdminPath = (permissions: RolePermissions | null | undefined, pathname: string | undefined): boolean => {
  const module = moduleForAdminPath(pathname);
  return Boolean(module && permissions?.[module]?.read);
};

export const hasDelegatedAccess = (permissions: RolePermissions | null | undefined): boolean =>
  Object.values(permissions || {}).some((actions) => actions?.read === true);

/** Các mục menu quản trị mà tài khoản được xem; mục con ngoài phạm vi được lược bỏ. */
export const delegatedMenuItems = (items: MenuItem[], permissions: RolePermissions | null | undefined): MenuItem[] =>
  items
    .filter((item) => canOpenAdminPath(permissions, item.path))
    .map((item) => (item.children ? { ...item, children: item.children.filter((child) => canOpenAdminPath(permissions, child.path)) } : item));

/** Làm sạch dữ liệu quyền từ máy chủ: giữ quyền cơ bản và các quyền chi tiết tài chính hợp lệ. */
export const normalizeRolePermissions = (value: unknown): RolePermissions | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result: RolePermissions = {};
  const allowedKeys: AnyRoleAction[] = [...ROLE_ACTIONS.map(({ key }) => key), ...FINANCE_GRANULAR_ACTIONS.map(({ key }) => key)];
  for (const [module, actions] of Object.entries(value as Record<string, unknown>)) {
    if (!actions || typeof actions !== 'object') continue;
    const row: Partial<Record<AnyRoleAction, boolean>> = {};
    for (const key of ROLE_ACTIONS.map((item) => item.key)) {
      row[key] = (actions as Record<string, unknown>)[key] === true;
    }
    if (module === 'finance') {
      for (const { key } of FINANCE_GRANULAR_ACTIONS) {
        if (typeof (actions as Record<string, unknown>)[key] === 'boolean') {
          row[key] = (actions as Record<string, unknown>)[key] === true;
        }
      }
    }
    if (allowedKeys.some((key) => row[key] === true)) result[module] = row;
  }
  return result;
};

/** Chèn các mục được ủy quyền trước nhóm Cài đặt của cổng nhân viên, hoặc cuối menu nếu không có nhóm đó. */
export const insertDelegatedMenu = (employeeItems: MenuItem[], delegated: MenuItem[]): MenuItem[] => {
  if (!delegated.length) return employeeItems;
  const index = employeeItems.findIndex((item) => item.id === 'emp-settings');
  return index < 0 ? [...employeeItems, ...delegated] : [...employeeItems.slice(0, index), ...delegated, ...employeeItems.slice(index)];
};
