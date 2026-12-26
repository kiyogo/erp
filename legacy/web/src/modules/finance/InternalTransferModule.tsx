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
} from '@ant-design/icons';
import { BankLogoBadge, getBankLogoUrl } from '../../components/BrandLogo';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Card, Tooltip } from '../../custom-ui';
import { financeTransfersApi, type FinanceInternalTransfer, type FinanceTransferAccount } from '../../api/endpoints';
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

export const InternalTransferModule: React.FC = () => {
  const [data, setData] = useState<EnterpriseInternalTransferRecord[]>(INITIAL_TRANSFERS);
  const [accounts, setAccounts] = useState<FinanceTransferAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const requestId = useRef('');
  const pending = useRef(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const response = await financeTransfersApi.getAll();
      setData(response.data.data);
      setAccounts(response.data.accounts);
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

  const [statementMode, setStatementMode] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState<EnterpriseInternalTransferRecord | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [withdrawalModalOpen, setWithdrawalModalOpen] = useState(false);
  const [withdrawalTarget, setWithdrawalTarget] = useState<EnterpriseInternalTransferRecord | null>(null);
  const [withdrawalForm] = Form.useForm();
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

  const openWithdrawalModal = (record: EnterpriseInternalTransferRecord) => {
    setWithdrawalTarget(record);
    withdrawalForm.setFieldsValue({
      withdrawnAt: suggestWithdrawnAt(record),
      fee: record.fee > 0 ? record.fee : (record.withdrawnAt ? 0 : ''),
    });
    setWithdrawalModalOpen(true);
  };

  const handleConfirmWithdrawal = async (values: any) => {
    if (!withdrawalTarget || pending.current) return;
    const withdrawnAt = String(values.withdrawnAt || '').trim();
    const fee = values.fee === '' || values.fee === undefined || values.fee === null ? 0 : Number(values.fee);
    if (!withdrawnAt) {
      message.error('Vui lòng chọn ngày giờ rút tiền tại tài khoản nguồn.');
      return;
    }
    if (!Number.isSafeInteger(fee) || fee < 0) {
      message.error('Phí rút tiền phải là số nguyên không âm.');
      return;
    }
    pending.current = true;
    setSaving(true);
    try {
      const response = withdrawalTarget.withdrawnAt
        ? await financeTransfersApi.updateWithdrawal(withdrawalTarget.key, { withdrawnAt, fee })
        : await financeTransfersApi.confirmWithdrawal(withdrawalTarget.key, { withdrawnAt, fee });
      const updated = response.data.transfer;
      if (selectedTransfer?.key === updated.key) setSelectedTransfer(updated);
      setWithdrawalModalOpen(false);
      setWithdrawalTarget(null);
      withdrawalForm.resetFields();
      await loadData();
      emitLocalDomainInvalidation(['bank', 'cash', 'overviews']);
      message.success(`Đã cập nhật thông tin rút tiền và phí ${(Number(updated.fee || 0)).toLocaleString('vi-VN')} ₫ khỏi tài khoản nguồn.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể xác nhận thông tin rút tiền.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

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

  const handleCreate = async (values: any) => {
    if (pending.current) return;
    if (values.sourceAccount === values.destinationAccount) {
      message.error('Tài khoản nguồn và tài khoản đích không được trùng nhau!');
      return;
    }
    const amount = Number(values.amount);
    if (statementMode !== (values.transferMethod === statementMethod)) {
      message.error('Chọn lại phương thức chuyển tiền trước khi lưu.');
      return;
    }
    const withdrawnAtInput = statementMode ? String(values.withdrawnAt || '').trim() : '';
    const fee = values.fee === '' || values.fee === undefined || values.fee === null ? 0 : Number(values.fee);
    if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(fee) || fee < 0) {
      message.error('Số tiền phải là số nguyên dương và phí phải là số nguyên không âm.');
      return;
    }
    if (statementMode && fee > 0 && !withdrawnAtInput) {
      message.error('Vui lòng nhập thời điểm rút tiền tại nguồn khi có phí rút tiền.');
      return;
    }
    pending.current = true;
    setSaving(true);
    try {
      requestId.current ||= crypto.randomUUID();
      const response = await financeTransfersApi.create({
        requestId: requestId.current,
        sourceAccountId: values.sourceAccount,
        destinationAccountId: values.destinationAccount,
        amount, fee,
        transferDate: values.transferDate,
        transferMethod: values.transferMethod,
        ...(statementMode ? {
          sourceReference: values.sourceReference,
          bankReference: values.bankReference,
          intermediary: values.intermediary,
          ...(withdrawnAtInput ? { withdrawnAt: withdrawnAtInput } : {}),
        } : {}),
        purpose: values.purpose,
      });
      message.success(isReceipt(response.data.transfer) ? 'Đã lưu lệnh theo sao kê, không ghi thêm phiếu thu chi.' : `Đã ghi sổ điều chuyển nội bộ: ${response.data.transfer.transferCode}`);
      setModalOpen(false);
      form.resetFields();
      await loadData();
      emitLocalDomainInvalidation(['bank', 'cash', 'overviews']);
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
      width: 245,
      render: (_: any, record: EnterpriseInternalTransferRecord) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap', whiteSpace: 'nowrap', alignItems: 'center' }}>
          {isReceipt(record) && record.status !== 'Đã hủy' && (
            <Button
              type={record.withdrawnAt ? 'default' : 'primary'}
              style={record.withdrawnAt ? { whiteSpace: 'nowrap' } : { backgroundColor: '#009688', borderColor: '#009688', whiteSpace: 'nowrap' }}
              onClick={() => openWithdrawalModal(record)}
            >
              {record.withdrawnAt ? 'Sửa giờ rút và phí' : 'Xác nhận rút tiền'}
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
            onClick={() => {
              setStatementMode(false);
              form.resetFields();
              requestId.current = crypto.randomUUID();
              const active = accounts.filter(account => account.status === 'Đang hoạt động');
              form.setFieldsValue({
                sourceAccount: active[0]?.key,
                destinationAccount: active[1]?.key,
                transferMethod: 'Ghi sổ nội bộ',
                fee: 0,
                transferDate: new Date().toISOString().substring(0, 10),
              });
              setModalOpen(true);
            }}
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
              {`Sửa giờ rút và phí tất cả (${receipts.length} lệnh)`}
            </Button>
          </div>
        </div>
      )}
      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} loading={loading} pagination={{ pageSize: 8 }} />
      </div>

      {/* MODAL: Lập Lệnh Chuyển Tiền Nội Bộ */}
      <Modal
        title="Lập lệnh chuyển tiền và điều phối vốn nội bộ"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={640}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="sourceAccount" label="Tài khoản nguồn" rules={[{ required: true }]}>
              <Select
                showSearch
                placeholder="Tìm và chọn tài khoản hoặc quỹ nguồn"
                options={accounts.filter(account => account.status === 'Đang hoạt động').map(account => ({ label: `${account.name} - ${(Number(account.currentBalance ?? account.balance) || 0).toLocaleString('vi-VN')} ₫`, value: account.key }))}
              />
            </Form.Item>
            <Form.Item name="destinationAccount" label="Tài khoản đích" rules={[{ required: true }]}>
              <Select
                showSearch
                placeholder="Tìm và chọn tài khoản hoặc quỹ đích"
                options={accounts.filter(account => account.status === 'Đang hoạt động').map(account => ({ label: `${account.name} - ${(Number(account.currentBalance ?? account.balance) || 0).toLocaleString('vi-VN')} ₫`, value: account.key }))}
              />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="amount" label="Số tiền điều chuyển" rules={[{ required: true }]}>
              <Input type="number" min={1} step={1} placeholder="Số tiền VNĐ" />
            </Form.Item>
            <Form.Item name="transferMethod" label="Phương thức chuyển tiền" rules={[{ required: true }]}>
              <Select
                onChange={(value: string) => setStatementMode(value === statementMethod)}
                options={[
                  { label: statementMethod, value: statementMethod },
                  { label: 'Ghi sổ điều chuyển nội bộ', value: 'Ghi sổ nội bộ' },
                  { label: 'Napas 247', value: 'Napas 247' },
                  { label: 'CITAD Liên Ngân Hàng', value: 'CITAD Liên Ngân Hàng' },
                  { label: 'Rút séc / Nộp tiền mặt két', value: 'Rút séc / Nộp tiền mặt két' },
                ]}
              />
            </Form.Item>
          </div>

          {statementMode ? (
            <>
              <div style={{ fontSize: 13, marginBottom: 14 }}>Dùng ngày và số tiền thực nhận. Nhập thời điểm rút và phí nếu muốn trừ số dư tài khoản nguồn ngay, hoặc xác nhận bổ sung sau.</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Form.Item name="sourceReference" label="Mã đơn nguồn" rules={[{ required: true }]}>
                  <Input maxLength={100} />
                </Form.Item>
                <Form.Item name="bankReference" label="Mã tham chiếu sao kê" rules={[{ required: true }]}>
                  <Input maxLength={160} />
                </Form.Item>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Form.Item name="intermediary" label="Người chuyển hộ" rules={[{ required: true }]}>
                  <Input maxLength={200} />
                </Form.Item>
                <Form.Item name="fee" label="Phí rút tiền tại nguồn">
                  <Input type="number" min={0} step={1} placeholder="5500" />
                </Form.Item>
              </div>
              <Form.Item name="withdrawnAt" label="Thời điểm rút tiền tại nguồn">
                <Input type="datetime-local" />
              </Form.Item>
            </>
          ) : (
          <Form.Item name="fee" label="Phí giao dịch thực tế">
            <Input type="number" min={0} step={1} placeholder="Số tiền VNĐ" />
          </Form.Item>
          )}

          <Form.Item name="purpose" label="Mục đích điều chuyển vốn chi tiết" rules={[{ required: true }]}>
            <Input.TextArea rows={2} placeholder="Ví dụ: Cân đối số dư thanh toán hợp đồng IDC hoặc Bổ sung quỹ két..." />
          </Form.Item>

          <Form.Item name="transferDate" label="Ngày thực hiện giao dịch" rules={[{ required: true }]}>
            <Input type="date" max={new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())} />
          </Form.Item>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              {statementMode ? 'Lưu lệnh theo sao kê' : 'Xác nhận ghi sổ điều chuyển'}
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
                      type={selectedTransfer.withdrawnAt ? 'default' : 'primary'}
                      style={selectedTransfer.withdrawnAt ? undefined : { backgroundColor: '#009688', borderColor: '#009688' }}
                      onClick={() => openWithdrawalModal(selectedTransfer)}
                    >
                      {selectedTransfer.withdrawnAt ? 'Sửa giờ rút và phí' : 'Xác nhận rút tiền và phí'}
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
        title={withdrawalTarget?.withdrawnAt ? 'Cập nhật giờ rút và phí tại tài khoản nguồn' : 'Xác nhận rút tiền tại tài khoản nguồn'}
        open={withdrawalModalOpen}
        onCancel={() => {
          setWithdrawalModalOpen(false);
          setWithdrawalTarget(null);
        }}
        footer={null}
        width={480}
      >
        {withdrawalTarget && (
          <Form form={withdrawalForm} layout="vertical" onFinish={handleConfirmWithdrawal} style={{ marginTop: 14 }}>
            <div style={{ display: 'grid', gap: 6, marginBottom: 14, fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
              <div>Mã đơn nguồn: {withdrawalTarget.sourceReference || withdrawalTarget.transferCode}</div>
              <div>Tài khoản nguồn: {withdrawalTarget.sourceAccount}</div>
              <div>Số tiền thực nhận tại đích: {(Number(withdrawalTarget.amount) || 0).toLocaleString('vi-VN')} ₫</div>
            </div>
            <Form.Item
              name="withdrawnAt"
              label="Thời điểm rút tiền tại nguồn"
              rules={[{ required: true, message: 'Vui lòng chọn thời điểm rút tiền.' }]}
            >
              <Input type="datetime-local" max={`${withdrawalTarget.transferDate}T${String(withdrawalTarget.time || '23:59').slice(0, 5)}`} />
            </Form.Item>
            <Form.Item
              name="fee"
              label="Phí rút tiền tại nguồn"
              rules={[{ required: true, message: 'Nhập phí rút tiền (nhập 0 nếu không mất phí).' }]}
            >
              <Input type="number" min={0} step={1} placeholder="5500" />
            </Form.Item>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 14 }}>
              Hệ thống sẽ yêu cầu nhập mã PIN bảo mật để xác nhận trừ số tiền rút và phí vào số dư tài khoản nguồn.
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => { setWithdrawalModalOpen(false); setWithdrawalTarget(null); }}>Hủy</Button>
              <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                Xác nhận trừ nguồn
              </Button>
            </div>
          </Form>
        )}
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
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Phí rút áp dụng chung:</span>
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
              <span>Thời điểm rút tiền tại nguồn</span>
              <span>Phí rút tiền</span>
            </div>
            {batchRows.map((row) => (
              <div key={row.key} style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.1fr 0.9fr', gap: 10, alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>{row.sourceReference}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                    {`${row.sourceAccount} - ${row.amount.toLocaleString('vi-VN')} ₫`}
                  </div>
                </div>
                <Input
                  type="datetime-local"
                  value={row.withdrawnAt}
                  max={`${row.transferDate}T${row.time}`}
                  onChange={(e) => setBatchRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, withdrawnAt: e.target.value } : r)))}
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

