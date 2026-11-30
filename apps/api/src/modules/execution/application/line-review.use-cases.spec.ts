import { BLOWING_MAIN_GROUP, type LineReviewState, type ReviewLinesRequest } from '@ftth/shared';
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
    status: 'pending',
    decisionCount: 0,
    correctionCount: 0,
    quantity: '2',
    workOrderItemId: 'item',
    recordedBy: SUPERVISOR,
    dimensions: null,
    contractorLineId: null,
    ...over,
  };
}

/** A tx over in-memory lines that records what was written. */
function fake(
  lines: LineFacts[],
  opts: {
    above?: string;
    contractorOver?: boolean;
    materials?: Parameters<typeof fakeStore>[0];
  } = {},
) {
  const store = fakeStore(opts.materials);
  const written: string[] = [];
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
    insertDecision: async (input) => void written.push(`decision:${input.input.decision}`),
    insertCorrection: async (input) => void written.push(`correction:${input.quantityAfter}`),
    refreshUpdateStatus: async () => void written.push('refresh'),
    readStates: async (_p, refs) => refs.map((ref) => ({ ...ref }) as unknown as LineReviewState),
    appendEvent: async (event) => void written.push(`event:${event.type}`),
  };
  const uow: LineReviewUnitOfWork = { run: (work) => work(tx) };
  return { uow, written, store };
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
