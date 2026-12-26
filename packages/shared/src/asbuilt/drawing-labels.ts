import type { ProjectXY } from '../common/project-xy.js';

/**
 * Where the texts of the As-Built drawing go on a screen (ADR-097): beside their element, never one
 * over another. Pure: the web and the phone give the size of their text and get boxes in pixels. A
 * label that finds no free place is left out, not piled; zooming in makes room for it, and the
 * element panel says everything anyway.
 */
export interface LabelToPlace<T> {
  readonly label: T;
  /** The element on screen, px (y grows downward). */
  readonly x: number;
  readonly y: number;
  /** Other places on the element where its text may stand, px: along a route. */
  readonly along?: readonly { readonly x: number; readonly y: number }[];
  readonly width: number;
  readonly height: number;
  /** Bigger first; the selected element's label is always shown (`Infinity`). */
  readonly priority: number;
}

export interface PlacedLabel<T> {
  readonly label: T;
  /** Top left corner, px. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Bigger first when texts compete for room: executed names, then a bundle's own text (its type,
 * digging and lengths; it may slide along its route), then the other names, then the rest.
 */
export function drawingLabelPriority(label: {
  readonly title: string | null;
  readonly above: readonly unknown[];
  readonly below: readonly unknown[];
  readonly items: readonly unknown[];
  readonly chips: readonly unknown[];
}): number {
  return (
    (label.title === null && label.below.length > 0 ? 1.5 : 0) +
    (label.title !== null ? 2 : 0) +
    (label.chips.length > 0 ? 1 : 0) +
    label.items.length * 0.1 +
    (label.above.length + label.below.length) * 0.05
  );
}

/**
 * The places of a text on the screen: beside its element, else along its route; null when none of
 * them is on the screen, so no room is measured for it.
 */
export function labelAnchors(
  label: { readonly at: ProjectXY; readonly along: readonly ProjectXY[] },
  toPx: (x: number, y: number) => { readonly sx: number; readonly sy: number },
  screen: { readonly widthPx: number; readonly heightPx: number },
): Pick<LabelToPlace<unknown>, 'x' | 'y' | 'along'> | null {
  const [first, ...along] = [label.at, ...label.along]
    .map(([x, y]) => toPx(x, y))
    .filter(({ sx, sy }) => sx >= 0 && sy >= 0 && sx <= screen.widthPx && sy <= screen.heightPx)
    .map(({ sx, sy }) => ({ x: sx, y: sy }));
  return first === undefined ? null : { ...first, along };
}

/** Half the size of a symbol on screen, px: smaller while the whole site is in view. */
export const sceneSymbolPx = (metresPerPixel: number): number =>
  Math.min(9, Math.max(3, 6 / metresPerPixel));

/** The marks of a route (a connector's dot, the T of a رينج) shrink with the symbols. */
export const sceneMarkScale = (metresPerPixel: number): number => sceneSymbolPx(metresPerPixel) / 9;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Places labels around their point: right, left, under, over it, at least `gapPx` away. */
export function placeDrawingLabels<T>(
  labels: readonly LabelToPlace<T>[],
  screen: { readonly widthPx: number; readonly heightPx: number },
  options: { readonly gapPx?: number; readonly max?: number } = {},
): PlacedLabel<T>[] {
  const gap = options.gapPx ?? 10;
  const max = options.max ?? 120;
  const taken: Box[] = [];
  const out: PlacedLabel<T>[] = [];
  const ordered = labels
    .map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.priority - a.item.priority || a.index - b.index);
  for (const { item } of ordered) {
    if (out.length >= max) break;
    const { width, height } = item;
    // Where its own element is off the screen its text would point at nothing.
    const anchors = [item, ...(item.along ?? [])].filter(
      ({ x, y }) => x >= 0 && y >= 0 && x <= screen.widthPx && y <= screen.heightPx,
    );
    const places = anchors.flatMap(({ x, y }): [number, number][] => [
      [x + gap, y - height / 2],
      [x - gap - width, y - height / 2],
      [x - width / 2, y + gap],
      [x - width / 2, y - gap - height],
      // Under and over what already stands at its two sides.
      [x - width / 2, y + gap + height / 2],
      [x - width / 2, y - gap - height * 1.5],
    ]);
    const always = item.priority === Infinity;
    const free = places.find(([left, top]) => {
      const box = { left, top, right: left + width, bottom: top + height };
      const inside =
        left >= 0 && top >= 0 && box.right <= screen.widthPx && box.bottom <= screen.heightPx;
      return inside && !taken.some((other) => overlaps(box, other));
    });
    const place = free ?? (always ? (places[0] ?? null) : null);
    if (place === null) continue;
    const [left, top] = place;
    taken.push({ left, top, right: left + width, bottom: top + height });
    out.push({ label: item.label, left, top, width, height });
  }
  return out;
}
