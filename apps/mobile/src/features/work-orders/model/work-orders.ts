import {
  Decimal4StringSchema,
  PercentStringSchema,
  WORK_ORDER_CONFLICT_REASONS,
  addExact,
  compareExact,
  hasPermission,
  normalizeDecimalInput,
  type ContractItemAvailability,
  type MeResponse,
  type UpdateWorkOrderRequest,
  type WorkOrderDetail,
  type WorkOrderLineInput,
  type WorkOrderSummary,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';
import { dateOrAsTyped } from '../../../shared/model/typed-input';

// ---------- who (ADR-075: whoever may write work orders, as the web) ----------

/** Platform admin, or the project's admin / PM (`work_orders:write`). */
export function mayManageWorkOrder(
  me: Pick<MeResponse, 'isAdmin' | 'memberships'>,
  projectId: string,
): boolean {
  if (me.isAdmin) return true;
  const roles = me.memberships
    .filter((membership) => membership.projectId === projectId)
    .map((membership) => membership.role);
  return hasPermission(roles, 'work_orders:write');
}

// ---------- the header (the web's header-form) ----------

export interface HeaderFormValues {
  number: string;
  title: string;
  issuedOn: string;
  notes: string;
  /** The work order's central (ADR-049). */
  central: string;
  /** The work order's governorate (ADR-063). */
  governorate: string;
  /** Allowance percent as typed, empty = none (ADR-063). */
  allowancePercent: string;
}

export type HeaderField = keyof HeaderFormValues;
export type HeaderFormErrors = Partial<Record<HeaderField, MessageKey>>;

export const EMPTY_HEADER_FORM: HeaderFormValues = {
  number: '',
  title: '',
  issuedOn: '',
  notes: '',
  central: '',
  governorate: '',
  allowancePercent: '',
};

export function headerToForm(
  workOrder: Pick<
    WorkOrderDetail,
    'number' | 'title' | 'issuedOn' | 'notes' | 'central' | 'governorate' | 'allowancePercent'
  >,
): HeaderFormValues {
  return {
    number: workOrder.number,
    title: workOrder.title ?? '',
    issuedOn: workOrder.issuedOn ?? '',
    notes: workOrder.notes ?? '',
    central: workOrder.central ?? '',
    governorate: workOrder.governorate ?? '',
    allowancePercent: workOrder.allowancePercent ?? '',
  };
}

export function validateHeader(values: HeaderFormValues): HeaderFormErrors {
  const errors: HeaderFormErrors = {};
  const number = values.number.trim();
  if (number === '') errors.number = 'validation.required';
  else if (number.length > 64) errors.number = 'validation.tooLong';
  if (values.title.trim().length > 200) errors.title = 'validation.tooLong';
  if (values.notes.trim().length > 4000) errors.notes = 'validation.tooLong';
  if (values.central.trim().length > 200) errors.central = 'validation.tooLong';
  if (values.governorate.trim().length > 200) errors.governorate = 'validation.tooLong';
  const allowance = normalizeDecimalInput(values.allowancePercent);
  if (allowance !== '' && !PercentStringSchema.safeParse(allowance).success) {
    errors.allowancePercent = 'workOrders.allowancePercentInvalid';
  }
  const issuedOn = dateOrAsTyped(values.issuedOn);
  if (issuedOn !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(issuedOn)) {
    errors.issuedOn = 'validation.date';
  }
  return errors;
}

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

export function headerPayload(values: HeaderFormValues) {
  const issuedOn = dateOrAsTyped(values.issuedOn);
  const allowance = normalizeDecimalInput(values.allowancePercent);
  return {
    number: values.number.trim(),
    title: orNull(values.title),
    issuedOn: issuedOn === '' ? null : issuedOn,
    notes: orNull(values.notes),
    central: orNull(values.central),
    governorate: orNull(values.governorate),
    allowancePercent: allowance === '' ? null : allowance,
  };
}

/** Only the changed fields, plus the version the user was looking at (optimistic concurrency). */
export function headerChanges(
  current: WorkOrderDetail,
  values: HeaderFormValues,
): UpdateWorkOrderRequest | null {
  const next = headerPayload(values);
  const changes: Partial<UpdateWorkOrderRequest> = {};
  if (next.number !== current.number) changes.number = next.number;
  if (next.title !== current.title) changes.title = next.title;
  if (next.issuedOn !== current.issuedOn) changes.issuedOn = next.issuedOn;
  if (next.notes !== current.notes) changes.notes = next.notes;
  if (next.central !== current.central) changes.central = next.central;
  if (next.governorate !== current.governorate) changes.governorate = next.governorate;
  if (next.allowancePercent !== current.allowancePercent) {
    changes.allowancePercent = next.allowancePercent;
  }
  return Object.keys(changes).length === 0
    ? null
    : { ...changes, expectedVersion: current.version };
}

// ---------- lines picked from the contract (the web's line-picker) ----------

/** A contract item the user ticked, with the quantity typed so far (as typed). */
export interface LineSelection {
  contractItemId: string;
  quantity: string;
}

/**
 * - `invalidQuantity`: empty or not a decimal with at most 4 places (blocks).
 * - `exceeds`: above what is available. A warning only: the server decides (409
 *   QUANTITY_EXCEEDS_CONTRACT), other users may have reserved quantity meanwhile.
 */
export type LineIssue = 'invalidQuantity' | 'exceeds';

export interface LineCheck {
  contractItemId: string;
  /** Normalised quantity (Arabic digits, «،», hidden marks); '' when empty. */
  quantity: string;
  issues: LineIssue[];
}

/** Items whose code or description contains the query (case-insensitive, trimmed). */
export function filterItems(
  items: readonly ContractItemAvailability[],
  query: string,
): ContractItemAvailability[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...items];
  return items.filter(
    (item) =>
      item.code.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle),
  );
}

export function checkLine(
  item: Pick<ContractItemAvailability, 'availableQuantity'> | undefined,
  raw: string,
  /** What the line holds now (editing frees its own quantity), '0' for a new line. */
  current = '0',
): LineCheck['issues'] {
  const quantity = normalizeDecimalInput(raw);
  const valid = quantity !== '' && Decimal4StringSchema.safeParse(quantity).success;
  if (!valid) return ['invalidQuantity'];
  if (item && compareExact(quantity, addExact(item.availableQuantity, current)) > 0) {
    return ['exceeds'];
  }
  return [];
}

export function checkSelection(
  items: readonly ContractItemAvailability[],
  selection: readonly LineSelection[],
): LineCheck[] {
  return selection.map((line) => ({
    contractItemId: line.contractItemId,
    quantity: normalizeDecimalInput(line.quantity),
    issues: checkLine(
      items.find((item) => item.contractItemId === line.contractItemId),
      line.quantity,
    ),
  }));
}

/** The `{contractItemId, quantity}` lines for the API, or null while a quantity is not valid. */
export function linePayload(checks: readonly LineCheck[]): WorkOrderLineInput[] | null {
  if (checks.some((check) => check.issues.includes('invalidQuantity'))) return null;
  return checks.map((check) => ({
    contractItemId: check.contractItemId,
    quantity: check.quantity,
  }));
}

/** Toggles an item in the selection (a new pick starts with an empty quantity). */
export function toggleLine(
  selection: readonly LineSelection[],
  contractItemId: string,
): LineSelection[] {
  return selection.some((line) => line.contractItemId === contractItemId)
    ? selection.filter((line) => line.contractItemId !== contractItemId)
    : [...selection, { contractItemId, quantity: '' }];
}

export function setLineQuantity(
  selection: readonly LineSelection[],
  contractItemId: string,
  quantity: string,
): LineSelection[] {
  return selection.map((line) =>
    line.contractItemId === contractItemId ? { ...line, quantity } : line,
  );
}

// ---------- can the project get its work order (the web's work-order gate) ----------

export type GateBlock = 'NO_CONTRACT' | 'CONTRACT_NOT_APPROVED' | 'WORK_ORDER_EXISTS';

export type WorkOrderGate =
  | { status: 'exists'; workOrder: WorkOrderSummary }
  | { status: 'blocked'; reason: Exclude<GateBlock, 'WORK_ORDER_EXISTS'> }
  | { status: 'ready'; items: ContractItemAvailability[]; contractNumber: string };

const reasonOf = (error: unknown): string | null => {
  if (!(error instanceof ApiError)) return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : null;
};

/**
 * One work order per project (ADR-028), only under an approved contract: the work-order list,
 * then the contract-item availability, whose 409 NO_CONTRACT / CONTRACT_NOT_APPROVED explain a
 * missing contract. Any other failure is thrown.
 */
export async function readGate(api: {
  listWorkOrders: () => Promise<{ items: WorkOrderSummary[] }>;
  contractItems: () => Promise<{ items: ContractItemAvailability[]; contractNumber: string }>;
}): Promise<WorkOrderGate> {
  const existing = (await api.listWorkOrders()).items[0];
  if (existing) return { status: 'exists', workOrder: existing };
  try {
    const availability = await api.contractItems();
    return {
      status: 'ready',
      items: availability.items,
      contractNumber: availability.contractNumber,
    };
  } catch (error) {
    const reason = reasonOf(error);
    if (reason === 'NO_CONTRACT' || reason === 'CONTRACT_NOT_APPROVED') {
      return { status: 'blocked', reason };
    }
    throw error;
  }
}

// ---------- messages of a failed call (the web's work-order-error) ----------

export interface WorkOrderProblem {
  key: MessageKey;
  params?: Record<string, string>;
}

const INVOICED_REASONS = ['QUANTITY_BELOW_INVOICED'] as const;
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
 * The words of a failed work-order call: an ADR-028 409 reason with its figures, a number already
 * used in the project, a change made meanwhile (reload), else the generic error text.
 */
export function workOrderProblemOf(error: unknown): WorkOrderProblem {
  if (!(error instanceof ApiError)) return { key: 'errors.INTERNAL' };
  const reason = reasonOf(error);
  const known = [...WORK_ORDER_CONFLICT_REASONS, ...INVOICED_REASONS].find(
    (candidate) => candidate === reason,
  );
  if (error.code === 'CONFLICT' && known) {
    const details = error.details as Record<string, unknown>;
    const params: Record<string, string> = {};
    for (const key of PARAM_KEYS) {
      const value = details[key];
      if (typeof value === 'string' || typeof value === 'number') params[key] = String(value);
    }
    return { key: `workOrders.reasons.${known}` as MessageKey, params };
  }
  if (reason === 'VERSION_MISMATCH' || reason === 'STALE_VERSION') {
    return { key: 'workOrders.conflictOnUpdate' };
  }
  // A CONFLICT without a reason is the number already used in the project (as on the web).
  if (error.code === 'CONFLICT' && reason === null) return { key: 'workOrders.numberTaken' };
  return { key: `errors.${error.code}` as MessageKey };
}
