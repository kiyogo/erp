import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  DownloadOutlined,
  EyeOutlined,
  AuditOutlined,
  LockOutlined,
  HistoryOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Alert, Modal, Drawer, Segmented, Select, Button, Input, message, Card, Tag } from '../../custom-ui';
import { dataService, PayrollRecord, resolveCanonicalEntityId } from '../../services/dataService';
import { collectionsApi, employeesApi, EnterpriseEmployee, financeCashApi, financePaymentAccountsApi, FinancePaymentAccount, payrollCalculationApi, PayrollCalculationResult, payrollLedgerApi, systemApi } from '../../api/endpoints';
import { computeTimesheetSnapshotFingerprint, fetchAllCollectionRows } from '../attendance/TimesheetBoardDialog';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';
import { filterPayrollForMonth, normalizePayrollMonth, payrollBankRows, payrollReportRows } from './payrollExports';
import { useDomainEventInvalidation } from '../../services/domainEvents';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';

import { paymentIndex, salaryReview } from '../insurance/contributionReview';
export const PayrollModule: React.FC<{embeddedPage?: 'calculate'|'disburse'|'insurance'|'accounting'}> = ({embeddedPage}) => {
  const [payrollReady,setPayrollReady] = useState(false);
  const [cashReady,setCashReady] = useState(false);
  const [cashRevision,reloadCash] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();
  const currentPath = embeddedPage ? "/finance/payroll/"+embeddedPage : location.pathname.replace(/^\/admin/, '');

  const isAttendance = currentPath === '/finance/payroll/attendance';
  const isInsurance = currentPath === '/finance/payroll/insurance';
  const isDisburse = currentPath === '/finance/payroll/disburse';
  const isAccounting = currentPath === '/finance/payroll/accounting';

  const [data, setData] = useState<PayrollRecord[]>([]);
  const [selectedMonth, setSelectedMonth] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').reverse().join('/'));
  const [employerCharge, setEmployerCharge] = useState('');
  const [accountingRegime, setAccountingRegime] = useState('');
  const [chartAccounts, setChartAccounts] = useState<any[]>([]);
  const [costAccount, setCostAccount] = useState('');
  const [insuranceBreakdown, setInsuranceBreakdown] = useState({
    employerSocial: '', employerHealth: '', employerUnemployment: '',
    employeeSocial: '', employeeHealth: '', employeeUnemployment: '',
  });
  const [postingLedger, setPostingLedger] = useState(false);
  const [postedPeriods, setPostedPeriods] = useState<string[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<PayrollRecord | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheetDialog, setSheetDialog] = useState(false);
  const [sheetType, setSheetType] = useState('Lương cố định (không dựa trên bảng chấm công)');
  const [sheetName, setSheetName] = useState('');
  const [sheetBase, setSheetBase] = useState(false);
  const [sheetStartDate, setSheetStartDate] = useState(`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`);
  const [sheetEndDate, setSheetEndDate] = useState('');
  const [selectedUnits, setSelectedUnits] = useState<string[]>([]);
  const [sheetOrgUnits, setSheetOrgUnits] = useState<any[]>([]);
  const [sheetOrgUnitsTotal, setSheetOrgUnitsTotal] = useState(0);
  const [sheetOrgUnitsPage, setSheetOrgUnitsPage] = useState(1);
  const [sheetOrgUnitsPageSize, setSheetOrgUnitsPageSize] = useState(10);
  const [sheetOrgUnitsLoading, setSheetOrgUnitsLoading] = useState(false);
  const sheetOrgUnitsReqRef = React.useRef(0);
  const [paymentMethod, setPaymentMethod] = useState<'Tiền mặt' | 'Tiền gửi'>('Tiền mặt');
  const [paymentDate, setPaymentDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
  const [paymentRows, setPaymentRows] = useState<PayrollRecord[]>([]);
  const [paymentAccounts, setPaymentAccounts] = useState<FinancePaymentAccount[]>([]);
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [paymentReferences, setPaymentReferences] = useState<Record<string, string>>({});
  const [loadingPaymentAccounts, setLoadingPaymentAccounts] = useState(false);
  const [insuranceLoaded, setInsuranceLoaded] = useState(false);
  const [insuranceDialog, setInsuranceDialog] = useState(false);
  const [insuranceCashTransactions, setInsuranceCashTransactions] = useState<any[]>([]);
  const [insuranceAllocations, setInsuranceAllocations] = useState({ '3383': '', '3384': '', '3385': '', '3386': '' });
  const [insurancePaymentReference, setInsurancePaymentReference] = useState('');
  const [submittingInsurance, setSubmittingInsurance] = useState(false);
  const [accountingSheetKey, setAccountingSheetKey] = useState('');
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcRegion, setCalcRegion] = useState('I');
  const [calcBasis, setCalcBasis] = useState<'fixed' | 'attendance'>('attendance');
  const [calcLoading, setCalcLoading] = useState(false);
  const [calcSaving, setCalcSaving] = useState(false);
  const [calcResult, setCalcResult] = useState<PayrollCalculationResult | null>(null);
  const [lockedTimesheetRows, setLockedTimesheetRows] = useState<any[]>([]);
  const [timesheetSnapshots, setTimesheetSnapshots] = useState<any[]>([]);
  const [payrollSheetsList, setPayrollSheetsList] = useState<any[]>(() => dataService.getGenericData('finance_payroll_sheets'));
  const [activeEmployees, setActiveEmployees] = useState<EnterpriseEmployee[]>([]);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState('');
  const [finalizingPeriod, setFinalizingPeriod] = useState(false);
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustSnapshotId, setAdjustSnapshotId] = useState('');
  const [creatingAdjustment, setCreatingAdjustment] = useState(false);
  const [legalParams, setLegalParams] = useState<any>(null);
  const [postedPeriodsLoadError, setPostedPeriodsLoadError] = useState('');

  const reloadPostedPeriods = useCallback(async () => {
    setPostedPeriodsLoadError('');
    try {
      const res = await payrollLedgerApi.postedPeriods();
      setPostedPeriods(res.data?.periods || []);
    } catch (err: any) {
      setPostedPeriodsLoadError(err?.response?.data?.message || 'Chưa kiểm tra được trạng thái các kỳ lương đã ghi sổ. Vui lòng tải lại trước khi ghi sổ.');
    }
  }, []);

  useEffect(() => {
    let active = true;
    const periodParam = normalizePayrollMonth(selectedMonth);
    payrollLedgerApi.legalParameters({ period: periodParam || undefined, region: calcRegion }).then((res) => {
      if (active) setLegalParams(res.data?.data || null);
    }).catch(() => {
      if (active) setLegalParams(null);
    });
    return () => { active = false; };
  }, [selectedMonth, calcRegion]);

  useDomainEventInvalidation(['payroll.disbursed', 'link.confirmed', 'link.unlinked'], () => {
    void reloadPostedPeriods();
  });

  useEffect(() => {
    if (!sheetDialog) return;
    const reqId = ++sheetOrgUnitsReqRef.current;
    setSheetOrgUnitsLoading(true);
    collectionsApi.get<any>('business_org_units', { page: sheetOrgUnitsPage, limit: sheetOrgUnitsPageSize }).then((res) => {
      if (reqId !== sheetOrgUnitsReqRef.current) return;
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      setSheetOrgUnits(rows.map((unit: any) => ({ ...unit, key: String(unit.key || unit.id || unit.departmentId || '') })));
      setSheetOrgUnitsTotal(Number(res.data?.pagination?.total ?? rows.length));
    }).catch(() => {
      if (reqId !== sheetOrgUnitsReqRef.current) return;
      const fallback = dataService.getOrgUnits();
      const start = (sheetOrgUnitsPage - 1) * sheetOrgUnitsPageSize;
      setSheetOrgUnits(fallback.slice(start, start + sheetOrgUnitsPageSize));
      setSheetOrgUnitsTotal(fallback.length);
    }).finally(() => {
      if (reqId === sheetOrgUnitsReqRef.current) setSheetOrgUnitsLoading(false);
    });
    return () => { sheetOrgUnitsReqRef.current += 1; };
  }, [sheetDialog, sheetOrgUnitsPage, sheetOrgUnitsPageSize]);

  const loadData = () => {
    setData(dataService.getPayroll());
    const cachedSheets = dataService.getGenericData('finance_payroll_sheets');
    if (Array.isArray(cachedSheets)) setPayrollSheetsList(cachedSheets);
  };

  const loadTimesheetAndRunChain = useCallback(async () => {
    try {
      const [summaryRows, summarySnapshots, boardSnapshots, sheetRows, empRes] = await Promise.allSettled([
        fetchAllCollectionRows<any>('attendance_timesheet_summary'),
        fetchAllCollectionRows<any>('finance_payroll_timesheet_summaries'),
        fetchAllCollectionRows<any>('finance_payroll_timesheet_boards'),
        fetchAllCollectionRows<any>('finance_payroll_sheets'),
        employeesApi.getAll(),
      ]);
      if (summaryRows.status === 'fulfilled') {
        setLockedTimesheetRows(summaryRows.value.filter((row: any) => row.status === 'Đã khóa công'));
      }
      const combinedSnapshots = [
        ...(summarySnapshots.status === 'fulfilled' ? summarySnapshots.value : []),
        ...(boardSnapshots.status === 'fulfilled' ? boardSnapshots.value : []),
      ]
        .filter((snap: any) => snap.snapshotLocked || snap.sourceScope === 'attendance_timesheet_summary')
        .sort((a: any, b: any) => String(b.lockedAt || b.createdAt || '').localeCompare(String(a.lockedAt || a.createdAt || '')));
      setTimesheetSnapshots(combinedSnapshots);
      if (sheetRows.status === 'fulfilled') {
        setPayrollSheetsList(sheetRows.value);
      }
      if (empRes.status === 'fulfilled' && Array.isArray(empRes.value?.data?.data)) {
        setActiveEmployees(empRes.value.data.data.filter((emp: EnterpriseEmployee) => emp.isActive !== false && String(emp.employeeCode || emp.code || '').toUpperCase() !== 'ADMIN-001'));
      } else {
        setActiveEmployees(dataService.getEmployeeDirectory().filter((emp) => emp.isActive !== false && String(emp.employeeCode || emp.code || '').toUpperCase() !== 'ADMIN-001'));
      }
    } catch {
      message.warning('Không thể đối chiếu đầy đủ dữ liệu bản chụp chấm công và kỳ chốt lương.');
    }
  }, []);

  const downloadPayslip = (record: PayrollRecord) => {
    const lines = [
      `Nhan vien: ${record.employeeName} - ${record.employeeCode}`,
      `Phong ban: ${record.department}`,
      `Ky luong: ${selectedMonth}`,
      `Luong co ban: ${(Number(record.baseSalary) || 0).toLocaleString('vi-VN')} VND`,
      `Ngay cong: ${record.workDays}`,
      `Phu cap: ${(Number(record.allowance) || 0).toLocaleString('vi-VN')} VND`,
      `Thuong: ${(Number(record.bonus) || 0).toLocaleString('vi-VN')} VND`,
      `Khau tru bao hiem: ${(Number(record.insuranceDeduction) || 0).toLocaleString('vi-VN')} VND`,
      `Thue TNCN: ${(Number(record.taxDeduction) || 0).toLocaleString('vi-VN')} VND`,
      `Thuc linh: ${(Number(record.netSalary) || 0).toLocaleString('vi-VN')} VND`,
    ];
    downloadFile(`phieu_luong_${record.employeeCode}_${selectedMonth.replace('/', '-')}.pdf`, generateValidPdfBlob('PHIEU LUONG', 'Bang tinh luong theo du lieu hien co', lines));
  };

  const emailPayslip = async (record: PayrollRecord) => {
    const employeeId = (record as any).employeeId;
    const employees = dataService.getEmployees();
    const employee = (employeeId ? employees.find((item) => item.id === employeeId || item.key === employeeId) : undefined)
      || employees.find((item) => item.code === record.employeeCode);
    if (!employee?.email?.trim()) {
      message.error(`Hồ sơ ${record.employeeName} chưa có địa chỉ email.`);
      return;
    }
    const content = [
      `Xin chào ${record.employeeName},`,
      `Thông tin lương kỳ ${selectedMonth}:`,
      `Lương cơ bản: ${(Number(record.baseSalary) || 0).toLocaleString('vi-VN')} ₫`,
      `Ngày công: ${record.workDays}`,
      `Phụ cấp: ${(Number(record.allowance) || 0).toLocaleString('vi-VN')} ₫`,
      `Thưởng: ${(Number(record.bonus) || 0).toLocaleString('vi-VN')} ₫`,
      `Khấu trừ bảo hiểm: ${(Number(record.insuranceDeduction) || 0).toLocaleString('vi-VN')} ₫`,
      `Thuế TNCN: ${(Number(record.taxDeduction) || 0).toLocaleString('vi-VN')} ₫`,
      `Thực lĩnh: ${(Number(record.netSalary) || 0).toLocaleString('vi-VN')} ₫`,
    ].join('\n');
    try {
      const response = await systemApi.sendEmail({
        to: employee.email,
        subject: `Thông tin lương kỳ ${selectedMonth}`,
        content,
        category: 'payroll_payslip',
      });
      message.success(`Đã gửi thông tin lương đến ${employee.email}.`);
      return response.data;
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không gửi được email. Kiểm tra cấu hình SMTP và quyền tài khoản.');
    }
  };

  useEffect(() => {
    loadData();
    let mounted = true;
    void dataService.refreshGenericData('payroll').then(()=>{if(mounted) setPayrollReady(true);}).catch(()=>{
      if(mounted) message.warning('Không tải lại được lương. Kiểm tra kết nối trước khi thao tác.');
    });
    void loadTimesheetAndRunChain();
    const unsubscribe = dataService.subscribe(loadData);
    return ()=>{mounted=false;unsubscribe();};
  }, [loadTimesheetAndRunChain]);

  useEffect(() => {
    if (!isAccounting && !isInsurance) return;
    let active = true;
    systemApi.getCompanyProfile().then(async ({ data: response }) => {
      const regime = String(response.profile.accountingRegime || '');
      if (!active) return;
      setAccountingRegime(regime);
      const accounts = await dataService.refreshGenericData('finance_chart_of_accounts');
      if (active) setChartAccounts(accounts.filter((account) => account.accountingRegime === regime && account.status === 'Đang sử dụng'));
    }).catch(() => { if (active) message.error('Không tải được chế độ kế toán và danh mục tài khoản doanh nghiệp.'); });
    if (isAccounting) {
      payrollLedgerApi.postedPeriods().then(({ data: response }) => { if (active) setPostedPeriods(response.periods); })
        .catch(() => { if (active) message.error('Không tải được các kỳ lương đã ghi sổ.'); });
    }
    return () => { active = false; };
  }, [isAccounting, isInsurance]);

  useEffect(() => {
    let active = true;
    setCashReady(false);
    setInsuranceLoaded(false);
    setLoadingPaymentAccounts(true);
    Promise.all([
      financePaymentAccountsApi.getAccounts(),
      isInsurance ? financeCashApi.getAll() : Promise.resolve({ data: { data: [] } }),
    ]).then(([{ data: response }, { data: transactions }]) => {
      if (!active) return;
      setPaymentAccounts(response.accounts);
      setPaymentAccountId((current) => response.accounts.some(a => a.key === current && a.status === 'Đang hoạt động') ? current : '');
      if (isInsurance && Array.isArray(transactions.data)) { setInsuranceCashTransactions(transactions.data); setCashReady(true); }
    }).catch((error: any) => {
      if (active && (isDisburse || isInsurance)) message.error(error?.response?.data?.message || 'Không tải được danh sách tài khoản chi lương.');
    }).finally(() => { if (active) setLoadingPaymentAccounts(false); });
    return () => { active = false; };
  }, [isDisburse, isInsurance,cashRevision]);

  const periodData = filterPayrollForMonth(data, selectedMonth).filter(row=>row.status!=='Đã hủy');
  const calcPeriod = `${selectedMonth.slice(3)}-${selectedMonth.slice(0, 2)}`;

  const periodLockedTimesheets = useMemo(
    () => lockedTimesheetRows.filter((row: any) => !row.month || row.month === calcPeriod),
    [lockedTimesheetRows, calcPeriod],
  );

  const periodSnapshots = useMemo(
    () => timesheetSnapshots.filter((snap: any) => {
      const snapPeriod = snap.period || snap.sourcePeriod || (snap.year && snap.month ? `${snap.year}-${String(snap.month).padStart(2, '0')}` : '');
      return snapPeriod === calcPeriod;
    }),
    [timesheetSnapshots, calcPeriod],
  );

  useEffect(() => {
    if (periodSnapshots.length === 0) {
      setSelectedSnapshotId('');
      return;
    }
    setSelectedSnapshotId((current) => {
      if (current && periodSnapshots.some((snap: any) => String(snap.key || snap.id) === current)) return current;
      return String(periodSnapshots[0].key || periodSnapshots[0].id || '');
    });
  }, [periodSnapshots]);

  const activeSnapshot = useMemo(
    () => periodSnapshots.find((snap: any) => String(snap.key || snap.id) === selectedSnapshotId) || periodSnapshots[0] || null,
    [periodSnapshots, selectedSnapshotId],
  );

  const missingLockedEmployees = useMemo(() => {
    const sourceRows = Array.isArray(activeSnapshot?.snapshotRows) && activeSnapshot.snapshotRows.length > 0
      ? activeSnapshot.snapshotRows
      : periodLockedTimesheets;
    const lockedIds = new Set<string>();
    const lockedCodes = new Set<string>();
    for (const row of sourceRows) {
      if (row.employeeId) lockedIds.add(String(row.employeeId).trim());
      const code = String(row.employeeCode || row.empCode || '').trim().toLowerCase();
      if (code) lockedCodes.add(code);
    }
    return activeEmployees.filter((emp) => {
      const canonicalId = resolveCanonicalEntityId(emp);
      const code = String(emp.employeeCode || emp.code || '').trim().toLowerCase();
      return !(canonicalId && lockedIds.has(canonicalId)) && !(code && lockedCodes.has(code));
    });
  }, [activeEmployees, activeSnapshot, periodLockedTimesheets]);

  const finalizedSheet = useMemo(() => {
    return payrollSheetsList.find((sheet: any) => {
      const sheetPeriod = sheet.period || (sheet.year && sheet.month ? `${sheet.year}-${String(sheet.month).padStart(2, '0')}` : '');
      return sheetPeriod === calcPeriod && sheet.status === 'Đã chốt kỳ lương';
    }) || null;
  }, [payrollSheetsList, calcPeriod]);

  const adjustmentSheets = useMemo(() => {
    return payrollSheetsList
      .filter((sheet: any) => {
        const sheetPeriod = sheet.period || (sheet.year && sheet.month ? `${sheet.year}-${String(sheet.month).padStart(2, '0')}` : '');
        return sheetPeriod === calcPeriod && sheet.status === 'Điều chỉnh sau chốt';
      })
      .sort((a: any, b: any) => (Number(b.version) || 0) - (Number(a.version) || 0));
  }, [payrollSheetsList, calcPeriod]);

  const isPeriodImmutable = Boolean(finalizedSheet || postedPeriods.includes(selectedMonth));

  const liveLockedFingerprint = useMemo(
    () => computeTimesheetSnapshotFingerprint(periodLockedTimesheets),
    [periodLockedTimesheets],
  );

  const sourceDriftedAfterFinalize = Boolean(
    finalizedSheet?.sourceTimesheetFingerprint
    && periodLockedTimesheets.length > 0
    && finalizedSheet.sourceTimesheetFingerprint !== liveLockedFingerprint,
  );

  const finalizePayrollPeriod = async () => {
    if (finalizingPeriod) return;
    if (isPeriodImmutable) {
      message.warning(`Kỳ lương ${selectedMonth} đã chốt bất biến. Vui lòng tạo bản điều chỉnh sau chốt nếu phát sinh thay đổi.`);
      return;
    }
    if (periodData.length === 0) {
      message.error(`Chưa có phiếu lương nào trong kỳ ${selectedMonth} để chốt.`);
      return;
    }
    if (!activeSnapshot) {
      message.error(`Cần chốt ít nhất một bản chụp bảng công đã khóa cho kỳ ${calcPeriod} trước khi chốt kỳ lương.`);
      return;
    }
    if (missingLockedEmployees.length > 0) {
      message.error(`Không thể chốt kỳ lương: còn ${missingLockedEmployees.length} nhân sự đang làm việc chưa có bảng công đã khóa.`);
      return;
    }
    setFinalizingPeriod(true);
    try {
      const snapshotId = String(activeSnapshot.key || activeSnapshot.id || '');
      const snapshotVersionLabel = String(activeSnapshot.snapshotVersionLabel || `v${activeSnapshot.snapshotVersion || 1}`);
      const snapshotFp = String(activeSnapshot.sourceFingerprint || liveLockedFingerprint);
      await dataService.createGenericRecord('finance_payroll_sheets', {
        key: crypto.randomUUID(),
        name: `Chốt kỳ lương ${selectedMonth} (${snapshotVersionLabel})`,
        type: 'Bảng lương chính thức đã chốt',
        month: selectedMonth.slice(0, 2),
        year: selectedMonth.slice(3),
        period: calcPeriod,
        sourceTimesheetPeriod: calcPeriod,
        sourceTimesheetSnapshotId: snapshotId,
        sourceTimesheetSnapshotVersion: snapshotVersionLabel,
        sourceTimesheetFingerprint: snapshotFp,
        lockedEmployeeCount: periodData.length,
        lockedEmployeeIds: periodData.map((item: any) => item.employeeId || item.employeeCode).filter(Boolean),
        totalNetPayroll: periodData.reduce((sum, item) => sum + (Number(item.netSalary) || 0), 0),
        version: 1,
        status: 'Đã chốt kỳ lương',
        lockedAt: new Date().toISOString(),
      });
      await loadTimesheetAndRunChain();
      message.success(`Đã chốt kỳ lương ${selectedMonth} (bất biến, gắn bản chụp ${snapshotVersionLabel}).`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không thể chốt kỳ lương.');
    } finally {
      setFinalizingPeriod(false);
    }
  };

  const createPostCloseAdjustment = async () => {
    if (creatingAdjustment) return;
    if (!adjustReason.trim() || adjustReason.trim().length < 5) {
      message.error('Vui lòng nhập lý do điều chỉnh sau chốt (tối thiểu 5 ký tự).');
      return;
    }
    setCreatingAdjustment(true);
    try {
      const nextVersion = Math.max(1, ...adjustmentSheets.map((item: any) => Number(item.version) || 1)) + 1;
      const chosenSnap = periodSnapshots.find((snap: any) => String(snap.key || snap.id) === (adjustSnapshotId || selectedSnapshotId)) || activeSnapshot;
      await dataService.createGenericRecord('finance_payroll_sheets', {
        key: crypto.randomUUID(),
        name: `Điều chỉnh lương kỳ ${selectedMonth} - Phiên bản v${nextVersion}`,
        type: 'Điều chỉnh lương sau chốt',
        month: selectedMonth.slice(0, 2),
        year: selectedMonth.slice(3),
        period: calcPeriod,
        parentSheetKey: finalizedSheet?.key || '',
        sourceTimesheetPeriod: calcPeriod,
        sourceTimesheetSnapshotId: chosenSnap ? String(chosenSnap.key || chosenSnap.id || '') : '',
        sourceTimesheetSnapshotVersion: chosenSnap ? String(chosenSnap.snapshotVersionLabel || `v${chosenSnap.snapshotVersion || 1}`) : '',
        sourceTimesheetFingerprint: chosenSnap?.sourceFingerprint || liveLockedFingerprint,
        adjustmentReason: adjustReason.trim(),
        version: nextVersion,
        status: 'Điều chỉnh sau chốt',
        createdAt: new Date().toISOString(),
      });
      await loadTimesheetAndRunChain();
      setAdjustModalOpen(false);
      setAdjustReason('');
      message.success(`Đã tạo bản ghi điều chỉnh kỳ lương v${nextVersion}. Bảng lương gốc đã chốt vẫn được giữ nguyên bất biến.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không tạo được phiên bản điều chỉnh sau chốt.');
    } finally {
      setCreatingAdjustment(false);
    }
  };
  // Điền sẵn các khoản bảo hiểm của kỳ khi toàn bộ phiếu lương đều có số liệu do hệ thống tính; chỉ điền ô còn trống.
  useEffect(() => {
    const fields = ['employerSocial', 'employerHealth', 'employerUnemployment', 'employeeSocial', 'employeeHealth', 'employeeUnemployment'] as const;
    if (!periodData.length || !periodData.every((record: any) => fields.every((field) => Number.isSafeInteger(record[field])))) return;
    const sum = (field: (typeof fields)[number]) => String(periodData.reduce((total, record: any) => total + record[field], 0));
    setInsuranceBreakdown((current) => (Object.values(current).every((value) => value === '')
      ? { employerSocial: sum('employerSocial'), employerHealth: sum('employerHealth'), employerUnemployment: sum('employerUnemployment'), employeeSocial: sum('employeeSocial'), employeeHealth: sum('employeeHealth'), employeeUnemployment: sum('employeeUnemployment') }
      : current));
    setEmployerCharge((current) => (current === '' ? String(Number(sum('employerSocial')) + Number(sum('employerHealth')) + Number(sum('employerUnemployment'))) : current));
  }, [data, selectedMonth]);
  const existingEmployeeIds = new Set(periodData.map((record: any) => String(record.employeeId || '').trim()).filter(Boolean));
  const existingCodes = new Set(periodData.map((record) => String(record.employeeCode).toLowerCase()));
  const calcNewRows = (calcResult?.rows || []).filter((row: any) => {
    const rowEmpId = String(row.employeeId || '').trim();
    if (rowEmpId && existingEmployeeIds.has(rowEmpId)) return false;
    return !existingCodes.has(String(row.employeeCode || '').toLowerCase());
  });
  const runCalculation = async () => {
    if (calcBasis === 'attendance' && periodLockedTimesheets.length === 0) {
      message.error(`Chưa có bảng công đã khóa cho kỳ ${calcPeriod}. Vui lòng khóa công tại phân hệ Chấm công trước.`);
      return;
    }
    setCalcLoading(true);
    try {
      const response = await payrollCalculationApi.calculate({
        period: calcPeriod,
        region: calcRegion,
        basis: calcBasis,
        mode: 'preview',
        strictLockedSnapshot: false,
      });
      setCalcResult(response.data);
    } catch (error: any) {
      setCalcResult(null);
      message.error(error?.response?.data?.message || 'Không tính được lương cho kỳ đã chọn.');
    } finally {
      setCalcLoading(false);
    }
  };
  const saveCalculation = async () => {
    if (!calcNewRows.length) return;
    if (isPeriodImmutable || calcResult?.periodLocked) {
      message.error(`Kỳ lương ${selectedMonth} đã chốt bất biến. Không thể ghi đè phiếu lương gốc; hãy tạo bản điều chỉnh sau chốt.`);
      return;
    }
    if (calcBasis === 'attendance' && !activeSnapshot && !calcResult?.timesheetSnapshot?.snapshotVersionId) {
      message.error(`Vui lòng chốt bản chụp bảng công tại mục "Bảng công tính lương" cho kỳ ${calcPeriod} để gắn mã phiên bản nguồn.`);
      return;
    }
    setCalcSaving(true);
    let created = 0;
    try {
      // Xác minh bản chụp bảng công đã khóa trực tiếp từ backend trước khi ghi phiếu lương
      let verifiedSnapshotVersionId = calcResult?.timesheetSnapshot?.snapshotVersionId || '';
      if (calcBasis === 'attendance') {
        const verified = await payrollCalculationApi.calculate({
          period: calcPeriod,
          region: calcRegion,
          basis: 'attendance',
          mode: 'finalize',
          strictLockedSnapshot: true,
        });
        verifiedSnapshotVersionId = verified.data.timesheetSnapshot?.snapshotVersionId || verifiedSnapshotVersionId;
      }
      const employees = activeEmployees.length > 0 ? activeEmployees : dataService.getEmployeeDirectory();
      const snapshotRows: any[] = Array.isArray(activeSnapshot?.snapshotRows) ? activeSnapshot.snapshotRows : periodLockedTimesheets;
      const snapshotId = verifiedSnapshotVersionId || (activeSnapshot ? String(activeSnapshot.key || activeSnapshot.id || '') : '');
      const snapshotVersion = activeSnapshot ? String(activeSnapshot.snapshotVersionLabel || `v${activeSnapshot.snapshotVersion || 1}`) : (verifiedSnapshotVersionId || '');
      for (const row of calcNewRows) {
        const matchedEmp = employees.find((item) => (
          ((row as any).employeeId && resolveCanonicalEntityId(item) === String((row as any).employeeId))
          || String(item.employeeCode || item.code || '').toLowerCase() === String(row.employeeCode || '').toLowerCase()
        ));
        const canonicalEmployeeId = String((row as any).employeeId || (matchedEmp ? resolveCanonicalEntityId(matchedEmp) : '')).trim();
        const snapRow = snapshotRows.find((sr: any) => (
          (canonicalEmployeeId && sr.employeeId && String(sr.employeeId) === canonicalEmployeeId)
          || String(sr.employeeCode || sr.empCode || '').toLowerCase() === String(row.employeeCode || '').toLowerCase()
        ));
        const otHours = snapRow
          ? (Number(snapRow.otHoursWeekday) || 0) + (Number(snapRow.otHoursWeekend) || 0) + (Number(snapRow.otHoursHoliday) || 0)
          : 0;
        await dataService.createGenericRecord('payroll', {
          key: `payroll-${calcPeriod}-${(canonicalEmployeeId || row.employeeCode).toLowerCase()}`,
          ...(canonicalEmployeeId ? { employeeId: canonicalEmployeeId } : {}),
          employeeCode: row.employeeCode, employeeName: row.employeeName, department: row.department,
          month: calcPeriod, status: 'Chưa chi trả',
          workDays: snapRow?.totalPayDays ?? row.workdays?.payDays ?? 0,
          standardDays: snapRow?.standardDays ?? row.workdays?.standardDays ?? 0,
          actualDays: snapRow?.actualDays ?? row.workdays?.actualDays ?? 0,
          paidLeaveDays: snapRow?.paidLeaveDays ?? row.workdays?.paidLeaveDays ?? 0,
          unpaidLeaveDays: snapRow?.unpaidLeaveDays ?? row.workdays?.unpaidLeaveDays ?? 0,
          otHours,
          sourceTimesheetPeriod: calcBasis === 'attendance' ? calcPeriod : undefined,
          sourceTimesheetSnapshotId: calcBasis === 'attendance' ? (snapshotId || undefined) : undefined,
          sourceTimesheetSnapshotVersion: calcBasis === 'attendance' ? (snapshotVersion || undefined) : undefined,
          timesheetRecordId: (row as any).timesheetRecordId || snapRow?.key || undefined,
          timesheetUpdatedAt: (row as any).timesheetUpdatedAt || undefined,
          timesheetSnapshotVersionId: (row as any).timesheetSnapshotVersionId || verifiedSnapshotVersionId || undefined,
          baseSalary: row.baseSalary, allowance: row.allowance, bonus: row.bonus, overtimePay: row.overtimePay || 0,
          exemptIncome: row.exemptIncome,
          insuranceSalary: row.insuranceSalary,
          insuranceDeduction: row.insuranceDeduction, taxDeduction: row.taxDeduction, netSalary: row.netSalary,
          employeeSocial: row.employeeInsurance.social, employeeHealth: row.employeeInsurance.health, employeeUnemployment: row.employeeInsurance.unemployment,
          employerSocial: row.employerInsurance.social, employerHealth: row.employerInsurance.health, employerUnemployment: row.employerInsurance.unemployment,
          dependents: row.dependents, taxableIncome: row.taxableIncome,
        });
        created += 1;
      }
      message.success(`Đã tạo ${created} phiếu lương kỳ ${selectedMonth}${snapshotVersion ? ` (nguồn bản chụp ${snapshotVersion})` : ''}.`);
      setCalcOpen(false);
      setCalcResult(null);
    } catch (error: any) {
      const errCode = error?.response?.data?.code;
      if (errCode === 'PAYROLL_TIMESHEET_INCOMPLETE') {
        const missingCount = error?.response?.data?.missingActiveEmployees?.length || 0;
        const unlockedCount = error?.response?.data?.unlockedEmployees?.length || 0;
        message.error(`Máy chủ chặn chốt lương: ${missingCount} nhân sự thiếu bảng công và ${unlockedCount} nhân sự chưa khóa công kỳ ${calcPeriod}.`);
      } else if (errCode === 'PAYROLL_PERIOD_FINALIZED') {
        message.error(`Máy chủ từ chối: kỳ lương ${selectedMonth} đã ghi sổ/chốt bất biến. Vui lòng tạo phiên bản điều chỉnh sau chốt.`);
      } else {
        message.error(`${error?.response?.data?.message || 'Không tạo được phiếu lương.'} Đã tạo ${created} trên ${calcNewRows.length} phiếu.`);
      }
    } finally {
      setCalcSaving(false);
    }
  };
  const payrollSheets = payrollSheetsList;
  const totalPayroll = periodData.reduce((sum, item) => sum + item.netSalary, 0);
  const grossPayroll = periodData.reduce((sum, item) => sum + item.baseSalary + item.allowance + item.bonus + (item.overtimePay || 0), 0);
  const employeeInsurance = periodData.reduce((sum, item) => sum + item.insuranceDeduction, 0);
  const payrollCostAccounts = chartAccounts.filter((account) => account.accountType === 'Chi phí' && !chartAccounts.some((item) => item.parentCode === account.code));
  const insuranceBreakdownValues = Object.fromEntries(Object.entries(insuranceBreakdown).map(([key, value]) => [key, isInsurance
    ? periodData.reduce((sum,row)=>sum+Number(row[key as keyof typeof insuranceBreakdown]),0) : Number(value)])) as Record<keyof typeof insuranceBreakdown, number>;
  const unemploymentInsuranceAccount = accountingRegime === 'TT133' ? '3385' : '3386';
  const insuranceDueRows = [
    { code: '3383', name: 'Bảo hiểm xã hội', due: insuranceBreakdownValues.employerSocial + insuranceBreakdownValues.employeeSocial },
    { code: '3384', name: 'Bảo hiểm y tế', due: insuranceBreakdownValues.employerHealth + insuranceBreakdownValues.employeeHealth },
    { code: unemploymentInsuranceAccount, name: 'Bảo hiểm thất nghiệp', due: insuranceBreakdownValues.employerUnemployment + insuranceBreakdownValues.employeeUnemployment },
  ];
  const review = salaryReview(periodData);
  const payments = useMemo(()=>paymentIndex(insuranceCashTransactions),[insuranceCashTransactions]);
  const currentPayments = payments.byPeriod.get(selectedMonth);
  const problems = [...payments.unmatched,...(currentPayments?.invalid || [])];
  const cashBlocked = !payrollReady || !cashReady || problems.length>0;
  const insurancePaidAmount = (code:string) => {
    const paid = currentPayments?.paid || {};
    return ['3385','3386'].includes(code) ? (paid['3385']||0)+(paid['3386']||0) : paid[code]||0;
  };
  const changePaymentMethod = (value?: 'Tiền mặt' | 'Tiền gửi') => {
    if (!value || value === paymentMethod) return;
    setPaymentMethod(value);
    setPaymentAccountId('');
  };
  const availablePaymentAccounts = paymentAccounts.filter((account) => account.status === 'Đang hoạt động'
    && account.source === (paymentMethod === 'Tiền mặt' ? 'petty' : 'bank'));
  const loadInsuranceDue = () => {
    if (cashBlocked || !periodData.length || review.issues.length) { message.error('Cần kiểm tra bảng lương và phiếu chi trước.'); return; }
    if (!['TT99', 'TT133'].includes(accountingRegime)) { message.error('Chức năng này cần danh mục tài khoản TT99 hoặc TT133 đã được xác minh.'); return; }
    if (insuranceDueRows.some((row) => !Number.isSafeInteger(row.due) || row.due < 0)) { message.error('Tổng nghĩa vụ bảo hiểm vượt giới hạn số tiền hợp lệ.'); return; }
    if (Object.values(insuranceBreakdownValues).some((value) => !Number.isSafeInteger(value) || value < 0)) {
      message.error('Nhập số liệu BHXH, BHYT và BHTN đã đối chiếu tại mục Hạch toán lương trước.'); return;
    }
    const employeeTotal = insuranceBreakdownValues.employeeSocial + insuranceBreakdownValues.employeeHealth + insuranceBreakdownValues.employeeUnemployment;
    if (employeeTotal !== employeeInsurance) { message.error('Số bảo hiểm người lao động phải khớp khoản khấu trừ trên bảng lương.'); return; }
    if (['3383', '3384', unemploymentInsuranceAccount].some((code) => !chartAccounts.some((account) => account.code === code && account.accountingRegime === accountingRegime && account.accountType === 'Nợ phải trả'))) {
      message.error(`Danh mục ${accountingRegime} cần có đủ tài khoản chi tiết 3383, 3384 và ${unemploymentInsuranceAccount} trước khi ghi phiếu chi.`); return;
    }
    setInsuranceAllocations({ '3383': '', '3384': '', '3385': '', '3386': '' });
    setInsuranceLoaded(true);
  };
  const submitInsurancePayment = async () => {
    if (cashBlocked || review.issues.length || !insuranceLoaded) { message.error('Hãy lấy nghĩa vụ bảo hiểm đã đối chiếu trước.'); return; }
    const source = availablePaymentAccounts.find((account) => account.key === paymentAccountId);
    if (!source) { message.error('Chọn tài khoản tiền mặt hoặc tiền gửi đang hoạt động.'); return; }
    if (!paymentDate || insurancePaymentReference.trim().length < 3) { message.error('Nhập ngày nộp và mã chứng từ hoặc mã giao dịch thực tế.'); return; }
    const allocations = insuranceDueRows.map((row) => {
      const value = insuranceAllocations[row.code as keyof typeof insuranceAllocations].trim();
      return { ...row, amount: value === '' ? 0 : Number(value), remaining: Math.max(0, row.due - insurancePaidAmount(row.code)) };
    });
    if (allocations.some(({ amount }) => !Number.isSafeInteger(amount) || amount < 0)) { message.error('Số tiền phân bổ phải là số nguyên không âm.'); return; }
    if (allocations.some(({ amount, remaining }) => amount > remaining)) { message.error('Số tiền nộp cho từng tài khoản không được vượt phần nghĩa vụ còn lại.'); return; }
    const total = allocations.reduce((sum, row) => sum + row.amount, 0);
    if (!Number.isSafeInteger(total) || total <= 0) { message.error('Nhập số tiền nộp lớn hơn 0 cho ít nhất một khoản bảo hiểm.'); return; }
    if (total > source.balance) { message.error('Số tiền nộp vượt số dư tài khoản thanh toán đã chọn.'); return; }
    const duplicateReference = insuranceCashTransactions.some((transaction) => transaction.status !== 'Đã hủy'
      && transaction.category === 'Nộp bảo hiểm' && transaction.reference?.trim().toLowerCase() === insurancePaymentReference.trim().toLowerCase());
    if (duplicateReference) { message.error('Mã chứng từ này đã được dùng cho một phiếu nộp bảo hiểm khác.'); return; }
    setSubmittingInsurance(true);
    try {
      await financeCashApi.create({
        type: 'Chi', source: source.source, category: 'Nộp bảo hiểm', amount: total, date: paymentDate,
        reference: insurancePaymentReference.trim(), recipientOrPayer: 'Cơ quan Bảo hiểm xã hội', account: source.name,
        status: 'Đã hoàn thành', sourceDocument: 'insurance:' + calcPeriod, note: `Nộp bảo hiểm kỳ ${selectedMonth}; mã chứng từ ${insurancePaymentReference.trim()}`,
        sourceAccountId: source.key, counterpartyType: 'other',
        journalLines: allocations.filter((row) => row.amount > 0).map((row) => ({
          description: `Nộp bảo hiểm kỳ ${selectedMonth} - ${row.name}`,
          debitAccount: `TK ${row.code}`, creditAccount: accountingRegime === 'TT133'
            ? source.source === 'petty' ? 'TK 1111' : 'TK 1121'
            : source.source === 'petty' ? 'TK 111' : 'TK 112', amount: row.amount,
        })),
      });
      setCashReady(false);
      setInsuranceLoaded(false);
      reloadCash(n=>n+1);
      void dataService.refreshGenericData('finance_general_ledger').catch(() => {
        message.warning('Đã ghi phiếu chi nhưng chưa tải lại được Sổ Cái.');
      });
      setInsuranceAllocations({ '3383': '', '3384': '', '3385': '', '3386': '' });
      setInsurancePaymentReference('');
      setInsuranceDialog(false);
      message.success('Đã ghi phiếu chi bảo hiểm và bút toán vào Sổ Cái.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không ghi được phiếu chi bảo hiểm.');
    } finally { setSubmittingInsurance(false); }
  };
  const availableMonths = Array.from(new Set([selectedMonth, ...postedPeriods, ...data.map((item) => normalizePayrollMonth(item.month)).filter((month): month is string => Boolean(month))]))
    .filter((month) => normalizePayrollMonth(month))
    .sort((a, b) => `${b.slice(3)}-${b.slice(0, 2)}`.localeCompare(`${a.slice(3)}-${a.slice(0, 2)}`))
    .map((value) => ({ value, label: `Tháng ${value.slice(0, 2)} / ${value.slice(3)}` }));
  if (data.some((item) => !normalizePayrollMonth(item.month))) availableMonths.push({ value: 'Chưa xác định kỳ', label: 'Chưa xác định kỳ' });

  const prepareLedgerRequest = () => {
    if (!normalizePayrollMonth(selectedMonth)) { message.error('Chọn kỳ lương hợp lệ để ghi sổ.'); return null; }
    if (!accountingRegime) { message.error('Chưa xác định được chế độ kế toán của doanh nghiệp.'); return null; }
    if (['TT99', 'TT133'].includes(accountingRegime)) {
      const values = Object.fromEntries(Object.entries(insuranceBreakdown).map(([key, value]) => [key, Number(value)])) as Record<keyof typeof insuranceBreakdown, number>;
      if (Object.values(insuranceBreakdown).some((value) => value.trim() === '')
        || Object.values(values).some((value) => !Number.isSafeInteger(value) || value < 0)) {
        message.error('Nhập số nguyên không âm cho từng khoản BHXH, BHYT và BHTN đã đối chiếu.'); return null;
      }
      const employerTotal = values.employerSocial + values.employerHealth + values.employerUnemployment;
      const employeeTotal = values.employeeSocial + values.employeeHealth + values.employeeUnemployment;
      if (!Number.isSafeInteger(employerTotal) || !Number.isSafeInteger(employeeTotal)) { message.error('Tổng các khoản bảo hiểm vượt giới hạn số tiền hợp lệ.'); return null; }
      if (employeeTotal !== employeeInsurance) { message.error('Tổng BHXH, BHYT và BHTN người lao động phải bằng tổng khấu trừ bảo hiểm của kỳ lương.'); return null; }
      if (!costAccount) { message.error('Chọn tài khoản chi phí phù hợp với bộ phận lương đã đối chiếu.'); return null; }
      return { period: selectedMonth, employerInsurance: employerTotal, insuranceBreakdown: values, costAccount };
    }
    if (employerCharge.trim() === '' || !Number.isSafeInteger(Number(employerCharge)) || Number(employerCharge) < 0) {
      message.error('Nhập số tiền bảo hiểm doanh nghiệp đã đối chiếu.'); return null;
    }
    return { period: selectedMonth, employerInsurance: Number(employerCharge) };
  };

  const [disburseTarget, setDisburseTarget] = useState<PayrollRecord | null>(null);
  const [disburseRefInput, setDisburseRefInput] = useState('');
  const [disburseAmountInput, setDisburseAmountInput] = useState('');
  const [paymentAmounts, setPaymentAmounts] = useState<Record<string, string>>({});
  const [disbursingRow, setDisbursingRow] = useState(false);

  const getPayrollPaidAmount = (record: PayrollRecord) => Math.max(0, Math.round(Number((record as any).paidAmount || 0)));
  const getPayrollRemainingAmount = (record: PayrollRecord) => {
    const rawRem = (record as any).remainingAmount;
    if (rawRem !== undefined && rawRem !== null && Number.isFinite(Number(rawRem))) {
      return Math.max(0, Math.round(Number(rawRem)));
    }
    if (record.status === 'Đã chi trả') return 0;
    return Math.max(0, Math.round(Number(record.netSalary || 0) - getPayrollPaidAmount(record)));
  };

  const totalPeriodPit = periodData.reduce((sum, item) => sum + (Number(item.taxDeduction) || 0), 0);

  const payrollAccountingLines = ['TT99', 'TT133'].includes(accountingRegime) ? [
    { desc: 'Ghi nhận tiền lương phải trả', debit: `Nợ TK ${costAccount || '-'}`, credit: 'Có TK 334', amount: grossPayroll },
    ...([
      ['employerSocial', '3383', 'Trích bảo hiểm xã hội phần doanh nghiệp'],
      ['employerHealth', '3384', 'Trích bảo hiểm y tế phần doanh nghiệp'],
      ['employerUnemployment', unemploymentInsuranceAccount, 'Trích bảo hiểm thất nghiệp phần doanh nghiệp'],
    ] as const).map(([field, account, desc]) => ({ desc, debit: `Nợ TK ${costAccount || '-'}`, credit: `Có TK ${account}`, amount: Number(insuranceBreakdown[field]) || 0 })),
    ...([
      ['employeeSocial', '3383', 'Khấu trừ bảo hiểm xã hội người lao động'],
      ['employeeHealth', '3384', 'Khấu trừ bảo hiểm y tế người lao động'],
      ['employeeUnemployment', unemploymentInsuranceAccount, 'Khấu trừ bảo hiểm thất nghiệp người lao động'],
    ] as const).map(([field, account, desc]) => ({ desc, debit: 'Nợ TK 334', credit: `Có TK ${account}`, amount: Number(insuranceBreakdown[field]) || 0 })),
    { desc: 'Khấu trừ thuế TNCN người lao động', debit: 'Nợ TK 334', credit: 'Có TK 3335', amount: totalPeriodPit },
  ] : accountingRegime === 'TT132' ? [
    { desc: 'Ghi nhận tiền lương phải trả', debit: 'Nợ TK 91122', credit: 'Có TK 3311', amount: grossPayroll },
    { desc: 'Trích bảo hiểm phần doanh nghiệp', debit: 'Nợ TK 91122', credit: 'Có TK 3312', amount: Number(employerCharge) || 0 },
    { desc: 'Khấu trừ bảo hiểm người lao động', debit: 'Nợ TK 3311', credit: 'Có TK 3312', amount: employeeInsurance },
    { desc: 'Khấu trừ thuế TNCN', debit: 'Nợ TK 3311', credit: 'Có TK 33138', amount: periodData.reduce((sum, item) => sum + (Number(item.taxDeduction) || 0), 0) },
  ] : [
    { desc: 'Ghi nhận tiền lương phải trả', debit: 'Nợ TK 642', credit: 'Có TK 334', amount: grossPayroll },
    { desc: 'Trích bảo hiểm phần doanh nghiệp', debit: 'Nợ TK 642', credit: 'Có TK 338', amount: Number(employerCharge) || 0 },
    { desc: 'Khấu trừ bảo hiểm người lao động', debit: 'Nợ TK 334', credit: 'Có TK 338', amount: employeeInsurance },
  ];

  const exportPayrollReport = (report: 'payroll' | 'attendance' | 'insurance', fileName: string, successText: string) => {
    downloadFile(fileName, generateValidXlsxBlob(payrollReportRows(periodData, report, selectedMonth)));
    message.success(successText);
  };

  const getEmployeeBankAccount = (record: PayrollRecord) => {
    const empId = (record as any).employeeId;
    return dataService.getEmployeeBankAccounts()
      .filter((account: any) => (
        (empId ? account?.employeeId === empId : false) || account?.employeeCode === record.employeeCode
      ) && (account?.status === 'Đã duyệt' || account?.status === 'verified') && account?.accountNumber)
      .sort((a: any, b: any) => Number(Boolean(b?.isPrimary)) - Number(Boolean(a?.isPrimary)))[0];
  };

  const exportBankPaymentFile = async () => {
    try {
      const accounts = await dataService.refreshGenericData('employee_bank_accounts');
      const result = payrollBankRows(periodData, accounts, selectedMonth);
      if (result.rows.length === 2) {
        message.warning('Chưa có nhân viên nào vừa có lương chưa chi trả vừa có tài khoản ngân hàng đã duyệt.');
        return;
      }
      downloadFile(`lenh_chi_luong_${selectedMonth.replace('/', '-')}.xlsx`, generateValidXlsxBlob(result.rows));
      message.success(`Đã xuất ${result.rows.length - 2} lệnh chuyển khoản. Bỏ qua ${result.skipped} nhân viên chưa có tài khoản nhận lương đã duyệt.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không tải được danh sách tài khoản nhận lương.');
    }
  };

  const postPayrollToLedger = async () => {
    const request = prepareLedgerRequest();
    if (!request) return;
    setPostingLedger(true);
    try {
      const preview = (await payrollLedgerApi.preview(request)).data;
      Modal.confirm({
        title: `Ghi sổ các bút toán lương kỳ ${preview.period}?`,
        content: <div><div>{preview.employeeCount} phiếu lương</div>{preview.lines.map((line) => <div key={line.description}>{line.description}: Nợ {line.debitAccount}, Có {line.creditAccount}, {(Number(line.amount) || 0).toLocaleString('vi-VN')} ₫</div>)}</div>,
        okText: 'Ghi sổ', cancelText: 'Hủy',
        onOk: async () => {
          try {
            const saved = await payrollLedgerApi.post({ ...request, fingerprint: preview.fingerprint });
            await dataService.refreshGenericData('finance_general_ledger').catch(() => {
              message.warning('Đã ghi bút toán lương nhưng chưa tải lại được Sổ Cái.');
            });
            setPostedPeriods((periods) => Array.from(new Set([...periods, preview.period])));
            message.success(`Đã ghi ${saved.data.lines.length} bút toán lương kỳ ${preview.period} vào Sổ Cái.`);
          } catch (error: any) {
            message.error(error?.response?.data?.message || 'Không thể ghi bút toán lương vào Sổ Cái.');
            throw error;
          }
        },
      });
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không thể xem trước bút toán lương.'); }
    finally { setPostingLedger(false); }
  };

  const adjustPayrollLedger = async () => {
    const request = prepareLedgerRequest();
    if (!request) return;
    setPostingLedger(true);
    try {
      const preview = (await payrollLedgerApi.previewAdjustment(request)).data;
      Modal.confirm({
        title: `Ghi điều chỉnh lương kỳ ${preview.period}?`,
        content: <div><div>{preview.employeeCount} phiếu lương hiện tại</div>{preview.lines.map((line) => <div key={line.description}>{line.description}: Nợ {line.debitAccount}, Có {line.creditAccount}, {(Number(line.amount) || 0).toLocaleString('vi-VN')} ₫</div>)}</div>,
        okText: 'Ghi điều chỉnh', cancelText: 'Hủy',
        onOk: async () => {
          try {
            const saved = await payrollLedgerApi.postAdjustment({ ...request, fingerprint: preview.fingerprint });
            await dataService.refreshGenericData('finance_general_ledger').catch(() => {
              message.warning('Đã ghi điều chỉnh lương nhưng chưa tải lại được Sổ Cái.');
            });
            message.success(`Đã ghi ${saved.data.lines.length} bút toán điều chỉnh kỳ ${preview.period}.`);
          } catch (error: any) {
            message.error(error?.response?.data?.message || 'Không thể ghi điều chỉnh lương.');
            throw error;
          }
        },
      });
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không thể xem trước điều chỉnh lương.'); }
    finally { setPostingLedger(false); }
  };

  const executePayOut = async (record: PayrollRecord, accountId: string, settlementReference: string, amount?: number) => {
    const remaining = getPayrollRemainingAmount(record);
    const payAmount = amount !== undefined && Number.isFinite(amount) ? Math.round(amount) : remaining;
    if (!Number.isSafeInteger(payAmount) || payAmount <= 0) {
      throw new Error('Số tiền chi đợt này phải là số nguyên dương.');
    }
    if (payAmount > remaining) {
      throw new Error(`Số tiền chi (${payAmount.toLocaleString('vi-VN')} ₫) vượt số còn phải trả (${remaining.toLocaleString('vi-VN')} ₫).`);
    }
    const res = await payrollLedgerApi.disburse(record.key, { sourceAccountId: accountId, paymentDate, settlementReference, amount: payAmount });
    const updatedStatus = String((res.data?.payroll as any)?.status || '');
    const refreshed = await dataService.refreshGenericData('payroll');
    setData(refreshed as PayrollRecord[]);
    setPaymentRows((rows) => {
      if (updatedStatus === 'Đã chi trả') return rows.filter((row) => row.key !== record.key);
      const updated = (refreshed as PayrollRecord[]).find((row) => row.key === record.key);
      return updated ? rows.map((row) => (row.key === record.key ? updated : row)) : rows;
    });
    setPaymentReferences((references) => { const next = { ...references }; delete next[record.key]; return next; });
    setPaymentAmounts((amounts) => { const next = { ...amounts }; delete next[record.key]; return next; });
    await dataService.refreshGenericData('finance_general_ledger').catch(() => {
      message.warning('Đã chi lương nhưng chưa tải lại được Sổ Cái.');
    });
    const accounts = (await financePaymentAccountsApi.getAccounts()).data.accounts;
    setPaymentAccounts(accounts);
    message.success(`Đã lập phiếu chi ${payAmount.toLocaleString('vi-VN')} ₫ và ghi Sổ Cái cho ${record.employeeName}.`);
  };

  const handlePayOut = (record: PayrollRecord) => {
    const remaining = getPayrollRemainingAmount(record);
    if (remaining <= 0) { message.info('Phiếu lương này đã chi trả đủ.'); return; }
    const source = availablePaymentAccounts.find((account) => account.key === paymentAccountId);
    if (isDisburse && !source) { message.error('Chọn lại tài khoản đúng phương thức thanh toán.'); return; }
    const settlementReference = (paymentReferences[record.key] || '').trim();
    const rawRowAmount = (paymentAmounts[record.key] || '').trim();
    const rowAmount = rawRowAmount ? Number(rawRowAmount) : remaining;
    if (!isDisburse || !source || settlementReference.length < 3) {
      if (!source) setPaymentAccountId('');
      const trancheIndex = Array.isArray((record as any).disbursements) ? (record as any).disbursements.length + 1 : 1;
      setDisburseRefInput(settlementReference || `CL-${record.employeeCode}-${selectedMonth.replace('/', '')}-D${trancheIndex}`);
      setDisburseAmountInput(String(remaining));
      setDisburseTarget(record);
      return;
    }
    if (!paymentDate) { message.error('Chọn ngày chi lương.'); return; }
    if (!Number.isSafeInteger(rowAmount) || rowAmount <= 0 || rowAmount > remaining) {
      message.error(`Nhập số tiền chi hợp lệ (tối đa ${remaining.toLocaleString('vi-VN')} ₫).`);
      return;
    }
    if (source.balance < rowAmount) { message.error(`Số dư ${source.name} không đủ chi lương.`); return; }
    Modal.confirm({
      title: `Ghi nhận đã chi lương cho ${record.employeeName}?`,
      content: `Xác nhận chỉ sau khi đã thực hiện giao dịch ${rowAmount.toLocaleString('vi-VN')} ₫ từ ${source.name}. Hệ thống sẽ lập phiếu chi, cập nhật số dư và ghi bút toán Nợ TK 334, Có ${source.source === 'petty' ? 'TK 111' : 'TK 112'} theo mã ${settlementReference}.`,
      okText: 'Đã thực hiện giao dịch',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          await executePayOut(record, source.key, settlementReference, rowAmount);
        } catch (error: any) {
          message.error(error?.response?.data?.message || error?.message || 'Không thể ghi nhận nghiệp vụ chi lương.');
          throw error;
        }
      },
    });
  };

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="payroll" /></div>
      {!embeddedPage && !isAttendance && (
        <div style={{ marginBottom: 12 }}>
          <Segmented
            value={isAccounting ? 'accounting' : isDisburse ? 'disburse' : isInsurance ? 'insurance' : 'calculate'}
            onChange={(val: string) => navigate(`/admin/finance/payroll/${val}`)}
            options={[
              { value: 'calculate', label: 'Bảng lương' },
              { value: 'accounting', label: 'Hạch toán lương' },
              { value: 'disburse', label: 'Chi lương' },
              { value: 'insurance', label: 'Chi bảo hiểm' },
            ]}
          />
        </div>
      )}
      {!isAttendance && periodData.length>0 && <section style={{marginBottom:12}}>
        Chờ duyệt {review.waiting} - Chưa chi {review.pending} phiếu - Thực lĩnh chưa chi {review.outstanding===null?'cần kiểm tra':review.outstanding.toLocaleString('vi-VN')+' ₫'}
        {review.issues.length>0 && <details><summary>Kiểm tra {review.issues.length} phiếu lương</summary>
          {review.issues.map(({row,reason})=><div key={row.key}>{row.employeeCode} - {row.employeeName} - {reason}</div>)}
        </details>}
      </section>}
      {isInsurance && cashBlocked && <div role="alert">{!payrollReady?'Chưa tải đủ bảng lương.':!cashReady?'Chưa tải đủ phiếu chi.':'Kiểm tra kỳ và phân bổ phiếu '+problems.join(', ')}
        <Button disabled={loadingPaymentAccounts} onClick={()=>{reloadCash(n=>n+1);void dataService.refreshGenericData('payroll').then(()=>setPayrollReady(true)).catch(()=>setPayrollReady(false));}}>Tải lại</Button></div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        {!isAttendance && !isInsurance && !isDisburse && !isAccounting && <Button onClick={() => { setSheetOrgUnitsPage(1); setSheetDialog(true); }}>Thêm bảng lương</Button>}
        {!isAttendance && !isInsurance && !isDisburse && !isAccounting && <Button type="primary" onClick={() => { setCalcResult(null); setCalcOpen(true); }}>Tính lương tự động</Button>}
        <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Kỳ lương:</span>
        <Select value={selectedMonth} onChange={(month) => { setSelectedMonth(month); setEmployerCharge(''); setInsuranceBreakdown({ employerSocial: '', employerHealth: '', employerUnemployment: '', employeeSocial: '', employeeHealth: '', employeeUnemployment: '' }); setInsuranceLoaded(false); setInsuranceAllocations({ '3383': '', '3384': '', '3385': '', '3386': '' }); setInsurancePaymentReference(''); }} options={availableMonths} style={{ width: 160 }} />
      </div>
      {legalParams && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', fontSize: 12.5, color: 'var(--text-muted, #475569)', marginBottom: 12, padding: '8px 12px', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, background: 'var(--bg-surface, #FFFFFF)' }}>
          <span>Căn cứ kỳ {legalParams.period} (Vùng {legalParams.region}):</span>
          <span>Lương tối thiểu vùng: {Number(legalParams.regionalMinimumWage || 0).toLocaleString('vi-VN')} ₫</span>
          <span>Trần BHXH/BHYT: {Number(legalParams.socialHealthCap || 0).toLocaleString('vi-VN')} ₫</span>
          <span>Trần BHTN: {Number(legalParams.unemploymentCap || 0).toLocaleString('vi-VN')} ₫</span>
          <span>Giảm trừ bản thân: {Number(legalParams.pit?.personalDeduction || 0).toLocaleString('vi-VN')} ₫</span>
          <span>KPCĐ 2% doanh nghiệp tách riêng, không trừ lương người lao động</span>
        </div>
      )}
      <Modal title="Thêm bảng lương" open={sheetDialog} onCancel={() => setSheetDialog(false)} onOk={async () => {
        if (!sheetName.trim() || selectedUnits.length === 0) { message.error('Nhập tên bảng lương và chọn ít nhất một đơn vị.'); return; }
        if (!sheetStartDate || !sheetEndDate || sheetEndDate < sheetStartDate) { message.error('Chọn khoảng ngày hợp lệ cho bảng lương.'); return; }
        try {
          await dataService.createGenericRecord('finance_payroll_sheets', { key: crypto.randomUUID(), name: sheetName.trim(), type: sheetType, month: selectedMonth.slice(0, 2), year: selectedMonth.slice(3), startDate: sheetStartDate, endDate: sheetEndDate, unitKeys: selectedUnits, basedOnOther: sheetBase, status: 'Nháp' });
          setSheetDialog(false); setSheetName(''); message.success('Đã tạo bảng lương.');
        } catch (error: any) {
          message.error(error?.response?.data?.message || error?.message || 'Không tạo được bảng lương.');
        }
      }} okText="Lưu" width={760}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label>Loại bảng lương<Select value={sheetType} onChange={setSheetType} options={['Lương cố định (không dựa trên bảng chấm công)', 'Lương thời gian theo buổi', 'Lương thời gian theo giờ', 'Lương tạm ứng'].map((value) => ({ value, label: value }))} /></label>
          <label>Tháng<Input type="number" min={1} max={12} value={selectedMonth.slice(0, 2)} onChange={(e: any) => setSelectedMonth(`${String(e.target.value).padStart(2, '0')}/${selectedMonth.slice(3)}`)} /></label>
          <label>Năm<Input type="number" value={selectedMonth.slice(3)} onChange={(e: any) => setSelectedMonth(`${selectedMonth.slice(0, 2)}/${e.target.value}`)} /></label>
          <label>Từ ngày<Input type="date" value={sheetStartDate} onChange={(e: any) => setSheetStartDate(e.target.value)} /></label>
          <label>Đến ngày<Input type="date" value={sheetEndDate} onChange={(e: any) => setSheetEndDate(e.target.value)} /></label>
          <label style={{ gridColumn: '1 / -1' }}>Tên bảng lương<Input value={sheetName} onChange={(e: any) => setSheetName(e.target.value)} /></label>
          <label style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={sheetBase} onChange={(e) => setSheetBase(e.target.checked)} /> Tạo bảng lương dựa trên bảng lương khác</label>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '14px 0 6px' }}>
          <span>Đơn vị áp dụng</span>
          <div style={{ display: 'flex', gap: 6 }}>
            {selectedUnits.length > 0 && <Button onClick={() => setSelectedUnits([])}>Bỏ chọn</Button>}
            <Button onClick={() => setSelectedUnits((prev) => Array.from(new Set([...prev, ...sheetOrgUnits.map((unit) => String(unit.key))]))) }>Chọn trang này</Button>
          </div>
        </div>
        <KTable
          dataSource={sheetOrgUnits}
          loading={sheetOrgUnitsLoading}
          rowKey="key"
          disableCache
          columns={[
            {
              title: '',
              key: 'select',
              width: 44,
              render: (_: unknown, unit: any) => {
                const unitKey = String(unit.key);
                return (
                  <input
                    type="checkbox"
                    checked={selectedUnits.includes(unitKey)}
                    onChange={(e) => setSelectedUnits((values) => e.target.checked ? (values.includes(unitKey) ? values : [...values, unitKey]) : values.filter((value) => value !== unitKey))}
                  />
                );
              },
            },
            { title: 'Mã đơn vị', dataIndex: 'code', key: 'code', width: 140 },
            { title: 'Tên đơn vị', dataIndex: 'name', key: 'name' },
            { title: 'Cấp tổ chức', key: 'level', width: 180, render: (_: unknown, unit: any) => (unit.manager ? 'Phòng ban' : 'Tổng công ty/Công ty') },
          ]}
          pagination={{
            current: sheetOrgUnitsPage,
            pageSize: sheetOrgUnitsPageSize,
            total: sheetOrgUnitsTotal,
            showSizeChanger: true,
            onChange: (page: number, pageSize: number) => {
              setSheetOrgUnitsPage(page);
              setSheetOrgUnitsPageSize(pageSize);
            },
          }}
        />
        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 6 }}>Tổng số: {sheetOrgUnitsTotal} bản ghi - Đã chọn: {selectedUnits.length}</div>
      </Modal>
      <Modal title="Tính lương tự động" open={calcOpen} onCancel={() => !calcSaving && setCalcOpen(false)} onOk={saveCalculation} okText="Tạo phiếu lương" cancelText="Hủy" confirmLoading={calcSaving} okButtonProps={{ disabled: calcNewRows.length === 0 || isPeriodImmutable || (calcBasis === 'attendance' && !activeSnapshot) }} width="min(1100px, 95vw)">
        {isPeriodImmutable && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            message={`Kỳ lương ${selectedMonth} đã chốt. Cần sửa hãy tạo Bản điều chỉnh sau chốt.`}
          />
        )}
        {calcBasis === 'attendance' && missingLockedEmployees.length > 0 && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            message={`${missingLockedEmployees.length} nhân sự chưa khóa bảng công kỳ ${calcPeriod}`}
            description={`${missingLockedEmployees.slice(0, 6).map((emp) => `${emp.name || emp.fullName} (${emp.employeeCode || emp.code})`).join(', ')}${missingLockedEmployees.length > 6 ? ` và ${missingLockedEmployees.length - 6} người khác` : ''}`}
          />
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 14 }}>
          <span>Kỳ lương {selectedMonth}</span>
          <span>Vùng lương tối thiểu</span>
          <Select value={calcRegion} onChange={setCalcRegion} style={{ width: 140 }} options={['I', 'II', 'III', 'IV'].map((region) => ({ value: region, label: `Vùng ${region}` }))} />
          <span>Cách tính lương</span>
          <Select value={calcBasis} onChange={(value: 'fixed' | 'attendance') => { setCalcBasis(value); setCalcResult(null); }} style={{ width: 300 }} options={[{ value: 'attendance', label: 'Theo ngày công thực tế, bảng công đã khóa' }, { value: 'fixed', label: 'Lương cố định cả tháng' }]} />
          {calcBasis === 'attendance' && (
            <Select
              value={selectedSnapshotId || undefined}
              onChange={setSelectedSnapshotId}
              style={{ width: 280 }}
              placeholder={periodSnapshots.length > 0 ? 'Chọn phiên bản bản chụp bảng công' : 'Chưa có bản chụp bảng công đã chốt'}
              options={periodSnapshots.map((snap: any) => ({
                value: String(snap.key || snap.id),
                label: `${snap.snapshotVersionLabel || 'v1'} - ${snap.name} (${snap.lockedEmployeeCount ?? snap.snapshotRows?.length ?? 0} NV)`,
              }))}
            />
          )}
          <Button type="primary" loading={calcLoading} onClick={runCalculation}>Tính lương</Button>
        </div>
        {calcResult && <>
          {calcResult.timesheetSnapshot && (
            <Alert
              type={calcResult.timesheetSnapshot.canFinalize ? 'info' : 'warning'}
              showIcon
              style={{ marginBottom: 12 }}
              message={`Xác minh bản chụp bảng công máy chủ: ${calcResult.timesheetSnapshot.snapshotVersionId || calcPeriod}`}
              description={`Đã khóa công: ${calcResult.timesheetSnapshot.lockedCount}/${calcResult.timesheetSnapshot.totalSummaryRows} bản ghi${calcResult.timesheetSnapshot.unlockedCount > 0 ? ` - Chưa khóa: ${calcResult.timesheetSnapshot.unlockedCount}` : ''}${calcResult.timesheetSnapshot.missingActiveEmployees.length > 0 ? ` - Thiếu bảng công: ${calcResult.timesheetSnapshot.missingActiveEmployees.length} nhân sự hoạt động` : ''}.${calcResult.timesheetSnapshot.periodLocked ? ' Kỳ lương đã khóa trên Sổ Cái.' : ''}`}
            />
          )}
          <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13, marginBottom: 14 }}>
            Giảm trừ bản thân {(Number(calcResult.parameters.personalDeduction) || 0).toLocaleString('vi-VN')} ₫, mỗi người phụ thuộc {(Number(calcResult.parameters.dependentDeduction) || 0).toLocaleString('vi-VN')} ₫. Trần đóng BHXH và BHYT {(Number(calcResult.parameters.socialHealthCap) || 0).toLocaleString('vi-VN')} ₫, trần đóng BHTN {(Number(calcResult.parameters.unemploymentCap) || 0).toLocaleString('vi-VN')} ₫. Doanh nghiệp đóng bảo hiểm {(Number(calcResult.rows.reduce((sum, row) => sum + row.employerInsurance.total, 0)) || 0).toLocaleString('vi-VN')} ₫.
          </div>
          <KTable
            dataSource={calcResult.rows.map((row) => ({ ...row, key: row.employeeCode }))}
            pagination={{ pageSize: 10, showSizeChanger: true }}
            disableCache
            columns={[
              { title: 'Mã', dataIndex: 'employeeCode', key: 'employeeCode' },
              { title: 'Họ tên', dataIndex: 'employeeName', key: 'employeeName' },
              { title: 'Đơn vị', dataIndex: 'department', key: 'department' },
              ...(calcResult.basis === 'attendance' ? [
                { title: 'Ngày công', key: 'workdays', render: (_: unknown, row: any) => `${row.workdays?.payDays ?? 0} / ${row.workdays?.standardDays ?? 0}` },
                { title: 'Lương theo ngày công', dataIndex: 'baseSalary', key: 'baseSalary', render: (v: number) => `${(Number(v) || 0).toLocaleString('vi-VN')} ₫` },
                {
                  title: 'Làm thêm giờ', dataIndex: 'overtimePay', key: 'overtimePay',
                  render: (v: number, row: any) => {
                    const parts = [['ngày lễ', row.overtime?.holidayPay], ['làm đêm', row.overtime?.nightPay], ['OT đêm', row.overtime?.nightOvertimePay]]
                      .filter(([, amount]) => Number(amount) > 0).map(([label, amount]) => `${label} ${Number(amount).toLocaleString('vi-VN')} ₫`);
                    return (
                      <div>
                        <div>{(v || 0).toLocaleString('vi-VN')} ₫</div>
                        {parts.length > 0 && <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>Gồm {parts.join(', ')}</div>}
                      </div>
                    );
                  },
                },
              ] : []),
              { title: 'Tổng thu nhập', dataIndex: 'gross', key: 'gross', render: (v: number) => `${(Number(v) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Phụ thuộc', dataIndex: 'dependents', key: 'dependents' },
              { title: 'Bảo hiểm', dataIndex: 'insuranceDeduction', key: 'insuranceDeduction', render: (v: number) => `${(Number(v) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Thuế TNCN', dataIndex: 'taxDeduction', key: 'taxDeduction', render: (v: number) => `${(Number(v) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Thực lĩnh', dataIndex: 'netSalary', key: 'netSalary', render: (v: number) => `${(Number(v) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Trạng thái', key: 'state', render: (_: unknown, row: any) => existingCodes.has(row.employeeCode.toLowerCase()) ? <Tag>Đã có phiếu</Tag> : <Tag color="success">Sẽ tạo mới</Tag> },
            ]}
          />
          {calcResult.rows.some((row) => row.warnings.length > 0) && <div style={{ color: '#B45309', fontSize: 13, marginTop: 14 }}>
            {calcResult.rows.filter((row) => row.warnings.length > 0).map((row) => <div key={row.employeeCode}>{row.employeeCode}: {row.warnings.join(' ')}</div>)}
          </div>}
          {calcResult.skipped.length > 0 && <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13, marginTop: 14 }}>
            Bỏ qua {calcResult.skipped.length} nhân viên: {calcResult.skipped.map((item) => `${item.employeeCode} (${item.reason})`).join('; ')}
          </div>}
          <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 12.5, marginTop: 14 }}>Căn cứ: {calcResult.parameters.legalBasis.join('; ')}. {calcResult.basis === 'attendance' ? 'Lương cơ bản nhân theo ngày hưởng lương trên ngày công chuẩn của bảng công đã khóa; bảo hiểm vẫn tính theo lương cơ bản trong hồ sơ nhân sự.' : 'Lương tính theo lương cơ bản trong hồ sơ nhân sự, chưa nhân theo ngày công.'}</div>
        </>}
      </Modal>
      {postedPeriodsLoadError && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={postedPeriodsLoadError}
          action={<Button onClick={() => void reloadPostedPeriods()}>Tải lại</Button>}
        />
      )}
      {/* KPI Cards */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <HelpGuideButton guideKey="payroll" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng quỹ lương thực lĩnh kỳ {selectedMonth}</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {(Number(totalPayroll) || 0).toLocaleString('vi-VN')} ₫
          </div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng số nhân sự nhận lương</div>
          <div style={{ fontSize: 22, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
            {periodData.length} nhân viên
          </div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tiến độ giải ngân lương</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>
            {periodData.filter((d) => d.status === 'Đã chi trả').length}/{periodData.length} đã nhận lương
          </div>
        </div>
      </div>

      {/* VIEW: ATTENDANCE (Dữ liệu chấm công tính lương) */}
      {isAttendance && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Tổng hợp dữ liệu chấm công và ngày công thực tế kỳ {selectedMonth}</h3>
            <Button icon={<DownloadOutlined />} onClick={() => exportPayrollReport('attendance', `tong_hop_ngay_cong_${selectedMonth.replace('/', '-')}.xlsx`, 'Đã tải bảng ngày công thực tế từ hồ sơ lương.')}>
              Xuất Bảng Công
            </Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              dataSource={periodData}
              columns={[
                { title: 'Mã NV', dataIndex: 'employeeCode', key: 'employeeCode', render: (c: string) => <span>{c}</span> },
                { title: 'Họ và tên', dataIndex: 'employeeName', key: 'employeeName', render: (n: string, r: any) => <div><div>{n}</div><div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{r.department}</div></div> },
                { title: 'Công làm thực tế', dataIndex: 'workDays', key: 'workDays', render: (d: number) => (d > 0 ? <Tag color="success">{d} ngày</Tag> : <Tag>Chưa liên kết chấm công</Tag>) },
              ]}
            />
          </div>
        </div>
      )}

      {/* VIEW: INSURANCE (Khấu trừ BHXH, BHYT, BHTN) */}
      {isInsurance && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'end', gap: 12, flexWrap: 'wrap' }}>
            <label>Phương thức thanh toán<Select value={paymentMethod} onChange={changePaymentMethod} options={['Tiền mặt', 'Tiền gửi'].map((value) => ({ value, label: value }))} /></label>
            <label style={{ minWidth: 280 }}>Tài khoản chi<Select value={paymentAccountId || undefined} disabled={loadingPaymentAccounts} onChange={setPaymentAccountId} options={availablePaymentAccounts.map((account) => ({ value: account.key, label: `${account.name} - Số dư ${(Number(account.balance) || 0).toLocaleString('vi-VN')} ₫` }))} placeholder={loadingPaymentAccounts ? 'Đang tải tài khoản...' : 'Chọn tài khoản chi'} /></label>
            <label>Ngày nộp bảo hiểm<Input type="date" value={paymentDate} onChange={(e: any) => setPaymentDate(e.target.value)} /></label>
            <Button type="primary" onClick={loadInsuranceDue}>Lấy nghĩa vụ đã đối chiếu</Button>
          </div>
          <div style={{ color: 'var(--text-muted, #64748B)' }}>{['TT99', 'TT133'].includes(accountingRegime) ? 'Số phải nộp lấy từ chi tiết trích của từng phiếu lương. Đối chiếu chứng từ trước khi ghi chi.' : 'Thanh toán bảo hiểm hiện yêu cầu doanh nghiệp dùng danh mục tài khoản TT99 hoặc TT133 đã xác minh.'}</div>
          {insuranceLoaded && <div className="transparent-table-card"><KTable dataSource={insuranceDueRows.map((row) => ({ ...row, paid: insurancePaidAmount(row.code), remaining: Math.max(0, row.due - insurancePaidAmount(row.code)) }))}
            columns={[{ title: 'Khoản phải nộp', dataIndex: 'name', key: 'name' }, { title: 'Tài khoản', dataIndex: 'code', key: 'code' },
              { title: 'Nghĩa vụ đã đối chiếu', dataIndex: 'due', key: 'due', render: (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Đã nộp', dataIndex: 'paid', key: 'paid', render: (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Còn phải nộp', dataIndex: 'remaining', key: 'remaining', render: (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Nộp lần này', key: 'pay', render: (_: any, row: any) => <Input type="number" min={0} step={1} value={insuranceAllocations[row.code as keyof typeof insuranceAllocations]} onChange={(event: any) => setInsuranceAllocations((current) => ({ ...current, [row.code]: event.target.value }))} /> }]}
          /><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', padding: '10px 12px', gap: 12, flexWrap: 'wrap' }}>
            <label>Mã chứng từ hoặc mã giao dịch<Input value={insurancePaymentReference} onChange={(event: any) => setInsurancePaymentReference(event.target.value)} placeholder="Mã giao dịch đã thanh toán" /></label>
            <Button type="primary" disabled={!paymentAccountId} onClick={() => setInsuranceDialog(true)}>Lập phiếu chi bảo hiểm</Button>
          </div></div>}
          <Modal title="Xác nhận phiếu chi bảo hiểm" open={insuranceDialog} onCancel={() => setInsuranceDialog(false)} onOk={submitInsurancePayment} confirmLoading={submittingInsurance}
            okText="Ghi phiếu chi" cancelText="Hủy" width={460}>
            <div>Phương thức thanh toán: {paymentMethod}</div><div>Ngày nộp: {paymentDate}</div>
            <div>Số tiền: {(Number(insuranceDueRows.reduce((sum, row) => sum + (Number(insuranceAllocations[row.code as keyof typeof insuranceAllocations]) || 0), 0)) || 0).toLocaleString('vi-VN')} ₫</div>
            <div>Mã chứng từ: {insurancePaymentReference || '-'}</div>
            <div style={{ marginTop: 10, color: 'var(--text-muted, #64748B)' }}>Hệ thống ghi nhận phiếu chi đã thanh toán và tạo bút toán Sổ Cái theo tài khoản nguồn đã chọn.</div>
          </Modal>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
            <div style={{ background: 'var(--color-accent-soft, #E0F2F1)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12.5, color: '#009688' }}>Doanh nghiệp đóng theo bảng kê đã đối chiếu</div>
              <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{(Number((insuranceBreakdownValues.employerSocial + insuranceBreakdownValues.employerHealth + insuranceBreakdownValues.employerUnemployment)) || 0).toLocaleString('vi-VN')} ₫</div>
            </div>
            <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12.5, color: '#92400E' }}>Người lao động bị khấu trừ</div>
              <div style={{ fontSize: 20, color: '#D97706', marginTop: 4 }}>{(Number(employeeInsurance) || 0).toLocaleString('vi-VN')} ₫</div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Danh sách trích nộp bảo hiểm bắt buộc tháng {selectedMonth}</h3>
            <Button icon={<DownloadOutlined />} onClick={() => exportPayrollReport('insurance', `du_lieu_bao_hiem_${selectedMonth.replace('/', '-')}.xlsx`, 'Đã tải bảng dữ liệu bảo hiểm theo hồ sơ lương.')}>
              Xuất dữ liệu bảo hiểm
            </Button>
          </div>

          <div className="transparent-table-card">
            <KTable
              dataSource={periodData}
              columns={[
                { title: 'Mã NV và họ tên', key: 'name', render: (_: any, r: PayrollRecord) => <div><div>{r.employeeName}</div><div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{r.employeeCode} - {r.department}</div></div> },
                { title: 'Lương đóng BH', dataIndex: 'baseSalary', key: 'baseSalary', render: (v: number) => `${(Number(v) || 0).toLocaleString('vi-VN')} ₫` },
                { title: 'Khấu trừ bảo hiểm theo bảng lương', dataIndex: 'insuranceDeduction', key: 'insuranceDeduction', render: (v: number) => `-${(Number(v) || 0).toLocaleString('vi-VN')} ₫` },
              ]}
            />
          </div>
        </div>
      )}

      {/* VIEW: DISBURSE (Lệnh chi trả lương & Chuyển khoản ngân hàng) */}
      {isDisburse && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'end', gap: 12, flexWrap: 'wrap' }}>
            <label>Phương thức thanh toán<Select value={paymentMethod} onChange={changePaymentMethod} options={['Tiền mặt', 'Tiền gửi'].map((value) => ({ value, label: value }))} /></label>
            <label style={{ minWidth: 280 }}>Tài khoản chi<Select value={paymentAccountId || undefined} disabled={loadingPaymentAccounts} onChange={setPaymentAccountId}
              options={availablePaymentAccounts.map((account) => ({ value: account.key, label: `${account.name} - Số dư ${(Number(account.balance) || 0).toLocaleString('vi-VN')} ₫` }))}
              placeholder={loadingPaymentAccounts ? 'Đang tải tài khoản...' : 'Chọn tài khoản chi'} /></label>
            <label>Ngày trả lương<Input type="date" value={paymentDate} onChange={(e: any) => setPaymentDate(e.target.value)} /></label>
            <Button type="primary" onClick={() => setPaymentRows(periodData.filter((row) => getPayrollRemainingAmount(row) > 0 && row.status !== 'Đã chi trả'))}>Lấy dữ liệu</Button>
          </div>
          <div>Thông tin trả lương</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Lập lệnh chi trả lương tự động qua ngân hàng</h3>
              <p style={{ margin: '4px 0 0 0', fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
                Xuất danh sách lệnh chuyển khoản cho nhân viên có tài khoản nhận lương đã duyệt. Sau khi giao dịch hoàn tất, nhập mã giao dịch để ghi phiếu chi và Sổ Cái.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button icon={<DownloadOutlined />} onClick={exportBankPaymentFile}>
                Tải file lệnh chi
              </Button>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              dataSource={paymentRows}
              columns={[
                { title: 'Mã NV', dataIndex: 'employeeCode', key: 'employeeCode', render: (c: string) => <span>{c}</span> },
                { title: 'Tên nhân viên', dataIndex: 'employeeName', key: 'employeeName' },
                { title: 'Đơn vị', dataIndex: 'department', key: 'department' },
                { title: 'Số còn phải trả', key: 'remaining', render: (_: any, r: PayrollRecord) => `${getPayrollRemainingAmount(r).toLocaleString('vi-VN')} ₫` },
                { title: 'Số trả đợt này', key: 'payAmount', render: (_: any, r: PayrollRecord) => <Input type="number" min={1} max={getPayrollRemainingAmount(r)} value={paymentAmounts[r.key] ?? String(getPayrollRemainingAmount(r))} onChange={(event: any) => setPaymentAmounts((amounts) => ({ ...amounts, [r.key]: event.target.value }))} /> },
                { title: 'Số tài khoản', key: 'account', render: (_: any, r: PayrollRecord) => getEmployeeBankAccount(r)?.accountNumber || '-' },
                { title: 'Tên ngân hàng', key: 'bank', render: (_: any, r: PayrollRecord) => getEmployeeBankAccount(r)?.bankName || '-' },
                { title: 'Mã giao dịch hoặc số chứng từ', key: 'reference', render: (_: any, r: PayrollRecord) => <Input value={paymentReferences[r.key] || ''} onChange={(event: any) => setPaymentReferences((references) => ({ ...references, [r.key]: event.target.value }))} placeholder="Nhập mã giao dịch hoặc số phiếu chi" /> },
                {
                  title: 'Thao tác',
                  key: 'act',
                  render: (_: any, r: PayrollRecord) => {
                    const canPay = (r.status === 'Chưa chi trả' || r.status === 'Chi trả một phần') && getPayrollRemainingAmount(r) > 0;
                    return (
                      <Button type="primary" disabled={!canPay || !paymentAccountId || (paymentReferences[r.key] || '').trim().length < 3} onClick={() => handlePayOut(r)} style={canPay ? { backgroundColor: '#009688', borderColor: '#009688' } : {}}>
                        {canPay ? 'Ghi nhận chi' : 'Chờ duyệt'}
                      </Button>
                    );
                  },
                },
              ]}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 28, padding: '10px 12px' }}><span>Tổng</span><span>Số còn phải trả: {(Number(paymentRows.reduce((sum, row) => sum + getPayrollRemainingAmount(row), 0)) || 0).toLocaleString('vi-VN')} ₫</span><span>Số trả đợt này: {(Number(paymentRows.reduce((sum, row) => sum + (Number(paymentAmounts[row.key]) || getPayrollRemainingAmount(row)), 0)) || 0).toLocaleString('vi-VN')} ₫</span></div>
          </div>
        </div>
      )}

      {/* VIEW: ACCOUNTING (Hạch toán chi phí lương) */}
      {isAccounting && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 840 }}>
          <div style={{ display: 'flex', alignItems: 'end', gap: 8 }}><label style={{ flex: 1 }}>Chọn bảng lương<Select value={accountingSheetKey} onChange={setAccountingSheetKey} options={payrollSheets.map((sheet: any) => ({ value: sheet.key, label: sheet.name }))} placeholder="Bảng lương" /></label><Button onClick={() => { const sheet = payrollSheets.find((item: any) => item.key === accountingSheetKey); if (!sheet) { message.error('Chọn bảng lương trước.'); return; } setSelectedMonth(`${sheet.month}/${sheet.year}`); }}>Đồng ý</Button></div>
          <Card title={`Bút Toán Hạch Toán Kế Toán Lương Tháng ${selectedMonth}`} style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
              {payrollAccountingLines.filter((line) => line.amount > 0).map((bt, idx, arr) => (
                <div key={`${bt.desc}-${bt.debit}-${bt.credit}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: idx < arr.length - 1 ? '1px solid var(--border-color, #E2E8F0)' : 'none' }}>
                  <div>
                    <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{bt.desc}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>{bt.debit} / {bt.credit}</div>
                  </div>
                  <span style={{ color: '#009688', fontSize: 14 }}>{(Number(bt.amount) || 0).toLocaleString('vi-VN')} ₫</span>
                </div>
              ))}
            </div>
            {['TT99', 'TT133'].includes(accountingRegime) ? (
              <div style={{ marginBottom: 14 }}>
                <div style={{ marginBottom: 8, color: 'var(--text-muted, #64748B)' }}>Nhập số liệu đã đối chiếu với bảng lương và bảng kê bảo hiểm. Phần mềm không tự suy tính tỷ lệ đóng.</div>
                {payrollCostAccounts.length ? (
                  <label style={{ display: 'block', marginBottom: 10 }}>Tài khoản chi phí lương
                    <Select value={costAccount || undefined} onChange={setCostAccount} options={payrollCostAccounts.map((account) => ({ value: account.code, label: `${account.code} - ${account.name}` }))} placeholder="Chọn tài khoản chi tiết theo bộ phận" />
                  </label>
                ) : <div style={{ marginBottom: 10, color: '#B45309' }}>Chưa có tài khoản chi phí TT99. Hãy nạp mẫu tại Tổng hợp / Hệ thống tài khoản.</div>}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
                  {([
                    ['employerSocial', 'Doanh nghiệp đóng BHXH'], ['employerHealth', 'Doanh nghiệp đóng BHYT'], ['employerUnemployment', 'Doanh nghiệp đóng BHTN'],
                    ['employeeSocial', 'Người lao động đóng BHXH'], ['employeeHealth', 'Người lao động đóng BHYT'], ['employeeUnemployment', 'Người lao động đóng BHTN'],
                  ] as const).map(([field, label]) => (
                    <label key={field}>{label}
                      <Input type="number" min={0} step={1} value={insuranceBreakdown[field]} onChange={(event) => setInsuranceBreakdown((current) => ({ ...current, [field]: event.target.value }))} placeholder="Số tiền đã đối chiếu" />
                    </label>
                  ))}
                </div>
              </div>
            ) : (
              <label style={{ display: 'block', marginBottom: 14 }}>Bảo hiểm doanh nghiệp đã đối chiếu
                <Input type="number" min={0} value={employerCharge} onChange={(event) => setEmployerCharge(event.target.value)} placeholder="Nhập số tiền" />
              </label>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button icon={<AuditOutlined />} loading={postingLedger} disabled={!normalizePayrollMonth(selectedMonth)} onClick={adjustPayrollLedger}>Điều chỉnh bút toán</Button>
              <Button type="primary" icon={<AuditOutlined />} loading={postingLedger} disabled={periodData.length === 0 || !normalizePayrollMonth(selectedMonth)} onClick={postPayrollToLedger} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                Hạch toán ghi Sổ Cái
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* VIEW: DEFAULT (Bảng tính lương tháng) */}
      {!isAttendance && !isInsurance && !isDisburse && !isAccounting && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Thanh đối soát Bảng công - Chốt kỳ lương bất biến */}
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
                <LockOutlined style={{ color: isPeriodImmutable ? '#16A34A' : '#009688' }} />
                <span style={{ color: 'var(--text-primary, #0F172A)' }}>Liên kết bảng công kỳ {calcPeriod}:</span>
                {activeSnapshot ? (
                  <Tag color="cyan">
                    Bản chụp {activeSnapshot.snapshotVersionLabel || `v${activeSnapshot.snapshotVersion || 1}`} - {activeSnapshot.lockedEmployeeCount ?? activeSnapshot.snapshotRows?.length ?? 0} NV
                  </Tag>
                ) : (
                  <Tag color="warning">Chưa chốt bản chụp bảng công</Tag>
                )}
                <Tag color={missingLockedEmployees.length === 0 && activeEmployees.length > 0 ? 'success' : 'warning'}>
                  Đã khóa công: {Math.max(0, activeEmployees.length - missingLockedEmployees.length)} / {activeEmployees.length} nhân sự hoạt động
                </Tag>
                {isPeriodImmutable ? (
                  <Tag color="success">Kỳ lương đã chốt (Bất biến)</Tag>
                ) : (
                  <Tag color="processing">Đang lập bảng lương</Tag>
                )}
                {adjustmentSheets.length > 0 && (
                  <Tag color="blue">{adjustmentSheets.length} phiên bản điều chỉnh sau chốt</Tag>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {!isPeriodImmutable ? (
                  <Button
                    type="primary"
                    icon={<LockOutlined />}
                    loading={finalizingPeriod}
                    disabled={periodData.length === 0 || !activeSnapshot || missingLockedEmployees.length > 0}
                    onClick={() => void finalizePayrollPeriod()}
                    style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  >
                    Chốt bảng lương (Khóa kỳ)
                  </Button>
                ) : (
                  <Button
                    icon={<HistoryOutlined />}
                    onClick={() => {
                      setAdjustSnapshotId(selectedSnapshotId);
                      setAdjustReason('');
                      setAdjustModalOpen(true);
                    }}
                  >
                    Tạo bản điều chỉnh sau chốt
                  </Button>
                )}
              </div>
            </div>

            {!isPeriodImmutable && missingLockedEmployees.length > 0 && (
              <Alert
                type="warning"
                showIcon
                message={`${missingLockedEmployees.length} nhân sự chưa khóa bảng công`}
                description={`${missingLockedEmployees.slice(0, 8).map((emp) => `${emp.name || emp.fullName} (${emp.employeeCode || emp.code})`).join(', ')}${missingLockedEmployees.length > 8 ? ` và ${missingLockedEmployees.length - 8} người khác` : ''}`}
              />
            )}

            {sourceDriftedAfterFinalize && (
              <Alert
                type="info"
                showIcon
                message="Bảng công nguồn đã thay đổi sau khi chốt kỳ lương. Tạo Bản điều chỉnh nếu cần ghi nhận chênh lệch."
              />
            )}
          </div>

          <Modal
            title={`Tạo bản điều chỉnh lương sau chốt kỳ ${selectedMonth}`}
            open={adjustModalOpen}
            onCancel={() => !creatingAdjustment && setAdjustModalOpen(false)}
            onOk={() => void createPostCloseAdjustment()}
            confirmLoading={creatingAdjustment}
            okText="Tạo phiên bản điều chỉnh"
            cancelText="Hủy"
            width={560}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 8 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span>Bản chụp bảng công nguồn cho lần điều chỉnh</span>
                <Select
                  value={adjustSnapshotId || undefined}
                  onChange={setAdjustSnapshotId}
                  placeholder="Chọn bản chụp bảng công đã chốt mới nhất"
                  options={periodSnapshots.map((snap: any) => ({
                    value: String(snap.key || snap.id),
                    label: `${snap.snapshotVersionLabel || 'v1'} - ${snap.name} (${snap.lockedEmployeeCount ?? snap.snapshotRows?.length ?? 0} NV)`,
                  }))}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span>Lý do điều chỉnh sau chốt</span>
                <Input.TextArea
                  rows={3}
                  value={adjustReason}
                  onChange={(e: any) => setAdjustReason(e.target.value)}
                  placeholder="Ví dụ: Bổ sung giờ làm thêm ngày lễ đã được phê duyệt bổ sung sau ngày chốt công..."
                />
              </label>
            </div>
          </Modal>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Bảng lương kỳ {selectedMonth}</span>
            </div>
            <Button icon={<DownloadOutlined />} onClick={() => exportPayrollReport('payroll', `bang_luong_${selectedMonth.replace('/', '-')}.xlsx`, 'Đã tải bảng lương của kỳ đã chọn.')}>
              Xuất Bảng Lương
            </Button>
          </div>

          <div className="transparent-table-card">
            <KTable
              dataSource={periodData}
              columns={[
                {
                  title: 'Mã NV',
                  dataIndex: 'employeeCode',
                  key: 'employeeCode',
                  render: (code: string) => <span style={{ color: '#009688' }}>{code}</span>,
                },
                {
                  title: 'Họ và tên nhân viên',
                  dataIndex: 'employeeName',
                  key: 'employeeName',
                  render: (name: string, record: PayrollRecord) => (
                    <div>
                      <div style={{ color: 'var(--text-primary, #0F172A)' }}>{name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{record.department}</div>
                    </div>
                  ),
                },
                {
                  title: 'Lương cơ bản',
                  dataIndex: 'baseSalary',
                  key: 'baseSalary',
                  render: (val: number) => `${(Number(val) || 0).toLocaleString('vi-VN')} ₫`,
                },
                {
                  title: 'Ngày công',
                  dataIndex: 'workDays',
                  key: 'workDays',
                  render: (days: number) => <span>{days} công</span>,
                },
                {
                  title: 'Phụ cấp và thưởng',
                  key: 'bonus',
                  render: (_: any, record: PayrollRecord) => (
                    <span style={{ color: '#16A34A' }}>
                      +{(Number((record.allowance + record.bonus)) || 0).toLocaleString('vi-VN')} ₫
                    </span>
                  ),
                },
                {
                  title: 'Khấu trừ',
                  key: 'deductions',
                  render: (_: any, record: PayrollRecord) => (
                    <span style={{ color: '#DC2626' }}>
                      -{(Number((record.insuranceDeduction + (Number(record.taxDeduction) || 0))) || 0).toLocaleString('vi-VN')} ₫
                    </span>
                  ),
                },
                {
                  title: 'Thực lĩnh',
                  dataIndex: 'netSalary',
                  key: 'netSalary',
                  render: (val: number, record: PayrollRecord) => {
                    const paid = getPayrollPaidAmount(record);
                    const rem = getPayrollRemainingAmount(record);
                    return (
                      <div>
                        <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
                          {(Number(val) || 0).toLocaleString('vi-VN')} ₫
                        </div>
                        {paid > 0 && (
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
                            Đã chi: {paid.toLocaleString('vi-VN')} ₫ - Còn lại: {rem.toLocaleString('vi-VN')} ₫
                          </div>
                        )}
                      </div>
                    );
                  },
                },
                {
                  title: 'Trạng thái',
                  dataIndex: 'status',
                  key: 'status',
                  render: (status: string) => (
                    <Tag color={status === 'Đã chi trả' ? 'success' : 'warning'}>
                      {status}
                    </Tag>
                  ),
                },
                {
                  title: 'Thao tác',
                  key: 'action',
                  render: (_: any, record: PayrollRecord) => (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button
                        icon={<EyeOutlined />}
                        onClick={() => {
                          setSelectedRecord(record);
                          setDrawerOpen(true);
                        }}
                      >
                        Phiếu
                      </Button>
                      <Button
                        type="primary"
                        disabled={record.status === 'Đã chi trả'}
                        onClick={() => handlePayOut(record)}
                        style={record.status !== 'Đã chi trả' ? { backgroundColor: '#009688', borderColor: '#009688' } : {}}
                      >
                        Chi lương
                      </Button>
                    </div>
                  ),
                },
              ]}
              pagination={{ pageSize: 10 }}
            />
          </div>
        </div>
      )}

      {/* Drawer Payslip */}
      <Drawer
        title="Phiếu lương chi tiết cán bộ nhân viên"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={420}
      >
        {selectedRecord && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ paddingBottom: 8 }}>
              <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>{selectedRecord.employeeName}</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>{selectedRecord.employeeCode} - {selectedRecord.department}</div>
              <Tag color="success" style={{ marginTop: 6 }}>Kỳ lương: {selectedMonth}</Tag>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Lương cơ bản hợp đồng:</span>
                <span>{(Number(selectedRecord.baseSalary) || 0).toLocaleString('vi-VN')} ₫</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Ngày công làm việc:</span>
                <span>{selectedRecord.workDays} ngày</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Lương đóng bảo hiểm:</span>
                <span>{Number(selectedRecord.insuranceSalary ?? selectedRecord.baseSalary).toLocaleString('vi-VN')} ₫</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16A34A' }}>
                <span>Làm thêm giờ:</span>
                <span>+{Number(selectedRecord.overtimePay || 0).toLocaleString('vi-VN')} ₫</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16A34A' }}>
                <span>Phụ cấp chức vụ và ăn trưa:</span>
                <span>+{(Number(selectedRecord.allowance) || 0).toLocaleString('vi-VN')} ₫</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16A34A' }}>
                <span>Thưởng hiệu suất KPI:</span>
                <span>+{(Number(selectedRecord.bonus) || 0).toLocaleString('vi-VN')} ₫</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#DC2626' }}>
                <span>Khấu trừ bảo hiểm:</span>
                <span>-{(Number(selectedRecord.insuranceDeduction) || 0).toLocaleString('vi-VN')} ₫</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#DC2626' }}>
                <span>Thuế thu nhập cá nhân đã khấu trừ:</span>
                <span>-{(Number(selectedRecord.taxDeduction) || 0).toLocaleString('vi-VN')} ₫</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, color: '#009688', marginTop: 10 }}>
                <span>LƯƠNG THỰC LĨNH:</span>
                <span>{(Number(selectedRecord.netSalary) || 0).toLocaleString('vi-VN')} ₫</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
              <Button style={{ width: '100%' }} icon={<DownloadOutlined />} onClick={() => downloadPayslip(selectedRecord)}>
                Tải phiếu lương PDF
              </Button>
              <Button
                type="primary"
                style={{ width: '100%', backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={async () => { await emailPayslip(selectedRecord); }}
              >
                Gửi thông tin lương qua Email
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      <Modal
        title={`Chi lương cho ${disburseTarget?.employeeName || ''}`}
        open={Boolean(disburseTarget)}
        onCancel={() => !disbursingRow && setDisburseTarget(null)}
        onOk={async () => {
          if (!disburseTarget || disbursingRow) return;
          if (!paymentAccounts.some(a => a.key === paymentAccountId && a.status === 'Đang hoạt động')) { message.error('Chọn tài khoản chi.'); return; }
          if (disburseRefInput.trim().length < 3) { message.error('Nhập mã chứng từ chi tối thiểu 3 ký tự.'); return; }
          const parsedAmount = Number(disburseAmountInput);
          const remaining = getPayrollRemainingAmount(disburseTarget);
          if (!Number.isSafeInteger(parsedAmount) || parsedAmount <= 0 || parsedAmount > remaining) {
            message.error(`Nhập số tiền chi hợp lệ (tối đa ${remaining.toLocaleString('vi-VN')} ₫).`);
            return;
          }
          setDisbursingRow(true);
          try {
            await executePayOut(disburseTarget, paymentAccountId, disburseRefInput.trim(), parsedAmount);
            setDisburseTarget(null);
          } catch (err: any) {
            message.error(err?.response?.data?.message || err?.message || 'Không thể chi lương.');
          } finally {
            setDisbursingRow(false);
          }
        }}
        okText="Xác nhận chi lương"
        confirmLoading={disbursingRow}
      >
        {disburseTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>Số tiền thực lĩnh: {(Number(disburseTarget.netSalary) || 0).toLocaleString('vi-VN')} ₫ - Đã chi: {getPayrollPaidAmount(disburseTarget).toLocaleString('vi-VN')} ₫ - Còn phải trả: {getPayrollRemainingAmount(disburseTarget).toLocaleString('vi-VN')} ₫</div>
            <label>Số tiền chi đợt này (VNĐ)
              <Input
                type="number"
                aria-label="Số tiền chi đợt này"
                min={1}
                max={getPayrollRemainingAmount(disburseTarget)}
                style={{ marginTop: 4 }}
                value={disburseAmountInput}
                onChange={(e: any) => setDisburseAmountInput(e.target.value)}
                placeholder="Nhập số tiền chi đợt này"
              />
            </label>
            <label>Tài khoản chi lương
              <Select
                style={{ width: '100%', marginTop: 4 }}
                value={paymentAccountId || undefined}
                onChange={setPaymentAccountId}
                options={paymentAccounts.filter((a) => a.status === 'Đang hoạt động').map((a) => ({
                  value: a.key,
                  label: `${a.name} - Số dư ${(Number(a.balance) || 0).toLocaleString('vi-VN')} ₫`,
                }))}
              />
            </label>
            <label>Ngày chi lương
              <Input type="date" style={{ marginTop: 4 }} value={paymentDate} onChange={(e: any) => setPaymentDate(e.target.value)} />
            </label>
            <label>Số chứng từ hoặc mã giao dịch chi
              <Input aria-label="Số chứng từ chi lương" style={{ marginTop: 4 }} value={disburseRefInput} onChange={(e: any) => setDisburseRefInput(e.target.value)} placeholder="Ví dụ: UNC-LUONG-001" />
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
};
