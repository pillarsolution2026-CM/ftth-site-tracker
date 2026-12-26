import {
  buildDrawingScene,
  buildDrawingState,
  type DrawingStateSource,
  type DrawingView,
} from '@ftth/shared';
import { frameOf, buildScene } from '../../drawings/model/drawing-viewer';
import { element, uid, work } from './built-fixtures';
import {
  colorResolver,
  labelBlocks,
  placeBlocks,
  projectLines,
  projectMarks,
  projectSymbols,
} from './built-scene';
import { transformOf } from './background';
import type { Viewport } from './viewport';

/**
 * The cost of the As-Built map on a drawing as big as the biggest seen (20,000 entities, 300
 * elements), measured once here and printed; the limits are loose (a slow CI runner), the numbers
 * are what the report quotes. The phone's pan never runs any of this: it moves the drawn picture.
 */
const ENTITIES = 20_000;
const ELEMENTS = 300;
const at = <T>(label: string, run: () => T): { value: T; ms: number } => {
  const start = performance.now();
  const value = run();
  const ms = performance.now() - start;
  console.log(`[built-map] ${label}: ${ms.toFixed(1)} ms`);
  return { value, ms };
};

function synthetic() {
  const entities: DrawingView['entities'] = [];
  const elements: DrawingStateSource['elements'] = [];
  const work_: DrawingStateSource['work'] = [];
  for (let i = 0; i < ELEMENTS; i += 1) {
    const x = (i % 30) * 40;
    const y = Math.floor(i / 30) * 40;
    const id = uid(1000 + i);
    const isRoute = i % 2 === 0;
    const handle = `E${i}`;
    elements.push(
      element({
        id,
        type: isRoute ? 'route' : 'box',
        code: isRoute ? null : `1-4/${i}`,
        geometry: isRoute
          ? {
              type: 'LineString',
              coordinates: [
                [x, y],
                [x + 35, y],
              ],
            }
          : { type: 'Point', coordinates: [x, y] },
        handles: [handle],
      }),
    );
    entities.push({
      handle,
      layer: 0,
      color: '#00ff00',
      kind: 'line',
      paths: [[x, y, x + 35, y]],
      texts: i % 3 === 0 ? [{ x, y, height: 1.5, rotation: 0, text: `T${i}` }] : [],
    });
    if (i % 4 === 0)
      work_.push(work(id, isRoute ? 'بنادل' : 'BOX', isRoute ? '7 انبوبة' : null, '30'));
  }
  for (let i = ELEMENTS; i < ENTITIES; i += 1) {
    const x = (i * 7) % 1200;
    const y = (i * 13) % 360;
    entities.push({
      handle: `F${i}`,
      layer: 0,
      color: '#888888',
      kind: 'line',
      paths: [[x, y, x + 3, y + 1, x + 5, y - 1, x + 8, y]],
      texts: [],
    });
  }
  const view: DrawingView = {
    version: 1,
    cadFileId: 'perf',
    extents: { minX: 0, minY: 0, maxX: 1200, maxY: 360 },
    layers: [{ name: 'NET', color: '#00ff00', visible: true }],
    entities,
    truncated: false,
  } as unknown as DrawingView;
  const source: DrawingStateSource = {
    serverTime: '2026-12-26T10:00:00.000Z',
    drawing: { drawingId: uid(7), siteId: null, siteName: null, kind: 'general', ordinal: 1 },
    revision: { id: uid(9), revNo: 1 },
    crsEpsg: 32636,
    elements,
    approved: [],
    pending: [],
    work: work_,
    splitItems: [],
    ticks: [],
    numbers: [],
    layers: [],
  };
  return { view, source };
}

describe('the As-Built map on a big drawing (ADR-097)', () => {
  it('builds and projects 20,000 entities and 300 elements in a fraction of a second each', () => {
    const { view, source } = synthetic();
    const viewer = at('original drawing scene (20,000 entities)', () => buildScene(view));
    const state = at('drawing state (300 elements)', () => buildDrawingState(source));
    const scene = at('scene shapes (300 elements)', () => buildDrawingScene(source, state.value));
    const vp: Viewport = {
      centerX: 600,
      centerY: 180,
      metresPerPixel: 2,
      widthPx: 400,
      heightPx: 700,
    };
    const frame = at('faded original frame (2x screen)', () =>
      frameOf(
        viewer.value,
        transformOf(vp),
        { width: vp.widthPx * 2, height: vp.heightPx * 2 },
        new Set(),
        [],
        scene.value.handles,
      ),
    );
    const resolve = colorResolver(viewer.value, 'night');
    const overlay = at('overlay projection (lines, symbols, marks)', () => ({
      lines: projectLines(scene.value, vp, resolve),
      symbols: projectSymbols(scene.value, vp, resolve),
      marks: projectMarks(scene.value, vp),
    }));
    const blocks = at('label blocks', () => labelBlocks(scene.value, state.value));
    const placed = at('label placement (zoomed in)', () =>
      placeBlocks(blocks.value, { ...vp, metresPerPixel: 0.4 }, null),
    );
    expect(frame.value.strokes.length).toBeGreaterThan(0);
    expect(overlay.value.lines.length).toBeGreaterThan(0);
    expect(placed.value.length).toBeGreaterThan(0);
    // Loose limits: a slow runner must not fail it; a real regression (seconds) does.
    const total = viewer.ms + state.ms + scene.ms + frame.ms + overlay.ms + blocks.ms + placed.ms;
    console.log(`[built-map] total: ${total.toFixed(1)} ms`);
    expect(total).toBeLessThan(8_000);
  });
});
