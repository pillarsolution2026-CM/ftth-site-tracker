import { firstSharedPort, type OdfPortProblem, type OdfPortRange } from '@ftth/shared';
import type { ElementPlace, LineMaterialsStore } from './line-materials.ports.js';

export interface OdfPortRefusal {
  problem: OdfPortProblem;
  details: Record<string, string>;
}

/**
 * ADR-085: the first port of these lines that another box of the same cabinet already holds (a
 * work line not rejected), as `ODF_PORTS_TAKEN` with the box as drawn; null when none. An element
 * outside every cabinet has nothing to compare with. `index` is the line in the operation.
 */
export async function takenPortsRefusal(
  store: LineMaterialsStore,
  projectId: string,
  place: ElementPlace,
  featureId: string,
  lines: readonly { index: number | null; ranges: readonly OdfPortRange[] }[],
): Promise<OdfPortRefusal | null> {
  const withPorts = lines.filter((line) => line.ranges.length > 0);
  if (withPorts.length === 0 || place.siteId === null || place.cabinetKey === null) return null;
  const others = await store.portsInCabinet(
    projectId,
    { siteId: place.siteId, key: place.cabinetKey },
    featureId,
  );
  for (const line of withPorts) {
    for (const other of others) {
      const shared = firstSharedPort(line.ranges, other.ranges);
      if (shared === null) continue;
      return {
        problem: 'ODF_PORTS_TAKEN',
        details: {
          ...(line.index === null ? {} : { line: String(line.index) }),
          box: other.boxName,
          odf: String(shared.odf),
          cassette: String(shared.cassette),
          port: String(shared.port),
        },
      };
    }
  }
  return null;
}
