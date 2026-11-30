import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ReviewUpdateMaterialsRequest,
  SaveUpdateMaterialsRequest,
  UpdateMaterialsResponse,
} from '@ftth/shared';
import { updatesKey } from '@/features/execution-updates/api/queries';
import {
  getCabinetWarnings,
  getUpdateMaterials,
  reviewUpdateMaterials,
  saveUpdateMaterials,
} from './installed-materials-api';
import { cabinetWarningsKey, materialsRootKey, updateMaterialsKey } from './keys';

/** Fetched only when the card is expanded. */
export function useUpdateMaterials(projectId: string, updateId: string, enabled: boolean) {
  return useQuery({
    retry: false,
    enabled,
    queryKey: updateMaterialsKey(projectId, updateId),
    queryFn: () => getUpdateMaterials(projectId, updateId),
  });
}

/**
 * After any attempt (also a refused one) the materials of every update, the cabinet warnings and
 * the updates list (counts) are re-read, so a stale state shows fresh.
 */
function useRefreshAll(projectId: string) {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: materialsRootKey(projectId) }),
      client.invalidateQueries({ queryKey: updatesKey(projectId) }),
    ]);
}

export function useSaveMaterials(projectId: string, updateId: string) {
  const client = useQueryClient();
  const refresh = useRefreshAll(projectId);
  return useMutation({
    retry: false,
    mutationFn: (body: SaveUpdateMaterialsRequest) =>
      saveUpdateMaterials(projectId, updateId, body),
    onSuccess: (data: UpdateMaterialsResponse) =>
      client.setQueryData(updateMaterialsKey(projectId, updateId), data),
    onSettled: refresh,
  });
}

export function useReviewMaterials(projectId: string, updateId: string) {
  const client = useQueryClient();
  const refresh = useRefreshAll(projectId);
  return useMutation({
    retry: false,
    mutationFn: (body: ReviewUpdateMaterialsRequest) =>
      reviewUpdateMaterials(projectId, updateId, body),
    onSuccess: (data: UpdateMaterialsResponse) =>
      client.setQueryData(updateMaterialsKey(projectId, updateId), data),
    onSettled: refresh,
  });
}

export function useCabinetWarnings(projectId: string, enabled: boolean) {
  return useQuery({
    retry: false,
    enabled,
    queryKey: cabinetWarningsKey(projectId),
    queryFn: () => getCabinetWarnings(projectId),
  });
}
