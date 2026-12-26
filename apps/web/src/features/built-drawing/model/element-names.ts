import { elementName, type Locale } from '@ftth/i18n';
import type { DrawingElement, DrawingState, DrawingStateSource, RouteEnds } from '@ftth/shared';

/** An end is the nearest element with a code within this many metres of the route's end (ADR-091). */
export const ROUTE_END_REACH_M = 1;

const POINT_TYPES = new Set(['cabinet', 'box', 'joint', 'hhi', 'mh', 'ring']);

/** The codes at the two ends of a route, by the ADR-091 rule; null codes where nothing is there. */
export function routeEndsOf(state: DrawingState, routeId: string): RouteEnds | null {
  const route = state.elements.get(routeId);
  if (route === undefined || route.geometry.type !== 'LineString') return null;
  const points = route.geometry.coordinates;
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) return null;
  const near = (at: readonly [number, number]): string | null => {
    let best: { code: string | null; d: number } | null = null;
    for (const element of state.elements.values()) {
      if (!POINT_TYPES.has(element.type) || element.geometry.type !== 'Point') continue;
      const [x, y] = element.geometry.coordinates;
      const d = Math.hypot(x - at[0], y - at[1]);
      if (d <= ROUTE_END_REACH_M && (best === null || d < best.d)) best = { code: element.code, d };
    }
    return (best as { code: string | null; d: number } | null)?.code ?? null;
  };
  return { fromCode: near(first), toCode: near(last) };
}

/** The name of an element as the other screens write it («بوكس 1-4/3», «مسار من … إلى …»). */
export function nameOfElement(
  locale: Locale,
  state: DrawingState,
  base: DrawingElement | undefined,
  id: string,
): string {
  const element = state.elements.get(id);
  if (element === undefined) return '';
  return elementName(locale, {
    type: element.type,
    code: element.code,
    lengthM: base?.writtenLengthM ?? base?.lengthM ?? null,
    routeEnds: element.type === 'route' ? routeEndsOf(state, id) : null,
  });
}

/** Names of the given elements by id (the checklist names the element a step is on). */
export function namesOf(
  locale: Locale,
  source: DrawingStateSource,
  state: DrawingState,
  ids: Iterable<string>,
): Record<string, string> {
  const bases = new Map(source.elements.map((element) => [element.id, element]));
  const out: Record<string, string> = {};
  for (const id of ids) out[id] = nameOfElement(locale, state, bases.get(id), id);
  return out;
}
