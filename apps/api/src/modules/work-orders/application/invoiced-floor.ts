import { AppError } from '../../../common/app-error.js';
import { Decimal } from '../domain/decimal.js';
import type { WorkOrderTx } from '../domain/work-order.repository.js';

export const belowInvoiced = (
  item: { id: string; code: string },
  invoiced: string | null,
  requested: Decimal,
): AppError =>
  new AppError('CONFLICT', 'The quantity is below what the client certificates hold', {
    reason: 'QUANTITY_BELOW_INVOICED',
    workOrderItemId: item.id,
    code: item.code,
    invoicedQuantity: invoiced,
    requestedQuantity: requested.toString(),
  });

/**
 * ADR-069: a line never goes below what the client certificates in force hold of it (0: it is
 * removed). The caller holds the project lock, so no certificate is issued in between.
 */
export async function assertNotBelowInvoiced(
  tx: WorkOrderTx,
  projectId: string,
  items: readonly { id: string; code: string }[],
  requested: Decimal,
): Promise<void> {
  const invoiced = await tx.invoiced.invoicedOf(
    projectId,
    items.map((item) => item.id),
  );
  for (const item of items) {
    const held = invoiced.get(item.id) ?? Decimal.zero;
    if (requested.compare(held) < 0) throw belowInvoiced(item, held.toString(), requested);
  }
}
