import { describe, expect, it } from 'vitest';
import type { CadOutlier } from '@ftth/shared';
import { distanceLabel, groupOutliers, pendingOutliers } from './outliers';

const item = (over: Partial<CadOutlier>): CadOutlier => ({
  kind: 'far_base',
  entity: 'insert',
  handle: 'H1',
  layer: 'HANDHOLES NEW',
  blockName: 'New CH or HH',
  x: 6030,
  y: 4529,
  farX: -3059295,
  farY: -4236960,
  distance: 5_233_207,
  ...over,
});

describe('outliers', () => {
  it('groups by kind and block, with the count and the largest distance in metres', () => {
    const groups = groupOutliers(
      [
        item({ handle: '168A3' }),
        item({ handle: '168A4', distance: 5_000_000 }),
        item({
          kind: 'stray',
          entity: 'curve',
          handle: 'S1',
          layer: '0',
          blockName: null,
          distance: 900,
        }),
      ],
      'm',
    );
    expect(groups.map((g) => [g.kind, g.name, g.items.length, g.maxMetres])).toEqual([
      ['far_base', 'New CH or HH', 2, 5_233_207],
      ['stray', '0', 1, 900],
    ]);
    expect(groupOutliers([item({ distance: 2000 })], 'mm')[0]?.maxMetres).toBe(2);
  });

  it('labels short distances in metres and long ones in km', () => {
    expect(distanceLabel(950.4)).toEqual({ value: '950', unit: 'm' });
    expect(distanceLabel(5_233_207)).toEqual({ value: '5,233', unit: 'km' });
  });

  it('asks again about every stray but not about far base points already accepted', () => {
    const items = [
      item({ handle: 'A' }),
      item({ handle: 'B' }),
      item({ kind: 'stray', handle: 'S' }),
    ];
    expect(pendingOutliers(items, new Set(['A', 'S'])).map((i) => i.handle)).toEqual(['B', 'S']);
  });
});
