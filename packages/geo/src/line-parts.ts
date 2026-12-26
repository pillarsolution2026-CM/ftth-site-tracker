import { assertFinitePoint, distance, GeometryError, type Point, type Polyline } from './point.js';
import { assertPolyline, closestPointOnSegment, polylineLength } from './polyline.js';

/**
 * Parts of a route (ADR-097): the supervisor marks the first and last point of the work he did.
 * A part is kept by its two points; here it is placed on the route as it is drawn now, as measures
 * in metres from the route's first vertex.
 */
export interface LineSpan {
  readonly fromM: number;
  readonly toM: number;
}

export interface LinePosition {
  /** Metres along the line from its first vertex. */
  readonly atM: number;
  readonly point: Point;
  /** From the asked point to the line, metres. */
  readonly distance: number;
}

/** The nearest place on the line; the first one along it when two are equally near. */
export function locateOnLine(line: Polyline, p: Point): LinePosition {
  assertPolyline(line);
  assertFinitePoint(p);
  let best: LinePosition | null = null;
  let walked = 0;
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1] as Point;
    const b = line[i] as Point;
    const at = closestPointOnSegment(p, a, b);
    const d = distance(p, at);
    if (best === null || d < best.distance) {
      best = { atM: walked + distance(a, at), point: at, distance: d };
    }
    walked += distance(a, b);
  }
  return best as LinePosition;
}

/** The place `atM` metres along the line (kept inside the line) and the direction there, radians. */
export function pointAtMeasure(line: Polyline, atM: number): { point: Point; angle: number } {
  assertPolyline(line);
  let left = Math.max(0, atM);
  let last = { point: line[0] as Point, angle: 0 };
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1] as Point;
    const b = line[i] as Point;
    const length = distance(a, b);
    if (length === 0) continue;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (left <= length) {
      const t = left / length;
      return { point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, angle };
    }
    left -= length;
    last = { point: b, angle };
  }
  return last;
}

/** The piece of the line between two measures, or null when it has no length. */
export function subLine(line: Polyline, span: LineSpan): Polyline | null {
  const total = polylineLength(line);
  const from = Math.max(0, Math.min(span.fromM, span.toM));
  const to = Math.min(total, Math.max(span.fromM, span.toM));
  if (to - from <= 1e-9) return null;
  const out: Point[] = [pointAtMeasure(line, from).point];
  let walked = 0;
  for (let i = 1; i < line.length - 1; i += 1) {
    walked += distance(line[i - 1] as Point, line[i] as Point);
    if (walked > from + 1e-9 && walked < to - 1e-9) out.push(line[i] as Point);
  }
  out.push(pointAtMeasure(line, to).point);
  return out;
}

export const wholeLine = (line: Polyline): LineSpan => ({ fromM: 0, toM: polylineLength(line) });

/** The part between two marked points, whichever was tapped first; `offM`: the farther point. */
export function spanBetween(line: Polyline, a: Point, b: Point): LineSpan & { offM: number } {
  const from = locateOnLine(line, a);
  const to = locateOnLine(line, b);
  return {
    fromM: Math.min(from.atM, to.atM),
    toM: Math.max(from.atM, to.atM),
    offM: Math.max(from.distance, to.distance),
  };
}

/** Joined parts in order: parts that overlap or lie within `gapM` of each other become one. */
export function unionSpans(spans: readonly LineSpan[], gapM = 0): LineSpan[] {
  if (!Number.isFinite(gapM) || gapM < 0) {
    throw new GeometryError('INVALID_TOLERANCE', `Invalid gap: ${gapM}`);
  }
  const sorted = spans
    .map((s) => ({ fromM: Math.min(s.fromM, s.toM), toM: Math.max(s.fromM, s.toM) }))
    .sort((a, b) => a.fromM - b.fromM || a.toM - b.toM);
  const out: { fromM: number; toM: number }[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && span.fromM <= last.toM + gapM) {
      last.toM = Math.max(last.toM, span.toM);
    } else {
      out.push({ ...span });
    }
  }
  return out;
}

/** What is left of `needed` that `done` does not reach, leaving out gaps of `gapM` or less. */
export function missingSpans(
  needed: LineSpan,
  done: readonly LineSpan[],
  gapM: number,
): LineSpan[] {
  const out: LineSpan[] = [];
  let at = needed.fromM;
  const open = (toM: number): void => {
    if (toM - at > gapM) out.push({ fromM: at, toM });
  };
  for (const span of unionSpans(done)) {
    if (span.toM <= at) continue;
    if (span.fromM >= needed.toM) break;
    if (span.fromM > at) open(Math.min(span.fromM, needed.toM));
    at = Math.max(at, Math.min(span.toM, needed.toM));
  }
  if (at < needed.toM) open(needed.toM);
  return out;
}

/**
 * True when `done` covers `needed` up to gaps of `gapM`. A needed part no longer than `gapM` is
 * covered by any part that comes within `gapM` of it; one with no length needs nothing.
 */
export function coversSpan(needed: LineSpan, done: readonly LineSpan[], gapM: number): boolean {
  if (needed.toM - needed.fromM <= 1e-9) return true;
  if (needed.toM - needed.fromM <= gapM) {
    return done.some(
      (s) => s.toM > s.fromM && s.fromM <= needed.toM + gapM && s.toM >= needed.fromM - gapM,
    );
  }
  return missingSpans(needed, done, gapM).length === 0;
}

/** Total length of the parts, overlaps counted once. */
export function spansLength(spans: readonly LineSpan[]): number {
  return unionSpans(spans).reduce((sum, s) => sum + (s.toM - s.fromM), 0);
}
