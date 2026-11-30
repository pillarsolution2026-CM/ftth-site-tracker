import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateCertificateRequest,
  IssueCertificateRequest,
  RecordClientApprovalRequest,
  ReviseCertificateRequest,
  TakeoffSheetKind,
  UpdateCertificateDraftRequest,
} from '@ftth/shared';
import {
  createCertificate,
  deleteCertificate,
  downloadInvoice,
  downloadSheet,
  getCertificate,
  getCertificateOptions,
  issueCertificate,
  listCertificates,
  recordClientApproval,
  reviseCertificate,
  updateCertificateScope,
} from './certificates-api';
import { downloadMaterialsSheet } from './certificate-materials-api';

export const certificatesKey = (projectId: string) => ['certificates', projectId] as const;

export function useCertificateList(projectId: string, enabled: boolean) {
  return useQuery({
    enabled,
    retry: false,
    queryKey: [...certificatesKey(projectId), 'list'],
    queryFn: () => listCertificates(projectId),
  });
}

export function useCertificateOptions(projectId: string, enabled: boolean) {
  return useQuery({
    enabled,
    retry: false,
    // What can be picked changes with every certificate: never reuse a stale answer.
    gcTime: 0,
    queryKey: [...certificatesKey(projectId), 'options'],
    queryFn: () => getCertificateOptions(projectId),
  });
}

export function useCertificateQuery(projectId: string, id: string, enabled: boolean) {
  return useQuery({
    enabled,
    retry: false,
    queryKey: [...certificatesKey(projectId), 'one', id],
    queryFn: () => getCertificate(projectId, id),
  });
}

/** Every write changes the list, the options (open quantities) and the certificate itself. */
function useInvalidate(projectId: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: certificatesKey(projectId) });
}

export function useCreateCertificate(projectId: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (body: CreateCertificateRequest) => createCertificate(projectId, body),
    onSuccess: invalidate,
  });
}

export function useUpdateCertificateScope(projectId: string, id: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (body: UpdateCertificateDraftRequest) =>
      updateCertificateScope(projectId, id, body),
    onSuccess: invalidate,
  });
}

export function useDeleteCertificate(projectId: string, id: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (expectedVersion: number) => deleteCertificate(projectId, id, expectedVersion),
    onSuccess: invalidate,
  });
}

export function useIssueCertificate(projectId: string, id: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (body: IssueCertificateRequest) => issueCertificate(projectId, id, body),
    onSuccess: invalidate,
  });
}

export function useReviseCertificate(projectId: string, id: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (body: ReviseCertificateRequest) => reviseCertificate(projectId, id, body),
    onSuccess: invalidate,
  });
}

export function useRecordClientApproval(projectId: string, id: string) {
  const invalidate = useInvalidate(projectId);
  return useMutation({
    mutationFn: (body: RecordClientApprovalRequest) => recordClientApproval(projectId, id, body),
    onSuccess: invalidate,
  });
}

export function useDownloadInvoice(projectId: string, id: string) {
  return useMutation({
    mutationFn: (input: { version: number; fileName: string }) =>
      downloadInvoice(projectId, id, input.version, input.fileName),
  });
}

export function useDownloadSheet(projectId: string, id: string) {
  return useMutation({
    mutationFn: (input: { kind: TakeoffSheetKind; version: number; fileName: string }) =>
      downloadSheet(projectId, id, input.kind, input.version, input.fileName),
  });
}

export function useDownloadMaterialsSheet(projectId: string, id: string) {
  return useMutation({
    mutationFn: (input: { version: number; fileName: string }) =>
      downloadMaterialsSheet(projectId, id, input.version, input.fileName),
  });
}
