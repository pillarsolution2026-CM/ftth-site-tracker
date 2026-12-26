import { sql, type SQL } from 'drizzle-orm';

/**
 * ADR-097: the elements of a revision as they stand (view `revision_elements`, migration 0048):
 * the design under its approved data changes, and the elements added in the As-Built. Read it, not
 * `design_features`, wherever recorded work meets its element.
 *
 * Joined to another table it must be `JOIN ${revisionElements(…)} df ON true`: the view is a union,
 * so the planner looks its rows up by revision only when they are asked for inside it (`OFFSET 0`
 * keeps it from being flattened into a scan of every drawing).
 */
export const revisionElements = (revisionId: SQL, featureId?: SQL): SQL =>
  sql`LATERAL (SELECT re.* FROM revision_elements re
     WHERE re.revision_id = ${revisionId}
       ${featureId === undefined ? sql`` : sql`AND re.feature_id = ${featureId}`} OFFSET 0)`;
