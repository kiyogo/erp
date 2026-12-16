import React, { useEffect, useState } from 'react';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { Button, Modal } from '../../custom-ui';
import {
  HelpVisualScene,
  type HelpVisualLiveContext,
  type HelpVisualSceneSpec,
} from './HelpVisualScene';
import {
  HELP_GUIDES,
  buildDynamicFallbackVisual,
  resolveHelpGuideForPath,
  type HelpGuideEntry,
} from './helpGuidesCatalog';

export { HELP_GUIDES, resolveHelpGuideForPath, type HelpGuideEntry };
export type { HelpVisualLiveContext, HelpVisualSceneSpec };

export interface HelpGuideButtonProps {
  guideKey?: string;
  title?: string;
  summary?: string;
  steps?: string[];
  label?: string;
  visual?: HelpVisualSceneSpec;
  liveContext?: HelpVisualLiveContext;
  triggerVariant?: 'default' | 'titlebar';
}

export const HelpGuideButton: React.FC<HelpGuideButtonProps> = ({
  guideKey,
  title,
  summary,
  steps,
  label,
  visual,
  liveContext,
  triggerVariant = 'default',
}) => {
  const [open, setOpen] = useState(false);
  const [activeStep, setActiveStep] = useState(1);

  const preset = guideKey ? HELP_GUIDES[guideKey] : undefined;
  const resolvedTitle = title || preset?.title || 'Hướng dẫn nhanh';
  const resolvedSummary = summary || preset?.summary || '';
  const resolvedSteps = steps && steps.length > 0 ? steps : (preset?.steps || []);
  const resolvedVisual =
    visual
    || preset?.visual
    || buildDynamicFallbackVisual(resolvedTitle, resolvedSummary, resolvedSteps, liveContext);

  useEffect(() => {
    if (open) setActiveStep(1);
  }, [open, guideKey]);

  if (!resolvedSummary && resolvedSteps.length === 0 && !resolvedVisual) return null;

  return (
    <>
      {triggerVariant === 'titlebar' ? (
        <button
          type="button"
          className="kiyovn-os-caption-btn"
          aria-label={`Hướng dẫn: ${resolvedTitle}`}
          title={`Hướng dẫn: ${resolvedTitle}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
        >
          <QuestionCircleOutlined style={{ fontSize: 13 }} />
        </button>
      ) : (
        <Button
          htmlType="button"
          className={label ? undefined : 'ant-btn-square-icon'}
          icon={<QuestionCircleOutlined />}
          aria-label={`Hướng dẫn: ${resolvedTitle}`}
          title={`Hướng dẫn: ${resolvedTitle}`}
          onClick={(e: any) => {
            e?.stopPropagation?.();
            setOpen(true);
          }}
        >
          {label || null}
        </Button>
      )}
      <Modal
        open={open}
        title={resolvedTitle}
        width={740}
        onCancel={() => setOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setOpen(false)}>
              Đã hiểu
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13.5, color: 'var(--text-primary, #0F172A)', lineHeight: 1.55 }}>
          {resolvedSummary && (
            <div style={{ color: 'var(--text-secondary, #334155)' }}>{resolvedSummary}</div>
          )}

          <HelpVisualScene
            spec={resolvedVisual}
            activeStep={activeStep}
            onSelectStep={(step) => setActiveStep(step)}
            liveContext={liveContext}
          />

          {resolvedSteps.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {resolvedSteps.map((step, idx) => {
                const stepNum = idx + 1;
                const selected = activeStep === stepNum;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveStep(stepNum)}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      width: '100%',
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 6,
                      border: selected ? '1px solid #009688' : '1px solid transparent',
                      background: selected ? '#F0FDFA' : 'transparent',
                      color: selected ? '#0F172A' : 'var(--text-secondary, #334155)',
                      font: 'inherit',
                      fontSize: 13.5,
                      lineHeight: 1.45,
                      cursor: 'pointer',
                    }}
                  >
                    <span
                      style={{
                        width: 22,
                        height: 22,
                        minWidth: 22,
                        borderRadius: '50%',
                        background: selected ? '#009688' : '#E2E8F0',
                        color: selected ? '#FFFFFF' : '#475569',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12,
                      }}
                    >
                      {stepNum}
                    </span>
                    <span>{step}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
};
