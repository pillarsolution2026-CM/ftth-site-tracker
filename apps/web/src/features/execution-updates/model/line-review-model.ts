import { z } from 'zod';
import type { MessageKey } from '@ftth/i18n';
import {
  CorrectReturnedLineRequestSchema,
  LineDimensionsSchema,
  volumeOf,
  type CorrectReturnedLineRequest,
  type LineDecisionInput,
  type LineReviewConflictReason,
  type LineReviewDecision,
  type LineReviewState,
  type LineReviewStatus,
  type UpdateListItem,
  type UpdateListLine,
} from '@ftth/shared';
import type { ClientErrorCode } from '@/shared/api/bff-client';

/** A line is addressed by its update and its number inside it. */
export function lineKey(updateId: string, lineNo: number): string {
  return `${updateId}:${lineNo}`;
}

/** A line without a review row (older data) is pending, never decided. */
export function lineStatusOf(line: UpdateListLine): LineReviewStatus {
  return line.review?.status ?? 'pending';
}

export const LINE_STATUS_LABEL: Record<LineReviewStatus, MessageKey> = {
  pending: 'updatesList.review.status.pending',
  approved: 'updatesList.review.status.approved',
  rejected: 'updatesList.review.status.rejected',
  returned: 'updatesList.review.status.returned',
};

/** Status is a mark and a word, never colour alone. */
export const LINE_STATUS_ICON: Record<LineReviewStatus, string> = {
  pending: '…',
  approved: '✓',
  rejected: '✕',
  returned: '↩',
};

export const DECISION_LABEL: Record<LineReviewDecision, MessageKey> = {
  approve: 'updatesList.review.decision.approve',
  reject: 'updatesList.review.decision.reject',
  return: 'updatesList.review.decision.return',
};

/** True once the line is in a client certificate: its decision is locked. */
export function isLocked(line: UpdateListLine): boolean {
  return line.review?.inCertificate ?? false;
}

/** A line the reviewer can act on: capability from the server and not in a certificate. */
export function isReviewable(line: UpdateListLine): boolean {
  return line.canReview && !isLocked(line);
}

/** Bulk approval only picks lines still waiting for a decision (no reason is needed for them). */
export function isSelectable(line: UpdateListLine): boolean {
  return isReviewable(line) && lineStatusOf(line) === 'pending';
}

/** Reject and return need a reason; so does changing a decision in force, also to approve. */
export function reasonNeeded(
  decision: LineReviewDecision,
  review: LineReviewState | null,
): boolean {
  if (decision !== 'approve') return true;
  return review !== null && review.status !== 'pending';
}

function decisionInForce(review: LineReviewState | null): LineReviewDecision | null {
  if (review === null) return null;
  if (review.status === 'approved') return 'approve';
  if (review.status === 'rejected') return 'reject';
  if (review.status === 'returned') return 'return';
  return null;
}

/** The decisions still open to the reviewer (the same one again is refused: SAME_DECISION). */
export function availableDecisions(line: UpdateListLine): LineReviewDecision[] {
  const current = decisionInForce(line.review);
  return (['approve', 'reject', 'return'] as const).filter((d) => d !== current);
}

export function decisionInput(
  updateId: string,
  line: UpdateListLine,
  decision: LineReviewDecision,
  reason: string | null,
): LineDecisionInput {
  return {
    updateId,
    lineNo: line.lineNo,
    decision,
    reason: reason === null || reason.trim() === '' ? null : reason.trim(),
    expectedDecisionCount: line.review?.decisionCount ?? 0,
    expectedCorrectionCount: line.review?.correctionCount ?? 0,
  };
}

/** The inputs of the selected lines, in list order, for one bulk approval. */
export function approvalsOf(
  items: readonly UpdateListItem[],
  selected: ReadonlySet<string>,
): LineDecisionInput[] {
  return items.flatMap((update) =>
    update.lines
      .filter((line) => isSelectable(line) && selected.has(lineKey(update.id, line.lineNo)))
      .map((line) => decisionInput(update.id, line, 'approve', null)),
  );
}

// ---------- errors ----------

export type ReviewError =
  | { kind: 'reason'; reason: LineReviewConflictReason }
  | { kind: 'code'; code: ClientErrorCode }
  | { kind: 'reasonMissing' };

export const CONFLICT_MESSAGE: Record<LineReviewConflictReason, MessageKey> = {
  DECISION_CHANGED: 'updatesList.review.conflict.DECISION_CHANGED',
  REASON_REQUIRED: 'updatesList.review.conflict.REASON_REQUIRED',
  SAME_DECISION: 'updatesList.review.conflict.SAME_DECISION',
  LINE_IN_CERTIFICATE: 'updatesList.review.conflict.LINE_IN_CERTIFICATE',
  ABOVE_WORK_ORDER: 'updatesList.review.conflict.ABOVE_WORK_ORDER',
  LINE_NOT_RETURNED: 'updatesList.review.conflict.LINE_NOT_RETURNED',
  NOT_OWN_LINE: 'updatesList.review.conflict.NOT_OWN_LINE',
  QUANTITY_NOT_VOLUME: 'updatesList.review.conflict.QUANTITY_NOT_VOLUME',
};

const CONFLICT_REASONS = new Set<string>(Object.keys(CONFLICT_MESSAGE));

export function isConflictReason(value: string | null): value is LineReviewConflictReason {
  return value !== null && CONFLICT_REASONS.has(value);
}

export function reviewErrorKey(error: ReviewError): MessageKey {
  if (error.kind === 'reasonMissing') return 'updatesList.review.reasonRequired';
  if (error.kind === 'reason') return CONFLICT_MESSAGE[error.reason];
  return `errors.${error.code}`;
}

/** ABOVE_WORK_ORDER details: the items whose accepted quantity passes the work order's. */
const AboveWorkOrderDetailsSchema = z.object({
  items: z.array(
    z.object({
      workOrderItemId: z.string(),
      code: z.string(),
      workOrderQuantity: z.string(),
      acceptedQuantity: z.string(),
    }),
  ),
});
export type AboveWorkOrderItem = z.infer<typeof AboveWorkOrderDetailsSchema>['items'][number];

export function aboveWorkOrderItems(details: unknown): AboveWorkOrderItem[] {
  const parsed = AboveWorkOrderDetailsSchema.safeParse(details);
  return parsed.success ? parsed.data.items : [];
}

// ---------- supervisor correction ----------

export interface CorrectionForm {
  quantity: string;
  lengthM: string;
  widthM: string;
  depthM: string;
  note: string;
}

export function correctionFormOf(line: UpdateListLine): CorrectionForm {
  const dims = line.dimensions;
  return {
    quantity: line.review?.quantity ?? line.quantity,
    lengthM: dims?.lengthM ?? '',
    widthM: dims?.widthM ?? '',
    depthM: dims?.depthM ?? '',
    note: '',
  };
}

/** A dimensioned line (m3) re-sends its dimensions; its quantity is always L × W × D. */
export function isDimensioned(line: UpdateListLine): boolean {
  return line.dimensions !== null;
}

/** L × W × D of the form, or null while a dimension is missing or invalid. */
export function formVolume(form: CorrectionForm): string | null {
  const dims = LineDimensionsSchema.safeParse({
    lengthM: form.lengthM.trim(),
    widthM: form.widthM.trim(),
    depthM: form.depthM.trim(),
  });
  return dims.success ? volumeOf(dims.data) : null;
}

export type CorrectionResult =
  { ok: true; request: CorrectReturnedLineRequest } | { ok: false; error: MessageKey };

export function buildCorrection(
  line: UpdateListLine,
  form: CorrectionForm,
  expectedDecisionCount: number,
): CorrectionResult {
  let dimensions: unknown = null;
  let quantity = form.quantity.trim();
  if (isDimensioned(line)) {
    const volume = formVolume(form);
    if (volume === null) {
      return { ok: false, error: 'updatesList.review.correct.invalidDimensions' };
    }
    dimensions = {
      lengthM: form.lengthM.trim(),
      widthM: form.widthM.trim(),
      depthM: form.depthM.trim(),
    };
    quantity = volume;
  }
  const parsed = CorrectReturnedLineRequestSchema.safeParse({
    quantity,
    dimensions,
    note: form.note.trim() === '' ? null : form.note.trim(),
    expectedDecisionCount,
  });
  return parsed.success
    ? { ok: true, request: parsed.data }
    : { ok: false, error: 'updatesList.review.correct.invalidQuantity' };
}
