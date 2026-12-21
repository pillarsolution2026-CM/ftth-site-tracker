'use client';

import Link from 'next/link';
import type { ContractorCertificateSummary } from '@ftth/shared';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { PageHeader, Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import { CertificateStatusLabel } from '@/features/certificates/components/certificate-list';
import { useContractorCertificates } from '../hooks/use-contractor-certificate-list';
import { textOrDash, totalMoneyText } from '../model/contractor-certificate-model';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';

const LINK =
  'inline-flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

interface ListViewProps {
  items: ContractorCertificateSummary[] | null;
  basePath: string;
  backPath: string;
  canWrite: boolean;
  errorCode: ClientErrorCode | null;
}

export function ContractorCertificateListView({
  items,
  basePath,
  backPath,
  canWrite,
  errorCode,
}: ListViewProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader className="mb-0">
        <h1 className="text-xl font-semibold">{t('contractorCertificates.title')}</h1>
        <Link href={backPath} className={LINK}>
          {t('contractorCertificates.backToWorkOrder')}
        </Link>
        {canWrite ? (
          <Link href={`${basePath}/new`} className={LINK}>
            {t('contractorCertificates.new')}
          </Link>
        ) : null}
      </PageHeader>
      {errorCode ? <ErrorNotice code={errorCode} /> : null}
      {!errorCode && items === null ? <LoadingState /> : null}
      {items && items.length === 0 ? (
        <EmptyList>{t('contractorCertificates.empty')}</EmptyList>
      ) : null}
      {items && items.length > 0 ? (
        <Table aria-label={t('contractorCertificates.title')}>
          <thead>
            <tr>
              <Th>{t('contractorCertificates.contractor')}</Th>
              <Th>{t('contractorCertificates.number')}</Th>
              <Th>{t('contractorCertificates.statusLabel')}</Th>
              <Th>{t('contractorCertificates.version')}</Th>
              <Th>{t('contractorCertificates.issueDate')}</Th>
              <Th>{t('contractorCertificates.total')}</Th>
              <Th>{t('contractorCertificates.lineCount')}</Th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <Td>{item.contractorName}</Td>
                <Td>
                  <Link href={`${basePath}/${item.id}`} className={LINK}>
                    {item.number === null ? (
                      t('contractorCertificates.draftNumber')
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
                    {totalMoneyText(item.total)} {item.currency}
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

export function ContractorCertificateListPage({
  projectId,
  basePath,
  backPath,
}: {
  projectId: string;
  basePath: string;
  backPath: string;
}) {
  const state = useContractorCertificates(projectId);
  return (
    <ContractorCertificateListView
      items={state.canRead ? state.items : []}
      basePath={basePath}
      backPath={backPath}
      canWrite={state.canWrite}
      errorCode={!state.canRead ? 'FORBIDDEN' : state.errorCode}
    />
  );
}
