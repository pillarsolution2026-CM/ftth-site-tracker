'use client';

import {
  canFinish,
  type DrawingState,
  type ElementStage,
  type ElementStageTick,
} from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/form-controls';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDateTime } from '@/shared/lib/format';
import { tickOf } from '../model/element-ops';
import { StageChecklist } from '@/features/built-drawing/components/stage-checklist';

const TICK_STEP = { civil: 'TICK_CIVIL', installation: 'TICK_INSTALLATION' } as const;
const STAGES: readonly ElementStage[] = ['civil', 'installation'];

export interface ElementFinishProps {
  elementId: string;
  isRoute: boolean;
  state: DrawingState;
  ticks: readonly ElementStageTick[];
  nameOf: (elementId: string) => string;
  busy: boolean;
  onFinish: (stage: ElementStage, finished: boolean) => void;
  onSharedDig: (shared: boolean) => void;
}

/**
 * «المتبقي» of the picked element and «هل اكتمل؟» (ADR-097): a button for each stage the element
 * ticks (enabled when only the tick is left), who ticked and when, and «تراجع عن الاكتمال». A
 * route may say its digging is shared with another route.
 */
export function ElementFinish(props: ElementFinishProps) {
  const { t, locale } = useI18n();
  const { elementId, state, ticks } = props;
  const element = state.elements.get(elementId);
  const shown = state.paths.get(elementId) ?? element ?? null;
  const asked = STAGES.filter((stage) => {
    const steps = element?.[stage]?.steps ?? [];
    return steps.some((step) => step.step === TICK_STEP[stage]) || tickOf(ticks, elementId, stage);
  });
  const civilTick = tickOf(ticks, elementId, 'civil');
  return (
    <div className="flex flex-col gap-4" data-element-finish>
      {shown ? (
        <StageChecklist
          civil={shown.civil}
          installation={shown.installation}
          nameOf={props.nameOf}
          elementId={elementId}
          heading={false}
        />
      ) : null}
      {asked.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h3 className="m-0 text-base font-semibold">{t('elementFinish.title')}</h3>
          {asked.map((stage) => {
            const tick = tickOf(ticks, elementId, stage);
            const ready = canFinish(state, elementId, stage);
            return (
              <div key={stage} className="flex flex-col gap-1" data-finish-stage={stage}>
                {tick?.finished ? (
                  <>
                    <p className="m-0 font-semibold">
                      <span aria-hidden="true">✓</span> {t(`elementFinish.${stage}`)}
                    </p>
                    <p className="m-0 text-sm" data-tick-by>
                      {t('elementFinish.by', {
                        name: tick.byName,
                        time: formatDateTime(tick.at, locale),
                      })}
                    </p>
                    <div>
                      <Button
                        variant="outline"
                        disabled={props.busy}
                        onClick={() => props.onFinish(stage, false)}
                      >
                        {t('elementFinish.undo')}
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <Button
                        disabled={props.busy || !ready}
                        onClick={() => props.onFinish(stage, true)}
                      >
                        {t(`elementFinish.${stage}`)}
                      </Button>
                    </div>
                    {!ready ? <p className="m-0 text-sm">{t('elementFinish.notReady')}</p> : null}
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
      {props.isRoute ? (
        <div className="flex flex-col gap-1">
          <Checkbox
            id="element-shared-dig"
            label={t('elementFinish.sharedDig')}
            checked={civilTick?.sharedDig ?? false}
            disabled={props.busy}
            onChange={(event) => props.onSharedDig(event.target.checked)}
          />
          <p className="m-0 text-sm">{t('elementFinish.sharedDigHint')}</p>
        </div>
      ) : null}
    </div>
  );
}
