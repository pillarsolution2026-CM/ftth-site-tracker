import {
  CONTRACTOR_CONFLICT_REASONS,
  ContractorInputSchema,
  Decimal4StringSchema,
  Decimal6StringSchema,
  PhoneSchema,
  addExact,
  compareExact,
  multiplyExact,
  INVISIBLE_MARKS,
  normalizeDecimalInput,
  scopeKeyOf,
  type Contractor,
  type ContractorInput,
  type ContractorLine,
  type ContractorLineAvailability,
} from '@ftth/shared';
import { ltr, type MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';
import { dateOrAsTyped } from '../../../shared/model/typed-input';

/** A message key with the figures it needs. */
export interface Msg {
  key: MessageKey;
  params?: Record<string, string>;
}

const msg = (key: MessageKey, params?: Record<string, string>): Msg =>
  params ? { key, params } : { key };

/** Translates a message: figures, codes and dates isolated left-to-right; an empty scope = whole line. */
export function translateMsg(
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
  message: Msg,
): string {
  const params = Object.fromEntries(
    Object.entries(message.params ?? {}).map(([key, value]) => [
      key,
      key === 'scope' ? value || t('contractors.scope.whole') : ltr(value),
    ]),
  );
  return t(message.key, params);
}

// ---------- errors (the web's contractorErrorMsg) ----------

const PARAM_KEYS = [
  'code',
  'workOrderQuantity',
  'reservedQuantity',
  'requestedQuantity',
  'availableQuantity',
  'contractPrice',
  'requestedPrice',
  'latestEffectiveFrom',
  'scope',
  'otherScopesPrice',
  'maxAllowedPrice',
  'recordedQuantity',
] as const;

/** A failed contractor call: the 409 reason in words with its figures, else the error code's text. */
export function contractorErrorMsg(error: unknown): Msg {
  if (!(error instanceof ApiError)) return msg('errors.INTERNAL');
  const details = error.details;
  if (error.code === 'CONFLICT' && typeof details === 'object' && details !== null) {
    const record = details as Record<string, unknown>;
    if (record.reason === 'STALE_VERSION') return msg('contractors.reasons.STALE_VERSION');
    if (record.reason === 'EMAIL_TAKEN') return msg('admin.users.emailTaken');
    const reason = CONTRACTOR_CONFLICT_REASONS.find((candidate) => candidate === record.reason);
    if (reason) {
      const params: Record<string, string> = {};
      for (const key of PARAM_KEYS) {
        const value = record[key];
        if (typeof value === 'string' || typeof value === 'number') params[key] = String(value);
      }
      if (reason === 'QUANTITY_EXCEEDS_WORK_ORDER') params.scope ??= '';
      return msg(`contractors.reasons.${reason}`, params);
    }
  }
  return msg(`errors.${error.code}`);
}

// ---------- the shared list ----------

export type ContractorField =
  'name' | 'contactName' | 'contactPhone' | 'commercialRegister' | 'taxCard';
export type ContractorFormValues = Record<ContractorField, string>;
export type ContractorFormErrors = Partial<Record<ContractorField, MessageKey>>;

export const EMPTY_CONTRACTOR_FORM: ContractorFormValues = {
  name: '',
  contactName: '',
  contactPhone: '',
  commercialRegister: '',
  taxCard: '',
};

export function contractorToForm(contractor: Contractor): ContractorFormValues {
  return {
    name: contractor.name,
    contactName: contractor.contactName,
    contactPhone: contractor.contactPhone,
    commercialRegister: contractor.commercialRegister ?? '',
    taxCard: contractor.taxCard ?? '',
  };
}

const CONTRACTOR_MESSAGES: Record<ContractorField, MessageKey> = {
  name: 'validation.required',
  contactName: 'validation.required',
  contactPhone: 'contractors.validation.phone',
  commercialRegister: 'validation.tooLong',
  taxCard: 'validation.tooLong',
};

/** The web's checks: name, contact and phone required; empty optional fields become null. */
export function validateContractorForm(
  values: ContractorFormValues,
): { ok: true; payload: ContractorInput } | { ok: false; errors: ContractorFormErrors } {
  const optional = (value: string) => (value.trim() === '' ? null : value.trim());
  const input = {
    name: values.name.trim(),
    contactName: values.contactName.trim(),
    contactPhone: values.contactPhone.replace(INVISIBLE_MARKS, '').trim(),
    commercialRegister: optional(values.commercialRegister),
    taxCard: optional(values.taxCard),
  };
  const errors: ContractorFormErrors = {};
  if (input.name === '') errors.name = CONTRACTOR_MESSAGES.name;
  if (input.contactName === '') errors.contactName = CONTRACTOR_MESSAGES.contactName;
  if (!PhoneSchema.safeParse(input.contactPhone).success) {
    errors.contactPhone =
      input.contactPhone === '' ? 'validation.required' : CONTRACTOR_MESSAGES.contactPhone;
  }
  const parsed = ContractorInputSchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (typeof field === 'string' && field in CONTRACTOR_MESSAGES) {
        errors[field as ContractorField] ??= CONTRACTOR_MESSAGES[field as ContractorField];
      }
    }
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, payload: input };
}

// ---------- lines ----------

/** The price in force now: the newest one (prices come oldest first). */
export function latestPrice(line: ContractorLine) {
  return line.prices[line.prices.length - 1];
}

/** Exact total of a contractor: Σ quantity × latest price. */
export function registrationTotal(lines: readonly ContractorLine[]): string {
  return addExact(
    '0',
    ...lines.map((line) => multiplyExact(line.quantity, latestPrice(line)?.unitPrice ?? '0')),
  );
}

/** The usage of the line's own scope in the work-order line's availability, if any. */
export function scopeUsageOf(
  line: ContractorLine,
  availability: ContractorLineAvailability | undefined,
) {
  const key = scopeKeyOf(line.scope);
  return availability?.scopes.find((entry) => scopeKeyOf(entry.scope) === key);
}

/** A new quantity: above 0, 4 decimals, at most what is free for the scope plus what the line holds. */
export function validateLineQuantity(
  raw: string,
  line: ContractorLine,
  availability: ContractorLineAvailability | undefined,
): { ok: true; quantity: string } | { ok: false; error: Msg } {
  const value = normalizeDecimalInput(raw);
  if (!Decimal4StringSchema.safeParse(value).success || compareExact(value, '0') <= 0) {
    return { ok: false, error: msg('contractors.validation.quantity') };
  }
  const usage = scopeUsageOf(line, availability);
  const max = usage ? addExact(usage.availableQuantity, line.quantity) : null;
  if (max !== null && compareExact(value, max) > 0) {
    return { ok: false, error: msg('contractors.validation.quantityMax', { available: max }) };
  }
  return { ok: true, quantity: value };
}

/** The most a new price of this line's scope may be (room under the contract price + its own). */
export function maxAllowedPriceOf(
  line: ContractorLine,
  availability: ContractorLineAvailability | undefined,
): string {
  if (!availability) return line.contractPrice;
  const usage = scopeUsageOf(line, availability);
  return addExact(availability.priceRoom, usage?.highestPrice ?? '0');
}

export interface PriceFormErrors {
  effectiveFrom?: Msg;
  unitPrice?: Msg;
}

/** A dated price: after the latest price date, 6 decimals, within the allowed maximum. */
export function validatePriceForm(
  values: { effectiveFrom: string; unitPrice: string },
  line: ContractorLine,
  availability: ContractorLineAvailability | undefined,
):
  | { ok: true; payload: { effectiveFrom: string; unitPrice: string } }
  | { ok: false; errors: PriceFormErrors } {
  const errors: PriceFormErrors = {};
  const date = dateOrAsTyped(values.effectiveFrom);
  const latest = latestPrice(line)?.effectiveFrom ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    errors.effectiveFrom = msg('contractors.validation.date');
  } else if (latest !== '' && date <= latest) {
    errors.effectiveFrom = msg('contractors.validation.priceDate', { latest });
  }
  const price = normalizeDecimalInput(values.unitPrice);
  const maxAllowed = maxAllowedPriceOf(line, availability);
  if (!Decimal6StringSchema.safeParse(price).success) {
    errors.unitPrice = msg('contractors.validation.price');
  } else if (compareExact(price, maxAllowed) > 0) {
    errors.unitPrice = msg('contractors.validation.priceMaxAllowed', { maxAllowed });
  }
  if (errors.effectiveFrom || errors.unitPrice) return { ok: false, errors };
  return { ok: true, payload: { effectiveFrom: date, unitPrice: price } };
}
