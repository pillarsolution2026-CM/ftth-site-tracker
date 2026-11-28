import { describe, expect, it } from 'vitest';
import {
  addExact,
  clampAtZero,
  compareExact,
  maxExact,
  minExact,
  multiplyExact,
  percentage,
  percentOfExact,
  roundForDisplay,
  subtractExact,
} from './exact-decimal.js';

describe('exact decimals (ADR-063: no rounding in the calculation)', () => {
  it('multiplies keeping every digit, like the client invoice 55 line 1-6', () => {
    // E9 = 5.565 + 10.238 m3, F9 = 1524.84 → G9 = 24097.04652 (Excel shows 24,097.05)
    expect(addExact('5.565', '10.238')).toBe('15.803');
    expect(multiplyExact('15.803', '1524.84')).toBe('24097.04652');
    expect(multiplyExact('4', '2846.368')).toBe('11385.472');
  });

  it('adds, subtracts and compares exactly', () => {
    expect(addExact('218352.45552', '102536.88264')).toBe('320889.33816');
    expect(addExact()).toBe('0');
    expect(addExact('0.1', '0.2')).toBe('0.3');
    expect(subtractExact('10', '12.5')).toBe('-2.5');
    expect(subtractExact('3.10', '3.1')).toBe('0');
    expect(compareExact('2.50', '2.5')).toBe(0);
    expect(compareExact('-1', '0')).toBe(-1);
    expect(compareExact('100', '99.9999')).toBe(1);
    expect(minExact('3', '2.75')).toBe('2.75');
    expect(maxExact('3', '2.75')).toBe('3');
    expect(clampAtZero('-4')).toBe('0');
    expect(clampAtZero('4.5')).toBe('4.5');
  });

  it('takes a percentage exactly (علاوة 15 %, VAT 14 % of invoice 55)', () => {
    expect(percentOfExact('320889.33816', '15')).toBe('48133.400724');
    expect(addExact('320889.33816', '48133.400724')).toBe('369022.738884');
    // Excel's float shows 51663.183443760005; the exact value is 51663.18344376
    expect(percentOfExact('369022.738884', '14')).toBe('51663.18344376');
    expect(addExact('369022.738884', '51663.18344376')).toBe('420685.92232776');
    expect(percentOfExact('200', '12.5')).toBe('25');
  });

  it('rounds half away from zero only for display, padded to the places', () => {
    expect(roundForDisplay('24097.04652', 2)).toBe('24097.05');
    expect(roundForDisplay('420685.92232776', 3)).toBe('420685.922');
    expect(roundForDisplay('11385.472', 2)).toBe('11385.47');
    expect(roundForDisplay('0.125', 2)).toBe('0.13');
    expect(roundForDisplay('-0.125', 2)).toBe('-0.13');
    expect(roundForDisplay('-0.001', 2)).toBe('0.00');
    expect(roundForDisplay('600', 3)).toBe('600.000');
    expect(roundForDisplay('2.5', 0)).toBe('3');
  });

  it('computes a progress percentage rounded half up', () => {
    expect(percentage('1', '3')).toBe('33.33');
    expect(percentage('2', '3')).toBe('66.67');
    expect(percentage('450', '500')).toBe('90');
    expect(percentage('0', '7')).toBe('0');
    expect(percentage('1', '8', 1)).toBe('12.5');
    expect(() => percentage('1', '0')).toThrow(RangeError);
  });

  it('refuses anything that is not a decimal string', () => {
    expect(() => addExact('1e3')).toThrow(RangeError);
    expect(() => multiplyExact('1,000', '2')).toThrow(RangeError);
  });
});
