'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { contractorCertificateFileName, type ContractorCertificateFileFormat } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { errorCodeOf } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import {
  useContractorCertificateQuery,
  useDeleteContractorCertificate,
  useDownloadContractorCertificate,
  useIssueContractorCertificate,
} from '../api/queries';
import {
  contractorCertificateErrorKey,
  isIsoDate,
  isVersionChanged,
  todayInCairo,
} from '../model/contractor-certificate-model';

export interface Downloading {
  version: number;
  format: ContractorCertificateFileFormat;
}

/** The contractor certificate screen: data plus issue, delete and the file downloads. */
export function useContractorCertificatePage(
  projectId: string,
  certificateId: string,
  listPath: string,
) {
  const router = useRouter();
  const { can } = useProject();
  const canRead = can('certificates:read');
  const canWrite = can('certificates:write');
  const query = useContractorCertificateQuery(projectId, certificateId, canRead);
  const issue = useIssueContractorCertificate(projectId, certificateId);
  const remove = useDeleteContractorCertificate(projectId, certificateId);
  const download = useDownloadContractorCertificate(projectId, certificateId);
  const certificate = query.data ?? null;

  const [issueDate, setIssueDate] = useState(todayInCairo);
  const [issueDateError, setIssueDateError] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // «إصدار» freezes the certificate: it asks first, then says it is done (user test item 13).
  const [confirmingIssue, setConfirmingIssue] = useState(false);
  const [issuedNumber, setIssuedNumber] = useState<number | null>(null);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [versionChanged, setVersionChanged] = useState(false);
  const [downloading, setDownloading] = useState<Downloading | null>(null);

  const fail = (error: unknown) => {
    setVersionChanged(isVersionChanged(error));
    setErrorKey(contractorCertificateErrorKey(error));
  };
  const clearError = () => {
    setErrorKey(null);
    setVersionChanged(false);
  };

  const downloadFile = (format: ContractorCertificateFileFormat, version: number) => {
    if (!certificate || certificate.number === null) return;
    clearError();
    setDownloading({ version, format });
    download.mutate(
      {
        format,
        version,
        fileName: contractorCertificateFileName(certificate.number, version, format),
      },
      { onError: fail, onSettled: () => setDownloading(null) },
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
      { issueDate, expectedVersion: certificate.version },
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
    downloading,
    downloadFile,
    issueDate,
    setIssueDate,
    issueDateError,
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
  };
}
