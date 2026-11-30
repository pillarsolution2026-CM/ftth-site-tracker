import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ContractorCertificateFileFormat,
  CreateContractorCertificateRequest,
  IssueContractorCertificateRequest,
  ReviseContractorCertificateRequest,
  UpdateContractorCertificateDraftRequest,
} from '@ftth/shared';
import {
  createContractorCertificate,
  deleteContractorCertificate,
  downloadContractorCertificate,
  getContractorCertificate,
  getContractorCertificateOptions,
  issueContractorCertificate,
  listContractorCertificates,
  reviseContractorCertificate,
  updateContractorCertificateScope,
} from './contractor-certificates-api';

export const contractorCertificatesKey = (projectId: string) =>
  ['contractor-certificates', projectId] as const;

export function useContractorCertificateList(projectId: string, enabled: boolean) {
  return useQuery({
    enabled,
    retry: false,
    queryKey: [...contractorCertificatesKey(projectId), 'list'],
    queryFn: () => listContractorCertificates(projectId),
  });
}

/** The key holds the contractor: picking another one refetches (never a stale answer). */
export function useContractorCertificateOptions(
  projectId: string,
  contractorId: string | null,
  enabled: boolean,
) {
  return useQuery({
    enabled,
    retry: false,
    gcTime: 0,
    queryKey: [...contractorCertificatesKey(projectId), 'options', contractorId ?? ''],
    queryFn: () => getContractorCertificateOptions(projectId, contractorId),
  });
}

export function useContractorCertificateQuery(projectId: string, id: string, enabled: boolean) {
  return useQuery({
    enabled,
    retry: false,
    queryKey: [...contractorCertificatesKey(projectId), 'one', id],
    queryFn: () => getContractorCertificate(projectId, id),
  });
}

/** Every write changes the list, the options (open work) and the certificate itself. */
function useInvalidate(projectId: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: contractorCertificatesKey(projectId) });
}

export function useCreateContractorCertificate(projectId: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (body: CreateContractorCertificateRequest) =>
      createContractorCertificate(projectId, body),
    onSuccess: invalidate,
  });
}

export function useUpdateContractorCertificateScope(projectId: string, id: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (body: UpdateContractorCertificateDraftRequest) =>
      updateContractorCertificateScope(projectId, id, body),
    onSuccess: invalidate,
  });
}

export function useDeleteContractorCertificate(projectId: string, id: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (expectedVersion: number) =>
      deleteContractorCertificate(projectId, id, expectedVersion),
    onSuccess: invalidate,
  });
}

export function useIssueContractorCertificate(projectId: string, id: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (body: IssueContractorCertificateRequest) =>
      issueContractorCertificate(projectId, id, body),
    onSuccess: invalidate,
  });
}

export function useReviseContractorCertificate(projectId: string, id: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (body: ReviseContractorCertificateRequest) =>
      reviseContractorCertificate(projectId, id, body),
    onSuccess: invalidate,
  });
}

export function useDownloadContractorCertificate(projectId: string, id: string) {
  return useMutation({
    mutationFn: (input: {
      format: ContractorCertificateFileFormat;
      version: number;
      fileName: string;
    }) => downloadContractorCertificate(projectId, id, input.format, input.version, input.fileName),
  });
}
