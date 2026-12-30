import React from 'react';
import { Button, Tag } from '../../custom-ui';

export interface RustDiagnosticItem {
  code: string;
  severity?: 'blocking' | 'error' | 'warning' | 'review' | 'info' | 'pass' | 'not_checked';
  title: string;
  reason?: string;
  affectedAmount?: number;
  affectedVouchers?: string[];
  blockedActions?: string[];
  allowedActions?: string[];
  legalBasis?: string;
  ruleVersion?: string;
  formula?: string;
  fixActions?: Array<{ id: string; label: string; value?: unknown }>;
}

const SEVERITY_META: Record<string, { label: string; tagColor: string; bg: string; accent: string }> = {
  blocking: { label: 'Lỗi chặn', tagColor: 'error', bg: '#FEF2F2', accent: '#B91C1C' },
  error: { label: 'Lỗi chặn', tagColor: 'error', bg: '#FEF2F2', accent: '#B91C1C' },
  warning: { label: 'Cảnh báo', tagColor: 'warning', bg: '#FFFBEB', accent: '#B45309' },
  review: { label: 'Chờ xác minh', tagColor: 'processing', bg: '#EFF6FF', accent: '#1D4ED8' },
  info: { label: 'Gợi ý', tagColor: 'blue', bg: '#F0FDFA', accent: '#0F766E' },
  pass: { label: 'Đạt', tagColor: 'success', bg: '#F0FDF4', accent: '#15803D' },
  not_checked: { label: 'Chưa kiểm tra', tagColor: 'default', bg: '#F8FAFC', accent: '#475569' },
};

const ACTION_LABELS: Record<string, string> = {
  post_gl: 'Ghi Sổ Cái',
  claim_input_vat: 'Khấu trừ GTGT đầu vào',
  confirm_02_tndn: 'Xác nhận đủ điều kiện 02/TNDN',
  save_draft: 'Lưu nháp',
  keep_cash_factual: 'Giữ chi tiền mặt',
  attach_bank_proof: 'Gắn chứng từ ngân hàng',
  assign_accountant: 'Chuyển kế toán kiểm tra',
};

export interface RustDiagnosticCardProps {
  diagnostic: RustDiagnosticItem;
  onAction?: (action: { id: string; label: string; value?: unknown }, diagnostic: RustDiagnosticItem) => void;
}

export const RustDiagnosticCard: React.FC<RustDiagnosticCardProps> = ({ diagnostic, onAction }) => {
  const sev = String(diagnostic.severity || 'review').toLowerCase();
  const meta = SEVERITY_META[sev] || SEVERITY_META.review;
  const hasDetails = Boolean(
    diagnostic.formula
    || diagnostic.legalBasis
    || diagnostic.ruleVersion
    || (diagnostic.blockedActions && diagnostic.blockedActions.length > 0),
  );

  return (
    <div
      role="status"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: 14,
        borderRadius: 6,
        background: meta.bg,
        color: '#0F172A',
        fontSize: 14,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Tag color={meta.tagColor}>{diagnostic.code}</Tag>
        <span style={{ fontSize: 12.5, color: meta.accent }}>{meta.label}</span>
        {diagnostic.affectedAmount ? (
          <span style={{ marginLeft: 'auto', fontSize: 13, color: meta.accent }}>
            {Math.round(Number(diagnostic.affectedAmount)).toLocaleString('vi-VN')} đ
          </span>
        ) : null}
      </div>

      <div style={{ fontSize: 14, color: '#0F172A' }}>{diagnostic.title}</div>

      {diagnostic.affectedVouchers && diagnostic.affectedVouchers.length > 0 && (
        <div style={{ fontSize: 13, color: '#475569' }}>
          Chứng từ liên quan: {diagnostic.affectedVouchers.join(', ')}
        </div>
      )}

      {diagnostic.reason && (
        <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.5 }}>{diagnostic.reason}</div>
      )}

      {hasDetails && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 12.5, color: '#009688' }}>Xem chi tiết lỗi</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6, fontSize: 12.5, color: '#475569' }}>
            {diagnostic.blockedActions && diagnostic.blockedActions.length > 0 && (
              <div>Thao tác đang tạm chặn: {diagnostic.blockedActions.map((a) => ACTION_LABELS[a] || a).join(', ')}</div>
            )}
            {diagnostic.formula && <div>Công thức kiểm tra: {diagnostic.formula}</div>}
            {diagnostic.legalBasis && <div>Căn cứ: {diagnostic.legalBasis}</div>}
            {diagnostic.ruleVersion && <div>Phiên bản quy tắc: {diagnostic.ruleVersion}</div>}
          </div>
        </details>
      )}

      {diagnostic.fixActions && diagnostic.fixActions.length > 0 && onAction && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {diagnostic.fixActions.map((act, idx) => (
            <Button
              key={act.id}
              type={idx === diagnostic.fixActions!.length - 1 ? 'primary' : 'default'}
              style={idx === diagnostic.fixActions!.length - 1 ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
              onClick={() => onAction(act, diagnostic)}
            >
              {act.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};
