import { describe, expect, it } from 'vitest';
import { parseCoordinate, parseCoordinatePair, parseTypedNumber } from './lat-lon';

describe('parseCoordinate', () => {
  it.each([
    ['30.9845', 30.9845],
    ['-12.5', -12.5],
    ['30,5', 30.5],
    ['.5', 0.5],
    ['-.5', -0.5],
    ['٣٠٫٥', 30.5],
    [`30°59'4.22"N`, 30 + 59 / 60 + 4.22 / 3600],
    [`32°46'59.70"E`, 32 + 46 / 60 + 59.7 / 3600],
    [`30° 59' 4.22" S`, -(30 + 59 / 60 + 4.22 / 3600)],
    ['30 59 4.22 W', -(30 + 59 / 60 + 4.22 / 3600)],
    [`N 30° 30'`, 30.5],
    ['30°59′4.22″N', 30 + 59 / 60 + 4.22 / 3600],
  ])('reads %s', (text, value) => {
    expect(parseCoordinate(text)).toBeCloseTo(value, 9);
  });

  it.each(['', 'abc', `30°75'N`, '1 2 3 4', 'N 30 E'])('refuses %s', (text) => {
    expect(parseCoordinate(text)).toBeNaN();
  });
});

describe('parseTypedNumber', () => {
  it.each([
    ['.35', 0.35],
    ['-.5', -0.5],
    ['٣٫٥', 3.5],
    ['12,5', 12.5],
    [' 7 ', 7],
  ])('reads %s', (text, value) => {
    expect(parseTypedNumber(text)).toBe(value);
  });

  it.each(['', ' ', '.', 'abc'])('refuses %j', (text) => {
    expect(parseTypedNumber(text)).toBeNaN();
  });
});

describe('parseCoordinatePair', () => {
  it('splits a Google Earth pair', () => {
    const pair = parseCoordinatePair(`30°59'4.22"N, 32°46'59.70"E`);
    expect(pair?.lat).toBeCloseTo(30.98450556, 7);
    expect(pair?.lon).toBeCloseTo(32.78325, 7);
  });

  it('splits decimal pairs', () => {
    expect(parseCoordinatePair('30.98, 32.78')).toEqual({ lat: 30.98, lon: 32.78 });
    expect(parseCoordinatePair('30.98,32.78')).toEqual({ lat: 30.98, lon: 32.78 });
  });

  it('leaves one coordinate alone', () => {
    expect(parseCoordinatePair('30,98')).toBeNull();
    expect(parseCoordinatePair(`30°59'4.22"N`)).toBeNull();
  });
});
