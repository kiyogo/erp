import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  PlusOutlined,
  SearchOutlined,
  ReloadOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  DeleteOutlined,
  EyeOutlined,
  EditOutlined,
  BankOutlined,
  ClockCircleOutlined,
  PaperClipOutlined,
  CheckOutlined,
  PrinterOutlined,
  SyncOutlined,
  DownloadOutlined,
  UndoOutlined,
  CloseOutlined,
  SettingOutlined,
  ApiOutlined,
  FilterOutlined,
  DownOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { BankLogoBadge, getBankLogoUrl } from '../../components/BrandLogo';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { useDomainEventInvalidation, emitLocalDomainInvalidation } from '../../services/domainEvents';
import { KTable } from '../../components/KTable';
import { ColumnConfigModal, useTableColumnConfig } from '../../components/common/ColumnConfigModal';
import { PrintPreviewModal, type PrintPreviewDocument } from '../../components/common/PrintPreviewModal';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Alert, DatePicker, getDialogAutoCloseEnabled } from '../../custom-ui';
import {
  collectionsApi,
  crmContactsApi,
  employeesApi,
  financeCashApi,
  financeDocumentsApi,
  financePaymentAccountsApi,
  alertsApi,
  FinanceCashTransaction,
  FinancePaymentAccount,
  FinanceCashJournalLine,
  FinanceCashAttachment,
  CashShopAllocationLine,
  InlineValidationWarning,
  filesApi,
  CrmContact,
  EnterpriseEmployee,
  systemApi,
  taxHubApi,
  TaxHubBankCashSummaryItem,
  TaxHubUnpostedBankCashItem,
  TaxHubUnpostedBankPreviewResponse,
  cashIntegrationsApi,
} from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import { FinanceOverviewPeriod, getFinanceOverviewDateRange } from './financeOverviewRules';
import { EmployeeSelect } from '../hr/EmployeeSelect';
import { BankAccountSelect, DepartmentSelect, ShopSourceSelect, UnifiedShopProductSelect, formatShopSourceLabel } from './FinanceMasterSelects';
import { CRMContactsModule } from '../crm/CRMContactsModule';
import { printCashVoucher } from './cashVoucherPrint';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';
import {
  DEFAULT_BANK_CASH_BATCH_FILTER,
  BankCashBatchFilterState,
  BankBatchContentMode,
  BankBatchInvoiceFilter,
  BankBatchLegalFilter,
  BankBatchSourceFilter,
  BankBatchSortBy,
  filterAndSortBankCashBatch,
  countActiveBatchFilters,
  formatVndFilterInput,
  parseNumericFilterInput,
  renderQuickDescriptionTemplate,
} from './bankCashBatchFilter';

export type EnterpriseCashTransaction = FinanceCashTransaction;
type FinanceReferenceRow = {
  key: string;
  type: 'cash' | 'sale' | 'purchase' | 'invoice';
  code: string;
  date: string;
  voucherDate: string;
  category: string;
  recipientOrPayer: string;
  debitAccount: string;
  creditAccount: string;
  amount: number;
};
type FinanceChartAccount = {
  key: string;
  code: string;
  name: string;
  parentCode?: string;
  accountingRegime: string;
  status: string;
};
type DraftJournalLine = FinanceCashJournalLine & { rowId: string };

const createDraftJournalLine = (overrides?: Partial<FinanceCashJournalLine>): DraftJournalLine => ({
  rowId: crypto.randomUUID(),
  description: '',
  debitAccount: '',
  creditAccount: '',
  amount: 0,
  ...overrides,
});

const contactRoles = (contact: CrmContact): Array<'customer' | 'supplier' | 'partner'> => {
  if (Array.isArray(contact.roles) && contact.roles.length) return contact.roles;
  const roles: Array<'customer' | 'supplier' | 'partner'> = [contact.type];
  if (contact.details?.isSupplier && !roles.includes('supplier')) roles.push('supplier');
  return roles;
};

const contactHasRole = (contact: CrmContact, role: 'customer' | 'supplier' | 'partner') =>
  contactRoles(contact).includes(role);

const roleLabel = (role: 'customer' | 'supplier' | 'partner') =>
  role === 'customer' ? 'Khách hàng' : role === 'supplier' ? 'Nhà cung cấp' : 'Đối tác';

export const CashTransactionsModule: React.FC<{ typeFilterDefault?: 'Thu' | 'Chi' | 'all' }> = ({
  typeFilterDefault = 'all',
}) => {
  const [data, setData] = useState<EnterpriseCashTransaction[]>([]);
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'Thu' | 'Chi' | 'pending'>(typeFilterDefault);
  const [statusFilter, setStatusFilter] = useState<'all' | FinanceCashTransaction['status']>('all');
  const [listSourceFilter, setListSourceFilter] = useState<'all' | 'bank' | 'petty'>('all');
  const [accountFilter, setAccountFilter] = useState('');
  const [counterpartyFilter, setCounterpartyFilter] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [shopFilter, setShopFilter] = useState('');
  const [periodPreset, setPeriodPreset] = useState<FinanceOverviewPeriod>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalRows, setTotalRows] = useState(0);
  const [cashSummary, setCashSummary] = useState<{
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
  }>({ totalIncome: 0, totalExpense: 0, pendingCount: 0, accountBreakdown: [] });
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm();
  const [reviewCategory, setReviewCategory] = useState('');
  const [splitShopMode, setSplitShopMode] = useState(false);
  const [selectedManualShopId, setSelectedManualShopId] = useState('');
  const [selectedManualProductId, setSelectedManualProductId] = useState('');
  const [shopAllocations, setShopAllocations] = useState<Array<CashShopAllocationLine & { rowId: string }>>([]);
  const [inlineWarnings, setInlineWarnings] = useState<InlineValidationWarning[]>([]);
  const [categoryForm] = Form.useForm();
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [cashCategories, setCashCategories] = useState<Record<'Thu' | 'Chi', string[]>>({ Thu: [], Chi: [] });
  const [editingTransaction, setEditingTransaction] = useState<EnterpriseCashTransaction | null>(null);
  const [partyRefValue, setPartyRefValue] = useState('other');
  const [sourceFilter, setSourceFilter] = useState<'bank' | 'petty'>('bank');
  const [cashAccounts, setCashAccounts] = useState<FinancePaymentAccount[]>([]);
  const [chartAccounts, setChartAccounts] = useState<FinanceChartAccount[]>([]);
  const [accountingRegime, setAccountingRegime] = useState('');
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [contactCreateOpen, setContactCreateOpen] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [referenceSearch, setReferenceSearch] = useState('');
  const [referenceType, setReferenceType] = useState<'all' | FinanceReferenceRow['type']>('all');
  const [referencePage, setReferencePage] = useState(1);
  const [referencePageSize, setReferencePageSize] = useState(20);
  const [referenceTotal, setReferenceTotal] = useState(0);
  const [referenceLoading, setReferenceLoading] = useState(false);
  const [referenceFrom, setReferenceFrom] = useState('');
  const [referenceTo, setReferenceTo] = useState('');
  const [referenceRows, setReferenceRows] = useState<FinanceReferenceRow[]>([]);
  const referenceRequestId = useRef(0);
  const [orgUnitOptions, setOrgUnitOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [positionOptions, setPositionOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [workStatusOptions, setWorkStatusOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [attachmentFiles, setAttachmentFiles] = useState<File[]>([]);
  const [savedAttachments, setSavedAttachments] = useState<FinanceCashAttachment[]>([]);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const saveAndAddRef = useRef(false);
  const [journalLines, setJournalLines] = useState<DraftJournalLine[]>([]);

  const isTypePinned = typeFilterDefault === 'Thu' || typeFilterDefault === 'Chi';
  const pinnedType = isTypePinned ? typeFilterDefault : null;

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTransaction, setSelectedTransaction] = useState<EnterpriseCashTransaction | null>(null);
  const [tx360, setTx360] = useState<{ glEntries: any[]; linkedDocs: any[]; loading: boolean }>({ glEntries: [], linkedDocs: [], loading: false });
  const [autoSyncState, setAutoSyncState] = useState<{
    open: boolean;
    transferType: 'in' | 'out';
    bankAccountId?: string;
  }>({ open: false, transferType: 'in' });

  useEffect(() => {
    if (!drawerOpen || !selectedTransaction) return;
    let active = true;
    const txCodeLower = String(selectedTransaction.code || '').trim().toLowerCase();
    const refLower = String(selectedTransaction.reference || '').trim().toLowerCase();
    const srcDocLower = String(selectedTransaction.sourceDocument || '').trim().toLowerCase();
    setTx360({ glEntries: [], linkedDocs: [], loading: true });
    void Promise.allSettled([
      collectionsApi.get<any>('finance_general_ledger'),
      financeDocumentsApi.getAll(),
    ]).then(([glRes, docRes]) => {
      if (!active) return;
      const allGl = glRes.status === 'fulfilled' && Array.isArray(glRes.value.data?.data) ? glRes.value.data.data : [];
      const glEntries = allGl.filter((entry: any) => {
        const ref = String(entry.reference || entry.voucherCode || entry.sourceCode || '').trim().toLowerCase();
        return (txCodeLower && ref === txCodeLower) || (refLower && ref === refLower);
      });
      const allDocs = docRes.status === 'fulfilled' && Array.isArray(docRes.value.data?.data) ? docRes.value.data.data : [];
      const linkedDocs = allDocs.filter((doc: any) => {
        const dCode = String(doc.code || '').trim().toLowerCase();
        return (refLower && dCode === refLower) || (srcDocLower && dCode === srcDocLower);
      });
      setTx360({ glEntries, linkedDocs, loading: false });
    });
    return () => { active = false; };
  }, [drawerOpen, selectedTransaction]);

  const loadData = async () => {
    setLoading(true);
    try {
      const selectedFilterEmployee = employeeFilter ? employees.find((emp) => emp.id === employeeFilter) : undefined;
      const response = await financeCashApi.getPage({
        page: currentPage,
        limit: pageSize,
        q: searchText.trim() || undefined,
        type: pinnedType || (typeFilter === 'Thu' || typeFilter === 'Chi' ? typeFilter : undefined),
        status: typeFilter === 'pending' ? 'Chờ duyệt' : statusFilter === 'all' ? undefined : statusFilter,
        source: listSourceFilter === 'all' ? undefined : listSourceFilter,
        accountId: accountFilter || undefined,
        counterpartyId: counterpartyFilter || undefined,
        employeeCode: selectedFilterEmployee?.employeeCode || selectedFilterEmployee?.code || undefined,
        department: departmentFilter || undefined,
        shopId: shopFilter || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      if (!Array.isArray(response.data?.data)) throw new Error('Dữ liệu sổ thu chi không hợp lệ.');
      const lastPage = Math.max(1, response.data.pagination.totalPages);
      if (currentPage > lastPage) {
        setCurrentPage(lastPage);
        return;
      }
      React.startTransition(() => {
        setData(response.data.data);
        setTotalRows(response.data.pagination.total);
        setCashSummary(response.data.summary);
      });
    } catch (error: any) {
      setData([]);
      setTotalRows(0);
      setCashSummary({ totalIncome: 0, totalExpense: 0, pendingCount: 0 });
      message.error(error?.response?.data?.message || 'Không tải được sổ thu chi. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  };

  const loadCategories = async () => {
    try {
      const [income, expense] = await Promise.all([
        financeCashApi.getCategories('Thu'),
        financeCashApi.getCategories('Chi'),
      ]);
      if (!Array.isArray(income.data?.data) || !Array.isArray(expense.data?.data)) throw new Error('Dữ liệu loại phiếu không hợp lệ.');
      setCashCategories({ Thu: income.data.data, Chi: expense.data.data });
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không tải được danh mục loại phiếu. Vui lòng thử lại.');
    }
  };

  useEffect(() => {
    void loadCategories();
    void financePaymentAccountsApi.getAccounts().then(response => {
      if (!Array.isArray(response.data?.accounts)) throw new Error('Dữ liệu tài khoản không hợp lệ.');
      setCashAccounts(response.data.accounts);
    }).catch(() => { setCashAccounts([]); message.error('Không tải được danh sách tài khoản.'); });
    void crmContactsApi.getAll().then(response => setContacts(response.data.data.filter(contact => ['Đang hoạt động', 'Đang hợp tác'].includes(contact.status)))).catch(() => setContacts([]));
    void employeesApi.getAll().then(response => setEmployees(response.data.data.filter(employee => employee.isActive))).catch(() => setEmployees([]));
    void Promise.all([dataService.fetchOrgUnitsList(), dataService.fetchDropdownOptions('positions'), dataService.fetchDropdownOptions('work_statuses')]).then(([units, positions, statuses]) => {
      setOrgUnitOptions(units.map(value => ({ label: value, value })));
      setPositionOptions(positions.filter(item => item.isActive !== false).map(item => ({ label: item.name, value: item.name })));
      setWorkStatusOptions(statuses.filter(item => item.isActive !== false).map(item => ({ label: item.name, value: item.name })));
    }).catch((err) => { console.warn('Không tải được danh mục phụ cho phiếu thu chi:', err); });
  }, []);

  useEffect(() => {
    const syncChart = () => setChartAccounts(dataService.getGenericData('finance_chart_of_accounts'));
    syncChart();
    const unsubscribe = dataService.subscribe(syncChart);
    void systemApi.getCompanyProfile().then(({ data: response }) => {
      setAccountingRegime(String(response.profile.accountingRegime || ''));
    }).catch(() => setAccountingRegime(''));
    return unsubscribe;
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => void loadData(), searchText ? 300 : 0);
    return () => clearTimeout(timeout);
  }, [currentPage, pageSize, searchText, typeFilter, statusFilter, typeFilterDefault, listSourceFilter, accountFilter, counterpartyFilter, employeeFilter, departmentFilter, shopFilter, dateFrom, dateTo]);

  useDomainEventInvalidation(['cash', 'bank', 'einvoices', 'alerts'], () => {
    void loadData();
  });

  useEffect(() => {
    if (!referenceOpen) return;
    const requestId = ++referenceRequestId.current;
    setReferenceLoading(true);
    const timeout = setTimeout(() => {
      void financeDocumentsApi.getReferences({
        page: referencePage,
        limit: referencePageSize,
        q: referenceSearch.trim() || undefined,
        type: referenceType,
        dateFrom: referenceFrom || undefined,
        dateTo: referenceTo || undefined,
        excludeCashId: editingTransaction?.key,
      }).then(response => {
        if (requestId !== referenceRequestId.current) return;
        if (!Array.isArray(response.data?.data)) throw new Error('Dữ liệu chứng từ tham chiếu không hợp lệ.');
        setReferenceRows(response.data.data);
        setReferenceTotal(response.data.pagination.total);
      }).catch((error: any) => {
        if (requestId !== referenceRequestId.current) return;
        setReferenceRows([]);
        setReferenceTotal(0);
        message.error(error?.response?.data?.message || 'Không tải được chứng từ tham chiếu.');
      }).finally(() => { if (requestId === referenceRequestId.current) setReferenceLoading(false); });
    }, referenceSearch ? 250 : 0);
    return () => { clearTimeout(timeout); referenceRequestId.current += 1; };
  }, [referenceOpen, referencePage, referencePageSize, referenceSearch, referenceType, referenceFrom, referenceTo, editingTransaction?.key]);

  useEffect(() => {
    setTypeFilter(typeFilterDefault);
    setCurrentPage(1);
  }, [typeFilterDefault]);

  const totalIncome = cashSummary.totalIncome;
  const totalExpense = cashSummary.totalExpense;
  const netCashFlow = totalIncome - totalExpense;
  const pendingCount = cashSummary.pendingCount;

  const activeCashAccounts = cashAccounts.filter(account => account.source === sourceFilter && account.status === 'Đang hoạt động');
  const editingContactId = editingTransaction?.contactId || editingTransaction?.counterpartyContactId || '';
  const partyOptionsFor = (type: 'Thu' | 'Chi' | undefined) => {
    const opts = [
      ...contacts
        .filter(contact => !type
          || contactHasRole(contact, 'partner')
          || (type === 'Thu' ? contactHasRole(contact, 'customer') : contactHasRole(contact, 'supplier'))
          || contact.key === editingContactId)
        .map(contact => ({
          label: `${contactRoles(contact).map(roleLabel).join(', ')} - ${contact.name} (${contact.code})`,
          value: `contact:${contact.key}`,
        })),
      ...employees.map(employee => ({
        label: `Nhân viên - ${employee.name || employee.fullName} (${employee.employeeCode || employee.code})`,
        value: `employee:${employee.id}`,
      })),
      { label: 'Khác - Nhập tên người nộp hoặc nhận', value: 'other' },
    ];
    if (partyRefValue && partyRefValue !== 'other' && !opts.some(opt => opt.value === partyRefValue)) {
      opts.unshift({ label: `${editingTransaction?.recipientOrPayer || partyRefValue} (hồ sơ đã lưu)`, value: partyRefValue });
    }
    return opts;
  };

  const getPartyRef = (transaction: EnterpriseCashTransaction) => {
    const contactId = transaction.contactId || transaction.counterpartyContactId;
    if (contactId && transaction.counterpartyType && ['customer', 'supplier', 'partner'].includes(transaction.counterpartyType)) {
      return `contact:${contactId}`;
    }
    if (transaction.counterpartyType === 'employee') {
      if (transaction.employeeId) return `employee:${transaction.employeeId}`;
      if (transaction.employeeCode) {
        const matched = employees.find(item => (item.employeeCode || item.code) === transaction.employeeCode);
        return matched ? `employee:${matched.id}` : `employeeCode:${transaction.employeeCode}`;
      }
    }
    return 'other';
  };

  const closeForm = () => {
    setModalOpen(false);
    setCategoryModalOpen(false);
    setEditingTransaction(null);
    setReviewCategory('');
    setPartyRefValue('other');
    form.resetFields();
    categoryForm.resetFields();
    setJournalLines([]);
    setAttachmentFiles([]);
    setSavedAttachments([]);
  };

  const handleAddCategory = async (values: { name: string }) => {
    const type = form.getFieldValue('type') === 'Chi' ? 'Chi' : 'Thu';
    const name = String(values.name || '').trim();
    try {
      await financeCashApi.addCategory(type, name);
      setCashCategories(current => ({ ...current, [type]: [...current[type], name] }));
      form.setFieldsValue({ category: name }); setReviewCategory(name);
      categoryForm.resetFields();
      setCategoryModalOpen(false);
      message.success('Đã thêm loại phiếu.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thêm loại phiếu. Vui lòng thử lại.');
    }
  };

  const handleSave = async (values: any) => {
    const partyRef = String(values.partyRef || 'other');
    let counterpartyType: FinanceCashTransaction['counterpartyType'] = 'other';
    let counterpartyContactId = '';
    let contactId = '';
    let employeeId = '';
    let employeeCode = '';
    let recipientOrPayer = String(values.recipientOrPayer || '').trim();
    if (partyRef.startsWith('contact:')) {
      const id = partyRef.slice('contact:'.length);
      const contact = contacts.find(item => item.key === id || item.id === id);
      if (!contact) { message.error('Không tìm thấy đối tượng đã chọn. Hãy tải lại danh mục.'); return; }
      const preferredRole: 'customer' | 'supplier' | 'partner' =
        values.type === 'Thu' && contactHasRole(contact, 'customer')
          ? 'customer'
          : values.type === 'Chi' && contactHasRole(contact, 'supplier')
            ? 'supplier'
            : contactHasRole(contact, 'partner')
              ? 'partner'
              : contact.type;
      counterpartyType = preferredRole;
      counterpartyContactId = contact.key;
      contactId = contact.id || contact.key;
      recipientOrPayer = contact.name;
    } else if (partyRef.startsWith('employee:')) {
      const empId = partyRef.slice('employee:'.length);
      const employee = employees.find(item => item.id === empId);
      if (!employee) { message.error('Không tìm thấy nhân viên đã chọn. Hãy tải lại danh mục.'); return; }
      counterpartyType = 'employee';
      employeeId = employee.id;
      employeeCode = employee.employeeCode || employee.code;
      recipientOrPayer = employee.name || employee.fullName;
    } else if (partyRef.startsWith('employeeCode:')) {
      employeeCode = partyRef.slice('employeeCode:'.length);
      const employee = employees.find(item => (item.employeeCode || item.code) === employeeCode);
      if (employee) {
        employeeId = employee.id;
        recipientOrPayer = employee.name || employee.fullName;
      } else if (editingTransaction?.employeeCode === employeeCode) {
        employeeId = editingTransaction.employeeId || '';
      } else {
        message.error('Không tìm thấy nhân viên đã chọn. Hãy tải lại danh mục.');
        return;
      }
      counterpartyType = 'employee';
    }
    const rawStaffValue = String(values.staffEmployeeId || '').trim();
    const matchedStaff = rawStaffValue
      ? employees.find(item => item.id === rawStaffValue || (item.employeeCode || item.code) === rawStaffValue)
      : undefined;
    const staffEmployeeId = matchedStaff?.id || (rawStaffValue && rawStaffValue === editingTransaction?.staffEmployeeId ? rawStaffValue : '');
    const staffEmployeeCode = matchedStaff
      ? (matchedStaff.employeeCode || matchedStaff.code)
      : (rawStaffValue && rawStaffValue === editingTransaction?.staffEmployeeCode ? rawStaffValue : '');

    const account = activeCashAccounts.find(item => item.key === values.sourceAccountId);
    if (!account) { message.error('Hãy chọn tài khoản đang hoạt động phù hợp với nguồn tiền.'); return; }
    if (journalLines.length && journalLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0) !== (Number(values.amount) || 0)) {
      message.error('Tổng tiền các dòng hạch toán phải bằng số tiền phiếu.');
      return;
    }
    const isIncomeVoucher = values.type === 'Thu';
    const cleanAllocations = isIncomeVoucher && splitShopMode
      ? shopAllocations.map(({ shopId, shopName, amount, note }) => ({
          shopId: String(shopId || '').trim(),
          shopName: String(shopName || '').trim(),
          amount: Math.round(Number(amount) || 0),
          note: String(note || '').trim(),
        })).filter((line) => line.shopId || line.amount > 0)
      : [];
    if (isIncomeVoucher && splitShopMode && cleanAllocations.length > 0) {
      if (cleanAllocations.some((line) => !line.shopId || line.amount <= 0)) {
        message.error('Mỗi dòng tách shop cần chọn shop và nhập số tiền nguyên dương.');
        return;
      }
      const allocSum = cleanAllocations.reduce((s, l) => s + l.amount, 0);
      if (allocSum !== (Number(values.amount) || 0)) {
        message.error(`Tổng phân bổ shop (${allocSum.toLocaleString('vi-VN')} đ) phải bằng số tiền phiếu (${(Number(values.amount) || 0).toLocaleString('vi-VN')} đ).`);
        return;
      }
    }
    const existingBytes = savedAttachments.reduce((sum, file) => sum + Number(file.size || 0), 0);
    const pendingBytes = attachmentFiles.reduce((sum, file) => sum + file.size, 0);
    if (existingBytes + pendingBytes > 5 * 1024 * 1024) { message.error('Tổng dung lượng tệp đính kèm tối đa 5 MB.'); return; }
    if (savedAttachments.length + attachmentFiles.length > 20) { message.error('Mỗi phiếu được đính kèm tối đa 20 tệp.'); return; }
    const uploadedAttachments: FinanceCashAttachment[] = [];
    if (attachmentFiles.length) {
      try {
        const root = await filesApi.list(null);
        for (const file of attachmentFiles) {
          const uploaded = (await filesApi.upload(file, file.name, root.data.context.parentId || undefined, 'finance_cash')).data.file;
          uploadedAttachments.push({ id: uploaded.id || uploaded.key, name: uploaded.name, size: Number(uploaded.sizeBytes) || file.size, mimeType: uploaded.mime || file.type });
        }
      } catch (error: any) {
        await Promise.all(uploadedAttachments.map(file => filesApi.remove(file.id).catch((cleanupErr) => { console.warn('Không thể dọn tệp đính kèm tạm:', cleanupErr); })));
        message.error(error?.response?.data?.message || 'Không tải được tệp đính kèm lên kho tệp.');
        return;
      }
    }
    const formattedValues = {
      type: values.type,
      source: values.source,
      sourceAccountId: account.key,
      account: account.name,
      category: values.category,
      amount: Number(values.amount) || 0,
      date: values.date,
      voucherDate: values.voucherDate,
      currency: values.currency || 'VND',
      reference: values.reference || '',
      staffEmployeeId,
      staffEmployeeCode,
      payerName: values.payerName || '',
      counterpartyAddress: values.counterpartyAddress || '',
      attachmentCount: Number(values.attachmentCount) || 0,
      sourceDocument: values.sourceDocument || '',
      recipientOrPayer,
      counterpartyType,
      counterpartyContactId,
      contactId,
      employeeId,
      employeeCode,
      status: editingTransaction?.status || values.status || 'Chờ duyệt',
      note: values.note || '',
      department: values.department || '',
      shopId: isIncomeVoucher ? (values.shopId || '') : '',
      allocations: isIncomeVoucher ? cleanAllocations : [],
      journalLines: journalLines.map(({ rowId: _rowId, ...line }) => line),
      attachments: [...savedAttachments, ...uploadedAttachments],
    };
    try {
      if (editingTransaction) {
        const response = await financeCashApi.update(editingTransaction.key, formattedValues);
        message.success(`Đã cập nhật phiếu ${response.data.transaction.code}`);
      } else {
        const response = await financeCashApi.create(formattedValues);
        message.success(`Đã lập phiếu ${response.data.transaction.code}`);
      }
      const addAnother = saveAndAddRef.current;
      saveAndAddRef.current = false;
      if (selectedTransaction?.key === editingTransaction?.key) setSelectedTransaction(null);
      await loadData();
      if (addAnother || !getDialogAutoCloseEnabled()) {
        openCreateForm();
      } else {
        closeForm();
      }
    } catch (error: any) {
      await Promise.all(uploadedAttachments.map(file => filesApi.remove(file.id).catch((cleanupErr) => { console.warn('Không thể dọn tệp đính kèm sau lỗi lưu phiếu:', cleanupErr); })));
      message.error(error?.response?.data?.message || 'Không thể lưu phiếu thu chi. Vui lòng kiểm tra lại dữ liệu.');
    }
  };

  const openCreateForm = () => {
    setReviewCategory('');
    setEditingTransaction(null);
    setSplitShopMode(false);
    setSelectedManualShopId('');
    setSelectedManualProductId('');
    setShopAllocations([]);
    setInlineWarnings([]);
    setPartyRefValue('other');
    setSourceFilter('bank');
    form.resetFields();
    setAttachmentFiles([]);
    setSavedAttachments([]);
    setJournalLines([createDraftJournalLine()]);
    const activeBanks = cashAccounts.filter(account => account.source === 'bank' && account.status === 'Đang hoạt động');
    const defaultBankAccountId = activeBanks.length === 1 ? activeBanks[0].key : undefined;
    form.setFieldsValue({
      type: pinnedType || (typeFilter === 'Chi' ? 'Chi' : 'Thu'),
      date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()),
      voucherDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()),
      currency: 'VND',
      status: 'Chờ duyệt',
      source: 'bank',
      sourceAccountId: defaultBankAccountId,
      shopId: '',
      partyRef: 'other',
      staffEmployeeId: '',
      payerName: '',
      counterpartyAddress: '',
      attachmentCount: 0,
      sourceDocument: '',
    });
    setModalOpen(true);
  };

  const openEditForm = (transaction: EnterpriseCashTransaction) => {
    const account = cashAccounts.find(item => item.key === transaction.sourceAccountId)
      || cashAccounts.find(item => item.source === transaction.source && item.name === transaction.account);
    const partyRef = getPartyRef(transaction);
    const resolvedStaffId = transaction.staffEmployeeId
      || employees.find(item => (item.employeeCode || item.code) === transaction.staffEmployeeCode)?.id
      || transaction.staffEmployeeCode
      || '';
    setEditingTransaction(transaction);
    setReviewCategory(transaction.category || '');
    const existingAllocs = Array.isArray(transaction.allocations) ? transaction.allocations : [];
    setSplitShopMode(existingAllocs.length > 0);
    setSelectedManualShopId(transaction.shopId || '');
    setSelectedManualProductId('');
    setShopAllocations(existingAllocs.map((a) => ({ ...a, rowId: crypto.randomUUID() })));
    setInlineWarnings([]);
    setDrawerOpen(false);
    setPartyRefValue(partyRef);
    setSourceFilter(transaction.source);
    form.resetFields();
    setAttachmentFiles([]);
    setSavedAttachments(transaction.attachments?.map(file => ({ ...file })) || []);
    setJournalLines(
      transaction.journalLines?.length
        ? transaction.journalLines.map(line => createDraftJournalLine(line))
        : [createDraftJournalLine({ description: transaction.category, amount: transaction.amount })],
    );
    form.setFieldsValue({
      type: transaction.type,
      source: transaction.source,
      sourceAccountId: account?.key,
      category: transaction.category,
      amount: transaction.amount,
      date: transaction.date,
      voucherDate: transaction.voucherDate || transaction.date,
      currency: transaction.currency || 'VND',
      reference: transaction.reference || '',
      status: transaction.status,
      note: transaction.note,
      department: transaction.department,
      shopId: transaction.shopId || '',
      partyRef,
      recipientOrPayer: transaction.recipientOrPayer,
      staffEmployeeId: resolvedStaffId,
      payerName: transaction.payerName || '',
      counterpartyAddress: transaction.counterpartyAddress || '',
      attachmentCount: transaction.attachmentCount || 0,
      sourceDocument: transaction.sourceDocument || '',
    });
    setModalOpen(true);
  };

  const handleDelete = (trx: EnterpriseCashTransaction) => {
    if (trx.status !== 'Chờ duyệt') {
      message.error('Phiếu đã ghi sổ không thể hủy trực tiếp.');
      return;
    }
    Modal.confirm({
      title: `Xác nhận hủy phiếu ${trx.type}?`,
      content: `Chứng từ ${trx.code} sẽ được chuyển sang trạng thái Đã hủy để giữ vết sổ kế toán.`,
      okText: 'Xác nhận hủy',
      cancelText: 'Hủy',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await financeCashApi.cancel(trx.key);
          message.success('Đã hủy chứng từ thu chi');
          setDrawerOpen(false);
          await loadData();
        } catch (error: any) {
          message.error(error?.response?.data?.message || 'Không thể hủy chứng từ thu chi.');
        }
      },
    });
  };

  const handlePrint = async (trx: EnterpriseCashTransaction) => {
    try {
      const profile = (await systemApi.getCompanyProfile()).data.profile;
      if (!printCashVoucher(trx, profile)) message.warning('Trình duyệt đã chặn cửa sổ in; hãy cho phép cửa sổ bật lên rồi thử lại.');
    } catch {
      message.error('Không tải được thông tin doanh nghiệp để in phiếu.');
    }
  };

  const handleApprove = (trx: EnterpriseCashTransaction) => {
    Modal.confirm({
      title: `Ghi sổ phiếu ${trx.code}?`,
      content: `Thao tác sẽ ghi ${(Number(trx.amount) || 0).toLocaleString('vi-VN')} ₫ vào số dư ${trx.source === 'petty' ? 'quỹ tiền mặt' : 'tài khoản ngân hàng'} và tạo bút toán trong Sổ Cái.`,
      okText: 'Ghi sổ', cancelText: 'Hủy',
      onOk: async () => {
        try {
          const response = await financeCashApi.approve(trx.key);
          setSelectedTransaction(response.data.transaction);
          await Promise.all([
            loadData(),
            financePaymentAccountsApi.getAccounts().then(result => setCashAccounts(result.data.accounts)),
            dataService.refreshGenericData('finance_general_ledger').catch(() => {
              message.warning('Đã ghi sổ phiếu nhưng chưa tải lại được Sổ Cái.');
            }),
          ]);
          message.success(`Đã ghi sổ phiếu ${response.data.transaction.code}.`);
        } catch (error: any) {
          message.error(error?.response?.data?.message || 'Không thể ghi sổ phiếu thu chi.');
          throw error;
        }
      },
    });
  };

  const filteredData = data;

  const activeVoucherType: 'Thu' | 'Chi' = form.getFieldValue('type') === 'Chi' ? 'Chi' : 'Thu';
  const activePostingAccounts = chartAccounts.filter(account =>
    account.accountingRegime === accountingRegime
    && account.status === 'Đang sử dụng'
    && !chartAccounts.some(child => child.accountingRegime === accountingRegime && child.parentCode === account.code),
  );
  const postingAccountOptions = activePostingAccounts.map(account => ({ value: account.code, label: `${account.code} - ${account.name}` }));
  const journalColumns = [
    { title: '#', key: 'lineNumber', width: 44, render: (_: any, record: any) => record.lineIndex + 1 },
    { title: 'Diễn giải', key: 'description', render: (_: any, record: any) => <Input aria-label={`Diễn giải hạch toán dòng ${record.lineIndex + 1}`} value={record.description} onChange={event => updateJournalLine(record.lineIndex, 'description', event.target.value)} maxLength={500} /> },
    { title: 'TK Nợ', key: 'debitAccount', width: 230, render: (_: any, record: any) => <Select aria-label={`Tài khoản Nợ dòng ${record.lineIndex + 1}`} showSearch optionFilterProp="label" value={record.debitAccount || undefined} onChange={value => updateJournalLine(record.lineIndex, 'debitAccount', String(value))} placeholder="Chọn tài khoản" options={postingAccountOptions} /> },
    { title: 'TK Có', key: 'creditAccount', width: 230, render: (_: any, record: any) => <Select aria-label={`Tài khoản Có dòng ${record.lineIndex + 1}`} showSearch optionFilterProp="label" value={record.creditAccount || undefined} onChange={value => updateJournalLine(record.lineIndex, 'creditAccount', String(value))} placeholder="Chọn tài khoản" options={postingAccountOptions} /> },
    { title: 'Số tiền', key: 'amount', width: 170, render: (_: any, record: any) => <Input aria-label={`Số tiền hạch toán dòng ${record.lineIndex + 1}`} type="number" min={0} step={1} value={record.amount} onChange={event => updateJournalLine(record.lineIndex, 'amount', Number(event.target.value) || 0)} /> },
    { title: 'Nghiệp vụ', key: 'business', render: (_: any, record: any) => <Input aria-label={`Nghiệp vụ dòng ${record.lineIndex + 1}`} value={record.business || ''} maxLength={500} onChange={event => updateJournalLine(record.lineIndex, 'business', event.target.value)} /> },
    { title: '', key: 'actions', width: 48, render: (_: any, record: any) => <Button aria-label={`Xóa dòng hạch toán ${record.lineIndex + 1}`} icon={<DeleteOutlined />} disabled={journalLines.length <= 1} onClick={() => { const next = journalLines.filter((_, lineIndex) => lineIndex !== record.lineIndex); setJournalLines(next); form.setFieldsValue({ amount: next.reduce((sum, row) => sum + (Number(row.amount) || 0), 0) }); }} /> },
  ];
  function updateJournalLine(index: number, field: keyof FinanceCashJournalLine, value: string | number) {
    setJournalLines(current => {
      const next = current.map((line, lineIndex) => lineIndex === index ? { ...line, [field]: value } : line);
      if (field === 'amount') form.setFieldsValue({ amount: next.reduce((sum, line) => sum + (Number(line.amount) || 0), 0) });
      return next;
    });
  }

  const columns = [
    {
      title: 'Mã chứng từ và loại phiếu',
      key: 'code',
      render: (_: any, record: EnterpriseCashTransaction) => (
        <div>
          <div style={{ fontSize: 13.5, color: record.type === 'Thu' ? '#16A34A' : '#DC2626', display: 'flex', alignItems: 'center', gap: 6 }}>
            {record.type === 'Thu' ? <ArrowDownOutlined /> : <ArrowUpOutlined />}
            {record.code}
          </div>
          <Tag color={record.type === 'Thu' ? 'success' : 'error'} style={{ marginTop: 2 }}>
            {record.type === 'Thu' ? 'Phiếu Thu' : 'Phiếu Chi'}
          </Tag>
        </div>
      ),
    },
    {
      title: 'Nội dung hạch toán và đối tác',
      key: 'category',
      render: (_: any, record: EnterpriseCashTransaction) => {
        const folded = String(record.recipientOrPayer || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
        const isIntermediary = record.type === 'Thu' && record.status !== 'Đã hủy' && /\b(?:vi\s+)?momo\b|dich\s+vu\s+di\s+dong\s+truc\s+tuyen|\bshopeepay\b|\bairpay\b|\bzalopay\b|cong\s+ty\s+(?:co\s+phan\s+)?zion\b|\bvnpay\b|vnpt[\s-]*(?:media|pay|money)|viettel\s*(?:pay|money)|\bpayoo\b|\bbaokim\b|\bnganluong\b|\bonepay\b|\b9pay\b|\bpay2s\b|\bsepay\b|\bnapas\b|\bthesieure\b|\bgachthe1s\b/i.test(folded);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 13 }}>{record.category}</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
              Đối tác: <span style={{ color: isIntermediary ? '#B91C1C' : 'var(--text-secondary, #475569)' }}>{record.recipientOrPayer}</span>
            </div>
            {isIntermediary && (
              <div>
                <Tag color="error">Cảnh báo đỏ - Sai đối tượng (Ví / Trung gian thanh toán)</Tag>
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: 'Số tiền giao dịch',
      dataIndex: 'amount',
      key: 'amount',
      width: 190,
      render: (val: number, record: EnterpriseCashTransaction) => (
        <span
          style={{
            fontSize: 14.5,
            color: record.type === 'Thu' ? '#16A34A' : '#DC2626',
          }}
        >
          {record.type === 'Thu' ? '+' : '-'}
          {Number(val || 0).toLocaleString('vi-VN')} ₫
        </span>
      ),
    },
    {
      title: 'Tài khoản nguồn / Quỹ',
      dataIndex: 'account',
      key: 'account',
      width: 190,
      render: (acc: string) => (
        <span style={{ color: '#009688', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {getBankLogoUrl(acc) ? <BankLogoBadge name={acc} width={28} height={18} /> : <BankOutlined />}
          <span>{acc}</span>
        </span>
      ),
    },
    {
      title: 'Nguồn thu',
      key: 'shopId',
      width: 210,
      render: (_: any, record: EnterpriseCashTransaction) => {
        const label = formatShopSourceLabel(record.shopCode, record.shopName);
        if (record.type === 'Chi') {
          if (record.shopWarning) {
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <Tag color="error">{record.shopWarning}</Tag>
                {label && <span style={{ fontSize: 12, color: '#B91C1C' }}>{label}</span>}
              </div>
            );
          }
          return <span style={{ color: 'var(--text-muted, #94A3B8)' }}>-</span>;
        }
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
            {label && <Tag color={record.shopWarningLevel === 'error' ? 'error' : 'cyan'}>{label}</Tag>}
            {record.shopWarning && (
              <Tag color={record.shopWarningLevel === 'error' ? 'error' : 'warning'}>{record.shopWarning}</Tag>
            )}
            {!label && !record.shopWarning && <span style={{ color: 'var(--text-muted, #94A3B8)' }}>-</span>}
          </div>
        );
      },
    },
    {
      title: 'Ngày hạch toán',
      dataIndex: 'date',
      key: 'date',
      width: 120,
      render: (d: string) => <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>{d}</span>,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (status: string) => (
        <Tag color={status === 'Đã hoàn thành' ? 'success' : status === 'Đã hủy' ? 'error' : 'warning'}>{status}</Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 190,
      render: (_: any, record: EnterpriseCashTransaction) => {
        const canEdit = record.status !== 'Đã hủy'
          && !record.code.startsWith('AUTO-')
          && !record.code.startsWith('TRF-');
        return (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap' }}>
            <Button
              icon={<EyeOutlined />}
              onClick={() => {
                setSelectedTransaction(record);
                setDrawerOpen(true);
              }}
            >
              Phiếu
            </Button>
            <Button
              icon={<EditOutlined />}
              disabled={!canEdit}
              title={canEdit ? 'Sửa phiếu thu chi' : 'Không thể sửa phiếu đã hủy hoặc phiếu sinh tự động'}
              onClick={() => openEditForm(record)}
            >
              Sửa
            </Button>
          </div>
        );
      },
    },
  ];

  const [columnConfigOpen, setColumnConfigOpen] = useState(false);
  const [printPreviewDoc, setPrintPreviewDoc] = useState<PrintPreviewDocument | null>(null);
  const { prefs: cashColPrefs, savePrefs: saveCashColPrefs, resetPrefs: resetCashColPrefs, configuredColumns: configuredCashColumns } = useTableColumnConfig('finance_cash_transactions', columns);

  const openCashBookPrintPreview = () => {
    const totalIn = filteredData.filter((r) => r.type === 'Thu' && r.status !== 'Đã hủy').reduce((s, r) => s + Number(r.amount || 0), 0);
    const totalOut = filteredData.filter((r) => r.type === 'Chi' && r.status !== 'Đã hủy').reduce((s, r) => s + Number(r.amount || 0), 0);
    setPrintPreviewDoc({
      documentTitle: 'SỔ QUỸ VÀ NHẬT KÝ THU CHI TIỀN',
      subtitle: dateFrom || dateTo ? `Kỳ từ ${dateFrom || '...'} đến ${dateTo || '...'}` : 'Toàn bộ phiếu theo bộ lọc hiện tại',
      voucherDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()),
      columns: ['Ngày', 'Số phiếu', 'Loại', 'Đối tượng', 'Diễn giải', 'TK Nợ / Có', 'Số tiền'],
      rows: filteredData.map((r) => {
        const jl = Array.isArray(r.journalLines) && r.journalLines.length > 0 ? r.journalLines[0] : null;
        return {
          cells: [
            r.date || '',
            r.code || '',
            r.type === 'Thu' ? 'Phiếu Thu' : 'Phiếu Chi',
            r.recipientOrPayer || '',
            r.note || r.category || '',
            jl ? `${jl.debitAccount || ''} / ${jl.creditAccount || ''}` : (r.account || ''),
            `${r.type === 'Thu' ? '+' : '-'}${Number(r.amount || 0).toLocaleString('vi-VN')} ₫`,
          ],
        };
      }),
      totalSummary: `Tổng thu: ${(Number(totalIn) || 0).toLocaleString('vi-VN')} ₫ - Tổng chi: ${(Number(totalOut) || 0).toLocaleString('vi-VN')} ₫ - Chênh lệch: ${(Number((totalIn - totalOut)) || 0).toLocaleString('vi-VN')} ₫`,
    });
  };

  const openAutoSyncDialog = (preset?: { transferType?: 'all' | 'in' | 'out'; bankAccountId?: string }) => {
    setAutoSyncState({
      open: true,
      transferType: preset?.transferType === 'out' ? 'out' : 'in',
      bankAccountId: preset?.bankAccountId,
    });
  };

  useLayoutEffect(() => {
    const sp = new URLSearchParams(location.search || '');
    if (sp.get('openBankSync') === '1') {
      const tType = sp.get('transferType');
      const bankId = sp.get('bankAccountId') || undefined;
      openAutoSyncDialog({
        transferType: tType === 'out' ? 'out' : 'in',
        bankAccountId: bankId,
      });
      sp.delete('openBankSync');
      sp.delete('transferType');
      sp.delete('bankAccountId');
      const nextSearch = sp.toString();
      navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`, { replace: true });
    } else if (sp.get('openCreate') === '1') {
      openCreateForm();
      sp.delete('openCreate');
      const nextSearch = sp.toString();
      navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}>
        <ContextualAlertBanner moduleKey="cash" />
      </div>
      {(() => {
      const activeAccLabel = accountFilter
        ? (cashAccounts.find((a) => a.key === accountFilter)?.name || '1 tài khoản')
        : (listSourceFilter === 'bank' ? 'Tất cả ngân hàng' : listSourceFilter === 'petty' ? 'Quỹ tiền mặt' : 'Tất cả tài khoản');
      const fmtDate = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d);
      const activeRangeLabel = dateFrom && dateTo
        ? `${fmtDate(dateFrom)} - ${fmtDate(dateTo)}`
        : dateFrom
          ? `từ ${fmtDate(dateFrom)}`
          : dateTo
            ? `đến ${fmtDate(dateTo)}`
            : 'toàn bộ thời gian';
      const scopeHint = `${activeAccLabel}, ${activeRangeLabel}`;
      const breakdownItems = Array.isArray(cashSummary.accountBreakdown) ? cashSummary.accountBreakdown : [];
      const internalInVal = Number(cashSummary.internalTransferIn || 0);
      const internalOutVal = Number(cashSummary.internalTransferOut || 0);
      const unpostedCount = Number(cashSummary.unpostedBankCount || 0);
      const unpostedNet = Number(cashSummary.unpostedBankNet || 0);
      const isUnfilteredPeriod = !searchText.trim() && !counterpartyFilter && !employeeFilter && !departmentFilter && !shopFilter && !dateFrom && !dateTo;
      const displayedBalance = isUnfilteredPeriod && typeof cashSummary.currentBalance === 'number'
        ? cashSummary.currentBalance
        : (netCashFlow - internalOutVal);
      const thirdCardLabel = isUnfilteredPeriod ? 'Số dư hiện có' : 'Chênh lệch dòng tiền thuần';
      return (
      <>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: breakdownItems.length > 1 ? 10 : 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng tiền thực thu</div>
            <div style={{ fontSize: 24, color: '#16A34A', marginTop: 4 }}>
              +{(Number(totalIncome) || 0).toLocaleString('vi-VN')} ₫
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #94A3B8)', marginTop: 2 }}>{scopeHint}</div>
            {accountFilter && internalInVal > 0 && (
              <div style={{ fontSize: 11.5, color: '#00796B', marginTop: 2 }}>
                {`Gồm chuyển nội bộ đến: +${internalInVal.toLocaleString('vi-VN')} ₫`}
              </div>
            )}
          </div>
          <span style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(22, 163, 74, 0.1)', color: '#16A34A', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 18 }}>
            <ArrowDownOutlined />
          </span>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng tiền thực chi</div>
            <div style={{ fontSize: 24, color: '#DC2626', marginTop: 4 }}>
              -{(Number(totalExpense) || 0).toLocaleString('vi-VN')} ₫
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #94A3B8)', marginTop: 2 }}>{scopeHint}</div>
            {accountFilter && internalOutVal > 0 && (
              <div style={{ fontSize: 11.5, color: '#B45309', marginTop: 2 }}>
                {`Chuyển nội bộ đi: -${internalOutVal.toLocaleString('vi-VN')} ₫`}
              </div>
            )}
          </div>
          <span style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(220, 38, 38, 0.1)', color: '#DC2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 18 }}>
            <ArrowUpOutlined />
          </span>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>{thirdCardLabel}</div>
            <div style={{ fontSize: 24, color: displayedBalance >= 0 ? '#009688' : '#DC2626', marginTop: 4 }}>
              {displayedBalance >= 0 ? (isUnfilteredPeriod ? '' : '+') : ''}{(Number(displayedBalance) || 0).toLocaleString('vi-VN')} ₫
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #94A3B8)', marginTop: 2 }}>{scopeHint}</div>
            {unpostedCount > 0 && (
              <div style={{ fontSize: 11.5, color: '#DC2626', marginTop: 2 }}>
                {`Chưa ghi sổ ${unpostedCount} giao dịch ngân hàng: ${unpostedNet >= 0 ? '+' : ''}${unpostedNet.toLocaleString('vi-VN')} ₫`}
              </div>
            )}
          </div>
          <span style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(0, 150, 136, 0.1)', color: '#009688', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 18 }}>
            <BankOutlined />
          </span>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Chứng từ thu chi chờ duyệt</div>
            <div style={{ fontSize: 24, color: '#D97706', marginTop: 4 }}>
              {pendingCount} Chứng từ
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #94A3B8)', marginTop: 2 }}>{scopeHint}</div>
          </div>
          <span style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(217, 119, 6, 0.1)', color: '#D97706', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 18 }}>
            <ClockCircleOutlined />
          </span>
        </div>
      </div>

      {breakdownItems.length > 1 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14, alignItems: 'center' }}>
          <Button
            onClick={() => { setAccountFilter(''); setCurrentPage(1); }}
            style={{
              backgroundColor: !accountFilter ? '#E0F2F1' : '#FFFFFF',
              borderColor: !accountFilter ? '#009688' : '#CBD5E1',
              color: !accountFilter ? '#00796B' : '#475569',
            }}
          >
            {`Tất cả (${breakdownItems.reduce((s, x) => s + x.net, 0).toLocaleString('vi-VN')} ₫)`}
          </Button>
          {breakdownItems.map((acc) => {
            const active = Boolean(accountFilter && accountFilter === acc.key);
            return (
              <Button
                key={acc.key || acc.name}
                onClick={() => { if (acc.key) { setAccountFilter(active ? '' : acc.key); setCurrentPage(1); } }}
                style={{
                  backgroundColor: active ? '#E0F2F1' : '#FFFFFF',
                  borderColor: active ? '#009688' : '#CBD5E1',
                  color: active ? '#00796B' : '#475569',
                }}
              >
                {`${acc.name}: ${acc.net >= 0 ? '' : '-'}${Math.abs(acc.net).toLocaleString('vi-VN')} ₫`}
              </Button>
            );
          })}
        </div>
      )}
      </>
      );
      })()}

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả phiếu' },
            { key: 'Thu', label: 'Phiếu Thu', icon: <ArrowDownOutlined style={{ color: '#10B981' }} /> },
            { key: 'Chi', label: 'Phiếu Chi', icon: <ArrowUpOutlined style={{ color: '#EF4444' }} /> },
            { key: 'pending', label: 'Chờ duyệt', icon: <ClockCircleOutlined style={{ color: '#F59E0B' }} /> },
          ].filter(tab => !pinnedType || tab.key === pinnedType || tab.key === 'pending').map((tab) => (
            <Button
              key={tab.key}
              icon={tab.icon}
              onClick={() => { setTypeFilter(tab.key as any); setCurrentPage(1); }}
              style={{
                backgroundColor: typeFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: typeFilter === tab.key ? '#009688' : '#CBD5E1',
                color: typeFilter === tab.key ? '#00796B' : '#475569',
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo mã phiếu, nội dung, đối tác..."
            value={searchText}
            onChange={(e) => { setSearchText(e.target.value); setCurrentPage(1); }}
            style={{ width: 280 }}
            allowClear
          />

          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => { void loadData(); }}>
            Làm mới
          </Button>

          <Button
            icon={<SyncOutlined />}
            onClick={() => void openAutoSyncDialog()}
          >
            Thu chi tự động
          </Button>

          <Button
            icon={<SettingOutlined />}
            onClick={() => setColumnConfigOpen(true)}
            title="Tùy chỉnh cột hiển thị và độ rộng px"
          >
            Cột
          </Button>

          <Button
            icon={<PrinterOutlined />}
            onClick={openCashBookPrintPreview}
            title="Xem trước bản in khổ A4, A5 và số liên"
          >
            Xem trước in
          </Button>

          <Button
            icon={<SettingOutlined />}
            onClick={() => navigate('/admin/finance/cash/settings')}
          >
            Cài đặt
          </Button>
          <HelpGuideButton guideKey="cash_transactions" />

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={openCreateForm}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            {pinnedType === 'Thu' ? 'Lập phiếu thu' : pinnedType === 'Chi' ? 'Lập phiếu chi' : 'Lập phiếu thu / chi'}
          </Button>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Select
          aria-label="Kỳ thời gian"
          value={periodPreset}
          onChange={(val) => {
            const next = val as FinanceOverviewPeriod;
            setPeriodPreset(next);
            if (next !== 'custom') {
              const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
              const r = getFinanceOverviewDateRange(next, todayIso);
              setDateFrom(r.dateFrom);
              setDateTo(r.dateTo);
              setCurrentPage(1);
            }
          }}
          style={{ width: 165 }}
          options={[
            { label: 'Toàn bộ thời gian', value: 'all' },
            { label: 'Hôm nay', value: 'day' },
            { label: 'Tuần này', value: 'week' },
            { label: 'Tháng này', value: 'month' },
            { label: 'Quý này', value: 'quarter' },
            { label: 'Năm nay', value: 'year' },
            { label: 'Tùy chọn', value: 'custom' },
          ]}
        />
        <DatePicker aria-label="Từ ngày" placeholder="Từ ngày" value={dateFrom} onChange={(dateStr) => { setPeriodPreset('custom'); setDateFrom(dateStr); setCurrentPage(1); }} style={{ width: 155 }} />
        <DatePicker aria-label="Đến ngày" placeholder="Đến ngày" value={dateTo} onChange={(dateStr) => { setPeriodPreset('custom'); setDateTo(dateStr); setCurrentPage(1); }} style={{ width: 155 }} />
        <Select aria-label="Trạng thái chứng từ" value={statusFilter} onChange={value => { setStatusFilter(value as typeof statusFilter); setCurrentPage(1); }} style={{ width: 180 }} options={[
          { label: 'Mọi trạng thái', value: 'all' },
          { label: 'Chờ duyệt', value: 'Chờ duyệt' },
          { label: 'Đã hoàn thành', value: 'Đã hoàn thành' },
          { label: 'Đã hủy', value: 'Đã hủy' },
        ]} />
        <Select aria-label="Nguồn tiền" value={listSourceFilter} onChange={value => { setListSourceFilter(value as typeof listSourceFilter); setCurrentPage(1); }} style={{ width: 180 }} options={[
          { label: 'Mọi nguồn tiền', value: 'all' },
          { label: 'Ngân hàng', value: 'bank' },
          { label: 'Quỹ tiền mặt', value: 'petty' },
        ]} />
        <Select aria-label="Tài khoản quỹ hoặc ngân hàng" value={accountFilter || undefined} onChange={value => { setAccountFilter(String(value || '')); setCurrentPage(1); }} allowClear showSearch optionFilterProp="label" placeholder="Mọi tài khoản" style={{ width: 240 }} options={cashAccounts.map(account => ({ label: `${account.name} - ${account.source === 'petty' ? 'Quỹ' : 'Ngân hàng'}`, value: account.key }))} />
        <Select aria-label="Đối tượng giao dịch" value={counterpartyFilter || undefined} onChange={value => { setCounterpartyFilter(String(value || '')); setCurrentPage(1); }} allowClear placeholder="Mọi đối tượng" showSearch style={{ width: 220 }} options={contacts.filter(contact => ['customer', 'supplier', 'partner'].includes(contact.type)).map(contact => ({ label: `${contact.name} (${contact.code})`, value: contact.key }))} />
        <Select aria-label="Nhân viên liên quan" value={employeeFilter || undefined} onChange={value => { setEmployeeFilter(String(value || '')); setCurrentPage(1); }} allowClear placeholder="Mọi nhân viên" showSearch style={{ width: 220 }} options={employees.map(employee => ({ label: `${employee.name || employee.fullName} (${employee.employeeCode || employee.code})`, value: employee.id }))} />
        <Select aria-label="Phòng ban" value={departmentFilter || undefined} onChange={value => { setDepartmentFilter(String(value || '')); setCurrentPage(1); }} allowClear placeholder="Mọi phòng ban" showSearch style={{ width: 200 }} options={orgUnitOptions} />
        {pinnedType !== 'Chi' && (
          <div style={{ width: 220 }}>
            <ShopSourceSelect
              value={shopFilter || undefined}
              allowClear
              placeholder="Mọi nguồn thu"
              onChange={(sid) => { setShopFilter(String(sid || '')); setCurrentPage(1); }}
            />
          </div>
        )}
        <Button onClick={() => { setPeriodPreset('all'); setListSourceFilter('all'); setAccountFilter(''); setCounterpartyFilter(''); setEmployeeFilter(''); setDepartmentFilter(''); setShopFilter(''); setDateFrom(''); setDateTo(''); setStatusFilter('all'); setCurrentPage(1); }}>Xóa bộ lọc</Button>
      </div>

      {/* Main Table */}
          <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={configuredCashColumns} loading={loading} pagination={{
          current: currentPage,
          pageSize,
          total: totalRows,
          showSizeChanger: true,
          onChange: (page, size) => { setCurrentPage(page); setPageSize(size); },
        }} />
      </div>

      <ColumnConfigModal
        open={columnConfigOpen}
        onClose={() => setColumnConfigOpen(false)}
        title="Tùy chỉnh cột bảng Thu chi tiền"
        baseColumns={columns}
        prefs={cashColPrefs}
        onSave={saveCashColPrefs}
        onReset={resetCashColPrefs}
      />

      <PrintPreviewModal
        open={Boolean(printPreviewDoc)}
        onClose={() => setPrintPreviewDoc(null)}
        document={printPreviewDoc}
      />

      {/* MODAL: Lập phiếu thu / chi */}
      <Modal
        title={`${activeVoucherType === 'Chi' ? 'Phiếu chi' : 'Phiếu thu'}${editingTransaction ? ` ${editingTransaction.code}` : ''}`}
        className="cash-voucher-dialog"
        open={modalOpen}
        onCancel={closeForm}
        footer={<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8 }}>
          <HelpGuideButton guideKey="cash_voucher_form" />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={closeForm}>Đóng</Button>
            <Button type="primary" onClick={() => { saveAndAddRef.current = false; void form.submit(); }}>Lưu</Button>
            {!editingTransaction && <Button type="primary" onClick={() => { saveAndAddRef.current = true; void form.submit(); }}>Lưu và thêm</Button>}
          </div>
        </div>}
        width="min(1600px, calc(100vw - 32px))"
        bodyStyle={{ minHeight: 0, overflowX: 'auto' }}
      >
        <Form form={form} layout="vertical" onFinish={handleSave} style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 14 }}>
            <Form.Item name="type" style={{ marginBottom: 0 }} rules={[{ required: true }]}>
              <Select
                disabled={Boolean(editingTransaction) || isTypePinned}
                style={{ width: 180 }}
                onChange={(nextType: 'Thu' | 'Chi') => {
                  setPartyRefValue('other');
                  if (nextType === 'Chi') {
                    setSelectedManualShopId('');
                    setSelectedManualProductId('');
                    setSplitShopMode(false);
                    setShopAllocations([]);
                    form.setFieldsValue({ partyRef: 'other', recipientOrPayer: '', shopId: '' });
                  } else {
                    form.setFieldsValue({ partyRef: 'other', recipientOrPayer: '' });
                  }
                }}
                options={[{ label: 'Phiếu thu tiền', value: 'Thu' }, { label: 'Phiếu chi tiền', value: 'Chi' }]}
              />
            </Form.Item>
            <Form.Item label={null} required style={{ margin: 0, flex: 1, maxWidth: 520 }}>
              <div style={{ display: 'flex', gap: 4 }}>
                <Form.Item name="category" rules={[{ required: true, message: 'Hãy chọn loại phiếu.' }]} style={{ flex: 1, margin: 0 }}>
                  <Select
                    showSearch
                    onChange={(value: string) => setReviewCategory(value || '')}
                    placeholder={cashCategories[activeVoucherType].length ? 'Chọn loại phiếu' : 'Chưa có loại phiếu; bấm dấu cộng để thêm'}
                    options={Array.from(new Set([
                      ...cashCategories[activeVoucherType],
                      ...(editingTransaction?.category ? [editingTransaction.category] : []),
                    ])).map(name => ({ label: name, value: name }))}
                  />
                </Form.Item>
                <Button aria-label={`Thêm loại phiếu ${activeVoucherType === 'Thu' ? 'thu' : 'chi'}`} title="Thêm loại phiếu" icon={<PlusOutlined />} onClick={() => { categoryForm.resetFields(); setCategoryModalOpen(true); }} />
              </div>
            </Form.Item>
          </div>

          {activeVoucherType === 'Chi' && /linh ki[eệ]n/i.test(reviewCategory) && (
            <div style={{ marginBottom: 12 }}>
              <Alert
                type="warning"
                showIcon
                message="Mua linh kiện máy tính: kiểm tra chứng từ gốc trước khi lưu, đối chiếu nhập kho nếu mua để bán hoặc hồ sơ thiết bị nếu dùng sửa chữa, nâng cấp."
              />
            </div>
          )}
          <div style={{ marginBottom: 14, display: 'grid', gridTemplateColumns: 'minmax(230px, 1fr) minmax(300px, 2.5fr) minmax(170px, 1fr) minmax(170px, 1fr)', gridTemplateAreas: activeVoucherType === 'Chi' ? '"party name date total" "payer address voucherDate total" "staff reason documents code" "reference source account status" "department sourceDocument sourceDocument sourceDocument"' : '"party name date total" "payer address voucherDate total" "staff reason documents code" "reference source account status" "department sourceDocument sourceDocument shop"', columnGap: 14, rowGap: 3, alignItems: 'start' }}>
            <Form.Item label={activeVoucherType === 'Chi' ? 'Mã nhà cung cấp' : 'Mã khách hàng'} style={{ marginBottom: 6, gridArea: 'party' }}>
              <div style={{ display: 'flex', gap: 4 }}><Form.Item name="partyRef" style={{ flex: 1, minWidth: 0, marginBottom: 0 }} rules={[{ required: true, message: 'Hãy chọn đối tượng.' }]}><Select showSearch onChange={(value: string) => {
                setPartyRefValue(value);
                if (value === 'other') { form.setFieldsValue({ recipientOrPayer: '', counterpartyAddress: '' }); return; }
                if (value.startsWith('contact:')) {
                  const id = value.slice('contact:'.length);
                  const contact = contacts.find(item => item.key === id || item.id === id);
                  form.setFieldsValue({ recipientOrPayer: contact?.name || '', counterpartyAddress: contact?.address || '' });
                } else if (value.startsWith('employee:')) {
                  const empId = value.slice('employee:'.length);
                  const employee = employees.find(item => item.id === empId);
                  form.setFieldsValue({ recipientOrPayer: employee?.name || employee?.fullName || '', counterpartyAddress: '' });
                } else if (value.startsWith('employeeCode:')) {
                  const empCode = value.slice('employeeCode:'.length);
                  const employee = employees.find(item => (item.employeeCode || item.code) === empCode);
                  form.setFieldsValue({ recipientOrPayer: employee?.name || employee?.fullName || '', counterpartyAddress: '' });
                }
              }} options={partyOptionsFor(form.getFieldValue('type'))} /></Form.Item><Button className="ant-btn-square-icon" aria-label={activeVoucherType === 'Chi' ? 'Thêm nhà cung cấp' : 'Thêm khách hàng'} icon={<PlusOutlined />} onClick={() => setContactCreateOpen(true)} /></div>
            </Form.Item>
            <Form.Item name="recipientOrPayer" label={activeVoucherType === 'Chi' ? 'Tên nhà cung cấp / đối tượng' : 'Tên khách hàng / đối tượng'} rules={[{ required: true, whitespace: true, message: 'Hãy nhập tên đối tượng.' }]} style={{ marginBottom: 6, gridArea: 'name' }}><Input /></Form.Item>
            <Form.Item name="date" label="Ngày hạch toán" rules={[{ required: true }]} style={{ marginBottom: 6, gridArea: 'date' }}><DatePicker placeholder="Chọn ngày hạch toán" /></Form.Item>
            <Form.Item name="voucherDate" label={activeVoucherType === 'Chi' ? 'Ngày phiếu chi' : 'Ngày phiếu thu'} rules={[{ required: true }]} style={{ marginBottom: 6, gridArea: 'voucherDate' }}><DatePicker placeholder="Chọn ngày chứng từ" /></Form.Item>
            <Form.Item name="amount" label={activeVoucherType === 'Chi' ? 'Tổng tiền chi' : 'Tổng tiền thu'} rules={[{ required: true }]} style={{ marginBottom: 6, gridArea: 'total' }}><Input type="number" min={1} step={1} /></Form.Item>

            <Form.Item name="payerName" label={activeVoucherType === 'Chi' ? 'Người nhận' : 'Người nộp'} style={{ marginBottom: 6, gridArea: 'payer' }}><Input /></Form.Item>
            <Form.Item name="counterpartyAddress" label="Địa chỉ" style={{ marginBottom: 6, gridArea: 'address' }}><Input /></Form.Item>
            <Form.Item name="source" label="Nguồn tiền" rules={[{ required: true }]} style={{ marginBottom: 6, gridArea: 'source' }}><Select disabled={Boolean(editingTransaction && editingTransaction.status !== 'Chờ duyệt')} onChange={(value: 'bank' | 'petty') => { setSourceFilter(value); form.setFieldsValue({ source: value, sourceAccountId: undefined }); }} options={[{ label: 'Tiền gửi ngân hàng', value: 'bank' }, { label: 'Quỹ tiền mặt', value: 'petty' }]} /></Form.Item>
            <Form.Item name="sourceAccountId" label={sourceFilter === 'petty' ? 'Quỹ tiền mặt' : 'Tài khoản ngân hàng'} rules={[{ required: true, message: 'Hãy chọn tài khoản nguồn.' }]} style={{ marginBottom: 6, gridArea: 'account' }}>
              {sourceFilter === 'bank' ? (
                <BankAccountSelect
                  allowClear={false}
                  placeholder={activeCashAccounts.length ? 'Chọn tài khoản ngân hàng' : 'Chưa có tài khoản ngân hàng'}
                  onSelectAccount={(createdOrSelected) => {
                    if (createdOrSelected && !cashAccounts.some((a) => a.key === createdOrSelected.key)) {
                      setCashAccounts((prev) => [
                        ...prev,
                        {
                          key: createdOrSelected.key,
                          name: `${createdOrSelected.bankName} (${createdOrSelected.accountNumber})`,
                          source: 'bank',
                          balance: Number(createdOrSelected.balance || 0),
                          currency: createdOrSelected.currency || 'VND',
                          status: createdOrSelected.status || 'Đang hoạt động',
                        },
                      ]);
                    }
                    void financePaymentAccountsApi.getAccounts().then((response) => setCashAccounts(response.data.accounts)).catch(() => undefined);
                  }}
                />
              ) : (
                <Select showSearch optionFilterProp="label" placeholder={activeCashAccounts.length ? 'Chọn tài khoản' : 'Chưa có tài khoản'} options={activeCashAccounts.map(account => ({ value: account.key, label: `${account.name} - ${Number(account.balance).toLocaleString('vi-VN')} ₫` }))} />
              )}
            </Form.Item>
            <Form.Item label="Kèm theo" style={{ marginBottom: 6, gridArea: 'documents' }}><div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Form.Item name="attachmentCount" style={{ flex: 1, minWidth: 0, marginBottom: 0 }}><Input type="number" min={0} step={1} placeholder="Số lượng" /></Form.Item><span style={{ whiteSpace: 'nowrap' }}>chứng từ gốc</span></div></Form.Item>

            <Form.Item name="staffEmployeeId" label="Nhân viên" style={{ marginBottom: 6, gridArea: 'staff' }}><EmployeeSelect valueKey="id" allowClear onCreated={() => { void employeesApi.getAll().then(response => setEmployees(response.data.data.filter(employee => employee.isActive))).catch(() => { message.warning('Đã tạo nhân viên nhưng chưa tải lại được danh sách.'); }); }} /></Form.Item>
            <Form.Item label="Tham chiếu" style={{ marginBottom: 6, gridArea: 'reference' }}><div style={{ display: 'flex', gap: 4 }}><Form.Item name="reference" style={{ flex: 1, minWidth: 0, marginBottom: 0 }}><Input maxLength={500} placeholder="Mã tham chiếu" /></Form.Item><Button className="ant-btn-square-icon" aria-label="Chọn chứng từ tham chiếu" title="Chọn chứng từ tham chiếu" icon={<SearchOutlined />} onClick={() => { setReferenceSearch(''); setReferenceOpen(true); }} /></div></Form.Item>
            <Form.Item name="sourceDocument" label="Chứng từ gốc" style={{ marginBottom: 6, gridArea: 'sourceDocument' }}><Input maxLength={500} /></Form.Item>
            <Form.Item name="department" label="Phòng ban" style={{ marginBottom: 6, gridArea: 'department' }}><DepartmentSelect placeholder="Chọn hoặc thêm phòng ban" /></Form.Item>
            {activeVoucherType === 'Thu' && (
              <Form.Item name="shopId" label="Sản phẩm" style={{ marginBottom: 6, gridArea: 'shop' }}>
                <UnifiedShopProductSelect
                  shopId={selectedManualShopId || form.getFieldValue('shopId') || ''}
                  productId={selectedManualProductId || ''}
                  placeholder="Chọn sản phẩm"
                  onChange={(pid, sid, prod) => {
                    setSelectedManualShopId(sid || '');
                    setSelectedManualProductId(pid || '');
                    form.setFieldsValue({ shopId: sid || '' });
                    if (prod && !String(form.getFieldValue('note') || '').trim()) {
                      form.setFieldsValue({ note: prod.name });
                    }
                  }}
                />
              </Form.Item>
            )}
            <Form.Item name="status" label="Trạng thái" rules={[{ required: true }]} style={{ marginBottom: 6, gridArea: 'status' }}><Select disabled={Boolean(editingTransaction)} options={[{ label: 'Đã hoàn thành', value: 'Đã hoàn thành' }, { label: 'Chờ duyệt', value: 'Chờ duyệt' }]} /></Form.Item>
            <Form.Item label={activeVoucherType === 'Chi' ? 'Số phiếu chi' : 'Số phiếu thu'} style={{ marginBottom: 6, gridArea: 'code' }}><Input value={editingTransaction?.code || 'Tự cấp khi lưu'} disabled /></Form.Item>
            <Form.Item name="note" label={activeVoucherType === 'Chi' ? 'Lý do chi' : 'Lý do nộp'} style={{ marginBottom: 6, gridArea: 'reason' }}><Input.TextArea rows={1} placeholder="Ghi chú" /></Form.Item>
          </div>

          <div style={{ marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {activeVoucherType === 'Thu' && (
                  <Button
                    htmlType="button"
                    onClick={() => {
                      const next = !splitShopMode;
                      setSplitShopMode(next);
                      if (next && shopAllocations.length === 0) {
                        const amt = Number(form.getFieldValue('amount') || 0);
                        setShopAllocations([{ rowId: crypto.randomUUID(), shopId: form.getFieldValue('shopId') || '', amount: amt, note: '' }]);
                      }
                    }}
                  >
                    {splitShopMode ? 'Gộp về một nguồn thu' : 'Chia nhiều nguồn thu'}
                  </Button>
                )}
                <Button
                  htmlType="button"
                  onClick={async () => {
                    try {
                      const vals = form.getFieldsValue();
                      const res = await alertsApi.validateInline({
                        contextType: 'cash',
                        draft: {
                          transactionType: vals.type,
                          source: vals.source,
                          amount: vals.amount,
                          transactionDate: vals.date,
                          category: vals.category,
                          note: vals.note,
                          shopId: vals.shopId,
                          allocations: splitShopMode ? shopAllocations : [],
                        },
                      });
                      setInlineWarnings(res.data?.warnings || []);
                    } catch {
                      setInlineWarnings([]);
                    }
                  }}
                >
                  Kiểm tra sai sót
                </Button>
              </div>
              {activeVoucherType === 'Thu' && splitShopMode && (
                <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
                  Còn lại chưa phân bổ: {(Math.round(Number(form.getFieldValue('amount') || 0)) - shopAllocations.reduce((s, r) => s + Math.round(Number(r.amount) || 0), 0)).toLocaleString('vi-VN')} đ
                </span>
              )}
            </div>
            {inlineWarnings.map((w, idx) => (
              <Alert
                key={`${w.alertCode}-${idx}`}
                type={w.severity === 'blocker' || w.severity === 'error' ? 'error' : w.severity === 'warning' ? 'warning' : 'info'}
                showIcon
                message={w.title}
                description={w.message}
              />
            ))}
            {activeVoucherType === 'Thu' && splitShopMode && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {shopAllocations.map((line, idx) => (
                  <div key={line.rowId} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ flex: 2, minWidth: 220 }}>
                      <ShopSourceSelect
                        value={line.shopId}
                        onChange={(sid, sObj) => {
                          setShopAllocations((prev) => prev.map((it) => it.rowId === line.rowId ? { ...it, shopId: sid, shopName: sObj?.name || '' } : it));
                        }}
                      />
                    </div>
                    <Input
                      aria-label={`Số tiền phân bổ shop ${idx + 1}`}
                      type="number"
                      min={1}
                      value={line.amount}
                      onChange={(e) => {
                        const nextAmt = Math.round(Number(e.target.value) || 0);
                        setShopAllocations((prev) => prev.map((it) => it.rowId === line.rowId ? { ...it, amount: nextAmt } : it));
                      }}
                      style={{ width: 160 }}
                    />
                    <Input
                      placeholder="Ghi chú phần phân bổ"
                      value={line.note || ''}
                      onChange={(e) => setShopAllocations((prev) => prev.map((it) => it.rowId === line.rowId ? { ...it, note: e.target.value } : it))}
                      style={{ flex: 1, minWidth: 160 }}
                    />
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => setShopAllocations((prev) => prev.filter((it) => it.rowId !== line.rowId))}
                    />
                  </div>
                ))}
                <div>
                  <Button
                    icon={<PlusOutlined />}
                    onClick={() => {
                      const remaining = Math.max(0, Math.round(Number(form.getFieldValue('amount') || 0)) - shopAllocations.reduce((s, r) => s + Math.round(Number(r.amount) || 0), 0));
                      setShopAllocations((prev) => [...prev, { rowId: crypto.randomUUID(), shopId: '', amount: remaining, note: '' }]);
                    }}
                  >
                    Thêm dòng shop
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div style={{ margin: '4px 0 14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}><span style={{ color: 'var(--text-primary, #0F172A)' }}>Hạch toán</span><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>Loại tiền<Form.Item name="currency" style={{ marginBottom: 0 }} rules={[{ required: true }]}><Select style={{ width: 110 }} options={[{ label: 'VND', value: 'VND' }]} /></Form.Item></div></div>
            {!activePostingAccounts.length && <div role="alert" style={{ color: '#92400E', marginBottom: 8 }}>Chưa có tài khoản chi tiết đang sử dụng cho chế độ {accountingRegime || 'kế toán hiện tại'}. Có thể lưu bản nháp; ghi sổ cần danh mục tài khoản hợp lệ.</div>}
            <div style={{ overflowX: 'auto' }}><KTable rowKey="rowId" dataSource={journalLines.map((line, lineIndex) => ({ ...line, lineIndex }))} columns={journalColumns} pagination={{ pageSize: 10, showSizeChanger: true }} disableCache /></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
              <div style={{ display: 'flex', gap: 8 }}><Button icon={<PlusOutlined />} onClick={() => setJournalLines(current => [...current, createDraftJournalLine()])}>Thêm dòng</Button><Button onClick={() => { setJournalLines([]); form.setFieldsValue({ amount: 0 }); }}>Xóa hết dòng</Button></div>
              <span style={{ color: 'var(--text-primary, #0F172A)' }}>Tổng: {(Number(journalLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0)) || 0).toLocaleString('vi-VN')} ₫</span>
            </div>
          </div>

          <div style={{ margin: '12px 0 18px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, color: 'var(--text-secondary, #475569)', fontSize: 13 }}><PaperClipOutlined /> <span style={{ color: 'var(--text-primary, #0F172A)' }}>Đính kèm</span><span>Dung lượng tổng tối đa 5 MB - {savedAttachments.length + attachmentFiles.length} tệp</span></div>
            <input ref={attachmentInputRef} type="file" multiple style={{ display: 'none' }} onChange={event => {
              const incoming = Array.from(event.target.files || []);
              const totalSize = savedAttachments.reduce((sum, file) => sum + Number(file.size || 0), 0) + attachmentFiles.reduce((sum, file) => sum + file.size, 0) + incoming.reduce((sum, file) => sum + file.size, 0);
              if (savedAttachments.length + attachmentFiles.length + incoming.length > 20) message.error('Mỗi phiếu được đính kèm tối đa 20 tệp.');
              else if (totalSize > 5 * 1024 * 1024) message.error('Tổng dung lượng tệp đính kèm tối đa 5 MB.');
              else setAttachmentFiles(current => [...current, ...incoming]);
              event.target.value = '';
            }} />
            <div role="button" tabIndex={0} onClick={() => attachmentInputRef.current?.click()} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') attachmentInputRef.current?.click(); }} onDragOver={event => event.preventDefault()} onDrop={event => {
              event.preventDefault();
              const incoming = Array.from(event.dataTransfer.files);
              const totalSize = savedAttachments.reduce((sum, file) => sum + Number(file.size || 0), 0) + attachmentFiles.reduce((sum, file) => sum + file.size, 0) + incoming.reduce((sum, file) => sum + file.size, 0);
              if (savedAttachments.length + attachmentFiles.length + incoming.length > 20 || totalSize > 5 * 1024 * 1024) message.error('Tệp vượt quá giới hạn 20 tệp hoặc tổng dung lượng 5 MB.');
              else setAttachmentFiles(current => [...current, ...incoming]);
            }} style={{ border: '1px dashed #D9D9D9', borderRadius: 6, padding: '16px 20px', color: 'var(--text-muted, #64748B)', cursor: 'pointer', maxWidth: 500, textAlign: 'center' }}>Kéo/thả tệp vào đây hoặc bấm để chọn</div>
            {[...savedAttachments.map(file => ({ ...file, stored: true as const, file: undefined as File | undefined })), ...attachmentFiles.map(file => ({ id: `local-${file.name}-${file.lastModified}`, name: file.name, size: file.size, stored: false as const, file }))].map(item => {
              const lastModified = item.file?.lastModified;
              return <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 12 }}><PaperClipOutlined /><span>{item.name} - {(item.size / 1024).toFixed(0)} KB</span><Button aria-label={`Bỏ tệp ${item.name}`} onClick={() => item.stored ? setSavedAttachments(current => current.filter(file => file.id !== item.id)) : setAttachmentFiles(current => current.filter(file => !(file.name === item.name && file.lastModified === lastModified)))}>Bỏ</Button></div>;
            })}
          </div>

        </Form>
      </Modal>

      <CRMContactsModule type={activeVoucherType === 'Chi' ? 'supplier' : 'customer'} createDialogOpen={contactCreateOpen} onCreateDialogClose={() => setContactCreateOpen(false)} onCreated={contact => {
        setContacts(current => [...current.filter(item => item.key !== contact.key), contact]);
        const ref = `contact:${contact.key}`;
        setPartyRefValue(ref);
        form.setFieldsValue({ partyRef: ref, recipientOrPayer: contact.name, counterpartyAddress: contact.address || '' });
      }} />

      <Modal title="Chọn chứng từ tham chiếu" open={referenceOpen} onCancel={() => setReferenceOpen(false)} footer={null} width="min(1200px, calc(100vw - 32px))">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Select style={{ width: 180 }} value={referenceType} onChange={value => { setReferenceType(value as typeof referenceType); setReferencePage(1); }} options={[{ label: 'Tất cả chứng từ', value: 'all' }, { label: 'Phiếu thu / chi', value: 'cash' }, { label: 'Bán hàng', value: 'sale' }, { label: 'Mua hàng', value: 'purchase' }, { label: 'Hóa đơn', value: 'invoice' }]} />
          <DatePicker aria-label="Từ ngày" placeholder="Từ ngày" value={referenceFrom} onChange={val => { setReferenceFrom(val); setReferencePage(1); }} style={{ width: 160 }} />
          <DatePicker aria-label="Đến ngày" placeholder="Đến ngày" value={referenceTo} onChange={val => { setReferenceTo(val); setReferencePage(1); }} style={{ width: 160 }} />
          <Input placeholder="Tìm số chứng từ, diễn giải hoặc đối tượng" value={referenceSearch} onChange={event => { setReferenceSearch(event.target.value); setReferencePage(1); }} style={{ width: 300 }} />
        </div>
        <KTable dataSource={referenceRows} loading={referenceLoading} columns={[
          { title: 'Ngày hạch toán', dataIndex: 'date', key: 'date' },
          { title: 'Ngày chứng từ', dataIndex: 'voucherDate', key: 'voucherDate' },
          { title: 'Số chứng từ', dataIndex: 'code', key: 'code' },
          { title: 'Diễn giải', dataIndex: 'category', key: 'category' },
          { title: 'Đối tượng', dataIndex: 'recipientOrPayer', key: 'recipientOrPayer' },
          { title: 'TK Nợ', dataIndex: 'debitAccount', key: 'debitAccount' },
          { title: 'TK Có', dataIndex: 'creditAccount', key: 'creditAccount' },
          { title: 'Số tiền', dataIndex: 'amount', key: 'amount', render: (amount: number) => Number(amount).toLocaleString('vi-VN') },
          { title: '', key: 'select', render: (_: unknown, item: FinanceReferenceRow) => <Button onClick={() => { form.setFieldsValue({ reference: item.code }); setReferenceOpen(false); }}>Chọn</Button> },
        ]} pagination={{
          current: referencePage,
          pageSize: referencePageSize,
          total: referenceTotal,
          showSizeChanger: true,
          onChange: (page, size) => {
            setReferencePage(size !== referencePageSize ? 1 : page);
            setReferencePageSize(size);
          },
        }} disableCache />
      </Modal>

      <Modal
        title={`Thêm loại phiếu ${activeVoucherType === 'Chi' ? 'chi' : 'thu'}`}
        open={categoryModalOpen}
        onCancel={() => { setCategoryModalOpen(false); categoryForm.resetFields(); }}
        footer={null}
        width={420}
      >
        <Form form={categoryForm} layout="vertical" onFinish={handleAddCategory}>
          <Form.Item name="name" label="Tên loại phiếu" rules={[{ required: true, whitespace: true, max: 100, message: 'Hãy nhập tên loại phiếu, tối đa 100 ký tự.' }]}>
            <Input maxLength={100} placeholder="Nhập tên loại phiếu" />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button onClick={() => { setCategoryModalOpen(false); categoryForm.resetFields(); }}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu loại phiếu</Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Chi tiết chứng từ từ sổ thu chi */}
      <Drawer
        title="Chi tiết chứng từ thu chi"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={580}
      >
        {selectedTransaction && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Voucher Header */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 18, color: selectedTransaction.type === 'Thu' ? '#16A34A' : '#DC2626', marginTop: 4 }}>
                    {selectedTransaction.type === 'Thu' ? 'PHIẾU THU TIỀN' : 'PHIẾU CHI TIỀN'} ({selectedTransaction.code})
                  </div>
                </div>
                <Tag color={selectedTransaction.status === 'Đã hoàn thành' ? 'success' : selectedTransaction.status === 'Đã hủy' ? 'error' : 'warning'}>
                  {selectedTransaction.status}
                </Tag>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 6 }}>
                Ngày lập phiếu: <span style={{ color: 'var(--text-primary, #0F172A)' }}>{selectedTransaction.date}</span> - Nguồn: {selectedTransaction.source === 'petty' ? 'Quỹ tiền mặt' : 'Tiền gửi ngân hàng'} - {selectedTransaction.account}
              </div>
            </div>

            {/* Voucher Details */}
            <div>
              <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', marginBottom: 10 }}>
                Nội dung thanh toán và số tiền
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Họ tên người nộp/nhận:</span>
                  <span style={{ color: 'var(--text-primary, #0F172A)' }}>{selectedTransaction.recipientOrPayer}</span>
                </div>
                {selectedTransaction.counterpartyType && selectedTransaction.counterpartyType !== 'other' && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Liên kết danh mục:</span>
                    <span>{selectedTransaction.counterpartyType === 'customer' ? 'Khách hàng' : selectedTransaction.counterpartyType === 'supplier' ? 'Nhà cung cấp' : selectedTransaction.counterpartyType === 'employee' ? 'Nhân viên' : 'Đối tác'}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Lý do thu / chi:</span>
                  <span>{selectedTransaction.category}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6 }}>
                  <span style={{ color: 'var(--text-primary, #0F172A)' }}>Số tiền thanh toán:</span>
                  <span style={{ color: selectedTransaction.type === 'Thu' ? '#16A34A' : '#DC2626', fontSize: 17 }}>
                    {(Number(selectedTransaction.amount) || 0).toLocaleString('vi-VN')} ₫
                  </span>
                </div>
                {(selectedTransaction.type === 'Thu' || selectedTransaction.shopWarning) && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Nguồn thu:</span>
                    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {(selectedTransaction.shopName || selectedTransaction.shopCode) && (
                        <Tag color={selectedTransaction.shopWarningLevel === 'error' ? 'error' : 'cyan'}>
                          {formatShopSourceLabel(selectedTransaction.shopCode, selectedTransaction.shopName)}
                        </Tag>
                      )}
                      {selectedTransaction.shopWarning && (
                        <Tag color={selectedTransaction.shopWarningLevel === 'error' ? 'error' : 'warning'}>
                          {selectedTransaction.shopWarning}
                        </Tag>
                      )}
                    </span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Ghi chú:</span>
                  <span>{selectedTransaction.note || 'Không có'}</span>
                </div>
                {selectedTransaction.reference && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Chứng từ tham chiếu:</span>
                    <span>{selectedTransaction.reference}</span>
                  </div>
                )}
                {selectedTransaction.sourceDocument && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Chứng từ gốc:</span>
                    <span>{selectedTransaction.sourceDocument}</span>
                  </div>
                )}
              </div>
            </div>

            {/* 360° Linked Accounting & Source Documents */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
              <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>Liên kết 360° (Sổ cái, chứng từ nguồn, hạch toán)</div>
              {tx360.loading && <div style={{ color: 'var(--text-muted, #64748B)' }}>Đang tải dữ liệu liên kết...</div>}
              <div>
                <span style={{ color: 'var(--text-muted, #64748B)' }}>Bút toán sổ cái liên kết: </span>
                {tx360.glEntries.length === 0 ? (
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Chưa ghi bút toán sổ cái riêng</span>
                ) : tx360.glEntries.map((gl: any) => (
                  <Tag key={gl.key || gl.id || gl.code} color="cyan">{gl.code || gl.reference} - {gl.status || 'Đã ghi sổ cái'}</Tag>
                ))}
              </div>
              <div>
                <span style={{ color: 'var(--text-muted, #64748B)' }}>Chứng từ mua/bán/hóa đơn gốc: </span>
                {tx360.linkedDocs.length === 0 ? (
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Không có chứng từ gốc liên kết</span>
                ) : tx360.linkedDocs.map((doc: any) => (
                  <Tag key={doc.id || doc.code} color="blue">{doc.code} - {Number(doc.amount || 0).toLocaleString('vi-VN')} ₫</Tag>
                ))}
              </div>
              {Array.isArray(selectedTransaction.journalLines) && selectedTransaction.journalLines.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ color: 'var(--text-muted, #64748B)' }}>Chi tiết định khoản ({selectedTransaction.journalLines.length} dòng):</div>
                  {selectedTransaction.journalLines.map((line: any, idx: number) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                      <span>Nợ {line.debitAccount || '-'} / Có {line.creditAccount || '-'} - {line.description || ''}</span>
                      <span>{Number(line.amount || 0).toLocaleString('vi-VN')} ₫</span>
                    </div>
                  ))}
                </div>
              )}
              {Array.isArray(selectedTransaction.attachments) && selectedTransaction.attachments.length > 0 && (
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Tệp đính kèm: </span>
                  {selectedTransaction.attachments.map((file: any) => (
                    <Tag key={file.id || file.name}>{file.name}</Tag>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {selectedTransaction.status === 'Chờ duyệt' && !selectedTransaction.code.startsWith('AUTO-') && !selectedTransaction.code.startsWith('TRF-') && (
                <Button type="primary" icon={<CheckOutlined />} onClick={() => handleApprove(selectedTransaction)}>
                  Ghi sổ
                </Button>
              )}
              {selectedTransaction.status !== 'Đã hủy' && !selectedTransaction.code.startsWith('AUTO-') && !selectedTransaction.code.startsWith('TRF-') && (
                <Button icon={<EditOutlined />} onClick={() => openEditForm(selectedTransaction)}>
                  Sửa phiếu
                </Button>
              )}
              {selectedTransaction.status !== 'Đã hủy' && (
                <Button icon={<PrinterOutlined />} onClick={() => void handlePrint(selectedTransaction)}>
                  In phiếu
                </Button>
              )}
              {selectedTransaction.status !== 'Đã hủy' && (
                <Button danger icon={<DeleteOutlined />} onClick={() => handleDelete(selectedTransaction)}>
                  Hủy phiếu
                </Button>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <BankCashSyncModal
        open={autoSyncState.open}
        transferType={autoSyncState.transferType}
        bankAccountId={autoSyncState.bankAccountId}
        onClose={() => setAutoSyncState((prev) => ({ ...prev, open: false }))}
        onPosted={async () => {
          await loadData();
          void financePaymentAccountsApi.getAccounts().then((response) => {
            if (Array.isArray(response.data?.accounts)) setCashAccounts(response.data.accounts);
          }).catch(() => {});
          void dataService.refreshGenericData('finance_general_ledger').catch(() => {});
        }}
        onOpenSettings={(tab) => {
          setAutoSyncState((prev) => ({ ...prev, open: false }));
          navigate(tab ? `/admin/finance/cash/settings?tab=${tab}` : '/admin/finance/cash/settings');
        }}
      />
    </div>
  );
};

export interface BankCashSyncModalProps {
  open: boolean;
  onClose: () => void;
  transferType?: 'all' | 'in' | 'out';
  bankAccountId?: string;
  onPosted?: () => void | Promise<void>;
  onOpenSettings?: (tab?: string) => void;
}

export const BankCashSyncModal: React.FC<BankCashSyncModalProps> = ({
  open,
  onClose,
  transferType = 'in',
  bankAccountId,
  onPosted,
  onOpenSettings,
}) => {
  const navigate = useNavigate();
  const [autoSyncLoading, setAutoSyncLoading] = useState(false);
  const [autoSyncSubmitting, setAutoSyncSubmitting] = useState(false);
  const [bankSyncSummaries, setBankSyncSummaries] = useState<TaxHubBankCashSummaryItem[]>([]);
  const [selectedSyncBankId, setSelectedSyncBankId] = useState<string>('');
  const [autoPostMode, setAutoPostMode] = useState<'auto' | 'manual'>('auto');
  const [batchFilters, setBatchFilters] = useState<BankCashBatchFilterState>(DEFAULT_BANK_CASH_BATCH_FILTER);
  const [batchVoucherStatus, setBatchVoucherStatus] = useState<'auto' | 'Đã hoàn thành' | 'Chờ duyệt'>('auto');
  const [batchDepartment, setBatchDepartment] = useState('');
  const [batchStaffEmployeeId, setBatchStaffEmployeeId] = useState('');
  const [autoSyncPreview, setAutoSyncPreview] = useState<TaxHubUnpostedBankCashItem[]>([]);
  const autoSyncInitialMapRef = useRef<Map<string, TaxHubUnpostedBankCashItem>>(new Map());
  const autoSyncEditedMapRef = useRef<Map<string, TaxHubUnpostedBankCashItem>>(new Map());
  const selectedBatchRowMapRef = useRef<Map<string, TaxHubUnpostedBankCashItem>>(new Map());
  const autoSyncRequestIdRef = useRef(0);
  const [batchTotalFiltered, setBatchTotalFiltered] = useState(0);
  const [batchTotalUnfiltered, setBatchTotalUnfiltered] = useState(0);
  const [batchServerCategories, setBatchServerCategories] = useState<string[]>([]);
  const [batchFilteredSummary, setBatchFilteredSummary] = useState<{ totalInVnd: number; totalOutVnd: number }>({ totalInVnd: 0, totalOutVnd: 0 });
  const [unfilteredDirCounts, setUnfilteredDirCounts] = useState<{ in: number; out: number }>({ in: 0, out: 0 });
  const [autoSyncAccountingCtx, setAutoSyncAccountingCtx] = useState<TaxHubUnpostedBankPreviewResponse['accountingContext'] | null>(null);
  const [autoSyncBankInfo, setAutoSyncBankInfo] = useState<TaxHubUnpostedBankPreviewResponse['bankAccount'] | null>(null);
  const [reconcilingWebInModal, setReconcilingWebInModal] = useState(false);
  const batchTableSectionRef = useRef<HTMLDivElement>(null);
  const [selectedBatchKeys, setSelectedBatchKeys] = useState<string[]>([]);
  const [batchPage, setBatchPage] = useState(1);
  const [batchPageSize, setBatchPageSize] = useState(20);
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkCounterAccount, setBulkCounterAccount] = useState('');
  const [bulkRecipient, setBulkRecipient] = useState('');
  const [bulkDescription, setBulkDescription] = useState('');
  const [bulkBusiness, setBulkBusiness] = useState('');
  const [bulkShopId, setBulkShopId] = useState('');
  const [bulkShopMeta, setBulkShopMeta] = useState<{ code: string; name: string } | null>(null);
  const [bulkProductId, setBulkProductId] = useState('');
  const [bulkProductMeta, setBulkProductMeta] = useState<{ code: string; name: string } | null>(null);
  const [cashCategories, setCashCategories] = useState<Record<'Thu' | 'Chi', string[]>>({ Thu: [], Chi: [] });
  const [chartAccounts, setChartAccounts] = useState<FinanceChartAccount[]>([]);
  const [accountingRegime, setAccountingRegime] = useState('');
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [syncCategoryModalOpen, setSyncCategoryModalOpen] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [showBulkAssign, setShowBulkAssign] = useState(false);
  const [syncCategoryForm] = Form.useForm();
  const skipFilterEffectRef = useRef(false);
  const wasOpenRef = useRef(false);

  const selectedSyncBank = bankSyncSummaries.find((b) => b.id === selectedSyncBankId) || bankSyncSummaries[0] || null;
  const activePostingAccounts = useMemo(
    () => chartAccounts.filter((account) =>
      account.accountingRegime === accountingRegime
      && account.status === 'Đang sử dụng'
      && !chartAccounts.some((child) => child.accountingRegime === accountingRegime && child.parentCode === account.code),
    ),
    [chartAccounts, accountingRegime],
  );

  const loadCategories = async () => {
    try {
      const [income, expense] = await Promise.all([
        financeCashApi.getCategories('Thu'),
        financeCashApi.getCategories('Chi'),
      ]);
      if (Array.isArray(income.data?.data) && Array.isArray(expense.data?.data)) {
        setCashCategories({ Thu: income.data.data, Chi: expense.data.data });
      }
    } catch {
      // ignore transient error inside sync dialog
    }
  };

  const loadBankSyncSummary = async (preferredBankId?: string): Promise<string> => {
    try {
      const { data: res } = await taxHubApi.getBankCashSyncSummary(preferredBankId || selectedSyncBankId || undefined);
      const list = Array.isArray(res?.bankAccounts) ? res.bankAccounts : [];
      setBankSyncSummaries(list);
      const nextId = (preferredBankId && list.some((b) => b.id === preferredBankId) ? preferredBankId : '')
        || (selectedSyncBankId && list.some((b) => b.id === selectedSyncBankId) ? selectedSyncBankId : '')
        || list[0]?.id
        || '';
      if (nextId) setSelectedSyncBankId(nextId);
      setAutoPostMode(res?.autoPostCashTransactions ? 'auto' : 'manual');
      return nextId;
    } catch {
      setBankSyncSummaries([]);
      return '';
    }
  };

  const evaluateBatchRowLaw = (
    item: TaxHubUnpostedBankCashItem,
    ctx: TaxHubUnpostedBankPreviewResponse['accountingContext'] | null = autoSyncAccountingCtx,
  ): { ok: boolean; errors: string[] } => {
    const errors: string[] = [];
    const regime = ctx?.regime || 'TT99';
    const validOptionsList = ctx?.validPostingOptions || [];
    const validSet = new Set(validOptionsList.map((o) => o.code.toUpperCase()));
    const describeInvalidLeaf = (sideLabel: string, code: string) => {
      const childHints = validOptionsList
        .filter((o) => String(o.code || '').toUpperCase().startsWith(code) && String(o.code || '').toUpperCase() !== code)
        .slice(0, 4)
        .map((o) => `${o.code} - ${o.name}`);
      if (childHints.length > 0) {
        return `${sideLabel} ${code} là tài khoản tổng hợp, hãy chọn tài khoản chi tiết: ${childHints.join('; ')}.`;
      }
      return `${sideLabel} ${code} không thuộc tài khoản chi tiết ${regime}.`;
    };
    const cashPrefix = regime === 'TT132' ? '1112' : '112';
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    if (!item.date || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) errors.push('Ngày hạch toán phải đúng định dạng.');
    else if (item.date > todayStr) errors.push('Ngày hạch toán không được ở tương lai.');
    if (!String(item.category || '').trim()) errors.push('Thiếu loại phiếu thu chi.');
    if (!String(item.recipientOrPayer || '').trim()) errors.push('Thiếu đối tượng nộp hoặc nhận.');
    if (!String(item.description || '').trim()) errors.push('Thiếu diễn giải hạch toán.');
    const debit = String(item.debitAccount || '').replace(/^TK\s*/i, '').trim().toUpperCase();
    const credit = String(item.creditAccount || '').replace(/^TK\s*/i, '').trim().toUpperCase();
    if (!/^\d{3,6}$/.test(debit) || !/^\d{3,6}$/.test(credit)) {
      errors.push('TK Nợ và TK Có phải là mã tài khoản hợp lệ.');
    } else {
      if (debit === credit) errors.push('TK Nợ và TK Có không được trùng nhau.');
      if (validSet.size > 0) {
        if (!validSet.has(debit)) errors.push(describeInvalidLeaf('TK Nợ', debit));
        if (!validSet.has(credit)) errors.push(describeInvalidLeaf('TK Có', credit));
      }
      if (item.voucherType === 'Thu' && !debit.startsWith(cashPrefix)) {
        errors.push(`Phiếu Thu bắt buộc hạch toán TK Nợ nhóm ${cashPrefix}.`);
      }
      if (item.voucherType === 'Chi' && !credit.startsWith(cashPrefix)) {
        errors.push(`Phiếu Chi bắt buộc hạch toán TK Có nhóm ${cashPrefix}.`);
      }
    }
    return { ok: errors.length === 0, errors };
  };

  const updateBatchFilter = <K extends keyof BankCashBatchFilterState>(
    key: K,
    value: BankCashBatchFilterState[K],
  ) => {
    setBatchFilters((prev) => ({ ...prev, [key]: value }));
    setBatchPage(1);
  };

  const resetAllBatchFilters = () => {
    setBatchFilters((prev) => ({ ...DEFAULT_BANK_CASH_BATCH_FILTER, transferType: prev.transferType === 'out' ? 'out' : 'in' }));
    setBatchPage(1);
  };

  const selectedBatchKeySet = useMemo(() => new Set(selectedBatchKeys), [selectedBatchKeys]);

  const displayedBatchRows = useMemo(() => {
    if (batchFilters.onlySelected) {
      const selectedList = selectedBatchKeys
        .map((id) => autoSyncEditedMapRef.current.get(id) || selectedBatchRowMapRef.current.get(id) || autoSyncPreview.find((r) => r.bankTxId === id))
        .filter((r): r is TaxHubUnpostedBankCashItem => Boolean(r));
      const filteredSel = filterAndSortBankCashBatch(selectedList, batchFilters, selectedBatchKeySet);
      const start = (batchPage - 1) * batchPageSize;
      return filteredSel.slice(start, start + batchPageSize);
    }
    return autoSyncPreview;
  }, [autoSyncPreview, batchFilters, selectedBatchKeys, selectedBatchKeySet, batchPage, batchPageSize]);

  const buildPreviewParamsFromFilters = (
    targetBankId: string,
    filters: BankCashBatchFilterState,
    page: number,
    limit: number,
    syncGatewayFirst = false,
  ) => {
    const minAmt = parseNumericFilterInput(filters.minAmount);
    const maxAmt = parseNumericFilterInput(filters.maxAmount);
    return {
      bankAccountId: targetBankId || undefined,
      syncGatewayFirst,
      page,
      limit,
      transferType: filters.transferType !== 'all' ? filters.transferType : undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      contentQuery: filters.contentQuery.trim() || undefined,
      contentMode: filters.contentMode !== 'include' ? filters.contentMode : undefined,
      counterpartyQuery: filters.counterpartyQuery.trim() || undefined,
      minAmount: minAmt !== null ? minAmt : undefined,
      maxAmount: maxAmt !== null ? maxAmt : undefined,
      invoiceFilter: filters.invoiceFilter !== 'all' ? filters.invoiceFilter : undefined,
      legalFilter: filters.legalFilter !== 'all' ? filters.legalFilter : undefined,
      sourceFilter: filters.sourceFilter && filters.sourceFilter !== 'all' ? filters.sourceFilter : undefined,
      categoryFilter: filters.categoryFilter.trim() || undefined,
      shopId: filters.shopFilter || undefined,
      sortBy: filters.sortBy || 'date_desc',
    };
  };

  const loadAutoSyncPreview = async (options?: {
    bankId?: string;
    syncGatewayFirst?: boolean;
    page?: number;
    pageSize?: number;
    filters?: BankCashBatchFilterState;
    resetSelection?: boolean;
    autoSwitchEmptyDirection?: boolean;
  }) => {
    const requestId = ++autoSyncRequestIdRef.current;
    setAutoSyncLoading(true);
    try {
      const targetBankId = options?.bankId !== undefined ? options.bankId : selectedSyncBankId;
      const targetFilters = options?.filters ?? batchFilters;
      const targetPage = options?.page ?? batchPage;
      const targetSize = options?.pageSize ?? batchPageSize;

      const { data: res } = await taxHubApi.getUnpostedBankPreview(
        buildPreviewParamsFromFilters(targetBankId, targetFilters, targetPage, targetSize, Boolean(options?.syncGatewayFirst)),
      );
      if (requestId !== autoSyncRequestIdRef.current) return 0;

      const inCnt = Number(res.summary?.unfilteredInCount ?? (targetFilters.transferType === 'in' ? (res.pagination?.total ?? 0) : 0));
      const outCnt = Number(res.summary?.unfilteredOutCount ?? (targetFilters.transferType === 'out' ? (res.pagination?.total ?? 0) : 0));
      setUnfilteredDirCounts({ in: inCnt, out: outCnt });

      if (options?.autoSwitchEmptyDirection) {
        const curDir: 'in' | 'out' = targetFilters.transferType === 'out' ? 'out' : 'in';
        if (curDir === 'in' && inCnt === 0 && outCnt > 0) {
          const nextFilters: BankCashBatchFilterState = { ...targetFilters, transferType: 'out', shopFilter: '' };
          skipFilterEffectRef.current = true;
          setBatchFilters(nextFilters);
          return await loadAutoSyncPreview({
            bankId: targetBankId,
            page: 1,
            pageSize: targetSize,
            filters: nextFilters,
            resetSelection: options.resetSelection,
            autoSwitchEmptyDirection: false,
          });
        }
        if (curDir === 'out' && outCnt === 0 && inCnt > 0) {
          const nextFilters: BankCashBatchFilterState = { ...targetFilters, transferType: 'in' };
          skipFilterEffectRef.current = true;
          setBatchFilters(nextFilters);
          return await loadAutoSyncPreview({
            bankId: targetBankId,
            page: 1,
            pageSize: targetSize,
            filters: nextFilters,
            resetSelection: options.resetSelection,
            autoSwitchEmptyDirection: false,
          });
        }
      }

      if (res.gatewaySync?.error) {
        message.warning(`Chưa lấy thêm sao kê từ API ngân hàng: ${res.gatewaySync.error}`);
      } else if (options?.syncGatewayFirst && res.gatewaySync) {
        message.success(`Đã lấy ${res.gatewaySync.fetched || 0} giao dịch từ ngân hàng (thêm mới ${res.gatewaySync.imported || 0}).`);
      }

      if (options?.resetSelection) {
        autoSyncInitialMapRef.current = new Map();
        autoSyncEditedMapRef.current = new Map();
        selectedBatchRowMapRef.current = new Map();
        setSelectedBatchKeys([]);
      }

      const defaultInDebit = res.accountingContext?.regime === 'TT132' ? '1112' : '1121';
      const rawRows = Array.isArray(res.items) ? res.items : [];
      const mergedRows = rawRows.map((r) => {
        const normalizedRow = (r.voucherType === 'Thu' && !String(r.debitAccount || '').trim())
          ? { ...r, debitAccount: String(res.bankAccount?.ledgerAccountCode || defaultInDebit) }
          : r;
        if (!autoSyncInitialMapRef.current.has(normalizedRow.bankTxId)) {
          autoSyncInitialMapRef.current.set(normalizedRow.bankTxId, { ...normalizedRow });
        }
        const edited = autoSyncEditedMapRef.current.get(normalizedRow.bankTxId);
        return edited ? { ...edited } : normalizedRow;
      });

      setAutoSyncBankInfo(res.bankAccount || null);
      setAutoSyncAccountingCtx(res.accountingContext || null);
      setAutoSyncPreview(mergedRows);
      setBatchTotalFiltered(Number(res.pagination?.total ?? res.totalUnposted ?? mergedRows.length));
      setBatchTotalUnfiltered(Number(res.totalUnfiltered ?? res.totalUnposted ?? mergedRows.length));
      setBatchServerCategories(Array.isArray(res.availableCategories) ? res.availableCategories : []);
      setBatchFilteredSummary({
        totalInVnd: Number(res.summary?.totalInVnd ?? 0),
        totalOutVnd: Number(res.summary?.totalOutVnd ?? 0),
      });
      setBatchPage(Number(res.pagination?.page || targetPage));
      setBatchPageSize(Number(res.pagination?.pageSize || targetSize));
      return Number(res.totalUnfiltered ?? res.totalUnposted ?? mergedRows.length);
    } catch (error: any) {
      if (requestId !== autoSyncRequestIdRef.current) return 0;
      setAutoSyncPreview([]);
      setBatchTotalFiltered(0);
      setBatchTotalUnfiltered(0);
      message.error(error?.response?.data?.message || 'Không tải được bảng kê thu chi ngân hàng.');
      return 0;
    } finally {
      if (requestId === autoSyncRequestIdRef.current) {
        setAutoSyncLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    if (!justOpened) return;

    const normalizedTransfer: 'in' | 'out' = transferType === 'out' ? 'out' : 'in';
    const initialFilters: BankCashBatchFilterState = {
      ...DEFAULT_BANK_CASH_BATCH_FILTER,
      transferType: normalizedTransfer,
    };
    skipFilterEffectRef.current = true;
    setBatchFilters(initialFilters);
    setSelectedBatchKeys([]);
    autoSyncInitialMapRef.current = new Map();
    autoSyncEditedMapRef.current = new Map();
    selectedBatchRowMapRef.current = new Map();
    setBatchPage(1);
    setAutoSyncLoading(true);

    void (async () => {
      if (cashCategories.Thu.length === 0 && cashCategories.Chi.length === 0) {
        void loadCategories();
      }
      if (employees.length === 0) {
        void employeesApi.getAll().then((response) => setEmployees(response.data.data.filter((e) => e.isActive))).catch(() => {});
      }
      if (chartAccounts.length === 0) {
        const cached = dataService.getGenericData('finance_chart_of_accounts');
        if (Array.isArray(cached) && cached.length > 0) setChartAccounts(cached);
        else void dataService.refreshGenericData('finance_chart_of_accounts').then((rows) => { if (Array.isArray(rows)) setChartAccounts(rows); }).catch(() => {});
      }
      if (!accountingRegime) {
        void systemApi.getCompanyProfile().then(({ data: r }) => setAccountingRegime(String(r.profile?.accountingRegime || ''))).catch(() => {});
      }
      const resolvedBankId = await loadBankSyncSummary(bankAccountId);
      await loadAutoSyncPreview({
        bankId: bankAccountId || resolvedBankId || undefined,
        page: 1,
        pageSize: batchPageSize,
        filters: initialFilters,
        resetSelection: true,
        autoSwitchEmptyDirection: true,
      });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, transferType, bankAccountId]);

  useEffect(() => {
    if (!open || batchFilters.onlySelected) return;
    if (skipFilterEffectRef.current) {
      skipFilterEffectRef.current = false;
      return;
    }
    const isTextFilter = Boolean(batchFilters.contentQuery || batchFilters.counterpartyQuery || batchFilters.minAmount || batchFilters.maxAmount);
    const timer = setTimeout(() => {
      void loadAutoSyncPreview({ page: 1, pageSize: batchPageSize, filters: batchFilters });
    }, isTextFilter ? 280 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    batchFilters.transferType,
    batchFilters.dateFrom,
    batchFilters.dateTo,
    batchFilters.contentQuery,
    batchFilters.contentMode,
    batchFilters.counterpartyQuery,
    batchFilters.minAmount,
    batchFilters.maxAmount,
    batchFilters.invoiceFilter,
    batchFilters.legalFilter,
    batchFilters.sourceFilter,
    batchFilters.categoryFilter,
    batchFilters.shopFilter,
    batchFilters.sortBy,
    batchFilters.onlySelected,
  ]);

  const handleApplyBatchSearch = async () => {
    setBatchPage(1);
    if (!batchFilters.onlySelected) {
      await loadAutoSyncPreview({ page: 1, pageSize: batchPageSize, filters: batchFilters });
    }
    batchTableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const updateBatchPreviewRow = (bankTxId: string, patch: Partial<TaxHubUnpostedBankCashItem>) => {
    setAutoSyncPreview((prev) => prev.map((row) => {
      if (row.bankTxId !== bankTxId) return row;
      const updated = { ...row, ...patch };
      const check = evaluateBatchRowLaw(updated);
      const finalRow = { ...updated, legalOk: check.ok, legalErrors: check.errors };
      autoSyncEditedMapRef.current.set(bankTxId, finalRow);
      if (selectedBatchRowMapRef.current.has(bankTxId)) {
        selectedBatchRowMapRef.current.set(bankTxId, finalRow);
      }
      return finalRow;
    }));
  };

  const applyBulkMappingToSelected = () => {
    const keySet = new Set(selectedBatchKeys);
    if (!keySet.size) {
      message.warning('Hãy tích chọn ít nhất 1 dòng trong bảng để gán nhanh.');
      return;
    }
    if (
      !bulkCategory.trim()
      && !bulkCounterAccount.trim()
      && !bulkRecipient.trim()
      && !bulkDescription.trim()
      && !bulkBusiness.trim()
      && !bulkShopId
      && !bulkProductId
    ) {
      message.warning('Hãy nhập hoặc chọn ít nhất 1 thông tin cần gán nhanh.');
      return;
    }
    const regime = autoSyncAccountingCtx?.regime || 'TT99';
    const cashPrefix = regime === 'TT132' ? '1112' : '112';
    const transformRow = (row: TaxHubUnpostedBankCashItem) => {
      const next = { ...row };
      if (bulkCategory.trim()) next.category = bulkCategory.trim();
      if (bulkShopId && next.voucherType === 'Thu') {
        next.shopId = bulkShopId;
        next.shopCode = bulkShopMeta?.code || next.shopCode || '';
        next.shopName = bulkShopMeta?.name || next.shopName || '';
      }
      if (bulkProductId && next.voucherType === 'Thu') {
        next.matchedProductId = bulkProductId;
        next.matchedProductCode = bulkProductMeta?.code || next.matchedProductCode || '';
        next.matchedProductName = bulkProductMeta?.name || next.matchedProductName || '';
      }
      if (bulkRecipient.trim()) {
        next.recipientOrPayer = bulkRecipient.trim();
        next.payerName = bulkRecipient.trim();
      }
      if (bulkDescription.trim()) {
        next.description = renderQuickDescriptionTemplate(bulkDescription, next);
      }
      if (bulkBusiness.trim()) next.business = bulkBusiness.trim();
      if (bulkCounterAccount.trim()) {
        const cleanAcc = bulkCounterAccount.trim().toUpperCase();
        if (next.voucherType === 'Thu') next.creditAccount = cleanAcc;
        else next.debitAccount = cleanAcc;
        if (next.voucherType === 'Thu' && !next.debitAccount.startsWith(cashPrefix)) {
          next.debitAccount = autoSyncBankInfo?.ledgerAccountCode || (regime === 'TT132' ? '1112' : '1121');
        }
        if (next.voucherType === 'Chi' && !next.creditAccount.startsWith(cashPrefix)) {
          next.creditAccount = autoSyncBankInfo?.ledgerAccountCode || (regime === 'TT132' ? '1112' : '1121');
        }
      }
      const check = evaluateBatchRowLaw(next);
      return { ...next, legalOk: check.ok, legalErrors: check.errors };
    };

    for (const id of keySet) {
      const existing = autoSyncEditedMapRef.current.get(id) || selectedBatchRowMapRef.current.get(id) || autoSyncPreview.find((r) => r.bankTxId === id);
      if (existing) {
        const mapped = transformRow(existing);
        autoSyncEditedMapRef.current.set(id, mapped);
        selectedBatchRowMapRef.current.set(id, mapped);
      }
    }
    setAutoSyncPreview((prev) => prev.map((row) => (keySet.has(row.bankTxId) ? (autoSyncEditedMapRef.current.get(row.bankTxId) || row) : row)));
    message.success(`Đã áp dụng gán nhanh cho ${(Number(keySet.size) || 0).toLocaleString('vi-VN')} dòng đã chọn.`);
  };

  const resetSelectedBatchRowsToDefault = () => {
    const keySet = new Set(selectedBatchKeys);
    if (!keySet.size) {
      message.warning('Hãy tích chọn ít nhất 1 dòng cần khôi phục mặc định.');
      return;
    }
    const initialMap = autoSyncInitialMapRef.current;
    for (const id of keySet) {
      autoSyncEditedMapRef.current.delete(id);
      const original = initialMap.get(id);
      if (original && selectedBatchRowMapRef.current.has(id)) {
        selectedBatchRowMapRef.current.set(id, { ...original });
      }
    }
    setAutoSyncPreview((prev) => prev.map((row) => {
      if (!keySet.has(row.bankTxId)) return row;
      const original = initialMap.get(row.bankTxId);
      return original ? { ...original } : row;
    }));
    message.success(`Đã khôi phục gợi ý hạch toán mặc định cho ${(Number(keySet.size) || 0).toLocaleString('vi-VN')} dòng.`);
  };

  const handleExportBatchExcel = async () => {
    let targetRows: TaxHubUnpostedBankCashItem[] = [];
    if (selectedBatchKeys.length > 0) {
      targetRows = selectedBatchKeys
        .map((id) => autoSyncEditedMapRef.current.get(id) || selectedBatchRowMapRef.current.get(id) || autoSyncPreview.find((r) => r.bankTxId === id))
        .filter((r): r is TaxHubUnpostedBankCashItem => Boolean(r));
    } else if (batchTotalFiltered <= autoSyncPreview.length) {
      targetRows = autoSyncPreview;
    } else {
      try {
        const { data: res } = await taxHubApi.getUnpostedBankPreview(
          buildPreviewParamsFromFilters(selectedSyncBankId, batchFilters, 1, Math.min(100000, Math.max(batchTotalFiltered, 100))),
        );
        targetRows = (res.items || []).map((r) => autoSyncEditedMapRef.current.get(r.bankTxId) || r);
      } catch {
        targetRows = autoSyncPreview;
      }
    }
    if (!targetRows.length) {
      message.warning('Không có dòng thu chi ngân hàng nào để xuất tệp.');
      return;
    }
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    const headers = [
      'STT',
      'Mã giao dịch ngân hàng',
      'Loại phiếu',
      'Loại giao dịch',
      'Ngày hạch toán',
      'Ngày chứng từ',
      'Đối tượng nộp nhận',
      'Loại phiếu thu chi',
      'Diễn giải hạch toán',
      'Nội dung chuyển tiền gốc',
      'TK Nợ',
      'TK Có',
      'Số tiền (VND)',
      'Nguồn thu',
      'Nghiệp vụ',
      'Chứng từ gốc',
      'Hóa đơn liên kết',
      'Tài khoản ngân hàng',
      'Tình trạng hợp lệ',
    ];
    const rows = targetRows.map((item, idx) => [
      idx + 1,
      item.reference || item.paymentCode || item.referenceCode || item.bankTxId,
      item.voucherType === 'Thu' ? 'Phiếu Thu NH' : 'Phiếu Chi NH',
      item.voucherType,
      item.date,
      item.voucherDate || item.date,
      item.recipientOrPayer,
      item.category,
      item.description,
      item.content || '',
      item.debitAccount,
      item.creditAccount,
      Number(item.amount || 0),
      formatShopSourceLabel(item.shopCode, item.shopName) || item.shopId || '',
      item.business,
      item.sourceDocument,
      item.invoiceNumber ? `${item.invoiceNumber} (${item.invoiceRef})` : '',
      item.bankAccountName,
      item.legalOk ? 'Hợp lệ' : item.legalErrors.join('; '),
    ]);
    downloadFile(`Thu_chi_ngan_hang_${todayStr}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
    message.success(`Đã xuất nhanh ${(Number(targetRows.length) || 0).toLocaleString('vi-VN')} dòng thu chi ra tệp Excel.`);
  };

  const handleSaveAutoPostPreference = async () => {
    setAutoSyncSubmitting(true);
    try {
      const autoVal = autoPostMode === 'auto';
      if (selectedSyncBank?.provider === 'pay2s') {
        await taxHubApi.savePay2SConfig({ autoPostCashTransactions: autoVal });
      } else if (selectedSyncBank?.provider === 'sepay') {
        await taxHubApi.saveSePayConfig({ autoPostCashTransactions: autoVal });
      } else {
        await Promise.all([
          taxHubApi.saveSePayConfig({ autoPostCashTransactions: autoVal }),
          taxHubApi.savePay2SConfig({ autoPostCashTransactions: autoVal }),
        ]);
      }
      message.success(autoVal ? 'Đã bật tự động ghi thu chi khi ngân hàng có giao dịch mới.' : 'Đã chuyển sang chế độ ghi thu chi thủ công.');
      await loadBankSyncSummary(selectedSyncBankId);
      if (getDialogAutoCloseEnabled()) {
        onClose();
      }
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không lưu được cấu hình thu chi tự động.');
    } finally {
      setAutoSyncSubmitting(false);
    }
  };

  const handleSyncBankToCashNow = async () => {
    if (!selectedSyncBankId) {
      message.warning('Hãy chọn tài khoản ngân hàng cần đồng bộ.');
      return;
    }
    const chosenItems = selectedBatchKeys
      .map((id) => autoSyncEditedMapRef.current.get(id) || selectedBatchRowMapRef.current.get(id) || autoSyncPreview.find((item) => item.bankTxId === id))
      .filter((item): item is TaxHubUnpostedBankCashItem => Boolean(item));
    if (!chosenItems.length) {
      message.warning('Hãy chọn ít nhất 1 dòng thu chi trong bảng để ghi sổ.');
      return;
    }
    const invalidChosen = chosenItems.filter((item) => !item.legalOk);
    if (invalidChosen.length > 0) {
      message.error(`Có ${invalidChosen.length} dòng thiếu hoặc sai thông tin hạch toán (${invalidChosen[0].legalErrors[0] || 'Kiểm tra lại TK Nợ/Có'}).`);
      return;
    }

    const staffEmp = batchStaffEmployeeId ? employees.find((e) => e.id === batchStaffEmployeeId) : undefined;
    const staffCode = staffEmp ? (staffEmp.employeeCode || staffEmp.code || '') : '';
    const enrichedItems = chosenItems.map((item) => ({
      ...item,
      department: batchDepartment || item.department || '',
      staffEmployeeCode: staffCode || item.staffEmployeeCode || '',
      status: batchVoucherStatus === 'auto' ? (item.status || 'Đã hoàn thành') : batchVoucherStatus,
    }));

    setAutoSyncSubmitting(true);
    let totalPosted = 0;
    let totalSkipped = 0;
    try {
      let totalDraftEInvoices = 0;
      let totalSalesDocs = 0;
      const chunkSize = 400;
      for (let i = 0; i < enrichedItems.length; i += chunkSize) {
        const chunk = enrichedItems.slice(i, i + chunkSize);
        const { data: res } = await taxHubApi.postBankTransactionsToCash({
          bankAccountId: selectedSyncBankId,
          items: chunk,
          defaultStatus: batchVoucherStatus === 'Chờ duyệt' ? 'Chờ duyệt' : 'Đã hoàn thành',
          autoPostCashTransactions: autoPostMode === 'auto',
        });
        totalPosted += Number(res.postedCount || 0);
        totalSkipped += Number(res.skippedCount || 0);
        totalSalesDocs += Number((res as any).salesDocCreatedCount || 0);
        totalDraftEInvoices += Number((res as any).draftEInvoiceCreatedCount || 0);
      }
      const syncParts: string[] = [];
      if (totalSalesDocs > 0) syncParts.push(`${totalSalesDocs.toLocaleString('vi-VN')} đơn bán hàng`);
      if (totalDraftEInvoices > 0) syncParts.push(`${totalDraftEInvoices.toLocaleString('vi-VN')} bản nháp hóa đơn`);
      const draftNote = syncParts.length > 0 ? `, tự động tạo ${syncParts.join(' và ')}` : '';
      message.success(`Đã ghi ${(Number(totalPosted) || 0).toLocaleString('vi-VN')} phiếu Thu chi từ ${selectedSyncBank?.displayName || 'ngân hàng'}${draftNote}${totalSkipped > 0 ? ` (${totalSkipped} giao dịch đã ghi trước đó)` : ''}.`);
      emitLocalDomainInvalidation(['cash', 'bank', 'sales', 'einvoices', 'ledger', 'alerts', 'overviews']);
      await Promise.all([
        loadBankSyncSummary(selectedSyncBankId),
        Promise.resolve(onPosted?.()),
      ]);
      if (getDialogAutoCloseEnabled()) {
        onClose();
      } else {
        await loadAutoSyncPreview({ bankId: selectedSyncBankId, page: 1, pageSize: batchPageSize, resetSelection: true, autoSwitchEmptyDirection: true });
      }
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Đồng bộ thu chi từ ngân hàng thất bại.');
    } finally {
      setAutoSyncSubmitting(false);
    }
  };

  const handleAddSyncCategory = async (values: { type?: 'Thu' | 'Chi'; name: string }) => {
    const type: 'Thu' | 'Chi' = values.type === 'Chi' ? 'Chi' : 'Thu';
    const name = String(values.name || '').trim();
    try {
      await financeCashApi.addCategory(type, name);
      setCashCategories((current) => ({ ...current, [type]: Array.from(new Set([...current[type], name])) }));
      syncCategoryForm.resetFields();
      setSyncCategoryModalOpen(false);
      message.success('Đã thêm loại phiếu.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thêm loại phiếu. Vui lòng thử lại.');
    }
  };

  const openSettingsTarget = (tab?: string) => {
    onClose();
    if (onOpenSettings) {
      onOpenSettings(tab);
      return;
    }
    navigate(tab ? `/admin/finance/cash/settings?tab=${tab}` : '/admin/finance/cash/settings');
  };

  if (!open) return null;

  return (
    <>
      <Modal
        title={`Lập và đồng bộ thu chi từ ngân hàng${autoSyncBankInfo ? ` - ${autoSyncBankInfo.displayName}` : ''}`}
        className="cash-voucher-dialog"
        open={open}
        confirmLoading={autoSyncSubmitting}
        onCancel={() => !autoSyncSubmitting && onClose()}
        footer={
          <>
            <Button disabled={autoSyncSubmitting} onClick={onClose}>Đóng</Button>
            <Button disabled={autoSyncSubmitting} onClick={() => void handleSaveAutoPostPreference()}>Lưu chế độ tự động</Button>
            <Button icon={<DownloadOutlined />} disabled={!batchTotalFiltered && !selectedBatchKeys.length} onClick={() => void handleExportBatchExcel()}>
              {selectedBatchKeys.length > 0
                ? `Xuất nhanh file Excel (${(Number(selectedBatchKeys.length) || 0).toLocaleString('vi-VN')} chọn)`
                : 'Xuất nhanh file Excel'}
            </Button>
            <Button
              type="primary"
              icon={<SyncOutlined />}
              loading={autoSyncSubmitting}
              disabled={!selectedSyncBankId || autoSyncSubmitting}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleSyncBankToCashNow()}
            >
              {`Ghi ${(Number(selectedBatchKeys.length) || 0).toLocaleString('vi-VN')} phiếu thu chi`}
            </Button>
          </>
        }
        width="min(1600px, calc(100vw - 32px))"
        bodyStyle={{ minHeight: 0, overflowX: 'auto' }}
      >
        {(() => {
          const validOptions = (autoSyncAccountingCtx?.validPostingOptions?.length
            ? autoSyncAccountingCtx.validPostingOptions
            : activePostingAccounts.map((a) => ({ code: a.code, name: a.name }))
          ).map((a) => ({ value: a.code, label: `${a.code} - ${a.name}` }));

          const cashPrefix = autoSyncAccountingCtx?.regime === 'TT132' ? '1112' : '112';
          const cashAccountOptions = validOptions.filter((o) => String(o.value).startsWith(cashPrefix));
          const debitOptionsForRow = (row: TaxHubUnpostedBankCashItem) => row.voucherType === 'Thu' && cashAccountOptions.length ? cashAccountOptions : validOptions;
          const creditOptionsForRow = (row: TaxHubUnpostedBankCashItem) => row.voucherType === 'Chi' && cashAccountOptions.length ? cashAccountOptions : validOptions;

          const selectedSet = selectedBatchKeySet;
          const selectedItems = selectedBatchKeys
            .map((id) => autoSyncEditedMapRef.current.get(id) || selectedBatchRowMapRef.current.get(id) || autoSyncPreview.find((r) => r.bankTxId === id))
            .filter((r): r is TaxHubUnpostedBankCashItem => Boolean(r));
          const selectedInSum = selectedItems.filter((r) => r.voucherType === 'Thu').reduce((s, r) => s + Number(r.amount || 0), 0);
          const selectedOutSum = selectedItems.filter((r) => r.voucherType === 'Chi').reduce((s, r) => s + Number(r.amount || 0), 0);
          const invalidSelectedItems = selectedItems.filter((r) => !r.legalOk);
          const invalidSelectedCount = invalidSelectedItems.length;
          const firstInvalidError = invalidSelectedItems[0]?.legalErrors?.[0] || '';
          const childCodesHint = (code: string, opts: Array<{ value: string; label: string }>) => {
            const clean = String(code || '').trim().toUpperCase();
            if (!clean || opts.some((o) => String(o.value).toUpperCase() === clean)) return '';
            const matches = opts.filter((o) => String(o.value).toUpperCase().startsWith(clean)).slice(0, 3).map((o) => o.value);
            return matches.length > 0
              ? `TK ${clean} cần chọn chi tiết: ${matches.join(' / ')}`
              : `TK ${clean} chưa hợp lệ, hãy chọn lại`;
          };

          const currentPageStart = (batchPage - 1) * batchPageSize;
          const currentPageRows = displayedBatchRows;
          const currentPageIds = currentPageRows.map((r) => r.bankTxId);
          const currentPageSelectedCount = currentPageRows.filter((r) => selectedSet.has(r.bankTxId)).length;
          const allCurrentPageSelected = currentPageRows.length > 0 && currentPageSelectedCount === currentPageRows.length;
          const someCurrentPageSelected = currentPageSelectedCount > 0 && !allCurrentPageSelected;

          const effectiveTotalRows = batchFilters.onlySelected
            ? filterAndSortBankCashBatch(selectedItems, batchFilters, selectedSet).length
            : batchTotalFiltered;

          const availableBatchCategories = Array.from(new Set([
            ...(cashCategories.Thu || []),
            ...(cashCategories.Chi || []),
            ...batchServerCategories,
            ...autoSyncPreview.map((r) => String(r.category || '').trim()).filter(Boolean),
          ]));

          const selectCurrentPageRows = () => {
            if (!currentPageRows.length) return;
            for (const row of currentPageRows) {
              selectedBatchRowMapRef.current.set(row.bankTxId, autoSyncEditedMapRef.current.get(row.bankTxId) || row);
            }
            setSelectedBatchKeys((prev) => Array.from(new Set([...prev, ...currentPageIds])));
          };

          const deselectCurrentPageRows = () => {
            if (!currentPageIds.length) return;
            const removeSet = new Set(currentPageIds);
            for (const id of currentPageIds) selectedBatchRowMapRef.current.delete(id);
            setSelectedBatchKeys((prev) => prev.filter((id) => !removeSet.has(id)));
          };

          const clearAllSelectedRows = () => {
            selectedBatchRowMapRef.current.clear();
            setSelectedBatchKeys([]);
          };

          const selectAllMatchingFilteredRows = async () => {
            if (!effectiveTotalRows) return;
            if (batchTotalFiltered <= autoSyncPreview.length) {
              selectCurrentPageRows();
              return;
            }
            setAutoSyncLoading(true);
            try {
              const { data: res } = await taxHubApi.getUnpostedBankPreview(
                buildPreviewParamsFromFilters(selectedSyncBankId, batchFilters, 1, Math.min(100000, Math.max(batchTotalFiltered, 100))),
              );
              const allRows = Array.isArray(res.items) ? res.items : [];
              for (const row of allRows) {
                if (!autoSyncInitialMapRef.current.has(row.bankTxId)) {
                  autoSyncInitialMapRef.current.set(row.bankTxId, { ...row });
                }
                selectedBatchRowMapRef.current.set(row.bankTxId, autoSyncEditedMapRef.current.get(row.bankTxId) || row);
              }
              setSelectedBatchKeys((prev) => Array.from(new Set([...prev, ...allRows.map((r) => r.bankTxId)])));
            } catch {
              message.error('Không tải được danh sách dòng đang lọc để chọn.');
            } finally {
              setAutoSyncLoading(false);
            }
          };

          const previewColumns = [
            {
              title: (
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả giao dịch trang hiện tại"
                  checked={allCurrentPageSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someCurrentPageSelected;
                  }}
                  onChange={(e) => {
                    if (e.target.checked) selectCurrentPageRows();
                    else deselectCurrentPageRows();
                  }}
                />
              ),
              key: 'select',
              width: 40,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => (
                <input
                  type="checkbox"
                  aria-label={`Chọn giao dịch ${row.reference || row.bankTxId}`}
                  checked={selectedSet.has(row.bankTxId)}
                  onChange={(e) => {
                    if (e.target.checked) {
                      selectedBatchRowMapRef.current.set(row.bankTxId, autoSyncEditedMapRef.current.get(row.bankTxId) || row);
                      setSelectedBatchKeys((prev) => Array.from(new Set([...prev, row.bankTxId])));
                    } else {
                      selectedBatchRowMapRef.current.delete(row.bankTxId);
                      setSelectedBatchKeys((prev) => prev.filter((k) => k !== row.bankTxId));
                    }
                  }}
                />
              ),
            },
            { title: '#', key: 'idx', width: 44, render: (_: any, __: any, index: number) => currentPageStart + index + 1 },
            {
              title: 'Ngày và Chứng từ',
              key: 'dateRef',
              width: 170,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <DatePicker
                    aria-label={`Ngày hạch toán ${row.bankTxId}`}
                    value={row.date}
                    style={{ width: '100%' }}
                    onChange={(dateStr) => updateBatchPreviewRow(row.bankTxId, { date: String(dateStr || ''), voucherDate: String(dateStr || '') })}
                  />
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Tag color={row.voucherType === 'Thu' ? 'success' : 'error'}>
                      {row.voucherType === 'Thu' ? 'Phiếu Thu' : 'Phiếu Chi'}
                    </Tag>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{row.reference || row.paymentCode || row.bankTxId.slice(0, 8)}</span>
                    {row.invoiceNumber && (
                      <Tag color={row.issuedWithoutCash ? 'warning' : 'cyan'}>
                        {`HĐ ${row.invoiceNumber}`}
                      </Tag>
                    )}
                  </div>
                </div>
              ),
            },
            {
              title: 'Số tiền',
              key: 'amount',
              width: 125,
              align: 'right' as const,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => (
                <span style={{ color: row.voucherType === 'Thu' ? '#16A34A' : '#DC2626', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                  {row.voucherType === 'Thu' ? '+' : '-'}{Number(row.amount || 0).toLocaleString('vi-VN')} ₫
                </span>
              ),
            },
            {
              title: 'Loại phiếu',
              key: 'category',
              width: 185,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => (
                <Select
                  aria-label={`Loại phiếu dòng ${row.bankTxId}`}
                  showSearch
                  value={row.category || undefined}
                  placeholder="Chọn loại phiếu"
                  onChange={(val: string) => {
                    const nextCategory = String(val || '');
                    updateBatchPreviewRow(row.bankTxId, {
                      category: nextCategory,
                      ...(!row.business || row.business === row.category ? { business: nextCategory } : {}),
                    });
                  }}
                  options={Array.from(new Set([
                    ...(cashCategories[row.voucherType] || []),
                    ...(row.category ? [row.category] : []),
                  ])).map((name) => ({ label: name, value: name }))}
                />
              ),
            },
            {
              title: 'Đối tượng nộp nhận',
              key: 'recipientOrPayer',
              width: 175,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => (
                <Input
                  aria-label={`Đối tượng dòng ${row.bankTxId}`}
                  value={row.recipientOrPayer}
                  onChange={(e) => updateBatchPreviewRow(row.bankTxId, { recipientOrPayer: e.target.value, payerName: e.target.value })}
                  maxLength={200}
                />
              ),
            },
            {
              title: 'Diễn giải và Nội dung chuyển tiền',
              key: 'description',
              width: 255,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <Input
                    aria-label={`Diễn giải dòng ${row.bankTxId}`}
                    value={row.description}
                    onChange={(e) => updateBatchPreviewRow(row.bankTxId, { description: e.target.value })}
                    maxLength={500}
                  />
                  {row.matchedBy === 'external_web' ? (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      <Tag color={row.externalAmountMismatch ? 'error' : 'cyan'}>
                        {`Web: ${row.externalIntegrationName || 'Web tích hợp'}${row.externalOrderCode ? ` - ${row.externalOrderCode}` : ''}`}
                      </Tag>
                      {row.externalServiceName ? (
                        <span style={{ fontSize: 11.5, color: '#0F766E' }}>{row.externalServiceName}</span>
                      ) : null}
                      {row.externalAmountMismatch ? (
                        <Tag color="error">Lệch số tiền web</Tag>
                      ) : null}
                    </div>
                  ) : row.matchedBy === 'auto_rule' && row.matchedRuleName ? (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      <Tag color="blue">{`Quy tắc: ${row.matchedRuleName}`}</Tag>
                    </div>
                  ) : row.matchedBy === 'shop_payment_code' && row.matchedRuleName ? (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      <Tag color="cyan">{row.matchedRuleName}</Tag>
                    </div>
                  ) : null}
                  {row.content ? (
                    <span
                      title={row.content}
                      style={{
                        fontSize: 12,
                        color: 'var(--text-muted, #64748B)',
                        lineHeight: 1.35,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        wordBreak: 'break-word',
                      }}
                    >
                      {`ND gốc: ${row.content}`}
                    </span>
                  ) : null}
                </div>
              ),
            },
            {
              title: 'TK Nợ',
              key: 'debitAccount',
              width: 175,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => {
                const opts = debitOptionsForRow(row);
                const hint = childCodesHint(row.debitAccount, opts);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <Select
                      aria-label={`TK Nợ dòng ${row.bankTxId}`}
                      showSearch
                      optionFilterProp="label"
                      value={row.debitAccount || undefined}
                      placeholder="TK Nợ"
                      onChange={(val: string) => updateBatchPreviewRow(row.bankTxId, { debitAccount: String(val || '') })}
                      options={opts}
                    />
                    {hint && <span style={{ fontSize: 11.5, color: '#DC2626', lineHeight: 1.3 }}>{hint}</span>}
                  </div>
                );
              },
            },
            {
              title: 'TK Có',
              key: 'creditAccount',
              width: 175,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => {
                const opts = creditOptionsForRow(row);
                const hint = childCodesHint(row.creditAccount, opts);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <Select
                      aria-label={`TK Có dòng ${row.bankTxId}`}
                      showSearch
                      optionFilterProp="label"
                      value={row.creditAccount || undefined}
                      placeholder="TK Có"
                      onChange={(val: string) => updateBatchPreviewRow(row.bankTxId, { creditAccount: String(val || '') })}
                      options={opts}
                    />
                    {hint && <span style={{ fontSize: 11.5, color: '#DC2626', lineHeight: 1.3 }}>{hint}</span>}
                  </div>
                );
              },
            },
            ...(batchFilters.transferType === 'in' ? [{
              title: 'Sản phẩm',
              key: 'shopId',
              width: 260,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => (
                row.voucherType === 'Thu' ? (
                  <UnifiedShopProductSelect
                    shopId={row.shopId || ''}
                    productId={row.matchedProductId || ''}
                    allowClear
                    placeholder="Chọn sản phẩm"
                    onChange={(pid, sid, prod, shop) => updateBatchPreviewRow(row.bankTxId, {
                      shopId: sid || '',
                      shopCode: shop?.code || '',
                      shopName: shop?.name || '',
                      matchedProductId: pid || '',
                      matchedProductCode: prod?.code || '',
                      matchedProductName: prod?.name || '',
                    })}
                    style={{ width: '100%' }}
                  />
                ) : null
              ),
            }] : []),
            {
              title: 'Nghiệp vụ',
              key: 'businessLaw',
              width: 205,
              render: (_: any, row: TaxHubUnpostedBankCashItem) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <Input
                    aria-label={`Nghiệp vụ dòng ${row.bankTxId}`}
                    value={row.business}
                    onChange={(e) => updateBatchPreviewRow(row.bankTxId, { business: e.target.value })}
                    maxLength={500}
                  />
                  {!row.legalOk && (
                    <Tag color="error">{row.legalErrors[0] || 'Cần kiểm tra lại'}</Tag>
                  )}
                </div>
              ),
            },
          ];

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1 }}>
                  <Select
                    aria-label="Chọn tài khoản ngân hàng đồng bộ thu chi"
                    showSearch
                    optionFilterProp="label"
                    style={{ minWidth: 320 }}
                    value={selectedSyncBankId || undefined}
                    placeholder={autoSyncLoading ? 'Đang tải danh sách ngân hàng...' : (bankSyncSummaries.length ? 'Chọn tài khoản ngân hàng' : 'Chưa có tài khoản ngân hàng đang hoạt động')}
                    onChange={(value: string) => {
                      const nextId = String(value || '');
                      setSelectedSyncBankId(nextId);
                      setBatchPage(1);
                      void loadBankSyncSummary(nextId);
                      void loadAutoSyncPreview({ bankId: nextId, page: 1, pageSize: batchPageSize, resetSelection: true, autoSwitchEmptyDirection: true });
                    }}
                    options={bankSyncSummaries.map((bank) => ({
                      value: bank.id,
                      label: `${bank.bankName} - ${bank.accountNumber}${bank.accountHolder ? ` - ${bank.accountHolder}` : ''}${bank.unpostedCount > 0 ? ` (${(Number(bank.unpostedCount) || 0).toLocaleString('vi-VN')} chờ ghi)` : ''}`,
                    }))}
                  />
                  <Select
                    aria-label="Lọc loại thu chi ngân hàng"
                    style={{ width: 200 }}
                    value={batchFilters.transferType === 'out' ? 'out' : 'in'}
                    onChange={(v: any) => {
                      const nextType: 'in' | 'out' = v === 'out' ? 'out' : 'in';
                      setBatchFilters((prev) => ({
                        ...prev,
                        transferType: nextType,
                        shopFilter: nextType === 'out' ? '' : prev.shopFilter,
                      }));
                      if (nextType === 'out') {
                        setBulkShopId('');
                        setBulkShopMeta(null);
                        setBulkProductId('');
                        setBulkProductMeta(null);
                      }
                      setSelectedBatchKeys([]);
                      setBatchPage(1);
                    }}
                    options={[
                      { value: 'in', label: `Giao dịch Thu tiền (${unfilteredDirCounts.in})` },
                      { value: 'out', label: `Giao dịch Chi tiền (${unfilteredDirCounts.out})` },
                    ]}
                  />
                  <Button
                    aria-label="Thêm loại phiếu thu chi"
                    title="Thêm loại phiếu mới"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      syncCategoryForm.resetFields();
                      syncCategoryForm.setFieldsValue({ type: batchFilters.transferType === 'out' ? 'Chi' : 'Thu' });
                      setSyncCategoryModalOpen(true);
                    }}
                  >
                    Thêm loại phiếu
                  </Button>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    icon={<ApiOutlined />}
                    loading={reconcilingWebInModal}
                    onClick={async () => {
                      setReconcilingWebInModal(true);
                      try {
                        const res = await cashIntegrationsApi.reconcileExternalTransactions();
                        const d = res.data;
                        message.success(`Đã đối chiếu web tích hợp: khớp ${d.matchedBank} sao kê, tự ghi ${d.postedCash} phiếu mới.`);
                        await loadAutoSyncPreview({ bankId: selectedSyncBankId });
                      } catch (err: any) {
                        message.error(err?.response?.data?.message || 'Không thể đối chiếu dữ liệu web tích hợp.');
                      } finally {
                        setReconcilingWebInModal(false);
                      }
                    }}
                  >
                    Đối chiếu Web tích hợp
                  </Button>
                  <Button icon={<SettingOutlined />} onClick={() => openSettingsTarget()}>
                    Cài đặt Web và Quy tắc
                  </Button>
                  <Button loading={autoSyncLoading} icon={<ReloadOutlined />} onClick={() => void loadAutoSyncPreview()}>
                    Tải lại bảng
                  </Button>
                  <Button
                    loading={autoSyncLoading}
                    icon={<SyncOutlined />}
                    disabled={!selectedSyncBankId}
                    onClick={() => void loadAutoSyncPreview({ syncGatewayFirst: true })}
                  >
                    Lấy sao kê mới từ API
                  </Button>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', flex: 1 }}>
                  <Input
                    aria-label="Lọc nội dung chuyển tiền"
                    prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                    placeholder="Lọc nội dung chuyển tiền..."
                    value={batchFilters.contentQuery}
                    onChange={(e) => updateBatchFilter('contentQuery', e.target.value)}
                    onPressEnter={handleApplyBatchSearch}
                    style={{ width: 260 }}
                    allowClear
                  />
                  <Button
                    type="primary"
                    icon={<SearchOutlined />}
                    style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                    onClick={() => void handleApplyBatchSearch()}
                  >
                    Tìm
                  </Button>
                  <Button
                    icon={showAdvancedFilters ? <UpOutlined /> : <FilterOutlined />}
                    onClick={() => setShowAdvancedFilters((prev) => !prev)}
                  >
                    {showAdvancedFilters ? 'Ẩn bộ lọc' : 'Bộ lọc nâng cao'}
                  </Button>
                  <Button
                    icon={showBulkAssign ? <UpOutlined /> : <DownOutlined />}
                    onClick={() => setShowBulkAssign((prev) => !prev)}
                  >
                    {showBulkAssign ? 'Ẩn gán nhanh' : 'Gán nhanh'}
                  </Button>
                  <Button icon={<CloseOutlined />} onClick={resetAllBatchFilters}>
                    Xóa bộ lọc
                  </Button>
                  <HelpGuideButton guideKey="bank_sync_modal" />
                </div>
                <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', whiteSpace: 'nowrap' }}>
                  {`${autoSyncAccountingCtx?.regime || 'TT99'} - Số dư ${Number(autoSyncBankInfo?.currentBalance || 0).toLocaleString('vi-VN')} ₫`}
                </span>
              </div>

              {showAdvancedFilters && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(190px, 1fr))', columnGap: 14, rowGap: 10 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Điều kiện nội dung</span>
                  <Select
                    aria-label="Điều kiện khớp nội dung chuyển tiền"
                    value={batchFilters.contentMode}
                    onChange={(val: string) => updateBatchFilter('contentMode', (val === 'exclude' ? 'exclude' : 'include') as BankBatchContentMode)}
                    options={[
                      { value: 'include', label: 'Chứa từ khóa nội dung' },
                      { value: 'exclude', label: 'Không chứa từ khóa nội dung' },
                    ]}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Lọc đối tượng chuyển nhận</span>
                  <Input
                    aria-label="Lọc theo đối tượng chuyển nhận"
                    placeholder="Tên khách hàng, ngân hàng, đơn vị..."
                    value={batchFilters.counterpartyQuery}
                    onChange={(e) => updateBatchFilter('counterpartyQuery', e.target.value)}
                    onPressEnter={handleApplyBatchSearch}
                    allowClear
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Sắp xếp giao dịch</span>
                  <Select
                    aria-label="Sắp xếp danh sách giao dịch"
                    value={batchFilters.sortBy}
                    onChange={(val: string) => updateBatchFilter('sortBy', val as BankBatchSortBy)}
                    options={[
                      { value: 'date_desc', label: 'Ngày mới nhất trước' },
                      { value: 'date_asc', label: 'Ngày cũ nhất trước' },
                      { value: 'amount_desc', label: 'Số tiền lớn nhất trước' },
                      { value: 'amount_asc', label: 'Số tiền nhỏ nhất trước' },
                      { value: 'content_asc', label: 'Nội dung chuyển tiền A đến Z' },
                    ]}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Trạng thái hóa đơn</span>
                  <Select
                    aria-label="Lọc theo trạng thái hóa đơn"
                    value={batchFilters.invoiceFilter}
                    onChange={(val: string) => updateBatchFilter('invoiceFilter', val as BankBatchInvoiceFilter)}
                    options={[
                      { value: 'all', label: 'Tất cả trạng thái hóa đơn' },
                      { value: 'issued_without_cash', label: 'Đã xuất hóa đơn chưa thu chi' },
                      { value: 'has_invoice', label: 'Có hóa đơn liên kết' },
                      { value: 'no_invoice', label: 'Chưa có hóa đơn liên kết' },
                    ]}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Từ ngày</span>
                  <DatePicker
                    aria-label="Lọc từ ngày"
                    style={{ width: '100%' }}
                    placeholder="Chọn từ ngày"
                    value={batchFilters.dateFrom}
                    onChange={(val) => updateBatchFilter('dateFrom', String(val || ''))}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Đến ngày</span>
                  <DatePicker
                    aria-label="Lọc đến ngày"
                    style={{ width: '100%' }}
                    placeholder="Chọn đến ngày"
                    value={batchFilters.dateTo}
                    onChange={(val) => updateBatchFilter('dateTo', String(val || ''))}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Từ số tiền (đ)</span>
                  <Input
                    aria-label="Lọc từ số tiền"
                    inputMode="numeric"
                    placeholder="50.000"
                    value={batchFilters.minAmount}
                    onChange={(e) => updateBatchFilter('minAmount', formatVndFilterInput(e.target.value))}
                    onPressEnter={handleApplyBatchSearch}
                    allowClear
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Đến số tiền (đ)</span>
                  <Input
                    aria-label="Lọc đến số tiền"
                    inputMode="numeric"
                    placeholder="50.000.000"
                    value={batchFilters.maxAmount}
                    onChange={(e) => updateBatchFilter('maxAmount', formatVndFilterInput(e.target.value))}
                    onPressEnter={handleApplyBatchSearch}
                    allowClear
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Trạng thái dữ liệu</span>
                  <Select
                    aria-label="Lọc theo trạng thái dữ liệu"
                    value={batchFilters.legalFilter}
                    onChange={(val: string) => updateBatchFilter('legalFilter', val as BankBatchLegalFilter)}
                    options={[
                      { value: 'all', label: 'Tất cả' },
                      { value: 'valid', label: 'Hợp lệ' },
                      { value: 'invalid', label: 'Có lỗi cần sửa' },
                    ]}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Trạng thái khi ghi</span>
                  <Select
                    value={batchVoucherStatus}
                    onChange={(v: string) => setBatchVoucherStatus(v === 'Chờ duyệt' ? 'Chờ duyệt' : v === 'Đã hoàn thành' ? 'Đã hoàn thành' : 'auto')}
                    options={[
                      { value: 'auto', label: 'Theo cấu hình mặc định' },
                      { value: 'Đã hoàn thành', label: 'Đã hoàn thành và ghi Sổ Cái' },
                      { value: 'Chờ duyệt', label: 'Lưu Chờ duyệt' },
                    ]}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Chế độ giao dịch mới</span>
                  <Select
                    aria-label="Chế độ thu chi tự động"
                    value={autoPostMode}
                    onChange={(value: string) => setAutoPostMode(value === 'manual' ? 'manual' : 'auto')}
                    options={[
                      { value: 'auto', label: 'Tự động ghi khi đồng bộ' },
                      { value: 'manual', label: 'Ghi thủ công' },
                    ]}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Lọc theo loại phiếu</span>
                  <Select
                    aria-label="Lọc theo loại phiếu thu chi"
                    showSearch
                    allowClear
                    placeholder="Tất cả loại phiếu"
                    value={batchFilters.categoryFilter || undefined}
                    onChange={(val: string) => updateBatchFilter('categoryFilter', String(val || ''))}
                    options={availableBatchCategories.map((name) => ({ label: name, value: name }))}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Nhân viên phụ trách</span>
                  <EmployeeSelect
                    value={batchStaffEmployeeId || undefined}
                    valueKey="id"
                    allowClear
                    onChange={(val: string) => setBatchStaffEmployeeId(String(val || ''))}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Phòng ban hạch toán</span>
                  <DepartmentSelect
                    value={batchDepartment || undefined}
                    placeholder="Chọn hoặc thêm phòng ban"
                    onChange={(val: string) => setBatchDepartment(String(val || ''))}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Nguồn nhận diện</span>
                  <Select
                    aria-label="Lọc theo nguồn tự động điền"
                    value={batchFilters.sourceFilter || 'all'}
                    onChange={(val: string) => updateBatchFilter('sourceFilter', (val || 'all') as BankBatchSourceFilter)}
                    options={[
                      { value: 'all', label: 'Tất cả nguồn nhận diện' },
                      { value: 'shop_payment_code', label: 'Đã khớp Mẫu mã TT Sản phẩm' },
                      { value: 'external_web', label: 'Đã khớp Web tích hợp' },
                      { value: 'auto_rule', label: 'Đã khớp Quy tắc tự động' },
                      { value: 'default', label: 'Mặc định' },
                    ]}
                  />
                </div>
                {batchFilters.transferType === 'in' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Nguồn thu</span>
                    <ShopSourceSelect
                      value={batchFilters.shopFilter || undefined}
                      allowClear
                      placeholder="Tất cả nguồn thu"
                      onChange={(sid) => updateBatchFilter('shopFilter', String(sid || ''))}
                    />
                  </div>
                )}
              </div>
              )}

              {showBulkAssign && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {batchFilters.transferType === 'in' && (
                    <div style={{ width: 250 }}>
                      <UnifiedShopProductSelect
                        shopId={bulkShopId || ''}
                        productId={bulkProductId || ''}
                        allowClear
                        placeholder="Gán nhanh sản phẩm"
                        onChange={(pid, sid, prod, shop) => {
                          setBulkShopId(sid || '');
                          setBulkShopMeta(shop ? { code: shop.code, name: shop.name } : null);
                          setBulkProductId(pid || '');
                          setBulkProductMeta(prod ? { code: prod.code, name: prod.name } : null);
                        }}
                      />
                    </div>
                  )}
                  <Select
                    showSearch
                    allowClear
                    style={{ width: 210 }}
                    placeholder="Gán nhanh loại phiếu"
                    value={bulkCategory || undefined}
                    onChange={(v: string) => setBulkCategory(String(v || ''))}
                    options={availableBatchCategories.map((n) => ({ value: n, label: n }))}
                  />
                  <Select
                    showSearch
                    allowClear
                    optionFilterProp="label"
                    style={{ width: 225 }}
                    placeholder="Gán nhanh TK đối ứng"
                    value={bulkCounterAccount || undefined}
                    onChange={(v: string) => setBulkCounterAccount(String(v || ''))}
                    options={validOptions}
                  />
                  <Input
                    style={{ width: 195 }}
                    placeholder="Gán nhanh đối tượng"
                    value={bulkRecipient}
                    onChange={(e) => setBulkRecipient(e.target.value)}
                    allowClear
                  />
                  <Input
                    style={{ width: 240 }}
                    placeholder="Gán nhanh diễn giải"
                    value={bulkDescription}
                    onChange={(e) => setBulkDescription(e.target.value)}
                    allowClear
                  />
                  <Input
                    style={{ width: 185 }}
                    placeholder="Gán nhanh nghiệp vụ"
                    value={bulkBusiness}
                    onChange={(e) => setBulkBusiness(e.target.value)}
                    allowClear
                  />
                  <Button onClick={applyBulkMappingToSelected}>
                    {`Áp dụng cho ${(Number(selectedBatchKeys.length) || 0).toLocaleString('vi-VN')} dòng chọn`}
                  </Button>
                  <Button
                    icon={<UndoOutlined />}
                    onClick={resetSelectedBatchRowsToDefault}
                  >
                    Khôi phục mặc định
                  </Button>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                  <span>Mẫu diễn giải nhanh:</span>
                  {[
                    { value: '{{category}} - {{counterparty}}', label: 'Loại phiếu - Đối tượng' },
                    { value: '{{category}} - {{customerName}} ({{orderCode}})', label: 'Loại phiếu - Khách hàng (Mã đơn)' },
                    { value: '{{category}} - {{serviceName}} - {{customerName}}', label: 'Loại phiếu - Dịch vụ - Khách hàng' },
                  ].map((tpl) => (
                    <Tag
                      key={tpl.value}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setBulkDescription(tpl.value)}
                    >
                      {tpl.label}
                    </Tag>
                  ))}
                </div>
              </div>
              )}

              {invalidSelectedCount > 0 && (
                <Alert
                  type="error"
                  showIcon
                  message={`Có ${invalidSelectedCount} dòng đã chọn thiếu hoặc sai thông tin hạch toán`}
                  description={firstInvalidError || 'Vui lòng sửa lại TK Nợ, TK Có, loại phiếu hoặc bỏ chọn các dòng lỗi trước khi ghi sổ.'}
                />
              )}

              <div ref={batchTableSectionRef} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--text-primary, #0F172A)', whiteSpace: 'nowrap' }}>
                    {`Hạch toán chi tiết (${(Number(effectiveTotalRows) || 0).toLocaleString('vi-VN')} / ${(Number(batchFilters.transferType === 'out' ? unfilteredDirCounts.out : unfilteredDirCounts.in) || 0).toLocaleString('vi-VN')})`}
                  </span>
                  <Button
                    disabled={!currentPageIds.length}
                    onClick={() => {
                      if (allCurrentPageSelected) deselectCurrentPageRows();
                      else selectCurrentPageRows();
                    }}
                  >
                    {allCurrentPageSelected ? 'Bỏ chọn trang này' : 'Chọn trang này'}
                  </Button>
                  <Button
                    disabled={!effectiveTotalRows && !selectedBatchKeys.length}
                    onClick={() => {
                      if (selectedBatchKeys.length > 0 && selectedBatchKeys.length >= effectiveTotalRows) {
                        clearAllSelectedRows();
                      } else {
                        void selectAllMatchingFilteredRows();
                      }
                    }}
                  >
                    {selectedBatchKeys.length > 0 && selectedBatchKeys.length >= effectiveTotalRows ? 'Bỏ chọn' : 'Chọn đang lọc'}
                  </Button>
                  <Button
                    type={batchFilters.onlySelected ? 'primary' : 'default'}
                    style={batchFilters.onlySelected ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
                    onClick={() => updateBatchFilter('onlySelected', !batchFilters.onlySelected)}
                  >
                    Đã chọn
                  </Button>
                </div>
                <div style={{ display: 'flex', gap: 12, fontSize: 13, color: 'var(--text-secondary, #475569)', flexWrap: 'wrap', whiteSpace: 'nowrap' }}>
                  {(() => {
                    const useSelected = selectedBatchKeys.length > 0;
                    const displayIn = useSelected ? selectedInSum : batchFilteredSummary.totalInVnd;
                    const displayOut = useSelected ? selectedOutSum : batchFilteredSummary.totalOutVnd;
                    return (
                      <>
                        <span style={{ color: 'var(--text-muted, #64748B)' }}>{useSelected ? 'Đã chọn:' : 'Đang lọc:'}</span>
                        {batchFilters.transferType === 'in' ? (
                          <span style={{ color: '#16A34A' }}>{`Thu: +${(Number(displayIn) || 0).toLocaleString('vi-VN')} ₫`}</span>
                        ) : (
                          <span style={{ color: '#DC2626' }}>{`Chi: -${(Number(displayOut) || 0).toLocaleString('vi-VN')} ₫`}</span>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>

              <div className="transparent-table-card modal-edge-to-edge" style={{ width: '100%', maxWidth: '100%', minWidth: 0, overflowX: 'auto' }}>
                <KTable
                  rowKey="bankTxId"
                  loading={autoSyncLoading}
                  dataSource={displayedBatchRows}
                  locale={{
                    emptyText: (() => {
                      const activeDirTotal = batchFilters.transferType === 'out' ? unfilteredDirCounts.out : unfilteredDirCounts.in;
                      const otherDir: 'in' | 'out' = batchFilters.transferType === 'out' ? 'in' : 'out';
                      const otherDirCount = otherDir === 'out' ? unfilteredDirCounts.out : unfilteredDirCounts.in;
                      if (activeDirTotal > 0) return 'Không có giao dịch nào khớp bộ lọc hiện tại.';
                      if (otherDirCount > 0) {
                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                            <span style={{ color: 'var(--text-muted, #64748B)' }}>
                              {batchFilters.transferType === 'out'
                                ? `Không có giao dịch Chi chờ ghi (còn ${otherDirCount} giao dịch Thu chờ ghi)`
                                : `Không có giao dịch Thu chờ ghi (còn ${otherDirCount} giao dịch Chi chờ ghi)`}
                            </span>
                            <Button
                              type="primary"
                              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                              onClick={() => {
                                setBatchFilters((prev) => ({
                                  ...prev,
                                  transferType: otherDir,
                                  shopFilter: otherDir === 'out' ? '' : prev.shopFilter,
                                }));
                                setSelectedBatchKeys([]);
                                setBatchPage(1);
                              }}
                            >
                              {otherDir === 'out' ? `Xem ${otherDirCount} giao dịch Chi tiền` : `Xem ${otherDirCount} giao dịch Thu tiền`}
                            </Button>
                          </div>
                        );
                      }
                      return 'Tất cả giao dịch của tài khoản ngân hàng này đã được ghi sang Sổ Thu chi.';
                    })(),
                  }}
                  columns={previewColumns}
                  pagination={{
                    current: batchPage,
                    pageSize: batchPageSize,
                    total: effectiveTotalRows,
                    showSizeChanger: true,
                    onChange: (page, size) => {
                      const nextPage = size !== batchPageSize ? 1 : page;
                      setBatchPage(nextPage);
                      setBatchPageSize(size);
                      if (!batchFilters.onlySelected) {
                        void loadAutoSyncPreview({ page: nextPage, pageSize: size, filters: batchFilters });
                      }
                    },
                  }}
                  disableCache
                />
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        title="Thêm loại phiếu thu chi"
        open={syncCategoryModalOpen}
        onCancel={() => { setSyncCategoryModalOpen(false); syncCategoryForm.resetFields(); }}
        footer={null}
        width={420}
      >
        <Form form={syncCategoryForm} layout="vertical" onFinish={handleAddSyncCategory}>
          <Form.Item name="type" label="Loại chứng từ" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'Thu', label: 'Phiếu thu' },
                { value: 'Chi', label: 'Phiếu chi' },
              ]}
            />
          </Form.Item>
          <Form.Item name="name" label="Tên loại phiếu" rules={[{ required: true, whitespace: true, max: 100, message: 'Hãy nhập tên loại phiếu, tối đa 100 ký tự.' }]}>
            <Input maxLength={100} placeholder="Nhập tên loại phiếu" />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button onClick={() => { setSyncCategoryModalOpen(false); syncCategoryForm.resetFields(); }}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu loại phiếu</Button>
          </div>
        </Form>
      </Modal>
    </>
  );
};
