import React, { useEffect, useState } from 'react';
import { CopyOutlined, DeleteOutlined, PlusOutlined, UndoOutlined } from '@ant-design/icons';
import { Button, Input, Modal, message } from '../../custom-ui';
import { DialogPaginationBar, useDialogPagination } from '../../components/DialogPaginationBar';
import { QuickAddStackModal } from '../../components/common/QuickAddStackModal';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import type { FinanceDocument } from '../../api/endpoints';
import { emptyLine, type DocumentLine, type DocumentLineDraft } from './documentLines';
import { computeLineAmountBigInt, parseAccountingShorthand, sumMoneyBigInt } from './accountingMoneyMath';
import { InventoryItemSelect, type FinanceInventoryRecord } from './FinanceMasterSelects';

type InventoryItem = { key: string; sku?: string; name: string; unit?: string; unitPrice?: number; costPrice?: number };
const money = (value: number | bigint) => `${Number(value).toLocaleString('vi-VN')} ₫`;
const GRID = '1.5fr 1.5fr 0.7fr 0.7fr 1fr 0.9fr 1fr 32px';

/** Nhập dòng hàng của chứng từ. Hỗ trợ gõ tắt tiền (15tr, 250k, 100*1.1), Ctrl+D nhân bản dòng, Ctrl+Z hoàn tác và cộng tổng bằng BigInt. */
export const DocumentLinesEditor: React.FC<{ value: DocumentLineDraft[]; onChange: (lines: DocumentLineDraft[]) => void }> = ({ value, onChange }) => {
  const { user } = useAuth();
  const canCreate = user?.role === 'ADMIN';
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [undoStack, setUndoStack] = useState<DocumentLineDraft[][]>([]);
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  useEffect(() => {
    void dataService.refreshGenericData('finance_inventory').catch(() => undefined).then(() => setItems(dataService.getGenericData('finance_inventory') as InventoryItem[]));
  }, []);

  const commitChange = (next: DocumentLineDraft[]) => {
    setUndoStack((prev) => [...prev.slice(-19), value]);
    onChange(next);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    onChange(previous);
    message.info('Đã hoàn tác thao tác trên lưới dòng hàng.');
  };

  const handleFillDown = (sourceIndex?: number) => {
    if (value.length === 0) {
      commitChange([emptyLine()]);
      return;
    }
    const idx = sourceIndex !== undefined && sourceIndex >= 0 && sourceIndex < value.length ? sourceIndex : value.length - 1;
    const clone: DocumentLineDraft = { ...value[idx], id: crypto.randomUUID() };
    const next = [...value.slice(0, idx + 1), clone, ...value.slice(idx + 1)];
    commitChange(next);
  };

  const update = (id: string, patch: Partial<DocumentLineDraft>) => {
    commitChange(value.map((line) => (line.id === id ? { ...line, ...patch } : line)));
  };

  const applyShorthandField = (id: string, field: 'unitPrice' | 'discount', raw: string) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return;
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) return;
    const parsed = parseAccountingShorthand(trimmed, field === 'unitPrice' ? 2 : 0);
    if (parsed !== null && parsed >= 0) {
      update(id, { [field]: String(parsed) });
    }
  };

  const pickItem = (id: string, item?: FinanceInventoryRecord) => {
    if (!item) {
      update(id, { itemKey: undefined });
      return;
    }
    setItems((prev) => (prev.some((x) => x.key === item.key) ? prev : [...prev, item]));
    update(id, {
      itemKey: item.key,
      name: item.name,
      unit: item.unit || '',
      ...(item.unitPrice ? { unitPrice: String(item.unitPrice) } : {}),
    });
  };

  const totalBigInt = sumMoneyBigInt(value.map((line) => computeLineAmountBigInt(line)));

  const handleRowKeyDown = (event: React.KeyboardEvent, idx: number) => {
    const keyLower = String(event.key || '').toLowerCase();
    if ((event.ctrlKey || event.metaKey) && keyLower === 'd') {
      event.preventDefault();
      handleFillDown(idx);
    } else if ((event.ctrlKey || event.metaKey) && keyLower === 'z' && undoStack.length > 0) {
      event.preventDefault();
      handleUndo();
    }
  };

  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
        <span style={{ color: 'var(--text-primary, #0F172A)' }}>Dòng hàng hóa, dịch vụ</span>
        <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Hỗ trợ gõ tắt 15tr, 250k, 100*1.1 · Ctrl+D nhân bản dòng · Ctrl+Z hoàn tác</span>
      </div>
      {value.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: GRID, gap: 6, fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>
          <span>Mặt hàng kho</span><span>Tên hàng hóa, dịch vụ</span><span>Đơn vị tính</span><span>Số lượng</span><span>Đơn giá</span><span>Chiết khấu</span><span style={{ textAlign: 'right' }}>Thành tiền</span><span />
        </div>
      )}
      {value.map((line, idx) => {
        const lineNet = computeLineAmountBigInt(line);
        return (
          <div
            key={line.id}
            onKeyDown={(e) => handleRowKeyDown(e, idx)}
            style={{ display: 'grid', gridTemplateColumns: GRID, gap: 6, alignItems: 'center', marginBottom: 6 }}
          >
            <InventoryItemSelect
              value={line.itemKey}
              placeholder="Chọn hoặc thêm mới"
              onSelectItem={(picked) => pickItem(line.id, picked)}
              onChange={(key) => {
                if (!key) update(line.id, { itemKey: undefined });
                else {
                  const found = items.find((entry) => entry.key === key);
                  if (found) pickItem(line.id, found);
                }
              }}
            />
            <Input value={line.name} onChange={(event) => update(line.id, { name: event.target.value })} />
            <Input value={line.unit} disabled={!!line.itemKey} onChange={(event) => update(line.id, { unit: event.target.value })} />
            <Input type="number" min={0} step="0.001" value={line.quantity} onChange={(event) => update(line.id, { quantity: event.target.value })} />
            <Input
              value={line.unitPrice}
              placeholder="VD: 15tr, 250k"
              onChange={(event) => update(line.id, { unitPrice: event.target.value })}
              onBlur={(event) => applyShorthandField(line.id, 'unitPrice', event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') applyShorthandField(line.id, 'unitPrice', line.unitPrice);
              }}
            />
            <Input
              value={line.discount}
              placeholder="0"
              onChange={(event) => update(line.id, { discount: event.target.value })}
              onBlur={(event) => applyShorthandField(line.id, 'discount', event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') applyShorthandField(line.id, 'discount', line.discount);
              }}
            />
            <span style={{ textAlign: 'right', color: lineNet < 0n ? '#DC2626' : '#0F172A' }}>{money(lineNet)}</span>
            <Button className="ant-btn-square-icon" icon={<DeleteOutlined />} aria-label="Xóa dòng" onClick={() => commitChange(value.filter((entry) => entry.id !== line.id))} />
          </div>
        );
      })}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button htmlType="button" icon={<PlusOutlined />} onClick={() => commitChange([...value, emptyLine()])}>Thêm dòng hàng</Button>
          <Button htmlType="button" icon={<CopyOutlined />} disabled={value.length === 0} onClick={() => handleFillDown()}>Nhân bản dòng cuối</Button>
          <Button htmlType="button" icon={<UndoOutlined />} disabled={undoStack.length === 0} onClick={handleUndo}>Hoàn tác</Button>
          {canCreate && (
            <Button htmlType="button" icon={<PlusOutlined />} onClick={() => setQuickAddOpen(true)}>Thêm mặt hàng mới</Button>
          )}
        </div>
        {value.length > 0 && <span style={{ color: 'var(--text-muted, #64748B)' }}>Tổng thành tiền {money(totalBigInt)}</span>}
      </div>

      {canCreate && (
        <QuickAddStackModal
          open={quickAddOpen}
          kind="inventory"
          onClose={() => setQuickAddOpen(false)}
          onCreated={(created) => {
            void dataService.refreshGenericData('finance_inventory').catch(() => undefined);
            setItems((prev) => [...prev, created]);
            const newDraft: DocumentLineDraft = {
              id: crypto.randomUUID(),
              itemKey: created.key,
              name: created.name || '',
              unit: created.unit || 'Cái',
              quantity: '1',
              unitPrice: String(created.unitPrice || ''),
              discount: '',
            };
            commitChange([...value, newDraft]);
          }}
        />
      )}
    </div>
  );
};

/** Xem dòng hàng đã lưu của chứng từ. */
export const DocumentLinesModal: React.FC<{ document: FinanceDocument | null; onClose: () => void }> = ({ document, onClose }) => {
  const lines: DocumentLine[] = document?.lines || [];
  const linesPager = useDialogPagination(lines, document?.key || document?.code || null, 10);
  return (
    <Modal title={`Dòng hàng của chứng từ ${document?.code || ''}`} open={!!document} onCancel={onClose} footer={null} width={860}>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 14, fontSize: 13 }}>
        <thead>
          <tr style={{ color: 'var(--text-muted, #64748B)', textAlign: 'left' }}>
            <th style={{ padding: 6, fontWeight: 400 }}>STT</th><th style={{ padding: 6, fontWeight: 400 }}>Tên hàng hóa, dịch vụ</th><th style={{ padding: 6, fontWeight: 400 }}>Đơn vị tính</th>
            <th style={{ padding: 6, fontWeight: 400, textAlign: 'right' }}>Số lượng</th><th style={{ padding: 6, fontWeight: 400, textAlign: 'right' }}>Đơn giá</th>
            <th style={{ padding: 6, fontWeight: 400, textAlign: 'right' }}>Chiết khấu</th><th style={{ padding: 6, fontWeight: 400, textAlign: 'right' }}>Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {linesPager.pageItems.map((line, pageIdx) => {
            const index = linesPager.startIndex + pageIdx;
            return (
              <tr key={index} style={{ borderTop: '1px solid var(--border-color, #E2E8F0)' }}>
                <td style={{ padding: 6 }}>{index + 1}</td>
                <td style={{ padding: 6 }}>{line.sku ? `${line.sku} · ` : ''}{line.name}</td>
                <td style={{ padding: 6 }}>{line.unit}</td>
                <td style={{ padding: 6, textAlign: 'right' }}>{(Number(line.quantity) || 0).toLocaleString('vi-VN')}</td>
                <td style={{ padding: 6, textAlign: 'right' }}>{money(line.unitPrice)}</td>
                <td style={{ padding: 6, textAlign: 'right' }}>{line.discount ? money(line.discount) : '-'}</td>
                <td style={{ padding: 6, textAlign: 'right' }}>{money(line.amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <DialogPaginationBar current={linesPager.page} pageSize={linesPager.pageSize} total={linesPager.total} unitLabel="dòng hàng" onChange={linesPager.onChange} />
      {document && (
        <div style={{ marginTop: 12, textAlign: 'right', color: 'var(--text-muted, #64748B)' }}>
          Tiền hàng chưa thuế {money(document.amount - document.vatAmount)}, thuế GTGT {document.vatRate}% {money(document.vatAmount)}, tổng {money(document.amount)}
        </div>
      )}
    </Modal>
  );
};

/** Nút "N dòng hàng" trong cột nội dung của danh sách chứng từ. */
export const DocumentLinesLink: React.FC<{ document: FinanceDocument; onOpen: (document: FinanceDocument) => void }> = ({ document, onOpen }) =>
  document.lines?.length ? <a style={{ fontSize: 12 }} onClick={() => onOpen(document)}>{document.lines.length} dòng hàng</a> : null;
