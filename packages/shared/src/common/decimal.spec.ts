import { describe, expect, it } from 'vitest';
import {
  CurrencyCodeSchema,
  Decimal4StringSchema,
  Decimal6StringSchema,
  DecimalStringSchema,
  normalizeDecimalInput,
} from './decimal.js';

describe('Decimal4StringSchema (inputs: quantity, unit price)', () => {
  it.each(['0', '1', '12.5', '0.0001', '99999999999999.9999', '1.50'])('accepts %s', (value) => {
    expect(Decimal4StringSchema.safeParse(value).success).toBe(true);
  });

  it.each(['-1', '1.23456', '100000000000000', '1e3', '1,5', '.5', '5.', '01', ' 1', '', 'NaN'])(
    'rejects %j',
    (value) => {
      expect(Decimal4StringSchema.safeParse(value).success).toBe(false);
    },
  );

  it('rejects numbers: money never travels as a float', () => {
    expect(Decimal4StringSchema.safeParse(12.5).success).toBe(false);
  });
});

describe('Decimal6StringSchema (input: unit price, ADR-016)', () => {
  it.each(['0', '12.5', '5.59936', '0.000001', '99999999999999.999999'])('accepts %s', (value) => {
    expect(Decimal6StringSchema.safeParse(value).success).toBe(true);
  });

  it.each(['-1', '1.1234567', '100000000000000', '1e3', '.5', '01', ''])('rejects %j', (value) => {
    expect(Decimal6StringSchema.safeParse(value).success).toBe(false);
  });

  it('rejects numbers', () => {
    expect(Decimal6StringSchema.safeParse(5.59936).success).toBe(false);
  });
});

describe('DecimalStringSchema (outputs: amounts, totals)', () => {
  it.each(['0', '-3.25', '123456789012345678901234.12345678'])('accepts %s', (value) => {
    expect(DecimalStringSchema.safeParse(value).success).toBe(true);
  });

  it.each(['1e5', '+1', '1.', 'abc'])('rejects %j', (value) => {
    expect(DecimalStringSchema.safeParse(value).success).toBe(false);
  });
});

describe('CurrencyCodeSchema', () => {
  it('accepts ISO 4217 codes only', () => {
    expect(CurrencyCodeSchema.safeParse('EGP').success).toBe(true);
    expect(CurrencyCodeSchema.safeParse('egp').success).toBe(false);
    expect(CurrencyCodeSchema.safeParse('EG').success).toBe(false);
  });
});

describe('normalizeDecimalInput (typed on a phone)', () => {
  it.each([
    ['12.5', '12.5'],
    ['١٢٫٥', '12.5'],
    ['12,5', '12.5'],
    ['12،5', '12.5'],
    ['۱۲.۵', '12.5'],
    [' 1٬250 ', '1250'],
    // Invisible direction marks an iPhone may slip into a field on an Arabic page.
    ['\u200E12.5\u200E', '12.5'],
    ['\u206612.5\u2069', '12.5'],
    ['\u200F\u202A١٢\u202C\uFEFF', '12'],
    ['\u061C12.5\u200B', '12.5'],
  ])('reads %j as %s', (typed, expected) => {
    expect(normalizeDecimalInput(typed)).toBe(expected);
  });

  it.each([
    ['.35', '0.35'],
    ['-.5', '-0.5'],
    ['٫٣٥', '0.35'],
    ['،35', '0.35'],
    [',5', '0.5'],
    ['35.', '35'],
    ['٣٥٫', '35'],
    ['0.35', '0.35'],
  ])('adds the leading zero / drops the trailing dot: %j -> %s', (typed, expected) => {
    expect(normalizeDecimalInput(typed)).toBe(expected);
  });

  it('keeps a lone dot and empty text for the check to refuse', () => {
    expect(normalizeDecimalInput('.')).toBe('.');
    expect(normalizeDecimalInput(' ')).toBe('');
    expect(Decimal4StringSchema.safeParse(normalizeDecimalInput('.35')).success).toBe(true);
  });

  it('leaves what is not a number for the check to refuse', () => {
    expect(normalizeDecimalInput('12a')).toBe('12a');
    expect(normalizeDecimalInput('')).toBe('');
  });
});
