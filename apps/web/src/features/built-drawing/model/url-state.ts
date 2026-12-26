import type { AsBuiltDrawingListResponse } from '@ftth/shared';

/** The tabs of the As-Built page, and what the URL keeps of the drawing tab. */
export const ASBUILT_TABS = ['drawing', 'edits'] as const;
export type AsBuiltTab = (typeof ASBUILT_TABS)[number];
export const DEFAULT_TAB: AsBuiltTab = 'drawing';

export const parseTab = (value: string | null | undefined): AsBuiltTab =>
  (ASBUILT_TABS as readonly (string | null | undefined)[]).includes(value)
    ? (value as AsBuiltTab)
    : DEFAULT_TAB;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const parseDrawingParam = (value: string | null | undefined): string | null =>
  value != null && UUID.test(value) ? value : null;

/** The query string with `patch` applied: a null value removes the key; other keys stay. */
export function withQuery(search: string, patch: Record<string, string | null>): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

export type DrawingItem = AsBuiltDrawingListResponse['items'][number];

export interface SiteOption {
  /** The site id; `none` for drawings without a site. */
  key: string;
  name: string | null;
}

export const NO_SITE = 'none';
export const siteKeyOf = (item: Pick<DrawingItem, 'siteId'>): string => item.siteId ?? NO_SITE;

export function sitesOf(items: readonly DrawingItem[]): SiteOption[] {
  const seen = new Map<string, SiteOption>();
  for (const item of items) {
    const key = siteKeyOf(item);
    if (!seen.has(key)) seen.set(key, { key, name: item.siteName });
  }
  return [...seen.values()];
}

/** General first, then the Secondaries by number; the newest revision of one drawing first. */
export function drawingsOfSite(items: readonly DrawingItem[], siteKey: string): DrawingItem[] {
  return items
    .filter((item) => siteKeyOf(item) === siteKey)
    .sort(
      (a, b) =>
        Number(b.kind === 'general') - Number(a.kind === 'general') ||
        a.ordinal - b.ordinal ||
        b.revNo - a.revNo,
    );
}

/** The site and drawing the pickers show: the one the URL names, else the first of the list. */
export function initialSelection(
  items: readonly DrawingItem[],
  drawingId: string | null,
): { siteKey: string | null; drawing: DrawingItem | null } {
  const named = drawingId === null ? undefined : items.find((item) => item.drawingId === drawingId);
  if (named) return { siteKey: siteKeyOf(named), drawing: named };
  const first = sitesOf(items)[0];
  if (!first) return { siteKey: null, drawing: null };
  return { siteKey: first.key, drawing: drawingsOfSite(items, first.key)[0] ?? null };
}
