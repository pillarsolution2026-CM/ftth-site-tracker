import { DECIMAL_PATTERN } from './decimal.js';

/**
 * Exact arithmetic on decimal strings (ADR-063, owner 2026-11-28: «زي الإكسيل بالظبط — من غير
 * تقريب، والعرض بس هو اللي يتقرّب»). Money and quantities are never floats: every value is a
 * bigint with a scale, so `qty × price`, sums and percentages keep every digit. Only
 * `roundForDisplay` rounds, and only for showing or printing a value.
 */

interface Scaled {
  readonly units: bigint;
  readonly scale: number;
}

function parse(value: string): Scaled {
  if (!DECIMAL_PATTERN.test(value)) throw new RangeError(`Not a decimal string: ${value}`);
  const negative = value.startsWith('-');
  const body = negative ? value.slice(1) : value;
  const [int, frac = ''] = body.split('.');
  const units = BigInt(`${int}${frac}`);
  return { units: negative ? -units : units, scale: frac.length };
}

function rescale(value: Scaled, scale: number): bigint {
  return value.units * 10n ** BigInt(scale - value.scale);
}

/** Shortest form: no trailing zeros, no «-0» (e.g. «12.5», «0», «-3.25»). */
function format(units: bigint, scale: number): string {
  const negative = units < 0n;
  const digits = (negative ? -units : units).toString().padStart(scale + 1, '0');
  const int = scale === 0 ? digits : digits.slice(0, -scale);
  const frac = scale === 0 ? '' : digits.slice(-scale).replace(/0+$/, '');
  const text = frac === '' ? int : `${int}.${frac}`;
  return negative && text !== '0' ? `-${text}` : text;
}

/** a + b + … exactly. */
export function addExact(...values: readonly string[]): string {
  const parsed = values.map(parse);
  const scale = Math.max(0, ...parsed.map((value) => value.scale));
  const sum = parsed.reduce((total, value) => total + rescale(value, scale), 0n);
  return format(sum, scale);
}

/** a − b exactly (may be negative). */
export function subtractExact(a: string, b: string): string {
  const left = parse(a);
  const right = parse(b);
  const scale = Math.max(left.scale, right.scale);
  return format(rescale(left, scale) - rescale(right, scale), scale);
}

/** a × b exactly: every fraction digit kept (e.g. 1524.84 × 15.803 = 24097.04652). */
export function multiplyExact(a: string, b: string): string {
  const left = parse(a);
  const right = parse(b);
  return format(left.units * right.units, left.scale + right.scale);
}

/** amount × percent / 100 exactly (e.g. 15 % of 320889.33816 = 48133.400724). */
export function percentOfExact(amount: string, percent: string): string {
  const left = parse(amount);
  const right = parse(percent);
  return format(left.units * right.units, left.scale + right.scale + 2);
}

/** −1, 0 or 1. */
export function compareExact(a: string, b: string): -1 | 0 | 1 {
  const left = parse(a);
  const right = parse(b);
  const scale = Math.max(left.scale, right.scale);
  const diff = rescale(left, scale) - rescale(right, scale);
  return diff === 0n ? 0 : diff < 0n ? -1 : 1;
}

export function minExact(a: string, b: string): string {
  return compareExact(a, b) <= 0 ? addExact(a) : addExact(b);
}

export function maxExact(a: string, b: string): string {
  return compareExact(a, b) >= 0 ? addExact(a) : addExact(b);
}

/** max(0, value). */
export function clampAtZero(value: string): string {
  return maxExact(value, '0');
}

/**
 * The value rounded HALF AWAY FROM ZERO to `places` decimals, with exactly `places` decimals —
 * what Excel shows for a number format with that many decimals (24097.04652 → «24097.05» at 2).
 * For display and printing only; stored values stay exact.
 */
export function roundForDisplay(value: string, places: number): string {
  if (!Number.isInteger(places) || places < 0) throw new RangeError('places must be ≥ 0');
  const parsed = parse(value);
  const negative = parsed.units < 0n;
  const magnitude = negative ? -parsed.units : parsed.units;
  let units: bigint;
  if (parsed.scale <= places) {
    units = magnitude * 10n ** BigInt(places - parsed.scale);
  } else {
    const divisor = 10n ** BigInt(parsed.scale - places);
    units = (magnitude + divisor / 2n) / divisor;
  }
  const digits = units.toString().padStart(places + 1, '0');
  const int = places === 0 ? digits : digits.slice(0, -places);
  const text = places === 0 ? int : `${int}.${digits.slice(-places)}`;
  return negative && units !== 0n ? `-${text}` : text;
}

/**
 * part / whole × 100, rounded half up to `places` decimals (a progress figure, not money).
 * `whole` must be greater than zero.
 */
export function percentage(part: string, whole: string, places = 2): string {
  const top = parse(part);
  const bottom = parse(whole);
  if (bottom.units <= 0n) throw new RangeError('whole must be greater than zero');
  // part/whole×100 at `places` decimals = part × 10^(places+2) / whole, both at a common scale.
  const scale = Math.max(top.scale, bottom.scale);
  const numerator = rescale(top, scale) * 10n ** BigInt(places + 2);
  const denominator = rescale(bottom, scale);
  const negative = numerator < 0n;
  const magnitude = negative ? -numerator : numerator;
  const units = (magnitude * 2n + denominator) / (denominator * 2n);
  return format(negative ? -units : units, places);
}
