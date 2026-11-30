import {
  CONTRACTOR_CERTIFICATE_CONFLICT_REASONS,
  ContractorCertificateScopeSchema,
  type ContractorCertificate,
  type ContractorCertificateConflictReason,
  type ContractorCertificateDetailLine,
  type ContractorCertificateLine,
  type ContractorCertificateOptionsResponse,
  type ContractorCertificateScope,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiClientError, errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';

// Display helpers are the client certificate's: lines 2 decimals, totals 3, exact strings kept.
export {
  isIsoDate,
  lineMoneyText,
  textOrDash,
  todayInCairo,
  totalMoneyText,
} from '@/features/certificates/model/certificate-model';

// ---------------------------------------------------------------------------------------------
// Errors: a clear message for every conflict reason (and the PDF converter being down)
// ---------------------------------------------------------------------------------------------

export const REASON_MESSAGES: Readonly<
  Record<ContractorCertificateConflictReason | 'CONVERTER_UNAVAILABLE', MessageKey>
> = {
  VERSION_CHANGED: 'contractorCertificates.reasons.VERSION_CHANGED',
  NOT_DRAFT: 'contractorCertificates.reasons.NOT_DRAFT',
  NOT_ISSUED: 'contractorCertificates.reasons.NOT_ISSUED',
  NOTHING_TO_INVOICE: 'contractorCertificates.reasons.NOTHING_TO_INVOICE',
  CONTRACTOR_NOT_REGISTERED: 'contractorCertificates.reasons.CONTRACTOR_NOT_REGISTERED',
  SITE_NOT_IN_WORK_ORDER: 'contractorCertificates.reasons.SITE_NOT_IN_WORK_ORDER',
  CABINET_NOT_FOUND: 'contractorCertificates.reasons.CABINET_NOT_FOUND',
  ELEMENT_NOT_FOUND: 'contractorCertificates.reasons.ELEMENT_NOT_FOUND',
  OUTSIDE_ZONE_WORK: 'contractorCertificates.reasons.OUTSIDE_ZONE_WORK',
  OVERLAPS_DRAFT: 'contractorCertificates.reasons.OVERLAPS_DRAFT',
  VERSION_NOT_FOUND: 'contractorCertificates.reasons.VERSION_NOT_FOUND',
  CONVERTER_UNAVAILABLE: 'contractorCertificates.reasons.CONVERTER_UNAVAILABLE',
};

function knownReason(error: unknown): ContractorCertificateConflictReason | null {
  const reason = errorReasonOf(error);
  return (CONTRACTOR_CERTIFICATE_CONFLICT_REASONS as readonly string[]).includes(reason ?? '')
    ? (reason as ContractorCertificateConflictReason)
    : null;
}

/** Message of a failed call: the 409 `details.reason`, the 503 converter, else the error code. */
export function contractorCertificateErrorKey(error: unknown): MessageKey {
  const reason = knownReason(error);
  if (reason) return REASON_MESSAGES[reason];
  if (
    (error instanceof ApiClientError && error.status === 503) ||
    errorReasonOf(error) === 'CONVERTER_UNAVAILABLE'
  ) {
    return REASON_MESSAGES.CONVERTER_UNAVAILABLE;
  }
  return `errors.${errorCodeOf(error)}`;
}

export const isVersionChanged = (error: unknown): boolean =>
  knownReason(error) === 'VERSION_CHANGED';

// ---------------------------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------------------------

/** His accepted work outside every zone stops the issue and revisions. */
export const hasOutsideZone = (certificate: ContractorCertificate): boolean =>
  certificate.checks.outsideZone.length > 0;

// ---------------------------------------------------------------------------------------------
// Sections and detail
// ---------------------------------------------------------------------------------------------

export function linesOfSection(
  lines: readonly ContractorCertificateLine[],
  workType: ContractorCertificateLine['workType'],
): ContractorCertificateLine[] {
  return lines.filter((line) => line.workType === workType);
}

/** Where a detail row belongs: a cabinet's name, or «رئيسي» / «التخطيط». */
export function placeOf(
  row: ContractorCertificateDetailLine,
): { kind: 'cabinet'; name: string } | { kind: 'main' | 'planning' } {
  if (row.place === 'cabinet') return { kind: 'cabinet', name: row.cabinetName ?? '—' };
  return { kind: row.place };
}

// ---------------------------------------------------------------------------------------------
// Scope picker
// ---------------------------------------------------------------------------------------------

export interface ScopeDraft {
  siteIds: string[];
  /** Picked cabinets, key = `siteId::cabinetName`. */
  cabinets: Record<string, boolean>;
  /** Picked Main elements, key = featureId. */
  elements: Record<string, boolean>;
}

export const EMPTY_SCOPE_DRAFT: ScopeDraft = { siteIds: [], cabinets: {}, elements: {} };

export const cabinetKey = (siteId: string, cabinetName: string): string =>
  `${siteId}::${cabinetName}`;

export function scopeToDraft(scope: ContractorCertificateScope): ScopeDraft {
  return {
    siteIds: [...scope.siteIds],
    cabinets: Object.fromEntries(
      scope.cabinets.map((c) => [cabinetKey(c.siteId, c.cabinetName), true]),
    ),
    elements: Object.fromEntries(scope.mainElementFeatureIds.map((id) => [id, true])),
  };
}

export type ScopeErrors = {
  /** No site picked. */
  sites?: true;
  /** No cabinet and no Main element picked. */
  empty?: true;
};

export type ScopeResult =
  { ok: true; scope: ContractorCertificateScope } | { ok: false; errors: ScopeErrors };

/** The options plus the stored cabinets they no longer list, so each one can be seen and removed. */
export function optionsWithStored(
  options: ContractorCertificateOptionsResponse,
  stored: ContractorCertificateScope,
): ContractorCertificateOptionsResponse {
  const listed = new Set(options.cabinets.map((c) => cabinetKey(c.siteId, c.cabinetName)));
  const missing = stored.cabinets
    .filter((c) => !listed.has(cabinetKey(c.siteId, c.cabinetName)))
    .map((c) => ({ ...c, civilOpen: false, installationOpen: false, planningOpen: false }));
  return { ...options, cabinets: [...options.cabinets, ...missing] };
}

/**
 * Builds the request scope; picks of unticked sites are left out. A pick of the `stored` scope that
 * the options no longer list (not in the newer version of its drawing) is kept: a revision never drops
 * issued work silently.
 */
export function buildScope(
  options: ContractorCertificateOptionsResponse,
  draft: ScopeDraft,
  stored: ContractorCertificateScope | null = null,
): ScopeResult {
  const sites = new Set(draft.siteIds);
  const siteIds = options.sites.filter((s) => sites.has(s.id)).map((s) => s.id);
  if (siteIds.length === 0) return { ok: false, errors: { sites: true } };
  const cabinets = options.cabinets
    .filter(
      (c) => sites.has(c.siteId) && draft.cabinets[cabinetKey(c.siteId, c.cabinetName)] === true,
    )
    .map((c) => ({ siteId: c.siteId, cabinetName: c.cabinetName }));
  const listed = new Set(options.cabinets.map((c) => cabinetKey(c.siteId, c.cabinetName)));
  const unlistedCabinets = (stored?.cabinets ?? []).filter(
    (c) => sites.has(c.siteId) && !listed.has(cabinetKey(c.siteId, c.cabinetName)),
  );
  cabinets.push(...unlistedCabinets);
  const mainElementFeatureIds = options.mainElements
    .filter((e) => sites.has(e.siteId) && draft.elements[e.featureId] === true)
    .map((e) => e.featureId);
  const listedElements = new Set(options.mainElements.map((e) => e.featureId));
  mainElementFeatureIds.push(
    ...(stored?.mainElementFeatureIds ?? []).filter((id) => !listedElements.has(id)),
  );
  if (cabinets.length + mainElementFeatureIds.length === 0) {
    return { ok: false, errors: { empty: true } };
  }
  const parsed = ContractorCertificateScopeSchema.safeParse({
    siteIds,
    cabinets,
    mainElementFeatureIds,
  });
  return parsed.success ? { ok: true, scope: parsed.data } : { ok: false, errors: { empty: true } };
}

/** Which parts of a cabinet / element have open work, as message keys (empty = none). */
export function openPartKeys(open: {
  civilOpen: boolean;
  installationOpen: boolean;
  planningOpen: boolean;
}): MessageKey[] {
  const keys: MessageKey[] = [];
  if (open.civilOpen) keys.push('contractorCertificates.picker.openCivil');
  if (open.installationOpen) keys.push('contractorCertificates.picker.openInstallation');
  if (open.planningOpen) keys.push('contractorCertificates.picker.openPlanning');
  return keys;
}
