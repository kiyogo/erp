import React, { useEffect, useMemo, useState } from 'react';
import {
  EyeOutlined,
  PrinterOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons';
import { Button } from '../../custom-ui';
import { AiMarkdown } from '../../modules/ai/AiMarkdown';

interface OfficePdfViewerProps {
  blob: Blob | null;
  fileName: string;
}

export const OfficePdfViewer: React.FC<OfficePdfViewerProps> = ({ blob, fileName }) => {
  const [pdfUrl, setPdfUrl] = useState<string>('');
  const [zoom, setZoom] = useState(100);

  useEffect(() => {
    if (!blob) {
      setPdfUrl('');
      return;
    }
    const url = URL.createObjectURL(blob);
    setPdfUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="kiyovn-office-ribbon">
        <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
          Trình xem PDF: {fileName}
        </span>
        <div className="kiyovn-office-ribbon-group" style={{ marginLeft: 'auto' }}>
          <Button className="ant-btn-square-icon" title="Thu nhỏ" icon={<ZoomOutOutlined />} onClick={() => setZoom((z) => Math.max(60, z - 15))} />
          <span style={{ fontSize: 12.5, minWidth: 42, textAlign: 'center', color: 'var(--text-secondary, #475569)' }}>{zoom}%</span>
          <Button className="ant-btn-square-icon" title="Phóng to" icon={<ZoomInOutlined />} onClick={() => setZoom((z) => Math.min(180, z + 15))} />
          {pdfUrl && (
            <Button icon={<PrinterOutlined />} onClick={() => window.open(pdfUrl, '_blank', 'noopener,noreferrer')}>
              Mở tab in PDF
            </Button>
          )}
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, background: 'var(--bg-subtle, #EEF2F6)', overflow: 'auto', display: 'flex', justifyContent: 'center', padding: 12 }}>
        {pdfUrl ? (
          <iframe
            title={fileName}
            src={`${pdfUrl}#zoom=${zoom}`}
            style={{
              width: `${Math.min(100, zoom)}%`,
              minWidth: 680,
              height: '100%',
              minHeight: 540,
              border: '1px solid var(--border-color, #CBD5E1)',
              borderRadius: 6,
              background: '#FFFFFF',
            }}
          />
        ) : (
          <div style={{ alignSelf: 'center', color: 'var(--text-muted, #64748B)', fontSize: 14 }}>
            Đang tải nội dung PDF...
          </div>
        )}
      </div>

      <div className="kiyovn-office-statusbar">
        <span>Tệp PDF (.pdf)</span>
        <span style={{ marginLeft: 'auto' }}>Chế độ xem và đối chiếu</span>
      </div>
    </div>
  );
};

interface OfficeTextEditorProps {
  text: string;
  isMarkdown: boolean;
  fileName: string;
  onChangeText: (next: string) => void;
}

export const OfficeTextEditor: React.FC<OfficeTextEditorProps> = ({
  text,
  isMarkdown,
  fileName,
  onChangeText,
}) => {
  const [showPreview, setShowPreview] = useState(isMarkdown);

  const lineCount = useMemo(() => (text ? text.split(/\r?\n/).length : 0), [text]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="kiyovn-office-ribbon">
        <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
          {isMarkdown ? 'Trình soạn thảo Markdown' : 'Trình soạn thảo văn bản'} · {fileName}
        </span>
        {isMarkdown && (
          <div className="kiyovn-office-ribbon-group" style={{ marginLeft: 'auto' }}>
            <Button
              type={showPreview ? 'primary' : 'default'}
              icon={<EyeOutlined />}
              onClick={() => setShowPreview((p) => !p)}
            >
              {showPreview ? 'Ẩn xem trước' : 'Xem trước Markdown'}
            </Button>
          </div>
        )}
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
        <textarea
          value={text}
          onChange={(e) => onChangeText(e.target.value)}
          spellCheck={false}
          placeholder="Nhập nội dung tài liệu..."
          style={{
            flex: 1,
            minWidth: 0,
            height: '100%',
            border: 'none',
            outline: 'none',
            resize: 'none',
            padding: '18px 22px',
            fontFamily: isMarkdown ? 'Consolas, Menlo, monospace' : 'Segoe UI, sans-serif',
            fontSize: 14,
            lineHeight: 1.65,
            background: 'var(--bg-surface, #FFFFFF)',
            color: 'var(--text-primary, #0F172A)',
            boxSizing: 'border-box',
          }}
        />
        {isMarkdown && showPreview && (
          <div
            style={{
              flex: 1,
              minWidth: 0,
              height: '100%',
              overflowY: 'auto',
              padding: '18px 24px',
              background: 'var(--bg-subtle, #F8FAFC)',
              borderLeft: '1px solid var(--border-color, #E2E8F0)',
              boxSizing: 'border-box',
            }}
          >
            <AiMarkdown content={text || 'Chưa có nội dung để xem trước.'} />
          </div>
        )}
      </div>

      <div className="kiyovn-office-statusbar">
        <span>{lineCount} dòng · {text.length} ký tự</span>
        <span style={{ marginLeft: 'auto' }}>UTF-8</span>
      </div>
    </div>
  );
};
