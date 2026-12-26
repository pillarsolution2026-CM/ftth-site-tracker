import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  type LineReviewState,
  type ReviewLinesRequest,
} from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../../common/app-error.js';
import {
  fakeStore,
  lineMaterial,
  NAMES,
  NO_DETAILS,
} from '../../materials/testing/fake-line-materials.js';
import { CorrectReturnedLineUseCase, ReviewLinesUseCase } from './line-review.use-cases.js';
import type { LineFacts, LineReviewTx, LineReviewUnitOfWork } from './line-review.ports.js';

const PROJECT = '6f1a2b3c-0000-4000-8000-000000000001';
const UPDATE = '6f1a2b3c-0000-4000-8000-000000000002';
const REVIEWER = '6f1a2b3c-0000-4000-8000-000000000003';
const SUPERVISOR = '6f1a2b3c-0000-4000-8000-000000000004';
const clock = { now: () => new Date('2026-11-28T10:00:00Z') };

function facts(over: Partial<LineFacts> = {}): LineFacts {
  return {
    updateId: UPDATE,
    lineNo: 1,
    role: 'work',
    status: 'pending',
    decisionCount: 0,
    correctionCount: 0,
    quantity: '2',
    workOrderItemId: 'item',
    recordedBy: SUPERVISOR,
    dimensions: null,
    contractorLineId: null,
    update: { status: 'pending', featureType: 'box', featureId: 'f', designRevisionId: 'r' },
    ...over,
  };
}

/** A tx over in-memory lines that records what was written. */
function fake(
  lines: LineFacts[],
  opts: {
    above?: string;
    contractorOver?: boolean;
    exceededLines?: string[];
    cabinetTaken?: boolean;
    materials?: Parameters<typeof fakeStore>[0];
    notStanding?: Record<string, 'waiting' | 'gone'>;
  } = {},
) {
  const store = fakeStore(opts.materials);
  const written: string[] = [];
  const checks: string[] = [];
  const tx: LineReviewTx = {
    materials: store,
    lockProject: async () => undefined,
    lockLines: async () => lines,
    linesInCertificate: async () => new Set(),
    acceptanceOf: async () => [
      {
        workOrderItemId: 'item',
        code: 'C-01',
        workOrderQuantity: '10',
        acceptedNow: opts.above ?? '0',
      },
    ],
    contractorWouldExceed: async () => opts.contractorOver === true,
    contractorLinesExceeded: async (_p, ids) => {
      checks.push(`contractors:${ids.join(',')}:after ${written.length}`);
      return new Set(opts.exceededLines ?? []);
    },
    elementsNotStanding: async () => new Map(Object.entries(opts.notStanding ?? {})),
    cabinetTakenByOtherDrawing: async (_p, revisionId, featureId) => {
      checks.push(`cabinet:${revisionId}:${featureId}`);
      return opts.cabinetTaken === true;
    },
    insertDecision: async (input) => void written.push(`decision:${input.input.decision}`),
    insertCorrection: async (input) =>
      void written.push(
        `correction:${input.quantityAfter}${input.odfPorts === null ? '' : `:${JSON.stringify(input.odfPorts)}`}${input.part === null ? '' : ` at ${JSON.stringify(input.part)}`}`,
      ),
    refreshUpdateStatus: async () => void written.push('refresh'),
    readStates: async (_p, refs) => refs.map((ref) => ({ ...ref }) as unknown as LineReviewState),
    appendEvent: async (event) => void written.push(`event:${event.type}`),
  };
  const uow: LineReviewUnitOfWork = { run: (work) => work(tx) };
  return { uow, written, store, checks };
}

const request = (over: Record<string, unknown> = {}): ReviewLinesRequest => ({
  decisions: [
    {
      updateId: UPDATE,
      lineNo: 1,
      decision: 'approve',
      reason: null,
      expectedDecisionCount: 0,
      expectedCorrectionCount: 0,
      ...over,
    },
  ],
  confirmAboveWorkOrder: false,
});

const reasonOf = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) {
      return (error.details as { reason?: string } | undefined)?.reason ?? error.code;
    }
    throw error;
  }
  return 'ok';
};

describe('ReviewLinesUseCase', () => {
  const run = (f: ReturnType<typeof fake>, req: ReviewLinesRequest) =>
    new ReviewLinesUseCase(f.uow, clock).execute({
      projectId: PROJECT,
      reviewerId: REVIEWER,
      scope: { kind: 'project' },
      request: req,
    });

  it('writes the decision, its event and the update status', async () => {
    const f = fake([facts()]);
    await run(f, request());
    expect(f.written).toEqual([
      'decision:approve',
      'event:execution_update_line.decided',
      'refresh',
    ]);
  });

  it('answers NOT_FOUND for a line outside the reach, writing nothing', async () => {
    const f = fake([]);
    expect(await reasonOf(run(f, request()))).toBe('NOT_FOUND');
    expect(f.written).toEqual([]);
  });

  it('warns above the work order unless confirmed', async () => {
    const f = fake([facts({ quantity: '4' })], { above: '8' });
    expect(await reasonOf(run(f, request()))).toBe('ABOVE_WORK_ORDER');
    expect(f.written).toEqual([]);
    const ok = fake([facts({ quantity: '4' })], { above: '8' });
    await run(ok, { ...request(), confirmAboveWorkOrder: true });
    expect(ok.written[0]).toBe('decision:approve');
  });

  it('refuses approving a line whose cable does not fit it; other decisions are free', async () => {
    const materials = {
      current: [lineMaterial('m', { updateId: UPDATE, quantity: '3' })],
      mains: { item: BLOWING_MAIN_GROUP },
    };
    const f = fake([facts()], { materials });
    const error = await run(f, request()).catch((e: unknown) => e);
    expect((error as AppError).details).toEqual({
      reason: 'CABLE_MISMATCH',
      materials: '3',
      works: '2',
      updateId: UPDATE,
      lineNo: 1,
    });
    expect(f.written).toEqual([]);
    const back = fake([facts()], { materials });
    await run(back, request({ decision: 'return', reason: 'r' }));
    expect(back.written[0]).toBe('decision:return');
  });

  const rejected = (over: Partial<LineFacts> = {}) =>
    facts({ status: 'rejected', decisionCount: 1, ...over });
  const again = (decision: 'approve' | 'return') =>
    request({ decision, reason: 'again', expectedDecisionCount: 1 });

  it('checks the contractor of a rejected line that counts again, with every decision written', async () => {
    for (const decision of ['approve', 'return'] as const) {
      const f = fake([rejected({ contractorLineId: 'cl' })]);
      await run(f, again(decision));
      expect(f.checks).toEqual(['contractors:cl:after 3']);
      const over = fake([rejected({ contractorLineId: 'cl' })], { exceededLines: ['cl'] });
      expect(await reasonOf(run(over, again(decision)))).toBe('CONTRACTOR_QUANTITY_EXCEEDED');
    }
    // Own crew has no cap, and a line that counted already is not checked.
    const own = fake([rejected()], { exceededLines: ['cl'] });
    await run(own, again('approve'));
    const pending = fake([facts({ contractorLineId: 'cl' })], { exceededLines: ['cl'] });
    await run(pending, request());
    expect([own.checks, pending.checks]).toEqual([[], []]);
  });

  it('checks a rejected record of a cabinet that counts again against its other drawing', async () => {
    const update = {
      status: 'rejected',
      featureType: 'cabinet',
      featureId: 'cab',
      designRevisionId: 'rev',
    } as const;
    const ok = fake([rejected({ update })]);
    await run(ok, again('approve'));
    expect(ok.checks).toEqual(['cabinet:rev:cab']);
    const taken = fake([rejected({ update })], { cabinetTaken: true });
    expect(await reasonOf(run(taken, again('return')))).toBe('CABINET_RECORDED_IN_OTHER_DRAWING');
    // The update counts already (another line of it does), or is not on a cabinet.
    const counting = fake([rejected({ update: { ...update, status: 'approved' } })]);
    await run(counting, again('approve'));
    const box = fake([rejected({ update: { ...update, featureType: 'box' } })]);
    await run(box, again('approve'));
    expect([counting.checks, box.checks]).toEqual([[], []]);
  });

  it('counts work of a new element only once the element is accepted (ADR-097)', async () => {
    const waiting = { notStanding: { f: 'waiting' as const } };
    expect(await reasonOf(run(fake([facts()], waiting), request()))).toBe('ELEMENT_NOT_ACCEPTED');
    const back = fake([facts()], waiting);
    await run(back, request({ decision: 'return', reason: 'r' }));
    expect(back.written[0]).toBe('decision:return');
    // Rejected or cancelled: nothing of it comes back, and rejecting stays open.
    const gone = { notStanding: { f: 'gone' as const } };
    expect(await reasonOf(run(fake([rejected()], gone), again('return')))).toBe(
      'ELEMENT_NOT_ACCEPTED',
    );
    const out = fake([facts()], gone);
    await run(out, request({ decision: 'reject', reason: 'r' }));
    expect(out.written[0]).toBe('decision:reject');
  });

  it('refuses one line sent twice in two cases', async () => {
    const f = fake([facts()]);
    const req = request();
    const other = req.decisions.map((d) => ({ ...d, updateId: UPDATE.toUpperCase() }));
    const twice = { ...req, decisions: [...req.decisions, ...other] };
    expect(await reasonOf(run(f, twice))).toBe('DUPLICATE_LINE');
    expect(f.written).toEqual([]);
  });

  it('refuses the whole request when any line is refused', async () => {
    const f = fake([facts(), facts({ lineNo: 2, status: 'approved', decisionCount: 1 })]);
    const req: ReviewLinesRequest = {
      confirmAboveWorkOrder: false,
      decisions: [
        ...request().decisions,
        {
          updateId: UPDATE,
          lineNo: 2,
          decision: 'approve',
          reason: null,
          expectedDecisionCount: 1,
          expectedCorrectionCount: 0,
        },
      ],
    };
    expect(await reasonOf(run(f, req))).toBe('SAME_DECISION');
    expect(f.written).toEqual([]);
  });
});

describe('CorrectReturnedLineUseCase', () => {
  const run = (
    f: ReturnType<typeof fake>,
    over: { userId?: string; body?: Record<string, unknown> } = {},
  ) =>
    new CorrectReturnedLineUseCase(f.uow, clock, { next: () => 'new' }).execute({
      projectId: PROJECT,
      userId: over.userId ?? SUPERVISOR,
      scope: { kind: 'sites', siteIds: ['s'] },
      updateId: UPDATE,
      lineNo: 1,
      request: {
        quantity: '3',
        dimensions: null,
        note: null,
        materials: null,
        odfPorts: null,
        part: null,
        expectedDecisionCount: 1,
        ...over.body,
      },
    });
  const returned = () => facts({ status: 'returned', decisionCount: 1 });

  it('writes the correction, its event and the update status', async () => {
    const g = fake([returned()]);
    await run(g);
    expect(g.written).toEqual(['correction:3', 'event:execution_update_line.corrected', 'refresh']);
  });

  it('moves the part of a route line, and of nothing else (ADR-097)', async () => {
    const part = { kind: 'point', at: [1, 2] };
    expect(await reasonOf(run(fake([returned()]), { body: { part } }))).toBe('PART_INVALID');
    const route = { ...returned().update, featureType: 'route' };
    const material = fake([{ ...returned(), role: 'material', update: route }]);
    expect(await reasonOf(run(material, { body: { part } }))).toBe('PART_INVALID');
    const f = fake([{ ...returned(), update: route }]);
    await run(f, { body: { part } });
    expect(f.written[0]).toBe('correction:3 at {"kind":"point","at":[1,2]}');
  });

  it('writes the line and its materials together, each with its event', async () => {
    const materials = {
      current: [lineMaterial('m', { updateId: UPDATE })],
      context: { main: BLOWING_MAIN_GROUP, featureType: 'route' },
    };
    const f = fake([returned()], { materials });
    expect(await reasonOf(run(f))).toBe('CABLE_MISMATCH');
    const sent = (id: string, quantity: string) => [
      { id, name: NAMES.abf, quantity, details: NO_DETAILS },
    ];
    expect(await reasonOf(run(f, { body: { materials: sent('z', '3') } }))).toBe(
      'MATERIAL_NOT_FOUND',
    );
    expect([f.written, f.store.saves]).toEqual([[], []]);
    await run(f, { body: { materials: sent('m', '3') } });
    expect(f.written).toEqual([
      'correction:3',
      'event:execution_update_line.corrected',
      'event:update_materials.saved',
      'refresh',
    ]);
    expect(f.store.saves).toMatchObject([{ saveNo: 4, versions: [{ quantity: '3' }] }]);
  });

  it('refuses a correction that leaves the cabinet below its patch cords', async () => {
    const f = fake([returned()], {
      materials: {
        current: [lineMaterial('c', { updateId: UPDATE, kind: 'patch_cord' })],
        totals: { splitters: '9', boxes: 0, recorded: '8' },
      },
    });
    const error = await run(f, {
      body: { materials: [{ id: 'c', name: NAMES.cord, quantity: '8', details: NO_DETAILS }] },
    }).catch((e: unknown) => e);
    expect((error as AppError).details).toEqual({
      reason: 'PATCH_CORDS_BELOW_MIN',
      minimum: '9',
      recorded: '8',
    });
  });

  it('stores the box ports of a correction and refuses a port another box holds (ADR-085)', async () => {
    const materials = {
      context: { featureType: 'box', main: BOX_MAIN_GROUP, scope: 'لحام البوكس' },
      ports: [{ boxName: 'Box 2', ranges: [{ odf: 2, cassette: 1, from: 5, to: 12 }] }],
    };
    const taken = fake([returned()], { materials });
    const error = await run(taken, {
      body: { odfPorts: [{ odf: 2, cassette: 1, from: 1, to: 8 }] },
    }).catch((e: unknown) => e);
    expect((error as AppError).details).toEqual({
      reason: 'ODF_PORTS_TAKEN',
      box: 'Box 2',
      odf: '2',
      cassette: '1',
      port: '5',
    });
    expect(taken.written).toEqual([]);
    const free = fake([returned()], { materials });
    await run(free, { body: { odfPorts: [{ odf: 2, cassette: 1, from: 1, to: 4 }] } });
    expect(free.written[0]).toBe('correction:3:[{"odf":2,"cassette":1,"from":1,"to":4}]');
    const removed = fake([returned()], { materials });
    await run(removed, { body: { odfPorts: [] } });
    expect(removed.written[0]).toBe('correction:3:[]');
  });

  it('refuses box ports on a line that does not record them (ADR-085)', async () => {
    const route = fake([returned()], {
      materials: { context: { featureType: 'route', main: BLOWING_MAIN_GROUP } },
    });
    expect(
      await reasonOf(run(route, { body: { odfPorts: [{ odf: 2, cassette: 1, from: 1, to: 4 }] } })),
    ).toBe('ODF_PORTS_NOT_ALLOWED');
  });

  it('refuses the other supervisor, a line not returned and a stale return', async () => {
    expect(await reasonOf(run(fake([returned()]), { userId: REVIEWER }))).toBe('NOT_OWN_LINE');
    expect(await reasonOf(run(fake([facts()])))).toBe('LINE_NOT_RETURNED');
    expect(await reasonOf(run(fake([returned()]), { body: { expectedDecisionCount: 2 } }))).toBe(
      'DECISION_CHANGED',
    );
  });

  it('answers NOT_FOUND outside his sites', async () => {
    expect(await reasonOf(run(fake([])))).toBe('NOT_FOUND');
  });

  it('keeps quantity = L x W x D on a dimensioned line', async () => {
    const dimensioned = facts({
      status: 'returned',
      decisionCount: 1,
      dimensions: { lengthM: '10', widthM: '0.35', depthM: '0.9' },
    });
    const dims = { lengthM: '10', widthM: '0.35', depthM: '0.8' };
    expect(
      await reasonOf(run(fake([dimensioned]), { body: { quantity: '3', dimensions: dims } })),
    ).toBe('QUANTITY_NOT_VOLUME');
    expect(await reasonOf(run(fake([dimensioned]), { body: { quantity: '2.8' } }))).toBe(
      'DIMENSIONS_REQUIRED',
    );
    expect(await reasonOf(run(fake([returned()]), { body: { dimensions: dims } }))).toBe(
      'DIMENSIONS_NOT_ALLOWED',
    );
  });

  it('holds the contractor cap for the corrected quantity', async () => {
    expect(await reasonOf(run(fake([returned()], { contractorOver: true })))).toBe(
      'CONTRACTOR_QUANTITY_EXCEEDED',
    );
  });
});
