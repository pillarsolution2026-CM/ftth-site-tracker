'use client';

import { useState } from 'react';
import { errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { useBuiltDrawingList } from '@/features/built-drawing/api/queries';
import { asBuiltExportFileUrl } from '../api/asbuilt-api';
import { useAsBuiltExports, useRequestAsBuiltExport } from '../api/queries';
import { exportErrorKey, isExportRunning } from '../model/review-model';

/**
 * Export panel state: the list (polled while running), the published drawings to choose from, the
 * request and the file URLs. The choice starts on the drawing open in the drawing tab; until the
 * user picks another, a change of that drawing moves it.
 */
export function useExports(projectId: string, openDrawingId: string | null = null) {
  const { can } = useProject();
  const canExport = can('asbuilt:export');
  const query = useAsBuiltExports(projectId, canExport);
  const request = useRequestAsBuiltExport(projectId);
  const drawingsQuery = useBuiltDrawingList(projectId, canExport && can('asbuilt:read'));
  const drawings = drawingsQuery.data?.items ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const known = (id: string | null) =>
    id !== null && drawings.some((item) => item.drawingId === id);
  const drawingId = known(picked)
    ? picked
    : known(openDrawingId)
      ? openDrawingId
      : (drawings[0]?.drawingId ?? null);
  const items = query.data?.items ?? null;
  const error = request.error ?? query.error;
  return {
    canExport,
    items,
    drawings,
    drawingId,
    pickDrawing: setPicked,
    running: items?.some((item) => isExportRunning(item.status)) ?? false,
    requesting: request.isPending,
    errorKey: error ? exportErrorKey(errorCodeOf(error), errorReasonOf(error)) : null,
    requestExport: () => request.mutate(drawingId),
    fileUrl: (id: string) => asBuiltExportFileUrl(projectId, id),
  };
}
