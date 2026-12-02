import { describe, expect, it } from 'vitest';
import {
  evaluateFormula,
  shiftFormulaRows,
  rowPlan,
  type CellResolver,
} from './invoice-formula.js';

const resolver = (reads: { count: number }): CellResolver => ({
  cell: () => {
    reads.count += 1;
    return { kind: 'number', value: '1' };
  },
});

describe('evaluateFormula: bounded work (ADR-069)', () => {
  it('keeps normal formulas working', () => {
    const reads = { count: 0 };
    expect(evaluateFormula('SUM(A1:A10)+ROUND(1.2345,2)', resolver(reads))).toBe('11.23');
    expect(reads.count).toBe(10);
  });

  it('gives no value for a range over the area bound, without reading it', () => {
    const reads = { count: 0 };
    expect(evaluateFormula('SUM(A1:XFD1048576)', resolver(reads))).toBeNull();
    expect(evaluateFormula('SUM(A1:Z500)', resolver(reads))).toBeNull();
    expect(reads.count).toBe(0);
  });

  it('stops at the total step budget', () => {
    const reads = { count: 0 };
    const many = Array.from({ length: 200 }, () => 'SUM(A1:A4000)').join('+');
    const started = performance.now();
    expect(evaluateFormula(many, resolver(reads))).toBeNull();
    expect(performance.now() - started).toBeLessThan(3_000);
    expect(reads.count).toBeLessThan(40_000);
  });

  it('refuses ROUND with too many places and numbers with too many digits', () => {
    const reads = { count: 0 };
    expect(evaluateFormula('ROUND(1.5,1000000)', resolver(reads))).toBeNull();
    expect(evaluateFormula(`${'9'.repeat(5_000)}+1`, resolver(reads))).toBeNull();
    expect(
      evaluateFormula(`${'('.repeat(50_000)}1${')'.repeat(50_000)}`, resolver(reads)),
    ).toBeNull();
  });

  it('does not scan a formula longer than Excel allows', () => {
    const started = performance.now();
    const long = `A1${'[['.repeat(200_000)}`;
    expect(evaluateFormula(long, resolver({ count: 0 }))).toBeNull();
    expect(shiftFormulaRows(long, rowPlan([]), 'S', 'S')).toBe(long);
    expect(performance.now() - started).toBeLessThan(3_000);
  });
});
