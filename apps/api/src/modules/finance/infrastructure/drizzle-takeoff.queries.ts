import type { WorkType } from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { toDecimalText, toDecimalTextOrNull } from '../../../common/decimal-text.js';
import type { DbHandle } from '../../../db/db.module.js';
import { rowsOf } from '../../../db/sql.js';
import type { TakeoffQueries } from '../application/ports.js';
import type { TakeoffFilters, TakeoffItemFacts, TakeoffWorkOrder } from '../domain/takeoff.js';

/**
 * Narrows the lines that count as executed / accepted. The site of an update is that of its
 * drawing, resolved as in the updates list (ADR-056: the drawing of a planning update, else the
 * drawing of its revision).
 */
function lineFilters(filters: TakeoffFilters): SQL[] {
  const parts: SQL[] = [];
  if (filters.workType) parts.push(sql`u.work_type = ${filters.workType}`);
  if (filters.siteId) {
    parts.push(
      sql`EXISTS (SELECT 1 FROM design_revisions r
                  JOIN site_drawings d ON d.project_id = u.project_id
                   AND d.id = COALESCE(u.drawing_id, r.drawing_id)
                  WHERE r.project_id = u.project_id AND r.id = u.design_revision_id
                    AND d.site_id = ${filters.siteId})`,
    );
  }
  if (filters.contractorId) {
    parts.push(
      sql`EXISTS (SELECT 1 FROM contractor_lines cl
                  JOIN contractor_registrations cr
                    ON cr.project_id = cl.project_id AND cr.id = cl.registration_id
                  WHERE cl.id = s.contractor_line_id AND cr.contractor_id = ${filters.contractorId})`,
    );
  }
  return parts;
}

interface FactsRow {
  id: string;
  line_no: number;
  code: string;
  description: string;
  unit: string;
  work_type: WorkType | null;
  contract_quantity: string | null;
  work_order_quantity: string;
  executed: string;
  accepted: string;
}

/** Read side of the takeoff (ADR-063 part 3). Sums stay SQL numeric, read as text. */
export class DrizzleTakeoffQueries implements TakeoffQueries {
  constructor(private readonly db: DbHandle) {}

  async findWorkOrder(projectId: string, workOrderId: string): Promise<TakeoffWorkOrder | null> {
    const [row] = await rowsOf<TakeoffWorkOrder>(
      this.db,
      sql`SELECT id, number, title FROM work_orders
          WHERE project_id = ${projectId} AND id = ${workOrderId}`,
    );
    return row ?? null;
  }

  async itemFacts(
    projectId: string,
    workOrderId: string,
    filters: TakeoffFilters,
  ): Promise<TakeoffItemFacts[]> {
    const where = sql.join([sql`s.project_id = ${projectId}`, ...lineFilters(filters)], sql` AND `);
    const rows = await rowsOf<FactsRow>(
      this.db,
      sql`SELECT i.id, i.line_no, i.code, i.description, i.unit, ci.work_type,
                 ci.quantity::text AS contract_quantity, i.quantity::text AS work_order_quantity,
                 COALESCE(SUM(l.quantity) FILTER (WHERE l.status <> 'rejected'), 0)::text AS executed,
                 COALESCE(SUM(l.quantity) FILTER (WHERE l.status = 'approved'), 0)::text AS accepted
          FROM work_order_items i
          LEFT JOIN contract_items ci ON ci.id = i.contract_item_id
          LEFT JOIN (
            SELECT s.work_order_item_id, s.quantity, s.status
            FROM execution_line_state s
            JOIN execution_updates u ON u.project_id = s.project_id AND u.id = s.update_id
            WHERE ${where}
          ) l ON l.work_order_item_id = i.id
          WHERE i.project_id = ${projectId} AND i.work_order_id = ${workOrderId}
          GROUP BY i.id, ci.id
          ORDER BY i.line_no`,
    );
    return rows.map((row) => ({
      workOrderItemId: row.id,
      lineNo: row.line_no,
      code: row.code,
      description: row.description,
      unit: row.unit,
      workType: row.work_type,
      contractQuantity: toDecimalTextOrNull(row.contract_quantity),
      workOrderQuantity: toDecimalText(row.work_order_quantity),
      executed: toDecimalText(row.executed),
      accepted: toDecimalText(row.accepted),
    }));
  }
}
