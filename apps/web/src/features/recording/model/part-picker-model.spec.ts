import { describe, expect, it } from 'vitest';
import type { Polyline } from '@ftth/geo';
import {
  KEY_STEP_M,
  KEY_STEP_SHIFT_M,
  measureOf,
  moveEnd,
  partLengthM,
  partPoints,
  placeAt,
  tapOnRoute,
} from './part-picker-model';

/** An L-shaped way: 100 m east, then 50 m north. */
const LINE: Polyline = [
  { x: 1000, y: 2000 },
  { x: 1100, y: 2000 },
  { x: 1100, y: 2050 },
];

describe('marking the executed part on the picture of the route', () => {
  it('snaps a tap to the route, to the millimetre', () => {
    const result = tapOnRoute(LINE, { x: 1030.0006, y: 2003 }, 5, 'between', {
      first: null,
      last: null,
    });
    expect(result).toEqual({ kind: 'marked', first: [1030.001, 2000], last: null, place: null });
  });

  it('refuses a tap farther than the tolerance', () => {
    expect(
      tapOnRoute(LINE, { x: 1030, y: 2020 }, 5, 'between', { first: null, last: null }),
    ).toEqual({
      kind: 'tooFar',
    });
  });

  it('the first tap is the first point, the second the last one, the third starts again', () => {
    const none = { first: null, last: null };
    const one = tapOnRoute(LINE, { x: 1010, y: 2000 }, 5, 'between', none);
    if (one.kind !== 'marked') throw new Error('first');
    const two = tapOnRoute(LINE, { x: 1060, y: 2000 }, 5, 'between', one);
    expect(two).toEqual({ kind: 'marked', first: [1010, 2000], last: [1060, 2000], place: null });
    if (two.kind !== 'marked') throw new Error('second');
    const three = tapOnRoute(LINE, { x: 1090, y: 2000 }, 5, 'between', two);
    expect(three).toEqual({ kind: 'marked', first: [1090, 2000], last: null, place: null });
  });

  it('refuses the same point twice', () => {
    const ends = { first: [1010, 2000] as [number, number], last: null };
    expect(tapOnRoute(LINE, { x: 1010, y: 2001 }, 5, 'between', ends)).toEqual({
      kind: 'samePoint',
    });
  });

  it('one place: a tap marks it', () => {
    expect(tapOnRoute(LINE, { x: 1100, y: 2030 }, 5, 'point', { first: null, last: null })).toEqual(
      { kind: 'marked', first: null, last: null, place: [1100, 2030] },
    );
  });

  it('moves an end along the route by one metre, ten with Shift, around the corner too', () => {
    expect(moveEnd(LINE, [1010, 2000], KEY_STEP_M, null)).toEqual([1011, 2000]);
    expect(moveEnd(LINE, [1010, 2000], -KEY_STEP_SHIFT_M, null)).toEqual([1000, 2000]);
    expect(moveEnd(LINE, [1095, 2000], KEY_STEP_SHIFT_M, null)).toEqual([1100, 2005]);
  });

  it('keeps the end inside the route and off the other end', () => {
    expect(moveEnd(LINE, [1000, 2000], -KEY_STEP_SHIFT_M, null)).toEqual([1000, 2000]);
    expect(moveEnd(LINE, [1010, 2000], KEY_STEP_M, [1011, 2000])).toBeNull();
  });

  it('measures along the way and gives the length on the drawing as information', () => {
    expect(measureOf(LINE, [1100, 2020])).toBeCloseTo(120, 6);
    expect(placeAt(LINE, 120)).toEqual([1100, 2020]);
    expect(partLengthM(LINE, { kind: 'whole' })).toBeCloseTo(150, 6);
    expect(
      partLengthM(LINE, { kind: 'between', from: [1100, 2020], to: [1050, 2000] }),
    ).toBeCloseTo(70, 6);
    expect(partLengthM(LINE, { kind: 'point', at: [1050, 2000] })).toBeNull();
  });

  it('draws the marked piece, corner included, whichever end was marked first', () => {
    const forward = partPoints(LINE, { kind: 'between', from: [1050, 2000], to: [1100, 2020] });
    const backward = partPoints(LINE, { kind: 'between', from: [1100, 2020], to: [1050, 2000] });
    expect(forward).toEqual([
      [1050, 2000],
      [1100, 2000],
      [1100, 2020],
    ]);
    expect(backward).toEqual(forward);
    expect(partPoints(LINE, { kind: 'point', at: [1050, 2000] })).toEqual([]);
  });
});
