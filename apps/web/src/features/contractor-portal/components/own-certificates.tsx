'use client';

import type { ContractorCertificateFileFormat } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import {
  ContractorCertificateDetail,
  ContractorCertificateHeaderBlock,
  ContractorCertificateSections,
  ContractorCertificateTotal,
} from '@/features/contractor-certificates/components/certificate-body';
import { totalMoneyText } from '@/features/contractor-certificates/model/contractor-certificate-model';
import { useOwnCertificates, type OwnCertificatesModel } from '../hooks/use-own-certificates';
import { EmptyList, LoadingState } from '@/shared/ui/list-state';

function OpenCertificate({ model }: { model: OwnCertificatesModel }) {
  const { t } = useI18n();
  const certificate = model.certificate;
  if (model.detailErrorCode) return <ErrorNotice code={model.detailErrorCode} />;
  if (!certificate) return <LoadingState />;
  const files: { format: ContractorCertificateFileFormat; label: string }[] = [
    { format: 'xlsx', label: t('contractorCertificates.files.excel') },
    { format: 'pdf', label: t('contractorCertificates.files.pdf') },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={model.close}>
          {t('contractorCertificates.portal.back')}
        </Button>
        <h3 className="m-0 text-base font-semibold">
          {t('contractorCertificates.one')} <Ltr>{certificate.number}</Ltr> ·{' '}
          {t('contractorCertificates.portal.version')} <Ltr>{certificate.version}</Ltr> ·{' '}
          <Ltr>{certificate.issueDate}</Ltr>
        </h3>
      </div>
      {model.downloadError ? (
        <Notice kind="warning">
          <p className="m-0">{t(model.downloadError)}</p>
        </Notice>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {files.map((file) => (
          <Button
            key={file.format}
            variant="outline"
            disabled={model.busy !== null}
            onClick={() => model.downloadFile(certificate, file.format)}
          >
            {model.busy === file.format
              ? t('contractorCertificates.files.downloading')
              : file.label}
          </Button>
        ))}
      </div>
      <ContractorCertificateHeaderBlock header={certificate.header} number={certificate.number} />
      <ContractorCertificateSections lines={certificate.lines} sections={certificate.sections} />
      <ContractorCertificateDetail detail={certificate.detail} />
      <ContractorCertificateTotal total={certificate.total} currency={certificate.currency} />
    </div>
  );
}

/** Presentational: «مستخلصاتي», issued certificates only, read only. */
export function OwnCertificatesView({ model }: { model: OwnCertificatesModel }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="portal-certificates" className="flex flex-col gap-3">
      <h2 id="portal-certificates" className="text-lg font-semibold">
        {t('contractorCertificates.portal.title')}
      </h2>
      {model.listErrorCode ? <ErrorNotice code={model.listErrorCode} /> : null}
      {!model.listErrorCode && model.items === null ? <LoadingState /> : null}
      {model.items && model.items.length === 0 ? (
        <EmptyList>{t('contractorCertificates.portal.empty')}</EmptyList>
      ) : null}
      {model.openId ? <OpenCertificate model={model} /> : null}
      {!model.openId && model.items && model.items.length > 0 ? (
        <Table aria-label={t('contractorCertificates.portal.title')}>
          <thead>
            <tr>
              <Th>{t('contractorCertificates.portal.number')}</Th>
              <Th>{t('contractorCertificates.portal.date')}</Th>
              <Th>{t('contractorCertificates.portal.contract')}</Th>
              <Th>{t('contractorCertificates.portal.workOrder')}</Th>
              <Th>{t('contractorCertificates.portal.total')}</Th>
              <Th>
                <span className="sr-only">{t('contractorCertificates.portal.open')}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {model.items.map((item) => (
              <tr key={item.id}>
                <Td>
                  <Ltr>{item.number}</Ltr>
                </Td>
                <Td>
                  <Ltr>{item.issueDate}</Ltr>
                </Td>
                <Td>
                  <Ltr>{item.contractNumber}</Ltr>
                </Td>
                <Td>
                  <Ltr>{item.workOrderNumber}</Ltr>
                </Td>
                <Td>
                  <Ltr>
                    {totalMoneyText(item.total)} {item.currency}
                  </Ltr>
                </Td>
                <Td>
                  <Button variant="outline" onClick={() => model.open(item.id)}>
                    {t('contractorCertificates.portal.open')}
                    <span className="sr-only"> {item.number}</span>
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : null}
    </section>
  );
}

export function OwnCertificates() {
  return <OwnCertificatesView model={useOwnCertificates()} />;
}
