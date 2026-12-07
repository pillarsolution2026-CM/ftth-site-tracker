/** First-strong isolate … pop: the text keeps its own direction (Arabic or Latin) inside a line. */
const FSI = '\u2068';
const PDI = '\u2069';

/**
 * A BOQ unit as shown: the line breaks and repeated spaces of the Excel cell folded into one
 * line («BULDING\n\n(1 to 8 …)»), isolated so it never mixes with the numbers around it.
 * An empty unit shows «—».
 */
export function unitText(unit: string | null | undefined): string {
  const folded = (unit ?? '').replace(/\s+/g, ' ').trim();
  return folded === '' ? '—' : `${FSI}${folded}${PDI}`;
}
