'use client';

import { useState } from 'react';
import type { LineReviewDecision, UpdateListItem, UpdateListLine } from '@ftth/shared';
import type {
  MaterialFailure,
  Message,
} from '@/features/installed-materials/model/installed-materials-model';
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
  const [form, setFormState] = useState<CorrectionForm>(() => correctionFormOf(line));
  const [error, setError] = useState<Message | null>(null);
  /** The refused correction names the line's materials: beside its material, or on the list. */
  const [materialFailure, setMaterialFailure] = useState<MaterialFailure | null>(null);
  /** A correction was tried: the fields still empty are marked too. */
  const [attempted, setAttempted] = useState(false);

  const close = () => {
    setMode(null);
    setReason('');
    setError(null);
    setMaterialFailure(null);
    setAttempted(false);
  };

  /** Anything typed answers the refusal: it goes away (what was typed stays). */
  const setForm = (next: CorrectionForm) => {
    setFormState(next);
    setMaterialFailure(null);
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
    setFormState(correctionFormOf(line));
    setError(null);
    setMaterialFailure(null);
    setAttempted(false);
    setMode('correct');
  };

  /** A failed save keeps everything typed; a materials refusal shows beside its material. */
  const submitCorrection = async () => {
    setAttempted(true);
    setError(null);
    const failure = await review.correct(update, line, form);
    if (!failure) {
      close();
      return;
    }
    if (failure.material) setMaterialFailure(failure.material);
    else setError(failure.message);
  };

  return {
    mode,
    reason,
    form,
    error,
    materialFailure,
    attempted,
    setReason,
    setForm,
    close,
    startDecision,
    submitDecision,
    startCorrection,
    submitCorrection,
  };
}

export type LineActionsState = ReturnType<typeof useLineActions>;
