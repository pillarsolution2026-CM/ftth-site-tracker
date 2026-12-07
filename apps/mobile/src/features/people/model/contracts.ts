import {
  CreateContractRequestSchema,
  Decimal4StringSchema,
  Decimal6StringSchema,
  GROUP_NAME_MAX,
  ITEM_TEXT_LIMITS,
  WorkTypeSchema,
  normalizeDecimalInput,
  type ContractDetail,
  type ContractItem,
  type ContractItemInput,
  type CreateContractRequest,
  type UpdateContractRequest,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';
import { cleanWholeNumberInput, dateOrAsTyped } from '../../../shared/model/typed-input';

// ---------- the header (the web's contract-forms) ----------

export type ContractField =
  'number' | 'name' | 'client' | 'currency' | 'startsOn' | 'durationDays' | 'vatPercent' | 'notes';
export type ContractFormValues = Record<ContractField, string>;
export type ContractFormErrors = Partial<Record<ContractField, MessageKey>>;

export const EMPTY_CONTRACT_FORM: ContractFormValues = {
  number: '',
  name: '',
  client: '',
  currency: '',
  startsOn: '',
  durationDays: '',
  vatPercent: '',
  notes: '',
};

export function contractToForm(contract: ContractDetail): ContractFormValues {
  return {
    number: contract.number,
    name: contract.name,
    client: contract.client,
    currency: contract.currency,
    startsOn: contract.startsOn ?? '',
    durationDays: contract.durationDays === null ? '' : String(contract.durationDays),
    vatPercent: contract.vatPercent ?? '',
    notes: contract.notes ?? '',
  };
}

const MESSAGES: Record<ContractField, MessageKey> = {
  number: 'validation.required',
  name: 'validation.required',
  client: 'validation.required',
  currency: 'admin.validation.currency',
  startsOn: 'validation.date',
  durationDays: 'admin.contracts.validation.duration',
  vatPercent: 'admin.contracts.validation.vatPercent',
  notes: 'validation.tooLong',
};

type HeaderPayload = Omit<CreateContractRequest, 'currency'>;

function headerParts(values: ContractFormValues) {
  const errors: ContractFormErrors = {};
  const days = cleanWholeNumberInput(values.durationDays);
  const startsOn = dateOrAsTyped(values.startsOn);
  let durationDays: number | null = null;
  if (days !== '') {
    if (/^\d{1,5}$/.test(days)) durationDays = Number(days);
    else errors.durationDays = MESSAGES.durationDays;
  }
  const vat = normalizeDecimalInput(values.vatPercent);
  const payload: HeaderPayload = {
    number: values.number.trim(),
    name: values.name.trim(),
    client: values.client.trim(),
    startsOn: startsOn === '' ? null : startsOn,
    durationDays,
    vatPercent: vat === '' ? null : vat,
    notes: values.notes.trim() === '' ? null : values.notes.trim(),
  };
  return { payload, errors };
}

function issuesToErrors(issues: readonly { path: readonly PropertyKey[] }[]): ContractFormErrors {
  const errors: ContractFormErrors = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (typeof field === 'string' && field in MESSAGES) {
      errors[field as ContractField] ??= MESSAGES[field as ContractField];
    }
  }
  return errors;
}

export function validateCreateContract(
  values: ContractFormValues,
): { ok: true; payload: CreateContractRequest } | { ok: false; errors: ContractFormErrors } {
  const { payload, errors } = headerParts(values);
  const parsed = CreateContractRequestSchema.safeParse({
    ...payload,
    currency: values.currency.trim().toUpperCase(),
  });
  if (parsed.success && Object.keys(errors).length === 0) return { ok: true, payload: parsed.data };
  return {
    ok: false,
    errors: { ...(parsed.success ? {} : issuesToErrors(parsed.error.issues)), ...errors },
  };
}

/** An edit: the same fields without the currency (fixed after creation). */
export function validateUpdateContract(
  values: ContractFormValues,
):
  | { ok: true; payload: Omit<UpdateContractRequest, 'expectedVersion'> }
  | { ok: false; errors: ContractFormErrors } {
  const { payload, errors } = headerParts(values);
  const parsed = CreateContractRequestSchema.omit({ currency: true }).safeParse(payload);
  if (parsed.success && Object.keys(errors).length === 0) return { ok: true, payload: parsed.data };
  return {
    ok: false,
    errors: { ...(parsed.success ? {} : issuesToErrors(parsed.error.issues)), ...errors },
  };
}

// ---------- a BOQ line ----------

export interface LineFormValues {
  kind: 'item' | 'heading';
  code: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  workType: string;
}
export type LineField = Exclude<keyof LineFormValues, 'kind'>;
export type LineFormErrors = Partial<Record<LineField, MessageKey>>;

export const emptyLineForm = (kind: 'item' | 'heading'): LineFormValues => ({
  kind,
  code: '',
  description: '',
  unit: '',
  quantity: '',
  unitPrice: '',
  workType: '',
});

export function lineToForm(item: ContractItem): LineFormValues {
  return {
    kind: item.kind,
    code: item.code,
    description: item.description ?? '',
    unit: item.unit ?? '',
    quantity: item.quantity ?? '',
    unitPrice: item.unitPrice ?? '',
    workType: item.workType ?? '',
  };
}

/** The web's checks: a heading needs a code; an item every field, 4 / 6 decimals, a work type. */
export function validateLineForm(
  values: LineFormValues,
): { ok: true; data: ContractItemInput } | { ok: false; errors: LineFormErrors } {
  const errors: LineFormErrors = {};
  const text = (field: 'code' | 'description' | 'unit', required: boolean): string => {
    const value = values[field].trim();
    if (value === '' && required) errors[field] = 'validation.required';
    else if (value.length > ITEM_TEXT_LIMITS[field]) errors[field] = 'validation.tooLong';
    return value;
  };
  if (values.kind === 'heading') {
    const code = text('code', true);
    const description = text('description', false);
    if (Object.keys(errors).length > 0) return { ok: false, errors };
    return {
      ok: true,
      data: { kind: 'heading', code, description: description === '' ? null : description },
    };
  }
  const code = text('code', true);
  const description = text('description', true);
  const unit = text('unit', true);
  const decimal = (field: 'quantity' | 'unitPrice'): string => {
    const value = normalizeDecimalInput(values[field]);
    const schema = field === 'quantity' ? Decimal4StringSchema : Decimal6StringSchema;
    if (value === '') errors[field] = 'validation.required';
    else if (!schema.safeParse(value).success) {
      errors[field] = field === 'unitPrice' ? 'validation.priceDecimal' : 'validation.decimal';
    }
    return value;
  };
  const quantity = decimal('quantity');
  const unitPrice = decimal('unitPrice');
  const workType = WorkTypeSchema.safeParse(values.workType);
  if (!workType.success) errors.workType = 'validation.required';
  if (Object.keys(errors).length > 0 || !workType.success) return { ok: false, errors };
  return {
    ok: true,
    data: { kind: 'item', code, description, unit, quantity, unitPrice, workType: workType.data },
  };
}

/** Other lines with this code (a repeat needs the admin's «keep separate»). */
export function findDuplicateLines(
  items: readonly ContractItem[],
  code: string,
  ignoreItemId?: string,
): ContractItem[] {
  return items.filter((item) => item.code === code && item.id !== ignoreItemId);
}

/** Depth of each line under its parent codes, for the indent. */
export function boqDepths(items: readonly ContractItem[]): Map<string, number> {
  const parentOfCode = new Map<string, string | null>();
  for (const item of items) {
    if (!parentOfCode.has(item.code)) parentOfCode.set(item.code, item.parentCode);
  }
  const depths = new Map<string, number>();
  for (const item of items) {
    let depth = 0;
    let parent = item.parentCode;
    const seen = new Set<string>();
    while (parent !== null && !seen.has(parent)) {
      seen.add(parent);
      depth += 1;
      parent = parentOfCode.get(parent) ?? null;
    }
    depths.set(item.id, depth);
  }
  return depths;
}

/** Code or description match; an empty search keeps every line. */
export function lineMatches(item: ContractItem, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (needle === '') return true;
  return (
    item.code.toLowerCase().includes(needle) ||
    (item.description ?? '').toLowerCase().includes(needle)
  );
}

// ---------- groups (ADR-048) ----------

export interface GroupFormValues {
  main: string;
  sub: string;
}
export type GroupFormErrors = Partial<Record<keyof GroupFormValues, MessageKey>>;

export function validateGroupForm(
  values: GroupFormValues,
): { ok: true; main: string; sub: string | null } | { ok: false; errors: GroupFormErrors } {
  const main = values.main.trim();
  const sub = values.sub.trim();
  const errors: GroupFormErrors = {};
  if (main === '') errors.main = 'validation.required';
  else if (main.length > GROUP_NAME_MAX) errors.main = 'validation.tooLong';
  if (sub.length > GROUP_NAME_MAX) errors.sub = 'validation.tooLong';
  if (errors.main || errors.sub) return { ok: false, errors };
  return { ok: true, main, sub: sub === '' ? null : sub };
}

/** Group names already used in this contract, offered as quick picks. */
export function groupSuggestions(items: readonly ContractItem[]): {
  mains: string[];
  subs: string[];
} {
  const mains = new Set<string>();
  const subs = new Set<string>();
  for (const item of items) {
    const group = item.group?.group;
    if (!group) continue;
    mains.add(group.main);
    if (group.sub) subs.add(group.sub);
  }
  return { mains: [...mains].sort(), subs: [...subs].sort() };
}

export const isUngrouped = (item: ContractItem): boolean =>
  item.kind === 'item' && item.group?.source === 'none';

// ---------- errors ----------

const REASON_KEYS: Readonly<Record<string, MessageKey>> = {
  STALE_VERSION: 'admin.contracts.reasons.STALE_VERSION',
  CONTRACT_APPROVED: 'admin.contracts.reasons.CONTRACT_APPROVED',
  DUPLICATE_CODE: 'admin.contracts.reasons.DUPLICATE_CODE',
  LINE_TAKEN: 'admin.contracts.reasons.LINE_TAKEN',
  DUPLICATE_NUMBER: 'admin.contracts.reasons.DUPLICATE_NUMBER',
  NO_PRICED_ITEMS: 'admin.contracts.reasons.NO_PRICED_ITEMS',
  CONTRACT_ITEMS_UNGROUPED: 'admin.contracts.reasons.CONTRACT_ITEMS_UNGROUPED',
};

const reasonOf = (error: unknown): string | null => {
  if (!(error instanceof ApiError)) return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : null;
};

/** A failed contract call: its reason when known, else its error code's text. */
export function contractErrorKey(error: unknown): MessageKey {
  if (!(error instanceof ApiError)) return 'errors.INTERNAL';
  const reason = reasonOf(error);
  return (reason ? REASON_KEYS[reason] : undefined) ?? `errors.${error.code}`;
}

export const isStaleVersion = (error: unknown): boolean => reasonOf(error) === 'STALE_VERSION';

/** The codes of CONTRACT_ITEMS_UNGROUPED (approve), else none. */
export function ungroupedCodesOf(error: unknown): string[] {
  if (!(error instanceof ApiError)) return [];
  const codes = (error.details as { codes?: unknown } | undefined)?.codes;
  return Array.isArray(codes)
    ? codes.filter((code): code is string => typeof code === 'string')
    : [];
}
