'use client';

import { useState } from 'react';
import type { MessageKey } from '@ftth/i18n';
import { isVersionChanged, certificateErrorKey } from '../model/certificate-model';
import { proposedBaseline } from '../model/numbers-model';
import { useCertificateNumbers } from './use-certificate-numbers';
import { useNumberRows } from './use-number-rows';

/** The numbering section: the rows with the user's edits, the save and what went wrong. */
export function useNumbering(
  projectId: string,
  certificateId: string,
  version: number,
  editable: boolean,
) {
  const numbers = useCertificateNumbers(projectId, certificateId, true);
  const rows = useNumberRows(numbers.data?.rows ?? null, proposedBaseline);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [versionChanged, setVersionChanged] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = () => {
    if (!editable || rows.invalid.length > 0) return;
    setErrorKey(null);
    setVersionChanged(false);
    setSaved(false);
    numbers.save.mutate(
      { numbers: rows.edits, expectedVersion: version },
      {
        onSuccess: () => {
          rows.clear();
          setSaved(true);
        },
        onError: (error) => {
          setVersionChanged(isVersionChanged(error));
          setErrorKey(certificateErrorKey(error));
        },
      },
    );
  };
  const reload = () => {
    setErrorKey(null);
    setVersionChanged(false);
    rows.clear();
    void numbers.reload();
  };
  return {
    loading: numbers.loading,
    loadErrorCode: numbers.loadErrorCode,
    rows,
    saving: numbers.save.isPending,
    save,
    saved,
    errorKey,
    versionChanged,
    reload,
    /** Anything typed that is not saved yet. */
    dirty: rows.changed,
    canSave: editable && rows.invalid.length === 0 && !numbers.save.isPending,
  };
}
