'use client';

import { canRetryDrawing, type AsBuiltExport, type AsBuiltExportStatus } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useCertificateDrawings } from '../hooks/use-certificate-drawings';

const STATUS: Record<AsBuiltExportStatus, MessageKey> = {
  queued: 'asbuiltReview.exports.status.queued',
  processing: 'asbuiltReview.exports.status.processing',
  done: 'asbuiltReview.exports.status.done',
  failed: 'asbuiltReview.exports.status.failed',
};
const STATUS_ICON: Record<AsBuiltExportStatus, string> = {
  queued: '⏳',
  processing: '⏳',
  done: '✓',
  failed: '⚠',
};

const LINK =
  'inline-flex min-h-11 items-center rounded-lg border border-(--color-link) px-4 font-semibold text-(--color-link) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

const kilobytes = (bytes: number): string => `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;

/**
 * «رسومات المستخلص» (ADR-097): the DXF of each drawing frozen by the issue. A draft has none yet.
 * Each shows its status in words with an icon, the size, a download, and «إعادة المحاولة» on a failed one.
 */
export function CertificateDrawings({
  projectId,
  certificateId,
  version,
  draft,
  canWrite,
}: {
  projectId: string;
  certificateId: string;
  version: number;
  draft: boolean;
  canWrite: boolean;
}) {
  const { t } = useI18n();
  const state = useCertificateDrawings(projectId, certificateId, version, !draft);
  const title = t('certificates.drawings.title');
  const items: AsBuiltExport[] = state.items ?? [];
  const now = new Date();
  return (
    <section aria-label={title} className="flex flex-col gap-3" data-certificate-drawings>
      <h2 className="text-lg font-semibold">{title}</h2>
      {draft ? <p className="m-0 text-sm">{t('certificates.drawings.draft')}</p> : null}
      {state.loading ? <p role="status">{t('certificates.drawings.loading')}</p> : null}
      {state.errorKey ? (
        <Notice kind="warning">
          <p className="m-0">{t(state.errorKey)}</p>
        </Notice>
      ) : null}
      {!draft && state.items !== null && items.length === 0 ? (
        <p className="m-0">{t('certificates.drawings.none')}</p>
      ) : null}
      {items.length > 0 ? (
        <>
          {state.running ? (
            <p className="m-0 text-sm" role="status">
              {t('certificates.drawings.autoRefresh')}
            </p>
          ) : null}
          <Table aria-label={title}>
            <thead>
              <tr>
                <Th>{t('certificates.drawings.drawing')}</Th>
                <Th>{t('certificates.drawings.status')}</Th>
                <Th>{t('certificates.drawings.size')}</Th>
                <Th>
                  <span className="sr-only">{t('certificates.drawings.download')}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <Td>
                    {item.drawing.siteName ?? t('certificates.drawings.noSite')} ·{' '}
                    {t(`certificates.checks.drawingKinds.${item.drawing.kind}`)}
                    {item.drawing.kind === 'secondary' ? (
                      <>
                        {' '}
                        <Ltr>{item.drawing.ordinal}</Ltr>
                      </>
                    ) : null}
                    <br />
                    <span className="text-sm">
                      {t('certificates.drawings.revision', { revNo: item.drawing.revNo })}
                    </span>
                  </Td>
                  <Td>
                    <span aria-hidden="true">{STATUS_ICON[item.status]}</span>{' '}
                    {t(STATUS[item.status])}
                    {item.status === 'failed' && item.error ? (
                      <>
                        {' '}
                        <Ltr className="text-sm">{item.error}</Ltr>
                      </>
                    ) : null}
                  </Td>
                  <Td>{item.sizeBytes === null ? '—' : <Ltr>{kilobytes(item.sizeBytes)}</Ltr>}</Td>
                  <Td>
                    {item.status === 'done' ? (
                      <a className={LINK} href={state.fileUrl(item.id)} download>
                        {t('certificates.drawings.download')}
                      </a>
                    ) : null}
                    {canWrite && canRetryDrawing(item, now) ? (
                      <Button
                        variant="outline"
                        disabled={state.retrying !== null}
                        onClick={() => state.retry(item.id)}
                      >
                        {state.retrying === item.id
                          ? t('certificates.drawings.retrying')
                          : t('certificates.drawings.retry')}
                      </Button>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </>
      ) : null}
    </section>
  );
}
