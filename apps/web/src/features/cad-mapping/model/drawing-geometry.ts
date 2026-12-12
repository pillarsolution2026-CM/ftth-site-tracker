import type { DrawingView } from '@ftth/shared';

/**
 * The whole drawing for the mapping screen, read from the drawing view file (ADR-039): every curve
 * as a faint background on the placement map, the points a click snaps to («اختار من الرسمة») and
 * the named blocks («ربط من ملف KMZ»). All in drawing units; nothing here is stored.
 */
export interface DrawingGeometry {
  /** Polylines [[x, y], …] of the visible layers, capped at `maxVertices` in total. */
  lines: [number, number][][];
  /** More vertices exist than the cap: the map shows the first ones. */
  truncated: boolean;
  /** Where a click snaps: path ends and real vertices (endpoint), block insertion points (insert). */
  snaps: SnapPoint[];
  /** Block inserts with their name (first attribute / text, else the block name). */
  blocks: NamedBlock[];
  extents: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface SnapPoint {
  x: number;
  y: number;
  kind: 'endpoint' | 'insert';
}

export interface NamedBlock {
  handle: string;
  /** The text the owner knows the block by (attribute value), or the block name. */
  name: string;
  /** The block definition's name, e.g. "CAB-22U". */
  block: string;
  x: number;
  y: number;
}

/**
 * Vertices drawn on the placement map: each one goes through the placement and to Lon/Lat on every
 * change, so the map stays smooth while dragging.
 */
export const BACKGROUND_MAX_VERTICES = 60_000;

export function drawingGeometry(
  view: DrawingView,
  maxVertices = BACKGROUND_MAX_VERTICES,
): DrawingGeometry {
  const hidden = new Set(view.layers.flatMap((layer, index) => (layer.visible ? [] : [index])));
  const lines: [number, number][][] = [];
  const snaps: SnapPoint[] = [];
  const blocks: NamedBlock[] = [];
  let vertices = 0;
  let truncated = view.truncated;

  for (const entity of view.entities) {
    if (hidden.has(entity.layer)) continue;
    if (entity.insert) {
      const { x, y, name } = entity.insert;
      snaps.push({ x, y, kind: 'insert' });
      const text = entity.texts.map((item) => item.text.trim()).find((value) => value !== '');
      blocks.push({ handle: entity.handle, name: text ?? name, block: name, x, y });
    }
    for (const vertex of entity.vertices ?? [])
      snaps.push({ x: vertex.x, y: vertex.y, kind: 'endpoint' });
    for (const path of entity.paths) {
      const count = Math.floor(path.length / 2);
      if (count < 2) continue;
      const at = (i: number): [number, number] => [path[i * 2] ?? 0, path[i * 2 + 1] ?? 0];
      if (!entity.insert) {
        const [x0, y0] = at(0);
        const [x1, y1] = at(count - 1);
        snaps.push({ x: x0, y: y0, kind: 'endpoint' }, { x: x1, y: y1, kind: 'endpoint' });
      }
      if (vertices + count > maxVertices) {
        truncated = true;
        continue;
      }
      vertices += count;
      const line: [number, number][] = [];
      for (let i = 0; i < count; i += 1) line.push(at(i));
      lines.push(line);
    }
  }
  blocks.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { lines, truncated, snaps, blocks, extents: view.extents };
}

/** The snap point nearest to `at` within `radius` (drawing units), like AutoCAD's OSNAP. */
export function nearestSnap(
  snaps: readonly SnapPoint[],
  at: { x: number; y: number },
  radius: number,
): SnapPoint | null {
  let best: SnapPoint | null = null;
  let bestD = radius * radius;
  for (const snap of snaps) {
    const dx = snap.x - at.x;
    const dy = snap.y - at.y;
    const d = dx * dx + dy * dy;
    // An insertion point wins a tie: it is what the owner means by "the cabinet".
    if (d < bestD || (d === bestD && best?.kind === 'endpoint' && snap.kind === 'insert')) {
      best = snap;
      bestD = d;
    }
  }
  return best;
}

/** Blocks whose name or block name contains the search text (case-insensitive). */
export function filterBlocks(blocks: readonly NamedBlock[], search: string): NamedBlock[] {
  const needle = search.trim().toLowerCase();
  if (needle === '') return [...blocks];
  return blocks.filter(
    (block) =>
      block.name.toLowerCase().includes(needle) || block.block.toLowerCase().includes(needle),
  );
}

/** Screen ↔ drawing view of the picker canvas: drawing Y goes up, screen Y goes down. */
export interface PickerView {
  /** Pixels per drawing unit. */
  scale: number;
  /** Drawing point at the canvas's top-left corner. */
  left: number;
  top: number;
}

export function fitView(
  extents: DrawingGeometry['extents'],
  width: number,
  height: number,
): PickerView {
  const spanX = Math.max(extents.maxX - extents.minX, 1e-9);
  const spanY = Math.max(extents.maxY - extents.minY, 1e-9);
  const scale = Math.min(width / spanX, height / spanY) * 0.95;
  const cx = (extents.minX + extents.maxX) / 2;
  const cy = (extents.minY + extents.maxY) / 2;
  return { scale, left: cx - width / 2 / scale, top: cy + height / 2 / scale };
}

export function toDrawing(view: PickerView, sx: number, sy: number) {
  return { x: view.left + sx / view.scale, y: view.top - sy / view.scale };
}

export function toScreen(view: PickerView, x: number, y: number) {
  return { sx: (x - view.left) * view.scale, sy: (view.top - y) * view.scale };
}

/** Zoom by `factor` keeping the drawing point under (sx, sy) in place (mouse wheel). */
export function zoomAt(view: PickerView, sx: number, sy: number, factor: number): PickerView {
  const anchor = toDrawing(view, sx, sy);
  const scale = view.scale * factor;
  return { scale, left: anchor.x - sx / scale, top: anchor.y + sy / scale };
}
