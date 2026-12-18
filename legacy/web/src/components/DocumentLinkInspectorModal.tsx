import React, { useEffect, useState } from 'react';
import { LinkOutlined, DisconnectOutlined, CheckOutlined, SyncOutlined } from '@ant-design/icons';
import { Modal, Tag, Button, Input, Select, Alert, message } from '../custom-ui';
import { KTable } from './KTable';
import {
  documentLinksApi,
  financeCashApi,
  financeDocumentsApi,
  taxHubApi,
  type DocumentLinkInspectorResponse,
  type DocumentLinkRecord,
  type DocumentLinkSuggestion,
} from '../api/endpoints';

export interface DocumentLinkInspectorModalProps {
  open: boolean;
  entityType: string;
  entityId: string;
  title?: string;
  onClose: () => void;
  onChanged?: () => void;
}

const LINK_TYPE_LABELS: Record<string, string> = {
  payment_settlement: 'Thanh toán / Đối soát chứng từ',
  gl_posting: 'Ghi sổ cái kế toán',
  invoice_replacement: 'Hóa đơn thay thế',
  invoice_adjustment: 'Hóa đơn điều chỉnh',
  bank_to_cash_sync: 'Đồng bộ Ngân hàng và Thu chi',
  marketplace_netting: 'Đối trừ công nợ sàn / phí sàn',
  order_to_invoice: 'Đơn hàng sang Hóa đơn',
  asset_acquisition: 'Ghi nhận Tài sản cố định',
  payroll_settlement: 'Chi lương và BHXH',
  source_to_target: 'Liên kết chứng từ',
};

const ENTITY_TYPE_LABELS: Record<string, string> = {
  tax_hub_einvoice: 'Hóa đơn điện tử (Tax Hub)',
  finance_einvoice: 'Hóa đơn điện tử (Nội bộ)',
  finance_input_einvoice: 'Hóa đơn đầu vào',
  cash_transaction: 'Phiếu Thu / Chi',
  bank_transaction: 'Giao dịch ngân hàng',
  finance_document: 'Chứng từ mua bán / công nợ',
  tax_hub_event: 'Sự kiện thu',
  tax_hub_gl_entry: 'Bút toán Sổ cái',
};

function formatVnd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) {
    return 'Chưa xác định';
  }
  return `${Math.round(Number(amount)).toLocaleString('vi-VN')} đ`;
}

export const DocumentLinkInspectorModal: React.FC<DocumentLinkInspectorModalProps> = ({
  open,
  entityType,
  entityId,
  title,
  onClose,
  onChanged,
}) => {
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<DocumentLinkInspectorResponse | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<DocumentLinkRecord | null>(null);
  const [unlinkReason, setUnlinkReason] = useState('');
  const [manualSourceType, setManualSourceType] = useState<'bank_transaction' | 'cash_transaction' | 'finance_document'>('bank_transaction');
  const [manualSourceId, setManualSourceId] = useState('');
  const [manualLinkType, setManualLinkType] = useState<'payment_settlement' | 'marketplace_netting'>('payment_settlement');
  const [manualAmount, setManualAmount] = useState('');
  const [manualSourceOptions, setManualSourceOptions] = useState<Record<string, Array<{ value: string; label: string }>>>({});

  const loadManualSourceOptions = async (sourceType: 'bank_transaction' | 'cash_transaction' | 'finance_document') => {
    try {
      if (sourceType === 'bank_transaction') {
        const res = await taxHubApi.listBankTransactions({ limit: 500 });
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        setManualSourceOptions((prev) => ({
          ...prev,
          bank_transaction: rows.map((b: any) => ({
            value: b.id,
            label: `${b.referenceCode || b.id.slice(0, 8)} - ${String(b.transferType || '').toLowerCase() === 'out' ? 'Chi' : 'Thu'} ${Number(b.amount || 0).toLocaleString('vi-VN')} đ - ${String(b.transactionDate || '').slice(0, 10)}`,
          })),
        }));
      } else if (sourceType === 'cash_transaction') {
        const res = await financeCashApi.getPage({ page: 1, limit: 500 });
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        setManualSourceOptions((prev) => ({
          ...prev,
          cash_transaction: rows.map((c: any) => ({
            value: c.id || c.key,
            label: `${c.code} - ${c.type} ${Number(c.amount || 0).toLocaleString('vi-VN')} đ - ${String(c.date || '').slice(0, 10)} - ${c.recipientOrPayer || ''}`,
          })),
        }));
      } else {
        const res = await financeDocumentsApi.getAll();
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        setManualSourceOptions((prev) => ({
          ...prev,
          finance_document: rows.slice(0, 500).map((d: any) => ({
            value: d.key || d.id,
            label: `${d.code} - ${d.subtype || d.documentType} ${Number(d.amount || 0).toLocaleString('vi-VN')} đ - ${d.partnerName || ''}`,
          })),
        }));
      }
    } catch {
      // Ignore option load failures so inspector remains usable
    }
  };

  const loadInspector = async () => {
    if (!open || !entityType || !entityId) return;
    setLoading(true);
    try {
      let resp: DocumentLinkInspectorResponse;
      if (entityType === 'tax_hub_einvoice' || entityType === 'finance_einvoice') {
        const prefixId = entityType === 'finance_einvoice' && !entityId.startsWith('fe:') ? `fe:${entityId}` : entityId;
        const res = await taxHubApi.getEInvoiceLinks(prefixId);
        resp = res.data;
      } else {
        const [linksRes, sugRes] = await Promise.all([
          documentLinksApi.getEntityLinks({ entityType, entityId }),
          documentLinksApi.suggest({ sourceType: entityType, sourceId: entityId }).catch(() => ({ data: { candidates: [] } })),
        ]);
        resp = { ...linksRes.data, suggestions: sugRes.data?.candidates || [] };
      }
      setData(resp);
      if (resp?.summary?.remainingOpenVnd !== null && resp?.summary?.remainingOpenVnd !== undefined) {
        setManualAmount(String(resp.summary.remainingOpenVnd || resp.summary.totalAmountVnd || 0));
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể tải thông tin liên kết chứng từ.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setUnlinkTarget(null);
      setUnlinkReason('');
      setManualSourceId('');
      void loadInspector();
      void loadManualSourceOptions(manualSourceType);
    }
  }, [open, entityType, entityId]);

  const handleConfirmSuggestion = async (sug: DocumentLinkSuggestion) => {
    setBusy(true);
    try {
      await documentLinksApi.confirm({
        sourceType: sug.candidateType,
        sourceId: sug.candidateId,
        targetType: entityType,
        targetId: entityId,
        linkType: sug.linkType,
        allocatedAmount: Number(sug.allocatedAmount || 0),
        certainty: 'confirmed',
        matchRule: sug.matchRule || 'user_confirmed_suggestion',
      });
      message.success('Đã xác nhận liên kết chứng từ.');
      await loadInspector();
      onChanged?.();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể xác nhận liên kết.');
    } finally {
      setBusy(false);
    }
  };

  const handleManualConfirm = async () => {
    const cleanSrcId = manualSourceId.trim();
    if (!cleanSrcId) {
      message.warning('Vui lòng chọn chứng từ nguồn cần gắn.');
      return;
    }
    const amt = Math.round(Number(manualAmount || 0));
    if (!Number.isFinite(amt) || amt < 0) {
      message.warning('Số tiền phân bổ không hợp lệ.');
      return;
    }
    setBusy(true);
    try {
      await documentLinksApi.confirm({
        sourceType: manualSourceType,
        sourceId: cleanSrcId,
        targetType: entityType,
        targetId: entityId,
        linkType: manualLinkType,
        allocatedAmount: amt,
        certainty: 'confirmed',
        matchRule: 'manual_inspector_confirm',
      });
      message.success('Đã gắn liên kết chứng từ thành công.');
      setManualSourceId('');
      await loadInspector();
      onChanged?.();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể gắn liên kết chứng từ.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async () => {
    if (!unlinkTarget) return;
    const reason = unlinkReason.trim();
    if (reason.length < 3) {
      message.warning('Vui lòng nhập lý do gỡ liên kết tối thiểu 3 ký tự.');
      return;
    }
    setBusy(true);
    try {
      await documentLinksApi.unlink({ linkId: unlinkTarget.id, reason });
      message.success('Đã gỡ liên kết và lưu vết kiểm toán.');
      setUnlinkTarget(null);
      setUnlinkReason('');
      await loadInspector();
      onChanged?.();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể gỡ liên kết.');
    } finally {
      setBusy(false);
    }
  };

  const summary = data?.summary;
  const entity = data?.entity;

  return (
    <Modal
      open={open}
      title={title || `Xem liên kết chứng từ${entity?.code ? `: ${entity.code}` : ''}`}
      width={920}
      autoCloseAfterSubmit={false}
      onCancel={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <Button icon={<SyncOutlined spin={loading} />} onClick={() => void loadInspector()} disabled={loading || busy}>
            Làm mới
          </Button>
          <Button onClick={onClose}>Đóng</Button>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {summary && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
            <div>
              <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 12.5 }}>Cách thanh toán: </span>
              <Tag color={summary.paymentDetermination === 'paid' || summary.paymentDetermination === 'netted_settlement' ? 'success' : summary.paymentDetermination === 'undetermined' ? 'warning' : 'processing'}>
                {summary.paymentDeterminationLabel}
              </Tag>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 12.5 }}>Sổ cái kế toán: </span>
              <Tag color={summary.isPostedToGl ? 'cyan' : 'default'}>
                {summary.isPostedToGl ? `Đã ghi sổ cái (${data?.glEntries?.length || 0} bút toán)` : 'Chưa ghi sổ'}
              </Tag>
            </div>
            <div style={{ fontSize: 13 }}>
              Tổng chứng từ: {formatVnd(summary.totalAmountVnd)} | Đã đối soát: {formatVnd(summary.settledAmountVnd)} | Còn mở: {formatVnd(summary.remainingOpenVnd)}
            </div>
          </div>
        )}

        {summary?.paymentDetermination === 'undetermined' && (
          <Alert
            type="info"
            showIcon
            message="Chưa gắn giao dịch ngân hàng hoặc phiếu thu chi"
          />
        )}

        {data?.replacementChain && data.replacementChain.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
              Chuỗi hóa đơn thay thế và điều chỉnh
            </div>
            <div className="transparent-table-card modal-edge-to-edge" style={{ width: '100%' }}>
              <KTable
                dataSource={data.replacementChain}
                rowKey="id"
                pagination={false}
                columns={[
                  {
                    title: 'Quan hệ',
                    dataIndex: 'role',
                    key: 'role',
                    width: 130,
                    render: (r: string) => <Tag color={r === 'parent' ? 'default' : 'processing'}>{r === 'parent' ? 'Hóa đơn gốc' : 'Hóa đơn thay thế / ĐC'}</Tag>,
                  },
                  {
                    title: 'Số hóa đơn',
                    key: 'inv',
                    render: (_: any, r: any) => `${r.invoiceSeries || ''}${r.invoiceNumber || ''} (${r.referenceCode || r.id})`,
                  },
                  {
                    title: 'Ngày lập',
                    dataIndex: 'issuedDate',
                    key: 'issuedDate',
                    width: 110,
                  },
                  {
                    title: 'Giá trị',
                    dataIndex: 'totalAmount',
                    key: 'totalAmount',
                    width: 120,
                    render: (v: number) => formatVnd(v),
                  },
                  {
                    title: 'Trạng thái',
                    dataIndex: 'status',
                    key: 'status',
                    width: 120,
                    render: (s: string) => <Tag color="default">{s}</Tag>,
                  },
                ]}
              />
            </div>
          </div>
        )}

        {data?.glEntries && data.glEntries.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
              Bút toán Sổ cái đã ghi nhận
            </div>
            <div className="transparent-table-card modal-edge-to-edge" style={{ width: '100%' }}>
              <KTable
                dataSource={data.glEntries}
                rowKey="recordKey"
                pagination={false}
                columns={[
                  { title: 'Số chứng từ', dataIndex: 'documentCode', key: 'documentCode', width: 130 },
                  { title: 'Ngày hạch toán', dataIndex: 'postingDate', key: 'postingDate', width: 120 },
                  { title: 'TK Nợ', dataIndex: 'debitAccount', key: 'debitAccount', width: 90 },
                  { title: 'TK Có', dataIndex: 'creditAccount', key: 'creditAccount', width: 90 },
                  { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 130, render: (v: number) => formatVnd(v) },
                  { title: 'Diễn giải', dataIndex: 'description', key: 'description' },
                ]}
              />
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
            Danh sách liên kết trực tiếp ({data?.links?.length || 0})
          </div>
          <div className="transparent-table-card modal-edge-to-edge" style={{ width: '100%' }}>
            <KTable
              dataSource={data?.links || []}
              rowKey="id"
              loading={loading}
              locale={{ emptyText: 'Chưa có liên kết trực tiếp trong sổ liên kết.' }}
              pagination={false}
              columns={[
                {
                  title: 'Loại liên kết',
                  dataIndex: 'linkType',
                  key: 'linkType',
                  width: 190,
                  render: (lt: string) => LINK_TYPE_LABELS[lt] || lt,
                },
                {
                  title: 'Chứng từ đối ứng',
                  key: 'peer',
                  render: (_: any, row: DocumentLinkRecord) => {
                    const pType = row.relationDirection === 'outbound' ? row.targetType : row.sourceType;
                    const pId = row.relationDirection === 'outbound' ? row.targetId : row.sourceId;
                    return `${ENTITY_TYPE_LABELS[pType] || pType}: ${row.peer?.code || pId}`;
                  },
                },
                {
                  title: 'Số tiền phân bổ',
                  dataIndex: 'allocatedAmount',
                  key: 'allocatedAmount',
                  width: 130,
                  render: (v: number) => formatVnd(v),
                },
                {
                  title: 'Trạng thái',
                  dataIndex: 'certainty',
                  key: 'certainty',
                  width: 110,
                  render: (c: string) => <Tag color={c === 'confirmed' ? 'success' : 'warning'}>{c === 'confirmed' ? 'Đã xác nhận' : c}</Tag>,
                },
                {
                  title: 'Thao tác',
                  key: 'act',
                  width: 120,
                  render: (_: any, row: DocumentLinkRecord) => (
                    row.status === 'active' ? (
                      <Button
                        danger
                        icon={<DisconnectOutlined />}
                        disabled={busy}
                        onClick={() => {
                          setUnlinkTarget(row);
                          setUnlinkReason('');
                        }}
                      >
                        Gỡ
                      </Button>
                    ) : null
                  ),
                },
              ]}
            />
          </div>
        </div>

        {unlinkTarget && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Input
              placeholder="Nhập lý do gỡ liên kết (bắt buộc tối thiểu 3 ký tự)..."
              value={unlinkReason}
              onChange={(e) => setUnlinkReason(e.target.value)}
              style={{ flex: 1, minWidth: 260 }}
            />
            <Button danger onClick={() => void handleUnlink()} loading={busy}>Xác nhận gỡ</Button>
            <Button onClick={() => setUnlinkTarget(null)} disabled={busy}>Hủy</Button>
          </div>
        )}

        {data?.suggestions && data.suggestions.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
              Gợi ý liên kết an toàn ({data.suggestions.length})
            </div>
            <div className="transparent-table-card modal-edge-to-edge" style={{ width: '100%' }}>
              <KTable
                dataSource={data.suggestions}
                rowKey={(r: DocumentLinkSuggestion) => `${r.candidateType}:${r.candidateId}`}
                pagination={false}
                columns={[
                  { title: 'Chứng từ gợi ý', dataIndex: 'label', key: 'label' },
                  { title: 'Ngày', dataIndex: 'date', key: 'date', width: 110 },
                  { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 130, render: (v: number) => formatVnd(v) },
                  {
                    title: 'Quy tắc khớp',
                    dataIndex: 'matchRule',
                    key: 'matchRule',
                    width: 170,
                    render: (mr: string, row: DocumentLinkSuggestion) => (
                      <Tag color={row.certainty === 'suggested' ? 'processing' : 'warning'}>
                        {mr === 'exact_reference_or_payment_code' ? 'Khớp mã tham chiếu' : mr === 'exact_cash_reference' ? 'Khớp mã phiếu thu' : 'Cùng số tiền gần ngày'}
                      </Tag>
                    ),
                  },
                  {
                    title: 'Thao tác',
                    key: 'act',
                    width: 150,
                    render: (_: any, row: DocumentLinkSuggestion) => (
                      <Button
                        type="primary"
                        icon={<CheckOutlined />}
                        disabled={busy}
                        style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                        onClick={() => void handleConfirmSuggestion(row)}
                      >
                        Xác nhận
                      </Button>
                    ),
                  },
                ]}
              />
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
            Gắn liên kết hoặc đối trừ thủ công
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Select
              aria-label="Loại chứng từ nguồn"
              value={manualSourceType}
              style={{ width: 200 }}
              onChange={(v: any) => {
                setManualSourceType(v);
                setManualSourceId('');
                void loadManualSourceOptions(v);
              }}
              options={[
                { value: 'bank_transaction', label: 'Giao dịch ngân hàng' },
                { value: 'cash_transaction', label: 'Phiếu Thu / Chi' },
                { value: 'finance_document', label: 'Chứng từ công nợ / Sàn' },
              ]}
            />
            <Select
              aria-label="Kiểu liên kết"
              value={manualLinkType}
              style={{ width: 220 }}
              onChange={(v: any) => setManualLinkType(v)}
              options={[
                { value: 'payment_settlement', label: 'Thanh toán / Đối soát' },
                { value: 'marketplace_netting', label: 'Đối trừ công nợ / phí sàn' },
              ]}
            />
            <Select
              aria-label="Chọn chứng từ nguồn"
              showSearch
              allowClear
              optionFilterProp="label"
              placeholder="Chọn giao dịch hoặc chứng từ cần gắn"
              value={manualSourceId || undefined}
              onChange={(v: string) => setManualSourceId(String(v || ''))}
              style={{ flex: 1, minWidth: 240 }}
              options={manualSourceOptions[manualSourceType] || []}
            />
            <Input
              placeholder="Số tiền phân bổ (VND)"
              value={manualAmount}
              onChange={(e) => setManualAmount(e.target.value.replace(/[^\d]/g, ''))}
              style={{ width: 150 }}
            />
            <Button
              type="primary"
              icon={<LinkOutlined />}
              loading={busy}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleManualConfirm()}
            >
              Gắn liên kết
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
