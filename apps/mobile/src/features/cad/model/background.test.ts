import { solvePlacement } from '@ftth/geo';
import type { DrawingView, SyncDrawingBackground } from '@ftth/shared';
import { buildScene } from '../../drawings/model/drawing-viewer';
import {
  buildPlacedFrame,
  dayColor,
  drawingPlacement,
  FRAME_MARGIN,
  frameIsStale,
  frameTransform,
  placeView,
} from './background';
import type { Viewport } from './viewport';

const META: SyncDrawingBackground = {
  drawingId: '00000000-0000-4000-8000-000000000001',
  revisionId: '00000000-0000-4000-8000-000000000002',
  cadFileId: '00000000-0000-4000-8000-000000000003',
  status: 'ready',
  sizeBytes: 100,
  crsEpsg: 32636,
  metresPerUnit: '0.001',
  placement: null,
};

const view = (): DrawingView => ({
  version: 1,
  cadFileId: META.cadFileId,
  extents: { minX: 0, minY: 0, maxX: 10_000, maxY: 5000 },
  layers: [
    { name: 'BUILDINGS', color: '#ff0000', visible: true },
    { name: 'OFF', color: '#00ff00', visible: false },
  ],
  entities: [
    {
      handle: 'A1',
      layer: 0,
      color: null,
      kind: 'LWPOLYLINE',
      paths: [[0, 0, 10_000, 0, 10_000, 5000]],
      texts: [{ x: 1000, y: 2000, height: 500, rotation: 30, text: 'مبنى 1' }],
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 10_000, y: 0, bulge: 0 },
      ],
    },
    { handle: 'B1', layer: 1, color: null, kind: 'LINE', paths: [[0, 0, 1, 1]], texts: [] },
    { handle: 'C1', layer: 0, color: null, kind: 'TEXT', paths: [], texts: [] },
  ],
  truncated: false,
});

describe('placing the drawing in the project CRS', () => {
  it('scales drawing units to metres when the drawing is placed as drawn', () => {
    const place = drawingPlacement(META);
    expect(place.toProject({ x: 1000, y: 2000 })).toEqual({ x: 1, y: 2 });
    expect(place.scale).toBeCloseTo(0.001);
    expect(place.rotationDeg).toBeCloseTo(0);
  });

  it('lands where the build lands it with a placement (move and turn)', () => {
    const placement = {
      sourceCrs: 'project' as const,
      points: [],
      fitScaleWithTwoPoints: false,
      adjust: { dx: 330_000, dy: 3_340_000, rotationDeg: 90, scale: 1, pivot: { x: 0, y: 0 } },
    };
    const place = drawingPlacement({ ...META, metresPerUnit: '1', placement });
    const solution = solvePlacement({ projectEpsg: 32636, metresPerUnit: 1, ...placement });
    const at = place.toProject({ x: 10, y: 0 });
    const expected = solution.toProject({ x: 10, y: 0 });
    expect(at.x).toBeCloseTo(expected.x, 6);
    expect(at.y).toBeCloseTo(expected.y, 6);
    expect(at.x).toBeCloseTo(330_000, 6);
    expect(at.y).toBeCloseTo(3_340_010, 6);
    expect(place.rotationDeg).toBeCloseTo(90);
  });

  it('keeps what is drawn, in metres to the centimetre, and drops layers that are off', () => {
    const placed = placeView(view(), drawingPlacement(META));
    expect(placed.entities.map((e) => e.handle)).toEqual(['A1']);
    const [entity] = placed.entities;
    expect(entity?.paths).toEqual([[0, 0, 10, 0, 10, 5]]);
    expect(entity?.texts).toEqual([{ x: 1, y: 2, height: 0.5, rotation: 30, text: 'مبنى 1' }]);
    // Grips are not drawn on the phone: not kept.
    expect(entity?.vertices).toBeUndefined();
    expect(placed.extents).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 5 });
  });

  it('refuses a unit factor that is not positive', () => {
    expect(() => drawingPlacement({ ...META, metresPerUnit: '0' })).toThrow(RangeError);
  });
});

const VP: Viewport = {
  centerX: 5,
  centerY: 2.5,
  metresPerPixel: 0.05,
  widthPx: 400,
  heightPx: 600,
};

describe('one frame of the drawing under the features', () => {
  const scene = buildScene(placeView(view(), drawingPlacement(META)));

  it('draws the shapes and texts on screen, in their colours', () => {
    const { frame, at } = buildPlacedFrame(scene, VP, 'night');
    expect(at).toBe(VP);
    expect(frame.strokes.map((s) => s.color)).toEqual(['#ff0000']);
    expect(frame.texts.map((t) => t.text)).toEqual(['مبنى 1']);
  });

  it('draws white lines black on the day background', () => {
    expect(dayColor('#ffffff')).toBe('#000000');
    expect(dayColor('#ff0000')).toBe('#ff0000');
  });

  it('places the frame window around the screen, and follows a pan with one move', () => {
    const same = frameTransform(VP, VP);
    expect(same.k).toBe(1);
    expect(same.tx).toBeCloseTo((-VP.widthPx * (FRAME_MARGIN - 1)) / 2);
    expect(same.ty).toBeCloseTo((-VP.heightPx * (FRAME_MARGIN - 1)) / 2);
    const panned = frameTransform(VP, { ...VP, centerX: VP.centerX + 1 });
    // One metre east is 20 pixels: the frame moves 20 pixels left.
    expect(panned.tx).toBeCloseTo(same.tx - 20);
    const zoomed = frameTransform(VP, { ...VP, metresPerPixel: VP.metresPerPixel / 2 });
    expect(zoomed.k).toBe(2);
  });

  it('is rebuilt only for a real zoom, a new size, or a pan out of its window', () => {
    expect(frameIsStale(VP, { ...VP, centerX: VP.centerX + 1 })).toBe(false);
    expect(frameIsStale(VP, { ...VP, metresPerPixel: VP.metresPerPixel * 1.1 })).toBe(false);
    expect(frameIsStale(VP, { ...VP, metresPerPixel: VP.metresPerPixel * 2 })).toBe(true);
    expect(frameIsStale(VP, { ...VP, widthPx: 500 })).toBe(true);
    // The window reaches half a screen past each side: 10 m east here.
    expect(frameIsStale(VP, { ...VP, centerX: VP.centerX + 9 })).toBe(false);
    expect(frameIsStale(VP, { ...VP, centerX: VP.centerX + 11 })).toBe(true);
  });
});
