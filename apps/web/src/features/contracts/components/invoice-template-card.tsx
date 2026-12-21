'use client';

import type { ChangeEvent } from 'react';
import {
  INVOICE_TEMPLATE_LABELS,
  INVOICE_TEMPLATE_MAX_BYTES,
  type InvoiceTemplate,
} from '@ftth/shared';
import { Card } from '@/shared/ui/card';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatBytes, formatDateTime } from '@/shared/lib/format';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import { useInvoiceTemplate } from '../hooks/use-invoice-template';
import type { TemplateFileProblem } from '../model/invoice-template';
import { LoadingState } from '@/shared/ui/list-state';

export interface InvoiceTemplateCardViewProps {
  template: InvoiceTemplate | null;
  loading: boolean;
  canWrite: boolean;
  uploading: boolean;
  progress: number | null;
  problem: TemplateFileProblem;
  errorCode: ClientErrorCode | null;
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
}

/** The labels are the client's own Arabic words, shown as they are searched for in the file. */
function LabelText({ label }: { label: keyof typeof INVOICE_TEMPLATE_LABELS }) {
  return (
    <span lang="ar" dir="rtl">
      {INVOICE_TEMPLATE_LABELS[label]}
    </span>
  );
}

export function InvoiceTemplateCardView({
  template,
  loading,
  canWrite,
  uploading,
  progress,
  problem,
  errorCode,
  onFileChange,
}: InvoiceTemplateCardViewProps) {
  const { t, locale } = useI18n();
  return (
    <Card className="mt-8">
      <section aria-labelledby="invoice-template-title" className="flex flex-col gap-3">
        <h2 id="invoice-template-title" className="text-lg font-semibold">
          {t('admin.contracts.invoiceTemplate.title')}
        </h2>
        <p className="m-0 text-sm text-(--color-textMuted)">
          {t('admin.contracts.invoiceTemplate.note')}
        </p>
        {errorCode ? <ErrorNotice code={errorCode} /> : null}
        {problem ? (
          <Notice kind="error">
            {problem === 'type'
              ? t('admin.contracts.invoiceTemplate.onlyXlsx')
              : t('admin.contracts.invoiceTemplate.tooBig', {
                  max: formatBytes(INVOICE_TEMPLATE_MAX_BYTES),
                })}
          </Notice>
        ) : null}
        {loading ? <LoadingState /> : null}
        {!loading && !template ? (
          <p className="m-0">{t('admin.contracts.invoiceTemplate.none')}</p>
        ) : null}
        {template ? (
          <>
            <dl className="m-0 grid gap-3 sm:grid-cols-3">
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
                  {t('admin.contracts.invoiceTemplate.missingTitle')}
                </p>
                <ul aria-label={t('admin.contracts.invoiceTemplate.missingTitle')} className="my-1">
                  {template.missing.map((label) => (
                    <li key={label} className="font-semibold text-(--status-rejected)">
                      <LabelText label={label} />
                    </li>
                  ))}
                </ul>
                <p className="m-0">{t('admin.contracts.invoiceTemplate.missingHint')}</p>
              </Notice>
            ) : (
              <Notice kind="success" live={false}>
                {t('admin.contracts.invoiceTemplate.usable')}
              </Notice>
            )}
            {template.found.length > 0 ? (
              <div>
                <h3 className="mb-1 text-base font-semibold">
                  {t('admin.contracts.invoiceTemplate.foundTitle')}
                </h3>
                <ul
                  aria-label={t('admin.contracts.invoiceTemplate.foundTitle')}
                  className="m-0 list-none p-0"
                >
                  {template.found.map((place) => (
                    <li key={place.label} className="flex flex-wrap gap-2">
                      <LabelText label={place.label} />
                      <span aria-hidden="true">→</span>
                      <Ltr>
                        {place.sheet}!{place.cell}
                      </Ltr>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
        {canWrite ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="invoice-template-file" className="text-sm font-medium">
              {template
                ? t('admin.contracts.invoiceTemplate.replace')
                : t('admin.contracts.invoiceTemplate.upload')}
            </label>
            <input
              id="invoice-template-file"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={uploading}
              onChange={onFileChange}
              className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
            />
            {template ? (
              <p className="m-0 text-sm text-(--color-textMuted)">
                {t('admin.contracts.invoiceTemplate.replaceHint')}
              </p>
            ) : null}
            {progress !== null ? (
              <progress
                value={progress}
                max={1}
                aria-label={t('admin.contracts.invoiceTemplate.uploading')}
                className="w-full max-w-md"
              />
            ) : null}
          </div>
        ) : (
          <p className="m-0 text-sm text-(--color-textMuted)">
            {t('admin.contracts.invoiceTemplate.readOnly')}
          </p>
        )}
      </section>
    </Card>
  );
}

/** Admin contract page: the client's invoice template (upload / replace for the admin only). */
export function InvoiceTemplateCard({
  contractId,
  canWrite = true,
}: {
  contractId: string;
  canWrite?: boolean;
}) {
  const state = useInvoiceTemplate(contractId);
  return <InvoiceTemplateCardView {...state} canWrite={canWrite} />;
}
