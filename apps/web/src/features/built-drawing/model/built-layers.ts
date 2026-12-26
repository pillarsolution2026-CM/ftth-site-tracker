import {
  applyDrawingToCrs,
  drawingToCrsRotationDeg,
  drawingToCrsScale,
  fitDrawingToCrs,
  type DrawingScene,
  type DrawingStateSource,
  type DrawingView,
  type DrawingViewEntity,
  type FitFeature,
  type SceneLine,
} from '@ftth/shared';
import { resolveColor, screenColor } from '@/features/design-revisions/model/drawing-scene';
import type { Bounds } from '@/features/recording/model/map-model';

/**
 * What the As-Built canvas strokes without changing from frame to frame (ADR-097): the original
 * drawing split by how the scene shows each entity, and the scene's own lines. Both are grouped in
 * chunks of one colour and one look, with their bounds, so a frame strokes only the chunks on
 * screen (a drawing of ~20,000 entities stays smooth). Coordinates are project-CRS metres minus
 * `origin`, so the canvas keeps its precision far from the CRS origin (never WGS 84).
 */

/** The look of a stretch of the original drawing: no element owns it, an element as designed, or executed. */
export type BackgroundLook = 'base' | 'faint' | 'strong';

/** Paths per chunk: a frame strokes only the chunks on screen. */
export const CHUNK_VERTICES = 4_000;

/** How faded each look is (the base map most). */
export const LOOK_ALPHA: Record<BackgroundLook, number> = { base: 0.22, faint: 0.5, strong: 1 };

/** The scene's lines: thickness (px), alpha and whether dashed. */
export const LINE_STYLE: Record<
  SceneLine['role'],
  { widthPx: number; alpha: number; dashed: boolean }
> = {
  strong: { widthPx: 4, alpha: 1, dashed: false },
  design: { widthPx: 2, alpha: 0.5, dashed: false },
  plan: { widthPx: 1.5, alpha: 0.45, dashed: true },
  cancelled: { widthPx: 1.5, alpha: 0.5, dashed: true },
  removed: { widthPx: 2, alpha: 0.7, dashed: true },
};

const ROLE_ORDER: Record<SceneLine['role'], number> = {
  plan: 0,
  design: 1,
  cancelled: 2,
  removed: 2,
  strong: 3,
};

/** The colour of a line the original does not name. */
export const FALLBACK_COLOR = '#ffffff';

interface ChunkBase {
  color: string;
  /** Flat [x0, y0, x1, y1, …] per polyline, origin-relative metres. */
  paths: Float64Array[];
  bounds: Bounds;
}
export interface BackgroundChunk extends ChunkBase {
  look: BackgroundLook;
}
export interface LineChunk extends ChunkBase {
  role: SceneLine['role'];
  /** Strong and waiting for review: thick and dashed. */
  waiting: boolean;
}

export interface BackgroundText {
  x: number;
  y: number;
  /** Height in metres. */
  height: number;
  /** Degrees, counter-clockwise. */
  rotation: number;
  text: string;
  color: string;
  look: BackgroundLook;
}

export interface BuiltLayers {
  originX: number;
  originY: number;
  background: BackgroundChunk[];
  texts: BackgroundText[];
  lines: LineChunk[];
  /** The colour of each of `scene.symbols`, in the same order. */
  symbolColors: string[];
  /** The original drawing is laid on the elements. */
  hasBackground: boolean;
}

const emptyBounds = (): Bounds => ({
  minX: Infinity,
  minY: Infinity,
  maxX: -Infinity,
  maxY: -Infinity,
});

/** Each design element's first handle and shape: what `fitDrawingToCrs` lays the drawing by. */
export function fitFeaturesOf(source: DrawingStateSource): FitFeature[] {
  const out: FitFeature[] = [];
  for (const element of source.elements) {
    const handle = element.handles[0];
    if (element.origin !== 'design' || element.removed || handle === undefined) continue;
    out.push({ sourceHandle: handle, geometry: element.geometry });
  }
  return out;
}

/** True when the original drawing can be laid on the elements; else the scene draws them all. */
export const hasOriginal = (source: DrawingStateSource, view: DrawingView | null): boolean =>
  view !== null && fitDrawingToCrs(view, fitFeaturesOf(source)) !== null;

/** Bounds of every element of the source (the canvas fits to them). */
export function elementBounds(source: DrawingStateSource): Bounds | null {
  const b = emptyBounds();
  for (const element of source.elements) {
    const points =
      element.geometry.type === 'Point'
        ? [element.geometry.coordinates]
        : element.geometry.coordinates;
    for (const [x, y] of points) {
      if (x < b.minX) b.minX = x;
      if (x > b.maxX) b.maxX = x;
      if (y < b.minY) b.minY = y;
      if (y > b.maxY) b.maxY = y;
    }
  }
  return b.minX === Infinity ? null : b;
}

/** Chunks of one colour and one look: a new chunk opens when the open one is full. */
class Chunker<T extends ChunkBase> {
  readonly all: T[] = [];
  private readonly open = new Map<string, { chunk: T; vertices: number }>();
  constructor(private readonly make: (color: string, key: string) => T) {}

  add(key: string, color: string, path: Float64Array): void {
    const n = path.length / 2;
    let slot = this.open.get(key);
    if (!slot || slot.vertices + n > CHUNK_VERTICES) {
      slot = { chunk: this.make(color, key), vertices: 0 };
      this.open.set(key, slot);
      this.all.push(slot.chunk);
    }
    const b = slot.chunk.bounds;
    for (let i = 0; i < path.length; i += 2) {
      const x = path[i] as number;
      const y = path[i + 1] as number;
      if (x < b.minX) b.minX = x;
      if (x > b.maxX) b.maxX = x;
      if (y < b.minY) b.minY = y;
      if (y > b.maxY) b.maxY = y;
    }
    slot.chunk.paths.push(path);
    slot.vertices += n;
  }
}

/** Layer colours by name and entities by handle, for the colour of a scene line or symbol. */
export function colorResolver(
  view: DrawingView | null,
): (color: { handle: string | null; layer: string }) => string {
  if (view === null) return () => FALLBACK_COLOR;
  const layerIndex = new Map(view.layers.map((layer, index) => [layer.name, index]));
  const byHandle = new Map<string, DrawingViewEntity>();
  for (const entity of view.entities) byHandle.set(entity.handle, entity);
  return ({ handle, layer }) => {
    const entity = handle === null ? undefined : byHandle.get(handle);
    if (entity !== undefined) {
      return screenColor(resolveColor(entity, view.layers, entity.layer, false));
    }
    const index = layerIndex.get(layer);
    const hex = index === undefined ? undefined : view.layers[index]?.color;
    return hex === undefined ? FALLBACK_COLOR : screenColor(hex);
  };
}

/**
 * The layers of the canvas. With a view that fits the elements the original drawing is laid on
 * them (`fitDrawingToCrs`, the same as the recording map); otherwise only the scene is drawn.
 */
export function buildBuiltLayers(
  source: DrawingStateSource,
  scene: DrawingScene,
  view: DrawingView | null,
): BuiltLayers {
  const fit = view === null ? null : fitDrawingToCrs(view, fitFeaturesOf(source));
  const own = elementBounds(source);
  let originX = own ? (own.minX + own.maxX) / 2 : 0;
  let originY = own ? (own.minY + own.maxY) / 2 : 0;
  if (view !== null && fit !== null) {
    [originX, originY] = applyDrawingToCrs(
      fit,
      (view.extents.minX + view.extents.maxX) / 2,
      (view.extents.minY + view.extents.maxY) / 2,
    );
  }

  const resolve = colorResolver(fit === null ? null : view);
  const background = new Chunker<BackgroundChunk>((color, key) => ({
    color,
    look: key.split('|')[1] as BackgroundLook,
    paths: [],
    bounds: emptyBounds(),
  }));
  const texts: BackgroundText[] = [];
  if (view !== null && fit !== null) {
    const scale = drawingToCrsScale(fit);
    const turn = drawingToCrsRotationDeg(fit);
    for (const entity of view.entities) {
      const layer = view.layers[entity.layer];
      if (layer && !layer.visible) continue;
      const named = scene.handles.get(entity.handle);
      if (named === 'hidden') continue;
      const look: BackgroundLook = named ?? 'base';
      const color = screenColor(resolveColor(entity, view.layers, entity.layer, false));
      for (const path of entity.paths) {
        const n = Math.floor(path.length / 2);
        if (n < 2) continue;
        const out = new Float64Array(n * 2);
        for (let i = 0; i < n; i += 1) {
          const [X, Y] = applyDrawingToCrs(fit, path[2 * i] as number, path[2 * i + 1] as number);
          out[2 * i] = X - originX;
          out[2 * i + 1] = Y - originY;
        }
        background.add(`${color}|${look}`, color, out);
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
          look,
        });
      }
    }
  }

  const lines = new Chunker<LineChunk>((color, key) => {
    const [, role, waiting] = key.split('|');
    return {
      color,
      role: role as SceneLine['role'],
      waiting: waiting === '1',
      paths: [],
      bounds: emptyBounds(),
    };
  });
  for (const line of scene.lines) {
    if (line.points.length < 2) continue;
    const color = resolve(line);
    const out = new Float64Array(line.points.length * 2);
    line.points.forEach(([x, y], i) => {
      out[2 * i] = x - originX;
      out[2 * i + 1] = y - originY;
    });
    lines.add(`${color}|${line.role}|${line.waiting ? 1 : 0}`, color, out);
  }
  // Drawn in this order: where it was, then the design, then what is cancelled, then the executed.
  const drawn: LineChunk[] = [...lines.all].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
  return {
    originX,
    originY,
    background: background.all,
    texts,
    lines: drawn,
    symbolColors: scene.symbols.map((symbol) => resolve(symbol)),
    hasBackground: fit !== null,
  };
}
