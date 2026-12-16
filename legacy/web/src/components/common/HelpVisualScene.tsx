import React from 'react';
import {
  ArrowRightOutlined,
  CalendarOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  DownloadOutlined,
  DownOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  SaveOutlined,
  SearchOutlined,
  SyncOutlined,
  UploadOutlined,
  WarningOutlined,
} from '@ant-design/icons';

export type VisualIconKey =
  | 'plus'
  | 'search'
  | 'save'
  | 'upload'
  | 'sync'
  | 'download'
  | 'eye'
  | 'edit'
  | 'none';

export interface VisualButtonSpec {
  label: string;
  primary?: boolean;
  danger?: boolean;
  icon?: VisualIconKey;
  stepIndex?: number;
}

export interface VisualMetricSpec {
  label: string;
  value: string;
  tone?: 'accent' | 'success' | 'warning' | 'danger' | 'neutral';
  stepIndex?: number;
}

export interface VisualTableColumn {
  label: string;
  width?: string;
}

export interface VisualTableCell {
  text: string;
  tone?: 'default' | 'accent' | 'error' | 'warning' | 'success' | 'muted';
  tag?: boolean;
  stepIndex?: number;
}

export interface VisualTableRow {
  cells: VisualTableCell[];
  actionLabel?: string;
  actionPrimary?: boolean;
  actionStepIndex?: number;
  highlightError?: boolean;
  highlightSuccess?: boolean;
}

export interface VisualFieldSpec {
  label: string;
  value: string;
  kind?: 'input' | 'select' | 'date' | 'upload';
  span?: 1 | 2;
  errorText?: string;
  successText?: string;
  stepIndex?: number;
}

export interface HelpVisualSceneSpec {
  mode: 'diff_fix' | 'screen_walkthrough' | 'form_walkthrough';
  screenTitle: string;
  /* For diff_fix: before (wrong) vs after (fixed) */
  wrongTitle?: string;
  wrongBadge?: string;
  wrongRows?: Array<{ label: string; value: string; isError?: boolean }>;
  wrongNote?: string;
  rightTitle?: string;
  rightBadge?: string;
  rightFieldLabel?: string;
  rightFieldValue?: string;
  rightFieldKind?: 'select' | 'input' | 'upload';
  rightRows?: Array<{ label: string; value: string; isSuccess?: boolean }>;
  rightActionLabel?: string;
  rightActionIcon?: VisualIconKey;
  /* For screen_walkthrough: toolbar + KPI cards + KTable */
  searchPlaceholder?: string;
  searchStepIndex?: number;
  toolbarButtons?: VisualButtonSpec[];
  metrics?: VisualMetricSpec[];
  columns?: VisualTableColumn[];
  rows?: VisualTableRow[];
  /* For form_walkthrough: modal form fields + alert + footer buttons */
  fields?: VisualFieldSpec[];
  bannerText?: string;
  bannerTone?: 'info' | 'warning' | 'success' | 'error';
  bannerStepIndex?: number;
  footerButtons?: VisualButtonSpec[];
}

export interface HelpVisualLiveContext {
  screenTitle?: string;
  docCode?: string;
  party?: string;
  amountText?: string;
  wrongLabel?: string;
  wrongValue?: string;
  rightLabel?: string;
  rightValue?: string;
  primaryActionLabel?: string;
  fieldLabel?: string;
  fieldValue?: string;
  note?: string;
}

export interface HelpVisualSceneProps {
  spec: HelpVisualSceneSpec;
  activeStep: number;
  onSelectStep: (stepIndex: number) => void;
  liveContext?: HelpVisualLiveContext;
}

const renderVisualIcon = (icon?: VisualIconKey) => {
  switch (icon) {
    case 'plus':
      return <PlusOutlined style={{ fontSize: 12 }} />;
    case 'search':
      return <SearchOutlined style={{ fontSize: 12 }} />;
    case 'save':
      return <SaveOutlined style={{ fontSize: 12 }} />;
    case 'upload':
      return <UploadOutlined style={{ fontSize: 12 }} />;
    case 'sync':
      return <SyncOutlined style={{ fontSize: 12 }} />;
    case 'download':
      return <DownloadOutlined style={{ fontSize: 12 }} />;
    case 'eye':
      return <EyeOutlined style={{ fontSize: 12 }} />;
    case 'edit':
      return <EditOutlined style={{ fontSize: 12 }} />;
    default:
      return null;
  }
};

const TONE_COLOR: Record<string, string> = {
  accent: '#009688',
  success: '#16A34A',
  warning: '#D97706',
  danger: '#DC2626',
  error: '#CF1322',
  muted: 'var(--text-muted, #64748B)',
  neutral: 'var(--text-primary, #0F172A)',
  default: 'var(--text-primary, #0F172A)',
};

const TAG_STYLE: Record<string, { bg: string; border: string; color: string }> = {
  success: { bg: '#F6FFED', border: '#B7EB8F', color: '#389E0D' },
  error: { bg: '#FFF2F0', border: '#FFCCC7', color: '#CF1322' },
  warning: { bg: '#FFFBE6', border: '#FFE58F', color: '#D48806' },
  accent: { bg: '#E0F2F1', border: '#80CBC4', color: '#00796B' },
  muted: { bg: '#F8FAFC', border: '#E2E8F0', color: '#475569' },
  default: { bg: '#FAFAFA', border: '#D9D9D9', color: '#595959' },
};

const StepPin: React.FC<{ stepIndex?: number; active: boolean; inline?: boolean; onClick?: () => void }> = ({ stepIndex, active, inline, onClick }) => {
  if (!stepIndex) return null;
  return (
    <span
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      style={
        inline
          ? {
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 18,
              height: 18,
              marginLeft: 6,
              borderRadius: '50%',
              background: active ? '#009688' : '#64748B',
              color: '#FFFFFF',
              fontSize: 11,
              lineHeight: '18px',
              verticalAlign: 'middle',
              boxShadow: active ? '0 0 0 3px rgba(0, 150, 136, 0.22)' : 'none',
              cursor: 'pointer',
              flexShrink: 0,
            }
          : {
              position: 'absolute',
              top: -9,
              right: -9,
              width: 20,
              height: 20,
              borderRadius: '50%',
              background: active ? '#009688' : '#64748B',
              color: '#FFFFFF',
              fontSize: 11.5,
              lineHeight: '20px',
              textAlign: 'center',
              boxShadow: active ? '0 0 0 3px rgba(0, 150, 136, 0.22)' : '0 1px 2px rgba(15, 23, 42, 0.16)',
              cursor: 'pointer',
              zIndex: 4,
            }
      }
    >
      {stepIndex}
    </span>
  );
};

const spotlightStyle = (isHighlighted: boolean): React.CSSProperties =>
  isHighlighted
    ? {
        position: 'relative',
        outline: '2px solid #009688',
        outlineOffset: 2,
        boxShadow: '0 0 0 4px rgba(0, 150, 136, 0.14)',
        transition: 'box-shadow 0.15s ease, outline-color 0.15s ease',
      }
    : {
        position: 'relative',
        transition: 'box-shadow 0.15s ease, outline-color 0.15s ease',
      };

const MockButton: React.FC<{
  btn: VisualButtonSpec;
  activeStep: number;
  onSelectStep: (step: number) => void;
}> = ({ btn, activeStep, onSelectStep }) => {
  const active = Boolean(btn.stepIndex && btn.stepIndex === activeStep);
  const bg = btn.danger
    ? '#DC2626'
    : btn.primary
      ? '#009688'
      : 'var(--bg-surface, #FFFFFF)';
  const borderColor = btn.danger
    ? '#DC2626'
    : btn.primary
      ? '#009688'
      : 'var(--border-color, #D9D9D9)';
  const color = btn.danger || btn.primary ? '#FFFFFF' : 'var(--text-primary, #0F172A)';

  return (
    <span
      role={btn.stepIndex ? 'button' : undefined}
      onClick={() => btn.stepIndex && onSelectStep(btn.stepIndex)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        height: 32,
        padding: '4px 12px',
        borderRadius: 6,
        border: `1px solid ${borderColor}`,
        background: bg,
        color,
        fontSize: 13,
        lineHeight: '22px',
        boxSizing: 'border-box',
        whiteSpace: 'nowrap',
        cursor: btn.stepIndex ? 'pointer' : 'default',
        ...spotlightStyle(active),
      }}
    >
      {renderVisualIcon(btn.icon)}
      <span>{btn.label}</span>
      <StepPin stepIndex={btn.stepIndex} active={active} onClick={() => btn.stepIndex && onSelectStep(btn.stepIndex)} />
    </span>
  );
};

const MockControlBox: React.FC<{
  value: string;
  kind?: 'input' | 'select' | 'date' | 'upload' | 'search';
  error?: boolean;
  success?: boolean;
  stepIndex?: number;
  activeStep: number;
  onSelectStep: (step: number) => void;
}> = ({ value, kind = 'input', error, success, stepIndex, activeStep, onSelectStep }) => {
  const active = Boolean(stepIndex && stepIndex === activeStep);
  const borderColor = error
    ? '#DC2626'
    : success
      ? '#009688'
      : 'var(--border-color, #D9D9D9)';
  const background = error
    ? '#FFF2F0'
    : success
      ? '#F0FDFA'
      : 'var(--bg-surface, #FFFFFF)';

  if (kind === 'upload') {
    return (
      <div
        onClick={() => stepIndex && onSelectStep(stepIndex)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          height: 32,
          padding: '4px 11px',
          borderRadius: 6,
          border: `1px solid ${borderColor}`,
          background,
          boxSizing: 'border-box',
          fontSize: 13,
          color: 'var(--text-primary, #0F172A)',
          cursor: stepIndex ? 'pointer' : 'default',
          ...spotlightStyle(active),
        }}
      >
        <UploadOutlined style={{ color: '#009688', fontSize: 13 }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
        <StepPin stepIndex={stepIndex} active={active} onClick={() => stepIndex && onSelectStep(stepIndex)} />
      </div>
    );
  }

  return (
    <div
      onClick={() => stepIndex && onSelectStep(stepIndex)}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        height: 32,
        padding: '4px 11px',
        borderRadius: 6,
        border: `1px solid ${borderColor}`,
        background,
        boxSizing: 'border-box',
        fontSize: 13,
        color: error ? '#CF1322' : kind === 'search' ? 'var(--text-muted, #94A3B8)' : 'var(--text-primary, #0F172A)',
        cursor: stepIndex ? 'pointer' : 'default',
        ...spotlightStyle(active),
      }}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
        {kind === 'search' && <SearchOutlined style={{ fontSize: 13, color: 'var(--text-muted, #94A3B8)', flexShrink: 0 }} />}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
      </span>
      {kind === 'select' && (
        <DownOutlined style={{ fontSize: 10, color: 'var(--text-muted, #64748B)', flexShrink: 0 }} />
      )}
      {kind === 'date' && (
        <CalendarOutlined style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', flexShrink: 0 }} />
      )}
      <StepPin stepIndex={stepIndex} active={active} onClick={() => stepIndex && onSelectStep(stepIndex)} />
    </div>
  );
};

export const HelpVisualScene: React.FC<HelpVisualSceneProps> = ({
  spec,
  activeStep,
  onSelectStep,
  liveContext,
}) => {
  const effectiveTitle = liveContext?.screenTitle || spec.screenTitle;

  if (spec.mode === 'diff_fix') {
    const wrongRows = (() => {
      if (liveContext?.wrongValue) {
        const rows: Array<{ label: string; value: string; isError?: boolean }> = [];
        if (liveContext.docCode) rows.push({ label: 'Chứng từ', value: liveContext.docCode });
        rows.push({
          label: liveContext.wrongLabel || spec.wrongRows?.find((r) => r.isError)?.label || 'Đang ghi sai',
          value: liveContext.wrongValue,
          isError: true,
        });
        if (liveContext.amountText) rows.push({ label: 'Số tiền', value: liveContext.amountText });
        return rows;
      }
      return spec.wrongRows || [];
    })();

    const rightFieldLabel = liveContext?.fieldLabel || spec.rightFieldLabel;
    const rightFieldValue = liveContext?.fieldValue || liveContext?.rightValue || spec.rightFieldValue;
    const rightActionLabel = liveContext?.primaryActionLabel || spec.rightActionLabel || 'Áp dụng';
    const rightRows = (() => {
      if (liveContext?.rightValue && !rightFieldLabel) {
        return [
          ...(liveContext.docCode ? [{ label: 'Chứng từ', value: liveContext.docCode }] : []),
          {
            label: liveContext.rightLabel || 'Sau khi sửa',
            value: liveContext.rightValue,
            isSuccess: true,
          },
        ];
      }
      return spec.rightRows || [];
    })();

    return (
      <div
        aria-label={`Minh họa giao diện: ${effectiveTitle}`}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
            Minh họa màn hình thật: {effectiveTitle}
          </span>
          <span
            style={{
              fontSize: 11.5,
              padding: '2px 8px',
              borderRadius: 4,
              background: '#E0F2F1',
              color: '#00796B',
              border: '1px solid #B2DFDB',
            }}
          >
            Bấm từng bước bên dưới để xem vị trí thao tác
          </span>
        </div>

        <div
          className="kiyovn-help-diff-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
            gap: 10,
            alignItems: 'stretch',
          }}
        >
          {/* Left: Wrong state on real UI */}
          <div
            style={{
              background: 'var(--bg-surface, #FFFFFF)',
              border: '1px solid #FFCCC7',
              borderRadius: 8,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#CF1322' }}>
                <CloseCircleFilled style={{ fontSize: 14 }} />
                <span>{spec.wrongTitle || 'Chỗ đang sai'}</span>
              </span>
              {spec.wrongBadge && (
                <span
                  style={{
                    fontSize: 11.5,
                    padding: '1px 7px',
                    borderRadius: 4,
                    background: '#FFF2F0',
                    border: '1px solid #FFCCC7',
                    color: '#CF1322',
                  }}
                >
                  {spec.wrongBadge}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {wrongRows.map((row, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                    padding: row.isError ? '6px 8px' : '2px 0',
                    borderRadius: 6,
                    background: row.isError ? '#FFF2F0' : 'transparent',
                    border: row.isError ? '1px solid #FFCCC7' : 'none',
                  }}
                >
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{row.label}</span>
                  <span
                    style={{
                      fontSize: 13,
                      color: row.isError ? '#CF1322' : 'var(--text-primary, #0F172A)',
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>

            {(liveContext?.note || spec.wrongNote) && (
              <div style={{ fontSize: 12, color: '#B45309', display: 'flex', alignItems: 'center', gap: 5, marginTop: 'auto' }}>
                <WarningOutlined style={{ fontSize: 12, flexShrink: 0 }} />
                <span>{liveContext?.note || spec.wrongNote}</span>
              </div>
            )}
          </div>

          {/* Center arrow */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#009688', fontSize: 16 }}>
            <ArrowRightOutlined />
          </div>

          {/* Right: Correct action / result on real UI */}
          <div
            style={{
              background: 'var(--bg-surface, #FFFFFF)',
              border: '1px solid #B2DFDB',
              borderRadius: 8,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#00796B' }}>
                <CheckCircleFilled style={{ fontSize: 14, color: '#009688' }} />
                <span>{spec.rightTitle || 'Cách sửa đúng'}</span>
              </span>
              {spec.rightBadge && (
                <span
                  style={{
                    fontSize: 11.5,
                    padding: '1px 7px',
                    borderRadius: 4,
                    background: '#E0F2F1',
                    border: '1px solid #B2DFDB',
                    color: '#00796B',
                  }}
                >
                  {spec.rightBadge}
                </span>
              )}
            </div>

            {rightFieldLabel && rightFieldValue && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>{rightFieldLabel}</span>
                <MockControlBox
                  value={rightFieldValue}
                  kind={spec.rightFieldKind || 'select'}
                  success
                  stepIndex={1}
                  activeStep={activeStep}
                  onSelectStep={onSelectStep}
                />
              </div>
            )}

            {rightRows.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {rightRows.map((row, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                      padding: row.isSuccess ? '6px 8px' : '2px 0',
                      borderRadius: 6,
                      background: row.isSuccess ? '#F0FDFA' : 'transparent',
                      border: row.isSuccess ? '1px solid #B2DFDB' : 'none',
                    }}
                  >
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{row.label}</span>
                    <span style={{ fontSize: 13, color: row.isSuccess ? '#00796B' : 'var(--text-primary, #0F172A)', overflowWrap: 'anywhere' }}>
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 'auto', paddingTop: 4 }}>
              <MockButton
                btn={{
                  label: rightActionLabel,
                  primary: true,
                  icon: spec.rightActionIcon || 'save',
                  stepIndex: rightFieldLabel ? 2 : 1,
                }}
                activeStep={activeStep}
                onSelectStep={onSelectStep}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (spec.mode === 'form_walkthrough') {
    const bannerStyle =
      spec.bannerTone === 'warning'
        ? { bg: '#FFFBE6', border: '#FFE58F', color: '#B45309' }
        : spec.bannerTone === 'error'
          ? { bg: '#FFF2F0', border: '#FFCCC7', color: '#CF1322' }
          : spec.bannerTone === 'success'
            ? { bg: '#F6FFED', border: '#B7EB8F', color: '#389E0D' }
            : { bg: '#E0F2F1', border: '#B2DFDB', color: '#00796B' };
    const bannerActive = Boolean(spec.bannerStepIndex && spec.bannerStepIndex === activeStep);

    return (
      <div
        aria-label={`Minh họa hộp thoại: ${effectiveTitle}`}
        style={{
          background: 'var(--bg-surface, #FFFFFF)',
          border: '1px solid var(--border-color, #E2E8F0)',
          borderRadius: 8,
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)' }}>{effectiveTitle}</span>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>Minh họa hộp thoại thật</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            {(spec.fields || []).map((field, idx) => (
              <div
                key={idx}
                style={{
                  gridColumn: field.span === 2 ? '1 / -1' : undefined,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  minWidth: 0,
                }}
              >
                <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>{field.label}</span>
                <MockControlBox
                  value={field.value}
                  kind={field.kind || 'input'}
                  error={Boolean(field.errorText)}
                  success={Boolean(field.successText)}
                  stepIndex={field.stepIndex}
                  activeStep={activeStep}
                  onSelectStep={onSelectStep}
                />
                {field.errorText && <span style={{ fontSize: 11.5, color: '#CF1322' }}>{field.errorText}</span>}
                {field.successText && <span style={{ fontSize: 11.5, color: '#00796B' }}>{field.successText}</span>}
              </div>
            ))}
          </div>

          {spec.bannerText && (
            <div
              onClick={() => spec.bannerStepIndex && onSelectStep(spec.bannerStepIndex)}
              style={{
                padding: '8px 12px',
                borderRadius: 6,
                background: bannerStyle.bg,
                border: `1px solid ${bannerStyle.border}`,
                color: bannerStyle.color,
                fontSize: 12.5,
                cursor: spec.bannerStepIndex ? 'pointer' : 'default',
                ...spotlightStyle(bannerActive),
              }}
            >
              {spec.bannerText}
              <StepPin
                stepIndex={spec.bannerStepIndex}
                active={bannerActive}
                onClick={() => spec.bannerStepIndex && onSelectStep(spec.bannerStepIndex)}
              />
            </div>
          )}

          {spec.footerButtons && spec.footerButtons.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', paddingTop: 2 }}>
              {spec.footerButtons.map((btn, idx) => (
                <MockButton key={idx} btn={btn} activeStep={activeStep} onSelectStep={onSelectStep} />
              ))}
            </div>
          )}
      </div>
    );
  }

  /* Default: screen_walkthrough - exact KIYOVN screen (toolbar + metrics + KTable) */
  return (
    <div
      aria-label={`Minh họa màn hình: ${effectiveTitle}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      {/* Top Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
          <span style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)' }}>{effectiveTitle}</span>
          {spec.searchPlaceholder && (
            <div style={{ width: 235 }}>
              <MockControlBox
                value={spec.searchPlaceholder}
                kind="search"
                stepIndex={spec.searchStepIndex}
                activeStep={activeStep}
                onSelectStep={onSelectStep}
              />
            </div>
          )}
        </div>
        {spec.toolbarButtons && spec.toolbarButtons.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {spec.toolbarButtons.map((btn, idx) => (
              <MockButton key={idx} btn={btn} activeStep={activeStep} onSelectStep={onSelectStep} />
            ))}
          </div>
        )}
      </div>

      {/* Optional Metrics Strip */}
      {spec.metrics && spec.metrics.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(4, spec.metrics.length)}, minmax(0, 1fr))`, gap: 8 }}>
          {spec.metrics.map((metric, idx) => {
            const active = Boolean(metric.stepIndex && metric.stepIndex === activeStep);
            return (
              <div
                key={idx}
                onClick={() => metric.stepIndex && onSelectStep(metric.stepIndex)}
                style={{
                  background: 'var(--bg-surface, #FFFFFF)',
                  border: '1px solid var(--border-color, #E2E8F0)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  cursor: metric.stepIndex ? 'pointer' : 'default',
                  ...spotlightStyle(active),
                }}
              >
                <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {metric.label}
                </div>
                <div style={{ fontSize: 15, color: TONE_COLOR[metric.tone || 'neutral'], marginTop: 3 }}>
                  {metric.value}
                </div>
                <StepPin stepIndex={metric.stepIndex} active={active} onClick={() => metric.stepIndex && onSelectStep(metric.stepIndex)} />
              </div>
            );
          })}
        </div>
      )}

      {/* Exact KIYOVN KTable miniature */}
      {spec.columns && spec.columns.length > 0 && (
        <div
          style={{
            background: 'var(--bg-surface, #FFFFFF)',
            border: '1px solid var(--border-color, #E2E8F0)',
            borderRadius: 8,
            overflow: 'hidden',
          }}
        >
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr style={{ background: 'var(--bg-subtle, #F8FAFC)', color: 'var(--text-muted, #64748B)' }}>
                  {spec.columns.map((col, idx) => (
                    <th
                      key={idx}
                      style={{
                        textAlign: 'left',
                        padding: '8px 10px',
                        fontWeight: 400,
                        borderBottom: '1px solid var(--border-color, #E2E8F0)',
                        whiteSpace: 'nowrap',
                        width: col.width,
                      }}
                    >
                      {col.label}
                    </th>
                  ))}
                  {spec.rows?.some((r) => r.actionLabel) && (
                    <th
                      style={{
                        textAlign: 'right',
                        padding: '8px 10px',
                        fontWeight: 400,
                        borderBottom: '1px solid var(--border-color, #E2E8F0)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Thao tác
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {(spec.rows || []).map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    style={{
                      background: row.highlightError
                        ? '#FFF2F0'
                        : row.highlightSuccess
                          ? '#F0FDFA'
                          : 'var(--bg-surface, #FFFFFF)',
                      borderTop: rIdx > 0 ? '1px solid var(--border-color, #E2E8F0)' : 'none',
                    }}
                  >
                    {row.cells.map((cell, cIdx) => {
                      const active = Boolean(cell.stepIndex && cell.stepIndex === activeStep);
                      const tagStyle = TAG_STYLE[cell.tone || 'default'] || TAG_STYLE.default;
                      return (
                        <td
                          key={cIdx}
                          onClick={() => cell.stepIndex && onSelectStep(cell.stepIndex)}
                          style={{
                            padding: '8px 10px',
                            color: TONE_COLOR[cell.tone || 'default'],
                            cursor: cell.stepIndex ? 'pointer' : 'default',
                          }}
                        >
                          {cell.tag ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                padding: '2px 8px',
                                borderRadius: 4,
                                fontSize: 12,
                                background: tagStyle.bg,
                                border: `1px solid ${tagStyle.border}`,
                                color: tagStyle.color,
                                ...spotlightStyle(active),
                              }}
                            >
                              <span>{cell.text}</span>
                              <StepPin inline stepIndex={cell.stepIndex} active={active} onClick={() => cell.stepIndex && onSelectStep(cell.stepIndex)} />
                            </span>
                          ) : (
                            <span style={{ display: 'inline-flex', alignItems: 'center', borderRadius: 4, padding: cell.stepIndex ? '1px 4px' : undefined, ...spotlightStyle(active) }}>
                              <span>{cell.text}</span>
                              <StepPin inline stepIndex={cell.stepIndex} active={active} onClick={() => cell.stepIndex && onSelectStep(cell.stepIndex)} />
                            </span>
                          )}
                        </td>
                      );
                    })}
                    {spec.rows?.some((r) => r.actionLabel) && (
                      <td style={{ padding: '6px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {row.actionLabel && (
                          <MockButton
                            btn={{
                              label: row.actionLabel,
                              primary: row.actionPrimary,
                              stepIndex: row.actionStepIndex,
                            }}
                            activeStep={activeStep}
                            onSelectStep={onSelectStep}
                          />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
