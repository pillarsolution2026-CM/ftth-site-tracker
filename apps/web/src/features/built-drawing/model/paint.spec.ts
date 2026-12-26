import { describe, expect, it } from 'vitest';
import type { DrawingScene, SceneLine, SceneMark } from '@ftth/shared';
import { fitBounds } from '@/features/recording/model/map-model';
import { fakeContext } from '../testing/fake-canvas';
import { id } from '../testing/drawing-fixtures';
import type { BuiltLayers, LineChunk } from './built-layers';
import { paintFrame, visibleChunks, visibleTexts } from './paint';

const bounds = (minX: number, minY: number, maxX: number, maxY: number) => ({
  minX,
  minY,
  maxX,
  maxY,
});
const chunk = (role: SceneLine['role'], waiting: boolean, at: number): LineChunk => ({
  color: '#ff0000',
  role,
  waiting,
  paths: [new Float64Array([at, 0, at + 10, 0])],
  bounds: bounds(at, 0, at + 10, 0),
});

const layers = (lines: LineChunk[]): BuiltLayers => ({
  originX: 0,
  originY: 0,
  background: [
    {
      color: '#808080',
      look: 'base',
      paths: [new Float64Array([0, 0, 50, 0])],
      bounds: bounds(0, 0, 50, 0),
    },
  ],
  texts: [],
  lines,
  symbolColors: ['#ffff00'],
  hasBackground: true,
});

const scene = (marks: SceneMark[] = []): DrawingScene => ({
  handles: new Map(),
  lines: [],
  symbols: [
    {
      elementId: id('p'),
      handle: null,
      layer: 'BOX',
      type: 'box',
      at: [20, 0],
      role: 'design',
      waiting: true,
    },
  ],
  marks,
  labels: [],
});

const vp = fitBounds({ minX: 0, minY: -10, maxX: 100, maxY: 10 }, 600, 300);

describe('one frame', () => {
  it('strokes the original faded, then the lines: strong thick, waiting dashed', () => {
    const fake = fakeContext();
    paintFrame(
      fake.ctx,
      layers([chunk('plan', false, 0), chunk('strong', true, 10), chunk('strong', false, 30)]),
      scene(),
      vp,
      {
        showOriginal: true,
        selectedId: null,
        selected: null,
      },
    );
    const alphas = fake.sets.filter((s) => s.name === 'globalAlpha').map((s) => s.value);
    // The base map is the most faded of what is stroked first.
    expect(alphas[1]).toBe(0.22);
    const dashes = fake.calls
      .filter((c) => c.name === 'setLineDash')
      .map((c) => (c.args[0] as number[]).length > 0);
    expect(dashes.slice(0, 5)).toContain(true);
    const widths = fake.sets.filter((s) => s.name === 'lineWidth').map((s) => s.value as number);
    // The strong line (4 px) is thicker than the plan line (1.5 px).
    expect(Math.max(...widths.filter((w) => w < 1))).toBeCloseTo(4 * vp.metresPerPixel, 6);
  });

  it('leaves the original out when it is switched off', () => {
    const fake = fakeContext();
    paintFrame(fake.ctx, layers([]), scene(), vp, {
      showOriginal: false,
      selectedId: null,
      selected: null,
    });
    expect(fake.sets.filter((s) => s.name === 'strokeStyle' && s.value === '#808080')).toEqual([]);
  });

  it('draws a waiting symbol with a dash and ⏳, and marks in screen pixels', () => {
    const fake = fakeContext();
    const marks: SceneMark[] = [
      { elementId: id('p'), kind: 'cancelled', at: [50, 0], angleRad: 0, look: 'faint' },
      { elementId: id('p'), kind: 'ring', at: [60, 0], angleRad: 0, look: 'strong' },
      { elementId: id('p'), kind: 'connector', at: [70, 0], angleRad: 0, look: 'strong' },
      { elementId: id('p'), kind: 'dug_end', at: [80, 0], angleRad: 0, look: 'waiting' },
      { elementId: id('p'), kind: 'removed', at: [90, 0], angleRad: 0, look: 'faint' },
    ];
    paintFrame(fake.ctx, layers([]), scene(marks), vp, {
      showOriginal: true,
      selectedId: null,
      selected: null,
    });
    const words = fake.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
    expect(words).toContain('⏳');
    expect(words).toContain('!');
    // ✕ is two strokes, the ring's T a bar and a stem, the dot an arc.
    expect(fake.count('arc')).toBeGreaterThanOrEqual(1);
    expect(fake.count('lineTo')).toBeGreaterThanOrEqual(7);
  });

  it('does not draw a mark or a symbol that is off screen', () => {
    const fake = fakeContext();
    const far: SceneMark[] = [
      { elementId: id('p'), kind: 'connector', at: [9_999, 0], angleRad: 0, look: 'strong' },
    ];
    const empty = { ...scene(far), symbols: [] };
    paintFrame(fake.ctx, layers([]), empty, vp, {
      showOriginal: false,
      selectedId: null,
      selected: null,
    });
    expect(fake.count('arc')).toBe(0);
  });

  it('rings the selected element', () => {
    const fake = fakeContext();
    paintFrame(fake.ctx, layers([]), { ...scene(), symbols: [] }, vp, {
      showOriginal: false,
      selectedId: id('p'),
      selected: { points: [[20, 0]], type: 'box' },
    });
    expect(fake.sets.some((s) => s.name === 'strokeStyle' && s.value === '#00e5ff')).toBe(true);
    expect(fake.count('arc')).toBe(1);
  });
});

describe('what is on screen', () => {
  const all = [chunk('strong', false, 0), chunk('strong', false, 5_000)];
  it('keeps only the chunks that touch the screen', () => {
    expect(visibleChunks(layers(all), all, vp)).toHaveLength(1);
  });
  it('keeps the original’s texts only when big enough to read', () => {
    const withText = {
      ...layers([]),
      texts: [
        { x: 10, y: 0, height: 2, rotation: 0, text: 'B-12', color: '#fff', look: 'base' as const },
      ],
    };
    expect(visibleTexts(withText, vp).map((t) => t.text)).toEqual(['B-12']);
    expect(visibleTexts(withText, { ...vp, metresPerPixel: 50 })).toEqual([]);
  });
});
