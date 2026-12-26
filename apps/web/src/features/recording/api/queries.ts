import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RecordingApi } from './recording-api';

export const bundleRootKey = (projectId: string) => ['recording-bundle', projectId] as const;

/**
 * The offline bundle of the picked drawing (`null`: the server picks the General published
 * last). It carries what the phone reads: drawings, features, catalog, groups, materials,
 * As-Built state and settings. A supervisor's reach is his sites (ADR-054).
 */
export function useRecordingBundleQuery(
  api: RecordingApi,
  projectId: string,
  drawingId: string | null,
) {
  return useQuery({
    retry: false,
    // Quantities left must be the server's of now; a window focus must not swap the bundle under
    // a half-filled form, so only an explicit refetch (after a save) renews it.
    refetchOnWindowFocus: false,
    queryKey: [...bundleRootKey(projectId), drawingId],
    queryFn: () => api.bootstrap(projectId, drawingId),
    placeholderData: keepPreviousData,
  });
}

/** Marks every bundle of the project stale and reads the shown one again. */
export function useRefreshBundle(projectId: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: bundleRootKey(projectId) });
}

/**
 * The drawing under the picked revision (owner 2026-12-20: the element map looks like the CAD
 * screen). Several MB, read once per revision; a missing view (404) leaves the map without it.
 */
export function useRevisionViewQuery(
  api: RecordingApi,
  projectId: string,
  revisionId: string | null,
) {
  return useQuery({
    retry: false,
    refetchOnWindowFocus: false,
    enabled: revisionId !== null,
    queryKey: ['recording-view', projectId, revisionId],
    queryFn: () => api.revisionView(projectId, revisionId ?? ''),
    staleTime: Infinity,
    gcTime: 5 * 60_000,
  });
}

export const stateRootKey = (projectId: string) => ['recording-state', projectId] as const;

/**
 * ADR-097: the drawing with everything recorded on it. It only adds to the page (what is left,
 * the ticks, the executed stretches): when it cannot be read the page records as before, so there
 * is no retry and no error shown. Never kept from another drawing.
 */
export function useDrawingStateQuery(
  api: RecordingApi,
  projectId: string,
  drawingId: string | null,
) {
  return useQuery({
    retry: false,
    refetchOnWindowFocus: false,
    enabled: drawingId !== null,
    queryKey: [...stateRootKey(projectId), drawingId],
    queryFn: () => api.drawingState(projectId, drawingId ?? ''),
  });
}

/** Marks the state of every drawing of the project stale and reads the shown one again. */
export function useRefreshState(projectId: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: stateRootKey(projectId) });
}
