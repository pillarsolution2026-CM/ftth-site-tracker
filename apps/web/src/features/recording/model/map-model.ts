import { distance, distanceToSegment, type Point } from '@ftth/geo';
import {
  compareElements,
  type AsBuiltFeatureState,
  type FeatureType,
  type OfflineFeature,
  type OfflineFeatureGeometry,
  type RouteEnds,
} from '@ftth/shared';

/**
 * The element map over project-CRS coordinates (metres, y north; never WGS 84). The screen's y
 * axis points down. Everything here is pure; the SVG component only draws what this returns.
 */
export interface Viewport {
  centerX: number;
  centerY: number;
  metresPerPixel: number;
  widthPx: number;
  heightPx: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** 1 mm to 5 km per pixel: from a manhole cover to a whole city. */
export const MIN_METRES_PER_PIXEL = 0.001;
export const MAX_METRES_PER_PIXEL = 5000;
/** A tap or click this close (pixels) to an element picks it. */
export const PICK_TOLERANCE_PX = 20;

const clampScale = (mpp: number): number =>
  Math.min(MAX_METRES_PER_PIXEL, Math.max(MIN_METRES_PER_PIXEL, mpp));

/** An element as drawn: the approved As-Built geometry over the design where there is one. */
export interface MapFeature {
  id: string;
  type: FeatureType;
  code: string | null;
  hasCabinet: boolean;
  /** ADR-091: a route's design length (m) and the codes at its ends, which name it. */
  lengthM: string | null;
  routeEnds?: RouteEnds;
  /** Where it is now: the approved As-Built geometry, else the design. */
  geometry: OfflineFeatureGeometry;
  /** The design geometry, drawn dashed under it; null while As-Built = design. */
  design: OfflineFeatureGeometry | null;
}

export function mapFeatures(
  features: readonly OfflineFeature[],
  asBuilt: readonly AsBuiltFeatureState[],
): MapFeature[] {
  const approved = new Map(asBuilt.map((state) => [state.featureId, state]));
  return features.map((feature) => {
    const state = approved.get(feature.id);
    return {
      id: feature.id,
      type: feature.type,
      code: feature.code,
      hasCabinet: feature.hasCabinet ?? false,
      lengthM: feature.lengthM,
      ...(feature.routeEnds ? { routeEnds: feature.routeEnds } : {}),
      geometry: state ? state.geometry : feature.geometry,
      design: state ? feature.geometry : null,
    };
  });
}

type Coordinates = readonly (readonly [number, number])[];

export function coordinatesOf(geometry: OfflineFeatureGeometry): Coordinates {
  return geometry.type === 'Point' ? [geometry.coordinates] : geometry.coordinates;
}

export function boundsOf(features: readonly Pick<MapFeature, 'geometry'>[]): Bounds | null {
  let bounds: Bounds | null = null;
  for (const feature of features) {
    for (const [x, y] of coordinatesOf(feature.geometry)) {
      bounds = bounds
        ? {
            minX: Math.min(bounds.minX, x),
            minY: Math.min(bounds.minY, y),
            maxX: Math.max(bounds.maxX, x),
            maxY: Math.max(bounds.maxY, y),
          }
        : { minX: x, minY: y, maxX: x, maxY: y };
    }
  }
  return bounds;
}

export function fitBounds(
  bounds: Bounds,
  widthPx: number,
  heightPx: number,
  paddingPx = 24,
  minSpanM = 20,
): Viewport {
  const usableW = Math.max(1, widthPx - 2 * paddingPx);
  const usableH = Math.max(1, heightPx - 2 * paddingPx);
  // At least 20 m across, so one lonely point is not zoomed to a pixel.
  const spanX = Math.max(bounds.maxX - bounds.minX, minSpanM);
  const spanY = Math.max(bounds.maxY - bounds.minY, minSpanM);
  return {
    centerX: (bounds.minX + bounds.maxX) / 2,
    centerY: (bounds.minY + bounds.maxY) / 2,
    metresPerPixel: clampScale(Math.max(spanX / usableW, spanY / usableH)),
    widthPx,
    heightPx,
  };
}

export function toScreen(vp: Viewport, x: number, y: number): { sx: number; sy: number } {
  return {
    sx: vp.widthPx / 2 + (x - vp.centerX) / vp.metresPerPixel,
    sy: vp.heightPx / 2 - (y - vp.centerY) / vp.metresPerPixel,
  };
}

export function toWorld(vp: Viewport, sx: number, sy: number): Point {
  return {
    x: vp.centerX + (sx - vp.widthPx / 2) * vp.metresPerPixel,
    y: vp.centerY - (sy - vp.heightPx / 2) * vp.metresPerPixel,
  };
}

/** Moves the drawing with the pointer by (dx, dy) pixels. */
export function pan(vp: Viewport, dxPx: number, dyPx: number): Viewport {
  return {
    ...vp,
    centerX: vp.centerX - dxPx * vp.metresPerPixel,
    centerY: vp.centerY + dyPx * vp.metresPerPixel,
  };
}

/** Zooms by `factor` (> 1 zooms in) keeping the world point under (focusX, focusY) fixed. */
export function zoomAt(vp: Viewport, factor: number, focusX: number, focusY: number): Viewport {
  if (!Number.isFinite(factor) || factor <= 0) return vp;
  const anchor = toWorld(vp, focusX, focusY);
  const scaled = { ...vp, metresPerPixel: clampScale(vp.metresPerPixel / factor) };
  const moved = toWorld(scaled, focusX, focusY);
  return {
    ...scaled,
    centerX: scaled.centerX + (anchor.x - moved.x),
    centerY: scaled.centerY + (anchor.y - moved.y),
  };
}

/** The viewport keeps its zoom and moves to the element (the list picked it). */
export function centerOn(vp: Viewport, feature: Pick<MapFeature, 'geometry'>): Viewport {
  const bounds = boundsOf([feature]);
  if (!bounds) return vp;
  return {
    ...vp,
    centerX: (bounds.minX + bounds.maxX) / 2,
    centerY: (bounds.minY + bounds.maxY) / 2,
  };
}

/** Distance in metres from `p` to a geometry. */
export function distanceToGeometry(geometry: OfflineFeatureGeometry, p: Point): number {
  if (geometry.type === 'Point') {
    const [x, y] = geometry.coordinates;
    return distance(p, { x, y });
  }
  const coords = geometry.coordinates;
  let best = Infinity;
  for (let i = 1; i < coords.length; i++) {
    const [ax, ay] = coords[i - 1] ?? [0, 0];
    const [bx, by] = coords[i] ?? [0, 0];
    best = Math.min(best, distanceToSegment(p, { x: ax, y: ay }, { x: bx, y: by }));
  }
  return best;
}

/**
 * The element at a screen point: the nearest within the tolerance; points win close calls
 * against routes because they sit on top of them.
 */
export function pickAt(
  features: readonly MapFeature[],
  vp: Viewport,
  sx: number,
  sy: number,
  tolerancePx = PICK_TOLERANCE_PX,
): MapFeature | null {
  const at = toWorld(vp, sx, sy);
  const tolerance = tolerancePx * vp.metresPerPixel;
  let best: { feature: MapFeature; score: number } | null = null;
  for (const feature of features) {
    const d = distanceToGeometry(feature.geometry, at);
    if (d > tolerance) continue;
    const score = d + (feature.geometry.type === 'LineString' ? tolerance / 2 : 0);
    if (!best || score < best.score) best = { feature, score };
  }
  return best?.feature ?? null;
}

/** Elements whose bounds touch the screen (culling before drawing). */
export function visibleFeatures(features: readonly MapFeature[], vp: Viewport): MapFeature[] {
  const halfW = (vp.widthPx / 2) * vp.metresPerPixel;
  const halfH = (vp.heightPx / 2) * vp.metresPerPixel;
  const view: Bounds = {
    minX: vp.centerX - halfW,
    maxX: vp.centerX + halfW,
    minY: vp.centerY - halfH,
    maxY: vp.centerY + halfH,
  };
  return features.filter((feature) => {
    const b = boundsOf([feature]);
    return (
      b !== null &&
      b.maxX >= view.minX &&
      b.minX <= view.maxX &&
      b.maxY >= view.minY &&
      b.minY <= view.maxY
    );
  });
}

/** SVG path data of a route in screen pixels (a point has none). */
export function pathData(geometry: OfflineFeatureGeometry, vp: Viewport): string {
  if (geometry.type === 'Point') return '';
  return geometry.coordinates
    .map(([x, y], i) => {
      const { sx, sy } = toScreen(vp, x, y);
      return `${i === 0 ? 'M' : 'L'}${sx.toFixed(1)} ${sy.toFixed(1)}`;
    })
    .join(' ');
}

// ---------- the list beside the map ----------

/**
 * Case-insensitive match of the code, the type or the shown name (a route's end codes, ADR-091),
 * for the searchable list. `name` is the name as shown, without its isolate marks.
 */
export function matchesSearch(
  feature: Pick<MapFeature, 'code' | 'type'>,
  name: string,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return (
    (feature.code ?? '').toLowerCase().includes(needle) ||
    feature.type.toLowerCase().includes(needle) ||
    name.toLowerCase().includes(needle)
  );
}

/** The list beside the map in reading order: by type, then codes as numbers (user test item 35). */
export const inListOrder = (features: readonly MapFeature[]): MapFeature[] =>
  [...features].sort(compareElements);
