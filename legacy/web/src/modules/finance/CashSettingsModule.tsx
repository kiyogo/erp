import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  PlusOutlined,
  ReloadOutlined,
  EditOutlined,
  DeleteOutlined,
  CopyOutlined,
  SyncOutlined,
  KeyOutlined,
  ApiOutlined,
  CheckCircleOutlined,
  CodeOutlined,
  CloudDownloadOutlined,
  SettingOutlined,
  ShopOutlined,
  ArrowRightOutlined,
  PaperClipOutlined,
} from '@ant-design/icons';
import { ShopSourcesPanel } from './ShopSourcesPanel';
import {
  Alert,
  Button,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Switch,
  Tag,
  message,
} from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { EmployeeSelect, resolveEmployeeByValue } from '../hr/EmployeeSelect';
import { BankAccountSelect, CoaAccountSelect, DepartmentSelect } from './FinanceMasterSelects';
import { CRMContactsModule } from '../crm/CRMContactsModule';
import { dataService } from '../../services/dataService';
import {
  cashIntegrationsApi,
  crmContactsApi,
  employeesApi,
  financeCashApi,
  taxHubApi,
  CashWebIntegration,
  CashExternalTransaction,
  CashAutoRule,
  CashDraftDefaultSettings,
  CashVoucherDefaults,
  CrmContact,
  EnterpriseEmployee,
  TaxHubBankCashSummaryItem,
} from '../../api/endpoints';

type SettingsTabKey = 'integrations' | 'transactions' | 'rules' | 'shops';
type CategoryModalTarget =
  | { scope: 'defaults'; field: 'incomeCategory' | 'expenseCategory' | 'intermediaryCategory'; txType: 'Thu' | 'Chi' }
  | { scope: 'integration'; field: 'defaultIncomeCategory' | 'defaultExpenseCategory'; txType: 'Thu' | 'Chi' }
  | { scope: 'rule'; txType: 'Thu' | 'Chi' }
  | null;
type ContactCreateTarget = 'defaults' | 'integration' | 'rule' | null;

const formatVnd = (value: number | null | undefined) =>
  `${Math.round(Number(value || 0)).toLocaleString('vi-VN')} đ`;

const formatDateTime = (raw: string | null | undefined) => {
  const s = String(raw || '').trim();
  if (!s) return '-';
  return s.replace('T', ' ').slice(0, 19);
};

const RECONCILE_STATUS_META: Record<string, { label: string; color: string }> = {
  unmatched: { label: 'Chưa thấy sao kê ngân hàng', color: 'orange' },
  matched_bank: { label: 'Đã khớp sao kê, chờ ghi sổ', color: 'blue' },
  posted_cash: { label: 'Đã ghi Sổ Thu chi', color: 'green' },
  amount_mismatch: { label: 'Lệch số tiền sao kê', color: 'red' },
};

const TRANSFER_TYPE_OPTIONS = [
  { value: 'in', label: 'Phiếu thu tiền' },
  { value: 'out', label: 'Phiếu chi tiền' },
  { value: 'all', label: 'Cả Phiếu thu và Phiếu chi' },
];

const MATCH_FIELD_OPTIONS = [
  { value: 'content', label: 'Nội dung chuyển tiền' },
  { value: 'counterparty', label: 'Tên đối tượng chuyển nhận' },
  { value: 'reference', label: 'Mã tham chiếu ngân hàng' },
  { value: 'any', label: 'Nội dung, đối tượng và mã tham chiếu' },
];

const MATCH_FIELD_LABELS: Record<string, string> = {
  content: 'Nội dung CK',
  counterparty: 'Đối tượng',
  reference: 'Mã tham chiếu',
  any: 'Tất cả vùng',
};

const MATCH_MODE_LABELS: Record<string, string> = {
  contains: 'Chứa từ khóa',
  starts_with: 'Bắt đầu bằng',
  exact: 'Khớp chính xác',
  regex: 'Regex',
};

const MATCH_MODE_OPTIONS = [
  { value: 'contains', label: 'Chứa bất kỳ từ khóa nào' },
  { value: 'starts_with', label: 'Bắt đầu bằng từ khóa' },
  { value: 'exact', label: 'Khớp chính xác hoàn toàn' },
  { value: 'regex', label: 'Biểu thức chính quy' },
];

const CURRENCY_OPTIONS = [
  { value: 'VND', label: 'VND' },
  { value: 'USD', label: 'USD' },
  { value: 'EUR', label: 'EUR' },
];

const VOUCHER_STATUS_OPTIONS = [
  { value: '', label: 'Theo cấu hình mặc định' },
  { value: 'Đã hoàn thành', label: 'Đã hoàn thành' },
  { value: 'Chờ duyệt', label: 'Chờ duyệt' },
];

const GLOBAL_STATUS_OPTIONS = [
  { value: 'Đã hoàn thành', label: 'Đã hoàn thành' },
  { value: 'Chờ duyệt', label: 'Chờ duyệt' },
];

const DESCRIPTION_TEMPLATE_PRESETS = [
  '{{category}} - {{customerName}} ({{orderCode}})',
  '{{category}} - {{counterparty}}',
  '{{category}} - {{serviceName}} - {{customerName}}',
  '{{integrationName}} - {{orderCode}} - {{customerName}}',
];

const EMPTY_VOUCHER_DEFAULTS: CashVoucherDefaults = {
  counterpartyType: '',
  counterpartyContactId: '',
  counterpartyName: '',
  payerNameTemplate: '',
  counterpartyAddress: '',
  staffEmployeeCode: '',
  department: '',
  defaultStatus: '',
  attachmentCount: null,
  currency: '',
  referenceTemplate: '',
  sourceDocumentNote: '',
  noteTemplate: '',
  debitAccountCode: '',
  creditAccountCode: '',
  businessTemplate: '',
};

const DEFAULT_DRAFT_SETTINGS_FORM: CashDraftDefaultSettings = {
  incomeCategory: 'Thu tiền gửi ngân hàng',
  incomeCreditAccount: '131',
  incomeCounterparty: 'Khách hàng chuyển khoản',
  incomeDescriptionTemplate: '{{category}} - {{counterparty}}',
  expenseCategory: 'Chi tiền gửi ngân hàng',
  expenseDebitAccount: '331',
  expenseCounterparty: 'Đối tác nhận tiền',
  expenseDescriptionTemplate: '{{category}} - {{counterparty}}',
  intermediaryCategory: 'Rút tiền từ ví trung gian',
  intermediaryCreditAccount: '1388',
  intermediaryDescriptionTemplate: '{{category}} - {{counterparty}}',
  businessTemplate: '{{category}}',
  defaultStatus: 'Đã hoàn thành',
  currency: 'VND',
  staffEmployeeCode: '',
  department: '',
  attachmentCount: 0,
  counterpartyAddress: '',
  payerNameTemplate: '',
  referenceTemplate: '',
  sourceDocumentNote: '',
  noteTemplate: '',
  counterpartyType: '',
  counterpartyContactId: '',
  defaultBankAccountId: '',
};

const emptyIntegrationForm = {
  name: '',
  code: '',
  websiteUrl: '',
  apiKey: '',
  pullUrl: '',
  pullAuthHeader: '',
  clearPullAuthHeader: false,
  paymentCodePrefixes: '',
  defaultBankAccountId: '',
  defaultIncomeCategory: 'Thu tiền gửi ngân hàng',
  defaultExpenseCategory: 'Chi tiền gửi ngân hàng',
  defaultIncomeCreditAccount: '131',
  defaultExpenseDebitAccount: '331',
  descriptionTemplate: '{{category}} - {{customerName}} ({{orderCode}})',
  voucherDefaults: { ...EMPTY_VOUCHER_DEFAULTS },
  autoPostToCash: false,
  skipEinvoiceDraft: false,
  isActive: true,
};

const emptyRuleForm = {
  name: '',
  transferType: 'in' as 'in' | 'out' | 'all',
  bankAccountId: '',
  integrationId: '',
  matchField: 'content' as 'content' | 'counterparty' | 'reference' | 'any',
  matchMode: 'contains' as 'contains' | 'starts_with' | 'exact' | 'regex',
  keywords: '',
  category: '',
  counterAccountCode: '',
  counterpartyTemplate: '',
  descriptionTemplate: '{{category}} - {{counterparty}}',
  voucherDefaults: { ...EMPTY_VOUCHER_DEFAULTS },
  skipEinvoiceDraft: false,
  autoPostToCash: false,
  priority: 100,
  isActive: true,
};

const roleLabel = (role: string) =>
  role === 'customer' ? 'Khách hàng' : role === 'supplier' ? 'Nhà cung cấp' : role === 'partner' ? 'Đối tác' : 'Khác';

const partyRefFromDefaults = (counterpartyType?: string, counterpartyContactId?: string): string => {
  const id = String(counterpartyContactId || '').trim();
  const type = String(counterpartyType || '').trim();
  if (!id) return 'other';
  if (type === 'employee') return `employee:${id}`;
  if (['customer', 'supplier', 'partner'].includes(type)) return `contact:${id}`;
  return 'other';
};

export const CashSettingsModule: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const parseTabFromSearch = (search: string): SettingsTabKey => {
    const t = new URLSearchParams(search).get('tab');
    if (t === 'transactions' || t === 'rules' || t === 'integrations' || t === 'shops') {
      return t;
    }
    return 'integrations';
  };

  const [activeTab, setActiveTab] = useState<SettingsTabKey>(() => parseTabFromSearch(location.search));
  useEffect(() => {
    setActiveTab(parseTabFromSearch(location.search));
  }, [location.search]);

  const [loading, setLoading] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<TaxHubBankCashSummaryItem[]>([]);
  const [integrations, setIntegrations] = useState<CashWebIntegration[]>([]);
  const [externalTxs, setExternalTxs] = useState<CashExternalTransaction[]>([]);
  const [rules, setRules] = useState<CashAutoRule[]>([]);
  const [draftDefaults, setDraftDefaults] = useState<CashDraftDefaultSettings>(DEFAULT_DRAFT_SETTINGS_FORM);
  const [savingDefaults, setSavingDefaults] = useState(false);

  // Master data for searchable dropdowns
  const [cashCategories, setCashCategories] = useState<{ Thu: string[]; Chi: string[] }>({ Thu: [], Chi: [] });
  const [postingAccounts, setPostingAccounts] = useState<Array<{ code: string; name: string }>>([]);
  const [accountingRegime, setAccountingRegime] = useState<string>('TT99');
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);

  // Inline quick-add category & contact dialogs
  const [categoryTarget, setCategoryTarget] = useState<CategoryModalTarget>(null);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);
  const [contactCreateTarget, setContactCreateTarget] = useState<ContactCreateTarget>(null);

  // Filters & server pagination for external transactions tab
  const [txIntegrationFilter, setTxIntegrationFilter] = useState<string>('');
  const [txStatusFilter, setTxStatusFilter] = useState<string>('all');
  const [txSearch, setTxSearch] = useState<string>('');
  const [txPage, setTxPage] = useState<number>(1);
  const [txPageSize, setTxPageSize] = useState<number>(20);
  const [txTotal, setTxTotal] = useState<number>(0);
  const [reconciling, setReconciling] = useState(false);
  const [pullingId, setPullingId] = useState<string>('');

  // Integration add/edit modal
  const [intModalOpen, setIntModalOpen] = useState(false);
  const [editingIntegration, setEditingIntegration] = useState<CashWebIntegration | null>(null);
  const [intForm, setIntForm] = useState(emptyIntegrationForm);
  const [savingInt, setSavingInt] = useState(false);

  // 1-time API key display modal
  const [issuedKeyModal, setIssuedKeyModal] = useState<{ open: boolean; name: string; code: string; apiKey: string }>({
    open: false,
    name: '',
    code: '',
    apiKey: '',
  });

  // API Integration guide modal
  const [guideIntegration, setGuideIntegration] = useState<CashWebIntegration | null>(null);

  // Auto-rule add/edit modal
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<CashAutoRule | null>(null);
  const [ruleForm, setRuleForm] = useState(emptyRuleForm);
  const [savingRule, setSavingRule] = useState(false);
  const [seedingRules, setSeedingRules] = useState(false);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://erp.example.com';

  const loadMasterData = useCallback(async () => {
    const [thuCatRes, chiCatRes, previewRes, contactsRes, empRes, coaRes] = await Promise.allSettled([
      financeCashApi.getCategories('Thu'),
      financeCashApi.getCategories('Chi'),
      taxHubApi.getUnpostedBankPreview({ limit: 1 }),
      crmContactsApi.getAll(),
      employeesApi.getAll(),
      dataService.refreshGenericData('finance_chart_of_accounts'),
    ]);

    const thuList = thuCatRes.status === 'fulfilled' && Array.isArray(thuCatRes.value.data?.data) ? thuCatRes.value.data.data : [];
    const chiList = chiCatRes.status === 'fulfilled' && Array.isArray(chiCatRes.value.data?.data) ? chiCatRes.value.data.data : [];
    setCashCategories({ Thu: thuList, Chi: chiList });

    if (contactsRes.status === 'fulfilled' && Array.isArray(contactsRes.value.data?.data)) {
      setContacts(contactsRes.value.data.data);
    }
    if (empRes.status === 'fulfilled' && Array.isArray(empRes.value.data?.data)) {
      setEmployees(empRes.value.data.data.filter((e) => e && e.isActive !== false));
    }

    const previewOpts = previewRes.status === 'fulfilled' && Array.isArray(previewRes.value.data?.accountingContext?.validPostingOptions)
      ? previewRes.value.data.accountingContext.validPostingOptions
      : [];
    if (previewRes.status === 'fulfilled' && previewRes.value.data?.accountingContext?.regime) {
      setAccountingRegime(previewRes.value.data.accountingContext.regime);
    }

    if (previewOpts.length > 0) {
      setPostingAccounts(previewOpts);
    } else if (coaRes.status === 'fulfilled' && Array.isArray(coaRes.value)) {
      const rows = coaRes.value as Array<{ code?: string; name?: string; parentCode?: string; status?: string }>;
      const parentSet = new Set(rows.map((r) => String(r.parentCode || '').trim()).filter(Boolean));
      const leaf = rows
        .filter((r) => r.code && !/ngừng|khóa/i.test(String(r.status || '')) && !parentSet.has(String(r.code).trim()))
        .map((r) => ({ code: String(r.code).trim(), name: String(r.name || '').trim() }))
        .sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }));
      setPostingAccounts(leaf);
    }
  }, []);

  useEffect(() => {
    void loadMasterData();
  }, [loadMasterData]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [banksRes, intRes, txRes, rulesRes] = await Promise.all([
        taxHubApi.getBankCashSyncSummary().catch(() => ({ data: { bankAccounts: [] } } as any)),
        cashIntegrationsApi.listIntegrations(),
        cashIntegrationsApi.listExternalTransactions({
          integrationId: txIntegrationFilter || undefined,
          reconcileStatus: txStatusFilter !== 'all' ? txStatusFilter : undefined,
          q: txSearch.trim() || undefined,
          page: txPage,
          limit: txPageSize,
        }),
        cashIntegrationsApi.listAutoRules(),
      ]);
      const rawBanks = (banksRes as any)?.data?.bankAccounts || [];
      setBankAccounts(Array.isArray(rawBanks) ? rawBanks : []);
      setIntegrations(intRes.data?.items || []);
      setExternalTxs(txRes.data?.items || []);
      setTxTotal(Number(txRes.data?.pagination?.total ?? txRes.data?.total ?? 0));
      setRules(rulesRes.data?.items || []);
      if (rulesRes.data?.defaults) {
        setDraftDefaults({ ...DEFAULT_DRAFT_SETTINGS_FORM, ...rulesRes.data.defaults });
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể tải dữ liệu cài đặt Tiền và Ngân hàng.');
    } finally {
      setLoading(false);
    }
  }, [txIntegrationFilter, txStatusFilter, txSearch, txPage, txPageSize]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const switchTab = (next: SettingsTabKey) => {
    setActiveTab(next);
    navigate(`/admin/finance/cash/settings?tab=${next}`, { replace: true });
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(`Đã sao chép ${label}.`);
    } catch {
      message.error('Không thể tự động sao chép, vui lòng bôi đen và sao chép thủ công.');
    }
  };

  // =========================================================================
  // Master Select Option Builders (100% real ERP master data)
  // =========================================================================
  const buildCategoryOptions = useCallback((txType: 'Thu' | 'Chi' | 'all', currentValue?: string) => {
    const base = txType === 'Thu'
      ? cashCategories.Thu
      : txType === 'Chi'
        ? cashCategories.Chi
        : [...cashCategories.Thu, ...cashCategories.Chi];
    const fromRules = rules
      .filter((r) => txType === 'all' || (txType === 'Thu' ? r.transferType !== 'out' : r.transferType !== 'in'))
      .map((r) => r.category);
    const merged = Array.from(new Set([
      ...base,
      ...fromRules,
      ...(currentValue && currentValue.trim() ? [currentValue.trim()] : []),
    ].filter(Boolean)));
    return merged.map((name) => ({ value: name, label: name }));
  }, [cashCategories, rules]);

  const buildAccountOptions = useCallback((currentValue?: string, cashOnly = false) => {
    const cashPrefix = accountingRegime === 'TT132' ? '1112' : '112';
    const filtered = cashOnly
      ? postingAccounts.filter((a) => a.code.startsWith(cashPrefix))
      : postingAccounts;
    const baseList = filtered.length > 0 ? filtered : postingAccounts;
    const opts = baseList.map((a) => ({
      value: a.code,
      label: a.name ? `${a.code} - ${a.name}` : a.code,
    }));
    const cur = String(currentValue || '').trim().toUpperCase();
    if (cur && !opts.some((o) => o.value === cur)) {
      opts.unshift({ value: cur, label: `${cur} - Tài khoản đã lưu` });
    }
    return opts;
  }, [postingAccounts, accountingRegime]);

  const buildPartyOptions = useCallback((currentRef?: string) => {
    const opts = [
      { value: 'other', label: 'Tự động từ giao dịch hoặc nhập tay' },
      ...contacts.map((c) => ({
        value: `contact:${c.key}`,
        label: `${roleLabel(c.type)} · ${c.name}${c.code ? ` (${c.code})` : ''}`,
      })),
      ...employees.map((e) => ({
        value: `employee:${e.id}`,
        label: `Nhân viên · ${e.name || e.fullName}${e.employeeCode || e.code ? ` (${e.employeeCode || e.code})` : ''}`,
      })),
    ];
    if (currentRef && currentRef !== 'other' && !opts.some((o) => o.value === currentRef)) {
      opts.push({ value: currentRef, label: `${currentRef} (đối tượng đã lưu)` });
    }
    return opts;
  }, [contacts, employees]);

  const resolvePartySelection = useCallback((partyRef: string) => {
    if (!partyRef || partyRef === 'other') {
      return { counterpartyType: '' as const, counterpartyContactId: '', name: '', address: '' };
    }
    if (partyRef.startsWith('contact:')) {
      const id = partyRef.slice('contact:'.length);
      const found = contacts.find((c) => c.key === id || c.id === id);
      const cType = (found?.type && ['customer', 'supplier', 'partner'].includes(found.type) ? found.type : 'customer') as 'customer' | 'supplier' | 'partner';
      return {
        counterpartyType: cType,
        counterpartyContactId: id,
        name: found?.name || '',
        address: found?.address || '',
      };
    }
    if (partyRef.startsWith('employee:')) {
      const id = partyRef.slice('employee:'.length);
      const found = employees.find((e) => e.id === id);
      return {
        counterpartyType: 'employee' as const,
        counterpartyContactId: id,
        name: found?.name || found?.fullName || '',
        address: '',
      };
    }
    return { counterpartyType: '' as const, counterpartyContactId: '', name: '', address: '' };
  }, [contacts, employees]);

  const resolveEmployeeIdForSelect = useCallback((staffCode?: string): string | undefined => {
    const clean = String(staffCode || '').trim();
    if (!clean) return undefined;
    const matched = resolveEmployeeByValue(employees, clean, 'code') || resolveEmployeeByValue(employees, clean, 'id');
    return matched?.id || clean;
  }, [employees]);

  const extractStaffCodeFromSelect = useCallback((selectedId: string, employee?: EnterpriseEmployee): string => {
    if (!selectedId) return '';
    const emp = employee || resolveEmployeeByValue(employees, selectedId, 'id');
    return String(emp?.employeeCode || emp?.code || selectedId).trim();
  }, [employees]);

  const bankSelectOptions = useMemo(() => (
    bankAccounts.map((b) => ({
      value: b.id,
      label: `${b.bankName || 'Ngân hàng'} (${b.accountNumber || b.id})`,
    }))
  ), [bankAccounts]);

  const integrationSelectOptions = useMemo(() => (
    integrations.map((i) => ({
      value: i.id,
      label: `${i.name} (${i.code})`,
    }))
  ), [integrations]);

  // =========================================================================
  // Quick-add Category handler (matching Phiếu thu + button)
  // =========================================================================
  const handleAddCategory = async () => {
    const clean = newCategoryName.trim();
    if (!clean || !categoryTarget) {
      message.warning('Hãy nhập tên loại phiếu.');
      return;
    }
    setSavingCategory(true);
    try {
      await financeCashApi.addCategory(categoryTarget.txType, clean);
      setCashCategories((prev) => ({
        ...prev,
        [categoryTarget.txType]: Array.from(new Set([...(prev[categoryTarget.txType] || []), clean])),
      }));
      if (categoryTarget.scope === 'defaults') {
        setDraftDefaults((prev) => ({ ...prev, [categoryTarget.field]: clean }));
      } else if (categoryTarget.scope === 'integration') {
        setIntForm((prev) => ({ ...prev, [categoryTarget.field]: clean }));
      } else if (categoryTarget.scope === 'rule') {
        setRuleForm((prev) => ({ ...prev, category: clean }));
      }
      message.success(`Đã thêm loại phiếu ${clean}.`);
      setNewCategoryName('');
      setCategoryTarget(null);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể thêm loại phiếu mới.');
    } finally {
      setSavingCategory(false);
    }
  };

  // =========================================================================
  // Integration CRUD handlers
  // =========================================================================
  const openCreateIntegration = () => {
    setEditingIntegration(null);
    setIntForm({ ...emptyIntegrationForm, voucherDefaults: { ...EMPTY_VOUCHER_DEFAULTS } });
    setIntModalOpen(true);
  };

  const openEditIntegration = (item: CashWebIntegration) => {
    setEditingIntegration(item);
    setIntForm({
      name: item.name,
      code: item.code,
      websiteUrl: item.websiteUrl || '',
      apiKey: item.apiKey || '',
      pullUrl: item.pullUrl || '',
      pullAuthHeader: item.pullAuthHeader || '',
      clearPullAuthHeader: false,
      paymentCodePrefixes: (item.paymentCodePrefixes || []).join(', '),
      defaultBankAccountId: item.defaultBankAccountId || '',
      defaultIncomeCategory: item.defaultIncomeCategory || 'Thu tiền gửi ngân hàng',
      defaultExpenseCategory: item.defaultExpenseCategory || 'Chi tiền gửi ngân hàng',
      defaultIncomeCreditAccount: item.defaultIncomeCreditAccount || '131',
      defaultExpenseDebitAccount: item.defaultExpenseDebitAccount || '331',
      descriptionTemplate: item.descriptionTemplate || '{{category}} - {{customerName}} ({{orderCode}})',
      voucherDefaults: { ...EMPTY_VOUCHER_DEFAULTS, ...(item.voucherDefaults || {}) },
      autoPostToCash: item.autoPostToCash,
      skipEinvoiceDraft: item.skipEinvoiceDraft,
      isActive: item.isActive,
    });
    setIntModalOpen(true);
  };

  const handleSaveIntegration = async () => {
    if (!intForm.name.trim()) {
      message.warning('Vui lòng nhập Tên website tích hợp.');
      return;
    }
    setSavingInt(true);
    try {
      const payload = {
        name: intForm.name.trim(),
        code: intForm.code.trim() || undefined,
        websiteUrl: intForm.websiteUrl.trim(),
        ...(intForm.apiKey.trim() ? { apiKey: intForm.apiKey.trim() } : {}),
        pullUrl: intForm.pullUrl.trim(),
        pullAuthHeader: intForm.pullAuthHeader.trim(),
        clearPullAuthHeader: !intForm.pullAuthHeader.trim(),
        paymentCodePrefixes: intForm.paymentCodePrefixes,
        defaultBankAccountId: intForm.defaultBankAccountId || '',
        defaultIncomeCategory: intForm.defaultIncomeCategory.trim() || 'Thu tiền gửi ngân hàng',
        defaultExpenseCategory: intForm.defaultExpenseCategory.trim() || 'Chi tiền gửi ngân hàng',
        defaultIncomeCreditAccount: intForm.defaultIncomeCreditAccount.trim() || '131',
        defaultExpenseDebitAccount: intForm.defaultExpenseDebitAccount.trim() || '331',
        descriptionTemplate: intForm.descriptionTemplate.trim() || '{{category}} - {{customerName}} ({{orderCode}})',
        voucherDefaults: intForm.voucherDefaults,
        autoPostToCash: intForm.autoPostToCash,
        skipEinvoiceDraft: intForm.skipEinvoiceDraft,
        isActive: intForm.isActive,
      };
      if (editingIntegration) {
        await cashIntegrationsApi.updateIntegration(editingIntegration.id, payload);
        message.success('Đã cập nhật kết nối web tích hợp.');
        setIntModalOpen(false);
      } else {
        const res = await cashIntegrationsApi.createIntegration(payload);
        setIntModalOpen(false);
        setIssuedKeyModal({
          open: true,
          name: res.data.integration.name,
          code: res.data.integration.code,
          apiKey: res.data.apiKey,
        });
        message.success('Đã tạo kết nối web tích hợp và cấp API Key.');
      }
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu kết nối web tích hợp.');
    } finally {
      setSavingInt(false);
    }
  };

  const handleRotateKey = async (item: CashWebIntegration) => {
    try {
      const res = await cashIntegrationsApi.rotateIntegrationKey(item.id);
      setIssuedKeyModal({
        open: true,
        name: item.name,
        code: item.code,
        apiKey: res.data.apiKey,
      });
      message.success('Đã cấp lại API Key mới.');
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể cấp lại API Key.');
    }
  };

  const handleDeleteIntegration = async (item: CashWebIntegration) => {
    try {
      await cashIntegrationsApi.deleteIntegration(item.id);
      message.success(`Đã xóa kết nối ${item.name}.`);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể xóa kết nối.');
    }
  };

  const handlePullIntegration = async (item: CashWebIntegration) => {
    setPullingId(item.id);
    try {
      const res = await cashIntegrationsApi.pullIntegration(item.id);
      const rec = res.data.reconciliation || {};
      message.success(
        `Đã đọc ${res.data.fetchedCount} giao dịch từ ${item.name}: thêm mới ${res.data.imported}, cập nhật ${res.data.updated}, khớp sao kê ${rec.matchedBank || 0}, tự động ghi sổ ${rec.postedCash || 0}.`,
      );
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể đọc giao dịch từ web tích hợp.');
      await loadAll();
    } finally {
      setPullingId('');
    }
  };

  const handleToggleAutoPostIntegration = async (item: CashWebIntegration, checked: boolean) => {
    const prevValue = item.autoPostToCash;
    setIntegrations((prev) => prev.map((row) => (row.id === item.id ? { ...row, autoPostToCash: checked } : row)));
    try {
      const res = await cashIntegrationsApi.updateIntegration(item.id, { autoPostToCash: checked });
      if (res.data?.integration) {
        setIntegrations((prev) => prev.map((row) => (row.id === item.id ? res.data.integration : row)));
      }
    } catch (err: any) {
      setIntegrations((prev) => prev.map((row) => (row.id === item.id ? { ...row, autoPostToCash: prevValue } : row)));
      message.error(err?.response?.data?.message || 'Không thể thay đổi chế độ tự động ghi.');
    }
  };

  const handleReconcileAll = async (forceAutoPost = false) => {
    setReconciling(true);
    try {
      const res = await cashIntegrationsApi.reconcileExternalTransactions({
        integrationId: txIntegrationFilter || undefined,
        ...(forceAutoPost ? { autoPostToCash: true } : {}),
      });
      const d = res.data;
      message.success(
        `Đã đối chiếu ${d.scanned} giao dịch web: khớp sao kê ${d.matchedBank}, đã ghi Sổ Thu chi ${d.postedCash} mới (${d.alreadyPosted} đã ghi trước đó), chưa thấy sao kê ${d.unmatched}, lệch tiền ${d.amountMismatch}.`,
      );
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể chạy đối chiếu.');
    } finally {
      setReconciling(false);
    }
  };

  // =========================================================================
  // Auto-rule CRUD handlers
  // =========================================================================
  const openCreateRule = () => {
    setEditingRule(null);
    setRuleForm({ ...emptyRuleForm, voucherDefaults: { ...EMPTY_VOUCHER_DEFAULTS } });
    setRuleModalOpen(true);
  };

  const openEditRule = (rule: CashAutoRule) => {
    const vd: CashVoucherDefaults = { ...EMPTY_VOUCHER_DEFAULTS, ...(rule.voucherDefaults || {}) };
    if (rule.transferType === 'in' && !vd.creditAccountCode && rule.counterAccountCode) {
      vd.creditAccountCode = rule.counterAccountCode;
    } else if (rule.transferType === 'out' && !vd.debitAccountCode && rule.counterAccountCode) {
      vd.debitAccountCode = rule.counterAccountCode;
    }
    setEditingRule(rule);
    setRuleForm({
      name: rule.name,
      transferType: rule.transferType,
      bankAccountId: rule.bankAccountId || '',
      integrationId: rule.integrationId || '',
      matchField: rule.matchField,
      matchMode: rule.matchMode,
      keywords: rule.keywords || '',
      category: rule.category || '',
      counterAccountCode: rule.counterAccountCode || '',
      counterpartyTemplate: rule.counterpartyTemplate || '',
      descriptionTemplate: rule.descriptionTemplate || '{{category}} - {{counterparty}}',
      voucherDefaults: vd,
      skipEinvoiceDraft: rule.skipEinvoiceDraft,
      autoPostToCash: rule.autoPostToCash,
      priority: rule.priority || 100,
      isActive: rule.isActive,
    });
    setRuleModalOpen(true);
  };

  const openDuplicateRule = (rule: CashAutoRule) => {
    const vd: CashVoucherDefaults = { ...EMPTY_VOUCHER_DEFAULTS, ...(rule.voucherDefaults || {}) };
    if (rule.transferType === 'in' && !vd.creditAccountCode && rule.counterAccountCode) {
      vd.creditAccountCode = rule.counterAccountCode;
    } else if (rule.transferType === 'out' && !vd.debitAccountCode && rule.counterAccountCode) {
      vd.debitAccountCode = rule.counterAccountCode;
    }
    setEditingRule(null);
    setRuleForm({
      name: `${rule.name} (Bản sao)`,
      transferType: rule.transferType,
      bankAccountId: rule.bankAccountId || '',
      integrationId: rule.integrationId || '',
      matchField: rule.matchField,
      matchMode: rule.matchMode,
      keywords: rule.keywords || '',
      category: rule.category || '',
      counterAccountCode: rule.counterAccountCode || '',
      counterpartyTemplate: rule.counterpartyTemplate || '',
      descriptionTemplate: rule.descriptionTemplate || '{{category}} - {{counterparty}}',
      voucherDefaults: vd,
      skipEinvoiceDraft: rule.skipEinvoiceDraft,
      autoPostToCash: rule.autoPostToCash,
      priority: (rule.priority || 100) + 5,
      isActive: true,
    });
    setRuleModalOpen(true);
  };

  const handleSaveRule = async () => {
    if (!ruleForm.name.trim() || !ruleForm.category.trim()) {
      message.warning('Vui lòng nhập Tên mẫu quy tắc và chọn Loại phiếu thu chi.');
      return;
    }
    setSavingRule(true);
    try {
      const vd = { ...ruleForm.voucherDefaults };
      const counterAcc = ruleForm.transferType === 'in'
        ? (vd.creditAccountCode || ruleForm.counterAccountCode || '')
        : ruleForm.transferType === 'out'
          ? (vd.debitAccountCode || ruleForm.counterAccountCode || '')
          : (ruleForm.counterAccountCode || vd.creditAccountCode || vd.debitAccountCode || '');

      const payload = {
        ...ruleForm,
        name: ruleForm.name.trim(),
        keywords: ruleForm.keywords.trim(),
        category: ruleForm.category.trim(),
        counterAccountCode: String(counterAcc || '').trim(),
        counterpartyTemplate: ruleForm.counterpartyTemplate.trim(),
        descriptionTemplate: ruleForm.descriptionTemplate.trim() || '{{category}} - {{counterparty}}',
        voucherDefaults: vd,
      };
      if (editingRule) {
        await cashIntegrationsApi.updateAutoRule(editingRule.id, payload);
        message.success('Đã cập nhật mẫu quy tắc tự động.');
      } else {
        await cashIntegrationsApi.createAutoRule(payload);
        message.success('Đã tạo mẫu quy tắc tự động mới.');
      }
      setRuleModalOpen(false);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu mẫu quy tắc tự động.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleSaveDraftDefaults = async () => {
    setSavingDefaults(true);
    try {
      const res = await cashIntegrationsApi.updateDraftDefaults(draftDefaults);
      if (res.data?.defaults) setDraftDefaults({ ...DEFAULT_DRAFT_SETTINGS_FORM, ...res.data.defaults });
      message.success('Đã lưu toàn bộ thiết lập mặc định tự động điền Thu chi.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu thiết lập mặc định.');
    } finally {
      setSavingDefaults(false);
    }
  };

  const handleResetDraftDefaults = async () => {
    setSavingDefaults(true);
    try {
      const res = await cashIntegrationsApi.resetDraftDefaults();
      if (res.data?.defaults) setDraftDefaults({ ...DEFAULT_DRAFT_SETTINGS_FORM, ...res.data.defaults });
      message.success('Đã khôi phục thiết lập mặc định ban đầu.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể khôi phục thiết lập mặc định.');
    } finally {
      setSavingDefaults(false);
    }
  };

  const handleDeleteRule = async (rule: CashAutoRule) => {
    try {
      await cashIntegrationsApi.deleteAutoRule(rule.id);
      message.success(`Đã xóa mẫu quy tắc ${rule.name}.`);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể xóa quy tắc.');
    }
  };

  const handleToggleRuleField = async (rule: CashAutoRule, field: 'isActive' | 'autoPostToCash' | 'skipEinvoiceDraft', value: boolean) => {
    const prevValue = rule[field];
    setRules((prev) => prev.map((row) => (row.id === rule.id ? { ...row, [field]: value } : row)));
    try {
      const res = await cashIntegrationsApi.updateAutoRule(rule.id, { [field]: value });
      if (res.data?.rule) {
        setRules((prev) => prev.map((row) => (row.id === rule.id ? res.data.rule : row)));
      }
    } catch (err: any) {
      setRules((prev) => prev.map((row) => (row.id === rule.id ? { ...row, [field]: prevValue } : row)));
      message.error(err?.response?.data?.message || 'Không thể cập nhật trạng thái quy tắc.');
    }
  };

  const handleSeedDefaultRules = async () => {
    setSeedingRules(true);
    try {
      const res = await cashIntegrationsApi.seedDefaultAutoRules();
      message.success(`Đã nạp ${res.data.createdCount} quy tắc chuẩn để bạn tùy chỉnh trực tiếp.`);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể nạp bộ quy tắc chuẩn.');
    } finally {
      setSeedingRules(false);
    }
  };

  // =========================================================================
  // Table columns
  // =========================================================================
  const integrationColumns = [
    {
      title: 'Website tích hợp',
      key: 'name',
      width: 240,
      render: (_: any, row: CashWebIntegration) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--text-primary, #0F172A)' }}>{row.name}</span>
            <Tag color={row.isActive ? 'green' : 'default'}>{row.isActive ? 'Đang bật' : 'Tạm dừng'}</Tag>
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Mã: {row.code}</span>
          {row.websiteUrl ? <span style={{ fontSize: 12, color: '#009688' }}>{row.websiteUrl}</span> : null}
        </div>
      ),
    },
    {
      title: 'API Key và Đồng bộ',
      key: 'api',
      width: 240,
      render: (_: any, row: CashWebIntegration) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12 }}>
          <span style={{ color: 'var(--text-secondary, #475569)', fontFamily: 'monospace', wordBreak: 'break-all' }}>{row.apiKey || row.apiKeyPrefix || '-'}</span>
          <span style={{ color: 'var(--text-muted, #64748B)' }}>
            Đọc API: {row.pullUrl ? row.pullUrl : 'Chỉ nhận đẩy từ web ngoài'}
          </span>
          <span style={{ color: 'var(--text-muted, #64748B)' }}>Đồng bộ gần nhất: {formatDateTime(row.lastSyncAt)}</span>
          {row.lastError ? <span style={{ color: '#DC2626' }}>Lỗi: {row.lastError}</span> : null}
        </div>
      ),
    },
    {
      title: 'Cấu hình Phiếu thu chi và Hạch toán',
      key: 'mapping',
      width: 280,
      render: (_: any, row: CashWebIntegration) => {
        const vd = row.voucherDefaults || {};
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12 }}>
            <span style={{ color: 'var(--text-secondary, #475569)' }}>Thu: {row.defaultIncomeCategory} (TK {row.defaultIncomeCreditAccount})</span>
            <span style={{ color: 'var(--text-secondary, #475569)' }}>Chi: {row.defaultExpenseCategory} (TK {row.defaultExpenseDebitAccount})</span>
            <span style={{ color: 'var(--text-muted, #64748B)' }}>Diễn giải: {row.descriptionTemplate}</span>
            {row.defaultBankAccountName ? (
              <span style={{ color: '#0F766E' }}>Ngân hàng: {row.defaultBankAccountName}</span>
            ) : null}
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {vd.department ? <Tag>{vd.department}</Tag> : null}
              {vd.staffEmployeeCode ? <Tag>NV: {vd.staffEmployeeCode}</Tag> : null}
              {vd.defaultStatus ? <Tag color={vd.defaultStatus === 'Chờ duyệt' ? 'orange' : 'green'}>{vd.defaultStatus}</Tag> : null}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Tự động ghi Thu chi',
      key: 'autoPost',
      width: 150,
      render: (_: any, row: CashWebIntegration) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Switch
            checked={row.autoPostToCash}
            onChange={(checked) => handleToggleAutoPostIntegration(row, checked)}
          />
          <span style={{ fontSize: 12, color: row.autoPostToCash ? '#0F766E' : '#64748B' }}>
            {row.autoPostToCash ? 'Tự ghi khi khớp sao kê' : 'Ghi thủ công'}
          </span>
        </div>
      ),
    },
    {
      title: 'Đối chiếu giao dịch',
      key: 'stats',
      width: 185,
      render: (_: any, row: CashWebIntegration) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12 }}>
          <span>Tổng giao dịch web: {row.stats.totalTxCount}</span>
          <span style={{ color: '#15803D' }}>Đã ghi sổ: {row.stats.postedCashCount}</span>
          <span style={{ color: '#0369A1' }}>Khớp sao kê chờ ghi: {row.stats.matchedBankCount}</span>
          {row.stats.unmatchedCount > 0 ? (
            <span style={{ color: '#C2410C' }}>Chưa thấy sao kê: {row.stats.unmatchedCount}</span>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 260,
      render: (_: any, row: CashWebIntegration) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Button icon={<CodeOutlined />} onClick={() => setGuideIntegration(row)}>
            Tài liệu API
          </Button>
          {row.pullUrl ? (
            <Button
              icon={<CloudDownloadOutlined />}
              loading={pullingId === row.id}
              onClick={() => handlePullIntegration(row)}
            >
              Đọc ngay
            </Button>
          ) : null}
          <Button className="ant-btn-square-icon" icon={<EditOutlined />} title="Sửa kết nối" onClick={() => openEditIntegration(row)} />
          <Popconfirm
            title="Cấp lại API Key mới? Key cũ sẽ ngừng hoạt động ngay lập tức."
            onConfirm={() => handleRotateKey(row)}
            okText="Cấp lại"
            cancelText="Hủy"
          >
            <Button className="ant-btn-square-icon" icon={<KeyOutlined />} title="Cấp lại API Key" />
          </Popconfirm>
          <Popconfirm
            title={`Xóa kết nối ${row.name} và toàn bộ giao dịch đã đồng bộ từ web này?`}
            onConfirm={() => handleDeleteIntegration(row)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button className="ant-btn-square-icon" danger icon={<DeleteOutlined />} title="Xóa kết nối" />
          </Popconfirm>
        </div>
      ),
    },
  ];

  const externalTxColumns = [
    {
      title: 'Nguồn web và Mã đơn',
      key: 'order',
      width: 220,
      render: (_: any, row: CashExternalTransaction) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: 'var(--text-primary, #0F172A)' }}>{row.orderCode || row.externalTxId}</span>
          <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{row.integrationName}</span>
          <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{formatDateTime(row.occurredAt)}</span>
        </div>
      ),
    },
    {
      title: 'Khách hàng và Nội dung',
      key: 'customer',
      width: 260,
      render: (_: any, row: CashExternalTransaction) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: 'var(--text-primary, #0F172A)' }}>{row.customerName || '-'}</span>
          {row.serviceName ? <span style={{ fontSize: 12, color: '#0F766E' }}>{row.serviceName}</span> : null}
          {row.description ? <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{row.description}</span> : null}
        </div>
      ),
    },
    {
      title: 'Số tiền',
      key: 'amount',
      width: 140,
      render: (_: any, row: CashExternalTransaction) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: row.direction === 'in' ? '#15803D' : '#DC2626' }}>
            {row.direction === 'in' ? '+' : '-'}{formatVnd(row.amount)}
          </span>
          {row.feeAmount > 0 ? (
            <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Thực nhận: {formatVnd(row.netAmount)}</span>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Đối chiếu sao kê và Sổ Thu chi',
      key: 'reconcile',
      width: 270,
      render: (_: any, row: CashExternalTransaction) => {
        const meta = RECONCILE_STATUS_META[row.reconcileStatus] || { label: row.reconcileStatus, color: 'default' };
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div>
              <Tag color={meta.color}>{meta.label}</Tag>
            </div>
            {row.bankSummary ? (
              <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>
                Sao kê: {row.bankSummary.bankBrand} {formatVnd(row.bankSummary.amount)} ({formatDateTime(row.bankSummary.transactionDate).slice(0, 10)})
              </span>
            ) : (
              <span style={{ fontSize: 12, color: '#C2410C' }}>Chưa tìm thấy dòng tương ứng trên sao kê ngân hàng</span>
            )}
            {row.cashSummary ? (
              <span style={{ fontSize: 12, color: '#15803D' }}>
                Phiếu thu chi: {row.cashSummary.code} ({row.cashSummary.status})
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      title: 'Thao tác',
      key: 'act',
      width: 90,
      render: (_: any, row: CashExternalTransaction) => (
        <Popconfirm
          title="Xóa bản ghi giao dịch đồng bộ này?"
          onConfirm={async () => {
            await cashIntegrationsApi.deleteExternalTransaction(row.id);
            message.success('Đã xóa bản ghi.');
            await loadAll();
          }}
          okText="Xóa"
          cancelText="Hủy"
        >
          <Button className="ant-btn-square-icon" danger icon={<DeleteOutlined />} title="Xóa bản ghi" />
        </Popconfirm>
      ),
    },
  ];

  const ruleColumns = [
    {
      title: 'Ưu tiên',
      dataIndex: 'priority',
      key: 'priority',
      width: 75,
    },
    {
      title: 'Tên mẫu quy tắc và Điều kiện nhận diện',
      key: 'name',
      width: 280,
      render: (_: any, row: CashAutoRule) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--text-primary, #0F172A)' }}>{row.name}</span>
            <Tag color={row.transferType === 'in' ? 'green' : row.transferType === 'out' ? 'red' : 'blue'}>
              {row.transferType === 'in' ? 'Phiếu thu' : row.transferType === 'out' ? 'Phiếu chi' : 'Thu và Chi'}
            </Tag>
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            {`${MATCH_FIELD_LABELS[row.matchField] || row.matchField} · ${MATCH_MODE_LABELS[row.matchMode] || row.matchMode}: ${row.keywords || 'Mọi giao dịch'}`}
          </span>
          {row.bankAccountName ? (
            <span style={{ fontSize: 12, color: '#0F766E' }}>Ngân hàng: {row.bankAccountName}</span>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Thiết lập Phiếu thu chi và Hạch toán',
      key: 'output',
      width: 310,
      render: (_: any, row: CashAutoRule) => {
        const vd = row.voucherDefaults || {};
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12 }}>
            <span style={{ color: 'var(--text-primary, #0F172A)', fontSize: 13 }}>{row.category}</span>
            <span style={{ color: 'var(--text-secondary, #475569)' }}>
              {vd.debitAccountCode || vd.creditAccountCode
                ? `TK Nợ: ${vd.debitAccountCode || 'Tự động'} · TK Có: ${vd.creditAccountCode || 'Tự động'}`
                : `TK đối ứng: ${row.counterAccountCode || 'Mặc định'}`}
            </span>
            {vd.counterpartyName || row.counterpartyTemplate ? (
              <span style={{ color: '#0F766E' }}>Đối tượng: {vd.counterpartyName || row.counterpartyTemplate}</span>
            ) : null}
            <span style={{ color: 'var(--text-muted, #64748B)' }}>Diễn giải: {row.descriptionTemplate}</span>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {vd.department ? <Tag>{vd.department}</Tag> : null}
              {vd.staffEmployeeCode ? <Tag>NV: {vd.staffEmployeeCode}</Tag> : null}
              {vd.defaultStatus ? <Tag color={vd.defaultStatus === 'Chờ duyệt' ? 'orange' : 'green'}>{vd.defaultStatus}</Tag> : null}
              {typeof vd.attachmentCount === 'number' && vd.attachmentCount > 0 ? <Tag>{vd.attachmentCount} chứng từ gốc</Tag> : null}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Tự động ghi sổ',
      key: 'autoPost',
      width: 120,
      render: (_: any, row: CashAutoRule) => (
        <Switch
          checked={row.autoPostToCash}
          onChange={(checked) => handleToggleRuleField(row, 'autoPostToCash', checked)}
        />
      ),
    },
    {
      title: 'Bỏ qua nháp HĐĐT',
      key: 'skipInv',
      width: 130,
      render: (_: any, row: CashAutoRule) => (
        <Switch
          checked={row.skipEinvoiceDraft}
          onChange={(checked) => handleToggleRuleField(row, 'skipEinvoiceDraft', checked)}
        />
      ),
    },
    {
      title: 'Trạng thái',
      key: 'active',
      width: 95,
      render: (_: any, row: CashAutoRule) => (
        <Switch
          checked={row.isActive}
          onChange={(checked) => handleToggleRuleField(row, 'isActive', checked)}
        />
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 140,
      render: (_: any, row: CashAutoRule) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button className="ant-btn-square-icon" icon={<EditOutlined />} title="Chỉnh sửa mẫu phiếu" onClick={() => openEditRule(row)} />
          <Button className="ant-btn-square-icon" icon={<CopyOutlined />} title="Nhân bản thành mẫu mới" onClick={() => openDuplicateRule(row)} />
          <Popconfirm
            title={`Xóa mẫu quy tắc ${row.name}?`}
            onConfirm={() => handleDeleteRule(row)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button className="ant-btn-square-icon" danger icon={<DeleteOutlined />} title="Xóa mẫu quy tắc" />
          </Popconfirm>
        </div>
      ),
    },
  ];

  const samplePushCurl = guideIntegration ? `curl -X POST "${originUrl}/api/v1/cash-integrations/external/transactions" \\
  -H "Authorization: Bearer <API_KEY_CUA_${guideIntegration.code.toUpperCase().replace(/[^A-Z0-9]/g, '_')}>" \\
  -H "Content-Type: application/json" \\
  -d '{
  "transactions": [
    {
      "externalTxId": "TX-2026-0001",
      "orderCode": "ORD1001",
      "direction": "in",
      "amount": 250000,
      "feeAmount": 0,
      "occurredAt": "2026-12-13T10:30:00+07:00",
      "customerName": "Nguyễn Văn A",
      "customerContact": "a@example.com",
      "serviceName": "Gói dịch vụ tháng 12",
      "description": "Thanh toán đơn hàng ORD1001",
      "bankAccountNumber": "6666662018",
      "status": "paid"
    }
  ]
}'` : '';

  const samplePullJson = `{
  "transactions": [
    {
      "externalTxId": "TX-2026-0001",
      "orderCode": "ORD1001",
      "direction": "in",
      "amount": 250000,
      "occurredAt": "2026-12-13T10:30:00+07:00",
      "customerName": "Nguyễn Văn A",
      "serviceName": "Gói dịch vụ tháng 12",
      "status": "paid"
    }
  ]
}`;

  const ruleIsExpense = ruleForm.transferType === 'out';
  const rulePartyRef = partyRefFromDefaults(ruleForm.voucherDefaults.counterpartyType, ruleForm.voucherDefaults.counterpartyContactId);
  const intPartyRef = partyRefFromDefaults(intForm.voucherDefaults.counterpartyType, intForm.voucherDefaults.counterpartyContactId);
  const defaultPartyRef = partyRefFromDefaults(draftDefaults.counterpartyType, draftDefaults.counterpartyContactId);

  return (
    <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, color: 'var(--text-primary, #0F172A)', fontWeight: 400 }}>
            Cài đặt Tiền và Ngân hàng
          </h2>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
            API tích hợp website ngoài, thiết lập nhiều mẫu Phiếu thu chi tự động và bộ quy tắc nhận diện giao dịch ngân hàng
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button icon={<ArrowRightOutlined />} onClick={() => navigate('/admin/finance/cash/transactions')}>
            Mở Sổ Thu, chi tiền
          </Button>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => { void loadMasterData(); void loadAll(); }}>
            Làm mới
          </Button>
        </div>
      </div>

      {/* Tab selector bar */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button
          type={activeTab === 'integrations' ? 'primary' : 'default'}
          icon={<ApiOutlined />}
          onClick={() => switchTab('integrations')}
          style={activeTab === 'integrations' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          API tích hợp Web ngoài
        </Button>
        <Button
          type={activeTab === 'transactions' ? 'primary' : 'default'}
          icon={<SyncOutlined />}
          onClick={() => switchTab('transactions')}
          style={activeTab === 'transactions' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          Giao dịch từ Web tích hợp
        </Button>
        <Button
          type={activeTab === 'rules' ? 'primary' : 'default'}
          icon={<SettingOutlined />}
          onClick={() => switchTab('rules')}
          style={activeTab === 'rules' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          Quy tắc tự động điền Diễn giải
        </Button>
        <Button
          type={activeTab === 'shops' ? 'primary' : 'default'}
          icon={<ShopOutlined />}
          onClick={() => switchTab('shops')}
          style={activeTab === 'shops' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          Cửa hàng và Nguồn thu
        </Button>
      </div>

      {/* TAB 1: EXTERNAL WEB INTEGRATIONS */}
      {activeTab === 'integrations' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
              Mỗi website ngoài có thể cấu hình riêng đầy đủ thông tin Phiếu thu chi (loại phiếu, khách hàng, nhân viên, phòng ban, tài khoản hạch toán, chứng từ gốc), cấp API Key riêng và bật tự động ghi Sổ Thu chi khi khớp sao kê.
            </span>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={openCreateIntegration}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Thêm kết nối Web tích hợp
            </Button>
          </div>

          <KTable
            rowKey="id"
            loading={loading}
            dataSource={integrations}
            columns={integrationColumns}
            scroll={{ x: 1240 }}
            pagination={{ pageSize: 10 }}
          />
        </div>
      ) : null}

      {/* TAB 2: EXTERNAL WEB TRANSACTIONS */}
      {activeTab === 'transactions' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Select
                style={{ width: 220 }}
                value={txIntegrationFilter}
                onChange={(val) => { setTxIntegrationFilter(val || ''); setTxPage(1); }}
                options={[{ value: '', label: 'Tất cả website tích hợp' }, ...integrationSelectOptions]}
              />
              <Select
                style={{ width: 220 }}
                value={txStatusFilter}
                onChange={(val) => { setTxStatusFilter(val || 'all'); setTxPage(1); }}
                options={[
                  { value: 'all', label: 'Tất cả trạng thái đối chiếu' },
                  { value: 'unmatched', label: 'Chưa thấy sao kê ngân hàng' },
                  { value: 'matched_bank', label: 'Đã khớp sao kê, chờ ghi sổ' },
                  { value: 'posted_cash', label: 'Đã ghi Sổ Thu chi' },
                  { value: 'amount_mismatch', label: 'Lệch số tiền sao kê' },
                ]}
              />
              <Input
                style={{ width: 260 }}
                placeholder="Tìm mã đơn, tên khách hàng, nội dung..."
                value={txSearch}
                onChange={(e) => { setTxSearch(e.target.value); setTxPage(1); }}
                allowClear
              />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button icon={<SyncOutlined />} loading={reconciling} onClick={() => handleReconcileAll(false)}>
                Đối chiếu sao kê
              </Button>
              <Popconfirm
                title="Đối chiếu và tự động ghi Sổ Thu chi toàn bộ giao dịch web đã khớp sao kê?"
                onConfirm={() => handleReconcileAll(true)}
                okText="Ghi sổ ngay"
                cancelText="Hủy"
              >
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  loading={reconciling}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                >
                  Tự động ghi giao dịch đã khớp
                </Button>
              </Popconfirm>
            </div>
          </div>

          <KTable
            rowKey="id"
            loading={loading}
            dataSource={externalTxs}
            columns={externalTxColumns}
            scroll={{ x: 980 }}
            pagination={{
              current: txPage,
              pageSize: txPageSize,
              total: txTotal,
              showSizeChanger: true,
              onChange: (page, size) => {
                setTxPage(size !== txPageSize ? 1 : page);
                setTxPageSize(size);
              },
            }}
            disableCache
          />
        </div>
      ) : null}

      {/* TAB 3: MULTI-PROFILE VOUCHER RULES & GLOBAL DEFAULTS */}
      {activeTab === 'rules' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Section 1: Global Editable Voucher Defaults (100% Dropdowns + Full Phiếu thu/chi fields) */}
          <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16, background: 'var(--bg-surface, #FFFFFF)', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>
                  1. Cấu hình Phiếu thu chi mặc định chung
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                  Áp dụng khi giao dịch ngân hàng chưa khớp mẫu riêng nào bên dưới. Biến mẫu hỗ trợ: {'{{category}}'}, {'{{counterparty}}'}, {'{{orderCode}}'}, {'{{bankName}}'}, {'{{provider}}'}.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Popconfirm
                  title="Khôi phục toàn bộ cấu hình mặc định về giá trị chuẩn ban đầu?"
                  onConfirm={handleResetDraftDefaults}
                  okText="Khôi phục"
                  cancelText="Hủy"
                >
                  <Button disabled={savingDefaults}>Khôi phục mặc định</Button>
                </Popconfirm>
                <Button
                  type="primary"
                  loading={savingDefaults}
                  onClick={handleSaveDraftDefaults}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                >
                  Lưu cấu hình mặc định
                </Button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(190px, 1fr))', gap: 12 }}>
              {/* Income default row */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Loại phiếu Thu mặc định</label>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    style={{ flex: 1, minWidth: 0 }}
                    placeholder="Chọn loại phiếu thu"
                    value={draftDefaults.incomeCategory || undefined}
                    onChange={(val) => setDraftDefaults((prev) => ({ ...prev, incomeCategory: String(val || '') }))}
                    options={buildCategoryOptions('Thu', draftDefaults.incomeCategory)}
                  />
                  <Button
                    className="ant-btn-square-icon"
                    icon={<PlusOutlined />}
                    title="Thêm loại phiếu thu"
                    onClick={() => { setNewCategoryName(''); setCategoryTarget({ scope: 'defaults', field: 'incomeCategory', txType: 'Thu' }); }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>TK Có mặc định khi Thu</label>
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="Chọn tài khoản"
                  value={draftDefaults.incomeCreditAccount || undefined}
                  onChange={(val) => setDraftDefaults((prev) => ({ ...prev, incomeCreditAccount: String(val || '') }))}
                  options={buildAccountOptions(draftDefaults.incomeCreditAccount)}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Đối tượng Thu khi thiếu tên</label>
                <Input
                  value={draftDefaults.incomeCounterparty}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, incomeCounterparty: e.target.value }))}
                  placeholder="Khách hàng chuyển khoản"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Mẫu diễn giải Thu mặc định</label>
                <Input
                  value={draftDefaults.incomeDescriptionTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, incomeDescriptionTemplate: e.target.value }))}
                  placeholder="{{category}} - {{counterparty}}"
                />
              </div>

              {/* Expense default row */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Loại phiếu Chi mặc định</label>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    style={{ flex: 1, minWidth: 0 }}
                    placeholder="Chọn loại phiếu chi"
                    value={draftDefaults.expenseCategory || undefined}
                    onChange={(val) => setDraftDefaults((prev) => ({ ...prev, expenseCategory: String(val || '') }))}
                    options={buildCategoryOptions('Chi', draftDefaults.expenseCategory)}
                  />
                  <Button
                    className="ant-btn-square-icon"
                    icon={<PlusOutlined />}
                    title="Thêm loại phiếu chi"
                    onClick={() => { setNewCategoryName(''); setCategoryTarget({ scope: 'defaults', field: 'expenseCategory', txType: 'Chi' }); }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>TK Nợ mặc định khi Chi</label>
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="Chọn tài khoản"
                  value={draftDefaults.expenseDebitAccount || undefined}
                  onChange={(val) => setDraftDefaults((prev) => ({ ...prev, expenseDebitAccount: String(val || '') }))}
                  options={buildAccountOptions(draftDefaults.expenseDebitAccount)}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Đối tượng Chi khi thiếu tên</label>
                <Input
                  value={draftDefaults.expenseCounterparty}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, expenseCounterparty: e.target.value }))}
                  placeholder="Đối tác nhận tiền"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Mẫu diễn giải Chi mặc định</label>
                <Input
                  value={draftDefaults.expenseDescriptionTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, expenseDescriptionTemplate: e.target.value }))}
                  placeholder="{{category}} - {{counterparty}}"
                />
              </div>

              {/* Intermediary row */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Loại phiếu Rút ví trung gian</label>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    style={{ flex: 1, minWidth: 0 }}
                    placeholder="Chọn loại phiếu"
                    value={draftDefaults.intermediaryCategory || undefined}
                    onChange={(val) => setDraftDefaults((prev) => ({ ...prev, intermediaryCategory: String(val || '') }))}
                    options={buildCategoryOptions('Thu', draftDefaults.intermediaryCategory)}
                  />
                  <Button
                    className="ant-btn-square-icon"
                    icon={<PlusOutlined />}
                    title="Thêm loại phiếu thu"
                    onClick={() => { setNewCategoryName(''); setCategoryTarget({ scope: 'defaults', field: 'intermediaryCategory', txType: 'Thu' }); }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>TK Có Rút ví trung gian</label>
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="Chọn tài khoản"
                  value={draftDefaults.intermediaryCreditAccount || undefined}
                  onChange={(val) => setDraftDefaults((prev) => ({ ...prev, intermediaryCreditAccount: String(val || '') }))}
                  options={buildAccountOptions(draftDefaults.intermediaryCreditAccount)}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Mẫu diễn giải Rút ví trung gian</label>
                <Input
                  value={draftDefaults.intermediaryDescriptionTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, intermediaryDescriptionTemplate: e.target.value }))}
                  placeholder="{{category}} - {{counterparty}}"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Nghiệp vụ mặc định</label>
                <Input
                  value={draftDefaults.businessTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, businessTemplate: e.target.value }))}
                  placeholder="Ví dụ: {{category}} hoặc Thu tiền dịch vụ"
                />
              </div>

              {/* Extended Phiếu thu / chi shared defaults */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Mã khách hàng hoặc đối tượng mặc định</label>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    style={{ flex: 1, minWidth: 0 }}
                    value={defaultPartyRef}
                    onChange={(val) => {
                      const picked = resolvePartySelection(String(val || 'other'));
                      setDraftDefaults((prev) => ({
                        ...prev,
                        counterpartyType: picked.counterpartyType,
                        counterpartyContactId: picked.counterpartyContactId,
                        ...(picked.address ? { counterpartyAddress: picked.address } : {}),
                      }));
                    }}
                    options={buildPartyOptions(defaultPartyRef)}
                  />
                  <Button
                    className="ant-btn-square-icon"
                    icon={<PlusOutlined />}
                    title="Thêm khách hàng hoặc đối tượng"
                    onClick={() => setContactCreateTarget('defaults')}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Người nộp hoặc người nhận mặc định</label>
                <Input
                  value={draftDefaults.payerNameTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, payerNameTemplate: e.target.value }))}
                  placeholder="Để trống lấy theo đối tượng giao dịch"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Địa chỉ mặc định</label>
                <Input
                  value={draftDefaults.counterpartyAddress}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, counterpartyAddress: e.target.value }))}
                  placeholder="Địa chỉ đối tượng mặc định"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Trạng thái phiếu mặc định</label>
                <Select
                  value={draftDefaults.defaultStatus}
                  onChange={(val) => setDraftDefaults((prev) => ({ ...prev, defaultStatus: val === 'Chờ duyệt' ? 'Chờ duyệt' : 'Đã hoàn thành' }))}
                  options={GLOBAL_STATUS_OPTIONS}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Nhân viên phụ trách mặc định</label>
                <EmployeeSelect
                  value={resolveEmployeeIdForSelect(draftDefaults.staffEmployeeCode)}
                  valueKey="id"
                  allowClear
                  placeholder="Chọn nhân viên"
                  onChange={(val, emp) => setDraftDefaults((prev) => ({ ...prev, staffEmployeeCode: extractStaffCodeFromSelect(String(val || ''), emp) }))}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Phòng ban mặc định</label>
                <DepartmentSelect
                  value={draftDefaults.department || undefined}
                  placeholder="Chọn hoặc thêm phòng ban"
                  onChange={(val) => setDraftDefaults((prev) => ({ ...prev, department: String(val || '') }))}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Kèm theo</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <InputNumber
                    min={0}
                    max={9999}
                    style={{ flex: 1, minWidth: 0 }}
                    value={draftDefaults.attachmentCount}
                    onChange={(val) => setDraftDefaults((prev) => ({ ...prev, attachmentCount: Math.max(0, Math.round(Number(val || 0))) }))}
                  />
                  <span style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)', whiteSpace: 'nowrap' }}>chứng từ gốc</span>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Loại tiền mặc định</label>
                <Select
                  value={draftDefaults.currency || 'VND'}
                  onChange={(val) => setDraftDefaults((prev) => ({ ...prev, currency: String(val || 'VND') }))}
                  options={CURRENCY_OPTIONS}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Mã tham chiếu mẫu</label>
                <Input
                  value={draftDefaults.referenceTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, referenceTemplate: e.target.value }))}
                  placeholder="Để trống lấy theo mã giao dịch ngân hàng"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Chứng từ gốc</label>
                <Input
                  value={draftDefaults.sourceDocumentNote}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, sourceDocumentNote: e.target.value }))}
                  placeholder="Ghi chú chứng từ gốc mặc định"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 2' }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Lý do nộp hoặc chi mặc định</label>
                <Input
                  value={draftDefaults.noteTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, noteTemplate: e.target.value }))}
                  placeholder="Để trống tự giữ nội dung chuyển khoản gốc từ ngân hàng"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Multiple Voucher Presets / Auto-Rules (unlimited profiles!) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>
                  2. Danh sách nhiều mẫu thiết lập Phiếu thu chi và Quy tắc nhận diện
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                  Bạn có thể thêm không giới hạn số lượng mẫu cấu hình phiếu thu chi cho từng loại giao dịch khác nhau (góp vốn, bán hàng, lãi ngân hàng, chi phần mềm, chi nhà cung cấp...). Mỗi mẫu cấu hình đầy đủ toàn bộ trường giống mẫu Phiếu thu chi.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button loading={seedingRules} onClick={handleSeedDefaultRules}>
                  Khôi phục mẫu chuẩn còn thiếu
                </Button>
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={openCreateRule}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                >
                  Thêm mẫu phiếu mới
                </Button>
              </div>
            </div>

            <KTable
              rowKey="id"
              loading={loading}
              dataSource={rules}
              columns={ruleColumns}
              scroll={{ x: 1180 }}
              pagination={{ pageSize: 20 }}
            />
          </div>
        </div>
      ) : null}

      {/* TAB 4: SHOP SOURCES MASTER & PER-SHOP REPORT */}
      {activeTab === 'shops' ? <ShopSourcesPanel /> : null}

      {/* ===================================================================== */}
      {/* MODAL: ADD / EDIT WEB INTEGRATION (Dropdowns + Full Phiếu Thu/Chi)   */}
      {/* ===================================================================== */}
      <Modal
        open={intModalOpen}
        title={editingIntegration ? `Cập nhật kết nối Web: ${editingIntegration.name}` : 'Thêm kết nối Web tích hợp'}
        onCancel={() => setIntModalOpen(false)}
        width="min(1180px, calc(100vw - 32px))"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setIntModalOpen(false)}>Đóng</Button>
            <Button
              type="primary"
              loading={savingInt}
              onClick={handleSaveIntegration}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              {editingIntegration ? 'Lưu thay đổi' : 'Tạo kết nối và cấp API Key'}
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Thông tin kết nối API Website</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(220px, 1fr))', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tên website tích hợp *</label>
              <Input
                placeholder="VD: Web bán hàng chính"
                value={intForm.name}
                onChange={(e) => setIntForm((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Mã kết nối</label>
              <Input
                placeholder="VD: web-ban-hang"
                disabled={Boolean(editingIntegration)}
                value={intForm.code}
                onChange={(e) => setIntForm((prev) => ({ ...prev, code: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Địa chỉ website</label>
              <Input
                placeholder="https://shop.example.com"
                value={intForm.websiteUrl}
                onChange={(e) => setIntForm((prev) => ({ ...prev, websiteUrl: e.target.value }))}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Đường dẫn API đọc danh sách giao dịch</label>
              <Input
                placeholder="https://shop.example.com/api/transactions"
                value={intForm.pullUrl}
                onChange={(e) => setIntForm((prev) => ({ ...prev, pullUrl: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Header xác thực khi ERP đọc API</label>
              <Input
                autoComplete="off"
                placeholder="VD: Bearer token-cua-web-ngoai"
                value={intForm.pullAuthHeader}
                onChange={(e) => setIntForm((prev) => ({ ...prev, pullAuthHeader: e.target.value, clearPullAuthHeader: false }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tiền tố mã giao dịch nhận diện</label>
              <Input
                placeholder="VD: DH, ORD, PAY"
                value={intForm.paymentCodePrefixes}
                onChange={(e) => setIntForm((prev) => ({ ...prev, paymentCodePrefixes: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: '1 / -1' }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>API Key tích hợp</label>
              <Input
                autoComplete="off"
                placeholder={editingIntegration ? 'Nhập hoặc chỉnh sửa API Key tích hợp' : 'Để trống để hệ thống tự sinh API Key'}
                value={intForm.apiKey}
                onChange={(e) => setIntForm((prev) => ({ ...prev, apiKey: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>Thiết lập Phiếu thu và Phiếu chi tự động cho kết nối này</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(190px, 1fr))', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 2' }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Loại phiếu Thu mặc định</label>
              <div style={{ display: 'flex', gap: 4 }}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="Chọn loại phiếu thu"
                  value={intForm.defaultIncomeCategory || undefined}
                  onChange={(val) => setIntForm((prev) => ({ ...prev, defaultIncomeCategory: String(val || '') }))}
                  options={buildCategoryOptions('Thu', intForm.defaultIncomeCategory)}
                />
                <Button
                  className="ant-btn-square-icon"
                  icon={<PlusOutlined />}
                  title="Thêm loại phiếu thu"
                  onClick={() => { setNewCategoryName(''); setCategoryTarget({ scope: 'integration', field: 'defaultIncomeCategory', txType: 'Thu' }); }}
                />
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 2' }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>TK Có mặc định khi Thu</label>
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="Chọn tài khoản"
                value={intForm.defaultIncomeCreditAccount || undefined}
                onChange={(val) => setIntForm((prev) => ({ ...prev, defaultIncomeCreditAccount: String(val || '') }))}
                options={buildAccountOptions(intForm.defaultIncomeCreditAccount)}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 2' }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Loại phiếu Chi mặc định</label>
              <div style={{ display: 'flex', gap: 4 }}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="Chọn loại phiếu chi"
                  value={intForm.defaultExpenseCategory || undefined}
                  onChange={(val) => setIntForm((prev) => ({ ...prev, defaultExpenseCategory: String(val || '') }))}
                  options={buildCategoryOptions('Chi', intForm.defaultExpenseCategory)}
                />
                <Button
                  className="ant-btn-square-icon"
                  icon={<PlusOutlined />}
                  title="Thêm loại phiếu chi"
                  onClick={() => { setNewCategoryName(''); setCategoryTarget({ scope: 'integration', field: 'defaultExpenseCategory', txType: 'Chi' }); }}
                />
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 2' }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>TK Nợ mặc định khi Chi</label>
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="Chọn tài khoản"
                value={intForm.defaultExpenseDebitAccount || undefined}
                onChange={(val) => setIntForm((prev) => ({ ...prev, defaultExpenseDebitAccount: String(val || '') }))}
                options={buildAccountOptions(intForm.defaultExpenseDebitAccount)}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Mã khách hàng hoặc đối tượng</label>
              <div style={{ display: 'flex', gap: 4 }}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  style={{ flex: 1, minWidth: 0 }}
                  value={intPartyRef}
                  onChange={(val) => {
                    const picked = resolvePartySelection(String(val || 'other'));
                    setIntForm((prev) => ({
                      ...prev,
                      voucherDefaults: {
                        ...prev.voucherDefaults,
                        counterpartyType: picked.counterpartyType,
                        counterpartyContactId: picked.counterpartyContactId,
                        ...(picked.name ? { counterpartyName: picked.name } : { counterpartyName: '' }),
                        ...(picked.address ? { counterpartyAddress: picked.address } : {}),
                      },
                    }));
                  }}
                  options={buildPartyOptions(intPartyRef)}
                />
                <Button
                  className="ant-btn-square-icon"
                  icon={<PlusOutlined />}
                  title="Thêm khách hàng"
                  onClick={() => setContactCreateTarget('integration')}
                />
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tên khách hàng hoặc đối tượng</label>
              <Input
                placeholder="Để trống tự lấy tên khách hàng từ web"
                value={intForm.voucherDefaults.counterpartyName || ''}
                onChange={(e) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, counterpartyName: e.target.value } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Người nộp hoặc người nhận</label>
              <Input
                placeholder="Để trống lấy theo tên đối tượng"
                value={intForm.voucherDefaults.payerNameTemplate || ''}
                onChange={(e) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, payerNameTemplate: e.target.value } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Địa chỉ</label>
              <Input
                placeholder="Địa chỉ đối tượng"
                value={intForm.voucherDefaults.counterpartyAddress || ''}
                onChange={(e) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, counterpartyAddress: e.target.value } }))}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Nhân viên</label>
              <EmployeeSelect
                value={resolveEmployeeIdForSelect(intForm.voucherDefaults.staffEmployeeCode)}
                valueKey="id"
                allowClear
                placeholder="Chọn nhân viên"
                onChange={(val, emp) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, staffEmployeeCode: extractStaffCodeFromSelect(String(val || ''), emp) } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Phòng ban</label>
              <DepartmentSelect
                value={intForm.voucherDefaults.department || undefined}
                placeholder="Chọn hoặc thêm phòng ban"
                onChange={(val) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, department: String(val || '') } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Nguồn tiền</label>
              <Input disabled value="Tiền gửi ngân hàng" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tài khoản ngân hàng mặc định</label>
              <BankAccountSelect
                allowClear
                placeholder="Chọn tài khoản ngân hàng"
                value={intForm.defaultBankAccountId || undefined}
                onChange={(val) => setIntForm((prev) => ({ ...prev, defaultBankAccountId: String(val || '') }))}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tham chiếu</label>
              <Input
                placeholder="Để trống lấy theo mã đơn hàng"
                value={intForm.voucherDefaults.referenceTemplate || ''}
                onChange={(e) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, referenceTemplate: e.target.value } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Kèm theo</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <InputNumber
                  min={0}
                  max={9999}
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="0"
                  value={intForm.voucherDefaults.attachmentCount ?? undefined}
                  onChange={(val) => setIntForm((prev) => ({
                    ...prev,
                    voucherDefaults: {
                      ...prev.voucherDefaults,
                      attachmentCount: val === null || val === undefined ? null : Math.max(0, Math.round(Number(val))),
                    },
                  }))}
                />
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)', whiteSpace: 'nowrap' }}>chứng từ gốc</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Trạng thái khi ghi</label>
              <Select
                value={intForm.voucherDefaults.defaultStatus || ''}
                onChange={(val) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, defaultStatus: (val || '') as any } }))}
                options={VOUCHER_STATUS_OPTIONS}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Loại tiền</label>
              <Select
                value={intForm.voucherDefaults.currency || 'VND'}
                onChange={(val) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, currency: String(val || 'VND') } }))}
                options={CURRENCY_OPTIONS}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 2' }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Chứng từ gốc</label>
              <Input
                placeholder="Ghi chú chứng từ gốc cho giao dịch từ web này"
                value={intForm.voucherDefaults.sourceDocumentNote || ''}
                onChange={(e) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, sourceDocumentNote: e.target.value } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 2' }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Lý do nộp hoặc chi</label>
              <Input
                placeholder="Ghi chú mặc định, để trống lấy nội dung chuyển khoản"
                value={intForm.voucherDefaults.noteTemplate || ''}
                onChange={(e) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, noteTemplate: e.target.value } }))}
              />
            </div>
          </div>

          {/* Hạch toán section matching Image 4 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Hạch toán mẫu</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Biến mẫu: {'{{category}}'}, {'{{customerName}}'}, {'{{orderCode}}'}, {'{{serviceName}}'}, {'{{integrationName}}'}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1.3fr', gap: 10 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Diễn giải mẫu</label>
                <Input
                  placeholder="{{category}} - {{customerName}} ({{orderCode}})"
                  value={intForm.descriptionTemplate}
                  onChange={(e) => setIntForm((prev) => ({ ...prev, descriptionTemplate: e.target.value }))}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>TK Nợ ưu tiên</label>
                <Select
                  showSearch
                  allowClear
                  optionFilterProp="label"
                  placeholder="Tự động theo loại phiếu"
                  value={intForm.voucherDefaults.debitAccountCode || undefined}
                  onChange={(val) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, debitAccountCode: String(val || '') } }))}
                  options={buildAccountOptions(intForm.voucherDefaults.debitAccountCode)}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>TK Có ưu tiên</label>
                <Select
                  showSearch
                  allowClear
                  optionFilterProp="label"
                  placeholder="Tự động theo loại phiếu"
                  value={intForm.voucherDefaults.creditAccountCode || undefined}
                  onChange={(val) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, creditAccountCode: String(val || '') } }))}
                  options={buildAccountOptions(intForm.voucherDefaults.creditAccountCode)}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Nghiệp vụ</label>
                <Input
                  placeholder="Tích hợp web: {{integrationName}}"
                  value={intForm.voucherDefaults.businessTemplate || ''}
                  onChange={(e) => setIntForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, businessTemplate: e.target.value } }))}
                />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {DESCRIPTION_TEMPLATE_PRESETS.map((preset) => (
                <Tag
                  key={preset}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setIntForm((prev) => ({ ...prev, descriptionTemplate: preset }))}
                >
                  {preset}
                </Tag>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', paddingTop: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={intForm.autoPostToCash}
                onChange={(checked) => setIntForm((prev) => ({ ...prev, autoPostToCash: checked }))}
              />
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tự động ghi Sổ Thu chi khi khớp sao kê</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={intForm.skipEinvoiceDraft}
                onChange={(checked) => setIntForm((prev) => ({ ...prev, skipEinvoiceDraft: checked }))}
              />
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Không tự tạo bản nháp hóa đơn điện tử</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={intForm.isActive}
                onChange={(checked) => setIntForm((prev) => ({ ...prev, isActive: checked }))}
              />
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Kích hoạt kết nối</span>
            </div>
          </div>
        </div>
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: ADD / EDIT RULE PROFILE (Mirrors Phiếu Thu / Phiếu Chi Image 4) */}
      {/* ===================================================================== */}
      <Modal
        open={ruleModalOpen}
        title={editingRule ? `Cấu hình mẫu phiếu: ${editingRule.name}` : 'Thêm mẫu thiết lập Phiếu thu chi tự động'}
        onCancel={() => setRuleModalOpen(false)}
        width="min(1200px, calc(100vw - 32px))"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setRuleModalOpen(false)}>Đóng</Button>
            <Button
              type="primary"
              loading={savingRule}
              onClick={handleSaveRule}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Lưu mẫu phiếu
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Rule condition strip */}
          <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Điều kiện áp dụng mẫu phiếu</div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 0.7fr 1.2fr 1.1fr 1.8fr 1.2fr', gap: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Tên mẫu quy tắc *</label>
              <Input
                placeholder="VD: Nhận vốn góp của chủ sở hữu"
                value={ruleForm.name}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Ưu tiên</label>
              <InputNumber
                min={1}
                max={9999}
                style={{ width: '100%' }}
                value={ruleForm.priority}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, priority: Number(val || 100) }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Vùng kiểm tra</label>
              <Select
                value={ruleForm.matchField}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, matchField: val }))}
                options={MATCH_FIELD_OPTIONS}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Kiểu so khớp</label>
              <Select
                value={ruleForm.matchMode}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, matchMode: val }))}
                options={MATCH_MODE_OPTIONS}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Từ khóa nhận diện</label>
              <Input
                placeholder="VD: gop von, von gop"
                value={ruleForm.keywords}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, keywords: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>Riêng website</label>
              <Select
                allowClear
                placeholder="Tất cả nguồn"
                value={ruleForm.integrationId || undefined}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, integrationId: String(val || '') }))}
                options={integrationSelectOptions}
              />
            </div>
          </div>

          {/* Exact Image-4 Voucher Top Strip: Phiếu thu tiền / Phiếu chi tiền + Chọn loại phiếu + (+) */}
          <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>
            {ruleIsExpense ? 'Phiếu chi' : 'Phiếu thu'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Select
              style={{ width: 210 }}
              value={ruleForm.transferType}
              onChange={(val) => setRuleForm((prev) => ({ ...prev, transferType: val }))}
              options={TRANSFER_TYPE_OPTIONS}
            />
            <div style={{ display: 'flex', gap: 4, flex: 1, minWidth: 260, maxWidth: 520 }}>
              <Select
                showSearch
                optionFilterProp="label"
                style={{ flex: 1, minWidth: 0 }}
                placeholder="Chọn loại phiếu *"
                value={ruleForm.category || undefined}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, category: String(val || '') }))}
                options={buildCategoryOptions(ruleForm.transferType === 'out' ? 'Chi' : ruleForm.transferType === 'in' ? 'Thu' : 'all', ruleForm.category)}
              />
              <Button
                className="ant-btn-square-icon"
                icon={<PlusOutlined />}
                title="Thêm loại phiếu mới"
                onClick={() => {
                  setNewCategoryName('');
                  setCategoryTarget({ scope: 'rule', txType: ruleIsExpense ? 'Chi' : 'Thu' });
                }}
              />
            </div>
          </div>

          {/* Exact Image-4 4-column Voucher Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 1fr) minmax(280px, 2.2fr) minmax(175px, 1fr) minmax(175px, 1fr)', columnGap: 14, rowGap: 10, alignItems: 'start' }}>
            {/* Row 1 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>{ruleIsExpense ? 'Mã nhà cung cấp' : 'Mã khách hàng'}</label>
              <div style={{ display: 'flex', gap: 4 }}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  style={{ flex: 1, minWidth: 0 }}
                  value={rulePartyRef}
                  onChange={(val) => {
                    const picked = resolvePartySelection(String(val || 'other'));
                    setRuleForm((prev) => ({
                      ...prev,
                      counterpartyTemplate: picked.name || prev.counterpartyTemplate,
                      voucherDefaults: {
                        ...prev.voucherDefaults,
                        counterpartyType: picked.counterpartyType,
                        counterpartyContactId: picked.counterpartyContactId,
                        counterpartyName: picked.name || '',
                        ...(picked.address ? { counterpartyAddress: picked.address } : {}),
                      },
                    }));
                  }}
                  options={buildPartyOptions(rulePartyRef)}
                />
                <Button
                  className="ant-btn-square-icon"
                  icon={<PlusOutlined />}
                  title={ruleIsExpense ? 'Thêm nhà cung cấp' : 'Thêm khách hàng'}
                  onClick={() => setContactCreateTarget('rule')}
                />
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>{ruleIsExpense ? 'Tên nhà cung cấp hoặc đối tượng' : 'Tên khách hàng hoặc đối tượng'}</label>
              <Input
                placeholder="Để trống lấy từ sao kê, hoặc nhập VD: {{bankName}}"
                value={ruleForm.voucherDefaults.counterpartyName || ruleForm.counterpartyTemplate}
                onChange={(e) => {
                  const next = e.target.value;
                  setRuleForm((prev) => ({
                    ...prev,
                    counterpartyTemplate: next,
                    voucherDefaults: { ...prev.voucherDefaults, counterpartyName: next.includes('{{') ? '' : next },
                  }));
                }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Ngày hạch toán</label>
              <Input disabled value="Theo ngày giao dịch" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>{ruleIsExpense ? 'Tổng tiền chi' : 'Tổng tiền thu'}</label>
              <Input disabled value="Theo sao kê ngân hàng" />
            </div>

            {/* Row 2 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>{ruleIsExpense ? 'Người nhận' : 'Người nộp'}</label>
              <Input
                placeholder="Để trống lấy theo đối tượng"
                value={ruleForm.voucherDefaults.payerNameTemplate || ''}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, payerNameTemplate: e.target.value } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Địa chỉ</label>
              <Input
                placeholder="Địa chỉ khách hàng hoặc đối tác"
                value={ruleForm.voucherDefaults.counterpartyAddress || ''}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, counterpartyAddress: e.target.value } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>{ruleIsExpense ? 'Ngày phiếu chi' : 'Ngày phiếu thu'}</label>
              <Input disabled value="Theo ngày giao dịch" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>{ruleIsExpense ? 'Số phiếu chi' : 'Số phiếu thu'}</label>
              <Input disabled value="Tự cấp khi lưu" />
            </div>

            {/* Row 3 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Nhân viên</label>
              <EmployeeSelect
                value={resolveEmployeeIdForSelect(ruleForm.voucherDefaults.staffEmployeeCode)}
                valueKey="id"
                allowClear
                placeholder="Chọn nhân viên"
                onChange={(val, emp) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, staffEmployeeCode: extractStaffCodeFromSelect(String(val || ''), emp) } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>{ruleIsExpense ? 'Lý do chi' : 'Lý do nộp'}</label>
              <Input
                placeholder="Ghi chú, để trống lấy nội dung chuyển khoản"
                value={ruleForm.voucherDefaults.noteTemplate || ''}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, noteTemplate: e.target.value } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Kèm theo</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <InputNumber
                  min={0}
                  max={9999}
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="0"
                  value={ruleForm.voucherDefaults.attachmentCount ?? undefined}
                  onChange={(val) => setRuleForm((prev) => ({
                    ...prev,
                    voucherDefaults: {
                      ...prev.voucherDefaults,
                      attachmentCount: val === null || val === undefined ? null : Math.max(0, Math.round(Number(val))),
                    },
                  }))}
                />
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)', whiteSpace: 'nowrap' }}>chứng từ gốc</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Trạng thái</label>
              <Select
                value={ruleForm.voucherDefaults.defaultStatus || ''}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, defaultStatus: (val || '') as any } }))}
                options={VOUCHER_STATUS_OPTIONS}
              />
            </div>

            {/* Row 4 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tham chiếu</label>
              <Input
                placeholder="Mã tham chiếu mẫu, VD: {{orderCode}}"
                value={ruleForm.voucherDefaults.referenceTemplate || ''}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, referenceTemplate: e.target.value } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Nguồn tiền</label>
              <Input disabled value="Tiền gửi ngân hàng" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 2' }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tài khoản ngân hàng áp dụng</label>
              <Select
                showSearch
                optionFilterProp="label"
                allowClear
                placeholder="Tất cả tài khoản ngân hàng"
                value={ruleForm.bankAccountId || undefined}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, bankAccountId: String(val || '') }))}
                options={bankSelectOptions}
              />
            </div>

            {/* Row 5 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Phòng ban</label>
              <DepartmentSelect
                value={ruleForm.voucherDefaults.department || undefined}
                placeholder="Chọn hoặc thêm phòng ban"
                onChange={(val) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, department: String(val || '') } }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 3' }}>
              <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Chứng từ gốc</label>
              <Input
                placeholder="Ghi chú chứng từ gốc đính kèm vào phiếu"
                value={ruleForm.voucherDefaults.sourceDocumentNote || ''}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, sourceDocumentNote: e.target.value } }))}
              />
            </div>
          </div>

          {/* Exact Image-4 Hạch toán block */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Hạch toán</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Loại tiền</span>
                <Select
                  style={{ width: 110 }}
                  value={ruleForm.voucherDefaults.currency || 'VND'}
                  onChange={(val) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, currency: String(val || 'VND') } }))}
                  options={CURRENCY_OPTIONS}
                />
              </div>
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 820 }}>
                <thead>
                  <tr style={{ background: '#FAFAFA', textAlign: 'left', fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>
                    <th style={{ padding: '8px 10px', width: 36, fontWeight: 400 }}>#</th>
                    <th style={{ padding: '8px 10px', minWidth: 250, fontWeight: 400 }}>Diễn giải</th>
                    <th style={{ padding: '8px 10px', width: 195, fontWeight: 400 }}>TK Nợ</th>
                    <th style={{ padding: '8px 10px', width: 195, fontWeight: 400 }}>TK Có</th>
                    <th style={{ padding: '8px 10px', width: 130, fontWeight: 400 }}>Số tiền</th>
                    <th style={{ padding: '8px 10px', minWidth: 190, fontWeight: 400 }}>Nghiệp vụ</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ padding: '8px 10px', fontSize: 13, color: 'var(--text-muted, #64748B)' }}>1</td>
                    <td style={{ padding: '8px 10px' }}>
                      <Input
                        placeholder="{{category}} - {{counterparty}}"
                        value={ruleForm.descriptionTemplate}
                        onChange={(e) => setRuleForm((prev) => ({ ...prev, descriptionTemplate: e.target.value }))}
                      />
                    </td>
                    <td style={{ padding: '8px 10px' }}>
                      <CoaAccountSelect
                        allowClear
                        leafOnly={false}
                        placeholder={ruleForm.transferType === 'in' ? 'TK ngân hàng (tự động)' : 'Chọn TK Nợ'}
                        value={ruleForm.voucherDefaults.debitAccountCode || undefined}
                        onChange={(val) => {
                          const code = String(val || '');
                          setRuleForm((prev) => ({
                            ...prev,
                            ...(prev.transferType === 'out' ? { counterAccountCode: code } : {}),
                            voucherDefaults: { ...prev.voucherDefaults, debitAccountCode: code },
                          }));
                        }}
                      />
                    </td>
                    <td style={{ padding: '8px 10px' }}>
                      <CoaAccountSelect
                        allowClear
                        leafOnly={false}
                        placeholder={ruleForm.transferType === 'out' ? 'TK ngân hàng (tự động)' : 'Chọn TK Có'}
                        value={ruleForm.voucherDefaults.creditAccountCode || undefined}
                        onChange={(val) => {
                          const code = String(val || '');
                          setRuleForm((prev) => ({
                            ...prev,
                            ...(prev.transferType !== 'out' ? { counterAccountCode: code } : {}),
                            voucherDefaults: { ...prev.voucherDefaults, creditAccountCode: code },
                          }));
                        }}
                      />
                    </td>
                    <td style={{ padding: '8px 10px' }}>
                      <Input disabled value="Theo sao kê" />
                    </td>
                    <td style={{ padding: '8px 10px' }}>
                      <Input
                        placeholder="Ví dụ: {{category}}"
                        value={ruleForm.voucherDefaults.businessTemplate || ''}
                        onChange={(e) => setRuleForm((prev) => ({ ...prev, voucherDefaults: { ...prev.voucherDefaults, businessTemplate: e.target.value } }))}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Mẫu diễn giải nhanh:</span>
              {DESCRIPTION_TEMPLATE_PRESETS.map((preset) => (
                <Tag
                  key={preset}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setRuleForm((prev) => ({ ...prev, descriptionTemplate: preset }))}
                >
                  {preset}
                </Tag>
              ))}
            </div>
          </div>

          {/* Attachment info matching Image 4 footer area */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
            <PaperClipOutlined />
            <span>Đính kèm: Số chứng từ gốc khai báo ở mục Kèm theo sẽ tự động điền vào từng phiếu; tệp đính kèm được bổ sung trên phiếu sau khi ghi sổ.</span>
          </div>

          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', paddingTop: 2 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={ruleForm.autoPostToCash}
                onChange={(checked) => setRuleForm((prev) => ({ ...prev, autoPostToCash: checked }))}
              />
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tự động ghi Sổ Thu chi khi khớp quy tắc</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={ruleForm.skipEinvoiceDraft}
                onChange={(checked) => setRuleForm((prev) => ({ ...prev, skipEinvoiceDraft: checked }))}
              />
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Không tạo bản nháp hóa đơn điện tử</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={ruleForm.isActive}
                onChange={(checked) => setRuleForm((prev) => ({ ...prev, isActive: checked }))}
              />
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Đang kích hoạt</span>
            </div>
          </div>
        </div>
      </Modal>

      {/* MODAL: ONE-TIME API KEY */}
      <Modal
        open={issuedKeyModal.open}
        title={`API Key tích hợp: ${issuedKeyModal.name}`}
        onCancel={() => setIssuedKeyModal((prev) => ({ ...prev, open: false }))}
        width={620}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button
              type="primary"
              onClick={() => setIssuedKeyModal((prev) => ({ ...prev, open: false }))}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Đã lưu API Key
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Alert
            type="warning"
            showIcon
            message="Hãy sao chép và lưu API Key ngay bây giờ"
            description="Vì lý do bảo mật, ERP chỉ hiển thị API Key đầy đủ đúng một lần duy nhất. Nếu bị mất, bạn có thể dùng nút Cấp lại API Key."
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <Input value={issuedKeyModal.apiKey} readOnly style={{ fontFamily: 'monospace' }} />
            <Button icon={<CopyOutlined />} onClick={() => copyText(issuedKeyModal.apiKey, 'API Key')}>
              Sao chép
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL: API INTEGRATION GUIDE */}
      <Modal
        open={Boolean(guideIntegration)}
        title={guideIntegration ? `Tài liệu tích hợp API: ${guideIntegration.name}` : 'Tài liệu tích hợp API'}
        onCancel={() => setGuideIntegration(null)}
        width={780}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setGuideIntegration(null)}>Đóng</Button>
          </div>
        }
      >
        {guideIntegration ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
              Website ngoài có thể tích hợp theo 1 trong 2 cách (hoặc kết hợp cả hai):
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                Cách 1: Web ngoài đẩy giao dịch vào ERP ngay khi phát sinh
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                Endpoint gửi giao dịch: POST {originUrl}/api/v1/cash-integrations/external/transactions
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                Endpoint đọc lại trạng thái đối chiếu: GET {originUrl}/api/v1/cash-integrations/external/transactions
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button icon={<CopyOutlined />} onClick={() => copyText(samplePushCurl, 'lệnh cURL mẫu')}>
                  Sao chép lệnh mẫu
                </Button>
              </div>
              <pre style={{ margin: 0, padding: 12, borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', background: 'var(--bg-surface, #FFFFFF)', fontSize: 12, overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                {samplePushCurl}
              </pre>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                Cách 2: ERP chủ động đọc danh sách giao dịch từ API của web ngoài
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                Khai báo Pull URL trong cấu hình kết nối và trả về JSON có mảng transactions hoặc data theo mẫu sau:
              </div>
              <pre style={{ margin: 0, padding: 12, borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', background: 'var(--bg-surface, #FFFFFF)', fontSize: 12, overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                {samplePullJson}
              </pre>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* MODAL: QUICK ADD CASH CATEGORY */}
      <Modal
        open={Boolean(categoryTarget)}
        title={`Thêm loại phiếu ${categoryTarget?.txType === 'Chi' ? 'chi' : 'thu'}`}
        onCancel={() => !savingCategory && setCategoryTarget(null)}
        width={440}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={savingCategory} onClick={() => setCategoryTarget(null)}>Hủy</Button>
            <Button
              type="primary"
              loading={savingCategory}
              onClick={handleAddCategory}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Lưu loại phiếu
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tên loại phiếu *</label>
          <Input
            maxLength={100}
            placeholder="Nhập tên loại phiếu mới"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            onPressEnter={() => void handleAddCategory()}
          />
        </div>
      </Modal>

      {/* INLINE QUICK CREATE CRM CONTACT (Matching Phiếu thu + button) */}
      <CRMContactsModule
        type={contactCreateTarget === 'rule' && ruleIsExpense ? 'supplier' : 'customer'}
        createDialogOpen={Boolean(contactCreateTarget)}
        onCreateDialogClose={() => setContactCreateTarget(null)}
        onCreated={(contact) => {
          setContacts((prev) => [...prev.filter((item) => item.key !== contact.key), contact]);
          const cType = (['customer', 'supplier', 'partner'].includes(contact.type) ? contact.type : 'customer') as 'customer' | 'supplier' | 'partner';
          if (contactCreateTarget === 'defaults') {
            setDraftDefaults((prev) => ({
              ...prev,
              counterpartyType: cType,
              counterpartyContactId: contact.key,
              counterpartyAddress: contact.address || prev.counterpartyAddress,
            }));
          } else if (contactCreateTarget === 'integration') {
            setIntForm((prev) => ({
              ...prev,
              voucherDefaults: {
                ...prev.voucherDefaults,
                counterpartyType: cType,
                counterpartyContactId: contact.key,
                counterpartyName: contact.name,
                counterpartyAddress: contact.address || prev.voucherDefaults.counterpartyAddress,
              },
            }));
          } else if (contactCreateTarget === 'rule') {
            setRuleForm((prev) => ({
              ...prev,
              counterpartyTemplate: contact.name,
              voucherDefaults: {
                ...prev.voucherDefaults,
                counterpartyType: cType,
                counterpartyContactId: contact.key,
                counterpartyName: contact.name,
                counterpartyAddress: contact.address || prev.voucherDefaults.counterpartyAddress,
              },
            }));
          }
          setContactCreateTarget(null);
        }}
      />
    </div>
  );
};
