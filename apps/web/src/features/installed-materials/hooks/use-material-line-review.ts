'use client';

import { useState } from 'react';
import type { InstalledMaterial, LineReviewDecision } from '@ftth/shared';
import { reasonNeeded, type Message } from '../model/installed-materials-model';
import type { InstalledMaterialsController } from './use-installed-materials';

/** Form state of one material line's decision: the open action, its reason and its error. */
export function useMaterialLineReview(
  controller: InstalledMaterialsController,
  line: InstalledMaterial,
) {
  const [mode, setMode] = useState<LineReviewDecision | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<Message | null>(null);

  const close = () => {
    setMode(null);
    setReason('');
    setError(null);
  };

  /** Approve of a pending line needs nothing to explain; the rest open the reason field. */
  const start = async (decision: LineReviewDecision) => {
    setError(null);
    if (reasonNeeded(decision, line.status)) {
      setMode(decision);
      setReason('');
      return;
    }
    const failure = await controller.decide(line, decision, '');
    if (failure) setError(failure);
  };

  const submit = async () => {
    if (mode === null) return;
    const failure = await controller.decide(line, mode, reason);
    if (failure) setError(failure);
    else close();
  };

  return { mode, reason, error, setReason, close, start, submit };
}
