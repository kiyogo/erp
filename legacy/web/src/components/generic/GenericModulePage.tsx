import React, { useState, useEffect } from 'react';
import { useLocation, Navigate, useSearchParams } from 'react-router-dom';
import { canOpenAdminPath } from '../../modules/admin/delegatedAccess';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  EditOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import { KTable } from '../KTable';
import { GlobalAlertBannerHost } from '../ContextualAlertBanner';
import { FinanceAccountingProfileGuard } from '../AccountingProfileGateModal';
import { KIYOVN_MENU_ITEMS } from '../../data/menuData';
import { findItemByPath } from '../../utils/routeHelper';
import { Modal, Form, Input, Select, Button, message } from '../../custom-ui';
import { HelpGuideButton } from '../common/HelpGuideButton';
import { dataService, generateEntityUuid } from '../../services/dataService';
import { createSystemCode } from '../../utils/systemCode';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';

// Import specialized domain modules
import { AiAgentModule } from '../../modules/ai/AiAgentModule';
import { OrgUnitsModule } from '../../modules/business/OrgUnitsModule';
import { OrgChartModule } from '../../modules/business/OrgChartModule';
import { BusinessTravelModule } from '../../modules/business/BusinessTravelModule';
import { EmployeesModule } from '../../modules/hr/EmployeesModule';
import { ContractsModule } from '../../modules/hr/ContractsModule';
import { ProposalsModule } from '../../modules/hr/ProposalsModule';
import { HROverviewModule } from '../../modules/hr/HROverviewModule';
import { OnboardingModule } from '../../modules/hr/OnboardingModule';
import { HeadcountModule } from '../../modules/hr/HeadcountModule';
import { UniformsModule } from '../../modules/hr/UniformsModule';
import { TrainingModule } from '../../modules/hr/TrainingModule';
import { PerformanceReviewModule } from '../../modules/hr/PerformanceReviewModule';
import { RecruitmentModule } from '../../modules/hr/RecruitmentModule';
import { CertificatesModule } from '../../modules/hr/CertificatesModule';
import { RewardsModule } from '../../modules/hr/RewardsModule';
import { EmployeeHistoryModule } from '../../modules/hr/EmployeeHistoryModule';
import { EmployeeFullEditModule } from '../../modules/hr/EmployeeFullEditModule';

// Attendance deep submodules
import { AttendanceOverviewModule } from '../../modules/attendance/AttendanceOverviewModule';
import { AttendanceAlertsModule } from '../../modules/attendance/AttendanceAlertsModule';
import { HolidayCalendarModule } from '../../modules/attendance/HolidayCalendarModule';
import { ForeignWorkerReportModule } from '../../modules/hr/ForeignWorkerReportModule';
import { TimesheetModule } from '../../modules/attendance/TimesheetModule';
import { TimesheetSummaryModule } from '../../modules/attendance/TimesheetSummaryModule';
import { TimesheetRawDataModule } from '../../modules/attendance/TimesheetRawDataModule';
import { ShiftsModule } from '../../modules/attendance/ShiftsModule';
import { ShiftDetailModule } from '../../modules/attendance/ShiftDetailModule';
import { ShiftSummaryModule } from '../../modules/attendance/ShiftSummaryModule';
import { ShiftRegistrationModule } from '../../modules/attendance/ShiftRegistrationModule';
import { OvertimeModule } from '../../modules/attendance/OvertimeModule';
import { LeaveRequestsModule } from '../../modules/attendance/LeaveRequestsModule';
import { LeaveSummaryModule } from '../../modules/attendance/LeaveSummaryModule';
import { LeavePlansModule } from '../../modules/attendance/LeavePlansModule';

// Finance submodules
import { CashTransactionsModule } from '../../modules/finance/CashTransactionsModule';
import { BankAccountsModule } from '../../modules/finance/BankAccountsModule';
import { CashFlowModule } from '../../modules/finance/CashFlowModule';
import { CashCountModule } from '../../modules/finance/CashCountModule';
import { LoansModule } from '../../modules/finance/LoansModule';
import { CashForecastModule } from '../../modules/finance/CashForecastModule';
import { PayrollModule } from '../../modules/finance/PayrollModule';
import { PayrollTimesheetModule } from '../../modules/finance/PayrollTimesheetModule';
import { InvoicesModule } from '../../modules/finance/InvoicesModule';
import { FinanceOverviewModule } from '../../modules/finance/FinanceOverviewModule';
import { FinanceAnalysisModule } from '../../modules/finance/FinanceAnalysisModule';
import { EInvoiceModule } from '../../modules/finance/EInvoiceModule';
import { DigitalSignatureModule } from '../../modules/finance/DigitalSignatureModule';
import { TaxModule } from '../../modules/finance/TaxModule';
import { BudgetModule } from '../../modules/finance/BudgetModule';
import { CostingModule } from '../../modules/finance/CostingModule';
import { PrepaidExpensesModule } from '../../modules/finance/PrepaidExpensesModule';
import { EquityModule } from '../../modules/finance/EquityModule';
import { AdvancesModule } from '../../modules/finance/AdvancesModule';
import { PitFinalizationModule } from '../../modules/finance/PitFinalizationModule';
import { PitVouchersModule } from '../../modules/finance/PitVouchersModule';
import { ContractorTaxModule } from '../../modules/finance/ContractorTaxModule';
import { CasualIncomeModule } from '../../modules/finance/CasualIncomeModule';
import { PitDeclarationModule } from '../../modules/finance/PitDeclarationModule';
import { GeneralLedgerModule } from '../../modules/finance/GeneralLedgerModule';
import { PurchasingModule } from '../../modules/finance/PurchasingModule';
import { SalesModule } from '../../modules/finance/SalesModule';
import { InventoryModule } from '../../modules/finance/InventoryModule';
import { InternalTransferModule } from '../../modules/finance/InternalTransferModule';
import { SePayEInvoiceConfigPanel } from '../../modules/finance/SePayEInvoicePanel';
import { CashSettingsModule } from '../../modules/finance/CashSettingsModule';
import { ShopProductsPage } from '../../modules/finance/ShopProductsPage';

// CRM submodules
import { CRMModule, CRMOverviewModule } from '../../modules/crm/CRMModule';
import { CustomersModule } from '../../modules/crm/CustomersModule';
import { SuppliersModule } from '../../modules/crm/SuppliersModule';
import { SupplierEvaluationModule } from '../../modules/crm/SupplierEvaluationModule';
import { CustomerFeedbackModule } from '../../modules/crm/CustomerFeedbackModule';
import { PartnersModule } from '../../modules/crm/PartnersModule';
import { PromotionsModule } from '../../modules/crm/PromotionsModule';
import { LoyaltyModule } from '../../modules/crm/LoyaltyModule';
import { AiMarketingModule } from '../../modules/crm/AiMarketingModule';
import { InsuranceModule } from '../../modules/insurance/InsuranceModule';

// Assets deep submodules
import { AssetOverviewModule } from '../../modules/assets/AssetOverviewModule';
import { AssetsModule } from '../../modules/assets/AssetsModule';
import { AssetAllocationModule } from '../../modules/assets/AssetAllocationModule';
import { AssetTransferModule } from '../../modules/assets/AssetTransferModule';
import { AssetRepairsModule } from '../../modules/assets/AssetRepairsModule';
import { AssetMaintenanceModule } from '../../modules/assets/AssetMaintenanceModule';
import { AssetDisposalModule } from '../../modules/assets/AssetDisposalModule';
import { AssetAuditModule } from '../../modules/assets/AssetAuditModule';
import { AssetDepreciationModule } from '../../modules/assets/AssetDepreciationModule';
import { AssetMaterialsModule } from '../../modules/assets/AssetMaterialsModule';
import { AssetTodoModule } from '../../modules/assets/AssetTodoModule';
import { AssetSystemModule } from '../../modules/assets/AssetSystemModule';
import { LicensesModule } from '../../modules/assets/LicensesModule';
import { ConsumablesModule } from '../../modules/assets/ConsumablesModule';

// Strategic Plans & Projects
import { PlanListModule } from '../../modules/plans/PlanListModule';
import { PlanProgressModule } from '../../modules/plans/PlanProgressModule';
import { PlanMilestonesModule } from '../../modules/plans/PlanMilestonesModule';
import { PlanReportsModule } from '../../modules/plans/PlanReportsModule';
import { TasksModule } from '../../modules/plans/TasksModule';
import { StrategicRoadmapModule } from '../../modules/plans/StrategicRoadmapModule';

// Documents & Files
import { DocumentOverviewModule } from '../../modules/documents/DocumentOverviewModule';
import { DocumentsModule } from '../../modules/documents/DocumentsModule';
import { DocumentNotesModule } from '../../modules/documents/DocumentNotesModule';
import { DocumentArchivesModule } from '../../modules/documents/DocumentArchivesModule';
import { DocumentSettingsModule } from '../../modules/documents/DocumentSettingsModule';
import { ContractTemplatesModule } from '../../modules/documents/ContractTemplatesModule';

// Workflows & Approvals
import { WorkflowOverviewModule } from '../../modules/workflows/WorkflowOverviewModule';
import { WorkflowsModule } from '../../modules/workflows/WorkflowsModule';
import { WorkflowRequestsModule } from '../../modules/workflows/WorkflowRequestsModule';
import { WorkflowHistoryModule } from '../../modules/workflows/WorkflowHistoryModule';
import { WorkflowSettingsModule } from '../../modules/workflows/WorkflowSettingsModule';

// Services & Operations
import { MeetingRoomsModule } from '../../modules/meetingRooms/MeetingRoomsModule';
import { EnterpriseServicesModule } from '../../modules/services/EnterpriseServicesModule';
import { SLAModule } from '../../modules/services/SLAModule';
import { OsChatApp } from '../../os/apps/OsChatApp';
import { TicketsModule } from '../../modules/tickets/TicketsModule';
import { IncidentsModule } from '../../modules/tickets/IncidentsModule';
import { ReportsModule } from '../../modules/reports/ReportsModule';
import { SalesCommissionModule } from '../../modules/crm/SalesCommissionModule';
import { AccountSettingsModule } from '../../modules/settings/AccountSettingsModule';
import { SecuritySettingsModule } from '../../modules/settings/SecuritySettingsModule';
import { TwoStepVerificationModule } from '../../modules/settings/TwoStepVerificationModule';
import { AppearanceSettingsModule } from '../../modules/settings/AppearanceSettingsModule';
import { LogsSettingsModule } from '../../modules/settings/LogsSettingsModule';

// Employee Portal
import { EmployeeProfileModule } from '../../modules/employee/EmployeeProfileModule';
import { IdentityVerificationPage } from '../../modules/employee/IdentityVerificationPage';
import { EmployeeTimesheetModule } from '../../modules/employee/EmployeeTimesheetModule';
import { EmployeeLeavesModule } from '../../modules/employee/EmployeeLeavesModule';
import { EmployeeOvertimeModule } from '../../modules/employee/EmployeeOvertimeModule';
import { EmployeePayslipModule } from '../../modules/employee/EmployeePayslipModule';
import { EmployeeContractsModule } from '../../modules/employee/EmployeeContractsModule';
import { ShareOffersModule } from '../../modules/employee/ShareOffersModule';
import { EmployeeProposalsModule } from '../../modules/employee/EmployeeProposalsModule';
import { EmployeeAssetsModule } from '../../modules/employee/EmployeeAssetsModule';
import { EmployeeNotificationsModule } from '../../modules/employee/EmployeeNotificationsModule';
import { EmployeePersonalDigitalSignatureModule } from '../../modules/employee/EmployeePersonalDigitalSignatureModule';
import { SystemSettingsModule } from '../../modules/settings/SystemSettingsModule';
import Files from '../../pages/Files';

// Admin Center
import { AdminOverviewModule } from '../../modules/admin/AdminOverviewModule';
import { AdminUsersModule } from '../../modules/admin/AdminUsersModule';
import { AdminRolesModule } from '../../modules/admin/AdminRolesModule';
import { AdminPermissionsModule } from '../../modules/admin/AdminPermissionsModule';
import { AdminAuditLogsModule } from '../../modules/admin/AdminAuditLogsModule';
import { AdminTrashModule } from '../../modules/admin/AdminTrashModule';
import { AdminSessionsModule } from '../../modules/admin/AdminSessionsModule';
import { AdminUsageModule } from '../../modules/admin/AdminUsageModule';
import { AdminBackupModule } from '../../modules/admin/AdminBackupModule';
import { AdminDropMenuModule } from '../../modules/admin/AdminDropMenuModule';
import { AdminSystemNotificationsModule } from '../../modules/admin/AdminSystemNotificationsModule';
import { OpenApiConnectorsPanel } from '../../modules/admin/OpenApiConnectorsPanel';
import NotFoundPage from '../../pages/NotFoundPage';
import { EMPLOYEE_PORTAL_MENU_ITEMS, ADMIN_PORTAL_MENU_ITEMS } from '../../data/menuData';

import { useAuth } from '../../context/AuthContext';

export const isAdminUser = (user: { role?: string } | null | undefined): boolean => {
  if (!user || !user.role) return false;
  return String(user.role).trim().toUpperCase() === 'ADMIN';
};

const SystemSettingsUnifiedHub: React.FC<{ defaultSection?: 'system' | 'openapi' }> = ({ defaultSection = 'system' }) => {
  const location = useLocation();
  const [section, setSection] = useState<'system' | 'openapi'>(() => (
    new URLSearchParams(location.search).get('tab') === 'openapi' ? 'openapi' : defaultSection
  ));
  useEffect(() => {
    if (new URLSearchParams(location.search).get('tab') === 'openapi') {
      setSection('openapi');
    }
  }, [location.search]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, padding: '12px 10px 0 10px', flexWrap: 'wrap' }}>
        <Button
          type={section === 'system' ? 'primary' : 'default'}
          onClick={() => setSection('system')}
          style={section === 'system' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          Cấu hình doanh nghiệp và hệ thống
        </Button>
        <Button
          type={section === 'openapi' ? 'primary' : 'default'}
          onClick={() => setSection('openapi')}
          style={section === 'openapi' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          Kết nối Open API và tích hợp
        </Button>
      </div>
      {section === 'system' ? <SystemSettingsModule /> : <div style={{ padding: '0 10px 16px 10px' }}><OpenApiConnectorsPanel /></div>}
    </div>
  );
};

const FinanceEInvoiceSettingsPage: React.FC = () => (
  <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
    <div>
      <h2 style={{ margin: 0, color: 'var(--text-primary, #0F172A)' }}>Cấu hình HĐĐT</h2>
      <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>Cấu hình kết nối nhà cung cấp hóa đơn điện tử và thiết lập tài chính</div>
    </div>
    <SePayEInvoiceConfigPanel />
  </div>
);

export const EmployeePortalEntry: React.FC = () => {
  const { user } = useAuth();
  if (isAdminUser(user)) {
    return <Navigate to="/admin/dashboard" replace />;
  }
  return <Navigate to="/employee/home" replace />;
};

function EmployeeTasks() {
  const [params, setParams] = useSearchParams();
  const assets = params.get('tab') === 'assets';
  return (
    <>
      <div style={{ display: 'flex', gap: 4, padding: '14px 10px 0' }}>
        <Button type={assets ? 'default' : 'primary'} aria-pressed={!assets} onClick={() => setParams({})}>Công việc</Button>
        <Button type={assets ? 'primary' : 'default'} aria-pressed={assets} onClick={() => setParams({ tab: 'assets' })}>Nhiệm vụ tài sản</Button>
      </div>
      {assets ? <AssetTodoModule mode="employee" /> : <TasksModule mode="employee" />}
    </>
  );
}

export const GenericModulePage: React.FC = () => {
  const location = useLocation();
  const currentPath = location.pathname;
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const normalizedAdminPath = currentPath.startsWith('/admin') ? currentPath : `/admin${currentPath}`;
  const isAllowedAdminPath = isAdmin || canOpenAdminPath(user?.delegatedPermissions, normalizedAdminPath);

  if (!currentPath.startsWith('/employee') && !isAllowedAdminPath) {
    return <Navigate to="/employee/home" replace />;
  }
  if (isAdmin && (currentPath.startsWith('/employee') || currentPath === '/employee/home')) {
    return <Navigate to="/admin/dashboard" replace />;
  }

  // Normalized path: strip leading /admin if present for module matching
  const p = currentPath.startsWith('/admin')
    ? currentPath.replace(/^\/admin/, '') || '/dashboard'
    : currentPath;
  const searchHash = `${location.search || ''}${location.hash || ''}`;

  const rendered = resolveGenericModuleView({ currentPath, p, searchHash, location });
  if (currentPath.startsWith('/employee')) {
    return rendered;
  }
  const isFinanceGateRoute = p === '/finance' || p.startsWith('/finance/') || p === '/digital-signature' || p.startsWith('/digital-signature/');
  const gatedView = isFinanceGateRoute ? (
    <FinanceAccountingProfileGuard>{rendered}</FinanceAccountingProfileGuard>
  ) : rendered;
  return <GlobalAlertBannerHost routePath={p}>{gatedView}</GlobalAlertBannerHost>;
};

const resolveGenericModuleView = ({
  currentPath,
  p,
  searchHash,
  location,
}: {
  currentPath: string;
  p: string;
  searchHash: string;
  location: ReturnType<typeof useLocation>;
}): React.ReactElement => {

  if (currentPath === '/employee/Identity/verification' || currentPath.toLowerCase() === '/employee/identity/verification') {
    return <IdentityVerificationPage />;
  }
  if (currentPath === '/employee/home') return <EmployeeProfileModule />;
  if (currentPath === '/employee/profile') return <EmployeeFullEditModule />;
  if (currentPath === '/employee/tasks') return <EmployeeTasks />;
  if (currentPath === '/employee/timesheet') return <EmployeeTimesheetModule />;
  if (currentPath === '/employee/leaves') return <EmployeeLeavesModule />;
  if (currentPath === '/employee/overtime') return <EmployeeOvertimeModule />;
  if (currentPath === '/employee/payslip') return <EmployeePayslipModule />;
  if (currentPath === '/employee/contracts') return <EmployeeContractsModule />;
  if (currentPath === '/employee/equity') return <ShareOffersModule />;
  if (currentPath === '/employee/proposals') return <EmployeeProposalsModule />;
  if (currentPath === '/employee/workflows/requests') return <WorkflowRequestsModule />;
  if (currentPath === '/employee/assets/tasks') return <Navigate replace to="/employee/tasks?tab=assets" />;
  if (currentPath === '/employee/assets') return <EmployeeAssetsModule />;
  if (currentPath === '/employee/files') return <Files />;
  if (currentPath === '/employee/notifications') return <EmployeeNotificationsModule />;

  // Employee Digital Signature
  if (currentPath.startsWith('/employee/digital-signature')) return <EmployeePersonalDigitalSignatureModule />;

  // Employee Settings
  if (currentPath.startsWith('/employee/settings/account') || currentPath === '/employee/settings') return <AccountSettingsModule />;
  if (currentPath.startsWith('/employee/settings/security/twosv') || currentPath === '/employee/settings/security/twosv') return <TwoStepVerificationModule />;
  if (currentPath.startsWith('/employee/settings/security')) return <SecuritySettingsModule />;
  if (currentPath.startsWith('/employee/settings/appearance')) return <AppearanceSettingsModule />;
  if (currentPath.startsWith('/employee/settings/system')) return <Navigate to="/employee/settings/appearance" replace />;
  if (currentPath.startsWith('/employee/settings/logs')) return <LogsSettingsModule />;
  if (currentPath.startsWith('/employee/settings')) return <AccountSettingsModule />;

  if (currentPath === '/employee') return <EmployeePortalEntry />;
  if (currentPath.startsWith('/employee')) return <Navigate to="/employee/home" replace />;

  // 2. Admin System / Submodules
  if (currentPath === '/admin/overview' || p === '/overview') return <AdminOverviewModule />;
  if (currentPath === '/admin/users' || p === '/users') return <AdminUsersModule />;
  if (currentPath === '/admin/roles' || p === '/roles') return <AdminRolesModule />;
  if (currentPath === '/admin/permissions' || p === '/permissions') return <AdminPermissionsModule />;
  if (currentPath === '/admin/audit-logs' || currentPath === '/admin/audit' || p === '/audit-logs' || p === '/audit') return <AdminAuditLogsModule />;
  if (currentPath === '/admin/trash' || p === '/trash') return <AdminTrashModule />;
  if (currentPath === '/admin/sessions' || p === '/sessions') return <AdminSessionsModule />;
  if (currentPath === '/admin/backup' || p === '/backup' || p === '/system/backup') return <AdminBackupModule />;
  if (p === '/system/overview') return <Navigate to={`/admin/overview${searchHash}`} replace />;
  if (p === '/system/settings') return <SystemSettingsUnifiedHub defaultSection="system" />;
  if (currentPath === '/admin/system/job-positions' || p === '/system/job-positions') return <AdminDropMenuModule positionsOnly />;
  if (currentPath === '/admin/drop-menu' || p === '/drop-menu') return <AdminDropMenuModule />;
  if (currentPath === '/admin/system/usage' || p === '/system/usage') return <AdminUsageModule />;
  if (currentPath === '/admin/system/notifications' || p === '/system/notifications') return <AdminSystemNotificationsModule />;
  if (currentPath === '/admin/system' || p === '/system') {
    return <SystemSettingsUnifiedHub defaultSection="system" />;
  }

  // 3. Edit Employee Profile
  if (p.startsWith('/edit/') || currentPath.startsWith('/edit/')) {
    return <Navigate to={`/admin/hr/employees`} replace />;
  }
  if (p.startsWith('/edit') || currentPath.includes('/employees/edit') || currentPath.includes('/employee/edit')) {
    return <EmployeeFullEditModule />;
  }

  // 4. Business
  if (p === '/business/org-units') return <OrgUnitsModule />;
  if (p === '/business/org-chart') return <OrgChartModule />;
  if (p.startsWith('/business/travel')) return <BusinessTravelModule />;
  if (p === '/business') return <Navigate to="/admin/business/org-units" replace />;

  // 5. HR
  if (p === '/hr/overview') return <HROverviewModule />;
  if (p === '/hr/employees') return <EmployeesModule />;
  if (p === '/hr/onboarding') return <OnboardingModule />;
  if (p === '/hr/headcount') return <HeadcountModule />;
  if (p === '/hr/uniforms') return <UniformsModule />;
  if (p === '/hr/training') return <TrainingModule />;
  if (p === '/hr/performance' || p.startsWith('/hr/surveys')) return <PerformanceReviewModule />;
  if (p === '/hr/recruitment') return <RecruitmentModule />;
  if (p === '/hr/foreign-workers') return <ForeignWorkerReportModule />;
  if (p.startsWith('/hr/certificates')) return <CertificatesModule />;
  if (p.startsWith('/hr/rewards')) return <RewardsModule />;
  if (p === '/hr/contracts') return <ContractsModule scope="hr" />;
  if (p === '/hr/proposals') return <ProposalsModule />;
  if (p === '/hr/history/reward') return <Navigate to={`/admin/hr/rewards${location.search ? `${location.search}&view=history` : '?view=history'}${location.hash || ''}`} replace />;
  if (p.startsWith('/hr/history')) {
    let defType: any = 'all';
    if (p.includes('position')) defType = 'Chức vụ';
    if (p.includes('transfer')) defType = 'Thuyên chuyển';
    if (p.includes('resignation')) defType = 'Nghỉ việc';
    if (p.includes('reward')) defType = 'Khen thưởng';
    if (p.includes('discipline')) defType = 'Kỷ luật sự cố';
    if (p.includes('bank')) defType = 'Ngân hàng';
    if (p.includes('identity')) defType = 'Xác thực danh tính';
    return <EmployeeHistoryModule defaultType={defType} />;
  }
  if (p === '/hr/insurance' || p.startsWith('/hr/insurance/')) return <Navigate to={`/admin/insurance/overview${searchHash}`} replace />;
  if (p === '/hr') return <Navigate to="/admin/hr/overview" replace />;

  // 6. Attendance
  if (p === '/attendance/requests/holidays') return <HolidayCalendarModule />;
  if (p === '/attendance/overview' || p === '/attendance/monitoring') return <AttendanceOverviewModule />;
  if (p === '/attendance/alerts') return <AttendanceAlertsModule />;
    if (p === '/attendance/shifts/detail') return <ShiftDetailModule />;
  if (p === '/attendance/shifts/summary') return <ShiftSummaryModule />;
  if (p === '/attendance/shifts/registration') return <ShiftRegistrationModule />;
  if (p.startsWith('/attendance/shifts')) return <ShiftsModule />;
  if (p === '/attendance/timesheet/summary') return <TimesheetSummaryModule />;
  if (p === '/attendance/timesheet/data') return <TimesheetRawDataModule />;
  if (p.startsWith('/attendance/timesheet')) return <TimesheetModule />;
  if (p === '/attendance/requests/overtime' || p.startsWith('/attendance/overtime')) return <OvertimeModule />;
  if (p === '/attendance/requests/leaves') return <LeaveSummaryModule />;
  if (p === '/attendance/requests/plans') return <LeavePlansModule />;
  if (p === '/attendance/leave/requests') return <Navigate to={`/admin/attendance/requests${searchHash}`} replace />;
  if (p.startsWith('/attendance/requests')) return <LeaveRequestsModule />;
  if (p === '/attendance') return <AttendanceOverviewModule />;

  // 7. Finance
  if (p === '/finance/overview') return <FinanceOverviewModule />;
  if (p === '/finance/analysis') return <FinanceAnalysisModule />;
  if (p === '/finance/cash/flow') return <CashFlowModule />;
  if (p === '/finance/cash/settings/products') return <ShopProductsPage />;
  if (p === '/finance/cash/settings') return <CashSettingsModule />;
  if (p === '/finance/cash-settings') return <Navigate to={`/admin/finance/cash/settings?tab=shops${location.hash || ''}`} replace />;
  if (p === '/finance/cash/settings-group') return <Navigate to={`/admin/finance/cash/settings${searchHash}`} replace />;
  if (p === '/finance/settings-group') return <Navigate to={`/admin/finance/general/ledger?tab=opening${location.hash}`} replace />;
  if (p === '/finance/cash/audit') return <CashCountModule />;
  if (p === '/finance/cash/petty') return <Navigate to="/admin/finance/cash/flow" replace />;
  if (p.startsWith('/finance/cash/loans')) return <LoansModule />;
  if (p === '/finance/cash/forecast') return <CashForecastModule />;
  if (p === '/finance/cash/transfer' || p === '/finance/cash/internal-transfer' || p.startsWith('/finance/internal-transfer')) return <InternalTransferModule />;
  if (p === '/finance/cash') return <Navigate to="/admin/finance/cash/flow" replace />;
  if (
    p.startsWith('/finance/cash/transactions') ||
    p === '/finance/cash/income' ||
    p === '/finance/cash/expense'
  ) {
    const type = p.endsWith('income') ? 'Thu' : p.endsWith('expense') ? 'Chi' : 'all';
    return <CashTransactionsModule typeFilterDefault={type} />;
  }
  if (p.startsWith('/finance/cash/bank')) return <BankAccountsModule />;
  if (p.startsWith('/finance/payments')) return <Navigate to="/admin/finance/overview" replace />;
  if (p === '/finance/invoices') return <InvoicesModule />;
  if (p.startsWith('/finance/debts')) return <Navigate to="/admin/finance/overview" replace />;
  if (p === '/finance/payroll/tax') return <Navigate to="/admin/finance/payroll" replace />;
  if (p === '/finance/payroll/timesheet' || p.startsWith('/finance/payroll/timesheet/')) return <PayrollTimesheetModule />;
  if (p.startsWith('/finance/payroll')) return <PayrollModule />;
  if (p === '/finance/e-invoice/drafts') return <Navigate to={`/admin/finance/e-invoice/list?status=draft${location.hash}`} replace />;
  if (p === '/finance/einvoice' || p.startsWith('/finance/einvoice/')) return <Navigate to={`/admin/finance/e-invoice/list${searchHash}`} replace />;
  if (p.startsWith('/finance/e-invoice')) return <EInvoiceModule />;
  if (
    p === '/digital-signature' ||
    p.startsWith('/digital-signature/') ||
    p === '/finance/digital-signature' ||
    p.startsWith('/finance/digital-signature/')
  ) return <DigitalSignatureModule />;
  if (p === '/finance/tax/pit-finalization') return <PitFinalizationModule />;
  if (p === '/finance/tax/pit-vouchers') return <PitVouchersModule />;
  if (p === '/finance/tax/contractor') return <ContractorTaxModule />;
  if (p === '/finance/tax/casual-income') return <CasualIncomeModule />;
  if (p === '/finance/tax/pit-declaration') return <PitDeclarationModule />;
  if (p === '/finance/tax/hub' || p === '/finance/tax-hub') {
    const allowedKeys = new Set(['period', 'from', 'to', 'form', 'status', 'filter', 'recordId', 'code', 'tab', 'appCode', 'filingType', 'supplementCount']);
    const incoming = new URLSearchParams(location.search);
    const preserved = new URLSearchParams();
    incoming.forEach((value, key) => {
      if (allowedKeys.has(key) && String(value || '').length <= 120) preserved.set(key, value);
    });
    const qs = preserved.toString();
    return <Navigate to={`/admin/finance/tax/declaration${qs ? `?${qs}` : ''}${location.hash || ''}`} replace />;
  }
  if (p.startsWith('/finance/tax')) return <TaxModule />;
  if (p.startsWith('/finance/budget')) return <BudgetModule />;
  if (p.startsWith('/finance/costing')) return <CostingModule />;
  // Sổ tài sản cố định và khấu hao hiển thị trực tiếp trong phân hệ Tài chính (không bật cửa sổ Tài sản chồng lên)
  if (p.startsWith('/finance/fixed-assets')) return <AssetsModule />;
  if (p.startsWith('/finance/depreciation')) return <AssetDepreciationModule />;
  if (p === '/finance/prepaid') return <Navigate to={`/admin/finance/prepaid-expenses${searchHash}`} replace />;
  if (p.startsWith('/finance/prepaid-expenses')) return <PrepaidExpensesModule />;
  if (p === '/finance/assets-costs') return <Navigate to={`/admin/finance/prepaid-expenses${searchHash}`} replace />;
  if (p === '/finance/reports/center' || p === '/finance/reports/schedules') return <ReportsModule />;
  if (p === '/finance/reports') return <Navigate to={`/admin/finance/general/statements${searchHash}`} replace />;
  if (p === '/finance/settings') return <FinanceEInvoiceSettingsPage />;
  if (p.startsWith('/finance/equity')) return <EquityModule />;
  if (p === '/finance/general/advance') return <Navigate to={`/admin/finance/advances${searchHash}`} replace />;
  if (p.startsWith('/finance/advances')) return <AdvancesModule />;
  if (p.startsWith('/finance/general')) return <GeneralLedgerModule />;
  if (p === '/finance/purchasing/reconciliation') return <Navigate to="/admin/finance/purchasing" replace />;
  if (p === '/finance/sales/debts') return <Navigate to="/admin/finance/sales" replace />;
  if (p === '/finance/purchasing/goods') return <Navigate to={`/admin/finance/purchasing/orders${searchHash}`} replace />;
  if (p === '/finance/purchasing/invoices') return <Navigate to={`/admin/finance/purchasing/input-invoices${searchHash}`} replace />;
  if (p.startsWith('/finance/purchasing')) return <PurchasingModule />;
  if (p === '/finance/sales/goods') return <Navigate to={`/admin/finance/sales/orders${searchHash}`} replace />;
  if (p === '/finance/sales/invoices') return <Navigate to={`/admin/finance/sales/output-invoices${searchHash}`} replace />;
  if (p === '/finance/sales/output-invoices') return <InvoicesModule key="sales-output" typeFilterDefault="Đầu ra" />;
  if (p.startsWith('/finance/sales')) return <SalesModule />;
  if (p.startsWith('/finance/inventory')) return <InventoryModule />;
  if (p === '/finance') return <Navigate to="/admin/finance/overview" replace />;

  // 8. CRM & Insurance
  if (p === '/crm/overview' || p === '/crm') return <CRMOverviewModule />;
  if (p === '/crm/customers') return <CustomersModule />;
  if (p === '/crm/suppliers') return <SuppliersModule />;
  if (p === '/crm/promotions') return <PromotionsModule />;
  if (p === '/crm/loyalty') return <LoyaltyModule />;
  if (p === '/crm/suppliers-eval') return <SupplierEvaluationModule />;
  if (p === '/crm/feedback' || p.startsWith('/crm/feedback')) return <CustomerFeedbackModule />;
  if (p === '/crm/partners' || p.startsWith('/crm/partners')) return <PartnersModule />;
  if (p === '/crm/marketing') return <AiMarketingModule />;
  if (p === '/crm/commissions') return <SalesCommissionModule />;
  if (p.startsWith('/crm')) return <CRMModule />;
  if (p === '/insurance' || p === '/insurance/') return <Navigate to="/admin/insurance/overview" replace />;
  if (/^\/insurance\/(overview|labor|adjustments|regimes|card|voluntary|contributions|expenses)$/.test(p)) return <InsuranceModule />;
  if (p.startsWith('/insurance/')) return <NotFoundPage />;

  // 9. Assets
  if (p === '/assets/overview') return <AssetOverviewModule />;
  if (p === '/assets/allocation') return <AssetAllocationModule />;
  if (p === '/assets/transfer') return <AssetTransferModule />;
  if (p === '/assets/repairs') return <AssetRepairsModule />;
  if (p === '/assets/maintenance') return <AssetMaintenanceModule />;
  if (p === '/assets/disposal') return <AssetDisposalModule />;
  if (p === '/assets/count') return <Navigate to={`/admin/assets/audit${searchHash}`} replace />;
  if (p === '/assets/audit' || p === '/assets/inventory') return <AssetAuditModule />;
  if (p === '/assets/depreciation') return <AssetDepreciationModule />;
  if (p === '/assets/materials') return <AssetMaterialsModule />;
  if (p === '/assets/todo') return <AssetTodoModule />;
  if (p.startsWith('/assets/system')) return <AssetSystemModule />;
  if (p.startsWith('/assets/licenses')) return <LicensesModule />;
  if (p.startsWith('/assets/consumables')) return <ConsumablesModule />;
  if (p.startsWith('/assets')) return <AssetsModule />;

  // 10. Strategic Plans & OKRs & Tasks
  if (
    p === '/plans/tasks' ||
    p === '/tasks' ||
    currentPath === '/admin/tasks' ||
    currentPath === '/admin/plans/tasks' ||
    currentPath === '/tasks'
  ) return <TasksModule mode="admin" />;
  if (p === '/plans/list') return <PlanListModule />;
  if (p === '/plans/progress') return <PlanProgressModule />;
  if (p === '/plans/milestones') return <PlanMilestonesModule />;
  if (p === '/plans/reports') return <PlanReportsModule />;
  if (p === '/plans/projects' || p === '/plans/okr' || p === '/plans/roadmap') return <StrategicRoadmapModule />;
  if (p === '/plans' || currentPath === '/admin/plans') return <TasksModule mode="admin" />;
  if (p.startsWith('/plans')) return <PlanListModule />;

  // 11. Documents & Files
  if (p === '/documents/overview') return <DocumentOverviewModule />;
  if (p === '/documents/contracts' || p.startsWith('/documents/contracts')) return <ContractsModule scope="documents" />;
  if (p === '/documents/settings/contract-templates') return <ContractTemplatesModule />;
  if (p === '/documents/archives') return <DocumentArchivesModule />;
  if (p === '/documents/notes') return <DocumentNotesModule />;
  if (p.startsWith('/documents/settings')) return <DocumentSettingsModule />;
  if (p.startsWith('/documents')) return <DocumentsModule />;
  if (p === '/files' || p.startsWith('/files')) return <Files />;

  // 12. Workflows
  if (p === '/workflows/overview') return <WorkflowOverviewModule />;
  if (p === '/workflows/requests') return <WorkflowRequestsModule />;
  if (p === '/workflows/history') return <WorkflowHistoryModule />;
  if (p === '/workflows/settings') return <WorkflowSettingsModule />;
  if (p === '/workflows/list' || p.startsWith('/workflows')) return <WorkflowsModule />;

  // 13. Services & Chat & Reports
  if (p.startsWith('/meeting-rooms')) return <MeetingRoomsModule />;
  if (p === '/services/sla' || p.startsWith('/contracts/sla')) return <SLAModule />;
  if (p.startsWith('/services')) return <EnterpriseServicesModule />;
  if (p === '/chat' || p.startsWith('/chat/')) return <OsChatApp />;
  if (p === '/ai' || p.startsWith('/ai/')) return <AiAgentModule />;
  if (p === '/reports' || p.startsWith('/reports/')) return <ReportsModule />;
  if (p === '/tickets/incidents') return <IncidentsModule />;
  if (p === '/tickets' || p === '/tickets/list') return <TicketsModule />;
  if (p === '/notifications/system' || p === '/notifications/broadcast') return <AdminSystemNotificationsModule />;
  if (p === '/system/notifications') return <AdminSystemNotificationsModule />;
  if (p === '/notifications') return <Navigate to={`/admin/notifications/my${searchHash}`} replace />;
  if (p === '/notifications/my' || p.startsWith('/notifications')) return <EmployeeNotificationsModule />;

  // 14. Settings
  if (p === '/settings/account') return <AccountSettingsModule />;
  if (p === '/settings/security/twosv' || p.startsWith('/settings/security/twosv')) return <TwoStepVerificationModule />;
  if (p === '/settings/security') return <SecuritySettingsModule />;
  if (p === '/settings/appearance') return <AppearanceSettingsModule />;
  if (p === '/settings/system') return <SystemSettingsUnifiedHub />;
  if (p === '/settings/logs') return <Navigate to={`/admin/audit-logs${searchHash}`} replace />;
  if (p === '/settings') return <Navigate to="/admin/settings/appearance" replace />;

  // 2. Fallback - tách thành component riêng để tuân thủ tuyệt đối React Rules of Hooks
  const currentItem = findItemByPath(KIYOVN_MENU_ITEMS, currentPath) || findItemByPath(EMPLOYEE_PORTAL_MENU_ITEMS, currentPath) || findItemByPath(ADMIN_PORTAL_MENU_ITEMS, currentPath);
  if (!currentItem) {
    return <NotFoundPage />;
  }
  const title = currentItem.title || 'Quản lý Dữ liệu';
  return <GenericFallbackPage currentPath={currentPath} title={title} />;
};

const GenericFallbackPage: React.FC<{ currentPath: string; title: string }> = ({ currentPath, title }) => {
  const { user } = useAuth();
  const [data, setData] = useState<any[]>([]);
  const [departmentOptions, setDepartmentOptions] = useState<{ label: string; value: string }[]>([]);
  const [searchText, setSearchText] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const loadData = async () => {
    setRefreshing(true);
    try {
      const rows = await dataService.refreshGenericData(currentPath);
      setData(rows);
      try {
        const units = await dataService.fetchOrgUnitsList();
        setDepartmentOptions(units.map((unit) => ({ label: unit, value: unit })));
      } catch {
        // The records remain usable when the optional department lookup is unavailable.
      }
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không thể tải dữ liệu mới nhất.');
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    const unsub = dataService.subscribe(() => {
      setData(dataService.getGenericData(currentPath));
    });
    return unsub;
  }, [currentPath]);

  const handleSave = async (values: any) => {
    if (saving) return;
    setSaving(true);
    const timestamp = new Date().toISOString();
    const commonFields = {
      ...values,
      category: values.category || '',
      status: values.status || 'Đang hoạt động',
      updatedAt: timestamp,
      updatedBy: user?.name || user?.email || '',
    };
    try {
      if (editingItem) {
        await dataService.updateGenericRecord(currentPath, {
          key: editingItem.key ?? editingItem.code,
          ...commonFields,
        });
        message.success(`Đã cập nhật mục: ${values.name}`);
      } else {
        const newItem = {
          ...commonFields,
          key: generateEntityUuid(),
          code: values.code || createSystemCode('code', title),
          name: values.name,
          createdAt: timestamp,
          createdBy: user?.name || user?.email || '',
        };
        await dataService.createGenericRecord(currentPath, newItem);
        message.success(`Đã thêm mới mục: ${values.name}`);
      }
      dataService.logAction(editingItem ? 'Cập nhật' : 'Thêm mới', title, `Cập nhật dữ liệu mục: ${values.name}`);
      setModalOpen(false);
      setEditingItem(null);
      form.resetFields();
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không thể lưu dữ liệu. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (record: any) => {
    Modal.confirm({
      title: 'Xác nhận xóa dữ liệu?',
      content: `Bạn có chắc chắn muốn xóa "${record.name}" (${record.code}) không?`,
      okText: 'Xóa mục',
      cancelText: 'Hủy',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await dataService.deleteGenericRecord(currentPath, String(record.key ?? record.code ?? ''));
          dataService.logAction('Xóa', title, `Xóa mục: ${record.name} (${record.code})`);
          message.success(`Đã xóa mục ${record.name}`);
        } catch (error: any) {
          message.error(error?.response?.data?.message || error?.message || 'Không thể xóa dữ liệu. Vui lòng thử lại.');
          throw error;
        }
      },
    });
  };

  const filteredData = data.filter(
    (item) =>
      item.name?.toLowerCase().includes(searchText.toLowerCase()) ||
      item.code?.toLowerCase().includes(searchText.toLowerCase()) ||
      item.category?.toLowerCase().includes(searchText.toLowerCase())
  );

  const columns: any = [
    {
      title: 'Mã',
      dataIndex: 'code',
      key: 'code',
      width: 110,
      render: (code: string) => <span style={{ color: '#009688' }}>{code}</span>,
    },
    {
      title: 'Tên đối tượng',
      dataIndex: 'name',
      key: 'name',
      render: (name: string) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{name}</span>,
    },
    {
      title: 'Phân loại / Đơn vị',
      dataIndex: 'category',
      key: 'category',
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (status: string) => {
        const isSuccess = status === 'Đang hoạt động' || status === 'Đã duyệt';
        return (
          <span
            style={{
              fontSize: 12,
              padding: '2px 8px',
              borderRadius: 4,
              background: isSuccess ? '#E8F5E9' : '#FFF8E1',
              color: isSuccess ? '#2E7D32' : '#F57F17',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            {isSuccess ? <CheckCircleOutlined style={{ fontSize: 11 }} /> : <ClockCircleOutlined style={{ fontSize: 11 }} />}
            {status}
          </span>
        );
      },
    },
    {
      title: 'Người tạo',
      dataIndex: 'author',
      key: 'author',
      width: 140,
    },
    {
      title: 'Cập nhật cuối',
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 150,
      render: (val: string) => <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 12.5 }}>{val}</span>,
    },
    {
      title: 'Hành động',
      key: 'action',
      width: 140,
      render: (_: any, record: any) => (
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            style={{ border: 'none', background: 'transparent', color: '#009688', cursor: 'pointer', fontSize: 13 }}
            onClick={() => {
              setEditingItem(record);
              form.setFieldsValue(record);
              setModalOpen(true);
            }}
          >
            <EditOutlined /> Sửa
          </button>
          <button
            type="button"
            style={{ border: 'none', background: 'transparent', color: '#EF4444', cursor: 'pointer', fontSize: 13 }}
            onClick={() => handleDelete(record)}
          >
            <DeleteOutlined /> Xóa
          </button>
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <Input
          prefix={<SearchOutlined style={{ color: '#bbb' }} />}
          placeholder={`Tìm kiếm trong ${title}...`}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          style={{ width: 340, borderRadius: 6 }}
          allowClear
        />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <HelpGuideButton
            title={title}
            summary={`Quản lý danh sách ${title.toLowerCase()}, tìm kiếm, xuất Excel và thêm bản ghi mới.`}
            steps={[
              `Bấm Thêm mới để tạo 1 bản ghi trong ${title}.`,
              'Dùng ô tìm kiếm để lọc nhanh theo mã hoặc tên.',
            ]}
            liveContext={{ screenTitle: title, primaryActionLabel: 'Thêm mới' }}
          />
          <Button icon={<ReloadOutlined />} loading={refreshing} disabled={refreshing} onClick={loadData}>
            Làm mới
          </Button>
          <Button icon={<DownloadOutlined />} onClick={() => downloadFile(`${title.replace(/[^\p{L}\p{N}_-]+/gu, '_')}.xlsx`, generateValidXlsxBlob([
            ['Mã', 'Tên đối tượng', 'Phân loại / Đơn vị', 'Trạng thái', 'Người tạo', 'Ngày tạo', 'Người cập nhật', 'Ngày cập nhật'],
            ...filteredData.map((item) => [item.code || '', item.name || '', item.category || '', item.status || '', item.createdBy || item.author || '', item.createdAt || '', item.updatedBy || '', item.updatedAt || '']),
          ]))}>
            Xuất Excel
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditingItem(null);
              form.resetFields();
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Thêm mới
          </Button>
        </div>
      </div>

      <div className="transparent-table-card" style={{ width: '100%' }}>
        <KTable
          rowKey="key"
          dataSource={filteredData}
          columns={columns}
          pagination={{
            pageSize: 10,
            showSizeChanger: true,
            showTotal: (total, range) => (
              <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                Hiển thị {range[0]}-{range[1]} trên tổng số {total} mục
              </span>
            ),
          }}
        />
      </div>

      <Modal
        title={editingItem ? `Chỉnh sửa: ${editingItem.name}` : `Thêm mới mục trong ${title}`}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={500}
      >
        <Form form={form} layout="vertical" onFinish={handleSave} style={{ marginTop: 14 }}>
          <Form.Item name="code" label="Mã đối tượng" initialValue={createSystemCode('code', title)}>
            <Input />
          </Form.Item>
          <Form.Item name="name" label="Tên đối tượng" rules={[{ required: true, message: 'Nhập tên' }]}>
            <Input placeholder={`Nhập tên mục...`} />
          </Form.Item>
          <Form.Item name="category" label="Phân loại / Đơn vị" rules={[{ required: true, message: 'Vui lòng chọn phân loại / đơn vị' }]}>
            <Select
              placeholder="Chọn phân loại / đơn vị..."
              options={departmentOptions}
            />
          </Form.Item>
          <Form.Item name="status" label="Trạng thái" initialValue="Đang hoạt động">
            <Select
              options={[
                { label: 'Đang hoạt động', value: 'Đang hoạt động' },
                { label: 'Chờ duyệt', value: 'Chờ duyệt' },
                { label: 'Lưu trữ', value: 'Lưu trữ' },
              ]}
            />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, marginTop: 14 }}>
            <Button htmlType="button" onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              {editingItem ? 'Lưu thay đổi' : 'Thêm mới'}
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
