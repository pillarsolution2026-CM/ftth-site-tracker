'use client';

import { useMemo, useState } from 'react';
import { elementName, plainText } from '@ftth/i18n';
import { useI18n } from '@/shared/i18n/locale-provider';
import { inListOrder, matchesSearch, type MapFeature } from '../model/map-model';

/** Elements shown in the list at once; a long drawing is narrowed by the search. */
export const LIST_LIMIT = 100;

/** An element in the list with its name as shown (ADR-091). */
export interface ListedElement {
  feature: MapFeature;
  name: string;
}

/**
 * The searchable list of elements (type and code; a route by its ends and length, ADR-091), in
 * reading order, kept in step with the map by the screen.
 */
export function useElementSearch(features: readonly MapFeature[]) {
  const { locale } = useI18n();
  const [query, setQuery] = useState('');
  const listed = useMemo(
    () =>
      inListOrder(features).map((feature): ListedElement => ({
        feature,
        name: elementName(locale, feature),
      })),
    [features, locale],
  );
  const matches = useMemo(
    () => listed.filter(({ feature, name }) => matchesSearch(feature, plainText(name), query)),
    [listed, query],
  );
  return {
    query,
    setQuery,
    total: features.length,
    matches: matches.length,
    shown: matches.slice(0, LIST_LIMIT),
  };
}
