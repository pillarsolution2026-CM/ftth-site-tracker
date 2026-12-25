import { z } from 'zod';

/**
 * ADR-091: a route has no code in the drawing, so it is named by the codes of the elements at its
 * two ends and its design length («مسار من … إلى … · … م»). An end is the nearest cabinet / box /
 * joint / hhi / mh within 1 m of it (the ADR-082 rule of the takeoff and the cross-connection).
 * `fromCode` is at the route's first point, `toCode` at its last; null when no element is there or
 * the element has no code.
 */
export const RouteEndsSchema = z.object({
  fromCode: z.string().nullable(),
  toCode: z.string().nullable(),
});
export type RouteEnds = z.infer<typeof RouteEndsSchema>;

const CHUNKS = /\d+|\D+/g;
const isDigits = (chunk: string): boolean => chunk.charCodeAt(0) >= 48 && chunk.charCodeAt(0) <= 57;

/** Two runs of digits as numbers, of any length: «2» < «10», «007» = «7». */
function compareDigits(a: string, b: string): number {
  const x = a.replace(/^0+(?=\d)/, '');
  const y = b.replace(/^0+(?=\d)/, '');
  if (x.length !== y.length) return x.length - y.length;
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Element codes in reading order (ADR-091): runs of digits compare as numbers, so «1-4/2» comes
 * before «1-4/10». A missing code comes last.
 */
export function compareCodes(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const left = a.match(CHUNKS) ?? [];
  const right = b.match(CHUNKS) ?? [];
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    const x = left[i] ?? '';
    const y = right[i] ?? '';
    const order = isDigits(x) && isDigits(y) ? compareDigits(x, y) : x < y ? -1 : x > y ? 1 : 0;
    if (order !== 0) return order;
  }
  if (left.length !== right.length) return left.length - right.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** What orders a list of elements: its type, then its code (a route: the codes of its ends). */
export interface OrderedElement {
  type: string;
  code: string | null;
  routeEnds?: RouteEnds | null | undefined;
}

/**
 * Elements grouped by type (as the server sends them), then in reading order of their codes; a
 * route by the code at its first end, then at its last (ADR-091).
 */
export function compareElements(a: OrderedElement, b: OrderedElement): number {
  if (a.type !== b.type) return a.type < b.type ? -1 : 1;
  if (a.type === 'route' && (a.routeEnds || b.routeEnds)) {
    return (
      compareCodes(a.routeEnds?.fromCode ?? null, b.routeEnds?.fromCode ?? null) ||
      compareCodes(a.routeEnds?.toCode ?? null, b.routeEnds?.toCode ?? null) ||
      compareCodes(a.code, b.code)
    );
  }
  return compareCodes(a.code, b.code);
}
