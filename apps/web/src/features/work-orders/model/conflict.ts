import {
  WORK_ORDER_CONFLICT_REASONS,
  WORK_ORDER_CONTRACTOR_CONFLICT_REASONS,
  type WorkOrderConflictReason,
  type WorkOrderContractorConflictReason,
} from '@ftth/shared';
import { ApiClientError } from '@/shared/api/bff-client';

/** ADR-069: a line never goes below what is invoiced (details: code, invoicedQuantity, requestedQuantity). */
const INVOICED_REASONS = ['QUANTITY_BELOW_INVOICED'] as const;
type WorkOrderInvoicedReason = (typeof INVOICED_REASONS)[number];

type AnyReason =
  WorkOrderConflictReason | WorkOrderContractorConflictReason | WorkOrderInvoicedReason;
const ALL_REASONS: readonly AnyReason[] = [
  ...WORK_ORDER_CONFLICT_REASONS,
  ...WORK_ORDER_CONTRACTOR_CONFLICT_REASONS,
  ...INVOICED_REASONS,
];

export interface WorkOrderConflict {
  reason: AnyReason;
  /** Message params: only the strings the API sent (code and the quantity figures). */
  params: Record<string, string>;
}

const PARAM_KEYS = [
  'code',
  'contractQuantity',
  'reservedQuantity',
  'requestedQuantity',
  'availableQuantity',
  'contractorsQuantity',
  'invoicedQuantity',
] as const;

/**
 * The 409 reason of a failed work-order call (ADR-028 contract reasons and ADR-036 contractor
 * reasons), or null for any other error.
 */
export function workOrderConflictOf(error: unknown): WorkOrderConflict | null {
  if (!(error instanceof ApiClientError) || error.code !== 'CONFLICT') return null;
  const details = error.details;
  if (typeof details !== 'object' || details === null) return null;
  const record = details as Record<string, unknown>;
  const reason = ALL_REASONS.find((candidate) => candidate === record.reason);
  if (!reason) return null;
  const params: Record<string, string> = {};
  for (const key of PARAM_KEYS) {
    const value = record[key];
    if (typeof value === 'string' || typeof value === 'number') params[key] = String(value);
  }
  return { reason, params };
}
