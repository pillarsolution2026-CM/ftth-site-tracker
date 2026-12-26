'use client';

import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useElementSearch, LIST_LIMIT } from '../hooks/use-element-search';
import type { MapDrawing } from '@/features/built-drawing/model/map-drawing';
import type { DrawingBackground } from '../model/drawing-background';
import type { MapFeature } from '../model/map-model';
import { ElementMap } from './element-map';

interface Props {
  features: readonly MapFeature[];
  selectedId: string | null;
  planningSelected: boolean;
  onPick: (feature: MapFeature) => void;
  onPlanning: () => void;
  /** The drawing under the map (as the CAD screen draws it); null: the elements alone. */
  background?: DrawingBackground | null;
  /** The drawing as it stands (ADR-097); null: the map draws as before. */
  drawing?: MapDrawing | null;
}

/** The map and the searchable list, both picking the same element; plus the «التخطيط» button. */
export function ElementSection({
  features,
  selectedId,
  planningSelected,
  onPick,
  onPlanning,
  background = null,
  drawing = null,
}: Props) {
  const { t } = useI18n();
  const search = useElementSearch(features);
  // A pick from the list asks the map to zoom to the element (user test item 37).
  const [focus, setFocus] = useState<{ id: string; seq: number } | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant={planningSelected ? 'primary' : 'outline'}
          aria-pressed={planningSelected}
          onClick={onPlanning}
        >
          {t('field.update.groups.planning')}
        </Button>
        <span className="text-sm">{t('recording.element.planningHint')}</span>
      </div>
      {features.length === 0 ? (
        <p className="m-0">{t('recording.element.none')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ElementMap
            features={features}
            selectedId={selectedId}
            onPick={onPick}
            background={background}
            drawing={drawing}
            focus={focus}
          />
          <div className="flex flex-col gap-2">
            <Input
              id="record-element-search"
              type="search"
              label={t('recording.element.search')}
              value={search.query}
              onChange={(event) => search.setQuery(event.target.value)}
            />
            <p className="m-0 text-sm" role="status">
              {t('recording.element.listCount', {
                shown: search.shown.length,
                total: search.matches,
              })}
            </p>
            {search.matches === 0 ? <p className="m-0">{t('recording.element.noMatch')}</p> : null}
            <ul
              className="m-0 max-h-72 list-none overflow-y-auto p-0"
              aria-label={t('recording.element.list')}
            >
              {search.shown.map(({ feature, name }) => {
                const selected = feature.id === selectedId;
                return (
                  <li key={feature.id}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setFocus((last) => ({ id: feature.id, seq: (last?.seq ?? 0) + 1 }));
                        onPick(feature);
                      }}
                      className={
                        'flex min-h-11 w-full items-center gap-2 rounded-md border px-3 text-start ' +
                        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ' +
                        (selected
                          ? 'border-(--color-brand) bg-(--color-brand) text-(--color-brandContrast)'
                          : 'border-transparent hover:border-(--color-border)')
                      }
                    >
                      <span aria-hidden="true">{selected ? '✓' : '○'}</span>
                      <span className="font-semibold">{name}</span>
                      {feature.design ? (
                        <span className="text-sm">({t('recording.element.asBuilt')})</span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            {search.matches > LIST_LIMIT ? (
              <p className="m-0 text-sm">{t('recording.element.refine', { count: LIST_LIMIT })}</p>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
