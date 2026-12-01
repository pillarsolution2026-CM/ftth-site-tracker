'use client';

import { useEffect } from 'react';
import { Button } from '@/shared/ui/button';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useMapViewport } from '../hooks/use-map-viewport';
import {
  pathData,
  toScreen,
  visibleFeatures,
  type MapFeature,
  type Viewport,
} from '../model/map-model';

interface Props {
  features: readonly MapFeature[];
  selectedId: string | null;
  onPick: (feature: MapFeature) => void;
}

/** A point is drawn with a shape per type, so the type is not carried by colour alone. */
function PointMark({
  feature,
  vp,
  selected,
}: {
  feature: MapFeature;
  vp: Viewport;
  selected: boolean;
}) {
  if (feature.geometry.type !== 'Point') return null;
  const { sx, sy } = toScreen(vp, feature.geometry.coordinates[0], feature.geometry.coordinates[1]);
  const r = selected ? 9 : 6;
  const common = {
    fill: selected ? 'var(--color-brand)' : 'var(--color-text)',
    stroke: 'var(--color-surface)',
    strokeWidth: 1.5,
  };
  switch (feature.type) {
    case 'cabinet':
      return <rect x={sx - r} y={sy - r} width={2 * r} height={2 * r} {...common} />;
    case 'box':
      return (
        <polygon
          points={`${sx},${sy - r - 2} ${sx + r + 2},${sy} ${sx},${sy + r + 2} ${sx - r - 2},${sy}`}
          {...common}
        />
      );
    case 'joint':
      return (
        <polygon
          points={`${sx},${sy - r - 1} ${sx + r + 1},${sy + r} ${sx - r - 1},${sy + r}`}
          {...common}
        />
      );
    default:
      return <circle cx={sx} cy={sy} r={r} {...common} />;
  }
}

function Feature({
  feature,
  vp,
  selected,
}: {
  feature: MapFeature;
  vp: Viewport;
  selected: boolean;
}) {
  const route = feature.geometry.type === 'LineString';
  return (
    <g data-feature={feature.id} data-selected={selected ? 'true' : undefined}>
      {feature.design ? (
        <path
          d={pathData(feature.design, vp)}
          fill="none"
          stroke="var(--color-border)"
          strokeWidth={2}
          strokeDasharray="6 4"
        />
      ) : null}
      {route ? (
        <path
          d={pathData(feature.geometry, vp)}
          fill="none"
          stroke={selected ? 'var(--color-brand)' : 'var(--color-text)'}
          strokeWidth={selected ? 5 : 2}
          strokeDasharray={feature.type === 'ring' ? '2 3' : undefined}
          opacity={selected ? 1 : 0.75}
        />
      ) : (
        <PointMark feature={feature} vp={vp} selected={selected} />
      )}
    </g>
  );
}

/**
 * The elements of the drawing on an SVG (project-CRS metres; never WGS 84): drag to pan, wheel or
 * pinch to zoom, click or tap to pick; arrow keys and + / − work when it has focus. The approved
 * As-Built position is drawn over the dashed design where there is one.
 */
export function ElementMap({ features, selectedId, onPick }: Props) {
  const { t } = useI18n();
  const map = useMapViewport(features, (feature) => feature && onPick(feature));
  const { reveal } = map;

  useEffect(() => {
    const selected = features.find((feature) => feature.id === selectedId);
    if (selected) reveal(selected);
  }, [selectedId, features, reveal]);

  const shown = visibleFeatures(features, map.viewport);
  // The selected element is drawn last so it is never hidden under another.
  const ordered = [...shown].sort(
    (a, b) => Number(a.id === selectedId) - Number(b.id === selectedId),
  );
  const selected = features.find((feature) => feature.id === selectedId);
  return (
    <div className="flex flex-col gap-2">
      <div
        ref={map.container}
        role="group"
        tabIndex={0}
        aria-label={t('recording.element.mapLabel')}
        className="relative h-80 w-full touch-none overflow-hidden rounded-md border border-(--color-border) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) sm:h-96"
        data-element-map
        {...map.handlers}
      >
        <svg
          width={map.size.width}
          height={map.size.height}
          viewBox={`0 0 ${map.size.width} ${map.size.height}`}
          className="block"
          aria-hidden="true"
          data-testid="element-map-svg"
        >
          {ordered.map((feature) => (
            <Feature
              key={feature.id}
              feature={feature}
              vp={map.viewport}
              selected={feature.id === selectedId}
            />
          ))}
          {selected ? (
            <text
              x={toScreen(map.viewport, ...firstPoint(selected)).sx + 10}
              y={toScreen(map.viewport, ...firstPoint(selected)).sy - 10}
              fontSize={13}
              fontWeight={700}
              fill="var(--color-text)"
              stroke="var(--color-surface)"
              strokeWidth={3}
              paintOrder="stroke"
              direction="ltr"
            >
              {selected.code ?? t(`featureType.${selected.type}`)}
            </text>
          ) : null}
        </svg>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={map.zoomIn} aria-label={t('recording.element.zoomIn')}>
          +
        </Button>
        <Button variant="outline" onClick={map.zoomOut} aria-label={t('recording.element.zoomOut')}>
          −
        </Button>
        <Button variant="outline" onClick={map.fit}>
          {t('recording.element.fit')}
        </Button>
        <span className="text-sm">{t('recording.element.mapHelp')}</span>
      </div>
    </div>
  );
}

function firstPoint(feature: MapFeature): [number, number] {
  const coordinates =
    feature.geometry.type === 'Point'
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates;
  const middle = coordinates[Math.floor(coordinates.length / 2)] ?? [0, 0];
  return [middle[0], middle[1]];
}
