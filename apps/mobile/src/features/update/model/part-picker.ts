import {
  distance,
  locateOnLine,
  polylineLength,
  subLine,
  type Point,
  type Polyline,
} from '@ftth/geo';
import {
  partShape,
  routeLineOf,
  sitsAtOnePlace,
  snapToRoute,
  type CatalogItem,
  type DrawingState,
  type LinePart,
  type ProjectXY,
} from '@ftth/shared';

/**
 * Marking «الجزء المنفّذ» on the route (ADR-097), the pure part of the picker: what a tap does,
 * which choices a line is offered, and the words of a part. The route, the tap tolerance and the
 * snapping come from the shared rules (`snapToRoute`), the same as the web.
 */

/** A fingertip: a tap within this many pixels of the route lands on it. */
export const SNAP_TOLERANCE_PX = 24;

export type PartKind = LinePart['kind'];

/** What the picker offers for the lines it covers: one place first where they all sit at one place. */
export function offeredPartKinds(
  items: readonly Pick<CatalogItem, 'description' | 'group'>[],
): readonly PartKind[] {
  const atOnePlace = items.length > 0 && items.every((item) => sitsAtOnePlace(item));
  return atOnePlace ? ['point', 'whole', 'between'] : ['whole', 'between'];
}

export interface PickerProgress {
  /** The first point of «جزء منه» waiting for the second; null otherwise. */
  first: ProjectXY | null;
}

export type TapProblem = 'tooFar' | 'samePoint';

export interface TapOutcome {
  progress: PickerProgress;
  /** The part is complete: a place, or the second point. */
  part: LinePart | null;
  problem: TapProblem | null;
}

export const NO_PROGRESS: PickerProgress = { first: null };

const pointOf = ([x, y]: ProjectXY): Point => ({ x, y });

/**
 * A tap on the picture at `tap` (project CRS). It snaps to the route within 24 px at the present
 * zoom; farther is `tooFar`, and the second point on the first is `samePoint`. Nothing else is
 * decided here: the length shown for the part is information, never a quantity.
 */
export function tapPart(
  line: Polyline,
  kind: Exclude<PartKind, 'whole'>,
  progress: PickerProgress,
  tap: Point,
  metresPerPixel: number,
): TapOutcome {
  const snapped = snapToRoute(line, tap, SNAP_TOLERANCE_PX * metresPerPixel);
  if (snapped === null) return { progress, part: null, problem: 'tooFar' };
  if (kind === 'point') {
    return { progress: NO_PROGRESS, part: { kind: 'point', at: snapped }, problem: null };
  }
  if (progress.first === null) {
    return { progress: { first: snapped }, part: null, problem: null };
  }
  // Two taps within a pixel of each other are one point.
  if (distance(pointOf(progress.first), pointOf(snapped)) <= Math.max(metresPerPixel, 0.001)) {
    return { progress, part: null, problem: 'samePoint' };
  }
  return {
    progress: NO_PROGRESS,
    part: { kind: 'between', from: progress.first, to: snapped },
    problem: null,
  };
}

/** The route as the points the picture draws. */
export const polylineOf = (coordinates: readonly (readonly [number, number])[]): Polyline =>
  coordinates.map(([x, y]) => ({ x, y }));

/** What the picture draws for a part (`partShape` of the shared rules, shaped the same). */
export interface ShownPart {
  /** The marked stretch; null for one place. */
  points: readonly ProjectXY[] | null;
  /** The numbered ends: none for the whole route. */
  ends: readonly ProjectXY[];
  /** Metres on the drawing: information only, never a quantity. */
  lengthM: number;
}

/**
 * The part on the route as it is drawn. With the stored state the shared `partShape` decides (a
 * bundle that leaves another one shows from the cabinet); without it the route's own line from the
 * bundle is used, with the same reading of the two points.
 */
export function shownPartOf(
  state: DrawingState | null,
  routeId: string,
  line: Polyline,
  part: LinePart | null,
): ShownPart | null {
  if (part === null) return null;
  if (state !== null) {
    const shape = partShape(state, routeId, part);
    if (shape !== null) return shape;
  }
  const xy = ({ x, y }: Point): ProjectXY => [x, y];
  if (part.kind === 'whole')
    return { points: line.map(xy), ends: [], lengthM: polylineLength(line) };
  const placed = (at: ProjectXY): { at: ProjectXY; atM: number } => {
    const found = locateOnLine(line, { x: at[0], y: at[1] });
    return { at: xy(found.point), atM: found.atM };
  };
  if (part.kind === 'point') return { points: null, ends: [placed(part.at).at], lengthM: 0 };
  const from = placed(part.from);
  const to = placed(part.to);
  const stretch = subLine(line, {
    fromM: Math.min(from.atM, to.atM),
    toM: Math.max(from.atM, to.atM),
  });
  return {
    points: stretch === null ? null : stretch.map(xy),
    ends: [from.at, to.at],
    lengthM: Math.abs(to.atM - from.atM),
  };
}

/** The route's own line from the bundle, for a phone with no stored state of the drawing. */
export function lineOfFeature(
  state: DrawingState | null,
  routeId: string,
  fallback: readonly (readonly [number, number])[] | null,
): Polyline | null {
  const drawn = state === null ? null : routeLineOf(state, routeId);
  if (drawn !== null) return drawn;
  return fallback === null ? null : polylineOf(fallback);
}
