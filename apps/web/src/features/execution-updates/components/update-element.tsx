'use client';

import { elementName } from '@ftth/i18n';
import type { UpdateListItem } from '@ftth/shared';
import { useI18n } from '@/shared/i18n/locale-provider';
import { updateElementLabelKey } from '../model/update-display';

/**
 * The element of an update by its name (ADR-091: «بوكس 1-4/3», a route by its ends and length);
 * «التخطيط» when it was recorded on the drawing (no element).
 */
export function UpdateElement({
  update,
}: {
  update: Pick<UpdateListItem, 'featureId' | 'featureType' | 'featureCode'> &
    Partial<Pick<UpdateListItem, 'featureLengthM' | 'routeEnds'>>;
}) {
  const { t, locale } = useI18n();
  if (update.featureId === null || update.featureType === null) {
    return <span>{t(updateElementLabelKey(update))}</span>;
  }
  return (
    <span>
      {elementName(locale, {
        type: update.featureType,
        code: update.featureCode,
        lengthM: update.featureLengthM,
        routeEnds: update.routeEnds,
      })}
    </span>
  );
}
