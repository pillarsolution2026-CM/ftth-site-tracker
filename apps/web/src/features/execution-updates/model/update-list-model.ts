import type { MessageKey } from '@ftth/i18n';
import type {
  DrawingKind,
  LineReviewStatus,
  UpdateFlag,
  UpdateListQuery,
  UpdateStatus,
} from '@ftth/shared';

export const UPDATES_PAGE_SIZE = 20;

/** ADR-063: the list is filtered by the review state of its lines. */
export type StatusFilter = LineReviewStatus | 'all';
export const STATUS_FILTERS: readonly StatusFilter[] = [
  'all',
  'pending',
  'returned',
  'approved',
  'rejected',
];

/** ADR-065: the list is also filtered by the review state of the materials. */
export type MaterialFilter = 'all' | 'pending' | 'returned';
export const MATERIAL_FILTERS: readonly MaterialFilter[] = ['all', 'pending', 'returned'];

export function isMaterialFilter(value: string): value is MaterialFilter {
  return (MATERIAL_FILTERS as readonly string[]).includes(value);
}

export const MATERIAL_FILTER_LABEL: Record<MaterialFilter, MessageKey> = {
  all: 'updatesList.filter.materialAll',
  pending: 'updatesList.review.status.pending',
  returned: 'updatesList.review.status.returned',
};

export function isStatusFilter(value: string): value is StatusFilter {
  return (STATUS_FILTERS as readonly string[]).includes(value);
}

export const FILTER_LABEL: Record<StatusFilter, MessageKey> = {
  all: 'updatesList.filter.all',
  pending: 'updatesList.review.status.pending',
  returned: 'updatesList.review.status.returned',
  approved: 'updatesList.review.status.approved',
  rejected: 'updatesList.review.status.rejected',
};

export const STATUS_LABEL: Record<UpdateStatus, MessageKey> = {
  pending: 'updatesList.status.pending',
  approved: 'updatesList.status.approved',
  rejected: 'updatesList.status.rejected',
};

/** Status is a mark and a word, never colour alone. */
export const STATUS_ICON: Record<UpdateStatus, string> = {
  pending: '…',
  approved: '✓',
  rejected: '✕',
};

export const FLAG_LABEL: Record<UpdateFlag, MessageKey> = {
  CLOCK_AHEAD: 'updatesList.flags.CLOCK_AHEAD',
  CLOCK_BEHIND: 'updatesList.flags.CLOCK_BEHIND',
  GPS_FAR: 'updatesList.flags.GPS_FAR',
  GPS_MISSING: 'updatesList.flags.GPS_MISSING',
  ITEM_OVERRUN: 'updatesList.flags.ITEM_OVERRUN',
  REVISION_OUTDATED: 'updatesList.flags.REVISION_OUTDATED',
  FEATURE_REMOVED: 'updatesList.flags.FEATURE_REMOVED',
};

/** Query of the list endpoint: `all` leaves the status out (also the materials status), an empty site leaves the site out. */
export function listQuery(
  status: StatusFilter,
  siteId: string,
  page: number,
  materialStatus: MaterialFilter = 'all',
): Partial<UpdateListQuery> & { limit: number; offset: number } {
  return {
    ...(status === 'all' ? {} : { lineStatus: status }),
    ...(materialStatus === 'all' ? {} : { materialStatus }),
    ...(siteId ? { siteId } : {}),
    limit: UPDATES_PAGE_SIZE,
    offset: (Math.max(page, 1) - 1) * UPDATES_PAGE_SIZE,
  };
}

/** «General» or «Secondary n» (ADR-049: a site may have several Secondary drawings). */
export function drawingLabel(
  kind: DrawingKind,
  ordinal: number,
): { key: MessageKey; params: Record<string, number> } {
  return kind === 'general'
    ? { key: 'siteDrawings.label.general', params: {} }
    : { key: 'siteDrawings.label.secondary', params: { n: ordinal } };
}

/** WGS84 for display only, 6 decimals (about 10 cm). */
export function gpsText(lat: number, lon: number): string {
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}
