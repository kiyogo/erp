import React, { useEffect, useRef, useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  SwapOutlined,
  BankOutlined,
  CheckCircleOutlined,
  ArrowRightOutlined,
  EyeOutlined,
  AuditOutlined,
  PrinterOutlined,
  DollarOutlined,
  ClockCircleOutlined,
  EditOutlined,
} from '@ant-design/icons';
import { BankLogoBadge, getBankLogoUrl } from '../../components/BrandLogo';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Card, Tooltip, DatePicker } from '../../custom-ui';
import { financeTransfersApi, taxHubApi, type FinanceInternalTransfer, type FinanceTransferAccount, type TaxHubBankTx } from '../../api/endpoints';
import { emitLocalDomainInvalidation } from '../../services/domainEvents';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';

export type EnterpriseInternalTransferRecord = FinanceInternalTransfer;

const statementMethod = 'Đối chiếu sao kê';
const isReceipt = (item: FinanceInternalTransfer) => item.executionStatus === 'statement_received';
const transferStatus = (item: FinanceInternalTransfer) => {
  if (item.status === 'Đã hủy' || isReceipt(item)) return item.status;
  return item.ledgerRecorded ? 'Đã ghi sổ nội bộ' : 'Chưa đối chiếu sổ quỹ';
};

const suggestWithdrawnAt = (item: FinanceInternalTransfer) => {
  if (item.withdrawnAt) return String(item.withdrawnAt).slice(0, 16).replace(' ', 'T');
  const match = /lúc\s+(\d{1,2})[:h](\d{2})/i.exec(String(item.purpose || ''));
  if (match) {
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return `${item.transferDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  }
  const hhmm = String(item.time || '00:00').slice(0, 5);
  return `${item.transferDate}T${/^\d{2}:\d{2}$/.test(hhmm) ? hhmm : '00:00'}`;
};

const formatDateTimeText = (value?: string) => (value ? String(value).replace('T', ' ').slice(0, 16) : '');

const INITIAL_TRANSFERS: EnterpriseInternalTransferRecord[] = [];

type BankTxWithAccount = TaxHubBankTx & { bankAccountId?: string };

const extractAccountNum = (name: string) => {
  const m = /\(([^)]+)\)\s*$/.exec(String(name || '').trim());
  return m ? m[1].trim().toLowerCase() : '';
};

const txBelongsToAccount = (tx: BankTxWithAccount, account: FinanceTransferAccount | undefined) => {
  if (!account || account.source !== 'bank') return false;
  const txAccId = String(tx.bankAccountId || '').trim();
  if (txAccId) return txAccId === account.key;
  const accNum = extractAccountNum(account.name);
  return Boolean(accNum && String(tx.accountNumber || '').trim().toLowerCase() === accNum);
};

export const InternalTransferModule: React.FC = () => {
  const [data, setData] = useState<EnterpriseInternalTransferRecord[]>(INITIAL_TRANSFERS);
  const [accounts, setAccounts] = useState<FinanceTransferAccount[]>([]);
  const [allBankTxs, setAllBankTxs] = useState<BankTxWithAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const requestId = useRef('');
  const pending = useRef(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [response, bankRes] = await Promise.all([
        financeTransfersApi.getAll(),
        taxHubApi.listBankTransactions({ limit: 'all' }).catch(() => ({ data: { data: [] as BankTxWithAccount[] } })),
      ]);
      setData(response.data.data);
      setAccounts(response.data.accounts);
      setAllBankTxs(Array.isArray(bankRes.data?.data) ? bankRes.data.data : []);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không tải được sổ điều chuyển nội bộ.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [statementMode, setStatementMode] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTransfer, setEditingTransfer] = useState<EnterpriseInternalTransferRecord | null>(null);
  const [form] = Form.useForm();
  const [selectedSourceAccount, setSelectedSourceAccount] = useState('');
  const [selectedDestAccount, setSelectedDestAccount] = useState('');
  const [selectedSourceTxId, setSelectedSourceTxId] = useState('');
  const [selectedDestTxId, setSelectedDestTxId] = useState('');
  const [watchedFee, setWatchedFee] = useState('0');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const usedDestBankTxIdMap = new Map<string, string>();
  const usedDestBankRefMap = new Map<string, string>();
  const usedSourceBankTxIdMap = new Map<string, string>();
  for (const item of data) {
    if (item.status === 'Đã hủy' || (editingTransfer && item.key === editingTransfer.key)) continue;
    if (item.bankTxId) usedDestBankTxIdMap.set(item.bankTxId, item.sourceReference || item.transferCode);
    if (item.bankReference) usedDestBankRefMap.set(item.bankReference.trim().toUpperCase(), item.sourceReference || item.transferCode);
    if (item.sourceBankTxId) usedSourceBankTxIdMap.set(item.sourceBankTxId, item.sourceReference || item.transferCode);
  }

  const activeAccounts = accounts.filter((a) => a.status === 'Đang hoạt động');
  const sourceAccountObj = accounts.find((a) => a.key === selectedSourceAccount);
  const destAccountObj = accounts.find((a) => a.key === selectedDestAccount);
  const feeNum = Math.max(0, Number.isSafeInteger(Number(watchedFee)) ? Number(watchedFee) : 0);

  const rawSourceOutTxs = allBankTxs
    .filter((tx) => tx.transferType === 'out' && txBelongsToAccount(tx, sourceAccountObj))
    .sort((a, b) => String(b.transactionDate || '').localeCompare(String(a.transactionDate || '')));
  const rawDestInTxs = allBankTxs
    .filter((tx) => tx.transferType === 'in' && txBelongsToAccount(tx, destAccountObj))
    .sort((a, b) => String(b.transactionDate || '').localeCompare(String(a.transactionDate || '')));

  const selectedSourceTx = rawSourceOutTxs.find((tx) => tx.id === selectedSourceTxId) || null;
  const selectedDestTx = rawDestInTxs.find((tx) => tx.id === selectedDestTxId) || null;

  const sourceMatchesDest = (tx: BankTxWithAccount) => {
    if (!selectedDestTx) return true;
    const srcAmt = Math.round(Number(tx.amount || 0));
    const dstAmt = Math.round(Number(selectedDestTx.amount || 0));
    return srcAmt === dstAmt || (feeNum > 0 && srcAmt === dstAmt + feeNum);
  };
  const destMatchesSource = (tx: BankTxWithAccount) => {
    if (!selectedSourceTx) return true;
    const srcAmt = Math.round(Number(selectedSourceTx.amount || 0));
    const dstAmt = Math.round(Number(tx.amount || 0));
    return dstAmt === srcAmt || (feeNum > 0 && dstAmt + feeNum === srcAmt);
  };

  const filteredSourceOutTxs = rawSourceOutTxs.filter(sourceMatchesDest);
  const filteredDestInTxs = rawDestInTxs.filter(destMatchesSource);

  const formatTxOption = (tx: BankTxWithAccount, side: 'source' | 'dest') => {
    const ref = String(tx.referenceCode || '').trim() || tx.id.slice(0, 8);
    const refUpper = ref.toUpperCase();
    const usedBy = side === 'dest'
      ? (usedDestBankTxIdMap.get(tx.id) || usedDestBankRefMap.get(refUpper))
      : usedSourceBankTxIdMap.get(tx.id);
    const isMatchedEvent = side === 'dest' && (Boolean(tx.matchedEventId) || tx.reconcileStatus === 'ignored');
    const dateStr = String(tx.transactionDate || '').replace('T', ' ').slice(0, 16);
    const amtStr = `${Math.round(Number(tx.amount || 0)).toLocaleString('vi-VN')} ₫`;
    const contentStr = String(tx.content || '').trim();
    const tagText = usedBy ? ` [Đã gắn ${usedBy}]` : isMatchedEvent ? ' [Đã đối soát]' : '';
    return {
      value: tx.id,
      disabled: Boolean(usedBy) || isMatchedEvent,
      label: `${dateStr} | ${amtStr} | ${ref}${contentStr ? ` | ${contentStr}` : ''}${tagText}`,
      searchText: `${ref} ${dateStr} ${Math.round(Number(tx.amount || 0))} ${contentStr}`,
    };
  };

  const sourceStatementOptions = filteredSourceOutTxs.map((tx) => formatTxOption(tx, 'source'));
  const destStatementOptions = filteredDestInTxs.map((tx) => formatTxOption(tx, 'dest'));

  const availableSourceCount = sourceStatementOptions.filter((o) => !o.disabled).length;
  const availableDestCount = destStatementOptions.filter((o) => !o.disabled).length;

  const sourceMismatchError = statementMode && selectedSourceAccount
    ? (selectedDestTx && availableSourceCount === 0
        ? `Không có dòng tiền ra nào ở ${sourceAccountObj?.name || 'tài khoản nguồn'} khớp ${Math.round(Number(selectedDestTx.amount || 0)).toLocaleString('vi-VN')} ₫${feeNum > 0 ? ` (hoặc ${(Math.round(Number(selectedDestTx.amount || 0)) + feeNum).toLocaleString('vi-VN')} ₫)` : ''}. Vào Sao kê tài khoản để tạo hoặc nhập tệp.`
        : (!selectedDestTx && rawSourceOutTxs.length === 0
            ? `${sourceAccountObj?.name || 'Tài khoản nguồn'} chưa có dòng tiền ra nào trên sao kê. Vào Sao kê tài khoản để tạo hoặc nhập tệp.`
            : ''))
    : '';
  const destMismatchError = statementMode && selectedDestAccount
    ? (selectedSourceTx && availableDestCount === 0
        ? `Không có dòng tiền vào nào ở ${destAccountObj?.name || 'tài khoản đích'} khớp ${Math.round(Number(selectedSourceTx.amount || 0)).toLocaleString('vi-VN')} ₫${feeNum > 0 ? ` (hoặc ${Math.max(0, Math.round(Number(selectedSourceTx.amount || 0)) - feeNum).toLocaleString('vi-VN')} ₫)` : ''}. Vào Sao kê tài khoản để tạo hoặc nhập tệp.`
        : (!selectedSourceTx && rawDestInTxs.length === 0
            ? `${destAccountObj?.name || 'Tài khoản đích'} chưa có dòng tiền vào nào trên sao kê. Vào Sao kê tài khoản để tạo hoặc nhập tệp.`
            : ''))
    : '';

  const handleSelectSourceTx = (txId: string) => {
    setSelectedSourceTxId(txId);
    setFormErrors((prev) => ({ ...prev, sourceTx: '', pair: '' }));
    const picked = rawSourceOutTxs.find((t) => t.id === txId);
    if (!picked) return;
    if (selectedDestTx && Math.round(Number(picked.amount || 0)) !== Math.round(Number(selectedDestTx.amount || 0)) && !(feeNum > 0 && Math.round(Number(selectedDestTx.amount || 0)) + feeNum === Math.round(Number(picked.amount || 0)))) {
      setSelectedDestTxId('');
    }
    if (!String(form.getFieldValue('purpose') || '').trim() && picked.content) {
      form.setFieldsValue({ purpose: String(picked.content).trim() });
    }
  };

  const handleSelectDestTx = (txId: string) => {
    setSelectedDestTxId(txId);
    setFormErrors((prev) => ({ ...prev, destTx: '', pair: '' }));
    const picked = rawDestInTxs.find((t) => t.id === txId);
    if (!picked) return;
    if (selectedSourceTx && Math.round(Number(selectedSourceTx.amount || 0)) !== Math.round(Number(picked.amount || 0)) && !(feeNum > 0 && Math.round(Number(picked.amount || 0)) + feeNum === Math.round(Number(selectedSourceTx.amount || 0)))) {
      setSelectedSourceTxId('');
    }
    if (!String(form.getFieldValue('purpose') || '').trim() && picked.content) {
      form.setFieldsValue({ purpose: String(picked.content).trim() });
    }
  };

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState<EnterpriseInternalTransferRecord | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchCommonFee, setBatchCommonFee] = useState('');
  const [batchRows, setBatchRows] = useState<Array<{
    key: string;
    sourceReference: string;
    sourceAccount: string;
    amount: number;
    transferDate: string;
    time: string;
    withdrawnAt: string;
    fee: string;
  }>>([]);

  const totalTransferred = data.filter((d) => d.ledgerRecorded && d.status === 'Thành công').reduce((sum, item) => sum + item.amount, 0);
  const totalFees = data.filter(d => (d.ledgerRecorded || Boolean(d.withdrawnAt)) && d.status !== 'Đã hủy').reduce((sum, item) => sum + Number(item.fee || 0), 0);
  const pendingCount = data.filter((d) => d.status === 'Đang chuyển').length;

  const openBatchWithdrawalModal = (targets: EnterpriseInternalTransferRecord[]) => {
    setBatchCommonFee('');
    setBatchRows(targets.map((item) => ({
      key: item.key,
      sourceReference: item.sourceReference || item.transferCode,
      sourceAccount: item.sourceAccount,
      amount: Number(item.amount || 0),
      transferDate: item.transferDate,
      time: String(item.time || '23:59').slice(0, 5),
      withdrawnAt: suggestWithdrawnAt(item),
      fee: item.fee > 0 ? String(item.fee) : (item.withdrawnAt ? '0' : ''),
    })));
    setBatchModalOpen(true);
  };

  const applyCommonFeeToBatch = () => {
    const clean = batchCommonFee.trim();
    if (!clean) {
      message.warning('Nhập số tiền phí muốn áp dụng cho tất cả lệnh.');
      return;
    }
    const feeNum = Number(clean);
    if (!Number.isSafeInteger(feeNum) || feeNum < 0) {
      message.error('Phí rút tiền phải là số nguyên không âm.');
      return;
    }
    setBatchRows((prev) => prev.map((row) => ({ ...row, fee: String(feeNum) })));
  };

  const handleBatchSaveWithdrawals = async () => {
    if (pending.current || !batchRows.length) return;
    const payloadItems: Array<{ key: string; withdrawnAt: string; fee: number }> = [];
    for (const row of batchRows) {
      const withdrawnAt = String(row.withdrawnAt || '').trim();
      const feeText = String(row.fee ?? '').trim();
      const fee = Number(feeText);
      if (!withdrawnAt) {
        message.error(`Vui lòng chọn thời điểm rút tiền cho lệnh ${row.sourceReference}.`);
        return;
      }
      if (feeText === '' || !Number.isSafeInteger(fee) || fee < 0) {
        message.error(`Phí rút tiền của lệnh ${row.sourceReference} phải là số nguyên không âm.`);
        return;
      }
      payloadItems.push({ key: row.key, withdrawnAt, fee });
    }
    pending.current = true;
    setSaving(true);
    try {
      const response = await financeTransfersApi.batchUpdateWithdrawals(payloadItems);
      setBatchModalOpen(false);
      await loadData();
      emitLocalDomainInvalidation(['bank', 'cash', 'overviews']);
      const totalFeesUpdated = (response.data.transfers || []).reduce((s, t) => s + Number(t.fee || 0), 0);
      message.success(`Đã cập nhật đồng thời ${payloadItems.length} lệnh (tổng phí ${totalFeesUpdated.toLocaleString('vi-VN')} ₫).`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể cập nhật hàng loạt thông tin rút tiền.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const openEditTransferModal = (record: EnterpriseInternalTransferRecord) => {
    setEditingTransfer(record);
    const receiptMode = isReceipt(record);
    setStatementMode(receiptMode);
    const srcId = record.sourceAccountId || '';
    const dstId = record.destinationAccountId || '';
    setSelectedSourceAccount(srcId);
    setSelectedDestAccount(dstId);
    const matchedSrc = allBankTxs.find((t) =>
      t.transferType === 'out'
      && (t.id === record.sourceBankTxId
        || (record.sourceReference && String(t.referenceCode || '').trim().toUpperCase() === record.sourceReference.trim().toUpperCase())),
    );
    const matchedDst = allBankTxs.find((t) =>
      t.transferType === 'in'
      && (t.id === record.bankTxId
        || (record.bankReference && String(t.referenceCode || '').trim().toUpperCase() === record.bankReference.trim().toUpperCase())),
    );
    setSelectedSourceTxId(matchedSrc?.id || '');
    setSelectedDestTxId(matchedDst?.id || '');
    const initFee = String(record.fee ?? 0);
    setWatchedFee(initFee);
    setFormErrors({});
    form.resetFields();
    form.setFieldsValue({
      sourceAccount: srcId,
      destinationAccount: dstId,
      amount: record.amount,
      transferMethod: record.transferMethod,
      fee: record.fee ?? 0,
      purpose: record.purpose || '',
      transferDate: record.transferDate || '',
    });
    setModalOpen(true);
  };

  const openCreateTransferModal = () => {
    setEditingTransfer(null);
    setStatementMode(true);
    setSelectedSourceAccount('');
    setSelectedDestAccount('');
    setSelectedSourceTxId('');
    setSelectedDestTxId('');
    setWatchedFee('0');
    setFormErrors({});
    form.resetFields();
    requestId.current = crypto.randomUUID();
    form.setFieldsValue({
      transferMethod: statementMethod,
      fee: 0,
      transferDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
    });
    setModalOpen(true);
  };

  const handleSaveTransfer = async (values: any) => {
    if (pending.current) return;
    const errs: Record<string, string> = {};
    const srcId = String(values.sourceAccount || selectedSourceAccount || '').trim();
    const dstId = String(values.destinationAccount || selectedDestAccount || '').trim();
    if (!srcId) errs.sourceAccount = 'Vui lòng chọn tài khoản nguồn.';
    if (!dstId) errs.destinationAccount = 'Vui lòng chọn tài khoản đích.';
    if (srcId && dstId && srcId === dstId) errs.destinationAccount = 'Tài khoản nguồn và tài khoản đích không được trùng nhau.';

    const feeRaw = values.fee === '' || values.fee === undefined || values.fee === null ? 0 : Number(values.fee);
    if (!Number.isSafeInteger(feeRaw) || feeRaw < 0) {
      errs.fee = 'Phí chuyển phải là số nguyên không âm.';
    }

    const canEditProtected = !editingTransfer || isReceipt(editingTransfer);
    if (statementMode && canEditProtected) {
      if (!selectedSourceTx) errs.sourceTx = 'Vui lòng chọn dòng sao kê tiền ra của tài khoản nguồn.';
      if (!selectedDestTx) errs.destTx = 'Vui lòng chọn dòng sao kê tiền vào của tài khoản đích.';
      if (selectedSourceTx && selectedDestTx) {
        const srcAmt = Math.round(Number(selectedSourceTx.amount || 0));
        const dstAmt = Math.round(Number(selectedDestTx.amount || 0));
        if (srcAmt !== dstAmt && !(feeRaw > 0 && srcAmt === dstAmt + feeRaw)) {
          errs.pair = `Số tiền không khớp: nguồn ${srcAmt.toLocaleString('vi-VN')} ₫, đích ${dstAmt.toLocaleString('vi-VN')} ₫${feeRaw > 0 ? `, phí ${feeRaw.toLocaleString('vi-VN')} ₫` : ''}.`;
        }
      }
    } else if (!statementMode && canEditProtected) {
      const amount = Number(values.amount);
      if (!Number.isSafeInteger(amount) || amount <= 0) errs.amount = 'Vui lòng nhập số tiền nguyên dương.';
      if (!values.transferDate) errs.transferDate = 'Vui lòng chọn ngày thực hiện giao dịch.';
    }

    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      message.error(Object.values(errs)[0]);
      return;
    }
    setFormErrors({});

    const finalAmount = statementMode && selectedDestTx
      ? Math.round(Number(selectedDestTx.amount || 0))
      : Number(values.amount);
    const finalDate = statementMode && selectedDestTx
      ? String(selectedDestTx.transactionDate || '').slice(0, 10)
      : String(values.transferDate || '');
    const finalSourceRef = statementMode && selectedSourceTx
      ? String(selectedSourceTx.referenceCode || selectedSourceTx.id).trim().toUpperCase()
      : '';
    const finalBankRef = statementMode && selectedDestTx
      ? String(selectedDestTx.referenceCode || '').trim().toUpperCase()
      : '';
    const finalWithdrawnAt = statementMode && selectedSourceTx
      ? String(selectedSourceTx.transactionDate || '').slice(0, 16).replace(' ', 'T')
      : '';
    const finalPurpose = String(values.purpose || '').trim()
      || (statementMode ? String(selectedDestTx?.content || selectedSourceTx?.content || 'Chuyển tiền nội bộ').trim() : '');

    if (!finalPurpose) {
      setFormErrors({ purpose: 'Vui lòng nhập ghi chú.' });
      message.error('Vui lòng nhập ghi chú.');
      return;
    }

    pending.current = true;
    setSaving(true);
    try {
      if (editingTransfer) {
        const response = await financeTransfersApi.update(editingTransfer.key, {
          sourceAccountId: srcId,
          destinationAccountId: dstId,
          amount: finalAmount,
          fee: feeRaw,
          transferDate: finalDate,
          transferMethod: values.transferMethod,
          ...(statementMode ? {
            sourceReference: finalSourceRef,
            bankReference: finalBankRef,
            sourceBankTxId: selectedSourceTx?.id,
            withdrawnAt: finalWithdrawnAt,
          } : {}),
          purpose: finalPurpose,
        });
        if (selectedTransfer?.key === editingTransfer.key) setSelectedTransfer(response.data.transfer);
        message.success(`Đã cập nhật lệnh ${response.data.transfer.sourceReference || response.data.transfer.transferCode}.`);
      } else {
        requestId.current ||= crypto.randomUUID();
        const response = await financeTransfersApi.create({
          requestId: requestId.current,
          sourceAccountId: srcId,
          destinationAccountId: dstId,
          amount: finalAmount,
          fee: feeRaw,
          transferDate: finalDate,
          transferMethod: values.transferMethod,
          ...(statementMode ? {
            sourceReference: finalSourceRef,
            bankReference: finalBankRef,
            sourceBankTxId: selectedSourceTx?.id,
            withdrawnAt: finalWithdrawnAt,
          } : {}),
          purpose: finalPurpose,
        });
        message.success(isReceipt(response.data.transfer) ? 'Đã lưu lệnh đối chiếu sao kê.' : `Đã ghi sổ điều chuyển nội bộ: ${response.data.transfer.transferCode}`);
      }
      setModalOpen(false);
      setEditingTransfer(null);
      form.resetFields();
      await loadData();
      emitLocalDomainInvalidation(['bank', 'cash', 'alerts', 'overviews']);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu lệnh điều chuyển.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!selectedTransfer || pending.current) return;
    if (!cancelReason.trim()) { message.error('Vui lòng nhập lý do hủy.'); return; }
    pending.current = true;
    setSaving(true);
    try {
      const response = await financeTransfersApi.cancel(selectedTransfer.key, cancelReason);
      setSelectedTransfer(response.data.transfer);
      setCancelModalOpen(false);
      await loadData();
      emitLocalDomainInvalidation(['bank', 'cash', 'overviews']);
      message.success(isReceipt(selectedTransfer) ? 'Đã hủy lệnh đối chiếu. Giữ nguyên sao kê và chứng từ gốc.' : 'Đã hủy đồng thời các chứng từ của lệnh điều chuyển.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể hủy lệnh điều chuyển.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const handlePrint = () => {
    if (!selectedTransfer) return;
    const popup = window.open('', '_blank');
    if (!popup) { message.error('Trình duyệt đã chặn cửa sổ in. Vui lòng cho phép mở cửa sổ.'); return; }
    popup.document.write('<!doctype html><html lang="vi"><head><meta charset="UTF-8"><title>Phiếu điều chuyển nội bộ</title><style>@page{size:A5;margin:12mm}body{font-family:Arial,sans-serif;font-size:12px;line-height:1.6}h1{font-size:18px}</style></head><body></body></html>');
    const heading = popup.document.createElement('h1');
    heading.textContent = isReceipt(selectedTransfer) ? 'LỆNH ĐIỀU CHUYỂN THEO SAO KÊ' : 'PHIẾU GHI SỔ ĐIỀU CHUYỂN NỘI BỘ';
    popup.document.body.appendChild(heading);
    for (const text of [
      `Mã: ${selectedTransfer.transferCode}`, `Ngày: ${selectedTransfer.transferDate} ${selectedTransfer.time || ''}`,
      `Nguồn: ${selectedTransfer.sourceAccount}`,
      ...(isReceipt(selectedTransfer) ? [
        `Mã đơn nguồn: ${selectedTransfer.sourceReference}`, `Người chuyển hộ: ${selectedTransfer.intermediary}`,
        `Tham chiếu sao kê: ${selectedTransfer.bankReference}`,
        ...(selectedTransfer.withdrawnAt ? [`Thời điểm rút tiền tại nguồn: ${selectedTransfer.withdrawnAt}`] : []),
      ] : []),
      `Đích: ${selectedTransfer.destinationAccount}`,
      `Số tiền: ${(Number(selectedTransfer.amount) || 0).toLocaleString('vi-VN')} ₫; Phí thực tế: ${(selectedTransfer.fee || 0).toLocaleString('vi-VN')} ₫`,
      ...(isReceipt(selectedTransfer) && selectedTransfer.withdrawnAt
        ? [`Tổng tiền trừ tại tài khoản nguồn: ${(Number(selectedTransfer.amount || 0) + Number(selectedTransfer.fee || 0)).toLocaleString('vi-VN')} ₫`]
        : []),
      `Nội dung: ${selectedTransfer.purpose}`, `Người lập: ${selectedTransfer.executor || 'Chưa xác minh'}`,
      `Trạng thái: ${transferStatus(selectedTransfer)}`,
      ...(selectedTransfer.canceledAt ? [`Người hủy: ${selectedTransfer.canceledBy}; ${selectedTransfer.canceledAt}`, `Lý do: ${selectedTransfer.cancelReason}`] : []),
      isReceipt(selectedTransfer) ? 'Chỉ dùng để đối chiếu. Lệnh này không sinh bút toán hay yêu cầu thanh toán.' : 'Phiếu ghi nhận sổ quỹ nội bộ. Xác nhận giao dịch ngân hàng cần đối chiếu chứng từ ngân hàng.',
    ]) {
      const paragraph = popup.document.createElement('p');
      paragraph.textContent = text;
      popup.document.body.appendChild(paragraph);
    }
    popup.document.close();
    popup.focus();
    popup.print();
  };

  const filteredData = data.filter((item) => {
    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchSearch =
      [item.sourceReference, item.bankReference, item.intermediary].some(value => value?.toLowerCase().includes(searchText.toLowerCase())) ||
      (item.transferCode || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.sourceAccount || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.destinationAccount || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.purpose || '').toLowerCase().includes(searchText.toLowerCase());

    return matchStatus && matchSearch;
  });
  const receipts = filteredData.filter(item => isReceipt(item) && item.status !== 'Đã hủy');
  const unconfirmedReceipts = receipts.filter(item => !item.withdrawnAt);

  const columns = [
    {
      title: 'Mã lệnh và thời gian',
      key: 'transferCode',
      render: (_: any, record: EnterpriseInternalTransferRecord) => (
        <div>
          <div style={{ color: '#009688', fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
            <SwapOutlined /> <span style={{ overflowWrap: 'anywhere' }}>{record.sourceReference || record.transferCode}</span>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
            {record.transferDate} ({record.time}) - {record.transferMethod}
          </div>
        </div>
      ),
    },
    {
      title: 'Tài khoản nguồn đến tài khoản đích',
      key: 'accounts',
      render: (_: any, record: EnterpriseInternalTransferRecord) => (
        <div>
          <div style={{ color: '#DC2626', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
            {getBankLogoUrl(record.sourceAccount) ? <BankLogoBadge name={record.sourceAccount} width={26} height={17} /> : <BankOutlined />}
            <span>{record.sourceAccount}</span>
          </div>
          {record.intermediary && <div style={{ fontSize: 12.5, marginTop: 4 }}>Qua {record.intermediary}</div>}
          <div style={{ color: '#16A34A', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, marginTop: 4 }}>
            <ArrowRightOutlined style={{ color: 'var(--text-muted, #64748B)', fontSize: 11 }} />
            {getBankLogoUrl(record.destinationAccount) && <BankLogoBadge name={record.destinationAccount} width={26} height={17} />}
            <span>{record.destinationAccount}</span>
          </div>
        </div>
      ),
    },
    {
      title: 'Số tiền chuyển',
      dataIndex: 'amount',
      key: 'amount',
      width: 210,
      render: (v: number, record: EnterpriseInternalTransferRecord) => (
        <div>
          <span style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>
            {(Number(v) || 0).toLocaleString('vi-VN')} ₫
          </span>
          {record.fee > 0 && (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
              Phí: {(Number(record.fee) || 0).toLocaleString('vi-VN')} ₫ (Tổng trừ: {(Number(v || 0) + Number(record.fee || 0)).toLocaleString('vi-VN')} ₫)
            </div>
          )}
          {isReceipt(record) && record.withdrawnAt && (
            <div style={{ fontSize: 11.5, color: '#00796B' }}>
              Rút nguồn: {formatDateTimeText(record.withdrawnAt)}
            </div>
          )}
          {isReceipt(record) && !record.withdrawnAt && record.status !== 'Đã hủy' && (
            <div style={{ fontSize: 11.5, color: '#B45309' }}>
              Chưa xác nhận giờ rút và phí
            </div>
          )}
        </div>
      ),
      sorter: (a: EnterpriseInternalTransferRecord, b: EnterpriseInternalTransferRecord) => a.amount - b.amount,
    },
    {
      title: 'Nội dung điều chuyển',
      dataIndex: 'purpose',
      key: 'purpose',
      render: (p: string) => <span style={{ color: 'var(--text-secondary, #475569)', fontSize: 12.5 }}>{p}</span>,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 165,
      render: (st: string, record: EnterpriseInternalTransferRecord) => {
        let color = 'default';
        if (st === 'Thành công') color = 'success';
        if (st === 'Đang chuyển' || isReceipt(record)) color = isReceipt(record) && record.withdrawnAt ? 'success' : 'processing';
        if (st === 'Đã hủy') color = 'error';
        return (
          <div>
            <Tag color={color}>{transferStatus(record)}</Tag>
            {isReceipt(record) && st !== 'Đã hủy' && (
              <div style={{ fontSize: 11.5, color: record.withdrawnAt ? '#16A34A' : '#B45309', marginTop: 4 }}>
                {record.withdrawnAt ? 'Đã trừ số dư nguồn' : 'Chờ xác nhận trừ nguồn'}
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 195,
      render: (_: any, record: EnterpriseInternalTransferRecord) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap', whiteSpace: 'nowrap', alignItems: 'center' }}>
          {record.status !== 'Đã hủy' && (
            <Button
              icon={<EditOutlined />}
              style={{ whiteSpace: 'nowrap' }}
              onClick={() => openEditTransferModal(record)}
            >
              Sửa
            </Button>
          )}
          <Button
            icon={<EyeOutlined />}
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => {
              setSelectedTransfer(record);
              setDrawerOpen(true);
            }}
          >
            {isReceipt(record) ? 'Xem lệnh' : 'Lệnh UNC'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng luân chuyển vốn đã ghi sổ</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {(Number(totalTransferred) || 0).toLocaleString('vi-VN')} ₫
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Số lệnh chuyển tiền đã ghi sổ</div>
          <div style={{ fontSize: 24, color: '#16A34A', marginTop: 4 }}>
            {data.filter((d) => d.ledgerRecorded && d.status === 'Thành công').length} Lệnh giao dịch
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Lệnh đang điều chuyển</div>
          <div style={{ fontSize: 24, color: pendingCount > 0 ? '#D97706' : '#64748B', marginTop: 4 }}>
            {pendingCount} Giao dịch
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Chi phí chuyển tiền phát sinh</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {(Number(totalFees) || 0).toLocaleString('vi-VN')} ₫
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả lệnh chuyển' },
            { key: 'Đã nhận theo sao kê', label: 'Đã nhận theo sao kê' },
            { key: 'Thành công', label: 'Thành công', icon: <CheckCircleOutlined style={{ color: '#10B981' }} /> },
            { key: 'Đang chuyển', label: 'Đang điều chuyển', icon: <ClockCircleOutlined style={{ color: '#F59E0B' }} /> },
          ].map((tab) => (
            <Button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              style={{
                backgroundColor: statusFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: statusFilter === tab.key ? '#009688' : '#CBD5E1',
                color: statusFilter === tab.key ? '#00796B' : '#475569',
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo mã lệnh, tài khoản nguồn/đích, nội dung..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />

          <Button icon={<DownloadOutlined />} onClick={() => downloadFile('So_dieu_chuyen_noi_bo.xlsx', generateValidXlsxBlob([
            ['Mã lệnh', 'Mã đơn nguồn', 'Tham chiếu sao kê', 'Ngày', 'Giờ rút nguồn', 'Tài khoản nguồn', 'Người chuyển hộ', 'Tài khoản đích', 'Số tiền', 'Phí thực tế', 'Nội dung', 'Người lập', 'Trạng thái'],
            ...filteredData.map(item => [item.transferCode, item.sourceReference || '', item.bankReference || '', item.transferDate, item.withdrawnAt || '', item.sourceAccount, item.intermediary || '', item.destinationAccount, item.amount, item.fee || 0, item.purpose, item.executor || '', transferStatus(item)]),
          ]))}>
            Xuất Sao Kê
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={openCreateTransferModal}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Lập lệnh chuyển tiền
          </Button>
        </div>
      </div>

      {/* Main Table */}
      {receipts.length > 0 && (
        <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 13.5, color: unconfirmedReceipts.length > 0 ? '#B45309' : '#00796B' }}>
            {unconfirmedReceipts.length > 0
              ? `Đã nhận theo sao kê trong danh sách này: ${receipts.length} lệnh, tổng ${receipts.reduce((sum, item) => sum + item.amount, 0).toLocaleString('vi-VN')} ₫. Còn ${unconfirmedReceipts.length} lệnh chưa xác nhận thời điểm rút và phí nên số dư tài khoản nguồn chưa trừ.`
              : `Đã nhận theo sao kê trong danh sách này: ${receipts.length} lệnh, tổng ${receipts.reduce((sum, item) => sum + item.amount, 0).toLocaleString('vi-VN')} ₫ (đã trừ số dư nguồn kèm ${receipts.reduce((sum, item) => sum + Number(item.fee || 0), 0).toLocaleString('vi-VN')} ₫ phí).`}
          </span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {unconfirmedReceipts.length > 0 && (
              <Button
                type="primary"
                style={{ backgroundColor: '#009688', borderColor: '#009688', whiteSpace: 'nowrap' }}
                onClick={() => openBatchWithdrawalModal(receipts)}
              >
                {`Xác nhận tất cả (${receipts.length} lệnh)`}
              </Button>
            )}
            <Button
              type={unconfirmedReceipts.length === 0 ? 'primary' : 'default'}
              style={unconfirmedReceipts.length === 0 ? { backgroundColor: '#009688', borderColor: '#009688', whiteSpace: 'nowrap' } : { whiteSpace: 'nowrap' }}
              onClick={() => openBatchWithdrawalModal(receipts)}
            >
              {`Sửa tất cả (${receipts.length} lệnh)`}
            </Button>
          </div>
        </div>
      )}
      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} loading={loading} pagination={{ pageSize: 8 }} />
      </div>

      {/* MODAL: Lập / Sửa Lệnh Chuyển Tiền Nội Bộ (đồng nhất 1 giao diện) */}
      <Modal
        title={editingTransfer ? 'Sửa lệnh chuyển tiền nội bộ' : 'Lập lệnh chuyển tiền nội bộ'}
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          setEditingTransfer(null);
          setFormErrors({});
        }}
        footer={null}
        width={760}
      >
        <Form form={form} layout="vertical" onFinish={handleSaveTransfer} style={{ marginTop: 14 }}>
          {editingTransfer && !isReceipt(editingTransfer) && (
            <div style={{ fontSize: 13, color: '#B45309', marginBottom: 14 }}>
              Lệnh đã ghi sổ quỹ và Sổ Cái chỉ cho phép sửa ghi chú; nếu cần đổi tài khoản, số tiền hoặc ngày vui lòng hủy lệnh và lập lại.
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <Form.Item name="sourceAccount" label="Tài khoản nguồn" style={{ marginBottom: formErrors.sourceAccount ? 4 : undefined }}>
                <Select
                  showSearch
                  allowClear
                  disabled={Boolean(editingTransfer && !isReceipt(editingTransfer))}
                  placeholder="Chọn tài khoản nguồn"
                  onChange={(value: string) => {
                    const next = String(value || '');
                    setSelectedSourceAccount(next);
                    setSelectedSourceTxId('');
                    setFormErrors((prev) => ({ ...prev, sourceAccount: '', sourceTx: '', pair: '' }));
                  }}
                  options={accounts.filter(account => account.status === 'Đang hoạt động' || account.key === editingTransfer?.sourceAccountId).map(account => ({ label: `${account.name} - ${(Number(account.currentBalance ?? account.balance) || 0).toLocaleString('vi-VN')} ₫`, value: account.key }))}
                />
              </Form.Item>
              {formErrors.sourceAccount && <div style={{ color: '#DC2626', fontSize: 12, marginBottom: 10 }}>{formErrors.sourceAccount}</div>}
            </div>
            <div>
              <Form.Item name="destinationAccount" label="Tài khoản đích" style={{ marginBottom: formErrors.destinationAccount ? 4 : undefined }}>
                <Select
                  showSearch
                  allowClear
                  disabled={Boolean(editingTransfer && !isReceipt(editingTransfer))}
                  placeholder="Chọn tài khoản đích"
                  onChange={(value: string) => {
                    const next = String(value || '');
                    setSelectedDestAccount(next);
                    setSelectedDestTxId('');
                    setFormErrors((prev) => ({ ...prev, destinationAccount: '', destTx: '', pair: '' }));
                  }}
                  options={accounts.filter(account => account.status === 'Đang hoạt động' || account.key === editingTransfer?.destinationAccountId).map(account => ({ label: `${account.name} - ${(Number(account.currentBalance ?? account.balance) || 0).toLocaleString('vi-VN')} ₫`, value: account.key }))}
                />
              </Form.Item>
              {formErrors.destinationAccount && <div style={{ color: '#DC2626', fontSize: 12, marginBottom: 10 }}>{formErrors.destinationAccount}</div>}
            </div>
          </div>

          {statementMode ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <Form.Item label="Dòng tiền tài khoản nguồn" style={{ marginBottom: (formErrors.sourceTx || sourceMismatchError) ? 4 : undefined }}>
                    <Select
                      showSearch
                      allowClear
                      disabled={!selectedSourceAccount}
                      value={selectedSourceTxId || undefined}
                      placeholder={selectedSourceAccount ? 'Chọn dòng tiền ra ở tài khoản nguồn' : 'Chọn tài khoản nguồn trước'}
                      onChange={(value) => handleSelectSourceTx(String(value || ''))}
                      filterOption={(input, option) =>
                        String((option as any)?.searchText || (option as any)?.label || '')
                          .toLowerCase()
                          .includes(String(input || '').trim().toLowerCase())
                      }
                      options={sourceStatementOptions}
                    />
                  </Form.Item>
                  {(formErrors.sourceTx || sourceMismatchError) && (
                    <div style={{ color: '#DC2626', fontSize: 12, marginBottom: 10 }}>
                      {formErrors.sourceTx || sourceMismatchError}
                    </div>
                  )}
                </div>
                <div>
                  <Form.Item label="Dòng tiền tài khoản đích" style={{ marginBottom: (formErrors.destTx || destMismatchError) ? 4 : undefined }}>
                    <Select
                      showSearch
                      allowClear
                      disabled={!selectedDestAccount}
                      value={selectedDestTxId || undefined}
                      placeholder={selectedDestAccount ? 'Chọn dòng tiền vào ở tài khoản đích' : 'Chọn tài khoản đích trước'}
                      onChange={(value) => handleSelectDestTx(String(value || ''))}
                      filterOption={(input, option) =>
                        String((option as any)?.searchText || (option as any)?.label || '')
                          .toLowerCase()
                          .includes(String(input || '').trim().toLowerCase())
                      }
                      options={destStatementOptions}
                    />
                  </Form.Item>
                  {(formErrors.destTx || destMismatchError) && (
                    <div style={{ color: '#DC2626', fontSize: 12, marginBottom: 10 }}>
                      {formErrors.destTx || destMismatchError}
                    </div>
                  )}
                </div>
              </div>
              {formErrors.pair && (
                <div style={{ fontSize: 12.5, color: '#DC2626', marginBottom: 14 }}>
                  {formErrors.pair}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Form.Item name="transferMethod" label="Phương thức chuyển tiền">
                  <Select
                    disabled={Boolean(editingTransfer)}
                    onChange={(value: string) => {
                      setStatementMode(value === statementMethod);
                      setFormErrors({});
                    }}
                    options={[
                      { label: statementMethod, value: statementMethod },
                      { label: 'Ghi sổ nội bộ', value: 'Ghi sổ nội bộ' },
                      { label: 'Napas 247', value: 'Napas 247' },
                      { label: 'CITAD Liên Ngân Hàng', value: 'CITAD Liên Ngân Hàng' },
                      { label: 'Rút séc / Nộp tiền mặt két', value: 'Rút séc / Nộp tiền mặt két' },
                    ]}
                  />
                </Form.Item>
                <div>
                  <Form.Item name="fee" label="Phí chuyển" style={{ marginBottom: formErrors.fee ? 4 : undefined }}>
                    <Input
                      type="number"
                      min={0}
                      step={1}
                      placeholder="0"
                      onChange={(e) => setWatchedFee(String(e.target.value ?? '0'))}
                    />
                  </Form.Item>
                  {formErrors.fee && <div style={{ color: '#DC2626', fontSize: 12, marginBottom: 10 }}>{formErrors.fee}</div>}
                </div>
              </div>
            </>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <Form.Item name="transferMethod" label="Phương thức chuyển tiền">
                <Select
                  disabled={Boolean(editingTransfer)}
                  onChange={(value: string) => {
                    setStatementMode(value === statementMethod);
                    setFormErrors({});
                  }}
                  options={[
                    { label: statementMethod, value: statementMethod },
                    { label: 'Ghi sổ nội bộ', value: 'Ghi sổ nội bộ' },
                    { label: 'Napas 247', value: 'Napas 247' },
                    { label: 'CITAD Liên Ngân Hàng', value: 'CITAD Liên Ngân Hàng' },
                    { label: 'Rút séc / Nộp tiền mặt két', value: 'Rút séc / Nộp tiền mặt két' },
                  ]}
                />
              </Form.Item>
              <div>
                <Form.Item name="amount" label="Số tiền điều chuyển" style={{ marginBottom: formErrors.amount ? 4 : undefined }}>
                  <Input type="number" min={1} step={1} placeholder="Số tiền VNĐ" disabled={Boolean(editingTransfer && !isReceipt(editingTransfer))} />
                </Form.Item>
                {formErrors.amount && <div style={{ color: '#DC2626', fontSize: 12, marginBottom: 10 }}>{formErrors.amount}</div>}
              </div>
              <div>
                <Form.Item name="fee" label="Phí chuyển" style={{ marginBottom: formErrors.fee ? 4 : undefined }}>
                  <Input type="number" min={0} step={1} placeholder="0" disabled={Boolean(editingTransfer)} />
                </Form.Item>
                {formErrors.fee && <div style={{ color: '#DC2626', fontSize: 12, marginBottom: 10 }}>{formErrors.fee}</div>}
              </div>
              <div>
                <Form.Item name="transferDate" label="Ngày thực hiện giao dịch" style={{ marginBottom: formErrors.transferDate ? 4 : undefined }}>
                  <DatePicker disabled={Boolean(editingTransfer && !isReceipt(editingTransfer))} placeholder="Chọn ngày giao dịch" />
                </Form.Item>
                {formErrors.transferDate && <div style={{ color: '#DC2626', fontSize: 12, marginBottom: 10 }}>{formErrors.transferDate}</div>}
              </div>
            </div>
          )}

          <div>
            <Form.Item name="purpose" label="Ghi chú" style={{ marginBottom: formErrors.purpose ? 4 : undefined }}>
              <Input.TextArea rows={2} placeholder="Ghi chú nội dung điều chuyển..." />
            </Form.Item>
            {formErrors.purpose && <div style={{ color: '#DC2626', fontSize: 12, marginBottom: 10 }}>{formErrors.purpose}</div>}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button onClick={() => { setModalOpen(false); setEditingTransfer(null); setFormErrors({}); }}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              {editingTransfer ? 'Lưu thay đổi' : 'Lưu lệnh'}
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Chi Tiết Lệnh Chuyển & Định Khoản Nợ/Có */}
      <Drawer
        title="Lệnh điều chuyển vốn nội bộ và hạch toán"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={580}
      >
        {selectedTransfer && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ paddingBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 13, color: '#009688' }}>MÃ LỆNH: {selectedTransfer.transferCode}</div>
                  <div style={{ fontSize: 18, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>
                    {(Number(selectedTransfer.amount) || 0).toLocaleString('vi-VN')} ₫
                  </div>
                </div>
                <Tag color={selectedTransfer.status === 'Thành công' ? 'success' : 'processing'}>
                  {transferStatus(selectedTransfer)}
                </Tag>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                {selectedTransfer.transferMethod} - Thời gian: {selectedTransfer.transferDate} {selectedTransfer.time}
              </div>
            </div>

            {/* Account Flow */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginBottom: 10 }}>
                Tuyến điều phối dòng tiền:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
                <div style={{ background: '#FEF2F2', padding: '10px 12px', borderRadius: 6, border: '1px solid #FECACA' }}>
                  <div style={{ fontSize: 11, color: '#991B1B' }}>TÀI KHOẢN NGUỒN:</div>
                  <div style={{ color: '#DC2626' }}>{selectedTransfer.sourceAccount}</div>
                </div>
                {selectedTransfer.intermediary && <div>Qua {selectedTransfer.intermediary}</div>}
                <div style={{ background: '#F0FDF4', padding: '10px 12px', borderRadius: 6, border: '1px solid #BBF7D0' }}>
                  <div style={{ fontSize: 11, color: '#166534' }}>TÀI KHOẢN ĐÍCH:</div>
                  <div style={{ color: '#16A34A' }}>{selectedTransfer.destinationAccount}</div>
                </div>
                <div style={{ marginTop: 6, color: 'var(--text-secondary, #475569)' }}>
                  Lý do: <em>"{selectedTransfer.purpose}"</em>
                </div>
              </div>
            </div>

            {isReceipt(selectedTransfer) ? (
              <div style={{ display: 'grid', gap: 6, overflowWrap: 'anywhere', fontSize: 13 }}>
                <div>Mã đơn nguồn: {selectedTransfer.sourceReference}</div>
                <div>Tham chiếu sao kê: {selectedTransfer.bankReference}</div>
                {selectedTransfer.withdrawnAt ? (
                  <>
                    <div>Thời điểm rút tiền tại nguồn: {formatDateTimeText(selectedTransfer.withdrawnAt)}</div>
                    <div>Phí rút tiền: {(Number(selectedTransfer.fee) || 0).toLocaleString('vi-VN')} ₫</div>
                    <div style={{ color: '#00796B' }}>
                      Tổng tiền đã trừ khỏi tài khoản nguồn: {(Number(selectedTransfer.amount || 0) + Number(selectedTransfer.fee || 0)).toLocaleString('vi-VN')} ₫
                    </div>
                  </>
                ) : (
                  <div style={{ color: '#B45309' }}>
                    Lệnh này chưa xác nhận thời điểm rút tiền và phí nên chưa khấu trừ khỏi số dư tài khoản nguồn.
                  </div>
                )}
                <div style={{ color: 'var(--text-muted, #64748B)' }}>Lệnh này không tạo thêm phiếu thu, phiếu chi hoặc bút toán trùng trên sổ quỹ.</div>
                {selectedTransfer.status !== 'Đã hủy' && (
                  <div style={{ marginTop: 4 }}>
                    <Button
                      icon={<EditOutlined />}
                      onClick={() => {
                        setDrawerOpen(false);
                        openEditTransferModal(selectedTransfer);
                      }}
                    >
                      Sửa lệnh
                    </Button>
                  </div>
                )}
              </div>
            ) : (
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, background: 'var(--color-accent-soft, #E0F2F1)' }}>
              <div style={{ fontSize: 13, color: '#009688', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <AuditOutlined /> Đối ứng sổ quỹ nội bộ:
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                <div>Thu vào tài khoản đích: {(Number(selectedTransfer.amount) || 0).toLocaleString('vi-VN')} ₫</div>
                <div>Chi từ tài khoản nguồn: {(Number(selectedTransfer.amount) || 0).toLocaleString('vi-VN')} ₫</div>
                {selectedTransfer.fee > 0 && <div>Chi phí thực tế từ nguồn: {(Number(selectedTransfer.fee) || 0).toLocaleString()} ₫</div>}
                <div>{selectedTransfer.ledgerRecorded ? 'Chứng từ liên kết đã lưu trong sổ quỹ.' : 'Lệnh cũ chưa có chứng từ liên kết để đối chiếu.'}</div>
              </div>
            </div>

            )}

            {/* Signatures */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, textAlign: 'center', fontSize: 12, padding: 12, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div>
                <div>Người lập biểu</div>
                <div style={{ color: '#16A34A', marginTop: 12 }}>Đã lập lệnh</div>
                <div style={{ color: 'var(--text-muted, #64748B)', marginTop: 2 }}>{selectedTransfer.executor}</div>
              </div>
              <div>
                <div>Xác nhận ngân hàng / phê duyệt</div>
                <div style={{ color: 'var(--text-muted, #64748B)', marginTop: 12 }}>Cần đối chiếu chứng từ thực tế</div>
                <div style={{ color: 'var(--text-muted, #64748B)', marginTop: 2 }}>{isReceipt(selectedTransfer) ? 'Người lập đã được xác thực.' : selectedTransfer.ledgerRecorded ? 'Người ghi sổ được xác thực từ phiên đăng nhập.' : 'Thông tin người lập lệnh cũ chưa được xác minh.'}</div>
              </div>
            </div>

            <Button
              type="primary"
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              icon={<PrinterOutlined />}
              onClick={handlePrint}
            >
              In Phiếu Điều Chuyển Vốn (A5)
            </Button>
            {(selectedTransfer.ledgerRecorded || isReceipt(selectedTransfer)) && selectedTransfer.status !== 'Đã hủy' && (
              <Button danger onClick={() => { setCancelReason(''); setCancelModalOpen(true); }}>{isReceipt(selectedTransfer) ? 'Hủy lệnh đối chiếu' : 'Hủy lệnh và hoàn lại số dư sổ quỹ'}</Button>
            )}
            {selectedTransfer.canceledAt && <p>Đã hủy bởi {selectedTransfer.canceledBy} lúc {selectedTransfer.canceledAt}. Lý do: {selectedTransfer.cancelReason}</p>}
          </div>
        )}
      </Drawer>
      <Modal title="Hủy lệnh điều chuyển nội bộ" open={cancelModalOpen} onCancel={() => setCancelModalOpen(false)} footer={null}>
        <p style={{ marginTop: 0 }}>{selectedTransfer && isReceipt(selectedTransfer) ? 'Chỉ hủy lệnh đối chiếu. Sao kê và các phiếu đã ghi được giữ nguyên.' : 'Hủy chứng từ thu, chi và phí liên kết.'}</p>
        <Input.TextArea aria-label="Lý do hủy lệnh" value={cancelReason} onChange={event => setCancelReason(event.target.value)} rows={3} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <Button onClick={() => setCancelModalOpen(false)}>Đóng</Button>
          <Button danger loading={saving} onClick={handleCancel}>Xác nhận hủy lệnh</Button>
        </div>
      </Modal>
      <Modal
        title="Sửa giờ rút và phí tất cả lệnh theo sao kê"
        open={batchModalOpen}
        onCancel={() => !saving && setBatchModalOpen(false)}
        footer={null}
        width={820}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Phí chuyển:</span>
            <Input
              type="number"
              min={0}
              step={1}
              placeholder="5500"
              value={batchCommonFee}
              onChange={(e) => setBatchCommonFee(e.target.value)}
              style={{ width: 160 }}
            />
            <Button onClick={applyCommonFeeToBatch}>
              {`Áp dụng cho tất cả ${batchRows.length} lệnh`}
            </Button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.1fr 0.9fr', gap: 10, fontSize: 12.5, color: 'var(--text-muted, #64748B)', padding: '0 2px' }}>
              <span>Mã đơn và Số tiền</span>
              <span>Thời điểm rút tiền</span>
              <span>Phí chuyển</span>
            </div>
            {batchRows.map((row) => (
              <div key={row.key} style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.1fr 0.9fr', gap: 10, alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>{row.sourceReference}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                    {`${row.sourceAccount} - ${row.amount.toLocaleString('vi-VN')} ₫`}
                  </div>
                </div>
                <DatePicker
                  showTime
                  format="YYYY-MM-DDTHH:mm"
                  value={row.withdrawnAt}
                  placeholder="Chọn ngày giờ rút"
                  onChange={(val) => setBatchRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, withdrawnAt: String(val || '') } : r)))}
                />
                <Input
                  type="number"
                  min={0}
                  step={1}
                  placeholder="5500"
                  value={row.fee}
                  onChange={(e) => setBatchRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, fee: e.target.value } : r)))}
                />
              </div>
            ))}
          </div>

          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
            Hệ thống yêu cầu nhập mã PIN bảo mật một lần và cập nhật đồng thời tất cả các lệnh trên.
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={saving} onClick={() => setBatchModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleBatchSaveWithdrawals()}
            >
              {`Lưu tất cả (${batchRows.length} lệnh)`}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

