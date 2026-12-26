'use client';

import Link from 'next/link';
import type { ClientWarning } from '@ftth/shared';
import { renderMessage } from '@/features/installed-materials/model/installed-materials-model';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/form-controls';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { Problem } from '../model/recording-rules';
import type { SubmitResult } from '../hooks/use-recording-submit';

export interface ReviewSummary {
  element: string;
  activity: string | null;
  date: string;
  lineCount: number;
  photoCount: number;
}

interface Props {
  summary: ReviewSummary;
  problems: readonly Problem[];
  /** Item code of each row, for the problems that are on one. */
  lineLabels: Readonly<Record<string, string>>;
  warnings: readonly ClientWarning[];
  gpsWarningDistanceM: number;
  acknowledged: boolean;
  saving: boolean;
  /** A save was tried while something blocked it: the problems are shown strongly. */
  attempted: boolean;
  result: SubmitResult | null;
  updatesHref: string;
  onAcknowledge: () => void;
  onSave: () => void;
}

function Result({ result, updatesHref }: { result: SubmitResult; updatesHref: string }) {
  const { t } = useI18n();
  switch (result.kind) {
    case 'sent':
      return (
        <Notice kind="success">
          <span data-result="sent">{t('recording.result.sent')}</span>{' '}
          <Link href={updatesHref} className="text-(--color-link) underline">
            {t('recording.result.viewUpdates')}
          </Link>
        </Notice>
      );
    case 'queued':
      return (
        <Notice kind="warning">
          <span data-result="queued">
            {t('recording.result.queued', { reason: renderMessage(t, result.message) })}
          </span>
        </Notice>
      );
    case 'failed':
      return (
        <Notice kind="error">
          <span data-result="failed">
            {t('recording.result.failed', { message: renderMessage(t, result.message) })}
          </span>
        </Notice>
      );
    case 'rejected':
      return (
        <Notice kind="error">
          <span data-result="rejected" data-rejection={result.view.code}>
            {t('recording.result.rejected', { message: renderMessage(t, result.view.message) })}
          </span>
        </Notice>
      );
    case 'invalid':
      return <Notice kind="error">{t('recording.result.invalid')}</Notice>;
    case 'storage':
      return <Notice kind="error">{t('recording.result.storage')}</Notice>;
  }
}

/** What will be saved, the warnings to accept, what blocks, and the save button. */
export function ReviewSection(props: Props) {
  const { t } = useI18n();
  const { summary } = props;
  const blocked = props.problems.length > 0;
  return (
    <div className="flex flex-col gap-3">
      <dl className="m-0 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <dt className="text-sm font-medium">{t('recording.review.element')}</dt>
          <dd className="m-0">{summary.element}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium">{t('recording.review.activity')}</dt>
          <dd className="m-0">{summary.activity ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium">{t('field.update.workDate.label')}</dt>
          <dd className="m-0">
            <Ltr>{summary.date}</Ltr>
          </dd>
        </div>
        <div>
          <dt className="text-sm font-medium">{t('recording.review.counts')}</dt>
          <dd className="m-0">
            {t('field.update.summaryLines', { count: summary.lineCount })}
            {' · '}
            {t('field.update.summaryPhotos', { count: summary.photoCount })}
          </dd>
        </div>
      </dl>
      {blocked ? (
        <Notice kind={props.attempted ? 'error' : 'warning'} live={props.attempted}>
          <p className="m-0 font-semibold">{t('recording.review.blocked')}</p>
          <ul className="m-0 list-disc ps-5" data-problems>
            {props.problems.map((problem) => (
              <li key={`${problem.code}-${problem.lineKey ?? ''}`} data-problem={problem.code}>
                {problem.lineKey && props.lineLabels[problem.lineKey] ? (
                  <>
                    <Ltr>{props.lineLabels[problem.lineKey]}</Ltr>:{' '}
                  </>
                ) : null}
                {problem.code === 'PART_REQUIRED'
                  ? t('executedPart.required')
                  : t(`recording.problems.${problem.code}`)}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {props.warnings.length > 0 ? (
        <Notice kind="warning">
          <p className="m-0 font-semibold">{t('recording.review.warnings')}</p>
          <ul className="m-0 list-disc ps-5" data-warnings>
            {props.warnings.map((warning) => (
              <li key={warning} data-warning={warning}>
                {t(`field.warnings.${warning}`, { distance: props.gpsWarningDistanceM })}
              </li>
            ))}
          </ul>
          <Checkbox
            id="record-acknowledge"
            label={t('recording.review.acknowledge')}
            checked={props.acknowledged}
            onChange={props.onAcknowledge}
          />
        </Notice>
      ) : null}
      <div>
        <Button onClick={props.onSave} disabled={props.saving}>
          {props.saving ? t('recording.review.saving') : t('recording.review.save')}
        </Button>
      </div>
      {props.result ? <Result result={props.result} updatesHref={props.updatesHref} /> : null}
    </div>
  );
}
