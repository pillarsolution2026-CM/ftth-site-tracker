import { numbersResponse, BOX_A, BOX_B, RING_A } from './test-fixtures';
import {
  groupNumberRows,
  numberEdits,
  parseNumber,
  problemsByFeature,
  proposedBaseline,
  resetToProposed,
  typeNumber,
} from './numbers';

describe('numbers (ADR-097)', () => {
  const { rows } = numbersResponse();

  it('reads a whole number from 1 to 9999, Arabic digits too', () => {
    expect(parseNumber(' 12 ')).toBe(12);
    expect(parseNumber('٣')).toBe(3);
    expect(parseNumber('0')).toBeNull();
    expect(parseNumber('10000')).toBeNull();
    expect(parseNumber('1.5')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });

  it('groups by site and cabinet in the order sent', () => {
    const groups = groupNumberRows(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.rows.map((row) => row.featureId)).toEqual([BOX_A, BOX_B, RING_A]);
  });

  it('swaps two boxes when a number another holds is typed, and tells which', () => {
    const { rows: next, swappedWith } = typeNumber(rows, BOX_A, 2);
    expect(next.find((row) => row.featureId === BOX_A)?.code).toBe('1-4/2');
    expect(next.find((row) => row.featureId === BOX_B)?.code).toBe('1-4/1');
    expect(swappedWith?.featureId).toBe(BOX_B);
    expect(problemsByFeature(next).size).toBe(0);
  });

  it('keeps boxes and رينج as separate sequences: a box 1 and a رينج R1 do not swap', () => {
    const { rows: next, swappedWith } = typeNumber(rows, RING_A, 1);
    expect(swappedWith).toBeNull();
    expect(next).toEqual(rows);
  });

  it('keeps a number outside 1…n as typed and says so', () => {
    const { rows: next, swappedWith } = typeNumber(rows, BOX_A, 7);
    expect(swappedWith).toBeNull();
    expect(problemsByFeature(next).get(BOX_A)).toBe('OUT_OF_SEQUENCE');
  });

  it('goes back to the proposed order, and sends only what differs from its baseline', () => {
    const { rows: swapped } = typeNumber(rows, BOX_A, 2);
    expect(numberEdits(swapped, proposedBaseline)).toEqual([
      { featureId: BOX_A, number: 2 },
      { featureId: BOX_B, number: 1 },
    ]);
    expect(numberEdits(resetToProposed(swapped), proposedBaseline)).toEqual([]);
    // A revision measures from the frozen numbers instead: box A was frozen as 2, box B as 2 too.
    const frozen = new Map([
      [BOX_A, 2],
      [BOX_B, 2],
      [RING_A, 1],
    ]);
    expect(numberEdits(swapped, (row) => frozen.get(row.featureId) ?? row.number)).toEqual([
      { featureId: BOX_B, number: 1 },
    ]);
  });
});
