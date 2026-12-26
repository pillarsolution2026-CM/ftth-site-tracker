'use client';

import { useMemo, useState, type KeyboardEvent } from 'react';
import { polylineLength, type Point, type Polyline } from '@ftth/geo';
import type { LinePart, ProjectXY } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { formatNumber } from '@/shared/lib/format';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useMapViewport } from '../hooks/use-map-viewport';
import { MAP_BG, type DrawingBackground } from '../model/drawing-background';
import { PICK_TOLERANCE_PX, pathData, toScreen } from '../model/map-model';
import {
  KEY_STEP_M,
  KEY_STEP_SHIFT_M,
  measureOf,
  moveEnd,
  partLengthM,
  partPoints,
  placeAt,
  routeFeature,
  tapOnRoute,
  type PartMode,
} from '../model/part-picker-model';
import { DrawingCanvas } from './element-map';

export interface PartPickerProps {
  /** Used for the ids of the controls: unique on the page. */
  id: string;
  /** The way of the route in project-CRS metres. */
  line: Polyline;
  value: LinePart | null;
  onChange: (part: LinePart | null) => void;
  /** The lines are works at one place (a connector, an end cap): «مكان واحد» comes first. */
  onePlaceFirst?: boolean;
  /** The drawing under the picture, as the element map draws it. */
  background?: DrawingBackground | null;
  /** Stretches already executed for the work-order line, drawn thinner with their word. */
  executed?: readonly (readonly ProjectXY[])[];
}

const MARKED = '#00e5ff';
const ROUTE = '#ffffff';
const EXECUTED = '#ffb300';

interface Handle {
  key: 'first' | 'last' | 'place';
  at: ProjectXY;
}

/**
 * «الجزء المنفذ» on a picture of the route (ADR-097): the whole route, a part of it (the first
 * point, then the last) or one place. Zoom and pan as on the element map; the ends can be moved
 * along the route with the arrow keys (1 m, Shift 10 m), so no mouse is needed. The length of the
 * part is information only: it never becomes a quantity.
 */
export function PartPicker({
  id,
  line,
  value,
  onChange,
  onePlaceFirst = false,
  background = null,
  executed = [],
}: PartPickerProps) {
  const { t, locale } = useI18n();
  const [chosen, setChosen] = useState<PartMode | null>(null);
  const [partial, setPartial] = useState<{ first: ProjectXY | null; last: ProjectXY | null }>({
    first: null,
    last: null,
  });
  const [problem, setProblem] = useState<'tooFar' | 'samePoint' | null>(null);
  const mode: PartMode | null = value?.kind ?? chosen;
  const ends = value?.kind === 'between' ? { first: value.from, last: value.to } : partial;

  const feature = useMemo(() => routeFeature(line), [line]);
  const features = useMemo(() => [feature], [feature]);
  const lengthM = useMemo(() => polylineLength(line), [line]);

  const tap = (at: Point, metresPerPixel: number) => {
    if (mode === null || mode === 'whole') return;
    const result = tapOnRoute(line, at, PICK_TOLERANCE_PX * metresPerPixel, mode, ends);
    if (result.kind !== 'marked') return setProblem(result.kind);
    setProblem(null);
    if (result.place) return onChange({ kind: 'point', at: result.place });
    if (result.first && result.last) {
      setPartial({ first: null, last: null });
      return onChange({ kind: 'between', from: result.first, to: result.last });
    }
    setPartial({ first: result.first, last: null });
    onChange(null);
  };
  const map = useMapViewport(features, () => undefined, tap);

  const choose = (next: PartMode) => {
    setProblem(null);
    setChosen(next);
    setPartial({ first: null, last: null });
    onChange(next === 'whole' ? { kind: 'whole' } : null);
  };

  /** Moves one end of the part, or the place, `deltaM` along the route. */
  const nudge = (handle: Handle['key'], deltaM: number) => {
    setProblem(null);
    if (handle === 'place') {
      if (value?.kind !== 'point') return;
      return onChange({ kind: 'point', at: placeAt(line, measureOf(line, value.at) + deltaM) });
    }
    const end = handle === 'first' ? ends.first : ends.last;
    const other = handle === 'first' ? ends.last : ends.first;
    if (end === null) return;
    const moved = moveEnd(line, end, deltaM, other);
    if (moved === null) return setProblem('samePoint');
    const next =
      handle === 'first' ? { first: moved, last: ends.last } : { first: ends.first, last: moved };
    if (next.first && next.last) onChange({ kind: 'between', from: next.first, to: next.last });
    else setPartial(next);
  };

  /** Enter on the picture marks the next end at the start, then at the end of the route. */
  const markNext = () => {
    if (mode === 'point') return onChange({ kind: 'point', at: placeAt(line, 0) });
    if (mode !== 'between') return;
    setProblem(null);
    if (ends.first === null || ends.last !== null) {
      setPartial({ first: placeAt(line, 0), last: null });
      return onChange(null);
    }
    const last = placeAt(line, lengthM);
    if (last[0] === ends.first[0] && last[1] === ends.first[1]) return setProblem('samePoint');
    setPartial({ first: null, last: null });
    onChange({ kind: 'between', from: ends.first, to: last });
  };

  const handles: Handle[] =
    value?.kind === 'point'
      ? [{ key: 'place', at: value.at }]
      : [
          ...(ends.first ? [{ key: 'first' as const, at: ends.first }] : []),
          ...(ends.last ? [{ key: 'last' as const, at: ends.last }] : []),
        ];

  const onHandleKey = (key: Handle['key']) => (event: KeyboardEvent) => {
    const sign =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? -1
          : 0;
    if (sign === 0) return;
    event.preventDefault();
    event.stopPropagation();
    nudge(key, sign * (event.shiftKey ? KEY_STEP_SHIFT_M : KEY_STEP_M));
  };

  const order: PartMode[] = onePlaceFirst
    ? ['point', 'whole', 'between']
    : ['whole', 'between', 'point'];
  const hint =
    mode === 'between'
      ? t(
          ends.first === null || ends.last !== null
            ? 'executedPart.pickFirst'
            : 'executedPart.pickLast',
        )
      : mode === 'point'
        ? t('executedPart.pickPlace')
        : t('executedPart.hint');
  const length = value ? partLengthM(line, value) : null;
  const marked = value ? partPoints(line, value) : [];
  const vp = map.viewport;
  const screenOf = (at: ProjectXY) => toScreen(vp, at[0], at[1]);
  const pathOf = (points: readonly ProjectXY[]) =>
    pathData(
      { type: 'LineString', coordinates: points.map((p): [number, number] => [p[0], p[1]]) },
      vp,
    );

  return (
    <div className="flex flex-col gap-2" data-part-picker={id}>
      <fieldset className="m-0 flex flex-wrap gap-x-4 gap-y-1 border-0 p-0">
        <legend className="mb-1 text-sm font-semibold">{t('executedPart.title')}</legend>
        {order.map((kind) => (
          <label key={kind} className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name={`${id}-kind`}
              checked={mode === kind}
              onChange={() => choose(kind)}
            />
            {t(`executedPart.${kind}`)}
          </label>
        ))}
      </fieldset>
      <p className="m-0 text-sm" role="status">
        {hint}
      </p>
      <div
        ref={map.container}
        role="group"
        tabIndex={0}
        aria-label={t('executedPart.map')}
        className="relative h-64 w-full touch-none overflow-hidden rounded-md border border-(--color-border) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) sm:h-80"
        style={{ backgroundColor: MAP_BG, direction: 'ltr' }}
        data-part-map
        {...map.handlers}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.target === event.currentTarget) {
            event.preventDefault();
            markNext();
            return;
          }
          map.handlers.onKeyDown(event);
        }}
      >
        {background ? (
          <DrawingCanvas background={background} vp={vp} testId="part-picker-drawing" />
        ) : null}
        <svg
          width={map.size.width}
          height={map.size.height}
          viewBox={`0 0 ${map.size.width} ${map.size.height}`}
          className="relative block"
          aria-hidden="true"
          data-testid="part-picker-svg"
        >
          {executed.map((points, index) => {
            const middle = points[Math.floor(points.length / 2)];
            const shown = middle ? screenOf(middle) : null;
            return (
              <g key={index} data-executed>
                <path
                  d={pathOf(points)}
                  fill="none"
                  stroke={EXECUTED}
                  strokeWidth={2}
                  strokeDasharray="4 3"
                />
                {shown ? (
                  <text
                    x={shown.sx + 6}
                    y={shown.sy - 8}
                    fontSize={12}
                    fontWeight={700}
                    fill={EXECUTED}
                    stroke={MAP_BG}
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {t('executedPart.done')}
                  </text>
                ) : null}
              </g>
            );
          })}
          <path d={pathData(feature.geometry, vp)} fill="none" stroke={ROUTE} strokeWidth={3} />
          {marked.length > 1 ? (
            <path
              d={pathOf(marked)}
              fill="none"
              stroke={MARKED}
              strokeWidth={8}
              strokeLinecap="round"
              opacity={0.9}
              data-marked-part
            />
          ) : null}
        </svg>
        {handles.map((handle, index) => {
          const { sx, sy } = screenOf(handle.at);
          const name =
            handle.key === 'place' ? t('executedPart.point') : t(`executedPart.${handle.key}`);
          return (
            <div
              key={handle.key}
              role="slider"
              tabIndex={0}
              aria-label={name}
              aria-orientation="horizontal"
              aria-valuemin={0}
              aria-valuemax={Math.round(lengthM * 10) / 10}
              aria-valuenow={Math.round(measureOf(line, handle.at) * 10) / 10}
              onKeyDown={onHandleKey(handle.key)}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              className="absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-black bg-(--color-surface) text-sm font-bold text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
              style={{ left: sx, top: sy }}
              data-handle={handle.key}
            >
              {handle.key === 'place' ? '●' : index + 1}
            </div>
          );
        })}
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
        {mode !== null && mode !== 'whole' ? (
          <Button variant="outline" onClick={() => choose(mode)}>
            {t('executedPart.again')}
          </Button>
        ) : null}
      </div>
      {problem ? (
        <p className="m-0 font-semibold" role="alert" data-part-problem={problem}>
          ⚠ {t(`executedPart.${problem}`)}
        </p>
      ) : null}
      {length !== null ? (
        <p className="m-0 text-sm" data-part-length>
          {t('executedPart.lengthOnDrawing', { length: formatNumber(length, locale, 1) })}
        </p>
      ) : null}
      {value === null ? (
        <p className="m-0 text-sm" data-part-value>
          {t('executedPart.none')}
        </p>
      ) : null}
    </div>
  );
}
