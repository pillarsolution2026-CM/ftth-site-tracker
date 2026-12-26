import { locateOnLine, spanOnWay, subLine, type Point, type Polyline } from '@ftth/geo';
import type { ProjectXY } from '../common/project-xy.js';
import { lineWorkOf, type LineWork } from '../contracts/line-work.js';
import type { LinePart } from '../execution/line-part.schemas.js';
import type { DrawingState } from './drawing-state.js';

/**
 * Marking «الجزء المنفذ» on the route (ADR-097), the same on the web and the phone. The line shown
 * is the way of the route: a bundle that leaves another one shows from the cabinet, with the
 * stretch it shares, and that is what «المسار كله» covers.
 */
export interface PartShape {
  /** What the part covers; null for one place, or a part whose two ends fall on one place. */
  readonly points: readonly ProjectXY[] | null;
  /** The marked places on the route: none for the whole route. */
  readonly ends: readonly ProjectXY[];
  /** Metres on the drawing (never the recorded quantity). */
  readonly lengthM: number;
}

/** Works that sit at one place of a route: they offer «مكان واحد» first. */
const AT_ONE_PLACE: readonly LineWork[] = ['connector', 'end_cap'];

export const sitsAtOnePlace = (item: Parameters<typeof lineWorkOf>[0]): boolean =>
  AT_ONE_PLACE.includes(lineWorkOf(item).work);

const toXY = ({ x, y }: Point): ProjectXY => [x, y];
const toMm = (value: number): number => Math.round(value * 1000) / 1000;

/** The way of a route as drawn, for the picker; null when the element is not a route. */
export function routeLineOf(state: DrawingState, routeId: string): Polyline | null {
  return state.work.lineOf(routeId) === null ? null : state.work.wayOf(routeId).line;
}

/** Where a tap falls on the route, to the millimetre; null when it is farther than `withinM`. */
export function snapToRoute(line: Polyline, tap: Point, withinM: number): ProjectXY | null {
  const place = locateOnLine(line, tap);
  return place.distance > withinM ? null : [toMm(place.point.x), toMm(place.point.y)];
}

export function partShape(state: DrawingState, routeId: string, part: LinePart): PartShape | null {
  if (state.work.lineOf(routeId) === null) return null;
  const way = state.work.wayOf(routeId);
  if (part.kind === 'whole') {
    return { points: way.line.map(toXY), ends: [], lengthM: way.lengthM };
  }
  const placed = ([x, y]: ProjectXY): ProjectXY => toXY(locateOnLine(way.line, { x, y }).point);
  if (part.kind === 'point') return { points: null, ends: [placed(part.at)], lengthM: 0 };
  const [a, b] = [part.from, part.to].map(([x, y]) => ({ x, y })) as [Point, Point];
  const span = spanOnWay(way, a, b);
  // Measures of the way, back to those of its drawn line.
  const from = locateOnLine(way.line, a).atM;
  const to = locateOnLine(way.line, b).atM;
  const points = subLine(way.line, { fromM: Math.min(from, to), toM: Math.max(from, to) });
  return {
    points: points === null ? null : points.map(toXY),
    ends: [placed(part.from), placed(part.to)],
    lengthM: span.toM - span.fromM,
  };
}

/** The stretches already recorded on the route for one work-order line («منفّذ من قبل»). */
export function executedStretches(
  state: DrawingState,
  routeId: string,
  workOrderItemId: string,
): readonly (readonly ProjectXY[])[] {
  return state.work
    .of(routeId)
    .filter((placed) => placed.line.workOrderItemId === workOrderItemId)
    .flatMap((placed) => placed.onRoutes)
    .flatMap(({ routeId: drawnOn, span }) => {
      const line = state.work.lineOf(drawnOn);
      const points = line === null ? null : subLine(line, span);
      return points === null ? [] : [points.map(toXY)];
    });
}
