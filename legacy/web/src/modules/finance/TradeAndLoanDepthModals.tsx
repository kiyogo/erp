import { loanDirectionOf } from './loanRules';
import React, { useEffect, useState } from 'react';
import { read, utils } from 'xlsx';
import {
  CalculatorOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  DownloadOutlined,
  FileDoneOutlined,
  PlusOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { Alert, Button, Card, Input, Modal, Select, Switch, Tag, message } from '../../custom-ui';
import { generalLedgerApi, type FinanceDocument } from '../../api/endpoints';
import { downloadFile, generateMultiSheetXlsxBlob } from '../../utils/fileExporter';
import { PrintPreviewModal, type PrintPreviewDocument } from '../../components/common/PrintPreviewModal';

const fmtVnd = (n: number | undefined | null) => `${Math.round(Number(n || 0)).toLocaleString('vi-VN')} ₫`;
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

// =========================================================================
// 1. LOANS: Remaining maturity + Forecast + Accrue Interest
// =========================================================================
export const LoanMaturityAndAccrualBar: React.FC<{
  loans: Array<{ key: string; contractCode: string; counterpartyName?: string; bankName?: string; interestAccount?: string; direction?: string; loanType?: string; loanScheduleAdjustments?: unknown[] }>;
  eventCount: number;
  onAccrued?: () => void;
}> = ({ loans, eventCount, onAccrued }) => {
  const [splitData, setSplitData] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [accrueOpen, setAccrueOpen] = useState(false);
  const [accrueLoanKey, setAccrueLoanKey] = useState('');
  const [accruePeriod, setAccruePeriod] = useState(() => todayIso().slice(0, 7));
  const [accrueDate, setAccrueDate] = useState(() => todayIso());
  const [accrueAmount, setAccrueAmount] = useState('');
  const [accrueDesc, setAccrueDesc] = useState('');
  const [accrueSaving, setAccrueSaving] = useState(false);

  const loadSplit = async () => {
    setLoading(true);
    try {
      const { data } = await generalLedgerApi.getLoanMaturitySplit();
      setSplitData(data);
    } catch {
      setSplitData(null);
    } finally {
      setLoading(false);
    }
  };

  const scheduleVersions = loans.map(loan => [loan.key, loan.loanScheduleAdjustments?.length || 0].join(':')).join(',');
  useEffect(() => {
    void loadSplit();
  }, [scheduleVersions, eventCount]);

  const borrowings = loans.filter(loan => loanDirectionOf(loan) === 'borrow');
  const handleAccrue = async () => {
    if (!borrowings.some(loan => loan.key === accrueLoanKey)) {
      message.warning('Hãy chọn khế ước vay cần trích trước lãi.');
      return;
    }
    if (!accrueDate || accruePeriod !== accrueDate.slice(0, 7)) {
      message.warning('Ngày hạch toán phải thuộc kỳ trích trước.');
      return;
    }
    const amt = Number(accrueAmount);
    if (!Number.isSafeInteger(amt) || amt <= 0) {
      message.warning('Nhập số tiền lãi vay trích trước lớn hơn 0.');
      return;
    }
    setAccrueSaving(true);
    try {
      const { data } = await generalLedgerApi.accrueLoanInterest(accrueLoanKey, {
        period: accruePeriod,
        entryDate: accrueDate,
        amount: amt,
        description: accrueDesc.trim() || undefined,
      });
      message.success(`Đã hạch toán trích trước lãi vay Nợ ${data.record.lines[0].account} / Có 335 (${data.record.voucherCode}).`);
      setAccrueOpen(false);
      setAccrueAmount('');
      setAccrueDesc('');
      void loadSplit();
      onAccrued?.();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể hạch toán trích trước lãi vay.');
    } finally {
      setAccrueSaving(false);
    }
  };

  const s = splitData?.summary;

  return (
    <div style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {s?.totalBorrowUnallocatedVnd > 0 && (
        <div role="alert">Còn {fmtVnd(s.totalBorrowUnallocatedVnd)} dư nợ chưa xác định được kỳ trả. Số này đã tính vào đối chiếu Sổ Cái và chưa phân bổ vào dự báo. Hãy kiểm tra lịch trả nợ và số đã giải ngân.</div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: 10 }}>
        <Card style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Nợ vay ngắn hạn đến 12 tháng</div>
          <div style={{ fontSize: 17, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{fmtVnd(s?.totalBorrowShortTermVnd)}</div>
        </Card>
        <Card style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Nợ vay dài hạn trên 12 tháng</div>
          <div style={{ fontSize: 17, color: '#009688', marginTop: 4 }}>{fmtVnd(s?.totalBorrowLongTermVnd)}</div>
        </Card>
        <Card style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Dự báo gốc và lãi 30 ngày tới</div>
          <div style={{ fontSize: 17, color: '#D97706', marginTop: 4 }}>{fmtVnd(s?.forecast30d?.totalVnd)}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>6 tháng: {fmtVnd(s?.forecast6m?.totalVnd)}</div>
        </Card>
        <Card style={{ borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Đối chiếu khoản đi vay với TK 3411</div>
          <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {s ? (
              <Tag color={s.reconciled ? 'success' : 'warning'}>
                {s.reconciled ? 'Khớp Sổ Cái 3411' : `Lệch ${fmtVnd(s.glVarianceVnd)}`}
              </Tag>
            ) : (
              <Tag>{loading ? 'Đang tải...' : 'Chưa đối chiếu'}</Tag>
            )}
          </div>
          <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button icon={<ReloadOutlined />} onClick={() => void loadSplit()}>Đối chiếu</Button>
            <Button type="primary" icon={<CalculatorOutlined />} disabled={!borrowings.length} onClick={() => setAccrueOpen(true)} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Trích trước lãi
            </Button>
            <ExportMenuButton
              label="Xuất"
              fileName={`Du_no_theo_ky_han_${todayIso()}`}
              title="Báo cáo quản trị dư nợ theo kỳ hạn"
              disabled={!splitData?.items?.length}
              getMatrix={() => ({
                headers: ['Số khế ước', 'Loại', 'Đối tác', 'Ngày đáo hạn', 'Gốc hợp đồng', 'Đã giải ngân', 'Đã trả gốc', 'Đến 12 tháng', 'Trên 12 tháng', 'Chưa phân kỳ'],
                rows: (splitData?.items || []).map((it: any) => [
                  it.contractCode,
                  it.direction === 'borrow' ? 'Đi vay' : 'Cho vay',
                  it.counterpartyName,
                  it.dueDate,
                  it.principalContracted,
                  it.principalDrawn,
                  it.principalRepaid,
                  it.shortTermPrincipal,
                  it.longTermPrincipal,
                  it.unallocatedPrincipal,
                ]),
              })}
            />
          </div>
        </Card>
      </div>

      <Modal
        title="Hạch toán trích trước chi phí lãi vay hàng tháng"
        open={accrueOpen}
        onCancel={() => setAccrueOpen(false)}
        footer={null}
        width={560}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            Chỉ trích lãi trả sau cho khế ước đã giải ngân. Khi thanh toán, hệ thống giảm TK 335 trước và chỉ ghi chi phí đối với phần chưa trích.
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Khế ước đi vay</div>
            <Select
              value={accrueLoanKey || undefined}
              onChange={(v) => setAccrueLoanKey(String(v || ''))}
              placeholder="Chọn khế ước vay"
              options={borrowings.map((l) => ({ value: l.key, label: `${l.contractCode} - ${l.counterpartyName || l.bankName || ''}` }))}
              style={{ width: '100%' }}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Kỳ trích trước</div>
              <Input value={accruePeriod} onChange={(e) => setAccruePeriod(e.target.value)} placeholder="2026-12" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày hạch toán</div>
              <Input type="date" value={accrueDate} onChange={(e) => setAccrueDate(e.target.value)} />
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền lãi trích trước (VND)</div>
            <Input type="number" min={0} value={accrueAmount} onChange={(e) => setAccrueAmount(e.target.value)} placeholder="Nhập số tiền lãi trong kỳ" />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Diễn giải bổ sung</div>
            <Input value={accrueDesc} onChange={(e) => setAccrueDesc(e.target.value)} placeholder="Để trống để hệ thống tự điền theo kỳ và số khế ước" />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setAccrueOpen(false)}>Hủy</Button>
            <Button type="primary" loading={accrueSaving} onClick={() => void handleAccrue()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Ghi sổ trích trước
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// =========================================================================
// 2. SALES: Customer Credit Limits (Single + Bulk) & Multi-Option Quotes + Handover / Warranty
// =========================================================================
export const CustomerCreditLimitsModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [bulkLimit, setBulkLimit] = useState('');
  const [bulkBlock, setBulkBlock] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await generalLedgerApi.listCustomerCreditLimits();
      setItems(data.items || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được hạn mức tín dụng khách hàng.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open]);

  const handleSaveOne = async (row: any) => {
    setSaving(true);
    try {
      await generalLedgerApi.saveCustomerCreditLimits({
        customerKey: row.customerKey,
        creditLimitVnd: Number(row.creditLimitVnd || 0),
        blockOnExceed: Boolean(row.blockOnExceed),
        note: row.note || '',
      });
      message.success(`Đã lưu hạn mức tín dụng cho ${row.customerName}.`);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu hạn mức.');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkApply = async () => {
    if (selectedKeys.length === 0) {
      message.warning('Hãy tích chọn ít nhất 1 khách hàng để áp dụng hàng loạt.');
      return;
    }
    const lim = Math.max(0, Math.round(Number(bulkLimit || 0)));
    setSaving(true);
    try {
      await generalLedgerApi.saveCustomerCreditLimits({
        customerKeys: selectedKeys,
        creditLimitVnd: lim,
        blockOnExceed: bulkBlock,
      });
      message.success(`Đã cập nhật hạn mức ${fmtVnd(lim)} cho ${selectedKeys.length} khách hàng.`);
      setSelectedKeys([]);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể cập nhật hàng loạt.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Quản lý hạn mức tín dụng khách hàng (TK 131)" open={open} onCancel={onClose} footer={null} width={1040} style={{ top: 40, maxWidth: '96vw' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Input
              type="number"
              min={0}
              value={bulkLimit}
              onChange={(e) => setBulkLimit(e.target.value)}
              placeholder="Hạn mức hàng loạt (VND)"
              style={{ width: 210 }}
            />
            <span style={{ fontSize: 13 }}>Chặn khi vượt</span>
            <Switch checked={bulkBlock} onChange={setBulkBlock} />
            <Button type="primary" loading={saving} disabled={selectedKeys.length === 0} onClick={() => void handleBulkApply()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Áp dụng cho {selectedKeys.length} KH đã chọn
            </Button>
          </div>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>Tải lại</Button>
        </div>

        <KTable
          rowKey="customerKey"
          loading={loading}
          dataSource={items}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            onChange: (keys: any[]) => setSelectedKeys(keys.map(String)),
          }}
          pagination={{ pageSize: 10, showSizeChanger: true }}
          disableCache
          columns={[
            { title: 'Khách hàng', dataIndex: 'customerName', key: 'customerName' },
            { title: 'Công nợ 131 hiện tại', dataIndex: 'currentReceivableVnd', key: 'currentReceivableVnd', width: 150, render: (v: number) => fmtVnd(v) },
            {
              title: 'Hạn mức cấp (VND)',
              key: 'creditLimitVnd',
              width: 170,
              render: (_: any, row: any) => (
                <Input
                  type="number"
                  min={0}
                  value={row.creditLimitVnd}
                  onChange={(e) => {
                    const val = Math.max(0, Math.round(Number(e.target.value || 0)));
                    setItems((prev) => prev.map((it) => (it.customerKey === row.customerKey ? { ...it, creditLimitVnd: val } : it)));
                  }}
                />
              ),
            },
            {
              title: 'Chặn bán khi vượt',
              key: 'blockOnExceed',
              width: 135,
              render: (_: any, row: any) => (
                <Switch
                  checked={Boolean(row.blockOnExceed)}
                  onChange={(checked) => setItems((prev) => prev.map((it) => (it.customerKey === row.customerKey ? { ...it, blockOnExceed: checked } : it)))}
                />
              ),
            },
            {
              title: 'Tình trạng',
              dataIndex: 'status',
              key: 'status',
              width: 140,
              render: (st: string, row: any) => (
                <Tag color={st === 'exceeded' ? 'error' : st === 'warning' ? 'warning' : st === 'ok' ? 'success' : 'default'}>
                  {st === 'exceeded' ? `Vượt ${fmtVnd(row.exceededByVnd)}` : st === 'warning' ? `Dùng ${row.utilizationPct}%` : st === 'ok' ? `Dùng ${row.utilizationPct}%` : 'Không giới hạn'}
                </Tag>
              ),
            },
            {
              title: 'Lưu',
              key: 'save',
              width: 90,
              render: (_: any, row: any) => (
                <Button loading={saving} onClick={() => void handleSaveOne(row)}>Lưu</Button>
              ),
            },
          ]}
        />
      </div>
    </Modal>
  );
};

export const MultiOptionQuoteAndHandoverModal: React.FC<{
  document: FinanceDocument | null;
  onClose: () => void;
}> = ({ document: doc, onClose }) => {
  const [options, setOptions] = useState<any[]>([]);
  const [summary, setSummary] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [printDoc, setPrintDoc] = useState<PrintPreviewDocument | null>(null);

  useEffect(() => {
    if (!doc?.key) return;
    void generalLedgerApi.getQuoteOptions(doc.key).then(({ data }) => {
      if (data.options && data.options.length > 0) {
        setOptions(data.options);
        setSummary(data.summary || []);
      } else {
        const baseLines = (doc.lines || []).map((l) => ({
          name: l.name,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discount: l.discount || 0,
        }));
        setOptions([
          { optionId: 'PA-1', title: 'Phương án 1 - Tiêu chuẩn', optionDiscountPct: 0, vatRate: doc.vatRate ?? 8, lines: baseLines.length ? baseLines : [{ name: doc.description || 'Gói dịch vụ', quantity: 1, unitPrice: Math.max(0, doc.amount - (doc.vatAmount || 0)), discount: 0 }] },
          { optionId: 'PA-2', title: 'Phương án 2 - Ưu đãi thanh toán sớm', optionDiscountPct: 5, vatRate: doc.vatRate ?? 8, lines: baseLines.length ? baseLines : [{ name: doc.description || 'Gói dịch vụ', quantity: 1, unitPrice: Math.max(0, doc.amount - (doc.vatAmount || 0)), discount: 0 }] },
        ]);
      }
    }).catch(() => {
      setOptions([]);
    });
  }, [doc?.key]);

  const handleSave = async () => {
    if (!doc?.key) return;
    setSaving(true);
    try {
      const { data } = await generalLedgerApi.saveQuoteOptions(doc.key, options);
      setOptions(data.options || []);
      setSummary(data.summary || []);
      message.success('Đã lưu các phương án báo giá và tính lại tổng cộng chính xác.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được phương án báo giá.');
    } finally {
      setSaving(false);
    }
  };

  const openHandoverOrWarranty = (kind: 'handover' | 'warranty') => {
    if (!doc) return;
    const rows = (doc.lines && doc.lines.length > 0 ? doc.lines : [{ name: doc.description || 'Hàng hóa, dịch vụ', unit: 'Gói', quantity: 1, unitPrice: doc.amount, amount: doc.amount }]).map((l: any, idx: number) => ({
      cells: kind === 'handover'
        ? [idx + 1, l.name, l.unit || 'Cái', l.quantity, 'Nguyên vẹn, đủ số lượng']
        : [idx + 1, l.name, l.quantity, '12 tháng từ ngày bàn giao', 'Theo tiêu chuẩn nhà sản xuất'],
    }));
    setPrintDoc({
      documentTitle: kind === 'handover' ? 'BIÊN BẢN BÀN GIAO HÀNG HÓA VÀ NGHIỆM THU' : 'PHIẾU BẢO HÀNH SẢN PHẨM VÀ DỊCH VỤ',
      subtitle: `Căn cứ chứng từ bán hàng số ${doc.code}`,
      voucherCode: `${kind === 'handover' ? 'BBBG' : 'PBH'}-${doc.code}`,
      voucherDate: todayIso(),
      metaFields: [
        { label: 'Khách hàng', value: doc.partnerName || '' },
        { label: 'Mã số thuế', value: doc.taxCode || '-' },
        { label: 'Ngày chứng từ', value: doc.documentDate || todayIso() },
        { label: 'Tổng giá trị', value: fmtVnd(doc.amount) },
      ],
      columns: kind === 'handover'
        ? ['STT', 'Tên hàng hóa, dịch vụ', 'ĐVT', 'Số lượng', 'Tình trạng bàn giao']
        : ['STT', 'Tên hàng hóa, dịch vụ', 'Số lượng', 'Thời hạn bảo hành', 'Điều kiện bảo hành'],
      rows,
      totalSummary: kind === 'handover'
        ? 'Hai bên xác nhận đã giao và nhận đủ hàng hóa, dịch vụ đúng quy cách và chất lượng.'
        : 'Xuất trình phiếu bảo hành hoặc mã chứng từ khi yêu cầu hỗ trợ kỹ thuật.',
    });
  };

  return (
    <>
      <Modal
        title={doc ? `Phương án báo giá, Bàn giao và Bảo hành - ${doc.code}` : 'Phương án báo giá'}
        open={Boolean(doc)}
        onCancel={onClose}
        footer={null}
        width={940}
        style={{ top: 40, maxWidth: '96vw' }}
      >
        {doc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                Khách hàng: {doc.partnerName} - So sánh nhiều phương án chiết khấu và in nhanh Biên bản bàn giao hoặc Phiếu bảo hành.
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button icon={<FileDoneOutlined />} onClick={() => openHandoverOrWarranty('handover')}>In Biên bản bàn giao</Button>
                <Button icon={<SafetyCertificateOutlined />} onClick={() => openHandoverOrWarranty('warranty')}>In Phiếu bảo hành</Button>
                <Button
                  icon={<PlusOutlined />}
                  onClick={() => setOptions((prev) => [...prev, {
                    optionId: `PA-${prev.length + 1}`,
                    title: `Phương án ${prev.length + 1}`,
                    optionDiscountPct: 0,
                    vatRate: doc.vatRate ?? 8,
                    lines: prev[0]?.lines || [{ name: doc.description || 'Hàng hóa', quantity: 1, unitPrice: 0, discount: 0 }],
                  }])}
                >
                  Thêm phương án
                </Button>
                <Button type="primary" loading={saving} onClick={() => void handleSave()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                  Lưu và tính phương án
                </Button>
              </div>
            </div>

            {options.map((opt, idx) => {
              const s = summary.find((x) => x.optionId === opt.optionId);
              return (
                <div key={opt.optionId || idx} style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: idx > 0 ? 10 : 0 }}>
                  <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{opt.title}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 40px', gap: 10, alignItems: 'end' }}>
                    <div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tên phương án</div>
                      <Input
                        value={opt.title}
                        onChange={(e) => setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, title: e.target.value } : o)))}
                      />
                    </div>
                    <div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Chiết khấu phương án (%)</div>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={opt.optionDiscountPct}
                        onChange={(e) => setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, optionDiscountPct: Number(e.target.value) || 0 } : o)))}
                      />
                    </div>
                    <div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Thuế suất GTGT (%)</div>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={opt.vatRate}
                        onChange={(e) => setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, vatRate: Number(e.target.value) || 0 } : o)))}
                      />
                    </div>
                    <Button
                      className="ant-btn-square-icon"
                      icon={<DeleteOutlined />}
                      disabled={options.length <= 1}
                      onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                    />
                  </div>
                  {s && (
                    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>
                      <span>Tiền hàng: {fmtVnd(s.subTotalVnd)}</span>
                      <span>Chiết khấu: -{fmtVnd(s.optionDiscountVnd)}</span>
                      <span>Thuế GTGT: {fmtVnd(s.vatAmountVnd)}</span>
                      <span style={{ color: '#009688' }}>Tổng thanh toán: {fmtVnd(s.grandTotalVnd)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Modal>

      <PrintPreviewModal open={Boolean(printDoc)} onClose={() => setPrintDoc(null)} document={printDoc} />
    </>
  );
};

// =========================================================================
// 3. PURCHASING: GRNI Variance & Landed Cost Allocation (1562 / 632 BigInt)
// =========================================================================
export const GrniLandedCostModal: React.FC<{ open: boolean; onClose: () => void; onPosted?: () => void }> = ({ open, onClose, onPosted }) => {
  const [totalExtraCost, setTotalExtraCost] = useState('0');
  const [method, setMethod] = useState<'value' | 'quantity' | 'manual'>('value');
  const [creditAccount, setCreditAccount] = useState('331');
  const [entryDate, setEntryDate] = useState(() => todayIso());
  const [description, setDescription] = useState('Phân bổ chi phí vận chuyển, bốc xếp và chênh lệch giá hàng về chưa có hóa đơn');
  const [items, setItems] = useState<Array<{ id: string; sku: string; name: string; quantity: string; soldQuantity: string; unitValue: string; manualCost: string }>>([
    { id: 'row-1', sku: '', name: '', quantity: '10', soldQuantity: '0', unitValue: '100000', manualCost: '0' },
  ]);
  const [preview, setPreview] = useState<any | null>(null);
  const [working, setWorking] = useState(false);

  const runAllocate = async (postToLedger: boolean) => {
    const costNum = Math.round(Number(totalExtraCost || 0));
    if (!Number.isFinite(costNum) || costNum === 0) {
      message.warning('Nhập tổng chi phí mua hàng hoặc số chênh lệch giá khác 0.');
      return;
    }
    setWorking(true);
    try {
      const { data } = await generalLedgerApi.allocatePurchaseLandedCost({
        totalExtraCost: costNum,
        method,
        postToLedger,
        entryDate,
        creditAccount,
        description,
        items: items.map((it) => ({
          sku: it.sku,
          name: it.name || 'Mặt hàng nhập kho',
          quantity: Number(it.quantity || 0),
          soldQuantity: Number(it.soldQuantity || 0),
          unitValue: Number(it.unitValue || 0),
          manualCost: Number(it.manualCost || 0),
        })),
      });
      setPreview(data.allocation);
      if (postToLedger && data.postedEntry) {
        message.success(`Đã hạch toán phân bổ vào Sổ Cái (${data.postedEntry.voucherCode}): TK 1562 ${fmtVnd(data.allocation.inventory156Total)}, TK 632 ${fmtVnd(data.allocation.cogs632Total)}.`);
        onPosted?.();
        onClose();
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể phân bổ chi phí mua hàng.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal title="Phân bổ chi phí mua hàng và Hàng về chưa có hóa đơn (TK 1562 và TK 632)" open={open} onCancel={onClose} footer={null} width={1040} style={{ top: 40, maxWidth: '96vw' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
        <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
          Phân bổ chi phí vận chuyển, hải quan, bốc xếp hoặc chênh lệch giá khi hóa đơn về sau nhập kho theo tỷ lệ hàng còn tồn (TK 1562) và hàng đã bán (TK 632) bằng số nguyên lớn chính xác từng đồng.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tổng chi phí hoặc chênh lệch (VND)</div>
            <Input type="number" value={totalExtraCost} onChange={(e) => setTotalExtraCost(e.target.value)} placeholder="VD: 1500000" />
          </div>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tiêu thức phân bổ</div>
            <Select
              value={method}
              onChange={(v: any) => setMethod(v)}
              options={[
                { value: 'value', label: 'Theo giá trị hàng nhập' },
                { value: 'quantity', label: 'Theo số lượng hàng nhập' },
                { value: 'manual', label: 'Nhập tay từng mặt hàng' },
              ]}
              style={{ width: '100%' }}
            />
          </div>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>TK Có đối ứng</div>
            <Select
              value={creditAccount}
              onChange={(v: any) => setCreditAccount(String(v))}
              options={[
                { value: '331', label: '331 - Phải trả người bán' },
                { value: '1121', label: '1121 - Tiền gửi ngân hàng' },
                { value: '1111', label: '1111 - Tiền mặt' },
              ]}
              style={{ width: '100%' }}
            />
          </div>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Ngày hạch toán</div>
            <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
          </div>
        </div>

        <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Diễn giải bút toán phân bổ..." />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '110px 1.6fr 95px 95px 125px 125px 36px', gap: 6, fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            <span>Mã hàng</span><span>Tên mặt hàng</span><span>SL nhập</span><span>SL đã bán</span><span>Đơn giá nhập</span><span>Nhập tay (VND)</span><span />
          </div>
          {items.map((it, idx) => (
            <div key={it.id} style={{ display: 'grid', gridTemplateColumns: '110px 1.6fr 95px 95px 125px 125px 36px', gap: 6, alignItems: 'center' }}>
              <Input value={it.sku} placeholder="SKU" onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, sku: e.target.value } : r)))} />
              <Input value={it.name} placeholder="Tên hàng hóa" onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))} />
              <Input type="number" min={0} value={it.quantity} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))} />
              <Input type="number" min={0} value={it.soldQuantity} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, soldQuantity: e.target.value } : r)))} />
              <Input type="number" min={0} value={it.unitValue} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, unitValue: e.target.value } : r)))} />
              <Input type="number" disabled={method !== 'manual'} value={it.manualCost} onChange={(e) => setItems((p) => p.map((r, i) => (i === idx ? { ...r, manualCost: e.target.value } : r)))} />
              <Button className="ant-btn-square-icon" icon={<DeleteOutlined />} disabled={items.length <= 1} onClick={() => setItems((p) => p.filter((_, i) => i !== idx))} />
            </div>
          ))}
          <div>
            <Button icon={<PlusOutlined />} onClick={() => setItems((p) => [...p, { id: crypto.randomUUID(), sku: '', name: '', quantity: '1', soldQuantity: '0', unitValue: '0', manualCost: '0' }])}>
              Thêm mặt hàng
            </Button>
          </div>
        </div>

        {preview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Alert
              type="info"
              showIcon
              message={`Kết quả phân bổ: Ghi tăng tồn kho TK 1562: ${fmtVnd(preview.inventory156Total)} - Ghi giá vốn hàng đã bán TK 632: ${fmtVnd(preview.cogs632Total)} - Tổng khớp: ${fmtVnd(preview.totalExtraCost)}`}
            />
            <KTable
              rowKey="name"
              dataSource={preview.lines || []}
              pagination={false}
              disableCache
              columns={[
                { title: 'Mặt hàng', dataIndex: 'name', key: 'name' },
                { title: 'SL tồn / Đã bán', key: 'qty', render: (_: any, r: any) => `${r.remainingQuantity} tồn - ${r.soldQuantity} đã bán` },
                { title: 'Tổng phân bổ', dataIndex: 'allocatedCost', key: 'allocatedCost', render: (v: number) => fmtVnd(v) },
                { title: 'Vào TK 1562 (Tồn kho)', dataIndex: 'toInventory156', key: 'toInventory156', render: (v: number) => fmtVnd(v) },
                { title: 'Vào TK 632 (Giá vốn)', dataIndex: 'toCogs632', key: 'toCogs632', render: (v: number) => fmtVnd(v) },
              ]}
            />
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button onClick={onClose}>Đóng</Button>
          <Button icon={<CalculatorOutlined />} loading={working} onClick={() => void runAllocate(false)}>
            Tính thử phân bổ
          </Button>
          <Button type="primary" icon={<CheckCircleOutlined />} loading={working} onClick={() => void runAllocate(true)} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
            Hạch toán vào Sổ Cái
          </Button>
        </div>
      </div>
    </Modal>
  );
};

// =========================================================================
// 4. GENERAL LEDGER: 1-Workbook Excel Migration Bundle + Batch Rollback
// =========================================================================
export const ExcelMigrationBundleCard: React.FC<{ onCommitted?: () => void }> = ({ onCommitted }) => {
  const [batches, setBatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [bundlePayload, setBundlePayload] = useState<any | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [entryDate, setEntryDate] = useState(() => `${new Date().getFullYear()}-01-01`);
  const [working, setWorking] = useState(false);

  const loadHistory = async () => {
    setLoading(true);
    try {
      const { data } = await generalLedgerApi.listMigrationBatches();
      setBatches(data.batches || []);
    } catch {
      setBatches([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const downloadTemplate = () => {
    const blob = generateMultiSheetXlsxBlob([
      {
        name: 'SoDuDauKy',
        rows: [
          ['account', 'debit', 'credit'],
          ['1121', 100000000, 0],
          ['4111', 0, 100000000],
        ],
      },
      {
        name: 'DanhMuc',
        rows: [
          ['catalogType', 'code', 'name', 'unit', 'unitPrice'],
          ['inventory', 'HH-001', 'Hàng hóa mẫu chuyển đổi', 'Cái', 150000],
        ],
      },
      {
        name: 'TSCD',
        rows: [
          ['code', 'name', 'originalCost', 'usefulLifeMonths'],
          ['TS-001', 'Máy chủ vận hành', 35000000, 36],
        ],
      },
      {
        name: 'ChiPhiTraTruoc',
        rows: [
          ['code', 'name', 'totalAmount', 'allocationMonths'],
          ['CPTT-001', 'Chữ ký số và tên miền', 3600000, 12],
        ],
      },
    ]);
    downloadFile('Mau_chuyen_doi_du_lieu_KIYOVN.xlsx', blob);
  };

  const handleUploadWorkbook = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = read(buf, { type: 'array' });
      const readSheet = (candidates: string[]) => {
        const name = wb.SheetNames.find((s) => candidates.some((c) => s.toLowerCase().includes(c.toLowerCase())));
        return name ? utils.sheet_to_json<Record<string, any>>(wb.Sheets[name], { defval: '' }) : [];
      };
      const payload = {
        fileName: file.name,
        entryDate,
        openingBalances: readSheet(['SoDuDauKy', 'SoDu', 'Opening']),
        catalogs: readSheet(['DanhMuc', 'Catalog']),
        fixedAssets: readSheet(['TSCD', 'FixedAsset']),
        prepaidExpenses: readSheet(['ChiPhiTraTruoc', 'Prepaid']),
      };
      setBundlePayload(payload);
      setWorking(true);
      const { data } = await generalLedgerApi.previewMigrationBundle(payload);
      setPreview(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'Không đọc được tệp Excel chuyển đổi.');
    } finally {
      setWorking(false);
    }
  };

  const handleCommit = async () => {
    if (!bundlePayload) return;
    setWorking(true);
    try {
      const { data } = await generalLedgerApi.commitMigrationBundle({ ...bundlePayload, entryDate });
      message.success(`Đã nhập thành công đợt ${data.batchId} (${data.insertedCount} bản ghi). Có thể Hoàn tác 1 chạm nếu cần.`);
      setBundlePayload(null);
      setPreview(null);
      await loadHistory();
      onCommitted?.();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể nhập gói dữ liệu.');
    } finally {
      setWorking(false);
    }
  };

  const handleRollback = (batchId: string) => {
    Modal.confirm({
      title: `Hoàn tác toàn bộ đợt nhập ${batchId}?`,
      content: 'Hệ thống sẽ xóa sạch mọi danh mục, số dư đầu kỳ, TSCĐ và chi phí trả trước đã được tạo trong đợt nhập này khỏi sổ.',
      okText: 'Hoàn tác ngay',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          const { data } = await generalLedgerApi.rollbackMigrationBundle(batchId, 'Hoàn tác gói chuyển đổi dữ liệu');
          message.success(`Đã hoàn tác đợt ${batchId} (${data.removedCount} bản ghi đã gỡ bỏ).`);
          await loadHistory();
          onCommitted?.();
        } catch (err: any) {
          message.error(err?.response?.data?.message || 'Không thể hoàn tác đợt nhập.');
        }
      },
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Chuyển đổi dữ liệu trọn gói từ 1 tệp Excel và Hoàn tác đợt nhập</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            Nhập đồng thời Danh mục, Số dư đầu kỳ, Tài sản cố định và Chi phí trả trước từ 1 tệp Excel nhiều sheet, kiểm tra cân đối Nợ = Có trước khi ghi và cho phép Hoàn tác toàn bộ đợt nhập.
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} style={{ width: 155 }} />
            <Button icon={<DownloadOutlined />} onClick={downloadTemplate}>Tải tệp Excel mẫu 4 sheet</Button>
            <label style={{ display: 'inline-block' }}>
              <input type="file" accept=".xlsx,.xls" style={{ display: 'none' }} onChange={(e) => void handleUploadWorkbook(e)} />
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 32,
                padding: '0 14px',
                borderRadius: 6,
                background: '#009688',
                color: '#FFFFFF',
                fontSize: 14,
                cursor: 'pointer',
              }}>
                <UploadOutlined /> Chọn tệp Excel chuyển đổi
              </span>
            </label>
          </div>
        </div>

        {preview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Alert
              type={preview.valid ? 'success' : 'error'}
              showIcon
              message={preview.valid
                ? `Tệp ${bundlePayload?.fileName} hợp lệ - ${preview.counts.openingBalanceLines} dòng số dư (Nợ ${fmtVnd(preview.openingTotals.debitVnd)} = Có ${fmtVnd(preview.openingTotals.creditVnd)}), ${preview.counts.catalogs} danh mục, ${preview.counts.fixedAssets} TSCĐ, ${preview.counts.prepaidExpenses} CPTT.`
                : `Phát hiện ${preview.errors.length} lỗi cần sửa trước khi nhập: ${preview.errors[0]}`}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => { setBundlePayload(null); setPreview(null); }}>Hủy bản xem trước</Button>
              <Button type="primary" loading={working} disabled={!preview.valid} onClick={() => void handleCommit()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                Xác nhận nhập toàn bộ gói dữ liệu
              </Button>
            </div>
          </div>
        )}

        <div className="transparent-table-card">
        <KTable
          rowKey="batchId"
          loading={loading}
          dataSource={batches}
          pagination={{ pageSize: 5 }}
          disableCache
          locale={{ emptyText: 'Chưa có đợt chuyển đổi dữ liệu Excel nào.' }}
          columns={[
            { title: 'Mã đợt nhập', dataIndex: 'batchId', key: 'batchId', width: 140, render: (v: string) => <Tag color="processing">{v}</Tag> },
            { title: 'Tên tệp Excel', dataIndex: 'fileName', key: 'fileName' },
            { title: 'Ngày mở sổ', dataIndex: 'entryDate', key: 'entryDate', width: 120 },
            { title: 'Số bản ghi', dataIndex: 'insertedCount', key: 'insertedCount', width: 105 },
            { title: 'Người nhập', dataIndex: 'createdBy', key: 'createdBy', width: 140 },
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              key: 'status',
              width: 130,
              render: (st: string) => <Tag color={st === 'rolled_back' ? 'default' : 'success'}>{st === 'rolled_back' ? 'Đã hoàn tác' : 'Đang hiệu lực'}</Tag>,
            },
            {
              title: 'Thao tác',
              key: 'actions',
              width: 140,
              render: (_: any, row: any) => row.status === 'rolled_back' ? '-' : (
                <Button icon={<RollbackOutlined />} onClick={() => handleRollback(row.batchId)}>
                  Hoàn tác đợt
                </Button>
              ),
            },
          ]}
        />
        </div>
      </div>
    </div>
  );
};
