import React, { useState } from 'react';
import { PrinterOutlined } from '@ant-design/icons';
import { Button, Input, Modal, Select, Switch, message } from '../../custom-ui';

export interface PrintableRow {
  cells: Array<string | number>;
}

export interface PrintPreviewDocument {
  documentTitle: string;
  subtitle?: string;
  companyName?: string;
  companyAddress?: string;
  taxCode?: string;
  voucherCode?: string;
  voucherDate?: string;
  metaFields?: Array<{ label: string; value: string }>;
  columns: string[];
  rows: PrintableRow[];
  totalSummary?: string;
}

interface PrintPreviewModalProps {
  open: boolean;
  onClose: () => void;
  document: PrintPreviewDocument | null;
}

const COPY_LABELS = [
  'Liên 1: Lưu tại đơn vị',
  'Liên 2: Giao khách hàng hoặc đối tác',
  'Liên 3: Lưu bộ phận kế toán nội bộ',
];

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({ open, onClose, document: doc }) => {
  const [paperSize, setPaperSize] = useState<'A4' | 'A5' | 'A4 landscape'>('A4');
  const [copies, setCopies] = useState<number>(1);
  const [showCompanyHeader, setShowCompanyHeader] = useState<boolean>(true);
  const [preparerName, setPreparerName] = useState('Người lập biểu');
  const [chiefAccountantName, setChiefAccountantName] = useState('Kế toán trưởng');
  const [directorName, setDirectorName] = useState('Giám đốc');

  const handlePrint = () => {
    if (!doc) return;
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      message.error('Trình duyệt đang chặn cửa sổ bật lên. Hãy cho phép popup để in chứng từ.');
      return;
    }

    const pagesHtml = Array.from({ length: copies }, (_, copyIdx) => {
      const copyTitle = copies > 1 ? COPY_LABELS[copyIdx] || `Liên ${copyIdx + 1}` : '';
      const metaHtml = (doc.metaFields || [])
        .map((m) => `<div><span>${escapeHtml(m.label)}:</span> ${escapeHtml(m.value)}</div>`)
        .join('');
      const headerRow = doc.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('');
      const bodyRows = doc.rows
        .map((r) => `<tr>${r.cells.map((cell) => `<td>${escapeHtml(String(cell ?? ''))}</td>`).join('')}</tr>`)
        .join('');
      return `
        <section class="print-page">
          ${showCompanyHeader ? `
            <div class="company-header">
              <div>
                <div class="company-name">${escapeHtml(doc.companyName || 'CÔNG TY CỔ PHẦN KIYOVN')}</div>
                ${doc.companyAddress ? `<div class="muted">${escapeHtml(doc.companyAddress)}</div>` : ''}
                ${doc.taxCode ? `<div class="muted">MST: ${escapeHtml(doc.taxCode)}</div>` : ''}
              </div>
              <div class="right-meta">
                ${doc.voucherCode ? `<div>Số: ${escapeHtml(doc.voucherCode)}</div>` : ''}
                ${doc.voucherDate ? `<div>Ngày: ${escapeHtml(doc.voucherDate)}</div>` : ''}
                ${copyTitle ? `<div class="copy-badge">${escapeHtml(copyTitle)}</div>` : ''}
              </div>
            </div>
          ` : ''}
          <h1 class="doc-title">${escapeHtml(doc.documentTitle)}</h1>
          ${doc.subtitle ? `<div class="doc-subtitle">${escapeHtml(doc.subtitle)}</div>` : ''}
          ${metaHtml ? `<div class="meta-grid">${metaHtml}</div>` : ''}
          <table>
            <thead><tr>${headerRow}</tr></thead>
            <tbody>${bodyRows}</tbody>
          </table>
          ${doc.totalSummary ? `<div class="summary">${escapeHtml(doc.totalSummary)}</div>` : ''}
          <div class="signers">
            <div><div class="signer-title">${escapeHtml(preparerName)}</div><div class="muted">(Ký, họ tên)</div></div>
            <div><div class="signer-title">${escapeHtml(chiefAccountantName)}</div><div class="muted">(Ký, họ tên)</div></div>
            <div><div class="signer-title">${escapeHtml(directorName)}</div><div class="muted">(Ký, họ tên, đóng dấu)</div></div>
          </div>
        </section>
      `;
    }).join('');

    win.document.write(`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(doc.documentTitle)}</title>
<style>
  @page { size: ${paperSize}; margin: 12mm; }
  body { font-family: "Times New Roman", serif; color: #111827; margin: 0; padding: 0; font-size: 13px; }
  .print-page { page-break-after: always; padding: 4px 0; }
  .print-page:last-child { page-break-after: auto; }
  .company-header { display: flex; justify-content: space-between; margin-bottom: 12px; }
  .company-name { font-size: 14px; text-transform: uppercase; }
  .right-meta { text-align: right; font-size: 12.5px; }
  .copy-badge { margin-top: 2px; font-style: italic; }
  .muted { color: #4B5563; font-size: 12px; }
  .doc-title { text-align: center; font-size: 18px; margin: 8px 0 4px; text-transform: uppercase; font-weight: normal; }
  .doc-subtitle { text-align: center; font-size: 12.5px; margin-bottom: 10px; color: #4B5563; }
  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; margin-bottom: 10px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #374151; padding: 5px 6px; text-align: left; font-weight: normal; }
  th { background: #F3F4F6; }
  .summary { margin-top: 10px; text-align: right; font-size: 13.5px; }
  .signers { display: grid; grid-template-columns: repeat(3, 1fr); text-align: center; margin-top: 28px; }
  .signer-title { margin-bottom: 4px; }
</style>
</head>
<body>${pagesHtml}</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  return (
    <Modal title="Xem trước bản in và Tùy chọn khổ giấy" open={open && Boolean(doc)} onCancel={onClose} footer={null} width={960} style={{ top: 40, maxWidth: '96vw' }}>
      {doc && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, alignItems: 'end' }}>
            <div>
              <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Khổ giấy in</div>
              <Select
                value={paperSize}
                onChange={(v: any) => setPaperSize(v)}
                options={[
                  { value: 'A4', label: 'A4 dọc' },
                  { value: 'A5', label: 'A5 dọc' },
                  { value: 'A4 landscape', label: 'A4 ngang' },
                ]}
                style={{ width: '100%' }}
              />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Số liên in</div>
              <Select
                value={copies}
                onChange={(v: any) => setCopies(Number(v) || 1)}
                options={[
                  { value: 1, label: '1 liên' },
                  { value: 2, label: '2 liên (Lưu và Giao)' },
                  { value: 3, label: '3 liên (Lưu, Giao, Nội bộ)' },
                ]}
                style={{ width: '100%' }}
              />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Chức danh người lập</div>
              <Input value={preparerName} onChange={(e) => setPreparerName(e.target.value)} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Chức danh kế toán trưởng</div>
              <Input value={chiefAccountantName} onChange={(e) => setChiefAccountantName(e.target.value)} />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Chức danh người duyệt</div>
              <Input value={directorName} onChange={(e) => setDirectorName(e.target.value)} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 32 }}>
              <span style={{ fontSize: 12.5 }}>Hiện tiêu đề đơn vị</span>
              <Switch checked={showCompanyHeader} onChange={setShowCompanyHeader} />
            </div>
          </div>

          <div
            style={{
              maxHeight: 420,
              overflowY: 'auto',
              padding: 20,
              border: '1px solid #CBD5E1',
              borderRadius: 6,
              background: '#FFFFFF',
              color: '#0F172A',
            }}
          >
            {showCompanyHeader && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, fontSize: 12.5 }}>
                <div>
                  <div>{doc.companyName || 'CÔNG TY CỔ PHẦN KIYOVN'}</div>
                  {doc.companyAddress && <div style={{ color: '#64748B' }}>{doc.companyAddress}</div>}
                  {doc.taxCode && <div style={{ color: '#64748B' }}>MST: {doc.taxCode}</div>}
                </div>
                <div style={{ textAlign: 'right' }}>
                  {doc.voucherCode && <div>Số: {doc.voucherCode}</div>}
                  {doc.voucherDate && <div>Ngày: {doc.voucherDate}</div>}
                  {copies > 1 && <div style={{ color: '#009688' }}>{COPY_LABELS[0]} (+{copies - 1} liên)</div>}
                </div>
              </div>
            )}
            <div style={{ textAlign: 'center', fontSize: 17, marginBottom: 4 }}>{doc.documentTitle}</div>
            {doc.subtitle && <div style={{ textAlign: 'center', fontSize: 12.5, color: '#64748B', marginBottom: 10 }}>{doc.subtitle}</div>}
            {doc.metaFields && doc.metaFields.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 10, fontSize: 13 }}>
                {doc.metaFields.map((m, i) => (
                  <div key={i}>
                    <span style={{ color: '#64748B' }}>{m.label}: </span>
                    <span>{m.value}</span>
                  </div>
                ))}
              </div>
            )}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr>
                  {doc.columns.map((c, idx) => (
                    <th key={idx} style={{ border: '1px solid #CBD5E1', padding: '5px 8px', textAlign: 'left', fontWeight: 400 }}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {doc.rows.slice(0, 40).map((r, rIdx) => (
                  <tr key={rIdx}>
                    {r.cells.map((cell, cIdx) => (
                      <td key={cIdx} style={{ border: '1px solid #CBD5E1', padding: '5px 8px' }}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {doc.rows.length > 40 && (
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 6 }}>
                Đang xem trước 40/{doc.rows.length} dòng. Bản in chính thức sẽ bao gồm toàn bộ {doc.rows.length} dòng.
              </div>
            )}
            {doc.totalSummary && <div style={{ textAlign: 'right', marginTop: 10, fontSize: 13.5 }}>{doc.totalSummary}</div>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', textAlign: 'center', marginTop: 22, fontSize: 12.5 }}>
              <div><div>{preparerName}</div><div style={{ color: '#64748B' }}>(Ký, họ tên)</div></div>
              <div><div>{chiefAccountantName}</div><div style={{ color: '#64748B' }}>(Ký, họ tên)</div></div>
              <div><div>{directorName}</div><div style={{ color: '#64748B' }}>(Ký, họ tên, đóng dấu)</div></div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={onClose}>Đóng</Button>
            <Button type="primary" icon={<PrinterOutlined />} onClick={handlePrint} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              In ngay hoặc Lưu PDF
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
