import React, { useEffect, useState } from 'react';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { Button, Modal } from '../../custom-ui';
import {
  HelpVisualScene,
  LiveTransformSvgPreview,
  type HelpVisualLiveContext,
  type HelpVisualSceneSpec,
  type LiveTransformSvgPreviewProps,
} from './HelpVisualScene';
import {
  HELP_GUIDES,
  buildDynamicFallbackVisual,
  resolveHelpGuideForPath,
  type HelpGuideEntry,
} from './helpGuidesCatalog';

export { HELP_GUIDES, LiveTransformSvgPreview, resolveHelpGuideForPath, type HelpGuideEntry };
export type { HelpVisualLiveContext, HelpVisualSceneSpec, LiveTransformSvgPreviewProps };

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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <HelpVisualScene
            spec={resolvedVisual}
            activeStep={activeStep}
            onSelectStep={(step) => setActiveStep(step)}
            liveContext={liveContext}
            stepLabels={resolvedSteps}
          />
        </div>
      </Modal>
    </>
  );
};
