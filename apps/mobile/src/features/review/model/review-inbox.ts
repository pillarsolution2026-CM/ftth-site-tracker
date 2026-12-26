import {
  type LineDecisionInput,
  type LineReviewDecision,
  type MeResponse,
  type UpdateListItem,
  type UpdateListLine,
} from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';

/**
 * Who sees «مراجعة الشغل» on a project (ADR-073 step 2): a platform admin, or a PM / QC / admin
 * of that project. The server still decides per line (`canReview`).
 */
export function mayReviewProject(
  me: Pick<MeResponse, 'isAdmin' | 'memberships'>,
  projectId: string,
): boolean {
  if (me.isAdmin) return true;
  return me.memberships.some(
    (membership) =>
      membership.projectId === projectId &&
      (membership.role === 'admin' || membership.role === 'pm' || membership.role === 'qc'),
  );
}

/** The lines of an update the caller may decide now: waiting for review and not locked. */
export function linesToReview(update: UpdateListItem): UpdateListLine[] {
  return update.lines.filter(
    (line) => line.canReview && line.review !== null && line.review.status === 'pending',
  );
}

/** The request entry for one line, carrying the counts the reviewer saw (optimistic lock). */
export function decisionFor(
  updateId: string,
  line: UpdateListLine,
  decision: LineReviewDecision,
  reason: string | null,
): LineDecisionInput {
  const trimmed = reason?.trim() ?? '';
  return {
    updateId,
    lineNo: line.lineNo,
    decision,
    reason: trimmed === '' ? null : trimmed,
    expectedDecisionCount: line.review?.decisionCount ?? 0,
    expectedCorrectionCount: line.review?.correctionCount ?? 0,
  };
}

/** A reject or return without a reason is refused before it is sent. */
export function needsReason(decision: LineReviewDecision, reason: string): boolean {
  return decision !== 'approve' && reason.trim() === '';
}

/**
 * The review conflicts the phone explains in words (`updatesList.review.conflict.*`, the web's
 * texts). The material problems of a line (ADR-066) are left to the web, where they are fixed.
 */
export const EXPLAINED_CONFLICTS = [
  'DECISION_CHANGED',
  'REASON_REQUIRED',
  'SAME_DECISION',
  'LINE_IN_CERTIFICATE',
  'ABOVE_WORK_ORDER',
  'LINE_NOT_RETURNED',
  'NOT_OWN_LINE',
  'QUANTITY_NOT_VOLUME',
  'CONTRACTOR_QUANTITY_EXCEEDED',
  'CABINET_RECORDED_IN_OTHER_DRAWING',
  'PART_INVALID',
  'ELEMENT_NOT_ACCEPTED',
] as const;
export type ExplainedConflict = (typeof EXPLAINED_CONFLICTS)[number];

/** The `details.reason` of a 409 from the review route, when the phone explains it. */
export function conflictReasonOf(error: unknown): ExplainedConflict | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' && (EXPLAINED_CONFLICTS as readonly string[]).includes(reason)
    ? (reason as ExplainedConflict)
    : null;
}
