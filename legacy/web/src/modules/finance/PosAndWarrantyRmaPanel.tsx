import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  PlusOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  SearchOutlined,
  ShopOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { Alert, Button, Input, Modal, Segmented, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { accountingDepthApi, financeBankAccountsApi, generalLedgerApi, type FinanceBankAccount } from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import { InventoryItemSelect, PartnerNameField } from './FinanceMasterSelects';

interface PosCartLine {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const RMA_STATUS_COLOR: Record<string, string> = {
  'Tiếp nhận': 'default',
  'Đang xử lý': 'processing',
  'Chờ linh kiện': 'warning',
  'Đã hoàn thành': 'success',
  'Đã hủy': 'error',
};

const RMA_ACTION_OPTIONS = [
  { value: 'assign', label: '1. Phân công kỹ thuật viên' },
  { value: 'reschedule', label: '2. Dời ngày hẹn trả' },
  { value: 'verify_serial', label: '3. Xác minh Serial và Số hóa đơn' },
  { value: 'request_parts', label: '4. Yêu cầu linh kiện thay thế' },
  { value: 'claim_1388', label: '5. Chuyển đòi hãng bảo hành (TK 1388)' },
  { value: 'quote_out', label: '6. Lập báo giá sửa chữa ngoài bảo hành' },
  { value: 'complete', label: '7. Hoàn thành và trả thiết bị' },
  { value: 'cancel', label: '8. Hủy phiếu bảo hành có lý do' },
] as const;

export const PosAndWarrantyRmaPanel: React.FC<{ mode: 'pos' | 'rma' }> = ({ mode }) => {
  // POS state
  const [shifts, setShifts] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [bankAccounts, setBankAccounts] = useState<FinanceBankAccount[]>([]);
  const [catalogItems, setCatalogItems] = useState<any[]>([]);
  const [posLoading, setPosLoading] = useState(false);
  const [posHistoryTab, setPosHistoryTab] = useState<'orders' | 'shifts'>('orders');

  const [openShiftModal, setOpenShiftModal] = useState(false);
  const [storeName, setStoreName] = useState('Cửa hàng chính');
  const [openingCash, setOpeningCash] = useState<number>(0);
  const [openShiftNote, setOpenShiftNote] = useState('');
  const [shiftSubmitting, setShiftSubmitting] = useState(false);

  const [closeShiftTarget, setCloseShiftTarget] = useState<any | null>(null);
  const [actualClosingCash, setActualClosingCash] = useState<number>(0);
  const [closeShiftNote, setCloseShiftNote] = useState('');

  const [customerName, setCustomerName] = useState('Khách lẻ tại quầy');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'transfer'>('transfer');
  const [selectedBankId, setSelectedBankId] = useState('');
  const [cartLines, setCartLines] = useState<PosCartLine[]>([
    { id: crypto.randomUUID(), sku: '', name: '', quantity: 1, unitPrice: 0 },
  ]);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);

  // RMA state
  const [tickets, setTickets] = useState<any[]>([]);
  const [rmaLoading, setRmaLoading] = useState(false);
  const [rmaSearch, setRmaSearch] = useState('');
  const [rmaStatusFilter, setRmaStatusFilter] = useState<string>('all');
  const [createRmaOpen, setCreateRmaOpen] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [exchangeSaving, setExchangeSaving] = useState(false);
  const [exchangeDraft, setExchangeDraft] = useState({
    customerName: '',
    originalProduct: '',
    originalSerial: '',
    originalPriceVnd: 0,
    replacementProduct: '',
    replacementSerial: '',
    replacementPriceVnd: 0,
    vatRatePct: 10,
  });
  const [rmaSubmitting, setRmaSubmitting] = useState(false);
  const [newRma, setNewRma] = useState({
    customerName: '',
    customerPhone: '',
    productName: '',
    serialNumber: '',
    invoiceNumber: '',
    dueDate: todayIso(),
    technicianName: '',
    warrantyType: 'in_warranty' as 'in_warranty' | 'out_of_warranty' | 'manufacturer_claim',
    issueDescription: '',
    provision3521Vnd: 0,
  });

  const [actionTicket, setActionTicket] = useState<any | null>(null);
  const [rmaAction, setRmaAction] = useState<'assign' | 'reschedule' | 'verify_serial' | 'request_parts' | 'claim_1388' | 'quote_out' | 'complete' | 'cancel'>('assign');
  const [actionTechnician, setActionTechnician] = useState('');
  const [actionDueDate, setActionDueDate] = useState(todayIso);
  const [actionSerial, setActionSerial] = useState('');
  const [actionInvoice, setActionInvoice] = useState('');
  const [actionPartsCost, setActionPartsCost] = useState<number>(0);
  const [actionClaim1388, setActionClaim1388] = useState<number>(0);
  const [actionQuoteOut, setActionQuoteOut] = useState<number>(0);
  const [actionNote, setActionNote] = useState('');

  const loadPos = useCallback(async () => {
    setPosLoading(true);
    try {
      const [posRes, bankRes, invList] = await Promise.all([
        generalLedgerApi.listPosShifts(),
        financeBankAccountsApi.getAll().catch(() => ({ data: { data: [] } })),
        dataService.refreshGenericData('finance_inventory').catch(() => []),
      ]);
      setShifts(Array.isArray(posRes.data?.shifts) ? posRes.data.shifts : []);
      setOrders(Array.isArray(posRes.data?.orders) ? posRes.data.orders : []);
      const banks = Array.isArray(bankRes.data?.data) ? bankRes.data.data : [];
      setBankAccounts(banks);
      if (banks.length > 0 && !selectedBankId) {
        setSelectedBankId(String(banks[0].key || ''));
      }
      setCatalogItems(Array.isArray(invList) ? invList : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được dữ liệu bán lẻ quầy POS.');
    } finally {
      setPosLoading(false);
    }
  }, [selectedBankId]);

  const loadRma = useCallback(async () => {
    setRmaLoading(true);
    try {
      const { data } = await generalLedgerApi.listRmaTickets();
      setTickets(Array.isArray(data?.tickets) ? data.tickets : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh sách phiếu bảo hành RMA.');
    } finally {
      setRmaLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'pos') void loadPos();
    else void loadRma();
  }, [mode, loadPos, loadRma]);

  const activeShift = useMemo(() => shifts.find((s) => s.status === 'Đang mở ca') || null, [shifts]);
  const cartTotal = useMemo(
    () => cartLines.reduce((sum, l) => sum + Math.round(Math.max(0, l.quantity) * Math.max(0, l.unitPrice)), 0),
    [cartLines],
  );
  const selectedBank = useMemo(
    () => bankAccounts.find((b) => String(b.key) === selectedBankId) || bankAccounts[0] || null,
    [bankAccounts, selectedBankId],
  );

  useEffect(() => {
    if (mode !== 'pos' || paymentMethod !== 'transfer' || cartTotal <= 0) {
      setQrDataUrl('');
      return;
    }
    const bankLabel = selectedBank ? `${selectedBank.bankName} ${selectedBank.accountNumber}` : 'VIETQR';
    const payload = `VIETQR|BANK:${bankLabel}|AMT:${cartTotal}|NOTE:POS ${customerName || 'KHACH LE'}`;
    let alive = true;
    void QRCode.toDataURL(payload, { width: 170, margin: 1 })
      .then((url) => {
        if (alive) setQrDataUrl(url);
      })
      .catch(() => {
        if (alive) setQrDataUrl('');
      });
    return () => {
      alive = false;
    };
  }, [mode, paymentMethod, cartTotal, selectedBank, customerName]);

  const handleOpenShift = async () => {
    if (shiftSubmitting) return;
    if (!storeName.trim()) {
      message.error('Vui lòng nhập tên cửa hàng hoặc quầy bán.');
      return;
    }
    setShiftSubmitting(true);
    try {
      const { data } = await generalLedgerApi.openPosShift({
        storeName: storeName.trim(),
        openingCash,
        note: openShiftNote.trim() || undefined,
      });
      message.success(`Đã mở ca bán hàng ${data?.shift?.shiftCode || ''}.`);
      setOpenShiftModal(false);
      setOpeningCash(0);
      setOpenShiftNote('');
      await loadPos();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không mở được ca bán hàng.');
    } finally {
      setShiftSubmitting(false);
    }
  };

  const handleCloseShift = async () => {
    if (!closeShiftTarget || shiftSubmitting) return;
    setShiftSubmitting(true);
    try {
      const { data } = await generalLedgerApi.closePosShift(closeShiftTarget.key, {
        actualClosingCash,
        note: closeShiftNote.trim() || undefined,
      });
      const variance = Number(data?.shift?.varianceVnd || 0);
      message.success(
        `Đã đóng ca ${closeShiftTarget.shiftCode}. Chênh lệch tiền mặt két: ${fmtVnd(variance)}.`,
      );
      setCloseShiftTarget(null);
      setCloseShiftNote('');
      await loadPos();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không đóng được ca bán hàng.');
    } finally {
      setShiftSubmitting(false);
    }
  };

  const handleCheckoutOrder = async () => {
    if (!activeShift || checkoutSubmitting) return;
    const validLines = cartLines.filter((l) => l.name.trim() && l.quantity > 0);
    if (validLines.length === 0) {
      message.error('Vui lòng nhập ít nhất 1 mặt hàng hoặc dịch vụ cho đơn bán quầy.');
      return;
    }
    setCheckoutSubmitting(true);
    try {
      const { data } = await generalLedgerApi.createPosOrder({
        shiftKey: activeShift.key,
        customerName: customerName.trim() || 'Khách lẻ tại quầy',
        paymentMethod,
        lines: validLines.map((l) => ({
          name: l.name.trim(),
          sku: l.sku.trim() || undefined,
          quantity: Number(l.quantity),
          unitPrice: Math.round(Number(l.unitPrice || 0)),
        })),
      });
      message.success(`Đã thanh toán đơn bán quầy ${data?.order?.orderCode || ''} (${fmtVnd(data?.order?.totalAmount || cartTotal)}).`);
      setCartLines([{ id: crypto.randomUUID(), sku: '', name: '', quantity: 1, unitPrice: 0 }]);
      setCustomerName('Khách lẻ tại quầy');
      await loadPos();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lập được đơn bán hàng POS.');
    } finally {
      setCheckoutSubmitting(false);
    }
  };

  const handleCreateRma = async () => {
    if (rmaSubmitting) return;
    if (!newRma.customerName.trim() || !newRma.productName.trim()) {
      message.error('Vui lòng nhập tên khách hàng và tên thiết bị tiếp nhận bảo hành.');
      return;
    }
    setRmaSubmitting(true);
    try {
      const { data } = await generalLedgerApi.createRmaTicket(newRma);
      message.success(`Đã tiếp nhận phiếu bảo hành ${data?.ticket?.ticketCode || ''}.`);
      setCreateRmaOpen(false);
      setNewRma({
        customerName: '',
        customerPhone: '',
        productName: '',
        serialNumber: '',
        invoiceNumber: '',
        dueDate: todayIso(),
        technicianName: '',
        warrantyType: 'in_warranty',
        issueDescription: '',
        provision3521Vnd: 0,
      });
      await loadRma();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tạo được phiếu bảo hành RMA.');
    } finally {
      setRmaSubmitting(false);
    }
  };

  const openRmaActionModal = (ticket: any) => {
    setActionTicket(ticket);
    setRmaAction('assign');
    setActionTechnician(ticket.technicianName || '');
    setActionDueDate(ticket.dueDate || todayIso());
    setActionSerial(ticket.serialNumber || '');
    setActionInvoice(ticket.invoiceNumber || '');
    setActionPartsCost(Number(ticket.partsCostVnd || 0));
    setActionClaim1388(Number(ticket.manufacturerClaim1388Vnd || 0));
    setActionQuoteOut(Number(ticket.customerQuoteVnd || 0));
    setActionNote('');
  };

  const handleRunRmaAction = async () => {
    if (!actionTicket || rmaSubmitting) return;
    setRmaSubmitting(true);
    try {
      await generalLedgerApi.runRmaAction(actionTicket.key, {
        action: rmaAction,
        technicianName: actionTechnician.trim() || undefined,
        dueDate: actionDueDate || undefined,
        serialNumber: actionSerial.trim() || undefined,
        invoiceNumber: actionInvoice.trim() || undefined,
        partsCostVnd: actionPartsCost,
        manufacturerClaim1388Vnd: actionClaim1388,
        customerQuoteVnd: actionQuoteOut,
        note: actionNote.trim() || undefined,
      });
      message.success(`Đã cập nhật nghiệp vụ bảo hành cho phiếu ${actionTicket.ticketCode}.`);
      setActionTicket(null);
      await loadRma();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không cập nhật được phiếu bảo hành RMA.');
    } finally {
      setRmaSubmitting(false);
    }
  };

  const filteredTickets = useMemo(() => {
    const q = rmaSearch.trim().toLowerCase();
    return tickets.filter((t) => {
      if (rmaStatusFilter !== 'all' && t.status !== rmaStatusFilter) return false;
      if (
        q &&
        ![t.ticketCode, t.customerName, t.customerPhone, t.productName, t.serialNumber, t.technicianName]
          .some((v) => String(v || '').toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [tickets, rmaSearch, rmaStatusFilter]);

  if (mode === 'pos') {
    const expectedCloseCash = closeShiftTarget
      ? Math.round(Number(closeShiftTarget.openingCash || 0)) + Math.round(Number(closeShiftTarget.cashSalesVnd || 0))
      : 0;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Ca bán hàng đang mở</div>
            <div style={{ fontSize: 18, color: activeShift ? '#009688' : '#64748B', marginTop: 4 }}>
              {activeShift ? activeShift.shiftCode : 'Chưa mở ca'}
            </div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tiền mặt trong ca hiện tại</div>
            <div style={{ fontSize: 18, color: '#16A34A', marginTop: 4 }}>
              {fmtVnd(Number(activeShift?.openingCash || 0) + Number(activeShift?.cashSalesVnd || 0))}
            </div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Chuyển khoản VietQR ca hiện tại</div>
            <div style={{ fontSize: 18, color: '#009688', marginTop: 4 }}>{fmtVnd(activeShift?.transferSalesVnd || 0)}</div>
          </div>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng đơn bán lẻ POS</div>
            <div style={{ fontSize: 18, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{orders.length} đơn</div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!activeShift ? (
              <Button
                type="primary"
                icon={<ShopOutlined />}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => setOpenShiftModal(true)}
              >
                Mở ca bán hàng mới
              </Button>
            ) : (
              <Button
                danger
                onClick={() => {
                  setCloseShiftTarget(activeShift);
                  setActualClosingCash(Number(activeShift.openingCash || 0) + Number(activeShift.cashSalesVnd || 0));
                }}
              >
                Đóng ca {activeShift.shiftCode} và kiểm két
              </Button>
            )}
            <Button icon={<ReloadOutlined />} loading={posLoading} onClick={() => void loadPos()}>
              Làm mới
            </Button>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <ExportMenuButton
              label="Xuất đơn POS"
              fileName={`Don_ban_le_POS_${todayIso()}`}
              title="Danh sách đơn bán lẻ quầy POS"
              disabled={orders.length === 0}
              getMatrix={() => ({
                headers: ['Mã đơn POS', 'Ca bán hàng', 'Ngày bán', 'Khách hàng', 'Hình thức TT', 'Tổng tiền (VND)', 'Thu ngân', 'Trạng thái'],
                rows: orders.map((o) => [
                  o.orderCode,
                  o.shiftKey,
                  o.orderDate,
                  o.customerName,
                  o.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản VietQR',
                  o.totalAmount,
                  o.cashierName,
                  o.status,
                ]),
              })}
            />
            <ExportMenuButton
              label="Xuất sổ ca POS"
              fileName={`So_ca_ban_hang_POS_${todayIso()}`}
              title="Danh sách ca bán hàng POS"
              disabled={shifts.length === 0}
              getMatrix={() => ({
                headers: ['Mã ca', 'Cửa hàng', 'Thu ngân', 'Tiền đầu ca', 'Doanh thu TM', 'Doanh thu QR', 'Số đơn', 'Thực tế đóng ca', 'Chênh lệch', 'Trạng thái'],
                rows: shifts.map((s) => [
                  s.shiftCode,
                  s.storeName,
                  s.cashierName,
                  s.openingCash,
                  s.cashSalesVnd,
                  s.transferSalesVnd,
                  s.orderCount,
                  s.actualClosingCash ?? '',
                  s.varianceVnd ?? 0,
                  s.status,
                ]),
              })}
            />
          </div>
        </div>

        {activeShift && (
          <div
            style={{
              background: 'var(--bg-surface, #FFFFFF)',
              border: '1px solid var(--border-color, #E2E8F0)',
              borderRadius: 8,
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Bán hàng nhanh tại quầy ({activeShift.shiftCode})</div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <PartnerNameField
                  type="customer"
                  allowWalkIn
                  value={customerName}
                  onChange={(name) => setCustomerName(name)}
                  placeholder="Chọn khách hàng"
                  style={{ width: 260 }}
                />
                <Segmented
                  value={paymentMethod}
                  onChange={(val: any) => setPaymentMethod(val)}
                  options={[
                    { value: 'transfer', label: 'Chuyển khoản VietQR' },
                    { value: 'cash', label: 'Tiền mặt tại két' },
                  ]}
                />
                {paymentMethod === 'transfer' && bankAccounts.length > 0 && (
                  <Select
                    value={selectedBankId}
                    onChange={(val: string) => setSelectedBankId(val)}
                    style={{ width: 240 }}
                    options={bankAccounts.map((b) => ({
                      value: String(b.key),
                      label: `${b.bankName} (${b.accountNumber})`,
                    }))}
                  />
                )}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: paymentMethod === 'transfer' && qrDataUrl ? 'minmax(0, 1fr) 220px' : '1fr', gap: 14, alignItems: 'start' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {cartLines.map((line) => (
                  <div key={line.id} style={{ display: 'grid', gridTemplateColumns: '180px minmax(180px, 1fr) 90px 130px 120px 44px', gap: 8, alignItems: 'center' }}>
                    <Select
                      showSearch
                      allowClear
                      placeholder="Chọn từ kho..."
                      value={line.sku || undefined}
                      style={{ width: '100%' }}
                      options={catalogItems.map((it) => ({
                        value: String(it.sku || it.key),
                        label: `${it.sku || ''} · ${it.name || ''}`,
                      }))}
                      onChange={(skuVal: string) => {
                        const hit = catalogItems.find((it) => String(it.sku || it.key) === skuVal);
                        setCartLines((prev) =>
                          prev.map((row) =>
                            row.id === line.id
                              ? {
                                  ...row,
                                  sku: skuVal || '',
                                  name: hit ? String(hit.name || '') : row.name,
                                  unitPrice: hit ? Number(hit.unitPrice || 0) : row.unitPrice,
                                }
                              : row,
                          ),
                        );
                      }}
                    />
                    <Input
                      value={line.name}
                      placeholder="Tên hàng hóa hoặc dịch vụ"
                      onChange={(e: any) =>
                        setCartLines((prev) => prev.map((row) => (row.id === line.id ? { ...row, name: e.target.value } : row)))
                      }
                    />
                    <Input
                      type="number"
                      min={0.01}
                      step={1}
                      value={line.quantity}
                      onChange={(e: any) =>
                        setCartLines((prev) =>
                          prev.map((row) => (row.id === line.id ? { ...row, quantity: Math.max(0, Number(e.target.value) || 0) } : row)),
                        )
                      }
                    />
                    <Input
                      type="number"
                      min={0}
                      value={line.unitPrice}
                      onChange={(e: any) =>
                        setCartLines((prev) =>
                          prev.map((row) => (row.id === line.id ? { ...row, unitPrice: Math.max(0, Number(e.target.value) || 0) } : row)),
                        )
                      }
                    />
                    <div style={{ textAlign: 'right', fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
                      {fmtVnd(line.quantity * line.unitPrice)}
                    </div>
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      disabled={cartLines.length === 1}
                      onClick={() => setCartLines((prev) => prev.filter((row) => row.id !== line.id))}
                    />
                  </div>
                ))}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    icon={<PlusOutlined />}
                    onClick={() =>
                      setCartLines((prev) => [...prev, { id: crypto.randomUUID(), sku: '', name: '', quantity: 1, unitPrice: 0 }])
                    }
                  >
                    Thêm dòng hàng
                  </Button>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <span style={{ fontSize: 15, color: '#009688' }}>Tổng thanh toán: {fmtVnd(cartTotal)}</span>
                    <Button
                      type="primary"
                      icon={<CheckCircleOutlined />}
                      loading={checkoutSubmitting}
                      disabled={cartTotal <= 0}
                      style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                      onClick={() => void handleCheckoutOrder()}
                    >
                      Thu tiền và xuất đơn POS
                    </Button>
                  </div>
                </div>
              </div>

              {paymentMethod === 'transfer' && qrDataUrl && (
                <div
                  style={{
                    border: '1px solid var(--border-color, #CBD5E1)',
                    borderRadius: 8,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: 12.5, color: '#009688', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <QrcodeOutlined /> Mã QR chuyển khoản
                  </div>
                  <img src={qrDataUrl} alt="VietQR thanh toán POS" style={{ width: 164, height: 164, borderRadius: 4 }} />
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', textAlign: 'center' }}>
                    {selectedBank ? `${selectedBank.bankName} · ${selectedBank.accountNumber}` : 'Tài khoản nhận tiền doanh nghiệp'}
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{fmtVnd(cartTotal)}</div>
                </div>
              )}
            </div>
          </div>
        )}

        <Segmented
          value={posHistoryTab}
          onChange={(val: any) => setPosHistoryTab(val)}
          options={[
            { value: 'orders', label: 'Đơn bán lẻ POS' },
            { value: 'shifts', label: 'Lịch sử ca bán hàng' },
          ]}
        />

        <div className="transparent-table-card">
          {posHistoryTab === 'orders' ? (
            <KTable
              rowKey="key"
              loading={posLoading}
              dataSource={orders}
              pagination={{ pageSize: 10 }}
              exportFileName={`Don_ban_le_POS_${todayIso()}`}
              locale={{ emptyText: 'Chưa có đơn bán lẻ POS nào.' }}
              columns={[
                { title: 'Mã đơn', dataIndex: 'orderCode', key: 'orderCode', width: 160 },
                { title: 'Ca bán hàng', dataIndex: 'shiftKey', key: 'shiftKey', width: 150 },
                { title: 'Ngày bán', dataIndex: 'orderDate', key: 'orderDate', width: 110 },
                { title: 'Khách hàng', dataIndex: 'customerName', key: 'customerName' },
                {
                  title: 'Hình thức',
                  dataIndex: 'paymentMethod',
                  key: 'paymentMethod',
                  width: 160,
                  render: (m: string) => <Tag color={m === 'cash' ? 'success' : 'processing'}>{m === 'cash' ? 'Tiền mặt' : 'Chuyển khoản QR'}</Tag>,
                },
                { title: 'Tổng tiền', dataIndex: 'totalAmount', key: 'totalAmount', width: 140, render: (v: number) => fmtVnd(v) },
                { title: 'Thu ngân', dataIndex: 'cashierName', key: 'cashierName', width: 150 },
              ]}
            />
          ) : (
            <KTable
              rowKey="key"
              loading={posLoading}
              dataSource={shifts}
              pagination={{ pageSize: 10 }}
              exportFileName={`Lich_su_ca_POS_${todayIso()}`}
              locale={{ emptyText: 'Chưa có ca bán hàng nào.' }}
              columns={[
                { title: 'Mã ca', dataIndex: 'shiftCode', key: 'shiftCode', width: 150 },
                { title: 'Cửa hàng', dataIndex: 'storeName', key: 'storeName' },
                { title: 'Thu ngân', dataIndex: 'cashierName', key: 'cashierName', width: 145 },
                { title: 'Tiền đầu ca', dataIndex: 'openingCash', key: 'openingCash', width: 125, render: (v: number) => fmtVnd(v) },
                { title: 'Thu tiền mặt', dataIndex: 'cashSalesVnd', key: 'cashSalesVnd', width: 125, render: (v: number) => fmtVnd(v) },
                { title: 'Thu VietQR', dataIndex: 'transferSalesVnd', key: 'transferSalesVnd', width: 125, render: (v: number) => fmtVnd(v) },
                { title: 'Chênh lệch két', dataIndex: 'varianceVnd', key: 'varianceVnd', width: 130, render: (v: number) => <span style={{ color: v === 0 ? '#16A34A' : '#DC2626' }}>{fmtVnd(v || 0)}</span> },
                {
                  title: 'Trạng thái',
                  dataIndex: 'status',
                  key: 'status',
                  width: 125,
                  render: (st: string) => <Tag color={st === 'Đang mở ca' ? 'success' : 'default'}>{st}</Tag>,
                },
              ]}
            />
          )}
        </div>

        <Modal title="Mở ca bán hàng POS" open={openShiftModal} onCancel={() => setOpenShiftModal(false)} footer={null} width={520}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Cửa hàng hoặc quầy thu ngân</div>
              <Input value={storeName} onChange={(e: any) => setStoreName(e.target.value)} placeholder="Cửa hàng chính" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tiền mặt đầu ca trong két (VND)</div>
              <Input type="number" min={0} value={openingCash} onChange={(e: any) => setOpeningCash(Math.max(0, Number(e.target.value) || 0))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ghi chú bàn giao đầu ca</div>
              <Input value={openShiftNote} onChange={(e: any) => setOpenShiftNote(e.target.value)} placeholder="Ghi chú kiểm đếm đầu ca" />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setOpenShiftModal(false)}>Hủy</Button>
              <Button
                type="primary"
                loading={shiftSubmitting}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void handleOpenShift()}
              >
                Xác nhận mở ca
              </Button>
            </div>
          </div>
        </Modal>

        <Modal
          title={`Đóng ca và kiểm két · ${closeShiftTarget?.shiftCode || ''}`}
          open={Boolean(closeShiftTarget)}
          onCancel={() => setCloseShiftTarget(null)}
          footer={null}
          width={520}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
              Tiền mặt dự kiến trong két (Đầu ca + Doanh thu TM): <span style={{ color: '#009688' }}>{fmtVnd(expectedCloseCash)}</span>
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tiền mặt thực tế kiểm đếm cuối ca (VND)</div>
              <Input
                type="number"
                min={0}
                value={actualClosingCash}
                onChange={(e: any) => setActualClosingCash(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
            <div style={{ fontSize: 13, color: actualClosingCash - expectedCloseCash === 0 ? '#16A34A' : '#DC2626' }}>
              Chênh lệch thừa hoặc thiếu két: {fmtVnd(actualClosingCash - expectedCloseCash)}
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ghi chú đóng ca</div>
              <Input value={closeShiftNote} onChange={(e: any) => setCloseShiftNote(e.target.value)} placeholder="Ghi chú bàn giao doanh thu" />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setCloseShiftTarget(null)}>Hủy</Button>
              <Button type="primary" danger loading={shiftSubmitting} onClick={() => void handleCloseShift()}>
                Xác nhận đóng ca
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // RMA Warranty mode
  const totalClaim1388 = tickets.reduce((s, t) => s + Number(t.manufacturerClaim1388Vnd || 0), 0);
  const totalProvision3521 = tickets.reduce((s, t) => s + Number(t.provision3521Vnd || 0), 0);
  const totalQuoteOut = tickets.reduce((s, t) => s + Number(t.customerQuoteVnd || 0), 0);
  const waitingPartsCount = tickets.filter((t) => t.status === 'Chờ linh kiện').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng phiếu bảo hành RMA</div>
          <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{tickets.length} phiếu</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng đòi hãng bảo hành (TK 1388)</div>
          <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{fmtVnd(totalClaim1388)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Dự phòng bảo hành (TK 3521)</div>
          <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{fmtVnd(totalProvision3521)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Doanh thu báo giá ngoài bảo hành</div>
          <div style={{ fontSize: 20, color: '#16A34A', marginTop: 4 }}>{fmtVnd(totalQuoteOut)}</div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm mã RMA, khách hàng, Serial / IMEI, KTV..."
            value={rmaSearch}
            onChange={(e: any) => setRmaSearch(e.target.value)}
            style={{ width: 290 }}
            allowClear
          />
          <Select
            value={rmaStatusFilter}
            onChange={(val: string) => setRmaStatusFilter(val)}
            style={{ width: 185 }}
            options={[
              { value: 'all', label: 'Tất cả trạng thái' },
              { value: 'Tiếp nhận', label: 'Tiếp nhận' },
              { value: 'Đang xử lý', label: 'Đang xử lý' },
              { value: 'Chờ linh kiện', label: 'Chờ linh kiện' },
              { value: 'Đã hoàn thành', label: 'Đã hoàn thành' },
              { value: 'Đã hủy', label: 'Đã hủy' },
            ]}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button icon={<ReloadOutlined />} loading={rmaLoading} onClick={() => void loadRma()}>
            Làm mới
          </Button>
          <ExportMenuButton
            fileName={`Danh_sach_bao_hanh_RMA_${todayIso()}`}
            title="Danh sách phiếu bảo hành RMA"
            disabled={filteredTickets.length === 0}
            getMatrix={() => ({
              headers: ['Mã RMA', 'Ngày nhận', 'Hẹn trả', 'Khách hàng', 'Thiết bị', 'Serial / IMEI', 'KTV phụ trách', 'Đòi hãng 1388', 'Báo giá ngoài BH', 'Dự phòng 3521', 'Trạng thái'],
              rows: filteredTickets.map((t) => [
                t.ticketCode,
                t.receivedDate,
                t.dueDate || '',
                t.customerName,
                t.productName,
                t.serialNumber || '',
                t.technicianName || '',
                t.manufacturerClaim1388Vnd || 0,
                t.customerQuoteVnd || 0,
                t.provision3521Vnd || 0,
                t.status,
              ]),
            })}
          />
          <Button onClick={() => setExchangeOpen(true)}>Đổi hàng chênh giá</Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => setCreateRmaOpen(true)}
          >
            Tiếp nhận phiếu bảo hành RMA
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="key"
          loading={rmaLoading}
          dataSource={filteredTickets}
          pagination={{ pageSize: 10 }}
          exportFileName={`Phieu_bao_hanh_RMA_${todayIso()}`}
          locale={{ emptyText: 'Chưa có phiếu bảo hành RMA nào.' }}
          columns={[
            {
              title: 'Mã RMA',
              key: 'ticketCode',
              width: 155,
              render: (_: unknown, row: any) => (
                <div>
                  <div style={{ color: '#009688' }}>{row.ticketCode}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>Nhận: {row.receivedDate}</div>
                </div>
              ),
            },
            {
              title: 'Khách hàng và Thiết bị',
              key: 'product',
              render: (_: unknown, row: any) => (
                <div>
                  <div>{row.productName}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                    {row.customerName}{row.customerPhone ? ` · ${row.customerPhone}` : ''}{row.serialNumber ? ` · SN: ${row.serialNumber}` : ''}
                  </div>
                </div>
              ),
            },
            { title: 'KTV phụ trách', dataIndex: 'technicianName', key: 'technicianName', width: 135, render: (v: string) => v || 'Chưa phân công' },
            { title: 'Hẹn trả', dataIndex: 'dueDate', key: 'dueDate', width: 105 },
            { title: 'Đòi hãng 1388', dataIndex: 'manufacturerClaim1388Vnd', key: 'manufacturerClaim1388Vnd', width: 125, render: (v: number) => fmtVnd(v || 0) },
            { title: 'Ngoài BH', dataIndex: 'customerQuoteVnd', key: 'customerQuoteVnd', width: 115, render: (v: number) => fmtVnd(v || 0) },
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              key: 'status',
              width: 130,
              render: (st: string) => <Tag color={RMA_STATUS_COLOR[st] || 'default'}>{st}</Tag>,
            },
            {
              title: 'Thao tác',
              key: 'actions',
              width: 130,
              render: (_: unknown, row: any) => (
                <Button icon={<ToolOutlined />} onClick={() => openRmaActionModal(row)}>
                  Xử lý 8 bước
                </Button>
              ),
            },
          ]}
        />
      </div>

      <Modal title="Tiếp nhận phiếu bảo hành RMA mới" open={createRmaOpen} onCancel={() => setCreateRmaOpen(false)} footer={null} width={720}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tên khách hàng</div>
              <PartnerNameField
                type="customer"
                allowWalkIn
                value={newRma.customerName}
                onChange={(name, contact) =>
                  setNewRma((p) => ({
                    ...p,
                    customerName: name,
                    customerPhone: contact?.phone || p.customerPhone,
                  }))
                }
                placeholder="Chọn khách hàng"
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số điện thoại</div>
              <Input value={newRma.customerPhone} onChange={(e: any) => setNewRma((p) => ({ ...p, customerPhone: e.target.value }))} placeholder="Số điện thoại liên hệ" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tên thiết bị bảo hành</div>
              <InventoryItemSelect
                valueKey="name"
                value={newRma.productName}
                onChange={(name) => setNewRma((p) => ({ ...p, productName: name }))}
                placeholder="Chọn sản phẩm hoặc thiết bị"
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số Serial hoặc IMEI</div>
              <Input value={newRma.serialNumber} onChange={(e: any) => setNewRma((p) => ({ ...p, serialNumber: e.target.value }))} placeholder="Nhập mã Serial / IMEI" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số hóa đơn mua hàng</div>
              <Input value={newRma.invoiceNumber} onChange={(e: any) => setNewRma((p) => ({ ...p, invoiceNumber: e.target.value }))} placeholder="Số chứng từ hoặc HĐĐT" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày hẹn trả dự kiến</div>
              <Input type="date" value={newRma.dueDate} onChange={(e: any) => setNewRma((p) => ({ ...p, dueDate: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Chế độ bảo hành</div>
              <Select
                value={newRma.warrantyType}
                style={{ width: '100%' }}
                onChange={(val: any) => setNewRma((p) => ({ ...p, warrantyType: val }))}
                options={[
                  { value: 'in_warranty', label: 'Trong hạn bảo hành' },
                  { value: 'manufacturer_claim', label: 'Gửi đòi hãng bảo hành (TK 1388)' },
                  { value: 'out_of_warranty', label: 'Sửa chữa ngoài bảo hành (có phí)' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Trích lập dự phòng TK 3521 (VND)</div>
              <Input
                type="number"
                min={0}
                value={newRma.provision3521Vnd}
                onChange={(e: any) => setNewRma((p) => ({ ...p, provision3521Vnd: Math.max(0, Number(e.target.value) || 0) }))}
              />
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Mô tả lỗi tiếp nhận</div>
            <Input value={newRma.issueDescription} onChange={(e: any) => setNewRma((p) => ({ ...p, issueDescription: e.target.value }))} placeholder="Mô tả tình trạng thiết bị lúc tiếp nhận" />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setCreateRmaOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={rmaSubmitting}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleCreateRma()}
            >
              Lưu phiếu tiếp nhận RMA
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        title={`Xử lý phiếu bảo hành · ${actionTicket?.ticketCode || ''}`}
        open={Boolean(actionTicket)}
        onCancel={() => setActionTicket(null)}
        footer={null}
        width={680}
      >
        {actionTicket && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <Alert
              type="info"
              showIcon
              message={`${actionTicket.productName} · Khách hàng: ${actionTicket.customerName}`}
              description={`Trạng thái hiện tại: ${actionTicket.status}${actionTicket.serialNumber ? ` · Serial: ${actionTicket.serialNumber}` : ''}${actionTicket.serialVerified ? ' (Đã xác minh)' : ''}`}
            />

            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Chọn nghiệp vụ xử lý bảo hành (8 hành động chuẩn)</div>
              <Select
                value={rmaAction}
                style={{ width: '100%' }}
                onChange={(val: any) => setRmaAction(val)}
                options={RMA_ACTION_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              />
            </div>

            {rmaAction === 'assign' && (
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Kỹ thuật viên phụ trách</div>
                <Input value={actionTechnician} onChange={(e: any) => setActionTechnician(e.target.value)} placeholder="Nhập họ tên kỹ thuật viên" />
              </div>
            )}

            {rmaAction === 'reschedule' && (
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày hẹn trả mới</div>
                <Input type="date" value={actionDueDate} onChange={(e: any) => setActionDueDate(e.target.value)} />
              </div>
            )}

            {rmaAction === 'verify_serial' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Số Serial hoặc IMEI xác minh</div>
                  <Input value={actionSerial} onChange={(e: any) => setActionSerial(e.target.value)} placeholder="Serial / IMEI trên máy" />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Số hóa đơn gốc đối chiếu</div>
                  <Input value={actionInvoice} onChange={(e: any) => setActionInvoice(e.target.value)} placeholder="Số hóa đơn bán hàng" />
                </div>
              </div>
            )}

            {rmaAction === 'request_parts' && (
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Chi phí linh kiện dự kiến (VND)</div>
                <Input
                  type="number"
                  min={0}
                  value={actionPartsCost}
                  onChange={(e: any) => setActionPartsCost(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
            )}

            {rmaAction === 'claim_1388' && (
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Giá trị yêu cầu hãng thanh toán vào TK 1388 (VND)</div>
                <Input
                  type="number"
                  min={0}
                  value={actionClaim1388}
                  onChange={(e: any) => setActionClaim1388(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
            )}

            {rmaAction === 'quote_out' && (
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền báo giá khách hàng ngoài bảo hành (VND)</div>
                <Input
                  type="number"
                  min={0}
                  value={actionQuoteOut}
                  onChange={(e: any) => setActionQuoteOut(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
            )}

            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>
                {rmaAction === 'cancel' ? 'Lý do hủy phiếu bảo hành (bắt buộc)' : 'Ghi chú xử lý nghiệp vụ'}
              </div>
              <Input value={actionNote} onChange={(e: any) => setActionNote(e.target.value)} placeholder="Nhập chi tiết xử lý hoặc lý do" />
            </div>

            {Array.isArray(actionTicket.history) && actionTicket.history.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Nhật ký xử lý gần nhất:</div>
                {actionTicket.history.slice(-5).map((h: any, idx: number) => (
                  <div key={idx} style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>
                    {String(h.at || '').slice(0, 16)} · {h.actor} · {h.note || h.action}
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setActionTicket(null)}>Đóng</Button>
              <Button
                type="primary"
                loading={rmaSubmitting}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void handleRunRmaAction()}
              >
                Xác nhận cập nhật RMA
              </Button>
            </div>
          </div>
        )}
      </Modal>
      <Modal title="Đổi hàng bảo hành chênh giá (RMA)" open={exchangeOpen} onCancel={() => setExchangeOpen(false)} footer={null} width={640}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Khách hàng</div>
              <PartnerNameField type="customer" allowWalkIn value={exchangeDraft.customerName} onChange={(name) => setExchangeDraft((p) => ({ ...p, customerName: name }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Thuế suất GTGT (%)</div>
              <Input type="number" min={0} value={exchangeDraft.vatRatePct} onChange={(e: any) => setExchangeDraft((p) => ({ ...p, vatRatePct: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Sản phẩm trả lại</div>
              <InventoryItemSelect valueKey="name" value={exchangeDraft.originalProduct} onChange={(name) => setExchangeDraft((p) => ({ ...p, originalProduct: name }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Serial trả lại</div>
              <Input value={exchangeDraft.originalSerial} onChange={(e: any) => setExchangeDraft((p) => ({ ...p, originalSerial: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giá bán cũ chưa thuế (VND)</div>
              <Input type="number" min={0} value={exchangeDraft.originalPriceVnd} onChange={(e: any) => setExchangeDraft((p) => ({ ...p, originalPriceVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Sản phẩm đổi mới</div>
              <InventoryItemSelect valueKey="name" value={exchangeDraft.replacementProduct} onChange={(name) => setExchangeDraft((p) => ({ ...p, replacementProduct: name }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Serial đổi mới</div>
              <Input value={exchangeDraft.replacementSerial} onChange={(e: any) => setExchangeDraft((p) => ({ ...p, replacementSerial: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giá bán mới chưa thuế (VND)</div>
              <Input type="number" min={0} value={exchangeDraft.replacementPriceVnd} onChange={(e: any) => setExchangeDraft((p) => ({ ...p, replacementPriceVnd: Number(e.target.value) || 0 }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setExchangeOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={exchangeSaving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={async () => {
                setExchangeSaving(true);
                try {
                  const res = await accountingDepthApi.createRmaUnevenExchange({ ...exchangeDraft, entryDate: todayIso() });
                  message.success(`Đã ghi nhận đổi hàng chênh giá ${res.data?.item?.code || ''}.`);
                  setExchangeOpen(false);
                } catch (e: any) {
                  message.error(e?.response?.data?.message || 'Không thể ghi nhận đổi hàng chênh giá.');
                } finally {
                  setExchangeSaving(false);
                }
              }}
            >
              Ghi nhận đổi hàng chênh giá
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
