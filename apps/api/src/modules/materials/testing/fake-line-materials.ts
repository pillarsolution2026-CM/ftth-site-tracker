import {
  BASE_MATERIALS,
  type MaterialDetails,
  type OdfPortRange,
  type PatchCordTotals,
} from '@ftth/shared';
import type { LineContext, LineMaterialsStore } from '../application/line-materials.ports.js';
import type { LineMaterial } from '../domain/installed-materials.js';
import { buildBaseList, buildRows } from '../domain/materials-lists.js';

/** TEST DATA ONLY. The system's own base list, read by the rule. */
export const BASE_ROWS = buildRows(buildBaseList([]), new Map(), null);

const nameOf = (kind: string): string =>
  BASE_ROWS.find((row) => row.state.kind === kind)?.name ?? BASE_MATERIALS[0]?.name ?? '';
export const NAMES = {
  abf: nameOf('abf'),
  bundle: nameOf('bundle'),
  box: nameOf('box'),
  riser: nameOf('box_riser'),
  cord: nameOf('patch_cord'),
  splitter: nameOf('cabinet_splitter'),
};

export const NO_DETAILS: MaterialDetails = {
  drumStart: null,
  drumEnd: null,
  bundleNo: null,
  tubeColour: null,
  address: null,
};

export const lineMaterial = (id: string, over: Partial<LineMaterial> = {}): LineMaterial => ({
  id,
  updateId: 'u',
  lineNo: 1,
  name: NAMES.abf,
  kind: 'abf',
  quantity: '10',
  details: NO_DETAILS,
  versionNo: 1,
  ...over,
});

export interface FakeStore extends LineMaterialsStore {
  saves: Parameters<LineMaterialsStore['save']>[0][];
  calls: string[];
}

/** An in-memory store over fixed facts; keeps what is saved. */
export function fakeStore(
  facts: {
    current?: LineMaterial[];
    context?: Partial<LineContext>;
    totals?: PatchCordTotals;
    mains?: Record<string, string>;
    /** ADR-085: ports held by other boxes of the cabinet. */
    ports?: { boxName: string; ranges: OdfPortRange[] }[];
  } = {},
): FakeStore {
  const saves: FakeStore['saves'] = [];
  const calls: string[] = [];
  const context: LineContext = {
    main: null,
    featureId: 'f',
    featureType: 'cabinet',
    planning: false,
    siteId: 's',
    cabinetKey: 'K1',
    scope: null,
    ...facts.context,
  };
  return {
    saves,
    calls,
    listOf: async () => {
      calls.push('listOf');
      return BASE_ROWS;
    },
    placeOf: async () => {
      calls.push('placeOf');
      return { siteId: context.siteId, cabinetKey: context.cabinetKey };
    },
    lineContext: async () => {
      calls.push('lineContext');
      return context;
    },
    mainsOf: async () => {
      calls.push('mainsOf');
      return new Map(Object.entries(facts.mains ?? {}));
    },
    inForce: async (_project, refs) =>
      (facts.current ?? []).filter((m) =>
        refs.some((ref) => ref.updateId === m.updateId && ref.lineNo === m.lineNo),
      ),
    portsInCabinet: async () => {
      calls.push('portsInCabinet');
      return facts.ports ?? [];
    },
    cabinetTotals: async () => {
      calls.push('cabinetTotals');
      return facts.totals ?? { splitters: '0', boxes: 0, recorded: '0' };
    },
    nextSaveNo: async () => 4,
    save: async (input) => void saves.push(input),
  };
}
