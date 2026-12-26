import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  MATERIAL_KIND_INFO,
  scopeKeyOf,
  type RecordUpdateOp,
} from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import type {
  ContractorLineFacts,
  ExecutionScope,
  ExecutionTx,
  ExecutionUnitOfWork,
  NewUpdate,
  StoredOperation,
} from './ports.js';
import {
  fakeStore,
  NAMES,
  NO_DETAILS,
  type FakeStore,
} from '../../materials/testing/fake-line-materials.js';
import type { LineReviewTx } from './line-review.ports.js';
import { Phase2UnavailableCapabilities } from './phase2-capabilities.js';
import { ownCrewParts, PushSyncUseCase } from './push-sync.use-case.js';

/** The As-Built side is not used by these Phase 3 races (see push-asbuilt.use-case.spec.ts). */
const asBuiltStubs: Pick<
  ExecutionTx,
  | 'publishedRevision'
  | 'featureIdTaken'
  | 'asBuiltTarget'
  | 'geometryFacts'
  | 'revisionInScope'
  | 'geometryOutsideDrawing'
  | 'addedFeatureInScope'
  | 'approvedVersions'
  | 'insertAsBuiltEdit'
  | 'drawingSource'
  | 'pointsOffRoute'
  | 'newElementPlace'
  | 'insertElementState'
  | 'proposalTarget'
  | 'insertGpsProposal'
  | 'materials'
  | 'lineReview'
> = {
  materials: fakeStore(),
  // ADR-071: corrections are covered by push-correct.use-case.spec.ts.
  lineReview: {} as LineReviewTx,
  proposalTarget: async () => null,
  insertGpsProposal: async () => undefined,
  publishedRevision: async () => null,
  featureIdTaken: async () => false,
  asBuiltTarget: async () => null,
  geometryFacts: async () => ({ valid: true, lengthM: 1 }),
  revisionInScope: async () => true,
  geometryOutsideDrawing: async () => false,
  addedFeatureInScope: async () => true,
  approvedVersions: async () => ({ geometryVersion: 0, labelVersion: 0, dataVersion: 0 }),
  insertAsBuiltEdit: async () => ({ lengthM: null }),
  drawingSource: async () => null,
  pointsOffRoute: async () => false,
  newElementPlace: async () => ({ drawing: 'general', layers: [], cabinet: null }),
  insertElementState: async () => undefined,
};

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const op: RecordUpdateOp = {
  kind: 'execution_update.record',
  clientOpId: id(1),
  capturedAt: '2026-10-30T10:00:00Z',
  payload: {
    featureId: id(2),
    drawingId: null,
    designRevisionId: id(3),
    workType: 'civil',
    lines: [
      {
        workOrderItemId: id(4),
        quantity: '1',
        role: 'work',
        performer: { kind: 'self' },
        dimensions: null,
      },
    ],
    label: null,
    note: null,
    gps: null,
    photos: [
      {
        photoId: id(5),
        requirementKey: 'general',
        sha256: 'a'.repeat(64),
        sizeBytes: 10,
        contentType: 'image/jpeg',
        takenAt: '2026-10-30T10:00:00Z',
        gps: null,
      },
    ],
    acknowledgedWarnings: [],
    workDate: null,
  },
};

/** A transaction where every check passes and the insert hits `constraint`. */
function uowFailingOn(
  constraint: string,
  code = '23505',
  message = 'duplicate key',
): ExecutionUnitOfWork {
  const pgError = Object.assign(new Error(message), { code, constraint });
  const tx: ExecutionTx = {
    lockProject: async () => undefined,
    findOperation: async () => null,
    insertOperation: async () => undefined,
    featureExists: async () => true,
    featureInPublishedRevision: async () => ({
      featureType: 'box',
      revisionPublishedAt: new Date(0),
    }),
    featureInScope: async () => true,
    latestPublishedRevision: async () => ({
      id: id(3),
      revNo: 1,
      publishedAt: new Date(0),
      hasTiles: false,
    }),
    featureInRevision: async () => true,
    findItems: async () => [{ id: id(4), workType: 'civil', unit: 'م', group: null, scopes: [] }],
    lockContractorLines: async () => [],
    wouldOverrun: async () => false,
    gpsDistanceM: async () => 0,
    anyPhotoExists: async () => false,
    planningDrawing: async () => null,
    publishedRevisionOfDrawing: async () => null,
    cabinetTakenByOtherDrawing: async () => false,
    insertUpdate: async () => {
      throw new Error('Failed query', { cause: pgError });
    },
    appendEvent: async () => undefined,
    ...asBuiltStubs,
  };
  return { run: (work) => work(tx) };
}

describe('PushSyncUseCase races', () => {
  it('answers PHOTO_ID_REUSED when the same photo id lands in another project at the same time', async () => {
    const useCase = new PushSyncUseCase(
      uowFailingOn('execution_photos_pkey'),
      new Phase2UnavailableCapabilities(),
      { now: () => new Date() },
      { next: () => id(9) },
    );
    const results = await useCase.execute({
      projectId: id(10),
      userId: id(11),
      deviceId: id(12),
      scope: { kind: 'project' },
      ops: [op],
    });
    expect(results).toEqual([
      { clientOpId: op.clientOpId, outcome: 'rejected', code: 'PHOTO_ID_REUSED' },
    ]);
  });

  const withMaterials = {
    ...op,
    payload: {
      ...op.payload,
      lines: op.payload.lines.map((line) => ({ ...line, materials: [{}] })),
    },
  } as unknown as RecordUpdateOp;

  it.each([
    ['22003', op, 'ITEM_NOT_FOUND'],
    ['22008', op, 'ITEM_NOT_FOUND'],
    ['22P05', withMaterials, 'MATERIAL_DETAIL_INVALID'],
  ])('rejects an op the database cannot store (%s) and goes on', async (sqlState, bad, code) => {
    const cause = Object.assign(new Error('x'), { code: sqlState });
    let call = 0;
    const uow: ExecutionUnitOfWork = {
      run: async () => {
        call += 1;
        if (call === 1) throw new Error('Failed query', { cause });
        return { clientOpId: id(40), outcome: 'applied', updateId: id(41) } as never;
      },
    };
    const useCase = new PushSyncUseCase(
      uow,
      new Phase2UnavailableCapabilities(),
      { now: () => new Date() },
      { next: () => id(9) },
    );
    const results = await useCase.execute({
      projectId: id(10),
      userId: id(11),
      deviceId: id(12),
      scope: { kind: 'project' },
      ops: [bad, { ...op, clientOpId: id(40) }],
    });
    expect(results).toEqual([
      { clientOpId: op.clientOpId, outcome: 'rejected', code, details: { reason: 'INVALID_DATA' } },
      { clientOpId: id(40), outcome: 'applied', updateId: id(41) },
    ]);
  });

  it.each([
    [
      '',
      '23514',
      'contractor quantity exceeded (contractor line x)',
      'CONTRACTOR_QUANTITY_EXCEEDED',
    ],
    [
      '',
      '23514',
      'the contractor line belongs to another work-order line',
      'CONTRACTOR_LINE_NOT_FOUND',
    ],
    ['execution_update_lines_contractor_line_fkey', '23503', 'fk', 'CONTRACTOR_LINE_NOT_FOUND'],
  ] as const)(
    'turns the contractor backstop (%s %s) into a rejection of the op, not a failed batch',
    async (constraint, code, message, expected) => {
      const useCase = new PushSyncUseCase(
        uowFailingOn(constraint, code, message),
        new Phase2UnavailableCapabilities(),
        { now: () => new Date() },
        { next: () => id(9) },
      );
      const results = await useCase.execute({
        projectId: id(10),
        userId: id(11),
        deviceId: id(12),
        scope: { kind: 'project' },
        ops: [op],
      });
      expect(results).toEqual([{ clientOpId: op.clientOpId, outcome: 'rejected', code: expected }]);
    },
  );

  it('rethrows unrelated database errors', async () => {
    const useCase = new PushSyncUseCase(
      uowFailingOn('something_else'),
      new Phase2UnavailableCapabilities(),
      { now: () => new Date() },
      { next: () => id(9) },
    );
    await expect(
      useCase.execute({
        projectId: id(10),
        userId: id(11),
        deviceId: id(12),
        scope: { kind: 'project' },
        ops: [op],
      }),
    ).rejects.toThrow('Failed query');
  });
});

describe('PushSyncUseCase contractor lines (ADR-052)', () => {
  const ITEM = id(4);
  const OTHER_ITEM = id(40);
  const CL_A = id(51);
  const CL_B = id(52);
  const CL_OTHER_ITEM = id(53);

  const contractorLines = (): ContractorLineFacts[] => [
    {
      id: CL_A,
      workOrderItemId: ITEM,
      quantity: '50',
      recordedQuantity: '10',
      registeredOn: '2026-10-01',
      scope: null,
    },
    {
      id: CL_B,
      workOrderItemId: ITEM,
      quantity: '100',
      recordedQuantity: '0',
      registeredOn: '2026-10-01',
      scope: null,
    },
    {
      id: CL_OTHER_ITEM,
      workOrderItemId: OTHER_ITEM,
      quantity: '100',
      recordedQuantity: '0',
      registeredOn: '2026-10-01',
      scope: null,
    },
  ];

  function setup(lines = contractorLines()) {
    const inserted: NewUpdate[] = [];
    const events: unknown[] = [];
    const tx = {
      lockProject: async () => undefined,
      findOperation: async () => null,
      insertOperation: async () => undefined,
      featureExists: async () => true,
      featureInPublishedRevision: async () => ({
        featureType: 'box' as const,
        revisionPublishedAt: new Date(0),
      }),
      featureInScope: async () => true,
      latestPublishedRevision: async () => ({
        id: id(3),
        revNo: 1,
        publishedAt: new Date(0),
        hasTiles: false,
      }),
      featureInRevision: async () => true,
      findItems: async () => [
        { id: ITEM, workType: 'civil' as const, unit: 'م', group: null, scopes: [] },
      ],
      // Only the known contractor lines of this project are found, like the real query.
      lockContractorLines: async (_project: string, ids: readonly string[]) =>
        lines.filter((line) => ids.includes(line.id)),
      wouldOverrun: async () => false,
      gpsDistanceM: async () => 0,
      anyPhotoExists: async () => false,
      planningDrawing: async () => null,
      publishedRevisionOfDrawing: async () => null,
      cabinetTakenByOtherDrawing: async () => false,
      insertUpdate: async (update: NewUpdate) => {
        inserted.push(update);
      },
      appendEvent: async (event: unknown) => {
        events.push(event);
      },
      ...asBuiltStubs,
    } as ExecutionTx;
    const useCase = new PushSyncUseCase(
      { run: (work) => work(tx) },
      new Phase2UnavailableCapabilities(),
      { now: () => new Date() },
      { next: () => id(9) },
    );
    const push = (workLines: RecordUpdateOp['payload']['lines']) =>
      useCase.execute({
        projectId: id(10),
        userId: id(11),
        deviceId: id(12),
        scope: { kind: 'project' },
        ops: [{ ...op, payload: { ...op.payload, lines: workLines } }],
      });
    return { push, inserted, events };
  }

  const work = (
    quantity: string,
    performer: RecordUpdateOp['payload']['lines'][number]['performer'],
    workOrderItemId = ITEM,
  ) => ({ workOrderItemId, quantity, role: 'work' as const, performer, dimensions: null });

  it('accepts a work line of the own crew, with no cap', async () => {
    const { push, inserted } = setup();
    const [result] = await push([work('100000', { kind: 'self' })]);
    expect(result?.outcome).toBe('applied');
    expect(inserted[0]?.lines[0]?.performer).toEqual({ kind: 'self' });
  });

  it('accepts a contractor line up to what is left of its quantity', async () => {
    const { push, inserted, events } = setup();
    const [result] = await push([work('40', { kind: 'contractor', contractorLineId: CL_A })]);
    expect(result?.outcome).toBe('applied');
    expect(inserted[0]?.lines[0]?.performer).toEqual({
      kind: 'contractor',
      contractorLineId: CL_A,
    });
    // The performer travels in the event payload with the lines.
    expect(JSON.stringify(events)).toContain(CL_A);
  });

  it('rejects an unknown contractor line', async () => {
    const { push, inserted } = setup();
    const [result] = await push([work('1', { kind: 'contractor', contractorLineId: id(99) })]);
    expect(result).toMatchObject({ outcome: 'rejected', code: 'CONTRACTOR_LINE_NOT_FOUND' });
    expect(inserted).toHaveLength(0);
  });

  it('rejects a contractor line of another work-order line', async () => {
    const { push } = setup();
    const [result] = await push([
      work('1', { kind: 'contractor', contractorLineId: CL_OTHER_ITEM }),
    ]);
    expect(result).toMatchObject({ outcome: 'rejected', code: 'CONTRACTOR_LINE_NOT_FOUND' });
  });

  it('rejects work above the quantity left on the contractor line', async () => {
    const { push, inserted } = setup();
    const [result] = await push([work('40.0001', { kind: 'contractor', contractorLineId: CL_A })]);
    expect(result).toMatchObject({ outcome: 'rejected', code: 'CONTRACTOR_QUANTITY_EXCEEDED' });
    expect(inserted).toHaveLength(0);
  });

  it('lets rejected work free its quantity (the server counts pending and approved only)', async () => {
    // recordedQuantity is what the repository computes without rejected updates: 0 after a rejection.
    const { push } = setup([
      {
        id: CL_A,
        workOrderItemId: ITEM,
        quantity: '50',
        recordedQuantity: '0',
        registeredOn: '2026-10-01',
        scope: null,
      },
    ]);
    const [result] = await push([work('50', { kind: 'contractor', contractorLineId: CL_A })]);
    expect(result?.outcome).toBe('applied');
  });

  it('splits one work-order line between two contractors and the own crew', async () => {
    const { push, inserted } = setup();
    const [result] = await push([
      work('20', { kind: 'contractor', contractorLineId: CL_A }),
      work('30', { kind: 'contractor', contractorLineId: CL_B }),
      work('50', { kind: 'self' }),
    ]);
    expect(result?.outcome).toBe('applied');
    expect(inserted[0]?.lines.map((line) => line.performer?.kind)).toEqual([
      'contractor',
      'contractor',
      'self',
    ]);
  });

  it('sums the parts of one contractor line inside the op', async () => {
    const { push } = setup();
    const lines = [
      work('25', { kind: 'contractor', contractorLineId: CL_A }),
      { ...work('25', { kind: 'contractor', contractorLineId: CL_A }), role: 'work' as const },
    ];
    const [result] = await push(lines);
    expect(result).toMatchObject({ outcome: 'rejected', code: 'CONTRACTOR_QUANTITY_EXCEEDED' });
  });
});

describe('PushSyncUseCase dimensions and planning updates (ADR-056)', () => {
  const ITEM = id(4);
  const DIGGING = id(41);
  const DRAWING = id(60);
  const SITE = id(61);
  const dims = { lengthM: '10', widthM: '0.35', depthM: '0.9' };

  function setup(overrides: Partial<ExecutionTx> = {}) {
    const inserted: NewUpdate[] = [];
    const tx = {
      lockProject: async () => undefined,
      findOperation: async () => null,
      insertOperation: async () => undefined,
      featureExists: async () => true,
      featureInPublishedRevision: async () => ({
        featureType: 'box' as const,
        revisionPublishedAt: new Date(0),
      }),
      featureInScope: async () => true,
      latestPublishedRevision: async () => ({
        id: id(3),
        revNo: 1,
        publishedAt: new Date(0),
        hasTiles: false,
      }),
      featureInRevision: async () => true,
      findItems: async (_project: string, ids: readonly string[]) =>
        [
          { id: ITEM, workType: 'civil' as const, unit: 'م', group: null, scopes: [] },
          {
            id: DIGGING,
            workType: 'civil' as const,
            unit: 'م3',
            group: { main: 'حفر', sub: null },
          },
        ].filter((item) => ids.includes(item.id)),
      lockContractorLines: async () => [],
      wouldOverrun: async () => false,
      gpsDistanceM: async () => 0,
      anyPhotoExists: async () => false,
      planningDrawing: async () => ({ drawingId: DRAWING, siteId: SITE }),
      publishedRevisionOfDrawing: async () => ({ publishedAt: new Date(0), crsEpsg: 32636 }),
      insertUpdate: async (update: NewUpdate) => {
        inserted.push(update);
      },
      appendEvent: async () => undefined,
      ...asBuiltStubs,
      ...overrides,
    } as ExecutionTx;
    const useCase = new PushSyncUseCase(
      { run: (work) => work(tx) },
      new Phase2UnavailableCapabilities(),
      { now: () => new Date() },
      { next: () => id(9) },
    );
    const push = (
      payload: Partial<RecordUpdateOp['payload']>,
      scope: ExecutionScope | null = { kind: 'project' },
    ) =>
      useCase.execute({
        projectId: id(10),
        userId: id(11),
        deviceId: id(12),
        scope,
        ops: [{ ...op, payload: { ...op.payload, ...payload } }],
      });
    return { push, inserted };
  }

  const line = (workOrderItemId: string, quantity: string, dimensions: typeof dims | null) => ({
    workOrderItemId,
    quantity,
    role: 'work' as const,
    performer: { kind: 'self' as const },
    dimensions,
  });
  const planning = { featureId: null, drawingId: DRAWING };

  it('requires the dimensions of a digging m3 line', async () => {
    const { push, inserted } = setup();
    const [result] = await push({ lines: [line(DIGGING, '3.15', null)] });
    expect(result).toMatchObject({ outcome: 'rejected', code: 'DIMENSIONS_REQUIRED' });
    expect(inserted).toHaveLength(0);
  });

  it('refuses dimensions on a line that takes none', async () => {
    const { push, inserted } = setup();
    const [result] = await push({ lines: [line(ITEM, '3.15', dims)] });
    expect(result).toMatchObject({ outcome: 'rejected', code: 'DIMENSIONS_NOT_ALLOWED' });
    expect(inserted).toHaveLength(0);
  });

  it('stores the dimensions of a digging line', async () => {
    const { push, inserted } = setup();
    const [result] = await push({ lines: [line(DIGGING, '3.15', dims)] });
    expect(result?.outcome).toBe('applied');
    expect(inserted[0]?.lines[0]?.dimensions).toEqual(dims);
  });

  it('records a planning update on the drawing, with no element and no GPS flag', async () => {
    const { push, inserted } = setup();
    const [result] = await push({ ...planning, lines: [line(ITEM, '1', null)] });
    expect(result?.outcome).toBe('applied');
    expect(inserted[0]).toMatchObject({ featureId: null, featureType: null, drawingId: DRAWING });
    expect(inserted[0]?.flags).toEqual([]);
  });

  it('keeps the element update free of a drawing id', async () => {
    const { push, inserted } = setup();
    await push({ lines: [line(ITEM, '1', null)] });
    expect(inserted[0]).toMatchObject({ featureId: id(2), drawingId: null });
  });

  it('answers DRAWING_NOT_FOUND for an unknown or unpublished drawing', async () => {
    const { push, inserted } = setup({ planningDrawing: async () => null });
    const [result] = await push({ ...planning, lines: [line(ITEM, '1', null)] });
    expect(result).toMatchObject({ outcome: 'rejected', code: 'DRAWING_NOT_FOUND' });
    expect(inserted).toHaveLength(0);
  });

  it('answers DRAWING_OUT_OF_SCOPE for a drawing of another site or without a site', async () => {
    const { push } = setup();
    const lines = [line(ITEM, '1', null)];
    const other = await push({ ...planning, lines }, { kind: 'sites', siteIds: [id(99)] });
    expect(other[0]).toMatchObject({ outcome: 'rejected', code: 'DRAWING_OUT_OF_SCOPE' });
    const none = await push({ ...planning, lines }, { kind: 'sites', siteIds: [] });
    expect(none[0]).toMatchObject({ outcome: 'rejected', code: 'DRAWING_OUT_OF_SCOPE' });
    const noSite = setup({ planningDrawing: async () => ({ drawingId: DRAWING, siteId: null }) });
    const unlinked = await noSite.push({ ...planning, lines }, { kind: 'sites', siteIds: [SITE] });
    expect(unlinked[0]).toMatchObject({ outcome: 'rejected', code: 'DRAWING_OUT_OF_SCOPE' });
    const ok = await push({ ...planning, lines }, { kind: 'sites', siteIds: [SITE] });
    expect(ok[0]?.outcome).toBe('applied');
  });

  it('answers DRAWING_OUT_OF_SCOPE when no assignment grants execution:write', async () => {
    const { push } = setup();
    const [result] = await push({ ...planning, lines: [line(ITEM, '1', null)] }, null);
    expect(result).toMatchObject({ outcome: 'rejected', code: 'DRAWING_OUT_OF_SCOPE' });
  });

  it('answers REVISION_NOT_PUBLISHED when the revision is not a published one of the drawing', async () => {
    const { push } = setup({ publishedRevisionOfDrawing: async () => null });
    const [result] = await push({ ...planning, lines: [line(ITEM, '1', null)] });
    expect(result).toMatchObject({ outcome: 'rejected', code: 'REVISION_NOT_PUBLISHED' });
  });
});

describe('PushSyncUseCase work date (ADR-057)', () => {
  const ITEM = id(4);
  const CL = id(51);
  // 2026-11-11 00:30 in Cairo is still 2026-11-10 in UTC: "today" must be read in Cairo.
  const NOW = new Date('2026-11-10T22:30:00Z');

  function setup(registeredOn = '2026-11-05', now = NOW) {
    const inserted: NewUpdate[] = [];
    const events: { payload: Record<string, unknown> }[] = [];
    const tx = {
      lockProject: async () => undefined,
      findOperation: async () => null,
      insertOperation: async () => undefined,
      featureExists: async () => true,
      featureInPublishedRevision: async () => ({
        featureType: 'box' as const,
        revisionPublishedAt: new Date(0),
      }),
      featureInScope: async () => true,
      latestPublishedRevision: async () => ({
        id: id(3),
        revNo: 1,
        publishedAt: new Date(0),
        hasTiles: false,
      }),
      featureInRevision: async () => true,
      findItems: async () => [
        { id: ITEM, workType: 'civil' as const, unit: 'م', group: null, scopes: [] },
      ],
      lockContractorLines: async (_project: string, ids: readonly string[]) =>
        ids.includes(CL)
          ? [
              {
                id: CL,
                workOrderItemId: ITEM,
                quantity: '100',
                recordedQuantity: '0',
                registeredOn,
                scope: null,
              },
            ]
          : [],
      wouldOverrun: async () => false,
      gpsDistanceM: async () => 0,
      anyPhotoExists: async () => false,
      planningDrawing: async () => null,
      publishedRevisionOfDrawing: async () => null,
      cabinetTakenByOtherDrawing: async () => false,
      insertUpdate: async (update: NewUpdate) => {
        inserted.push(update);
      },
      appendEvent: async (event: { payload: Record<string, unknown> }) => {
        events.push(event);
      },
      ...asBuiltStubs,
    } as ExecutionTx;
    const useCase = new PushSyncUseCase(
      { run: (work) => work(tx) },
      new Phase2UnavailableCapabilities(),
      { now: () => now },
      { next: () => id(9) },
    );
    const push = (
      workDate: string | null,
      performer: RecordUpdateOp['payload']['lines'][number]['performer'] = { kind: 'self' },
      capturedAt = '2026-11-10T22:00:00Z',
    ) =>
      useCase.execute({
        projectId: id(10),
        userId: id(11),
        deviceId: id(12),
        scope: { kind: 'project' },
        ops: [
          {
            ...op,
            capturedAt,
            payload: {
              ...op.payload,
              workDate,
              lines: [
                { workOrderItemId: ITEM, quantity: '1', role: 'work', performer, dimensions: null },
              ],
            },
          },
        ],
      });
    return { push, inserted, events };
  }

  it('records the earlier day the supervisor picked, with no limit on how far back', async () => {
    const { push, inserted, events } = setup();
    const [result] = await push('2025-01-15');
    expect(result?.outcome).toBe('applied');
    expect(inserted[0]?.workDate).toBe('2025-01-15');
    expect(events[0]?.payload.workDate).toBe('2025-01-15');
  });

  it('accepts today read in Cairo, and refuses tomorrow', async () => {
    const today = setup();
    expect((await today.push('2026-11-11'))[0]?.outcome).toBe('applied');
    const tomorrow = setup();
    const [result] = await tomorrow.push('2026-11-12');
    expect(result).toMatchObject({ outcome: 'rejected', code: 'WORK_DATE_IN_FUTURE' });
    expect(tomorrow.inserted).toHaveLength(0);
  });

  it('accepts the next day from a phone a few minutes fast at midnight (clock tolerance)', async () => {
    // 23:56 on the 11th in Cairo: a phone 4 minutes fast already says the 12th.
    const late = setup('2026-11-05', new Date('2026-11-11T21:56:00Z'));
    expect((await late.push('2026-11-12'))[0]?.outcome).toBe('applied');
    // 23:50: more than the 5-minute tolerance before midnight, so the 12th is still the future.
    const early = setup('2026-11-05', new Date('2026-11-11T21:50:00Z'));
    expect((await early.push('2026-11-12'))[0]).toMatchObject({
      outcome: 'rejected',
      code: 'WORK_DATE_IN_FUTURE',
    });
  });

  it('keeps the Cairo day of capturedAt for an op from a phone built before ADR-057', async () => {
    const { push, inserted } = setup();
    // 22:00 UTC on the 10th = 00:00 on the 11th in Cairo.
    const [result] = await push(null);
    expect(result?.outcome).toBe('applied');
    expect(inserted[0]?.workDate).toBe('2026-11-11');
  });

  it('refuses a future day that comes from capturedAt too; today and the past stay', async () => {
    const { push, inserted } = setup();
    const [result] = await push(null, { kind: 'self' }, '2026-11-13T10:00:00Z');
    expect(result).toMatchObject({ outcome: 'rejected', code: 'WORK_DATE_IN_FUTURE' });
    expect(inserted).toHaveLength(0);
    // Later the same Cairo day: kept (flagged only).
    const ahead = setup();
    const [sameDay] = await ahead.push(null, { kind: 'self' }, '2026-11-11T21:54:00Z');
    expect(sameDay?.outcome).toBe('applied');
    const old = setup();
    expect((await old.push(null, { kind: 'self' }, '1970-01-01T00:00:00Z'))[0]?.outcome).toBe(
      'applied',
    );
  });

  it('refuses a contractor registered after the work date', async () => {
    const { push, inserted } = setup('2026-11-05');
    const [result] = await push('2026-11-04', { kind: 'contractor', contractorLineId: CL });
    expect(result).toMatchObject({
      outcome: 'rejected',
      code: 'CONTRACTOR_NOT_REGISTERED_ON_DATE',
    });
    expect(inserted).toHaveLength(0);
  });

  it('accepts the contractor from his registration day on', async () => {
    const { push } = setup('2026-11-05');
    const [result] = await push('2026-11-05', { kind: 'contractor', contractorLineId: CL });
    expect(result?.outcome).toBe('applied');
  });

  it('accepts the own crew on a day before any contractor registration', async () => {
    const { push } = setup('2026-11-05');
    const [result] = await push('2026-11-01', { kind: 'self' });
    expect(result?.outcome).toBe('applied');
  });
});

describe('PushSyncUseCase shared cabinet (ADR-058)', () => {
  function setup(featureType: 'cabinet' | 'box', takenElsewhere: boolean) {
    const inserted: NewUpdate[] = [];
    const asked: string[] = [];
    const tx = {
      lockProject: async () => undefined,
      findOperation: async () => null,
      insertOperation: async () => undefined,
      featureExists: async () => true,
      featureInPublishedRevision: async () => ({
        featureType,
        revisionPublishedAt: new Date(0),
      }),
      featureInScope: async () => true,
      latestPublishedRevision: async () => ({
        id: id(3),
        revNo: 1,
        publishedAt: new Date(0),
        hasTiles: false,
      }),
      featureInRevision: async () => true,
      findItems: async () => [
        { id: id(4), workType: 'civil' as const, unit: 'م', group: null, scopes: [] },
      ],
      lockContractorLines: async () => [],
      wouldOverrun: async () => false,
      gpsDistanceM: async () => 0,
      anyPhotoExists: async () => false,
      planningDrawing: async () => null,
      publishedRevisionOfDrawing: async () => null,
      cabinetTakenByOtherDrawing: async (_p: string, _r: string, featureId: string) => {
        asked.push(featureId);
        return takenElsewhere;
      },
      insertUpdate: async (update: NewUpdate) => {
        inserted.push(update);
      },
      appendEvent: async () => undefined,
      ...asBuiltStubs,
    } as ExecutionTx;
    const useCase = new PushSyncUseCase(
      { run: (work) => work(tx) },
      new Phase2UnavailableCapabilities(),
      { now: () => new Date() },
      { next: () => id(9) },
    );
    const push = () =>
      useCase.execute({
        projectId: id(10),
        userId: id(11),
        deviceId: id(12),
        scope: { kind: 'project' },
        ops: [op],
      });
    return { push, inserted, asked };
  }

  it('refuses a cabinet whose work is already recorded in another drawing of the site', async () => {
    const { push, inserted } = setup('cabinet', true);
    const [result] = await push();
    expect(result).toMatchObject({
      outcome: 'rejected',
      code: 'CABINET_RECORDED_IN_OTHER_DRAWING',
    });
    expect(inserted).toHaveLength(0);
  });

  it('accepts a cabinet no other drawing has work on', async () => {
    const { push, inserted } = setup('cabinet', false);
    const [result] = await push();
    expect(result?.outcome).toBe('applied');
    expect(inserted).toHaveLength(1);
  });

  it('does not ask for other element types', async () => {
    const { push, asked } = setup('box', true);
    const [result] = await push();
    expect(result?.outcome).toBe('applied');
    expect(asked).toEqual([]);
  });
});

describe('PushSyncUseCase materials (ADR-066)', () => {
  const BLOW = id(60);
  const SPLIT = id(61);
  const mains = { [BLOW]: BLOWING_MAIN_GROUP, [SPLIT]: MATERIAL_KIND_INFO.patch_cord.main ?? '' };

  function setup(store: FakeStore = fakeStore(), stored: StoredOperation[] = []) {
    const inserted: NewUpdate[] = [];
    const events: { payload: Record<string, unknown> }[] = [];
    let rolledBack = false;
    const tx = {
      ...asBuiltStubs,
      materials: store,
      lockProject: async () => undefined,
      findOperation: async () => stored[0] ?? null,
      insertOperation: async (input: StoredOperation) => void stored.push(input),
      featureInPublishedRevision: async () => ({
        featureType: 'cabinet' as const,
        revisionPublishedAt: new Date(0),
      }),
      featureInScope: async () => true,
      latestPublishedRevision: async () => null,
      findItems: async (_p: string, ids: readonly string[]) =>
        ids.map((itemId) => ({
          id: itemId,
          workType: 'civil' as const,
          unit: 'u',
          group: mains[itemId] ? { main: mains[itemId], sub: null } : null,
        })),
      lockContractorLines: async () => [],
      wouldOverrun: async () => false,
      anyPhotoExists: async () => false,
      cabinetTakenByOtherDrawing: async () => false,
      insertUpdate: async (update: NewUpdate) => void inserted.push(update),
      appendEvent: async (event: { payload: Record<string, unknown> }) => void events.push(event),
    } as unknown as ExecutionTx;
    let next = 100;
    const useCase = new PushSyncUseCase(
      {
        run: async (work) => {
          try {
            return await work(tx);
          } catch (error) {
            rolledBack = true;
            throw error;
          }
        },
      },
      new Phase2UnavailableCapabilities(),
      { now: () => new Date() },
      {
        next: () => {
          next += 1;
          return id(next);
        },
      },
    );
    const push = async (lines: RecordUpdateOp['payload']['lines']) =>
      (
        await useCase.execute({
          projectId: id(10),
          userId: id(11),
          deviceId: id(12),
          scope: { kind: 'project' },
          ops: [{ ...op, payload: { ...op.payload, lines } }],
        })
      )[0];
    return { push, inserted, events, store, rolledBack: () => rolledBack };
  }
  const line = (
    workOrderItemId: string,
    quantity: string,
    materials?: [name: string, quantity: string][],
  ) => ({
    workOrderItemId,
    quantity,
    role: 'work' as const,
    performer: { kind: 'self' as const },
    dimensions: null,
    ...(materials
      ? { materials: materials.map(([name, q]) => ({ name, quantity: q, details: NO_DETAILS })) }
      : {}),
  });

  it('stores the materials with the update and their ids in the event', async () => {
    const { push, inserted, events, store } = setup();
    const result = await push([line(id(4), '1'), line(BLOW, '5', [[NAMES.abf, '5']])]);
    expect(result).toMatchObject({ outcome: 'applied' });
    expect(inserted).toHaveLength(1);
    const updateId = inserted[0]?.id;
    expect(store.saves).toMatchObject([
      { updateId, saveNo: 1, userId: id(11), added: [{ id: id(101), lineNo: 2, quantity: '5' }] },
    ]);
    expect(events[0]?.payload.lines).toMatchObject([
      { workOrderItemId: id(4) },
      { materials: [{ id: id(101), name: NAMES.abf, quantity: '5' }] },
    ]);
  });

  it('touches no materials on an op without them (an older phone)', async () => {
    for (const lines of [[line(BLOW, '5')], [line(BLOW, '5', [])]]) {
      const { push, store, events } = setup();
      expect(await push(lines)).toMatchObject({ outcome: 'applied' });
      expect([store.calls, store.saves]).toEqual([[], []]);
      expect(events[0]?.payload.lines).toEqual(lines);
    }
  });

  it('answers the problem, its details and the line; nothing is written', async () => {
    const { push, inserted, store, rolledBack } = setup();
    expect(await push([line(id(4), '1'), line(BLOW, '5', [[NAMES.abf, '4.5']])])).toEqual({
      clientOpId: op.clientOpId,
      outcome: 'rejected',
      code: 'CABLE_MISMATCH',
      details: { materials: '4.5', works: '5', line: '1' },
    });
    expect([inserted, store.saves]).toEqual([[], []]);
    expect(rolledBack()).toBe(true);
  });

  it('rolls everything back when the patch cords are below the minimum', async () => {
    const store = fakeStore({ totals: { splitters: '3', boxes: 1, recorded: '2' } });
    const { push, events, rolledBack } = setup(store);
    expect(await push([line(SPLIT, '1', [[NAMES.cord, '2']])])).toMatchObject({
      outcome: 'rejected',
      code: 'PATCH_CORDS_BELOW_MIN',
      details: { minimum: '4', recorded: '2', line: '0' },
    });
    expect(rolledBack()).toBe(true);
    expect(events).toEqual([]);
  });

  it('answers a resend as a duplicate, and other materials under the same id as a reused id', async () => {
    const stored: StoredOperation[] = [];
    const { push, store } = setup(fakeStore(), stored);
    const lines = [line(BLOW, '5', [[NAMES.abf, '5']])];
    expect(await push(lines)).toMatchObject({ outcome: 'applied' });
    expect(await push(lines)).toMatchObject({ outcome: 'duplicate' });
    expect(await push([line(BLOW, '5', [[NAMES.abf, '5.0']])])).toMatchObject({
      outcome: 'rejected',
      code: 'OP_ID_REUSED',
    });
    expect(store.saves).toHaveLength(1);
  });
});

describe('PushSyncUseCase box material (ADR-084)', () => {
  // Part names of the owner's trial contractor sheets (line 2-12-4-2, work order «تجربه أ»).
  const SPLIT_BOX = id(70);
  const WHOLE_BOX = id(71);
  const CL_INSTALL = id(72);
  const CL_SPLICE = id(73);
  const parts = ['تركيب البوكس', 'تركيب الخوصة', 'لحام البوكس'];

  function setup(featureType: 'box' | 'cabinet' = 'box') {
    const inserted: NewUpdate[] = [];
    const store = fakeStore({ context: { featureType } });
    const contractor = (lineId: string, scope: string): ContractorLineFacts => ({
      id: lineId,
      workOrderItemId: SPLIT_BOX,
      quantity: '10',
      recordedQuantity: '0',
      registeredOn: '2026-10-01',
      scope,
    });
    const contractors = [
      contractor(CL_INSTALL, 'تركيب البوكس'),
      contractor(CL_SPLICE, 'لحام البوكس'),
    ];
    const tx = {
      ...asBuiltStubs,
      materials: store,
      lockProject: async () => undefined,
      findOperation: async () => null,
      insertOperation: async () => undefined,
      featureInPublishedRevision: async () => ({ featureType, revisionPublishedAt: new Date(0) }),
      featureInScope: async () => true,
      latestPublishedRevision: async () => null,
      findItems: async (_p: string, ids: readonly string[]) =>
        ids.map((itemId) => ({
          id: itemId,
          workType: 'civil' as const,
          unit: 'عدد',
          group: { main: BOX_MAIN_GROUP, sub: null },
          scopes:
            itemId === SPLIT_BOX
              ? parts.map((scope) => ({ scope, scopeKey: scopeKeyOf(scope) ?? '' }))
              : [],
        })),
      lockContractorLines: async (_p: string, ids: readonly string[]) =>
        contractors.filter((entry) => ids.includes(entry.id)),
      wouldOverrun: async () => false,
      anyPhotoExists: async () => false,
      cabinetTakenByOtherDrawing: async () => false,
      insertUpdate: async (update: NewUpdate) => void inserted.push(update),
      appendEvent: async () => undefined,
    } as unknown as ExecutionTx;
    let next = 200;
    const useCase = new PushSyncUseCase(
      { run: (work) => work(tx) },
      new Phase2UnavailableCapabilities(),
      { now: () => new Date() },
      {
        next: () => {
          next += 1;
          return id(next);
        },
      },
    );
    const push = async (lines: RecordUpdateOp['payload']['lines']) =>
      (
        await useCase.execute({
          projectId: id(10),
          userId: id(11),
          deviceId: id(12),
          scope: { kind: 'project' },
          ops: [{ ...op, payload: { ...op.payload, lines } }],
        })
      )[0];
    return { push, inserted, store };
  }

  const boxDetails = { ...NO_DETAILS, bundleNo: 1, tubeColour: 'أزرق' };
  const boxMaterial = { name: NAMES.box, quantity: '1', details: boxDetails };
  const riser = { name: NAMES.riser, quantity: '1', details: NO_DETAILS };
  const line = (
    workOrderItemId: string,
    performer: RecordUpdateOp['payload']['lines'][number]['performer'],
    materials?: { name: string; quantity: string; details: typeof NO_DETAILS }[],
  ) => ({
    workOrderItemId,
    quantity: '1',
    role: 'work' as const,
    performer,
    dimensions: null,
    ...(materials ? { materials } : {}),
  });
  const refused = { outcome: 'rejected', code: 'BOX_MATERIAL_REQUIRED' };

  it('refuses a box line given whole without its box material, with no material at all', async () => {
    const { push, inserted, store } = setup();
    expect(await push([line(WHOLE_BOX, { kind: 'self' })])).toMatchObject({
      ...refused,
      details: { line: '0' },
    });
    expect(await push([line(WHOLE_BOX, { kind: 'self' }, [riser])])).toMatchObject(refused);
    expect([inserted, store.saves]).toEqual([[], []]);
  });

  it('records it with its box material', async () => {
    const { push, store } = setup();
    expect(await push([line(WHOLE_BOX, { kind: 'self' }, [riser, boxMaterial])])).toMatchObject({
      outcome: 'applied',
    });
    expect(store.saves[0]?.added.map((material) => material.kind)).toEqual(['box_riser', 'box']);
  });

  it('asks it of the part «تركيب البوكس» only, whoever did it', async () => {
    const { push } = setup();
    const install = { kind: 'contractor' as const, contractorLineId: CL_INSTALL };
    const splice = { kind: 'contractor' as const, contractorLineId: CL_SPLICE };
    expect(await push([line(SPLIT_BOX, install)])).toMatchObject(refused);
    expect(await push([line(SPLIT_BOX, { kind: 'self', scope: 'تركيب  البوكس' })])).toMatchObject(
      refused,
    );
    expect(await push([line(SPLIT_BOX, splice)])).toMatchObject({ outcome: 'applied' });
    expect(await push([line(SPLIT_BOX, { kind: 'self', scope: 'تركيب الخوصة' })])).toMatchObject({
      outcome: 'applied',
    });
  });

  it('takes the install and its splice in one update when the install carries the box', async () => {
    const { push } = setup();
    expect(
      await push([
        line(SPLIT_BOX, { kind: 'contractor', contractorLineId: CL_INSTALL }, [boxMaterial]),
        line(SPLIT_BOX, { kind: 'contractor', contractorLineId: CL_SPLICE }),
      ]),
    ).toMatchObject({ outcome: 'applied' });
  });

  it('asks nothing of a BOX line on another element', async () => {
    const { push, store } = setup('cabinet');
    expect(await push([line(WHOLE_BOX, { kind: 'self' })])).toMatchObject({ outcome: 'applied' });
    expect(store.calls).toEqual([]);
  });
});

describe('PushSyncUseCase ODF ports (ADR-085)', () => {
  // Part names of the owner's trial contractor sheets (line 2-12-4-2, work order «تجربه أ»).
  const SPLIT_BOX = id(80);
  const WHOLE_BOX = id(81);
  const BLOW = id(82);
  const CL_INSTALL = id(83);
  const CL_SPLICE = id(84);
  const parts = ['تركيب البوكس', 'تركيب الخوصة', 'لحام البوكس'];
  const boxMaterial = {
    name: NAMES.box,
    quantity: '1',
    details: { ...NO_DETAILS, bundleNo: 1, tubeColour: 'أزرق' },
  };

  function setup(
    ports: {
      boxName: string;
      ranges: { odf: number; cassette: number; from: number; to: number }[];
    }[] = [],
    featureType: 'box' | 'cabinet' = 'box',
  ) {
    const inserted: NewUpdate[] = [];
    const events: { payload: Record<string, unknown> }[] = [];
    const store = fakeStore({ context: { featureType }, ports });
    const contractor = (lineId: string, scope: string): ContractorLineFacts => ({
      id: lineId,
      workOrderItemId: SPLIT_BOX,
      quantity: '10',
      recordedQuantity: '0',
      registeredOn: '2026-10-01',
      scope,
    });
    const contractors = [
      contractor(CL_INSTALL, 'تركيب البوكس'),
      contractor(CL_SPLICE, 'لحام البوكس'),
    ];
    const tx = {
      ...asBuiltStubs,
      materials: store,
      lockProject: async () => undefined,
      findOperation: async () => null,
      insertOperation: async () => undefined,
      featureInPublishedRevision: async () => ({ featureType, revisionPublishedAt: new Date(0) }),
      featureInScope: async () => true,
      latestPublishedRevision: async () => null,
      findItems: async (_p: string, ids: readonly string[]) =>
        ids.map((itemId) => ({
          id: itemId,
          workType: 'civil' as const,
          unit: 'عدد',
          group: { main: itemId === BLOW ? BLOWING_MAIN_GROUP : BOX_MAIN_GROUP, sub: null },
          scopes:
            itemId === SPLIT_BOX
              ? parts.map((scope) => ({ scope, scopeKey: scopeKeyOf(scope) ?? '' }))
              : [],
        })),
      lockContractorLines: async (_p: string, ids: readonly string[]) =>
        contractors.filter((entry) => ids.includes(entry.id)),
      wouldOverrun: async () => false,
      anyPhotoExists: async () => false,
      cabinetTakenByOtherDrawing: async () => false,
      insertUpdate: async (update: NewUpdate) => void inserted.push(update),
      appendEvent: async (event: { payload: Record<string, unknown> }) => void events.push(event),
    } as unknown as ExecutionTx;
    let next = 300;
    const useCase = new PushSyncUseCase(
      { run: (work) => work(tx) },
      new Phase2UnavailableCapabilities(),
      { now: () => new Date() },
      {
        next: () => {
          next += 1;
          return id(next);
        },
      },
    );
    const push = async (lines: RecordUpdateOp['payload']['lines']) =>
      (
        await useCase.execute({
          projectId: id(10),
          userId: id(11),
          deviceId: id(12),
          scope: { kind: 'project' },
          ops: [{ ...op, payload: { ...op.payload, lines } }],
        })
      )[0];
    return { push, inserted, events, store };
  }

  const C1 = [{ odf: 2, cassette: 1, from: 1, to: 8 }];
  const line = (
    workOrderItemId: string,
    performer: RecordUpdateOp['payload']['lines'][number]['performer'],
    odfPorts?: typeof C1,
  ) => ({
    workOrderItemId,
    quantity: '1',
    role: 'work' as const,
    performer,
    dimensions: null,
    materials: workOrderItemId === BLOW ? [] : [boxMaterial],
    ...(odfPorts ? { odfPorts } : {}),
  });
  const splice = { kind: 'contractor' as const, contractorLineId: CL_SPLICE };
  const install = { kind: 'contractor' as const, contractorLineId: CL_INSTALL };

  it('stores the ports of a box line given whole, and puts them in the event', async () => {
    const { push, inserted, events, store } = setup();
    expect(await push([line(WHOLE_BOX, { kind: 'self' }, C1)])).toMatchObject({
      outcome: 'applied',
    });
    expect(inserted[0]?.lines[0]?.odfPorts).toEqual(C1);
    expect(events[0]?.payload.lines).toMatchObject([{ odfPorts: C1 }]);
    expect(store.calls).toContain('portsInCabinet');
  });

  it('takes them on the part «لحام البوكس», refuses them on another part or line', async () => {
    const { push } = setup();
    expect(await push([line(SPLIT_BOX, splice, C1)])).toMatchObject({ outcome: 'applied' });
    expect(await push([line(SPLIT_BOX, { kind: 'self', scope: 'لحام البوكس' }, C1)])).toMatchObject(
      {
        outcome: 'applied',
      },
    );
    const refused = { outcome: 'rejected', code: 'ODF_PORTS_NOT_ALLOWED' };
    expect(await push([line(SPLIT_BOX, install, C1)])).toMatchObject({
      ...refused,
      details: { line: '0' },
    });
    expect(
      await push([line(SPLIT_BOX, { kind: 'self', scope: 'تركيب الخوصة' }, C1)]),
    ).toMatchObject(refused);
    expect(
      await push([line(WHOLE_BOX, { kind: 'self' }), line(BLOW, { kind: 'self' }, C1)]),
    ).toMatchObject({ ...refused, details: { line: '1' } });
  });

  it('refuses them on another element', async () => {
    const { push } = setup([], 'cabinet');
    expect(await push([line(WHOLE_BOX, { kind: 'self' }, C1)])).toMatchObject({
      outcome: 'rejected',
      code: 'ODF_PORTS_NOT_ALLOWED',
    });
  });

  it('refuses a port another box of the cabinet holds, naming the box', async () => {
    const { push, inserted } = setup([
      { boxName: 'Box 2', ranges: [{ odf: 2, cassette: 1, from: 5, to: 12 }] },
    ]);
    expect(await push([line(WHOLE_BOX, { kind: 'self' }, C1)])).toEqual({
      clientOpId: op.clientOpId,
      outcome: 'rejected',
      code: 'ODF_PORTS_TAKEN',
      details: { line: '0', box: 'Box 2', odf: '2', cassette: '1', port: '5' },
    });
    expect(inserted).toEqual([]);
    expect(
      await push([line(WHOLE_BOX, { kind: 'self' }, [{ odf: 2, cassette: 1, from: 1, to: 4 }])]),
    ).toMatchObject({ outcome: 'applied' });
  });

  it('reads nothing when no line carries ports', async () => {
    const { push, store } = setup();
    expect(await push([line(WHOLE_BOX, { kind: 'self' })])).toMatchObject({ outcome: 'applied' });
    expect(store.calls).not.toContain('portsInCabinet');
  });
});

describe('ownCrewParts (ADR-083)', () => {
  const split = {
    id: 'split',
    workType: 'installation' as const,
    unit: 'عدد',
    group: null,
    scopes: [
      { scope: 'تركيب', scopeKey: 'تركيب' },
      { scope: 'لحام', scopeKey: 'لحام' },
    ],
  };
  const whole = { ...split, id: 'whole', scopes: [] };
  const work = (workOrderItemId: string, performer: unknown) =>
    ({
      workOrderItemId,
      quantity: '1',
      role: 'work',
      performer,
    }) as RecordUpdateOp['payload']['lines'][number];
  const codeOf = (run: () => unknown): string | null => {
    try {
      run();
      return null;
    } catch (error) {
      return (error as { code?: string }).code ?? 'thrown';
    }
  };

  it('writes the part as the contractors wrote it', () => {
    expect(ownCrewParts([split], [work('split', { kind: 'self', scope: ' لحام ' })])).toEqual([
      work('split', { kind: 'self', scope: 'لحام' }),
    ]);
  });

  it('leaves contractor lines and the own crew on a line not split as they are', () => {
    const lines = [
      work('split', { kind: 'contractor', contractorLineId: 'cl-1' }),
      work('whole', { kind: 'self' }),
    ];
    expect(ownCrewParts([split, whole], lines)).toEqual(lines);
  });

  it('refuses the own crew without a part, with a part not on the line, or on a line not split', () => {
    expect(codeOf(() => ownCrewParts([split], [work('split', { kind: 'self' })]))).toBe(
      'OWN_CREW_PART_REQUIRED',
    );
    expect(
      codeOf(() => ownCrewParts([split], [work('split', { kind: 'self', scope: 'دهان' })])),
    ).toBe('OWN_CREW_PART_NOT_FOUND');
    expect(
      codeOf(() => ownCrewParts([whole], [work('whole', { kind: 'self', scope: 'تركيب' })])),
    ).toBe('OWN_CREW_PART_NOT_FOUND');
  });
});
