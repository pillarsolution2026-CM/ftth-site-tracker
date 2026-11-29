'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { MessageKey } from '@ftth/i18n';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import {
  useCertificateQuery,
  useDeleteCertificate,
  useIssueCertificate,
  useRecordClientApproval,
} from '../api/queries';
import {
  buildApproval,
  certificateErrorKey,
  isIsoDate,
  isVersionChanged,
  todayInCairo,
  type ApprovalForm,
} from '../model/certificate-model';

/** The certificate screen: data plus the issue, delete and client-approval actions. */
export function useCertificatePage(projectId: string, certificateId: string, listPath: string) {
  const router = useRouter();
  const { can } = useProject();
  const canRead = can('certificates:read');
  const canWrite = can('certificates:write');
  const query = useCertificateQuery(projectId, certificateId, canRead);
  const issue = useIssueCertificate(projectId, certificateId);
  const remove = useDeleteCertificate(projectId, certificateId);
  const approve = useRecordClientApproval(projectId, certificateId);
  const certificate = query.data ?? null;

  const [issueDate, setIssueDate] = useState(todayInCairo);
  const [issueDateError, setIssueDateError] = useState(false);
  const [confirmNoPlanning, setConfirmNoPlanning] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [approving, setApproving] = useState(false);
  const [approval, setApproval] = useState<ApprovalForm>(() => ({
    approvedOn: todayInCairo(),
    note: '',
    quantities: {},
  }));
  const [approvalErrors, setApprovalErrors] = useState<Record<string, MessageKey>>({});
  const [approvalDateError, setApprovalDateError] = useState(false);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [versionChanged, setVersionChanged] = useState(false);

  const fail = (error: unknown) => {
    setVersionChanged(isVersionChanged(error));
    setErrorKey(certificateErrorKey(error));
  };
  const clearError = () => {
    setErrorKey(null);
    setVersionChanged(false);
  };

  const submitIssue = () => {
    if (!certificate) return;
    clearError();
    if (!isIsoDate(issueDate)) {
      setIssueDateError(true);
      return;
    }
    setIssueDateError(false);
    issue.mutate(
      { issueDate, confirmNoPlanning, expectedVersion: certificate.version },
      { onError: fail },
    );
  };

  const submitDelete = () => {
    if (!certificate) return;
    clearError();
    remove.mutate(certificate.version, { onSuccess: () => router.push(listPath), onError: fail });
  };

  const submitApproval = () => {
    if (!certificate) return;
    clearError();
    const result = buildApproval(certificate, approval);
    if (!result.ok) {
      setApprovalErrors(result.lineErrors);
      setApprovalDateError(result.dateError);
      return;
    }
    setApprovalErrors({});
    setApprovalDateError(false);
    approve.mutate(
      { ...result.request, expectedVersion: certificate.version },
      {
        onSuccess: () => setApproving(false),
        onError: fail,
      },
    );
  };

  return {
    canRead,
    canWrite,
    certificate,
    loadErrorCode: query.error ? errorCodeOf(query.error) : null,
    reload: () => {
      clearError();
      void query.refetch();
    },
    errorKey,
    versionChanged,
    issueDate,
    setIssueDate,
    issueDateError,
    confirmNoPlanning,
    setConfirmNoPlanning,
    issuing: issue.isPending,
    submitIssue,
    confirmingDelete,
    setConfirmingDelete,
    deleting: remove.isPending,
    submitDelete,
    approving,
    setApproving,
    approval,
    setApprovalNote: (note: string) => setApproval((current) => ({ ...current, note })),
    setApprovalDate: (approvedOn: string) => setApproval((current) => ({ ...current, approvedOn })),
    setClientQuantity: (itemId: string, value: string) =>
      setApproval((current) => ({
        ...current,
        quantities: { ...current.quantities, [itemId]: value },
      })),
    approvalErrors,
    approvalDateError,
    approvingPending: approve.isPending,
    submitApproval,
  };
}
