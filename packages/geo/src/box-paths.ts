import { distance, type Point, type Polyline } from './point.js';
import { closestPointOnSegment, polylineLength } from './polyline.js';
import { locateOnLine, type LineSpan } from './line-parts.js';

/**
 * The ways of a Secondary (ADR-097): cabinet → bundle → connector → single → box (or رينج).
 *
 * - A shared path is drawn ONCE: a bundle's own line starts at the cabinet, or at the point where
 *   it leaves another bundle; its length still counts from the cabinet (shared + own).
 * - A single leaves a bundle at its connector, or another single (it shares that single's way back
 *   to the bundle), or the cabinet itself (no connector). `start` is what the drawing marks say
 *   (worker, `attrs.reading.start`); undefined = marks not read, null = the marks do not say (an
 *   error the PM answered before publishing): then what the line touches decides.
 */
export type SingleStart = 'mark' | 'bundle_end' | 'single' | 'cabinet';

export interface PathRoute {
  readonly id: string;
  readonly line: Polyline;
  readonly start?: SingleStart | null | undefined;
}

export interface PathPoint {
  readonly id: string;
  readonly at: Point;
  /** What the symbol draws (corners), when it is kept (ADR-082). */
  readonly area?: Polyline | null | undefined;
}

export interface PathsInput {
  readonly cabinets: readonly PathPoint[];
  readonly bundles: readonly PathRoute[];
  readonly singles: readonly PathRoute[];
  /** Boxes and رينج. */
  readonly ends: readonly PathPoint[];
}

export interface PathOptions {
  /** A line touches another line or a drawn symbol within this. */
  readonly touchM: number;
  /** A cabinet with no drawn area is reached within this of its point. */
  readonly cabinetPointM: number;
  /** A box or رينج stands within this of the end of its single. */
  readonly boxReachM: number;
}
/** Technical, from the Al-Fath drawings (ADR-041, ADR-082, ADR-097). */
export const PATH_OPTIONS: PathOptions = { touchM: 1, cabinetPointM: 8, boxReachM: 2.5 };

/** A stretch of a route on the way to a box, as measures of the route's own line. */
export interface PathPiece extends LineSpan {
  readonly routeId: string;
}

export interface BundleWay {
  readonly id: string;
  readonly cabinetId: string;
  /** The line is drawn from its far end back to the cabinet. */
  readonly reversed: boolean;
  /** The bundle it leaves, and how far that is from the cabinet end of it; null = the cabinet. */
  readonly parent: { readonly id: string; readonly atM: number } | null;
  readonly ownM: number;
  /** From the cabinet to where its own line starts. */
  readonly sharedM: number;
}

export type SingleOrigin =
  | { readonly kind: 'bundle'; readonly id: string; readonly atM: number }
  | { readonly kind: 'single'; readonly id: string; readonly atM: number }
  | { readonly kind: 'cabinet'; readonly id: string };

export interface SingleWay {
  readonly id: string;
  /** Drawn from the box back to its start. */
  readonly reversed: boolean;
  readonly endId: string | null;
  /** null = the drawing does not say where it starts. */
  readonly origin: SingleOrigin | null;
}

export interface BoxPath {
  readonly endId: string;
  readonly cabinetId: string | null;
  /** The box's own single. */
  readonly singleId: string | null;
  /** Other singles it shares its way with, nearest first. */
  readonly sharedSingles: readonly PathPiece[];
  /** The bundle it takes a way of, and how far from the cabinet end of it; null = none. */
  readonly bundle: { readonly id: string; readonly atM: number } | null;
  /** Along the bundle, cabinet → connector. */
  readonly bundlePiece: PathPiece | null;
  /** Along other bundles the bundle shares its trench with, cabinet first. */
  readonly sharedBundles: readonly PathPiece[];
  /** False for a single straight from the cabinet: no connector. */
  readonly connector: boolean;
  /** Why the way is not known; null when it is. */
  readonly unclear: 'no_single' | 'no_start' | 'no_cabinet' | null;
  /** Cabinet → box along the drawing; null when the way is not known. */
  readonly lengthM: number | null;
}

export interface NetworkPaths {
  readonly bundles: ReadonlyMap<string, BundleWay>;
  readonly singles: ReadonlyMap<string, SingleWay>;
  /** By box / رينج id; every end is there. */
  readonly paths: ReadonlyMap<string, BoxPath>;
}

/** From a point to what the symbol draws: 0 inside it. */
export function distanceToSymbol(p: Point, symbol: PathPoint): number {
  const ring = symbol.area;
  if (!ring || ring.length < 3) return distance(p, symbol.at);
  let inside = false;
  let nearest = Infinity;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i] as Point;
    const b = ring[(i + 1) % ring.length] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
    nearest = Math.min(nearest, distance(p, closestPointOnSegment(p, a, b)));
  }
  return inside ? 0 : nearest;
}

interface Oriented {
  readonly route: PathRoute;
  readonly lengthM: number;
  readonly first: Point;
  readonly last: Point;
}
const orient = (route: PathRoute): Oriented => ({
  route,
  lengthM: polylineLength(route.line),
  first: route.line[0] as Point,
  last: route.line[route.line.length - 1] as Point,
});

interface Hit {
  readonly id: string;
  readonly distance: number;
}
/** Nearest first, then the smaller id, so the result never depends on the list's order. */
const nearer = (a: Hit, b: Hit | null): boolean =>
  b === null || a.distance < b.distance || (a.distance === b.distance && a.id < b.id);

function nearestCabinet(
  p: Point,
  cabinets: readonly PathPoint[],
  options: PathOptions,
): Hit | null {
  let best: Hit | null = null;
  for (const cabinet of cabinets) {
    const d = distanceToSymbol(p, cabinet);
    const reach = cabinet.area && cabinet.area.length >= 3 ? options.touchM : options.cabinetPointM;
    if (d <= reach && nearer({ id: cabinet.id, distance: d }, best)) {
      best = { id: cabinet.id, distance: d };
    }
  }
  return best;
}

function nearestRoute(
  p: Point,
  routes: Iterable<Oriented>,
  touchM: number,
  skipId?: string,
): (Hit & { atM: number }) | null {
  let best: (Hit & { atM: number }) | null = null;
  for (const { route } of routes) {
    if (route.id === skipId) continue;
    const place = locateOnLine(route.line, p);
    const hit = { id: route.id, distance: place.distance, atM: place.atM };
    if (place.distance <= touchM && nearer(hit, best)) best = hit;
  }
  return best;
}

function bundleWays(input: PathsInput, options: PathOptions): Map<string, BundleWay> {
  const all = new Map(input.bundles.map((route) => [route.id, orient(route)]));
  const ways = new Map<string, BundleWay>();
  /** From the cabinet end of `way`, a measure of its own line. */
  const fromCabinet = (way: BundleWay, atM: number): number =>
    way.reversed ? way.ownM - atM : atM;
  for (const [id, bundle] of all) {
    const first = nearestCabinet(bundle.first, input.cabinets, options);
    const last = nearestCabinet(bundle.last, input.cabinets, options);
    if (first === null && last === null) continue;
    const reversed = first === null || (last !== null && last.distance < first.distance);
    ways.set(id, {
      id,
      cabinetId: ((reversed ? last : first) as Hit).id,
      reversed,
      parent: null,
      ownM: bundle.lengthM,
      sharedM: 0,
    });
  }
  // Bundles that leave another one, ring by ring outwards from the cabinets.
  for (;;) {
    const reached = [...ways.keys()].map((id) => all.get(id) as Oriented);
    const found: BundleWay[] = [];
    for (const [id, bundle] of all) {
      if (ways.has(id)) continue;
      const first = nearestRoute(bundle.first, reached, options.touchM);
      const last = nearestRoute(bundle.last, reached, options.touchM);
      if (first === null && last === null) continue;
      const reversed = first === null || (last !== null && last.distance < first.distance);
      const hit = (reversed ? last : first) as Hit & { atM: number };
      const parent = ways.get(hit.id) as BundleWay;
      const atM = fromCabinet(parent, hit.atM);
      found.push({
        id,
        cabinetId: parent.cabinetId,
        reversed,
        parent: { id: parent.id, atM },
        ownM: bundle.lengthM,
        sharedM: parent.sharedM + atM,
      });
    }
    if (found.length === 0) return ways;
    for (const way of found) ways.set(way.id, way);
  }
}

const ORIGIN_ORDER = { bundle: 0, cabinet: 1, single: 2, none: 3 } as const;

/** The single of each box: nearest pairs first, one single per box and one box per single. */
function singleEnds(
  input: PathsInput,
  singles: ReadonlyMap<string, Oriented>,
  options: PathOptions,
): Map<string, { endId: string; reversed: boolean }> {
  const pairs: { singleId: string; endId: string; reversed: boolean; distance: number }[] = [];
  for (const [singleId, single] of singles) {
    for (const end of input.ends) {
      const first = distanceToSymbol(single.first, end);
      const last = distanceToSymbol(single.last, end);
      const d = Math.min(first, last);
      if (d <= options.boxReachM) {
        pairs.push({ singleId, endId: end.id, reversed: first < last, distance: d });
      }
    }
  }
  pairs.sort(
    (a, b) =>
      a.distance - b.distance ||
      (a.endId < b.endId ? -1 : a.endId > b.endId ? 1 : a.singleId < b.singleId ? -1 : 1),
  );
  const out = new Map<string, { endId: string; reversed: boolean }>();
  const taken = new Set<string>();
  for (const pair of pairs) {
    if (out.has(pair.singleId) || taken.has(pair.endId)) continue;
    out.set(pair.singleId, { endId: pair.endId, reversed: pair.reversed });
    taken.add(pair.endId);
  }
  return out;
}

export function networkPaths(input: PathsInput, options: PathOptions = PATH_OPTIONS): NetworkPaths {
  const bundles = bundleWays(input, options);
  const bundleLines = new Map(input.bundles.map((route) => [route.id, orient(route)]));
  const lines = new Map(input.singles.map((route) => [route.id, orient(route)]));
  const boxOf = singleEnds(input, lines, options);

  const originOf = (single: Oriented, start: Point): SingleOrigin | null => {
    const marked = single.route.start;
    const bundle = (): SingleOrigin | null => {
      const hit = nearestRoute(start, bundleLines.values(), options.touchM);
      if (hit === null) return null;
      const way = bundles.get(hit.id);
      const atM = way?.reversed ? way.ownM - hit.atM : hit.atM;
      return { kind: 'bundle', id: hit.id, atM };
    };
    const cabinet = (): SingleOrigin | null => {
      const hit = nearestCabinet(start, input.cabinets, options);
      return hit === null ? null : { kind: 'cabinet', id: hit.id };
    };
    const other = (): SingleOrigin | null => {
      const hit = nearestRoute(start, lines.values(), options.touchM, single.route.id);
      return hit === null ? null : { kind: 'single', id: hit.id, atM: hit.atM };
    };
    if (marked === 'cabinet') return cabinet() ?? directCabinet(start);
    if (marked === 'single') return other() ?? bundle() ?? cabinet();
    return bundle() ?? cabinet() ?? other();
  };
  /** A single straight from the cabinet that is drawn from a point of the shared path. */
  const directCabinet = (start: Point): SingleOrigin | null => {
    const hit = nearestRoute(start, bundleLines.values(), options.touchM);
    const way = hit === null ? undefined : bundles.get(hit.id);
    return way === undefined ? null : { kind: 'cabinet', id: way.cabinetId };
  };

  const singles = new Map<string, SingleWay>();
  for (const [id, single] of lines) {
    const box = boxOf.get(id);
    if (box !== undefined) {
      const start = box.reversed ? single.last : single.first;
      singles.set(id, {
        id,
        reversed: box.reversed,
        endId: box.endId,
        origin: originOf(single, start),
      });
      continue;
    }
    // No box at either end: it starts at the end on a bundle, else at the one on a cabinet, else
    // at the one on another single.
    const first = originOf(single, single.first);
    const last = originOf(single, single.last);
    const reversed = ORIGIN_ORDER[last?.kind ?? 'none'] < ORIGIN_ORDER[first?.kind ?? 'none'];
    singles.set(id, { id, reversed, endId: null, origin: reversed ? last : first });
  }

  const paths = new Map<string, BoxPath>();
  const singleOfEnd = new Map([...boxOf].map(([singleId, box]) => [box.endId, singleId]));
  for (const end of input.ends) {
    paths.set(end.id, pathTo(end.id, singleOfEnd.get(end.id) ?? null, bundles, singles, lines));
  }
  return { bundles, singles, paths };
}

function pathTo(
  endId: string,
  singleId: string | null,
  bundles: ReadonlyMap<string, BundleWay>,
  singles: ReadonlyMap<string, SingleWay>,
  lines: ReadonlyMap<string, Oriented>,
): BoxPath {
  const none = {
    endId,
    cabinetId: null,
    singleId,
    sharedSingles: [],
    bundle: null,
    bundlePiece: null,
    sharedBundles: [],
    connector: false,
    lengthM: null,
  };
  if (singleId === null) return { ...none, unclear: 'no_single' };
  const sharedSingles: PathPiece[] = [];
  const seen = new Set([singleId]);
  let way = singles.get(singleId) as SingleWay;
  let lengthM = (lines.get(singleId) as Oriented).lengthM;
  while (way.origin?.kind === 'single') {
    const { id, atM } = way.origin;
    const next = singles.get(id);
    if (next === undefined || seen.has(id)) return { ...none, sharedSingles, unclear: 'no_start' };
    seen.add(id);
    const total = (lines.get(id) as Oriented).lengthM;
    const piece = next.reversed ? { fromM: atM, toM: total } : { fromM: 0, toM: atM };
    sharedSingles.push({ routeId: id, ...piece });
    lengthM += piece.toM - piece.fromM;
    way = next;
  }
  const origin = way.origin;
  if (origin === null) return { ...none, sharedSingles, unclear: 'no_start' };
  if (origin.kind === 'cabinet') {
    return { ...none, cabinetId: origin.id, sharedSingles, lengthM, unclear: null };
  }
  const bundle = { id: origin.id, atM: origin.atM };
  const own = bundles.get(origin.id);
  if (own === undefined) {
    return { ...none, sharedSingles, bundle, connector: true, unclear: 'no_cabinet' };
  }
  const pieceOf = (b: BundleWay, atM: number): PathPiece =>
    b.reversed
      ? { routeId: b.id, fromM: b.ownM - atM, toM: b.ownM }
      : { routeId: b.id, fromM: 0, toM: atM };
  const sharedBundles: PathPiece[] = [];
  for (let at = own.parent; at !== null;) {
    const parent = bundles.get(at.id) as BundleWay;
    sharedBundles.unshift(pieceOf(parent, at.atM));
    at = parent.parent;
  }
  return {
    endId,
    cabinetId: own.cabinetId,
    singleId,
    sharedSingles,
    bundle,
    bundlePiece: pieceOf(own, bundle.atM),
    sharedBundles,
    connector: true,
    unclear: null,
    lengthM: lengthM + bundle.atM + own.sharedM,
  };
}
