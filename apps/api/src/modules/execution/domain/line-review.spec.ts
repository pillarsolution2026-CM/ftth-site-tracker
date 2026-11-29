import { describe, expect, it } from 'vitest';
import { itemsAboveWorkOrder, refuseDecision, type LineSnapshot } from './line-review.js';

const line = (over: Partial<LineSnapshot> = {}): LineSnapshot => ({
  status: 'pending',
  decisionCount: 0,
  correctionCount: 0,
  quantity: '2',
  workOrderItemId: 'item-1',
  ...over,
});
const input = (over: Record<string, unknown> = {}) => ({
  decision: 'approve' as const,
  reason: null,
  expectedDecisionCount: 0,
  expectedCorrectionCount: 0,
  ...over,
});

describe('refuseDecision', () => {
  it('lets a first approval through without a reason', () => {
    expect(refuseDecision(line(), input(), false)).toBeNull();
  });

  it('reports a stale view first (decisions or corrections moved)', () => {
    expect(refuseDecision(line({ decisionCount: 1 }), input(), false)).toBe('DECISION_CHANGED');
    expect(refuseDecision(line({ correctionCount: 1 }), input(), false)).toBe('DECISION_CHANGED');
  });

  it('refuses a locked line before looking at the decision', () => {
    expect(refuseDecision(line(), input(), true)).toBe('LINE_IN_CERTIFICATE');
  });

  it('refuses the same decision again', () => {
    const approved = line({ status: 'approved', decisionCount: 1 });
    expect(refuseDecision(approved, input({ expectedDecisionCount: 1 }), false)).toBe(
      'SAME_DECISION',
    );
    const returned = line({ status: 'returned', decisionCount: 1 });
    expect(
      refuseDecision(
        returned,
        input({ decision: 'return', reason: 'x', expectedDecisionCount: 1 }),
        false,
      ),
    ).toBe('SAME_DECISION');
  });

  it('needs a reason to change a decision, but not after a correction made the line pending', () => {
    const rejected = line({ status: 'rejected', decisionCount: 1 });
    expect(refuseDecision(rejected, input({ expectedDecisionCount: 1 }), false)).toBe(
      'REASON_REQUIRED',
    );
    expect(
      refuseDecision(rejected, input({ expectedDecisionCount: 1, reason: ' ok ' }), false),
    ).toBeNull();
    const corrected = line({ status: 'pending', decisionCount: 1, correctionCount: 1 });
    expect(
      refuseDecision(
        corrected,
        input({ expectedDecisionCount: 1, expectedCorrectionCount: 1 }),
        false,
      ),
    ).toBeNull();
    // Returning it again after a correction still needs its reason.
    expect(
      refuseDecision(
        corrected,
        input({ decision: 'return', expectedDecisionCount: 1, expectedCorrectionCount: 1 }),
        false,
      ),
    ).toBe('REASON_REQUIRED');
  });

  it('changing an unanswered return needs a reason', () => {
    const returned = line({ status: 'returned', decisionCount: 1 });
    expect(refuseDecision(returned, input({ expectedDecisionCount: 1 }), false)).toBe(
      'REASON_REQUIRED',
    );
  });
});

describe('itemsAboveWorkOrder', () => {
  const item = {
    workOrderItemId: 'item-1',
    code: 'C-01',
    workOrderQuantity: '10',
    acceptedNow: '8',
  };

  it('adds the approved quantity and reports the items above the work order', () => {
    expect(
      itemsAboveWorkOrder([item], [{ line: line({ quantity: '2.5' }), decision: 'approve' }]),
    ).toEqual([
      {
        workOrderItemId: 'item-1',
        code: 'C-01',
        workOrderQuantity: '10',
        acceptedQuantity: '10.5',
      },
    ]);
  });

  it('takes a line out first when it is approved now and being decided again', () => {
    expect(
      itemsAboveWorkOrder(
        [item],
        [{ line: line({ status: 'approved', quantity: '2' }), decision: 'approve' }],
      ),
    ).toEqual([]);
  });

  it('never reports an item that only loses quantity', () => {
    expect(
      itemsAboveWorkOrder(
        [{ ...item, acceptedNow: '12' }],
        [{ line: line({ status: 'approved', quantity: '2' }), decision: 'reject' }],
      ),
    ).toEqual([]);
  });

  it('stays exact with decimals', () => {
    expect(
      itemsAboveWorkOrder(
        [{ ...item, workOrderQuantity: '0.3', acceptedNow: '0.1' }],
        [{ line: line({ quantity: '0.2' }), decision: 'approve' }],
      ),
    ).toEqual([]);
  });
});
