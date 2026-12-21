'use client';

import type { ChangeEvent } from 'react';
import {
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  CERTIFICATE_DOCUMENT_TYPES,
  type CertificateDocumentStatus,
  type CertificateDocumentType,
} from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { formatBytes, formatDateTime } from '@/shared/lib/format';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import { useCertificateDocuments, type DocumentAction } from '../hooks/use-certificate-documents';
import {
  DOCUMENT_LABEL_TEXT,
  type DocumentError,
  type DocumentFileProblem,
} from '../model/certificate-documents';
import { LoadingState } from '@/shared/ui/list-state';

export interface CertificateDocumentsViewProps {
  documents: readonly CertificateDocumentStatus[];
  loading: boolean;
  loadErrorCode: ClientErrorCode | null;
  canWrite: boolean;
  error: DocumentError | null;
  problem: DocumentFileProblem;
  busy: { type: CertificateDocumentType; action: DocumentAction } | null;
  confirming: CertificateDocumentType | null;
  askFreeze: (type: CertificateDocumentType) => void;
  cancelFreeze: () => void;
  confirmFreeze: (type: CertificateDocumentType) => void;
  downloadFile: (type: CertificateDocumentType, extension: 'docx' | 'pdf') => void;
  onFileChange: (type: CertificateDocumentType) => (event: ChangeEvent<HTMLInputElement>) => void;
}

function MissingLabels({ labels }: { labels: readonly string[] }) {
  return (
    <ul className="my-1">
      {labels.map((label) => (
        <li key={label} className="font-semibold text-(--status-rejected)">
          <span lang="ar" dir="rtl">
            {label}
          </span>
        </li>
      ))}
    </ul>
  );
}

function DocumentRow({
  doc,
  view,
}: {
  doc: CertificateDocumentStatus;
  view: CertificateDocumentsViewProps;
}) {
  const { t, locale } = useI18n();
  const name = t(`certificates.documents.types.${doc.type}`);
  const busyHere = view.busy?.type === doc.type ? view.busy.action : null;
  const anyBusy = view.busy !== null;
  const inputId = `cert-doc-upload-${doc.type}`;
  const missingTexts = doc.templateMissing.map((label) => DOCUMENT_LABEL_TEXT[label]);
  return (
    <section
      aria-label={name}
      className="flex flex-col gap-2 rounded-md border border-(--color-border) p-3"
    >
      <h3 className="m-0 text-base font-semibold">{name}</h3>
      {doc.templateReady ? (
        <Notice kind="success" live={false}>
          {t('certificates.documents.templateReady')}
        </Notice>
      ) : (
        <Notice kind="warning" live={false}>
          {doc.templateMissing.length > 0 ? (
            <>
              <p className="m-0 font-semibold">{t('certificates.documents.templateMissing')}</p>
              <MissingLabels labels={missingTexts} />
            </>
          ) : (
            <p className="m-0 font-semibold">{t('certificates.documents.templateNone')}</p>
          )}
          <p className="m-0">{t('certificates.documents.askAdmin')}</p>
        </Notice>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={!doc.templateReady || anyBusy}
          onClick={() => view.downloadFile(doc.type, 'docx')}
        >
          {busyHere === 'docx'
            ? t('certificates.invoice.downloading')
            : t('certificates.documents.downloadWord')}
        </Button>
        {view.canWrite ? (
          <Button disabled={!doc.templateReady || anyBusy} onClick={() => view.askFreeze(doc.type)}>
            {busyHere === 'freeze'
              ? t('certificates.documents.makingPdf')
              : t('certificates.documents.makePdf')}
          </Button>
        ) : null}
        {doc.pdf ? (
          <Button
            variant="outline"
            disabled={anyBusy}
            onClick={() => view.downloadFile(doc.type, 'pdf')}
          >
            {busyHere === 'pdf'
              ? t('certificates.invoice.downloading')
              : t('certificates.documents.downloadPdf')}
          </Button>
        ) : null}
      </div>
      {view.confirming === doc.type ? (
        <Notice kind="warning">
          <p className="m-0">
            {doc.edited
              ? t('certificates.documents.confirmEdited')
              : t('certificates.documents.confirmSystem')}
          </p>
          <div className="mt-2 flex gap-2">
            <Button onClick={() => view.confirmFreeze(doc.type)}>
              {t('certificates.documents.confirmYes')}
            </Button>
            <Button variant="outline" onClick={view.cancelFreeze}>
              {t('common.cancel')}
            </Button>
          </div>
        </Notice>
      ) : null}
      {view.canWrite ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={inputId} className="text-sm font-medium">
            {t('certificates.documents.uploadEdited')}
          </label>
          <input
            id={inputId}
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            disabled={anyBusy}
            onChange={view.onFileChange(doc.type)}
            className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
          />
          {busyHere === 'upload' ? (
            <p role="status" className="m-0 text-sm">
              {t('certificates.documents.uploading')}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="m-0 text-sm">
        {doc.edited ? (
          <>
            {t('certificates.documents.edited')}{' '}
            <Ltr className="break-all">{doc.edited.fileName}</Ltr> — {doc.edited.uploadedByName} —{' '}
            <Ltr>{formatDateTime(doc.edited.uploadedAt, locale)}</Ltr>
          </>
        ) : (
          t('certificates.documents.noEdited')
        )}
      </p>
      {doc.pdf ? (
        <p className="m-0 text-sm">
          {t('certificates.documents.pdfInfo')} {doc.pdf.createdByName} —{' '}
          <Ltr>{formatDateTime(doc.pdf.createdAt, locale)}</Ltr> —{' '}
          {doc.pdf.fromEdited
            ? t('certificates.documents.pdfFromEdited')
            : t('certificates.documents.pdfFromSystem')}
        </p>
      ) : (
        <p className="m-0 text-sm">{t('certificates.documents.noPdf')}</p>
      )}
    </section>
  );
}

export function CertificateDocumentsView(view: CertificateDocumentsViewProps) {
  const { t } = useI18n();
  const ordered = CERTIFICATE_DOCUMENT_TYPES.flatMap((type) =>
    view.documents.filter((doc) => doc.type === type),
  );
  return (
    <section aria-labelledby="cert-documents-title" className="flex flex-col gap-3">
      <h2 id="cert-documents-title" className="text-lg font-semibold">
        {t('certificates.documents.title')}
      </h2>
      <p className="m-0 text-sm text-(--color-textMuted)">{t('certificates.documents.note')}</p>
      {view.loadErrorCode ? <ErrorNotice code={view.loadErrorCode} /> : null}
      {view.loading ? <LoadingState /> : null}
      {view.problem ? (
        <Notice kind="error">
          {view.problem === 'type'
            ? t('certificates.documents.onlyDocx')
            : t('certificates.documents.tooBig', {
                max: formatBytes(CERTIFICATE_DOCUMENT_MAX_BYTES),
              })}
        </Notice>
      ) : null}
      {view.error ? (
        <Notice kind="warning">
          <p className="m-0">{t(view.error.key)}</p>
          {view.error.missing.length > 0 ? <MissingLabels labels={view.error.missing} /> : null}
        </Notice>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-3">
        {ordered.map((doc) => (
          <DocumentRow key={doc.type} doc={doc} view={view} />
        ))}
      </div>
    </section>
  );
}

/** Issued certificate page: Word download / edited upload / frozen PDF per document type. */
export function CertificateDocuments({
  projectId,
  certificateId,
  version,
  number,
}: {
  projectId: string;
  certificateId: string;
  version: number;
  number: string;
}) {
  const state = useCertificateDocuments(projectId, certificateId, version, number);
  return <CertificateDocumentsView {...state} />;
}
