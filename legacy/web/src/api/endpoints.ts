import api from './axios';

export interface AccountSessionInfo { loginTime: string; ip: string; userAgent: string; method: string; mfaVerified: boolean }
export interface AccountOverview { role: 'ADMIN' | 'USER'; roleName: string; twoFactorEnabled: boolean; passkeyCount: number; securityPinConfigured: boolean; currentSession: AccountSessionInfo | null; previousLogin: AccountSessionInfo | null; activeSessions: number }
export interface AccountActivity { key: string; timestamp: string; action: string; module: string; resourceId: string; detail: string }
export const authApi = {
  login:          (email: string, password: string) => api.post('/auth/login', { email, password }),
  loginGoogle:    (data?: any)                      => api.post('/auth/google', data || {}),
  verifyMfaLogin: (challengeToken: string, code: string) => api.post('/auth/2fa/login', { challengeToken, code }),
  getTwoFactor: () => api.get<{ enabled: boolean; authenticatorConfigured: boolean; backupCodeCount: number }>('/auth/2fa'),
  getSecurityPin: () => api.get<{ configured: boolean; updatedAt: string }>('/auth/security-pin'),
  verifySecurityPin: (pin: string) => api.post<{ verified: boolean }>('/auth/security-pin/verify', {}, { headers: { 'X-Security-Pin': pin } }),
  saveSecurityPin: (data: { pin: string; confirmPin: string; currentPin?: string; currentPassword?: string }) =>
    api.post<{ configured: boolean; updatedAt: string }>('/auth/security-pin', data),
  beginTwoFactorSetup: () => api.post<{ secret: string; otpauthUrl: string; expiresAt: string }>('/auth/2fa/enrollment'),
  verifyTwoFactorSetup: (code: string) => api.post<{ enabled: boolean; backupCodes: string[] }>('/auth/2fa/enrollment/verify', { code }),
  disableTwoFactor: (code: string) => api.post<{ enabled: boolean }>('/auth/2fa/disable', { code }),
  rotateRecoveryCodes: (code: string) => api.post<{ backupCodes: string[] }>('/auth/2fa/recovery-codes', { code }),
  getGoogleConfig: () => api.get<{ configured: boolean; clientId: string; allowedDomain: string }>('/auth/google/config'),
  logout: (token: string) => api.post<{ loggedOut: boolean }>('/auth/logout', {}, { headers: { Authorization: `Bearer ${token}` } }),
  getProfile:     ()                                 => api.get('/auth/profile'),
  getAccountOverview: () => api.get<AccountOverview>('/auth/account-overview'),
  getActivity: (limit = 200) => api.get<{ data: AccountActivity[] }>('/auth/activity', { params: { limit } }),
  getSessions: () => api.get<{ data: Array<{ key: string; device: string; browser: string; ip: string; loginTime: string; lastActive: string; status: string; current: boolean }> }>('/auth/sessions'),
  revokeSession: (key: string) => api.post<{ revoked: boolean }>(`/auth/sessions/${encodeURIComponent(key)}/revoke`, {}),
  changePassword: (data: { oldPassword?: string; currentPassword?: string; newPassword: string; confirmPassword?: string }) =>
    api.post<{ success: boolean; message: string }>('/auth/change-password', data),
};

export const dashboardApi = {
  getStats: () => api.get<DashboardStatsData>('/dashboard/stats'),
};

export interface DashboardPendingWorkflow {
  key: string;
  id: string;
  code: string;
  title: string;
  requester: string;
  department: string;
  submittedDate: string;
  status: string;
  type: string;
  amount?: number;
}

export interface DashboardAuditItem {
  key: string;
  time: string;
  timestamp: string;
  action: string;
  type: string;
  user: string;
  detail?: string;
}

export interface DashboardStatsData {
  totalUsers: number;
  activeUsers: number;
  totalEmployees: number;
  newEmployeesThisMonth: number;
  monthlyRevenue: number;
  monthlyExpense: number;
  pendingApprovalsCount: number;
  pendingWorkflows: DashboardPendingWorkflow[];
  recentAuditLogs: DashboardAuditItem[];
}

export const usersApi = {
  getAll:  (params?: { page?: number; limit?: number }) => api.get('/users', { params }),
  getOne:  (id: string)            => api.get(`/users/${id}`),
  create:  (data: any)             => api.post('/users', data),
  update:  (id: string, data: any) => api.patch(`/users/${id}`, data),
  remove:  (id: string)            => api.delete(`/users/${id}`),
};

export type EnterpriseEmployee = {
  key: string;
  id: string;
  userId: string;
  code: string;
  employeeCode: string;
  name: string;
  fullName: string;
  email: string;
  phone: string;
  department: string;
  position: string;
  status: 'Chính thức' | 'Thử việc' | 'Đã nghỉ việc';
  joinDate: string;
  salaryBase: number;
  avatar?: string;
  role: 'ADMIN' | 'USER';
  isActive: boolean;
  activationStatus: string;
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
};

export type EmployeePayload = Partial<Omit<EnterpriseEmployee, 'key' | 'id' | 'userId' | 'role' | 'isActive' | 'activationStatus' | 'createdAt' | 'updatedAt'>> & {
  details?: Record<string, unknown>;
};

export const employeesApi = {
  getAll: () => api.get<{ data: EnterpriseEmployee[] }>('/employees'),
  getPage: (params: { page: number; limit: number; q?: string; department?: string; activeOnly?: '1' | '0'; excludeIds?: string }) =>
    api.get<{ data: EnterpriseEmployee[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>('/employees', { params }),
  getOne: (id: string) => api.get<{ employee: EnterpriseEmployee }>(`/employees/${id}`),
  getMyProfile: () => api.get<{ employee: EnterpriseEmployee }>('/employees/me'),
  create: (data: EmployeePayload) => api.post<{ employee: EnterpriseEmployee; user: unknown; delivery: { status: string; message?: string }; expiresAt: string }>('/employees', data),
  update: (id: string, data: EmployeePayload) => api.patch<{ employee: EnterpriseEmployee }>(`/employees/${id}`, data),
  updateMyProfile: (data: EmployeePayload) => api.patch<{ employee: EnterpriseEmployee }>('/employees/me', data),
  retire: (id: string) => api.delete<{ employee: EnterpriseEmployee }>(`/employees/${id}`),
  resendActivation: (id: string) => api.post<{ delivery: { status: string; message?: string }; expiresAt: string }>(`/employees/${id}/activation`),
  changePassword: (id: string, data: { newPassword: string; confirmPassword?: string; password?: string }) => api.post<{ success: boolean; message: string }>(`/employees/${id}/password`, data),
};

export type EmailGatewayConfig = {
  host: string;
  port: number;
  username: string;
  senderEmail: string;
  senderName: string;
  security: 'STARTTLS' | 'SSL';
  portalUrl: string;
  enabled: boolean;
  password?: string;
  passwordConfigured: boolean;
  configured: boolean;
};

export type ActivationEmailTemplate = {
  subject: string;
  heading: string;
  body: string;
  buttonLabel: string;
  footer: string;
};

export interface SystemBroadcastRecord {
  id: string;
  title: string;
  content: string;
  type: 'info' | 'warning' | 'urgent' | 'cybersecurity' | 'maintenance' | 'regulation' | 'policy' | 'account_activation';
  targetType: 'all' | 'employee' | 'unit';
  targetIds: string[];
  targetAudience: string;
  sender: string;
  createdAt: string;
  updatedAt: string;
  channels: string[];
  readCount: number;
  totalRecipients: number;
  inAppSentCount: number;
  emailSentCount: number;
  emailFailedCount: number;
  status: 'Đã gửi' | 'Gửi một phần' | 'Gửi thất bại' | 'Đang xử lý' | 'Nháp' | 'Chưa xác minh';
  source?: 'legacy_local' | 'legacy_collection';
}

export interface SystemBroadcastInput {
  title: string;
  content: string;
  type: SystemBroadcastRecord['type'];
  sender: string;
  targetType: SystemBroadcastRecord['targetType'];
  targetIds: string[];
  channels: string[];
}

export type MarketingProduct = 'email_marketing' | 'marketing_automation';
export type MarketingGoal =
  | 'attract_customers'
  | 'nurture_leads'
  | 'send_email_marketing'
  | 'collect_leads'
  | 'track_behavior'
  | 'automate_customer_care'
  | 'automate_marketing';
export type MarketingOnboarding = {
  key: 'primary-goals';
  primaryProduct: MarketingProduct;
  selectedGoals: MarketingGoal[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
};

export const systemApi = {
  getCompanyProfile: () => api.get<{ profile: CompanyProfile }>('/system/company-profile'),
  getCompanyIdentity: () => api.get<CompanyIdentity>('/system/company-identity'),
  saveCompanyProfile: (profile: CompanyProfile) => api.put<{ profile: CompanyProfile }>('/system/company-profile', profile),
  getGoogleConfig: () => api.get<{ clientKey: string; clientSecret: string; redirectUri: string; allowedDomain: string; enforceGoogleLogin: string; configured: boolean }>('/auth/google/config'),
  saveGoogleConfig: (data: { clientKey: string; redirectUri: string; allowedDomain: string; enforceGoogleLogin: string }) => api.put<{ config: { clientKey: string; clientSecret: string; redirectUri: string; allowedDomain: string; enforceGoogleLogin: string; configured: boolean } }>('/system/google-config', data),
  getEmailConfig: () => api.get<{ config: EmailGatewayConfig }>('/system/email-config'),
  saveEmailConfig: (data: Partial<EmailGatewayConfig> & { password?: string }) => api.put<{ config: EmailGatewayConfig }>('/system/email-config', data),
  testEmailConfig: (recipient?: string) => api.post<{ sent: true }>('/system/email-config/test', { recipient }),
  sendEmail: (data: { to: string | string[]; subject: string; content?: string; text?: string; html?: string; category?: string }) => api.post<{ sent: true; count: number; total: number }>('/system/send-email', data),
  getActivationTemplate: () => api.get<{ template: ActivationEmailTemplate; emailConfigured: boolean }>('/system/notification-templates/account-activation'),
  saveActivationTemplate: (template: ActivationEmailTemplate) => api.put<{ template: ActivationEmailTemplate }>('/system/notification-templates/account-activation', template),
};

export const systemBroadcastsApi = {
  getAll: () => api.get<{ data: SystemBroadcastRecord[] }>('/admin/system/broadcasts'),
  create: (data: SystemBroadcastInput) => api.post<{ broadcast: SystemBroadcastRecord }>('/admin/system/broadcasts', data),
  update: (id: string, data: Pick<SystemBroadcastInput, 'title' | 'content' | 'type' | 'sender'>) =>
    api.patch<{ broadcast: SystemBroadcastRecord }>(`/admin/system/broadcasts/${encodeURIComponent(id)}`, data),
  resend: (id: string) => api.post<{ broadcast: SystemBroadcastRecord }>(`/admin/system/broadcasts/${encodeURIComponent(id)}/resend`),
  delete: (id: string) => api.delete<{ deleted: boolean }>(`/admin/system/broadcasts/${encodeURIComponent(id)}`),
};

export const marketingApi = {
  getOnboarding: () => api.get<{ onboarding: MarketingOnboarding | null }>('/marketing/onboarding'),
  saveOnboarding: (data: { primaryProduct: MarketingProduct; selectedGoals: MarketingGoal[] }) =>
    api.put<{ onboarding: MarketingOnboarding }>('/marketing/onboarding', data),
};

export type CompanyIdentity = { companyName: string; taxCode: string; address: string; representative: string; representativeTitle: string };
export type CompanyProfile = {
  companyName: string; fullName: string; shortName: string; companyCode: string; taxCode: string; businessType: string;
  establishedDate: string; registrationDate: string; registrationNo: string; registrationIssuer: string;
  representative: string; representativeTitle: string; address: string; phone: string; fax: string; email: string; website: string;
  domain: string; timezone: 'Asia/Ho_Chi_Minh' | 'UTC'; currency: 'VND' | 'USD'; bankAccountId: string;
  legalForm: '' | 'private_enterprise' | 'llc_single' | 'llc_multiple' | 'joint_stock' | 'partnership' | 'household_business' | 'cooperative' | 'branch' | 'state_owned_enterprise' | 'public_company' | 'foreign_invested' | 'nonprofit_organization' | 'public_unit' | 'foreign_representative_office' | 'other';
  legalFormOther: string; companySize: '' | 'micro' | 'small' | 'medium' | 'large' | 'not_applicable'; industry: string;
  accountingRegime: '' | 'TT99' | 'TT133' | 'TT132' | 'TT58' | 'TT24' | 'TT71' | 'TT152' | 'other'; accountingRegimeOther: string; cooperativeUsesTT133: boolean;
  accountingEffectiveDate: string;
  fiscalYearStartMonth: number | null; fiscalYearStartDay: number | null;
  vatMethod: '' | 'deduction' | 'direct_revenue' | 'direct_added_value' | 'other'; vatMethodOther: string;
  citMethod: '' | 'revenue_percentage' | 'taxable_income' | 'other';
  accountingProfileComplete?: boolean; accountingProfileMissing?: string[];
  updatedAt?: string; updatedBy?: string; revision?: number;
};

export const activationApi = {
  authorize: (token: string) => api.post<{ activation_token: string; expires_at: string; user: unknown }>('/auth/activation/authorize', { token }),
  setPassword: (activationToken: string, password: string, googleCredential?: string) => api.post<{ access_token: string; user: unknown }>('/auth/activation/set-password', { activationToken, password, googleCredential }),
};

export type StoredFileNode = {
  key: string;
  id: string;
  parentId: string | null;
  employeeId: string | null;
  name: string;
  type: 'dir' | 'file';
  mime?: string;
  sizeBytes: number;
  owner: string;
  group: string;
  permission: string;
  modified: string;
  originModule: string;
  isHidden: boolean;
  isSystem: boolean;
  isProtected: boolean;
  createdAt: string;
  updatedAt: string;
};

export type FileSharePayload = {
  id: string;
  fileId: string;
  token: string;
  isActive: boolean;
  url: string;
  createdAt: string;
  updatedAt: string;
  file?: StoredFileNode;
};

export type DesktopContextResponse = {
  desktopFolderId: string;
  desktopPath: string;
  systemFolderId: string;
  rootFolderId: string;
  rootLabel: string;
  items: StoredFileNode[];
};

export const filesApi = {
  getDesktopContext: () => api.get<DesktopContextResponse>('/files/desktop-context'),
  list: (parentId?: string | null, includeHidden = false, employeeScope = false) => api.get<{ data: StoredFileNode[]; context: { parentId: string; isVirtualEmployeeRoot: boolean; rootLabel: string; canShowHidden: boolean } }>('/files', {
    params: { ...(parentId ? { parentId } : {}), ...(includeHidden ? { includeHidden: 'true' } : {}), ...(employeeScope ? { scope: 'employee' } : {}) },
  }),
  createFolder: (name: string, parentId?: string | null, originModule = 'files') => api.post<{ file: StoredFileNode }>('/files/folders', { name, parentId, originModule }),
  upload: (file: Blob, name: string, parentId?: string | null, originModule = 'files') => api.post<{ file: StoredFileNode }>('/files/upload', file, {
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(name),
      ...(parentId ? { 'X-Parent-Id': parentId } : {}),
      'X-Origin-Module': originModule,
    },
    maxContentLength: 50 * 1024 * 1024,
    maxBodyLength: 50 * 1024 * 1024,
  }),
  update: (id: string, name: string) => api.patch<{ file: StoredFileNode }>(`/files/${id}`, { name }),
  move: (id: string, parentId: string) => api.post<{ file: StoredFileNode }>(`/files/${encodeURIComponent(id)}/move`, { parentId }),
  copy: (id: string, parentId: string) => api.post<{ file: StoredFileNode }>(`/files/${encodeURIComponent(id)}/copy`, { parentId }),
  /** Hạn mức kho tệp của nhân viên (mặc định 2 GB); quản trị viên không giới hạn (limited false). */
  getStorageQuota: (employeeId = 'me') => api.get<{ quotaGB: number | null; usedBytes: number; limited: boolean }>(`/employees/${encodeURIComponent(employeeId)}/storage-quota`),
  setStorageQuota: (employeeId: string, quotaGB: number) => api.put<{ quotaGB: number | null; usedBytes: number; limited: boolean }>(`/employees/${encodeURIComponent(employeeId)}/storage-quota`, { quotaGB }),
  updateContent: (id: string, content: Blob) => api.put<{ file: StoredFileNode }>(`/files/${id}/content`, content, {
    headers: { 'Content-Type': content.type || 'application/octet-stream' },
    maxContentLength: 50 * 1024 * 1024,
    maxBodyLength: 50 * 1024 * 1024,
  }),
  remove: (id: string) => api.delete(`/files/${id}`),
  download: (id: string) => api.get<Blob>(`/files/${id}/download`, { responseType: 'blob' }),
  getShare: (id: string) => api.get<{ share: FileSharePayload | null; file?: StoredFileNode }>(`/files/${id}/share`),
  saveShare: (id: string, data: { isActive?: boolean; regenerate?: boolean }) => api.post<{ share: FileSharePayload }>(`/files/${id}/share`, data),
  updateShare: (id: string, data: { isActive?: boolean; regenerate?: boolean }) => api.patch<{ share: FileSharePayload }>(`/files/${id}/share`, data),
  getPublicShare: (token: string) => api.get<{ share: FileSharePayload }>(`/files/share/${encodeURIComponent(token)}`),
  downloadPublicShare: (token: string) => api.get<Blob>(`/files/share/${encodeURIComponent(token)}/download`, { responseType: 'blob' }),
};

export type EnterpriseDocument = {
  id: string;
  title: string;
  ownerId: string;
  ownerName: string;
  ownerCode: string;
  currentRevision: number;
  settings?: Record<string, unknown>;
  userRole: string;
  createdAt: string;
  updatedAt: string;
};

export const documentsApi = {
  getAll: () => api.get<{ data: EnterpriseDocument[] }>('/documents'),
  create: (data: { id?: string; title?: string; settings?: Record<string, unknown> }) => api.post<{ document: EnterpriseDocument }>('/documents', data),
};

export type TaskPriority = 'Khẩn cấp' | 'Cao' | 'Trung bình' | 'Thấp';
export type TaskStatus = 'Chưa bắt đầu' | 'Đang thực hiện' | 'Chờ nghiệm thu' | 'Hoàn thành' | 'Tạm dừng';

export type TaskChecklistItem = {
  key: string;
  title: string;
  completed: boolean;
  sortOrder?: number;
};

export type TaskComment = {
  key: string;
  content: string;
  author: string;
  createdAt: string;
};

export type TaskActivity = {
  key: string;
  content: string;
  actor: string;
  createdAt: string;
};

export type TaskReportAttachment = {
  id: string;
  key: string;
  name: string;
  size: number;
  type: string;
};

export type TaskReport = {
  key: string;
  content: string;
  author: string;
  progress: number;
  status: TaskStatus;
  attachments: TaskReportAttachment[];
  createdAt: string;
};

export type EnterpriseTask = {
  id?: string;
  key: string;
  taskCode: string;
  taskTitle: string;
  description: string;
  projectName: string;
  assigneeId: string;
  assignee: string;
  createdById?: string;
  createdBy: string;
  priority: TaskPriority;
  dueDate: string;
  progress: number;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
  dueDatePostponementCount?: number;
  dueDateHistory?: TaskDueDateChange[];
  collaborators?: TaskCollaborator[];
  subtasks?: TaskChecklistItem[];
  comments?: TaskComment[];
  activities?: TaskActivity[];
  reports?: TaskReport[];
};

export type TaskDueDateChange = {
  key: string;
  previousDueDate: string;
  newDueDate: string;
  changedAt: string;
  actor: string;
  isPostponement: boolean;
};

export type TaskCollaborator = {
  id: string;
  name: string;
  employeeCode: string;
};

export type TaskAssignee = {
  id: string;
  name: string;
  employeeCode: string;
  department?: string;
  position?: string;
  role: 'ADMIN' | 'USER';
};

export type CreateTask = {
  taskCode?: string;
  taskTitle: string;
  description?: string;
  projectName?: string;
  assigneeId?: string;
  collaboratorIds?: string[];
  priority: TaskPriority;
  dueDate: string;
};

export type CreateTaskReport = {
  content?: string;
  progress: number;
  status: TaskStatus;
  attachments: TaskReportAttachment[];
};

export const tasksApi = {
  getAll: () => api.get<{ data: EnterpriseTask[] }>('/tasks'),
  getOne: (id: string) => api.get<{ task: EnterpriseTask }>(`/tasks/${id}`),
  getAssignees: () => api.get<{ data: TaskAssignee[] }>('/tasks/assignees'),
  create: (data: CreateTask) => api.post<{ task: EnterpriseTask }>('/tasks', data),
  update: (id: string, data: Partial<Pick<EnterpriseTask, 'taskTitle' | 'description' | 'projectName' | 'assigneeId' | 'priority' | 'dueDate' | 'progress' | 'status'>>) =>
    api.patch<{ task: EnterpriseTask }>(`/tasks/${id}`, data),
  addComment: (taskId: string, content: string) =>
    api.post<{ task: EnterpriseTask }>(`/tasks/${taskId}/comments`, { content }),
  addReport: (taskId: string, data: CreateTaskReport) =>
    api.post<{ task: EnterpriseTask }>(`/tasks/${taskId}/reports`, data),
  remove: (id: string) =>
    api.delete<{ deleted: boolean }>(`/tasks/${id}`),
};

export type EmployeeProposalStatus = 'Chờ duyệt' | 'Đã duyệt' | 'Từ chối';

export type EmployeeProposal = {
  key: string;
  code: string;
  title: string;
  type: string;
  amount: number;
  content: string;
  submitterId: string;
  employeeName: string;
  employeeCode: string;
  status: EmployeeProposalStatus;
  approver: string;
  reviewNote: string;
  reviewedAt: string;
  date: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateEmployeeProposal = Pick<EmployeeProposal, 'title' | 'type' | 'amount'> & {
  content: string;
};

export const employeeProposalsApi = {
  getAll: () => api.get<{ data: EmployeeProposal[] }>('/employee-proposals'),
  getOne: (id: string) => api.get<{ proposal: EmployeeProposal }>(`/employee-proposals/${id}`),
  create: (data: CreateEmployeeProposal) => api.post<{ proposal: EmployeeProposal }>('/employee-proposals', data),
  review: (id: string, status: Exclude<EmployeeProposalStatus, 'Chờ duyệt'>, reviewNote: string) =>
    api.patch<{ proposal: EmployeeProposal }>(`/employee-proposals/${id}/review`, { status, reviewNote }),
};

export type FinanceCashTransaction = {
  id?: string;
  key: string;
  code: string;
  type: 'Thu' | 'Chi';
  source: 'bank' | 'petty';
  category: string;
  amount: number;
  date: string;
  voucherDate?: string;
  currency?: 'VND';
  reference?: string;
  employeeId?: string;
  staffEmployeeId?: string;
  staffEmployeeCode?: string;
  payerName?: string;
  counterpartyAddress?: string;
  attachmentCount?: number;
  sourceDocument?: string;
  recipientOrPayer: string;
  account: string;
  status: 'Đã hoàn thành' | 'Chờ duyệt' | 'Đã hủy';
  note: string;
  department?: string;
  employeeCode?: string;
  sourceAccountId?: string;
  counterpartyType?: 'customer' | 'supplier' | 'partner' | 'employee' | 'other';
  contactId?: string;
  counterpartyContactId?: string;
  journalLines?: FinanceCashJournalLine[];
  attachments?: FinanceCashAttachment[];
  companyId?: string;
  shopId?: string;
  shopCode?: string;
  shopName?: string;
  shopStatus?: string;
  shopWarning?: string;
  shopWarningLevel?: 'error' | 'warning' | '';
  allocations?: CashShopAllocationLine[];
  createdAt: string;
  updatedAt: string;
};

export type FinanceCashJournalLine = { description: string; debitAccount: string; creditAccount: string; amount: number; business?: string };
export type CashShopAllocationLine = { shopId: string; shopName?: string; shopCode?: string; amount: number; note?: string };
export type FinanceCashAttachment = { id: string; name: string; size: number; mimeType?: string };

export type CreateFinanceCashTransaction = Omit<FinanceCashTransaction, 'id' | 'key' | 'code' | 'createdAt' | 'updatedAt'> & { code?: string };
export type UpdateFinanceCashTransaction = Partial<Omit<CreateFinanceCashTransaction, 'code'>>;

export type FinancePaymentAccount = { key: string; name: string; source: 'bank' | 'petty'; balance: number; currentBalance?: number; status: string };

export type FinanceLoanEvent = {
  key: string;
  loanKey: string;
  contractCode: string;
  accountingRegime: string;
  direction: 'borrow' | 'lend';
  eventType: 'disbursement' | 'repayment';
  eventDate: string;
  scheduleKey?: string | null;
  principalAmount: number;
  interestAmount: number;
  reference: string;
  sourceAccountId: string;
  sourceAccountName: string;
  cashTransactionId: string;
  cashVoucherCode: string;
  createdBy: string;
  createdAt: string;
};

export type FinanceLoanScheduleAdjustment = {
  key: string;
  effectiveDate: string;
  reason: string;
  previousSchedules: Array<{ key: string; dueDate: string; principalAmount: number; interestAmount: number; note?: string }>;
  newSchedules: Array<{ key: string; dueDate: string; principalAmount: number; interestAmount: number; note?: string }>;
  createdBy: string;
  createdAt: string;
};

export const financeLoanEventsApi = {
  create: (loanKey: string, data: { eventType: FinanceLoanEvent['eventType']; eventDate: string; scheduleKey?: string; principalAmount: number; interestAmount: number; reference: string; sourceAccountId: string; note?: string }) => api.post<{ event: FinanceLoanEvent; transaction: FinanceCashTransaction; balance: { principalDrawn: number; principalRepaid: number; outstandingPrincipal: number } }>(`/finance/loans/${encodeURIComponent(loanKey)}/events`, data),
  adjustSchedule: (loanKey: string, data: { effectiveDate: string; reason: string; loanSchedules: FinanceLoanScheduleAdjustment['newSchedules'] }) => api.post<{ loan: Record<string, unknown> & { key: string; loanSchedules: FinanceLoanScheduleAdjustment['newSchedules']; loanScheduleAdjustments: FinanceLoanScheduleAdjustment[] }; adjustment: FinanceLoanScheduleAdjustment }>(`/finance/loans/${encodeURIComponent(loanKey)}/schedule-adjustments`, data),
};

export const getBudgetActuals = async <T>() =>
  (await api.get<{ data: T[] }>('/finance/budgets/actuals', { timeout: 60000 })).data.data;

export const financeCashApi = {
  getAll: (source?: FinanceCashTransaction['source']) => api.get<{ data: FinanceCashTransaction[] }>('/finance/cash-transactions', { params: source ? { source } : undefined }),
  getPage: (params: { page: number; limit: number; q?: string; searchBy?: 'all' | 'code' | 'description' | 'party'; type?: FinanceCashTransaction['type']; status?: FinanceCashTransaction['status']; source?: FinanceCashTransaction['source']; accountId?: string; counterpartyId?: string; employeeCode?: string; department?: string; shopId?: string; dateFrom?: string; dateTo?: string }) => api.get<{
    data: FinanceCashTransaction[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
    summary: {
      totalIncome: number;
      totalExpense: number;
      pendingCount: number;
      openingBalance?: number;
      internalTransferIn?: number;
      internalTransferOut?: number;
      currentBalance?: number;
      unpostedBankCount?: number;
      unpostedBankNet?: number;
      accountBreakdown?: Array<{ key: string; name: string; source: 'bank' | 'petty'; openingBalance?: number; income: number; expense: number; internalOut?: number; fee?: number; net: number }>;
    };
  }>('/finance/cash-transactions', { params, timeout: 60000 }),
  getCategories: (type: FinanceCashTransaction['type']) => api.get<{ data: string[] }>('/finance/cash-categories', { params: { type } }),
  addCategory: (type: FinanceCashTransaction['type'], name: string) => api.post<{ category: { key: string; type: FinanceCashTransaction['type']; name: string; createdAt: string } }>('/finance/cash-categories', { type, name }),
  create: (data: CreateFinanceCashTransaction) => api.post<{ transaction: FinanceCashTransaction }>('/finance/cash-transactions', data),
  approve: (id: string) => api.post<{ transaction: FinanceCashTransaction }>(`/finance/cash-transactions/${encodeURIComponent(id)}/approve`, {}),
  update: (id: string, data: UpdateFinanceCashTransaction) => api.patch<{ transaction: FinanceCashTransaction }>(`/finance/cash-transactions/${encodeURIComponent(id)}`, data),
  cancel: (id: string) => api.patch<{ transaction: FinanceCashTransaction }>(`/finance/cash-transactions/${id}`, { status: 'Đã hủy' }),
};

export const financeCashCountsApi = {
  getBookBalance: (params: { accountId: string; date: string; time: string }) => api.get<{ accountId: string; date: string; balance: number }>('/finance/cash-count-book-balance', { params }),
  approve: (key: string) => api.post<{ record: Record<string, unknown> & { key: string; status: string; approvedBy: string; approvedAt: string } }>(`/finance/cash-counts/${encodeURIComponent(key)}/approve`, {}),
};

export const financePaymentAccountsApi = {
  getAccounts: () => api.get<{ accounts: FinancePaymentAccount[] }>('/finance/payment-accounts'),
};

export type FinancePaymentRequest = {
  key: string;
  code: string;
  beneficiary: string;
  category: string;
  amount: number;
  paymentMethod: 'Chuyển khoản VCB' | 'Chuyển khoản TCB' | 'Tiền mặt' | 'Nộp ngân sách nhà nước';
  debitAccount?: string;
  status: string;
  creatorId: string;
  sourceModule?: string;
  sourceReference?: string;
  taxType?: string;
  taxPeriod?: string;
  taxAuthority?: string;
  settlementReference?: string;
  financeTransactionId?: string;
};

export type TaxEstimate = {
  taxType: string; periodStart: string; periodEnd: string; deadline: string; deadlineBasis: string; rulesUpdatedAt?: string; notes: string[]; amountPayable?: number;
  reviewItems?: Array<{ code: string; count?: number; amount?: number; message: string }>;
  vat?: { outputVat: number; deductibleInputVat: number; inputVatNeedingProof: number; carriedForward: number; needsProof?: Array<{ partnerName: string; date: string; total: number; vat: number; invoices: number; reason?: string }> };
  cit?: { revenue: number; expense: number; profit: number; rate: number; effectiveRate?: number; rateBasis: string; taxDueToDate: number; alreadyDeclared: number; provisionalPaid?: number; unpaidDeclared?: number; overpaidAmount?: number; previousYearRevenue?: number | null; previousRevenueSource?: 'user_input' | 'configured' | 'ledger' | 'missing' };
};

export const financeTaxEstimateApi = {
  get: (params: { taxType: string; filingMethod?: string; periodStart: string; periodEnd: string; previousYearRevenue?: number; companyId?: string }) => api.get<{ data: TaxEstimate }>('/finance/tax/estimate', { params }),
};

export const financePaymentsApi = {
  getAll: (page = 1, limit = 200) => api.get<{ data: FinancePaymentRequest[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>('/finance/payments', { params: { page, limit } }),
  create: (data: { beneficiary: string; bankAccountInfo: string; category: string; amount: number; paymentMethod: FinancePaymentRequest['paymentMethod']; debitAccount: string; taxCode?: string; sourceModule: 'finance_tax'; sourceReference: string }) => api.post<{ payment: FinancePaymentRequest }>('/finance/payments', data),
  approve: (key: string) => api.post<{ payment: FinancePaymentRequest }>(`/finance/payments/${encodeURIComponent(key)}/approve`, {}),
  execute: (key: string, data: { sourceAccountId: string; settlementReference: string }) => api.post<{ payment: FinancePaymentRequest }>(`/finance/payments/${encodeURIComponent(key)}/execute`, data),
};

export type SalePromotionApplication = {
  key: string;
  code: string;
  name: string;
  discountKind: 'Phần trăm' | 'Số tiền';
  discountValue: number;
  basis: number;
  discount: number;
};
export type SalePromotionPreview = {
  grossAmount: number;
  discountAmount: number;
  netAmount: number;
  applications: SalePromotionApplication[];
  fingerprint: string;
};
export type FinanceDocument = {
  key: string;
  code: string;
  documentType: 'sale' | 'purchase' | 'invoice';
  subtype: string;
  partnerName: string;
  description: string;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  documentDate: string;
  dueDate: string;
  status: string;
  taxCode: string;
  vatRate: number;
  vatAmount: number;
  shopId?: string;
  shopCode?: string;
  shopName?: string;
  einvoiceId?: string;
  einvoiceReferenceCode?: string;
  einvoiceNumber?: string;
  einvoiceSeries?: string;
  einvoiceStatus?: string;
  einvoiceCqtCode?: string;
  einvoiceSource?: string;
  createdAt: string;
  updatedAt: string;
  customerId?: string;
  customerCode?: string;
  grossAmount?: number;
  discountAmount?: number;
  appliedPromotions?: SalePromotionApplication[];
  supplierId?: string;
  /** Nhân viên bán hàng của chứng từ bán (máy chủ chụp lại họ tên, mã, phòng ban lúc gán). */
  salespersonId?: string;
  salespersonName?: string;
  salespersonCode?: string;
  salespersonDepartment?: string;
  debtHistory?: {
    eligible: boolean;
    payments: { date: string; code: string; amount: number; kind: 'payment' | 'clearing' }[] | null;
  };
  adjustsDocumentId?: string;
  adjustedAmount?: number;
  terms?: FinanceDocumentTerms;
  /** Dòng hàng do máy chủ kiểm tra (legacy/api/documentLineRules.mjs): tổng thành tiền bằng tiền hàng chưa thuế. */
  lines?: FinanceDocumentLine[];
  paymentMethod?: string;
  termWarnings?: string[];
};
export type FinanceDocumentLine = { originalLine?: number; itemKey?: string; sku?: string; name: string; unit: string; quantity: number; unitPrice: number; discount?: number; amount: number };
export type FinanceDocumentTerms = {
  reason?: string;
  invoiceNo?: string;
  invoiceSymbol?: string;
  contractNo?: string;
  signedDate?: string;
  effectiveDate?: string;
  expiryDate?: string;
  deliveryDate?: string;
  deliveryAddress?: string;
  paymentMethod?: string;
  paymentTermDays?: number;
  penaltyRate?: number;
  lateInterestRate?: number;
  warrantyMonths?: number;
  note?: string;
  freightCost?: number;
  purchaseMode?: string;
  invoiceMode?: string;
  expenseAccount?: string;
  saleMode?: string;
  nonCashVatEligible?: boolean;
};

export type FinanceOverviewSummary = {
  cash: {
    income: number;
    expense: number;
    pending: number;
    categories: Array<{ type: 'Thu' | 'Chi'; name: string; amount: number }>;
    monthly: Array<{ month: string; income: number; expense: number }>;
    flows: Array<{ source: 'bank' | 'petty'; accountId: string; accountName: string; category: string; income: number; expense: number; voucherCount: number }>;
    accounts: Array<{ key: string; name: string; source: 'bank' | 'petty'; status: string; currency?: string; openingBalance: number; income: number; expense: number; internalNet?: number; closingBalance: number }>;
  };
  documents: {
    receivable: number;
    overdueReceivable: number;
    payable: number;
    overduePayable: number;
    sales: number;
    purchases: number;
  };
};

export const financeOverviewApi = {
  getSummary: (params: { dateFrom?: string; dateTo?: string; source?: 'all' | 'bank' | 'petty'; type?: 'all' | 'Thu' | 'Chi'; currency?: 'VND'; accountId?: string; counterpartyId?: string }) => api.get<FinanceOverviewSummary>('/finance/overview', { params }),
};

export type CreateFinanceDocument = Omit<FinanceDocument, 'key' | 'code' | 'remainingAmount' | 'createdAt' | 'updatedAt' | 'customerCode' | 'grossAmount' | 'discountAmount' | 'appliedPromotions' | 'paymentMethod' | 'termWarnings' | 'adjustedAmount' | 'debtHistory' | 'lines'> & {
  lines?: Array<Omit<FinanceDocumentLine, 'sku' | 'amount'> | { originalLine: number; quantity: number }>;
  promotionKeys?: string[];
  promotionFingerprint?: string;
  requestId?: string;
};

export const financeDocumentsApi = {
  getAll: (params?: { documentType?: FinanceDocument['documentType']; subtype?: string; debtHistory?: 1 }) => api.get<{ data: FinanceDocument[] }>('/finance/documents', { params }),
  getReferences: (params: { page: number; limit: number; q?: string; type?: 'all' | 'cash' | FinanceDocument['documentType']; dateFrom?: string; dateTo?: string; excludeCashId?: string }) => api.get<{
    data: Array<{ key: string; type: 'cash' | FinanceDocument['documentType']; code: string; date: string; voucherDate: string; category: string; recipientOrPayer: string; debitAccount: string; creditAccount: string; amount: number }>;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>('/finance/document-references', { params }),
  create: (data: CreateFinanceDocument) => api.post<{ document: FinanceDocument; replayed?: boolean }>('/finance/documents', data),
  update: (key: string, data: Partial<CreateFinanceDocument>) => api.patch<{ document: FinanceDocument }>(`/finance/documents/${encodeURIComponent(key)}`, data),
  cancel: (key: string, reason: string) => api.post<{ document: FinanceDocument }>(`/finance/documents/${encodeURIComponent(key)}/cancel`, { reason }),
  previewSalePromotions: (data: { customerId: string; promotionKeys: string[]; subtype: string; status: string; amount: number; documentDate: string; vatRate: number; vatAmount: number }) =>
    api.post<SalePromotionPreview>('/finance/sales/promotion-preview', data),
  pay: (key: string, data: { amount: number; date: string; sourceAccountId: string; reference?: string; note?: string }) => api.post<{ document: FinanceDocument; transaction: { code: string; type: 'Thu' | 'Chi' } }>(`/finance/documents/${encodeURIComponent(key)}/payments`, data),
  linkSaleCustomer: (key: string, customerId: string) => api.post<{ replayed: boolean }>(`/finance/sales/${encodeURIComponent(key)}/customer`, { customerId }),
  setSalesperson: (key: string, salespersonId: string) => api.post<{ document: FinanceDocument }>(`/finance/documents/${encodeURIComponent(key)}/salesperson`, { salespersonId }),
  attachInvoice: (key: string, payload: Record<string, any>) =>
    api.post<{ document: FinanceDocument; invoice: Record<string, any>; ledgerEntry: Record<string, any> | null }>(`/finance/documents/${encodeURIComponent(key)}/attach-invoice`, payload),
  evaluatePurchaseDecision: (payload: Record<string, any>) =>
    api.post<any>('/finance/purchase-decision/evaluate', payload),
  findByRequestKey: (requestKey: string) =>
    api.get<{ found: boolean; requestKey: string; document?: FinanceDocument; draftCount: number; linkedInvoiceCount?: number; duplicateInvoiceCount: number; glPostingCount: number }>(`/finance/documents/by-request-key/${encodeURIComponent(requestKey)}`),
  getPaymentTranches: (key: string) =>
    api.get<{
      documentId: string;
      code: string;
      totalAmount: number;
      totalPaid: number;
      remainingAmount: number;
      tranches: Array<{ id: string; code: string; date: string; amount: number; method: string; reference: string }>;
    }>(`/finance/documents/${encodeURIComponent(key)}/payment-tranches`),
};

// Tạm ứng: cấp tiền lập phiếu chi Nợ 141; quyết toán ghi Nợ chi phí, 1331, Có 141 và lập phiếu thu hoặc chi phần chênh lệch (cần PIN nếu đã đặt).
export const advancesApi = {
  disburse: (key: string, data: { amount: number; date: string; sourceAccountId: string; reference?: string }) =>
    api.post<{ advance: Record<string, unknown>; vouchers: Array<{ code: string; type: 'Thu' | 'Chi'; amount: number }> }>(`/finance/advances/${encodeURIComponent(key)}/disburse`, data),
  settle: (key: string, data: { spentAmount: number; vatAmount: number; expenseAccount: string; invoicesSummary: string; date: string; sourceAccountId?: string; reference?: string }) =>
    api.post<{ advance: Record<string, unknown>; vouchers: Array<{ code: string; type: 'Thu' | 'Chi'; amount: number }> }>(`/finance/advances/${encodeURIComponent(key)}/settle`, data),
};

export type LedgerPreviewLine = { account: string; defaultAccount: string; debit: number; credit: number; note: string; alternatives: string[] };
export type LedgerSourceKind = 'documents' | 'asset-disposals' | 'inventory-transactions' | 'inventory-provisions';
export type InventoryProvision = { key: string; asOfDate: string; evidence: string; lines: Array<{ productKey: string; sku: string; name: string; quantity: number; unitCost: number; nrvUnit: number | null; cost: number; nrv: number; required: number; previous: number }>; totalRequired: number; totalPrevious: number; totalAdjustment: number; createdBy: string };
export const inventoryProvisionApi = {
  list: () => api.get<{ data: InventoryProvision[] }>('/finance/inventory/provisions'),
  create: (data: { asOfDate: string; evidence: string; lines: Array<{ productKey: string; nrvUnit: number }> }) => api.post<{ record: InventoryProvision }>('/finance/inventory/provisions', data),
};
export const inventoryReconciliationApi = {
  get: () => api.get<{ inventoryValue: number; ledgerBalance: number; difference: number; byAccount: Array<{ account: string; balance: number }> }>('/finance/inventory/ledger-reconciliation'),
};
export const financeLedgerPostingApi = {
  preview: (kind: LedgerSourceKind, key: string, accountMap?: Record<string, string>) => api.post<{ preview: { voucherCode: string; entryDate: string; description: string; amount: number; lines: LedgerPreviewLine[] }; posted: boolean }>(`/finance/${kind}/${encodeURIComponent(key)}/ledger-entry`, { preview: true, accountMap }),
  post: (kind: LedgerSourceKind, key: string, accountMap?: Record<string, string>) => api.post<{ record: { key: string; voucherCode: string } }>(`/finance/${kind}/${encodeURIComponent(key)}/ledger-entry`, { accountMap }),
  list: () => api.get<{ data: Array<{ sourceReference: string; voucherCode: string; entryDate: string; amount: number }> }>('/finance/ledger-postings'),
};

export type CostingRunResult = {
  method: 'simple' | 'coefficient'; periodStart: string; periodEnd: string; productName: string; unit: string;
  openingWipMaterial: number; openingWipConversion: number; materialCost: number; laborCost: number; variableOverhead: number; fixedOverhead: number;
  abnormalMaterialLoss: number; normalCapacity: number; wipQuantity: number; wipCompletionRate: number; completedQuantity: number;
  products?: Array<{ name: string; quantity: number; coefficient: number }>;
  fixedAllocated: number; fixedUnallocated: number; materialsPool: number; conversionPool: number; closingWipMaterial: number; closingWipConversion: number; closingWip: number;
  totalCost: number; completedUnits: number; unitCost: number; coefficientUnitCost?: number;
  productResults?: Array<{ name: string; quantity: number; coefficient: number; totalCost: number; unitCost: number }>;
  journal: Array<{ account: string; debit: number; credit: number; note: string }>;
};
export type CostingRun = CostingRunResult & { key: string; code: string; createdBy: string; createdAt: string };
export type TerminationSettlement = {
  type: string; typeLabel: string; contractKind: 'indefinite' | 'fixed'; termMonths: number; workStartDate: string; lastWorkingDate: string; noticeGivenDate: string; exemptFromNotice: boolean;
  averageSalary: number; unemploymentInsuredMonths: number; paidSeveranceMonths: number; unusedLeaveDays: number; monthsWorked: number; effectiveMonths: number; severanceYears: number;
  noticeRequiredDays: number; noticeUnit: string; noticeGivenDays: number; shortNoticeDays: number; dailySalary: number; shortNoticeAmount: number;
  allowanceType: 'none' | 'severance' | 'job_loss'; allowance: number; leavePayout: number; employerPays: number; employeeOwes: number; settlementDueDate: string; settlementOverdue: boolean; notes: string[];
};
export const leaveEntitlementApi = {
  get: (employeeId: string, year: number) => api.get<{ baseDays: number; seniorityDays: number; monthsWorked: number; standardQuota: number; seniorityQuota: number; entitled: number; joinDate: string }>('/attendance/leave-entitlement', { params: { employeeId, year } }),
};
export interface LeaveBalance { year: number; source: 'ledger' | 'law'; standardQuota: number; seniorityQuota: number; carriedOver: number; entitled: number; used: number; remaining: number; pendingDays: number; carriedForward: number; joinDate: string }
export interface LeaveCarryOverRow { employeeId: string; employeeName: string; employeeCode: string; status: 'ready' | 'none' | 'done' | 'error'; remaining?: number; pending?: number; legalCap?: number; days: number; forfeited?: number; note?: string }
export const leaveCarryOverApi = {
  run: (payload: { fromYear: number; maxDays?: number | null; basis?: string; preview?: boolean }) => api.post<{ fromYear: number; toYear: number; rows: LeaveCarryOverRow[]; carried?: number }>('/attendance/leave-carryover', payload),
};
export interface CommissionDocument { key: string; code: string; documentDate: string; revenue: number; rate: number; commission: number; policy: string; tierMode?: 'progressive' | 'whole'; policyRevenue?: number }
export interface CommissionRow { salespersonId: string; salespersonName: string; salespersonCode: string; salespersonDepartment: string; revenue: number; commission: number; documents: CommissionDocument[] }
export interface CommissionMonth { month: string; rows: CommissionRow[]; totalCommission: number; unassigned: Array<{ key: string; code: string }>; noPolicy: Array<{ key: string; code: string }>; closed: boolean; closedAt?: string; closedBy?: string }
export const salesCommissionApi = {
  get: (month: string) => api.get<CommissionMonth>('/crm/commissions', { params: { month } }),
  close: (month: string) => api.post<CommissionMonth>('/crm/commissions/close', { month }),
};
export const leaveBalanceApi = {
  mine: (year: number) => api.get<LeaveBalance>('/employees/me/leave-balance', { params: { year } }),
};
export const terminationApi = {
  settle: (data: Record<string, unknown>) => api.post<{ settlement: TerminationSettlement; defaults: { workStartDate: string; contractKind: 'indefinite' | 'fixed'; termMonths: number; averageSalary: number } }>('/contracts/termination-settlement', data),
};

export const costingRunApi = {
  list: () => api.get<{ data: CostingRun[] }>('/finance/costing/runs'),
  preview: (data: Record<string, unknown>) => api.post<{ result: CostingRunResult }>('/finance/costing/runs', { ...data, preview: true }),
  create: (data: Record<string, unknown>) => api.post<{ record: CostingRun }>('/finance/costing/runs', data),
  glSummary: (from?: string, to?: string) =>
    api.get<{ materialCost: number; laborCost: number; overheadCost: number; wipMovement: number; entryCount: number }>(
      '/finance/costing/gl-summary',
      { params: { ...(from ? { from } : {}), ...(to ? { to } : {}) } },
    ),
  postLedger: (key: string, entryDate?: string) =>
    api.post<{ record: { key: string; voucherCode: string }; run: CostingRun & { ledgerPosted?: boolean } }>(
      `/finance/costing/${encodeURIComponent(key)}/ledger-entry`,
      entryDate ? { entryDate } : {},
    ),
};

export const prepaidExpenseApi = {
  amortize: (key: string, payload: { period: string; targetAccount?: string; entryDate?: string }) =>
    api.post<{ record: { key: string; voucherCode: string }; item: Record<string, any> }>(
      `/finance/prepaid-expenses/${encodeURIComponent(key)}/amortize`,
      payload,
    ),
};

export const equityLedgerApi = {
  postEvent: (key: string, payload: { eventType: 'contribution' | 'dividend_declare' | 'dividend_pay'; cashAccount?: string; amount?: number; entryDate?: string }) =>
    api.post<{ record: { key: string; voucherCode: string }; shareholder: Record<string, any> }>(
      `/finance/equity/${encodeURIComponent(key)}/ledger-entry`,
      payload,
    ),
};

export type FinanceBankAccount = {
  key: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  branch: string;
  bankCode?: string;
  legalEntity?: string;
  currency?: string;
  ledgerAccountCode?: string;
  accountCategory?: 'bank' | 'intermediary';
  openedAt?: string;
  closedAt?: string;
  manager?: string;
  managerIds?: string[];
  owningUnit?: string;
  provider?: 'manual' | 'sepay' | 'pay2s';
  managers?: Array<{
    key: string;
    employeeId?: string;
    employeeCode?: string;
    employeeName: string;
    role: string;
    managedFrom: string;
    effectiveTo: string;
    scopes: string[];
    limitAmount: string;
  }>;
  intermediaryConfig?: {
    password?: string;
    partnerId?: string;
    partnerKey?: string;
    cookie?: string;
    contact?: string;
    apiUrl?: string;
  };
  notes?: string;
  balance: number;
  currentBalance?: number;
  statementWithdrawals?: FinanceStatementWithdrawal[];
  pendingWithdrawalCount?: number;
  pendingWithdrawalAmount?: number;
  status: string;
  createdAt: string;
  updatedAt: string;
};

export type FinanceStatementWithdrawal = {
  key: string;
  sourceReference: string;
  withdrawnAt: string;
  intermediary?: string;
  amount: number;
  fee: number;
};

export type CreateFinanceBankAccount = Omit<FinanceBankAccount, 'key' | 'createdAt' | 'updatedAt' | 'currentBalance' | 'statementWithdrawals' | 'pendingWithdrawalCount' | 'pendingWithdrawalAmount'>;

export const financeBankAccountsApi = {
  getAll: () => api.get<{ data: FinanceBankAccount[] }>('/finance/bank-accounts'),
  create: (data: CreateFinanceBankAccount) => api.post<{ account: FinanceBankAccount }>('/finance/bank-accounts', data),
  update: (key: string, data: Partial<CreateFinanceBankAccount>) => api.patch<{ account: FinanceBankAccount }>(`/finance/bank-accounts/${encodeURIComponent(key)}`, data),
  remove: (key: string) => api.delete<{ deleted: boolean; id: string }>(`/finance/bank-accounts/${encodeURIComponent(key)}`),
};

export type FinanceBankStatementLine = {
  key: string;
  rowNumber: number;
  transactionDate: string;
  valueDate: string;
  direction: 'Thu' | 'Chi';
  amount: number;
  balance?: number;
  description: string;
  counterparty: string;
  counterpartyAccount: string;
  reference: string;
  transactionId: string;
  currency: string;
  duplicate: boolean;
};

export type FinanceBankStatement = {
  key: string;
  bankAccountId: string;
  fileHash: string;
  fileName: string;
  currency: string;
  openingBalance?: number;
  closingBalance?: number;
  lines: FinanceBankStatementLine[];
  importedAt: string;
  importedBy: string;
  status: string;
};

export const financeBankStatementsApi = {
  getAll: async () => {
    const first = await collectionsApi.get<FinanceBankStatement>('finance_bank_statements', { page: 1, limit: 500 });
    const rest = await Promise.all(Array.from({ length: first.data.pagination.totalPages - 1 }, (_, index) =>
      collectionsApi.get<FinanceBankStatement>('finance_bank_statements', { page: index + 2, limit: 500 })));
    return { ...first, data: { ...first.data, data: [first, ...rest].flatMap((response) => response.data.data) } };
  },
  create: (record: FinanceBankStatement) => collectionsApi.create<FinanceBankStatement>('finance_bank_statements', record),
};

export type FinanceBankStatementMatchEvent = {
  key: string;
  action: 'match' | 'unmatch' | 'classify';
  statementKey: string;
  bankAccountId: string;
  lineKey: string;
  cashTransactionId?: string;
  cashTransactionCode?: string;
  reversesMatchKey?: string;
  classification?: 'Thu khách hàng' | 'Thanh toán nhà cung cấp' | 'Phí ngân hàng' | 'Lãi tiền gửi' | 'Chuyển khoản nội bộ' | 'Khác';
  reason?: string;
  eventSequence: number;
  createdAt: string;
  createdBy: string;
};

export const financeBankStatementMatchesApi = {
  getAll: async () => {
    const first = await collectionsApi.get<FinanceBankStatementMatchEvent>('finance_bank_statement_matches', { page: 1, limit: 500 });
    const rest = await Promise.all(Array.from({ length: first.data.pagination.totalPages - 1 }, (_, index) =>
      collectionsApi.get<FinanceBankStatementMatchEvent>('finance_bank_statement_matches', { page: index + 2, limit: 500 })));
    return { ...first, data: { ...first.data, data: [first, ...rest].flatMap((response) => response.data.data) } };
  },
  create: (record: FinanceBankStatementMatchEvent) => collectionsApi.create<FinanceBankStatementMatchEvent>('finance_bank_statement_matches', record),
  // Ghi sổ theo sao kê: lập phiếu ngân hàng đã ghi sổ cho dòng chưa có phiếu và tự ghép (cần PIN nếu đã đặt).
  postLine: (statementKey: string, lineKey: string, data: { classification: string; counterAccount: string; note?: string }) =>
    api.post<{ match: FinanceBankStatementMatchEvent; transaction: { code: string; type: 'Thu' | 'Chi' } }>(`/finance/bank-statements/${encodeURIComponent(statementKey)}/lines/${encodeURIComponent(lineKey)}/post`, data),
};

export type FinanceTransferAccount = {
  key: string;
  name: string;
  source: 'bank' | 'petty';
  balance: number;
  currentBalance?: number;
  status: string;
};

type TransferReceipt = {
  sourceReference?: string;
  bankReference?: string;
  intermediary?: string;
};

export type FinanceInternalTransfer = TransferReceipt & {
  key: string;
  transferCode: string;
  sourceAccount: string;
  destinationAccount: string;
  sourceAccountId?: string;
  destinationAccountId?: string;
  sourceType?: 'bank' | 'petty';
  destinationType?: 'bank' | 'petty';
  amount: number;
  fee: number;
  transferDate: string;
  withdrawnAt?: string;
  time: string;
  executor: string;
  approver: string;
  purpose: string;
  transferMethod: string;
  status: 'Thành công' | 'Đang chuyển' | 'Đã hủy' | 'Đã nhận theo sao kê';
  ledgerRecorded?: boolean;
  executionStatus?: 'ledger_only' | 'posted_to_gl' | 'cash_only' | 'statement_received';
  bankTxId?: string;
  sourceBankTxId?: string;
  transactionIds?: string[];
  canceledBy?: string;
  canceledAt?: string;
  cancelReason?: string;
};

export type CreateFinanceInternalTransfer = TransferReceipt & {
  requestId: string;
  sourceAccountId: string;
  destinationAccountId: string;
  amount: number;
  fee?: number;
  transferDate: string;
  withdrawnAt?: string;
  sourceBankTxId?: string;
  purpose: string;
  transferMethod?: string;
};

export const financeTransfersApi = {
  getAll: () => api.get<{ data: FinanceInternalTransfer[]; accounts: FinanceTransferAccount[] }>('/finance/internal-transfers'),
  create: (data: CreateFinanceInternalTransfer) => api.post<{ transfer: FinanceInternalTransfer; replayed: boolean }>('/finance/internal-transfers', data),
  update: (key: string, data: Omit<CreateFinanceInternalTransfer, 'requestId'>) => api.patch<{ transfer: FinanceInternalTransfer }>(`/finance/internal-transfers/${encodeURIComponent(key)}`, data),
  confirmWithdrawal: (key: string, data: { withdrawnAt: string; fee?: number }) => api.post<{ transfer: FinanceInternalTransfer }>(`/finance/internal-transfers/${encodeURIComponent(key)}/withdrawal`, data),
  updateWithdrawal: (key: string, data: { withdrawnAt: string; fee?: number }) => api.patch<{ transfer: FinanceInternalTransfer }>(`/finance/internal-transfers/${encodeURIComponent(key)}/withdrawal`, data),
  batchUpdateWithdrawals: (items: Array<{ key: string; withdrawnAt: string; fee: number }>) => api.post<{ transfers: FinanceInternalTransfer[] }>('/finance/internal-transfers/withdrawals/batch', { items }),
  cancel: (key: string, reason: string) => api.post<{ transfer: FinanceInternalTransfer }>(`/finance/internal-transfers/${encodeURIComponent(key)}/cancel`, { reason }),
};

export type CrmContactType = 'customer' | 'supplier' | 'partner';

export type CrmContact = {
  id?: string;
  key: string;
  code: string;
  name: string;
  type: CrmContactType;
  roles?: CrmContactType[];
  taxCode: string;
  industry: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  bankAccount: string;
  details?: {
    entityKind?: 'organization' | 'person'; salutation?: string; personalName?: string; socialInsuranceCode?: string;
    citizenId?: string; idIssueDate?: string; idIssuePlace?: string; passportNo?: string; website?: string;
    customerGroup?: string; paymentTerm?: string; creditDays?: number; maxDebt?: number; receivableAccount?: string;
    invoiceRecipientName?: string; invoiceRecipientEmails?: string; invoiceRecipientPhone?: string;
    isSupplier?: boolean; isMember?: boolean; isInternal?: boolean; memberType?: string; memberGroup?: string; note?: string;
    dateOfBirth?: string; gender?: string; nationality?: string; province?: string; ward?: string; representative?: string; representativeTitle?: string;
    dataConsent?: boolean; dataConsentDate?: string; dataConsentPurposes?: string; marketingOptIn?: boolean; customerSource?: string;
    bankAccounts?: Array<{ accountNumber: string; bankName: string; branch: string; province: string }>;
    addresses?: string[]; customFields?: Array<{ name: string; value: string }>;
  };
  creditLimit: number;
  totalValue: number;
  debtBalance: number;
  tier: string;
  accountManager: string;
  status: string;
  createdAt: string;
  updatedAt: string;
};

export type CrmContactDuplicateMatch = {
  id: string;
  key: string;
  code: string;
  name: string;
  type: CrmContactType;
  roles?: CrmContactType[];
  taxCode: string;
  matchedBy: 'taxCode' | 'identityNumber' | 'phone' | 'email';
};

export type CreateCrmContact = Pick<CrmContact, 'name'> & { type?: CrmContactType; roles?: CrmContactType[] } & Partial<Omit<CrmContact, 'id' | 'key' | 'createdAt' | 'updatedAt' | 'name' | 'type' | 'roles'>>;
export type UpdateCrmContact = Partial<Omit<CreateCrmContact, 'type'>> & { roles?: CrmContactType[] };

export const crmContactsApi = {
  getAll: (type?: CrmContactType) => api.get<{ data: CrmContact[] }>('/crm/contacts', { params: type ? { type } : undefined }),
  checkDuplicate: (params: { taxCode?: string; citizenId?: string; excludeId?: string }) =>
    api.get<{ duplicate: boolean; matches: CrmContactDuplicateMatch[] }>('/crm/contacts/check-duplicate', { params }),
  create: (data: CreateCrmContact) => api.post<{ contact: CrmContact }>('/crm/contacts', data),
  update: (key: string, patch: UpdateCrmContact) => api.patch<{ contact: CrmContact }>(`/crm/contacts/${encodeURIComponent(key)}`, { patch }),
};

export type FinancePurchaseRequestItem = {
  lineNumber: number;
  itemName: string;
  unit: string;
  quantity: number;
  estimatedUnitPrice: number;
  lineTotal: number;
};

export type FinancePurchaseRequest = {
  key: string;
  requestNumber: string;
  departmentKey: string;
  departmentName: string;
  requester: string;
  requesterId: string;
  deliveryDeadline: string;
  deliveryLocation?: string;
  purpose: string;
  notes: string;
  items: FinancePurchaseRequestItem[];
  estimatedTotal: number;
  status: 'Chờ xác định nhà cung cấp' | 'Đã xác định nhà cung cấp';
  requestDate: string;
  requestedAt: string;
  supplierKey: string;
  supplierCode: string;
  supplierName: string;
  supplierSelectedAt?: string;
  supplierSelectedBy?: string;
  supplierSelectedById?: string;
  createdBy: string;
  createdById: string;
  history: Array<{ action: string; actor: string; actorId: string; at: string; detail?: string }>;
};

export type CreateFinancePurchaseRequest = Pick<FinancePurchaseRequest,
  'departmentKey' | 'deliveryDeadline' | 'deliveryLocation' | 'purpose' | 'notes'
> & {
  items: Array<Pick<FinancePurchaseRequestItem, 'itemName' | 'unit' | 'quantity' | 'estimatedUnitPrice'>>;
};

export const financePurchaseRequestsApi = {
  getAll: () => api.get<{ data: FinancePurchaseRequest[] }>('/collections/finance_purchase_requests', { params: { limit: 500, sort: 'updatedAt', order: 'desc' } }),
  create: (record: CreateFinancePurchaseRequest) => api.post<{ record: FinancePurchaseRequest }>('/collections/finance_purchase_requests', { record }),
  determineSupplier: (key: string, supplierKey: string) => api.patch<{ record: FinancePurchaseRequest }>(
    `/collections/finance_purchase_requests/${encodeURIComponent(key)}`,
    { patch: { supplierKey } },
  ),
};

export type CrmPromotion = {
  key: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  promotionType: 'Chiết khấu' | 'Tặng quà' | 'Tích điểm';
  target: string;
  enabled: boolean;
  allowConcurrent: boolean;
  eligibleItemCodes: string[];
  amountBasis: 'Thành tiền trước thuế' | 'Thành tiền sau thuế';
  orgUnitKeys: string[];
  employeeIds: string[];
  applyOnce: boolean;
  owner: string;
  ownerId: string;
  combinablePromotionKeys: string[];
  taxCondition: 'Bất kỳ' | 'Có thuế' | 'Không thuế';
  minimumSubtotal: number;
  unitPrice: number;
  unit: string;
  customerKeys: string[];
  discountKind: 'Phần trăm' | 'Số tiền';
  discountValue: number;
  status: 'Nháp' | 'Đang hoạt động' | 'Tạm dừng' | 'Đã kết thúc';
  createdAt: string;
  updatedAt: string;
};

export const crmPromotionsApi = {
  getAll: () => api.get<{ data: CrmPromotion[] }>('/collections/crm_promotions', { params: { limit: 500, sort: 'updatedAt', order: 'desc' } }),
  create: (record: Partial<CrmPromotion>) => api.post<{ record: CrmPromotion }>('/collections/crm_promotions', { record }),
  update: (key: string, patch: Partial<CrmPromotion>) => api.patch<{ record: CrmPromotion }>(`/collections/crm_promotions/${encodeURIComponent(key)}`, { patch }),
};

export type CrmLoyaltyCustomer = { key: string; code: string; name: string; status: string; balance: number };
export type CrmLoyaltyEntry = {
  key: string;
  type: 'earn' | 'redeem' | 'reversal' | 'refund';
  customerId: string;
  customerCode: string;
  customerName: string;
  points: number;
  delta: number;
  balanceAfter: number;
  reference: string;
  rewardName: string;
  note: string;
  status: 'Đã ghi nhận' | 'Chờ trao' | 'Đã trao' | 'Đã hủy';
  createdAt: string;
  createdBy: string;
  createdById: string;
  sourceKey?: string;
  fulfillmentReference?: string;
  cancelReason?: string;
  handledAt?: string;
  handledBy?: string;
  saleId?: string;
  saleCode?: string;
  saleAmount?: number;
  saleDate?: string;
};
export type CrmLoyaltySale = { key: string; code: string; customerId: string; amount: number; documentDate: string };
export type CreateCrmLoyaltyEntry = {
  requestId: string;
  type: 'earn' | 'redeem';
  customerId: string;
  points: number;
  reference: string;
  rewardName?: string;
  note?: string;
  saleId?: string;
};
export const crmLoyaltyApi = {
  getAll: () => api.get<{ customers: CrmLoyaltyCustomer[]; entries: CrmLoyaltyEntry[]; sales: CrmLoyaltySale[] }>('/crm/loyalty'),
  create: (entry: CreateCrmLoyaltyEntry) => api.post<{ entry: CrmLoyaltyEntry; balance: number; replayed: boolean }>('/crm/loyalty/entries', entry),
  fulfill: (key: string, reference: string) => api.post<{ entry: CrmLoyaltyEntry; balance: number }>(`/crm/loyalty/entries/${encodeURIComponent(key)}/fulfill`, { reference }),
  cancel: (key: string, reason: string) => api.post<{ entry: CrmLoyaltyEntry; balance: number }>(`/crm/loyalty/entries/${encodeURIComponent(key)}/cancel`, { reason }),
};

export type ContractPayload = {
  key?: string;
  id?: string;
  code?: string;
  name: string;
  contractCategory?: string;
  contractTemplate: string;
  partyBType?: 'organization' | 'individual' | 'employee';
  partyBName?: string;
  partyBTaxCode?: string;
  partyBRepresentative?: string;
  partyBPosition?: string;
  partyBIdNumber?: string;
  partyBPhone?: string;
  partyBEmail?: string;
  partyBBank?: string;
  partyBAddress?: string;
  employeeId?: string;
  employeeCode?: string;
  employeeName?: string;
  employeeIdNumber?: string;
  employeePhone?: string;
  employeeEmail?: string;
  employeeBank?: string;
  type?: string;
  position?: string;
  department?: string;
  jobLevel?: string;
  workLocation?: string;
  startDate?: string;
  endDate?: string;
  probationMonths?: number;
  probationDays?: number;
  probationCategory?: string;
  probationSalary?: number;
  contractValue?: number;
  salary?: number;
  allowance?: number;
  stockSharesPercent?: string;
  paymentMethod?: string;
  paymentDay?: number;
  workingHours?: string;
  annualLeaveDays?: number;
  insuranceType?: string;
  ndaClause?: boolean;
  nonCompeteClause?: boolean;
  status?: 'Dự thảo' | 'Chờ ký' | 'Chờ duyệt' | 'Còn hiệu lực' | 'Đã hết hạn';
  employeeSignStatus?: 'Chưa ký' | 'Đã ký';
  employeeSignDate?: string;
  employeeSignMethod?: 'digital' | 'upload';
  employeeCertName?: string;
  employeeSignedFileName?: string;
  companySignStatus?: 'Chưa ký' | 'Đã ký';
  companySignDate?: string;
  companySignMethod?: 'digital' | 'upload';
  companyCertName?: string;
  companySignedFileName?: string;
  attachedFileNames?: string[];
  signerName?: string;
  signerPosition?: string;
  note?: string;
  customFieldValues?: Record<string, string | number>;
  fileNodeId?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export const contractsApi = {
  getAll: () => api.get<{ data: ContractPayload[] }>('/contracts'),
  getOne: (id: string) => api.get<{ contract: ContractPayload }>(`/contracts/${id}`),
  create: (data: ContractPayload) => api.post<{ contract: ContractPayload }>('/contracts', data),
  update: (id: string, data: Partial<ContractPayload>) => api.put<{ contract: ContractPayload }>(`/contracts/${id}`, data),
  sign: (id: string, data: { signMethod?: 'digital' | 'upload'; certName?: string; signedFileName?: string; signedFileData?: string; signAs?: 'employee' | 'company' }) =>
    api.post<{ contract: ContractPayload }>(`/contracts/${id}/sign`, data),
  remove: (id: string) => api.delete<{ deleted: boolean }>(`/contracts/${id}`),
};

export interface ApiNotification {
  id: string;
  key: string;
  userId: string;
  title: string;
  message: string;
  type: string;
  link?: string;
  read: boolean;
  unread: boolean;
  time: string;
  createdAt: string;
}

export const notificationsApi = {
  getAll: () => api.get<{ data: ApiNotification[] }>('/notifications'),
  create: (data: { title: string; message: string; type?: string; link?: string; userId?: string }) =>
    api.post<{ notification: ApiNotification }>('/notifications', data),
  markRead: (id: string) => api.patch<{ notification: ApiNotification }>(`/notifications/${id}/read`),
  markAllRead: () => api.post<{ data: ApiNotification[] }>('/notifications/mark-all-read'),
  remove: (id: string) => api.delete(`/notifications/${id}`),
  clearAll: () => api.delete('/notifications'),
};

export interface AuditLogEntry {
  key: string;
  id: string;
  eventId?: string;
  timestamp: string;
  user: string;
  role?: string;
  action: string;
  module: string;
  detail: string;
  resourceId?: string;
  details?: Record<string, unknown>;
}

export type AuditLogCategory = 'all' | 'sensitive' | 'approve' | 'create' | 'auth';

export const auditLogsApi = {
  getAll: (page = 1, limit = 50, query = '', category: AuditLogCategory = 'all') =>
    api.get<{ data: AuditLogEntry[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>('/admin/audit-logs', { params: { page, limit, q: query, category } }),
  record: (data: { action: string; module?: string; detail?: string; details?: Record<string, unknown> }) =>
    api.post<{ recorded: boolean }>('/audit-events', data),
};

export type AdminTrashItem = {
  id: string;
  key: string;
  scope: string;
  recordKey: string;
  label: string;
  entityTypeLabel?: string;
  deletedAt: string;
  deletedBy: string;
  createdAt: string;
  updatedAt: string;
};

export const adminTrashApi = {
  getAll: (page = 1, limit = 50, query = '', scope = '') =>
    api.get<{ data: AdminTrashItem[]; scopes: string[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>('/admin/trash', { params: { page, limit, q: query, scope } }),
  restore: (id: string) => api.post<{ restored: true; record: Record<string, unknown> }>(`/admin/trash/${encodeURIComponent(id)}/restore`, {}),
  restoreBatch: (ids: string[]) => api.post<{ restored: true; restoredCount: number; errors: Array<{ id: string; message: string }> }>('/admin/trash/restore-batch', { ids }),
  permanentlyDelete: (id: string, force = true) => api.delete<{ deleted: true }>(`/admin/trash/${encodeURIComponent(id)}`, { params: force ? { force: '1' } : undefined }),
  purgeBatch: (payload: { ids?: string[]; all?: boolean; force?: boolean }) => api.post<{ deleted: true; deletedCount: number }>('/admin/trash/purge-batch', { force: true, ...payload }),
};

export type ApplicationUsageCategory = 'finance' | 'business' | 'hr' | 'digital_office';
export type ApplicationUsagePeriod = 'this_week' | 'this_month' | 'this_quarter' | 'all_time';
export type AdminApplicationUsage = {
  userId: string;
  name: string;
  email: string;
  employeeCode: string;
  department: string;
  loginCount: number;
  operationCount: number;
  lastUsedAt: string;
};
export type AdminApplicationUsageReport = {
  application: ApplicationUsageCategory | 'all';
  period: ApplicationUsagePeriod;
  fromDate: string;
  toDate: string;
  summary: { loggedInPeople: number; operatedPeople: number; loginCount: number; operationCount: number };
  data: AdminApplicationUsage[];
};

export const adminUsageApi = {
  getReport: (application: ApplicationUsageCategory | 'all', period: ApplicationUsagePeriod) =>
    api.get<AdminApplicationUsageReport>('/admin/usage', { params: { application, period } }),
  recordVisit: (application: ApplicationUsageCategory) =>
    api.post<{ recorded: boolean }>('/admin/usage/activity', { application }),
};

export type AdminSessionRecord = {
  key: string;
  userId: string;
  user: string;
  empCode: string;
  role: string;
  ip: string;
  ipType: string;
  device: string;
  browser: string;
  userAgent: string;
  location: string;
  loginTime: string;
  lastActive: string;
  expiresAt: string;
  mfaVerified: boolean;
  method: string;
  tlsProtocol: string;
  cipher: string;
  status: 'Đang hoạt động' | 'Treo / Chờ thao tác' | 'Đã thu hồi' | 'Đã hết hạn';
  revokedAt: string;
  revokedBy: string;
  revokeReason: string;
  current: boolean;
};

export const adminSessionsApi = {
  getAll: () => api.get<{ data: AdminSessionRecord[] }>('/admin/sessions'),
  revoke: (key: string, reason?: string) => api.post<{ session: AdminSessionRecord }>(`/admin/sessions/${encodeURIComponent(key)}/revoke`, { reason }),
};

export const attendanceApi = {
  checkIn: (type: 'in' | 'out') => api.post<{ record: Record<string, unknown> }>('/attendance/check-in', { type }),
};

export const employeeAssetsApi = {
  list: () => api.get<{ data: any[] }>('/employees/me/assets'),
};

export const employeePayslipsApi = {
  list: () => api.get<{ data: any[] }>('/employees/me/payslips'),
  confirm: (key: string) => api.post<{ data: any }>(`/employees/me/payslips/${encodeURIComponent(key)}/confirm`, {}),
};

export type CollectionRecordMeta = {
  id: string;
  key: string;
  updatedAt: string;
  createdAt?: string;
};

export const collectionsApi = {
  get: <T = any>(scope: string, params?: { page?: number; limit?: number; q?: string; sort?: string; order?: 'asc' | 'desc' }) =>
    api.get<{ data: T[]; versions?: Record<string, string>; maxUpdatedAt?: string; pagination: { page: number; limit: number; total: number; totalPages: number } }>(`/collections/${encodeURIComponent(scope)}`, { params, timeout: 60000 }),
  replace: <T = any>(scope: string, records: T[], options?: { expectedMaxUpdatedAt?: string }) =>
    api.put<{ data: T[]; versions?: Record<string, string>; maxUpdatedAt?: string }>(`/collections/${encodeURIComponent(scope)}`, {
      records,
      ...(options?.expectedMaxUpdatedAt ? { expectedMaxUpdatedAt: options.expectedMaxUpdatedAt } : {}),
    }),
  save: <T = any>(scope: string, records: T[], options?: { expectedMaxUpdatedAt?: string }) =>
    api.put<{ data: T[]; versions?: Record<string, string>; maxUpdatedAt?: string }>(`/collections/${encodeURIComponent(scope)}`, {
      records,
      ...(options?.expectedMaxUpdatedAt ? { expectedMaxUpdatedAt: options.expectedMaxUpdatedAt } : {}),
    }),
  create: <T = any>(scope: string, record: T, _recordKey?: string) =>
    api.post<{ record: T; meta?: CollectionRecordMeta }>(`/collections/${encodeURIComponent(scope)}`, { record }),
  validate: <T = any>(scope: string, record: T, currentKey?: string) =>
    api.post<{ valid: boolean; record: T }>(`/collections/${encodeURIComponent(scope)}/validate`, { record, currentKey }),
  patch: <T = any>(scope: string, recordKey: string, patch: Partial<T>, options?: { expectedUpdatedAt?: string }) =>
    api.patch<{ record: T; meta?: CollectionRecordMeta }>(`/collections/${encodeURIComponent(scope)}/${encodeURIComponent(recordKey)}`, {
      patch,
      ...(options?.expectedUpdatedAt ? { expectedUpdatedAt: options.expectedUpdatedAt } : {}),
    }),
  update: <T = any>(scope: string, recordKey: string, patch: Partial<T>, options?: { expectedUpdatedAt?: string }) =>
    api.patch<{ record: T; meta?: CollectionRecordMeta }>(`/collections/${encodeURIComponent(scope)}/${encodeURIComponent(recordKey)}`, {
      patch,
      ...(options?.expectedUpdatedAt ? { expectedUpdatedAt: options.expectedUpdatedAt } : {}),
    }),
  remove: (scope: string, recordKey: string) =>
    api.delete<{ deleted: boolean }>(`/collections/${encodeURIComponent(scope)}/${encodeURIComponent(recordKey)}`),
};

export type MasterDataEntityType = 'employee' | 'org_unit' | 'contact' | 'asset' | 'service';
export type MasterDataDependencyItem = {
  module: string;
  scope: string;
  label: string;
  count: number;
  sampleIds: string[];
};
export type MasterDataDependencyResult = {
  entity: MasterDataEntityType;
  id: string;
  code: string;
  label: string;
  canDelete: boolean;
  recommendedAction: 'delete' | 'deactivate';
  totalReferences: number;
  dependencies: MasterDataDependencyItem[];
};
export const masterDataApi = {
  checkDependencies: (entity: MasterDataEntityType, id: string) =>
    api.get<MasterDataDependencyResult>('/master-data/dependencies', { params: { entity, id } }),
};

export type PasskeyItem = { id: string; name: string; createdAt: string; lastUsedAt: string; transports: string[]; userVerified: boolean; backedUp: boolean };
/** Khóa truy cập (WebAuthn): máy chủ cấp thử thách, xác minh chữ ký và giữ khóa công khai. */
export const passkeysApi = {
  list: () => api.get<{ passkeys: PasskeyItem[]; policy: { requireForSigning: boolean } }>('/auth/passkeys'),
  registrationOptions: (currentPassword: string) => api.post('/auth/passkeys/registration/options', { currentPassword }),
  registrationVerify: (payload: { challengeId: string; name: string; credential: unknown }) => api.post<{ passkey: PasskeyItem }>('/auth/passkeys/registration/verify', payload),
  remove: (id: string) => api.delete<{ deleted: boolean }>(`/auth/passkeys/${encodeURIComponent(id)}`),
  setSigningPolicy: (requireForSigning: boolean) => api.put<{ policy: { requireForSigning: boolean } }>('/auth/passkeys/policy', { requireForSigning }),
  loginOptions: () => api.post('/auth/passkeys/login/options', {}),
  loginVerify: (payload: { challengeId: string; credential: unknown }) => api.post('/auth/passkeys/login/verify', payload),
};

export type AdminRoleRecord = {
  key: string; roleCode: string; name: string; description: string;
  category: 'Quản trị' | 'Nghiệp vụ' | 'Tiêu chuẩn'; status: 'Kích hoạt' | 'Tạm khóa';
  system: boolean; usersCount: number;
  permissions: Record<string, Record<string, boolean | undefined>>;
};
export type AdminRolesOverview = {
  modules: Array<{ key: string; label: string }>;
  actions: string[];
  financeActions?: Array<{ key: string; label: string }>;
  roles: AdminRoleRecord[];
};
/** Vai trò nghiệp vụ lưu ở kho dữ liệu chung (admin_roles); máy chủ kiểm tra và làm sạch ma trận quyền. */
export const adminRolesApi = {
  overview: () => api.get<AdminRolesOverview>('/admin/roles/overview'),
  create: (record: Pick<AdminRoleRecord, 'roleCode' | 'name'> & Partial<Pick<AdminRoleRecord, 'description' | 'status' | 'permissions'>>) => collectionsApi.create('admin_roles', record),
  update: (roleCode: string, patch: Partial<Pick<AdminRoleRecord, 'name' | 'description' | 'status' | 'permissions'>>) => collectionsApi.patch('admin_roles', roleCode, patch),
  remove: (roleCode: string) => collectionsApi.remove('admin_roles', roleCode),
};

export type PayrollCalculationRow = {
  employeeId?: string;
  employeeCode: string; employeeName: string; department: string; period: string;
  gross: number; baseSalary: number; allowance: number; bonus: number; dependents: number; taxableIncome: number;
  insuranceSalary: number;
  insuranceDeduction: number; taxDeduction: number; netSalary: number;
  employeeInsurance: { social: number; health: number; unemployment: number; total: number };
  employerInsurance: { social: number; health: number; unemployment: number; total: number };
  warnings: string[];
  overtimePay: number;
  exemptIncome: number;
  basis: 'fixed' | 'attendance';
  contractBaseSalary: number;
  timesheetRecordId?: string | null;
  timesheetUpdatedAt?: string | null;
  timesheetSnapshotVersionId?: string | null;
  workdays: { standardDays: number; payDays: number; actualDays: number; paidLeaveDays: number; unpaidLeaveDays: number } | null;
  overtime: { weekdayHours: number; weekendHours: number; holidayHours: number; nightHours: number; nightOvertimeHours: number; weekdayPay: number; weekendPay: number; holidayPay: number; nightPay: number; nightOvertimePay: number; pay: number; exempt: number; totalHours: number; hourlyWage: number } | null;
};
export type PayrollTimesheetSnapshot = {
  period: string;
  basis: 'fixed' | 'attendance';
  snapshotVersionId: string | null;
  totalSummaryRows: number;
  lockedCount: number;
  unlockedCount: number;
  missingActiveEmployees: Array<{ employeeId: string; employeeCode: string; employeeName: string }>;
  unlockedEmployees: Array<{ employeeId: string; employeeCode: string; employeeName: string; status: string }>;
  periodLocked: boolean;
  canFinalize: boolean;
};
export type PayrollCalculationResult = {
  period: string; region: string; basis: 'fixed' | 'attendance';
  periodLocked?: boolean;
  timesheetSnapshot?: PayrollTimesheetSnapshot;
  parameters: { socialHealthCap: number; unemploymentCap: number; regionalMinimumWage: number; personalDeduction: number; dependentDeduction: number; legalBasis: string[] };
  rows: PayrollCalculationRow[];
  skipped: Array<{ employeeId?: string; employeeCode: string; employeeName: string; reason: string }>;
};
export const payrollCalculationApi = {
  calculate: (payload: {
    period: string;
    region: string;
    basis?: 'fixed' | 'attendance';
    mode?: 'preview' | 'finalize';
    strictLockedSnapshot?: boolean;
    employeeIds?: string[];
    employeeCodes?: string[];
    items?: Array<{ employeeId?: string; employeeCode?: string; allowance?: number; bonus?: number; exemptIncome?: number; insuranceSalary?: number }>;
  }) =>
    api.post<PayrollCalculationResult>('/finance/payroll/calculate', payload),
};

export const generalLedgerApi = {
  createEntry: (record: { key?: string; voucherCode: string; entryDate: string; description: string; debitAccount?: string; creditAccount?: string; amount?: number; lines?: Array<{ account: string; debit: number; credit: number }> }) =>
    api.post<{ record: Record<string, any> }>('/finance/general-ledger/entries', record),
  reverseEntry: (key: string, payload: { reason: string; reversalDate?: string }) =>
    api.post<{ record: Record<string, any> }>(`/finance/general-ledger/entries/${encodeURIComponent(key)}/reverse`, payload),
  closeQuarter: (period: string) =>
    api.post<{ period: string; startDate: string; endDate: string; entries: number; records: Record<string, any>[] }>('/finance/general-ledger/close', { period }),
  reopenQuarter: (period: string, reason: string) =>
    api.post<{ reopened: boolean; period: string; entries: number }>('/finance/general-ledger/reopen', { period, reason }),
  previewTT132ToTT58Transition: () =>
    api.get<{ preview: { openingDate: string; sourceEntryCount: number; totalDebitCents: number; totalCreditCents: number; balanced: boolean; accounts: Array<{ accountCode: string; debitBalanceCents: number; creditBalanceCents: number; targetBookCode: string | null; detailRequired: boolean; reconciliationNote: string }> } }>('/finance/accounting-transitions/tt132-to-tt58'),
  listPeriodLocks: (year?: string) =>
    api.get<{
      year: string;
      serverVietnamTime: string;
      months: Array<{
        month: string;
        label: string;
        level: 'open' | 'soft' | 'hard';
        effectiveStatus: 'open' | 'soft_locked' | 'hard_locked' | 'temp_unlocked';
        lockedAt: string;
        lockedBy: string;
        note: string;
        tempUnlockActive: boolean;
        tempUnlockUntil: string;
        tempUnlockReason: string;
        tempUnlockBy: string;
        remainingMinutes: number;
        historyCount: number;
        lastHistory: Record<string, any> | null;
      }>;
    }>('/finance/period-locks', { params: year ? { year } : undefined }),
  lockPeriod: (payload: { month: string; level: 'soft' | 'hard'; note?: string; lockUpTo?: boolean; skipPreCloseAudit?: boolean }) =>
    api.post<any>('/finance/period-locks/lock', payload),
  tempUnlockPeriod: (payload: { month: string; durationMinutes: number; reason: string }) =>
    api.post<any>('/finance/period-locks/temp-unlock', payload),
  unlockPeriod: (payload: { month: string; reason: string; unlockFrom?: boolean }) =>
    api.post<any>('/finance/period-locks/unlock', payload),
  runBooksAudit: (period: string) =>
    api.get<{
      period: string;
      from: string;
      to: string;
      checkedAt: string;
      summary: {
        totalRules: number;
        errorCount: number;
        blockCount: number;
        warnCount: number;
        ignoredCount: number;
        passedCount: number;
        canLockPeriod: boolean;
      };
      rules: Array<{
        code: string;
        title: string;
        category: string;
        severity: 'error' | 'block' | 'warn';
        effectiveStatus: 'error' | 'block' | 'warn' | 'ignored' | 'passed';
        issueCount: number;
        fingerprint: string;
        ignored: boolean;
        ignoreReason: string;
        ignoredBy: string;
        ignoredAt: string;
        linkPath: string;
        guidance: string;
        samples: Array<{ ref: string; detail: string }>;
      }>;
      compiler?: any;
    }>('/finance/books/audit-check', { params: { period } }),
  getAccountingCompiler: () => api.get<any>('/finance/accounting-compiler'),
  reconcile131: () => api.get<any>('/finance/reconcile-131'),
  listSupplierWallets: () => api.get<{ wallets: any[]; totalEntries: number }>('/finance/supplier-wallets'),
  recordSupplierWalletEntry: (payload: Record<string, any>) => api.post<any>('/finance/supplier-wallets/entry', payload),
  reclassify331: (payload: Record<string, any>) => api.post<any>('/finance/supplier-wallets/reclassify-331', payload),
  listPrepaidSchedules: (prepaidKey?: string) => api.get<{ items: any[] }>('/finance/prepaid-expenses/schedule', { params: prepaidKey ? { prepaidKey } : undefined }),
  generatePrepaidSchedule: (payload: Record<string, any>) => api.post<any>('/finance/prepaid-expenses/generate-schedule', payload),
  listAssetComponents: () => api.get<{ items: any[] }>('/finance/asset-components'),
  createAssetComponent: (payload: Record<string, any>) => api.post<any>('/finance/asset-components', payload),
  listTaxRuleVersions: () => api.get<{ items: any[] }>('/finance/tax-rule-versions'),
  ignoreBooksAuditRule: (payload: { period: string; ruleCode: string; fingerprint: string; reason: string }) =>
    api.post<any>('/finance/books/audit-ignore', payload),
  clearBooksAuditIgnore: (period: string, ruleCode: string) =>
    api.delete<any>('/finance/books/audit-ignore', { params: { period, ruleCode } }),
  getB09Notes: (year: string) =>
    api.get<{ year: string; version: number; fields: Record<string, string>; updatedAt: string | null; updatedBy: string }>('/finance/b09-notes', { params: { year } }),
  saveB09Notes: (payload: { year: string; version?: number; fields: Record<string, string> }) =>
    api.put<{ year: string; version: number; fields: Record<string, string>; updatedAt: string; updatedBy: string }>('/finance/b09-notes', payload),
  lookupTaxCode: (mst: string, refresh = false) =>
    api.get<{ mst: string; found: boolean; source: string; name: string; shortName: string; address: string; status: string; externalError?: string; internalMatches: any[] }>('/finance/tax-code-lookup', { params: { mst, ...(refresh ? { refresh: '1' } : {}) } }),
  listVoucherNumbering: () =>
    api.get<{ rules: any[]; renumerableTypes: string[] }>('/finance/voucher-numbering'),
  updateVoucherNumbering: (code: string, payload: Record<string, unknown>) =>
    api.put<{ rule: any }>(`/finance/voucher-numbering/${encodeURIComponent(code)}`, payload),
  previewBatchRenumber: (payload: { voucherType: string; fromDate: string; toDate: string; startNumber?: number; sortOrder?: 'asc' | 'desc'; branchCode?: string }) =>
    api.post<any>('/finance/voucher-renumber/preview', payload),
  applyBatchRenumber: (payload: { voucherType: string; fromDate: string; toDate: string; startNumber?: number; sortOrder?: 'asc' | 'desc'; branchCode?: string; reason: string }) =>
    api.post<any>('/finance/voucher-renumber/apply', payload),
  listVoucherTrash: (params?: { type?: string; search?: string }) =>
    api.get<{ items: any[]; total: number; preservedCount: number; preservedNumbers: any[] }>('/finance/voucher-trash', { params }),
  restoreVoucherFromTrash: (trashId: string, reason: string) =>
    api.post<any>(`/finance/voucher-trash/${encodeURIComponent(trashId)}/restore`, { reason }),
  hardDeleteVoucherFromTrash: (trashId: string, reason: string) =>
    api.delete<any>(`/finance/voucher-trash/${encodeURIComponent(trashId)}`, { params: { reason } }),
  listTransactionCodes: () =>
    api.get<{ items: any[] }>('/finance/transaction-codes'),
  createTransactionCode: (payload: Record<string, unknown>) =>
    api.post<{ item: any; items: any[] }>('/finance/transaction-codes', payload),
  updateTransactionCode: (code: string, payload: Record<string, unknown>) =>
    api.put<{ item: any; items: any[] }>(`/finance/transaction-codes/${encodeURIComponent(code)}`, payload),
  deleteTransactionCode: (code: string) =>
    api.delete<{ deleted: boolean; items: any[] }>(`/finance/transaction-codes/${encodeURIComponent(code)}`),
  listStatCodes: (dimension?: string) =>
    api.get<{ dimensions: Array<{ key: string; label: string }>; items: any[] }>('/finance/stat-codes', { params: dimension ? { dimension } : undefined }),
  createStatCode: (payload: Record<string, unknown>) =>
    api.post<{ item: any; items: any[] }>('/finance/stat-codes', payload),
  updateStatCode: (id: string, payload: Record<string, unknown>) =>
    api.put<{ item: any; items: any[] }>(`/finance/stat-codes/${encodeURIComponent(id)}`, payload),
  deleteStatCode: (id: string) =>
    api.delete<{ deleted: boolean; items: any[] }>(`/finance/stat-codes/${encodeURIComponent(id)}`),
  getStatCodeRules: () =>
    api.get<{ rules: any[] }>('/finance/stat-code-rules'),
  saveStatCodeRules: (rules: any[]) =>
    api.put<{ rules: any[] }>('/finance/stat-code-rules', { rules }),
  validateStatDimensions: (lines: any[]) =>
    api.post<{ blocked: boolean; errors: any[]; warnings: any[] }>('/finance/stat-code-rules/validate', { lines }),
  getDimensionProfitLoss: (params: { dimension: string; from?: string; to?: string }) =>
    api.get<{ dimension: string; from: string; to: string; totals: { revenue: number; expense: number; profit: number }; rows: any[] }>('/finance/reports/dimension-pnl', { params }),
  getEntrySettings: () =>
    api.get<{ settings: any }>('/finance/entry-settings'),
  saveEntrySettings: (settings: Record<string, unknown>) =>
    api.put<{ settings: any }>('/finance/entry-settings', { settings }),
  getLoanMaturitySplit: (asOfDate?: string) =>
    api.get<any>('/finance/loans/maturity-split', { params: asOfDate ? { asOfDate } : undefined }),
  accrueLoanInterest: (loanKey: string, payload: { period: string; entryDate: string; amount: number; debitAccount?: string; creditAccount?: string; description?: string }) =>
    api.post<{ record: any }>(`/finance/loans/${encodeURIComponent(loanKey)}/accrue-interest`, payload),
  checkLoanVoucher341: (payload: { debitAccount?: string; creditAccount?: string; amount?: number; loanKey?: string }) =>
    api.post<{ touches341: boolean; warnings: string[]; blocked: boolean }>('/finance/loans/check-341-voucher', payload),
  listCustomerCreditLimits: () =>
    api.get<{ items: any[]; limitsMap: Record<string, any> }>('/finance/credit-limits'),
  saveCustomerCreditLimits: (payload: Record<string, unknown>) =>
    api.put<{ updatedCount: number; limitsMap: Record<string, any> }>('/finance/credit-limits', payload),
  evaluateCustomerCreditLimit: (payload: { customerKey: string; customerName?: string; pendingOrderAmountVnd: number }) =>
    api.post<any>('/finance/credit-limits/evaluate', payload),
  getQuoteOptions: (docKey: string) =>
    api.get<{ docKey: string; options: any[]; summary: any[] }>(`/finance/quotes/options/${encodeURIComponent(docKey)}`),
  saveQuoteOptions: (docKey: string, options: any[]) =>
    api.put<{ docKey: string; options: any[]; summary: any[] }>(`/finance/quotes/options/${encodeURIComponent(docKey)}`, { options }),
  allocatePurchaseLandedCost: (payload: { totalExtraCost: number; method: 'value' | 'quantity' | 'manual'; items: any[]; postToLedger?: boolean; entryDate?: string; creditAccount?: string; feeInvoiceRef?: string; description?: string }) =>
    api.post<{ allocation: any; postedEntry: any | null; item?: any | null }>('/finance/purchases/landed-cost-allocate', payload),
  reversePurchaseLandedCost: (key: string, payload: { reason: string; reverseDate?: string }) =>
    api.post<{ item: any; reversalGl: any }>(`/finance/purchases/landed-cost-allocate/${encodeURIComponent(key)}/reverse`, payload),
  listGrniAccruals: () =>
    api.get<{ items: any[] }>('/finance/purchases/grni-accruals'),
  createGrniAccrual: (payload: { receiptDate: string; supplierId?: string; supplierName: string; itemId?: string; itemName: string; quantity: number; provisionalAmountVnd: number; inventoryAccount?: string; code?: string }) =>
    api.post<{ item: any; glRecord: any }>('/finance/purchases/grni-accruals', payload),
  matchGrniInvoice: (key: string, payload: { invoiceNumber: string; invoiceDate: string; invoicedAmountVnd: number; invoiceVatVnd?: number; soldQuantity?: number }) =>
    api.post<{ item: any; glRecord: any | null }>(`/finance/purchases/grni-accruals/${encodeURIComponent(key)}/match-invoice`, payload),
  listMigrationBatches: () =>
    api.get<{ batches: any[] }>('/finance/migration-bundle/history'),
  previewMigrationBundle: (payload: Record<string, unknown>) =>
    api.post<any>('/finance/migration-bundle/preview', payload),
  commitMigrationBundle: (payload: Record<string, unknown>) =>
    api.post<{ batchId: string; insertedCount: number; preview: any }>('/finance/migration-bundle/commit', payload),
  rollbackMigrationBundle: (batchId: string, reason: string) =>
    api.post<{ rolledBack: boolean; batchId: string; removedCount: number }>(`/finance/migration-bundle/${encodeURIComponent(batchId)}/rollback`, { reason }),
  getFxRates: () =>
    api.get<{ rates: Array<{ currency: string; name: string; buyRate: number; sellRate: number; effectiveDate: string; source: string }> }>('/finance/fx-rates'),
  saveFxRates: (rates: Array<{ currency: string; name: string; buyRate: number; sellRate: number; effectiveDate: string; source: string }>) =>
    api.put<{ rates: any[] }>('/finance/fx-rates', { rates }),
  previewFxRevaluation: (payload: { asOfDate: string; positions: any[]; rates?: any[] }) =>
    api.post<any>('/finance/fx-revaluation/preview', payload),
  postFxRevaluation: (payload: { asOfDate: string; positions: any[]; rates?: any[]; description?: string }) =>
    api.post<{ record: any; preview: any }>('/finance/fx-revaluation/post', payload),
  getCatalogCodeRules: () =>
    api.get<{ rules: Array<{ catalog: string; label: string; prefix: string; digits: number; nextNumber: number; enabled: boolean }> }>('/finance/catalog-code-rules'),
  saveCatalogCodeRules: (rules: Array<{ catalog: string; prefix: string; digits: number; nextNumber: number; enabled: boolean }>) =>
    api.put<{ rules: any[] }>('/finance/catalog-code-rules', { rules }),
  getCatalogCodeReview: () =>
    api.get<{ totalIssues: number; issues: Array<{ catalog: string; catalogLabel: string; recordKey: string; code: string; name: string; issueType: 'missing' | 'duplicate' | 'invalid_chars'; message: string }> }>('/finance/catalog-code-review'),
  createWarrantyApOffset: (payload: { partnerName: string; offsetDate: string; amount: number; note?: string }) =>
    api.post<{ record: any }>('/finance/debt-offsets/warranty-ap', payload),
  getReportCenterCatalog: () =>
    api.get<{ themes: Array<{ key: string; label: string; reports: Array<{ id: string; code: string; title: string; description: string }> }> }>('/finance/reports/center-catalog'),
  getReportCenterData: (params: { reportId: string; from?: string; to?: string }) =>
    api.get<{ reportId: string; title: string; from: string; to: string; headers: string[]; rows: (string | number)[][]; totalCount: number }>('/finance/reports/center-data', { params }),
  transferOrDisposePrepaid: (key: string, payload: { actionType: 'transfer' | 'dispose'; effectiveDate: string; reason: string; newDepartment?: string; newExpenseAccount?: string; disposeType?: 'Hỏng' | 'Mất' | 'Thanh lý'; expenseAccount?: string; allocateRemainingNow?: boolean }) =>
    api.post<{ record: any; glRecord: any | null }>(`/finance/prepaid/${encodeURIComponent(key)}/transfer-or-dispose`, payload),
  listPosShifts: () =>
    api.get<{ shifts: any[]; orders: any[] }>('/finance/pos/shifts'),
  openPosShift: (payload: { storeName: string; openingCash: number; note?: string }) =>
    api.post<{ shift: any }>('/finance/pos/shifts', payload),
  closePosShift: (shiftKey: string, payload: { actualClosingCash: number; note?: string }) =>
    api.post<{ shift: any }>(`/finance/pos/shifts/${encodeURIComponent(shiftKey)}/close`, payload),
  createPosOrder: (payload: { shiftKey: string; customerName?: string; paymentMethod: 'cash' | 'transfer'; lines: Array<{ name: string; sku?: string; quantity: number; unitPrice: number }> }) =>
    api.post<{ order: any }>('/finance/pos/orders', payload),
  listRmaTickets: () =>
    api.get<{ tickets: any[] }>('/finance/rma/tickets'),
  createRmaTicket: (payload: Record<string, unknown>) =>
    api.post<{ ticket: any }>('/finance/rma/tickets', payload),
  runRmaAction: (ticketKey: string, payload: { action: 'assign' | 'reschedule' | 'verify_serial' | 'request_parts' | 'claim_1388' | 'quote_out' | 'complete' | 'cancel'; technicianName?: string; dueDate?: string; serialNumber?: string; invoiceNumber?: string; partsCostVnd?: number; manufacturerClaim1388Vnd?: number; customerQuoteVnd?: number; note?: string }) =>
    api.post<{ ticket: any }>(`/finance/rma/tickets/${encodeURIComponent(ticketKey)}/action`, payload),
  getInvoiceClearingCandidates: (side: 'receivable' | 'payable' = 'receivable') =>
    api.get<{ side: string; unpaidInvoices: any[]; availableVouchers: any[]; history: any[] }>('/finance/debt-clearing/candidates', { params: { side } }),
  applyInvoiceClearing: (payload: { side: 'receivable' | 'payable'; cashVoucherId: string; clearingDate: string; note?: string; allocations: Array<{ documentKey: string; amount: number }> }) =>
    api.post<{ clearings: any[]; totalCleared: number }>('/finance/debt-clearing/apply', payload),
  listDeferredRevenue: () =>
    api.get<{ items: any[] }>('/finance/deferred-revenue'),
  createDeferredRevenue: (payload: Record<string, unknown>) =>
    api.post<{ item: any }>('/finance/deferred-revenue', payload),
  recognizeDeferredRevenue: (key: string, payload: { period: string; entryDate: string; recognizeAllRemaining?: boolean }) =>
    api.post<{ item: any; glRecord: any }>(`/finance/deferred-revenue/${encodeURIComponent(key)}/recognize`, payload),
  cancelDeferredRevenue: (key: string, payload: { cancelDate: string; refundAccount?: string; reason: string }) =>
    api.post<{ item: any; glRecord: any | null }>(`/finance/deferred-revenue/${encodeURIComponent(key)}/cancel`, payload),
  getRiskySupplierExposure: () =>
    api.get<{ riskyCount: number; matchedCount: number; totalExposureVnd: number; totalVatAtRiskVnd: number; matches: any[] }>('/finance/tax/risky-exposure'),
  listTreasuryPayments: () =>
    api.get<{ subItemsCatalog: Array<{ subItem: string; chapter: string; label: string; account: string }>; items: any[] }>('/finance/tax/treasury-payments'),
  createTreasuryPayment: (payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord: any }>('/finance/tax/treasury-payments', payload),
  mergeDuplicateCatalog: (payload: { entityType: 'contact' | 'inventory'; sourceKey: string; targetKey: string; reason: string }) =>
    api.post<{ merged: boolean; updatedReferences: number }>('/finance/catalogs/merge-duplicates', payload),
  batchPostOrUnpostGl: (payload: { mode: 'post' | 'unpost'; keys: string[]; reason?: string }) =>
    api.post<{ mode: string; updatedCount: number; skipped: any[] }>('/finance/general-ledger/batch-post-unpost', payload),
  listDebtReminders: () =>
    api.get<{ items: any[] }>('/finance/debt/reminder-history'),
  sendDebtReminderEmail: (payload: { partnerName: string; recipientEmail: string; amountDue: number; subject: string; bodyText: string }) =>
    api.post<{ reminder: any }>('/finance/debt/send-reminder-email', payload),
  listReportSchedules: () =>
    api.get<{ items: any[] }>('/finance/reports/schedules'),
  createReportSchedule: (payload: Record<string, unknown>) =>
    api.post<{ item: any }>('/finance/reports/schedules', payload),
  toggleReportSchedule: (key: string, active: boolean) =>
    api.patch<{ item: any }>(`/finance/reports/schedules/${encodeURIComponent(key)}`, { active }),
  deleteReportSchedule: (key: string) =>
    api.delete<{ deleted: boolean }>(`/finance/reports/schedules/${encodeURIComponent(key)}`),
  getElevenPointAudit: (params?: { from?: string; to?: string }) =>
    api.get<{ from: string; to: string; totals: { totalGroups: number; passedGroups: number; warnGroups: number; errorGroups: number }; groups: any[] }>('/finance/books/eleven-point-audit', { params }),
  listSalesPricePolicies: () =>
    api.get<{ items: any[] }>('/finance/sales/price-policies'),
  createSalesPricePolicy: (payload: Record<string, unknown>) =>
    api.post<{ item: any }>('/finance/sales/price-policies', payload),
  deleteSalesPricePolicy: (key: string) =>
    api.delete<{ deleted: boolean }>(`/finance/sales/price-policies/${encodeURIComponent(key)}`),
  evaluateSalesPricePolicy: (payload: { sku: string; customerGroup?: string; quantity: number; asOfDate?: string; fallbackUnitPrice?: number }) =>
    api.post<any>('/finance/sales/price-policies/evaluate', payload),
  listUomConversions: () =>
    api.get<{ items: any[] }>('/finance/inventory/uom-conversions'),
  createUomConversion: (payload: Record<string, unknown>) =>
    api.post<{ item: any }>('/finance/inventory/uom-conversions', payload),
  deleteUomConversion: (key: string) =>
    api.delete<{ deleted: boolean }>(`/finance/inventory/uom-conversions/${encodeURIComponent(key)}`),
  previewFourMethodCosting: (payload: { method: 'weighted_period' | 'moving_average' | 'fifo' | 'specific'; itemKey?: string; openingQty?: number; openingValueVnd?: number; movements?: any[] }) =>
    api.post<any>('/finance/inventory/costing-preview', payload),
  calcFxOutflowRate: (payload: { account: string; currency: string; openingForeign: number; openingVnd: number; movements: any[] }) =>
    api.post<any>('/finance/fx/outflow-rate-calc', payload),
  postFxOutflowRate: (payload: { entryDate: string; account: string; currency: string; openingForeign: number; openingVnd: number; movements: any[] }) =>
    api.post<{ record: any; calc: any }>('/finance/fx/outflow-rate-post', payload),
  revalueOrTransferAsset: (payload: { actionType: 'revalue' | 'lease_to_owned'; assetKey: string; effectiveDate: string; reason: string; newCost?: number; newDepr?: number }) =>
    api.post<{ asset: any; glRecord: any | null }>('/finance/assets/revalue-or-lease-transfer', payload),
  listAssetStocktakes: () =>
    api.get<{ items: any[] }>('/finance/assets/stocktakes'),
  createAssetStocktake: (payload: Record<string, unknown>) =>
    api.post<{ item: any }>('/finance/assets/stocktakes', payload),
  adjustPrepaid242: (key: string, payload: { newTotalAmount?: number; newAllocationMonths?: number; reason: string }) =>
    api.post<{ record: any }>(`/finance/prepaid/${encodeURIComponent(key)}/adjust`, payload),
  listRecurringEntries: () =>
    api.get<{ items: any[] }>('/finance/recurring-entries'),
  createRecurringEntry: (payload: Record<string, unknown>) =>
    api.post<{ item: any }>('/finance/recurring-entries', payload),
  runRecurringEntry: (key: string, payload: { entryDate: string }) =>
    api.post<{ item: any; glRecord: any }>(`/finance/recurring-entries/${encodeURIComponent(key)}/run`, payload),
  deleteRecurringEntry: (key: string) =>
    api.delete<{ deleted: boolean }>(`/finance/recurring-entries/${encodeURIComponent(key)}`),
  extractAiVoucherDraft: (rawText: string) =>
    api.post<{ draft: any }>('/finance/ai/extract-voucher-draft', { rawText }),
  listSixMethodCosting: () =>
    api.get<{ methods: Array<{ key: string; label: string }>; runs: any[] }>('/finance/costing/six-methods'),
  calculateSixMethodCosting: (payload: Record<string, unknown>) =>
    api.post<any>('/finance/costing/six-methods/calculate', payload),
  saveAndPostSixMethodCosting: (payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord: any | null }>('/finance/costing/six-methods/save-and-post', payload),
  listCustomsVouchers: () =>
    api.get<{ items: any[] }>('/finance/trade/customs-vouchers'),
  previewCustomsTaxes: (payload: Record<string, unknown>) =>
    api.post<any>('/finance/trade/customs-preview', payload),
  createCustomsVoucher: (payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord: any | null }>('/finance/trade/customs-vouchers', payload),
  getDualBookAndCustomFields: () =>
    api.get<{ activeBook: 'financial' | 'management'; managementBookEnabled: boolean; defaultEntryTargetBook: 'both' | 'financial' | 'management'; customFields: Array<{ index: number; key: string; label: string; type: string; enabled: boolean }>; updatedAt?: string; updatedBy?: string }>('/finance/books/dual-book-and-custom-fields'),
  saveDualBookAndCustomFields: (payload: Record<string, unknown>) =>
    api.put<any>('/finance/books/dual-book-and-custom-fields', payload),
  getBranchConsolidationReport: (params?: { from?: string; to?: string }) =>
    api.get<any>('/finance/consolidation/branch-report', { params }),
  createBranchAllocation: (payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord: any | null }>('/finance/consolidation/branch-allocation', payload),
  createInterbranchElimination: (payload: Record<string, unknown>) =>
    api.post<{ item: any }>('/finance/consolidation/eliminations', payload),
  getEcommerceChannelsAndSettlements: () =>
    api.get<{ channels: any[]; settlements: any[] }>('/finance/ecommerce/channels'),
  saveEcommerceChannels: (channels: any[]) =>
    api.put<{ channels: any[] }>('/finance/ecommerce/channels', { channels }),
  reconcileAndPostEcommerce: (payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord: any | null; replayed?: boolean }>('/finance/ecommerce/reconcile-and-post', payload),
  checkVatDeduction: (payload: Record<string, unknown>) =>
    api.post<{ result: any }>('/finance/tax/vat-deduction-check', payload),
  listVatDeclarations: () =>
    api.get<{ items: any[] }>('/finance/tax/vat-declarations'),
  createVatDeclaration: (payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord: any | null }>('/finance/tax/vat-declarations', payload),
  listCitProvisionals: () =>
    api.get<{ items: any[] }>('/finance/tax/cit-provisionals'),
  createCitProvisional: (payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord: any | null }>('/finance/tax/cit-provisionals', payload),
  listFinanceLeases: () =>
    api.get<{ items: any[] }>('/finance/assets/finance-leases'),
  createFinanceLease: (payload: Record<string, unknown>) =>
    api.post<{ item: any; asset: any; glRecord: any }>('/finance/assets/finance-leases', payload),
  payFinanceLease: (key: string, payload: { paymentDate: string; principalPaidVnd: number; interestPaidVnd?: number; earlyFeeVnd?: number; cashAccount?: string; isEarlySettlement?: boolean }) =>
    api.post<{ item: any; glRecord: any }>(`/finance/assets/finance-leases/${encodeURIComponent(key)}/pay`, payload),
};

export const inputEInvoicesApi = {
  list: (params?: { from?: string; to?: string; search?: string; compliance?: string }) =>
    api.get<{
      data: Array<Record<string, any>>;
      summary: {
        totalCount: number;
        totalSubtotal: number;
        totalVat: number;
        deductibleVatTotal: number;
        totalAmount: number;
        riskNonCashCount: number;
        postedCount: number;
      };
      bankOutCandidates: Array<{ id: string; date: string; amount: number; remainingAmount: number; companyId: string; shopId: string; content: string; referenceCode: string; accountNumber: string }>;
    }>('/finance/input-einvoices', { params }),
  importXml: (files: Array<{ fileName: string; xmlText: string }>) =>
    api.post<{ totalFiles: number; createdCount: number; skippedCount: number; matchedBankCount: number; errors: Array<{ fileName: string; error: string; code?: string; conflict?: any }> }>('/finance/input-einvoices/import-xml', { files }, { timeout: 120000 }),
  importRows: (rows: Array<Record<string, unknown>>) =>
    api.post<{ totalRows: number; createdCount: number; skippedCount: number; matchedBankCount: number; errors: Array<{ row: number; error: string }> }>('/finance/input-einvoices/import-rows', { rows }, { timeout: 120000 }),
  create: (payload: Record<string, unknown>) =>
    api.post<{ invoice: Record<string, any> }>('/finance/input-einvoices', payload),
  update: (id: string, payload: Record<string, unknown>) =>
    api.patch<{ invoice: Record<string, any> }>(`/finance/input-einvoices/${encodeURIComponent(id)}`, payload),
  remove: (id: string) =>
    api.delete<{ deleted: boolean }>(`/finance/input-einvoices/${encodeURIComponent(id)}`),
  postToGl: (id: string, payload?: { entryDate?: string; expenseAccount?: string; vatAccount?: string; payableAccount?: string; mode?: 'standard' | 'split_from_paid' }) =>
    api.post<{ invoice: Record<string, any>; ledgerEntry: Record<string, any> }>(`/finance/input-einvoices/${encodeURIComponent(id)}/post-gl`, payload || {}),
};

export const debtOffsetApi = {
  listCandidates: () =>
    api.get<{
      candidates: Array<{
        partnerKey: string;
        partnerName: string;
        taxCode: string;
        receivableTotal: number;
        payableTotal: number;
        maxOffsetAmount: number;
        salesVouchers: Array<{ key: string; code: string; documentDate: string; dueDate: string; remainingAmount: number }>;
        purchaseVouchers: Array<{ key: string; code: string; documentDate: string; dueDate: string; remainingAmount: number }>;
      }>;
      history: Array<Record<string, any>>;
    }>('/finance/debt-offsets/candidates'),
  createOffset: (payload: { partnerKey: string; offsetDate: string; amount: number; note?: string }) =>
    api.post<{ offset: Record<string, any> }>('/finance/debt-offsets', payload),
};

export const fiscalYearsApi = {
  list: () => api.get<{ data: Array<Record<string, any>> }>('/finance/fiscal-years'),
  upsert: (payload: { year: string; accountingRegime: string; startDate?: string; endDate?: string; status?: string }) =>
    api.post<{ fiscalYear: Record<string, any>; data: Array<Record<string, any>> }>('/finance/fiscal-years', payload),
  previewRollover: (fromYear: number, toYear: number) =>
    api.get<{
      fromYear: string;
      toYear: string;
      cutoffDate: string;
      openingDate: string;
      sourceEntryCount: number;
      retainedEarnings4211NetCredit: number;
      totalDebit: number;
      totalCredit: number;
      balanced: boolean;
      alreadyRolledOver: boolean;
      lines: Array<{ account: string; debit: number; credit: number }>;
    }>('/finance/fiscal-years/rollover-preview', { params: { fromYear, toYear } }),
  executeRollover: (payload: { fromYear: number; toYear: number }) =>
    api.post<{ rollover: Record<string, any>; ledgerEntry: Record<string, any> }>('/finance/fiscal-years/rollover', payload),
};

export const chartOfAccountsApi = {
  importTemplate: () => api.post<{ template: { name: string; source: string; sourceUrl: string }; createdCount: number; skippedCount: number }>('/finance/chart-of-accounts/templates/import', {}),
  create: (record: Record<string, unknown>) => api.post<{ record: Record<string, any> }>('/finance/chart-of-accounts', { record }),
  update: (key: string, patch: Record<string, unknown>) => api.patch<{ record: Record<string, any> }>(`/finance/chart-of-accounts/${encodeURIComponent(key)}`, { patch }),
  remove: (key: string) => api.delete<{ deleted: boolean }>(`/finance/chart-of-accounts/${encodeURIComponent(key)}`),
};

export const documentNotesApi = {
  remind: (recordKey: string) => api.post<{ record: Record<string, any>; recipientCount: number }>(`/document-notes/${encodeURIComponent(recordKey)}/remind`),
};

export const inventoryApi = {
  createTransaction: (data: Record<string, unknown>) =>
    api.post<{ transaction: Record<string, any>; replayed: boolean }>('/finance/inventory/transactions', data),
  updateShipmentStatus: (transactionCode: string, status: string, reason?: string) =>
    api.post<{ transaction: Record<string, any> }>(`/finance/inventory/transactions/${encodeURIComponent(transactionCode)}/shipment-status`, { status, reason }),
  receiveShipmentReturn: (transactionCode: string, data: { returnCode: string; receivedDate: string; notes?: string; lines: Array<{ lineIndex: number; quantity: number }> }) =>
    api.post<{ receipt: Record<string, any>; transaction: Record<string, any>; replayed: boolean }>(`/finance/inventory/transactions/${encodeURIComponent(transactionCode)}/returns`, data),
};

export const assetsApi = {
  runDepreciation: (period: string, entries: Array<{ depreciationKey: string; amount: number; productionUnits?: number }>) =>
    api.post<{ period: string; count: number; totalAmount: number; records: Record<string, unknown>[] }>('/assets/depreciation-runs', { period, entries }),
};

export type PitFinalizationRow = {
  employeeId: string; employeeCode: string; employeeName: string; year: number; months: number; totalIncome: number; exemptIncome: number; insurance: number;
  personalDeduction: number; dependentMonths: number; dependentDeduction: number; taxableIncome: number; annualTax: number; withheld: number; difference: number;
  result: 'Nộp thêm' | 'Nộp thừa' | 'Đã nộp đủ'; deadline: string; legalBasis: string; authorizationProblems: string[];
  authorization: { authorized: boolean; at: string; recordedBy: string; selfAuthorized: boolean; otherIncomeMonthlyAverage: number } | null;
};
// Quyết toán thuế TNCN năm: bảng của doanh nghiệp (quản trị viên), của chính nhân viên, và ghi nhận ủy quyền (mẫu 08/UQ-QTT-TNCN).
export const pitFinalizationApi = {
  company: (year: number) => api.get<{ year: number; deadline: string; data: PitFinalizationRow[]; summary: { employees: number; authorized: number; totalIncome: number; annualTax: number; withheld: number; payable: number; refundable: number } }>('/finance/pit-finalization', { params: { year } }),
  mine: (year: number) => api.get<{ finalization: PitFinalizationRow }>('/employees/me/pit-finalization', { params: { year } }),
  authorize: (data: { year: number; employeeId?: string; authorized?: boolean; onlyIncomeConfirmed?: boolean; otherIncomeMonthlyAverage?: number }) =>
    api.post<{ finalization: PitFinalizationRow }>('/finance/pit-finalization/authorizations', data),
};

export type PitVoucher = {
  key: string; templateSymbol: string; series: string; number: string; source?: 'payroll' | 'casual'; employeeId: string; payeeKey?: string; year: number; fromMonth: number; toMonth: number;
  incomeType: string; paymentPeriod: string; months: number; totalIncome: number; taxableIncome: number; exemptIncome: number; insurance: number; charity: number; taxWithheld: number;
  company: { name: string; taxCode: string; address: string; phone: string };
  person: { name: string; employeeCode: string; taxCode: string; identityNumber: string; address: string; phone: string; nationality: string; resident: boolean };
  contentIssues: string[]; issuedAt: string; issuedBy: string; status: string; cancelledAt?: string; cancelledBy?: string; cancelReason?: string;
};
// Chứng từ khấu trừ thuế TNCN: lập từ phiếu lương đã chốt (quản trị viên), hủy kèm lý do, nhân viên xem của mình (cần PIN nếu đã đặt).
export const pitVouchersApi = {
  list: () => api.get<{ data: PitVoucher[] }>('/finance/pit-vouchers'),
  mine: () => api.get<{ data: PitVoucher[] }>('/employees/me/pit-vouchers'),
  issue: (data: { source?: 'payroll' | 'casual'; employeeId?: string; payeeKey?: string; year: number; fromMonth: number; toMonth: number; series: string; templateSymbol?: string }) => api.post<{ voucher: PitVoucher }>('/finance/pit-vouchers', data),
  cancel: (key: string, reason: string) => api.post<{ voucher: PitVoucher }>(`/finance/pit-vouchers/${encodeURIComponent(key)}/cancel`, { reason }),
};

export type ContractorTaxResult = {
  businessType: string; businessLabel: string; vatRate: number; citRate: number; amount: number; priceIncludesTax: boolean; vatApplicable: boolean;
  vatRevenue: number; vat: number; citRevenue: number; cit: number; totalTax: number; netPayment: number; filingMode: 'occurrence' | 'monthly'; deadline: string;
  journal: Array<{ account: string; debit: number; credit: number; note: string }>; warnings: string[];
};
export type ContractorTaxRecord = ContractorTaxResult & { key: string; contractorName: string; country: string; contractNo: string; taxIdentification: string; paymentDate: string; status: string; paidDate?: string; paidReference?: string; paidLate?: boolean };
export type ContractorTaxInput = { contractorName?: string; country?: string; contractNo?: string; taxIdentification?: string; businessType: string; amount: number; priceIncludesTax: boolean; vatApplicable: boolean; paymentDate: string; filingMode: 'occurrence' | 'monthly' };
// Thuế nhà thầu nước ngoài: máy chủ tính thuế GTGT, TNDN nộp thay, hạn khai và bút toán gợi ý; preview chỉ tính.
export const contractorTaxApi = {
  list: () => api.get<{ data: ContractorTaxRecord[]; businessTypes: Record<string, { label: string; vat: number; cit: number }> }>('/finance/contractor-taxes'),
  preview: (data: ContractorTaxInput) => api.post<{ result: ContractorTaxResult }>('/finance/contractor-taxes', { ...data, preview: true }),
  create: (data: ContractorTaxInput) => api.post<{ record: ContractorTaxRecord }>('/finance/contractor-taxes', data),
  markPaid: (key: string, data: { paidDate: string; reference: string }) => api.post<{ record: ContractorTaxRecord }>(`/finance/contractor-taxes/${encodeURIComponent(key)}/paid`, data),
};

export type CasualIncomeRecord = {
  key: string; payeeName: string; taxCode: string; identityNumber: string; address: string; description: string; contractType: 'none' | 'under_3_months'; paymentDate: string;
  amount: number; residency: 'resident' | 'non_resident'; commitment: boolean; rate: number; tax: number; netPayment: number; basis: string; warnings: string[];
  journal: Array<{ account: string; debit: number; credit: number; note: string }>;
};
export type CasualIncomeInput = { payeeName?: string; taxCode?: string; identityNumber?: string; address?: string; description?: string; contractType?: string; paymentDate: string; amount: number; residency: string; commitment: boolean };
// Thu nhập vãng lai: máy chủ tính thuế TNCN khấu trừ (10% cư trú từ 2 triệu đồng/lần, 20% không cư trú), tổng hợp theo tháng (cần PIN nếu đã đặt).
export const casualIncomeApi = {
  list: (year: number) => api.get<{ year: number; data: CasualIncomeRecord[]; months: Array<{ month: string; payments: number; amount: number; tax: number }>; commitmentWarnings: string[]; payees: Array<{ key: string; name: string; taxCode: string; identityNumber: string }> }>('/finance/casual-income', { params: { year } }),
  preview: (data: CasualIncomeInput) => api.post<{ result: CasualIncomeRecord }>('/finance/casual-income', { ...data, preview: true }),
  create: (data: CasualIncomeInput) => api.post<{ record: CasualIncomeRecord }>('/finance/casual-income', data),
};

export type HolidayItem = { date: string; name: string; kind: 'statutory' | 'announced' | 'compensation' };
export type HolidayCalendar = { year: number; weeklyRestDays: number[]; holidays: HolidayItem[]; statutory: HolidayItem[]; extraDays: Array<{ date: string; name: string }>; removedDates: string[] };
// Lịch nghỉ lễ, tết (có Tết Âm lịch, Giỗ Tổ theo lịch âm và nghỉ bù); quản trị viên sửa theo thông báo hằng năm.
export const holidayApi = {
  get: (year: number) => api.get<HolidayCalendar>('/attendance/holidays', { params: { year } }),
  save: (data: { year: number; weeklyRestDays: number[]; extraDays: Array<{ date: string; name: string }>; removedDates: string[] }) => api.put<HolidayCalendar>('/attendance/holidays', data),
};

// Gợi ý bảng công tháng: ngày công chuẩn, ngày lễ hưởng lương theo lịch nghỉ lễ và giờ làm thêm theo loại ngày từ đơn đã duyệt.
export const timesheetSuggestionApi = {
  get: (month: string, employeeCode: string) => api.get<{
    calendar: { month: string; days: number; weeklyRestDays: number; standardDays: number; holidayDays: number; workingDays: number; holidays: HolidayItem[] };
    overtime: Record<string, number>; approvedOvertimeCount: number;
  }>('/attendance/timesheet-suggestion', { params: { month, employeeCode } }),
};

export type PitDeclaration = {
  period: string; year: number; months: string[]; periodEnd: string; filingMethod: 'Tháng' | 'Quý'; mustFile: boolean; deadline: string; deadlineBasis: string;
  indicators: Record<string, number>; labels: Record<string, string>;
  rows: Array<{ key: string; name: string; source: 'payroll' | 'casual'; resident: boolean; hasLaborContract: boolean; payments: number; taxable: number; tax: number }>;
};
// Tờ khai khấu trừ thuế TNCN 05/KK-TNCN theo tháng (YYYY-MM) hoặc quý (YYYY-Qn), cần PIN nếu đã đặt.
export const pitDeclarationApi = {
  get: (period: string) => api.get<PitDeclaration>('/finance/pit-declaration', { params: { period } }),
};

export type ForeignWorkerReport = {
  period: string; start: string; end: string; deadline: string; label: string; total: number;
  byNationality: Array<{ key: string; total: number }>; byJobCategory: Array<{ key: string; total: number }>; byPermitStatus: Array<{ key: string; total: number }>;
  rows: Array<{ name: string; employeeCode: string; nationality: string; passportNumber: string; jobCategory: string; position: string; permitStatus: string; workPermitNumber: string; permitIssueDate: string; permitExpiryDate: string; visa: string; visaExpiryDate: string; residenceCard: string; residenceCardExpiryDate: string; contractCode: string; contractStart: string; contractEnd: string; issues: string[] }>;
};
// Báo cáo tình hình sử dụng người lao động nước ngoài theo kỳ 6 tháng (YYYY-H1) hoặc năm (YYYY).
export const foreignWorkerReportApi = {
  get: (period: string) => api.get<ForeignWorkerReport>('/hr/foreign-workers/report', { params: { period } }),
};

export const ekycApi = {
  getLanInfo: () => api.get<{ lanIp: string; port: number }>('/ekyc/lan-info'),
  createSession: (token?: string, userId?: string) => api.post<{ token: string; status: string }>('/ekyc/session', { token, userId }),
  connectSession: (token: string) => api.post<{ success: boolean; status: string }>(`/ekyc/session/${encodeURIComponent(token)}/connect`, {}),
  verifySession: (token: string, data: any) => api.post(`/ekyc/session/${encodeURIComponent(token)}/verify`, { data }),
  // Rút đồng ý xử lý dữ liệu sinh trắc học: xóa ảnh, video eKYC khỏi hồ sơ (chính nhân viên, hoặc quản trị viên truyền userId).
  withdrawConsent: (userId?: string, reason?: string) => api.post<{ withdrawn: boolean; removedItems: number }>('/ekyc/withdraw', { userId, reason }),
  checkSessionStatus: (token: string, userId?: string) =>
    api.get<{ status: string; verified: boolean; connected?: boolean; data: any; verifiedAt?: string }>(
      `/ekyc/session/${encodeURIComponent(token)}/status${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`
    ),
};

export const softwareLicensesApi = {
  getAll: () => api.get<{ data: any[] }>('/assets/licenses'),
  create: (data: Record<string, unknown>) => api.post<{ record: any }>('/assets/licenses', data),
  allocate: (key: string, data: { name: string; email: string; deviceCode: string }) => api.post<{ record: any }>(`/assets/licenses/${encodeURIComponent(key)}/allocate`, data),
  renew: (key: string, data: { expireDate: string; annualCost: number }) => api.post<{ record: any }>(`/assets/licenses/${encodeURIComponent(key)}/renew`, data),
};

export const payrollLedgerApi = {
  legalParameters: (params?: { period?: string; region?: string }) =>
    api.get<{ data: Record<string, any> }>('/finance/payroll/legal-parameters', { params }),
  postedPeriods: () => api.get<{ periods: string[] }>('/finance/payroll/posted-periods'),
  disburse: (key: string, data: { sourceAccountId: string; paymentDate: string; settlementReference: string; amount?: number }) =>
    api.post<{ payroll: Record<string, unknown>; transaction: FinanceCashTransaction; ledgerEntry: Record<string, unknown> }>(`/finance/payroll/${encodeURIComponent(key)}/disburse`, data),
  preview: (data: { period: string; employerInsurance: number; insuranceBreakdown?: Record<string, number>; costAccount?: string }) => api.post<{ period: string; employeeCount: number; fingerprint: string; lines: Array<{ description: string; debitAccount: string; creditAccount: string; amount: number }> }>('/finance/payroll/ledger-preview', data),
  post: (data: { period: string; employerInsurance: number; insuranceBreakdown?: Record<string, number>; costAccount?: string; fingerprint: string }) => api.post<{ lines: Array<{ amount: number }> }>('/finance/payroll/ledger-post', data),
  previewAdjustment: (data: { period: string; employerInsurance: number; insuranceBreakdown?: Record<string, number>; costAccount?: string }) => api.post<{ period: string; sequence: number; employeeCount: number; fingerprint: string; lines: Array<{ description: string; debitAccount: string; creditAccount: string; amount: number }> }>('/finance/payroll/adjustment-preview', data),
  postAdjustment: (data: { period: string; employerInsurance: number; insuranceBreakdown?: Record<string, number>; costAccount?: string; fingerprint: string }) => api.post<{ lines: Array<{ amount: number }> }>('/finance/payroll/adjustment-post', data),
};

export const recruitmentAtsApi = {
  listApplicants: () => api.get<{ data: any[] }>('/hr/recruitment/applicants'),
  upsertApplicant: (data: Record<string, unknown>) => api.post<{ applicant: any; created: boolean; duplicateSignals: any[] }>('/hr/recruitment/applicants', data),
  purgeApplicant: (id: string, reason = '') => api.post<{ data: any }>(`/hr/recruitment/applicants/${encodeURIComponent(id)}/purge`, { reason }),
  checkInterviewConflict: (data: { interviewAt: string; durationMinutes?: number; roomName?: string; interviewer?: string; excludeCandidateKey?: string }) =>
    api.post<{ data: { hasConflict: boolean; conflicts: any[] } }>('/hr/recruitment/interviews/check-conflict', data),
  listConnections: () => api.get<{ data: any[] }>('/hr/recruitment/ats-connections'),
  createConnection: (data: Record<string, unknown>) => api.post<{ data: any }>('/hr/recruitment/ats-connections', data),
  syncConnection: (id: string, data: Record<string, unknown> = {}) => api.post<{ data: any }>(`/hr/recruitment/ats-connections/${encodeURIComponent(id)}/sync`, data),
  listLogs: (id: string) => api.get<{ data: any[] }>(`/hr/recruitment/ats-connections/${encodeURIComponent(id)}/logs`),
  transferToEmployee: (candidateKey: string, data: Record<string, unknown> = {}) =>
    api.post<{ data: any }>(`/hr/recruitment/candidates/${encodeURIComponent(candidateKey)}/transfer-to-employee`, data),
};

export type OverviewDomain =
  | 'executive'
  | 'finance'
  | 'einvoices'
  | 'commerce'
  | 'inventory_assets'
  | 'hr_payroll'
  | 'recruitment'
  | 'crm_projects'
  | 'portal_admin';

export interface OverviewMetricItem {
  key: string;
  label: string;
  value: number | null;
  formattedValue: string;
  unit: string;
  formula: string;
  updatedAt: string;
  priorValue: number | null;
  delta: number | null;
  deltaPercent: number | null;
  deltaLabel: string;
  trend: 'up' | 'down' | 'flat' | 'unavailable';
  dataCompleteness: 'complete' | 'partial' | 'empty';
  drilldownRoute: string;
  priority: 'high' | 'normal';
}

export const overviewMetricsApi = {
  getDomain: (domain: OverviewDomain, params?: { period?: string; comparePeriod?: string; companyId?: string; shopId?: string; currency?: string }) =>
    api.get<{
      data: {
        domain: OverviewDomain;
        period: string;
        comparePeriod: string;
        updatedAt: string;
        metrics: OverviewMetricItem[];
        priorityActions: Array<{ id: string; title: string; severity: string; moduleKey: string; entityId: string }>;
        preferences: { pinnedKeys: string[]; hiddenKeys: string[]; orderKeys: string[] };
      };
    }>(`/overviews/${encodeURIComponent(domain)}`, { params }),
  savePreferences: (data: { domain: OverviewDomain; pinnedKeys: string[]; hiddenKeys: string[]; orderKeys: string[] }) =>
    api.put<{ data: any }>('/overviews/preferences', data),
};

export const assetTransfersApi = {
  create: (data: Record<string, unknown>) => api.post<{ transfer: any }>('/assets/transfers', data),
  transition: (key: string, action: 'approve' | 'reject' | 'receive', data: Record<string, unknown> = {}) => api.post<{ transfer: any }>(`/assets/transfers/${encodeURIComponent(key)}/${action}`, data),
};

export const assetAllocationsApi = {
  create: (data: Record<string, unknown>) => api.post<{ record: any }>('/assets/allocations', data),
  confirm: (key: string, receiverName: string) => api.post<{ record: any }>(`/assets/allocations/${encodeURIComponent(key)}/confirm`, { receiverName }),
};

export const assetRepairsApi = {
  create: (data: Record<string, unknown>) => api.post<{ record: any }>('/assets/repairs', data),
  transition: (key: string, action: 'approve' | 'transition' | 'complete', data: Record<string, unknown> = {}) =>
    api.post<{ record: any }>(`/assets/repairs/${encodeURIComponent(key)}/${action}`, data),
};

export interface TaxHubPolicy {
  version: number;
  updatedAt: string;
  updatedBy: string;
  note: string;
  companyTaxProfile: {
    companyName: string;
    taxCode: string;
    registrationDate: string;
    revenueExemptionReviewedYear?: number | null;
    reviewedCitRevenue?: Record<number, number | null>;
    firstTimeSme: boolean;
    vatMethod: 'deduction' | 'direct';
    filingCycle: 'quarterly' | 'monthly';
    accountingRegime: 'TT99' | 'TT133';
    region: 'I' | 'II' | 'III' | 'IV';
    businessLicenseFeeExemptFrom: string;
    previousYearRevenue?: number | null;
  };
  vat: {
    baseRates: number[];
    specialCodes: Array<{ code: number; label: string }>;
    reducedPeriods: Array<{ id: string; from: string; to: string; reducedRate: number; standardRate: number; basis: string; excludedNote?: string }>;
    nonCashThresholds: Array<{ from: string; amount: number; basis: string }>;
  };
  cit: {
    tiers: Array<{ maxRevenue: number | null; rate: number; label: string }>;
    smeExemption: { enabled: boolean; firstRegistrationDate: string; exemptYears: number; reductionPercent: number; basis: string };
    lateInterestDailyRate: number;
  };
  pit: {
    sets: Array<{ from: string; personalDeduction: number; dependentDeduction: number; brackets: Array<{ upTo: number | null; rate: number }>; basis: string }>;
    casualWithholdingRate: number;
    casualThreshold: number;
    nonResidentRate: number;
    baseSalarySets: Array<{ from: string; amount: number; basis: string }>;
    regionalMinimumWages: Array<{ from: string; amounts: Record<'I' | 'II' | 'III' | 'IV', number>; basis: string }>;
    insuranceRates: {
      employee: { social: number; health: number; unemployment: number };
      employer: { social: number; health: number; unemployment: number };
      capMultiplier: number;
    };
  };
  fct: {
    businessTypes: Array<{ code: string; label: string; vatRate: number; citRate: number; basis: string }>;
    foreignVendors: Array<{ id: string; name: string; country: string; matchKeywords: string[]; businessType: string; selfDeclaresVnVat: boolean; defaultFilingMode: string }>;
  };
  marketplace: {
    effectiveFrom: string;
    basis: string;
    onlyWithholdForIndividualSellers: boolean;
    defaultCategory: string;
    categories: Array<{ code: string; label: string; vatRate: number; pitRate: number; active: boolean }>;
  };
  serviceCatalog: Array<{
    code: string;
    name: string;
    unit: string;
    vatMode: 'standard' | 'reduced_eligible' | 'fixed';
    fixedVatRate: number | null;
    revenueAccount: string;
    deferredAccount: string;
    autoIssueEinvoice: boolean;
    marketplaceCategory: string | null;
    isPassthrough: boolean;
    active: boolean;
  }>;
  paymentChannels: Array<{
    code: string;
    name: string;
    provider: string;
    channelType?: 'bank' | 'intermediary' | 'internal';
    ledgerAccount: string;
    feePercent: number;
    memoPrefixes: string[];
    settlementKeywords?: string[];
    includeInTax?: boolean;
    createEinvoice?: boolean;
    isNonCash: boolean;
    active: boolean;
  }>;
  invoiceTimingPolicy?: {
    approvalStatus: 'pending_accountant' | 'approved';
    approvedBy: string;
    approvedAt: string;
    approvalNote: string;
    legalBasis: string;
    rules: Record<string, string>;
  };
  eInvoicePolicy: {
    autoIssueMode: 'draft' | 'auto';
    defaultTemplateCode: string;
    defaultSeries: string;
    cashRegisterMode: boolean;
    defaultBuyerName: string;
    currency: string;
  };
}

export interface TaxHubApp {
  id: string;
  appCode: string;
  name: string;
  apiKeyPrefix: string;
  scopes: string[];
  webhookUrl: string;
  webhookSecretConfigured: boolean;
  defaultServiceCode: string;
  isActive: boolean;
  lastUsedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaxSourceRow {
  source: string;
  kind: string;
  label: string;
  count: number;
  amount: number;
  gross?: number;
  seller?: number;
}

export interface TaxSourceReport {
  from: string;
  to: string;
  sources: Array<{
    source: string;
    name: string;
    status: 'ok' | 'stale' | 'missing' | 'invalid';
    asOf?: string;
    rows: TaxSourceRow[];
  }>;
}

export interface TaxHubEvent {
  id: string;
  appCode: string;
  externalId: string;
  eventType: string;
  businessNature?: string;
  businessNatureLabel?: string;
  occurredAt: string;
  serviceCode: string;
  paymentChannel: string;
  paymentCode: string;
  grossAmount: number;
  subtotalAmount: number;
  vatRate: number;
  vatAmount: number;
  gatewayFee: number;
  netProceeds: number;
  customerCreditAmount?: number;
  escrowLiabilityAmount?: number;
  refundAmount?: number;
  platformFeeAmount?: number;
  feeInvoiceStatus?: string;
  feeInvoiceRef?: string;
  invoiceTiming?: string;
  journalLines?: Array<{ account: string; debit: number; credit: number; note?: string }>;
  ledgerSyncStatus?: string;
  taxExcludedReason?: string;
  marketplaceCategory: string;
  marketplaceVatWithheld: number;
  marketplacePitWithheld: number;
  sellerNetAmount: number;
  buyer: Record<string, any>;
  seller: Record<string, any>;
  bankTxId: string;
  einvoiceId: string;
  reconcileStatus: string;
}

export interface TaxHubBankTx {
  id: string;
  provider: string;
  providerTxId: string;
  bankBrand: string;
  accountNumber: string;
  transactionDate: string;
  transferType: 'in' | 'out';
  amount: number;
  referenceCode: string;
  paymentCode: string;
  content: string;
  probableApp: string;
  matchedEventId: string;
  reconcileStatus: 'matched' | 'unmatched' | 'intermediary_settlement' | 'needs_manual_review' | 'ignored' | string;
  flags: string[];
}

export interface TaxHubEInvoice {
  id: string;
  eventId: string;
  bankTxId?: string;
  cashTransactionId?: string;
  companyId?: string;
  shopId?: string;
  shopCode?: string;
  shopName?: string;
  hasShopSource?: boolean;
  shopActive?: boolean;
  salesDocId?: string;
  salesDocCode?: string;
  hasBankAndCash?: boolean;
  hasValidSalesDoc?: boolean;
  hasValidSourceDoc?: boolean;
  appCode: string;
  externalId: string;
  referenceCode: string;
  provider: string;
  environment: string;
  templateCode: string;
  invoiceSeries: string;
  invoiceNumber: string;
  cqtCode: string;
  issuedDate: string;
  subtotalAmount: number;
  vatRate: number;
  vatAmount: number;
  totalAmount: number;
  buyer: Record<string, any>;
  items?: Array<Record<string, any>>;
  status: string;
  trackingCode: string;
  pdfUrl: string;
  xmlUrl: string;
  lastError: string;
  primaryItemName?: string;
  primaryItemCode?: string;
  primaryUnit?: string;
  primaryVatRate?: number;
  hasGenericItemName?: boolean;
  itemWarnings?: Array<{ code: string; severity: string; message: string }>;
  cashSyncStatus?: 'synced' | 'pending_cash_approval' | 'bank_only_no_cash' | 'missing_cash';
  issuedWithoutCash?: boolean;
  readyToIssue?: boolean;
  paymentDetermination?: 'paid' | 'partially_paid' | 'netted_settlement' | 'cash_synced' | 'undetermined' | 'refunded' | 'not_applicable' | 'draft' | string;
  paymentDeterminationLabel?: string;
  paymentDeterminationHint?: string;
  links?: {
    eventId?: string;
    ledgerEntryKey?: string;
    glEntryKeys?: string[];
    bankTxId?: string;
    cashTransactionId?: string;
    cashTransactionCode?: string;
    cashTransactionStatus?: string;
    bankAccountId?: string;
    bankAccountName?: string;
    bankTransactionDate?: string;
    bankAmount?: number;
    paymentCode?: string;
    crmCustomerId?: string;
    crmCustomerCode?: string;
    sourceDocumentId?: string;
    parentEinvoiceId?: string;
    parentInvoiceNumber?: string;
    parentReferenceCode?: string;
    replacedByIds?: string[];
    documentLinksCount?: number;
    settledAmountVnd?: number;
    adjustmentType?: string;
    refundEventId?: string;
  };
}

export interface TaxHubBankCashSummaryItem {
  id: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  provider: string;
  displayName: string;
  totalBankTx: number;
  postedCount: number;
  unpostedCount: number;
  unpostedInCount: number;
  unpostedOutCount: number;
}

export interface TaxHubUnpostedBankCashItem {
  bankTxId: string;
  bankAccountId: string;
  bankAccountName: string;
  transferType: 'in' | 'out';
  voucherType: 'Thu' | 'Chi';
  amount: number;
  date: string;
  voucherDate: string;
  category: string;
  recipientOrPayer: string;
  payerName: string;
  description: string;
  debitAccount: string;
  creditAccount: string;
  business: string;
  reference: string;
  sourceDocument: string;
  attachmentCount: number;
  note: string;
  content: string;
  paymentCode: string;
  referenceCode: string;
  provider: string;
  shopId?: string;
  shopCode?: string;
  shopName?: string;
  invoiceNumber: string;
  invoiceRef: string;
  issuedWithoutCash: boolean;
  projectedBalanceAfter: number;
  legalOk: boolean;
  legalErrors: string[];
  department?: string;
  staffEmployeeCode?: string;
  status?: 'Đã hoàn thành' | 'Chờ duyệt';
  counterpartyType?: 'customer' | 'supplier' | 'partner' | 'employee' | 'other' | '';
  counterpartyContactId?: string;
  counterpartyAddress?: string;
  currency?: string;
  sourceDocumentNote?: string;
  skipAutoDraftEInvoice?: boolean;
  autoPostToCash?: boolean;
  matchedBy?: 'external_web' | 'shop_payment_code' | 'auto_rule' | 'default';
  matchedProductId?: string;
  matchedProductCode?: string;
  matchedProductName?: string;
  matchedProductUnit?: string;
  matchedProductVatRate?: number;
  matchedRuleId?: string;
  matchedRuleName?: string;
  externalTxId?: string;
  externalRefTxId?: string;
  externalOrderCode?: string;
  externalIntegrationId?: string;
  externalIntegrationName?: string;
  externalServiceName?: string;
  externalCustomerName?: string;
  externalAmountMismatch?: boolean;
}

export interface TaxHubUnpostedBankPreviewResponse {
  bankAccount: {
    id: string;
    bankName: string;
    accountNumber: string;
    displayName: string;
    ledgerAccountCode: string;
    openingBalance: number;
    currentBalance: number;
  } | null;
  accountingContext: {
    regime: string;
    regimeName: string;
    chartSource: string;
    validPostingOptions: Array<{ code: string; name: string }>;
  };
  automationSummary?: {
    usingBuiltInFallback: boolean;
    activeRulesCount: number;
    activeIntegrationsCount: number;
    matchedWebCount: number;
    matchedShopPaymentCodeCount?: number;
    matchedRuleCount: number;
  };
  gatewaySync?: any;
  totalUnposted: number;
  totalUnfiltered?: number;
  availableCategories?: string[];
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  summary?: {
    totalInCount: number;
    totalInVnd: number;
    totalOutCount: number;
    totalOutVnd: number;
    unfilteredInCount?: number;
    unfilteredOutCount?: number;
    byCategory?: Array<{
      transferType: string;
      voucherType: string;
      category: string;
      debitAccount: string;
      creditAccount: string;
      count: number;
      totalVnd: number;
    }>;
  };
  items: TaxHubUnpostedBankCashItem[];
}

export interface TaxHubEInvoiceBankCandidate {
  bankTxId: string;
  provider: string;
  bankAccountId: string;
  bankAccountName: string;
  accountNumber: string;
  transactionDate: string;
  amount: number;
  paymentCode: string;
  referenceCode: string;
  content: string;
  counterpartyName: string;
  cashSynced: boolean;
  cashTransactionId: string;
  cashTransactionCode: string;
  cashTransactionStatus: string;
  einvoiceId: string;
  invoiceNumber: string;
  invoiceStatus: string;
  cqtCode: string;
  shopId?: string;
  shopCode?: string;
  shopName?: string;
  shopActive?: boolean;
  shopDefaultItemName?: string;
  shopDefaultItemCode?: string;
  shopDefaultUnit?: string;
  shopDefaultVatRate?: number;
  shopDefaultProductId?: string;
  shopProducts?: Array<{ id: string; code: string; name: string; unit: string; unitPrice: number; vatRate: number; isDefault: boolean }>;
}

export interface TaxHubEInvoiceSyncSchedule {
  autoSyncEnabled: boolean;
  runs24x7: boolean;
  initialDelaySec: number;
  intervalSec: number;
  fullBackfillIntervalHours: number;
  incrementalPages: number;
  incrementalPerPage: number;
  fullBackfillMaxPages: number;
  fullBackfillPerPage: number;
  lastBackfillAt: string;
  lastBackfillFetched: number;
  lastBackfillCreated: number;
  lastBackfillUpdated: number;
}

export interface TaxHubEInvoiceItemSuggestion {
  itemName: string;
  itemCode: string;
  unit: string;
  vatRate: number;
  count: number;
  lastIssuedDate: string;
  source: string;
}

export interface TaxHubPreIssueCheckResponse {
  totalCandidates: number;
  blockingCount?: number;
  canIssue?: boolean;
  missingShopSourceCount?: number;
  missingSourceDocCount?: number;
  emptyItemNameCount?: number;
  amountMismatchCount?: number;
  blockingReasons?: string[];
  genericItemCount: number;
  vatMismatchCount: number;
  intermediaryBuyerCount?: number;
  nonDefaultBuyerCount?: number;
  requiresConfirmation: boolean;
  dominantSpecificItem: TaxHubEInvoiceItemSuggestion | null;
  suggestions: TaxHubEInvoiceItemSuggestion[];
  vatDistribution: Array<{ vatRate: number; count: number }>;
  itemDistribution: Array<{ itemName: string; itemCode: string; unit: string; vatRate: number; isGeneric: boolean; count: number }>;
  warnings: string[];
  sampleCandidates: Array<{
    id: string;
    referenceCode: string;
    issuedDate: string;
    totalAmount: number;
    buyerName: string;
    hasShopSource?: boolean;
    hasValidSourceDoc?: boolean;
    blockingReason?: string;
    hasIntermediaryBuyer?: boolean;
    intermediaryProvider?: string;
    hasNonDefaultBuyerName?: boolean;
    primaryItemName: string;
    primaryItemCode: string;
    primaryUnit: string;
    primaryVatRate: number;
    hasGenericItemName: boolean;
    warnings: Array<{ code: string; severity: string; message: string }>;
  }>;
}

export const taxHubApi = {
  getRules: (date?: string) => api.get<{
    policyVersion: number;
    date: string;
    allowedVatRates: number[];
    reducedVatPeriod: { from: string; to: string; rate: number } | null;
    nonCashThreshold: number;
  }>('/tax-hub/rules', date ? { params: { date } } : undefined),
  getPolicy: () => api.get<{ policy: TaxHubPolicy; versionCount: number; versions: Array<{ version: number; updatedAt: string; updatedBy: string; note: string }> }>('/tax-hub/policy'),
  savePolicy: (policy: TaxHubPolicy, note?: string) => api.put<{ policy: TaxHubPolicy }>('/tax-hub/policy', { policy, note }),
  resetPolicy: () => api.post<{ policy: TaxHubPolicy }>('/tax-hub/policy/reset', {}),
  restorePolicyVersion: (version: number) => api.post<{ policy: TaxHubPolicy }>(`/tax-hub/policy/versions/${version}/restore`, {}),
  quote: (payload: Record<string, unknown>) => api.post<{ quote: any }>('/tax-hub/quote', payload),
  getSourceReport: (params: { from: string; to: string }) => api.get<TaxSourceReport>('/tax-hub/reports/sources', { params }),
  getSummary: (params?: { from?: string; to?: string; appCode?: string }) => api.get<any>('/tax-hub/reports/summary', { params }),
  getMarketplaceReport: (params?: { from?: string; to?: string }) => api.get<any>('/tax-hub/reports/marketplace-withholding', { params }),
  getReconciliation: () => api.get<any>('/tax-hub/reconciliation'),
  runReconcile: () => api.post<{ matchedCount: number; remainingUnmatchedBank: number; remainingUnmatchedEvents: number; manualReviewCount?: number }>('/tax-hub/reconcile', {}),
  matchBankTransaction: (
    id: string,
    payload: { eventId?: string; action?: 'match' | 'intermediary_settlement' | 'unmatched' | 'ignore'; note?: string },
  ) => api.post<{ bankTx: TaxHubBankTx; event?: TaxHubEvent; status: string }>(`/tax-hub/bank-transactions/${encodeURIComponent(id)}/match`, payload),
  listEvents: (params?: { appCode?: string; paymentChannel?: string; businessNature?: string; reconcileStatus?: string; ledgerSyncStatus?: string; from?: string; to?: string; q?: string; limit?: number }) =>
    api.get<{ data: TaxHubEvent[]; total: number }>('/tax-hub/events', { params }),
  reclassifyEventNature: (id: string, payload: { businessNature: string; grossAmount?: number; gatewayFee?: number; customerCreditAmount?: number; note?: string; dryRun?: boolean }) =>
    api.patch<any>(`/tax-hub/events/${encodeURIComponent(id)}/nature`, payload),
  getIntermediaryReceivables: () => api.get<{ providers: any[]; totals: any }>('/tax-hub/intermediary/receivables'),
  importIntermediaryCsv: (payload: { provider: string; csvText: string; dryRun: boolean }) =>
    api.post<any>('/tax-hub/intermediary/import-csv', payload),
  recordIntermediaryFeeInvoice: (payload: { provider: string; invoiceCode: string; partnerName?: string; taxCode?: string; amount: number; vatRate: number; documentDate: string; description?: string }) =>
    api.post<any>('/tax-hub/intermediary/record-fee-invoice', payload),
  syncLedger: (payload: { from?: string; to?: string; appCode?: string; dryRun: boolean }) =>
    api.post<any>('/tax-hub/ledger/sync', payload),
  migrateLegacy: (payload: { dryRun: boolean; intermediaryCsv?: string; provider?: string }) =>
    api.post<any>('/tax-hub/migration/reclassify-legacy', payload),
  listBankTransactions: (params?: { bankAccountId?: string; provider?: string; transferType?: string; reconcileStatus?: string; accountNumber?: string; from?: string; to?: string; limit?: number | string }) =>
    api.get<{ data: Array<TaxHubBankTx & { bankAccountId?: string; postedCashCode?: string; balanceAfter?: number | null; counterpartyName?: string; counterpartyAccount?: string; counterpartyBank?: string }> }>('/tax-hub/bank-transactions', { params }),
  createBankTransaction: (payload: {
    bankAccountId: string;
    transferType: 'in' | 'out';
    amount: number;
    transactionDate: string;
    referenceCode?: string;
    content: string;
    counterpartyName?: string;
    counterpartyAccount?: string;
    counterpartyBank?: string;
    balanceAfter?: number | null;
  }) => api.post<{ data: TaxHubBankTx & { bankAccountId?: string; postedCashCode?: string } }>('/tax-hub/bank-transactions', payload),
  getBankCashSyncSummary: (accountId?: string) =>
    api.get<{
      bankAccounts: TaxHubBankCashSummaryItem[];
      selectedAccount: TaxHubBankCashSummaryItem | null;
      autoPostCashTransactions: boolean;
      sepayAutoPost: boolean;
      pay2sAutoPost: boolean;
    }>('/tax-hub/bank-transactions/cash-sync-summary', accountId ? { params: { accountId } } : undefined),
  getUnpostedBankPreview: (params?: {
    bankAccountId?: string;
    dateFrom?: string;
    dateTo?: string;
    transferType?: 'all' | 'in' | 'out';
    q?: string;
    contentQuery?: string;
    contentMode?: 'include' | 'exclude';
    counterpartyQuery?: string;
    minAmount?: number;
    maxAmount?: number;
    invoiceFilter?: string;
    legalFilter?: string;
    sourceFilter?: string;
    categoryFilter?: string;
    shopId?: string;
    sortBy?: string;
    syncGatewayFirst?: boolean;
    page?: number;
    limit?: number;
  }) =>
    api.get<TaxHubUnpostedBankPreviewResponse>('/tax-hub/bank-transactions/unposted-preview', {
      params: params ? {
        ...params,
        syncGatewayFirst: params.syncGatewayFirst ? '1' : undefined,
      } : undefined,
      timeout: 60000,
    }),
  postBankTransactionsToCash: (payload: {
    ids?: string[];
    items?: Array<Partial<TaxHubUnpostedBankCashItem> & { bankTxId: string }>;
    defaultStatus?: 'Đã hoàn thành' | 'Chờ duyệt';
    bankAccountId?: string;
    accountNumber?: string;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
    syncGatewayFirst?: boolean;
    autoPostCashTransactions?: boolean;
  }) =>
    api.post<{ postedCount: number; skippedCount: number; draftEInvoiceCreatedCount?: number; draftSkippedMissingShopCount?: number; results: any[]; gatewaySync?: any }>('/tax-hub/bank-transactions/post-to-cash', payload, { timeout: 120000 }),
  importBankStatement: (payload: {
    bankAccountId: string;
    fileName?: string;
    fileHash?: string;
    currency?: string;
    openingBalance?: number;
    closingBalance?: number;
    autoPostToCash?: boolean;
    defaultStatus?: 'Đã hoàn thành' | 'Chờ duyệt';
    dryRun?: boolean;
    lines: Array<{
      key?: string;
      rowNumber?: number;
      transactionDate: string;
      transactionDateTime?: string;
      valueDate?: string;
      direction: 'Thu' | 'Chi';
      amount: number;
      balance?: number;
      description?: string;
      counterparty?: string;
      counterpartyAccount?: string;
      reference?: string;
      transactionId?: string;
    }>;
  }) =>
    api.post<{
      dryRun: boolean;
      totalLines: number;
      validLines?: number;
      newBankCount?: number;
      insertedBankCount?: number;
      skippedAlreadySyncedCount: number;
      alreadyInCashCount?: number;
      willPostToCashCount?: number;
      postedCashCount?: number;
      skippedCashCount?: number;
      failedCashCount?: number;
      matchedEventCount?: number;
      openingBalanceBase?: number;
      estimatedNewBalance?: number;
      reconciledBankBalance?: number;
      statementClosingBalance?: number | null;
      lineStatuses: Record<string, {
        status: string;
        alreadySynced: boolean;
        alreadyPostedCash: boolean;
        projectedBalance?: number | null;
        matchedBankTxId?: string;
        matchedCashCode?: string;
        matchedRef?: string;
        paymentCode?: string;
      }>;
    }>('/tax-hub/bank-transactions/import-statement', payload, { timeout: 180000 }),
  listEInvoices: (params?: { status?: string; appCode?: string; limit?: number }) =>
    api.get<{ data: TaxHubEInvoice[] }>('/tax-hub/einvoices', { params }),
  syncEInvoicesFromSePay: (payload?: { maxPages?: number; perPage?: number; fetchDetails?: boolean }) =>
    api.post<{ fetched: number; pagesFetched: number; remoteHasMore?: boolean; remoteTotal?: number; created: number; updated: number; confirmedCqt: number; linkedCash: number; failed: number }>('/tax-hub/einvoices/sync-from-sepay', payload || { maxPages: 200, perPage: 100 }, { timeout: 180000 }),
  importSePayEInvoicesFile: (payload: { items?: any[]; rows?: any[]; csvText?: string }) =>
    api.post<{ totalInvoices: number; importedCount: number; createdCount: number; updatedCount: number; skippedCount: number; linkedParentCount: number; linkedBankCount: number; linkedCashCount: number; issuedWithoutCashCount: number }>('/tax-hub/einvoices/import-sepay-file', payload, { timeout: 180000 }),
  listEInvoiceBankCandidates: (params?: { bankAccountId?: string; onlySyncedToCash?: string | boolean; onlyUninvoiced?: string | boolean; search?: string; page?: number; pageSize?: number }) =>
    api.get<{ data: TaxHubEInvoiceBankCandidate[]; bankAccounts: Array<{ id: string; bankName: string; accountNumber: string; displayName: string; provider: string }>; shopSources?: ShopSourceRecord[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>('/tax-hub/einvoices/bank-candidates', { params }),
  syncDraftsFromCash: (payload?: { dateFrom?: string; dateTo?: string }) =>
    api.post<{
      totalScanned: number;
      createdCount: number;
      relinkedIssuedCount: number;
      skippedNonRevenueCount: number;
      skippedMissingShopCount?: number;
      skippedExistingCount: number;
      skippedNoBankTxCount: number;
    }>('/tax-hub/einvoices/sync-drafts-from-cash', payload || {}, { timeout: 60000 }),
  createEInvoiceFromBank: (payload: {
    bankTxId: string;
    shopId?: string;
    productId?: string;
    buyer?: Record<string, unknown>;
    items?: Array<Record<string, unknown>>;
    itemCode?: string;
    itemName?: string;
    unit?: string;
    vatRate?: number;
    templateCode?: string;
    invoiceSeries?: string;
    providerAccountId?: string;
    issueNow?: boolean;
    confirmWarnings?: boolean;
  }) =>
    api.post<{ invoice: TaxHubEInvoice; providerResponse?: any }>('/tax-hub/einvoices/create-from-bank', payload, { timeout: 60000 }),
  createEInvoiceFromSalesDoc: (payload: {
    salesDocId: string;
    shopId?: string;
    productId?: string;
    buyer?: Record<string, unknown>;
    items?: Array<Record<string, unknown>>;
    itemCode?: string;
    itemName?: string;
    unit?: string;
    vatRate?: number;
    templateCode?: string;
    invoiceSeries?: string;
    issueNow?: boolean;
    confirmWarnings?: boolean;
  }) =>
    api.post<{ invoice: TaxHubEInvoice; providerResponse?: any }>('/tax-hub/einvoices/create-from-sales-doc', payload, { timeout: 60000 }),
  preIssueCheckEInvoices: (payload: { ids?: string[]; appCode?: string; limit?: number }) =>
    api.post<TaxHubPreIssueCheckResponse>('/tax-hub/einvoices/pre-issue-check', payload, { timeout: 60000 }),
  issueEInvoice: (id: string, payload?: Record<string, unknown>) =>
    api.post<{ invoice: TaxHubEInvoice }>(`/tax-hub/einvoices/${encodeURIComponent(id)}/issue`, payload || {}, { timeout: 60000 }),
  batchIssueEInvoices: (payload: { ids?: string[]; appCode?: string; limit?: number; confirmWarnings?: boolean }) =>
    api.post<{ totalProcessed: number; issuedCount: number; failedCount: number; skippedCount: number; results: any[] }>('/tax-hub/einvoices/batch-issue', payload, { timeout: 600000 }),
  syncEInvoice: (id: string) =>
    api.post<{ invoice: TaxHubEInvoice }>(`/tax-hub/einvoices/${encodeURIComponent(id)}/sync`, {}, { timeout: 60000 }),
  batchSyncEInvoices: (payload: { ids?: string[]; appCode?: string; limit?: number }) =>
    api.post<{ totalProcessed: number; updatedCount: number; confirmedCqtCount: number; failedCount: number; results: any[] }>('/tax-hub/einvoices/batch-sync', payload, { timeout: 600000 }),
  batchReplaceEInvoices: (payload: { ids: string[]; reason?: string; targetVatRate?: number | null; itemName?: string; itemCode?: string; unit?: string; resetBuyerToConsumer?: boolean; buyer?: Record<string, unknown> }) =>
    api.post<{ totalProcessed: number; replacedCount: number; failedCount: number; skippedCount: number; results: any[] }>('/tax-hub/einvoices/batch-replace', payload, { timeout: 600000 }),
  getEInvoiceSyncProgress: () =>
    api.get<{ active: boolean; taskType: string; label: string; total: number; processed: number; succeeded: number; failed: number; skipped: number; pendingCqtCount: number; elapsedSec: number; ratePerSec: number; etaSec: number; lastError: string; startedAt: string; finishedAt: string; syncSchedule?: TaxHubEInvoiceSyncSchedule }>('/tax-hub/einvoices/sync-progress'),
  auditEInvoiceCompliance: () =>
    api.get<{ decree: string; draftsNeedingFixCount: number; issuedWithIssuesCount: number; productionIssuedWithIssuesCount: number; sandboxIssuedWithIssuesCount: number; draftsSample: any[]; issuedWithIssues: any[] }>('/tax-hub/einvoices/compliance-audit'),
  normalizeEInvoiceDrafts: (payload?: { ids?: string[]; dryRun?: boolean; appCode?: string; targetVatRate?: number | null | 'keep'; itemName?: string; itemCode?: string; unit?: string; replaceGenericItems?: boolean }) =>
    api.post<{ dryRun: boolean; totalScanned: number; updatedCount: number; unchangedCount: number; vatRecalculatedCount?: number; itemUpdatedCount?: number }>('/tax-hub/einvoices/normalize-drafts', payload || {}),
  updateSyncedEInvoice: (
    id: string,
    payload: {
      shopId?: string;
      productId?: string;
      applyShopDefaults?: boolean;
      buyer?: Record<string, unknown>;
      items?: Array<Record<string, unknown>>;
      itemCode?: string;
      itemName?: string;
      unit?: string;
      vatRate?: number;
      templateCode?: string;
      invoiceSeries?: string;
      issuedDate?: string;
    },
  ) => api.patch<{ invoice: TaxHubEInvoice }>(`/tax-hub/einvoices/${encodeURIComponent(id)}`, payload),
  adjustEInvoice: (
    id: string,
    reason: string,
    extra?: { itemName?: string; itemCode?: string; unit?: string; targetVatRate?: number | null; buyer?: Record<string, unknown> },
  ) => api.post<{ invoice: TaxHubEInvoice }>(`/tax-hub/einvoices/${encodeURIComponent(id)}/adjust`, { reason, ...(extra || {}) }),
  adjustEInvoiceToZero: (
    id: string,
    payload?: { reason?: string; isDraft?: boolean },
  ) => api.post<{ ok: boolean; message: string; invoice: TaxHubEInvoice; adjustmentInvoice: TaxHubEInvoice }>(`/tax-hub/einvoices/${encodeURIComponent(id)}/adjust-to-zero`, payload || {}),
  replaceEInvoice: (
    id: string,
    reason: string,
    extra?: { itemName?: string; itemCode?: string; unit?: string; targetVatRate?: number | null; buyer?: Record<string, unknown>; resetBuyerToConsumer?: boolean },
  ) => api.post<{ invoice: TaxHubEInvoice }>(`/tax-hub/einvoices/${encodeURIComponent(id)}/replace`, { reason, ...(extra || {}) }),
  listApps: () => api.get<{ data: TaxHubApp[]; availableScopes: string[] }>('/tax-hub/apps'),
  createApp: (payload: { appCode: string; name: string; scopes: string[]; webhookUrl?: string; defaultServiceCode?: string }) =>
    api.post<{ app: TaxHubApp; apiKey: string; webhookSecret: string }>('/tax-hub/apps', payload),
  updateApp: (id: string, payload: Partial<TaxHubApp>) => api.patch<{ app: TaxHubApp }>(`/tax-hub/apps/${encodeURIComponent(id)}`, payload),
  deleteApp: (id: string) => api.delete<{ deleted: boolean }>(`/tax-hub/apps/${encodeURIComponent(id)}`),
  rotateAppKey: (id: string) => api.post<{ app: TaxHubApp; apiKey: string; webhookSecret: string }>(`/tax-hub/apps/${encodeURIComponent(id)}/rotate-key`, {}),
  getSePayConfig: () => api.get<{ config: any }>('/integrations/sepay/config'),
  saveSePayConfig: (payload: Record<string, unknown>) => api.put<{ config: any }>('/integrations/sepay/config', payload),
  syncSePayBank: (payload?: Record<string, unknown>) => api.post<{ fetched: number; imported: number; duplicates: number; matched: number }>('/integrations/sepay/sync-bank', payload || {}, { timeout: 180000 }),
  testSePayEInvoice: () => api.post<{ ok: boolean; environment: string; providerAccounts: any[]; usage: any }>('/integrations/sepay/test-einvoice', {}, { timeout: 60000 }),
  getPay2SConfig: () => api.get<{ config: any }>('/integrations/pay2s/config'),
  savePay2SConfig: (payload: Record<string, unknown>) => api.put<{ config: any }>('/integrations/pay2s/config', payload),
  syncPay2SBank: (payload?: Record<string, unknown>) => api.post<{ fetched: number; imported: number; duplicates: number; matched: number }>('/integrations/pay2s/sync-bank', payload || {}, { timeout: 180000 }),
  exportHtkkXml: (form: '01_GTGT' | '03_TNDN' | '05_KK_TNCN' | '05_QTT_TNCN' | '01_NTNN' | '01_CNKD_TMDT', params?: { from?: string; to?: string; period?: string; appCode?: string; reportVersion?: string }) =>
    api.get<string>('/tax-hub/htkk-export', { params: { form, ...params }, responseType: 'text' }),
  getCitFinalization: (year?: string) =>
    api.get<any>('/tax-hub/cit-finalization', { params: year ? { year } : undefined }),
  saveCitFinalizationAdjustments: (payload: {
    year: string;
    updatedAt?: string | null;
    nonDeductibleItems: Array<{ id?: string; description: string; amount: number; basis?: string }>;
    lossCarryforwards: Array<{ year: string; lossAmount: number; usedPrior: number }>;
    provisionalTaxPaid: number;
    exemptIncome?: number;
    totalDecreaseAdjustments?: number;
  }) => api.put<any>('/tax-hub/cit-finalization/adjustments', payload),
  getVatThreeWayReconcile: (params?: { from?: string; to?: string; appCode?: string }) =>
    api.get<any>('/tax-hub/vat-three-way-reconcile', { params }),
  getVatClosingPreview: (params?: { from?: string; to?: string; period?: string; appCode?: string }) =>
    api.get<any>('/tax-hub/vat-closing-preview', { params }),
  postVatClosingEntry: (payload: { from?: string; to?: string; period?: string; entryDate?: string; description?: string; appCode?: string }) =>
    api.post<any>('/tax-hub/vat-closing-post', payload),
  listTaxReturnLocks: () => api.get<{ locks: any[] }>('/tax-hub/return-locks'),
  lockTaxReturn: (payload: { formCode: string; period: string; from?: string; to?: string; note?: string; snapshot?: unknown }) =>
    api.post<any>('/tax-hub/return-locks/lock', payload),
  unlockTaxReturn: (payload: { formCode: string; period: string; reason: string }) =>
    api.post<any>('/tax-hub/return-locks/unlock', payload),
  validateHtkkBeforeExport: (form: '01_GTGT' | '03_TNDN' | '05_KK_TNCN' | '05_QTT_TNCN' | '01_NTNN' | '01_CNKD_TMDT', params?: { from?: string; to?: string; period?: string; appCode?: string }) =>
    api.get<any>('/tax-hub/htkk-validate', { params: { form, ...params } }),
  getEInvoiceLinks: (id: string) =>
    api.get<DocumentLinkInspectorResponse>(`/tax-hub/einvoices/${encodeURIComponent(id)}/links`),
};

export interface DocumentLinkRecord {
  id: string;
  companyId: string;
  shopId: string;
  direction: 'in' | 'out' | 'internal';
  sourceType: string;
  sourceId: string;
  targetType: string;
  targetId: string;
  linkType: string;
  allocatedAmount: number;
  currency: string;
  exchangeRate: number;
  certainty: 'confirmed' | 'suggested' | 'unverified' | 'superseded';
  status: 'active' | 'unlinked' | 'superseded';
  matchRule: string;
  version: number;
  note: string;
  relationDirection?: 'inbound' | 'outbound';
  peer?: Record<string, any> | null;
  confirmedBy?: string;
  confirmedAt?: string;
  unlinkedBy?: string;
  unlinkedAt?: string;
  unlinkReason?: string;
}

export interface DocumentLinkSuggestion {
  candidateType: string;
  candidateId: string;
  linkType: string;
  certainty: string;
  matchRule: string;
  requiresUserConfirmation: boolean;
  ambiguousCount?: number;
  allocatedAmount: number;
  label: string;
  date: string;
  amount: number;
  companyId?: string;
  shopId?: string;
}

export interface DocumentLinkInspectorResponse {
  exists: boolean;
  entity: Record<string, any> | null;
  links: DocumentLinkRecord[];
  inboundLinks: DocumentLinkRecord[];
  outboundLinks: DocumentLinkRecord[];
  glEntries: Array<{
    recordKey: string;
    documentCode: string;
    postingDate: string;
    debitAccount: string;
    creditAccount: string;
    amount: number;
    description: string;
    sourceKey: string;
  }>;
  replacementChain: Array<{
    role: 'parent' | 'child';
    id: string;
    invoiceSeries: string;
    invoiceNumber: string;
    referenceCode: string;
    status: string;
    totalAmount: number;
    issuedDate: string;
    adjustmentType: string;
  }>;
  summary: {
    status: string;
    paymentDetermination: string;
    paymentDeterminationLabel: string;
    totalAmountVnd: number | null;
    settledAmountVnd: number | null;
    remainingOpenVnd: number | null;
    isPostedToGl: boolean;
    glEntryCount?: number;
  };
  suggestions?: DocumentLinkSuggestion[];
}

export const documentLinksApi = {
  getEntityLinks: (params: { entityType: string; entityId: string; includeUnlinked?: boolean }) =>
    api.get<DocumentLinkInspectorResponse>('/document-links', { params: { ...params, includeUnlinked: params.includeUnlinked ? '1' : '0' } }),
  suggest: (params: { sourceType: string; sourceId: string; companyId?: string; shopId?: string }) =>
    api.get<{ entity: any; candidates: DocumentLinkSuggestion[]; rejectedCrossScopeCount: number }>('/document-links/suggest', { params }),
  confirm: (payload: {
    companyId?: string;
    shopId?: string;
    direction?: string;
    sourceType: string;
    sourceId: string;
    targetType: string;
    targetId: string;
    linkType: string;
    allocatedAmount: number;
    currency?: string;
    exchangeRate?: number;
    certainty?: 'confirmed' | 'suggested';
    matchRule?: string;
    note?: string;
    metadata?: Record<string, any>;
    allowOverpaymentCredit?: boolean;
  }) => api.post<{ created: boolean; idempotent: boolean; link: DocumentLinkRecord }>('/document-links/confirm', payload),
  unlink: (payload: { linkId: string; reason: string }) =>
    api.post<{ unlinked: boolean; link: DocumentLinkRecord }>('/document-links/unlink', payload),
  backfill: (payload: { dryRun?: boolean; batchId?: string; companyId?: string }) =>
    api.post<any>('/document-links/backfill', payload),
};

export const domainEventsApi = {
  since: (params: { sinceCursor: number; companyId?: string; shopId?: string; limit?: number }) =>
    api.get<{ events: Array<any>; latestCursor: number }>('/events/since', { params }),
};

export interface ContextualAlertRecord {
  id: string;
  alertCode: string;
  actionLabel?: string;
  ruleKey: string;
  companyId: string;
  shopId: string;
  moduleKey: string;
  entityType: string;
  entityId: string;
  severity: 'info' | 'warning' | 'error' | 'blocker';
  surfaceLevel: 'field' | 'row' | 'banner' | 'center';
  title: string;
  message: string;
  actionType: string;
  actionPayload: Record<string, any>;
  expectedAmount: number;
  actualAmount: number;
  varianceAmount: number;
  status: 'open' | 'auto_closed' | 'resolved' | 'dismissed' | 'excepted';
  exceptionId: string;
  resolvedBy: string;
  resolvedAt: string;
  resolveNote: string;
  detectedAt: string;
  updatedAt: string;
}

export interface ContextualAlertSummary {
  totalOpen: number;
  blockerCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  exceptedCount: number;
  autoClosedCount: number;
  byModule: Record<string, number>;
}

export interface InlineValidationWarning {
  field: string;
  alertCode: string;
  severity: 'info' | 'warning' | 'error' | 'blocker';
  title: string;
  message: string;
}

export interface AlertPrefillField {
  name: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select' | 'department_select' | 'shop_select' | 'product_select' | 'debt_offset_select' | 'bank_select' | 'coa_select';
  required?: boolean;
  disabled?: boolean;
  span?: number;
  placeholder?: string;
  valueKey?: 'id' | 'name';
  options?: Array<{ value: string; label: string }>;
}

export interface AlertComplianceStep {
  step: number;
  title: string;
  detail: string;
}

export interface AlertComplianceGuide {
  requiresEvidence: boolean;
  allowOptionalEvidence?: boolean;
  legalBasis: string;
  evidenceRuleSummary: string;
  requiredDocuments: string[];
  steps: AlertComplianceStep[];
}

export interface AlertEvidenceAttachmentRecord {
  id: string;
  alertId: string;
  alertCode: string;
  entityType: string;
  entityId: string;
  evidenceType: string;
  documentNumber: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  note: string;
  createdAt: string;
  downloadUrl: string;
}

export interface AlertPrefillAffectedItem {
  id: string;
  code?: string;
  docLines?: string[];
  date?: string;
  party?: string;
  summary?: string;
  issueText?: string;
  fixPreview?: string;
  amount?: number;
  status?: string;
  severity?: 'blocker' | 'error' | 'warning' | 'info' | string;
  warningTag?: string;
  evidenceSummary?: string;
  entityType?: string;
  entityId?: string;
  directRoute?: string;
  hasPdf?: boolean;
  hasXml?: boolean;
  pdfApiPath?: string;
  xmlApiPath?: string;
  details?: Array<{ label: string; value: string }>;
  label: string;
  values: Record<string, any>;
}

export interface AlertPrefillResponse {
  alert: {
    id: string;
    alertCode: string;
    moduleKey: string;
    entityType: string;
    entityId: string;
    severity: string;
    title: string;
    message: string;
    expectedAmount: number;
    actualAmount: number;
    varianceAmount: number;
    route: string;
  };
  dialogKind: string;
  resolveMode?: 'per_item' | 'bulk_shared';
  dialogTitle: string;
  submitLabel: string;
  problemSummary?: string;
  howToResolve?: string;
  actionHint?: string;
  hint: string;
  route: string;
  nativeDialogRoute?: string;
  nativeDialogLabel?: string;
  fields: AlertPrefillField[];
  initialValues: Record<string, any>;
  affectedItems: AlertPrefillAffectedItem[];
  totalAffectedCount?: number;
  complianceGuide?: AlertComplianceGuide;
  classificationOptions?: Array<{ value: string; label: string; category?: string; creditAccount?: string; debitAccount?: string }>;
  existingEvidenceOptions?: Array<{
    value: string;
    label: string;
    kind?: string;
    downloadPath?: string;
    mimeType?: string;
    amount?: number;
    date?: string;
    autoFill?: Record<string, any>;
  }>;
}

export const alertsApi = {
  list: (params?: {
    companyId?: string;
    shopId?: string;
    moduleKey?: string;
    severity?: string;
    status?: string;
    entityType?: string;
    entityId?: string;
    search?: string;
    refresh?: '1' | '0';
    limit?: number;
  }) => api.get<{ alerts: ContextualAlertRecord[]; totalMatched: number; summary: ContextualAlertSummary }>('/alerts', { params }),
  evaluate: (payload?: { companyId?: string; shopId?: string }) =>
    api.post<{ evaluatedAt: string; totalActiveDetected: number; openedCount: number; updatedCount: number; autoClosedCount: number }>('/alerts/evaluate', payload || {}),
  validateInline: (payload: { contextType: string; draft: Record<string, any> }) =>
    api.post<{ valid: boolean; warnings: InlineValidationWarning[] }>('/alerts/validate-inline', payload),
  getPrefill: (alertId: string) =>
    api.get<AlertPrefillResponse>(`/alerts/${encodeURIComponent(alertId)}/prefill`),
  getPrefillByCode: (alertCode: string) =>
    api.get<AlertPrefillResponse>('/alerts/prefill-by-code', { params: { alertCode } }),
  quickResolve: (alertId: string, payload: {
    dialogKind: string;
    values: Record<string, any>;
    selectedItemIds?: string[];
    evidenceAttachmentIds?: string[];
    linkedEvidenceId?: string;
    evidenceDocumentNumber?: string;
    evidenceNote?: string;
  }) =>
    api.post<{
      ok: boolean;
      message: string;
      evaluation?: Record<string, any>;
      nextAlert?: ContextualAlertRecord | null;
      remainingOpenCount?: number;
    }>(`/alerts/${encodeURIComponent(alertId)}/quick-resolve`, payload),
  uploadEvidence: (payload: {
    alertId?: string;
    alertCode?: string;
    entityType?: string;
    entityId?: string;
    evidenceType?: string;
    documentNumber?: string;
    fileName: string;
    mimeType?: string;
    contentBase64: string;
    note?: string;
  }) => api.post<{
    attachment: AlertEvidenceAttachmentRecord;
    parsedDocument?: {
      kind?: 'einvoice' | '04ss' | 'pdf';
      documentNumber?: string;
      invoiceSeries?: string;
      invoiceNumber?: string;
      invoiceDate?: string;
      resolutionDate?: string;
      resolutionType?: 'einvoice_04ss_notice' | 'einvoice_adjust_zero' | 'einvoice_replace_proof';
      cqtCode?: string;
      sellerName?: string;
      sellerTaxCode?: string;
      buyerName?: string;
      buyerTaxCode?: string;
      subtotalAmount?: number;
      vatRate?: number;
      vatAmount?: number;
      totalAmount?: number;
      currency?: string;
      note?: string;
      source?: string;
    } | null;
  }>('/alerts/evidence/upload', payload),
  listEvidence: (params?: { entityType?: string; entityId?: string; alertCode?: string }) =>
    api.get<{ attachments: AlertEvidenceAttachmentRecord[] }>('/alerts/evidence', { params }),
  deleteEvidence: (id: string) =>
    api.delete<{ deleted: boolean; id: string }>(`/alerts/evidence/${encodeURIComponent(id)}`),
  grantException: (alertId: string, payload: { reason: string; expiresAt: string }) =>
    api.post<{ alert: ContextualAlertRecord; exception: Record<string, any> }>(`/alerts/${encodeURIComponent(alertId)}/exception`, payload),
  resolve: (alertId: string, note?: string) =>
    api.post<{ alert: ContextualAlertRecord }>(`/alerts/${encodeURIComponent(alertId)}/resolve`, { note: note || '' }),
  dismiss: (alertId: string, note?: string) =>
    api.post<{ alert: ContextualAlertRecord }>(`/alerts/${encodeURIComponent(alertId)}/dismiss`, { note: note || '' }),
};

export interface ShopSourceRecord {
  id: string;
  companyId: string;
  orgUnitId?: string;
  orgUnitName?: string;
  code: string;
  name: string;
  channelType: 'web' | 'marketplace' | 'pos' | 'b2b' | 'other';
  platform: string;
  defaultCashAccount: string;
  defaultBankAccountId: string;
  defaultRevenueAccount: string;
  defaultReceivableAccount: string;
  paymentCodePrefix?: string;
  paymentCodeSuffixFrom?: number;
  paymentCodeSuffixTo?: number;
  paymentCodeSuffixType?: 'digits' | 'alphanumeric' | 'letters';
  paymentCodeExample?: string;
  defaultItemName?: string;
  defaultItemCode?: string;
  defaultUnit?: string;
  defaultVatRate?: number;
  defaultBuyerName?: string;
  defaultBuyerTaxCode?: string;
  defaultBuyerAddress?: string;
  defaultBuyerEmail?: string;
  buyerNameTemplate?: string;
  itemNameTemplate?: string;
  buyerIsCustom?: boolean;
  buyerIsIntermediary?: boolean;
  buyerIntermediaryProvider?: string;
  productCount?: number;
  taxMode: string;
  allowedUserIds: string[];
  status: 'active' | 'inactive';
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShopSourceProductRecord {
  id: string;
  shopId: string;
  code: string;
  name: string;
  itemType?: string;
  unit: string;
  unitPrice: number;
  vatRate: number;
  imageUrl: string;
  description: string;
  apiSku: string;
  paymentCodePrefix?: string;
  paymentCodeSuffixFrom?: number;
  paymentCodeSuffixTo?: number;
  paymentCodeSuffixType?: 'digits' | 'alphanumeric' | 'letters';
  paymentCodeExample?: string;
  isDefault: boolean;
  status: 'active' | 'inactive';
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShopSourceReportRow {
  shopId: string;
  code: string;
  name: string;
  orgUnitId?: string;
  orgUnitName?: string;
  channelType: string;
  cashInVnd: number;
  cashOutVnd: number;
  netCashVnd: number;
  voucherCount: number;
  einvoiceRevenueVnd: number;
  einvoiceCount: number;
  bankInVnd: number;
  bankOutVnd: number;
}

export const shopSourcesApi = {
  list: (params?: { companyId?: string; status?: 'active' | 'inactive' | 'all' }) =>
    api.get<{ shops: ShopSourceRecord[] }>('/shop-sources', { params }),
  report: (params?: { companyId?: string; shopId?: string; dateFrom?: string; dateTo?: string }) =>
    api.get<{ report: ShopSourceReportRow[] }>('/shop-sources/report', { params }),
  create: (payload: Partial<ShopSourceRecord>) =>
    api.post<{ shop: ShopSourceRecord }>('/shop-sources', payload),
  update: (id: string, payload: Partial<ShopSourceRecord>) =>
    api.put<{ shop: ShopSourceRecord }>(`/shop-sources/${encodeURIComponent(id)}`, payload),
  delete: (id: string) =>
    api.delete<{ deleted: boolean }>(`/shop-sources/${encodeURIComponent(id)}`),
  bulkAssign: (shopId: string, payload: { cashIds?: string[]; bankTxIds?: string[]; einvoiceIds?: string[]; overwrite?: boolean }) =>
    api.post<{ shopId: string; updatedCash: number; updatedBank: number; updatedEinv: number }>(`/shop-sources/${encodeURIComponent(shopId)}/bulk-assign`, payload),
  listProducts: (shopId: string) =>
    api.get<{ shop: ShopSourceRecord; products: ShopSourceProductRecord[] }>(`/shop-sources/${encodeURIComponent(shopId)}/products`),
  listAllProducts: (shopId?: string) =>
    api.get<{ products: ShopSourceProductRecord[] }>('/shop-sources/products', { params: shopId ? { shopId } : undefined }),
  createProduct: (shopId: string, payload: Partial<ShopSourceProductRecord>) =>
    api.post<{ product: ShopSourceProductRecord; syncStats?: { matchedBankCount?: number; updatedCashCount?: number; updatedEinvCount?: number } }>(`/shop-sources/${encodeURIComponent(shopId)}/products`, payload),
  updateProduct: (shopId: string, productId: string, payload: Partial<ShopSourceProductRecord>) =>
    api.put<{ product: ShopSourceProductRecord; syncStats?: { matchedBankCount?: number; updatedCashCount?: number; updatedEinvCount?: number } }>(`/shop-sources/${encodeURIComponent(shopId)}/products/${encodeURIComponent(productId)}`, payload),
  deleteProduct: (shopId: string, productId: string) =>
    api.delete<{ deleted: boolean }>(`/shop-sources/${encodeURIComponent(shopId)}/products/${encodeURIComponent(productId)}`),
};

export interface AiProviderSpec {
  id: string;
  name: string;
  category: 'oauth' | 'apikey' | 'proxy';
  authTypes: Array<'oauth' | 'device_code' | 'apikey'>;
  defaultModel: string;
  baseUrl: string;
  apiFormat: string;
  models: Array<{ id: string; name: string }>;
  description: string;
  oauth?: {
    flowType: string;
    clientId?: string;
    redirectUri?: string;
  };
}

export interface AiProviderConnection {
  id: string;
  provider: string;
  providerName: string;
  apiFormat: string;
  authType: 'oauth' | 'device_code' | 'apikey';
  name: string;
  email: string;
  baseUrl: string;
  defaultModel: string;
  models: Array<{ id: string; name: string }>;
  hasApiKey: boolean;
  apiKey?: string;
  maskedKey: string;
  hasAccessToken: boolean;
  hasRefreshToken: boolean;
  expiresAt: string;
  status: 'active' | 'disabled' | 'expired';
  priority: number;
  usageCount: number;
  lastUsedAt: string;
  lastError: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiToolCallRecord {
  id: string;
  name: string;
  label?: string;
  args: Record<string, any>;
  status: 'running' | 'success' | 'error';
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  result?: any;
  error?: string;
}

export interface AiAgentSession {
  id: string;
  title: string;
  connectionId: string;
  model: string;
  autoFallback: boolean;
  systemPrompt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiAgentAttachment {
  name: string;
  mimeType: string;
  size: number;
  previewUrl?: string;
  dataUrl?: string;
  textContent?: string;
}

export interface AiQuestionOption {
  id?: string;
  label: string;
  description?: string;
  value?: string;
}

export interface AiQuestionPrompt {
  question: string;
  allowMultiple?: boolean;
  allowCustomInput?: boolean;
  options: AiQuestionOption[];
}

export interface AiAgentMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls: AiToolCallRecord[];
  questionPrompt?: AiQuestionPrompt | null;
  uiCards?: Array<Record<string, any>>;
  attachments?: AiAgentAttachment[];
  provider: string;
  model: string;
  tokensUsed: number;
  createdAt: string;
}

export interface AiMcpToolDescriptor {
  name: string;
  label: string;
  category: string;
  description: string;
  inputSchema: Record<string, any>;
}

export interface AiMcpApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  isActive: boolean;
  lastUsedAt: string;
  createdAt: string;
}

export interface AiAgentMemory {
  id: string;
  category: 'preference' | 'business_rule' | 'entity_fact' | 'workflow' | 'correction' | string;
  memoryKey: string;
  content: string;
  confidence: number;
  sourceSessionId: string;
  useCount: number;
  lastUsedAt: string;
  createdAt: string;
  updatedAt: string;
}

export const aiAgentApi = {
  getProviders: () => api.get<{ providers: AiProviderSpec[] }>('/ai/providers'),
  listConnections: () => api.get<{ connections: AiProviderConnection[] }>('/ai/connections'),
  createConnection: (payload: Record<string, unknown>) => api.post<{ connection: AiProviderConnection }>('/ai/connections', payload),
  updateConnection: (id: string, payload: Record<string, unknown>) => api.put<{ connection: AiProviderConnection }>(`/ai/connections/${encodeURIComponent(id)}`, payload),
  deleteConnection: (id: string) => api.delete<{ deleted: boolean }>(`/ai/connections/${encodeURIComponent(id)}`),
  testConnection: (id: string) => api.post<{ ok: boolean; latencyMs: number; provider: string; model: string; reply: string }>(`/ai/connections/${encodeURIComponent(id)}/test`, {}, { timeout: 30000 }),
  discoverModels: (id: string) => api.get<{ models: Array<{ id: string; name: string }>; defaultModel: string }>(`/ai/connections/${encodeURIComponent(id)}/models`, { timeout: 30000 }),
  startOAuth: (payload: { provider: string; origin?: string; clientId?: string; clientSecret?: string; name?: string; defaultModel?: string }) =>
    api.post<{ state: string; provider: string; authUrl: string; callbackUrl: string }>('/ai/oauth/start', payload),
  startDeviceAuth: (provider: string) =>
    api.post<{ sessionId: string; provider: string; userCode: string; verificationUri: string; verificationUriComplete?: string; expiresIn: number; interval: number }>('/ai/device/start', { provider }),
  pollDeviceAuth: (payload: { sessionId: string; name?: string; defaultModel?: string }) =>
    api.post<{ status: 'pending' | 'connected'; connection?: AiProviderConnection; error?: string; interval?: number; retryAfterSeconds?: number }>('/ai/device/poll', payload),
  listMcpTools: () => api.get<{ endpointPath: string; protocolVersion: string; tools: AiMcpToolDescriptor[] }>('/ai/mcp/tools'),
  executeMcpTool: (name: string, args: Record<string, unknown>) =>
    api.post<{ ok: boolean; name: string; label: string; result?: any; error?: string; durationMs: number }>('/ai/mcp/tools/execute', { name, arguments: args }, { timeout: 30000 }),
  listMcpKeys: () => api.get<{ keys: AiMcpApiKey[] }>('/ai/mcp/keys'),
  createMcpKey: (name: string) => api.post<{ key: AiMcpApiKey & { apiKey: string } }>('/ai/mcp/keys', { name }),
  revokeMcpKey: (id: string) => api.delete<{ deleted: boolean }>(`/ai/mcp/keys/${encodeURIComponent(id)}`),
  listMemories: () => api.get<{ memories: AiAgentMemory[] }>('/ai/memories'),
  createMemory: (payload: { category?: string; memoryKey?: string; content: string; confidence?: number }) =>
    api.post<{ memory: AiAgentMemory }>('/ai/memories', payload),
  deleteMemory: (id: string) => api.delete<{ deleted: boolean }>(`/ai/memories/${encodeURIComponent(id)}`),
  listSessions: () => api.get<{ sessions: AiAgentSession[] }>('/ai/sessions'),
  createSession: (payload?: { title?: string; connectionId?: string; model?: string; autoFallback?: boolean }) =>
    api.post<{ session: AiAgentSession }>('/ai/sessions', payload || {}),
  deleteSession: (id: string) => api.delete<{ deleted: boolean }>(`/ai/sessions/${encodeURIComponent(id)}`),
  listMessages: (sessionId: string) => api.get<{ messages: AiAgentMessage[] }>(`/ai/sessions/${encodeURIComponent(sessionId)}/messages`),
};

// =========================================================================
// Cash & Bank External Web Integrations, Auto-Classification Rules & Alerts
// =========================================================================
export interface CashVoucherDefaults {
  counterpartyType?: 'customer' | 'supplier' | 'partner' | 'employee' | 'other' | '';
  counterpartyContactId?: string;
  counterpartyName?: string;
  payerNameTemplate?: string;
  counterpartyAddress?: string;
  staffEmployeeCode?: string;
  department?: string;
  defaultStatus?: 'Đã hoàn thành' | 'Chờ duyệt' | '';
  attachmentCount?: number | null;
  currency?: string;
  referenceTemplate?: string;
  sourceDocumentNote?: string;
  noteTemplate?: string;
  debitAccountCode?: string;
  creditAccountCode?: string;
  businessTemplate?: string;
}

export interface CashWebIntegration {
  id: string;
  code: string;
  name: string;
  websiteUrl: string;
  apiKey?: string;
  apiKeyPrefix: string;
  pullUrl: string;
  pullAuthHeader?: string;
  hasPullAuthHeader: boolean;
  paymentCodePrefixes: string[];
  defaultBankAccountId: string;
  defaultBankAccountName: string;
  defaultIncomeCategory: string;
  defaultExpenseCategory: string;
  defaultIncomeCreditAccount: string;
  defaultExpenseDebitAccount: string;
  descriptionTemplate: string;
  voucherDefaults?: CashVoucherDefaults;
  autoPostToCash: boolean;
  skipEinvoiceDraft: boolean;
  isActive: boolean;
  lastSyncAt: string | null;
  lastError: string;
  stats: {
    totalTxCount: number;
    unmatchedCount: number;
    matchedBankCount: number;
    postedCashCount: number;
    mismatchCount: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface CashExternalTransaction {
  id: string;
  integrationId: string;
  integrationCode: string;
  integrationName: string;
  externalTxId: string;
  orderCode: string;
  direction: 'in' | 'out';
  amount: number;
  feeAmount: number;
  netAmount: number;
  currency: string;
  occurredAt: string;
  customerName: string;
  customerContact: string;
  serviceName: string;
  description: string;
  suggestedCategory: string;
  bankAccountNumber: string;
  status: string;
  reconcileStatus: 'unmatched' | 'matched_bank' | 'amount_mismatch' | 'posted_cash';
  bankTxId: string | null;
  bankSummary?: {
    id: string;
    bankBrand: string;
    accountNumber: string;
    transactionDate: string;
    amount: number;
    referenceCode: string;
    content: string;
  } | null;
  cashTransactionId: string | null;
  cashSummary?: {
    id: string;
    code: string;
    transactionDate: string;
    status: string;
    amount: number;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface CashBankReconciliationAlerts {
  summary: {
    totalAlerts: number;
    cashWithoutBankCount: number;
    cashWithoutBankTotalVnd: number;
    externalWithoutBankCount: number;
    externalWithoutBankTotalVnd: number;
    amountMismatchCount: number;
    bankMatchedPendingCashCount: number;
  };
  cashWithoutBankStatement: Array<{
    id: string;
    code: string;
    transactionType: string;
    category: string;
    amount: number;
    transactionDate: string;
    counterparty: string;
    accountName: string;
    sourceAccountId: string;
    status: string;
    reference: string;
    sourceDocument: string;
    reason: string;
  }>;
  externalWithoutBankStatement: Array<{
    id: string;
    integrationId: string;
    integrationCode: string;
    integrationName: string;
    externalTxId: string;
    orderCode: string;
    direction: 'in' | 'out';
    amount: number;
    netAmount: number;
    occurredAt: string;
    customerName: string;
    serviceName: string;
    description: string;
    bankAccountNumber: string;
    reconcileStatus: string;
    reason: string;
  }>;
  amountMismatches: Array<{
    id: string;
    integrationName: string;
    orderCode: string;
    amount: number;
    bankAmount: number | null;
    bankDate: string;
    customerName: string;
    reason: string;
  }>;
  bankMatchedPendingCash: Array<{
    id: string;
    integrationName: string;
    orderCode: string;
    amount: number;
    bankDate: string;
    customerName: string;
    serviceName: string;
  }>;
}

export interface CashDraftDefaultSettings {
  incomeCategory: string;
  incomeCreditAccount: string;
  incomeCounterparty: string;
  incomeDescriptionTemplate: string;
  expenseCategory: string;
  expenseDebitAccount: string;
  expenseCounterparty: string;
  expenseDescriptionTemplate: string;
  intermediaryCategory: string;
  intermediaryCreditAccount: string;
  intermediaryDescriptionTemplate: string;
  businessTemplate: string;
  defaultStatus: 'Đã hoàn thành' | 'Chờ duyệt';
  currency: string;
  staffEmployeeCode: string;
  department: string;
  attachmentCount: number;
  counterpartyAddress: string;
  payerNameTemplate: string;
  referenceTemplate: string;
  sourceDocumentNote: string;
  noteTemplate: string;
  counterpartyType: 'customer' | 'supplier' | 'partner' | 'employee' | 'other' | '';
  counterpartyContactId: string;
  defaultBankAccountId: string;
}

export interface CashAutoRule {
  id: string;
  name: string;
  transferType: 'in' | 'out' | 'all';
  bankAccountId: string;
  bankAccountName: string;
  integrationId: string;
  integrationName: string;
  matchField: 'content' | 'counterparty' | 'reference' | 'any';
  matchMode: 'contains' | 'starts_with' | 'exact' | 'regex';
  keywords: string;
  category: string;
  counterAccountCode: string;
  counterpartyTemplate: string;
  descriptionTemplate: string;
  voucherDefaults?: CashVoucherDefaults;
  skipEinvoiceDraft: boolean;
  autoPostToCash: boolean;
  priority: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export const cashIntegrationsApi = {
  listIntegrations: () => api.get<{ items: CashWebIntegration[] }>('/finance/cash/integrations'),
  createIntegration: (payload: Record<string, unknown>) =>
    api.post<{ integration: CashWebIntegration; apiKey: string }>('/finance/cash/integrations', payload),
  updateIntegration: (id: string, payload: Record<string, unknown>) =>
    api.put<{ integration: CashWebIntegration }>(`/finance/cash/integrations/${encodeURIComponent(id)}`, payload),
  deleteIntegration: (id: string) =>
    api.delete<{ ok: boolean; id: string }>(`/finance/cash/integrations/${encodeURIComponent(id)}`),
  rotateIntegrationKey: (id: string) =>
    api.post<{ apiKey: string; apiKeyPrefix: string }>(`/finance/cash/integrations/${encodeURIComponent(id)}/rotate-key`, {}),
  pullIntegration: (id: string) =>
    api.post<{ ok: boolean; fetchedCount: number; imported: number; updated: number; skippedInvalid: number; reconciliation: any }>(`/finance/cash/integrations/${encodeURIComponent(id)}/pull`, {}, { timeout: 30000 }),
  listExternalTransactions: (params?: { integrationId?: string; reconcileStatus?: string; direction?: string; q?: string; page?: number; limit?: number }) =>
    api.get<{ total: number; pagination?: { page: number; pageSize: number; total: number; totalPages: number }; items: CashExternalTransaction[] }>('/finance/cash/external-transactions', { params }),
  reconcileExternalTransactions: (payload?: { integrationId?: string; autoPostToCash?: boolean }) =>
    api.post<{ ok: boolean; scanned: number; matchedBank: number; amountMismatch: number; postedCash: number; alreadyPosted: number; unmatched: number }>('/finance/cash/external-transactions/reconcile', payload || {}, { timeout: 60000 }),
  deleteExternalTransaction: (id: string) =>
    api.delete<{ ok: boolean; id: string }>(`/finance/cash/external-transactions/${encodeURIComponent(id)}`),
  getReconciliationAlerts: (params?: { summaryOnly?: '1' | '0'; section?: 'cash' | 'external' | 'mismatch'; page?: number; limit?: number }) =>
    api.get<CashBankReconciliationAlerts & { section?: string; items?: any[]; pagination?: { page: number; pageSize: number; total: number; totalPages: number } }>('/finance/cash/reconciliation-alerts', params ? { params } : undefined),
  getDraftDefaults: () =>
    api.get<{ defaults: CashDraftDefaultSettings }>('/finance/cash/draft-defaults'),
  updateDraftDefaults: (payload: Partial<CashDraftDefaultSettings>) =>
    api.put<{ defaults: CashDraftDefaultSettings }>('/finance/cash/draft-defaults', payload),
  resetDraftDefaults: () =>
    api.post<{ defaults: CashDraftDefaultSettings }>('/finance/cash/draft-defaults/reset', {}),
  listAutoRules: () =>
    api.get<{ usingBuiltInFallback: boolean; starterTemplatesCount: number; defaults?: CashDraftDefaultSettings; items: CashAutoRule[] }>('/finance/cash/auto-rules'),
  createAutoRule: (payload: Record<string, unknown>) =>
    api.post<{ rule: CashAutoRule }>('/finance/cash/auto-rules', payload),
  updateAutoRule: (id: string, payload: Record<string, unknown>) =>
    api.put<{ rule: CashAutoRule }>(`/finance/cash/auto-rules/${encodeURIComponent(id)}`, payload),
  deleteAutoRule: (id: string) =>
    api.delete<{ ok: boolean; id: string }>(`/finance/cash/auto-rules/${encodeURIComponent(id)}`),
  seedDefaultAutoRules: () =>
    api.post<{ ok: boolean; createdCount: number }>('/finance/cash/auto-rules/seed-defaults', {}),
};

/** API nghiệp vụ kế toán chuyên sâu bổ sung (133 nghiệp vụ chuẩn: TK 151, 2293, 1281, 221/222/2281, 244/344, 241, 3521/2292, GDLK NĐ 132/20, VAS 17/29, Hồ sơ tuân thủ). */
export const accountingDepthApi = {
  // #10 & #12 Goods in Transit (TK 151) & Purchase Discount Split
  listGoodsInTransit: () => api.get<{ data: any[] }>('/finance/purchases/goods-in-transit'),
  createGoodsInTransit: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/purchases/goods-in-transit', payload),
  receiveGoodsInTransit: (key: string, payload: { receiveQty: number; receiveDate?: string; warehouse?: string }) =>
    api.post<{ item: any; glRecord?: any }>(`/finance/purchases/goods-in-transit/${encodeURIComponent(key)}/receive`, payload),
  previewPurchaseDiscountSplit: (payload: { netDiscountVnd: number; vatDiscountVnd?: number; lines?: any[] }) =>
    api.post<any>('/finance/purchases/discount-split-preview', payload),

  // #43 Bad Debt Dossiers (TK 2293)
  listBadDebtDossiers: () => api.get<{ data: any[] }>('/finance/debt/bad-debt-dossiers'),
  createBadDebtDossier: (payload: Record<string, unknown>) => api.post<{ item: any }>('/finance/debt/bad-debt-dossiers', payload),
  actionBadDebtDossier: (key: string, payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord?: any }>(`/finance/debt/bad-debt-dossiers/${encodeURIComponent(key)}/action`, payload),

  // #69 Term Deposits (TK 1281)
  listTermDeposits: () => api.get<{ data: any[] }>('/finance/treasury/term-deposits'),
  createTermDeposit: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/treasury/term-deposits', payload),
  actionTermDeposit: (key: string, payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord?: any; calc?: any }>(`/finance/treasury/term-deposits/${encodeURIComponent(key)}/action`, payload),

  // #124-#126 Equity Investments & Corporate Actions
  listEquityInvestments: () => api.get<{ data: any[] }>('/finance/investments/equity'),
  createEquityInvestment: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/investments/equity', payload),
  actionEquityInvestment: (key: string, payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord?: any }>(`/finance/investments/equity/${encodeURIComponent(key)}/action`, payload),
  listEquityCorporateActions: () => api.get<{ data: any[] }>('/finance/equity/corporate-actions'),
  createEquityCorporateAction: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/equity/corporate-actions', payload),

  // #98-#104 Third-Party Stock & RMA Uneven Exchange
  listThirdPartyStock: () => api.get<{ data: any[] }>('/finance/inventory/third-party'),
  createThirdPartyStock: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/inventory/third-party', payload),
  actionThirdPartyStock: (key: string, payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord?: any }>(`/finance/inventory/third-party/${encodeURIComponent(key)}/action`, payload),
  createRmaUnevenExchange: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/rma/uneven-exchange', payload),

  // #105-#106 Security Deposits & Escrow (TK 244/344)
  listDepositsEscrow: () => api.get<{ data: any[] }>('/finance/deposits-escrow'),
  createDepositEscrow: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/deposits-escrow', payload),
  actionDepositEscrow: (key: string, payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord?: any }>(`/finance/deposits-escrow/${encodeURIComponent(key)}/action`, payload),

  // #111 Construction in Progress (TK 241)
  listCip241: () => api.get<{ data: any[] }>('/finance/assets/cip-241'),
  createCip241: (payload: Record<string, unknown>) => api.post<{ item: any }>('/finance/assets/cip-241', payload),
  addCip241Cost: (key: string, payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord?: any }>(`/finance/assets/cip-241/${encodeURIComponent(key)}/cost`, payload),
  capitalizeCip241: (key: string, payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord?: any; createdAsset?: any }>(`/finance/assets/cip-241/${encodeURIComponent(key)}/capitalize`, payload),

  // #115-#116 Provisions (TK 3521/2292) & #117-#120 Special Vouchers
  listProvisions: () => api.get<{ data: any[] }>('/finance/provisions'),
  createProvision: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/provisions', payload),
  listSpecialVouchers: () => api.get<{ data: any[]; totalNonDeductibleB4Vnd: number }>('/finance/general-ledger/special-vouchers'),
  createSpecialVoucher: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/general-ledger/special-vouchers', payload),

  // #121-#123 Related Parties, 30% EBITDA Cap, Two-Sided IC & Consolidation NCI/Goodwill
  listRelatedParties: () => api.get<{ parties: any[]; ebitdaRuns: any[] }>('/finance/tax/related-parties'),
  createRelatedParty: (payload: Record<string, unknown>) => api.post<{ item: any }>('/finance/tax/related-parties', payload),
  runRelatedPartyEbitdaCap: (payload: Record<string, unknown>) => api.post<{ item: any }>('/finance/tax/related-parties/ebitda-cap', payload),
  reconcileIntercompanyPairs: (pairs: any[]) => api.post<any>('/finance/consolidation/two-sided-reconcile', { pairs }),
  computeConsolidationNciGoodwill: (payload: Record<string, unknown>) => api.post<any>('/finance/consolidation/nci-goodwill', payload),

  // #127-#133 Deferred Tax (VAS 17), Prior-Period Errors (VAS 29), Compliance Dossiers & Archive Retention
  listDeferredTax: () => api.get<{ data: any[] }>('/finance/tax/deferred-tax'),
  createDeferredTax: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/tax/deferred-tax', payload),
  listPriorPeriodErrors: () => api.get<{ data: any[] }>('/finance/general-ledger/prior-errors'),
  createPriorPeriodError: (payload: Record<string, unknown>) => api.post<{ item: any; glRecord?: any }>('/finance/general-ledger/prior-errors', payload),
  listComplianceDossiers: () => api.get<{ data: any[]; templates: Record<string, string[]> }>('/finance/compliance/dossiers'),
  createComplianceDossier: (payload: Record<string, unknown>) => api.post<{ item: any }>('/finance/compliance/dossiers', payload),
  transitionComplianceDossier: (key: string, payload: Record<string, unknown>) =>
    api.post<{ item: any; glRecord?: any }>(`/finance/compliance/dossiers/${encodeURIComponent(key)}/transition`, payload),
  getArchiveRetention: () => api.get<{ classes: Record<string, any>; schedule: any[]; backupCount: number; latestBackup: any }>('/finance/compliance/archive-retention'),
  evaluate2026Rules: (rule: string, params: Record<string, unknown>) =>
    api.post<{ rule: string; result: any }>('/finance/policy/evaluate-2026-rules', { rule, params }),
};

export interface QuickSearchHit {
  id: string;
  kind: string;
  code: string;
  title: string;
  subtitle: string;
  amount: number;
  date: string;
  period: string;
  companyName: string;
  route: string;
}

export const quickSearchApi = {
  search: (q: string) =>
    api.get<{ companyName: string; period: string; items: QuickSearchHit[] }>('/search/quick', { params: { q } }),
};

export interface CameraHandoffSession {
  token: string;
  shortCode: string;
  userId: string;
  userName: string;
  companyName: string;
  docType: string;
  docId: string;
  docCode: string;
  status: string;
  attachments: Array<{ id: string; fileName: string; mimeType: string; fileSize: number; uploadedAt: string }>;
  createdAt: string;
  expiresAt: string;
}

export const cameraHandoffApi = {
  createSession: (payload: { docType?: string; docId?: string; docCode?: string }) =>
    api.post<{ session: CameraHandoffSession; mobilePath: string }>('/finance/camera-handoff/sessions', payload),
  getSession: (token: string) =>
    api.get<{ session: CameraHandoffSession; expired: boolean }>(`/finance/camera-handoff/sessions/${encodeURIComponent(token)}`),
  attachPhoto: (token: string, payload: { fileName: string; mimeType: string; contentBase64: string }) =>
    api.post<{ attachment: any; session: CameraHandoffSession }>(`/finance/camera-handoff/sessions/${encodeURIComponent(token)}/attach`, payload),
};

export type ShareOffer = {
  key: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  unit: 'shares' | 'percent';
  value: number;
  terms: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
  repliedAt?: string;
};
export const shareOffersApi = {
  list: () => api.get<{ data: ShareOffer[] }>('/share-offers'),
  create: (input: Pick<ShareOffer, 'employeeId' | 'unit' | 'value' | 'terms'>) =>
    api.post<{ offer: ShareOffer }>('/share-offers', input),
  reply: (key: string, status: 'accepted' | 'declined') =>
    api.post<{ offer: ShareOffer }>(`/share-offers/${encodeURIComponent(key)}/reply`, { status }),
};

export interface ProfileRequest {
  key: string;
  type: 'reset_setup' | 'update_request';
  sections: string[];
  fields?: Record<string, string[]>;
  note?: string;
  deadline?: string;
  hrSender?: string;
}
export const profileRequestsApi = {
  pending: () => api.get<{ data: ProfileRequest[] }>('/employees/me/profile-requests'),
  complete: (key: string, values: Record<string, string | boolean>, reviewed: boolean) =>
    api.post('/employees/me/profile-requests/' + encodeURIComponent(key), { values, reviewed }),
};
