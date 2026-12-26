import {
  OfflineBundleSchema,
  RecordUpdateOpSchema,
  SetElementStateOpSchema,
  type CatalogItem,
  type DrawingElement,
  type DrawingStateSource,
  type SyncOp,
} from '@ftth/shared';
import type { OutboxEntry } from '@ftth/sync';
import { createVault } from '../../../shared/crypto/vault';
import { testRandom } from '../../../shared/crypto/test-random';
import { builtStateOf, opsKey, ownOpsOf, withAddedFeatures } from './built-state';
import { loadCachedState, newerState, saveState, stateFileName } from './state-cache';
import { loadCachedBundle } from './bundle-cache';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ROUTE = id(1);
const REVISION = id(2);
const DRAWING = id(3);
const ITEM = id(4);
const SERVER_TIME = '2026-12-26T10:00:00.000Z';

const route: DrawingElement = {
  id: ROUTE,
  type: 'route',
  origin: 'design',
  pendingAdd: false,
  removed: false,
  code: null,
  layer: '0',
  geometry: {
    type: 'LineString',
    coordinates: [
      [0, 0],
      [400, 0],
    ],
  },
  area: null,
  lengthM: '400',
  status: 'new',
  kind: null,
  cabinet: null,
  ways: 7,
  ductSize: null,
  writtenLengthM: null,
  spares: null,
  cableCores: null,
  cableLengthM: null,
  handles: [],
  textHandles: [],
};
const source: DrawingStateSource = {
  serverTime: SERVER_TIME,
  drawing: { drawingId: DRAWING, siteId: null, siteName: null, kind: 'general', ordinal: 1 },
  revision: { id: REVISION, revNo: 1 },
  crsEpsg: 32636,
  elements: [route],
  approved: [],
  pending: [],
  work: [],
  splitItems: [],
  ticks: [],
  numbers: [],
  layers: [],
};
const item: CatalogItem = {
  id: ITEM,
  workOrderId: id(5),
  workOrderNumber: 'WO-1',
  lineNo: 1,
  code: 'C-1',
  description: 'laying',
  unit: 'م.ط',
  quantity: '1000',
  workType: 'civil',
  recordedQuantity: '0',
  contractors: [],
  group: { main: 'بنادل', sub: '7 انبوبة' },
  needsDimensions: false,
};

const record = (n: number): SyncOp =>
  RecordUpdateOpSchema.parse({
    kind: 'execution_update.record',
    clientOpId: id(100 + n),
    capturedAt: '2026-12-26T11:00:00Z',
    payload: {
      featureId: ROUTE,
      drawingId: null,
      designRevisionId: REVISION,
      workType: 'civil',
      lines: [
        {
          workOrderItemId: ITEM,
          quantity: '120',
          role: 'work',
          performer: { kind: 'self' },
          part: { kind: 'whole' },
        },
      ],
      label: null,
      note: null,
      gps: null,
      photos: [
        {
          photoId: id(200 + n),
          requirementKey: 'general',
          sha256: 'a'.repeat(64),
          sizeBytes: 10,
          contentType: 'image/jpeg',
          takenAt: '2026-12-26T11:00:00Z',
          gps: null,
        },
      ],
      acknowledgedWarnings: [],
      workDate: '2026-12-26',
    },
  });
const entry = (
  op: SyncOp,
  state: OutboxEntry['state'],
  appliedAt: string | null = null,
): OutboxEntry => ({
  clientOpId: op.clientOpId,
  op,
  state,
  attempts: 0,
  updateId: null,
  rejection: null,
  appliedAt,
});

describe('the device’s own work on the downloaded state (ADR-097)', () => {
  const waiting = record(1);
  const sentAfter = record(2);
  const sentBefore = record(3);
  const refused = record(4);
  // The store returns the newest first.
  const entries = [
    entry(refused, 'rejected'),
    entry(sentBefore, 'applied', '2026-12-26T09:00:00.000Z'),
    entry(sentAfter, 'applied', '2026-12-26T10:30:00.000Z'),
    entry(waiting, 'pending'),
  ];

  it('takes what waits and what was applied after the state, oldest first, never a refused one', () => {
    expect(ownOpsOf(entries, SERVER_TIME).map((op) => op.clientOpId)).toEqual([
      waiting.clientOpId,
      sentAfter.clientOpId,
    ]);
  });

  it('draws them on the drawing: a waiting line counts, a refused one does not', () => {
    const ops = ownOpsOf(entries, SERVER_TIME);
    const { own, state } = builtStateOf(source, ops, { catalog: [item], materials: [] }, 'م');
    expect(own.work.map((line) => line.key)).toEqual([
      `${waiting.clientOpId}:1`,
      `${sentAfter.clientOpId}:1`,
    ]);
    expect(own.work.every((line) => line.unsent && line.part?.kind === 'whole')).toBe(true);
    expect(state.work.of(ROUTE)).toHaveLength(2);
    expect(
      builtStateOf(source, [], { catalog: [item], materials: [] }, 'م').state.work.of(ROUTE),
    ).toHaveLength(0);
  });

  it('draws an unsent tick, and keeps the same key while the ops are the same', () => {
    const tick = SetElementStateOpSchema.parse({
      kind: 'element_state.set',
      clientOpId: id(300),
      capturedAt: '2026-12-26T11:30:00Z',
      payload: {
        featureId: ROUTE,
        designRevisionId: REVISION,
        stage: 'civil',
        finished: true,
        sharedDig: false,
      },
    });
    const { own } = builtStateOf(source, [tick], { catalog: [], materials: [] }, 'م');
    expect(own.ticks).toMatchObject([{ featureId: ROUTE, stage: 'civil', finished: true }]);
    expect(opsKey([tick, waiting])).toBe(opsKey([tick, waiting]));
    expect(opsKey([tick])).not.toBe(opsKey([tick, waiting]));
  });

  it('shows an element added on the phone before the bundle brings it', () => {
    const added = { ...route, id: id(50), origin: 'added' as const, pendingAdd: true };
    const features = [
      {
        id: ROUTE,
        type: 'route' as const,
        code: null,
        layer: '0',
        geometry: route.geometry,
        lengthM: '400',
      },
    ];
    const own = { ...source, elements: [route, added] };
    const shown = withAddedFeatures(features, own);
    expect(shown.map((f) => f.id)).toEqual([ROUTE, id(50)]);
    // Nothing to add: the very same array (the map keeps its pan and zoom).
    expect(withAddedFeatures(features, source)).toBe(features);
    expect(withAddedFeatures(features, null)).toBe(features);
  });
});

describe('the state kept on the phone (ADR-097)', () => {
  const vault = createVault(async () => new Uint8Array(32).fill(5), testRandom);
  const files = new Map<string, string>();
  const io = {
    readText: async (name: string) => files.get(name) ?? null,
    writeText: async (name: string, text: string) => void files.set(name, text),
  };

  it('keeps it sealed per user, project and drawing, and reads it back', async () => {
    await saveState(io, vault, 'u', 'p', source);
    expect(files.get(stateFileName('u', 'p', DRAWING))).not.toContain('serverTime');
    expect(await loadCachedState(io, vault, 'u', 'p', DRAWING)).toEqual(source);
    expect(await loadCachedState(io, vault, 'other', 'p', DRAWING)).toBeNull();
  });

  it('reads a damaged or foreign file as no state', async () => {
    files.set(stateFileName('u', 'p', id(77)), await vault.sealText('{"nope":1}'));
    expect(await loadCachedState(io, vault, 'u', 'p', id(77))).toBeNull();
    files.set(stateFileName('u', 'p', id(78)), 'not sealed');
    expect(await loadCachedState(io, vault, 'u', 'p', id(78))).toBeNull();
  });

  it('never goes back in time', () => {
    const older = { ...source, serverTime: '2026-12-26T09:00:00.000Z' };
    expect(newerState(source, older)).toBe(source);
    expect(newerState(older, source)).toBe(source);
    expect(newerState(null, older)).toBe(older);
  });

  it('opens a bundle stored before the new fields existed', async () => {
    const old = {
      serverTime: SERVER_TIME,
      project: { id: id(9), name: 'p', crsEpsg: 32636 },
      scope: { kind: 'project' },
      revision: {
        id: REVISION,
        revNo: 1,
        publishedAt: SERVER_TIME,
        tilesAvailable: false,
        drawingId: DRAWING,
      },
      features: [],
      catalog: [{ ...item, contractors: undefined, group: undefined, needsDimensions: undefined }],
      // An approved state of an older server: none of the data fields.
      asBuilt: [
        {
          featureId: id(6),
          featureType: 'box',
          added: false,
          geometry: { type: 'Point', coordinates: [1, 2] },
          lengthM: null,
          label: null,
          geometryVersion: 1,
          labelVersion: 0,
        },
      ],
      settings: {
        gpsWarningDistanceM: 50,
        suggestedQuantity: 'unavailable',
        photoRequirements: { status: 'unavailable', byWorkType: {}, fallback: [] },
      },
    };
    expect(OfflineBundleSchema.safeParse(old).success).toBe(true);
    files.set(`bundle-u-${id(9)}-${DRAWING}.json`, await vault.sealText(JSON.stringify(old)));
    const bundle = await loadCachedBundle(io, vault, 'u', id(9), DRAWING);
    expect(bundle?.asBuilt[0]).toMatchObject({
      dataVersion: 0,
      cancelled: false,
      convertedTo: null,
      changes: null,
    });
  });
});
