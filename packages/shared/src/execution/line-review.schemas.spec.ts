import { describe, expect, it } from 'vitest';
import {
  correctionSignOf,
  CorrectReturnedLineRequestSchema,
  ReviewLinesRequestSchema,
  statusAfterDecision,
  lineStateCounts,
  updateStatusOf,
  type LineReviewState,
} from './line-review.schemas.js';

const UPDATE = '55555555-5555-4555-8555-555555555555';

const decision = (overrides: Record<string, unknown> = {}) => ({
  updateId: UPDATE,
  lineNo: 1,
  decision: 'approve',
  expectedDecisionCount: 0,
  expectedCorrectionCount: 0,
  ...overrides,
});

describe('per-line review (ADR-063)', () => {
  it('maps a decision to the line status', () => {
    expect(statusAfterDecision('approve')).toBe('approved');
    expect(statusAfterDecision('reject')).toBe('rejected');
    expect(statusAfterDecision('return')).toBe('returned');
  });

  it('derives the update status the phone shows from its lines', () => {
    expect(updateStatusOf([])).toBe('pending');
    expect(updateStatusOf(['approved', 'pending'])).toBe('pending');
    expect(updateStatusOf(['approved', 'returned'])).toBe('pending');
    // …so screens say the lines' states instead (item 42).
    expect(lineStateCounts(['approved', 'returned', 'approved'])).toEqual([
      { status: 'returned', count: 1 },
      { status: 'approved', count: 2 },
    ]);
    expect(lineStateCounts([])).toEqual([]);
    expect(updateStatusOf(['rejected', 'rejected'])).toBe('rejected');
    expect(updateStatusOf(['approved', 'rejected'])).toBe('approved');
    expect(updateStatusOf(['approved'])).toBe('approved');
  });

  it('approves without a reason, but a rejection or a return needs one', () => {
    expect(ReviewLinesRequestSchema.safeParse({ decisions: [decision()] }).success).toBe(true);
    expect(
      ReviewLinesRequestSchema.safeParse({ decisions: [decision({ decision: 'reject' })] }).success,
    ).toBe(false);
    expect(
      ReviewLinesRequestSchema.safeParse({
        decisions: [decision({ decision: 'return', reason: '  ' })],
      }).success,
    ).toBe(false);
    expect(
      ReviewLinesRequestSchema.safeParse({
        decisions: [decision({ decision: 'return', reason: 'الطول 90 مش 100' })],
      }).success,
    ).toBe(true);
  });

  it('decides many lines at once but never the same line twice', () => {
    const parsed = ReviewLinesRequestSchema.parse({
      decisions: [decision(), decision({ lineNo: 2 })],
    });
    expect(parsed.confirmAboveWorkOrder).toBe(false);
    expect(
      ReviewLinesRequestSchema.safeParse({ decisions: [decision(), decision()] }).success,
    ).toBe(false);
    expect(ReviewLinesRequestSchema.safeParse({ decisions: [] }).success).toBe(false);
  });

  it('a supervisor correction carries a positive quantity and the decision it answers', () => {
    expect(
      CorrectReturnedLineRequestSchema.safeParse({ quantity: '90', expectedDecisionCount: 1 })
        .success,
    ).toBe(true);
    expect(
      CorrectReturnedLineRequestSchema.safeParse({ quantity: '0', expectedDecisionCount: 1 })
        .success,
    ).toBe(false);
    expect(
      CorrectReturnedLineRequestSchema.safeParse({ quantity: '90', expectedDecisionCount: 0 })
        .success,
    ).toBe(false);
  });
});

describe('the sign of a corrected line (ADR-092, user test item 12)', () => {
  const state = (overrides: Partial<LineReviewState> = {}): LineReviewState => ({
    updateId: UPDATE,
    lineNo: 1,
    status: 'pending',
    quantity: '68',
    recordedQuantity: '70',
    decisionCount: 1,
    correctionCount: 1,
    reason: null,
    inCertificate: false,
    decisions: [
      {
        decisionNo: 1,
        decision: 'return',
        reason: 'reason one',
        decidedByName: 'QC',
        decidedAt: '2026-12-23T10:00:00+02:00',
      },
    ],
    corrections: [
      {
        correctionNo: 1,
        quantityBefore: '70',
        quantityAfter: '68',
        note: 'note one',
        correctedByName: 'Supervisor',
        correctedAt: '2026-12-23T11:00:00+02:00',
      },
    ],
    ...overrides,
  });

  it('is nothing on a line never corrected', () => {
    expect(correctionSignOf(null)).toBeNull();
    expect(correctionSignOf(state({ corrections: [], correctionCount: 0 }))).toBeNull();
  });

  it('gives the last correction and the return reason it answered', () => {
    expect(correctionSignOf(state())).toEqual({
      quantityBefore: '70',
      quantityAfter: '68',
      note: 'note one',
      correctedByName: 'Supervisor',
      returnReason: 'reason one',
    });
  });

  it('takes the return just before the last correction, not a later decision', () => {
    const sign = correctionSignOf(
      state({
        decisions: [
          {
            decisionNo: 1,
            decision: 'return',
            reason: 'reason one',
            decidedByName: 'QC',
            decidedAt: '2026-12-23T10:00:00+02:00',
          },
          {
            decisionNo: 2,
            decision: 'return',
            reason: 'reason two',
            decidedByName: 'QC',
            decidedAt: '2026-12-23T12:00:00+02:00',
          },
          {
            decisionNo: 3,
            decision: 'approve',
            reason: null,
            decidedByName: 'QC',
            decidedAt: '2026-12-23T14:00:00+02:00',
          },
        ],
        corrections: [
          {
            correctionNo: 1,
            quantityBefore: '70',
            quantityAfter: '69',
            note: null,
            correctedByName: 'Supervisor',
            correctedAt: '2026-12-23T11:00:00+02:00',
          },
          {
            correctionNo: 2,
            quantityBefore: '69',
            quantityAfter: '68',
            note: null,
            correctedByName: 'Supervisor',
            correctedAt: '2026-12-23T13:00:00+02:00',
          },
        ],
      }),
    );
    expect(sign).toMatchObject({
      quantityBefore: '69',
      quantityAfter: '68',
      returnReason: 'reason two',
    });
  });
});
