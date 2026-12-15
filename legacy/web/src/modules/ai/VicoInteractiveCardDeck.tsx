import React, { useState } from 'react';
import { LinkOutlined, CheckOutlined, ShopOutlined, ArrowRightOutlined, SearchOutlined } from '@ant-design/icons';
import { Button, Input, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { DocumentLinkInspectorModal } from '../../components/DocumentLinkInspectorModal';
import { documentLinksApi, financeCashApi } from '../../api/endpoints';

export interface VicoUiCard {
  id: string;
  cardType: 'kpi_summary' | 'filterable_table' | 'link_inspector_card' | 'reconciliation_diff' | 'shop_comparison' | 'timeline_history' | 'quick_action_form' | string;
  title?: string;
  items?: Array<{ label: string; value: string; subLabel?: string; color?: string }>;
  columns?: Array<{ key: string; title: string; format?: string }>;
  rows?: Array<Record<string, any>>;
  shops?: Array<{
    shopId: string;
    code: string;
    name: string;
    channelType?: string;
    cashInVnd: number;
    cashOutVnd: number;
    netCashVnd: number;
    einvoiceRevenueVnd: number;
    einvoiceCount?: number;
    bankInVnd?: number;
  }>;
  entityType?: string;
  entityId?: string;
  code?: string;
  referenceCode?: string;
  totalAmount?: number;
  status?: string;
  postingStatus?: string;
  postingLabel?: string;
  paymentDetermination?: string;
  paymentDeterminationLabel?: string;
  glEntries?: Array<{ recordKey: string; documentCode: string; debitAccount: string; creditAccount: string; amount: number }>;
  replacementChain?: Array<{ role: string; id: string; invoiceSeries?: string; invoiceNumber?: string; referenceCode?: string; status?: string; totalAmount?: number }>;
  suggestions?: Array<any>;
  formType?: string;
  defaultValues?: Record<string, any>;
  options?: Array<{ value: string; label: string }>;
  confirmLabel?: string;
  route?: string;
}

function formatVnd(v: unknown): string {
  return `${Math.round(Number(v || 0)).toLocaleString('vi-VN')} đ`;
}

const FilterableTableCard: React.FC<{
  card: VicoUiCard;
  onOpenRoute: (route: string) => void;
}> = ({ card, onOpenRoute }) => {
  const [searchText, setSearchText] = useState('');
  const rawRows = Array.isArray(card.rows) ? card.rows : [];
  const filteredRows = searchText.trim()
    ? rawRows.filter((r) => JSON.stringify(r).toLowerCase().includes(searchText.trim().toLowerCase()))
    : rawRows;

  const cols = (Array.isArray(card.columns) ? card.columns : []).map((col) => ({
    title: col.title,
    dataIndex: col.key,
    key: col.key,
    render: (val: unknown) => (col.format === 'vnd' ? formatVnd(val) : String(val ?? '-')),
  }));

  return (
    <div style={{ border: '1px solid var(--border-color, #CBD5E1)', borderRadius: 8, padding: 12, background: 'var(--bg-surface, #FFFFFF)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <span style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{card.title || 'Bảng dữ liệu'}</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Lọc nhanh trong bảng..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 200 }}
            allowClear
          />
          {card.route && (
            <Button icon={<ArrowRightOutlined />} onClick={() => onOpenRoute(card.route!)}>
              Mở trang
            </Button>
          )}
        </div>
      </div>
      <KTable
        dataSource={filteredRows}
        rowKey={(r: any) => String(r.key || r.id || r.code || JSON.stringify(r))}
        columns={cols}
        pagination={{ pageSize: 5 }}
      />
    </div>
  );
};

const QuickActionFormCard: React.FC<{
  card: VicoUiCard;
  canWrite: boolean;
  onOpenRoute: (route: string) => void;
}> = ({ card, canWrite, onOpenRoute }) => {
  const [selectedPurpose, setSelectedPurpose] = useState(card.defaultValues?.purpose || card.options?.[0]?.value || '');
  const [noteInput, setNoteInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [doneText, setDoneText] = useState('');

  const handleConfirm = async () => {
    if (!canWrite) {
      message.warning('Tài khoản của bạn không có quyền cập nhật chứng từ.');
      return;
    }
    if (!card.entityId) return;
    setSaving(true);
    try {
      const label = (card.options || []).find((o) => o.value === selectedPurpose)?.label || selectedPurpose;
      if (card.entityType === 'cash_transaction') {
        await financeCashApi.update(card.entityId, {
          sourceDocument: `purpose:${selectedPurpose}`,
          note: noteInput ? `${label} - ${noteInput}` : label,
        });
      }
      setDoneText(`Đã cập nhật phân loại: ${label}`);
      message.success('Đã xác nhận phân loại khoản chi.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu phân loại.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ border: '1px solid var(--border-color, #CBD5E1)', borderLeft: '3px solid #009688', borderRadius: 8, padding: 12, background: 'var(--bg-surface, #FFFFFF)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{card.title}</div>
      {doneText ? (
        <Tag color="success">{doneText}</Tag>
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Select
            aria-label="Chọn mục đích"
            value={selectedPurpose}
            style={{ minWidth: 260, flex: 1 }}
            onChange={(v: string) => setSelectedPurpose(v)}
            options={card.options || []}
          />
          <Input
            placeholder="Ghi chú thêm (tùy chọn)..."
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            style={{ minWidth: 180, flex: 1 }}
          />
          <Button
            type="primary"
            icon={<CheckOutlined />}
            loading={saving}
            disabled={!canWrite}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => void handleConfirm()}
          >
            {card.confirmLabel || 'Xác nhận'}
          </Button>
          {card.route && (
            <Button onClick={() => onOpenRoute(card.route!)}>Mở trang Tài sản</Button>
          )}
        </div>
      )}
    </div>
  );
};

export const VicoInteractiveCardDeck: React.FC<{
  cards: VicoUiCard[];
  canWrite: boolean;
  onOpenRoute: (route: string) => void;
}> = ({ cards, canWrite, onOpenRoute }) => {
  const [inspectTarget, setInspectTarget] = useState<{ entityType: string; entityId: string; title: string } | null>(null);
  const [confirmBusyKey, setConfirmBusyKey] = useState('');
  const [confirmedKeys, setConfirmedKeys] = useState<Set<string>>(() => new Set());

  if (!Array.isArray(cards) || cards.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
      {cards.map((card) => {
        if (card.cardType === 'kpi_summary') {
          return (
            <div key={card.id} style={{ border: '1px solid var(--border-color, #CBD5E1)', borderRadius: 8, padding: 12, background: 'var(--bg-surface, #FFFFFF)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {card.title && <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{card.title}</div>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                {(card.items || []).map((item, idx) => (
                  <div key={`${item.label}-${idx}`} style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '8px 10px' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{item.label}</div>
                    <div style={{ fontSize: 16, color: item.color || '#0F172A', marginTop: 2 }}>{item.value}</div>
                    {item.subLabel && <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>{item.subLabel}</div>}
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (card.cardType === 'link_inspector_card') {
          const isPosted = card.postingStatus === 'posted';
          return (
            <div key={card.id} style={{ border: '1px solid var(--border-color, #CBD5E1)', borderLeft: '3px solid #009688', borderRadius: 8, padding: 12, background: 'var(--bg-surface, #FFFFFF)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{card.title}</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <Button
                    icon={<LinkOutlined />}
                    onClick={() => setInspectTarget({
                      entityType: card.entityType || 'tax_hub_einvoice',
                      entityId: card.entityId || '',
                      title: card.title || `Liên kết ${card.code || ''}`,
                    })}
                  >
                    Xem liên kết
                  </Button>
                  {card.route && (
                    <Button icon={<ArrowRightOutlined />} onClick={() => onOpenRoute(card.route!)}>
                      Mở chứng từ
                    </Button>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Tag color={isPosted ? 'cyan' : 'default'}>{card.postingLabel || (isPosted ? 'Đã ghi sổ cái' : 'Chưa ghi sổ')}</Tag>
                <Tag color={card.paymentDetermination === 'paid' || card.paymentDetermination === 'netted_settlement' ? 'success' : 'warning'}>
                  {card.paymentDeterminationLabel || 'Chưa xác định cách thanh toán'}
                </Tag>
                {card.referenceCode && <Tag color="default">{card.referenceCode}</Tag>}
              </div>
              {Array.isArray(card.glEntries) && card.glEntries.length > 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>
                  Bút toán Sổ cái: {card.glEntries.map((g) => `${g.documentCode || g.recordKey} (Nợ ${g.debitAccount} / Có ${g.creditAccount}: ${formatVnd(g.amount)})`).join(' | ')}
                </div>
              )}
              {Array.isArray(card.replacementChain) && card.replacementChain.length > 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)' }}>
                  Chuỗi thay thế: {card.replacementChain.map((c) => `${c.invoiceSeries || ''}${c.invoiceNumber || c.referenceCode} (${c.status})`).join(' -> ')}
                </div>
              )}
              {Array.isArray(card.suggestions) && card.suggestions.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Gợi ý đối soát chờ bạn xác nhận:</div>
                  {card.suggestions.map((s: any) => {
                    const sKey = `${card.entityId}:${s.candidateType}:${s.candidateId}`;
                    const done = confirmedKeys.has(sKey);
                    return (
                      <div key={sKey} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 12.5 }}>{s.label} ({formatVnd(s.amount)})</span>
                        <Button
                          type={done ? 'default' : 'primary'}
                          icon={<CheckOutlined />}
                          loading={confirmBusyKey === sKey}
                          disabled={done || !canWrite}
                          style={done ? undefined : { backgroundColor: '#009688', borderColor: '#009688' }}
                          onClick={async () => {
                            setConfirmBusyKey(sKey);
                            try {
                              await documentLinksApi.confirm({
                                sourceType: s.candidateType,
                                sourceId: s.candidateId,
                                targetType: card.entityType || 'tax_hub_einvoice',
                                targetId: card.entityId || '',
                                linkType: s.linkType || 'payment_settlement',
                                allocatedAmount: Number(s.allocatedAmount || 0),
                                certainty: 'confirmed',
                                matchRule: s.matchRule || 'vico_card_confirm',
                              });
                              setConfirmedKeys((prev) => new Set([...prev, sKey]));
                              message.success('Đã xác nhận liên kết thành công.');
                            } catch (err: any) {
                              message.error(err?.response?.data?.message || 'Không thể xác nhận liên kết.');
                            } finally {
                              setConfirmBusyKey('');
                            }
                          }}
                        >
                          {done ? 'Đã xác nhận' : 'Xác nhận liên kết'}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }

        if (card.cardType === 'shop_comparison') {
          return (
            <div key={card.id} style={{ border: '1px solid var(--border-color, #CBD5E1)', borderRadius: 8, padding: 12, background: 'var(--bg-surface, #FFFFFF)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <ShopOutlined style={{ color: '#009688' }} />
                  {card.title || 'So sánh doanh thu theo Nguồn thu'}
                </span>
                {card.route && (
                  <Button icon={<ArrowRightOutlined />} onClick={() => onOpenRoute(card.route!)}>
                    Quản lý Shop
                  </Button>
                )}
              </div>
              <KTable
                dataSource={card.shops || []}
                rowKey="shopId"
                pagination={false}
                columns={[
                  { title: 'Nguồn thu', key: 'name', render: (_: any, r: any) => `${r.code} - ${r.name}` },
                  { title: 'Thu quỹ/NH', dataIndex: 'cashInVnd', key: 'cashInVnd', render: (v: number) => <span style={{ color: '#16A34A' }}>{formatVnd(v)}</span> },
                  { title: 'Chi quỹ/NH', dataIndex: 'cashOutVnd', key: 'cashOutVnd', render: (v: number) => <span style={{ color: '#DC2626' }}>{formatVnd(v)}</span> },
                  { title: 'Thuần', dataIndex: 'netCashVnd', key: 'netCashVnd', render: (v: number) => formatVnd(v) },
                  { title: 'Doanh thu HĐĐT', dataIndex: 'einvoiceRevenueVnd', key: 'einvoiceRevenueVnd', render: (v: number) => formatVnd(v) },
                ]}
              />
            </div>
          );
        }

        if (card.cardType === 'filterable_table') {
          return <FilterableTableCard key={card.id} card={card} onOpenRoute={onOpenRoute} />;
        }

        if (card.cardType === 'quick_action_form') {
          return <QuickActionFormCard key={card.id} card={card} canWrite={canWrite} onOpenRoute={onOpenRoute} />;
        }

        return null;
      })}

      <DocumentLinkInspectorModal
        open={Boolean(inspectTarget)}
        entityType={inspectTarget?.entityType || ''}
        entityId={inspectTarget?.entityId || ''}
        title={inspectTarget?.title}
        onClose={() => setInspectTarget(null)}
      />
    </div>
  );
};
