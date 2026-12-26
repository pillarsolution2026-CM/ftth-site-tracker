'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorCodeOf } from '@/shared/api/bff-client';
import { getCertificateNumbers, saveCertificateNumbers } from '../api/certificate-numbers-api';
import { certificatesKey } from '../api/queries';

/** The As-Built numbers of the certificate (ADR-097); a save refetches everything of it. */
export function useCertificateNumbers(projectId: string, certificateId: string, enabled: boolean) {
  const client = useQueryClient();
  const query = useQuery({
    enabled,
    retry: false,
    queryKey: [...certificatesKey(projectId), 'numbers', certificateId],
    queryFn: () => getCertificateNumbers(projectId, certificateId),
  });
  const save = useMutation({
    mutationFn: (input: {
      numbers: { featureId: string; number: number }[];
      expectedVersion: number;
    }) => saveCertificateNumbers(projectId, certificateId, input),
    onSuccess: () => client.invalidateQueries({ queryKey: certificatesKey(projectId) }),
  });
  return {
    loading: enabled && query.isPending,
    data: query.data ?? null,
    loadErrorCode: query.error ? errorCodeOf(query.error) : null,
    save,
    reload: () => client.invalidateQueries({ queryKey: certificatesKey(projectId) }),
  };
}
