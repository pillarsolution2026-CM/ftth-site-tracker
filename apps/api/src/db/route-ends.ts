import type { RouteEnds } from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';

/**
 * A symbol at a route end counts within 1 m (ROUTE_NODE_ITEM_M of the CAD checks) of what it draws
 * (ADR-082): its drawn rectangle when the worker kept one, else its point (files read before
 * migration 0044, items added by a correction).
 */
export const END_ELEMENT_M = 1.0;

/** What a route end is measured to: the item's drawn area, or its point (ADR-082). */
const DRAWN = sql`COALESCE(p.drawn_area, p.geom)`;

/** The nearest end element of `point` in revision `revisionId` (see below), as `column` of it. */
const nearestEnd = (column: SQL, point: SQL, revisionId: SQL): SQL =>
  sql`(SELECT ${column} FROM revision_elements p
       WHERE p.revision_id = ${revisionId}
         AND p.feature_type IN ('cabinet', 'box', 'joint', 'hhi', 'mh')
         AND ST_DWithin(${DRAWN}, ${point}, ${END_ELEMENT_M})
       ORDER BY ST_Distance(${DRAWN}, ${point}), p.geom <-> ${point}, p.feature_id LIMIT 1)`;

/**
 * The element at one end of a route: the nearest cabinet / box / joint / hhi / mh within 1 m of
 * its drawn area (nearest area first, then nearest point), as its feature id (text); null when
 * none. `point` is the route's end, and the route itself must be aliased `rt` in the query (its
 * revision is the one searched). The takeoff sheets and the cross-connection sheet read the
 * network the same way.
 */
export const nearestEndElement = (point: SQL): SQL =>
  nearestEnd(sql`p.feature_id::text`, point, sql`rt.revision_id`);

const endCode = (point: SQL): SQL =>
  sql`CASE WHEN df.feature_type = 'route' THEN ${nearestEnd(
    sql`NULLIF(btrim(p.code), '')`,
    point,
    sql`df.revision_id`,
  )} END`;

/**
 * ADR-091: the code of the element at the first / last point of a route, which names it («مسار من
 * … إلى …»); the same end element as `nearestEndElement`. The feature must be aliased `df` in the
 * query. Null on any other element, and at an end with no element or an element without a code.
 */
export const ROUTE_FROM_CODE = endCode(sql`ST_StartPoint(df.geom)`);
export const ROUTE_TO_CODE = endCode(sql`ST_EndPoint(df.geom)`);

/**
 * A row's `route_from` / `route_to` (ROUTE_FROM_CODE, ROUTE_TO_CODE) as the API sends them:
 * `routeEnds` on a route, nothing on any other element.
 */
export function withRouteEnds(row: {
  feature_type: string | null;
  route_from: string | null;
  route_to: string | null;
}): { routeEnds?: RouteEnds } {
  return row.feature_type === 'route'
    ? { routeEnds: { fromCode: row.route_from, toCode: row.route_to } }
    : {};
}
