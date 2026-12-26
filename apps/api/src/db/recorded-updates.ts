import { sql, type SQL } from 'drizzle-orm';
import { revisionElements } from './revision-elements.js';
import { uuidArray } from './sql.js';

/**
 * The drawing an update belongs to: the drawing of a «التخطيط» update (ADR-056), else the drawing
 * of the revision it was recorded on. Its site is the update's site (ADR-054: the same reach as
 * the sync feed, since a recorded element always lies in that revision).
 */
export const FROM_UPDATES = sql`FROM execution_updates u
  JOIN design_revisions r ON r.project_id = u.project_id AND r.id = u.design_revision_id
  JOIN site_drawings d ON d.project_id = u.project_id AND d.id = COALESCE(u.drawing_id, r.drawing_id)`;

/** The element as it stands in the update's own revision (what ELEMENT_CABINET reads). */
export const JOIN_ELEMENT = sql`LEFT JOIN ${revisionElements(
  sql`u.design_revision_id`,
  sql`u.feature_id`,
)} df ON true`;

/**
 * The element as its drawing has it now: in the latest published revision that still has it (what
 * `buildDrawingState` reads, ADR-097). A box the design gave to another cabinet is judged and
 * invoiced under that one. `at` = as the drawing was then: what is issued does not follow a
 * revision published after it.
 */
export const joinElementNow = (at?: SQL): SQL => sql`LEFT JOIN LATERAL (
  SELECT e.* FROM design_revisions x
  JOIN ${revisionElements(sql`x.id`, sql`u.feature_id`)} e ON true
  WHERE x.project_id = u.project_id AND x.drawing_id = r.drawing_id AND x.status = 'published'
    ${at === undefined ? sql`` : sql`AND x.published_at <= ${at}`}
  ORDER BY x.rev_no DESC LIMIT 1) df ON true`;

export function inScope(
  scope: { kind: 'project' } | { kind: 'sites'; siteIds: readonly string[] },
): SQL {
  if (scope.kind === 'project') return sql`true`;
  if (scope.siteIds.length === 0) return sql`false`;
  return sql`d.site_id = ANY(${uuidArray(scope.siteIds)})`;
}
