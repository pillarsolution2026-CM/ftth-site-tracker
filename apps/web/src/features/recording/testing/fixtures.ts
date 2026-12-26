import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  DrawingStateSourceSchema,
  OfflineBundleSchema,
  type DrawingStateSource,
  type DrawingView,
  type GpsFix,
  type OfflineBundle,
  type OpResult,
  type PhotoUploadStatus,
  type SyncPushRequest,
} from '@ftth/shared';
import { ApiClientError } from '@/shared/api/bff-client';
import type { RecordingServices } from '../api/browser-services';
import { createMemoryOutbox } from '../model/outbox';
import type { PhotoCodec } from '../model/photo-model';

/** Generic test data: no real project, company or person names. */
export const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950e';
export const USER = '0f8fad5b-d9cb-469f-a165-70867728951a';
export const SITE_A = '2f8fad5b-d9cb-469f-a165-70867728950a';
export const SITE_B = '2f8fad5b-d9cb-469f-a165-70867728950b';
export const DRAWING_GENERAL = '3f8fad5b-d9cb-469f-a165-70867728950a';
export const DRAWING_SECONDARY = '3f8fad5b-d9cb-469f-a165-70867728950b';
export const DRAWING_OTHER = '3f8fad5b-d9cb-469f-a165-70867728950c';
export const REVISION = '4f8fad5b-d9cb-469f-a165-70867728950a';
export const ROUTE = '5f8fad5b-d9cb-469f-a165-70867728950a';
export const CABINET = '5f8fad5b-d9cb-469f-a165-70867728950b';
export const ITEM_PIPE = '6f8fad5b-d9cb-469f-a165-70867728950a';
export const ITEM_DIG = '6f8fad5b-d9cb-469f-a165-70867728950b';
export const ITEM_BLOW = '6f8fad5b-d9cb-469f-a165-70867728950c';
export const ITEM_PLAN = '6f8fad5b-d9cb-469f-a165-70867728950d';
export const CONTRACTOR_LINE = '7f8fad5b-d9cb-469f-a165-70867728950a';
export const WORK_ORDER = '8f8fad5b-d9cb-469f-a165-70867728950a';

const drawing = (
  drawingId: string,
  siteId: string | null,
  siteName: string | null,
  kind: 'general' | 'secondary',
  ordinal: number,
) => ({
  drawingId,
  siteId,
  siteName,
  kind,
  ordinal,
  revision: {
    id: REVISION,
    revNo: 1,
    publishedAt: '2026-11-01T08:00:00.000Z',
    tilesAvailable: false,
  },
});

const item = (
  id: string,
  lineNo: number,
  code: string,
  workType: 'civil' | 'installation' | 'planning',
  group: { main: string; sub: string | null },
  extra: Record<string, unknown> = {},
) => ({
  id,
  workOrderId: WORK_ORDER,
  workOrderNumber: 'WO-1',
  lineNo,
  code,
  description: `Line ${code}`,
  unit: 'm',
  quantity: '1000',
  workType,
  recordedQuantity: '100',
  contractors: [],
  group,
  needsDimensions: false,
  ...extra,
});

/** A bundle as the server sends it, parsed with the shared schema (defaults filled in). */
export function makeBundle(patch: Record<string, unknown> = {}): OfflineBundle {
  return OfflineBundleSchema.parse({
    serverTime: '2026-12-01T08:00:00.000Z',
    project: { id: PROJECT, name: 'Project', crsEpsg: 32636 },
    scope: { kind: 'project' },
    drawings: [
      drawing(DRAWING_SECONDARY, SITE_A, 'Alpha site', 'secondary', 1),
      drawing(DRAWING_GENERAL, SITE_A, 'Alpha site', 'general', 1),
      drawing(DRAWING_OTHER, null, null, 'general', 1),
      drawing('3f8fad5b-d9cb-469f-a165-70867728950d', SITE_B, 'Beta site', 'general', 1),
    ],
    revision: {
      ...drawing(DRAWING_GENERAL, null, null, 'general', 1).revision,
      drawingId: DRAWING_GENERAL,
    },
    features: [
      {
        id: ROUTE,
        type: 'route',
        code: 'R-100',
        layer: 'routes',
        geometry: {
          type: 'LineString',
          coordinates: [
            [500000, 3300000],
            [500100, 3300000],
          ],
        },
        lengthM: '100',
      },
      {
        id: CABINET,
        type: 'cabinet',
        code: 'CAB-1',
        layer: 'cabinets',
        geometry: { type: 'Point', coordinates: [500050, 3300050] },
        lengthM: null,
        hasCabinet: true,
      },
    ],
    catalog: [
      item(
        ITEM_PIPE,
        1,
        'P-1',
        'civil',
        { main: 'Pipes', sub: null },
        {
          contractors: [
            {
              contractorLineId: CONTRACTOR_LINE,
              contractorId: '9f8fad5b-d9cb-469f-a165-70867728950a',
              contractorName: 'Contractor one',
              scope: 'North part',
              quantity: '100',
              recordedQuantity: '90',
              registeredOn: '2026-11-10',
            },
          ],
        },
      ),
      item(
        ITEM_DIG,
        2,
        'D-1',
        'civil',
        { main: 'Digging', sub: 'Soil' },
        {
          unit: 'م3',
          needsDimensions: true,
        },
      ),
      item(
        ITEM_BLOW,
        3,
        'B-1',
        'civil',
        { main: BLOWING_MAIN_GROUP, sub: null },
        { quantity: '150' },
      ),
      item(ITEM_PLAN, 4, 'PL-1', 'planning', { main: 'As Built', sub: null }),
    ],
    elementGroups: [
      { element: 'route_general', mains: ['Pipes', 'Digging', BLOWING_MAIN_GROUP] },
      { element: 'cabinet', mains: ['Pipes'] },
      { element: 'planning', mains: ['As Built'] },
    ],
    materials: [
      {
        name: 'Blown cable 48',
        unit: 'm',
        state: {
          kind: 'abf',
          specs: { cores: '48' },
          main: BLOWING_MAIN_GROUP,
          place: null,
          source: 'rule',
        },
      },
    ],
    asBuilt: [],
    settings: {
      gpsWarningDistanceM: 50,
      suggestedQuantity: 'unavailable',
      photoRequirements: {
        status: 'unavailable',
        byWorkType: {},
        fallback: [{ key: 'general', minCount: 1 }],
      },
    },
    ...patch,
  });
}

// ---------- the drawing state (ADR-097) ----------

const designElement = (
  id: string,
  type: 'route' | 'cabinet' | 'box',
  patch: Record<string, unknown>,
) => ({
  id,
  type,
  origin: 'design' as const,
  pendingAdd: false,
  removed: false,
  code: null,
  layer: 'layer',
  area: null,
  lengthM: null,
  status: 'new' as const,
  kind: null,
  cabinet: null,
  ways: null,
  ductSize: null,
  writtenLengthM: null,
  spares: null,
  cableCores: null,
  cableLengthM: null,
  handles: [],
  textHandles: [],
  ...patch,
});

/** The state of the General of the bundle: the route R-100 (100 m) and the cabinet CAB-1, no work. */
export function makeStateSource(patch: Record<string, unknown> = {}): DrawingStateSource {
  return DrawingStateSourceSchema.parse({
    serverTime: '2026-12-01T08:00:00.000Z',
    drawing: {
      drawingId: DRAWING_GENERAL,
      siteId: SITE_A,
      siteName: 'Alpha site',
      kind: 'general',
      ordinal: 1,
    },
    revision: { id: REVISION, revNo: 1 },
    crsEpsg: 32636,
    elements: [
      designElement(ROUTE, 'route', {
        code: 'R-100',
        layer: 'routes',
        geometry: {
          type: 'LineString',
          coordinates: [
            [500000, 3300000],
            [500100, 3300000],
          ],
        },
        lengthM: '100',
        writtenLengthM: '100',
      }),
      designElement(CABINET, 'cabinet', {
        code: 'CAB-1',
        layer: 'cabinets',
        geometry: { type: 'Point', coordinates: [500050, 3300050] },
      }),
    ],
    approved: [],
    pending: [],
    work: [],
    splitItems: [],
    ticks: [],
    numbers: [],
    layers: [],
    ...patch,
  });
}

// ---------- a box (ADR-084) ----------

export const BOX = '5f8fad5b-d9cb-469f-a165-70867728950c';
export const ITEM_BOX = '6f8fad5b-d9cb-469f-a165-70867728950e';
export const CL_BOX_INSTALL = '7f8fad5b-d9cb-469f-a165-70867728950b';
export const CL_BOX_SPLICE = '7f8fad5b-d9cb-469f-a165-70867728950c';
/** Names of the system's base list (the owner's material.xlsx). */
export const BOX_MATERIAL = 'بوكس فيبر 8 فرعه بسبليتر 1:4';
export const BOX_RISER = 'طالعة بوكس';

const boxContractor = (contractorLineId: string, scope: string, n: string) => ({
  contractorLineId,
  contractorId: `9f8fad5b-d9cb-469f-a165-7086772895${n}`,
  contractorName: `Contractor ${n}`,
  scope,
  quantity: '10',
  recordedQuantity: '0',
  registeredOn: '2026-11-10',
});

/**
 * TEST DATA: the bundle with a box of a cabinet and a BOX line split by part, as the owner's trial
 * contractor sheets split line 2-12-4-2 («تركيب البوكس» / «لحام البوكس»).
 */
export function makeBoxBundle(patch: Record<string, unknown> = {}): OfflineBundle {
  const base = makeBundle();
  return makeBundle({
    features: [
      ...base.features,
      {
        id: BOX,
        type: 'box',
        code: '1-4/1',
        layer: 'boxes',
        geometry: { type: 'Point', coordinates: [500060, 3300060] },
        lengthM: null,
        hasCabinet: true,
      },
    ],
    catalog: [
      ...base.catalog,
      item(
        ITEM_BOX,
        5,
        '2-12-4-2',
        'installation',
        { main: BOX_MAIN_GROUP, sub: null },
        {
          unit: 'عدد',
          contractors: [
            boxContractor(CL_BOX_INSTALL, 'تركيب البوكس', '0b'),
            boxContractor(CL_BOX_SPLICE, 'لحام البوكس', '0c'),
          ],
        },
      ),
    ],
    elementGroups: [...base.elementGroups, { element: 'box', mains: [BOX_MAIN_GROUP] }],
    materials: [
      ...(base.materials ?? []),
      {
        name: BOX_MATERIAL,
        unit: 'عدد',
        state: { kind: 'box', specs: {}, main: BOX_MAIN_GROUP, place: null, source: 'rule' },
      },
      {
        name: BOX_RISER,
        unit: 'عدد',
        state: { kind: 'box_riser', specs: {}, main: BOX_MAIN_GROUP, place: null, source: 'rule' },
      },
    ],
    ...patch,
  });
}

// ---------- fake services ----------

export interface Calls {
  bootstrap: (string | null)[];
  state: string[];
  push: SyncPushRequest[];
  status: string[];
  chunks: { photoId: string; offset: number; length: number }[];
}

export interface FakeOptions {
  bundle?: OfflineBundle;
  /** Answers of the pushes, in order; the default applies the op. */
  pushAnswers?: (request: SyncPushRequest, call: number) => OpResult | Error;
  position?: () => Promise<GpsFix>;
  /** The drawing view under the bundle's revision; without it the view answers 404. */
  view?: DrawingView;
  /** The drawing state of ADR-097; without it the state answers 404 (the page works without it). */
  state?: DrawingStateSource;
}

export const FIX: GpsFix = {
  lon: 33.0,
  lat: 29.8,
  accuracyM: 5,
  at: '2026-12-01T08:00:00.000Z',
};

/** A codec that needs no canvas: every image is 4000×3000 and encodes to a few bytes. */
export const fakeCodec: PhotoCodec = {
  decode: async () => ({ width: 4000, height: 3000 }),
  encode: async () =>
    new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5])], { type: 'image/jpeg' }),
  sha256: async () => 'a'.repeat(64),
};

/** The value, or a failure of the test when it is missing (no non-null assertions). */
export function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('A value the test needs is missing');
  return value;
}

let counter = 0;

export function fakeServices(options: FakeOptions = {}) {
  const calls: Calls = { bootstrap: [], state: [], push: [], status: [], chunks: [] };
  const outbox = createMemoryOutbox();
  const bundle = options.bundle ?? makeBundle();
  let pushes = 0;
  const received = new Map<string, number>();
  const services: RecordingServices = {
    api: {
      bootstrap: async (_project, drawingId) => {
        calls.bootstrap.push(drawingId);
        return bundle;
      },
      revisionView: async () => {
        if (options.view) return options.view;
        throw new ApiClientError('NOT_FOUND', 404);
      },
      drawingState: async (_project, drawingId) => {
        calls.state.push(drawingId);
        if (options.state) return options.state;
        throw new ApiClientError('NOT_FOUND', 404);
      },
      push: async (_project, request) => {
        calls.push.push(request);
        pushes += 1;
        const op = request.ops[0];
        if (!op) throw new Error('empty');
        const answer = options.pushAnswers?.(request, pushes);
        if (answer instanceof Error) throw answer;
        return {
          serverTime: '2026-12-01T08:00:01.000Z',
          results: [
            answer ?? {
              clientOpId: op.clientOpId,
              outcome: 'applied',
              updateId: '0a8fad5b-d9cb-469f-a165-70867728950a',
            },
          ],
        };
      },
      photoStatus: async (_project, photoId): Promise<PhotoUploadStatus> => {
        calls.status.push(photoId);
        return {
          photoId,
          sizeBytes: 8,
          receivedBytes: received.get(photoId) ?? 0,
          state: 'receiving',
        };
      },
      putChunk: async (_project, photoId, offset, bytes): Promise<PhotoUploadStatus> => {
        calls.chunks.push({ photoId, offset, length: bytes.length });
        received.set(photoId, offset + bytes.length);
        const done = offset + bytes.length >= 8;
        return {
          photoId,
          sizeBytes: 8,
          receivedBytes: offset + bytes.length,
          state: done ? 'stored' : 'receiving',
        };
      },
    },
    outbox,
    codec: fakeCodec,
    position: options.position ?? (async () => FIX),
    now: () => new Date('2026-12-01T09:00:00.000Z'),
    uuid: () => {
      counter += 1;
      return `0b8fad5b-d9cb-469f-a165-${String(counter).padStart(12, '0')}`;
    },
    deviceId: () => '0c8fad5b-d9cb-469f-a165-70867728950a',
  };
  return { services, calls, outbox, bundle };
}
