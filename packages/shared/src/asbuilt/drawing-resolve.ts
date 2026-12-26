import { networkPaths, type NetworkPaths, type Point, type Polyline } from '@ftth/geo';
import { cabinetNameKey } from '../cad/text-roles.js';
import type { FeatureType, ItemStatus } from '../design/feature-types.js';
import type { AsBuiltEdit, AsBuiltGeometry, ElementChanges } from './asbuilt.schemas.js';
import type { DrawingElement, DrawingStateSource } from './drawing-state.schemas.js';

/**
 * `all`: what the screen shows — waiting work and changes too («بانتظار المراجعة»).
 * `accepted`: approved work and changes only — what a certificate may take.
 */
export type DrawingMode = 'all' | 'accepted';

/** An element as it stands: the design under its approved (and, on screen, waiting) changes. */
export interface ResolvedElement {
  readonly base: DrawingElement;
  readonly id: string;
  /** `ring` after «رينج», `box` after it is taken back. */
  readonly type: FeatureType;
  readonly geometry: AsBuiltGeometry;
  readonly moved: boolean;
  readonly cancelled: boolean;
  readonly code: string | null;
  readonly kind: string | null;
  readonly status: ItemStatus;
  readonly cabinetKey: string | null;
  /** Changes of it that wait for review. */
  readonly waiting: readonly AsBuiltEdit[];
  /** Still to be built: not cancelled and still in the design. */
  readonly live: boolean;
}

/** Name of the element's cabinet as `cabinetNameKey`; a cabinet: its own. */
function cabinetKeyOf(base: DrawingElement, code: string | null): string | null {
  const name = base.type === 'cabinet' ? code : base.cabinet;
  const key = name === null ? '' : cabinetNameKey(name);
  return key === '' ? null : key;
}

export function resolveElements(
  source: DrawingStateSource,
  mode: DrawingMode,
): Map<string, ResolvedElement> {
  const approved = new Map(source.approved.map((state) => [state.featureId, state]));
  const pending = new Map<string, AsBuiltEdit[]>();
  for (const edit of source.pending) {
    if (edit.status !== 'pending') continue;
    const list = pending.get(edit.featureId);
    if (list === undefined) pending.set(edit.featureId, [edit]);
    else list.push(edit);
  }
  const numbers = new Map(source.numbers.map((number) => [number.featureId, number.code]));
  const out = new Map<string, ResolvedElement>();
  for (const base of source.elements) {
    if (mode === 'accepted' && base.pendingAdd) continue;
    const state = approved.get(base.id);
    const waiting = pending.get(base.id) ?? [];
    let type: FeatureType = state?.convertedTo ?? base.type;
    let geometry = state && state.geometryVersion > 0 ? state.geometry : base.geometry;
    let moved = base.origin === 'design' && (state?.geometryVersion ?? 0) > 0;
    let cancelled = state?.cancelled ?? false;
    let changes: ElementChanges = state?.changes ?? {};
    // The label a new element came with is already its code («14» in cabinet 1-4 → «1-4/14»).
    const labelled = base.origin === 'added' ? 1 : 0;
    let label = state && state.labelVersion > labelled ? state.label : null;
    if (mode === 'all') {
      for (const edit of waiting) {
        if (edit.kind === 'move' || edit.kind === 'reshape') {
          geometry = edit.geometry ?? geometry;
          moved = true;
        } else if (edit.kind === 'label') label = edit.label;
        else if (edit.kind === 'cancel') cancelled = true;
        else if (edit.kind === 'restore') cancelled = false;
        else if (edit.kind === 'convert') type = edit.convertTo ?? type;
        else if (edit.kind === 'change') changes = { ...changes, ...edit.changes };
      }
    }
    // The certificate's number wins: it is the last word on it, given after every change.
    const code = numbers.get(base.id) ?? changes.code ?? label ?? base.code;
    out.set(base.id, {
      base,
      id: base.id,
      type,
      geometry,
      moved,
      cancelled,
      code,
      kind: changes.kind ?? base.kind,
      status: changes.status ?? base.status,
      cabinetKey: cabinetKeyOf(base, base.type === 'cabinet' ? base.code : null),
      waiting,
      live: !cancelled && !base.removed,
    });
  }
  return out;
}

const toPoint = ([x, y]: readonly [number, number]): Point => ({ x, y });

export function lineOf(geometry: AsBuiltGeometry): Polyline | null {
  return geometry.type === 'LineString' ? geometry.coordinates.map(toPoint) : null;
}
export function pointOf(geometry: AsBuiltGeometry): Point | null {
  return geometry.type === 'Point' ? toPoint(geometry.coordinates) : null;
}

/** The ways of a Secondary as it stands; a General has none. */
export function pathsOf(
  source: DrawingStateSource,
  elements: ReadonlyMap<string, ResolvedElement>,
): NetworkPaths {
  if (source.drawing.kind !== 'secondary') {
    return { bundles: new Map(), singles: new Map(), paths: new Map() };
  }
  const live = [...elements.values()].filter((element) => element.live);
  const symbols = (types: readonly FeatureType[]) =>
    live.flatMap((element) => {
      const at = pointOf(element.geometry);
      if (at === null || !types.includes(element.type)) return [];
      // A moved symbol is where it was put; what it drew stays at the old place.
      const area = element.moved || !element.base.area ? null : element.base.area.map(toPoint);
      return [{ id: element.id, at, area }];
    });
  const routes = (single: boolean) =>
    live.flatMap((element) => {
      const line = element.type === 'route' ? lineOf(element.geometry) : null;
      const ways = element.base.ways;
      if (line === null || ways === null || (ways === 1) !== single) return [];
      return [{ id: element.id, line, start: element.moved ? undefined : element.base.start }];
    });
  return networkPaths({
    cabinets: symbols(['cabinet']),
    bundles: routes(false),
    singles: routes(true),
    ends: symbols(['box', 'ring']),
  });
}
