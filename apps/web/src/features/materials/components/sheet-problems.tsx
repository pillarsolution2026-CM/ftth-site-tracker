'use client';

import type { MaterialsSheetProblem } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';

/** The rejected sheet (422 MATERIALS_SHEET), row by row; nothing was stored. */
export function SheetProblems({ problems }: { problems: readonly MaterialsSheetProblem[] }) {
  const { t } = useI18n();
  return (
    <Notice kind="error">
      <p className="m-0 font-semibold">{t('materials.sheet.problemsTitle')}</p>
      <ul aria-label={t('materials.sheet.problemsTitle')} className="my-1 ps-5">
        {problems.map((item, index) => (
          <li key={`${item.row}-${item.problem}-${index}`}>
            {item.row === 0 ? (
              t('materials.sheet.wholeFile')
            ) : (
              <Ltr>{t('materials.sheet.row', { row: item.row })}</Ltr>
            )}
            {': '}
            {t(`materials.sheet.problem.${item.problem}`)}
            {item.name ? (
              <>
                {' '}
                <bdi>({item.name})</bdi>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="m-0">{t('materials.sheet.nothingStored')}</p>
    </Notice>
  );
}
