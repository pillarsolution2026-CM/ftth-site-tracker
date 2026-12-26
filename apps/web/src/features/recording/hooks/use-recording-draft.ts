'use client';

import { useCallback, useState } from 'react';
import type { CatalogItem, ClientWarning, LinePart, LinePerformer, WorkType } from '@ftth/shared';
import {
  addLine,
  chooseFeature,
  choosePlanning,
  chooseWorkType,
  emptyDraft,
  isCalendarDay,
  nextPerformer,
  patchLine,
  removeLine,
  setPerformer,
  setWorkDate,
  workDateOf,
  type DraftLine,
  type RecordingDraft,
} from '../model/recording-draft';
import { setCommonPart, setLinePart, shareCommonPart } from '../model/part-draft';
import { acknowledge } from '../model/recording-rules';

/** The form state (what is recorded, on what, by whom) and the actions that change it. */
export function useRecordingDraft(catalog: readonly CatalogItem[], today: string) {
  const [draft, setDraft] = useState<RecordingDraft>(() => emptyDraft());
  /** Rows dropped by the last date change (contractors not yet registered that day). */
  const [dropped, setDropped] = useState(0);

  const update = useCallback(
    (change: (current: RecordingDraft) => RecordingDraft) => setDraft(change),
    [],
  );

  return {
    draft,
    dropped,
    pickFeature: (feature: { id: string; code: string | null }) => {
      setDropped(0);
      update((current) => chooseFeature(current, feature));
    },
    pickPlanning: () => {
      setDropped(0);
      update(choosePlanning);
    },
    chooseWorkType: (workType: WorkType) => update((current) => chooseWorkType(current, workType)),
    addLine: (item: CatalogItem) =>
      update((current) => {
        const performer = nextPerformer(current, item, workDateOf(current, today));
        return performer ? addLine(current, item, performer) : current;
      }),
    removeLine: (key: string) => update((current) => removeLine(current, key)),
    setPerformer: (key: string, performer: LinePerformer) =>
      update((current) => setPerformer(current, key, performer)),
    patchLine: (key: string, patch: Partial<DraftLine>) =>
      update((current) => patchLine(current, key, patch)),
    setWorkDate: (day: string) => {
      // A half-typed date arrives as '' from the date field: it changes nothing.
      if (!isCalendarDay(day)) return;
      const next = setWorkDate(draft, day, today, catalog);
      setDropped(next.dropped);
      setDraft(next.draft);
    },
    /** ADR-097: the part every line takes unless it has its own. */
    setPart: (part: LinePart | null) => update((current) => setCommonPart(current, part)),
    setLinePart: (key: string, part: LinePart | null) =>
      update((current) => setLinePart(current, key, part)),
    shareLinePart: (key: string) => update((current) => shareCommonPart(current, key)),
    setLabel: (label: string) => update((current) => ({ ...current, label })),
    setNote: (note: string) => update((current) => ({ ...current, note })),
    acknowledge: (warnings: readonly ClientWarning[]) =>
      update((current) => acknowledge(current, warnings)),
    /** A refused save opened for editing: its draft replaces the (empty) form. */
    load: (loaded: RecordingDraft) => {
      setDropped(0);
      setDraft(loaded);
    },
    /** A new recording on the same drawing; the work date stays as it was. */
    reset: () => {
      setDropped(0);
      setDraft((current) => emptyDraft(current.workDate));
    },
  };
}

export type RecordingDraftState = ReturnType<typeof useRecordingDraft>;
