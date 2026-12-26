import type { LineWorkReading } from '../contracts/line-work.js';
import { addExact, roundForDisplay } from '../common/exact-decimal.js';
import type { LineDimensions } from '../execution/element-groups.js';
import type { MaterialSpecs } from '../materials/material-rules.js';

/**
 * Every text the As-Built writes on a drawing (ADR-097), in the owner's forms: «7 Way * 0.35*0.70»,
 * «1 Way 74m* 0.35*0.70», «ABF 4 Core *495», «12 Way * Micro Trench», «Pulling 7 Way». One place, so
 * the screen, the phone and the certificate DXF write the same words. Latin and digits only; the
 * metre sign after a length is the caller's («م» on an Arabic screen, «m» in the DXF).
 */

/** A length or count without trailing zeros, at most two decimals. */
export function shortNumber(value: string): string {
  const text = roundForDisplay(value, 2);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

/** «0.35» / «0.7» → always two decimals, as the owner writes sizes. */
const size2 = (metres: string): string => {
  const [int = '0', frac = ''] = metres.split('.');
  return `${int}.${frac.padEnd(2, '0')}`;
};

/** How a trench or a way through is written: its typed size first, else its method, else the words'. */
export function digText(
  reading: LineWorkReading,
  dimensions: Pick<LineDimensions, 'widthM' | 'depthM'> | null,
): string | null {
  if (reading.method !== null) return reading.method;
  const size = dimensions ?? reading.size;
  return size === null ? null : `${size2(size.widthM)}*${size2(size.depthM)}`;
}

/** «7 Way», «Pulling 7 Way». */
export function laidText(laid: string, pulled: boolean): string {
  return pulled ? `Pulling ${laid}` : laid;
}

/** The line over a route: what is laid * how it was dug. */
export function routeText(laid: string | null, dig: string | null): string | null {
  const parts = [laid, dig].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(' * ');
}

/** A single is one line, its length inside it (owner 2026-12-26: «1 Way 74m* 0.35*0.70»). */
export function singleText(
  laid: string | null,
  lengthM: string | null,
  dig: string | null,
): string {
  const length = lengthM === null ? null : `${shortNumber(lengthM)}m`;
  const head = [laid, length].filter((part): part is string => part !== null).join(' ');
  return dig === null ? head : `${head}* ${dig}`.trim();
}

/** «ABF 4 Core *495»; without cores when the material does not say them. */
export function cableText(blown: boolean, cores: string | null, lengthM: string): string {
  const kind = blown ? 'ABF' : 'Fiber';
  return `${kind}${cores === null ? '' : ` ${cores} Core`} *${shortNumber(lengthM)}`;
}

export const coresOf = (specs: MaterialSpecs | null): string | null => specs?.cores ?? null;

/** «218 م»; a missing length writes nothing. */
export const lengthText = (lengthM: string, metre: string): string =>
  metre === 'm' ? `${shortNumber(lengthM)}m` : `${shortNumber(lengthM)} ${metre}`;

export const asBuiltText = (value: string): string => `As Built ${value}`;
export const asPlanText = (value: string): string => `As Plan ${value}`;

/** Sum of lengths as decimal text; null when there is none. */
export const sumLengths = (values: readonly (string | null)[]): string | null => {
  const known = values.filter((value): value is string => value !== null);
  return known.length === 0 ? null : addExact(...known);
};
