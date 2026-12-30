import { dataService } from '../../services/dataService';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  DeleteOutlined,
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  BookOutlined,
  FileSyncOutlined,
  FilePdfOutlined,
  EditOutlined,
  PrinterOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { ColumnConfigModal, useTableColumnConfig } from '../../components/common/ColumnConfigModal';
import { PrintPreviewModal, type PrintPreviewDocument } from '../../components/common/PrintPreviewModal';
import { Modal, Form, Input, Select, Button, message, Card, Tag, Segmented } from '../../custom-ui';
import { chartOfAccountsApi, generalLedgerApi, systemApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';
import { buildQuarterClosingLines, calculateQuarterLedger, getFiscalQuarterPeriod, postedLedgerRecords, summarizeLedgerAccounts } from './ledgerCalculations';
import { getTT58RequiredBooks, tt58OptionalBooks } from './tt58AccountingBooks';
import { AccountingProcessFlow } from './AccountingProcessFlow';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { OpeningBalancesTab, SubLedgerReconciliationTab } from './OpeningAndReconcilePanel';
import { AccountingCompilerPanel } from './AccountingCompilerPanel';
import { FinancialStatementsPanel } from './FinancialStatementsPanel';
import { PeriodLockAndAuditPanel } from './PeriodLockAndAuditPanel';
import { DeferredTaxAndCompliancePanel, ProvisionsAndSpecialVouchersPanel } from './ComplianceAndConsolidationPanels';
import { VoucherControlPanel } from './VoucherControlPanel';
import { AccountingCodesAndDimensionsPanel } from './AccountingCodesAndDimensionsPanel';
import { FxRevaluationAndCatalogCodesPanel } from './FxRevaluationAndCatalogCodesPanel';
import { MisaUtilitiesAndElevenAuditPanel } from './MisaUtilitiesAndElevenAuditPanel';
import { RecurringAndAiVoucherPanel } from './RecurringAndAiVoucherPanel';
import { DualBookBranchConsolidationPanel } from './DualBookBranchConsolidationPanel';

interface LedgerEntry {
  key: string;
  voucherCode: string;
  entryDate: string;
  description: string;
  debitAccount?: string;
  creditAccount?: string;
  amount: number;
  lines?: JournalLine[];
  author: string;
  status: 'Đã ghi sổ cái' | 'Chờ duyệt kế toán trưởng';
  sourceReference?: string;
  sourceModule?: string;
}

interface JournalLine {
  account: string;
  debit: number;
  credit: number;
}
type JournalLineDraft = JournalLine & { rowId: string };

interface ChartAccount {
  key: string;
  code: string;
  name: string;
  parentCode?: string;
  level: number;
  accountType: string;
  balanceNature: string;
  tracksParty: boolean;
  tracksForeignCurrency: boolean;
  tracksDebt: boolean;
  tracksDetails: boolean;
  effectiveDate: string;
  status: string;
  accountingRegime: string;
}

interface TT58TransitionPreview {
  openingDate: string;
  sourceEntryCount: number;
  totalDebitCents: number;
  totalCreditCents: number;
  balanced: boolean;
  accounts: Array<{
    accountCode: string;
    debitBalanceCents: number;
    creditBalanceCents: number;
    targetBookCode: string | null;
    detailRequired: boolean;
    reconciliationNote: string;
  }>;
}

const INITIAL_ENTRIES: LedgerEntry[] = [];
const vietnamToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const createBlankJournalLine = (): JournalLineDraft => ({ rowId: crypto.randomUUID(), account: '', debit: 0, credit: 0 });
const defaultJournalLines = (): JournalLineDraft[] => [createBlankJournalLine(), createBlankJournalLine()];

export const GeneralLedgerModule: React.FC<{ subType?: string }> = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const currentPath = location.pathname.replace(/^\/admin/, '');

  const closeSubTabByPath: Record<string, 'audit' | 'elevenAudit' | 'lock' | 'closing' | 'trash' | 'renumber' | 'numbering' | 'codes' | 'entrySettings' | 'fx' | 'catalogCodes' | 'batchAndMerge' | 'recurringAndAi' | 'assetDepth' | 'dualBookAndBranch' | 'provisions' | 'compliance'> = {
    '/finance/general/profit-loss': 'audit',
    '/finance/general/eleven-audit': 'elevenAudit',
    '/finance/general/batch-merge': 'batchAndMerge',
    '/finance/general/fx-revaluation': 'fx',
    '/finance/general/recurring-ai': 'recurringAndAi',
    '/finance/general/asset-depth': 'assetDepth',
    '/finance/general/dual-book-branch': 'dualBookAndBranch',
    '/finance/general/voucher-control': 'renumber',
    '/finance/general/accounting-codes': 'codes',
    '/finance/general/catalog-codes': 'catalogCodes',
  };
  const isStatements = currentPath === '/finance/general/statements';
  const isProfitLoss = Boolean(closeSubTabByPath[currentPath]);
  const isAdvance = currentPath === '/finance/general/advance';
  const urlTab = new URLSearchParams(location.search).get('tab');
  const [glTab, setGlTab] = useState<'ledger' | 'process' | 'opening' | 'reconcile' | 'compiler'>(() =>
    urlTab === 'opening' ? 'opening' : urlTab === 'reconcile' ? 'reconcile' : urlTab === 'process' ? 'process' : urlTab === 'compiler' ? 'compiler' : 'ledger',
  );

  useEffect(() => {
    const next = new URLSearchParams(location.search).get('tab');
    if (next === 'opening' || next === 'reconcile' || next === 'process' || next === 'ledger' || next === 'compiler') {
      setGlTab(next);
    }
  }, [location.search]);

  const [data, setData] = useState<LedgerEntry[]>(INITIAL_ENTRIES);
  const [chartData, setChartData] = useState<ChartAccount[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [accountingRegime, setAccountingRegime] = useState('');
  const [vatMethod, setVatMethod] = useState('');
  const [citMethod, setCitMethod] = useState('');
  const [advanceData, setAdvanceData] = useState<any[]>([]);
  const [selectedQuarter, setSelectedQuarter] = useState(() => {
    return getFiscalQuarterPeriod(new Date(), 1, 1);
  });
  const [fiscalYearStart, setFiscalYearStart] = useState({ month: 1, day: 1, ready: false });

  useEffect(() => {
    let active = true;
    const list = dataService.getGenericData('finance_general_ledger');
    setData(Array.isArray(list) ? list : []);
    const initialChart = dataService.getGenericData('finance_chart_of_accounts');
    setChartData(Array.isArray(initialChart) ? initialChart : []);
    const advances = dataService.getGenericData('finance_advances');
    setAdvanceData(Array.isArray(advances) ? advances : []);
    const unsub = dataService.subscribe(() => {
      if (!active) return;
      const updated = dataService.getGenericData('finance_general_ledger');
      setData(Array.isArray(updated) ? updated : []);
      const nextChart = dataService.getGenericData('finance_chart_of_accounts');
      setChartData(Array.isArray(nextChart) ? nextChart : []);
      const nextAdvances = dataService.getGenericData('finance_advances');
      setAdvanceData(Array.isArray(nextAdvances) ? nextAdvances : []);
    });
    setLedgerLoading(true);
    void Promise.allSettled([
      dataService.refreshGenericData('finance_general_ledger'),
      dataService.refreshGenericData('finance_chart_of_accounts'),
      dataService.refreshGenericData('finance_advances'),
    ]).then(([glRes, coaRes]) => {
      if (!active) return;
      if (glRes.status === 'rejected') {
        message.error('Không tải được dữ liệu Sổ Cái.');
      } else if (Array.isArray(glRes.value)) {
        setData(glRes.value);
      }
      if (coaRes.status === 'fulfilled' && Array.isArray(coaRes.value)) {
        setChartData(coaRes.value);
      }
    }).finally(() => {
      if (active) setLedgerLoading(false);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    void systemApi.getCompanyProfile().then(({ data: response }) => {
      const month = Number(response.profile.fiscalYearStartMonth);
      const day = Number(response.profile.fiscalYearStartDay);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        setFiscalYearStart({ month, day, ready: Boolean(response.profile.accountingProfileComplete) });
        setSelectedQuarter(getFiscalQuarterPeriod(new Date(), month, day));
      }
      setAccountingRegime(String(response.profile.accountingRegime || ''));
      setVatMethod(String(response.profile.vatMethod || ''));
      setCitMethod(String(response.profile.citMethod || ''));
    }).catch(() => {
      message.error('Không tải được hồ sơ kế toán doanh nghiệp.');
    });
    void Promise.all([
      generalLedgerApi.listTransactionCodes().then(({ data: r }) => setTxCodesCatalog(r.items || [])),
      generalLedgerApi.listStatCodes().then(({ data: r }) => setStatCodesCatalog(r.items || [])),
    ]).catch(() => {
      // Optional quick-pick catalogs
    });
  }, []);

  const [searchText, setSearchText] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<LedgerEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseDate, setReverseDate] = useState('');
  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [closeSubTab, setCloseSubTab] = useState<'audit' | 'elevenAudit' | 'lock' | 'closing' | 'trash' | 'renumber' | 'numbering' | 'codes' | 'entrySettings' | 'fx' | 'catalogCodes' | 'batchAndMerge' | 'recurringAndAi' | 'assetDepth' | 'dualBookAndBranch' | 'provisions' | 'compliance'>(() =>
    closeSubTabByPath[currentPath] || 'audit',
  );
  useEffect(() => {
    const mapped = closeSubTabByPath[currentPath];
    if (mapped) setCloseSubTab(mapped);
  }, [currentPath]);
  const [txCodesCatalog, setTxCodesCatalog] = useState<any[]>([]);
  const [statCodesCatalog, setStatCodesCatalog] = useState<any[]>([]);
  const [entryStatCodes, setEntryStatCodes] = useState<Record<string, string>>({});
  const [selectedTxCode, setSelectedTxCode] = useState<string>('');
  const [glColumnConfigOpen, setGlColumnConfigOpen] = useState(false);
  const [glPrintDoc, setGlPrintDoc] = useState<PrintPreviewDocument | null>(null);
  const [periodWorking, setPeriodWorking] = useState(false);
  const [journalLines, setJournalLines] = useState<JournalLineDraft[]>(() => defaultJournalLines());
  const [form] = Form.useForm();
  const [chartForm] = Form.useForm();
  const [chartModalOpen, setChartModalOpen] = useState(false);
  const [chartSaving, setChartSaving] = useState(false);
  const [chartImporting, setChartImporting] = useState(false);
  const [editingAccount, setEditingAccount] = useState<ChartAccount | null>(null);
  const [transitionPreview, setTransitionPreview] = useState<TT58TransitionPreview | null>(null);
  const [transitionLoading, setTransitionLoading] = useState(false);
  const activeChart = accountingRegime
    ? chartData.filter((account) => account.accountingRegime === accountingRegime)
    : chartData;
  const tt58Books = getTT58RequiredBooks(vatMethod, citMethod);

  const loadTT58TransitionPreview = async () => {
    try {
      setTransitionLoading(true);
      const { data: response } = await generalLedgerApi.previewTT132ToTT58Transition();
      setTransitionPreview(response.preview);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể đối chiếu số dư TT132.');
    } finally {
      setTransitionLoading(false);
    }
  };

  const formatTransitionAmount = (cents: number) => new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);

  const saveChartAccount = async (values: Record<string, any>) => {
    const record = { ...values, tracksParty: Boolean(values.tracksParty), tracksForeignCurrency: Boolean(values.tracksForeignCurrency), tracksDebt: Boolean(values.tracksDebt), tracksDetails: Boolean(values.tracksDetails), status: values.status || 'Đang sử dụng' };
    try {
      setChartSaving(true);
      if (editingAccount) await chartOfAccountsApi.update(editingAccount.key, record);
      else await chartOfAccountsApi.create(record);
      await dataService.refreshGenericData('finance_chart_of_accounts');
      message.success(editingAccount ? 'Đã cập nhật tài khoản.' : 'Đã thêm tài khoản.');
      setEditingAccount(null);
      chartForm.resetFields();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu tài khoản.');
    } finally {
      setChartSaving(false);
    }
  };

  const importChartTemplate = () => {
    const template = {
      TT99: {
        name: 'Thông tư 99/2025/TT-BTC',
        appendix: 'Phụ lục II',
        effective: 'áp dụng cho năm tài chính bắt đầu từ hoặc sau ngày 01/01/2026',
        sourceUrl: 'https://congbao.chinhphu.vn/van-ban/thong-tu-so-99-2025-tt-btc-46529/59643.htm',
      },
      TT133: {
        name: 'Thông tư 133/2016/TT-BTC',
        appendix: 'Phụ lục 1',
        effective: 'áp dụng cho năm tài chính bắt đầu hoặc sau ngày 01/01/2017',
        sourceUrl: 'https://congbao.chinhphu.vn/tai-ve-van-ban-so-133-2016-tt-btc-21048-15524?format=pdf',
        statusNote: 'Cơ sở dữ liệu quốc gia về VBQPPL ghi nhận văn bản hết hiệu lực một phần. Hãy rà soát phần còn hiệu lực và quy chế kế toán của doanh nghiệp trước khi ghi sổ.',
        statusUrl: 'https://vbpl.moj.gov.vn/bonoivu/Pages/vbpq-thuoctinh.aspx?ItemID=113560&Keyword=',
      },
      TT132: {
        name: 'Thông tư 132/2018/TT-BTC',
        appendix: 'Phụ lục 2',
        effective: 'Thông tư áp dụng cho năm tài chính bắt đầu từ hoặc sau ngày 01/04/2019. Phụ lục 2 dành cho doanh nghiệp siêu nhỏ tính thuế TNDN trên thu nhập tính thuế; doanh nghiệp tính thuế theo tỷ lệ trên doanh thu có thể lựa chọn chế độ tại Chương II. Dùng để đối chiếu kỳ trước ngày 01/07/2026',
        sourceUrl: 'https://congbao.chinhphu.vn/tai-ve-van-ban-so-132-2018-tt-btc-28371-25710?format=pdf',
      },
    }[accountingRegime];
    if (!template) return;
    Modal.confirm({
    title: `Nạp mẫu tài khoản ${accountingRegime}`,
    content: (
      <div>
        <div>Chỉ thêm các tài khoản còn thiếu theo {template.appendix} {template.name}, {template.effective}. Tài khoản đã có sẽ được giữ nguyên; nếu mã trùng nhưng thông tin khác, toàn bộ thao tác sẽ bị từ chối.</div>
        <a href={template.sourceUrl} target="_blank" rel="noreferrer">Xem văn bản tại Công báo Chính phủ</a>
        {template.statusNote && <div><div>{template.statusNote}</div><a href={template.statusUrl} target="_blank" rel="noreferrer">Xem tình trạng hiệu lực trên Cơ sở dữ liệu quốc gia về VBQPPL</a></div>}
      </div>
    ),
    okText: 'Nạp mẫu',
    cancelText: 'Hủy',
    onOk: async () => {
      try {
        setChartImporting(true);
        const { data: result } = await chartOfAccountsApi.importTemplate();
        await dataService.refreshGenericData('finance_chart_of_accounts');
        message.success(`Đã thêm ${result.createdCount} tài khoản; giữ nguyên ${result.skippedCount} tài khoản đã có.`);
      } catch (error: any) {
        message.error(error?.response?.data?.message || 'Không thể nạp mẫu tài khoản.');
      } finally {
        setChartImporting(false);
      }
    },
    });
  };

  const deleteChartAccount = (account: ChartAccount) => Modal.confirm({
    title: 'Xóa tài khoản',
    content: `Xóa ${account.code} - ${account.name}? Tài khoản đã dùng trong bút toán hoặc còn tài khoản cấp dưới sẽ được giữ lại.`,
    okText: 'Xóa',
    cancelText: 'Hủy',
    onOk: async () => {
      try {
        await chartOfAccountsApi.remove(account.key);
        await dataService.refreshGenericData('finance_chart_of_accounts');
        message.success('Đã xóa tài khoản.');
      } catch (error: any) {
        message.error(error?.response?.data?.message || 'Không thể xóa tài khoản.');
      }
    },
  });

  const postedData = postedLedgerRecords(data);
  const totalAmount = postedData.reduce((sum, item) => sum + item.amount, 0);
  const getLines = (item: LedgerEntry): JournalLine[] => Array.isArray(item.lines) && item.lines.length
    ? item.lines
    : [
      ...(item.debitAccount ? [{ account: item.debitAccount, debit: Number(item.amount) || 0, credit: 0 }] : []),
      ...(item.creditAccount ? [{ account: item.creditAccount, debit: 0, credit: Number(item.amount) || 0 }] : []),
    ];
  const totalDebits = postedData.reduce((sum, item) => sum + getLines(item).reduce((lineSum, line) => lineSum + (Number(line.debit) || 0), 0), 0);
  const totalCredits = postedData.reduce((sum, item) => sum + getLines(item).reduce((lineSum, line) => lineSum + (Number(line.credit) || 0), 0), 0);
  const balancedLedger = postedData.length > 0 && postedData.every((item) => {
    const lines = getLines(item);
    const debits = lines.reduce((sum, line) => sum + (Number(line.debit) || 0), 0);
    const credits = lines.reduce((sum, line) => sum + (Number(line.credit) || 0), 0);
    return lines.length > 0 && lines.every(line => line.account && Number(line.debit) >= 0 && Number(line.credit) >= 0 && ((Number(line.debit) > 0) !== (Number(line.credit) > 0))) && Math.abs(debits - credits) < 0.005;
  }) && Math.abs(totalDebits - totalCredits) < 0.005;
  const quarterSummary = calculateQuarterLedger(data, selectedQuarter, fiscalYearStart.month, fiscalYearStart.day);
  const { year: yearText, quarter: quarterText, records: quarterLedgerData, revenue, expenses, netResult } = quarterSummary;
  const quarterDebits = quarterSummary.debits;
  const quarterCredits = quarterSummary.credits;
  const accountSummary = summarizeLedgerAccounts(quarterLedgerData);
  const quarterClosed = data.some((item) => item.sourceReference === `period-close:${selectedQuarter}` && (!item.status || item.status === 'Đã ghi sổ cái'));

  const currentFiscalPeriod = getFiscalQuarterPeriod(new Date(), fiscalYearStart.month, fiscalYearStart.day);
  const [currentFiscalYear, currentFiscalQuarter] = currentFiscalPeriod.split('-Q').map(Number);
  const quarterOptions = Array.from({ length: 8 }, (_, index) => {
    const serial = currentFiscalYear * 4 + currentFiscalQuarter - 1 - (7 - index);
    const year = Math.floor(serial / 4);
    const quarter = serial % 4 + 1;
    return { label: `Quý ${quarter} - Năm tài chính bắt đầu ${year}`, value: `${year}-Q${quarter}` };
  });

  const handleCreate = async (values: any) => {
    if (!activeChart.length) {
      message.error(`Chưa có danh mục tài khoản cho chế độ ${accountingRegime}. Hãy khai báo hoặc nạp danh mục trước khi ghi sổ.`);
      return;
    }
    const lines = journalLines.map(line => ({ account: line.account.trim(), debit: Number(line.debit) || 0, credit: Number(line.credit) || 0 }));
    const debitTotal = lines.reduce((sum, line) => sum + line.debit, 0);
    const creditTotal = lines.reduce((sum, line) => sum + line.credit, 0);
    if (lines.length < 2 || lines.some(line => !line.account || ((line.debit > 0) === (line.credit > 0))) || debitTotal <= 0 || Math.round(debitTotal * 100) !== Math.round(creditTotal * 100)) {
      message.error('Nhập ít nhất hai dòng hợp lệ và bảo đảm tổng phát sinh Nợ bằng tổng phát sinh Có.');
      return;
    }
    if (data.some((record) => record.voucherCode === String(values.voucherCode).trim())) {
      message.error('Số chứng từ này đã tồn tại trong Sổ Cái.');
      return;
    }
    const author = user?.name || user?.email || 'Kế toán';
    const cleanedStatCodes = Object.fromEntries(Object.entries(entryStatCodes).filter(([, v]) => Boolean(String(v || '').trim())));
    const newItem: any = {
      ...values,
      key: crypto.randomUUID(),
      amount: debitTotal,
      lines,
      ...(selectedTxCode ? { transactionCode: selectedTxCode } : {}),
      ...(Object.keys(cleanedStatCodes).length ? { statCodes: cleanedStatCodes } : {}),
      author,
      status: 'Đã ghi sổ cái',
    };
    try {
      setSaving(true);
      const res: any = await generalLedgerApi.createEntry(newItem);
      await dataService.refreshGenericData('finance_general_ledger');
      const warnList = res?.data?.statDimensionWarnings;
      if (Array.isArray(warnList) && warnList.length > 0) {
        message.warning(`Đã ghi sổ ${values.voucherCode} kèm lưu ý: ${warnList[0].message}`);
      } else {
        message.success(`Đã hạch toán chứng từ: ${values.voucherCode}`);
      }
      setModalOpen(false);
      form.resetFields();
      setJournalLines(defaultJournalLines());
      setSelectedTxCode('');
      setEntryStatCodes({});
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu chứng từ vào Sổ Cái.');
    } finally {
      setSaving(false);
    }
  };

  const handleReverseEntry = async () => {
    if (!reverseTarget) return;
    if (!reverseReason.trim()) {
      message.error('Vui lòng nhập lý do đảo bút toán.');
      return;
    }
    try {
      setPeriodWorking(true);
      await generalLedgerApi.reverseEntry(reverseTarget.key, {
        reason: reverseReason.trim(),
        ...(reverseDate ? { reversalDate: reverseDate } : {}),
      });
      await dataService.refreshGenericData('finance_general_ledger');
      message.success(`Đã lập bút toán đảo cho chứng từ ${reverseTarget.voucherCode}.`);
      setReverseTarget(null);
      setReverseReason('');
      setReverseDate('');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể đảo bút toán.');
    } finally {
      setPeriodWorking(false);
    }
  };

  const handleReopenQuarter = async () => {
    if (reopenReason.trim().length < 10) {
      message.error('Lý do mở khóa kỳ cần ít nhất 10 ký tự.');
      return;
    }
    try {
      setPeriodWorking(true);
      await generalLedgerApi.reopenQuarter(selectedQuarter, reopenReason.trim());
      await dataService.refreshGenericData('finance_general_ledger');
      message.success(`Đã mở khóa kỳ ${quarterText}/${yearText} và lưu vết kiểm toán.`);
      setReopenModalOpen(false);
      setReopenReason('');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể mở khóa kỳ kế toán.');
    } finally {
      setPeriodWorking(false);
    }
  };

  const exportLedger = () => {
    const exportData = postedLedgerRecords(filteredData);
    const rows = [
      ['Số chứng từ', 'Ngày hạch toán', 'Diễn giải', 'Tài khoản Nợ', 'Tài khoản Có', 'Số tiền', 'Người ghi sổ', 'Trạng thái'],
      ...exportData.map((item) => [item.voucherCode, item.entryDate, item.description, getLines(item).filter(line => line.debit > 0).map(line => line.account).join(', '), getLines(item).filter(line => line.credit > 0).map(line => line.account).join(', '), item.amount, item.author, item.status]),
    ];
    downloadFile('so_cai.xlsx', generateValidXlsxBlob(rows));
    message.success(`Đã xuất ${exportData.length} bút toán đã ghi Sổ Cái.`);
  };

  const exportStatement = () => {
    const rows = [
      ['Kỳ tài chính', `${quarterSummary.startDate} - ${quarterSummary.endDate}`],
      ['Tài khoản', 'Phát sinh Nợ', 'Phát sinh Có', 'Chênh lệch Nợ - Có'],
      ...accountSummary.map((item) => [item.account, item.debit, item.credit, item.debit - item.credit]),
    ];
    downloadFile(`bao_cao_phat_sinh_so_cai_${selectedQuarter}.xlsx`, generateValidXlsxBlob(rows));
    message.success(`Đã xuất tổng hợp quý ${quarterText}/${yearText} từ ${quarterLedgerData.length} bút toán đã ghi sổ.`);
  };

  const exportAccountReport = (account: string) => {
    const entries = quarterLedgerData.filter((item) => getLines(item).some(line => line.account === account));
    const lines = entries.flatMap((item) => getLines(item).filter(line => line.account === account).map(line => `${item.entryDate} | ${item.voucherCode} | ${item.description} | No ${Number(line.debit).toLocaleString('vi-VN')} | Co ${Number(line.credit).toLocaleString('vi-VN')} VND`));
    downloadFile(`so_tai_khoan_${account.replace(/[^a-z0-9]+/gi, '_')}.pdf`, generateValidPdfBlob(`PHAT SINH TAI KHOAN ${account}`, `Quy ${quarterText}/${yearText} - ${quarterSummary.startDate} - ${quarterSummary.endDate}`, lines.length ? lines : ['Khong co but toan phat sinh tai khoan trong ky.']));
  };

  const exportFinancialReport = (code: string) => {
    const cashMovements = accountSummary.filter((item) => /(?:TK\s*)?11[12]/i.test(item.account));
    const reportLines = code === 'account-movements'
      ? [`Kỳ: ${quarterSummary.startDate} - ${quarterSummary.endDate}`, `Tổng tài khoản có phát sinh: ${accountSummary.length}`, `Tổng phát sinh Nợ: ${(Number(quarterDebits) || 0).toLocaleString('vi-VN')} VND`, `Tổng phát sinh Có: ${(Number(quarterCredits) || 0).toLocaleString('vi-VN')} VND`, ...accountSummary.map((item) => `${item.account}: No ${(Number(item.debit) || 0).toLocaleString('vi-VN')} VND / Co ${(Number(item.credit) || 0).toLocaleString('vi-VN')} VND`)]
      : code === 'quarter-result'
      ? [`Kỳ: Quý ${quarterText}/${yearText}`, `Doanh thu tài khoản đầu 5, 7: ${(Number(revenue) || 0).toLocaleString('vi-VN')} VND`, `Chi phí tài khoản đầu 6, 8: ${(Number(expenses) || 0).toLocaleString('vi-VN')} VND`, `Kết quả sơ bộ: ${(Number(netResult) || 0).toLocaleString('vi-VN')} VND`, `Số bút toán: ${quarterLedgerData.length}`]
      : code === 'cash-accounts'
      ? cashMovements.map((item) => `${item.account}: No ${(Number(item.debit) || 0).toLocaleString('vi-VN')} VND / Co ${(Number(item.credit) || 0).toLocaleString('vi-VN')} VND`)
      : quarterLedgerData.flatMap((item) => getLines(item).map(line => `${item.entryDate} | ${item.voucherCode} | ${item.description} | ${line.account} | No ${Number(line.debit).toLocaleString('vi-VN')} | Co ${Number(line.credit).toLocaleString('vi-VN')} VND`));
    const titles: Record<string, string> = {
      'account-movements': `Bảng tổng hợp phát sinh theo tài khoản - Quý ${quarterText}/${yearText}`,
      'quarter-result': `Kết quả sơ bộ quý ${quarterText}/${yearText}`,
      'cash-accounts': `Phát sinh các tài khoản tiền - Quý ${quarterText}/${yearText}`,
      'general-journal': `Nhật ký chung - Quý ${quarterText}/${yearText}`,
    };
    const title = titles[code] || 'Báo cáo Sổ Cái';
    downloadFile(`bao_cao_${code.replace(/[^a-z0-9]+/gi, '_')}.pdf`, generateValidPdfBlob(title, 'Báo cáo nội bộ từ các bút toán đã ghi Sổ Cái; chưa thay thế biểu mẫu pháp định hoặc xác nhận số dư đầu kỳ.', reportLines.length ? reportLines : ['Chưa có bút toán đã ghi sổ trong phạm vi báo cáo.']));
  };

  const closeQuarter = () => {
    if (quarterClosed) {
      message.warning(`Quý ${quarterText}/${yearText} đã có bút toán kết chuyển.`);
      return;
    }
    if (quarterLedgerData.length === 0) {
      message.warning(`Quý ${quarterText}/${yearText} chưa có bút toán đã ghi sổ để kết chuyển.`);
      return;
    }
    const lines = buildQuarterClosingLines(quarterSummary);
    if (lines.length === 0) {
      message.warning('Không có phát sinh doanh thu hoặc chi phí đủ điều kiện kết chuyển trong quý này.');
      return;
    }
    Modal.confirm({
      title: `Ghi bút toán kết chuyển quý ${quarterText}/${yearText}?`,
      content: `Sẽ tính và ghi bút toán trong máy chủ cho quý ${quarterText}/${yearText}. Kỳ tài chính kết thúc ngày ${quarterSummary.endDate}. Hãy đối chiếu số liệu trước khi xác nhận.`,
      okText: 'Ghi kết chuyển',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          const result = await generalLedgerApi.closeQuarter(selectedQuarter);
          await dataService.refreshGenericData('finance_general_ledger');
          message.success(`Máy chủ đã ghi ${result.data.entries} bút toán kết chuyển quý ${quarterText}/${yearText}.`);
        } catch (error: any) {
          message.error(error?.response?.data?.message || 'Không thể ghi bút toán kết chuyển.');
        }
      },
    });
  };

  const filteredData = data.filter(
    (item) =>
      (item.voucherCode || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.description || '').toLowerCase().includes(searchText.toLowerCase()) ||
      getLines(item).some(line => line.account.toLowerCase().includes(searchText.toLowerCase()))
  );

  const ledgerBaseColumns = React.useMemo(() => [
    {
      title: 'Số chứng từ',
      dataIndex: 'voucherCode',
      key: 'voucherCode',
      render: (code: string) => (
        <span style={{ color: '#009688', display: 'flex', alignItems: 'center', gap: 6 }}>
          <BookOutlined /> {code}
        </span>
      ),
    },
    {
      title: 'Ngày hạch toán',
      dataIndex: 'entryDate',
      key: 'entryDate',
    },
    {
      title: 'Diễn giải nội dung nghiệp vụ',
      dataIndex: 'description',
      key: 'description',
      render: (d: string) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{d}</span>,
    },
    {
      title: 'Định khoản Nợ, Có',
      key: 'acc',
      render: (_: any, r: LedgerEntry) => (
        <div style={{ fontSize: 12 }}>{getLines(r).map((line, index) => <div key={`${r.key}-${index}`}>{line.account} - Nợ {Number(line.debit).toLocaleString('vi-VN')} - Có {Number(line.credit).toLocaleString('vi-VN')}</div>)}</div>
      ),
    },
    {
      title: 'Số tiền phát sinh',
      dataIndex: 'amount',
      key: 'amount',
      render: (v: number) => <span style={{ color: 'var(--text-primary, #0F172A)', fontSize: 13.5 }}>{(Number(v) || 0).toLocaleString('vi-VN')} ₫</span>,
    },
    {
      title: 'Trạng thái ghi sổ',
      dataIndex: 'status',
      key: 'status',
      render: (status: string, r: any) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Tag color={status === 'Đã ghi sổ cái' ? 'success' : status === 'Đã mở khóa' ? 'default' : 'warning'}>{status}</Tag>
          {r.reversed && <Tag color="default">Đã đảo</Tag>}
          {r.reversesEntryKey && <Tag color="processing">Bút toán đảo</Tag>}
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 170,
      render: (_: any, r: any) => {
        const canReverse = r.status === 'Đã ghi sổ cái' && !r.reversed && !r.reversesEntryKey && r.sourceModule !== 'general_ledger_close';
        if (!canReverse) return <span style={{ color: '#94A3B8', fontSize: 12 }}>-</span>;
        return (
          <Button
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => {
              setReverseTarget(r);
              setReverseReason('');
              setReverseDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
            }}
          >
            Đảo bút toán
          </Button>
        );
      },
    },
  ], []);

  const { prefs: glColPrefs, savePrefs: saveGlColPrefs, resetPrefs: resetGlColPrefs, configuredColumns: configuredGlColumns } = useTableColumnConfig('finance_general_ledger', ledgerBaseColumns);

  const openGlPrintPreview = () => {
    const totalAmt = filteredData.reduce((s, r) => s + Number(r.amount || 0), 0);
    setGlPrintDoc({
      documentTitle: 'SỔ NHẬT KÝ CHUNG VÀ SỔ CÁI TỔNG HỢP',
      subtitle: `Chế độ kế toán: ${accountingRegime || 'Chưa cấu hình'} - ${filteredData.length} bút toán`,
      voucherDate: vietnamToday(),
      columns: ['Số chứng từ', 'Ngày', 'Diễn giải', 'TK Nợ / Có', 'Số tiền'],
      rows: filteredData.map((r) => ({
        cells: [
          r.voucherCode,
          r.entryDate,
          r.description,
          getLines(r).map((l) => `${l.account} (${l.debit > 0 ? `Nợ ${(Number(l.debit) || 0).toLocaleString('vi-VN')}` : `Có ${(Number(l.credit) || 0).toLocaleString('vi-VN')}`})`).join('; '),
          `${Number(r.amount || 0).toLocaleString('vi-VN')} ₫`,
        ],
      })),
      totalSummary: `Tổng cộng phát sinh: ${(Number(totalAmt) || 0).toLocaleString('vi-VN')} ₫`,
    });
  };

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="ledger" /></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <Segmented
          value={isStatements ? 'statements' : isProfitLoss ? 'profit-loss' : glTab}
          onChange={(val) => {
            const v = String(val);
            if (v === 'statements') { navigate('/admin/finance/general/statements'); return; }
            if (v === 'profit-loss') { navigate('/admin/finance/general/profit-loss'); return; }
            setGlTab(v as 'ledger' | 'process' | 'opening' | 'reconcile' | 'compiler');
            if (isStatements || isProfitLoss || isAdvance) {
              navigate(`/admin/finance/general/ledger${v === 'ledger' ? '' : `?tab=${v}`}`);
            }
          }}
          options={[
            { value: 'compiler', label: 'Kiểm tra và xử lý lỗi' },
            { value: 'process', label: 'Quy trình tổng hợp' },
            { value: 'ledger', label: 'Sổ cái và bút toán' },
            { value: 'opening', label: 'Số dư ban đầu' },
            { value: 'reconcile', label: 'Đối chiếu sổ sách' },
            { value: 'statements', label: 'Báo cáo tài chính' },
            { value: 'profit-loss', label: 'Kết chuyển lãi lỗ' },
          ]}
        />
        <HelpGuideButton guideKey="general_ledger" />
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
        <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng giá trị phát sinh trong Sổ Cái</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {(Number(totalAmount) || 0).toLocaleString('vi-VN')} ₫
          </div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Số bút toán đã ghi Sổ Cái</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>
            {data.filter((d) => d.status === 'Đã ghi sổ cái').length} bút toán
          </div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
        <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đối chiếu phát sinh Nợ - Có</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {!postedData.length ? 'Chưa có dữ liệu' : balancedLedger ? 'Cân Nợ - Có' : 'Lệch Nợ - Có'}
          </div>
        </div>
      </div>

      {/* VIEW: STATEMENTS */}
      {isStatements && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <FinancialStatementsPanel entries={data} accountingRegime={accountingRegime} />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid var(--border-color, #E2E8F0)' }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Sổ và bảng phát sinh nhanh theo quý</h3>
            <Button type="primary" icon={<DownloadOutlined />} onClick={exportStatement} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Xuất tổng hợp phát sinh
            </Button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span>Kỳ tài chính:</span>
            <Select value={selectedQuarter} onChange={setSelectedQuarter} options={quarterOptions} style={{ width: 230 }} />
            <span style={{ color: 'var(--text-muted, #64748B)' }}>{quarterSummary.startDate} – {quarterSummary.endDate}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
            {[
              { code: 'account-movements', name: 'Bảng tổng hợp phát sinh theo tài khoản', value: `${accountSummary.length} tài khoản - Nợ ${(Number(quarterDebits) || 0).toLocaleString('vi-VN')} ₫ - Có ${(Number(quarterCredits) || 0).toLocaleString('vi-VN')} ₫`, status: quarterLedgerData.length ? 'Bút toán đã ghi sổ' : 'Chưa có dữ liệu kỳ này' },
              { code: 'quarter-result', name: 'Kết quả sơ bộ theo quý', value: `Quý ${quarterText}/${yearText} - ${(Number(netResult) || 0).toLocaleString('vi-VN')} ₫`, status: quarterLedgerData.length ? 'Bút toán đã ghi sổ' : 'Chưa có dữ liệu kỳ này' },
              { code: 'cash-accounts', name: 'Phát sinh các tài khoản tiền', value: `${accountSummary.filter((item) => /(?:TK\s*)?11[12]/i.test(item.account)).length} tài khoản 111/112 có phát sinh`, status: quarterLedgerData.length ? 'Chưa phân loại dòng tiền' : 'Chưa có dữ liệu kỳ này' },
              { code: 'general-journal', name: 'Nhật ký chung', value: `${quarterLedgerData.length} bút toán đã ghi sổ - ${accountSummary.length} tài khoản`, status: quarterLedgerData.length ? 'Dữ liệu Sổ Cái' : 'Chưa có dữ liệu kỳ này' },
            ].map((st) => (
              <Card key={st.code} style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ color: '#009688', fontSize: 14 }}>{st.name}</span>
                  <Tag color={st.status.includes('Chưa có') ? 'warning' : 'processing'}>{st.status}</Tag>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 12 }}>{st.value}</div>
                <Button icon={<FilePdfOutlined />} onClick={() => exportFinancialReport(st.code)}>Tải PDF báo cáo</Button>
              </Card>
            ))}
          </div>
          <div className="transparent-table-card">
            <KTable enableExport={false} dataSource={accountSummary} columns={[
              { title: 'Tài khoản', dataIndex: 'account', key: 'account' },
              { title: 'Phát sinh Nợ', dataIndex: 'debit', key: 'debit', render: (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Phát sinh Có', dataIndex: 'credit', key: 'credit', render: (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Chênh lệch Nợ - Có', key: 'balance', render: (_: any, record: { debit: number; credit: number }) => `${(Number((record.debit - record.credit)) || 0).toLocaleString('vi-VN')} ₫` },
              { title: 'Thao tác', key: 'action', render: (_: any, record: { account: string }) => <Button onClick={() => exportAccountReport(record.account)}>Tải sổ tài khoản</Button> },
            ]} />
          </div>
        </div>
      )}

      {/* VIEW: PROFIT-LOSS / PERIOD LOCK & AUDIT */}
      {isProfitLoss && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Segmented
            value={closeSubTab}
            onChange={(val: any) => {
              setCloseSubTab(val);
              const pathBySubTab: Record<string, string> = {
                audit: '/admin/finance/general/profit-loss',
                elevenAudit: '/admin/finance/general/eleven-audit',
                batchAndMerge: '/admin/finance/general/batch-merge',
                fx: '/admin/finance/general/fx-revaluation',
                recurringAndAi: '/admin/finance/general/recurring-ai',
                assetDepth: '/admin/finance/general/asset-depth',
                dualBookAndBranch: '/admin/finance/general/dual-book-branch',
                renumber: '/admin/finance/general/voucher-control',
                codes: '/admin/finance/general/accounting-codes',
                catalogCodes: '/admin/finance/general/catalog-codes',
              };
              const target = pathBySubTab[String(val)];
              if (target && location.pathname !== target) navigate(target);
            }}
            options={[
              { value: 'audit', label: 'Kiểm tra sổ sách' },
              { value: 'elevenAudit', label: 'Kiểm tra đối chiếu 11 nhóm' },
              { value: 'lock', label: 'Khóa sổ kỳ kế toán' },
              { value: 'closing', label: 'Kết chuyển lãi lỗ' },
              { value: 'batchAndMerge', label: 'Ghi sổ lô và Gộp mã trùng' },
              { value: 'renumber', label: 'Đánh lại số CT' },
              { value: 'trash', label: 'Thùng rác 1 năm' },
              { value: 'numbering', label: 'Đánh số 30 loại CT' },
              { value: 'codes', label: 'Mã giao dịch và Thống kê' },
              { value: 'entrySettings', label: 'Cài đặt nhập liệu' },
              { value: 'fx', label: 'Tỷ giá và Đánh giá 4131' },
              { value: 'recurringAndAi', label: 'Bút toán định kỳ và AI' },
              { value: 'assetDepth', label: 'TSCĐ 412, 212 và Kiểm kê' },
              { value: 'dualBookAndBranch', label: '2 Sổ, Trường mở rộng và Hợp nhất' },
              { value: 'catalogCodes', label: 'Mã tự động và Kiểm mã' },
              { value: 'provisions', label: 'Dự phòng (3521 / 2292) và Phạt, Tài trợ' },
              { value: 'compliance', label: 'Thuế hoãn lại, VAS 29 và Tuân thủ' },
            ]}
          />

          {closeSubTab === 'audit' && <PeriodLockAndAuditPanel mode="audit" />}
          {closeSubTab === 'elevenAudit' && <MisaUtilitiesAndElevenAuditPanel mode="elevenAudit" />}
          {closeSubTab === 'lock' && <PeriodLockAndAuditPanel mode="lock" />}
          {closeSubTab === 'batchAndMerge' && <MisaUtilitiesAndElevenAuditPanel mode="batchAndMerge" />}
          {closeSubTab === 'renumber' && <VoucherControlPanel mode="renumber" />}
          {closeSubTab === 'trash' && <VoucherControlPanel mode="trash" />}
          {closeSubTab === 'numbering' && <VoucherControlPanel mode="numbering" />}
          {closeSubTab === 'codes' && <AccountingCodesAndDimensionsPanel mode="codes" />}
          {closeSubTab === 'entrySettings' && <AccountingCodesAndDimensionsPanel mode="entrySettings" />}
          {closeSubTab === 'fx' && <FxRevaluationAndCatalogCodesPanel mode="fx" />}
          {closeSubTab === 'recurringAndAi' && <RecurringAndAiVoucherPanel mode="recurringAndAi" />}
          {closeSubTab === 'assetDepth' && <RecurringAndAiVoucherPanel mode="assetDepth" />}
          {closeSubTab === 'dualBookAndBranch' && <DualBookBranchConsolidationPanel />}
          {closeSubTab === 'catalogCodes' && <FxRevaluationAndCatalogCodesPanel mode="catalogCodes" />}
          {closeSubTab === 'provisions' && <ProvisionsAndSpecialVouchersPanel />}
          {closeSubTab === 'compliance' && <DeferredTaxAndCompliancePanel />}

          {closeSubTab === 'closing' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 840 }}>
              <Card title="Kết quả kinh doanh từ Sổ Cái" style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Kỳ kết chuyển:</span>
                  <Select value={selectedQuarter} onChange={setSelectedQuarter} options={quarterOptions} style={{ width: 170 }} />
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 12 }}>Chỉ tính bút toán đã ghi sổ trong quý đã chọn.</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                  {[
                    { step: `Doanh thu tài khoản đầu 5 và 7`, amount: revenue },
                    { step: `Chi phí tài khoản đầu 6 và 8`, amount: expenses },
                    { step: `Kết quả sơ bộ quý ${quarterText}/${yearText}`, amount: netResult },
                  ].map((item, idx) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: idx < 2 ? '1px solid var(--border-color, #E2E8F0)' : 'none' }}>
                      <span style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{item.step}</span>
                      <span style={{ color: '#009688', fontSize: 14 }}>{(Number(item.amount) || 0).toLocaleString('vi-VN')} ₫</span>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <Button
                    onClick={async () => {
                      try {
                        const res = await generalLedgerApi.getElevenPointAudit();
                        const totals = res.data?.totals;
                        const unbalanced = Math.abs((Number(quarterDebits) || 0) - (Number(quarterCredits) || 0));
                        const statusText = unbalanced === 0 && (totals?.errorGroups ?? 0) === 0
                          ? 'Cân đối Nợ = Có'
                          : `Phát hiện lệch ${unbalanced.toLocaleString('vi-VN')} ₫ hoặc ${totals?.errorGroups ?? 0} nhóm lỗi`;
                        message.info(`Đối chiếu máy chủ: ${totals?.passedGroups ?? 0}/${totals?.totalGroups ?? 11} nhóm đạt, ${totals?.warnGroups ?? 0} cảnh báo, ${totals?.errorGroups ?? 0} lỗi - Quý ${quarterText}/${yearText}: ${quarterLedgerData.length} bút toán (${statusText})`);
                      } catch (err: any) {
                        message.error(err?.response?.data?.message || 'Không chạy được kiểm tra đối chiếu số dư trên máy chủ.');
                      }
                    }}
                  >
                    Kiểm tra số dư
                  </Button>
                  {quarterClosed && (
                    <Button onClick={() => { setReopenReason(''); setReopenModalOpen(true); }}>
                      Mở khóa kỳ
                    </Button>
                  )}
                  <Button type="primary" icon={<FileSyncOutlined />} onClick={closeQuarter} disabled={!fiscalYearStart.ready || quarterLedgerData.length === 0 || quarterClosed} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                    {quarterClosed ? 'Đã kết chuyển' : 'Chạy Kết Chuyển Tự Động'}
                  </Button>
                </div>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* VIEW: ADVANCE */}
      {isAdvance && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Tạm ứng nhân viên</h3>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/admin/finance/advances')} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Quản lý tạm ứng
            </Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              dataSource={advanceData}
              columns={[
                { title: 'Mã phiếu', dataIndex: 'code', key: 'code' },
                { title: 'Nhân viên', dataIndex: 'employeeName', key: 'employeeName', render: (name: string) => <span>{name || 'Chưa có dữ liệu'}</span> },
                { title: 'Mục đích', dataIndex: 'purpose', key: 'purpose' },
                { title: 'Số tiền tạm ứng', dataIndex: 'advancedAmount', key: 'advancedAmount', render: (v: number) => `${Number(v || 0).toLocaleString('vi-VN')} ₫` },
                { title: 'Số thực chi', dataIndex: 'spentAmount', key: 'spentAmount', render: (v: number) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{Number(v || 0).toLocaleString('vi-VN')} ₫</span> },
                { title: 'Chênh lệch', dataIndex: 'balance', key: 'balance', render: (v: number) => <span style={{ color: Number(v) >= 0 ? '#16A34A' : '#DC2626' }}>{Number(v || 0).toLocaleString('vi-VN')} ₫</span> },
                { title: 'Trạng thái', dataIndex: 'status', key: 'status', render: (s: string) => <Tag color={s.includes('Đã') ? 'success' : 'warning'}>{s}</Tag> },
              ]}
            />
          </div>
        </div>
      )}

      {!isStatements && !isProfitLoss && !isAdvance && glTab === 'process' && (
        <AccountingProcessFlow
          title="Quy trình kế toán tổng hợp, khóa sổ và báo cáo tài chính"
          subtitle="Số dư đầu kỳ, chứng từ nghiệp vụ khác, đối chiếu sổ cái và kết chuyển."
          steps={[
            {
              key: 'opening',
              stepNo: 1,
              title: 'Nhập số dư ban đầu',
              description: 'Thiết lập số dư đầu kỳ TK kế toán, ngân hàng, công nợ và tồn kho cân bằng Nợ = Có.',
              actionLabel: 'Mở Số dư ban đầu',
              onClick: () => setGlTab('opening'),
            },
            {
              key: 'entries',
              stepNo: 2,
              title: 'Chứng từ nghiệp vụ khác',
              description: 'Hạch toán bút toán tổng hợp, điều chỉnh, thuế, khấu hao và phân bổ chi phí.',
              count: data.length,
              actionLabel: 'Mở Sổ cái',
              onClick: () => setGlTab('ledger'),
            },
            {
              key: 'reconcile',
              stepNo: 3,
              title: 'Đối chiếu sổ cái và phân hệ',
              description: 'Tự động kiểm tra chênh lệch giữa Sổ cái với Quỹ/NH, 131, 331, Kho, VAT và TSCĐ.',
              actionLabel: 'Chạy đối chiếu',
              onClick: () => setGlTab('reconcile'),
            },
            {
              key: 'close',
              stepNo: 4,
              title: 'Kết chuyển lãi lỗ cuối kỳ',
              description: 'Kết chuyển doanh thu 511/711 và chi phí 632/641/642/811 sang TK 911/421.',
              actionLabel: 'Mở Kết chuyển',
              onClick: () => navigate('/admin/finance/general/profit-loss'),
            },
            {
              key: 'reports',
              stepNo: 5,
              title: 'Báo cáo tài chính và Thuế',
              description: 'Tổng hợp bảng cân đối phát sinh, kết quả kinh doanh và tờ khai GTGT/TNDN.',
              actionLabel: 'Mở Báo cáo',
              onClick: () => navigate('/admin/finance/general/statements'),
            },
          ]}
          masterLinks={[
            { label: 'Hệ thống tài khoản', path: '/admin/finance/general/ledger' },
            { label: 'Thu, chi tiền mặt và NH', path: '/admin/finance/cash/transactions' },
            { label: 'Hóa đơn điện tử', path: '/admin/finance/e-invoice' },
            { label: 'Khai thuế GTGT, TNDN', path: '/admin/finance/tax/declaration' },
          ]}
          reportLinks={[
            { label: 'Báo cáo tài chính', path: '/admin/finance/general/statements' },
            { label: 'Phân tích tài chính', path: '/admin/finance/analysis' },
            { label: 'Tổng quan tài chính', path: '/admin/finance/overview' },
          ]}
        />
      )}

      {!isStatements && !isProfitLoss && !isAdvance && glTab === 'compiler' && (
        <AccountingCompilerPanel />
      )}

      {!isStatements && !isProfitLoss && !isAdvance && glTab === 'opening' && (
        <OpeningBalancesTab
          chartAccounts={chartData}
          onSaved={async () => {
            await dataService.refreshGenericData('finance_general_ledger');
            setData((dataService.getGenericData('finance_general_ledger') as LedgerEntry[]) || []);
            setGlTab('ledger');
          }}
        />
      )}

      {!isStatements && !isProfitLoss && !isAdvance && glTab === 'reconcile' && (
        <SubLedgerReconciliationTab glEntries={data} glLoading={ledgerLoading} />
      )}

      {/* VIEW: DEFAULT */}
      {!isStatements && !isProfitLoss && !isAdvance && glTab === 'ledger' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <Input
              prefix={<SearchOutlined style={{ color: '#bbb' }} />}
              placeholder="Tìm theo số chứng từ, nội dung hạch toán, tài khoản..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 360, borderRadius: 6 }}
              allowClear
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button icon={<BookOutlined />} onClick={() => setChartModalOpen(true)}>Danh mục tài khoản</Button>
              <Button icon={<SettingOutlined />} onClick={() => setGlColumnConfigOpen(true)}>Cấu hình cột</Button>
              <Button icon={<PrinterOutlined />} onClick={openGlPrintPreview}>Xem trước in</Button>
              <Button icon={<DownloadOutlined />} onClick={exportLedger}>
                Xuất Sổ Cái
              </Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => {
                  const today = vietnamToday();
                  const year = today.slice(0, 4);
                  const existingCodes = new Set(data.map((record) => record.voucherCode));
                  let seq = data.length + 1;
                  while (existingCodes.has(`PKT-${year}-${String(seq).padStart(4, '0')}`)) seq += 1;
                  form.resetFields();
                  form.setFieldsValue({ voucherCode: `PKT-${year}-${String(seq).padStart(4, '0')}`, entryDate: today });
                  setJournalLines(defaultJournalLines());
                  setModalOpen(true);
                }}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Hạch toán chứng từ mới
              </Button>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              dataSource={filteredData}
              columns={configuredGlColumns}
              enableExport={false}
              scroll={{ x: 'max-content' }}
              pagination={{ pageSize: 10 }}
            />
          </div>
        </div>
      )}

      <ColumnConfigModal
        open={glColumnConfigOpen}
        onClose={() => setGlColumnConfigOpen(false)}
        title="Tùy chỉnh cột bảng Sổ Cái"
        baseColumns={ledgerBaseColumns}
        prefs={glColPrefs}
        onSave={saveGlColPrefs}
        onReset={resetGlColPrefs}
      />

      <PrintPreviewModal
        open={Boolean(glPrintDoc)}
        onClose={() => setGlPrintDoc(null)}
        document={glPrintDoc}
      />

      {/* Modal Reverse Journal Entry */}
      <Modal
        title={reverseTarget ? `Đảo bút toán: ${reverseTarget.voucherCode}` : 'Đảo bút toán'}
        open={Boolean(reverseTarget)}
        onCancel={() => { if (!periodWorking) { setReverseTarget(null); setReverseReason(''); } }}
        footer={null}
        width={520}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
            Hệ thống sẽ lập bút toán đảo Nợ/Có đối ứng và giữ nguyên bút toán gốc để bảo toàn dấu vết kiểm toán.
          </div>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginBottom: 4 }}>Ngày hạch toán đảo</div>
            <Input type="date" value={reverseDate} onChange={(e) => setReverseDate(e.target.value)} />
          </div>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginBottom: 4 }}>Lý do đảo bút toán</div>
            <Input.TextArea rows={3} value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} placeholder="Nêu rõ sai sót hoặc căn cứ điều chỉnh..." />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
            <Button onClick={() => setReverseTarget(null)} disabled={periodWorking}>Hủy</Button>
            <Button type="primary" loading={periodWorking} onClick={handleReverseEntry} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Xác nhận đảo bút toán</Button>
          </div>
        </div>
      </Modal>

      {/* Modal Reopen Closed Period */}
      <Modal
        title={`Mở khóa kỳ kế toán ${quarterText}/${yearText}`}
        open={reopenModalOpen}
        onCancel={() => { if (!periodWorking) { setReopenModalOpen(false); setReopenReason(''); } }}
        footer={null}
        width={520}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
            Thao tác yêu cầu mã PIN bảo mật và ghi nhật ký kiểm toán. Các kỳ khóa sau kỳ này phải được mở khóa trước theo thứ tự ngược.
          </div>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginBottom: 4 }}>Lý do mở khóa kỳ</div>
            <Input.TextArea rows={3} value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} placeholder="Tối thiểu 10 ký tự..." />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
            <Button onClick={() => setReopenModalOpen(false)} disabled={periodWorking}>Hủy</Button>
            <Button type="primary" loading={periodWorking} onClick={handleReopenQuarter} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Mở khóa kỳ</Button>
          </div>
        </div>
      </Modal>

      {/* Modal Add Entry */}
      <Modal
        title="Hạch toán chứng từ nghiệp vụ khác"
        open={modalOpen}
        onCancel={() => { setModalOpen(false); form.resetFields(); setJournalLines(defaultJournalLines()); }}
        footer={null}
        width={800}
      >
        {!activeChart.length && <div role="alert" style={{ color: '#92400E', marginTop: 14 }}>Chưa có danh mục tài khoản cho chế độ {accountingRegime || 'kế toán đang chọn'}. Hãy khai báo tài khoản trước khi ghi sổ.</div>}
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="voucherCode" label="Số chứng từ" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="entryDate" label="Ngày hạch toán" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Mã giao dịch gợi ý</div>
              <Select
                allowClear
                placeholder="Chọn nhanh định khoản mẫu"
                value={selectedTxCode || undefined}
                options={txCodesCatalog.filter((t) => t.active !== false).map((t) => ({ value: t.code, label: `${t.code} - ${t.name}` }))}
                onChange={(val) => {
                  const code = String(val || '');
                  setSelectedTxCode(code);
                  const found = txCodesCatalog.find((t) => t.code === code);
                  if (found) {
                    if (!form.getFieldValue('description')) {
                      form.setFieldsValue({ description: found.description || found.name });
                    }
                    if (found.debitAccount || found.creditAccount) {
                      setJournalLines((prev) => {
                        const base = prev.length >= 2 ? [...prev] : defaultJournalLines();
                        if (found.debitAccount) base[0] = { ...base[0], account: found.debitAccount };
                        if (found.creditAccount) base[1] = { ...base[1], account: found.creditAccount };
                        return base;
                      });
                    }
                    if (found.costItemCode) {
                      setEntryStatCodes((prev) => ({ ...prev, cost_item: found.costItemCode }));
                    }
                  }
                }}
              />
            </div>
          </div>
          {statCodesCatalog.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 12 }}>
              {[
                { key: 'department', label: 'Bộ phận' },
                { key: 'project', label: 'Công trình và dự án' },
                { key: 'cost_item', label: 'Khoản mục chi phí' },
              ].map((dim) => {
                const opts = statCodesCatalog.filter((s) => s.dimension === dim.key && s.active !== false);
                return (
                  <div key={dim.key}>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>{dim.label}</div>
                    <Select
                      allowClear
                      placeholder={`Chọn ${dim.label.toLowerCase()}`}
                      value={entryStatCodes[dim.key] || undefined}
                      options={opts.map((o) => ({ value: o.code, label: `${o.code} - ${o.name}` }))}
                      onChange={(val) => setEntryStatCodes((prev) => ({ ...prev, [dim.key]: String(val || '') }))}
                      style={{ width: '100%' }}
                    />
                  </div>
                );
              })}
            </div>
          )}
          <Form.Item name="description" label="Nội dung diễn giải" rules={[{ required: true, message: 'Nhập diễn giải' }]}>
            <Input.TextArea rows={2} placeholder="Ví dụ: Phân bổ chi phí thuê văn phòng tháng 8" />
          </Form.Item>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Dòng hạch toán</span>
              <Button icon={<PlusOutlined />} onClick={() => setJournalLines(current => [...current, createBlankJournalLine()])}>Thêm dòng</Button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <KTable
                rowKey="rowId"
                dataSource={journalLines.map((line, index) => ({ ...line, lineIndex: index }))}
                columns={[
                  { title: 'Tài khoản', key: 'account', render: (_: unknown, line: JournalLineDraft & { lineIndex: number }) => activeChart.length
                    ? <Select aria-label={`Tài khoản dòng ${line.lineIndex + 1}`} value={line.account || undefined} placeholder="Chọn tài khoản" options={activeChart.filter((account) => account.status === 'Đang sử dụng' && !activeChart.some((child) => child.parentCode === account.code)).map((account) => ({ value: account.code, label: `${account.code} - ${account.name}` }))} onChange={(value) => setJournalLines(current => current.map((row) => row.rowId === line.rowId ? { ...row, account: value } : row))} />
                    : <Input aria-label={`Tài khoản dòng ${line.lineIndex + 1}`} disabled maxLength={24} value={line.account} placeholder="Khai báo danh mục trước" /> },
                  { title: 'Phát sinh Nợ', key: 'debit', render: (_: unknown, line: JournalLineDraft & { lineIndex: number }) => <Input aria-label={`Phát sinh Nợ dòng ${line.lineIndex + 1}`} type="number" min={0} step="0.01" value={line.debit || ''} onChange={event => setJournalLines(current => current.map((row) => row.rowId === line.rowId ? { ...row, debit: Number(event.target.value) || 0 } : row))} /> },
                  { title: 'Phát sinh Có', key: 'credit', render: (_: unknown, line: JournalLineDraft & { lineIndex: number }) => <Input aria-label={`Phát sinh Có dòng ${line.lineIndex + 1}`} type="number" min={0} step="0.01" value={line.credit || ''} onChange={event => setJournalLines(current => current.map((row) => row.rowId === line.rowId ? { ...row, credit: Number(event.target.value) || 0 } : row))} /> },
                  { title: '', key: 'action', width: 48, render: (_: unknown, line: JournalLineDraft & { lineIndex: number }) => <Button className="ant-btn-square-icon" aria-label={`Xóa dòng ${line.lineIndex + 1}`} icon={<DeleteOutlined />} disabled={journalLines.length <= 2} onClick={() => setJournalLines(current => current.filter((row) => row.rowId !== line.rowId))} /> },
                ]}
                pagination={{ pageSize: 10, showSizeChanger: true }}
                disableCache
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
              <span>Tổng Nợ: {(Number(journalLines.reduce((sum, line) => sum + (Number(line.debit) || 0), 0)) || 0).toLocaleString('vi-VN')} ₫</span>
              <span>Tổng Có: {(Number(journalLines.reduce((sum, line) => sum + (Number(line.credit) || 0), 0)) || 0).toLocaleString('vi-VN')} ₫</span>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button disabled={saving} onClick={() => { setModalOpen(false); form.resetFields(); setJournalLines(defaultJournalLines()); }}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} disabled={saving || !fiscalYearStart.ready || !activeChart.length} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Ghi sổ cái
            </Button>
          </div>
        </Form>
      </Modal>
      <Modal
        title={`Danh mục tài khoản${accountingRegime ? ` - ${accountingRegime}` : ''}`}
        open={chartModalOpen}
        onCancel={() => { setChartModalOpen(false); setEditingAccount(null); chartForm.resetFields(); }}
        footer={null}
        width={1100}
      >
        {accountingRegime === 'TT58' && (
          <div style={{ color: 'var(--text-muted, #64748B)', marginBottom: 14 }}>
            {tt58Books ? <div style={{ display: 'grid', gap: 4, marginTop: 8 }}>
              <span>Sổ bắt buộc theo hồ sơ thuế:</span>
              {tt58Books.map(book => <Tag key={book.code}>{book.code} - {book.name}</Tag>)}
              <span>Sổ chi tiết có thể mở theo nhu cầu:</span>
              {tt58OptionalBooks.map(book => <Tag key={book.code}>{book.code} - {book.name}</Tag>)}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                <Button icon={<FileSyncOutlined />} loading={transitionLoading} onClick={() => void loadTT58TransitionPreview()}>
                  Đối chiếu số dư TT132
                </Button>
              </div>
              {transitionPreview && <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                <span>Ngày mở sổ {transitionPreview.openingDate} - {transitionPreview.sourceEntryCount} bút toán nguồn - Nợ {formatTransitionAmount(transitionPreview.totalDebitCents)} - Có {formatTransitionAmount(transitionPreview.totalCreditCents)}</span>
                {!transitionPreview.balanced && <Tag color="red">Tổng số dư chưa cân bằng, cần xử lý trước khi chuyển sổ</Tag>}
                {!transitionPreview.accounts.length && <span>Không có số dư TT132 đã ghi sổ trước ngày mở sổ.</span>}
                {!!transitionPreview.accounts.length && <KTable
                  dataSource={transitionPreview.accounts.map(account => ({ ...account, key: account.accountCode }))}
                  columns={[
                    { title: 'Tài khoản', dataIndex: 'accountCode', key: 'accountCode' },
                    { title: 'Dư Nợ', key: 'debitBalanceCents', render: (_: unknown, account: TT58TransitionPreview['accounts'][number]) => formatTransitionAmount(account.debitBalanceCents) },
                    { title: 'Dư Có', key: 'creditBalanceCents', render: (_: unknown, account: TT58TransitionPreview['accounts'][number]) => formatTransitionAmount(account.creditBalanceCents) },
                    { title: 'Sổ đích', key: 'targetBookCode', render: (_: unknown, account: TT58TransitionPreview['accounts'][number]) => account.targetBookCode || 'Cần đối chiếu' },
                    { title: 'Theo dõi chi tiết', key: 'reconciliationNote', render: (_: unknown, account: TT58TransitionPreview['accounts'][number]) => account.detailRequired ? account.reconciliationNote : 'Không yêu cầu' },
                  ]}
                  pagination={{ pageSize: 10, showSizeChanger: true }}
                  disableCache
                />}
              </div>}
            </div> : <div style={{ marginTop: 8 }}>Khai báo phương pháp GTGT và TNDN tại Cài đặt để xem sổ TT58.</div>}
          </div>
        )}
        {['TT99', 'TT133', 'TT132'].includes(accountingRegime) && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
            <Button icon={<FileSyncOutlined />} loading={chartImporting} onClick={importChartTemplate}>Nạp mẫu {accountingRegime}</Button>
          </div>
        )}
        <Form form={chartForm} layout="vertical" onFinish={saveChartAccount} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(140px, 1fr))', gap: 10 }}>
            <Form.Item name="code" label="Mã tài khoản" rules={[{ required: true }]}><Input maxLength={20} placeholder="Ví dụ: 111" /></Form.Item>
            <Form.Item name="name" label="Tên tài khoản" rules={[{ required: true }]}><Input maxLength={200} /></Form.Item>
            <Form.Item name="parentCode" label="Tài khoản cấp trên"><Select allowClear placeholder="Không có" options={activeChart.filter((item) => item.key !== editingAccount?.key).map((item) => ({ value: item.code, label: `${item.code} - ${item.name}` }))} /></Form.Item>
            <Form.Item name="accountType" label="Loại tài khoản" rules={[{ required: true }]}><Select options={['Tài sản', 'Nợ phải trả', 'Vốn chủ sở hữu', 'Doanh thu', 'Chi phí', 'Thu nhập khác', 'Chi phí khác', 'Xác định kết quả'].map((value) => ({ value, label: value }))} /></Form.Item>
            <Form.Item name="balanceNature" label="Tính chất số dư" initialValue="Chưa xác định" rules={[{ required: true }]}><Select options={['Dư Nợ', 'Dư Có', 'Lưỡng tính', 'Chưa xác định'].map((value) => ({ value, label: value }))} /></Form.Item>
            <Form.Item name="effectiveDate" label="Ngày hiệu lực" rules={[{ required: true }]}><Input type="date" /></Form.Item>
            <Form.Item name="status" label="Trạng thái" initialValue="Đang sử dụng"><Select options={['Đang sử dụng', 'Ngừng sử dụng'].map((value) => ({ value, label: value }))} /></Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(150px, 1fr))', gap: 8 }}>
            {[
              ['tracksParty', 'Theo dõi đối tượng'],
              ['tracksForeignCurrency', 'Theo dõi ngoại tệ'],
              ['tracksDebt', 'Theo dõi công nợ'],
              ['tracksDetails', 'Mở sổ chi tiết'],
            ].map(([name, label]) => <Form.Item key={name} name={name} label={label} initialValue={false}><Select options={[{ value: false, label: 'Không' }, { value: true, label: 'Có' }]} /></Form.Item>)}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 12 }}>
            {editingAccount && <Button onClick={() => { setEditingAccount(null); chartForm.resetFields(); }}>Hủy sửa</Button>}
            <Button type="primary" htmlType="submit" loading={chartSaving} icon={<PlusOutlined />}>{editingAccount ? 'Lưu thay đổi' : 'Thêm tài khoản'}</Button>
          </div>
        </Form>
        <KTable
          dataSource={activeChart.slice().sort((left, right) => left.code.localeCompare(right.code, 'vi', { numeric: true }))}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code' },
            { title: 'Tên tài khoản', dataIndex: 'name', key: 'name' },
            { title: 'Cấp', dataIndex: 'level', key: 'level' },
            { title: 'Loại', dataIndex: 'accountType', key: 'accountType' },
            { title: 'Số dư', dataIndex: 'balanceNature', key: 'balanceNature' },
            { title: 'Trạng thái', dataIndex: 'status', key: 'status' },
            { title: 'Thao tác', key: 'actions', render: (_: unknown, item: ChartAccount) => <div style={{ display: 'flex', gap: 4 }}><Button className="ant-btn-square-icon" aria-label={`Sửa tài khoản ${item.code}`} icon={<EditOutlined />} onClick={() => { setEditingAccount(item); chartForm.setFieldsValue(item); }} /><Button className="ant-btn-square-icon" aria-label={`Xóa tài khoản ${item.code}`} icon={<DeleteOutlined />} onClick={() => deleteChartAccount(item)} /></div> },
          ]}
          pagination={{ pageSize: 12, showSizeChanger: true }}
          disableCache
        />
        {!ledgerLoading && !activeChart.length && <div style={{ color: 'var(--text-muted, #64748B)', padding: '8px 0' }}>Chưa có tài khoản cho chế độ kế toán này.</div>}
      </Modal>
    </div>
  );
};
