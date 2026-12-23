import { sql, type SQL } from 'drizzle-orm';

/**
 * ADR-083 (owner «لما الاتنين يخلصوا», 2026-12-23): what a work-order line counts for the client
 * when its contractors split it by scope (تركيب / لحام …). Each scope is a part of the same unit
 * (ADR-036: the parts' prices add up to the contract price), so an element counts once, and only
 * as far as every part is done on it: per element, the least of what each part holds. Quantities
 * split inside one part (ADR-052: 20 + 30 + 50 m) still add up. A line not split counts every line.
 */

/** The element a line was recorded on: its feature, or the drawing of a «التخطيط» update. */
export const LINE_ELEMENT = sql.raw(`COALESCE(u.feature_id::text, 'd:' || u.drawing_id::text)`);

/** The part a line did: its contractor line's scope, or the own crew's part; null = none. */
export const LINE_PART = sql.raw(`COALESCE(cl.scope_key, s.own_scope_key)`);

/**
 * The lines to count, as `work_order_item_id, quantity, status, element, part`: line state `s`,
 * its update `u` and its contractor line `cl`, kept by `where` (written on those aliases).
 */
export function countedLines(where: SQL): SQL {
  return sql`SELECT s.work_order_item_id, s.quantity, s.status,
                    ${LINE_ELEMENT} AS element, ${LINE_PART} AS part
             FROM execution_line_state s
             JOIN execution_updates u ON u.project_id = s.project_id AND u.id = s.update_id
             LEFT JOIN contractor_lines cl
               ON cl.project_id = s.project_id AND cl.id = s.contractor_line_id
             WHERE ${where}`;
}

/**
 * Executed (not rejected) and accepted (approved) quantity per work-order line for the client, as
 * `work_order_item_id, executed, accepted` (exact numeric), from `lines` (see `countedLines`).
 * `split` false counts every line (a contractor's own view: his lines only).
 */
export function clientCounts(projectId: string, lines: SQL, split = true): SQL {
  return sql`WITH lines AS (${lines}),
       item_parts AS (
         SELECT DISTINCT cl.work_order_item_id, cl.scope_key AS part FROM contractor_lines cl
         WHERE cl.project_id = ${projectId} AND cl.scope_key IS NOT NULL AND ${split ? sql`true` : sql`false`}),
       elements AS (
         SELECT DISTINCT l.work_order_item_id, l.element FROM lines l
         WHERE l.work_order_item_id IN (SELECT work_order_item_id FROM item_parts)),
       per_part AS (
         SELECT e.work_order_item_id, e.element, p.part,
                COALESCE(sum(l.quantity) FILTER (WHERE l.status <> 'rejected'), 0) AS executed,
                COALESCE(sum(l.quantity) FILTER (WHERE l.status = 'approved'), 0) AS accepted
         FROM elements e
         JOIN item_parts p ON p.work_order_item_id = e.work_order_item_id
         LEFT JOIN lines l
           ON l.work_order_item_id = e.work_order_item_id AND l.element = e.element
          AND l.part = p.part
         GROUP BY e.work_order_item_id, e.element, p.part),
       counted AS (
         SELECT work_order_item_id, min(executed) AS executed, min(accepted) AS accepted
         FROM per_part GROUP BY work_order_item_id, element
         UNION ALL
         SELECT l.work_order_item_id,
                COALESCE(sum(l.quantity) FILTER (WHERE l.status <> 'rejected'), 0),
                COALESCE(sum(l.quantity) FILTER (WHERE l.status = 'approved'), 0)
         FROM lines l
         WHERE l.work_order_item_id NOT IN (SELECT work_order_item_id FROM item_parts)
         GROUP BY l.work_order_item_id)
  SELECT work_order_item_id, sum(executed) AS executed, sum(accepted) AS accepted
  FROM counted GROUP BY work_order_item_id`;
}
