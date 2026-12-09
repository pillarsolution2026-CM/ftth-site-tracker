import type { DrawingProblemList, DrawingView } from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';
import {
  buildScene,
  DrawingViewUnreadableError,
  fitTransform,
  focusTransform,
  frameOf,
  initialHidden,
  matchLayers,
  MAX_FRAME_POINTS,
  panBy,
  parseDrawingView,
  problemPlaces,
  scaleLimits,
  toScreen,
  toWorld,
  viewErrorKey,
  zoomAt,
} from './drawing-viewer';
import { drawingView } from './drawings-fixtures';

const SIZE = { width: 200, height: 100 };

describe('drawing viewer maths (ADR-077)', () => {
  it('fits the whole drawing, and screen and drawing points convert both ways', () => {
    const tf = fitTransform({ minX: 0, minY: 0, maxX: 100, maxY: 50 }, SIZE, 0);
    expect(tf).toEqual({ cx: 50, cy: 25, scale: 2 });
    expect(toScreen(tf, SIZE, 0, 50)).toEqual({ x: 0, y: 0 });
    expect(toWorld(tf, SIZE, 200, 100)).toEqual({ x: 100, y: 0 });
  });

  it('zooms around the finger and pans with it, within the limits', () => {
    const tf = { cx: 50, cy: 25, scale: 2 };
    const limits = scaleLimits(tf);
    const zoomed = zoomAt(tf, SIZE, 0, 0, 2, limits);
    expect(zoomed.scale).toBe(4);
    expect(toWorld(zoomed, SIZE, 0, 0)).toEqual(toWorld(tf, SIZE, 0, 0));
    expect(zoomAt(tf, SIZE, 0, 0, 1e12, limits).scale).toBe(limits.max);
    expect(panBy(tf, 20, -10)).toEqual({ cx: 40, cy: 20, scale: 2 });
  });

  it('opens a problem place in a 60-unit window, wider for a very large drawing', () => {
    expect(focusTransform(10, 20, { minX: 0, minY: 0, maxX: 100, maxY: 100 }, SIZE)).toEqual({
      cx: 10,
      cy: 20,
      scale: 100 / 60,
    });
    expect(
      focusTransform(0, 0, { minX: 0, minY: 0, maxX: 200_000, maxY: 1 }, SIZE).scale,
    ).toBeCloseTo(100 / 2000);
  });
});

describe('reading the view from the server', () => {
  it('accepts a view and refuses anything else', () => {
    const view = drawingView();
    expect(parseDrawingView(JSON.parse(JSON.stringify(view)))).toEqual(view);
    expect(() => parseDrawingView({ ...view, version: 2 })).toThrow(/version/);
    const badPoint = drawingView();
    (badPoint.entities[0] as { paths: unknown[] }).paths = [[0, 0, 'x', 1]];
    expect(() => parseDrawingView(badPoint)).toThrow(/path point/);
    const badColor = drawingView();
    (badColor.layers[0] as { color: string }).color = 'red';
    expect(() => parseDrawingView(badColor)).toThrow(/layer/);
    expect(() => parseDrawingView(null)).toThrow();
  });
});

describe('one frame', () => {
  const scene = buildScene(drawingView());
  const fit = fitTransform(scene.view.extents, SIZE, 0);

  it('draws the shapes grouped by colour: BYLAYER takes the layer colour, black shows white', () => {
    const frame = frameOf(scene, fit, SIZE, new Set(), []);
    expect(frame.strokes.map((stroke) => stroke.color).sort()).toEqual(['#0000ff', '#ff0000']);
    expect(frame.strokes.find((s) => s.color === '#ff0000')?.d).toBe('M0 100L200 0');
    expect(frame.texts).toEqual([
      { x: 20, y: 80, size: 13.5, rotation: 0, text: 'C-12', color: '#ffffff' },
    ]);
    expect(frame.capped).toBe(false);
  });

  it('leaves out hidden layers, shapes off screen and texts too small to read', () => {
    const hidden = new Set([0]);
    expect(frameOf(scene, fit, SIZE, hidden, []).strokes.map((s) => s.color)).toEqual(['#0000ff']);
    // Zoomed on the top-right corner: only the long route crosses it.
    const corner = { cx: 95, cy: 48, scale: 20 };
    const frame = frameOf(scene, corner, SIZE, new Set(), []);
    expect(frame.strokes.map((s) => s.color)).toEqual(['#ff0000']);
    expect(frame.texts).toEqual([]);
    const far = { cx: 50, cy: 25, scale: 0.5 };
    expect(frameOf(scene, far, SIZE, new Set(), []).texts).toEqual([]);
  });

  it('stops at the point limit and says so', () => {
    const many = drawingView();
    const path: number[] = [];
    for (let i = 0; i < MAX_FRAME_POINTS + 10; i++) path.push(i % 100, (i * 7) % 50);
    many.entities.push({
      handle: 'BIG',
      layer: 0,
      color: null,
      kind: 'LWPOLYLINE',
      paths: [path],
      texts: [],
    });
    const frame = frameOf(buildScene(many), { cx: 50, cy: 25, scale: 50 }, SIZE, new Set(), []);
    expect(frame.capped).toBe(true);
  });

  it('rings the problem places on screen, errors first', () => {
    const list = {
      items: [
        {
          code: 'LABEL_MISSING',
          severity: 'warning',
          count: 1,
          items: [{ drawingX: 90, drawingY: 40 }],
        },
        {
          code: 'WRONG_LAYER',
          severity: 'error',
          count: 2,
          items: [
            { drawingX: 10, drawingY: 10 },
            { drawingX: 5000, drawingY: 5000 },
          ],
        },
      ],
      total: 2,
      warningTotal: 1,
    } as unknown as DrawingProblemList;
    const places = problemPlaces(list);
    expect(places.map((p) => [p.code, p.blocking])).toEqual([
      ['WRONG_LAYER', true],
      ['WRONG_LAYER', true],
      ['LABEL_MISSING', false],
    ]);
    expect(frameOf(scene, fit, SIZE, new Set(), places).markers).toEqual([
      { x: 20, y: 80, index: 0, blocking: true },
      { x: 180, y: 20, index: 2, blocking: false },
    ]);
    expect(problemPlaces(null)).toEqual([]);
  });
});

describe('layers and errors', () => {
  it('starts with the drawing’s off layers hidden and finds layers by name', () => {
    const view: DrawingView = drawingView();
    expect([...initialHidden(view)]).toEqual([2]);
    expect(matchLayers(view, 'rou')).toEqual([0]);
    expect(matchLayers(view, ' ')).toEqual([0, 1, 2]);
  });

  it('says why the view could not be read', () => {
    expect(viewErrorKey(new ApiError('RATE_LIMITED', 429))).toBe('errors.RATE_LIMITED');
    expect(viewErrorKey(new Error('x'))).toBe('errors.INTERNAL');
    expect(viewErrorKey(new DrawingViewUnreadableError('x'))).toBe(
      'mobileDrawings.viewer.unreadable',
    );
  });
});
