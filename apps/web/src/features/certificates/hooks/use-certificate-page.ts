'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  certificateMaterialsFileName,
  takeoffSheetsFileName,
  type TakeoffSheetKind,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import {
  useCertificateQuery,
  useDeleteCertificate,
  useDownloadInvoice,
  useDownloadMaterialsSheet,
  useDownloadSheet,
  useIssueCertificate,
  useRecordClientApproval,
} from '../api/queries';
import {
  buildApproval,
  certificateErrorKey,
  invoiceErrorOf,
  sheetErrorKey,
  type InvoiceError,
  isIsoDate,
  isVersionChanged,
  materialsErrorKey,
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
  const download = useDownloadInvoice(projectId, certificateId);
  const sheet = useDownloadSheet(projectId, certificateId);
  const materialsSheet = useDownloadMaterialsSheet(projectId, certificateId);
  const certificate = query.data ?? null;

  const [issueDate, setIssueDate] = useState(todayInCairo);
  const [issueDateError, setIssueDateError] = useState(false);
  const [confirmNoPlanning, setConfirmNoPlanning] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // «إصدار» freezes the certificate: it asks first, then says it is done (user test item 13).
  const [confirmingIssue, setConfirmingIssue] = useState(false);
  const [issuedNumber, setIssuedNumber] = useState<number | null>(null);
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

  const [invoiceError, setInvoiceError] = useState<InvoiceError | null>(null);
  const [downloadingVersion, setDownloadingVersion] = useState<number | null>(null);
  const downloadInvoiceFile = (version: number) => {
    if (!certificate) return;
    setInvoiceError(null);
    setDownloadingVersion(version);
    const number = String(certificate.number ?? certificate.id);
    download.mutate(
      { version, fileName: `invoice-${number.replaceAll('/', '-')}-v${String(version)}.xlsx` },
      {
        onError: (error) => setInvoiceError(invoiceErrorOf(error)),
        onSettled: () => setDownloadingVersion(null),
      },
    );
  };

  const [sheetErrorKeyState, setSheetErrorKey] = useState<MessageKey | null>(null);
  const [downloadingSheet, setDownloadingSheet] = useState<TakeoffSheetKind | null>(null);
  const downloadSheetFile = (kind: TakeoffSheetKind) => {
    if (!certificate) return;
    setSheetErrorKey(null);
    setDownloadingSheet(kind);
    const number = String(certificate.number ?? certificate.id).replaceAll('/', '-');
    sheet.mutate(
      {
        kind,
        version: certificate.version,
        fileName: takeoffSheetsFileName(kind, number, certificate.version),
      },
      {
        onError: (error) => setSheetErrorKey(sheetErrorKey(error)),
        onSettled: () => setDownloadingSheet(null),
      },
    );
  };

  const [materialsErrorKeyState, setMaterialsErrorKey] = useState<MessageKey | null>(null);
  const [downloadingMaterials, setDownloadingMaterials] = useState(false);
  const downloadMaterialsFile = () => {
    if (!certificate) return;
    setMaterialsErrorKey(null);
    setDownloadingMaterials(true);
    materialsSheet.mutate(
      {
        version: certificate.version,
        fileName: certificateMaterialsFileName(certificate.number ?? 0, certificate.version),
      },
      {
        onError: (error) => setMaterialsErrorKey(materialsErrorKey(error)),
        onSettled: () => setDownloadingMaterials(false),
      },
    );
  };

  /** «إصدار»: a valid date opens the question; nothing is sent yet. */
  const askIssue = () => {
    if (!certificate) return;
    clearError();
    setIssuedNumber(null);
    if (!isIsoDate(issueDate)) {
      setIssueDateError(true);
      return;
    }
    setIssueDateError(false);
    setConfirmingIssue(true);
  };

  /** «نعم، إصدار». */
  const submitIssue = () => {
    if (!certificate) return;
    clearError();
    issue.mutate(
      { issueDate, confirmNoPlanning, expectedVersion: certificate.version },
      {
        onSuccess: (done) => {
          setConfirmingIssue(false);
          setIssuedNumber(done.number);
        },
        onError: (error) => {
          setConfirmingIssue(false);
          fail(error);
        },
      },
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
    invoiceError,
    downloadingVersion,
    downloadInvoiceFile,
    sheetErrorKey: sheetErrorKeyState,
    downloadingSheet,
    downloadSheetFile,
    materialsErrorKey: materialsErrorKeyState,
    downloadingMaterials,
    downloadMaterialsFile,
    issueDate,
    setIssueDate,
    issueDateError,
    confirmNoPlanning,
    setConfirmNoPlanning,
    issuing: issue.isPending,
    askIssue,
    confirmingIssue,
    cancelIssue: () => setConfirmingIssue(false),
    submitIssue,
    issuedNumber,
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
