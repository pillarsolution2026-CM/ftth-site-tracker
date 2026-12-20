import {
  applyDrawingToCrs,
  drawingToCrsRotationDeg,
  drawingToCrsScale,
  fitDrawingToCrs,
  type DrawingView,
  type FitFeature,
} from '@ftth/shared';
import { resolveColor, screenColor } from '@/features/design-revisions/model/drawing-scene';
import type { Bounds, Viewport } from './map-model';

/**
 * The drawing itself under the element map (owner, 2026-12-20): black as the CAD screen (ADR-051),
 * every shown layer in its own colour, buildings, roads and texts. The view (ADR-039) is in drawing
 * units; `fitDrawingToCrs` lays it on the features (project CRS). Coordinates here are CRS metres
 * minus `origin`, so a canvas keeps full precision far from the CRS origin.
 */
export const MAP_BG = '#000000';
/** Paths per chunk: a frame strokes only the chunks on screen. */
const CHUNK_VERTICES = 4_000;
/** Texts smaller than this (px of height) are not drawn; at most this many per frame. */
export const MIN_TEXT_PX = 4;
export const MAX_FRAME_TEXTS = 600;
/** Font size per CAD text height (the CAD screen's factor). */
export const TEXT_FONT_FACTOR = 1.35;

export interface BackgroundChunk {
  color: string;
  /** Flat [x0, y0, x1, y1, …] per polyline, origin-relative metres. */
  paths: Float64Array[];
  bounds: Bounds;
}

export interface BackgroundText {
  x: number;
  y: number;
  /** Text height in metres. */
  height: number;
  /** Degrees, counter-clockwise. */
  rotation: number;
  text: string;
  color: string;
}

export interface DrawingBackground {
  originX: number;
  originY: number;
  chunks: BackgroundChunk[];
  texts: BackgroundText[];
}

function emptyBounds(): Bounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

/** The drawing in the features' CRS, or null when the features do not fix where it lies. */
export function buildBackground(
  view: DrawingView,
  features: readonly FitFeature[],
): DrawingBackground | null {
  const fit = fitDrawingToCrs(view, features);
  if (!fit) return null;
  const scale = drawingToCrsScale(fit);
  const turn = drawingToCrsRotationDeg(fit);
  const [originX, originY] = applyDrawingToCrs(
    fit,
    (view.extents.minX + view.extents.maxX) / 2,
    (view.extents.minY + view.extents.maxY) / 2,
  );
  const open = new Map<string, { chunk: BackgroundChunk; vertices: number }>();
  const chunks: BackgroundChunk[] = [];
  const texts: BackgroundText[] = [];
  for (const entity of view.entities) {
    const layer = view.layers[entity.layer];
    if (layer && !layer.visible) continue;
    const color = screenColor(resolveColor(entity, view.layers, entity.layer, false));
    for (const path of entity.paths) {
      const n = Math.floor(path.length / 2);
      if (n < 2) continue;
      let slot = open.get(color);
      if (!slot || slot.vertices + n > CHUNK_VERTICES) {
        slot = { chunk: { color, paths: [], bounds: emptyBounds() }, vertices: 0 };
        open.set(color, slot);
        chunks.push(slot.chunk);
      }
      const out = new Float64Array(n * 2);
      const b = slot.chunk.bounds;
      for (let i = 0; i < n; i++) {
        const [X, Y] = applyDrawingToCrs(fit, path[2 * i] as number, path[2 * i + 1] as number);
        const x = X - originX;
        const y = Y - originY;
        out[2 * i] = x;
        out[2 * i + 1] = y;
        if (x < b.minX) b.minX = x;
        if (x > b.maxX) b.maxX = x;
        if (y < b.minY) b.minY = y;
        if (y > b.maxY) b.maxY = y;
      }
      slot.chunk.paths.push(out);
      slot.vertices += n;
    }
    for (const text of entity.texts) {
      if (text.text.trim() === '') continue;
      const [X, Y] = applyDrawingToCrs(fit, text.x, text.y);
      texts.push({
        x: X - originX,
        y: Y - originY,
        height: text.height * scale,
        rotation: text.rotation + turn,
        text: text.text,
        color,
      });
    }
  }
  return { originX, originY, chunks, texts };
}

/** Canvas transform (origin-relative metres → screen px): `ctx.setTransform(...)`. */
export function backgroundTransform(
  bg: Pick<DrawingBackground, 'originX' | 'originY'>,
  vp: Viewport,
): [number, number, number, number, number, number] {
  const k = 1 / vp.metresPerPixel;
  return [
    k,
    0,
    0,
    -k,
    vp.widthPx / 2 + (bg.originX - vp.centerX) * k,
    vp.heightPx / 2 + (vp.centerY - bg.originY) * k,
  ];
}

/** The part of the drawing on screen, origin-relative metres. */
function seen(bg: Pick<DrawingBackground, 'originX' | 'originY'>, vp: Viewport): Bounds {
  const halfW = (vp.widthPx / 2) * vp.metresPerPixel;
  const halfH = (vp.heightPx / 2) * vp.metresPerPixel;
  return {
    minX: vp.centerX - halfW - bg.originX,
    maxX: vp.centerX + halfW - bg.originX,
    minY: vp.centerY - halfH - bg.originY,
    maxY: vp.centerY + halfH - bg.originY,
  };
}

export function visibleChunks(bg: DrawingBackground, vp: Viewport): BackgroundChunk[] {
  const s = seen(bg, vp);
  return bg.chunks.filter(
    (c) =>
      c.bounds.maxX >= s.minX &&
      c.bounds.minX <= s.maxX &&
      c.bounds.maxY >= s.minY &&
      c.bounds.minY <= s.maxY,
  );
}

export interface ScreenText {
  sx: number;
  sy: number;
  /** Font size in px. */
  px: number;
  rotation: number;
  text: string;
  color: string;
}

/** Texts big enough to read and on screen, at most `MAX_FRAME_TEXTS`. */
export function visibleTexts(bg: DrawingBackground, vp: Viewport): ScreenText[] {
  const k = 1 / vp.metresPerPixel;
  const [, , , , ox, oy] = backgroundTransform(bg, vp);
  const out: ScreenText[] = [];
  for (const text of bg.texts) {
    const px = text.height * k;
    if (px < MIN_TEXT_PX || px > 2000) continue;
    const sx = ox + text.x * k;
    const sy = oy - text.y * k;
    const reach = px * Math.max(1, text.text.length);
    if (sx < -reach || sx > vp.widthPx + reach || sy < -reach || sy > vp.heightPx + reach) {
      continue;
    }
    out.push({
      sx,
      sy,
      px: px * TEXT_FONT_FACTOR,
      rotation: text.rotation,
      text: text.text,
      color: text.color,
    });
    if (out.length >= MAX_FRAME_TEXTS) break;
  }
  return out;
}
