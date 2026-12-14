import React, { useEffect, useMemo, useState } from 'react';
import { PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Button, Form, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { financeDocumentsApi, type FinanceDocument } from '../../api/endpoints';
import { adjustableOriginals, adjustmentSubtype, type AdjustmentKind, type AdjustmentSide } from './tradeAdjustments';
import { termsFromValues, vatOf } from './tradeTerms';
import { DocumentLinesLink, DocumentLinesModal } from './DocumentLinesEditor';
import { returnLineAmount, returnedQuantities } from './documentLines';
import { LedgerPostingModal, ledgerPostingColumn, useLedgerPostings } from './LedgerPostingModal';
import { DocumentPaymentModal, documentPaymentColumn } from './DocumentPaymentModal';
import type { FinanceDocument as PayableDocument } from '../../api/endpoints';
import type { LedgerSourceKind } from '../../api/endpoints';

const formatMoney = (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const currentBusinessDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const LABELS: Record<AdjustmentSide, Record<AdjustmentKind, { title: string; refundLabel: string; reasonHint: string }>> = {
  sale: {
    return: { title: 'Trả lại hàng bán', refundLabel: 'Đã hoàn tiền cho khách', reasonHint: 'Ví dụ: hàng sai quy cách, hàng lỗi' },
    discount: { title: 'Giảm giá hàng bán', refundLabel: 'Đã hoàn tiền cho khách', reasonHint: 'Ví dụ: chiết khấu thương mại sau bán, giao chậm' },
  },
  purchase: {
    return: { title: 'Trả lại hàng mua', refundLabel: 'Nhà cung cấp đã hoàn tiền', reasonHint: 'Ví dụ: hàng sai quy cách, hàng lỗi' },
    discount: { title: 'Giảm giá hàng mua', refundLabel: 'Nhà cung cấp đã hoàn tiền', reasonHint: 'Ví dụ: chiết khấu thương mại, hàng kém chất lượng' },
  },
};

/** Hàng bán bị trả lại, giảm giá hàng bán, trả lại hàng mua, giảm giá hàng mua: chứng từ điều chỉnh giảm trỏ về chứng từ gốc. */
export const TradeAdjustmentsModule: React.FC<{ side: AdjustmentSide; kind: AdjustmentKind }> = ({ side, kind }) => {
  const subtype = adjustmentSubtype(side, kind);
  const label = LABELS[side][kind];
  const [documents, setDocuments] = useState<FinanceDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [originalKey, setOriginalKey] = useState('');
  const [net, setNet] = useState(0);
  const [returnQty, setReturnQty] = useState<Record<number, string>>({});
  const [linesTarget, setLinesTarget] = useState<FinanceDocument | null>(null);
  const [form] = Form.useForm();
  const { posted: ledgerPosted, reload: reloadLedgerPostings } = useLedgerPostings();
  const [ledgerTarget, setLedgerTarget] = useState<{ kind: LedgerSourceKind; key: string; title: string } | null>(null);
  const [payTarget, setPayTarget] = useState<PayableDocument | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      setDocuments((await financeDocumentsApi.getAll()).data.data);
    } catch (error: any) {
      setDocuments([]);
      message.error(error?.response?.data?.message || `Không tải được dữ liệu ${label.title.toLocaleLowerCase('vi-VN')}.`);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void loadData(); }, []);

  const byKey = useMemo(() => new Map(documents.map((document) => [document.key, document])), [documents]);
  const originals = useMemo(() => adjustableOriginals(side, documents), [side, documents]);
  const original = originals.find((item) => item.document.key === originalKey);
  // Trả lại hàng của chứng từ gốc có dòng hàng: nhập số lượng trả từng dòng, đơn giá và chiết khấu lấy theo dòng gốc (máy chủ tính lại).
  const originalLines = kind === 'return' ? original?.document.lines || [] : [];
  const returned = useMemo(() => returnedQuantities(documents
    .filter((document) => document.adjustsDocumentId === originalKey && document.status !== 'Đã hủy')
    .map((document) => document.lines)), [documents, originalKey]);
  const returnEntries = originalLines
    .map((line, index) => ({ line, index, quantity: Number(String(returnQty[index] ?? '').replace(',', '.')) || 0 }))
    .filter((entry) => entry.quantity > 0);
  const byLines = returnEntries.length > 0;
  const linesNet = returnEntries.reduce((sum, entry) => sum + returnLineAmount(entry.line, entry.quantity), 0);
  const vatRate = original?.document.vatRate || 0;
  const shownNet = byLines ? linesNet : net;
  const vatAmount = vatOf(shownNet, vatRate);
  const total = shownNet + vatAmount;

  const rows = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    return documents.filter((document) => document.subtype === subtype && (!keyword
      || document.code.toLowerCase().includes(keyword)
      || document.partnerName.toLowerCase().includes(keyword)
      || (byKey.get(document.adjustsDocumentId || '')?.code || '').toLowerCase().includes(keyword)));
  }, [documents, subtype, searchText, byKey]);
  const totalAdjusted = documents.filter((document) => document.subtype === subtype && document.status !== 'Đã hủy').reduce((sum, document) => sum + document.amount, 0);

  const openCreate = () => {
    form.resetFields();
    setOriginalKey('');
    setNet(0);
    setReturnQty({});
    form.setFieldsValue({ documentDate: currentBusinessDate() });
    setModalOpen(true);
  };

  const handleCreate = async (values: any) => {
    if (saving || !original) return;
    const netAmount = byLines ? linesNet : Number(values.net) || 0;
    const vat = vatOf(netAmount, original.document.vatRate);
    setSaving(true);
    try {
      await financeDocumentsApi.create({
        documentType: original.document.documentType,
        subtype,
        partnerName: original.document.partnerName,
        description: values.description || '',
        amount: netAmount + vat,
        paidAmount: 0,
        documentDate: values.documentDate,
        dueDate: '',
        status: 'Đã ghi nhận',
        taxCode: original.document.taxCode,
        vatRate: original.document.vatRate,
        vatAmount: vat,
        adjustsDocumentId: original.document.key,
        terms: termsFromValues(values),
        ...(byLines ? { lines: returnEntries.map((entry) => ({ originalLine: entry.index, quantity: entry.quantity })) } : {}),
      });
      message.success(`Đã lưu ${label.title.toLocaleLowerCase('vi-VN')}, công nợ của chứng từ gốc đã giảm tương ứng. Hoàn tiền bằng nút ở cột Thanh toán.`);
      setModalOpen(false);
      await loadData();
    } catch (error: any) {
      message.error(error?.response?.data?.message || `Không thể lưu ${label.title.toLocaleLowerCase('vi-VN')}.`);
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    { title: 'Mã chứng từ', dataIndex: 'code', key: 'code', render: (code: string) => <span style={{ color: '#009688' }}>{code}</span> },
    {
      title: 'Chứng từ gốc và đối tác',
      key: 'original',
      render: (_: unknown, record: FinanceDocument) => (
        <div>
          <div>{record.partnerName}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Gốc: {byKey.get(record.adjustsDocumentId || '')?.code || 'Không còn dữ liệu'}</div>
          <DocumentLinesLink document={record} onOpen={setLinesTarget} />
          {record.terms?.reason && <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Lý do: {record.terms.reason}</div>}
          {record.terms?.invoiceNo && <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Hóa đơn điều chỉnh {record.terms.invoiceNo}{record.terms.invoiceSymbol ? `, ký hiệu ${record.terms.invoiceSymbol}` : ''}</div>}
          {(record.termWarnings || []).map((warning) => <div key={warning} style={{ fontSize: 12, color: '#D97706' }}>{warning}</div>)}
        </div>
      ),
    },
    { title: 'Ngày', dataIndex: 'documentDate', key: 'documentDate', width: 120 },
    { title: 'Thuế GTGT', key: 'vat', width: 140, render: (_: unknown, record: FinanceDocument) => `${formatMoney(record.vatAmount)} (${record.vatRate}%)` },
    { title: 'Tổng điều chỉnh', dataIndex: 'amount', key: 'amount', width: 150, render: (value: number) => <span>{formatMoney(value)}</span> },
    { title: label.refundLabel, dataIndex: 'paidAmount', key: 'paidAmount', width: 170, render: (value: number) => formatMoney(value) },
    { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 120, render: (value: string) => <Tag color={value === 'Đã hủy' ? 'error' : 'success'}>{value}</Tag> },
    documentPaymentColumn((record) => setPayTarget(record)),
    ledgerPostingColumn('documents', ledgerPosted, (key, title) => setLedgerTarget({ kind: 'documents', key, title }), (record) => record.code),
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng giá trị {label.title.toLocaleLowerCase('vi-VN')}</div>
          <div style={{ fontSize: 22, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(totalAdjusted)}</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <Input prefix={<SearchOutlined style={{ color: '#bbb' }} />} placeholder="Tìm mã chứng từ, đối tác, chứng từ gốc..." value={searchText} onChange={(event) => setSearchText(event.target.value)} style={{ width: 340, borderRadius: 6 }} allowClear />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>Làm mới</Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Thêm {label.title.toLocaleLowerCase('vi-VN')}</Button>
          </div>
        </div>
        <div className="transparent-table-card">
          <KTable dataSource={rows} columns={columns} loading={loading} pagination={{ pageSize: 8 }} locale={{ emptyText: `Chưa có chứng từ ${label.title.toLocaleLowerCase('vi-VN')}.` }} />
        </div>
      </div>

      <DocumentLinesModal document={linesTarget} onClose={() => setLinesTarget(null)} />
      <DocumentPaymentModal target={payTarget} onClose={() => setPayTarget(null)} onPaid={() => void loadData()} />
      <LedgerPostingModal target={ledgerTarget} onClose={() => setLedgerTarget(null)} onPosted={() => void reloadLedgerPostings()} />
      <Modal title={`Thêm ${label.title.toLocaleLowerCase('vi-VN')}`} open={modalOpen} onCancel={() => setModalOpen(false)} footer={null} width={originalLines.length ? 860 : 640}>
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14, maxHeight: '72vh', overflowY: 'auto', paddingRight: 8 }}>
          <Form.Item name="originalKey" label="Chứng từ gốc" rules={[{ required: true, message: 'Chọn chứng từ gốc' }]}>
            <Select
              showSearch
              placeholder="Chọn chứng từ đã ghi nhận"
              options={originals.map((item) => ({ value: item.document.key, label: `${item.document.code} · ${item.document.partnerName} · còn điều chỉnh được ${formatMoney(item.room)}` }))}
              onChange={(value: string) => { setOriginalKey(value); setReturnQty({}); }}
            />
          </Form.Item>
          {original && <div style={{ marginBottom: 14, color: 'var(--text-muted, #64748B)' }}>
            Đối tác {original.document.partnerName}, thuế suất GTGT của chứng từ gốc {original.document.vatRate}%, còn điều chỉnh được {formatMoney(original.room)}.
          </div>}
          {originalLines.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ marginBottom: 6, color: 'var(--text-primary, #0F172A)' }}>Số lượng trả theo dòng hàng của chứng từ gốc</div>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 0.8fr 0.9fr 0.9fr 1fr 1fr', gap: 6, fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>
                <span>Hàng hóa, dịch vụ</span><span>Đơn vị tính</span><span style={{ textAlign: 'right' }}>Số lượng gốc</span><span style={{ textAlign: 'right' }}>Còn trả được</span><span>Số lượng trả</span><span style={{ textAlign: 'right' }}>Thành tiền</span>
              </div>
              {originalLines.map((line, index) => {
                const remaining = Math.max(0, Math.round((line.quantity - (returned.get(index) || 0)) * 1000) / 1000);
                const quantity = Number(String(returnQty[index] ?? '').replace(',', '.')) || 0;
                return (
                  <div key={index} style={{ display: 'grid', gridTemplateColumns: '2fr 0.8fr 0.9fr 0.9fr 1fr 1fr', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                    <span>{line.sku ? `${line.sku} · ` : ''}{line.name}</span>
                    <span>{line.unit || '-'}</span>
                    <span style={{ textAlign: 'right' }}>{(Number(line.quantity) || 0).toLocaleString('vi-VN')}</span>
                    <span style={{ textAlign: 'right' }}>{(Number(remaining) || 0).toLocaleString('vi-VN')}</span>
                    <Input type="number" min={0} max={remaining} step="0.001" disabled={remaining <= 0} value={returnQty[index] ?? ''} onChange={(event) => setReturnQty({ ...returnQty, [index]: event.target.value })} />
                    <span style={{ textAlign: 'right', color: quantity > remaining ? '#DC2626' : '#0F172A' }}>{quantity > 0 ? formatMoney(returnLineAmount(line, quantity)) : '-'}</span>
                  </div>
                );
              })}
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Đơn giá và chiết khấu lấy theo dòng gốc, chiết khấu chia theo số lượng trả. Để trống mọi dòng nếu chỉ ghi theo giá trị.</div>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="documentDate" label="Ngày điều chỉnh" rules={[{ required: true }]}>
              <Input type="date" />
            </Form.Item>
            {byLines ? (
              <Form.Item label="Tiền hàng trả lại chưa thuế (tổng các dòng)">
                <Input value={String(linesNet)} disabled />
              </Form.Item>
            ) : (
              <Form.Item name="net" label="Tiền hàng điều chỉnh chưa thuế" rules={[{ required: true }]}>
                <Input type="number" min={1} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setNet(Number(event.target.value) || 0)} />
              </Form.Item>
            )}
          </div>
          <div style={{ marginBottom: 14, color: 'var(--text-muted, #64748B)' }}>
            Thuế GTGT {formatMoney(vatAmount)}, tổng điều chỉnh <span style={{ color: 'var(--text-primary, #0F172A)' }}>{formatMoney(total)}</span>
          </div>
          <Form.Item name="terms_reason" label="Lý do" rules={[{ required: true, whitespace: true, message: 'Nhập lý do' }]}>
            <Input placeholder={label.reasonHint} />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="terms_invoiceNo" label="Số hóa đơn điều chỉnh"><Input /></Form.Item>
            <Form.Item name="terms_invoiceSymbol" label="Ký hiệu hóa đơn điều chỉnh"><Input /></Form.Item>
          </div>
          <Form.Item name="description" label="Ghi chú">
            <Input.TextArea rows={2} />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} disabled={!original} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu chứng từ</Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
