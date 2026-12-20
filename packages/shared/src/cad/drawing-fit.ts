import type { DrawingView, DrawingViewEntity } from './drawing-view.schemas.js';

/**
 * Lays the drawing view (ADR-039, drawing units) under the features of a revision (project CRS,
 * metres) without the placement itself: each point feature names the drawing entity it was read
 * from (`sourceHandle`), so the drawn centre of that entity and the feature's point are one pair,
 * and a similarity transform (shift, rotation, one scale: what a placement is, ADR-032) is fitted
 * to all pairs by least squares. Pairs far off the first fit (a feature moved by a correction) are
 * dropped and the fit repeated. Pure; used by the web and the phone alike.
 *
 * X = a·x − b·y + tx, Y = b·x + a·y + ty.
 */
export interface DrawingToCrs {
  a: number;
  b: number;
  tx: number;
  ty: number;
}

export interface FitPair {
  /** Drawing units. */
  x: number;
  y: number;
  /** Project CRS. */
  X: number;
  Y: number;
}

/** A feature as the fit needs it (an `OfflineFeature` fits). */
export interface FitFeature {
  sourceHandle?: string | undefined;
  geometry:
    | { type: 'Point'; coordinates: readonly [number, number] }
    | { type: 'LineString'; coordinates: readonly (readonly [number, number])[] };
}

/** A pair this far (metres) from the fit, or 3 × the median, whichever is more, is dropped. */
export const FIT_MIN_TOLERANCE_M = 0.5;
/** The fit is refused when the median pair is still farther than this (metres). */
export const FIT_MAX_MEDIAN_M = 2;

export function applyDrawingToCrs(t: DrawingToCrs, x: number, y: number): [number, number] {
  return [t.a * x - t.b * y + t.tx, t.b * x + t.a * y + t.ty];
}

/** Drawing units → metres of the fit. */
export function drawingToCrsScale(t: DrawingToCrs): number {
  return Math.hypot(t.a, t.b);
}

/** Degrees, counter-clockwise: how much the drawing turns on its way into the CRS. */
export function drawingToCrsRotationDeg(t: DrawingToCrs): number {
  return (Math.atan2(t.b, t.a) * 180) / Math.PI;
}

/** Least-squares similarity over the pairs; null for fewer than two distinct points. */
export function fitSimilarity(pairs: readonly FitPair[]): DrawingToCrs | null {
  const n = pairs.length;
  if (n < 2) return null;
  let mx = 0;
  let my = 0;
  let mX = 0;
  let mY = 0;
  for (const p of pairs) {
    mx += p.x;
    my += p.y;
    mX += p.X;
    mY += p.Y;
  }
  mx /= n;
  my /= n;
  mX /= n;
  mY /= n;
  let norm = 0;
  let dot = 0;
  let cross = 0;
  for (const p of pairs) {
    const px = p.x - mx;
    const py = p.y - my;
    const qx = p.X - mX;
    const qy = p.Y - mY;
    norm += px * px + py * py;
    dot += px * qx + py * qy;
    cross += px * qy - py * qx;
  }
  if (!(norm > 0)) return null;
  const a = dot / norm;
  const b = cross / norm;
  if (!Number.isFinite(a) || !Number.isFinite(b) || (a === 0 && b === 0)) return null;
  return { a, b, tx: mX - (a * mx - b * my), ty: mY - (b * mx + a * my) };
}

function residual(t: DrawingToCrs, p: FitPair): number {
  const [X, Y] = applyDrawingToCrs(t, p.x, p.y);
  return Math.hypot(X - p.X, Y - p.Y);
}

function median(values: number[]): number {
  const sorted = [...values].sort((u, v) => u - v);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** The fit with far pairs dropped; null when it does not hold (too few pairs or too loose). */
export function robustFit(pairs: readonly FitPair[]): DrawingToCrs | null {
  let kept = [...pairs];
  let fit = fitSimilarity(kept);
  for (let round = 0; fit && round < 3; round++) {
    const current = fit;
    const errors = pairs.map((p) => residual(current, p));
    const tolerance = Math.max(FIT_MIN_TOLERANCE_M, 3 * median(errors));
    const next = pairs.filter((_, i) => (errors[i] as number) <= tolerance);
    if (next.length === kept.length) break;
    kept = next;
    fit = fitSimilarity(kept);
  }
  if (!fit || kept.length < 2) return null;
  const final = fit;
  return median(kept.map((p) => residual(final, p))) <= FIT_MAX_MEDIAN_M ? final : null;
}

/** Where an entity is drawn: the centre of its shapes, else its insertion point, else its text. */
export function entityAnchor(entity: DrawingViewEntity): [number, number] | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const path of entity.paths) {
    for (let i = 0; i + 1 < path.length; i += 2) {
      const x = path[i] as number;
      const y = path[i + 1] as number;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (minX !== Infinity) return [(minX + maxX) / 2, (minY + maxY) / 2];
  if (entity.insert) return [entity.insert.x, entity.insert.y];
  const text = entity.texts[0];
  return text ? [text.x, text.y] : null;
}

/** One pair per point feature whose source entity is in the view. */
export function drawingFitPairs(view: DrawingView, features: readonly FitFeature[]): FitPair[] {
  const byHandle = new Map<string, DrawingViewEntity>();
  for (const entity of view.entities) byHandle.set(entity.handle.toUpperCase(), entity);
  const pairs: FitPair[] = [];
  for (const feature of features) {
    if (feature.geometry.type !== 'Point' || !feature.sourceHandle) continue;
    const entity = byHandle.get(feature.sourceHandle.toUpperCase());
    const anchor = entity ? entityAnchor(entity) : null;
    if (!anchor) continue;
    const [X, Y] = feature.geometry.coordinates;
    pairs.push({ x: anchor[0], y: anchor[1], X, Y });
  }
  return pairs;
}

/** The drawing view → project CRS, or null when the features do not fix it. */
export function fitDrawingToCrs(
  view: DrawingView,
  features: readonly FitFeature[],
): DrawingToCrs | null {
  return robustFit(drawingFitPairs(view, features));
}
