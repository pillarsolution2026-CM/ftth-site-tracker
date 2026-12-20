import { describe, expect, it } from 'vitest';
import { DRAWING_VIEW_VERSION, type DrawingView } from '@ftth/shared';
import {
  backgroundTransform,
  buildBackground,
  MAX_FRAME_TEXTS,
  visibleChunks,
  visibleTexts,
} from './drawing-background';
import { fitBounds, toScreen } from './map-model';

// Drawing in millimetres; the CRS is the drawing / 1000 shifted to UTM (no turn).
const E = 500_000;
const N = 3_300_000;
const crs = (x: number, y: number): [number, number] => [E + x / 1000, N + y / 1000];

const box = (cx: number, cy: number) => [
  cx - 500,
  cy - 500,
  cx + 500,
  cy - 500,
  cx + 500,
  cy + 500,
  cx - 500,
  cy + 500,
  cx - 500,
  cy - 500,
];

function view(): DrawingView {
  return {
    version: DRAWING_VIEW_VERSION,
    cadFileId: '00000000-0000-4000-8000-000000000001',
    extents: { minX: 0, minY: 0, maxX: 100_000, maxY: 100_000 },
    layers: [
      { name: 'BOX', color: '#ffff00', visible: true },
      { name: 'ROADS', color: '#000000', visible: true },
      { name: 'OFF', color: '#ff0000', visible: false },
    ],
    entities: [
      {
        handle: 'A1',
        layer: 0,
        color: null,
        kind: 'INSERT',
        paths: [box(10_000, 10_000)],
        texts: [],
      },
      {
        handle: 'A2',
        layer: 0,
        color: null,
        kind: 'INSERT',
        paths: [box(90_000, 10_000)],
        texts: [],
      },
      {
        handle: 'A3',
        layer: 0,
        color: '#00ff00',
        kind: 'INSERT',
        paths: [box(50_000, 90_000)],
        texts: [],
      },
      { handle: 'R1', layer: 1, color: null, kind: 'LINE', paths: [[0, 0, 100_000, 0]], texts: [] },
      { handle: 'H1', layer: 2, color: null, kind: 'LINE', paths: [[0, 0, 1, 1]], texts: [] },
      {
        handle: 'T1',
        layer: 0,
        color: null,
        kind: 'TEXT',
        paths: [],
        texts: [{ x: 20_000, y: 20_000, height: 2_000, rotation: 10, text: 'B-12' }],
      },
    ],
    truncated: false,
  } as DrawingView;
}

const point = (handle: string, x: number, y: number) => ({
  sourceHandle: handle,
  geometry: { type: 'Point' as const, coordinates: crs(x, y) },
});
const features = [
  point('A1', 10_000, 10_000),
  point('A2', 90_000, 10_000),
  point('A3', 50_000, 90_000),
];

describe('the drawing under the element map', () => {
  const bg = buildBackground(view(), features);
  if (!bg) throw new Error('fit');

  it('lays every shown layer on the features, in the CAD screen colours', () => {
    const colors = new Set(bg.chunks.map((c) => c.color));
    // Layer colour, the entity's own colour, black drawn white; a layer that is off is left out.
    expect([...colors].sort()).toEqual(['#00ff00', '#ffff00', '#ffffff']);
    expect(bg.chunks.flatMap((c) => c.paths)).toHaveLength(4);
    const road = bg.chunks.find((c) => c.color === '#ffffff')?.paths[0];
    expect(road && [(road[0] ?? NaN) + bg.originX, (road[1] ?? NaN) + bg.originY]).toEqual(
      crs(0, 0),
    );
  });

  it('puts a drawing point on the screen where its feature is', () => {
    const vp = fitBounds({ minX: E, minY: N, maxX: E + 100, maxY: N + 100 }, 600, 400);
    const [a, , , d, ox, oy] = backgroundTransform(bg, vp);
    const [X, Y] = crs(90_000, 10_000);
    const at = toScreen(vp, X, Y);
    expect(a * (X - bg.originX) + ox).toBeCloseTo(at.sx, 6);
    expect(d * (Y - bg.originY) + oy).toBeCloseTo(at.sy, 6);
  });

  it('keeps texts in metres and draws them only when readable', () => {
    expect(bg.texts).toEqual([
      expect.objectContaining({ text: 'B-12', height: 2, rotation: 10, color: '#ffff00' }),
    ]);
    const near = fitBounds({ minX: E + 15, minY: N + 15, maxX: E + 25, maxY: N + 25 }, 600, 400);
    expect(visibleTexts(bg, near).map((t) => t.text)).toEqual(['B-12']);
    const far = { ...near, metresPerPixel: 5 };
    expect(visibleTexts(bg, far)).toEqual([]);
    expect(MAX_FRAME_TEXTS).toBeGreaterThan(0);
  });

  it('strokes only the chunks on screen', () => {
    const away = fitBounds(
      { minX: E + 5_000, minY: N + 5_000, maxX: E + 5_010, maxY: N + 5_010 },
      600,
      400,
    );
    expect(visibleChunks(bg, away)).toEqual([]);
    const all = fitBounds({ minX: E, minY: N, maxX: E + 100, maxY: N + 100 }, 600, 400);
    expect(visibleChunks(bg, all)).toHaveLength(bg.chunks.length);
  });

  it('is null when the features do not fix where the drawing lies', () => {
    expect(buildBackground(view(), [])).toBeNull();
  });
});
