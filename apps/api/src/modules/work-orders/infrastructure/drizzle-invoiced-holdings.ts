import type { DbHandle } from '../../../db/db.module.js';
import { DrizzleInvoicedQuantities } from '../../finance/infrastructure/drizzle-invoiced-quantities.js';
import { Decimal } from '../domain/decimal.js';
import type { InvoicedHoldings } from '../domain/work-order.repository.js';

/** Reads the finance module's invoiced quantities (ADR-063) in the caller's transaction. */
export class DrizzleInvoicedHoldings implements InvoicedHoldings {
  private readonly quantities: DrizzleInvoicedQuantities;

  constructor(db: DbHandle) {
    this.quantities = new DrizzleInvoicedQuantities(db);
  }

  async invoicedOf(
    projectId: string,
    workOrderItemIds: readonly string[],
  ): Promise<Map<string, Decimal>> {
    const figures = await this.quantities.forItems(projectId, workOrderItemIds);
    return new Map([...figures].map(([id, { invoiced }]) => [id, Decimal.parse(invoiced)]));
  }
}
