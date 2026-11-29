'use client';

import { useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CertificateDocumentType } from '@ftth/shared';
import { errorCodeOf } from '@/shared/api/bff-client';
import {
  documentFileProblem,
  type DocumentFileProblem,
} from '@/features/certificates/model/certificate-documents';
import { getDocumentTemplates, uploadDocumentTemplate } from '../api/document-templates-api';

const templatesKey = (contractId: string) => ['admin', 'document-templates', contractId] as const;

/** The contract's three Word document templates: read them, and (admin) upload / replace one. */
export function useDocumentTemplates(contractId: string) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: templatesKey(contractId),
    queryFn: () => getDocumentTemplates(contractId),
  });
  const upload = useMutation({
    mutationFn: (input: {
      type: CertificateDocumentType;
      file: File;
      onProgress: (fraction: number) => void;
    }) =>
      uploadDocumentTemplate(contractId, input.type, input.file, { onProgress: input.onProgress }),
    onSuccess: () => client.invalidateQueries({ queryKey: templatesKey(contractId) }),
  });
  const [progress, setProgress] = useState<{
    type: CertificateDocumentType;
    fraction: number;
  } | null>(null);
  const [problem, setProblem] = useState<DocumentFileProblem>(null);

  const onFileChange =
    (type: CertificateDocumentType) => (event: ChangeEvent<HTMLInputElement>) => {
      const input = event.target;
      const file = input.files?.[0];
      if (!file) return;
      const found = documentFileProblem(file);
      setProblem(found);
      if (found) {
        input.value = '';
        return;
      }
      upload.reset();
      setProgress({ type, fraction: 0 });
      upload.mutate(
        { type, file, onProgress: (fraction) => setProgress({ type, fraction }) },
        {
          onSettled: () => {
            setProgress(null);
            input.value = '';
          },
        },
      );
    };

  const error = query.error ?? upload.error;
  return {
    templates: query.data?.templates ?? null,
    loading: query.isPending,
    errorCode: error ? errorCodeOf(error) : null,
    uploading: upload.isPending,
    progress,
    problem,
    onFileChange,
  };
}
