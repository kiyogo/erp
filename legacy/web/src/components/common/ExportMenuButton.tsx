import React, { useEffect, useRef, useState } from 'react';
import { DownloadOutlined, FileExcelOutlined, FilePdfOutlined, FileTextOutlined, CodeOutlined } from '@ant-design/icons';
import { Button, message } from '../../custom-ui';
import {
  exportMatrixToCsv,
  exportMatrixToExcel,
  exportMatrixToJson,
  exportMatrixToPdf,
  type TableExportMatrix,
} from '../../utils/tableExport';

export interface ExtraExportAction {
  key: string;
  label: string;
  onClick: () => void;
}

interface ExportMenuButtonProps {
  label?: string;
  fileName: string;
  title?: string;
  getMatrix: () => TableExportMatrix;
  extraActions?: ExtraExportAction[];
  disabled?: boolean;
}

export const ExportMenuButton: React.FC<ExportMenuButtonProps> = ({
  label = 'Xuất',
  fileName,
  title,
  getMatrix,
  extraActions,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const runExport = (format: 'xlsx' | 'csv' | 'pdf' | 'json') => {
    setOpen(false);
    const matrix = getMatrix();
    if (!matrix.headers.length || !matrix.rows.length) {
      message.warning('Chưa có dữ liệu để xuất tệp.');
      return;
    }
    if (format === 'xlsx') exportMatrixToExcel(fileName, matrix);
    else if (format === 'csv') exportMatrixToCsv(fileName, matrix);
    else if (format === 'pdf') exportMatrixToPdf(fileName, title || fileName, matrix);
    else exportMatrixToJson(fileName, matrix);
    message.success(`Đã xuất ${(Number(matrix.rows.length) || 0).toLocaleString('vi-VN')} dòng ra tệp ${format.toUpperCase()}.`);
  };

  const itemStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    height: 32,
    padding: '4px 12px',
    border: 'none',
    background: 'transparent',
    color: 'var(--text-primary, #0F172A)',
    fontSize: 13.5,
    textAlign: 'left',
    cursor: 'pointer',
    borderRadius: 4,
    whiteSpace: 'nowrap',
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-block' }}>
      <Button
        icon={<DownloadOutlined />}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {label}
      </Button>

      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            right: 0,
            minWidth: 196,
            padding: 4,
            borderRadius: 6,
            border: '1px solid var(--border-color, #CBD5E1)',
            background: 'var(--bg-surface, #FFFFFF)',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
            zIndex: 1050,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <button type="button" role="menuitem" style={itemStyle} onClick={() => runExport('xlsx')}>
            <FileExcelOutlined style={{ color: '#16A34A' }} />
            <span>Xuất Excel (.xlsx)</span>
          </button>
          <button type="button" role="menuitem" style={itemStyle} onClick={() => runExport('csv')}>
            <FileTextOutlined style={{ color: '#0284C7' }} />
            <span>Xuất CSV (UTF-8)</span>
          </button>
          <button type="button" role="menuitem" style={itemStyle} onClick={() => runExport('pdf')}>
            <FilePdfOutlined style={{ color: '#DC2626' }} />
            <span>Xuất PDF (Tiếng Việt)</span>
          </button>
          <button type="button" role="menuitem" style={itemStyle} onClick={() => runExport('json')}>
            <CodeOutlined style={{ color: 'var(--text-muted, #64748B)' }} />
            <span>Xuất JSON</span>
          </button>
          {extraActions && extraActions.length > 0 && extraActions.map((act) => (
            <button
              key={act.key}
              type="button"
              role="menuitem"
              style={itemStyle}
              onClick={() => {
                setOpen(false);
                act.onClick();
              }}
            >
              <DownloadOutlined style={{ color: '#009688' }} />
              <span>{act.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
