'use client';

import { useState } from 'react';
import {
  contractorCertificateFileName,
  type ContractorCertificateFileFormat,
  type ContractorOwnCertificate,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { errorCodeOf } from '@/shared/api/bff-client';
import { contractorCertificateErrorKey } from '@/features/contractor-certificates/model/contractor-certificate-model';
import {
  useDownloadOwnCertificate,
  useOwnCertificate,
  useOwnCertificateList,
} from '../api/own-certificates-queries';

/** «مستخلصاتي»: the contractor's issued certificates, one open at a time (read only). */
export function useOwnCertificates() {
  const list = useOwnCertificateList();
  const [openId, setOpenId] = useState<string | null>(null);
  const detail = useOwnCertificate(openId);
  const download = useDownloadOwnCertificate(openId ?? '');
  const [busy, setBusy] = useState<ContractorCertificateFileFormat | null>(null);
  const [downloadError, setDownloadError] = useState<MessageKey | null>(null);

  const downloadFile = (
    certificate: ContractorOwnCertificate,
    format: ContractorCertificateFileFormat,
  ) => {
    setDownloadError(null);
    setBusy(format);
    download.mutate(
      {
        format,
        fileName: contractorCertificateFileName(certificate.number, certificate.version, format),
      },
      {
        onError: (error) => setDownloadError(contractorCertificateErrorKey(error)),
        onSettled: () => setBusy(null),
      },
    );
  };

  return {
    items: list.data?.items ?? null,
    listErrorCode: list.error ? errorCodeOf(list.error) : null,
    openId,
    open: (id: string) => {
      setDownloadError(null);
      setOpenId(id);
    },
    close: () => setOpenId(null),
    certificate: detail.data ?? null,
    detailErrorCode: detail.error ? errorCodeOf(detail.error) : null,
    busy,
    downloadError,
    downloadFile,
  };
}

export type OwnCertificatesModel = ReturnType<typeof useOwnCertificates>;
