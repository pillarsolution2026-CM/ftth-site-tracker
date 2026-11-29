'use client';

import { useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CertificateDocumentType } from '@ftth/shared';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import {
  downloadDocument,
  freezeDocumentPdf,
  getCertificateDocuments,
  uploadEditedDocument,
} from '../api/certificate-documents-api';
import {
  documentErrorOf,
  documentFileName,
  documentFileProblem,
  type DocumentError,
  type DocumentFileProblem,
} from '../model/certificate-documents';

export type DocumentAction = 'docx' | 'pdf' | 'upload' | 'freeze';

/** The Word / PDF documents of one issued certificate version (ADR-064). */
export function useCertificateDocuments(
  projectId: string,
  certificateId: string,
  version: number,
  number: string,
) {
  const client = useQueryClient();
  const { can } = useProject();
  const canRead = can('certificates:read');
  const canWrite = can('certificates:write');
  const key = ['certificates', projectId, 'documents', certificateId, version] as const;
  const query = useQuery({
    enabled: canRead,
    retry: false,
    queryKey: key,
    queryFn: () => getCertificateDocuments(projectId, certificateId, version),
  });
  const refresh = () => client.invalidateQueries({ queryKey: key });

  const download = useMutation({
    mutationFn: (input: { type: CertificateDocumentType; extension: 'docx' | 'pdf' }) =>
      downloadDocument(
        projectId,
        certificateId,
        input.type,
        input.extension,
        version,
        documentFileName(input.type, number, version, input.extension),
      ),
  });
  const upload = useMutation({
    mutationFn: (input: { type: CertificateDocumentType; file: File }) =>
      uploadEditedDocument(projectId, certificateId, input.type, version, input.file),
    onSuccess: refresh,
  });
  const freeze = useMutation({
    mutationFn: (type: CertificateDocumentType) =>
      freezeDocumentPdf(projectId, certificateId, type, version),
    onSuccess: refresh,
  });

  const [error, setError] = useState<DocumentError | null>(null);
  const [problem, setProblem] = useState<DocumentFileProblem>(null);
  const [busy, setBusy] = useState<{
    type: CertificateDocumentType;
    action: DocumentAction;
  } | null>(null);
  const [confirming, setConfirming] = useState<CertificateDocumentType | null>(null);

  const begin = (type: CertificateDocumentType, action: DocumentAction) => {
    setError(null);
    setProblem(null);
    setBusy({ type, action });
  };
  const callbacks = (after?: () => void) => ({
    onError: (e: unknown) => setError(documentErrorOf(e)),
    onSettled: () => {
      setBusy(null);
      after?.();
    },
  });

  const downloadFile = (type: CertificateDocumentType, extension: 'docx' | 'pdf') => {
    begin(type, extension);
    download.mutate({ type, extension }, callbacks());
  };

  const onFileChange =
    (type: CertificateDocumentType) => (event: ChangeEvent<HTMLInputElement>) => {
      const input = event.target;
      const file = input.files?.[0];
      if (!file) return;
      const found = documentFileProblem(file);
      setError(null);
      setProblem(found);
      if (found) {
        input.value = '';
        return;
      }
      begin(type, 'upload');
      upload.mutate(
        { type, file },
        callbacks(() => {
          input.value = '';
        }),
      );
    };

  const confirmFreeze = (type: CertificateDocumentType) => {
    setConfirming(null);
    begin(type, 'freeze');
    freeze.mutate(type, callbacks());
  };

  return {
    canWrite,
    loading: canRead && query.isPending,
    documents: query.data?.documents ?? [],
    loadErrorCode: query.error ? errorCodeOf(query.error) : null,
    error,
    problem,
    busy,
    confirming,
    askFreeze: (type: CertificateDocumentType) => setConfirming(type),
    cancelFreeze: () => setConfirming(null),
    confirmFreeze,
    downloadFile,
    onFileChange,
  };
}
