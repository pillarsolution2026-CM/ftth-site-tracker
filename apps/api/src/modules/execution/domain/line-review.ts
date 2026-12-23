import {
  addExact,
  compareExact,
  statusAfterDecision,
  subtractExact,
  type LineDecisionInput,
  type LineReviewStatus,
} from '@ftth/shared';

/** What the review rules need to know about a line (ADR-063). */
export interface LineSnapshot {
  status: LineReviewStatus;
  decisionCount: number;
  correctionCount: number;
  quantity: string;
  workOrderItemId: string;
  /**
   * ADR-083: the part of a work-order line split by scope the line did (its contractor line's
   * scope key, or the own crew's part); null or absent on a line not split.
   */
  part?: string | null;
}

export type DecisionRefusal =
  'DECISION_CHANGED' | 'LINE_IN_CERTIFICATE' | 'SAME_DECISION' | 'REASON_REQUIRED';

/**
 * The refusal of one decision on one line, or null when it may be written. Order matters: a stale
 * view of the line is reported first (the reviewer must reload), then the lock of a certificate,
 * then the content of the decision itself.
 */
export function refuseDecision(
  line: LineSnapshot,
  input: Pick<
    LineDecisionInput,
    'decision' | 'reason' | 'expectedDecisionCount' | 'expectedCorrectionCount'
  >,
  inCertificate: boolean,
): DecisionRefusal | null {
  if (
    line.decisionCount !== input.expectedDecisionCount ||
    line.correctionCount !== input.expectedCorrectionCount
  ) {
    return 'DECISION_CHANGED';
  }
  if (inCertificate) return 'LINE_IN_CERTIFICATE';
  return refuseChange(line.status, input);
}

/** The content of a decision against the status it changes. */
function refuseChange(
  status: LineReviewStatus,
  input: Pick<LineDecisionInput, 'decision' | 'reason'>,
): 'SAME_DECISION' | 'REASON_REQUIRED' | null {
  if (status === statusAfterDecision(input.decision)) return 'SAME_DECISION';
  // Changing a decision already taken (approved, rejected, or a return not yet answered) needs a
  // reason; so does every rejection and return (the contract schema also checks the latter).
  const changesEarlier = status !== 'pending';
  if ((input.decision !== 'approve' || changesEarlier) && !input.reason?.trim()) {
    return 'REASON_REQUIRED';
  }
  return null;
}

export interface ItemAcceptance {
  workOrderItemId: string;
  code: string;
  workOrderQuantity: string;
  /**
   * ADR-083: on a line split by scope, one acceptance per part (its scope key), each compared with
   * the work-order quantity on its own; null or absent = the whole line.
   */
  part?: string | null;
  /** Approved quantity now (of that part), before this request. */
  acceptedNow: string;
}

export interface AboveWorkOrderItem {
  workOrderItemId: string;
  code: string;
  workOrderQuantity: string;
  acceptedQuantity: string;
}

/**
 * The items whose accepted quantity would go above the work-order quantity once the request is
 * applied. Only items the request approves a line of are looked at. Lines of the request that are
 * approved now are taken out first (they are being decided again), then the quantities of the new
 * approvals are added. Exact decimal arithmetic.
 */
export function itemsAboveWorkOrder(
  items: readonly ItemAcceptance[],
  lines: readonly { line: LineSnapshot; decision: LineDecisionInput['decision'] }[],
): AboveWorkOrderItem[] {
  const result = new Map<string, AboveWorkOrderItem>();
  for (const item of items) {
    const part = item.part ?? null;
    const mine = lines.filter(
      (entry) =>
        entry.line.workOrderItemId === item.workOrderItemId &&
        (part === null || (entry.line.part ?? null) === part),
    );
    if (!mine.some((entry) => entry.decision === 'approve')) continue;
    let accepted = item.acceptedNow;
    for (const entry of mine) {
      if (entry.line.status === 'approved') accepted = subtractExact(accepted, entry.line.quantity);
      if (entry.decision === 'approve') accepted = addExact(accepted, entry.line.quantity);
    }
    const shown = result.get(item.workOrderItemId);
    if (
      compareExact(accepted, item.workOrderQuantity) > 0 &&
      (!shown || compareExact(accepted, shown.acceptedQuantity) > 0)
    ) {
      result.set(item.workOrderItemId, {
        workOrderItemId: item.workOrderItemId,
        code: item.code,
        workOrderQuantity: item.workOrderQuantity,
        acceptedQuantity: accepted,
      });
    }
  }
  return [...result.values()];
}
