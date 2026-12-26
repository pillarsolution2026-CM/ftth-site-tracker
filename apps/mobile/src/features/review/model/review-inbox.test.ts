import type { UpdateListItem, UpdateListLine } from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';
import {
  conflictReasonOf,
  decisionFor,
  linesToReview,
  mayReviewProject,
  needsReason,
} from './review-inbox';

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const U1 = '33333333-3333-4333-8333-333333333333';

function line(overrides: Partial<UpdateListLine> = {}): UpdateListLine {
  return {
    lineNo: 1,
    role: 'work',
    workOrderNumber: 'WO-1',
    itemCode: '1.1',
    itemDescription: 'Cable',
    unit: 'm',
    quantity: '10',
    dimensions: null,
    performer: null,
    part: null,
    review: {
      updateId: U1,
      lineNo: 1,
      status: 'pending',
      quantity: '10',
      recordedQuantity: '10',
      decisionCount: 2,
      correctionCount: 1,
      reason: null,
      inCertificate: false,
      decisions: [],
      corrections: [],
    },
    canReview: true,
    canCorrect: false,
    mainGroup: null,
    materials: [],
    materialsMissing: false,
    offeredMaterials: [],
    odfPorts: [],
    recordsOdfPorts: false,
    ...overrides,
  };
}

describe('mayReviewProject', () => {
  it('lets a platform admin review any project', () => {
    expect(mayReviewProject({ isAdmin: true, memberships: [] }, P1)).toBe(true);
  });

  it('lets a PM or QC review only their own project, never a supervisor', () => {
    const memberships = [
      { projectId: P1, projectName: 'A', role: 'qc' as const, zoneIds: [], siteIds: [] },
      { projectId: P2, projectName: 'B', role: 'supervisor' as const, zoneIds: [], siteIds: [] },
    ];
    expect(mayReviewProject({ isAdmin: false, memberships }, P1)).toBe(true);
    expect(mayReviewProject({ isAdmin: false, memberships }, P2)).toBe(false);
  });
});

describe('linesToReview', () => {
  it('keeps only pending lines the caller may decide', () => {
    const pending = line().review;
    if (!pending) throw new Error('fixture');
    const update = {
      id: U1,
      lines: [
        line({ lineNo: 1 }),
        line({ lineNo: 2, canReview: false }),
        line({ lineNo: 3, review: { ...pending, status: 'approved' } }),
        line({ lineNo: 4, review: null }),
      ],
    } as UpdateListItem;
    expect(linesToReview(update).map((l) => l.lineNo)).toEqual([1]);
  });
});

describe('decisionFor', () => {
  it('carries the counts the reviewer saw and a trimmed reason', () => {
    expect(decisionFor(U1, line(), 'return', '  wrong length ')).toEqual({
      updateId: U1,
      lineNo: 1,
      decision: 'return',
      reason: 'wrong length',
      expectedDecisionCount: 2,
      expectedCorrectionCount: 1,
    });
    expect(decisionFor(U1, line(), 'approve', '   ').reason).toBeNull();
  });

  it('asks for a reason to reject or return, not to approve', () => {
    expect(needsReason('reject', ' ')).toBe(true);
    expect(needsReason('return', '')).toBe(true);
    expect(needsReason('approve', '')).toBe(false);
  });
});

describe('conflictReasonOf', () => {
  it('reads the reason of a 409 the phone explains', () => {
    const error = new ApiError('CONFLICT', 409, undefined, { reason: 'ABOVE_WORK_ORDER' });
    expect(conflictReasonOf(error)).toBe('ABOVE_WORK_ORDER');
  });

  it('explains the new refusals of the executed part and of an element not accepted', () => {
    for (const reason of ['PART_INVALID', 'ELEMENT_NOT_ACCEPTED']) {
      expect(conflictReasonOf(new ApiError('CONFLICT', 409, undefined, { reason }))).toBe(reason);
    }
  });

  it('ignores other errors and reasons it does not explain', () => {
    expect(conflictReasonOf(new ApiError('NETWORK', 0))).toBeNull();
    expect(
      conflictReasonOf(new ApiError('CONFLICT', 409, undefined, { reason: 'DRUM_MISMATCH' })),
    ).toBeNull();
  });
});
