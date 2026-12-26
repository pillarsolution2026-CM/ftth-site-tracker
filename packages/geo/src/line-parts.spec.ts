import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  coversSpan,
  locateOnLine,
  missingSpans,
  pointAtMeasure,
  spanBetween,
  spansLength,
  subLine,
  unionSpans,
  type LineSpan,
} from './line-parts.js';
import { polylineLength, type Point } from './index.js';

const bent: Point[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 50 },
];

describe('parts of a route', () => {
  it('places a tapped point on the line', () => {
    expect(locateOnLine(bent, { x: 40, y: 3 })).toEqual({
      atM: 40,
      point: { x: 40, y: 0 },
      distance: 3,
    });
    expect(locateOnLine(bent, { x: 103, y: 20 }).atM).toBe(120);
  });

  it('gives the part between two points whichever was tapped first', () => {
    const a = { x: 30, y: 0 };
    const b = { x: 100, y: 10 };
    expect(spanBetween(bent, a, b)).toEqual({ fromM: 30, toM: 110, offM: 0 });
    expect(spanBetween(bent, b, a)).toEqual({ fromM: 30, toM: 110, offM: 0 });
    expect(spanBetween(bent, { x: 30, y: 4 }, b).offM).toBe(4);
  });

  it('cuts the piece with the corners inside it', () => {
    expect(subLine(bent, { fromM: 30, toM: 110 })).toEqual([
      { x: 30, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 10 },
    ]);
    expect(subLine(bent, { fromM: 30, toM: 30 })).toBeNull();
    expect(subLine(bent, { fromM: -5, toM: 500 })).toEqual(bent);
  });

  it('says where a measure is and which way the line goes there', () => {
    expect(pointAtMeasure(bent, 120)).toEqual({ point: { x: 100, y: 20 }, angle: Math.PI / 2 });
    expect(pointAtMeasure(bent, 999).point).toEqual({ x: 100, y: 50 });
  });

  it('adds parts up once and names what is left', () => {
    const done = [
      { fromM: 0, toM: 40 },
      { fromM: 30, toM: 60 },
      { fromM: 90, toM: 150 },
    ];
    expect(unionSpans(done)).toEqual([
      { fromM: 0, toM: 60 },
      { fromM: 90, toM: 150 },
    ]);
    expect(missingSpans({ fromM: 0, toM: 150 }, done, 2)).toEqual([{ fromM: 60, toM: 90 }]);
    expect(missingSpans({ fromM: 0, toM: 150 }, done, 30)).toEqual([]);
    expect(missingSpans({ fromM: 100, toM: 170 }, done, 2)).toEqual([{ fromM: 150, toM: 170 }]);
    expect(missingSpans({ fromM: 0, toM: 50 }, [], 2)).toEqual([{ fromM: 0, toM: 50 }]);
  });

  it('covers a very short piece only with work that comes near it', () => {
    expect(coversSpan({ fromM: 0, toM: 1 }, [{ fromM: 0, toM: 50 }], 2)).toBe(true);
    expect(coversSpan({ fromM: 0, toM: 1 }, [{ fromM: 300, toM: 350 }], 2)).toBe(false);
    expect(coversSpan({ fromM: 0, toM: 1 }, [], 2)).toBe(false);
    expect(coversSpan({ fromM: 5, toM: 5 }, [], 2)).toBe(true);
  });

  const metre = fc.double({ min: 0, max: 150, noNaN: true });
  const span: fc.Arbitrary<LineSpan> = fc
    .tuple(metre, metre)
    .map(([a, b]) => ({ fromM: Math.min(a, b), toM: Math.max(a, b) }));

  it('union: ordered, apart, and no longer than the parts together (property)', () => {
    fc.assert(
      fc.property(fc.array(span, { maxLength: 12 }), (spans) => {
        const joined = unionSpans(spans);
        for (let i = 1; i < joined.length; i += 1) {
          expect((joined[i] as LineSpan).fromM).toBeGreaterThan((joined[i - 1] as LineSpan).toM);
        }
        const sum = spans.reduce((s, x) => s + (x.toM - x.fromM), 0);
        expect(spansLength(spans)).toBeLessThanOrEqual(sum + 1e-9);
        for (const x of spans) expect(coversSpan(x, joined, 0)).toBe(true);
      }),
    );
  });

  it('done + missing = the whole route (property)', () => {
    fc.assert(
      fc.property(fc.array(span, { maxLength: 8 }), (spans) => {
        const needed = { fromM: 0, toM: polylineLength(bent) };
        const left = missingSpans(needed, spans, 0);
        expect(spansLength([...spans, ...left])).toBeCloseTo(150, 6);
      }),
    );
  });
});
