import {
  elementKeyOf,
  groupsForElement,
  type CatalogItem,
  type DrawingKind,
  type ElementKey,
  type GroupedLines,
  type OfflineBundle,
  type OfflineFeature,
  type WorkType,
} from '@ftth/shared';
import type { RecordingDraft } from './recording-draft';

/** Items of the chosen activity: the work-order lines of the bundle (ADR-023). */
export function itemsForActivity(
  catalog: readonly CatalogItem[],
  workType: WorkType | null,
): CatalogItem[] {
  return workType ? catalog.filter((item) => item.workType === workType) : [];
}

/** An older server sends no map: the flat list as before. */
export const usesGroups = (bundle: Pick<OfflineBundle, 'elementGroups'>): boolean =>
  bundle.elementGroups.length > 0;

/** The element whose main groups are shown (ADR-056). */
export function elementOfTarget(
  draft: Pick<RecordingDraft, 'target'>,
  feature: Pick<OfflineFeature, 'type'> | null,
  kind: DrawingKind,
): ElementKey | null {
  if (draft.target?.kind === 'planning') return 'planning';
  return feature ? elementKeyOf(feature.type, kind) : null;
}

export function groupedLinesFor(
  bundle: Pick<OfflineBundle, 'elementGroups'>,
  element: ElementKey,
  items: readonly CatalogItem[],
): GroupedLines<CatalogItem>[] {
  return groupsForElement(bundle.elementGroups, element, items);
}

/** Where the user is in main group › sub group; both null at the first level. */
export interface GroupPath {
  main: string | null;
  sub: string | null;
}

export const ROOT_PATH: GroupPath = { main: null, sub: null };

export type GroupView =
  | { level: 'main'; mains: { name: string; lines: CatalogItem[] }[] }
  | {
      level: 'sub';
      main: string;
      subs: { name: string; lines: CatalogItem[] }[];
      /** Lines of the main group with no sub group, shown directly. */
      direct: CatalogItem[];
    }
  | { level: 'lines'; main: string; sub: string; lines: CatalogItem[] };

export function groupView(
  groups: readonly GroupedLines<CatalogItem>[],
  path: GroupPath,
): GroupView {
  const main = path.main === null ? undefined : groups.find((g) => g.main === path.main);
  if (!main) {
    return {
      level: 'main',
      mains: groups.map((g) => ({ name: g.main, lines: g.subs.flatMap((s) => s.items) })),
    };
  }
  const sub = path.sub === null ? undefined : main.subs.find((s) => s.sub === path.sub);
  if (sub && sub.sub !== null) {
    return { level: 'lines', main: main.main, sub: sub.sub, lines: sub.items };
  }
  return {
    level: 'sub',
    main: main.main,
    subs: main.subs.flatMap((s) => (s.sub === null ? [] : [{ name: s.sub, lines: s.items }])),
    direct: main.subs.find((s) => s.sub === null)?.items ?? [],
  };
}

export const openMain = (main: string): GroupPath => ({ main, sub: null });
export const openSub = (path: GroupPath, sub: string): GroupPath => ({ main: path.main, sub });

/** One level up; the root stays the root. */
export const groupBack = (path: GroupPath): GroupPath =>
  path.sub !== null ? { main: path.main, sub: null } : ROOT_PATH;

/** The main group of a catalog line (null: ungrouped). Materials are offered by it. */
export const mainGroupOf = (item: Pick<CatalogItem, 'group'> | undefined): string | null =>
  item?.group?.main ?? null;
