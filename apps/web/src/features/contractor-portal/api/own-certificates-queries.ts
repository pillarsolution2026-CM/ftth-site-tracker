import { useMutation, useQuery } from '@tanstack/react-query';
import type { ContractorCertificateFileFormat } from '@ftth/shared';
import {
  downloadOwnCertificate,
  getOwnCertificate,
  listOwnCertificates,
} from './own-certificates-api';

export const ownCertificatesKey = ['contractor', 'me', 'certificates'] as const;

export function useOwnCertificateList() {
  return useQuery({ queryKey: ownCertificatesKey, queryFn: listOwnCertificates, retry: false });
}

export function useOwnCertificate(id: string | null) {
  return useQuery({
    enabled: id !== null,
    retry: false,
    queryKey: [...ownCertificatesKey, id],
    queryFn: () => getOwnCertificate(id ?? ''),
  });
}

export function useDownloadOwnCertificate(id: string) {
  return useMutation({
    mutationFn: (input: { format: ContractorCertificateFileFormat; fileName: string }) =>
      downloadOwnCertificate(id, input.format, input.fileName),
  });
}
