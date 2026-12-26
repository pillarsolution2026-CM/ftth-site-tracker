import {
  DRAWING_VIEW_VERSION,
  type DrawingProblemCode,
  type DrawingProblemList,
  type DrawingView,
  type HandleLook,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';

/**
 * «عارض الرسومات» on the phone (ADR-077): the web's drawing viewer (ADR-039) for reading only.
 * The drawing as drawn (from the server's view of the file), its layers on / off, and the
 * drawing errors of the draft as red rings. The view is the drawing point at the centre of the
 * screen plus a scale (pixels per drawing unit); Y points up in the drawing and down on the
 * screen. Every frame keeps only what is on screen and big enough to see, grouped by colour, so
 * the phone draws a few long paths instead of thousands of shapes.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ViewTransform {
  /** Drawing point at the centre of the canvas. */
  cx: number;
  cy: number;
  /** Pixels per drawing unit. */
  scale: number;
}

export interface ScaleLimits {
  min: number;
  max: number;
}

/** Zoom of the + / − buttons, per press. */
export const ZOOM_STEP = 1.5;
/** As the web: zoom out to 1 / 100 000 of the fit, in to a million times it. */
export const ZOOM_OUT_LIMIT = 100_000;
export const ZOOM_IN_LIMIT = 1_000_000;

export function toScreen(tf: ViewTransform, size: Size, x: number, y: number) {
  return {
    x: (x - tf.cx) * tf.scale + size.width / 2,
    y: size.height / 2 - (y - tf.cy) * tf.scale,
  };
}

export function toWorld(tf: ViewTransform, size: Size, sx: number, sy: number) {
  return {
    x: (sx - size.width / 2) / tf.scale + tf.cx,
    y: (size.height / 2 - sy) / tf.scale + tf.cy,
  };
}

/** The drawing rectangle seen on the canvas. */
export function visibleBounds(tf: ViewTransform, size: Size): Bounds {
  const a = toWorld(tf, size, 0, size.height);
  const b = toWorld(tf, size, size.width, 0);
  return { minX: a.x, minY: a.y, maxX: b.x, maxY: b.y };
}

/** The whole drawing inside the canvas with a margin; a drawing of no extent gets scale 1. */
export function fitTransform(bounds: Bounds, size: Size, padding = 24): ViewTransform {
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  const availW = Math.max(1, size.width - padding * 2);
  const availH = Math.max(1, size.height - padding * 2);
  const scale = Math.min(w > 0 ? availW / w : Infinity, h > 0 ? availH / h : Infinity);
  return {
    cx: (bounds.minX + bounds.maxX) / 2,
    cy: (bounds.minY + bounds.maxY) / 2,
    scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
  };
}

export function scaleLimits(fit: ViewTransform): ScaleLimits {
  return { min: fit.scale / ZOOM_OUT_LIMIT, max: fit.scale * ZOOM_IN_LIMIT };
}

/** Zooms by `factor` (> 1 zooms in) keeping the drawing point under (sx, sy) where it is. */
export function zoomAt(
  tf: ViewTransform,
  size: Size,
  sx: number,
  sy: number,
  factor: number,
  limits: ScaleLimits,
): ViewTransform {
  if (!Number.isFinite(factor) || factor <= 0) return tf;
  const scale = Math.min(limits.max, Math.max(limits.min, tf.scale * factor));
  const anchor = toWorld(tf, size, sx, sy);
  return {
    scale,
    cx: anchor.x - (sx - size.width / 2) / scale,
    cy: anchor.y + (sy - size.height / 2) / scale,
  };
}

/** The drawing follows the finger: a move of (dx, dy) pixels. */
export function panBy(tf: ViewTransform, dx: number, dy: number): ViewTransform {
  return { ...tf, cx: tf.cx - dx / tf.scale, cy: tf.cy + dy / tf.scale };
}

/** The web's window around a problem place: 60 drawing units, wider for a very large drawing. */
export const FOCUS_WINDOW_UNITS = 60;

export function focusTransform(x: number, y: number, extents: Bounds, size: Size): ViewTransform {
  const span = Math.max(extents.maxX - extents.minX, extents.maxY - extents.minY);
  const half = Math.max(FOCUS_WINDOW_UNITS / 2, span / 200);
  const side = Math.max(1, Math.min(size.width, size.height));
  return { cx: x, cy: y, scale: side / (2 * half) };
}

// ---------- the view from the server ----------

/** The server's answer is not a drawing view this app can read. */
export class DrawingViewUnreadableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DrawingViewUnreadableError';
  }
}

const HEX = /^#[0-9a-f]{6}$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function fail(what: string): never {
  throw new DrawingViewUnreadableError(`Drawing view: ${what}`);
}

/**
 * Checks the shape of the view (`DrawingViewSchema`) in one plain pass: a large drawing holds
 * millions of numbers, which a schema library reads too slowly on a phone. Fields the phone does
 * not draw (insert, vertices, arc, ellipse) are kept as they come.
 */
export function parseDrawingView(raw: unknown): DrawingView {
  if (!isRecord(raw) || raw.version !== DRAWING_VIEW_VERSION) fail('unknown version');
  if (typeof raw.cadFileId !== 'string') fail('cadFileId');
  const extents = raw.extents;
  if (
    !isRecord(extents) ||
    !isNumber(extents.minX) ||
    !isNumber(extents.minY) ||
    !isNumber(extents.maxX) ||
    !isNumber(extents.maxY)
  ) {
    fail('extents');
  }
  if (!Array.isArray(raw.layers) || !Array.isArray(raw.entities)) fail('lists');
  if (typeof raw.truncated !== 'boolean') fail('truncated');
  for (const layer of raw.layers as unknown[]) {
    if (
      !isRecord(layer) ||
      typeof layer.name !== 'string' ||
      typeof layer.color !== 'string' ||
      !HEX.test(layer.color) ||
      typeof layer.visible !== 'boolean'
    ) {
      fail('layer');
    }
  }
  for (const entity of raw.entities as unknown[]) {
    if (
      !isRecord(entity) ||
      typeof entity.handle !== 'string' ||
      !Number.isInteger(entity.layer) ||
      (entity.layer as number) < 0 ||
      !(entity.color === null || (typeof entity.color === 'string' && HEX.test(entity.color))) ||
      typeof entity.kind !== 'string' ||
      !Array.isArray(entity.paths) ||
      !Array.isArray(entity.texts)
    ) {
      fail('entity');
    }
    for (const path of entity.paths as unknown[]) {
      if (!Array.isArray(path) || path.length < 4) fail('path');
      for (const value of path as unknown[]) if (!isNumber(value)) fail('path point');
    }
    for (const text of entity.texts as unknown[]) {
      if (
        !isRecord(text) ||
        !isNumber(text.x) ||
        !isNumber(text.y) ||
        !isNumber(text.height) ||
        !isNumber(text.rotation) ||
        typeof text.text !== 'string'
      ) {
        fail('text');
      }
    }
  }
  return raw as unknown as DrawingView;
}

// ---------- the scene ----------

export interface DrawingScene {
  view: DrawingView;
  /** minX, minY, maxX, maxY per entity, in drawing units. */
  boxes: Float64Array;
  /** Colour each entity is drawn in on the black canvas. */
  colors: readonly string[];
}

/** Text boxes are only estimated: reach ≈ characters × this × height (the web's factor). */
const TEXT_WIDTH_FACTOR = 0.8;

/** As AutoCAD on black (the web, ADR-051): a black or near-black stroke is drawn white. */
export function screenColor(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 16 ? '#ffffff' : hex;
}

export function buildScene(view: DrawingView): DrawingScene {
  const boxes = new Float64Array(view.entities.length * 4);
  const colors: string[] = [];
  view.entities.forEach((entity, index) => {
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
    for (const text of entity.texts) {
      const reach = Math.max(text.height, text.text.length * text.height * TEXT_WIDTH_FACTOR);
      minX = Math.min(minX, text.x - reach);
      maxX = Math.max(maxX, text.x + reach);
      minY = Math.min(minY, text.y - reach);
      maxY = Math.max(maxY, text.y + reach);
    }
    if (minX === Infinity) {
      minX = 0;
      minY = 0;
      maxX = 0;
      maxY = 0;
    }
    boxes[index * 4] = minX;
    boxes[index * 4 + 1] = minY;
    boxes[index * 4 + 2] = maxX;
    boxes[index * 4 + 3] = maxY;
    colors.push(screenColor(entity.color ?? view.layers[entity.layer]?.color ?? '#ffffff'));
  });
  return { view, boxes, colors };
}

/** Layers that are off or frozen in the drawing start hidden (the web's rule). */
export function initialHidden(view: DrawingView): Set<number> {
  const hidden = new Set<number>();
  view.layers.forEach((layer, index) => {
    if (!layer.visible) hidden.add(index);
  });
  return hidden;
}

/** Indexes of the layers whose name holds `query` (any case); all of them when it is empty. */
export function matchLayers(view: DrawingView, query: string): number[] {
  const needle = query.trim().toLowerCase();
  const out: number[] = [];
  view.layers.forEach((layer, index) => {
    if (needle === '' || layer.name.toLowerCase().includes(needle)) out.push(index);
  });
  return out;
}

// ---------- problem places ----------

export interface ProblemPlace {
  x: number;
  y: number;
  code: DrawingProblemCode;
  blocking: boolean;
}

/** Every place of the revision's drawing errors, in drawing units; errors before warnings. */
export function problemPlaces(list: DrawingProblemList | null): ProblemPlace[] {
  if (!list) return [];
  const places = list.items.flatMap((problem) =>
    problem.items.map((item) => ({
      x: item.drawingX,
      y: item.drawingY,
      code: problem.code,
      blocking: problem.severity === 'error',
    })),
  );
  return [...places.filter((p) => p.blocking), ...places.filter((p) => !p.blocking)];
}

// ---------- one frame ----------

/** Shapes smaller than this on screen (px, both sides) are skipped. */
export const MIN_SHAPE_PX = 0.5;
/** Points closer than this (px) to the last one kept are dropped. */
const MIN_STEP_PX = 0.75;
/** Texts smaller than this on screen (px of text height) are not drawn. */
export const MIN_TEXT_PX = 4;
/** Font size per CAD text height (the web's factor). */
export const TEXT_FONT_FACTOR = 1.35;
/** What one frame draws at most; past it the screen asks to zoom in for the rest. */
export const MAX_FRAME_POINTS = 60_000;
export const MAX_FRAME_TEXTS = 400;
const MARKER_MARGIN_PX = 16;

export interface FrameStroke {
  color: string;
  /** 0..1; absent = 1. The As-Built site map fades the original by `HandleLook` (ADR-097). */
  alpha?: number;
  /** SVG path data in screen pixels: «M x y L x y …» per drawing path. */
  d: string;
}

export interface FrameText {
  alpha?: number;
  x: number;
  y: number;
  /** Font size in px. */
  size: number;
  /** Degrees, counter-clockwise (as in the drawing). */
  rotation: number;
  text: string;
  color: string;
}

export interface FrameMarker {
  x: number;
  y: number;
  /** Index into the problem places. */
  index: number;
  blocking: boolean;
}

export interface Frame {
  strokes: FrameStroke[];
  texts: FrameText[];
  markers: FrameMarker[];
  /** Not everything on screen was drawn (too many points or texts): zoom in for the rest. */
  capped: boolean;
}

/** How faded each look of the original is (the base map most), as on the web. */
export const LOOK_ALPHA: Record<HandleLook | 'base', number> = {
  base: 0.22,
  faint: 0.5,
  strong: 1,
  hidden: 0,
};

const px1 = (value: number) => Math.round(value * 10) / 10;

/** Adds one drawing path in screen pixels to `parts`; returns how many points it kept. */
function appendPath(
  parts: string[],
  path: readonly number[],
  tf: ViewTransform,
  size: Size,
): number {
  const n = path.length - (path.length % 2);
  const halfW = size.width / 2;
  const halfH = size.height / 2;
  let lastX = 0;
  let lastY = 0;
  let count = 0;
  let d = '';
  for (let i = 0; i + 1 < n; i += 2) {
    const sx = ((path[i] as number) - tf.cx) * tf.scale + halfW;
    const sy = halfH - ((path[i + 1] as number) - tf.cy) * tf.scale;
    const last = i + 2 >= n;
    if (
      count > 0 &&
      !last &&
      Math.abs(sx - lastX) < MIN_STEP_PX &&
      Math.abs(sy - lastY) < MIN_STEP_PX
    ) {
      continue;
    }
    d += `${count === 0 ? 'M' : 'L'}${px1(sx)} ${px1(sy)}`;
    lastX = sx;
    lastY = sy;
    count++;
  }
  if (count >= 2) parts.push(d);
  return count;
}

/** What to draw for this view: strokes by colour, texts and the problem rings on screen. */
export function frameOf(
  scene: DrawingScene,
  tf: ViewTransform,
  size: Size,
  hidden: ReadonlySet<number>,
  places: readonly ProblemPlace[],
  /**
   * How the As-Built drawing shows each entity by its handle (ADR-097): `hidden` is skipped (the
   * scene draws it again), the rest are faded by `LOOK_ALPHA`; an entity not named is the base map.
   */
  looks?: ReadonlyMap<string, HandleLook>,
): Frame {
  const seen = visibleBounds(tf, size);
  const { entities } = scene.view;
  const b = scene.boxes;
  const byColor = new Map<string, string[]>();
  const alphaOf = new Map<string, number>();
  const texts: FrameText[] = [];
  let points = 0;
  let capped = false;
  for (let i = 0; i < entities.length; i++) {
    const o = i * 4;
    const minX = b[o] as number;
    const minY = b[o + 1] as number;
    const maxX = b[o + 2] as number;
    const maxY = b[o + 3] as number;
    if (minX > seen.maxX || maxX < seen.minX || minY > seen.maxY || maxY < seen.minY) continue;
    const entity = entities[i];
    if (!entity || hidden.has(entity.layer)) continue;
    const named = looks?.get(entity.handle);
    if (named === 'hidden') continue;
    const alpha = looks === undefined ? 1 : LOOK_ALPHA[named ?? 'base'];
    const color = scene.colors[i] ?? '#ffffff';
    const group = alpha === 1 ? color : `${color}|${alpha}`;
    alphaOf.set(group, alpha);
    const tiny = (maxX - minX) * tf.scale < MIN_SHAPE_PX && (maxY - minY) * tf.scale < MIN_SHAPE_PX;
    if (!tiny && !capped && entity.paths.length > 0) {
      let parts = byColor.get(group);
      if (!parts) {
        parts = [];
        byColor.set(group, parts);
      }
      for (const path of entity.paths) {
        points += appendPath(parts, path, tf, size);
        if (points > MAX_FRAME_POINTS) {
          capped = true;
          break;
        }
      }
    }
    for (const text of entity.texts) {
      const height = text.height * tf.scale;
      if (height < MIN_TEXT_PX || height > 2000 || text.text.trim() === '') continue;
      const at = toScreen(tf, size, text.x, text.y);
      const reach = height * Math.max(1, text.text.length);
      if (
        at.x < -reach ||
        at.x > size.width + reach ||
        at.y < -reach ||
        at.y > size.height + reach
      ) {
        continue;
      }
      if (texts.length >= MAX_FRAME_TEXTS) {
        capped = true;
        break;
      }
      texts.push({
        x: px1(at.x),
        y: px1(at.y),
        size: px1(height * TEXT_FONT_FACTOR),
        rotation: text.rotation,
        text: text.text,
        color,
        ...(alpha === 1 ? {} : { alpha }),
      });
    }
  }
  const markers: FrameMarker[] = [];
  places.forEach((place, index) => {
    const at = toScreen(tf, size, place.x, place.y);
    if (
      at.x < -MARKER_MARGIN_PX ||
      at.x > size.width + MARKER_MARGIN_PX ||
      at.y < -MARKER_MARGIN_PX ||
      at.y > size.height + MARKER_MARGIN_PX
    ) {
      return;
    }
    markers.push({ x: px1(at.x), y: px1(at.y), index, blocking: place.blocking });
  });
  const strokes = [...byColor].map(([group, parts]) => {
    const alpha = alphaOf.get(group) ?? 1;
    return {
      color: group.split('|')[0] as string,
      ...(alpha === 1 ? {} : { alpha }),
      d: parts.join(''),
    };
  });
  return { strokes: strokes.filter((stroke) => stroke.d !== ''), texts, markers, capped };
}

/** A refused or failed call in words. */
export function viewErrorKey(error: unknown): MessageKey {
  if (error instanceof DrawingViewUnreadableError) return 'mobileDrawings.viewer.unreadable';
  if (!(error instanceof ApiError)) return 'errors.INTERNAL';
  return `errors.${error.code}`;
}
