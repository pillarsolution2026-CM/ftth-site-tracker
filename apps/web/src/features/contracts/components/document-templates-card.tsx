'use client';

import type { ChangeEvent } from 'react';
import {
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  CERTIFICATE_DOCUMENT_TYPES,
  type CertificateDocumentTemplate,
  type CertificateDocumentTemplatesResponse,
  type CertificateDocumentType,
} from '@ftth/shared';
import { Card } from '@/shared/ui/card';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatBytes, formatDateTime } from '@/shared/lib/format';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import {
  DOCUMENT_LABEL_TEXT,
  type DocumentFileProblem,
} from '@/features/certificates/model/certificate-documents';
import { useDocumentTemplates } from '../hooks/use-document-templates';
import { LoadingState } from '@/shared/ui/list-state';

export interface DocumentTemplatesCardViewProps {
  templates: CertificateDocumentTemplatesResponse['templates'] | null;
  loading: boolean;
  canWrite: boolean;
  uploading: boolean;
  progress: { type: CertificateDocumentType; fraction: number } | null;
  problem: DocumentFileProblem;
  errorCode: ClientErrorCode | null;
  onFileChange: (type: CertificateDocumentType) => (event: ChangeEvent<HTMLInputElement>) => void;
}

function LabelText({ text }: { text: string }) {
  return (
    <span lang="ar" dir="rtl">
      {text}
    </span>
  );
}

function TemplateBlock({
  type,
  template,
  view,
}: {
  type: CertificateDocumentType;
  template: CertificateDocumentTemplate | null;
  view: DocumentTemplatesCardViewProps;
}) {
  const { t, locale } = useI18n();
  const name = t(`certificates.documents.types.${type}`);
  const inputId = `document-template-${type}`;
  const progress = view.progress?.type === type ? view.progress.fraction : null;
  return (
    <section
      aria-label={name}
      className="flex flex-col gap-2 rounded-md border border-(--color-border) p-3"
    >
      <h3 className="m-0 text-base font-semibold">{name}</h3>
      {!template ? <p className="m-0">{t('admin.contracts.documentTemplates.none')}</p> : null}
      {template ? (
        <>
          <dl className="m-0 grid gap-2 sm:grid-cols-3">
            <div>
              <dt className="text-sm text-(--color-textMuted)">
                {t('admin.contracts.invoiceTemplate.file')}
              </dt>
              <dd className="m-0 font-semibold">
                <Ltr className="break-all">{template.fileName}</Ltr>{' '}
                <Ltr>({formatBytes(template.sizeBytes)})</Ltr>
              </dd>
            </div>
            <div>
              <dt className="text-sm text-(--color-textMuted)">
                {t('admin.contracts.invoiceTemplate.uploadedBy')}
              </dt>
              <dd className="m-0 font-semibold">{template.uploadedByName}</dd>
            </div>
            <div>
              <dt className="text-sm text-(--color-textMuted)">
                {t('admin.contracts.invoiceTemplate.uploadedAt')}
              </dt>
              <dd className="m-0 font-semibold">
                <Ltr>{formatDateTime(template.uploadedAt, locale)}</Ltr>
              </dd>
            </div>
          </dl>
          {template.missing.length > 0 ? (
            <Notice kind="error">
              <p className="m-0 font-semibold">
                {t('admin.contracts.documentTemplates.missingTitle')}
              </p>
              <ul
                aria-label={`${name}: ${t('admin.contracts.documentTemplates.missingTitle')}`}
                className="my-1"
              >
                {template.missing.map((label) => (
                  <li key={label} className="font-semibold text-(--status-rejected)">
                    <LabelText text={DOCUMENT_LABEL_TEXT[label]} />
                  </li>
                ))}
              </ul>
              <p className="m-0">{t('admin.contracts.documentTemplates.missingHint')}</p>
            </Notice>
          ) : (
            <Notice kind="success" live={false}>
              {t('admin.contracts.documentTemplates.usable')}
            </Notice>
          )}
          {template.found.length > 0 ? (
            <div>
              <h4 className="mb-1 text-sm font-semibold">
                {t('admin.contracts.documentTemplates.foundTitle')}
              </h4>
              <ul
                aria-label={`${name}: ${t('admin.contracts.documentTemplates.foundTitle')}`}
                className="m-0 list-none p-0"
              >
                {template.found.map((label) => (
                  <li key={label}>
                    <LabelText text={DOCUMENT_LABEL_TEXT[label]} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}
      {view.canWrite ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={inputId} className="text-sm font-medium">
            {template
              ? t('admin.contracts.documentTemplates.replace')
              : t('admin.contracts.documentTemplates.upload')}
          </label>
          <input
            id={inputId}
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            disabled={view.uploading}
            onChange={view.onFileChange(type)}
            className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
          />
          {progress !== null ? (
            <progress
              value={progress}
              max={1}
              aria-label={t('admin.contracts.documentTemplates.uploading')}
              className="w-full max-w-md"
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function DocumentTemplatesCardView(view: DocumentTemplatesCardViewProps) {
  const { t } = useI18n();
  return (
    <Card className="mt-8">
      <section aria-labelledby="document-templates-title" className="flex flex-col gap-3">
        <h2 id="document-templates-title" className="text-lg font-semibold">
          {t('admin.contracts.documentTemplates.title')}
        </h2>
        <p className="m-0 text-sm text-(--color-textMuted)">
          {t('admin.contracts.documentTemplates.note')}
        </p>
        <p className="m-0 text-sm text-(--color-textMuted)">
          {t('admin.contracts.documentTemplates.hint')}
        </p>
        {view.errorCode ? <ErrorNotice code={view.errorCode} /> : null}
        {view.problem ? (
          <Notice kind="error">
            {view.problem === 'type'
              ? t('certificates.documents.onlyDocx')
              : t('certificates.documents.tooBig', {
                  max: formatBytes(CERTIFICATE_DOCUMENT_MAX_BYTES),
                })}
          </Notice>
        ) : null}
        {view.loading ? <LoadingState /> : null}
        {view.templates ? (
          <div className="grid gap-3 lg:grid-cols-3">
            {CERTIFICATE_DOCUMENT_TYPES.map((type) => (
              <TemplateBlock
                key={type}
                type={type}
                template={view.templates?.[type] ?? null}
                view={view}
              />
            ))}
          </div>
        ) : null}
        {!view.canWrite ? (
          <p className="m-0 text-sm text-(--color-textMuted)">
            {t('admin.contracts.invoiceTemplate.readOnly')}
          </p>
        ) : null}
      </section>
    </Card>
  );
}

/** Admin contract page: the three Word document templates (upload / replace for the admin only). */
export function DocumentTemplatesCard({
  contractId,
  canWrite = true,
}: {
  contractId: string;
  canWrite?: boolean;
}) {
  const state = useDocumentTemplates(contractId);
  return <DocumentTemplatesCardView {...state} canWrite={canWrite} />;
}
