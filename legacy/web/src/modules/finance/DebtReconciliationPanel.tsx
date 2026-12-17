import React, { useEffect, useMemo, useState } from 'react';
import { EyeOutlined, FilePdfOutlined, SearchOutlined, SwapOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, DatePicker, Input, Modal, Segmented, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { debtOffsetApi, generalLedgerApi, type FinanceDocument } from '../../api/endpoints';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';
import { computePartnerDebtAging, type PartnerDebtAgingRow } from './financialStatementsRules.mts';
import { DeferredRevenueAndClearingPanel } from './DeferredRevenueAndClearingPanel';
import { PartnerNameField } from './FinanceMasterSelects';
import { BadDebtAndEscrowPanel } from './AccountingDepthPanels';

const formatMoney = (value: number) => `${Math.round(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const vietnamToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const BUCKET_LABEL: Record<string, { label: string; color: string }> = {
  not_due: { label: 'Trong hạn', color: 'success' },
  '1_30': { label: 'Quá hạn 1-30 ngày', color: 'warning' },
  '31_60': { label: 'Quá hạn 31-60 ngày', color: 'warning' },
  '61_90': { label: 'Quá hạn 61-90 ngày', color: 'error' },
  over_90: { label: 'Quá hạn trên 90 ngày', color: 'error' },
};

export interface DebtOffsetModalProps {
  open: boolean;
  onCancel: () => void;
  initialPartnerName?: string;
  initialDate?: string;
  initialAmount?: number;
  initialNote?: string;
  onCreated?: (offset: Record<string, any>) => void;
}

/**
 * Dialog lập chứng từ Bù trừ công nợ (131 / 1388 với TK 331) dùng chung giữa màn Đối chiếu công nợ và Cảnh báo nhanh.
 */
export const DebtOffsetModal: React.FC<DebtOffsetModalProps> = ({
  open,
  onCancel,
  initialPartnerName = '',
  initialDate,
  initialAmount = 0,
  initialNote = '',
  onCreated,
}) => {
  const [offsetLoading, setOffsetLoading] = useState(false);
  const [offsetSubmitting, setOffsetSubmitting] = useState(false);
  const [offsetCandidates, setOffsetCandidates] = useState<any[]>([]);
  const [offsetHistory, setOffsetHistory] = useState<any[]>([]);
  const [selectedPartnerKey, setSelectedPartnerKey] = useState('');
  const [offsetDate, setOffsetDate] = useState(() => initialDate || vietnamToday());
  const [offsetAmount, setOffsetAmount] = useState<number>(initialAmount || 0);
  const [offsetNote, setOffsetNote] = useState(initialNote || '');
  const [offsetMode, setOffsetMode] = useState<'ar_ap' | 'warranty_ap'>('ar_ap');
  const [warrantyPartnerName, setWarrantyPartnerName] = useState(initialPartnerName || '');
  const [warrantyAmount, setWarrantyAmount] = useState<number>(initialAmount || 0);
  const [warrantyNote, setWarrantyNote] = useState(initialNote || '');

  const loadOffsetData = async () => {
    setOffsetLoading(true);
    try {
      const { data } = await debtOffsetApi.listCandidates();
      const cands = Array.isArray(data?.candidates) ? data.candidates : [];
      setOffsetCandidates(cands);
      setOffsetHistory(Array.isArray(data?.history) ? data.history : []);
      if (cands.length > 0) {
        const lowerTarget = String(initialPartnerName || '').trim().toLowerCase();
        const preferred = lowerTarget
          ? cands.find((c) => String(c.partnerName || '').toLowerCase().includes(lowerTarget))
          : null;
        const pick = preferred || cands[0];
        setSelectedPartnerKey(pick.partnerKey);
        setOffsetAmount(initialAmount > 0 ? Math.min(initialAmount, Number(pick.maxOffsetAmount || initialAmount)) : Number(pick.maxOffsetAmount || 0));
      } else {
        setSelectedPartnerKey('');
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được dữ liệu bù trừ công nợ.');
    } finally {
      setOffsetLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setOffsetDate(initialDate || vietnamToday());
    setOffsetNote(initialNote || '');
    setWarrantyPartnerName(initialPartnerName || '');
    setWarrantyAmount(initialAmount || 0);
    setWarrantyNote(initialNote || '');
    void loadOffsetData();
  }, [open, initialPartnerName, initialDate, initialAmount, initialNote]);

  const selectedOffsetCandidate = useMemo(
    () => offsetCandidates.find((c) => c.partnerKey === selectedPartnerKey) || null,
    [offsetCandidates, selectedPartnerKey],
  );

  const handleSubmitOffset = async () => {
    if (!selectedOffsetCandidate || offsetSubmitting) return;
    if (offsetAmount <= 0 || offsetAmount > selectedOffsetCandidate.maxOffsetAmount) {
      message.error(`Số tiền bù trừ phải từ 1 ₫ đến ${formatMoney(selectedOffsetCandidate.maxOffsetAmount)}.`);
      return;
    }
    setOffsetSubmitting(true);
    try {
      const { data } = await debtOffsetApi.createOffset({
        partnerKey: selectedOffsetCandidate.partnerKey,
        offsetDate,
        amount: offsetAmount,
        note: offsetNote.trim(),
      });
      message.success(`Đã lập chứng từ bù trừ công nợ ${data?.offset?.voucherCode || ''} (${formatMoney(offsetAmount)}, Nợ 331 / Có 131).`);
      setOffsetNote('');
      await loadOffsetData();
      if (data?.offset) onCreated?.(data.offset);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thực hiện được bù trừ công nợ.');
    } finally {
      setOffsetSubmitting(false);
    }
  };

  const handleSubmitWarrantyOffset = async () => {
    if (offsetSubmitting) return;
    if (!warrantyPartnerName.trim() || warrantyAmount <= 0) {
      message.error('Vui lòng nhập tên hãng hoặc nhà cung cấp và số tiền bù trừ hợp lệ.');
      return;
    }
    setOffsetSubmitting(true);
    try {
      const { data } = await generalLedgerApi.createWarrantyApOffset({
        partnerName: warrantyPartnerName.trim(),
        offsetDate,
        amount: warrantyAmount,
        note: warrantyNote.trim() || undefined,
      });
      message.success(`Đã ghi bút toán cấn trừ đối tác ${data?.record?.voucherCode || ''} (${formatMoney(warrantyAmount)}, Nợ 331 / Có 1388).`);
      setWarrantyPartnerName('');
      setWarrantyAmount(0);
      setWarrantyNote('');
      if (data?.record) onCreated?.(data.record);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không ghi được bút toán bù trừ 1388 và 331.');
    } finally {
      setOffsetSubmitting(false);
    }
  };

  return (
    <Modal
      title="Bù trừ công nợ (131 hoặc 1388 với TK 331)"
      open={open}
      onCancel={() => !offsetSubmitting && onCancel()}
      footer={null}
      width={880}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
        <Segmented
          value={offsetMode}
          onChange={(val: any) => setOffsetMode(val)}
          options={[
            { value: 'ar_ap', label: 'Phải thu (131) và Phải trả (331)' },
            { value: 'warranty_ap', label: 'Phải thu khác (1388) và Phải trả (331)' },
          ]}
        />

        {offsetMode === 'warranty_ap' ? (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 14 }}>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Đối tác hoặc Nhà cung cấp</div>
                <PartnerNameField
                  type="supplier"
                  allowWalkIn
                  value={warrantyPartnerName}
                  placeholder="Chọn đối tác hoặc nhà cung cấp"
                  onChange={(name) => setWarrantyPartnerName(name)}
                />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày cấn trừ</div>
                <DatePicker value={offsetDate} onChange={(val: string) => setOffsetDate(val || vietnamToday())} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền cấn trừ (VND)</div>
                <Input
                  type="number"
                  min={0}
                  value={warrantyAmount}
                  onChange={(e: any) => setWarrantyAmount(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Diễn giải chứng từ cấn trừ</div>
              <Input
                value={warrantyNote}
                placeholder="Biên bản xác nhận cấn trừ công nợ hai bên"
                onChange={(e: any) => setWarrantyNote(e.target.value)}
              />
            </div>
            <div style={{ fontSize: 13, color: '#009688' }}>
              Bút toán ghi Sổ Cái: Nợ TK 331 / Có TK 1388 = {formatMoney(warrantyAmount)}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button disabled={offsetSubmitting} onClick={onCancel}>Đóng</Button>
              <Button
                type="primary"
                icon={<SwapOutlined />}
                loading={offsetSubmitting}
                disabled={!warrantyPartnerName.trim() || warrantyAmount <= 0}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void handleSubmitWarrantyOffset()}
              >
                Ghi bút toán cấn trừ 1388 và 331
              </Button>
            </div>
          </>
        ) : (
          <>
            {offsetCandidates.length === 0 && !offsetLoading ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', padding: '8px 0' }}>
                Hiện chưa có đối tác nào phát sinh đồng thời công nợ Phải thu (131) và Phải trả (331) để bù trừ. Bạn có thể chuyển sang tab Phải thu khác (1388) và Phải trả (331) hoặc lập đủ đơn bán và đơn mua có công nợ trước.
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 14 }}>
                  <div>
                    <div style={{ fontSize: 13, marginBottom: 4 }}>Đối tác bù trừ</div>
                    <Select
                      value={selectedPartnerKey || undefined}
                      placeholder="Chọn đối tác"
                      style={{ width: '100%' }}
                      onChange={(val: string) => {
                        setSelectedPartnerKey(val);
                        const hit = offsetCandidates.find((c) => c.partnerKey === val);
                        if (hit) setOffsetAmount(Number(hit.maxOffsetAmount || 0));
                      }}
                      options={offsetCandidates.map((c) => ({
                        value: c.partnerKey,
                        label: `${c.partnerName}${c.taxCode ? ` (${c.taxCode})` : ''} - Tối đa ${formatMoney(c.maxOffsetAmount)}`,
                      }))}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày bù trừ</div>
                    <DatePicker value={offsetDate} onChange={(val: string) => setOffsetDate(val || vietnamToday())} />
                  </div>
                  <div>
                    <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền bù trừ (VND)</div>
                    <Input
                      type="number"
                      min={0}
                      max={selectedOffsetCandidate?.maxOffsetAmount || undefined}
                      value={offsetAmount}
                      onChange={(e: any) => setOffsetAmount(Math.max(0, Number(e.target.value) || 0))}
                    />
                  </div>
                </div>

                {selectedOffsetCandidate && (
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                    <span>Phải thu 131: {formatMoney(selectedOffsetCandidate.receivableTotal)} ({selectedOffsetCandidate.salesVouchers.length} chứng từ)</span>
                    <span>Phải trả 331: {formatMoney(selectedOffsetCandidate.payableTotal)} ({selectedOffsetCandidate.purchaseVouchers.length} chứng từ)</span>
                    <span style={{ color: '#009688' }}>Bút toán: Nợ 331 / Có 131 = {formatMoney(offsetAmount)}</span>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Diễn giải chứng từ bù trừ</div>
                  <Input value={offsetNote} onChange={(e: any) => setOffsetNote(e.target.value)} placeholder="Bù trừ công nợ theo biên bản đối chiếu hai bên" />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <Button disabled={offsetSubmitting} onClick={onCancel}>Đóng</Button>
                  <Button
                    type="primary"
                    icon={<SwapOutlined />}
                    loading={offsetSubmitting}
                    disabled={!selectedOffsetCandidate || offsetAmount <= 0}
                    style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                    onClick={() => void handleSubmitOffset()}
                  >
                    Thực hiện bù trừ và ghi Sổ Cái
                  </Button>
                </div>
              </>
            )}

            {offsetHistory.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 13.5 }}>Lịch sử chứng từ bù trừ công nợ đã lập</div>
                <div className="transparent-table-card">
                  <KTable
                    rowKey="key"
                    pagination={{ pageSize: 5 }}
                    dataSource={offsetHistory}
                    exportFileName={`Lich_su_bu_tru_cong_no_${offsetDate}`}
                    columns={[
                      { title: 'Số chứng từ', dataIndex: 'voucherCode', key: 'voucherCode', width: 155 },
                      { title: 'Ngày', dataIndex: 'offsetDate', key: 'offsetDate', width: 110 },
                      { title: 'Đối tác', dataIndex: 'partnerName', key: 'partnerName' },
                      { title: 'Số tiền bù trừ', dataIndex: 'amount', key: 'amount', width: 150, render: (v: number) => <span style={{ color: '#009688' }}>{formatMoney(v)}</span> },
                      { title: 'Người lập', dataIndex: 'createdBy', key: 'createdBy', width: 150 },
                    ]}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};

/**
 * Màn hình Đối chiếu công nợ và Phân tích tuổi nợ chi tiết từng Khách hàng (TK 131) hoặc Nhà cung cấp (TK 331),
 * hỗ trợ đối chiếu từng chứng từ và xuất Biên bản đối chiếu công nợ PDF / Excel.
 */
export const DebtReconciliationPanel: React.FC<{
  side: 'receivable' | 'payable';
  documents: FinanceDocument[];
  loading?: boolean;
}> = ({ side, documents, loading = false }) => {
  const [debtSubTab, setDebtSubTab] = useState<'aging' | 'clearing' | 'reminder' | 'bad_debt_escrow'>('aging');
  const [asOfDate, setAsOfDate] = useState(vietnamToday);
  const [searchText, setSearchText] = useState('');
  const [onlyOpenDebt, setOnlyOpenDebt] = useState(true);
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [detailRow, setDetailRow] = useState<PartnerDebtAgingRow | null>(null);
  const [offsetModalOpen, setOffsetModalOpen] = useState(false);

  const isAr = side === 'receivable';
  const partnerTitle = isAr ? 'Khách hàng' : 'Nhà cung cấp';
  const accountLabel = isAr ? 'TK 131' : 'TK 331';

  const report = useMemo(() => computePartnerDebtAging(documents, asOfDate, side), [documents, asOfDate, side]);

  const visibleRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return report.rows.filter((row) => {
      if (onlyOpenDebt && row.totalRemaining <= 0) return false;
      if (onlyOverdue && row.totalOverdue <= 0) return false;
      if (q && !row.partnerName.toLowerCase().includes(q) && !row.taxCode.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [report.rows, searchText, onlyOpenDebt, onlyOverdue]);

  const exportAgingExcel = () => {
    if (!visibleRows.length) {
      message.warning('Không có dữ liệu công nợ để xuất Excel.');
      return;
    }
    const headers = [
      partnerTitle,
      'Mã số thuế',
      'Số chứng từ',
      'Tổng phát sinh',
      'Đã thanh toán',
      'Còn lại',
      'Trong hạn',
      'Quá hạn 1-30 ngày',
      'Quá hạn 31-60 ngày',
      'Quá hạn 61-90 ngày',
      'Quá hạn trên 90 ngày',
    ];
    const rows = visibleRows.map((r) => [
      r.partnerName,
      r.taxCode || '',
      r.documentCount,
      r.totalAmount,
      r.totalPaid,
      r.totalRemaining,
      r.notDue,
      r.overdue1_30,
      r.overdue31_60,
      r.overdue61_90,
      r.overdueOver90,
    ]);
    const blob = generateValidXlsxBlob([headers, ...rows]);
    downloadFile(`doi-chieu-cong-no-${isAr ? '131' : '331'}-${asOfDate}.xlsx`, blob);
    message.success('Đã xuất bảng phân tích tuổi nợ Excel.');
  };

  const exportReconciliationMinutePdf = (row: PartnerDebtAgingRow) => {
    const lines = [
      `Doi tuong (${partnerTitle}): ${row.partnerName}${row.taxCode ? ` - MST: ${row.taxCode}` : ''}`,
      `Tong phat sinh: ${formatMoney(row.totalAmount)}`,
      `Da thanh toan: ${formatMoney(row.totalPaid)}`,
      `So du con lai den ngay ${asOfDate}: ${formatMoney(row.totalRemaining)} (Trong han: ${formatMoney(row.notDue)}, Qua han: ${formatMoney(row.totalOverdue)})`,
      '--- CHI TIET CHUNG TU CONG NO ---',
      ...row.vouchers.map(
        (v, idx) =>
          `${idx + 1}. ${v.code} | Ngay ${v.documentDate} | Han ${v.dueDate} | Tong ${formatMoney(v.amount)} | Da tra ${formatMoney(v.paidAmount)} | Con lai ${formatMoney(v.remainingAmount)}${v.overdueDays > 0 ? ` (Qua han ${v.overdueDays} ngay)` : ''}`,
      ),
      '--- XAC NHAN HAI BEN ---',
      'Dai dien doanh nghiep (Ke toan truong / Giam doc)              Dai dien doi tac (Ky, ghi ro ho ten, dong dau)',
    ];
    const blob = generateValidPdfBlob(
      `BIEN BAN DOI CHIEU CONG NO (${accountLabel})`,
      `Ngay chot: ${asOfDate} | Doi tuong: ${row.partnerName}`,
      lines,
    );
    downloadFile(`bien-ban-doi-chieu-${isAr ? 'kh' : 'ncc'}-${asOfDate}.pdf`, blob);
    message.success(`Đã xuất Biên bản đối chiếu công nợ cho ${row.partnerName}.`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Segmented
        value={debtSubTab}
        onChange={(val: any) => setDebtSubTab(val)}
        options={[
          { value: 'aging', label: `Tuổi nợ và Đối chiếu (${accountLabel})` },
          { value: 'clearing', label: 'Đối trừ theo từng hóa đơn' },
          ...(isAr ? [{ value: 'reminder', label: 'Email nhắc nợ tự động' }] : []),
          { value: 'bad_debt_escrow', label: isAr ? 'Nợ khó đòi (TK 2293) và Ký quỹ (TK 244 / 344)' : 'Đặt cọc, Ký cược và Ký quỹ (TK 244 / 344)' },
        ]}
      />

      {debtSubTab === 'clearing' ? (
        <DeferredRevenueAndClearingPanel mode="clearing" defaultSide={side} />
      ) : debtSubTab === 'reminder' ? (
        <DeferredRevenueAndClearingPanel mode="reminder" />
      ) : debtSubTab === 'bad_debt_escrow' ? (
        <BadDebtAndEscrowPanel initialTab={isAr ? 'bad_debt' : 'escrow'} hideBadDebt={!isAr} />
      ) : (
        <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng công nợ cuối kỳ ({accountLabel})</div>
          <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(report.totals.totalRemaining)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Nợ trong hạn</div>
          <div style={{ fontSize: 20, color: '#16A34A', marginTop: 4 }}>{formatMoney(report.totals.notDue)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng nợ quá hạn</div>
          <div style={{ fontSize: 20, color: report.totals.totalOverdue > 0 ? '#DC2626' : '#16A34A', marginTop: 4 }}>
            {formatMoney(report.totals.totalOverdue)}
          </div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Nợ quá hạn trên 60 ngày</div>
          <div style={{ fontSize: 20, color: (report.totals.overdue61_90 + report.totals.overdueOver90) > 0 ? '#DC2626' : '#64748B', marginTop: 4 }}>
            {formatMoney(report.totals.overdue61_90 + report.totals.overdueOver90)}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tính tuổi nợ đến ngày:</span>
          <Input type="date" value={asOfDate} style={{ width: 165 }} onChange={(e) => setAsOfDate(e.target.value || vietnamToday())} />
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder={`Tìm ${partnerTitle.toLowerCase()}, MST...`}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 250 }}
            allowClear
          />
          <Checkbox checked={onlyOpenDebt} onChange={(e) => setOnlyOpenDebt(Boolean(e.target.checked))}>Chỉ hiện còn nợ</Checkbox>
          <Checkbox checked={onlyOverdue} onChange={(e) => setOnlyOverdue(Boolean(e.target.checked))}>Chỉ hiện quá hạn</Checkbox>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            icon={<SwapOutlined />}
            onClick={() => setOffsetModalOpen(true)}
          >
            Bù trừ công nợ 131 / 1388 và 331
          </Button>
          <ExportMenuButton
            fileName={`doi_chieu_cong_no_${isAr ? '131' : '331'}_${asOfDate}`}
            title={`Phân tích tuổi nợ ${partnerTitle} (${accountLabel}) đến ngày ${asOfDate}`}
            getMatrix={() => ({
              headers: [
                partnerTitle,
                'Mã số thuế',
                'Số chứng từ',
                'Tổng phát sinh',
                'Đã thanh toán',
                'Còn lại',
                'Trong hạn',
                'Quá hạn 1-30 ngày',
                'Quá hạn 31-60 ngày',
                'Quá hạn 61-90 ngày',
                'Quá hạn trên 90 ngày',
              ],
              rows: visibleRows.map((r) => [
                r.partnerName,
                r.taxCode || '',
                r.documentCount,
                r.totalAmount,
                r.totalPaid,
                r.totalRemaining,
                r.notDue,
                r.overdue1_30,
                r.overdue31_60,
                r.overdue61_90,
                r.overdueOver90,
              ]),
            })}
            extraActions={[
              {
                key: 'aging_xlsx_legacy',
                label: 'Xuất nhanh tuổi nợ Excel',
                onClick: exportAgingExcel,
              },
            ]}
          />
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          dataSource={visibleRows}
          rowKey="key"
          loading={loading}
          pagination={{ pageSize: 10 }}
          locale={{ emptyText: `Không có dữ liệu công nợ ${accountLabel} đến ngày ${asOfDate}.` }}
          columns={[
            {
              title: partnerTitle,
              key: 'partner',
              render: (_: unknown, row: PartnerDebtAgingRow) => (
                <div>
                  <div style={{ color: 'var(--text-primary, #0F172A)' }}>{row.partnerName}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                    {row.taxCode ? `MST: ${row.taxCode} - ` : ''}{row.documentCount} chứng từ
                  </div>
                </div>
              ),
            },
            { title: 'Còn lại', dataIndex: 'totalRemaining', key: 'totalRemaining', width: 135, render: (v: number) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{formatMoney(v)}</span> },
            { title: 'Trong hạn', dataIndex: 'notDue', key: 'notDue', width: 125, render: (v: number) => <span style={{ color: '#16A34A' }}>{formatMoney(v)}</span> },
            { title: '1-30 ngày', dataIndex: 'overdue1_30', key: 'overdue1_30', width: 115, render: (v: number) => <span style={{ color: v > 0 ? '#D97706' : '#94A3B8' }}>{formatMoney(v)}</span> },
            { title: '31-60 ngày', dataIndex: 'overdue31_60', key: 'overdue31_60', width: 115, render: (v: number) => <span style={{ color: v > 0 ? '#D97706' : '#94A3B8' }}>{formatMoney(v)}</span> },
            { title: '61-90 ngày', dataIndex: 'overdue61_90', key: 'overdue61_90', width: 115, render: (v: number) => <span style={{ color: v > 0 ? '#DC2626' : '#94A3B8' }}>{formatMoney(v)}</span> },
            { title: 'Trên 90 ngày', dataIndex: 'overdueOver90', key: 'overdueOver90', width: 120, render: (v: number) => <span style={{ color: v > 0 ? '#DC2626' : '#94A3B8' }}>{formatMoney(v)}</span> },
            {
              title: 'Thao tác',
              key: 'actions',
              width: 220,
              render: (_: unknown, row: PartnerDebtAgingRow) => (
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button icon={<EyeOutlined />} onClick={() => setDetailRow(row)}>Chi tiết</Button>
                  <Button icon={<FilePdfOutlined />} onClick={() => exportReconciliationMinutePdf(row)}>Biên bản PDF</Button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <Modal
        title={`Chi tiết đối chiếu công nợ - ${detailRow?.partnerName || ''}`}
        open={Boolean(detailRow)}
        onCancel={() => setDetailRow(null)}
        footer={null}
        width={920}
      >
        {detailRow && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                {detailRow.taxCode ? `MST: ${detailRow.taxCode} - ` : ''}Ngày chốt: {asOfDate} - Tổng phát sinh {formatMoney(detailRow.totalAmount)} - Đã thanh toán {formatMoney(detailRow.totalPaid)} - Còn lại <span style={{ color: 'var(--text-primary, #0F172A)' }}>{formatMoney(detailRow.totalRemaining)}</span>
              </div>
              <Button
                type="primary"
                icon={<FilePdfOutlined />}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => exportReconciliationMinutePdf(detailRow)}
              >
                Xuất Biên bản đối chiếu PDF
              </Button>
            </div>

            <KTable
              dataSource={detailRow.vouchers}
              rowKey="key"
              pagination={{ pageSize: 8, showSizeChanger: true }}
              disableCache
              columns={[
                { title: 'Số chứng từ', dataIndex: 'code', key: 'code', width: 130 },
                { title: 'Ngày CT', dataIndex: 'documentDate', key: 'documentDate', width: 110 },
                { title: 'Hạn TT', dataIndex: 'dueDate', key: 'dueDate', width: 110 },
                { title: 'Nội dung', dataIndex: 'description', key: 'description' },
                { title: 'Tổng tiền', dataIndex: 'amount', key: 'amount', width: 130, render: (v: number) => formatMoney(v) },
                { title: 'Đã TT', dataIndex: 'paidAmount', key: 'paidAmount', width: 125, render: (v: number) => formatMoney(v) },
                { title: 'Còn lại', dataIndex: 'remainingAmount', key: 'remainingAmount', width: 130, render: (v: number) => formatMoney(v) },
                {
                  title: 'Tuổi nợ',
                  key: 'bucket',
                  width: 155,
                  render: (_: unknown, v: any) => {
                    const meta = BUCKET_LABEL[v.bucket] || BUCKET_LABEL.not_due;
                    return (
                      <Tag color={meta.color}>
                        {v.overdueDays > 0 ? `Quá hạn ${v.overdueDays} ngày` : meta.label}
                      </Tag>
                    );
                  },
                },
              ]}
            />
          </div>
        )}
      </Modal>

      <DebtOffsetModal
        open={offsetModalOpen}
        onCancel={() => setOffsetModalOpen(false)}
      />
        </>
      )}
    </div>
  );
};
