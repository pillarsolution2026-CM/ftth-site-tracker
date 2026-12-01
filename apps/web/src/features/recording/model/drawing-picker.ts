import type { OfflineBundle, OfflineDrawing } from '@ftth/shared';

/** One site of the work order with its drawings: General first, then Secondary 1..n. */
export interface SiteGroup {
  /** null: drawings not linked to a site yet («بدون موقع»). */
  siteId: string | null;
  name: string | null;
  drawings: OfflineDrawing[];
}

const kindRank = (d: OfflineDrawing) => (d.kind === 'general' ? 0 : 1);

export function compareDrawings(a: OfflineDrawing, b: OfflineDrawing): number {
  return kindRank(a) - kindRank(b) || a.ordinal - b.ordinal;
}

/** Sites in name order, the unassigned group last. */
export function groupBySite(drawings: readonly OfflineDrawing[]): SiteGroup[] {
  const bySite = new Map<string | null, SiteGroup>();
  for (const drawing of drawings) {
    const group = bySite.get(drawing.siteId) ?? {
      siteId: drawing.siteId,
      name: drawing.siteName,
      drawings: [],
    };
    group.drawings.push(drawing);
    bySite.set(drawing.siteId, group);
  }
  const groups = [...bySite.values()];
  for (const group of groups) group.drawings.sort(compareDrawings);
  return groups.sort((a, b) => {
    if (a.siteId === null) return b.siteId === null ? 0 : 1;
    if (b.siteId === null) return -1;
    return (a.name ?? '').localeCompare(b.name ?? '');
  });
}

/** The drawing a site opens with when it is picked: its General, else the first. */
export const defaultDrawingOfSite = (group: SiteGroup): OfflineDrawing | null =>
  group.drawings[0] ?? null;

/**
 * A supervisor with no site (ADR-054) gets a bundle of scope `sites` with nothing in it: say so
 * instead of showing an empty map. Project-wide roles are never in this state.
 */
export function bundleHasNoSites(bundle: Pick<OfflineBundle, 'scope' | 'drawings'>): boolean {
  return (
    bundle.scope.kind === 'sites' &&
    bundle.scope.siteIds.length === 0 &&
    bundle.drawings.length === 0
  );
}

/** The drawing the bundle carries; null when the server does not say. */
export function currentDrawing(
  bundle: Pick<OfflineBundle, 'drawings' | 'revision'>,
): OfflineDrawing | null {
  const id = bundle.revision?.drawingId;
  return bundle.drawings.find((d) => d.drawingId === id) ?? null;
}
