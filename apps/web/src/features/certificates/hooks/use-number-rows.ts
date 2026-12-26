'use client';

import { useState } from 'react';
import { withNumberTyped, type CertificateNumberRow } from '@ftth/shared';
import { numberEdits, parseNumber, resetToProposed, swappedWith } from '../model/numbers-model';

const without = (record: Record<string, string>, key: string): Record<string, string> =>
  Object.fromEntries(Object.entries(record).filter(([id]) => id !== key));

/**
 * The rows of the numbering with the user's edits on top. Typing a number another element of the
 * same sequence holds swaps the two and says so; «back to the proposed order» restores the system's.
 * `baseline` is what an edit is measured against (the proposal on a draft, the frozen number of the
 * previous version in a revision).
 */
export function useNumberRows(
  server: readonly CertificateNumberRow[] | null,
  baseline: (row: CertificateNumberRow) => number,
) {
  const [edited, setEdited] = useState<CertificateNumberRow[] | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [swapped, setSwapped] = useState<{ code: string } | null>(null);
  // The rows as they were when this field was entered: «12» swaps with 12 alone, not with 1 first.
  const [entered, setEntered] = useState<{
    featureId: string;
    rows: CertificateNumberRow[];
  } | null>(null);
  const rows = edited ?? (server === null ? [] : [...server]);

  const type = (featureId: string, text: string) => {
    const before = entered?.featureId === featureId ? entered.rows : rows;
    setEntered({ featureId, rows: before });
    setTyped((current) => ({ ...current, [featureId]: text }));
    const number = parseNumber(text);
    if (number === null) return;
    const after = withNumberTyped(before, featureId, number);
    const other = swappedWith(before, after, featureId);
    setEdited(after);
    setSwapped(other ? { code: other.planCode ?? other.code } : null);
    if (other) {
      setTyped((current) => without(current, other.featureId));
    }
  };
  const settle = (featureId: string) => {
    setEntered(null);
    setTyped((current) => without(current, featureId));
  };
  const reset = () => {
    setEdited(resetToProposed(rows));
    setEntered(null);
    setTyped({});
    setSwapped(null);
  };
  const clear = () => {
    setEdited(null);
    setEntered(null);
    setTyped({});
    setSwapped(null);
  };
  const invalid = Object.entries(typed)
    .filter(([, text]) => parseNumber(text) === null)
    .map(([featureId]) => featureId);
  return {
    rows,
    typed,
    swapped,
    invalid,
    changed: edited !== null,
    edits: numberEdits(rows, baseline),
    type,
    settle,
    reset,
    clear,
  };
}
