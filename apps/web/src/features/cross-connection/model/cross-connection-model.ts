import type {
  CrossConnectionField,
  CrossConnectionListResponse,
  CrossConnectionMissing,
  CrossConnectionReason,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';

export type CabinetRow = CrossConnectionListResponse['cabinets'][number];

export interface SiteGroup {
  siteId: string;
  siteName: string;
  cabinets: CabinetRow[];
}

export interface MissingFilter {
  query: string;
  /** '' = every reason. */
  reason: CrossConnectionReason | '';
}

export const fieldLabel = (field: CrossConnectionField): MessageKey =>
  `crossConnection.field.${field}`;
export const reasonLabel = (reason: CrossConnectionReason): MessageKey =>
  `crossConnection.reason.${reason}`;

/** Cabinets grouped by site, in the order the server sent them. */
export function groupBySite(cabinets: readonly CabinetRow[]): SiteGroup[] {
  const groups = new Map<string, SiteGroup>();
  for (const cabinet of cabinets) {
    const group = groups.get(cabinet.siteId) ?? {
      siteId: cabinet.siteId,
      siteName: cabinet.siteName,
      cabinets: [],
    };
    group.cabinets.push(cabinet);
    groups.set(cabinet.siteId, group);
  }
  return [...groups.values()];
}

/** The unique id of a cabinet in the page (the key is unique per site only). */
export const cabinetId = (cabinet: Pick<CabinetRow, 'siteId' | 'cabinetKey'>): string =>
  `${cabinet.siteId}:${cabinet.cabinetKey}`;

/** Reasons that mean "look at the recorded work": a link to the recorded-work page is useful. */
const REVIEW_REASONS: readonly CrossConnectionReason[] = ['pending_review', 'returned', 'rejected'];
export const hasUpdateLink = (item: CrossConnectionMissing): boolean =>
  REVIEW_REASONS.includes(item.reason);

export function isFiltering(filter: MissingFilter): boolean {
  return filter.query.trim() !== '' || filter.reason !== '';
}

const nameMatches = (cabinet: CabinetRow, query: string): boolean => {
  const needle = query.trim().toLowerCase();
  return needle !== '' && cabinet.cabinetName.toLowerCase().includes(needle);
};

/**
 * The missing entries of a cabinet that match the filter. The text matches the cabinet name, the
 * box and the reviewer comment (case-insensitive); a match on the cabinet name keeps all its entries.
 */
export function filterMissing(
  cabinet: CabinetRow,
  filter: MissingFilter,
): CrossConnectionMissing[] {
  const needle = filter.query.trim().toLowerCase();
  const cabinetHit = nameMatches(cabinet, filter.query);
  return cabinet.missing.filter((item) => {
    if (filter.reason !== '' && item.reason !== filter.reason) return false;
    if (needle === '' || cabinetHit) return true;
    return [item.boxName, item.comment].some((text) => text?.toLowerCase().includes(needle));
  });
}

export interface VisibleCabinet {
  cabinet: CabinetRow;
  missing: CrossConnectionMissing[];
}

export interface VisibleSite {
  siteId: string;
  siteName: string;
  cabinets: VisibleCabinet[];
}

/** With a filter active only cabinets with a matching entry, or found by name, stay. */
export function visibleGroups(groups: readonly SiteGroup[], filter: MissingFilter): VisibleSite[] {
  const filtering = isFiltering(filter);
  return groups
    .map((group) => ({
      siteId: group.siteId,
      siteName: group.siteName,
      cabinets: group.cabinets
        .map((cabinet) => ({ cabinet, missing: filterMissing(cabinet, filter) }))
        .filter(
          (entry) =>
            !filtering ||
            entry.missing.length > 0 ||
            (filter.reason === '' && nameMatches(entry.cabinet, filter.query)),
        ),
    }))
    .filter((group) => group.cabinets.length > 0);
}
