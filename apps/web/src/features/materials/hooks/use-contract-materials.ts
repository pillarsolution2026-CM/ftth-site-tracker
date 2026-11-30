'use client';

import { useState, type ChangeEvent } from 'react';
import { errorCodeOf } from '@/shared/api/bff-client';
import {
  useContractMaterialsQuery,
  useDeleteMaterialsSheet,
  useUploadMaterialsSheet,
} from '../api/queries';
import { sheetFileProblem, sheetProblemsOf } from '../model/materials-model';
import { useChoiceActions } from './use-choice-actions';

/** The contract's materials card: which list is in force, upload / remove the sheet, the choices. */
export function useContractMaterials(contractId: string) {
  const query = useContractMaterialsQuery(contractId);
  const upload = useUploadMaterialsSheet(contractId);
  const remove = useDeleteMaterialsSheet(contractId);
  const choice = useChoiceActions();
  const [progress, setProgress] = useState<number | null>(null);
  const [fileProblem, setFileProblem] = useState<'type' | 'size' | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    const found = sheetFileProblem(file);
    setFileProblem(found);
    if (found) {
      input.value = '';
      return;
    }
    upload.reset();
    setProgress(0);
    upload.mutate(
      { file, onProgress: setProgress },
      {
        onSettled: () => {
          setProgress(null);
          input.value = '';
        },
      },
    );
  };

  const rows = query.data?.rows ?? [];
  const failure = query.error ?? upload.error ?? remove.error;
  const problems = upload.error ? sheetProblemsOf(upload.error) : null;
  return {
    loading: query.isPending,
    sheet: query.data?.sheet ?? null,
    rows,
    warningCount: rows.filter((row) => row.warning !== null).length,
    knownMains: query.data?.knownMains ?? [],
    errorCode: failure && !problems ? errorCodeOf(failure) : null,
    problems,
    fileProblem,
    uploading: upload.isPending,
    progress,
    onFileChange,
    confirmingRemove,
    removePending: remove.isPending,
    askRemove: () => setConfirmingRemove(true),
    cancelRemove: () => setConfirmingRemove(false),
    confirmRemove: () => {
      remove.reset();
      remove.mutate(undefined, { onSuccess: () => setConfirmingRemove(false) });
    },
    choice,
  };
}

export type ContractMaterialsModel = ReturnType<typeof useContractMaterials>;
