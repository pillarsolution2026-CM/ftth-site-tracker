import {
  locateOnLine,
  pointAtMeasure,
  polylineLength,
  subLine,
  type Point,
  type Polyline,
} from '@ftth/geo';
import { snapToRoute, type LinePart, type ProjectXY } from '@ftth/shared';
import type { MapFeature } from './map-model';

/**
 * The picture of the route under «الجزء المنفذ» (ADR-097): pure helpers for the picker. Points
 * are project-CRS metres on the way of the route; a mark is kept to the millimetre.
 */

/** Metres the arrow keys move an end: one, or ten with Shift. */
export const KEY_STEP_M = 1;
export const KEY_STEP_SHIFT_M = 10;

export type PartMode = LinePart['kind'];

const toMm = (value: number): number => Math.round(value * 1000) / 1000;
export const toXY = (point: Point): ProjectXY => [toMm(point.x), toMm(point.y)];
const same = (a: ProjectXY, b: ProjectXY): boolean => a[0] === b[0] && a[1] === b[1];

/** The route as a map element, so the picture can use the viewport of the element map. */
export function routeFeature(line: Polyline): MapFeature {
  return {
    id: 'part-route',
    type: 'route',
    code: null,
    hasCabinet: false,
    lengthM: null,
    geometry: {
      type: 'LineString',
      coordinates: line.map((point): [number, number] => [point.x, point.y]),
    },
    design: null,
  };
}

/** Metres from the start of the route to a marked point. */
export const measureOf = (line: Polyline, at: ProjectXY): number =>
  locateOnLine(line, { x: at[0], y: at[1] }).atM;

/** The marked place `atM` metres along the route (kept inside it), to the millimetre. */
export const placeAt = (line: Polyline, atM: number): ProjectXY =>
  toXY(pointAtMeasure(line, Math.min(Math.max(atM, 0), polylineLength(line))).point);

export type TapResult =
  | { kind: 'tooFar' }
  | { kind: 'samePoint' }
  | { kind: 'marked'; first: ProjectXY | null; last: ProjectXY | null; place: ProjectXY | null };

/**
 * A tap on the picture. `ends` are the marks of a part so far (`between`); the third tap starts
 * again. A tap farther than `withinM` from the route marks nothing, and two equal marks are not a
 * part.
 */
export function tapOnRoute(
  line: Polyline,
  tap: Point,
  withinM: number,
  mode: PartMode,
  ends: { first: ProjectXY | null; last: ProjectXY | null },
): TapResult {
  const snapped = snapToRoute(line, tap, withinM);
  if (snapped === null) return { kind: 'tooFar' };
  if (mode === 'point') return { kind: 'marked', first: null, last: null, place: snapped };
  if (mode !== 'between') return { kind: 'marked', first: null, last: null, place: null };
  if (ends.first === null || ends.last !== null) {
    return { kind: 'marked', first: snapped, last: null, place: null };
  }
  if (same(ends.first, snapped)) return { kind: 'samePoint' };
  return { kind: 'marked', first: ends.first, last: snapped, place: null };
}

/** An end moved `deltaM` along the route; null when it would land on the other end. */
export function moveEnd(
  line: Polyline,
  end: ProjectXY,
  deltaM: number,
  other: ProjectXY | null,
): ProjectXY | null {
  const moved = placeAt(line, measureOf(line, end) + deltaM);
  return other !== null && same(moved, other) ? null : moved;
}

/** Metres the part covers on the drawing; null for one place. For information only. */
export function partLengthM(line: Polyline, part: LinePart): number | null {
  if (part.kind === 'whole') return polylineLength(line);
  if (part.kind === 'point') return null;
  return Math.abs(measureOf(line, part.to) - measureOf(line, part.from));
}

/** The piece of the route a part marks, as points to draw; empty for one place. */
export function partPoints(line: Polyline, part: LinePart): readonly ProjectXY[] {
  if (part.kind === 'whole') return line.map(toXY);
  if (part.kind === 'point') return [];
  const a = measureOf(line, part.from);
  const b = measureOf(line, part.to);
  const piece = subLine(line, { fromM: Math.min(a, b), toM: Math.max(a, b) });
  return piece === null ? [] : piece.map(toXY);
}
