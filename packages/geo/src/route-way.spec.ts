import { describe, expect, it } from 'vitest';
import { networkPaths, type PathsInput } from './box-paths.js';
import { routeWay, spanOnWay, spansOnRoutes } from './route-way.js';
import type { Point, Polyline } from './point.js';

const p = (x: number, y: number): Point => ({ x, y });
const lines: Record<string, Polyline> = {
  A: [p(200, 0), p(0, 0)],
  B: [p(60, 0), p(60, 100)],
  s1: [p(60, 80), p(90, 80)],
  s2: [p(75, 80), p(75, 60)],
  free: [p(500, 0), p(600, 0)],
};
const lineOf = (id: string): Polyline => lines[id] as Polyline;
const scene: PathsInput = {
  cabinets: [{ id: 'cab', at: p(-2, 0) }],
  bundles: ['A', 'B'].map((id) => ({ id, line: lineOf(id) })),
  singles: [
    { id: 's1', line: lineOf('s1'), start: 'mark' },
    { id: 's2', line: lineOf('s2'), start: 'single' },
  ],
  ends: [
    { id: 'b1', at: p(91, 80) },
    { id: 'b2', at: p(75, 59) },
  ],
};
const net = networkPaths(scene);

describe('the way of a route from the cabinet', () => {
  it('a bundle: the shared stretch on the other bundle, then its own line', () => {
    const way = routeWay('B', net, lineOf);
    expect(way.line).toEqual([p(0, 0), p(60, 0), p(60, 100)]);
    expect(way.ownFromM).toBe(60);
    expect(way.lengthM).toBe(160);
    // «المسار كله» of B: the shared stretch of A (drawn towards the cabinet) and all of B.
    expect(spansOnRoutes(way, { fromM: 0, toM: way.lengthM })).toEqual([
      { routeId: 'A', span: { fromM: 140, toM: 200 } },
      { routeId: 'B', span: { fromM: 0, toM: 100 } },
    ]);
    expect(spansOnRoutes(way, spanOnWay(way, p(20, 0), p(60, 30)))).toEqual([
      { routeId: 'A', span: { fromM: 140, toM: 180 } },
      { routeId: 'B', span: { fromM: 0, toM: 30 } },
    ]);
  });

  it('a single that shares another single', () => {
    const way = routeWay('s2', net, lineOf);
    expect(way.ownFromM).toBe(15);
    expect(spansOnRoutes(way, { fromM: 0, toM: way.lengthM })).toEqual([
      { routeId: 's1', span: { fromM: 0, toM: 15 } },
      { routeId: 's2', span: { fromM: 0, toM: 20 } },
    ]);
  });

  it('any other route is its own line', () => {
    const way = routeWay('free', net, lineOf);
    expect(way).toMatchObject({ ownFromM: 0, lengthM: 100, line: lines.free });
    expect(spansOnRoutes(way, { fromM: 40, toM: 10 })).toEqual([
      { routeId: 'free', span: { fromM: 10, toM: 40 } },
    ]);
  });

  it('a single place lies on one piece only', () => {
    const way = routeWay('B', net, lineOf);
    expect(spansOnRoutes(way, { fromM: 60, toM: 60 })).toEqual([
      { routeId: 'A', span: { fromM: 140, toM: 140 } },
    ]);
  });
});
