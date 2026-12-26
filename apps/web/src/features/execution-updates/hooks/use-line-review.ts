'use client';

import { useState } from 'react';
import type {
  LineDecisionInput,
  LineReviewDecision,
  ReviewLinesRequest,
  UpdateListItem,
  UpdateListLine,
} from '@ftth/shared';
import { ApiClientError, errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';
import { useCorrectLine, useReviewLines } from '../api/queries';
import {
  isLineMaterialProblem,
  materialFailureOf,
  type MaterialFailure,
  type Message,
} from '@/features/installed-materials/model/installed-materials-model';
import {
  aboveWorkOrderItems,
  approvalsOf,
  buildCorrection,
  decisionInput,
  isConflictReason,
  lineKey,
  materialTargetOf,
  reasonNeeded,
  reviewMessage,
  type AboveWorkOrderItem,
  type CorrectionForm,
  type ReviewError,
} from '../model/line-review-model';

/** The warning of ABOVE_WORK_ORDER and the request to resend once the reviewer confirms. */
export interface AboveWorkOrderWarning {
  items: AboveWorkOrderItem[];
  request: ReviewLinesRequest;
}

/** A refused correction: its message and, when it names the line's materials, where it belongs. */
export interface CorrectionFailure {
  message: Message;
  material: MaterialFailure | null;
}

/**
 * ADR-092 (user test item 11): the decision request that went through, said on top of the list —
 * the decision, how many lines, and the update when they are all of one.
 */
export interface ReviewDone {
  /** `correct`: the supervisor's correction went through (user test item 42: no word before). */
  decision: LineReviewDecision | 'correct';
  count: number;
  updateId: string | null;
}

function doneOf(request: ReviewLinesRequest): ReviewDone {
  const first = request.decisions[0];
  const updates = new Set(request.decisions.map((entry) => entry.updateId));
  return {
    decision: first?.decision ?? 'approve',
    count: request.decisions.length,
    updateId: updates.size === 1 && first ? first.updateId : null,
  };
}

/** What the list screen needs to review and correct lines (ADR-063). */
export interface LineReviewController {
  selected: ReadonlySet<string>;
  busy: boolean;
  /** Error of a bulk approval or of the confirm; single-line errors are returned to the line. */
  error: Message | null;
  /** A refused bulk approval that names a line's materials (ADR-066): shown on that line. */
  lineErrors: ReadonlyMap<string, Message>;
  warning: AboveWorkOrderWarning | null;
  /** The last decision request that went through; null once another one starts. */
  done: ReviewDone | null;
  toggle: (updateId: string, lineNo: number) => void;
  setMany: (keys: readonly string[], on: boolean) => void;
  clearSelection: () => void;
  approveSelected: () => Promise<void>;
  confirmAbove: () => Promise<void>;
  dismissWarning: () => void;
  /** Resolves with an error message, or null when done (or handed to the warning). */
  decide: (
    update: UpdateListItem,
    line: UpdateListLine,
    decision: LineReviewDecision,
    reason: string,
  ) => Promise<Message | null>;
  correct: (
    update: UpdateListItem,
    line: UpdateListLine,
    form: CorrectionForm,
  ) => Promise<CorrectionFailure | null>;
}

function toReviewError(error: unknown): ReviewError {
  const reason = errorReasonOf(error);
  if (error instanceof ApiClientError && error.code === 'CONFLICT' && isConflictReason(reason)) {
    return { kind: 'reason', reason, details: error.details };
  }
  return { kind: 'code', code: errorCodeOf(error) };
}

export function useLineReview(
  projectId: string,
  items: readonly UpdateListItem[] | null,
): LineReviewController {
  const review = useReviewLines(projectId);
  const correction = useCorrectLine(projectId);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<ReviewError | null>(null);
  const [lineErrors, setLineErrors] = useState<ReadonlyMap<string, Message>>(new Map());
  const [warning, setWarning] = useState<AboveWorkOrderWarning | null>(null);
  const [done, setDone] = useState<ReviewDone | null>(null);

  /** Sends a request; resolves null on success or when the above-WO warning took over. */
  async function send(request: ReviewLinesRequest): Promise<ReviewError | null> {
    setDone(null);
    try {
      await review.mutateAsync(request);
      setWarning(null);
      setDone(doneOf(request));
      return null;
    } catch (caught) {
      const failure = toReviewError(caught);
      if (failure.kind === 'reason' && failure.reason === 'ABOVE_WORK_ORDER') {
        const details = caught instanceof ApiClientError ? caught.details : undefined;
        setWarning({ items: aboveWorkOrderItems(details), request });
        return null;
      }
      return failure;
    }
  }

  /**
   * A materials refusal of an approval belongs to its line: the one the server names, else the
   * only one sent; with several lines and no name it stays on top.
   */
  function showBulkFailure(failure: ReviewError, sent: readonly LineDecisionInput[]) {
    if (failure.kind === 'reason' && isLineMaterialProblem(failure.reason)) {
      const only = sent.length === 1 ? sent[0] : undefined;
      const target =
        materialTargetOf(failure) ??
        (only ? { updateId: only.updateId, lineNo: only.lineNo } : null);
      if (target) {
        setLineErrors(new Map([[lineKey(target.updateId, target.lineNo), reviewMessage(failure)]]));
        return;
      }
    }
    setError(failure);
  }

  return {
    selected,
    busy: review.isPending || correction.isPending,
    error: error ? reviewMessage(error) : null,
    lineErrors,
    warning,
    done,
    toggle: (updateId, lineNo) => {
      const key = lineKey(updateId, lineNo);
      setSelected((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      });
    },
    setMany: (keys, on) =>
      setSelected((current) => {
        const next = new Set(current);
        for (const key of keys) {
          if (on) next.add(key);
          else next.delete(key);
        }
        return next;
      }),
    clearSelection: () => setSelected(new Set()),
    approveSelected: async () => {
      const decisions = approvalsOf(items ?? [], selected);
      if (decisions.length === 0) return;
      setError(null);
      setLineErrors(new Map());
      const failure = await send({ decisions, confirmAboveWorkOrder: false });
      if (!failure) setSelected(new Set());
      else showBulkFailure(failure, decisions);
    },
    confirmAbove: async () => {
      if (!warning) return;
      setError(null);
      setLineErrors(new Map());
      const failure = await send({ ...warning.request, confirmAboveWorkOrder: true });
      if (failure) {
        setWarning(null);
        showBulkFailure(failure, warning.request.decisions);
      } else setSelected(new Set());
    },
    dismissWarning: () => setWarning(null),
    decide: async (update, line, decision, reason) => {
      if (reasonNeeded(decision, line.review) && reason.trim() === '') {
        return reviewMessage({ kind: 'reasonMissing' });
      }
      setError(null);
      setLineErrors(new Map());
      const failure = await send({
        decisions: [decisionInput(update.id, line, decision, reason)],
        confirmAboveWorkOrder: false,
      });
      return failure ? reviewMessage(failure) : null;
    },
    correct: async (update, line, form) => {
      const built = buildCorrection(
        line,
        form,
        { hasCabinet: update.hasCabinet, featureType: update.featureType },
        line.review?.decisionCount ?? 0,
      );
      if (!built.ok) return { message: built.error, material: built.material };
      try {
        setDone(null);
        await correction.mutateAsync({
          updateId: update.id,
          lineNo: line.lineNo,
          body: built.request,
        });
        setDone({ decision: 'correct', count: 1, updateId: update.id });
        return null;
      } catch (caught) {
        const refused = toReviewError(caught);
        return { message: reviewMessage(refused), material: materialFailureOf(caught) };
      }
    },
  };
}
