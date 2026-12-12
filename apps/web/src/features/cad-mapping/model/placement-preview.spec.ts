import type { PlacementDrawing } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { mappingView } from './mapping-fixtures';
import { initialPlacementState, solveState } from './placement-form';
import { extentBounds, placementPreview } from './placement-preview';

const EPSG = 32636;
const drawing: PlacementDrawing = {
  mappingVersion: 1,
  items: [
    {
      handle: 'C1',
      featureType: 'cabinet',
      code: null,
      names: ['22U', '1-7'],
      layer: 'CAB',
      x: 100,
      y: 200,
    },
  ],
  lines: [
    [
      [100, 200],
      [150, 200],
    ],
  ],
  truncated: false,
};

describe('placementPreview', () => {
  it('shows the drawing where the placement puts it, with each point and its error line', () => {
    const point = {
      id: 'P1',
      drawing: { x: 100, y: 200 },
      handle: 'C1',
      label: '1-7',
      lat: 30.984506906326853,
      lon: 32.78324905782938,
      source: 'typed' as const,
      excluded: false,
    };
    const state = { ...initialPlacementState(mappingView()), points: [point] };
    const solved = solveState(state, EPSG, 1);
    if (!solved.ok) throw new Error('expected a solution');
    const preview = placementPreview(drawing, state.points, solved.solution, EPSG);

    const cabinet = preview.points.features.find((f) => f.properties.kind === 'cabinet');
    const [lon, lat] = cabinet?.geometry.coordinates ?? [0, 0];
    // One point is a pure shift: the cabinet sits on the point's Lat/Lon.
    expect(lon).toBeCloseTo(point.lon, 8);
    expect(lat).toBeCloseTo(point.lat, 8);
    expect(preview.lines.features.map((f) => f.properties.kind)).toEqual(['route', 'error']);
    expect(preview.points.features.map((f) => f.properties.kind)).toEqual([
      'cabinet',
      'placed',
      'target',
    ]);
    expect(preview.bounds).not.toBeNull();
    // Centre of the placed drawing in UTM metres: the route is 50 m long, eastwards.
    const placedCabinet = solved.solution.toProject({ x: 100, y: 200 });
    expect(preview.centre?.x).toBeCloseTo(placedCabinet.x + 25, 6);
    expect(preview.centre?.y).toBeCloseTo(placedCabinet.y, 6);
  });

  it('is empty without a drawing or points', () => {
    const state = initialPlacementState(mappingView());
    const solved = solveState(state, EPSG, 1);
    if (!solved.ok) throw new Error('expected a solution');
    const preview = placementPreview(null, [], solved.solution, EPSG);
    expect(preview.bounds).toBeNull();
    expect(preview.centre).toBeNull();
    expect(preview.background.features).toEqual([]);
  });

  it('draws the whole drawing through the same placement, even with no mapping saved', () => {
    const state = initialPlacementState(mappingView());
    const solved = solveState(state, EPSG, 1);
    if (!solved.ok) throw new Error('expected a solution');
    const background: [number, number][][] = [
      [
        [100, 200],
        [300, 400],
      ],
    ];
    const preview = placementPreview(null, [], solved.solution, EPSG, null, background);
    const [line] = preview.background.features;
    expect(line?.properties.kind).toBe('drawing');
    const withRoute = placementPreview(
      { mappingVersion: null, items: [], lines: background, truncated: false },
      [],
      solved.solution,
      EPSG,
    );
    expect(line?.geometry.coordinates).toEqual(withRoute.lines.features[0]?.geometry.coordinates);
    // «وصّلني للرسمة» works on it without extents.
    expect(preview.drawingBounds).not.toBeNull();
    expect(preview.bounds).toEqual(preview.drawingBounds);
  });
});

describe('extentBounds', () => {
  const point = {
    id: 'P1',
    drawing: { x: 100, y: 200 },
    handle: 'C1',
    label: '1-7',
    lat: 30.984506906326853,
    lon: 32.78324905782938,
    source: 'typed' as const,
    excluded: false,
  };
  const solve = () => {
    const state = { ...initialPlacementState(mappingView()), points: [point] };
    const solved = solveState(state, EPSG, 1);
    if (!solved.ok) throw new Error('expected a solution');
    return solved.solution;
  };

  it('puts the extents where the placement puts the drawing, in Lon/Lat', () => {
    const solution = solve();
    const bounds = extentBounds({ minX: 100, minY: 200, maxX: 300, maxY: 400 }, solution, EPSG);
    if (!bounds) throw new Error('expected bounds');
    const [west, south, east, north] = bounds;
    // A pure shift: the lower-left corner sits on the point (within ~1 m of grid convergence).
    expect(west).toBeCloseTo(point.lon, 4);
    expect(south).toBeCloseTo(point.lat, 4);
    expect(east).toBeGreaterThan(west);
    expect(north).toBeGreaterThan(south);
    const preview = placementPreview(null, [point], solution, EPSG, {
      minX: 100,
      minY: 200,
      maxX: 300,
      maxY: 400,
    });
    expect(preview.drawingBounds).toEqual(bounds);
  });

  it('is null without usable extents', () => {
    const solution = solve();
    expect(extentBounds(null, solution, EPSG)).toBeNull();
    expect(extentBounds({ minX: 5, minY: 0, maxX: 1, maxY: 1 }, solution, EPSG)).toBeNull();
    expect(extentBounds({ minX: NaN, minY: 0, maxX: 1, maxY: 1 }, solution, EPSG)).toBeNull();
    expect(placementPreview(null, [], solution, EPSG).drawingBounds).toBeNull();
  });
});
