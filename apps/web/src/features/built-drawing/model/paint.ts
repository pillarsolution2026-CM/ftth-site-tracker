import {
  sceneMarkScale,
  sceneSymbolPx,
  type DrawingScene,
  type FeatureType,
  type SceneMark,
  type SceneSymbol,
} from '@ftth/shared';
import {
  backgroundTransform,
  MAP_BG,
  MAX_FRAME_TEXTS,
  MIN_TEXT_PX,
  TEXT_FONT_FACTOR,
} from '@/features/recording/model/drawing-background';
import { toScreen, type Bounds, type Viewport } from '@/features/recording/model/map-model';
import {
  type BuiltLayers,
  LINE_STYLE,
  LOOK_ALPHA,
  type BackgroundChunk,
  type LineChunk,
} from './built-layers';

/** The part of the drawing on screen, origin-relative metres. */
function seen(layers: Pick<BuiltLayers, 'originX' | 'originY'>, vp: Viewport): Bounds {
  const halfW = (vp.widthPx / 2) * vp.metresPerPixel;
  const halfH = (vp.heightPx / 2) * vp.metresPerPixel;
  return {
    minX: vp.centerX - halfW - layers.originX,
    maxX: vp.centerX + halfW - layers.originX,
    minY: vp.centerY - halfH - layers.originY,
    maxY: vp.centerY + halfH - layers.originY,
  };
}

const touches = (a: Bounds, s: Bounds): boolean =>
  a.maxX >= s.minX && a.minX <= s.maxX && a.maxY >= s.minY && a.minY <= s.maxY;

/** The chunks (of the original, or of the scene's lines) that touch the screen. */
export function visibleChunks<T extends { bounds: Bounds }>(
  layers: Pick<BuiltLayers, 'originX' | 'originY'>,
  chunks: readonly T[],
  vp: Viewport,
): T[] {
  const s = seen(layers, vp);
  return chunks.filter((chunk) => touches(chunk.bounds, s));
}

export interface ScreenText {
  sx: number;
  sy: number;
  px: number;
  rotation: number;
  text: string;
  color: string;
  alpha: number;
}

/** Texts of the original big enough to read and on screen, at most `MAX_FRAME_TEXTS`. */
export function visibleTexts(layers: BuiltLayers, vp: Viewport): ScreenText[] {
  const k = 1 / vp.metresPerPixel;
  const [, , , , ox, oy] = backgroundTransform(layers, vp);
  const out: ScreenText[] = [];
  for (const text of layers.texts) {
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
      alpha: LOOK_ALPHA[text.look],
    });
    if (out.length >= MAX_FRAME_TEXTS) break;
  }
  return out;
}

export const SELECTED_COLOR = '#00e5ff';
const MARK_COLOR = { strong: '#ffffff', faint: '#9aa0a6', waiting: '#ffb300' } as const;
const WAIT = '⏳';

/** A canvas context as far as this file uses it (a test hands in a recorder). */
export type Ctx = CanvasRenderingContext2D;

export interface PaintOptions {
  showOriginal: boolean;
  selectedId: string | null;
  /** The selected element's own shape: a route's points or a symbol's place (CRS metres). */
  selected: { points: readonly (readonly [number, number])[]; type: FeatureType } | null;
  dpr?: number;
}

/**
 * One frame: the original by look (base map fainter than the network elements, executed work in
 * full), the scene's lines, then the symbols and marks in screen pixels. Strokes only what is on
 * screen; a state is never told by colour alone (dash, mark or ⏳ goes with it).
 */
export function paintFrame(
  ctx: Ctx,
  layers: BuiltLayers,
  scene: DrawingScene,
  vp: Viewport,
  options: PaintOptions,
): void {
  const dpr = options.dpr ?? 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = MAP_BG;
  ctx.fillRect(0, 0, vp.widthPx, vp.heightPx);

  const [a, b, c, d, e, f] = backgroundTransform(layers, vp);
  ctx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, e * dpr, f * dpr);
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  if (options.showOriginal) {
    ctx.lineWidth = vp.metresPerPixel;
    for (const chunk of visibleChunks(layers, layers.background, vp)) {
      strokeChunk(ctx, chunk, LOOK_ALPHA[chunk.look]);
    }
  }
  for (const chunk of visibleChunks(layers, layers.lines, vp)) paintLineChunk(ctx, chunk, vp);
  ctx.setLineDash([]);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
  if (options.showOriginal) {
    ctx.textBaseline = 'alphabetic';
    for (const text of visibleTexts(layers, vp)) {
      ctx.setTransform(dpr, 0, 0, dpr, text.sx * dpr, text.sy * dpr);
      if (text.rotation !== 0) ctx.rotate((-text.rotation * Math.PI) / 180);
      ctx.globalAlpha = text.alpha;
      ctx.fillStyle = text.color;
      ctx.font = `${text.px}px sans-serif`;
      ctx.fillText(text.text, 0, 0);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
  }

  scene.symbols.forEach((symbol, i) =>
    paintSymbol(ctx, symbol, vp, layers.symbolColors[i] ?? '#ffffff'),
  );
  for (const mark of scene.marks) paintMark(ctx, mark, vp);
  if (options.selected !== null) paintSelection(ctx, options.selected, vp);
}

function strokeChunk(ctx: Ctx, chunk: BackgroundChunk | LineChunk, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = chunk.color;
  ctx.beginPath();
  for (const path of chunk.paths) {
    ctx.moveTo(path[0] as number, path[1] as number);
    for (let i = 2; i + 1 < path.length; i += 2)
      ctx.lineTo(path[i] as number, path[i + 1] as number);
  }
  ctx.stroke();
}

function paintLineChunk(ctx: Ctx, chunk: LineChunk, vp: Viewport): void {
  const style = LINE_STYLE[chunk.role];
  const px = vp.metresPerPixel;
  ctx.lineWidth = style.widthPx * px;
  // Waiting work is thick and dashed: the dash says it, not the colour.
  const dashed = style.dashed || chunk.waiting;
  ctx.setLineDash(dashed ? (chunk.waiting ? [10 * px, 5 * px] : [6 * px, 5 * px]) : []);
  strokeChunk(ctx, chunk, style.alpha);
}

function paintSymbol(ctx: Ctx, symbol: SceneSymbol, vp: Viewport, color: string): void {
  const { sx, sy } = toScreen(vp, symbol.at[0], symbol.at[1]);
  if (sx < -30 || sy < -30 || sx > vp.widthPx + 30 || sy > vp.heightPx + 30) return;
  ctx.globalAlpha = symbol.role === 'strong' ? 1 : symbol.role === 'plan' ? 0.4 : 0.55;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = symbol.role === 'strong' ? 2.5 : 1.5;
  ctx.setLineDash(symbol.role === 'plan' || symbol.waiting ? [4, 3] : []);
  const r = sceneSymbolPx(vp.metresPerPixel);
  ctx.beginPath();
  switch (symbol.type) {
    case 'box':
      ctx.rect(sx - r, sy - r, 2 * r, 2 * r);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, r / 3.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'cabinet':
      ctx.rect(sx - r - 3, sy - r, 2 * r + 6, 2 * r);
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx, sy + r);
      ctx.stroke();
      break;
    case 'joint':
      ctx.moveTo(sx, sy - r - 1);
      ctx.lineTo(sx + r + 1, sy + r);
      ctx.lineTo(sx - r - 1, sy + r);
      ctx.closePath();
      ctx.stroke();
      break;
    case 'mh':
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.moveTo(sx - r, sy);
      ctx.lineTo(sx + r, sy);
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx, sy + r);
      ctx.stroke();
      break;
    default:
      // handhole (and anything else): a circle
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.stroke();
  }
  ctx.setLineDash([]);
  if (symbol.waiting) paintWord(ctx, WAIT, sx + r + 4, sy - r - 2, MARK_COLOR.waiting);
}

function paintWord(ctx: Ctx, word: string, x: number, y: number, color: string): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.font = '13px sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(word, x, y);
}

/** Marks in screen pixels: ✕ cancelled, T ring, dot connector, two ticks dug end, ! removed. */
function paintMark(ctx: Ctx, mark: SceneMark, vp: Viewport): void {
  const { sx, sy } = toScreen(vp, mark.at[0], mark.at[1]);
  if (sx < -30 || sy < -30 || sx > vp.widthPx + 30 || sy > vp.heightPx + 30) return;
  const color = MARK_COLOR[mark.look];
  const scale = sceneMarkScale(vp.metresPerPixel);
  ctx.globalAlpha = mark.look === 'faint' ? 0.75 : 1;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  // Screen direction of the line there (y grows downward) and across it.
  const dx = Math.cos(mark.angleRad);
  const dy = -Math.sin(mark.angleRad);
  const nx = -dy;
  const ny = dx;
  ctx.beginPath();
  switch (mark.kind) {
    case 'cancelled': {
      const r = 6;
      ctx.moveTo(sx - r, sy - r);
      ctx.lineTo(sx + r, sy + r);
      ctx.moveTo(sx + r, sy - r);
      ctx.lineTo(sx - r, sy + r);
      ctx.stroke();
      break;
    }
    case 'ring': {
      // The T: a bar across the direction the single arrives from, and a short stem.
      const bar = 8 * scale;
      ctx.moveTo(sx + nx * bar, sy + ny * bar);
      ctx.lineTo(sx - nx * bar, sy - ny * bar);
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - dx * bar, sy - dy * bar);
      ctx.stroke();
      break;
    }
    case 'connector':
      ctx.arc(sx, sy, 4 * scale, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'dug_end':
      // Two short ticks across the line.
      for (const along of [-2, 2]) {
        ctx.moveTo(sx + dx * along + nx * 6, sy + dy * along + ny * 6);
        ctx.lineTo(sx + dx * along - nx * 6, sy + dy * along - ny * 6);
      }
      ctx.stroke();
      break;
    case 'removed':
      paintWord(ctx, '!', sx + 4, sy - 4, color);
      break;
  }
  if (mark.look === 'waiting') paintWord(ctx, WAIT, sx + 7, sy - 7, MARK_COLOR.waiting);
}

function paintSelection(
  ctx: Ctx,
  selected: NonNullable<PaintOptions['selected']>,
  vp: Viewport,
): void {
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = SELECTED_COLOR;
  ctx.setLineDash([]);
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (selected.points.length === 1) {
    const [x, y] = selected.points[0] as readonly [number, number];
    const { sx, sy } = toScreen(vp, x, y);
    ctx.arc(sx, sy, 15, 0, Math.PI * 2);
  } else {
    selected.points.forEach(([x, y], i) => {
      const { sx, sy } = toScreen(vp, x, y);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}
