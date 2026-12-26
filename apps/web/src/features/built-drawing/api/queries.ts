import { useQuery } from '@tanstack/react-query';
import { getDrawingView } from '@/features/design-revisions/api/design-revisions-api';
import { asBuiltKey } from '@/features/asbuilt-review/api/queries';
import { getDrawingState, listBuiltDrawings } from './built-drawing-api';

export function useBuiltDrawingList(projectId: string, enabled: boolean) {
  return useQuery({
    retry: false,
    enabled,
    queryKey: [...asBuiltKey(projectId), 'drawings'],
    queryFn: () => listBuiltDrawings(projectId),
  });
}

export function useDrawingState(projectId: string, drawingId: string | null) {
  return useQuery({
    retry: false,
    enabled: drawingId !== null,
    queryKey: [...asBuiltKey(projectId), 'drawing-state', drawingId],
    queryFn: () => getDrawingState(projectId, drawingId ?? ''),
  });
}

/**
 * The original drawing's flattened view (ADR-039, several MB; the CAD screens use the same file).
 * A view that cannot be read leaves the elements alone: no retry, no refetch on focus.
 */
export function useOriginalView(projectId: string, cadFileId: string | null) {
  return useQuery({
    retry: false,
    refetchOnWindowFocus: false,
    enabled: cadFileId !== null,
    queryKey: ['built-drawing-view', projectId, cadFileId],
    queryFn: () => getDrawingView(projectId, cadFileId ?? ''),
    staleTime: Infinity,
    gcTime: 5 * 60_000,
  });
}
