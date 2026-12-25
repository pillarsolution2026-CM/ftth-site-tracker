'use client';

import Link from 'next/link';
import type { ContractorCertificate } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Input } from '@/shared/ui/input';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { PageHeader, Table, Td, Th } from '@/shared/ui/table';
import { formatDateTime } from '@/shared/lib/format';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useWorkOrderSites } from '@/features/work-orders/api/queries';
import { CertificateStatusLabel } from '@/features/certificates/components/certificate-list';
import {
  useContractorCertificatePage,
  type Downloading,
} from '../hooks/use-contractor-certificate-page';
import { hasOutsideZone, textOrDash, totalMoneyText } from '../model/contractor-certificate-model';
import {
  ContractorCertificateDetail,
  ContractorCertificateHeaderBlock,
  ContractorCertificateSections,
  ContractorCertificateTotal,
} from './certificate-body';
import { ContractorCertificateFileButtons } from './contractor-certificate-files';
import { LoadingState } from '@/shared/ui/list-state';

const LINK =
  'inline-flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

function OutsideZone({
  checks,
  siteName,
}: {
  checks: ContractorCertificate['checks'];
  siteName: (siteId: string) => string;
}) {
  const { t } = useI18n();
  if (checks.outsideZone.length === 0) return null;
  return (
    <Notice kind="error">
      <p className="m-0 font-semibold">{t('contractorCertificates.checks.outsideZone')}</p>
      <ul className="m-0 ps-5" aria-label={t('contractorCertificates.checks.outsideZoneList')}>
        {checks.outsideZone.map((item) => (
          <li key={item.featureId}>
            {item.featureType} <Ltr>{item.featureCode ?? '—'}</Ltr> · {siteName(item.siteId)} ·{' '}
            {t('contractorCertificates.checks.accepted')}:{' '}
            <Ltr>{totalMoneyText(item.accepted)}</Ltr>
          </li>
        ))}
      </ul>
    </Notice>
  );
}

function History({
  history,
  issued,
  busy,
  onDownload,
}: {
  history: ContractorCertificate['history'];
  issued: boolean;
  busy: Downloading | null;
  onDownload: (format: 'xlsx' | 'pdf', version: number) => void;
}) {
  const { t, locale } = useI18n();
  return (
    <section aria-label={t('contractorCertificates.history.title')}>
      <h2 className="text-lg font-semibold">{t('contractorCertificates.history.title')}</h2>
      <Table aria-label={t('contractorCertificates.history.title')}>
        <thead>
          <tr>
            <Th>{t('contractorCertificates.version')}</Th>
            <Th>{t('contractorCertificates.history.reason')}</Th>
            <Th>{t('contractorCertificates.history.by')}</Th>
            <Th>{t('contractorCertificates.history.at')}</Th>
            {issued ? <Th>{t('contractorCertificates.files.title')}</Th> : null}
          </tr>
        </thead>
        <tbody>
          {history.map((entry) => (
            <tr key={entry.version}>
              <Td>
                <Ltr>{entry.version}</Ltr>
              </Td>
              <Td>{entry.reason ?? '—'}</Td>
              <Td>{entry.byName}</Td>
              <Td>
                <Ltr>{formatDateTime(entry.at, locale)}</Ltr>
              </Td>
              {issued ? (
                <Td>
                  <ContractorCertificateFileButtons
                    version={entry.version}
                    showVersion
                    busy={busy}
                    onDownload={onDownload}
                  />
                </Td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}

export function ContractorCertificatePage({
  projectId,
  workOrderId,
  certificateId,
  basePath,
}: {
  projectId: string;
  workOrderId: string;
  certificateId: string;
  basePath: string;
}) {
  const { t } = useI18n();
  const state = useContractorCertificatePage(projectId, certificateId, basePath);
  const sites = useWorkOrderSites(projectId, workOrderId);
  const siteName = (siteId: string) =>
    sites.data?.items.find((site) => site.id === siteId)?.name ?? siteId;

  if (!state.canRead) return <ErrorNotice code="FORBIDDEN" />;
  if (state.loadErrorCode) return <ErrorNotice code={state.loadErrorCode} />;
  const certificate = state.certificate;
  if (!certificate) return <LoadingState />;

  const draft = certificate.status === 'draft';
  const issued = certificate.status === 'issued';
  const blocked = hasOutsideZone(certificate);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader className="mb-0">
        {/* Number and contractor, the status said once below (user test item 18). */}
        <h1 className="text-xl font-semibold">
          {t('contractorCertificates.one')}
          {certificate.number === null ? null : (
            <>
              {' '}
              <Ltr>{certificate.number}</Ltr>
            </>
          )}
          {' · '}
          {certificate.header.contractorName}
        </h1>
        <Link href={basePath} className={LINK}>
          {t('contractorCertificates.backToList')}
        </Link>
      </PageHeader>

      <dl className="m-0 grid gap-3 sm:grid-cols-4">
        <div>
          <dt className="text-sm text-(--color-textMuted)">
            {t('contractorCertificates.statusLabel')}
          </dt>
          <dd className="m-0 font-semibold">
            <CertificateStatusLabel status={certificate.status} />
          </dd>
        </div>
        <div>
          <dt className="text-sm text-(--color-textMuted)">
            {t('contractorCertificates.version')}
          </dt>
          <dd className="m-0 font-semibold">
            <Ltr>{certificate.version}</Ltr>
          </dd>
        </div>
        <div>
          <dt className="text-sm text-(--color-textMuted)">
            {t('contractorCertificates.issueDate')}
          </dt>
          <dd className="m-0 font-semibold">
            <Ltr>{textOrDash(certificate.issueDate)}</Ltr>
          </dd>
        </div>
        <div>
          <dt className="text-sm text-(--color-textMuted)">
            {t('contractorCertificates.currency')}
          </dt>
          <dd className="m-0 font-semibold">
            <Ltr>{certificate.currency}</Ltr>
          </dd>
        </div>
      </dl>

      <ContractorCertificateHeaderBlock header={certificate.header} number={certificate.number} />

      {state.issuedNumber === null ? null : (
        <Notice kind="success">
          <p className="m-0" data-issue-done>
            {t('contractorCertificates.issuedDone', { number: String(state.issuedNumber) })}
          </p>
        </Notice>
      )}

      {state.errorKey ? (
        <Notice kind="warning">
          <p className="m-0">{t(state.errorKey)}</p>
          {state.versionChanged ? (
            <Button variant="outline" className="mt-2" onClick={state.reload}>
              {t('contractorCertificates.reload')}
            </Button>
          ) : null}
        </Notice>
      ) : null}

      {issued ? (
        <section aria-label={t('contractorCertificates.files.title')}>
          <ContractorCertificateFileButtons
            version={certificate.version}
            showVersion={false}
            busy={state.downloading}
            onDownload={state.downloadFile}
          />
        </section>
      ) : null}

      <OutsideZone checks={certificate.checks} siteName={siteName} />
      <ContractorCertificateSections lines={certificate.lines} sections={certificate.sections} />
      <ContractorCertificateDetail detail={certificate.detail} />
      <ContractorCertificateTotal total={certificate.total} currency={certificate.currency} />

      {state.canWrite && draft ? (
        <section aria-label={t('contractorCertificates.actions')} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <Input
              id="ccert-issue-date"
              type="date"
              dir="ltr"
              label={t('contractorCertificates.issueDate')}
              value={state.issueDate}
              error={state.issueDateError ? t('validation.date') : undefined}
              onChange={(event) => state.setIssueDate(event.target.value)}
            />
            <Button disabled={blocked || state.confirmingIssue} onClick={state.askIssue}>
              {t('contractorCertificates.issue')}
            </Button>
            <Link href={`${basePath}/${certificate.id}/edit`} className={LINK}>
              {t('contractorCertificates.editScope')}
            </Link>
            <Button variant="outline" onClick={() => state.setConfirmingDelete(true)}>
              {t('contractorCertificates.delete')}
            </Button>
          </div>
          {state.confirmingIssue ? (
            <Notice kind="warning">
              <p className="m-0" data-issue-confirm>
                {t('contractorCertificates.issueConfirm', { date: ltr(state.issueDate) })}
              </p>
              <div className="mt-2 flex gap-2">
                <Button disabled={blocked || state.issuing} onClick={state.submitIssue}>
                  {state.issuing ? t('common.saving') : t('contractorCertificates.issueYes')}
                </Button>
                <Button variant="outline" disabled={state.issuing} onClick={state.cancelIssue}>
                  {t('common.cancel')}
                </Button>
              </div>
            </Notice>
          ) : null}
          {state.confirmingDelete ? (
            <Notice kind="warning">
              <p className="m-0">{t('contractorCertificates.deleteConfirm')}</p>
              <div className="mt-2 flex gap-2">
                <Button disabled={state.deleting} onClick={state.submitDelete}>
                  {t('contractorCertificates.deleteYes')}
                </Button>
                <Button variant="outline" onClick={() => state.setConfirmingDelete(false)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </Notice>
          ) : null}
        </section>
      ) : null}

      {state.canWrite && issued ? (
        <section aria-label={t('contractorCertificates.actions')} className="flex flex-wrap gap-3">
          <Link href={`${basePath}/${certificate.id}/edit`} className={LINK}>
            {t('contractorCertificates.revise.open')}
          </Link>
        </section>
      ) : null}

      <History
        history={certificate.history}
        issued={issued}
        busy={state.downloading}
        onDownload={state.downloadFile}
      />
    </div>
  );
}
