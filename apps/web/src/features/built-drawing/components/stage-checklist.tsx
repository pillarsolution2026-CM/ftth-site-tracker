'use client';

import type { ShownStage } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { useI18n } from '@/shared/i18n/locale-provider';
import { stageRows, stageState } from '../model/checklist-model';

export interface StageChecklistProps {
  /** The two stages of the element (or of its way from the cabinet); null = nothing to do there. */
  civil: ShownStage | null;
  installation: ShownStage | null;
  /** The name of the element a step is on (the bundle, the single, a shared stretch). */
  nameOf?: (elementId: string) => string;
  /** The element the list is of: steps on it are not named again. */
  elementId?: string;
  /** A box's or ring's list is its way: «من الكابينة إلى …». */
  pathName?: string | null;
  /** The title «ما المتبقي؟» above the list; off where the page already has it as a section title. */
  heading?: boolean;
}

function Stage({
  stage,
  title,
  nameOf,
  elementId,
}: {
  stage: ShownStage;
  title: string;
  nameOf: (elementId: string) => string;
  elementId: string | undefined;
}) {
  const { t } = useI18n();
  const state = stageState(stage);
  const word =
    state === 'done'
      ? t('builtDrawing.check.done')
      : state === 'waiting'
        ? t('builtDrawing.check.doneWaiting')
        : t('builtDrawing.check.open');
  const icon = state === 'done' ? '✓' : state === 'waiting' ? '⏳' : '○';
  return (
    <section aria-label={title} data-stage-state={state} className="flex flex-col gap-1">
      <h4 className="m-0 flex flex-wrap items-center gap-2 text-base font-semibold">
        {title}
        <span className="rounded-md border border-(--color-border) px-2 py-0.5 text-sm font-normal">
          <span aria-hidden="true">{icon} </span>
          {word}
        </span>
      </h4>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {stageRows(stage).map((row) => {
          const where = row.elementId !== elementId ? nameOf(row.elementId) : '';
          return (
            <li key={row.key} data-step={row.step} data-look={row.look} className="flex gap-2">
              <span aria-hidden="true" className="w-5 shrink-0 text-center">
                {row.icon}
              </span>
              <span className="min-w-0">
                <span>{t(row.nameKey)}</span>
                {where ? (
                  <>
                    {' '}
                    <span className="text-(--color-textMuted)">
                      (<bdi>{where}</bdi>)
                    </span>
                  </>
                ) : null}
                {' — '}
                <span className="text-(--color-textMuted)">{t(row.statusKey)}</span>
                {row.left ? (
                  <>
                    {' · '}
                    <Ltr>{t(row.left.key, { value: row.left.value })}</Ltr>
                  </>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * «المتبقي»: the civil and the installation steps of an element or of a box's way from its cabinet,
 * each with ✓ / ⏳ / ○ and its word, and what is left of it. Presentational: the screen that owns
 * the state builds the stages with `buildDrawingState` (the recording screen reuses it).
 */
export function StageChecklist({
  civil,
  installation,
  nameOf = () => '',
  elementId,
  pathName = null,
  heading = true,
}: StageChecklistProps) {
  const { t } = useI18n();
  if (civil === null && installation === null) return null;
  const waitsForCivil = civil !== null && installation !== null && !civil.finished;
  return (
    <section aria-label={t('builtDrawing.check.title')} className="flex flex-col gap-3">
      {heading ? (
        <h3 className="m-0 text-lg font-semibold">{t('builtDrawing.check.title')}</h3>
      ) : null}
      {pathName ? <p className="m-0">{t('builtDrawing.check.path', { name: pathName })}</p> : null}
      {civil ? (
        <Stage
          stage={civil}
          title={t('builtDrawing.check.civil')}
          nameOf={nameOf}
          elementId={elementId}
        />
      ) : null}
      {installation ? (
        <Stage
          stage={installation}
          title={t('builtDrawing.check.installation')}
          nameOf={nameOf}
          elementId={elementId}
        />
      ) : null}
      {waitsForCivil ? (
        <p className="m-0 text-(--color-textMuted)">{t('builtDrawing.check.afterCivil')}</p>
      ) : null}
    </section>
  );
}
