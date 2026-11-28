'use client';

import { useState } from 'react';
import type { MessageKey } from '@ftth/i18n';
import type {
  LineReviewDecision,
  ReviewLinesRequest,
  UpdateListItem,
  UpdateListLine,
} from '@ftth/shared';
import { ApiClientError, errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';
import { useCorrectLine, useReviewLines } from '../api/queries';
import {
  aboveWorkOrderItems,
  approvalsOf,
  buildCorrection,
  decisionInput,
  isConflictReason,
  lineKey,
  reasonNeeded,
  reviewErrorKey,
  type AboveWorkOrderItem,
  type CorrectionForm,
  type ReviewError,
} from '../model/line-review-model';

/** The warning of ABOVE_WORK_ORDER and the request to resend once the reviewer confirms. */
export interface AboveWorkOrderWarning {
  items: AboveWorkOrderItem[];
  request: ReviewLinesRequest;
}

/** What the list screen needs to review and correct lines (ADR-063). */
export interface LineReviewController {
  selected: ReadonlySet<string>;
  busy: boolean;
  /** Error of a bulk approval or of the confirm; single-line errors are returned to the line. */
  error: MessageKey | null;
  warning: AboveWorkOrderWarning | null;
  toggle: (updateId: string, lineNo: number) => void;
  setMany: (keys: readonly string[], on: boolean) => void;
  clearSelection: () => void;
  approveSelected: () => Promise<void>;
  confirmAbove: () => Promise<void>;
  dismissWarning: () => void;
  /** Resolves with an error message key, or null when done (or handed to the warning). */
  decide: (
    update: UpdateListItem,
    line: UpdateListLine,
    decision: LineReviewDecision,
    reason: string,
  ) => Promise<MessageKey | null>;
  correct: (
    update: UpdateListItem,
    line: UpdateListLine,
    form: CorrectionForm,
  ) => Promise<MessageKey | null>;
}

function toReviewError(error: unknown): ReviewError {
  const reason = errorReasonOf(error);
  if (error instanceof ApiClientError && error.code === 'CONFLICT' && isConflictReason(reason)) {
    return { kind: 'reason', reason };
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
  const [warning, setWarning] = useState<AboveWorkOrderWarning | null>(null);

  /** Sends a request; resolves null on success or when the above-WO warning took over. */
  async function send(request: ReviewLinesRequest): Promise<ReviewError | null> {
    try {
      await review.mutateAsync(request);
      setWarning(null);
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

  return {
    selected,
    busy: review.isPending || correction.isPending,
    error: error ? reviewErrorKey(error) : null,
    warning,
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
      const failure = await send({ decisions, confirmAboveWorkOrder: false });
      if (failure) setError(failure);
      else setSelected(new Set());
    },
    confirmAbove: async () => {
      if (!warning) return;
      setError(null);
      const failure = await send({ ...warning.request, confirmAboveWorkOrder: true });
      if (failure) {
        setWarning(null);
        setError(failure);
      } else setSelected(new Set());
    },
    dismissWarning: () => setWarning(null),
    decide: async (update, line, decision, reason) => {
      if (reasonNeeded(decision, line.review) && reason.trim() === '') {
        return reviewErrorKey({ kind: 'reasonMissing' });
      }
      setError(null);
      const failure = await send({
        decisions: [decisionInput(update.id, line, decision, reason)],
        confirmAboveWorkOrder: false,
      });
      return failure ? reviewErrorKey(failure) : null;
    },
    correct: async (update, line, form) => {
      const built = buildCorrection(line, form, line.review?.decisionCount ?? 0);
      if (!built.ok) return built.error;
      try {
        await correction.mutateAsync({
          updateId: update.id,
          lineNo: line.lineNo,
          body: built.request,
        });
        return null;
      } catch (caught) {
        return reviewErrorKey(toReviewError(caught));
      }
    },
  };
}
