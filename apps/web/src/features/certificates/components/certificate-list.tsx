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

const LINK =
  'inline-flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

const STATUS_ICON: Record<CertificateStatus, string> = {
  draft: '✎',
  issued: '◆',
  client_approved: '✓',
};

/** Status is a word plus an icon, never a colour alone. */
export function CertificateStatusLabel({ status }: { status: CertificateStatus }) {
  const { t } = useI18n();
  return (
    <span data-status={status}>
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
      <PageHeader className="mb-0">
        <h1 className="text-xl font-semibold">{t('certificates.title')}</h1>
        <Link href={backPath} className={LINK}>
          {t('certificates.backToWorkOrder')}
        </Link>
        {canWrite ? (
          <Link href={`${basePath}/new`} className={LINK}>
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
              <Th>{t('certificates.totals.grandTotal')}</Th>
              <Th>{t('certificates.lineCount')}</Th>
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
                <Td>
                  <Ltr>
                    {totalMoneyText(item.grandTotal)} {item.currency}
                  </Ltr>
                </Td>
                <Td>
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
