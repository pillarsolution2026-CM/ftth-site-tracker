import { describe, expect, it } from 'vitest';
import {
  alignFactor,
  alignPlacement,
  asVertices,
  buildMaster,
  civilMerge,
  closestOnPolyline,
  fiberCable,
  filletVertices,
  findLength,
  headMode,
  joinPieces,
  labelLength,
  labelPoint,
  labelText,
  masterParam,
  nearestMaster,
  numberText,
  partBulge,
  polylineLength,
  polylinePrimitives,
  replaceLength,
  reverseVertices,
  stripS,
  toLocal,
  toWorld,
} from './lisp-tools';

const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });
const close = (a: readonly number[], b: readonly number[], d = 6) =>
  a.forEach((n, i) => expect(n).toBeCloseTo(b[i] as number, d));

describe('polylines with bulges', () => {
  it('measures a half circle as an arc (TL, vlax-curve)', () => {
    // From (0,0) to (2,0) with bulge 1: a half circle of radius 1.
    expect(polylineLength([v(0, 0, 1), v(2, 0)], false)).toBeCloseTo(Math.PI, 9);
    expect(
      polylineLength(
        asVertices([
          [0, 0],
          [3, 0],
          [3, 4],
        ]),
        true,
      ),
    ).toBeCloseTo(12, 9);
  });

  it('finds the closest point on an arc segment', () => {
    // Bulge -1 from (0,0) to (2,0) runs clockwise over the top: its top is (1,1).
    const near = closestOnPolyline([v(0, 0, -1), v(2, 0)], false, [1, 5]);
    close(near?.point ?? [], [1, 1]);
    expect(near?.frac).toBeCloseTo(0.5, 9);
  });

  it('runs a polyline the other way keeping its arcs', () => {
    const back = reverseVertices([v(0, 0, 1), v(2, 0, 0), v(2, 5)]);
    expect(back).toEqual([v(2, 5, 0), v(2, 0, -1), v(0, 0, 0)]);
  });
});

describe('DDFiber', () => {
  const master = asVertices([
    [0, 0],
    [100, 0],
    [100, 50],
  ]);

  it('turns the master to start at End A and drops its last vertex (inside the last box)', () => {
    const m = buildMaster(master, [101, 52]);
    expect(m?.trunk.map((p) => [p.x, p.y])).toEqual([
      [100, 50],
      [100, 0],
    ]);
    expect(m?.end).toEqual([0, 0]);
  });

  it('keeps both vertices of a two-vertex master', () => {
    const m = buildMaster(
      asVertices([
        [0, 0],
        [10, 0],
      ]),
      [0, 0],
    );
    expect(m?.trunk.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [10, 0],
    ]);
  });

  it('negates the bulges when the master is turned around', () => {
    const m = buildMaster([v(0, 0, 0.5), v(10, 0, 0), v(20, 0)], [20, 0]);
    expect(m?.trunk).toEqual([v(20, 0, 0), v(10, 0, 0)]);
    // Three vertices: the trunk keeps the first segment, turned (bulge -0.5), and ends flat.
    const four = buildMaster([v(0, 0, 0.5), v(10, 0, 0), v(20, 0, 0), v(30, 0)], [30, 0]);
    expect(four?.trunk.map((p) => p.bulge)).toEqual([0, 0, 0]);
    const arcFirst = buildMaster([v(0, 0, 0), v(10, 0, 0.5), v(20, 0, 0), v(30, 0)], [30, 0]);
    expect(arcFirst?.trunk.map((p) => p.bulge)).toEqual([0, -0.5, 0]);
  });

  it('draws End A → along the master → perpendicular → box', () => {
    const m = buildMaster(
      asVertices([
        [0, 0],
        [100, 0],
        [200, 0],
      ]),
      [0, 0],
    );
    if (!m) throw new Error('no master');
    const cable = fiberCable(m, [40, 10]);
    expect(cable?.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [40, 0],
      [40, 10],
    ]);
  });

  it('goes round the corners before the foot', () => {
    const m = buildMaster(
      asVertices([
        [0, 0],
        [100, 0],
        [100, 100],
        [100, 200],
      ]),
      [0, 0],
    );
    if (!m) throw new Error('no master');
    expect(fiberCable(m, [90, 60])?.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [100, 0],
      [100, 60],
      [90, 60],
    ]);
  });

  it('skips the perpendicular point when the foot is a vertex', () => {
    const m = buildMaster(
      asVertices([
        [0, 0],
        [100, 0],
        [100, 100],
      ]),
      [0, 0],
    );
    if (!m) throw new Error('no master');
    expect(fiberCable(m, [120, -20])?.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [100, 0],
      [120, -20],
    ]);
  });

  it('cuts an arc segment with its part bulge', () => {
    // A half circle from (0,0) to (20,0) over the bottom (bulge 1), then on to (30,0).
    const m = buildMaster([v(0, 0, 1), v(20, 0, 0), v(30, 0, 0), v(40, 0)], [0, 0]);
    if (!m) throw new Error('no master');
    // Box below the arc's lowest point (10, -10): half the arc.
    const cable = fiberCable(m, [10, -15]);
    expect(cable?.length).toBe(3);
    expect(cable?.[0]?.bulge).toBeCloseTo(partBulge(1, 0.5), 9);
    close([cable?.[1]?.x ?? 0, cable?.[1]?.y ?? 0], [10, -10]);
  });

  it('connects each box to the nearest master and orders them from End A', () => {
    const right = buildMaster(
      asVertices([
        [0, 0],
        [0, 100],
        [0, 101],
      ]),
      [0, 0],
    );
    const left = buildMaster(
      asVertices([
        [50, 0],
        [50, 100],
        [50, 101],
      ]),
      [0, 0],
    );
    if (!right || !left) throw new Error('no master');
    expect(nearestMaster([right, left], [10, 30])).toBe(0);
    expect(nearestMaster([right, left], [45, 30])).toBe(1);
    expect(masterParam(right, [5, 50])).toBeCloseTo(0.5, 9);
  });

  it('keeps a box entry point in the object frame (rotation, scale, mirror)', () => {
    const frame = { base: [10, 10] as const, rotation: Math.PI / 2, scaleX: 2, scaleY: -1 };
    const local = toLocal(frame, [10, 14]);
    close(toWorld(frame, local), [10, 14]);
    const other = { base: [0, 0] as const, rotation: 0, scaleX: 1, scaleY: 1 };
    close(toWorld(other, local), local);
  });
});

describe('CivilPath', () => {
  it('merges two cables in one trench into one route', () => {
    const r = civilMerge(
      [
        { p: [0, 0], q: [100, 0], bulge: 0 },
        { p: [0, 0.3], q: [60, 0.3], bulge: 0 },
      ],
      1,
    );
    expect(r.lines).toEqual([
      [
        [0, 0],
        [100, 0],
      ],
    ]);
    expect(r.raw).toBeCloseTo(160, 9);
    expect(r.total).toBeCloseTo(100, 9);
  });

  it('keeps separate trenches and joins pieces that touch', () => {
    const r = civilMerge(
      [
        { p: [0, 0], q: [10, 0], bulge: 0 },
        { p: [10, 0], q: [10, 10], bulge: 0 },
        { p: [50, 50], q: [60, 50], bulge: 0 },
      ],
      0.5,
    );
    expect(r.lines.length).toBe(3);
    const joined = joinPieces(
      r.lines.map((l) => asVertices(l)),
      0.25,
    );
    expect(joined.map((j) => j.vertices.length).sort()).toEqual([2, 3]);
  });

  it('keeps identical arcs once (fillets of two cables)', () => {
    const r = civilMerge(
      [
        { p: [0, 0], q: [10, 10], bulge: 0.4 },
        { p: [10, 10], q: [0, 0], bulge: -0.4 },
      ],
      0.1,
    );
    expect(r.arcs.length).toBe(1);
  });

  it('snaps near vertices so slightly-off cables share nodes', () => {
    const r = civilMerge(
      [
        { p: [0, 0], q: [10, 0], bulge: 0 },
        { p: [10.2, 0.1], q: [10.2, 10], bulge: 0 },
      ],
      0.5,
    );
    expect(r.lines.some((l) => l[0][0] === 10 && l[0][1] === 0)).toBe(true);
  });
});

describe('MyFillet (FILLET Polyline)', () => {
  it('fillets every corner of an open polyline with a true arc', () => {
    const done = filletVertices(
      asVertices([
        [0, 0],
        [10, 0],
        [10, 10],
      ]),
      false,
      2,
    );
    expect(done.filleted).toBe(1);
    close(
      done.vertices.flatMap((p) => [p.x, p.y]),
      [0, 0, 8, 0, 10, 2, 10, 10],
    );
    expect(done.vertices.length).toBe(4);
    // A left turn of 90°: bulge tan(90°/4), counter-clockwise.
    expect(done.vertices[1]?.bulge).toBeCloseTo(Math.tan(Math.PI / 8), 9);
  });

  it('fillets all corners of a closed polyline and turns clockwise ones the other way', () => {
    const square = asVertices([
      [0, 0],
      [0, 10],
      [10, 10],
      [10, 0],
    ]);
    const done = filletVertices(square, true, 1);
    expect(done.filleted).toBe(4);
    expect(done.vertices.length).toBe(8);
    expect(done.vertices.every((p, i) => (i % 2 === 0 ? p.bulge < 0 : p.bulge === 0))).toBe(true);
  });

  it('leaves corners whose segments are too short', () => {
    const done = filletVertices(
      asVertices([
        [0, 0],
        [1, 0],
        [1, 10],
      ]),
      false,
      5,
    );
    expect(done).toMatchObject({ filleted: 0, tooShort: 1 });
  });

  it('replaces an earlier fillet with the new radius', () => {
    const first = filletVertices(
      asVertices([
        [0, 0],
        [10, 0],
        [10, 10],
      ]),
      false,
      2,
    );
    const again = filletVertices(first.vertices, false, 4);
    close(
      again.vertices.flatMap((p) => [p.x, p.y]),
      [0, 0, 6, 0, 10, 4, 10, 10],
    );
    expect(again.vertices.length).toBe(4);
  });

  it('does nothing with radius 0', () => {
    expect(
      filletVertices(
        asVertices([
          [0, 0],
          [10, 0],
          [10, 10],
        ]),
        false,
        0,
      ).filleted,
    ).toBe(0);
  });
});

describe('ExplodeM', () => {
  it('turns a polyline into lines and true arcs', () => {
    const parts = polylinePrimitives([v(0, 0, 0), v(10, 0, 1), v(10, 10)], false);
    expect(parts[0]).toEqual({
      kind: 'line',
      points: [
        [0, 0],
        [10, 0],
      ],
    });
    const arc = parts[1];
    expect(arc?.kind).toBe('arc');
    if (arc?.kind === 'arc') {
      close(arc.center, [10, 5]);
      expect(arc.r).toBeCloseTo(5, 9);
      expect(arc.end - arc.start).toBeCloseTo(180, 9);
    }
  });
});

describe('OA', () => {
  it('puts the base point on the curve, offset toward the cursor, turned to face it', () => {
    const at = alignPlacement([5, 0], [5, 10], 2, 0, 0);
    close(at?.at ?? [], [5, 0]);
    expect(at?.angle).toBeCloseTo(0, 9);
    const off = alignPlacement([5, 0], [5, 10], 2, 0.5, Math.PI / 4);
    close(off?.at ?? [], [5, 1]);
    expect(off?.angle).toBeCloseTo(Math.PI / 4, 9);
    expect(alignPlacement([1, 1], [1, 1], 1, 0, 0)).toBeNull();
  });

  it('steps by half the selection height (width when flat, 1 for a point)', () => {
    expect(alignFactor({ minX: 0, minY: 0, maxX: 4, maxY: 6 })).toBe(3);
    expect(alignFactor({ minX: 0, minY: 2, maxX: 4, maxY: 2 })).toBe(2);
    expect(alignFactor({ minX: 1, minY: 1, maxX: 1, maxY: 1 })).toBe(1);
  });
});

describe('LABELMACHINE', () => {
  const line = asVertices([
    [0, 0],
    [100, 0],
  ]);

  it('slides along the polyline from the head, and beyond it for a negative offset', () => {
    close(labelPoint(line, false, 10, 'End'), [90, 0]);
    close(labelPoint(line, false, 10, 'Start'), [10, 0]);
    close(labelPoint(line, false, -5, 'End'), [105, 0]);
    close(labelPoint(line, false, -5, 'Start'), [-5, 0]);
    close(labelPoint(line, false, 500, 'Start'), [100, 0]);
  });

  it('takes the end farther from the head elements', () => {
    expect(headMode([0, 0], [100, 0], [[2, 1]])).toBe('End');
    expect(headMode([0, 0], [100, 0], [[99, 1]])).toBe('Start');
  });

  it('finds the length text and keeps 3.5mm', () => {
    expect(findLength('12x2C 140m')).toEqual([6, 3]);
    expect(findLength('(7/3.5)mm')).toBeNull();
    expect(findLength('0m')).toEqual([0, 1]);
    expect(replaceLength('Way 12.5m (A)', 55)).toBe('Way 55m (A)');
  });

  it('drops decimals, rounds up to 5, then adds', () => {
    expect(labelLength(695.895, 0)).toBe(695);
    expect(labelLength(51, 0)).toBe(55);
    expect(labelLength(55, 0)).toBe(55);
    expect(labelLength(54.2, 10)).toBe(65);
  });

  it('builds Mode 2 labels from the definitions', () => {
    const defs = [
      {
        layer: 'WAY12',
        name: '$x12 Way (7/3.5)mm',
        fibers: [{ count: 12, text: '2C SMOF Cable' }],
      },
      { layer: 'WAY1', name: '$xSingle Way', fibers: [{ count: 1, text: '2C SMOF Cable' }] },
    ];
    const counts = new Map([
      ['WAY12', 2],
      ['WAY1', 1],
    ]);
    expect(labelText(defs, counts)).toBe('2x12 Way (7/3.5)mm\n1xSingle Way\n25*2C SMOF Cables');
    expect(stripS('SMOF Cables')).toBe('SMOF Cable');
  });
});

describe('ADD', () => {
  it('puts the number at every $ or at the end', () => {
    expect(numberText('$', 3)).toBe('3');
    expect(numberText('SP-4-$', 2)).toBe('SP-4-2');
    expect(numberText('A$-$', 7)).toBe('A7-7');
    expect(numberText('BOX-', 9)).toBe('BOX-9');
  });
});
