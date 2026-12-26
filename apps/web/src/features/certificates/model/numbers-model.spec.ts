import { describe, expect, it } from 'vitest';
import { withNumberTyped } from '@ftth/shared';
import { CERT_FEATURE, CERT_FEATURE_2, CERT_FEATURE_3, numberRow } from '@/test-utils/certificates';
import {
  groupNumberRows,
  numberEdits,
  parseNumber,
  problemsByFeature,
  proposedBaseline,
  resetToProposed,
  swappedWith,
} from './numbers-model';

const rows = () => [
  numberRow(),
  numberRow({ featureId: CERT_FEATURE_2, planCode: 'B-2', number: 2, code: '1-4/2', proposed: 2 }),
  numberRow({
    featureId: CERT_FEATURE_3,
    kind: 'ring',
    planCode: null,
    number: 1,
    code: 'R1',
    proposed: 1,
  }),
];

describe('parseNumber', () => {
  it('takes a whole number 1 to 9999 only', () => {
    expect(parseNumber('3')).toBe(3);
    expect(parseNumber(' 9999 ')).toBe(9999);
    for (const bad of ['', '0', '10000', '1.5', '-1', 'a', '١'])
      expect(parseNumber(bad)).toBeNull();
  });
});

describe('numbers model', () => {
  it('groups by site and cabinet in the order given', () => {
    const other = numberRow({ featureId: 'x', cabinetName: '1-5' });
    const groups = groupNumberRows([...rows(), other]);
    expect(groups.map((g) => [g.cabinetName, g.rows.length])).toEqual([
      ['1-4', 3],
      ['1-5', 1],
    ]);
  });

  it('swaps with the holder inside one sequence and finds the partner', () => {
    const before = rows();
    const after = withNumberTyped(before, CERT_FEATURE, 2);
    expect(after.map((r) => r.number)).toEqual([2, 1, 1]);
    expect(swappedWith(before, after, CERT_FEATURE)?.featureId).toBe(CERT_FEATURE_2);
  });

  it('never swaps a box with a ring: the sequences are separate', () => {
    const before = rows();
    const after = withNumberTyped(before, CERT_FEATURE_3, 2);
    expect(swappedWith(before, after, CERT_FEATURE_3)).toBeNull();
    expect(after.find((r) => r.featureId === CERT_FEATURE_2)?.number).toBe(2);
  });

  it('sends only what differs from the baseline', () => {
    const after = withNumberTyped(rows(), CERT_FEATURE, 2);
    expect(numberEdits(after, proposedBaseline)).toEqual([
      { featureId: CERT_FEATURE, number: 2 },
      { featureId: CERT_FEATURE_2, number: 1 },
    ]);
    expect(numberEdits(rows(), proposedBaseline)).toEqual([]);
  });

  it('goes back to the proposed order with the code rewritten', () => {
    const edited = withNumberTyped(rows(), CERT_FEATURE, 2);
    expect(resetToProposed(edited)).toEqual(rows());
  });

  it('names the duplicate and the gap', () => {
    const wrong = [
      numberRow({ number: 2, code: '1-4/2' }),
      numberRow({ featureId: CERT_FEATURE_2, number: 2, code: '1-4/2' }),
    ];
    expect(problemsByFeature(wrong).get(CERT_FEATURE)).toBe('DUPLICATE');
    const gap = [numberRow({ number: 5, code: '1-4/5' })];
    expect(problemsByFeature(gap).get(CERT_FEATURE)).toBe('OUT_OF_SEQUENCE');
  });
});
