'use client';

import { useQuery } from '@tanstack/react-query';
import { errorCodeOf } from '@/shared/api/bff-client';
import { getCertificateMaterials } from '../api/certificate-materials-api';
import { certificatesKey } from '../api/queries';

/**
 * The materials of the certificate. A draft reads them live (`version` null); an issued one reads
 * its frozen version. The key sits under the certificates key, so issue, revise and scope edits
 * (which invalidate it) refetch it, and a new version is a new key.
 */
export function useCertificateMaterials(
  projectId: string,
  certificateId: string,
  version: number,
  draft: boolean,
  enabled: boolean,
) {
  const query = useQuery({
    enabled,
    retry: false,
    queryKey: [...certificatesKey(projectId), 'materials', certificateId, version, draft],
    queryFn: () => getCertificateMaterials(projectId, certificateId, draft ? null : version),
  });
  return {
    loading: enabled && query.isPending,
    data: query.data ?? null,
    loadErrorCode: query.error ? errorCodeOf(query.error) : null,
  };
}
