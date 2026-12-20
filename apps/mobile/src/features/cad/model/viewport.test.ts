import type { FeatureType, OfflineFeature } from '@ftth/shared';
import {
  boundsOf,
  fitBounds,
  formatEastingNorthing,
  pan,
  isTap,
  liveTransform,
  pickAt,
  toScreen,
  toWorld,
  visibleFeatures,
  zoomAt,
  type Viewport,
} from './viewport';

const E = 330_000;
const N = 3_340_000;
const route: OfflineFeature = {
  id: '00000000-0000-4000-8000-000000000001',
  type: 'route',
  code: null,
  layer: 'N_DUC_CBL',
  geometry: {
    type: 'LineString',
    coordinates: [
      [E, N],
      [E + 100, N],
    ],
  },
  lengthM: '100',
};
const box: OfflineFeature = {
  id: '00000000-0000-4000-8000-000000000002',
  type: 'box',
  code: '1-1',
  layer: 'sub',
  geometry: { type: 'Point', coordinates: [E + 50, N + 3] },
  lengthM: null,
};
const all = new Set<FeatureType>(['route', 'box', 'hhi', 'joint', 'mh']);

describe('viewport', () => {
  const vp: Viewport = {
    centerX: E + 50,
    centerY: N,
    metresPerPixel: 0.5,
    widthPx: 400,
    heightPx: 800,
  };

  it('fits the features with padding', () => {
    const bounds = boundsOf([route, box]);
    expect(bounds).toEqual({ minX: E, minY: N, maxX: E + 100, maxY: N + 3 });
    const fitted = fitBounds(bounds ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 }, 400, 800, 0);
    expect(fitted.centerX).toBe(E + 50);
    expect(fitted.metresPerPixel).toBe(0.25);
    expect(boundsOf([])).toBeNull();
  });

  it('maps world ↔ screen with y up in the CRS and down on screen', () => {
    expect(toScreen(vp, E + 50, N)).toEqual({ sx: 200, sy: 400 });
    expect(toScreen(vp, E + 60, N + 10)).toEqual({ sx: 220, sy: 380 });
    expect(toWorld(vp, 220, 380)).toEqual({ x: E + 60, y: N + 10 });
  });

  it('pans with the finger and zooms around the pinch focus', () => {
    const moved = pan(vp, 20, 20);
    expect(moved.centerX).toBe(E + 40);
    expect(moved.centerY).toBe(N + 10);
    const focus = toWorld(vp, 100, 100);
    const zoomed = zoomAt(vp, 2, 100, 100);
    expect(zoomed.metresPerPixel).toBe(0.25);
    const after = toWorld(zoomed, 100, 100);
    expect(after.x).toBeCloseTo(focus.x, 6);
    expect(after.y).toBeCloseTo(focus.y, 6);
    expect(zoomAt(vp, 1e12, 0, 0).metresPerPixel).toBe(0.001);
    expect(zoomAt(vp, 0, 0, 0)).toBe(vp);
  });

  it('picks what the finger taps: the box on top of the route, the route alone, nothing far', () => {
    // The box (E+50, N+3) is 6 px above the screen centre; the route runs through the centre.
    expect(pickAt([route, box], vp, all, 200, 394)?.id).toBe(box.id);
    expect(pickAt([route, box], vp, new Set<FeatureType>(['route']), 200, 394)?.id).toBe(route.id);
    // On the route 40 px left of the box: the route is nearer than the box.
    expect(pickAt([route, box], vp, all, 160, 400)?.id).toBe(route.id);
    expect(pickAt([route, box], vp, all, 200, 100)).toBeNull();
  });

  it('forgives a fat finger: within the touch tolerance, nearest wins', () => {
    // 20 px from the box and 26 px from the route (both within 28 px): the box is nearer.
    expect(pickAt([route, box], vp, all, 200, 374)?.id).toBe(box.id);
    // 30 px off everything: out of reach.
    expect(pickAt([route, box], vp, all, 200, 364)).toBeNull();
    const twin = { ...box, id: '00000000-0000-4000-8000-000000000004', code: '1-2' };
    const right = {
      ...twin,
      geometry: { type: 'Point' as const, coordinates: [E + 54, N + 3] as [number, number] },
    };
    // Two boxes 8 px apart: the one nearer the finger wins, whatever the list order.
    expect(pickAt([box, right], vp, all, 206, 394)?.id).toBe(right.id);
    expect(pickAt([right, box], vp, all, 201, 394)?.id).toBe(box.id);
  });

  it('moves the drawn picture to where a live pan or zoom would draw it', () => {
    const live = zoomAt(pan(vp, 30, -12), 2, 120, 260);
    const { translateX, translateY, scale } = liveTransform(vp, live);
    for (const [x, y] of [
      [E, N],
      [E + 100, N + 40],
    ] as const) {
      const drawn = toScreen(vp, x, y);
      const want = toScreen(live, x, y);
      // About the centre: p' = centre + translate + scale * (p - centre).
      expect(200 + translateX + scale * (drawn.sx - 200)).toBeCloseTo(want.sx, 6);
      expect(400 + translateY + scale * (drawn.sy - 400)).toBeCloseTo(want.sy, 6);
    }
    const still = liveTransform(vp, vp);
    expect([Math.abs(still.translateX), Math.abs(still.translateY), still.scale]).toEqual([
      0, 0, 1,
    ]);
  });

  it('tells a tap from a drag', () => {
    expect(isTap({ x: 100, y: 100 }, { x: 104, y: 97 })).toBe(true);
    expect(isTap({ x: 100, y: 100 }, { x: 130, y: 100 })).toBe(false);
  });

  it('culls features outside the screen and hidden layers', () => {
    const farBox = {
      ...box,
      id: '00000000-0000-4000-8000-000000000003',
      geometry: { type: 'Point' as const, coordinates: [E + 5000, N] as [number, number] },
    };
    expect(visibleFeatures([route, box, farBox], vp, all).map((f) => f.id)).toEqual([
      route.id,
      box.id,
    ]);
    expect(visibleFeatures([route, box], vp, new Set<FeatureType>(['box']))).toEqual([box]);
  });

  it('formats E/N to the centimetre', () => {
    expect(formatEastingNorthing({ x: 330050.123, y: 3340000.5 })).toEqual({
      e: '330050.12',
      n: '3340000.50',
    });
  });
});
