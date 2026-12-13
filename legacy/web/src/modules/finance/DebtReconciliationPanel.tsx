import React, { useMemo, useState } from 'react';
import { DownloadOutlined, EyeOutlined, FilePdfOutlined, SearchOutlined } from '@ant-design/icons';
import { Button, Checkbox, Input, Modal, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import type { FinanceDocument } from '../../api/endpoints';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';
import { computePartnerDebtAging, type PartnerDebtAgingRow } from './financialStatementsRules.mts';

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

/**
 * Màn hình Đối chiếu công nợ và Phân tích tuổi nợ chi tiết từng Khách hàng (TK 131) hoặc Nhà cung cấp (TK 331),
 * hỗ trợ đối chiếu từng chứng từ và xuất Biên bản đối chiếu công nợ PDF / Excel.
 */
export const DebtReconciliationPanel: React.FC<{
  side: 'receivable' | 'payable';
  documents: FinanceDocument[];
  loading?: boolean;
}> = ({ side, documents, loading = false }) => {
  const [asOfDate, setAsOfDate] = useState(vietnamToday);
  const [searchText, setSearchText] = useState('');
  const [onlyOpenDebt, setOnlyOpenDebt] = useState(true);
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [detailRow, setDetailRow] = useState<PartnerDebtAgingRow | null>(null);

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
      'Dai dien KIYOVN (Ke toan truong / Giam doc)                    Dai dien doi tac (Ky, ghi ro ho ten, dong dau)',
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: '#64748B' }}>Tổng công nợ cuối kỳ ({accountLabel})</div>
          <div style={{ fontSize: 20, color: '#0F172A', marginTop: 4 }}>{formatMoney(report.totals.totalRemaining)}</div>
          <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>{report.totals.partnerCount} {partnerTitle.toLowerCase()} còn công nợ</div>
        </div>
        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: '#64748B' }}>Nợ trong hạn</div>
          <div style={{ fontSize: 20, color: '#16A34A', marginTop: 4 }}>{formatMoney(report.totals.notDue)}</div>
        </div>
        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: '#64748B' }}>Tổng nợ quá hạn</div>
          <div style={{ fontSize: 20, color: report.totals.totalOverdue > 0 ? '#DC2626' : '#16A34A', marginTop: 4 }}>
            {formatMoney(report.totals.totalOverdue)}
          </div>
          <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>{report.totals.overduePartnerCount} đối tác có nợ quá hạn</div>
        </div>
        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12, color: '#64748B' }}>Nợ quá hạn trên 60 ngày</div>
          <div style={{ fontSize: 20, color: (report.totals.overdue61_90 + report.totals.overdueOver90) > 0 ? '#DC2626' : '#64748B', marginTop: 4 }}>
            {formatMoney(report.totals.overdue61_90 + report.totals.overdueOver90)}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12.5, color: '#64748B' }}>Tính tuổi nợ đến ngày:</span>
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
        <Button icon={<DownloadOutlined />} onClick={exportAgingExcel}>Xuất tuổi nợ Excel</Button>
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
                  <div style={{ color: '#0F172A' }}>{row.partnerName}</div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>
                    {row.taxCode ? `MST: ${row.taxCode} · ` : ''}{row.documentCount} chứng từ
                  </div>
                </div>
              ),
            },
            { title: 'Còn lại', dataIndex: 'totalRemaining', key: 'totalRemaining', width: 135, render: (v: number) => <span style={{ color: '#0F172A' }}>{formatMoney(v)}</span> },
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
        title={`Chi tiết đối chiếu công nợ · ${detailRow?.partnerName || ''}`}
        open={Boolean(detailRow)}
        onCancel={() => setDetailRow(null)}
        footer={null}
        width={920}
      >
        {detailRow && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: 13, color: '#475569' }}>
                {detailRow.taxCode ? `MST: ${detailRow.taxCode} · ` : ''}Ngày chốt: {asOfDate} · Tổng phát sinh {formatMoney(detailRow.totalAmount)} · Đã thanh toán {formatMoney(detailRow.totalPaid)} · Còn lại <span style={{ color: '#0F172A' }}>{formatMoney(detailRow.totalRemaining)}</span>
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
    </div>
  );
};
