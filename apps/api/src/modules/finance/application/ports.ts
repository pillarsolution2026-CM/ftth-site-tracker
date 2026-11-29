import type { TakeoffFilters, TakeoffItemFacts, TakeoffWorkOrder } from '../domain/takeoff.js';

/** Read side of the takeoff. Never writes. */
export interface TakeoffQueries {
  /** The work order of the project, or null when there is none (or it is another project's). */
  findWorkOrder(projectId: string, workOrderId: string): Promise<TakeoffWorkOrder | null>;
  /** One entry per item of the work order, ordered by line number, also those with no work. */
  itemFacts(
    projectId: string,
    workOrderId: string,
    filters: TakeoffFilters,
  ): Promise<TakeoffItemFacts[]>;
}

export interface InvoicedFigures {
  /** The previous quantity: in issued client certificates (latest version of each), less the cuts. */
  invoiced: string;
  /** Cut by the client and not yet added back to a later certificate. */
  clientCutOpen: string;
}

/**
 * What the client certificates already took, per work-order item (ADR-063). Kept separate from the
 * executed and accepted quantities (CLAUDE.md rule 7).
 */
export interface InvoicedQuantitiesPort {
  /** An entry for every item id asked; items with nothing invoiced are zeros. */
  forItems(
    projectId: string,
    workOrderItemIds: readonly string[],
  ): Promise<Map<string, InvoicedFigures>>;
}
