import React, { useEffect, useMemo, useState } from 'react';
import { DeleteOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons';
import { Button, DatePicker, Input, InputNumber, Modal, Select, message } from '../custom-ui';
import type { AlertPrefillAffectedItem } from '../api/endpoints';

export interface SplitOrderDraft {
  id: string;
  orderCode: string;
  partnerName: string;
  itemName: string;
  orderDate: string;
  amount: number;
  invoiceMode: 'without_invoice' | 'pending_invoice' | 'with_invoice';
}

export interface SplitCombinedPurchaseModalProps {
  open: boolean;
  item: AlertPrefillAffectedItem | null;
  saving?: boolean;
  onCancel: () => void;
  onSubmit: (payload: {
    splitOrders: Array<{
      orderCode: string;
      partnerName: string;
      itemName: string;
      orderDate: string;
      amount: number;
      invoiceMode: 'without_invoice' | 'pending_invoice' | 'with_invoice';
      citNonDeductible: boolean;
    }>;
    evidenceNote: string;
  }) => Promise<void> | void;
}

function normalizeSellerKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

function createEmptyRow(defaultDate: string, seed: number): SplitOrderDraft {
  return {
    id: `split-${seed}-${defaultDate}`,
    orderCode: '',
    partnerName: '',
    itemName: '',
    orderDate: defaultDate,
    amount: 0,
    invoiceMode: 'without_invoice',
  };
}

const INVOICE_MODE_OPTIONS = [
  { value: 'without_invoice', label: 'Không hóa đơn - loại trừ TNDN B4' },
  { value: 'pending_invoice', label: 'Chờ nhận hóa đơn' },
  { value: 'with_invoice', label: 'Nhận kèm hóa đơn' },
];

export const SplitCombinedPurchaseModal: React.FC<SplitCombinedPurchaseModalProps> = ({
  open,
  item,
  saving = false,
  onCancel,
  onSubmit,
}) => {
  const defaultDate = String(item?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const targetAmount = Math.max(0, Math.round(Number(item?.amount || 0)));

  const [rows, setRows] = useState<SplitOrderDraft[]>([]);
  const [reasonNote, setReasonNote] = useState('');
  const [rowCounter, setRowCounter] = useState(2);

  useEffect(() => {
    if (!open || !item) return;
    const baseDate = String(item.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    setRows([createEmptyRow(baseDate, 1), createEmptyRow(baseDate, 2)]);
    setRowCounter(3);
    setReasonNote('Thanh toán gộp nhiều đơn từ các người bán khác nhau; không hỗ trợ xuất HĐĐT và không lấy được CCCD.');
  }, [open, item?.id]);

  const splitSum = useMemo(
    () => rows.reduce((sum, r) => sum + Math.max(0, Math.round(Number(r.amount) || 0)), 0),
    [rows],
  );
  const diffAmount = targetAmount - splitSum;

  const sellerDayGroups = useMemo(() => {
    const map = new Map<string, { partnerName: string; orderDate: string; total: number; count: number }>();
    for (const r of rows) {
      const amt = Math.max(0, Math.round(Number(r.amount) || 0));
      const partner = String(r.partnerName || '').trim();
      if (!partner || amt <= 0) continue;
      const day = String(r.orderDate || defaultDate).slice(0, 10);
      const key = `${normalizeSellerKey(partner)}::${day}`;
      const cur = map.get(key) || { partnerName: partner, orderDate: day, total: 0, count: 0 };
      cur.total += amt;
      cur.count += 1;
      map.set(key, cur);
    }
    return [...map.values()];
  }, [rows, defaultDate]);

  const overLimitGroups = useMemo(
    () => sellerDayGroups.filter((g) => g.total >= 5_000_000),
    [sellerDayGroups],
  );

  const hasInvoiceRequiredRow = useMemo(
    () => rows.some((r) => r.invoiceMode !== 'without_invoice'),
    [rows],
  );

  const updateRow = (rowId: string, patch: Partial<SplitOrderDraft>) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const addRow = () => {
    setRows((prev) => [...prev, createEmptyRow(defaultDate, rowCounter)]);
    setRowCounter((c) => c + 1);
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => (prev.length <= 2 ? prev : prev.filter((r) => r.id !== rowId)));
  };

  const handleConfirm = async () => {
    if (rows.length < 2) {
      message.error('Cần tối thiểu 2 đơn hàng để tách khoản thanh toán gộp.');
      return;
    }
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if (!String(r.partnerName || '').trim()) {
        message.error(`Dòng ${i + 1} chưa nhập tên người bán hoặc nhà cung cấp.`);
        return;
      }
      if (Math.round(Number(r.amount) || 0) <= 0) {
        message.error(`Dòng ${i + 1} cần số tiền lớn hơn 0 đ.`);
        return;
      }
    }
    if (diffAmount !== 0) {
      message.error(`Tổng tiền các đơn tách đang lệch ${Math.abs(diffAmount).toLocaleString('vi-VN')} đ so với phiếu chi.`);
      return;
    }
    if (hasInvoiceRequiredRow) {
      message.error('Tách trực tiếp tại đây áp dụng cho các đơn không kèm hóa đơn loại trừ TNDN B4. Với đơn có hóa đơn, dùng nút Sửa để tải hóa đơn gốc.');
      return;
    }
    const cleanNote = String(reasonNote || '').trim();
    if (cleanNote.length < 8) {
      message.error('Nhập lý do không có hóa đơn hoặc CCCD tối thiểu 8 ký tự.');
      return;
    }
    await onSubmit({
      splitOrders: rows.map((r) => ({
        orderCode: String(r.orderCode || '').trim(),
        partnerName: String(r.partnerName || '').trim(),
        itemName: String(r.itemName || '').trim() || `Đơn tách từ ${item?.code || ''}`.trim(),
        orderDate: String(r.orderDate || defaultDate).slice(0, 10),
        amount: Math.round(Number(r.amount) || 0),
        invoiceMode: r.invoiceMode,
        citNonDeductible: r.invoiceMode === 'without_invoice',
      })),
      evidenceNote: cleanNote,
    });
  };

  return (
    <Modal
      open={open && Boolean(item)}
      title="Tách thanh toán gộp nhiều đơn hàng"
      width={1120}
      style={{ maxWidth: '96vw', top: 48 }}
      onCancel={onCancel}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 14, flexWrap: 'wrap' }}>
          <Button icon={<PlusOutlined />} onClick={addRow} disabled={saving}>
            Thêm đơn
          </Button>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Button onClick={onCancel} disabled={saving}>Hủy</Button>
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={saving}
              disabled={diffAmount !== 0 || hasInvoiceRequiredRow || saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleConfirm()}
            >
              Lưu tách đơn
            </Button>
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, color: '#334155' }}>
          <span>Phiếu chi: {item?.code || '-'}</span>
          <span>Ngày chi: {defaultDate}</span>
          <span style={{ color: '#009688' }}>Tổng phiếu chi: {targetAmount.toLocaleString('vi-VN')} đ</span>
          <span>Đã tách: {splitSum.toLocaleString('vi-VN')} đ</span>
          <span style={{ color: diffAmount === 0 ? '#059669' : '#DC2626' }}>
            Chênh lệch: {diffAmount.toLocaleString('vi-VN')} đ
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowX: 'auto' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '140px 180px 1fr 135px 140px 235px 32px',
              gap: 6,
              color: '#64748B',
              fontSize: 13,
              minWidth: 980,
            }}
          >
            <span>Mã đơn hàng</span>
            <span>Người bán *</span>
            <span>Nội dung hàng hóa</span>
            <span>Ngày mua</span>
            <span>Số tiền</span>
            <span>Trạng thái hóa đơn</span>
            <span />
          </div>
          {rows.map((row) => (
            <div
              key={row.id}
              style={{
                display: 'grid',
                gridTemplateColumns: '140px 180px 1fr 135px 140px 235px 32px',
                gap: 6,
                alignItems: 'center',
                minWidth: 980,
              }}
            >
              <Input
                value={row.orderCode}
                placeholder="Mã đơn"
                onChange={(e) => updateRow(row.id, { orderCode: e.target.value })}
              />
              <Input
                value={row.partnerName}
                placeholder="Tên shop hoặc NCC"
                onChange={(e) => updateRow(row.id, { partnerName: e.target.value })}
              />
              <Input
                value={row.itemName}
                placeholder="Tên hàng hóa, dịch vụ"
                onChange={(e) => updateRow(row.id, { itemName: e.target.value })}
              />
              <DatePicker
                value={row.orderDate}
                placeholder="Chọn ngày"
                onChange={(val) => updateRow(row.id, { orderDate: val || defaultDate })}
              />
              <InputNumber
                value={row.amount || undefined}
                min={0}
                placeholder="0"
                style={{ width: '100%' }}
                onChange={(val) => updateRow(row.id, { amount: Math.max(0, Math.round(Number(val) || 0)) })}
              />
              <Select
                value={row.invoiceMode}
                style={{ width: '100%' }}
                options={INVOICE_MODE_OPTIONS}
                onChange={(val) => updateRow(row.id, { invoiceMode: val as SplitOrderDraft['invoiceMode'] })}
              />
              <Button
                className="ant-btn-square-icon"
                icon={<DeleteOutlined />}
                disabled={rows.length <= 2 || saving}
                title="Xóa dòng"
                onClick={() => removeRow(row.id)}
              />
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
          {overLimitGroups.length > 0 ? (
            <div style={{ color: '#B45309' }}>
              Kiểm tra ngưỡng 5.000.000 đ theo từng người bán trong ngày: {overLimitGroups.map((g) => `${g.partnerName} (${g.orderDate}): ${g.total.toLocaleString('vi-VN')} đ`).join(', ')}. Các khoản này đã thanh toán chuyển khoản nhưng vẫn cần HĐĐT nếu muốn tính chi phí được trừ.
            </div>
          ) : (
            <div style={{ color: sellerDayGroups.length > 0 ? '#059669' : '#64748B' }}>
              {sellerDayGroups.length > 0
                ? 'Không có nhóm cùng người bán trong ngày nào đạt 5.000.000 đ. Thuế GTGT khấu trừ được giữ ở mức 0 đ và hạch toán loại trừ TNDN B4 nếu không có hóa đơn.'
                : 'Nhập tên người bán và số tiền cho từng đơn để hệ thống tự kiểm tra ngưỡng 5.000.000 đ theo từng người bán trong ngày.'}
            </div>
          )}
          {hasInvoiceRequiredRow && (
            <div style={{ color: '#DC2626' }}>
              Đang có dòng chọn chờ hoặc nhận kèm hóa đơn. Để giữ chặt chứng từ thuế, tách trực tiếp chỉ lưu khi tất cả các dòng là không hóa đơn loại trừ TNDN B4.
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ color: '#475569', fontSize: 13 }}>Lý do không có hóa đơn hoặc CCCD</span>
          <Input.TextArea
            rows={2}
            value={reasonNote}
            placeholder="Ghi rõ lý do người bán không xuất HĐĐT hoặc không cung cấp CCCD"
            onChange={(e) => setReasonNote(e.target.value)}
          />
        </div>
      </div>
    </Modal>
  );
};
