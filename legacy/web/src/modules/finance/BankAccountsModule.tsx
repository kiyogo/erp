import React, { useState, useEffect, useRef } from 'react';
import {
  useLocation } from 'react-router-dom';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  BankOutlined,
  SwapOutlined,
  UploadOutlined,
  CheckOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { FileUploadDialog } from '../../components/FileUploadDialog';
import { Modal, Form, Input, Select, Button, message, Card, Tag, Alert } from '../../custom-ui';
import { financeBankAccountsApi, FinanceBankAccount, financeBankStatementMatchesApi, financeBankStatementsApi, FinanceBankStatement, FinanceBankStatementMatchEvent, financeCashApi, FinanceCashTransaction, financeTransfersApi, systemApi } from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';
import { bankStatementLineFingerprint, ImportedBankStatementLine, parseBankStatementFile } from './bankStatementImport';
import { BANK_STATEMENT_CLASSIFICATIONS, BankStatementClassification, BankStatementMatchEvent, getActiveBankStatementMatches, getBankStatementMatchCandidates, statementCounterAccounts, STATEMENT_POSTING_RULES, summarizeBankStatementReconciliation } from './bankStatementReconciliation';
import { BankGatewayPanel } from './BankGatewayPanel';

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
  const currentPath = location.pathname.replace(/^\/admin/, '');

  const isTransactions = currentPath === '/finance/cash/bank/transactions';
  const isStatements = currentPath === '/finance/cash/bank/statements';
  const isEBanking = currentPath === '/finance/cash/bank/e-banking';
  const isAccounts = !isTransactions && !isStatements && !isEBanking;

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
  const [statementPreview, setStatementPreview] = useState<{ fileName: string; fileHash: string; lines: ImportedBankStatementLine[] } | null>(null);
  const [statementAccountId, setStatementAccountId] = useState('');
  const [statementCurrency, setStatementCurrency] = useState('VND');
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

  useEffect(() => {
    void loadData();
  }, []);

  const completedBankTransactions = transactions.filter((item) => item.status === 'Đã hoàn thành');
  const ledgerBalance = completedBankTransactions.reduce((sum, item) => sum + (item.type === 'Thu' ? item.amount : -item.amount), 0);
  const totalBalanceByCurrency = data.reduce((totals, item) => {
    const currency = item.currency || 'VND';
    totals.set(currency, (totals.get(currency) || 0) + (item.currentBalance ?? item.balance));
    return totals;
  }, new Map<string, number>());
  const importedStatementLines = statementImports.reduce((sum, statement) => sum + statement.lines.length, 0);
  const activeStatementMatchState = getActiveBankStatementMatches(statementMatchEvents);
  const statementSummaries = statementImports.map((statement) => summarizeBankStatementReconciliation(statement, transactions, statementMatchEvents, data, activeStatementMatchState));
  const statementSummaryByKey = new Map(statementImports.map((statement, index) => [statement.key, statementSummaries[index]]));
  const reconciledStatementCount = statementSummaries.filter((summary) => summary.reconciled).length;
  const unmatchedStatementLineCount = statementSummaries.reduce((sum, summary) => sum + summary.unmatchedLineCount, 0);
  const outstandingStatementVoucherCount = statementSummaries.reduce((sum, summary) => sum + summary.outstandingVoucherCount, 0);

  useEffect(() => {
    if (!statementAccountId) setStatementAccountId(data.find((account) => account.status === 'Đang hoạt động')?.key || '');
  }, [data, statementAccountId]);

  const handleSaveBankAccount = async (values: any) => {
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
          manager: values.manager || '',
          openedAt: values.openedAt || '',
          closedAt: values.closedAt || '',
          notes: values.notes || '',
          status: values.status || editingAccount.status || 'Đang hoạt động',
        });
        message.success(`Đã cập nhật tài khoản ngân hàng: ${values.bankName}`);
      } else {
        const openingBalance = Number(values.balance);
        if (!Number.isSafeInteger(openingBalance) || openingBalance < 0) {
          message.error('Nhập số dư ban đầu thực tế bằng số nguyên không âm.');
          return;
        }
        await financeBankAccountsApi.create({
          ...values,
          balance: openingBalance,
          status: 'Đang hoạt động',
        });
        message.success(`Đã thêm tài khoản ngân hàng: ${values.bankName}`);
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
      message.success(`Đã ghi sổ điều chuyển nội bộ ${amt.toLocaleString('vi-VN')} ₫.`);
      setTransferModalOpen(false);
      transferForm.resetFields();
      await loadData();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể thực hiện chuyển tiền nội bộ.');
    } finally {
      transferPending.current = false;
      setTransferring(false);
    }
  };

  const handleStatementFiles = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    try {
      const parsed = await parseBankStatementFile(file);
      const lines = markStatementDuplicates(parsed.lines, statementAccountId, statementImports);
      setStatementPreview({ fileName: file.name, fileHash: parsed.fileHash, lines });
      setStatementCurrency('VND');
      setStatementOpeningBalance('');
      setStatementClosingBalance('');
    } catch (error: any) {
      message.error(error?.message || 'Không thể đọc tệp sao kê.');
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
        status: 'Đã nhập · chưa đối soát',
      });
      message.success(`Đã nhập ${statementPreview.lines.length} giao dịch từ sao kê. Chưa tạo bút toán kế toán.`);
      setStatementPreview(null);
      await loadData();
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
        ['Tài khoản', account ? `${account.bankName} · ${account.accountNumber}` : statement.bankAccountId],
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
        <span style={{ color: '#212121', display: 'flex', alignItems: 'center', gap: 6 }}>
          <BankOutlined style={{ color: '#009688' }} />
          {name}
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
      render: (holder: string) => <span style={{ color: '#374151', fontSize: 12.5 }}>{holder}</span>,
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
      render: (b: string) => <span style={{ color: '#757575' }}>{b}</span>,
    },
    {
      title: 'Số dư khả dụng',
      dataIndex: 'balance',
      key: 'balance',
      render: (val: number, record: FinanceBankAccount) => (
        <span style={{ fontSize: 14.5, color: '#2E7D32' }}>
          {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: record.currency || 'VND' }).format(record.currentBalance ?? val)}
        </span>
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
      width: 140,
      render: (_: unknown, record: FinanceBankAccount) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button
            onClick={() => {
              setEditingAccount(record);
              form.setFieldsValue(record);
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
      <FileUploadDialog open={statementPickerOpen} onClose={() => setStatementPickerOpen(false)} onSelect={(files) => { setStatementPickerOpen(false); void handleStatementFiles(files); }} title="Chọn sao kê ngân hàng" accept=".xlsx,.xls,.csv" confirmText="Xem trước sao kê" multiple={false} />
      <Modal
        title="Xem trước sao kê ngân hàng"
        open={Boolean(statementPreview)}
        onCancel={() => setStatementPreview(null)}
        footer={null}
        width={1180}
        style={{ top: 50, maxWidth: '96vw' }}
      >
        {statementPreview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Alert type="info" showIcon message="Dữ liệu chỉ được lưu để đối chiếu. Nhập sao kê không tạo giao dịch tiền gửi hoặc bút toán kế toán." />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              <div>
                <div style={{ marginBottom: 6 }}>Tài khoản ngân hàng</div>
                <Select
                  value={statementAccountId || undefined}
                  onChange={(accountId) => {
                    setStatementAccountId(accountId);
                    setStatementPreview((preview) => preview ? { ...preview, lines: markStatementDuplicates(preview.lines, accountId, statementImports) } : preview);
                  }}
                  placeholder="Chọn tài khoản"
                  options={data.filter((account) => account.status === 'Đang hoạt động').map((account) => ({ label: `${account.bankName} · ${account.accountNumber}`, value: account.key }))}
                  style={{ width: '100%' }}
                />
              </div>
              <div>
                <div style={{ marginBottom: 6 }}>Tiền tệ</div>
                <Select value={statementCurrency} onChange={setStatementCurrency} style={{ width: '100%' }} options={['VND', 'USD', 'EUR', 'JPY', 'CNY'].map((currency) => ({ label: currency, value: currency }))} />
              </div>
              <div>
                <div style={{ marginBottom: 6 }}>Số dư đầu kỳ</div>
                <Input type="number" value={statementOpeningBalance} onChange={(event) => setStatementOpeningBalance(event.target.value)} placeholder="Không bắt buộc" />
              </div>
              <div>
                <div style={{ marginBottom: 6 }}>Số dư cuối kỳ</div>
                <Input type="number" value={statementClosingBalance} onChange={(event) => setStatementClosingBalance(event.target.value)} placeholder="Không bắt buộc" />
              </div>
            </div>
            <div style={{ color: '#64748B' }}>
              Tệp: {statementPreview.fileName} · {statementPreview.lines.length.toLocaleString('vi-VN')} giao dịch · {statementPreview.lines.filter((line) => line.duplicate).length.toLocaleString('vi-VN')} dòng trùng
            </div>
            <div className="transparent-table-card">
              <KTable
                dataSource={statementPreview.lines.map((line, index) => ({ ...line, key: `${index}` }))}
                pagination={{ pageSize: 10 }}
                scroll={{ x: 1200 }}
                columns={[
                  { title: 'Ngày giao dịch', dataIndex: 'transactionDate', key: 'transactionDate' },
                  { title: 'Loại', dataIndex: 'direction', key: 'direction', render: (value: string) => value === 'Thu' ? 'Tiền vào' : 'Tiền ra' },
                  { title: 'Số tiền', dataIndex: 'amount', key: 'amount', render: (value: number) => value.toLocaleString('vi-VN') },
                  { title: 'Số dư', dataIndex: 'balance', key: 'balance', render: (value?: number) => value == null ? '—' : value.toLocaleString('vi-VN') },
                  { title: 'Nội dung', dataIndex: 'description', key: 'description' },
                  { title: 'Đối tác', dataIndex: 'counterparty', key: 'counterparty' },
                  { title: 'Mã tham chiếu', dataIndex: 'reference', key: 'reference' },
                  { title: 'Trùng', dataIndex: 'duplicate', key: 'duplicate', render: (value: boolean) => <Tag color={value ? 'warning' : 'default'}>{value ? 'Có' : 'Không'}</Tag> },
                ]}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setStatementPreview(null)}>Hủy</Button>
              <Button type="primary" loading={savingStatement} onClick={() => void saveStatement()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu sao kê</Button>
            </div>
          </div>
        )}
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
              <Alert
                type="info"
                showIcon
                message="Chỉ ghép với phiếu ngân hàng đã ghi sổ, cùng tài khoản, loại giao dịch, tiền tệ và số tiền chính xác."
                description="Việc ghép xác nhận dòng sao kê khớp với phiếu nội bộ; tự nó không tạo bút toán hoặc thay đổi trạng thái thanh toán. Dòng trùng không thể ghép. Dòng không có phiếu khớp (phí, lãi, khoản chưa rõ) dùng nút Ghi sổ để lập phiếu theo số liệu ngân hàng; khoản chưa rõ nguyên nhân ghi tạm vào 1388 hoặc 3388."
              />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, color: '#475569' }}>
                <span>Tệp: {statement.fileName}</span>
                <Tag color={summary.reconciled ? 'success' : summary.status.includes('Lệch') ? 'error' : 'warning'}>{summary.status}</Tag>
                <span>Đã ghép: {summary.matchedLineCount}</span>
                <span>Chưa ghép: {summary.unmatchedLineCount}</span>
                {summary.classifiedUnmatchedCount > 0 && <span>Đã phân loại nhưng chưa ghép: {summary.classifiedUnmatchedCount}</span>}
                <span>Dòng trùng: {summary.duplicateLineCount}</span>
                <span>Phiếu đã ghi sổ ngoài sao kê trong khoảng ngày: {summary.outstandingVoucherCount}</span>
                {summary.balanceDifference !== null && <span>Kiểm tra số dư đầu + phát sinh − cuối kỳ: {summary.balanceDifference.toLocaleString('vi-VN')} {statement.currency}</span>}
              </div>
              <div className="transparent-table-card">
                <KTable
                  dataSource={statement.lines}
                  pagination={{ pageSize: 10 }}
                  scroll={{ x: 1500 }}
                  columns={[
                    { title: 'Ngày', dataIndex: 'transactionDate', key: 'transactionDate' },
                    { title: 'Loại', dataIndex: 'direction', key: 'direction' },
                    { title: 'Số tiền', dataIndex: 'amount', key: 'amount', render: (value: number) => value.toLocaleString('vi-VN') },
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
                      if (line.duplicate) return '—';
                      if (match) return <Button onClick={() => void unmatchStatementLine(statement, line, match)}>Bỏ ghép</Button>;
                      const candidates = getBankStatementMatchCandidates(line, statement, transactions, statementMatchEvents, data, activeStatementMatchState);
                      const selectionKey = `${statement.key}|${line.key}`;
                      return (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Select
                            value={selectedVoucherByLine[selectionKey] || undefined}
                            placeholder={candidates.length ? 'Chọn phiếu đã ghi sổ' : 'Không có phiếu khớp chính xác'}
                            options={candidates.map((transaction) => ({ label: `${transaction.code} · ${transaction.date} · ${transaction.recipientOrPayer}`, value: transaction.key }))}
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
              <Alert type="info" showIcon message={`${line.transactionDate} · ${line.direction === 'Thu' ? 'Tiền vào' : 'Tiền ra'} ${line.amount.toLocaleString('vi-VN')} ₫${line.description ? ` · ${line.description}` : ''}`}
                description={`Hệ thống lập ${line.direction === 'Thu' ? 'phiếu thu Nợ 112 Có tài khoản đối ứng' : 'phiếu chi Nợ tài khoản đối ứng Có 112'} đã ghi sổ cái theo số liệu ngân hàng và ghép với dòng này.`} />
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
                <Select showSearch options={options.map((account) => ({ value: account.code, label: `${account.code} · ${account.name}` }))} placeholder="Chọn tài khoản chi tiết" />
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
      {/* KPI Total Balance */}
      <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 16, marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 12.5, color: '#64748B', fontWeight: 500 }}>Tổng số dư tiền gửi tất cả tài khoản ngân hàng</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#009688', marginTop: 4 }}>
            {[...totalBalanceByCurrency].map(([currency, amount]) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency }).format(amount)).join(' · ')}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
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
            <Button icon={<DownloadOutlined />} onClick={() => downloadFile('So_tien_gui.xlsx', generateValidXlsxBlob([
              ['Mã chứng từ', 'Tài khoản', 'Loại', 'Số tiền (VNĐ)', 'Đối tác', 'Nội dung', 'Ngày', 'Trạng thái'],
              ...transactions.filter(item => !searchText || [item.code, item.account, item.recipientOrPayer, item.category].some(value => value.toLowerCase().includes(searchText.toLowerCase())))
                .map(item => [item.code, item.account, item.type, item.amount, item.recipientOrPayer, item.category, item.date, item.status]),
            ]))}>
              Xuất sổ tiền gửi
            </Button>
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
                { title: 'Tài khoản ngân hàng', dataIndex: 'account', key: 'account', render: (acc: string) => <strong>{acc}</strong> },
                { title: 'Loại GD', dataIndex: 'type', key: 'type', render: (t: string) => <Tag color={t === 'Thu' ? 'success' : 'error'}>{t === 'Thu' ? 'Thu tiền vào' : 'Chi tiền ra'}</Tag> },
                { title: 'Số tiền', dataIndex: 'amount', key: 'amount', render: (val: number, r: FinanceCashTransaction) => <strong style={{ color: r.type === 'Thu' ? '#16A34A' : '#DC2626', fontSize: 13.5 }}>{r.type === 'Thu' ? '+' : '-'}{val.toLocaleString('vi-VN')} ₫</strong> },
                { title: 'Đối tác / Người thụ hưởng', dataIndex: 'recipientOrPayer', key: 'recipientOrPayer', render: (p: string) => <span style={{ color: '#1E293B', fontWeight: 500 }}>{p}</span> },
                { title: 'Nội dung giao dịch', dataIndex: 'category', key: 'category' },
                { title: 'Ngày hạch toán', dataIndex: 'date', key: 'date', render: (d: string) => <span style={{ fontSize: 12, color: '#64748B' }}>{d}</span> },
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
            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12.5, color: '#64748B', fontWeight: 600 }}>Phát sinh theo sổ thu/chi ngân hàng</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>
                {ledgerBalance.toLocaleString('vi-VN')} ₫
              </div>
            </div>
            <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12.5, color: '#166534', fontWeight: 600 }}>Sao kê đã nhập</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#16A34A', marginTop: 4 }}>{statementImports.length} tệp · {importedStatementLines} giao dịch</div>
            </div>
            <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12.5, color: '#1E40AF', fontWeight: 600 }}>Tiến độ đối soát</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#2563EB', marginTop: 4 }}>
                {statementImports.length ? `${reconciledStatementCount}/${statementImports.length} tệp hoàn tất` : 'Chưa có sao kê'}
              </div>
              <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>{unmatchedStatementLineCount} dòng và {outstandingStatementVoucherCount} phiếu chưa ghép</div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Sao kê đã nhập</h3>
            <Button icon={<UploadOutlined />} onClick={() => setStatementPickerOpen(true)}>
              Tải lên sao kê ngân hàng
            </Button>
          </div>

          <Alert type="info" showIcon message="Chưa có kết nối API ngân hàng đã xác minh. Sao kê CSV, XLS hoặc XLSX được đối chiếu với phiếu ngân hàng đã ghi sổ; ghép sao kê chỉ xác nhận đối chiếu; dòng chưa có phiếu (phí, lãi, khoản chưa rõ) dùng nút Ghi sổ trong màn Đối soát để lập phiếu theo số liệu ngân hàng." />
          <div className="transparent-table-card">
            <KTable
              dataSource={statementImports.map((statement) => ({ ...statement, key: statement.key }))}
              columns={[
                { title: 'Tài khoản ngân hàng', dataIndex: 'bankAccountId', key: 'bankAccountId', render: (value: string) => { const account = data.find((item) => item.key === value); return account ? `${account.bankName} · ${account.accountNumber}` : 'Tài khoản không còn hoạt động'; } },
                { title: 'Tệp sao kê', dataIndex: 'fileName', key: 'fileName' },
                { title: 'Giao dịch', dataIndex: 'lines', key: 'lineCount', render: (lines: FinanceBankStatement['lines']) => lines.length.toLocaleString('vi-VN') },
                { title: 'Dòng trùng', dataIndex: 'lines', key: 'duplicates', render: (lines: FinanceBankStatement['lines']) => lines.filter((line) => line.duplicate).length.toLocaleString('vi-VN') },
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

      {/* VIEW 4: E-BANKING (Tích hợp & Kết nối Ngân hàng điện tử) */}
      {isEBanking && <BankGatewayPanel />}

      {/* Modal Add / Edit Bank Account */}
      <Modal
        title={editingAccount ? `Cập nhật tài khoản ${editingAccount.accountNumber}` : 'Thêm tài khoản ngân hàng doanh nghiệp mới'}
        open={modalOpen}
        onCancel={() => { setModalOpen(false); setEditingAccount(null); }}
        footer={null}
        width={500}
      >
        <Form form={form} layout="vertical" onFinish={handleSaveBankAccount} style={{ marginTop: 16 }}>
          <Form.Item name="bankName" label="Tên ngân hàng" rules={[{ required: true, message: 'Nhập tên ngân hàng' }]}>
            <Input placeholder="Ví dụ: Ngân hàng TMCP Ngoại Thương VN" />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="bankCode" label="Mã ngân hàng">
              <Input placeholder="Mã do ngân hàng cung cấp" />
            </Form.Item>
            <Form.Item name="currency" label="Tiền tệ" initialValue="VND" rules={[{ required: true, message: 'Chọn tiền tệ của tài khoản.' }]}>
              <Select options={['VND', 'USD', 'EUR', 'JPY', 'CNY', 'GBP', 'AUD', 'CAD', 'SGD', 'CHF', 'KRW', 'THB'].map((currency) => ({ label: currency, value: currency }))} />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="accountNumber" label="Số tài khoản" rules={[{ required: true, message: 'Nhập số tài khoản' }]}>
              <Input placeholder="0011 0042 8888" />
            </Form.Item>
            <Form.Item name="balance" label="Số dư ban đầu (VNĐ)" rules={[{ required: !editingAccount, message: 'Nhập số dư ban đầu thực tế.' }]}>
              <Input type="number" min={0} step={1} disabled={Boolean(editingAccount)} placeholder="Nhập theo số dư thực tế" />
            </Form.Item>
          </div>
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
          <Form.Item name="accountHolder" label="Tên chủ tài khoản" rules={[{ required: true, whitespace: true, message: 'Nhập tên chủ tài khoản theo hồ sơ ngân hàng.' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="legalEntity" label="Pháp nhân sở hữu" rules={[{ required: true, whitespace: true, message: 'Nhập tên pháp nhân sở hữu tài khoản.' }]}>
            <Input placeholder="Tên pháp nhân theo hồ sơ doanh nghiệp" />
          </Form.Item>
          <Form.Item name="branch" label="Chi nhánh mở tài khoản">
            <Input />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="ledgerAccountCode" label="Mã tài khoản sổ cái">
              <Input placeholder="Ví dụ: 1121" />
            </Form.Item>
            <Form.Item name="manager" label="Người quản lý">
              <Input placeholder="Người phụ trách tài khoản" />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="openedAt" label="Ngày mở tài khoản">
              <Input type="date" />
            </Form.Item>
            <Form.Item name="closedAt" label="Ngày đóng tài khoản">
              <Input type="date" />
            </Form.Item>
          </div>
          <Form.Item name="notes" label="Ghi chú">
            <Input maxLength={1000} placeholder="Thông tin bổ sung" />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
            <Button onClick={() => { setModalOpen(false); setEditingAccount(null); }}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              {editingAccount ? 'Lưu cập nhật' : 'Thêm tài khoản'}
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
    </div>
  );
};
