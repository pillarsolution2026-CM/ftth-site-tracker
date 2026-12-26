'use client';

import { elementName } from '@ftth/i18n';
import type { CertificateStageReadiness } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { useI18n } from '@/shared/i18n/locale-provider';
import { leftList } from '../model/readiness-model';

/**
 * What is left before a stage is finished: the step in words, the element's name and what is left
 * of it; the rest as «و{n} غيرها». The same words as the As-Built checklist.
 */
export function LeftList({
  readiness,
  label,
  id,
}: {
  readiness: Pick<CertificateStageReadiness, 'holding' | 'holdingCount'>;
  label?: string | undefined;
  id?: string | undefined;
}) {
  const { t, locale } = useI18n();
  const { lines, more } = leftList(readiness);
  if (lines.length === 0 && more === 0) {
    return (
      <p id={id} className="m-0 text-sm" data-not-in-drawing>
        {t('certificates.picker.notInDrawing')}
      </p>
    );
  }
  return (
    <ul id={id} className="m-0 list-none p-0 ps-2 text-sm" aria-label={label}>
      {lines.map((line) => (
        <li key={line.key}>
          {t(line.stepKey)} ·{' '}
          {elementName(locale, { type: line.featureType, code: line.featureCode })}
          {line.left ? (
            <>
              {' '}
              · <Ltr>{t(line.left.key, { value: line.left.value })}</Ltr>
            </>
          ) : null}
        </li>
      ))}
      {more > 0 ? <li>{t('certificates.picker.leftMore', { count: more })}</li> : null}
    </ul>
  );
}
