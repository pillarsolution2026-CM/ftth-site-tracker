'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CadMappingInput, CadOutlier } from '@ftth/shared';
import { errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { useCreateDesignRevision } from '@/features/design-revisions/api/queries';
import { useMapping, useSaveMapping } from '../api/queries';
import { eraseItems, getOutliers } from '../api/mapping-api';
import { pendingOutliers, readAcknowledged, writeAcknowledged } from '../model/outliers';
import { mappingErrorKey, needsReload } from '../model/mapping-errors';

/** Server state and actions of the mapping screen: view, save (PUT) and build revision (POST). */
export function useMappingScreen(projectId: string, cadFileId: string) {
  const { locale } = useI18n();
  const router = useRouter();
  const { can } = useProject();
  const canRead = can('cad_files:read');
  const view = useMapping(projectId, cadFileId, canRead);
  const save = useSaveMapping(projectId, cadFileId);
  const create = useCreateDesignRevision(projectId);
  // Bumped on reload so the editor starts again from the freshly read mapping.
  const [reloadCount, setReloadCount] = useState(0);
  // «قبل الحفظ»: the save waits for the owner's answer about read problems that break a build.
  const [warning, setWarning] = useState<{ input: CadMappingInput; items: CadOutlier[] } | null>(
    null,
  );
  const [answering, setAnswering] = useState(false);
  const waiting = useRef<((version: number | null) => void) | null>(null);

  const doSave = async (input: CadMappingInput): Promise<number | null> => {
    create.reset();
    try {
      return (await save.mutateAsync(input)).version;
    } catch {
      return null;
    }
  };
  const answer = (version: number | null) => {
    waiting.current?.(version);
    waiting.current = null;
    setWarning(null);
  };

  const error = save.error ?? create.error;
  const code = error ? errorCodeOf(error) : null;
  const reason = error ? errorReasonOf(error) : null;

  return {
    canRead,
    canWrite: can('cad_files:write'),
    canBuild: can('design:write'),
    view: view.data ?? null,
    loadErrorCode: view.error ? errorCodeOf(view.error) : null,
    reloadCount,
    saving: save.isPending,
    building: create.isPending,
    errorKey: code ? mappingErrorKey(code, reason) : null,
    offerReload: code ? needsReload(code, reason) : false,
    /**
     * Resolves with the saved version, or null when the save failed (the error is shown) or the
     * owner chose to fix the file in CAD first. Read problems that break a build are asked first.
     */
    save: async (input: CadMappingInput): Promise<number | null> => {
      let items: CadOutlier[] = [];
      try {
        items = pendingOutliers(
          (await getOutliers(projectId, cadFileId)).items,
          readAcknowledged(cadFileId),
        );
      } catch {
        items = []; // the check must never block saving
      }
      if (items.length === 0) return doSave(input);
      return new Promise((resolve) => {
        waiting.current = resolve;
        setWarning({ input, items });
      });
    },
    warning: warning ? { items: warning.items, unit: warning.input.drawingUnit } : null,
    answering,
    /** «هصلّحها بنفسي في الأوتوكاد»: nothing is saved. */
    fixInCad: () => answer(null),
    /** «تجاهل وكمّل»: strays are erased (corrections), far base points accepted, then saved. */
    ignoreAndSave: async () => {
      if (!warning) return;
      setAnswering(true);
      try {
        const strays = warning.items.filter((i) => i.kind === 'stray').map((i) => i.handle);
        if (strays.length > 0) await eraseItems(projectId, cadFileId, strays);
        const accepted = new Set(readAcknowledged(cadFileId));
        for (const item of warning.items) if (item.kind === 'far_base') accepted.add(item.handle);
        writeAcknowledged(cadFileId, accepted);
        answer(await doSave(warning.input));
      } catch {
        answer(null);
      } finally {
        setAnswering(false);
      }
    },
    /** Queues the build with the saved version and opens the new revision. */
    build: async (mappingVersion: number): Promise<void> => {
      save.reset();
      try {
        const revision = await create.mutateAsync({ cadFileId, mappingVersion });
        router.push(`/${locale}/projects/${projectId}/design-revisions/${revision.id}`);
      } catch {
        // shown through errorKey
      }
    },
    reload: async () => {
      save.reset();
      create.reset();
      await view.refetch();
      setReloadCount((count) => count + 1);
    },
  };
}
