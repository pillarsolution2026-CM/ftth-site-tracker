'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/shared/ui/button';
import { BuiltSurface } from '@/features/built-drawing/components/built-surface';
import type { MapDrawing } from '@/features/built-drawing/model/map-drawing';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useMapViewport } from '../hooks/use-map-viewport';
import {
  backgroundTransform,
  MAP_BG,
  visibleChunks,
  visibleTexts,
  type DrawingBackground,
} from '../model/drawing-background';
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
  /** The drawing itself under the elements; null: the elements alone, on the same black. */
  background?: DrawingBackground | null;
  /**
   * The drawing as it stands (ADR-097): executed parts strong, the rest faint, moved, cancelled and
   * new elements and what waits for review marked. Null: the map draws as before.
   */
  drawing?: MapDrawing | null;
  /**
   * A pick from the list (user test item 37): the map zooms to it once it is the selected element
   * (not when the pick was cancelled). A click on the map keeps the map where it is.
   */
  focus?: { id: string; seq: number } | null;
}

/** On the CAD screen's black (ADR-051): what the map adds over the drawing. */
const SELECTED = '#00e5ff';
const AS_BUILT = '#ffb300';
const DESIGN_UNDER = '#9e9e9e';
const ELEMENT = '#ffffff';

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
    fill: selected ? SELECTED : ELEMENT,
    stroke: MAP_BG,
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
  overDrawing,
  onlySelected,
}: {
  feature: MapFeature;
  vp: Viewport;
  selected: boolean;
  /** The drawing shows the element already: only the selection and As-Built moves are drawn. */
  overDrawing: boolean;
  /** The scene draws every element (and the moved ones in both places): only the selection is added. */
  onlySelected: boolean;
}) {
  const route = feature.geometry.type === 'LineString';
  const moved = feature.design !== null;
  if (overDrawing && !selected && (!moved || onlySelected)) return null;
  const color = selected ? SELECTED : moved ? AS_BUILT : ELEMENT;
  return (
    <g data-feature={feature.id} data-selected={selected ? 'true' : undefined}>
      {feature.design ? (
        <path
          d={pathData(feature.design, vp)}
          fill="none"
          stroke={DESIGN_UNDER}
          strokeWidth={2}
          strokeDasharray="6 4"
        />
      ) : null}
      {route ? (
        <path
          d={pathData(feature.geometry, vp)}
          fill="none"
          stroke={color}
          strokeWidth={selected ? 5 : 2}
          strokeDasharray={feature.type === 'ring' ? '2 3' : undefined}
          opacity={selected || overDrawing ? 1 : 0.75}
        />
      ) : overDrawing ? (
        <SelectionRing feature={feature} vp={vp} color={color} />
      ) : (
        <PointMark feature={feature} vp={vp} selected={selected} />
      )}
    </g>
  );
}

/** Over the drawing a point is shown by a ring around its symbol (the symbol stays visible). */
function SelectionRing({
  feature,
  vp,
  color,
}: {
  feature: MapFeature;
  vp: Viewport;
  color: string;
}) {
  if (feature.geometry.type !== 'Point') return null;
  const { sx, sy } = toScreen(vp, feature.geometry.coordinates[0], feature.geometry.coordinates[1]);
  return <circle cx={sx} cy={sy} r={12} fill="none" stroke={color} strokeWidth={3} />;
}

/** The drawing on a canvas under the SVG, redrawn at most once a frame. */
export function DrawingCanvas({
  background,
  vp,
  testId = 'element-map-drawing',
}: {
  background: DrawingBackground;
  vp: Viewport;
  testId?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    if (!node || typeof requestAnimationFrame === 'undefined') return;
    const frame = requestAnimationFrame(() => {
      const ctx = node.getContext('2d');
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const width = Math.round(vp.widthPx * dpr);
      const height = Math.round(vp.heightPx * dpr);
      if (node.width !== width) node.width = width;
      if (node.height !== height) node.height = height;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = MAP_BG;
      ctx.fillRect(0, 0, vp.widthPx, vp.heightPx);
      const [a, b, c, d, e, f] = backgroundTransform(background, vp);
      ctx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, e * dpr, f * dpr);
      ctx.lineWidth = vp.metresPerPixel;
      ctx.lineJoin = 'round';
      for (const chunk of visibleChunks(background, vp)) {
        ctx.strokeStyle = chunk.color;
        ctx.beginPath();
        for (const path of chunk.paths) {
          ctx.moveTo(path[0] as number, path[1] as number);
          for (let i = 2; i + 1 < path.length; i += 2) {
            ctx.lineTo(path[i] as number, path[i + 1] as number);
          }
        }
        ctx.stroke();
      }
      ctx.textBaseline = 'alphabetic';
      for (const text of visibleTexts(background, vp)) {
        ctx.setTransform(dpr, 0, 0, dpr, text.sx * dpr, text.sy * dpr);
        if (text.rotation !== 0) ctx.rotate((-text.rotation * Math.PI) / 180);
        ctx.fillStyle = text.color;
        ctx.font = `${text.px}px sans-serif`;
        ctx.fillText(text.text, 0, 0);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [background, vp]);
  return (
    <canvas
      ref={canvas}
      className="absolute inset-0 block"
      style={{ width: vp.widthPx, height: vp.heightPx, direction: 'ltr' }}
      aria-hidden="true"
      data-testid={testId}
    />
  );
}

/**
 * The elements of the drawing on an SVG (project-CRS metres; never WGS 84): drag to pan, wheel or
 * pinch to zoom, click or tap to pick; arrow keys and + / − work when it has focus. The approved
 * As-Built position is drawn over the dashed design where there is one.
 */
export function ElementMap({
  features,
  selectedId,
  onPick,
  background = null,
  drawing = null,
  focus = null,
}: Props) {
  const { t } = useI18n();
  const map = useMapViewport(features, (feature) => feature && onPick(feature));
  const { reveal, zoomTo } = map;

  useEffect(() => {
    const selected = features.find((feature) => feature.id === selectedId);
    if (selected) reveal(selected);
  }, [selectedId, features, reveal]);

  const zoomed = useRef<number | null>(null);
  useEffect(() => {
    if (focus === null || focus.id !== selectedId || zoomed.current === focus.seq) return;
    const feature = features.find((candidate) => candidate.id === focus.id);
    if (!feature) return;
    zoomed.current = focus.seq;
    zoomTo(feature);
  }, [focus, selectedId, features, zoomTo]);

  // With the As-Built drawing the original is under the scene; without its view only the scene is.
  const sceneDrawn = drawing?.layers.hasBackground ?? false;
  const drawn = sceneDrawn || (drawing === null && background !== null);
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
        style={{ backgroundColor: MAP_BG }}
        data-element-map
        data-drawing={background || drawing?.layers.hasBackground ? 'true' : undefined}
        data-as-built={drawing ? 'true' : undefined}
        {...map.handlers}
      >
        {drawing ? (
          <BuiltSurface
            layers={drawing.layers}
            scene={drawing.scene}
            state={drawing.state}
            vp={map.viewport}
            showTexts
            showOriginal
            selectedId={selectedId}
            canvasTestId="element-map-drawing"
          />
        ) : background ? (
          <DrawingCanvas background={background} vp={map.viewport} />
        ) : null}
        <svg
          width={map.size.width}
          height={map.size.height}
          viewBox={`0 0 ${map.size.width} ${map.size.height}`}
          className="relative block"
          aria-hidden="true"
          data-testid="element-map-svg"
        >
          {ordered.map((feature) => (
            <Feature
              key={feature.id}
              feature={feature}
              vp={map.viewport}
              selected={feature.id === selectedId}
              overDrawing={drawn}
              onlySelected={sceneDrawn}
            />
          ))}
          {selected ? (
            <text
              x={toScreen(map.viewport, ...firstPoint(selected)).sx + 10}
              y={toScreen(map.viewport, ...firstPoint(selected)).sy - 10}
              fontSize={13}
              fontWeight={700}
              fill="#ffffff"
              stroke={MAP_BG}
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
