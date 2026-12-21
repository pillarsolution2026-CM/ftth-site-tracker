'use client';

import Link from 'next/link';
import type { CertificateStatus, CertificateSummary } from '@ftth/shared';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { PageHeader, Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import { useCertificates } from '../hooks/use-certificate-list';
import { textOrDash, totalMoneyText } from '../model/certificate-model';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';

const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';
const LINK = `inline-flex min-h-11 items-center font-semibold text-(--color-link) hover:underline ${FOCUS}`;
/** «رجوع» above the page title, with an arrow that follows the reading direction. */
export const BACK_LINK = `inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-(--color-link) hover:underline ${FOCUS}`;
/** The page's main action, drawn as a filled button. */
export const PRIMARY_LINK = `inline-flex min-h-11 items-center gap-2 rounded-lg bg-(--color-brand) px-4 font-semibold text-(--color-brandContrast) shadow-sm transition-colors hover:bg-(--color-brandHover) motion-reduce:transition-none ${FOCUS}`;

const STATUS_TONE: Record<CertificateStatus, string> = {
  draft: 'bg-(--color-surfaceMuted) ring-(--color-border)',
  issued: 'bg-(--color-brand)/10 text-(--color-link) ring-(--color-brand)/40',
  client_approved: 'bg-(--status-approved)/15 ring-(--status-approved)/60',
};

const STATUS_ICON: Record<CertificateStatus, string> = {
  draft: '✎',
  issued: '◆',
  client_approved: '✓',
};

/** Status is a word plus an icon, never a colour alone. */
export function CertificateStatusLabel({ status }: { status: CertificateStatus }) {
  const { t } = useI18n();
  return (
    <span
      data-status={status}
      className={`inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-sm font-medium whitespace-nowrap ring-1 ring-inset ${STATUS_TONE[status]}`}
    >
      <span aria-hidden="true">{STATUS_ICON[status]} </span>
      {t(`certificates.status.${status}`)}
    </span>
  );
}

interface CertificateListViewProps {
  items: CertificateSummary[] | null;
  basePath: string;
  backPath: string;
  canWrite: boolean;
  errorCode: ClientErrorCode | null;
}

export function CertificateListView({
  items,
  basePath,
  backPath,
  canWrite,
  errorCode,
}: CertificateListViewProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader className="mb-0 items-end">
        <div className="flex min-w-0 flex-col gap-1">
          <Link href={backPath} className={BACK_LINK}>
            <span aria-hidden="true" className="inline-block rtl:-scale-x-100">
              ←
            </span>
            {t('certificates.backToWorkOrder')}
          </Link>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            {t('certificates.title')}
            {items && items.length > 0 ? (
              <Ltr className="rounded-full bg-(--color-surfaceMuted) px-2 py-0.5 text-sm font-medium text-(--color-textMuted)">
                {items.length}
              </Ltr>
            ) : null}
          </h1>
        </div>
        {canWrite ? (
          <Link href={`${basePath}/new`} className={PRIMARY_LINK}>
            <span aria-hidden="true">+</span>
            {t('certificates.new')}
          </Link>
        ) : null}
      </PageHeader>
      {errorCode ? <ErrorNotice code={errorCode} /> : null}
      {!errorCode && items === null ? <LoadingState /> : null}
      {items && items.length === 0 ? <EmptyList>{t('certificates.empty')}</EmptyList> : null}
      {items && items.length > 0 ? (
        <Table aria-label={t('certificates.title')}>
          <thead>
            <tr>
              <Th>{t('certificates.number')}</Th>
              <Th>{t('certificates.statusLabel')}</Th>
              <Th>{t('certificates.version')}</Th>
              <Th>{t('certificates.issueDate')}</Th>
              <Th className="text-end">{t('certificates.totals.grandTotal')}</Th>
              <Th className="text-end">{t('certificates.lineCount')}</Th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <Td>
                  <Link href={`${basePath}/${item.id}`} className={LINK}>
                    {item.number === null ? (
                      t('certificates.draftNumber')
                    ) : (
                      <Ltr>{item.number}</Ltr>
                    )}
                  </Link>
                </Td>
                <Td>
                  <CertificateStatusLabel status={item.status} />
                </Td>
                <Td>
                  <Ltr>{item.version}</Ltr>
                </Td>
                <Td>
                  <Ltr>{textOrDash(item.issueDate)}</Ltr>
                </Td>
                <Td className="text-end font-semibold whitespace-nowrap">
                  <Ltr>
                    {totalMoneyText(item.grandTotal)} {item.currency}
                  </Ltr>
                </Td>
                <Td className="text-end">
                  <Ltr>{item.lineCount}</Ltr>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : null}
    </div>
  );
}

export function CertificateListPage({
  projectId,
  basePath,
  backPath,
}: {
  projectId: string;
  basePath: string;
  backPath: string;
}) {
  const state = useCertificates(projectId);
  return (
    <CertificateListView
      items={state.canRead ? state.items : []}
      basePath={basePath}
      backPath={backPath}
      canWrite={state.canWrite}
      errorCode={!state.canRead ? 'FORBIDDEN' : state.errorCode}
    />
  );
}
