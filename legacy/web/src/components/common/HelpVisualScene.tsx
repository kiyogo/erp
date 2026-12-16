import React, { useState } from 'react';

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
  beforeRows?: Array<{ label: string; value: string; isError?: boolean }>;
  afterRows?: Array<{ label: string; value: string; isSuccess?: boolean }>;
  interactiveOptions?: Array<{
    key: string;
    label: string;
    afterRows: Array<{ label: string; value: string; isSuccess?: boolean }>;
    actionLabel?: string;
  }>;
}

export interface HelpVisualSceneProps {
  spec: HelpVisualSceneSpec;
  activeStep: number;
  onSelectStep: (stepIndex: number) => void;
  liveContext?: HelpVisualLiveContext;
  stepLabels?: string[];
  onInteractiveAction?: (optionKey: string) => void;
}

const FONT_FAMILY = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

const TONE_HEX: Record<string, string> = {
  accent: '#009688',
  success: '#15803D',
  warning: '#B45309',
  danger: '#DC2626',
  error: '#CF1322',
  muted: '#64748B',
  neutral: '#0F172A',
  default: '#0F172A',
};

const TAG_SVG: Record<string, { fill: string; stroke: string; text: string }> = {
  success: { fill: '#F0FDF4', stroke: '#BBF7D0', text: '#15803D' },
  error: { fill: '#FFF2F0', stroke: '#FECACA', text: '#CF1322' },
  warning: { fill: '#FFFBEB', stroke: '#FDE68A', text: '#B45309' },
  accent: { fill: '#F0FDFA', stroke: '#99F6E4', text: '#00796B' },
  muted: { fill: '#F8FAFC', stroke: '#E2E8F0', text: '#475569' },
  default: { fill: '#FFFFFF', stroke: '#E2E8F0', text: '#475569' },
};

function clip(text: string | undefined, maxChars: number): string {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(1, maxChars - 3)).trim()}...`;
}

function estimatePillWidth(text: string, minW = 54, charW = 7.1, padX = 20): number {
  return Math.max(minW, Math.round(String(text || '').length * charW + padX));
}

const SvgIconGlyph: React.FC<{ icon?: VisualIconKey; x: number; y: number; color: string }> = ({ icon, x, y, color }) => {
  switch (icon) {
    case 'plus':
      return (
        <g transform={`translate(${x}, ${y})`} stroke={color} strokeWidth="1.5" strokeLinecap="round">
          <line x1="6" y1="1.5" x2="6" y2="10.5" />
          <line x1="1.5" y1="6" x2="10.5" y2="6" />
        </g>
      );
    case 'search':
      return (
        <g transform={`translate(${x}, ${y})`} fill="none" stroke={color} strokeWidth="1.4" strokeLinecap="round">
          <circle cx="5.2" cy="5.2" r="3.7" />
          <line x1="8.1" y1="8.1" x2="10.8" y2="10.8" />
        </g>
      );
    case 'save':
      return (
        <g transform={`translate(${x}, ${y})`} fill="none" stroke={color} strokeWidth="1.35" strokeLinejoin="round">
          <path d="M2 1.5h6.5L10.5 3.5V10.5H2V1.5Z" />
          <rect x="4" y="6.5" width="4.2" height="4" />
          <line x1="4" y1="3.5" x2="7.5" y2="3.5" />
        </g>
      );
    case 'upload':
      return (
        <g transform={`translate(${x}, ${y})`} fill="none" stroke={color} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8.5V2.2" />
          <path d="M3.3 4.8L6 2.1l2.7 2.7" />
          <path d="M2 10.3h8" />
        </g>
      );
    case 'sync':
      return (
        <g transform={`translate(${x}, ${y})`} fill="none" stroke={color} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9.8 5.2A4.1 4.1 0 0 0 2.7 3.7" />
          <path d="M2.2 6.8a4.1 4.1 0 0 0 7.1 1.5" />
          <polyline points="2.5 1.8 2.6 4.1 4.9 4.0" />
          <polyline points="9.5 10.2 9.4 7.9 7.1 8.0" />
        </g>
      );
    case 'download':
      return (
        <g transform={`translate(${x}, ${y})`} fill="none" stroke={color} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 2v6.2" />
          <path d="M3.3 5.7L6 8.4l2.7-2.7" />
          <path d="M2 10.3h8" />
        </g>
      );
    case 'eye':
      return (
        <g transform={`translate(${x}, ${y})`} fill="none" stroke={color} strokeWidth="1.35">
          <path d="M1.2 6C2.6 3.5 4.2 2.6 6 2.6s3.4.9 4.8 3.4C9.4 8.5 7.8 9.4 6 9.4S2.6 8.5 1.2 6Z" />
          <circle cx="6" cy="6" r="1.5" />
        </g>
      );
    case 'edit':
      return (
        <g transform={`translate(${x}, ${y})`} fill="none" stroke={color} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.2 9.8l.7-2.5L8.4 1.8l1.8 1.8-5.5 5.5-2.5.7Z" />
        </g>
      );
    default:
      return null;
  }
};

const SvgBadgeNumber: React.FC<{ cx: number; cy: number; step?: number; active: boolean; onClick?: () => void }> = ({
  cx,
  cy,
  step,
  active,
  onClick,
}) => {
  if (!step) return null;
  return (
    <g
      role="button"
      tabIndex={0}
      style={{ cursor: 'pointer' }}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
    >
      {active && <circle cx={cx} cy={cy} r={13} fill="#009688" fillOpacity={0.18} />}
      <circle cx={cx} cy={cy} r={9.5} fill={active ? '#009688' : '#64748B'} />
      <text
        x={cx}
        y={cy + 4}
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="11"
        fontFamily={FONT_FAMILY}
        fontWeight="400"
      >
        {step}
      </text>
    </g>
  );
};

const SvgButton: React.FC<{
  x: number;
  y: number;
  w: number;
  h?: number;
  label: string;
  primary?: boolean;
  danger?: boolean;
  icon?: VisualIconKey;
  stepIndex?: number;
  activeStep: number;
  onSelectStep: (step: number) => void;
}> = ({ x, y, w, h = 32, label, primary, danger, icon, stepIndex, activeStep, onSelectStep }) => {
  const active = Boolean(stepIndex && stepIndex === activeStep);
  const fill = danger ? '#DC2626' : primary ? '#009688' : '#FFFFFF';
  const stroke = danger ? '#DC2626' : primary ? '#009688' : '#D9D9D9';
  const textFill = danger || primary ? '#FFFFFF' : '#0F172A';
  const hasIcon = Boolean(icon && icon !== 'none');
  const display = clip(label, Math.max(8, Math.floor((w - (hasIcon ? 34 : 20)) / 7)));

  return (
    <g
      role={stepIndex ? 'button' : undefined}
      style={{ cursor: stepIndex ? 'pointer' : 'default' }}
      onClick={() => stepIndex && onSelectStep(stepIndex)}
    >
      {active && (
        <rect
          x={x - 3}
          y={y - 3}
          width={w + 6}
          height={h + 6}
          rx={9}
          fill="none"
          stroke="#009688"
          strokeWidth="2"
        />
      )}
      <rect x={x} y={y} width={w} height={h} rx={6} fill={fill} stroke={stroke} strokeWidth="1" />
      {hasIcon && <SvgIconGlyph icon={icon} x={x + 11} y={y + (h - 12) / 2} color={textFill} />}
      <text
        x={hasIcon ? x + 28 : x + w / 2}
        y={y + h / 2 + 4.5}
        textAnchor={hasIcon ? 'start' : 'middle'}
        fill={textFill}
        fontSize="13"
        fontFamily={FONT_FAMILY}
        fontWeight="400"
      >
        {display}
      </text>
      <SvgBadgeNumber cx={x + w} cy={y} step={stepIndex} active={active} onClick={() => stepIndex && onSelectStep(stepIndex)} />
    </g>
  );
};

const SvgControlBox: React.FC<{
  x: number;
  y: number;
  w: number;
  h?: number;
  value: string;
  kind?: 'input' | 'select' | 'date' | 'upload' | 'search';
  error?: boolean;
  success?: boolean;
  stepIndex?: number;
  activeStep: number;
  onSelectStep: (step: number) => void;
}> = ({ x, y, w, h = 32, value, kind = 'input', error, success, stepIndex, activeStep, onSelectStep }) => {
  const active = Boolean(stepIndex && stepIndex === activeStep);
  const stroke = error ? '#DC2626' : success ? '#009688' : '#D9D9D9';
  const fill = error ? '#FFF2F0' : success ? '#F0FDFA' : '#FFFFFF';
  const textFill = error ? '#CF1322' : kind === 'search' ? '#94A3B8' : '#0F172A';
  const leftPad = kind === 'upload' || kind === 'search' ? 28 : 11;
  const rightPad = kind === 'select' || kind === 'date' ? 26 : 11;
  const display = clip(value, Math.max(8, Math.floor((w - leftPad - rightPad) / 6.8)));

  return (
    <g
      role={stepIndex ? 'button' : undefined}
      style={{ cursor: stepIndex ? 'pointer' : 'default' }}
      onClick={() => stepIndex && onSelectStep(stepIndex)}
    >
      {active && (
        <rect
          x={x - 3}
          y={y - 3}
          width={w + 6}
          height={h + 6}
          rx={9}
          fill="none"
          stroke="#009688"
          strokeWidth="2"
        />
      )}
      <rect x={x} y={y} width={w} height={h} rx={6} fill={fill} stroke={stroke} strokeWidth="1" />
      {kind === 'upload' && <SvgIconGlyph icon="upload" x={x + 10} y={y + 10} color="#009688" />}
      {kind === 'search' && <SvgIconGlyph icon="search" x={x + 10} y={y + 10} color="#94A3B8" />}
      <text
        x={x + leftPad}
        y={y + h / 2 + 4.5}
        fill={textFill}
        fontSize="13"
        fontFamily={FONT_FAMILY}
        fontWeight="400"
      >
        {display}
      </text>
      {kind === 'select' && (
        <path
          d={`M ${x + w - 16} ${y + 13} L ${x + w - 12} ${y + 18} L ${x + w - 8} ${y + 13}`}
          fill="none"
          stroke="#64748B"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {kind === 'date' && (
        <g transform={`translate(${x + w - 20}, ${y + 9})`} fill="none" stroke="#64748B" strokeWidth="1.2">
          <rect x="1" y="2.5" width="11" height="10" rx="1.5" />
          <line x1="1" y1="5.8" x2="12" y2="5.8" />
          <line x1="4" y1="1" x2="4" y2="3.5" />
          <line x1="9" y1="1" x2="9" y2="3.5" />
        </g>
      )}
      <SvgBadgeNumber cx={x + w} cy={y} step={stepIndex} active={active} onClick={() => stepIndex && onSelectStep(stepIndex)} />
    </g>
  );
};

export interface LiveTransformSvgPreviewProps {
  beforeTitle?: string;
  beforeBadge?: string;
  beforeRows: Array<{ label: string; value: string; isError?: boolean }>;
  afterTitle?: string;
  afterBadge?: string;
  afterRows: Array<{ label: string; value: string; isSuccess?: boolean }>;
  actionLabel?: string;
  interactiveChoices?: Array<{
    key: string;
    label: string;
    active: boolean;
  }>;
  onSelectChoice?: (key: string) => void;
}

/**
 * Flat, zero-gray-wrapper interactive SVG preview embedded directly inside update dialogs
 * so users always see clearly what changes into what before clicking Apply/Save.
 */
export const LiveTransformSvgPreview: React.FC<LiveTransformSvgPreviewProps> = ({
  beforeTitle = 'Trước khi sửa',
  beforeBadge = 'Hiện tại',
  beforeRows,
  afterTitle = 'Sau khi áp dụng',
  afterBadge = 'Kết quả mới',
  afterRows,
  actionLabel,
  interactiveChoices,
  onSelectChoice,
}) => {
  const safeBefore = beforeRows.slice(0, 3);
  const safeAfter = afterRows.slice(0, 3);
  const maxRows = Math.max(1, safeBefore.length, safeAfter.length);
  const choiceLayout = (() => {
    if (!interactiveChoices || interactiveChoices.length === 0) return { items: [], height: 0 };
    const items: Array<{ key: string; label: string; active?: boolean; x: number; y: number; w: number }> = [];
    let curX = 4;
    let curY = 2;
    for (const ch of interactiveChoices) {
      const w = Math.min(268, estimatePillWidth(ch.label, 84, 6.7, 22));
      if (curX > 4 && curX + w > 676) {
        curX = 4;
        curY += 36;
      }
      items.push({ key: ch.key, label: ch.label, active: ch.active, x: curX, y: curY, w });
      curX += w + 8;
    }
    return { items, height: curY + 38 };
  })();
  const cardTop = choiceLayout.height + 4;
  const rowH = 44;
  const cardH = Math.max(118, 42 + maxRows * rowH + (actionLabel ? 14 : 8));
  const totalH = cardTop + cardH + 6;
  const leftX = 4;
  const cardW = 304;
  const rightX = 372;
  const arrowY = cardTop + Math.round(cardH / 2);

  return (
    <svg
      viewBox={`0 0 680 ${totalH}`}
      width="100%"
      role="img"
      aria-label="Minh họa thay đổi trước và sau"
      style={{ display: 'block', width: '100%', height: 'auto', overflow: 'visible', background: 'transparent' }}
    >
      {choiceLayout.items.length > 0 && (
        <g>
          {choiceLayout.items.map((ch) => (
            <g
              key={ch.key}
              role="button"
              style={{ cursor: 'pointer' }}
              onClick={() => onSelectChoice?.(ch.key)}
            >
              <rect
                x={ch.x}
                y={ch.y}
                width={ch.w}
                height={30}
                rx={6}
                fill={ch.active ? '#E0F2F1' : '#FFFFFF'}
                stroke={ch.active ? '#009688' : '#CBD5E1'}
                strokeWidth={ch.active ? 1.5 : 1}
              />
              <text
                x={ch.x + ch.w / 2}
                y={ch.y + 19}
                textAnchor="middle"
                fill={ch.active ? '#00796B' : '#334155'}
                fontSize="12.5"
                fontFamily={FONT_FAMILY}
                fontWeight="400"
              >
                {clip(ch.label, Math.floor((ch.w - 14) / 6.7))}
              </text>
            </g>
          ))}
        </g>
      )}

      {/* Left card: Before */}
      <rect x={leftX} y={cardTop} width={cardW} height={cardH} rx={8} fill="#FFFFFF" stroke="#FECACA" strokeWidth="1" />
      <circle cx={leftX + 18} cy={cardTop + 21} r={6.5} fill="#DC2626" />
      <path
        d={`M ${leftX + 15.5} ${cardTop + 18.5} L ${leftX + 20.5} ${cardTop + 23.5} M ${leftX + 20.5} ${cardTop + 18.5} L ${leftX + 15.5} ${cardTop + 23.5}`}
        stroke="#FFFFFF"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <text x={leftX + 30} y={cardTop + 25} fill="#CF1322" fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
        {clip(beforeTitle, 26)}
      </text>
      {beforeBadge && (() => {
        const bw = estimatePillWidth(beforeBadge, 46, 6.4, 14);
        return (
          <g>
            <rect x={leftX + cardW - bw - 10} y={cardTop + 11} width={bw} height={20} rx={4} fill="#FFF2F0" stroke="#FECACA" strokeWidth="1" />
            <text x={leftX + cardW - bw / 2 - 10} y={cardTop + 24.5} textAnchor="middle" fill="#CF1322" fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(beforeBadge, 14)}
            </text>
          </g>
        );
      })()}

      {safeBefore.map((row, idx) => {
        const ry = cardTop + 38 + idx * rowH;
        const isErr = row.isError !== false;
        return (
          <g key={idx}>
            {isErr && (
              <rect x={leftX + 10} y={ry} width={cardW - 20} height={38} rx={6} fill="#FFF2F0" stroke="#FECACA" strokeWidth="1" />
            )}
            <text x={leftX + 18} y={ry + 14} fill="#64748B" fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(row.label, 38)}
            </text>
            <text x={leftX + 18} y={ry + 31} fill={isErr ? '#CF1322' : '#0F172A'} fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(row.value, 36)}
            </text>
          </g>
        );
      })}

      {/* Center transformation arrow */}
      <g>
        <circle cx={340} cy={arrowY} r={16} fill="#F0FDFA" stroke="#99F6E4" strokeWidth="1" />
        <path
          d={`M 332 ${arrowY} L 347 ${arrowY} M 342 ${arrowY - 5} L 348 ${arrowY} L 342 ${arrowY + 5}`}
          fill="none"
          stroke="#009688"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Right card: After */}
      <rect x={rightX} y={cardTop} width={cardW} height={cardH} rx={8} fill="#FFFFFF" stroke="#99F6E4" strokeWidth="1" />
      <circle cx={rightX + 18} cy={cardTop + 21} r={6.5} fill="#009688" />
      <path
        d={`M ${rightX + 15} ${cardTop + 21} L ${rightX + 17.3} ${cardTop + 23.4} L ${rightX + 21.5} ${cardTop + 18.6}`}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x={rightX + 30} y={cardTop + 25} fill="#00796B" fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
        {clip(afterTitle, 26)}
      </text>
      {afterBadge && (() => {
        const bw = estimatePillWidth(afterBadge, 46, 6.4, 14);
        return (
          <g>
            <rect x={rightX + cardW - bw - 10} y={cardTop + 11} width={bw} height={20} rx={4} fill="#F0FDFA" stroke="#99F6E4" strokeWidth="1" />
            <text x={rightX + cardW - bw / 2 - 10} y={cardTop + 24.5} textAnchor="middle" fill="#00796B" fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(afterBadge, 14)}
            </text>
          </g>
        );
      })()}

      {safeAfter.map((row, idx) => {
        const ry = cardTop + 38 + idx * rowH;
        const isOk = row.isSuccess !== false;
        return (
          <g key={idx}>
            {isOk && (
              <rect x={rightX + 10} y={ry} width={cardW - 20} height={38} rx={6} fill="#F0FDFA" stroke="#99F6E4" strokeWidth="1" />
            )}
            <text x={rightX + 18} y={ry + 14} fill="#64748B" fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(row.label, 38)}
            </text>
            <text x={rightX + 18} y={ry + 31} fill={isOk ? '#00796B' : '#0F172A'} fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(row.value, 36)}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

export const HelpVisualScene: React.FC<HelpVisualSceneProps> = ({
  spec,
  activeStep,
  onSelectStep,
  liveContext,
  stepLabels = [],
  onInteractiveAction,
}) => {
  const [selectedOptionKey, setSelectedOptionKey] = useState<string>(
    liveContext?.interactiveOptions?.[0]?.key || '',
  );

  const effectiveTitle = liveContext?.screenTitle || spec.screenTitle;

  /* 1. DIFF_FIX: Pure SVG Before (Red) -> After (Teal) directly clickable inside SVG */
  if (spec.mode === 'diff_fix') {
    const interactiveOptions = liveContext?.interactiveOptions || [];
    const activeOption = interactiveOptions.find((o) => o.key === selectedOptionKey) || interactiveOptions[0];

    const wrongRows = (() => {
      if (liveContext?.beforeRows && liveContext.beforeRows.length > 0) return liveContext.beforeRows;
      if (liveContext?.wrongValue) {
        const rows: Array<{ label: string; value: string; isError?: boolean }> = [];
        if (liveContext.docCode) rows.push({ label: 'Chứng từ', value: liveContext.docCode, isError: false });
        rows.push({
          label: liveContext.wrongLabel || spec.wrongRows?.find((r) => r.isError)?.label || 'Đang ghi sai',
          value: liveContext.wrongValue,
          isError: true,
        });
        if (liveContext.amountText) rows.push({ label: 'Số tiền', value: liveContext.amountText, isError: false });
        return rows;
      }
      return spec.wrongRows || [];
    })().slice(0, 3);

    const rightFieldLabel = liveContext?.fieldLabel || spec.rightFieldLabel;
    const rightFieldValue = liveContext?.fieldValue || liveContext?.rightValue || spec.rightFieldValue;
    const rightActionLabel = activeOption?.actionLabel || liveContext?.primaryActionLabel || spec.rightActionLabel || 'Áp dụng';

    const rightRows = (() => {
      if (activeOption?.afterRows?.length) return activeOption.afterRows;
      if (liveContext?.afterRows && liveContext.afterRows.length > 0) return liveContext.afterRows;
      if (liveContext?.rightValue && !rightFieldLabel) {
        return [
          ...(liveContext.docCode ? [{ label: 'Chứng từ', value: liveContext.docCode, isSuccess: false }] : []),
          { label: liveContext.rightLabel || 'Sau khi sửa', value: liveContext.rightValue, isSuccess: true },
        ];
      }
      return spec.rightRows || [];
    })().slice(0, 3);

    const hasOptions = interactiveOptions.length > 0;
    const topOffset = hasOptions ? 40 : 4;
    const leftRowsH = Math.max(1, wrongRows.length) * 44;
    const rightContentH = (rightFieldLabel && rightFieldValue ? 58 : 0) + rightRows.length * 44 + 46;
    const cardH = Math.max(156, 44 + Math.max(leftRowsH, rightContentH));
    const totalH = topOffset + cardH + 10;
    const leftX = 4;
    const cardW = 304;
    const rightX = 372;
    const arrowY = topOffset + Math.round(cardH / 2);
    const btnW = Math.min(240, estimatePillWidth(rightActionLabel, 96, 7.1, 38));

    return (
      <svg
        viewBox={`0 0 680 ${totalH}`}
        width="100%"
        role="img"
        aria-label={`Minh họa ${effectiveTitle}`}
        style={{ display: 'block', width: '100%', height: 'auto', overflow: 'visible', background: 'transparent' }}
      >
        {hasOptions && (() => {
          let cx = 4;
          return (
            <g>
              {interactiveOptions.map((opt) => {
                const w = Math.min(218, estimatePillWidth(opt.label, 84, 6.7, 24));
                const x = cx;
                cx += w + 8;
                const active = opt.key === (activeOption?.key || '');
                return (
                  <g
                    key={opt.key}
                    role="button"
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setSelectedOptionKey(opt.key);
                      onInteractiveAction?.(opt.key);
                    }}
                  >
                    <rect
                      x={x}
                      y={2}
                      width={w}
                      height={30}
                      rx={6}
                      fill={active ? '#E0F2F1' : '#FFFFFF'}
                      stroke={active ? '#009688' : '#CBD5E1'}
                      strokeWidth={active ? 1.5 : 1}
                    />
                    <text x={x + w / 2} y={21} textAnchor="middle" fill={active ? '#00796B' : '#334155'} fontSize="12.5" fontFamily={FONT_FAMILY} fontWeight="400">
                      {clip(opt.label, Math.floor((w - 14) / 6.7))}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })()}

        {/* Left: Wrong / Current state */}
        <rect x={leftX} y={topOffset} width={cardW} height={cardH} rx={8} fill="#FFFFFF" stroke="#FECACA" strokeWidth="1" />
        <circle cx={leftX + 18} cy={topOffset + 21} r={6.5} fill="#DC2626" />
        <path
          d={`M ${leftX + 15.5} ${topOffset + 18.5} L ${leftX + 20.5} ${topOffset + 23.5} M ${leftX + 20.5} ${topOffset + 18.5} L ${leftX + 15.5} ${topOffset + 23.5}`}
          stroke="#FFFFFF"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <text x={leftX + 30} y={topOffset + 25} fill="#CF1322" fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
          {clip(spec.wrongTitle || 'Đang sai', 25)}
        </text>
        {spec.wrongBadge && (() => {
          const bw = estimatePillWidth(spec.wrongBadge, 44, 6.4, 14);
          return (
            <g>
              <rect x={leftX + cardW - bw - 10} y={topOffset + 11} width={bw} height={20} rx={4} fill="#FFF2F0" stroke="#FECACA" strokeWidth="1" />
              <text x={leftX + cardW - bw / 2 - 10} y={topOffset + 24.5} textAnchor="middle" fill="#CF1322" fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
                {clip(spec.wrongBadge, 14)}
              </text>
            </g>
          );
        })()}

        {wrongRows.map((row, idx) => {
          const ry = topOffset + 40 + idx * 44;
          return (
            <g key={idx}>
              {row.isError && (
                <rect x={leftX + 10} y={ry} width={cardW - 20} height={38} rx={6} fill="#FFF2F0" stroke="#FECACA" strokeWidth="1" />
              )}
              <text x={leftX + 18} y={ry + 14} fill="#64748B" fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
                {clip(row.label, 38)}
              </text>
              <text x={leftX + 18} y={ry + 31} fill={row.isError ? '#CF1322' : '#0F172A'} fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
                {clip(row.value, 36)}
              </text>
            </g>
          );
        })}

        {/* Center arrow */}
        <g>
          <circle cx={340} cy={arrowY} r={16} fill="#F0FDFA" stroke="#99F6E4" strokeWidth="1" />
          <path
            d={`M 332 ${arrowY} L 347 ${arrowY} M 342 ${arrowY - 5} L 348 ${arrowY} L 342 ${arrowY + 5}`}
            fill="none"
            stroke="#009688"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Right: Fix / Correct state */}
        <rect x={rightX} y={topOffset} width={cardW} height={cardH} rx={8} fill="#FFFFFF" stroke="#99F6E4" strokeWidth="1" />
        <circle cx={rightX + 18} cy={topOffset + 21} r={6.5} fill="#009688" />
        <path
          d={`M ${rightX + 15} ${topOffset + 21} L ${rightX + 17.3} ${topOffset + 23.4} L ${rightX + 21.5} ${topOffset + 18.6}`}
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text x={rightX + 30} y={topOffset + 25} fill="#00796B" fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
          {clip(spec.rightTitle || 'Sau khi sửa', 25)}
        </text>
        {spec.rightBadge && (() => {
          const bw = estimatePillWidth(spec.rightBadge, 44, 6.4, 14);
          return (
            <g>
              <rect x={rightX + cardW - bw - 10} y={topOffset + 11} width={bw} height={20} rx={4} fill="#F0FDFA" stroke="#99F6E4" strokeWidth="1" />
              <text x={rightX + cardW - bw / 2 - 10} y={topOffset + 24.5} textAnchor="middle" fill="#00796B" fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
                {clip(spec.rightBadge, 14)}
              </text>
            </g>
          );
        })()}

        {rightFieldLabel && rightFieldValue && (
          <g>
            <text x={rightX + 12} y={topOffset + 52} fill="#475569" fontSize="12" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(rightFieldLabel, 38)}
            </text>
            <SvgControlBox
              x={rightX + 12}
              y={topOffset + 59}
              w={cardW - 24}
              value={rightFieldValue}
              kind={spec.rightFieldKind || 'select'}
              success
              stepIndex={1}
              activeStep={activeStep}
              onSelectStep={onSelectStep}
            />
          </g>
        )}

        {rightRows.map((row, idx) => {
          const base = topOffset + (rightFieldLabel && rightFieldValue ? 102 : 40);
          const ry = base + idx * 44;
          return (
            <g key={idx}>
              {row.isSuccess && (
                <rect x={rightX + 10} y={ry} width={cardW - 20} height={38} rx={6} fill="#F0FDFA" stroke="#99F6E4" strokeWidth="1" />
              )}
              <text x={rightX + 18} y={ry + 14} fill="#64748B" fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
                {clip(row.label, 38)}
              </text>
              <text x={rightX + 18} y={ry + 31} fill={row.isSuccess ? '#00796B' : '#0F172A'} fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
                {clip(row.value, 36)}
              </text>
            </g>
          );
        })}

        <SvgButton
          x={rightX + cardW - btnW - 12}
          y={topOffset + cardH - 42}
          w={btnW}
          label={rightActionLabel}
          primary
          icon={spec.rightActionIcon || 'save'}
          stepIndex={rightFieldLabel ? 2 : 1}
          activeStep={activeStep}
          onSelectStep={onSelectStep}
        />
      </svg>
    );
  }

  /* 2. FORM_WALKTHROUGH: Flat pure SVG modal form identical to KIYOVN Form */
  if (spec.mode === 'form_walkthrough') {
    const fields = spec.fields || [];
    const layoutItems: Array<{ field: VisualFieldSpec; col: number; row: number; span: 1 | 2 }> = [];
    let curRow = 0;
    let curCol = 0;
    for (const f of fields) {
      const span: 1 | 2 = f.span === 2 ? 2 : 1;
      if (span === 2) {
        if (curCol !== 0) {
          curRow += 1;
          curCol = 0;
        }
        layoutItems.push({ field: f, col: 0, row: curRow, span: 2 });
        curRow += 1;
      } else {
        layoutItems.push({ field: f, col: curCol, row: curRow, span: 1 });
        curCol += 1;
        if (curCol >= 2) {
          curCol = 0;
          curRow += 1;
        }
      }
    }
    const rowCount = curCol > 0 ? curRow + 1 : curRow;
    const fieldsEndY = 44 + rowCount * 62;
    const bannerY = fieldsEndY + (spec.bannerText ? 4 : 0);
    const bannerH = spec.bannerText ? 38 : 0;
    const footerY = bannerY + bannerH + (spec.footerButtons?.length ? 12 : 0);
    const cardH = footerY + (spec.footerButtons?.length ? 44 : 12);
    const totalH = cardH + 10;

    const bannerStyle = spec.bannerTone === 'warning'
      ? { fill: '#FFFBEB', stroke: '#FDE68A', text: '#B45309' }
      : spec.bannerTone === 'error'
        ? { fill: '#FFF2F0', stroke: '#FECACA', text: '#CF1322' }
        : spec.bannerTone === 'success'
          ? { fill: '#F0FDF4', stroke: '#BBF7D0', text: '#15803D' }
          : { fill: '#F0FDFA', stroke: '#99F6E4', text: '#00796B' };
    const bannerActive = Boolean(spec.bannerStepIndex && spec.bannerStepIndex === activeStep);

    return (
      <svg
        viewBox={`0 0 680 ${totalH}`}
        width="100%"
        role="img"
        aria-label={`Minh họa ${effectiveTitle}`}
        style={{ display: 'block', width: '100%', height: 'auto', overflow: 'visible', background: 'transparent' }}
      >
        <rect x={4} y={4} width={672} height={cardH} rx={8} fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
        <text x={18} y={29} fill="#0F172A" fontSize="14.5" fontFamily={FONT_FAMILY} fontWeight="400">
          {clip(effectiveTitle, 64)}
        </text>

        {layoutItems.map((it, idx) => {
          const fy = 44 + it.row * 62;
          const fx = it.span === 2 || it.col === 0 ? 18 : 346;
          const fw = it.span === 2 ? 644 : 316;
          return (
            <g key={idx}>
              <text x={fx} y={fy + 13} fill="#475569" fontSize="12" fontFamily={FONT_FAMILY} fontWeight="400">
                {clip(it.field.label, it.span === 2 ? 70 : 36)}
              </text>
              <SvgControlBox
                x={fx}
                y={fy + 20}
                w={fw}
                value={it.field.value}
                kind={it.field.kind || 'input'}
                error={Boolean(it.field.errorText)}
                success={Boolean(it.field.successText)}
                stepIndex={it.field.stepIndex}
                activeStep={activeStep}
                onSelectStep={onSelectStep}
              />
            </g>
          );
        })}

        {spec.bannerText && (
          <g
            role={spec.bannerStepIndex ? 'button' : undefined}
            style={{ cursor: spec.bannerStepIndex ? 'pointer' : 'default' }}
            onClick={() => spec.bannerStepIndex && onSelectStep(spec.bannerStepIndex)}
          >
            {bannerActive && (
              <rect x={15} y={bannerY - 3} width={650} height={38} rx={9} fill="none" stroke="#009688" strokeWidth="2" />
            )}
            <rect x={18} y={bannerY} width={644} height={32} rx={6} fill={bannerStyle.fill} stroke={bannerStyle.stroke} strokeWidth="1" />
            <text x={30} y={bannerY + 20.5} fill={bannerStyle.text} fontSize="12.5" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(spec.bannerText, 86)}
            </text>
            <SvgBadgeNumber cx={662} cy={bannerY} step={spec.bannerStepIndex} active={bannerActive} onClick={() => spec.bannerStepIndex && onSelectStep(spec.bannerStepIndex)} />
          </g>
        )}

        {spec.footerButtons && spec.footerButtons.length > 0 && (() => {
          const widths = spec.footerButtons.map((b) => Math.min(220, estimatePillWidth(b.label, 72, 7.1, b.icon && b.icon !== 'none' ? 38 : 24)));
          let rx = 662;
          const positions = widths.map(() => 0);
          for (let i = widths.length - 1; i >= 0; i -= 1) {
            rx -= widths[i];
            positions[i] = rx;
            rx -= 8;
          }
          return (
            <g>
              {spec.footerButtons.map((btn, idx) => (
                <SvgButton
                  key={idx}
                  x={positions[idx]}
                  y={footerY}
                  w={widths[idx]}
                  label={btn.label}
                  primary={btn.primary}
                  danger={btn.danger}
                  icon={btn.icon}
                  stepIndex={btn.stepIndex}
                  activeStep={activeStep}
                  onSelectStep={onSelectStep}
                />
              ))}
            </g>
          );
        })()}
      </svg>
    );
  }

  /* 3. SCREEN_WALKTHROUGH: Flat pure SVG KIYOVN screen (Toolbar + Metrics + KTable) */
  const toolbarButtons = spec.toolbarButtons || [];
  const metrics = (spec.metrics || []).slice(0, 4);
  const columns = spec.columns || [];
  const rows = (spec.rows || []).slice(0, 3);
  const hasActionCol = rows.some((r) => Boolean(r.actionLabel));

  const metricsY = 48;
  const metricsH = metrics.length > 0 ? 64 : 0;
  const tableY = metricsY + metricsH + (metrics.length > 0 ? 12 : 0);
  const tableRowH = 44;
  const tableH = columns.length > 0 ? 36 + Math.max(1, rows.length) * tableRowH : 0;
  const contentBottom = Math.max(46, tableY + tableH);
  const totalH = contentBottom + 12;

  const btnWidths = toolbarButtons.map((b) => Math.min(200, estimatePillWidth(b.label, 72, 7.0, b.icon && b.icon !== 'none' ? 38 : 22)));
  const totalBtnW = btnWidths.reduce((s, w) => s + w, 0) + Math.max(0, btnWidths.length - 1) * 8;
  const searchW = spec.searchPlaceholder ? Math.min(230, Math.max(140, 668 - totalBtnW - 150)) : 0;

  return (
    <svg
      viewBox={`0 0 680 ${totalH}`}
      width="100%"
      role="img"
      aria-label={`Minh họa ${effectiveTitle}`}
      style={{ display: 'block', width: '100%', height: 'auto', overflow: 'visible', background: 'transparent' }}
    >
      {/* Top Toolbar directly on flat white canvas */}
      <text x={4} y={24} fill="#0F172A" fontSize="14.5" fontFamily={FONT_FAMILY} fontWeight="400">
        {clip(effectiveTitle, spec.searchPlaceholder ? 22 : 34)}
      </text>

      {spec.searchPlaceholder && searchW >= 120 && (
        <SvgControlBox
          x={Math.min(210, 676 - totalBtnW - searchW - 10)}
          y={4}
          w={searchW}
          value={spec.searchPlaceholder}
          kind="search"
          stepIndex={spec.searchStepIndex}
          activeStep={activeStep}
          onSelectStep={onSelectStep}
        />
      )}

      {toolbarButtons.length > 0 && (() => {
        let rx = 676;
        const pos = btnWidths.map(() => 0);
        for (let i = btnWidths.length - 1; i >= 0; i -= 1) {
          rx -= btnWidths[i];
          pos[i] = rx;
          rx -= 8;
        }
        return (
          <g>
            {toolbarButtons.map((btn, idx) => (
              <SvgButton
                key={idx}
                x={pos[idx]}
                y={4}
                w={btnWidths[idx]}
                label={btn.label}
                primary={btn.primary}
                danger={btn.danger}
                icon={btn.icon}
                stepIndex={btn.stepIndex}
                activeStep={activeStep}
                onSelectStep={onSelectStep}
              />
            ))}
          </g>
        );
      })()}

      {/* Optional KPI Metric Strip */}
      {metrics.length > 0 && (() => {
        const gap = 10;
        const mw = Math.floor((672 - gap * (metrics.length - 1)) / metrics.length);
        return (
          <g>
            {metrics.map((m, idx) => {
              const mx = 4 + idx * (mw + gap);
              const active = Boolean(m.stepIndex && m.stepIndex === activeStep);
              return (
                <g
                  key={idx}
                  role={m.stepIndex ? 'button' : undefined}
                  style={{ cursor: m.stepIndex ? 'pointer' : 'default' }}
                  onClick={() => m.stepIndex && onSelectStep(m.stepIndex)}
                >
                  {active && (
                    <rect x={mx - 3} y={metricsY - 3} width={mw + 6} height={metricsH + 6} rx={11} fill="none" stroke="#009688" strokeWidth="2" />
                  )}
                  <rect x={mx} y={metricsY} width={mw} height={metricsH} rx={8} fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
                  <text x={mx + 12} y={metricsY + 22} fill="#64748B" fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
                    {clip(m.label, Math.floor((mw - 24) / 6.3))}
                  </text>
                  <text x={mx + 12} y={metricsY + 46} fill={TONE_HEX[m.tone || 'neutral']} fontSize="15.5" fontFamily={FONT_FAMILY} fontWeight="400">
                    {clip(m.value, Math.floor((mw - 24) / 8.2))}
                  </text>
                  <SvgBadgeNumber cx={mx + mw} cy={metricsY} step={m.stepIndex} active={active} onClick={() => m.stepIndex && onSelectStep(m.stepIndex)} />
                </g>
              );
            })}
          </g>
        );
      })()}

      {/* Exact KIYOVN KTable in SVG */}
      {columns.length > 0 && (() => {
        const actionColW = hasActionCol ? 116 : 0;
        const usableW = 672 - actionColW;
        const colW = Math.floor(usableW / columns.length);
        return (
          <g>
            <rect x={4} y={tableY} width={672} height={tableH} rx={8} fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
            <path
              d={`M 4 ${tableY + 8} Q 4 ${tableY} 12 ${tableY} L 668 ${tableY} Q 676 ${tableY} 676 ${tableY + 8} L 676 ${tableY + 36} L 4 ${tableY + 36} Z`}
              fill="#F8FAFC"
            />
            <line x1={4} y1={tableY + 36} x2={676} y2={tableY + 36} stroke="#E2E8F0" strokeWidth="1" />

            {columns.map((col, idx) => (
              <text
                key={idx}
                x={16 + idx * colW}
                y={tableY + 22.5}
                fill="#64748B"
                fontSize="12.5"
                fontFamily={FONT_FAMILY}
                fontWeight="400"
              >
                {clip(col.label, Math.floor((colW - 14) / 6.8))}
              </text>
            ))}
            {hasActionCol && (
              <text x={662} y={tableY + 22.5} textAnchor="end" fill="#64748B" fontSize="12.5" fontFamily={FONT_FAMILY} fontWeight="400">
                Thao tác
              </text>
            )}

            {rows.map((row, rIdx) => {
              const ry = tableY + 36 + rIdx * tableRowH;
              const rowFill = row.highlightError ? '#FFF2F0' : row.highlightSuccess ? '#F0FDFA' : 'transparent';
              return (
                <g key={rIdx}>
                  {rowFill !== 'transparent' && (
                    <rect x={5} y={ry} width={670} height={tableRowH} fill={rowFill} />
                  )}
                  {rIdx > 0 && <line x1={4} y1={ry} x2={676} y2={ry} stroke="#E2E8F0" strokeWidth="1" />}
                  {row.cells.map((cell, cIdx) => {
                    const cx = 16 + cIdx * colW;
                    const active = Boolean(cell.stepIndex && cell.stepIndex === activeStep);
                    const tagPalette = TAG_SVG[cell.tone || 'default'] || TAG_SVG.default;
                    const maxChars = Math.max(8, Math.floor((colW - (cell.stepIndex ? 34 : 16)) / 6.8));
                    const txt = clip(cell.text, maxChars);
                    if (cell.tag) {
                      const tw = Math.min(colW - 16, estimatePillWidth(txt, 54, 6.6, cell.stepIndex ? 32 : 16));
                      return (
                        <g
                          key={cIdx}
                          role={cell.stepIndex ? 'button' : undefined}
                          style={{ cursor: cell.stepIndex ? 'pointer' : 'default' }}
                          onClick={() => cell.stepIndex && onSelectStep(cell.stepIndex)}
                        >
                          {active && (
                            <rect x={cx - 3} y={ry + 8} width={tw + 6} height={28} rx={7} fill="none" stroke="#009688" strokeWidth="2" />
                          )}
                          <rect x={cx} y={ry + 11} width={tw} height={22} rx={4} fill={tagPalette.fill} stroke={tagPalette.stroke} strokeWidth="1" />
                          <text x={cx + 8} y={ry + 25.5} fill={tagPalette.text} fontSize="12" fontFamily={FONT_FAMILY} fontWeight="400">
                            {txt}
                          </text>
                          <SvgBadgeNumber cx={cx + tw - 8} cy={ry + 22} step={cell.stepIndex} active={active} onClick={() => cell.stepIndex && onSelectStep(cell.stepIndex)} />
                        </g>
                      );
                    }
                    const textW = Math.min(colW - 22, Math.round(txt.length * 6.8 + 8));
                    return (
                      <g
                        key={cIdx}
                        role={cell.stepIndex ? 'button' : undefined}
                        style={{ cursor: cell.stepIndex ? 'pointer' : 'default' }}
                        onClick={() => cell.stepIndex && onSelectStep(cell.stepIndex)}
                      >
                        {active && (
                          <rect x={cx - 4} y={ry + 9} width={textW + (cell.stepIndex ? 24 : 8)} height={26} rx={6} fill="#F0FDFA" stroke="#009688" strokeWidth="1.8" />
                        )}
                        <text x={cx} y={ry + 26.5} fill={TONE_HEX[cell.tone || 'default']} fontSize="12.5" fontFamily={FONT_FAMILY} fontWeight="400">
                          {txt}
                        </text>
                        <SvgBadgeNumber cx={cx + textW + 10} cy={ry + 22} step={cell.stepIndex} active={active} onClick={() => cell.stepIndex && onSelectStep(cell.stepIndex)} />
                      </g>
                    );
                  })}

                  {row.actionLabel && (() => {
                    const aw = Math.min(104, estimatePillWidth(row.actionLabel, 64, 6.8, 20));
                    return (
                      <SvgButton
                        x={664 - aw}
                        y={ry + 6}
                        w={aw}
                        h={32}
                        label={row.actionLabel}
                        primary={row.actionPrimary}
                        stepIndex={row.actionStepIndex}
                        activeStep={activeStep}
                        onSelectStep={onSelectStep}
                      />
                    );
                  })()}
                </g>
              );
            })}
          </g>
        );
      })()}
    </svg>
  );
};
