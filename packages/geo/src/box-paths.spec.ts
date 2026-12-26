import { describe, expect, it } from 'vitest';
import { networkPaths, type PathPoint, type PathRoute, type PathsInput } from './box-paths.js';
import type { Point } from './point.js';

const p = (x: number, y: number): Point => ({ x, y });
const route = (id: string, points: Point[], start?: PathRoute['start']): PathRoute => ({
  id,
  line: points,
  start,
});
const box = (id: string, x: number, y: number): PathPoint => ({ id, at: p(x, y) });

/**
 * One cabinet; bundle A runs 200 m from it; bundle B leaves A at 60 m and is drawn from its far end
 * back; box 1 on B, box 2 on A, box 3 shares box 2's single, box 4 straight from the cabinet.
 */
const scene: PathsInput = {
  cabinets: [
    {
      id: 'cab',
      at: p(-3, 0),
      area: [p(-6, -3), p(0, -3), p(0, 3), p(-6, 3)],
    },
  ],
  bundles: [
    route('A', [p(0, 0), p(200, 0)]),
    route('B', [p(60, 100), p(60, 0)]),
    route('far', [p(900, 900), p(950, 900)]),
  ],
  singles: [
    route('s1', [p(60, 80), p(90, 80)], 'mark'),
    route('s2', [p(150, 40), p(150, 0)], 'bundle_end'),
    route('s3', [p(150, 25), p(180, 25)], 'single'),
    route('s4', [p(10, 0), p(10, 30)], 'cabinet'),
    route('s5', [p(500, 500), p(520, 500)], null),
  ],
  ends: [
    box('b1', 91.5, 80),
    box('b2', 150, 41.5),
    box('b3', 181.5, 25),
    box('b4', 10, 31.5),
    box('b5', 521.5, 500),
    box('b6', 700, 700),
  ],
};

describe('the ways from a cabinet to its boxes', () => {
  const net = networkPaths(scene);
  const path = (id: string) => net.paths.get(id);

  it('starts a bundle at the cabinet or where it leaves another bundle', () => {
    expect(net.bundles.get('A')).toEqual({
      id: 'A',
      cabinetId: 'cab',
      reversed: false,
      parent: null,
      ownM: 200,
      sharedM: 0,
    });
    expect(net.bundles.get('B')).toEqual({
      id: 'B',
      cabinetId: 'cab',
      reversed: true,
      parent: { id: 'A', atM: 60 },
      ownM: 100,
      sharedM: 60,
    });
    expect(net.bundles.has('far')).toBe(false);
  });

  it('counts the shared part in the length and keeps it on the bundle that draws it', () => {
    expect(path('b1')).toMatchObject({
      cabinetId: 'cab',
      singleId: 's1',
      bundle: { id: 'B', atM: 80 },
      bundlePiece: { routeId: 'B', fromM: 20, toM: 100 },
      sharedBundles: [{ routeId: 'A', fromM: 0, toM: 60 }],
      connector: true,
      unclear: null,
      lengthM: 30 + 80 + 60,
    });
  });

  it('goes back along the single a box shares its way with', () => {
    expect(path('b3')).toMatchObject({
      singleId: 's3',
      sharedSingles: [{ routeId: 's2', fromM: 15, toM: 40 }],
      bundle: { id: 'A', atM: 150 },
      connector: true,
      lengthM: 30 + 25 + 150,
    });
  });

  it('a single straight from the cabinet has no connector', () => {
    expect(path('b4')).toMatchObject({
      cabinetId: 'cab',
      bundle: null,
      connector: false,
      unclear: null,
      lengthM: 30,
    });
  });

  it('never guesses a way the drawing does not show', () => {
    expect(path('b5')).toMatchObject({ singleId: 's5', unclear: 'no_start', lengthM: null });
    expect(path('b6')).toMatchObject({ singleId: null, unclear: 'no_single' });
  });

  it('reads the same way whatever the order of the drawing', () => {
    const turned = networkPaths({
      cabinets: scene.cabinets,
      bundles: [...scene.bundles].reverse(),
      singles: [...scene.singles].reverse(),
      ends: [...scene.ends].reverse(),
    });
    for (const end of scene.ends) expect(turned.paths.get(end.id)).toEqual(path(end.id));
  });

  it('without marks, what the single touches says where it starts', () => {
    const unmarked = networkPaths({
      ...scene,
      singles: scene.singles.map(({ id, line }) => ({ id, line })),
    });
    expect(unmarked.paths.get('b1')).toMatchObject({ bundle: { id: 'B', atM: 80 } });
    expect(unmarked.paths.get('b3')).toMatchObject({ sharedSingles: [{ routeId: 's2' }] });
    // On a bundle and with no mark read: a connector, as before ADR-097.
    expect(unmarked.paths.get('b4')).toMatchObject({ bundle: { id: 'A', atM: 10 } });
  });

  it('two singles that start on each other have no way back', () => {
    const loop = networkPaths({
      cabinets: scene.cabinets,
      bundles: [],
      singles: [
        route('x', [p(300, 0), p(300, 20)], 'single'),
        route('y', [p(300, 0), p(320, 0)], 'single'),
      ],
      ends: [box('bx', 300, 21), box('by', 321, 0)],
    });
    expect(loop.paths.get('bx')).toMatchObject({ unclear: 'no_start' });
    expect(loop.paths.get('by')).toMatchObject({ unclear: 'no_start' });
  });
});
