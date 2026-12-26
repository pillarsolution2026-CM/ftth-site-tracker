import {
  CERTIFICATE_CONFLICT_REASONS,
  FEATURE_TYPES,
  compareElements,
  type RouteEnds,
  type FeatureType,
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
  type CertificateStatus,
  type MeResponse,
  type RecordClientApprovalRequest,
} from '@ftth/shared';
import { elementName as nameOf, ltr, type Locale } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';
import { partPickable, type StageOpen } from './readiness';

/**
 * Who sees «المستخلصات والحصر» on a project (ADR-074 part 2): a platform admin, or an admin / PM
 * of that project — the roles holding `certificates:read` and `certificates:write` (prices). The
 * server still checks every call.
 */
export function mayUseFinance(
  me: Pick<MeResponse, 'isAdmin' | 'memberships'>,
  projectId: string,
): boolean {
  if (me.isAdmin) return true;
  return me.memberships.some(
    (membership) =>
      membership.projectId === projectId &&
      (membership.role === 'admin' || membership.role === 'pm'),
  );
}

// ---------- display (the only place that rounds; never Number() on money) ----------

/** Line money: 2 decimals, as the web. */
export const lineMoneyText = (value: string): string => roundForDisplay(value, 2);
/** Totals: 3 decimals, as the web. */
export const totalMoneyText = (value: string): string => roundForDisplay(value, 3);

/**
 * A certificate's title: its kind, then its number kept left to right («مستخلص مقاول 1»). No «#»:
 * on an Arabic line it was read «1#» (user test 2026-12-23, item 17). A draft has no number yet:
 * its status says «مسودة» once, beside the title (item 18).
 */
export const certificateTitle = (kind: string, number: number | null): string =>
  number === null ? kind : `${kind} ${ltr(String(number))}`;

export function statusTone(status: CertificateStatus): 'neutral' | 'brand' | 'success' {
  if (status === 'client_approved') return 'success';
  return status === 'issued' ? 'brand' : 'neutral';
}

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

export const isIsoDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value.trim());

/** The element type of a certificate option or check, when it is one the app names. */
export const knownFeatureType = (type: string): FeatureType | null =>
  (FEATURE_TYPES as readonly string[]).includes(type) ? (type as FeatureType) : null;

/** A certificate option or check element: its type and code; a route's length and end codes. */
export interface FinanceElement {
  featureType: string;
  featureCode: string | null;
  lengthM?: string | null | undefined;
  routeEnds?: RouteEnds | undefined;
}

/**
 * An element's name (ADR-091): its type, then its code kept left-to-right («وصلة J1»); a route by
 * the codes at its ends and its length. An unknown type shows its code alone, else a dash.
 */
export function elementName(element: FinanceElement, locale: Locale): string {
  const type = knownFeatureType(element.featureType);
  if (!type) return element.featureCode ? ltr(element.featureCode) : '—';
  return nameOf(locale, {
    type,
    code: element.featureCode,
    lengthM: element.lengthM,
    routeEnds: element.routeEnds,
  });
}

/** Elements in reading order: by type, then codes as numbers; a route by its ends (item 20). */
export const byElementOrder = (a: FinanceElement, b: FinanceElement): number =>
  compareElements(
    { type: a.featureType, code: a.featureCode, routeEnds: a.routeEnds },
    { type: b.featureType, code: b.featureCode, routeEnds: b.routeEnds },
  );

// ---------- errors ----------

export type FinanceProblem =
  | { kind: 'offline' }
  | { kind: 'failed' }
  /** 429: the certificate routes allow so many calls a minute. */
  | { kind: 'rateLimited' }
  /** The project has no work order under a contract yet: nothing to list, not a failure. */
  | { kind: 'noContract' }
  /** `details` is what the server adds to the refusal (the unfinished picks, the numbers). */
  | { kind: 'conflict'; reason: CertificateConflictReason; details?: unknown };

/** A failed call: the 409 `details.reason` of the certificate rules, offline, or anything else. */
export function financeProblemOf(error: unknown): FinanceProblem {
  if (error instanceof ApiError) {
    if (error.code === 'NETWORK') return { kind: 'offline' };
    if (error.status === 429 || error.code === 'RATE_LIMITED') return { kind: 'rateLimited' };
    const reason = (error.details as { reason?: unknown } | undefined)?.reason;
    if (
      error.status === 409 &&
      typeof reason === 'string' &&
      (CERTIFICATE_CONFLICT_REASONS as readonly string[]).includes(reason)
    ) {
      const details = (error.details as { picks?: unknown; problems?: unknown } | undefined) ?? {};
      return {
        kind: 'conflict',
        reason: reason as CertificateConflictReason,
        ...(details.picks !== undefined || details.problems !== undefined
          ? { details: details.picks ?? details.problems }
          : {}),
      };
    }
  }
  return { kind: 'failed' };
}

/**
 * A failed project list (client or contractor certificates). The project itself passed the
 * server's access check, so a 404 there means it has no work order under a contract yet
 * (`contextOf` in the API): the screen says so instead of «حصلت مشكلة».
 */
export function financeListProblemOf(error: unknown): FinanceProblem {
  if (error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND') {
    return { kind: 'noContract' };
  }
  return financeProblemOf(error);
}

// ---------- checks before issue ----------

/**
 * Issue is blocked by work outside every zone, a pick that is not finished (ADR-097), numbers to
 * put right, or a contract with no VAT % yet.
 */
export function issueBlocked(certificate: Certificate): boolean {
  const { outsideZone, unfinished, numbers } = certificate.checks;
  return (
    outsideZone.length > 0 ||
    unfinished.length > 0 ||
    numbers.length > 0 ||
    certificate.totals.vatPercent === null
  );
}

// ---------- the scope of a certificate (new, draft edit, revision) ----------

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

/**
 * A part can be picked only when something of it is open and, if the server says so (ADR-097),
 * finished; «both» needs both parts so.
 */
export function partAvailable(open: StageOpen, part: CertificatePart): boolean {
  return partPickable(open, part);
}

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

/**
 * The options of an edit or a revision, as on the web: what the API offers plus what the
 * certificate already holds, so nothing it holds is hidden (and dropped) or refused. An issued
 * certificate's own client cut counts as open again (it is in force, so the API no longer lists it).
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

const QUANTITY = /^\d+(\.\d{1,4})?$/;
const ZERO = /^0(\.0+)?$/;

export type CutError = 'cutInvalid' | 'cutAboveOpen';

/** One cut text against what is open (exact compare, never a float); empty = not added. */
export function cutError(text: string, open: string): CutError | null {
  const value = normalizeDecimalInput(text);
  if (value === '') return null;
  if (!QUANTITY.test(value) || ZERO.test(value)) return 'cutInvalid';
  return compareExact(value, open) > 0 ? 'cutAboveOpen' : null;
}

export type ScopeResult =
  | { ok: true; scope: CertificateScope }
  | { ok: false; error: 'noSites' | 'nothingPicked' | null; cuts: Record<string, CutError> };

/**
 * The request scope from the picks (picks of unticked sites are left out). A General element of
 * the `stored` scope that the options no longer list (a newer version of its drawing) is kept, so
 * an edit never drops it silently — the web's rule.
 */
export function buildScope(
  options: CertificateOptionsResponse,
  draft: ScopeDraft,
  stored: CertificateScope | null = null,
): ScopeResult {
  const sites = new Set(draft.siteIds);
  const siteIds = options.sites.filter((s) => sites.has(s.id)).map((s) => s.id);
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
  const cutErrors: Record<string, CutError> = {};
  const addClientCuts = options.clientCuts.flatMap((cut) => {
    // Arabic digits, a comma or hidden marks typed on an iPhone are read (owner trial 2026-12-07).
    const text = normalizeDecimalInput(draft.cuts[cut.workOrderItemId] ?? '');
    if (text === '') return [];
    const problem = cutError(text, cut.open);
    if (problem) {
      cutErrors[cut.workOrderItemId] = problem;
      return [];
    }
    return [{ workOrderItemId: cut.workOrderItemId, quantity: text }];
  });
  const error =
    siteIds.length === 0
      ? ('noSites' as const)
      : cabinets.length + mainElements.length + addClientCuts.length === 0 &&
          Object.keys(cutErrors).length === 0
        ? ('nothingPicked' as const)
        : null;
  if (error || Object.keys(cutErrors).length > 0) return { ok: false, error, cuts: cutErrors };
  const parsed = CertificateScopeSchema.safeParse({
    siteIds,
    cabinets,
    mainElements,
    addClientCuts,
  });
  return parsed.success
    ? { ok: true, scope: parsed.data }
    : { ok: false, error: 'nothingPicked', cuts: {} };
}

// ---------- client approval ----------

export interface ApprovalForm {
  approvedOn: string;
  note: string;
  /** Client quantity per item (text as typed); missing = the line quantity. */
  quantities: Record<string, string>;
}

export const clientQuantityOf = (form: ApprovalForm, line: Certificate['lines'][number]): string =>
  form.quantities[line.workOrderItemId] ?? line.quantity;

export type ApprovalLineError = 'invalid' | 'aboveLine';

/** Error of one client quantity: not a quantity, or above the line (exact compare). */
export function approvalLineError(text: string, lineQuantity: string): ApprovalLineError | null {
  const value = normalizeDecimalInput(text);
  if (!QUANTITY.test(value)) return 'invalid';
  return compareExact(value, lineQuantity) > 0 ? 'aboveLine' : null;
}

export type ApprovalResult =
  | { ok: true; request: RecordClientApprovalRequest }
  | { ok: false; lineErrors: Record<string, ApprovalLineError>; dateError: boolean };

export function buildApproval(certificate: Certificate, form: ApprovalForm): ApprovalResult {
  const lineErrors: Record<string, ApprovalLineError> = {};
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
    request: {
      approvedOn: form.approvedOn.trim(),
      lines,
      note: note === '' ? null : note,
      expectedVersion: certificate.version,
    },
  };
}
