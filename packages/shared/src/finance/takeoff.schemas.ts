import { z } from 'zod';
import { DecimalStringSchema } from '../common/decimal.js';
import {
  addExact,
  clampAtZero,
  compareExact,
  minExact,
  percentage,
  subtractExact,
} from '../common/exact-decimal.js';
import { WorkTypeSchema } from '../work-orders/work-order.schemas.js';

/**
 * Takeoff (الحصر) of a work order per item (ADR-063). Quantities are kept apart (CLAUDE.md rule 7):
 * - executed: recorded and not rejected (pending, returned or approved);
 * - accepted: approved by QC / PM / admin — the only quantity takeoff and certificates use;
 * - invoiced (السابق): in issued client certificates (latest version of each), less what the
 *   client cut at approval;
 * - clientCutOpen («مخصوم من العميل»): cut by the client and not yet added back to a later
 *   certificate — it is NOT available on its own; the PM adds it back by choice;
 * - current (الحالي): accepted, up to the work-order quantity, not yet invoiced or cut;
 * - aboveWorkOrder («تجاوز أمر التكليف»): accepted beyond the work-order quantity; never invoiced
 *   until the work-order quantity is raised.
 */

export interface TakeoffInputs {
  readonly workOrderQuantity: string;
  readonly accepted: string;
  readonly invoiced: string;
  readonly clientCutOpen: string;
}

export interface TakeoffFigures {
  readonly current: string;
  readonly cumulative: string;
  readonly remaining: string;
  /** cumulative / work-order quantity × 100, 2 decimals; null when the quantity is 0. */
  readonly percentDone: string | null;
  readonly aboveWorkOrder: string;
}

/** The derived columns of one takeoff row. Exact; no rounding except the percentage. */
export function takeoffFigures(inputs: TakeoffInputs): TakeoffFigures {
  const invoiceable = minExact(inputs.accepted, inputs.workOrderQuantity);
  const current = clampAtZero(
    subtractExact(invoiceable, addExact(inputs.invoiced, inputs.clientCutOpen)),
  );
  const cumulative = addExact(inputs.invoiced, current);
  return {
    current,
    cumulative,
    remaining: clampAtZero(subtractExact(inputs.workOrderQuantity, cumulative)),
    percentDone:
      compareExact(inputs.workOrderQuantity, '0') > 0
        ? percentage(cumulative, inputs.workOrderQuantity)
        : null,
    aboveWorkOrder: clampAtZero(subtractExact(inputs.accepted, inputs.workOrderQuantity)),
  };
}

/**
 * GET /projects/:projectId/work-orders/:workOrderId/takeoff (permission `certificates:read`).
 * The filters narrow the executed / accepted figures to the updates of one site, one work type or
 * one contractor; the work-order quantity of each row stays the whole item quantity.
 */
export const TakeoffQuerySchema = z.object({
  siteId: z.uuid().optional(),
  workType: WorkTypeSchema.optional(),
  contractorId: z.uuid().optional(),
});
export type TakeoffQuery = z.infer<typeof TakeoffQuerySchema>;

export const TakeoffRowSchema = z.object({
  workOrderItemId: z.uuid(),
  /** The item's line number in the work order (rows come in this order). */
  lineNo: z.number().int().min(1),
  code: z.string(),
  description: z.string(),
  unit: z.string(),
  /** From the linked contract item; null when the work-order line has no contract item. */
  workType: WorkTypeSchema.nullable(),
  /** كمية التعاقد of the linked contract item; null when there is none. */
  contractQuantity: DecimalStringSchema.nullable(),
  workOrderQuantity: DecimalStringSchema,
  executed: DecimalStringSchema,
  accepted: DecimalStringSchema,
  invoiced: DecimalStringSchema,
  clientCutOpen: DecimalStringSchema,
  current: DecimalStringSchema,
  cumulative: DecimalStringSchema,
  remaining: DecimalStringSchema,
  percentDone: DecimalStringSchema.nullable(),
  aboveWorkOrder: DecimalStringSchema,
});
export type TakeoffRow = z.infer<typeof TakeoffRowSchema>;

/**
 * A row with work on it (user test 2026-12-23, item 21: a work order of 143 lines, most of them
 * zero): something executed, accepted, invoiced or cut by the client. The screens show these rows
 * first and every row on request.
 */
export function takeoffRowHasWork(
  row: Pick<TakeoffRow, 'executed' | 'accepted' | 'invoiced' | 'clientCutOpen'>,
): boolean {
  return [row.executed, row.accepted, row.invoiced, row.clientCutOpen].some(
    (value) => compareExact(value, '0') > 0,
  );
}

export const TakeoffWorkOrderSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  title: z.string().nullable(),
});

export const TakeoffResponseSchema = z.object({
  workOrder: TakeoffWorkOrderSchema,
  /** Every item of the work order, by line number, also those with nothing recorded yet. */
  rows: z.array(TakeoffRowSchema),
});
export type TakeoffResponse = z.infer<typeof TakeoffResponseSchema>;
