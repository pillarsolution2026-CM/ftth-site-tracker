import type { MessageKey } from '@ftth/i18n';
import {
  placeDrawingLabels,
  type DrawingScene as BuiltScene,
  type DrawingState,
  type ElementDrawing,
  type FeatureType,
  type SceneLabel,
  type SceneLine,
  type SceneMark,
  type SceneSymbol,
  type ShownItem,
} from '@ftth/shared';
import type { CadMode } from '@ftth/ui-tokens';
import { screenColor, type DrawingScene as ViewerScene } from '../../drawings/model/drawing-viewer';
import { dayColor } from './background';
import { toScreen, type Viewport } from './viewport';

/**
 * The As-Built drawing on the phone's site map (ADR-097, part 4): the scene of
 * `buildDrawingScene(source, state)` projected to pixels. The same decisions as the web's
 * `built-layers` / `paint` / `label-content`; the shared scene already says what each shape is, so
 * the phone only picks width, fade, dash and mark. Meaning is never colour alone: every state has a
 * dash, a mark or a word. Nothing here runs on a pan: the scene is built when the state changes and
 * projected when the camera stops.
 */

/** The scene's lines: thickness (px), alpha and whether dashed (the web's table). */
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

export const FALLBACK_COLOR = '#ffffff';
/** Waiting work is thick and dashed (longer dashes than a plan line). */
export const WAITING_DASH = '10 5';
export const PLAN_DASH = '6 5';

/** The colour of a line or symbol is the original's: of its entity, else of its layer. */
export function colorResolver(
  viewer: ViewerScene | null,
  mode: CadMode,
): (color: { handle: string | null; layer: string }) => string {
  if (viewer === null) return () => FALLBACK_COLOR;
  const byHandle = new Map<string, number>();
  viewer.view.entities.forEach((entity, index) => byHandle.set(entity.handle, index));
  const layers = new Map(viewer.view.layers.map((layer) => [layer.name, layer.color]));
  const adapt = mode === 'day' ? dayColor : (hex: string) => hex;
  return ({ handle, layer }) => {
    const index = handle === null ? undefined : byHandle.get(handle);
    const own = index === undefined ? undefined : viewer.colors[index];
    if (own !== undefined) return adapt(own);
    const hex = layers.get(layer);
    return adapt(hex === undefined ? FALLBACK_COLOR : screenColor(hex));
  };
}

export interface ScreenLineGroup {
  key: string;
  color: string;
  role: SceneLine['role'];
  waiting: boolean;
  /** SVG path data in screen pixels. */
  d: string;
}

const px1 = (value: number) => Math.round(value * 10) / 10;

const onScreen = (
  vp: Viewport,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  margin = 30,
): boolean => {
  const a = toScreen(vp, minX, minY);
  const b = toScreen(vp, maxX, maxY);
  return !(
    Math.max(a.sx, b.sx) < -margin ||
    Math.min(a.sx, b.sx) > vp.widthPx + margin ||
    Math.max(a.sy, b.sy) < -margin ||
    Math.min(a.sy, b.sy) > vp.heightPx + margin
  );
};

/** The scene's lines on screen, one path per colour and look, in the scene's drawing order. */
export function projectLines(
  scene: BuiltScene,
  vp: Viewport,
  resolve: ReturnType<typeof colorResolver>,
): ScreenLineGroup[] {
  const groups = new Map<string, ScreenLineGroup>();
  for (const line of scene.lines) {
    if (line.points.length < 2) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of line.points) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (!onScreen(vp, minX, minY, maxX, maxY)) continue;
    const color = resolve(line);
    const key = `${color}|${line.role}|${line.waiting ? 1 : 0}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, color, role: line.role, waiting: line.waiting, d: '' };
      groups.set(key, group);
    }
    line.points.forEach(([x, y], i) => {
      const { sx, sy } = toScreen(vp, x, y);
      group.d += `${i === 0 ? 'M' : 'L'}${px1(sx)} ${px1(sy)}`;
    });
  }
  // The scene is already ordered (plan, design, cancelled, strong); Map keeps first-seen order,
  // so a later role never ends up under an earlier one of the same colour.
  return [...groups.values()];
}

export interface ScreenSymbol {
  key: string;
  elementId: string;
  type: FeatureType;
  sx: number;
  sy: number;
  color: string;
  role: SceneSymbol['role'];
  waiting: boolean;
}

export function projectSymbols(
  scene: BuiltScene,
  vp: Viewport,
  resolve: ReturnType<typeof colorResolver>,
): ScreenSymbol[] {
  const out: ScreenSymbol[] = [];
  scene.symbols.forEach((symbol, index) => {
    const { sx, sy } = toScreen(vp, symbol.at[0], symbol.at[1]);
    if (sx < -30 || sy < -30 || sx > vp.widthPx + 30 || sy > vp.heightPx + 30) return;
    out.push({
      key: `${symbol.elementId}-${symbol.role}-${index}`,
      elementId: symbol.elementId,
      type: symbol.type,
      sx,
      sy,
      color: resolve(symbol),
      role: symbol.role,
      waiting: symbol.waiting,
    });
  });
  return out;
}

export interface ScreenMark {
  key: string;
  kind: SceneMark['kind'];
  look: SceneMark['look'];
  sx: number;
  sy: number;
  /** Direction of the line there on screen (unit), and across it. */
  dx: number;
  dy: number;
}

export function projectMarks(scene: BuiltScene, vp: Viewport): ScreenMark[] {
  const out: ScreenMark[] = [];
  scene.marks.forEach((mark, index) => {
    const { sx, sy } = toScreen(vp, mark.at[0], mark.at[1]);
    if (sx < -30 || sy < -30 || sx > vp.widthPx + 30 || sy > vp.heightPx + 30) return;
    out.push({
      key: `${mark.elementId}-${mark.kind}-${index}`,
      kind: mark.kind,
      look: mark.look,
      sx,
      sy,
      dx: Math.cos(mark.angleRad),
      dy: -Math.sin(mark.angleRad),
    });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// The texts of the drawing (the web's `label-content`)

export type ChipKind =
  'complete' | 'civil' | 'open' | 'waiting' | 'cancelled' | 'cancelWaiting' | 'removed';

export interface LabelChip {
  kind: ChipKind;
  key: MessageKey;
  /** Drawn before the word: the mark that goes with it. */
  icon: string;
}

export interface LabelItem {
  key: string;
  text: string;
  waiting: boolean;
}

export interface LabelBlock {
  elementId: string;
  at: readonly [number, number];
  title: string | null;
  above: readonly string[];
  below: readonly string[];
  plan: readonly string[];
  items: readonly LabelItem[];
  chips: readonly LabelChip[];
}

const CHIP: Record<ChipKind, LabelChip> = {
  complete: { kind: 'complete', key: 'builtDrawing.badge.complete', icon: '✓' },
  civil: { kind: 'civil', key: 'builtDrawing.badge.civil', icon: '✓' },
  open: { kind: 'open', key: 'builtDrawing.badge.open', icon: '○' },
  waiting: { kind: 'waiting', key: 'builtDrawing.badge.waiting', icon: '⏳' },
  cancelled: { kind: 'cancelled', key: 'builtDrawing.badge.cancelled', icon: '✕' },
  cancelWaiting: { kind: 'cancelWaiting', key: 'builtDrawing.badge.cancelWaiting', icon: '✕⏳' },
  removed: { kind: 'removed', key: 'builtDrawing.badge.removed', icon: '!' },
};

/** «Sub group  quantity unit»: the work line as the drawing writes it. */
export function itemText(item: ShownItem): string {
  return [item.sub ?? item.main, `${item.quantity}${item.unit === '' ? '' : ` ${item.unit}`}`]
    .filter((part) => part !== '')
    .join(' ');
}

export function chipsOf(label: SceneLabel, element: ElementDrawing | undefined): LabelChip[] {
  if (label.cancelled === 'yes') return [CHIP.cancelled];
  if (label.cancelled === 'waiting') return [CHIP.cancelWaiting];
  const out: LabelChip[] = [];
  if (element?.removed) out.push(CHIP.removed);
  if (label.badge !== null) out.push(CHIP[label.badge.state]);
  // Something of it waits for review: the word says so beside the state.
  if (label.waiting || (label.badge !== null && !label.badge.accepted)) out.push(CHIP.waiting);
  return out;
}

export function labelBlock(
  label: SceneLabel,
  element: ElementDrawing | undefined,
  planTitleText: (planTitle: string) => string = (title) => `As Plan ${title}`,
): LabelBlock {
  const plan = [...label.plan];
  if (label.planTitle !== null && label.cancelled === 'no') {
    plan.unshift(planTitleText(label.planTitle));
  }
  return {
    elementId: label.elementId,
    at: label.at,
    title: label.title,
    above: label.above,
    below: label.below,
    plan,
    items: label.items.map((item) => ({
      key: item.key,
      text: itemText(item),
      waiting: item.waiting,
    })),
    chips: chipsOf(label, element),
  };
}

/** A label with nothing to say (a bare shape, no text) is not drawn. */
export const isEmptyBlock = (block: LabelBlock): boolean =>
  block.title === null &&
  block.above.length === 0 &&
  block.below.length === 0 &&
  block.plan.length === 0 &&
  block.items.length === 0 &&
  block.chips.length === 0;

/** The blocks of a scene: built when the scene or the words change, not on a pan. */
export function labelBlocks(scene: BuiltScene, state: DrawingState): LabelBlock[] {
  return scene.labels
    .map((label) => labelBlock(label, state.elements.get(label.elementId)))
    .filter((block) => !isEmptyBlock(block));
}

const CHAR_PX = 7.2;
const LINE_PX = 16;
const CHIP_PX = 22;
const MAX_WIDTH_PX = 240;

/** Size of the block on screen, for placing it before it is drawn. */
export function blockSize(block: LabelBlock, wordWidth: (key: MessageKey) => number = () => 80) {
  const lines = [
    ...(block.title === null ? [] : [block.title]),
    ...block.above,
    ...block.below,
    ...block.plan,
    ...block.items.map((item) => `${item.waiting ? '⏳ ' : ''}${item.text}`),
  ];
  const chip = block.chips.reduce((sum, c) => Math.max(sum, wordWidth(c.key) + 24), 0);
  const widest = Math.max(chip, ...lines.map((line) => line.length * CHAR_PX + 12), 40);
  return {
    width: Math.min(MAX_WIDTH_PX, Math.ceil(widest)),
    height: lines.length * LINE_PX + block.chips.length * CHIP_PX + 8,
  };
}

/** A label is shown from this zoom: a block on a street is unreadable when the whole site fits. */
export const LABEL_MAX_METRES_PER_PIXEL = 1.5;

/** Bigger first when blocks compete for room: what says most about the element. */
export function labelPriority(block: LabelBlock): number {
  return (
    (block.title !== null ? 2 : 0) +
    (block.chips.length > 0 ? 1 : 0) +
    block.items.length * 0.1 +
    (block.above.length + block.below.length) * 0.05
  );
}

export interface PlacedBlock {
  block: LabelBlock;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where the texts go at this zoom: none when the whole site is on screen, else beside their
 * element and never one over another (`placeDrawingLabels`). The picked element's text always shows.
 */
export function placeBlocks(
  blocks: readonly LabelBlock[],
  vp: Viewport,
  selectedId: string | null,
  wordWidth?: (key: MessageKey) => number,
): PlacedBlock[] {
  if (vp.metresPerPixel > LABEL_MAX_METRES_PER_PIXEL) return [];
  const candidates = blocks.flatMap((block) => {
    const { sx, sy } = toScreen(vp, block.at[0], block.at[1]);
    if (sx < 0 || sy < 0 || sx > vp.widthPx || sy > vp.heightPx) return [];
    const size = blockSize(block, wordWidth);
    return [
      {
        label: block,
        x: sx,
        y: sy,
        ...size,
        priority: block.elementId === selectedId ? Infinity : labelPriority(block),
      },
    ];
  });
  return placeDrawingLabels(candidates, vp).map((placed) => ({
    block: placed.label,
    left: placed.left,
    top: placed.top,
    width: placed.width,
    height: placed.height,
  }));
}
