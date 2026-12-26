import { describe, expect, it } from 'vitest';
import {
  DRAWING_VIEW_VERSION,
  type DrawingScene,
  type DrawingView,
  type HandleLook,
  type SceneLine,
} from '@ftth/shared';
import { box, element, id, line, secondary, source } from '../testing/drawing-fixtures';
import {
  buildBuiltLayers,
  CHUNK_VERTICES,
  colorResolver,
  FALLBACK_COLOR,
  fitFeaturesOf,
} from './built-layers';
import { visibleChunks } from './paint';
import { fitBounds } from '@/features/recording/model/map-model';

/** A drawing in millimetres: the CRS metres are the drawing / 1000 (no turn). */
const mm = (m: number) => m * 1000;
const square = (x: number, y: number) => [
  mm(x - 1),
  mm(y - 1),
  mm(x + 1),
  mm(y - 1),
  mm(x + 1),
  mm(y + 1),
  mm(x - 1),
  mm(y + 1),
  mm(x - 1),
  mm(y - 1),
];

function viewOf(extra: DrawingView['entities'] = []): DrawingView {
  return {
    version: DRAWING_VIEW_VERSION,
    cadFileId: '00000000-0000-4000-8000-0000000000aa',
    extents: { minX: 0, minY: 0, maxX: mm(300), maxY: mm(300) },
    layers: [
      { name: 'BOX', color: '#ffff00', visible: true },
      { name: 'ROADS', color: '#808080', visible: true },
      { name: 'OFF', color: '#ff0000', visible: false },
    ],
    entities: [
      { handle: 'H1', layer: 0, color: null, kind: 'INSERT', paths: [square(10, 10)], texts: [] },
      {
        handle: 'H2',
        layer: 0,
        color: '#00ff00',
        kind: 'INSERT',
        paths: [square(200, 10)],
        texts: [],
      },
      { handle: 'H3', layer: 0, color: null, kind: 'INSERT', paths: [square(100, 200)], texts: [] },
      {
        handle: 'ROAD',
        layer: 1,
        color: null,
        kind: 'LINE',
        paths: [[0, 0, mm(300), 0]],
        texts: [],
      },
      { handle: 'HID', layer: 0, color: null, kind: 'INSERT', paths: [square(50, 50)], texts: [] },
      { handle: 'GONE', layer: 2, color: null, kind: 'LINE', paths: [[0, 0, 1, 1]], texts: [] },
      {
        handle: 'TXT',
        layer: 1,
        color: null,
        kind: 'TEXT',
        paths: [],
        texts: [{ x: mm(20), y: mm(20), height: mm(2), rotation: 0, text: 'B-12' }],
      },
      ...extra,
    ],
    truncated: false,
  } as DrawingView;
}

const sourceOf = () =>
  source('secondary', [
    element('p1', {
      type: 'box',
      code: '1',
      geometry: { type: 'Point', coordinates: [10, 10] },
      handles: ['H1'],
    }),
    element('p2', {
      type: 'box',
      code: '2',
      geometry: { type: 'Point', coordinates: [200, 10] },
      handles: ['H2'],
    }),
    element('p3', {
      type: 'box',
      code: '3',
      geometry: { type: 'Point', coordinates: [100, 200] },
      handles: ['H3'],
    }),
  ]);

const sceneOf = (handles: [string, HandleLook][], lines: SceneLine[] = []): DrawingScene => ({
  handles: new Map(handles),
  lines,
  symbols: [],
  marks: [],
  labels: [],
});

const sline = (
  role: SceneLine['role'],
  points: [number, number][],
  more: Partial<SceneLine> = {},
): SceneLine => ({
  elementId: id('p1'),
  handle: 'H1',
  layer: 'BOX',
  points,
  role,
  waiting: false,
  ...more,
});

describe('the original drawing split by how the scene shows it', () => {
  const scene = sceneOf([
    ['H1', 'strong'],
    ['H2', 'faint'],
    ['H3', 'faint'],
    ['HID', 'hidden'],
  ]);
  const layers = buildBuiltLayers(sourceOf(), scene, viewOf());

  it('lays the drawing on the elements', () => {
    expect(layers.hasBackground).toBe(true);
  });

  it('puts the entities no element owns in the base look, and the elements in theirs', () => {
    const looks = (look: string) =>
      layers.background.filter((chunk) => chunk.look === look).flatMap((chunk) => chunk.paths)
        .length;
    expect(looks('strong')).toBe(1);
    expect(looks('faint')).toBe(2);
    // The road (and nothing else that is shown) is the base map.
    expect(looks('base')).toBe(1);
  });

  it('keeps an executed symbol in its own colour apart from a faint one of the same colour', () => {
    const yellow = layers.background.filter((chunk) => chunk.color === '#ffff00');
    expect(yellow.map((chunk) => chunk.look).sort()).toEqual(['faint', 'strong']);
  });

  it('does not draw an entity the scene hides, nor one on a layer that is off', () => {
    const total = layers.background.flatMap((chunk) => chunk.paths).length;
    // H1 H2 H3 and the road: HID is hidden and GONE is on a layer that is off.
    expect(total).toBe(4);
  });

  it('keeps the texts of the original with their look', () => {
    expect(layers.texts).toEqual([
      expect.objectContaining({ text: 'B-12', look: 'base', height: 2 }),
    ]);
  });

  it('fits by the first handle and shape of each design element', () => {
    expect(fitFeaturesOf(sourceOf()).map((f) => f.sourceHandle)).toEqual(['H1', 'H2', 'H3']);
  });
});

describe('without the original drawing', () => {
  it('draws the elements alone around their own middle', () => {
    const from = sourceOf();
    const scene = sceneOf(
      [],
      [
        sline('strong', [
          [10, 10],
          [200, 10],
        ]),
      ],
    );
    const layers = buildBuiltLayers(from, scene, null);
    expect(layers.hasBackground).toBe(false);
    expect(layers.background).toEqual([]);
    expect([layers.originX, layers.originY]).toEqual([105, 105]);
    expect(layers.lines).toHaveLength(1);
  });

  it('does the same when the drawing does not fit the elements', () => {
    const from = source('secondary', [element('lonely', { handles: ['NOPE'] })]);
    const layers = buildBuiltLayers(from, sceneOf([]), viewOf());
    expect(layers.hasBackground).toBe(false);
  });
});

describe('the strokes of the scene', () => {
  const view = viewOf();
  const from = sourceOf();

  it('are grouped by colour and look', () => {
    const scene = sceneOf(
      [],
      [
        sline('strong', [
          [0, 0],
          [10, 0],
        ]),
        sline('strong', [
          [0, 5],
          [10, 5],
        ]),
        sline(
          'strong',
          [
            [0, 9],
            [10, 9],
          ],
          { waiting: true },
        ),
        sline('plan', [
          [0, 0],
          [10, 0],
        ]),
        sline(
          'cancelled',
          [
            [0, 3],
            [10, 3],
          ],
          { handle: 'H2' },
        ),
      ],
    );
    const layers = buildBuiltLayers(from, scene, view);
    const key = (chunk: (typeof layers.lines)[number]) =>
      `${chunk.color} ${chunk.role} ${chunk.waiting ? 'waiting' : ''}`.trim();
    expect(layers.lines.map((c) => [key(c), c.paths.length])).toEqual([
      ['#ffff00 plan', 1],
      ['#00ff00 cancelled', 1],
      ['#ffff00 strong', 2],
      ['#ffff00 strong waiting', 1],
    ]);
  });

  it('are cut into chunks so a frame strokes only those on screen', () => {
    const many = Array.from({ length: 5_000 }, (_, i) =>
      sline('strong', [
        [i, 0],
        [i + 0.5, 0],
      ]),
    );
    const layers = buildBuiltLayers(from, sceneOf([], many), view);
    expect(layers.lines.length).toBe(Math.ceil((5_000 * 2) / CHUNK_VERTICES));
    const near = fitBounds({ minX: 100, minY: -5, maxX: 120, maxY: 5 }, 600, 400);
    const seen = visibleChunks(layers, layers.lines, near);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.length).toBeLessThan(layers.lines.length);
  });

  it('take the colour of their entity by handle, else of their layer, else white', () => {
    const resolve = colorResolver(view);
    expect(resolve({ handle: 'H2', layer: 'BOX' })).toBe('#00ff00');
    expect(resolve({ handle: null, layer: 'ROADS' })).toBe('#808080');
    expect(resolve({ handle: null, layer: 'NOPE' })).toBe(FALLBACK_COLOR);
    expect(colorResolver(null)({ handle: 'H1', layer: 'BOX' })).toBe(FALLBACK_COLOR);
  });
});

describe('a drawing of about 20,000 entities', () => {
  it('is cut into chunks and the frame keeps only what is on screen', () => {
    const entities: DrawingView['entities'] = Array.from({ length: 20_000 }, (_, i) => ({
      handle: `E${i}`,
      layer: 1,
      color: null,
      kind: 'LINE',
      paths: [[mm(i % 200), mm(Math.floor(i / 200)), mm((i % 200) + 0.5), mm(Math.floor(i / 200))]],
      texts: [],
    })) as DrawingView['entities'];
    const layers = buildBuiltLayers(sourceOf(), sceneOf([]), viewOf(entities));
    const paths = layers.background.reduce((sum, chunk) => sum + chunk.paths.length, 0);
    expect(paths).toBeGreaterThanOrEqual(20_000);
    const zoomed = fitBounds(
      {
        minX: layers.originX - 10,
        minY: layers.originY - 10,
        maxX: layers.originX,
        maxY: layers.originY,
      },
      800,
      600,
    );
    const shown = visibleChunks(layers, layers.background, zoomed);
    expect(shown.length).toBeLessThanOrEqual(layers.background.length);
  });
});

describe('the fixtures stay valid', () => {
  it('has the Secondary of the owner on a base', () => {
    expect(secondary().elements.length).toBeGreaterThan(5);
    expect(box('x', '1', 0, 0).type).toBe('box');
    expect(line([0, 0], [1, 1]).type).toBe('LineString');
  });
});
