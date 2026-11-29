import { sql } from 'drizzle-orm';
import { toDecimalText } from '../../../common/decimal-text.js';
import type { DbHandle } from '../../../db/db.module.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import type { InvoicedFigures, InvoicedQuantitiesPort } from '../application/ports.js';

/**
 * ADR-063 part 4: what the issued client certificates hold per item (latest version of each).
 * invoiced = Σ client quantity (the line quantity until the client approves); clientCutOpen =
 * Σ (quantity − client quantity) − Σ cut added back to a later certificate.
 */
export class DrizzleInvoicedQuantities implements InvoicedQuantitiesPort {
  constructor(private readonly db: DbHandle) {}

  async forItems(
    projectId: string,
    workOrderItemIds: readonly string[],
  ): Promise<Map<string, InvoicedFigures>> {
    const result = new Map<string, InvoicedFigures>(
      workOrderItemIds.map((id) => [id, { invoiced: '0', clientCutOpen: '0' }]),
    );
    if (workOrderItemIds.length === 0) return result;
    const rows = await rowsOf<{ id: string; invoiced: string; cut_open: string }>(
      this.db,
      sql`SELECT f.work_order_item_id AS id,
                 sum(COALESCE(f.client_quantity, f.quantity))::text AS invoiced,
                 (sum(f.quantity - COALESCE(f.client_quantity, f.quantity))
                   - sum(f.added_back_cut))::text AS cut_open
          FROM client_certificate_lines_in_force f
          WHERE f.project_id = ${projectId}
            AND f.work_order_item_id = ANY(${uuidArray(workOrderItemIds)})
          GROUP BY f.work_order_item_id`,
    );
    for (const row of rows) {
      result.set(row.id, {
        invoiced: toDecimalText(row.invoiced),
        clientCutOpen: toDecimalText(row.cut_open),
      });
    }
    return result;
  }
}
