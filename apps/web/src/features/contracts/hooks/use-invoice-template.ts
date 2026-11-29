'use client';

import { useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorCodeOf } from '@/shared/api/bff-client';
import { getInvoiceTemplate, uploadInvoiceTemplate } from '../api/invoice-template-api';
import { templateFileProblem, type TemplateFileProblem } from '../model/invoice-template';

const templateKey = (contractId: string) => ['admin', 'invoice-template', contractId] as const;

/** The contract's client invoice template: read it, and (admin) upload / replace it. */
export function useInvoiceTemplate(contractId: string) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: templateKey(contractId),
    queryFn: () => getInvoiceTemplate(contractId),
  });
  const upload = useMutation({
    mutationFn: (input: { file: File; onProgress: (fraction: number) => void }) =>
      uploadInvoiceTemplate(contractId, input.file, { onProgress: input.onProgress }),
    onSuccess: () => client.invalidateQueries({ queryKey: templateKey(contractId) }),
  });
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<TemplateFileProblem>(null);

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    const found = templateFileProblem(file);
    setProblem(found);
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

  const error = query.error ?? upload.error;
  return {
    template: query.data?.template ?? null,
    loading: query.isPending,
    errorCode: error ? errorCodeOf(error) : null,
    uploading: upload.isPending,
    progress,
    problem,
    onFileChange,
  };
}
