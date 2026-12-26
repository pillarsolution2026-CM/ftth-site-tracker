import type { NetworkPaths } from './box-paths.js';
import { spanBetween, subLine, type LineSpan } from './line-parts.js';
import type { Point, Polyline } from './point.js';
import { polylineLength } from './polyline.js';

/**
 * The way a route runs from where it leaves the cabinet (a bundle) or the bundle (a single): the
 * stretch it shares with other routes, which the drawing shows once on THEM, then its own line
 * (ADR-097). The supervisor marks his part on this way, so «المسار كله» of a bundle counts from the
 * cabinet, as its written length does. Any other route is its own line only.
 */
export interface WayPiece {
  readonly routeId: string;
  /** On the route's own line. */
  readonly fromM: number;
  readonly toM: number;
  /** Where the piece starts on the way. */
  readonly startM: number;
  /** The route is drawn against the way. */
  readonly reversed: boolean;
}
export interface RouteWay {
  readonly line: Polyline;
  readonly pieces: readonly WayPiece[];
  /** Where the route's own line starts on the way; 0 when it shares nothing. */
  readonly ownFromM: number;
  readonly lengthM: number;
}

export function routeWay(
  routeId: string,
  net: NetworkPaths,
  lineOf: (routeId: string) => Polyline,
): RouteWay {
  const shared: { routeId: string; fromM: number; toM: number; reversed: boolean }[] = [];
  const bundle = net.bundles.get(routeId);
  const single = net.singles.get(routeId);
  let reversed = false;
  if (bundle !== undefined) {
    reversed = bundle.reversed;
    for (let at = bundle.parent; at !== null;) {
      const parent = net.bundles.get(at.id);
      if (parent === undefined) break;
      const piece = parent.reversed
        ? { fromM: parent.ownM - at.atM, toM: parent.ownM }
        : { fromM: 0, toM: at.atM };
      shared.unshift({ routeId: parent.id, ...piece, reversed: parent.reversed });
      at = parent.parent;
    }
  } else if (single !== undefined) {
    reversed = single.reversed;
    const seen = new Set([routeId]);
    let origin = single.origin;
    while (origin?.kind === 'single' && !seen.has(origin.id)) {
      const next = net.singles.get(origin.id);
      if (next === undefined) break;
      seen.add(next.id);
      const total = polylineLength(lineOf(next.id));
      const piece = next.reversed
        ? { fromM: origin.atM, toM: total }
        : { fromM: 0, toM: origin.atM };
      shared.unshift({ routeId: next.id, ...piece, reversed: next.reversed });
      origin = next.origin;
    }
  }
  const own = lineOf(routeId);
  const pieces: WayPiece[] = [];
  const line: Point[] = [];
  let startM = 0;
  const add = (piece: Omit<WayPiece, 'startM'>): void => {
    const drawn = subLine(lineOf(piece.routeId), piece);
    if (drawn === null) return;
    pieces.push({ ...piece, startM });
    startM += piece.toM - piece.fromM;
    const along = piece.reversed ? [...drawn].reverse() : drawn;
    const last = line[line.length - 1];
    const first = along[0] as Point;
    // Lines that touch meet within a metre: the way takes the drawn points of both.
    line.push(...(last && last.x === first.x && last.y === first.y ? along.slice(1) : along));
  };
  for (const piece of shared) add(piece);
  const ownFromM = startM;
  add({ routeId, fromM: 0, toM: polylineLength(own), reversed });
  return { line, pieces, ownFromM, lengthM: startM };
}

/** A part between two measures of the way, on the routes that draw it. */
export function spansOnRoutes(
  way: RouteWay,
  span: LineSpan,
): { routeId: string; span: LineSpan }[] {
  const from = Math.min(span.fromM, span.toM);
  const to = Math.max(span.fromM, span.toM);
  const out: { routeId: string; span: LineSpan }[] = [];
  for (const piece of way.pieces) {
    const length = piece.toM - piece.fromM;
    const a = Math.max(from - piece.startM, 0);
    const b = Math.min(to - piece.startM, length);
    if (b < a || (b === a && to !== from)) continue;
    out.push({
      routeId: piece.routeId,
      span: piece.reversed
        ? { fromM: piece.toM - b, toM: piece.toM - a }
        : { fromM: piece.fromM + a, toM: piece.fromM + b },
    });
    if (to === from) break;
  }
  return out;
}

/** The two marked points on the way; `offM` is how far the farther one is from it. */
export function spanOnWay(way: RouteWay, a: Point, b: Point): LineSpan & { offM: number } {
  // The joints between pieces add their small gaps to the drawn line; keep measures inside the way.
  const span = spanBetween(way.line, a, b);
  const drawn = polylineLength(way.line);
  const scale = drawn > 0 ? way.lengthM / drawn : 1;
  return { fromM: span.fromM * scale, toM: span.toM * scale, offM: span.offM };
}
