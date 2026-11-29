'use client';

import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { useCertificateList } from '../api/queries';

export function useCertificates(projectId: string) {
  const { can } = useProject();
  const canRead = can('certificates:read');
  const query = useCertificateList(projectId, canRead);
  return {
    canRead,
    canWrite: can('certificates:write'),
    items: query.data?.items ?? null,
    errorCode: query.error ? errorCodeOf(query.error) : null,
  };
}
