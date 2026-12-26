import { useQuery } from '@tanstack/react-query';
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
