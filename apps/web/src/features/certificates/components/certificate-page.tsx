'use client';

import { useState } from 'react';
import Link from 'next/link';
import { TAKEOFF_SHEET_KINDS, type Certificate } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Checkbox } from '@/shared/ui/form-controls';
import { Input } from '@/shared/ui/input';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { PageHeader, Table, Td, Th } from '@/shared/ui/table';
import { formatDateTime } from '@/shared/lib/format';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useWorkOrderSites } from '@/features/work-orders/api/queries';
import { useCertificatePage } from '../hooks/use-certificate-page';
import { hasPlanningMissing, issueBlocked, textOrDash } from '../model/certificate-model';
import { CertificateChecks } from './certificate-checks';
import { BACK_LINK, CertificateStatusLabel } from './certificate-list';
import { PANEL } from '@/shared/ui/page-intro';
import { CertificateLinesTable, CertificateTotalsBlock } from './certificate-tables';
import { CertificateMaterials } from './certificate-materials';
import { CertificateNumbers } from './certificate-numbers';
import { CertificateDrawings } from './certificate-drawings';
import { CertificateDocuments } from './certificate-documents';
import { ClientApprovalForm } from './client-approval-form';
import { LoadingState } from '@/shared/ui/list-state';

const LINK =
  'inline-flex min-h-11 items-center rounded-lg border border-(--color-link) px-4 font-semibold text-(--color-link) transition-colors hover:bg-(--color-brand)/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) motion-reduce:transition-none';

/** One headline fact of the certificate, as a tile of the summary strip. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-(--color-surface) px-5 py-4">
      <dt className="text-xs font-medium text-(--color-textMuted)">{label}</dt>
      <dd className="m-0 mt-1 text-lg font-bold">{children}</dd>
    </div>
  );
}

function DownloadIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    </svg>
  );
}

const SHEET_KINDS = TAKEOFF_SHEET_KINDS;

interface InvoiceDownload {
  busy: number | null;
  onDownload: (version: number) => void;
}

function History({
  history,
  download,
}: {
  history: Certificate['history'];
  download: InvoiceDownload | null;
}) {
  const { t, locale } = useI18n();
  return (
    <section aria-label={t('certificates.history.title')} className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t('certificates.history.title')}</h2>
      <Table aria-label={t('certificates.history.title')}>
        <thead>
          <tr>
            <Th>{t('certificates.version')}</Th>
            <Th>{t('certificates.history.reason')}</Th>
            <Th>{t('certificates.history.by')}</Th>
            <Th>{t('certificates.history.at')}</Th>
            {download ? <Th>{t('certificates.invoice.download')}</Th> : null}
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
              {download ? (
                <Td>
                  <Button
                    variant="outline"
                    disabled={download.busy !== null}
                    onClick={() => download.onDownload(entry.version)}
                  >
                    {download.busy === entry.version
                      ? t('certificates.invoice.downloading')
                      : t('certificates.invoice.downloadVersion', { version: entry.version })}
                  </Button>
                </Td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}

export function CertificatePage({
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
  const state = useCertificatePage(projectId, certificateId, basePath);
  const sites = useWorkOrderSites(projectId, workOrderId);
  const [numbersDirty, setNumbersDirty] = useState(false);
  const siteName = (siteId: string) =>
    sites.data?.items.find((site) => site.id === siteId)?.name ?? siteId;

  if (!state.canRead) return <ErrorNotice code="FORBIDDEN" />;
  if (state.loadErrorCode) return <ErrorNotice code={state.loadErrorCode} />;
  const certificate = state.certificate;
  if (!certificate) return <LoadingState />;

  const draft = certificate.status === 'draft';
  const issued = certificate.status === 'issued';
  const download: InvoiceDownload | null = draft
    ? null
    : { busy: state.downloadingVersion, onDownload: state.downloadInvoiceFile };
  const blocked = issueBlocked(certificate);
  const needsConfirm = hasPlanningMissing(certificate);
  const issueDisabled =
    blocked || numbersDirty || (needsConfirm && !state.confirmNoPlanning) || state.issuing;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader className="mb-0">
        <div className="flex min-w-0 flex-col gap-1">
          <Link href={basePath} className={BACK_LINK}>
            <span aria-hidden="true" className="inline-block rtl:-scale-x-100">
              ←
            </span>
            {t('certificates.backToList')}
          </Link>
          {/* The status is said once, below (user test item 18): a draft has no number yet. */}
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xl font-semibold">
            {t('certificates.one')}
            {certificate.number === null ? null : (
              <Ltr className="rounded-lg bg-(--color-brand)/10 px-2.5 py-0.5 text-(--color-link)">
                {certificate.number}
              </Ltr>
            )}
          </h1>
        </div>
      </PageHeader>

      {state.issuedNumber === null ? null : (
        <Notice kind="success">
          <p className="m-0" data-issue-done>
            {t('certificates.issuedDone', { number: String(state.issuedNumber) })}
          </p>
        </Notice>
      )}

      <dl
        className={`${PANEL} m-0 grid grid-cols-2 gap-px overflow-hidden border-t-[3px] border-t-(--color-accent) bg-(--color-border) ${certificate.clientApprovedOn ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}`}
      >
        <Field label={t('certificates.statusLabel')}>
          <CertificateStatusLabel status={certificate.status} />
        </Field>
        <Field label={t('certificates.version')}>
          <Ltr>{certificate.version}</Ltr>
        </Field>
        <Field label={t('certificates.issueDate')}>
          <Ltr>{textOrDash(certificate.issueDate)}</Ltr>
        </Field>
        <Field label={t('certificates.currency')}>
          <Ltr>{certificate.currency}</Ltr>
        </Field>
        {certificate.clientApprovedOn ? (
          <Field label={t('certificates.approval.approvedOn')}>
            <Ltr>{certificate.clientApprovedOn}</Ltr>
          </Field>
        ) : null}
      </dl>

      {state.errorKey ? (
        <Notice kind="warning">
          <p className="m-0">{t(state.errorKey)}</p>
          {state.versionChanged ? (
            <Button variant="outline" className="mt-2" onClick={state.reload}>
              {t('certificates.reload')}
            </Button>
          ) : null}
        </Notice>
      ) : null}

      {state.invoiceError ? (
        <Notice kind="warning">
          <p className="m-0">{t(state.invoiceError.key)}</p>
          {state.invoiceError.missing.length > 0 ? (
            <p className="m-0">
              {t('certificates.invoice.missingList', {
                labels: state.invoiceError.missing.join('، '),
              })}
            </p>
          ) : null}
        </Notice>
      ) : null}

      {state.sheetErrorKey ? (
        <Notice kind="warning">
          <p className="m-0">{t(state.sheetErrorKey)}</p>
        </Notice>
      ) : null}

      {state.materialsErrorKey ? (
        <Notice kind="warning">
          <p className="m-0">{t(state.materialsErrorKey)}</p>
        </Notice>
      ) : null}

      {download ? (
        <div className={`${PANEL} flex flex-wrap gap-2 p-3 sm:p-4`}>
          <Button
            disabled={state.downloadingVersion !== null}
            onClick={() => state.downloadInvoiceFile(certificate.version)}
          >
            <DownloadIcon />
            {state.downloadingVersion === certificate.version
              ? t('certificates.invoice.downloading')
              : t('certificates.invoice.download')}
          </Button>
          {SHEET_KINDS.filter((kind) =>
            certificate.lines.some((line) => line.workType === kind),
          ).map((kind) => (
            <Button
              key={kind}
              variant="outline"
              disabled={state.downloadingSheet !== null}
              onClick={() => state.downloadSheetFile(kind)}
            >
              <DownloadIcon />
              {state.downloadingSheet === kind
                ? t('certificates.invoice.downloading')
                : t(`certificates.sheets.${kind}`)}
            </Button>
          ))}
          <Button
            variant="outline"
            disabled={state.downloadingMaterials}
            onClick={state.downloadMaterialsFile}
          >
            <DownloadIcon />
            {state.downloadingMaterials
              ? t('certificates.invoice.downloading')
              : t('certificates.materials.download')}
          </Button>
        </div>
      ) : null}

      {download ? (
        <CertificateDocuments
          projectId={projectId}
          certificateId={certificate.id}
          version={certificate.version}
          number={String(certificate.number ?? certificate.id)}
        />
      ) : null}

      {!state.approving ? (
        <>
          {certificate.status !== 'client_approved' ? (
            <CertificateChecks checks={certificate.checks} siteName={siteName} />
          ) : null}
          <section aria-labelledby="cert-lines-title" className="flex flex-col gap-3">
            <h2 id="cert-lines-title" className="flex items-center gap-2 text-lg font-semibold">
              {t('certificates.lines')}
              <Ltr className="rounded-full bg-(--color-surfaceMuted) px-2 py-0.5 text-sm font-medium text-(--color-textMuted)">
                {certificate.lines.length}
              </Ltr>
            </h2>
            <CertificateLinesTable lines={certificate.lines} />
          </section>
          <CertificateTotalsBlock totals={certificate.totals} currency={certificate.currency} />
          <CertificateMaterials
            projectId={projectId}
            certificateId={certificate.id}
            version={certificate.version}
            draft={draft}
          />
          <CertificateNumbers
            projectId={projectId}
            certificateId={certificate.id}
            version={certificate.version}
            draft={draft}
            canWrite={state.canWrite}
            siteName={siteName}
            onDirty={setNumbersDirty}
          />
          <CertificateDrawings
            projectId={projectId}
            certificateId={certificate.id}
            version={certificate.version}
            draft={draft}
            canWrite={state.canWrite}
          />
        </>
      ) : null}

      {state.canWrite && draft ? (
        <section
          aria-label={t('certificates.actions')}
          className={`${PANEL} flex flex-col gap-3 border-t-[3px] border-t-(--color-brand) p-4 sm:p-5`}
        >
          <div className="flex flex-wrap items-end gap-3">
            <Input
              id="cert-issue-date"
              type="date"
              dir="ltr"
              label={t('certificates.issueDate')}
              value={state.issueDate}
              error={state.issueDateError ? t('validation.date') : undefined}
              onChange={(event) => state.setIssueDate(event.target.value)}
            />
            <Button disabled={issueDisabled || state.confirmingIssue} onClick={state.askIssue}>
              {t('certificates.issue')}
            </Button>
            <Link href={`${basePath}/${certificate.id}/edit`} className={LINK}>
              {t('certificates.editScope')}
            </Link>
            <Button variant="outline" onClick={() => state.setConfirmingDelete(true)}>
              {t('certificates.delete')}
            </Button>
          </div>
          {numbersDirty ? (
            <p className="m-0 text-sm" data-save-numbers-first>
              {t('certificates.numbers.saveFirst')}
            </p>
          ) : null}
          {needsConfirm ? (
            <Checkbox
              id="cert-confirm-no-planning"
              label={t('certificates.checks.confirmNoPlanning')}
              checked={state.confirmNoPlanning}
              onChange={(event) => state.setConfirmNoPlanning(event.target.checked)}
            />
          ) : null}
          {state.confirmingIssue ? (
            <Notice kind="warning">
              <p className="m-0" data-issue-confirm>
                {t('certificates.issueConfirm', { date: ltr(state.issueDate) })}
              </p>
              <div className="mt-2 flex gap-2">
                <Button disabled={issueDisabled} onClick={state.submitIssue}>
                  {state.issuing ? t('common.saving') : t('certificates.issueYes')}
                </Button>
                <Button variant="outline" disabled={state.issuing} onClick={state.cancelIssue}>
                  {t('common.cancel')}
                </Button>
              </div>
            </Notice>
          ) : null}
          {state.confirmingDelete ? (
            <Notice kind="warning">
              <p className="m-0">{t('certificates.deleteConfirm')}</p>
              <div className="mt-2 flex gap-2">
                <Button disabled={state.deleting} onClick={state.submitDelete}>
                  {t('certificates.deleteYes')}
                </Button>
                <Button variant="outline" onClick={() => state.setConfirmingDelete(false)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </Notice>
          ) : null}
        </section>
      ) : null}

      {state.canWrite && issued && !state.approving ? (
        <section
          aria-label={t('certificates.actions')}
          className={`${PANEL} flex flex-wrap gap-3 border-t-[3px] border-t-(--color-brand) p-4 sm:p-5`}
        >
          <Link href={`${basePath}/${certificate.id}/edit`} className={LINK}>
            {t('certificates.revise.open')}
          </Link>
          <Button onClick={() => state.setApproving(true)}>
            {t('certificates.approval.open')}
          </Button>
        </section>
      ) : null}

      {state.canWrite && issued && state.approving ? (
        <ClientApprovalForm
          lines={certificate.lines}
          form={state.approval}
          lineErrors={state.approvalErrors}
          dateError={state.approvalDateError}
          pending={state.approvingPending}
          onDate={state.setApprovalDate}
          onNote={state.setApprovalNote}
          onQuantity={state.setClientQuantity}
          onSubmit={state.submitApproval}
          onCancel={() => state.setApproving(false)}
        />
      ) : null}

      <History history={certificate.history} download={download} />
    </div>
  );
}
