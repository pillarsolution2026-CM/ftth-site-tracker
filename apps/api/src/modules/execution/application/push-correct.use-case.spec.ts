import type { CorrectLineOp, LineReviewState } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../../common/app-error.js';
import { fakeStore, lineMaterial } from '../../materials/testing/fake-line-materials.js';
import type { LineFacts, LineReviewTx } from './line-review.ports.js';
import { Phase2UnavailableCapabilities } from './phase2-capabilities.js';
import type { ExecutionScope, ExecutionTx, StoredOperation } from './ports.js';
import { PushSyncUseCase } from './push-sync.use-case.js';

const PROJECT = '6f1a2b3c-0000-4000-8000-000000000001';
const UPDATE = '6f1a2b3c-0000-4000-8000-0000000000a2';
const SUPERVISOR = '6f1a2b3c-0000-4000-8000-000000000004';
const OTHER = '6f1a2b3c-0000-4000-8000-000000000005';
const DEVICE = '6f1a2b3c-0000-4000-8000-000000000006';
const OP_ID = '6f1a2b3c-0000-4000-8000-000000000007';
const clock = { now: () => new Date('2026-12-01T10:00:00Z') };

function facts(over: Partial<LineFacts> = {}): LineFacts {
  return {
    updateId: UPDATE,
    lineNo: 2,
    role: 'work',
    status: 'returned',
    decisionCount: 1,
    correctionCount: 0,
    quantity: '12',
    workOrderItemId: 'item',
    recordedBy: SUPERVISOR,
    dimensions: null,
    contractorLineId: null,
    update: {
      status: 'pending',
      featureType: 'box',
      featureId: null,
      designRevisionId: 'revision',
    },
    ...over,
  };
}

/** One push transaction over in-memory lines that records what was written. */
function setup(lines: LineFacts[], opts: { busy?: boolean } = {}) {
  const written: string[] = [];
  const operations = new Map<string, StoredOperation>();
  const lineReview: LineReviewTx = {
    materials: fakeStore({ current: [lineMaterial('m1', { updateId: UPDATE, lineNo: 2 })] }),
    lockProject: async () => {
      if (opts.busy) throw new AppError('RATE_LIMITED', 'busy');
    },
    lockLines: async (_project, refs) =>
      lines.filter((line) => refs.some((ref) => ref.updateId === line.updateId)),
    linesInCertificate: async () => new Set(),
    acceptanceOf: async () => [],
    contractorWouldExceed: async () => false,
    contractorLinesExceeded: async () => new Set(),
    cabinetTakenByOtherDrawing: async () => false,
    elementsNotStanding: async () => new Map(),
    insertDecision: async () => undefined,
    insertCorrection: async (input) => void written.push(`correction:${input.quantityAfter}`),
    refreshUpdateStatus: async () => void written.push('refresh'),
    readStates: async (_p, refs) => refs.map((ref) => ({ ...ref }) as unknown as LineReviewState),
    appendEvent: async (event) => void written.push(`event:${event.type}`),
  };
  const tx = {
    lineReview,
    lockProject: async () => undefined,
    findOperation: async (clientOpId: string) => operations.get(clientOpId) ?? null,
    insertOperation: async (input: StoredOperation & { clientOpId: string; kind: string }) => {
      written.push(`op:${input.kind}`);
      operations.set(input.clientOpId, input);
    },
  } as unknown as ExecutionTx;
  // A refused op rolls back: nothing it wrote stays.
  const uow = {
    run: async <T>(work: (t: ExecutionTx) => Promise<T>): Promise<T> => {
      const mark = written.length;
      try {
        return await work(tx);
      } catch (error) {
        written.length = mark;
        throw error;
      }
    },
  };
  const useCase = new PushSyncUseCase(uow, new Phase2UnavailableCapabilities(), clock, {
    next: () => '6f1a2b3c-0000-4000-8000-0000000000ff',
  });
  const push = (
    op: CorrectLineOp,
    userId = SUPERVISOR,
    scope: ExecutionScope | null = { kind: 'project' },
  ) => useCase.execute({ projectId: PROJECT, userId, deviceId: DEVICE, scope, ops: [op] });
  return { push, written };
}

const correction = (payload: Partial<CorrectLineOp['payload']> = {}): CorrectLineOp => ({
  kind: 'execution_line.correct',
  clientOpId: OP_ID,
  capturedAt: '2026-12-01T11:00:00+02:00',
  payload: {
    updateId: UPDATE.toUpperCase(),
    lineNo: 2,
    quantity: '10',
    dimensions: null,
    note: null,
    materials: null,
    odfPorts: null,
    part: null,
    expectedDecisionCount: 1,
    ...payload,
  },
});

describe('PushSyncUseCase: a returned line corrected from the phone (ADR-071)', () => {
  it('applies the correction with the web rules and stores the op in the same transaction', async () => {
    const { push, written } = setup([facts()]);
    const [result] = await push(correction());
    expect(result).toEqual({ clientOpId: OP_ID, outcome: 'applied', updateId: UPDATE });
    expect(written).toEqual([
      'correction:10',
      'event:execution_update_line.corrected',
      'refresh',
      'op:execution_line.correct',
    ]);
  });

  it('answers a resend as a duplicate without correcting again', async () => {
    const { push, written } = setup([facts()]);
    await push(correction());
    const [again] = await push(correction());
    expect(again).toEqual({ clientOpId: OP_ID, outcome: 'duplicate', updateId: UPDATE });
    expect(written.filter((entry) => entry.startsWith('correction'))).toHaveLength(1);
  });

  it.each([
    ['another supervisor', [facts()], OTHER, {}, 'NOT_OWN_LINE'],
    ['a line not returned', [facts({ status: 'pending' })], SUPERVISOR, {}, 'LINE_NOT_RETURNED'],
    ['a line decided again', [facts({ decisionCount: 2 })], SUPERVISOR, {}, 'DECISION_CHANGED'],
    ['a line outside his sites', [], SUPERVISOR, {}, 'LINE_NOT_FOUND'],
    [
      'a material of another line',
      [facts()],
      SUPERVISOR,
      { materials: [{ id: '6f1a2b3c-0000-4000-8000-0000000000ee', name: 'x', quantity: '1' }] },
      'MATERIAL_NOT_FOUND',
    ],
  ] as const)('refuses %s, writing nothing', async (_name, lines, userId, payload, code) => {
    const { push, written } = setup([...lines]);
    const [result] = await push(correction(payload as Partial<CorrectLineOp['payload']>), userId);
    expect(result).toMatchObject({ outcome: 'rejected', code });
    expect(written).toEqual([]);
  });

  it('refuses every line to a member without execution:write', async () => {
    const { push } = setup([facts()]);
    const [result] = await push(correction(), SUPERVISOR, null);
    expect(result).toMatchObject({ outcome: 'rejected', code: 'LINE_NOT_FOUND' });
  });

  it('keeps the numbers of a refusal as text details', async () => {
    const { push } = setup([facts({ dimensions: { lengthM: '2', widthM: '1', depthM: '1' } })]);
    const [result] = await push(
      correction({ quantity: '3', dimensions: { lengthM: '2', widthM: '1', depthM: '1' } }),
    );
    expect(result).toEqual({
      clientOpId: OP_ID,
      outcome: 'rejected',
      code: 'QUANTITY_NOT_VOLUME',
      details: { expected: '2' },
    });
  });

  it('lets a busy project fail the push so the phone retries, instead of refusing the op', async () => {
    const { push } = setup([facts()], { busy: true });
    await expect(push(correction())).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});
