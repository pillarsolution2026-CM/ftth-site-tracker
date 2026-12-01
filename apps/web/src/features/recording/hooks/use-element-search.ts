'use client';

import { useMemo, useState } from 'react';
import { useI18n } from '@/shared/i18n/locale-provider';
import { matchesSearch, type MapFeature } from '../model/map-model';

/** Elements shown in the list at once; a long drawing is narrowed by the search. */
export const LIST_LIMIT = 100;

/** The searchable list of elements (code, type), kept in step with the map by the screen. */
export function useElementSearch(features: readonly MapFeature[]) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const matches = useMemo(
    () =>
      features.filter((feature) => matchesSearch(feature, t(`featureType.${feature.type}`), query)),
    [features, query, t],
  );
  return {
    query,
    setQuery,
    total: features.length,
    matches: matches.length,
    shown: matches.slice(0, LIST_LIMIT),
  };
}
