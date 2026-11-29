import type { TakeoffQuery, WorkType } from '@ftth/shared';

/** Header of the work order a takeoff is made for. */
export interface TakeoffWorkOrder {
  id: string;
  number: string;
  title: string | null;
}

/**
 * What the database knows of one work-order item: its quantities and what was recorded against it
 * (decimal strings in the shortest exact form). `executed` and `accepted` follow the filters.
 */
export interface TakeoffItemFacts {
  workOrderItemId: string;
  lineNo: number;
  code: string;
  description: string;
  unit: string;
  /** From the linked contract item; null when the line has none. */
  workType: WorkType | null;
  contractQuantity: string | null;
  workOrderQuantity: string;
  /** Recorded and not rejected. */
  executed: string;
  /** Approved. */
  accepted: string;
}

export type TakeoffFilters = TakeoffQuery;
