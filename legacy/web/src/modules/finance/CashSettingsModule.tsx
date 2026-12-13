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
  WarningOutlined,
  CheckCircleOutlined,
  CodeOutlined,
  CloudDownloadOutlined,
  SettingOutlined,
  ArrowRightOutlined,
} from '@ant-design/icons';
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
import {
  cashIntegrationsApi,
  taxHubApi,
  CashWebIntegration,
  CashExternalTransaction,
  CashBankReconciliationAlerts,
  CashAutoRule,
  CashDraftDefaultSettings,
  TaxHubBankCashSummaryItem,
} from '../../api/endpoints';

type SettingsTabKey = 'integrations' | 'transactions' | 'alerts' | 'rules';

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
  { value: 'in', label: 'Tiền vào (Phiếu Thu)' },
  { value: 'out', label: 'Tiền ra (Phiếu Chi)' },
  { value: 'all', label: 'Cả Tiền vào và Tiền ra' },
];

const MATCH_FIELD_OPTIONS = [
  { value: 'content', label: 'Nội dung chuyển tiền' },
  { value: 'counterparty', label: 'Tên đối tượng chuyển nhận' },
  { value: 'reference', label: 'Mã tham chiếu ngân hàng' },
  { value: 'any', label: 'Cả nội dung, đối tượng và mã tham chiếu' },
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
  businessTemplate: 'Đồng bộ ngân hàng ({{provider}})',
};

const MATCH_MODE_OPTIONS = [
  { value: 'contains', label: 'Chứa bất kỳ từ khóa nào' },
  { value: 'starts_with', label: 'Bắt đầu bằng từ khóa' },
  { value: 'exact', label: 'Khớp chính xác hoàn toàn' },
  { value: 'regex', label: 'Biểu thức chính quy' },
];

const DESCRIPTION_TEMPLATE_PRESETS = [
  '{{category}} - {{customerName}} ({{orderCode}})',
  '{{category}} - {{counterparty}}',
  '{{category}} - {{serviceName}} - {{customerName}}',
  '{{integrationName}} - {{orderCode}} - {{customerName}}',
];

const emptyIntegrationForm = {
  name: '',
  code: '',
  websiteUrl: '',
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
  skipEinvoiceDraft: false,
  autoPostToCash: false,
  priority: 100,
  isActive: true,
};

export const CashSettingsModule: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const parseTabFromSearch = (search: string): SettingsTabKey => {
    const t = new URLSearchParams(search).get('tab');
    if (t === 'transactions' || t === 'alerts' || t === 'rules' || t === 'integrations') {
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
  const [alerts, setAlerts] = useState<CashBankReconciliationAlerts | null>(null);
  const [rules, setRules] = useState<CashAutoRule[]>([]);
  const [draftDefaults, setDraftDefaults] = useState<CashDraftDefaultSettings>(DEFAULT_DRAFT_SETTINGS_FORM);
  const [savingDefaults, setSavingDefaults] = useState(false);

  // Filters for external transactions tab
  const [txIntegrationFilter, setTxIntegrationFilter] = useState<string>('');
  const [txStatusFilter, setTxStatusFilter] = useState<string>('all');
  const [txSearch, setTxSearch] = useState<string>('');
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

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [banksRes, intRes, txRes, alertsRes, rulesRes] = await Promise.all([
        taxHubApi.getBankCashSyncSummary().catch(() => ({ data: { bankAccounts: [] } } as any)),
        cashIntegrationsApi.listIntegrations(),
        cashIntegrationsApi.listExternalTransactions({
          integrationId: txIntegrationFilter || undefined,
          reconcileStatus: txStatusFilter !== 'all' ? txStatusFilter : undefined,
          q: txSearch.trim() || undefined,
          limit: 300,
        }),
        cashIntegrationsApi.getReconciliationAlerts(),
        cashIntegrationsApi.listAutoRules(),
      ]);
      const rawBanks = (banksRes as any)?.data?.bankAccounts || [];
      setBankAccounts(Array.isArray(rawBanks) ? rawBanks : []);
      setIntegrations(intRes.data?.items || []);
      setExternalTxs(txRes.data?.items || []);
      setAlerts(alertsRes.data || null);
      setRules(rulesRes.data?.items || []);
      if (rulesRes.data?.defaults) {
        setDraftDefaults(rulesRes.data.defaults);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể tải dữ liệu cài đặt Tiền và Ngân hàng.');
    } finally {
      setLoading(false);
    }
  }, [txIntegrationFilter, txStatusFilter, txSearch]);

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
  // Integration CRUD handlers
  // =========================================================================
  const openCreateIntegration = () => {
    setEditingIntegration(null);
    setIntForm(emptyIntegrationForm);
    setIntModalOpen(true);
  };

  const openEditIntegration = (item: CashWebIntegration) => {
    setEditingIntegration(item);
    setIntForm({
      name: item.name,
      code: item.code,
      websiteUrl: item.websiteUrl || '',
      pullUrl: item.pullUrl || '',
      pullAuthHeader: '',
      clearPullAuthHeader: false,
      paymentCodePrefixes: (item.paymentCodePrefixes || []).join(', '),
      defaultBankAccountId: item.defaultBankAccountId || '',
      defaultIncomeCategory: item.defaultIncomeCategory || 'Thu tiền gửi ngân hàng',
      defaultExpenseCategory: item.defaultExpenseCategory || 'Chi tiền gửi ngân hàng',
      defaultIncomeCreditAccount: item.defaultIncomeCreditAccount || '131',
      defaultExpenseDebitAccount: item.defaultExpenseDebitAccount || '331',
      descriptionTemplate: item.descriptionTemplate || '{{category}} - {{customerName}} ({{orderCode}})',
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
        pullUrl: intForm.pullUrl.trim(),
        pullAuthHeader: intForm.pullAuthHeader.trim() || undefined,
        clearPullAuthHeader: intForm.clearPullAuthHeader,
        paymentCodePrefixes: intForm.paymentCodePrefixes,
        defaultBankAccountId: intForm.defaultBankAccountId || '',
        defaultIncomeCategory: intForm.defaultIncomeCategory.trim() || 'Thu tiền gửi ngân hàng',
        defaultExpenseCategory: intForm.defaultExpenseCategory.trim() || 'Chi tiền gửi ngân hàng',
        defaultIncomeCreditAccount: intForm.defaultIncomeCreditAccount.trim() || '131',
        defaultExpenseDebitAccount: intForm.defaultExpenseDebitAccount.trim() || '331',
        descriptionTemplate: intForm.descriptionTemplate.trim() || '{{category}} - {{customerName}} ({{orderCode}})',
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
    try {
      await cashIntegrationsApi.updateIntegration(item.id, { autoPostToCash: checked });
      message.success(checked ? `Đã bật tự động ghi Sổ Thu chi cho ${item.name}.` : `Đã tắt tự động ghi Sổ Thu chi cho ${item.name}.`);
      await loadAll();
    } catch (err: any) {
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
    setRuleForm(emptyRuleForm);
    setRuleModalOpen(true);
  };

  const openEditRule = (rule: CashAutoRule) => {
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
      skipEinvoiceDraft: rule.skipEinvoiceDraft,
      autoPostToCash: rule.autoPostToCash,
      priority: rule.priority || 100,
      isActive: rule.isActive,
    });
    setRuleModalOpen(true);
  };

  const handleSaveRule = async () => {
    if (!ruleForm.name.trim() || !ruleForm.category.trim()) {
      message.warning('Vui lòng nhập Tên quy tắc và Loại phiếu thu chi.');
      return;
    }
    setSavingRule(true);
    try {
      const payload = {
        ...ruleForm,
        name: ruleForm.name.trim(),
        keywords: ruleForm.keywords.trim(),
        category: ruleForm.category.trim(),
        counterAccountCode: ruleForm.counterAccountCode.trim(),
        counterpartyTemplate: ruleForm.counterpartyTemplate.trim(),
        descriptionTemplate: ruleForm.descriptionTemplate.trim() || '{{category}} - {{counterparty}}',
      };
      if (editingRule) {
        await cashIntegrationsApi.updateAutoRule(editingRule.id, payload);
        message.success('Đã cập nhật quy tắc tự động.');
      } else {
        await cashIntegrationsApi.createAutoRule(payload);
        message.success('Đã tạo quy tắc tự động mới.');
      }
      setRuleModalOpen(false);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu quy tắc tự động.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleSaveDraftDefaults = async () => {
    setSavingDefaults(true);
    try {
      const res = await cashIntegrationsApi.updateDraftDefaults(draftDefaults);
      if (res.data?.defaults) setDraftDefaults(res.data.defaults);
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
      if (res.data?.defaults) setDraftDefaults(res.data.defaults);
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
      message.success(`Đã xóa quy tắc ${rule.name}.`);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể xóa quy tắc.');
    }
  };

  const handleToggleRuleField = async (rule: CashAutoRule, field: 'isActive' | 'autoPostToCash' | 'skipEinvoiceDraft', value: boolean) => {
    try {
      await cashIntegrationsApi.updateAutoRule(rule.id, { [field]: value });
      await loadAll();
    } catch (err: any) {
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

  const alertSummary = alerts?.summary || {
    totalAlerts: 0,
    cashWithoutBankCount: 0,
    cashWithoutBankTotalVnd: 0,
    externalWithoutBankCount: 0,
    externalWithoutBankTotalVnd: 0,
    amountMismatchCount: 0,
    bankMatchedPendingCashCount: 0,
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
            <span style={{ color: '#0F172A' }}>{row.name}</span>
            <Tag color={row.isActive ? 'green' : 'default'}>{row.isActive ? 'Đang bật' : 'Tạm dừng'}</Tag>
          </div>
          <span style={{ fontSize: 12, color: '#64748B' }}>Mã: {row.code}</span>
          {row.websiteUrl ? <span style={{ fontSize: 12, color: '#009688' }}>{row.websiteUrl}</span> : null}
        </div>
      ),
    },
    {
      title: 'API Key và Đồng bộ',
      key: 'api',
      width: 250,
      render: (_: any, row: CashWebIntegration) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12 }}>
          <span style={{ color: '#334155', fontFamily: 'monospace' }}>{row.apiKeyPrefix || '-'}</span>
          <span style={{ color: '#64748B' }}>
            Đọc API (Pull): {row.pullUrl ? row.pullUrl : 'Chỉ nhận đẩy từ web ngoài'}
          </span>
          <span style={{ color: '#64748B' }}>Đồng bộ gần nhất: {formatDateTime(row.lastSyncAt)}</span>
          {row.lastError ? <span style={{ color: '#DC2626' }}>Lỗi: {row.lastError}</span> : null}
        </div>
      ),
    },
    {
      title: 'Quy tắc diễn giải và Tài khoản',
      key: 'mapping',
      width: 260,
      render: (_: any, row: CashWebIntegration) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12 }}>
          <span style={{ color: '#334155' }}>Loại thu: {row.defaultIncomeCategory} (TK {row.defaultIncomeCreditAccount})</span>
          <span style={{ color: '#64748B' }}>Mẫu: {row.descriptionTemplate}</span>
          {row.defaultBankAccountName ? (
            <span style={{ color: '#0F766E' }}>TK mặc định: {row.defaultBankAccountName}</span>
          ) : null}
          {row.paymentCodePrefixes?.length > 0 ? (
            <span style={{ color: '#64748B' }}>Tiền tố mã: {row.paymentCodePrefixes.join(', ')}</span>
          ) : null}
        </div>
      ),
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
            {row.autoPostToCash ? 'Tự ghi khi khớp sao kê' : 'Chờ duyệt trong hộp thoại'}
          </span>
        </div>
      ),
    },
    {
      title: 'Đối chiếu giao dịch',
      key: 'stats',
      width: 190,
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
          <Button icon={<EditOutlined />} onClick={() => openEditIntegration(row)} />
          <Popconfirm
            title="Cấp lại API Key mới? Key cũ sẽ ngừng hoạt động ngay lập tức."
            onConfirm={() => handleRotateKey(row)}
            okText="Cấp lại"
            cancelText="Hủy"
          >
            <Button icon={<KeyOutlined />} title="Cấp lại API Key" />
          </Popconfirm>
          <Popconfirm
            title={`Xóa kết nối ${row.name} và toàn bộ giao dịch đã đồng bộ từ web này?`}
            onConfirm={() => handleDeleteIntegration(row)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button danger icon={<DeleteOutlined />} title="Xóa kết nối" />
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
          <span style={{ color: '#0F172A' }}>{row.orderCode || row.externalTxId}</span>
          <span style={{ fontSize: 12, color: '#64748B' }}>{row.integrationName}</span>
          <span style={{ fontSize: 12, color: '#64748B' }}>{formatDateTime(row.occurredAt)}</span>
        </div>
      ),
    },
    {
      title: 'Khách hàng và Nội dung',
      key: 'customer',
      width: 260,
      render: (_: any, row: CashExternalTransaction) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: '#0F172A' }}>{row.customerName || '-'}</span>
          {row.serviceName ? <span style={{ fontSize: 12, color: '#0F766E' }}>{row.serviceName}</span> : null}
          {row.description ? <span style={{ fontSize: 12, color: '#64748B' }}>{row.description}</span> : null}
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
            <span style={{ fontSize: 12, color: '#64748B' }}>Thực nhận: {formatVnd(row.netAmount)}</span>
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
              <span style={{ fontSize: 12, color: '#334155' }}>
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
          <Button danger icon={<DeleteOutlined />} />
        </Popconfirm>
      ),
    },
  ];

  const ruleColumns = [
    {
      title: 'Ưu tiên',
      dataIndex: 'priority',
      key: 'priority',
      width: 80,
    },
    {
      title: 'Tên quy tắc và Điều kiện khớp',
      key: 'name',
      width: 280,
      render: (_: any, row: CashAutoRule) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ color: '#0F172A' }}>{row.name}</span>
            <Tag color={row.transferType === 'in' ? 'green' : row.transferType === 'out' ? 'red' : 'blue'}>
              {row.transferType === 'in' ? 'Tiền vào' : row.transferType === 'out' ? 'Tiền ra' : 'Thu và Chi'}
            </Tag>
          </div>
          <span style={{ fontSize: 12, color: '#64748B' }}>
            {`${MATCH_FIELD_LABELS[row.matchField] || row.matchField} · ${MATCH_MODE_LABELS[row.matchMode] || row.matchMode}: ${row.keywords || '(Mọi giao dịch)'}`}
          </span>
          {row.bankAccountName ? (
            <span style={{ fontSize: 12, color: '#0F766E' }}>Riêng TK: {row.bankAccountName}</span>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Tự động điền Loại phiếu và Diễn giải',
      key: 'output',
      width: 290,
      render: (_: any, row: CashAutoRule) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12 }}>
          <span style={{ color: '#0F172A', fontSize: 13 }}>{row.category}</span>
          <span style={{ color: '#334155' }}>TK đối ứng: {row.counterAccountCode || 'Mặc định'}</span>
          {row.counterpartyTemplate ? (
            <span style={{ color: '#0F766E' }}>Đối tượng: {row.counterpartyTemplate}</span>
          ) : null}
          <span style={{ color: '#64748B' }}>Mẫu diễn giải: {row.descriptionTemplate}</span>
        </div>
      ),
    },
    {
      title: 'Tự động ghi sổ',
      key: 'autoPost',
      width: 130,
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
      width: 140,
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
      width: 100,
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
      width: 110,
      render: (_: any, row: CashAutoRule) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button icon={<EditOutlined />} onClick={() => openEditRule(row)} />
          <Popconfirm
            title={`Xóa quy tắc ${row.name}?`}
            onConfirm={() => handleDeleteRule(row)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </div>
      ),
    },
  ];

  const cashWithoutBankColumns = [
    {
      title: 'Mã phiếu và Ngày',
      key: 'code',
      width: 190,
      render: (_: any, row: any) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: '#0F172A' }}>{row.code}</span>
          <span style={{ fontSize: 12, color: '#64748B' }}>{row.transactionDate}</span>
        </div>
      ),
    },
    {
      title: 'Loại và Tài khoản',
      key: 'type',
      width: 210,
      render: (_: any, row: any) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Tag color={row.transactionType === 'Thu' ? 'green' : 'red'}>{row.transactionType} - {row.category}</Tag>
          <span style={{ fontSize: 12, color: '#64748B' }}>{row.accountName || '-'}</span>
        </div>
      ),
    },
    {
      title: 'Đối tượng và Tham chiếu',
      key: 'cp',
      width: 210,
      render: (_: any, row: any) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{row.counterparty || '-'}</span>
          {row.reference ? <span style={{ fontSize: 12, color: '#64748B' }}>Mã TC: {row.reference}</span> : null}
        </div>
      ),
    },
    {
      title: 'Số tiền',
      key: 'amount',
      width: 130,
      render: (_: any, row: any) => (
        <span style={{ color: row.transactionType === 'Thu' ? '#15803D' : '#DC2626' }}>
          {formatVnd(row.amount)}
        </span>
      ),
    },
    {
      title: 'Cảnh báo đối chiếu',
      dataIndex: 'reason',
      key: 'reason',
      width: 280,
      render: (val: string) => <span style={{ color: '#C2410C', fontSize: 12 }}>{val}</span>,
    },
  ];

  const extWithoutBankColumns = [
    {
      title: 'Website và Mã đơn',
      key: 'order',
      width: 200,
      render: (_: any, row: any) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ color: '#0F172A' }}>{row.orderCode}</span>
          <span style={{ fontSize: 12, color: '#64748B' }}>{row.integrationName}</span>
          <span style={{ fontSize: 12, color: '#64748B' }}>{formatDateTime(row.occurredAt)}</span>
        </div>
      ),
    },
    {
      title: 'Khách hàng và Dịch vụ',
      key: 'cust',
      width: 220,
      render: (_: any, row: any) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{row.customerName || '-'}</span>
          {row.serviceName ? <span style={{ fontSize: 12, color: '#64748B' }}>{row.serviceName}</span> : null}
        </div>
      ),
    },
    {
      title: 'Số tiền',
      key: 'amt',
      width: 130,
      render: (_: any, row: any) => (
        <span style={{ color: row.direction === 'in' ? '#15803D' : '#DC2626' }}>
          {formatVnd(row.amount)}
        </span>
      ),
    },
    {
      title: 'Cảnh báo',
      dataIndex: 'reason',
      key: 'reason',
      width: 300,
      render: (val: string) => <span style={{ color: '#C2410C', fontSize: 12 }}>{val}</span>,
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

  return (
    <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, color: '#0F172A', fontWeight: 400 }}>
            Cài đặt Tiền và Ngân hàng
          </h2>
          <div style={{ fontSize: 13, color: '#64748B', marginTop: 2 }}>
            API tích hợp website ngoài, đọc giao dịch đồng bộ sang Thu chi, quy tắc tự động điền diễn giải và cảnh báo thiếu sao kê ngân hàng
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button icon={<ArrowRightOutlined />} onClick={() => navigate('/admin/finance/cash/transactions')}>
            Mở Sổ Thu, chi tiền
          </Button>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => loadAll()}>
            Làm mới
          </Button>
        </div>
      </div>

      {/* Alert banner if any missing bank statement warnings exist */}
      {alertSummary.totalAlerts > 0 ? (
        <Alert
          type="warning"
          showIcon
          message={`Phát hiện ${alertSummary.totalAlerts} cảnh báo thiếu sao kê hoặc lệch đối chiếu ngân hàng`}
          description={
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span>
                Phiếu Thu chi ngân hàng chưa có sao kê: {alertSummary.cashWithoutBankCount} phiếu ({formatVnd(alertSummary.cashWithoutBankTotalVnd)})
                {' | '}
                Giao dịch web chưa thấy sao kê ngân hàng: {alertSummary.externalWithoutBankCount} giao dịch ({formatVnd(alertSummary.externalWithoutBankTotalVnd)})
                {alertSummary.amountMismatchCount > 0 ? ` | Lệch số tiền: ${alertSummary.amountMismatchCount}` : ''}
              </span>
              {activeTab !== 'alerts' ? (
                <Button onClick={() => switchTab('alerts')}>
                  Xem danh sách cảnh báo
                </Button>
              ) : null}
            </div>
          }
        />
      ) : null}

      {/* Tab selector bar (flat 32px buttons matching ERP style) */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button
          type={activeTab === 'integrations' ? 'primary' : 'default'}
          icon={<ApiOutlined />}
          onClick={() => switchTab('integrations')}
          style={activeTab === 'integrations' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          API tích hợp Web ngoài ({integrations.length})
        </Button>
        <Button
          type={activeTab === 'transactions' ? 'primary' : 'default'}
          icon={<SyncOutlined />}
          onClick={() => switchTab('transactions')}
          style={activeTab === 'transactions' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          Giao dịch từ Web tích hợp ({externalTxs.length})
        </Button>
        <Button
          type={activeTab === 'alerts' ? 'primary' : 'default'}
          icon={<WarningOutlined />}
          onClick={() => switchTab('alerts')}
          style={activeTab === 'alerts' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          Cảnh báo thiếu sao kê ({alertSummary.totalAlerts})
        </Button>
        <Button
          type={activeTab === 'rules' ? 'primary' : 'default'}
          icon={<SettingOutlined />}
          onClick={() => switchTab('rules')}
          style={activeTab === 'rules' ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
        >
          Quy tắc tự động điền Diễn giải ({rules.length})
        </Button>
      </div>

      {/* TAB 1: EXTERNAL WEB INTEGRATIONS */}
      {activeTab === 'integrations' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: '#475569' }}>
              Mỗi website ngoài được cấp 1 API Key riêng để gửi giao dịch vào ERP hoặc cho ERP đọc danh sách giao dịch định kỳ, tự động điền nội dung trong hộp thoại Lập và đồng bộ thu chi từ ngân hàng và hỗ trợ tự động ghi Sổ Thu chi khi tiền về sao kê.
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
            scroll={{ x: 1200 }}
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
                onChange={(val) => setTxIntegrationFilter(val || '')}
                options={[{ value: '', label: 'Tất cả website tích hợp' }, ...integrationSelectOptions]}
              />
              <Select
                style={{ width: 220 }}
                value={txStatusFilter}
                onChange={(val) => setTxStatusFilter(val || 'all')}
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
                onChange={(e) => setTxSearch(e.target.value)}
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
            pagination={{ pageSize: 20 }}
          />
        </div>
      ) : null}

      {/* TAB 3: RECONCILIATION ALERTS */}
      {activeTab === 'alerts' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Summary cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: 14, background: '#FFFFFF' }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Phiếu Thu chi ngân hàng chưa có sao kê</div>
              <div style={{ fontSize: 22, color: alertSummary.cashWithoutBankCount > 0 ? '#C2410C' : '#15803D', marginTop: 4 }}>
                {alertSummary.cashWithoutBankCount} phiếu
              </div>
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                Tổng tiền: {formatVnd(alertSummary.cashWithoutBankTotalVnd)}
              </div>
            </div>
            <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: 14, background: '#FFFFFF' }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Giao dịch web chưa thấy sao kê ngân hàng</div>
              <div style={{ fontSize: 22, color: alertSummary.externalWithoutBankCount > 0 ? '#C2410C' : '#15803D', marginTop: 4 }}>
                {alertSummary.externalWithoutBankCount} giao dịch
              </div>
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                Tổng tiền: {formatVnd(alertSummary.externalWithoutBankTotalVnd)}
              </div>
            </div>
            <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: 14, background: '#FFFFFF' }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Giao dịch web lệch số tiền với sao kê</div>
              <div style={{ fontSize: 22, color: alertSummary.amountMismatchCount > 0 ? '#DC2626' : '#15803D', marginTop: 4 }}>
                {alertSummary.amountMismatchCount} giao dịch
              </div>
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                Khớp mã đơn nhưng khác số tiền thực nhận
              </div>
            </div>
            <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: 14, background: '#FFFFFF' }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>Khớp sao kê, chờ ghi Sổ Thu chi</div>
              <div style={{ fontSize: 22, color: '#0369A1', marginTop: 4 }}>
                {alertSummary.bankMatchedPendingCashCount} giao dịch
              </div>
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                Sẵn sàng ghi sổ tại Thu, chi tiền
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 15, color: '#0F172A' }}>
              1. Phiếu Thu chi ngân hàng đã lập nhưng chưa có trên sao kê ngân hàng ({alerts?.cashWithoutBankStatement.length || 0})
            </div>
            <KTable
              rowKey="id"
              loading={loading}
              dataSource={alerts?.cashWithoutBankStatement || []}
              columns={cashWithoutBankColumns}
              scroll={{ x: 980 }}
              pagination={{ pageSize: 10 }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 15, color: '#0F172A' }}>
              2. Giao dịch từ web tích hợp đã báo thành công nhưng chưa có sao kê ngân hàng ({alerts?.externalWithoutBankStatement.length || 0})
            </div>
            <KTable
              rowKey="id"
              loading={loading}
              dataSource={alerts?.externalWithoutBankStatement || []}
              columns={extWithoutBankColumns}
              scroll={{ x: 860 }}
              pagination={{ pageSize: 10 }}
            />
          </div>
        </div>
      ) : null}

      {/* TAB 4: AUTO-CLASSIFICATION RULES & EDITABLE DEFAULTS */}
      {activeTab === 'rules' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Section 1: Editable Default Settings when no web or keyword rule matches */}
          <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: 16, background: '#FFFFFF', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 15, color: '#0F172A' }}>
                  1. Cấu hình mặc định khi giao dịch không khớp Web tích hợp hoặc Quy tắc từ khóa
                </div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 2 }}>
                  Toàn bộ tên loại phiếu mặc định, tài khoản đối ứng, đối tượng khi thiếu tên và mẫu diễn giải đều chỉnh trực tiếp tại đây. Biến hỗ trợ: {'{{category}}'}, {'{{counterparty}}'}, {'{{orderCode}}'}, {'{{bankName}}'}, {'{{provider}}'}.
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

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(180px, 1fr))', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>Loại phiếu Thu mặc định</label>
                <Input
                  value={draftDefaults.incomeCategory}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, incomeCategory: e.target.value }))}
                  placeholder="Thu tiền gửi ngân hàng"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>TK Có mặc định khi Thu</label>
                <Input
                  value={draftDefaults.incomeCreditAccount}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, incomeCreditAccount: e.target.value }))}
                  placeholder="131"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>Đối tượng Thu khi thiếu tên</label>
                <Input
                  value={draftDefaults.incomeCounterparty}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, incomeCounterparty: e.target.value }))}
                  placeholder="Khách hàng chuyển khoản"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>Mẫu diễn giải Thu mặc định</label>
                <Input
                  value={draftDefaults.incomeDescriptionTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, incomeDescriptionTemplate: e.target.value }))}
                  placeholder="{{category}} - {{counterparty}}"
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>Loại phiếu Chi mặc định</label>
                <Input
                  value={draftDefaults.expenseCategory}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, expenseCategory: e.target.value }))}
                  placeholder="Chi tiền gửi ngân hàng"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>TK Nợ mặc định khi Chi</label>
                <Input
                  value={draftDefaults.expenseDebitAccount}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, expenseDebitAccount: e.target.value }))}
                  placeholder="331"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>Đối tượng Chi khi thiếu tên</label>
                <Input
                  value={draftDefaults.expenseCounterparty}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, expenseCounterparty: e.target.value }))}
                  placeholder="Đối tác nhận tiền"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>Mẫu diễn giải Chi mặc định</label>
                <Input
                  value={draftDefaults.expenseDescriptionTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, expenseDescriptionTemplate: e.target.value }))}
                  placeholder="{{category}} - {{counterparty}}"
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>Loại phiếu Rút ví trung gian</label>
                <Input
                  value={draftDefaults.intermediaryCategory}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, intermediaryCategory: e.target.value }))}
                  placeholder="Rút tiền từ ví trung gian"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>TK Có Rút ví trung gian</label>
                <Input
                  value={draftDefaults.intermediaryCreditAccount}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, intermediaryCreditAccount: e.target.value }))}
                  placeholder="1388"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>Mẫu diễn giải Rút ví trung gian</label>
                <Input
                  value={draftDefaults.intermediaryDescriptionTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, intermediaryDescriptionTemplate: e.target.value }))}
                  placeholder="{{category}} - {{counterparty}}"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <label style={{ fontSize: 12.5, color: '#334155' }}>Mẫu Nghiệp vụ mặc định</label>
                <Input
                  value={draftDefaults.businessTemplate}
                  onChange={(e) => setDraftDefaults((prev) => ({ ...prev, businessTemplate: e.target.value }))}
                  placeholder="Đồng bộ ngân hàng ({{provider}})"
                />
              </div>
            </div>
          </div>

          {/* Section 2: All Keyword & Reference Auto-Rules (100% visible and editable) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 15, color: '#0F172A' }}>
                  2. Danh sách Quy tắc tự động nhận diện từ khóa và mã tham chiếu ({rules.length})
                </div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 2 }}>
                  Toàn bộ quy tắc nhận diện (góp vốn, lãi tiền gửi, xác nhận liên kết, chuyển khoản nội bộ, chữ ký số, dịch vụ phần mềm, linh kiện...) đều nằm trong bảng này. Bạn có thể sửa từ khóa, đổi tài khoản, đổi mẫu diễn giải, tắt hoặc xóa bất kỳ quy tắc nào.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button loading={seedingRules} onClick={handleSeedDefaultRules}>
                  Khôi phục quy tắc chuẩn còn thiếu
                </Button>
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={openCreateRule}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                >
                  Thêm quy tắc mới
                </Button>
              </div>
            </div>

            <KTable
              rowKey="id"
              loading={loading}
              dataSource={rules}
              columns={ruleColumns}
              scroll={{ x: 1140 }}
              pagination={{ pageSize: 20 }}
            />
          </div>
        </div>
      ) : null}

      {/* MODAL: ADD / EDIT WEB INTEGRATION */}
      <Modal
        open={intModalOpen}
        title={editingIntegration ? `Cập nhật kết nối: ${editingIntegration.name}` : 'Thêm kết nối Web tích hợp'}
        onCancel={() => setIntModalOpen(false)}
        width={780}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setIntModalOpen(false)}>Hủy</Button>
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Tên website tích hợp *</label>
              <Input
                placeholder="VD: Web bán hàng chính"
                value={intForm.name}
                onChange={(e) => setIntForm((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Mã kết nối</label>
              <Input
                placeholder="VD: web-ban-hang"
                disabled={Boolean(editingIntegration)}
                value={intForm.code}
                onChange={(e) => setIntForm((prev) => ({ ...prev, code: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Địa chỉ website</label>
              <Input
                placeholder="https://shop.example.com"
                value={intForm.websiteUrl}
                onChange={(e) => setIntForm((prev) => ({ ...prev, websiteUrl: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Tài khoản ngân hàng mặc định</label>
              <Select
                allowClear
                placeholder="Chọn tài khoản ngân hàng"
                value={intForm.defaultBankAccountId || undefined}
                onChange={(val) => setIntForm((prev) => ({ ...prev, defaultBankAccountId: val || '' }))}
                options={bankSelectOptions}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Đường dẫn API đọc danh sách giao dịch</label>
              <Input
                placeholder="https://shop.example.com/api/transactions"
                value={intForm.pullUrl}
                onChange={(e) => setIntForm((prev) => ({ ...prev, pullUrl: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Header xác thực khi ERP đọc API</label>
              <Input
                placeholder={editingIntegration?.hasPullAuthHeader ? 'Đã lưu, nhập mới để thay đổi' : 'VD: Bearer token-cua-web-ngoai'}
                value={intForm.pullAuthHeader}
                onChange={(e) => setIntForm((prev) => ({ ...prev, pullAuthHeader: e.target.value, clearPullAuthHeader: false }))}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Tiền tố mã giao dịch nhận diện</label>
              <Input
                placeholder="VD: DH, ORD, PAY (cách nhau dấu phẩy)"
                value={intForm.paymentCodePrefixes}
                onChange={(e) => setIntForm((prev) => ({ ...prev, paymentCodePrefixes: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Mẫu tự động điền Diễn giải</label>
              <Input
                placeholder="{{category}} - {{customerName}} ({{orderCode}})"
                value={intForm.descriptionTemplate}
                onChange={(e) => setIntForm((prev) => ({ ...prev, descriptionTemplate: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Loại phiếu Thu mặc định</label>
              <Input
                placeholder="Thu tiền gửi ngân hàng"
                value={intForm.defaultIncomeCategory}
                onChange={(e) => setIntForm((prev) => ({ ...prev, defaultIncomeCategory: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>TK Có mặc định khi Thu</label>
              <Input
                placeholder="131"
                value={intForm.defaultIncomeCreditAccount}
                onChange={(e) => setIntForm((prev) => ({ ...prev, defaultIncomeCreditAccount: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Loại phiếu Chi mặc định</label>
              <Input
                placeholder="Chi tiền gửi ngân hàng"
                value={intForm.defaultExpenseCategory}
                onChange={(e) => setIntForm((prev) => ({ ...prev, defaultExpenseCategory: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>TK Nợ mặc định khi Chi</label>
              <Input
                placeholder="331"
                value={intForm.defaultExpenseDebitAccount}
                onChange={(e) => setIntForm((prev) => ({ ...prev, defaultExpenseDebitAccount: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', paddingTop: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={intForm.autoPostToCash}
                onChange={(checked) => setIntForm((prev) => ({ ...prev, autoPostToCash: checked }))}
              />
              <span style={{ fontSize: 13, color: '#334155' }}>Tự động ghi Sổ Thu chi khi khớp sao kê</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={intForm.skipEinvoiceDraft}
                onChange={(checked) => setIntForm((prev) => ({ ...prev, skipEinvoiceDraft: checked }))}
              />
              <span style={{ fontSize: 13, color: '#334155' }}>Không tự tạo bản nháp hóa đơn điện tử</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={intForm.isActive}
                onChange={(checked) => setIntForm((prev) => ({ ...prev, isActive: checked }))}
              />
              <span style={{ fontSize: 13, color: '#334155' }}>Kích hoạt kết nối</span>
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
            <div style={{ fontSize: 13, color: '#334155' }}>
              Website ngoài có thể tích hợp theo 1 trong 2 cách (hoặc kết hợp cả hai):
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 14, color: '#0F172A' }}>
                Cách 1: Web ngoài đẩy giao dịch vào ERP ngay khi phát sinh
              </div>
              <div style={{ fontSize: 12, color: '#64748B' }}>
                Endpoint gửi giao dịch (POST): {originUrl}/api/v1/cash-integrations/external/transactions
              </div>
              <div style={{ fontSize: 12, color: '#64748B' }}>
                Endpoint đọc lại trạng thái đối chiếu (GET): {originUrl}/api/v1/cash-integrations/external/transactions
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button icon={<CopyOutlined />} onClick={() => copyText(samplePushCurl, 'lệnh cURL mẫu')}>
                  Sao chép lệnh mẫu
                </Button>
              </div>
              <pre style={{ margin: 0, padding: 12, borderRadius: 6, border: '1px solid #E2E8F0', background: '#FFFFFF', fontSize: 12, overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                {samplePushCurl}
              </pre>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 14, color: '#0F172A' }}>
                Cách 2: ERP chủ động đọc danh sách giao dịch từ API của web ngoài (Pull URL)
              </div>
              <div style={{ fontSize: 12, color: '#64748B' }}>
                Khai báo Pull URL trong cấu hình kết nối và trả về JSON có mảng transactions hoặc data theo mẫu sau:
              </div>
              <pre style={{ margin: 0, padding: 12, borderRadius: 6, border: '1px solid #E2E8F0', background: '#FFFFFF', fontSize: 12, overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                {samplePullJson}
              </pre>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* MODAL: ADD / EDIT AUTO RULE */}
      <Modal
        open={ruleModalOpen}
        title={editingRule ? `Sửa quy tắc: ${editingRule.name}` : 'Thêm quy tắc tự động điền Diễn giải'}
        onCancel={() => setRuleModalOpen(false)}
        width={760}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setRuleModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={savingRule}
              onClick={handleSaveRule}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Lưu quy tắc
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Tên quy tắc *</label>
              <Input
                placeholder="VD: Nhận vốn góp của chủ sở hữu"
                value={ruleForm.name}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Thứ tự ưu tiên</label>
              <InputNumber
                min={1}
                max={9999}
                style={{ width: '100%' }}
                value={ruleForm.priority}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, priority: Number(val || 100) }))}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Loại giao dịch</label>
              <Select
                value={ruleForm.transferType}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, transferType: val }))}
                options={TRANSFER_TYPE_OPTIONS}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Vùng kiểm tra từ khóa</label>
              <Select
                value={ruleForm.matchField}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, matchField: val }))}
                options={MATCH_FIELD_OPTIONS}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Kiểu so khớp</label>
              <Select
                value={ruleForm.matchMode}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, matchMode: val }))}
                options={MATCH_MODE_OPTIONS}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 13, color: '#334155' }}>Từ khóa nhận diện</label>
            <Input
              placeholder="VD: gop von, von gop (cách nhau bằng dấu phẩy, không phân biệt hoa thường hay dấu tiếng Việt)"
              value={ruleForm.keywords}
              onChange={(e) => setRuleForm((prev) => ({ ...prev, keywords: e.target.value }))}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Loại phiếu tự động gán *</label>
              <Input
                placeholder="VD: Nhận vốn góp của chủ sở hữu"
                value={ruleForm.category}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, category: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Tài khoản đối ứng</label>
              <Input
                placeholder="VD: 4111, 515, 3388, 6427"
                value={ruleForm.counterAccountCode}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, counterAccountCode: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Đối tượng nộp nhận thay thế</label>
              <Input
                placeholder="Để trống để giữ đối tượng gốc, hoặc nhập VD: {{bankName}}"
                value={ruleForm.counterpartyTemplate}
                onChange={(e) => setRuleForm((prev) => ({ ...prev, counterpartyTemplate: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#334155' }}>Áp dụng riêng tài khoản ngân hàng</label>
              <Select
                allowClear
                placeholder="Tất cả tài khoản ngân hàng"
                value={ruleForm.bankAccountId || undefined}
                onChange={(val) => setRuleForm((prev) => ({ ...prev, bankAccountId: val || '' }))}
                options={bankSelectOptions}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 13, color: '#334155' }}>Áp dụng riêng website tích hợp</label>
            <Select
              allowClear
              placeholder="Tất cả nguồn"
              value={ruleForm.integrationId || undefined}
              onChange={(val) => setRuleForm((prev) => ({ ...prev, integrationId: val || '' }))}
              options={integrationSelectOptions}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 13, color: '#334155' }}>Mẫu tự động điền Diễn giải</label>
            <Input
              placeholder="{{category}} - {{counterparty}}"
              value={ruleForm.descriptionTemplate}
              onChange={(e) => setRuleForm((prev) => ({ ...prev, descriptionTemplate: e.target.value }))}
            />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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

          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', paddingTop: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={ruleForm.autoPostToCash}
                onChange={(checked) => setRuleForm((prev) => ({ ...prev, autoPostToCash: checked }))}
              />
              <span style={{ fontSize: 13, color: '#334155' }}>Tự động ghi Sổ Thu chi khi khớp quy tắc</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={ruleForm.skipEinvoiceDraft}
                onChange={(checked) => setRuleForm((prev) => ({ ...prev, skipEinvoiceDraft: checked }))}
              />
              <span style={{ fontSize: 13, color: '#334155' }}>Không tạo bản nháp hóa đơn điện tử</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={ruleForm.isActive}
                onChange={(checked) => setRuleForm((prev) => ({ ...prev, isActive: checked }))}
              />
              <span style={{ fontSize: 13, color: '#334155' }}>Đang kích hoạt</span>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
