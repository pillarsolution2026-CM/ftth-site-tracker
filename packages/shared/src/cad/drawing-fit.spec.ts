import { describe, expect, it } from 'vitest';
import {
  applyDrawingToCrs,
  drawingToCrsRotationDeg,
  drawingToCrsScale,
  fitDrawingToCrs,
  fitSimilarity,
  robustFit,
  type DrawingToCrs,
  type FitPair,
} from './drawing-fit.js';
import { DRAWING_VIEW_VERSION, type DrawingView } from './drawing-view.schemas.js';

function must<T>(value: T | null): T {
  if (value === null) throw new Error('no fit');
  return value;
}

// A placement: turn 30°, scale 0.001 (mm drawing → m), shift into UTM.
const TRUE: DrawingToCrs = {
  a: 0.001 * Math.cos(Math.PI / 6),
  b: 0.001 * Math.sin(Math.PI / 6),
  tx: 330_000,
  ty: 3_330_000,
};

function pair(x: number, y: number, t: DrawingToCrs = TRUE): FitPair {
  const [X, Y] = applyDrawingToCrs(t, x, y);
  return { x, y, X, Y };
}

const square = (cx: number, cy: number, half: number) => [
  [
    cx - half,
    cy - half,
    cx + half,
    cy - half,
    cx + half,
    cy + half,
    cx - half,
    cy + half,
    cx - half,
    cy - half,
  ],
];

function view(entities: { handle: string; cx: number; cy: number }[]): DrawingView {
  return {
    version: DRAWING_VIEW_VERSION,
    cadFileId: '00000000-0000-4000-8000-000000000001',
    extents: { minX: 0, minY: 0, maxX: 100_000, maxY: 100_000 },
    layers: [{ name: 'BOX', color: '#ffff00', visible: true }],
    entities: entities.map((e) => ({
      handle: e.handle,
      layer: 0,
      color: null,
      kind: 'INSERT',
      paths: square(e.cx, e.cy, 500),
      texts: [{ x: e.cx + 2000, y: e.cy, height: 300, rotation: 0, text: 'B1' }],
    })),
    truncated: false,
  } as DrawingView;
}

describe('fitSimilarity', () => {
  it('recovers shift, rotation and scale from two points', () => {
    const fit = must(fitSimilarity([pair(0, 0), pair(10_000, 5_000)]));
    expect(drawingToCrsScale(fit)).toBeCloseTo(0.001, 9);
    expect(drawingToCrsRotationDeg(fit)).toBeCloseTo(30, 6);
    const [X, Y] = applyDrawingToCrs(fit, 50_000, 20_000);
    const [eX, eY] = applyDrawingToCrs(TRUE, 50_000, 20_000);
    expect(X).toBeCloseTo(eX, 4);
    expect(Y).toBeCloseTo(eY, 4);
  });

  it('refuses one point or the same point twice', () => {
    expect(fitSimilarity([pair(1, 1)])).toBeNull();
    expect(fitSimilarity([pair(1, 1), pair(1, 1)])).toBeNull();
  });
});

describe('robustFit', () => {
  it('drops a feature moved off its drawn place', () => {
    const pairs = [pair(0, 0), pair(10_000, 0), pair(0, 10_000), pair(10_000, 10_000)];
    pairs.push({ ...pair(5_000, 5_000), X: pair(5_000, 5_000).X + 40 });
    const fit = must(robustFit(pairs));
    const [X] = applyDrawingToCrs(fit, 5_000, 5_000);
    expect(Math.abs(X - pair(5_000, 5_000).X)).toBeLessThan(0.01);
  });

  it('refuses pairs that agree on nothing', () => {
    expect(
      robustFit([
        { x: 0, y: 0, X: 0, Y: 0 },
        { x: 1, y: 0, X: 0, Y: 500 },
        { x: 0, y: 1, X: 900, Y: 0 },
        { x: 1, y: 1, X: -300, Y: -700 },
      ]),
    ).toBeNull();
  });
});

describe('fitDrawingToCrs', () => {
  it('pairs point features with their drawn symbols by handle', () => {
    const v = view([
      { handle: '1A', cx: 1_000, cy: 1_000 },
      { handle: '2B', cx: 30_000, cy: 2_000 },
      { handle: '3C', cx: 15_000, cy: 40_000 },
    ]);
    const features = [
      {
        sourceHandle: '1a',
        geometry: { type: 'Point' as const, coordinates: applyDrawingToCrs(TRUE, 1_000, 1_000) },
      },
      {
        sourceHandle: '2B',
        geometry: { type: 'Point' as const, coordinates: applyDrawingToCrs(TRUE, 30_000, 2_000) },
      },
      {
        sourceHandle: '3C',
        geometry: { type: 'Point' as const, coordinates: applyDrawingToCrs(TRUE, 15_000, 40_000) },
      },
      {
        sourceHandle: 'FF',
        geometry: { type: 'Point' as const, coordinates: [0, 0] as [number, number] },
      },
      {
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            [0, 0],
            [1, 1],
          ] as [number, number][],
        },
      },
    ];
    const fit = must(fitDrawingToCrs(v, features));
    expect(drawingToCrsRotationDeg(fit)).toBeCloseTo(30, 6);
  });

  it('is null when the features carry no handles (an older server)', () => {
    const v = view([{ handle: '1A', cx: 0, cy: 0 }]);
    expect(fitDrawingToCrs(v, [{ geometry: { type: 'Point', coordinates: [1, 2] } }])).toBeNull();
  });
});
