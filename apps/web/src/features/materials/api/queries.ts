import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SetBaseMaterialRequest, SetMaterialChoiceRequest } from '@ftth/shared';
import {
  deleteMaterialsSheet,
  getContractMaterials,
  getMaterialsAdmin,
  setBaseMaterial,
  setMaterialChoice,
  uploadMaterialsSheet,
} from './materials-api';

/** Every materials query starts with this key, so one invalidation refreshes all lists. */
export const materialsKey = ['materials'] as const;
export const materialsAdminKey = [...materialsKey, 'admin'] as const;
export const contractMaterialsKey = (contractId: string) =>
  [...materialsKey, 'contract', contractId] as const;

export function useMaterialsAdminQuery(enabled = true) {
  return useQuery({
    queryKey: materialsAdminKey,
    queryFn: getMaterialsAdmin,
    enabled,
    retry: false,
  });
}

export function useContractMaterialsQuery(contractId: string) {
  return useQuery({
    queryKey: contractMaterialsKey(contractId),
    queryFn: () => getContractMaterials(contractId),
    retry: false,
  });
}

/** A choice holds for every list and contract: a save or a failure refreshes them all. */
export function useSetMaterialChoice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SetMaterialChoiceRequest) => setMaterialChoice(body),
    onSettled: () => client.invalidateQueries({ queryKey: materialsKey }),
  });
}

export function useSetBaseMaterial() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SetBaseMaterialRequest) => setBaseMaterial(body),
    onSettled: () => client.invalidateQueries({ queryKey: materialsKey }),
  });
}

export function useUploadMaterialsSheet(contractId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { file: File; onProgress: (fraction: number) => void }) =>
      uploadMaterialsSheet(contractId, input.file, { onProgress: input.onProgress }),
    onSuccess: () => client.invalidateQueries({ queryKey: materialsKey }),
  });
}

export function useDeleteMaterialsSheet(contractId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => deleteMaterialsSheet(contractId),
    onSuccess: () => client.invalidateQueries({ queryKey: materialsKey }),
  });
}
