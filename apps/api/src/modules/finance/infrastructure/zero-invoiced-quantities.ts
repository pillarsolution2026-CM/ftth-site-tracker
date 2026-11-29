import type { InvoicedFigures, InvoicedQuantitiesPort } from '../application/ports.js';

/**
 * PART 4 SWAPS THIS: client certificates do not exist yet (no tables), so nothing is invoiced and
 * nothing is cut. Part 4 replaces this class with one reading the issued certificates.
 */
export class ZeroInvoicedQuantities implements InvoicedQuantitiesPort {
  async forItems(
    _projectId: string,
    workOrderItemIds: readonly string[],
  ): Promise<Map<string, InvoicedFigures>> {
    return new Map(workOrderItemIds.map((id) => [id, { invoiced: '0', clientCutOpen: '0' }]));
  }
}
