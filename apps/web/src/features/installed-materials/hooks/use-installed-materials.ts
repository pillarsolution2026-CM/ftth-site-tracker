'use client';

import { useState } from 'react';
import type { InstalledMaterial, LineReviewDecision } from '@ftth/shared';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useReviewMaterials, useSaveMaterials, useUpdateMaterials } from '../api/queries';
import {
  activeDrafts,
  approveAllRequest,
  buildSave,
  decisionRequest,
  draftOfOffered,
  editableDrafts,
  failureOf,
  prefillQuantity,
  rebaseDrafts,
  reasonNeeded,
  type Failure,
  type MaterialDraft,
  type Message,
} from '../model/installed-materials-model';

interface EditState {
  drafts: MaterialDraft[];
  /** The version the typed values were based on: the save is refused when it moved. */
  baseVersion: number;
  attempted: boolean;
  /** The refused save: shown beside its line (by draft key) or on top. */
  failure: (Failure & { draftKey: string | null }) | null;
  /** The latest version was loaded and the typed values were kept. */
  reloaded: boolean;
}

/**
 * State of the materials section of one update: expanded or not, the typed edit (kept when the
 * card is collapsed and when a save fails) and the review requests.
 */
export function useInstalledMaterials(projectId: string, updateId: string) {
  const [expanded, setExpanded] = useState(false);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [reviewError, setReviewError] = useState<Message | null>(null);
  const query = useUpdateMaterials(projectId, updateId, expanded);
  const save = useSaveMaterials(projectId, updateId);
  const review = useReviewMaterials(projectId, updateId);
  const data = query.data;

  const patchEdit = (patch: Partial<EditState>) =>
    setEdit((current) => (current ? { ...current, ...patch } : current));
  const changeDrafts = (change: (drafts: MaterialDraft[]) => MaterialDraft[]) =>
    setEdit((current) => (current ? { ...current, drafts: change(current.drafts) } : current));

  return {
    expanded,
    toggle: () => setExpanded((value) => !value),
    data,
    loading: expanded && query.isPending,
    errorCode: query.error ? errorCodeOf(query.error) : null,
    edit,
    busy: save.isPending || review.isPending,
    reviewError,

    startEdit: () => {
      if (!data) return;
      setEdit({
        drafts: editableDrafts(data.lines),
        baseVersion: data.version,
        attempted: false,
        failure: null,
        reloaded: false,
      });
    },
    cancelEdit: () => setEdit(null),
    change: (key: string, patch: Partial<MaterialDraft>) => {
      changeDrafts((drafts) =>
        drafts.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)),
      );
      setEdit((current) =>
        current?.failure?.draftKey === key ? { ...current, failure: null } : current,
      );
    },
    remove: (key: string) =>
      changeDrafts((drafts) =>
        drafts.flatMap((draft) =>
          draft.key !== key ? [draft] : draft.id === null ? [] : [{ ...draft, removed: true }],
        ),
      ),
    add: (offeredIndex: number) => {
      const offered = data?.offered[offeredIndex];
      if (!data || !offered || !edit) return;
      changeDrafts((drafts) => [
        ...drafts,
        draftOfOffered(offered, prefillQuantity(offered, data, drafts)),
      ]);
    },

    /** Sends every editable line; true when saved. A refusal stays beside its line. */
    submit: async (): Promise<boolean> => {
      if (!data || !edit) return false;
      patchEdit({ attempted: true });
      const built = buildSave(edit.baseVersion, edit.drafts, data.hasCabinet);
      if (!built.ok) return false;
      try {
        await save.mutateAsync(built.request);
        setEdit(null);
        return true;
      } catch (caught) {
        const failure = failureOf(caught);
        const draft = failure.index === null ? undefined : built.sent[failure.index];
        patchEdit({ failure: { ...failure, draftKey: draft?.key ?? null }, reloaded: false });
        return false;
      }
    },

    /** Loads the latest version and keeps what was typed. */
    reload: async () => {
      const result = await query.refetch();
      const latest = result.data;
      if (!latest) return;
      setEdit((current) =>
        current
          ? {
              ...current,
              drafts: rebaseDrafts(current.drafts, latest.lines),
              baseVersion: latest.version,
              failure: null,
              reloaded: true,
            }
          : current,
      );
    },

    /** One decision; resolves with an error message or null. */
    decide: async (
      line: InstalledMaterial,
      decision: LineReviewDecision,
      reason: string,
    ): Promise<Message | null> => {
      if (!data) return null;
      if (reasonNeeded(decision, line.status) && reason.trim() === '') {
        return { key: 'updatesList.review.reasonRequired' };
      }
      setReviewError(null);
      try {
        await review.mutateAsync(decisionRequest(data.version, line, decision, reason));
        return null;
      } catch (caught) {
        return failureOf(caught).message;
      }
    },
    approveAll: async () => {
      const request = data ? approveAllRequest(data) : null;
      if (!request) return;
      setReviewError(null);
      try {
        await review.mutateAsync(request);
      } catch (caught) {
        setReviewError(failureOf(caught).message);
      }
    },
    activeCount: edit ? activeDrafts(edit.drafts).length : 0,
  };
}

export type InstalledMaterialsController = ReturnType<typeof useInstalledMaterials>;
