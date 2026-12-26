import {
  INVOICE_FILE_CONFLICT_REASONS,
  TAKEOFF_SHEETS_CONFLICT_REASONS,
  CERTIFICATE_MATERIALS_CONFLICT_REASONS,
  type CertificateMaterialsConflictReason,
  type TakeoffSheetsConflictReason,
  INVOICE_TEMPLATE_LABELS,
  type InvoiceFileConflictReason,
  type InvoiceTemplateLabel,
  CERTIFICATE_CONFLICT_REASONS,
  CertificateScopeSchema,
  addExact,
  compareExact,
  normalizeDecimalInput,
  roundForDisplay,
  type Certificate,
  type CertificateConflictReason,
  type CertificateOptionsResponse,
  type CertificatePart,
  type CertificateScope,
  type RecordClientApprovalRequest,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { partPickable } from './readiness-model';
import { ApiClientError, errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';

// ---------------------------------------------------------------------------------------------
// Display (the only place that rounds; never Number()/parseFloat on money or quantities)
// ---------------------------------------------------------------------------------------------

/** Line money: 2 decimals. */
export const lineMoneyText = (value: string): string => roundForDisplay(value, 2);
/** Totals: 3 decimals. */
export const totalMoneyText = (value: string): string => roundForDisplay(value, 3);

export const textOrDash = (value: string | null): string => value ?? '—';

/** Today's calendar date in Cairo, `YYYY-MM-DD` (the default issue / approval date). */
export function todayInCairo(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export const isIsoDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

// ---------------------------------------------------------------------------------------------
// Errors: a clear message for every conflict reason
// ---------------------------------------------------------------------------------------------

export const REASON_MESSAGES: Readonly<Record<CertificateConflictReason, MessageKey>> = {
  VERSION_CHANGED: 'certificates.reasons.VERSION_CHANGED',
  NOT_DRAFT: 'certificates.reasons.NOT_DRAFT',
  NOT_ISSUED: 'certificates.reasons.NOT_ISSUED',
  FINAL: 'certificates.reasons.FINAL',
  NOTHING_TO_INVOICE: 'certificates.reasons.NOTHING_TO_INVOICE',
  SITE_NOT_IN_WORK_ORDER: 'certificates.reasons.SITE_NOT_IN_WORK_ORDER',
  CABINET_NOT_FOUND: 'certificates.reasons.CABINET_NOT_FOUND',
  ELEMENT_NOT_FOUND: 'certificates.reasons.ELEMENT_NOT_FOUND',
  OUTSIDE_ZONE_WORK: 'certificates.reasons.OUTSIDE_ZONE_WORK',
  PLANNING_MISSING: 'certificates.reasons.PLANNING_MISSING',
  CUT_NOT_AVAILABLE: 'certificates.reasons.CUT_NOT_AVAILABLE',
  CLIENT_QUANTITY_ABOVE_CERTIFICATE: 'certificates.reasons.CLIENT_QUANTITY_ABOVE_CERTIFICATE',
  VAT_PERCENT_MISSING: 'certificates.reasons.VAT_PERCENT_MISSING',
  OVERLAPS_DRAFT: 'certificates.reasons.OVERLAPS_DRAFT',
  CABINET_NOT_FINISHED: 'certificates.reasons.CABINET_NOT_FINISHED',
  ELEMENT_NOT_FINISHED: 'certificates.reasons.ELEMENT_NOT_FINISHED',
  NUMBERS_INVALID: 'certificates.reasons.NUMBERS_INVALID',
};

function knownReason(error: unknown): CertificateConflictReason | null {
  const reason = errorReasonOf(error);
  return (CERTIFICATE_CONFLICT_REASONS as readonly string[]).includes(reason ?? '')
    ? (reason as CertificateConflictReason)
    : null;
}

/** Message of a failed certificate call: the 409 `details.reason` when known, else the code. */
export function certificateErrorKey(error: unknown): MessageKey {
  const reason = knownReason(error);
  return reason ? REASON_MESSAGES[reason] : `errors.${errorCodeOf(error)}`;
}

export const INVOICE_REASON_MESSAGES: Readonly<Record<InvoiceFileConflictReason, MessageKey>> = {
  NOT_ISSUED: 'certificates.invoice.reasons.NOT_ISSUED',
  TEMPLATE_MISSING: 'certificates.invoice.reasons.TEMPLATE_MISSING',
  TEMPLATE_LABELS_MISSING: 'certificates.invoice.reasons.TEMPLATE_LABELS_MISSING',
  VERSION_NOT_FOUND: 'certificates.invoice.reasons.VERSION_NOT_FOUND',
};

export interface InvoiceError {
  key: MessageKey;
  /** TEMPLATE_LABELS_MISSING: the Arabic texts of the labels the template lacks. */
  missing: string[];
}

/** Message of a failed invoice download: the 409 reason, with the missing labels when given. */
export function invoiceErrorOf(error: unknown): InvoiceError {
  const reason = errorReasonOf(error);
  if (!(INVOICE_FILE_CONFLICT_REASONS as readonly string[]).includes(reason ?? '')) {
    return { key: `errors.${errorCodeOf(error)}`, missing: [] };
  }
  const known = reason as InvoiceFileConflictReason;
  const details = error instanceof ApiClientError ? error.details : null;
  const raw =
    known === 'TEMPLATE_LABELS_MISSING' && typeof details === 'object' && details !== null
      ? (details as { missing?: unknown }).missing
      : null;
  const missing = (Array.isArray(raw) ? raw : []).flatMap((label: unknown) =>
    typeof label === 'string' && label in INVOICE_TEMPLATE_LABELS
      ? [INVOICE_TEMPLATE_LABELS[label as InvoiceTemplateLabel]]
      : [],
  );
  return { key: INVOICE_REASON_MESSAGES[known], missing };
}

export const SHEET_REASON_MESSAGES: Readonly<Record<TakeoffSheetsConflictReason, MessageKey>> = {
  NOT_ISSUED: 'certificates.sheets.reasons.NOT_ISSUED',
  VERSION_NOT_FOUND: 'certificates.sheets.reasons.VERSION_NOT_FOUND',
  NOTHING_OF_KIND: 'certificates.sheets.reasons.NOTHING_OF_KIND',
};

/** Message of a failed takeoff-sheet download: the 409 reason, else the error code. */
export function sheetErrorKey(error: unknown): MessageKey {
  const reason = errorReasonOf(error);
  return (TAKEOFF_SHEETS_CONFLICT_REASONS as readonly string[]).includes(reason ?? '')
    ? SHEET_REASON_MESSAGES[reason as TakeoffSheetsConflictReason]
    : `errors.${errorCodeOf(error)}`;
}

export const MATERIALS_REASON_MESSAGES: Readonly<
  Record<CertificateMaterialsConflictReason, MessageKey>
> = {
  NOT_ISSUED: 'certificates.materials.reasons.NOT_ISSUED',
  VERSION_NOT_FOUND: 'certificates.materials.reasons.VERSION_NOT_FOUND',
  NOTHING_OF_KIND: 'certificates.materials.reasons.NOTHING_OF_KIND',
};

/** Message of a failed materials-sheet download: the 409 reason, else the error code. */
export function materialsErrorKey(error: unknown): MessageKey {
  const reason = errorReasonOf(error);
  return (CERTIFICATE_MATERIALS_CONFLICT_REASONS as readonly string[]).includes(reason ?? '')
    ? MATERIALS_REASON_MESSAGES[reason as CertificateMaterialsConflictReason]
    : `errors.${errorCodeOf(error)}`;
}

export const isVersionChanged = (error: unknown): boolean =>
  knownReason(error) === 'VERSION_CHANGED';

// ---------------------------------------------------------------------------------------------
// Checks (shown before issue)
// ---------------------------------------------------------------------------------------------

export const hasOutsideZone = (certificate: Certificate): boolean =>
  certificate.checks.outsideZone.length > 0;
export const hasUnfinished = (certificate: Certificate): boolean =>
  certificate.checks.unfinished.length > 0;
export const hasNumberProblems = (certificate: Certificate): boolean =>
  certificate.checks.numbers.length > 0;
export const hasPlanningMissing = (certificate: Certificate): boolean =>
  certificate.checks.planningMissing.length > 0;

/** Issue (or a revision) is blocked by work outside every zone, an unfinished pick, wrong numbers, or a missing contract VAT %. */
export function issueBlocked(certificate: Certificate): boolean {
  return (
    hasOutsideZone(certificate) ||
    hasUnfinished(certificate) ||
    hasNumberProblems(certificate) ||
    certificate.totals.vatPercent === null
  );
}

// ---------------------------------------------------------------------------------------------
// Scope picker
// ---------------------------------------------------------------------------------------------

export type PartChoice = CertificatePart | '';

export interface ScopeDraft {
  siteIds: string[];
  /** Part per Secondary cabinet, key = `siteId::cabinetName`. */
  cabinets: Record<string, PartChoice>;
  /** Part per General element, key = featureId. */
  elements: Record<string, PartChoice>;
  /** Client cut quantity to add back per item (text as typed). */
  cuts: Record<string, string>;
}

export const EMPTY_SCOPE_DRAFT: ScopeDraft = { siteIds: [], cabinets: {}, elements: {}, cuts: {} };

export const cabinetKey = (siteId: string, cabinetName: string): string =>
  `${siteId}::${cabinetName}`;

/** A part can be picked only when something of it is open and finished (ADR-097). */
export const partAvailable = partPickable;

export function scopeToDraft(scope: CertificateScope): ScopeDraft {
  return {
    siteIds: [...scope.siteIds],
    cabinets: Object.fromEntries(
      scope.cabinets.map((c) => [cabinetKey(c.siteId, c.cabinetName), c.part]),
    ),
    elements: Object.fromEntries(scope.mainElements.map((e) => [e.featureId, e.part])),
    cuts: Object.fromEntries(scope.addClientCuts.map((c) => [c.workOrderItemId, c.quantity])),
  };
}

export type ScopeErrors = {
  /** No site picked. */
  sites?: true;
  /** Nothing picked: no cabinet, element or cut. */
  empty?: true;
  /** Cut text per item: not a quantity, zero, or above what is open. */
  cuts: Record<string, MessageKey>;
};

export type ScopeResult =
  { ok: true; scope: CertificateScope } | { ok: false; errors: ScopeErrors };

const QUANTITY = /^\d+(\.\d{1,4})?$/;
const ZERO = /^0(\.0+)?$/;

/** Validates one cut text against what is open (exact compare, never a float). */
export function cutError(text: string, open: string): MessageKey | null {
  const value = normalizeDecimalInput(text);
  if (value === '') return null;
  if (!QUANTITY.test(value) || ZERO.test(value)) return 'certificates.picker.cutInvalid';
  return compareExact(value, open) > 0 ? 'certificates.picker.cutAboveOpen' : null;
}

/**
 * The options of an edit or a revision: what the API offers plus what the certificate already
 * holds, so nothing it holds is hidden (and dropped) or refused. A cabinet that a newer
 * version of its drawing no longer has comes back, the stored parts stay pickable, and an issued certificate's own client
 * cut counts as open again (it is in force, so the API no longer lists it).
 */
export function optionsWithStored(
  options: CertificateOptionsResponse,
  certificate: Certificate,
): CertificateOptionsResponse {
  const { scope } = certificate;
  const withPart = <T extends { civilOpen: boolean; installationOpen: boolean }>(
    open: T,
    part: CertificatePart | undefined,
  ): T => ({
    ...open,
    civilOpen: open.civilOpen || part === 'civil' || part === 'both',
    installationOpen: open.installationOpen || part === 'installation' || part === 'both',
  });
  const cabinetParts = new Map(
    scope.cabinets.map((c) => [cabinetKey(c.siteId, c.cabinetName), c.part]),
  );
  const elementParts = new Map(scope.mainElements.map((e) => [e.featureId, e.part]));
  const listed = new Set(options.cabinets.map((c) => cabinetKey(c.siteId, c.cabinetName)));
  const missing = scope.cabinets
    .filter((c) => !listed.has(cabinetKey(c.siteId, c.cabinetName)))
    .map(({ siteId, cabinetName }) => ({
      siteId,
      cabinetName,
      civilOpen: false,
      installationOpen: false,
    }));
  const own =
    certificate.status === 'draft'
      ? new Map<string, string>()
      : new Map(scope.addClientCuts.map((cut) => [cut.workOrderItemId, cut.quantity]));
  const listedCuts = new Set(options.clientCuts.map((cut) => cut.workOrderItemId));
  const usedCuts = [...own].flatMap(([workOrderItemId, quantity]) => {
    if (listedCuts.has(workOrderItemId)) return [];
    const line = certificate.lines.find((l) => l.workOrderItemId === workOrderItemId);
    const { code = '', description = '', unit = '' } = line ?? {};
    return [{ workOrderItemId, code, description, unit, open: quantity }];
  });
  return {
    ...options,
    cabinets: [...options.cabinets, ...missing].map((c) =>
      withPart(c, cabinetParts.get(cabinetKey(c.siteId, c.cabinetName))),
    ),
    mainElements: options.mainElements.map((e) => withPart(e, elementParts.get(e.featureId))),
    clientCuts: [
      ...options.clientCuts.map((cut) => ({
        ...cut,
        open: addExact(cut.open, own.get(cut.workOrderItemId) ?? '0'),
      })),
      ...usedCuts,
    ],
  };
}

/**
 * Builds the request scope from the picks; picks of unticked sites are left out. A Main element of
 * the `stored` scope that the options no longer list (not in the newer version of its drawing) is kept: an edit
 * never drops it silently.
 */
export function buildScope(
  options: CertificateOptionsResponse,
  draft: ScopeDraft,
  stored: CertificateScope | null = null,
): ScopeResult {
  const sites = new Set(draft.siteIds);
  const siteIds = options.sites.filter((s) => sites.has(s.id)).map((s) => s.id);
  const errors: ScopeErrors = { cuts: {} };
  if (siteIds.length === 0) errors.sites = true;

  const cabinets = options.cabinets.flatMap((cabinet) => {
    const part = draft.cabinets[cabinetKey(cabinet.siteId, cabinet.cabinetName)] ?? '';
    return part !== '' && sites.has(cabinet.siteId)
      ? [{ siteId: cabinet.siteId, cabinetName: cabinet.cabinetName, part }]
      : [];
  });
  const mainElements = options.mainElements.flatMap((element) => {
    const part = draft.elements[element.featureId] ?? '';
    return part !== '' && sites.has(element.siteId) ? [{ featureId: element.featureId, part }] : [];
  });
  const listedElements = new Set(options.mainElements.map((e) => e.featureId));
  mainElements.push(
    ...(stored?.mainElements ?? []).filter((e) => !listedElements.has(e.featureId)),
  );
  const addClientCuts = options.clientCuts.flatMap((cut) => {
    const text = normalizeDecimalInput(draft.cuts[cut.workOrderItemId] ?? '');
    if (text === '') return [];
    const problem = cutError(text, cut.open);
    if (problem) {
      errors.cuts[cut.workOrderItemId] = problem;
      return [];
    }
    return [{ workOrderItemId: cut.workOrderItemId, quantity: text }];
  });

  if (cabinets.length + mainElements.length + addClientCuts.length === 0 && !errors.sites) {
    errors.empty = true;
  }
  if (errors.sites || errors.empty || Object.keys(errors.cuts).length > 0) {
    return { ok: false, errors };
  }
  const parsed = CertificateScopeSchema.safeParse({
    siteIds,
    cabinets,
    mainElements,
    addClientCuts,
  });
  return parsed.success
    ? { ok: true, scope: parsed.data }
    : { ok: false, errors: { empty: true, cuts: {} } };
}

// ---------------------------------------------------------------------------------------------
// Client approval
// ---------------------------------------------------------------------------------------------

export interface ApprovalForm {
  approvedOn: string;
  note: string;
  /** Client quantity per item (text as typed); missing = the line quantity. */
  quantities: Record<string, string>;
}

export const clientQuantityOf = (form: ApprovalForm, line: Certificate['lines'][number]): string =>
  form.quantities[line.workOrderItemId] ?? line.quantity;

/** Error of one client quantity: not a quantity, or above the line (exact compare). */
export function approvalLineError(text: string, lineQuantity: string): MessageKey | null {
  const value = normalizeDecimalInput(text);
  if (!QUANTITY.test(value)) return 'certificates.approval.invalid';
  return compareExact(value, lineQuantity) > 0 ? 'certificates.approval.aboveLine' : null;
}

export type ApprovalResult =
  | { ok: true; request: Omit<RecordClientApprovalRequest, 'expectedVersion'> }
  | { ok: false; lineErrors: Record<string, MessageKey>; dateError: boolean };

export function buildApproval(certificate: Certificate, form: ApprovalForm): ApprovalResult {
  const lineErrors: Record<string, MessageKey> = {};
  const lines = certificate.lines.map((line) => {
    const text = normalizeDecimalInput(clientQuantityOf(form, line));
    const problem = approvalLineError(text, line.quantity);
    if (problem) lineErrors[line.workOrderItemId] = problem;
    return { workOrderItemId: line.workOrderItemId, clientQuantity: text };
  });
  const dateError = !isIsoDate(form.approvedOn);
  if (dateError || Object.keys(lineErrors).length > 0) return { ok: false, lineErrors, dateError };
  const note = form.note.trim();
  return {
    ok: true,
    request: { approvedOn: form.approvedOn, lines, note: note === '' ? null : note },
  };
}
