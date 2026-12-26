import type {
  InstalledMaterial,
  OfferedMaterial,
  UpdateListItem,
  UpdateListLine,
} from '@ftth/shared';
import { BLOWING_MAIN_GROUP } from '@ftth/shared';

/** Test data of the installed materials: generic names only. */
export const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950a';
export const SITE = '0f8fad5b-d9cb-469f-a165-70867728950b';
export const UPDATE = '0f8fad5b-d9cb-469f-a165-70867728950c';
export const MATERIAL_A = '1f8fad5b-d9cb-469f-a165-70867728950a';
export const MATERIAL_B = '1f8fad5b-d9cb-469f-a165-70867728950b';
export const MATERIAL_C = '1f8fad5b-d9cb-469f-a165-70867728950c';

export const NO_DETAILS = {
  drumStart: null,
  drumEnd: null,
  bundleNo: null,
  tubeColour: null,
  address: null,
};

const WHEN = '2026-11-29T08:00:00.000Z';

/** The value, or a failure of the test when it is missing (no non-null assertions). */
export function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('A value the test needs is missing');
  return value;
}

export const VERSION_ONE: InstalledMaterial['versions'][number] = {
  versionNo: 1,
  quantity: '100',
  details: NO_DETAILS,
  removed: false,
  savedByName: 'Supervisor one',
  savedAt: WHEN,
};

export function materialLine(patch: Partial<InstalledMaterial> = {}): InstalledMaterial {
  return {
    id: MATERIAL_A,
    name: 'Blown cable 48',
    unit: 'm',
    kind: 'abf',
    specs: { cores: '48' },
    main: BLOWING_MAIN_GROUP,
    quantity: '100',
    details: NO_DETAILS,
    versions: [VERSION_ONE],
    ...patch,
  };
}

export function offeredMaterial(
  name: string,
  kind: OfferedMaterial['state']['kind'],
  main: string = BLOWING_MAIN_GROUP,
  unit = 'm',
): OfferedMaterial {
  return { name, unit, state: { kind, specs: {}, main, place: null, source: 'rule' } };
}

/** A works line of the list with the ADR-066 fields; pending, for the reviewer. */
export function workLine(patch: Partial<UpdateListLine> = {}): UpdateListLine {
  return {
    lineNo: 1,
    role: 'work',
    workOrderNumber: 'WO-1',
    itemCode: 'C-10',
    itemDescription: 'Blowing',
    unit: 'm',
    quantity: '100',
    dimensions: null,
    performer: null,
    review: {
      updateId: UPDATE,
      lineNo: 1,
      status: 'pending',
      quantity: '100',
      recordedQuantity: '100',
      decisionCount: 0,
      correctionCount: 0,
      reason: null,
      inCertificate: false,
      decisions: [],
      corrections: [],
    },
    canReview: true,
    canCorrect: false,
    mainGroup: BLOWING_MAIN_GROUP,
    materials: [],
    materialsMissing: false,
    offeredMaterials: [],
    odfPorts: [],
    recordsOdfPorts: false,
    part: null,
    ...patch,
  };
}

export function updateItem(patch: Partial<UpdateListItem> = {}): UpdateListItem {
  return {
    id: UPDATE,
    status: 'pending',
    workType: 'installation',
    featureId: '0f8fad5b-d9cb-469f-a165-70867728950d',
    featureType: 'cabinet',
    featureCode: '1-7',
    siteId: SITE,
    siteName: 'Site one',
    drawingKind: 'secondary',
    drawingOrdinal: 2,
    revNo: 3,
    supervisorName: 'Supervisor one',
    workDate: '2026-11-25',
    capturedAt: '2026-11-25T08:00:00.000Z',
    receivedAt: '2026-11-25T08:05:00.000Z',
    gps: null,
    gpsDistanceM: null,
    flags: [],
    label: null,
    note: null,
    reviewReason: null,
    lines: [],
    photos: [],
    hasCabinet: false,
    ...patch,
  };
}
