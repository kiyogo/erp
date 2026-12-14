import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircleOutlined,
  MailOutlined,
  PlusOutlined,
  ReloadOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Modal, Segmented, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';
import { useAutoSaveDraft } from '../../hooks/useAutoSaveDraft';
import { CoaAccountSelect, PartnerNameField } from './FinanceMasterSelects';

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const DeferredRevenueAndClearingPanel: React.FC<{
  mode: 'clearing' | 'deferred3387' | 'reminder';
  defaultSide?: 'receivable' | 'payable';
}> = ({ mode, defaultSide = 'receivable' }) => {
  // Invoice Clearing state
  const [side, setSide] = useState<'receivable' | 'payable'>(defaultSide);
  const [unpaidInvoices, setUnpaidInvoices] = useState<any[]>([]);
  const [availableVouchers, setAvailableVouchers] = useState<any[]>([]);
  const [clearingHistory, setClearingHistory] = useState<any[]>([]);
  const [selectedVoucherId, setSelectedVoucherId] = useState('');
  const [clearingDate, setClearingDate] = useState(todayIso);
  const [clearingNote, setClearingNote] = useState('');
  const [allocMap, setAllocMap] = useState<Record<string, number>>({});
  const [loadingClearing, setLoadingClearing] = useState(false);
  const [submittingClearing, setSubmittingClearing] = useState(false);

  // Deferred Revenue 3387 state
  const [deferredItems, setDeferredItems] = useState<any[]>([]);
  const [loadingDeferred, setLoadingDeferred] = useState(false);
  const [create3387Open, setCreate3387Open] = useState(false);
  const [saving3387, setSaving3387] = useState(false);
  const [draft3387, setDraft3387] = useState({
    name: '',
    partnerName: '',
    contractCode: '',
    startPeriod: todayIso().slice(0, 7),
    months: 12,
    totalAmount: 0,
    deferredAccount: '3387',
    revenueAccount: '5113',
  });
  const { savedDraft: saved3387Draft, clearDraft: clear3387Draft } = useAutoSaveDraft(
    'deferred_revenue_3387_create',
    create3387Open && Boolean(draft3387.name || draft3387.totalAmount > 0),
    draft3387,
  );
  const [recognizeTarget, setRecognizeTarget] = useState<any | null>(null);
  const [recognizePeriod, setRecognizePeriod] = useState(() => todayIso().slice(0, 7));
  const [recognizeDate, setRecognizeDate] = useState(todayIso);
  const [recognizeAll, setRecognizeAll] = useState(false);

  // Debt Reminder Email state
  const [reminders, setReminders] = useState<any[]>([]);
  const [loadingReminders, setLoadingReminders] = useState(false);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [sendingReminder, setSendingReminder] = useState(false);
  const [reminderDraft, setReminderDraft] = useState({
    partnerName: '',
    recipientEmail: '',
    amountDue: 0,
    subject: '',
    bodyText: '',
  });

  const loadClearing = useCallback(async () => {
    setLoadingClearing(true);
    try {
      const { data } = await generalLedgerApi.getInvoiceClearingCandidates(side);
      setUnpaidInvoices(Array.isArray(data?.unpaidInvoices) ? data.unpaidInvoices : []);
      const vouchers = Array.isArray(data?.availableVouchers) ? data.availableVouchers : [];
      setAvailableVouchers(vouchers);
      setClearingHistory(Array.isArray(data?.history) ? data.history : []);
      if (vouchers.length > 0 && !vouchers.some((v) => v.voucherId === selectedVoucherId)) {
        setSelectedVoucherId(vouchers[0].voucherId);
      }
      setAllocMap({});
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được dữ liệu đối trừ công nợ theo hóa đơn.');
    } finally {
      setLoadingClearing(false);
    }
  }, [side, selectedVoucherId]);

  const loadDeferred = useCallback(async () => {
    setLoadingDeferred(true);
    try {
      const { data } = await generalLedgerApi.listDeferredRevenue();
      setDeferredItems(Array.isArray(data?.items) ? data.items : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh sách doanh thu nhận trước TK 3387.');
    } finally {
      setLoadingDeferred(false);
    }
  }, []);

  const loadReminders = useCallback(async () => {
    setLoadingReminders(true);
    try {
      const { data } = await generalLedgerApi.listDebtReminders();
      setReminders(Array.isArray(data?.items) ? data.items : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được lịch sử gửi email nhắc nợ.');
    } finally {
      setLoadingReminders(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'clearing') void loadClearing();
    else if (mode === 'deferred3387') void loadDeferred();
    else void loadReminders();
  }, [mode, loadClearing, loadDeferred, loadReminders]);

  const activeVoucher = useMemo(
    () => availableVouchers.find((v) => v.voucherId === selectedVoucherId) || null,
    [availableVouchers, selectedVoucherId],
  );
  const totalAllocated = useMemo(
    () => Object.values(allocMap).reduce((s, n) => s + Math.max(0, Math.round(Number(n || 0))), 0),
    [allocMap],
  );

  const handleAutoAllocate = () => {
    if (!activeVoucher) return;
    let budget = Number(activeVoucher.availableAmount || 0);
    const next: Record<string, number> = {};
    for (const inv of unpaidInvoices) {
      if (budget <= 0) break;
      const take = Math.min(budget, Number(inv.remainingAmount || 0));
      if (take > 0) {
        next[inv.documentKey] = take;
        budget -= take;
      }
    }
    setAllocMap(next);
  };

  const handleApplyClearing = async () => {
    if (!activeVoucher || submittingClearing) return;
    const allocations = Object.entries(allocMap)
      .filter(([, amt]) => Number(amt) > 0)
      .map(([documentKey, amount]) => ({ documentKey, amount: Math.round(Number(amount)) }));
    if (allocations.length === 0) {
      message.warning('Nhập số tiền đối trừ cho ít nhất 1 chứng từ hóa đơn.');
      return;
    }
    setSubmittingClearing(true);
    try {
      const { data } = await generalLedgerApi.applyInvoiceClearing({
        side,
        cashVoucherId: activeVoucher.voucherId,
        clearingDate,
        note: clearingNote.trim() || undefined,
        allocations,
      });
      message.success(`Đã đối trừ thành công ${fmtVnd(data.totalCleared)} vào ${data.clearings.length} chứng từ.`);
      setClearingNote('');
      await loadClearing();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thực hiện được đối trừ hóa đơn.');
    } finally {
      setSubmittingClearing(false);
    }
  };

  if (mode === 'clearing') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Alert
          type="info"
          showIcon
          message="Đối trừ chứng từ thanh toán vào từng hóa đơn công nợ (ClearingDebtByInvoice)"
          description="Khớp phiếu thu/báo có (TK 131) hoặc phiếu chi/báo nợ (TK 331) vào từng chứng từ bán hàng/mua hàng cụ thể. Có thể tự động phân bổ FIFO theo hạn thanh toán gần nhất."
        />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <Segmented
            value={side}
            onChange={(val: any) => setSide(val)}
            options={[
              { value: 'receivable', label: 'Đối trừ Phải thu Khách hàng (TK 131)' },
              { value: 'payable', label: 'Đối trừ Phải trả Nhà cung cấp (TK 331)' },
            ]}
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button icon={<ReloadOutlined />} loading={loadingClearing} onClick={() => void loadClearing()}>
              Làm mới
            </Button>
            <ExportMenuButton
              label="Xuất lịch sử đối trừ"
              fileName={`Lich_su_doi_tru_hoa_don_${side}_${todayIso()}`}
              title={`Lịch sử đối trừ hóa đơn ${side === 'receivable' ? 'Phải thu 131' : 'Phải trả 331'}`}
              disabled={clearingHistory.length === 0}
              getMatrix={() => ({
                headers: ['Mã đối trừ', 'Ngày', 'Số phiếu tiền', 'Số hóa đơn/CT', 'Đối tác', 'Số tiền đối trừ', 'Người lập'],
                rows: clearingHistory.map((h) => [h.clearingCode, h.clearingDate, h.cashVoucherCode, h.documentCode, h.partnerName, h.amount, h.createdBy]),
              })}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 12 }}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Phiếu thu hoặc chi còn số dư chưa phân bổ</div>
            <Select
              value={selectedVoucherId || undefined}
              placeholder="Chọn phiếu tiền để đối trừ"
              style={{ width: '100%' }}
              onChange={(val: string) => {
                setSelectedVoucherId(val);
                setAllocMap({});
              }}
              options={availableVouchers.map((v) => ({
                value: v.voucherId,
                label: `${v.code} · ${v.transactionDate} · ${v.partnerName || 'Đối tác'} · Còn ${fmtVnd(v.availableAmount)}`,
              }))}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày đối trừ</div>
            <Input type="date" value={clearingDate} onChange={(e: any) => setClearingDate(e.target.value)} />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Diễn giải đối trừ</div>
            <Input value={clearingNote} onChange={(e: any) => setClearingNote(e.target.value)} placeholder="Đối trừ công nợ theo hóa đơn" />
          </div>
        </div>

        {activeVoucher && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
              Số dư chưa đối trừ của phiếu <span style={{ color: '#009688' }}>{activeVoucher.code}</span>: {fmtVnd(activeVoucher.availableAmount)} · Đang phân bổ: <span style={{ color: totalAllocated > activeVoucher.availableAmount ? '#DC2626' : '#16A34A' }}>{fmtVnd(totalAllocated)}</span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={handleAutoAllocate}>Phân bổ tự động theo hạn nợ</Button>
              <Button
                type="primary"
                icon={<SwapOutlined />}
                loading={submittingClearing}
                disabled={totalAllocated <= 0 || totalAllocated > activeVoucher.availableAmount}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void handleApplyClearing()}
              >
                Xác nhận đối trừ ({fmtVnd(totalAllocated)})
              </Button>
            </div>
          </div>
        )}

        <div className="transparent-table-card">
          <KTable
            rowKey="documentKey"
            loading={loadingClearing}
            dataSource={unpaidInvoices}
            pagination={{ pageSize: 8 }}
            exportFileName={`Hoa_don_con_no_${side}_${todayIso()}`}
            locale={{ emptyText: 'Không có hóa đơn hoặc chứng từ nào còn công nợ chưa thanh toán.' }}
            columns={[
              { title: 'Số CT', dataIndex: 'code', key: 'code', width: 140 },
              { title: 'Ngày CT', dataIndex: 'documentDate', key: 'documentDate', width: 105 },
              { title: 'Hạn TT', dataIndex: 'dueDate', key: 'dueDate', width: 105 },
              { title: 'Đối tác', dataIndex: 'partnerName', key: 'partnerName' },
              { title: 'Tổng tiền', dataIndex: 'totalAmount', key: 'totalAmount', width: 130, render: (v: number) => fmtVnd(v) },
              { title: 'Còn phải TT', dataIndex: 'remainingAmount', key: 'remainingAmount', width: 130, render: (v: number) => <span style={{ color: '#DC2626' }}>{fmtVnd(v)}</span> },
              {
                title: 'Số tiền đối trừ lần này (VND)',
                key: 'alloc',
                width: 195,
                render: (_: unknown, row: any) => (
                  <Input
                    type="number"
                    min={0}
                    max={row.remainingAmount}
                    value={allocMap[row.documentKey] ?? 0}
                    onChange={(e: any) =>
                      setAllocMap((prev) => ({
                        ...prev,
                        [row.documentKey]: Math.min(row.remainingAmount, Math.max(0, Number(e.target.value) || 0)),
                      }))
                    }
                  />
                ),
              },
            ]}
          />
        </div>

        {clearingHistory.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 14 }}>Lịch sử đối trừ chứng từ đã thực hiện</div>
            <div className="transparent-table-card">
              <KTable
                rowKey="key"
                dataSource={clearingHistory}
                pagination={{ pageSize: 6 }}
                exportFileName={`Lich_su_doi_tru_${side}_${todayIso()}`}
                columns={[
                  { title: 'Mã đối trừ', dataIndex: 'clearingCode', key: 'clearingCode', width: 155 },
                  { title: 'Ngày', dataIndex: 'clearingDate', key: 'clearingDate', width: 105 },
                  { title: 'Phiếu tiền', dataIndex: 'cashVoucherCode', key: 'cashVoucherCode', width: 145 },
                  { title: 'Chứng từ/HĐ', dataIndex: 'documentCode', key: 'documentCode', width: 145 },
                  { title: 'Đối tác', dataIndex: 'partnerName', key: 'partnerName' },
                  { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 135, render: (v: number) => fmtVnd(v) },
                  { title: 'Người lập', dataIndex: 'createdBy', key: 'createdBy', width: 140 },
                ]}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'deferred3387') {
    const total3387 = deferredItems.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
    const recognized3387 = deferredItems.reduce((s, i) => s + Number(i.recognizedAmount || 0), 0);
    const remaining3387 = deferredItems.reduce((s, i) => s + Number(i.remainingAmount || 0), 0);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng doanh thu nhận trước (TK 3387)</div>
            <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{fmtVnd(total3387)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Đã kết chuyển doanh thu (TK 511)</div>
            <div style={{ fontSize: 20, color: '#16A34A', marginTop: 4 }}>{fmtVnd(recognized3387)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Còn lại chưa thực hiện (Dư Có TK 3387)</div>
            <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{fmtVnd(remaining3387)}</div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 14.5 }}>Phân bổ Doanh thu nhận trước nhiều kỳ (Nợ TK 3387 / Có TK 511)</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button icon={<ReloadOutlined />} loading={loadingDeferred} onClick={() => void loadDeferred()}>
              Làm mới
            </Button>
            <ExportMenuButton
              fileName={`Phan_bo_doanh_thu_nhan_truoc_3387_${todayIso()}`}
              title="Sổ theo dõi phân bổ Doanh thu nhận trước (TK 3387)"
              disabled={deferredItems.length === 0}
              getMatrix={() => ({
                headers: ['Mã 3387', 'Khoản doanh thu', 'Khách hàng', 'Kỳ bắt đầu', 'Số kỳ', 'Tổng giá trị', 'Phân bổ/tháng', 'Đã ghi nhận 511', 'Còn lại 3387', 'Trạng thái'],
                rows: deferredItems.map((i) => [
                  i.code, i.name, i.partnerName, i.startPeriod, i.months, i.totalAmount, i.monthlyAmount, i.recognizedAmount, i.remainingAmount, i.status,
                ]),
              })}
            />
            <Button
              type="primary"
              icon={<PlusOutlined />}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => setCreate3387Open(true)}
            >
              Thêm khoản nhận trước 3387
            </Button>
          </div>
        </div>

        <div className="transparent-table-card">
          <KTable
            rowKey="key"
            loading={loadingDeferred}
            dataSource={deferredItems}
            pagination={{ pageSize: 10 }}
            exportFileName={`Doanh_thu_nhan_truoc_3387_${todayIso()}`}
            locale={{ emptyText: 'Chưa có khoản doanh thu nhận trước TK 3387 nào.' }}
            columns={[
              { title: 'Mã 3387', dataIndex: 'code', key: 'code', width: 145 },
              { title: 'Tên hợp đồng hoặc gói dịch vụ', dataIndex: 'name', key: 'name' },
              { title: 'Khách hàng', dataIndex: 'partnerName', key: 'partnerName', width: 170 },
              { title: 'Bắt đầu / Kỳ', key: 'period', width: 120, render: (_: unknown, r: any) => `${r.startPeriod} (${r.months}T)` },
              { title: 'Tổng tiền', dataIndex: 'totalAmount', key: 'totalAmount', width: 130, render: (v: number) => fmtVnd(v) },
              { title: 'Đã ghi 511', dataIndex: 'recognizedAmount', key: 'recognizedAmount', width: 130, render: (v: number) => <span style={{ color: '#16A34A' }}>{fmtVnd(v)}</span> },
              { title: 'Còn lại 3387', dataIndex: 'remainingAmount', key: 'remainingAmount', width: 130, render: (v: number) => <span style={{ color: '#009688' }}>{fmtVnd(v)}</span> },
              { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 130, render: (s: string) => <Tag color={s === 'Đã phân bổ hết' ? 'success' : 'processing'}>{s}</Tag> },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 145,
                render: (_: unknown, row: any) =>
                  row.remainingAmount > 0 ? (
                    <Button
                      type="primary"
                      icon={<CheckCircleOutlined />}
                      style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                      onClick={() => {
                        setRecognizeTarget(row);
                        const nextPending = (row.schedule || []).find((s: any) => s.status !== 'Đã phân bổ');
                        setRecognizePeriod(nextPending?.period || todayIso().slice(0, 7));
                        setRecognizeAll(false);
                      }}
                    >
                      Phân bổ 511
                    </Button>
                  ) : (
                    <span>Hoàn tất</span>
                  ),
              },
            ]}
          />
        </div>

        <Modal title="Thêm khoản Doanh thu nhận trước (TK 3387)" open={create3387Open} onCancel={() => setCreate3387Open(false)} footer={null} width={660}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            {saved3387Draft && (
              <Alert
                type="info"
                showIcon
                message={`Có bản nháp tự động lưu lúc ${String(saved3387Draft.savedAt).slice(11, 19)}`}
                description={
                  <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                    <Button onClick={() => setDraft3387(saved3387Draft.data)}>Khôi phục nháp</Button>
                    <Button onClick={clear3387Draft}>Xóa nháp</Button>
                  </div>
                }
              />
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Tên khoản doanh thu nhận trước</div>
                <Input value={draft3387.name} onChange={(e: any) => setDraft3387((p) => ({ ...p, name: e.target.value }))} placeholder="Thuê máy chủ Cloud 12 tháng" />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Khách hàng</div>
                <PartnerNameField
                  type="customer"
                  allowWalkIn
                  value={draft3387.partnerName}
                  onChange={(name) => setDraft3387((p) => ({ ...p, partnerName: name }))}
                  placeholder="Chọn khách hàng"
                />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Tổng giá trị nhận trước (VND)</div>
                <Input type="number" min={0} value={draft3387.totalAmount} onChange={(e: any) => setDraft3387((p) => ({ ...p, totalAmount: Math.max(0, Number(e.target.value) || 0) }))} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Số kỳ phân bổ (tháng)</div>
                <Input type="number" min={1} max={120} value={draft3387.months} onChange={(e: any) => setDraft3387((p) => ({ ...p, months: Math.max(1, Number(e.target.value) || 1) }))} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Kỳ bắt đầu phân bổ</div>
                <Input value={draft3387.startPeriod} placeholder="2026-12" onChange={(e: any) => setDraft3387((p) => ({ ...p, startPeriod: e.target.value }))} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>TK doanh thu đích</div>
                <CoaAccountSelect
                  value={draft3387.revenueAccount}
                  placeholder="5113"
                  onChange={(val) => setDraft3387((p) => ({ ...p, revenueAccount: val }))}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setCreate3387Open(false)}>Hủy</Button>
              <Button
                type="primary"
                loading={saving3387}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={async () => {
                  if (!draft3387.name.trim() || draft3387.totalAmount <= 0) {
                    message.error('Nhập tên khoản doanh thu và tổng số tiền lớn hơn 0.');
                    return;
                  }
                  setSaving3387(true);
                  try {
                    await generalLedgerApi.createDeferredRevenue(draft3387);
                    clear3387Draft();
                    message.success('Đã lập lịch phân bổ Doanh thu nhận trước TK 3387.');
                    setCreate3387Open(false);
                    setDraft3387({ name: '', partnerName: '', contractCode: '', startPeriod: todayIso().slice(0, 7), months: 12, totalAmount: 0, deferredAccount: '3387', revenueAccount: '5113' });
                    await loadDeferred();
                  } catch (err: any) {
                    message.error(err?.response?.data?.message || 'Không tạo được lịch phân bổ 3387.');
                  } finally {
                    setSaving3387(false);
                  }
                }}
              >
                Lưu lịch phân bổ 3387
              </Button>
            </div>
          </div>
        </Modal>

        <Modal title={`Phân bổ doanh thu TK 3387 sang TK 511 · ${recognizeTarget?.code || ''}`} open={Boolean(recognizeTarget)} onCancel={() => setRecognizeTarget(null)} footer={null} width={540}>
          {recognizeTarget && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                Khoản mục: {recognizeTarget.name} · Còn lại TK 3387: {fmtVnd(recognizeTarget.remainingAmount)}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Kỳ phân bổ</div>
                  <Input value={recognizePeriod} placeholder="2026-12" onChange={(e: any) => setRecognizePeriod(e.target.value)} />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày hạch toán Sổ Cái</div>
                  <Input type="date" value={recognizeDate} onChange={(e: any) => setRecognizeDate(e.target.value)} />
                </div>
              </div>
              <Checkbox checked={recognizeAll} onChange={(e: any) => setRecognizeAll(Boolean(e.target.checked))}>
                Kết chuyển toàn bộ số dư còn lại ({fmtVnd(recognizeTarget.remainingAmount)}) vào doanh thu kỳ này (khi thanh lý sớm hợp đồng)
              </Checkbox>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <Button onClick={() => setRecognizeTarget(null)}>Hủy</Button>
                <Button
                  type="primary"
                  loading={saving3387}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={async () => {
                    setSaving3387(true);
                    try {
                      const { data } = await generalLedgerApi.recognizeDeferredRevenue(recognizeTarget.key, {
                        period: recognizePeriod,
                        entryDate: recognizeDate,
                        recognizeAllRemaining: recognizeAll,
                      });
                      message.success(`Đã kết chuyển ${fmtVnd(data.glRecord.amount)} (Nợ 3387 / Có 511 · ${data.glRecord.voucherCode}).`);
                      setRecognizeTarget(null);
                      await loadDeferred();
                    } catch (err: any) {
                      message.error(err?.response?.data?.message || 'Không ghi nhận được phân bổ TK 3387.');
                    } finally {
                      setSaving3387(false);
                    }
                  }}
                >
                  Ghi sổ Nợ 3387 / Có 511
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    );
  }

  // Debt Reminder Email mode
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 14.5 }}>Nhắc nợ công nợ Khách hàng qua Email (SMTP doanh nghiệp)</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} loading={loadingReminders} onClick={() => void loadReminders()}>
            Làm mới
          </Button>
          <ExportMenuButton
            fileName={`Lich_su_nhac_no_email_${todayIso()}`}
            title="Lịch sử gửi email nhắc nợ khách hàng"
            disabled={reminders.length === 0}
            getMatrix={() => ({
              headers: ['Ngày gửi', 'Khách hàng', 'Email nhận', 'Số tiền nhắc', 'Tiêu đề', 'Trạng thái gửi', 'Người gửi'],
              rows: reminders.map((r) => [r.sentDate, r.partnerName, r.recipientEmail, r.amountDue, r.subject, r.deliveryStatus, r.sentBy]),
            })}
          />
          <Button
            type="primary"
            icon={<MailOutlined />}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => {
              setReminderDraft({
                partnerName: '',
                recipientEmail: '',
                amountDue: 0,
                subject: 'Thông báo đối chiếu và đề nghị thanh toán công nợ đến hạn',
                bodyText: 'Kính gửi Quý khách hàng,\n\nTheo số liệu đối chiếu công nợ đến hôm nay, khoản thanh toán của Quý công ty đã đến hạn. Kính mong Quý khách kiểm tra và thanh toán sớm.\n\nTrân trọng cảm ơn.',
              });
              setReminderModalOpen(true);
            }}
          >
            Gửi Email nhắc nợ mới
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="key"
          loading={loadingReminders}
          dataSource={reminders}
          pagination={{ pageSize: 10 }}
          exportFileName={`Nhac_no_email_${todayIso()}`}
          locale={{ emptyText: 'Chưa có lịch sử gửi email nhắc nợ nào.' }}
          columns={[
            { title: 'Ngày gửi', dataIndex: 'sentDate', key: 'sentDate', width: 110 },
            { title: 'Khách hàng', dataIndex: 'partnerName', key: 'partnerName', width: 190 },
            { title: 'Email nhận', dataIndex: 'recipientEmail', key: 'recipientEmail', width: 210 },
            { title: 'Số tiền nhắc', dataIndex: 'amountDue', key: 'amountDue', width: 135, render: (v: number) => fmtVnd(v) },
            { title: 'Tiêu đề', dataIndex: 'subject', key: 'subject' },
            {
              title: 'Kết quả SMTP',
              dataIndex: 'deliveryStatus',
              key: 'deliveryStatus',
              width: 190,
              render: (s: string) => <Tag color={s === 'Đã gửi thành công' ? 'success' : 'warning'}>{s}</Tag>,
            },
          ]}
        />
      </div>

      <Modal title="Gửi Email nhắc thanh toán công nợ (TK 131)" open={reminderModalOpen} onCancel={() => setReminderModalOpen(false)} footer={null} width={640}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tên khách hàng</div>
              <PartnerNameField
                type="customer"
                allowWalkIn
                value={reminderDraft.partnerName}
                onChange={(name, contact) =>
                  setReminderDraft((p) => ({
                    ...p,
                    partnerName: name,
                    recipientEmail: contact?.email || p.recipientEmail,
                  }))
                }
                placeholder="Chọn khách hàng"
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Email nhận thông báo</div>
              <Input value={reminderDraft.recipientEmail} onChange={(e: any) => setReminderDraft((p) => ({ ...p, recipientEmail: e.target.value }))} placeholder="ketoan@khachhang.vn" />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền đến hạn (VND)</div>
              <Input type="number" min={0} value={reminderDraft.amountDue} onChange={(e: any) => setReminderDraft((p) => ({ ...p, amountDue: Math.max(0, Number(e.target.value) || 0) }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tiêu đề email</div>
              <Input value={reminderDraft.subject} onChange={(e: any) => setReminderDraft((p) => ({ ...p, subject: e.target.value }))} />
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Nội dung thư nhắc nợ</div>
            <Input.TextArea rows={5} value={reminderDraft.bodyText} onChange={(e: any) => setReminderDraft((p) => ({ ...p, bodyText: e.target.value }))} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setReminderModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              icon={<MailOutlined />}
              loading={sendingReminder}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={async () => {
                if (!reminderDraft.partnerName.trim() || !reminderDraft.recipientEmail.trim() || reminderDraft.amountDue <= 0) {
                  message.error('Nhập đầy đủ tên khách hàng, email hợp lệ và số tiền đến hạn.');
                  return;
                }
                setSendingReminder(true);
                try {
                  const { data } = await generalLedgerApi.sendDebtReminderEmail(reminderDraft);
                  message.success(`Đã xử lý gửi nhắc nợ: ${data.reminder.deliveryStatus}.`);
                  setReminderModalOpen(false);
                  await loadReminders();
                } catch (err: any) {
                  message.error(err?.response?.data?.message || 'Không gửi được email nhắc nợ.');
                } finally {
                  setSendingReminder(false);
                }
              }}
            >
              Gửi Email nhắc nợ
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
