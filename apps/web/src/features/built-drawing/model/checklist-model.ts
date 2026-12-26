import type { MessageKey } from '@ftth/i18n';
import type { ShownStage, StageStep, StepLook } from '@ftth/shared';

/**
 * The checklist «المتبقي» (ADR-097): every step of a stage with ✓ done, ⏳ done but waiting for
 * review, ○ open, and what is left of it where it can be counted. Shared by the As-Built panel
 * and the recording screen.
 */
export interface ChecklistRow {
  key: string;
  step: StageStep;
  elementId: string;
  look: StepLook;
  icon: '✓' | '⏳' | '○';
  nameKey: MessageKey;
  statusKey: MessageKey;
  /** What is left, ready to print; null = nothing countable. */
  left: { key: MessageKey; value: string } | null;
}

/** Steps that count metres; CONNECTOR and END_CAPS count pieces. */
const METRE_STEPS: ReadonlySet<StageStep> = new Set([
  'BUNDLE_LAYING',
  'BUNDLE_DIG',
  'SHARED_DIG',
  'SINGLE_LAYING',
  'SINGLE_DIG',
  'LAYING',
]);
const COUNT_STEPS: ReadonlySet<StageStep> = new Set(['CONNECTOR', 'END_CAPS']);

const ICON: Record<StepLook, ChecklistRow['icon']> = { done: '✓', waiting: '⏳', open: '○' };
const STATUS: Record<StepLook, MessageKey> = {
  done: 'builtDrawing.check.done',
  waiting: 'builtDrawing.check.doneWaiting',
  open: 'builtDrawing.check.open',
};

export function stageRows(stage: ShownStage | null): ChecklistRow[] {
  if (stage === null) return [];
  return stage.steps.map((step) => {
    const countable = step.look === 'open' && step.left !== null;
    return {
      key: `${step.step}:${step.elementId}`,
      step: step.step,
      elementId: step.elementId,
      look: step.look,
      icon: ICON[step.look],
      nameKey: `builtDrawing.check.step.${step.step}`,
      statusKey: STATUS[step.look],
      left:
        countable && METRE_STEPS.has(step.step)
          ? { key: 'builtDrawing.check.leftMetres', value: step.left as string }
          : countable && COUNT_STEPS.has(step.step)
            ? { key: 'builtDrawing.check.leftCount', value: step.left as string }
            : null,
    };
  });
}

/** The state of a whole stage: finished and accepted, finished and waiting, or open. */
export function stageState(stage: ShownStage): 'done' | 'waiting' | 'open' {
  return !stage.finished ? 'open' : stage.accepted ? 'done' : 'waiting';
}
