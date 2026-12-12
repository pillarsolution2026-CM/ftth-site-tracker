import { METRES_PER_UNIT, type CadOutlier, type DrawingUnit } from '@ftth/shared';

/** One line of the «قبل الحفظ» warning: the items of one kind, block (or layer) together. */
export interface OutlierGroup {
  key: string;
  kind: CadOutlier['kind'];
  /** Block name of the inserts, else the layer. */
  name: string;
  layer: string;
  items: readonly CadOutlier[];
  /** Largest distance in metres. */
  maxMetres: number;
}

export function groupOutliers(items: readonly CadOutlier[], unit: DrawingUnit): OutlierGroup[] {
  const factor = Number(METRES_PER_UNIT[unit]);
  const groups = new Map<string, OutlierGroup>();
  for (const item of items) {
    const name = item.blockName ?? item.layer;
    const key = `${item.kind}|${name}|${item.layer}`;
    const metres = item.distance * factor;
    const group = groups.get(key);
    if (group) {
      groups.set(key, {
        ...group,
        items: [...group.items, item],
        maxMetres: Math.max(group.maxMetres, metres),
      });
    } else {
      groups.set(key, {
        key,
        kind: item.kind,
        name,
        layer: item.layer,
        items: [item],
        maxMetres: metres,
      });
    }
  }
  return [...groups.values()];
}

/** «1,234 م» up to 10 km, then «5,233 كم» (rounded; the reader needs the order of size). */
export function distanceLabel(metres: number): { value: string; unit: 'm' | 'km' } {
  return metres < 10_000
    ? { value: Math.round(metres).toLocaleString('en-US'), unit: 'm' }
    : { value: Math.round(metres / 1000).toLocaleString('en-US'), unit: 'km' };
}

/**
 * Far base points already accepted with «تجاهل وكمّل» on this browser: the build places those
 * blocks where they draw, so they are not asked about again. Strays are erased instead (a
 * correction), so the server no longer reports them.
 */
const ackKey = (cadFileId: string) => `ftth.mapping.outliers.${cadFileId}`;

export function readAcknowledged(cadFileId: string): ReadonlySet<string> {
  try {
    const raw = globalThis.localStorage?.getItem(ackKey(cadFileId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((h) => typeof h === 'string') : []);
  } catch {
    return new Set();
  }
}

export function writeAcknowledged(cadFileId: string, handles: Iterable<string>): void {
  try {
    globalThis.localStorage?.setItem(ackKey(cadFileId), JSON.stringify([...handles]));
  } catch {
    // private window or blocked storage: the warning is shown again next time
  }
}

/** What still needs the owner's answer: every stray, and far base points not yet accepted. */
export function pendingOutliers(
  items: readonly CadOutlier[],
  acknowledged: ReadonlySet<string>,
): CadOutlier[] {
  return items.filter((item) => item.kind === 'stray' || !acknowledged.has(item.handle));
}
