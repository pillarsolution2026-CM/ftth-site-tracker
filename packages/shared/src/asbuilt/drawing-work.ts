import {
  coversSpan,
  locateOnLine,
  missingSpans,
  routeWay,
  spanOnWay,
  spansLength,
  spansOnRoutes,
  type LineSpan,
  type NetworkPaths,
  type Polyline,
  type RouteWay,
} from '@ftth/geo';
import { addExact, compareExact } from '../common/exact-decimal.js';
import {
  isLinearMetreUnit,
  lineWorkOf,
  type LineWork,
  type LineWorkReading,
} from '../contracts/line-work.js';
import { PART_GAP_M, PART_OFF_ROUTE_M } from '../execution/line-part.schemas.js';
import type { DrawingStateSource, RecordedWork } from './drawing-state.schemas.js';
import { lineOf, type DrawingMode, type ResolvedElement } from './drawing-resolve.js';

/** A recorded line with what it means and where it lies on the drawing. */
export interface PlacedWork {
  readonly line: RecordedWork;
  readonly reading: LineWorkReading;
  /** Its length: the typed length of a digging line, or a quantity in metres. */
  readonly lengthM: string | null;
  /** On its own route's line; null = no part marked (or not a route). */
  readonly own: LineSpan | null;
  /** Everything the part covers, with the stretches other routes draw. */
  readonly onRoutes: readonly { readonly routeId: string; readonly span: LineSpan }[];
  /** A marked point is off the route as it is now. */
  readonly off: boolean;
}

const EMPTY: ReadonlyMap<string, readonly LineSpan[]> = new Map();

/** The recorded work of one drawing, placed, with the questions the finish rules ask of it. */
export class DrawingWork {
  readonly byElement = new Map<string, PlacedWork[]>();
  private readonly ways = new Map<string, RouteWay>();
  private readonly laid = new Map<string, LineSpan[]>();
  private readonly trench = new Map<string, LineSpan[]>();
  /** Pulled through existing pipes: no trench needed there, for THIS route only. */
  private readonly pulled = new Map<string, Map<string, LineSpan[]>>();
  private readonly scopes: ReadonlyMap<string, readonly string[]>;
  private readonly sharedDig: ReadonlySet<string>;
  readonly ticks: ReadonlySet<string>;

  constructor(
    source: DrawingStateSource,
    private readonly elements: ReadonlyMap<string, ResolvedElement>,
    private readonly net: NetworkPaths,
    mode: DrawingMode,
  ) {
    this.scopes = new Map(source.splitItems.map((item) => [item.workOrderItemId, item.scopes]));
    this.sharedDig = new Set(source.ticks.filter((t) => t.sharedDig).map((t) => t.featureId));
    this.ticks = new Set(
      source.ticks.filter((t) => t.finished).map((t) => `${t.featureId}:${t.stage}`),
    );
    for (const line of source.work) {
      if (mode === 'accepted' && line.status !== 'approved') continue;
      const placed = this.place(line);
      const list = this.byElement.get(line.featureId);
      if (list === undefined) this.byElement.set(line.featureId, [placed]);
      else list.push(placed);
    }
    for (const list of this.byElement.values()) for (const placed of list) this.cover(placed);
  }

  lineOf(routeId: string): Polyline | null {
    const element = this.elements.get(routeId);
    return element ? lineOf(element.geometry) : null;
  }

  wayOf(routeId: string): RouteWay {
    const known = this.ways.get(routeId);
    if (known !== undefined) return known;
    const way = routeWay(routeId, this.net, (id) => this.lineOf(id) as Polyline);
    this.ways.set(routeId, way);
    return way;
  }

  private place(line: RecordedWork): PlacedWork {
    const reading = lineWorkOf(line);
    const lengthM =
      line.dimensions?.lengthM ?? (isLinearMetreUnit(line.unit) ? line.quantity : null);
    const none = { line, reading, lengthM, own: null, onRoutes: [], off: false };
    const { part, featureId } = line;
    if (part === null || this.lineOf(featureId) === null) return none;
    const way = this.wayOf(featureId);
    let span: LineSpan;
    let offM = 0;
    if (part.kind === 'whole') span = { fromM: 0, toM: way.lengthM };
    else if (part.kind === 'between') {
      const [ax, ay] = part.from;
      const [bx, by] = part.to;
      const between = spanOnWay(way, { x: ax, y: ay }, { x: bx, y: by });
      span = between;
      offM = between.offM;
    } else {
      const [x, y] = part.at;
      const place = locateOnLine(way.line, { x, y });
      span = { fromM: place.atM, toM: place.atM };
      offM = place.distance;
    }
    const onRoutes = spansOnRoutes(way, span);
    return {
      line,
      reading,
      lengthM,
      own: onRoutes.find((piece) => piece.routeId === featureId)?.span ?? null,
      onRoutes,
      off: offM > PART_OFF_ROUTE_M,
    };
  }

  private cover(placed: PlacedWork): void {
    const { work } = placed.reading;
    const id = placed.line.featureId;
    if (work === 'lay' || work === 'pull') {
      if (placed.own !== null) push(this.laid, id, placed.own);
      if (work === 'pull') {
        const mine = this.pulled.get(id) ?? new Map<string, LineSpan[]>();
        this.pulled.set(id, mine);
        for (const { routeId, span } of placed.onRoutes) push(mine, routeId, span);
      }
    } else if (work === 'dig' || work === 'crossing') {
      for (const { routeId, span } of placed.onRoutes) push(this.trench, routeId, span);
    }
  }

  of(elementId: string, ...works: readonly LineWork[]): PlacedWork[] {
    const list = this.byElement.get(elementId) ?? [];
    return works.length === 0 ? list : list.filter((p) => works.includes(p.reading.work));
  }

  laidSpans(routeId: string): readonly LineSpan[] {
    return this.laid.get(routeId) ?? [];
  }

  /** Where `routeId` has its trench, for the way of `forId` (its own pulling counts there). */
  trenchSpans(routeId: string, forId: string): readonly LineSpan[] {
    return [
      ...(this.trench.get(routeId) ?? []),
      ...((this.pulled.get(forId) ?? EMPTY).get(routeId) ?? []),
    ];
  }

  /** Metres of `piece` not laid yet; 0 = done. An existing route is there already. */
  notLaidM(routeId: string, piece: LineSpan): number {
    if (this.isExisting(routeId)) return 0;
    return left(piece, this.laidSpans(routeId));
  }

  /** Metres of `piece` with no digging yet, for the way of `forId`. */
  notDugM(routeId: string, piece: LineSpan, forId: string): number {
    if (this.isExisting(routeId) || this.sharedDig.has(routeId)) return 0;
    return left(piece, this.trenchSpans(routeId, forId));
  }

  isExisting(elementId: string): boolean {
    return this.elements.get(elementId)?.status === 'existing';
  }

  /** Σ quantity of the element's lines of these works. */
  quantity(elementId: string, ...works: readonly LineWork[]): string {
    return addExact('0', ...this.of(elementId, ...works).map((p) => p.line.quantity));
  }

  /**
   * ADR-083: something of `works` is recorded on the element, and every work-order line of it that
   * the contractors split has all its parts.
   */
  complete(elementId: string, ...works: readonly LineWork[]): boolean {
    const lines = this.of(elementId, ...works);
    if (lines.length === 0) return false;
    const items = new Set(lines.map((p) => p.line.workOrderItemId));
    return [...items].every((item) => {
      const mine = lines.filter((p) => p.line.workOrderItemId === item);
      const scopes = this.scopes.get(item) ?? [];
      return scopes.every((scope) => mine.some((p) => p.line.scope === scope));
    });
  }

  isPositive(quantity: string): boolean {
    return compareExact(quantity, '0') > 0;
  }
}

function push(map: Map<string, LineSpan[]>, key: string, span: LineSpan): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [span]);
  else list.push(span);
}

/** What `done` leaves of `piece`, as metres; 0 when it is covered up to a finger's width. */
function left(piece: LineSpan, done: readonly LineSpan[]): number {
  if (coversSpan(piece, done, PART_GAP_M)) return 0;
  const open = missingSpans(piece, done, PART_GAP_M);
  return open.length === 0 ? piece.toM - piece.fromM : spansLength(open);
}
