'use client';

import { useState } from 'react';
import type { MessageKey } from '@ftth/i18n';
import type { LineReviewDecision, UpdateListItem, UpdateListLine } from '@ftth/shared';
import { correctionFormOf, reasonNeeded, type CorrectionForm } from '../model/line-review-model';
import type { LineReviewController } from './use-line-review';

type Mode = LineReviewDecision | 'correct' | null;

/** Form state of one line: which action is open, its reason or correction fields and its error. */
export function useLineActions(
  review: LineReviewController,
  update: UpdateListItem,
  line: UpdateListLine,
) {
  const [mode, setMode] = useState<Mode>(null);
  const [reason, setReason] = useState('');
  const [form, setForm] = useState<CorrectionForm>(() => correctionFormOf(line));
  const [error, setError] = useState<MessageKey | null>(null);

  const close = () => {
    setMode(null);
    setReason('');
    setError(null);
  };

  /** Approve with nothing to explain goes straight out; the rest open the reason field. */
  const startDecision = async (decision: LineReviewDecision) => {
    setError(null);
    if (reasonNeeded(decision, line.review)) {
      setMode(decision);
      setReason('');
      return;
    }
    const failure = await review.decide(update, line, decision, '');
    if (failure) setError(failure);
  };

  const submitDecision = async () => {
    if (mode === null || mode === 'correct') return;
    const failure = await review.decide(update, line, mode, reason);
    if (failure) setError(failure);
    else close();
  };

  const startCorrection = () => {
    setForm(correctionFormOf(line));
    setError(null);
    setMode('correct');
  };

  const submitCorrection = async () => {
    const failure = await review.correct(update, line, form);
    if (failure) setError(failure);
    else close();
  };

  return {
    mode,
    reason,
    form,
    error,
    setReason,
    setForm,
    close,
    startDecision,
    submitDecision,
    startCorrection,
    submitCorrection,
  };
}
