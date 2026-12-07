import { createProjectCrs, solvePlacement, type PlacementSolution, type Point } from '@ftth/geo';
import {
  MAX_CONTROL_POINTS,
  PlacementSchema,
  withGeneralCabinetPoints,
  type CadMappingView,
  type ControlPoint,
  type Placement,
  type PlacementAdjust,
  type PlacementDrawing,
  type PlacementItem,
  type PlacementSourceCrs,
  normalizeDecimalInput,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';
import type { Placemark } from './kml';

/**
 * Where the drawing sits on the earth, on the phone (ADR-035, ADR-074 part 5-C2): source CRS,
 * control points (typed, from the phone's GPS, a KML / KMZ, or the General's cabinets) and the
 * fit, solved exactly as the build solves it (`@ftth/geo`). The hand adjustment is kept as saved
 * (Move / Rotate / Scale stay on the web).
 */
export interface PlacementForm {
  sourceCrs: PlacementSourceCrs;
  points: ControlPoint[];
  fitScaleWithTwoPoints: boolean;
  adjust: PlacementAdjust;
}

export const NEUTRAL_ADJUST: PlacementAdjust = {
  dx: 0,
  dy: 0,
  rotationDeg: 0,
  scale: 1,
  pivot: null,
};

const isNeutral = (adjust: PlacementAdjust) =>
  adjust.dx === 0 && adjust.dy === 0 && adjust.rotationDeg === 0 && adjust.scale === 1;

/** The saved placement; on a first visit the detected source CRS is suggested (Red Belt). */
export function initialPlacement(view: CadMappingView): PlacementForm {
  const saved = view.mapping?.placement;
  if (saved) {
    return {
      sourceCrs: saved.sourceCrs,
      points: saved.points.map((point) => ({ ...point })),
      fitScaleWithTwoPoints: saved.fitScaleWithTwoPoints,
      adjust: { ...saved.adjust },
    };
  }
  const suggested = view.mapping ? null : view.crsDetection?.suggestedSourceCrs;
  return {
    sourceCrs: suggested === 'egypt_red_belt' ? 'egypt_red_belt' : 'project',
    points: [],
    fitScaleWithTwoPoints: false,
    adjust: { ...NEUTRAL_ADJUST },
  };
}

/** The payload's `placement`: null when the drawing is used as drawn. */
export function toPlacement(form: PlacementForm): Placement | null {
  if (form.sourceCrs === 'project' && form.points.length === 0 && isNeutral(form.adjust))
    return null;
  const adjust = isNeutral(form.adjust) ? { ...NEUTRAL_ADJUST } : form.adjust;
  const parsed = PlacementSchema.safeParse({ ...form, adjust });
  return parsed.success ? parsed.data : null;
}

export const placementSignature = (form: PlacementForm): string =>
  JSON.stringify(toPlacement(form));

export type PlacementSolved =
  { ok: true; solution: PlacementSolution } | { ok: false; error: 'degenerate' | 'conversion' };

/** Solved on the phone exactly as the worker will at build. */
export function solve(
  form: PlacementForm,
  projectEpsg: number,
  metresPerUnit: number,
): PlacementSolved {
  try {
    return {
      ok: true,
      solution: solvePlacement({
        projectEpsg,
        metresPerUnit,
        sourceCrs: form.sourceCrs,
        points: form.points,
        fitScaleWithTwoPoints: form.fitScaleWithTwoPoints,
        adjust: form.adjust,
      }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    return {
      ok: false,
      error: /pivot|one drawing spot/.test(message) ? 'degenerate' : 'conversion',
    };
  }
}

/** Next free id for a new control point ("P1", "P2", …). */
export function nextPointId(points: readonly ControlPoint[]): string {
  const used = new Set(points.map((point) => point.id));
  for (let n = 1; ; n += 1) if (!used.has(`P${String(n)}`)) return `P${String(n)}`;
}

/** Adds points with fresh ids, up to the limit; answers how many did not fit. */
export function addPoints(
  form: PlacementForm,
  points: readonly Omit<ControlPoint, 'id'>[],
): { form: PlacementForm; dropped: number } {
  const next = [...form.points];
  let dropped = 0;
  for (const point of points) {
    if (next.length >= MAX_CONTROL_POINTS) {
      dropped += 1;
      continue;
    }
    next.push({ ...point, id: nextPointId(next) });
  }
  return { form: { ...form, points: next }, dropped };
}

/** The General's cabinets into the placement: earlier cabinet points replaced, others kept. */
export function withCabinets(
  form: PlacementForm,
  suggested: readonly ControlPoint[],
): { form: PlacementForm; dropped: number } {
  const current = toPlacement(form) ?? PlacementSchema.parse({ sourceCrs: form.sourceCrs });
  const { placement, dropped } = withGeneralCabinetPoints(current, suggested, form.sourceCrs);
  return {
    form: {
      sourceCrs: placement.sourceCrs,
      points: placement.points,
      fitScaleWithTwoPoints: placement.fitScaleWithTwoPoints,
      adjust: placement.adjust,
    },
    dropped,
  };
}

// ---------- typed values ----------

/**
 * A decimal typed with Arabic or Latin digits and a dot or comma (hidden direction marks and a
 * minus sign look-alike read too); NaN when empty or bad.
 */
export function readNumber(text: string): number {
  const latin = normalizeDecimalInput(text).replace(/^\u2212/, '-');
  return latin === '' || !/^-?\d+(\.\d+)?$/.test(latin) ? Number.NaN : Number(latin);
}

export const validLatLon = (lat: number, lon: number): boolean =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

// ---------- matching KML names to items ----------

const TYPE_PREFIX = /^(CABINET|CAB|HHI|HH|MH|JOINT|JC|BOX)(?=[\s\-_:#.]|\d)[\s\-_:#.]*/;

/** "Cab 1-7" → "1-7", " hh-04b " → "04B". */
export function normalizeCode(text: string): string {
  return text.trim().toUpperCase().replace(TYPE_PREFIX, '').replace(/\s+/g, '');
}

/** Placemark id → item handle when the name is the code (or a nearby text) of exactly one item. */
export function suggestMatches(
  placemarks: readonly Placemark[],
  items: readonly PlacementItem[],
): Record<string, string> {
  const byCode = new Map<string, PlacementItem[]>();
  for (const item of items) {
    const keys = new Set(
      [item.code, ...item.names].flatMap((name) => (name ? [normalizeCode(name)] : [])),
    );
    for (const key of keys) if (key !== '') byCode.set(key, [...(byCode.get(key) ?? []), item]);
  }
  const proposed = new Map<string, string>();
  const claims = new Map<string, number>();
  for (const placemark of placemarks) {
    const candidates = byCode.get(normalizeCode(placemark.name)) ?? [];
    const only = candidates.length === 1 ? candidates[0] : undefined;
    if (!only) continue;
    proposed.set(placemark.id, only.handle);
    claims.set(only.handle, (claims.get(only.handle) ?? 0) + 1);
  }
  const out: Record<string, string> = {};
  for (const [id, handle] of proposed) if (claims.get(handle) === 1) out[id] = handle;
  return out;
}

export const itemLabel = (item: PlacementItem): string => item.code ?? `#${item.handle}`;
export const itemOption = (item: PlacementItem): string =>
  item.names.length > 0 ? `${itemLabel(item)} (${item.names.join(' · ')})` : itemLabel(item);

/** Items whose code, nearby texts or handle contain the search (case ignored). */
export function matchItems(items: readonly PlacementItem[], search: string): PlacementItem[] {
  const needle = normalizeCode(search);
  if (needle === '') return [...items];
  return items.filter((item) =>
    [item.code, ...item.names, item.handle].some(
      (name) => name !== null && normalizeCode(name).includes(needle),
    ),
  );
}

// ---------- the preview (project CRS metres, no base map) ----------

export interface PreviewShape {
  routes: Point[][];
  items: { point: Point; type: PlacementItem['featureType'] }[];
  /** Each control point: where the drawing puts it, where it should be, and if it is used. */
  controls: { id: string; placed: Point; target: Point; excluded: boolean; outlier: boolean }[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

/** The drawing at its new place, through the same solution the build uses. */
export function previewShape(
  drawing: PlacementDrawing | null,
  points: readonly ControlPoint[],
  solution: PlacementSolution,
  projectEpsg: number,
): PreviewShape {
  const crs = createProjectCrs(projectEpsg);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (p: Point) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
    return p;
  };
  const routes = (drawing?.lines ?? []).map((line) =>
    line.map(([x, y]) => grow(solution.toProject({ x, y }))),
  );
  const items = (drawing?.items ?? []).map((item) => ({
    point: grow(solution.toProject({ x: item.x, y: item.y })),
    type: item.featureType,
  }));
  const residuals = new Map(solution.residuals.map((r) => [r.id, r]));
  const controls = points.map((point) => ({
    id: point.id,
    placed: grow(solution.toProject(point.drawing)),
    target: grow(crs.fromWgs84({ lon: point.lon, lat: point.lat })),
    excluded: point.excluded,
    outlier: residuals.get(point.id)?.outlier ?? false,
  }));
  return {
    routes,
    items,
    controls,
    bounds: Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null,
  };
}

// ---------- errors ----------

const REFUSALS = [
  'NOT_SECONDARY',
  'NOT_CURRENT',
  'SECONDARY_BUILDING',
  'SECONDARY_NOT_BUILT',
  'SECONDARY_REBUILD_NEEDED',
  'GENERAL_BUILDING',
  'GENERAL_NOT_BUILT',
  'GENERAL_NOT_PLACED',
] as const;

/** A failed «من كبائن الرئيسي»: each 409 reason in words, else the generic failure. */
export function cabinetsErrorKey(error: unknown): MessageKey {
  if (error instanceof ApiError && error.code === 'CONFLICT') {
    const reason = (error.details as { reason?: unknown } | undefined)?.reason;
    const known = REFUSALS.find((r) => r === reason);
    if (known) return `mapping.placement.cabinets.refusal.${known}`;
  }
  return error instanceof ApiError && error.code === 'FORBIDDEN'
    ? 'errors.FORBIDDEN'
    : 'mapping.placement.cabinets.failed';
}
