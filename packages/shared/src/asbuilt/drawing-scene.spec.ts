import { describe, expect, it } from 'vitest';
import {
  allCivil,
  allInstallations,
  approve,
  at,
  between,
  box,
  edit,
  element,
  id,
  line,
  record,
  secondary,
  WHOLE,
} from './__fixtures__/drawing-scene.js';
import {
  drawingLabelPriority,
  labelAnchors,
  placeDrawingLabels,
  sceneSymbolPx,
} from './drawing-labels.js';
import { buildDrawingScene, type DrawingScene } from './drawing-scene.js';
import { buildDrawingState } from './drawing-state.js';
import type { DrawingStateSource } from './drawing-state.schemas.js';

const sceneOf = (from: DrawingStateSource): DrawingScene =>
  buildDrawingScene(from, buildDrawingState(from));
const linesOf = (scene: DrawingScene, name: string) =>
  scene.lines.filter((l) => l.elementId === id(name)).map(({ role, points }) => [role, points]);
const marksOf = (scene: DrawingScene, name: string) =>
  scene.marks.filter((m) => m.elementId === id(name)).map(({ kind, look }) => `${kind} ${look}`);
const labelOf = (scene: DrawingScene, name: string) =>
  scene.labels.filter((label) => label.elementId === id(name));

/** Handles and texts of the original drawing for the elements a test looks at. */
function withHandles(from: DrawingStateSource): DrawingStateSource {
  return {
    ...from,
    elements: from.elements.map((candidate) => ({
      ...candidate,
      handles: [`H-${candidate.id}`],
      textHandles: [`T-${candidate.id}`],
    })),
  };
}

describe('the shapes of the As-Built drawing', () => {
  it('with nothing recorded are the original drawing, faint, and the open connectors', () => {
    const scene = sceneOf(withHandles(secondary()));
    expect(new Set(scene.handles.values())).toEqual(new Set(['faint']));
    expect([scene.lines, scene.symbols, scene.labels]).toEqual([[], [], []]);
    expect(scene.marks.map((m) => [m.kind, m.at, m.look])).toEqual([
      ['connector', [60, 100], 'faint'],
      ['connector', [60, 40], 'faint'],
      ['connector', [200, 0], 'faint'],
    ]);
  });

  it('are drawn whole by the scene when the original drawing cannot be shown', () => {
    const from = withHandles(secondary());
    record(from, 'A', 'seven', '40', between([0, 0], [40, 0]));
    record(from, 'b1', 'box', '1');
    edit(from, 'b3', 'cancel');
    const scene = buildDrawingScene(from, buildDrawingState(from), { original: false });
    expect(linesOf(scene, 'A').map(([role]) => role)).toEqual(['design', 'strong']);
    const routes = from.elements.filter((e) => e.type === 'route');
    for (const route of routes) {
      expect(
        scene.lines.filter((l) => l.elementId === route.id && l.role === 'design').length,
      ).toBe(1);
    }
    const drawn = (name: string) => scene.symbols.find((s) => s.elementId === id(name))?.role;
    expect([drawn('b1'), drawn('b2')]).toEqual(['strong', 'design']);
    expect(scene.symbols).toHaveLength(from.elements.length - routes.length);
    // The names the original would have written.
    expect(labelOf(scene, 'b2')).toMatchObject([{ title: '1-4/2', badge: null }]);
    expect(labelOf(scene, 'b3')).toMatchObject([{ title: '1-4/3', cancelled: 'waiting' }]);
  });

  it('fill with the recorded stretches; the rest stays as designed', () => {
    const from = withHandles(secondary());
    record(from, 'A', 'seven', '41', between([0, 0], [40, 0]), { status: 'pending' });
    record(from, 'A', 'dig', '30', between([100, 0], [130, 0]));
    const scene = sceneOf(from);
    expect(linesOf(scene, 'A')).toEqual([
      [
        'strong',
        [
          [0, 0],
          [40, 0],
        ],
      ],
    ]);
    expect(scene.lines[0]).toMatchObject({ waiting: true, handle: `H-${id('A')}`, layer: '0' });
    // Dug and not laid: its two ends are marked, and the text says it.
    expect(marksOf(scene, 'A')).toEqual(['dug_end strong', 'dug_end strong']);
    expect(labelOf(scene, 'A')).toMatchObject([
      { title: null, above: ['7 Way * 0.35*0.70'], below: ['As Built 41 م'], waiting: true },
    ]);
    // Its own words are written now; the original's text gives way.
    expect(scene.handles.get(`T-${id('A')}`)).toBe('hidden');
    expect(scene.handles.get(`H-${id('A')}`)).toBe('faint');
  });

  it('a finished way: the box in its own colour, its connector and its badge', () => {
    const from = withHandles(secondary());
    allCivil(from);
    expect(labelOf(sceneOf(from), 'b1')[0]?.badge).toEqual({ state: 'civil', accepted: true });
    allInstallations(from);
    const scene = sceneOf(from);
    expect(scene.handles.get(`H-${id('b1')}`)).toBe('strong');
    expect(marksOf(scene, 's1')).toEqual(['connector strong']);
    expect(labelOf(scene, 'b1')).toMatchObject([
      {
        title: '1-4/1',
        planTitle: null,
        above: ['ABF 4 Core *495'],
        plan: ['As Plan 495 م'],
        badge: { state: 'complete', accepted: true },
      },
    ]);
    expect(labelOf(scene, 'cab')[0]?.badge).toEqual({ state: 'complete', accepted: true });
  });

  it('a box whose way has started says its civil is open', () => {
    const from = secondary();
    record(from, 's1', 'dig', '30', WHOLE, { status: 'pending' });
    expect(labelOf(sceneOf(from), 'b1')[0]?.badge).toEqual({ state: 'open', accepted: false });
    expect(labelOf(sceneOf(from), 'b2')).toEqual([]);
    // Accepted: work is left on the way, but nothing of it waits for a review.
    const accepted = secondary();
    record(accepted, 's1', 'dig', '30', WHOLE);
    expect(labelOf(sceneOf(accepted), 'b1')[0]?.badge).toEqual({ state: 'open', accepted: true });
  });

  it('says a connector within the text of its single, at one place', () => {
    const from = withHandles(secondary());
    record(from, 's1', 'single', '30', WHOLE);
    record(from, 's1', 'connector', '1', WHOLE);
    const labels = labelOf(sceneOf(from), 's1');
    expect(labels).toHaveLength(1);
    expect(labels[0]?.above).toHaveLength(1);
    expect(labels[0]?.items).toMatchObject([{ main: 'كونيكتور', quantity: '1' }]);
  });

  it('a cancelled element is dashed with its mark, and keeps no text but its name', () => {
    const from = withHandles(secondary());
    edit(from, 's2', 'cancel');
    approve(from, 'b2', { cancelled: true });
    const scene = sceneOf(from);
    expect(linesOf(scene, 's2')).toEqual([
      [
        'cancelled',
        [
          [60, 40],
          [80, 40],
        ],
      ],
    ]);
    expect(marksOf(scene, 's2')).toEqual(['cancelled waiting']);
    expect(marksOf(scene, 'b2')).toEqual(['cancelled faint']);
    expect(labelOf(scene, 'b2')).toMatchObject([{ title: '1-4/2', cancelled: 'yes', badge: null }]);
  });

  it('a رينج ends with a T across its single, in place of the box', () => {
    const from = withHandles(secondary());
    approve(from, 'b1', { convertedTo: 'ring' });
    let scene = sceneOf(from);
    expect(scene.handles.get(`H-${id('b1')}`)).toBe('hidden');
    expect(scene.symbols).toEqual([]);
    const ring = scene.marks.find((mark) => mark.kind === 'ring');
    expect(ring).toMatchObject({ elementId: id('b1'), at: [91, 100], angleRad: 0, look: 'faint' });
    record(from, 's1', 'single', '30', WHOLE);
    scene = sceneOf(from);
    expect(scene.marks.find((mark) => mark.kind === 'ring')?.look).toBe('strong');
  });

  it('a moved element is drawn where it is, with its old place dashed', () => {
    const from = withHandles(secondary());
    edit(from, 'b3', 'move', { geometry: at(205, 15) });
    approve(from, 's3', {
      geometryVersion: 1,
      geometry: line([200, 0], [205, 15]),
      dataVersion: 0,
    });
    const scene = sceneOf(from);
    expect(scene.symbols.map((s) => [s.role, s.at, s.waiting])).toEqual([
      ['plan', [200, 11], false],
      ['design', [205, 15], true],
    ]);
    expect(linesOf(scene, 's3')).toEqual([
      [
        'plan',
        [
          [200, 0],
          [200, 10],
        ],
      ],
      [
        'design',
        [
          [200, 0],
          [205, 15],
        ],
      ],
    ]);
    expect(scene.handles.get(`H-${id('b3')}`)).toBe('hidden');
  });

  it('added and dropped elements are drawn by the scene, in the colour of their layer', () => {
    const from = secondary();
    from.elements.push(
      { ...box('b9', '9', 60, 60), origin: 'added', pendingAdd: true, layer: 'KW-BOX' },
      element('old', { removed: true, geometry: line([0, 9], [50, 9]) }),
    );
    record(from, 'old', 'dig', '50', WHOLE);
    const scene = sceneOf(from);
    expect(scene.symbols).toMatchObject([
      { elementId: id('b9'), type: 'box', role: 'design', layer: 'KW-BOX', handle: null },
    ]);
    expect(labelOf(scene, 'b9')).toMatchObject([{ title: '1-4/9', waiting: true }]);
    expect(linesOf(scene, 'old')).toEqual([
      [
        'removed',
        [
          [0, 9],
          [50, 9],
        ],
      ],
    ]);
    expect(marksOf(scene, 'old')).toContain('removed faint');
  });

  it('two texts of one entity stay when only one element is written anew', () => {
    const from = withHandles(secondary());
    from.elements = from.elements.map((e) =>
      e.id === id('A') || e.id === id('B') ? { ...e, textHandles: ['T-both'] } : e,
    );
    record(from, 'A', 'seven', '10', WHOLE);
    expect(sceneOf(from).handles.get('T-both')).toBe('faint');
    record(from, 'B', 'seven', '10', WHOLE);
    expect(sceneOf(from).handles.get('T-both')).toBe('hidden');
  });
});

describe('the place of the texts', () => {
  const screen = { widthPx: 400, heightPx: 300 };
  const label = (name: string, x: number, y: number, priority = 0) => ({
    label: name,
    x,
    y,
    width: 100,
    height: 40,
    priority,
  });

  it('never covers another text: each takes the first free side', () => {
    const placed = placeDrawingLabels(
      [label('a', 150, 150), label('b', 150, 150), label('c', 150, 150), label('d', 150, 150)],
      screen,
    );
    expect(placed.map((p) => [p.label, p.left, p.top])).toEqual([
      ['a', 160, 130],
      ['b', 40, 130],
      ['c', 100, 180],
      ['d', 100, 80],
    ]);
  });

  it('gives room to names, then to a bundle’s own text, then to the rest', () => {
    const says = { title: null, above: [], below: [], items: [], chips: [] };
    const bundle = { ...says, above: ['7 Way * 0.35*0.70'], below: ['As Built 239 م'], chips: [1] };
    const named = { ...says, title: '1-4/9', above: ['ABF 4 Core *395'], items: [1], chips: [1] };
    const single = { ...says, above: ['1 Way 8m* 0.35*0.70'], chips: [1] };
    const designed = { ...says, title: '1-4/12' };
    const ranks = [named, bundle, designed, single, says].map(drawingLabelPriority);
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
    expect(new Set(ranks).size).toBe(5);
  });

  it('draws a symbol smaller while the whole site is in view, never too small to see', () => {
    expect([0.05, 1, 100].map(sceneSymbolPx)).toEqual([9, 6, 3]);
  });

  it('slides the text of a route along it to a free place on the screen', () => {
    const slides = { ...label('route', 150, 150), along: [{ x: 150, y: 260 }] };
    const taken = Array.from({ length: 4 }, (_, i) => label(`box${i}`, 150, 150, 1));
    const placed = placeDrawingLabels([...taken, slides], screen);
    expect(placed.find((p) => p.label === 'route')).toMatchObject({ left: 160, top: 240 });
    expect(
      labelAnchors({ at: [900, 900], along: [[150, 260]] }, (sx, sy) => ({ sx, sy }), screen),
    ).toEqual({ x: 150, y: 260, along: [] });
    // Its middle is off the screen, another part of it is not.
    const seen = placeDrawingLabels([{ ...slides, x: 900, y: 900 }], screen);
    expect(seen.map((p) => [p.left, p.top])).toEqual([[160, 240]]);
  });

  it('leaves out what finds no room, except the selected one, and what is off the screen', () => {
    const many = Array.from({ length: 6 }, (_, i) => label(`l${i}`, 150, 150));
    expect(placeDrawingLabels(many, screen).map((p) => p.label)).toEqual(['l0', 'l1', 'l2', 'l3']);
    const selected = [...many, label('mine', 150, 150, Infinity), label('away', 500, 20)];
    expect(placeDrawingLabels(selected, screen)[0]?.label).toBe('mine');
    expect(placeDrawingLabels(selected, screen).map((p) => p.label)).not.toContain('away');
  });
});
