import { EmployeeSelect } from '../hr/EmployeeSelect';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { TermDeposits1281Panel } from './AccountingDepthPanels';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  DownloadOutlined,
  BankOutlined,
  EditOutlined,
  SwapOutlined,
  UploadOutlined,
  CheckOutlined,
  FileTextOutlined,
  SyncOutlined,
  DeleteOutlined,
  CopyOutlined,
} from '@ant-design/icons';
import { BankLogoBadge, BankOptionLabel, BrandLogoBadge, getBankLogoUrl } from '../../components/BrandLogo';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { KTable } from '../../components/KTable';
import { FileUploadDialog } from '../../components/FileUploadDialog';
import { Modal, Form, Input, Select, Button, message, Card, Tag, Alert, DatePicker } from '../../custom-ui';
import { collectionsApi, financeBankAccountsApi, FinanceBankAccount, financeBankStatementMatchesApi, financeBankStatementsApi, FinanceBankStatement, FinanceBankStatementMatchEvent, financeCashApi, FinanceCashTransaction, financeTransfersApi, systemApi, taxHubApi, usersApi } from '../../api/endpoints';
import { formatStandardCode } from '../../utils/systemCode';
import { dataService } from '../../services/dataService';
import { emitLocalDomainInvalidation, useDomainEventInvalidation } from '../../services/domainEvents';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';
import { bankStatementLineFingerprint, ImportedBankStatementLine, parseBankStatementFileWithErrors, StatementImportErrorRow } from './bankStatementImport';
import { BANK_STATEMENT_CLASSIFICATIONS, BankStatementClassification, BankStatementMatchEvent, getActiveBankStatementMatches, getBankStatementMatchCandidates, statementCounterAccounts, STATEMENT_POSTING_RULES, summarizeBankStatementReconciliation } from './bankStatementReconciliation';
import { CoaAccountSelect, DepartmentSelect } from './FinanceMasterSelects';

const WORLD_CURRENCIES: Array<{ code: string; name: string }> = [
  { code: 'VND', name: 'Việt Nam Đồng' },
  { code: 'USD', name: 'Đô la Mỹ' },
  { code: 'EUR', name: 'Euro' },
  { code: 'JPY', name: 'Yên Nhật' },
  { code: 'GBP', name: 'Bảng Anh' },
  { code: 'CNY', name: 'Nhân dân tệ' },
  { code: 'KRW', name: 'Won Hàn Quốc' },
  { code: 'SGD', name: 'Đô la Singapore' },
  { code: 'AUD', name: 'Đô la Úc' },
  { code: 'CAD', name: 'Đô la Canada' },
  { code: 'CHF', name: 'Franc Thụy Sĩ' },
  { code: 'THB', name: 'Baht Thái Lan' },
  { code: 'HKD', name: 'Đô la Hồng Kông' },
  { code: 'TWD', name: 'Đô la Đài Loan' },
  { code: 'MYR', name: 'Ringgit Malaysia' },
  { code: 'IDR', name: 'Rupiah Indonesia' },
  { code: 'PHP', name: 'Peso Philippines' },
  { code: 'INR', name: 'Rupee Ấn Độ' },
  { code: 'RUB', name: 'Rúp Nga' },
  { code: 'NZD', name: 'Đô la New Zealand' },
  { code: 'AED', name: 'Dirham UAE' },
  { code: 'SAR', name: 'Riyal Ả Rập Xê Út' },
  { code: 'QAR', name: 'Riyal Qatar' },
  { code: 'KWD', name: 'Dinar Kuwait' },
  { code: 'BHD', name: 'Dinar Bahrain' },
  { code: 'OMR', name: 'Rial Oman' },
  { code: 'ILS', name: 'Shekel Israel' },
  { code: 'TRY', name: 'Lira Thổ Nhĩ Kỳ' },
  { code: 'SEK', name: 'Krona Thụy Điển' },
  { code: 'NOK', name: 'Krone Na Uy' },
  { code: 'DKK', name: 'Krone Đan Mạch' },
  { code: 'PLN', name: 'Zloty Ba Lan' },
  { code: 'CZK', name: 'Koruna Séc' },
  { code: 'HUF', name: 'Forint Hungary' },
  { code: 'RON', name: 'Leu Romania' },
  { code: 'BGN', name: 'Lev Bulgaria' },
  { code: 'ISK', name: 'Króna Iceland' },
  { code: 'UAH', name: 'Hryvnia Ukraine' },
  { code: 'BYN', name: 'Rúp Belarus' },
  { code: 'KZT', name: 'Tenge Kazakhstan' },
  { code: 'UZS', name: 'Som Uzbekistan' },
  { code: 'GEL', name: 'Lari Gruzia' },
  { code: 'AZN', name: 'Manat Azerbaijan' },
  { code: 'AMD', name: 'Dram Armenia' },
  { code: 'LAK', name: 'Kíp Lào' },
  { code: 'KHR', name: 'Riel Campuchia' },
  { code: 'MMK', name: 'Kyat Myanmar' },
  { code: 'BND', name: 'Đô la Brunei' },
  { code: 'MOP', name: 'Pataca Ma Cao' },
  { code: 'MNT', name: 'Tugrik Mông Cổ' },
  { code: 'BDT', name: 'Taka Bangladesh' },
  { code: 'PKR', name: 'Rupee Pakistan' },
  { code: 'LKR', name: 'Rupee Sri Lanka' },
  { code: 'NPR', name: 'Rupee Nepal' },
  { code: 'MVR', name: 'Rufiyaa Maldives' },
  { code: 'AFN', name: 'Afghani Afghanistan' },
  { code: 'IRR', name: 'Rial Iran' },
  { code: 'IQD', name: 'Dinar Iraq' },
  { code: 'JOD', name: 'Dinar Jordan' },
  { code: 'LBP', name: 'Bảng Liban' },
  { code: 'EGP', name: 'Bảng Ai Cập' },
  { code: 'MAD', name: 'Dirham Ma-rốc' },
  { code: 'TND', name: 'Dinar Tunisia' },
  { code: 'DZD', name: 'Dinar Algeria' },
  { code: 'ZAR', name: 'Rand Nam Phi' },
  { code: 'NGN', name: 'Naira Nigeria' },
  { code: 'KES', name: 'Shilling Kenya' },
  { code: 'GHS', name: 'Cedi Ghana' },
  { code: 'ETB', name: 'Birr Ethiopia' },
  { code: 'TZS', name: 'Shilling Tanzania' },
  { code: 'UGX', name: 'Shilling Uganda' },
  { code: 'BRL', name: 'Real Brazil' },
  { code: 'MXN', name: 'Peso Mexico' },
  { code: 'ARS', name: 'Peso Argentina' },
  { code: 'CLP', name: 'Peso Chile' },
  { code: 'COP', name: 'Peso Colombia' },
  { code: 'PEN', name: 'Sol Peru' },
  { code: 'UYU', name: 'Peso Uruguay' },
  { code: 'PYG', name: 'Guarani Paraguay' },
  { code: 'BOB', name: 'Boliviano Bolivia' },
  { code: 'CRC', name: 'Colón Costa Rica' },
  { code: 'DOP', name: 'Peso Dominica' },
  { code: 'GTQ', name: 'Quetzal Guatemala' },
  { code: 'HNL', name: 'Lempira Honduras' },
  { code: 'NIO', name: 'Córdoba Nicaragua' },
  { code: 'PAB', name: 'Balboa Panama' },
  { code: 'JMD', name: 'Đô la Jamaica' },
  { code: 'TTD', name: 'Đô la Trinidad & Tobago' },
  { code: 'FJD', name: 'Đô la Fiji' },
  { code: 'PGK', name: 'Kina Papua New Guinea' },
  { code: 'XOF', name: 'Franc CFA Tây Phi' },
  { code: 'XAF', name: 'Franc CFA Trung Phi' },
  { code: 'XCD', name: 'Đô la Đông Caribê' },
  { code: 'XPF', name: 'Franc CFP' },
];

type BankManagerAssignment = {
  key: string;
  employeeId?: string;
  employeeCode?: string;
  employeeName: string;
  role: string;
  managedFrom: string;
  effectiveTo: string;
  scopes: string[];
  limitAmount: string;
};

type IntermediaryConfig = {
  password?: string;
  partnerId?: string;
  partnerKey?: string;
  cookie?: string;
  contact?: string;
  apiUrl?: string;
};

const markStatementDuplicates = (
  lines: ImportedBankStatementLine[],
  accountId: string,
  importedStatements: FinanceBankStatement[],
) => {
  const existing = new Set(importedStatements
    .filter((statement) => statement.bankAccountId === accountId)
    .flatMap((statement) => statement.lines.map(bankStatementLineFingerprint)));
  const seen = new Set<string>();
  return lines.map((line) => {
    const fingerprint = bankStatementLineFingerprint(line);
    const duplicate = existing.has(fingerprint) || seen.has(fingerprint);
    seen.add(fingerprint);
    return { ...line, duplicate };
  });
};

export const BankAccountsModule: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const currentPath = location.pathname.replace(/^\/admin/, '');

  const accountStatementMatch = /^\/finance\/cash\/bank\/accounts\/([^/]+)\/statement$/.exec(currentPath);
  const statementTargetAccountId = accountStatementMatch ? decodeURIComponent(accountStatementMatch[1]) : '';
  const isAccountStatement = Boolean(statementTargetAccountId);
  const isTransactions = currentPath === '/finance/cash/bank/transactions';
  const isStatements = currentPath === '/finance/cash/bank/statements';
  const isAccounts = !isAccountStatement && !isTransactions && !isStatements;

  const [accountCategory, setAccountCategory] = useState<'bank' | 'intermediary'>('bank');
  const [accountProvider, setAccountProvider] = useState<'manual' | 'sepay' | 'pay2s'>('manual');
  const [bankWebhookAuthMode, setBankWebhookAuthMode] = useState<'auto' | 'hmac' | 'apikey' | 'bearer' | 'none'>('hmac');
  const [bankGatewayConfigMeta, setBankGatewayConfigMeta] = useState<any | null>(null);
  const [accountModalStep, setAccountModalStep] = useState<1 | 2>(1);
  const [step1BankName, setStep1BankName] = useState('');
  const [hrEmployees, setHrEmployees] = useState<Array<{ id: string; name: string; employeeCode: string; department: string }>>([]);
  const [legalEntityOptions, setLegalEntityOptions] = useState<string[]>([]);
  const [quickAddTarget, setQuickAddTarget] = useState<'legalEntity' | null>(null);
  const [quickAddSaving, setQuickAddSaving] = useState(false);
  const [quickAddForm] = Form.useForm();
  const [managerAssignments, setManagerAssignments] = useState<BankManagerAssignment[]>([]);
  const updateManagerAssignments = (updater: (prev: BankManagerAssignment[]) => BankManagerAssignment[]) => {
    const next = updater(managerAssignments);
    setManagerAssignments(next);
    const syncedIds = [...new Set(next.map((r) => String(r.employeeId || '').trim()).filter(Boolean))];
    form.setFieldsValue({ managerIds: syncedIds });
  };
  const [gatewayStatementTxs, setGatewayStatementTxs] = useState<any[]>([]);
  const [gatewayStatementLoading, setGatewayStatementLoading] = useState(false);
  const [syncingApiStatement, setSyncingApiStatement] = useState(false);
  const [statementDirFilter, setStatementDirFilter] = useState<'all' | 'Thu' | 'Chi'>('all');
  const [statementSourceFilter, setStatementSourceFilter] = useState<'all' | 'gateway' | 'file'>('all');
  const [statementDetailRow, setStatementDetailRow] = useState<any | null>(null);
  const [postingGatewayCash, setPostingGatewayCash] = useState(false);
  const [manualTxModalOpen, setManualTxModalOpen] = useState(false);
  const [manualTxSaving, setManualTxSaving] = useState(false);
  const [manualTxForm] = Form.useForm();

  const [data, setData] = useState<FinanceBankAccount[]>([]);
  const [transactions, setTransactions] = useState<FinanceCashTransaction[]>([]);
  const [statementImports, setStatementImports] = useState<FinanceBankStatement[]>([]);
  const [statementMatchEvents, setStatementMatchEvents] = useState<BankStatementMatchEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinanceBankAccount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinanceBankAccount | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [statementPickerOpen, setStatementPickerOpen] = useState(false);
  const [statementPreview, setStatementPreview] = useState<{ fileName: string; fileHash: string; lines: ImportedBankStatementLine[]; errorRows?: StatementImportErrorRow[] } | null>(null);
  const [statementAccountId, setStatementAccountId] = useState('');
  const [statementCurrency, setStatementCurrency] = useState('VND');
  const [statementSyncCheck, setStatementSyncCheck] = useState<{
    newBankCount: number;
    skippedAlreadySyncedCount: number;
    alreadyInCashCount: number;
    estimatedNewBalance?: number;
    lineStatuses: Record<string, { status: string; alreadySynced: boolean; alreadyPostedCash: boolean; matchedCashCode?: string; matchedRef?: string; projectedBalance?: number | null }>;
  } | null>(null);
  const [statementSyncChecking, setStatementSyncChecking] = useState(false);
  const [statementOpeningBalance, setStatementOpeningBalance] = useState('');
  const [statementClosingBalance, setStatementClosingBalance] = useState('');
  const [savingStatement, setSavingStatement] = useState(false);
  const [reconciliationStatement, setReconciliationStatement] = useState<FinanceBankStatement | null>(null);
  const [selectedVoucherByLine, setSelectedVoucherByLine] = useState<Record<string, string>>({});
  const [postingLine, setPostingLine] = useState<{ statement: FinanceBankStatement; line: ImportedBankStatementLine } | null>(null);
  const [postingClassification, setPostingClassification] = useState<BankStatementClassification | undefined>();
  const [chartAccounts, setChartAccounts] = useState<Array<{ code: string; name: string; parentCode?: string; accountingRegime: string; status: string }>>([]);
  const [accountingRegime, setAccountingRegime] = useState('');
  const [postingSaving, setPostingSaving] = useState(false);
  const [postForm] = Form.useForm();
  const [form] = Form.useForm();
  const [transferForm] = Form.useForm();
  const [transferring, setTransferring] = useState(false);
  const transferRequestId = useRef('');
  const transferPending = useRef(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [accountsResponse, transactionsResponse, statementsResponse, matchResponse] = await Promise.all([
        financeBankAccountsApi.getAll(),
        financeCashApi.getAll('bank'),
        financeBankStatementsApi.getAll(),
        financeBankStatementMatchesApi.getAll(),
      ]);
      setData(accountsResponse.data.data);
      setTransactions(transactionsResponse.data.data);
      setStatementImports(statementsResponse.data.data);
      setStatementMatchEvents(matchResponse.data.data);
    } catch (error: any) {
      setData([]);
      setTransactions([]);
      setStatementImports([]);
      setStatementMatchEvents([]);
      message.error(error?.response?.data?.message || 'Không tải được dữ liệu ngân hàng.');
    } finally {
      setLoading(false);
    }
  };

  const [hrLoadIncomplete, setHrLoadIncomplete] = useState(false);
  const [companyProfileLoadFailed, setCompanyProfileLoadFailed] = useState(false);

  const loadReferenceDirectory = async () => {
    setHrLoadIncomplete(false);
    setCompanyProfileLoadFailed(false);
    const fetchAllHrUsers = async () => {
      const collected: any[] = [];
      let page = 1;
      let total = 0;
      let incomplete = false;
      while (page <= 20) {
        try {
          const res = await usersApi.getAll({ page, limit: 100 });
          const chunk = Array.isArray(res?.data?.data)
            ? res.data.data
            : (Array.isArray(res?.data?.users) ? res.data.users : []);
          collected.push(...chunk);
          total = Number(res?.data?.pagination?.total || collected.length);
          if (chunk.length < 100 || collected.length >= total) break;
          page += 1;
        } catch {
          incomplete = true;
          break;
        }
      }
      setHrLoadIncomplete(incomplete);
      return collected;
    };
    const [usersRes, compRes, orgRes] = await Promise.allSettled([
      fetchAllHrUsers(),
      systemApi.getCompanyProfile(),
      dataService.refreshGenericData('business_org_units'),
    ]);
    const usersList = usersRes.status === 'fulfilled' ? usersRes.value : [];
    if (usersRes.status === 'rejected') setHrLoadIncomplete(true);
    const mappedUsers = (Array.isArray(usersList) ? usersList : []).map((u: any) => ({
      id: String(u.id || u.key || ''),
      name: String(u.name || u.fullName || u.email || ''),
      employeeCode: String(u.employeeCode || u.employee_code || ''),
      department: String(u.department || ''),
    })).filter((u: any) => u.name);
    setHrEmployees(mappedUsers);

    let compName = '';
    if (compRes.status === 'fulfilled') {
      compName = String(compRes.value?.data?.profile?.companyName || compRes.value?.data?.profile?.fullName || '').trim();
    } else {
      setCompanyProfileLoadFailed(true);
    }
    const orgList = orgRes.status === 'fulfilled' && Array.isArray(orgRes.value) ? orgRes.value : [];
    const legalSet = new Set<string>();
    if (compName) legalSet.add(compName);
    for (const u of orgList) {
      if (u?.legalEntity) legalSet.add(String(u.legalEntity).trim());
      if (u?.name && /công ty|tnhh|cổ phần|chi nhánh/i.test(String(u.name))) legalSet.add(String(u.name).trim());
    }
    setLegalEntityOptions([...legalSet]);
  };

  useEffect(() => {
    void loadData();
    void loadReferenceDirectory();
  }, []);

  useDomainEventInvalidation(['bank', 'cash', 'overviews', 'alerts'], () => {
    void loadData();
  });

  const targetStatementAccount = useMemo(
    () => (statementTargetAccountId ? data.find((acc) => acc.key === statementTargetAccountId) || null : null),
    [data, statementTargetAccountId],
  );

  const loadAccountGatewayTxs = async (bankAccountId?: string, accountNumber?: string) => {
    setGatewayStatementLoading(true);
    try {
      if (!bankAccountId && !accountNumber) {
        setGatewayStatementTxs([]);
        return;
      }
      const { data: res } = await taxHubApi.listBankTransactions({
        bankAccountId: bankAccountId || undefined,
        accountNumber: accountNumber || undefined,
        limit: 5000,
      });
      setGatewayStatementTxs(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setGatewayStatementTxs([]);
    } finally {
      setGatewayStatementLoading(false);
    }
  };

  useEffect(() => {
    if (isAccountStatement && targetStatementAccount) {
      setStatementAccountId(targetStatementAccount.key);
      setGatewayStatementTxs([]);
      void loadAccountGatewayTxs(targetStatementAccount.key, targetStatementAccount.accountNumber);
    } else if (isAccountStatement) {
      setGatewayStatementTxs([]);
    }
  }, [isAccountStatement, targetStatementAccount?.key, targetStatementAccount?.accountNumber]);

  const activeStatementMatchState = useMemo(
    () => getActiveBankStatementMatches(statementMatchEvents),
    [statementMatchEvents],
  );

  const unifiedStatementRows = useMemo(() => {
    if (!isAccountStatement) return [];
    const rows: Array<{
      key: string;
      sourceType: 'gateway' | 'file' | 'transfer';
      sourceLabel: string;
      transactionDate: string;
      direction: 'Thu' | 'Chi';
      amount: number;
      balance: number | null;
      counterparty: string;
      counterpartySub: string;
      description: string;
      paymentCode: string;
      reference: string;
      postedCashCode: string;
      reconcileStatus: string;
      rawGatewayTx?: any;
      rawStatement?: FinanceBankStatement;
      rawLine?: ImportedBankStatementLine;
    }> = [];

    for (const tx of gatewayStatementTxs) {
      const dir: 'Thu' | 'Chi' = tx.transferType === 'in' ? 'Thu' : 'Chi';
      rows.push({
        key: `gw:${tx.id}`,
        sourceType: 'gateway',
        sourceLabel: tx.provider === 'manual' ? 'Tạo thủ công' : tx.provider === 'statement_import' ? 'Nhập từ tệp' : 'Api Banking',
        transactionDate: String(tx.transactionDate || ''),
        direction: dir,
        amount: Number(tx.amount || 0),
        balance: tx.balanceAfter !== undefined && tx.balanceAfter !== null ? Number(tx.balanceAfter) : null,
        counterparty: String(tx.counterpartyName || tx.counterpartyAccount || '-'),
        counterpartySub: [tx.counterpartyAccount && tx.counterpartyAccount !== tx.counterpartyName ? tx.counterpartyAccount : '', tx.counterpartyBank].filter(Boolean).join(' - '),
        description: String(tx.content || ''),
        paymentCode: String(tx.paymentCode || ''),
        reference: String(tx.referenceCode || tx.providerTxId || ''),
        postedCashCode: String(tx.postedCashCode || ''),
        reconcileStatus: String(tx.reconcileStatus || ''),
        rawGatewayTx: tx,
      });
    }

    const normalizeRefKey = (val: unknown) => String(val || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const gwRefs = new Set<string>();
    const gwComposites = new Set<string>();
    for (const tx of gatewayStatementTxs) {
      const refA = normalizeRefKey(tx.referenceCode);
      const refB = normalizeRefKey(tx.providerTxId);
      if (refA.length >= 4) gwRefs.add(refA);
      if (refB.length >= 4) gwRefs.add(refB);
      const txDir = tx.transferType === 'in' ? 'Thu' : 'Chi';
      gwComposites.add(`${String(tx.transactionDate || '').slice(0, 10)}|${txDir}|${Math.round(Number(tx.amount || 0))}|${normalizeRefKey(tx.paymentCode)}`);
    }

    const accountFiles = statementImports.filter((st) => st.bankAccountId === statementTargetAccountId);
    for (const st of accountFiles) {
      for (const line of st.lines || []) {
        const refNorm = normalizeRefKey(line.reference || line.transactionId);
        if (refNorm.length >= 4 && gwRefs.has(refNorm)) continue;
        const compositeKey = `${String(line.transactionDate || '').slice(0, 10)}|${line.direction === 'Thu' ? 'Thu' : 'Chi'}|${Math.round(Number(line.amount || 0))}|${normalizeRefKey(line.reference)}`;
        if (gwComposites.has(compositeKey)) continue;
        const match = activeStatementMatchState.activeByLine.get(`${st.key}|${line.key}`);
        rows.push({
          key: `file:${st.key}:${line.key}`,
          sourceType: 'file',
          sourceLabel: `Tệp: ${st.fileName}`,
          transactionDate: String(line.transactionDate || ''),
          direction: line.direction === 'Thu' ? 'Thu' : 'Chi',
          amount: Number(line.amount || 0),
          balance: line.balance !== undefined && line.balance !== null ? Number(line.balance) : null,
          counterparty: String(line.counterparty || '-'),
          counterpartySub: '',
          description: String(line.description || ''),
          paymentCode: '',
          reference: String(line.reference || line.transactionId || ''),
          postedCashCode: match?.cashTransactionCode || '',
          reconcileStatus: match ? 'matched' : 'unmatched',
          rawStatement: st,
          rawLine: line,
        });
      }
    }

    for (const w of targetStatementAccount?.statementWithdrawals || []) {
      const feeNum = Number(w.fee || 0);
      const totalOut = Number(w.amount || 0);
      const principal = Math.max(0, totalOut - feeNum);
      rows.push({
        key: `transfer:${w.key}`,
        sourceType: 'transfer',
        sourceLabel: 'Chuyển tiền nội bộ',
        transactionDate: String(w.withdrawnAt || ''),
        direction: 'Chi',
        amount: totalOut,
        balance: null,
        counterparty: w.intermediary ? `Qua ${w.intermediary}` : 'Điều chuyển nội bộ',
        counterpartySub: '',
        description: feeNum > 0
          ? `Rút tiền điều chuyển nội bộ (tiền chuyển ${principal.toLocaleString('vi-VN')} ₫ + phí ${feeNum.toLocaleString('vi-VN')} ₫)`
          : 'Rút tiền điều chuyển nội bộ',
        paymentCode: '',
        reference: String(w.sourceReference || ''),
        postedCashCode: '',
        reconcileStatus: 'matched',
      });
    }

    rows.sort((a, b) => String(b.transactionDate || '').localeCompare(String(a.transactionDate || '')));
    // Compute chronological running balance (oldest -> newest) starting from account opening balance
    let running = Number(targetStatementAccount?.balance || 0);
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const r = rows[i];
      if (r.balance !== null && Number.isFinite(r.balance)) {
        running = r.balance;
      } else {
        running += r.direction === 'Thu' ? r.amount : -r.amount;
        r.balance = running;
      }
    }
    return rows;
  }, [isAccountStatement, targetStatementAccount?.balance, targetStatementAccount?.statementWithdrawals, gatewayStatementTxs, statementImports, statementTargetAccountId, activeStatementMatchState]);

  const completedBankTransactions = transactions.filter((item) => item.status === 'Đã hoàn thành');
  const ledgerBalance = completedBankTransactions.reduce((sum, item) => sum + (item.type === 'Thu' ? item.amount : -item.amount), 0);
  const totalBalanceByCurrency = data.reduce((totals, item) => {
    const currency = item.currency || 'VND';
    totals.set(currency, (totals.get(currency) || 0) + (item.currentBalance ?? item.balance));
    return totals;
  }, new Map<string, number>());
  const importedStatementLines = statementImports.reduce((sum, statement) => sum + statement.lines.length, 0);
  const statementSummaries = statementImports.map((statement) => summarizeBankStatementReconciliation(statement, transactions, statementMatchEvents, data, activeStatementMatchState));
  const statementSummaryByKey = new Map(statementImports.map((statement, index) => [statement.key, statementSummaries[index]]));
  const reconciledStatementCount = statementSummaries.filter((summary) => summary.reconciled).length;
  const unmatchedStatementLineCount = statementSummaries.reduce((sum, summary) => sum + summary.unmatchedLineCount, 0);
  const outstandingStatementVoucherCount = statementSummaries.reduce((sum, summary) => sum + summary.outstandingVoucherCount, 0);

  useEffect(() => {
    if (!statementAccountId) setStatementAccountId(data.find((account) => account.status === 'Đang hoạt động')?.key || '');
  }, [data, statementAccountId]);

  const loadBankGatewayConfigForProvider = async (provider: 'manual' | 'sepay' | 'pay2s') => {
    if (provider === 'manual') {
      setBankGatewayConfigMeta(null);
      setBankWebhookAuthMode('hmac');
      return;
    }
    const defaultMode = provider === 'pay2s' ? 'bearer' : 'hmac';
    setBankGatewayConfigMeta(null);
    try {
      const { data: res } = provider === 'pay2s'
        ? await taxHubApi.getPay2SConfig()
        : await taxHubApi.getSePayConfig();
      const cfg = res?.config || {};
      const resolvedMode = (cfg.webhookAuthMode || defaultMode) as 'auto' | 'hmac' | 'apikey' | 'bearer' | 'none';
      const plainSecret = String(cfg.webhookSecret || '');
      const plainToken = provider === 'pay2s'
        ? String(cfg.secretKey || '')
        : String(cfg.bankApiToken || '');
      setBankGatewayConfigMeta(cfg);
      setBankWebhookAuthMode(resolvedMode);
      form.setFieldsValue({
        webhookAuthMode: resolvedMode,
        webhookSecret: plainSecret,
        apiToken: plainToken,
      });
    } catch {
      setBankGatewayConfigMeta(null);
      setBankWebhookAuthMode(defaultMode);
      form.setFieldsValue({ webhookAuthMode: defaultMode, webhookSecret: '', apiToken: '' });
    }
  };

  const handleSaveBankAccount = async (values: any) => {
    const selectedManagerIds: string[] = Array.isArray(values.managerIds)
      ? values.managerIds.map((m: any) => String(m || '').trim()).filter(Boolean)
      : [];
    const managerNamesFromTable = managerAssignments.map((r) => r.employeeName).filter(Boolean);
    const resolvedExtraNames = selectedManagerIds
      .map((id) => hrEmployees.find((emp) => emp.id === id)?.name || '')
      .filter(Boolean);
    const mergedManagerNames = [...new Set([...managerNamesFromTable, ...resolvedExtraNames])];
    const managerText = mergedManagerNames.join(', ');
    const owningUnitVal = String(values.owningUnit || '').trim();
    const intermediaryConfig: IntermediaryConfig = accountCategory === 'intermediary' ? {
      password: String(values.intermediaryPassword || '').trim(),
      partnerId: String(values.intermediaryPartnerId || '').trim(),
      partnerKey: String(values.intermediaryPartnerKey || '').trim(),
      cookie: String(values.intermediaryCookie || '').trim(),
      contact: String(values.intermediaryContact || '').trim(),
      apiUrl: String(values.intermediaryApiUrl || '').trim(),
    } : {};
    const cleanNotes = String(values.notes || '').trim();
    const resolvedProvider: 'manual' | 'sepay' | 'pay2s' = accountCategory === 'bank' ? accountProvider : 'manual';
    try {
      if (editingAccount) {
        await financeBankAccountsApi.update(editingAccount.key, {
          bankName: values.bankName,
          bankCode: values.bankCode || '',
          currency: values.currency || editingAccount.currency || 'VND',
          accountNumber: values.accountNumber,
          accountHolder: values.accountHolder,
          legalEntity: values.legalEntity,
          branch: values.branch || '',
          ledgerAccountCode: values.ledgerAccountCode || '',
          accountCategory,
          manager: managerText,
          owningUnit: owningUnitVal,
          provider: resolvedProvider,
          managers: managerAssignments,
          intermediaryConfig,
          openedAt: values.openedAt || '',
          closedAt: values.closedAt || '',
          notes: cleanNotes,
          status: values.status || editingAccount.status || 'Đang hoạt động',
        });
      } else {
        await financeBankAccountsApi.create({
          ...values,
          accountCategory,
          manager: managerText,
          owningUnit: owningUnitVal,
          provider: resolvedProvider,
          managers: managerAssignments,
          intermediaryConfig,
          notes: cleanNotes,
          balance: 0,
          status: 'Đang hoạt động',
        });
      }
      if (accountCategory === 'bank' && accountProvider === 'sepay') {
        try {
          const authMode = (bankWebhookAuthMode || 'hmac') as string;
          const enteredSecret = String(values.webhookSecret || '').trim();
          const enteredToken = String(values.apiToken || '').trim();
          const configLoaded = bankGatewayConfigMeta !== null;
          const savePayload: Record<string, unknown> = {
            enabled: true,
            bankAccountNumber: values.accountNumber || '',
            webhookAuthMode: authMode,
          };
          if (authMode !== 'none' && (configLoaded || enteredSecret)) {
            savePayload.webhookSecret = enteredSecret;
          }
          if (configLoaded || enteredToken) {
            savePayload.bankApiToken = enteredToken;
          }
          const { data: savedSepay } = await taxHubApi.saveSePayConfig(savePayload);
          const hasApiToken = Boolean(enteredToken || savedSepay?.config?.bankApiTokenConfigured);
          if (hasApiToken) {
            const { data: syncRes } = await taxHubApi.syncSePayBank({ accountNumber: values.accountNumber || '' });
            message.success(`Đã lưu cấu hình Webhook SePay và đồng bộ ${syncRes.fetched} giao dịch từ API (thêm mới ${syncRes.imported}).`);
          } else {
            message.success('Đã lưu tài khoản và cấu hình Webhook SePay.');
          }
        } catch (apiErr: any) {
          const errMsg = apiErr?.response?.data?.message
            || (apiErr?.code === 'ECONNABORTED'
              ? 'Đã lưu tài khoản nhưng đồng bộ SePay quá thời gian chờ. Bạn có thể bấm Đồng bộ từ API trong trang Sao kê để thử lại.'
              : 'Đã lưu tài khoản nhưng chưa đồng bộ được SePay. Kiểm tra lại cấu hình Webhook hoặc API Token.');
          message.warning(errMsg);
        }
      } else if (accountCategory === 'bank' && accountProvider === 'pay2s') {
        try {
          const authMode = (bankWebhookAuthMode || 'bearer') as string;
          const enteredSecret = String(values.webhookSecret || '').trim();
          const enteredToken = String(values.apiToken || '').trim();
          const configLoaded = bankGatewayConfigMeta !== null;
          const savePayload: Record<string, unknown> = {
            enabled: true,
            bankAccounts: values.accountNumber || '',
            webhookAuthMode: authMode,
          };
          if (authMode !== 'none' && (configLoaded || enteredSecret)) {
            savePayload.webhookSecret = enteredSecret;
          }
          if (configLoaded || enteredToken) {
            savePayload.secretKey = enteredToken;
          }
          const { data: savedPay2s } = await taxHubApi.savePay2SConfig(savePayload);
          const hasApiToken = Boolean(enteredToken || savedPay2s?.config?.secretKeyConfigured);
          if (hasApiToken) {
            const { data: syncRes } = await taxHubApi.syncPay2SBank({ bankAccounts: values.accountNumber || '' });
            message.success(`Đã lưu cấu hình Webhook Pay2S và đồng bộ ${syncRes.fetched} giao dịch từ API (thêm mới ${syncRes.imported}).`);
          } else {
            message.success('Đã lưu tài khoản và cấu hình Webhook Pay2S.');
          }
        } catch (apiErr: any) {
          const errMsg = apiErr?.response?.data?.message
            || (apiErr?.code === 'ECONNABORTED'
              ? 'Đã lưu tài khoản nhưng đồng bộ Pay2S quá thời gian chờ. Bạn có thể bấm Đồng bộ từ API trong trang Sao kê để thử lại.'
              : 'Đã lưu tài khoản nhưng chưa đồng bộ được Pay2S. Kiểm tra lại cấu hình Webhook hoặc Secret Key.');
          message.warning(errMsg);
        }
      } else {
        message.success(editingAccount ? `Đã cập nhật tài khoản: ${values.bankName}` : `Đã thêm tài khoản: ${values.bankName}`);
      }
      setModalOpen(false);
      setEditingAccount(null);
      form.resetFields();
      await loadData();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu tài khoản ngân hàng.');
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!deleteTarget || deletingAccount) return;
    setDeletingAccount(true);
    try {
      await financeBankAccountsApi.remove(deleteTarget.key);
      message.success(`Đã xóa tài khoản ngân hàng ${deleteTarget.bankName}.`);
      setDeleteTarget(null);
      await loadData();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể xóa tài khoản ngân hàng đã có phát sinh.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleTransfer = async (values: any) => {
    if (transferPending.current) return;
    const amt = Number(values.amount);
    if (!Number.isSafeInteger(amt) || amt <= 0) {
      message.error('Vui lòng nhập số tiền chuyển hợp lệ.');
      return;
    }
    if (values.fromAccount === values.toAccount) {
      message.error('Tài khoản nguồn và tài khoản đích không được trùng nhau.');
      return;
    }
    transferPending.current = true;
    setTransferring(true);
    try {
      transferRequestId.current ||= crypto.randomUUID();
      await financeTransfersApi.create({
        requestId: transferRequestId.current,
        sourceAccountId: values.fromAccount,
        destinationAccountId: values.toAccount,
        amount: amt,
        transferDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
        purpose: values.note,
        transferMethod: 'Ghi sổ nội bộ',
      });
      message.success(`Đã ghi sổ điều chuyển nội bộ ${(Number(amt) || 0).toLocaleString('vi-VN')} ₫.`);
      setTransferModalOpen(false);
      transferForm.resetFields();
      await loadData();
      emitLocalDomainInvalidation(['bank', 'cash', 'overviews']);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thực hiện chuyển tiền nội bộ.');
    } finally {
      transferPending.current = false;
      setTransferring(false);
    }
  };

  const runStatementDryRunCheck = async (
    accountId: string,
    lines: ImportedBankStatementLine[],
    openingBal?: number,
    closingBal?: number,
  ) => {
    if (!accountId || !lines.length) {
      setStatementSyncCheck(null);
      return;
    }
    setStatementSyncChecking(true);
    try {
      const { data: checkRes } = await taxHubApi.importBankStatement({
        bankAccountId: accountId,
        openingBalance: openingBal,
        closingBalance: closingBal,
        dryRun: true,
        autoPostToCash: false,
        lines,
      });
      setStatementSyncCheck({
        newBankCount: checkRes.newBankCount ?? 0,
        skippedAlreadySyncedCount: checkRes.skippedAlreadySyncedCount ?? 0,
        alreadyInCashCount: checkRes.alreadyInCashCount ?? 0,
        estimatedNewBalance: checkRes.estimatedNewBalance,
        lineStatuses: checkRes.lineStatuses || {},
      });
      setStatementPreview((preview) => {
        if (!preview) return preview;
        return {
          ...preview,
          lines: preview.lines.map((line) => {
            const st = checkRes.lineStatuses?.[line.key];
            return {
              ...line,
              duplicate: Boolean(line.duplicate || st?.alreadySynced || st?.alreadyPostedCash),
            };
          }),
        };
      });
    } catch (err: any) {
      setStatementSyncCheck(null);
      message.warning(err?.response?.data?.message || 'Chưa đối chiếu được giao dịch đã đồng bộ trên máy chủ.');
    } finally {
      setStatementSyncChecking(false);
    }
  };

  const handleStatementFiles = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    try {
      const parsed = await parseBankStatementFileWithErrors(file);
      const effectiveAccountId = statementAccountId || data.find((account) => account.status === 'Đang hoạt động')?.key || '';
      if (!statementAccountId && effectiveAccountId) setStatementAccountId(effectiveAccountId);
      const lines = markStatementDuplicates(parsed.lines, effectiveAccountId, statementImports);
      setStatementPreview({ fileName: file.name, fileHash: parsed.fileHash, lines, errorRows: parsed.errorRows });
      setStatementCurrency('VND');
      setStatementOpeningBalance(parsed.openingBalance !== undefined ? String(parsed.openingBalance) : '');
      setStatementClosingBalance(parsed.closingBalance !== undefined ? String(parsed.closingBalance) : '');
      if (parsed.errorRows.length > 0) {
        message.warning(`Phát hiện ${parsed.errorRows.length} dòng sao kê bị lỗi định dạng. Bạn có thể sửa tại chỗ hoặc bỏ qua dòng lỗi.`);
      }
      if (lines.length > 0) {
        await runStatementDryRunCheck(effectiveAccountId, lines, parsed.openingBalance, parsed.closingBalance);
      }
    } catch (error: any) {
      message.error(error?.message || 'Không thể đọc tệp sao kê.');
    }
  };

  const revalidateInlineErrorRows = async () => {
    if (!statementPreview || !statementPreview.errorRows?.length) return;
    const promoted: ImportedBankStatementLine[] = [];
    const remaining: StatementImportErrorRow[] = [];
    for (const row of statementPreview.errorRows) {
      const cleanDate = String(row.transactionDate || '').trim();
      const amt = Math.round(Number(String(row.amount || '').replace(/[^\d.-]/g, '')));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
        remaining.push({ ...row, error: 'Ngày phải có dạng YYYY-MM-DD.' });
        continue;
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        remaining.push({ ...row, error: 'Số tiền phải lớn hơn 0.' });
        continue;
      }
      promoted.push({
        key: `line-fixed-${row.rowNumber}`,
        rowNumber: row.rowNumber,
        transactionDate: cleanDate,
        valueDate: '',
        direction: row.direction === 'Chi' ? 'Chi' : 'Thu',
        amount: amt,
        description: String(row.description || '').trim(),
        counterparty: String(row.counterparty || '').trim(),
        counterpartyAccount: '',
        reference: String(row.reference || '').trim(),
        transactionId: '',
        currency: statementCurrency || 'VND',
        duplicate: false,
      });
    }
    const mergedLines = markStatementDuplicates([...statementPreview.lines, ...promoted], statementAccountId, statementImports);
    setStatementPreview({ ...statementPreview, lines: mergedLines, errorRows: remaining });
    if (promoted.length > 0) {
      message.success(`Đã sửa hợp lệ ${promoted.length} dòng và đưa vào danh sách đồng bộ.`);
      const openNum = statementOpeningBalance.trim() === '' ? undefined : Number(statementOpeningBalance);
      const closeNum = statementClosingBalance.trim() === '' ? undefined : Number(statementClosingBalance);
      await runStatementDryRunCheck(statementAccountId, mergedLines, openNum, closeNum);
    } else {
      message.warning('Các dòng lỗi vẫn chưa hợp lệ, vui lòng kiểm tra lại ngày và số tiền.');
    }
  };

  const saveStatement = async () => {
    if (!statementPreview || !statementAccountId) {
      message.error('Chọn tài khoản ngân hàng trước khi nhập sao kê.');
      return;
    }
    const openingBalance = statementOpeningBalance.trim() === '' ? undefined : Number(statementOpeningBalance);
    const closingBalance = statementClosingBalance.trim() === '' ? undefined : Number(statementClosingBalance);
    if ([openingBalance, closingBalance].some((value) => value !== undefined && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER / 100 || (statementCurrency === 'VND' && !Number.isSafeInteger(value))))) {
      message.error('Số dư đầu kỳ hoặc cuối kỳ không hợp lệ.');
      return;
    }
    setSavingStatement(true);
    const key = `statement-${statementAccountId}-${statementPreview.fileHash}`;
    try {
      const { data: importRes } = await taxHubApi.importBankStatement({
        bankAccountId: statementAccountId,
        fileName: statementPreview.fileName,
        fileHash: statementPreview.fileHash,
        currency: statementCurrency,
        openingBalance,
        closingBalance,
        autoPostToCash: false,
        dryRun: false,
        lines: statementPreview.lines,
      });

      const alreadyRecordedFile = statementImports.some((st) => st.key === key || (st.bankAccountId === statementAccountId && st.fileHash === statementPreview.fileHash));
      if (!alreadyRecordedFile) {
        try {
          await financeBankStatementsApi.create({
            key,
            bankAccountId: statementAccountId,
            fileHash: statementPreview.fileHash,
            fileName: statementPreview.fileName,
            currency: statementCurrency,
            openingBalance,
            closingBalance,
            lines: statementPreview.lines.map((line) => ({ ...line, currency: statementCurrency })),
            importedAt: new Date().toISOString(),
            importedBy: '',
            status: 'Đã nhập - chưa đối soát',
          });
        } catch (stmtErr: any) {
          if (stmtErr?.response?.status !== 409) throw stmtErr;
        }
      }

      const balText = typeof importRes.reconciledBankBalance === 'number'
        ? ` Số dư hiện tại: ${(Number(importRes.reconciledBankBalance) || 0).toLocaleString('vi-VN')} ₫.`
        : '';
      message.success(
        `Đã đồng bộ ${Number(importRes.insertedBankCount || 0).toLocaleString('vi-VN')} giao dịch mới vào sao kê ngân hàng, bỏ qua ${Number(importRes.skippedAlreadySyncedCount || 0).toLocaleString('vi-VN')} giao dịch đã đồng bộ trước đó. Không tự tạo phiếu Thu chi hoặc bút toán Sổ Cái.${balText}`
      );
      setStatementPreview(null);
      setStatementSyncCheck(null);
      await loadData();
      const targetAcc = targetStatementAccount || data.find((a) => a.key === statementAccountId);
      if (targetAcc?.key) await loadAccountGatewayTxs(targetAcc.key, targetAcc.accountNumber);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không thể lưu sao kê.');
    } finally {
      setSavingStatement(false);
    }
  };

  const exportStatement = (statement: FinanceBankStatement) => downloadFile(
    `sao_ke_${statement.fileName.replace(/[^a-z0-9._-]/gi, '_')}.xlsx`,
    generateValidXlsxBlob([
      ['Ngày giao dịch', 'Ngày giá trị', 'Loại', 'Số tiền', 'Tiền tệ', 'Số dư sau giao dịch', 'Nội dung', 'Đối tác', 'Tài khoản đối tác', 'Mã tham chiếu', 'Mã giao dịch', 'Trùng giao dịch'],
      ...statement.lines.map((line) => [line.transactionDate, line.valueDate, line.direction, line.amount, line.currency, line.balance ?? '', line.description, line.counterparty, line.counterpartyAccount, line.reference, line.transactionId, line.duplicate ? 'Có' : 'Không']),
    ]),
  );

  const saveMatchEvent = async (event: Omit<FinanceBankStatementMatchEvent, 'key' | 'createdAt' | 'createdBy' | 'eventSequence'>) => {
    await financeBankStatementMatchesApi.create({
      ...event,
      key: `bank-match-${crypto.randomUUID()}`,
      eventSequence: 0,
      createdAt: '',
      createdBy: '',
    });
    await loadData();
  };

  const matchStatementLine = async (statement: FinanceBankStatement, line: ImportedBankStatementLine) => {
    const cashTransactionId = selectedVoucherByLine[`${statement.key}|${line.key}`];
    const transaction = transactions.find((item) => item.key === cashTransactionId);
    if (!transaction) {
      message.error('Chọn phiếu thu chi đã ghi sổ để ghép.');
      return;
    }
    try {
      await saveMatchEvent({
        action: 'match', statementKey: statement.key, bankAccountId: statement.bankAccountId, lineKey: line.key,
        cashTransactionId: transaction.key, cashTransactionCode: transaction.code,
      });
      setSelectedVoucherByLine((current) => ({ ...current, [`${statement.key}|${line.key}`]: '' }));
      message.success(`Đã ghép giao dịch với phiếu ${transaction.code}.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể ghép giao dịch sao kê.');
    }
  };

  const unmatchStatementLine = async (statement: FinanceBankStatement, line: ImportedBankStatementLine, match: BankStatementMatchEvent) => {
    try {
      await saveMatchEvent({
        action: 'unmatch', statementKey: statement.key, bankAccountId: statement.bankAccountId, lineKey: line.key,
        reversesMatchKey: match.key, reason: 'Bỏ ghép theo thao tác của quản trị viên.',
      });
      message.success('Đã bỏ ghép; lịch sử thao tác vẫn được lưu.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể bỏ ghép giao dịch.');
    }
  };

  const classifyStatementLine = async (statement: FinanceBankStatement, line: ImportedBankStatementLine, classification: BankStatementClassification) => {
    try {
      await saveMatchEvent({
        action: 'classify', statementKey: statement.key, bankAccountId: statement.bankAccountId, lineKey: line.key, classification,
      });
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu phân loại giao dịch.');
    }
  };

  // Ghi sổ theo sao kê: dòng chưa có phiếu thì lập phiếu ngân hàng theo số liệu ngân hàng và tự ghép.
  const openPostLine = async (statement: FinanceBankStatement, line: ImportedBankStatementLine) => {
    const classification = activeStatementMatchState.classifications.get(`${statement.key}|${line.key}`);
    let chart = chartAccounts;
    let regime = accountingRegime;
    try {
      if (!chart.length) {
        const [{ data: company }, accounts] = await Promise.all([systemApi.getCompanyProfile(), dataService.refreshGenericData('finance_chart_of_accounts')]);
        regime = String(company.profile.accountingRegime || '');
        chart = accounts as any[];
        setAccountingRegime(regime);
        setChartAccounts(chart);
      }
    } catch {
      message.error('Không tải được danh mục tài khoản.');
      return;
    }
    postForm.resetFields();
    postForm.setFieldsValue({ classification, counterAccount: statementCounterAccounts(chart, regime, classification, line.direction).suggested || undefined });
    setPostingClassification(classification);
    setPostingLine({ statement, line });
  };

  const submitPostLine = async (values: any) => {
    if (!postingLine || postingSaving) return;
    setPostingSaving(true);
    try {
      const { data: result } = await financeBankStatementMatchesApi.postLine(postingLine.statement.key, postingLine.line.key, {
        classification: values.classification, counterAccount: values.counterAccount, note: values.note || '',
      });
      message.success(`Đã lập ${result.transaction.type === 'Thu' ? 'phiếu thu' : 'phiếu chi'} ${result.transaction.code}, ghi sổ cái và ghép với dòng sao kê.`);
      setPostingLine(null);
      await loadData();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể ghi sổ theo sao kê.');
    } finally {
      setPostingSaving(false);
    }
  };

  const exportReconciliationReport = (statement: FinanceBankStatement) => {
    const { activeByLine, classifications } = activeStatementMatchState;
    const summary = summarizeBankStatementReconciliation(statement, transactions, statementMatchEvents, data, activeStatementMatchState);
    const lines = statement.lines;
    const firstDate = summary.firstDate;
    const lastDate = summary.lastDate;
    const matchedLines = lines.filter((line) => !line.duplicate && activeByLine.has(`${statement.key}|${line.key}`));
    const duplicateLines = lines.filter((line) => line.duplicate);
    const unmatchedLines = lines.filter((line) => !line.duplicate && !activeByLine.has(`${statement.key}|${line.key}`));
    const matchedAmount = matchedLines.reduce((sum, line) => sum + line.amount, 0);
    const unmatchedIncomingAmount = unmatchedLines.filter((line) => line.direction === 'Thu').reduce((sum, line) => sum + line.amount, 0);
    const unmatchedOutgoingAmount = unmatchedLines.filter((line) => line.direction === 'Chi').reduce((sum, line) => sum + line.amount, 0);
    const balanceDifference = summary.balanceDifference ?? '';
    const account = data.find((item) => item.key === statement.bankAccountId);
    downloadFile(
      `bao_cao_doi_soat_${statement.fileName.replace(/[^a-z0-9._-]/gi, '_')}.xlsx`,
      generateValidXlsxBlob([
        ['BÁO CÁO ĐỐI SOÁT SAO KÊ'],
        ['Tệp sao kê', statement.fileName],
        ['Tài khoản', account ? `${account.bankName} - ${account.accountNumber}` : statement.bankAccountId],
        ['Ngày đầu kỳ giao dịch', firstDate],
        ['Ngày cuối kỳ giao dịch', lastDate],
        ['Số dư đầu kỳ', statement.openingBalance ?? ''],
        ['Số dư cuối kỳ', statement.closingBalance ?? ''],
        ['Chênh lệch kiểm tra số dư đầu + phát sinh − cuối kỳ', balanceDifference],
        ['Trạng thái đối soát', summary.status],
        ['Số dòng đã ghép', matchedLines.length],
        ['Số dòng chưa ghép', unmatchedLines.length],
        ['Số dòng trùng', duplicateLines.length],
        ['Số phiếu đã ghi sổ chưa tìm thấy trong sao kê theo khoảng ngày', summary.outstandingVoucherCount],
        ['Tổng giá trị các dòng đã ghép', matchedAmount],
        ['Tiền vào chưa ghép', unmatchedIncomingAmount],
        ['Tiền ra chưa ghép', unmatchedOutgoingAmount],
        ['Tổng giá trị phiếu đã ghi sổ ngoài sao kê trong khoảng ngày', summary.outstandingVoucherAmount],
        [],
        ['Ngày giao dịch', 'Ngày giá trị', 'Loại', 'Số tiền', 'Tiền tệ', 'Số dư sau giao dịch', 'Nội dung', 'Mã tham chiếu', 'Phân loại', 'Trạng thái ghép', 'Mã phiếu thu chi', 'Người ghép', 'Ngày ghép'],
        ...lines.map((line) => {
          const match = activeByLine.get(`${statement.key}|${line.key}`);
          return [line.transactionDate, line.valueDate, line.direction, line.amount, line.currency, line.balance ?? '', line.description,
            line.reference, classifications.get(`${statement.key}|${line.key}`) || '', line.duplicate ? 'Dòng trùng' : match ? 'Đã ghép' : 'Chưa ghép',
            match?.cashTransactionCode || '', match?.createdBy || '', match?.createdAt || ''];
        }),
      ]),
    );
  };

  const columns = [
    {
      title: 'Ngân hàng',
      dataIndex: 'bankName',
      key: 'bankName',
      render: (name: string) => (
        <span style={{ color: 'var(--text-primary, #0F172A)', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {getBankLogoUrl(name) ? <BankLogoBadge name={name} /> : <BankOutlined style={{ color: '#009688' }} />}
          <span>{name}</span>
        </span>
      ),
    },
    {
      title: 'Số tài khoản',
      dataIndex: 'accountNumber',
      key: 'accountNumber',
      render: (acc: string) => <span style={{ color: '#009688', fontSize: 13.5 }}>{acc}</span>,
    },
    {
      title: 'Chủ tài khoản',
      dataIndex: 'accountHolder',
      key: 'accountHolder',
      render: (holder: string) => <span style={{ color: 'var(--text-secondary, #475569)', fontSize: 12.5 }}>{holder}</span>,
    },
    {
      title: 'Pháp nhân',
      dataIndex: 'legalEntity',
      key: 'legalEntity',
    },
    {
      title: 'Tiền tệ',
      dataIndex: 'currency',
      key: 'currency',
      render: (currency: string) => currency || 'VND',
    },
    {
      title: 'Chi nhánh mở',
      dataIndex: 'branch',
      key: 'branch',
      render: (b: string) => <span style={{ color: 'var(--text-muted, #64748B)' }}>{b}</span>,
    },
    {
      title: 'Số dư khả dụng',
      dataIndex: 'balance',
      key: 'balance',
      render: (val: number, record: FinanceBankAccount) => (
        <div>
          <span style={{ fontSize: 14.5, color: '#2E7D32' }}>
            {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: record.currency || 'VND' }).format(record.currentBalance ?? val)}
          </span>
          {Number(record.pendingWithdrawalCount || 0) > 0 && (
            <div style={{ fontSize: 12, color: '#B45309', marginTop: 2 }}>
              Chờ xác nhận rút nguồn: {record.pendingWithdrawalCount} lệnh ({(Number(record.pendingWithdrawalAmount) || 0).toLocaleString('vi-VN')} ₫)
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => (
        <Tag color={/ngừng|khóa/i.test(String(status || '')) ? 'default' : 'success'}>
          {status}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 265,
      render: (_: unknown, record: FinanceBankAccount) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap', whiteSpace: 'nowrap', alignItems: 'center' }}>
          <Button
            icon={<FileTextOutlined />}
            onClick={() => navigate(`/admin/finance/cash/bank/accounts/${encodeURIComponent(record.key)}/statement`)}
          >
            Sao kê
          </Button>
          <Button
            onClick={() => {
              setEditingAccount(record);
              const isRecIntermediary =
                String(record.bankCode || '').trim().toUpperCase().startsWith('TG')
                || String(record.ledgerAccountCode || '').replace(/^TK\s*/i, '').trim().startsWith('1388')
                || Boolean(record.intermediaryConfig && Object.keys(record.intermediaryConfig).length > 0)
                || /thesieure|gachthe|momo|zalopay|vnpay|viettel\s*money|shopeepay|payoo|onepay|9pay|baokim|nganluong|trung gian/i.test(String(record.bankName || ''));
              setAccountCategory(isRecIntermediary ? 'intermediary' : 'bank');
              setAccountModalStep(2);
              setStep1BankName(String(record.bankName || ''));
              const nextProvider = record.provider || 'manual';
              setAccountProvider(nextProvider);
              void loadBankGatewayConfigForProvider(nextProvider);
              const existingManagers = String(record.manager || '').split(',').map((s) => s.trim()).filter(Boolean);
              const storedManagers = Array.isArray(record.managers) ? record.managers : [];
              const storedIntermediary = record.intermediaryConfig || {};
              const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
              const resolveUniqueEmpByName = (name: string) => {
                const matches = hrEmployees.filter((emp) => emp.name.toLowerCase() === name.toLowerCase());
                return matches.length === 1 ? matches[0] : undefined;
              };
              const hydratedStored: BankManagerAssignment[] = storedManagers.map((item) => {
                const matchedById = item.employeeId ? hrEmployees.find((emp) => emp.id === item.employeeId) : undefined;
                const matchedUnique = matchedById || (item.employeeName ? resolveUniqueEmpByName(item.employeeName) : undefined);
                return {
                  ...item,
                  employeeId: item.employeeId || matchedUnique?.id || '',
                  employeeCode: item.employeeCode || matchedUnique?.employeeCode || '',
                  employeeName: item.employeeName || matchedUnique?.name || '',
                };
              });
              const storedNamesSet = new Set(hydratedStored.map((m) => m.employeeName).filter(Boolean));
              const extraLegacy: BankManagerAssignment[] = existingManagers
                .filter((n) => !storedNamesSet.has(n))
                .map((n) => {
                  const matchedUnique = resolveUniqueEmpByName(n);
                  return {
                    key: crypto.randomUUID(),
                    employeeId: matchedUnique?.id || '',
                    employeeCode: matchedUnique?.employeeCode || '',
                    employeeName: n,
                    role: 'Theo dõi & Đối soát',
                    managedFrom: todayStr,
                    effectiveTo: '',
                    scopes: ['Xem sao kê'],
                    limitAmount: '',
                  };
                });
              const syncedAssignments = [...hydratedStored, ...extraLegacy];
              const syncedManagerIds = [...new Set(syncedAssignments.map((m) => String(m.employeeId || '').trim()).filter(Boolean))];
              setManagerAssignments(syncedAssignments);
              form.setFieldsValue({
                ...record,
                notes: record.notes || '',
                owningUnit: record.owningUnit || undefined,
                managerIds: syncedManagerIds,
                intermediaryPassword: storedIntermediary.password || '',
                intermediaryPartnerId: storedIntermediary.partnerId || '',
                intermediaryPartnerKey: storedIntermediary.partnerKey || '',
                intermediaryCookie: storedIntermediary.cookie || '',
                intermediaryContact: storedIntermediary.contact || '',
                intermediaryApiUrl: storedIntermediary.apiUrl || '',
              });
              setModalOpen(true);
            }}
          >
            Sửa
          </Button>
          <Button danger onClick={() => setDeleteTarget(record)}>Xóa</Button>
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="bank" /></div>
      <FileUploadDialog open={statementPickerOpen} onClose={() => setStatementPickerOpen(false)} onSelect={(files) => { setStatementPickerOpen(false); void handleStatementFiles(files); }} title="Chọn sao kê ngân hàng" accept=".xlsx,.xls,.csv" confirmText="Xem trước sao kê" multiple={false} />
      <Modal
        title="Xem trước sao kê ngân hàng"
        open={Boolean(statementPreview)}
        loading={statementSyncChecking}
        confirmLoading={savingStatement}
        onCancel={() => { setStatementPreview(null); setStatementSyncCheck(null); }}
        footer={null}
        width={1180}
        style={{ top: 50, maxWidth: '96vw' }}
      >
        {statementPreview && (() => {
          const selectedAccForPreview = data.find((a) => a.key === statementAccountId) || null;
          const hasExplicitOpening = statementOpeningBalance.trim() !== '' && Number.isFinite(Number(statementOpeningBalance));
          const openingBase = hasExplicitOpening
            ? Math.round(Number(statementOpeningBalance))
            : Math.round(Number(selectedAccForPreview?.balance || 0));

          // Compute exact chronological running balance for every preview line when file has no explicit balance column
          const chronIndexed = statementPreview.lines.map((line, idx) => ({
            line,
            idx,
            sortKey: line.transactionDateTime || `${line.transactionDate} 00:00:00`,
          }));
          const chronSorted = [...chronIndexed].sort((a, b) => a.sortKey.localeCompare(b.sortKey) || b.idx - a.idx);
          const clientComputedBalByKey = new Map<string, number>();
          let clientRunning = openingBase;
          for (const item of chronSorted) {
            const st = statementSyncCheck?.lineStatuses?.[item.line.key];
            if (item.line.balance !== undefined && item.line.balance !== null && Number.isFinite(item.line.balance)) {
              clientRunning = Math.round(item.line.balance);
            } else if (!hasExplicitOpening && st?.projectedBalance !== undefined && st?.projectedBalance !== null && Number.isFinite(Number(st.projectedBalance))) {
              clientRunning = Math.round(Number(st.projectedBalance));
            } else if (st?.status !== 'duplicate_in_file') {
              clientRunning += item.line.direction === 'Thu' ? Math.round(Number(item.line.amount || 0)) : -Math.round(Number(item.line.amount || 0));
            }
            clientComputedBalByKey.set(item.line.key, clientRunning);
          }

          const previewRowsWithBalance = statementPreview.lines.map((line, index) => {
            const st = statementSyncCheck?.lineStatuses?.[line.key];
            const resolvedBal = line.balance !== undefined && line.balance !== null
              ? line.balance
              : (!hasExplicitOpening && st?.projectedBalance !== undefined && st?.projectedBalance !== null
                  ? Number(st.projectedBalance)
                  : (clientComputedBalByKey.get(line.key) ?? null));
            return {
              ...line,
              computedBalance: resolvedBal,
              rowKeyId: line.key || `${index}`,
            };
          });

          const estimatedFinalBalance = hasExplicitOpening
            ? clientRunning
            : (statementSyncCheck?.estimatedNewBalance !== undefined ? statementSyncCheck.estimatedNewBalance : clientRunning);

          return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Alert
              type="info"
              showIcon
              message={
                statementSyncChecking
                  ? 'Đang đối chiếu với giao dịch ngân hàng và Sổ Thu chi hiện có để tự động bỏ qua dòng đã ghi...'
                  : statementSyncCheck
                    ? `Phát hiện ${(Number(statementSyncCheck.newBankCount) || 0).toLocaleString('vi-VN')} giao dịch mới sẽ được đồng bộ vào sao kê ngân hàng và tự động bỏ qua ${(Number(statementSyncCheck.skippedAlreadySyncedCount) || 0).toLocaleString('vi-VN')} giao dịch đã có trước đó. Nhập sao kê không tự tạo phiếu Thu chi hay bút toán Sổ Cái.`
                    : 'Nhập sao kê chỉ đồng bộ giao dịch ngân hàng (tự bỏ qua dòng đã có), không tự tạo phiếu Thu chi hoặc bút toán Sổ Cái.'
              }
            />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              <div>
                <div style={{ marginBottom: 6 }}>Tài khoản ngân hàng</div>
                <Select
                  value={statementAccountId || undefined}
                  onChange={(accountId) => {
                    setStatementAccountId(accountId);
                    const nextLines = markStatementDuplicates(statementPreview.lines, accountId, statementImports);
                    setStatementPreview((preview) => preview ? { ...preview, lines: nextLines } : preview);
                    const openNum = statementOpeningBalance.trim() === '' ? undefined : Number(statementOpeningBalance);
                    const closeNum = statementClosingBalance.trim() === '' ? undefined : Number(statementClosingBalance);
                    void runStatementDryRunCheck(accountId, nextLines, openNum, closeNum);
                  }}
                  placeholder="Chọn tài khoản"
                  options={data.filter((account) => account.status === 'Đang hoạt động').map((account) => ({
                    label: <BankOptionLabel name={account.bankName} extra={`- ${account.accountNumber}`} />,
                    value: account.key,
                  }))}
                  style={{ width: '100%' }}
                />
              </div>
              <div>
                <div style={{ marginBottom: 6 }}>Tiền tệ</div>
                <Select value={statementCurrency} onChange={setStatementCurrency} style={{ width: '100%' }} options={['VND', 'USD', 'EUR', 'JPY', 'CNY'].map((currency) => ({ label: currency, value: currency }))} />
              </div>
              <div>
                <div style={{ marginBottom: 6 }}>Số dư đầu kỳ</div>
                <Input
                  type="number"
                  value={statementOpeningBalance}
                  onChange={(event) => setStatementOpeningBalance(event.target.value)}
                  placeholder={`${(Number(openingBase) || 0).toLocaleString('vi-VN')} ₫`}
                />
              </div>
              <div>
                <div style={{ marginBottom: 6 }}>Số dư cuối kỳ</div>
                <Input
                  type="number"
                  value={statementClosingBalance}
                  onChange={(event) => setStatementClosingBalance(event.target.value)}
                  placeholder={`${(Number(estimatedFinalBalance) || 0).toLocaleString('vi-VN')} ₫`}
                />
              </div>
            </div>
            <div style={{ color: 'var(--text-muted, #64748B)' }}>
              Tệp: {statementPreview.fileName} - {(Number(statementPreview.lines.length) || 0).toLocaleString('vi-VN')} giao dịch
              {statementSyncCheck
                ? ` - ${(Number(statementSyncCheck.skippedAlreadySyncedCount) || 0).toLocaleString('vi-VN')} dòng trùng / đã đồng bộ - ${(Number(statementSyncCheck.newBankCount) || 0).toLocaleString('vi-VN')} dòng mới`
                : ` - ${(Number(statementPreview.lines.filter((line) => line.duplicate).length) || 0).toLocaleString('vi-VN')} dòng trùng`}
              {` - Số dư dự kiến sau đồng bộ: ${(Number(estimatedFinalBalance) || 0).toLocaleString('vi-VN')} ₫`}
            </div>
            <div className="transparent-table-card">
              <KTable
                dataSource={previewRowsWithBalance}
                rowKey="rowKeyId"
                pagination={{ pageSize: 10, showSizeChanger: true }}
                disableCache
                scroll={{ x: 1200 }}
                columns={[
                  { title: 'Ngày giao dịch', dataIndex: 'transactionDateTime', key: 'transactionDate', render: (_: unknown, record: ImportedBankStatementLine) => record.transactionDateTime || record.transactionDate },
                  { title: 'Loại', dataIndex: 'direction', key: 'direction', render: (value: string) => value === 'Thu' ? 'Tiền vào' : 'Tiền ra' },
                  {
                    title: 'Số tiền',
                    dataIndex: 'amount',
                    key: 'amount',
                    align: 'right' as const,
                    render: (value: number, record: ImportedBankStatementLine) => (
                      <span style={{ color: record.direction === 'Thu' ? '#16A34A' : '#DC2626', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {record.direction === 'Thu' ? '+' : '-'}{Number(value || 0).toLocaleString('vi-VN')} ₫
                      </span>
                    ),
                  },
                  {
                    title: 'Số dư',
                    dataIndex: 'computedBalance',
                    key: 'balance',
                    align: 'right' as const,
                    render: (value?: number | null) => (
                      <span style={{ color: 'var(--text-primary, #0F172A)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {value == null ? '-' : `${Number(value).toLocaleString('vi-VN')} ₫`}
                      </span>
                    ),
                  },
                  { title: 'Nội dung', dataIndex: 'description', key: 'description' },
                  { title: 'Đối tác', dataIndex: 'counterparty', key: 'counterparty' },
                  { title: 'Mã tham chiếu', dataIndex: 'reference', key: 'reference' },
                  {
                    title: 'Trạng thái đồng bộ',
                    dataIndex: 'duplicate',
                    key: 'duplicate',
                    render: (value: boolean, record: ImportedBankStatementLine) => {
                      const st = statementSyncCheck?.lineStatuses?.[record.key];
                      if (st?.status === 'already_synced' || (st?.alreadySynced && st?.alreadyPostedCash)) {
                        return <Tag color="warning">Đã đồng bộ - bỏ qua</Tag>;
                      }
                      if (st?.status === 'duplicate_in_file') {
                        return <Tag color="default">Trùng trong tệp</Tag>;
                      }
                      if (st?.status === 'new_bank_cash_exists') {
                        return <Tag color="processing">Mới ở NH - đã có Thu chi</Tag>;
                      }
                      if (st?.status === 'new') {
                        return <Tag color="success">Mới - sẽ đồng bộ</Tag>;
                      }
                      return <Tag color={value ? 'warning' : 'default'}>{value ? 'Đã đồng bộ / Trùng' : 'Mới'}</Tag>;
                    },
                  },
                ]}
              />
            </div>
            {(statementPreview.errorRows?.length || 0) > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <Alert
                  type="warning"
                  showIcon
                  message={`Có ${statementPreview.errorRows!.length} dòng lỗi cần sửa trước khi nhập`}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                  <Button onClick={() => setStatementPreview((prev) => (prev ? { ...prev, errorRows: [] } : prev))}>
                    Bỏ các dòng lỗi, chỉ nhập phần hợp lệ
                  </Button>
                  <Button type="primary" onClick={() => void revalidateInlineErrorRows()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                    Kiểm lại các dòng đã sửa
                  </Button>
                </div>
                <KTable
                  rowKey="key"
                  dataSource={statementPreview.errorRows || []}
                  pagination={{ pageSize: 5, showSizeChanger: true }}
                  disableCache
                  columns={[
                    { title: 'Dòng', dataIndex: 'rowNumber', key: 'rowNumber', width: 70 },
                    { title: 'Lỗi phát hiện', dataIndex: 'error', key: 'error', width: 200, render: (v: string) => <Tag color="error">{v}</Tag> },
                    {
                      title: 'Ngày giao dịch',
                      key: 'transactionDate',
                      width: 155,
                      render: (_: any, row: StatementImportErrorRow) => (
                        <Input
                          type="date"
                          value={row.transactionDate}
                          onChange={(e) => setStatementPreview((prev) => (prev ? {
                            ...prev,
                            errorRows: (prev.errorRows || []).map((r) => (r.key === row.key ? { ...r, transactionDate: e.target.value } : r)),
                          } : prev))}
                        />
                      ),
                    },
                    {
                      title: 'Loại',
                      key: 'direction',
                      width: 115,
                      render: (_: any, row: StatementImportErrorRow) => (
                        <Select
                          value={row.direction}
                          options={[{ value: 'Thu', label: 'Tiền vào' }, { value: 'Chi', label: 'Tiền ra' }]}
                          onChange={(val) => setStatementPreview((prev) => (prev ? {
                            ...prev,
                            errorRows: (prev.errorRows || []).map((r) => (r.key === row.key ? { ...r, direction: val } : r)),
                          } : prev))}
                          style={{ width: '100%' }}
                        />
                      ),
                    },
                    {
                      title: 'Số tiền',
                      key: 'amount',
                      width: 145,
                      render: (_: any, row: StatementImportErrorRow) => (
                        <Input
                          type="number"
                          min={0}
                          value={row.amount}
                          onChange={(e) => setStatementPreview((prev) => (prev ? {
                            ...prev,
                            errorRows: (prev.errorRows || []).map((r) => (r.key === row.key ? { ...r, amount: e.target.value } : r)),
                          } : prev))}
                        />
                      ),
                    },
                    {
                      title: 'Nội dung',
                      key: 'description',
                      render: (_: any, row: StatementImportErrorRow) => (
                        <Input
                          value={row.description}
                          onChange={(e) => setStatementPreview((prev) => (prev ? {
                            ...prev,
                            errorRows: (prev.errorRows || []).map((r) => (r.key === row.key ? { ...r, description: e.target.value } : r)),
                          } : prev))}
                        />
                      ),
                    },
                  ]}
                />
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => { setStatementPreview(null); setStatementSyncCheck(null); }}>Hủy</Button>
              <Button type="primary" loading={savingStatement} disabled={statementPreview.lines.length === 0} onClick={() => void saveStatement()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                {(statementPreview.errorRows?.length || 0) > 0 ? `Bỏ dòng lỗi, lưu ${statementPreview.lines.length} dòng hợp lệ` : 'Đồng bộ và Lưu sao kê'}
              </Button>
            </div>
          </div>
          );
        })()}
      </Modal>
      <Modal
        title="Đối soát sao kê ngân hàng"
        open={Boolean(reconciliationStatement)}
        onCancel={() => setReconciliationStatement(null)}
        footer={null}
        width={1180}
        style={{ top: 50, maxWidth: '96vw' }}
      >
        {reconciliationStatement && (() => {
          const statement = reconciliationStatement;
          const { classifications } = activeStatementMatchState;
          const summary = summarizeBankStatementReconciliation(statement, transactions, statementMatchEvents, data, activeStatementMatchState);
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, color: 'var(--text-secondary, #475569)' }}>
                <span>Tệp: {statement.fileName}</span>
                <Tag color={summary.reconciled ? 'success' : summary.status.includes('Lệch') ? 'error' : 'warning'}>{summary.status}</Tag>
                <span>Đã ghép: {summary.matchedLineCount}</span>
                <span>Chưa ghép: {summary.unmatchedLineCount}</span>
                {summary.classifiedUnmatchedCount > 0 && <span>Đã phân loại nhưng chưa ghép: {summary.classifiedUnmatchedCount}</span>}
                <span>Dòng trùng: {summary.duplicateLineCount}</span>
                <span>Phiếu đã ghi sổ ngoài sao kê trong khoảng ngày: {summary.outstandingVoucherCount}</span>
                {summary.balanceDifference !== null && <span>Kiểm tra số dư đầu + phát sinh − cuối kỳ: {(Number(summary.balanceDifference) || 0).toLocaleString('vi-VN')} {statement.currency}</span>}
              </div>
              <div className="transparent-table-card">
                <KTable
                  dataSource={statement.lines}
                  pagination={{ pageSize: 10, showSizeChanger: true }}
                  disableCache
                  scroll={{ x: 1500 }}
                  columns={[
                    { title: 'Ngày', dataIndex: 'transactionDate', key: 'transactionDate' },
                    { title: 'Loại', dataIndex: 'direction', key: 'direction' },
                    { title: 'Số tiền', dataIndex: 'amount', key: 'amount', render: (value: number) => (Number(value) || 0).toLocaleString('vi-VN') },
                    { title: 'Nội dung', dataIndex: 'description', key: 'description' },
                    { title: 'Phân loại', key: 'classification', render: (_: unknown, line: FinanceBankStatement['lines'][number]) => (
                      <Select
                        disabled={line.duplicate}
                        value={classifications.get(`${statement.key}|${line.key}`)}
                        placeholder="Chọn phân loại"
                        options={BANK_STATEMENT_CLASSIFICATIONS.map((item) => ({ label: item, value: item }))}
                        style={{ width: 190 }}
                        onChange={(value) => void classifyStatementLine(statement, line, value as BankStatementClassification)}
                      />
                    ) },
                    { title: 'Trạng thái', key: 'matchStatus', render: (_: unknown, line: FinanceBankStatement['lines'][number]) => {
                      const match = activeStatementMatchState.activeByLine.get(`${statement.key}|${line.key}`);
                      return <Tag color={line.duplicate ? 'warning' : match ? 'success' : 'default'}>{line.duplicate ? 'Dòng trùng' : match ? `Đã ghép ${match.cashTransactionCode}` : 'Chưa ghép'}</Tag>;
                    } },
                    { title: 'Ghép phiếu ngân hàng đã ghi sổ', key: 'matchAction', render: (_: unknown, line: FinanceBankStatement['lines'][number]) => {
                      const match = activeStatementMatchState.activeByLine.get(`${statement.key}|${line.key}`);
                      if (line.duplicate) return '-';
                      if (match) return <Button onClick={() => void unmatchStatementLine(statement, line, match)}>Bỏ ghép</Button>;
                      const candidates = getBankStatementMatchCandidates(line, statement, transactions, statementMatchEvents, data, activeStatementMatchState);
                      const selectionKey = `${statement.key}|${line.key}`;
                      return (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Select
                            value={selectedVoucherByLine[selectionKey] || undefined}
                            placeholder={candidates.length ? 'Chọn phiếu đã ghi sổ' : 'Không có phiếu khớp chính xác'}
                            options={candidates.map((transaction) => ({ label: `${transaction.code} - ${transaction.date} - ${transaction.recipientOrPayer}`, value: transaction.key }))}
                            style={{ width: 300 }}
                            onChange={(value) => setSelectedVoucherByLine((current) => ({ ...current, [selectionKey]: value }))}
                            showSearch
                          />
                          <Button disabled={!selectedVoucherByLine[selectionKey]} onClick={() => void matchStatementLine(statement, line)}>Ghép</Button>
                          {!candidates.length && <Button onClick={() => void openPostLine(statement, line)}>Ghi sổ</Button>}
                        </div>
                      );
                    } },
                  ]}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <Button icon={<DownloadOutlined />} onClick={() => exportReconciliationReport(statement)}>Xuất báo cáo đối soát</Button>
                <Button onClick={() => setReconciliationStatement(null)}>Đóng</Button>
              </div>
            </div>
          );
        })()}
      </Modal>
      <Modal title="Ghi sổ theo sao kê" open={Boolean(postingLine)} onCancel={() => setPostingLine(null)} footer={null} width={560}>
        {postingLine && (() => {
          const { line } = postingLine;
          const { options } = statementCounterAccounts(chartAccounts, accountingRegime, postingClassification, line.direction);
          const rule = postingClassification ? STATEMENT_POSTING_RULES[postingClassification] : undefined;
          return (
            <Form form={postForm} layout="vertical" onFinish={submitPostLine} style={{ marginTop: 14 }}>
              <div style={{ fontSize: 13.5, color: '#0F172A' }}>
                {line.transactionDate} - {line.direction === 'Thu' ? 'Tiền vào' : 'Tiền ra'} {(Number(line.amount) || 0).toLocaleString('vi-VN')} ₫{line.description ? ` - ${line.description}` : ''}
              </div>
              <Form.Item name="classification" label="Phân loại" rules={[{ required: true, message: 'Chọn phân loại' }]} style={{ marginTop: 12 }}>
                <Select
                  options={BANK_STATEMENT_CLASSIFICATIONS.filter((item) => !STATEMENT_POSTING_RULES[item].direction || STATEMENT_POSTING_RULES[item].direction === line.direction).map((item) => ({ label: item, value: item }))}
                  onChange={(value) => {
                    const classification = value as BankStatementClassification;
                    setPostingClassification(classification);
                    postForm.setFieldsValue({ counterAccount: statementCounterAccounts(chartAccounts, accountingRegime, classification, line.direction).suggested || undefined });
                  }}
                />
              </Form.Item>
              <Form.Item name="counterAccount" label="Tài khoản đối ứng" rules={[{ required: true, message: 'Chọn tài khoản chi tiết' }]}>
                <Select showSearch options={options.map((account) => ({ value: account.code, label: `${account.code} - ${account.name}` }))} placeholder="Chọn tài khoản chi tiết" />
              </Form.Item>
              {postingClassification === 'Khác' && <Alert type="warning" showIcon message="Khoản chưa rõ nguyên nhân: ghi tạm vào 1388 (tiền ra) hoặc 3388 (tiền vào), xác định nguyên nhân rồi lập bút toán xử lý sau." />}
              {rule && postingClassification === 'Phí ngân hàng' && <Alert type="warning" showIcon message="Phí có hóa đơn GTGT thì thuế đầu vào chưa được tách ở đây; lập phiếu chi tay ở Thu chi nếu cần khấu trừ thuế." />}
              <Form.Item name="note" label="Ghi chú" style={{ marginTop: 12 }}><Input.TextArea rows={2} /></Form.Item>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <Button onClick={() => setPostingLine(null)}>Hủy</Button>
                <Button type="primary" htmlType="submit" disabled={postingSaving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>{postingSaving ? 'Đang lưu...' : 'Lập phiếu và ghi sổ'}</Button>
              </div>
            </Form>
          );
        })()}
      </Modal>
      {/* KPI Total Balance (hidden on dedicated Account Statement view) */}
      {(hrLoadIncomplete || companyProfileLoadFailed) && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={[
            hrLoadIncomplete ? 'Danh sách nhân sự phụ trách chưa tải đủ.' : '',
            companyProfileLoadFailed ? 'Chưa tải được hồ sơ công ty (khác với chưa khai báo).' : '',
          ].filter(Boolean).join(' ')}
          action={<Button onClick={() => void loadReferenceDirectory()}>Tải lại</Button>}
        />
      )}
      {!isAccountStatement && (
      <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16, marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng số dư tất cả tài khoản</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {[...totalBalanceByCurrency].map(([currency, amount]) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency }).format(amount)).join(' - ')}
          </div>
          {(() => {
            const isInterm = (a: FinanceBankAccount) =>
              String(a.bankCode || '').trim().toUpperCase().startsWith('TG')
              || String(a.ledgerAccountCode || '').replace(/^TK\s*/i, '').trim().startsWith('1388')
              || /thesieure|gachthe|momo|zalopay|vnpay|shopeepay|trung gian/i.test(String(a.bankName || ''));
            const vndAccounts = data.filter((a) => (a.currency || 'VND') === 'VND');
            const bankOnlySum = vndAccounts.filter((a) => !isInterm(a)).reduce((s, a) => s + Number(a.currentBalance ?? a.balance ?? 0), 0);
            const intermSum = vndAccounts.filter(isInterm).reduce((s, a) => s + Number(a.currentBalance ?? a.balance ?? 0), 0);
            if (!vndAccounts.some(isInterm) || !vndAccounts.some((a) => !isInterm(a))) return null;
            return (
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 3 }}>
                {`Ngân hàng: ${bankOnlySum.toLocaleString('vi-VN')} ₫ - Trung gian thu hộ: ${intermSum.toLocaleString('vi-VN')} ₫`}
              </div>
            );
          })()}
          {data.some((acc) => Number(acc.pendingWithdrawalCount || 0) > 0) && (
            <div style={{ fontSize: 12.5, color: '#B45309', marginTop: 4 }}>
              Còn {data.reduce((s, a) => s + Number(a.pendingWithdrawalCount || 0), 0)} lệnh chuyển nội bộ theo sao kê chưa xác nhận giờ rút và phí tại nguồn nên số dư nguồn chưa trừ.
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <HelpGuideButton guideKey="bank_accounts" />
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => { void loadData(); }}>
            Làm mới
          </Button>
          {data.some((acc) => Number(acc.pendingWithdrawalCount || 0) > 0) && (
            <Button
              type="primary"
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => navigate('/admin/finance/cash/transfer')}
            >
              Xác nhận rút tiền
            </Button>
          )}
          <Button icon={<SwapOutlined />} onClick={() => {
            transferForm.resetFields();
            transferRequestId.current = crypto.randomUUID();
            transferForm.setFieldsValue({ fromAccount: data[0]?.key, toAccount: data[1]?.key });
            setTransferModalOpen(true);
          }}>
            Chuyển tiền nội bộ
          </Button>
          {isAccounts && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingAccount(null);
                setAccountCategory('bank');
                setAccountProvider('manual');
                setBankGatewayConfigMeta(null);
                setBankWebhookAuthMode('hmac');
                setAccountModalStep(1);
                setStep1BankName('');
                setManagerAssignments([]);
                form.resetFields();
                setModalOpen(true);
              }}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Thêm tài khoản mới
            </Button>
          )}
        </div>
      </div>
      )}

      {/* VIEW 0: DEDICATED ACCOUNT STATEMENT PAGE (/admin/finance/cash/bank/accounts/:id/statement) */}
      {isAccountStatement && (() => {
        const q = searchText.trim().toLowerCase();
        const filteredRows = unifiedStatementRows.filter((row) => {
          if (statementDirFilter !== 'all' && row.direction !== statementDirFilter) return false;
          if (statementSourceFilter !== 'all' && row.sourceType !== statementSourceFilter) return false;
          if (q && ![row.transactionDate, row.counterparty, row.counterpartySub, row.description, row.reference, row.postedCashCode, row.paymentCode]
            .some((v) => String(v || '').toLowerCase().includes(q))) return false;
          return true;
        });
        const totalIn = filteredRows.filter((r) => r.direction === 'Thu').reduce((s, r) => s + r.amount, 0);
        const totalOut = filteredRows.filter((r) => r.direction === 'Chi').reduce((s, r) => s + r.amount, 0);
        const unpostedGwCount = unifiedStatementRows.filter((r) => r.sourceType === 'gateway' && !r.postedCashCode).length;
        const accCurrency = targetStatementAccount?.currency || 'VND';
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>
                  Sao kê tài khoản {targetStatementAccount ? `${targetStatementAccount.bankName} - ${targetStatementAccount.accountNumber}` : ''}
                </div>
                {targetStatementAccount && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
                    Chủ tài khoản {targetStatementAccount.accountHolder}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(() => {
                  const accProv = targetStatementAccount?.provider || 'manual';
                  const isApiConnected = accProv === 'sepay' || accProv === 'pay2s';
                  if (!isApiConnected) return null;
                  const provider = accProv === 'pay2s' ? 'pay2s' : 'sepay';
                  return (
                    <Button
                      icon={<SyncOutlined />}
                      loading={syncingApiStatement}
                      onClick={async () => {
                        if (!targetStatementAccount) return;
                        setSyncingApiStatement(true);
                        try {
                          const { data: syncRes } = provider === 'pay2s'
                            ? await taxHubApi.syncPay2SBank({})
                            : await taxHubApi.syncSePayBank({ accountNumber: targetStatementAccount.accountNumber });
                          message.success(`Đã đồng bộ ${syncRes.fetched} giao dịch từ ${provider === 'pay2s' ? 'Pay2S' : 'SePay'} (thêm mới ${syncRes.imported}).`);
                          await loadData();
                          await loadAccountGatewayTxs(targetStatementAccount.key, targetStatementAccount.accountNumber);
                        } catch (err: any) {
                          message.error(
                            err?.response?.data?.message
                            || (err?.code === 'ECONNABORTED'
                              ? 'Quá thời gian chờ phản hồi từ API ngân hàng. Vui lòng thử lại.'
                              : 'Chưa đồng bộ được từ API. Vui lòng kiểm tra API Key trong mục Sửa tài khoản.'),
                          );
                        } finally {
                          setSyncingApiStatement(false);
                        }
                      }}
                    >
                      Đồng bộ từ API
                    </Button>
                  );
                })()}
                <Button
                  icon={<SyncOutlined />}
                  loading={gatewayStatementLoading}
                  onClick={() => {
                    void loadData();
                    if (targetStatementAccount) void loadAccountGatewayTxs(targetStatementAccount.key, targetStatementAccount.accountNumber);
                  }}
                >
                  Làm mới
                </Button>
                <Button
                  icon={<PlusOutlined />}
                  onClick={() => {
                    manualTxForm.resetFields();
                    manualTxForm.setFieldsValue({
                      bankAccountId: targetStatementAccount?.key || data.find((a) => a.status === 'Đang hoạt động')?.key || '',
                      transferType: 'out',
                      transactionDate: new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16),
                    });
                    setManualTxModalOpen(true);
                  }}
                >
                  Tạo giao dịch
                </Button>
                <Button
                  type="primary"
                  icon={<UploadOutlined />}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={() => {
                    if (targetStatementAccount) setStatementAccountId(targetStatementAccount.key);
                    setStatementPickerOpen(true);
                  }}
                >
                  Nhập sao kê từ tệp
                </Button>
                {unpostedGwCount > 0 && (
                  <Button
                    disabled={postingGatewayCash}
                    onClick={async () => {
                      setPostingGatewayCash(true);
                      try {
                        const { data: res } = await taxHubApi.postBankTransactionsToCash({
                          bankAccountId: targetStatementAccount?.key || undefined,
                          accountNumber: targetStatementAccount?.accountNumber || undefined,
                          limit: 5000,
                        });
                        message.success(`Đã ghi ${res.postedCount} phiếu mới sang Sổ Thu, chi tiền.`);
                        await loadData();
                        if (targetStatementAccount) await loadAccountGatewayTxs(targetStatementAccount.key, targetStatementAccount.accountNumber);
                      } catch (err: any) {
                        message.error(err?.response?.data?.message || 'Ghi sang Thu, chi tiền thất bại.');
                      } finally {
                        setPostingGatewayCash(false);
                      }
                    }}
                  >
                    Ghi tất cả sang Thu, chi tiền
                  </Button>
                )}
                <Button
                  icon={<DownloadOutlined />}
                  onClick={() => downloadFile(
                    `Sao_ke_${targetStatementAccount?.accountNumber || 'ngan_hang'}.xlsx`,
                    generateValidXlsxBlob([
                      ['STT', 'Ngày giao dịch', 'Loại', 'Số tiền giao dịch', 'Số dư', 'Đơn vị thụ hưởng / Đơn vị chuyển', 'Nội dung', 'Số bút toán', 'Phiếu Thu/Chi', 'Nguồn'],
                      ...filteredRows.map((r, idx) => [
                        idx + 1,
                        r.transactionDate,
                        r.direction === 'Thu' ? 'Tiền vào' : 'Tiền ra',
                        r.direction === 'Thu' ? r.amount : -r.amount,
                        r.balance ?? '',
                        r.counterparty,
                        r.description,
                        r.reference,
                        r.postedCashCode || 'Chưa ghi',
                        r.sourceLabel,
                      ]),
                    ]),
                  )}
                >
                  {filteredRows.length ? 'Xuất Excel' : 'Xuất mẫu Excel'}
                </Button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng tiền vào</div>
                <div style={{ fontSize: 19, color: '#16A34A', marginTop: 4 }}>+{(Number(totalIn) || 0).toLocaleString('vi-VN')} ₫</div>
              </div>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng tiền ra</div>
                <div style={{ fontSize: 19, color: '#DC2626', marginTop: 4 }}>-{(Number(totalOut) || 0).toLocaleString('vi-VN')} ₫</div>
              </div>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                  {filteredRows.some((r) => r.balance !== null && r.balance !== undefined) ? 'Số dư tài khoản hiện tại' : 'Số dư ròng theo sao kê'}
                </div>
                <div style={{ fontSize: 19, color: '#009688', marginTop: 4 }}>
                  {(() => {
                    const rowWithBalance = filteredRows.find((r) => r.balance !== null && r.balance !== undefined);
                    if (rowWithBalance && rowWithBalance.balance !== null) {
                      return `${Number(rowWithBalance.balance).toLocaleString('vi-VN')} ₫`;
                    }
                    const net = Number(targetStatementAccount?.balance || 0) + totalIn - totalOut;
                    return `${(Number(net) || 0).toLocaleString('vi-VN')} ₫`;
                  })()}
                </div>
              </div>
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng số giao dịch</div>
                <div style={{ fontSize: 19, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{(Number(filteredRows.length) || 0).toLocaleString('vi-VN')}</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Input
                prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                placeholder="Tìm nội dung, đối tác, số bút toán, mã phiếu..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                style={{ width: 320 }}
                allowClear
              />
              <Select
                value={statementDirFilter}
                onChange={(v: any) => setStatementDirFilter(v)}
                style={{ width: 150 }}
                options={[
                  { value: 'all', label: 'Mọi loại GD' },
                  { value: 'Thu', label: 'Tiền vào (+)' },
                  { value: 'Chi', label: 'Tiền ra (-)' },
                ]}
              />
              <Select
                value={statementSourceFilter}
                onChange={(v: any) => setStatementSourceFilter(v)}
                style={{ width: 170 }}
                options={[
                  { value: 'all', label: 'Mọi nguồn sao kê' },
                  { value: 'gateway', label: 'Api Banking' },
                  { value: 'file', label: 'Nhập từ tệp' },
                  { value: 'transfer', label: 'Chuyển tiền nội bộ' },
                ]}
              />
            </div>

            <div className="transparent-table-card">
              <KTable
                rowKey="key"
                loading={loading || gatewayStatementLoading}
                dataSource={filteredRows}
                scroll={{ x: 1360 }}
                pagination={{ pageSize: 20 }}
                locale={{ emptyText: 'Chưa có giao dịch sao kê cho tài khoản này. Bạn có thể bấm "Nhập sao kê từ tệp" hoặc đồng bộ từ SePay / Pay2S.' }}
                columns={[
                  {
                    title: 'STT',
                    key: 'stt',
                    width: 60,
                    align: 'center',
                    render: (_: unknown, __: any, index: number) => index + 1,
                  },
                  {
                    title: 'Ngày giao dịch',
                    dataIndex: 'transactionDate',
                    key: 'transactionDate',
                    width: 155,
                    render: (v: string) => <span style={{ color: 'var(--text-secondary, #475569)', fontSize: 12.5 }}>{v || '-'}</span>,
                  },
                  {
                    title: 'Số tiền giao dịch',
                    dataIndex: 'amount',
                    key: 'amount',
                    width: 150,
                    align: 'right',
                    render: (val: number, r: any) => (
                      <span style={{ color: r.direction === 'Thu' ? '#16A34A' : '#DC2626', fontSize: 13.5 }}>
                        {r.direction === 'Thu' ? '+' : '-'}{Number(val || 0).toLocaleString('vi-VN')} ₫
                      </span>
                    ),
                  },
                  {
                    title: 'Số dư',
                    dataIndex: 'balance',
                    key: 'balance',
                    width: 145,
                    align: 'right',
                    render: (val: number | null) => (
                      <span style={{ color: 'var(--text-primary, #0F172A)', fontSize: 13 }}>
                        {val !== null && val !== undefined ? `${Number(val).toLocaleString('vi-VN')} ₫` : '-'}
                      </span>
                    ),
                  },
                  {
                    title: 'Đơn vị thụ hưởng / Đơn vị chuyển',
                    dataIndex: 'counterparty',
                    key: 'counterparty',
                    width: 210,
                    render: (v: string, r: any) => (
                      <div>
                        <div style={{ color: 'var(--text-primary, #0F172A)' }}>{v || '-'}</div>
                        {r.counterpartySub && <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{r.counterpartySub}</div>}
                      </div>
                    ),
                  },
                  {
                    title: 'Nội dung',
                    dataIndex: 'description',
                    key: 'description',
                    width: 280,
                    render: (v: string, r: any) => (
                      <div style={{ wordBreak: 'break-word' }}>
                        <div>{v || '-'}</div>
                        {r.paymentCode && <Tag color="processing" style={{ marginTop: 4 }}>{r.paymentCode}</Tag>}
                      </div>
                    ),
                  },
                  {
                    title: 'Số bút toán',
                    dataIndex: 'reference',
                    key: 'reference',
                    width: 175,
                    render: (v: string, r: any) => (
                      <div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-primary, #0F172A)' }}>{v || '-'}</div>
                        {r.postedCashCode
                          ? <Tag color="success" style={{ marginTop: 4 }}>{r.postedCashCode}</Tag>
                          : r.sourceType === 'transfer'
                            ? <Tag color="processing" style={{ marginTop: 4 }}>Chuyển tiền nội bộ</Tag>
                            : <Tag color="default" style={{ marginTop: 4 }}>Chưa ghi Thu, chi</Tag>}
                      </div>
                    ),
                  },
                  {
                    title: 'Nguồn',
                    dataIndex: 'sourceLabel',
                    key: 'sourceLabel',
                    width: 140,
                    render: (v: string, r: any) => <Tag color={r.sourceType === 'gateway' ? 'cyan' : r.sourceType === 'transfer' ? 'blue' : 'default'}>{v}</Tag>,
                  },
                  {
                    title: 'Hành động',
                    key: 'actions',
                    width: 185,
                    render: (_: unknown, r: any) => (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {r.sourceType === 'gateway' && !r.postedCashCode && (
                          <Button
                            disabled={postingGatewayCash}
                            onClick={async () => {
                              setPostingGatewayCash(true);
                              try {
                                const { data: res } = await taxHubApi.postBankTransactionsToCash({ ids: [r.rawGatewayTx.id] });
                                message.success(res.postedCount > 0 ? 'Đã ghi sang Sổ Thu, chi tiền.' : 'Giao dịch đã được ghi trước đó.');
                                await loadData();
                                if (targetStatementAccount) await loadAccountGatewayTxs(targetStatementAccount.key, targetStatementAccount.accountNumber);
                              } catch (err: any) {
                                message.error(err?.response?.data?.message || 'Không ghi được sang Thu, chi tiền.');
                              } finally {
                                setPostingGatewayCash(false);
                              }
                            }}
                          >
                            Ghi Thu, chi
                          </Button>
                        )}
                        {r.sourceType === 'file' && !r.postedCashCode && r.rawStatement && r.rawLine && (
                          <Button onClick={() => void openPostLine(r.rawStatement, r.rawLine)}>
                            Ghi Thu, chi
                          </Button>
                        )}
                        <Button onClick={() => setStatementDetailRow(r)}>Chi tiết</Button>
                      </div>
                    ),
                  },
                ]}
              />
            </div>

            <Modal
              title="Chi tiết giao dịch sao kê"
              open={Boolean(statementDetailRow)}
              onCancel={() => setStatementDetailRow(null)}
              footer={null}
            >
              {statementDetailRow && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, fontSize: 13 }}>
                  <div><div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Ngày giao dịch</div><div>{statementDetailRow.transactionDate || '-'}</div></div>
                  <div><div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Số tiền giao dịch</div><div style={{ color: statementDetailRow.direction === 'Thu' ? '#16A34A' : '#DC2626' }}>{statementDetailRow.direction === 'Thu' ? '+' : '-'}{Number(statementDetailRow.amount || 0).toLocaleString('vi-VN')} ₫</div></div>
                  <div><div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Số dư</div><div>{statementDetailRow.balance !== null ? `${Number(statementDetailRow.balance).toLocaleString('vi-VN')} ₫` : '-'}</div></div>
                  <div><div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Đơn vị thụ hưởng / chuyển</div><div>{statementDetailRow.counterparty || '-'}</div></div>
                  <div><div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Số bút toán</div><div>{statementDetailRow.reference || '-'}</div></div>
                  <div><div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Phiếu Thu, chi tiền</div><div>{statementDetailRow.postedCashCode || 'Chưa ghi'}</div></div>
                  <div><div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Nguồn dữ liệu</div><div>{statementDetailRow.sourceLabel}</div></div>
                  <div style={{ gridColumn: '1 / -1' }}><div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Nội dung giao dịch</div><div style={{ wordBreak: 'break-word' }}>{statementDetailRow.description || '-'}</div></div>
                </div>
              )}
            </Modal>
          </div>
        );
      })()}

      {/* VIEW 1: ACCOUNTS LIST */}
      {isAccounts && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <Input
              prefix={<SearchOutlined style={{ color: '#bbb' }} />}
              placeholder="Tìm theo tên ngân hàng, số tài khoản..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 320, borderRadius: 6 }}
              allowClear
            />
          </div>
          <div className="transparent-table-card" style={{ width: '100%' }}>
            <KTable
              dataSource={(data || []).filter(d => 
                d != null && (
                  (d?.bankName || '').toLowerCase().includes((searchText || '').toLowerCase()) || 
                  (d?.accountNumber || '').includes(searchText || '') ||
                  (d?.accountHolder || '').toLowerCase().includes((searchText || '').toLowerCase())
                )
              )}
              columns={columns}
              scroll={{ x: 1180 }}
              pagination={{ pageSize: 10 }}
            />
          </div>
        </div>
      )}

      {/* VIEW 2: TRANSACTIONS (Lịch sử giao dịch ngân hàng) */}
      {isTransactions && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <Input
              prefix={<SearchOutlined style={{ color: '#bbb' }} />}
              placeholder="Tìm theo mã FT, đối tác, nội dung chuyển tiền..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 340, borderRadius: 6 }}
              allowClear
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                icon={<PlusOutlined />}
                onClick={() => {
                  manualTxForm.resetFields();
                  manualTxForm.setFieldsValue({
                    bankAccountId: statementAccountId || data.find((a) => a.status === 'Đang hoạt động')?.key || '',
                    transferType: 'out',
                    transactionDate: new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16),
                  });
                  setManualTxModalOpen(true);
                }}
              >
                Tạo giao dịch
              </Button>
              <Button icon={<DownloadOutlined />} onClick={() => downloadFile('So_tien_gui.xlsx', generateValidXlsxBlob([
                ['Mã chứng từ', 'Tài khoản', 'Loại', 'Số tiền (VNĐ)', 'Đối tác', 'Nội dung', 'Ngày', 'Trạng thái'],
                ...transactions.filter(item => !searchText || [item.code, item.account, item.recipientOrPayer, item.category].some(value => value.toLowerCase().includes(searchText.toLowerCase())))
                  .map(item => [item.code, item.account, item.type, item.amount, item.recipientOrPayer, item.category, item.date, item.status]),
              ]))}>
                Xuất sổ tiền gửi
              </Button>
            </div>
          </div>
          <div className="transparent-table-card">
            <KTable
              dataSource={transactions.filter(
                (t) =>
                  !searchText ||
                  (t.code || '').toLowerCase().includes(searchText.toLowerCase()) ||
                  (t.recipientOrPayer || '').toLowerCase().includes(searchText.toLowerCase()) ||
                  (t.category || '').toLowerCase().includes(searchText.toLowerCase()) ||
                  (t.account || '').toLowerCase().includes(searchText.toLowerCase())
              )}
              loading={loading}
              columns={[
                { title: 'Mã chứng từ', dataIndex: 'code', key: 'code', render: (c: string) => <code>{c}</code> },
                { title: 'Tài khoản ngân hàng', dataIndex: 'account', key: 'account', render: (acc: string) => <span>{acc}</span> },
                { title: 'Loại GD', dataIndex: 'type', key: 'type', render: (t: string) => <Tag color={t === 'Thu' ? 'success' : 'error'}>{t === 'Thu' ? 'Thu tiền vào' : 'Chi tiền ra'}</Tag> },
                { title: 'Số tiền', dataIndex: 'amount', key: 'amount', render: (val: number, r: FinanceCashTransaction) => <span style={{ color: r.type === 'Thu' ? '#16A34A' : '#DC2626', fontSize: 13.5 }}>{r.type === 'Thu' ? '+' : '-'}{(Number(val) || 0).toLocaleString('vi-VN')} ₫</span> },
                { title: 'Đối tác / Người thụ hưởng', dataIndex: 'recipientOrPayer', key: 'recipientOrPayer', render: (p: string) => <span style={{ color: 'var(--text-primary, #0F172A)', fontWeight: 400 }}>{p}</span> },
                { title: 'Nội dung giao dịch', dataIndex: 'category', key: 'category' },
                { title: 'Ngày hạch toán', dataIndex: 'date', key: 'date', render: (d: string) => <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{d}</span> },
                { title: 'Trạng thái', dataIndex: 'status', key: 'status', render: (s: string) => <Tag icon={s === 'Đã hoàn thành' ? <CheckOutlined /> : undefined} color={s === 'Đã hoàn thành' ? 'success' : s === 'Đã hủy' ? 'error' : 'warning'}>{s}</Tag> },
              ]}
              locale={{ emptyText: 'Chưa có giao dịch ngân hàng từ sổ thu chi.' }}
            />
          </div>
        </div>
      )}

      {/* VIEW 3: STATEMENTS (Sao kê & Đối chiếu số dư) */}
      {isStatements && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Phát sinh theo sổ thu/chi ngân hàng</div>
              <div style={{ fontSize: 20, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                {(Number(ledgerBalance) || 0).toLocaleString('vi-VN')} ₫
              </div>
            </div>
            <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12.5, color: '#166534', fontWeight: 400 }}>Sao kê đã nhập</div>
              <div style={{ fontSize: 20, fontWeight: 400, color: '#16A34A', marginTop: 4 }}>{statementImports.length} tệp - {importedStatementLines} giao dịch</div>
            </div>
            <div style={{ background: 'var(--color-accent-soft, #E0F2F1)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12.5, color: '#009688', fontWeight: 400 }}>Tiến độ đối soát</div>
              <div style={{ fontSize: 20, fontWeight: 400, color: '#009688', marginTop: 4 }}>
                {statementImports.length ? `${reconciledStatementCount}/${statementImports.length} tệp hoàn tất` : 'Chưa có sao kê'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 400 }}>Sao kê đã nhập</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                icon={<PlusOutlined />}
                onClick={() => {
                  manualTxForm.resetFields();
                  manualTxForm.setFieldsValue({
                    bankAccountId: statementAccountId || data.find((a) => a.status === 'Đang hoạt động')?.key || '',
                    transferType: 'out',
                    transactionDate: new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16),
                  });
                  setManualTxModalOpen(true);
                }}
              >
                Tạo giao dịch
              </Button>
              <Button
                icon={<DownloadOutlined />}
                onClick={() => downloadFile(
                  'Mau_sao_ke_ngan_hang_trung_gian.xlsx',
                  generateValidXlsxBlob([
                    ['Ngày giao dịch', 'Loại (in/out)', 'Số tiền giao dịch', 'Số dư', 'Đơn vị thụ hưởng / Đơn vị chuyển', 'Nội dung', 'Số bút toán'],
                  ]),
                )}
              >
                Xuất mẫu Excel
              </Button>
              <Button type="primary" icon={<UploadOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setStatementPickerOpen(true)}>
                Tải lên sao kê
              </Button>
            </div>
          </div>

          <Alert type="info" showIcon message="Chưa có kết nối API ngân hàng đã xác minh. Sao kê CSV, XLS hoặc XLSX được đối chiếu với phiếu ngân hàng đã ghi sổ; ghép sao kê chỉ xác nhận đối chiếu; dòng chưa có phiếu (phí, lãi, khoản chưa rõ) dùng nút Ghi sổ trong màn Đối soát để lập phiếu theo số liệu ngân hàng." />
          <div className="transparent-table-card">
            <KTable
              dataSource={statementImports.map((statement) => ({ ...statement, key: statement.key }))}
              columns={[
                { title: 'Tài khoản ngân hàng', dataIndex: 'bankAccountId', key: 'bankAccountId', render: (value: string) => { const account = data.find((item) => item.key === value); return account ? `${account.bankName} - ${account.accountNumber}` : 'Tài khoản không còn hoạt động'; } },
                { title: 'Tệp sao kê', dataIndex: 'fileName', key: 'fileName' },
                { title: 'Giao dịch', dataIndex: 'lines', key: 'lineCount', render: (lines: FinanceBankStatement['lines']) => (Number(lines.length) || 0).toLocaleString('vi-VN') },
                { title: 'Dòng trùng', dataIndex: 'lines', key: 'duplicates', render: (lines: FinanceBankStatement['lines']) => (Number(lines.filter((line) => line.duplicate).length) || 0).toLocaleString('vi-VN') },
                { title: 'Tiền tệ', dataIndex: 'currency', key: 'currency' },
                { title: 'Trạng thái', key: 'status', render: (_: unknown, statement: FinanceBankStatement) => {
                  const summary = statementSummaryByKey.get(statement.key)!;
                  return <Tag color={summary.reconciled ? 'success' : summary.status.includes('Lệch') ? 'error' : 'warning'}>{summary.status}</Tag>;
                } },
                { title: 'Thao tác', key: 'action', render: (_: unknown, record: FinanceBankStatement) => (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button onClick={() => setReconciliationStatement(record)}>Đối soát</Button>
                    <Button onClick={() => exportStatement(record)}>Xuất Excel</Button>
                  </div>
                ) },
              ]}
              pagination={{ pageSize: 10 }}
              locale={{ emptyText: 'Chưa nhập sao kê ngân hàng.' }}
            />
          </div>
        </div>
      )}

      {/* Modal Add / Edit Bank Account (2-step: Bước 1 chọn 4 trường cơ bản -> Bước 2 khóa 4 trường đầu & hiện full chi tiết) */}
      <Modal
        title={
          editingAccount
            ? `Cập nhật tài khoản ${editingAccount.accountNumber}`
            : (accountModalStep === 1 ? 'Thêm tài khoản mới - Bước 1' : 'Thêm tài khoản mới - Thông tin chi tiết')
        }
        open={modalOpen}
        onCancel={() => { setModalOpen(false); setEditingAccount(null); setAccountModalStep(1); setBankGatewayConfigMeta(null); }}
        footer={null}
        width={accountModalStep === 1 ? 680 : 1080}
      >
        <Form form={form} layout="vertical" onFinish={handleSaveBankAccount}>
          <Form.Item label="Loại kết nối">
            <Select
              disabled={!editingAccount && accountModalStep === 2}
              value={accountCategory}
              onChange={(v: any) => {
                setAccountCategory(v);
                setAccountProvider('manual');
                setStep1BankName('');
                const cachedCoa = (dataService.getGenericData('finance_chart_of_accounts') as Array<{ code?: string }>) || [];
                const defaultBankCode = cachedCoa.some((a) => a.code === '1121') ? '1121' : '112';
                const currentLedger = String(form.getFieldValue('ledgerAccountCode') || '').trim();
                const nextLedger = v === 'intermediary'
                  ? (currentLedger.startsWith('1388') ? currentLedger : '1388')
                  : (currentLedger.startsWith('112') ? currentLedger : defaultBankCode);
                form.setFieldsValue({
                  bankName: '',
                  bankCode: formatStandardCode(v === 'intermediary' ? 'TG' : 'NH'),
                  ledgerAccountCode: nextLedger,
                });
              }}
              options={[
                { value: 'bank', label: 'Ngân hàng' },
                { value: 'intermediary', label: 'Trung gian thu hộ' },
              ]}
            />
          </Form.Item>
          {accountCategory === 'bank' && (
            <Form.Item label="Cổng kết nối sao kê">
              <Select
                disabled={!editingAccount && accountModalStep === 2}
                value={accountProvider}
                onChange={(v: any) => {
                  const prov = v as 'manual' | 'sepay' | 'pay2s';
                  setAccountProvider(prov);
                  void loadBankGatewayConfigForProvider(prov);
                }}
                options={[
                  {
                    value: 'manual',
                    label: (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <EditOutlined style={{ color: '#64748B', fontSize: 15 }} />
                        <span>Thủ công</span>
                      </span>
                    ),
                  },
                  {
                    value: 'sepay',
                    label: (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <BrandLogoBadge brand="sepay" size={20} />
                        <span>SePay</span>
                      </span>
                    ),
                  },
                  {
                    value: 'pay2s',
                    label: (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <BrandLogoBadge brand="pay2s" size={20} />
                        <span>Pay2S</span>
                      </span>
                    ),
                  },
                ]}
              />
            </Form.Item>
          )}
          <Form.Item
            name="bankName"
            label={accountCategory === 'bank' ? 'Ngân hàng' : 'Đơn vị trung gian'}
            rules={[{ required: true, message: accountCategory === 'bank' ? 'Chọn ngân hàng' : 'Chọn đơn vị trung gian' }]}
          >
            <Select
              disabled={!editingAccount && accountModalStep === 2}
              showSearch
              placeholder={accountCategory === 'bank' ? 'Chọn ngân hàng' : 'Chọn đơn vị trung gian'}
              onChange={(val: string) => setStep1BankName(String(val || ''))}
              options={
                accountCategory === 'bank'
                  ? [
                    'MBBank', 'Vietcombank', 'VietinBank', 'BIDV', 'Agribank', 'Techcombank', 'ACB', 'VPBank', 'TPBank', 'Sacombank',
                    'HDBank', 'VIB', 'MSB', 'OCB', 'SHB', 'SeABank', 'Eximbank', 'LPBank', 'Nam A Bank', 'Bac A Bank',
                    'ABBank', 'PVcomBank', 'NCB', 'KienlongBank', 'VietABank', 'VietBank', 'BVBank (Bản Việt)', 'PGBank', 'BaoViet Bank', 'Saigonbank',
                    'SCB', 'Vikki Bank (Đông Á)', 'MBV (OceanBank)', 'GPBank', 'VCBNeo (CBBank)', 'Co-opBank', 'VBSP (Chính sách xã hội)', 'VDB (Phát triển Việt Nam)',
                    'Shinhan Bank', 'HSBC Việt Nam', 'Standard Chartered Việt Nam', 'Woori Bank Việt Nam', 'UOB Việt Nam', 'Public Bank Việt Nam', 'CIMB Việt Nam',
                    'Hong Leong Bank Việt Nam', 'ANZ Việt Nam', 'Citibank Việt Nam', 'Indovina Bank (IVB)', 'VRB (Việt - Nga)',
                    'CAKE by VPBank', 'Ubank by VPBank', 'Timo by BVBank', 'Liobank by OCB', 'TNEX by MSB',
                    'KBank Việt Nam', 'DBS Bank Việt Nam', 'Nonghyup Bank', 'IBK (Industrial Bank of Korea)', 'Kookmin Bank', 'KEB Hana Bank',
                  ].map((n) => ({ value: n, label: <BankOptionLabel name={n} /> }))
                  : ['MoMo', 'VNPay', 'ZaloPay', 'Viettel Money', 'ShopeePay', 'Payoo', 'OnePay', '9Pay', 'BaoKim', 'NganLuong', 'TheSieuRe', 'Gachthe1s', 'Đơn vị trung gian khác'].map((n) => ({ value: n, label: <BankOptionLabel name={n} /> }))
              }
            />
          </Form.Item>
          <Form.Item name="bankCode" label={accountCategory === 'bank' ? 'Mã ngân hàng' : 'Mã trung gian'}>
            <Input disabled={!editingAccount && accountModalStep === 2} placeholder="Tự động sinh mã" />
          </Form.Item>

          {accountModalStep === 1 ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <HelpGuideButton guideKey="bank_account_form" />
              <div style={{ display: 'flex', gap: 8 }}>
                <Button onClick={() => { setModalOpen(false); setEditingAccount(null); }}>Hủy</Button>
                <Button
                  type="primary"
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={() => {
                    const chosen = String(form.getFieldValue('bankName') || step1BankName || '').trim();
                    if (!chosen) {
                      message.warning(accountCategory === 'bank' ? 'Vui lòng chọn ngân hàng trước khi tiếp tục.' : 'Vui lòng chọn đơn vị trung gian trước khi tiếp tục.');
                      return;
                    }
                    if (!form.getFieldValue('ledgerAccountCode')) {
                      const cachedCoa = (dataService.getGenericData('finance_chart_of_accounts') as Array<{ code?: string }>) || [];
                      const defaultBankCode = cachedCoa.some((a) => a.code === '1121') ? '1121' : '112';
                      form.setFieldsValue({ ledgerAccountCode: accountCategory === 'intermediary' ? '1388' : defaultBankCode });
                    }
                    setAccountModalStep(2);
                  }}
                >
                  Tiếp tục
                </Button>
              </div>
            </div>
          ) : (
            <>
          <Form.Item
            name="accountNumber"
            label={accountCategory === 'intermediary' ? 'Tài khoản / Merchant ID' : 'Số tài khoản'}
            rules={[{ required: true, message: accountCategory === 'intermediary' ? 'Nhập tài khoản hoặc Merchant ID' : 'Nhập số tài khoản' }]}
          >
            <Input placeholder={accountCategory === 'intermediary' ? 'Nhập tài khoản hoặc Merchant ID' : 'Nhập số tài khoản'} />
          </Form.Item>
          {accountCategory === 'intermediary' && (
            <>
              <Form.Item
                name="intermediaryPassword"
                label="Mật khẩu / API Secret"
              >
                <Input
                  autoComplete="off"
                  placeholder="Nhập mật khẩu hoặc API Secret"
                />
              </Form.Item>
              <Form.Item name="intermediaryPartnerId" label="Partner ID / App ID">
                <Input placeholder="Nhập Partner ID hoặc App ID" />
              </Form.Item>
              <Form.Item name="intermediaryPartnerKey" label="Partner Key / API Key">
                <Input
                  autoComplete="off"
                  placeholder="Nhập Partner Key hoặc API Key"
                />
              </Form.Item>
              <Form.Item name="intermediaryApiUrl" label="Địa chỉ API / Callback">
                <Input placeholder="https://api.example.com" />
              </Form.Item>
            </>
          )}
          <Form.Item name="currency" label="Tiền tệ" initialValue="VND" rules={[{ required: true, message: 'Chọn tiền tệ của tài khoản.' }]}>
            <Select
              showSearch
              options={WORLD_CURRENCIES.map((c) => ({ label: `${c.code} - ${c.name}`, value: c.code }))}
            />
          </Form.Item>
          {accountCategory === 'bank' && accountProvider !== 'manual' && (() => {
            const origin = typeof window !== 'undefined' ? window.location.origin : '';
            const webhookUrl = accountProvider === 'sepay'
              ? `${origin}/api/v1/integrations/sepay/webhook`
              : `${origin}/api/v1/integrations/pay2s/webhook`;
            const authOptions = accountProvider === 'sepay'
              ? [
                  { value: 'hmac', label: 'HMAC-SHA256' },
                  { value: 'apikey', label: 'API Key' },
                  { value: 'auto', label: 'Tự động' },
                  { value: 'none', label: 'Không xác thực' },
                ]
              : [
                  { value: 'bearer', label: 'Bearer Token' },
                  { value: 'hmac', label: 'HMAC-SHA256' },
                  { value: 'auto', label: 'Tự động' },
                  { value: 'none', label: 'Không xác thực' },
                ];
            const secretLabel = bankWebhookAuthMode === 'hmac'
              ? 'Khóa bí mật HMAC-SHA256'
              : bankWebhookAuthMode === 'apikey'
                ? 'API Key xác thực Webhook'
                : bankWebhookAuthMode === 'bearer'
                  ? 'Bearer Token xác thực Webhook'
                  : 'Khóa hoặc Token xác thực Webhook';
            const apiSyncLabel = accountProvider === 'sepay'
              ? 'API Token SePay'
              : 'Secret Key Pay2S';
            return (
              <>
                <Form.Item label={`Webhook URL ${accountProvider === 'sepay' ? 'SePay' : 'Pay2S'}`}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Input value={webhookUrl} readOnly />
                    <Button
                      icon={<CopyOutlined />}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(webhookUrl);
                          message.success('Đã sao chép Webhook URL.');
                        } catch {
                          message.error('Không sao chép được Webhook URL.');
                        }
                      }}
                    >
                      Sao chép
                    </Button>
                  </div>
                </Form.Item>
                <Form.Item label="Xác thực Webhook">
                  <Select
                    value={bankWebhookAuthMode}
                    onChange={(val: any) => {
                      const mode = val as 'auto' | 'hmac' | 'apikey' | 'bearer' | 'none';
                      setBankWebhookAuthMode(mode);
                    }}
                    options={authOptions}
                  />
                </Form.Item>
                {bankWebhookAuthMode !== 'none' && (
                  <Form.Item name="webhookSecret" label={secretLabel}>
                    <Input
                      autoComplete="off"
                      placeholder={`Nhập ${secretLabel}`}
                    />
                  </Form.Item>
                )}
                <Form.Item name="apiToken" label={apiSyncLabel}>
                  <Input
                    autoComplete="off"
                    placeholder={`Nhập ${apiSyncLabel}`}
                  />
                </Form.Item>
              </>
            );
          })()}
          {editingAccount && (
            <Form.Item name="status" label="Trạng thái">
              <Select
                options={[
                  { value: 'Đang hoạt động', label: 'Đang hoạt động' },
                  { value: 'Tạm khóa', label: 'Tạm khóa' },
                  { value: 'Ngừng giao dịch', label: 'Ngừng giao dịch' },
                ]}
              />
            </Form.Item>
          )}
          <Form.Item name="accountHolder" label="Tên chủ tài khoản" rules={[{ required: true, whitespace: true, message: 'Nhập tên chủ tài khoản.' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Pháp nhân sở hữu">
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Form.Item name="legalEntity" rules={[{ required: true, whitespace: true, message: 'Chọn hoặc thêm pháp nhân sở hữu.' }]} style={{ margin: 0 }}>
                  <Select
                    showSearch
                    placeholder="Chọn pháp nhân sở hữu"
                    options={[...new Set([...legalEntityOptions, ...data.map((d) => d.legalEntity).filter(Boolean)])].map((v) => ({ value: v, label: v }))}
                  />
                </Form.Item>
              </div>
              <Button
                icon={<PlusOutlined />}
                title="Thêm pháp nhân mới"
                style={{ height: 32, width: 32, padding: 0, flexShrink: 0 }}
                onClick={() => { quickAddForm.resetFields(); setQuickAddTarget('legalEntity'); }}
              />
            </div>
          </Form.Item>
          <Form.Item name="owningUnit" label="Đơn vị sở hữu">
            <DepartmentSelect valueKey="name" placeholder="Chọn đơn vị sở hữu" />
          </Form.Item>
          {accountCategory === 'bank' && (
            <Form.Item name="branch" label="Chi nhánh mở tài khoản">
              <Input />
            </Form.Item>
          )}
          <Form.Item name="ledgerAccountCode" label="Mã tài khoản sổ cái">
            <CoaAccountSelect leafOnly={false} placeholder="Chọn tài khoản sổ cái (VD: 112, 1121, 1388)" />
          </Form.Item>
          <Form.Item name="managerIds" label="Người quản lý">
            <EmployeeSelect
              multiple
              valueKey="id"
              placeholder="Chọn nhiều nhân sự quản lý"
              onCreated={(emp) => setHrEmployees((prev) => [
                ...prev.filter((item) => item.id !== emp.id),
                { id: String(emp.id), name: String(emp.name || emp.fullName || ''), employeeCode: String(emp.employeeCode || emp.code || ''), department: String(emp.department || '') },
              ])}
              onSelectEmployees={(employees) => {
                setManagerAssignments((prev) => {
                  const byId = new Map(prev.filter((item) => item.employeeId).map((item) => [String(item.employeeId), item]));
                  const legacyWithoutId = prev.filter((item) => !item.employeeId && item.employeeName);
                  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
                  const mapped = employees.map((emp) => {
                    const id = String(emp.id || emp.key || '').trim();
                    const name = String(emp.name || emp.fullName || '').trim();
                    const code = String(emp.employeeCode || emp.code || '').trim();
                    const existing = byId.get(id);
                    return existing
                      ? { ...existing, employeeId: id, employeeCode: code || existing.employeeCode, employeeName: name || existing.employeeName }
                      : {
                          key: crypto.randomUUID(),
                          employeeId: id,
                          employeeCode: code,
                          employeeName: name,
                          role: 'Theo dõi & Đối soát',
                          managedFrom: todayStr,
                          effectiveTo: '',
                          scopes: ['Xem sao kê'],
                          limitAmount: '',
                        };
                  });
                  return [...mapped, ...legacyWithoutId];
                });
              }}
            />
          </Form.Item>
          <Form.Item name="openedAt" label="Ngày mở tài khoản">
            <Input type="date" />
          </Form.Item>
          <Form.Item name="closedAt" label="Ngày đóng tài khoản">
            <Input type="date" />
          </Form.Item>
          <Form.Item name="notes" label="Ghi chú">
            <Input maxLength={1000} placeholder="Thông tin bổ sung" />
          </Form.Item>

          {/* Danh sách phân quyền & theo dõi người quản lý tài khoản (không lồng khung thừa) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>Danh sách phân quyền người quản lý tài khoản</span>
              <Button
                icon={<PlusOutlined />}
                onClick={() => {
                  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
                  setManagerAssignments((prev) => [
                    ...prev,
                    {
                      key: crypto.randomUUID(),
                      employeeName: '',
                      role: 'Theo dõi & Đối soát',
                      managedFrom: todayStr,
                      effectiveTo: '',
                      scopes: ['Xem sao kê'],
                      limitAmount: '',
                    },
                  ]);
                }}
              >
                Thêm dòng quản lý
              </Button>
            </div>
            {managerAssignments.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {managerAssignments.map((row) => (
                  <div
                    key={row.key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(150px, 1.3fr) minmax(135px, 1fr) 130px 130px minmax(180px, 1.5fr) 120px 34px',
                      gap: 8,
                      alignItems: 'center',
                    }}
                  >
                    <EmployeeSelect
                      valueKey="id"
                      placeholder="Người quản lý"
                      value={row.employeeId || row.employeeName || undefined}
                      onCreated={(emp) => setHrEmployees((prev) => [
                        ...prev.filter((item) => item.id !== emp.id),
                        { id: String(emp.id), name: String(emp.name || emp.fullName || ''), employeeCode: String(emp.employeeCode || emp.code || ''), department: String(emp.department || '') },
                      ])}
                      onSelectEmployee={(emp) => {
                        const pickedId = String(emp?.id || emp?.key || '').trim();
                        const pickedName = String(emp?.name || emp?.fullName || '').trim();
                        const pickedCode = String(emp?.employeeCode || emp?.code || '').trim();
                        updateManagerAssignments((prev) => {
                          if (pickedId && prev.some((it) => it.key !== row.key && it.employeeId === pickedId)) {
                            message.warning(`Nhân sự ${pickedName}${pickedCode ? ` (${pickedCode})` : ''} đã có trong danh sách phân quyền.`);
                            return prev;
                          }
                          return prev.map((it) => it.key === row.key ? { ...it, employeeId: pickedId, employeeCode: pickedCode, employeeName: pickedName } : it);
                        });
                      }}
                    />
                    <Select
                      value={row.role}
                      options={[
                        { value: 'Chủ tài khoản', label: 'Chủ tài khoản' },
                        { value: 'Kế toán trưởng', label: 'Kế toán trưởng' },
                        { value: 'Người lập lệnh', label: 'Người lập lệnh' },
                        { value: 'Người phê duyệt', label: 'Người phê duyệt' },
                        { value: 'Theo dõi & Đối soát', label: 'Theo dõi & Đối soát' },
                      ]}
                      onChange={(val: string) => setManagerAssignments((prev) => prev.map((it) => it.key === row.key ? { ...it, role: val } : it))}
                    />
                    <Input
                      type="date"
                      title="Ngày bắt đầu quản lý"
                      value={row.managedFrom}
                      onChange={(e) => setManagerAssignments((prev) => prev.map((it) => it.key === row.key ? { ...it, managedFrom: e.target.value } : it))}
                    />
                    <Input
                      type="date"
                      title="Hiệu lực áp dụng đến ngày"
                      value={row.effectiveTo}
                      onChange={(e) => setManagerAssignments((prev) => prev.map((it) => it.key === row.key ? { ...it, effectiveTo: e.target.value } : it))}
                    />
                    <Select
                      mode="multiple"
                      placeholder="Phạm vi giao dịch"
                      value={row.scopes}
                      options={[
                        { value: 'Xem sao kê', label: 'Xem sao kê' },
                        { value: 'Lập lệnh chi', label: 'Lập lệnh chi' },
                        { value: 'Phê duyệt chuyển tiền', label: 'Phê duyệt chuyển tiền' },
                        { value: 'Đối soát & Ghi sổ', label: 'Đối soát & Ghi sổ' },
                        { value: 'Toàn quyền', label: 'Toàn quyền' },
                      ]}
                      onChange={(vals: any) => setManagerAssignments((prev) => prev.map((it) => it.key === row.key ? { ...it, scopes: Array.isArray(vals) ? vals : [] } : it))}
                    />
                    <Input
                      type="number"
                      min={0}
                      placeholder="Hạn mức"
                      value={row.limitAmount}
                      onChange={(e) => setManagerAssignments((prev) => prev.map((it) => it.key === row.key ? { ...it, limitAmount: e.target.value } : it))}
                    />
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      style={{ width: 32, height: 32, padding: 0 }}
                      onClick={() => updateManagerAssignments((prev) => prev.filter((it) => it.key !== row.key))}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <HelpGuideButton guideKey="bank_account_form" />
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => { setModalOpen(false); setEditingAccount(null); setAccountModalStep(1); }}>Hủy</Button>
              <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                {editingAccount ? 'Lưu cập nhật' : 'Thêm tài khoản'}
              </Button>
            </div>
          </div>
            </>
          )}
        </Form>
      </Modal>

      {/* Dialog thêm pháp nhân sở hữu mới */}
      <Modal
        title="Thêm pháp nhân sở hữu mới"
        open={Boolean(quickAddTarget)}
        onCancel={() => !quickAddSaving && setQuickAddTarget(null)}
        footer={null}
        width={880}
      >
        <Form
          form={quickAddForm}
          layout="vertical"
          onFinish={async (vals: any) => {
            setQuickAddSaving(true);
            try {
              if (quickAddTarget === 'legalEntity') {
                const entityName = String(vals.name || '').trim();
                await collectionsApi.create('business_org_units', {
                  key: `legal-${crypto.randomUUID()}`,
                  code: vals.code || formatStandardCode('SYS'),
                  name: entityName,
                  legalEntity: entityName,
                  taxCode: vals.taxCode || '',
                  address: vals.address || '',
                  representative: vals.representative || '',
                  type: 'Pháp nhân',
                  status: 'Đang hoạt động',
                });
                setLegalEntityOptions((prev) => [...new Set([...prev, entityName])]);
                form.setFieldsValue({ legalEntity: entityName });
                message.success(`Đã thêm pháp nhân ${entityName}.`);
              }
              setQuickAddTarget(null);
            } catch (err: any) {
              message.error(err?.response?.data?.message || 'Không thể lưu dữ liệu mới.');
            } finally {
              setQuickAddSaving(false);
            }
          }}
        >
          {quickAddTarget === 'legalEntity' && (
            <>
              <Form.Item name="code" label="Mã pháp nhân">
                <Input />
              </Form.Item>
              <Form.Item name="name" label="Tên pháp nhân" rules={[{ required: true, whitespace: true, message: 'Nhập tên pháp nhân' }]}>
                <Input placeholder="CÔNG TY CỔ PHẦN ..." />
              </Form.Item>
              <Form.Item name="taxCode" label="Mã số thuế">
                <Input placeholder="Ví dụ 5901249295" />
              </Form.Item>
              <Form.Item name="representative" label="Người đại diện pháp luật">
                <Input placeholder="Họ tên người đại diện" />
              </Form.Item>
              <Form.Item name="address" label="Địa chỉ trụ sở">
                <Input placeholder="Địa chỉ đăng ký kinh doanh" />
              </Form.Item>
            </>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setQuickAddTarget(null)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={quickAddSaving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu và chọn
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title="Tạo giao dịch sao kê thủ công"
        open={manualTxModalOpen}
        onCancel={() => !manualTxSaving && setManualTxModalOpen(false)}
        footer={null}
        width={620}
      >
        <Form
          form={manualTxForm}
          layout="vertical"
          onFinish={async (vals: any) => {
            const amountNum = Number(vals.amount);
            if (!vals.bankAccountId) {
              message.error('Vui lòng chọn tài khoản ngân hàng hoặc trung gian thu hộ.');
              return;
            }
            if (!Number.isSafeInteger(amountNum) || amountNum <= 0) {
              message.error('Số tiền phải là số nguyên dương.');
              return;
            }
            if (!vals.transactionDate) {
              message.error('Vui lòng chọn ngày giờ giao dịch.');
              return;
            }
            setManualTxSaving(true);
            try {
              const { data: res } = await taxHubApi.createBankTransaction({
                bankAccountId: String(vals.bankAccountId),
                transferType: vals.transferType === 'in' ? 'in' : 'out',
                amount: amountNum,
                transactionDate: String(vals.transactionDate).replace('T', ' '),
                referenceCode: vals.referenceCode ? String(vals.referenceCode).trim() : undefined,
                content: String(vals.content || '').trim(),
                counterpartyName: vals.counterpartyName ? String(vals.counterpartyName).trim() : undefined,
                counterpartyAccount: vals.counterpartyAccount ? String(vals.counterpartyAccount).trim() : undefined,
                counterpartyBank: vals.counterpartyBank ? String(vals.counterpartyBank).trim() : undefined,
                balanceAfter: vals.balanceAfter !== undefined && vals.balanceAfter !== null && String(vals.balanceAfter).trim() !== ''
                  ? Number(vals.balanceAfter)
                  : undefined,
              });
              message.success(`Đã tạo dòng sao kê ${res.data.referenceCode}.`);
              setManualTxModalOpen(false);
              manualTxForm.resetFields();
              emitLocalDomainInvalidation(['bank', 'alerts', 'overviews']);
              await loadData();
              if (targetStatementAccount) {
                await loadAccountGatewayTxs(targetStatementAccount.key, targetStatementAccount.accountNumber);
              }
            } catch (err: any) {
              message.error(err?.response?.data?.message || 'Không thể tạo giao dịch sao kê.');
            } finally {
              setManualTxSaving(false);
            }
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="bankAccountId" label="Tài khoản" rules={[{ required: true, message: 'Vui lòng chọn tài khoản.' }]}>
              <Select
                showSearch
                placeholder="Chọn tài khoản ngân hàng hoặc trung gian"
                options={data.filter((d) => d.status === 'Đang hoạt động').map((d) => ({ value: d.key, label: `${d.bankName} (${d.accountNumber})` }))}
              />
            </Form.Item>
            <Form.Item name="transferType" label="Loại giao dịch" rules={[{ required: true, message: 'Vui lòng chọn loại giao dịch.' }]}>
              <Select
                options={[
                  { value: 'in', label: 'Tiền vào (+)' },
                  { value: 'out', label: 'Tiền ra (-)' },
                ]}
              />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="amount" label="Số tiền" rules={[{ required: true, message: 'Vui lòng nhập số tiền.' }]}>
              <Input type="number" min={1} step={1} placeholder="Số tiền VNĐ" />
            </Form.Item>
            <Form.Item name="transactionDate" label="Ngày giờ giao dịch" rules={[{ required: true, message: 'Vui lòng chọn ngày giờ giao dịch.' }]}>
              <DatePicker showTime format="YYYY-MM-DDTHH:mm" placeholder="Chọn ngày giờ" />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="referenceCode" label="Số bút toán">
              <Input placeholder="Để trống để hệ thống tự sinh" maxLength={120} />
            </Form.Item>
            <Form.Item name="balanceAfter" label="Số dư sau giao dịch">
              <Input type="number" step={1} placeholder="Tùy chọn" />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="counterpartyName" label="Đối tác">
              <Input placeholder="Tên người chuyển hoặc thụ hưởng" maxLength={200} />
            </Form.Item>
            <Form.Item name="counterpartyAccount" label="Số tài khoản đối tác">
              <Input placeholder="Tùy chọn" maxLength={80} />
            </Form.Item>
          </div>
          <Form.Item name="content" label="Nội dung giao dịch" rules={[{ required: true, message: 'Vui lòng nhập nội dung giao dịch.' }]}>
            <Input.TextArea rows={2} placeholder="Mô tả giao dịch theo sao kê thực tế" maxLength={500} />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={manualTxSaving} onClick={() => setManualTxModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={manualTxSaving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu giao dịch
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title="Xóa tài khoản ngân hàng"
        open={Boolean(deleteTarget)}
        onCancel={() => !deletingAccount && setDeleteTarget(null)}
        onOk={() => void handleConfirmDeleteAccount()}
        okText="Xác nhận xóa"
        okButtonProps={{ danger: true }}
        confirmLoading={deletingAccount}
      >
        <div>Xác nhận xóa tài khoản {deleteTarget?.bankName} ({deleteTarget?.accountNumber})? Chỉ xóa được tài khoản có số dư bằng 0 và chưa phát sinh giao dịch hoặc sao kê.</div>
      </Modal>

      {/* Modal Internal Transfer */}
      <Modal
        title="Chuyển tiền nội bộ giữa các tài khoản"
        open={transferModalOpen}
        onCancel={() => setTransferModalOpen(false)}
        footer={null}
        width={480}
      >
        <Form form={transferForm} layout="vertical" onFinish={handleTransfer} style={{ marginTop: 16 }}>
          <p>Ghi nhận điều chuyển vào sổ quỹ sau khi giao dịch thực tế đã được thực hiện.</p>
          <Form.Item name="fromAccount" label="Tài khoản nguồn" rules={[{ required: true }]}>
            <Select options={data.filter(d => d.status === 'Đang hoạt động').map(d => ({ label: `${d.bankName} (${d.accountNumber})`, value: d.key }))} />
          </Form.Item>
          <Form.Item name="toAccount" label="Tài khoản đích" rules={[{ required: true }]}>
            <Select options={data.filter(d => d.status === 'Đang hoạt động').map(d => ({ label: `${d.bankName} (${d.accountNumber})`, value: d.key }))} />
          </Form.Item>
          <Form.Item name="amount" label="Số tiền chuyển (VNĐ)" rules={[{ required: true, message: 'Nhập số tiền' }]}>
            <Input type="number" min={1} step={1} />
          </Form.Item>
          <Form.Item name="note" label="Nội dung điều chuyển" rules={[{ required: true }]}>
            <Input.TextArea rows={2} />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
            <Button onClick={() => setTransferModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={transferring} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Xác nhận ghi sổ điều chuyển
            </Button>
          </div>
        </Form>
      </Modal>
      <div style={{ marginTop: 20 }}>
        <TermDeposits1281Panel />
      </div>
    </div>
  );
};
