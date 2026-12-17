import React, { useMemo, useRef, useState } from 'react';
import { Modal } from '../../custom-ui';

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

const FONT_FAMILY = 'var(--antd-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif)';

const UI = {
  surface: 'var(--antd-bg-container, #FFFFFF)',
  subtle: 'var(--antd-bg-subtle, #F8FAFC)',
  border: 'var(--antd-border, #E2E8F0)',
  controlBorder: 'var(--antd-border, #D9D9D9)',
  text: 'var(--text-primary, #0F172A)',
  textSecondary: 'var(--text-secondary, #475569)',
  textMuted: 'var(--text-muted, #64748B)',
  primary: 'var(--antd-primary, #009688)',
  primaryBg: 'var(--antd-primary-bg, #E0F2F1)',
  danger: 'var(--antd-danger, #DC2626)',
};

const TONE_HEX: Record<string, string> = {
  accent: UI.primary,
  success: '#15803D',
  warning: '#B45309',
  danger: UI.danger,
  error: UI.danger,
  muted: UI.textMuted,
  neutral: UI.text,
  default: UI.text,
};

const TAG_SVG: Record<string, { fill: string; stroke: string; text: string }> = {
  success: { fill: '#F0FDF4', stroke: '#BBF7D0', text: '#15803D' },
  error: { fill: '#FFF2F0', stroke: '#FECACA', text: '#CF1322' },
  warning: { fill: '#FFFBEB', stroke: '#FDE68A', text: '#B45309' },
  accent: { fill: 'var(--antd-primary-bg, #F0FDFA)', stroke: 'var(--antd-primary-border, #99F6E4)', text: 'var(--antd-primary, #00796B)' },
  muted: { fill: UI.subtle, stroke: UI.border, text: UI.textSecondary },
  default: { fill: UI.surface, stroke: UI.border, text: UI.textSecondary },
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
      tabIndex={-1}
      style={{ cursor: 'pointer', outline: 'none' }}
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
  const fill = danger ? UI.danger : primary ? UI.primary : UI.surface;
  const stroke = danger ? UI.danger : primary ? UI.primary : UI.controlBorder;
  const textFill = danger || primary ? '#FFFFFF' : UI.text;
  const hasIcon = Boolean(icon && icon !== 'none');
  const display = clip(label, Math.max(8, Math.floor((w - (hasIcon ? 34 : 20)) / 7)));

  return (
    <g
      role={stepIndex ? 'button' : undefined}
      style={{ cursor: stepIndex ? 'pointer' : 'default', outline: 'none' }}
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
          stroke={UI.primary}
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
  const stroke = error ? UI.danger : success ? UI.primary : UI.controlBorder;
  const fill = UI.surface;
  const textFill = error ? UI.danger : kind === 'search' ? UI.textMuted : UI.text;
  const leftPad = kind === 'upload' || kind === 'search' ? 28 : 11;
  const rightPad = kind === 'select' || kind === 'date' ? 26 : 11;
  const display = clip(value, Math.max(8, Math.floor((w - leftPad - rightPad) / 6.8)));

  return (
    <g
      role={stepIndex ? 'button' : undefined}
      style={{ cursor: stepIndex ? 'pointer' : 'default', outline: 'none' }}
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
          stroke={UI.primary}
          strokeWidth="2"
        />
      )}
      <rect x={x} y={y} width={w} height={h} rx={6} fill={fill} stroke={stroke} strokeWidth="1" />
      {kind === 'upload' && <SvgIconGlyph icon="upload" x={x + 10} y={y + 10} color={UI.primary} />}
      {kind === 'search' && <SvgIconGlyph icon="search" x={x + 10} y={y + 10} color={UI.textMuted} />}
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
          stroke={UI.textMuted}
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {kind === 'date' && (
        <g transform={`translate(${x + w - 20}, ${y + 9})`} fill="none" stroke={UI.textMuted} strokeWidth="1.2">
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

interface DiffTableRow {
  label: string;
  value: string;
  isError?: boolean;
  isSuccess?: boolean;
}

function measureSvgDiffTable(
  beforeRows: DiffTableRow[],
  afterRows: DiffTableRow[],
): { sameLabels: boolean; rowCount: number; rowH: number; tableH: number } {
  const safeBefore = beforeRows.slice(0, 3);
  const safeAfter = afterRows.slice(0, 3);
  const sameLabels =
    safeBefore.length > 0 &&
    safeBefore.length === safeAfter.length &&
    safeBefore.every(
      (b, idx) => b.label.trim().toLowerCase() === (safeAfter[idx]?.label || '').trim().toLowerCase(),
    );
  const rowCount = Math.max(1, safeBefore.length, safeAfter.length);
  const rowH = sameLabels ? 36 : 44;
  return { sameLabels, rowCount, rowH, tableH: 34 + rowCount * rowH };
}

const SvgKTableDiff: React.FC<{
  top: number;
  beforeTitle: string;
  afterTitle: string;
  beforeRows: DiffTableRow[];
  afterRows: DiffTableRow[];
}> = ({ top, beforeTitle, afterTitle, beforeRows, afterRows }) => {
  const safeBefore = beforeRows.slice(0, 3);
  const safeAfter = afterRows.slice(0, 3);
  const { sameLabels, rowCount, rowH, tableH } = measureSvgDiffTable(safeBefore, safeAfter);

  return (
    <g>
      <rect
        x={1}
        y={top}
        width={738}
        height={tableH}
        rx={6}
        fill={UI.surface}
        stroke={UI.border}
        strokeWidth="1"
      />
      <path
        d={`M 1.5 ${top + 6} Q 1.5 ${top + 0.5} 7 ${top + 0.5} L 733 ${top + 0.5} Q 738.5 ${top + 0.5} 738.5 ${top + 6} L 738.5 ${top + 34} L 1.5 ${top + 34} Z`}
        fill={UI.subtle}
      />
      <line x1={1} y1={top + 34} x2={739} y2={top + 34} stroke={UI.border} strokeWidth="1" />

      {sameLabels ? (
        <>
          <text x={14} y={top + 21} fill={UI.textMuted} fontSize="12" fontFamily={FONT_FAMILY} fontWeight="400">
            Mục
          </text>
          <text x={196} y={top + 21} fill={UI.textMuted} fontSize="12" fontFamily={FONT_FAMILY} fontWeight="400">
            {clip(beforeTitle, 30)}
          </text>
          <text x={468} y={top + 21} fill={UI.textMuted} fontSize="12" fontFamily={FONT_FAMILY} fontWeight="400">
            {clip(afterTitle, 30)}
          </text>

          {safeBefore.map((bRow, idx) => {
            const aRow = safeAfter[idx];
            const ry = top + 34 + idx * rowH;
            const bVal = String(bRow.value || '').trim();
            const aVal = String(aRow?.value || '').trim();
            const changed = bVal.toLowerCase() !== aVal.toLowerCase();
            const beforeFill = changed && bRow.isError !== false ? UI.danger : UI.text;
            const afterFill = changed && aRow?.isSuccess !== false ? UI.primary : UI.text;
            return (
              <g key={idx}>
                {idx > 0 && <line x1={1} y1={ry} x2={739} y2={ry} stroke={UI.border} strokeWidth="1" />}
                <text x={14} y={ry + 22.5} fill={UI.textSecondary} fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
                  {clip(bRow.label, 24)}
                </text>
                <text x={196} y={ry + 22.5} fill={beforeFill} fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
                  {clip(bVal, 33)}
                </text>
                {changed && (
                  <path
                    d={`M 445 ${ry + 18} L 457 ${ry + 18} M 453 ${ry + 14.5} L 457 ${ry + 18} L 453 ${ry + 21.5}`}
                    fill="none"
                    stroke={UI.textMuted}
                    strokeWidth="1.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                <text x={468} y={ry + 22.5} fill={afterFill} fontSize="13" fontFamily={FONT_FAMILY} fontWeight="400">
                  {clip(aVal, 35)}
                </text>
              </g>
            );
          })}
        </>
      ) : (
        <>
          <text x={14} y={top + 21} fill={UI.textMuted} fontSize="12" fontFamily={FONT_FAMILY} fontWeight="400">
            {clip(beforeTitle, 40)}
          </text>
          <text x={386} y={top + 21} fill={UI.textMuted} fontSize="12" fontFamily={FONT_FAMILY} fontWeight="400">
            {clip(afterTitle, 40)}
          </text>

          {Array.from({ length: rowCount }).map((_, idx) => {
            const bRow = safeBefore[idx];
            const aRow = safeAfter[idx];
            const ry = top + 34 + idx * rowH;
            return (
              <g key={idx}>
                {idx > 0 && <line x1={1} y1={ry} x2={739} y2={ry} stroke={UI.border} strokeWidth="1" />}
                {bRow && (
                  <>
                    <text x={14} y={ry + 16} fill={UI.textMuted} fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
                      {clip(bRow.label, 46)}
                    </text>
                    <text
                      x={14}
                      y={ry + 33}
                      fill={bRow.isError !== false ? UI.danger : UI.text}
                      fontSize="13"
                      fontFamily={FONT_FAMILY}
                      fontWeight="400"
                    >
                      {clip(bRow.value, 45)}
                    </text>
                  </>
                )}
                {bRow && aRow && (
                  <path
                    d={`M 362 ${ry + 22} L 374 ${ry + 22} M 370 ${ry + 18.5} L 374 ${ry + 22} L 370 ${ry + 25.5}`}
                    fill="none"
                    stroke={UI.textMuted}
                    strokeWidth="1.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {aRow && (
                  <>
                    <text x={386} y={ry + 16} fill={UI.textMuted} fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
                      {clip(aRow.label, 46)}
                    </text>
                    <text
                      x={386}
                      y={ry + 33}
                      fill={aRow.isSuccess !== false ? UI.primary : UI.text}
                      fontSize="13"
                      fontFamily={FONT_FAMILY}
                      fontWeight="400"
                    >
                      {clip(aRow.value, 45)}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </>
      )}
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

function escXml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildDiffTableSvgDataUrl({
  beforeTitle,
  afterTitle,
  beforeRows,
  afterRows,
}: {
  beforeTitle: string;
  afterTitle: string;
  beforeRows: DiffTableRow[];
  afterRows: DiffTableRow[];
}): string {
  const safeBefore = beforeRows.slice(0, 3);
  const safeAfter = afterRows.slice(0, 3);
  const { sameLabels, rowCount, rowH, tableH } = measureSvgDiffTable(safeBefore, safeAfter);
  const top = 1;
  const totalH = top + tableH + 2;
  const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const palette = isDark
    ? { surface: '#1E293B', subtle: '#0F172A', border: '#334155', text: '#F1F5F9', textSec: '#CBD5E1', textMuted: '#94A3B8', primary: '#2DD4BF', danger: '#F87171' }
    : { surface: '#FFFFFF', subtle: '#F8FAFC', border: '#E2E8F0', text: '#0F172A', textSec: '#475569', textMuted: '#64748B', primary: '#009688', danger: '#DC2626' };

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 740 ${totalH}" width="740" height="${totalH}">`,
    `<rect x="1" y="${top}" width="738" height="${tableH}" rx="6" fill="${palette.surface}" stroke="${palette.border}" stroke-width="1"/>`,
    `<path d="M 1.5 ${top + 6} Q 1.5 ${top + 0.5} 7 ${top + 0.5} L 733 ${top + 0.5} Q 738.5 ${top + 0.5} 738.5 ${top + 6} L 738.5 ${top + 34} L 1.5 ${top + 34} Z" fill="${palette.subtle}"/>`,
    `<line x1="1" y1="${top + 34}" x2="739" y2="${top + 34}" stroke="${palette.border}" stroke-width="1"/>`,
  ];

  if (sameLabels) {
    parts.push(`<text x="14" y="${top + 21}" fill="${palette.textMuted}" font-size="12" font-family="${escXml(FONT_FAMILY)}" font-weight="400">Mục</text>`);
    parts.push(`<text x="196" y="${top + 21}" fill="${palette.textMuted}" font-size="12" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(beforeTitle, 30))}</text>`);
    parts.push(`<text x="468" y="${top + 21}" fill="${palette.textMuted}" font-size="12" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(afterTitle, 30))}</text>`);
    safeBefore.forEach((bRow, idx) => {
      const aRow = safeAfter[idx];
      const ry = top + 34 + idx * rowH;
      const bVal = String(bRow.value || '').trim();
      const aVal = String(aRow?.value || '').trim();
      const changed = bVal.toLowerCase() !== aVal.toLowerCase();
      const beforeFill = changed && bRow.isError !== false ? palette.danger : palette.text;
      const afterFill = changed && aRow?.isSuccess !== false ? palette.primary : palette.text;
      if (idx > 0) parts.push(`<line x1="1" y1="${ry}" x2="739" y2="${ry}" stroke="${palette.border}" stroke-width="1"/>`);
      parts.push(`<text x="14" y="${ry + 22.5}" fill="${palette.textSec}" font-size="13" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(bRow.label, 24))}</text>`);
      parts.push(`<text x="196" y="${ry + 22.5}" fill="${beforeFill}" font-size="13" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(bVal, 33))}</text>`);
      if (changed) {
        parts.push(`<path d="M 445 ${ry + 18} L 457 ${ry + 18} M 453 ${ry + 14.5} L 457 ${ry + 18} L 453 ${ry + 21.5}" fill="none" stroke="${palette.textMuted}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
      parts.push(`<text x="468" y="${ry + 22.5}" fill="${afterFill}" font-size="13" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(aVal, 35))}</text>`);
    });
  } else {
    parts.push(`<text x="14" y="${top + 21}" fill="${palette.textMuted}" font-size="12" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(beforeTitle, 40))}</text>`);
    parts.push(`<text x="386" y="${top + 21}" fill="${palette.textMuted}" font-size="12" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(afterTitle, 40))}</text>`);
    for (let idx = 0; idx < rowCount; idx += 1) {
      const bRow = safeBefore[idx];
      const aRow = safeAfter[idx];
      const ry = top + 34 + idx * rowH;
      if (idx > 0) parts.push(`<line x1="1" y1="${ry}" x2="739" y2="${ry}" stroke="${palette.border}" stroke-width="1"/>`);
      if (bRow) {
        const bf = bRow.isError !== false ? palette.danger : palette.text;
        parts.push(`<text x="14" y="${ry + 16}" fill="${palette.textMuted}" font-size="11.5" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(bRow.label, 46))}</text>`);
        parts.push(`<text x="14" y="${ry + 33}" fill="${bf}" font-size="13" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(bRow.value, 45))}</text>`);
      }
      if (bRow && aRow) {
        parts.push(`<path d="M 362 ${ry + 22} L 374 ${ry + 22} M 370 ${ry + 18.5} L 374 ${ry + 22} L 370 ${ry + 25.5}" fill="none" stroke="${palette.textMuted}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
      if (aRow) {
        const af = aRow.isSuccess !== false ? palette.primary : palette.text;
        parts.push(`<text x="386" y="${ry + 16}" fill="${palette.textMuted}" font-size="11.5" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(aRow.label, 46))}</text>`);
        parts.push(`<text x="386" y="${ry + 33}" fill="${af}" font-size="13" font-family="${escXml(FONT_FAMILY)}" font-weight="400">${escXml(clip(aRow.value, 45))}</text>`);
      }
    }
  }
  parts.push('</svg>');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(parts.join(''))}`;
}

/**
 * Non-selectable rasterized-style vector <img> preview embedded directly inside update dialogs;
 * click opens a standard full-size image lightbox modal.
 */
export const LiveTransformSvgPreview: React.FC<LiveTransformSvgPreviewProps> = ({
  beforeTitle = 'Hiện tại',
  beforeRows,
  afterTitle = 'Sau khi áp dụng',
  afterRows,
}) => {
  const [zoomOpen, setZoomOpen] = useState(false);
  const imgSrc = useMemo(
    () => buildDiffTableSvgDataUrl({ beforeTitle, afterTitle, beforeRows, afterRows }),
    [beforeTitle, afterTitle, beforeRows, afterRows],
  );

  return (
    <>
      <img
        src={imgSrc}
        alt="Minh họa thay đổi trước và sau"
        draggable={false}
        onClick={() => setZoomOpen(true)}
        style={{
          display: 'block',
          width: '100%',
          maxWidth: 740,
          height: 'auto',
          background: 'transparent',
          outline: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          cursor: 'zoom-in',
        }}
      />
      <Modal
        open={zoomOpen}
        title="Xem ảnh minh họa"
        onCancel={() => setZoomOpen(false)}
        footer={null}
        width={920}
        destroyOnClose
      >
        <img
          src={imgSrc}
          alt="Minh họa thay đổi trước và sau phóng lớn"
          draggable={false}
          style={{
            display: 'block',
            width: '100%',
            height: 'auto',
            userSelect: 'none',
            WebkitUserSelect: 'none',
          }}
        />
      </Modal>
    </>
  );
};

export const HelpVisualScene: React.FC<HelpVisualSceneProps> = ({
  spec,
  activeStep,
  onSelectStep,
  liveContext,
}) => {
  const effectiveTitle = liveContext?.screenTitle || spec.screenTitle;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoomSrc, setZoomSrc] = useState('');

  const handleOpenZoomFromSvg = (e: React.MouseEvent<SVGSVGElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && target.closest?.('[role="button"]')) return;
    if (!svgRef.current || typeof XMLSerializer === 'undefined') return;
    try {
      const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const serialized = new XMLSerializer().serializeToString(clone);
      setZoomSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`);
    } catch {}
  };

  const zoomModal = (
    <Modal
      open={Boolean(zoomSrc)}
      title={`Xem ảnh minh họa: ${effectiveTitle}`}
      onCancel={() => setZoomSrc('')}
      footer={null}
      width={920}
      destroyOnClose
    >
      {zoomSrc ? (
        <img
          src={zoomSrc}
          alt={`Minh họa ${effectiveTitle}`}
          draggable={false}
          style={{ display: 'block', width: '100%', height: 'auto', userSelect: 'none', WebkitUserSelect: 'none' }}
        />
      ) : null}
    </Modal>
  );

  /* 1. DIFF_FIX: Native KIYOVN KTable + Action Row directly clickable inside SVG */
  if (spec.mode === 'diff_fix') {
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
    const rightActionLabel = liveContext?.primaryActionLabel || spec.rightActionLabel || 'Áp dụng';

    const rightRows = (() => {
      if (liveContext?.afterRows && liveContext.afterRows.length > 0) return liveContext.afterRows;
      if (liveContext?.rightValue && !rightFieldLabel) {
        return [
          ...(liveContext.docCode ? [{ label: 'Chứng từ', value: liveContext.docCode, isSuccess: false }] : []),
          { label: liveContext.rightLabel || 'Sau khi sửa', value: liveContext.rightValue, isSuccess: true },
        ];
      }
      if (spec.rightRows && spec.rightRows.length > 0) return spec.rightRows;
      if (rightFieldLabel && rightFieldValue) {
        return [{ label: rightFieldLabel, value: rightFieldValue, isSuccess: true }];
      }
      return [];
    })().slice(0, 3);

    const tableTop = 1;
    const { tableH } = measureSvgDiffTable(wrongRows, rightRows);
    const hasField = Boolean(rightFieldLabel && rightFieldValue);
    const actionTop = tableTop + tableH + 12;
    const btnW = Math.min(230, estimatePillWidth(rightActionLabel, 96, 7.0, 36));
    const controlY = hasField ? actionTop + 20 : actionTop;
    const totalH = controlY + 38;

    return (
      <>
      <svg
        ref={svgRef}
        className="kiyovn-no-select-svg"
        viewBox={`0 0 740 ${totalH}`}
        width="100%"
        role="img"
        aria-label={`Minh họa ${effectiveTitle}`}
        onClick={handleOpenZoomFromSvg}
        style={{ display: 'block', width: '100%', maxWidth: 740, height: 'auto', overflow: 'visible', background: 'transparent', outline: 'none', userSelect: 'none', WebkitUserSelect: 'none', cursor: 'zoom-in' }}
      >
        <SvgKTableDiff
          top={tableTop}
          beforeTitle={spec.wrongTitle || 'Hiện tại'}
          afterTitle={spec.rightTitle || 'Sau khi sửa'}
          beforeRows={wrongRows}
          afterRows={rightRows}
        />

        {hasField && (
          <g>
            <text x={2} y={actionTop + 13} fill={UI.textSecondary} fontSize="12.5" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(rightFieldLabel, 60)}
            </text>
            <SvgControlBox
              x={1}
              y={controlY}
              w={Math.max(220, 738 - btnW - 12)}
              value={rightFieldValue || ''}
              kind={spec.rightFieldKind || 'select'}
              stepIndex={1}
              activeStep={activeStep}
              onSelectStep={onSelectStep}
            />
          </g>
        )}

        <SvgButton
          x={739 - btnW}
          y={controlY}
          w={btnW}
          label={rightActionLabel}
          primary
          icon={spec.rightActionIcon || 'save'}
          stepIndex={hasField ? 2 : 1}
          activeStep={activeStep}
          onSelectStep={onSelectStep}
        />
      </svg>
      {zoomModal}
      </>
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
    const fieldsEndY = 6 + rowCount * 62;
    const bannerY = fieldsEndY + (spec.bannerText ? 4 : 0);
    const bannerH = spec.bannerText ? 38 : 0;
    const footerY = bannerY + bannerH + (spec.footerButtons?.length ? 12 : 0);
    const totalH = footerY + (spec.footerButtons?.length ? 40 : 8);

    const bannerStyle = spec.bannerTone === 'warning'
      ? { fill: '#FFFBEB', stroke: '#FDE68A', text: '#B45309' }
      : spec.bannerTone === 'error'
        ? { fill: '#FFF2F0', stroke: '#FECACA', text: '#CF1322' }
        : spec.bannerTone === 'success'
          ? { fill: '#F0FDF4', stroke: '#BBF7D0', text: '#15803D' }
          : { fill: UI.primaryBg, stroke: 'var(--antd-primary-border, #99F6E4)', text: UI.primary };
    const bannerActive = Boolean(spec.bannerStepIndex && spec.bannerStepIndex === activeStep);

    return (
      <>
      <svg
        ref={svgRef}
        className="kiyovn-no-select-svg"
        viewBox={`0 0 680 ${totalH}`}
        width="100%"
        role="img"
        aria-label={`Minh họa ${effectiveTitle}`}
        onClick={handleOpenZoomFromSvg}
        style={{ display: 'block', width: '100%', maxWidth: 680, height: 'auto', overflow: 'visible', background: 'transparent', outline: 'none', userSelect: 'none', WebkitUserSelect: 'none', cursor: 'zoom-in' }}
      >
        {layoutItems.map((it, idx) => {
          const fy = 6 + it.row * 62;
          const fx = it.span === 2 || it.col === 0 ? 1 : 347;
          const fw = it.span === 2 ? 678 : 332;
          return (
            <g key={idx}>
              <text x={fx} y={fy + 13} fill={UI.textSecondary} fontSize="12.5" fontFamily={FONT_FAMILY} fontWeight="400">
                {clip(it.field.label, it.span === 2 ? 72 : 38)}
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
            style={{ cursor: spec.bannerStepIndex ? 'pointer' : 'default', outline: 'none' }}
            onClick={() => spec.bannerStepIndex && onSelectStep(spec.bannerStepIndex)}
          >
            {bannerActive && (
              <rect x={-2} y={bannerY - 3} width={684} height={38} rx={9} fill="none" stroke={UI.primary} strokeWidth="2" />
            )}
            <rect x={1} y={bannerY} width={678} height={32} rx={6} fill={bannerStyle.fill} stroke={bannerStyle.stroke} strokeWidth="1" />
            <text x={13} y={bannerY + 20.5} fill={bannerStyle.text} fontSize="12.5" fontFamily={FONT_FAMILY} fontWeight="400">
              {clip(spec.bannerText, 88)}
            </text>
            <SvgBadgeNumber cx={679} cy={bannerY} step={spec.bannerStepIndex} active={bannerActive} onClick={() => spec.bannerStepIndex && onSelectStep(spec.bannerStepIndex)} />
          </g>
        )}

        {spec.footerButtons && spec.footerButtons.length > 0 && (() => {
          const widths = spec.footerButtons.map((b) => Math.min(220, estimatePillWidth(b.label, 72, 7.1, b.icon && b.icon !== 'none' ? 38 : 24)));
          let rx = 679;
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
      {zoomModal}
      </>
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
  const totalH = contentBottom + 10;

  const btnWidths = toolbarButtons.map((b) => Math.min(200, estimatePillWidth(b.label, 72, 7.0, b.icon && b.icon !== 'none' ? 38 : 22)));
  const totalBtnW = btnWidths.reduce((s, w) => s + w, 0) + Math.max(0, btnWidths.length - 1) * 8;
  const searchW = spec.searchPlaceholder ? Math.min(230, Math.max(140, 676 - totalBtnW - 150)) : 0;

  return (
    <>
    <svg
      ref={svgRef}
      className="kiyovn-no-select-svg"
      viewBox={`0 0 680 ${totalH}`}
      width="100%"
      role="img"
      aria-label={`Minh họa ${effectiveTitle}`}
      onClick={handleOpenZoomFromSvg}
      style={{ display: 'block', width: '100%', maxWidth: 680, height: 'auto', overflow: 'visible', background: 'transparent', outline: 'none', userSelect: 'none', WebkitUserSelect: 'none', cursor: 'zoom-in' }}
    >
      {/* Top Toolbar directly on flat canvas */}
      <text x={2} y={24} fill={UI.text} fontSize="14.5" fontFamily={FONT_FAMILY} fontWeight="400">
        {clip(effectiveTitle, spec.searchPlaceholder ? 22 : 34)}
      </text>

      {spec.searchPlaceholder && searchW >= 120 && (
        <SvgControlBox
          x={Math.min(210, 679 - totalBtnW - searchW - 10)}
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
        let rx = 679;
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
        const mw = Math.floor((678 - gap * (metrics.length - 1)) / metrics.length);
        return (
          <g>
            {metrics.map((m, idx) => {
              const mx = 1 + idx * (mw + gap);
              const active = Boolean(m.stepIndex && m.stepIndex === activeStep);
              return (
                <g
                  key={idx}
                  role={m.stepIndex ? 'button' : undefined}
                  style={{ cursor: m.stepIndex ? 'pointer' : 'default', outline: 'none' }}
                  onClick={() => m.stepIndex && onSelectStep(m.stepIndex)}
                >
                  {active && (
                    <rect x={mx - 3} y={metricsY - 3} width={mw + 6} height={metricsH + 6} rx={9} fill="none" stroke={UI.primary} strokeWidth="2" />
                  )}
                  <rect x={mx} y={metricsY} width={mw} height={metricsH} rx={6} fill={UI.surface} stroke={UI.border} strokeWidth="1" />
                  <text x={mx + 12} y={metricsY + 22} fill={UI.textMuted} fontSize="11.5" fontFamily={FONT_FAMILY} fontWeight="400">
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
        const usableW = 678 - actionColW;
        const colW = Math.floor(usableW / columns.length);
        return (
          <g>
            <rect x={1} y={tableY} width={678} height={tableH} rx={6} fill={UI.surface} stroke={UI.border} strokeWidth="1" />
            <path
              d={`M 1.5 ${tableY + 6} Q 1.5 ${tableY + 0.5} 7 ${tableY + 0.5} L 673 ${tableY + 0.5} Q 678.5 ${tableY + 0.5} 678.5 ${tableY + 6} L 678.5 ${tableY + 36} L 1.5 ${tableY + 36} Z`}
              fill={UI.subtle}
            />
            <line x1={1} y1={tableY + 36} x2={679} y2={tableY + 36} stroke={UI.border} strokeWidth="1" />

            {columns.map((col, idx) => (
              <text
                key={idx}
                x={14 + idx * colW}
                y={tableY + 22.5}
                fill={UI.textMuted}
                fontSize="12.5"
                fontFamily={FONT_FAMILY}
                fontWeight="400"
              >
                {clip(col.label, Math.floor((colW - 14) / 6.8))}
              </text>
            ))}
            {hasActionCol && (
              <text x={665} y={tableY + 22.5} textAnchor="end" fill={UI.textMuted} fontSize="12.5" fontFamily={FONT_FAMILY} fontWeight="400">
                Thao tác
              </text>
            )}

            {rows.map((row, rIdx) => {
              const ry = tableY + 36 + rIdx * tableRowH;
              return (
                <g key={rIdx}>
                  {rIdx > 0 && <line x1={1} y1={ry} x2={679} y2={ry} stroke={UI.border} strokeWidth="1" />}
                  {row.cells.map((cell, cIdx) => {
                    const cx = 14 + cIdx * colW;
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
                          style={{ cursor: cell.stepIndex ? 'pointer' : 'default', outline: 'none' }}
                          onClick={() => cell.stepIndex && onSelectStep(cell.stepIndex)}
                        >
                          {active && (
                            <rect x={cx - 3} y={ry + 8} width={tw + 6} height={28} rx={7} fill="none" stroke={UI.primary} strokeWidth="2" />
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
                        style={{ cursor: cell.stepIndex ? 'pointer' : 'default', outline: 'none' }}
                        onClick={() => cell.stepIndex && onSelectStep(cell.stepIndex)}
                      >
                        {active && (
                          <rect x={cx - 4} y={ry + 9} width={textW + (cell.stepIndex ? 24 : 8)} height={26} rx={6} fill={UI.primaryBg} stroke={UI.primary} strokeWidth="1.8" />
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
                        x={666 - aw}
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
    {zoomModal}
    </>
  );
};
