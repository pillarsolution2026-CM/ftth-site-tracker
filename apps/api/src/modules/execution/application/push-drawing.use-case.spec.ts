import type {
  AsBuiltEdit,
  DrawingElement,
  DrawingStateSource,
  LinePart,
  OpResult,
  RecordAsBuiltEditOp,
  RecordUpdateOp,
  RecordedWork,
  SetElementStateOp,
  SyncOp,
} from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import { NOTHING_APPROVED } from '../../asbuilt/domain/review.js';
import { Phase2UnavailableCapabilities } from './phase2-capabilities.js';
import type { ExecutionTx, NewAsBuiltEdit, NewElementState, NewUpdate } from './ports.js';
import { PushSyncUseCase } from './push-sync.use-case.js';

// The As-Built drawing from recorded work (ADR-097): the marked part, «خلص», cancelling, «رينج»
// and new elements. Trial names and lengths only.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-12-26T10:00:00Z');
const REVISION = id(3);
const CABINET = id(20);
const BUNDLE = id(21);
const SINGLE = id(22);
const BOX = id(23);
const ITEM = id(4);
/** The work-order line `40 + n` is of the n-th kind of work. */
const WORK_TYPES = ['civil', 'installation', 'planning'] as const;

const element = (elementId: string, more: Partial<DrawingElement>): DrawingElement => ({
  id: elementId,
  type: 'route',
  origin: 'design',
  pendingAdd: false,
  removed: false,
  code: null,
  layer: '0',
  geometry: { type: 'Point', coordinates: [0, 0] },
  area: null,
  lengthM: null,
  status: 'new',
  kind: null,
  cabinet: '1-1',
  ways: null,
  ductSize: null,
  writtenLengthM: null,
  spares: null,
  cableCores: null,
  cableLengthM: null,
  handles: [],
  textHandles: [],
  ...more,
});
const line = (...coordinates: [number, number][]): DrawingElement['geometry'] => ({
  type: 'LineString',
  coordinates,
});

/** A cabinet, a bundle of 100 m, a single of 10 m at its end and a box on it. */
const source = (more: Partial<DrawingStateSource> = {}): DrawingStateSource => ({
  serverTime: NOW.toISOString(),
  drawing: { drawingId: id(5), siteId: null, siteName: null, kind: 'secondary', ordinal: 1 },
  revision: { id: REVISION, revNo: 1 },
  crsEpsg: 32636,
  elements: [
    element(CABINET, { type: 'cabinet', code: '1-1', cabinet: null }),
    element(BUNDLE, { ways: 7, writtenLengthM: '100', geometry: line([0, 0], [100, 0]) }),
    element(SINGLE, {
      ways: 1,
      writtenLengthM: '10',
      geometry: line([100, 0], [100, 10]),
      start: 'bundle_end',
    }),
    element(BOX, {
      type: 'box',
      code: '1-1/1',
      geometry: { type: 'Point', coordinates: [100, 11] },
    }),
  ],
  approved: [],
  pending: [],
  work: [],
  splitItems: [],
  ticks: [],
  numbers: [],
  layers: [{ layer: 'BOX', type: 'box', ways: null, kind: '144', status: 'new' }],
  ...more,
});
const work = (
  featureId: string,
  main: string,
  sub: string | null,
  more: Partial<RecordedWork> = {},
): RecordedWork => ({
  key: `${featureId}:${main}`,
  featureId,
  workOrderItemId: ITEM,
  status: 'approved',
  unsent: false,
  workType: 'civil',
  group: { main, sub },
  description: main,
  unit: 'م.ط',
  quantity: '100',
  dimensions: null,
  part: { kind: 'whole' },
  scope: null,
  materials: [],
  ...more,
});

interface World {
  type: DrawingElement['type'];
  cancelled: boolean;
  offRoute: boolean;
  source: DrawingStateSource | null;
}

function setup(partial: Partial<World> = {}) {
  const world: World = {
    type: 'route',
    cancelled: false,
    offRoute: false,
    source: source(),
    ...partial,
  };
  const updates: NewUpdate[] = [];
  const states: NewElementState[] = [];
  const edits: NewAsBuiltEdit[] = [];
  const events: DomainEventInput[] = [];
  const tx = {
    lockProject: async () => undefined,
    findOperation: async () => null,
    insertOperation: async () => undefined,
    appendEvent: async (event: DomainEventInput) => void events.push(event),
    featureExists: async () => true,
    featureInPublishedRevision: async () => ({
      featureType: world.type,
      revisionPublishedAt: new Date(0),
      cancelled: world.cancelled,
    }),
    featureInScope: async () => true,
    featureInRevision: async () => true,
    cabinetTakenByOtherDrawing: async () => false,
    latestPublishedRevision: async () => ({
      id: REVISION,
      revNo: 1,
      publishedAt: new Date(0),
      hasTiles: false,
    }),
    findItems: async (_project: string, ids: readonly string[]) =>
      ids.map((itemId) => ({
        id: itemId,
        workType: WORK_TYPES[Number(itemId.slice(-1))],
        unit: 'م',
        group: null,
        scopes: [],
      })),
    lockContractorLines: async () => [],
    wouldOverrun: async () => false,
    gpsDistanceM: async () => 0,
    anyPhotoExists: async () => false,
    insertUpdate: async (update: NewUpdate) => void updates.push(update),
    drawingSource: async () => world.source,
    pointsOffRoute: async () => world.offRoute,
    insertElementState: async (state: NewElementState) => void states.push(state),
    // As-Built
    publishedRevision: async () => ({ publishedAt: new Date(0), crsEpsg: 32636 }),
    revisionInScope: async () => true,
    geometryOutsideDrawing: async () => false,
    featureIdTaken: async () => false,
    asBuiltTarget: async () => ({
      featureType: world.type,
      origin: 'design' as const,
      cancelled: world.cancelled,
    }),
    geometryFacts: async () => ({ valid: true, lengthM: 5 }),
    approvedVersions: async () => NOTHING_APPROVED,
    newElementPlace: async () => ({
      drawing: 'secondary' as const,
      layers: source().layers,
      cabinet: '1-1',
    }),
    insertAsBuiltEdit: async (edit: NewAsBuiltEdit) => {
      edits.push(edit);
      return { lengthM: null };
    },
  } as unknown as ExecutionTx;
  const useCase = new PushSyncUseCase(
    { run: (run) => run(tx) },
    new Phase2UnavailableCapabilities(),
    { now: () => NOW },
    { next: () => id(99) },
  );
  const push = async (op: SyncOp, asBuilt: '1' | '2' = '2'): Promise<OpResult | undefined> => {
    const [result] = await useCase.execute({
      projectId: id(10),
      userId: id(11),
      deviceId: id(12),
      scope: { kind: 'project' },
      asBuiltScope: { kind: 'project' },
      ops: [op],
      asBuilt,
    });
    return result;
  };
  return { push, updates, states, edits, events };
}

const refusal = (result: OpResult | undefined) =>
  result?.outcome === 'rejected' ? result.code : null;

type Line = RecordUpdateOp['payload']['lines'][number];
const update = (
  lines: Partial<Line>[],
  more: Partial<RecordUpdateOp['payload']> = {},
): RecordUpdateOp => ({
  kind: 'execution_update.record',
  clientOpId: id(1),
  capturedAt: '2026-12-26T09:00:00Z',
  payload: {
    featureId: BUNDLE,
    drawingId: null,
    designRevisionId: REVISION,
    workType: 'civil',
    lines: lines.map((over) => ({
      workOrderItemId: id(40 + WORK_TYPES.indexOf(more.workType ?? 'civil')),
      quantity: '10',
      role: 'work',
      performer: { kind: 'self' },
      dimensions: null,
      part: null,
      ...over,
    })) as Line[],
    label: null,
    note: null,
    gps: { lon: 31, lat: 30, accuracyM: 5, at: '2026-12-26T09:00:00Z' },
    photos: [],
    acknowledgedWarnings: [],
    workDate: null,
    ...more,
  },
});

describe('the part of the route a line was done on', () => {
  const between: LinePart = { kind: 'between', from: [0, 0], to: [40, 0] };

  it('is stored with the line and flagged when it is missing', async () => {
    const world = setup();
    expect((await world.push(update([{ part: between }])))?.outcome).toBe('applied');
    expect((await world.push(update([{}])))?.outcome).toBe('applied');
    expect(world.updates.map((u) => [u.lines[0]?.part, u.flags])).toEqual([
      [between, []],
      [null, ['PART_MISSING']],
    ]);
    expect(world.events[0]?.payload).toMatchObject({ lines: [{ part: between }] });
  });

  it('is not asked for on a box, on a material line or in planning', async () => {
    const box = setup({ type: 'box', source: null });
    await box.push(update([{}], { featureId: BOX }));
    const planning = setup();
    await planning.push(update([{}], { workType: 'planning' }));
    expect([box.updates[0]?.flags, planning.updates[0]?.flags]).toEqual([[], []]);
  });

  it('is refused where there is no route, or on a material line', async () => {
    const box = setup({ type: 'box' });
    expect(await box.push(update([{ part: between }], { featureId: BOX }))).toMatchObject({
      outcome: 'rejected',
      code: 'PART_INVALID',
      details: { line: '0' },
    });
    const material = setup();
    expect(
      refusal(await material.push(update([{ role: 'material', performer: null, part: between }]))),
    ).toBe('PART_INVALID');
  });

  it('far from the route is kept with a flag', async () => {
    const world = setup({ offRoute: true });
    await world.push(update([{ part: { kind: 'point', at: [500, 500] } }]));
    expect(world.updates[0]?.flags).toEqual(['PART_OFF_ROUTE']);
    // The whole route has no point to check.
    await world.push(update([{ part: { kind: 'whole' } }]));
    expect(world.updates[1]?.flags).toEqual([]);
  });
});

describe('installations before the civil is finished', () => {
  it('are kept with a flag; civil work has none', async () => {
    const world = setup({ type: 'box' });
    await world.push(update([{}], { featureId: BOX, workType: 'installation' }));
    await world.push(update([{}], { featureId: BOX, workType: 'civil' }));
    expect(world.updates.map((u) => u.flags)).toEqual([['CIVIL_NOT_FINISHED'], []]);
  });
});

describe('a cancelled element', () => {
  it('takes no work and no change but being put back; an older phone gets the refusal it knows', async () => {
    const world = setup({ cancelled: true });
    expect(refusal(await world.push(update([{}])))).toBe('ELEMENT_CANCELLED');
    expect(refusal(await world.push(update([{}]), '1'))).toBe('FEATURE_NOT_FOUND');
    expect(refusal(await world.push(edit('cancel')))).toBe('ELEMENT_CANCELLED');
    expect((await world.push(edit('restore')))?.outcome).toBe('applied');
  });
});

const tick = (
  featureId: string,
  more: Partial<SetElementStateOp['payload']> = {},
): SetElementStateOp => ({
  kind: 'element_state.set',
  clientOpId: id(1),
  capturedAt: '2026-12-26T09:30:00Z',
  payload: {
    featureId,
    designRevisionId: REVISION,
    stage: 'civil',
    finished: true,
    sharedDig: false,
    ...more,
  },
});

describe('«خلص» on an element', () => {
  /** A General: its only route is finished by its laying and the supervisor's tick. */
  const general = (...lines: RecordedWork[]) =>
    source({
      drawing: { ...source().drawing, kind: 'general' },
      elements: source().elements.filter((candidate) => candidate.id === BUNDLE),
      work: lines,
    });

  it('is refused while something is left, before anything is written', async () => {
    const world = setup({ source: general() });
    expect(refusal(await world.push(tick(BUNDLE)))).toBe('STAGE_NOT_READY');
    expect([world.states, world.events]).toEqual([[], []]);
  });

  it('is kept with who and when once only the tick is left', async () => {
    const world = setup({ source: general(work(BUNDLE, 'بنادل', '7 انبوبة')) });
    expect((await world.push(tick(BUNDLE)))?.outcome).toBe('applied');
    expect(world.states[0]).toMatchObject({
      featureId: BUNDLE,
      stage: 'civil',
      finished: true,
      userId: id(11),
      capturedAt: new Date('2026-12-26T09:30:00Z'),
      receivedAt: NOW,
    });
    expect(world.events[0]).toMatchObject({
      entity: 'element_state',
      type: 'element_state.set',
      payload: { stage: 'civil', finished: true, sharedDig: false },
    });
  });

  it('a route finished by its recorded lines has nothing to tick', async () => {
    const world = setup({ source: source({ work: [work(BUNDLE, 'بنادل', '7 انبوبة')] }) });
    expect(refusal(await world.push(tick(BUNDLE)))).toBe('STAGE_NOT_READY');
  });

  it('«الحفر مشترك» stands apart from it and is said of a route only', async () => {
    const world = setup();
    const shared = { sharedDig: true, finished: false };
    expect((await world.push(tick(BUNDLE, shared)))?.outcome).toBe('applied');
    expect(world.states[0]).toMatchObject(shared);
    const box = setup({ type: 'box' });
    expect(refusal(await box.push(tick(BOX, shared)))).toBe('STAGE_NOT_READY');
  });

  it('is taken back whatever is recorded', async () => {
    const world = setup({ source: null });
    expect((await world.push(tick(BUNDLE, { finished: false })))?.outcome).toBe('applied');
  });
});

function edit(
  kind: Extract<AsBuiltEdit['kind'], 'cancel' | 'restore' | 'convert' | 'change'>,
  featureId = BOX,
  to: 'box' | 'ring' = 'ring',
): RecordAsBuiltEditOp {
  const base = {
    featureId,
    designRevisionId: REVISION,
    baseVersion: 0,
    note: 'سبب تجريبي',
    gps: null,
  };
  return {
    kind: 'asbuilt_edit.record',
    clientOpId: id(1),
    capturedAt: '2026-12-26T09:00:00Z',
    payload:
      kind === 'convert'
        ? { ...base, kind, to }
        : kind === 'change'
          ? { ...base, kind, changes: { kind: '288' } }
          : { ...base, kind },
  } as RecordAsBuiltEditOp;
}

describe('cancelling and «رينج»', () => {
  const boxed = (status: RecordedWork['status']) =>
    source({
      work: [work(BOX, 'BOX', null, { workType: 'installation', part: null, status })],
    });

  it('an element with recorded work is not cancelled, even when the work waits for review', async () => {
    const world = setup({ type: 'box', source: boxed('pending') });
    expect(refusal(await world.push(edit('cancel')))).toBe('ELEMENT_HAS_WORK');
    expect(refusal(await world.push(edit('convert')))).toBe('BOX_HAS_INSTALLATIONS');
    expect(world.edits).toEqual([]);
  });

  it('with nothing recorded both wait for the technical office, with what they say', async () => {
    const world = setup({ type: 'box' });
    expect((await world.push(edit('cancel')))?.outcome).toBe('applied');
    expect((await world.push(edit('convert')))?.outcome).toBe('applied');
    expect(world.edits.map((e) => [e.kind, e.convertTo, e.added])).toEqual([
      ['cancel', null, null],
      ['convert', 'ring', null],
    ]);
    expect(world.events[1]?.payload).toMatchObject({ kind: 'convert', convertTo: 'ring' });
  });

  it('only a box becomes a رينج', async () => {
    expect(refusal(await setup().push(edit('convert', BUNDLE)))).toBe('CONVERT_NOT_ALLOWED');
    const already = setup({ type: 'box' });
    expect(refusal(await already.push(edit('convert', BOX, 'box')))).toBe('CONVERT_NOT_ALLOWED');
  });

  it('other values keep what changed', async () => {
    const world = setup();
    expect((await world.push(edit('change', BUNDLE)))?.outcome).toBe('applied');
    expect(world.edits[0]?.changes).toEqual({ kind: '288' });
    expect(world.events[0]?.payload).toMatchObject({ changes: { kind: '288' } });
  });
});

describe('a new element', () => {
  const add = (layer: string | null, label: string | null = null): RecordAsBuiltEditOp => ({
    kind: 'asbuilt_edit.record',
    clientOpId: id(1),
    capturedAt: '2026-12-26T09:00:00Z',
    payload: {
      kind: 'add_symbol',
      featureId: id(60),
      featureType: 'box',
      designRevisionId: REVISION,
      geometry: { type: 'Point', coordinates: [50, 5] },
      label,
      layer,
      note: null,
      gps: null,
    },
  });

  it('is read like the drawing: its layer’s kind, its number and the cabinet around it', async () => {
    const world = setup();
    expect((await world.push(add('BOX', '2')))?.outcome).toBe('applied');
    expect(world.edits[0]?.added).toMatchObject({ layer: 'BOX', code: '1-1/2' });
    expect(world.events[0]?.payload).toMatchObject({ layer: 'BOX', code: '1-1/2' });
  });

  it('is refused on a layer the drawing does not have for its type', async () => {
    const world = setup();
    expect(refusal(await world.push(add('KW-ROOM')))).toBe('LAYER_NOT_FOUND');
    expect(world.edits).toEqual([]);
  });

  it('of a phone built before ADR-097 has no layer and is kept', async () => {
    const world = setup();
    expect((await world.push(add(null), '1'))?.outcome).toBe('applied');
    expect(world.edits[0]?.added?.layer).toBeNull();
  });
});
