import { describe, expect, it } from 'vitest';
import {
  CorrectReturnedLineRequestSchema,
  ReviewLinesRequestSchema,
  statusAfterDecision,
  updateStatusOf,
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
