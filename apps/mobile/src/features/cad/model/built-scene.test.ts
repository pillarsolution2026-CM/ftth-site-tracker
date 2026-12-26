import type { DrawingView, HandleLook } from '@ftth/shared';
import { buildScene, frameOf, LOOK_ALPHA } from '../../drawings/model/drawing-viewer';
import { builtDrawing, BOX, CANCELLED, MOVED, ROUTE } from './built-fixtures';
import {
  LABEL_MAX_METRES_PER_PIXEL,
  LINE_STYLE,
  chipsOf,
  colorResolver,
  labelBlocks,
  placeBlocks,
  projectLines,
  projectMarks,
  projectSymbols,
} from './built-scene';
import type { Viewport } from './viewport';

const near: Viewport = {
  centerX: 150,
  centerY: 25,
  metresPerPixel: 0.5,
  widthPx: 600,
  heightPx: 400,
};
const far: Viewport = { ...near, metresPerPixel: 5 };
const plain = colorResolver(null, 'night');

describe('the scene on the site map (ADR-097)', () => {
  it('draws the executed stretch strong; the rest of the route stays the faded original', () => {
    const { scene } = builtDrawing();
    const groups = projectLines(scene, near, plain);
    const roles = groups.map((group) => group.role);
    expect(roles).toContain('strong');
    // Only the executed stretch is drawn above the original: 300 m of 400.
    const strong = groups.find((group) => group.role === 'strong');
    expect(strong?.d.match(/M/g)).toHaveLength(1);
    const [x0, x1] = [...(strong?.d.matchAll(/[ML]([-\d.]+) /g) ?? [])].map((m) => Number(m[1]));
    expect(((x1 ?? 0) - (x0 ?? 0)) * near.metresPerPixel).toBeCloseTo(300, 0);
    expect(LINE_STYLE.strong).toMatchObject({ alpha: 1, dashed: false });
    expect(LINE_STYLE.plan.dashed).toBe(true);
    expect(LINE_STYLE.cancelled.dashed).toBe(true);
    // A line that is off screen is not projected.
    const away = projectLines(scene, { ...near, centerX: 90_000 }, plain);
    expect(away).toEqual([]);
  });

  it('puts a moved element in its new place with the plan place faint and dashed', () => {
    const { scene } = builtDrawing();
    const symbols = projectSymbols(scene, near, plain).filter((s) => s.elementId === MOVED);
    expect(symbols.map((s) => s.role).sort()).toEqual(['design', 'plan']);
    const plan = symbols.find((s) => s.role === 'plan');
    const now = symbols.find((s) => s.role === 'design');
    // 10 m east at 0.5 m per pixel.
    expect((now?.sx ?? 0) - (plan?.sx ?? 0)).toBeCloseTo(20, 1);
  });

  it('marks a cancelled element with ✕ and the word, never colour alone', () => {
    const { scene, state } = builtDrawing();
    const marks = projectMarks(scene, near).filter((m) => m.kind === 'cancelled');
    expect(marks).toHaveLength(1);
    expect(marks[0]?.look).toBe('faint');
    const label = scene.labels.find((l) => l.elementId === CANCELLED);
    if (!label) throw new Error('no label for the cancelled element');
    expect(chipsOf(label, state.elements.get(CANCELLED)).map((c) => c.kind)).toEqual(['cancelled']);
  });

  it('says «waiting» for review with its own chip and mark', () => {
    const { scene, state } = builtDrawing();
    const label = scene.labels.find((l) => l.elementId === BOX);
    if (!label) throw new Error('no label for the box');
    const chips = chipsOf(label, state.elements.get(BOX));
    expect(chips.map((chip) => chip.kind)).toContain('waiting');
    expect(chips.find((c) => c.kind === 'waiting')?.icon).toBe('⏳');
  });

  it('writes the texts at a zoom where they read, beside their element, and not in a whole-site view', () => {
    const { scene, state } = builtDrawing();
    const blocks = labelBlocks(scene, state);
    expect(blocks.length).toBeGreaterThan(0);
    expect(far.metresPerPixel).toBeGreaterThan(LABEL_MAX_METRES_PER_PIXEL);
    expect(placeBlocks(blocks, far, null)).toEqual([]);
    const placed = placeBlocks(blocks, near, null);
    expect(placed.length).toBeGreaterThan(0);
    // None over another.
    for (const a of placed) {
      for (const b of placed) {
        if (a === b) continue;
        const apart =
          a.left + a.width <= b.left ||
          b.left + b.width <= a.left ||
          a.top + a.height <= b.top ||
          b.top + b.height <= a.top;
        expect(apart).toBe(true);
      }
    }
    // The picked element's text always shows, even when the screen is crowded.
    const picked = placeBlocks(blocks, near, ROUTE);
    expect(picked.some((item) => item.block.elementId === ROUTE)).toBe(true);
  });

  it('takes the original’s colour of the entity, else of its layer', () => {
    const viewer = {
      view: {
        version: 1,
        cadFileId: 'x',
        extents: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
        layers: [{ name: 'NET', color: '#00ff00', visible: true }],
        entities: [
          { handle: 'H-ROUTE', layer: 0, color: '#ff0000', kind: 'line', paths: [], texts: [] },
        ],
        truncated: false,
      },
      boxes: new Float64Array(4),
      colors: ['#ff0000'],
    } as unknown as Parameters<typeof colorResolver>[0];
    const resolve = colorResolver(viewer, 'night');
    expect(resolve({ handle: 'H-ROUTE', layer: 'NET' })).toBe('#ff0000');
    expect(resolve({ handle: null, layer: 'NET' })).toBe('#00ff00');
    expect(resolve({ handle: null, layer: 'MISSING' })).toBe('#ffffff');
  });
});

describe('the faded original (ADR-097)', () => {
  const entity = (handle: string, color: string, x: number) => ({
    handle,
    layer: 0,
    color,
    kind: 'LINE',
    paths: [[x, 0, x + 10, 0]],
    texts: [{ x, y: 1, height: 3, rotation: 0, text: handle }],
  });
  const view = {
    version: 1,
    cadFileId: 'f',
    extents: { minX: 0, minY: -5, maxX: 100, maxY: 5 },
    layers: [{ name: '0', color: '#ffffff', visible: true }],
    entities: [
      entity('BASE', '#111111', 0),
      entity('FAINT', '#222222', 20),
      entity('STRONG', '#333333', 40),
      entity('HIDDEN', '#444444', 60),
    ],
    truncated: false,
  } as unknown as DrawingView;
  const tf = { cx: 50, cy: 0, scale: 5 };
  const size = { width: 600, height: 200 };
  const looks = new Map<string, HandleLook>([
    ['FAINT', 'faint'],
    ['STRONG', 'strong'],
    ['HIDDEN', 'hidden'],
  ]);

  it('fades by look, skips what the scene draws again, and leaves the plain drawing as it was', () => {
    const scene = buildScene(view);
    const frame = frameOf(scene, tf, size, new Set(), [], looks);
    const alphaOf = (color: string) => frame.strokes.find((s) => s.color === color)?.alpha;
    expect(alphaOf('#ffffff')).toBeUndefined();
    expect(frame.strokes.map((s) => s.color).sort()).toEqual(['#111111', '#222222', '#333333']);
    expect(alphaOf('#111111')).toBe(LOOK_ALPHA.base);
    expect(alphaOf('#222222')).toBe(LOOK_ALPHA.faint);
    // Executed work is in full colour: no alpha at all.
    expect(alphaOf('#333333')).toBeUndefined();
    expect(frame.texts.map((text) => text.text).sort()).toEqual(['BASE', 'FAINT', 'STRONG']);
    const plain = frameOf(scene, tf, size, new Set(), []);
    expect(plain.strokes).toHaveLength(4);
    expect(plain.strokes.every((stroke) => stroke.alpha === undefined)).toBe(true);
  });
});
