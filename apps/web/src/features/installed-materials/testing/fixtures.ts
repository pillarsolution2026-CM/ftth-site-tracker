import type {
  InstalledMaterial,
  OfferedMaterial,
  UpdateListItem,
  UpdateMaterialsResponse,
} from '@ftth/shared';

/** Test data of the installed materials: generic names only. */
export const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950a';
export const SITE = '0f8fad5b-d9cb-469f-a165-70867728950b';
export const UPDATE = '0f8fad5b-d9cb-469f-a165-70867728950c';
export const LINE_A = '1f8fad5b-d9cb-469f-a165-70867728950a';
export const LINE_B = '1f8fad5b-d9cb-469f-a165-70867728950b';
export const LINE_C = '1f8fad5b-d9cb-469f-a165-70867728950c';

export const NO_DETAILS = {
  drumStart: null,
  drumEnd: null,
  bundleNo: null,
  tubeColour: null,
  address: null,
};

const WHEN = '2026-11-29T08:00:00.000Z';

export function materialLine(patch: Partial<InstalledMaterial> = {}): InstalledMaterial {
  return {
    id: LINE_A,
    name: 'Blown cable 48',
    unit: 'm',
    kind: 'abf',
    specs: { cores: '48' },
    main: 'Blowing group',
    quantity: '100',
    details: NO_DETAILS,
    status: 'pending',
    reason: null,
    inCertificate: false,
    versions: [
      {
        versionNo: 1,
        quantity: '100',
        details: NO_DETAILS,
        removed: false,
        savedByName: 'Supervisor one',
        savedAt: WHEN,
      },
    ],
    decisions: [],
    ...patch,
  };
}

export function offeredMaterial(
  name: string,
  kind: OfferedMaterial['state']['kind'],
  main: string,
  unit = 'm',
): OfferedMaterial {
  return { name, unit, state: { kind, specs: {}, main, place: null, source: 'rule' } };
}

export function materialsResponse(
  patch: Partial<UpdateMaterialsResponse> = {},
): UpdateMaterialsResponse {
  return {
    updateId: UPDATE,
    version: 3,
    canEdit: false,
    canReview: false,
    hasCabinet: false,
    offered: [],
    lines: [],
    blowingQuantity: '100',
    cableMismatch: null,
    patchCords: null,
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
    materials: { total: 3, pending: 2, returned: 1 },
    photos: [],
    ...patch,
  };
}
