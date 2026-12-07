import type { ControlPoint } from '@ftth/shared';
import { mappingView, placementDrawing, savedMapping } from './drawings-fixtures';
import {
  addPoints,
  initialPlacement,
  normalizeCode,
  previewShape,
  readNumber,
  solve,
  suggestMatches,
  toPlacement,
  validLatLon,
  withCabinets,
  type PlacementForm,
} from './placement';

const point = (over: Partial<ControlPoint> = {}): Omit<ControlPoint, 'id'> => ({
  drawing: { x: 0, y: 0 },
  handle: null,
  label: null,
  lat: 30.0444,
  lon: 31.2357,
  source: 'typed',
  excluded: false,
  ...over,
});

const empty = (): PlacementForm => initialPlacement(mappingView({ mapping: savedMapping() }));

describe('placement model on the phone (ADR-074 part 5-C2)', () => {
  it('suggests the Red Belt on a first visit only, and keeps a saved placement', () => {
    const detection = {
      suggestedEpsg: null,
      suggestedSourceCrs: 'egypt_red_belt',
    } as unknown as NonNullable<Parameters<typeof mappingView>[0]>['crsDetection'];
    expect(initialPlacement(mappingView({ crsDetection: detection })).sourceCrs).toBe(
      'egypt_red_belt',
    );
    expect(
      initialPlacement(mappingView({ crsDetection: detection, mapping: savedMapping() })).sourceCrs,
    ).toBe('project');
    expect(toPlacement(empty())).toBeNull();
  });

  it('adds points with fresh ids and sends them as the placement', () => {
    const { form, dropped } = addPoints(empty(), [point(), point({ drawing: { x: 100, y: 0 } })]);
    expect(dropped).toBe(0);
    expect(form.points.map((p) => p.id)).toEqual(['P1', 'P2']);
    expect(toPlacement(form)?.points).toHaveLength(2);
    const again = addPoints({ ...form, points: [form.points[1] as ControlPoint] }, [point()]);
    expect(again.form.points.map((p) => p.id)).toEqual(['P2', 'P1']);
  });

  it('solves two points 100 m apart, and refuses one spot used twice', () => {
    const { form } = addPoints(empty(), [
      point(),
      point({ drawing: { x: 100, y: 0 }, lon: 31.2367375 }),
    ]);
    const solved = solve(form, 32636, 1);
    expect(solved.ok).toBe(true);
    if (!solved.ok) return;
    expect(solved.solution.pointsUsed).toBe(2);
    expect(Math.abs(solved.solution.rotationDeg)).toBeLessThan(1);
    const shape = previewShape(placementDrawing(), form.points, solved.solution, 32636);
    expect(shape.routes).toHaveLength(1);
    expect(shape.controls).toHaveLength(2);
    expect(shape.bounds).not.toBeNull();

    const same = addPoints(empty(), [point(), point({ lon: 31.24 })]).form;
    expect(solve(same, 32636, 1)).toEqual({ ok: false, error: 'degenerate' });
  });

  it('reads Arabic digits and commas, and checks lat / lon', () => {
    expect(readNumber('٣٠٫٠٤٤٤')).toBeCloseTo(30.0444);
    expect(readNumber('31,25')).toBe(31.25);
    expect(readNumber('\u200E31.25\u200E')).toBe(31.25);
    expect(readNumber('۳۱.۲۵')).toBe(31.25);
    expect(readNumber('−' + '31.25')).toBe(-31.25);
    expect(readNumber('')).toBeNaN();
    expect(readNumber('3a')).toBeNaN();
    expect(validLatLon(30, 31)).toBe(true);
    expect(validLatLon(91, 31)).toBe(false);
  });

  it('matches placemark names to one item only', () => {
    expect(normalizeCode(' Cab 1-7 ')).toBe('1-7');
    const items = placementDrawing().items;
    expect(
      suggestMatches(
        [
          { id: 'p0', name: 'CAB 1-7', lat: 30, lon: 31 },
          { id: 'p1', name: '22u', lat: 30, lon: 31 },
          { id: 'p2', name: 'nothing', lat: 30, lon: 31 },
        ],
        items,
      ),
    ).toEqual({});
    expect(suggestMatches([{ id: 'p0', name: 'box B2', lat: 30, lon: 31 }], items)).toEqual({
      p0: 'A2',
    });
  });

  it("puts the General's cabinets in place of earlier ones, keeping typed points", () => {
    const start = addPoints(empty(), [point({ label: 'typed' })]).form;
    const cabinet: ControlPoint = {
      ...point({ source: 'general_cabinet' }),
      id: 'G1',
      label: '1-7',
    };
    const first = withCabinets(start, [cabinet]).form;
    expect(first.points.map((p) => p.source).sort()).toEqual(['general_cabinet', 'typed']);
    const second = withCabinets(first, [{ ...cabinet, label: '1-8' }]).form;
    expect(second.points.filter((p) => p.source === 'general_cabinet')).toHaveLength(1);
  });
});
