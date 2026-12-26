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
    const { x, y, width, height } = item;
    // Its own element is off the screen: its text would point at nothing.
    if (x < 0 || y < 0 || x > screen.widthPx || y > screen.heightPx) continue;
    const places: [number, number][] = [
      [x + gap, y - height / 2],
      [x - gap - width, y - height / 2],
      [x - width / 2, y + gap],
      [x - width / 2, y - gap - height],
      // Under and over what already stands at its two sides.
      [x - width / 2, y + gap + height / 2],
      [x - width / 2, y - gap - height * 1.5],
    ];
    const always = item.priority === Infinity;
    const free = places.find(([left, top]) => {
      const box = { left, top, right: left + width, bottom: top + height };
      const inside =
        left >= 0 && top >= 0 && box.right <= screen.widthPx && box.bottom <= screen.heightPx;
      return inside && !taken.some((other) => overlaps(box, other));
    });
    const place = free ?? (always ? (places[0] as [number, number]) : null);
    if (place === null) continue;
    const [left, top] = place;
    taken.push({ left, top, right: left + width, bottom: top + height });
    out.push({ label: item.label, left, top, width, height });
  }
  return out;
}
