import {
  ContractorCertificateScopeSchema,
  type ContractorCertificateOptionsResponse,
  type ContractorCertificateScope,
} from '@ftth/shared';
import { cabinetKey } from './finance';

/**
 * Contractor certificates on the phone (ADR-074 part 2-B): the scope is whole cabinets and General
 * elements (no part), for one contractor, priced at his own rates (ADR-063).
 */
export interface ContractorScopeDraft {
  siteIds: string[];
  /** Picked cabinets, key = `siteId::cabinetName`. */
  cabinets: string[];
  /** Picked General elements (feature ids). */
  elements: string[];
}

export const EMPTY_CONTRACTOR_DRAFT: ContractorScopeDraft = {
  siteIds: [],
  cabinets: [],
  elements: [],
};

export function contractorScopeToDraft(scope: ContractorCertificateScope): ContractorScopeDraft {
  return {
    siteIds: [...scope.siteIds],
    cabinets: scope.cabinets.map((c) => cabinetKey(c.siteId, c.cabinetName)),
    elements: [...scope.mainElementFeatureIds],
  };
}

export const toggled = (list: readonly string[], value: string): string[] =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

/** The open parts of a cabinet or element, as a short text («مدني · تركيبات»), or null. */
export function openParts(
  open: { civilOpen: boolean; installationOpen: boolean; planningOpen: boolean },
  labels: { civil: string; installation: string; planning: string },
): string | null {
  const parts = [
    open.civilOpen ? labels.civil : null,
    open.installationOpen ? labels.installation : null,
    open.planningOpen ? labels.planning : null,
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(' · ');
}

/**
 * Options plus what a stored certificate already holds, so an edit or a revision never hides (and
 * drops) a cabinet or element it took.
 */
export function contractorOptionsWithStored(
  options: ContractorCertificateOptionsResponse,
  scope: ContractorCertificateScope,
): ContractorCertificateOptionsResponse {
  const listed = new Set(options.cabinets.map((c) => cabinetKey(c.siteId, c.cabinetName)));
  const missing = scope.cabinets
    .filter((c) => !listed.has(cabinetKey(c.siteId, c.cabinetName)))
    .map(({ siteId, cabinetName }) => ({
      siteId,
      cabinetName,
      civilOpen: false,
      installationOpen: false,
      planningOpen: false,
    }));
  return { ...options, cabinets: [...options.cabinets, ...missing] };
}

export type ContractorScopeResult =
  | { ok: true; scope: ContractorCertificateScope }
  | { ok: false; error: 'noSites' | 'nothingPicked' };

/**
 * The request scope from the picks (picks of unticked sites are left out). A stored General
 * element the options no longer list is kept, as on the web.
 */
export function buildContractorScope(
  options: ContractorCertificateOptionsResponse,
  draft: ContractorScopeDraft,
  stored: ContractorCertificateScope | null = null,
): ContractorScopeResult {
  const sites = new Set(draft.siteIds);
  const siteIds = options.sites.filter((s) => sites.has(s.id)).map((s) => s.id);
  if (siteIds.length === 0) return { ok: false, error: 'noSites' };
  const picked = new Set(draft.cabinets);
  const cabinets = options.cabinets
    .filter((c) => sites.has(c.siteId) && picked.has(cabinetKey(c.siteId, c.cabinetName)))
    .map(({ siteId, cabinetName }) => ({ siteId, cabinetName }));
  const elements = new Set(draft.elements);
  const listed = new Set(options.mainElements.map((e) => e.featureId));
  const mainElementFeatureIds = [
    ...options.mainElements
      .filter((e) => sites.has(e.siteId) && elements.has(e.featureId))
      .map((e) => e.featureId),
    ...(stored?.mainElementFeatureIds ?? []).filter((id) => !listed.has(id)),
  ];
  if (cabinets.length + mainElementFeatureIds.length === 0) {
    return { ok: false, error: 'nothingPicked' };
  }
  const parsed = ContractorCertificateScopeSchema.safeParse({
    siteIds,
    cabinets,
    mainElementFeatureIds,
  });
  return parsed.success ? { ok: true, scope: parsed.data } : { ok: false, error: 'nothingPicked' };
}
