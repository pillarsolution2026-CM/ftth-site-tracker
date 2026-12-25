'use client';

import { elementName, type Locale } from '@ftth/i18n';
import type { UpdateListItem } from '@ftth/shared';
import { useI18n } from '@/shared/i18n/locale-provider';
import { updateElementLabelKey } from '../model/update-display';

type ElementOfUpdate = Pick<UpdateListItem, 'featureId' | 'featureType' | 'featureCode'> &
  Partial<Pick<UpdateListItem, 'featureLengthM' | 'routeEnds'>>;

/**
 * The element of an update by its name (ADR-091: «بوكس 1-4/3», a route by its ends and length);
 * «التخطيط» when it was recorded on the drawing (no element).
 */
export function updateElementText(
  update: ElementOfUpdate,
  t: ReturnType<typeof useI18n>['t'],
  locale: Locale,
): string {
  if (update.featureId === null || update.featureType === null) {
    return t(updateElementLabelKey(update));
  }
  return elementName(locale, {
    type: update.featureType,
    code: update.featureCode,
    lengthM: update.featureLengthM,
    routeEnds: update.routeEnds,
  });
}

export function UpdateElement({ update }: { update: ElementOfUpdate }) {
  const { t, locale } = useI18n();
  return <span>{updateElementText(update, t, locale)}</span>;
}
