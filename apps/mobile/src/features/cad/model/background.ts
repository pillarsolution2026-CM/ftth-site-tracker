import {
  applySimilarity,
  composeSimilarity,
  rotationDegOf,
  scaleOf,
  solvePlacement,
  sourceToProject,
  type Point,
} from '@ftth/geo';
import type {
  DrawingView,
  DrawingViewEntity,
  HandleLook,
  SyncDrawingBackground,
} from '@ftth/shared';
import type { CadMode } from '@ftth/ui-tokens';
import {
  frameOf,
  type DrawingScene,
  type Frame,
  type Size,
  type ViewTransform,
} from '../../drawings/model/drawing-viewer';
import type { Viewport } from './viewport';

/**
 * The drawing itself under the network features of «خريطة الموقع» (owner 2026-12-20): the
 * server's view of the file (ADR-039), placed in the project CRS once when it is downloaded, with
 * the revision's frozen unit factor and placement solved as the build solves them (`@ftth/geo`),
 * so the phone draws it with the same camera as the features. Only what is drawn is kept (layers
 * that are off in the drawing, block data and grips are dropped), to the centimetre, which keeps
 * the file on the phone small.
 */

/** Gzip size of a view the phone downloads and keeps; a bigger one is left on the server. */
export const BACKGROUND_MAX_GZIP_BYTES = 24 * 1024 * 1024;

const cm = (value: number) => Math.round(value * 100) / 100;

/** Drawing units → project CRS metres, and the turn / scale texts take with it. */
export interface DrawingPlacement {
  toProject(p: Point): Point;
  rotationDeg: number;
  scale: number;
}

export function drawingPlacement(meta: SyncDrawingBackground): DrawingPlacement {
  const metresPerUnit = Number(meta.metresPerUnit);
  if (!Number.isFinite(metresPerUnit) || metresPerUnit <= 0) {
    throw new RangeError('Drawing unit factor must be positive');
  }
  const placement = meta.placement;
  const sourceCrs = placement?.sourceCrs ?? 'project';
  const solution = solvePlacement({
    projectEpsg: meta.crsEpsg,
    metresPerUnit,
    sourceCrs,
    points: placement?.points ?? [],
    fitScaleWithTwoPoints: placement?.fitScaleWithTwoPoints ?? false,
    adjust: placement?.adjust ?? { dx: 0, dy: 0, rotationDeg: 0, scale: 1, pivot: null },
  });
  const rotationDeg = rotationDegOf(solution.total);
  const scale = scaleOf(solution.total) * metresPerUnit;
  if (sourceCrs === 'project') {
    // Unit factor then a similarity: one similarity, cheap for every point of a large drawing.
    const whole = composeSimilarity(solution.total, {
      a: metresPerUnit,
      b: 0,
      tx: 0,
      ty: 0,
    });
    return { toProject: (p) => applySimilarity(whole, p), rotationDeg, scale };
  }
  const toSource = sourceToProject(sourceCrs, meta.crsEpsg, metresPerUnit);
  return {
    toProject: (p) => applySimilarity(solution.total, toSource(p)),
    rotationDeg,
    scale,
  };
}

/** The view in project CRS metres, without what the phone never draws. */
export function placeView(view: DrawingView, place: DrawingPlacement): DrawingView {
  const keptLayers = view.layers.map((layer) => layer.visible);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  const entities: DrawingViewEntity[] = [];
  for (const entity of view.entities) {
    if (!keptLayers[entity.layer]) continue;
    const paths: number[][] = [];
    for (const path of entity.paths) {
      const out: number[] = [];
      for (let i = 0; i + 1 < path.length; i += 2) {
        const p = place.toProject({ x: path[i] as number, y: path[i + 1] as number });
        const x = cm(p.x);
        const y = cm(p.y);
        // A point on the last one kept (to the centimetre) draws nothing.
        if (out.length >= 2 && out[out.length - 2] === x && out[out.length - 1] === y) continue;
        out.push(x, y);
        grow(x, y);
      }
      if (out.length >= 4) paths.push(out);
    }
    const texts = entity.texts.flatMap((text) => {
      if (text.text.trim() === '') return [];
      const p = place.toProject({ x: text.x, y: text.y });
      grow(p.x, p.y);
      return [
        {
          x: cm(p.x),
          y: cm(p.y),
          height: Math.round(text.height * place.scale * 1000) / 1000,
          rotation: Math.round((text.rotation + place.rotationDeg) * 10) / 10,
          text: text.text,
        },
      ];
    });
    if (paths.length === 0 && texts.length === 0) continue;
    entities.push({
      handle: entity.handle,
      layer: entity.layer,
      color: entity.color,
      kind: entity.kind,
      paths,
      texts,
    });
  }
  return {
    version: view.version,
    cadFileId: view.cadFileId,
    extents:
      minX === Infinity
        ? { minX: 0, minY: 0, maxX: 0, maxY: 0 }
        : { minX: cm(minX), minY: cm(minY), maxX: cm(maxX), maxY: cm(maxY) },
    layers: view.layers,
    entities,
    truncated: view.truncated,
  };
}

// ---------- drawing it under the features ----------

/** The camera of the features as the drawing viewer's transform (pixels per metre). */
export function transformOf(vp: Viewport): ViewTransform {
  return { cx: vp.centerX, cy: vp.centerY, scale: 1 / vp.metresPerPixel };
}

/**
 * The frame is built for a window this many times the screen (each way), so a pan shows drawing
 * that is already there while the next frame is built.
 */
export const FRAME_MARGIN = 2;

/** A frame built for one camera; the screen moves it with a transform until the next one. */
export interface PlacedFrame {
  frame: Frame;
  /** The camera it was built for. */
  at: Viewport;
}

/** On white (day), strokes near white are drawn black, as AutoCAD on a white background. */
export function dayColor(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 230 ? '#000000' : hex;
}

export function buildPlacedFrame(
  scene: DrawingScene,
  vp: Viewport,
  mode: CadMode,
  looks?: ReadonlyMap<string, HandleLook>,
): PlacedFrame {
  const size: Size = { width: vp.widthPx * FRAME_MARGIN, height: vp.heightPx * FRAME_MARGIN };
  const frame = frameOf(scene, transformOf(vp), size, new Set(), [], looks);
  const color = mode === 'day' ? dayColor : (hex: string) => hex;
  return {
    at: vp,
    frame: {
      ...frame,
      strokes: frame.strokes.map((stroke) => ({ ...stroke, color: color(stroke.color) })),
      texts: frame.texts.map((text) => ({ ...text, color: color(text.color) })),
      markers: [],
    },
  };
}

/**
 * How the frame built for `at` sits on the screen of `now`: its pixels scaled by `k`, then moved
 * by (tx, ty) screen pixels. The frame's pixel (0, 0) is the top-left corner of its window, which
 * is FRAME_MARGIN times `at`'s screen around the same centre.
 */
export function frameTransform(at: Viewport, now: Viewport): { k: number; tx: number; ty: number } {
  const worldX = at.centerX - (at.widthPx * FRAME_MARGIN * at.metresPerPixel) / 2;
  const worldY = at.centerY + (at.heightPx * FRAME_MARGIN * at.metresPerPixel) / 2;
  return {
    k: at.metresPerPixel / now.metresPerPixel,
    tx: now.widthPx / 2 + (worldX - now.centerX) / now.metresPerPixel,
    ty: now.heightPx / 2 - (worldY - now.centerY) / now.metresPerPixel,
  };
}

/**
 * True when the frame of `at` no longer serves `now`: the zoom changed enough that lines would
 * look thick or thin, or the screen left the window the frame was built for.
 */
export function frameIsStale(at: Viewport, now: Viewport): boolean {
  const ratio = at.metresPerPixel / now.metresPerPixel;
  if (ratio > 1.25 || ratio < 0.8) return true;
  if (at.widthPx !== now.widthPx || at.heightPx !== now.heightPx) return true;
  const halfW = (at.widthPx * FRAME_MARGIN * at.metresPerPixel) / 2;
  const halfH = (at.heightPx * FRAME_MARGIN * at.metresPerPixel) / 2;
  const seenW = (now.widthPx * now.metresPerPixel) / 2;
  const seenH = (now.heightPx * now.metresPerPixel) / 2;
  return (
    now.centerX - seenW < at.centerX - halfW ||
    now.centerX + seenW > at.centerX + halfW ||
    now.centerY - seenH < at.centerY - halfH ||
    now.centerY + seenH > at.centerY + halfH
  );
}
