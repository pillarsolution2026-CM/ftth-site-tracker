import { DECIMAL4_PATTERN } from '@ftth/shared';
import { compareDecimals, normalizeDecimalInput, subtractDecimals } from '@/shared/lib/decimal';

/**
 * Typed quantity → exact decimal string (never a float): Arabic digits, the comma or Arabic
 * decimal mark and a leading dot are accepted; up to 4 decimals; greater than zero. Null otherwise.
 */
export function parseQuantity(text: string): string | null {
  let value = normalizeDecimalInput(text.replace(/،/g, '.'));
  if (value.startsWith('.')) value = `0${value}`;
  value = value.replace(/^0+(?=\d)/, '');
  if (!DECIMAL4_PATTERN.test(value) || /^0(\.0+)?$/.test(value)) return null;
  return value;
}

/** total − used, never below zero (what is left of a quantity). */
export function leftOf(total: string, ...used: readonly string[]): string {
  const rest = used.reduce((sum, value) => subtractDecimals(sum, value), total);
  return rest.startsWith('-') ? '0' : rest;
}

export const isAbove = (a: string, b: string): boolean => compareDecimals(a, b) > 0;
