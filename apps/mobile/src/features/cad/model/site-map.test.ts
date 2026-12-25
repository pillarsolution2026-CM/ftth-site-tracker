import type { OfflineFeature } from '@ftth/shared';
import { FEATURE_TYPES, type FeatureType } from '@ftth/shared';
import {
  FOUND_METRES_PER_PIXEL,
  centerOn,
  fitBoundsInside,
  labelCandidates,
  placeLabels,
  searchFeatures,
  searchKey,
} from './site-map';
import { toScreen, type Viewport } from './viewport';

const point = (id: string, type: FeatureType, code: string | null, x: number, y: number) =>
  ({
    id,
    type,
    code,
    layer: 'L',
    geometry: { type: 'Point', coordinates: [x, y] },
    lengthM: null,
  }) as unknown as OfflineFeature;

const route = (id: string, coords: [number, number][]) =>
  ({
    id,
    type: 'route',
    code: null,
    layer: 'R',
    geometry: { type: 'LineString', coordinates: coords },
    lengthM: '10',
  }) as unknown as OfflineFeature;

const ALL = new Set<FeatureType>(FEATURE_TYPES);

describe('fitBoundsInside', () => {
  const bounds = { minX: 1000, minY: 2000, maxX: 1100, maxY: 2100 };

  it('is the plain fit when nothing covers the screen', () => {
    const vp = fitBoundsInside(bounds, 400, 800);
    expect(vp.centerX).toBeCloseTo(1050);
    expect(vp.centerY).toBeCloseTo(2050);
    expect(vp.widthPx).toBe(400);
    expect(vp.heightPx).toBe(800);
  });

  it('puts the bounds in the middle of the part left free by the bars', () => {
    const insets = { top: 120, bottom: 200, left: 0, right: 80 };
    const vp = fitBoundsInside(bounds, 400, 800, insets);
    const centre = toScreen(vp, 1050, 2050);
    // Free part: x 0..320, y 120..600.
    expect(centre.sx).toBeCloseTo(160);
    expect(centre.sy).toBeCloseTo(360);
    const corner = toScreen(vp, 1000, 2100);
    expect(corner.sx).toBeGreaterThanOrEqual(0);
    expect(corner.sy).toBeGreaterThanOrEqual(120);
    const other = toScreen(vp, 1100, 2000);
    expect(other.sx).toBeLessThanOrEqual(320);
    expect(other.sy).toBeLessThanOrEqual(600);
  });

  it('never squeezes the free part below a third of the screen', () => {
    const vp = fitBoundsInside(bounds, 300, 300, { top: 500, bottom: 500, left: 0, right: 0 });
    expect(Number.isFinite(vp.metresPerPixel)).toBe(true);
    expect(vp.metresPerPixel).toBeGreaterThan(0);
  });
});

describe('centerOn', () => {
  const wide: Viewport = {
    centerX: 0,
    centerY: 0,
    metresPerPixel: 5,
    widthPx: 400,
    heightPx: 800,
  };

  it('zooms a wide view in and brings a point element to the free middle', () => {
    const box = point('b', 'box', '1-6/2', 500, 700);
    const vp = centerOn(wide, box, { top: 100, bottom: 200, left: 0, right: 0 });
    expect(vp.metresPerPixel).toBe(FOUND_METRES_PER_PIXEL);
    const at = toScreen(vp, 500, 700);
    // Free part: y 100..600.
    expect(at.sx).toBeCloseTo(200);
    expect(at.sy).toBeCloseTo(350);
  });

  it('keeps a closer scale and centres a route on its middle', () => {
    const close = { ...wide, metresPerPixel: 0.05 };
    const vp = centerOn(
      close,
      route('r', [
        [0, 0],
        [100, 40],
      ]),
    );
    expect(vp.metresPerPixel).toBe(0.05);
    expect(vp.centerX).toBeCloseTo(50);
    expect(vp.centerY).toBeCloseTo(20);
  });
});

describe('searchFeatures', () => {
  const features = [
    point('a', 'box', '1-6/2', 0, 0),
    point('b', 'box', '11-6/2', 0, 0),
    point('c', 'joint', 'J 16', 0, 0),
    point('d', 'cabinet', 'CAB-1', 0, 0),
    point('e', 'box', null, 0, 0),
  ];

  it('finds codes containing the text, those starting with it first', () => {
    expect(searchFeatures(features, '1-6', ALL).found.map((f) => f.id)).toEqual(['a', 'b']);
    expect(searchFeatures(features, '6/2', ALL).found.map((f) => f.id)).toEqual(['a', 'b']);
  });

  it('ignores case, spaces and Arabic digits', () => {
    expect(searchFeatures(features, 'cab', ALL).found.map((f) => f.id)).toEqual(['d']);
    expect(searchFeatures(features, 'j16', ALL).found.map((f) => f.id)).toEqual(['c']);
    expect(searchFeatures(features, '١-٦', ALL).found.map((f) => f.id)).toEqual(['a', 'b']);
    expect(searchKey(' A\u200F1 ')).toBe('a1');
  });

  it('skips hidden layers and empty text, and stops at the limit', () => {
    expect(searchFeatures(features, '1-6', new Set<FeatureType>(['joint'])).found).toEqual([]);
    expect(searchFeatures(features, '   ', ALL)).toEqual({ found: [], total: 0 });
    const one = searchFeatures(features, '6', ALL, undefined, 1);
    expect(one.found).toHaveLength(1);
    expect(one.total).toBe(3);
  });

  it('finds every element of a type named by the text', () => {
    const label = (type: FeatureType) => (type === 'box' ? 'بوكس' : type);
    // An element without a code comes last, as on the web (ADR-091).
    expect(searchFeatures(features, 'بوكس', ALL, label).found.map((f) => f.id)).toEqual([
      'a',
      'b',
      'e',
    ]);
  });

  // User test item 35 on the phone: 1-6/10 came before 1-6/2.
  it('orders codes with their numbers as numbers', () => {
    const boxes = [point('x', 'box', '1-6/10', 0, 0), point('y', 'box', '1-6/2', 0, 0)];
    expect(searchFeatures(boxes, '1-6', ALL).found.map((f) => f.id)).toEqual(['y', 'x']);
  });

  // ADR-091: a route has no code; the codes at its ends name it and find it.
  it('finds a route by the codes at its ends', () => {
    const route = {
      ...point('r', 'route', null, 0, 0),
      routeEnds: { fromCode: 'CAB-1', toCode: '1-6/2' },
    };
    expect(searchFeatures([route], '1-6/2', ALL).found.map((f) => f.id)).toEqual(['r']);
    expect(searchFeatures([route], 'cab', ALL).found.map((f) => f.id)).toEqual(['r']);
    expect(searchFeatures([route], '1-7', ALL).found).toEqual([]);
  });
});

describe('placeLabels', () => {
  it('keeps labels that do not touch and drops the ones piled on others', () => {
    const shown = placeLabels(
      [
        { id: 'a', sx: 50, sy: 50, text: '1-6/2' },
        { id: 'b', sx: 52, sy: 52, text: '1-6/3' },
        { id: 'c', sx: 50, sy: 200, text: '1-6/4' },
      ],
      400,
      400,
    );
    expect([...shown].sort()).toEqual(['a', 'c']);
  });

  it('always gives the selected element its label first', () => {
    const shown = placeLabels(
      [
        { id: 'a', sx: 50, sy: 50, text: '1-6/2' },
        { id: 'b', sx: 52, sy: 52, text: '1-6/3' },
      ],
      400,
      400,
      'b',
    );
    expect([...shown]).toEqual(['b']);
  });

  it('drops labels that would leave the screen', () => {
    expect(placeLabels([{ id: 'a', sx: 395, sy: 50, text: '1-6/2' }], 400, 400).size).toBe(0);
  });

  it('places thousands of labels quickly', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      id: String(i),
      sx: (i * 37) % 400,
      sy: (i * 53) % 800,
      text: `B-${i}`,
    }));
    const started = Date.now();
    const shown = placeLabels(many, 400, 800);
    expect(Date.now() - started).toBeLessThan(500);
    expect(shown.size).toBeGreaterThan(10);
    expect(shown.size).toBeLessThan(400);
  });
});

describe('labelCandidates', () => {
  it('takes only point elements with a code, in screen pixels', () => {
    const vp: Viewport = { centerX: 0, centerY: 0, metresPerPixel: 1, widthPx: 100, heightPx: 100 };
    const out = labelCandidates(
      [
        point('a', 'box', 'X', 10, 10),
        point('b', 'box', null, 0, 0),
        route('r', [
          [0, 0],
          [1, 1],
        ]),
      ],
      vp,
    );
    expect(out).toEqual([{ id: 'a', sx: 60, sy: 40, text: 'X' }]);
  });
});
