import { describe, expect, it } from 'vitest';
import { compareCodes, compareElements, RouteEndsSchema } from './element-name.js';

describe('element names (ADR-091)', () => {
  it('orders codes with their numbers as numbers (user test item 35)', () => {
    const codes = ['1-4/10', '1-4/2', '1-4/1', '1-10', '1-4', null, '1-4/3'];
    expect([...codes].sort(compareCodes)).toEqual([
      '1-4',
      '1-4/1',
      '1-4/2',
      '1-4/3',
      '1-4/10',
      '1-10',
      null,
    ]);
  });

  it('reads leading zeros and long numbers as numbers', () => {
    expect(compareCodes('B-007', 'B-7')).not.toBe(0);
    expect(compareCodes('B-007', 'B-8')).toBeLessThan(0);
    expect(compareCodes('C-99999999999999999998', 'C-99999999999999999999')).toBeLessThan(0);
    expect(compareCodes('C-100000000000000000000', 'C-99999999999999999999')).toBeGreaterThan(0);
  });

  it('keeps the type groups and orders routes by their ends', () => {
    const route = (fromCode: string | null, toCode: string | null) => ({
      type: 'route',
      code: null,
      routeEnds: { fromCode, toCode },
    });
    const list = [
      route('1-4', '1-4/10'),
      { type: 'box', code: '1-4/10' },
      route(null, '1-4/1'),
      route('1-4', '1-4/2'),
      { type: 'box', code: '1-4/2' },
    ];
    expect([...list].sort(compareElements)).toEqual([
      { type: 'box', code: '1-4/2' },
      { type: 'box', code: '1-4/10' },
      route('1-4', '1-4/2'),
      route('1-4', '1-4/10'),
      route(null, '1-4/1'),
    ]);
  });

  it('accepts a route with an end that has no element', () => {
    expect(RouteEndsSchema.parse({ fromCode: '1-4', toCode: null })).toEqual({
      fromCode: '1-4',
      toCode: null,
    });
  });
});
