import { BOX_MAIN_GROUP, type PatchCordTotals } from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { toDecimalText } from '../../../common/decimal-text.js';
import { ELEMENT_CABINET } from '../../../db/element-cabinet.js';
import { FROM_UPDATES, JOIN_ELEMENT } from '../../../db/recorded-updates.js';
import { uuidArray } from '../../../db/sql.js';

/** The contract items of the BOX works main group. */
export const boxItemsOf = (mains: ReadonlyMap<string, string>): string[] =>
  [...mains].flatMap(([itemId, main]) => (main === BOX_MAIN_GROUP ? [itemId] : []));

/**
 * Patch-cord totals per cabinet (site + key) over the updates whose element is the cabinet or one
 * of its boxes. `boxItems`: the contract items of the BOX works main group.
 */
export function totalsSql(input: {
  projectId: string;
  where: SQL;
  boxItems: readonly string[];
}): SQL {
  return sql`WITH el AS (
      SELECT u.id, u.project_id, u.feature_id, df.feature_type, d.site_id,
             ${ELEMENT_CABINET} AS key
      ${FROM_UPDATES}
      ${JOIN_ELEMENT}
      WHERE u.project_id = ${input.projectId} AND df.feature_type IN ('cabinet', 'box')
        AND d.site_id IS NOT NULL AND ${input.where}
    ), mats AS (
      SELECT el.site_id, el.key,
             sum(ms.quantity) FILTER (WHERE ms.kind = 'cabinet_splitter') AS splitters,
             sum(ms.quantity) FILTER (WHERE ms.kind = 'patch_cord') AS recorded
      FROM el JOIN update_material_state ms ON ms.project_id = el.project_id AND ms.update_id = el.id
      WHERE NOT ms.removed AND ms.status <> 'rejected'
      GROUP BY el.site_id, el.key
    ), boxes AS (
      SELECT el.site_id, el.key, count(DISTINCT el.feature_id)::int AS boxes
      FROM el
      JOIN execution_line_state ls ON ls.project_id = el.project_id AND ls.update_id = el.id
      JOIN work_order_items i ON i.project_id = ls.project_id AND i.id = ls.work_order_item_id
      WHERE el.feature_type = 'box' AND ls.role = 'work' AND ls.status <> 'rejected'
        AND i.contract_item_id = ANY(${uuidArray(input.boxItems)})
      GROUP BY el.site_id, el.key
    ), totals AS (
      SELECT c.site_id, c.key, COALESCE(m.splitters, 0)::text AS splitters,
             COALESCE(m.recorded, 0)::text AS recorded, COALESCE(b.boxes, 0) AS boxes
      FROM (SELECT DISTINCT site_id, key FROM el WHERE key IS NOT NULL) c
      LEFT JOIN mats m ON m.site_id = c.site_id AND m.key = c.key
      LEFT JOIN boxes b ON b.site_id = c.site_id AND b.key = c.key
    )`;
}

export interface TotalsRow {
  splitters: string;
  recorded: string;
  boxes: number;
}

export const toTotals = (row: TotalsRow): PatchCordTotals => ({
  splitters: toDecimalText(row.splitters),
  recorded: toDecimalText(row.recorded),
  boxes: row.boxes,
});
