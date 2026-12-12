import type { DrawingView } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import {
  drawingGeometry,
  filterBlocks,
  fitView,
  nearestSnap,
  toDrawing,
  toScreen,
  zoomAt,
} from './drawing-geometry';

const view = (overrides: Partial<DrawingView> = {}): DrawingView => ({
  version: 1,
  cadFileId: '2f8fad5b-d9cb-469f-a165-70867728950e',
  extents: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
  layers: [
    { name: 'ROUTE', color: '#ffffff', visible: true },
    { name: 'OFF', color: '#ffffff', visible: false },
  ],
  entities: [
    {
      handle: 'L1',
      layer: 0,
      color: null,
      kind: 'LWPOLYLINE',
      paths: [[0, 0, 50, 0, 50, 50]],
      texts: [],
    },
    { handle: 'L2', layer: 1, color: null, kind: 'LINE', paths: [[1, 1, 2, 2]], texts: [] },
    {
      handle: 'B1',
      layer: 0,
      color: null,
      kind: 'INSERT',
      paths: [[9, 9, 11, 11]],
      texts: [{ x: 10, y: 12, height: 1, rotation: 0, text: ' 1-7 ' }],
      insert: { x: 10, y: 10, rotation: 0, scaleX: 1, scaleY: 1, name: 'CAB-22U' },
    },
    {
      handle: 'B2',
      layer: 0,
      color: null,
      kind: 'INSERT',
      paths: [],
      texts: [],
      insert: { x: 80, y: 80, rotation: 0, scaleX: 1, scaleY: 1, name: 'BOX' },
    },
  ],
  truncated: false,
  ...overrides,
});

describe('drawingGeometry', () => {
  it('keeps the visible curves, their ends and the named blocks', () => {
    const geometry = drawingGeometry(view());
    expect(geometry.lines).toEqual([
      [
        [0, 0],
        [50, 0],
        [50, 50],
      ],
      [
        [9, 9],
        [11, 11],
      ],
    ]);
    expect(geometry.truncated).toBe(false);
    expect(geometry.snaps).toContainEqual({ x: 50, y: 50, kind: 'endpoint' });
    expect(geometry.snaps).toContainEqual({ x: 10, y: 10, kind: 'insert' });
    // A block's own shapes are not endpoints; the hidden layer gives nothing.
    expect(geometry.snaps).not.toContainEqual({ x: 9, y: 9, kind: 'endpoint' });
    expect(geometry.snaps).not.toContainEqual({ x: 1, y: 1, kind: 'endpoint' });
    expect(geometry.blocks.map((block) => block.name)).toEqual(['1-7', 'BOX']);
    expect(geometry.blocks[0]).toMatchObject({ handle: 'B1', block: 'CAB-22U', x: 10, y: 10 });
  });

  it('caps the vertices drawn and says so, but still snaps everywhere', () => {
    const geometry = drawingGeometry(view(), 3);
    expect(geometry.lines).toHaveLength(1);
    expect(geometry.truncated).toBe(true);
    expect(geometry.snaps).toContainEqual({ x: 10, y: 10, kind: 'insert' });
    expect(drawingGeometry(view({ truncated: true })).truncated).toBe(true);
  });
});

describe('nearestSnap', () => {
  const snaps = drawingGeometry(view()).snaps;
  it('takes the nearest point within the aperture, like OSNAP', () => {
    expect(nearestSnap(snaps, { x: 49, y: 48.5 }, 3)).toEqual({ x: 50, y: 50, kind: 'endpoint' });
    expect(nearestSnap(snaps, { x: 10.5, y: 10 }, 3)).toEqual({ x: 10, y: 10, kind: 'insert' });
    expect(nearestSnap(snaps, { x: 30, y: 30 }, 3)).toBeNull();
  });
});

describe('filterBlocks', () => {
  it('finds a block by its name or block name', () => {
    const { blocks } = drawingGeometry(view());
    expect(filterBlocks(blocks, '1-7').map((block) => block.handle)).toEqual(['B1']);
    expect(filterBlocks(blocks, 'cab').map((block) => block.handle)).toEqual(['B1']);
    expect(filterBlocks(blocks, '  ')).toHaveLength(2);
  });
});

describe('picker view', () => {
  it('fits the drawing and maps screen ↔ drawing both ways', () => {
    const fitted = fitView({ minX: 0, minY: 0, maxX: 100, maxY: 50 }, 400, 400);
    const { sx, sy } = toScreen(fitted, 50, 25);
    expect(sx).toBeCloseTo(200, 6);
    expect(sy).toBeCloseTo(200, 6);
    const back = toDrawing(fitted, 100, 300);
    const again = toScreen(fitted, back.x, back.y);
    expect(again.sx).toBeCloseTo(100, 6);
    expect(again.sy).toBeCloseTo(300, 6);
  });

  it('zooms around the cursor', () => {
    const fitted = fitView({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, 400, 400);
    const before = toDrawing(fitted, 120, 80);
    const zoomed = zoomAt(fitted, 120, 80, 2);
    expect(zoomed.scale).toBeCloseTo(fitted.scale * 2, 9);
    const after = toDrawing(zoomed, 120, 80);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });
});
