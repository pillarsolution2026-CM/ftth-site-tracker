'use client';

import type { AsBuiltEditDetail } from '@ftth/shared';
import { useI18n } from '@/shared/i18n/locale-provider';
import { changeLines, convertFrom } from '../model/data-edit';
import { FEATURE_TYPE_LABEL } from '../model/review-model';

const FIELD_LABEL = {
  code: 'elementChange.code',
  kind: 'elementChange.kind',
  status: 'elementChange.status',
} as const;

/**
 * What an edit of the element's data says (ADR-097): the box that becomes a ring («was / now»), and
 * each changed field with its old value beside the new one. Cancel and restore say it in the
 * tool's own name and on the drawing, so they have no section here.
 */
export function DataEditSection({ detail }: { detail: AsBuiltEditDetail }) {
  const { t } = useI18n();
  const { edit } = detail;
  if (edit.kind === 'convert' && edit.convertTo !== null) {
    return (
      <section aria-label={t('asbuiltReview.detail.changes')} className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{t('asbuiltReview.detail.changes')}</h2>
        <p className="m-0" data-testid="convert-change">
          <span>
            {t('elementChange.from', {
              value: t(FEATURE_TYPE_LABEL[convertFrom(edit.convertTo)]),
            })}
          </span>
          <span aria-hidden="true"> → </span>{' '}
          <strong>{t('elementChange.to', { value: t(FEATURE_TYPE_LABEL[edit.convertTo]) })}</strong>
        </p>
      </section>
    );
  }
  if (edit.kind !== 'change') return null;
  const lines = changeLines(detail);
  return (
    <section aria-label={t('asbuiltReview.detail.changes')} className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{t('asbuiltReview.detail.changes')}</h2>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {lines.map((line) => (
          <li key={line.field} data-testid={`change-${line.field}`}>
            <span className="font-semibold">{t(FIELD_LABEL[line.field])}: </span>
            <span>
              {t('elementChange.from', {
                value:
                  line.wasKey !== null
                    ? t(line.wasKey)
                    : (line.was ?? t('asbuiltReview.detail.notRecorded')),
              })}
            </span>
            <span aria-hidden="true"> → </span>{' '}
            <strong>
              {t('elementChange.to', {
                value: line.nowKey !== null ? t(line.nowKey) : line.now,
              })}
            </strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
