'use client';

import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { useContractorCertificateList } from '../api/queries';

export function useContractorCertificates(projectId: string) {
  const { can } = useProject();
  const canRead = can('certificates:read');
  const query = useContractorCertificateList(projectId, canRead);
  return {
    canRead,
    canWrite: can('certificates:write'),
    items: query.data?.items ?? null,
    errorCode: query.error ? errorCodeOf(query.error) : null,
  };
}
