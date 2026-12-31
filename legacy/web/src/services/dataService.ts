// ============================================================
// KIYOVN Enterprise - Real Database Data Service
// Single Source of Truth connected 100% to Real Backend & SQLite
// ============================================================

import {
  collectionsApi,
  documentNotesApi,
  attendanceApi,
  employeesApi,
  contractsApi,
  tasksApi,
  employeeProposalsApi,
  financeCashApi,
  financeBankAccountsApi,
  financeDocumentsApi,
  notificationsApi,
  auditLogsApi,
  crmContactsApi,
  type EnterpriseEmployee,
  type ContractPayload,
  type EmployeeProposal,
  type FinanceCashTransaction,
  type FinanceBankAccount,
  type ApiNotification,
  type CrmContact,
  type CrmContactType,
} from '../api/endpoints';

export interface OrgUnit {
  id?: string;
  key: string;
  code: string;
  name: string;
  manager: string;
  headcount: number;
  location: string;
  status: 'Đang hoạt động' | 'Tạm ngưng';
}

export interface Employee {
  id?: string;
  key: string;
  code: string;
  name: string;
  email: string;
  phone: string;
  department: string;
  position: string;
  status: 'Chính thức' | 'Thử việc' | 'Đã nghỉ việc';
  joinDate: string;
  salaryBase: number;
  avatar?: string;
  identityNumber?: string;
  bankAccount?: string;
  bankName?: string;
}

export interface LaborContract {
  id?: string;
  key: string;
  code: string;
  employeeName: string;
  type: 'Không thời hạn' | 'Có thời hạn 1 năm' | 'Có thời hạn 3 năm' | 'Thử việc' | string;
  startDate: string;
  endDate: string;
  salary: number;
  status: 'Còn hiệu lực' | 'Sắp hết hạn' | 'Đã hết hạn' | string;
}

export type ContractTemplatePartyType = 'organization' | 'individual' | 'employee';
export type ContractTemplateCustomFieldType = 'text' | 'number' | 'date' | 'select';

export interface ContractTemplateCustomField {
  key: string;
  label: string;
  type: ContractTemplateCustomFieldType;
  placeholder?: string;
  options?: string[];
  required?: boolean;
}

export interface ContractTemplate {
  id: string;
  name: string;
  category: string;
  partyType: ContractTemplatePartyType;
  fieldKeys: string[];
  customFields?: ContractTemplateCustomField[];
  content: string;
  isActive: boolean;
  isSystem?: boolean;
  updatedAt: string;
}

export const CONTRACT_TEMPLATE_FIELD_OPTIONS = [
  { key: 'department', label: 'Phòng ban / Đơn vị phụ trách' },
  { key: 'position', label: 'Vị trí / vai trò hợp tác' },
  { key: 'contractValue', label: 'Tổng giá trị hợp đồng' },
  { key: 'salary', label: 'Mức lương / Thù lao định kỳ' },
  { key: 'allowance', label: 'Phụ cấp trách nhiệm' },
  { key: 'stockSharesPercent', label: 'Tỷ lệ cổ phần thưởng ESOP' },
  { key: 'startDate', label: 'Ngày bắt đầu hiệu lực' },
  { key: 'endDate', label: 'Ngày hết hạn' },
  { key: 'paymentMethod', label: 'Hình thức chi trả' },
  { key: 'workLocation', label: 'Địa điểm thực hiện / làm việc' },
  { key: 'status', label: 'Trạng thái hợp đồng' },
] as const;

export const CONTRACT_TEMPLATE_DEFAULT_FIELDS: ContractTemplateCustomField[] = [
  { key: 'department', label: 'Phòng ban / Đơn vị phụ trách', type: 'text', required: true },
  { key: 'position', label: 'Vị trí / vai trò hợp tác', type: 'text', required: true },
  { key: 'contractValue', label: 'Tổng giá trị hợp đồng (VNĐ)', type: 'number', placeholder: '1200000000' },
  { key: 'salary', label: 'Mức lương / Thù lao định kỳ (VNĐ)', type: 'number', placeholder: '48000000' },
  { key: 'allowance', label: 'Phụ cấp trách nhiệm (VNĐ)', type: 'number', placeholder: '5000000' },
  { key: 'stockSharesPercent', label: 'Tỷ lệ cổ phần thưởng ESOP', type: 'text', placeholder: '2.5% Tổng cổ phần phát hành' },
  { key: 'startDate', label: 'Ngày bắt đầu hiệu lực', type: 'date', required: true },
  { key: 'endDate', label: 'Ngày hết hạn', type: 'text', placeholder: 'Không thời hạn hoặc 2028-12-31', required: true },
  { key: 'paymentMethod', label: 'Hình thức chi trả', type: 'select', options: ['Chuyển khoản ngân hàng', 'Tiền mặt'] },
  { key: 'workLocation', label: 'Địa điểm thực hiện / làm việc', type: 'text' },
  { key: 'status', label: 'Trạng thái hợp đồng', type: 'select', options: ['Chờ duyệt', 'Còn hiệu lực', 'Chờ ký', 'Dự thảo', 'Đã hết hạn'], required: true },
];

export const CONTRACT_TEMPLATE_CATEGORY_OPTIONS = [
  { value: 'partner', label: 'Hợp tác đối tác B2B' },
  { value: 'service', label: 'Cung cấp dịch vụ' },
  { value: 'nda', label: 'Thỏa thuận bảo mật' },
  { value: 'consultant', label: 'Chuyên gia cố vấn' },
  { value: 'equity', label: 'Cổ phần & ESOP' },
  { value: 'labor', label: 'Lao động nội bộ' },
  { value: 'custom', label: 'Hợp đồng tùy chỉnh khác' },
] as const;

export interface Proposal {
  id?: string;
  key: string;
  code: string;
  employeeName: string;
  title: string;
  type: string;
  date: string;
  status: 'Chờ duyệt' | 'Đã duyệt' | 'Từ chối' | string;
  approver: string;
  content: string;
}

export interface CashTransaction {
  id?: string;
  key: string;
  code: string;
  type: 'Thu' | 'Chi';
  category: string;
  amount: number;
  date: string;
  recipientOrPayer: string;
  account: string;
  status: 'Đã hoàn thành' | 'Chờ duyệt' | 'Đã hủy' | string;
  note: string;
}

const DEFAULT_POSITION_OPTIONS: DropdownOptionItem[] = [
  { id: 'pos-general-director', name: 'Tổng Giám Đốc', code: '', color: '#009688', order: 1, description: 'Điều hành cao nhất trong doanh nghiệp.', isActive: true },
  { id: 'pos-deputy-general-director', name: 'Phó Tổng Giám Đốc', code: '', color: '#2563EB', order: 2, description: 'Phụ trách điều hành theo mảng được phân công.', isActive: true },
  { id: 'pos-system-admin', name: 'Tổng Quản Trị Hệ Thống', code: '', color: '#7C3AED', order: 3, description: 'Quản trị hệ thống, phân quyền và vận hành nền tảng.', isActive: true },
  { id: 'pos-department-head', name: 'Trưởng Phòng', code: '', color: '#16A34A', order: 4, description: 'Quản lý hoạt động và nhân sự của phòng ban.', isActive: true },
  { id: 'pos-deputy-department-head', name: 'Phó Trưởng Phòng', code: '', color: '#D97706', order: 5, description: 'Hỗ trợ trưởng phòng trong vận hành chuyên môn.', isActive: true },
  { id: 'pos-team-lead', name: 'Trưởng Nhóm', code: '', color: '#EA580C', order: 6, description: 'Điều phối nhóm và theo dõi tiến độ công việc.', isActive: true },
  { id: 'pos-software-engineer', name: 'Kỹ sư Phần mềm', code: '', color: '#009688', order: 7, description: 'Phát triển, bảo trì và tối ưu hệ thống phần mềm.', isActive: true },
  { id: 'pos-accountant', name: 'Kế Toán', code: '', color: '#475569', order: 8, description: 'Thực hiện nghiệp vụ tài chính, kế toán.', isActive: true },
  { id: 'pos-hr-specialist', name: 'Chuyên viên Nhân sự', code: '', color: '#DB2777', order: 9, description: 'Phụ trách hồ sơ, tuyển dụng và chính sách nhân sự.', isActive: true },
  { id: 'pos-staff', name: 'Nhân viên', code: '', color: '#64748B', order: 10, description: 'Thực hiện công việc chuyên môn theo phân công.', isActive: true },
];

const DEFAULT_WORK_STATUS_OPTIONS: DropdownOptionItem[] = [
  { id: 'ws-official', name: 'Chính thức', code: 'OFFICIAL', color: '#16A34A', order: 1, description: 'Nhân sự đã ký hợp đồng lao động chính thức.', isActive: true },
  { id: 'ws-probation', name: 'Thử việc', code: 'PROBATION', color: '#D97706', order: 2, description: 'Nhân sự đang trong giai đoạn thử việc hoặc đào tạo.', isActive: true },
  { id: 'ws-retired', name: 'Đã nghỉ việc', code: 'RETIRED', color: '#DC2626', order: 3, description: 'Nhân sự đã chấm dứt hợp đồng lao động.', isActive: true },
  { id: 'ws-maternity', name: 'Nghỉ thai sản', code: 'MATERNITY', color: '#7C3AED', order: 4, description: 'Nhân sự đang trong chế độ thai sản theo quy định.', isActive: true },
  { id: 'ws-suspended', name: 'Tạm hoãn', code: 'SUSPENDED', color: '#64748B', order: 5, description: 'Tạm hoãn thực hiện hợp đồng lao động.', isActive: true },
];

const DEFAULT_CONTRACT_TYPE_OPTIONS: DropdownOptionItem[] = [
  { id: 'ct-indefinite', name: 'Không thời hạn', code: 'INDEFINITE', color: '#009688', order: 1, description: 'Hợp đồng lao động không xác định thời hạn.', isActive: true },
  { id: 'ct-term-1y', name: 'Có thời hạn 1 năm', code: 'TERM_1Y', color: '#2563EB', order: 2, description: 'Hợp đồng lao động thời hạn 12 tháng.', isActive: true },
  { id: 'ct-term-3y', name: 'Có thời hạn 3 năm', code: 'TERM_3Y', color: '#7C3AED', order: 3, description: 'Hợp đồng lao động thời hạn 36 tháng.', isActive: true },
  { id: 'ct-probation', name: 'Thử việc', code: 'PROBATION', color: '#D97706', order: 4, description: 'Hợp đồng thử việc từ 1 đến 2 tháng.', isActive: true },
  { id: 'ct-expert', name: 'Chuyên gia & Cố vấn', code: 'EXPERT', color: '#EA580C', order: 5, description: 'Hợp đồng hợp tác chuyên gia hoặc cố vấn cấp cao.', isActive: true },
  { id: 'ct-service', name: 'Cung cấp dịch vụ', code: 'SERVICE', color: '#475569', order: 6, description: 'Hợp đồng cộng tác viên hoặc cung ứng dịch vụ B2B.', isActive: true },
];

const DEFAULT_LEAVE_TYPE_OPTIONS: DropdownOptionItem[] = [
  { id: 'lt-annual', name: 'Nghỉ phép năm', code: 'ANNUAL', color: '#009688', order: 1, description: 'Nghỉ phép năm hưởng nguyên lương theo luật định.', isActive: true },
  { id: 'lt-unpaid', name: 'Nghỉ không lương', code: 'UNPAID', color: '#64748B', order: 2, description: 'Nghỉ việc riêng không hưởng lương theo thỏa thuận.', isActive: true },
  { id: 'lt-sick', name: 'Nghỉ ốm đau', code: 'SICK', color: '#EA580C', order: 3, description: 'Nghỉ điều trị ốm đau có xác nhận của cơ sở y tế.', isActive: true },
  { id: 'lt-maternity', name: 'Nghỉ thai sản', code: 'MATERNITY', color: '#7C3AED', order: 4, description: 'Nghỉ sinh con hoặc chăm sóc con nhỏ.', isActive: true },
  { id: 'lt-special', name: 'Nghỉ chế độ / Việc riêng', code: 'SPECIAL', color: '#2563EB', order: 5, description: 'Nghỉ kết hôn, ma chay hưởng nguyên lương.', isActive: true },
];

const DEFAULT_ACADEMIC_LEVEL_OPTIONS: DropdownOptionItem[] = [
  { id: 'al-phd', name: 'Tiến sĩ', code: 'PHD', color: '#7C3AED', order: 1, description: 'Học vị Tiến sĩ.', isActive: true },
  { id: 'al-master', name: 'Thạc sĩ', code: 'MASTER', color: '#2563EB', order: 2, description: 'Học vị Thạc sĩ.', isActive: true },
  { id: 'al-bachelor', name: 'Đại học', code: 'BACHELOR', color: '#009688', order: 3, description: 'Tốt nghiệp Đại học chính quy.', isActive: true },
  { id: 'al-college', name: 'Cao đẳng', code: 'COLLEGE', color: '#16A34A', order: 4, description: 'Tốt nghiệp Cao đẳng chuyên nghiệp.', isActive: true },
  { id: 'al-vocational', name: 'Trung cấp', code: 'VOCATIONAL', color: '#D97706', order: 5, description: 'Tốt nghiệp Trung cấp nghề.', isActive: true },
  { id: 'al-highschool', name: 'Phổ thông trung học', code: 'HIGH_SCHOOL', color: '#64748B', order: 6, description: 'Tốt nghiệp THPT.', isActive: true },
];

const DEFAULT_JOB_RANK_OPTIONS: DropdownOptionItem[] = [
  { id: 'jr-rank1', name: 'Cấp 1 - Ban Điều Hành', code: 'RANK_1', color: '#009688', order: 1, description: 'Cấp bậc Ban Giám Đốc và Hội đồng Quản trị.', isActive: true },
  { id: 'jr-rank2', name: 'Cấp 2 - Quản lý Cấp cao', code: 'RANK_2', color: '#2563EB', order: 2, description: 'Giám đốc khối, Trưởng phòng ban chiến lược.', isActive: true },
  { id: 'jr-rank3', name: 'Cấp 3 - Quản lý Cấp trung', code: 'RANK_3', color: '#7C3AED', order: 3, description: 'Phó phòng, Trưởng nhóm chuyên môn.', isActive: true },
  { id: 'jr-rank4', name: 'Cấp 4 - Chuyên viên / Kỹ sư', code: 'RANK_4', color: '#16A34A', order: 4, description: 'Chuyên viên, kỹ sư chuyên môn cao.', isActive: true },
  { id: 'jr-rank5', name: 'Cấp 5 - Nhân viên', code: 'RANK_5', color: '#64748B', order: 5, description: 'Nhân viên thực thi nghiệp vụ.', isActive: true },
];

const DEFAULT_ASSET_CATEGORY_OPTIONS: DropdownOptionItem[] = [
  { id: 'ac-it', name: 'Máy tính & Thiết bị CNTT', code: 'IT_EQUIP', color: '#009688', order: 1, description: 'Laptop, PC, màn hình, máy chủ, linh kiện phần cứng.', isActive: true },
  { id: 'ac-office', name: 'Thiết bị văn phòng', code: 'OFFICE_EQUIP', color: '#2563EB', order: 2, description: 'Máy in, máy scan, máy chiếu, bảng thông minh.', isActive: true },
  { id: 'ac-furniture', name: 'Bàn ghế & Nội thất', code: 'FURNITURE', color: '#D97706', order: 3, description: 'Bàn làm việc, ghế công thái học, tủ tài liệu.', isActive: true },
  { id: 'ac-vehicle', name: 'Phương tiện đi lại', code: 'VEHICLE', color: '#7C3AED', order: 4, description: 'Xe ô tô công tác, xe đưa đón nhân sự.', isActive: true },
  { id: 'ac-machinery', name: 'Máy móc chuyên dụng', code: 'MACHINERY', color: '#475569', order: 5, description: 'Thiết bị đo kiểm, máy công nghiệp chuyên dụng.', isActive: true },
];

export interface BankAccount {
  id?: string;
  key: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  branch: string;
  balance: number;
  status: string;
}

export interface PayrollRecord {
  key: string;
  employeeCode: string;
  employeeName: string;
  department: string;
  baseSalary: number;
  workDays: number;
  allowance: number;
  bonus: number;
  overtimePay?: number;
  exemptIncome?: number;
  /** Lương đóng bảo hiểm (lương hợp đồng); khác lương cơ bản khi tính theo ngày công. Phiếu cũ không có trường này. */
  insuranceSalary?: number;
  /** Bảo hiểm bắt buộc đã tính theo trần đóng khi hệ thống tạo phiếu; phiếu nhập tay không có. */
  employeeSocial?: number;
  employeeHealth?: number;
  employeeUnemployment?: number;
  employerSocial?: number;
  employerHealth?: number;
  employerUnemployment?: number;
  insuranceDeduction: number;
  taxDeduction: number;
  netSalary: number;
  month: string;
  status: 'Đã chi trả' | 'Chưa chi trả' | 'Chờ duyệt' | string;
}

export interface LeaveRequest {
  key: string;
  code: string;
  employeeName: string;
  department: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  daysCount: number;
  reason: string;
  status: 'Chờ duyệt' | 'Đã duyệt' | 'Từ chối' | string;
}

export interface AppNotification {
  id?: string;
  key?: string;
  title: string;
  message: string;
  type: string;
  link?: string;
  read?: boolean;
  unread?: boolean;
  time?: string;
  createdAt?: string;
}

export interface EmployeeProfileUpdateRequest {
  id: string;
  employeeId: string;
  employeeCode?: string;
  employeeName?: string;
  type: 'reset_setup' | 'update_request';
  sections: string[];
  note: string;
  deadline?: string;
  hrSender?: string;
  createdAt: string;
  status: 'pending' | 'completed';
}

export interface AssetRecord {
  key: string;
  code: string;
  name: string;
  category: string;
  assignedTo: string;
  department: string;
  purchaseDate: string;
  value: number;
  status: string;
}

export interface WorkflowItem {
  key: string;
  code: string;
  title: string;
  requester: string;
  department: string;
  step: string;
  currentApprover: string;
  submittedDate: string;
  status: 'Đang xử lý' | 'Đã phê duyệt' | 'Bị từ chối' | string;
}

export interface MeetingRoom {
  key: string;
  name: string;
  location: string;
  capacity: number;
  equipment: string[];
  status: 'Trống' | 'Đang sử dụng' | 'Bảo trì' | string;
  createdBy?: string;
  createdById?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedById?: string;
  updatedAt?: string;
  history?: Array<{ action: string; actor: string; actorId: string; at: string }>;
}

export interface RoomBooking {
  key: string;
  roomKey?: string;
  roomLocation?: string;
  roomCapacity?: number;
  roomName: string;
  meetingTitle: string;
  booker: string;
  bookerId?: string;
  date: string;
  timeSlot: string;
  participantsCount: number;
  status: 'Đã xác nhận' | 'Đã hủy' | string;
  createdAt?: string;
  canceledBy?: string;
  canceledById?: string;
  canceledAt?: string;
  history?: Array<{ action: string; actor: string; actorId: string; at: string }>;
}

export interface HelpdeskTicket {
  key: string;
  code: string;
  title: string;
  description?: string;
  requester: string;
  requesterId?: string;
  department: string;
  priority: 'Khẩn cấp' | 'Cao' | 'Trung bình' | 'Thấp' | string;
  status: 'Mới tạo' | 'Đang xử lý' | 'Đã hoàn thành' | string;
  createdDate: string;
  createdBy?: string;
  createdById?: string;
  acceptedAt?: string;
  resolvedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  updatedById?: string;
  history?: Array<{ action: string; actor: string; actorId: string; at: string }>;
}

export interface PlanItem {
  key: string;
  code: string;
  title: string;
  manager: string;
  department: string;
  startDate: string;
  endDate: string;
  progress: number;
  status: 'Đúng hạn' | 'Có rủi ro' | 'Hoàn thành' | string;
}

export interface AuditLog {
  key: string;
  timestamp: string;
  user: string;
  action: string;
  module: string;
  detail: string;
}

// In-Memory store initialized dynamically from API
interface DataStore {
  orgUnits: OrgUnit[];
  employees: Employee[];
  contracts: LaborContract[];
  proposals: Proposal[];
  cashTransactions: CashTransaction[];
  bankAccounts: BankAccount[];
  payroll: PayrollRecord[];
  leaveRequests: LeaveRequest[];
  assets: AssetRecord[];
  meetingRooms: MeetingRoom[];
  roomBookings: RoomBooking[];
  workflows: WorkflowItem[];
  tickets: HelpdeskTicket[];
  plans: PlanItem[];
  auditLogs: AuditLog[];
  notifications: AppNotification[];
}

const createEmptyDataStore = (): DataStore => ({
  orgUnits: [],
  employees: [],
  contracts: [],
  proposals: [],
  cashTransactions: [],
  bankAccounts: [],
  payroll: [],
  leaveRequests: [],
  assets: [],
  meetingRooms: [],
  roomBookings: [],
  workflows: [],
  tickets: [],
  plans: [],
  auditLogs: [],
  notifications: [],
});

const CACHE_PREFIX = 'kiyovn_cache_';
const DATASTORE_PREFIX = 'kiyovn_datastore_cache';
const LEGACY_DATASTORE_KEY = 'kiyovn_datastore_cache';
const EXTRA_SENSITIVE_LOCAL_PREFIXES = ['ekyc_token_', 'ekyc_verified_', 'emp_note_', '2fa_', 'kiyovn_2sv_', 'kiyovn.chat.'];
const EXTRA_SENSITIVE_LOCAL_KEYS = ['employee_ekyc_verified', 'employee_identity_history'];

const SENSITIVE_SCOPE_PATTERNS: RegExp[] = [
  /(^|_)payroll($|_)/i,
  /(^|_)payslip/i,
  /(^|_)salary/i,
  /(^|_)bank/i,
  /(^|_)cash/i,
  /(^|_)payment/i,
  /(^|_)ledger/i,
  /(^|_)tax($|_)/i,
  /(^|_)pit($|_)/i,
  /(^|_)einvoice/i,
  /(^|_)invoice/i,
  /(^|_)ekyc/i,
  /(^|_)biometric/i,
  /(^|_)identity/i,
  /(^|_)digisig/i,
  /(^|_)passkey/i,
  /(^|_)signing/i,
  /(^|_)signature/i,
  /(^|_)certificate/i,
  /(^|_)profile($|_)/i,
  /employee_my_profile/i,
  /profile_update_requests/i,
  /(^|_)employees?($|_)/i,
  /(^|_)contract/i,
  /(^|_)insurance/i,
  /(^|_)admin_users/i,
  /(^|_)admin_sessions/i,
  /(^|_)admin_backups/i,
  /(^|_)admin_roles/i,
  /(^|_)loans?($|_)/i,
  /(^|_)equity($|_)/i,
  /(^|_)advances?($|_)/i,
  /(^|_)budgets?($|_)/i,
  /(^|_)prepaid($|_)/i,
  /(^|_)costing($|_)/i,
  /(^|_)purchase_requests?($|_)/i,
  /(^|_)forecasts?($|_)/i,
  /(^|_)asset_depreciations?($|_)/i,
  /(^|_)audit/i,
  /(^|_)security/i,
  /(^|_)secret/i,
  /(^|_)credential/i,
];

export interface CacheNamespaceUser {
  id?: string | number;
  role?: string;
  roleCode?: string;
  tenantId?: string;
  companyId?: string;
  name?: string;
}

const sanitizeNamespaceSegment = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

export function buildCacheNamespace(user: CacheNamespaceUser | null | undefined): string | null {
  if (!user || user.id === undefined || user.id === null) return null;
  const userId = sanitizeNamespaceSegment(user.id);
  if (!userId) return null;
  const tenant = sanitizeNamespaceSegment(user.tenantId || user.companyId || '');
  const role = sanitizeNamespaceSegment(user.role || '');
  const roleCode = sanitizeNamespaceSegment(user.roleCode || '');
  return [
    tenant ? `t_${tenant}` : '',
    `u_${userId}`,
    role ? `r_${role}` : '',
    roleCode ? `rc_${roleCode}` : '',
  ]
    .filter(Boolean)
    .join('__');
}

export function isSensitiveCacheScope(scope: string): boolean {
  const normalized = String(scope || '').replace(/[^a-z0-9]+/gi, '_').toLowerCase();
  if (!normalized) return true;
  return SENSITIVE_SCOPE_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function purgeAllLocalStorageCaches(preserveNamespace?: string | null): number {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return 0;
  let removed = 0;
  try {
    const keepCachePrefix = preserveNamespace ? `${CACHE_PREFIX}${preserveNamespace}_` : null;
    const keepDatastoreKey = preserveNamespace ? `${DATASTORE_PREFIX}_${preserveNamespace}` : null;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (key === LEGACY_DATASTORE_KEY) {
        keysToRemove.push(key);
        continue;
      }
      if (key.startsWith(`${DATASTORE_PREFIX}_`)) {
        if (!keepDatastoreKey || key !== keepDatastoreKey) keysToRemove.push(key);
        continue;
      }
      if (key.startsWith(CACHE_PREFIX)) {
        if (!keepCachePrefix || !key.startsWith(keepCachePrefix)) keysToRemove.push(key);
        continue;
      }
      if (
        !preserveNamespace &&
        (EXTRA_SENSITIVE_LOCAL_KEYS.includes(key) ||
          EXTRA_SENSITIVE_LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix)))
      ) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
      removed += 1;
    }
  } catch {
    // Storage unavailable in restricted browser mode.
  }
  return removed;
}

export const CANONICAL_ID_CONTRACT = Object.freeze({
  idField: 'id',
  collectionKeyField: 'key',
  tempPrefix: 'temp_',
});

const CANONICAL_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let clientIdCounter = 0;

export function isCanonicalUuid(value: unknown): boolean {
  return typeof value === 'string' && CANONICAL_UUID_REGEX.test(value.trim());
}

export function generateEntityUuid(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  clientIdCounter += 1;
  return `client-uuid-${clientIdCounter}`;
}

export function generateShortCode(length = 8): string {
  return generateEntityUuid().replace(/-/g, '').slice(0, Math.max(4, length)).toUpperCase();
}

export function createTempClientKey(prefix = 'rec'): string {
  const safePrefix = String(prefix || 'rec').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() || 'rec';
  return `temp_${safePrefix}_${generateEntityUuid()}`;
}

export function isTempClientKey(value: unknown): boolean {
  return typeof value === 'string' && value.trim().startsWith('temp_');
}

export function resolveCanonicalEntityId(record: Record<string, any> | null | undefined): string {
  if (!record || typeof record !== 'object') return '';
  const id = record.id !== undefined && record.id !== null ? String(record.id).trim() : '';
  if (id && !isTempClientKey(id)) return id;
  const key = record.key !== undefined && record.key !== null ? String(record.key).trim() : '';
  if (key && !isTempClientKey(key)) return key;
  return id || key || '';
}

export function resolveCollectionRecordKey(record: Record<string, any> | null | undefined): string {
  if (!record || typeof record !== 'object') return '';
  const key = record.key !== undefined && record.key !== null ? String(record.key).trim() : '';
  if (key && !isTempClientKey(key)) return key;
  const id = record.id !== undefined && record.id !== null ? String(record.id).trim() : '';
  if (id && !isTempClientKey(id)) return id;
  return '';
}

export function stripTempKeysForPersistence(record: Record<string, any>): Record<string, any> {
  const next = { ...record };
  if (isTempClientKey(next.id)) delete next.id;
  if (isTempClientKey(next.key)) delete next.key;
  return next;
}

export function matchesRecordIdentifier(item: any, targetKey: string): boolean {
  if (!item || typeof item !== 'object' || !targetKey) return false;
  const candidates = [item.id, item.key, item.code]
    .filter((val) => val !== undefined && val !== null && String(val).trim() !== '')
    .map((val) => String(val).trim());
  return candidates.includes(targetKey);
}

const readStoredSessionUser = (): CacheNamespaceUser | null => {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null;
  try {
    const token = window.localStorage.getItem('minepanel_token');
    const rawUser = window.localStorage.getItem('minepanel_user');
    if (!token || !rawUser) return null;
    const parsed = JSON.parse(rawUser);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

const isAdminAccountRecord = (item: any): boolean =>
  item?.role === 'ADMIN' || item?.role === 'Super Admin';

const loadFromStorage = (scope: string, namespace: string | null): any[] | null => {
  if (typeof window === 'undefined' || !namespace || isSensitiveCacheScope(scope)) return null;
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${namespace}_${scope}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const saveToStorage = (scope: string, data: any[], namespace: string | null): void => {
  if (typeof window === 'undefined' || !namespace || isSensitiveCacheScope(scope)) return;
  try {
    localStorage.setItem(`${CACHE_PREFIX}${namespace}_${scope}`, JSON.stringify(data));
  } catch {}
};

const removeScopeFromStorage = (scope: string, namespace: string | null): void => {
  if (typeof window === 'undefined' || !namespace) return;
  try {
    localStorage.removeItem(`${CACHE_PREFIX}${namespace}_${scope}`);
  } catch {}
};

const loadDataStoreFromStorage = (namespace: string | null): DataStore | null => {
  if (typeof window === 'undefined' || !namespace) return null;
  try {
    const raw = localStorage.getItem(`${DATASTORE_PREFIX}_${namespace}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    // Chỉ nạp lại các danh mục không nhạy cảm; tuyệt đối không đọc PII/lương/ngân hàng/hợp đồng/audit từ localStorage.
    const base = createEmptyDataStore();
    return {
      ...base,
      orgUnits: Array.isArray(parsed.orgUnits) ? parsed.orgUnits : [],
      assets: Array.isArray(parsed.assets) ? parsed.assets : [],
      meetingRooms: Array.isArray(parsed.meetingRooms) ? parsed.meetingRooms : [],
      roomBookings: Array.isArray(parsed.roomBookings) ? parsed.roomBookings : [],
      workflows: Array.isArray(parsed.workflows) ? parsed.workflows : [],
      tickets: Array.isArray(parsed.tickets) ? parsed.tickets : [],
      plans: Array.isArray(parsed.plans) ? parsed.plans : [],
    };
  } catch {
    return null;
  }
};

const saveDataStoreToStorage = (store: DataStore, namespace: string | null): void => {
  if (typeof window === 'undefined' || !namespace) return;
  try {
    // Chỉ lưu các phần không nhạy cảm theo namespace người dùng; loại trừ hoàn toàn nhân sự, lương, hợp đồng, ngân hàng, thu chi và nhật ký kiểm toán.
    const nonSensitiveSnapshot = {
      orgUnits: store.orgUnits,
      assets: store.assets,
      meetingRooms: store.meetingRooms,
      roomBookings: store.roomBookings,
      workflows: store.workflows,
      tickets: store.tickets,
      plans: store.plans,
    };
    localStorage.setItem(`${DATASTORE_PREFIX}_${namespace}`, JSON.stringify(nonSensitiveSnapshot));
  } catch {}
};

class DataService {
  private data: DataStore;
  private genericCache: Map<string, any[]>;
  private recordVersions: Map<string, Map<string, string>>;
  private scopeMaxUpdatedAt: Map<string, string>;
  private contactsCache: CrmContact[];
  private activeNamespace: string | null;
  private sessionEpoch: number;
  private initialized: boolean;
  private listeners: Set<() => void>;
  private entityListeners: Map<string, Set<(payload?: any) => void>>;

  constructor() {
    this.genericCache = new Map();
    this.recordVersions = new Map();
    this.scopeMaxUpdatedAt = new Map();
    this.contactsCache = [];
    this.sessionEpoch = 0;
    this.initialized = false;
    this.listeners = new Set();
    this.entityListeners = new Map();

    const storedUser = readStoredSessionUser();
    this.activeNamespace = buildCacheNamespace(storedUser);
    purgeAllLocalStorageCaches(this.activeNamespace);
    this.data = loadDataStoreFromStorage(this.activeNamespace) || createEmptyDataStore();

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('kiyovn:session-cleared', () => {
        this.clearAllCaches();
      });
    }

    if (this.activeNamespace) {
      void this.syncInitialData();
    }
  }

  public getSessionEpoch(): number {
    return this.sessionEpoch;
  }

  private recordVersionFor(scope: string, recordKey: string): string | undefined {
    return this.recordVersions.get(scope)?.get(recordKey);
  }

  private trackRecordVersion(scope: string, recordKey: string, updatedAt?: string): void {
    if (!scope || !recordKey || !updatedAt) return;
    let map = this.recordVersions.get(scope);
    if (!map) {
      map = new Map();
      this.recordVersions.set(scope, map);
    }
    map.set(recordKey, updatedAt);
    const currentMax = this.scopeMaxUpdatedAt.get(scope) || '';
    if (updatedAt > currentMax) {
      this.scopeMaxUpdatedAt.set(scope, updatedAt);
    }
  }

  private getEffectiveNamespace(): string | null {
    if (this.activeNamespace) return this.activeNamespace;
    const stored = readStoredSessionUser();
    const ns = buildCacheNamespace(stored);
    if (ns) {
      this.activeNamespace = ns;
      purgeAllLocalStorageCaches(ns);
    }
    return this.activeNamespace;
  }

  public activateUserSession(user: CacheNamespaceUser | null | undefined): void {
    const nextNamespace = buildCacheNamespace(user);
    if (!nextNamespace) {
      this.clearAllCaches();
      return;
    }
    if (this.activeNamespace !== nextNamespace) {
      this.sessionEpoch += 1;
      this.data = createEmptyDataStore();
      this.genericCache.clear();
      this.recordVersions.clear();
      this.scopeMaxUpdatedAt.clear();
      this.contactsCache = [];
      this.initialized = false;
      purgeAllLocalStorageCaches(nextNamespace);
      this.activeNamespace = nextNamespace;
      this.data = loadDataStoreFromStorage(nextNamespace) || createEmptyDataStore();
      this.notify();
    } else {
      purgeAllLocalStorageCaches(nextNamespace);
    }
  }

  public clearAllCaches(): void {
    this.sessionEpoch += 1;
    this.data = createEmptyDataStore();
    this.genericCache.clear();
    this.recordVersions.clear();
    this.scopeMaxUpdatedAt.clear();
    this.contactsCache = [];
    this.initialized = false;
    this.activeNamespace = null;
    purgeAllLocalStorageCaches(null);
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public subscribeEntity(entity: 'employees' | 'contacts' | string, listener: (payload?: any) => void): () => void {
    const key = String(entity || '').trim();
    if (!this.entityListeners.has(key)) {
      this.entityListeners.set(key, new Set());
    }
    const set = this.entityListeners.get(key)!;
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  public emitEntityChange(entity: 'employees' | 'contacts' | string, payload?: any): void {
    const set = this.entityListeners.get(String(entity || '').trim());
    if (set) {
      set.forEach((listener) => {
        try {
          listener(payload);
        } catch {}
      });
    }
    this.notify();
  }

  private notify() {
    this.listeners.forEach((l) => {
      try {
        l();
      } catch {}
    });
  }

  public async syncInitialData(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      const user = readStoredSessionUser();
      if (!user) return;
      this.activateUserSession(user);
      const syncNamespace = this.activeNamespace;
      const syncEpoch = this.sessionEpoch;
      if (!syncNamespace) return;

      const isAdminUser = String((user as any)?.role || '').trim().toUpperCase() === 'ADMIN';
      const [
        empRes,
        contractsRes,
        propsRes,
        cashRes,
        banksRes,
        notifRes,
      ] = await Promise.allSettled([
        employeesApi.getAll(),
        contractsApi.getAll(),
        employeeProposalsApi.getAll(),
        isAdminUser ? financeCashApi.getAll() : Promise.resolve({ data: { data: [] } } as any),
        isAdminUser ? financeBankAccountsApi.getAll() : Promise.resolve({ data: { data: [] } } as any),
        notificationsApi.getAll(),
      ]);

      // Bảo vệ chống ghi đè chéo nếu người dùng đã đăng xuất hoặc đổi tài khoản trong lúc tải.
      if (this.sessionEpoch !== syncEpoch || this.activeNamespace !== syncNamespace) return;

      if (empRes.status === 'fulfilled' && empRes.value.data?.data) {
        this.data.employees = empRes.value.data.data
          .filter((item: any) => !isAdminAccountRecord(item))
          .map((e: EnterpriseEmployee) => {
            const canonicalId = resolveCanonicalEntityId(e);
            return {
              id: canonicalId,
              key: canonicalId,
              code: e.employeeCode || e.code,
              name: e.name || e.fullName,
              email: e.email,
              phone: e.phone,
              department: e.department,
              position: e.position,
              status: e.status,
              joinDate: e.joinDate,
              salaryBase: e.salaryBase,
              avatar: e.avatar,
            };
          });
      }

      if (contractsRes.status === 'fulfilled' && contractsRes.value.data?.data) {
        this.data.contracts = contractsRes.value.data.data.map((c: ContractPayload) => {
          const canonicalId = resolveCanonicalEntityId(c);
          return {
            id: canonicalId,
            key: canonicalId,
            code: c.code || '',
            employeeName: c.partyBName || c.employeeName || '',
            type: c.contractTemplate || c.type || '',
            startDate: c.startDate || '',
            endDate: c.endDate || '',
            salary: Number(c.salary || c.contractValue || 0),
            status: c.status || 'Còn hiệu lực',
          };
        });
      }

      if (propsRes.status === 'fulfilled' && propsRes.value.data?.data) {
        this.data.proposals = propsRes.value.data.data.map((p: any) => {
          const canonicalId = resolveCanonicalEntityId(p);
          return {
            id: canonicalId,
            key: canonicalId,
            code: p.code,
            employeeName: p.employeeName,
            title: p.title,
            type: p.type,
            date: p.date || p.createdAt?.slice(0, 10) || '',
            status: p.status,
            approver: p.approver,
            content: p.content,
          };
        });
      }

      if (cashRes.status === 'fulfilled' && cashRes.value.data?.data) {
        this.data.cashTransactions = cashRes.value.data.data.map((t: any) => {
          const canonicalId = resolveCanonicalEntityId(t);
          return {
            id: canonicalId,
            key: canonicalId,
            code: t.code,
            type: t.type,
            category: t.category,
            amount: t.amount,
            date: t.date,
            recipientOrPayer: t.recipientOrPayer,
            account: t.account,
            status: t.status,
            note: t.note,
          };
        });
      }

      if (banksRes.status === 'fulfilled' && banksRes.value.data?.data && Array.isArray(banksRes.value.data.data)) {
        this.data.bankAccounts = banksRes.value.data.data.filter((b: any) => b != null).map((b: any) => {
          const canonicalId = resolveCanonicalEntityId(b);
          return {
            id: canonicalId,
            key: canonicalId,
            bankName: b?.bankName || '',
            accountNumber: b?.accountNumber || '',
            accountHolder: b?.accountHolder || '',
            branch: b?.branch || '',
            balance: b?.balance || 0,
            status: b?.status || 'Hoạt động',
          };
        });
      }

      if (notifRes.status === 'fulfilled' && notifRes.value.data?.data) {
        this.data.notifications = notifRes.value.data.data.map((n: ApiNotification) => {
          const canonicalId = resolveCanonicalEntityId(n);
          return {
            id: canonicalId,
            key: canonicalId,
            title: n.title,
            message: n.message,
            type: n.type,
            link: n.link,
            read: n.read,
            unread: n.unread,
            time: n.time,
            createdAt: n.createdAt,
          };
        });
      }

      this.initialized = true;
      saveDataStoreToStorage(this.data, syncNamespace);
      this.notify();
    } catch (e) {
      console.warn('Initial data sync error:', e);
    }
  }

  // Audit logger directly records to backend SQLite audit_events
  public logAction(action: string, module: string, detail: string) {
    const currentUser = readStoredSessionUser();
    const newLog: AuditLog = {
      key: createTempClientKey('audit'),
      timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
      user: String(currentUser?.name || '').trim() || 'Hệ thống',
      action,
      module,
      detail,
    };
    this.data.auditLogs = [newLog, ...this.data.auditLogs];
    auditLogsApi.record({ action, module, detail }).catch(() => {});
  }

  // Generic fallback screens read/write via backend SQLite collections with user-namespaced non-sensitive LocalStorage cache
  public getGenericData(scope: string): any[] {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const namespace = this.getEffectiveNamespace();
    const isUnauthenticatedBrowser = typeof window !== 'undefined' && (!namespace || !window.localStorage?.getItem('minepanel_token'));
    if (isUnauthenticatedBrowser) {
      return [];
    }
    if (!this.genericCache.has(key)) {
      const stored = loadFromStorage(key, namespace);
      if (stored && Array.isArray(stored)) {
        this.genericCache.set(key, stored);
      } else {
        this.genericCache.set(key, []);
      }

      void this.refreshGenericData(key).catch(() => {});
    }
    return this.genericCache.get(key) || [];
  }

  public async invalidateScope(scope: string): Promise<any[]> {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    this.genericCache.delete(key);
    removeScopeFromStorage(key, this.getEffectiveNamespace());
    return this.refreshGenericData(key);
  }

  private inflightGenericRefresh = new Map<string, Promise<any[]>>();

  public async refreshGenericData(scope: string): Promise<any[]> {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const requestNamespace = this.getEffectiveNamespace();
    const isUnauthenticatedBrowser = typeof window !== 'undefined' && (!requestNamespace || !window.localStorage?.getItem('minepanel_token'));
    if (isUnauthenticatedBrowser) {
      return [];
    }
    const inflightKey = `${requestNamespace || ''}:${key}`;
    const existingInflight = this.inflightGenericRefresh.get(inflightKey);
    if (existingInflight) {
      return existingInflight;
    }
    const requestEpoch = this.sessionEpoch;
    const initialRows = this.genericCache.get(key);
    const task = (async (): Promise<any[]> => {
      const rows: any[] = [];
      const versionsMap = new Map<string, string>();
      let latestUpdatedAt = '';
      let page = 1;
      let totalPages = 1;
      do {
        const res = await collectionsApi.get(key, { page, limit: 5000 });
        if (!Array.isArray(res.data?.data)) throw new Error('Dữ liệu trả về không hợp lệ.');
        rows.push(...res.data.data);
        if (res.data.versions && typeof res.data.versions === 'object') {
          for (const [recKey, ts] of Object.entries(res.data.versions)) {
            if (ts) versionsMap.set(recKey, String(ts));
          }
        }
        if (res.data.maxUpdatedAt && res.data.maxUpdatedAt > latestUpdatedAt) {
          latestUpdatedAt = res.data.maxUpdatedAt;
        }
        totalPages = Number(res.data.pagination?.totalPages) || 0;
        page++;
      } while (page <= totalPages);
      // Không ghi đè nếu người dùng đã đổi phiên/đăng xuất trong lúc tải.
      if (this.sessionEpoch !== requestEpoch || this.getEffectiveNamespace() !== requestNamespace) {
        return [];
      }
      // A late read must not overwrite a change made while loading.
      if (this.genericCache.get(key) === initialRows) {
        this.genericCache.set(key, rows);
        this.recordVersions.set(key, versionsMap);
        if (latestUpdatedAt) this.scopeMaxUpdatedAt.set(key, latestUpdatedAt);
        saveToStorage(key, rows, requestNamespace);
        this.notify();
        return rows;
      }
      return this.genericCache.get(key) || [];
    })().finally(() => {
      if (this.inflightGenericRefresh.get(inflightKey) === task) {
        this.inflightGenericRefresh.delete(inflightKey);
      }
    });
    this.inflightGenericRefresh.set(inflightKey, task);
    return task;
  }

  public async createGenericRecord(scope: string, record: Record<string, any>): Promise<any> {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const requestEpoch = this.sessionEpoch;
    const payload = stripTempKeysForPersistence(record);
    const response = await collectionsApi.create(key, payload);
    const savedRecord = response.data?.record;
    if (!savedRecord || typeof savedRecord !== 'object') throw new Error('Máy chủ không trả về bản ghi đã lưu.');
    if (this.sessionEpoch !== requestEpoch) return savedRecord;
    const savedId = resolveCanonicalEntityId(savedRecord);
    const savedRecordKey = resolveCollectionRecordKey(savedRecord) || savedId;
    if (response.data?.meta?.updatedAt && savedRecordKey) {
      this.trackRecordVersion(key, savedRecordKey, response.data.meta.updatedAt);
    }
    const current = this.genericCache.get(key) || [];
    const updated = savedId
      ? [savedRecord, ...current.filter((item) => !matchesRecordIdentifier(item, savedId))]
      : [savedRecord, ...current];
    this.genericCache.set(key, updated);
    saveToStorage(key, updated, this.getEffectiveNamespace());
    this.notify();
    return savedRecord;
  }

  public async updateGenericRecord(scope: string, record: Record<string, any>, options: { expectedUpdatedAt?: string } = {}): Promise<any> {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const requestEpoch = this.sessionEpoch;
    const canonicalKey = resolveCollectionRecordKey(record);
    const fallbackCode = record.code !== undefined && record.code !== null ? String(record.code).trim() : '';
    const recordKey = (canonicalKey && !isTempClientKey(canonicalKey)) ? canonicalKey : fallbackCode;
    if (!recordKey || isTempClientKey(recordKey)) throw new Error('Bản ghi thiếu khóa hợp lệ để cập nhật.');
    const payload = stripTempKeysForPersistence(record);
    const expectedUpdatedAt = options.expectedUpdatedAt || this.recordVersionFor(key, recordKey);
    const response = await collectionsApi.update(key, recordKey, payload, expectedUpdatedAt ? { expectedUpdatedAt } : undefined);
    const savedRecord = response.data?.record;
    if (!savedRecord || typeof savedRecord !== 'object') throw new Error('Máy chủ không trả về bản ghi đã cập nhật.');
    if (this.sessionEpoch !== requestEpoch) return savedRecord;
    if (response.data?.meta?.updatedAt) {
      this.trackRecordVersion(key, response.data.meta.key || recordKey, response.data.meta.updatedAt);
    }
    this.replaceCachedRecord(key, recordKey, savedRecord);
    return savedRecord;
  }

  public async transitionTicket(key: string, status: 'Đang xử lý' | 'Đã hoàn thành'): Promise<HelpdeskTicket> {
    const recordKey = String(key || '').trim();
    if (!recordKey || isTempClientKey(recordKey)) throw new Error('Ticket thiếu mã hợp lệ để cập nhật.');
    const response = await collectionsApi.update('tickets', recordKey, { status });
    const savedRecord = response.data?.record as HelpdeskTicket | undefined;
    if (!savedRecord || typeof savedRecord !== 'object') throw new Error('Máy chủ không trả về ticket đã cập nhật.');
    this.replaceCachedRecord('tickets', recordKey, savedRecord);
    return savedRecord;
  }

  public async updateDocumentNote(key: string, patch: Record<string, unknown>): Promise<Record<string, any>> {
    const recordKey = String(key || '').trim();
    if (!recordKey || isTempClientKey(recordKey)) throw new Error('Chỉ đạo thiếu mã hợp lệ để cập nhật.');
    const response = await collectionsApi.update('doc_notes', recordKey, patch);
    const savedRecord = response.data?.record;
    if (!savedRecord || typeof savedRecord !== 'object') throw new Error('Máy chủ không trả về chỉ đạo đã cập nhật.');
    this.replaceCachedRecord('doc_notes', recordKey, savedRecord);
    return savedRecord;
  }

  public async remindDocumentNote(key: string): Promise<{ record: Record<string, any>; recipientCount: number }> {
    const recordKey = String(key || '').trim();
    if (!recordKey || isTempClientKey(recordKey)) throw new Error('Chỉ đạo thiếu mã để gửi nhắc việc.');
    const response = await documentNotesApi.remind(recordKey);
    const result = response.data;
    if (!result?.record || !Number.isSafeInteger(result.recipientCount) || result.recipientCount < 1) {
      throw new Error('Máy chủ không xác nhận người nhận nhắc việc.');
    }
    this.replaceCachedRecord('doc_notes', recordKey, result.record);
    return result;
  }

  private replaceCachedRecord(scope: string, recordKey: string, record: Record<string, any>): void {
    const rows = this.genericCache.get(scope) || [];
    const savedId = resolveCanonicalEntityId(record);
    const updated = rows.some((item) => matchesRecordIdentifier(item, recordKey) || (savedId && matchesRecordIdentifier(item, savedId)))
      ? rows.map((item) => (matchesRecordIdentifier(item, recordKey) || (savedId && matchesRecordIdentifier(item, savedId))) ? record : item)
      : [record, ...rows];
    this.genericCache.set(scope, updated);
    saveToStorage(scope, updated, this.getEffectiveNamespace());
    this.notify();
  }

  public async deleteGenericRecord(scope: string, recordKey: string): Promise<void> {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const requestEpoch = this.sessionEpoch;
    const normalizedRecordKey = String(recordKey || '').trim();
    if (!normalizedRecordKey || isTempClientKey(normalizedRecordKey)) throw new Error('Bản ghi thiếu khóa hợp lệ để xóa.');
    await collectionsApi.remove(key, normalizedRecordKey);
    if (this.sessionEpoch !== requestEpoch) return;
    this.recordVersions.get(key)?.delete(normalizedRecordKey);
    const updated = (this.genericCache.get(key) || []).filter(
      (item) => !matchesRecordIdentifier(item, normalizedRecordKey),
    );
    this.genericCache.set(key, updated);
    saveToStorage(key, updated, this.getEffectiveNamespace());
    this.notify();
  }

  private saveFailureListeners = new Set<(text: string) => void>();

  /** Màn hình đăng ký để hiện thông báo khi máy chủ từ chối một lần lưu hàng loạt. */
  public onSaveFailure(listener: (text: string) => void): () => void {
    this.saveFailureListeners.add(listener);
    return () => { this.saveFailureListeners.delete(listener); };
  }

  private reportMutationFailure(error: any, throwOnError = false): false {
    if (throwOnError) throw error;
    const detail = error?.response?.data?.message || error?.message || 'Máy chủ từ chối lưu.';
    this.saveFailureListeners.forEach((listener) => listener(`Không lưu được thay đổi, dữ liệu đã được hoàn lại. ${detail}`));
    return false;
  }

  /**
   * Ghi tạo mới cấp bản ghi (POST /collections/:scope) có hoàn lại bộ nhớ đệm khi lỗi và khóa theo sessionEpoch.
   */
  private persistRecordCreate(scope: string, record: Record<string, any>, options: { throwOnError?: boolean } = {}): Promise<any> {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const namespace = this.getEffectiveNamespace();
    const requestEpoch = this.sessionEpoch;
    const previous = this.genericCache.get(key) || [];
    const optimisticKey = resolveCollectionRecordKey(record) || resolveCanonicalEntityId(record);
    const optimisticRows = [record, ...previous.filter((item) => !optimisticKey || !matchesRecordIdentifier(item, optimisticKey))];
    this.genericCache.set(key, optimisticRows);
    saveToStorage(key, optimisticRows, namespace);
    this.notify();
    return collectionsApi.create(key, stripTempKeysForPersistence(record)).then(
      (response) => {
        const saved = response.data?.record || record;
        if (this.sessionEpoch !== requestEpoch) return saved;
        const savedKey = resolveCollectionRecordKey(saved) || optimisticKey;
        if (response.data?.meta?.updatedAt && savedKey) {
          this.trackRecordVersion(key, savedKey, response.data.meta.updatedAt);
        }
        const current = this.genericCache.get(key) || [];
        const reconciled = current.some((item) => optimisticKey && matchesRecordIdentifier(item, optimisticKey))
          ? current.map((item) => (optimisticKey && matchesRecordIdentifier(item, optimisticKey) ? saved : item))
          : [saved, ...current];
        this.genericCache.set(key, reconciled);
        saveToStorage(key, reconciled, namespace);
        this.notify();
        return saved;
      },
      (error: any) => {
        if (this.sessionEpoch === requestEpoch && this.genericCache.get(key) === optimisticRows) {
          this.genericCache.set(key, previous);
          saveToStorage(key, previous, namespace);
          this.notify();
        }
        return this.reportMutationFailure(error, options.throwOnError);
      },
    );
  }

  /**
   * Cập nhật cấp bản ghi (PATCH /collections/:scope/:key) kèm kiểm tra đồng thời lạc quan (expectedUpdatedAt) và hoàn lại khi lỗi.
   */
  private persistRecordUpdate(scope: string, targetIdOrKey: string, patch: Record<string, any>, options: { throwOnError?: boolean } = {}): Promise<any> {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const namespace = this.getEffectiveNamespace();
    const requestEpoch = this.sessionEpoch;
    const previous = this.genericCache.get(key) || [];
    const matched = previous.find((item) => matchesRecordIdentifier(item, targetIdOrKey));
    const recordKey = resolveCollectionRecordKey(matched) || String(targetIdOrKey || '').trim();
    if (!recordKey || isTempClientKey(recordKey)) {
      const err = new Error('Bản ghi thiếu khóa hợp lệ để cập nhật.');
      return Promise.resolve().then(() => this.reportMutationFailure(err, options.throwOnError));
    }
    const optimisticRows = previous.map((item) => (matchesRecordIdentifier(item, targetIdOrKey) || matchesRecordIdentifier(item, recordKey) ? { ...item, ...patch } : item));
    this.genericCache.set(key, optimisticRows);
    saveToStorage(key, optimisticRows, namespace);
    this.notify();
    const expectedUpdatedAt = this.recordVersionFor(key, recordKey);
    const cleanPatch = { ...patch };
    delete cleanPatch.id;
    delete cleanPatch.key;
    return collectionsApi.update(key, recordKey, cleanPatch, expectedUpdatedAt ? { expectedUpdatedAt } : undefined).then(
      (response) => {
        const saved = response.data?.record;
        if (this.sessionEpoch !== requestEpoch) return saved;
        if (response.data?.meta?.updatedAt) {
          this.trackRecordVersion(key, response.data.meta.key || recordKey, response.data.meta.updatedAt);
        }
        if (saved && typeof saved === 'object') {
          this.replaceCachedRecord(key, recordKey, saved);
        }
        return saved;
      },
      (error: any) => {
        if (this.sessionEpoch === requestEpoch && this.genericCache.get(key) === optimisticRows) {
          this.genericCache.set(key, previous);
          saveToStorage(key, previous, namespace);
          this.notify();
        }
        return this.reportMutationFailure(error, options.throwOnError);
      },
    );
  }

  /**
   * Xóa cấp bản ghi (DELETE /collections/:scope/:key) có hoàn lại bộ nhớ đệm khi lỗi và khóa theo sessionEpoch.
   */
  private persistRecordDelete(scope: string, targetIdOrKey: string, options: { throwOnError?: boolean } = {}): Promise<boolean> {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const namespace = this.getEffectiveNamespace();
    const requestEpoch = this.sessionEpoch;
    const previous = this.genericCache.get(key) || [];
    const matched = previous.find((item) => matchesRecordIdentifier(item, targetIdOrKey));
    const recordKey = resolveCollectionRecordKey(matched) || String(targetIdOrKey || '').trim();
    if (!recordKey || isTempClientKey(recordKey)) {
      const err = new Error('Bản ghi thiếu khóa hợp lệ để xóa.');
      return Promise.resolve().then(() => this.reportMutationFailure(err, options.throwOnError));
    }
    const optimisticRows = previous.filter((item) => !matchesRecordIdentifier(item, targetIdOrKey) && !matchesRecordIdentifier(item, recordKey));
    this.genericCache.set(key, optimisticRows);
    saveToStorage(key, optimisticRows, namespace);
    this.notify();
    return collectionsApi.remove(key, recordKey).then(
      () => {
        if (this.sessionEpoch === requestEpoch) {
          this.recordVersions.get(key)?.delete(recordKey);
        }
        return true;
      },
      (error: any) => {
        if (this.sessionEpoch === requestEpoch && this.genericCache.get(key) === optimisticRows) {
          this.genericCache.set(key, previous);
          saveToStorage(key, previous, namespace);
          this.notify();
        }
        return this.reportMutationFailure(error, options.throwOnError);
      },
    );
  }

  /**
   * Thay thế toàn bộ một kho dữ liệu (chỉ dùng cho trường hợp bắt buộc thay thế cả tài liệu/danh mục mặc định).
   * Giao diện thấy thay đổi ngay; có kiểm tra đồng thời theo expectedMaxUpdatedAt và hoàn lại nếu máy chủ từ chối.
   */
  public saveGenericData(scope: string, rows: any[], options: { throwOnError?: boolean; expectedMaxUpdatedAt?: string } = {}): Promise<boolean> {
    const key = scope.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const namespace = this.getEffectiveNamespace();
    const requestEpoch = this.sessionEpoch;
    const previous = this.genericCache.get(key) || [];
    const expectedMaxUpdatedAt = options.expectedMaxUpdatedAt || this.scopeMaxUpdatedAt.get(key);
    this.genericCache.set(key, rows);
    saveToStorage(key, rows, namespace);
    this.notify();
    return collectionsApi.replace(key, rows, expectedMaxUpdatedAt ? { expectedMaxUpdatedAt } : undefined).then(
      (res) => {
        if (this.sessionEpoch !== requestEpoch) return false;
        if (res?.data?.versions) {
          const map = new Map<string, string>();
          for (const [recKey, ts] of Object.entries(res.data.versions)) {
            if (ts) map.set(recKey, String(ts));
          }
          this.recordVersions.set(key, map);
        }
        if (res?.data?.maxUpdatedAt) {
          this.scopeMaxUpdatedAt.set(key, res.data.maxUpdatedAt);
        }
        return true;
      },
      (error: any) => {
        if (this.sessionEpoch === requestEpoch && this.genericCache.get(key) === rows) {
          this.genericCache.set(key, previous);
          saveToStorage(key, previous, namespace);
          this.notify();
        }
        return this.reportMutationFailure(error, options.throwOnError);
      },
    );
  }

  // 1. Org Units (Collections: business_org_units) - record-level CRUD
  public getOrgUnits(): OrgUnit[] {
    return this.getGenericData('business_org_units');
  }

  public addOrgUnit(unit: Omit<OrgUnit, 'key'>): OrgUnit {
    const newUnit: OrgUnit = { ...unit, key: generateEntityUuid() };
    void this.persistRecordCreate('business_org_units', newUnit);
    this.logAction('Thêm mới', 'Doanh nghiệp', `Thêm đơn vị tổ chức: ${unit.name}`);
    return newUnit;
  }

  public updateOrgUnit(key: string, patch: Partial<OrgUnit>) {
    void this.persistRecordUpdate('business_org_units', key, patch);
    this.logAction('Cập nhật', 'Doanh nghiệp', `Cập nhật đơn vị key: ${key}`);
  }

  public deleteOrgUnit(key: string) {
    void this.persistRecordDelete('business_org_units', key);
    this.logAction('Xóa', 'Doanh nghiệp', `Xóa đơn vị key: ${key}`);
  }

  // 2. Employees (employeesApi) & Shared Entity Cache Invalidation
  /** Danh bạ nhân viên cho các màn hình dùng kiểu EnterpriseEmployee; bộ nhớ đệm chỉ giữ các trường cơ bản nên trường khác có thể trống. */
  public getEmployeeDirectory(): EnterpriseEmployee[] {
    return this.getEmployees() as unknown as EnterpriseEmployee[];
  }

  public getEmployees(): Employee[] {
    return [...this.data.employees];
  }

  /** Đưa nhân viên vừa được tạo qua API vào bộ nhớ đệm và thông báo ngay tới mọi màn hình đang mở. */
  public cacheEmployee(e: EnterpriseEmployee): void {
    if (!e || isAdminAccountRecord(e)) return;
    const canonicalId = resolveCanonicalEntityId(e);
    if (!canonicalId || isTempClientKey(canonicalId)) return;
    const entry: Employee = {
      id: canonicalId,
      key: canonicalId,
      code: e.employeeCode || e.code,
      name: e.name || e.fullName,
      email: e.email,
      phone: e.phone,
      department: e.department,
      position: e.position,
      status: e.status,
      joinDate: e.joinDate,
      salaryBase: e.salaryBase,
      avatar: e.avatar,
    };
    this.data.employees = [
      entry,
      ...this.data.employees.filter((item) => item.id !== canonicalId && item.key !== canonicalId),
    ];
    this.emitEntityChange('employees', { action: 'upsert', record: e });
  }

  /** Làm mới danh sách nhân sự trong bộ nhớ đệm và thông báo toàn bộ module đang mở. */
  public async invalidateEmployeesCache(freshList?: EnterpriseEmployee[]): Promise<Employee[]> {
    const requestNamespace = this.getEffectiveNamespace();
    let list = freshList;
    if (!list) {
      const response = await employeesApi.getAll();
      list = Array.isArray(response.data?.data) ? response.data.data : [];
    }
    if (this.getEffectiveNamespace() !== requestNamespace) return [];
    this.data.employees = list
      .filter((item: any) => !isAdminAccountRecord(item))
      .map((e: EnterpriseEmployee) => {
        const canonicalId = resolveCanonicalEntityId(e);
        return {
          id: canonicalId,
          key: canonicalId,
          code: e.employeeCode || e.code,
          name: e.name || e.fullName,
          email: e.email,
          phone: e.phone,
          department: e.department,
          position: e.position,
          status: e.status,
          joinDate: e.joinDate,
          salaryBase: e.salaryBase,
          avatar: e.avatar,
        };
      });
    this.emitEntityChange('employees', { action: 'refresh', records: this.data.employees });
    return [...this.data.employees];
  }

  /** Bộ nhớ đệm trong phiên cho danh bạ CRM (hỗ trợ đa vai trò, không ghi xuống localStorage). */
  public getCachedContacts(type?: CrmContactType): CrmContact[] {
    const list = [...this.contactsCache];
    if (!type) return list;
    return list.filter((contact) => {
      const roles = Array.isArray(contact.roles) && contact.roles.length > 0 ? contact.roles : [contact.type];
      return roles.includes(type);
    });
  }

  /** Đưa khách hàng/nhà cung cấp/đối tác mới tạo hoặc cập nhật vai trò vào bộ nhớ đệm dùng chung. */
  public cacheContact(contact: CrmContact): void {
    if (!contact) return;
    const canonicalId = resolveCanonicalEntityId(contact);
    if (!canonicalId || isTempClientKey(canonicalId)) return;
    const normalized: CrmContact = {
      ...contact,
      id: canonicalId,
      key: canonicalId,
      roles: Array.isArray(contact.roles) && contact.roles.length > 0 ? contact.roles : [contact.type],
    };
    this.contactsCache = [
      normalized,
      ...this.contactsCache.filter((item) => item.id !== canonicalId && item.key !== canonicalId),
    ];
    this.emitEntityChange('contacts', { action: 'upsert', record: normalized });
  }

  /** Làm mới bộ nhớ đệm danh bạ CRM và thông báo ngay cho mọi ContactSelect/module đang mở. */
  public async invalidateContactsCache(freshList?: CrmContact[]): Promise<CrmContact[]> {
    const requestNamespace = this.getEffectiveNamespace();
    let list = freshList;
    if (!list) {
      const response = await crmContactsApi.getAll();
      list = Array.isArray(response.data?.data) ? response.data.data : [];
    }
    if (this.getEffectiveNamespace() !== requestNamespace) return [];
    this.contactsCache = list.map((contact) => {
      const canonicalId = resolveCanonicalEntityId(contact);
      return {
        ...contact,
        id: canonicalId,
        key: canonicalId,
        roles: Array.isArray(contact.roles) && contact.roles.length > 0 ? contact.roles : [contact.type],
      };
    });
    this.emitEntityChange('contacts', { action: 'refresh', records: this.contactsCache });
    return [...this.contactsCache];
  }

  public addEmployee(emp: Omit<Employee, 'key'>): Employee {
    const tempKey = createTempClientKey('emp');
    const newEmp: Employee = { ...emp, key: tempKey };
    this.data.employees = [newEmp, ...this.data.employees];
    this.notify();
    employeesApi.create({
      code: emp.code,
      name: emp.name,
      email: emp.email,
      phone: emp.phone,
      department: emp.department,
      position: emp.position,
      status: emp.status,
      joinDate: emp.joinDate,
      salaryBase: emp.salaryBase,
    }).then((res) => {
      this.data.employees = this.data.employees.filter((item) => item.key !== tempKey);
      if (res.data?.employee) {
        this.cacheEmployee(res.data.employee);
      } else {
        this.notify();
      }
    }).catch((error: any) => {
      this.data.employees = this.data.employees.filter((item) => item.key !== tempKey);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể lưu nhân viên lên máy chủ.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    this.logAction('Thêm mới', 'Nhân sự', `Thêm nhân viên: ${emp.name} (${emp.code})`);
    return newEmp;
  }

  public updateEmployee(key: string, patch: Partial<Employee>) {
    const previous = [...this.data.employees];
    this.data.employees = this.data.employees.map((e) => ((e.id === key || e.key === key) ? { ...e, ...patch } : e));
    this.notify();
    employeesApi.update(key, patch as any).then((res) => {
      if (res.data?.employee) this.cacheEmployee(res.data.employee);
    }).catch((error: any) => {
      this.data.employees = previous;
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể cập nhật nhân viên.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    this.logAction('Cập nhật', 'Nhân sự', `Cập nhật nhân viên key: ${key}`);
  }

  public deleteEmployee(key: string) {
    const previous = [...this.data.employees];
    this.data.employees = this.data.employees.filter((e) => e.id !== key && e.key !== key);
    this.notify();
    employeesApi.retire(key).then(() => {
      this.emitEntityChange('employees', { action: 'delete', id: key });
    }).catch((error: any) => {
      this.data.employees = previous;
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể xóa nhân viên.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    this.logAction('Xóa', 'Nhân sự', `Xóa nhân viên key: ${key}`);
  }

  // 3. Contracts (contractsApi)
  public getContracts(): LaborContract[] {
    return [...this.data.contracts];
  }

  public addContract(contract: Omit<LaborContract, 'key'>) {
    const tempKey = createTempClientKey('contract');
    const newC: LaborContract = { ...contract, key: tempKey };
    this.data.contracts = [newC, ...this.data.contracts];
    this.notify();
    contractsApi.create({
      code: contract.code,
      name: contract.code,
      contractTemplate: contract.type,
      partyBName: contract.employeeName,
      startDate: contract.startDate,
      endDate: contract.endDate,
      salary: contract.salary,
      status: contract.status as any,
    }).then((res) => {
      const saved = res.data?.contract;
      this.data.contracts = this.data.contracts.filter((item) => item.key !== tempKey);
      if (saved) {
        const canonicalId = resolveCanonicalEntityId(saved);
        this.data.contracts = [
          {
            id: canonicalId,
            key: canonicalId,
            code: saved.code || contract.code,
            employeeName: saved.partyBName || saved.employeeName || contract.employeeName,
            type: saved.contractTemplate || saved.type || contract.type,
            startDate: saved.startDate || contract.startDate,
            endDate: saved.endDate || contract.endDate,
            salary: Number(saved.salary || saved.contractValue || contract.salary || 0),
            status: saved.status || contract.status,
          },
          ...this.data.contracts.filter((item) => item.id !== canonicalId && item.key !== canonicalId),
        ];
      }
      this.notify();
    }).catch((error: any) => {
      this.data.contracts = this.data.contracts.filter((item) => item.key !== tempKey);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể lưu hợp đồng.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    this.logAction('Thêm mới', 'Hợp đồng', `Lập hợp đồng: ${contract.code}`);
  }

  public deleteContract(key: string) {
    const previous = [...this.data.contracts];
    this.data.contracts = this.data.contracts.filter((c) => c.id !== key && c.key !== key);
    this.notify();
    contractsApi.remove(key)
      .then(() => {
        void this.refreshNotifications();
      })
      .catch((error: any) => {
        this.data.contracts = previous;
        this.notify();
        const detail = error?.response?.data?.message || error?.message || 'Không thể xóa hợp đồng.';
        this.saveFailureListeners.forEach((listener) => listener(detail));
      });
  }

  // 4. Proposals (employeeProposalsApi)
  public getProposals(): Proposal[] {
    return [...this.data.proposals];
  }

  public addProposal(prop: Omit<Proposal, 'key'>) {
    const tempKey = createTempClientKey('proposal');
    const newP: Proposal = { ...prop, key: tempKey };
    this.data.proposals = [newP, ...this.data.proposals];
    this.notify();
    employeeProposalsApi.create({
      title: prop.title,
      type: prop.type,
      amount: 0,
      content: prop.content,
    }).then((res) => {
      const saved = res.data?.proposal;
      this.data.proposals = this.data.proposals.filter((item) => item.key !== tempKey);
      if (saved) {
        const canonicalId = resolveCanonicalEntityId(saved);
        this.data.proposals = [
          {
            id: canonicalId,
            key: canonicalId,
            code: saved.code,
            employeeName: saved.employeeName,
            title: saved.title,
            type: saved.type,
            date: saved.date || saved.createdAt?.slice(0, 10) || '',
            status: saved.status,
            approver: saved.approver,
            content: saved.content,
          },
          ...this.data.proposals.filter((item) => item.id !== canonicalId && item.key !== canonicalId),
        ];
      }
      this.notify();
    }).catch((error: any) => {
      this.data.proposals = this.data.proposals.filter((item) => item.key !== tempKey);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể gửi đề xuất.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    this.logAction('Thêm mới', 'Đề xuất', `Tạo đề xuất: ${prop.title}`);
  }

  public updateProposalStatus(key: string, status: 'Đã duyệt' | 'Từ chối') {
    const previous = [...this.data.proposals];
    this.data.proposals = this.data.proposals.map((p) => ((p.id === key || p.key === key) ? { ...p, status } : p));
    this.notify();
    employeeProposalsApi.review(key, status, 'Đã cập nhật trạng thái').catch((error: any) => {
      this.data.proposals = previous;
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể cập nhật trạng thái đề xuất.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    this.logAction('Phê duyệt', 'Đề xuất', `Chuyển trạng thái đề xuất key ${key} sang ${status}`);
  }

  // 5. Cash Transactions (financeCashApi)
  public getTransactions(): CashTransaction[] {
    return [...this.data.cashTransactions];
  }

  public addTransaction(trx: Omit<CashTransaction, 'key'>): CashTransaction {
    const tempKey = createTempClientKey('cash');
    const newTrx: CashTransaction = { ...trx, key: tempKey };
    this.data.cashTransactions = [newTrx, ...this.data.cashTransactions];
    this.notify();
    financeCashApi.create({
      code: trx.code,
      type: trx.type,
      source: 'bank',
      category: trx.category,
      amount: trx.amount,
      date: trx.date,
      recipientOrPayer: trx.recipientOrPayer,
      account: trx.account,
      status: trx.status as any,
      note: trx.note,
    }).then((res) => {
      const saved = res.data?.transaction;
      this.data.cashTransactions = this.data.cashTransactions.filter((item) => item.key !== tempKey);
      if (saved) {
        const canonicalId = resolveCanonicalEntityId(saved);
        this.data.cashTransactions = [
          {
            id: canonicalId,
            key: canonicalId,
            code: saved.code,
            type: saved.type,
            category: saved.category,
            amount: saved.amount,
            date: saved.date,
            recipientOrPayer: saved.recipientOrPayer,
            account: saved.account,
            status: saved.status,
            note: saved.note,
          },
          ...this.data.cashTransactions.filter((item) => item.id !== canonicalId && item.key !== canonicalId),
        ];
      }
      this.notify();
    }).catch((error: any) => {
      this.data.cashTransactions = this.data.cashTransactions.filter((item) => item.key !== tempKey);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể lưu phiếu thu chi.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    this.logAction('Thêm mới', 'Tài chính', `Lập phiếu ${trx.type}: ${trx.code} (${(Number(trx.amount) || 0).toLocaleString()} ₫)`);
    return newTrx;
  }

  public deleteTransaction(key: string) {
    const previous = [...this.data.cashTransactions];
    this.data.cashTransactions = this.data.cashTransactions.filter((t) => t.id !== key && t.key !== key);
    this.notify();
    financeCashApi.cancel(key).catch((error: any) => {
      this.data.cashTransactions = previous;
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể hủy phiếu thu chi.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
  }

  // 6. Bank Accounts (financeBankAccountsApi)
  public getBankAccounts(): BankAccount[] {
    return [...this.data.bankAccounts];
  }

  public addBankAccount(acc: Omit<BankAccount, 'key'>) {
    if (!acc) return;
    const tempKey = createTempClientKey('bank');
    const newAcc: BankAccount = { ...acc, key: tempKey };
    this.data.bankAccounts = [newAcc, ...this.data.bankAccounts];
    this.notify();
    financeBankAccountsApi.create({
      bankName: acc?.bankName || '',
      accountNumber: acc?.accountNumber || '',
      accountHolder: acc?.accountHolder || '',
      branch: acc?.branch || '',
      balance: acc?.balance || 0,
      status: acc?.status || 'Hoạt động',
    }).then((res) => {
      const saved = res.data?.account;
      this.data.bankAccounts = this.data.bankAccounts.filter((item) => item.key !== tempKey);
      if (saved) {
        const canonicalId = resolveCanonicalEntityId(saved);
        this.data.bankAccounts = [
          {
            id: canonicalId,
            key: canonicalId,
            bankName: saved.bankName || '',
            accountNumber: saved.accountNumber || '',
            accountHolder: saved.accountHolder || '',
            branch: saved.branch || '',
            balance: saved.balance || 0,
            status: saved.status || 'Hoạt động',
          },
          ...this.data.bankAccounts.filter((item) => item.id !== canonicalId && item.key !== canonicalId),
        ];
      }
      this.notify();
    }).catch((error: any) => {
      this.data.bankAccounts = this.data.bankAccounts.filter((item) => item.key !== tempKey);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể thêm tài khoản ngân hàng.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    this.logAction('Thêm mới', 'Tài chính', `Thêm tài khoản ngân hàng: ${acc?.bankName || ''}`);
  }

  // 8. Payroll (Collections: payroll)
  public getPayroll(): PayrollRecord[] {
    return this.getGenericData('payroll');
  }

  // 9. Leave Requests (Collections: leave_requests)
  public getLeaveRequests(): LeaveRequest[] {
    return this.getGenericData('leave_requests');
  }

  public async addLeaveRequest(req: Omit<LeaveRequest, 'key'>) {
    await collectionsApi.create('leave_requests', { ...req, key: generateEntityUuid(), status: 'Chờ duyệt' });
    return this.refreshGenericData('leave_requests');
  }

  public async updateLeaveStatus(key: string, status: 'Đã duyệt' | 'Từ chối') {
    await collectionsApi.update('leave_requests', key, { status });
    return this.refreshGenericData('leave_requests');
  }

  // 10. Assets (Collections: assets) - record-level CRUD
  public getAssets(): AssetRecord[] {
    return this.getGenericData('assets');
  }

  public addAsset(asset: Omit<AssetRecord, 'key'>) {
    const newA = { ...asset, key: generateEntityUuid() };
    void this.persistRecordCreate('assets', newA);
    this.logAction('Thêm mới', 'Tài sản', `Thêm tài sản: ${asset.name} (${asset.code})`);
  }

  public deleteAsset(key: string) {
    void this.persistRecordDelete('assets', key);
  }

  // 11. Meeting Rooms & Bookings (Collections: meeting_rooms, room_bookings) - record-level CRUD
  public getMeetingRooms(): MeetingRoom[] {
    return this.getGenericData('meeting_rooms');
  }

  public getRoomBookings(): RoomBooking[] {
    return this.getGenericData('room_bookings');
  }

  public addRoomBooking(booking: Omit<RoomBooking, 'key'>) {
    const newB = { ...booking, key: generateEntityUuid() };
    void this.persistRecordCreate('room_bookings', newB);
    this.logAction('Đặt phòng', 'Phòng họp', `Đặt phòng ${booking.roomName}: ${booking.meetingTitle}`);
  }

  public cancelRoomBooking(key: string) {
    void this.persistRecordUpdate('room_bookings', key, { status: 'Đã hủy' as const });
  }

  // 12. Workflows (Collections: workflows) - record-level CRUD
  public getWorkflows(): WorkflowItem[] {
    return this.getGenericData('workflows');
  }

  public addWorkflow(wf: Omit<WorkflowItem, 'key'>) {
    const newW = { ...wf, key: generateEntityUuid() };
    void this.persistRecordCreate('workflows', newW);
    this.logAction('Tạo quy trình', 'Quy trình', `Tạo yêu cầu: ${wf.title}`);
  }

  public updateWorkflowStatus(key: string, status: 'Đã phê duyệt' | 'Bị từ chối') {
    void this.persistRecordUpdate('workflows', key, { status });
    this.logAction('Phê duyệt', 'Quy trình', `Duyệt quy trình key ${key} -> ${status}`);
  }

  // 13. Tickets (Collections: tickets)
  public getTickets(): HelpdeskTicket[] {
    return this.getGenericData('tickets');
  }

  public addTicket(ticket: Omit<HelpdeskTicket, 'key'>): Promise<HelpdeskTicket> {
    const key = String(ticket.code || '').trim();
    if (!key) return Promise.reject(new Error('Ticket thiếu mã để lưu.'));
    return this.createGenericRecord('tickets', { ...ticket, key });
  }

  public updateTicketStatus(key: string, status: 'Đang xử lý' | 'Đã hoàn thành'): Promise<HelpdeskTicket> {
    return this.transitionTicket(key, status);
  }

  // 14. Plans (Collections: plans) - record-level CRUD
  public getPlans(): PlanItem[] {
    return this.getGenericData('plans');
  }

  public addPlan(plan: Omit<PlanItem, 'key'>) {
    const newP = { ...plan, key: generateEntityUuid() };
    void this.persistRecordCreate('plans', newP);
  }

  // 15. Audit Logs (auditLogsApi)
  public getAuditLogs(): AuditLog[] {
    return [...this.data.auditLogs];
  }

  // 16. Employee Portal Profile
  public getEmployeeProfile(): any {
    const stored = this.getGenericData('employee_my_profile');
    if (stored && stored.length > 0) return stored[0];
    return {
      code: '',
      name: '',
      avatar: '',
      title: '',
      position: '',
      department: '',
      unit: '',
      email: '',
      phone: '',
      joinDate: '',
      manager: '',
      idNumber: '',
      taxCode: '',
      insuranceNumber: '',
      bankName: '',
      bankAccount: '',
      address: '',
      status: 'Đang làm việc',
    };
  }

  public updateEmployeeProfile(profile: any) {
    const existing = this.getGenericData('employee_my_profile')[0];
    const existingKey = resolveCollectionRecordKey(existing);
    if (existingKey) {
      void this.persistRecordUpdate('employee_my_profile', existingKey, profile);
    } else {
      void this.persistRecordCreate('employee_my_profile', { ...profile, key: profile?.key || 'self-profile' });
    }
    this.logAction('Cập nhật hồ sơ cá nhân', 'Nhân viên', `Cập nhật thông tin nhân viên ${profile.name || ''}`);
  }

  public getEmployeeTimesheets(): any[] {
    return this.getGenericData('employee_timesheets');
  }

  public async addEmployeeCheckin(type: 'in' | 'out'): Promise<any[]> {
    await attendanceApi.checkIn(type);
    return this.refreshGenericData('employee_timesheets');
  }

  public getEmployeeLeaves(): any[] {
    return this.getLeaveRequests();
  }

  public async addEmployeeLeave(leave: any): Promise<any[]> {
    await collectionsApi.create('leave_requests', {
      ...leave,
      key: generateEntityUuid(),
      code: leave.code || `NP-${generateShortCode()}`,
      status: 'Chờ duyệt',
      leaveType: leave.type || leave.leaveType || 'Nghỉ phép năm',
      startDate: leave.fromDate || leave.startDate || '',
      endDate: leave.toDate || leave.endDate || '',
      daysCount: Number(leave.days ?? leave.daysCount),
    });
    return this.refreshGenericData('leave_requests');
  }

  public getEmployeeOvertime(): any[] {
    return this.getGenericData('attendance_overtime');
  }

  public async addEmployeeOvertime(ot: any): Promise<any[]> {
    await collectionsApi.create('attendance_overtime', {
      ...ot,
      key: generateEntityUuid(),
      code: ot.code || `OT-${generateShortCode()}`,
      status: 'Chờ phê duyệt',
      otDate: ot.date || ot.otDate || '',
      totalHours: Number(ot.hours ?? ot.totalHours),
      timeRange: ot.fromTime && ot.toTime ? `${ot.fromTime} - ${ot.toTime}` : ot.timeRange || '',
    });
    return this.refreshGenericData('attendance_overtime');
  }

  public async updateOvertimeStatus(key: string, status: 'Đã duyệt OT' | 'Từ chối' | 'Chờ phê duyệt'): Promise<any[]> {
    await collectionsApi.update('attendance_overtime', key, { status });
    return this.refreshGenericData('attendance_overtime');
  }

  public getEmployeePayslips(): any[] {
    return this.getGenericData('employee_payslips');
  }

  // 17. Admin Management API - record-level CRUD
  public getAdminUsers(): any[] {
    return this.getGenericData('admin_users');
  }

  public addAdminUser(user: any) {
    const newUser = { ...user, key: generateEntityUuid(), lastLogin: 'Chưa đăng nhập', status: 'Hoạt động' };
    void this.persistRecordCreate('admin_users', newUser);
    this.logAction('Tạo tài khoản quản trị', 'Quản trị', `Tạo tài khoản mới ${user.username} (${user.role})`);
    return this.getAdminUsers();
  }

  public toggleAdminUserStatus(key: string) {
    const current = this.getAdminUsers().find((u) => u.id === key || u.key === key);
    const nextStatus = current?.status === 'Hoạt động' ? 'Khóa tạm thời' : 'Hoạt động';
    void this.persistRecordUpdate('admin_users', key, { status: nextStatus });
    this.logAction('Đổi trạng thái tài khoản', 'Quản trị', `Cập nhật trạng thái người dùng key: ${key}`);
    return this.getAdminUsers();
  }

  public getAdminRoles(): any[] {
    return this.getGenericData('admin_roles');
  }

  // 18. Notification Center API (notificationsApi)
  public getNotifications(): AppNotification[] {
    return [...this.data.notifications];
  }

  public async refreshNotifications(): Promise<AppNotification[]> {
    try {
      const res = await notificationsApi.getAll();
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      this.data.notifications = rows.map((n: any) => {
        const canonicalId = resolveCanonicalEntityId(n);
        return {
          id: canonicalId,
          key: canonicalId,
          title: n.title || '',
          message: n.message || '',
          type: n.type || 'system',
          link: n.link || '',
          read: Boolean(n.read ?? !n.unread),
          unread: Boolean(n.unread ?? !n.read),
          time: n.time || '',
          createdAt: n.createdAt || n.created_at || '',
        };
      });
      this.notify();
    } catch {
      // Keep current cached notifications if network fetch transiently fails
    }
    return [...this.data.notifications];
  }

  public markNotificationAsRead(id: string): AppNotification[] {
    this.data.notifications = this.data.notifications.map((n) => ((n.id === id || n.key === id) ? { ...n, unread: false, read: true } : n));
    notificationsApi.markRead(id).catch(() => {});
    return [...this.data.notifications];
  }

  public markAllNotificationsAsRead(): AppNotification[] {
    this.data.notifications = this.data.notifications.map((n) => ({ ...n, unread: false, read: true }));
    notificationsApi.markAllRead().catch(() => {});
    return [...this.data.notifications];
  }

  public deleteNotification(id: string): AppNotification[] {
    this.data.notifications = this.data.notifications.filter((n) => n.id !== id && n.key !== id);
    notificationsApi.remove(id).catch(() => {});
    return [...this.data.notifications];
  }

  public clearAllNotifications(): AppNotification[] {
    this.data.notifications = [];
    notificationsApi.clearAll().catch(() => {});
    return [];
  }

  public addNotification(notif: Omit<AppNotification, 'id' | 'time'>): AppNotification[] {
    const tempKey = createTempClientKey('notif');
    const newN: AppNotification = {
      ...notif,
      id: tempKey,
      key: tempKey,
      time: 'Vừa xong',
      unread: true,
      read: false,
    };
    this.data.notifications = [newN, ...this.data.notifications];
    notificationsApi.create({
      title: notif.title,
      message: notif.message,
      type: notif.type,
      link: notif.link,
    }).then((res) => {
      const saved = res.data?.notification;
      this.data.notifications = this.data.notifications.filter((n) => n.id !== tempKey);
      if (saved) {
        const canonicalId = resolveCanonicalEntityId(saved);
        this.data.notifications = [
          {
            id: canonicalId,
            key: canonicalId,
            title: saved.title,
            message: saved.message,
            type: saved.type,
            link: saved.link,
            read: saved.read,
            unread: saved.unread,
            time: saved.time,
            createdAt: saved.createdAt,
          },
          ...this.data.notifications.filter((n) => n.id !== canonicalId),
        ];
      }
      this.notify();
    }).catch(() => {
      this.data.notifications = this.data.notifications.filter((n) => n.id !== tempKey);
      this.notify();
    });
    return [...this.data.notifications];
  }

  // 19. Contract Templates
  public getContractTemplates(): ContractTemplate[] {
    const stored = this.getGenericData('contract_templates');
    if (stored && stored.length > 0) return stored;
    return [];
  }

  public saveContractTemplates(list: ContractTemplate[]): void {
    this.saveGenericData('contract_templates', list);
    this.logAction('Cập nhật', 'Mẫu hợp đồng', `Đã lưu ${list.length} mẫu hợp đồng`);
  }

  // 20. Enterprise Contracts
  public getEnterpriseContracts(): any[] {
    return this.getGenericData('enterprise_contracts');
  }

  public saveEnterpriseContracts(list: any[]): void {
    this.saveGenericData('enterprise_contracts', list);
  }

  public getEmployeeContracts(): any[] {
    return this.getEnterpriseContracts();
  }

  public getEmployeeProposals(): any[] {
    return this.getGenericData('employee_proposals');
  }

  public addEmployeeProposal(proposal: any) {
    const newProposal = {
      ...proposal,
      key: generateEntityUuid(),
      code: `KN-${generateShortCode(4)}`,
      status: 'Chờ duyệt',
      date: new Date().toISOString().replace('T', ' ').substring(0, 16),
      approver: 'Chưa phân công',
    };
    void this.persistRecordCreate('employee_proposals', newProposal);
    this.logAction('Tạo kiến nghị', 'Nhân viên', `Gửi kiến nghị: ${proposal.title}`);
    return this.getEmployeeProposals();
  }

  public getEmployeeAssets(): any[] {
    return this.getGenericData('employee_assets');
  }

  public requestEmployeeAssetAction(assetKey: string, actionType: string, note: string) {
    void this.persistRecordUpdate('employee_assets', assetKey, {
      status: actionType === 'report' ? 'Báo hỏng - Đang xử lý' : 'Đang yêu cầu bàn giao',
      lastActionNote: note,
      lastActionDate: new Date().toISOString().slice(0, 10),
    });
    this.logAction('Yêu cầu tài sản', 'Nhân viên', `Thực hiện ${actionType} cho tài sản key: ${assetKey}`);
    return this.getEmployeeAssets();
  }

  public async signEmployeePayslip(monthKey: string, signerName: string) {
    const list = this.getEmployeePayslips();
    const current = list.find(item => item.id === monthKey || item.key === monthKey);
    if (!current) throw new Error('Không tìm thấy phiếu lương.');
    if (!signerName.trim()) throw new Error('Không xác định được người xác nhận.');
    const patch = {
      signedStatus: 'Đã xác nhận',
      signedDate: new Date().toISOString(),
      signerName,
    };
    await collectionsApi.update('employee_payslips', monthKey, patch);
    const updated = list.map((item) => {
      if (item === current) {
        return {
          ...item,
          ...patch,
        };
      }
      return item;
    });
    this.genericCache.set('employee_payslips', updated);
    saveToStorage('employee_payslips', updated, this.getEffectiveNamespace());
    this.notify();
    this.logAction('Xác nhận phiếu lương', 'Nhân viên', `Xác nhận phiếu lương: ${monthKey}`);
    return updated;
  }

  public getEmployeeBankAccount(employeeIdentifier?: string): any {
    const accounts = this.getEmployeeBankAccounts();
    if (employeeIdentifier) {
      const byIdPrimary = accounts.find((a) => a?.employeeId === employeeIdentifier && a?.isPrimary);
      if (byIdPrimary) return byIdPrimary;
      const byId = accounts.find((a) => a?.employeeId === employeeIdentifier);
      if (byId) return byId;
      const match = accounts.find((a) => a?.employeeCode === employeeIdentifier && a?.isPrimary)
        || accounts.find((a) => a?.employeeCode === employeeIdentifier);
      if (match) return match;
    }
    return accounts.find((a) => a?.isPrimary) || accounts[0] || null;
  }

  public getEmployeeBankAccounts(): any[] {
    const data = this.getGenericData('employee_bank_accounts');
    return Array.isArray(data) ? data.filter(Boolean) : [];
  }

  public saveEmployeeBankAccount(bankData: any, isEmployee: boolean = false): any[] {
    if (!bankData) return this.getEmployeeBankAccounts();
    const list = this.getEmployeeBankAccounts();
    const existing = list.find((acc) => acc && (
      (bankData.id && !isTempClientKey(bankData.id) && acc.id === bankData.id)
      || (bankData.key && !isTempClientKey(bankData.key) && acc.key === bankData.key)
      || (bankData.accountNumber && acc.accountNumber === bankData.accountNumber && (!bankData.employeeId || !acc.employeeId || acc.employeeId === bankData.employeeId))
    ));
    const normStatus = bankData.status === 'verified' || bankData.status === 'Đã duyệt'
      ? 'Đã duyệt'
      : bankData.status === 'rejected' || bankData.status === 'Từ chối'
      ? 'Từ chối'
      : (isEmployee ? 'Chờ duyệt' : (bankData.status || 'Đã duyệt'));

    if (existing) {
      const targetKey = resolveCollectionRecordKey(existing);
      void this.persistRecordUpdate('employee_bank_accounts', targetKey, {
        ...bankData,
        status: normStatus,
        updatedAt: new Date().toISOString(),
      });
    } else {
      const canonicalKey = (bankData.key && !isTempClientKey(bankData.key)) ? bankData.key : `ba-${generateEntityUuid()}`;
      const newAcc = {
        ...bankData,
        key: canonicalKey,
        status: normStatus,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      void this.persistRecordCreate('employee_bank_accounts', newAcc);
    }
    return this.getEmployeeBankAccounts();
  }

  public approveEmployeeBankAccount(id: string): any[] {
    void this.persistRecordUpdate('employee_bank_accounts', id, { status: 'Đã duyệt', approvedAt: new Date().toISOString() });
    return this.getEmployeeBankAccounts();
  }

  public rejectEmployeeBankAccount(id: string, reason?: string): any[] {
    void this.persistRecordUpdate('employee_bank_accounts', id, { status: 'Từ chối', rejectReason: reason || 'Thông tin tài khoản không hợp lệ' });
    return this.getEmployeeBankAccounts();
  }

  public deleteEmployeeBankAccount(id: string): any[] {
    void this.persistRecordDelete('employee_bank_accounts', id);
    return this.getEmployeeBankAccounts();
  }

  public getAdminSessions(): any[] {
    return this.getGenericData('admin_sessions');
  }

  public getAdminBackups(): any[] {
    return this.getGenericData('admin_backups');
  }

  public createAdminBackup(name: string) {
    const newBackup = {
      key: generateEntityUuid(),
      code: `BK-${generateShortCode()}`,
      name: name || `Full_Backup_${new Date().toISOString().slice(0, 10)}`,
      type: 'Tự động và Thủ công',
      size: '',
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      status: 'Đang chờ máy chủ xác nhận',
    };
    void this.persistRecordCreate('admin_backups', newBackup);
    this.logAction('Sao lưu dữ liệu', 'Hệ thống', `Tạo bản sao lưu: ${newBackup.name}`);
    return this.getAdminBackups();
  }

  public getAllEmployeeDigisigs(): any[] {
    return this.getGenericData('employee_digisigs');
  }

  public getEmployeeDigisig(employeeIdentifier: string, fallbackEmployeeCode?: string): any | null {
    const target = String(employeeIdentifier || '').trim();
    const fallbackCode = String(fallbackEmployeeCode || '').trim();
    if (!target && !fallbackCode) return null;
    const list = this.getAllEmployeeDigisigs();
    return (
      (target ? list.find((d) => d && d.employeeId && String(d.employeeId).trim() === target) : undefined) ||
      (target ? list.find((d) => d && d.employeeCode && String(d.employeeCode).trim() === target) : undefined) ||
      (fallbackCode ? list.find((d) => d && d.employeeCode && String(d.employeeCode).trim() === fallbackCode) : undefined) ||
      null
    );
  }

  public saveEmployeeDigisig(digisigData: any): any {
    const list = this.getAllEmployeeDigisigs();
    const targetEmployeeId = String(digisigData?.employeeId || '').trim();
    const targetEmployeeCode = String(digisigData?.employeeCode || '').trim();
    const existing = list.find((d) => {
      if (!d) return false;
      if (targetEmployeeId && d.employeeId && String(d.employeeId).trim() === targetEmployeeId) return true;
      if (targetEmployeeCode && d.employeeCode && String(d.employeeCode).trim() === targetEmployeeCode) return true;
      return false;
    });
    if (existing) {
      const targetKey = resolveCollectionRecordKey(existing);
      void this.persistRecordUpdate('employee_digisigs', targetKey, { ...digisigData, updatedAt: new Date().toISOString() });
    } else {
      const record = { ...digisigData, key: digisigData?.key || targetEmployeeId || generateEntityUuid(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      void this.persistRecordCreate('employee_digisigs', record);
    }
    return digisigData;
  }

  public revokeEmployeeDigisig(employeeIdentifier: string, reason: string = 'Thu hồi bởi Quản trị viên'): any[] {
    const target = String(employeeIdentifier || '').trim();
    const list = this.getAllEmployeeDigisigs();
    const matched = list.find((d) => d && (String(d.employeeId || '').trim() === target || String(d.employeeCode || '').trim() === target));
    if (matched) {
      void this.persistRecordUpdate('employee_digisigs', resolveCollectionRecordKey(matched), { status: 'revoked', revokeReason: reason });
    }
    return this.getAllEmployeeDigisigs();
  }

  /** Lưu mẫu chữ ký và chỉ trả về khi máy chủ đã xác nhận; ném lỗi nếu bị từ chối hoặc người dùng hủy xác thực passkey. */
  public async saveEmployeeSignatureVisual(employeeIdentifier: string, signatureImage: string, signatureType: 'draw' | 'font' | 'upload', signatureText?: string, employeeId?: string): Promise<any> {
    const existing = this.getEmployeeDigisig(employeeId || employeeIdentifier, employeeIdentifier);
    const patch = {
      ...(employeeId ? { employeeId } : {}),
      employeeCode: existing?.employeeCode || employeeIdentifier,
      signatureImage,
      signatureType,
      signatureText: signatureText || existing?.signatureText,
      updatedAt: new Date().toISOString(),
    };
    if (existing) {
      const targetKey = resolveCollectionRecordKey(existing);
      return await this.persistRecordUpdate('employee_digisigs', targetKey, patch, { throwOnError: true });
    }
    const record = {
      ...patch,
      key: employeeId || generateEntityUuid(),
      createdAt: new Date().toISOString(),
    };
    return await this.persistRecordCreate('employee_digisigs', record, { throwOnError: true });
  }

  public updateEmployeeSignatureVisual(employeeIdentifier: string, signatureImage: string, signatureType: 'draw' | 'font' | 'upload', signatureText?: string, employeeId?: string): any {
    const current = this.getEmployeeDigisig(employeeId || employeeIdentifier, employeeIdentifier) || {
      ...(employeeId ? { employeeId } : {}),
      employeeCode: employeeIdentifier,
    };
    const updated = {
      ...current,
      ...(employeeId ? { employeeId } : {}),
      signatureImage,
      signatureType,
      signatureText: signatureText || current.signatureText,
      updatedAt: new Date().toISOString(),
    };
    return this.saveEmployeeDigisig(updated);
  }

  public getEmployeePasskey(employeeIdentifier: string): any {
    const list = this.getGenericData('employee_passkeys');
    return list.find((p) => p?.employeeId === employeeIdentifier || p?.employeeCode === employeeIdentifier) || null;
  }

  public saveEmployeePasskey(employeeCode: string, _pin: string, deviceType: string = 'Windows Hello / Touch ID và Khóa bảo mật FIDO2'): any {
    const list = this.getGenericData('employee_passkeys');
    const existing = list.find((p) => p.employeeCode === employeeCode);
    const passkeyObj = {
      employeeCode,
      pinHash: '',
      deviceType,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (existing) {
      void this.persistRecordUpdate('employee_passkeys', resolveCollectionRecordKey(existing), passkeyObj);
    } else {
      void this.persistRecordCreate('employee_passkeys', { ...passkeyObj, key: generateEntityUuid() });
    }
    return passkeyObj;
  }

  public getEmployeeSigningLogs(employeeIdentifier: string): any[] {
    const all = this.getGenericData('employee_signing_logs');
    if (!employeeIdentifier) return all;
    return all.filter((l) => l.employeeId === employeeIdentifier || l.employeeCode === employeeIdentifier);
  }

  public logDigitalSigning(employeeCode: string, docName: string, docType: string, passkeyVerified: boolean = true) {
    const newLog = {
      key: `LOG-${generateEntityUuid()}`,
      employeeCode,
      docName,
      docType,
      passkeyVerified,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      ip: '',
      status: 'Thành công',
    };
    void this.persistRecordCreate('employee_signing_logs', newLog);
  }

  public getEmployeeProfileUpdateRequests(employeeId?: string): EmployeeProfileUpdateRequest[] {
    const all = this.getGenericData('profile_update_requests') as EmployeeProfileUpdateRequest[];
    if (!employeeId) return all;
    return all.filter((r) => r.employeeId === employeeId);
  }

  public getActiveEmployeeProfileUpdateRequest(employeeId?: string): EmployeeProfileUpdateRequest | null {
    const requests = this.getEmployeeProfileUpdateRequests(employeeId);
    return requests.find((r) => r.status === 'pending') || null;
  }

  public createEmployeeProfileUpdateRequest(req: Omit<EmployeeProfileUpdateRequest, 'id' | 'createdAt' | 'status'>): EmployeeProfileUpdateRequest {
    const reqKey = `PUR-${generateEntityUuid()}`;
    const newReq: EmployeeProfileUpdateRequest = {
      ...req,
      id: reqKey,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      status: 'pending',
    };
    void this.persistRecordCreate('profile_update_requests', { ...newReq, key: reqKey });
    return newReq;
  }

  public resolveEmployeeProfileUpdateRequest(id: string): void {
    void this.persistRecordUpdate('profile_update_requests', id, { status: 'completed' as const });
  }

  public resetEmployeeProfileSections(employeeId: string, sectionsToReset: string[]): any {
    this.logAction('Đặt lại hồ sơ', 'Nhân sự', `Đặt lại các mục hồ sơ: ${sectionsToReset.join(', ')} cho nhân viên ${employeeId}`);
  }

  // 24. Enterprise Tasks (tasksApi)
  public getEnterpriseTasks(): any[] {
    return this.getGenericData('enterprise_tasks');
  }

  public saveEnterpriseTasks(tasks: any[]): void {
    this.saveGenericData('enterprise_tasks', tasks);
  }

  public createEnterpriseTask(data: any): any {
    const tempKey = createTempClientKey('task');
    const list = this.getEnterpriseTasks();
    const newTask = {
      ...data,
      key: tempKey,
      id: tempKey,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      subtasks: data.subtasks || [],
      comments: [],
      activities: [],
      reports: [],
    };
    this.genericCache.set('enterprise_tasks', [newTask, ...list]);
    this.notify();
    tasksApi.create({
      taskTitle: data.taskTitle,
      description: data.description,
      projectName: data.projectName,
      assigneeId: data.assigneeId,
      priority: data.priority,
      dueDate: data.dueDate,
    }).then((res) => {
      const saved = res.data?.task;
      const current = this.getEnterpriseTasks().filter((t) => t.key !== tempKey && t.id !== tempKey);
      if (saved) {
        const canonicalId = resolveCanonicalEntityId(saved);
        this.genericCache.set('enterprise_tasks', [
          { ...saved, id: canonicalId, key: canonicalId },
          ...current.filter((t) => t.id !== canonicalId && t.key !== canonicalId),
        ]);
      } else {
        this.genericCache.set('enterprise_tasks', current);
      }
      this.notify();
    }).catch((error: any) => {
      const current = this.getEnterpriseTasks().filter((t) => t.key !== tempKey && t.id !== tempKey);
      this.genericCache.set('enterprise_tasks', current);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể tạo công việc mới.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    return newTask;
  }

  public updateEnterpriseTask(id: string, patch: any): any {
    const list = this.getEnterpriseTasks();
    const updated = list.map((t) => (t.id === id || t.key === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t));
    this.genericCache.set('enterprise_tasks', updated);
    this.notify();
    tasksApi.update(id, patch).catch((error: any) => {
      this.genericCache.set('enterprise_tasks', list);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể cập nhật công việc.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    return updated.find((t) => t.id === id || t.key === id);
  }

  public addEnterpriseTaskComment(taskId: string, content: string): any {
    const currentUser = readStoredSessionUser();
    const list = this.getEnterpriseTasks();
    const comment = {
      key: createTempClientKey('comment'),
      author: String(currentUser?.name || '').trim() || 'Người dùng',
      content,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };
    const updated = list.map((t) => (t.id === taskId || t.key === taskId ? { ...t, comments: [...(t.comments || []), comment] } : t));
    this.genericCache.set('enterprise_tasks', updated);
    this.notify();
    tasksApi.addComment(taskId, content).then((res) => {
      if (res.data?.task) {
        const saved = res.data.task;
        const canonicalId = resolveCanonicalEntityId(saved);
        this.genericCache.set(
          'enterprise_tasks',
          this.getEnterpriseTasks().map((t) => (t.id === taskId || t.key === taskId || t.id === canonicalId ? saved : t)),
        );
        this.notify();
      }
    }).catch((error: any) => {
      this.genericCache.set('enterprise_tasks', list);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể gửi bình luận.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    return comment;
  }

  public addEnterpriseTaskReport(taskId: string, report: any): any {
    const currentUser = readStoredSessionUser();
    const list = this.getEnterpriseTasks();
    const reportItem = {
      key: createTempClientKey('report'),
      author: report.author || String(currentUser?.name || '').trim() || 'Người dùng',
      content: report.content || '',
      progress: report.progress ?? 0,
      status: report.status || 'Đang thực hiện',
      attachments: Array.isArray(report.attachments) ? report.attachments : [],
      createdAt: new Date().toISOString(),
    };
    let updatedTask: any = null;
    const updated = list.map((t) => {
      if (t.id === taskId || t.key === taskId || t.taskCode === taskId) {
        const existingReports = Array.isArray(t.reports) ? t.reports : [];
        updatedTask = {
          ...t,
          progress: report.progress ?? t.progress,
          status: report.status ?? t.status,
          reports: [reportItem, ...existingReports],
          activities: [
            {
              key: createTempClientKey('activity'),
              actor: report.author || String(currentUser?.name || '').trim() || 'Người dùng',
              content: 'Đã gửi báo cáo công việc.',
              createdAt: new Date().toISOString(),
            },
            ...(Array.isArray(t.activities) ? t.activities : []),
          ],
        };
        return updatedTask;
      }
      return t;
    });
    this.genericCache.set('enterprise_tasks', updated);
    this.notify();
    tasksApi.addReport(taskId, report).then((res) => {
      if (res.data?.task) {
        const saved = res.data.task;
        const canonicalId = resolveCanonicalEntityId(saved);
        this.genericCache.set(
          'enterprise_tasks',
          this.getEnterpriseTasks().map((t) => (t.id === taskId || t.key === taskId || t.id === canonicalId ? saved : t)),
        );
        this.notify();
      }
    }).catch((error: any) => {
      this.genericCache.set('enterprise_tasks', list);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể gửi báo cáo công việc.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
    return updatedTask || reportItem;
  }

  public deleteEnterpriseTask(id: string): void {
    const list = this.getEnterpriseTasks();
    const updated = list.filter((t) => t.id !== id && t.key !== id);
    this.genericCache.set('enterprise_tasks', updated);
    this.notify();
    tasksApi.remove(id).catch((error: any) => {
      this.genericCache.set('enterprise_tasks', list);
      this.notify();
      const detail = error?.response?.data?.message || error?.message || 'Không thể xóa công việc.';
      this.saveFailureListeners.forEach((listener) => listener(detail));
    });
  }

  // =========================================================================
  // DROPDOWN MENU CONFIGURATION (admin/drop-menu)
  // =========================================================================
  public static readonly DEFAULT_DROPDOWN_GROUPS: DropdownGroup[] = [
    {
      key: 'positions',
      title: 'Chức danh đảm nhiệm',
      description: 'Cấu hình danh mục chức vụ, vị trí công tác của nhân sự trong toàn công ty.',
      icon: 'IdcardOutlined',
      defaultOptions: DEFAULT_POSITION_OPTIONS,
    },
    {
      key: 'proposal_categories',
      title: 'Hạng mục kiến nghị',
      description: 'Kinh phí gợi ý khi nhân viên chọn hạng mục. Nhân viên có thể sửa trước khi gửi.',
      defaultOptions: [
        'AI, phần mềm và dịch vụ', 'Trang thiết bị & cơ sở vật chất', 'Chi phí & công tác',
        'Đào tạo & phát triển', 'Cải tiến quy trình', 'Phúc lợi & môi trường làm việc', 'Khác',
      ].map((name, index) => ({ id: `proposal-category-${index + 1}`, name, order: index + 1, isActive: true })),
    },
    {
      key: 'work_statuses',
      title: 'Trạng thái làm việc',
      description: 'Cấu hình trạng thái lao động của nhân sự: Chính thức, Thử việc, Đã nghỉ...',
      icon: 'CheckCircleOutlined',
      defaultOptions: DEFAULT_WORK_STATUS_OPTIONS,
    },
    {
      key: 'contract_types',
      title: 'Phân loại hợp đồng',
      description: 'Cấu hình các loại hợp đồng lao động, thử việc, cố vấn và dịch vụ B2B.',
      icon: 'FileTextOutlined',
      defaultOptions: DEFAULT_CONTRACT_TYPE_OPTIONS,
    },
    {
      key: 'leave_types',
      title: 'Loại nghỉ phép',
      description: 'Cấu hình các loại đơn xin nghỉ: Phép năm, Nghỉ không lương, Nghỉ ốm...',
      icon: 'CalendarOutlined',
      defaultOptions: DEFAULT_LEAVE_TYPE_OPTIONS,
    },
    {
      key: 'academic_levels',
      title: 'Trình độ học vấn',
      description: 'Cấu hình các bậc học vấn: Tiến sĩ, Thạc sĩ, Đại học, Cao đẳng, Trung cấp...',
      icon: 'ReadOutlined',
      defaultOptions: DEFAULT_ACADEMIC_LEVEL_OPTIONS,
    },
    {
      key: 'job_ranks',
      title: 'Cấp bậc nhân sự',
      description: 'Cấu hình phân cấp chức bậc theo tiêu chuẩn quản trị nhân sự.',
      icon: 'ApartmentOutlined',
      defaultOptions: DEFAULT_JOB_RANK_OPTIONS,
    },
    {
      key: 'asset_categories',
      title: 'Phân loại tài sản',
      description: 'Cấu hình danh mục trang thiết bị, máy tính, nội thất và công cụ làm việc.',
      icon: 'AppstoreOutlined',
      defaultOptions: DEFAULT_ASSET_CATEGORY_OPTIONS,
    },
  ];

  public getDropdownGroups(): DropdownGroup[] {
    return DataService.DEFAULT_DROPDOWN_GROUPS;
  }

  public getDropdownOptions(groupKey: string): DropdownOptionItem[] {
    const raw = this.getGenericData(`dropdown_${groupKey}`);
    if (!raw || raw.length === 0) {
      return this.getDropdownDefaults(groupKey);
    }
    return [...raw].sort((a, b) => (a.order || 99) - (b.order || 99));
  }

  public async fetchDropdownOptions(groupKey: string, seedDefaults = false): Promise<DropdownOptionItem[]> {
    const key = `dropdown_${groupKey}`;
    const namespace = this.getEffectiveNamespace();
    try {
      const response = await collectionsApi.get<DropdownOptionItem>(key, { limit: 500, sort: 'order', order: 'asc' });
      const rows = [...(response.data?.data || [])].sort((a, b) => (a.order || 99) - (b.order || 99));
      if (rows.length > 0) {
        this.genericCache.set(key, rows);
        saveToStorage(key, rows, namespace);
        return rows;
      }
      const defaults = this.getDropdownDefaults(groupKey);
      if (seedDefaults && defaults.length > 0) {
        const saved = await collectionsApi.replace(key, defaults);
        const initialized = saved.data?.data;
        if (!Array.isArray(initialized)) throw new Error('Máy chủ không trả về danh mục đã khởi tạo.');
        this.genericCache.set(key, initialized);
        saveToStorage(key, initialized, namespace);
        this.notify();
        return initialized;
      }
      this.genericCache.set(key, defaults);
      saveToStorage(key, defaults, namespace);
      return defaults;
    } catch (error) {
      if (seedDefaults) throw error;
    }

    const cached = this.getGenericData(key);
    if (cached.length > 0) return cached;
    return this.getDropdownDefaults(groupKey);
  }

  public async saveDropdownOption(groupKey: string, option: DropdownOptionItem): Promise<DropdownOptionItem[]> {
    const key = `dropdown_${groupKey}`;
    const current = this.getDropdownOptions(groupKey);
    const existingIndex = current.findIndex((o) => o.id === option.id);
    const codeValue = option.code != null ? String(option.code).trim() : '';
    const payload = { ...option, code: codeValue };
    const response = existingIndex >= 0
      ? await collectionsApi.update<DropdownOptionItem>(key, option.id, payload)
      : await collectionsApi.create<DropdownOptionItem>(key, payload);
    const saved = response.data?.record;
    if (!saved || typeof saved !== 'object') throw new Error('Máy chủ không trả về mục danh mục đã lưu.');
    let updated: DropdownOptionItem[];
    if (existingIndex >= 0) {
      updated = [...current];
      updated[existingIndex] = saved;
    } else {
      updated = [...current, saved];
    }
    this.genericCache.set(key, updated);
    saveToStorage(key, updated, this.getEffectiveNamespace());
    this.notify();
    return updated;
  }

  public async deleteDropdownOption(groupKey: string, id: string): Promise<DropdownOptionItem[]> {
    const key = `dropdown_${groupKey}`;
    await collectionsApi.remove(key, id);
    const current = this.getDropdownOptions(groupKey);
    const updated = current.filter((o) => o.id !== id);
    this.genericCache.set(key, updated);
    saveToStorage(key, updated, this.getEffectiveNamespace());
    this.notify();
    return updated;
  }

  public async resetDropdownDefaults(groupKey: string): Promise<DropdownOptionItem[]> {
    const key = `dropdown_${groupKey}`;
    const defaults = this.getDropdownDefaults(groupKey);
    const response = await collectionsApi.replace(key, defaults);
    const saved = response.data?.data;
    if (!Array.isArray(saved)) throw new Error('Máy chủ không xác nhận danh mục mặc định.');
    this.genericCache.set(key, saved);
    saveToStorage(key, saved, this.getEffectiveNamespace());
    this.notify();
    return saved;
  }

  private getDropdownDefaults(groupKey: string): DropdownOptionItem[] {
    const group = DataService.DEFAULT_DROPDOWN_GROUPS.find((item) => item.key === groupKey);
    return (group?.defaultOptions || []).map((item) => ({ ...item }));
  }

  public getPositionsList(): string[] {
    const options = this.getDropdownOptions('positions');
    return options.filter((o) => o.isActive !== false).map((o) => o.name);
  }

  public getOrgUnitsList(): string[] {
    const units = this.getGenericData('business_org_units');
    const stored = (Array.isArray(units) ? units : [])
      .filter((u: any) => u?.status !== 'Tạm ngưng' && u?.name)
      .map((u: any) => String(u.name).trim())
      .filter(Boolean);
    return Array.from(new Set(stored)).sort((a, b) => a.localeCompare(b, 'vi'));
  }

  public async fetchOrgUnitsList(): Promise<string[]> {
    const namespace = this.getEffectiveNamespace();
    try {
      const response = await collectionsApi.get<any>('business_org_units', { limit: 500, sort: 'name', order: 'asc' });
      const rows = Array.isArray(response.data?.data) ? response.data.data : [];
      this.genericCache.set('business_org_units', rows);
      saveToStorage('business_org_units', rows, namespace);
      const stored = rows
        .filter((u: any) => u?.status !== 'Tạm ngưng' && u?.name)
        .map((u: any) => String(u.name).trim())
        .filter(Boolean);
      return Array.from(new Set(stored)).sort((a, b) => a.localeCompare(b, 'vi'));
    } catch {
      return [];
    }
  }

  public getDepartmentsList(): string[] {
    return this.getOrgUnitsList();
  }
}

export interface DropdownOptionItem {
  defaultAmount?: number | null;
  id: string;
  name: string;
  code?: string;
  department?: string;
  positionGroup?: string;
  title?: string;
  color?: string;
  order?: number;
  description?: string;
  isActive?: boolean;
}

export interface DropdownGroup {
  key: string;
  title: string;
  description: string;
  icon?: string;
  defaultOptions: DropdownOptionItem[];
}

export const dataService = new DataService();
