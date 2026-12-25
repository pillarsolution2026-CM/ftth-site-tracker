import {
  compareElements,
  INVISIBLE_MARKS,
  type FeatureType,
  type OfflineFeature,
} from '@ftth/shared';
import { coordinatesOf, fitBounds, toScreen, type Bounds, type Viewport } from './viewport';

/**
 * The parts of the screen covered by the floating bars of «خريطة الموقع» (the top bar, the tool
 * rail, the element card). The drawing still runs under them; fitting and centring aim at the
 * part left free so nothing lands under a bar.
 */
export interface ScreenInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const NO_INSETS: ScreenInsets = { top: 0, bottom: 0, left: 0, right: 0 };

/** The free part of the screen, never smaller than a third of it (a very short phone). */
function freeRect(widthPx: number, heightPx: number, insets: ScreenInsets) {
  const left = Math.min(Math.max(0, insets.left), widthPx / 3);
  const right = Math.min(Math.max(0, insets.right), widthPx / 3);
  const top = Math.min(Math.max(0, insets.top), heightPx / 3);
  const bottom = Math.min(Math.max(0, insets.bottom), heightPx / 3);
  return {
    left,
    top,
    width: Math.max(1, widthPx - left - right),
    height: Math.max(1, heightPx - top - bottom),
  };
}

/** `fitBounds`, aimed at the free part of the screen: the bounds' centre sits at its centre. */
export function fitBoundsInside(
  bounds: Bounds,
  widthPx: number,
  heightPx: number,
  insets: ScreenInsets = NO_INSETS,
  paddingPx = 24,
): Viewport {
  const free = freeRect(widthPx, heightPx, insets);
  const fitted = fitBounds(bounds, free.width, free.height, paddingPx);
  return placeAt(
    { ...fitted, widthPx, heightPx },
    fitted.centerX,
    fitted.centerY,
    free.left + free.width / 2,
    free.top + free.height / 2,
  );
}

/** The viewport that shows world point (x, y) at screen point (sx, sy), same scale. */
function placeAt(vp: Viewport, x: number, y: number, sx: number, sy: number): Viewport {
  return {
    ...vp,
    centerX: x - (sx - vp.widthPx / 2) * vp.metresPerPixel,
    centerY: y + (sy - vp.heightPx / 2) * vp.metresPerPixel,
  };
}

/** Close enough to read an element and its neighbours: about 80 m across a phone. */
export const FOUND_METRES_PER_PIXEL = 0.2;

/**
 * Brings a found element to the middle of the free part of the screen. A wide view zooms in to
 * `FOUND_METRES_PER_PIXEL`; a closer view keeps its scale.
 */
export function centerOn(
  vp: Viewport,
  feature: OfflineFeature,
  insets: ScreenInsets = NO_INSETS,
): Viewport {
  const points = coordinatesOf(feature);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const scaled = { ...vp, metresPerPixel: Math.min(vp.metresPerPixel, FOUND_METRES_PER_PIXEL) };
  const free = freeRect(vp.widthPx, vp.heightPx, insets);
  return placeAt(scaled, x, y, free.left + free.width / 2, free.top + free.height / 2);
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EXTENDED_ARABIC_INDIC = '۰۱۲۳۴۵۶۷۸۹';

/** Search text as typed: Arabic digits made plain, hidden marks, spaces and case ignored. */
export function searchKey(text: string): string {
  return text
    .replace(INVISIBLE_MARKS, '')
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_INDIC.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(EXTENDED_ARABIC_INDIC.indexOf(digit)))
    .replace(/\s/g, '')
    .toLowerCase();
}

/** What a search found: the first `limit` elements, and how many matched in all. */
export interface FeatureSearch {
  found: OfflineFeature[];
  total: number;
}

/**
 * Elements of the shown layers whose code contains the typed text, or whose type is named by it
 * (as the web's «ابحث بالكود أو النوع»); a route also by the codes at its ends, its name (ADR-091).
 * Case, spaces and Arabic digits are ignored. Codes that start with the text come first, then the
 * rest in reading order (numbers as numbers: 1-4/2 before 1-4/10); at most `limit` are returned.
 */
export function searchFeatures(
  features: readonly OfflineFeature[],
  query: string,
  visible: ReadonlySet<FeatureType>,
  typeLabel: (type: FeatureType) => string = () => '',
  limit = 30,
): FeatureSearch {
  const key = searchKey(query);
  if (key === '') return { found: [], total: 0 };
  const typeHit = new Map<FeatureType, boolean>();
  const typeMatches = (type: FeatureType) => {
    let hit = typeHit.get(type);
    if (hit === undefined) {
      const label = searchKey(typeLabel(type));
      hit = label !== '' && label.includes(key);
      typeHit.set(type, hit);
    }
    return hit;
  };
  const matches: { feature: OfflineFeature; starts: boolean }[] = [];
  for (const feature of features) {
    if (!visible.has(feature.type)) continue;
    const codes = [feature.code, feature.routeEnds?.fromCode, feature.routeEnds?.toCode]
      .filter((code): code is string => !!code)
      .map(searchKey);
    const at = codes.map((code) => code.indexOf(key));
    if (at.some((index) => index >= 0) || typeMatches(feature.type)) {
      matches.push({ feature, starts: at.includes(0) });
    }
  }
  matches.sort((a, b) =>
    a.starts === b.starts ? compareElements(a.feature, b.feature) : a.starts ? -1 : 1,
  );
  return { found: matches.slice(0, limit).map((entry) => entry.feature), total: matches.length };
}

/** A code label of a point element, drawn beside its circle. */
export interface LabelCandidate {
  id: string;
  sx: number;
  sy: number;
  text: string;
}

/** Rough size of a 13 px label: wide enough that two codes never touch. */
const CHAR_WIDTH_PX = 7.5;
const LABEL_HEIGHT_PX = 15;
export const LABEL_OFFSET_X = 11;
export const LABEL_OFFSET_Y = -7;

/**
 * Which code labels to draw so none overlaps another (a whole drawing shown at once used to pile
 * the codes on each other). Greedy: the selected element first, then in the given order; a label
 * that would touch one already placed, or leave the screen, is skipped. A spatial grid keeps it
 * linear in the number of labels.
 */
export function placeLabels(
  candidates: readonly LabelCandidate[],
  widthPx: number,
  heightPx: number,
  selectedId: string | null = null,
): Set<string> {
  const placed = new Set<string>();
  const cell = 64;
  const grid = new Map<string, { x0: number; y0: number; x1: number; y1: number }[]>();
  const cellsOf = (box: { x0: number; y0: number; x1: number; y1: number }) => {
    const keys: string[] = [];
    for (let cx = Math.floor(box.x0 / cell); cx <= Math.floor(box.x1 / cell); cx += 1) {
      for (let cy = Math.floor(box.y0 / cell); cy <= Math.floor(box.y1 / cell); cy += 1) {
        keys.push(`${cx}:${cy}`);
      }
    }
    return keys;
  };
  const ordered = selectedId
    ? [
        ...candidates.filter((c) => c.id === selectedId),
        ...candidates.filter((c) => c.id !== selectedId),
      ]
    : candidates;
  for (const candidate of ordered) {
    const x0 = candidate.sx + LABEL_OFFSET_X - 2;
    const y1 = candidate.sy + LABEL_OFFSET_Y + 3;
    const box = {
      x0,
      y0: y1 - LABEL_HEIGHT_PX,
      x1: x0 + candidate.text.length * CHAR_WIDTH_PX + 4,
      y1,
    };
    const selected = candidate.id === selectedId;
    if (!selected && (box.x0 < 0 || box.y0 < 0 || box.x1 > widthPx || box.y1 > heightPx)) {
      continue;
    }
    const keys = cellsOf(box);
    const hit = keys.some((key) =>
      (grid.get(key) ?? []).some(
        (other) => box.x0 < other.x1 && other.x0 < box.x1 && box.y0 < other.y1 && other.y0 < box.y1,
      ),
    );
    if (hit) continue;
    placed.add(candidate.id);
    for (const key of keys) grid.set(key, [...(grid.get(key) ?? []), box]);
  }
  return placed;
}

/** The labels of the shown point elements, in screen pixels. */
export function labelCandidates(
  features: readonly OfflineFeature[],
  vp: Viewport,
): LabelCandidate[] {
  const out: LabelCandidate[] = [];
  for (const feature of features) {
    if (feature.geometry.type !== 'Point' || !feature.code) continue;
    const [x, y] = feature.geometry.coordinates;
    const { sx, sy } = toScreen(vp, x, y);
    out.push({ id: feature.id, sx, sy, text: feature.code });
  }
  return out;
}
