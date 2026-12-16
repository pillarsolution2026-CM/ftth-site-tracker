'use client';

import { ltr } from '@ftth/i18n';
import { useI18n } from '@/shared/i18n/locale-provider';
import { TONE_CLASS } from '@/shared/ui/status-pill';
import { useDrawingProblems } from '../api/queries';
import { splitProblems } from '../model/problem-detail';

/** `count` is the full number of places (items stop at MAX_PROBLEM_ITEMS). */
const places = (problems: readonly { count: number }[]) =>
  problems.reduce((sum, problem) => sum + problem.count, 0);

/** Two plain counts above the drawing: what blocks publishing, and what is only a warning. */
export function ProblemsSummary({
  projectId,
  revisionId,
  enabled,
}: {
  projectId: string;
  revisionId: string;
  enabled: boolean;
}) {
  const { t } = useI18n();
  const query = useDrawingProblems(projectId, revisionId, enabled);
  if (!query.data) return null;
  const { blocking, warnings } = splitProblems(query.data.items);
  const errors = places(blocking);
  const notes = places(warnings);
  return (
    <section aria-label={t('designPage.problems.title')} className="grid gap-3 sm:grid-cols-2">
      <p
        data-severity="error"
        className={`m-0 flex min-h-14 items-center gap-3 rounded-lg px-4 py-2 font-semibold ring-1 ring-inset ${
          errors > 0 ? TONE_CLASS.danger : TONE_CLASS.success
        }`}
      >
        <span aria-hidden="true" className="text-2xl">
          {errors > 0 ? '⛔' : '✅'}
        </span>
        {errors > 0
          ? t('designPage.problems.blocking', { n: ltr(errors) })
          : t('designPage.problems.none')}
      </p>
      {notes > 0 ? (
        <p
          data-severity="warning"
          className={`m-0 flex min-h-14 items-center gap-3 rounded-lg px-4 py-2 font-semibold ring-1 ring-inset ${TONE_CLASS.progress}`}
        >
          <span aria-hidden="true" className="text-2xl">
            ⚠
          </span>
          {t('designPage.problems.warnings', { n: ltr(notes) })}
        </p>
      ) : null}
    </section>
  );
}
