'use client';

import type { ShownStage, ShownStep, StepLook } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { useI18n } from '@/shared/i18n/locale-provider';

/** A mark and a word for every step, so the state is never carried by colour alone. */
const MARK: Record<StepLook, string> = { done: '✓', waiting: '⏳', open: '○' };

export interface StageChecklistProps {
  civil: ShownStage | null;
  installation: ShownStage | null;
  /** The name of an element of the steps (a route, a box), as shown on the page. */
  nameOf: (elementId: string) => string;
  /** The element the checklist is for: its own steps do not repeat its name. */
  elementId?: string;
}

/** What is left of a step: metres, or a count for the end caps of the spares. */
function Left({ step }: { step: ShownStep }) {
  const { t } = useI18n();
  if (step.look !== 'open' || step.left === null) return null;
  return (
    <span className="text-sm">
      {' · '}
      {step.step === 'END_CAPS'
        ? t('builtDrawing.check.leftCount', { value: step.left })
        : t('builtDrawing.check.leftMetres', { value: step.left })}
    </span>
  );
}

function Stage({
  kind,
  stage,
  nameOf,
  elementId,
  afterCivil,
}: {
  kind: 'civil' | 'installation';
  stage: ShownStage;
  nameOf: StageChecklistProps['nameOf'];
  elementId: string | undefined;
  afterCivil: boolean;
}) {
  const { t } = useI18n();
  const look: StepLook = !stage.finished ? 'open' : stage.accepted ? 'done' : 'waiting';
  const word = look === 'open' ? 'open' : look === 'done' ? 'done' : 'doneWaiting';
  return (
    <section
      className="flex flex-col gap-1"
      aria-label={t(`builtDrawing.check.${kind}`)}
      data-stage={kind}
      data-stage-look={look}
    >
      <h4 className="m-0 text-base font-semibold">
        <span aria-hidden="true">{MARK[look]}</span> {t(`builtDrawing.check.${kind}`)}
        {' · '}
        {t(`builtDrawing.check.${word}`)}
      </h4>
      {afterCivil && look !== 'done' ? (
        <p className="m-0 text-sm">{t('builtDrawing.check.afterCivil')}</p>
      ) : null}
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {stage.steps.map((step) => (
          <li key={`${step.step}:${step.elementId}`} data-step={step.step} data-look={step.look}>
            <span aria-hidden="true">{MARK[step.look]}</span>{' '}
            {t(`builtDrawing.check.step.${step.step}`)}
            {step.elementId !== elementId ? (
              <>
                {' '}
                <Ltr>{nameOf(step.elementId)}</Ltr>
              </>
            ) : null}
            <Left step={step} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * «المتبقي»: the civil and the installation steps of an element with their state (✓ done and
 * accepted, ⏳ done and waiting for review, ○ open) and what is left of each. Installations are
 * never finished before civil.
 */
export function StageChecklist({ civil, installation, nameOf, elementId }: StageChecklistProps) {
  if (civil === null && installation === null) return null;
  return (
    <div className="flex flex-col gap-3" data-stage-checklist>
      {civil ? (
        <Stage
          kind="civil"
          stage={civil}
          nameOf={nameOf}
          elementId={elementId}
          afterCivil={false}
        />
      ) : null}
      {installation ? (
        <Stage
          kind="installation"
          stage={installation}
          nameOf={nameOf}
          elementId={elementId}
          afterCivil={civil !== null && !civil.finished}
        />
      ) : null}
    </div>
  );
}
