import { describe, expect, it } from 'vitest';
import {
  certificateNumberProblems,
  numberElements,
  withNumberTyped,
  type ElementToNumber,
} from './certificate-numbers.js';

const SITE = '00000000-0000-4000-8000-0000000000aa';
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const box = (n: number, code: string | null, more: Partial<ElementToNumber> = {}) => ({
  featureId: id(n),
  siteId: SITE,
  cabinetName: '1-4',
  kind: 'box' as const,
  planCode: code,
  code,
  issued: false,
  ...more,
});
const codes = (rows: readonly { featureId: string; code: string }[]) =>
  Object.fromEntries(rows.map((row) => [Number(row.featureId.slice(-12)), row.code]));

describe('certificate numbers (ADR-097)', () => {
  it('keeps the As-Plan numbers when nothing changed', () => {
    const rows = numberElements([box(2, '1-4/2'), box(1, '1-4/1'), box(10, '1-4/10')]);
    // Three boxes are 1, 2, 3 whatever the plan wrote, in its order: 10 comes after 2.
    expect(rows.map((row) => row.code)).toEqual(['1-4/1', '1-4/2', '1-4/3']);
    expect(rows.map((row) => row.planCode)).toEqual(['1-4/1', '1-4/2', '1-4/10']);
  });

  it('closes the gap of a cancelled box or of a رينج, which has its own numbers', () => {
    // Box 2 became a رينج; box 4 was cancelled and is not in the list.
    const rows = numberElements([
      box(1, '1-4/1'),
      box(2, '1-4/2', { kind: 'ring' }),
      box(3, '1-4/3'),
      box(5, '1-4/5'),
      box(9, 'R1', { kind: 'ring' }),
    ]);
    expect(codes(rows)).toEqual({ 1: '1-4/1', 3: '1-4/2', 5: '1-4/3', 9: 'R1', 2: 'R2' });
    expect(certificateNumberProblems(rows)).toEqual([]);
  });

  it('goes on from the numbers an earlier certificate gave', () => {
    const rows = numberElements([
      box(1, '1-4/2', { issued: true, planCode: '1-4/1' }),
      box(2, '1-4/1', { issued: true, planCode: '1-4/2' }),
      // Added since, with a small number of its own: it does not push the issued ones.
      box(3, '1-4/1', { planCode: null }),
      box(4, null),
    ]);
    expect(codes(rows)).toEqual({ 2: '1-4/1', 1: '1-4/2', 3: '1-4/3', 4: '1-4/4' });
  });

  it('numbers each cabinet of each site by itself', () => {
    const rows = numberElements([
      box(1, '1-4/1'),
      box(2, '1-5/1', { cabinetName: '1-5' }),
      box(3, '1-4/1', { siteId: id(99) }),
    ]);
    expect(rows.map((row) => row.number)).toEqual([1, 1, 1]);
  });

  it('gives a number written by hand and fills the rest around it', () => {
    const boxes = [box(1, '1-4/1'), box(2, '1-4/2'), box(3, '1-4/3')];
    const rows = numberElements(boxes, [{ featureId: id(3), number: 1 }]);
    expect(codes(rows)).toEqual({ 3: '1-4/1', 1: '1-4/2', 2: '1-4/3' });
    expect(rows.find((row) => row.featureId === id(3))?.proposed).toBe(3);
    expect(certificateNumberProblems(rows)).toEqual([]);
  });

  it('tells a number used twice and one beyond the sequence', () => {
    const boxes = [box(1, '1-4/1'), box(2, '1-4/2'), box(3, '1-4/3')];
    const twice = numberElements(boxes, [
      { featureId: id(1), number: 2 },
      { featureId: id(2), number: 2 },
    ]);
    expect(certificateNumberProblems(twice)).toEqual([
      { featureId: id(1), problem: 'DUPLICATE' },
      { featureId: id(2), problem: 'DUPLICATE' },
    ]);
    const beyond = numberElements(boxes, [{ featureId: id(1), number: 7 }]);
    expect(certificateNumberProblems(beyond)).toEqual([
      { featureId: id(1), problem: 'OUT_OF_SEQUENCE' },
    ]);
  });

  it('swaps two boxes in one step on the screen', () => {
    const rows = numberElements([box(1, '1-4/1'), box(2, '1-4/2'), box(3, '1-4/3')]);
    const swapped = withNumberTyped(rows, id(1), 3);
    expect(codes(swapped)).toEqual({ 1: '1-4/3', 2: '1-4/2', 3: '1-4/1' });
    expect(certificateNumberProblems(swapped)).toEqual([]);
    expect(certificateNumberProblems(withNumberTyped(rows, id(1), 9))).toEqual([
      { featureId: id(1), problem: 'OUT_OF_SEQUENCE' },
    ]);
  });
});
