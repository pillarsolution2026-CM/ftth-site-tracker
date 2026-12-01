import { sql, type SQL } from 'drizzle-orm';

/** A symbol at a route end counts within 1 m (ROUTE_NODE_ITEM_M of the CAD checks). */
export const END_ELEMENT_M = 1.0;

/**
 * The element at one end of a route: the nearest cabinet / box / joint / hhi / mh within 1 m,
 * as its feature id (text); null when none. `point` is the route's end, and the route itself
 * must be aliased `rt` in the query (its revision is the one searched). The takeoff sheets and
 * the cross-connection sheet read the network the same way.
 */
export const nearestEndElement = (point: SQL): SQL =>
  sql`(SELECT p.feature_id::text FROM design_features p
       WHERE p.revision_id = rt.revision_id
         AND p.feature_type IN ('cabinet', 'box', 'joint', 'hhi', 'mh')
         AND ST_DWithin(p.geom, ${point}, ${END_ELEMENT_M})
       ORDER BY p.geom <-> ${point}, p.feature_id LIMIT 1)`;
